/**
 * Compatibility wrapper around `@deepseek-ai/dsh-tool-session-query`.
 *
 * Some strict-schema models (such as GPT Responses / function-calling channels)
 * populate every optional parameter with an empty placeholder (`session_id: ""`,
 * `fields: []`, `created_at_from: ""`, or `null`) instead of omitting the key.
 * Upstream `@deepseek-ai/dsh-tool-session-query` only treats `session_id === undefined`
 * as the current session, so `session_id: ""` falls through to cross-session
 * authorization and crashes `@deepseek-ai/dsh-session-persistence-jsonl`'s
 * `encodeSegment("")`, which is sanitized into the misleading model error
 * `"Error: session history storage is unavailable"`.
 *
 * This wrapper delegates 100% of schema definitions, prompt guidance,
 * workspace authorization, execution, and formatting to the host package while
 * normalizing blank optional placeholders before validation and presentation.
 *
 * @module dsh-antigravity-preset/session-query
 */

import { resolveHostModule } from './adapters.js';

export const name = 'antigravity-session-query';
export const inject = ['tools', 'systemPrompt', 'sessionQuery', 'agents'];

// Cordis FiberState values for failed / disposed / unloading.
const INACTIVE_FIBER_STATES = new Set([3, 4, 5]);

const SESSION_QUERY_TOOL_SPECS = Object.freeze({
  session_event_read: Object.freeze({
    blankStrings: new Set(['session_id']),
    emptyArrays: new Set(),
    idArrays: new Set(),
    nullableScalars: new Set(['before', 'after']),
  }),
  session_event_trace: Object.freeze({
    blankStrings: new Set(['session_id']),
    emptyArrays: new Set(),
    idArrays: new Set(),
    nullableScalars: new Set(),
  }),
  session_trace: Object.freeze({
    blankStrings: new Set(['session_id']),
    emptyArrays: new Set(),
    idArrays: new Set(),
    nullableScalars: new Set(),
  }),
  session_event_search: Object.freeze({
    blankStrings: new Set(['session_id', 'time_from', 'time_to']),
    emptyArrays: new Set(['fields']),
    idArrays: new Set(),
    nullableScalars: new Set(['seq_from', 'seq_to']),
  }),
  session_search: Object.freeze({
    blankStrings: new Set(['created_at_from', 'created_at_to', 'event_time_from', 'event_time_to']),
    emptyArrays: new Set(['fields']),
    idArrays: new Set(['session_ids', 'parent_session_ids']),
    nullableScalars: new Set(['include_root_sessions', 'event_seq_from', 'event_seq_to']),
  }),
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function defineValue(target, key, value) {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

/**
 * Strip empty placeholder values from optional fields of DSH's session-query
 * tools without mutating the caller's object or touching required / unknown /
 * non-placeholder fields.
 *
 * @param toolName - registered session-query tool name.
 * @param args - raw model arguments.
 * @returns normalized shallow copy when placeholders were removed, or `args` unchanged.
 */
export function normalizeSessionQueryArguments(toolName, args) {
  const spec = SESSION_QUERY_TOOL_SPECS[toolName];
  if (!spec || !isPlainObject(args)) return args;

  let changed = false;
  const out = {};
  for (const [key, value] of Object.entries(args)) {
    if (spec.blankStrings.has(key)) {
      if (value === null || (typeof value === 'string' && value.trim() === '')) {
        changed = true;
        continue;
      }
      defineValue(out, key, value);
      continue;
    }

    if (spec.emptyArrays.has(key)) {
      if (value === null || (Array.isArray(value) && value.length === 0)) {
        changed = true;
        continue;
      }
      defineValue(out, key, value);
      continue;
    }

    if (spec.idArrays.has(key)) {
      if (value === null) {
        changed = true;
        continue;
      }
      if (Array.isArray(value)) {
        if (value.length === 0) {
          changed = true;
          continue;
        }
        // Preserve non-string items so schema validation still rejects wrong types.
        const filtered = value.filter((item) => typeof item !== 'string' || item.trim() !== '');
        if (filtered.length === 0) {
          changed = true;
          continue;
        }
        if (filtered.length !== value.length) {
          changed = true;
          defineValue(out, key, filtered);
          continue;
        }
      }
      defineValue(out, key, value);
      continue;
    }

    if (spec.nullableScalars.has(key)) {
      if (value === null) {
        changed = true;
        continue;
      }
      defineValue(out, key, value);
      continue;
    }

    defineValue(out, key, value);
  }

  return changed ? out : args;
}

/**
 * Wrap a compiled tool definition returned by `defineTool` so every callback
 * sees normalized optional arguments before schema validation runs.
 *
 * @param tool - compiled tool definition registered by `@deepseek-ai/dsh-tool-session-query`.
 * @returns the same tool definition for registration chaining.
 */
export function withNormalizedSessionQueryArgs(tool) {
  if (!tool || !SESSION_QUERY_TOOL_SPECS[tool.name]) return tool;
  const toolName = tool.name;
  if (typeof tool.execute === 'function') {
    const execute = tool.execute;
    tool.execute = (args, exec) => execute(normalizeSessionQueryArguments(toolName, args), exec);
  }
  if (typeof tool.isConcurrencySafe === 'function') {
    const isConcurrencySafe = tool.isConcurrencySafe;
    tool.isConcurrencySafe = (args) => isConcurrencySafe(normalizeSessionQueryArguments(toolName, args));
  }
  if (typeof tool.presentCall === 'function') {
    const presentCall = tool.presentCall;
    tool.presentCall = (args) => presentCall(normalizeSessionQueryArguments(toolName, args));
  }
  if (typeof tool.presentResult === 'function') {
    const presentResult = tool.presentResult;
    tool.presentResult = (args, result) => presentResult(normalizeSessionQueryArguments(toolName, args), result);
  }
  if (tool.output && typeof tool.output.render === 'function') {
    const render = tool.output.render;
    tool.output.render = (args, value) => render(normalizeSessionQueryArguments(toolName, args), value);
  }
  if (tool.output && typeof tool.output.presentationMeta === 'function') {
    const presentationMeta = tool.output.presentationMeta;
    tool.output.presentationMeta = (args, value) => presentationMeta(normalizeSessionQueryArguments(toolName, args), value);
  }
  return tool;
}

function createRegisterProxyCtx(ctx) {
  const realTools = ctx.tools;
  const wrappedTools = new Proxy(realTools, {
    get(target, prop) {
      if (prop === 'register') {
        return (tool, ...rest) => target.register(withNormalizedSessionQueryArgs(tool), ...rest);
      }
      return Reflect.get(target, prop, target);
    },
  });
  return new Proxy(ctx, {
    get(target, prop) {
      if (prop === 'tools') return wrappedTools;
      // Forward without `.bind(target)` so callable Cordis services (e.g. `ctx.logger`)
      // keep all of their methods (`warn`, `info`, etc.) intact.
      return Reflect.get(target, prop, target);
    },
  });
}

export async function apply(ctx, config = {}) {
  const upstream = await resolveHostModule(ctx, '@deepseek-ai/dsh-tool-session-query');
  if (INACTIVE_FIBER_STATES.has(ctx.fiber?.state)) return undefined;
  const applyUpstream = upstream.apply ?? upstream.default;
  if (typeof applyUpstream !== 'function') {
    throw new Error('antigravity-session-query: @deepseek-ai/dsh-tool-session-query does not export apply()');
  }
  return applyUpstream(createRegisterProxyCtx(ctx), config ?? {});
}
