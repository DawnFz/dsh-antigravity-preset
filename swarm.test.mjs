import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { loadRuntime, packageDir } from './test-support/runtime.mjs';

const execFileAsync = promisify(execFile);

const host = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));

const { Context } = host('@deepseek-ai/cordis');
const { z: zod } = host('zod');
const yamlMod = host('js-yaml');
const { SessionId } = host('@deepseek-ai/dsh-session');
const { SessionStore, appendPluginRecord } = host('@deepseek-ai/dsh-session-store');
const { SessionProjectionRegistry } = host('@deepseek-ai/dsh-session-projection');
const persistenceJsonlMod = host('@deepseek-ai/dsh-session-persistence-jsonl');
const sessionDataPersistedMod = host('@deepseek-ai/dsh-session-data-persisted');
const storageMod = host('@deepseek-ai/dsh-storage');
const storageJsonMod = host('@deepseek-ai/dsh-storage-json');
const storageDomainMod = host('@deepseek-ai/dsh-storage-domain');
const { CommandRuntime } = host('@deepseek-ai/dsh-commands');
const { SystemPrompt, renderPrompt } = host('@deepseek-ai/dsh-system-prompt');
const { ToolsService, validateJsonSchemaValue } = host('@deepseek-ai/dsh-tools');
const { ToolStep } = host('@deepseek-ai/dsh-tools/pipeline');
const toolRegistryNativeMod = host('@deepseek-ai/dsh-tool-registry-native');
const { scopeChainOf, scopeTarget } = host('@deepseek-ai/dsh-scope');
const { leakedServices } = host('@deepseek-ai/dsh-agent-preset-registry');

const projectionsMod = await loadRuntime('projections.js');
const routesMod = await loadRuntime('llm-routes.js');
const worktreeMod = await loadRuntime('swarm-worktree.js');
const swarmMod = await loadRuntime('swarm.js');
const hostIndexMod = await loadRuntime('index.js');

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
  getWorktreeDirtyFiles,
  landWorkerWorktree,
  removeWorkerWorktree,
  validateWorkerName,
} = worktreeMod;

const SECOND_WORKER_ROUTE = { provider: 'workbuddy', model: 'gemini-4-flash', reasoningEffort: 'low' };

const tempRoot = await mkdtemp(join(tmpdir(), 'ag-swarm-test-'));
after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

const COORDINATOR_ROUTE = { provider: 'workbuddy', model: 'gemini-4-carbon', reasoningEffort: 'high' };
const WORKER_ROUTE = { provider: 'workbuddy', model: 'deepseek-v4.1-flash', reasoningEffort: 'low' };

function createMockLlm(routes = [COORDINATOR_ROUTE, WORKER_ROUTE, SECOND_WORKER_ROUTE]) {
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

function createFakeAgent(session, initialRoute = COORDINATOR_ROUTE, { status = 'busy' } = {}) {
  let current = { ...initialRoute };
  const selectedHistory = [];
  const steered = [];
  const followedUp = [];
  const cancelled = [];
  return {
    id: session.id,
    session,
    status,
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
    steer: (msg) => steered.push(msg),
    followup: (msg) => followedUp.push(msg),
    cancel: (reason, opts) => cancelled.push({ reason, opts }),
    _selectedHistory: selectedHistory,
    _steered: steered,
    _followedUp: followedUp,
    _cancelled: cancelled,
  };
}

async function createTestSession(app, id, opts = {}, disposers = []) {
  const meta = {
    ...(opts?.meta ?? {}),
    ...(opts?.cwd !== undefined ? { cwd: opts.cwd } : {}),
  };
  const data = await app.sessionData.create(SessionId(id), meta);
  const session = app.sessions.prepare(data, { mode: 'create' });
  const detach = app.sessions.enter(session);
  app.sessions.announce(session);
  let closed = false;
  const closeHandle = async () => {
    if (closed) return;
    closed = true;
    try { detach(); } catch {}
    await data.close().catch(() => {});
  };
  disposers.push(closeHandle);
  return { session, data, closeHandle };
}

async function createSwarmHarness({
  withHostIndex = false,
  storageDir,
  persistenceDir,
  workingDir,
  rootApprovalOutcome = 'allowed-once',
  maxActiveSubagents = 8,
  failOnSpawnName,
  stallWatchdogMs,
  allowForkProvider = true,
  spawnDelayMs = 0,
} = {}) {
  const app = new Context();
  app.baseUrl = pathToFileURL(join(process.env.DSH_INSTALL_DIR, 'package.json')).href;
  const fibers = [];
  const sessionDisposers = [];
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
  await mount(sessionDataPersistedMod.default ?? sessionDataPersistedMod);
  await mount(SessionProjectionRegistry);
  await mount(SystemPrompt, { personaPrefix: '' });
  await mount(ToolsService);
  await mount(toolRegistryNativeMod.default ?? toolRegistryNativeMod);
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
  const initialDescriptorRoutes = new Map();
  const childSessions = new Map();
  const activations = [];
  const disposedActivations = [];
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
    config: {
      maxActiveSubagents: { get: () => maxActiveSubagents },
    },
    getProvider: (name) => (name === 'spawn' || (allowForkProvider && name === 'fork') ? { name } : undefined),
    rootOf: (agent) => rootMap.get(agent.id) ?? agent,
    namesOf: (agent) => ({
      self: nameMap.get(agent.id) ?? 'lead',
      parent: 'lead',
    }),
    startActivation: async (spec) => {
      if (spawnDelayMs > 0) {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, spawnDelayMs));
      }
      if (failOnSpawnName && spec.name === failOnSpawnName) {
        throw new Error(`Injected spawn failure for "${spec.name}"`);
      }
      childSeq += 1;
      const childId = `worker-${spec.name}-${childSeq}`;
      const parentRoot = rootMap.get(spec.parent.id) ?? spec.parent;
      const { session: childSession } = await createTestSession(app, childId, {
        cwd: spec.cwd ?? workingDir,
        meta: { origin: 'subagent', parentSession: spec.parent.id, delegationDepth: 1 },
      }, sessionDisposers);
      const initialRoute = spec.agentOptions ?? spec.parent.model.current();
      const childAgent = createFakeAgent(childSession, initialRoute);
      liveAgents.set(childSession.id, childAgent);
      childSessions.set(childSession.id, childSession);
      initialDescriptorRoutes.set(childSession.id, initialRoute);
      rootMap.set(childSession.id, parentRoot);
      nameMap.set(childSession.id, spec.name);
      const resultDeferred = Promise.withResolvers();
      const record = {
        id: childSession.id,
        childId: childSession.id,
        name: spec.name,
        spec,
        result: resultDeferred.promise,
        _resolveResult: resultDeferred.resolve,
        dispose: async () => {
          disposedActivations.push(childSession.id);
          liveAgents.delete(childSession.id);
          resultDeferred.resolve({ status: 'disposed' });
        },
      };
      activations.push(record);
      return record;
    },
    sendMessage: async (sender, targetId, content) => {
      if (!liveAgents.has(targetId) && childSessions.has(targetId)) {
        // Simulate DSH restoreTarget reloading the child's original creation descriptor route.
        const restoredAgent = createFakeAgent(childSessions.get(targetId), initialDescriptorRoutes.get(targetId));
        liveAgents.set(targetId, restoredAgent);
      }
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
  const swarmFiber = await mount(swarmMod, stallWatchdogMs ? { stallWatchdogMs } : undefined);
  const projectionHandle = await app.sessionProjections.register(createSwarmProjection(zod));
  const readState = (session) => projectionHandle.stateOf(session);

  const registerCoordinator = async (id = 'coord-sess', initialRoute = COORDINATOR_ROUTE, opts = {}) => {
    const { session, closeHandle } = await createTestSession(app, id, workingDir ? { cwd: workingDir } : {}, sessionDisposers);
    const agent = createFakeAgent(session, initialRoute, opts);
    liveAgents.set(session.id, agent);
    rootMap.set(session.id, agent);
    return { session, agent, closeHandle };
  };

  const runCommand = (agent, line) => executeAntigravityCommand(agent, line, new AbortController().signal, scopeChainOf);

  const resolveToolAdmission = async (agent) => {
    const toolStep = ToolStep.capture(app.tools, agent);
    const names = new Set(toolStep.declarations.map((t) => t.name));
    return {
      view: () => ({ has: (name) => names.has(name) }),
      assembleExtra: { toolStep },
      dispose: () => {},
    };
  };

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

  const dispatchPreExecute = (exec) => app.waterfall(
    scopeTarget(app.tools, exec.agent),
    'tools/pre-execute',
    exec,
    () => Promise.resolve({ kind: 'allow' }),
  );

  const dispatchPreStep = (agent, messages = [], modelSelection = agent.model.current()) => app.waterfall(
    scopeTarget(agent, agent),
    'agent/pre-step',
    {
      agent,
      messages,
      turn: 1,
      step: 1,
      signal: new AbortController().signal,
      modelSelection,
    },
    () => Promise.resolve({ kind: 'enter', messages }),
  );

  const dispatchRequestFinish = (agent, reason) => app.waterfall(
    scopeTarget(agent, agent),
    'agent/request-finish',
    {
      agent,
      turn: 1,
      step: 1,
      attemptId: 1,
      config: agent.model.current(),
      reason,
      startTime: Date.now(),
      endTime: Date.now(),
      signal: new AbortController().signal,
    },
    () => Promise.resolve(undefined),
  );

  const dispatchRequestError = (agent, failure) => dispatchRequestFinish(agent, { kind: 'error', failure });

  const cleanup = async () => {
    await projectionHandle.dispose();
    for (const close of sessionDisposers) {
      await close();
    }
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
    disposedActivations,
    sentMessages,
    interrupted,
    rootApprovals,
    readState,
    registerCoordinator,
    runCommand,
    resolveToolAdmission,
    callSwarmTool,
    dispatchPreExecute,
    dispatchPreStep,
    dispatchRequestFinish,
    dispatchRequestError,
    cleanup,
  };
}

