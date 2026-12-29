/**
 * Dual-model Orchestrator plugin (Planner <-> Executor <-> Reviewer) for
 * `dsh-antigravity-preset`.
 *
 * When inactive (the default), this plugin adds zero tools, zero prompt tokens,
 * and passes through every lifecycle hook untouched. Once activated via
 * `/orchestrator on`, it drives Antigravity's read-only planning -> execution ->
 * friction hand-back -> auto-review -> planner-reset loop over native DSH seams:
 * - `agent.model.select()` for step-boundary route switching;
 * - `tools/pre-execute` for read-only hard enforcement in planning/reviewing;
 * - `tools/post-execute` (`additionalContexts`) for non-blocking friction hand-back;
 * - `agent/turn-stopping` (`agent.steer`) for post-mutation review and next-turn reset.
 *
 * Registers zero Cordis services so it mounts safely inside an isolated preset.
 * @module dsh-antigravity-preset/orchestrator
 */

import { loadDefineTool, loadSessionRecordApi, registerConditionalTool, resolveHostModule } from './adapters.js';
import { commandArgumentForGuard, withNormalizedArguments } from './tool-params.js';
import {
  STORAGE_DOMAIN_NAME,
  acquireDefaultsDomain,
  formatAvailableRoutes,
  listAvailableRoutes,
  parseRouteSpec,
  readCompactionDefaults,
  readOrchestratorDefaults,
  validateRoute,
  writeCompactionDefaults,
  writeOrchestratorDefaults,
} from './llm-routes.js';
import {
  MAX_ORCHESTRATOR_COMPACT_RATIO,
  MAX_ORCHESTRATOR_COMPACT_TOKENS,
  MIN_ORCHESTRATOR_COMPACT_RATIO,
  MIN_ORCHESTRATOR_COMPACT_TOKENS,
  ORCHESTRATOR_EVENTS,
  createOrchestratorProjection,
  createPresetLifecycle,
  findShellMutationReason,
  formatRoute,
  normalizeRoute,
  registerAntigravityCommand,
  sameSelection,
} from './projections.js';

export const name = 'antigravity-orchestrator';
export const inject = ['tools', 'systemPrompt', 'sessionProjections', 'agents', 'llm'];

const MUTATION_TOOLS = new Set([
  'write_file',
  'edit_file',
  'write',
  'edit',
  'apply_patch',
  'str_replace_editor',
]);

const SIDE_EFFECT_TOOLS = new Set([
  'schedule_create',
  'schedule_cancel',
  'update_goal',
  'plugin_install',
  'plugin_uninstall',
  'plugin_update',
  'plugin_enable',
  'plugin_disable',
]);

const MUTATING_SWARM_ACTIONS = new Set(['add', 'kill', 'land', 'model', 'title']);

const ORCHESTRATOR_TOOLS = new Set([
  'orchestrator_handoff_to_executor',
  'orchestrator_request_replan',
]);

const SHELL_TOOLS = new Set(['run_command', 'pwsh', 'bash']);

const HOT_FILE_EDIT_THRESHOLD = 4;

const COMMAND_USAGE = [
  'Usage:',
  '  /orchestrator status                         Show current phase, routes, and settings',
  '  /orchestrator models                         List available provider/model routes',
  '  /orchestrator on [<planner>] <executor>      Enable dual-model orchestration',
  '  /orchestrator off                            Disable orchestration',
  '  /orchestrator set planner|executor <route>   Update & save default route',
  '  /orchestrator config auto-review on|off      Toggle post-edit auto-review',
  '  /orchestrator config friction <1-10>         Set consecutive failure threshold',
  '  /orchestrator config compact <tokens|percent%|percent%+tokens|off>  Set auto-compact threshold (e.g. 60%+375k, 300k, 50%, off)',
  '  /orchestrator phase planning|executing       Manually switch active phase',
].join('\n');

const STATIC_ORCHESTRATOR_POLICY = `<orchestrator_mode>
Dual-model Orchestrator is active for this session. Always follow the active phase, assigned model role, and constraints shown in the latest <orchestrator_state> runtime context.
- In \`planning\` phase (Planner role, READ-ONLY): file mutation tools, side-effect tools, and heuristic mutating shell commands are blocked (including in delegated subagents). Explore the minimum needed context, eliminate ambiguity, and produce a concrete plan. Use \`orchestrator_handoff_to_executor\` with \`fast_track: true\` for trivial 1-2 step edits (skips post-edit auto-review), or specify exact files, symbols, ordered edits, verification commands, and \`replan_triggers\` for larger work. Pure questions requiring no edits can be answered directly without handing off.
- In \`executing\` phase (Executor role): implement the planner's plan step by step, follow existing repo conventions, and verify edits with relevant tests or checks. Do NOT improvise past major unexpected findings, missing assumptions, 2+ consecutive failures, or unchosen design trade-offs; call \`orchestrator_request_replan\` with a concise \`reason\` and \`summary\` so the Planner can revise the plan.
- In \`reviewing\` phase (Planner role, READ-ONLY): verify that all planned edits, edge cases, and checks are genuinely complete and accurate. Present a concise final reply when verified, or call \`orchestrator_handoff_to_executor\` with targeted fixes if work remains.
</orchestrator_mode>`;

function isRootAgent(agent) {
  return agent !== undefined && agent.session?.header?.origin !== 'subagent';
}

function parseCompactTokenPart(part) {
  const match = /^(\d+(?:\.\d+)?)\s*([km])?$/.exec(part);
  if (!match) return null;
  const num = Number(match[1]);
  const unit = match[2];
  const multiplier = unit === 'm' ? 1000000 : unit === 'k' ? 1000 : 1;
  const value = Math.round(num * multiplier);
  if (!Number.isInteger(value) || value < MIN_ORCHESTRATOR_COMPACT_TOKENS || value > MAX_ORCHESTRATOR_COMPACT_TOKENS) {
    throw new Error(
      `Compact threshold must be between ${MIN_ORCHESTRATOR_COMPACT_TOKENS} (64k) and ${MAX_ORCHESTRATOR_COMPACT_TOKENS} (2000k), or off.`,
    );
  }
  return value;
}

function parseCompactRatioPart(part) {
  const pctMatch = /^(\d+(?:\.\d+)?)\s*%$/.exec(part);
  if (!pctMatch) return null;
  const minPct = Math.round(MIN_ORCHESTRATOR_COMPACT_RATIO * 100);
  const maxPct = Math.round(MAX_ORCHESTRATOR_COMPACT_RATIO * 100);
  const pct = Number(pctMatch[1]);
  if (!Number.isFinite(pct) || pct < minPct || pct > maxPct) {
    throw new Error(`Compact threshold percentage must be between ${minPct}% and ${maxPct}%, or off.`);
  }
  return Math.round(pct * 100) / 10000;
}

