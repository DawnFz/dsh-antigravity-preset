import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

const packageDir = process.env.AG_PRESET_TEST_DIR ?? dirname(fileURLToPath(import.meta.url));
const host = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));
const { apply } = await import(pathToFileURL(join(packageDir, 'tools.js')).href);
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
  agents: { turnBoundaryOf: () => ({ openTurnStartSeq: 1, lastTurn: 1 }) },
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

test('registers exactly the requested tools with closed original signatures', async () => {
  const keys = Object.fromEntries([...definitions].map(([name, def]) => [name, Object.keys(def.parameters.properties)]));
  assert.deepEqual(keys, {
    read_file: ['Path', 'StartLine', 'LineCount', 'ByteOffset'],
    write_file: ['Path', 'Content', 'Overwrite', 'Append', 'ArtifactMetadata'],
    edit_file: ['Path', 'Target', 'Replacement', 'ArtifactMetadata'],
    run_command: ['command', 'summary', 'waitMs', 'isDaemon', 'notificationTimeoutSeconds'],
    update_steps: ['steps'],
  });
  assert.ok([...definitions.values()].every((tool) => tool.parameters.additionalProperties === false));
  await assert.rejects(call('read_file', { Path: 'not-needed', StartLine: 1.5 }), { code: 'INVALID_ARGS' });
  await assert.rejects(call('run_command', { command: 'exit 0', BypassSandbox: true }), { code: 'INVALID_ARGS' });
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

test('edit replaces all literal instances, reports count, and honors stale policy', async () => {
  const Path = 'repeated.txt';
  await writeFile(join(root, Path), 'find\r\nfind\r\nend');
  const result = await call('edit_file', { Path, Target: 'find', Replacement: '$&' });
  assert.equal(result.value.replacements, 2);
  assert.equal(result.meta.path, join(root, Path));
  assert.match(result.rendered[0].text, /Made 2 replacements/);
  assert.equal(await readFile(join(root, Path), 'utf8'), '$&\r\n$&\r\nend');
  state.intent = { version: 'stale' };
  try { await assert.rejects(call('edit_file', { Path, Target: '$&', Replacement: '' }), { code: 'FS_STALE_VERSION' }); }
  finally { state.intent = undefined; }
  await assert.rejects(call('edit_file', { Path, Target: 'absent', Replacement: '' }), { code: 'FS_EDIT_NOT_FOUND' });
  assert.ok(observed.some(([name, , value]) => name === 'fs/observed' && value.kind === 'present'));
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
  assert.equal(definition.match['tool/call'](startCall('f1', 10, 3, 'update_focus')), null);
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
    'update_focus',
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
    '更新进度',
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