test('1. Swarm projection fold, bounded posts/approvals, and V4 JSONL persistence cold reload', async () => {
  const persistenceDir = join(tempRoot, 'swarm-persist');
  const h = await createSwarmHarness({ withHostIndex: true, persistenceDir });
  try {
    const { session, agent, closeHandle } = await h.registerCoordinator('swarm-persist-sess');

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
    await closeHandle();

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
    const toolSet = await h.resolveToolAdmission(agent);
    try {
      assert.equal(toolSet.view(agent).has('swarm'), false);
      assert.equal(toolSet.view(agent).has('swarm_post'), false);
      const assembly = await h.app.systemPrompt.assemble({
        agent,
        session: agent.session,
        scope: agent,
        modelSelection: agent.model.current(),
        ...toolSet.assembleExtra,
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

    const initial = h.readState(session);
    for (const [name, args] of [
      ['swarm', { Action: 'add', name: 'unexpected', brief: 'No worker' }],
      ['swarm', { action: 'status', Action: 'kill' }],
      ['swarm', { action: 'kill', name: 'bob', force: 'true' }],
      ['swarm_post', { message: 'No post', mentions: [0] }],
      ['swarm_post', { message: 'No post', Mentions: ['bob'] }],
    ]) {
      await assert.rejects(h.callSwarmTool(name, args, coord), { code: 'INVALID_ARGS' });
    }
    assert.deepEqual(h.readState(session), initial);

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
  assert.throws(() => validateWorkerName('lead'), /reserved/);
  assert.throws(() => validateWorkerName('all'), /reserved/);
  assert.throws(() => validateWorkerName('BadName'), /Invalid worker name/);
  assert.throws(() => validateWorkerName('1worker'), /Invalid worker name/);
  assert.throws(() => validateWorkerName('bad_name'), /Invalid worker name/);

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
    for (const name of ['read_file', 'search_transcript', 'read_transcript']) {
      assert.equal(await askApproval(name), 'allowed-once');
    }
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

/** Simulate a committed preset round trip while the original scope still exists. */
async function restartSwarm(h, agent) {
  for (const agentPreset of ['standard', 'antigravity']) {
    agent.session.append('agent-preset/selected', { agentPreset });
    assert.equal(h.readState(agent.session).enabled, false);
  }
  assert.equal((await h.runCommand(agent, '/swarm on New team')).result.kind, 'success');
}

test('preset switch cancels Swarm startup before its first config or kickoff', async () => {
  const h = await createSwarmHarness();
  try {
    const { session, agent } = await h.registerCoordinator('swarm-pending-start');
    for (const command of ['/swarm on', '/swarm Investigate a failure']) {
      const pending = h.runCommand(agent, command);
      session.append('agent-preset/selected', { agentPreset: 'standard' });
      session.append('agent-preset/selected', { agentPreset: 'antigravity' });
      const seq = session.seq;
      assert.equal((await pending).result.kind, 'error');
      assert.equal(session.seq, seq);
      assert.equal(h.readState(session).enabled, false);
      assert.deepEqual(agent._steered, []);
      assert.deepEqual(agent._followedUp, []);
    }
  } finally {
    await h.cleanup();
  }
});

test('preset round trip rolls back a late activation instead of adding a stale worker', { timeout: 10000 }, async () => {
  const h = await createSwarmHarness();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  try {
    const { session, agent } = await h.registerCoordinator('swarm-pending-spawn');
    await h.runCommand(agent, '/swarm on');
    const start = h.app.subagents.startActivation;
    h.app.subagents.startActivation = async spec => {
      const activation = await start(spec);
      started.resolve(activation);
      await release.promise;
      return activation;
    };
    const pending = h.callSwarmTool('swarm', { action: 'add', name: 'late', n: 2, brief: 'Investigate' }, agent);
    const worker = await started.promise;
    await restartSwarm(h, agent);
    const seq = session.seq;
    release.resolve();
    await assert.rejects(pending, /no longer available/);
    assert.equal(session.seq, seq);
    assert.deepEqual(h.readState(session).members, {});
    assert.equal(h.activations.length, 1);
    assert.deepEqual(h.disposedActivations, [worker.childId]);
    assert.equal(h.liveAgents.has(worker.childId), false);
    await h.callSwarmTool('swarm', { action: 'add', name: 'late-1', brief: 'Retry' }, agent);
    assert.equal(h.readState(session).members['late-1'].state, 'working');
  } finally {
    release.resolve();
    await h.cleanup();
  }
});

test('preset round trip stops stale approvals, message delivery and worker teardown from affecting a new team', { timeout: 10000 }, async () => {
  const h = await createSwarmHarness();
  const resume = Promise.withResolvers();
  try {
    const { session, agent } = await h.registerCoordinator('swarm-pending-calls');
    await h.runCommand(agent, '/swarm on');
    await h.callSwarmTool('swarm', { action: 'add', name: 'team', n: 2, brief: 'Inspect' }, agent);
    const first = h.liveAgents.get(h.readState(session).members['team-1'].sessionId);
    const approving = Promise.withResolvers();
    const sending = Promise.withResolvers();
    const closing = Promise.withResolvers();
    const approval = h.app.waterfall(scopeTarget(first, first), 'approval/request', {
      agent: first, toolName: 'edit_file', callId: 'old-call', signal: new AbortController().signal,
    }, async () => {
      approving.resolve();
      await resume.promise;
      return 'unavailable';
    });
    const send = h.app.subagents.sendMessage;
    h.app.subagents.sendMessage = async (...args) => {
      const result = await send(...args);
      sending.resolve();
      await resume.promise;
      return result;
    };
    const post = h.callSwarmTool('swarm_post', { message: '@all test' }, agent);
    await Promise.all([approving.promise, sending.promise]);
    first.whenIdle = () => { closing.resolve(); return resume.promise; };
    const off = h.runCommand(agent, '/swarm off');
    await closing.promise;
    await restartSwarm(h, agent);
    const seq = session.seq;
    resume.resolve();
    await assert.rejects(post, /no longer available/);
    assert.equal(await approval, 'unavailable');
    assert.equal((await off).result.kind, 'error');
    assert.equal(session.seq, seq);
    const state = h.readState(session);
    assert.equal(state.enabled, true);
    assert.deepEqual(state.approvals, []);
    assert.deepEqual(state.members, {});
    assert.equal(state.posts.length, 1);
    assert.equal(h.rootApprovals.length, 0);
    assert.equal(h.sentMessages.length, 1);
    assert.equal(h.interrupted.length, 1);
  } finally {
    resume.resolve();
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
    const control = presetRow.config.plugins.find((row) => row.id === 'tool-subagent-control');
    assert.equal(control?.config?.interrupt, true);
    assert.equal(presetRow.config.plugins.some((row) => row.id === 'workflow-ptc' || row.id === 'tool-workflow'), false);
    const toolDocRow = presetRow.config.plugins.find((row) => row.id === 'tool-document');
    assert.equal(toolDocRow?.name, '@deepseek-ai/dsh-tool-document');
    assert.equal(toolDocRow?.disabled, undefined);
    assert.equal(presetRow.config.plugins.some((row) => row.id === 'tool-office'), false);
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
  let forcedGraphFilter = null;

  try {
    const executedRemote = [];
    const fallbackCalls = [];
    const requests = [];
    const presets = new Set();
    const available = ['orchestrator', 'swarm'];
    const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
    const directory = (names) => reply({ ok: true, value: { commands: names.map((name) => ({ name })) } });
    const success = (text) => reply({ ok: true, value: { name: 'swarm', result: { kind: 'success', text } } });
    let listCommands = () => directory(available);
    let runCommand = () => success('done');
    new Function('fetch', clientSource)(async (url, init) => {
      assert.equal(init.method, 'POST');
      const { sessionId, line } = JSON.parse(init.body);
      if (url === 'api/dsh-antigravity/commands') {
        requests.push(sessionId);
        return listCommands(sessionId);
      }
      assert.equal(url, 'api/dsh-antigravity/command');
      executedRemote.push([sessionId, line]);
      return runCommand(sessionId, line);
    });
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
        if (val === 'default' && forcedGraphFilter !== null) {
          return [forcedGraphFilter, () => {}];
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
              $on(event, listener) {
                assert.equal(event, 'agent-preset/selected');
                presets.add(listener);
                return () => presets.delete(listener);
              },
              commands: {
                execute: async (sid, line) => {
                  fallbackCalls.push([sid, line]);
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
      useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? sampleSwarm : null),
      t: (k) => k,
    });
    const renderSwarm = (slot, sessionId, agentPreset, state = null) => slot.component({
      sessionId,
      useSession: () => false,
      useProjection: (key) => key === 'agentPreset' ? agentPreset : key === projectionsMod.SWARM_PROJECTION_KEY ? state : null,
      t: (k) => k,
    });
    for (const slot of [swarmDock, sidebarBody]) {
      assert.equal(renderSwarm(slot, 'sw-1', 'standard', sampleSwarm), null);
      for (const preset of ['antigravity', null, undefined]) {
        assert.ok(renderSwarm(slot, 'sw-2', preset, sampleSwarm));
      }
    }
    const dockBtns = findElements(dockActive, 'button');
    const panelBtn = dockBtns.find((b) => collectText(b).trim() === 'panel');
    assert.ok(panelBtn);
    const running = swarmDock.component({
      sessionId: 'sw-2', useSession: () => true,
      useProjection: key => key === 'agentPreset' ? 'antigravity' : sampleSwarm, t: key => key,
    });
    const disabled = findElements(running, 'button');
    assert.equal(disabled.length, dockBtns.length);
    assert.ok(disabled.every(button => button.props.disabled));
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
    const panelKeys = new Set();
    const boardView = sidebarBody.component({
      sessionId: 'sw-2',
      useProjection: (key) => {
        panelKeys.add(key);
        return key === projectionsMod.SWARM_PROJECTION_KEY ? sampleSwarm : null;
      },
      t: (k) => k,
    });
    assert.deepEqual(panelKeys, new Set(['agentPreset', projectionsMod.SWARM_PROJECTION_KEY, projectionsMod.ORCHESTRATOR_PROJECTION_KEY]));
    assert.match(collectText(boardView), /Please inspect auth\.js/);

    // Members tab + Kill button
    forcedPanelTab = 'members';
    const membersView = sidebarBody.component({
      sessionId: 'sw-2',
      useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? sampleSwarm : null),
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
      useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? sampleSwarm : null),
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
      useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? multiSwarm : null),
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
    assert.deepEqual(msgCards.map((c) => c.props['data-align']), ['right', 'left', 'left', 'center']);
    const msgSeqs = findElements(multiBoard, 'span')
      .filter((el) => el.props?.className === 'antigravity-swarm-seq')
      .map((el) => collectText(el).trim());
    assert.deepEqual(msgSeqs, ['#4', '#3', '#2', '#1']);
    const boardSortBtn = findElements(multiBoard, 'button').find((b) => b.props?.className === 'antigravity-swarm-sort-btn');
    assert.equal(boardSortBtn?.props?.['data-sort'], 'desc');
    const msgTriggers = findElements(multiBoard, 'button').filter((b) => b.props?.className === 'antigravity-swarm-msg-trigger');
    assert.equal(msgTriggers.length, 4);
    assert.equal(msgTriggers.every((b) => b.props['aria-expanded'] === 'false'), true);

    // Members: reverse chronological (newest on top, coordinator on bottom), flat rows, no static brief, collapsible live updates
    forcedPanelTab = 'members';
    const multiMembers = sidebarBody.component({
      sessionId: 'sw-3',
      useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? multiSwarm : null),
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
    assert.equal(findElements(multiMembers, 'button').some((b) => b.props?.className === 'antigravity-swarm-sort-btn'), false);
    const liveBtns = findElements(multiMembers, 'button').filter((b) => b.props?.className === 'antigravity-swarm-live-btn');
    assert.equal(liveBtns.length, 1, 'Only members with live post/status/approval should show collapsed live disclosure');
    assert.equal(liveBtns[0].props['aria-expanded'], 'false');
    assert.match(collectText(liveBtns[0]), /#4.*Reported live delta/);
    assert.doesNotMatch(multiMembersText, /SECOND_LIVE_LINE/);

    // Graph: non-overlapping BFS node rects, unified flowing-dot channels, breathing status dots, zoom toolbar
    forcedPanelTab = 'graph';
    forcedGraphFilter = 'default';
    const defaultFilteredGraph = sidebarBody.component({
      sessionId: 'sw-3',
      useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? multiSwarm : null),
      t: (k) => k,
    });
    const defaultSvg = findElements(defaultFilteredGraph, 'svg').find((s) => s.props?.role === 'img');
    assert.doesNotMatch(collectText(defaultSvg), /@worker-third/, 'Silent killed node should be folded in default filter');
    assert.equal(findElements(defaultSvg, 'rect').filter((r) => r.props?.width === 148 && r.props?.height === 50).length, 4);

    forcedGraphFilter = 'all';
    const multiGraph = sidebarBody.component({
      sessionId: 'sw-3',
      useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? multiSwarm : null),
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

    const stageDiv = findElements(multiGraph, 'div').find((d) => d.props?.className === 'antigravity-swarm-graph-stage');
    assert.equal(stageDiv?.props?.['data-layout'], 'radial', 'Default Swarm graph layout should be radial (Scheme D)');
    const layoutBtns = findElements(multiGraph, 'button').filter((b) => b.props?.className === 'antigravity-swarm-layout-btn');
    assert.deepEqual(
      layoutBtns.map((b) => b.props['data-layout']),
      ['radial', 'spine', 'horizontal', 'indented'],
      'Layout switcher should place default radial first followed by spine, horizontal, indented',
    );
    const activeLayoutBtn = layoutBtns.find((b) => b.props['data-active'] === 'true');
    assert.equal(activeLayoutBtn?.props?.['data-layout'], 'radial');
    assert.equal(activeLayoutBtn?.props?.['aria-pressed'], 'true');

    const nodeRects = findElements(mainSvg, 'rect').filter((r) => r.props?.width === 148 && r.props?.height === 50);
    assert.equal(nodeRects.length, 5, 'coordinator + 4 workers should render as 148x50 nodes');
    const [, , vbW, vbH] = String(mainSvg.props.viewBox).split(/\s+/).map(Number);
    for (const r of nodeRects) {
      assert.ok(r.props.x >= 0 && r.props.x + 148 <= vbW, `Node ${r.props.x} must stay within viewBox width ${vbW}`);
      assert.ok(r.props.y >= 0 && r.props.y + 50 <= vbH, `Node ${r.props.y} must stay within viewBox height ${vbH}`);
    }
    for (let i = 0; i < nodeRects.length; i += 1) {
      for (let j = i + 1; j < nodeRects.length; j += 1) {
        const a = nodeRects[i].props;
        const b = nodeRects[j].props;
        const overlaps = Math.abs(a.x - b.x) < 148 && Math.abs(a.y - b.y) < 50;
        assert.equal(overlaps, false, `Nodes (${a.x},${a.y}) and (${b.x},${b.y}) must not overlap in 2D`);
      }
    }
    const graphToolBtns = findElements(multiGraph, 'button').filter((b) => b.props?.className === 'antigravity-swarm-graph-btn');
    assert.deepEqual(graphToolBtns.map((b) => b.props['aria-label']), ['zoomOut', 'resetView', 'zoomIn', 'fitView']);

    // Custom slash menu category, icons, capitalized labels, and claim dispatch
    assert.equal(registeredSources.length, 1);
    const agSource = registeredSources[0];
    assert.equal(agSource.trigger, '/');
    assert.equal(agSource.name, 'antigravity');
    assert.equal(agSource.order, 2);
    assert.deepEqual(await agSource.candidates({ sessionId: 'sw-2' }, { position: 'inline', query: '' }), []);
    const allCandidates = await agSource.candidates({ sessionId: 'sw-2' }, { position: 'leading', query: '' });
    assert.deepEqual(allCandidates.map((c) => c.name), ['orchestrator', 'swarm']);
    assert.notEqual(allCandidates[0].value, allCandidates[1].value);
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
    assert.equal(filteredCandidates[0].value, allCandidates[1].value);

    const beforeRemoteCount = executedRemote.length;
    const first = { sessionId: 'sw-2' };
    const second = { sessionId: 'sw-3' };
    const candidates = (session = first, signal) => agSource.candidates(session, { position: 'leading', query: '', signal });
    const pick = (candidate, session = first) => agSource.onPick({ session, candidate });
    const space = (session = first) => agSource.matchSpace(session, '/orchestrator');
    const enter = (session = first) => agSource.matchEnter(session, '/swarm status');
    const switchPreset = () => { for (const listener of presets) listener(first.sessionId, 'standard'); };
    const reset = () => { for (const listener of listeners.get('connection/reset') ?? []) listener(); };
    const feedback = (session = first) => renderSwarm(swarmDock, session.sessionId, 'antigravity');
    assert.equal(space(second), undefined, 'No optimistic cold claims');
    assert.equal(pick(allCandidates[1], second), undefined, 'A candidate cannot cross sessions');
    const pickOutcome = pick(allCandidates[1]);
    assert.equal(pickOutcome.claim.name, 'swarm');
    assert.equal(pickOutcome.claim.token, '/swarm ');
    assert.equal((await pickOutcome.claim.submit('status')).kind, 'success');
    const spaceOutcome = space();
    assert.equal(spaceOutcome.claim.name, 'orchestrator');
    assert.equal(spaceOutcome.claim.token, '/orchestrator ');
    const enterOutcome = await enter(second);
    assert.equal(enterOutcome.claim.name, 'swarm');
    assert.equal((await enterOutcome.claim.submit('status')).kind, 'success');
    assert.deepEqual(executedRemote.slice(beforeRemoteCount), [
      ['sw-2', '/swarm status'],
      ['sw-3', '/swarm status'],
    ]);
    assert.ok(feedback() && feedback(second));
    switchPreset();
    assert.equal(feedback(), null);
    assert.ok(feedback(second));
    assert.equal(space(), undefined);
    assert.ok(space(second));
    assert.deepEqual(await candidates({}), []);
    assert.equal(await agSource.matchEnter(first, '/other'), undefined);
    listCommands = () => directory([]);
    assert.deepEqual(await candidates(), []);
    assert.equal(await enter(), undefined);
    assert.equal(await agSource.matchClaim(first, '/swarm'), undefined);
    assert.equal(space(), undefined);

    // One shared directory request must survive cancellation of just one consumer.
    const pending = Promise.withResolvers();
    listCommands = () => pending.promise;
    const beforeWarm = requests.length;
    const cancelled = new AbortController();
    agSource.warm(first);
    const aborted = candidates(first, cancelled.signal);
    const fresh = candidates();
    const restored = agSource.matchClaim(first, '/swarm');
    const concurrentEnter = enter();
    const abortedClaim = agSource.matchClaim(first, '/swarm', cancelled.signal);
    cancelled.abort();
    await assert.rejects(abortedClaim, { name: 'AbortError' });
    assert.deepEqual(await aborted, []);
    pending.resolve(directory(available));
    const freshCandidates = await fresh;
    assert.equal((await restored).name, 'swarm');
    assert.equal((await concurrentEnter).claim.name, 'swarm');
    assert.deepEqual(requests.slice(beforeWarm), [first.sessionId]);
    assert.equal(pick(allCandidates[1]), undefined, 'Old picks stay invalid after reactivation');
    assert.equal((await pickOutcome.claim.submit('status')).kind, 'error');
    assert.equal(executedRemote.length, beforeRemoteCount + 2);
    assert.ok(pick(freshCandidates[1]));

    // In-flight responses from previous generations cannot renew claims or feedback.
    for (const [invalidate, replyLate] of [
      [switchPreset, () => reply({ ok: false, error: { code: 'late', message: 'stale error' } })],
      [switchPreset, () => reply({}, 404)],
      [reset, () => success('stale success')],
    ]) {
      const staleList = Promise.withResolvers();
      const staleCommand = Promise.withResolvers();
      const staleClaim = space().claim;
      listCommands = () => staleList.promise;
      runCommand = () => staleCommand.promise;
      const lookup = candidates();
      const sending = staleClaim.submit('status');
      const off = findElements(renderSwarm(swarmDock, first.sessionId, 'antigravity', sampleSwarm), 'button')
        .find((button) => button.props?.title === 'turnOff');
      const closing = off.props.onClick();
      invalidate();
      staleList.resolve(directory(available));
      staleCommand.resolve(replyLate());
      assert.deepEqual(await lookup, []);
      assert.equal((await sending).kind, 'error');
      await closing;
      assert.equal(feedback(), null);
      assert.equal(space(), undefined);
      listCommands = () => directory(available);
      await candidates();
      assert.ok(space());
    }
    assert.equal(space(second), undefined);
    assert.equal(feedback(second), null);

    const obsolete = Promise.withResolvers();
    listCommands = () => obsolete.promise;
    const oldClaim = space().claim;
    const oldSwarm = agSource.matchSpace(first, '/swarm').claim;
    const oldRequest = candidates();
    assert.equal(space(), undefined, 'Space cannot use the previous list during a pending refresh');
    const staleSuccess = Promise.withResolvers();
    runCommand = () => staleSuccess.promise;
    const oldSending = oldSwarm.submit('status');
    runCommand = () => reply({ ok: false, error: { code: 'antigravity/unknown-command', message: 'unavailable' } });
    assert.equal((await oldClaim.submit('off')).kind, 'error');
    obsolete.resolve(directory(available));
    staleSuccess.resolve(success('outdated'));
    assert.equal((await oldSending).kind, 'error');
    assert.deepEqual(await oldRequest, []);
    assert.equal(space(), undefined);
    assert.equal(feedback(), null);
    const beforeRetry = executedRemote.length;
    assert.equal((await oldClaim.submit('off')).kind, 'error');
    assert.equal(executedRemote.length, beforeRetry);
    assert.deepEqual(fallbackCalls, []);

    for (const fail of [
      () => reply({}, 503),
      () => reply({ ok: true, value: {} }),
      () => { throw new TypeError('Invalid URL'); },
      () => { throw new Error('offline'); },
    ]) {
      listCommands = () => directory(available);
      await candidates();
      assert.ok(space());
      listCommands = fail;
      assert.deepEqual(await candidates(), []);
      assert.equal(space(), undefined);
      await assert.rejects(enter(), 'Directory errors must preserve the draft');
      await assert.rejects(agSource.matchClaim(first, '/swarm'));
    }
    assert.deepEqual(fallbackCalls, []);
    listCommands = () => directory(['swarm']);
    const rejected = { kind: 'error', text: 'Preset changed' };
    runCommand = () => reply({ ok: true, value: { name: 'swarm', result: rejected } });
    assert.deepEqual(await (await enter()).claim.submit('on'), rejected);
    for (const unavailable of [() => reply({}, 404), () => { throw new TypeError('Invalid URL'); }]) {
      runCommand = unavailable;
      const { claim } = await enter();
      assert.equal(space(), undefined);
      assert.equal((await claim.submit('status')).kind, 'success');
    }
    assert.deepEqual(fallbackCalls, Array(2).fill([first.sessionId, '/swarm status']));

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
    const renderFor = async (targetAgent) => {
      const toolSet = await h.resolveToolAdmission(targetAgent);
      try {
        const assembly = await h.app.systemPrompt.assemble({
          agent: targetAgent,
          session: targetAgent.session,
          scope: targetAgent,
          modelSelection: targetAgent.model.current(),
          ...toolSet.assembleExtra,
        });
        return renderPrompt(assembly);
      } finally {
        toolSet.dispose();
      }
    };

    await h.runCommand(coord, '/swarm on Cache Stability Cluster');
    const coordToolsOn = await h.resolveToolAdmission(coord);
    try {
      assert.equal(coordToolsOn.view(coord).has('swarm'), true);
      assert.equal(coordToolsOn.view(coord).has('swarm_post'), true);
    } finally {
      coordToolsOn.dispose();
    }
    const baselineCoordPrompt = await renderFor(coord);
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

    const afterChurnCoordPrompt = await renderFor(coord);
    assert.equal(afterChurnCoordPrompt, baselineCoordPrompt, 'Coordinator prefix must remain byte-identical after worker churn and board posts');

    const workerTools = await h.resolveToolAdmission(alphaAgent);
    try {
      assert.equal(workerTools.view(alphaAgent).has('swarm'), true);
      assert.equal(workerTools.view(alphaAgent).has('swarm_post'), true);
    } finally {
      workerTools.dispose();
    }
    const workerPrompt = await renderFor(alphaAgent);
    assert.equal(workerPrompt, baselineCoordPrompt, 'Worker prefix must stay role-neutral and byte-identical to Coordinator');
  } finally {
    await h.cleanup();
  }
});

test('12. Swarm disposes activations on kill/off, caps at host maxActiveSubagents, and rolls back failed batches', async () => {
  const h = await createSwarmHarness({ maxActiveSubagents: 3, failOnSpawnName: 'batch-2' });
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-cap-sess');
    await h.runCommand(coord, '/swarm on');

    // Partial failure on target 2 rolls back batch-1 activation cleanly
    await assert.rejects(
      () => h.callSwarmTool('swarm', { action: 'add', name: 'batch', brief: 'Batch work', n: 2 }, coord),
      /Injected spawn failure/,
    );
    assert.equal(Object.keys(h.readState(session).members).length, 0);
    assert.equal(h.disposedActivations.length, 1);

    // Respect host maxActiveSubagents cap (3) even when requesting 4
    await assert.rejects(
      () => h.callSwarmTool('swarm', { action: 'add', name: 'too-many', brief: 'Work', n: 4 }, coord),
      /hostMaxActiveSubagents=3/,
    );

    await h.callSwarmTool('swarm', { action: 'add', name: 'w1', brief: 'Slice 1' }, coord);
    const w1Id = h.readState(session).members.w1.sessionId;
    await h.callSwarmTool('swarm', { action: 'kill', name: 'w1' }, coord);
    assert.ok(h.disposedActivations.includes(w1Id), 'kill must dispose resident activation');

    await h.callSwarmTool('swarm', { action: 'add', name: 'w2', brief: 'Slice 2' }, coord);
    const w2Id = h.readState(session).members.w2.sessionId;
    await h.runCommand(coord, '/swarm off');
    assert.ok(h.disposedActivations.includes(w2Id), '/swarm off must dispose remaining active workers');
  } finally {
    await h.cleanup();
  }
});

test('13. swarm(action="model") syncs onto cold-restored workers via swarm_post and agent/pre-step', async () => {
  const h = await createSwarmHarness();
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-model-restore');
    await h.runCommand(coord, '/swarm on');
    await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'coder',
      brief: 'Implement fix',
      model: 'workbuddy/deepseek-v4.1-flash@low',
    }, coord);
    const coderId = h.readState(session).members.coder.sessionId;
    const initialCoder = h.liveAgents.get(coderId);
    initialCoder.session.append('turn/end', { turn: 1 });
    await Promise.resolve();

    // Simulate natural activation settlement removing child from liveAgents while waiting
    h.liveAgents.delete(coderId);

    const switched = await h.callSwarmTool('swarm', {
      action: 'model',
      name: 'coder',
      model: 'workbuddy/gemini-4-flash@low',
    }, coord);
    assert.equal(switched.applied, 'on-next-wake');

    // Waking via swarm_post restores target and syncs updated model onto the restored agent
    await h.callSwarmTool('swarm_post', { message: '@coder Continue with new model' }, coord);
    const restoredCoder = h.liveAgents.get(coderId);
    assert.ok(restoredCoder);
    assert.deepEqual(restoredCoder.model.current(), SECOND_WORKER_ROUTE);

    // Even if an agent enters pre-step with stale selection, agent/pre-step enforces projection route
    restoredCoder.model.select(WORKER_ROUTE);
    await h.dispatchPreStep(restoredCoder, [], WORKER_ROUTE);
    assert.deepEqual(restoredCoder.model.current(), SECOND_WORKER_ROUTE);
  } finally {
    await h.cleanup();
  }
});

test('14. Swarm blocks generic subagent, workflow, and send_message bypasses only while Swarm is ON', async () => {
  const h = await createSwarmHarness();
  try {
    const { agent: coord } = await h.registerCoordinator('swarm-channel-sess');
    assert.equal((await h.dispatchPreExecute({ name: 'subagent', arguments: {}, agent: coord })).kind, 'allow');
    assert.equal((await h.dispatchPreExecute({ name: 'send_message', arguments: {}, agent: coord })).kind, 'allow');
    assert.equal((await h.dispatchPreExecute({ name: 'workflow', arguments: {}, agent: coord })).kind, 'allow');

    await h.runCommand(coord, '/swarm on');
    assert.equal((await h.dispatchPreExecute({ name: 'subagent', arguments: {}, agent: coord })).kind, 'deny');
    assert.equal((await h.dispatchPreExecute({ name: 'subagent_fork', arguments: {}, agent: coord })).kind, 'deny');
    assert.equal((await h.dispatchPreExecute({ name: 'send_message', arguments: {}, agent: coord })).kind, 'deny');
    assert.equal((await h.dispatchPreExecute({ name: 'workflow', arguments: {}, agent: coord })).kind, 'deny');

    await h.runCommand(coord, '/swarm off');
    assert.equal((await h.dispatchPreExecute({ name: 'subagent', arguments: {}, agent: coord })).kind, 'allow');
    assert.equal((await h.dispatchPreExecute({ name: 'workflow', arguments: {}, agent: coord })).kind, 'allow');
  } finally {
    await h.cleanup();
  }
});

test('15. verifier and monitor roles enforce read-only tools while keeping antigravity:swarm prefix byte-identical', async () => {
  const h = await createSwarmHarness();
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-roles-sess');
    await h.runCommand(coord, '/swarm on');
    await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'qa',
      role: 'verifier',
      brief: 'Verify checkout edge cases',
    }, coord);
    await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'sentinel',
      role: 'monitor',
      brief: 'Monitor board state',
    }, coord);
    const qaAgent = h.liveAgents.get(h.readState(session).members.qa.sessionId);
    const monAgent = h.liveAgents.get(h.readState(session).members.sentinel.sessionId);
    assert.equal(h.readState(session).members.qa.role, 'verifier');
    assert.equal(h.readState(session).members.sentinel.role, 'monitor');

    // Verifier and monitor are read-only for edit/write, mutating shell, workflow/side-effect tools, and mutating swarm actions
    for (const roAgent of [qaAgent, monAgent]) {
      assert.equal((await h.dispatchPreExecute({ name: 'edit_file', arguments: { Path: 'a.js' }, agent: roAgent })).kind, 'deny');
      for (const args of [{ command: 'rm -rf tmp' }, { Command: 'rm -rf tmp' }, { CommandLine: 'rm -rf tmp' }, { command_line: 'rm -rf tmp', wait_ms: null }]) {
        assert.equal((await h.dispatchPreExecute({ name: 'run_command', arguments: args, agent: roAgent })).kind, 'deny');
      }
      assert.equal((await h.dispatchPreExecute({ name: 'workflow', arguments: {}, agent: roAgent })).kind, 'deny');
      assert.equal((await h.dispatchPreExecute({ name: 'schedule_create', arguments: {}, agent: roAgent })).kind, 'deny');
      assert.equal((await h.dispatchPreExecute({ name: 'swarm', arguments: { action: 'add', name: 'x', brief: 'y' }, agent: roAgent })).kind, 'deny');
      assert.equal((await h.dispatchPreExecute({ name: 'swarm', arguments: { action: 'land', name: 'x' }, agent: roAgent })).kind, 'deny');
      assert.equal((await h.dispatchPreExecute({ name: 'swarm', arguments: { action: 'kill', name: 'x' }, agent: roAgent })).kind, 'deny');
      assert.equal((await h.dispatchPreExecute({ name: 'read_file', arguments: { Path: 'a.js' }, agent: roAgent })).kind, 'allow');
      for (const args of [{ command: 'npm test' }, { Command: 'npm test' }, { CommandLine: 'npm test' }]) {
        assert.equal((await h.dispatchPreExecute({ name: 'run_command', arguments: args, agent: roAgent })).kind, 'allow');
      }
      assert.equal((await h.dispatchPreExecute({ name: 'swarm', arguments: { action: 'board' }, agent: roAgent })).kind, 'allow');
      assert.equal((await h.dispatchPreExecute({ name: 'swarm', arguments: { action: 'status' }, agent: roAgent })).kind, 'allow');

      await assert.rejects(
        () => h.callSwarmTool('swarm', { action: 'add', name: 'bypass', brief: 'write' }, roAgent),
        /cannot execute swarm\(action="add"\)/,
      );
      await assert.rejects(
        () => h.callSwarmTool('swarm', { action: 'land', name: 'qa' }, roAgent),
        /cannot execute swarm\(action="land"\)/,
      );
      await assert.rejects(
        () => h.callSwarmTool('swarm', { action: 'kill', name: 'qa' }, roAgent),
        /cannot execute swarm\(action="kill"\)/,
      );
      const boardView = await h.callSwarmTool('swarm', { action: 'board' }, roAgent);
      assert.equal(boardView.ok, true);
      const statusView = await h.callSwarmTool('swarm', { action: 'status' }, roAgent);
      assert.equal(statusView.ok, true);
    }

    const renderPromptText = async (target) => {
      const toolSet = await h.resolveToolAdmission(target);
      try {
        const asm = await h.app.systemPrompt.assemble({
          agent: target,
          session: target.session,
          scope: target,
          modelSelection: target.model.current(),
          ...toolSet.assembleExtra,
        });
        return renderPrompt(asm);
      } finally {
        toolSet.dispose();
      }
    };
    assert.equal(await renderPromptText(qaAgent), await renderPromptText(coord));
  } finally {
    await h.cleanup();
  }
});

