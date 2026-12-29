// Only replace pnpm's registry and filesystem operations. DSH owns selection, HMR and rollback.
import assert from 'node:assert/strict';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const [home, command, ...args] = process.argv.slice(2);
const root = dirname(home);
assert.ok(basename(root).startsWith('ag-upgrade-') && basename(home).startsWith('home-'));
assert.equal(process.cwd(), join(home, 'profiles', 'replay'));
if (command === 'config') {
  console.log('https://registry.npmjs.org/');
  process.exit(0);
}

const name = 'dsh-antigravity-preset';
const profile = JSON.parse(readFileSync('package.json', 'utf8'));
const installed = join('node_modules', name);
if (command === 'remove') {
  assert.ok(args.includes(name));
  rmSync(installed, { recursive: true });
  delete profile.dependencies[name];
} else {
  const spec = args.find(arg => arg.startsWith(`${name}@`));
  const version = spec?.slice(name.length + 1);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const source = join(root, 'packages', version);
  if (command === 'view') {
    console.log(readFileSync(join(source, 'package.json'), 'utf8'));
    process.exit(0);
  }
  assert.equal(command, 'add');
  cpSync(source, installed, { recursive: true, force: false, errorOnExist: true });
  profile.dependencies[name] = version;
}
writeFileSync('package.json', JSON.stringify(profile, null, 2) + '\n');
