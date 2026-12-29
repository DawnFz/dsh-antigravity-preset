/** Schema-driven compatibility for model arguments. Never rewrite the session log. */
import { isDeepStrictEqual } from 'node:util';

// Guards can run in contexts where the preset's tool registry is not mounted.
// Share the actual parameter declaration, not a mutable registry or a second list.
export const COMMAND_PARAMETERS = {
  Command: { type: 'string', required: true, description: 'The exact command line string to execute.' },
  Summary: { type: 'string', description: "Optional brief 2-5 word summary of the command (e.g. 'Git status check'). Defaults to the first line of Command." },
  WaitMs: { type: 'integer', description: 'Milliseconds to wait before continuing in the background (500 to 10000, default 10000).' },
  IsDaemon: { type: 'boolean', description: 'True for support processes meant to run indefinitely, such as dev servers or watchers.' },
  NotificationTimeoutSeconds: { type: 'integer', description: 'Notify if still running this many seconds after the initial wait. Omit for daemons.' },
};

const optional = { omitBlank: true };
const scalar = { ...optional, coerce: true };
const TOOL_POLICIES = {
  read_file: {
    StartLine: scalar, LineCount: { ...scalar, aliases: ['Count', 'Limit'] }, ByteOffset: scalar,
  },
  write_file: { Overwrite: optional, Append: optional, ArtifactMetadata: optional },
  edit_file: {
    Target: { omitNull: true }, Replacement: { omitNull: true },
    Edits: optional, AllowMultiple: optional, ArtifactMetadata: optional,
  },
  run_command: {
    Command: { aliases: ['CommandLine'] },
    Summary: { ...optional, aliases: ['ToolSummary', 'Description'] },
    WaitMs: { ...scalar, aliases: ['WaitMsBeforeAsync'] },
    IsDaemon: optional, NotificationTimeoutSeconds: scalar,
  },
  orchestrator_handoff_to_executor: { replan_triggers: optional, fast_track: optional },
  search_transcript: {
    IsRegex: { ...scalar, aliases: ['Regex'] }, CaseSensitive: scalar,
    EventTypes: { ...optional, omitEmptyArray: true }, SeqFrom: scalar, SeqTo: scalar,
    Limit: { ...scalar, aliases: ['MaxResults'] },
  },
  read_transcript: {
    Seq: { aliases: ['Sequence', 'EventSeq'], coerce: true }, Before: scalar, After: scalar, ByteOffset: scalar,
  },
};

/** Apply a field-specific minimum after schema validation without hiding zero. */
export function readInteger(value, label, fallback, min) {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < min) throw new Error(`${label} must be an integer greater than or equal to ${min}`);
  return value;
}

/** Generate only recognized word boundaries; e.g. is__regex is still unknown. */
function spellings(name) {
  const snake = name.replace(/([a-z0-9])([A-Z])/gu, '$1_$2').toLowerCase();
  return [snake, snake.replaceAll('_', '')];
}

/** Convert whole, unambiguous scalar strings only. DSH rejects all other types. */
function coerceScalar(value, type) {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (type === 'integer' && /^[+-]?\d+$/u.test(text)) {
    const number = Number(text);
    if (Number.isSafeInteger(number)) return number;
  }
  if (type === 'boolean' && /^(?:true|false)$/iu.test(text)) return text.toLowerCase() === 'true';
  return value;
}

/** Compile nested normalization from the declared schema, leaving opaque values alone. */
function fieldNormalizer(schema, policy) {
  if (schema.type === 'object') return objectNormalizer(schema, policy.fields);
  if (schema.type === 'array' && schema.items) {
    const normalize = fieldNormalizer(schema.items, policy);
    return (value, label) => Array.isArray(value)
      ? value.map((item, index) => normalize(item, `${label}[${index}]`)) : value;
  }
  return (value) => policy.coerce && !schema.enum ? coerceScalar(value, schema.type) : value;
}

/** Bind aliases to declared fields once; reject typos and ambiguity at registration. */
function fieldLookup(schema, policies) {
  const fields = new Map();
  for (const name of Object.keys(policies)) {
    if (!Object.hasOwn(schema.properties, name)) throw new Error(`Unknown argument policy: ${name}`);
  }
  for (const [name, node] of Object.entries(schema.properties)) {
    const policy = Object.hasOwn(policies, name) ? policies[name] : {};
    const required = schema.required?.includes(name) || node.required === true;
    const field = { name, policy, required, normalize: fieldNormalizer(node, policy) };
    for (const key of [name, ...(policy.aliases ?? [])].flatMap(spellings)) {
      const other = fields.get(key);
      if (other && other !== field) throw new Error(`Argument alias collision: ${key} names both ${other.name} and ${name}`);
      fields.set(key, field);
    }
  }
  return fields;
}

/** Omission is opt-in: empty file contents and deletion replacements are data. */
function isPlaceholder(value, { required, policy }) {
  if (required) return false;
  if (value === null) return policy.omitNull || policy.omitBlank;
  return (policy.omitBlank && typeof value === 'string' && !value.trim())
    || (policy.omitEmptyArray && Array.isArray(value) && !value.length);
}

/** Merge equivalent values only after recursively normalizing both aliases. */
function objectNormalizer(schema, policies = {}) {
  const fields = fieldLookup(schema, policies);
  return (value, label) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const assigned = new Map();
    for (const [key, raw] of Object.entries(value)) {
      const field = fields.get(key.toLowerCase());
      if (field && isPlaceholder(raw, field)) continue;
      const name = field?.name ?? key;
      const normalized = field ? field.normalize(raw, `${label} ${name}`) : raw;
      const previous = assigned.get(name);
      if (previous && !isDeepStrictEqual(previous.value, normalized)) {
        throw new Error(`Conflicting ${label} arguments: "${previous.key}" and "${key}" both specify ${name} with different values`);
      }
      assigned.set(name, { key, value: normalized });
    }
    // Preserve even unknown keys like __proto__ as own data for native validation.
    return Object.fromEntries(Array.from(assigned, ([key, entry]) => [key, entry.value]));
  };
}

/** Build one immutable rule set per tool definition, not per invocation or session. */
export function compileArgumentNormalizer(name, schema, policies = TOOL_POLICIES[name]) {
  const normalize = objectNormalizer(schema, policies);
  return (args) => normalize(args, name);
}

const normalizeCommand = compileArgumentNormalizer('run_command', { properties: COMMAND_PARAMETERS });

/** Normalize before DSH's hard execution checks and soft replay/concurrency checks. */
export function withNormalizedArguments(tool) {
  const normalize = compileArgumentNormalizer(tool.name, tool.parameters);
  const execute = tool.execute;
  tool.execute = async (args, exec) => execute(normalize(args), exec);
  for (const [key, fallback] of [['presentCall', undefined], ['isConcurrencySafe', false]]) {
    const original = tool[key];
    if (!original) continue;
    tool[key] = (args) => {
      try {
        return original(normalize(args));
      } catch {
        // Conflicting historical calls must neither break replay nor enable parallelism.
        return fallback;
      }
    };
  }
  return tool;
}

/** Inspect the same command as execution; host shells keep their native spellings. */
export function commandArgumentForGuard(toolName, args) {
  if (toolName !== 'run_command') return args?.Command ?? args?.command ?? args?.CommandLine ?? args?.commandLine ?? args?.script ?? '';
  try {
    const command = normalizeCommand(args)?.Command;
    return typeof command === 'string' ? command : '';
  } catch {
    return ''; // The execution wrapper rejects conflicting arguments before running a shell.
  }
}