test('16. safe worktree removal protects dirty changes and swarm(action="land") merges or aborts conflicts cleanly', async () => {
  const repoDir = join(tempRoot, 'swarm-land-repo');
  await rm(repoDir, { recursive: true, force: true });
  await execFileAsync('node', ['-e', `require('fs').mkdirSync(${JSON.stringify(repoDir)}, { recursive: true })`]);
  await execFileAsync('git', ['init'], { cwd: repoDir, windowsHide: true });
  await writeFile(join(repoDir, '.gitignore'), '.agents/\n', 'utf8');
  await writeFile(join(repoDir, 'app.txt'), 'v1\n', 'utf8');
  await execFileAsync('git', ['add', '.gitignore', 'app.txt'], { cwd: repoDir, windowsHide: true });
  await execFileAsync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'], {
    cwd: repoDir,
    windowsHide: true,
  });

  const h = await createSwarmHarness({ workingDir: repoDir });
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-land-sess');
    await h.runCommand(coord, '/swarm on');

    // (a) Spawn worktree worker, make dirty change -> default kill (force=false) refuses; commit + land + kill succeeds
    await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'feat',
      workspace: 'worktree',
      brief: 'Add feature file',
    }, coord);
    const featMember = h.readState(session).members.feat;
    const featAgent = h.liveAgents.get(featMember.sessionId);
    featAgent.session.append('turn/end', { turn: 1 });
    await Promise.resolve();

    await writeFile(join(featMember.worktreePath, 'feature.txt'), 'uncommitted draft\n', 'utf8');
    const dirtyCheck = await getWorktreeDirtyFiles(featMember.worktreePath);
    assert.equal(dirtyCheck.length, 1);

    await assert.rejects(
      () => h.callSwarmTool('swarm', { action: 'kill', name: 'feat' }, coord),
      /uncommitted file/,
    );
    assert.equal(h.readState(session).members.feat.state, 'waiting');

    // Commit in worker worktree -> land into root -> kill succeeds cleanly
    await execFileAsync('git', ['add', 'feature.txt'], { cwd: featMember.worktreePath, windowsHide: true });
    await execFileAsync('git', ['-c', 'user.name=Feat', '-c', 'user.email=feat@example.com', 'commit', '-m', 'add feature'], {
      cwd: featMember.worktreePath,
      windowsHide: true,
    });

    const landed = await h.callSwarmTool('swarm', { action: 'land', name: 'feat' }, coord);
    assert.equal(landed.ok, true);
    assert.equal(landed.commits, 1);
    assert.equal((await readFile(join(repoDir, 'feature.txt'), 'utf8')).replace(/\r\n/g, '\n'), 'uncommitted draft\n');

    await h.callSwarmTool('swarm', { action: 'kill', name: 'feat' }, coord);
    assert.equal(h.readState(session).members.feat.state, 'killed');

    // (b) Conflicting branch aborts merge cleanly without leaving root repo dirty, and /swarm off preserves dirty worktree
    await h.callSwarmTool('swarm', { action: 'add', name: 'conflict', workspace: 'worktree', brief: 'Edit app.txt' }, coord);
    const conflictMember = h.readState(session).members.conflict;
    h.liveAgents.get(conflictMember.sessionId).session.append('turn/end', { turn: 1 });
    await Promise.resolve();

    await writeFile(join(repoDir, 'app.txt'), 'root-v2\n', 'utf8');
    await execFileAsync('git', ['add', 'app.txt'], { cwd: repoDir, windowsHide: true });
    await execFileAsync('git', ['-c', 'user.name=Root', '-c', 'user.email=root@example.com', 'commit', '-m', 'root edit'], {
      cwd: repoDir,
      windowsHide: true,
    });

    await writeFile(join(conflictMember.worktreePath, 'app.txt'), 'worker-v2\n', 'utf8');
    await execFileAsync('git', ['add', 'app.txt'], { cwd: conflictMember.worktreePath, windowsHide: true });
    await execFileAsync('git', ['-c', 'user.name=Worker', '-c', 'user.email=w@example.com', 'commit', '-m', 'worker edit'], {
      cwd: conflictMember.worktreePath,
      windowsHide: true,
    });

    const conflictLand = await landWorkerWorktree({
      repoRoot: repoDir,
      worktreePath: conflictMember.worktreePath,
      branch: conflictMember.worktreeBranch,
    });
    assert.equal(conflictLand.landed, false);
    assert.equal(conflictLand.conflict, true);
    assert.equal((await readFile(join(repoDir, 'app.txt'), 'utf8')).replace(/\r\n/g, '\n'), 'root-v2\n');

    // Dirty worktree is preserved by /swarm off instead of discarded
    await writeFile(join(conflictMember.worktreePath, 'unsaved.txt'), 'keep me\n', 'utf8');
    const offRes = await h.runCommand(coord, '/swarm off');
    assert.match(offRes.result.text, /Preserved uncommitted worktree/);
    assert.equal(await readFile(join(conflictMember.worktreePath, 'unsaved.txt'), 'utf8'), 'keep me\n');
    const forced = await removeWorkerWorktree({
      repoRoot: repoDir,
      worktreePath: conflictMember.worktreePath,
      branch: conflictMember.worktreeBranch,
      force: true,
    });
    assert.equal(forced.removed, true);
  } finally {
    await h.cleanup();
  }
});

