/**
 * Antigravity-shaped tools implemented directly over DeepSeek Harness services.
 *
 * These are real implementations, not name-mapped wrappers: they call `ctx.fs`
 * and `ctx.shell` themselves rather than forwarding to the harness's own
 * `read`/`write`/`edit`/`pwsh` tools. That is what makes `StartLine`/`LineCount`,
 * byte-offset continuation, enforced-overwrite and the harness's real command
 * outcomes available instead of only renamed.
 *
 * Sandbox and approval still apply, because they live below the tool layer:
 * - file mutations resolve the standing policy from `ctx.sandboxPolicy` and pass
 *   it into `ctx.fs.writeText` / `editText`, which is exactly what the harness's
 *   own tools do;
 * - command execution goes through `ctx.shell`, the same executor `pwsh` uses.
 *
 * @module dsh-antigravity-preset/tools
 */

import { basename, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadDefineTool, resolveHostModule } from './adapters.js';
import { withNormalizedArguments } from './tool-params.js';

export const name = 'antigravity-tools';
export const inject = ['tools', 'fs', 'shell', 'shellEnv', 'workingDirectory', 'jobs', 'agents'];

const READ_MAX_LINES = 2000;
const READ_MAX_BYTES = 46_080;
const READ_SCAN_BYTES = 2 * 1024 * 1024;
const READ_INITIAL_SCAN_BYTES = 64 * 1024;

/**
 * Resolve a path the way the harness fs tools do: relative to the session's
 * working directory when it is relative.
 * @param ctx - registrant context carrying `fs` and `workingDirectory`.
 * @param filePath - model-supplied path.
 * @param exec - the invoking call's run context.
 * @returns the resolved target handle.
 */
async function resolveTarget(ctx, filePath, exec) {
  const cwd = exec.agent === undefined ? undefined : await ctx.workingDirectory?.ensure?.(exec.agent, exec.signal);
  return ctx.fs.resolve(filePath, {
    ...cwd === undefined ? {} : { cwd },
    signal: exec.signal,
  });
}

function readInteger(value, label, fallback, min) {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < min) throw new Error(`${label} must be an integer greater than or equal to ${min}`);
  return value;
}

function byteReader(ctx, target, signal) {
  return async (offset, length) => {
    const bytes = await ctx.fs.readByteRange(target, { offset, length }, signal);
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (offset === 0 && buffer.subarray(0, 8192).includes(0)) {
      throw new Error(`Cannot read ${target.displayPath}: binary file`);
    }
    return buffer;
  };
}

async function locatePage(read, firstLine, skipBytes) {
  let line = 1;
  let offset = 0;
  let scanBytes = READ_INITIAL_SCAN_BYTES;
  while (line < firstLine) {
    const block = await read(offset, scanBytes);
    scanBytes = Math.min(scanBytes * 4, READ_SCAN_BYTES);
    if (block.length === 0) throw new Error(`StartLine ${firstLine} is beyond the end of the file`);
    let start = 0;
    while (line < firstLine) {
      const lf = block.indexOf(10, start);
      if (lf === -1) break;
      line++;
      start = lf + 1;
    }
    offset += line === firstLine ? start : block.length;
  }

  const rangeStart = offset;
  let atLineStart = true;
  while (offset - rangeStart < skipBytes) {
    const length = Math.min(skipBytes - (offset - rangeStart), READ_SCAN_BYTES);
    const block = await read(offset, offset === 0 ? Math.max(length, 8192) : length);
    if (block.length < length) throw new Error('ByteOffset is beyond the end of the file');
    let lf = block.indexOf(10);
    while (lf !== -1 && lf < length) {
      line++;
      lf = block.indexOf(10, lf + 1);
    }
    atLineStart = block[length - 1] === 10;
    offset += length;
  }
  return { offset, line, atLineStart };
}

async function readTextPage(ctx, target, info, args, signal, checkpoints) {
  const firstLine = readInteger(args.StartLine, 'StartLine', 1, 1);
  const lineCount = readInteger(args.LineCount, 'LineCount', Infinity, 1);
  const lastLine = lineCount === Infinity || firstLine + lineCount - 1 > Number.MAX_SAFE_INTEGER
    ? Infinity
    : firstLine + lineCount - 1;
  const skipBytes = readInteger(args.ByteOffset, 'ByteOffset', 0, 0);
  const read = byteReader(ctx, target, signal);
  const prefix = `${target.targetKey}\0${info.version}\0${firstLine}\0`;
  const { offset, line, atLineStart } = checkpoints.get(prefix + skipBytes) ?? await locatePage(read, firstLine, skipBytes);
  if (line > lastLine || (info.size !== undefined && offset > info.size)) {
    throw new Error('ByteOffset is outside the requested line range');
  }

  const block = await read(offset, READ_MAX_BYTES + 1);
  const limit = Math.min(block.length, READ_MAX_BYTES);
  const lineLimit = Math.min(READ_MAX_LINES, lastLine - line + 1);
  let end = limit;
  let nextLine = line;
  let scan = 0;
  for (let count = 0; count < lineLimit; count++) {
    const lf = block.indexOf(10, scan);
    if (lf === -1 || lf >= limit) break;
    scan = lf + 1;
    nextLine++;
    if (count + 1 === lineLimit) end = scan;
  }
  if (end === limit && end < block.length && nextLine <= lastLine) {
    while (end > scan && (block[end] & 0xc0) === 0x80) end--;
    if (end > scan && block[end - 1] === 13 && block[end] === 10) end--;
  }

  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: offset !== 0 }).decode(block.subarray(0, end));
  } catch (error) {
    throw new Error(`Cannot read ${target.displayPath}: invalid UTF-8 text or ByteOffset`, { cause: error });
  }

  const truncated = end < block.length && nextLine <= lastLine;
  const byteOffset = skipBytes + end;
  if (truncated) {
    // Offsets are relative to StartLine, but the backend reads absolute file positions.
    if (checkpoints.size >= 64) checkpoints.delete(checkpoints.keys().next().value);
    checkpoints.set(prefix + byteOffset, { offset: offset + end, line: nextLine, atLineStart: end === scan });
  }
  const normalized = text.replaceAll('\r\n', '\n');
  const lines = normalized.length === 0 ? [] : normalized.split('\n');
  if (normalized.endsWith('\n')) lines.pop();
  const content = lines.map((value, index) => index === 0 && !atLineStart ? value : `${line + index}: ${value}`).join('\n');
  const heading = lines.length === 0 ? '(No content in the requested range.)' : `Showing lines ${line}-${line + lines.length - 1}`;
  return { content: content ? `${heading}\n\n${content}` : heading, truncated, ...(truncated ? { byteOffset } : {}) };
}

