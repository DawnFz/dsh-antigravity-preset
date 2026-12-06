import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const packageDir = process.env.AG_PRESET_TEST_DIR ?? dirname(fileURLToPath(import.meta.url));
const host = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));

const { Context } = host('@deepseek-ai/cordis');
const { z: zod } = host('zod');
const yamlMod = host('js-yaml');
const { SessionStore, SessionId, appendPluginRecord } = host('@deepseek-ai/dsh-session');
const { SessionProjectionRegistry } = host('@deepseek-ai/dsh-session-projection');
const persistenceJsonlMod = host('@deepseek-ai/dsh-session-persistence-jsonl');
const storageMod = host('@deepseek-ai/dsh-storage');
const storageJsonMod = host('@deepseek-ai/dsh-storage-json');
const storageDomainMod = host('@deepseek-ai/dsh-storage-domain');
const { CommandRuntime } = host('@deepseek-ai/dsh-commands');
const { SystemPrompt, renderPrompt } = host('@deepseek-ai/dsh-system-prompt');
const { ToolsService, validateJsonSchemaValue } = host('@deepseek-ai/dsh-tools');
const toolExecutorNativeMod = host('@deepseek-ai/dsh-tool-executor-native');
const { scopeChainOf, scopeTarget } = host('@deepseek-ai/dsh-scope');
const { leakedServices } = host('@deepseek-ai/dsh-agent-preset-registry');

const projectionsMod = await import(pathToFileURL(join(packageDir, 'projections.js')).href);
const routesMod = await import(pathToFileURL(join(packageDir, 'llm-routes.js')).href);
const worktreeMod = await import(pathToFileURL(join(packageDir, 'swarm-worktree.js')).href);
const swarmMod = await import(pathToFileURL(join(packageDir, 'swarm.js')).href);
const hostIndexMod = await import(pathToFileURL(join(packageDir, 'index.js')).href);

const {
  SWARM_EVENTS,
  SWARM_MAX_APPROVALS,
  SWARM_MAX_POSTS,
  createSwarmProjection,
  executeAntigravityCommand,
} = projectionsMod;
const {
  STORAGE_DOMAIN_NAME,
  readOrchestratorDefaults,
  readSwarmDefaults,
  writeOrchestratorDefaults,
} = routesMod;
const {
  createWorkerWorktree,
  findGitRepoRoot,
  removeWorkerWorktree,
  validateWorkerName,
} = worktreeMod;

const tempRoot = await mkdtemp(join(tmpdir(), 'ag-swarm-test-'));
after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

const COORDINATOR_ROUTE = { provider: 'workbuddy', model: 'gemini-4-carbon', reasoningEffort: 'high' };
const WORKER_ROUTE = { provider: 'workbuddy', model: 'deepseek-v4.1-flash', reasoningEffort: 'low' };

function createMockLlm(routes = [COORDINATOR_ROUTE, WORKER_ROUTE]) {
  const providers = new Map();
  for (const r of routes) {
    if (!providers.has(r.provider)) providers.set(r.provider, new Set());
    providers.get(r.provider).add(r.model);
  }
  return {
    listProviders: () => [...providers.keys()].map((id) => ({ id, name: `${id} Provider` })),
    listModels: async (providerId) => [...(providers.get(providerId) ?? [])].map((id) => ({ id, name: id })),
    resolveCallConfig: async (route) => {
      const models = providers.get(route.provider);
      if (!models || !models.has(route.model)) {
        throw new Error(`Unknown model route: ${route.provider}/${route.model}`);
      }
      return route;
    },
  };
}

function createFakeAgent(session, initialRoute = COORDINATOR_ROUTE) {
  let current = { ...initialRoute };
  const selectedHistory = [];
  return {
    id: session.id,
    session,
    model: {
      current: () => ({ ...current }),
      select: (next) => {
        current = {
          provider: next.provider,
          model: next.model,
          ...(next.reasoningEffort ? { reasoningEffort: next.reasoningEffort } : {}),
        };
        selectedHistory.push(current);
      },
    },
    _selectedHistory: selectedHistory,
  };
}

async function createSwarmHarness({ withHostIndex = false, storageDir, persistenceDir, workingDir, rootApprovalOutcome = 'allowed-once' } = {}) {
  const app = new Context();
  app.baseUrl = pathToFileURL(join(process.env.DSH_INSTALL_DIR, 'package.json')).href;
  const fibers = [];
  const mount = async (plugin, config) => {
    const fiber = app.plugin(plugin, config);
    fibers.push(fiber);
    await fiber;
    return fiber;
  };

  await mount(SessionStore);
  if (persistenceDir) {
    await mount(persistenceJsonlMod.default ?? persistenceJsonlMod, { root: persistenceDir });
  }
  await mount(SessionProjectionRegistry);
  await mount(SystemPrompt, { personaPrefix: '' });
  await mount(ToolsService);
  await mount(toolExecutorNativeMod.default ?? toolExecutorNativeMod);
  await mount(CommandRuntime);

  if (storageDir) {
    await mount(storageMod.default ?? storageMod);
    await mount(storageJsonMod.default ?? storageJsonMod, { root: storageDir });
    await mount(storageDomainMod.default ?? storageDomainMod, { backend: 'json' });
  }

  const liveAgents = new Map();
  const turnBoundary = { openTurnStartSeq: 1, lastTurn: 1 };
  const rootMap = new Map();
  const nameMap = new Map();
  const activations = [];
  const sentMessages = [];
  const interrupted = [];
  const rootApprovals = [];
  let childSeq = 0;

  app.provide('agents', {
    get: (id) => liveAgents.get(id),
    list: () => [...liveAgents.values()],
    turnBoundaryOf: (session) => (session?.header?.origin === 'subagent' ? { openTurnStartSeq: 1, lastTurn: 1 } : turnBoundary),
  });
  app.provide('llm', createMockLlm());
  if (workingDir) {
    app.provide('workingDirectory', {
      ensure: async () => workingDir,
    });
  }
  app.provide('approval', {
    request: async (req) => {
      rootApprovals.push(req);
      return rootApprovalOutcome;
    },
  });
  app.provide('subagents', {
    getProvider: (name) => (name === 'spawn' || name === 'fork' ? { name } : undefined),
    rootOf: (agent) => rootMap.get(agent.id) ?? agent,
    namesOf: (agent) => ({ name: nameMap.get(agent.id) ?? 'lead' }),
    startActivation: async (spec) => {
      childSeq += 1;
      const childId = `worker-${spec.name}-${childSeq}`;
      const parentRoot = rootMap.get(spec.parent.id) ?? spec.parent;
      const childSession = await app.sessions.create(SessionId(childId), {
        cwd: spec.cwd ?? workingDir,
        meta: { origin: 'subagent', parentSession: spec.parent.id, delegationDepth: 1 },
      });
      const childAgent = createFakeAgent(childSession, spec.agentOptions ?? spec.parent.model.current());
      liveAgents.set(childSession.id, childAgent);
      rootMap.set(childSession.id, parentRoot);
      nameMap.set(childSession.id, spec.name);
      const record = { id: childSession.id, childId: childSession.id, name: spec.name, spec };
      activations.push(record);
      return record;
    },
    sendMessage: async (sender, targetId, content) => {
      sentMessages.push({ senderId: sender.id, targetId, content });
      return `msg-${sentMessages.length}`;
    },
    interrupt: (targetSessionId, authority) => {
      interrupted.push({ targetSessionId, authority });
    },
  });

  if (withHostIndex) {
    await mount(hostIndexMod);
  }
  const swarmFiber = await mount(swarmMod);
  const projectionHandle = await app.sessionProjections.register(createSwarmProjection(zod));
  const readState = (session) => projectionHandle.stateOf(session);

  const registerCoordinator = async (id = 'coord-sess', initialRoute = COORDINATOR_ROUTE) => {
    const session = await app.sessions.create(SessionId(id), workingDir ? { cwd: workingDir } : {});
    const agent = createFakeAgent(session, initialRoute);
    liveAgents.set(session.id, agent);
    rootMap.set(session.id, agent);
    return { session, agent };
  };

  const runCommand = (agent, line) => executeAntigravityCommand(agent, line, new AbortController().signal, scopeChainOf);

  const callSwarmTool = async (name, args, agent) => {
    const tool = app.tools.get(name, agent);
    assert.ok(tool, `tool ${name} should be available`);
    const value = await tool.execute(args, {
      callId: `call-${Math.random().toString(36).slice(2)}`,
      rootCallId: 'root-call',
      agent,
      signal: new AbortController().signal,
    });
    assert.deepEqual(validateJsonSchemaValue(tool.output.schema, value, ''), []);
    return value;
  };

  const cleanup = async () => {
    await projectionHandle.dispose();
    for (const fiber of fibers.reverse()) {
      await fiber.dispose();
    }
  };

  return {
    app,
    swarmFiber,
    liveAgents,
    turnBoundary,
    activations,
    sentMessages,
    interrupted,
    rootApprovals,
    readState,
    registerCoordinator,
    runCommand,
    callSwarmTool,
    cleanup,
  };
}