test('17. quota / 429 request-error pauses worker across turn/end and swarm(action="model") unpauses it', async () => {
  const h = await createSwarmHarness();
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-quota-sess');
    await h.runCommand(coord, '/swarm on');
    await h.callSwarmTool('swarm', { action: 'add', name: 'builder', brief: 'Build module' }, coord);
    const builderAgent = h.liveAgents.get(h.readState(session).members.builder.sessionId);

    // Non-error request-finish must not pause worker
    await h.dispatchRequestFinish(builderAgent, { kind: 'completed' });
    assert.notEqual(h.readState(session).members.builder.state, 'paused');

    await h.dispatchRequestError(builderAgent, { status: 429, code: 'rate_limit_exceeded', message: 'Quota exhausted' });
    assert.equal(h.readState(session).members.builder.state, 'paused');
    assert.ok(h.readState(session).posts.some((p) => p.from === 'builder' && p.to.includes('coordinator') && /paused/.test(p.body)));

    // Natural turn/end after failed turn keeps 'paused' rather than reverting to 'waiting'
    builderAgent.session.append('turn/end', { turn: 1 });
    await Promise.resolve();
    assert.equal(h.readState(session).members.builder.state, 'paused');

    await h.callSwarmTool('swarm', {
      action: 'model',
      name: 'builder',
      model: 'workbuddy/gemini-4-flash@low',
    }, coord);
    assert.equal(h.readState(session).members.builder.state, 'waiting');
  } finally {
    await h.cleanup();
  }
});