const IMAGE_TYPES = new Map([
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'], ['.webp', 'image/webp'],
]);
const UNSUPPORTED_MEDIA = new Set(['.pdf', '.mp4', '.mov', '.avi', '.mkv', '.webm', '.mpeg', '.mp3', '.wav', '.aac', '.ogg', '.m4a', '.flac']);
const IMAGE_REFERENCE = {
  type: 'object', additionalProperties: false,
  properties: {
    attachmentId: { type: 'string', required: true },
    mediaType: { type: 'string', required: true },
    bytes: { type: 'integer', required: true },
    width: { type: 'integer', required: true },
    height: { type: 'integer', required: true },
    name: { type: 'string' },
    originalDimensions: {
      type: 'object', additionalProperties: false,
      properties: { width: { type: 'integer', required: true }, height: { type: 'integer', required: true } },
    },
  },
};

async function readImage(ctx, target, mediaType, exec) {
  const attachments = ctx.get('attachments');
  if (!attachments?.imageLimits.mediaTypes.includes(mediaType)) {
    throw new Error(`Image media type ${mediaType} is not supported by this DSH deployment`);
  }
  const route = exec.agent?.session.requestHeader()?.config;
  const provider = route?.provider ?? exec.agent?.options.provider;
  const model = route?.model ?? exec.agent?.options.model;
  const llm = ctx.get('llm');
  if (!llm || provider === undefined || model === undefined ||
      !(await llm.resolveModelInfo(provider, model, exec.signal)).inputModalities?.includes('image')) {
    throw new Error('The current DSH model route does not declare image input');
  }
  const maxBytes = Math.min(attachments.imageLimits.maxImageBytes, attachments.imageLimits.maxMessageImageBytes);
  const data = await ctx.fs.readBytes(target, exec.signal, maxBytes);
  const image = await attachments.saveImage({ data, mediaType, name: basename(target.displayPath) });
  const dims = image.originalDimensions;
  const size = dims ? `${image.width}x${image.height} px (original ${dims.width}x${dims.height})` : `${image.width}x${image.height} px`;
  return { content: `Image: ${image.name ?? basename(target.displayPath)} (${size})`, truncated: false, image };
}

const READ_DESCRIPTION = `Read a text file or a PNG, JPEG, GIF, or WebP image, using the session working directory for relative paths.

Text reads return at most ${READ_MAX_LINES} lines or ${READ_MAX_BYTES} source bytes per call. StartLine is 1-based and inclusive; LineCount is the maximum number of lines to read starting at StartLine (omit both to read from the beginning). To continue a truncated result, keep the same StartLine and LineCount and pass the returned ByteOffset (measured from StartLine).`;

const ARTIFACT_METADATA = {
  type: 'object', additionalProperties: false,
  description: 'Metadata for an artifact. Omit this for ordinary workspace files.',
  properties: {
    Summary: { type: 'string', required: true, description: 'Short summary of the artifact.' },
    UserFacing: { type: 'boolean', required: true, description: 'Show the artifact to the user.' },
    RequestFeedback: { type: 'boolean', required: true, description: 'Flag the artifact for user feedback.' },
  },
};

const WRITE_DESCRIPTION = `Create or write a text file, making parent directories as needed. To replace an existing file, set Overwrite. Use Append to add text to an existing file or create a new one. Do not set both Append and Overwrite.`;

const EDIT_DESCRIPTION = `Use this tool to edit an existing file. Follow these rules:
1. For one change, set Target and Replacement. To change several separate places in the same file, set Edits to a list of {Target, Replacement} pairs instead and make them all in one call. Every Target is located in the file as it is before this call, so edits must not overlap. If any edit fails, none are applied and every failing edit is reported.
2. Target must exactly match existing file text, including whitespace. Replacement must be a complete drop-in replacement for the Target. An empty Replacement deletes the Target. No line numbers are needed.
3. Target must appear exactly once in the file. If it appears multiple times, the edit fails: add surrounding context to make it unique, or set AllowMultiple to true to replace every occurrence. AllowMultiple applies to each Target in Edits as well.`;

const MAX_EDIT_ENTRIES = 50;
const normalizeNewlines = (text) => text.replaceAll('\r\n', '\n');

function literalOccurrences(content, target) {
  const starts = [];
  for (let from = 0; ;) {
    const at = content.indexOf(target, from);
    if (at === -1) return starts;
    starts.push(at);
    from = at + target.length;
  }
}

/**
 * Validate every edit against the pre-call snapshot before any write.
 * Overlap is an error across different edits, while all occurrences of one
 * target under AllowMultiple are inherently disjoint.
 */