test('1. Swarm projection fold, bounded posts/approvals, and V4 JSONL persistence cold reload', async () => {
  const persistenceDir = join(tempRoot, 'swarm-persist');
  const h = await createSwarmHarness({ withHostIndex: true, persistenceDir });
  try {
    const { session, agent } = await h.registerCoordinator('swarm-persist-sess');
    const handle = await h.app.sessionPersistence.create(session.header);

    const onRes = await h.runCommand(agent, '/swarm on Refactor Auth');
    assert.equal(onRes.result.kind, 'success');

    for (let i = 0; i < SWARM_MAX_POSTS + 10; i++) {
      appendPluginRecord(session, SWARM_EVENTS.post, {
        id: `p-${i}`,
        from: 'coordinator',
        to: [],
        body: `Post ${i}`,
        kind: 'post',
        ts: 1000 + i,
      });
    }
    for (let i = 0; i < SWARM_MAX_APPROVALS + 5; i++) {
      appendPluginRecord(session, SWARM_EVENTS.approval, {
        id: `a-${i}`,
        worker: 'worker-1',
        toolName: 'edit_file',
        reason: null,
        status: 'pending',
        ts: 2000 + i,
      });
    }
    appendPluginRecord(session, SWARM_EVENTS.approval, {
      id: `a-${SWARM_MAX_APPROVALS + 4}`,
      status: 'allowed-once',
      ts: 9999,
    });

    await h.app.sessions.flush(session);
    await handle.close();

    const reopen = await h.app.sessionPersistence.open(session.id, 'read');
    const cold = await reopen.read(0);
    await reopen.close();
    assert.ok(cold.events.some((e) => e.type === SWARM_EVENTS.config && e.ignorable === true));
    assert.ok(cold.events.some((e) => e.type === SWARM_EVENTS.post && e.ignorable === true));

    const def = createSwarmProjection(zod);
    let folded = def.init();
    for (const ev of cold.events) folded = def.apply(folded, ev);
    assert.equal(folded.enabled, true);
    assert.equal(folded.title, 'Refactor Auth');
    assert.equal(folded.posts.length, SWARM_MAX_POSTS);
    assert.equal(folded.totalPosts, SWARM_MAX_POSTS + 11); // +1 system post on /swarm on
    assert.equal(folded.approvals.length, SWARM_MAX_APPROVALS);
    assert.equal(folded.approvals.at(-1).status, 'allowed-once');
    assert.doesNotThrow(() => def.stateSchema.parse(folded));
  } finally {
    await h.cleanup();
  }
});

test('2. Swarm persistent defaults via shared storageDomain coexist with Orchestrator defaults', async () => {
  const storageDir = join(tempRoot, 'swarm-storage');
  const h1 = await createSwarmHarness({ withHostIndex: true, storageDir });
  try {
    const { agent } = await h1.registerCoordinator('swarm-cfg-1');

    assert.equal((await h1.runCommand(agent, '/swarm config worktree on')).result.kind, 'success');
    assert.equal((await h1.runCommand(agent, '/swarm config max-workers 4')).result.kind, 'success');
    assert.equal((await h1.runCommand(agent, '/swarm config approval auto-read')).result.kind, 'success');

    const domain = h1.app.storageDomain.get(STORAGE_DOMAIN_NAME);
    assert.ok(domain, 'shared storage domain should be open');
    await writeOrchestratorDefaults(domain, { planner: COORDINATOR_ROUTE, executor: WORKER_ROUTE });

    const orchSaved = readOrchestratorDefaults(domain);
    const swarmSaved = readSwarmDefaults(domain);
    assert.deepEqual(orchSaved.planner, COORDINATOR_ROUTE);
    assert.equal(swarmSaved.defaultWorktree, true);
    assert.equal(swarmSaved.maxWorkers, 4);
    assert.equal(swarmSaved.approvalPolicy, 'auto-read');
  } finally {
    await h1.cleanup();
  }

  const h2 = await createSwarmHarness({ withHostIndex: true, storageDir });
  try {
    const { session, agent } = await h2.registerCoordinator('swarm-cfg-2');
    const onRes = await h2.runCommand(agent, '/swarm on');
    assert.equal(onRes.result.kind, 'success');
    const state = h2.readState(session);
    assert.equal(state.defaultWorktree, true);
    assert.equal(state.maxWorkers, 4);
    assert.equal(state.approvalPolicy, 'auto-read');
  } finally {
    await h2.cleanup();
  }
});

