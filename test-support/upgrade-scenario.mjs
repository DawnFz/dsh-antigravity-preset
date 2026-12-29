import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [from, target, scenario] = process.argv.slice(2);
const home = process.cwd();
const dir = join(home, 'profiles', 'replay');
assert.ok(basename(dirname(home)).startsWith('ag-upgrade-') && basename(home).startsWith('home-'));
assert.equal(process.env.DSH_HOME, home);
assert.equal(process.env.DSH_PROFILE_DIR, dir);
const name = 'dsh-antigravity-preset';
const preset = 'antigravity';
const anchor = join(process.env.DSH_INSTALL_DIR, 'package.json');
const host = createRequire(anchor);
const boot = host('@deepseek-ai/dsh-app-boot');
const { runProfile } = host('@deepseek-ai/dsh/profile-boot');
const { createLaunchEnvironmentSnapshot } = host('@deepseek-ai/dsh-launch-environment');
const { scopeChainOf } = host('@deepseek-ai/dsh-scope');
const { appendPluginRecord } = host('@deepseek-ai/dsh-session-store');

/** Keep the desktop preset overrides without starting a Web server or any other user plugins. */
async function startProfile() {
  const packageManager = { command: 'node', args: [join(import.meta.dirname, 'offline-pm.mjs'), home], env: {} };
  boot.initProfile(dir, ['@deepseek-ai/dsh-base', name]);
  execFileSync(packageManager.command, [...packageManager.args, 'add', `${name}@${from}`], { cwd: dir });
  const web = dirname(host.resolve('@deepseek-ai/dsh-web-app/package.json'));
  const overrides = boot.loadOverlayPatches('replay', join(web, 'cordis.patch.yml'))
    .filter(row => row.id === 'agent-preset-registry' || row.disabled === true);
  const overlay = join(home, 'preset.yml');
  writeFileSync(overlay, JSON.stringify(overrides));
  const profile = boot.loadProfileDirectory('replay', dir, anchor);
  assert.deepEqual(profile.skippedBundles, []);
  return runProfile({
    profile: 'replay', resolvedProfile: { profile, installAnchor: anchor },
    environment: createLaunchEnvironmentSnapshot([]), patchFiles: [overlay], args: [], packageManager,
  });
}

/** Resolve the currently installed code, not a module from the checkout running the test. */
function projections() {
  const pkg = join(dir, 'node_modules', name);
  const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
  return import(pathToFileURL(join(pkg, manifest.exports['./projections'])));
}

/** Dispatch through the same scoped command bus used by the Host. */
async function command(api, agent, line) {
  const response = await api.executeAntigravityCommand(agent, line, new AbortController().signal, scopeChainOf);
  assert.equal(response?.result.kind, 'success', response?.result.text ?? line);
  return response.result.text;
}

/** Exercise both live command handlers and the data a client would receive, without calling an LLM. */
async function checkAgent(ctx, agent, { friction = 2, version = target, enabled = false } = {}) {
  const legacyTools = version === '0.8.9';
  const api = await projections();
  const tools = ctx.get('tools').getAll(agent).map(tool => tool.name);
  assert.ok(tools.includes('edit_file'));
  assert.equal(tools.includes('search_transcript'), !legacyTools);
  assert.equal(tools.includes('read_transcript'), !['0.8.9', '0.8.10', '0.9.0', '0.9.1'].includes(version));
  assert.equal(tools.includes('update_focus'), legacyTools);
  const commands = api.listAntigravityCommands(agent, scopeChainOf).map(item => item.name);
  assert.deepEqual(commands, ['orchestrator', 'swarm']);
  const report = await command(api, agent, '/orchestrator status');
  if (scenario !== 'idle') assert.match(report, /Auto-review after edits: off/);
  await command(api, agent, '/swarm status');
  const { values, meta } = ctx.get('sessionProjections').getProjections(agent.session);
  for (const key of [api.ORCHESTRATOR_PROJECTION_KEY, api.SWARM_PROJECTION_KEY]) {
    assert.equal(meta[key]?.error, false, key);
    assert.equal(values[key].enabled, enabled, `${key} in ${version}`);
  }
  assert.equal(values[api.ORCHESTRATOR_PROJECTION_KEY].frictionThreshold, friction);
}

/** The failed 0.8.10 activation must leave the same Host usable for the next update. */
async function reproduceRollback(manager) {
  const attempt = await manager.updateBundle(name, '0.8.10');
  assert.equal(attempt.result.application, 'failed');
  assert.match(attempt.result.error.diagnostic, /DEFAULT_COMPACT_RATIO/);
  assert.equal(attempt.restore.version, '0.8.9');
  assert.notEqual(attempt.restore.application, 'failed');
}

/** A saved version alone is not a pass: a broken declaration also appears as enabled. */
async function update(ctx) {
  const manager = ctx.get('pluginManager');
  if (scenario === 'retry') await reproduceRollback(manager);
  const { result, restore } = await manager.updateBundle(name, target);
  assert.equal(result.application, scenario === 'idle' ? 'applied' : 'restart-required', result.error?.diagnostic);
  if (scenario !== 'idle') assert.equal(result.restartReason, 'unmanaged-plugin');
  assert.equal(restore, undefined);
  const [installed] = await manager.listBundles({ names: [name] });
  assert.equal(installed.version, target);
  assert.equal(installed.enabled, true);
  const status = await ctx.get('agentPresets').resolve(preset);
  assert.equal(status.broken, undefined, status.broken);
}

/** Retain an old agent through the update, then replay its log under the new revision. */
async function exercise(ctx) {
  const registry = ctx.get('agentPresets');
  const agents = ctx.get('agents');
  const setup = async agentCtx => { await registry.mount(agentCtx, preset); };
  const create = () => agents.create({ meta: { cwd: home, agentPreset: preset }, setup });
  const prior = { friction: 7, version: from };
  let old, current, resumed;
  try {
    if (scenario !== 'idle') {
      old = await create();
      const api = await projections();
      // Check a shared default separately from an event that belongs only to this session.
      await command(api, old.agent, '/orchestrator config auto-review off');
      // Older folds keep both features enabled across a real round trip. The candidate
      // must replay the same records correctly, even while the old scope remains live.
      appendPluginRecord(old.agent.session, api.ORCHESTRATOR_EVENTS.config, {
        enabled: true, autoReview: false, frictionThreshold: prior.friction,
      });
      appendPluginRecord(old.agent.session, api.SWARM_EVENTS.config, { enabled: true });
      await checkAgent(ctx, old.agent, { ...prior, enabled: true });
      const other = 'upgrade-switch';
      const unregister = await registry.register({ id: other, plugins: [] });
      try {
        await registry.select(old.agent, other);
        await registry.select(old.agent, preset);
      } finally {
        await unregister();
      }
    }
    await update(ctx);
    current = await create();
    await checkAgent(ctx, current.agent);
    if (!old) return;
    assert.equal(registry.inspectCompositions().length, 2);
    await checkAgent(ctx, old.agent, prior);
    const resumeSessionId = old.agent.session.id;
    await old.dispose();
    old = undefined;
    assert.equal(registry.inspectCompositions().length, 1);
    resumed = await agents.resume({ resumeSessionId, setup });
    await checkAgent(ctx, resumed.agent, { friction: prior.friction });
  } finally {
    await Promise.all([resumed?.dispose(), current?.dispose(), old?.dispose()]);
  }
}

const { ctx } = await startProfile();
try {
  assert.ok(ctx.get('hmr'));
  await exercise(ctx);
} finally {
  await ctx.fiber.dispose();
}
