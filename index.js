import { resolveHostModule } from './adapters.js';
import {
  STORAGE_DOMAIN_NAME,
  acquireDefaultsDomain,
  readCompactionDefaults,
  readOrchestratorDefaults,
  readSwarmDefaults,
  resetAllDefaults,
  validateRoute,
  writeCompactionDefaults,
  writeOrchestratorDefaults,
  writeSwarmDefaults,
} from './llm-routes.js';
import {
  DEFAULT_COMPACT_RATIO,
  DEFAULT_COMPACT_TOKENS,
  MAX_ORCHESTRATOR_COMPACT_RATIO,
  MAX_ORCHESTRATOR_COMPACT_TOKENS,
  MIN_ORCHESTRATOR_COMPACT_RATIO,
  MIN_ORCHESTRATOR_COMPACT_TOKENS,
  createOrchestratorProjection,
  createSwarmProjection,
  executeAntigravityCommand,
  listAntigravityCommands,
  normalizeRoute,
} from './projections.js';

export const name = 'antigravity-client';
export const inject = [];

// Cordis FiberState values for unloading / disposed / failed (avoid lifecycle races on shutdown).
const FIBER_STATE_UNLOADING = 3;
const FIBER_STATE_DISPOSED = 4;
const FIBER_STATE_FAILED = 5;
const INACTIVE_FIBER_STATES = new Set([
  FIBER_STATE_UNLOADING,
  FIBER_STATE_DISPOSED,
  FIBER_STATE_FAILED,
]);

function jsonNoStore(payload) {
  return Response.json(payload, { headers: { 'cache-control': 'no-store' } });
}

const FACTORY_DEFAULTS = Object.freeze({
  compaction: Object.freeze({
    compactThresholdTokens: DEFAULT_COMPACT_TOKENS,
    compactThresholdRatio: DEFAULT_COMPACT_RATIO,
  }),
  orchestrator: Object.freeze({
    planner: null,
    executor: null,
    autoReview: true,
    frictionThreshold: 2,
  }),
  swarm: Object.freeze({
    defaultWorktree: false,
    maxWorkers: 8,
    approvalPolicy: 'delegate-root',
  }),
});

const VALID_APPROVAL_POLICIES = new Set(['delegate-root', 'auto-read', 'strict']);

