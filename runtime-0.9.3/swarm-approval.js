/**
 * Worker approval governance bridge for native Swarm (`dsh-antigravity-preset/swarm`).
 *
 * Audits worker approval requests into the Swarm projection, optionally
 * auto-approves read-only tools under `auto-read`, and delegates unanswered
 * worker requests to the active root coordinator turn or posts a board alert.
 * @module dsh-antigravity-preset/swarm-approval
 */

import { randomUUID } from 'node:crypto';
import { SWARM_EVENTS } from './projections.js';

export const READ_ONLY_TOOLS = new Set([
  'read_file',
  'glob',
  'grep',
  'find_by_name',
  'grep_search',
  'list_dir',
  'list_agents',
  'swarm',
  'swarm_post',
  'update_steps',
  'search_transcript',
  'read_transcript',
]);

/**
 * Subscribe to Cordis `approval/request` waterfall to govern and audit Swarm worker tool approvals.
 * @param ctx - Cordis plugin context.
 * @param deps - `{ resolveRoot, readState, workerNameOf, recordEvent, capture }`.
 * @returns disposer function returned by `ctx.on`.
 */
export function registerSwarmApprovalBridge(ctx, { resolveRoot, readState, workerNameOf, recordEvent, capture }) {
  return ctx.on('approval/request', async (req, next) => {
    if (!req?.agent) return next();
    const root = resolveRoot(req.agent);
    if (!root || root.id === req.agent.id) return next();

    const state = readState(root.session);
    if (!state?.enabled) return next();
    const guard = capture(root, req.signal);
    if (!guard.isCurrent()) return next();

    const worker = workerNameOf(req.agent, state) ?? req.agent.id;
    const policy = state.approvalPolicy ?? 'delegate-root';
    const approvalId = `appr-${randomUUID().slice(0, 8)}`;
    const reason = req.reason ?? null;

    if (policy === 'auto-read' && READ_ONLY_TOOLS.has(req.toolName)) {
      recordEvent(root.session, SWARM_EVENTS.approval, {
        id: approvalId,
        worker,
        toolName: req.toolName,
        reason,
        status: 'allowed-once',
        ts: Date.now(),
      });
      return 'allowed-once';
    }

    recordEvent(root.session, SWARM_EVENTS.approval, {
      id: approvalId,
      worker,
      toolName: req.toolName,
      reason,
      status: 'pending',
      ts: Date.now(),
    });

    let outcome = await next();
    if (!guard.isCurrent()) return outcome;
    if (outcome === 'unavailable' && (policy === 'delegate-root' || policy === 'auto-read')) {
      const boundary = ctx.agents?.turnBoundaryOf?.(root.session);
      const rootTurnOpen = boundary?.openTurnStartSeq !== null && boundary?.openTurnStartSeq !== undefined;
      const approvalSvc = typeof ctx.get === 'function' ? ctx.get('approval') : ctx.approval;

      if (rootTurnOpen && approvalSvc && typeof approvalSvc.request === 'function') {
        outcome = await approvalSvc.request({
          agent: root,
          toolName: `${worker}:${req.toolName}`,
          callId: req.callId,
          reason: `[Swarm worker "${worker}"] ${req.reason || 'Requested tool approval'}`,
          signal: req.signal,
        }).catch(() => 'unavailable');
        if (!guard.isCurrent()) return 'cancelled';
      } else {
        recordEvent(root.session, SWARM_EVENTS.post, {
          id: `post-${randomUUID().slice(0, 8)}`,
          from: worker,
          to: ['coordinator'],
          body: `@coordinator Approval requested for tool "${req.toolName}"${reason ? `: ${reason}` : ''} — could not reach an active root prompt (${outcome}).`,
          kind: 'approval',
          ts: Date.now(),
        });
      }
    }

    recordEvent(root.session, SWARM_EVENTS.approval, {
      id: approvalId,
      worker,
      toolName: req.toolName,
      reason,
      status: outcome,
      ts: Date.now(),
    });

    return outcome;
  });
}