test('3. zero overhead when Swarm is OFF', async () => {
  const h = await createSwarmHarness();
  try {
    const { agent } = await h.registerCoordinator('swarm-off-sess');
    const toolSet = await h.app.tools.resolve({
      agent,
      modelSelection: agent.model.current(),
      signal: new AbortController().signal,
    });
    try {
      assert.equal(toolSet.view(agent).has('swarm'), false);
      assert.equal(toolSet.view(agent).has('swarm_post'), false);
      const assembly = await h.app.systemPrompt.assemble({
        agent,
        scope: agent,
        modelSelection: agent.model.current(),
        toolSet,
      });
      const section = assembly.sections.find((s) => s.name === 'antigravity:swarm');
      assert.equal(section?.text ?? '', '');
      assert.doesNotMatch(renderPrompt(assembly), /<swarm_mode/);
    } finally {
      toolSet.dispose();
    }
  } finally {
    await h.cleanup();
  }
});

test('4. /swarm slash commands cover status, on, title, config, board, kill, and off', async () => {
  const h = await createSwarmHarness();
  try {
    const { session, agent } = await h.registerCoordinator('swarm-cmd-sess');
    assert.equal(
      h.app.commands.list(agent).some((c) => c.name === 'swarm'),
      false,
      '/swarm should not populate DSH generic commands list',
    );
    const statusOff = await h.runCommand(agent, '/swarm status');
    assert.equal(statusOff.result.kind, 'success');
    assert.match(statusOff.result.text, /Swarm: OFF/);

    const onRes = await h.runCommand(agent, '/swarm on Sprint One');
    assert.equal(onRes.result.kind, 'success');
    assert.match(onRes.result.text, /Swarm enabled \(Sprint One\)/);

    const titleRes = await h.runCommand(agent, '/swarm title Sprint Two');
    assert.equal(titleRes.result.kind, 'success');
    assert.equal(h.readState(session).title, 'Sprint Two');

    await h.callSwarmTool('swarm', { action: 'add', name: 'scout', brief: 'Inspect files' }, agent);
    const boardRes = await h.runCommand(agent, '/swarm board 5');
    assert.equal(boardRes.result.kind, 'success');
    assert.match(boardRes.result.text, /@scout Inspect files/);

    const killRes = await h.runCommand(agent, '/swarm kill scout');
    assert.equal(killRes.result.kind, 'success');
    assert.equal(h.readState(session).members.scout.state, 'killed');

    await h.callSwarmTool('swarm', { action: 'add', name: 'builder', brief: 'Write module' }, agent);
    const offRes = await h.runCommand(agent, '/swarm off');
    assert.equal(offRes.result.kind, 'success');
    assert.equal(h.readState(session).enabled, false);
    assert.equal(h.readState(session).members.builder.state, 'killed');
  } finally {
    await h.cleanup();
  }
});

test('5. swarm tool actions: add (single, n, tasks), model switch guard, title, and kill permissions', async () => {
  const h = await createSwarmHarness();
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-tools-sess');
    await h.runCommand(coord, '/swarm on');

    // Single add (defaults to inherit workspace)
    const single = await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'reviewer',
      brief: 'Review checkout flow',
      model: 'workbuddy/deepseek-v4.1-flash@low',
    }, coord);
    assert.equal(single.spawned.length, 1);
    assert.equal(single.spawned[0].workspace, 'inherit');

    // Batch n copies
    const batchN = await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'audit',
      brief: 'Audit module',
      n: 2,
    }, coord);
    assert.deepEqual(batchN.spawned.map((w) => w.name), ['audit-1', 'audit-2']);

    // Sharded tasks
    const sharded = await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'test',
      brief: 'Run slice',
      tasks: ['unit', 'e2e'],
    }, coord);
    assert.deepEqual(sharded.spawned.map((w) => w.name), ['test-1', 'test-2']);

    // Cannot switch model while worker is working
    await assert.rejects(
      () => h.callSwarmTool('swarm', { action: 'model', name: 'reviewer', model: 'workbuddy/gemini-4-carbon@high' }, coord),
      /while "@reviewer" is working/,
    );

    // Transition reviewer to waiting via turn/end and then switch model
    const reviewerSessionId = h.readState(session).members.reviewer.sessionId;
    const reviewerAgent = h.liveAgents.get(reviewerSessionId);
    reviewerAgent.session.append('turn/end', { turn: 1 });
    await Promise.resolve();
    assert.equal(h.readState(session).members.reviewer.state, 'waiting');

    const switched = await h.callSwarmTool('swarm', {
      action: 'model',
      name: 'reviewer',
      model: 'workbuddy/gemini-4-carbon@high',
    }, coord);
    assert.equal(switched.model, 'workbuddy/gemini-4-carbon@high');
    assert.deepEqual(reviewerAgent.model.current(), COORDINATOR_ROUTE);

    // Worker spawns helper, can kill own helper, CANNOT kill peer audit-1 or coordinator
    await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'helper',
      brief: 'Verify edge case',
    }, reviewerAgent);
    assert.equal(h.readState(session).members.helper.parent, 'reviewer');

    await assert.rejects(
      () => h.callSwarmTool('swarm', { action: 'kill', name: 'audit-1' }, reviewerAgent),
      /can only kill helper workers it added/,
    );
    await assert.rejects(
      () => h.callSwarmTool('swarm', { action: 'kill', name: 'coordinator' }, coord),
      /Cannot kill coordinator/,
    );

    const killedHelper = await h.callSwarmTool('swarm', { action: 'kill', name: 'helper' }, reviewerAgent);
    assert.equal(killedHelper.target, 'helper');
    assert.equal(h.readState(session).members.helper.state, 'killed');

    const status = await h.callSwarmTool('swarm', { action: 'status' }, coord);
    assert.equal(status.ok, true);
    assert.ok(status.members.length >= 6);
  } finally {
    await h.cleanup();
  }
});