function planMultiEdit(original, edits, allowMultiple) {
  const spans = [];
  const failures = [];
  edits.forEach((edit, index) => {
    const target = normalizeNewlines(edit.Target);
    if (target.length === 0) {
      failures.push({ index, reason: 'Target must not be empty' });
      return;
    }
    const starts = literalOccurrences(original, target);
    if (starts.length === 0) {
      failures.push({ index, reason: 'Target was not found in the file' });
      return;
    }
    if (starts.length > 1 && !allowMultiple) {
      failures.push({
        index,
        reason: `Target appears ${starts.length} times in the file; add surrounding context to make it unique, or set AllowMultiple to true to replace every occurrence`,
      });
      return;
    }
    const replacement = normalizeNewlines(edit.Replacement);
    for (const start of starts) spans.push({ edit: index, start, end: start + target.length, replacement });
  });

  spans.sort((left, right) => left.start - right.start || right.end - left.end);
  const overlaps = new Map();
  const mark = (a, b) => {
    if (a === b) return;
    if (!overlaps.has(a)) overlaps.set(a, new Set());
    if (!overlaps.has(b)) overlaps.set(b, new Set());
    overlaps.get(a).add(b);
    overlaps.get(b).add(a);
  };
  let furthest = null;
  for (const span of spans) {
    if (furthest !== null && span.start < furthest.end) mark(span.edit, furthest.edit);
    if (furthest === null || span.end > furthest.end) furthest = span;
  }
  for (const [index, others] of overlaps) {
    const list = [...others].sort((a, b) => a - b).map((other) => `edit ${other + 1}`).join(', ');
    failures.push({ index, reason: `Target overlaps ${list}` });
  }
  if (failures.length > 0) {
    failures.sort((a, b) => a.index - b.index);
    throw new Error(`edit_file failed; no edits were applied:\n${failures.map(({ index, reason }) => `- edit ${index + 1}: ${reason}`).join('\n')}`);
  }
  return spans;
}

const RUN_COMMAND_DESCRIPTION = `Run a command in a fresh shell in the session working directory. Working directory and environment changes do not persist between calls. After WaitMs (default 10000 ms, range 500-10000) a command that is still running continues as a background job, with a completion notice. Use the returned job ID with job_output or job_kill if needed.`;

function deriveCommandSummary(command, summary) {
  if (typeof summary === 'string' && summary.trim()) return summary.trim();
  const first = String(command ?? '')
    .split(/\r?\n/u)
    .map((line) => line.replace(/\s+/gu, ' ').trim())
    .find(Boolean) ?? '';
  return first.length > 80 ? `${first.slice(0, 79)}…` : first;
}

function sandboxNote(info) {
  if (info?.runnerFailed) return `[sandbox: the runner failed under ${info.mode} mode; the command did not run]`;
  return info?.denied ? `[sandbox: file access denied under ${info.mode} mode]` : '';
}

function commandOutput(stdout, stderr, spillPaths, lossy) {
  return [
    stdout, stderr && `[stderr]\n${stderr}`,
    lossy && '[Output truncated.]',
    ...spillPaths.map((path) => `Full output: ${pathToFileURL(path).href}`),
  ].filter(Boolean).join('\n');
}

const liveJob = (view) => view.status === 'running' || view.status === 'stopping';

async function runCommand(ctx, args, exec, policy, createUserMessage) {
  if (typeof args.Command !== 'string' || !args.Command.trim()) {
    throw new Error('Command must not be blank');
  }
  const label = deriveCommandSummary(args.Command, args.Summary);
  const waitMs = Math.max(500, Math.min(10000, readInteger(args.WaitMs, 'WaitMs', 10000, 0)));
  const noticeSeconds = readInteger(args.NotificationTimeoutSeconds, 'NotificationTimeoutSeconds', undefined, 0);
  if (noticeSeconds !== undefined && (args.IsDaemon || noticeSeconds > 2_147_483)) {
    throw new Error('NotificationTimeoutSeconds must be within the supported timer range and omitted for daemon commands');
  }
  const agent = exec.agent;
  const owner = agent?.id;
  const workdir = agent === undefined ? undefined : await ctx.workingDirectory.ensure(agent, exec.signal);
  const spec = ctx.shell.resolve({
    command: args.Command, workdir, timeoutMs: waitMs, onExpiry: 'none',
    dshEnv: ctx.shellEnv.collect(exec), sandboxPolicy: policy,
  });
  const jobs = ctx.jobs;
  let process, settled, failure, done, notice;
  exec.signal.throwIfAborted();
  const id = jobs.start({
    kind: 'run-command', label, owner,
    toolCall: { callId: exec.callId, rootCallId: exec.rootCallId },
    output: ['stdout', 'stderr'].map((channel) => ({
      channel,
      read: (from) => process?.observed[channel].readFrom(from) ?? { text: '', nextOffset: from, lossy: false },
    })),
    run() {
      const controller = new AbortController();
      done = (async () => {
        try {
          process = await ctx.shell.execute({ ...spec, signal: controller.signal });
          settled = await process.result();
          const detail = [
            settled.exitCode === null ? settled.signal ?? 'stopped before exit' : `exit code: ${settled.exitCode}`,
            sandboxNote(settled.sandbox),
          ].filter(Boolean).join('; ');
          return { status: process.status === 'killed' ? 'killed' : 'completed', detail };
        } catch (error) {
          failure = error;
          return { status: controller.signal.aborted ? 'killed' : 'failed', detail: error instanceof Error ? error.message : String(error) };
        } finally {
          clearTimeout(notice);
        }
      })();
      return { done, cancel(reason) { controller.abort(reason); process?.kill(); } };
    },
  });

  let view;
  try {
    view = await jobs.wait(id, spec.timeoutMs, owner, exec.signal);
  } catch (error) {
    jobs.kill(id, owner, 'tool call aborted');
    await done;
    const cancelled = await jobs.wait(id, spec.timeoutMs, owner);
    if (!liveJob(cancelled)) jobs.remove(id, owner);
    throw error;
  }
  if (liveJob(view)) {
    const read = jobs.read(id, owner);
    const stdout = read.chunks.filter((chunk) => chunk.channel !== 'stderr').map((chunk) => chunk.text).join('');
    const stderr = read.chunks.filter((chunk) => chunk.channel === 'stderr').map((chunk) => chunk.text).join('');
    if (noticeSeconds !== undefined && agent && liveJob(read.job)) {
      notice = setTimeout(() => {
        const message = createUserMessage({
          content: [{ type: 'text', text: `Background job ${id} is still running.` }],
          source: { kind: 'tool-jobs', form: 'notice', summary: `Background job ${id} is still running` },
        });
        if (agent.status === 'idle') agent.followup(message);
        else agent.inject(message);
      }, noticeSeconds * 1000);
      notice.unref();
    }
    return { running: true, exitCode: null, jobId: id, output: commandOutput(stdout, stderr, read.job.output.spillPaths ?? [], read.lossy) };
  }
  jobs.remove(id, owner);
  if (failure !== undefined) throw failure;
  const { stdout, stderr } = settled;
  const output = [
    commandOutput(stdout.text, stderr.text, [stdout.spillPath, stderr.spillPath].filter(Boolean), stdout.truncated || stderr.truncated),
    sandboxNote(settled.sandbox),
  ].filter(Boolean).join('\n');
  return { running: false, exitCode: settled.exitCode, output, ...(settled.signal ? { signal: settled.signal } : {}) };
}

