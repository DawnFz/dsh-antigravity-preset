/** Read only recorded, model-facing text from the invoking agent's current session. */
import { once } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { readInteger } from './tool-params.js';

const TYPES = ['tool-result', 'tool-call', 'prompt', 'response', 'thinking', 'summary'];
const PAGE = 128;
const SCAN_EVENTS = 4096;
const SCAN_BYTES = 8 * 1024 * 1024;
const MAX_MATCHES = 50;
const NEIGHBORS = 5;
const READ_BYTES = 12 * 1024;
const SNIPPET_BYTES = 16 * 1024;
const REGEX_TIMEOUT_MS = 2000;
// One replaceable numeric hint per live session; no history, text or separate index.
const continuation = new WeakMap();

/** Fix an exclusive upper watermark before any asynchronous work, including peer reads. */
function history(ctx, exec) {
  const session = exec.agent?.session;
  if (!session) throw new Error('Transcript recall requires an active session');
  const boundary = ctx.agents.turnBoundaryOf(session).lastStepBoundary;
  const end = boundary?.kind === 'start' ? Math.min(boundary.seq, session.seq) : session.seq;
  if (!Number.isSafeInteger(end) || end < 0 || typeof session.readEvents !== 'function') {
    throw new Error('Current session history is unavailable');
  }
  const { signal } = exec;
  signal?.throwIfAborted();
  return {
    end, signal, session,
    /** Fail closed on missing pages rather than claiming there were no hits. */
    async range(from, to) {
      signal?.throwIfAborted();
      if (from < 0 || to > end || to - from > PAGE) throw new Error('Invalid transcript range');
      if (to <= from) return [];
      const events = await session.readEvents(from, to);
      signal?.throwIfAborted();
      if (events.length !== to - from || events.some((event, i) => event?.seq !== from + i)) {
        throw new Error(`Current session events ${from}–${to - 1} are unavailable`);
      }
      return events;
    },
  };
}

/** Only text blocks belong in recall; omit provider streams, private metadata and attachments. */
function segments(event) {
  const { data, type } = event;
  if (!data || typeof data !== 'object' || event.ignorable) return [];
  const message = data.message ?? data;
  if (type === 'tool/call') {
    const raw = typeof data.arguments === 'string' ? data.arguments : JSON.stringify(data.arguments ?? {});
    return [{ kind: 'tool-call', text: `${data.name} ${raw}` }];
  }
  if (type === 'assistant/message') {
    // Preserve block order so that search byte positions also index the exact read body.
    const parts = [];
    for (const block of message.content ?? []) {
      if (!['reasoning', 'text'].includes(block.type) || typeof block.text !== 'string') continue;
      const kind = block.type === 'reasoning' ? 'thinking' : 'response';
      if (parts.at(-1)?.kind !== kind) parts.push({ kind, blocks: [] });
      parts.at(-1).blocks.push(block.text);
    }
    return parts.map(({ kind, blocks }) => ({ kind, text: blocks.join('\n') }));
  }
  let kind;
  let blocks = message.content;
  if (type === 'user/message' && (!data.source || data.source.kind === 'user')) kind = 'prompt';
  if (type === 'tool/result') kind = 'tool-result';
  if (type === 'compaction/summary') {
    kind = 'summary';
    blocks = data.summary;
  }
  if (!kind || !Array.isArray(blocks)) return [];
  const body = blocks.filter((block) => block.type === 'text' && typeof block.text === 'string');
  return body.length ? [{ kind, text: body.map((block) => block.text).join('\n') }] : [];
}

/** Public event fields shared by search, the target, surrounding rows and the related call. */
function header(event, kind) {
  return {
    seq: event.seq, event_type: kind,
    ...(Number.isSafeInteger(event.time) && Math.abs(event.time) <= 8.64e15 ? { time: event.time } : {}),
    ...(event.type === 'tool/result' && event.data.message?.isError ? { failed: true } : {}),
  };
}

/** Resolve an arbitrary byte position without allocating a buffer for the preceding log. */
function textIndex(text, offset) {
  let index = 0;
  let bytes = 0;
  while (bytes < offset && index < text.length) {
    const point = text.codePointAt(index);
    bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
    index += point <= 0xffff ? 1 : 2;
  }
  if (bytes !== offset) throw new Error('ByteOffset is outside the text or inside a UTF-8 character; use the returned offset');
  return index;
}

