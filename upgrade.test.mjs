import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, globSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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
  '0.9.1': '185ce37d7d357c11ef6a94f4d587b93c3305cd81',
  '0.9.2': 'fd67229729e86621a7fcc36df4c44d1132af7b4b',
};
const latest = Object.keys(releases).at(-1);
// Before release preparation, exercise the next module namespace in the temporary
// fixture only. Once the manifest advances we test its actual version unchanged.
const target = manifest.version === latest ? nextVersion(latest) : manifest.version;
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

/** Follow the release's patch 0–10 and minor 0–9 rollover rules. */
function nextVersion(version) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (patch < 10) return `${major}.${minor}.${patch + 1}`;
  return minor < 9 ? `${major}.${minor + 1}.0` : `${major + 1}.0.0`;
}

/** Relocate the unversioned worktree copy without touching old snapshots or the source. */
function stageCandidate() {
  assert.ok(!Object.hasOwn(releases, target), 'candidate must have its own version');
  assert.ok(target.localeCompare(latest, 'en', { numeric: true }) > 0, 'candidate must be newer than the latest release');
  const dest = join(packages, target);
  mkdirSync(dest);
  for (const file of globSync(['package.json', ...manifest.files], { cwd: packageDir })) {
    cpSync(join(packageDir, file), join(dest, file), { recursive: true });
  }
  if (manifest.version === target) return;
  const current = `runtime-${manifest.version}`;
  const next = `runtime-${target}`;
  renameSync(join(dest, current), join(dest, next));
  const move = (path) => path.replace(`${current}/`, `${next}/`);
  const pkg = {
    ...manifest, version: target, files: manifest.files.map(move),
    exports: Object.fromEntries(Object.entries(manifest.exports).map(([key, path]) => [key, move(path)])),
  };
  writeFileSync(join(dest, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
}

before(() => {
  for (const [version, commit] of Object.entries(releases)) stageRelease(version, commit);
  stageCandidate();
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
  await exec(process.execPath, [script, from, target, scenario], { cwd: home, env, timeout: 90000 });
}

for (const from of Object.keys(releases)) {
  test(`upgrade ${from} with a retained Antigravity agent and reopen its history`, () => runUpgrade(from, 'held'));
  test(`upgrade ${from} without a retained agent applies immediately`, () => runUpgrade(from, 'idle'));
}
test('retry directly after the 0.8.9 → 0.8.10 rollback in the same process', () => runUpgrade('0.8.9', 'retry'));
