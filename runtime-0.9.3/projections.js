/**
 * Session projections and durable event vocabulary for Antigravity orchestration
 * (dual-model Orchestrator and native Swarm).
 *
 * Shared by the host registration (`index.js`, so historical sessions cold-replay
 * without mounting a preset) and the preset plugins (`orchestrator.js`, `swarm.js`).
 * @module dsh-antigravity-preset/projections
 */

// Retained agents still own the old key. Version the derived view, never the persisted events below.
const ORCHESTRATOR_STATE_VERSION = 6;
export const ORCHESTRATOR_PROJECTION_KEY = `antigravityOrchestratorV${ORCHESTRATOR_STATE_VERSION}`;
const SWARM_STATE_VERSION = 3;
export const SWARM_PROJECTION_KEY = `antigravitySwarmV${SWARM_STATE_VERSION}`;

export const DEFAULT_COMPACT_TOKENS = 375000;
export const DEFAULT_COMPACT_RATIO = 0.6;
export const DEFAULT_ORCHESTRATOR_COMPACT_TOKENS = DEFAULT_COMPACT_TOKENS;
export const MIN_ORCHESTRATOR_COMPACT_TOKENS = 64000;
export const MAX_ORCHESTRATOR_COMPACT_TOKENS = 2000000;
export const MIN_ORCHESTRATOR_COMPACT_RATIO = 0.1;
export const MAX_ORCHESTRATOR_COMPACT_RATIO = 0.95;

export const SWARM_MAX_POSTS = 120;
export const SWARM_MAX_APPROVALS = 40;

export const ORCHESTRATOR_EVENTS = Object.freeze({
  config: 'plugin:dsh-antigravity-preset/orchestrator/config',
  phase: 'plugin:dsh-antigravity-preset/orchestrator/phase',
  handoff: 'plugin:dsh-antigravity-preset/orchestrator/handoff',
  friction: 'plugin:dsh-antigravity-preset/orchestrator/friction',
  mutated: 'plugin:dsh-antigravity-preset/orchestrator/mutated',
});

export const SWARM_EVENTS = Object.freeze({
  config: 'plugin:dsh-antigravity-preset/swarm/config',
  member: 'plugin:dsh-antigravity-preset/swarm/member',
  post: 'plugin:dsh-antigravity-preset/swarm/post',
  approval: 'plugin:dsh-antigravity-preset/swarm/approval',
});

function createRouteSchema(zod) {
  return zod.object({
    provider: zod.string().min(1),
    model: zod.string().min(1),
    reasoningEffort: zod.string().min(1).optional(),
  }).strict();
}

/** An unrecorded session may already run the default Antigravity composition. */
function initialPresetState(header) {
  return { presetActive: header?.agentPreset == null || header.agentPreset === 'antigravity', presetEpoch: 0 };
}

/** Keep lifecycle metadata in checkpoints, not in either client view. */
function presetStateShape(zod) {
  return { presetActive: zod.boolean(), presetEpoch: zod.number().int().nonnegative() };
}

/** Only leaving invalidates work: the first turn can merely record the current preset. */
function selectPreset(state, event, disable) {
  const preset = event.data?.agentPreset;
  if (typeof preset !== 'string' || !preset) return state;
  const presetActive = preset === 'antigravity';
  if (presetActive === state.presetActive) return state;
  if (presetActive) return { ...state, presetActive };
  return { ...disable(state), presetActive, presetEpoch: state.presetEpoch + 1 };
}

/** Clear transient planning state while retaining route and compaction preferences. */
function disableOrchestrator(state) {
  return {
    ...state,
    enabled: false,
    phase: 'off',
    expectedRoute: null,
    mutatedThisTurn: false,
    reviewedThisTurn: false,
    fastTrackThisTurn: false,
    activePlan: null,
    activeReplanTriggers: [],
    planCompacted: false,
    lastTransition: state.enabled
      ? { kind: 'config', reason: 'disabled', from: state.phase, to: 'off' }
      : state.lastTransition,
  };
}

/** A new preset generation must not address workers from the previous one. */
function disableSwarm(state) {
  return { ...state, enabled: false, members: {}, posts: [], totalPosts: 0, approvals: [] };
}

/**
 * Return a detached route snapshot, omitting `reasoningEffort` when absent.
 * @param route - `{ provider, model, reasoningEffort? }`.
 * @returns normalized route object.
 */
export function normalizeRoute(route) {
  if (!route || typeof route !== 'object') {
    throw new TypeError('route must be an object with provider and model');
  }
  const provider = typeof route.provider === 'string' ? route.provider.trim() : '';
  const model = typeof route.model === 'string' ? route.model.trim() : '';
  if (!provider || !model) {
    throw new Error('route requires non-empty provider and model');
  }
  const effort = typeof route.reasoningEffort === 'string' && route.reasoningEffort.trim() !== ''
    ? route.reasoningEffort.trim()
    : undefined;
  return {
    provider,
    model,
    ...(effort === undefined ? {} : { reasoningEffort: effort }),
  };
}