test('6. swarm_post @mention, @all, and @coordinator wake delivery skips sender and killed workers', async () => {
  const h = await createSwarmHarness();
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-post-sess');
    await h.runCommand(coord, '/swarm on');
    await h.callSwarmTool('swarm', { action: 'add', name: 'alice', brief: 'Task A' }, coord);
    await h.callSwarmTool('swarm', { action: 'add', name: 'bob', brief: 'Task B' }, coord);

    const aliceAgent = h.liveAgents.get(h.readState(session).members.alice.sessionId);
    const bobAgent = h.liveAgents.get(h.readState(session).members.bob.sessionId);
    bobAgent.session.append('turn/end', { turn: 1 });
    await Promise.resolve();
    assert.equal(h.readState(session).members.bob.state, 'waiting');

    // Kill alice, then coord posts @all -> skips coord (self), wakes bob -> working
    await h.callSwarmTool('swarm', { action: 'kill', name: 'alice' }, coord);
    const postAll = await h.callSwarmTool('swarm_post', { message: '@all Sync update' }, coord);
    assert.deepEqual(postAll.delivered, ['bob']);
    assert.deepEqual(postAll.skipped, ['coordinator']);
    assert.equal(h.readState(session).members.bob.state, 'working');

    // Explicit @mention to killed worker does not deliver
    const postKilled = await h.callSwarmTool('swarm_post', { message: 'Ping alice', mentions: ['alice'] }, coord);
    assert.deepEqual(postKilled.delivered, []);
    assert.deepEqual(postKilled.skipped, ['alice']);

    // Bob reports back @coordinator
    const postCoord = await h.callSwarmTool('swarm_post', { message: '@coordinator Task B complete' }, bobAgent);
    assert.deepEqual(postCoord.delivered, ['coordinator']);
    assert.equal(h.sentMessages.at(-1).targetId, coord.id);
    assert.ok(aliceAgent);
  } finally {
    await h.cleanup();
  }
});

test('7. swarm-worktree.js isolates opt-in .agents/worktrees/<worker> in git repos and rejects unsafe paths', async () => {
  assert.equal(validateWorkerName('worker-1'), 'worker-1');
  assert.throws(() => validateWorkerName('coordinator'), /reserved/);
  assert.throws(() => validateWorkerName('all'), /reserved/);
  assert.throws(() => validateWorkerName('BadName'), /Invalid worker name/);

  const nonGitDir = join(tempRoot, 'non-git');
  await rm(nonGitDir, { recursive: true, force: true });
  await execFileAsync('node', ['-e', `require('fs').mkdirSync(${JSON.stringify(nonGitDir)}, { recursive: true })`]);
  assert.equal(await findGitRepoRoot(nonGitDir), null);
  await assert.rejects(
    () => createWorkerWorktree({ cwd: nonGitDir, workerName: 'dev', mode: 'share' }),
    /requires a git repository/,
  );

  const repoDir = join(tempRoot, 'git-repo');
  await rm(repoDir, { recursive: true, force: true });
  await execFileAsync('node', ['-e', `require('fs').mkdirSync(${JSON.stringify(repoDir)}, { recursive: true })`]);
  await execFileAsync('git', ['init'], { cwd: repoDir, windowsHide: true });
  await writeFile(join(repoDir, 'README.md'), '# test\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: repoDir, windowsHide: true });
  await execFileAsync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'], {
    cwd: repoDir,
    windowsHide: true,
  });

  const created = await createWorkerWorktree({ cwd: repoDir, workerName: 'dev-1', mode: 'share' });
  await access(created.worktreePath);
  assert.match(created.worktreePath.replaceAll('\\', '/'), /\.agents\/worktrees\/dev-1$/);

  const blocked = await removeWorkerWorktree({ repoRoot: repoDir, worktreePath: repoDir, force: true });
  assert.equal(blocked.removed, false);

  const cleaned = await removeWorkerWorktree(created);
  assert.equal(cleaned.removed, true);
  await assert.rejects(() => access(created.worktreePath));
});

test('8. swarm-approval.js governs worker approval requests under delegate-root, auto-read, and strict policies', async () => {
  const h = await createSwarmHarness();
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-appr-sess');
    await h.runCommand(coord, '/swarm on');
    await h.callSwarmTool('swarm', { action: 'add', name: 'sec', brief: 'Security scan' }, coord);
    const secAgent = h.liveAgents.get(h.readState(session).members.sec.sessionId);

    const askApproval = (toolName) => h.app.waterfall(
      scopeTarget(secAgent, secAgent),
      'approval/request',
      { agent: secAgent, toolName, callId: 'c1', reason: 'Need permission', signal: new AbortController().signal },
      () => Promise.resolve('unavailable'),
    );

    // delegate-root forwards unavailable worker approval to open root turn
    const delegated = await askApproval('edit_file');
    assert.equal(delegated, 'allowed-once');
    assert.equal(h.rootApprovals.length, 1);
    assert.equal(h.rootApprovals[0].toolName, 'sec:edit_file');

    // auto-read auto-allows read-only tools immediately without hitting root
    await h.runCommand(coord, '/swarm config approval auto-read');
    const readOutcome = await askApproval('read_file');
    assert.equal(readOutcome, 'allowed-once');
    assert.equal(h.rootApprovals.length, 1);

    // delegate-root when root turn is closed posts @coordinator board alert & returns unavailable
    await h.runCommand(coord, '/swarm config approval delegate-root');
    h.turnBoundary.openTurnStartSeq = null;
    const offlineOutcome = await askApproval('run_command');
    assert.equal(offlineOutcome, 'unavailable');
    assert.ok(h.readState(session).posts.some((p) => p.kind === 'approval' && p.to.includes('coordinator')));

    // strict does not delegate to root even if open turn
    h.turnBoundary.openTurnStartSeq = 1;
    await h.runCommand(coord, '/swarm config approval strict');
    const strictOutcome = await askApproval('edit_file');
    assert.equal(strictOutcome, 'unavailable');
    assert.equal(h.rootApprovals.length, 1);
  } finally {
    await h.cleanup();
  }
});

test('9. swarm.js zero leakedServices, subagent turn lifecycle, and cordis.patch.yml validation', async () => {
  const h = await createSwarmHarness();
  try {
    assert.deepEqual(leakedServices(h.app, h.swarmFiber), []);
    const { session, agent: coord } = await h.registerCoordinator('swarm-life-sess');
    await h.runCommand(coord, '/swarm on');
    await h.callSwarmTool('swarm', { action: 'add', name: 'w1', brief: 'Work' }, coord);
    const wAgent = h.liveAgents.get(h.readState(session).members.w1.sessionId);

    assert.doesNotThrow(() => wAgent.session.append('turn/end', { turn: 1 }));
    await Promise.resolve();
    assert.equal(h.readState(session).members.w1.state, 'waiting');

    assert.doesNotThrow(() => wAgent.session.append('turn/start', { turn: 2 }));
    await Promise.resolve();
    assert.equal(h.readState(session).members.w1.state, 'working');

    const patchRaw = await readFile(join(packageDir, 'cordis.patch.yml'), 'utf8');
    const jsTag = new yamlMod.Type('tag:yaml.org,2002:js', {
      kind: 'scalar',
      construct: (data) => data,
    });
    const parsed = yamlMod.load(patchRaw, { schema: yamlMod.DEFAULT_SCHEMA.extend([jsTag]) });
    const presetRow = parsed.find((item) => Array.isArray(item.insert))?.insert?.find((row) => row.id === 'preset-antigravity');
    assert.ok(presetRow);
    assert.ok(presetRow.config.plugins.some((row) => row.id === 'antigravity-swarm' && row.name === 'dsh-antigravity-preset/swarm'));
    const delegation = presetRow.config.plugins.find((row) => row.id === 'delegation');
    const control = delegation.config.find((row) => row.id === 'tool-subagent-control');
    assert.equal(control.config.interrupt, true);
  } finally {
    await h.cleanup();
  }
});

