/**
 * Native no-sidecar Swarm runtime (`dsh-antigravity-preset/swarm`).
 *
 * When inactive (the default), this plugin adds zero tools, zero prompt tokens,
 * and passes through lifecycle hooks untouched. Once enabled via `/swarm on`,
 * it coordinates multi-agent workers and an append-only @mention board directly
 * over DSH built-in `ctx.subagents`, `sessionProjections`, `approval/request`,
 * and opt-in `.agents/worktrees/<worker>` git worktrees.
 *
 * Registers zero Cordis services so it mounts safely inside an isolated preset.
 * @module dsh-antigravity-preset/swarm
 */

import { randomUUID } from 'node:crypto';
import { loadDefineTool, loadSessionRecordApi, registerConditionalTool, resolveHostModule } from './adapters.js';
import { commandArgumentForGuard } from './tool-params.js';
import {
  STORAGE_DOMAIN_NAME,
  acquireDefaultsDomain,
  formatAvailableRoutes,
  listAvailableRoutes,
  parseRouteSpec,
  readSwarmDefaults,
  validateRoute,
  writeSwarmDefaults,
} from './llm-routes.js';
import {
  SWARM_EVENTS,
  createSwarmProjection,
  createPresetLifecycle,
  findShellMutationReason,
  formatRoute,
  normalizeRoute,
  registerAntigravityCommand,
  sameSelection,
} from './projections.js';
import { registerSwarmApprovalBridge } from './swarm-approval.js';
import {
  createWorkerWorktree,
  getWorktreeAheadCommits,
  getWorktreeDirtyFiles,
  landWorkerWorktree,
  removeWorkerWorktree,
  validateWorkerName,
} from './swarm-worktree.js';

export const name = 'antigravity-swarm';
export const inject = ['tools', 'systemPrompt', 'sessionProjections', 'agents', 'subagents', 'llm'];

const MUTATION_TOOLS = new Set([
  'write_file',
  'edit_file',
  'write',
  'edit',
  'apply_patch',
  'str_replace_editor',
]);
const SIDE_EFFECT_TOOLS = new Set([
  'workflow',
  'schedule_create',
  'schedule_cancel',
  'update_goal',
  'plugin_install',
  'plugin_uninstall',
  'plugin_update',
  'plugin_enable',
  'plugin_disable',
]);
const READ_ONLY_BLOCKED_SWARM_ACTIONS = new Set(['add', 'land', 'kill', 'title']);
const SHELL_TOOLS = new Set(['run_command', 'pwsh', 'bash']);
const RESERVED_SWARM_SUBCOMMANDS = new Set([
  'status', 'help', 'on', 'start', 'off', 'stop', 'title', 'config', 'board', 'kill', 'land',
]);

const SWARM_COMMAND_USAGE = [
  'Usage:',
  '  /swarm status                          Show roster, settings, and board count',
  '  /swarm on [title]                      Enable native Swarm in this session',
  '  /swarm <task>                          Enable Swarm and kick off coordinator on <task>',
  '  /swarm off                             Stop active workers and disable Swarm',
  '  /swarm title <title>                   Set Swarm display title',
  '  /swarm config worktree on|off          Toggle default git worktree isolation (default off)',
  '  /swarm config max-workers <1-16>       Set max concurrent non-killed workers',
  '  /swarm config approval delegate-root|auto-read|strict',
  '  /swarm board [limit]                   Show recent board posts',
  '  /swarm land <name> [auto|ff-only|no-ff]  Merge worker worktree branch into root repo',
  '  /swarm kill <name|all> [force]         Stop a worker (or all) and clean clean worktree',
].join('\n');

function isRootSession(session) {
  return session?.header?.origin !== 'subagent';
}

