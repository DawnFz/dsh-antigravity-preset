function safeGet(target, key) {
  if (!target) return undefined;
  if (typeof target.get === 'function') {
    try {
      const value = target.get(key);
      if (value !== undefined) return value;
    } catch {
      // fall through
    }
  }
  try {
    return target[key];
  } catch {
    return undefined;
  }
}

export async function resolveHostModule(ctx, specifier) {
  const attempts = [];
  const root = safeGet(ctx, 'root');
  const loader = safeGet(ctx, 'loader') ?? safeGet(root, 'loader');
  const baseUrl = safeGet(ctx, 'baseUrl') ?? safeGet(safeGet(loader, 'ctx'), 'baseUrl') ?? safeGet(root, 'baseUrl');
  if (typeof baseUrl === 'string') {
    try {
      const { createRequire } = await import('node:module');
      const { pathToFileURL } = await import('node:url');
      const resolved = createRequire(baseUrl).resolve(specifier);
      return await import(pathToFileURL(resolved).href);
    } catch (error) {
      attempts.push(`baseUrl: ${String(error)}`);
    }
  }
  if (typeof loader?.import === 'function') {
    try {
      return await loader.import(specifier);
    } catch (error) {
      attempts.push(`loader: ${String(error)}`);
    }
  }
  try {
    return await import(specifier);
  } catch (error) {
    attempts.push(`bare specifier: ${String(error)}`);
  }
  throw new Error(`failed to load ${specifier}: ${attempts.join(' | ')}`);
}

export async function loadDefineTool(ctx) {
  const { defineTool } = await resolveHostModule(ctx, '@deepseek-ai/dsh-tools');
  return defineTool;
}

/**
 * Resolve `{ Session, appendPluginRecord }` from `@deepseek-ai/dsh-session-store`.
 * @param ctx - Cordis plugin context.
 * @returns `{ Session, appendPluginRecord }` (undefined fields if unavailable).
 */
export async function loadSessionRecordApi(ctx) {
  try {
    const mod = await resolveHostModule(ctx, '@deepseek-ai/dsh-session-store');
    if (typeof mod?.Session === 'function' && typeof mod?.appendPluginRecord === 'function') {
      return { Session: mod.Session, appendPluginRecord: mod.appendPluginRecord };
    }
  } catch {
    // Session store unavailable in minimal unit test contexts.
  }
  return { Session: undefined, appendPluginRecord: undefined };
}

/**
 * Register a tool with per-agent conditional visibility via `ctx.tools.include`.
 * Unscoped lookups (`scope === undefined`) expose the tool so load-time conflict
 * checks, `knownNames`, and `tools.restrict({ allow })` still recognize it.
 * @param ctx - Cordis plugin context with `ctx.tools`.
 * @param tool - Compiled tool definition from `defineTool`.
 * @param when - Optional predicate `({ agent }) => boolean`.
 */
export function registerConditionalTool(ctx, tool, when) {
  if (typeof when !== 'function') {
    return ctx.tools.register(tool);
  }
  const matches = (scope) => {
    if (scope === undefined) return true;
    return Boolean(when({ agent: scope }));
  };
  return ctx.tools.include({
    get(name, scope) {
      if (name !== tool.name) return undefined;
      return matches(scope) ? tool : undefined;
    },
    getAll(scope) {
      return matches(scope) ? [tool] : [];
    },
  });
}
