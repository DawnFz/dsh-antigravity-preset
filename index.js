import { resolveHostModule } from './adapters.js';
import { acquireDefaultsDomain } from './llm-routes.js';
import {
  createOrchestratorProjection,
  createSwarmProjection,
  executeAntigravityCommand,
  listAntigravityCommands,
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
    let projTask;
    ctx.inject(['sessionProjections'], (pCtx) => {
      projTask = (async () => {
        try {
          const { z: zod } = await loadZod();
          if (INACTIVE_FIBER_STATES.has(pCtx.fiber?.state)) return;
          await pCtx.sessionProjections.register(createOrchestratorProjection(zod));
          await pCtx.sessionProjections.register(createSwarmProjection(zod));
        } catch (error) {
          pCtx.logger?.warn?.(`antigravity-client: failed to register session projections: ${String(error)}`);
        }
      })();
      return undefined;
    });
    if (hasProjections && projTask) readyTasks.push(projTask);

    const hasStorageDomain = Boolean(ctx.get?.('storageDomain'));
    let domainTask;
    ctx.inject(['storageDomain'], (sCtx) => {
      domainTask = (async () => {
        try {
          const { z: zod } = await loadZod();
          if (INACTIVE_FIBER_STATES.has(sCtx.fiber?.state)) return;
          await acquireDefaultsDomain(sCtx, zod);
        } catch (error) {
          sCtx.logger?.warn?.(`antigravity-client: failed to open defaults storage domain: ${String(error)}`);
        }
      })();
      return undefined;
    });
    if (hasStorageDomain && domainTask) readyTasks.push(domainTask);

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

      return undefined;
    });
  }

  if (readyTasks.length > 0) {
    await Promise.all(readyTasks);
  }
}
