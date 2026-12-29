import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { loadRuntime, packageDir } from './test-support/runtime.mjs';

const host = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));

const { Context } = host('@deepseek-ai/cordis');
const { z: zod } = host('zod');
const { SessionId } = host('@deepseek-ai/dsh-session');
const { SessionStore, appendPluginRecord } = host('@deepseek-ai/dsh-session-store');
const { SessionProjectionRegistry } = host('@deepseek-ai/dsh-session-projection');
const persistenceJsonlMod = host('@deepseek-ai/dsh-session-persistence-jsonl');
const sessionDataPersistedMod = host('@deepseek-ai/dsh-session-data-persisted');
const storageMod = host('@deepseek-ai/dsh-storage');
const storageJsonMod = host('@deepseek-ai/dsh-storage-json');
const storageDomainMod = host('@deepseek-ai/dsh-storage-domain');
const { CommandRuntime } = host('@deepseek-ai/dsh-commands');
const { SystemPrompt, renderContextSnapshot, renderPrompt } = host('@deepseek-ai/dsh-system-prompt');
const { ToolsService, validateJsonSchemaValue } = host('@deepseek-ai/dsh-tools');
const { ToolStep } = host('@deepseek-ai/dsh-tools/pipeline');
const toolRegistryNativeMod = host('@deepseek-ai/dsh-tool-registry-native');
const { BasicCompactionEngine } = host('@deepseek-ai/dsh-compaction-basic');
const { createAssistantMessage, createSystemMessage, createUserMessage } = host('@deepseek-ai/dsh-llm');
const { createScope, scopeChainOf, scopeTarget } = host('@deepseek-ai/dsh-scope');
const { AgentPresetRegistry, leakedServices } = host('@deepseek-ai/dsh-agent-preset-registry');
const { AgentModel, modelSelectionProjectionDefinition } = host('@deepseek-ai/dsh-agent');
const { SessionQueryEngine } = host('@deepseek-ai/dsh-session-query');
const { Loader } = host('@deepseek-ai/cordis-plugin-loader');
const v4Format = host('@deepseek-ai/dsh-session-format-v3-to-v4');

const adaptersMod = await loadRuntime('adapters.js');
const compactionMod = await loadRuntime('compaction.js');
const projectionsMod = await loadRuntime('projections.js');
const routesMod = await loadRuntime('llm-routes.js');
const orchestratorMod = await loadRuntime('orchestrator.js');
const hostIndexMod = await loadRuntime('index.js');

const {
  TRANSCRIPT_RECALL_FOOTER,
  appendRecallFooter,
  createAntigravityCompactionEngineClass,
  extractSummaryBlocks,
  resolveSoftCompactThreshold,
} = compactionMod;

const { resolveHostModule } = adaptersMod;

const {
  ORCHESTRATOR_EVENTS,
  ORCHESTRATOR_PROJECTION_KEY,
  SWARM_EVENTS,
  SWARM_PROJECTION_KEY,
  createOrchestratorProjection,
  createSwarmProjection,
  executeAntigravityCommand,
  formatRoute,
} = projectionsMod;
const {
  STORAGE_DOMAIN_NAME,
  formatAvailableRoutes,
  listAvailableRoutes,
  parseRouteSpec,
  readCompactionDefaults,
  readOrchestratorDefaults,
  validateRoute,
  writeCompactionDefaults,
  writeOrchestratorDefaults,
} = routesMod;

const tempRoot = await mkdtemp(join(tmpdir(), 'ag-orch-test-'));
after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

const PLANNER_ROUTE = { provider: 'workbuddy', model: 'gemini-4-carbon', reasoningEffort: 'high' };
const EXECUTOR_ROUTE = { provider: 'workbuddy', model: 'deepseek-v4.1-flash', reasoningEffort: 'low' };
const ALT_ROUTE = { provider: 'deepseek-official', model: 'deepseek-pro' };

function createMockLlm(routes = [PLANNER_ROUTE, EXECUTOR_ROUTE, ALT_ROUTE]) {
  const providers = new Map();
  for (const r of routes) {
    if (!providers.has(r.provider)) providers.set(r.provider, new Set());
    providers.get(r.provider).add(r.model);
  }
  return {
    listProviders: () => [...providers.keys()].map((id) => ({ id, name: `${id} Provider` })),
    listModels: async (providerId) => {
      const models = providers.get(providerId);
      if (!models) throw new Error(`Unknown provider ${providerId}`);
      return [...models].map((id) => ({ id, name: id }));
    },
    resolveCallConfig: async (route) => {
      const models = providers.get(route.provider);
      if (!models || !models.has(route.model)) {
        throw new Error(`Unknown model route: ${route.provider}/${route.model}`);
      }
      if (route.reasoningEffort && !['low', 'medium', 'high'].includes(route.reasoningEffort)) {
        throw new Error(`Invalid reasoning effort: ${route.reasoningEffort}`);
      }
      return route;
    },
    resolveModelInfo: async (providerId, modelId) => {
      const models = providers.get(providerId);
      if (!models || !models.has(modelId)) {
        throw new Error(`Unknown model route: ${providerId}/${modelId}`);
      }
      if (modelId === 'deepseek-pro') return {};
      return {
        reasoning: {
          defaultEffort: modelId === 'gemini-4-carbon' ? 'high' : 'low',
          efforts: [
            { id: 'low', name: 'Low' },
            { id: 'medium', name: 'Medium' },
            { id: 'high', name: 'High' },
          ],
        },
      };
    },
  };
}

