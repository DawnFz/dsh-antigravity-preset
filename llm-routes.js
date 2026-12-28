/**
 * LLM route parsing, live adapter validation, discovery formatting, and
 * persistent orchestration defaults via `@deepseek-ai/dsh-storage-domain`.
 * @module dsh-antigravity-preset/llm-routes
 */

import { resolveHostModule } from './adapters.js';
import {
  DEFAULT_COMPACT_RATIO,
  DEFAULT_COMPACT_TOKENS,
  MAX_ORCHESTRATOR_COMPACT_RATIO,
  MAX_ORCHESTRATOR_COMPACT_TOKENS,
  MIN_ORCHESTRATOR_COMPACT_RATIO,
  MIN_ORCHESTRATOR_COMPACT_TOKENS,
  normalizeRoute,
} from './projections.js';

export const STORAGE_DOMAIN_NAME = 'antigravity_orchestration';
export const DEFAULTS_TABLE = 'defaults';
export const COMPACTION_DEFAULTS_KEY = 'compaction';
export const ORCHESTRATOR_DEFAULTS_KEY = 'orchestrator';
export const SWARM_DEFAULTS_KEY = 'swarm';

const pendingOpens = new WeakMap();

/**
 * Build the schema-validated domain specification for Antigravity defaults.
 * Domain and table names satisfy DSH `UNIT_NAME_RE` (`/^[a-z][a-z0-9_]*$/`).
 * @param zod - `z` exported by host `zod`.
 * @param storageDomainMod - `{ defineDomain, domainTable }` from `@deepseek-ai/dsh-storage-domain`.
 * @returns domain specification passed to `ctx.storageDomain.open()`.
 */
export function createStorageDomainSpec(zod, { defineDomain, domainTable }) {
  const routeSchema = zod.object({
    provider: zod.string().min(1),
    model: zod.string().min(1),
    reasoningEffort: zod.string().min(1).optional(),
  }).strict();

  const defaultsRecordSchema = zod.object({
    planner: routeSchema.optional(),
    executor: routeSchema.optional(),
    autoReview: zod.boolean().optional(),
    frictionThreshold: zod.number().int().min(1).max(10).optional(),
    compactThresholdTokens: zod.number().int()
      .min(MIN_ORCHESTRATOR_COMPACT_TOKENS)
      .max(MAX_ORCHESTRATOR_COMPACT_TOKENS)
      .nullable()
      .optional(),
    compactThresholdRatio: zod.number()
      .min(MIN_ORCHESTRATOR_COMPACT_RATIO)
      .max(MAX_ORCHESTRATOR_COMPACT_RATIO)
      .nullable()
      .optional(),
    defaultWorktree: zod.boolean().optional(),
    maxWorkers: zod.number().int().min(1).max(16).optional(),
    approvalPolicy: zod.enum(['delegate-root', 'auto-read', 'strict']).optional(),
  }).strict();

  return defineDomain({
    name: STORAGE_DOMAIN_NAME,
    version: 1,
    invalidRecords: 'backup-and-skip',
    tables: {
      [DEFAULTS_TABLE]: domainTable(defaultsRecordSchema),
    },
  });
}

/**
 * Acquire the shared `antigravity_orchestration` storage domain handle.
 * Reuses an already-open handle (normally opened on the Host plane by `index.js`)
 * to avoid `DomainError('already-open')` across preset revisions.
 * @param ctx - Cordis context.
 * @param zod - `z` exported by host `zod`.
 * @returns `{ domain, owned }`.
 */