function parseCompactThreshold(raw) {
  const text = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  const minPct = Math.round(MIN_ORCHESTRATOR_COMPACT_RATIO * 100);
  const maxPct = Math.round(MAX_ORCHESTRATOR_COMPACT_RATIO * 100);
  if (!text) {
    throw new Error(
      `Invalid compact threshold. Use <${MIN_ORCHESTRATOR_COMPACT_TOKENS}-${MAX_ORCHESTRATOR_COMPACT_TOKENS}> (e.g. 375k), <${minPct}%-${maxPct}%> (e.g. 60%), dual (e.g. 60%+375k), or off.`,
    );
  }
  if (text === 'off' || text === 'none' || text === '0' || text === 'disable' || text === 'disabled') {
    return { tokens: null, ratio: null };
  }
  if (text.includes('+') || text.includes(',')) {
    const parts = text.split(/[+,]/).map((s) => s.trim()).filter(Boolean);
    if (parts.length !== 2) {
      throw new Error(`Invalid dual compact threshold "${raw}". Expected e.g. 60%+375k.`);
    }
    let tokens = null;
    let ratio = null;
    for (const part of parts) {
      const r = parseCompactRatioPart(part);
      if (r !== null) {
        if (ratio !== null) throw new Error(`Invalid dual compact threshold "${raw}": duplicate percentage.`);
        ratio = r;
        continue;
      }
      const t = parseCompactTokenPart(part);
      if (t !== null) {
        if (tokens !== null) throw new Error(`Invalid dual compact threshold "${raw}": duplicate token cap.`);
        tokens = t;
        continue;
      }
      throw new Error(`Invalid dual compact threshold "${raw}". Expected e.g. 60%+375k.`);
    }
    if (tokens === null || ratio === null) {
      throw new Error(`Invalid dual compact threshold "${raw}". Provide both a percentage and a token cap (e.g. 60%+375k).`);
    }
    return { tokens, ratio };
  }
  const ratioOnly = parseCompactRatioPart(text);
  if (ratioOnly !== null) return { tokens: null, ratio: ratioOnly };
  const tokensOnly = parseCompactTokenPart(text);
  if (tokensOnly !== null) return { tokens: tokensOnly, ratio: null };
  throw new Error(`Invalid compact threshold "${raw}". Expected e.g. 60%+375k, 300k, 250000, 1m, 50%, or off.`);
}

function formatTokenCount(tokens) {
  if (!Number.isInteger(tokens)) return String(tokens);
  return tokens % 1000 === 0 ? `${tokens / 1000}k` : String(tokens);
}

function formatCompactThreshold(tokens, ratio = null) {
  const hasRatio = typeof ratio === 'number' && Number.isFinite(ratio);
  const hasTokens = typeof tokens === 'number' && Number.isInteger(tokens);
  if (hasRatio && hasTokens) {
    const pct = Math.round(ratio * 10000) / 100;
    return `min(${pct}%, ${formatTokenCount(tokens)})`;
  }
  if (hasRatio) {
    const pct = Math.round(ratio * 10000) / 100;
    return `${pct}%`;
  }
  if (!hasTokens) return 'off';
  return formatTokenCount(tokens);
}

function resolveEffectiveCompactConfig(state, compactionDefaults) {
  if (state.enabled && state.compactOverridden) {
    return {
      compactThresholdTokens: state.compactThresholdTokens,
      compactThresholdRatio: state.compactThresholdRatio,
    };
  }
  return {
    compactThresholdTokens: compactionDefaults.compactThresholdTokens ?? null,
    compactThresholdRatio: compactionDefaults.compactThresholdRatio ?? null,
  };
}

function buildOrchestratorRuntimeContext(state, activeSelection = null) {
  const plannerLabel = formatRoute(state.planner);
  const executorLabel = formatRoute(state.executor);
  const activeRoute = activeSelection ?? (state.phase === 'executing' ? state.executor : state.planner);
  const activeModelLabel = formatRoute(activeRoute);
  let directive = '';

  if (state.phase === 'planning') {
    directive = `Active role: Planner (active model: ${activeModelLabel}). READ-ONLY planning mode — inspect minimum needed context and call orchestrator_handoff_to_executor (target executor: ${executorLabel}) when ready to implement.`;
  } else if (state.phase === 'executing') {
    directive = `Active role: Executor (active model: ${activeModelLabel}). Carry out the plan from Planner (${plannerLabel}); call orchestrator_request_replan if assumptions fail or execution hits friction.`;
  } else if (state.phase === 'reviewing') {
    directive = `Active role: Reviewer / Planner (active model: ${activeModelLabel}). READ-ONLY review mode — verify completed changes and checks; reply to the user when verified or call orchestrator_handoff_to_executor (${executorLabel}) if fixes remain.`;
  } else {
    return '';
  }

  const lines = [
    `<orchestrator_state phase="${state.phase}" active_model="${activeModelLabel}" planner="${plannerLabel}" executor="${executorLabel}">`,
    directive,
  ];
  if (
    state.planCompacted === true
    && typeof state.activePlan === 'string'
    && state.activePlan.trim() !== ''
    && (state.phase === 'executing' || state.phase === 'reviewing')
  ) {
    lines.push(`<active_plan>\n${state.activePlan}\n</active_plan>`);
    if (Array.isArray(state.activeReplanTriggers) && state.activeReplanTriggers.length > 0) {
      lines.push(`Replan triggers:\n${state.activeReplanTriggers.map((item) => `- ${item}`).join('\n')}`);
    }
  }
  lines.push('</orchestrator_state>');
  return lines.join('\n');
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

function firstTextBlock(content) {
  if (!Array.isArray(content)) return '';
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      return block.text.trim();
    }
  }
  return '';
}

function clipText(text, max = 180) {
  const singleLine = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (singleLine.length <= max) return singleLine;
  return `${singleLine.slice(0, max - 1)}…`;
}

/**
 * Detect whether a finished tool result represents an execution failure.
 * Non-zero shell exits are treated as failures even when the tool envelope itself
 * returns `isError: false`.
 */
function detectToolFailure(exec, result) {
  if (ORCHESTRATOR_TOOLS.has(exec.name)) return { failed: false };
  if (result?.isError === true) {
    const snippet = clipText(result.error?.message || firstTextBlock(result.content) || `${exec.name} failed`);
    return { failed: true, summary: snippet };
  }
  if (SHELL_TOOLS.has(exec.name)) {
    const exitCode = result?.value?.exitCode;
    if (typeof exitCode === 'number' && exitCode !== 0) {
      return { failed: true, summary: `${exec.name} exited with code ${exitCode}` };
    }
    const text = firstTextBlock(result?.content);
    const match = /^Command exited with code (?!0\.)(-?\d+)\./.exec(text);
    if (match) {
      return { failed: true, summary: `${exec.name} exited with code ${match[1]}` };
    }
  }
  return { failed: false };
}