function createFakeAgent(session, initialRoute = PLANNER_ROUTE, { origin } = {}) {
  let current = { ...initialRoute };
  const selectedHistory = [];
  const steered = [];
  if (origin === 'subagent') {
    // Session.header is frozen; test subagents via shallow wrapper when needed.
  }
  const agent = {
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
    steer: (msg) => steered.push(msg),
    _selectedHistory: selectedHistory,
    _steered: steered,
  };
  return agent;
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

async function createOrchestratorHarness({ withHostIndex = false, withPresets = false, storageDir, persistenceDir } = {}) {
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

  if (withPresets) await mount(Loader, { baseUrl: app.baseUrl });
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
  const fetchRoutes = new Map();
  const turnBoundary = { openTurnStartSeq: null, lastTurn: 1 };
  app.provide('agents', {
    get: (id) => liveAgents.get(id),
    list: () => [...liveAgents.values()],
    turnBoundaryOf: () => turnBoundary,
  });
  app.provide('connection', {
    fetch: {
      register: (route) => {
        fetchRoutes.set(route.path, route);
        return () => fetchRoutes.delete(route.path);
      },
    },
  });
  app.provide('llm', createMockLlm());

  let modelHandle;
  if (withPresets) {
    app.provide('subagents', { rootOf: agent => agent });
    await mount(SessionQueryEngine);
    await mount(AgentPresetRegistry, { default: 'standard' });
    modelHandle = await app.sessionProjections.register(modelSelectionProjectionDefinition);
    const resolve = createRequire(join(packageDir, 'package.json')).resolve;
    const plugins = ['orchestrator', 'swarm'].map(id => ({
      id, name: pathToFileURL(resolve(`dsh-antigravity-preset/${id}`)).href,
    }));
    for (const preset of [{ id: 'standard', plugins: [] }, { id: 'antigravity', plugins }]) {
      sessionDisposers.push(await app.agentPresets.register(preset));
    }
  }
  if (withHostIndex || withPresets) await mount(hostIndexMod);
  const orchestratorFiber = withPresets ? undefined : await mount(orchestratorMod);
  const projectionHandle = await app.sessionProjections.register(createOrchestratorProjection(zod));
  const readState = (session) => projectionHandle.stateOf(session);

  const registerAgent = async (id, initialRoute = PLANNER_ROUTE, sessionOpts = {}) => {
    const { session, closeHandle } = await createTestSession(app, id, sessionOpts, sessionDisposers);
    const agent = createFakeAgent(session, initialRoute);
    liveAgents.set(session.id, agent);
    if (withPresets) {
      agent.model = new AgentModel(modelHandle.readerFor(session), session, initialRoute);
      const scope = createScope(app, agent);
      agent.ctx = scope.ctx;
      sessionDisposers.unshift(() => scope.dispose());
      await app.agentPresets.mount(scope.ctx, session.header.agentPreset);
    }
    return { session, agent, closeHandle };
  };

  const runCommand = async (agent, line) => {
    return executeAntigravityCommand(agent, line, new AbortController().signal, scopeChainOf);
  };

  const getTool = (name) => {
    const entry = app.tools.get(name, {});
    return entry;
  };

  const resolveToolAdmission = async (agent) => {
    const toolStep = ToolStep.capture(app.tools, agent);
    const names = new Set(toolStep.declarations.map((t) => t.name));
    return {
      view: () => ({ has: (name) => names.has(name) }),
      assembleExtra: { toolStep },
      dispose: () => {},
    };
  };

  const callOrchestratorTool = async (name, args, agent) => {
    const tool = app.tools.get(name, agent);
    assert.ok(tool, `tool ${name} should exist`);
    const value = await tool.execute(args, {
      callId: `call-${Math.random().toString(36).slice(2)}`,
      rootCallId: 'root-call',
      agent,
      signal: new AbortController().signal,
    });
    assert.deepEqual(validateJsonSchemaValue(tool.output.schema, value, ''), []);
    return value;
  };

  const dispatchPreExecute = async (exec) => {
    return app.waterfall(
      scopeTarget(app.tools, exec.agent),
      'tools/pre-execute',
      exec,
      () => Promise.resolve({ kind: 'allow' }),
    );
  };

  const dispatchPostExecute = async (exec, result) => {
    return app.waterfall(
      scopeTarget(app.tools, exec.agent),
      'tools/post-execute',
      exec,
      result,
      () => Promise.resolve({ kind: 'accept' }),
    );
  };

  const dispatchPreStep = async (agent, messages = [], modelSelection = agent.model.current()) => {
    return app.waterfall(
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
  };

  const dispatchTurnStopping = async (agent, turn = 1) => {
    return app.serial(scopeTarget(agent, agent), 'agent/turn-stopping', {
      agent,
      turn,
      signal: new AbortController().signal,
    });
  };

  const renderPromptSections = async (agent) => {
    const toolSet = await resolveToolAdmission(agent);
    try {
      const assembly = await app.systemPrompt.assemble({
        agent,
        session: agent.session,
        scope: agent,
        modelSelection: agent.model.current(),
        ...toolSet.assembleExtra,
      });
      return {
        sections: assembly.sections ?? [],
        rendered: renderPrompt(assembly),
        context: renderContextSnapshot(assembly),
      };
    } finally {
      toolSet.dispose();
    }
  };

  const cleanup = async () => {
    await modelHandle?.dispose();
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
    orchestratorFiber,
    liveAgents,
    fetchRoutes,
    turnBoundary,
    readState,
    createSession: (id, opts) => createTestSession(app, id, opts, sessionDisposers),
    registerAgent,
    runCommand,
    getTool,
    resolveToolAdmission,
    callOrchestratorTool,
    dispatchPreExecute,
    dispatchPostExecute,
    dispatchPreStep,
    dispatchTurnStopping,
    renderPromptSections,
    cleanup,
  };
}

test('1. projection fold, wire view, shared Host+Preset registration, and real JSONL persistence cold reload', async () => {
  const persistenceDir = join(tempRoot, 'persist-roundtrip');
  const h = await createOrchestratorHarness({ withHostIndex: true, persistenceDir });
  try {
    const { session, agent, closeHandle } = await h.registerAgent('persist-sess');

    const res = await h.runCommand(
      agent,
      '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low',
    );
    assert.equal(res.result.kind, 'success');

    await h.callOrchestratorTool(
      'orchestrator_handoff_to_executor',
      { plan: '1. Edit a.js\n2. Run tests', replan_triggers: ['Missing file'] },
      agent,
    );
    appendPluginRecord(session, ORCHESTRATOR_EVENTS.mutated, {});
    appendPluginRecord(session, ORCHESTRATOR_EVENTS.friction, { reason: '2 consecutive failures' });

    await h.app.sessions.flush(session);
    await closeHandle();

    // Cold read back from JSONL persistence without errors
    const reopen = await h.app.sessionPersistence.open(session.id, 'read');
    const cold = await reopen.read(0);
    await reopen.close();
    assert.ok(cold.events.some((e) => e.type === ORCHESTRATOR_EVENTS.config && e.ignorable === true));
    assert.ok(cold.events.some((e) => e.type === ORCHESTRATOR_EVENTS.handoff && e.ignorable === true));
    assert.ok(cold.events.some((e) => e.type === ORCHESTRATOR_EVENTS.friction && e.ignorable === true));

    // Replay into a fresh Session + fresh projection instance
    const def = createOrchestratorProjection(zod);
    assert.equal(def.key, `antigravityOrchestratorV${def.stateVersion}`);
    let folded = def.init();
    for (const ev of cold.events) folded = def.apply(folded, ev);
    assert.equal(folded.enabled, true);
    assert.equal(folded.phase, 'planning');
    assert.equal(folded.handoffCount, 2);
    assert.equal(folded.mutatedThisTurn, true);
    assert.equal(folded.lastTransition.kind, 'friction');
    assert.deepEqual(folded.planner, PLANNER_ROUTE);
    assert.deepEqual(folded.executor, EXECUTOR_ROUTE);
    assert.doesNotThrow(() => def.stateSchema.parse(folded));
    const view = def.wire.view(folded);
    assert.doesNotThrow(() => def.wire.viewSchema.parse(view));
    assert.equal(def.wire.summary, false);
  } finally {
    await h.cleanup();
  }
});

test('preset selection closes transient state but an initial Antigravity record does not', () => {
  const pick = agentPreset => ({ type: 'agent-preset/selected', data: { agentPreset } });
  const definitions = [
    [createOrchestratorProjection(zod), ORCHESTRATOR_EVENTS, 'antigravityOrchestratorV6', 6],
    [createSwarmProjection(zod), SWARM_EVENTS, 'antigravitySwarmV3', 3],
  ];
  for (const [def, events, key, version] of definitions) {
    assert.equal(def.key, key);
    assert.equal(def.stateVersion, version);
    const on = { type: events.config, data: { enabled: true, planner: PLANNER_ROUTE, executor: EXECUTOR_ROUTE } };
    const standard = def.init({ agentPreset: 'standard' });
    assert.equal(def.apply(standard, on), standard);
    const active = def.apply(def.init(), on);
    assert.equal(def.apply(active, pick('antigravity')), active);
    assert.equal(active.enabled, true);
    const off = def.apply(active, pick('another-preset'));
    assert.equal(off.enabled, false);
    assert.equal(off.presetActive, false);
    for (const type of Object.values(events)) {
      assert.equal(def.apply(off, { type, data: { enabled: true } }), off);
    }
    const back = def.apply(def.stateSchema.parse(off), pick('antigravity'));
    assert.equal(back.enabled, false);
    assert.equal(back.presetActive, true);
    assert.notEqual(back.presetEpoch, active.presetEpoch);
    const view = def.wire.viewSchema.parse(def.wire.view(back));
    assert.equal('presetActive' in view || 'presetEpoch' in view, false);
    assert.equal(def.apply(back, on).enabled, true);
  }
});

test('cold read ignores enabled legacy checkpoints and replays preset changes under both new keys', async () => {
  const h = await createOrchestratorHarness({ withHostIndex: true, persistenceDir: join(tempRoot, 'preset-replay') });
  const rows = {};
  const legacy = [
    ['antigravityOrchestratorV5', 5, ORCHESTRATOR_PROJECTION_KEY, ORCHESTRATOR_EVENTS.config],
    ['antigravitySwarm', 2, SWARM_PROJECTION_KEY, SWARM_EVENTS.config],
  ];
  const handles = [];
  try {
    const { session, closeHandle } = await h.registerAgent('legacy-checkpoint', PLANNER_ROUTE, { meta: { agentPreset: 'antigravity' } });
    for (const [, , , type] of legacy) appendPluginRecord(session, type, { enabled: true });
    session.append('agent-preset/selected', { agentPreset: 'standard' });
    const events = await session.readEvents(0, session.seq);
    await h.app.sessions.flush(session);
    await closeHandle();
    // The legacy readers can only report true if DSH actually used the supplied rows.
    const schema = zod.object({ enabled: zod.boolean() });
    for (const [key, stateVersion] of legacy) {
      rows[key] = { ver: stateVersion, seq: events.at(-1).seq, val: { enabled: true } };
      handles.push(await h.app.sessionProjections.register({
        key, stateVersion, stateSchema: schema, init: () => ({ enabled: false }), apply: state => state,
        wire: { viewSchema: schema, view: state => state, summary: false },
      }));
    }
    h.app.provide('sessionProjectionCache', { checkpointRowsForHeader: () => rows, checkpointRowsFor: () => rows });
    const cold = await h.app.sessionData.open(session.id, { mode: 'read' });
    try {
      const { values } = h.app.sessionProjections.getProjections(cold);
      for (const [oldKey, , key] of legacy) {
        assert.equal(values[oldKey].enabled, true);
        assert.equal(values[key].enabled, false);
      }
      assert.equal(values[ORCHESTRATOR_PROJECTION_KEY].phase, 'off');
    } finally {
      await cold.close();
    }
  } finally {
    for (const handle of handles) await handle.dispose();
    await h.cleanup();
  }
});

test('real preset switch isolates blank sessions, removes command routes and stays off after the first turn', async () => {
  const h = await createOrchestratorHarness({ withPresets: true });
  const create = (id, agentPreset) => h.registerAgent(id, PLANNER_ROUTE, { meta: { agentPreset } });
  const request = async (sessionId, line) => {
    const route = h.fetchRoutes.get(`/api/dsh-antigravity/${line ? 'command' : 'commands'}`);
    const response = await route.fetch({ json: async () => ({ sessionId, line }), signal: new AbortController().signal });
    return response.json();
  };
  const snapshot = session => h.app.sessionProjections.getProjections(session).values;
  const check = async (session, preset, enabled) => {
    const values = snapshot(session);
    assert.equal(values.agentPreset, preset);
    for (const key of [ORCHESTRATOR_PROJECTION_KEY, SWARM_PROJECTION_KEY]) assert.equal(values[key].enabled, enabled);
    assert.equal(values[ORCHESTRATOR_PROJECTION_KEY].phase, enabled ? 'planning' : 'off');
    const list = await request(session.id);
    assert.deepEqual(list.value.commands.map(item => item.name), preset === 'antigravity' ? ['orchestrator', 'swarm'] : []);
  };
  try {
    const { session, agent } = await create('switch-primary', 'antigravity');
    const other = await create('switch-neighbor', 'antigravity');
    const fresh = await create('switch-fresh', 'standard');
    const enable = async () => {
      for (const name of ['orchestrator', 'swarm']) {
        const result = await request(session.id, `/${name} on`);
        assert.equal(result.value.result.kind, 'success');
      }
      await check(session, 'antigravity', true);
    };
    await enable();
    appendPluginRecord(session, ORCHESTRATOR_EVENTS.handoff, { to: 'executing', plan: 'old plan', replanTriggers: ['old trigger'], fastTrack: true });
    appendPluginRecord(session, ORCHESTRATOR_EVENTS.mutated, {});
    assert.equal(h.app.sessionQuery.getListMetadata(session).blank, true);
    assert.equal(snapshot(session).agentPresetSelectable, true);
    await h.app.agentPresets.select(agent, 'standard');
    await check(session, 'standard', false);
    await check(other.session, 'antigravity', false);
    await check(fresh.session, 'standard', false);
    const state = h.readState(session);
    assert.equal(state.expectedRoute, null);
    assert.equal(state.activePlan, null);
    assert.deepEqual(state.activeReplanTriggers, []);
    assert.equal(state.fastTrackThisTurn || state.mutatedThisTurn || state.reviewedThisTurn || state.planCompacted, false);
    assert.deepEqual(state.planner, PLANNER_ROUTE);
    assert.equal((await request(session.id, '/orchestrator off')).error.code, 'antigravity/unknown-command');
    await h.app.agentPresets.select(agent, 'antigravity');
    await check(session, 'antigravity', false);
    await enable();
    await h.app.agentPresets.select(agent, 'standard');
    session.append('turn/start', { turn: 1 });
    session.append('turn/end', { turn: 1 });
    assert.equal(h.app.sessionQuery.getListMetadata(session).blank, false);
    assert.equal(snapshot(session).agentPresetSelectable, false);
    await assert.rejects(h.app.agentPresets.select(agent, 'antigravity'), { code: 'agent-preset/locked' });
    await check(session, 'standard', false);
  } finally {
    await h.cleanup();
  }
});

test('delayed model validation cannot write events, defaults or model selections across a preset change', { timeout: 10000 }, async () => {
  const h = await createOrchestratorHarness({ withPresets: true, storageDir: join(tempRoot, 'switch-defaults') });
  const resolve = h.app.llm.resolveCallConfig;
  try {
    for (const [id, command, returnToPreset] of [
      ['leave', 'on', false], ['round-trip', 'on', true], ['set', 'set planner', true], ['phase', 'phase executing', true],
    ]) {
      const { session, agent } = await h.registerAgent(id, PLANNER_ROUTE, { meta: { agentPreset: 'antigravity' } });
      if (command !== 'on') assert.equal((await h.runCommand(agent, '/orchestrator on')).result.kind, 'success');
      const entered = Promise.withResolvers();
      const resume = Promise.withResolvers();
      h.app.llm.resolveCallConfig = async route => {
        entered.resolve();
        await resume.promise;
        return resolve(route);
      };
      const suffix = command.startsWith('phase') ? '' : ` ${formatRoute(EXECUTOR_ROUTE)}`;
      const pending = h.runCommand(agent, `/orchestrator ${command}${suffix}`);
      try {
        await entered.promise;
        await h.app.agentPresets.select(agent, 'standard');
        if (returnToPreset) await h.app.agentPresets.select(agent, 'antigravity');
        const seq = session.seq;
        resume.resolve();
        assert.equal((await pending).result.kind, 'error');
        assert.equal(session.seq, seq, id);
        assert.equal(h.readState(session).enabled, false);
        assert.deepEqual(agent.model.current(), PLANNER_ROUTE);
        assert.deepEqual(readOrchestratorDefaults(h.app.storageDomain.get(STORAGE_DOMAIN_NAME)), {});
      } finally {
        h.app.llm.resolveCallConfig = resolve;
        resume.resolve();
        await pending;
      }
    }
  } finally {
    await h.cleanup();
  }
});

test('a pending command cannot outlive its agent or preset registration', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { agent, session } = await h.registerAgent('pending-ownership');
    const seq = session.seq;
    const stale = h.runCommand(agent, '/orchestrator on');
    h.liveAgents.set(session.id, createFakeAgent(session));
    assert.equal((await stale).result.kind, 'error');
    h.liveAgents.set(session.id, agent);
    const pending = h.runCommand(agent, '/orchestrator on');
    await h.orchestratorFiber.dispose();
    assert.equal((await pending).result.kind, 'error');
    assert.equal(session.seq, seq);
    assert.deepEqual(agent._selectedHistory, []);
  } finally {
    await h.cleanup();
  }
});