test('18. one-shot /swarm <task> kicks off coordinator and stall watchdog alerts idle monitor', async () => {
  const h = await createSwarmHarness({ stallWatchdogMs: 30 });
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-oneshot-sess', COORDINATOR_ROUTE, { status: 'idle' });
    const kickoffRes = await h.runCommand(coord, '/swarm Audit all error handlers and add regression tests');
    assert.equal(kickoffRes.result.kind, 'success');
    assert.equal(h.readState(session).enabled, true);
    assert.equal(h.readState(session).title, 'Audit all error handlers and add re...');
    assert.equal(coord._followedUp.length, 1);
    assert.match(coord._followedUp[0].content[0].text, /\[swarm kickoff\][\s\S]*Audit all error handlers and add regression tests/);

    await h.callSwarmTool('swarm', { action: 'add', name: 'watcher', role: 'monitor', brief: 'Watch progress' }, coord);
    const watcherAgent = h.liveAgents.get(h.readState(session).members.watcher.sessionId);
    watcherAgent.session.append('turn/end', { turn: 1 });
    await Promise.resolve();

    await new Promise((r) => setTimeout(r, 80));
    assert.ok(h.readState(session).posts.some((p) => /Swarm idle alert/.test(p.body)));
    assert.ok(h.sentMessages.some((m) => m.targetId === watcherAgent.id && /swarm stall check/.test(m.content[0].text)));
  } finally {
    await h.cleanup();
  }
});