function formatStatusReport(state, savedDefaults, compactionDefaults) {
  const planner = state.planner ?? savedDefaults.planner ?? null;
  const executor = state.executor ?? savedDefaults.executor ?? null;
  const autoReview = state.enabled ? state.autoReview : (savedDefaults.autoReview ?? state.autoReview);
  const frictionThreshold = state.enabled
    ? state.frictionThreshold
    : (savedDefaults.frictionThreshold ?? state.frictionThreshold);
  const { compactThresholdTokens, compactThresholdRatio } = resolveEffectiveCompactConfig(state, compactionDefaults);

  const headerLine = state.enabled
    ? `Orchestrator: ON (phase: ${state.phase}) | Planner: ${formatRoute(planner)} | Executor: ${formatRoute(executor)}`
    : `Orchestrator: OFF | Planner: ${formatRoute(planner)} | Executor: ${formatRoute(executor)}`;

  return [
    headerLine,
    `Auto-review after edits: ${autoReview ? 'on' : 'off'} | Friction threshold: ${frictionThreshold} | Auto-compact: ${formatCompactThreshold(compactThresholdTokens, compactThresholdRatio)} | Session handoffs: ${state.handoffCount}`,
    ...(state.lastTransition ? [`Last transition: ${state.lastTransition.from} -> ${state.lastTransition.to} (${state.lastTransition.kind}: ${state.lastTransition.reason || 'n/a'})`] : []),
    '',
    COMMAND_USAGE,
  ].join('\n');
}

async function tryValidateWithEffortDrop(llm, route, signal) {
  if (!route) return { ok: false, error: null };
  try {
    const exact = await validateRoute(llm, route, signal);
    return { ok: true, route: exact, droppedEffort: false };
  } catch (exactError) {
    if (route.reasoningEffort) {
      try {
        const downgraded = await validateRoute(llm, { provider: route.provider, model: route.model }, signal);
        return { ok: true, route: downgraded, droppedEffort: true };
      } catch {
        // Both original and effort-dropped routes failed; return the original error.
      }
    }
    return { ok: false, error: exactError };
  }
}

/**
 * 3-level graceful fallback for implicit (non-CLI-explicit) routes:
 * 1) Drop invalid `reasoningEffort` while keeping the same model;
 * 2) Fall back from stale session route to valid persisted default route;
 * 3) Fall back to active session `currentRoute`.
 */
async function resolveImplicitRoute(llm, { role, sessionRoute, savedRoute, currentRoute, signal }) {
  const label = role === 'planner' ? 'Planner' : 'Executor';
  let lastError = null;
  let savedStalePatch;
  let originalBad = null;

  if (sessionRoute) {
    const attempt = await tryValidateWithEffortDrop(llm, sessionRoute, signal);
    if (attempt.ok) {
      if (attempt.droppedEffort) {
        const matchesSaved = savedRoute && sameSelection(sessionRoute, savedRoute);
        return {
          route: attempt.route,
          savedRepair: matchesSaved ? attempt.route : undefined,
          notice: `Warning: ${label} reasoning effort on ${formatRoute(sessionRoute)} is unavailable; downgraded to ${formatRoute(attempt.route)}.`,
        };
      }
      return { route: attempt.route, savedRepair: undefined, notice: null };
    }
    lastError = attempt.error;
    originalBad = sessionRoute;
  }

  if (savedRoute && (!sessionRoute || !sameSelection(sessionRoute, savedRoute))) {
    const attempt = await tryValidateWithEffortDrop(llm, savedRoute, signal);
    if (attempt.ok) {
      if (attempt.droppedEffort) {
        return {
          route: attempt.route,
          savedRepair: attempt.route,
          notice: originalBad
            ? `Warning: Previous ${label} route ${formatRoute(originalBad)} is unavailable; fell back to saved default ${formatRoute(attempt.route)} (effort downgraded).`
            : `Warning: Saved ${label} reasoning effort on ${formatRoute(savedRoute)} is unavailable; downgraded to ${formatRoute(attempt.route)} and updated saved default.`,
        };
      }
      return {
        route: attempt.route,
        savedRepair: undefined,
        notice: originalBad
          ? `Warning: Previous ${label} route ${formatRoute(originalBad)} is unavailable; fell back to saved default ${formatRoute(attempt.route)}.`
          : null,
      };
    }
    lastError = attempt.error;
    originalBad ??= savedRoute;
    savedStalePatch = null;
  } else if (savedRoute && sessionRoute && sameSelection(sessionRoute, savedRoute)) {
    savedStalePatch = null;
  }

  if (currentRoute) {
    const attempt = await tryValidateWithEffortDrop(llm, currentRoute, signal);
    if (attempt.ok) {
      const cleanedNote = savedStalePatch === null ? ' (cleared stale default)' : '';
      return {
        route: attempt.route,
        savedRepair: savedStalePatch,
        notice: originalBad
          ? `Warning: ${label} route ${formatRoute(originalBad)} is unavailable; fell back to current model ${formatRoute(attempt.route)}${cleanedNote}. Click the route pill in the bar above to pick another model.`
          : null,
      };
    }
    lastError = attempt.error;
  }

  return { route: null, savedRepair: savedStalePatch, notice: null, error: lastError };
}

function mutationTargetPath(args) {
  const raw = args?.Path ?? args?.path ?? args?.file_path ?? args?.filePath;
  return typeof raw === 'string' && raw.trim() ? raw.trim().replaceAll('\\', '/') : null;
}

/**
 * Register Orchestrator projection, prompt section, handoff tools, lifecycle hooks,
 * and `/orchestrator` slash command inside the Antigravity preset scope.
 * @param ctx - Cordis preset plugin context.
 */
