import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const packageDir = process.env.AG_PRESET_TEST_DIR ?? import.meta.dirname;
const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
const releases = {
  '0.8.9': 'f6e46ffd0f5be563e888638cdd11a807c4d8f951',
  '0.8.10': 'f33d85d7d1d3d61cb31586aaa60d84989b75c57c',
  '0.9.0': 'cd311518651bb8a67a4f4090aa030e95cb001c47',
};
const root = mkdtempSync(join(tmpdir(), 'ag-upgrade-'));
const packages = join(root, 'packages');

/** Use the actual old modules, including their incompatible exports, without checking out a branch. */
function stageRelease(version, commit) {
  const dest = join(packages, version);
  mkdirSync(dest, { recursive: true });
  const pkg = JSON.parse(execFileSync('git', ['show', `${commit}:package.json`], {
    cwd: import.meta.dirname,
    encoding: 'utf8',
  }));
  assert.equal(pkg.version, version);
  const runtimeDir = `runtime-${version}`;
  const hasVersionedRuntime = Array.isArray(pkg.files) && pkg.files.some((entry) => entry.startsWith(`${runtimeDir}/`));
  const paths = [
    'package.json',
    ...(hasVersionedRuntime ? ['client.js', runtimeDir] : ['*.js']),
    'cordis.patch.yml', 'icon.svg', 'locale', 'skills', 'README.md', 'LICENSE',
  ];
  const input = execFileSync('git', [
    'archive', '--format=tar', commit, '--', ...paths,
  ], { cwd: import.meta.dirname, maxBuffer: 8 * 1024 * 1024 });
  execFileSync('tar', ['-xf', '-', '-C', dest], { input });
  assert.equal(JSON.parse(readFileSync(join(dest, 'package.json'), 'utf8')).version, version);
}

before(() => {
  for (const [version, commit] of Object.entries(releases)) stageRelease(version, commit);
  assert.ok(!Object.hasOwn(releases, manifest.version), 'candidate must have its own version');
  const dest = join(packages, manifest.version);
  mkdirSync(dest);
  for (const file of globSync(['package.json', ...manifest.files], { cwd: packageDir })) {
    cpSync(join(packageDir, file), join(dest, file), { recursive: true });
  }
});

after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));

/** Each update needs its own loader cache, retained preset generations and empty DSH home. */
async function runUpgrade(from, scenario) {
  const home = mkdtempSync(join(root, 'home-'));
  const script = join(import.meta.dirname, 'test-support', 'upgrade-scenario.mjs');
  const env = {
    ...process.env, DSH_HOME: home, DSH_PROFILE: 'replay', DSH_PROFILE_DIR: join(home, 'profiles', 'replay'),
    DSH_TELEMETRY_DISABLED: '1',
  };
  await exec(process.execPath, [script, from, manifest.version, scenario], { cwd: home, env, timeout: 90000 });
}

for (const from of Object.keys(releases)) {
  test(`upgrade ${from} with a retained Antigravity agent and reopen its history`, () => runUpgrade(from, 'held'));
  test(`upgrade ${from} without a retained agent applies immediately`, () => runUpgrade(from, 'idle'));
}
test('retry directly after the 0.8.9 → 0.8.10 rollback in the same process', () => runUpgrade('0.8.9', 'retry'));