test('10. client.js Phase 3 Swarm UI registers tools, SwarmDock, sidebar tab, and Board/Members/Graph panel', async () => {
  const collectText = (node) => {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(collectText).join(' ');
    if (typeof node.type === 'function') {
      return collectText(node.type({ ...(node.props ?? {}), children: node.children }));
    }
    return collectText(node.children ?? node.props?.children);
  };
  const findElements = (node, type, out = []) => {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      for (const child of node) findElements(child, type, out);
      return out;
    }
    if (typeof node.type === 'function') {
      findElements(node.type({ ...(node.props ?? {}), children: node.children }), type, out);
      return out;
    }
    if (node.type === type) out.push(node);
    findElements(node.children ?? node.props?.children, type, out);
    return out;
  };

  const clientSource = await readFile(join(packageDir, 'client.js'), 'utf8');
  const prevWindow = globalThis.window;
  let loadedEntry = null;
  globalThis.window = {
    __ModuleLoader__: {
      load(entry) {
        loadedEntry = entry;
      },
    },
  };

  const effectCleanups = [];
  let stateOverrideIndex = 0;
  let forcedPanelTab = null;

  try {
    new Function(clientSource)();
    const mockReact = {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? null,
        children: children.flat(),
      }),
      useState: (init) => {
        const val = typeof init === 'function' ? init() : init;
        if (val === 'board' && forcedPanelTab !== null) {
          return [forcedPanelTab, () => {}];
        }
        stateOverrideIndex += 1;
        return [val, () => {}];
      },
      useEffect: () => {},
      useRef: (init) => ({ current: init }),
    };

    const plugin = loadedEntry.factory((id) => {
      if (id === 'react') return mockReact;
      throw new Error(`Unexpected require: ${id}`);
    });

    const registeredSlots = [];
    const registeredLocales = [];
    const registeredSources = [];
    const sidebarTabs = [];
    const openedTabs = [];
    const executedRemote = [];
    const listeners = new Map();

    const mockCtx = {
      locale: {
        register: (ns, locales) => {
          registeredLocales.push({ ns, locales });
          return () => {};
        },
        bind: () => (k) => k,
      },
      uiConversation: { events: { register: () => () => {} } },
      slots: {
        register: (meta, component) => ({ meta, component, dispose() {} }),
        inject(_slotName, factory) {
          const res = factory();
          if (res && typeof res[Symbol.iterator] === 'function' && typeof res !== 'string') {
            for (const item of res) registeredSlots.push(item);
          } else if (res) {
            registeredSlots.push(res);
          }
          return () => {};
        },
      },
      effect(fn) {
        const res = fn();
        if (typeof res === 'function') effectCleanups.push(res);
        return () => {};
      },
      on(eventName, fn) {
        if (!listeners.has(eventName)) listeners.set(eventName, new Set());
        listeners.get(eventName).add(fn);
        return () => listeners.get(eventName)?.delete(fn);
      },
      inject(deps, fn) {
        if (Array.isArray(deps) && deps.includes('remote.commands') && deps.includes('remote')) {
          fn({
            remote: {
              commands: {
                execute: async (sid, line) => {
                  executedRemote.push([sid, line]);
                  return { ok: true, value: { result: { kind: 'success' } } };
                },
              },
            },
            effect: (cb) => {
              const d = cb();
              if (typeof d === 'function') effectCleanups.push(d);
            },
          });
        }
        if (Array.isArray(deps) && deps.includes('inputTriggers')) {
          fn({
            inputTriggers: {
              registerSource: (src) => {
                registeredSources.push(src);
                return () => {};
              },
            },
            effect: (cb) => {
              const d = cb();
              if (typeof d === 'function') effectCleanups.push(d);
            },
          });
        }
        if (Array.isArray(deps) && deps.includes('sidebarRight') && deps.includes('sidebarRightTabs')) {
          let expanded = false;
          fn({
            sidebarRight: {
              openTabIn: (sid, tabKind) => openedTabs.push([sid, tabKind]),
              isExpanded: () => expanded,
              toggleExpanded: () => { expanded = !expanded; },
            },
            sidebarRightTabs: {
              register: (def) => {
                sidebarTabs.push(def);
                return () => {};
              },
            },
            effect: (cb) => {
              const d = cb();
              if (typeof d === 'function') effectCleanups.push(d);
            },
          });
        }
      },
    };

    plugin.apply(mockCtx);

    const swarmDock = registeredSlots.find(
      (s) => s.meta?.name === 'conversation.input.dock' && s.meta?.id === 'antigravity-swarm',
    );
    const swarmCmdView = registeredSlots.find(
      (s) => s.meta?.name === 'conversation.chat.commandview' && s.meta?.key === 'swarm',
    );
    const sidebarBody = registeredSlots.find(
      (s) => s.meta?.name === 'sidebar.right.pane.tab' && s.meta?.key === 'dsh-antigravity-preset/swarm',
    );
    const sidebarTitle = registeredSlots.find(
      (s) => s.meta?.name === 'sidebar.right.pane.tab.title' && s.meta?.key === 'dsh-antigravity-preset/swarm',
    );

    assert.ok(swarmDock && swarmCmdView && sidebarBody && sidebarTitle);
    assert.equal(sidebarTabs.length, 1);
    assert.equal(sidebarTabs[0].kind, 'antigravity-swarm');

    for (const [toolName, argsObj, expected] of [
      ['swarm', { action: 'add', name: 'reviewer' }, /add · reviewer/],
      ['swarm_post', { message: '@coordinator Fixed bug' }, /@coordinator Fixed bug/],
    ]) {
      const slotEntry = registeredSlots.find((s) => s.meta?.name === 'tool.call.toolview' && s.meta?.key === toolName);
      assert.ok(slotEntry, `${toolName} should register in tool.call.toolview`);
      const row = slotEntry.component({
        toolName,
        phase: 'result',
        block: {
          args: {
            complete: (k) => Object.hasOwn(argsObj, k),
            text: (k) => argsObj[k] ?? '',
            textPrefix: (k) => argsObj[k] ?? '',
            value: () => undefined,
          },
          content: [{ type: 'text', text: 'ok' }],
          isError: false,
        },
        openFile: () => {},
        inspect: null,
        useDisclosure: () => ({ expanded: false, toggle: () => {} }),
        t: (k) => k,
      });
      assert.match(collectText(row), expected);
    }
    assert.equal(swarmDock.component({ sessionId: 'sw-idle', useSession: () => false, useProjection: () => null, t: (k) => k }), null);

    for (const listener of listeners.get('command/executed') ?? []) {
      listener('sw-1', 'swarm', { kind: 'success', text: 'Swarm: ON\nLine 2' });
    }
    const blankOutput = swarmDock.component({ sessionId: 'sw-1', useSession: () => false, useProjection: () => null, t: (k) => k });
    assert.match(collectText(blankOutput), /\/swarm/);
    assert.match(collectText(blankOutput), /Swarm: ON/);

    const sampleSwarm = {
      enabled: true,
      title: 'Auth Refactor',
      defaultWorktree: false,
      maxWorkers: 8,
      approvalPolicy: 'delegate-root',
      members: {
        reviewer: {
          name: 'reviewer',
          sessionId: 'child-1',
          parent: 'coordinator',
          model: WORKER_ROUTE,
          workspace: 'inherit',
          worktreePath: null,
          worktreeBranch: null,
          state: 'working',
          brief: 'Check auth edge cases',
          updatedAt: 1000,
        },
      },
      posts: [
        { id: 'p1', from: 'coordinator', to: ['reviewer'], body: '@reviewer Please inspect auth.js', kind: 'brief', ts: 1700000000000 },
      ],
      totalPosts: 1,
      approvals: [
        { id: 'a1', worker: 'reviewer', toolName: 'edit_file', reason: 'Patch check', status: 'pending', ts: 1700000001000 },
      ],
    };

    const dockActive = swarmDock.component({
      sessionId: 'sw-2',
      useSession: () => false,
      useProjection: (key) => (key === 'antigravitySwarm' ? sampleSwarm : null),
      t: (k) => k,
    });
    const dockBtns = findElements(dockActive, 'button');
    const panelBtn = dockBtns.find((b) => collectText(b).trim() === 'panel');
    assert.ok(panelBtn);
    panelBtn.props.onClick();
    assert.deepEqual(openedTabs, [['sw-2', 'antigravity-swarm']]);

    const renderedTitle = sidebarTitle.component({ t: (k) => k });
    assert.equal(Array.isArray(renderedTitle), true);
    assert.equal(renderedTitle.length, 2);
    assert.equal(renderedTitle[0].type, 'svg');
    assert.notEqual(renderedTitle[0].props?.className, 'antigravity-tool-icon');
    assert.equal(renderedTitle[0].props?.style?.flex, 'none');
    assert.equal(renderedTitle[1].type, 'span');
    assert.equal(renderedTitle[1].props?.style?.paddingRight, '30px');
    assert.match(collectText(renderedTitle), /tabTitle/);

    const orchLocaleEntry = registeredLocales.find((entry) => entry.ns === 'antigravity-orchestrator');
    assert.ok(orchLocaleEntry, 'antigravity-orchestrator locale bundle should be registered');
    for (const [lang, bundle] of Object.entries(orchLocaleEntry.locales)) {
      assert.equal(bundle.cmdSection, 'Antigravity', `${lang} cmdSection should be Antigravity`);
      assert.equal(bundle.cmdLabel, 'Orchestrator', `${lang} cmdLabel should be Orchestrator`);
      assert.ok(typeof bundle.cmdDesc === 'string' && bundle.cmdDesc.length > 0);
    }
    assert.notEqual(orchLocaleEntry.locales.en.cmdDesc, orchLocaleEntry.locales.zh.cmdDesc);

    const swarmLocaleEntry = registeredLocales.find((entry) => entry.ns === 'antigravity-swarm');
    assert.ok(swarmLocaleEntry, 'antigravity-swarm locale bundle should be registered');
    for (const [lang, bundle] of Object.entries(swarmLocaleEntry.locales)) {
      assert.equal(bundle.tabTitle, 'Swarm', `${lang} tabTitle should be Swarm`);
      assert.equal(bundle.badge, 'Swarm', `${lang} badge should be Swarm`);
      assert.equal(bundle.cmdSection, 'Antigravity', `${lang} cmdSection should be Antigravity`);
      assert.equal(bundle.cmdLabel, 'Swarm', `${lang} cmdLabel should be Swarm`);
      assert.ok(typeof bundle.cmdDesc === 'string' && bundle.cmdDesc.length > 0);
    }
    assert.notEqual(swarmLocaleEntry.locales.en.cmdDesc, swarmLocaleEntry.locales.zh.cmdDesc);

    // Board tab
    forcedPanelTab = 'board';
    const boardView = sidebarBody.component({
      sessionId: 'sw-2',
      useProjection: (key) => (key === 'antigravitySwarm' ? sampleSwarm : null),
      t: (k) => k,
    });
    assert.match(collectText(boardView), /Please inspect auth\.js/);

    // Members tab + Kill button
    forcedPanelTab = 'members';
    const membersView = sidebarBody.component({
      sessionId: 'sw-2',
      useProjection: (key) => (key === 'antigravitySwarm' ? sampleSwarm : null),
      t: (k) => k,
    });
    assert.match(collectText(membersView), /@reviewer/);
    assert.match(collectText(membersView), /edit_file/);
    const killBtn = findElements(membersView, 'button').find((b) => collectText(b).trim() === 'kill');
    assert.ok(killBtn);
    await killBtn.props.onClick();
    assert.deepEqual(executedRemote, [['sw-2', '/swarm kill reviewer']]);

    // Graph tab SVG
    forcedPanelTab = 'graph';
    const graphView = sidebarBody.component({
      sessionId: 'sw-2',
      useProjection: (key) => (key === 'antigravitySwarm' ? sampleSwarm : null),
      t: (k) => k,
    });
    const svgs = findElements(graphView, 'svg');
    assert.ok(svgs.length >= 1);
    assert.match(collectText(svgs[0]), /@reviewer/);

    const multiSwarm = {
      enabled: true,
      title: 'Multi Agent Overhaul',
      defaultWorktree: false,
      maxWorkers: 8,
      approvalPolicy: 'delegate-root',
      members: {
        'worker-old': {
          name: 'worker-old',
          sessionId: 'c-old',
          parent: 'coordinator',
          model: WORKER_ROUTE,
          workspace: 'inherit',
          worktreePath: null,
          worktreeBranch: null,
          state: 'waiting',
          brief: 'STATIC_BRIEF_MUST_HIDE_OLD',
          updatedAt: 1000,
        },
        'worker-new': {
          name: 'worker-new',
          sessionId: 'c-new',
          parent: 'coordinator',
          model: WORKER_ROUTE,
          workspace: 'inherit',
          worktreePath: null,
          worktreeBranch: null,
          state: 'working',
          brief: 'STATIC_BRIEF_MUST_HIDE_NEW',
          updatedAt: 2000,
        },
        'worker-third': {
          name: 'worker-third',
          sessionId: 'c-third',
          parent: 'coordinator',
          model: WORKER_ROUTE,
          workspace: 'inherit',
          worktreePath: null,
          worktreeBranch: null,
          state: 'killed',
          brief: 'STATIC_BRIEF_MUST_HIDE_THIRD',
          updatedAt: 2500,
        },
        'helper-1': {
          name: 'helper-1',
          sessionId: 'c-helper',
          parent: 'worker-old',
          model: WORKER_ROUTE,
          workspace: 'inherit',
          worktreePath: null,
          worktreeBranch: null,
          state: 'working',
          brief: 'STATIC_BRIEF_MUST_HIDE_HELPER',
          updatedAt: 3000,
        },
      },
      posts: [
        { id: 'm1', from: 'coordinator', to: [], body: 'Cluster started', kind: 'system', ts: 1700000000000 },
        { id: 'm2', from: 'coordinator', to: ['worker-old'], body: 'First line preview\nCOLLAPSED_HIDDEN_BODY_LINE', kind: 'brief', ts: 1700000001000 },
        { id: 'm3', from: 'coordinator', to: ['worker-new'], body: 'Assign new worker', kind: 'brief', ts: 1700000001500 },
        { id: 'm4', from: 'worker-new', to: ['coordinator'], body: 'Reported live delta\nSECOND_LIVE_LINE', kind: 'post', ts: 1700000002000 },
      ],
      totalPosts: 4,
      approvals: [],
    };

    // Board: asymmetric alignments, sequence tags, kind pills, collapsed by default
    forcedPanelTab = 'board';
    const multiBoard = sidebarBody.component({
      sessionId: 'sw-3',
      useProjection: (key) => (key === 'antigravitySwarm' ? multiSwarm : null),
      t: (k) => k,
    });
    const multiBoardText = collectText(multiBoard);
    assert.match(multiBoardText, /#1/);
    assert.match(multiBoardText, /#2/);
    assert.match(multiBoardText, /#3/);
    assert.match(multiBoardText, /#4/);
    assert.match(multiBoardText, /kindSystem/);
    assert.match(multiBoardText, /kindBrief/);
    assert.match(multiBoardText, /kindPost/);
    assert.match(multiBoardText, /First line preview/);
    assert.doesNotMatch(multiBoardText, /COLLAPSED_HIDDEN_BODY_LINE/);
    const msgCards = findElements(multiBoard, 'div').filter((el) => el.props?.className === 'antigravity-swarm-msg-card');
    assert.deepEqual(msgCards.map((c) => c.props['data-align']), ['center', 'left', 'left', 'right']);
    const msgTriggers = findElements(multiBoard, 'button').filter((b) => b.props?.className === 'antigravity-swarm-msg-trigger');
    assert.equal(msgTriggers.length, 4);
    assert.equal(msgTriggers.every((b) => b.props['aria-expanded'] === 'false'), true);

    // Members: reverse chronological (newest on top, coordinator on bottom), flat rows, no static brief, collapsible live updates
    forcedPanelTab = 'members';
    const multiMembers = sidebarBody.component({
      sessionId: 'sw-3',
      useProjection: (key) => (key === 'antigravitySwarm' ? multiSwarm : null),
      t: (k) => k,
    });
    const multiMembersText = collectText(multiMembers);
    assert.doesNotMatch(multiMembersText, /STATIC_BRIEF_MUST_HIDE/);
    assert.equal(findElements(multiMembers, 'div').filter((el) => el.props?.className === 'antigravity-swarm-card').length, 0);
    const rowAuthors = findElements(multiMembers, 'span')
      .filter((el) => el.props?.className === 'antigravity-swarm-author')
      .map((el) => collectText(el).trim());
    assert.deepEqual(
      rowAuthors,
      ['@helper-1', '@worker-third', '@worker-new', '@worker-old', '@coordinator'],
      'Members should order newest worker at top and coordinator at bottom',
    );
    const liveBtns = findElements(multiMembers, 'button').filter((b) => b.props?.className === 'antigravity-swarm-live-btn');
    assert.equal(liveBtns.length, 1, 'Only members with live post/status/approval should show collapsed live disclosure');
    assert.equal(liveBtns[0].props['aria-expanded'], 'false');
    assert.match(collectText(liveBtns[0]), /#4.*Reported live delta/);
    assert.doesNotMatch(multiMembersText, /SECOND_LIVE_LINE/);

    // Graph: non-overlapping BFS node rects, unified flowing-dot channels, breathing status dots, zoom toolbar
    forcedPanelTab = 'graph';
    const multiGraph = sidebarBody.component({
      sessionId: 'sw-3',
      useProjection: (key) => (key === 'antigravitySwarm' ? multiSwarm : null),
      t: (k) => k,
    });
    const mainSvg = findElements(multiGraph, 'svg').find((s) => s.props?.role === 'img');
    assert.ok(mainSvg, 'Main graph SVG with role=img should render');
    const graphText = collectText(mainSvg);
    assert.match(graphText, /@worker-old/);
    assert.match(graphText, /@worker-new/);
    assert.match(graphText, /@worker-third/);
    assert.match(graphText, /@helper-1/);
    assert.equal(findElements(mainSvg, 'marker').length, 0, 'Arrowhead markers should be removed');
    const numericCountTexts = findElements(mainSvg, 'text').filter((el) => /^\d+$/.test(collectText(el).trim()));
    assert.equal(numericCountTexts.length, 0, 'Numeric count badges should be removed from edges');

    const uniGroups = findElements(mainSvg, 'g').filter((g) => g.props?.['data-comm-mode'] === 'unidirectional');
    const biGroups = findElements(mainSvg, 'g').filter((g) => g.props?.['data-comm-mode'] === 'bidirectional');
    assert.equal(uniGroups.length, 1, 'coordinator -> worker-old should render as 1 unidirectional channel');
    assert.equal(biGroups.length, 1, 'coordinator <-> worker-new should render as 1 bidirectional channel');
    const uniFlow = findElements(uniGroups[0], 'path').filter((p) => p.props?.className === 'antigravity-swarm-flow-dots');
    assert.equal(uniFlow.length, 1);
    assert.equal(uniFlow[0].props.stroke, '#8b5cf6');
    const biFlow = findElements(biGroups[0], 'path').filter((p) => p.props?.className === 'antigravity-swarm-flow-dots');
    assert.deepEqual(biFlow.map((p) => p.props.stroke), ['#8b5cf6', '#10b981']);
    for (const p of [...uniFlow, ...biFlow]) {
      assert.equal(p.props.strokeDasharray, '0.1 35.9');
      assert.equal(p.props.strokeLinecap, 'round');
    }

    const halos = findElements(mainSvg, 'circle').filter((c) => c.props?.className === 'antigravity-swarm-svg-halo');
    assert.equal(halos.length, 4, 'Breathing halos should render for 3 working + 1 waiting nodes (none for killed)');
    assert.equal(halos.filter((c) => c.props['data-state'] === 'killed').length, 0);

    const nodeRects = findElements(mainSvg, 'rect').filter((r) => r.props?.width === 148 && r.props?.height === 50);
    assert.equal(nodeRects.length, 5, 'coordinator + 4 workers should render as 148x50 nodes');
    const byY = new Map();
    for (const r of nodeRects) {
      const y = r.props.y;
      if (!byY.has(y)) byY.set(y, []);
      byY.get(y).push(r.props.x);
    }
    for (const [y, xs] of byY.entries()) {
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) {
        assert.ok(xs[i] - xs[i - 1] >= 148, `Nodes at y=${y} must not overlap horizontally`);
      }
    }
    const graphToolBtns = findElements(multiGraph, 'button').filter((b) => b.props?.className === 'antigravity-swarm-graph-btn');
    assert.deepEqual(graphToolBtns.map((b) => b.props['aria-label']), ['zoomOut', 'resetView', 'zoomIn']);

    // Custom slash menu category, icons, capitalized labels, and claim dispatch
    assert.equal(registeredSources.length, 1);
    const agSource = registeredSources[0];
    assert.equal(agSource.trigger, '/');
    assert.equal(agSource.name, 'antigravity');
    assert.equal(agSource.order, 2);
    assert.deepEqual(await agSource.candidates({ sessionId: 'sw-2' }, { position: 'inline', query: '' }), []);
    const allCandidates = await agSource.candidates({ sessionId: 'sw-2' }, { position: 'leading', query: '' });
    assert.deepEqual(allCandidates.map((c) => c.name), ['orchestrator', 'swarm']);
    for (const candidate of allCandidates) {
      assert.equal(candidate.section, 'cmdSection');
      assert.equal(candidate.label, 'cmdLabel');
      assert.equal(candidate.description, 'cmdDesc');
      assert.equal(typeof candidate.icon, 'function');
      const iconEl = candidate.icon({ size: 14 });
      assert.equal(iconEl.type, 'svg');
      assert.equal(iconEl.props.width, 14);
    }
    const filteredCandidates = await agSource.candidates({ sessionId: 'sw-2' }, { position: 'leading', query: 'sw' });
    assert.deepEqual(filteredCandidates.map((c) => c.name), ['swarm']);

    const beforeRemoteCount = executedRemote.length;
    const pickOutcome = agSource.onPick({ session: { sessionId: 'sw-pick' }, candidate: allCandidates[1] });
    assert.equal(pickOutcome.claim.name, 'swarm');
    assert.equal(pickOutcome.claim.token, '/swarm ');
    assert.equal((await pickOutcome.claim.submit('status')).kind, 'success');

    const spaceOutcome = agSource.matchSpace({ sessionId: 'sw-space' }, '/orchestrator');
    assert.equal(spaceOutcome.claim.name, 'orchestrator');
    assert.equal(spaceOutcome.claim.token, '/orchestrator ');

    const enterOutcome = await agSource.matchEnter({ sessionId: 'sw-enter' }, '/swarm status');
    assert.equal(enterOutcome.claim.name, 'swarm');
    assert.equal((await enterOutcome.claim.submit('status')).kind, 'success');
    assert.deepEqual(executedRemote.slice(beforeRemoteCount), [
      ['sw-pick', '/swarm status'],
      ['sw-enter', '/swarm status'],
    ]);

    assert.equal(stateOverrideIndex >= 0, true);
  } finally {
    for (const cleanup of effectCleanups) cleanup();
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('11. antigravity:swarm system prompt stays byte-identical across coordinator and workers despite live churn', async () => {
  const h = await createSwarmHarness();
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-cache-sess');
    const coordTools = await h.app.tools.resolve({
      agent: coord,
      modelSelection: coord.model.current(),
      signal: new AbortController().signal,
    });
    const renderFor = async (targetAgent, toolSet) => {
      const assembly = await h.app.systemPrompt.assemble({
        agent: targetAgent,
        scope: targetAgent,
        modelSelection: targetAgent.model.current(),
        toolSet,
      });
      return renderPrompt(assembly);
    };

    try {
      await h.runCommand(coord, '/swarm on Cache Stability Cluster');
      const baselineCoordPrompt = await renderFor(coord, coordTools);
      assert.match(baselineCoordPrompt, /<swarm_mode>/);
      assert.doesNotMatch(baselineCoordPrompt, /Cache Stability Cluster/);
      assert.doesNotMatch(baselineCoordPrompt, /Roster:/);

      await h.callSwarmTool('swarm', { action: 'add', name: 'alpha', brief: 'Inspect auth' }, coord);
      await h.callSwarmTool('swarm', { action: 'add', name: 'beta', brief: 'Inspect db' }, coord);

      const alphaAgent = h.liveAgents.get('worker-alpha-1');
      assert.ok(alphaAgent);
      session.append('plugin:dsh-antigravity-preset/swarm/member', {
        name: 'beta',
        state: 'waiting',
        updatedAt: Date.now(),
      }, { ignorable: true });
      await h.callSwarmTool('swarm_post', { message: '@coordinator @beta Finished initial scan' }, alphaAgent);
      await h.runCommand(coord, '/swarm title Renamed Cluster');
      await h.runCommand(coord, '/swarm kill beta');

      const afterChurnCoordPrompt = await renderFor(coord, coordTools);
      assert.equal(afterChurnCoordPrompt, baselineCoordPrompt, 'Coordinator prefix must remain byte-identical after worker churn and board posts');

      const workerTools = await h.app.tools.resolve({
        agent: alphaAgent,
        modelSelection: alphaAgent.model.current(),
        signal: new AbortController().signal,
      });
      try {
        const workerPrompt = await renderFor(alphaAgent, workerTools);
        assert.equal(workerPrompt, baselineCoordPrompt, 'Worker prefix must stay role-neutral and byte-identical to Coordinator');
      } finally {
        workerTools.dispose();
      }
    } finally {
      coordTools.dispose();
    }
  } finally {
    await h.cleanup();
  }
});