export async function apply(ctx) {
  const [defineTool, { z: zod }, { createUserMessage }, sessionMod, brandMod, scopeMod] = await Promise.all([
    loadDefineTool(ctx),
    resolveHostModule(ctx, 'zod'),
    resolveHostModule(ctx, '@deepseek-ai/dsh-llm'),
    loadSessionRecordApi(ctx),
    resolveHostModule(ctx, '@deepseek-ai/dsh-brand').catch(() => ({ brandString: (s) => s })),
    resolveHostModule(ctx, '@deepseek-ai/dsh-scope').catch(() => ({})),
  ]);
  const brandString = typeof brandMod?.brandString === 'function' ? brandMod.brandString : (s) => s;
  const SessionClass = sessionMod?.Session;
  const appendPluginRecord = sessionMod?.appendPluginRecord;

  const recordEvent = (session, type, data) => {
    if (SessionClass && typeof appendPluginRecord === 'function' && session instanceof SessionClass) {
      return appendPluginRecord(session, type, data);
    }
    return session.append(type, data);
  };

  const projectionHandle = await ctx.sessionProjections.register(createOrchestratorProjection(zod));
  let disposed = false;
  ctx.effect?.(() => () => {
    disposed = true;
  }, 'antigravity-orchestrator: lifecycle');

  const readState = (session) => projectionHandle.stateOf(session);
  const lifecycle = createPresetLifecycle(ctx, scopeMod, readState, () => disposed);
  const isActiveRoot = (agent) => !disposed && isRootAgent(agent) && readState(agent.session).enabled === true;

  const resolveRootAgent = (agent) => {
    if (!agent) return undefined;
    const subagents = typeof ctx.get === 'function' ? ctx.get('subagents') : undefined;
    if (typeof subagents?.rootOf === 'function') {
      try {
        const root = subagents.rootOf(agent);
        if (root) return root;
      } catch {
        // Fall through to parentSession traversal when subagent is not in subagents registry.
      }
    }
    let current = agent;
    const visited = new Set([current]);
    while (current?.session?.header?.origin === 'subagent') {
      const parentId = current.session?.header?.parentSession;
      if (!parentId) break;
      const parent = ctx.agents?.get?.(parentId);
      if (!parent || visited.has(parent)) break;
      visited.add(parent);
      current = parent;
    }
    return current;
  };

  const frictionBySession = new WeakMap();
  const getTracker = (session) => {
    let tracker = frictionBySession.get(session);
    if (!tracker) {
      tracker = {
        consecutiveErrors: 0,
        editCounts: new Map(),
        recentErrors: [],
        mutatedSinceLastFailure: false,
        lastMutatedTarget: null,
        oscillationCount: 0,
        oscillationTargets: new Set(),
      };
      frictionBySession.set(session, tracker);
    }
    return tracker;
  };
  const resetTracker = (session) => {
    const tracker = frictionBySession.get(session);
    if (!tracker) return;
    tracker.consecutiveErrors = 0;
    tracker.editCounts.clear();
    tracker.recentErrors.length = 0;
    tracker.mutatedSinceLastFailure = false;
    tracker.lastMutatedTarget = null;
    tracker.oscillationCount = 0;
    tracker.oscillationTargets.clear();
  };

  async function ensureDefaultsDomain() {
    const storageDomain = typeof ctx.get === 'function' ? ctx.get('storageDomain') : ctx.storageDomain;
    const existing = storageDomain?.get?.(STORAGE_DOMAIN_NAME);
    if (existing) return existing;
    const { domain } = await acquireDefaultsDomain(ctx, zod);
    return domain;
  }

  async function ensureTransitionRoute(agent, role, guard, signal) {
    const state = readState(agent.session);
    const domain = await ensureDefaultsDomain().catch(() => null);
    if (!guard.isCurrent()) return {};
    const saved = readOrchestratorDefaults(domain);
    const currentRoute = agent.model.current() ? normalizeRoute(agent.model.current()) : null;
    const sessionRoute = state[role] ?? null;
    const resolved = await resolveImplicitRoute(ctx.llm, {
      role,
      sessionRoute,
      savedRoute: saved[role] ?? null,
      currentRoute,
      signal,
    });
    if (!guard.isCurrent()) return {};
    if (resolved.savedRepair !== undefined && domain) {
      await writeOrchestratorDefaults(domain, { [role]: resolved.savedRepair }).catch(() => {});
      if (!guard.isCurrent()) return {};
    }
    if (!resolved.route) {
      return { route: sessionRoute ?? currentRoute, notice: null };
    }
    if (!sessionRoute || !sameSelection(sessionRoute, resolved.route)) {
      recordEvent(agent.session, ORCHESTRATOR_EVENTS.config, {
        [role]: resolved.route,
      });
    }
    return { route: resolved.route, notice: resolved.notice };
  }

  function registerClosedTool(definition, options) {
    const tool = withNormalizedArguments(defineTool(definition));
    tool.parameters.additionalProperties = false;
    registerConditionalTool(ctx, tool, options?.when);
  }

  // ── System Prompt Section (100% static when ON) & Dynamic Runtime Context ───
  ctx.systemPrompt.section({
    name: 'antigravity:orchestrator',
    order: (ctx.systemPrompt.getSectionOrder?.('PLAN_POLICY') ?? 500) + 10,
    interpolate: false,
    text: ({ agent }) => (isActiveRoot(agent) ? STATIC_ORCHESTRATOR_POLICY : ''),
  });

  if (typeof ctx.systemPrompt.context === 'function') {
    ctx.systemPrompt.context({
      name: 'antigravity:orchestrator-state',
      order: (ctx.systemPrompt.getContextOrder?.('APPROVAL_POLICY') ?? 115) + 10,
      interpolate: false,
      required: true,
      text: ({ agent, modelSelection }) => (
        isActiveRoot(agent)
          ? buildOrchestratorRuntimeContext(readState(agent.session), modelSelection ?? agent.model.current())
          : ''
      ),
    });
  }

  // ── Conditional Handoff Tools (0 token cost when Orchestrator is OFF) ───────
  const handoffOutput = {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean', required: true },
        phase: { type: 'string', required: true },
        route: { type: 'string', required: true },
      },
    },
    render: (_args, value) => [{
      type: 'text',
      text: value.phase === 'executing'
        ? `Switched to executor (${value.route}). Carry out the plan above.`
        : `Returned to planner (${value.route}). Review the report and revise the plan.`,
    }],
  };

  registerClosedTool({
    name: 'orchestrator_handoff_to_executor',
    description: 'Planner-only handoff: deliver a concrete plan and switch the next step to the faster Executor model.',
    parameters: {
      plan: {
        type: 'string',
        required: true,
        description: 'Actionable implementation plan: target files/symbols, concrete changes, and verification steps.',
      },
      replan_triggers: {
        type: 'array',
        items: { type: 'string' },
        description: 'Explicit conditions under which the executor should call orchestrator_request_replan.',
      },
      fast_track: {
        type: 'boolean',
        description: 'Set true for small 1-2 step edits that do not need a detailed plan.',
      },
    },
    output: handoffOutput,
    async execute(args, exec) {
      if (!isActiveRoot(exec.agent)) {
        throw new Error('orchestrator_handoff_to_executor is only available when Orchestrator is active in a root session');
      }
      const state = readState(exec.agent.session);
      if (state.phase !== 'planning' && state.phase !== 'reviewing') {
        throw new Error(`orchestrator_handoff_to_executor requires planning or reviewing phase (currently "${state.phase}")`);
      }
      const plan = typeof args.plan === 'string' ? args.plan.trim() : '';
      if (!plan) throw new Error('orchestrator_handoff_to_executor requires a non-empty `plan`');
      if (!state.executor) throw new Error('Orchestrator executor route is not configured');

      const guard = lifecycle.capture(exec.agent, exec.signal);
      const { route: targetExecutor } = await ensureTransitionRoute(exec.agent, 'executor', guard, exec.signal);
      guard.assertCurrent();
      if (!targetExecutor) throw new Error('Orchestrator executor route is unavailable');
      const replanTriggers = Array.isArray(args.replan_triggers)
        ? args.replan_triggers.filter((item) => typeof item === 'string' && item.trim() !== '').map((item) => item.trim())
        : [];
      resetTracker(exec.agent.session);
      recordEvent(exec.agent.session, ORCHESTRATOR_EVENTS.handoff, {
        from: state.phase,
        to: 'executing',
        reason: args.fast_track ? 'fast-track handoff' : 'plan ready',
        fastTrack: args.fast_track === true,
        plan,
        replanTriggers,
      });
      exec.agent.model.select(targetExecutor);
      return { ok: true, phase: 'executing', route: formatRoute(targetExecutor) };
    },
    presentCall: (args) => ({
      card: 'generic',
      title: args.fast_track ? 'Fast-track handoff to executor' : 'Handoff plan to executor',
      kind: 'other',
      rawInput: args,
    }),
  }, { when: ({ agent }) => isActiveRoot(agent) });

  registerClosedTool({
    name: 'orchestrator_request_replan',
    description: 'Executor-only hand-back: return control to the Orchestrator Planner when a replan trigger fires, assumptions fail, or a design choice arises.',
    parameters: {
      reason: {
        type: 'string',
        required: true,
        description: 'Short explanation of why the current plan cannot proceed cleanly.',
      },
      summary: {
        type: 'string',
        required: true,
        description: 'What has already been completed and what blocker or unexpected finding occurred.',
      },
    },
    output: handoffOutput,
    async execute(args, exec) {
      if (!isActiveRoot(exec.agent)) {
        throw new Error('orchestrator_request_replan is only available when Orchestrator is active in a root session');
      }
      const state = readState(exec.agent.session);
      if (state.phase !== 'executing') {
        throw new Error(`orchestrator_request_replan is only valid in executing phase (currently "${state.phase}")`);
      }
      const reason = typeof args.reason === 'string' ? args.reason.trim() : '';
      const summary = typeof args.summary === 'string' ? args.summary.trim() : '';
      if (!reason || !summary) {
        throw new Error('orchestrator_request_replan requires non-empty `reason` and `summary`');
      }
      if (!state.planner) throw new Error('Orchestrator planner route is not configured');

      const guard = lifecycle.capture(exec.agent, exec.signal);
      const { route: targetPlanner } = await ensureTransitionRoute(exec.agent, 'planner', guard, exec.signal);
      guard.assertCurrent();
      if (!targetPlanner) throw new Error('Orchestrator planner route is unavailable');
      resetTracker(exec.agent.session);
      recordEvent(exec.agent.session, ORCHESTRATOR_EVENTS.handoff, {
        from: 'executing',
        to: 'planning',
        reason,
      });
      exec.agent.model.select(targetPlanner);
      return { ok: true, phase: 'planning', route: formatRoute(targetPlanner) };
    },
    presentCall: (args) => ({
      card: 'generic',
      title: 'Request replan from planner',
      kind: 'other',
      rawInput: args,
    }),
  }, { when: ({ agent }) => isActiveRoot(agent) });

  // ── Read-Only Guard in Planning / Reviewing (root + delegated subagents) ───
  ctx.on('tools/pre-execute', async (exec, next) => {
    const root = resolveRootAgent(exec.agent);
    if (root && isActiveRoot(root)) {
      const state = readState(root.session);
      if (state.phase === 'planning' || state.phase === 'reviewing') {
        const subNote = exec.agent !== root ? ' (including delegated subagents)' : '';
        if (MUTATION_TOOLS.has(exec.name)) {
          return {
            kind: 'deny',
            reason: `Orchestrator is in read-only ${state.phase} phase (${formatRoute(state.planner)})${subNote}. Call orchestrator_handoff_to_executor before modifying files.`,
          };
        }
        if (SHELL_TOOLS.has(exec.name)) {
          const cmd = commandArgumentForGuard(exec.name, exec.arguments);
          const mutationReason = findShellMutationReason(cmd);
          if (mutationReason) {
            return {
              kind: 'deny',
              reason: `Orchestrator is in read-only ${state.phase} phase (${formatRoute(state.planner)})${subNote}: blocked ${mutationReason}. Call orchestrator_handoff_to_executor first.`,
            };
          }
        }
        if (SIDE_EFFECT_TOOLS.has(exec.name) || (exec.name === 'swarm' && MUTATING_SWARM_ACTIONS.has(exec.arguments?.action))) {
          return {
            kind: 'deny',
            reason: `Orchestrator is in read-only ${state.phase} phase (${formatRoute(state.planner)})${subNote}: side-effect tool "${exec.name}" is blocked until executing phase.`,
          };
        }
      }
    }
    return next();
  });

  // ── Execution Tracking & Automatic Friction Hand-Back ───────────────────────
  ctx.on('tools/post-execute', async (exec, result, next) => {
    if (!isActiveRoot(exec.agent)) return next();
    const guard = lifecycle.capture(exec.agent, exec.signal);
    const downstream = await next();
    if (!guard.isCurrent()) return downstream;
    const state = readState(exec.agent.session);
    if (
      state.phase === 'planning'
      && exec.name === 'exit_plan_mode'
      && result?.isError !== true
      && result?.value?.approved === true
      && state.executor
    ) {
      const { route: targetExecutor } = await ensureTransitionRoute(exec.agent, 'executor', guard, exec.signal);
      if (!guard.isCurrent()) return downstream;
      if (targetExecutor) {
        resetTracker(exec.agent.session);
        recordEvent(exec.agent.session, ORCHESTRATOR_EVENTS.handoff, {
          from: 'planning',
          to: 'executing',
          reason: 'plan approved via exit_plan_mode',
        });
        exec.agent.model.select(targetExecutor);
      }
      return downstream;
    }
    if (state.phase !== 'executing') return downstream;

    const tracker = getTracker(exec.agent.session);
    if (MUTATION_TOOLS.has(exec.name) && result?.isError !== true) {
      if (!state.mutatedThisTurn) {
        recordEvent(exec.agent.session, ORCHESTRATOR_EVENTS.mutated, {});
      }
      const target = mutationTargetPath(exec.arguments);
      tracker.mutatedSinceLastFailure = true;
      if (target) {
        tracker.editCounts.set(target, (tracker.editCounts.get(target) ?? 0) + 1);
        tracker.lastMutatedTarget = target;
      }
    }

    const { failed, summary } = detectToolFailure(exec, result);
    if (failed) {
      tracker.consecutiveErrors += 1;
      tracker.recentErrors.push({ tool: exec.name, summary });
      if (tracker.recentErrors.length > 4) tracker.recentErrors.shift();
      if (tracker.mutatedSinceLastFailure) {
        tracker.oscillationCount += 1;
        if (tracker.lastMutatedTarget) {
          tracker.oscillationTargets.add(tracker.lastMutatedTarget);
        }
        tracker.mutatedSinceLastFailure = false;
      }
    } else if (!ORCHESTRATOR_TOOLS.has(exec.name)) {
      tracker.consecutiveErrors = 0;
      if (SHELL_TOOLS.has(exec.name)) {
        tracker.oscillationCount = 0;
        tracker.oscillationTargets.clear();
        tracker.mutatedSinceLastFailure = false;
      }
    }

    const hotFile = [...tracker.editCounts.entries()].find(([, count]) => count >= HOT_FILE_EDIT_THRESHOLD);
    const oscillationThreshold = Math.max(2, state.frictionThreshold);
    let frictionReason = null;
    if (tracker.consecutiveErrors >= state.frictionThreshold) {
      frictionReason = `${tracker.consecutiveErrors} consecutive tool failures`;
    } else if (failed && tracker.oscillationCount >= oscillationThreshold) {
      const targetsNote = tracker.oscillationTargets.size > 0
        ? ` on ${[...tracker.oscillationTargets].slice(0, 3).join(', ')}`
        : '';
      frictionReason = `edit-fail oscillation (${tracker.oscillationCount} cycles${targetsNote})`;
    } else if (failed && hotFile) {
      frictionReason = `repeated edits (${hotFile[1]}x) to ${hotFile[0]} with ongoing errors`;
    }

    if (!frictionReason || !state.planner) return downstream;

    const recentLines = tracker.recentErrors
      .map((item) => `- ${item.tool}: ${item.summary}`)
      .join('\n');
    resetTracker(exec.agent.session);

    const { route: targetPlanner } = await ensureTransitionRoute(exec.agent, 'planner', guard, exec.signal);
    if (!guard.isCurrent()) return downstream;
    const effectivePlanner = targetPlanner ?? state.planner;
    recordEvent(exec.agent.session, ORCHESTRATOR_EVENTS.friction, { reason: frictionReason });
    exec.agent.model.select(effectivePlanner);

    const notice = createUserMessage({
      content: [{
        type: 'text',
        text: `[orchestrator friction hand-back]\nExecution hit friction (${frictionReason}) and control has returned to the planner (${formatRoute(effectivePlanner)}).\nRecent failures:\n${recentLines}\nDiagnose the root cause and revise the plan before calling orchestrator_handoff_to_executor again.`,
      }],
      source: {
        kind: 'antigravity-orchestrator',
        form: 'notice',
        summary: `Friction hand-back: ${frictionReason}`,
      },
    });

    return {
      ...downstream,
      additionalContexts: [notice, ...(downstream.additionalContexts ?? [])],
    };
  });

  // ── Pre-Step: Clear Friction on User Input & Sync Manual Picker Overrides ───
  ctx.on('agent/pre-step', async ({ agent, messages, modelSelection }, next) => {
    if (isRootAgent(agent)) {
      if (Array.isArray(messages) && messages.some((m) => m?.source?.kind === 'user')) {
        resetTracker(agent.session);
      }
      const state = readState(agent.session);
      if (state.enabled && modelSelection && state.expectedRoute && !sameSelection(modelSelection, state.expectedRoute)) {
        const override = normalizeRoute(modelSelection);
        const rolePatch = state.phase === 'executing' ? { executor: override } : { planner: override };
        recordEvent(agent.session, ORCHESTRATOR_EVENTS.config, {
          ...rolePatch,
          expectedRoute: override,
        });
      }
    }
    return next();
  });

  // ── Turn Stopping: Auto-Review & Next-Turn Planner Reset ────────────────────
  ctx.on('agent/turn-stopping', async ({ agent, signal }) => {
    if (!isActiveRoot(agent)) return;
    const state = readState(agent.session);
    if (!state.planner || state.phase === 'planning') return;
    const guard = lifecycle.capture(agent, signal);
    const { route: targetPlanner } = await ensureTransitionRoute(agent, 'planner', guard, signal);
    if (!guard.isCurrent()) return;
    const effectivePlanner = targetPlanner ?? state.planner;

    if (state.phase === 'executing' && state.autoReview && state.mutatedThisTurn && !state.reviewedThisTurn && !state.fastTrackThisTurn) {
      recordEvent(agent.session, ORCHESTRATOR_EVENTS.phase, {
        phase: 'reviewing',
        expectedRoute: effectivePlanner,
        reason: 'auto-review after file changes',
      });
      agent.model.select(effectivePlanner);
      agent.steer(createUserMessage({
        content: [{
          type: 'text',
          text: '[orchestrator review] Execution finished after modifying files. Verify the diff and test results against the plan: if complete and verified, present your concise final reply; if anything is missing or broken, call orchestrator_handoff_to_executor with targeted fixes.',
        }],
        source: {
          kind: 'antigravity-orchestrator',
          form: 'notice',
          summary: 'Orchestrator auto-review',
        },
      }));
      return;
    }

    resetTracker(agent.session);
    recordEvent(agent.session, ORCHESTRATOR_EVENTS.phase, {
      phase: 'planning',
      expectedRoute: effectivePlanner,
      reason: 'turn completed; reset to planner',
    });
    agent.model.select(effectivePlanner);
  });

  // ── Plan-Mode Coordination (without crossing isolate: { planMode: true }) ───
  ctx.on('session/event', (session, event) => {
    if (event?.type !== 'plan/mode') return;
    const active = event.data?.active;
    const agent = ctx.agents.get(session.id);
    if (agent?.session !== session || !isActiveRoot(agent)) return;
    const guard = lifecycle.capture(agent);
    queueMicrotask(async () => {
      try {
        if (!guard.isCurrent()) return;
        const state = readState(session);

        if (active === true && state.phase === 'executing' && state.planner) {
          const { route: targetPlanner } = await ensureTransitionRoute(agent, 'planner', guard);
          if (!guard.isCurrent()) return;
          const latest = readState(session);
          if (latest.phase !== 'executing') return;
          const effectivePlanner = targetPlanner ?? latest.planner;
          if (!effectivePlanner) return;
          resetTracker(session);
          recordEvent(session, ORCHESTRATOR_EVENTS.phase, {
            phase: 'planning',
            expectedRoute: effectivePlanner,
            reason: 'entered /plan mode',
          });
          agent.model.select(effectivePlanner);
          return;
        }

        if (active === false && state.phase === 'planning' && state.executor) {
          const hasOpenTurn = ctx.agents.turnBoundaryOf?.(session)?.openTurnStartSeq !== null;
          if (hasOpenTurn) {
            const { route: targetExecutor } = await ensureTransitionRoute(agent, 'executor', guard);
            if (!guard.isCurrent()) return;
            const latest = readState(session);
            if (latest.phase !== 'planning') return;
            const effectiveExecutor = targetExecutor ?? latest.executor;
            if (!effectiveExecutor) return;
            resetTracker(session);
            recordEvent(session, ORCHESTRATOR_EVENTS.handoff, {
              from: 'planning',
              to: 'executing',
              reason: 'plan approved via exit_plan_mode',
            });
            agent.model.select(effectiveExecutor);
          }
        }
      } catch {
        // Best-effort plan-mode route sync; never reject an unhandled microtask.
      }
    });
  });

  // ── Optional /orchestrator Slash Command ────────────────────────────────────
  ctx.effect(() => registerAntigravityCommand(ctx, {
    name: 'orchestrator',
    description: 'Configure or toggle dual-model Orchestrator (Planner + Executor)',
    hint: '[on|off|status|models|set|config|phase]',
    handler: lifecycle.command(async ({ agent, rawInput, signal }, guard) => {
        if (!isRootAgent(agent)) {
          return { kind: 'error', text: '/orchestrator can only be used in the root session.' };
        }
        const tokens = tokenizeArgs(rawInput);
        const sub = (tokens[0] ?? 'status').toLowerCase();
        const domain = await ensureDefaultsDomain();
        guard.assertCurrent();
        const saved = readOrchestratorDefaults(domain);
        const compactionDefaults = readCompactionDefaults(domain);
        const state = readState(agent.session);

        if (sub === 'status' || sub === 'help') {
          return { kind: 'success', text: formatStatusReport(state, saved, compactionDefaults) };
        }

        if (sub === 'models') {
          const current = agent.model.current();
          const catalog = await listAvailableRoutes(ctx.llm);
          const usableProviders = catalog.filter((entry) => Array.isArray(entry.models) && entry.models.length > 0);
          const totalModels = usableProviders.reduce((sum, entry) => sum + entry.models.length, 0);
          const allRoutes = usableProviders.flatMap((entry) => entry.models.map((model) => `${entry.provider}/${model.id}`));
          const currentId = current ? `${current.provider}/${current.model}` : null;
          const alt = allRoutes.find((route) => route !== currentId);
          let exampleLine = '';
          if (currentId && alt) {
            exampleLine = `Example: /orchestrator on ${currentId} ${alt}`;
          } else if (allRoutes.length >= 2) {
            exampleLine = `Example: /orchestrator on ${allRoutes[0]} ${allRoutes[1]}`;
          }
          return {
            kind: 'success',
            text: [
              `Current model: ${formatRoute(current)} | ${totalModels} listable models across ${usableProviders.length} provider(s)`,
              formatAvailableRoutes(catalog, 20),
              ...(exampleLine ? ['', exampleLine] : []),
            ].join('\n'),
          };
        }

        if (sub === 'off') {
          resetTracker(agent.session);
          recordEvent(agent.session, ORCHESTRATOR_EVENTS.config, { enabled: false });
          return {
            kind: 'success',
            text: `Orchestrator disabled. Staying on ${formatRoute(agent.model.current())}.`,
          };
        }

        if (sub === 'on') {
          const fallbackProvider = agent.model.current()?.provider;
          let plannerSpec;
          let executorSpec;
          const positional = [];
          for (const token of tokens.slice(1)) {
            if (token.startsWith('planner=')) plannerSpec = token.slice('planner='.length);
            else if (token.startsWith('executor=')) executorSpec = token.slice('executor='.length);
            else positional.push(token);
          }
          if (positional.length === 1 && !executorSpec) {
            executorSpec = positional[0];
          } else if (positional.length >= 2) {
            plannerSpec ??= positional[0];
            executorSpec ??= positional[1];
          }

          const currentRoute = agent.model.current() ? normalizeRoute(agent.model.current()) : null;
          let planner = null;
          let executor = null;
          let defaultedExecutorFromCurrent = false;
          const fallbackNotices = [];
          const savedRepairs = {};

          try {
            if (plannerSpec !== undefined) {
              planner = await validateRoute(ctx.llm, parseRouteSpec(plannerSpec, fallbackProvider), signal);
            } else {
              const resolved = await resolveImplicitRoute(ctx.llm, {
                role: 'planner',
                sessionRoute: state.planner,
                savedRoute: saved.planner ?? null,
                currentRoute,
                signal,
              });
              if (resolved.savedRepair !== undefined) savedRepairs.planner = resolved.savedRepair;
              if (resolved.notice) fallbackNotices.push(resolved.notice);
              planner = resolved.route;
              if (!planner && resolved.error) throw resolved.error;
            }

            guard.assertCurrent();
            if (executorSpec !== undefined) {
              executor = await validateRoute(ctx.llm, parseRouteSpec(executorSpec, fallbackProvider), signal);
            } else {
              if (!state.executor && !saved.executor && currentRoute) {
                defaultedExecutorFromCurrent = true;
              }
              const resolved = await resolveImplicitRoute(ctx.llm, {
                role: 'executor',
                sessionRoute: state.executor,
                savedRoute: saved.executor ?? null,
                currentRoute,
                signal,
              });
              if (resolved.savedRepair !== undefined) savedRepairs.executor = resolved.savedRepair;
              if (resolved.notice) fallbackNotices.push(resolved.notice);
              executor = resolved.route;
              if (!executor && resolved.error) throw resolved.error;
            }
          } catch (error) {
            return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
          }

          guard.assertCurrent();
          if (!planner || !executor) {
            const catalog = await listAvailableRoutes(ctx.llm);
            return {
              kind: 'error',
              text: [
                'Cannot start Orchestrator without both Planner and Executor routes.',
                'Example: /orchestrator on <planner-provider/model> <executor-provider/model> (or /orchestrator on <executor-provider/model> to keep current model as Planner).',
                '',
                'Available routes:',
                formatAvailableRoutes(catalog, 20),
              ].join('\n'),
            };
          }

          const autoReview = state.enabled ? state.autoReview : (saved.autoReview ?? state.autoReview);
          const frictionThreshold = state.enabled
            ? state.frictionThreshold
            : (saved.frictionThreshold ?? state.frictionThreshold);
          const { compactThresholdTokens, compactThresholdRatio } = resolveEffectiveCompactConfig(state, compactionDefaults);

          if (plannerSpec !== undefined || executorSpec !== undefined) {
            await writeOrchestratorDefaults(domain, { planner, executor });
          } else if (Object.keys(savedRepairs).length > 0) {
            await writeOrchestratorDefaults(domain, savedRepairs);
          }

          guard.assertCurrent();
          resetTracker(agent.session);
          recordEvent(agent.session, ORCHESTRATOR_EVENTS.config, {
            enabled: true,
            planner,
            executor,
            autoReview,
            frictionThreshold,
            compactThresholdTokens,
            compactThresholdRatio,
            compactOverridden: state.compactOverridden,
            expectedRoute: planner,
          });
          agent.model.select(planner);

          const identicalNote = defaultedExecutorFromCurrent && sameSelection(planner, executor)
            ? 'Tip: Both Planner and Executor defaulted to your current model. Click either route in the bar above (or run /orchestrator set) to select models and reasoning efforts.'
            : sameSelection(planner, executor)
              ? 'Note: Planner and Executor currently use the exact same route and reasoning effort; model switches will be no-ops until one is changed.'
              : '';

          return {
            kind: 'success',
            text: [
              `Orchestrator enabled (phase: planning) | Planner: ${formatRoute(planner)} | Executor: ${formatRoute(executor)}`,
              `- Planner: ${formatRoute(planner)}`,
              `- Executor: ${formatRoute(executor)}`,
              `- Auto-review after edits: ${autoReview ? 'on' : 'off'} | Friction threshold: ${frictionThreshold} | Auto-compact: ${formatCompactThreshold(compactThresholdTokens, compactThresholdRatio)}`,
              ...fallbackNotices,
              ...(identicalNote ? [identicalNote] : []),
            ].join('\n'),
          };
        }

        if (sub === 'set') {
          const role = tokens[1]?.toLowerCase();
          const spec = tokens[2];
          if ((role !== 'planner' && role !== 'executor') || !spec) {
            return { kind: 'error', text: 'Usage: /orchestrator set planner|executor <provider/model[@effort]>' };
          }
          let route;
          try {
            route = await validateRoute(ctx.llm, parseRouteSpec(spec, agent.model.current()?.provider), signal);
          } catch (error) {
            return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
          }

          guard.assertCurrent();
          await writeOrchestratorDefaults(domain, { [role]: route });
          guard.assertCurrent();
          if (state.enabled) {
            const switchingActive = (role === 'planner' && state.phase !== 'executing')
              || (role === 'executor' && state.phase === 'executing');
            recordEvent(agent.session, ORCHESTRATOR_EVENTS.config, {
              [role]: route,
              ...(switchingActive ? { expectedRoute: route } : {}),
            });
            if (switchingActive) agent.model.select(route);
          }
          return {
            kind: 'success',
            text: `Saved default ${role} route: ${formatRoute(route)}.`,
          };
        }

        if (sub === 'config') {
          const key = tokens[1]?.toLowerCase();
          const val = tokens[2]?.toLowerCase();
          if (key === 'auto-review' && (val === 'on' || val === 'off')) {
            const autoReview = val === 'on';
            await writeOrchestratorDefaults(domain, { autoReview });
            guard.assertCurrent();
            if (state.enabled) recordEvent(agent.session, ORCHESTRATOR_EVENTS.config, { autoReview });
            return { kind: 'success', text: `Orchestrator auto-review set to ${val}.` };
          }
          if (key === 'friction') {
            const n = Number(val);
            if (!Number.isInteger(n) || n < 1 || n > 10) {
              return { kind: 'error', text: 'Friction threshold must be an integer between 1 and 10.' };
            }
            await writeOrchestratorDefaults(domain, { frictionThreshold: n });
            guard.assertCurrent();
            if (state.enabled) recordEvent(agent.session, ORCHESTRATOR_EVENTS.config, { frictionThreshold: n });
            return { kind: 'success', text: `Orchestrator friction threshold set to ${n}.` };
          }
          if (key === 'compact') {
            let parsed;
            try {
              parsed = parseCompactThreshold(tokens[2]);
            } catch (error) {
              return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
            }
            await writeCompactionDefaults(domain, {
              compactThresholdTokens: parsed.tokens,
              compactThresholdRatio: parsed.ratio,
            });
            guard.assertCurrent();
            await writeOrchestratorDefaults(domain, {
              compactThresholdTokens: parsed.tokens,
              compactThresholdRatio: parsed.ratio,
            });
            guard.assertCurrent();
            if (state.enabled) {
              recordEvent(agent.session, ORCHESTRATOR_EVENTS.config, {
                compactThresholdTokens: parsed.tokens,
                compactThresholdRatio: parsed.ratio,
                compactOverridden: true,
              });
            }
            const display = formatCompactThreshold(parsed.tokens, parsed.ratio);
            return {
              kind: 'success',
              text: parsed.tokens === null && parsed.ratio === null
                ? 'Auto-compact soft threshold disabled (using native model window threshold).'
                : parsed.ratio !== null && parsed.tokens !== null
                  ? `Auto-compact threshold set to dual constraint ${display} (whichever triggers first).`
                  : parsed.ratio !== null
                    ? `Auto-compact threshold set to ${display} of active model context window.`
                    : `Auto-compact threshold set to ${display} (${parsed.tokens} tokens).`,
            };
          }
          return {
            kind: 'error',
            text: 'Usage: /orchestrator config auto-review on|off | friction <1-10> | compact <tokens|percent%|percent%+tokens|off>',
          };
        }

        if (sub === 'phase') {
          const targetPhase = tokens[1]?.toLowerCase();
          if (targetPhase !== 'planning' && targetPhase !== 'executing') {
            return { kind: 'error', text: 'Usage: /orchestrator phase planning|executing' };
          }
          if (!state.enabled) {
            return { kind: 'error', text: 'Orchestrator is off. Run /orchestrator on first.' };
          }
          const role = targetPhase === 'executing' ? 'executor' : 'planner';
          if (!state[role]) {
            return { kind: 'error', text: `Cannot switch to ${targetPhase}: route is not configured.` };
          }
          const { route: targetRoute, notice: fallbackNotice } = await ensureTransitionRoute(agent, role, guard, signal);
          guard.assertCurrent();
          if (!targetRoute) {
            return { kind: 'error', text: `Cannot switch to ${targetPhase}: no available model route.` };
          }
          resetTracker(agent.session);
          recordEvent(agent.session, ORCHESTRATOR_EVENTS.phase, {
            phase: targetPhase,
            expectedRoute: targetRoute,
            reason: 'manual /orchestrator phase command',
          });
          agent.model.select(targetRoute);
          return {
            kind: 'success',
            text: [
              `Switched Orchestrator phase to ${targetPhase} (${formatRoute(targetRoute)}).`,
              ...(fallbackNotice ? [fallbackNotice] : []),
            ].join('\n'),
          };
        }

        return { kind: 'error', text: `Unknown subcommand "${sub}".\n\n${COMMAND_USAGE}` };
      }),
  }, lifecycle.scopeKey), 'antigravity: /orchestrator command');
}