export async function acquireDefaultsDomain(ctx, zod) {
  const storageDomain = typeof ctx?.get === 'function' ? ctx.get('storageDomain') : ctx?.storageDomain;
  if (!storageDomain) return { domain: null, owned: false };

  const existing = storageDomain.get?.(STORAGE_DOMAIN_NAME);
  if (existing) return { domain: existing, owned: false };

  const inFlight = pendingOpens.get(storageDomain);
  if (inFlight) {
    const domain = await inFlight;
    return { domain, owned: false };
  }

  const openPromise = (async () => {
    const mod = await resolveHostModule(ctx, '@deepseek-ai/dsh-storage-domain');
    const spec = createStorageDomainSpec(zod, mod);
    try {
      const domain = await storageDomain.open(spec);
      ctx.effect?.(() => () => domain.close(), 'antigravity: close orchestration storage domain');
      return domain;
    } catch (error) {
      if (error?.code === 'already-open') {
        const raced = storageDomain.get?.(STORAGE_DOMAIN_NAME);
        if (raced) return raced;
      }
      throw error;
    }
  })();

  pendingOpens.set(storageDomain, openPromise);
  try {
    const domain = await openPromise;
    return { domain, owned: true };
  } finally {
    if (pendingOpens.get(storageDomain) === openPromise) {
      pendingOpens.delete(storageDomain);
    }
  }
}

/**
 * Synchronously read preset-wide compaction defaults from the opened storage domain,
 * migrating seamlessly from legacy Orchestrator defaults and falling back to factory
 * dual-constraint defaults (`min(60%, 375k)`).
 * @param domain - open storage domain or `null`.
 * @returns `{ compactThresholdTokens, compactThresholdRatio }`.
 */
export function readCompactionDefaults(domain) {
  if (domain) {
    const record = domain.table(DEFAULTS_TABLE).get(COMPACTION_DEFAULTS_KEY);
    if (record && (record.compactThresholdTokens !== undefined || record.compactThresholdRatio !== undefined)) {
      return {
        compactThresholdTokens: record.compactThresholdTokens ?? null,
        compactThresholdRatio: record.compactThresholdRatio ?? null,
      };
    }
    const legacy = domain.table(DEFAULTS_TABLE).get(ORCHESTRATOR_DEFAULTS_KEY);
    if (legacy && (legacy.compactThresholdTokens !== undefined || legacy.compactThresholdRatio !== undefined)) {
      return {
        compactThresholdTokens: legacy.compactThresholdTokens ?? null,
        compactThresholdRatio: legacy.compactThresholdRatio ?? null,
      };
    }
  }
  return {
    compactThresholdTokens: DEFAULT_COMPACT_TOKENS,
    compactThresholdRatio: DEFAULT_COMPACT_RATIO,
  };
}

/**
 * Persist preset-wide compaction defaults into the `compaction` record.
 * Supports dual-constraint (`ratio` + `tokens`), single-constraint, or native (`null` + `null`).
 * @param domain - open storage domain or `null`.
 * @param patch - `{ compactThresholdTokens?, compactThresholdRatio? }`.
 * @returns updated `{ compactThresholdTokens, compactThresholdRatio }`.
 */
export async function writeCompactionDefaults(domain, patch) {
  const current = readCompactionDefaults(domain);
  const next = {
    compactThresholdTokens: patch.compactThresholdTokens !== undefined
      ? patch.compactThresholdTokens
      : current.compactThresholdTokens,
    compactThresholdRatio: patch.compactThresholdRatio !== undefined
      ? patch.compactThresholdRatio
      : current.compactThresholdRatio,
  };
  if (domain) {
    await domain.table(DEFAULTS_TABLE).put(COMPACTION_DEFAULTS_KEY, next);
  }
  return next;
}

/**
 * Reset all Antigravity defaults (`compaction`, `orchestrator`, `swarm`) to factory state.
 * @param domain - open storage domain or `null`.
 */
export async function resetAllDefaults(domain) {
  if (!domain) return;
  const table = domain.table(DEFAULTS_TABLE);
  for (const key of [COMPACTION_DEFAULTS_KEY, ORCHESTRATOR_DEFAULTS_KEY, SWARM_DEFAULTS_KEY]) {
    if (typeof table.delete === 'function') {
      await table.delete(key);
    } else {
      await table.put(key, {});
    }
  }
}