test('19. client.js Swarm Members panel renders paused status and verifier role pills', async () => {
  const clientSource = await readFile(join(packageDir, 'client.js'), 'utf8');
  const prevWindow = globalThis.window;
  let loadedEntry = null;
  globalThis.window = {
    __ModuleLoader__: { load(entry) { loadedEntry = entry; } },
  };
  try {
    new Function(clientSource)();
    const mockReact = {
      createElement: (type, props, ...children) => ({ type, props: props ?? null, children: children.flat() }),
      useState: (init) => [typeof init === 'function' ? init() : (init === 'board' ? 'members' : init), () => {}],
      useEffect: () => {},
      useRef: (init) => ({ current: init }),
    };
    const plugin = loadedEntry.factory(() => mockReact);
    const registeredSlots = [];
    plugin.apply({
      locale: { register: () => () => {}, bind: () => (k) => k },
      uiConversation: { events: { register: () => () => {} } },
      slots: {
        register: (meta, component) => ({ meta, component }),
        inject(_name, factory) {
          const res = factory();
          if (res?.[Symbol.iterator]) for (const item of res) registeredSlots.push(item);
          else if (res) registeredSlots.push(res);
        },
      },
      effect: () => () => {},
      on: () => () => {},
      inject(deps, fn) {
        if (Array.isArray(deps) && deps.includes('sidebarRight') && deps.includes('sidebarRightTabs')) {
          fn({
            sidebarRight: { openTabIn: () => {}, isExpanded: () => false, toggleExpanded: () => {} },
            sidebarRightTabs: { register: () => () => {} },
            effect: (cb) => { cb(); return () => {}; },
          });
        }
      },
    });
    const sidebarBody = registeredSlots.find((s) => s.meta?.name === 'sidebar.right.pane.tab');
    const collectText = (node) => {
      if (node == null || typeof node === 'boolean') return '';
      if (typeof node === 'string' || typeof node === 'number') return String(node);
      if (Array.isArray(node)) return node.map(collectText).join(' ');
      if (typeof node.type === 'function') return collectText(node.type({ ...(node.props ?? {}), children: node.children }));
      return collectText(node.children ?? node.props?.children);
    };
    const rendered = sidebarBody.component({
      sessionId: 'ui-role-sess',
      useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? {
        enabled: true,
        title: 'UI Test',
        defaultWorktree: false,
        maxWorkers: 8,
        approvalPolicy: 'delegate-root',
        members: {
          qa: {
            name: 'qa',
            sessionId: 'c1',
            parent: 'coordinator',
            role: 'verifier',
            model: WORKER_ROUTE,
            workspace: 'inherit',
            worktreePath: null,
            worktreeBranch: null,
            state: 'paused',
            brief: 'Verify changes',
            updatedAt: 1000,
          },
        },
        posts: [],
        totalPosts: 0,
        approvals: [],
      } : null),
      t: (k) => k,
    });
    const text = collectText(rendered);
    assert.match(text, /statePaused/);
    assert.match(text, /roleVerifier/);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('20. client.js SwarmGraphCanvas defaults to radial with readable focus camera and switches cleanly across A/B/C/D', async () => {
  const clientSource = await readFile(join(packageDir, 'client.js'), 'utf8');
  const prevWindow = globalThis.window;
  let loadedEntry = null;
  const store = new Map();
  globalThis.window = {
    __ModuleLoader__: {
      load(entry) {
        loadedEntry = entry;
      },
    },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
  };

  try {
    new Function(clientSource)();
    let stateSlots = [];
    let stateCursor = 0;
    let refSlots = [];
    let refCursor = 0;
    const mockReact = {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? null,
        children: children.flat(),
      }),
      useState: (init) => {
        const idx = stateCursor++;
        if (!(idx in stateSlots)) {
          stateSlots[idx] = typeof init === 'function' ? init() : init;
        }
        const setter = (val) => {
          stateSlots[idx] = typeof val === 'function' ? val(stateSlots[idx]) : val;
        };
        return [stateSlots[idx], setter];
      },
      useEffect: () => {},
      useRef: (init) => {
        const idx = refCursor++;
        if (!(idx in refSlots)) refSlots[idx] = { current: init };
        return refSlots[idx];
      },
    };

    const plugin = loadedEntry.factory((id) => {
      if (id === 'react') return mockReact;
      throw new Error(`Unexpected require: ${id}`);
    });
    const registeredSlots = [];
    plugin.apply({
      locale: { register: () => () => {}, bind: () => (k) => k },
      uiConversation: { events: { register: () => () => {} } },
      slots: {
        register: (meta, component) => ({ meta, component }),
        inject(_name, factory) {
          const res = factory();
          if (res?.[Symbol.iterator]) for (const item of res) registeredSlots.push(item);
          else if (res) registeredSlots.push(res);
        },
      },
      effect: () => () => {},
      on: () => () => {},
      inject(deps, fn) {
        if (Array.isArray(deps) && deps.includes('sidebarRight') && deps.includes('sidebarRightTabs')) {
          fn({
            sidebarRight: { openTabIn: () => {}, isExpanded: () => false, toggleExpanded: () => {} },
            sidebarRightTabs: { register: () => () => {} },
            effect: (cb) => { cb(); return () => {}; },
          });
        }
      },
    });
    const sidebarBody = registeredSlots.find((s) => s.meta?.name === 'sidebar.right.pane.tab');
    assert.ok(sidebarBody);

    const expandTree = (node) => {
      if (node == null || typeof node !== 'object') return node;
      if (Array.isArray(node)) return node.map(expandTree);
      if (typeof node.type === 'function') {
        return expandTree(node.type({ ...(node.props ?? {}), children: node.children }));
      }
      const nextChildren = Array.isArray(node.children)
        ? node.children.map(expandTree)
        : expandTree(node.children);
      return { ...node, children: nextChildren };
    };

    const findElements = (node, type, out = []) => {
      if (!node || typeof node !== 'object') return out;
      if (Array.isArray(node)) {
        for (const child of node) findElements(child, type, out);
        return out;
      }
      if (node.type === type) out.push(node);
      findElements(node.children ?? node.props?.children, type, out);
      return out;
    };

    const largeSwarm = {
      enabled: true,
      title: 'Large Multi-Level Swarm',
      defaultWorktree: false,
      maxWorkers: 12,
      approvalPolicy: 'delegate-root',
      members: {
        architect: { name: 'architect', sessionId: 's1', parent: 'coordinator', model: WORKER_ROUTE, workspace: 'inherit', state: 'working' },
        'api-core': { name: 'api-core', sessionId: 's2', parent: 'coordinator', model: WORKER_ROUTE, workspace: 'inherit', state: 'working' },
        'api-tests': { name: 'api-tests', sessionId: 's3', parent: 'api-core', model: WORKER_ROUTE, workspace: 'inherit', state: 'working' },
        'api-docs': { name: 'api-docs', sessionId: 's4', parent: 'api-core', model: WORKER_ROUTE, workspace: 'inherit', state: 'waiting' },
        'db-mig': { name: 'db-mig', sessionId: 's5', parent: 'coordinator', model: WORKER_ROUTE, workspace: 'inherit', state: 'waiting' },
        'ui-shell': { name: 'ui-shell', sessionId: 's6', parent: 'coordinator', model: WORKER_ROUTE, workspace: 'inherit', state: 'working' },
        'ui-graph': { name: 'ui-graph', sessionId: 's7', parent: 'ui-shell', model: WORKER_ROUTE, workspace: 'inherit', state: 'working' },
        'auth-fix': { name: 'auth-fix', sessionId: 's8', parent: 'coordinator', model: WORKER_ROUTE, workspace: 'inherit', state: 'waiting' },
        verifier: { name: 'verifier', sessionId: 's9', parent: 'coordinator', role: 'verifier', model: WORKER_ROUTE, workspace: 'inherit', state: 'waiting' },
        monitor: { name: 'monitor', sessionId: 's10', parent: 'coordinator', role: 'monitor', model: WORKER_ROUTE, workspace: 'inherit', state: 'killed' },
      },
      posts: [
        { id: 'p1', from: 'coordinator', to: ['architect', 'api-core', 'db-mig', 'ui-shell', 'auth-fix', 'verifier', 'monitor'], body: 'Go', kind: 'brief', ts: 1000 },
        { id: 'p2', from: 'architect', to: ['coordinator', 'api-core'], body: 'Design ready', kind: 'post', ts: 1100 },
        { id: 'p3', from: 'api-core', to: ['coordinator', 'api-tests', 'api-docs'], body: 'Delegate api', kind: 'brief', ts: 1200 },
        { id: 'p4', from: 'api-tests', to: ['api-core', 'verifier'], body: 'Tests pass', kind: 'post', ts: 1300 },
        { id: 'p5', from: 'ui-shell', to: ['coordinator', 'ui-graph'], body: 'Delegate ui', kind: 'brief', ts: 1400 },
        { id: 'p6', from: 'ui-graph', to: ['ui-shell'], body: 'Done', kind: 'post', ts: 1500 },
      ],
      totalPosts: 6,
      approvals: [],
    };

    const renderPanel = () => {
      stateCursor = 0;
      refCursor = 0;
      return expandTree(sidebarBody.component({
        sessionId: 'large-graph-sess',
        useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? largeSwarm : null),
        t: (k) => k,
      }));
    };

    // Verify Board sort toggle (desc newest-first by default -> asc oldest-first -> desc), then switch to Graph tab
    const initialPanel = renderPanel();
    const getSeqOrder = (tree) => findElements(tree, 'span')
      .filter((s) => s.props?.className === 'antigravity-swarm-seq')
      .map((s) => s.children.join('').trim());
    assert.deepEqual(getSeqOrder(initialPanel), ['#6', '#5', '#4', '#3', '#2', '#1']);
    const initialSortBtn = findElements(initialPanel, 'button').find((b) => b.props?.className === 'antigravity-swarm-sort-btn');
    assert.equal(initialSortBtn?.props?.['data-sort'], 'desc');
    initialSortBtn.props.onClick();

    const ascBoard = renderPanel();
    assert.deepEqual(getSeqOrder(ascBoard), ['#1', '#2', '#3', '#4', '#5', '#6']);
    assert.equal(store.get('dsh-antigravity:swarm-board-sort'), 'asc');
    const ascSortBtn = findElements(ascBoard, 'button').find((b) => b.props?.className === 'antigravity-swarm-sort-btn');
    assert.equal(ascSortBtn?.props?.['data-sort'], 'asc');
    ascSortBtn.props.onClick();

    const descBoard = renderPanel();
    assert.deepEqual(getSeqOrder(descBoard), ['#6', '#5', '#4', '#3', '#2', '#1']);
    assert.equal(store.get('dsh-antigravity:swarm-board-sort'), 'desc');

    const graphTabBtn = findElements(descBoard, 'button').find((b) => b.props?.role === 'tab' && b.children.includes('graph'));
    assert.ok(graphTabBtn);
    graphTabBtn.props.onClick();

    const inspectGraphTree = (tree, expectedMode) => {
      const stage = findElements(tree, 'div').find((d) => d.props?.className === 'antigravity-swarm-graph-stage');
      assert.equal(stage?.props?.['data-layout'], expectedMode);
      const svg = findElements(tree, 'svg').find((s) => s.props?.role === 'img');
      assert.ok(svg);
      const [, , vbW, vbH] = String(svg.props.viewBox).split(/\s+/).map(Number);
      assert.ok(Number.isFinite(vbW) && vbW > 0 && Number.isFinite(vbH) && vbH > 0);
      const rects = findElements(svg, 'rect').filter((r) => r.props?.width === 148 && r.props?.height === 50);
      assert.equal(rects.length, 11, `${expectedMode}: all 11 nodes should render`);
      for (const r of rects) {
        assert.ok(r.props.x >= 0 && r.props.x + 148 <= vbW, `${expectedMode}: node stays inside viewBox width`);
        assert.ok(r.props.y >= 0 && r.props.y + 50 <= vbH, `${expectedMode}: node stays inside viewBox height`);
      }
      for (let i = 0; i < rects.length; i += 1) {
        for (let j = i + 1; j < rects.length; j += 1) {
          const a = rects[i].props;
          const b = rects[j].props;
          const overlaps = Math.abs(a.x - b.x) < 148 && Math.abs(a.y - b.y) < 50;
          assert.equal(overlaps, false, `${expectedMode}: nodes must not overlap`);
        }
      }
      const paths = findElements(svg, 'path');
      assert.ok(paths.length > 0);
      for (const p of paths) {
        assert.ok(typeof p.props?.d === 'string' && p.props.d.length > 0 && !/NaN|undefined/.test(p.props.d));
      }
      const biFlows = findElements(svg, 'g')
        .filter((g) => g.props?.['data-comm-mode'] === 'bidirectional')
        .flatMap((g) => findElements(g, 'path').filter((p) => p.props?.className === 'antigravity-swarm-flow-dots'));
      assert.ok(biFlows.some((p) => p.props.stroke === '#8b5cf6'));
      assert.ok(biFlows.some((p) => p.props.stroke === '#10b981'));

      const rootG = findElements(svg, 'g')[0];
      const match = /^translate\(([^ ]+) ([^)]+)\) scale\(([^)]+)\)$/.exec(String(rootG?.props?.transform || ''));
      assert.ok(match, `${expectedMode}: valid camera transform`);
      return { svg, vbW, vbH, tx: Number(match[1]), ty: Number(match[2]), scale: Number(match[3]) };
    };

    // 1. Default radial (D) on large 10-worker graph enlarges camera above 1 so cards keep readable scale centered on @coordinator
    const radialTree = renderPanel();
    const radialInfo = inspectGraphTree(radialTree, 'radial');
    const radialFit = Math.min(360 / radialInfo.vbW, 480 / radialInfo.vbH);
    assert.ok(radialInfo.scale > 1, 'Radial smart focus camera must keep cards readable on 10-worker graphs');
    assert.ok(148 * radialInfo.scale * radialFit >= 110, 'Default radial card width must remain >= 110px in 360px sidebar');

    // 2. Click Fit All -> zooms cleanly to scale=1 translate(0 0), then Focus Coordinator restores scale > 1
    const fitBtn = findElements(radialTree, 'button').find((b) => b.props?.['aria-label'] === 'fitView');
    assert.ok(fitBtn);
    fitBtn.props.onClick();
    const fittedTree = renderPanel();
    const fittedInfo = inspectGraphTree(fittedTree, 'radial');
    assert.equal(fittedInfo.scale, 1);
    assert.equal(fittedInfo.tx, 0);
    assert.equal(fittedInfo.ty, 0);

    const focusBtn = findElements(fittedTree, 'button').find((b) => b.props?.['aria-label'] === 'resetView');
    assert.ok(focusBtn);
    focusBtn.props.onClick();
    const refocusedInfo = inspectGraphTree(renderPanel(), 'radial');
    assert.ok(refocusedInfo.scale > 1);

    // 3. Switch cleanly through Spine (A), Horizontal (B), Indented (C), and back to Radial (D)
    for (const nextMode of ['spine', 'horizontal', 'indented', 'radial']) {
      const currentTree = renderPanel();
      const layoutBtn = findElements(currentTree, 'button').find(
        (b) => b.props?.className === 'antigravity-swarm-layout-btn' && b.props?.['data-layout'] === nextMode,
      );
      assert.ok(layoutBtn, `Layout button for ${nextMode} must exist`);
      layoutBtn.props.onClick();
      const nextTree = renderPanel();
      const info = inspectGraphTree(nextTree, nextMode);
      assert.equal(store.get('dsh-antigravity:swarm-graph-layout'), nextMode);
      const fit = Math.min(360 / info.vbW, 480 / info.vbH);
      assert.ok(148 * info.scale * fit >= 110, `${nextMode}: readable default focus card width >= 110px`);
    }
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('21. swarm(action="board") and swarm(action="status") expose bounded board posts and host maxActiveSubagents cap', async () => {
  const storageDir = await mkdtemp(join(tmpdir(), 'ag-swarm-cap-store-'));
  const h = await createSwarmHarness({ storageDir, maxActiveSubagents: 4 });
  try {
    const { agent: coord } = await h.registerCoordinator('swarm-status-cap-sess');
    await h.runCommand(coord, '/swarm config max-workers 10');
    await h.runCommand(coord, '/swarm on Cap Audit');

    await h.callSwarmTool('swarm', { action: 'add', name: 'w1', brief: 'Task one' }, coord);
    await h.callSwarmTool('swarm_post', { message: '@coordinator First check' }, coord);
    await h.callSwarmTool('swarm_post', { message: '@coordinator Second check' }, coord);
    await h.callSwarmTool('swarm_post', { message: '@coordinator Third check' }, coord);

    const status = await h.callSwarmTool('swarm', { action: 'status' }, coord);
    assert.equal(status.configuredMaxWorkers, 10);
    assert.equal(status.hostMaxActiveSubagents, 4);
    assert.equal(status.effectiveMaxWorkers, 4);
    assert.equal(status.maxWorkers, 4);
    assert.match(status.summary, /maxWorkers=4 \(configured=10, hostMaxActiveSubagents=4\)/);

    const slashStatus = await h.runCommand(coord, '/swarm status');
    assert.equal(slashStatus.result.kind, 'success');
    assert.match(slashStatus.result.text, /max-workers=4 \(configured 10, host cap 4\)/);

    const boardLimited = await h.callSwarmTool('swarm', { action: 'board', limit: 2 }, coord);
    assert.equal(boardLimited.ok, true);
    assert.equal(boardLimited.action, 'board');
    assert.equal(boardLimited.shown, 2);
    assert.equal(boardLimited.posts.length, 2);
    assert.match(boardLimited.posts.at(-1).body, /Third check/);
    assert.match(boardLimited.summary, /showing 2 of/);
  } finally {
    await h.cleanup();
    await rm(storageDir, { recursive: true, force: true });
  }
});

