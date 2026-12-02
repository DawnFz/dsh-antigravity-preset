---
name: workflow-orchestration
description: Use when a task fans out across many independent pieces of work — an audit over many files, a migration across modules, multi-angle research, or adversarial verification of findings — and you are about to delegate them one at a time. Also use when the user asks for a workflow or for many agents working in parallel. Not for one or two delegations; use a subagent for those.
---

# Orchestrating work with the `workflow` tool

A workflow is a JavaScript script that the `workflow` tool runs. The script decides which agents start, in what order, and what happens to their results. Use it instead of many turn-by-turn subagent calls when the orchestration itself is code: a loop over a list, fan-out then aggregate, or a staged pipeline.

You do not drive the agents yourself. You write the script once and the tool runs it; the agents do the work.

## When to reach for it

Use a workflow when the same operation repeats across a set of items you can name up front:

- Audit, review, or migrate every file in a directory or every caller of a function.
- Research one question from several independent angles and then compare the answers.
- Verify a set of claims, each by a separate agent that does not see the others.
- Run a pipeline where each item goes through investigate → decide → fix → verify independently.

Do not use it for a single delegated task (use `subagent`), for work that needs your own back-and-forth with the user, or for two or three items you can handle inline. Fanning out two agents has more overhead than doing it yourself.

## Writing the script

The script body has exactly these hooks. Everything else — filesystem, network, timers, `import`, `require` — is unavailable; the agents do the work.

| Hook | Behavior |
| --- | --- |
| `await agent(prompt, opts?)` | Runs one subagent to completion. Without `opts.schema` it resolves to the child's final text. With `opts.schema` it resolves to the validated object. Resolves `null` when the child fails. |
| `await parallel(thunks)` | Runs zero-argument functions concurrently and awaits all of them. A throwing thunk resolves to `null`. This is a barrier: every branch must finish before you see any result. |
| `await pipeline(items, ...stages)` | Runs each item through the stages independently, with no barrier between stages. This is usually what you want for multi-stage work. |
| `phase(title)` | Starts a named progress phase; later agents and logs group under it. |
| `log(message)` | Narrates progress into the run output. |
| `args` | The tool call's `args` object, verbatim. |

`opts` for `agent`:

- `schema` — an object-rooted JSON Schema using only `type`, `properties`, `required`, `additionalProperties`, `items`, `enum`, `const`, `oneOf`. A child that cannot satisfy it fails.
- `label` — short display label for the agent.
- `phase` — the phase to group it under.
- `provider` / `model` — override the model for this agent. Use a cheaper model for mechanical, high-fan-out work and keep the strong model for synthesis.

Each stage of `pipeline` receives `(prev, item, index)`. A stage that throws drops that item to `null` and skips its remaining stages, so one bad item does not lose the others.

A misused hook — bad argument, unknown option, unsupported schema — ends the whole script rather than producing `null`. Write the script as if only correct calls exist.

## Shape of a good workflow

1. **Discover first.** If you do not know the item list yet, use one `agent` call to produce it, then fan out over the result.
2. **Make each item self-contained.** Agents cannot see the script, your conversation, or each other. Put every fact an agent needs into its prompt, and ask for a small, well-defined output.
3. **Ask for structured results.** A `schema` turns a child's prose into a value you can filter and aggregate, and it fails loudly instead of silently returning nothing useful.
4. **Aggregate explicitly.** After the fan-out, either synthesize in the script (filter, dedupe, count) or hand the collected results to one final agent. Do not assume the user will read every raw agent result.
5. **Filter the nulls.** `agent` resolves `null` on failure. Run `.filter(Boolean)` before using a result set, and report how many items failed instead of presenting a partial result as complete.

## Example

Review every changed file in a migration, one independent agent per file, then synthesize:

```js
phase('Discover')
const files = await agent(
  'List the TypeScript files under src/ that import the legacy `db` module. Return paths only.',
  { schema: { type: 'array', items: { type: 'string' } }, label: 'find call sites' },
)
if (!files) throw new Error('discovery failed')

phase('Review')
const findings = await pipeline(files, (prev, file) => agent(
  `Read ${file}. It must not call db.query directly; report every call site with its line number and what it should call instead.`,
  {
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string' },
        callSites: { type: 'array', items: { type: 'string' } },
      },
      required: ['file', 'callSites'],
      additionalProperties: false,
    },
    label: `review ${file}`,
  },
))

const ok = findings.filter(Boolean)
const failures = findings.length - ok.length

phase('Synthesize')
const summary = await agent(
  `Summarize the migration status. ${failures} of ${findings.length} files failed to review. Findings: ${JSON.stringify(ok)}`,
  { schema: { type: 'string' }, label: 'summarize' },
)

log(summary)
```

## Reporting the result

When the run ends, tell the user what the workflow actually returned: how many items ran, how many failed, and what the synthesis concluded. Do not re-narrate the script. If items failed, name them and say whether the failure was a bug in the item's prompt or a real problem in the code.