/**
 * Synchronously read saved Orchestrator defaults from the opened storage domain.
 * @param domain - open storage domain or `null`.
 * @returns saved defaults object or `{}`.
 */
export function readOrchestratorDefaults(domain) {
  if (!domain) return {};
  return domain.table(DEFAULTS_TABLE).get(ORCHESTRATOR_DEFAULTS_KEY) ?? {};
}

/**
 * Persist a partial update into Orchestrator defaults.
 * @param domain - open storage domain or `null`.
 * @param patch - partial `{ planner?, executor?, autoReview?, frictionThreshold? }`.
 * @returns updated defaults record (or merged object when `domain` is `null`).
 */
export async function writeOrchestratorDefaults(domain, patch) {
  const current = readOrchestratorDefaults(domain);
  const next = { ...current };
  if (patch.planner !== undefined) {
    if (patch.planner === null) delete next.planner;
    else next.planner = normalizeRoute(patch.planner);
  }
  if (patch.executor !== undefined) {
    if (patch.executor === null) delete next.executor;
    else next.executor = normalizeRoute(patch.executor);
  }
  if (patch.autoReview !== undefined) {
    next.autoReview = Boolean(patch.autoReview);
  }
  if (patch.frictionThreshold !== undefined) {
    next.frictionThreshold = patch.frictionThreshold;
  }
  if (patch.compactThresholdTokens !== undefined) {
    next.compactThresholdTokens = patch.compactThresholdTokens;
  }
  if (patch.compactThresholdRatio !== undefined) {
    next.compactThresholdRatio = patch.compactThresholdRatio;
  }
  if (domain) {
    await domain.table(DEFAULTS_TABLE).put(ORCHESTRATOR_DEFAULTS_KEY, next);
  }
  return next;
}

/**
 * Synchronously read saved Swarm defaults from the opened storage domain.
 * @param domain - open storage domain or `null`.
 * @returns saved defaults object or `{}`.
 */
export function readSwarmDefaults(domain) {
  if (!domain) return {};
  return domain.table(DEFAULTS_TABLE).get(SWARM_DEFAULTS_KEY) ?? {};
}

/**
 * Persist a partial update into Swarm defaults.
 * @param domain - open storage domain or `null`.
 * @param patch - partial `{ defaultWorktree?, maxWorkers?, approvalPolicy? }`.
 * @returns updated defaults record (or merged object when `domain` is `null`).
 */
export async function writeSwarmDefaults(domain, patch) {
  const current = readSwarmDefaults(domain);
  const next = { ...current };
  if (patch.defaultWorktree !== undefined) {
    next.defaultWorktree = Boolean(patch.defaultWorktree);
  }
  if (patch.maxWorkers !== undefined) {
    next.maxWorkers = patch.maxWorkers;
  }
  if (patch.approvalPolicy !== undefined) {
    next.approvalPolicy = patch.approvalPolicy;
  }
  if (domain) {
    await domain.table(DEFAULTS_TABLE).put(SWARM_DEFAULTS_KEY, next);
  }
  return next;
}

/**
 * Parse a route specification such as `provider/model`, `provider/model@effort`,
 * or `model@effort` (when `fallbackProvider` is supplied).
 * Splits on the last `@` for effort and the first `/` for provider, preserving
 * slashes inside model identifiers (e.g. `openrouter/openai/gpt-5`).
 * @param raw - user-supplied route text.
 * @param fallbackProvider - current provider used when `/` is omitted.
 * @returns normalized `{ provider, model, reasoningEffort? }`.
 */
