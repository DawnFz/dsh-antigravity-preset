/**
 * Model-facing parameter names and pre-validation compatibility normalization
 * for the six Antigravity tools.
 *
 * The advertised schema uses PascalCase names. Older plugin releases, common
 * host tools, and the model's own recall of Antigravity may spell a field with
 * a lowercase initial or use a historical/synonymous name. Normalize only a
 * closed, documented allowlist before `defineTool` validates the call; unknown
 * fields still fail `additionalProperties: false`. Normalization never mutates
 * the caller's snapshot and never touches enum values or free-form text.
 *
 * @module dsh-antigravity-preset/tool-params
 */

import { isDeepStrictEqual } from 'node:util';

const ARTIFACT_FIELDS = ['Summary', 'UserFacing', 'RequestFeedback'];
const EDIT_FIELDS = ['Target', 'Replacement'];
const STEP_FIELDS = ['Title', 'Status'];

/**
 * Canonical top-level fields plus semantic aliases per tool. Keys in `aliases`
 * are lowercase spellings; canonical names are matched case-insensitively too.
 * `nested.fields` normalizes one object value; `nested.items` normalizes every
 * plain object in an array value.
 */
const TOOL_SPECS = {
  read_file: {
    fields: ['Path', 'StartLine', 'LineCount', 'ByteOffset'],
    aliases: { count: 'LineCount', limit: 'LineCount' },
  },
  write_file: {
    fields: ['Path', 'Content', 'Overwrite', 'Append', 'ArtifactMetadata'],
    aliases: {},
    nested: { ArtifactMetadata: { fields: ARTIFACT_FIELDS } },
  },
  edit_file: {
    fields: ['Path', 'Target', 'Replacement', 'Edits', 'AllowMultiple', 'ArtifactMetadata'],
    aliases: {},
    nested: {
      ArtifactMetadata: { fields: ARTIFACT_FIELDS },
      Edits: { items: EDIT_FIELDS },
    },
  },
  run_command: {
    fields: ['Command', 'Summary', 'WaitMs', 'IsDaemon', 'NotificationTimeoutSeconds'],
    aliases: {
      commandline: 'Command',
      toolsummary: 'Summary',
      description: 'Summary',
      waitmsbeforeasync: 'WaitMs',
    },
  },
  update_steps: {
    fields: ['Steps'],
    aliases: {},
    nested: { Steps: { items: STEP_FIELDS } },
  },
  search_transcript: {
    fields: ['query', 'is_regex', 'case_sensitive', 'event_types', 'seq_from', 'seq_to', 'limit'],
    aliases: {
      isregex: 'is_regex',
      regex: 'is_regex',
      casesensitive: 'case_sensitive',
      eventtypes: 'event_types',
      seqfrom: 'seq_from',
      seqto: 'seq_to',
    },
  },
};

function defineValue(target, key, value) {
  Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Normalize one object's declared fields and keep unknown keys untouched so the
 * schema validator can report them against the original spelling.
 */
function normalizeObject(value, spec, label) {
  if (!isPlainObject(value)) return value;
  const lookup = new Map();
  for (const field of spec.fields) lookup.set(field.toLowerCase(), field);
  for (const [alias, field] of Object.entries(spec.aliases ?? {})) lookup.set(alias, field);

  const out = {};
  const assigned = new Map();
  for (const [key, raw] of Object.entries(value)) {
    const canonical = lookup.get(key.toLowerCase());
    if (canonical === undefined) {
      defineValue(out, key, raw);
      continue;
    }
    let normalized = raw;
    const nested = spec.nested?.[canonical];
    if (nested?.fields) normalized = normalizeObject(raw, nested, `${label} ${canonical}`);
    if (nested?.items && Array.isArray(raw)) {
      normalized = raw.map((item, index) => (
        isPlainObject(item) ? normalizeObject(item, { fields: nested.items }, `${label} ${canonical}[${index}]`) : item
      ));
    }
    if (assigned.has(canonical)) {
      const previous = assigned.get(canonical);
      if (Object.is(previous.value, normalized) || isDeepStrictEqual(previous.value, normalized)) continue;
      throw new Error(`Conflicting ${label} arguments: "${previous.key}" and "${key}" both specify ${canonical} with different values`);
    }
    assigned.set(canonical, { key, value: normalized });
    defineValue(out, canonical, normalized);
  }
  return out;
}

/**
 * Return a normalized copy of model arguments for a built-in Antigravity tool.
 * Unknown tools and non-object values pass through unchanged.
 *
 * @param toolName - registered tool name.
 * @param args - raw model arguments, possibly using a supported spelling.
 * @returns normalized arguments ready for schema validation; throws on conflicting aliases.
 */
export function normalizeToolArguments(toolName, args) {
  const spec = TOOL_SPECS[toolName];
  if (!spec) return args;
  return normalizeObject(args, spec, toolName);
}

/**
 * Let every consumer of the compiled definition see normalized arguments:
 * execution and validation, concurrency classification, and host presentation.
 * The logged model arguments remain untouched (DSH deliberately does not allow
 * pre-execute rewrites); UI readers handle legacy spellings alongside this.
 *
 * @param tool - compiled definition returned by `defineTool`.
 * @returns the same definition for registration chaining.
 */
export function withNormalizedArguments(tool) {
  if (typeof tool.execute === 'function') {
    const execute = tool.execute;
    tool.execute = async (args, exec) => execute(normalizeToolArguments(tool.name, args), exec);
  }
  if (typeof tool.isConcurrencySafe === 'function') {
    const isConcurrencySafe = tool.isConcurrencySafe;
    tool.isConcurrencySafe = (args) => isConcurrencySafe(normalizeToolArguments(tool.name, args));
  }
  if (typeof tool.presentCall === 'function') {
    const presentCall = tool.presentCall;
    tool.presentCall = (args) => {
      try {
        return presentCall(normalizeToolArguments(tool.name, args));
      } catch {
        // Presentation is soft validation on replay; conflicting historical
        // arguments fall back to the generic card instead of throwing.
        return undefined;
      }
    };
  }
  return tool;
}

/**
 * Read the shell command from a pre-execute hook's raw arguments using the
 * same alias table as execution. `run_command` is normalized to `Command`;
 * host tools (`pwsh`, `bash`) keep their own spelling and legacy `script` is
 * accepted for compatibility. A conflicting call returns '' here and is
 * rejected by the execution wrapper before any shell runs.
 *
 * @param toolName - tool named by the pending call.
 * @param args - raw `exec.arguments` from `tools/pre-execute`.
 * @returns command text for read-only policy analysis, or '' when unavailable.
 */
export function commandArgumentForGuard(toolName, args) {
  let normalized = args;
  try {
    normalized = normalizeToolArguments(toolName, args);
  } catch {
    return '';
  }
  return normalized?.Command ?? normalized?.command ?? normalized?.CommandLine ?? normalized?.commandLine ?? normalized?.script ?? '';
}