test('22. unmerged ahead-commit guard protects unlanded worktree commits on kill and /swarm off until land or force', async () => {
  const repoDir = join(tempRoot, 'swarm-ahead-guard-repo');
  await rm(repoDir, { recursive: true, force: true });
  await execFileAsync('node', ['-e', `require('fs').mkdirSync(${JSON.stringify(repoDir)}, { recursive: true })`]);
  await execFileAsync('git', ['init'], { cwd: repoDir, windowsHide: true });
  await writeFile(join(repoDir, '.gitignore'), '.agents/\n', 'utf8');
  await writeFile(join(repoDir, 'base.txt'), 'v1\n', 'utf8');
  await execFileAsync('git', ['add', '.gitignore', 'base.txt'], { cwd: repoDir, windowsHide: true });
  await execFileAsync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'], {
    cwd: repoDir,
    windowsHide: true,
  });

  const h = await createSwarmHarness({ workingDir: repoDir });
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-ahead-sess');
    await h.runCommand(coord, '/swarm on');

    // (a) Worker commits inside clean worktree -> default kill rejects -> land succeeds with targetBranch -> kill succeeds
    await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'committed',
      workspace: 'worktree',
      brief: 'Commit change',
    }, coord);
    const memberA = h.readState(session).members.committed;
    h.liveAgents.get(memberA.sessionId).session.append('turn/end', { turn: 1 });
    await Promise.resolve();

    await writeFile(join(memberA.worktreePath, 'committed.txt'), 'ready\n', 'utf8');
    await execFileAsync('git', ['add', 'committed.txt'], { cwd: memberA.worktreePath, windowsHide: true });
    await execFileAsync('git', ['-c', 'user.name=Worker', '-c', 'user.email=w@example.com', 'commit', '-m', 'worker commit'], {
      cwd: memberA.worktreePath,
      windowsHide: true,
    });

    assert.equal(
      await worktreeMod.getWorktreeAheadCommits({
        repoRoot: repoDir,
        worktreePath: memberA.worktreePath,
        branch: memberA.worktreeBranch,
      }),
      1,
    );
    await assert.rejects(
      () => h.callSwarmTool('swarm', { action: 'kill', name: 'committed' }, coord),
      /unmerged commit\(s\) ahead of HEAD/,
    );
    assert.equal(h.readState(session).members.committed.state, 'waiting');

    const landed = await h.callSwarmTool('swarm', { action: 'land', name: 'committed' }, coord);
    assert.equal(landed.ok, true);
    assert.equal(landed.commits, 1);
    assert.ok(typeof landed.targetBranch === 'string' && landed.targetBranch.length > 0);
    assert.match(landed.summary, /into /);

    await h.callSwarmTool('swarm', { action: 'kill', name: 'committed' }, coord);
    assert.equal(h.readState(session).members.committed.state, 'killed');

    // (b) Unmerged worktree survives /swarm off and can still be explicitly discarded via force: true
    await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'unlanded',
      workspace: 'worktree',
      brief: 'Unlanded commit',
    }, coord);
    const memberB = h.readState(session).members.unlanded;
    h.liveAgents.get(memberB.sessionId).session.append('turn/end', { turn: 1 });
    await Promise.resolve();

    await writeFile(join(memberB.worktreePath, 'unlanded.txt'), 'keep branch\n', 'utf8');
    await execFileAsync('git', ['add', 'unlanded.txt'], { cwd: memberB.worktreePath, windowsHide: true });
    await execFileAsync('git', ['-c', 'user.name=Worker', '-c', 'user.email=w@example.com', 'commit', '-m', 'unlanded work'], {
      cwd: memberB.worktreePath,
      windowsHide: true,
    });

    const offRes = await h.runCommand(coord, '/swarm off');
    assert.match(offRes.result.text, /Preserved unmerged worktree/);
    await access(join(memberB.worktreePath, 'unlanded.txt'));

    const forced = await worktreeMod.removeWorkerWorktree({
      repoRoot: repoDir,
      worktreePath: memberB.worktreePath,
      branch: memberB.worktreeBranch,
      force: true,
    });
    assert.equal(forced.removed, true);
  } finally {
    await h.cleanup();
  }
});

test('23. swarm(action="add") rejects mismatched fork targets and surfaces forkFallback notice when unavailable', async () => {
  const h = await createSwarmHarness({ allowForkProvider: false });
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-fork-guard-sess');
    await h.runCommand(coord, '/swarm on');

    await assert.rejects(
      () => h.callSwarmTool('swarm', {
        action: 'add',
        name: 'child-a',
        brief: 'Task',
        fork: 'other-worker',
      }, coord),
      /only supports inheriting the caller's own context/,
    );

    const spawned = await h.callSwarmTool('swarm', {
      action: 'add',
      name: 'child-b',
      brief: 'Inherited fallback test',
      fork: 'coordinator',
    }, coord);
    assert.equal(spawned.forkFallback, true);
    assert.match(spawned.summary, /fork provider unavailable; spawned fresh/);

    const workerAgent = h.liveAgents.get(h.readState(session).members['child-b'].sessionId);
    await assert.rejects(
      () => h.callSwarmTool('swarm', {
        action: 'add',
        name: 'sub-helper',
        brief: 'Help',
        fork: 'coordinator',
      }, workerAgent),
      /cannot fork "@coordinator"'s context/,
    );
  } finally {
    await h.cleanup();
  }
});

