import assert from 'node:assert/strict';
import { existsSync, globSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packageDir = process.env.AG_PRESET_TEST_DIR ?? dirname(fileURLToPath(import.meta.url));
const dshInstallDir = process.env.DSH_INSTALL_DIR;
assert.ok(dshInstallDir, 'DSH_INSTALL_DIR must point to the installed @deepseek-ai/dsh directory');
const dshScopeDir = dirname(dshInstallDir);
const host = createRequire(join(dshInstallDir, 'package.json'));
const yamlMod = host('js-yaml');
const semver = host('semver');

async function readJsTreeText(dir) {
  if (!existsSync(dir)) return '';
  const entries = await readdir(dir, { withFileTypes: true });
  const parts = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      parts.push(await readJsTreeText(full));
    } else if (entry.isFile() && /\.(?:m?js|cjs)$/.test(entry.name)) {
      parts.push(await readFile(full, 'utf8'));
    }
  }
  return parts.join('\n');
}

function collectEnabledPresetRows(rows, evalDisabled) {
  const active = [];
  for (const row of rows ?? []) {
    if (!row || typeof row !== 'object') continue;
    const isDisabled = typeof row.disabled === 'string'
      ? Boolean(evalDisabled(row.disabled))
      : Boolean(row.disabled);
    if (isDisabled) continue;
    active.push(row);
    if (row.group === true && Array.isArray(row.config)) {
      active.push(...collectEnabledPresetRows(row.config, evalDisabled));
    }
  }
  return active;
}

test('1. core host module exports relied upon by dsh-antigravity-preset', () => {
  const cordis = host('@deepseek-ai/cordis');
  assert.equal(typeof cordis.Context, 'function');

  const tools = host('@deepseek-ai/dsh-tools');
  assert.equal(typeof tools.defineTool, 'function');
  assert.equal(typeof tools.ToolsService, 'function');
  assert.equal(typeof tools.validateJsonSchemaValue, 'function');
  assert.equal(typeof tools.ToolsService.prototype.include, 'function');

  const toolsPipeline = host('@deepseek-ai/dsh-tools/pipeline');
  assert.equal(typeof toolsPipeline.ToolStep, 'function');
  assert.equal(typeof toolsPipeline.ToolStep.capture, 'function');

  const llm = host('@deepseek-ai/dsh-llm');
  assert.equal(typeof llm.createUserMessage, 'function');
  assert.equal(typeof llm.HarnessError, 'function');

  const session = host('@deepseek-ai/dsh-session');
  assert.equal(typeof session.SessionId, 'function');

  const sessionStore = host('@deepseek-ai/dsh-session-store');
  assert.equal(typeof sessionStore.Session, 'function');
  assert.equal(typeof sessionStore.Session.prototype.readEvents, 'function');
  assert.equal(typeof sessionStore.SessionStore, 'function');
  assert.equal(typeof sessionStore.appendPluginRecord, 'function');

  const sessionDataPersisted = host('@deepseek-ai/dsh-session-data-persisted');
  assert.ok(sessionDataPersisted && typeof (sessionDataPersisted.default ?? sessionDataPersisted) === 'function');

  const projection = host('@deepseek-ai/dsh-session-projection');
  assert.equal(typeof projection.SessionProjectionRegistry, 'function');

  const storageDomain = host('@deepseek-ai/dsh-storage-domain');
  assert.ok(storageDomain && typeof storageDomain === 'object');

  const scope = host('@deepseek-ai/dsh-scope');
  assert.equal(typeof scope.scopeOf, 'function');
  assert.equal(typeof scope.scopeChainOf, 'function');

  const brand = host('@deepseek-ai/dsh-brand');
  assert.equal(typeof brand.brandString, 'function');

  const agentPreset = host('@deepseek-ai/dsh-agent-preset');
  assert.equal(typeof (agentPreset.default ?? agentPreset), 'function');

  const presetRegistry = host('@deepseek-ai/dsh-agent-preset-registry');
  assert.equal(typeof presetRegistry.auditRows, 'function');
  assert.equal(typeof presetRegistry.leakedServices, 'function');

  const nativeRegistryMod = host('@deepseek-ai/dsh-tool-registry-native');
  assert.equal(typeof (nativeRegistryMod.apply ?? nativeRegistryMod.default), 'function');
});

test('2. compaction and subagent runtime prototype contracts', () => {
  const compactionMod = host('@deepseek-ai/dsh-compaction-basic');
  const BasicCompactionEngine = compactionMod.BasicCompactionEngine ?? compactionMod.default;
  assert.equal(typeof BasicCompactionEngine, 'function');
  assert.equal(typeof BasicCompactionEngine.prototype.compactPressure, 'function');
  assert.equal(typeof BasicCompactionEngine.prototype.summarize, 'function');

  const subagentMod = host('@deepseek-ai/dsh-subagent');
  const SubagentRuntime = subagentMod.SubagentRuntime;
  assert.equal(typeof SubagentRuntime, 'function');
  for (const method of ['startActivation', 'sendMessage', 'interrupt', 'rootOf', 'namesOf', 'getProvider']) {
    assert.equal(typeof SubagentRuntime.prototype[method], 'function', `SubagentRuntime.prototype.${method} must exist`);
  }
  assert.ok('maxActiveSubagents' in SubagentRuntime.prototype, 'SubagentRuntime.prototype.maxActiveSubagents getter must exist');
});