export function parseRouteSpec(raw, fallbackProvider) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) {
    throw new Error('Route specification must not be empty. Expected `provider/model` or `provider/model@effort`.');
  }

  let base = text;
  let reasoningEffort;
  const atIndex = text.lastIndexOf('@');
  if (atIndex !== -1) {
    const effort = text.slice(atIndex + 1).trim();
    if (!effort) {
      throw new Error(`Invalid route "${text}": reasoning effort after "@" must not be empty.`);
    }
    base = text.slice(0, atIndex).trim();
    reasoningEffort = effort;
  }

  const slashIndex = base.indexOf('/');
  let provider;
  let model;
  if (slashIndex !== -1) {
    provider = base.slice(0, slashIndex).trim();
    model = base.slice(slashIndex + 1).trim();
  } else if (typeof fallbackProvider === 'string' && fallbackProvider.trim() !== '') {
    provider = fallbackProvider.trim();
    model = base;
  } else {
    throw new Error(`Invalid route "${text}": missing provider prefix. Expected \`provider/model\` or \`provider/model@effort\`.`);
  }

  if (!provider || !model) {
    throw new Error(`Invalid route "${text}": both provider and model must be non-empty.`);
  }

  return normalizeRoute({ provider, model, reasoningEffort });
}

/**
 * Validate a route against the live `ctx.llm` runtime.
 * @param llm - DSH LLM service.
 * @param route - route to validate.
 * @param signal - optional abort signal.
 * @returns normalized route on success.
 */
export async function validateRoute(llm, route, signal) {
  const normalized = normalizeRoute(route);
  if (typeof llm?.resolveCallConfig === 'function') {
    await llm.resolveCallConfig(normalized, signal);
    return normalized;
  }
  if (typeof llm?.listProviders === 'function') {
    const providers = llm.listProviders();
    if (!providers.some((p) => p.id === normalized.provider)) {
      throw new Error(`LLM provider "${normalized.provider}" is not registered.`);
    }
  }
  return normalized;
}

/**
 * Discover available providers and listable models from `ctx.llm`.
 * @param llm - DSH LLM service.
 * @returns array of `{ provider, providerName, models: [{ id, name }] }`.
 */
export async function listAvailableRoutes(llm) {
  if (typeof llm?.listProviders !== 'function') return [];
  const providers = llm.listProviders();
  const catalog = [];
  for (const provider of providers) {
    let models = [];
    if (typeof llm.listModels === 'function') {
      try {
        const listed = await llm.listModels(provider.id);
        models = Array.isArray(listed) ? listed : [];
      } catch {
        models = [];
      }
    }
    catalog.push({
      provider: provider.id,
      providerName: provider.name ?? provider.id,
      models: models.map((m) => ({
        id: m.id,
        name: m.name ?? m.id,
      })),
    });
  }
  return catalog;
}

/**
 * Format discovered LLM catalog for `/orchestrator models` and error hints.
 * @param catalog - output from `listAvailableRoutes`.
 * @param maxModelsPerProvider - cap models shown per provider.
 * @returns plain text block.
 */
export function formatAvailableRoutes(catalog, maxModelsPerProvider = 20) {
  if (!Array.isArray(catalog) || catalog.length === 0) {
    return '(No LLM providers are currently registered.)';
  }
  const withModels = catalog.filter((entry) => Array.isArray(entry.models) && entry.models.length > 0);
  const withoutModels = catalog.filter((entry) => !Array.isArray(entry.models) || entry.models.length === 0);
  const lines = [];

  for (const entry of withModels) {
    lines.push(`${entry.provider} (${entry.providerName}):`);
    const shown = entry.models.slice(0, maxModelsPerProvider);
    for (const model of shown) {
      const label = model.name && model.name !== model.id ? `  — ${model.name}` : '';
      lines.push(`  ${entry.provider}/${model.id}${label}`);
    }
    if (entry.models.length > maxModelsPerProvider) {
      lines.push(`  ... and ${entry.models.length - maxModelsPerProvider} more`);
    }
  }

  if (withModels.length === 0) {
    lines.push('(No providers currently advertise listable models; you can still pass explicit provider/model IDs.)');
  }

  if (withoutModels.length > 0) {
    lines.push(`Providers with no listable models: ${withoutModels.map((entry) => entry.provider).join(', ')}`);
  }

  return lines.join('\n');
}
