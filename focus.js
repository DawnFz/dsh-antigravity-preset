/**
 * Model-facing `update_focus` tool, ported from Antigravity.
 *
 * Antigravity ships this alongside its step list: the checklist says what the
 * work is, and this says which phase of it is running right now, so the user can
 * read one short line instead of the per-tool activity.
 *
 * State is per-agent-session: each call appends an ignorable V4 plugin event
 * (`plugin:dsh-antigravity-preset/focus/update`), replay is last-write-wins,
 * and the `focus` projection exposes the current value to UIs.
 * A non-agent caller has no owning session and is rejected.
 *
 * Host packages (`@deepseek-ai/dsh-tools`, `zod`, `@deepseek-ai/dsh-session`)
 * are resolved at apply() time via `./adapters.js` rather than imported statically:
 * the plugin lives in the profile while the harness packages live inside the
 * app archive, so a static specifier does not resolve from here.
 * @module dsh-antigravity-preset/focus
 */

import { resolveHostModule } from './adapters.js';

/** Cordis plugin name. */
export const name = 'tool-focus';

/** Services required before the tool can register. */
export const inject = ['tools', 'sessionProjections'];

const TOOLS_SPECIFIER = '@deepseek-ai/dsh-tools';
const ZOD_SPECIFIER = 'zod';
const SESSION_SPECIFIER = '@deepseek-ai/dsh-session';
const FOCUS_EVENT_TYPE = 'plugin:dsh-antigravity-preset/focus/update';

/**
 * Antigravity's tool description. Unchanged except that the opening sentence
 * names what the summary is for, because DSH has no collapsed-tool-call strip
 * for that sentence to refer to.
 */
const DESCRIPTION = `Shows the user a live one-line summary of the phase you are working on, so they can follow a multi-step task without reading every tool call.

Guidelines:
- Call this tool on multi-step tasks (3+ tool calls) to communicate your high-level goal instead of low-level per-tool activity. Skip it for simple replies or 1-2 tool lookups.
- Always call it in parallel alongside the first tool call of a new phase so it adds no extra turn latency.
- Call it again whenever you transition to a distinct new phase (e.g. from investigating code to editing files or running tests) so the displayed focus never goes stale.`;

/**
 * Register `update_focus` and its `focus` session projection.
 * @param ctx - registrant context carrying the tool and session-projection registries.
 */
export async function apply(ctx) {
  const [{ defineTool }, { z: zod }, sessionMod] = await Promise.all([
    resolveHostModule(ctx, TOOLS_SPECIFIER),
    resolveHostModule(ctx, ZOD_SPECIFIER),
    resolveHostModule(ctx, SESSION_SPECIFIER).catch(() => ({})),
  ]);
  if (typeof defineTool !== 'function') {
    throw new TypeError(`tool-focus: ${TOOLS_SPECIFIER} did not expose defineTool`);
  }
  const SessionClass = sessionMod?.Session;
  const appendPluginRecord = sessionMod?.appendPluginRecord;

  /** Wire payload schema of the `focus` projection (current phase, or pre-first-write null). */
  const focusProjectionSchema = zod.union([zod.string(), zod.null()]);

  await ctx.sessionProjections.register({
    key: 'focus',
    stateSchema: focusProjectionSchema,
    init: () => null,
    // Latest focus wins; a new turn clears it so a stale phase never survives
    // into unrelated work. Supports both V4 plugin records and legacy `focus/update`.
    apply: (state, event) => {
      if (event.type === FOCUS_EVENT_TYPE || event.type === 'focus/update') {
        return typeof event.data?.focus === 'string' ? event.data.focus : state;
      }
      if (event.type === 'turn/start') return null;
      return state;
    },
    wire: { viewSchema: focusProjectionSchema, view: (state) => state, summary: false },
    stateVersion: 1,
  });

  ctx.tools.register(defineTool({
    name: 'update_focus',
    description: DESCRIPTION,
    parameters: {
      focus: {
        type: 'string',
        required: true,
        description: 'One short line naming the current phase of the work, in plain words the user would use.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          focus: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `Focus: ${value.focus}` }],
    },
    execute(args, exec) {
      const focus = typeof args.focus === 'string' ? args.focus.trim() : '';
      if (focus.length === 0) {
        throw new Error('update_focus requires a non-empty `focus`');
      }
      if (!exec.agent) {
        throw new Error('update_focus requires an owning agent session');
      }
      if (SessionClass && typeof appendPluginRecord === 'function' && exec.agent.session instanceof SessionClass) {
        appendPluginRecord(exec.agent.session, FOCUS_EVENT_TYPE, { focus });
      } else {
        exec.agent.session.append(FOCUS_EVENT_TYPE, { focus });
      }
      return Promise.resolve({ focus });
    },
    presentCall: (args) => ({ card: 'generic', title: 'Update focus', kind: 'other', rawInput: args.focus }),
  }));
}
