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

const INACTIVE_FIBER_STATES = new Set([3, 4, 5]);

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
          const agent = sessionId ? agents?.get?.(sessionId) : undefined;
          if (!agent || (typeof agents?.rootOf === 'function' && agents.rootOf(sessionId) && agents.rootOf(sessionId) !== agent)) {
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

      return undefined;
    });
  }

  if (readyTasks.length > 0) {
    await Promise.all(readyTasks);
  }
}