/** Slice on UTF-8 boundaries; offsets always refer to the unsliced target text. */
function page(text, offset, limit, session, seq) {
  const hint = continuation.get(session);
  const start = hint && hint.seq === seq && hint.offset === offset ? hint.index : textIndex(text, offset);
  const bytes = Buffer.from(text.slice(start, start + limit + 2));
  let end = Math.min(bytes.length, limit);
  while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
  const truncated = end < bytes.length;
  const content = bytes.toString('utf8', 0, end);
  if (session && truncated) continuation.set(session, { seq, offset: offset + end, index: start + content.length });
  return { content, truncated, ...(truncated ? { next_byte_offset: offset + end } : {}) };
}

/** Return the original nearby text without interpreting tool arguments or user content. */
function excerpt(event, offset, limit, session) {
  const parts = segments(event);
  if (!parts.length) return undefined;
  const kind = parts.length === 1 ? parts[0].kind : 'assistant';
  return { ...header(event, kind), ...page(parts.map((p) => p.text).join('\n'), offset, limit, session, event.seq) };
}

/** Extract the persisted call identity, not a guessed adjacent sequence number. */
function toolId(event) {
  const { data } = event;
  if (event.type === 'tool/call') return data.callId;
  if (event.type === 'tool/result') return data.message?.toolCallId ?? data.message?.source?.callId ?? data.callId;
}

/** Verify even an explicit source link; a replacement may point to another result. */
async function relatedEvent(log, event) {
  const id = toolId(event);
  if (!id) return undefined;
  const backwards = event.type === 'tool/result';
  const type = backwards ? 'tool/call' : 'tool/result';
  const matches = (other) => other?.type === type && toolId(other) === id
    && other.data.turn === event.data.turn && other.data.step === event.data.step;
  const source = event.sourceEventSeqs?.[0];
  if (backwards && Number.isSafeInteger(source) && source >= 0 && source < event.seq) {
    const [call] = await log.range(source, source + 1);
    if (matches(call)) return call;
  }
  const start = backwards ? Math.max(0, event.seq - PAGE) : event.seq + 1;
  const end = backwards ? event.seq : Math.min(log.end, start + PAGE);
  const candidates = (await log.range(start, end)).filter(matches);
  if (backwards) return candidates.length === 1 ? candidates[0] : undefined;
  const direct = candidates.find((other) => other.sourceEventSeqs?.[0] === event.seq);
  if (direct) return direct;
  // A repeated callId alone must not override a result's explicit reference to another call.
  const unlinked = candidates.filter((other) => !other.sourceEventSeqs?.length);
  return unlinked.length === 1 ? unlinked[0] : undefined;
}

/** Enforce explicit upper bounds rather than silently changing user-supplied limits. */
function bounded(value, field, fallback, min, max) {
  const number = readInteger(value, field, fallback, min);
  if (number > max) throw new Error(`${field} must not exceed ${max}`);
  return number;
}

/** Validate the read shape before any session data is touched. */
function readOptions(args) {
  return {
    seq: readInteger(args.Seq, 'Seq', undefined, 0),
    before: bounded(args.Before, 'Before', 0, 0, NEIGHBORS),
    after: bounded(args.After, 'After', 0, 0, NEIGHBORS),
    offset: readInteger(args.ByteOffset, 'ByteOffset', 0, 0),
  };
}

/** Keep the target separate from bounded context and avoid repeating peers on continuation. */
async function read(log, { seq, before, after, offset }) {
  if (seq >= log.end) throw new Error(`Seq ${seq} is outside the available current-session history (exclusive end ${log.end})`);
  const start = Math.max(0, seq - before);
  const events = await log.range(start, Math.min(log.end, seq + after + 1));
  const event = events[seq - start];
  const target = excerpt(event, offset, READ_BYTES, log.session);
  if (!target) throw new Error(`Seq ${seq} has no readable transcript text; search for another event`);
  if (offset) target.byte_offset = offset;
  target.context = events.filter((row) => row !== event).map((row) => excerpt(row, 0, 512)
    ?? { ...header(row, row.type), content: '[No readable text]', truncated: false });
  if (offset === 0 && ['tool/call', 'tool/result'].includes(event.type)) {
    const peer = await relatedEvent(log, event);
    const related = peer && excerpt(peer, 0, 2048);
    if (related) target.related = related;
    else target.note = `Related call or result unavailable or not found within ${PAGE} events.`;
  }
  return target;
}

