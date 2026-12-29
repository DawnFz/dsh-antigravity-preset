import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { after, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { loadRuntime, packageDir } from './test-support/runtime.mjs';

const host = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));
const { apply } = await loadRuntime('tools.js');
const { compileArgumentNormalizer, commandArgumentForGuard } = await loadRuntime('tool-params.js');
const { assertSupportedJsonSchema, validateJsonSchemaValue } = host('@deepseek-ai/dsh-tools');
const { Context } = host('@deepseek-ai/cordis');
const root = await mkdtemp(join(tmpdir(), 'ag-preset-test-'));
const app = new Context();
const fibers = [];
for (const [pkg, config] of [
  ['dsh-fs-local', { cwd: root }],
  ['dsh-subprocess-local', {}],
  ['dsh-pwsh-local', { cwd: root }],
  ['dsh-jobs-local', { pumpPollMs: 15 }],
]) {
  const fiber = app.plugin(host('@deepseek-ai/' + pkg).default, config);
  fibers.push(fiber);
  await fiber;
}
app.jobs.attachController('test');
const definitions = new Map();
const listeners = new Map();
const observed = [];
const rangeReads = [];
const state = { intent: undefined, attachments: undefined, llm: undefined };
let readsOfWholeText = 0;
const fs = new Proxy(app.fs, {
  get(target, key) {
    if (key === 'readText') return (...args) => { readsOfWholeText++; return target.readText(...args); };
    if (key === 'readByteRange') return async (file, range, signal) => {
      const bytes = await target.readByteRange(file, range, signal);
      rangeReads.push({ offset: range.offset, bytes: bytes.byteLength });
      return bytes;
    };
    const value = target[key];
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
const ctx = {
  loader: { import: async (name) => host(name) },
  tools: { register(tool) { assertSupportedJsonSchema(tool.parameters); definitions.set(tool.name, tool); } },
  fs, jobs: app.jobs, shell: app.shell, shellEnv: { collect: () => ({}) },
  workingDirectory: { ensure: async () => root },
  agents: { turnBoundaryOf: (session) => ({ openTurnStartSeq: 1, lastTurn: 1, lastStepBoundary: session.boundary ?? null }) },
  on: (name, func) => listeners.set(name, func),
  emit: (name, ...args) => observed.push([name, ...args]),
  get: (name) => state[name],
  waterfall: async (_name, _file, _exec, fallback) => state.intent ?? fallback(),
};
await apply(ctx);
after(async () => {
  for (const fiber of fibers.reverse()) await fiber.dispose();
  assert.equal(dirname(root), tmpdir());
  await rm(root, { recursive: true, force: true });
});

function exec(extra = {}) {
  return { callId: 'test-call', rootCallId: 'test-call', signal: new AbortController().signal, ...extra };
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const prop of Object.values(value)) deepFreeze(prop);
  return Object.freeze(value);
}

function assertLosslessJson(value, path = 'meta') {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return;
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${path} must be a finite JSON number`);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assert.notEqual(value[i], undefined, `${path}[${i}] must not be undefined`);
      assertLosslessJson(value[i], `${path}[${i}]`);
    }
    return;
  }
  assert.equal(typeof value, 'object', `${path} must be JSON-compatible`);
  for (const [k, v] of Object.entries(value)) {
    assert.notEqual(v, undefined, `${path}.${k} must not be undefined`);
    assertLosslessJson(v, `${path}.${k}`);
  }
}

async function call(name, args, execution = exec()) {
  const tool = definitions.get(name);
  const value = await tool.execute(args, execution);
  const detached = deepFreeze(structuredClone(value));
  assert.deepEqual(validateJsonSchemaValue(tool.output.schema, detached, ''), []);
  const meta = tool.output.presentationMeta?.(args, detached);
  if (meta !== undefined) assertLosslessJson(meta);
  return { value: detached, rendered: tool.output.render(args, detached), meta };
}

test('registers the seven tools with closed signatures and closed edit grants', async () => {
  const keys = Object.fromEntries([...definitions].map(([name, def]) => [name, Object.keys(def.parameters.properties)]));
  assert.deepEqual(keys, {
    read_file: ['Path', 'StartLine', 'LineCount', 'ByteOffset'],
    write_file: ['Path', 'Content', 'Overwrite', 'Append', 'ArtifactMetadata'],
    edit_file: ['Path', 'Target', 'Replacement', 'Edits', 'AllowMultiple', 'ArtifactMetadata'],
    run_command: ['Command', 'Summary', 'WaitMs', 'IsDaemon', 'NotificationTimeoutSeconds'],
    update_steps: ['Steps'],
    search_transcript: ['Query', 'IsRegex', 'CaseSensitive', 'EventTypes', 'Limit', 'SeqFrom', 'SeqTo'],
    read_transcript: ['Seq', 'Before', 'After', 'ByteOffset'],
  });
  assert.ok([...definitions.values()].every((tool) => tool.parameters.additionalProperties === false));
  const edit = definitions.get('edit_file').parameters;
  assert.deepEqual(edit.required, ['Path']);
  assert.equal(edit.properties.Edits.items.additionalProperties, false);
  assert.deepEqual(edit.properties.Edits.items.required, ['Target', 'Replacement']);
  assert.equal(definitions.get('run_command').parameters.required[0], 'Command');
  assert.equal(definitions.get('update_steps').parameters.properties.Steps.items.additionalProperties, false);
  await assert.rejects(call('read_file', { Path: 'not-needed', StartLine: 1.5 }), { code: 'INVALID_ARGS' });
  await assert.rejects(call('run_command', { Command: 'exit 0', BypassSandbox: true }), { code: 'INVALID_ARGS' });
  await assert.rejects(call('run_command', { Command: 'exit 0', timeoutMs: 1000 }), { code: 'INVALID_ARGS' });
  await assert.rejects(call('edit_file', { Path: 'unused.txt', Target: 'x', Replacement: 'y', timeout: 1 }), { code: 'INVALID_ARGS' });
});

/** Exercise the same compiled schemas used at registration. */
function normalizeToolArguments(name, args) {
  return compileArgumentNormalizer(name, definitions.get(name).parameters)(args);
}

test('argument compatibility: schema-derived names reject policy mistakes and alias collisions', () => {
  const schema = { properties: { NoteText: { type: 'string' }, Next: { type: 'integer' } }, required: ['NoteText'] };
  assert.throws(() => compileArgumentNormalizer('new', schema, { Next: { aliases: ['note_text'] } }), /collision/);
  assert.throws(() => compileArgumentNormalizer('new', schema, { Missing: {} }), /Unknown argument policy/);
  const normalize = compileArgumentNormalizer('new', schema, { NoteText: { omitBlank: true } });
  const input = deepFreeze(JSON.parse('{"note_text":"  ","NEXT":0,"qurey":"","__proto__":"untouched"}'));
  const output = normalize(input);
  assert.deepEqual(output, { NoteText: '  ', Next: 0, qurey: '', ['__proto__']: 'untouched' });
  assert.notEqual(output, input);
});

test('canonical PascalCase calls and lowercase or legacy aliases execute through the same tools', async () => {
  // Pure normalization: current lowercase fields, old names, synonyms and nested keys.
  assert.deepEqual(normalizeToolArguments('run_command', {
    command: 'echo ok', ToolSummary: 'Friendly name', WaitMsBeforeAsync: 1000,
    isDaemon: false, notificationTimeoutSeconds: 5,
  }), {
    Command: 'echo ok', Summary: 'Friendly name', WaitMs: 1000, IsDaemon: false, NotificationTimeoutSeconds: 5,
  });
  assert.deepEqual(normalizeToolArguments('edit_file', {
    path: 'a.js', edits: [{ target: 'old', replacement: 'new' }], artifactmetadata: { summary: 's', userfacing: true, requestfeedback: false },
  }), {
    Path: 'a.js', Edits: [{ Target: 'old', Replacement: 'new' }], ArtifactMetadata: { Summary: 's', UserFacing: true, RequestFeedback: false },
  });
  assert.deepEqual(normalizeToolArguments('update_steps', { steps: [{ Title: 'A', status: 'done' }] }), { Steps: [{ Title: 'A', Status: 'done' }] });
  assert.deepEqual(normalizeToolArguments('search_transcript', { Query: 'panic', isRegex: true, caseSensitive: false }), { Query: 'panic', IsRegex: true, CaseSensitive: false });
  assert.deepEqual(normalizeToolArguments('read_file', { PATH: 'a', count: 2, LIMIT: 2, startline: 3, byteoffset: 0 }), {
    Path: 'a', LineCount: 2, StartLine: 3, ByteOffset: 0,
  });
  assert.deepEqual(normalizeToolArguments('read_file', { Path: 'a', Count: 2, count: 2 }), { Path: 'a', LineCount: 2 });
  assert.deepEqual(normalizeToolArguments('edit_file', {
    path: 'a.js', edits: [{ target: 'old', replacement: 'new' }], Edits: [{ Target: 'old', Replacement: 'new' }],
  }), { Path: 'a.js', Edits: [{ Target: 'old', Replacement: 'new' }] });
  assert.throws(() => normalizeToolArguments('edit_file', {
    Path: 'a.js', edits: [{ target: 'old', replacement: 'new' }], Edits: [{ Target: 'newer', Replacement: 'new' }],
  }), /Conflicting edit_file arguments: "edits" and "Edits" both specify Edits/);
  assert.throws(() => normalizeToolArguments('read_file', { Path: 'a', Count: 2, limit: 3 }), /Conflicting read_file arguments: "Count" and "limit" both specify LineCount/);
  assert.throws(() => normalizeToolArguments('edit_file', { Path: 'a', Target: 'x', target: 'y', Replacement: 'z' }), /Conflicting edit_file arguments: "Target" and "target"/);
  assert.equal(commandArgumentForGuard('run_command', { CommandLine: 'rm -rf tmp' }), 'rm -rf tmp');
  assert.equal(commandArgumentForGuard('pwsh', { command: 'rm -rf tmp' }), 'rm -rf tmp');
  assert.equal(commandArgumentForGuard('run_command', { Command: 'echo a', command: 'echo b' }), '');

  await writeFile(join(root, 'alias.txt'), 'line1\nline2\nline3\n');
  const lowerRead = await call('read_file', { path: 'alias.txt', startLine: 2, lineCount: 1, byteOffset: 0 });
  assert.equal(lowerRead.value.content, 'Showing lines 2-2\n\n2: line2');
  const synonymRead = await call('read_file', { Path: 'alias.txt', Count: 1, Limit: 1 });
  assert.equal(synonymRead.value.content, 'Showing lines 1-1\n\n1: line1');
  await assert.rejects(call('read_file', { Path: 'alias.txt', Count: 1, limit: 2 }), /Conflicting read_file arguments/);

  await call('write_file', { path: 'alias-write.txt', content: 'hello\r\n' });
  assert.equal(await readFile(join(root, 'alias-write.txt'), 'utf8'), 'hello\r\n');

  // Canonical new schema spelling.
  const canonical = await call('run_command', {
    Command: "[Console]::Out.WriteLine('canonical')", Summary: 'Canonical command', WaitMs: 5000, IsDaemon: false,
  });
  assert.equal(canonical.value.exitCode, 0);
  assert.match(canonical.value.output, /canonical/);
  // Legacy Antigravity names and lowerCamel spellings continue to run.
  const legacy = await call('run_command', {
    CommandLine: "[Console]::Out.WriteLine('legacy')", description: 'Legacy command', WaitMsBeforeAsync: 5000, IsDaemon: false,
  });
  assert.equal(legacy.value.exitCode, 0);
  assert.match(legacy.value.output, /legacy/);
  const pres = definitions.get('run_command').presentCall({
    CommandLine: "[Console]::Out.WriteLine('legacy')", ToolSummary: 'Legacy command',
  });
  assert.equal(pres.title, "[Console]::Out.WriteLine('legacy')");
  assert.equal(pres.description, 'Legacy command');
  await assert.rejects(call('run_command', { Command: 'exit 0', workdir: 'C:\\' }), { code: 'INVALID_ARGS' });

  const steps = [{ Title: 'First', Status: 'done' }, { Title: 'Second', Status: 'in_progress' }];
  const updated = await call('update_steps', { Steps: steps });
  assert.deepEqual(updated.value.steps, [{ title: 'First', status: 'done' }, { title: 'Second', status: 'in_progress' }]);
  const mixed = await call('update_steps', { steps: [{ title: 'Legacy title', Status: 'pending' }] });
  assert.deepEqual(mixed.meta.steps, [{ title: 'Legacy title', status: 'pending' }]);
});

test('argument compatibility: file, command and checklist policies preserve business data', async () => {
  const Path = 'argument-matrix.txt';
  const meta = { summary: '  note  ', user_facing: false, request_feedback: false };
  const variants = [
    ['write_file', { pAtH: Path, Content: '', Overwrite: '', Append: null, artifact_metadata: meta },
      { Path, Content: '', ArtifactMetadata: { Summary: '  note  ', UserFacing: false, RequestFeedback: false } }],
    ['read_file', { Path, start_line: '1', count: '02', limit: 2, byte_offset: '0' },
      { Path, StartLine: 1, LineCount: 2, ByteOffset: 0 }],
    ['edit_file', { Path, target: '  ', replacement: '', allow_multiple: false, Edits: [], ArtifactMetadata: null },
      { Path, Target: '  ', Replacement: '', AllowMultiple: false, Edits: [] }],
    ['edit_file', { Path, edits: [{ target: 'a', REPLACEMENT: '  ' }], AllowMultiple: '  ' },
      { Path, Edits: [{ Target: 'a', Replacement: '  ' }] }],
    ['update_steps', { STEPS: [{ title: '  first  ', STATUS: 'done' }] }, { Steps: [{ Title: '  first  ', Status: 'done' }] }],
    ['run_command', { command_line: "  [Console]::Out.WriteLine('matrix')  ", tool_summary: '', description: 'Note', wait_ms_before_async: '5000', is_daemon: false, notification_timeout_seconds: null },
      { Command: "  [Console]::Out.WriteLine('matrix')  ", Summary: 'Note', WaitMs: 5000, IsDaemon: false }],
  ];
  for (const [name, input, expected] of variants) {
    const snapshot = structuredClone(input);
    assert.deepEqual(normalizeToolArguments(name, deepFreeze(input)), expected);
    assert.deepEqual(definitions.get(name).presentCall(input), definitions.get(name).presentCall(expected));
    assert.deepEqual(input, snapshot);
  }
  await call('write_file', variants[0][1]);
  assert.equal(await readFile(join(root, Path), 'utf8'), '');
  await call('write_file', { Path, Append: true, Content: 'a  b' });
  await call('edit_file', variants[2][1]);
  await call('edit_file', variants[3][1]);
  assert.match((await call('read_file', variants[1][1])).value.content, /1:   b$/);
  const cmd = variants.at(-1)[1];
  assert.equal(commandArgumentForGuard('run_command', cmd), definitions.get('run_command').presentCall(cmd).title);
  const receipt = (await call('run_command', cmd)).value;
  assert.equal(receipt.exitCode, 0);
  assert.equal(receipt.output.trim(), 'matrix');
  const read = definitions.get('read_file');
  assert.equal(read.isConcurrencySafe(variants[1][1]), true);
  assert.equal(read.isConcurrencySafe({ Path, Count: 1, Limit: 2 }), false);
});

test('argument compatibility: invalid calls have no command, write or misleading preview', async () => {
  const Path = 'no-side-effects.txt';
  await writeFile(join(root, Path), 'original');
  const Command = `Set-Content ${Path} changed`;
  const edit = { Target: 'original', Replacement: '' };
  for (const [name, args, reason] of [
    ['run_command', { Command: '', command_line: Command }, /Conflicting/],
    ['run_command', { Command: '   ' }, /blank/],
    ['run_command', { Command, IsDaemon: 'false' }, /boolean/],
    ['run_command', { Command, IsDaemon: true, notification_timeout_seconds: '0' }, /omitted for daemon/],
    ['run_command', { Command, WaitMs: '-1' }, /WaitMs/],
    ['write_file', { Path, Content: '', Overwrite: true, Append: true }, /cannot both/],
    ['write_file', { Path, Content: '', Overwrite: 'true' }, /boolean/],
    ['write_file', { Path, Content: '', Append: 'false' }, /boolean/],
    ['write_file', { Path, Content: '', Overwrite: true, artifact_metadata: { summary: 'x', user_facing: 'true', request_feedback: false } }, /boolean/],
    ['edit_file', { Path, ...edit, Edits: [edit] }, /either Edits/],
    ['edit_file', { Path, ...edit, allow_multiple: 'true' }, /boolean/],
    ['edit_file', { Path, Edits: [{ ...edit, replacement: 'conflict' }] }, /Conflicting/],
    ['edit_file', { Path, Edits: [{ ...edit, unknown: null }] }, { code: 'INVALID_ARGS' }],
    ['edit_file', { Path, Edits: [] }, /at least one/],
    ['edit_file', { Path, Edits: [{ Target: '', Replacement: 'foo' }] }, /Target must not be empty/],
    ['update_steps', { steps: [{ title: 'x', status: 'Done' }] }, { code: 'INVALID_ARGS' }],
    ['update_steps', { steps: Array(13).fill({ title: 'x', status: 'done' }) }, /at most 12/],
  ]) {
    await assert.rejects(call(name, deepFreeze(args)), reason);
    assert.equal(definitions.get(name).presentCall(args), undefined, `${name}: ${JSON.stringify(args)}`);
    assert.equal(await readFile(join(root, Path), 'utf8'), 'original');
  }
});

test('line count ranges stop after LineCount lines and clip to EOF', async () => {
  await writeFile(join(root, 'range.txt'), 'first\nsecond\nthird');
  const picked = await call('read_file', { Path: 'range.txt', StartLine: 2, LineCount: 1 });
  assert.match(picked.value.content, /2: second$/);
  assert.equal(picked.value.truncated, false);
  assert.equal(picked.meta.path, join(root, 'range.txt'));
  assert.match((await call('read_file', { Path: 'range.txt', StartLine: 2, LineCount: 50 })).value.content, /2: second\n3: third$/);
  await assert.rejects(call('read_file', { Path: 'range.txt', StartLine: 2, LineCount: 0 }), /LineCount/);
  await assert.rejects(call('read_file', { Path: 'range.txt', StartLine: 2, EndLine: 3 }), { code: 'INVALID_ARGS' });
});

test('2000-line pagination uses raw CRLF offsets relative to StartLine and resumes with absolute numbering', async () => {
  const rows = Array.from({ length: 2600 }, (_, i) => `row ${i + 1}`);
  await writeFile(join(root, 'crlf.txt'), `${rows.join('\r\n')}\r\n`);
  const args = { Path: 'crlf.txt', StartLine: 101, LineCount: 2400 };
  const page = (await call('read_file', args)).value;
  assert.equal(page.content.match(/^\d+: /gm).length, 2000);
  assert.equal(page.byteOffset, Buffer.byteLength(`${rows.slice(100, 2100).join('\r\n')}\r\n`));
  const marker = rangeReads.length;
  const next = (await call('read_file', { ...args, ByteOffset: page.byteOffset })).value;
  assert.match(next.content, /\n2101: row 2101\n/);
  assert.match(next.content, /2500: row 2500$/);
  assert.doesNotMatch(next.content, /2501:/);
  assert.equal(next.truncated, false);
  assert.deepEqual(rangeReads.slice(marker).map((read) => read.offset), [Buffer.byteLength(`${rows.slice(0, 2100).join('\r\n')}\r\n`)]);
});

test('long UTF-8 lines keep a byte-exact cursor and an unnumbered continuation fragment', async () => {
  const line = 'a'.repeat(46079) + '🙂汉字';
  await writeFile(join(root, 'long.txt'), `first\n${line}\nnext`);
  const args = { Path: 'long.txt', StartLine: 2 };
  const page = (await call('read_file', args)).value;
  assert.equal(page.byteOffset, 46079);
  assert.equal(page.truncated, true);
  assert.equal(page.content.includes('�'), false);
  const next = (await call('read_file', { ...args, ByteOffset: page.byteOffset })).value;
  assert.match(next.content, /\n\n🙂汉字\n3: next$/u);
  assert.equal(next.truncated, false);
  await assert.rejects(call('read_file', { ...args, ByteOffset: 46080 }), /invalid UTF-8/);
});

test('limits a large file with a long ASCII line to 46080 source bytes', async () => {
  await writeFile(join(root, 'byte-cap.txt'), 'a'.repeat(50_000));
  const result = (await call('read_file', { Path: 'byte-cap.txt' })).value;
  assert.equal(result.byteOffset, 46080);
  assert.match(result.content, /1: a+$/);
  assert.equal((await call('read_file', { Path: 'byte-cap.txt', ByteOffset: result.byteOffset })).value.truncated, false);
});

test('image route emits a durable attachment block, and unsupported media is explicit', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM9sAAAAASUVORK5CYII=', 'base64');
  await writeFile(join(root, 'image.png'), png);
  await writeFile(join(root, 'document.pdf'), '%PDF-1.7');
  const execution = exec({ agent: { session: { requestHeader: () => ({ config: { provider: 'unit', model: 'image' } }) } } });
  state.llm = { resolveModelInfo: async () => ({ inputModalities: ['text', 'image'] }) };
  state.attachments = {
    imageLimits: { maxImageBytes: 1024, maxMessageImageBytes: 1024, mediaTypes: ['image/png'] },
    async saveImage(input) {
      assert.deepEqual(Buffer.from(input.data), png);
      assert.equal(input.name, 'image.png');
      return { attachmentId: 'sha256:' + '0'.repeat(64), mediaType: input.mediaType, name: input.name, width: 1, height: 1, bytes: input.data.byteLength };
    },
  };
  try {
    const imgResult = await call('read_file', { Path: 'image.png' }, execution);
    assert.equal(imgResult.rendered[1].type, 'image');
    assert.equal(imgResult.meta.path, join(root, 'image.png'));
    await assert.rejects(call('read_file', { Path: 'document.pdf' }), /cannot pass .pdf/);
  } finally {
    state.llm = state.attachments = undefined;
  }
});

test('creates parent directories, protects existing files, and only reads data for append', async () => {
  const Path = 'nested/create.txt';
  const full = join(root, Path);
  const before = readsOfWholeText;
  const created = await call('write_file', { Path, Content: 'original' });
  assert.equal(created.value.operation, 'create');
  assert.equal(created.meta.path, full);
  await assert.rejects(call('write_file', { Path, Content: 'unexpected' }), /File already exists/);
  await assert.rejects(call('write_file', { Path, Content: 'unexpected', Append: true, Overwrite: true }), /cannot both/);
  assert.equal(await readFile(full, 'utf8'), 'original');
  assert.equal((await call('write_file', { Path, Content: '\ufeffoverwrite\r\n', Overwrite: true })).value.operation, 'update');
  await call('write_file', { Path, Content: 'append', Append: true });
  assert.equal(await readFile(full, 'utf8'), '\ufeffoverwrite\r\nappend');
  assert.equal(readsOfWholeText, before);
  assert.equal((await call('write_file', { Path: 'created-by-append.txt', Content: 'data', Append: true })).value.operation, 'create');
});

test('edit_file requires a unique Target by default, supports AllowMultiple and aliases, and honors stale policy', async () => {
  const Path = 'repeated.txt';
  const full = join(root, Path);
  await writeFile(full, 'find\r\nfind\r\nend');
  await assert.rejects(call('edit_file', { Path, Target: 'find', Replacement: '$&' }), (error) => {
    assert.equal(error.code, 'FS_AMBIGUOUS_EDIT');
    assert.match(error.message, /Target appears 2 times/);
    assert.match(error.message, /AllowMultiple to true/);
    assert.doesNotMatch(error.message, /replace_all/);
    return true;
  });
  assert.equal(await readFile(full, 'utf8'), 'find\r\nfind\r\nend', 'ambiguous default must not write');

  const result = await call('edit_file', { Path, Target: 'find', Replacement: '$&', AllowMultiple: true });
  assert.equal(result.value.replacements, 2);
  assert.equal(result.meta.path, full);
  assert.match(result.rendered[0].text, /Made 2 replacements/);
  assert.equal(await readFile(full, 'utf8'), '$&\r\n$&\r\nend');

  // Lowercase aliases for both the canonical fields and the new switch.
  const alias = await call('edit_file', { path: Path, target: '$&', replacement: 'one', allowmultiple: true });
  assert.equal(alias.value.replacements, 2);
  assert.equal(await readFile(full, 'utf8'), 'one\r\none\r\nend');

  const unique = await call('edit_file', { Path, target: 'end', Replacement: 'END' });
  assert.equal(unique.value.replacements, 1);
  assert.equal(await readFile(full, 'utf8'), 'one\r\none\r\nEND');

  state.intent = { version: 'stale' };
  try { await assert.rejects(call('edit_file', { Path, Target: 'END', Replacement: '' }), { code: 'FS_STALE_VERSION' }); }
  finally { state.intent = undefined; }
  await assert.rejects(call('edit_file', { Path, Target: 'absent', Replacement: '' }), { code: 'FS_EDIT_NOT_FOUND' });
  assert.ok(observed.some(([name, , value]) => name === 'fs/observed' && value.kind === 'present'));
});

test('edit_file Edits applies non-overlapping snapshot edits once, reports count, and preserves CRLF', async () => {
  const Path = 'multi.txt';
  const full = join(root, Path);
  await writeFile(full, 'alpha\r\nbeta\r\ngamma\r\nomega\r\n');
  const args = {
    path: Path,
    edits: [
      { target: 'alpha\nbeta', replacement: 'A\nB' },
      { Target: 'gamma', Replacement: 'G' },
      { Target: 'omega', replacement: '' },
    ],
    allowMultiple: false,
  };
  const result = await call('edit_file', args);
  assert.equal(result.value.replacements, 3);
  assert.equal(result.meta.path, full);
  assert.match(result.rendered[0].text, /Made 3 replacements/);
  assert.equal(await readFile(full, 'utf8'), 'A\r\nB\r\nG\r\n\r\n');
  const pres = definitions.get('edit_file').presentCall(args);
  assert.equal(pres.card, 'diff');
  assert.equal(pres.diffs.length, 3);
  assert.deepEqual(pres.diffs.map((d) => [d.oldText, d.newText]), [
    ['alpha\nbeta', 'A\nB'], ['gamma', 'G'], ['omega', ''],
  ]);
});

test('edit_file Edits is all-or-nothing, reports every failing edit, and honors stale intent', async () => {
  const Path = 'atomic.txt';
  const full = join(root, Path);
  const original = 'one\ntwo\ntwo\nthree\n';
  await writeFile(full, original);
  await assert.rejects(call('edit_file', {
    Path,
    Edits: [
      { Target: 'one', Replacement: 'ONE' },
      { Target: 'missing', Replacement: 'X' },
      { Target: 'two', Replacement: 'TWO' },
      { Target: '', Replacement: 'X' },
    ],
  }), (error) => {
    assert.match(error.message, /no edits were applied/);
    assert.match(error.message, /edit 2: Target was not found/);
    assert.match(error.message, /edit 3: Target appears 2 times.*AllowMultiple to true/);
    assert.match(error.message, /edit 4: Target must not be empty/);
    assert.doesNotMatch(error.message, /edit 1:/);
    return true;
  });
  assert.equal(await readFile(full, 'utf8'), original);

  state.intent = { version: 'stale' };
  try {
    await assert.rejects(call('edit_file', {
      Path, Edits: [{ Target: 'one', Replacement: 'ONE' }, { Target: 'three', Replacement: 'THREE' }],
    }), { code: 'FS_STALE_VERSION' });
  } finally { state.intent = undefined; }
  assert.equal(await readFile(full, 'utf8'), original);
});

test('edit_file Edits rejects overlaps and matches every Target against the pre-call snapshot', async () => {
  const Path = 'overlap.txt';
  const full = join(root, Path);
  await writeFile(full, 'abcdef\n');
  await assert.rejects(call('edit_file', {
    Path,
    Edits: [{ Target: 'abcd', Replacement: 'X' }, { Target: 'cdef', Replacement: 'Y' }],
  }), (error) => {
    assert.match(error.message, /^Edits 1 & 2 overlap at L1:C3; no edits were applied\./);
    assert.match(error.message, /edit 1 L1:C1–L1:C4.*edit 2 L1:C3–L1:C6/);
    assert.doesNotMatch(error.message, /Suggested merge|unchanged context/);
    return true;
  });
  assert.equal(await readFile(full, 'utf8'), 'abcdef\n');

  // Adjacent edits are not overlapping and both apply.
  const adjacent = await call('edit_file', {
    Path, Edits: [{ Target: 'abc', Replacement: 'ABC' }, { Target: 'def', Replacement: 'DEF' }],
  });
  assert.equal(adjacent.value.replacements, 2);
  assert.equal(await readFile(full, 'utf8'), 'ABCDEF\n');

  // The second Target exists only after applying the first, so it must fail.
  await writeFile(full, 'foo\n');
  await assert.rejects(call('edit_file', {
    Path, Edits: [{ Target: 'foo', Replacement: 'bar' }, { Target: 'bar', Replacement: 'baz' }],
  }), /edit 2: Target was not found/);
  assert.equal(await readFile(full, 'utf8'), 'foo\n');
});

/** Capture a refused batch and verify no bytes or success observations escaped. */
async function refusedBatch(original, Edits, AllowMultiple = false) {
  const Path = 'refused-batch.txt';
  const path = join(root, Path);
  await writeFile(path, original);
  const count = observed.length;
  let message;
  await assert.rejects(call('edit_file', deepFreeze({ Path, Edits, AllowMultiple })), (error) => {
    message = error.message;
    return /no edits were applied/u.test(message);
  });
  assert.equal(await readFile(path, 'utf8'), original);
  assert.equal(observed.length, count);
  return { Path, path, message };
}

/** Make the overlap fixtures read like the replacement notation in the issue. */
const change = (Target, Replacement) => ({ Target, Replacement });

test('edit_file enumerates all 231 pairs and 1771 triples of intervals, including duplicates', async () => {
  const { planMultiEdit } = await loadRuntime('edit-plan.js');
  const original = 'ABCDEF';
  const intervals = [];
  for (let i = 0; i < original.length; i++) {
    for (let end = i + 1; end <= original.length; end++) intervals.push(original.slice(i, end));
  }
  let checked = 0;
  /** Independent oracle: unique source characters expose any nonempty intersection. */
  function check(targets) {
    const expected = [];
    for (const [a, left] of targets.entries()) {
      for (let b = a + 1; b < targets.length; b++) {
        if ([...left].some((char) => targets[b].includes(char))) expected.push(`${a + 1}:${b + 1}`);
      }
    }
    const plan = () => planMultiEdit(original, targets.map((target) => change(target, '')), false);
    if (!expected.length) assert.equal(plan().length, targets.length);
    else assert.throws(plan, (error) => {
      const pairs = [...error.message.matchAll(/- edit (\d+) L.*? vs edit (\d+) L/gu)];
      assert.deepEqual(pairs.map(([, a, b]) => [a, b].sort().join(':')).sort(), expected, targets.join(', '));
      return true;
    });
    checked++;
  }
  for (const [i, a] of intervals.entries()) {
    for (let j = i; j < intervals.length; j++) {
      check([a, intervals[j]]);
      for (const c of intervals.slice(j)) check([a, intervals[j], c]);
    }
  }
  assert.equal(checked, 231 + 1771);
});

test('edit_file reports all distinct nested conflicts once, with bounded first-line diagnostics', async () => {
  const { message } = await refusedBatch('top\r\nABCDEF', [change('ABCDEF', 'x'), change('BCDE', 'y'), change('CD', 'z')]);
  assert.match(message, /^Edits 1 & 2 overlap at L2:C2; no edits were applied\./);
  assert.deepEqual([...message.matchAll(/- edit (\d+) L.*? vs edit (\d+) L/gu)].map(([, a, b]) => a + b), ['12', '13', '23']);
  assert.match(message, /nested|contained/);
  assert.doesNotMatch(message, /Suggested merge/);
  const many = await refusedBatch('abc', Array.from({ length: 50 }, () => change('abc', 'x')));
  const omitted = Number(/(\d+) more conflict pairs omitted/u.exec(many.message)?.[1]);
  assert.equal(omitted + [...many.message.matchAll(/ vs edit /gu)].length, 1225);
  assert.ok(many.message.length < 6000);
});

test('edit_file gives a read-only merge for one preserved boundary; retry rechecks the entire batch', async () => {
  for (const [original, first, second, merged, expected] of [
    ['ABC!', change('AB', 'XB'), change('BC', 'BY'), change('ABC', 'XBY'), 'XBY'],
    ['ABA!', change('AB', 'XB'), change('BA', 'BY'), change('ABA', 'XBY'), 'XBY'],
    ['ABC!', change('AB', 'B'), change('BC', 'B'), change('ABC', 'B'), 'B'],
    ['a\r\nmid\r\nb!', change('a\r\nmid\r\n', 'A\r\nmid\r\n'), change('mid\nb', 'mid\nB'), change('a\nmid\nb', 'A\nmid\nB'), 'A\r\nmid\r\nB'],
    ['a\nb!', change('a\n', 'A\n'), change('\nb', '\nB'), change('a\nb', 'A\nB'), 'A\nB'],
  ]) {
    for (const pair of [[first, second], [second, first]]) {
      const other = change('!', '');
      const { message, Path, path } = await refusedBatch(original, [other, ...pair]);
      assert.match(message, /unchanged context/);
      assert.match(message, /keep the other edits.*complete batch/i);
      const suggested = JSON.parse(/Suggested merge: (.+)/u.exec(message)?.[1]);
      assert.deepEqual(suggested, merged);
      const retry = { Path, Edits: [other, suggested] };
      assert.equal(definitions.get('edit_file').presentCall(retry).diffs.length, 2);
      state.intent = { version: 'stale' };
      try { await assert.rejects(call('edit_file', retry), { code: 'FS_STALE_VERSION' }); }
      finally { state.intent = undefined; }
      assert.equal(await readFile(path, 'utf8'), original);
      assert.equal((await call('edit_file', retry)).value.replacements, 2);
      assert.equal(await readFile(path, 'utf8'), expected);
    }
  }
});

test('edit_file withholds suggestions for ambiguous, modified, repeated, linked or oversized boundaries', async () => {
  const long = 'x'.repeat(5000);
  for (const [original, edits, allow] of [
    ['ABC', [change('AB', 'XX'), change('BC', 'BY')]],
    ['ABC', [change('AB', 'XB'), change('BC', 'Y')]],
    ['ABC', [change('AB', 'XBB'), change('BC', 'BY')]],
    ['ABC', [change('ABC', 'XBC'), change('BC', 'BY')]],
    ['ABC', [change('AB', 'XB'), change('BC', 'BY'), change('missing', '')]],
    ['ABCD', [change('AB', 'XB'), change('BC', 'BYC'), change('CD', 'CZ')]],
    ['ABA', [change('A', 'X'), change('A', 'Y')], true],
    ['ABC ABC', [change('AB', 'XB'), change('BC', 'BY')], true],
    ['ABC ABC', [change('AB', 'XB'), change('BC', 'BY')]],
    [`${long}BC`, [change(`${long}B`, 'XB'), change('BC', 'BY')]],
  ]) {
    const { message } = await refusedBatch(original, edits, allow);
    assert.doesNotMatch(message, /Suggested merge|unchanged context/);
    assert.match(message, /rework|unique/i);
    assert.ok(message.length < 3000);
  }
});

test('edit_file Edits honors AllowMultiple per Target and validates its shape', async () => {
  const Path = 'multi-allow.txt';
  const full = join(root, Path);
  await writeFile(full, 'x x\nx y\n');
  await assert.rejects(call('edit_file', { Path, Edits: [{ Target: 'x', Replacement: 'Z' }] }), /Target appears 3 times/);
  assert.equal(await readFile(full, 'utf8'), 'x x\nx y\n');
  const result = await call('edit_file', {
    Path, AllowMultiple: true, Edits: [{ Target: 'x', Replacement: 'Z' }, { Target: 'y', Replacement: 'Y' }],
  });
  assert.equal(result.value.replacements, 4);
  assert.equal(await readFile(full, 'utf8'), 'Z Z\nZ Y\n');

  await assert.rejects(call('edit_file', { Path, Target: 'Z', Replacement: 'Q', Edits: [{ Target: 'Q', Replacement: 'R' }] }), /either Edits or Target and Replacement/);
  await assert.rejects(call('edit_file', { Path, Target: 'Z' }), /requires Target and Replacement/);
  await assert.rejects(call('edit_file', { Path, Replacement: 'Q' }), /requires Target and Replacement/);
  await assert.rejects(call('edit_file', { Path, Edits: [] }), /at least one edit/);
  await assert.rejects(call('edit_file', { Path, Edits: [{ Target: 'Z' }] }), { code: 'INVALID_ARGS' });
  const many = Array.from({ length: 51 }, (_, i) => ({ Target: `missing-${i}`, Replacement: '' }));
  await assert.rejects(call('edit_file', { Path, Edits: many }), /at most 50 edits/);
  assert.equal(await readFile(full, 'utf8'), 'Z Z\nZ Y\n');
});

test('edit_file ignores empty placeholders for mutually exclusive modes and preserves deletion semantics', async () => {
  const Path = 'placeholders.txt';
  const full = join(root, Path);
  const meta = { RequestFeedback: false, Summary: 'Internal note', UserFacing: false };

  // 1. Edits + Target: "" + Replacement: "" (with AllowMultiple: false and non-user-facing ArtifactMetadata)
  await writeFile(full, 'alpha\nbeta\ngamma\n');
  const bothEmptyArgs = {
    AllowMultiple: false,
    ArtifactMetadata: meta,
    Edits: [
      { Target: 'alpha', Replacement: 'ALPHA' },
      { Target: 'beta', Replacement: 'BETA' },
    ],
    Path,
    Replacement: '',
    Target: '',
  };
  const bothEmpty = await call('edit_file', bothEmptyArgs);
  assert.equal(bothEmpty.value.replacements, 2);
  assert.equal(await readFile(full, 'utf8'), 'ALPHA\nBETA\ngamma\n');
  const multiPres = definitions.get('edit_file').presentCall(bothEmptyArgs);
  assert.deepEqual(multiPres.diffs.map((d) => [d.oldText, d.newText]), [
    ['alpha', 'ALPHA'],
    ['beta', 'BETA'],
  ]);

  // 2. Edits + single empty string (Target: "", Replacement: "", and lowercase alias target: "")
  assert.equal((await call('edit_file', { Path, Edits: [{ Target: 'ALPHA', Replacement: 'a1' }], Target: '' })).value.replacements, 1);
  const nullable = { Path, Edits: [{ Target: 'a1', Replacement: 'a2' }], Target: null, Replacement: null };
  assert.equal(definitions.get('edit_file').presentCall(nullable)?.diffs[0].newText, 'a2');
  assert.equal((await call('edit_file', nullable)).value.replacements, 1);
  await assert.rejects(call('edit_file', { Path, Target: 'a2', Replacement: null }), /missing Replacement/);
  assert.equal((await call('edit_file', { Path, Target: 'a2', Replacement: 'a1' })).value.replacements, 1);
  assert.equal((await call('edit_file', { Path, Edits: [{ Target: 'BETA', Replacement: 'b1' }], Replacement: '' })).value.replacements, 1);
  assert.equal((await call('edit_file', { Path, Edits: [{ Target: 'gamma', Replacement: 'g1' }], target: '' })).value.replacements, 1);
  assert.equal(await readFile(full, 'utf8'), 'a1\nb1\ng1\n');

  // 3. Edits + non-empty Target / Replacement (or both) still reject with field names and Edits count
  const beforeConflict = await readFile(full, 'utf8');
  await assert.rejects(call('edit_file', {
    Path,
    Edits: [{ Target: 'a1', Replacement: 'X' }, { Target: 'b1', Replacement: 'Y' }],
    Target: 'g1',
    Replacement: '',
  }), (error) => {
    assert.match(error.message, /either Edits or Target and Replacement/);
    assert.match(error.message, /Edits with 2 edits/);
    assert.match(error.message, /non-empty Target\b/);
    assert.doesNotMatch(error.message, /Target and Replacement;/);
    return true;
  });
  await assert.rejects(call('edit_file', {
    Path,
    Edits: [{ Target: 'a1', Replacement: 'X' }],
    Target: '',
    Replacement: 'oops',
  }), (error) => {
    assert.match(error.message, /either Edits or Target and Replacement/);
    assert.match(error.message, /Edits with 1 edit\b/);
    assert.match(error.message, /non-empty Replacement\b/);
    return true;
  });
  await assert.rejects(call('edit_file', {
    Path,
    Edits: [{ Target: 'a1', Replacement: 'X' }],
    Target: 'g1',
    Replacement: 'G1',
  }), (error) => {
    assert.match(error.message, /either Edits or Target and Replacement/);
    assert.match(error.message, /non-empty Target and Replacement/);
    return true;
  });
  assert.equal(await readFile(full, 'utf8'), beforeConflict);

  // 4. Edits: [] + valid single edit runs and presentCall shows the single diff (not diffs: [])
  const emptyEditsSingleArgs = { Path, Edits: [], Target: 'a1', Replacement: 'A1' };
  assert.equal((await call('edit_file', emptyEditsSingleArgs)).value.replacements, 1);
  assert.equal(await readFile(full, 'utf8'), 'A1\nb1\ng1\n');
  const singlePres = definitions.get('edit_file').presentCall(emptyEditsSingleArgs);
  assert.deepEqual(singlePres.diffs, [{ path: Path, oldText: 'a1', newText: 'A1' }]);

  // 5. Edits: [] + single deletion (Replacement: "") preserves deletion semantics and preview
  const emptyEditsDeleteArgs = { Path, Edits: [], Target: 'b1\n', Replacement: '' };
  assert.equal((await call('edit_file', emptyEditsDeleteArgs)).value.replacements, 1);
  assert.equal(await readFile(full, 'utf8'), 'A1\ng1\n');
  const deletePres = definitions.get('edit_file').presentCall(emptyEditsDeleteArgs);
  assert.deepEqual(deletePres.diffs, [{ path: Path, oldText: 'b1\n', newText: '' }]);

  // 6. Edits: [] alone / with empty strings -> at least one edit; Edits: [] + partial single -> missing field
  await assert.rejects(call('edit_file', { Path, Edits: [], Target: '', Replacement: '' }), /at least one edit/);
  await assert.rejects(call('edit_file', { Path, Edits: [], Target: 'A1' }), /requires Target and Replacement.*missing Replacement/);
  assert.equal(await readFile(full, 'utf8'), 'A1\ng1\n');
});

test('an explicitly user-facing artifact is staged only for successful tool results', async () => {
  const events = [];
  const execution = exec({ callId: 'artifact-call-1', agent: { session: { append: (...args) => events.push(args) } } });
  const args = { Path: 'artifact.txt', Content: 'draft', ArtifactMetadata: { Summary: 'Review this file', UserFacing: true, RequestFeedback: true } };
  await call('write_file', args, execution);
  assert.equal(events.length, 0);
  // Simulate DSH passing a detached/distinct exec wrapper sharing callId on tools/result.
  listeners.get('tools/result')({ callId: 'artifact-call-1' }, { isError: false });
  assert.equal(events[0][0], 'deliverables/presented');
  assert.match(events[0][1].files[0].description, /Review this file.*Feedback/);
});

test('immediate PowerShell result preserves nonzero exit, output, and removes the temporary job', async () => {
  const result = await call('run_command', { command: "[Console]::Out.WriteLine('foreground'); exit 7", summary: 'Check foreground exit', waitMs: 5000 });
  assert.equal(result.value.running, false);
  assert.equal(result.value.exitCode, 7);
  assert.match(result.rendered[0].text, /Command exited with code 7\.\s+Command output:\s+foreground/);
  assert.equal(app.jobs.list().length, 0);
});

test('run_command accepts minimal { command } with default summary/waitMs and rejects blank command', async () => {
  const result = await call('run_command', { command: "[Console]::Out.WriteLine('minimal')" });
  assert.equal(result.value.running, false);
  assert.equal(result.value.exitCode, 0);
  assert.match(result.value.output, /minimal/);
  const pres = definitions.get('run_command').presentCall({ command: "[Console]::Out.WriteLine('minimal')" });
  assert.equal(pres.description, "[Console]::Out.WriteLine('minimal')");
  await assert.rejects(call('run_command', { command: '   ' }), /must not be blank/);
});

test('wait expiry detaches the same command, with later output and exit available in DSH jobs', async () => {
  const { value } = await call('run_command', {
    command: "[Console]::Out.WriteLine('first'); [System.Threading.Thread]::Sleep(1700); [Console]::Out.WriteLine('last'); exit 0",
    summary: 'Check background continuity', waitMs: 500,
  });
  assert.equal(value.running, true);
  assert.match(value.jobId, /^run-command-/);
  assert.equal((await app.jobs.wait(value.jobId, 6000)).status, 'completed');
  const later = app.jobs.read(value.jobId).chunks.map((chunk) => chunk.text).join('');
  assert.match(`${value.output}\n${later}`, /first[\s\S]*last/);
  assert.equal((`${value.output}\n${later}`.match(/first/g) ?? []).length, 1);
  app.jobs.remove(value.jobId);
});

test('caller cancellation stops and removes the in-progress command', async () => {
  const execution = exec({ signal: AbortSignal.timeout(180) });
  await assert.rejects(call('run_command', {
    command: '[System.Threading.Thread]::Sleep(6000)', summary: 'Check cancellation', waitMs: 5000,
  }, execution), { name: 'AbortError' });
  assert.equal(app.jobs.list().length, 0);
});

async function loadClient(react = {}) {
  let client, definition;
  const slots = new Map();
  const locales = new Map();
  const script = await readFile(join(packageDir, 'client.js'), 'utf8');
  runInNewContext(script, { window: { __ModuleLoader__: { load(module) { client = module; } } } });
  assert.equal(client.id, 'dsh-antigravity-preset');
  client.factory((name) => {
    assert.equal(name, 'react');
    return react;
  }).apply({
    effect: (callback) => callback(), locale: { register: (name, value) => locales.set(name, value) },
    uiConversation: { events: { register(value) { definition = value; } } },
    slots: {
      inject(_name, callback) {
        const installed = callback();
        if (typeof installed?.next === 'function') for (const _ of installed) { /* Run scoped registrations. */ }
      },
      register: (options, component) => { slots.set(`${options.name}:${options.key}`, { options, component }); },
    },
  });
  return { definition, slots, locales, script };
}

test('five-status checklist is persisted and the Web module contributes one replayable card per turn', async () => {
  const steps = ['pending', 'in_progress', 'done', 'skipped', 'failed'].map((status) => ({ title: `<${status}>`, status }));
  const result = await call('update_steps', { steps });
  assert.deepEqual(result.meta, { steps });
  assert.equal(result.rendered[0].text, 'OK');
  assert.deepEqual((await call('update_steps', { steps: [steps[2]] })).meta.steps, [steps[2]]);
  await assert.rejects(call('update_steps', { steps: Array(13).fill(steps[0]) }), /at most 12/);

  const { definition, slots, script } = await loadClient();
  assert.ok(slots.has(`conversation.chat.node:${definition.kind}`));
  assert.match(script, /prefers-reduced-motion: reduce/);

  const startTurn = (seq, turn = 3) => ({ type: 'turn/start', seq, data: { turn } });
  const startStep = (seq, step = 1, turn = 3) => ({ type: 'step/start', seq, data: { turn, step } });
  const startCall = (id, seq, turn = 3, name = 'update_steps') => ({ type: 'tool/call', seq, data: { turn, callId: id, name } });
  const finishCall = (id, seq, meta, isError = false, turn = 3) => ({
    type: 'tool/result', seq, data: { turn, message: { source: { callId: id }, isError }, meta },
  });
  const assistantMsg = (seq, content, turn = 3) => ({ type: 'assistant/message', seq, data: { turn, message: { content } } });
  const endTurn = (seq, turn = 3) => ({ type: 'turn/end', seq, data: { turn } });

  const turnLocation = { kind: 'turn', turn: { turn: 3 } };
  const stepLocation = (step) => ({ kind: 'step', step: { step }, turn: { turn: 3 } });
  const start = { event: startTurn(8), location: turnLocation };
  const context = { start, key: 'antigravity-steps:3', id: '3', state: definition.start({}, start) };
  const push = (event) => { context.state = definition.update(context, { event }); };

  const plain = (value) => (value && typeof value === 'object' ? { ...value } : value);
  assert.deepEqual(plain(definition.match['turn/start'](start.event)), { id: '3', role: 'start' });
  assert.deepEqual(plain(definition.match['turn/start'](startTurn(30, 4))), { id: '4', role: 'start' });
  assert.deepEqual(plain(definition.match['step/start'](startStep(9))), { id: '3', role: 'update' });
  assert.deepEqual(plain(definition.match['tool/call'](startCall('a', 11))), { id: '3', role: 'update' });
  assert.equal(definition.match['tool/call'](startCall('f1', 10, 3, 'search_transcript')), null);
  assert.equal(definition.match['tool/call']({ data: { turn: 3, name: 'some-other-tool' } }), null);
  assert.deepEqual(plain(definition.match['assistant/message'](assistantMsg(10, [{ type: 'text', text: 'Intro' }]))), { id: '3', role: 'update' });
  assert.equal(definition.match['assistant/message'](assistantMsg(10, [{ type: 'reasoning', text: 'Thinking' }])), null);
  assert.equal(definition.match['assistant/message'](assistantMsg(10, [{ type: 'tool-call', id: 'tc0', name: 'read_file' }])), null);
  assert.equal(definition.match['assistant/message'](assistantMsg(10, [{ type: 'text', text: '   \n' }])), null);
  assert.deepEqual(plain(definition.match['turn/end'](endTurn(41))), { id: '3', role: 'update' });

  const success = finishCall('a', 13, result.meta);
  assert.deepEqual(plain(definition.match['tool/result'](success)), { id: '3', role: 'update' });
  assert.equal(definition.match['tool/result'](finishCall('a', 13, result.meta, true)), null);
  assert.equal(definition.match['tool/result'](finishCall('a', 13, { steps: [] })), null);
  assert.equal(definition.match['tool/result'](finishCall('a', 13, { steps: [{ title: 'invalid', status: 'unknown' }] })), null);

  const proseWithTool = assistantMsg(22, [
    { type: 'text', text: 'Phase 1 complete.' },
    { type: 'tool-call', id: 'tc1', name: 'run_command' },
  ]);
  const textOnlyProse = assistantMsg(30, [{ type: 'text', text: 'Waiting for follow-up.' }]);
  assert.equal(definition.publication({ event: startTurn(8) }), 'none');
  assert.equal(definition.publication({ event: startCall('a', 11) }), 'none');
  assert.equal(definition.publication({ event: textOnlyProse }), 'none');
  assert.equal(definition.publication({ event: proseWithTool }), 'immediate');
  assert.equal(definition.publication({ event: success }), 'immediate');
  assert.equal(definition.publication({ event: startStep(9) }), 'immediate');
  assert.equal(definition.publication({ event: endTurn(41) }), 'immediate');

  // Pre-steps silence (including intro prose before first update_steps result)
  assert.equal(definition.buildViewNode(context), null);
  push(startStep(9));
  push(assistantMsg(10, [{ type: 'text', text: 'Intro' }, { type: 'tool-call', id: 'tc0', name: 'update_steps' }]));
  push(startCall('a', 11));
  push(finishCall('other-tool', 12, result.meta));
  assert.equal(definition.buildViewNode(context), null);

  // Pure tool/thinking steps stay pinned without splitting the live status bar
  push(success);
  const live = definition.buildViewNode(context);
  assert.equal(live.groupTree, 'turn');
  assert.equal(live.anchorSeq, 13);
  assert.equal(live.data.running, true);
  assert.deepEqual(live.data.steps, steps);

  push(startStep(15, 2));
  push(assistantMsg(16, [
    { type: 'reasoning', text: 'Still checking' },
    { type: 'tool-call', id: 'tc-steps-2', name: 'update_steps' },
  ]));
  push(startCall('b', 17));
  push(finishCall('b', 18, { steps: [steps[2]] }));
  push(startStep(20, 3));
  const latest = definition.buildViewNode(context);
  assert.equal(latest.key, live.key);
  assert.equal(latest.anchorSeq, 13);
  assert.deepEqual(latest.data.steps, [steps[2]]);

  // Prose + tool-call moves card directly below prose (seq + 0.01) and above tool calls (seq + 1+)
  push(proseWithTool);
  const afterProse = definition.buildViewNode(context);
  assert.equal(afterProse.key, live.key);
  assert.equal(afterProse.anchorSeq, 22.01);

  push(startStep(25, 4));
  push(startCall('c', 26));
  push(finishCall('c', 27, { steps }));
  const afterToolUpdate = definition.buildViewNode(context);
  assert.equal(afterToolUpdate.anchorSeq, 22.01);
  assert.deepEqual(afterToolUpdate.data.steps, steps);

  // Text-only prose defers move until a subsequent step starts (stays above final reply on turn/end)
  push(textOnlyProse);
  assert.equal(definition.buildViewNode(context).anchorSeq, 22.01);
  push(startStep(32, 5));
  assert.equal(definition.buildViewNode(context).anchorSeq, 30.01);

  push(assistantMsg(40, [{ type: 'text', text: 'All done.' }]));
  assert.equal(definition.buildViewNode(context).anchorSeq, 30.01);
  push(endTurn(41));
  const finished = definition.buildViewNode(context);
  assert.equal(finished.data.running, false);
  assert.equal(finished.anchorSeq, 30.01);

  push(assistantMsg(42, [{ type: 'text', text: 'Stray' }, { type: 'tool-call', id: 'tc-stray', name: 'read_file' }]));
  push(startStep(43, 6));
  assert.equal(definition.buildViewNode(context).anchorSeq, 30.01);

  const partialNode = definition.buildViewNode({
    key: 'antigravity-steps:9',
    id: '9',
    matches: [
      { event: startCall('p1', 100, 9), location: stepLocation(1) },
      { event: finishCall('p1', 101, result.meta, false, 9), location: stepLocation(1) },
      {
        event: assistantMsg(105, [{ type: 'text', text: 'Mid-turn update' }, { type: 'tool-call', id: 'p-tc', name: 'read_file' }], 9),
        location: stepLocation(2),
      },
      { event: endTurn(110, 9), location: stepLocation(2) },
    ],
  });
  assert.equal(partialNode.key, 'antigravity-steps:9');
  assert.equal(partialNode.anchorSeq, 105.01);
  assert.equal(partialNode.data.running, false);
  assert.deepEqual(partialNode.data.steps, steps);
  assert.deepEqual(partialNode.location, stepLocation(1));

  const freshTurn = definition.start({}, { event: startTurn(30, 4), location: { kind: 'turn', turn: { turn: 4 } } });
  assert.equal(freshTurn.steps, null);
  assert.equal(freshTurn.anchorSeq, null);
});

test('StepsList renders compact capsule toggle and auto-collapses when turn ends', async () => {
  const states = [];
  const effects = [];
  let stateCursor = 0;
  let effectCursor = 0;
  let pendingEffects = [];
  let dirty = false;

  const h = (type, props, ...children) => {
    const flat = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false);
    if (typeof type === 'function') return type({ ...(props || {}), children: flat });
    return { type, props: props || {}, children: flat };
  };
  const react = {
    createElement: h,
    useState(init) {
      const idx = stateCursor++;
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
      return [states[idx], (updater) => {
        const next = typeof updater === 'function' ? updater(states[idx]) : updater;
        if (!Object.is(states[idx], next)) {
          states[idx] = next;
          dirty = true;
        }
      }];
    },
    useEffect(fn, deps) {
      const idx = effectCursor++;
      const prev = effects[idx];
      const changed = !prev || !deps || deps.some((d, i) => !Object.is(d, prev.deps?.[i]));
      if (changed) {
        pendingEffects.push(() => {
          effects[idx] = { deps };
          fn();
        });
      }
    },
    useRef: (init) => ({ current: init }),
  };

  const { slots, locales } = await loadClient(react);
  const { component: StepsList, options } = slots.get('conversation.chat.node:antigravity-steps');
  const dict = locales.get(options.locale).zh;
  const t = (key) => dict[key] ?? key;

  const findAll = (node, pred, out = []) => {
    if (!node || typeof node !== 'object') return out;
    if (pred(node)) out.push(node);
    for (const child of node.children || []) findAll(child, pred, out);
    return out;
  };
  const textOf = (node) => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    return (node.children || []).map(textOf).join('');
  };

  const renderWith = (data) => {
    let tree;
    for (let pass = 0; pass < 4; pass++) {
      stateCursor = 0;
      effectCursor = 0;
      pendingEffects = [];
      dirty = false;
      tree = StepsList({ node: { data }, t });
      for (const runEffect of pendingEffects) runEffect();
      if (!dirty) break;
    }
    return tree;
  };

  const runningSteps = [
    { title: 'Done step', status: 'done' },
    { title: 'Active step', status: 'in_progress' },
    { title: 'Pending step', status: 'pending' },
    { title: 'Skipped step', status: 'skipped' },
    { title: 'Failed step', status: 'failed' },
  ];

  // 1. running: true defaults to expanded with 1/5 count and in_progress icon
  let tree = renderWith({ steps: runningSteps, running: true });
  let pill = findAll(tree, (n) => n.type === 'button' && String(n.props.className).includes('antigravity-steps-pill'))[0];
  assert.equal(pill.props['aria-expanded'], true);
  assert.equal(pill.props['data-state'], 'in_progress');
  assert.equal(pill.props.title, dict.collapse);
  assert.match(textOf(pill), /1\/5.*步骤/);
  assert.equal(findAll(tree, (n) => n.type === 'ol').length, 1);
  assert.equal(findAll(tree, (n) => n.type === 'li').length, 5);

  // 2. Manual toggle collapses list while running, then re-expands to leave non-null override before turn/end
  pill.props.onClick();
  tree = renderWith({ steps: runningSteps, running: true });
  pill = findAll(tree, (n) => n.type === 'button' && String(n.props.className).includes('antigravity-steps-pill'))[0];
  assert.equal(pill.props['aria-expanded'], false);
  assert.equal(pill.props.title, dict.expand);
  assert.equal(findAll(tree, (n) => n.type === 'ol').length, 0);

  pill.props.onClick();
  tree = renderWith({ steps: runningSteps, running: true });
  assert.equal(findAll(tree, (n) => n.type === 'ol').length, 1);

  // 3a. Interrupted/incomplete turn (running: true -> false with in_progress step) auto-collapses & shows paused pill
  const interruptedSteps = [
    ...Array.from({ length: 3 }, (_, i) => ({ title: `Done ${i + 1}`, status: 'done' })),
    { title: 'Interrupted step', status: 'in_progress' },
    ...Array.from({ length: 4 }, (_, i) => ({ title: `Todo ${i + 5}`, status: 'pending' })),
  ];
  tree = renderWith({ steps: interruptedSteps, running: false });
  pill = findAll(tree, (n) => n.type === 'button' && String(n.props.className).includes('antigravity-steps-pill'))[0];
  assert.equal(pill.props['aria-expanded'], false);
  assert.equal(pill.props['data-state'], 'paused');
  assert.match(textOf(pill), /3\/8/);
  assert.equal(findAll(tree, (n) => n.type === 'ol').length, 0);

  // 4. Clicking historical collapsed pill expands paused items, clicking again collapses
  pill.props.onClick();
  tree = renderWith({ steps: interruptedSteps, running: false });
  pill = findAll(tree, (n) => n.type === 'button' && String(n.props.className).includes('antigravity-steps-pill'))[0];
  assert.equal(pill.props['aria-expanded'], true);
  assert.equal(findAll(tree, (n) => n.type === 'ol').length, 1);
  assert.ok(findAll(tree, (n) => n.type === 'li').some((li) => textOf(li).includes(dict.paused)));

  pill.props.onClick();
  tree = renderWith({ steps: interruptedSteps, running: false });
  assert.equal(findAll(tree, (n) => n.type === 'ol').length, 0);

  // 3b. Failed turn shows failed state and collapsed pill
  tree = renderWith({
    steps: [{ title: 'Done 1', status: 'done' }, { title: 'Broken', status: 'failed' }],
    running: false,
  });
  pill = findAll(tree, (n) => n.type === 'button' && String(n.props.className).includes('antigravity-steps-pill'))[0];
  assert.equal(pill.props['aria-expanded'], false);
  assert.equal(pill.props['data-state'], 'failed');

  // 3c. Completed turn (done + skipped / all done) shows done state and 4/4 count
  tree = renderWith({
    steps: Array.from({ length: 4 }, (_, i) => ({ title: `Step ${i + 1}`, status: 'done' })),
    running: false,
  });
  pill = findAll(tree, (n) => n.type === 'button' && String(n.props.className).includes('antigravity-steps-pill'))[0];
  assert.equal(pill.props['aria-expanded'], false);
  assert.equal(pill.props['data-state'], 'done');
  assert.match(textOf(pill), /4\/4/);
  assert.equal(findAll(tree, (n) => n.type === 'ol').length, 0);

  tree = renderWith({
    steps: [{ title: 'Done 1', status: 'done' }, { title: 'Optional', status: 'skipped' }],
    running: false,
  });
  pill = findAll(tree, (n) => n.type === 'button' && String(n.props.className).includes('antigravity-steps-pill'))[0];
  assert.equal(pill.props['data-state'], 'done');
  assert.match(textOf(pill), /1\/2/);
});

test('client registers all Antigravity tool rows with localized action titles', async () => {
  const { slots, locales } = await loadClient();
  const keys = [...slots.values()].filter(({ options }) => options.name === 'tool.call.toolview');
  assert.deepEqual(keys.map(({ options }) => options.key), [
    ...definitions.keys(),
    'orchestrator_handoff_to_executor',
    'orchestrator_request_replan',
    'swarm',
    'swarm_post',
  ]);
  const labels = [
    '读取文件',
    '写入文件',
    '编辑文件',
    '运行命令',
    '更新步骤',
    '检索会话原文',
    '读取会话原文',
    '交接给执行模型',
    '退回规划模型',
    '蜂群管理',
    '发送到消息板',
  ];
  for (const [index, { options, component }] of keys.entries()) {
    assert.equal(typeof component, 'function');
    const dictionary = locales.get(options.locale);
    assert.equal(dictionary.zh[options.key], labels[index]);
    assert.match(dictionary.en[options.key], /^[A-Z][a-z]+(?: [a-z]+)+$/u);
  }

  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: props ?? {},
      children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false),
    }),
  };
  const client = await loadClient(react);
  const ToolCallRow = client.slots.get('tool.call.toolview:read_file').component;
  const dictionary = client.locales.get('antigravity-tool-rows').zh;
  const findAll = (node, predicate, out = []) => {
    if (!node || typeof node !== 'object') return out;
    if (predicate(node)) out.push(node);
    for (const child of node.children || []) findAll(child, predicate, out);
    return out;
  };
  const lineOf = (row) => findAll(row, (node) => node.props?.className === 'antigravity-tool-line')[0];
  const renderRow = (toolName, args, { isError = false, text = 'ok' } = {}) => ToolCallRow({
    toolName,
    phase: 'result',
    block: {
      args: {
        complete: (key) => Object.hasOwn(args, key),
        text: (key) => args[key] ?? '',
        textPrefix: (key) => args[key] ?? '',
        value: () => undefined,
      },
      content: [{ type: 'text', text }],
      isError,
    },
    openFile: () => {},
    inspect: null,
    useDisclosure: () => ({ expanded: false, toggle: () => {} }),
    t: (key) => dictionary[key] ?? key,
  });

  // File-target rows give their shrinkable path button a sibling; keep the fixed trigger
  // unshrinkable only there, so summaries that live inside the trigger still ellipsize.
  assert.match(client.script, /\.antigravity-tool-trigger \{ display:flex; align-items:center; min-width:0; \}/u);
  assert.match(client.script, /\.antigravity-tool-line\[data-target\] > \.antigravity-tool-trigger \{ flex:none; \}/u);
  for (const toolName of ['read_file', 'write_file', 'edit_file']) {
    const row = renderRow(toolName, { Path: 'C:\\Users\\admin\\Desktop\\' + 'long-path-segment\\'.repeat(8) + 'file.ts' });
    assert.equal(lineOf(row).props['data-target'], 'true');
    assert.equal(findAll(row, (node) => String(node.props?.className).includes('antigravity-tool-path')).length, 1);
  }
  const commandRow = renderRow('run_command', {
    command: 'echo hi',
    summary: 'A command summary long enough to require ellipsis '.repeat(4),
  });
  assert.equal(lineOf(commandRow).props['data-target'], undefined);
  assert.equal(findAll(commandRow, (node) => node.props?.className === 'antigravity-tool-summary' && node.type === 'span').length, 1);
  const errorRow = renderRow('read_file', { Path: 'C:\\Users\\admin\\Desktop\\a.ts' }, { isError: true, text: 'ENOENT' });
  assert.equal(lineOf(errorRow).props['data-target'], undefined);
});

test('client tool rows accept canonical PascalCase arguments and legacy lowercase aliases', async () => {
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: props ?? {},
      children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false),
    }),
  };
  const client = await loadClient(react);
  const ToolCallRow = client.slots.get('tool.call.toolview:read_file').component;
  const dictionary = client.locales.get('antigravity-tool-rows').zh;
  const findAll = (node, predicate, out = []) => {
    if (!node || typeof node !== 'object') return out;
    if (predicate(node)) out.push(node);
    for (const child of node.children || []) findAll(child, predicate, out);
    return out;
  };
  const textOf = (node) => (typeof node === 'string' ? node : (node?.children ?? []).map(textOf).join(''));
  const lineOf = (row) => findAll(row, (node) => node.props?.className === 'antigravity-tool-line')[0];
  let openedLine;
  const renderRow = (toolName, args, { isError = false, text = 'ok' } = {}) => ToolCallRow({
    toolName,
    phase: 'result',
    block: {
      args: {
        complete: (key) => Object.hasOwn(args, key),
        text: (key) => args[key] ?? '',
        textPrefix: (key) => args[key] ?? '',
        value: (key) => args[key],
      },
      call: { argsRaw: JSON.stringify(args) },
      content: [{ type: 'text', text }],
      isError,
    },
    openFile: (target, options) => { openedLine = { target, options }; },
    inspect: null,
    useDisclosure: () => ({ expanded: false, toggle: () => {} }),
    t: (key) => dictionary[key] ?? key,
  });

  const longPath = 'C:\\Users\\admin\\Desktop\\' + 'long-path-segment\\'.repeat(8) + 'file.ts';
  for (const toolName of ['read_file', 'write_file', 'edit_file']) {
    for (const args of [{ Path: longPath }, { path: longPath }]) {
      const row = renderRow(toolName, args);
      const pathNode = findAll(row, (node) => String(node.props?.className).includes('antigravity-tool-path'));
      assert.equal(pathNode.length, 1);
      assert.equal(pathNode[0].props.title, longPath);
    }
  }
  const summaryText = 'A command summary long enough to require ellipsis '.repeat(4);
  for (const args of [
    { command: 'echo hi', summary: summaryText },
    { Command: 'echo hi', Summary: summaryText },
    { CommandLine: 'echo hi', toolSummary: summaryText },
    { command_line: 'echo hi', tool_summary: summaryText },
    { COMMAND: 'echo hi', Description: summaryText },
  ]) {
    const commandRow = renderRow('run_command', args);
    assert.equal(lineOf(commandRow).props['data-target'], undefined);
    const summaryNodes = findAll(commandRow, (node) => node.props?.className === 'antigravity-tool-summary' && node.type === 'span');
    assert.equal(summaryNodes.length, 1);
    assert.ok(textOf(summaryNodes[0]).startsWith('A command summary'));
  }
  for (const args of [{ query: 'needle' }, { Query: 'needle' }, { qUeRy: 'needle' }]) {
    const transcriptRow = renderRow('search_transcript', args);
    const summaryNodes = findAll(transcriptRow, (node) => node.props?.className === 'antigravity-tool-summary' && node.type === 'span');
    assert.equal(textOf(summaryNodes[0]), 'needle');
  }
  for (const args of [{ Seq: 0 }, { event_seq: '0' }, { Sequence: 0 }]) {
    assert.match(textOf(renderRow('read_transcript', args)), /读取会话原文.*Seq 0/);
  }
  const { message } = await refusedBatch('ABC', [change('AB', 'XB'), change('BC', 'BY')]);
  const failure = renderRow('edit_file', { Path: 'file.txt' }, { isError: true, text: message });
  const folded = findAll(failure, (node) => node.props?.className === 'antigravity-tool-summary')[0];
  assert.equal(textOf(folded), 'Edits 1 & 2 overlap at L1:C2; no edits were applied.');
  assert.match(textOf(renderRow('read_transcript', { Event_Seq: '42', bYTe_OffSet: '999' })), /Seq 42.*999/);
  assert.match(textOf(renderRow('run_command', { CoMmAnD_LiNe: 'echo mixed' })), /echo mixed/);
  const readWithLine = renderRow('read_file', { Path: longPath, StartLine: 7 });
  openedLine = undefined;
  findAll(readWithLine, (node) => String(node.props?.className).includes('antigravity-tool-path'))[0].props.onClick({ stopPropagation() {} });
  assert.equal(openedLine.target, longPath);
  assert.equal(openedLine.options.line, 7);
  const readWithAliasLine = renderRow('read_file', { path: longPath, startLine: 9 });
  openedLine = undefined;
  findAll(readWithAliasLine, (node) => String(node.props?.className).includes('antigravity-tool-path'))[0].props.onClick({ stopPropagation() {} });
  assert.equal(openedLine.target, longPath);
  assert.equal(openedLine.options.line, 9);
  const snake = renderRow('read_file', { Path: longPath, start_line: '10' });
  findAll(snake, (node) => String(node.props?.className).includes('antigravity-tool-path'))[0].props.onClick({ stopPropagation() {} });
  assert.equal(openedLine.options.line, 10);
});

test('20 MiB three-line lookup reads only one bounded page and benchmarks the actual providers', async (t) => {
  const Path = 'perf.txt';
  const fixture = Buffer.alloc(20 * 1024 * 1024, 97);
  fixture.write('one\ntwo\nthree\n');
  for (let i = 99; i < fixture.length; i += 100) fixture[i] = 10;
  await writeFile(join(root, Path), fixture);
  const args = { Path, StartLine: 1, LineCount: 3 };
  const start = rangeReads.length;
  const result = await call('read_file', args);
  assert.match(result.value.content, /1: one\n2: two\n3: three$/);
  assert.deepEqual(rangeReads.slice(start), [{ offset: 0, bytes: 46081 }]);
  if (process.env.AG_PRESET_BENCH !== '1') return;
  const oldAlgorithm = async () => {
    const target = await app.fs.resolve(Path, { cwd: root });
    await app.fs.stat(target);
    const text = await app.fs.readText(target);
    return Buffer.from(text).subarray(0).toString('utf8').split('\n').map(line => line.endsWith('\r') ? line.slice(0, -1) : line).slice(0, 3);
  };
  const current = () => call('read_file', args);
  await oldAlgorithm(); await current();
  const elapsed = { old: [], current: [] };
  for (let i = 0; i < 12; i++) {
    for (const [label, work] of Object.entries({ old: oldAlgorithm, current })) {
      const begin = performance.now();
      await work();
      elapsed[label].push(performance.now() - begin);
    }
  }
  const median = (values) => { const sorted = values.toSorted((a, b) => a - b); return ((sorted[5] + sorted[6]) / 2).toFixed(2); };
  t.diagnostic(`Warm-cache 20 MiB, 3 lines, 12 paired runs: old whole-file algorithm p50=${median(elapsed.old)}ms vs bounded tool p50=${median(elapsed.current)}ms; bytes 20971520 vs 46081`);
});

/** Create an isolated current-session view with the same half-open ranges as DSH. */
function transcriptExec(events, overrides = {}) {
  const latest = events.findLast((event) => ['step/start', 'step/end'].includes(event.type));
  const session = {
    seq: events.length,
    boundary: latest && { kind: latest.type.slice(5), seq: latest.seq },
    readEvents: async (from, to) => events.slice(from, to),
    ...overrides,
  };
  return exec({ agent: { session } });
}

test('argument compatibility: optional transcript placeholders are omissions, not false or zero', async () => {
  const Query = 'Target overlaps';
  const ex = transcriptExec([0, 1].map((seq) => ({
    seq, type: 'tool/result', data: { message: { content: [{ type: 'text', text: `${Query} ${seq}` }] } },
  })));
  const search = async (args) => (await call('search_transcript', deepFreeze(args), ex)).value;
  const baseline = await search({ Query });
  assert.equal(baseline.total_matches, 2);
  const blanks = { IsRegex: '', SeqFrom: '', SeqTo: '', Limit: '' };
  for (const input of [blanks, ...Object.keys(blanks).map((key) => ({ [key]: '' })),
    ...['', '  ', null].map((blank) => ({ is_regex: blank, CaseSensitive: blank, Seq_from: blank, seqTo: blank, MAX_RESULTS: blank, EventTypes: blank })),
    { EventTypes: [], IsRegex: '', is_regex: false, CaseSensitive: 'False', SeqFrom: '0' },
    { Regex: 'FALSE', isRegex: false, maxResults: ' 20 ', limit: 20 },
  ]) assert.deepEqual(await search({ query: Query, ...input }), baseline);
  assert.deepEqual((await search({ QUERY: Query, SeqTo: '0' })).matches.map((m) => m.seq), [0]);
  for (const Limit of [0, '0']) await assert.rejects(search({ Query, Limit }), /greater than or equal to 1/);
  for (const invalid of [{ Limit: '10abc' }, { Limit: '1.5' }, { Limit: '1e2' }, { Limit: '9007199254740992' },
    { Regex: 'yes' }, { EventTypes: ['unknown'] }, { qurey: '' }, { is__regex: false }, { Query: null }]) {
    await assert.rejects(search({ Query, ...invalid }), { code: 'INVALID_ARGS' });
  }
  await assert.rejects(search({ Query: '' }), /must not be empty/);
  await assert.rejects(search({ Query, IsRegex: 'true', regex: false }), /Conflicting/);
  await assert.rejects(search({ Query, query: ` ${Query}` }), /Conflicting/);
});

test('search_transcript scans full untruncated tool/result bodies, compacted history, regex, filters, and excludes open step', async () => {
  const hugeTail = `${'x'.repeat(6000)}\nERROR_CODE_9876: deep-tail-marker\n${'y'.repeat(1000)}`;
  const rawEvents = [
    { seq: 0, type: 'user/message', time: 1700000000000, data: { content: [{ type: 'text', text: 'Investigate build issue' }] } },
    { seq: 1, type: 'assistant/message', time: 1700000001000, data: { message: { content: [{ type: 'reasoning', text: 'Checking deep_reason_token' }, { type: 'text', text: 'Running diagnostics now' }] } } },
    { seq: 2, type: 'tool/call', time: 1700000002000, data: { name: 'run_command', arguments: '{"Command":"npm test"}' } },
    { seq: 3, type: 'tool/result', time: 1700000003000, data: { message: { content: [{ type: 'text', text: hugeTail }], error: { code: 'EXIT_NONZERO', message: 'failed' } } } },
    { seq: 4, type: 'compaction/summary', time: 1700000004000, data: { summary: [{ type: 'text', text: 'Short compacted summary' }] } },
    { seq: 5, type: 'step/start', time: 1700000005000, data: { turn: 2, step: 1 } },
    { seq: 6, type: 'tool/call', time: 1700000006000, data: { name: 'search_transcript', arguments: '{"query":"deep-tail-marker"}' } },
  ];
  const ex = transcriptExec(rawEvents);

  // 1. Finds needle > 4KB deep inside compacted-over tool/result and excludes current open step (seq >= 5)
  const hit = await call('search_transcript', { query: 'deep-tail-marker' }, ex);
  assert.equal(hit.value.total_scanned, 5);
  assert.equal(hit.value.total_matches, 1);
  assert.equal(hit.value.matches[0].seq, 3);
  assert.equal(hit.value.matches[0].event_type, 'tool-result');
  assert.match(hit.value.matches[0].snippet, /ERROR_CODE_9876: deep-tail-marker/);
  assert.ok(hit.value.matches[0].snippet.length <= 325);
  assert.match(hit.rendered[0].text, /read_transcript/);

  // 2. Regex matching + case_sensitive + event_types + seq_from/seq_to
  const regexHit = await call('search_transcript', { query: 'ERROR_CODE_\\d{4}', is_regex: true, case_sensitive: true, event_types: ['tool-result'] }, ex);
  assert.equal(regexHit.value.total_matches, 1);
  assert.equal(regexHit.value.matches[0].seq, 3);
  const wrongCase = await call('search_transcript', { query: 'error_code_\\d{4}', is_regex: true, case_sensitive: true }, ex);
  assert.equal(wrongCase.value.total_matches, 0);

  const thinkingOnly = await call('search_transcript', { query: 'deep_reason_token', event_types: ['thinking'] }, ex);
  assert.equal(thinkingOnly.value.total_matches, 1);
  assert.equal(thinkingOnly.value.matches[0].seq, 1);
  const rangedMiss = await call('search_transcript', { query: 'deep_reason_token', seq_from: 2, seq_to: 4 }, ex);
  assert.equal(rangedMiss.value.total_matches, 0);

  // 3. Invalid regex, over-long regex, and empty query reject cleanly
  await assert.rejects(call('search_transcript', { query: '[unclosed', is_regex: true }, ex), /Invalid regular expression/);
  await assert.rejects(call('search_transcript', { query: 'a'.repeat(257), is_regex: true }, ex), /exceeds maximum length/);
  await assert.rejects(call('search_transcript', { query: '' }, ex), /must not be empty/);
  await assert.rejects(call('search_transcript', { query: 'x', seq_from: 3, seq_to: 1 }, ex), /SeqTo/);
});

/** Build only the model-facing blocks of a synthetic session, never a desktop log. */
function transcriptEvents(rows) {
  return rows.map(([type, data], seq) => ({ seq, type, data, time: 1700000000000 + seq }));
}

/** A single text block with no implicit trimming. */
const blocks = (text) => [{ type: 'text', text }];

test('current transcript: compacted originals, interleaved calls, exact arguments and bounded neighbors', async () => {
  const args = '{ "Target": "a", "Replacement": "" }';
  const events = transcriptEvents([
    ['user/message', { source: { kind: 'user' }, content: blocks('  constraint: do not publish\r\n') }],
    ['assistant/message', { message: { content: blocks('rejected: publish now\nconst ok = 1;') } }],
    ['tool/call', { callId: 'a', name: 'edit_file', arguments: args }],
    ['tool/call', { callId: 'b', name: 'read_file', arguments: 'other' }],
    ['tool/result', { message: { toolCallId: 'b', content: blocks('  result B  ') } }],
    ['tool/result', { message: { toolCallId: 'a', isError: true, content: blocks('  Target overlaps\n') }, error: { code: 'FAILED', reason: 'private' }, meta: { note: 'private' } }],
    ['compaction/summary', { summary: blocks('first') }],
    ['user/message', { source: { kind: 'compact-checkpoint' }, content: blocks('first') }],
    ['compaction/summary', { summary: blocks('second') }],
    ['user/message', { source: { kind: 'compact-checkpoint' }, content: blocks('second') }],
    ['tool/result', { message: { toolCallId: 'orphan', content: blocks('Target overlaps again') } }],
    ['step/start', {}], ['tool/call', { name: 'search_transcript', arguments: 'Target overlaps' }],
  ]);
  const ex = transcriptExec(deepFreeze(events));
  const read = async (args) => (await call('read_transcript', deepFreeze(args), ex)).value;
  const search = async (Query, filters) => (await call('search_transcript', { Query, ...filters }, ex)).value;
  const hits = await search('Target overlaps');
  assert.deepEqual(hits.matches.map((m) => m.seq), [10, 5]);
  assert.equal(hits.matches[1].snippet, '  Target overlaps\n');
  assert.equal(hits.matches[1].complete, true);
  assert.equal(hits.matches[1].time, events[5].time);
  assert.equal(hits.partial, false);
  assert.deepEqual((await search('Target overlaps', { max_results: 1 })).matches, hits.matches.slice(0, 1));
  const limited = await search('Target overlaps', { Limit: 1 });
  assert.equal(limited.truncated, true);
  assert.equal(limited.next_seq_to, 9);
  assert.equal((await search('Target overlaps', { Limit: 1, SeqTo: limited.next_seq_to })).matches[0].seq, 5);
  assert.equal((await search('private')).total_matches, 0);
  for (const [query, seq] of [['constraint:', 0], ['const ok =', 1], ['rejected:', 1], [args, 2], ['result B', 4]]) {
    assert.equal((await search(query)).matches[0].seq, seq);
  }
  const first = await read({ Seq: 0 });
  assert.equal(first.content, '  constraint: do not publish\r\n');
  assert.deepEqual(await read({ sequence: '0', seq: 0, Before: '', after: ' ', byte_offset: null }), first);
  const failed = await read({ event_seq: '5', Before: '1', After: 1 });
  assert.equal(failed.content, '  Target overlaps\n');
  assert.equal(failed.failed, true);
  assert.equal(failed.related.seq, 2);
  assert.ok(failed.related.content.includes(args));
  assert.deepEqual(failed.context.map((m) => m.seq), [4, 6]);
  assert.equal(JSON.stringify(failed).includes('private'), false);
  assert.equal((await read({ Seq: 2 })).related.seq, 5);
  assert.match((await read({ Seq: 10, After: 2 })).note, /not found|unavailable/i);
  assert.equal((await read({ Seq: 10, After: 2 })).context.length, 0);
  for (const Seq of [11, 12, 1000]) await assert.rejects(read({ Seq }), /outside|not found/i);
  for (const invalid of [{}, { Seq: '' }, { Seq: '1.5' }, { Seq: 1, SessionId: 'elsewhere' }]) {
    await assert.rejects(read(invalid), { code: 'INVALID_ARGS' });
  }
  await assert.rejects(read({ Seq: 1, Sequence: 2 }), /Conflicting/);
  await assert.rejects(read({ Seq: -1 }), /Seq/);
  assert.equal(definitions.get('read_transcript').isConcurrencySafe({ Seq: 0, Before: -1 }), false);
  await assert.rejects(read({ Seq: 0, Before: 100 }), /Before/);
  await assert.rejects(search('x', { session_id: '' }), { code: 'INVALID_ARGS' });
  await assert.rejects(search('x', { Limit: 51 }), /Limit/);
  await assert.rejects(call('read_transcript', { Seq: 0 }), /active session/);
  const other = transcriptExec(transcriptEvents([['user/message', { content: blocks('independent') }]]));
  assert.equal((await call('search_transcript', { Query: 'Target overlaps' }, other)).value.total_matches, 0);
});

test('current transcript: sparse plugin payloads, source links and multiple matches within an event', async () => {
  const events = transcriptEvents([
    ['assistant/message', { message: { content: [...blocks('needle one'), ...blocks('continued'), { type: 'reasoning', text: 'needle two' }] } }],
    ['plugin:notice', null],
    ['tool/call', { callId: 'a', name: 'first', arguments: '{}' }],
    ['tool/call', { callId: 'a', name: 'second', arguments: '{}' }],
    ['tool/result', { message: { toolCallId: 'a', content: blocks('second result') } }],
    ['tool/result', { message: { toolCallId: 'a', content: blocks('first result') } }],
  ]);
  events[4].sourceEventSeqs = [3];
  events[5].sourceEventSeqs = [2];
  const ex = transcriptExec(events);
  assert.equal((await call('search_transcript', { Query: 'one\ncontinued' }, ex)).value.total_matches, 1);
  const limited = await call('search_transcript', { Query: 'needle', Limit: 1 }, ex);
  assert.equal(limited.value.total_matches, 2);
  assert.equal(limited.value.next_seq_to, undefined);
  assert.match(limited.rendered[0].text, /read_transcript.*"Seq":0/);
  const read = await call('read_transcript', { Seq: 2, Before: 1 }, ex);
  assert.equal(read.value.related.content, 'first result');
  assert.equal(read.value.context[0].seq, 1);
  await assert.rejects(call('read_transcript', { Seq: 1 }, ex), /no readable/);
});

test('current transcript: cancellation interrupts an active regex without blocking the Host', async () => {
  const controller = new AbortController();
  const ex = transcriptExec(transcriptEvents([['user/message', { content: blocks('a'.repeat(10000) + '!') }]]));
  const timer = setTimeout(() => controller.abort(new Error('cancel regex')), 20);
  try {
    await assert.rejects(call('search_transcript', { Query: '^(a+)+$', IsRegex: true }, { ...ex, signal: controller.signal }), /cancel regex/);
  } finally {
    clearTimeout(timer);
  }
});

test('current transcript: oversized event is identified and older events remain reachable', async () => {
  const ex = transcriptExec(transcriptEvents([
    ['user/message', { content: blocks('earlier') }],
    ['tool/result', { message: { content: blocks('x'.repeat(8 * 1024 * 1024 + 1)) } }],
  ]));
  const partial = await call('search_transcript', { Query: 'earlier' }, ex);
  assert.equal(partial.value.oversized_seq, 1);
  assert.equal(partial.value.next_seq_to, 0);
  assert.match(partial.rendered[0].text, /read_transcript.*SeqTo=0/s);
  assert.equal((await call('read_transcript', { Seq: 1 }, ex)).value.truncated, true);
});

test('current transcript: UTF-8 pages and search jump reassemble preserved text without gaps', async () => {
  const body = `🧪${'中文🙂'.repeat(9011)}\r\nERROR_CODE_1234${'\n二'.repeat(7300)}\n `;
  const ex = transcriptExec(transcriptEvents([['tool/result', { message: { content: blocks(body) } }]]));
  const read = (ByteOffset) => call('read_transcript', { Seq: 0, ByteOffset }, ex);
  const hit = (await call('search_transcript', { query: 'error_code_1234' }, ex)).value.matches[0];
  assert.equal(hit.complete, false);
  assert.ok(hit.byte_offset > 0);
  const jump = await read(hit.byte_offset);
  assert.match(jump.value.content, /ERROR_CODE_1234/);
  assert.ok(jump.rendered[0].text.includes(`ByteOffset=${hit.byte_offset}`));
  let content = '';
  for (let offset = 0; ; ) {
    const { value, rendered } = await read(offset);
    content += value.content;
    assert.ok(Buffer.byteLength(rendered[0].text) < 24 * 1024);
    if (!value.truncated) break;
    assert.match(rendered[0].text, /ByteOffset/);
    assert.equal(value.next_byte_offset, Buffer.byteLength(content));
    assert.ok(value.next_byte_offset > offset);
    offset = value.next_byte_offset;
  }
  assert.equal(content, body);
  for (const offset of [1, -1, Buffer.byteLength(body) + 1]) await assert.rejects(read(offset), /ByteOffset/);
});

test('current transcript: page budgets distinguish partial scans, empty matches, missing data and cancellation', async () => {
  const events = transcriptEvents(Array.from({ length: 4200 }, (_, i) => ['user/message', { content: blocks(i ? 'same' : 'oldest') }]));
  const ex = transcriptExec(events, { readEvents: async (from, to) => {
    assert.ok(to - from <= 128);
    return events.slice(from, to);
  } });
  const partial = await call('search_transcript', { Query: 'oldest' }, ex);
  assert.equal(partial.value.partial, true);
  assert.equal(partial.value.matches.length, 0);
  assert.match(partial.rendered[0].text, /partial.*SeqTo/is);
  const older = await call('search_transcript', { Query: 'oldest', SeqTo: partial.value.next_seq_to }, ex);
  assert.equal(older.value.matches[0].seq, 0);
  assert.equal(older.value.total_scanned + partial.value.total_scanned, events.length);
  const limited = await call('search_transcript', { Query: 'same', Limit: 1 }, ex);
  assert.equal(limited.value.partial, true);
  assert.equal(limited.value.next_seq_to, 4198);
  assert.equal(limited.rendered[0].text.match(/SeqTo=\d+/gu).length, 1);
  const empty = await call('search_transcript', { Query: 'absent', SeqTo: 0 }, ex);
  assert.equal(empty.value.partial, false);
  assert.match(empty.rendered[0].text, /no .*matches/i);
  const unavailable = transcriptExec(events, { readEvents: async () => [] });
  for (const [name, args] of [['search_transcript', { Query: 'x' }], ['read_transcript', { Seq: 0 }]]) {
    await assert.rejects(call(name, args, unavailable), /unavailable|unreadable/i);
    const controller = new AbortController();
    const aborting = transcriptExec(events, { readEvents: async (from, to) => {
      controller.abort(new Error('stop reading'));
      return events.slice(from, to);
    } });
    await assert.rejects(call(name, args, { ...aborting, signal: controller.signal }), /stop reading/);
  }
  const closed = transcriptExec(transcriptEvents([['step/start', {}], ['user/message', { content: blocks('closed') }], ['step/end', {}]]));
  assert.equal((await call('search_transcript', { Query: 'closed' }, closed)).value.matches.length, 1);
});

test('prompt-text.js injects {{model}} truthfully, forbids file:// links, unifies reading rules, and adds transcript recall guidance', async () => {
  const promptMod = await loadRuntime('prompt-text.js');
  const sectionsMod = await loadRuntime('sections.js');
  const sections = [];
  promptMod.apply({
    effect: (fn) => fn(),
    systemPrompt: {
      getSectionOrder: (name) => (name === 'HARNESS_IDENTITY' ? 10 : 20),
      section: (spec) => sections.push(spec),
    },
  });
  const idSec = sections.find((s) => s.name === 'harness:identity');
  const personaSec = sections.find((s) => s.name === 'deployment:persona-prefix');
  assert.ok(idSec && personaSec);
  assert.equal(idSec.interpolate, true, 'harness:identity must enable {{model}} interpolation');
  assert.match(idSec.text, /\{\{model\}\}/);
  assert.match(idSec.text, /DeepSeek Harness/);
  assert.doesNotMatch(idSec.text, /Google Deepmind/i);
  assert.doesNotMatch(idSec.text, /<USER_REQUEST>/);

  assert.equal(personaSec.interpolate, false, 'deployment:persona-prefix must keep interpolate: false');
  assert.doesNotMatch(personaSec.text, /<USER_REQUEST>/);
  assert.doesNotMatch(personaSec.text, /Never one call per turn/i);
  assert.doesNotMatch(personaSec.text, /under about 200 lines/i);
  assert.match(personaSec.text, /NEVER use the `file:\/\/` scheme/);
  assert.match(personaSec.text, /\[notes\.md\]\(C:\/path\/to\/notes\.md#L10-L20\)/);
  assert.match(personaSec.text, /<conversation_transcript>/);
  assert.match(personaSec.text, /search_transcript/);
  assert.match(personaSec.text, /read_transcript/);
  assert.doesNotMatch(personaSec.text, /session_(?:search|event_|trace)/);
  assert.match(personaSec.text, /<code_quality>/);
  assert.match(personaSec.text, /<final_answer_accuracy>/);
  assert.match(personaSec.text, /Maintain documentation integrity/);
  assert.equal(sectionsMod.NOT_PORTED_CONVERSATION_TRANSCRIPT, false);
});

test('current transcript: real JSONL session with no query or index services and no dependency on experimental tools', async () => {
  const { SessionStore } = host('@deepseek-ai/dsh-session-store');
  const { SessionProjectionRegistry } = host('@deepseek-ai/dsh-session-projection');
  const jsonlMod = host('@deepseek-ai/dsh-session-persistence-jsonl');
  const sessionDataPersistedMod = host('@deepseek-ai/dsh-session-data-persisted');
  const { SessionId } = host('@deepseek-ai/dsh-session');

  const sessionDir = join(root, 'transcript-local');
  await mkdir(sessionDir, { recursive: true });

  const localCtx = new Context();
  await localCtx.plugin(SessionStore);
  await localCtx.plugin(jsonlMod.default ?? jsonlMod, { root: sessionDir });
  await localCtx.plugin(sessionDataPersistedMod.default ?? sessionDataPersistedMod);
  await localCtx.plugin(SessionProjectionRegistry);
  const registry = new Map();
  const used = new Set();
  await apply({
    loader: { import: async (name) => { used.add(name); return host(name); } },
    tools: { register(tool) { assert.ok(!registry.has(tool.name)); registry.set(tool.name, tool); } },
    on() {}, agents: ctx.agents,
  });
  assert.deepEqual(used, new Set(['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-llm']));
  assert.ok([...registry.keys()].every((key) => !key.startsWith('session_')));
  let detach;
  let data;
  try {
    data = await localCtx.sessionData.create(SessionId('transcript-local'), { cwd: root });
    const session = localCtx.sessions.prepare(data, { mode: 'create' });
    detach = localCtx.sessions.enter(session);
    localCtx.sessions.announce(session);
    const original = '  Do not publish\n';
    const event = session.append('user/message', {
      id: 'request-0', role: 'user', source: { kind: 'user' }, content: blocks(original),
    }, { surfaceOp: 'append' });
    let shadowed = event.seq;
    for (const compactionId of ['first', 'second']) {
      const summary = blocks(`Short checkpoint: ${compactionId}`);
      const checkpoint = session.append('compaction/summary', {
        compactionId, summary, shadowedRange: { start: shadowed, end: shadowed },
        shadowedSeqs: [shadowed], shadowedTokenCount: 10, provider: 'test', model: 'test',
      });
      shadowed = session.append('user/message', {
        role: 'user', source: { kind: 'compact-checkpoint', form: 'message' }, content: summary,
      }, {
        surfaceOp: { op: 'replace', startSeq: shadowed, endSeq: shadowed },
        sourceEventSeqs: [checkpoint.seq, shadowed],
      }).seq;
    }
    await localCtx.sessions.flush(session);
    const ex = exec({ agent: { session } });
    const found = await registry.get('search_transcript').execute({ Query: 'Do not publish' }, ex);
    assert.equal(found.matches[0].seq, event.seq);
    const result = await registry.get('read_transcript').execute({ Seq: event.seq }, ex);
    assert.equal(result.content, original);
  } finally {
    detach?.();
    await data?.close?.();
    await localCtx.fiber.dispose();
  }
});