const UPDATE_STEPS_DESCRIPTION = `Shows the user a live checklist of the steps you are carrying out.

When to use:
- Call it once you have committed to an ordered list of 3 to 12 distinct steps, whatever their source: an approved plan, a list the user gave you, a skill's procedure, or steps you worked out yourself.
- Skip it for requests that take 1-2 steps, pure questions, and open-ended exploration where you cannot name the steps yet. Never invent steps just to fill the list.

How to use:
- Always send the full list; each call replaces the previous one.
- Mark the step you are working on "in_progress"; the rest are "pending", "done", "skipped", or "failed".
- When the last step is finished, call it once more with every step done before your final reply.

Titles are short and imperative, in the words the user would use.`;

const SEARCH_TRANSCRIPT_DESCRIPTION = `Search the full raw event log of the current session — including events shadowed by context compaction and full, untruncated \`tool/result\` output bodies — using literal text or a regular expression.

Use \`search_transcript\` when you need to find exact strings inside long command/test outputs, stack traces, or large file reads, or when you need regex matching. For general or cross-session lookup use \`session_event_search\` / \`session_search\`; once you have a matching \`seq\`, call \`session_event_read(seq, before, after)\` to inspect verbatim surrounding events.`;

const TRANSCRIPT_EVENT_TYPES = ['tool-result', 'tool-call', 'prompt', 'response', 'thinking'];
const TRANSCRIPT_EVENT_TYPE_SET = new Set(TRANSCRIPT_EVENT_TYPES);
const TRANSCRIPT_MAX_REGEX_LENGTH = 256;
const TRANSCRIPT_DEFAULT_LIMIT = 20;
const TRANSCRIPT_MAX_LIMIT = 50;
const TRANSCRIPT_SNIPPET_CHARS = 320;
const TRANSCRIPT_SNIPPET_BEFORE = 100;

function extractContentText(blocks) {
  if (!Array.isArray(blocks)) return '';
  const parts = [];
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    if ((block.type === 'text' || block.type === 'reasoning') && typeof block.text === 'string' && block.text.length > 0) {
      parts.push(block.text);
    } else if (block.type === 'tool-call') {
      const argsText = typeof block.arguments === 'string' ? block.arguments : JSON.stringify(block.arguments ?? '');
      parts.push(`${block.name ?? ''} ${argsText}`);
    }
  }
  return parts.join('\n');
}

function extractSearchableSegments(event) {
  if (!event || typeof event !== 'object') return [];
  const data = event.data ?? {};
  switch (event.type) {
    case 'user/message': {
      const text = extractContentText(data.content ?? data.message?.content);
      return text ? [{ eventType: 'prompt', text }] : [];
    }
    case 'assistant/message': {
      const blocks = data.message?.content ?? data.content;
      if (!Array.isArray(blocks)) return [];
      const thinking = [];
      const response = [];
      for (const block of blocks) {
        if (!block || typeof block !== 'object') continue;
        if (block.type === 'reasoning' && typeof block.text === 'string' && block.text) {
          thinking.push(block.text);
        } else if (block.type === 'text' && typeof block.text === 'string' && block.text) {
          response.push(block.text);
        }
      }
      const out = [];
      if (thinking.length > 0) out.push({ eventType: 'thinking', text: thinking.join('\n') });
      if (response.length > 0) out.push({ eventType: 'response', text: response.join('\n') });
      return out;
    }
    case 'tool/call': {
      const name = typeof data.name === 'string' ? data.name : '';
      const rawArgs = typeof data.arguments === 'string'
        ? data.arguments
        : data.arguments !== undefined
          ? JSON.stringify(data.arguments)
          : '';
      const combined = `${name} ${rawArgs}`.trim();
      return combined ? [{ eventType: 'tool-call', text: combined }] : [];
    }
    case 'tool/result': {
      const msg = data.message ?? data;
      const parts = [];
      const body = extractContentText(msg.content);
      if (body) parts.push(body);
      if (msg.error) {
        const errCode = typeof msg.error.code === 'string' ? msg.error.code : '';
        const errMsg = typeof msg.error.message === 'string' ? msg.error.message : '';
        const errLine = [errCode, errMsg].filter(Boolean).join(': ');
        if (errLine) parts.push(errLine);
      }
      const combined = parts.join('\n').trim();
      return combined ? [{ eventType: 'tool-result', text: combined }] : [];
    }
    default:
      return [];
  }
}

function buildTranscriptSnippet(text, matchStart, matchLength) {
  const start = Math.max(0, matchStart - TRANSCRIPT_SNIPPET_BEFORE);
  const end = Math.min(text.length, start + Math.max(TRANSCRIPT_SNIPPET_CHARS, matchLength + 40));
  const raw = text.slice(start, end).replace(/\r\n/g, '\n');
  const clamped = raw.length > TRANSCRIPT_SNIPPET_CHARS
    ? `${raw.slice(0, TRANSCRIPT_SNIPPET_CHARS - 1)}…`
    : raw;
  return `${start > 0 ? '…' : ''}${clamped}${end < text.length && !clamped.endsWith('…') ? '…' : ''}`;
}