/** Show identifiers and continuation instructions without changing the stored text. */
function label(item) {
  const time = item.time === undefined ? '' : ` | ${new Date(item.time).toISOString()}`;
  return `[Seq ${item.seq} | ${item.event_type}${item.failed ? ' | failed' : ''}${time}]`;
}

/** Render one exact page and distinguish it from optional shorter excerpts. */
function renderRead(_args, value) {
  const start = value.byte_offset ? ` [Starting at ByteOffset=${value.byte_offset}; omit ByteOffset for the beginning and related call or result.]` : '';
  const lines = [`${label(value)}${start}\n${value.content}`];
  if (value.truncated) lines.push(`Continue with read_transcript({"Seq":${value.seq},"ByteOffset":${value.next_byte_offset}}).`);
  if (value.note) lines.push(value.note);
  for (const row of [value.related, ...value.context]) {
    if (!row || row !== value.related && row.seq === value.related?.seq) continue;
    const more = row.truncated ? `\n[Partial; use read_transcript({"Seq":${row.seq}})]` : '';
    lines.push(`${row === value.related ? 'Related' : 'Context'} ${label(row)}\n${row.content}${more}`);
  }
  return [{ type: 'text', text: lines.join('\n\n') }];
}

/** Compile user patterns as data; only explicit regex searches need an interruptible worker. */
function searchOptions(args) {
  const { Query, IsRegex, CaseSensitive, EventTypes } = args;
  if (!Query.length) throw new Error('Query must not be empty');
  if (IsRegex && Query.length > 256) throw new Error('Regular expression query exceeds maximum length of 256 characters');
  const from = readInteger(args.SeqFrom, 'SeqFrom', 0, 0);
  const to = readInteger(args.SeqTo, 'SeqTo', Number.MAX_SAFE_INTEGER, 0);
  if (to < from) throw new Error('SeqTo must be greater than or equal to SeqFrom');
  const limit = bounded(args.Limit, 'Limit', 20, 1, MAX_MATCHES);
  // A case fold can change string length. Match on the original to preserve offsets.
  const source = IsRegex ? Query : Query.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const pattern = new RegExp(source, CaseSensitive ? 'u' : 'iu');
  return { from, to, limit, pattern, regex: IsRegex, types: EventTypes && new Set(EventTypes) };
}

/** Run regex matching off-thread so even backtracking patterns can be cancelled. */
function pageMatcher({ pattern, regex }, signal) {
  if (!regex) return { match: (texts) => texts.map((text) => text.search(pattern)) };
  const worker = new Worker(new URL('./transcript-regex.js', import.meta.url), {
    workerData: { source: pattern.source, flags: pattern.flags },
  });
  const failure = new AbortController();
  worker.on('error', (error) => failure.abort(error));
  const deadline = AbortSignal.timeout(REGEX_TIMEOUT_MS);
  const stop = AbortSignal.any([signal, deadline, failure.signal].filter(Boolean));
  return {
    /** One outstanding page per worker keeps replies ordered and bounded. */
    async match(texts) {
      try {
        stop.throwIfAborted();
        worker.postMessage(texts);
        const [indices] = await once(worker, 'message', { signal: stop });
        return indices;
      } catch (error) {
        signal?.throwIfAborted();
        failure.signal.throwIfAborted();
        if (deadline.aborted) throw new Error('Regex search timed out; simplify the pattern or narrow the sequence range');
        throw error;
      }
    },
    close: () => worker.terminate(),
  };
}

