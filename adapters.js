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