function normalizeNullableRoute(route) {
  return route == null ? null : normalizeRoute(route);
}

/**
 * Compare two routes by `provider` and `model` only (ignoring reasoning effort).
 * @param a - first route.
 * @param b - second route.
 * @returns whether both refer to the same provider/model pair.
 */
export function sameRoute(a, b) {
  return Boolean(a && b && a.provider === b.provider && a.model === b.model);
}

/**
 * Compare complete model selections including `reasoningEffort`.
 * @param a - first selection.
 * @param b - second selection.
 * @returns whether provider, model, and reasoningEffort match identically.
 */
export function sameSelection(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.provider === b.provider
    && a.model === b.model
    && (a.reasoningEffort ?? undefined) === (b.reasoningEffort ?? undefined);
}

/**
 * Render a route for status messages, prompt directives, and tool output.
 * @param route - route object or null/undefined.
 * @returns formatted string like `provider/model@effort` or `(unset)`.
 */
export function formatRoute(route) {
  if (!route) return '(unset)';
  return route.reasoningEffort
    ? `${route.provider}/${route.model}@${route.reasoningEffort}`
    : `${route.provider}/${route.model}`;
}

function normalizeCompactThresholdValue(raw, fallback) {
  if (raw === null) return null;
  if (
    Number.isInteger(raw)
    && raw >= MIN_ORCHESTRATOR_COMPACT_TOKENS
    && raw <= MAX_ORCHESTRATOR_COMPACT_TOKENS
  ) {
    return raw;
  }
  return fallback;
}

function normalizeCompactRatioValue(raw, fallback) {
  if (raw === null) return null;
  if (
    typeof raw === 'number'
    && Number.isFinite(raw)
    && raw >= MIN_ORCHESTRATOR_COMPACT_RATIO
    && raw <= MAX_ORCHESTRATOR_COMPACT_RATIO
  ) {
    return Math.round(raw * 10000) / 10000;
  }
  return fallback;
}

function normalizeTriggerList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => typeof item === 'string' && item.trim() !== '')
    .map((item) => item.trim());
}

const MUTATING_SHELL_CMDS = new Set([
  'rm', 'rmdir', 'mv', 'cp', 'mkdir', 'touch', 'tee', 'chmod', 'chown', 'ln', 'dd', 'truncate', 'patch', 'install',
  'del', 'erase', 'rd', 'md', 'ren', 'rename', 'move', 'copy', 'xcopy', 'robocopy',
  'set-content', 'add-content', 'clear-content', 'out-file', 'new-item', 'remove-item', 'move-item',
  'copy-item', 'rename-item', 'tee-object', 'ni', 'ri', 'mi', 'cpi', 'rni', 'sc', 'ac',
]);
const MUTATING_GIT_SUBCMDS = new Set([
  'add', 'commit', 'push', 'pull', 'fetch', 'merge', 'rebase', 'cherry-pick', 'reset',
  'checkout', 'switch', 'restore', 'clean', 'revert', 'apply', 'am', 'rm', 'mv', 'init', 'clone',
]);
const MUTATING_PKG_SUBCMDS = new Set([
  'install', 'i', 'add', 'remove', 'rm', 'uninstall', 'update', 'up', 'upgrade', 'publish',
  'unpublish', 'version', 'link', 'unlink', 'ci', 'init',
]);
const SCRIPT_ENGINES = new Set(['node', 'nodejs', 'python', 'python3', 'py', 'deno', 'bun', 'ruby', 'perl']);
const SHELL_WRAPPERS = new Set(['bash', 'sh', 'zsh', 'dash', 'pwsh', 'powershell', 'cmd']);

function blankQuotedText(command) {
  let out = '';
  let quote = '';
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (ch === '\\' && quote !== "'" && i + 1 < command.length) {
        out += '  ';
        i += 1;
        continue;
      }
      if (ch === quote) {
        if (quote === "'" && command[i + 1] === "'") {
          out += '  ';
          i += 1;
          continue;
        }
        quote = '';
        out += ' ';
        continue;
      }
      out += ch === '\n' || ch === '\r' ? ch : ' ';
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      out += ' ';
    } else {
      out += ch;
    }
  }
  return out;
}