/** Keep short hits verbatim and make every partial hit directly readable at its byte position. */
function snippet({ event, kind, text, offset }, index, remaining) {
  const complete = text.length <= 320 && Buffer.byteLength(text) <= remaining;
  let start = complete ? 0 : Math.max(0, index - 100);
  if (start && /[\uDC00-\uDFFF]/u.test(text[start])) start--;
  let end = Math.min(start + 320, text.length);
  if (end < text.length && /[\uDC00-\uDFFF]/u.test(text[end])) end--;
  const content = text.slice(start, end);
  if (Buffer.byteLength(content) > remaining) return undefined;
  return {
    ...header(event, kind), snippet: content, complete,
    byte_offset: offset + Buffer.byteLength(text.slice(0, start)),
  };
}

/** Charge whole events so that an older-page cursor never loses part of an event. */
function collectPage(events, types, state) {
  const items = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    const parts = segments(event);
    const size = parts.reduce((sum, part) => sum + Buffer.byteLength(part.text), 0);
    if (state.bytes + size > SCAN_BYTES) {
      state.partial = true;
      state.cursor = event.seq + 1;
      if (size > SCAN_BYTES) {
        state.oversized = event.seq;
        state.cursor--;
      }
      break;
    }
    state.bytes += size;
    state.scanned++;
    state.cursor = event.seq;
    let offset = 0;
    for (const part of parts) {
      if (!types || types.has(part.kind)) items.push({ event, offset, ...part });
      offset += Buffer.byteLength(part.text) + 1;
    }
  }
  return items;
}

/** Count all matches in the covered interval, but only emit a bounded newest-first prefix. */
function recordMatches(items, indices, state, limit) {
  for (const [i, index] of indices.entries()) {
    if (index < 0) continue;
    state.total++;
    const item = state.matches.length < limit && state.remaining
      ? snippet(items[i], index, state.remaining) : undefined;
    if (!item) {
      if (items[i].event.seq === state.matches.at(-1)?.seq) state.moreInLast = true;
      state.remaining = 0;
      continue;
    }
    state.remaining -= Buffer.byteLength(item.snippet);
    state.matches.push(item);
  }
}

/** Scan backwards in small immutable ranges without consulting a global history index. */
async function search(log, options) {
  const { from, to, limit, types } = options;
  const state = {
    cursor: Math.min(to, log.end - 1) + 1, scanned: 0, bytes: 0, total: 0,
    partial: false, remaining: SNIPPET_BYTES, matches: [],
  };
  const matcher = pageMatcher(options, log.signal);
  try {
    while (state.cursor > from && !state.partial && state.scanned < SCAN_EVENTS) {
      const start = Math.max(from, state.cursor - Math.min(PAGE, SCAN_EVENTS - state.scanned));
      const events = await log.range(start, state.cursor);
      const items = collectPage(events, types, state);
      if (items.length) {
        const indices = await matcher.match(items.map((item) => item.text));
        recordMatches(items, indices, state, limit);
      }
      // Array-backed readEvents can resolve synchronously and starve abort timers.
      if (state.cursor > from) await setImmediate();
      log.signal?.throwIfAborted();
    }
  } finally {
    await matcher.close?.();
  }
  const more = state.cursor > from;
  const truncated = state.total > state.matches.length;
  // SeqTo is inclusive. Resume after the last *shown* event, not the last scanned one.
  const next = (truncated ? state.matches.at(-1).seq : state.cursor) - 1;
  return {
    total_scanned: state.scanned, total_matches: state.total, matches: state.matches,
    partial: state.partial || more, truncated,
    ...(state.moreInLast ? { more_in_last: true } : {}),
    ...(next >= from ? { next_seq_to: next } : {}),
    ...(state.oversized !== undefined ? { oversized_seq: state.oversized } : {}),
  };
}