function tokenizeArgs(rawInput) {
  const tokens = [];
  const pattern = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|(\S+)/g;
  let match;
  while ((match = pattern.exec(rawInput)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }
  return tokens;
}

function clipText(text, max = 140) {
  const singleLine = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (singleLine.length <= max) return singleLine;
  return `${singleLine.slice(0, max - 1)}…`;
}

function clipSwarmTitle(text, max = 35) {
  const singleLine = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (singleLine.length <= max) return singleLine;
  return `${singleLine.slice(0, max)}...`;
}

function activeMembers(state) {
  return Object.values(state.members).filter((member) => member.state !== 'killed');
}

function extractMentions(text, explicitMentions, state) {
  const active = new Set(activeMembers(state).map((member) => member.name));
  const knownTargets = new Set(['coordinator', ...Object.keys(state.members)]);
  const rawTargets = [];

  if (Array.isArray(explicitMentions)) {
    for (const item of explicitMentions) {
      if (typeof item === 'string' && item.trim()) {
        rawTargets.push(item.trim().replace(/^@+/, '').toLowerCase());
      }
    }
  }

  const mentionRegex = /@([a-z0-9][a-z0-9_-]*)/gi;
  let match;
  while ((match = mentionRegex.exec(String(text ?? ''))) !== null) {
    rawTargets.push(match[1].toLowerCase());
  }

  const resolved = new Set();
  for (const target of rawTargets) {
    if (target === 'all') {
      resolved.add('coordinator');
      for (const workerName of active) resolved.add(workerName);
    } else if (knownTargets.has(target)) {
      resolved.add(target);
    }
  }
  return [...resolved];
}

function isQuotaOrRateLimitFailure(failure) {
  if (!failure || typeof failure !== 'object') return false;
  const status = failure.status ?? failure.statusCode ?? failure.httpStatus;
  if (status === 429) return true;
  const text = [
    failure.code,
    failure.kind,
    failure.type,
    failure.message,
    failure.reason,
  ].filter(Boolean).join(' ');
  return /\b429\b|quota|rate[_ -]?limit|too many requests|insufficient[_ -]?quota|capacity|overloaded|exhausted/i.test(text);
}

function buildWorkerPrompt({ workerName, parentName, role = 'worker', brief, workspace, cwd, swarmTitle }) {
  const titleLine = swarmTitle ? ` (${swarmTitle})` : '';
  const workspaceNote = workspace === 'inherit'
    ? 'Workspace: shared root working directory (edits are immediately visible to all members; stay strictly inside your assigned file scope).'
    : `Workspace: isolated git worktree (${workspace}) at ${cwd || 'assigned directory'}. Commit changes before reporting done so @coordinator can land them.`;

  const roleNote = role === 'verifier'
    ? `Role: VERIFIER (READ-ONLY — file editing tools, mutating shell commands, and add/land/kill actions are blocked). Try to break the implementation: inspect diffs, inspect recent board posts via \`swarm(action="board")\`, run tests/checks, look for edge cases or missed requirements, and send concrete bug reports or pass/fail evidence via \`swarm_post\` directly to the author and @${parentName}.`
    : role === 'monitor'
      ? `Role: MONITOR (READ-ONLY — file editing tools, mutating shell commands, and add/land/kill actions are blocked). Inspect recent board state via \`swarm(action="board")\` when woken, spot stalled or conflicting workers, and alert @${parentName} cleanly via \`swarm_post\`.`
      : 'Role: worker. Complete only your assigned slice cleanly and verify your edits before reporting.';

  const swarmCapabilitiesLine = role === 'verifier' || role === 'monitor'
    ? '- You may call `swarm` with action `status`, `board`, `models`, or `model` (on yourself).'
    : '- You may call `swarm` with action `status`, `board`, `models`, `add` (for helper workers reporting back to you), `model` (on yourself or helpers you added), or `kill` (only on helpers you added).';

  return [
    `You are Swarm worker "@${workerName}" (role: ${role}) spawned by @${parentName}${titleLine}.`,
    roleNote,
    workspaceNote,
    '',
    'Collaboration rules:',
    '- Use `swarm_post` with `@' + parentName + '` (or `@coordinator`) to report findings, blockers, or completion.',
    '- Do NOT poll `swarm status` in a loop waiting for replies; end your turn cleanly after reporting or asking and you will be woken if messaged.',
    swarmCapabilitiesLine,
    '',
    'Assignment brief:',
    brief,
  ].join('\n');
}

const STATIC_SWARM_POLICY = `<swarm_mode>
Native Antigravity Swarm is active in this session. Coordinate exclusively via \`swarm\` and \`swarm_post\` (generic \`subagent\`, \`subagent_fork\`, \`send_message\`, and \`workflow\` tools are disabled while Swarm is on); dynamic roster state is intentionally omitted from system instructions to preserve prompt prefix caching.
- Coordinator (@coordinator): inspect live members, recent board posts, available models, and worktree/approval settings via \`swarm(action="status"|"board"|"models")\`; spawn workers via \`swarm(action="add")\` (set \`workspace: "worktree"\` when parallel edits touch overlapping files; spawn \`role: "verifier"\` to independently verify nontrivial edits); review and \`swarm(action="land")\` worktree branches before \`kill\`; send follow-ups via \`swarm_post\`.
- Workers: follow the identity, role constraints, workspace boundary, and brief delivered in your initial prompt and subsequent \`swarm_post\` messages; report findings, blockers, or completion via \`swarm_post\` addressing \`@coordinator\` or your parent; end your turn cleanly after reporting or asking instead of polling \`swarm status\`; only \`kill\` or re-\`model\` helper workers you added.
</swarm_mode>`;

function formatSwarmStatus(state, savedDefaults, hostMaxWorkers) {
  const active = state.enabled ? activeMembers(state) : [];
  const working = active.filter((m) => m.state === 'working').length;
  const defaultWorktree = state.enabled ? state.defaultWorktree : (savedDefaults.defaultWorktree ?? state.defaultWorktree);
  const maxWorkers = state.enabled ? state.maxWorkers : (savedDefaults.maxWorkers ?? state.maxWorkers);
  const approvalPolicy = state.enabled ? state.approvalPolicy : (savedDefaults.approvalPolicy ?? state.approvalPolicy);
  const capLabel = Number.isInteger(hostMaxWorkers)
    ? (hostMaxWorkers < maxWorkers
      ? `${hostMaxWorkers} (configured ${maxWorkers}, host cap ${hostMaxWorkers})`
      : `${maxWorkers} (host cap ${hostMaxWorkers})`)
    : String(maxWorkers);

  const head = state.enabled
    ? `Swarm: ON${state.title ? ` (${state.title})` : ''} | Workers: ${active.length} active (${working} working) | Posts: ${state.totalPosts}`
    : `Swarm: OFF | Default worktree: ${defaultWorktree ? 'on' : 'off'} | Max workers: ${capLabel} | Approval: ${approvalPolicy}`;

  const workers = Object.values(state.members);
  const roster = workers.length === 0
    ? ['Members: (none)']
    : [
      'Members:',
      ...workers.map((m) => `  - ${m.name} [${m.state}${m.role && m.role !== 'worker' ? `/${m.role}` : ''}] parent=${m.parent} model=${formatRoute(m.model)} workspace=${m.workspace}${m.worktreeBranch ? ` branch=${m.worktreeBranch}` : ''}`),
    ];

  return [
    head,
    `Settings: worktree=${defaultWorktree ? 'on' : 'off'} | max-workers=${capLabel} | approval=${approvalPolicy}`,
    ...roster,
    '',
    SWARM_COMMAND_USAGE,
  ].join('\n');
}

function formatSwarmBoard(state, limit = 12) {
  const shown = state.posts.slice(-limit);
  if (shown.length === 0) {
    return `Swarm board (${state.totalPosts} total): (empty)`;
  }
  return [
    `Swarm board (showing ${shown.length} of ${state.totalPosts}):`,
    ...shown.map((p) => {
      const targets = p.to.length > 0 ? ` -> ${p.to.map((t) => `@${t}`).join(', ')}` : '';
      return `  [${p.kind}] @${p.from}${targets}: ${clipText(p.body, 160)}`;
    }),
  ].join('\n');
}

/**
 * Register native Swarm projection, prompt section, `swarm` & `swarm_post` tools,
 * approval bridge, subagent lifecycle observer, and `/swarm` slash command.
 * @param ctx - Cordis preset plugin context.
 */
export async function apply(ctx, config = {}) {
  const [defineTool, { z: zod }, llmMod, sessionMod, brandMod, scopeMod] = await Promise.all([
    loadDefineTool(ctx),
    resolveHostModule(ctx, 'zod'),
    resolveHostModule(ctx, '@deepseek-ai/dsh-llm').catch(() => ({})),
    loadSessionRecordApi(ctx),
    resolveHostModule(ctx, '@deepseek-ai/dsh-brand').catch(() => ({ brandString: (s) => s })),
    resolveHostModule(ctx, '@deepseek-ai/dsh-scope').catch(() => ({})),
  ]);
  const createUserMessage = typeof llmMod?.createUserMessage === 'function'
    ? llmMod.createUserMessage
    : ({ content, source }) => ({ role: 'user', content, source });
  const brandString = typeof brandMod?.brandString === 'function' ? brandMod.brandString : (s) => s;
  const SessionClass = sessionMod?.Session;
  const appendPluginRecord = sessionMod?.appendPluginRecord;

  const recordEvent = (session, type, data) => {
    if (SessionClass && typeof appendPluginRecord === 'function' && session instanceof SessionClass) {
      return appendPluginRecord(session, type, data);
    }
    return session.append(type, data);
  };

  const projectionHandle = await ctx.sessionProjections.register(createSwarmProjection(zod));
  let disposed = false;
  const worktreeRepos = new Map();
  const liveActivations = new Map();
  const inFlightSpawns = new Map();
  const stallTimers = new Map();
  const stallTimeoutMs = Number.isInteger(config?.stallWatchdogMs) && config.stallWatchdogMs > 0
    ? config.stallWatchdogMs
    : 120_000;

  const readState = (session) => projectionHandle.stateOf(session);
  const lifecycle = createPresetLifecycle(ctx, scopeMod, readState, () => disposed);

  function getHostMaxActiveSubagents() {
    const direct = ctx.subagents?.maxActiveSubagents;
    const cap = typeof direct === 'number' ? direct : ctx.subagents?.config?.maxActiveSubagents?.get?.();
    return Number.isInteger(cap) && cap > 0 ? cap : 8;
  }

  function clearStallTimer(rootId) {
    const existing = stallTimers.get(rootId);
    if (existing !== undefined) {
      clearTimeout(existing);
      stallTimers.delete(rootId);
    }
  }

  function scheduleStallCheck(rootAgent) {
    if (!rootAgent?.id || disposed) return;
    clearStallTimer(rootAgent.id);
    const state = readState(rootAgent.session);
    if (!state?.enabled) return;
    const active = activeMembers(state);
    if (active.length === 0 || active.some((m) => m.state === 'working')) return;

    const guard = lifecycle.capture(rootAgent);
    const timer = setTimeout(() => {
      if (stallTimers.get(rootAgent.id) !== timer) return;
      stallTimers.delete(rootAgent.id);
      if (!guard.isCurrent()) return;
      const latest = readState(rootAgent.session);
      const stillActive = activeMembers(latest);
      if (stillActive.length === 0 || stillActive.some((m) => m.state === 'working')) return;

      const summaryNames = stillActive.map((m) => `@${m.name}[${m.state}]`).join(', ');
      recordEvent(rootAgent.session, SWARM_EVENTS.post, {
        id: `post-${randomUUID().slice(0, 8)}`,
        from: 'coordinator',
        to: ['coordinator'],
        body: `Swarm idle alert: all ${stillActive.length} active worker(s) are idle/paused (${summaryNames}). Review outputs or wake members via swarm_post.`,
        kind: 'status',
        ts: Date.now(),
      });
      const monitor = stillActive.find((m) => m.role === 'monitor' && m.sessionId);
      if (monitor) {
        ctx.subagents?.sendMessage?.(
          rootAgent,
          monitor.sessionId,
          [{ type: 'text', text: `[swarm stall check]\nAll ${stillActive.length} active members are idle/paused (${summaryNames}). Inspect board state and alert @coordinator if anything is stuck.` }],
          { signal: new AbortController().signal },
        ).catch(() => {});
      }
    }, stallTimeoutMs);
    timer.unref?.();
    stallTimers.set(rootAgent.id, timer);
  }

  function trackActivation(sessionId, activation) {
    if (!sessionId || !activation) return;
    liveActivations.set(sessionId, activation);
    const drop = () => {
      if (liveActivations.get(sessionId) === activation) {
        liveActivations.delete(sessionId);
      }
    };
    Promise.resolve(activation.result).then(drop, drop);
  }

  async function disposeActivation(sessionId) {
    if (!sessionId) return;
    const activation = liveActivations.get(sessionId);
    liveActivations.delete(sessionId);
    const liveAgent = ctx.agents.get(sessionId);
    try {
      liveAgent?.cancel?.({ kind: 'user' }, { keepInbox: false });
    } catch {
      // Ignore if agent is already cancelled or idle.
    }
    if (typeof liveAgent?.whenIdle === 'function') {
      try {
        await liveAgent.whenIdle();
      } catch {
        // Ignore idle wait failure on teardown.
      }
    }
    if (typeof activation?.dispose === 'function') {
      try {
        await activation.dispose();
      } catch {
        // Ignore teardown errors when closing/disposed.
      }
    }
  }

  /** Roll back only resources acquired by a failed batch; never discard worker changes. */
  async function rollbackWorker({ worktree, activation, sessionId }, caller) {
    if (sessionId) {
      try {
        ctx.subagents?.interrupt?.(sessionId, { kind: 'ancestor', agent: caller });
      } catch {
        // Best-effort interrupt on batch rollback.
      }
      await disposeActivation(sessionId);
    } else if (activation?.dispose) {
      await activation.dispose().catch(() => {});
    }
    if (worktree) {
      const result = await removeWorkerWorktree(worktree).catch(() => null);
      if (result?.removed) worktreeRepos.delete(worktree.worktreePath);
    }
  }

  function resolveRoot(agent) {
    if (!agent) return undefined;
    if (typeof ctx.subagents?.rootOf === 'function') {
      try {
        return ctx.subagents.rootOf(agent);
      } catch {
        // Fall through when operating on standalone/mock agents in tests.
      }
    }
    if (agent.session?.header?.origin === 'subagent') {
      const parentId = agent.session?.header?.parentSession;
      if (parentId) {
        const parentAgent = ctx.agents.get(parentId);
        if (parentAgent) return resolveRoot(parentAgent);
      }
    }
    return agent;
  }

  function workerNameOf(agent, state) {
    if (!agent) return undefined;
    for (const member of Object.values(state?.members ?? {})) {
      if (member.sessionId === agent.id) return member.name;
    }
    if (typeof ctx.subagents?.namesOf === 'function') {
      try {
        const names = ctx.subagents.namesOf(agent);
        const raw = typeof names?.self === 'string'
          ? names.self
          : (typeof names?.name === 'string' ? names.name : '');
        const leaf = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
        if (leaf && leaf !== 'lead') return leaf;
      } catch {
        // Ignore when not registered in live subagent tree.
      }
    }
    return undefined;
  }

  function callerIdentity(agent, root, state) {
    if (!agent || !root) return { isCoordinator: false, callerName: '' };
    if (agent.id === root.id) return { isCoordinator: true, callerName: 'coordinator' };
    return { isCoordinator: false, callerName: workerNameOf(agent, state) ?? agent.id };
  }

  function isSwarmActive(agent) {
    const root = resolveRoot(agent);
    return Boolean(root?.session && readState(root.session).enabled === true);
  }

  async function ensureDefaultsDomain() {
    const storageDomain = typeof ctx.get === 'function' ? ctx.get('storageDomain') : ctx.storageDomain;
    const existing = storageDomain?.get?.(STORAGE_DOMAIN_NAME);
    if (existing) return existing;
    const { domain } = await acquireDefaultsDomain(ctx, zod);
    return domain;
  }

  async function killWorker({ caller, callerName, isRoot, root, state, guard, workerName, reason, force = false, allowDirtyPreserve = false }) {
    guard.assertCurrent();
    const member = state.members[workerName];
    if (!member) {
      throw new Error(`Swarm worker "${workerName}" does not exist.`);
    }
    if (member.state === 'killed') {
      throw new Error(`Swarm worker "${workerName}" is already killed.`);
    }
    if (!isRoot && member.parent !== callerName) {
      throw new Error(`Worker "${callerName}" can only kill helper workers it added (owner of "${workerName}" is "${member.parent}").`);
    }

    if (member.worktreePath && !force && !allowDirtyPreserve) {
      const dirtyFiles = await getWorktreeDirtyFiles(member.worktreePath).catch(() => null);
      if (Array.isArray(dirtyFiles) && dirtyFiles.length > 0) {
        throw new Error(
          `Cannot kill "@${workerName}": worktree has ${dirtyFiles.length} uncommitted file(s). Commit and run swarm(action="land") first, or pass force=true to discard.`,
        );
      }
      const aheadCommits = await getWorktreeAheadCommits({
        repoRoot: worktreeRepos.get(member.worktreePath),
        worktreePath: member.worktreePath,
        branch: member.worktreeBranch,
      }).catch(() => 0);
      if (aheadCommits > 0) {
        throw new Error(
          `Cannot kill "@${workerName}": worktree branch "${member.worktreeBranch}" has ${aheadCommits} unmerged commit(s) ahead of HEAD. Run swarm(action="land", name="${workerName}") first, or pass force=true to discard.`,
        );
      }
    }

    guard.assertCurrent();
    if (member.sessionId && typeof ctx.subagents?.interrupt === 'function') {
      try {
        ctx.subagents.interrupt(member.sessionId, { kind: 'ancestor', agent: caller });
      } catch {
        // Worker may already be inactive or unloaded.
      }
    }
    if (member.sessionId) {
      await disposeActivation(member.sessionId);
      guard.assertCurrent();
    }

    let worktreeResult = { removed: true };
    if (member.worktreePath) {
      worktreeResult = await removeWorkerWorktree({
        assertCurrent: guard.assertCurrent,
        repoRoot: worktreeRepos.get(member.worktreePath),
        worktreePath: member.worktreePath,
        branch: member.worktreeBranch,
        force,
      });
      if (worktreeResult.removed) {
        worktreeRepos.delete(member.worktreePath);
      }
    }

    guard.assertCurrent();
    recordEvent(root.session, SWARM_EVENTS.member, {
      name: workerName,
      state: 'killed',
      ...(worktreeResult.removed ? { worktreePath: null, worktreeBranch: null } : {}),
      updatedAt: Date.now(),
    });
    const preserveNote = !worktreeResult.removed && member.worktreePath
      ? (worktreeResult.unmerged
        ? ` (unmerged worktree with ${worktreeResult.aheadCommits} commit(s) on ${member.worktreeBranch} preserved at ${member.worktreePath})`
        : ` (uncommitted worktree preserved at ${member.worktreePath})`)
      : '';
    recordEvent(root.session, SWARM_EVENTS.post, {
      id: `post-${randomUUID().slice(0, 8)}`,
      from: callerName,
      to: [workerName],
      body: (reason || `Terminated worker @${workerName}.`) + preserveNote,
      kind: 'status',
      ts: Date.now(),
    });

    return { member, worktreeResult };
  }

  // ── Approval Bridge, Exclusive Guard, Model Sync & Lifecycle Observers ─────
  const offApproval = registerSwarmApprovalBridge(ctx, {
    capture: lifecycle.capture,
    resolveRoot,
    readState,
    workerNameOf,
    recordEvent,
  });

  ctx.on('tools/pre-execute', async (exec, next) => {
    if (!exec?.agent) return next();
    const root = resolveRoot(exec.agent);
    if (!root) return next();
    const state = readState(root.session);
    if (!state?.enabled) return next();

    if (exec.name === 'subagent' || exec.name === 'subagent_fork') {
      return {
        kind: 'deny',
        reason: 'Swarm is active in this session. Use `swarm(action="add")` instead of generic subagent tools so workers appear on the shared board.',
      };
    }
    if (exec.name === 'send_message') {
      return {
        kind: 'deny',
        reason: 'Swarm is active in this session. Use `swarm_post` with @mentions instead of generic `send_message`.',
      };
    }
    if (exec.name === 'workflow') {
      return {
        kind: 'deny',
        reason: 'Swarm is active in this session. Use `swarm(action="add")` instead of `workflow` so workers share the Swarm board and capacity pool (run `/swarm off` to use `workflow`).',
      };
    }

    if (exec.agent.id !== root.id) {
      const wName = workerNameOf(exec.agent, state);
      const member = wName ? state.members[wName] : undefined;
      if (member && (member.role === 'verifier' || member.role === 'monitor')) {
        if (MUTATION_TOOLS.has(exec.name)) {
          return {
            kind: 'deny',
            reason: `Swarm ${member.role} "@${member.name}" is read-only. Report issues via swarm_post instead of editing files.`,
          };
        }
        if (SIDE_EFFECT_TOOLS.has(exec.name)) {
          return {
            kind: 'deny',
            reason: `Swarm ${member.role} "@${member.name}" is read-only: blocked side-effect tool "${exec.name}".`,
          };
        }
        if (exec.name === 'swarm' && READ_ONLY_BLOCKED_SWARM_ACTIONS.has(exec.arguments?.action)) {
          return {
            kind: 'deny',
            reason: `Swarm ${member.role} "@${member.name}" is read-only: cannot run swarm(action="${exec.arguments.action}").`,
          };
        }
        if (SHELL_TOOLS.has(exec.name)) {
          const cmd = commandArgumentForGuard(exec.name, exec.arguments);
          const mutationReason = findShellMutationReason(cmd);
          if (mutationReason) {
            return {
              kind: 'deny',
              reason: `Swarm ${member.role} "@${member.name}" is read-only: blocked ${mutationReason}.`,
            };
          }
        }
      }
    }

    return next();
  });

  ctx.on('agent/pre-step', async ({ agent, modelSelection }, next) => {
    if (agent && agent.session?.header?.origin === 'subagent') {
      const root = resolveRoot(agent);
      if (root && root.id !== agent.id) {
        const state = readState(root.session);
        if (state?.enabled) {
          const wName = workerNameOf(agent, state);
          const member = wName ? state.members[wName] : undefined;
          if (member?.model && member.state !== 'killed' && !sameSelection(modelSelection, member.model)) {
            agent.model?.select?.(member.model);
          }
        }
      }
    }
    return next();
  });

  ctx.on('agent/request-finish', async (event, next) => {
    const agent = event?.agent;
    const reason = event?.reason;
    const failure = (reason?.kind === 'error' || reason?.kind === 'aborted') ? reason.failure : undefined;
    if (agent && agent.session?.header?.origin === 'subagent' && failure && isQuotaOrRateLimitFailure(failure)) {
      const root = resolveRoot(agent);
      if (root && root.id !== agent.id) {
        const state = readState(root.session);
        if (state?.enabled) {
          const wName = workerNameOf(agent, state);
          const member = wName ? state.members[wName] : undefined;
          if (member && member.state !== 'killed' && member.state !== 'paused') {
            recordEvent(root.session, SWARM_EVENTS.member, {
              name: member.name,
              state: 'paused',
              updatedAt: Date.now(),
            });
            recordEvent(root.session, SWARM_EVENTS.post, {
              id: `post-${randomUUID().slice(0, 8)}`,
              from: member.name,
              to: ['coordinator'],
              body: `@coordinator Worker @${member.name} hit rate-limit/quota (${clipText(failure?.message || failure?.code || '429', 90)}) and is paused. Run swarm(action="model", name="${member.name}", model="...") to switch models.`,
              kind: 'status',
              ts: Date.now(),
            });
            scheduleStallCheck(root);
          }
        }
      }
    }
    return next();
  });

  ctx.on('session/event', (session, event) => {
    if (event?.type !== 'turn/start' && event?.type !== 'turn/end') return;
    if (session?.header?.origin !== 'subagent') return;
    const agent = ctx.agents.get(session.id);
    const resolvedRoot = agent ? resolveRoot(agent) : null;
    const candidates = resolvedRoot
      ? [resolvedRoot]
      : (ctx.agents.list?.() ?? []).filter((a) => isRootSession(a.session));
    const pending = candidates.map(root => [root, lifecycle.capture(root)]);
    queueMicrotask(() => {
      const nextWorkerState = event.type === 'turn/start' ? 'working' : 'waiting';
      for (const [rootCandidate, guard] of pending) {
        if (!guard.isCurrent()) continue;
        const state = readState(rootCandidate.session);
        for (const member of Object.values(state.members)) {
          if (member.sessionId !== session.id || member.state === 'killed') continue;
          if (nextWorkerState === 'waiting' && member.state === 'paused') {
            scheduleStallCheck(rootCandidate);
            return;
          }
          if (member.state !== nextWorkerState) {
            recordEvent(rootCandidate.session, SWARM_EVENTS.member, {
              name: member.name,
              state: nextWorkerState,
              updatedAt: Date.now(),
            });
          }
          if (nextWorkerState === 'working') clearStallTimer(rootCandidate.id);
          else scheduleStallCheck(rootCandidate);
          return;
        }
      }
    });
  });

  ctx.effect?.(() => () => {
    disposed = true;
    if (typeof offApproval === 'function') offApproval();
    for (const timer of stallTimers.values()) clearTimeout(timer);
    stallTimers.clear();
    for (const activation of liveActivations.values()) {
      activation?.dispose?.().catch?.(() => {});
    }
    liveActivations.clear();
    inFlightSpawns.clear();
    worktreeRepos.clear();
  }, 'antigravity-swarm: lifecycle');

  // ── System Prompt Section (0 tokens when OFF, 100% static when ON) ───────────
  ctx.systemPrompt.section({
    name: 'antigravity:swarm',
    order: (ctx.systemPrompt.getSectionOrder?.('TEAM_POLICY') ?? 600) + 10,
    interpolate: false,
    text: ({ agent }) => (isSwarmActive(agent) ? STATIC_SWARM_POLICY : ''),
  });

  // ── Conditional Swarm Tools (0 tools admitted when OFF) ─────────────────────
  function registerClosedTool(definition, options) {
    const tool = defineTool(definition);
    tool.parameters.additionalProperties = false;
    registerConditionalTool(ctx, tool, options?.when);
  }

  registerClosedTool({
    name: 'swarm',
    description: 'Manage the native Swarm cluster: inspect status/board/models, spawn named workers (or n/tasks groups), switch models on waiting/paused workers, land worktree branches, set swarm title, or kill finished workers.',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['status', 'board', 'models', 'add', 'model', 'kill', 'land', 'title'],
        description: 'Operation to perform on the Swarm.',
      },
      name: {
        type: 'string',
        description: 'Worker roster name (for add, model, kill, land; base name when n > 1 or tasks is set).',
      },
      brief: {
        type: 'string',
        description: 'Public assignment for add: what the worker owns and what done looks like.',
      },
      model: {
        type: 'string',
        description: 'Route string like provider/model or provider/model@effort (for add or model).',
      },
      workspace: {
        type: 'string',
        enum: ['inherit', 'worktree', 'share', 'branch'],
        description: 'Workspace mode for add: inherit (shared dir, default) or worktree/share/branch (isolated git worktree).',
      },
      role: {
        type: 'string',
        enum: ['worker', 'verifier', 'monitor'],
        description: 'Worker role for add: worker (default), verifier (read-only), or monitor (read-only stall watcher).',
      },
      fork: {
        type: 'string',
        description: 'Optional fork source ("coordinator" or the calling worker\'s own name) to inherit caller context when fork provider is available.',
      },
      n: {
        type: 'integer',
        description: 'Spawn N homogeneous worker copies (1-8, named <name>-1 .. <name>-N) sharing the brief.',
      },
      tasks: {
        type: 'array',
        items: { type: 'string' },
        description: 'Spawn sharded workers (<name>-1 .. <name>-K), combining each slice with brief.',
      },
      title: {
        type: 'string',
        description: 'Swarm display title (coordinator-only, for action="title").',
      },
      force: {
        type: 'boolean',
        description: 'For action="kill": discard uncommitted changes in worker worktree (default false).',
      },
      strategy: {
        type: 'string',
        enum: ['auto', 'ff-only', 'no-ff'],
        description: 'For action="land": git merge strategy (default auto).',
      },
      all: {
        type: 'boolean',
        description: 'For action="models": list more models per provider.',
      },
      limit: {
        type: 'integer',
        description: 'For action="board": maximum number of recent posts to return (1-50, default 20).',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          ok: { type: 'boolean', required: true },
          action: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.summary || JSON.stringify(value),
      }],
    },
    async execute(args, exec) {
      const caller = exec.agent;
      const root = resolveRoot(caller);
      if (!caller || !root) {
        throw new Error('swarm tool requires a calling live Agent');
      }
      const state = readState(root.session);
      if (!state.enabled) {
        throw new Error('Swarm is not enabled in this session. Ask the user to run /swarm on.');
      }
      const guard = lifecycle.capture(root, exec.signal);
      guard.assertCurrent();
      const { isCoordinator, callerName } = callerIdentity(caller, root, state);
      const callerRole = isCoordinator ? 'coordinator' : (state.members[callerName]?.role ?? 'worker');
      if ((callerRole === 'verifier' || callerRole === 'monitor') && READ_ONLY_BLOCKED_SWARM_ACTIONS.has(args.action)) {
        throw new Error(`Read-only Swarm ${callerRole} "@${callerName}" cannot execute swarm(action="${args.action}").`);
      }

      if (args.action === 'status') {
        const configuredMaxWorkers = state.maxWorkers;
        const hostMaxActiveSubagents = getHostMaxActiveSubagents();
        const effectiveMaxWorkers = Math.min(configuredMaxWorkers, hostMaxActiveSubagents);
        const capSummary = hostMaxActiveSubagents < configuredMaxWorkers
          ? `maxWorkers=${effectiveMaxWorkers} (configured=${configuredMaxWorkers}, hostMaxActiveSubagents=${hostMaxActiveSubagents})`
          : `maxWorkers=${effectiveMaxWorkers} (hostMaxActiveSubagents=${hostMaxActiveSubagents})`;
        const roster = Object.values(state.members).map((m) => ({
          name: m.name,
          parent: m.parent,
          role: m.role ?? 'worker',
          state: m.state,
          model: formatRoute(m.model),
          workspace: m.workspace,
          ...(m.worktreePath ? { worktreePath: m.worktreePath } : {}),
          ...(m.worktreeBranch ? { worktreeBranch: m.worktreeBranch } : {}),
        }));
        const summary = [
          `Swarm${state.title ? ` (${state.title})` : ''}: ${roster.length} member(s), ${state.totalPosts} post(s), ${capSummary}, approval=${state.approvalPolicy}, defaultWorktree=${state.defaultWorktree}`,
          ...roster.map((m) => `- @${m.name} [${m.state}${m.role !== 'worker' ? `/${m.role}` : ''}] parent=@${m.parent} model=${m.model} workspace=${m.workspace}`),
        ].join('\n');
        return {
          ok: true,
          action: 'status',
          title: state.title,
          defaultWorktree: state.defaultWorktree,
          maxWorkers: effectiveMaxWorkers,
          configuredMaxWorkers,
          hostMaxActiveSubagents,
          effectiveMaxWorkers,
          approvalPolicy: state.approvalPolicy,
          totalPosts: state.totalPosts,
          members: roster,
          summary,
        };
      }

      if (args.action === 'board') {
        const limit = Number.isInteger(args.limit) && args.limit > 0 ? Math.min(args.limit, 50) : 20;
        const posts = state.posts.slice(-limit);
        return {
          ok: true,
          action: 'board',
          totalPosts: state.totalPosts,
          shown: posts.length,
          posts,
          summary: formatSwarmBoard(state, limit),
        };
      }

      if (args.action === 'models') {
        const catalog = await listAvailableRoutes(ctx.llm);
        const formatted = formatAvailableRoutes(catalog, args.all ? 40 : 12);
        return {
          ok: true,
          action: 'models',
          providers: catalog,
          summary: `Available Swarm model routes:\n${formatted}`,
        };
      }

      if (args.action === 'title') {
        if (!isCoordinator) {
          throw new Error('Only the coordinator can change the Swarm title.');
        }
        const title = typeof args.title === 'string' ? args.title.trim() : '';
        if (!title) {
          throw new Error('swarm(action="title") requires a non-empty title.');
        }
        recordEvent(root.session, SWARM_EVENTS.config, { title });
        return {
          ok: true,
          action: 'title',
          title,
          summary: `Swarm title set to "${title}".`,
        };
      }

      if (args.action === 'add') {
        const baseName = typeof args.name === 'string' ? args.name.trim() : '';
        const brief = typeof args.brief === 'string' ? args.brief.trim() : '';
        if (!baseName || !brief) {
          throw new Error('swarm(action="add") requires non-empty `name` and `brief`.');
        }
        const role = args.role ?? 'worker';

        let targets;
        if (Array.isArray(args.tasks) && args.tasks.length > 0) {
          if (args.tasks.length > 8) {
            throw new Error('swarm(action="add") supports at most 8 tasks at once.');
          }
          targets = args.tasks.map((slice, idx) => ({
            name: validateWorkerName(`${baseName}-${idx + 1}`),
            brief: `${brief}\n\nAssigned slice: ${String(slice).trim()}`,
          }));
        } else if (args.n !== undefined) {
          if (!Number.isInteger(args.n) || args.n < 1 || args.n > 8) {
            throw new Error('swarm(action="add") requires `n` to be an integer between 1 and 8.');
          }
          targets = args.n > 1
            ? Array.from({ length: args.n }, (_, idx) => ({
              name: validateWorkerName(`${baseName}-${idx + 1}`),
              brief: `${brief}\n\n(Worker copy ${idx + 1} of ${args.n})`,
            }))
            : [{ name: validateWorkerName(baseName), brief }];
        } else {
          targets = [{ name: validateWorkerName(baseName), brief }];
        }

        let provider = 'spawn';
        let forkFallback = false;
        if (typeof args.fork === 'string' && args.fork.trim()) {
          const forkSource = args.fork.trim().replace(/^@+/, '');
          if (forkSource !== 'coordinator' && forkSource !== callerName) {
            throw new Error(
              `Swarm fork only supports inheriting the caller's own context ("coordinator" or "${callerName}"), got "${forkSource}". Omit fork to spawn fresh.`,
            );
          }
          if (forkSource === 'coordinator' && !isCoordinator) {
            throw new Error(
              `Worker "@${callerName}" cannot fork "@coordinator"'s context; pass fork="${callerName}" or omit fork to spawn fresh.`,
            );
          }
          const forkAvailable = typeof ctx.subagents?.getProvider === 'function'
            && ctx.subagents.getProvider('fork') !== undefined;
          if (forkAvailable) {
            provider = 'fork';
          } else {
            forkFallback = true;
          }
        }

        const reservedSet = inFlightSpawns.get(root.id) ?? new Set();
        const currentActive = activeMembers(state);
        const hostCap = getHostMaxActiveSubagents();
        const effectiveCap = Math.min(state.maxWorkers, hostCap);
        const inFlightCount = reservedSet.size;
        if (currentActive.length + inFlightCount + targets.length > effectiveCap) {
          throw new Error(
            `Cannot spawn ${targets.length} worker(s): active count (${currentActive.length})${inFlightCount > 0 ? ` + in-flight (${inFlightCount})` : ''} + ${targets.length} exceeds cap (${effectiveCap}; maxWorkers=${state.maxWorkers}, hostMaxActiveSubagents=${hostCap}).`,
          );
        }

        const seenNew = new Set();
        for (const t of targets) {
          if (seenNew.has(t.name)) {
            throw new Error(`Duplicate worker name "${t.name}" in spawn batch.`);
          }
          seenNew.add(t.name);
          const existing = state.members[t.name];
          if ((existing && existing.state !== 'killed') || reservedSet.has(t.name)) {
            throw new Error(
              existing && existing.state !== 'killed'
                ? `Swarm worker "@${t.name}" already exists (state: ${existing.state}).`
                : `Swarm worker "@${t.name}" is already being spawned.`,
            );
          }
        }

        for (const t of targets) reservedSet.add(t.name);
        inFlightSpawns.set(root.id, reservedSet);

        try {
          let route = caller.model?.current?.() ? normalizeRoute(caller.model.current()) : null;
          if (typeof args.model === 'string' && args.model.trim()) {
            route = await validateRoute(
              ctx.llm,
              parseRouteSpec(args.model, caller.model?.current?.()?.provider),
              exec.signal,
            );
          }

          guard.assertCurrent();
          const workspace = args.workspace ?? (state.defaultWorktree ? 'worktree' : 'inherit');
          const needsWorktree = workspace === 'worktree' || workspace === 'share' || workspace === 'branch';
          const workingDirSvc = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : ctx.workingDirectory;
          const parentCwd = needsWorktree
            ? (typeof workingDirSvc?.ensure === 'function'
              ? await workingDirSvc.ensure(caller, exec.signal)
              : (caller.session?.header?.cwd || process.cwd()))
            : undefined;

          const createdBatch = [];
          try {
            for (const target of targets) {
              guard.assertCurrent();
              let worktree = null;
              if (needsWorktree) {
                worktree = await createWorkerWorktree({
                  assertCurrent: guard.assertCurrent,
                  cwd: parentCwd,
                  workerName: target.name,
                  mode: workspace,
                });
                worktreeRepos.set(worktree.worktreePath, worktree.repoRoot);
              }

              const item = { target, worktree };
              createdBatch.push(item);
              guard.assertCurrent();
              const activation = await ctx.subagents.startActivation({
                provider,
                parent: caller,
                name: target.name,
                label: clipText(target.brief, 80),
                ...(worktree ? { cwd: worktree.worktreePath } : {}),
                prompt: [{
                  type: 'text',
                  text: buildWorkerPrompt({
                    workerName: target.name,
                    parentName: callerName,
                    role,
                    brief: target.brief,
                    workspace,
                    cwd: worktree?.worktreePath ?? parentCwd,
                    swarmTitle: state.title,
                  }),
                }],
                ...(route ? { agentOptions: route } : {}),
                signal: exec.signal,
                delivery: 'parent',
              });
              item.sessionId = activation?.childId ?? activation?.id ?? null;
              item.activation = activation;
              trackActivation(item.sessionId, activation);
              guard.assertCurrent();
            }
          } catch (batchError) {
            for (const item of createdBatch.reverse()) await rollbackWorker(item, caller);
            throw batchError;
          }

          clearStallTimer(root.id);
          const spawned = [];
          for (const { target, worktree, sessionId } of createdBatch) {
            recordEvent(root.session, SWARM_EVENTS.member, {
              name: target.name,
              sessionId,
              parent: callerName,
              role,
              model: route,
              workspace,
              worktreePath: worktree?.worktreePath ?? null,
              worktreeBranch: worktree?.branch ?? null,
              state: 'working',
              brief: clipText(target.brief, 240),
              updatedAt: Date.now(),
            });
            recordEvent(root.session, SWARM_EVENTS.post, {
              id: `post-${randomUUID().slice(0, 8)}`,
              from: callerName,
              to: [target.name],
              body: `@${target.name} ${target.brief}`,
              kind: 'brief',
              ts: Date.now(),
            });
            spawned.push({
              name: target.name,
              role,
              sessionId,
              model: formatRoute(route),
              workspace,
              ...(worktree ? { worktreePath: worktree.worktreePath, worktreeBranch: worktree.branch } : {}),
            });
          }

          const forkNote = forkFallback ? ' [note: fork provider unavailable; spawned fresh]' : '';
          return {
            ok: true,
            action: 'add',
            spawned,
            ...(forkFallback ? { forkFallback: true } : {}),
            summary: `Spawned ${spawned.length} worker(s): ${spawned.map((w) => `@${w.name} (${w.role}, ${w.model}, ${w.workspace})`).join(', ')}${forkNote}`,
          };
        } finally {
          for (const t of targets) reservedSet.delete(t.name);
          if (reservedSet.size === 0 && inFlightSpawns.get(root.id) === reservedSet) {
            inFlightSpawns.delete(root.id);
          }
        }
      }

      if (args.action === 'model') {
        if (typeof args.model !== 'string' || !args.model.trim()) {
          throw new Error('swarm(action="model") requires a non-empty `model` route.');
        }
        const targetName = typeof args.name === 'string' && args.name.trim()
          ? args.name.trim().replace(/^@+/, '')
          : callerName;

        const nextRoute = await validateRoute(
          ctx.llm,
          parseRouteSpec(args.model, caller.model?.current?.()?.provider),
          exec.signal,
        );

        guard.assertCurrent();
        if (targetName === 'coordinator') {
          if (!isCoordinator) {
            throw new Error('Only the coordinator can switch its own model.');
          }
          root.model.select(nextRoute);
          recordEvent(root.session, SWARM_EVENTS.post, {
            id: `post-${randomUUID().slice(0, 8)}`,
            from: callerName,
            to: ['coordinator'],
            body: `Switched @coordinator model to ${formatRoute(nextRoute)}.`,
            kind: 'status',
            ts: Date.now(),
          });
          return {
            ok: true,
            action: 'model',
            target: 'coordinator',
            model: formatRoute(nextRoute),
            summary: `Switched @coordinator to ${formatRoute(nextRoute)}.`,
          };
        }

        const member = readState(root.session).members[targetName];
        if (!member) {
          throw new Error(`Swarm worker "${targetName}" does not exist.`);
        }
        if (member.state === 'killed') {
          throw new Error(`Cannot switch model on killed worker "@${targetName}".`);
        }
        if (!isCoordinator && targetName !== callerName && member.parent !== callerName) {
          throw new Error(`Worker "${callerName}" cannot change model for "@${targetName}" (owner: @${member.parent}).`);
        }
        if (targetName !== callerName && member.state === 'working') {
          throw new Error(`Cannot switch model while "@${targetName}" is working; wait until it is waiting, paused, or stopped.`);
        }

        const liveTarget = member.sessionId ? ctx.agents.get(member.sessionId) : undefined;
        liveTarget?.model?.select?.(nextRoute);

        recordEvent(root.session, SWARM_EVENTS.member, {
          name: targetName,
          model: nextRoute,
          ...(member.state === 'paused' ? { state: 'waiting' } : {}),
          updatedAt: Date.now(),
        });
        recordEvent(root.session, SWARM_EVENTS.post, {
          id: `post-${randomUUID().slice(0, 8)}`,
          from: callerName,
          to: [targetName],
          body: `Switched @${targetName} model to ${formatRoute(nextRoute)}.`,
          kind: 'status',
          ts: Date.now(),
        });

        return {
          ok: true,
          action: 'model',
          target: targetName,
          model: formatRoute(nextRoute),
          applied: liveTarget ? 'immediate' : 'on-next-wake',
          summary: `Switched @${targetName} to ${formatRoute(nextRoute)}.`,
        };
      }

      if (args.action === 'land') {
        if (!isCoordinator) {
          throw new Error('Only the coordinator can land worker branches into the root repository.');
        }
        const targetName = typeof args.name === 'string' ? args.name.trim().replace(/^@+/, '') : '';
        if (!targetName) {
          throw new Error('swarm(action="land") requires a worker `name`.');
        }
        const member = state.members[targetName];
        if (!member) {
          throw new Error(`Swarm worker "${targetName}" does not exist.`);
        }
        if (member.state === 'working') {
          throw new Error(`Cannot land "@${targetName}" while it is working; wait until it finishes.`);
        }
        if (!member.worktreeBranch) {
          throw new Error(`Worker "@${targetName}" has no worktree branch to land (workspace: ${member.workspace}).`);
        }
        const landed = await landWorkerWorktree({
          assertCurrent: guard.assertCurrent,
          repoRoot: member.worktreePath ? worktreeRepos.get(member.worktreePath) : undefined,
          worktreePath: member.worktreePath,
          branch: member.worktreeBranch,
          strategy: args.strategy ?? 'auto',
        });
        guard.assertCurrent();
        if (!landed.landed) {
          throw new Error(landed.error || `Failed to land @${targetName} (${member.worktreeBranch}).`);
        }
        const targetHead = landed.targetBranch || 'HEAD';
        recordEvent(root.session, SWARM_EVENTS.post, {
          id: `post-${randomUUID().slice(0, 8)}`,
          from: 'coordinator',
          to: [targetName],
          body: landed.commits === 0
            ? `Checked @${targetName} (${landed.branch}) against ${targetHead}: no new commits ahead of HEAD.`
            : `Landed ${landed.commits} commit(s) from @${targetName} (${landed.branch}) into ${targetHead} (${landed.strategy}).`,
          kind: 'status',
          ts: Date.now(),
        });
        return {
          ok: true,
          action: 'land',
          target: targetName,
          branch: landed.branch,
          targetBranch: landed.targetBranch,
          commits: landed.commits,
          strategy: landed.strategy,
          summary: landed.commits === 0
            ? `Worker @${targetName} (${landed.branch}) had no new commits to merge into ${targetHead}.`
            : `Landed ${landed.commits} commit(s) from @${targetName} (${landed.branch}) into ${targetHead} (${landed.strategy}). Run swarm(action="kill", name="${targetName}") to clean up its worktree.`,
        };
      }

      if (args.action === 'kill') {
        const targetName = typeof args.name === 'string' ? args.name.trim().replace(/^@+/, '') : '';
        if (!targetName) {
          throw new Error('swarm(action="kill") requires a worker `name`.');
        }
        if (targetName === 'coordinator') {
          throw new Error('Cannot kill coordinator.');
        }
        await killWorker({
          guard,
          caller,
          callerName,
          isRoot: isCoordinator,
          root,
          state,
          workerName: targetName,
          force: args.force === true,
        });
        return {
          ok: true,
          action: 'kill',
          target: targetName,
          summary: `Killed worker @${targetName}.`,
        };
      }

      throw new Error(`Unsupported swarm action "${String(args.action)}".`);
    },
    presentCall: (args) => ({
      card: 'generic',
      title: `Swarm: ${args.action || 'manage'}`,
      kind: 'other',
      rawInput: args,
    }),
  }, { when: ({ agent }) => isSwarmActive(agent) });

  registerClosedTool({
    name: 'swarm_post',
    description: 'Post a message to the Swarm board and wake mentioned members (@worker, @coordinator, @all).',
    parameters: {
      message: {
        type: 'string',
        required: true,
        description: 'Message to publish on the shared Swarm board; include @name or @all to notify targets.',
      },
      mentions: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional explicit list of member names to wake in addition to @mentions in message.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          postId: { type: 'string', required: true },
          from: { type: 'string', required: true },
          delivered: { type: 'array', required: true, items: { type: 'string' } },
          skipped: { type: 'array', required: true, items: { type: 'string' } },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `Posted by @${value.from}${value.delivered.length ? ` (delivered to ${value.delivered.map((d) => `@${d}`).join(', ')})` : ''}`,
      }],
    },
    async execute(args, exec) {
      const caller = exec.agent;
      const root = resolveRoot(caller);
      if (!caller || !root) {
        throw new Error('swarm_post requires a calling live Agent');
      }
      const state = readState(root.session);
      if (!state.enabled) {
        throw new Error('Swarm is not enabled in this session.');
      }
      const guard = lifecycle.capture(root, exec.signal);
      guard.assertCurrent();
      const message = typeof args.message === 'string' ? args.message.trim() : '';
      if (!message) {
        throw new Error('swarm_post requires a non-empty `message`.');
      }

      const { callerName } = callerIdentity(caller, root, state);
      const targets = extractMentions(message, args.mentions, state);
      const postId = `post-${randomUUID().slice(0, 8)}`;

      recordEvent(root.session, SWARM_EVENTS.post, {
        id: postId,
        from: callerName,
        to: targets,
        body: message,
        kind: 'post',
        ts: Date.now(),
      });

      const delivered = [];
      const skipped = [];
      for (const target of targets) {
        if (target === callerName) {
          skipped.push(target);
          continue;
        }
        const member = target === 'coordinator' ? null : state.members[target];
        if (target !== 'coordinator' && (!member || member.state === 'killed' || !member.sessionId)) {
          skipped.push(target);
          continue;
        }
        const targetSessionId = target === 'coordinator' ? root.id : member.sessionId;
        try {
          await ctx.subagents.sendMessage(
            caller,
            targetSessionId,
            [{ type: 'text', text: `[swarm board | from @${callerName}]\n${message}` }],
            { signal: exec.signal },
          );
          guard.assertCurrent();
          delivered.push(target);
          if (target === 'coordinator') {
            clearStallTimer(root.id);
          } else if (member) {
            const woken = ctx.agents.get(targetSessionId);
            if (member.model && woken?.model?.select && !sameSelection(woken.model.current(), member.model)) {
              woken.model.select(member.model);
            }
            if (member.state !== 'working') {
              clearStallTimer(root.id);
              recordEvent(root.session, SWARM_EVENTS.member, {
                name: target,
                state: 'working',
                updatedAt: Date.now(),
              });
            }
          }
        } catch {
          guard.assertCurrent();
          skipped.push(target);
        }
      }

      return {
        ok: true,
        postId,
        from: callerName,
        delivered,
        skipped,
      };
    },
    presentCall: (args) => ({
      card: 'generic',
      title: 'Post to Swarm board',
      kind: 'other',
      rawInput: args,
    }),
  }, { when: ({ agent }) => isSwarmActive(agent) });

  // ── Optional /swarm Slash Command ───────────────────────────────────────────
  ctx.effect(() => registerAntigravityCommand(ctx, {
    name: 'swarm',
    description: 'Enable or manage native multi-agent Swarm collaboration',
    hint: '[on|off|status|title|config|board|land|kill|<task>]',
    handler: lifecycle.command(async ({ agent, rawInput }, guard) => {
        if (!isRootSession(agent?.session)) {
          return { kind: 'error', text: '/swarm can only be used in the root session.' };
        }
        const tokens = tokenizeArgs(rawInput);
        const sub = (tokens[0] ?? 'status').toLowerCase();
        const domain = await ensureDefaultsDomain();
        guard.assertCurrent();
        const saved = readSwarmDefaults(domain);
        const state = readState(agent.session);
        const hostMax = getHostMaxActiveSubagents();

        if (sub === 'status' || sub === 'help') {
          return { kind: 'success', text: formatSwarmStatus(state, saved, hostMax) };
        }

        if (sub === 'on' || sub === 'start') {
          const titleArg = tokens.slice(1).join(' ').trim();
          const title = titleArg || state.title || '';
          const defaultWorktree = state.enabled ? state.defaultWorktree : (saved.defaultWorktree ?? state.defaultWorktree);
          const maxWorkers = state.enabled ? state.maxWorkers : (saved.maxWorkers ?? state.maxWorkers);
          const approvalPolicy = state.enabled ? state.approvalPolicy : (saved.approvalPolicy ?? state.approvalPolicy);

          const wasEnabled = state.enabled;
          recordEvent(agent.session, SWARM_EVENTS.config, {
            enabled: true,
            title,
            defaultWorktree,
            maxWorkers,
            approvalPolicy,
          });
          if (!wasEnabled) {
            recordEvent(agent.session, SWARM_EVENTS.post, {
              id: `post-${randomUUID().slice(0, 8)}`,
              from: 'coordinator',
              to: [],
              body: `Swarm started${title ? `: ${title}` : ''} (worktree=${defaultWorktree ? 'on' : 'off'}, approval=${approvalPolicy}).`,
              kind: 'system',
              ts: Date.now(),
            });
          }
          return {
            kind: 'success',
            text: [
              `Swarm enabled${title ? ` (${title})` : ''} | Worktree: ${defaultWorktree ? 'on' : 'off'} | Max workers: ${Math.min(maxWorkers, hostMax)} | Approval: ${approvalPolicy}`,
              'Tools swarm and swarm_post are now active for this session.',
            ].join('\n'),
          };
        }

        if (sub === 'off' || sub === 'stop') {
          clearStallTimer(agent.id);
          const active = activeMembers(state);
          const preservedDirty = [];
          const preservedUnmerged = [];
          for (const member of active) {
            const killed = await killWorker({
              guard,
              caller: agent,
              callerName: 'coordinator',
              isRoot: true,
              root: agent,
              state,
              workerName: member.name,
              reason: 'Swarm disabled via /swarm off.',
              force: false,
              allowDirtyPreserve: true,
            }).catch(() => null);
            guard.assertCurrent();
            if (killed && !killed.worktreeResult?.removed && member.worktreePath) {
              if (killed.worktreeResult?.unmerged) {
                preservedUnmerged.push(`@${member.name} (${member.worktreeBranch}, ${killed.worktreeResult.aheadCommits} commit(s)): ${member.worktreePath}`);
              } else {
                preservedDirty.push(`@${member.name}: ${member.worktreePath}`);
              }
            }
          }
          recordEvent(agent.session, SWARM_EVENTS.config, { enabled: false });
          return {
            kind: 'success',
            text: [
              `Swarm disabled. Stopped ${active.length} active worker(s).`,
              ...(preservedDirty.length > 0 ? [`Preserved uncommitted worktree(s): ${preservedDirty.join('; ')}`] : []),
              ...(preservedUnmerged.length > 0 ? [`Preserved unmerged worktree(s) (land before deleting): ${preservedUnmerged.join('; ')}`] : []),
            ].join('\n'),
          };
        }

        if (sub === 'title') {
          const title = tokens.slice(1).join(' ').trim();
          if (!title) {
            return { kind: 'error', text: 'Usage: /swarm title <display title>' };
          }
          recordEvent(agent.session, SWARM_EVENTS.config, { title });
          return { kind: 'success', text: `Swarm title set to "${title}".` };
        }

        if (sub === 'config') {
          const key = tokens[1]?.toLowerCase();
          const val = tokens[2]?.toLowerCase();
          if (key === 'worktree' && (val === 'on' || val === 'off')) {
            const defaultWorktree = val === 'on';
            await writeSwarmDefaults(domain, { defaultWorktree });
            guard.assertCurrent();
            if (state.enabled) recordEvent(agent.session, SWARM_EVENTS.config, { defaultWorktree });
            return { kind: 'success', text: `Swarm default worktree set to ${val}.` };
          }
          if (key === 'max-workers') {
            const n = Number(val);
            if (!Number.isInteger(n) || n < 1 || n > 16) {
              return { kind: 'error', text: 'Swarm max-workers must be an integer between 1 and 16.' };
            }
            await writeSwarmDefaults(domain, { maxWorkers: n });
            guard.assertCurrent();
            if (state.enabled) recordEvent(agent.session, SWARM_EVENTS.config, { maxWorkers: n });
            const note = n > hostMax ? ` (effective spawn cap limited by host maxActiveSubagents=${hostMax})` : '';
            return { kind: 'success', text: `Swarm max-workers set to ${n}${note}.` };
          }
          if (key === 'approval' && ['delegate-root', 'auto-read', 'strict'].includes(val)) {
            await writeSwarmDefaults(domain, { approvalPolicy: val });
            guard.assertCurrent();
            if (state.enabled) recordEvent(agent.session, SWARM_EVENTS.config, { approvalPolicy: val });
            return { kind: 'success', text: `Swarm approval policy set to ${val}.` };
          }
          return {
            kind: 'error',
            text: 'Usage: /swarm config worktree on|off | max-workers <1-16> | approval delegate-root|auto-read|strict',
          };
        }

        if (sub === 'board') {
          const rawLimit = tokens[1] ? Number(tokens[1]) : 12;
          const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 12;
          return { kind: 'success', text: formatSwarmBoard(state, limit) };
        }

        if (sub === 'land') {
          const target = tokens[1]?.trim().replace(/^@+/, '');
          const strategy = (tokens[2] ?? 'auto').toLowerCase();
          if (!target) {
            return { kind: 'error', text: 'Usage: /swarm land <worker-name> [auto|ff-only|no-ff]' };
          }
          const member = state.members[target];
          if (!member) {
            return { kind: 'error', text: `Swarm worker "${target}" does not exist.` };
          }
          if (member.state === 'working') {
            return { kind: 'error', text: `Cannot land "@${target}" while it is still working.` };
          }
          if (!member.worktreeBranch) {
            return { kind: 'error', text: `Worker "@${target}" has no worktree branch to land.` };
          }
          const landed = await landWorkerWorktree({
            assertCurrent: guard.assertCurrent,
            repoRoot: member.worktreePath ? worktreeRepos.get(member.worktreePath) : undefined,
            worktreePath: member.worktreePath,
            branch: member.worktreeBranch,
            strategy,
          });
          guard.assertCurrent();
          if (!landed.landed) {
            return { kind: 'error', text: landed.error || `Failed to land "@${target}".` };
          }
          const targetHead = landed.targetBranch || 'HEAD';
          recordEvent(agent.session, SWARM_EVENTS.post, {
            id: `post-${randomUUID().slice(0, 8)}`,
            from: 'coordinator',
            to: [target],
            body: landed.commits === 0
              ? `Checked @${target} (${landed.branch}) against ${targetHead}: no new commits ahead of HEAD.`
              : `Landed ${landed.commits} commit(s) from @${target} (${landed.branch}) into ${targetHead} (${landed.strategy}).`,
            kind: 'status',
            ts: Date.now(),
          });
          return {
            kind: 'success',
            text: landed.commits === 0
              ? `Worker @${target} (${landed.branch}) has no new commits ahead of ${targetHead}.`
              : `Landed ${landed.commits} commit(s) from @${target} (${landed.branch}) into ${targetHead} (${landed.strategy}). Run /swarm kill ${target} to clean up its worktree.`,
          };
        }

        if (sub === 'kill') {
          const target = tokens[1]?.trim().replace(/^@+/, '');
          const force = tokens.slice(2).some((tok) => tok.toLowerCase() === 'force' || tok === '--force');
          if (!target) {
            return { kind: 'error', text: 'Usage: /swarm kill <worker-name|all> [force]' };
          }
          if (target === 'all') {
            const active = activeMembers(state);
            let killedCount = 0;
            const failed = [];
            for (const member of active) {
              try {
                await killWorker({
                  guard,
                  caller: agent,
                  callerName: 'coordinator',
                  isRoot: true,
                  root: agent,
                  state,
                  workerName: member.name,
                  force,
                });
                killedCount += 1;
              } catch (error) {
                guard.assertCurrent();
                failed.push(`@${member.name}: ${error instanceof Error ? error.message : String(error)}`);
              }
            }
            if (failed.length > 0) {
              return {
                kind: 'error',
                text: `Killed ${killedCount} worker(s); skipped ${failed.length} dirty/locked worker(s):\n${failed.join('\n')}`,
              };
            }
            return { kind: 'success', text: `Killed ${killedCount} active worker(s).` };
          }
          try {
            await killWorker({
              guard,
              caller: agent,
              callerName: 'coordinator',
              isRoot: true,
              root: agent,
              state,
              workerName: target,
              force,
            });
            return { kind: 'success', text: `Killed worker @${target}.` };
          } catch (error) {
            return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
          }
        }

        if (tokens.length > 0 && !RESERVED_SWARM_SUBCOMMANDS.has(sub) && !sub.startsWith('-')) {
          const taskGoal = rawInput.trim();
          const defaultWorktree = state.enabled ? state.defaultWorktree : (saved.defaultWorktree ?? state.defaultWorktree);
          const maxWorkers = state.enabled ? state.maxWorkers : (saved.maxWorkers ?? state.maxWorkers);
          const approvalPolicy = state.enabled ? state.approvalPolicy : (saved.approvalPolicy ?? state.approvalPolicy);
          const title = state.title || clipSwarmTitle(taskGoal, 35);

          recordEvent(agent.session, SWARM_EVENTS.config, {
            enabled: true,
            title,
            defaultWorktree,
            maxWorkers,
            approvalPolicy,
          });
          recordEvent(agent.session, SWARM_EVENTS.post, {
            id: `post-${randomUUID().slice(0, 8)}`,
            from: 'coordinator',
            to: ['coordinator'],
            body: `Swarm goal: ${taskGoal}`,
            kind: 'system',
            ts: Date.now(),
          });

          const kickoff = createUserMessage({
            content: [{
              type: 'text',
              text: [
                `[swarm kickoff] Goal: ${taskGoal}`,
                'You are @coordinator. Decompose this task cleanly, spawn specialized workers via `swarm(action="add")` (include a read-only `role: "verifier"` worker when verifying edits; use `workspace: "worktree"` for parallel writes on shared files), and coordinate progress via `swarm_post`. End your turn cleanly when waiting on workers.',
              ].join('\n'),
            }],
            source: {
              kind: 'antigravity-swarm',
              form: 'notice',
              summary: `Swarm kickoff: ${clipText(taskGoal, 80)}`,
            },
          });
          if (agent.status === 'idle' && typeof agent.followup === 'function') {
            agent.followup(kickoff);
          } else if (typeof agent.steer === 'function') {
            agent.steer(kickoff);
          } else if (typeof agent.followup === 'function') {
            agent.followup(kickoff);
          }

          return {
            kind: 'success',
            text: [
              `Swarm enabled (${title}) | Goal queued for @coordinator: ${clipText(taskGoal, 100)}`,
              'Tools swarm and swarm_post are active; coordinator kickoff dispatched.',
            ].join('\n'),
          };
        }

        return { kind: 'error', text: `Unknown subcommand "${sub}".\n\n${SWARM_COMMAND_USAGE}` };
      }),
  }, lifecycle.scopeKey), 'antigravity: /swarm command');
}