function unquoteShellArg(token) {
  if (!token || token.length < 2) return token;
  const first = token[0];
  const last = token[token.length - 1];
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
    return token.slice(1, -1).replace(/\\(["\\])/g, '$1').replace(/''/g, "'");
  }
  return token;
}

function normalizeCmdHead(blankedSegment) {
  let s = blankedSegment.trimStart();
  while (s.startsWith('(') || s.startsWith('&') || s.startsWith('. ')) {
    s = s.replace(/^[(&.\s]+/, '');
  }
  while (true) {
    const envMatch = /^[A-Za-z_][A-Za-z0-9_]*=\S+\s+/.exec(s);
    if (envMatch) {
      s = s.slice(envMatch[0].length);
      continue;
    }
    const sudoMatch = /^(?:sudo|env|command|nohup)\s+/i.exec(s);
    if (sudoMatch) {
      s = s.slice(sudoMatch[0].length);
      continue;
    }
    break;
  }
  return s.trim();
}

function detectGitMutation(tokens) {
  let i = 1;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === '-C' || t === '-c' || t === '--git-dir' || t === '--work-tree' || t === '--namespace') {
      i += 2;
      continue;
    }
    if (t.startsWith('-')) {
      i += 1;
      continue;
    }
    break;
  }
  const sub = tokens[i]?.toLowerCase();
  if (!sub) return null;
  if (MUTATING_GIT_SUBCMDS.has(sub)) return `mutating git subcommand (${sub})`;
  const rest = tokens.slice(i + 1).map((t) => t.toLowerCase());
  if (sub === 'stash' && ['push', 'pop', 'apply', 'drop', 'clear', 'save'].includes(rest[0])) {
    return 'mutating git stash command';
  }
  if (sub === 'branch' && rest.some((t) => /^-(?:[dDmMcC]|-delete|-move|-copy)$/.test(t))) {
    return 'mutating git branch command';
  }
  if (sub === 'tag' && rest.length > 0 && rest.some((t) => /^-[adsf]$/.test(t) || !t.startsWith('-'))) {
    if (!rest.includes('-l') && !rest.includes('--list') && !rest.includes('-v') && !rest.includes('--verify')) {
      return 'mutating git tag command';
    }
  }
  if (sub === 'worktree' && ['add', 'remove', 'prune', 'move'].includes(rest[0])) {
    return 'mutating git worktree command';
  }
  if (sub === 'config' && rest.some((t) => /^--(?:global|local|system|unset|unset-all|add|replace-all)$/.test(t))) {
    return 'mutating git config command';
  }
  return null;
}

/**
 * Heuristic detector for shell commands that likely mutate workspace files, VCS state,
 * or packages. Used as a read-only defense layer during planning/reviewing/verifier turns.
 * Not a formal OS sandbox.
 * @param command - shell command string.
 * @param depth - recursion depth for wrapped subshells.
 * @returns short reason string if likely mutating, otherwise `null`.
 */
export function findShellMutationReason(command, depth = 0) {
  if (typeof command !== 'string' || !command.trim() || depth > 2) return null;
  const blanked = blankQuotedText(command);
  const withoutSafeRedirects = blanked.replace(/(?:[12&*]?>>?\s*(?:&\s*[12]|\/dev\/null|\$null)\b)/gi, ' ');
  if (/(?:^|[\s;|&])(?:[12&*]?>>?)\s*[^\s&|;]/u.test(withoutSafeRedirects)) {
    return 'shell file redirection';
  }

  const sepRe = /(?:&&|\|\||[;\r\n|])+/g;
  const ranges = [];
  let cursor = 0;
  let sepMatch;
  while ((sepMatch = sepRe.exec(blanked)) !== null) {
    ranges.push([cursor, sepMatch.index]);
    cursor = sepMatch.index + sepMatch[0].length;
  }
  ranges.push([cursor, blanked.length]);

  for (const [start, end] of ranges) {
    const rawSeg = command.slice(start, end);
    const blankSeg = blanked.slice(start, end);
    const normalized = normalizeCmdHead(blankSeg);
    if (!normalized) continue;

    const tokens = normalized.split(/\s+/);
    const rawHead = (tokens[0] ?? '').toLowerCase();
    const cmdName = rawHead.replace(/\.exe$/i, '');

    if (MUTATING_SHELL_CMDS.has(cmdName)) {
      return `mutating shell command (${cmdName})`;
    }
    if ((cmdName === 'sed' || cmdName === 'perl') && /\s-i(?:\b|$|[a-zA-Z0-9.])/u.test(normalized)) {
      return `in-place file edit (${cmdName} -i)`;
    }
    if (cmdName === 'git') {
      const gitReason = detectGitMutation(tokens);
      if (gitReason) return gitReason;
    }
    if ((cmdName === 'npm' || cmdName === 'pnpm' || cmdName === 'yarn') && tokens[1] && MUTATING_PKG_SUBCMDS.has(tokens[1].toLowerCase())) {
      return `package manager mutation (${cmdName} ${tokens[1]})`;
    }
    if (cmdName === 'gh' && /^(?:pr\s+(?:create|merge|close|edit|comment)|issue\s+(?:create|close|edit|comment)|release\s+(?:create|delete|edit|upload)|repo\s+(?:create|delete|edit))/i.test(tokens.slice(1).join(' '))) {
      return 'mutating gh CLI command';
    }
    if (SCRIPT_ENGINES.has(cmdName)) {
      if (/\b(?:writeFileSync|writeFile|appendFileSync|appendFile|unlinkSync|rmSync|rmdirSync|mkdirSync|renameSync|copyFileSync|chmodSync|chownSync|truncateSync|createWriteStream)\s*\(|\bopen\s*\([^)]*,\s*['"][wa+x]/i.test(rawSeg)) {
        return `scripted file write (${cmdName})`;
      }
    }
    if (SHELL_WRAPPERS.has(cmdName)) {
      const nestedMatch = /(?:^|\s)(?:-c|-lc|-command|\/c|\/k)\s+("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/i.exec(rawSeg);
      if (nestedMatch) {
        const innerReason = findShellMutationReason(unquoteShellArg(nestedMatch[1]), depth + 1);
        if (innerReason) return innerReason;
      }
    }
  }

  return null;
}

/**
 * Create the initial un-enabled Orchestrator state snapshot.
 * @param header - optional immutable session metadata.
 * @returns initial projection state object.
 */
export function createInitialOrchestratorState(header) {
  return {
    ...initialPresetState(header),
    enabled: false,
    phase: 'off',
    planner: null,
    executor: null,
    autoReview: true,
    frictionThreshold: 2,
    compactThresholdTokens: DEFAULT_COMPACT_TOKENS,
    compactThresholdRatio: DEFAULT_COMPACT_RATIO,
    compactOverridden: false,
    handoffCount: 0,
    expectedRoute: null,
    lastTransition: null,
    mutatedThisTurn: false,
    reviewedThisTurn: false,
    fastTrackThisTurn: false,
    activePlan: null,
    activeReplanTriggers: [],
    planCompacted: false,
  };
}

/**
 * Fold one session event into an Orchestrator projection state.
 * Shared by the DSH projection definition and synchronous cross-realm readers
 * such as `compaction.js`.
 * @param state - previous state snapshot.
 * @param event - session event `{ type, data }`.
 * @returns next state snapshot.
 */
export function foldOrchestratorEvent(state, event) {
  if (event?.type === 'agent-preset/selected') return selectPreset(state, event, disableOrchestrator);
  if (!state.presetActive) return state;
  switch (event?.type) {
    case 'turn/start':
      if (
        !state.mutatedThisTurn
        && !state.reviewedThisTurn
        && !state.fastTrackThisTurn
        && state.activePlan === null
        && state.activeReplanTriggers.length === 0
        && !state.planCompacted
      ) {
        return state;
      }
      return {
        ...state,
        mutatedThisTurn: false,
        reviewedThisTurn: false,
        fastTrackThisTurn: false,
        activePlan: null,
        activeReplanTriggers: [],
        planCompacted: false,
      };

    case 'compaction/summary':
      if (state.activePlan !== null && (state.phase === 'executing' || state.phase === 'reviewing') && !state.planCompacted) {
        return {
          ...state,
          planCompacted: true,
        };
      }
      return state;

    case ORCHESTRATOR_EVENTS.config: {
      const data = event.data ?? {};
      const enabled = data.enabled ?? state.enabled;
      const planner = data.planner !== undefined ? normalizeNullableRoute(data.planner) : state.planner;
      const executor = data.executor !== undefined ? normalizeNullableRoute(data.executor) : state.executor;
      const autoReview = data.autoReview ?? state.autoReview;
      const frictionThreshold = data.frictionThreshold ?? state.frictionThreshold;
      let compactThresholdTokens = data.compactThresholdTokens !== undefined
        ? normalizeCompactThresholdValue(data.compactThresholdTokens, state.compactThresholdTokens)
        : state.compactThresholdTokens;
      let compactThresholdRatio = data.compactThresholdRatio !== undefined
        ? normalizeCompactRatioValue(data.compactThresholdRatio, state.compactThresholdRatio)
        : state.compactThresholdRatio;
      if (
        data.compactThresholdRatio !== undefined
        && compactThresholdRatio !== null
        && data.compactThresholdTokens === undefined
      ) {
        compactThresholdTokens = null;
      } else if (
        data.compactThresholdTokens !== undefined
        && compactThresholdTokens !== null
        && data.compactThresholdRatio === undefined
      ) {
        compactThresholdRatio = null;
      }
      const compactOverridden = data.compactOverridden !== undefined
        ? Boolean(data.compactOverridden)
        : (state.compactOverridden
          || data.compactThresholdTokens !== undefined
          || data.compactThresholdRatio !== undefined);

      const configured = {
        ...state, planner, executor, autoReview, frictionThreshold,
        compactThresholdTokens, compactThresholdRatio, compactOverridden,
      };
      if (!enabled) return disableOrchestrator(configured);

      const phase = state.phase === 'off' ? 'planning' : state.phase;
      const expectedRoute = data.expectedRoute !== undefined
        ? normalizeNullableRoute(data.expectedRoute)
        : (phase === 'executing' ? executor : planner);
      const lastTransition = !state.enabled
        ? { kind: 'config', reason: 'enabled', from: 'off', to: phase }
        : state.lastTransition;

      return { ...configured, enabled: true, phase, expectedRoute, lastTransition };
    }

    case ORCHESTRATOR_EVENTS.phase: {
      const data = event.data ?? {};
      const phase = data.phase ?? state.phase;
      const expectedRoute = data.expectedRoute !== undefined
        ? normalizeNullableRoute(data.expectedRoute)
        : (phase === 'executing' ? state.executor : phase === 'off' ? null : state.planner);
      const keepPlan = phase === 'executing' || phase === 'reviewing';
      return {
        ...state,
        phase,
        expectedRoute,
        reviewedThisTurn: state.reviewedThisTurn || phase === 'reviewing',
        fastTrackThisTurn: phase === 'executing' ? state.fastTrackThisTurn : false,
        activePlan: keepPlan ? state.activePlan : null,
        activeReplanTriggers: keepPlan ? state.activeReplanTriggers : [],
        planCompacted: keepPlan ? state.planCompacted : false,
        lastTransition: data.reason !== undefined
          ? { kind: 'phase', reason: String(data.reason), from: state.phase, to: phase }
          : state.lastTransition,
      };
    }

    case ORCHESTRATOR_EVENTS.handoff: {
      const data = event.data ?? {};
      const to = data.to;
      const from = data.from ?? state.phase;
      const expectedRoute = to === 'executing' ? state.executor : state.planner;
      let activePlan = null;
      let activeReplanTriggers = [];
      if (to === 'executing') {
        const nextPlan = typeof data.plan === 'string' && data.plan.trim() ? data.plan.trim() : null;
        activePlan = nextPlan ?? state.activePlan;
        activeReplanTriggers = data.replanTriggers !== undefined
          ? normalizeTriggerList(data.replanTriggers)
          : (nextPlan ? [] : state.activeReplanTriggers);
      }
      return {
        ...state,
        phase: to,
        handoffCount: state.handoffCount + 1,
        expectedRoute,
        fastTrackThisTurn: to === 'executing' ? data.fastTrack === true : false,
        activePlan,
        activeReplanTriggers,
        planCompacted: false,
        lastTransition: {
          kind: 'handoff',
          reason: typeof data.reason === 'string' ? data.reason : '',
          from,
          to,
        },
      };
    }

    case ORCHESTRATOR_EVENTS.friction: {
      const data = event.data ?? {};
      const reason = typeof data.reason === 'string' && data.reason ? data.reason : 'execution friction';
      return {
        ...state,
        phase: 'planning',
        handoffCount: state.handoffCount + 1,
        expectedRoute: state.planner,
        fastTrackThisTurn: false,
        activePlan: null,
        activeReplanTriggers: [],
        planCompacted: false,
        lastTransition: {
          kind: 'friction',
          reason,
          from: state.phase,
          to: 'planning',
        },
      };
    }

    case ORCHESTRATOR_EVENTS.mutated:
      return state.mutatedThisTurn ? state : { ...state, mutatedThisTurn: true };

    default:
      return state;
  }
}

const sessionOrchestratorCache = new WeakMap();

/**
 * Read Orchestrator state synchronously from a DSH `Session` without Cordis
 * projection-handle coupling (used by `compaction.js` inside isolated groups).
 * Results are memoized per `(session, events.length, lastSeq)` and folded
 * incrementally when new events append.
 * @param session - DSH session instance exposing `snapshotEvents()`.
 * @returns folded Orchestrator state snapshot.
 */
export function readOrchestratorStateFromSession(session) {
  const events = typeof session?.snapshotEvents === 'function'
    ? session.snapshotEvents()
    : (Array.isArray(session?.events) ? session.events : null);
  if (!Array.isArray(events)) {
    return createInitialOrchestratorState(session?.header);
  }
  const len = events.length;
  const lastSeq = len > 0 ? events[len - 1]?.seq : undefined;
  const cached = sessionOrchestratorCache.get(session);
  if (cached && cached.length === len && cached.lastSeq === lastSeq) {
    return cached.state;
  }

  let startIndex = 0;
  let state = createInitialOrchestratorState(session.header);
  if (
    cached
    && len > cached.length
    && (cached.length === 0 || events[cached.length - 1]?.seq === cached.lastSeq)
  ) {
    startIndex = cached.length;
    state = cached.state;
  }

  for (let i = startIndex; i < len; i += 1) {
    state = foldOrchestratorEvent(state, events[i]);
  }
  sessionOrchestratorCache.set(session, { length: len, lastSeq, state });
  return state;
}

/**
 * Build the versioned Orchestrator session projection using host `zod`.
 * @param zod - `z` exported by host `zod`.
 * @returns DSH session projection definition.
 */
export function createOrchestratorProjection(zod) {
  const routeSchema = createRouteSchema(zod);

  const transitionSchema = zod.object({
    kind: zod.string(),
    reason: zod.string(),
    from: zod.string(),
    to: zod.string(),
  }).strict();

  const phaseSchema = zod.enum(['off', 'planning', 'executing', 'reviewing']);
  const compactThresholdSchema = zod.number().int()
    .min(MIN_ORCHESTRATOR_COMPACT_TOKENS)
    .max(MAX_ORCHESTRATOR_COMPACT_TOKENS)
    .nullable();
  const compactRatioSchema = zod.number()
    .min(MIN_ORCHESTRATOR_COMPACT_RATIO)
    .max(MAX_ORCHESTRATOR_COMPACT_RATIO)
    .nullable();

  const stateSchema = zod.object({
    ...presetStateShape(zod),
    enabled: zod.boolean(),
    phase: phaseSchema,
    planner: routeSchema.nullable(),
    executor: routeSchema.nullable(),
    autoReview: zod.boolean(),
    frictionThreshold: zod.number().int().min(1),
    compactThresholdTokens: compactThresholdSchema,
    compactThresholdRatio: compactRatioSchema,
    compactOverridden: zod.boolean(),
    handoffCount: zod.number().int().nonnegative(),
    expectedRoute: routeSchema.nullable(),
    lastTransition: transitionSchema.nullable(),
    mutatedThisTurn: zod.boolean(),
    reviewedThisTurn: zod.boolean(),
    fastTrackThisTurn: zod.boolean(),
    activePlan: zod.string().nullable(),
    activeReplanTriggers: zod.array(zod.string()),
    planCompacted: zod.boolean(),
  }).strict();

  const wireViewSchema = zod.object({
    enabled: zod.boolean(),
    phase: phaseSchema,
    planner: routeSchema.nullable(),
    executor: routeSchema.nullable(),
    autoReview: zod.boolean(),
    frictionThreshold: zod.number().int().min(1),
    compactThresholdTokens: compactThresholdSchema,
    compactThresholdRatio: compactRatioSchema,
    compactOverridden: zod.boolean(),
    handoffCount: zod.number().int().nonnegative(),
    lastTransition: transitionSchema.nullable(),
  }).strict();

  return {
    key: ORCHESTRATOR_PROJECTION_KEY,
    stateVersion: ORCHESTRATOR_STATE_VERSION,
    stateSchema,
    init: createInitialOrchestratorState,
    apply: foldOrchestratorEvent,
    wire: {
      viewSchema: wireViewSchema,
      view: (s) => ({
        enabled: s.enabled,
        phase: s.phase,
        planner: s.planner,
        executor: s.executor,
        autoReview: s.autoReview,
        frictionThreshold: s.frictionThreshold,
        compactThresholdTokens: s.compactThresholdTokens,
        compactThresholdRatio: s.compactThresholdRatio,
        compactOverridden: s.compactOverridden,
        handoffCount: s.handoffCount,
        lastTransition: s.lastTransition,
      }),
      summary: false,
    },
  };
}

/**
 * Build the versioned Swarm session projection definition using host `zod`.
 * Folds Swarm config, member roster, bounded message board posts, and approval audit records.
 * @param zod - `z` exported by host `zod`.
 * @returns DSH session projection definition.
 */
export function createSwarmProjection(zod) {
  const routeSchema = createRouteSchema(zod);

  const memberSchema = zod.object({
    name: zod.string().min(1),
    sessionId: zod.string().nullable(),
    parent: zod.string().min(1),
    role: zod.enum(['worker', 'verifier', 'monitor']),
    model: routeSchema.nullable(),
    workspace: zod.enum(['inherit', 'worktree', 'share', 'branch']),
    worktreePath: zod.string().nullable(),
    worktreeBranch: zod.string().nullable(),
    state: zod.enum(['working', 'waiting', 'paused', 'stopped', 'killed']),
    brief: zod.string(),
    updatedAt: zod.number(),
  }).strict();

  const postSchema = zod.object({
    id: zod.string().min(1),
    from: zod.string().min(1),
    to: zod.array(zod.string()),
    body: zod.string(),
    kind: zod.enum(['brief', 'post', 'status', 'approval', 'system']),
    ts: zod.number(),
  }).strict();

  const approvalSchema = zod.object({
    id: zod.string().min(1),
    worker: zod.string().min(1),
    toolName: zod.string().min(1),
    reason: zod.string().nullable(),
    status: zod.enum(['pending', 'allowed-once', 'rejected', 'cancelled', 'unavailable']),
    ts: zod.number(),
  }).strict();

  const swarmStateSchema = zod.object({
    enabled: zod.boolean(),
    title: zod.string(),
    defaultWorktree: zod.boolean(),
    maxWorkers: zod.number().int().min(1).max(16),
    approvalPolicy: zod.enum(['delegate-root', 'auto-read', 'strict']),
    members: zod.record(zod.string(), memberSchema),
    posts: zod.array(postSchema),
    totalPosts: zod.number().int().min(0),
    approvals: zod.array(approvalSchema),
  }).strict();

  return {
    key: SWARM_PROJECTION_KEY,
    stateVersion: SWARM_STATE_VERSION,
    stateSchema: swarmStateSchema.extend(presetStateShape(zod)),
    init: (header) => disableSwarm({
      ...initialPresetState(header),
      title: '',
      defaultWorktree: false,
      maxWorkers: 8,
      approvalPolicy: 'delegate-root',
    }),
    apply: (state, event) => {
      if (event.type === 'agent-preset/selected') return selectPreset(state, event, disableSwarm);
      if (!state.presetActive) return state;
      switch (event.type) {
        case SWARM_EVENTS.config: {
          const data = event.data ?? {};
          return {
            ...state,
            enabled: data.enabled !== undefined ? Boolean(data.enabled) : state.enabled,
            title: data.title !== undefined ? String(data.title) : state.title,
            defaultWorktree: data.defaultWorktree !== undefined ? Boolean(data.defaultWorktree) : state.defaultWorktree,
            maxWorkers: Number.isInteger(data.maxWorkers) && data.maxWorkers >= 1 && data.maxWorkers <= 16
              ? data.maxWorkers
              : state.maxWorkers,
            approvalPolicy: ['delegate-root', 'auto-read', 'strict'].includes(data.approvalPolicy)
              ? data.approvalPolicy
              : state.approvalPolicy,
          };
        }

        case SWARM_EVENTS.member: {
          const data = event.data ?? {};
          const memberName = typeof data.name === 'string' ? data.name.trim() : '';
          if (!memberName) return state;
          const prev = state.members[memberName];
          const nextMember = {
            name: memberName,
            sessionId: data.sessionId !== undefined ? (data.sessionId ?? null) : (prev?.sessionId ?? null),
            parent: typeof data.parent === 'string' && data.parent ? data.parent : (prev?.parent ?? 'coordinator'),
            role: ['worker', 'verifier', 'monitor'].includes(data.role)
              ? data.role
              : (prev?.role ?? 'worker'),
            model: data.model !== undefined ? normalizeNullableRoute(data.model) : (prev?.model ?? null),
            workspace: ['inherit', 'worktree', 'share', 'branch'].includes(data.workspace)
              ? data.workspace
              : (prev?.workspace ?? 'inherit'),
            worktreePath: data.worktreePath !== undefined ? (data.worktreePath ?? null) : (prev?.worktreePath ?? null),
            worktreeBranch: data.worktreeBranch !== undefined ? (data.worktreeBranch ?? null) : (prev?.worktreeBranch ?? null),
            state: ['working', 'waiting', 'paused', 'stopped', 'killed'].includes(data.state)
              ? data.state
              : (prev?.state ?? 'waiting'),
            brief: data.brief !== undefined ? String(data.brief) : (prev?.brief ?? ''),
            updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : (typeof event.time === 'number' ? event.time : (prev?.updatedAt ?? 0)),
          };
          return {
            ...state,
            members: {
              ...state.members,
              [memberName]: nextMember,
            },
          };
        }

        case SWARM_EVENTS.post: {
          const data = event.data ?? {};
          const post = {
            id: typeof data.id === 'string' && data.id ? data.id : `post-${event.seq ?? state.totalPosts + 1}`,
            from: typeof data.from === 'string' && data.from ? data.from : 'coordinator',
            to: Array.isArray(data.to) ? data.to.map(String) : [],
            body: typeof data.body === 'string' ? data.body : '',
            kind: ['brief', 'post', 'status', 'approval', 'system'].includes(data.kind) ? data.kind : 'post',
            ts: typeof data.ts === 'number' ? data.ts : (typeof event.time === 'number' ? event.time : 0),
          };
          const combined = [...state.posts, post];
          return {
            ...state,
            posts: combined.length > SWARM_MAX_POSTS ? combined.slice(-SWARM_MAX_POSTS) : combined,
            totalPosts: state.totalPosts + 1,
          };
        }

        case SWARM_EVENTS.approval: {
          const data = event.data ?? {};
          const id = typeof data.id === 'string' && data.id ? data.id : `appr-${event.seq ?? state.approvals.length + 1}`;
          const status = ['pending', 'allowed-once', 'rejected', 'cancelled', 'unavailable'].includes(data.status)
            ? data.status
            : 'pending';
          const ts = typeof data.ts === 'number' ? data.ts : (typeof event.time === 'number' ? event.time : 0);
          const idx = state.approvals.findIndex((item) => item.id === id);
          let nextApprovals;
          if (idx >= 0) {
            nextApprovals = state.approvals.slice();
            nextApprovals[idx] = {
              ...state.approvals[idx],
              status,
              reason: data.reason !== undefined ? (data.reason ?? null) : state.approvals[idx].reason,
              ts,
            };
          } else {
            const created = {
              id,
              worker: typeof data.worker === 'string' && data.worker ? data.worker : 'worker',
              toolName: typeof data.toolName === 'string' && data.toolName ? data.toolName : 'unknown',
              reason: data.reason !== undefined ? (data.reason ?? null) : null,
              status,
              ts,
            };
            const combined = [...state.approvals, created];
            nextApprovals = combined.length > SWARM_MAX_APPROVALS ? combined.slice(-SWARM_MAX_APPROVALS) : combined;
          }
          return {
            ...state,
            approvals: nextApprovals,
          };
        }

        default:
          return state;
      }
    },
    wire: {
      viewSchema: swarmStateSchema,
      view: ({ presetActive, presetEpoch, ...view }) => view,
      summary: false,
    },
  };
}

const SLASH_COMMANDS_SYMBOL = Symbol.for('dsh-antigravity-preset:slash-commands');

function getSlashCommandRegistry() {
  if (!globalThis[SLASH_COMMANDS_SYMBOL]) {
    globalThis[SLASH_COMMANDS_SYMBOL] = new Set();
  }
  return globalThis[SLASH_COMMANDS_SYMBOL];
}

function getAgentScopeChain(agent, scopeChainOfFn) {
  if (!agent) return [];
  if (typeof scopeChainOfFn === 'function') {
    try {
      const chain = scopeChainOfFn(agent);
      if (Array.isArray(chain) && chain.length > 0) return chain;
    } catch {
      // fall through
    }
  }
  return [agent];
}

/** Bind pending work to the original live agent, preset scope and selection generation. */
export function createPresetLifecycle(ctx, scope, readState, disposed) {
  const scopeKey = scope?.scopeOf?.(ctx);
  const unavailable = 'Antigravity operation is no longer available in this session.';

  /** Capture before the first await; switching away and back can reuse the same scope. */
  function capture(agent, signal, requireEnabled = true) {
    const session = agent.session;
    const { presetEpoch } = readState(session);
    /** Check liveness before consulting a potentially disposed projection handle. */
    function isCurrent() {
      if (disposed() || signal?.aborted || agent.session !== session || ctx.agents.get(agent.id) !== agent) return false;
      // DSH rebinds the live scope before committing agent-preset/selected.
      if (scopeKey !== undefined && !getAgentScopeChain(agent, scope.scopeChainOf).includes(scopeKey)) return false;
      const state = readState(session);
      return state.presetActive && state.presetEpoch === presetEpoch && (!requireEnabled || state.enabled);
    }
    /** Tools stop immediately; command handlers translate expiry to a normal error. */
    function assertCurrent() {
      if (!isCurrent()) throw new Error(unavailable);
    }
    return { isCurrent, assertCurrent };
  }

  /** Slash commands can enable a disabled feature; stale calls return a business error. */
  function command(handler) {
    return async (request) => {
      const guard = capture(request.agent, request.signal, false);
      try {
        guard.assertCurrent();
        const result = await handler(request, guard);
        guard.assertCurrent();
        return result;
      } catch (error) {
        if (guard.isCurrent()) throw error;
        return { kind: 'error', text: unavailable };
      }
    };
  }

  return { scopeKey, capture, command };
}

function resolveMatchingAntigravityCommands(agent, scopeChainOfFn) {
  const registry = getSlashCommandRegistry();
  const chain = getAgentScopeChain(agent, scopeChainOfFn);
  const byName = new Map();
  for (const entry of registry) {
    if (entry.scopeKey !== undefined) {
      if (!agent || !chain.includes(entry.scopeKey)) continue;
      byName.set(entry.name, entry);
    } else if (!byName.has(entry.name)) {
      byName.set(entry.name, entry);
    }
  }
  return [...byName.values()];
}

/**
 * Register a slash command in the cross-realm Antigravity bus so host HTTP
 * routes can list and execute it without populating DSH's built-in `指令` menu.
 * @param scopeCtx - Plugin context owning this command registration.
 * @param def - Command metadata and handler.
 * @param scopeKey - Optional Cordis scope tag returned by `scopeOf(scopeCtx)`.
 * @returns Disposer that unregisters the command.
 */
export function registerAntigravityCommand(scopeCtx, def, scopeKey) {
  const registry = getSlashCommandRegistry();
  const entry = {
    scopeCtx,
    scopeKey,
    name: String(def.name),
    description: typeof def.description === 'string' ? def.description : '',
    hint: typeof def.hint === 'string' ? def.hint : '',
    handler: def.handler,
  };
  registry.add(entry);
  return () => {
    registry.delete(entry);
  };
}

/**
 * List Antigravity slash commands visible to `agent`.
 * @param agent - Target root agent instance.
 * @param scopeChainOfFn - Optional `scopeChainOf` helper from `@deepseek-ai/dsh-scope`.
 * @returns Sorted descriptors with `name`, `description`, and `hint`.
 */
export function listAntigravityCommands(agent, scopeChainOfFn) {
  return resolveMatchingAntigravityCommands(agent, scopeChainOfFn)
    .map((entry) => ({
      name: entry.name,
      description: entry.description,
      hint: entry.hint,
    }))
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
}

/**
 * Parse and invoke an Antigravity slash command line against `agent`.
 * @param agent - Target session agent.
 * @param line - Full slash line starting with `/`.
 * @param signal - Optional abort signal.
 * @param scopeChainOfFn - Optional `scopeChainOf` helper from `@deepseek-ai/dsh-scope`.
 * @returns `{ name, result }`, or `undefined` when unavailable or invalid syntax.
 */
export async function executeAntigravityCommand(agent, line, signal, scopeChainOfFn) {
  if (typeof line !== 'string') return undefined;
  const trimmed = line.trim();
  const match = /^\/([a-z0-9_-]+)(?:\s+([\s\S]*))?$/i.exec(trimmed);
  if (!match) return undefined;
  const cmdName = match[1].toLowerCase();
  const rawInput = typeof match[2] === 'string' ? ` ${match[2]}` : '';
  const entry = resolveMatchingAntigravityCommands(agent, scopeChainOfFn).find((item) => item.name === cmdName);
  if (!entry || typeof entry.handler !== 'function') return undefined;
  const result = await entry.handler({ agent, rawInput, signal });
  return { name: cmdName, result };
}