test('24. concurrent swarm(action="add") reservations prevent exceeding effectiveCap in parallel spawns', async () => {
  const h = await createSwarmHarness({ maxActiveSubagents: 3, spawnDelayMs: 25 });
  try {
    const { session, agent: coord } = await h.registerCoordinator('swarm-race-sess');
    await h.runCommand(coord, '/swarm on');

    const [first, second] = await Promise.allSettled([
      h.callSwarmTool('swarm', { action: 'add', name: 'alpha', brief: 'Batch A', n: 2 }, coord),
      h.callSwarmTool('swarm', { action: 'add', name: 'beta', brief: 'Batch B', n: 2 }, coord),
    ]);

    const fulfilled = [first, second].filter((r) => r.status === 'fulfilled');
    const rejected = [first, second].filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.match(rejected[0].reason.message, /exceeds cap/);
    assert.equal(h.activations.length, 2, 'Over-cap concurrent batch must fail before calling startActivation');
    assert.equal(Object.keys(h.readState(session).members).length, 2);
  } finally {
    await h.cleanup();
  }
});

test('25. client.js SwarmDock truncates 35-char titles without squishing stats and Radial Scheme C folds silent killed nodes into dual rings', async () => {
  const clientSource = await readFile(join(packageDir, 'client.js'), 'utf8');
  const prevWindow = globalThis.window;
  let loadedEntry = null;
  const store = new Map();
  globalThis.window = {
    __ModuleLoader__: {
      load(entry) {
        loadedEntry = entry;
      },
    },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
  };

  try {
    new Function(clientSource)();
    const stateSlots = [];
    let stateCursor = 0;
    const refSlots = [];
    let refCursor = 0;
    const mockReact = {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? null,
        children: children.flat(),
      }),
      useState: (init) => {
        const idx = stateCursor++;
        if (!(idx in stateSlots)) {
          stateSlots[idx] = typeof init === 'function' ? init() : init;
        }
        const setter = (val) => {
          stateSlots[idx] = typeof val === 'function' ? val(stateSlots[idx]) : val;
        };
        return [stateSlots[idx], setter];
      },
      useEffect: () => {},
      useRef: (init) => {
        const idx = refCursor++;
        if (!(idx in refSlots)) refSlots[idx] = { current: init };
        return refSlots[idx];
      },
    };

    const plugin = loadedEntry.factory((id) => {
      if (id === 'react') return mockReact;
      throw new Error(`Unexpected require: ${id}`);
    });
    const registeredSlots = [];
    plugin.apply({
      locale: { register: () => () => {}, bind: () => (k) => k },
      uiConversation: { events: { register: () => () => {} } },
      slots: {
        register: (meta, component) => ({ meta, component }),
        inject(_name, factory) {
          const res = factory();
          if (res?.[Symbol.iterator]) for (const item of res) registeredSlots.push(item);
          else if (res) registeredSlots.push(res);
        },
      },
      effect: () => () => {},
      on: () => () => {},
      inject(deps, fn) {
        if (Array.isArray(deps) && deps.includes('sidebarRight') && deps.includes('sidebarRightTabs')) {
          fn({
            sidebarRight: { openTabIn: () => {}, isExpanded: () => false, toggleExpanded: () => {} },
            sidebarRightTabs: { register: () => () => {} },
            effect: (cb) => { cb(); return () => {}; },
          });
        }
      },
    });

    const expandTree = (node) => {
      if (node == null || typeof node !== 'object') return node;
      if (Array.isArray(node)) return node.map(expandTree);
      if (typeof node.type === 'function') {
        return expandTree(node.type({ ...(node.props ?? {}), children: node.children }));
      }
      const nextChildren = Array.isArray(node.children)
        ? node.children.map(expandTree)
        : expandTree(node.children);
      return { ...node, children: nextChildren };
    };
    const collectText = (node) => {
      if (node == null || typeof node === 'boolean') return '';
      if (typeof node === 'string' || typeof node === 'number') return String(node);
      if (Array.isArray(node)) return node.map(collectText).join(' ');
      return collectText(node.children ?? node.props?.children);
    };
    const findElements = (node, type, out = []) => {
      if (!node || typeof node !== 'object') return out;
      if (Array.isArray(node)) {
        for (const child of node) findElements(child, type, out);
        return out;
      }
      if (node.type === type) out.push(node);
      findElements(node.children ?? node.props?.children, type, out);
      return out;
    };

    // Part A: SwarmDock 35-char truncation + non-shrinking stats + full tooltip
    const swarmDock = registeredSlots.find((s) => s.meta?.name === 'conversation.input.dock' && s.meta?.id === 'antigravity-swarm');
    const sidebarBody = registeredSlots.find((s) => s.meta?.name === 'sidebar.right.pane.tab' && s.meta?.key === 'dsh-antigravity-preset/swarm');
    assert.ok(swarmDock && sidebarBody);

    const longTitle = 'Investigate memory subsystem and long Swarm dock title overflow behavior';
    const members = {};
    const posts = [];
    for (let i = 1; i <= 6; i += 1) {
      const name = `act-${i}`;
      members[name] = { name, sessionId: `s-${i}`, parent: 'coordinator', model: WORKER_ROUTE, workspace: 'inherit', state: i <= 2 ? 'working' : 'waiting' };
      posts.push({ id: `pa-${i}`, from: 'coordinator', to: [name], body: 'Active brief', kind: 'brief', ts: 1000 + i });
    }
    for (let i = 1; i <= 10; i += 1) {
      const name = `killed-linked-${i}`;
      members[name] = { name, sessionId: `sk-${i}`, parent: 'coordinator', model: WORKER_ROUTE, workspace: 'inherit', state: 'killed' };
      posts.push({ id: `pk-${i}`, from: name, to: ['coordinator'], body: 'Done', kind: 'post', ts: 2000 + i });
    }
    for (let i = 1; i <= 7; i += 1) {
      const name = `killed-silent-${i}`;
      members[name] = { name, sessionId: `ss-${i}`, parent: 'coordinator', model: WORKER_ROUTE, workspace: 'inherit', state: 'killed' };
    }

    const cluster24 = {
      enabled: true,
      title: longTitle,
      defaultWorktree: false,
      maxWorkers: 12,
      approvalPolicy: 'delegate-root',
      members,
      posts,
      totalPosts: posts.length,
      approvals: [],
    };

    const dockTree = expandTree(swarmDock.component({
      sessionId: 'dock-truncate-sess',
      useSession: () => false,
      useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? cluster24 : null),
      t: (k) => k,
    }));
    const badgeSpan = findElements(dockTree, 'span').find((s) => String(s.props?.className || '').includes('antigravity-swarm-dock-badge'));
    const statsSpan = findElements(dockTree, 'span').find((s) => String(s.props?.className || '').includes('antigravity-swarm-dock-stats'));
    assert.ok(badgeSpan && statsSpan);
    assert.match(String(badgeSpan.props?.title || ''), /Investigate memory subsystem and long Swarm dock title overflow behavior/);
    assert.equal(collectText(badgeSpan).trim(), `badge · ${longTitle.slice(0, 35)}...`);
    assert.equal(collectText(statsSpan).trim(), '2 working · 6 members · 16 posts');

    // Part B: 24-node Radial Scheme C (default folds 7 silent killed nodes, places 6 active on inner ring and 10 linked killed on outer ring)
    const renderSidebar = () => {
      stateCursor = 0;
      refCursor = 0;
      return expandTree(sidebarBody.component({
        sessionId: 'graph-scheme-c-sess',
        useProjection: (key) => (key === projectionsMod.SWARM_PROJECTION_KEY ? cluster24 : null),
        t: (k) => k,
      }));
    };

    const initial = renderSidebar();
    const graphTabBtn = findElements(initial, 'button').find((b) => b.props?.role === 'tab' && b.children.includes('graph'));
    assert.ok(graphTabBtn);
    graphTabBtn.props.onClick();

    const inspectRadial = (tree) => {
      const svg = findElements(tree, 'svg').find((s) => s.props?.role === 'img');
      assert.ok(svg);
      const [, , vbW, vbH] = String(svg.props.viewBox).split(/\s+/).map(Number);
      const rects = findElements(svg, 'rect').filter((r) => r.props?.width === 148 && r.props?.height === 50);
      for (const r of rects) {
        assert.ok(r.props.x >= 0 && r.props.x + 148 <= vbW, 'rect inside viewBox width');
        assert.ok(r.props.y >= 0 && r.props.y + 50 <= vbH, 'rect inside viewBox height');
      }
      for (let i = 0; i < rects.length; i += 1) {
        for (let j = i + 1; j < rects.length; j += 1) {
          const a = rects[i].props;
          const b = rects[j].props;
          assert.equal(Math.abs(a.x - b.x) < 148 && Math.abs(a.y - b.y) < 50, false, 'rects must not overlap');
        }
      }
      return { svg, vbW, vbH, area: vbW * vbH, rects };
    };

    const defaultTree = renderSidebar();
    const defMetrics = inspectRadial(defaultTree);
    assert.equal(defMetrics.rects.length, 17, 'Default filter hides 7 silent killed nodes (1 + 6 active + 10 linked killed)');
    const defaultSvgText = collectText(defMetrics.svg);
    assert.doesNotMatch(defaultSvgText, /@killed-silent-/);
    assert.match(defaultSvgText, /@killed-linked-1/);

    const coordRect = defMetrics.rects.find((r) => r.props?.stroke === '#8b5cf6');
    const activeRects = defMetrics.rects.filter((r) => r.props?.stroke === '#10b981' || r.props?.stroke === '#3b82f6');
    const killedRects = defMetrics.rects.filter((r) => r.props?.stroke === '#9ca3af');
    assert.ok(coordRect);
    assert.equal(activeRects.length, 6);
    assert.equal(killedRects.length, 10);
    const distFromCoord = (r) => Math.hypot((r.props.x + 74) - (coordRect.props.x + 74), (r.props.y + 25) - (coordRect.props.y + 25));
    const maxActiveDist = Math.max(...activeRects.map(distFromCoord));
    const minKilledDist = Math.min(...killedRects.map(distFromCoord));
    assert.ok(maxActiveDist < minKilledDist, `Active inner ring (${maxActiveDist.toFixed(1)}) must sit inside killed outer ring (${minKilledDist.toFixed(1)})`);

    const allFilterBtn = findElements(defaultTree, 'button').find((b) => b.props?.['data-filter'] === 'all');
    const activeFilterBtn = findElements(defaultTree, 'button').find((b) => b.props?.['data-filter'] === 'active');
    assert.ok(allFilterBtn && activeFilterBtn);

    allFilterBtn.props.onClick();
    const allMetrics = inspectRadial(renderSidebar());
    assert.equal(allMetrics.rects.length, 24, 'All filter restores all 24 nodes cleanly');
    assert.ok(allMetrics.area > defMetrics.area, 'Default folded view uses smaller canvas area than full 24-node graph');

    activeFilterBtn.props.onClick();
    const actMetrics = inspectRadial(renderSidebar());
    assert.equal(actMetrics.rects.length, 7, 'Active filter shows only coordinator + 6 active members');
    assert.ok(actMetrics.area < defMetrics.area, 'Active-only view compacts canvas further than default view');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});