test('2. route parser, validation, and model catalog discovery', async () => {
  assert.deepEqual(parseRouteSpec('workbuddy/gemini-4-carbon@high'), {
    provider: 'workbuddy',
    model: 'gemini-4-carbon',
    reasoningEffort: 'high',
  });
  assert.deepEqual(parseRouteSpec('openrouter/openai/gpt-5@medium'), {
    provider: 'openrouter',
    model: 'openai/gpt-5',
    reasoningEffort: 'medium',
  });
  assert.deepEqual(parseRouteSpec('deepseek-v4.1-flash@low', 'workbuddy'), {
    provider: 'workbuddy',
    model: 'deepseek-v4.1-flash',
    reasoningEffort: 'low',
  });
  assert.throws(() => parseRouteSpec(''), /empty/);
  assert.throws(() => parseRouteSpec('workbuddy/model@'), /effort/);
  assert.throws(() => parseRouteSpec('bare-model'), /missing provider/);

  const llm = createMockLlm();
  assert.deepEqual(await validateRoute(llm, PLANNER_ROUTE), PLANNER_ROUTE);
  await assert.rejects(() => validateRoute(llm, { provider: 'workbuddy', model: 'nope' }), /Unknown model/);
  await assert.rejects(() => validateRoute(llm, { provider: 'workbuddy', model: 'gemini-4-carbon', reasoningEffort: 'ultra' }), /Invalid reasoning/);

  const catalog = await listAvailableRoutes(llm);
  assert.equal(catalog.length, 2);
  const formatted = formatAvailableRoutes([
    { provider: 'empty-first', providerName: 'Empty Provider', models: [] },
    ...catalog,
  ]);
  assert.match(formatted, /workbuddy\/gemini-4-carbon/);
  assert.match(formatted, /deepseek-official\/deepseek-pro/);
  assert.doesNotMatch(formatted, /\*\*|`/);
  const wbIdx = formatted.indexOf('workbuddy (');
  const emptyIdx = formatted.indexOf('Providers with no listable models: empty-first');
  assert.ok(wbIdx >= 0 && emptyIdx > wbIdx);
  assert.equal(formatRoute(PLANNER_ROUTE), 'workbuddy/gemini-4-carbon@high');
  assert.equal(formatRoute(null), '(unset)');
});

test('3. zero overhead when orchestrator is OFF', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { agent } = await h.registerAgent('idle-sess');

    const toolSet = await h.resolveToolAdmission(agent);
    try {
      assert.equal(toolSet.view(agent).has('orchestrator_handoff_to_executor'), false);
      assert.equal(toolSet.view(agent).has('orchestrator_request_replan'), false);
    } finally {
      toolSet.dispose();
    }

    const { sections, rendered } = await h.renderPromptSections(agent);
    const section = sections.find((s) => s.name === 'antigravity:orchestrator');
    assert.equal(section?.text ?? '', '');
    assert.doesNotMatch(rendered, /<orchestrator_mode/);
    assert.equal(rendered, 'You are an AI agent powered by DeepSeek Harness.');

    const gate = await h.dispatchPreExecute({ name: 'write_file', arguments: { Path: 'a.txt' }, agent });
    assert.equal(gate.kind, 'allow');
  } finally {
    await h.cleanup();
  }
});

test('4. /orchestrator commands and persistent defaults via storageDomain', async () => {
  const storageDir = join(tempRoot, 'storage-domain');
  const h1 = await createOrchestratorHarness({ withHostIndex: true, storageDir });
  try {
    const { session, agent } = await h1.registerAgent('cmd-sess');

    assert.equal(
      h1.app.commands.list(agent).some((c) => c.name === 'orchestrator'),
      false,
      '/orchestrator should not populate DSH generic commands list',
    );
    const listRoute = h1.fetchRoutes.get('/api/dsh-antigravity/commands');
    const execRoute = h1.fetchRoutes.get('/api/dsh-antigravity/command');
    assert.ok(listRoute && execRoute, 'index.js should register /api/dsh-antigravity/* host routes');
    const listHttp = await (await listRoute.fetch({
      json: async () => ({ sessionId: session.id }),
      signal: new AbortController().signal,
    })).json();
    assert.equal(listHttp.ok, true);
    assert.deepEqual(listHttp.value.commands.map((c) => c.name), ['orchestrator']);
    const execHttp = await (await execRoute.fetch({
      json: async () => ({ sessionId: session.id, line: '/orchestrator status' }),
      signal: new AbortController().signal,
    })).json();
    assert.equal(execHttp.ok, true);
    assert.equal(execHttp.value.name, 'orchestrator');
    assert.equal(execHttp.value.result.kind, 'success');
    assert.match(execHttp.value.result.text, /Orchestrator: OFF/);

    // Zero-config `/orchestrator on` defaults both Planner & Executor to current model without persisting defaults yet
    const firstOn = await h1.runCommand(agent, '/orchestrator on');
    assert.equal(firstOn.result.kind, 'success');
    assert.match(firstOn.result.text, /Planner: workbuddy\/gemini-4-carbon@high/);
    assert.match(firstOn.result.text, /Executor: workbuddy\/gemini-4-carbon@high/);
    assert.match(firstOn.result.text, /Click either route in the bar above/);
    assert.equal(h1.readState(session).enabled, true);
    assert.deepEqual(readOrchestratorDefaults(h1.app.storageDomain.get(STORAGE_DOMAIN_NAME)), {});

    // When agent has no active model and no saved defaults, `/orchestrator on` still explains available routes
    const { agent: blankAgent } = await h1.registerAgent('cmd-blank-sess');
    blankAgent.model.current = () => undefined;
    const missing = await h1.runCommand(blankAgent, '/orchestrator on');
    assert.equal(missing.result.kind, 'error');
    assert.match(missing.result.text, /Available routes/);

    // Models command lists catalog cleanly with Current model and Example
    const modelsRes = await h1.runCommand(agent, '/orchestrator models');
    assert.equal(modelsRes.result.kind, 'success');
    assert.match(modelsRes.result.text, /^Current model: workbuddy\/gemini-4-carbon@high/);
    assert.match(modelsRes.result.text, /workbuddy\/deepseek-v4\.1-flash/);
    assert.match(modelsRes.result.text, /Example: \/orchestrator on workbuddy\/gemini-4-carbon/);

    // Single positional route keeps current model as planner and saves both defaults
    const onRes = await h1.runCommand(agent, '/orchestrator on workbuddy/deepseek-v4.1-flash@low');
    assert.equal(onRes.result.kind, 'success');
    assert.match(onRes.result.text, /Planner: workbuddy\/gemini-4-carbon@high/);
    assert.match(onRes.result.text, /Executor: workbuddy\/deepseek-v4\.1-flash@low/);

    // Identical route warning
    const sameRes = await h1.runCommand(agent, '/orchestrator on deepseek-official/deepseek-pro deepseek-official/deepseek-pro');
    assert.equal(sameRes.result.kind, 'success');
    assert.match(sameRes.result.text, /exact same route/);

    // Set & config commands persist and update active state
    assert.equal((await h1.runCommand(agent, '/orchestrator set planner workbuddy/gemini-4-carbon@high')).result.kind, 'success');
    assert.equal((await h1.runCommand(agent, '/orchestrator set executor workbuddy/deepseek-v4.1-flash@low')).result.kind, 'success');
    assert.equal((await h1.runCommand(agent, '/orchestrator config auto-review off')).result.kind, 'success');
    assert.equal((await h1.runCommand(agent, '/orchestrator config friction 3')).result.kind, 'success');
    assert.equal((await h1.runCommand(agent, '/orchestrator config compact 10k')).result.kind, 'error');
    const compactSetRes = await h1.runCommand(agent, '/orchestrator config compact 250k');
    assert.equal(compactSetRes.result.kind, 'success');
    assert.match(compactSetRes.result.text, /250k \(250000 tokens\)/);

    const phaseRes = await h1.runCommand(agent, '/orchestrator phase executing');
    assert.equal(phaseRes.result.kind, 'success');
    assert.deepEqual(agent.model.current(), EXECUTOR_ROUTE);

    const statusRes = await h1.runCommand(agent, '/orchestrator status');
    assert.match(statusRes.result.text, /ON \(phase: executing\)/);
    assert.match(statusRes.result.text, /Auto-review after edits: off/);
    assert.match(statusRes.result.text, /Friction threshold: 3/);
    assert.match(statusRes.result.text, /Auto-compact: 250k/);

    assert.equal((await h1.runCommand(agent, '/orchestrator off')).result.kind, 'success');
    const domain = h1.app.storageDomain.get(STORAGE_DOMAIN_NAME);
    assert.ok(domain);
    const saved = readOrchestratorDefaults(domain);
    assert.deepEqual(saved.planner, PLANNER_ROUTE);
    assert.deepEqual(saved.executor, EXECUTOR_ROUTE);
    assert.equal(saved.autoReview, false);
    assert.equal(saved.frictionThreshold, 3);
    assert.equal(saved.compactThresholdTokens, 250000);
  } finally {
    await h1.cleanup();
  }

  // Reopen in a brand-new Context and confirm defaults auto-load on `/orchestrator on`
  const h2 = await createOrchestratorHarness({ withHostIndex: true, storageDir });
  try {
    const { agent: agent2 } = await h2.registerAgent('cmd-sess-2');
    const resumedOn = await h2.runCommand(agent2, '/orchestrator on');
    assert.equal(resumedOn.result.kind, 'success');
    assert.match(resumedOn.result.text, /Planner: workbuddy\/gemini-4-carbon@high/);
    assert.match(resumedOn.result.text, /Executor: workbuddy\/deepseek-v4\.1-flash@low/);
    assert.match(resumedOn.result.text, /Auto-compact: 250k/);
    const compactOff = await h2.runCommand(agent2, '/orchestrator config compact off');
    assert.equal(compactOff.result.kind, 'success');
    const defaultsAfterOff = readOrchestratorDefaults(h2.app.storageDomain.get(STORAGE_DOMAIN_NAME));
    assert.equal(defaultsAfterOff.compactThresholdTokens, null);
    assert.equal(defaultsAfterOff.compactThresholdRatio, null);
    assert.match((await h2.runCommand(agent2, '/orchestrator status')).result.text, /Auto-compact: off/);

    // Percentage syntax: reject out-of-range ratios and persist/reload valid ratio
    assert.equal((await h2.runCommand(agent2, '/orchestrator config compact 5%')).result.kind, 'error');
    assert.equal((await h2.runCommand(agent2, '/orchestrator config compact 99%')).result.kind, 'error');
    const compactPct = await h2.runCommand(agent2, '/orchestrator config compact 50%');
    assert.equal(compactPct.result.kind, 'success');
    assert.match(compactPct.result.text, /50% of active model context window/);
    const defaultsAfterPct = readOrchestratorDefaults(h2.app.storageDomain.get(STORAGE_DOMAIN_NAME));
    assert.equal(defaultsAfterPct.compactThresholdTokens, null);
    assert.equal(defaultsAfterPct.compactThresholdRatio, 0.5);
    assert.match((await h2.runCommand(agent2, '/orchestrator status')).result.text, /Auto-compact: 50%/);
  } finally {
    await h2.cleanup();
  }

  // Reopen in a 3rd Context to confirm percentage compact ratio persists across sessions
  const h3 = await createOrchestratorHarness({ withHostIndex: true, storageDir });
  try {
    const { session: sess3, agent: agent3 } = await h3.registerAgent('cmd-sess-3');
    const onPct = await h3.runCommand(agent3, '/orchestrator on');
    assert.equal(onPct.result.kind, 'success');
    assert.match(onPct.result.text, /Auto-compact: 50%/);
    const state3 = h3.readState(sess3);
    assert.equal(state3.compactThresholdTokens, null);
    assert.equal(state3.compactThresholdRatio, 0.5);

    // Dual-constraint syntax: 60%+375k stores both ratio and tokens
    const dualRes = await h3.runCommand(agent3, '/orchestrator config compact 60%+375k');
    assert.equal(dualRes.result.kind, 'success');
    assert.match(dualRes.result.text, /min\(60%, 375k\)/);
    const dualSaved = readCompactionDefaults(h3.app.storageDomain.get(STORAGE_DOMAIN_NAME));
    assert.deepEqual(dualSaved, { compactThresholdTokens: 375000, compactThresholdRatio: 0.6 });
    assert.match((await h3.runCommand(agent3, '/orchestrator status')).result.text, /Auto-compact: min\(60%, 375k\)/);
  } finally {
    await h3.cleanup();
  }
});

test('5 & 6. read-only hard guard in planning/reviewing and handoff to executor', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { session, agent } = await h.registerAgent('ro-sess');
    await h.runCommand(agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');

    // Tools now admitted
    const toolSet = await h.resolveToolAdmission(agent);
    try {
      assert.ok(toolSet.view(agent).has('orchestrator_handoff_to_executor'));
      assert.ok(toolSet.view(agent).has('orchestrator_request_replan'));
    } finally {
      toolSet.dispose();
    }

    // Prompt section stays static while runtime context carries phase state and live active_model
    const { rendered: planningPrompt, context: planningContext } = await h.renderPromptSections(agent);
    assert.match(planningPrompt, /<orchestrator_mode>/);
    assert.doesNotMatch(planningPrompt, /phase="/);
    assert.match(planningContext, /<orchestrator_state phase="planning" active_model="workbuddy\/gemini-4-carbon@high"/);

    // Read-only guard blocks write/edit during planning, allows read/run_command
    assert.equal((await h.dispatchPreExecute({ name: 'write_file', arguments: { Path: 'a.js' }, agent })).kind, 'deny');
    assert.equal((await h.dispatchPreExecute({ name: 'edit_file', arguments: { Path: 'a.js' }, agent })).kind, 'deny');
    assert.equal((await h.dispatchPreExecute({ name: 'read_file', arguments: { Path: 'a.js' }, agent })).kind, 'allow');
    for (const args of [{ command: 'git status' }, { Command: 'git status' }, { CommandLine: 'git status' }]) {
      assert.equal((await h.dispatchPreExecute({ name: 'run_command', arguments: args, agent })).kind, 'allow');
    }

    // Handoff transitions to executing and selects executor model without drifting system prompt
    const handoff = await h.callOrchestratorTool(
      'orchestrator_handoff_to_executor',
      { plan: 'Update target.js', fast_track: true },
      agent,
    );
    assert.equal(handoff.phase, 'executing');
    assert.deepEqual(agent.model.current(), EXECUTOR_ROUTE);
    assert.equal((await h.dispatchPreExecute({ name: 'edit_file', arguments: { Path: 'a.js' }, agent })).kind, 'allow');
    const { rendered: executingPrompt, context: executingContext } = await h.renderPromptSections(agent);
    assert.equal(executingPrompt, planningPrompt, 'System prompt prefix must stay byte-identical on planning -> executing');
    assert.match(executingContext, /<orchestrator_state phase="executing" active_model="workbuddy\/deepseek-v4\.1-flash@low"/);

    // Also verify reviewing phase blocks mutations and keeps system prompt byte-identical
    appendPluginRecord(session, ORCHESTRATOR_EVENTS.phase, { phase: 'reviewing', reason: 'test review' });
    assert.equal((await h.dispatchPreExecute({ name: 'write_file', arguments: { Path: 'a.js' }, agent })).kind, 'deny');
    const { rendered: reviewingPrompt, context: reviewingContext } = await h.renderPromptSections(agent);
    assert.equal(reviewingPrompt, planningPrompt, 'System prompt prefix must stay byte-identical on reviewing');
    assert.match(reviewingContext, /<orchestrator_state phase="reviewing"/);
  } finally {
    await h.cleanup();
  }
});

test('Orchestrator argument compatibility preserves canonical names, phase gates and strict fast_track', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { session, agent } = await h.registerAgent('handoff-params');
    await h.runCommand(agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');
    const handoff = 'orchestrator_handoff_to_executor';
    const replan = 'orchestrator_request_replan';
    const tool = h.app.tools.get(handoff, agent);
    assert.deepEqual(Object.keys(tool.parameters.properties), ['plan', 'replan_triggers', 'fast_track']);
    const input = Object.freeze({ Plan: 'Fix', replanTriggers: ['Test fails'], FastTrack: false });
    assert.deepEqual(tool.presentCall(input)?.rawInput, { plan: 'Fix', replan_triggers: ['Test fails'], fast_track: false });
    for (const invalid of [{ fast_track: true }, { FastTrack: 'true' }, { plan: 'Other' }, { replanTriggers: [1] }, { unknown: 1 }]) {
      const args = { ...input, ...invalid };
      await assert.rejects(h.callOrchestratorTool(handoff, args, agent), /Conflicting|invalid arguments/i);
      assert.equal(tool.presentCall(args), undefined);
      assert.equal(h.readState(session).phase, 'planning');
    }
    const reason = { Reason: 'Conflict', SUMMARY: 'No changes' };
    await assert.rejects(h.callOrchestratorTool(replan, reason, agent), /executing phase/);
    await h.callOrchestratorTool(handoff, input, agent);
    assert.equal(h.readState(session).phase, 'executing');
    await assert.rejects(h.callOrchestratorTool(handoff, input, agent), /planning or reviewing/);
    await assert.rejects(h.callOrchestratorTool(replan, { ...reason, reason: 'B' }, agent), /Conflicting/);
    await assert.rejects(h.callOrchestratorTool(replan, { ...reason, SUMMARY: ' ' }, agent), /non-empty/);
    assert.equal(h.readState(session).phase, 'executing');
    await h.callOrchestratorTool(replan, reason, agent);
    assert.deepEqual(agent.model.current(), PLANNER_ROUTE);
    const blank = { plan: 'Retry', replan_triggers: null, fastTrack: '' };
    assert.deepEqual(tool.presentCall(blank)?.rawInput, { plan: 'Retry' });
    assert.equal((await h.callOrchestratorTool(handoff, blank, agent)).phase, 'executing');
  } finally {
    await h.cleanup();
  }
});

test('7. executor explicit hand-back via orchestrator_request_replan', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { session, agent } = await h.registerAgent('replan-sess');
    await h.runCommand(agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');
    await h.callOrchestratorTool('orchestrator_handoff_to_executor', { plan: 'Step 1' }, agent);

    const back = await h.callOrchestratorTool(
      'orchestrator_request_replan',
      { reason: 'API signature mismatch', summary: 'Found v2 signature instead of v1' },
      agent,
    );
    assert.equal(back.phase, 'planning');
    assert.deepEqual(agent.model.current(), PLANNER_ROUTE);
    const state = h.readState(session);
    assert.equal(state.phase, 'planning');
    assert.equal(state.lastTransition.reason, 'API signature mismatch');
  } finally {
    await h.cleanup();
  }
});

test('8. automatic friction hand-back in tools/post-execute (consecutive failures, shell exitCode, hot-file churn)', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { session, agent } = await h.registerAgent('friction-sess');
    await h.runCommand(agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');

    // (a) 2 consecutive tool failures -> friction hand-back without throwing/rejecting
    await h.callOrchestratorTool('orchestrator_handoff_to_executor', { plan: 'Fix bug' }, agent);
    const fail1 = await h.dispatchPostExecute(
      { name: 'edit_file', arguments: { Path: 'src/a.js' }, agent },
      { isError: true, error: { message: 'Target not found' }, content: [{ type: 'text', text: 'Target not found' }] },
    );
    assert.equal(fail1.kind, 'accept');
    assert.equal(fail1.additionalContexts, undefined);

    const fail2 = await h.dispatchPostExecute(
      { name: 'run_command', arguments: { command: 'npm test' }, agent },
      { isError: false, value: { exitCode: 1 }, content: [{ type: 'text', text: 'Command exited with code 1.' }] },
    );
    assert.equal(fail2.kind, 'accept');
    assert.equal(fail2.additionalContexts.length, 1);
    const notice = fail2.additionalContexts[0];
    assert.equal(notice.role, 'user');
    assert.equal(notice.source.kind, 'antigravity-orchestrator');
    assert.match(notice.content[0].text, /2 consecutive tool failures/);
    assert.deepEqual(agent.model.current(), PLANNER_ROUTE);

    // Validate the notice passes V4 message source format check
    assert.doesNotThrow(() => v4Format.assertV4RowAdmission({
      type: 'user/message',
      seq: 0,
      time: Date.now(),
      data: notice,
      surfaceOp: 'append',
    }));

    // (b) Reset consecutive error count on success, then test hot-file churn (4 edits + 1 failure)
    await h.callOrchestratorTool('orchestrator_handoff_to_executor', { plan: 'Retry fix' }, agent);
    for (let i = 0; i < 4; i++) {
      const ed = await h.dispatchPostExecute(
        { name: 'edit_file', arguments: { Path: 'src/hot.js' }, agent },
        { isError: false, value: { path: 'src/hot.js', replacements: 1 }, content: [{ type: 'text', text: 'ok' }] },
      );
      assert.equal(ed.additionalContexts, undefined);
    }
    const afterHot = await h.dispatchPostExecute(
      { name: 'run_command', arguments: { command: 'npm test' }, agent },
      { isError: false, value: { exitCode: 2 }, content: [{ type: 'text', text: 'Command exited with code 2.' }] },
    );
    assert.equal(afterHot.additionalContexts.length, 1);
    assert.match(afterHot.additionalContexts[0].content[0].text, /repeated edits \(4x\) to src\/hot\.js/);
    assert.deepEqual(agent.model.current(), PLANNER_ROUTE);
    assert.equal(h.readState(session).phase, 'planning');
  } finally {
    await h.cleanup();
  }
});

test('9. agent/turn-stopping auto-review runs once after mutations and resets to planner', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { session, agent } = await h.registerAgent('review-sess');
    await h.runCommand(agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');

    // Turn 1: with mutation -> auto-review triggers once, then resets to planning
    session.append('turn/start', { turn: 1 });
    await h.callOrchestratorTool('orchestrator_handoff_to_executor', { plan: 'Edit b.js' }, agent);
    await h.dispatchPostExecute(
      { name: 'write_file', arguments: { Path: 'b.js' }, agent },
      { isError: false, value: { path: 'b.js', operation: 'update' }, content: [{ type: 'text', text: 'ok' }] },
    );

    await h.dispatchTurnStopping(agent, 1);
    assert.equal(agent._steered.length, 1);
    assert.deepEqual(agent.model.current(), PLANNER_ROUTE);
    assert.equal(h.readState(session).phase, 'reviewing');

    // Second turn-stopping in same turn (after Planner finishes review) does NOT loop; resets to planning
    await h.dispatchTurnStopping(agent, 1);
    assert.equal(agent._steered.length, 1);
    assert.equal(h.readState(session).phase, 'planning');

    // Turn 2: no mutation -> skips auto-review, directly resets to planning
    session.append('turn/start', { turn: 2 });
    await h.callOrchestratorTool('orchestrator_handoff_to_executor', { plan: 'Read only check' }, agent);
    await h.dispatchPostExecute(
      { name: 'read_file', arguments: { Path: 'b.js' }, agent },
      { isError: false, value: { content: 'ok', truncated: false }, content: [{ type: 'text', text: 'ok' }] },
    );
    await h.dispatchTurnStopping(agent, 2);
    assert.equal(agent._steered.length, 1);
    assert.deepEqual(agent.model.current(), PLANNER_ROUTE);
    assert.equal(h.readState(session).phase, 'planning');

    // Turn 3: auto-review off skips review even with mutation
    await h.runCommand(agent, '/orchestrator config auto-review off');
    session.append('turn/start', { turn: 3 });
    await h.callOrchestratorTool('orchestrator_handoff_to_executor', { plan: 'Edit c.js' }, agent);
    await h.dispatchPostExecute(
      { name: 'edit_file', arguments: { Path: 'c.js' }, agent },
      { isError: false, value: { path: 'c.js', replacements: 1 }, content: [{ type: 'text', text: 'ok' }] },
    );
    await h.dispatchTurnStopping(agent, 3);
    assert.equal(agent._steered.length, 1);
    assert.equal(h.readState(session).phase, 'planning');
  } finally {
    await h.cleanup();
  }
});

test('10. dsh-plan-mode coordination via exit_plan_mode post-execute and non-reentrant session/event', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { session, agent } = await h.registerAgent('plan-coord-sess');
    await h.runCommand(agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');

    // (a) Approved exit_plan_mode in tools/post-execute immediately hands off to executor for the next step
    const post = await h.dispatchPostExecute(
      { name: 'exit_plan_mode', arguments: { plan: '# My Plan' }, agent },
      { isError: false, value: { approved: true }, content: [{ type: 'text', text: 'approved' }] },
    );
    assert.equal(post.kind, 'accept');
    assert.deepEqual(agent.model.current(), EXECUTOR_ROUTE);
    assert.equal(h.readState(session).phase, 'executing');

    // (b) Real SessionStore session.append('plan/mode', { active: true }) must NOT throw re-entrancy
    assert.doesNotThrow(() => session.append('plan/mode', { active: true }));
    await new Promise((r) => setImmediate(r));
    assert.equal(h.readState(session).phase, 'planning');
    assert.deepEqual(agent.model.current(), PLANNER_ROUTE);

    // (c) /plan off between turns (openTurnStartSeq === null) stays in planning
    h.turnBoundary.openTurnStartSeq = null;
    session.append('plan/mode', { active: false });
    await new Promise((r) => setImmediate(r));
    assert.equal(h.readState(session).phase, 'planning');
  } finally {
    await h.cleanup();
  }
});

test('11. manual override sync, subagent exclusion, and zero leakedServices in preset realm', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { session, agent } = await h.registerAgent('override-sess');
    await h.runCommand(agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');

    const rootToolsOn = await h.resolveToolAdmission(agent);
    try {
      assert.equal(rootToolsOn.view(agent).has('orchestrator_handoff_to_executor'), true);
      assert.equal(rootToolsOn.view(agent).has('orchestrator_request_replan'), true);
    } finally {
      rootToolsOn.dispose();
    }

    // Simulate user manually switching planner via UI model picker before next step
    agent.model.select(ALT_ROUTE);
    const decision = await h.dispatchPreStep(agent, [{ role: 'user', source: { kind: 'user' }, content: [] }], ALT_ROUTE);
    assert.equal(decision.kind, 'enter');
    const state = h.readState(session);
    assert.deepEqual(state.planner, ALT_ROUTE);

    // Subagent session is completely ignored by Orchestrator
    const { session: subSession } = await h.createSession('sub-sess', {
      meta: { origin: 'subagent', parentSession: session.id, delegationDepth: 1 },
    });
    const subAgent = createFakeAgent(subSession, EXECUTOR_ROUTE);
    h.liveAgents.set(subSession.id, subAgent);

    const subTools = await h.resolveToolAdmission(subAgent);
    try {
      assert.equal(subTools.view(subAgent).has('orchestrator_handoff_to_executor'), false);
    } finally {
      subTools.dispose();
    }
    const { sections: subSections, rendered: subRendered } = await h.renderPromptSections(subAgent);
    assert.equal(subSections.find((s) => s.name === 'antigravity:orchestrator')?.text ?? '', '');
    assert.doesNotMatch(subRendered, /<orchestrator_mode/);
    const subCmd = await h.runCommand(subAgent, '/orchestrator on');
    assert.equal(subCmd.result.kind, 'error');

    // Verify orchestrator.js leaks ZERO services into the root realm
    assert.deepEqual(leakedServices(h.app, h.orchestratorFiber), []);
  } finally {
    await h.cleanup();
  }
});

test('12. adapters.js resolveHostModule safely handles strict Cordis proxies without loader inject', async () => {
  const throwingCtx = {
    get baseUrl() {
      return undefined;
    },
    get loader() {
      throw new Error('cannot get property "loader" without inject');
    },
    get root() {
      throw new Error('cannot get property "root" without inject');
    },
    get(key) {
      if (key === 'loader') return undefined;
      return undefined;
    },
  };

  const pathMod = await resolveHostModule(throwingCtx, 'node:path');
  assert.equal(typeof pathMod.join, 'function');
});

test('13. compaction recall footer is idempotent and dual-constraint threshold scales across window sizes', async () => {
  const extracted = extractSummaryBlocks([
    { type: 'text', text: '<analysis>scratch</analysis><summary>\n1. Task Overview\n- Ship v0.8.10\n</summary>' },
  ]);
  assert.equal(extracted[0].text, '1. Task Overview\n- Ship v0.8.10');

  const once = appendRecallFooter(extracted);
  assert.ok(once[0].text.endsWith(TRANSCRIPT_RECALL_FOOTER));
  assert.match(TRANSCRIPT_RECALL_FOOTER, /search_transcript.*read_transcript/);
  assert.doesNotMatch(TRANSCRIPT_RECALL_FOOTER, /session_event|session_search/);
  const legacy = 'Conversation recall: Earlier turns and tool outputs shadowed by this compaction remain stored in the session log.\r\nUse `session_event_search` / `session_search` for general or cross-session lookup.';
  assert.deepEqual(appendRecallFooter([{ type: 'text', text: `${legacy}\n${once[0].text}\n${legacy}` }]), once);
  const twice = appendRecallFooter(once);
  assert.equal(twice[0].text, once[0].text, 'Repeated compaction must not stack duplicate recall footers');

  // Dual-constraint min(60%, 375k) across 128k / 200k / 400k / 1M / 2M windows
  assert.equal(resolveSoftCompactThreshold(128000, 375000, 0.6), 76800);
  assert.equal(resolveSoftCompactThreshold(200000, 375000, 0.6), 120000);
  assert.equal(resolveSoftCompactThreshold(400000, 375000, 0.6), 240000);
  assert.equal(resolveSoftCompactThreshold(1000000, 375000, 0.6), 375000);
  assert.equal(resolveSoftCompactThreshold(2000000, 375000, 0.6), 375000);
  assert.equal(resolveSoftCompactThreshold(1000000, null, null), null);
});

/** Load the browser client with an explicit authenticated command transport. */
function loadDockClient(source, executed) {
  new Function('fetch', source)(async (url, init) => {
    assert.equal(url, 'api/dsh-antigravity/command');
    assert.equal(init.method, 'POST');
    const { sessionId, line } = JSON.parse(init.body);
    executed.push([sessionId, line]);
    return { ok: true, json: async () => ({ ok: true, value: { name: 'orchestrator', result: { kind: 'success' } } }) };
  });
}

test('14. client.js registers all 11 tool rows, OrchestratorDock power-off button, tiered feedback, and Settings panel', async () => {
  const collectText = (node) => {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(collectText).join(' ');
    const own = collectText(node.children ?? node.props?.children);
    return own;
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
  try {
    const executedRemote = [];
    loadDockClient(clientSource, executedRemote);
    assert.ok(loadedEntry && typeof loadedEntry.factory === 'function', 'client.js should register module loader entry');

    const mockReact = {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? null,
        children: children.flat(),
      }),
      useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
      useEffect: () => {},
      useRef: (init) => ({ current: init }),
    };

    const plugin = loadedEntry.factory((id) => {
      if (id === 'react') return mockReact;
      throw new Error(`Unexpected require: ${id}`);
    });
    assert.deepEqual(plugin.inject, ['slots', 'locale', 'uiConversation']);

    const registeredSlots = [];
    const registeredLocales = [];
    const listeners = new Map();
    const mockCtx = {
      inject(deps) {
        if (deps.includes('remote.commands')) {
          assert.ok(deps.includes('remote'), 'client.js must inject both remote and remote.commands before reading remote.commands');
        }
      },
      locale: {
        register(ns, dict) {
          registeredLocales.push({ ns, dict });
          return () => {};
        },
      },
      uiConversation: {
        events: {
          register() {
            return () => {};
          },
        },
      },
      slots: {
        register(meta, component) {
          return { meta, component, dispose() {} };
        },
        inject(_slotName, factory) {
          const produced = factory();
          if (produced && typeof produced[Symbol.iterator] === 'function' && typeof produced !== 'string') {
            for (const item of produced) registeredSlots.push(item);
          } else if (produced) {
            registeredSlots.push(produced);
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
    };

    plugin.apply(mockCtx);

    const toolSlots = registeredSlots.filter((s) => s.meta?.name === 'tool.call.toolview');
    const toolKeys = toolSlots.map((s) => s.meta.key).sort();
    assert.deepEqual(toolKeys, [
      'edit_file',
      'orchestrator_handoff_to_executor',
      'orchestrator_request_replan',
      'read_file',
      'read_transcript',
      'run_command',
      'search_transcript',
      'swarm',
      'swarm_post',
      'update_steps',
      'write_file',
    ]);

    for (const [toolName, key, val, expected] of [
      ['search_transcript', 'query', 'ERROR_CODE_42', 'ERROR_CODE_42'],
      ['orchestrator_handoff_to_executor', 'plan', 'Edit a.js\nRun tests', 'Edit a.js'],
      ['orchestrator_request_replan', 'reason', 'Missing SPEC\nExtra', 'Missing SPEC'],
      ['orchestrator_handoff_to_executor', 'Plan', 'Second plan', 'Second plan'],
      ['orchestrator_request_replan', 'REASON', 'New blocker', 'New blocker'],
    ]) {
      const slotEntry = toolSlots.find((s) => s.meta.key === toolName);
      const vnode = slotEntry.component({
        toolName,
        phase: 'result',
        block: {
          args: {
            complete: (k) => k === key,
            text: (k) => (k === key ? val : ''),
            textPrefix: (k) => (k === key ? val : ''),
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
      const text = collectText(vnode);
      assert.match(text, new RegExp(toolName));
      assert.match(text, new RegExp(expected));
    }

    const dockSlot = registeredSlots.find(
      (s) => s.meta?.name === 'conversation.input.dock' && s.meta?.id === 'antigravity-orchestrator',
    );
    const cmdViewSlot = registeredSlots.find(
      (s) => s.meta?.name === 'conversation.chat.commandview' && s.meta?.key === 'orchestrator',
    );
    assert.ok(dockSlot, 'conversation.input.dock slot should register antigravity-orchestrator');
    assert.ok(cmdViewSlot, 'conversation.chat.commandview slot should register orchestrator');

    const idleRender = dockSlot.component({
      sessionId: 'sess-dock-idle',
      useSession: () => false,
      useProjection: () => null,
      t: (k) => k,
    });
    assert.equal(idleRender, null);

    for (const listener of listeners.get('command/executed') ?? []) {
      listener('sess-dock-1', 'orchestrator', {
        kind: 'success',
        text: 'Orchestrator: OFF\nLine 2',
      });
    }
    const outputRender = dockSlot.component({
      sessionId: 'sess-dock-1',
      useSession: () => false,
      useProjection: () => null,
      t: (k) => k,
    });
    assert.ok(outputRender !== null);
    const outputText = collectText(outputRender);
    assert.match(outputText, /\/orchestrator/);
    assert.match(outputText, /Orchestrator: OFF/);

    const orchLocaleEntry = registeredLocales.find((entry) => entry.ns === 'antigravity-orchestrator');
    assert.equal(orchLocaleEntry?.dict?.zh?.planning, '规划中');
    assert.equal(orchLocaleEntry?.dict?.zh?.reviewing, '审查中');
    assert.equal(orchLocaleEntry?.dict?.zh?.turnOff, '停用');
    assert.equal(orchLocaleEntry?.dict?.en?.planning, 'Planning');
    assert.equal(orchLocaleEntry?.dict?.en?.reviewing, 'Reviewing');
    assert.equal(orchLocaleEntry?.dict?.en?.turnOff, 'Off');

    // Verify tiered feedback classification: toast (routine), notice (warning), query (status)
    for (const listener of listeners.get('command/executed') ?? []) {
      listener('sess-dock-toast', 'orchestrator', {
        kind: 'success',
        text: 'Orchestrator disabled. Staying on workbuddy/gemini-4-carbon.',
      });
      listener('sess-dock-notice', 'orchestrator', {
        kind: 'success',
        text: 'Orchestrator enabled\nWarning: Planner route old/deleted is unavailable; fell back to current model.',
      });
    }
    const toastRender = dockSlot.component({
      sessionId: 'sess-dock-toast',
      useSession: () => false,
      useProjection: () => null,
      t: (k) => k,
    });
    const noticeRender = dockSlot.component({
      sessionId: 'sess-dock-notice',
      useSession: () => false,
      useProjection: () => null,
      t: (k) => k,
    });
    const findDivByClass = (node, cls) => {
      const out = [];
      const walk = (n) => {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) { n.forEach(walk); return; }
        if (n.type === 'div' && n.props?.className === cls) out.push(n);
        walk(n.children ?? n.props?.children);
      };
      walk(node);
      return out[0];
    };
    assert.equal(findDivByClass(toastRender, 'antigravity-orch-output')?.props?.['data-tier'], 'toast');
    assert.equal(findDivByClass(noticeRender, 'antigravity-orch-output')?.props?.['data-tier'], 'notice');
    assert.equal(findDivByClass(outputRender, 'antigravity-orch-output')?.props?.['data-tier'], 'query');

    // Verify plugins.bundle.config Settings Panel registers with all 3 groups and companion hint
    const settingsSlot = registeredSlots.find(
      (s) => s.meta?.name === 'plugins.bundle.config' && s.meta?.key === 'dsh-antigravity-preset',
    );
    assert.ok(settingsSlot, 'plugins.bundle.config slot should register dsh-antigravity-preset');
    const settingsLocaleEntry = registeredLocales.find((entry) => entry.ns === 'antigravity-settings');
    assert.match(settingsLocaleEntry?.dict?.zh?.companionHint ?? '', /dsh-antigravity-theme/);
    assert.match(settingsLocaleEntry?.dict?.en?.companionHint ?? '', /dsh-antigravity-theme/);
    const settingsTree = settingsSlot.component({ t: (k) => settingsLocaleEntry.dict.zh[k] ?? k });
    const settingsText = collectText(settingsTree);
    assert.match(settingsText, /上下文与自动压缩/);
    assert.match(settingsText, /Orchestrator 双模型编排/);
    assert.match(settingsText, /Swarm 蜂群协作/);
    assert.match(settingsText, /推荐搭配主题插件 \(dsh-antigravity-theme\)/);

    const activeRender = dockSlot.component({
      sessionId: 'sess-dock-active',
      useSession: () => false,
      useProjection: (key) => key === ORCHESTRATOR_PROJECTION_KEY && ({
        enabled: true,
        phase: 'planning',
        planner: PLANNER_ROUTE,
        executor: EXECUTOR_ROUTE,
        handoffCount: 2,
      }),
      t: (k) => k,
    });
    assert.equal(dockSlot.component({
      sessionId: 'sess-dock-1',
      useSession: () => false,
      useProjection: (key) => key === 'agentPreset' ? 'standard' : { enabled: true },
      t: (k) => k,
    }), null, 'Standard mode hides both stale projections and feedback');
    const activeText = collectText(activeRender);
    assert.match(activeText, /planning/);
    assert.match(activeText, /workbuddy.*gemini-4-carbon.*High/);
    assert.match(activeText, /workbuddy.*deepseek-v4\.1-flash.*Low/);
    assert.doesNotMatch(activeText, /handoffs/);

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
    const collectVisibleText = (node) => {
      if (node == null || typeof node === 'boolean') return '';
      if (typeof node === 'string' || typeof node === 'number') return String(node);
      if (Array.isArray(node)) return node.map(collectVisibleText).join(' ');
      if (node.props?.className === 'antigravity-orch-sr') return '';
      return collectVisibleText(node.children ?? node.props?.children);
    };

    const activeSpans = findElements(activeRender, 'span');
    assert.equal(activeSpans.some((s) => s.props?.className === 'antigravity-orch-count'), false);
    const activeBar = findElements(activeRender, 'div').find((d) => d.props?.className === 'antigravity-orch-bar');
    assert.match(activeBar?.props?.title ?? '', /handoffs: 2/);

    const buttons = findElements(activeRender, 'button');
    const phaseButton = buttons.find((b) => b.props?.title === 'toExecuting');
    assert.ok(phaseButton);
    assert.equal(phaseButton.props.className, 'antigravity-orch-icon-btn');
    assert.equal(phaseButton.props['aria-label'], 'toExecuting');
    assert.equal(collectVisibleText(phaseButton).trim(), '');
    assert.ok(findElements(phaseButton, 'span').some(
      (s) => s.props?.className === 'antigravity-orch-sr' && collectText(s) === 'toExecuting',
    ));

    const offButton = buttons.find((b) => collectText(b).trim() === 'turnOff');
    assert.ok(offButton && typeof offButton.props?.onClick === 'function');
    assert.equal(offButton.props.className, 'antigravity-orch-off-btn');
    assert.ok(findElements(offButton, 'svg').length === 1, 'Off button should render linear power SVG');
    assert.equal(collectVisibleText(offButton).trim(), 'turnOff', 'Off button should render visible turnOff label');
    await offButton.props.onClick();
    assert.deepEqual(executedRemote, [['sess-dock-active', '/orchestrator off']]);

    const runningRender = dockSlot.component({
      sessionId: 'sess-dock-active',
      useSession: () => true,
      useProjection: () => ({
        enabled: true,
        phase: 'executing',
        planner: PLANNER_ROUTE,
        executor: EXECUTOR_ROUTE,
        handoffCount: 2,
      }),
      t: (k) => k,
    });
    const runningButtons = findElements(runningRender, 'button');
    const runningPlannerBtn = runningButtons.find((b) => b.props?.['data-role'] === 'planner');
    const runningExecutorBtn = runningButtons.find((b) => b.props?.['data-role'] === 'executor');
    const runningPhaseBtn = runningButtons.find((b) => b.props?.title === 'toPlanning');
    const runningOffBtn = runningButtons.find((b) => b.props?.title === 'turnOff');
    assert.ok(
      runningPlannerBtn && runningExecutorBtn && runningPhaseBtn && runningOffBtn,
      'Route triggers, icon-only phase switch, and close buttons stay visible while running',
    );
    assert.equal(runningPhaseBtn.props.className, 'antigravity-orch-icon-btn');
    assert.equal(runningPlannerBtn.props.disabled, true);
    assert.equal(runningExecutorBtn.props.disabled, true);
    assert.equal(runningPhaseBtn.props.disabled, true);
    assert.equal(runningOffBtn.props.disabled, true);
    await runningPhaseBtn.props.onClick?.();
    await runningOffBtn.props.onClick?.();
    assert.deepEqual(executedRemote, [['sess-dock-active', '/orchestrator off']]);

    const cmdCard = cmdViewSlot.component({
      node: {
        name: 'orchestrator',
        args: ' on',
        outcome: { kind: 'error', text: 'Missing route\nDetails here' },
      },
      t: (k) => k,
    });
    const cmdText = collectText(cmdCard);
    assert.match(cmdText, /\/orchestrator on/);
    assert.match(cmdText, /Missing route/);
    assert.match(cmdText, /Details here/);
  } finally {
    for (const cleanup of effectCleanups) cleanup();
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('15. runtime context recovers verbatim activePlan only after compaction/summary and clears on replan/turn-start', async () => {
  const h = await createOrchestratorHarness({ withHostIndex: true });
  try {
    const { session, agent } = await h.registerAgent('plan-recover-sess');
    await h.runCommand(agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');

    const detailedPlan = '1. Edit src/parser.js::parseToken\n2. Keep line cursors strict';
    await h.callOrchestratorTool(
      'orchestrator_handoff_to_executor',
      {
        plan: detailedPlan,
        replan_triggers: ['parser signature changed', '2+ test failures'],
      },
      agent,
    );

    const beforeCompact = await h.renderPromptSections(agent);
    assert.match(beforeCompact.context, /<orchestrator_state phase="executing"/);
    assert.doesNotMatch(beforeCompact.context, /<active_plan>/, 'Must not duplicate plan text before compaction');

    // Simulate a durable compaction checkpoint occurring mid-execution
    session.append('compaction/summary', { compacted: true });
    const afterCompactExec = await h.renderPromptSections(agent);
    assert.equal(afterCompactExec.rendered, beforeCompact.rendered, 'System prompt prefix stays static after compaction');
    assert.match(afterCompactExec.context, /<active_plan>/);
    assert.ok(afterCompactExec.context.includes(detailedPlan));
    assert.match(afterCompactExec.context, /Replan triggers:/);
    assert.match(afterCompactExec.context, /- parser signature changed/);

    // Auto-reviewing phase preserves the compacted plan verbatim
    appendPluginRecord(session, ORCHESTRATOR_EVENTS.phase, { phase: 'reviewing', reason: 'post-edit review' });
    const afterCompactReview = await h.renderPromptSections(agent);
    assert.match(afterCompactReview.context, /<orchestrator_state phase="reviewing"/);
    assert.ok(afterCompactReview.context.includes(detailedPlan));

    // Replan hand-back clears activePlan; new turn/start also clears it
    await h.runCommand(agent, '/orchestrator phase executing');
    await h.callOrchestratorTool(
      'orchestrator_request_replan',
      { reason: 'Found v2 schema', summary: 'Paused before edits' },
      agent,
    );
    const afterReplan = await h.renderPromptSections(agent);
    assert.doesNotMatch(afterReplan.context, /<active_plan>/);

    await h.callOrchestratorTool('orchestrator_handoff_to_executor', { plan: 'Retry v2' }, agent);
    session.append('compaction/summary', { compacted: true });
    assert.match((await h.renderPromptSections(agent)).context, /Retry v2/);
    session.append('turn/start', { turn: 2 });
    assert.doesNotMatch((await h.renderPromptSections(agent)).context, /<active_plan>/);
  } finally {
    await h.cleanup();
  }
});

test('16. AntigravityCompactionEngine applies preset-wide dual-constraint min(60%, 375k) across single-model, Orchestrator, and subagents', async () => {
  const storageDir = join(tempRoot, 'compact-defaults-storage');
  const h = await createOrchestratorHarness({ withHostIndex: true, storageDir });
  try {
    let contextWindow = 1000000;
    const seqTokens = new Map();
    const compactApp = new Context();
    compactApp.provide('sessions', h.app.sessions);
    compactApp.provide('sessionProjections', h.app.sessionProjections);
    compactApp.provide('storageDomain', h.app.storageDomain);
    compactApp.provide('llm', {
      resolveModelInfo: async () => ({
        context: { contextWindow },
        defaultMaxTokens: 8192,
      }),
    });
    compactApp.provide('tokenMeter', {
      measure: (sess) => {
        const nodes = sess.surface.nodes.map((seq) => ({ seq, tokens: seqTokens.get(seq) ?? 50000 }));
        const totalTokens = nodes.reduce((sum, item) => sum + item.tokens, 0);
        return { totalTokens, nodes };
      },
    });

    const AntigravityEngine = createAntigravityCompactionEngineClass(BasicCompactionEngine);
    const engineFiber = await compactApp.plugin(AntigravityEngine, { auto: false });
    const engine = engineFiber.ctx.get('compaction') ?? compactApp.get('compaction');
    assert.ok(engine, 'Compaction engine service should mount');

    const compactCalls = [];
    const makeMsg = (text) => createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'user', form: 'message' },
    });
    engine.compactRange = async (start, end, ag, opts) => {
      compactCalls.push({ start, end, quoteTokens: opts?.quoteTokens });
      const shadowed = ag.session.surface.nodes.filter((seq) => seq >= start && seq <= end);
      const ev = ag.session.append('user/message', makeMsg('compacted summary'), {
        surfaceOp: { op: 'replace', startSeq: start, endSeq: end },
        sourceEventSeqs: shadowed,
      });
      seqTokens.set(ev.seq, 10000);
      ag.session.append('compaction/summary', { compacted: true });
      return { shadowedSeqs: shadowed, shadowedRange: { start, end }, shadowedTokenCount: 250000 };
    };

    const seedMessages = async (id, sizes, sessionOpts = {}) => {
      const { session, agent } = await h.registerAgent(id, PLANNER_ROUTE, sessionOpts);
      for (let i = 0; i < sizes.length; i += 1) {
        const ev = i % 2 === 0
          ? session.append('user/message', makeMsg(`turn-${i}`), { surfaceOp: 'append' })
          : session.append('assistant/message', {
            turn: Math.floor(i / 2) + 1,
            step: 1,
            message: createAssistantMessage({
              content: [{ type: 'text', text: `reply-${i}` }],
              source: { provider: 'workbuddy', model: 'gemini-4-carbon' },
            }),
          }, { surfaceOp: 'append' });
        seqTokens.set(ev.seq, sizes[i]);
      }
      return { session, agent };
    };

    const header = { config: { provider: 'workbuddy', model: 'gemini-4-carbon' } };
    const signal = new AbortController().signal;

    // (a) Single-model root session (Orchestrator OFF!) on 1M window: 350k stays below default 375k, 400k triggers!
    const caseA = await seedMessages('comp-single-1m', Array(7).fill(50000)); // 350k < 375k
    assert.equal(await engine.compactPressure(caseA.agent, header, signal, false), null);
    const extraEv = caseA.session.append('user/message', makeMsg('push-over'), { surfaceOp: 'append' });
    seqTokens.set(extraEv.seq, 50000); // now 400k >= 375k
    const resA = await engine.compactPressure(caseA.agent, header, signal, false);
    assert.ok(resA, 'Single-model session should trigger preset-wide default 375k soft cap on 1M window');
    assert.equal(compactCalls.at(-1).quoteTokens, 32768, 'Large threshold keeps full 32k quoteTokens');

    // (b) Subagent / Swarm worker (origin === 'subagent') ALSO applies preset-wide dual-constraint (200k -> 60% = 120k)
    contextWindow = 200000;
    const caseSub = await seedMessages('comp-subagent-200k', Array(5).fill(26000), {
      meta: { origin: 'subagent', parentSession: caseA.session.id, delegationDepth: 1 },
    }); // 130k >= 120k (60% of 200k)
    const resSub = await engine.compactPressure(caseSub.agent, header, signal, false);
    assert.ok(resSub, 'Subagent / Swarm worker must trigger preset-wide min(60%, 375k) = 120k on 200k window');
    assert.equal(compactCalls.at(-1).quoteTokens, 18000, '200k window (120k soft cap) scales quoteTokens to 15% = 18k');

    // (c) Global preset setting change to native (null, null) disables soft cap immediately on next step
    const domain = h.app.storageDomain.get(STORAGE_DOMAIN_NAME);
    await writeCompactionDefaults(domain, { compactThresholdTokens: null, compactThresholdRatio: null });
    contextWindow = 1000000;
    const caseNative = await seedMessages('comp-native-only', Array(8).fill(50000)); // 400k < 900k native
    assert.equal(await engine.compactPressure(caseNative.agent, header, signal, false), null);
    await writeCompactionDefaults(domain, { compactThresholdTokens: 375000, compactThresholdRatio: 0.6 });

    // (d) Orchestrator per-session `/orchestrator config compact off` overrides preset default
    const caseC = await seedMessages('comp-orch-off', Array(8).fill(50000)); // 400k
    await h.runCommand(caseC.agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');
    await h.runCommand(caseC.agent, '/orchestrator config compact off');
    assert.equal(await engine.compactPressure(caseC.agent, header, signal, false), null);
    await writeCompactionDefaults(domain, { compactThresholdTokens: 375000, compactThresholdRatio: 0.6 });

    // (e) Small 128k window under dual constraint min(60%, 375k) = 76.8k triggers at 84k (below native 95k)
    contextWindow = 128000;
    const caseD = await seedMessages('comp-small-128k', Array(6).fill(14000)); // 84k >= 76.8k
    const resD = await engine.compactPressure(caseD.agent, header, signal, false);
    assert.ok(resD, '128k model should compact at 60% = 76.8k with scaled quoteTokens');
    assert.equal(compactCalls.at(-1).quoteTokens, Math.floor(76800 * 0.15));

    // (f) Soft convergence failure while still well below native 90% returns null cleanly (no thrown error burning pressureFailures)
    contextWindow = 1000000;
    const caseSoftDefer = await seedMessages('comp-soft-defer', [420000]); // single uncompactable node > 375k, < 900k native
    const origCompactRange = engine.compactRange;
    engine.compactRange = async () => { throw new Error('compaction still above threshold'); };
    const deferred = await engine.compactPressure(caseSoftDefer.agent, header, signal, false);
    assert.equal(deferred, null, 'Transient soft-threshold error below native hard floor must defer quietly');
    engine.compactRange = origCompactRange;

    // (g) Model switch (requireBelowThreshold=true) with uncompactable 420k node below native 900k falls back cleanly
    await assert.doesNotReject(() => engine.compactPressure(caseSoftDefer.agent, header, signal, true));

    // (h) Orchestrator percentage override (50% of 200k = 100k) triggers at 110k
    contextWindow = 200000;
    const compactCallsBeforeH = compactCalls.length;
    const caseF = await seedMessages('comp-pct-50', Array(5).fill(22000)); // 110k
    await h.runCommand(caseF.agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');
    await h.runCommand(caseF.agent, '/orchestrator config compact 50%');
    const resF = await engine.compactPressure(caseF.agent, header, signal, false);
    assert.ok(resF, '50% soft threshold (100k on 200k window) should trigger compaction at 110k');
    assert.equal(compactCalls.length, compactCallsBeforeH + 1);

    await engineFiber.dispose();
  } finally {
    await h.cleanup();
  }
});

test('17. read-only guard blocks shell/side-effect/subagent mutations and fast_track skips auto-review', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { session, agent } = await h.registerAgent('ro-guard-sess');
    await h.runCommand(agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');

    // Read-only commands and quoted comparisons remain allowed in planning phase
    for (const safeCmd of [
      'git status && git diff --stat',
      'npm test',
      'node --test tools.test.mjs 2>&1',
      'node -e "if (2 > 1) console.log(\'ok\')"',
      'Select-String -Path tools.js -Pattern "a > b"',
      'rg -n "writeFileSync(" tools.js',
    ]) {
      const res = await h.dispatchPreExecute({ name: 'run_command', arguments: { command: safeCmd }, agent });
      assert.equal(res.kind, 'allow', `Expected safe command to be allowed: ${safeCmd}`);
    }

    // Heuristic mutating shell commands and side-effect tools are blocked in planning
    for (const unsafeCmd of [
      'rm -rf tmp-dir',
      'echo hello > out.txt',
      'git commit -m "wip"',
      'Set-Content a.txt "hi"',
      'npm install left-pad',
      'node -e "require(\'fs\').writeFileSync(\'x.txt\', \'1\')"',
      'powershell -Command "Remove-Item a.txt"',
    ]) {
      for (const args of [{ command: unsafeCmd }, { Command: unsafeCmd }, { CommandLine: unsafeCmd }, { COMMAND_LINE: unsafeCmd, wait_ms: '' }]) {
        const res = await h.dispatchPreExecute({ name: 'run_command', arguments: args, agent });
        assert.equal(res.kind, 'deny', `Expected mutating command to be denied: ${unsafeCmd}`);
      }
    }

    for (const sideTool of [
      { name: 'schedule_create', arguments: {} },
      { name: 'update_goal', arguments: {} },
      { name: 'plugin_install', arguments: {} },
      { name: 'swarm', arguments: { action: 'add', name: 'w1', brief: 'do stuff' } },
    ]) {
      assert.equal((await h.dispatchPreExecute({ ...sideTool, agent })).kind, 'deny', `${sideTool.name} should be denied in planning`);
    }
    assert.equal((await h.dispatchPreExecute({ name: 'swarm', arguments: { action: 'status' }, agent })).kind, 'allow');

    // Child subagent inherits read-only guard while root is planning/reviewing
    const { agent: childAgent } = await h.registerAgent('ro-guard-child', PLANNER_ROUTE, {
      meta: { origin: 'subagent', parentSession: session.id, delegationDepth: 1 },
    });
    assert.equal((await h.dispatchPreExecute({ name: 'write_file', arguments: { Path: 'a.txt' }, agent: childAgent })).kind, 'deny');
    assert.equal((await h.dispatchPreExecute({ name: 'run_command', arguments: { command: 'rm -rf x' }, agent: childAgent })).kind, 'deny');
    assert.equal((await h.dispatchPreExecute({ name: 'read_file', arguments: { Path: 'a.txt' }, agent: childAgent })).kind, 'allow');

    // fast_track: true skips redundant auto-review even after file modifications
    session.append('turn/start', { turn: 1 });
    await h.callOrchestratorTool('orchestrator_handoff_to_executor', { plan: 'Fix typo in README', fast_track: true }, agent);
    assert.equal(h.readState(session).fastTrackThisTurn, true);
    assert.equal((await h.dispatchPreExecute({ name: 'run_command', arguments: { command: 'echo ok > fast.txt' }, agent })).kind, 'allow');
    assert.equal((await h.dispatchPreExecute({ name: 'write_file', arguments: { Path: 'a.txt' }, agent: childAgent })).kind, 'allow');

    await h.dispatchPostExecute(
      { name: 'edit_file', arguments: { Path: 'README.md' }, agent },
      { isError: false, value: { path: 'README.md', replacements: 1 }, content: [{ type: 'text', text: 'ok' }] },
    );
    await h.dispatchTurnStopping(agent, 1);
    assert.equal(agent._steered.length, 0, 'fast_track: true must skip post-edit auto-review');
    assert.equal(h.readState(session).phase, 'planning');
    assert.equal(h.readState(session).fastTrackThisTurn, false);
    assert.deepEqual(agent.model.current(), PLANNER_ROUTE);
  } finally {
    await h.cleanup();
  }
});

test('18. compaction.js gracefully falls back with warning if base methods are missing', async () => {
  const warnings = [];
  class MinimalBaseEngine {
    constructor(ctx) {
      this.ctx = ctx;
    }
    nativeOnly() {
      return 'native-ok';
    }
  }
  const Derived = createAntigravityCompactionEngineClass(MinimalBaseEngine, {
    warn: (msg) => warnings.push(msg),
  });
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /compactPressure/);
  assert.match(warnings[1], /summarize/);
  const instance = new Derived({});
  assert.equal(instance.nativeOnly(), 'native-ok');
});

test('19. host /api/dsh-antigravity/models route and OrchestratorDock model/reasoning picker', async () => {
  const h = await createOrchestratorHarness({ withHostIndex: true });
  try {
    const modelsRoute = h.fetchRoutes.get('/api/dsh-antigravity/models');
    assert.ok(modelsRoute, 'index.js should register /api/dsh-antigravity/models');
    const httpRes = await (await modelsRoute.fetch({
      json: async () => ({}),
      signal: new AbortController().signal,
    })).json();
    assert.equal(httpRes.ok, true);
    assert.ok(Array.isArray(httpRes.value.groups) && httpRes.value.groups.length >= 2);
    const workbuddy = httpRes.value.groups.find((g) => g.id === 'workbuddy');
    const flash = workbuddy?.models?.find((m) => m.id === 'deepseek-v4.1-flash');
    assert.equal(flash?.reasoning?.defaultEffort, 'low');
    assert.deepEqual(flash?.reasoning?.efforts?.map((e) => e.id), ['low', 'medium', 'high']);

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

    try {
      const executedRemote = [];
      loadDockClient(clientSource, executedRemote);

      // Stateful mock React to drive dropdown open -> model pick -> reasoning effort pick
      const effects = [];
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
        useEffect: (effect) => effects.push(effect),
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
      const catalogGroups = httpRes.value.groups;
      let catalogCalls = 0;

      const mockCtx = {
        locale: {
          register: () => () => {},
          bind: () => (k) => k,
        },
        uiConversation: { events: { register: () => () => {} } },
        slots: {
          register: (meta, component) => ({ meta, component }),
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
        effect: (fn) => fn() || (() => {}),
        on: () => () => {},
        inject(deps, fn) {
          if (Array.isArray(deps) && deps.includes('remote.session')) {
            fn({
              remote: {
                session: {
                  modelCatalog: async () => {
                    catalogCalls += 1;
                    return { ok: true, value: { groups: catalogGroups } };
                  },
                },
              },
              effect: () => () => {},
            });
          }
        },
      };

      plugin.apply(mockCtx);
      const dockSlot = registeredSlots.find(
        (s) => s.meta?.name === 'conversation.input.dock' && s.meta?.id === 'antigravity-orchestrator',
      );
      assert.ok(dockSlot);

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
      const collectText = (node) => {
        if (node == null || typeof node === 'boolean') return '';
        if (typeof node === 'string' || typeof node === 'number') return String(node);
        if (Array.isArray(node)) return node.map(collectText).join(' ');
        return collectText(node.children ?? node.props?.children);
      };

      const renderDock = (running, agentPreset = 'antigravity', sessionId = 'dock-picker-sess') => {
        effects.length = 0;
        stateCursor = 0;
        refCursor = 0;
        return dockSlot.component({
          sessionId,
          useSession: (select) => select({ running }),
          useProjection: (key) => key === 'agentPreset' ? agentPreset : key === ORCHESTRATOR_PROJECTION_KEY && ({
            enabled: true,
            phase: 'planning',
            planner: PLANNER_ROUTE,
            executor: PLANNER_ROUTE,
            handoffCount: 0,
          }),
          t: (k) => k,
        });
      };

      // 1. Verify pill structure and non-greying disabled CSS
      const idleTree = renderDock(false);
      const styleText = collectText(findElements(idleTree, 'style')[0]);
      assert.match(styleText, /\.antigravity-orch-routes\s*\{[^}]*justify-content:center;/);
      assert.match(styleText, /\.antigravity-orch-route-btn:disabled\s*\{\s*opacity:1;\s*cursor:not-allowed;\s*color:var\(--dsw-alias-label-secondary\)/);
      assert.match(styleText, /\.antigravity-orch-route-btn\[data-active="true"\]:disabled\s*\{\s*opacity:1;\s*cursor:not-allowed;\s*color:var\(--dsw-alias-label-primary\)/);
      const idleSpans = findElements(idleTree, 'span');
      assert.ok(idleSpans.some((s) => s.props?.className === 'antigravity-orch-provider-tag' && collectText(s) === 'workbuddy'));
      assert.ok(idleSpans.some((s) => s.props?.className === 'antigravity-orch-model-name' && collectText(s) === 'gemini-4-carbon'));
      assert.ok(idleSpans.some((s) => s.props?.className === 'antigravity-orch-effort-tag' && collectText(s) === 'High'));

      // 2. Click Executor route pill -> opens model card WITHOUT initial effort submenu -> direct click selects default effort
      const idleButtons = findElements(idleTree, 'button');
      const executorTrigger = idleButtons.find((b) => b.props?.['data-role'] === 'executor');
      assert.ok(executorTrigger && !executorTrigger.props.disabled);
      assert.match(executorTrigger.props.title, /workbuddy\/gemini-4-carbon@high/);
      executorTrigger.props.onClick({});
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(catalogCalls, 1);

      const openExecutorTree = renderDock(false);
      assert.equal(
        findElements(openExecutorTree, 'div').find((d) => d.props?.className === 'antigravity-orch-subpopover'),
        undefined,
        'Opening route pill must not pre-open reasoning effort subpopover',
      );
      const flashBtn = findElements(openExecutorTree, 'button')
        .find((b) => b.props?.['data-model'] === 'deepseek-v4.1-flash');
      assert.ok(flashBtn, 'Model picker should list deepseek-v4.1-flash');
      flashBtn.props.onClick();
      await new Promise((r) => setTimeout(r, 15));
      assert.deepEqual(executedRemote, [
        ['dock-picker-sess', '/orchestrator set executor workbuddy/deepseek-v4.1-flash@low'],
      ]);
      const closedAfterDirect = renderDock(false);
      assert.equal(
        findElements(closedAfterDirect, 'div').find((d) => d.props?.className === 'antigravity-orch-menu-shell'),
        undefined,
      );

      // 3. Re-open Executor picker, hover deepseek-v4.1-flash -> effort subpopover aligns vertically with hovered row, then click high
      const reopenedExecTrigger = findElements(closedAfterDirect, 'button').find((b) => b.props?.['data-role'] === 'executor');
      reopenedExecTrigger.props.onClick({});
      await new Promise((r) => setTimeout(r, 15));
      const reopenedTree = renderDock(false);
      const mainPopoverEl = findElements(reopenedTree, 'div').find((d) => d.props?.className === 'antigravity-orch-popover');
      assert.ok(mainPopoverEl?.props?.ref);
      mainPopoverEl.props.ref.current = { getBoundingClientRect: () => ({ top: 200 }) };
      const flashHoverBtn = findElements(reopenedTree, 'button')
        .find((b) => b.props?.['data-model'] === 'deepseek-v4.1-flash');
      flashHoverBtn.props.onMouseEnter({ currentTarget: { getBoundingClientRect: () => ({ top: 295 }) } });

      const withEffortsTree = renderDock(false);
      const submenu = findElements(withEffortsTree, 'div').find((d) => d.props?.className === 'antigravity-orch-subpopover');
      assert.ok(submenu, 'Hovering a reasoning model should open the sibling reasoning effort flyout card');
      assert.equal(submenu.props?.style?.top, '90px');
      const highEffortBtn = findElements(submenu, 'button')
        .find((b) => b.props?.['data-effort'] === 'high');
      assert.ok(highEffortBtn, 'Flyout submenu should render reasoning effort items');
      highEffortBtn.props.onClick();
      await new Promise((r) => setTimeout(r, 15));
      assert.deepEqual(executedRemote.at(-1), [
        'dock-picker-sess',
        '/orchestrator set executor workbuddy/deepseek-v4.1-flash@high',
      ]);

      // 4. Hovering a reasoning model and leaving menu shell clears the effort subpopover
      const triggerBeforeLeave = findElements(renderDock(false), 'button').find((b) => b.props?.['data-role'] === 'executor');
      triggerBeforeLeave.props.onClick({});
      await new Promise((r) => setTimeout(r, 15));
      const hoverStartTree = renderDock(false);
      const popForLeave = findElements(hoverStartTree, 'div').find((d) => d.props?.className === 'antigravity-orch-popover');
      popForLeave.props.ref.current = { getBoundingClientRect: () => ({ top: 200 }) };
      findElements(hoverStartTree, 'button')
        .find((b) => b.props?.['data-model'] === 'deepseek-v4.1-flash')
        .props.onMouseEnter({ currentTarget: { getBoundingClientRect: () => ({ top: 295 }) } });
      const hoveredTree = renderDock(false);
      assert.ok(findElements(hoveredTree, 'div').find((d) => d.props?.className === 'antigravity-orch-subpopover'));
      const shellEl = findElements(hoveredTree, 'div').find((d) => d.props?.className === 'antigravity-orch-menu-shell');
      shellEl.props.onMouseLeave();
      const leftTree = renderDock(false);
      assert.equal(
        findElements(leftTree, 'div').find((d) => d.props?.className === 'antigravity-orch-subpopover'),
        undefined,
      );

      // 5. Open Planner route button -> click model without reasoning (deepseek-pro) -> dispatches directly
      const plannerTrigger = findElements(leftTree, 'button').find((b) => b.props?.['data-role'] === 'planner');
      plannerTrigger.props.onClick({});
      await new Promise((r) => setTimeout(r, 15));
      const openPlannerTree = renderDock(false);
      const proBtn = findElements(openPlannerTree, 'button').find((b) => b.props?.['data-model'] === 'deepseek-pro');
      assert.ok(proBtn, 'Model picker should list deepseek-pro');
      proBtn.props.onClick();
      await new Promise((r) => setTimeout(r, 15));
      assert.deepEqual(executedRemote.at(-1), [
        'dock-picker-sess',
        '/orchestrator set planner deepseek-official/deepseek-pro',
      ]);

      // Switching presets must not leave an open picker in a retained dock.
      const openPicker = findElements(renderDock(false), 'button').find((b) => b.props?.['data-role'] === 'planner');
      openPicker.props.onClick({});
      const hasPicker = (tree) => findElements(tree, 'div').some((el) => el.props?.className === 'antigravity-orch-menu-shell');
      assert.equal(hasPicker(renderDock(false)), true);
      const hookCounts = [stateCursor, refCursor, effects.length];
      assert.equal(hasPicker(renderDock(false, 'antigravity', 'other-session')), false);
      assert.equal(renderDock(false, 'standard'), null);
      assert.deepEqual([stateCursor, refCursor, effects.length], hookCounts);
      const cleanups = effects.map((effect) => effect());
      assert.equal(hasPicker(renderDock(false)), false);
      for (const cleanup of cleanups) cleanup?.();

      // 6. While running, route triggers stay visible & click-disabled
      const runningTree = renderDock(true);
      const runningBtns = findElements(runningTree, 'button');
      const runPlanner = runningBtns.find((b) => b.props?.['data-role'] === 'planner');
      const runExecutor = runningBtns.find((b) => b.props?.['data-role'] === 'executor');
      assert.equal(runPlanner?.props?.disabled, true);
      assert.equal(runExecutor?.props?.disabled, true);
    } finally {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
    }
  } finally {
    await h.cleanup();
  }
});

test('20. edit-fail oscillation triggers friction hand-back without false positives on clean edits', async () => {
  const h = await createOrchestratorHarness();
  try {
    const { session, agent } = await h.registerAgent('oscillation-sess');
    await h.runCommand(agent, '/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low');

    // (a) Normal 3 consecutive edits without failures must NOT trigger friction
    await h.callOrchestratorTool('orchestrator_handoff_to_executor', { plan: 'Implement feature cleanly' }, agent);
    for (let i = 1; i <= 3; i += 1) {
      const ed = await h.dispatchPostExecute(
        { name: 'edit_file', arguments: { Path: `src/clean-${i}.js` }, agent },
        { isError: false, value: { path: `src/clean-${i}.js`, replacements: 1 }, content: [{ type: 'text', text: 'ok' }] },
      );
      assert.equal(ed.additionalContexts, undefined);
    }
    assert.equal(h.readState(session).phase, 'executing');

    // (b) Clean shell pass resets prior single edit->fail cycle so next edit->fail does NOT false-trigger
    await h.dispatchPostExecute(
      { name: 'run_command', arguments: { command: 'npm test' }, agent },
      { isError: false, value: { exitCode: 1 }, content: [{ type: 'text', text: 'Command exited with code 1.' }] },
    );
    assert.equal(h.readState(session).phase, 'executing');

    await h.dispatchPostExecute(
      { name: 'edit_file', arguments: { Path: 'src/osc.js' }, agent },
      { isError: false, value: { path: 'src/osc.js', replacements: 1 }, content: [{ type: 'text', text: 'ok' }] },
    );
    await h.dispatchPostExecute(
      { name: 'run_command', arguments: { command: 'npm test' }, agent },
      { isError: false, value: { exitCode: 0 }, content: [{ type: 'text', text: 'Command exited with code 0.' }] },
    );
    assert.equal(h.readState(session).phase, 'executing');

    // (c) Two consecutive edit -> fail oscillation cycles trigger friction hand-back to planner
    await h.dispatchPostExecute(
      { name: 'edit_file', arguments: { Path: 'src/osc.js' }, agent },
      { isError: false, value: { path: 'src/osc.js', replacements: 1 }, content: [{ type: 'text', text: 'ok' }] },
    );
    const failCycle1 = await h.dispatchPostExecute(
      { name: 'run_command', arguments: { command: 'npm test' }, agent },
      { isError: false, value: { exitCode: 1 }, content: [{ type: 'text', text: 'Command exited with code 1.' }] },
    );
    assert.equal(failCycle1.additionalContexts, undefined);
    assert.equal(h.readState(session).phase, 'executing');

    await h.dispatchPostExecute(
      { name: 'edit_file', arguments: { Path: 'src/osc.js' }, agent },
      { isError: false, value: { path: 'src/osc.js', replacements: 1 }, content: [{ type: 'text', text: 'ok' }] },
    );
    const failCycle2 = await h.dispatchPostExecute(
      { name: 'run_command', arguments: { command: 'npm test' }, agent },
      { isError: false, value: { exitCode: 1 }, content: [{ type: 'text', text: 'Command exited with code 1.' }] },
    );
    assert.equal(failCycle2.additionalContexts.length, 1);
    assert.match(failCycle2.additionalContexts[0].content[0].text, /edit-fail oscillation \(2 cycles/);
    assert.match(failCycle2.additionalContexts[0].content[0].text, /src\/osc\.js/);
    assert.deepEqual(agent.model.current(), PLANNER_ROUTE);
    assert.equal(h.readState(session).phase, 'planning');
  } finally {
    await h.cleanup();
  }
});

test('21. stale saved/session routes cascade through 3-level fallback, auto-clean defaults, and guard transitions while explicit CLI typos still fail', async () => {
  const storageDir = join(tempRoot, 'stale-fallback-storage');
  const h = await createOrchestratorHarness({ withHostIndex: true, storageDir });
  try {
    const domain = h.app.storageDomain.get(STORAGE_DOMAIN_NAME);
    const { session, agent } = await h.registerAgent('stale-sess', PLANNER_ROUTE);

    // Explicit CLI typo must still fail loudly (never silent fallback)
    const explicitTypo = await h.runCommand(agent, '/orchestrator on workbuddy/does-not-exist');
    assert.equal(explicitTypo.result.kind, 'error');
    assert.match(explicitTypo.result.text, /Unknown model route/);

    // Level 1: invalid reasoningEffort on saved default keeps the model, drops effort, and updates saved default
    await writeOrchestratorDefaults(domain, {
      planner: { provider: 'workbuddy', model: 'gemini-4-carbon', reasoningEffort: 'ultra' },
      executor: EXECUTOR_ROUTE,
    });
    const effortFallback = await h.runCommand(agent, '/orchestrator on');
    assert.equal(effortFallback.result.kind, 'success');
    assert.match(effortFallback.result.text, /Warning:.*downgraded to workbuddy\/gemini-4-carbon/);
    assert.deepEqual(readOrchestratorDefaults(domain).planner, { provider: 'workbuddy', model: 'gemini-4-carbon' });
    assert.deepEqual(h.readState(session).planner, { provider: 'workbuddy', model: 'gemini-4-carbon' });

    // Level 3: completely deleted saved route falls back to currentRoute, clears stale saved default, and warns
    const { session: sess2, agent: agent2 } = await h.registerAgent('stale-sess-2', ALT_ROUTE);
    await writeOrchestratorDefaults(domain, {
      planner: { provider: 'deleted-relay', model: 'gone-model', reasoningEffort: 'high' },
      executor: EXECUTOR_ROUTE,
    });
    const modelFallback = await h.runCommand(agent2, '/orchestrator on');
    assert.equal(modelFallback.result.kind, 'success');
    assert.match(modelFallback.result.text, /Warning: Planner route deleted-relay\/gone-model@high is unavailable; fell back to current model deepseek-official\/deepseek-pro/);
    assert.equal(readOrchestratorDefaults(domain).planner, undefined, 'Stale saved planner should be cleared');
    assert.deepEqual(readOrchestratorDefaults(domain).executor, EXECUTOR_ROUTE, 'Valid saved executor stays intact');
    assert.deepEqual(h.readState(sess2).planner, ALT_ROUTE);
    assert.deepEqual(h.readState(sess2).executor, EXECUTOR_ROUTE);

    // Level 2 & mid-session guard: stale session route falls back to valid saved default or currentRoute on /orchestrator phase & handoff
    appendPluginRecord(sess2, ORCHESTRATOR_EVENTS.config, {
      executor: { provider: 'deleted-relay', model: 'gone-exec' },
    });
    const phaseSafe = await h.runCommand(agent2, '/orchestrator phase executing');
    assert.equal(phaseSafe.result.kind, 'success');
    assert.deepEqual(agent2.model.current(), EXECUTOR_ROUTE, 'Stale session executor fell back to valid saved EXECUTOR_ROUTE');
    assert.match(phaseSafe.result.text, /Warning:/);
  } finally {
    await h.cleanup();
  }
});

test('22. host /api/dsh-antigravity/defaults RPC reads, detects stale models, validates updates, and resets defaults', async () => {
  const storageDir = join(tempRoot, 'defaults-rpc-storage');
  const h = await createOrchestratorHarness({ withHostIndex: true, storageDir });
  try {
    const route = h.fetchRoutes.get('/api/dsh-antigravity/defaults');
    assert.ok(route, 'index.js should register /api/dsh-antigravity/defaults');

    const callRpc = async (method, body) => (await route.fetch({
      method,
      json: async () => body,
      signal: new AbortController().signal,
    })).json();

    // 1. Factory GET
    const initial = await callRpc('GET');
    assert.equal(initial.ok, true);
    assert.deepEqual(initial.value.compaction, { compactThresholdTokens: 375000, compactThresholdRatio: 0.6 });
    assert.equal(initial.value.orchestrator.autoReview, true);
    assert.equal(initial.value.orchestrator.frictionThreshold, 2);
    assert.equal(initial.value.swarm.defaultWorktree, false);
    assert.equal(initial.value.swarm.maxWorkers, 8);
    assert.equal(initial.value.swarm.approvalPolicy, 'delegate-root');
    assert.deepEqual(initial.value.stale, { planner: false, executor: false });

    // 2. Partial POST update across all 3 groups + stale detection on deleted route
    const updated = await callRpc('POST', {
      compaction: { compactThresholdTokens: 300000, compactThresholdRatio: 0.5 },
      orchestrator: {
        planner: { provider: 'removed', model: 'ghost' },
        executor: EXECUTOR_ROUTE,
        autoReview: false,
        frictionThreshold: 4,
      },
      swarm: { defaultWorktree: true, maxWorkers: 6, approvalPolicy: 'auto-read' },
    });
    assert.equal(updated.ok, true);
    assert.deepEqual(updated.value.compaction, { compactThresholdTokens: 300000, compactThresholdRatio: 0.5 });
    assert.equal(updated.value.orchestrator.autoReview, false);
    assert.equal(updated.value.orchestrator.frictionThreshold, 4);
    assert.equal(updated.value.swarm.defaultWorktree, true);
    assert.equal(updated.value.swarm.maxWorkers, 6);
    assert.equal(updated.value.swarm.approvalPolicy, 'auto-read');
    assert.deepEqual(updated.value.stale, { planner: true, executor: false });

    // 3. Invalid bounds rejected cleanly
    const badFriction = await callRpc('POST', { orchestrator: { frictionThreshold: 99 } });
    assert.equal(badFriction.ok, false);
    const badWorkers = await callRpc('POST', { swarm: { maxWorkers: 0 } });
    assert.equal(badWorkers.ok, false);
    const badPolicy = await callRpc('POST', { swarm: { approvalPolicy: 'yolo' } });
    assert.equal(badPolicy.ok, false);

    // 4. Reset restores all factory defaults
    const resetRes = await callRpc('POST', { reset: true });
    assert.equal(resetRes.ok, true);
    assert.deepEqual(resetRes.value.compaction, { compactThresholdTokens: 375000, compactThresholdRatio: 0.6 });
    assert.equal(resetRes.value.orchestrator.planner, null);
    assert.equal(resetRes.value.orchestrator.executor, null);
    assert.equal(resetRes.value.orchestrator.autoReview, true);
    assert.equal(resetRes.value.orchestrator.frictionThreshold, 2);
    assert.equal(resetRes.value.swarm.defaultWorktree, false);
    assert.equal(resetRes.value.swarm.maxWorkers, 8);
    assert.equal(resetRes.value.swarm.approvalPolicy, 'delegate-root');
    assert.deepEqual(resetRes.value.stale, { planner: false, executor: false });
  } finally {
    await h.cleanup();
  }
});
