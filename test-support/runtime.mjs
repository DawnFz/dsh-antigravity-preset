import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const packageDir = process.env.AG_PRESET_TEST_DIR ?? dirname(import.meta.dirname);
const fromPackage = createRequire(join(packageDir, 'package.json'));
const entry = pathToFileURL(fromPackage.resolve('dsh-antigravity-preset'));

/** Resolve private and public modules beside the installed Host entry, not the test file. */
export function loadRuntime(filename) {
  return import(new URL(filename, entry));
}
