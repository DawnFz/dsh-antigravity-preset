window.__ModuleLoader__.load({
  id: 'dsh-antigravity-preset',
  factory(require) {
    const { createElement: h, useState, useEffect, useRef } = require('react');
    const kind = 'antigravity-steps';
    const slot = 'conversation.chat.node';
    const toolSlot = 'tool.call.toolview';
    const toolLocale = 'antigravity-tool-rows';
    const toolEn = {
      read_file: 'Read file', write_file: 'Write file', edit_file: 'Edit file',
      run_command: 'Run command', update_steps: 'Update steps',
      update_focus: 'Update focus',
      orchestrator_handoff_to_executor: 'Handoff to executor',
      orchestrator_request_replan: 'Request replan',
      swarm: 'Manage swarm',
      swarm_post: 'Post to board',
      input: 'Input', command: 'Command', output: 'Output', inspect: 'View call details',
      preparing: 'Preparing call', running: 'Running', stopped: 'Interrupted', error: 'Call failed',
    };
    const toolZh = {
      read_file: '读取文件', write_file: '写入文件', edit_file: '编辑文件',
      run_command: '运行命令', update_steps: '更新步骤',
      update_focus: '更新进度',
      orchestrator_handoff_to_executor: '交接给执行模型',
      orchestrator_request_replan: '退回规划模型',
      swarm: '蜂群管理',
      swarm_post: '发送到消息板',
      input: '输入', command: '命令', output: '输出', inspect: '查看调用详情',
      preparing: '准备调用', running: '正在运行', stopped: '已中断', error: '调用失败',
    };
    const toolIcons = {
      read_file: 'M3 2h7l3 3v9H3z M10 2v3h3 M5.5 8h5 M5.5 10.7h4',
      write_file: 'M12 7V5L9 2H3v12h4.5 M9 2v3h3 M5.5 8h2 M8.7 11h6 M11.7 8v6',
      edit_file: 'M7.5 3.5H3v10h10V8.5 M7 9.5l.7-2.6 4.8-4.8 1.8 1.8-4.8 4.8z M11.4 3.2l1.8 1.8',
      run_command: 'M3 2.8h10a1.5 1.5 0 0 1 1.5 1.5v7.4a1.5 1.5 0 0 1-1.5 1.5H3a1.5 1.5 0 0 1-1.5-1.5V4.3A1.5 1.5 0 0 1 3 2.8z M4.3 6l2 2-2 2 M8.4 10h3',
      update_steps: 'm2 4 1.3 1.4 2.3-2.6 M7.6 4.2h6.3 M2 8l1.3 1.4 2.3-2.6 M7.6 8.2h6.3 M2.3 12.2h3 M7.6 12.2h6.3',
      update_focus: 'M8 2.5v2 M8 11.5v2 M2.5 8h2 M11.5 8h2 M8 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z',
      orchestrator_handoff_to_executor: 'M2.5 8h8.5 M8 4.5 11.5 8 8 11.5 M13.5 3.5v9',
      orchestrator_request_replan: 'M13.5 8H5 M8 4.5 4.5 8 8 11.5 M2.5 3.5v9',
      swarm: 'M8 3.2a1.7 1.7 0 1 0 0 3.4a1.7 1.7 0 1 0 0-3.4z M3.6 10.2a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2z M12.4 10.2a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2z M7.1 6.4 4.5 10.4 M8.9 6.4 11.5 10.4 M5.2 11.8h5.6',
      swarm_post: 'M2.5 3.5h11a1 1 0 0 1 1 1v6.2a1 1 0 0 1-1 1H6.6L3.5 14v-2.3h-1a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z M5 6.8h6 M5 9.2h4',
    };
    const en = {
      title: 'Steps', pending: 'Not started', in_progress: 'In progress',
      paused: 'In progress when the turn ended', done: 'Done', skipped: 'Skipped', failed: 'Failed',
    };
    const zh = {
      title: '步骤', pending: '未开始', in_progress: '进行中',
      paused: '本轮结束时仍在进行中', done: '已完成', skipped: '已跳过', failed: '失败',
    };
    const statuses = new Set(['pending', 'in_progress', 'done', 'skipped', 'failed']);
    const marks = {
      in_progress: 'M8 2.4a5.6 5.6 0 0 1 5.6 5.6',
      done: 'm5.25 8 1.8 1.8 3.7-3.7',
      skipped: 'M5.5 8h5',
      failed: 'm6 6 4 4m0-4-4 4',
      paused: 'M6.4 5.6v4.8m3.2-4.8v4.8',
    };
    const styles = `
.antigravity-steps { color:var(--dsw-alias-label-primary); min-width:0; width:100%; font-size:.8125rem; }
.antigravity-steps-summary { display:flex; align-items:center; gap:8px; margin:0 0 6px 2px; color:var(--dsw-alias-label-secondary); font-size:.75rem; }
.antigravity-steps-count { font-variant-numeric:tabular-nums; }
.antigravity-steps-list { border:1px solid var(--dsw-alias-border-l2); border-radius:10px; background:var(--dsw-alias-bg-layer-1); list-style:none; margin:0; padding:5px 11px; }
.antigravity-step { position:relative; display:grid; grid-template-columns:14px minmax(0,1fr); gap:8px; align-items:start; padding:3px 0; line-height:1.45; }
.antigravity-step-title { overflow-wrap:anywhere; }
.antigravity-step[data-status="done"],.antigravity-step[data-status="skipped"] { color:var(--dsw-alias-label-secondary); }
.antigravity-step[data-status="in_progress"] .antigravity-step-title { font-weight:500; }
.antigravity-step-icon { width:14px; height:14px; margin-top:2px; }
.antigravity-step-spin { transform-origin:8px 8px; animation:antigravity-step-spin .85s linear infinite; }
.antigravity-step-state { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
@keyframes antigravity-step-spin { to { transform:rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .antigravity-step-spin { animation:none; } }
`;

    function StepIcon({ status }) {
      const active = status === 'in_progress';
      return h('svg', {
        className: 'antigravity-step-icon', viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      },
      h('circle', { cx: 8, cy: 8, r: 5.6, opacity: active ? 0.25 : 1 }),
      marks[status] && h('path', { d: marks[status], className: active ? 'antigravity-step-spin' : undefined }));
    }

    function StepsList({ node, t }) {
      const { steps, running } = node.data;
      const done = steps.filter(step => step.status === 'done').length;
      return h('section', { className: 'antigravity-steps', 'aria-label': t('title') },
        h('style', null, styles),
        h('div', { className: 'antigravity-steps-summary', role: 'status' },
          h('span', null, t('title')),
          h('span', { className: 'antigravity-steps-count' }, `${done}/${steps.length}`)),
        h('ol', { className: 'antigravity-steps-list', role: 'list' },
          steps.map((step, index) => {
            const mark = step.status === 'in_progress' && !running ? 'paused' : step.status;
            const label = t(mark);
            return h('li', { key: index, className: 'antigravity-step', 'data-status': step.status },
              h(StepIcon, { status: mark }),
              h('span', { className: 'antigravity-step-title', title: label }, step.title),
              h('span', { className: 'antigravity-step-state' }, label));
          })));
    }

    const toolStyles = `
.antigravity-tool { min-width:0; color:var(--dsw-alias-label-secondary); font-size:var(--dsh-content-font-size-secondary,13px); }
.antigravity-tool-line { display:flex; align-items:center; min-width:0; min-height:calc(24px + var(--dsh-content-font-delta,0px)); line-height:calc(24px + var(--dsh-content-font-delta,0px)); }
.antigravity-tool-trigger,.antigravity-tool-path,.antigravity-tool-inspect { color:inherit; font:inherit; border:0; padding:0; background:none; text-align:start; }
.antigravity-tool-trigger { display:flex; align-items:center; min-width:0; }
button.antigravity-tool-trigger,.antigravity-tool-path,.antigravity-tool-inspect,.antigravity-tool-line[data-expandable=true] { cursor:pointer; }
.antigravity-tool-line:hover { color:var(--dsw-alias-label-primary); }
.antigravity-tool[data-state=preparing] .antigravity-tool-icon,.antigravity-tool[data-state=running] .antigravity-tool-icon { animation:antigravity-tool-running 1.4s ease-in-out infinite alternate; }
@keyframes antigravity-tool-running { from { opacity:.45; } to { opacity:1; } }
@media (prefers-reduced-motion:reduce) {
  .antigravity-tool[data-state=preparing] .antigravity-tool-icon,.antigravity-tool[data-state=running] .antigravity-tool-icon { animation:none; }
}
.antigravity-tool-icon { display:block; flex:none; width:calc(14px + var(--dsh-content-font-delta,0px)); height:calc(14px + var(--dsh-content-font-delta,0px)); margin-inline-end:6px; }
.antigravity-tool-chevron { display:none; }
.antigravity-tool-trigger[aria-expanded=true] .antigravity-tool-glyph,.antigravity-tool-trigger[aria-expanded]:focus-visible .antigravity-tool-glyph { display:none; }
.antigravity-tool-trigger[aria-expanded=true] .antigravity-tool-chevron,.antigravity-tool-trigger[aria-expanded]:focus-visible .antigravity-tool-chevron { display:block; }
@media (hover:hover) {
  .antigravity-tool-trigger[aria-expanded]:hover .antigravity-tool-glyph { display:none; }
  .antigravity-tool-trigger[aria-expanded]:hover .antigravity-tool-chevron { display:block; }
}
.antigravity-tool-label { flex:none; white-space:nowrap; }
.antigravity-tool-dot { flex:none; width:2px; height:2px; border-radius:50%; margin-inline:8px; background:var(--dsw-alias-label-caption); }
.antigravity-tool-summary { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.antigravity-tool-path { text-decoration:underline dotted; text-underline-offset:3px; }
.antigravity-tool[data-state=error] .antigravity-tool-summary { color:var(--dsw-alias-state-error-primary); }
.antigravity-tool[data-state=stopped] .antigravity-tool-summary { color:var(--dsw-alias-state-warning-primary); }
.antigravity-tool-status { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
.antigravity-tool-detail { margin:4px 0 6px 20px; min-width:0; color:var(--dsw-alias-label-primary); }
.antigravity-tool-section { border:1px solid var(--dsw-alias-border-l1); border-radius:6px; background:var(--dsw-alias-markdown-code-block); margin:4px 0; padding:6px 8px; }
.antigravity-tool-heading { font-size:.75rem; color:var(--dsw-alias-label-secondary); }
.antigravity-tool-detail pre { margin:3px 0 0; max-height:240px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; font:var(--dsw-font-markdown-code-block-small); }
.antigravity-tool-inspect { font-size:.75rem; text-decoration:underline; text-underline-offset:3px; }
`;

    function toolIcon(path, className) {
      return h('svg', {
        className: `antigravity-tool-icon ${className}`, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      }, h('path', { d: path }));
    }

    function completeText(args, key) {
      if (!args.complete(key)) return '';
      const value = args.text(key);
      return args.complete(key) && value?.trim() ? value : '';
    }

    function firstLine(text) {
      return text.trimStart().split(/\r?\n|\r/u, 1)[0].trimEnd();
    }

    function isAbsolutePath(path) {
      return /^(?:[a-z]:[\\/]|\\\\|\/)/iu.test(path);
    }

    function toolRowModel(toolName, phase, block) {
      const { args } = block;
      const settled = phase === 'result';
      const command = toolName === 'run_command';
      const file = toolName === 'read_file' || toolName === 'write_file' || toolName === 'edit_file';
      const path = file ? completeText(args, 'Path') : '';
      const commandSummary = command ? completeText(args, 'toolSummary') : '';
      const argSummary = (key) => firstLine(completeText(args, key) || (phase === 'preparing' ? '' : args.textPrefix(key, 200) ?? ''));
      const swarmAction = toolName === 'swarm' ? argSummary('action') : '';
      const swarmTarget = toolName === 'swarm' ? (argSummary('name') || argSummary('title')) : '';
      const base = command
        ? firstLine(commandSummary || (phase === 'preparing' ? '' : args.textPrefix('CommandLine', 400) ?? ''))
        : file ? path
        : toolName === 'update_focus' ? argSummary('focus')
        : toolName === 'orchestrator_handoff_to_executor' ? argSummary('plan')
        : toolName === 'orchestrator_request_replan' ? argSummary('reason')
        : toolName === 'swarm' ? (swarmTarget ? `${swarmAction} · ${swarmTarget}` : swarmAction)
        : toolName === 'swarm_post' ? argSummary('message')
        : '';
      const text = settled ? block.content.find(item => item.type === 'text' && item.text !== '')?.text ?? '' : '';
      const stopped = settled && block.error?.code === 'interrupted';
      const resultLine = settled && (block.isError || block.meta?.stopped === true || command) ? firstLine(text) : '';
      // Only trust the command tool's receipt line, not exit-like text inside its stdout.
      const commandFailure = command && settled && /^(?:Command exited with code (?!0\.)-?\d+\.|Command stopped before reporting an exit code(?: \([^\r\n]*\))?\.)$/u.test(resultLine);
      const state = phase === 'preparing' ? 'preparing' : !settled ? 'running' : stopped ? 'stopped'
        : block.isError || block.meta?.stopped === true || commandFailure ? 'error' : 'ok';
      const rawInput = settled ? block.call?.argsRaw : phase === 'start' ? block.argsRaw : undefined;
      const recordedPath = settled && typeof block.meta?.path === 'string' && isAbsolutePath(block.meta.path) ? block.meta.path : '';
      const target = file && (state === 'ok' || state === 'running')
        ? recordedPath || (isAbsolutePath(path) || state === 'ok' && block.parentCallId === undefined ? path : '') : '';
      return { base: base || target, state, resultLine, rawInput, target: /[\r\n\0]/u.test(target) ? '' : target,
        expandable: Boolean(rawInput || settled && (block.content.length || block.error)) };
    }

    function formatInput(raw) {
      try { return JSON.stringify(JSON.parse(raw), null, 2); }
      catch { return raw; }
    }

    function ToolCallRow({ toolName, phase, block, openFile, inspect, useDisclosure, t }) {
      const { expanded, toggle } = useDisclosure();
      const { base, state, resultLine, rawInput, target, expandable } = toolRowModel(toolName, phase, block);
      const open = expanded && expandable;
      const summary = state === 'stopped' ? t('stopped') : state === 'error' ? resultLine || t('error') : base;
      const label = t(toolName);
      const status = state === 'ok' || state === 'stopped' || state === 'error' && !resultLine ? null : t(state);
      const dot = () => h('span', { className: 'antigravity-tool-dot', 'aria-hidden': true });
      const trigger = expandable ? { type: 'button', 'aria-expanded': open } : {};
      const openTarget = target ? (event) => {
        event.stopPropagation();
        const line = toolName === 'read_file' ? block.args.value('StartLine') : undefined;
        if (Number.isSafeInteger(line) && line > 0) openFile(target, { line });
        else openFile(target);
      } : undefined;
      const detail = (title, text) => h('section', { className: 'antigravity-tool-section', 'aria-label': title },
        h('div', { className: 'antigravity-tool-heading' }, title), h('pre', null, text));
      let body = null;
      if (open) {
        const command = toolName === 'run_command' ? completeText(block.args, 'CommandLine') : '';
        const output = phase === 'result' ? block.content.map(item =>
          item.type === 'text' ? item.text : JSON.stringify(item, null, 2)).join('\n')
          || (block.error ? `${block.error.name}: ${block.error.code}` : '') : '';
        body = h('div', { className: 'antigravity-tool-detail' },
          command ? detail(t('command'), command) : rawInput ? detail(t('input'), formatInput(rawInput)) : null,
          output ? detail(t('output'), output) : null,
          inspect && h('button', { type: 'button', className: 'antigravity-tool-inspect', onClick: inspect }, t('inspect')));
      }
      return h('div', { className: 'antigravity-tool', 'data-state': state, 'data-tool': toolName },
        h('style', null, toolStyles),
        h('div', { className: 'antigravity-tool-line', 'data-expandable': expandable || undefined, onClick: expandable ? toggle : undefined },
          h(expandable ? 'button' : 'span', { className: 'antigravity-tool-trigger', ...trigger },
            toolIcon(toolIcons[toolName], 'antigravity-tool-glyph'),
            expandable && toolIcon(open ? 'm4.5 6 3.5 3.5L11.5 6' : 'M6 4.5 9.5 8 6 11.5', 'antigravity-tool-chevron'),
            h('span', { className: 'antigravity-tool-label' }, label),
            status && h('span', { className: 'antigravity-tool-status' }, status),
            summary && !target ? dot() : null,
            summary && !target ? h('span', { className: 'antigravity-tool-summary', title: summary }, summary) : null),
          target ? dot() : null,
          target ? h('button', {
            type: 'button', className: 'antigravity-tool-summary antigravity-tool-path',
            title: target, onClick: openTarget,
          }, summary) : null),
        body);
    }

    const stepsDefinition = {
      kind,
      target: 'chat',
      match: {
        'tool/call': ({ data }) => data.name === 'update_steps' ? { id: String(data.turn), role: 'start' } : null,
        'tool/result': ({ data }) => {
          const steps = data.meta?.steps;
          return !data.message.isError && Array.isArray(steps) && steps.length <= 12 && steps.every(step =>
            typeof step?.title === 'string' && statuses.has(step.status))
            ? { id: String(data.turn), role: 'update' } : null;
        },
        'turn/end': ({ data }) => ({ id: String(data.turn), role: 'update' }),
      },
      start: (_context, { event }) => ({ pending: [event.data.callId], steps: null, anchorSeq: null, running: true }),
      update({ state }, { event }) {
        if (event.type === 'tool/call') return { ...state, pending: [...state.pending, event.data.callId] };
        if (event.type === 'turn/end') return { ...state, running: false };
        const { callId } = event.data.message.source;
        if (!state.pending.includes(callId)) return state;
        return {
          pending: state.pending.filter(id => id !== callId),
          steps: event.data.meta.steps,
          anchorSeq: state.anchorSeq ?? event.seq,
          running: state.running,
        };
      },
      publication: ({ event }) => event.type === 'tool/call' ? 'none' : 'immediate',
      buildViewNode({ state, start, key, id }) {
        if (!state?.steps?.length) return null;
        return {
          key, id, kind, target: 'chat', anchorSeq: state.anchorSeq,
          location: start.location, visibility: 'visible', groupTree: 'turn',
          data: { steps: state.steps, running: state.running },
        };
      },
    };

    const orchLocale = 'antigravity-orchestrator';
    const orchEn = {
      title: 'Orchestrator',
      planning: 'Planning · Read-only',
      executing: 'Executing',
      reviewing: 'Reviewing · Read-only',
      planner: 'Planner',
      executor: 'Executor',
      autoReview: 'Auto-review',
      handoffs: 'Handoffs',
      toExecuting: 'To Executing',
      toPlanning: 'To Planning',
      turnOff: 'Off',
      dismiss: 'Dismiss',
      ok: 'OK',
      error: 'Error',
      running: 'Running…',
      cmdSection: 'Antigravity',
      cmdLabel: 'Orchestrator',
      cmdDesc: 'Configure or toggle dual-model Orchestrator (Planner + Executor)',
    };
    const orchZh = {
      title: 'Orchestrator',
      planning: '规划中 · 只读',
      executing: '执行中',
      reviewing: '审查中 · 只读',
      planner: '规划',
      executor: '执行',
      autoReview: '自动审查',
      handoffs: '交接',
      toExecuting: '切到执行',
      toPlanning: '切回规划',
      turnOff: '关闭',
      dismiss: '关闭提示',
      ok: '完成',
      error: '错误',
      running: '执行中…',
      cmdSection: 'Antigravity',
      cmdLabel: 'Orchestrator',
      cmdDesc: '配置或切换双模型编排（规划模型 + 执行模型）',
    };

    const orchStyles = `
.antigravity-orch-dock { box-sizing:border-box; width:calc(100% - var(--dsh-composer-side-clearance, 16px) * 2 - var(--dsh-composer-dock-inset, 8px) * 4); max-width:calc(var(--dsh-composer-card-max-width, 780px) - var(--dsh-composer-dock-inset, 8px) * 4); margin:0 auto; display:flex; flex-direction:column; gap:6px; min-width:0; color:var(--dsw-alias-label-primary); font-size:13px; }
.antigravity-orch-bar { isolation:isolate; box-sizing:border-box; width:100%; height:36px; border:0; border-radius:var(--dsw-radius-md, 10px); --dsw-elevation-stroke-color:var(--dsw-alias-border-l1); box-shadow:var(--dsw-elevation-panel, 0 1px 3px rgba(0,0,0,.06), 0 0 0 1px var(--dsw-alias-border-l1)); display:flex; align-items:center; justify-content:space-between; gap:10px; padding:4px 5px 4px 10px; position:relative; min-width:0; }
.antigravity-orch-bar::before { z-index:-1; border-radius:inherit; background:var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1)); backdrop-filter:var(--dsw-menu-backdrop-filter); content:""; pointer-events:none; position:absolute; inset:0; }
.antigravity-orch-meta { display:flex; align-items:center; gap:8px; min-width:0; flex:1; }
.antigravity-orch-phase { display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:999px; font-size:12px; font-weight:500; line-height:18px; white-space:nowrap; flex:none; background:rgba(59,130,246,.10); color:#2563eb; }
.antigravity-orch-bar[data-phase="executing"] .antigravity-orch-phase { background:rgba(16,185,129,.10); color:#059669; }
.antigravity-orch-bar[data-phase="reviewing"] .antigravity-orch-phase { background:rgba(245,158,11,.12); color:#d97706; }
.antigravity-orch-dot { width:6px; height:6px; border-radius:50%; flex:none; background:#3b82f6; }
.antigravity-orch-bar[data-phase="executing"] .antigravity-orch-dot { background:#10b981; }
.antigravity-orch-bar[data-phase="reviewing"] .antigravity-orch-dot { background:#f59e0b; }
.antigravity-orch-routes { display:flex; align-items:center; gap:6px; min-width:0; overflow:hidden; font-size:12.5px; line-height:20px; color:var(--dsw-alias-label-tertiary); }
.antigravity-orch-route { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--dsw-alias-label-tertiary); }
.antigravity-orch-route[data-active="true"] { color:var(--dsw-alias-label-primary); font-weight:500; }
.antigravity-orch-arrow { flex:none; color:var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary)); font-size:11px; }
.antigravity-orch-count { flex:none; padding:1px 6px; border-radius:999px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); color:var(--dsw-alias-label-secondary); font-size:11.5px; font-variant-numeric:tabular-nums; }
.antigravity-orch-actions { display:flex; align-items:center; gap:2px; flex:none; }
.antigravity-orch-btn { border:none; border-radius:999px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; height:26px; padding:0 9px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; white-space:nowrap; transition:background .12s ease, color .12s ease; }
.antigravity-orch-btn:hover:not(:disabled) { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10)); }
.antigravity-orch-btn:disabled { opacity:.45; cursor:not-allowed; }
.antigravity-orch-icon-btn { width:28px; height:28px; border:none; border-radius:999px; background:transparent; color:var(--dsw-alias-label-tertiary); cursor:pointer; display:inline-flex; align-items:center; justify-content:center; padding:0; transition:background .12s ease, color .12s ease; }
.antigravity-orch-icon-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10)); color:var(--dsw-alias-label-secondary); }
.antigravity-orch-icon-btn:disabled { opacity:.45; cursor:not-allowed; }
.antigravity-orch-sr { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
.antigravity-orch-output { isolation:isolate; box-sizing:border-box; border:0; border-radius:var(--dsw-radius-md, 10px); --dsw-elevation-stroke-color:var(--dsw-alias-border-l1); box-shadow:var(--dsw-elevation-panel, 0 1px 3px rgba(0,0,0,.06), 0 0 0 1px var(--dsw-alias-border-l1)); padding:8px 10px 10px; position:relative; min-width:0; }
.antigravity-orch-output::before { z-index:-1; border-radius:inherit; background:var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1)); backdrop-filter:var(--dsw-menu-backdrop-filter); content:""; pointer-events:none; position:absolute; inset:0; }
.antigravity-orch-output[data-kind="error"] { --dsw-elevation-stroke-color:color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 45%, transparent); }
.antigravity-orch-output-head { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:24px; }
.antigravity-orch-output-title { display:flex; align-items:center; gap:6px; font-size:12.5px; font-weight:500; color:var(--dsw-alias-label-primary); }
.antigravity-orch-pill { font-size:11px; padding:1px 7px; border-radius:999px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); color:var(--dsw-alias-label-secondary); font-weight:500; }
.antigravity-orch-output[data-kind="error"] .antigravity-orch-pill { color:var(--dsw-alias-state-error-primary, #e5484d); background:color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 12%, transparent); }
.antigravity-orch-pre { margin:6px 0 0; padding:8px 10px; max-height:220px; overflow:auto; border-radius:6px; border:none; background:var(--dsw-alias-markdown-code-block, rgba(127,127,127,.05)); white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; font-family:ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace; font-size:12px; line-height:1.5; color:var(--dsw-alias-label-primary); }
.antigravity-orch-output[data-kind="error"] .antigravity-orch-pre { color:var(--dsw-alias-state-error-primary, #e5484d); }
.antigravity-orch-cmd { min-width:0; font-size:var(--dsh-content-font-size-secondary,13px); color:var(--dsw-alias-label-secondary); }
.antigravity-orch-cmd-head { display:flex; align-items:center; gap:6px; min-height:24px; background:none; border:0; padding:0; color:inherit; font:inherit; cursor:pointer; text-align:start; max-width:100%; }
.antigravity-orch-cmd-head[data-expandable="false"] { cursor:default; }
.antigravity-orch-cmd-head:hover { color:var(--dsw-alias-label-primary); }
.antigravity-orch-cmd-name { flex:none; font-weight:500; color:var(--dsw-alias-label-primary); }
.antigravity-orch-cmd-summary { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.antigravity-orch-cmd[data-state="error"] .antigravity-orch-cmd-summary { color:var(--dsw-alias-state-error-primary, #e5484d); }
.antigravity-swarm-badge { display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:999px; font-size:12px; font-weight:500; line-height:18px; white-space:nowrap; flex:none; background:rgba(139,92,246,.12); color:#7c3aed; }
.antigravity-swarm-dot { width:6px; height:6px; border-radius:50%; flex:none; background:#8b5cf6; }
.antigravity-swarm-panel { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--dsw-alias-label-primary); font-size:13px; background:var(--dsw-alias-bg-base); }
.antigravity-swarm-head { padding:12px 14px 10px; border-bottom:1px solid var(--dsw-alias-border-l1); display:flex; flex-direction:column; gap:8px; flex:none; }
.antigravity-swarm-title-row { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.antigravity-swarm-title { font-size:14px; font-weight:600; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.antigravity-swarm-stats { display:flex; flex-wrap:wrap; align-items:center; gap:6px; font-size:11.5px; color:var(--dsw-alias-label-secondary); }
.antigravity-swarm-chip { padding:1px 7px; border-radius:999px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); font-variant-numeric:tabular-nums; }
.antigravity-swarm-tabs { display:flex; gap:4px; padding:8px 14px; border-bottom:1px solid var(--dsw-alias-border-l1); flex:none; }
.antigravity-swarm-tab { border:none; border-radius:999px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; font-weight:500; padding:4px 10px; cursor:pointer; }
.antigravity-swarm-tab[data-active="true"] { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); color:var(--dsw-alias-label-primary); }
.antigravity-swarm-body { flex:1; min-height:0; overflow:auto; padding:10px 12px; display:flex; flex-direction:column; gap:8px; }
.antigravity-swarm-toolbar { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:11.5px; color:var(--dsw-alias-label-secondary); padding:0 2px 2px; flex:none; }
.antigravity-swarm-link-btn { border:none; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:11.5px; padding:2px 6px; border-radius:6px; cursor:pointer; }
.antigravity-swarm-link-btn:hover { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); }
.antigravity-swarm-feed { display:flex; flex-direction:column; gap:8px; min-width:0; }
.antigravity-swarm-msg-card { border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-1); min-width:0; max-width:92%; width:fit-content; overflow:hidden; transition:border-color .15s ease, background-color .15s ease; }
.antigravity-swarm-msg-card[data-align="left"] { align-self:flex-start; border-left:3px solid #8b5cf6; border-top-left-radius:4px; }
.antigravity-swarm-msg-card[data-align="right"] { align-self:flex-end; border-right:3px solid #10b981; border-top-right-radius:4px; background:rgba(16,185,129,.04); }
.antigravity-swarm-msg-card[data-align="center"] { align-self:stretch; width:100%; max-width:100%; border-style:dashed; background:transparent; }
.antigravity-swarm-msg-card[data-expanded="true"] { width:92%; }
.antigravity-swarm-msg-card[data-align="center"][data-expanded="true"] { width:100%; }
.antigravity-swarm-msg-trigger { width:100%; border:none; background:transparent; color:inherit; font:inherit; text-align:left; padding:7px 10px; display:flex; flex-direction:column; gap:4px; cursor:pointer; min-width:0; }
.antigravity-swarm-msg-trigger:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.05)); }
.antigravity-swarm-msg-top { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0; width:100%; }
.antigravity-swarm-msg-meta { display:flex; align-items:center; gap:5px; min-width:0; flex:1; flex-wrap:wrap; }
.antigravity-swarm-seq { font-size:10.5px; font-weight:600; font-variant-numeric:tabular-nums; padding:0 5px; border-radius:999px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10)); color:var(--dsw-alias-label-secondary); flex:none; }
.antigravity-swarm-kind { font-size:10.5px; font-weight:500; padding:0 6px; border-radius:999px; flex:none; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10)); color:var(--dsw-alias-label-secondary); }
.antigravity-swarm-kind[data-kind="brief"] { background:rgba(139,92,246,.13); color:#7c3aed; }
.antigravity-swarm-kind[data-kind="post"] { background:rgba(16,185,129,.13); color:#059669; }
.antigravity-swarm-kind[data-kind="approval"] { background:rgba(245,158,11,.15); color:#d97706; }
.antigravity-swarm-kind[data-kind="status"] { background:rgba(59,130,246,.13); color:#2563eb; }
.antigravity-swarm-kind[data-kind="system"] { background:rgba(107,114,128,.13); color:var(--dsw-alias-label-secondary); }
.antigravity-swarm-author { display:inline-flex; align-items:center; gap:5px; font-weight:600; font-size:12px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.antigravity-swarm-target { font-size:11.5px; color:var(--dsw-alias-label-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px; }
.antigravity-swarm-right-meta { display:inline-flex; align-items:center; gap:5px; flex:none; }
.antigravity-swarm-time { font-size:10.5px; color:var(--dsw-alias-label-tertiary); flex:none; font-variant-numeric:tabular-nums; }
.antigravity-swarm-chevron { font-size:10px; color:var(--dsw-alias-label-tertiary); transition:transform .15s ease; display:inline-block; }
.antigravity-swarm-msg-card[data-expanded="true"] .antigravity-swarm-chevron { transform:rotate(90deg); }
.antigravity-swarm-preview { font-size:12px; line-height:1.4; color:var(--dsw-alias-label-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; width:100%; }
.antigravity-swarm-msg-body { padding:0 10px 9px; border-top:1px solid var(--dsw-alias-border-l1); padding-top:8px; }
.antigravity-swarm-msg { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; font-family:inherit; font-size:12.5px; line-height:1.55; color:var(--dsw-alias-label-primary); user-select:text; }
.antigravity-swarm-list { display:flex; flex-direction:column; min-width:0; }
.antigravity-swarm-row { display:flex; flex-direction:column; gap:5px; padding:9px 4px; border-bottom:1px solid var(--dsw-alias-border-l1); min-width:0; }
.antigravity-swarm-row:last-child { border-bottom:none; }
.antigravity-swarm-row-main { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0; }
.antigravity-swarm-row-left { display:flex; align-items:center; gap:7px; min-width:0; flex:1; }
.antigravity-swarm-row-actions { display:inline-flex; align-items:center; gap:6px; flex:none; }
.antigravity-swarm-sub { font-size:11.5px; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; padding-left:14px; }
.antigravity-swarm-live-btn { align-self:flex-start; margin-left:14px; border:1px solid var(--dsw-alias-border-l1); border-radius:999px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:11px; padding:2px 8px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; max-width:calc(100% - 14px); }
.antigravity-swarm-live-btn:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); color:var(--dsw-alias-label-primary); }
.antigravity-swarm-live-box { margin-left:14px; padding:6px 8px; border-left:2px solid #8b5cf6; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.05)); border-radius:0 6px 6px 0; font-size:12px; line-height:1.45; white-space:pre-wrap; overflow-wrap:anywhere; color:var(--dsw-alias-label-primary); user-select:text; }
.antigravity-swarm-kill-btn { border:1px solid transparent; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:11.5px; padding:2px 7px; cursor:pointer; }
.antigravity-swarm-kill-btn:hover:not(:disabled) { border-color:rgba(229,72,77,.35); background:rgba(229,72,77,.08); color:#e5484d; }
.antigravity-swarm-kill-btn:disabled { opacity:.5; cursor:wait; }
.antigravity-swarm-empty { padding:24px 12px; text-align:center; color:var(--dsw-alias-label-secondary); font-size:12.5px; line-height:1.6; }
.antigravity-swarm-state-dot { width:7px; height:7px; border-radius:50%; flex:none; background:#6b7280; }
.antigravity-swarm-state-dot[data-state="working"] { background:#10b981; animation:antigravity-swarm-breathe-working 1.8s ease-in-out infinite; }
.antigravity-swarm-state-dot[data-state="waiting"] { background:#3b82f6; animation:antigravity-swarm-breathe-waiting 2.4s ease-in-out infinite; }
.antigravity-swarm-state-dot[data-state="killed"] { background:#9ca3af; }
@keyframes antigravity-swarm-breathe-working {
  0%, 100% { box-shadow:0 0 0 0 rgba(16,185,129,.42); opacity:1; transform:scale(1); }
  50% { box-shadow:0 0 0 4px rgba(16,185,129,.10); opacity:.78; transform:scale(.92); }
}
@keyframes antigravity-swarm-breathe-waiting {
  0%, 100% { box-shadow:0 0 0 0 rgba(59,130,246,.38); opacity:1; transform:scale(1); }
  50% { box-shadow:0 0 0 4px rgba(59,130,246,.08); opacity:.72; transform:scale(.92); }
}
@keyframes antigravity-swarm-svg-halo {
  0%, 100% { transform:scale(1); opacity:.58; }
  50% { transform:scale(2.35); opacity:0; }
}
@keyframes antigravity-swarm-svg-core {
  0%, 100% { transform:scale(1); opacity:1; }
  50% { transform:scale(.88); opacity:.68; }
}
.antigravity-swarm-svg-halo { transform-box:fill-box; transform-origin:center; pointer-events:none; }
.antigravity-swarm-svg-halo[data-state="working"] { animation:antigravity-swarm-svg-halo 1.8s ease-in-out infinite; }
.antigravity-swarm-svg-halo[data-state="waiting"] { animation:antigravity-swarm-svg-halo 2.4s ease-in-out infinite; }
.antigravity-swarm-svg-dot { transform-box:fill-box; transform-origin:center; }
.antigravity-swarm-svg-dot[data-state="working"] { animation:antigravity-swarm-svg-core 1.8s ease-in-out infinite; }
.antigravity-swarm-svg-dot[data-state="waiting"] { animation:antigravity-swarm-svg-core 2.4s ease-in-out infinite; }
@keyframes antigravity-swarm-flow {
  from { stroke-dashoffset:36; }
  to { stroke-dashoffset:0; }
}
.antigravity-swarm-flow-dots { animation:antigravity-swarm-flow 1.4s linear infinite; }
@media (prefers-reduced-motion: reduce) {
  .antigravity-swarm-state-dot[data-state="working"],
  .antigravity-swarm-state-dot[data-state="waiting"],
  .antigravity-swarm-svg-halo,
  .antigravity-swarm-svg-dot,
  .antigravity-swarm-flow-dots { animation:none; }
}
.antigravity-swarm-graph-stage { position:relative; flex:1; min-height:360px; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; overflow:hidden; background-color:var(--dsw-alias-bg-layer-1, transparent); background-image:radial-gradient(rgba(127,127,127,.22) 1px, transparent 1px); background-size:16px 16px; cursor:grab; user-select:none; touch-action:none; }
.antigravity-swarm-graph-stage[data-dragging="true"] { cursor:grabbing; }
.antigravity-swarm-graph-tools { position:absolute; top:8px; right:8px; display:inline-flex; align-items:center; gap:2px; padding:3px; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, rgba(255,255,255,.9)); backdrop-filter:blur(6px); z-index:2; }
.antigravity-swarm-graph-btn { border:none; border-radius:5px; background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:11.5px; font-weight:500; min-width:24px; height:24px; padding:0 6px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; font-variant-numeric:tabular-nums; }
.antigravity-swarm-graph-btn:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); }
.antigravity-swarm-graph-legend { position:absolute; left:8px; bottom:8px; display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:4px 8px; border-radius:7px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, rgba(255,255,255,.9)); font-size:10.5px; color:var(--dsw-alias-label-secondary); pointer-events:none; }
.antigravity-swarm-legend-item { display:inline-flex; align-items:center; gap:4px; }
`;

    const swarmLocale = 'antigravity-swarm';
    const SWARM_TAB_ID = 'dsh-antigravity-preset/swarm';
    const SWARM_TAB_KIND = 'antigravity-swarm';
    const swarmEn = {
      badge: 'Swarm',
      tabTitle: 'Swarm',
      panelTitle: 'Swarm Cluster',
      on: 'Active',
      off: 'Inactive',
      panel: 'Panel',
      turnOff: 'Off',
      dismiss: 'Dismiss',
      ok: 'OK',
      error: 'Error',
      running: 'Running…',
      working: 'working',
      members: 'members',
      posts: 'posts',
      approvalsPending: 'approvals',
      board: 'Board',
      roster: 'Members',
      graph: 'Graph',
      kill: 'Kill',
      approvalsTitle: 'Worker Approvals',
      emptySwarm: 'Swarm is inactive. Run /swarm on in chat to enable multi-agent coordination.',
      emptyBoard: 'No messages posted to the Swarm board yet.',
      coordinator: 'Coordinator',
      worktree: 'worktree',
      orchestratorLabel: 'Orchestrator',
      expandAll: 'Expand all',
      collapseAll: 'Collapse all',
      latestInput: 'Latest update',
      noLiveInput: 'No live updates yet',
      kindSystem: 'System',
      kindBrief: 'Brief',
      kindPost: 'Post',
      kindStatus: 'Status',
      kindApproval: 'Approval',
      stateWorking: 'working',
      stateWaiting: 'waiting',
      stateStopped: 'stopped',
      stateKilled: 'killed',
      rootRole: 'root',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      resetView: 'Reset view',
      mentionEdge: 'mentions',
      oneWayEdge: 'One-way',
      twoWayEdge: 'Two-way',
      cmdSection: 'Antigravity',
      cmdLabel: 'Swarm',
      cmdDesc: 'Enable or manage native multi-agent Swarm collaboration',
    };
    const swarmZh = {
      badge: 'Swarm',
      tabTitle: 'Swarm',
      panelTitle: 'Swarm 协作面板',
      on: '运行中',
      off: '未开启',
      panel: '面板',
      turnOff: '关闭',
      dismiss: '关闭提示',
      ok: '完成',
      error: '错误',
      running: '执行中…',
      working: '执行中',
      members: '成员',
      posts: '消息',
      approvalsPending: '待审批',
      board: '消息板',
      roster: '成员',
      graph: '关系图',
      kill: '终止',
      approvalsTitle: '审批记录',
      emptySwarm: 'Swarm 尚未开启。请在对话中输入 /swarm on 启用多智能体协同。',
      emptyBoard: '消息板暂无记录。',
      coordinator: '协调者',
      worktree: '隔离工作树',
      orchestratorLabel: '编排阶段',
      expandAll: '全部展开',
      collapseAll: '全部折叠',
      latestInput: '最新动态',
      noLiveInput: '暂无动态输入',
      kindSystem: '系统',
      kindBrief: '指派',
      kindPost: '汇报',
      kindStatus: '状态',
      kindApproval: '审批',
      stateWorking: '执行中',
      stateWaiting: '等待中',
      stateStopped: '已停止',
      stateKilled: '已终止',
      rootRole: '根协调者',
      zoomIn: '放大',
      zoomOut: '缩小',
      resetView: '重置视图',
      mentionEdge: '提及通信',
      oneWayEdge: '单向通信',
      twoWayEdge: '双向通信',
      cmdSection: 'Antigravity',
      cmdLabel: 'Swarm',
      cmdDesc: '开启或管理原生多智能体 Swarm 协作',
    };

    function createCommandOutputStore() {
      const map = new Map();
      const listeners = new Set();
      let seq = 0;
      const notify = () => {
        for (const listener of listeners) {
          try { listener(); } catch { /* ignore listener error */ }
        }
      };
      return {
        get: (sessionId) => (sessionId ? map.get(sessionId) ?? null : null),
        set(sessionId, payload) {
          if (!sessionId) return;
          seq += 1;
          map.set(sessionId, {
            seq,
            kind: payload?.kind === 'error' ? 'error' : 'success',
            text: typeof payload?.text === 'string' ? payload.text : '',
          });
          notify();
        },
        clear(sessionId) {
          if (!sessionId || !map.has(sessionId)) return;
          map.delete(sessionId);
          notify();
        },
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        clearAll() {
          map.clear();
          listeners.clear();
        },
      };
    }

    const orchOutputStore = createCommandOutputStore();
    const swarmOutputStore = createCommandOutputStore();

    function useCommandFeedback(store, sessionId, running) {
      const [output, setOutput] = useState(() => store.get(sessionId));
      const [busy, setBusy] = useState(false);
      const prevRunningRef = useRef(false);

      useEffect(() => {
        setOutput(store.get(sessionId));
        if (!sessionId) return undefined;
        return store.subscribe(() => {
          setOutput(store.get(sessionId));
        });
      }, [store, sessionId]);

      useEffect(() => {
        if (!prevRunningRef.current && running && sessionId) {
          store.clear(sessionId);
        }
        prevRunningRef.current = running;
      }, [store, running, sessionId]);

      return { output, busy, setBusy };
    }

    async function executeDockCommand(getRemoteRunner, store, sessionId, line, clearOnSuccess, setBusy) {
      const runRemoteCommand = typeof getRemoteRunner === 'function' ? getRemoteRunner() : null;
      if (!sessionId || typeof runRemoteCommand !== 'function') return;
      setBusy(true);
      try {
        const res = await runRemoteCommand(sessionId, line);
        if (res && res.ok === false) {
          store.set(sessionId, {
            kind: 'error',
            text: res.error?.message || String(res.error?.code || 'Command failed'),
          });
        } else if (res?.ok && res.value?.result?.kind === 'error') {
          store.set(sessionId, {
            kind: 'error',
            text: res.value.result.text || 'Command failed',
          });
        } else if (clearOnSuccess) {
          store.clear(sessionId);
        }
      } catch (error) {
        store.set(sessionId, {
          kind: 'error',
          text: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setBusy(false);
      }
    }

    function renderCloseGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      }, h('path', { d: 'M4.5 4.5l7 7 M11.5 4.5l-7 7' }));
    }

    function renderCommandOutputBox({ commandName, output, onDismiss, t }) {
      if (!output) return null;
      return h('div', { className: 'antigravity-orch-output', 'data-kind': output.kind },
        h('div', { className: 'antigravity-orch-output-head' },
          h('div', { className: 'antigravity-orch-output-title' },
            h('span', null, `>_ /${commandName}`),
            h('span', { className: 'antigravity-orch-pill' }, output.kind === 'error' ? t('error') : t('ok'))),
          h('button', {
            type: 'button', className: 'antigravity-orch-icon-btn',
            title: t('dismiss'), 'aria-label': t('dismiss'),
            onClick: onDismiss,
          }, renderCloseGlyph(), h('span', { className: 'antigravity-orch-sr' }, t('dismiss')))),
        output.text && h('pre', { className: 'antigravity-orch-pre' }, output.text));
    }

    function formatShortRoute(route) {
      if (!route || !route.provider || !route.model) return '(unset)';
      return route.reasoningEffort
        ? `${route.provider}/${route.model}@${route.reasoningEffort}`
        : `${route.provider}/${route.model}`;
    }

    function createOrchestratorDock(getRemoteRunner) {
      return function OrchestratorDock({ sessionId, useSession, useProjection, t }) {
        const state = typeof useProjection === 'function' ? useProjection('antigravityOrchestrator') : null;
        const running = typeof useSession === 'function' ? Boolean(useSession((s) => s?.running)) : false;
        const { output, busy, setBusy } = useCommandFeedback(orchOutputStore, sessionId, running);

        const enabled = Boolean(state && state.enabled);
        if (!enabled && !output) return null;

        const runRemoteCommand = typeof getRemoteRunner === 'function' ? getRemoteRunner() : null;
        const actionDisabled = busy || running;
        const runQuick = (line, clearOnSuccess = false) => {
          if (actionDisabled) return undefined;
          return executeDockCommand(getRemoteRunner, orchOutputStore, sessionId, line, clearOnSuccess, setBusy);
        };

        const phase = state?.phase || 'planning';
        const phaseLabel = phase === 'executing' ? t('executing') : phase === 'reviewing' ? t('reviewing') : t('planning');
        const plannerRoute = formatShortRoute(state?.planner);
        const executorRoute = formatShortRoute(state?.executor);
        const routeSummary = `${plannerRoute} → ${executorRoute}`;
        const closeGlyph = renderCloseGlyph();
        const swapGlyph = h('svg', {
          width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': true, focusable: 'false',
        }, h('path', { d: 'M3 5.5h9.5 L10 3 M13 10.5H3.5 L6 13' }));

        return h('div', { className: 'antigravity-orch-dock' },
          h('style', null, orchStyles),
          enabled && h('div', { className: 'antigravity-orch-bar', 'data-phase': phase, title: `${t('title')} · ${phaseLabel}` },
            h('div', { className: 'antigravity-orch-meta' },
              h('span', { className: 'antigravity-orch-phase' },
                h('span', { className: 'antigravity-orch-dot', 'aria-hidden': true }),
                h('span', null, phaseLabel)),
              h('div', { className: 'antigravity-orch-routes', title: routeSummary },
                h('span', { className: 'antigravity-orch-route', 'data-active': phase !== 'executing' ? 'true' : undefined }, plannerRoute),
                h('span', { className: 'antigravity-orch-arrow', 'aria-hidden': true }, '→'),
                h('span', { className: 'antigravity-orch-route', 'data-active': phase === 'executing' ? 'true' : undefined }, executorRoute)),
              (state?.handoffCount ?? 0) > 0 && h('span', { className: 'antigravity-orch-count' }, `${t('handoffs')}: ${state.handoffCount}`)),
            runRemoteCommand && sessionId && h('div', { className: 'antigravity-orch-actions' },
              phase === 'executing'
                ? h('button', {
                  type: 'button', className: 'antigravity-orch-btn', disabled: actionDisabled,
                  onClick: () => runQuick('/orchestrator phase planning'),
                }, swapGlyph, t('toPlanning'))
                : h('button', {
                  type: 'button', className: 'antigravity-orch-btn', disabled: actionDisabled,
                  onClick: () => runQuick('/orchestrator phase executing'),
                }, swapGlyph, t('toExecuting')),
              h('button', {
                type: 'button', className: 'antigravity-orch-icon-btn', disabled: actionDisabled,
                title: t('turnOff'), 'aria-label': t('turnOff'),
                onClick: () => runQuick('/orchestrator off', true),
              }, closeGlyph, h('span', { className: 'antigravity-orch-sr' }, t('turnOff'))))),
          renderCommandOutputBox({
            commandName: 'orchestrator',
            output,
            onDismiss: () => orchOutputStore.clear(sessionId),
            t,
          }));
      };
    }

    function createSwarmDock(getRemoteRunner, openSwarmTab) {
      return function SwarmDock({ sessionId, useSession, useProjection, t }) {
        const state = typeof useProjection === 'function' ? useProjection('antigravitySwarm') : null;
        const running = typeof useSession === 'function' ? Boolean(useSession((s) => s?.running)) : false;
        const { output, busy, setBusy } = useCommandFeedback(swarmOutputStore, sessionId, running);

        const enabled = Boolean(state && state.enabled);
        if (!enabled && !output) return null;

        const runRemoteCommand = typeof getRemoteRunner === 'function' ? getRemoteRunner() : null;
        const actionDisabled = busy || running;
        const runQuick = (line, clearOnSuccess = false) => {
          if (actionDisabled) return undefined;
          return executeDockCommand(getRemoteRunner, swarmOutputStore, sessionId, line, clearOnSuccess, setBusy);
        };

        const members = Object.values(state?.members ?? {});
        const activeCount = members.filter((m) => m.state !== 'killed').length;
        const workingCount = members.filter((m) => m.state === 'working').length;
        const pendingApprovals = (state?.approvals ?? []).filter((a) => a.status === 'pending').length;
        const label = state?.title ? `${t('badge')} · ${state.title}` : t('badge');
        const statsLine = `${workingCount} ${t('working')} · ${activeCount} ${t('members')} · ${state?.totalPosts ?? 0} ${t('posts')}`;

        return h('div', { className: 'antigravity-orch-dock' },
          h('style', null, orchStyles),
          enabled && h('div', { className: 'antigravity-orch-bar', title: label },
            h('div', { className: 'antigravity-orch-meta' },
              h('span', { className: 'antigravity-swarm-badge' },
                h('span', { className: 'antigravity-swarm-dot', 'aria-hidden': true }),
                h('span', null, label)),
              h('span', { className: 'antigravity-orch-route', title: statsLine }, statsLine),
              pendingApprovals > 0 && h('span', { className: 'antigravity-orch-pill' }, `${pendingApprovals} ${t('approvalsPending')}`)),
            h('div', { className: 'antigravity-orch-actions' },
              typeof openSwarmTab === 'function' && sessionId && h('button', {
                type: 'button', className: 'antigravity-orch-btn',
                onClick: () => openSwarmTab(sessionId),
              }, t('panel')),
              runRemoteCommand && sessionId && h('button', {
                type: 'button', className: 'antigravity-orch-icon-btn', disabled: actionDisabled,
                title: t('turnOff'), 'aria-label': t('turnOff'),
                onClick: () => runQuick('/swarm off', true),
              }, renderCloseGlyph(), h('span', { className: 'antigravity-orch-sr' }, t('turnOff'))))),
          renderCommandOutputBox({
            commandName: 'swarm',
            output,
            onDismiss: () => swarmOutputStore.clear(sessionId),
            t,
          }));
      };
    }

    function formatTimestamp(ts) {
      if (!ts || typeof ts !== 'number') return '';
      try {
        return new Date(ts).toTimeString().slice(0, 8);
      } catch {
        return '';
      }
    }

    function getPostPreview(body) {
      const text = typeof body === 'string' ? body : String(body ?? '');
      const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      return lines[0] ? lines[0].replace(/\s+/g, ' ') : '';
    }

    function getPostAlignment(post) {
      if (!post) return 'center';
      if (post.kind === 'system' || post.kind === 'status') return 'center';
      return post.from === 'coordinator' ? 'left' : 'right';
    }

    function getPostKindLabel(kind, t) {
      switch (kind) {
        case 'system': return t('kindSystem');
        case 'brief': return t('kindBrief');
        case 'post': return t('kindPost');
        case 'status': return t('kindStatus');
        case 'approval': return t('kindApproval');
        default: return String(kind || 'post');
      }
    }

    function getMemberStateLabel(state, t) {
      switch (state) {
        case 'working': return t('stateWorking');
        case 'waiting': return t('stateWaiting');
        case 'stopped': return t('stateStopped');
        case 'killed': return t('stateKilled');
        default: return String(state || 'waiting');
      }
    }

    function clipToRectEdge(from, to, halfW, halfH) {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      if (dx === 0 && dy === 0) return { x: to.x, y: to.y };
      const tx = dx === 0 ? Infinity : halfW / Math.abs(dx);
      const ty = dy === 0 ? Infinity : halfH / Math.abs(dy);
      const scale = Math.min(tx, ty, 1);
      return {
        x: to.x - dx * scale,
        y: to.y - dy * scale,
      };
    }

    function computeSwarmGraphLayout(swarm, t) {
      const members = Object.values(swarm?.members ?? {});
      const posts = Array.isArray(swarm?.posts) ? swarm.posts : [];
      const memberMap = new Map(members.map((m) => [m.name, m]));

      const childrenByParent = new Map();
      childrenByParent.set('coordinator', []);
      for (const m of members) childrenByParent.set(m.name, []);

      for (const m of members) {
        const parentKey = m.parent && m.parent !== m.name && memberMap.has(m.parent) ? m.parent : 'coordinator';
        childrenByParent.get(parentKey).push(m.name);
      }

      // BFS tree construction guarantees every member is assigned a unique acyclic depth
      const treeChildren = new Map();
      const depthOf = new Map([['coordinator', 0]]);
      const visited = new Set(['coordinator']);
      const queue = ['coordinator'];
      while (queue.length > 0) {
        const current = queue.shift();
        const kids = [];
        for (const candidate of childrenByParent.get(current) ?? []) {
          if (visited.has(candidate)) continue;
          visited.add(candidate);
          depthOf.set(candidate, (depthOf.get(current) || 0) + 1);
          kids.push(candidate);
          queue.push(candidate);
        }
        treeChildren.set(current, kids);
      }

      for (const m of members) {
        if (visited.has(m.name)) continue;
        visited.add(m.name);
        depthOf.set(m.name, 1);
        treeChildren.get('coordinator').push(m.name);
        if (!treeChildren.has(m.name)) treeChildren.set(m.name, []);
      }

      const span = new Map();
      const calcSpan = (nodeId) => {
        const kids = treeChildren.get(nodeId) ?? [];
        if (kids.length === 0) {
          span.set(nodeId, 1);
          return 1;
        }
        let sum = 0;
        for (const k of kids) sum += calcSpan(k);
        const total = Math.max(1, sum);
        span.set(nodeId, total);
        return total;
      };
      const rootUnits = calcSpan('coordinator');

      const nodeW = 148;
      const nodeH = 50;
      const pitchX = 184;
      const pitchY = 112;
      const padX = 48;
      const padY = 44;

      let maxDepth = 0;
      for (const d of depthOf.values()) {
        if (d > maxDepth) maxDepth = d;
      }

      const positions = new Map();
      const placeNode = (nodeId, leftUnit) => {
        const mySpan = span.get(nodeId) || 1;
        const depth = depthOf.get(nodeId) || 0;
        const cx = padX + (leftUnit + mySpan / 2) * pitchX;
        const cy = padY + depth * pitchY;
        const member = memberMap.get(nodeId);
        positions.set(nodeId, nodeId === 'coordinator'
          ? {
            name: 'coordinator',
            x: cx,
            y: cy,
            label: `@${t('coordinator')}`,
            sub: swarm?.title || 'coordinator',
            state: 'working',
            isRoot: true,
          }
          : {
            name: nodeId,
            x: cx,
            y: cy,
            label: `@${nodeId}`,
            sub: formatShortRoute(member?.model) || member?.workspace || '',
            state: member?.state || 'waiting',
            isRoot: false,
          });
        let cursor = leftUnit;
        for (const kid of treeChildren.get(nodeId) ?? []) {
          placeNode(kid, cursor);
          cursor += span.get(kid) || 1;
        }
      };
      placeNode('coordinator', 0);

      const makePairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
      const hierarchyEdges = [];
      const hierarchyPairSet = new Map();
      for (const [parentId, kids] of treeChildren.entries()) {
        const from = positions.get(parentId);
        if (!from) continue;
        for (const kidId of kids) {
          const to = positions.get(kidId);
          if (!to) continue;
          const pairKey = makePairKey(parentId, kidId);
          hierarchyEdges.push({ key: `h:${parentId}:${kidId}`, pairKey, from, to });
          hierarchyPairSet.set(pairKey, { parentId, kidId });
        }
      }

      const rawPairs = new Map();
      for (const p of posts) {
        for (const target of p.to ?? []) {
          if (!positions.has(p.from) || !positions.has(target) || p.from === target) continue;
          const a = p.from < target ? p.from : target;
          const b = p.from < target ? target : p.from;
          const pairKey = `${a}|${b}`;
          let entry = rawPairs.get(pairKey);
          if (!entry) {
            entry = { a, b, abCount: 0, baCount: 0, firstSender: p.from };
            rawPairs.set(pairKey, entry);
          }
          if (p.from === a) entry.abCount += 1;
          else entry.baCount += 1;
        }
      }

      const commPairKeys = new Set(rawPairs.keys());
      const commChannels = [];
      for (const [pairKey, entry] of rawPairs.entries()) {
        const isBidirectional = entry.abCount > 0 && entry.baCount > 0;
        let primaryName;
        let secondaryName;
        if (!isBidirectional) {
          primaryName = entry.abCount > 0 ? entry.a : entry.b;
          secondaryName = entry.abCount > 0 ? entry.b : entry.a;
        } else if (entry.a === 'coordinator') {
          primaryName = 'coordinator';
          secondaryName = entry.b;
        } else if (entry.b === 'coordinator') {
          primaryName = 'coordinator';
          secondaryName = entry.a;
        } else {
          const da = depthOf.get(entry.a) || 0;
          const db = depthOf.get(entry.b) || 0;
          if (da !== db) {
            primaryName = da < db ? entry.a : entry.b;
            secondaryName = da < db ? entry.b : entry.a;
          } else {
            primaryName = entry.firstSender;
            secondaryName = entry.firstSender === entry.a ? entry.b : entry.a;
          }
        }
        const hierInfo = hierarchyPairSet.get(pairKey);
        commChannels.push({
          key: pairKey,
          bidirectional: isBidirectional,
          from: positions.get(primaryName),
          to: positions.get(secondaryName),
          isHierarchy: Boolean(hierInfo),
          hierParent: hierInfo ? positions.get(hierInfo.parentId) : null,
          hierChild: hierInfo ? positions.get(hierInfo.kidId) : null,
        });
      }

      const width = Math.max(420, padX * 2 + rootUnits * pitchX);
      const height = Math.max(250, padY * 2 + maxDepth * pitchY);
      return {
        width,
        height,
        nodeW,
        nodeH,
        pitchX,
        positions,
        hierarchyEdges,
        commPairKeys,
        commChannels,
      };
    }

    function buildChannelPaths(ch, nodeW, nodeH, pitchX) {
      const halfGap = 2.8;

      if (ch.isHierarchy && ch.hierParent && ch.hierChild) {
        const px = ch.hierParent.x;
        const py = ch.hierParent.y + nodeH / 2;
        const cx = ch.hierChild.x;
        const cy = ch.hierChild.y - nodeH / 2;
        const midY = (py + cy) / 2;
        const dx = cx - px;
        const dirSign = dx >= 0 ? -1 : 1;
        const cubicStr = (sign, reverseDir) => {
          const ox = sign * halfGap;
          const oy = sign * dirSign * (Math.abs(dx) > 4 ? halfGap : 0);
          const p0x = px + ox;
          const p0y = py;
          const c1x = px + ox;
          const c1y = midY + oy;
          const c2x = cx + ox;
          const c2y = midY + oy;
          const p3x = cx + ox;
          const p3y = cy;
          return reverseDir
            ? `M ${p3x} ${p3y} C ${c2x} ${c2y}, ${c1x} ${c1y}, ${p0x} ${p0y}`
            : `M ${p0x} ${p0y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p3x} ${p3y}`;
        };
        const forwardDown = ch.from === ch.hierParent;
        if (!ch.bidirectional) {
          return { forwardD: cubicStr(0, !forwardDown), reverseD: null };
        }
        return {
          forwardD: cubicStr(1, !forwardDown),
          reverseD: cubicStr(-1, forwardDown),
        };
      }

      const sameRow = Math.abs(ch.from.y - ch.to.y) < 1;
      const distX = Math.abs(ch.from.x - ch.to.x);
      if (sameRow && distX <= pitchX + 10) {
        const leftToRight = ch.from.x < ch.to.x;
        const leftNode = leftToRight ? ch.from : ch.to;
        const rightNode = leftToRight ? ch.to : ch.from;
        const xLeft = leftNode.x + nodeW / 2 + 1;
        const xRight = rightNode.x - nodeW / 2 - 1;
        const bridgeStr = (oy, reverseDir) => {
          const y = leftNode.y + oy;
          return reverseDir
            ? `M ${xRight} ${y} L ${xLeft} ${y}`
            : `M ${xLeft} ${y} L ${xRight} ${y}`;
        };
        if (!ch.bidirectional) {
          return { forwardD: bridgeStr(0, !leftToRight), reverseD: null };
        }
        return {
          forwardD: bridgeStr(-halfGap, !leftToRight),
          reverseD: bridgeStr(halfGap, leftToRight),
        };
      }

      if (sameRow) {
        const leftToRight = ch.from.x < ch.to.x;
        const leftNode = leftToRight ? ch.from : ch.to;
        const rightNode = leftToRight ? ch.to : ch.from;
        const arcStr = (off, reverseDir) => {
          const sx = leftNode.x + 28 + off;
          const sy = leftNode.y + nodeH / 2 + 2;
          const ex = rightNode.x - 28 - off;
          const ey = rightNode.y + nodeH / 2 + 2;
          const cx = (sx + ex) / 2;
          const cy = leftNode.y + nodeH / 2 + 46 + off;
          return reverseDir
            ? `M ${ex} ${ey} Q ${cx} ${cy} ${sx} ${sy}`
            : `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`;
        };
        if (!ch.bidirectional) {
          return { forwardD: arcStr(0, !leftToRight), reverseD: null };
        }
        return {
          forwardD: arcStr(-halfGap, !leftToRight),
          reverseD: arcStr(halfGap, leftToRight),
        };
      }

      const dx = ch.to.x - ch.from.x;
      const dy = ch.to.y - ch.from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;
      const bend = Math.min(44, Math.max(22, dist * 0.14));
      const baseCx = (ch.from.x + ch.to.x) / 2 + nx * bend;
      const baseCy = (ch.from.y + ch.to.y) / 2 + ny * bend;
      const p0 = clipToRectEdge({ x: baseCx, y: baseCy }, ch.from, nodeW / 2 + 2, nodeH / 2 + 2);
      const p2 = clipToRectEdge({ x: baseCx, y: baseCy }, ch.to, nodeW / 2 + 2, nodeH / 2 + 2);
      const quadStr = (sign, reverseDir) => {
        const ox = sign * halfGap * nx;
        const oy = sign * halfGap * ny;
        const sx = p0.x + ox;
        const sy = p0.y + oy;
        const cx = baseCx + ox;
        const cy = baseCy + oy;
        const ex = p2.x + ox;
        const ey = p2.y + oy;
        return reverseDir
          ? `M ${ex} ${ey} Q ${cx} ${cy} ${sx} ${sy}`
          : `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`;
      };
      if (!ch.bidirectional) {
        return { forwardD: quadStr(0, false), reverseD: null };
      }
      return {
        forwardD: quadStr(-1, false),
        reverseD: quadStr(1, true),
      };
    }

    function SwarmGraphCanvas({ swarm, t }) {
      const reactMod = typeof require === 'function' ? require('react') : null;
      const useHookState = typeof reactMod?.useState === 'function' ? reactMod.useState : useState;
      const useHookRef = typeof reactMod?.useRef === 'function' ? reactMod.useRef : (init) => ({ current: init });
      const useHookEffect = typeof reactMod?.useEffect === 'function' ? reactMod.useEffect : () => {};

      const [view, setView] = useHookState({ scale: 1, tx: 0, ty: 0 });
      const [dragging, setDragging] = useHookState(false);
      const stageRef = useHookRef(null);
      const svgRef = useHookRef(null);
      const dragRef = useHookRef(null);

      const layout = computeSwarmGraphLayout(swarm, t);
      const { width, height, nodeW, nodeH, pitchX, positions, hierarchyEdges, commPairKeys, commChannels } = layout;

      const clampScale = (s) => Math.max(0.35, Math.min(2.4, s));

      const zoomAtSvgPoint = (factor, ux, uy) => {
        setView((prev) => {
          const nextScale = clampScale(prev.scale * factor);
          const ratio = nextScale / prev.scale;
          return {
            scale: nextScale,
            tx: ux - (ux - prev.tx) * ratio,
            ty: uy - (uy - prev.ty) * ratio,
          };
        });
      };

      const zoomBy = (factor) => zoomAtSvgPoint(factor, width / 2, height / 2);
      const resetView = () => setView({ scale: 1, tx: 0, ty: 0 });

      useHookEffect(() => {
        const el = stageRef.current;
        if (!el || typeof el.addEventListener !== 'function') return undefined;
        const onWheel = (e) => {
          e.preventDefault();
          const svgEl = svgRef.current;
          const rect = svgEl && typeof svgEl.getBoundingClientRect === 'function'
            ? svgEl.getBoundingClientRect()
            : { left: 0, top: 0, width, height };
          const renderScale = rect.width > 0 && rect.height > 0
            ? Math.min(rect.width / width, rect.height / height)
            : 1;
          const offsetX = (rect.width - width * renderScale) / 2;
          const offsetY = (rect.height - height * renderScale) / 2;
          const ux = renderScale > 0 ? (e.clientX - rect.left - offsetX) / renderScale : width / 2;
          const uy = renderScale > 0 ? (e.clientY - rect.top - offsetY) / renderScale : height / 2;
          const factor = Math.exp(-e.deltaY * 0.0014);
          zoomAtSvgPoint(factor, ux, uy);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
      }, [width, height]);

      useHookEffect(() => {
        if (!dragging || typeof window === 'undefined') return undefined;
        const onMouseMove = (e) => {
          const state = dragRef.current;
          if (!state) return;
          const dx = (e.clientX - state.startX) / state.renderScale;
          const dy = (e.clientY - state.startY) / state.renderScale;
          setView((prev) => ({ ...prev, tx: state.startTx + dx, ty: state.startTy + dy }));
        };
        const onMouseUp = () => {
          dragRef.current = null;
          setDragging(false);
        };
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        return () => {
          window.removeEventListener('mousemove', onMouseMove);
          window.removeEventListener('mouseup', onMouseUp);
        };
      }, [dragging]);

      const handleMouseDown = (e) => {
        if (e.button !== 0) return;
        if (e.target && typeof e.target.closest === 'function' && e.target.closest('.antigravity-swarm-graph-tools')) return;
        const svgEl = svgRef.current;
        const rect = svgEl && typeof svgEl.getBoundingClientRect === 'function'
          ? svgEl.getBoundingClientRect()
          : { width, height };
        const renderScale = rect.width > 0 && rect.height > 0
          ? Math.min(rect.width / width, rect.height / height)
          : 1;
        dragRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          startTx: view.tx,
          startTy: view.ty,
          renderScale: renderScale || 1,
        };
        setDragging(true);
      };

      const stateColors = { working: '#10b981', waiting: '#3b82f6', stopped: '#6b7280', killed: '#9ca3af' };

      const renderCommLane = (laneKey, d, color) => h('g', { key: laneKey },
        h('path', {
          d,
          fill: 'none',
          stroke: color,
          strokeOpacity: 0.42,
          strokeWidth: 1.35,
          strokeDasharray: '4 4',
        }),
        h('path', {
          d,
          className: 'antigravity-swarm-flow-dots',
          fill: 'none',
          stroke: color,
          strokeOpacity: 0.95,
          strokeWidth: 3.2,
          strokeLinecap: 'round',
          strokeDasharray: '0.1 35.9',
        }));

      return h('div', {
        ref: stageRef,
        className: 'antigravity-swarm-graph-stage',
        'data-dragging': dragging ? 'true' : undefined,
        onMouseDown: handleMouseDown,
      },
      h('div', { className: 'antigravity-swarm-graph-tools' },
        h('button', {
          type: 'button',
          className: 'antigravity-swarm-graph-btn',
          'aria-label': t('zoomOut'),
          title: t('zoomOut'),
          onClick: () => zoomBy(0.8),
        }, '−'),
        h('button', {
          type: 'button',
          className: 'antigravity-swarm-graph-btn',
          'aria-label': t('resetView'),
          title: t('resetView'),
          onClick: resetView,
        }, `${Math.round(view.scale * 100)}%`),
        h('button', {
          type: 'button',
          className: 'antigravity-swarm-graph-btn',
          'aria-label': t('zoomIn'),
          title: t('zoomIn'),
          onClick: () => zoomBy(1.25),
        }, '+')),
      h('svg', {
        ref: svgRef,
        viewBox: `0 0 ${width} ${height}`,
        width: '100%',
        height: '100%',
        style: { display: 'block', minHeight: '360px' },
        role: 'img',
        'aria-label': t('graph'),
      },
      h('g', { transform: `translate(${view.tx} ${view.ty}) scale(${view.scale})` },
        hierarchyEdges
          .filter((e) => !commPairKeys.has(e.pairKey))
          .map((e) => {
            const x1 = e.from.x;
            const y1 = e.from.y + nodeH / 2;
            const x2 = e.to.x;
            const y2 = e.to.y - nodeH / 2;
            const midY = (y1 + y2) / 2;
            return h('path', {
              key: e.key,
              d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
              fill: 'none',
              stroke: 'currentColor',
              strokeOpacity: 0.24,
              strokeWidth: 1.5,
            });
          }),
        commChannels.map((ch) => {
          const { forwardD, reverseD } = buildChannelPaths(ch, nodeW, nodeH, pitchX);
          return ch.bidirectional
            ? h('g', { key: ch.key, 'data-comm-mode': 'bidirectional' },
              renderCommLane('fwd', forwardD, '#8b5cf6'),
              renderCommLane('rev', reverseD, '#10b981'))
            : h('g', { key: ch.key, 'data-comm-mode': 'unidirectional' },
              renderCommLane('u', forwardD, '#8b5cf6'));
        }),
        [...positions.entries()].map(([name, node]) => {
          const color = stateColors[node.state] || '#6b7280';
          const dotState = node.isRoot ? (swarm?.enabled ? 'working' : 'stopped') : node.state;
          const dotColor = node.isRoot ? '#8b5cf6' : color;
          const hasPulse = dotState === 'working' || dotState === 'waiting';
          const x = node.x - nodeW / 2;
          const y = node.y - nodeH / 2;
          const labelText = String(node.label || '').slice(0, 18);
          const subText = String(node.sub || '').slice(0, 22);
          return h('g', { key: name, opacity: node.state === 'killed' ? 0.52 : 1 },
            h('rect', {
              x,
              y,
              width: nodeW,
              height: nodeH,
              rx: 10,
              fill: 'var(--dsw-alias-bg-base, #ffffff)',
              stroke: node.isRoot ? '#8b5cf6' : color,
              strokeWidth: node.isRoot ? 1.8 : 1.35,
              strokeDasharray: node.state === 'killed' ? '3 2' : undefined,
            }),
            hasPulse && h('circle', {
              className: 'antigravity-swarm-svg-halo',
              'data-state': dotState,
              cx: x + 13,
              cy: node.y - 7,
              r: 3.8,
              fill: dotColor,
            }),
            h('circle', {
              className: hasPulse ? 'antigravity-swarm-svg-dot' : undefined,
              'data-state': dotState,
              cx: x + 13,
              cy: node.y - 7,
              r: 3.8,
              fill: dotColor,
            }),
            h('text', {
              x: x + 22,
              y: node.y - 3,
              fontSize: 11.5,
              fontWeight: 600,
              fill: 'currentColor',
              textAnchor: 'start',
            }, labelText),
            h('text', {
              x: x + 10,
              y: node.y + 13,
              fontSize: 9.5,
              opacity: 0.65,
              fill: 'currentColor',
              textAnchor: 'start',
            }, subText));
        }))),
      h('div', { className: 'antigravity-swarm-graph-legend' },
        h('span', { className: 'antigravity-swarm-legend-item' },
          h('span', { className: 'antigravity-swarm-state-dot', 'data-state': 'working' }),
          t('stateWorking')),
        h('span', { className: 'antigravity-swarm-legend-item' },
          h('span', { className: 'antigravity-swarm-state-dot', 'data-state': 'waiting' }),
          t('stateWaiting')),
        h('span', { className: 'antigravity-swarm-legend-item' },
          h('span', { className: 'antigravity-swarm-state-dot', 'data-state': 'killed' }),
          t('stateKilled')),
        h('span', { className: 'antigravity-swarm-legend-item' },
          h('svg', { width: 18, height: 8, viewBox: '0 0 18 8', 'aria-hidden': true },
            h('line', { x1: 1, y1: 4, x2: 17, y2: 4, stroke: '#8b5cf6', strokeWidth: 1.5, strokeDasharray: '3 2' })),
          t('oneWayEdge')),
        h('span', { className: 'antigravity-swarm-legend-item' },
          h('svg', { width: 18, height: 10, viewBox: '0 0 18 10', 'aria-hidden': true },
            h('line', { x1: 1, y1: 3, x2: 17, y2: 3, stroke: '#8b5cf6', strokeWidth: 1.4, strokeDasharray: '3 2' }),
            h('line', { x1: 1, y1: 7, x2: 17, y2: 7, stroke: '#10b981', strokeWidth: 1.4, strokeDasharray: '3 2' })),
          t('twoWayEdge'))));
    }

    function SwarmTabTitle({ t }) {
      return [
        h('svg', {
          key: 'icon',
          viewBox: '0 0 16 16',
          width: 15,
          height: 15,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.35,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          focusable: 'false',
          style: { flex: 'none', display: 'block' },
        }, h('path', { d: toolIcons.swarm })),
        h('span', { key: 'label', style: { paddingRight: '30px' } }, t('tabTitle')),
      ];
    }

    function createSwarmPanel(getRemoteRunner) {
      return function SwarmPanel({ sessionId, useProjection, t }) {
        const swarm = typeof useProjection === 'function' ? useProjection('antigravitySwarm') : null;
        const orch = typeof useProjection === 'function' ? useProjection('antigravityOrchestrator') : null;
        const [activeTab, setActiveTab] = useState('board');
        const [killing, setKilling] = useState(null);
        const [expandedPosts, setExpandedPosts] = useState({});
        const [expandedMembers, setExpandedMembers] = useState({});

        const runRemoteCommand = typeof getRemoteRunner === 'function' ? getRemoteRunner() : null;
        const members = Object.values(swarm?.members ?? {});
        const posts = Array.isArray(swarm?.posts) ? swarm.posts : [];
        const approvals = Array.isArray(swarm?.approvals) ? swarm.approvals : [];

        const latestLiveByAuthor = new Map();
        for (const [idx, p] of posts.entries()) {
          if (!p || p.kind === 'brief' || p.kind === 'system') continue;
          latestLiveByAuthor.set(p.from, { post: p, seq: idx + 1 });
        }

        const orderedMembers = [...members].reverse();

        const handleKill = async (workerName) => {
          if (!runRemoteCommand || !sessionId || killing) return;
          setKilling(workerName);
          try {
            await runRemoteCommand(sessionId, `/swarm kill ${workerName}`);
          } finally {
            setKilling(null);
          }
        };

        const togglePost = (postId) => {
          setExpandedPosts((prev) => ({ ...(prev || {}), [postId]: !(prev && prev[postId]) }));
        };

        const allPostsExpanded = posts.length > 0 && posts.every((p) => !!(expandedPosts && expandedPosts[p.id]));
        const toggleAllPosts = () => {
          if (allPostsExpanded) {
            setExpandedPosts({});
            return;
          }
          const next = {};
          for (const p of posts) next[p.id] = true;
          setExpandedPosts(next);
        };

        const toggleMemberLive = (memberName) => {
          setExpandedMembers((prev) => ({ ...(prev || {}), [memberName]: !(prev && prev[memberName]) }));
        };

        const renderLiveDisclosure = (key, liveInfo) => {
          if (!liveInfo) return null;
          const isOpen = !!(expandedMembers && expandedMembers[key]);
          const preview = getPostPreview(liveInfo.post.body);
          return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
            h('button', {
              type: 'button',
              className: 'antigravity-swarm-live-btn',
              'aria-expanded': isOpen ? 'true' : 'false',
              onClick: () => toggleMemberLive(key),
            },
            h('span', null, isOpen ? '▾' : '▸'),
            h('span', { style: { fontWeight: 600 } }, `#${liveInfo.seq}`),
            h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
              `${t('latestInput')}: ${preview}`)),
            isOpen && h('div', { className: 'antigravity-swarm-live-box' }, liveInfo.post.body));
        };

        const bodyStyle = activeTab === 'graph'
          ? { overflow: 'hidden', padding: '10px 12px', display: 'flex', flexDirection: 'column' }
          : undefined;

        return h('div', { className: 'antigravity-swarm-panel' },
          h('style', null, orchStyles),
          h('div', { className: 'antigravity-swarm-head' },
            h('div', { className: 'antigravity-swarm-title-row' },
              h('span', { className: 'antigravity-swarm-title' }, swarm?.title || t('panelTitle')),
              h('span', { className: 'antigravity-swarm-badge' },
                h('span', { className: 'antigravity-swarm-dot', 'aria-hidden': true }),
                swarm?.enabled ? t('on') : t('off'))),
            (swarm?.defaultWorktree || orch?.enabled) && h('div', { className: 'antigravity-swarm-stats' },
              swarm?.defaultWorktree && h('span', { className: 'antigravity-swarm-chip' }, t('worktree')),
              orch?.enabled && h('span', { className: 'antigravity-swarm-chip' }, `${t('orchestratorLabel')}: ${orch.phase}`))),
          h('div', { className: 'antigravity-swarm-tabs', role: 'tablist' },
            ['board', 'members', 'graph'].map((tabKey) => h('button', {
              key: tabKey,
              type: 'button',
              role: 'tab',
              className: 'antigravity-swarm-tab',
              'data-active': activeTab === tabKey ? 'true' : undefined,
              onClick: () => setActiveTab(tabKey),
            }, tabKey === 'members' ? t('roster') : t(tabKey)))),
          h('div', { className: 'antigravity-swarm-body', style: bodyStyle },
            !swarm?.enabled && posts.length === 0 && members.length === 0
              ? h('div', { className: 'antigravity-swarm-empty' }, t('emptySwarm'))
              : activeTab === 'board'
                ? (posts.length === 0
                  ? h('div', { className: 'antigravity-swarm-empty' }, t('emptyBoard'))
                  : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 } },
                    h('div', { className: 'antigravity-swarm-toolbar' },
                      h('span', null, `${posts.length} ${t('posts')}`),
                      h('button', {
                        type: 'button',
                        className: 'antigravity-swarm-link-btn',
                        onClick: toggleAllPosts,
                      }, allPostsExpanded ? t('collapseAll') : t('expandAll'))),
                    h('div', { className: 'antigravity-swarm-feed' },
                      posts.map((p, idx) => {
                        const seq = idx + 1;
                        const isExpanded = !!(expandedPosts && expandedPosts[p.id]);
                        const align = getPostAlignment(p);
                        const preview = getPostPreview(p.body);
                        const targetsText = p.to?.length ? `→ ${p.to.map((r) => `@${r}`).join(', ')}` : '';
                        return h('div', {
                          key: p.id,
                          className: 'antigravity-swarm-msg-card',
                          'data-align': align,
                          'data-expanded': isExpanded ? 'true' : undefined,
                        },
                        h('button', {
                          type: 'button',
                          className: 'antigravity-swarm-msg-trigger',
                          'aria-expanded': isExpanded ? 'true' : 'false',
                          onClick: () => togglePost(p.id),
                        },
                        h('div', { className: 'antigravity-swarm-msg-top' },
                          h('span', { className: 'antigravity-swarm-msg-meta' },
                            h('span', { className: 'antigravity-swarm-seq' }, `#${seq}`),
                            h('span', { className: 'antigravity-swarm-kind', 'data-kind': p.kind || 'post' },
                              getPostKindLabel(p.kind, t)),
                            h('span', { className: 'antigravity-swarm-author' }, `@${p.from}`),
                            targetsText && h('span', { className: 'antigravity-swarm-target' }, targetsText)),
                          h('span', { className: 'antigravity-swarm-right-meta' },
                            h('span', { className: 'antigravity-swarm-time' }, formatTimestamp(p.ts)),
                            h('span', { className: 'antigravity-swarm-chevron', 'aria-hidden': true }, '▸'))),
                        !isExpanded && preview && h('div', { className: 'antigravity-swarm-preview' }, preview)),
                        isExpanded && h('div', { className: 'antigravity-swarm-msg-body' },
                          h('div', { className: 'antigravity-swarm-msg' }, p.body)));
                      }))))
                : activeTab === 'members'
                  ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 } },
                    h('div', { className: 'antigravity-swarm-list' },
                      orderedMembers.map((m) => h('div', { key: m.name, className: 'antigravity-swarm-row' },
                        h('div', { className: 'antigravity-swarm-row-main' },
                          h('span', { className: 'antigravity-swarm-row-left' },
                            h('span', { className: 'antigravity-swarm-state-dot', 'data-state': m.state }),
                            h('span', { className: 'antigravity-swarm-author' }, `@${m.name}`),
                            h('span', { className: 'antigravity-orch-pill' }, getMemberStateLabel(m.state, t))),
                          h('span', { className: 'antigravity-swarm-row-actions' },
                            m.state !== 'killed' && runRemoteCommand && sessionId && h('button', {
                              type: 'button',
                              className: 'antigravity-swarm-kill-btn',
                              disabled: killing === m.name,
                              onClick: () => handleKill(m.name),
                            }, t('kill')))),
                        h('div', { className: 'antigravity-swarm-sub' },
                          `${formatShortRoute(m.model)} · ${m.workspace}${m.worktreeBranch ? ` (${m.worktreeBranch})` : ''} · @${m.parent}`),
                        renderLiveDisclosure(m.name, latestLiveByAuthor.get(m.name)))),
                      h('div', { key: 'coordinator', className: 'antigravity-swarm-row' },
                        h('div', { className: 'antigravity-swarm-row-main' },
                          h('span', { className: 'antigravity-swarm-row-left' },
                            h('span', { className: 'antigravity-swarm-state-dot', 'data-state': 'working' }),
                            h('span', { className: 'antigravity-swarm-author' }, `@${t('coordinator')}`),
                            h('span', { className: 'antigravity-orch-pill' }, t('rootRole')))),
                        renderLiveDisclosure('coordinator', latestLiveByAuthor.get('coordinator')))),
                    approvals.length > 0 && h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                      h('div', { style: { fontWeight: 600, fontSize: '12px', padding: '0 4px' } }, t('approvalsTitle')),
                      h('div', { className: 'antigravity-swarm-list' },
                        approvals.map((a) => h('div', { key: a.id, className: 'antigravity-swarm-row' },
                          h('div', { className: 'antigravity-swarm-row-main' },
                            h('span', { className: 'antigravity-swarm-row-left' },
                              h('span', { className: 'antigravity-swarm-author' }, `@${a.worker} · ${a.toolName}`)),
                            h('span', { className: 'antigravity-orch-pill' }, a.status)),
                          a.reason && h('div', { className: 'antigravity-swarm-sub' }, a.reason))))))
                  : h(SwarmGraphCanvas, { swarm, t })));
      };
    }

    function OrchestratorCommandCard({ node, t }) {
      const outcome = node?.outcome ?? null;
      const text = typeof outcome?.text === 'string' ? outcome.text : '';
      const isError = outcome?.kind === 'error';
      const isRunning = outcome === null;
      const state = isRunning ? 'running' : isError ? 'error' : 'ok';
      const args = typeof node?.args === 'string' && node.args.trim() ? ` ${node.args.trim()}` : '';
      const summary = isRunning ? t('running') : (firstLine(text) || (isError ? t('error') : t('ok')));
      const hasBody = text.includes('\n');
      const [expanded, setExpanded] = useState(() => Boolean(isError && hasBody));

      useEffect(() => {
        if (isError && hasBody) setExpanded(true);
      }, [isError, hasBody]);

      return h('div', { className: 'antigravity-orch-cmd', 'data-state': state },
        h('style', null, orchStyles),
        h('button', {
          type: 'button',
          className: 'antigravity-orch-cmd-head',
          'data-expandable': hasBody ? 'true' : 'false',
          'aria-expanded': hasBody ? expanded : undefined,
          onClick: hasBody ? () => setExpanded((prev) => !prev) : undefined,
        },
        h('span', { className: 'antigravity-orch-cmd-name' }, `/${node?.name || 'orchestrator'}${args}`),
        h('span', { className: 'antigravity-orch-dot', 'aria-hidden': true }),
        h('span', { className: 'antigravity-orch-cmd-summary', title: summary }, summary)),
        expanded && hasBody && h('pre', { className: 'antigravity-orch-pre' }, text));
    }

    function OrchestratorMenuIcon({ size = 14 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: '#3b82f6',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
        style: { display: 'block', flex: 'none' },
      }, h('path', { d: 'M3 5.5h8.5 M9 3l2.5 2.5L9 8 M13 10.5H4.5 M7 8l-2.5 2.5L7 13' }));
    }

    function SwarmMenuIcon({ size = 14 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: '#8b5cf6',
        strokeWidth: 1.45,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
        style: { display: 'block', flex: 'none' },
      }, h('path', { d: toolIcons.swarm }));
    }

    return {
      inject: ['slots', 'locale', 'uiConversation'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(kind, { en, zh }), 'antigravity: steps locale');
        ctx.effect(() => ctx.uiConversation.events.register(stepsDefinition), 'antigravity: steps in each turn');
        ctx.slots.inject(slot, () => ctx.slots.register({
          name: slot, key: kind, locale: kind,
        }, StepsList));
        ctx.effect(() => ctx.locale.register(toolLocale, { en: toolEn, zh: toolZh }), 'antigravity: tool row locale');
        ctx.slots.inject(toolSlot, function* () {
          for (const key of Object.keys(toolIcons)) {
            yield ctx.slots.register({ name: toolSlot, key, locale: toolLocale }, ToolCallRow);
          }
        });

        const availableCache = new Map();
        const recordCommandFeedback = (sessionId, cmdName, result) => {
          if (!sessionId) return;
          const payload = {
            kind: result?.kind === 'error' ? 'error' : 'success',
            text: typeof result?.text === 'string' ? result.text : '',
          };
          if (cmdName === 'orchestrator') orchOutputStore.set(sessionId, payload);
          else if (cmdName === 'swarm') swarmOutputStore.set(sessionId, payload);
        };

        let runRemoteCommand = null;
        if (typeof ctx.inject === 'function') {
          ctx.inject(['remote', 'remote.commands'], (rCtx) => {
            const commandsRemote = rCtx.remote?.commands;
            runRemoteCommand = commandsRemote ? (sid, line) => commandsRemote.execute(sid, line, []) : null;
            if (typeof rCtx.remote?.$on === 'function') {
              rCtx.remote.$on('agent-preset/selected', (sid) => {
                if (typeof sid === 'string') availableCache.delete(sid);
              });
            }
            rCtx.effect?.(() => () => { runRemoteCommand = null; }, 'antigravity: remote commands');
          });
        }

        const runAntigravityCommand = async (sessionId, line, opts = {}) => {
          const recordOutput = Boolean(opts?.recordOutput);
          if (typeof fetch === 'function') {
            try {
              const response = await fetch('api/dsh-antigravity/command', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ sessionId, line }),
                ...(opts?.signal ? { signal: opts.signal } : {}),
              });
              if (response.status === 404 && runRemoteCommand) {
                return runRemoteCommand(sessionId, line);
              }
              const data = await response.json().catch(() => null);
              if (!response.ok || !data || data.ok !== true) {
                const msg = data?.error?.message || `HTTP ${response.status}`;
                if (recordOutput) {
                  const cmdName = String(line || '').trim().split(/\s+/u)[0].slice(1).toLowerCase();
                  recordCommandFeedback(sessionId, cmdName, { kind: 'error', text: msg });
                }
                return { ok: false, error: data?.error ?? { code: 'antigravity/http', message: msg } };
              }
              const exec = data.value;
              if (recordOutput && exec?.result) {
                recordCommandFeedback(sessionId, exec.name, exec.result);
              }
              return { ok: true, value: { result: exec?.result } };
            } catch (error) {
              const isRelativeUrlErr = error instanceof TypeError && /parse URL|Invalid URL/i.test(error.message);
              if (isRelativeUrlErr && runRemoteCommand) {
                return runRemoteCommand(sessionId, line);
              }
              throw error;
            }
          }
          if (runRemoteCommand) return runRemoteCommand(sessionId, line);
          return { ok: false, error: { code: 'antigravity/unavailable', message: 'Command runner unavailable.' } };
        };

        let sidebarController = null;
        const openSwarmTab = (sessionId) => {
          if (!sidebarController || !sessionId) return;
          if (typeof sidebarController.openTabIn === 'function') {
            sidebarController.openTabIn(sessionId, SWARM_TAB_KIND);
          } else if (typeof sidebarController.openTab === 'function') {
            sidebarController.openTab(SWARM_TAB_KIND);
          }
          if (typeof sidebarController.isExpanded === 'function' && !sidebarController.isExpanded()) {
            sidebarController.toggleExpanded?.();
          }
        };

        const offCommandExecuted = typeof ctx.on === 'function'
          ? ctx.on('command/executed', (sessionId, name, result) => {
            recordCommandFeedback(sessionId, name, result);
          })
          : undefined;
        const offConnReset = typeof ctx.on === 'function'
          ? ctx.on('connection/reset', () => {
            availableCache.clear();
          })
          : undefined;
        ctx.effect(() => () => {
          if (typeof offCommandExecuted === 'function') offCommandExecuted();
          if (typeof offConnReset === 'function') offConnReset();
          availableCache.clear();
          orchOutputStore.clearAll();
          swarmOutputStore.clearAll();
        }, 'antigravity: command feedback cleanup');

        ctx.effect(() => ctx.locale.register(orchLocale, { en: orchEn, zh: orchZh }), 'antigravity: orchestrator locale');
        ctx.effect(() => ctx.locale.register(swarmLocale, { en: swarmEn, zh: swarmZh }), 'antigravity: swarm locale');

        const getRunner = () => runAntigravityCommand;
        const OrchestratorDock = createOrchestratorDock(getRunner);
        const SwarmDock = createSwarmDock(getRunner, openSwarmTab);
        const SwarmPanel = createSwarmPanel(getRunner);

        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock', id: 'antigravity-orchestrator', order: 15, locale: orchLocale,
        }, OrchestratorDock));
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock', id: 'antigravity-swarm', order: 16, locale: swarmLocale,
        }, SwarmDock));
        ctx.slots.inject('conversation.chat.commandview', () => ctx.slots.register({
          name: 'conversation.chat.commandview', key: 'orchestrator', locale: orchLocale,
        }, OrchestratorCommandCard));
        ctx.slots.inject('conversation.chat.commandview', () => ctx.slots.register({
          name: 'conversation.chat.commandview', key: 'swarm', locale: swarmLocale,
        }, OrchestratorCommandCard));

        if (typeof ctx.inject === 'function') {
          ctx.inject(['inputTriggers'], (tCtx) => {
            const inputTriggers = tCtx.inputTriggers ?? tCtx.get?.('inputTriggers');
            if (!inputTriggers || typeof inputTriggers.registerSource !== 'function') return undefined;

            const tOrch = typeof ctx.locale?.bind === 'function' ? ctx.locale.bind(orchLocale) : (k) => k;
            const tSwarm = typeof ctx.locale?.bind === 'function' ? ctx.locale.bind(swarmLocale) : (k) => k;

            const COMMAND_HINTS = {
              orchestrator: '[on|off|status|models|set|config|phase]',
              swarm: '[on|off|status|title|config|board|kill]',
            };

            const fetchAvailable = async (sessionId, signal, refresh = false) => {
              const sid = typeof sessionId === 'string' ? sessionId : '';
              if (!refresh && sid && availableCache.has(sid)) return availableCache.get(sid);
              if (!sid || typeof fetch !== 'function') {
                return new Set(['orchestrator', 'swarm']);
              }
              try {
                const response = await fetch('api/dsh-antigravity/commands', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ sessionId: sid }),
                  ...(signal ? { signal } : {}),
                });
                if (!response.ok) return new Set(['orchestrator', 'swarm']);
                const payload = await response.json().catch(() => null);
                const list = payload?.ok === true && Array.isArray(payload?.value?.commands)
                  ? payload.value.commands
                  : null;
                if (!list) return new Set(['orchestrator', 'swarm']);
                const names = new Set(list.map((c) => c?.name).filter(Boolean));
                availableCache.set(sid, names);
                return names;
              } catch (error) {
                const isRelativeUrlErr = error instanceof TypeError && /parse URL|Invalid URL/i.test(error.message);
                if (isRelativeUrlErr) return new Set(['orchestrator', 'swarm']);
                return new Set(['orchestrator', 'swarm']);
              }
            };

            const makeClaim = (session, cmdName) => ({
              name: cmdName,
              token: `/${cmdName} `,
              hint: COMMAND_HINTS[cmdName],
              submit: async (args) => {
                const suffix = typeof args === 'string' ? args : '';
                const line = `/${cmdName}${suffix ? ` ${suffix}` : ''}`;
                const res = await runAntigravityCommand(session?.sessionId, line, { recordOutput: true });
                if (res && res.ok === false) {
                  return { kind: 'error', text: res.error?.message || 'Command failed' };
                }
                return { kind: 'success' };
              },
            });

            tCtx.effect?.(() => inputTriggers.registerSource({
              trigger: '/',
              name: 'antigravity',
              order: 2,
              warm: (session) => {
                fetchAvailable(session?.sessionId, undefined, true).catch(() => {});
              },
              candidates: async (session, req) => {
                if (req?.position !== 'leading') return [];
                const avail = await fetchAvailable(session?.sessionId, req?.signal, true);
                const allItems = [];
                if (avail.has('orchestrator')) {
                  allItems.push({
                    name: 'orchestrator',
                    label: tOrch('cmdLabel'),
                    icon: OrchestratorMenuIcon,
                    section: tOrch('cmdSection'),
                    description: tOrch('cmdDesc'),
                    hint: COMMAND_HINTS.orchestrator,
                  });
                }
                if (avail.has('swarm')) {
                  allItems.push({
                    name: 'swarm',
                    label: tSwarm('cmdLabel'),
                    icon: SwarmMenuIcon,
                    section: tSwarm('cmdSection'),
                    description: tSwarm('cmdDesc'),
                    hint: COMMAND_HINTS.swarm,
                  });
                }
                const q = typeof req?.query === 'string' ? req.query.trim().toLowerCase() : '';
                if (!q) return allItems;
                return allItems.filter((item) => item.name.includes(q) || item.label.toLowerCase().includes(q));
              },
              onPick: (pick) => ({
                claim: makeClaim(pick.session, pick.candidate.name),
              }),
              matchSpace: (session, token) => {
                const cmdName = token === '/orchestrator' ? 'orchestrator' : token === '/swarm' ? 'swarm' : null;
                if (!cmdName) return undefined;
                const cached = session?.sessionId ? availableCache.get(session.sessionId) : undefined;
                if (cached && !cached.has(cmdName)) return undefined;
                return { claim: makeClaim(session, cmdName) };
              },
              matchClaim: async (session, token, signal) => {
                const cmdName = token === '/orchestrator' ? 'orchestrator' : token === '/swarm' ? 'swarm' : null;
                if (!cmdName) return undefined;
                const avail = await fetchAvailable(session?.sessionId, signal, true);
                if (!avail.has(cmdName)) return undefined;
                return makeClaim(session, cmdName);
              },
              matchEnter: async (session, line, signal) => {
                const trimmed = typeof line === 'string' ? line.trim() : '';
                if (!trimmed.startsWith('/')) return undefined;
                const ws = trimmed.search(/\s/u);
                const token = ws === -1 ? trimmed : trimmed.slice(0, ws);
                const cmdName = token.slice(1).toLowerCase();
                if (cmdName !== 'orchestrator' && cmdName !== 'swarm') return undefined;
                const avail = await fetchAvailable(session?.sessionId, signal, true);
                if (!avail.has(cmdName)) return undefined;
                return { claim: makeClaim(session, cmdName) };
              },
            }), 'antigravity: slash menu source');
            return undefined;
          });

          ctx.inject(['sidebarRight', 'sidebarRightTabs'], (sCtx) => {
            sidebarController = sCtx.sidebarRight;
            const tSwarm = typeof ctx.locale?.bind === 'function' ? ctx.locale.bind(swarmLocale) : (k) => k;
            const disposeType = sCtx.sidebarRightTabs.register({
              id: SWARM_TAB_ID,
              kind: SWARM_TAB_KIND,
              title: () => tSwarm('tabTitle'),
            });
            const disposeBody = ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
              name: 'sidebar.right.pane.tab', key: SWARM_TAB_ID, locale: swarmLocale,
            }, SwarmPanel));
            const disposeTitle = ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
              name: 'sidebar.right.pane.tab.title', key: SWARM_TAB_ID, locale: swarmLocale,
            }, SwarmTabTitle));
            sCtx.effect?.(() => () => {
              if (typeof disposeType === 'function') disposeType();
              if (typeof disposeBody === 'function') disposeBody();
              if (typeof disposeTitle === 'function') disposeTitle();
              sidebarController = null;
            }, 'antigravity: swarm sidebar tab');
          });
        }
      },
    };
  },
});
