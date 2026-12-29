/** Plan literal edits on one snapshot. This module has no filesystem or write capability. */
const DETAIL_LIMIT = 12;
const SUGGESTION_BYTES = 1024;

/** DSH edits match LF text and restore the file's original line endings on commit. */
export const normalizeNewlines = (text) => text.replaceAll('\r\n', '\n');

/** Match the non-overlapping, left-to-right occurrence semantics of replaceAll. */
function literalOccurrences(content, target) {
  const starts = [];
  for (let from = 0; ;) {
    const at = content.indexOf(target, from);
    if (at === -1) return starts;
    starts.push(at);
    from = at + target.length;
  }
}

/** Locate each target independently; unsuccessful matches never contribute a write span. */
function locate(original, edits, allowMultiple) {
  const spans = [];
  const failures = [];
  edits.forEach((edit, index) => {
    const target = normalizeNewlines(edit.Target);
    if (!target.length) {
      failures.push({ index, reason: 'Target must not be empty' });
      return;
    }
    const starts = literalOccurrences(original, target);
    if (!starts.length) {
      failures.push({ index, reason: 'Target was not found in the file' });
      return;
    }
    if (starts.length > 1 && !allowMultiple) {
      failures.push({ index, reason: `Target appears ${starts.length} times in the file; add surrounding context to make it unique, or set AllowMultiple to true to replace every occurrence` });
      return;
    }
    const replacement = normalizeNewlines(edit.Replacement);
    for (const start of starts) spans.push({ edit: index, start, end: start + target.length, replacement });
  });
  spans.sort((a, b) => a.start - b.start || b.end - a.end || a.edit - b.edit);
  return { spans, failures };
}

/** At most one span per edit can be active. Retain one witness for every distinct pair. */
function conflictPairs(spans) {
  const active = new Set();
  const pairs = new Map();
  for (const right of spans) {
    for (const left of active) {
      if (left.end <= right.start) {
        active.delete(left);
        continue;
      }
      const first = Math.min(left.edit, right.edit) + 1;
      const second = Math.max(left.edit, right.edit) + 1;
      const key = `${first}:${second}`;
      if (!pairs.has(key)) pairs.set(key, { left, right, first, second });
    }
    active.add(right);
  }
  return [...pairs.values()];
}

/** Suggest only a unique partial intersection retained literally at both replacement edges. */
function mergeSuggestion(original, { left, right }) {
  if (left.start === right.start || left.end >= right.end) return;
  if (right.end - left.start + left.replacement.length + right.replacement.length > 2 * SUGGESTION_BYTES) return;
  const shared = original.slice(right.start, left.end);
  if (!left.replacement.endsWith(shared) || !right.replacement.startsWith(shared)) return;
  // Repeated boundary text can also be part of the change; do not guess which copy survived.
  if (left.replacement.indexOf(shared) !== left.replacement.length - shared.length || right.replacement.lastIndexOf(shared) !== 0) return;
  for (const span of [left, right]) {
    const target = original.slice(span.start, span.end);
    if (original.lastIndexOf(target) !== span.start) return;
  }
  const Target = original.slice(left.start, right.end);
  const Replacement = left.replacement + right.replacement.slice(shared.length);
  const suggestion = JSON.stringify({ Target, Replacement });
  if (Target !== Replacement && Buffer.byteLength(suggestion) <= SUGGESTION_BYTES) return suggestion;
}

/** Map just the displayed inclusive endpoints to 1-based lines and UTF-16 columns in one pass. */
function positions(original, pairs) {
  const offsets = pairs.flatMap(({ left, right }) => [left.start, left.end - 1, right.start, right.end - 1]);
  const labels = new Map();
  let line = 1;
  let start = 0;
  let newline = original.indexOf('\n');
  for (const offset of offsets.sort((a, b) => a - b)) {
    while (newline !== -1 && newline < offset) {
      line++;
      start = newline + 1;
      newline = original.indexOf('\n', start);
    }
    labels.set(offset, `L${line}:C${offset - start + 1}`);
  }
  return labels;
}

/** Report all small batches and explicit omission counts for combinatorial failures. */
function diagnostics(original, failures, pairs, suggestion) {
  const shown = pairs.slice(0, DETAIL_LIMIT);
  const locations = positions(original, shown);
  const first = shown[0];
  const lines = [first
    ? `Edits ${first.first} & ${first.second} overlap at ${locations.get(first.right.start)}; no edits were applied.`
    : `edit_file failed at edit ${failures[0].index + 1}; no edits were applied.`];
  for (const { index, reason } of failures.slice(0, DETAIL_LIMIT)) lines.push(`- edit ${index + 1}: ${reason}`);
  if (failures.length > DETAIL_LIMIT) lines.push(`${failures.length - DETAIL_LIMIT} more failed edits omitted.`);
  const range = (span) => `edit ${span.edit + 1} ${locations.get(span.start)}–${locations.get(span.end - 1)}`;
  for (const { left, right } of shown) {
    const nested = left.start === right.start || left.end >= right.end;
    const type = suggestion ? 'shared unchanged context' : nested ? 'nested or identical targets' : 'partial overlap';
    lines.push(`- ${range(left)} vs ${range(right)}: ${type}`);
  }
  if (pairs.length > shown.length) lines.push(`${pairs.length - shown.length} more conflict pairs omitted.`);
  if (suggestion) lines.push(`Suggested merge: ${suggestion}`);
  else lines.push('Rework the targets manually: use unique, non-overlapping text or combine adjacent changes.');
  lines.push('Keep the other edits and resubmit the complete batch for validation.');
  return lines.join('\n');
}

/** Validate every edit against the pre-call snapshot before any write. */
export function planMultiEdit(original, edits, allowMultiple) {
  const { spans, failures } = locate(original, edits, allowMultiple);
  const pairs = conflictPairs(spans);
  if (!failures.length && !pairs.length) return spans;
  const unique = !failures.length && spans.length === edits.length;
  const suggestion = unique && pairs.length === 1 ? mergeSuggestion(original, pairs[0]) : undefined;
  throw new Error(diagnostics(original, failures, pairs, suggestion));
}