function findCurrentStepCutoff(session) {
  const total = typeof session?.seq === 'number' ? session.seq : 0;
  if (total <= 0) return 0;
  if (typeof session.eventAt !== 'function') return total;
  for (let s = total - 1; s >= 0; s -= 1) {
    let ev;
    try {
      ev = session.eventAt(s);
    } catch {
      break;
    }
    if (!ev) continue;
    if (ev.type === 'step/start') return typeof ev.seq === 'number' ? ev.seq : s;
    if (ev.type === 'turn/end') return total;
  }
  return total;
}

async function readSessionEventsRange(session, fromSeq, toSeqExclusive) {
  if (toSeqExclusive <= fromSeq) return [];
  if (typeof session.readEvents === 'function') {
    return await session.readEvents(fromSeq, toSeqExclusive);
  }
  if (typeof session.eventAt === 'function') {
    const out = [];
    for (let s = fromSeq; s < toSeqExclusive; s += 1) {
      const ev = session.eventAt(s);
      if (ev) out.push(ev);
    }
    return out;
  }
  if (Array.isArray(session.events)) {
    return session.events.filter((ev) => typeof ev?.seq === 'number' && ev.seq >= fromSeq && ev.seq < toSeqExclusive);
  }
  return [];
}

/**
 * Register the Antigravity-shaped tools and hide the natives they replace.
 * @param ctx - registrant context owned by the selected preset revision.
 */