test('3. cordis.patch.yml enabled host packages resolve and package.json engines.dsh matches host', async () => {
  const pkg = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8'));
  const dshPkg = JSON.parse(await readFile(join(dshInstallDir, 'package.json'), 'utf8'));
  assert.equal(pkg.icon, './icon.svg', 'package.json must declare top-level icon for DSH 0.4.x bundle hero/sidebar');
  assert.equal(pkg.dsh?.manifestVersion, 1, 'package.json must declare dsh.manifestVersion = 1');
  assert.ok(pkg.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-plugin-manager'), 'client inject must include dsh-client-ui-plugin-manager for plugins.bundle.config');
  assert.equal(pkg.exports?.['./focus'], undefined, 'Removed focus.js must not remain in exports');
  assert.equal(pkg.files?.includes('focus.js'), false, 'Removed focus.js must not remain in files');
  const iconSvg = await readFile(join(packageDir, 'icon.svg'), 'utf8');
  assert.match(iconSvg, /viewBox="0 0 36 36"/, 'icon.svg must match 36x36 sister icon geometry');
  assert.match(iconSvg, /#4f46e5/i, 'icon.svg must use Indigo-Violet Scheme 1 palette');
  assert.ok(pkg.engines?.dsh, 'package.json must declare engines.dsh');
  assert.equal(
    semver.satisfies(dshPkg.version, pkg.engines.dsh, { includePrerelease: true }),
    true,
    `Host DSH ${dshPkg.version} must satisfy engines.dsh "${pkg.engines.dsh}"`,
  );
  assert.equal(
    semver.satisfies('0.2.5', pkg.engines.dsh, { includePrerelease: true }),
    false,
    'Legacy DSH 0.2.x must be rejected by engines.dsh',
  );
  assert.equal(
    semver.satisfies('0.3.0-rc.1', pkg.engines.dsh, { includePrerelease: true }),
    false,
    'Legacy DSH 0.3.x must be rejected by engines.dsh',
  );

  const patchRaw = await readFile(join(packageDir, 'cordis.patch.yml'), 'utf8');
  const jsTag = new yamlMod.Type('tag:yaml.org,2002:js', {
    kind: 'scalar',
    construct: (data) => data,
  });
  const parsed = yamlMod.load(patchRaw, { schema: yamlMod.DEFAULT_SCHEMA.extend([jsTag]) });
  const presetRow = parsed.find((item) => Array.isArray(item?.insert))?.insert?.find((row) => row.id === 'preset-antigravity');
  assert.ok(presetRow, 'preset-antigravity must exist in cordis.patch.yml');

  const loaderCtx = {
    baseUrl: pathToFileURL(join(dshInstallDir, 'package.json')).href,
    get: () => undefined,
  };
  const evalFn = new Function('ctx', 'expr', 'with (ctx) { return eval(expr); }');
  const evalDisabled = (expr) => evalFn(loaderCtx, expr);

  const activeRows = collectEnabledPresetRows(presetRow.config?.plugins, evalDisabled);
  const toolDocRow = activeRows.find((r) => r.id === 'tool-document');
  assert.ok(toolDocRow && toolDocRow.name === '@deepseek-ai/dsh-tool-document' && toolDocRow.disabled === undefined);
  assert.equal(
    presetRow.config?.plugins?.some((r) => r.id === 'tool-office'),
    false,
    'Removed DSH 0.2 tool-office entry must not exist in cordis.patch.yml',
  );
  assert.equal(
    activeRows.some((r) => r.id === 'workflow-ptc' || r.id === 'tool-workflow' || r.name === '@deepseek-ai/dsh-workflow-ptc' || r.name === '@deepseek-ai/dsh-tool-workflow'),
    false,
    'Removed DSH 0.3 workflow-ptc / tool-workflow entries must not exist in cordis.patch.yml',
  );
  for (const requiredId of ['tool-subagent-control', 'tool-subagent', 'tool-subagent-fork', 'antigravity-tools']) {
    assert.ok(activeRows.some((r) => r.id === requiredId), `Enabled cordis.patch.yml row "${requiredId}" must exist`);
  }
  assert.equal(activeRows.some((r) => r.id === 'tool-session-query' || [
    '@deepseek-ai/dsh-tool-session-query', 'dsh-antigravity-preset/session-query',
  ].includes(r.name)), false, 'The preset must not mount experimental query tools');
  assert.equal(
    presetRow.config?.plugins?.some((r) => r.id === 'tool-focus' || r.name === 'dsh-antigravity-preset/focus'),
    false,
    'Removed tool-focus entry must not exist in cordis.patch.yml',
  );

  for (const row of activeRows) {
    if (typeof row.name !== 'string') continue;
    if (row.name.startsWith('@deepseek-ai/')) {
      assert.doesNotThrow(
        () => host.resolve(row.name),
        `Enabled cordis.patch.yml host plugin "${row.name}" must resolve against DSH host`,
      );
    }
  }
});

test('4. lifecycle hook names and client UI slot/service contracts exist in DSH bundle', async () => {
  const toolText = await readJsTreeText(join(dshScopeDir, 'dsh-tools', 'lib'));
  assert.ok(toolText.includes('tools/pre-execute'), 'dsh-tools must expose tools/pre-execute');
  assert.ok(toolText.includes('tools/post-execute'), 'dsh-tools must expose tools/post-execute');

  const loopText = await readJsTreeText(join(dshScopeDir, 'dsh-agent-loop', 'lib'));
  assert.ok(loopText.includes('agent/pre-step'), 'dsh-agent-loop must expose agent/pre-step');
  assert.ok(loopText.includes('agent/turn-stopping'), 'dsh-agent-loop must expose agent/turn-stopping');
  assert.ok(loopText.includes('agent/request-finish'), 'dsh-agent-loop must expose agent/request-finish');

  const sessionStoreText = await readJsTreeText(join(dshScopeDir, 'dsh-session-store', 'lib'));
  assert.ok(sessionStoreText.includes('session/event'), 'dsh-session-store must emit session/event');

  const approvalText = await readJsTreeText(join(dshScopeDir, 'dsh-user-approval', 'lib'));
  assert.ok(approvalText.includes('approval/request'), 'dsh-user-approval must dispatch approval/request');

  const clientUiDirs = [
    'dsh-client-ui-conversation',
    'dsh-client-ui-chat',
    'dsh-client-ui-tool',
    'dsh-client-ui-sidebar-right',
    'dsh-client-ui-input-trigger',
    'dsh-client-ui-plugin-manager',
  ];
  const combinedClientUi = (await Promise.all(
    clientUiDirs.map((dir) => readJsTreeText(join(dshScopeDir, dir, 'lib'))),
  )).join('\n');

  for (const token of [
    'conversation.input.dock',
    'conversation.chat.commandview',
    'conversation.chat.node',
    'tool.call.toolview',
    'sidebar.right.pane.tab',
    'sidebar.right.pane.tab.title',
    'plugins.bundle.config',
    'sidebarRight',
    'sidebarRightTabs',
    'inputTriggers',
  ]) {
    assert.ok(combinedClientUi.includes(token), `Client UI contract "${token}" must exist in DSH UI bundles`);
  }
});

test('5. Host modules ship exclusively under the current release, with stable package subpaths', async () => {
  const manifestPath = join(packageDir, 'package.json');
  const pkg = JSON.parse(await readFile(manifestPath, 'utf8'));
  const runtime = `runtime-${pkg.version}`;
  assert.deepEqual(globSync('runtime-*', { cwd: packageDir }), [runtime]);
  const resolve = createRequire(manifestPath).resolve;
  const shipped = new Set(globSync(pkg.files, { cwd: packageDir }).map(file => join(packageDir, file)));
  const client = join(packageDir, 'client.js');
  assert.equal(pkg.exports['./client'], './client.js');
  assert.ok(shipped.has(client));
  for (const readme of ['README.md', 'README.en.md']) assert.ok(shipped.has(join(packageDir, readme)));
  const hostFiles = globSync('**/*.js', { cwd: join(packageDir, runtime) });
  for (const file of ['tool-params.js', 'transcript.js', 'transcript-regex.js', 'edit-plan.js']) {
    assert.ok(hostFiles.includes(file), `Missing private module: ${file}`);
    assert.ok(!Object.values(pkg.exports).includes(`./${runtime}/${file}`));
  }
  assert.ok(!hostFiles.includes('session-query.js'));
  assert.ok(!Object.hasOwn(pkg.exports, './session-query'));
  assert.ok(!hostFiles.includes('focus.js'));
  for (const file of hostFiles) assert.ok(shipped.has(join(packageDir, runtime, file)), file);
  for (const file of shipped) {
    assert.ok(!file.endsWith('.test.mjs') && dirname(file) !== join(packageDir, 'test-support'), file);
    if (file.endsWith('.js') && file !== client) assert.equal(dirname(file), join(packageDir, runtime), file);
  }
  for (const [key, file] of Object.entries(pkg.exports)) {
    if (!file.endsWith('.js')) continue;
    const specifier = key === '.' ? pkg.name : `${pkg.name}/${key.slice(2)}`;
    const resolved = resolve(specifier);
    assert.ok(shipped.has(resolved), `${specifier} must resolve to a published file`);
    if (key !== './client') assert.equal(dirname(resolved), join(packageDir, runtime), key);
  }
});
