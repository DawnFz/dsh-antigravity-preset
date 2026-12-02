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
import { loadDefineTool, resolveHostModule } from './adapters.js';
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
  formatRoute,
  normalizeRoute,
  registerAntigravityCommand,
} from './projections.js';
import { registerSwarmApprovalBridge } from './swarm-approval.js';
import {
  createWorkerWorktree,
  removeWorkerWorktree,
  validateWorkerName,
} from './swarm-worktree.js';

export const name = 'antigravity-swarm';
export const inject = ['tools', 'systemPrompt', 'sessionProjections', 'agents', 'subagents', 'llm'];

const SWARM_COMMAND_USAGE = [
  'Usage:',
  '  /swarm status                          Show roster, settings, and board count',
  '  /swarm on [title]                      Enable native Swarm in this session',
  '  /swarm off                             Stop active workers and disable Swarm',
  '  /swarm title <title>                   Set Swarm display title',
  '  /swarm config worktree on|off          Toggle default git worktree isolation (default off)',
  '  /swarm config max-workers <1-16>       Set max concurrent non-killed workers',
  '  /swarm config approval delegate-root|auto-read|strict',
  '  /swarm board [limit]                   Show recent board posts',
  '  /swarm kill <name|all>                 Stop a worker or all workers',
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

function buildWorkerPrompt({ workerName, parentName, brief, workspace, cwd, swarmTitle }) {
  const titleLine = swarmTitle ? ` (${swarmTitle})` : '';
  const workspaceNote = workspace === 'inherit'
    ? 'Workspace: shared root working directory (edits are immediately visible to all members; stay strictly inside your assigned file scope).'
    : `Workspace: isolated git worktree (${workspace}) at ${cwd || 'assigned directory'}. Commit or clearly report branch changes before termination.`;

  return [
    `You are Swarm worker "@${workerName}" spawned by @${parentName}${titleLine}.`,
    workspaceNote,
    '',
    'Collaboration rules:',
    '- Use `swarm_post` with `@' + parentName + '` (or `@coordinator`) to report findings, blockers, or completion.',
    '- Do NOT poll `swarm status` in a loop waiting for replies; end your turn cleanly after reporting or asking and you will be woken if messaged.',
    '- You may call `swarm` with action `status`, `models`, `add` (for helper workers reporting back to you), `model` (on yourself or helpers you added), or `kill` (only on helpers you added).',
    '',
    'Assignment brief:',
    brief,
  ].join('\n');
}

function buildSwarmPolicySection({ state, role, memberName }) {
  const titleAttr = state.title ? ` title="${state.title.replace(/"/g, "'")}"` : '';
  const workers = Object.values(state.members);
  const rosterLines = workers.length === 0
    ? ['  (no workers spawned yet)']
    : workers.map((m) => `  - @${m.name} [${m.state}] parent=@${m.parent} model=${formatRoute(m.model)} workspace=${m.workspace}${m.worktreeBranch ? ` (${m.worktreeBranch})` : ''}`);

  const recentPosts = state.posts.slice(-5);
  const postLines = recentPosts.length === 0
    ? ['  (board is empty)']
    : recentPosts.map((p) => `  - [${p.kind}] @${p.from}${p.to.length ? ` -> ${p.to.map((t) => `@${t}`).join(', ')}` : ''}: ${clipText(p.body, 110)}`);

  const roleGuidance = role === 'coordinator'
    ? [
      `- You are the Swarm Coordinator (@coordinator). Default workspace is ${state.defaultWorktree ? 'share (git worktree)' : 'inherit (shared directory)'}; set \`workspace: "share"\` only when parallel edits touch overlapping files.`,
      '- Use `swarm` (`status`, `models`, `add`, `model`, `kill`, `title`) and `swarm_post` (`@worker` / `@all`) to coordinate.',
      '- Do NOT kill a worker that used a git worktree (`share`/`branch`) until its work is reviewed/landed.',
    ]
    : [
      `- You are worker @${memberName}. Focus strictly on your brief and report back via \`swarm_post\` with \`@coordinator\` or your parent.`,
      '- You may add helper workers via `swarm` (`action: "add"`) and only `kill` or re-`model` helpers you added.',
    ];

  return `<swarm_mode role="${role}" name="${memberName}"${titleAttr}>
Native Antigravity Swarm is active (approval policy: ${state.approvalPolicy}, max workers: ${state.maxWorkers}).
${roleGuidance.join('\n')}
Roster:
${rosterLines.join('\n')}
Recent board posts:
${postLines.join('\n')}
</swarm_mode>`;
}

function formatSwarmStatus(state, savedDefaults) {
  const active = state.enabled ? activeMembers(state) : [];
  const working = active.filter((m) => m.state === 'working').length;
  const defaultWorktree = state.enabled ? state.defaultWorktree : (savedDefaults.defaultWorktree ?? state.defaultWorktree);
  const maxWorkers = state.enabled ? state.maxWorkers : (savedDefaults.maxWorkers ?? state.maxWorkers);
  const approvalPolicy = state.enabled ? state.approvalPolicy : (savedDefaults.approvalPolicy ?? state.approvalPolicy);

  const head = state.enabled
    ? `Swarm: ON${state.title ? ` (${state.title})` : ''} | Workers: ${active.length} active (${working} working) | Posts: ${state.totalPosts}`
    : `Swarm: OFF | Default worktree: ${defaultWorktree ? 'on' : 'off'} | Max workers: ${maxWorkers} | Approval: ${approvalPolicy}`;

  const workers = Object.values(state.members);
  const roster = workers.length === 0
    ? ['Members: (none)']
    : [
      'Members:',
      ...workers.map((m) => `  - ${m.name} [${m.state}] parent=${m.parent} model=${formatRoute(m.model)} workspace=${m.workspace}${m.worktreeBranch ? ` branch=${m.worktreeBranch}` : ''}`),
    ];

  return [
    head,
    `Settings: worktree=${defaultWorktree ? 'on' : 'off'} | max-workers=${maxWorkers} | approval=${approvalPolicy}`,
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
export async function apply(ctx) {
  const [defineTool, { z: zod }, sessionMod, brandMod, scopeMod] = await Promise.all([
    loadDefineTool(ctx),
    resolveHostModule(ctx, 'zod'),
    resolveHostModule(ctx, '@deepseek-ai/dsh-session').catch(() => ({})),
    resolveHostModule(ctx, '@deepseek-ai/dsh-brand').catch(() => ({ brandString: (s) => s })),
    resolveHostModule(ctx, '@deepseek-ai/dsh-scope').catch(() => ({})),
  ]);
  const brandString = typeof brandMod?.brandString === 'function' ? brandMod.brandString : (s) => s;
  const scopeKey = typeof scopeMod?.scopeOf === 'function' ? scopeMod.scopeOf(ctx) : undefined;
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

  const readState = (session) => projectionHandle.stateOf(session);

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
        const { name: agentName } = ctx.subagents.namesOf(agent);
        if (agentName && agentName !== 'lead') return agentName;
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

  async function killWorker({ caller, callerName, isRoot, root, state, workerName, reason }) {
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

    if (member.sessionId && typeof ctx.subagents?.interrupt === 'function') {
      try {
        ctx.subagents.interrupt(member.sessionId, { kind: 'ancestor', agent: caller });
      } catch {
        // Worker may already be inactive or unloaded.
      }
    }

    let worktreeResult = { removed: true };
    if (member.worktreePath) {
      worktreeResult = await removeWorkerWorktree({
        repoRoot: worktreeRepos.get(member.worktreePath),
        worktreePath: member.worktreePath,
        branch: member.worktreeBranch,
      });
      if (worktreeResult.removed) {
        worktreeRepos.delete(member.worktreePath);
      }
    }

    recordEvent(root.session, SWARM_EVENTS.member, {
      name: workerName,
      state: 'killed',
      worktreePath: null,
      worktreeBranch: null,
      updatedAt: Date.now(),
    });
    recordEvent(root.session, SWARM_EVENTS.post, {
      id: `post-${randomUUID().slice(0, 8)}`,
      from: callerName,
      to: [workerName],
      body: reason || `Terminated worker @${workerName}.`,
      kind: 'status',
      ts: Date.now(),
    });

    return { member, worktreeResult };
  }

  // ── Approval Bridge & Worker Lifecycle Observer ─────────────────────────────
  const offApproval = registerSwarmApprovalBridge(ctx, {
    resolveRoot,
    readState,
    workerNameOf,
    recordEvent,
  });

  ctx.on('session/event', (session, event) => {
    if (event?.type !== 'turn/start' && event?.type !== 'turn/end') return;
    if (session?.header?.origin !== 'subagent') return;
    queueMicrotask(() => {
      if (disposed) return;
      const agent = ctx.agents.get(session.id);
      const resolvedRoot = agent ? resolveRoot(agent) : null;
      const nextWorkerState = event.type === 'turn/start' ? 'working' : 'waiting';
      const candidates = resolvedRoot
        ? [resolvedRoot]
        : (ctx.agents.list?.() ?? []).filter((a) => isRootSession(a.session));

      for (const rootCandidate of candidates) {
        const state = readState(rootCandidate.session);
        if (!state?.enabled) continue;
        for (const member of Object.values(state.members)) {
          if (member.sessionId === session.id && member.state !== 'killed' && member.state !== nextWorkerState) {
            recordEvent(rootCandidate.session, SWARM_EVENTS.member, {
              name: member.name,
              state: nextWorkerState,
              updatedAt: Date.now(),
            });
            return;
          }
        }
      }
    });
  });

  ctx.effect?.(() => () => {
    disposed = true;
    if (typeof offApproval === 'function') offApproval();
    worktreeRepos.clear();
  }, 'antigravity-swarm: lifecycle');

  // ── System Prompt Section (0 tokens when OFF) ───────────────────────────────
  ctx.systemPrompt.section({
    name: 'antigravity:swarm',
    order: (ctx.systemPrompt.getSectionOrder?.('TEAM_POLICY') ?? 540) + 10,
    interpolate: false,
    text: ({ agent }) => {
      const root = resolveRoot(agent);
      if (!root?.session) return '';
      const state = readState(root.session);
      if (!state.enabled) return '';
      const { isCoordinator, callerName } = callerIdentity(agent, root, state);
      return buildSwarmPolicySection({
        state,
        role: isCoordinator ? 'coordinator' : 'worker',
        memberName: callerName || 'worker',
      });
    },
  });

  // ── Conditional Swarm Tools (0 tools admitted when OFF) ─────────────────────
  function registerClosedTool(definition, options) {
    const tool = defineTool(definition);
    tool.parameters.additionalProperties = false;
    ctx.tools.register(tool, options);
  }

  registerClosedTool({
    name: 'swarm',
    description: 'Manage the native Swarm cluster: inspect status/models, spawn named workers (or n/tasks groups), switch models on waiting workers, set swarm title, or kill finished workers.',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['status', 'models', 'add', 'model', 'kill', 'title'],
        description: 'Operation to perform on the Swarm.',
      },
      name: {
        type: 'string',
        description: 'Worker roster name (for add, model, kill; base name when n > 1 or tasks is set).',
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
        enum: ['inherit', 'share', 'branch'],
        description: 'Workspace mode for add: inherit (shared dir, default), share (.agents/worktrees/<worker>), or branch.',
      },
      fork: {
        type: 'string',
        description: 'Optional fork source ("coordinator" or member name) to seed child context when supported.',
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
      all: {
        type: 'boolean',
        description: 'For action="models": list more models per provider.',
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
      const { isCoordinator, callerName } = callerIdentity(caller, root, state);

      if (args.action === 'status') {
        const roster = Object.values(state.members).map((m) => ({
          name: m.name,
          parent: m.parent,
          state: m.state,
          model: formatRoute(m.model),
          workspace: m.workspace,
          ...(m.worktreePath ? { worktreePath: m.worktreePath } : {}),
        }));
        const summary = [
          `Swarm${state.title ? ` (${state.title})` : ''}: ${roster.length} member(s), ${state.totalPosts} post(s), approval=${state.approvalPolicy}, defaultWorktree=${state.defaultWorktree}`,
          ...roster.map((m) => `- @${m.name} [${m.state}] parent=@${m.parent} model=${m.model} workspace=${m.workspace}`),
        ].join('\n');
        return {
          ok: true,
          action: 'status',
          title: state.title,
          defaultWorktree: state.defaultWorktree,
          maxWorkers: state.maxWorkers,
          approvalPolicy: state.approvalPolicy,
          totalPosts: state.totalPosts,
          members: roster,
          summary,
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

        const currentActive = activeMembers(state);
        if (currentActive.length + targets.length > state.maxWorkers) {
          throw new Error(
            `Cannot spawn ${targets.length} worker(s): active count (${currentActive.length}) + ${targets.length} exceeds maxWorkers (${state.maxWorkers}).`,
          );
        }

        const seenNew = new Set();
        for (const t of targets) {
          if (seenNew.has(t.name)) {
            throw new Error(`Duplicate worker name "${t.name}" in spawn batch.`);
          }
          seenNew.add(t.name);
          const existing = state.members[t.name];
          if (existing && existing.state !== 'killed') {
            throw new Error(`Swarm worker "@${t.name}" already exists (state: ${existing.state}).`);
          }
        }

        let route = caller.model?.current?.() ? normalizeRoute(caller.model.current()) : null;
        if (typeof args.model === 'string' && args.model.trim()) {
          route = await validateRoute(
            ctx.llm,
            parseRouteSpec(args.model, caller.model?.current?.()?.provider),
            exec.signal,
          );
        }

        const workspace = args.workspace ?? (state.defaultWorktree ? 'share' : 'inherit');
        const canFork = Boolean(
          args.fork
          && (args.fork === 'coordinator' || args.fork === callerName)
          && typeof ctx.subagents?.getProvider === 'function'
          && ctx.subagents.getProvider('fork') !== undefined,
        );
        const provider = canFork ? 'fork' : 'spawn';
        const workingDirSvc = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : ctx.workingDirectory;
        const parentCwd = workspace === 'share' || workspace === 'branch'
          ? (typeof workingDirSvc?.ensure === 'function'
            ? await workingDirSvc.ensure(caller, exec.signal)
            : (caller.session?.header?.cwd || process.cwd()))
          : undefined;

        const spawned = [];
        for (const target of targets) {
          let worktree = null;
          if (workspace === 'share' || workspace === 'branch') {
            worktree = await createWorkerWorktree({
              cwd: parentCwd,
              workerName: target.name,
              mode: workspace,
            });
            worktreeRepos.set(worktree.worktreePath, worktree.repoRoot);
          }

          let activation;
          try {
            activation = await ctx.subagents.startActivation({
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
          } catch (error) {
            if (worktree) {
              await removeWorkerWorktree(worktree);
              worktreeRepos.delete(worktree.worktreePath);
            }
            throw error;
          }

          const sessionId = activation?.childId ?? activation?.id ?? null;
          recordEvent(root.session, SWARM_EVENTS.member, {
            name: target.name,
            sessionId,
            parent: callerName,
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
            sessionId,
            model: formatRoute(route),
            workspace,
            ...(worktree ? { worktreePath: worktree.worktreePath, worktreeBranch: worktree.branch } : {}),
          });
        }

        return {
          ok: true,
          action: 'add',
          spawned,
          summary: `Spawned ${spawned.length} worker(s): ${spawned.map((w) => `@${w.name} (${w.model}, ${w.workspace})`).join(', ')}`,
        };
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

        const member = state.members[targetName];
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
          throw new Error(`Cannot switch model while "@${targetName}" is working; wait until it is waiting or stopped.`);
        }

        const liveTarget = member.sessionId ? ctx.agents.get(member.sessionId) : undefined;
        liveTarget?.model?.select?.(nextRoute);

        recordEvent(root.session, SWARM_EVENTS.member, {
          name: targetName,
          model: nextRoute,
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
          summary: `Switched @${targetName} to ${formatRoute(nextRoute)}.`,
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
          caller,
          callerName,
          isRoot: isCoordinator,
          root,
          state,
          workerName: targetName,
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
          delivered.push(target);
          if (member && member.state !== 'working') {
            recordEvent(root.session, SWARM_EVENTS.member, {
              name: target,
              state: 'working',
              updatedAt: Date.now(),
            });
          }
        } catch {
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
    hint: '[on|off|status|title|config|board|kill]',
    handler: async ({ agent, rawInput }) => {
        if (!isRootSession(agent?.session)) {
          return { kind: 'error', text: '/swarm can only be used in the root session.' };
        }
        const tokens = tokenizeArgs(rawInput);
        const sub = (tokens[0] ?? 'status').toLowerCase();
        const domain = await ensureDefaultsDomain();
        const saved = readSwarmDefaults(domain);
        const state = readState(agent.session);

        if (sub === 'status' || sub === 'help') {
          return { kind: 'success', text: formatSwarmStatus(state, saved) };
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
              `Swarm enabled${title ? ` (${title})` : ''} | Worktree: ${defaultWorktree ? 'on' : 'off'} | Max workers: ${maxWorkers} | Approval: ${approvalPolicy}`,
              'Tools swarm and swarm_post are now active for this session.',
            ].join('\n'),
          };
        }

        if (sub === 'off' || sub === 'stop') {
          const active = activeMembers(state);
          for (const member of active) {
            await killWorker({
              caller: agent,
              callerName: 'coordinator',
              isRoot: true,
              root: agent,
              state,
              workerName: member.name,
              reason: 'Swarm disabled via /swarm off.',
            }).catch(() => {});
          }
          recordEvent(agent.session, SWARM_EVENTS.config, { enabled: false });
          return {
            kind: 'success',
            text: `Swarm disabled. Stopped ${active.length} active worker(s).`,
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
            if (state.enabled) recordEvent(agent.session, SWARM_EVENTS.config, { defaultWorktree });
            return { kind: 'success', text: `Swarm default worktree set to ${val}.` };
          }
          if (key === 'max-workers') {
            const n = Number(val);
            if (!Number.isInteger(n) || n < 1 || n > 16) {
              return { kind: 'error', text: 'Swarm max-workers must be an integer between 1 and 16.' };
            }
            await writeSwarmDefaults(domain, { maxWorkers: n });
            if (state.enabled) recordEvent(agent.session, SWARM_EVENTS.config, { maxWorkers: n });
            return { kind: 'success', text: `Swarm max-workers set to ${n}.` };
          }
          if (key === 'approval' && ['delegate-root', 'auto-read', 'strict'].includes(val)) {
            await writeSwarmDefaults(domain, { approvalPolicy: val });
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

        if (sub === 'kill') {
          const target = tokens[1]?.trim().replace(/^@+/, '');
          if (!target) {
            return { kind: 'error', text: 'Usage: /swarm kill <worker-name|all>' };
          }
          if (target === 'all') {
            const active = activeMembers(state);
            for (const member of active) {
              await killWorker({
                caller: agent,
                callerName: 'coordinator',
                isRoot: true,
                root: agent,
                state,
                workerName: member.name,
              });
            }
            return { kind: 'success', text: `Killed ${active.length} active worker(s).` };
          }
          try {
            await killWorker({
              caller: agent,
              callerName: 'coordinator',
              isRoot: true,
              root: agent,
              state,
              workerName: target,
            });
            return { kind: 'success', text: `Killed worker @${target}.` };
          } catch (error) {
            return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
          }
        }

        return { kind: 'error', text: `Unknown subcommand "${sub}".\n\n${SWARM_COMMAND_USAGE}` };
      },
  }, scopeKey), 'antigravity: /swarm command');
}