export async function apply(ctx) {
  const [defineTool, { createUserMessage }] = await Promise.all([
    loadDefineTool(ctx), resolveHostModule(ctx, '@deepseek-ai/dsh-llm'),
  ]);
  function register(definition) {
    const tool = withNormalizedArguments(defineTool(definition));
    tool.parameters.additionalProperties = false;
    ctx.tools.register(tool);
  }

  const deliveries = new Map();
  function stageArtifact(artifact, path, exec) {
    if ((!artifact?.UserFacing && !artifact?.RequestFeedback) || !exec.agent || !exec.callId) return;
    const session = exec.agent.session;
    const turn = ctx.agents.turnBoundaryOf(session);
    if (turn.openTurnStartSeq === null) return;
    const description = artifact.RequestFeedback ? `${artifact.Summary} (Feedback requested)` : artifact.Summary;
    deliveries.set(exec.callId, { session, turn: turn.lastTurn, files: [{ path, description }] });
  }
  ctx.on('tools/result', (exec, result) => {
    if (!exec?.callId) return;
    const delivery = deliveries.get(exec.callId);
    deliveries.delete(exec.callId);
    if (!delivery || result.isError) return;
    delivery.session.append('deliverables/presented', {
      turn: delivery.turn, callId: exec.callId, files: delivery.files,
    });
  });

  /** Standing mutation policy for this call, or undefined when nothing confines. */
  const fileMutationPolicy = (exec) => {
    const policy = ctx.get?.('sandboxPolicy') ?? ctx.sandboxPolicy;
    if (ctx.fs.sandboxMode === undefined || policy === undefined) return undefined;
    return policy.resolve({
      ...exec.agent === undefined ? {} : { session: exec.agent.session },
    });
  };

  const checkpoints = new Map();
  ctx.effect?.(() => () => {
    deliveries.clear();
    checkpoints.clear();
  }, 'antigravity-tools: cleanup');

  register({
    name: 'read_file',
    description: READ_DESCRIPTION,
    parameters: {
      Path: { type: 'string', required: true, description: 'Path of the file to read.' },
      StartLine: { type: 'integer', description: '1-based first line to read (inclusive). Omit to start at line 1.' },
      LineCount: { type: 'integer', description: 'Maximum number of lines to read starting from StartLine. Omit to read up to the per-call cap.' },
      ByteOffset: { type: 'integer', description: 'Byte offset returned by a previous truncated read with the same StartLine. Omit on initial reads.' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          path: { type: 'string', required: true },
          content: { type: 'string', required: true },
          truncated: { type: 'boolean', required: true },
          byteOffset: { type: 'integer' },
          image: IMAGE_REFERENCE,
        },
      },
      render: (_args, value) => {
        const continuation = value.truncated ? `\n\n[Output truncated. Read the same line range again with ByteOffset=${value.byteOffset} to continue.]` : '';
        const blocks = [{ type: 'text', text: value.content + continuation }];
        if (value.image) blocks.push({ type: 'image', attachment: value.image });
        return blocks;
      },
      presentationMeta: (_args, value) => ({ path: value.path }),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const target = await resolveTarget(ctx, args.Path, exec);
      const info = await ctx.fs.stat(target, exec.signal);
      if (info === undefined) {
        ctx.emit('fs/observed', target, { kind: 'absent' }, exec);
        throw new Error(`File not found: ${args.Path}`);
      }
      if (info.type !== 'file') throw new Error(`Not a regular file: ${args.Path}`);
      const extension = extname(target.displayPath).toLowerCase();
      if (UNSUPPORTED_MEDIA.has(extension)) {
        throw new Error(`This DSH deployment cannot pass ${extension} file contents to the model as native media`);
      }
      const mediaType = IMAGE_TYPES.get(extension);
      const result = mediaType
        ? await readImage(ctx, target, mediaType, exec)
        : await readTextPage(ctx, target, info, args, exec.signal, checkpoints);
      ctx.emit('fs/observed', target, { kind: 'present', version: info.version }, exec);
      return { ...result, path: target.displayPath };
    },
    presentCall: (args) => ({ card: 'generic', title: `Read ${args.Path}`, kind: 'read', locations: [{ path: args.Path, ...(args.StartLine === undefined ? {} : { line: args.StartLine }) }] }),
  });

  register({
    name: 'write_file',
    description: WRITE_DESCRIPTION,
    parameters: {
      Path: { type: 'string', required: true, description: 'Path of the file to write.' },
      Content: { type: 'string', required: true, description: 'Complete text content to write.' },
      Overwrite: { type: 'boolean', description: 'Replace the complete content of an existing file.' },
      Append: { type: 'boolean', description: 'Append content, creating the file if it does not exist.' },
      ArtifactMetadata: ARTIFACT_METADATA,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', required: true },
          operation: { type: 'string', required: true },
        },
      },
      render: () => [{ type: 'text', text: 'Created file.' }],
      presentationMeta: (_args, value) => ({ path: value.path }),
    },
    async execute(args, exec) {
      if (args.Overwrite && args.Append) throw new Error('Append and Overwrite cannot both be true');
      const target = await resolveTarget(ctx, args.Path, exec);
      const policy = fileMutationPolicy(exec);
      const signal = exec.signal;
      const exclusive = !args.Overwrite && !args.Append;
      let intent = await ctx.waterfall('fs/write-intent', target, exec, () => undefined);
      let content = args.Content;
      const alreadyExists = () => new Error(`File already exists: ${args.Path}. Set Overwrite or Append, or use edit_file.`);
      if (exclusive) {
        if (intent?.kind === 'replaceIfVersion') throw alreadyExists();
        intent = { kind: 'createIfAbsent' };
      } else if (args.Append && intent?.kind !== 'createIfAbsent') {
        const info = await ctx.fs.stat(target, signal);
        if (intent?.kind === 'replaceIfVersion' && info?.version !== intent.version) {
          throw new Error('File changed since last read; reread it before appending');
        }
        if (info === undefined) {
          intent = { kind: 'createIfAbsent' };
        } else {
          intent = { kind: 'replaceIfVersion', version: info.version };
          const bytes = await ctx.fs.readBytes(target, signal, info.size);
          content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) + content;
        }
      }
      let outcome;
      try {
        outcome = await ctx.fs.writeText(target, content, intent, signal, policy);
      } catch (error) {
        if (exclusive && (error.code === 'FS_NOT_OBSERVED' || error.code === 'FS_ALREADY_EXISTS')) throw alreadyExists();
        throw error;
      }
      ctx.emit('fs/observed', target, { kind: 'present', version: outcome.version }, exec);
      const path = ctx.fs.processPath(target);
      stageArtifact(args.ArtifactMetadata, path, exec);
      return { path, operation: outcome.operation };
    },
    presentCall: (args) => ({ card: 'generic', title: `Write ${args.Path}`, kind: 'edit', locations: [{ path: args.Path }] }),
  });

  register({
    name: 'edit_file',
    description: EDIT_DESCRIPTION,
    parameters: {
      Path: { type: 'string', required: true, description: 'Path of the file to edit.' },
      Target: { type: 'string', description: 'Exact existing text to replace, including whitespace. It must appear exactly once unless AllowMultiple is true. Required unless Edits is set; omit when using Edits.' },
      Replacement: { type: 'string', description: 'Complete replacement for Target; an empty string deletes the match. Required with Target unless Edits is set; omit when using Edits.' },
      Edits: {
        type: 'array',
        description: 'Several edits to make in this file in one call, instead of Target and Replacement. Omit when using Target and Replacement. Every Target is located in the file as it is before this call, so edits must not overlap. If any edit fails, none are applied and every failing edit is reported.',
        items: {
          type: 'object', additionalProperties: false,
          properties: {
            Target: { type: 'string', required: true, description: 'Exact existing text to replace, including whitespace. It must appear exactly once unless AllowMultiple is true.' },
            Replacement: { type: 'string', required: true, description: 'Complete replacement for Target; an empty string deletes the match.' },
          },
        },
      },
      AllowMultiple: { type: 'boolean', description: 'If true, every occurrence of Target is replaced. If false (the default), the edit fails when Target appears more than once; add surrounding context to make it unique. Applies to each Target in Edits as well.' },
      ArtifactMetadata: ARTIFACT_METADATA,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', required: true },
          replacements: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `Made ${value.replacements} replacement${value.replacements === 1 ? '' : 's'} in ${value.path}` }],
      presentationMeta: (_args, value) => ({ path: value.path }),
    },
    async execute(args, exec) {
      const hasEdits = Array.isArray(args.Edits) && args.Edits.length > 0;
      const hasNonEmptyTarget = typeof args.Target === 'string' && args.Target.length > 0;
      const hasNonEmptyReplacement = typeof args.Replacement === 'string' && args.Replacement.length > 0;
      const hasNonEmptySingle = hasNonEmptyTarget || hasNonEmptyReplacement;
      if (hasEdits && hasNonEmptySingle) {
        const fields = [hasNonEmptyTarget ? 'Target' : null, hasNonEmptyReplacement ? 'Replacement' : null].filter(Boolean);
        throw new Error(
          `edit_file accepts either Edits or Target and Replacement, not both `
          + `(received Edits with ${args.Edits.length} ${args.Edits.length === 1 ? 'edit' : 'edits'} alongside non-empty ${fields.join(' and ')}; `
          + `omit Target and Replacement when using Edits)`,
        );
      }
      if (!hasEdits) {
        if (args.Edits !== undefined && !hasNonEmptySingle) {
          throw new Error('Edits must contain at least one edit');
        }
        if (args.Target === undefined || args.Replacement === undefined) {
          const missing = [args.Target === undefined ? 'Target' : null, args.Replacement === undefined ? 'Replacement' : null].filter(Boolean);
          throw new Error(`edit_file requires Target and Replacement unless Edits is set (missing ${missing.join(' and ')})`);
        }
        if (args.Target.length === 0) throw new Error('Target must not be empty');
      } else if (args.Edits.length > MAX_EDIT_ENTRIES) {
        throw new Error(`Edits accepts at most ${MAX_EDIT_ENTRIES} edits`);
      }

      const target = await resolveTarget(ctx, args.Path, exec);
      const policy = fileMutationPolicy(exec);
      const intent = await ctx.waterfall('fs/edit-intent', target, exec, () => undefined);
      const allowMultiple = args.AllowMultiple === true;
      let replacements = 0;
      let outcome;
      if (hasEdits) {
        // Every edit is matched against the LF-normalized pre-call snapshot.
        // The final text is committed through one version-guarded editText
        // call (oldString is the whole snapshot), so host version guards,
        // line-ending restoration, bounds, atomic publication and policy stay on the same seam.
        const original = normalizeNewlines(await ctx.fs.readText(target, exec.signal));
        const spans = planMultiEdit(original, args.Edits, allowMultiple);
        const parts = [];
        let cursor = 0;
        for (const span of spans) {
          parts.push(original.slice(cursor, span.start), span.replacement);
          cursor = span.end;
        }
        parts.push(original.slice(cursor));
        outcome = await ctx.fs.editText(target, {
          oldString: original, newString: parts.join(''), replaceAll: false,
        }, intent, exec.signal, policy);
        replacements = spans.length;
      } else {
        try {
          outcome = await ctx.fs.editText(target, {
            oldString: args.Target, newString: args.Replacement, replaceAll: allowMultiple,
          }, intent, exec.signal, policy);
        } catch (error) {
          if (error?.code === 'FS_AMBIGUOUS_EDIT') {
            const count = /matched (\d+) times/u.exec(error.message)?.[1];
            const wrapped = new Error(`Target appears ${count ?? 'multiple'} times in ${args.Path}; add surrounding context to make it unique, or set AllowMultiple to true to replace every occurrence`, { cause: error });
            wrapped.code = error.code;
            throw wrapped;
          }
          throw error;
        }
        const search = normalizeNewlines(args.Target);
        for (let offset = outcome.before.indexOf(search); offset !== -1; offset = outcome.before.indexOf(search, offset + search.length)) {
          replacements++;
        }
      }
      ctx.emit('fs/observed', target, { kind: 'present', version: outcome.version }, exec);
      const path = ctx.fs.processPath(target);
      stageArtifact(args.ArtifactMetadata, path, exec);
      return { path, replacements };
    },
    presentCall: (args) => {
      const edits = Array.isArray(args.Edits) && args.Edits.length > 0
        ? args.Edits
        : args.Target !== undefined || args.Replacement !== undefined
          ? [{ Target: args.Target ?? '', Replacement: args.Replacement ?? '' }]
          : [];
      return {
        card: 'diff', title: `Edit ${args.Path}`, locations: [{ path: args.Path }],
        diffs: edits.map((edit) => ({ path: args.Path, oldText: edit.Target ?? '', newText: edit.Replacement ?? '' })),
      };
    },
  });

  register({
    name: 'run_command',
    description: RUN_COMMAND_DESCRIPTION,
    parameters: {
      Command: { type: 'string', required: true, description: 'The exact command line string to execute.' },
      Summary: { type: 'string', description: "Optional brief 2-5 word summary of the command (e.g. 'Git status check'). Defaults to the first line of Command." },
      WaitMs: { type: 'integer', description: 'Milliseconds to wait before continuing in the background (500 to 10000, default 10000).' },
      IsDaemon: { type: 'boolean', description: 'True for support processes meant to run indefinitely, such as dev servers or watchers.' },
      NotificationTimeoutSeconds: { type: 'integer', description: 'Notify if still running this many seconds after the initial wait. Omit for daemons.' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          output: { type: 'string', required: true },
          exitCode: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
          running: { type: 'boolean', required: true },
          jobId: { type: 'string' },
          signal: { type: 'string' },
        },
      },
      render: (_args, value) => {
        const summary = value.running
          ? `Command is running in the background. Job ID: ${value.jobId}.`
          : value.exitCode === null
            ? `Command stopped before reporting an exit code${value.signal ? ` (${value.signal})` : ''}.`
            : `Command exited with code ${value.exitCode}.`;
        return [{ type: 'text', text: value.output ? `${summary}\n\nCommand output:\n${value.output}` : summary }];
      },
    },
    async execute(args, exec) {
      const policyService = ctx.get('sandboxPolicy');
      const policy = ctx.shell.sandboxMode === undefined ? undefined : policyService.resolve({
        ...(exec.agent ? { session: exec.agent.session } : {}),
      });
      return runCommand(ctx, args, exec, policy, createUserMessage);
    },
    presentCall: (args) => ({ card: 'terminal', title: args.Command, description: deriveCommandSummary(args.Command, args.Summary) }),
  });

  const stepItems = {
    type: 'array', required: true, description: 'The complete step list, replacing the previous list. At most 12 steps.',
    items: {
      type: 'object', additionalProperties: false,
      properties: {
        Title: { type: 'string', required: true, description: 'Short imperative step title.' },
        Status: { type: 'string', required: true, enum: ['pending', 'in_progress', 'done', 'skipped', 'failed'] },
      },
    },
  };
  const stepOutputItems = {
    type: 'array', required: true, description: 'The complete step list, replacing the previous list. At most 12 steps.',
    items: {
      type: 'object', additionalProperties: false,
      properties: {
        title: { type: 'string', required: true, description: 'Short imperative step title.' },
        status: { type: 'string', required: true, enum: ['pending', 'in_progress', 'done', 'skipped', 'failed'] },
      },
    },
  };
  register({
    name: 'update_steps',
    description: UPDATE_STEPS_DESCRIPTION,
    parameters: { Steps: stepItems },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { steps: stepOutputItems } },
      render: () => [{ type: 'text', text: 'OK' }],
      presentationMeta: (_args, value) => ({ steps: value.steps }),
    },
    async execute(args) {
      if (args.Steps.length > 12) throw new Error('update_steps accepts at most 12 steps');
      return { steps: args.Steps.map(({ Title, Status }) => ({ title: Title, status: Status })) };
    },
    presentCall: (args) => ({ card: 'generic', title: 'Update steps', kind: 'other', rawInput: args.Steps }),
  });

  register({
    name: 'search_transcript',
    description: SEARCH_TRANSCRIPT_DESCRIPTION,
    host: 'independent',
    parameters: {
      query: { type: 'string', required: true, description: 'Literal substring or regular expression to search for in the current session transcript.' },
      is_regex: { type: 'boolean', description: 'When true, interpret query as a JavaScript regular expression (max 256 chars). Default false.' },
      case_sensitive: { type: 'boolean', description: 'When true, match case sensitively. Default false.' },
      event_types: {
        type: 'array',
        description: 'Optional filter restricting searched event categories.',
        items: { type: 'string', enum: TRANSCRIPT_EVENT_TYPES },
      },
      seq_from: { type: 'integer', description: 'Inclusive lower seq bound (0-based).' },
      seq_to: { type: 'integer', description: 'Inclusive upper seq bound (0-based).' },
      limit: { type: 'integer', description: `Maximum matching entries to return (1-${TRANSCRIPT_MAX_LIMIT}, default ${TRANSCRIPT_DEFAULT_LIMIT}).` },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          total_scanned: { type: 'integer', required: true },
          total_matches: { type: 'integer', required: true },
          truncated: { type: 'boolean', required: true },
          matches: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                seq: { type: 'integer', required: true },
                event_type: { type: 'string', required: true },
                time: { type: 'integer' },
                snippet: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, value) => {
        if (value.matches.length === 0) {
          return [{ type: 'text', text: `No transcript matches found (scanned ${value.total_scanned} events).` }];
        }
        const lines = [
          `Found ${value.total_matches} match${value.total_matches === 1 ? '' : 'es'} across ${value.total_scanned} events${value.truncated ? ` (showing first ${value.matches.length})` : ''}:`,
        ];
        for (const item of value.matches) {
          const ts = typeof item.time === 'number' ? ` | ${new Date(item.time).toISOString()}` : '';
          lines.push(`[seq=${item.seq} | ${item.event_type}${ts}]\n${item.snippet}`);
        }
        lines.push('Call session_event_read(seq, before, after) to inspect full verbatim event content.');
        return [{ type: 'text', text: lines.join('\n\n') }];
      },
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const session = exec.agent?.session;
      if (!session) throw new Error('search_transcript requires an active session');
      const query = typeof args.query === 'string' ? args.query : '';
      if (query.length === 0) throw new Error('query must not be empty');

      const isRegex = args.is_regex === true;
      const caseSensitive = args.case_sensitive === true;
      let matcher;
      if (isRegex) {
        if (query.length > TRANSCRIPT_MAX_REGEX_LENGTH) {
          throw new Error(`Regular expression query exceeds maximum length of ${TRANSCRIPT_MAX_REGEX_LENGTH} characters`);
        }
        let regex;
        try {
          regex = new RegExp(query, caseSensitive ? 'u' : 'iu');
        } catch (error) {
          throw new Error(`Invalid regular expression: ${error instanceof Error ? error.message : String(error)}`);
        }
        matcher = (text) => {
          const m = regex.exec(text);
          return m ? { index: m.index, length: m[0].length } : null;
        };
      } else {
        const needle = caseSensitive ? query : query.toLowerCase();
        matcher = (text) => {
          const haystack = caseSensitive ? text : text.toLowerCase();
          const idx = haystack.indexOf(needle);
          return idx === -1 ? null : { index: idx, length: needle.length };
        };
      }

      let typeFilter = null;
      if (Array.isArray(args.event_types) && args.event_types.length > 0) {
        for (const item of args.event_types) {
          if (!TRANSCRIPT_EVENT_TYPE_SET.has(item)) {
            throw new Error(`Unsupported event_types value "${item}"; expected one of ${TRANSCRIPT_EVENT_TYPES.join(', ')}`);
          }
        }
        typeFilter = new Set(args.event_types);
      }

      const seqFrom = readInteger(args.seq_from, 'seq_from', 0, 0);
      const seqTo = args.seq_to === undefined ? undefined : readInteger(args.seq_to, 'seq_to', 0, 0);
      if (seqTo !== undefined && seqTo < seqFrom) {
        throw new Error('seq_to must be greater than or equal to seq_from');
      }
      const limit = Math.min(
        TRANSCRIPT_MAX_LIMIT,
        readInteger(args.limit, 'limit', TRANSCRIPT_DEFAULT_LIMIT, 1),
      );

      const cutoffSeq = findCurrentStepCutoff(session);
      const toSeqExclusive = seqTo === undefined ? cutoffSeq : Math.min(cutoffSeq, seqTo + 1);
      const events = await readSessionEventsRange(session, seqFrom, toSeqExclusive);

      const matches = [];
      let totalMatches = 0;
      for (const event of events) {
        if (exec.signal?.aborted) exec.signal.throwIfAborted();
        const segments = extractSearchableSegments(event);
        for (const segment of segments) {
          if (typeFilter && !typeFilter.has(segment.eventType)) continue;
          const hit = matcher(segment.text);
          if (!hit) continue;
          totalMatches += 1;
          if (matches.length < limit) {
            matches.push({
              seq: typeof event.seq === 'number' ? event.seq : 0,
              event_type: segment.eventType,
              ...(typeof event.time === 'number' ? { time: event.time } : {}),
              snippet: buildTranscriptSnippet(segment.text, hit.index, hit.length),
            });
          }
        }
      }

      return {
        total_scanned: events.length,
        total_matches: totalMatches,
        truncated: totalMatches > matches.length,
        matches,
      };
    },
    presentCall: (args) => ({
      card: 'generic',
      title: `Search transcript: ${String(args.query ?? '').slice(0, 60)}`,
      kind: 'search',
    }),
  });
}