/** Separate incomplete coverage from matching rows omitted by the output budget. */
function renderSearch(_args, value) {
  const lines = [];
  if (value.partial) {
    lines.push('Partial search: the scan budget was reached.');
    if (value.oversized_seq !== undefined) lines.push(`Seq ${value.oversized_seq} exceeds the scan budget; use read_transcript({"Seq":${value.oversized_seq}}).`);
  }
  const count = value.total_matches ? `${value.total_matches} matching text block${value.total_matches === 1 ? '' : 's'}` : 'No transcript matches';
  lines.push(`${count} in ${value.total_scanned} scanned events (newest first, first hit per block).`);
  for (const item of value.matches) {
    const next = item.complete ? '' : `\n[Partial text; read_transcript({"Seq":${item.seq},"ByteOffset":${item.byte_offset}})]`;
    lines.push(`${label(item)}\n${item.snippet}${next}`);
  }
  if (value.truncated) lines.push(`Results truncated to ${value.matches.length} text blocks.`);
  if (value.more_in_last) lines.push(`More in the last event: use read_transcript({"Seq":${value.matches.at(-1).seq}}).`);
  if (value.next_seq_to !== undefined) lines.push(`Continue older events with the same filters and SeqTo=${value.next_seq_to}.`);
  return [{ type: 'text', text: lines.join('\n\n') }];
}

const integer = { type: 'integer' };
const requiredInteger = { ...integer, required: true };
const requiredBoolean = { type: 'boolean', required: true };
const requiredText = { type: 'string', required: true };
const identity = { seq: requiredInteger, event_type: requiredText, time: integer, failed: { type: 'boolean' } };
const textRow = { ...identity, content: requiredText, truncated: requiredBoolean, next_byte_offset: integer };

/** Use closed rows both for primary results and for embedded excerpts. */
function row(properties) {
  return { type: 'object', additionalProperties: false, properties };
}

/** Register both tools through the preset's common schema and presentation wrapper. */
export function registerTranscriptTools(ctx, register) {
  register({
    name: 'search_transcript', host: 'independent',
    description: 'Find recorded text in this session, including pre-compaction messages and tool outputs. Newest first, excluding this step. Follow partial-search cursors for older events.',
    parameters: {
      Query: { ...requiredText, description: 'Literal text, or a JavaScript pattern with IsRegex.' },
      IsRegex: { type: 'boolean', description: 'Use a regular expression (up to 256 characters).' },
      CaseSensitive: { type: 'boolean', description: 'Match case exactly. Default false.' },
      EventTypes: { type: 'array', items: { type: 'string', enum: TYPES }, description: 'Restrict to these categories.' },
      Limit: { ...integer, description: `Maximum returned matches (1–${MAX_MATCHES}, default 20).` },
      SeqFrom: { ...integer, description: 'Inclusive lower event number, starting at 0.' },
      SeqTo: { ...integer, description: 'Inclusive upper event number.' },
    },
    output: {
      schema: row({
        total_scanned: requiredInteger, total_matches: requiredInteger, partial: requiredBoolean,
        truncated: requiredBoolean, more_in_last: { type: 'boolean' }, next_seq_to: integer, oversized_seq: integer,
        matches: { type: 'array', required: true, items: row({ ...identity, snippet: requiredText, complete: requiredBoolean, byte_offset: requiredInteger }) },
      }),
      render: renderSearch,
    },
    isConcurrencySafe: () => true,
    prepare: searchOptions,
    execute: (_args, exec, options) => search(history(ctx, exec), options),
    presentCall: ({ Query }) => ({ card: 'generic', title: `Search transcript: ${Query.slice(0, 60)}`, kind: 'search' }),
  });
  register({
    name: 'read_transcript', host: 'independent',
    description: 'Read recorded text by event number in this session. Includes a bounded related tool call or result when available.',
    parameters: {
      Seq: { ...requiredInteger, description: 'Event number, starting at 0.' },
      Before: { ...integer, description: `Earlier adjacent events (0–${NEIGHBORS}).` },
      After: { ...integer, description: `Later adjacent events (0–${NEIGHBORS}).` },
      ByteOffset: { ...integer, description: 'UTF-8 offset returned by a partial search hit or prior read for this Seq.' },
    },
    output: {
      schema: row({
        ...textRow, byte_offset: integer, context: { type: 'array', required: true, items: row(textRow) },
        related: row(textRow), note: { type: 'string' },
      }),
      render: renderRead,
    },
    isConcurrencySafe: () => true,
    prepare: readOptions,
    execute: (_args, exec, options) => read(history(ctx, exec), options),
    presentCall: ({ Seq }) => ({ card: 'generic', title: `Read transcript: Seq ${Seq}`, kind: 'read' }),
  });
}