function validateRouteInput(raw, label) {
  if (raw === null) return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${label} must be a route object or null.`);
  }
  return normalizeRoute(raw);
}

async function isRouteStale(llm, route, signal) {
  if (!route || !llm) return false;
  try {
    await validateRoute(llm, route, signal);
    return false;
  } catch {
    return true;
  }
}

async function buildDefaultsSnapshot(cCtx, domain, signal) {
  const compaction = readCompactionDefaults(domain);
  const rawOrch = readOrchestratorDefaults(domain);
  const rawSwarm = readSwarmDefaults(domain);
  const orchestrator = {
    planner: rawOrch.planner ?? null,
    executor: rawOrch.executor ?? null,
    autoReview: rawOrch.autoReview ?? FACTORY_DEFAULTS.orchestrator.autoReview,
    frictionThreshold: rawOrch.frictionThreshold ?? FACTORY_DEFAULTS.orchestrator.frictionThreshold,
  };
  const swarm = {
    defaultWorktree: rawSwarm.defaultWorktree ?? FACTORY_DEFAULTS.swarm.defaultWorktree,
    maxWorkers: rawSwarm.maxWorkers ?? FACTORY_DEFAULTS.swarm.maxWorkers,
    approvalPolicy: rawSwarm.approvalPolicy ?? FACTORY_DEFAULTS.swarm.approvalPolicy,
  };
  const llm = cCtx.get?.('llm');
  const [plannerStale, executorStale] = await Promise.all([
    isRouteStale(llm, orchestrator.planner, signal),
    isRouteStale(llm, orchestrator.executor, signal),
  ]);
  return {
    compaction,
    orchestrator,
    swarm,
    stale: { planner: plannerStale, executor: executorStale },
    factoryDefaults: FACTORY_DEFAULTS,
  };
}

async function resolveScopeChainOf(ctx) {
  try {
    const scopeMod = await resolveHostModule(ctx, '@deepseek-ai/dsh-scope');
    return typeof scopeMod?.scopeChainOf === 'function' ? scopeMod.scopeChainOf : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Register shared host-plane projections (for cold historical replay), open
 * the shared orchestration defaults domain, and mount the Host HTTP command
 * routes consumed by the client slash menu and dock controls.
 * Keeps `inject = []` so minimal environments remain unaffected.
 * @param ctx - Host Cordis plugin context.
 */
export async function apply(ctx) {
  let zodPromise;
  const loadZod = () => (zodPromise ??= resolveHostModule(ctx, 'zod'));
  let scopeChainPromise;
  const loadScopeChainOf = () => (scopeChainPromise ??= resolveScopeChainOf(ctx));
  const readyTasks = [];

  if (typeof ctx.inject === 'function') {
    const hasProjections = Boolean(ctx.get?.('sessionProjections'));
    let resolveProjReady;
    const projReady = hasProjections ? new Promise((resolve) => { resolveProjReady = resolve; }) : null;
    ctx.inject(['sessionProjections'], (pCtx) => {
      (async () => {
        try {
          const { z: zod } = await loadZod();
          if (INACTIVE_FIBER_STATES.has(pCtx.fiber?.state)) return;
          await pCtx.sessionProjections.register(createOrchestratorProjection(zod));
          await pCtx.sessionProjections.register(createSwarmProjection(zod));
        } catch (error) {
          pCtx.logger?.warn?.(`antigravity-client: failed to register session projections: ${String(error)}`);
        } finally {
          resolveProjReady?.();
        }
      })();
      return undefined;
    });
    if (projReady) readyTasks.push(projReady);

    const hasStorageDomain = Boolean(ctx.get?.('storageDomain'));
    let resolveDomainReady;
    const domainReady = hasStorageDomain ? new Promise((resolve) => { resolveDomainReady = resolve; }) : null;
    ctx.inject(['storageDomain'], (sCtx) => {
      (async () => {
        try {
          const { z: zod } = await loadZod();
          if (INACTIVE_FIBER_STATES.has(sCtx.fiber?.state)) return;
          await acquireDefaultsDomain(sCtx, zod);
        } catch (error) {
          sCtx.logger?.warn?.(`antigravity-client: failed to open defaults storage domain: ${String(error)}`);
        } finally {
          resolveDomainReady?.();
        }
      })();
      return undefined;
    });
    if (domainReady) readyTasks.push(domainReady);

    if (projReady || domainReady) {
      ctx.effect?.(() => () => {
        resolveProjReady?.();
        resolveDomainReady?.();
      }, 'antigravity-client: release init gates on dispose');
    }

    ctx.inject(['connection'], (cCtx) => {
      const registerFetch = cCtx.connection?.fetch?.register?.bind(cCtx.connection.fetch);
      if (typeof registerFetch !== 'function') return undefined;

      cCtx.effect(() => registerFetch({
        path: '/api/dsh-antigravity/commands',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          let body = {};
          try {
            body = await request.json();
          } catch {
            body = {};
          }
          const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
          const agents = cCtx.get?.('agents');
          const subagents = cCtx.get?.('subagents');
          const agent = sessionId ? agents?.get?.(sessionId) : undefined;
          const isSubagent = Boolean(
            agent && (
              agent.session?.header?.origin === 'subagent'
              || (typeof subagents?.rootOf === 'function' && (() => {
                try { return subagents.rootOf(agent) !== agent; } catch { return false; }
              })())
            ),
          );
          if (!agent || isSubagent) {
            return jsonNoStore({ ok: true, value: { commands: [] } });
          }
          const scopeChainOf = await loadScopeChainOf();
          return jsonNoStore({ ok: true, value: { commands: listAntigravityCommands(agent, scopeChainOf) } });
        },
      }), 'antigravity: /api/dsh-antigravity/commands route');

      cCtx.effect(() => registerFetch({
        path: '/api/dsh-antigravity/command',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          let body = {};
          try {
            body = await request.json();
          } catch {
            return jsonNoStore({ ok: false, error: { code: 'antigravity/bad-request', message: 'Invalid JSON request body.' } });
          }
          const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
          const line = typeof body?.line === 'string' ? body.line : '';
          const agents = cCtx.get?.('agents');
          const agent = sessionId ? agents?.get?.(sessionId) : undefined;
          if (!agent) {
            return jsonNoStore({ ok: false, error: { code: 'antigravity/no-agent', message: 'Session agent is not active.' } });
          }
          const scopeChainOf = await loadScopeChainOf();
          const execution = await executeAntigravityCommand(agent, line, request.signal, scopeChainOf);
          if (!execution) {
            return jsonNoStore({ ok: false, error: { code: 'antigravity/unknown-command', message: 'Command is unavailable in this session.' } });
          }
          return jsonNoStore({ ok: true, value: execution });
        },
      }), 'antigravity: /api/dsh-antigravity/command route');

      cCtx.effect(() => registerFetch({
        path: '/api/dsh-antigravity/models',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          const llm = cCtx.get?.('llm');
          if (!llm || typeof llm.listProviders !== 'function') {
            return jsonNoStore({ ok: true, value: { groups: [] } });
          }
          let providers = [];
          try {
            providers = llm.listProviders() ?? [];
          } catch {
            return jsonNoStore({ ok: true, value: { groups: [] } });
          }
          const groups = [];
          for (const provider of providers) {
            if (!provider?.id) continue;
            try {
              const rawModels = typeof llm.listModels === 'function'
                ? await llm.listModels(provider.id, request.signal)
                : [];
              const models = [];
              for (const model of Array.isArray(rawModels) ? rawModels : []) {
                if (!model?.id) continue;
                let reasoning;
                if (typeof llm.resolveModelInfo === 'function') {
                  try {
                    const resolved = await llm.resolveModelInfo(provider.id, model.id, request.signal);
                    if (resolved?.reasoning && Array.isArray(resolved.reasoning.efforts) && resolved.reasoning.efforts.length > 0) {
                      reasoning = {
                        efforts: resolved.reasoning.efforts.map((effort) => ({
                          id: effort.id,
                          name: effort.name || effort.id,
                          ...(effort.description !== undefined ? { description: effort.description } : {}),
                        })),
                        ...(resolved.reasoning.defaultEffort !== undefined ? { defaultEffort: resolved.reasoning.defaultEffort } : {}),
                      };
                    }
                  } catch {
                    // Best-effort reasoning discovery; omit reasoning if unsupported or unavailable.
                  }
                }
                models.push({
                  id: model.id,
                  name: model.name || model.id,
                  ...(model.description !== undefined ? { description: model.description } : {}),
                  ...(reasoning !== undefined ? { reasoning } : {}),
                });
              }
              if (models.length > 0) {
                groups.push({
                  id: provider.id,
                  name: provider.name || provider.id,
                  models,
                });
              }
            } catch {
              // Skip providers that fail to list without failing the remaining groups.
            }
          }
          return jsonNoStore({ ok: true, value: { groups } });
        },
      }), 'antigravity: /api/dsh-antigravity/models route');

      cCtx.effect(() => registerFetch({
        path: '/api/dsh-antigravity/defaults',
        methods: ['GET', 'POST', 'PATCH', 'DELETE'],
        requestBody: 'buffered',
        fetch: async (request) => {
          const resolveDomain = async () => {
            const storageDomain = cCtx.get?.('storageDomain');
            const existing = storageDomain?.get?.(STORAGE_DOMAIN_NAME);
            if (existing) return existing;
            if (!storageDomain) return null;
            const { z: zod } = await loadZod();
            const { domain } = await acquireDefaultsDomain(cCtx, zod);
            return domain;
          };

          const method = String(request?.method ?? 'GET').toUpperCase();
          try {
            const domain = await resolveDomain();
            if (method === 'GET') {
              return jsonNoStore({ ok: true, value: await buildDefaultsSnapshot(cCtx, domain, request.signal) });
            }
            if (method === 'DELETE') {
              await resetAllDefaults(domain);
              return jsonNoStore({ ok: true, value: await buildDefaultsSnapshot(cCtx, domain, request.signal) });
            }

            let body = {};
            try {
              body = await request.json();
            } catch {
              return jsonNoStore({ ok: false, error: { code: 'antigravity/bad-request', message: 'Invalid JSON request body.' } });
            }
            if (!body || typeof body !== 'object' || Array.isArray(body)) {
              return jsonNoStore({ ok: false, error: { code: 'antigravity/bad-request', message: 'Request body must be a JSON object.' } });
            }

            if (body.reset === true || body.action === 'reset') {
              await resetAllDefaults(domain);
              return jsonNoStore({ ok: true, value: await buildDefaultsSnapshot(cCtx, domain, request.signal) });
            }

            if (body.compaction !== undefined) {
              const comp = body.compaction;
              if (!comp || typeof comp !== 'object' || Array.isArray(comp)) {
                throw new Error('compaction must be an object.');
              }
              const patch = {};
              if (comp.compactThresholdTokens !== undefined) {
                const v = comp.compactThresholdTokens;
                if (v !== null && (!Number.isInteger(v) || v < MIN_ORCHESTRATOR_COMPACT_TOKENS || v > MAX_ORCHESTRATOR_COMPACT_TOKENS)) {
                  throw new Error(`compactThresholdTokens must be null or an integer between ${MIN_ORCHESTRATOR_COMPACT_TOKENS} and ${MAX_ORCHESTRATOR_COMPACT_TOKENS}.`);
                }
                patch.compactThresholdTokens = v;
              }
              if (comp.compactThresholdRatio !== undefined) {
                const v = comp.compactThresholdRatio;
                if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < MIN_ORCHESTRATOR_COMPACT_RATIO || v > MAX_ORCHESTRATOR_COMPACT_RATIO)) {
                  throw new Error(`compactThresholdRatio must be null or a number between ${MIN_ORCHESTRATOR_COMPACT_RATIO} and ${MAX_ORCHESTRATOR_COMPACT_RATIO}.`);
                }
                patch.compactThresholdRatio = v === null ? null : Math.round(v * 10000) / 10000;
              }
              await writeCompactionDefaults(domain, patch);
            }

            if (body.orchestrator !== undefined) {
              const orch = body.orchestrator;
              if (!orch || typeof orch !== 'object' || Array.isArray(orch)) {
                throw new Error('orchestrator must be an object.');
              }
              const patch = {};
              if (orch.planner !== undefined) patch.planner = validateRouteInput(orch.planner, 'orchestrator.planner');
              if (orch.executor !== undefined) patch.executor = validateRouteInput(orch.executor, 'orchestrator.executor');
              if (orch.autoReview !== undefined) {
                if (typeof orch.autoReview !== 'boolean') throw new Error('orchestrator.autoReview must be a boolean.');
                patch.autoReview = orch.autoReview;
              }
              if (orch.frictionThreshold !== undefined) {
                if (!Number.isInteger(orch.frictionThreshold) || orch.frictionThreshold < 1 || orch.frictionThreshold > 10) {
                  throw new Error('orchestrator.frictionThreshold must be an integer between 1 and 10.');
                }
                patch.frictionThreshold = orch.frictionThreshold;
              }
              await writeOrchestratorDefaults(domain, patch);
            }

            if (body.swarm !== undefined) {
              const sw = body.swarm;
              if (!sw || typeof sw !== 'object' || Array.isArray(sw)) {
                throw new Error('swarm must be an object.');
              }
              const patch = {};
              if (sw.defaultWorktree !== undefined) {
                if (typeof sw.defaultWorktree !== 'boolean') throw new Error('swarm.defaultWorktree must be a boolean.');
                patch.defaultWorktree = sw.defaultWorktree;
              }
              if (sw.maxWorkers !== undefined) {
                if (!Number.isInteger(sw.maxWorkers) || sw.maxWorkers < 1 || sw.maxWorkers > 16) {
                  throw new Error('swarm.maxWorkers must be an integer between 1 and 16.');
                }
                patch.maxWorkers = sw.maxWorkers;
              }
              if (sw.approvalPolicy !== undefined) {
                if (!VALID_APPROVAL_POLICIES.has(sw.approvalPolicy)) {
                  throw new Error('swarm.approvalPolicy must be delegate-root, auto-read, or strict.');
                }
                patch.approvalPolicy = sw.approvalPolicy;
              }
              await writeSwarmDefaults(domain, patch);
            }

            return jsonNoStore({ ok: true, value: await buildDefaultsSnapshot(cCtx, domain, request.signal) });
          } catch (error) {
            return jsonNoStore({
              ok: false,
              error: { code: 'antigravity/invalid-defaults', message: error instanceof Error ? error.message : String(error) },
            });
          }
        },
      }), 'antigravity: /api/dsh-antigravity/defaults route');

      return undefined;
    });
  }

  if (readyTasks.length > 0) {
    await Promise.all(readyTasks);
  }
}
