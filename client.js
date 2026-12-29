window.__ModuleLoader__.load({
  id: 'dsh-antigravity-preset',
  factory(require) {
    const { createElement: h, useState, useEffect, useRef } = require('react');
    let cachedCreatePortal;
    function getCreatePortal() {
      if (cachedCreatePortal !== undefined) return cachedCreatePortal;
      if (typeof document === 'undefined') {
        cachedCreatePortal = null;
        return null;
      }
      try {
        const reactDom = require('react-dom');
        cachedCreatePortal = typeof reactDom?.createPortal === 'function' ? reactDom.createPortal : null;
      } catch {
        cachedCreatePortal = null;
      }
      return cachedCreatePortal;
    }
    const kind = 'antigravity-steps';
    const slot = 'conversation.chat.node';
    const toolSlot = 'tool.call.toolview';
    const toolLocale = 'antigravity-tool-rows';
    const toolEn = {
      read_file: 'Read file', write_file: 'Write file', edit_file: 'Edit file',
      run_command: 'Run command', update_steps: 'Update steps',
      search_transcript: 'Search transcript', read_transcript: 'Read transcript',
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
      search_transcript: '检索会话原文', read_transcript: '读取会话原文',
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
      search_transcript: 'M2.5 3.5h8 M2.5 6.8h5.5 M2.5 10.1h4.5 M10.5 7.5a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 1 0 0-5.6z M12.5 12.1 14.3 13.9',
      read_transcript: 'M8 4.2C6.4 2.9 4.1 2.6 1.5 3.4v9C4 11.6 6.3 12 8 13.2c1.7-1.2 4-1.6 6.5-.8v-9C11.9 2.6 9.6 2.9 8 4.2v9',
      orchestrator_handoff_to_executor: 'M2.5 8h8.5 M8 4.5 11.5 8 8 11.5 M13.5 3.5v9',
      orchestrator_request_replan: 'M13.5 8H5 M8 4.5 4.5 8 8 11.5 M2.5 3.5v9',
      swarm: 'M8 3.2a1.7 1.7 0 1 0 0 3.4a1.7 1.7 0 1 0 0-3.4z M3.6 10.2a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2z M12.4 10.2a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2z M7.1 6.4 4.5 10.4 M8.9 6.4 11.5 10.4 M5.2 11.8h5.6',
      swarm_post: 'M2.5 3.5h11a1 1 0 0 1 1 1v6.2a1 1 0 0 1-1 1H6.6L3.5 14v-2.3h-1a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z M5 6.8h6 M5 9.2h4',
    };
    const en = {
      title: 'Steps', pending: 'Not started', in_progress: 'In progress',
      paused: 'In progress when the turn ended', done: 'Done', skipped: 'Skipped', failed: 'Failed',
      expand: 'Expand steps', collapse: 'Collapse steps',
    };
    const zh = {
      title: '步骤', pending: '未开始', in_progress: '进行中',
      paused: '本轮结束时仍在进行中', done: '已完成', skipped: '已跳过', failed: '失败',
      expand: '展开步骤列表', collapse: '收起步骤列表',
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
.antigravity-steps-pill { display:inline-flex; align-items:center; gap:6px; margin:0; padding:3px 9px 3px 8px; border:1px solid transparent; border-radius:8px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); color:var(--dsw-alias-label-secondary); font:inherit; font-size:.75rem; font-weight:500; line-height:1.4; cursor:pointer; white-space:nowrap; transition:background .12s ease, color .12s ease; }
.antigravity-steps-pill[aria-expanded="true"] { margin-bottom:6px; }
.antigravity-steps-pill:hover { background:var(--dsw-alias-interactive-bg-press, rgba(127,127,127,.14)); color:var(--dsw-alias-label-primary); }
.antigravity-steps-pill:focus-visible { outline:2px solid var(--dsw-alias-border-focus, #3b82f6); outline-offset:1px; }
.antigravity-steps-pill .antigravity-step-icon { width:13px; height:13px; margin-top:0; flex:none; }
.antigravity-steps-count { font-variant-numeric:tabular-nums; }
.antigravity-steps-chevron { width:11px; height:11px; flex:none; opacity:.65; transition:transform .14s ease; }
.antigravity-steps-pill[aria-expanded="true"] .antigravity-steps-chevron { transform:rotate(90deg); }
.antigravity-steps-list { border:1px solid var(--dsw-alias-border-l2); border-radius:10px; background:var(--dsw-alias-bg-layer-1); list-style:none; margin:0; padding:5px 11px; }
.antigravity-step { position:relative; display:grid; grid-template-columns:14px minmax(0,1fr); gap:8px; align-items:start; padding:3px 0; line-height:1.45; }
.antigravity-step-title { overflow-wrap:anywhere; }
.antigravity-step[data-status="done"],.antigravity-step[data-status="skipped"] { color:var(--dsw-alias-label-secondary); }
.antigravity-step[data-status="in_progress"] .antigravity-step-title { font-weight:500; }
.antigravity-step-icon { width:14px; height:14px; margin-top:2px; }
.antigravity-step-spin { transform-origin:8px 8px; animation:antigravity-step-spin .85s linear infinite; }
.antigravity-step-state { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
@keyframes antigravity-step-spin { to { transform:rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .antigravity-step-spin { animation:none; } .antigravity-steps-chevron { transition:none; } }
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
      const [override, setOverride] = useState(null);
      useEffect(() => { setOverride(null); }, [running]);
      const expanded = override ?? Boolean(running);
      const done = steps.filter(step => step.status === 'done').length;
      const hasFailed = steps.some(step => step.status === 'failed');
      const hasInProgress = steps.some(step => step.status === 'in_progress');
      const allCompleted = steps.length > 0 && steps.every(step => step.status === 'done' || step.status === 'skipped');
      const summaryStatus = running
        ? (hasInProgress ? 'in_progress' : hasFailed ? 'failed' : allCompleted ? 'done' : 'pending')
        : (allCompleted ? 'done' : hasFailed ? 'failed' : hasInProgress ? 'paused' : 'pending');
      return h('section', { className: 'antigravity-steps', 'data-expanded': expanded ? 'true' : 'false', 'aria-label': t('title') },
        h('style', null, styles),
        h('button', {
          type: 'button',
          className: 'antigravity-steps-pill',
          'data-state': summaryStatus,
          'aria-expanded': expanded,
          title: expanded ? t('collapse') : t('expand'),
          onClick: () => setOverride(prev => !(prev ?? Boolean(running))),
        },
        h(StepIcon, { status: summaryStatus }),
        h('span', { className: 'antigravity-steps-count' }, `${done}/${steps.length}`),
        h('span', { className: 'antigravity-steps-label' }, t('title')),
        h('svg', {
          className: 'antigravity-steps-chevron', viewBox: '0 0 16 16', fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': true, focusable: 'false',
        }, h('path', { d: 'M6 4.5 9.5 8 6 11.5' }))),
        expanded
          ? h('ol', { className: 'antigravity-steps-list', role: 'list' },
            steps.map((step, index) => {
              const mark = step.status === 'in_progress' && !running ? 'paused' : step.status;
              const label = t(mark);
              return h('li', { key: index, className: 'antigravity-step', 'data-status': step.status },
                h(StepIcon, { status: mark }),
                h('span', { className: 'antigravity-step-title', title: label }, step.title),
                h('span', { className: 'antigravity-step-state' }, label));
            }))
          : null);
    }

    const toolStyles = `
.antigravity-tool { min-width:0; color:var(--dsw-alias-label-secondary); font-size:var(--dsh-content-font-size-secondary,13px); }
.antigravity-tool-line { display:flex; align-items:center; min-width:0; min-height:calc(24px + var(--dsh-content-font-delta,0px)); line-height:calc(24px + var(--dsh-content-font-delta,0px)); }
.antigravity-tool-trigger,.antigravity-tool-path,.antigravity-tool-inspect { color:inherit; font:inherit; border:0; padding:0; background:none; text-align:start; }
.antigravity-tool-trigger { display:flex; align-items:center; min-width:0; }
.antigravity-tool-line[data-target] > .antigravity-tool-trigger { flex:none; }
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

    // The client sees the original lazy argument view, not Host-normalized values.
    /** Build display-only lookup keys once; never parse a large file body on render. */
    function rowKeys(...names) {
      const keys = new Set();
      for (const name of names) {
        const snake = name.replace(/([a-z0-9])([A-Z])/gu, '$1_$2').toLowerCase();
        for (const key of [name, name[0].toLowerCase() + name.slice(1), name.toLowerCase(), snake]) {
          keys.add(key);
          keys.add(key.toUpperCase());
        }
      }
      return [...keys];
    }
    const pathKeys = rowKeys('Path');
    const lineKeys = rowKeys('StartLine');
    const commandKeys = rowKeys('Command', 'CommandLine');
    const summaryKeys = rowKeys('Summary', 'ToolSummary', 'Description');
    const queryKeys = rowKeys('Query');
    const seqKeys = rowKeys('Seq', 'Sequence', 'EventSeq');
    const offsetKeys = rowKeys('ByteOffset');
    const planKeys = rowKeys('Plan');
    const reasonKeys = rowKeys('Reason');

    /** Parse an integer position without interpreting a blank placeholder as zero. */
    function rowInteger(args, keys) {
      for (const key of keys) {
        const raw = args.value(key);
        const value = typeof raw === 'string' && /^[+-]?\d+$/u.test(raw.trim()) ? Number(raw) : raw;
        if (Number.isSafeInteger(value)) return value;
      }
    }

    function firstCompleteText(args, keys) {
      for (const key of keys) {
        const value = completeText(args, key);
        if (value) return value;
      }
      return '';
    }

    function firstTextPrefix(args, keys, limit) {
      for (const key of keys) {
        const value = args.textPrefix(key, limit);
        if (value) return value;
      }
      return '';
    }

    function firstLine(text) {
      return text.trimStart().split(/\r?\n|\r/u, 1)[0].trimEnd();
    }

    function isAbsolutePath(path) {
      return /^(?:[a-z]:[\\/]|\\\\|\/)/iu.test(path);
    }

    /** Resolve unusual mixed-case spellings from small completed calls, not streaming partial JSON. */
    function recordedKeys(raw) {
      let names;
      return (keys) => {
        if (!raw || raw.length > 65536) return keys;
        if (!names) {
          try { names = Object.keys(JSON.parse(raw)); }
          catch { names = []; }
        }
        const matches = names.filter((name) => keys.includes(name.toLowerCase()));
        return matches.length ? matches : keys;
      };
    }

    function toolRowModel(toolName, phase, block) {
      const { args } = block;
      const settled = phase === 'result';
      const rawInput = settled ? block.call?.argsRaw : phase === 'start' ? block.argsRaw : undefined;
      const keys = recordedKeys(rawInput);
      const command = toolName === 'run_command';
      const file = toolName === 'read_file' || toolName === 'write_file' || toolName === 'edit_file';
      const path = file ? firstCompleteText(args, keys(pathKeys)) : '';
      const commandSummary = command ? firstCompleteText(args, keys(summaryKeys)) : '';
      const argSummary = (...keys) => firstLine(keys.map((key) => completeText(args, key) || (phase === 'preparing' ? '' : args.textPrefix(key, 200) ?? '')).find(Boolean) ?? '');
      const seq = toolName === 'read_transcript' ? rowInteger(args, keys(seqKeys)) : undefined;
      const offset = seq !== undefined ? rowInteger(args, keys(offsetKeys)) : undefined;
      const swarmAction = toolName === 'swarm' ? argSummary('action') : '';
      const swarmTarget = toolName === 'swarm' ? (argSummary('name') || argSummary('title')) : '';
      const base = command
        ? firstLine(commandSummary || (phase === 'preparing' ? '' : firstTextPrefix(args, keys(commandKeys), 400)))
        : file ? path
        : toolName === 'search_transcript' ? argSummary(...keys(queryKeys))
        : seq !== undefined ? `Seq ${seq}${offset ? ` · ByteOffset ${offset}` : ''}`
        : toolName === 'orchestrator_handoff_to_executor' ? argSummary(...keys(planKeys))
        : toolName === 'orchestrator_request_replan' ? argSummary(...keys(reasonKeys))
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
      const recordedPath = settled && typeof block.meta?.path === 'string' && isAbsolutePath(block.meta.path) ? block.meta.path : '';
      const target = file && (state === 'ok' || state === 'running')
        ? recordedPath || (isAbsolutePath(path) || state === 'ok' && block.parentCallId === undefined ? path : '') : '';
      return { base: base || target, state, resultLine, rawInput, keys, target: /[\r\n\0]/u.test(target) ? '' : target,
        expandable: Boolean(rawInput || settled && (block.content.length || block.error)) };
    }

    function formatInput(raw) {
      try { return JSON.stringify(JSON.parse(raw), null, 2); }
      catch { return raw; }
    }

    function ToolCallRow({ toolName, phase, block, openFile, inspect, useDisclosure, t }) {
      const { expanded, toggle } = useDisclosure();
      const { base, state, resultLine, rawInput, keys, target, expandable } = toolRowModel(toolName, phase, block);
      const open = expanded && expandable;
      const summary = state === 'stopped' ? t('stopped') : state === 'error' ? resultLine || t('error') : base;
      const label = t(toolName);
      const status = state === 'ok' || state === 'stopped' || state === 'error' && !resultLine ? null : t(state);
      const dot = () => h('span', { className: 'antigravity-tool-dot', 'aria-hidden': true });
      const trigger = expandable ? { type: 'button', 'aria-expanded': open } : {};
      const openTarget = target ? (event) => {
        event.stopPropagation();
        const line = toolName === 'read_file' ? rowInteger(block.args, keys(lineKeys)) : undefined;
        if (Number.isSafeInteger(line) && line > 0) openFile(target, { line });
        else openFile(target);
      } : undefined;
      const detail = (title, text) => h('section', { className: 'antigravity-tool-section', 'aria-label': title },
        h('div', { className: 'antigravity-tool-heading' }, title), h('pre', null, text));
      let body = null;
      if (open) {
        const command = toolName === 'run_command' && !block.isError ? firstCompleteText(block.args, keys(commandKeys)) : '';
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
        h('div', { className: 'antigravity-tool-line', 'data-expandable': expandable || undefined, 'data-target': target ? 'true' : undefined, onClick: expandable ? toggle : undefined },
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

    const initialStepsState = () => ({ pending: [], steps: null, anchorSeq: null, pendingTextAnchor: null, running: true });
    const advanceStepsAnchor = (current, seq) => (typeof seq === 'number'
      ? (current === null ? seq : Math.max(current, seq))
      : current);
    const inspectAssistantContent = (content) => {
      if (!Array.isArray(content)) return { hasReply: false, hasToolCall: false };
      let hasReply = false;
      let hasToolCall = false;
      for (const block of content) {
        if (!block || typeof block !== 'object') continue;
        if (block.type === 'tool-call') {
          hasToolCall = true;
        } else if (block.type === 'reasoning') {
          continue;
        } else if (block.type === 'text') {
          if (typeof block.text === 'string' && block.text.trim() !== '') hasReply = true;
        } else {
          hasReply = true;
        }
      }
      return { hasReply, hasToolCall };
    };
    const reduceStepsEvent = (state, event) => {
      if (!event) return state;
      if (event.type === 'turn/start') return state;
      if (event.type === 'tool/call') {
        if (event.data?.name !== 'update_steps') return state;
        const callId = event.data.callId;
        return state.pending.includes(callId) ? state : { ...state, pending: [...state.pending, callId] };
      }
      if (event.type === 'assistant/message') {
        if (!state.steps?.length || !state.running || typeof event.seq !== 'number') return state;
        const { hasReply, hasToolCall } = inspectAssistantContent(event.data?.message?.content);
        if (!hasReply) return state;
        const nextAnchor = event.seq + 0.01;
        if (hasToolCall) {
          const anchorSeq = advanceStepsAnchor(state.anchorSeq, nextAnchor);
          return anchorSeq === state.anchorSeq && state.pendingTextAnchor === null
            ? state
            : { ...state, anchorSeq, pendingTextAnchor: null };
        }
        const pendingTextAnchor = advanceStepsAnchor(state.pendingTextAnchor, nextAnchor);
        return pendingTextAnchor === state.pendingTextAnchor ? state : { ...state, pendingTextAnchor };
      }
      if (event.type === 'step/start') {
        if (!state.steps?.length || !state.running || state.pendingTextAnchor === null) return state;
        const anchorSeq = advanceStepsAnchor(state.anchorSeq, state.pendingTextAnchor);
        return { ...state, anchorSeq, pendingTextAnchor: null };
      }
      if (event.type === 'turn/end') {
        return state.running || state.pendingTextAnchor !== null
          ? { ...state, running: false, pendingTextAnchor: null }
          : state;
      }
      if (event.type === 'tool/result') {
        const callId = event.data?.message?.source?.callId;
        if (!state.pending.includes(callId)) return state;
        return {
          pending: state.pending.filter(id => id !== callId),
          steps: event.data.meta.steps,
          anchorSeq: state.anchorSeq ?? event.seq,
          pendingTextAnchor: state.pendingTextAnchor,
          running: state.running,
        };
      }
      return state;
    };

    const stepsDefinition = {
      kind,
      target: 'chat',
      match: {
        'turn/start': ({ data }) => (typeof data?.turn === 'number' ? { id: String(data.turn), role: 'start' } : null),
        'step/start': ({ data }) => (typeof data?.turn === 'number' ? { id: String(data.turn), role: 'update' } : null),
        'assistant/message': ({ data }) => (typeof data?.turn === 'number' && inspectAssistantContent(data?.message?.content).hasReply
          ? { id: String(data.turn), role: 'update' }
          : null),
        'tool/call': ({ data }) => (data?.name === 'update_steps' && typeof data?.turn === 'number'
          ? { id: String(data.turn), role: 'update' }
          : null),
        'tool/result': ({ data }) => {
          const steps = data?.meta?.steps;
          return typeof data?.turn === 'number' && !data?.message?.isError
            && Array.isArray(steps) && steps.length > 0 && steps.length <= 12
            && steps.every(step => typeof step?.title === 'string' && statuses.has(step.status))
            ? { id: String(data.turn), role: 'update' }
            : null;
        },
        'turn/end': ({ data }) => (typeof data?.turn === 'number' ? { id: String(data.turn), role: 'update' } : null),
      },
      start: (_context, { event }) => reduceStepsEvent(initialStepsState(), event),
      update: ({ state }, { event }) => reduceStepsEvent(state, event),
      publication: ({ event }) => {
        if (event.type === 'turn/start' || event.type === 'tool/call') return 'none';
        if (event.type === 'assistant/message') {
          return inspectAssistantContent(event.data?.message?.content).hasToolCall ? 'immediate' : 'none';
        }
        return 'immediate';
      },
      buildViewNode(context) {
        let state = context.state;
        if (state === undefined && Array.isArray(context.matches) && context.matches.length > 0) {
          state = initialStepsState();
          for (const match of context.matches) state = reduceStepsEvent(state, match.event);
        }
        if (!state?.steps?.length || state.anchorSeq === null) return null;
        const location = context.start?.location ?? context.matches?.[0]?.location;
        if (!location) return null;
        return {
          key: context.key, id: context.id, kind, target: 'chat', anchorSeq: state.anchorSeq,
          location, visibility: 'visible', groupTree: 'turn',
          data: { steps: state.steps, running: state.running },
        };
      },
    };

    const orchLocale = 'antigravity-orchestrator';
    const orchEn = {
      title: 'Orchestrator',
      planning: 'Planning',
      executing: 'Executing',
      reviewing: 'Reviewing',
      planningHint: 'Planning · Read-only',
      reviewingHint: 'Reviewing · Read-only',
      planner: 'Planner',
      executor: 'Executor',
      autoReview: 'Auto-review',
      handoffs: 'Handoffs',
      toExecuting: 'To Executing',
      toPlanning: 'To Planning',
      turnOff: 'Off',
      dismiss: 'Dismiss',
      ok: 'OK',
      notice: 'Notice',
      pinned: 'Pinned',
      error: 'Error',
      running: 'Running…',
      pickPlanner: 'Planner model',
      pickExecutor: 'Executor model',
      searchModels: 'Search models…',
      loadingModels: 'Loading models…',
      noModels: 'No matching models',
      modelsError: 'Failed to load models',
      effortLabel: 'Reasoning',
      effortDefault: 'Default',
      refreshModels: 'Refresh',
      pickerHint: 'Click to change model and reasoning effort',
      lockedWhileRunning: 'Model switching is locked while running',
      cmdSection: 'Antigravity',
      cmdLabel: 'Orchestrator',
      cmdDesc: 'Configure or toggle dual-model Orchestrator (Planner + Executor)',
      cmdExpired: 'This command has expired. Select it again in the current session.',
      cmdUnavailable: 'Could not load Antigravity commands. Please try again.',
    };
    const orchZh = {
      title: 'Orchestrator',
      planning: '规划中',
      executing: '执行中',
      reviewing: '审查中',
      planningHint: '规划中 · 只读',
      reviewingHint: '审查中 · 只读',
      planner: '规划',
      executor: '执行',
      autoReview: '自动审查',
      handoffs: '交接',
      toExecuting: '切到执行',
      toPlanning: '切回规划',
      turnOff: '停用',
      dismiss: '收起提示',
      ok: '完成',
      notice: '提示',
      pinned: '已锁定',
      error: '错误',
      running: '执行中…',
      pickPlanner: '选择规划模型',
      pickExecutor: '选择执行模型',
      searchModels: '搜索模型…',
      loadingModels: '正在加载模型…',
      noModels: '未找到匹配模型',
      modelsError: '模型列表加载失败',
      effortLabel: '推理强度',
      effortDefault: '默认',
      refreshModels: '刷新',
      pickerHint: '点击切换模型与推理强度',
      lockedWhileRunning: '运行期间暂不可切换模型',
      cmdSection: 'Antigravity',
      cmdLabel: 'Orchestrator',
      cmdDesc: '配置或切换双模型编排（规划模型 + 执行模型）',
      cmdExpired: '命令已失效，请在当前会话中重新选择。',
      cmdUnavailable: '无法加载 Antigravity 命令，请重试。',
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
.antigravity-orch-routes { display:flex; align-items:center; justify-content:center; gap:6px; min-width:0; flex:1 1 auto; overflow:hidden; font-size:12.5px; line-height:20px; }
.antigravity-orch-route { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--dsw-alias-label-tertiary); }
.antigravity-orch-route[data-active="true"] { color:var(--dsw-alias-label-primary); font-weight:500; }
.antigravity-orch-route-btn { display:inline-flex; align-items:center; gap:5px; min-width:0; max-width:340px; flex:0 1 auto; overflow:hidden; border:1px solid transparent; border-radius:999px; background:rgba(127,127,127,.06); font:inherit; font-size:12px; line-height:18px; height:26px; padding:0 8px 0 4px; color:var(--dsw-alias-label-secondary); cursor:pointer; transition:background .12s ease, border-color .12s ease, color .12s ease; }
.antigravity-orch-route-btn[data-active="true"] { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.11)); border-color:var(--dsw-alias-border-l1); color:var(--dsw-alias-label-primary); font-weight:500; }
.antigravity-orch-route-btn:hover:not(:disabled), .antigravity-orch-route-btn[aria-expanded="true"] { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.14)); border-color:var(--dsw-alias-border-l1); }
.antigravity-orch-route-btn:disabled { opacity:1; cursor:not-allowed; color:var(--dsw-alias-label-secondary); }
.antigravity-orch-route-btn[data-active="true"]:disabled { opacity:1; cursor:not-allowed; color:var(--dsw-alias-label-primary); }
.antigravity-orch-provider-tag { flex:0 1 auto; max-width:112px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:10.5px; font-weight:500; line-height:16px; padding:1px 6px; border-radius:999px; background:var(--dsw-alias-bg-base, rgba(255,255,255,.78)); border:1px solid var(--dsw-alias-border-l1); color:var(--dsw-alias-label-secondary); }
.antigravity-orch-route-btn[data-active="true"] .antigravity-orch-provider-tag { color:var(--dsw-alias-label-primary); }
.antigravity-orch-model-wrap { display:inline-flex; align-items:baseline; gap:4px; min-width:0; flex:0 1 auto; overflow:hidden; }
.antigravity-orch-model-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.antigravity-orch-effort-tag { flex:none; font-size:11.5px; font-weight:400; color:var(--dsw-alias-label-tertiary); white-space:nowrap; }
.antigravity-orch-route-caret { flex:none; opacity:.65; transition:transform .14s ease; }
.antigravity-orch-route-btn[aria-expanded="true"] .antigravity-orch-route-caret { transform:rotate(180deg); }
.antigravity-orch-menu-shell { position:fixed; z-index:10050; pointer-events:none; }
.antigravity-orch-popover { pointer-events:auto; width:272px; max-width:calc(100vw - 24px); display:flex; flex-direction:column; border-radius:12px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1, #ffffff)); backdrop-filter:var(--dsw-menu-backdrop-filter); box-shadow:var(--dsw-elevation-panel, 0 8px 28px rgba(0,0,0,.14), 0 0 0 1px var(--dsw-alias-border-l1)); color:var(--dsw-alias-label-primary); font-size:13px; overflow:hidden; }
.antigravity-orch-subpopover { position:absolute; top:0; left:calc(100% + 6px); pointer-events:auto; min-width:148px; max-width:210px; display:flex; flex-direction:column; gap:1px; padding:5px; border-radius:12px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1, #ffffff)); backdrop-filter:var(--dsw-menu-backdrop-filter); box-shadow:var(--dsw-elevation-panel, 0 8px 28px rgba(0,0,0,.14), 0 0 0 1px var(--dsw-alias-border-l1)); color:var(--dsw-alias-label-primary); font-size:13px; }
.antigravity-orch-subpopover::before { content:""; position:absolute; top:-4px; bottom:-4px; left:-10px; width:12px; }
.antigravity-orch-menu-shell[data-flip="left"] .antigravity-orch-subpopover { left:auto; right:calc(100% + 6px); }
.antigravity-orch-menu-shell[data-flip="left"] .antigravity-orch-subpopover::before { right:-10px; left:auto; }
.antigravity-orch-picker-head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 10px 6px; border-bottom:1px solid var(--dsw-alias-border-l1); font-weight:600; font-size:12px; }
.antigravity-orch-picker-refresh { border:none; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:11.5px; font-weight:500; padding:2px 7px; cursor:pointer; }
.antigravity-orch-picker-refresh:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10)); color:var(--dsw-alias-label-primary); }
.antigravity-orch-picker-refresh:disabled { opacity:.5; cursor:wait; }
.antigravity-orch-picker-search-wrap { padding:6px 8px 2px; }
.antigravity-orch-picker-search { box-sizing:border-box; width:100%; height:28px; padding:0 8px; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, transparent); color:var(--dsw-alias-label-primary); font:inherit; font-size:12px; outline:none; }
.antigravity-orch-picker-search:focus { border-color:#3b82f6; }
.antigravity-orch-picker-list { max-height:248px; overflow-y:auto; padding:5px; display:flex; flex-direction:column; gap:1px; }
.antigravity-orch-picker-group { padding:5px 8px 2px; font-size:11px; font-weight:600; color:var(--dsw-alias-label-tertiary); letter-spacing:.01em; }
.antigravity-orch-picker-item { width:100%; border:none; border-radius:8px; background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:13px; padding:6px 9px; text-align:left; cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0; }
.antigravity-orch-picker-item:hover, .antigravity-orch-picker-item[data-submenu-open="true"] { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10)); color:var(--dsw-alias-label-primary); }
.antigravity-orch-picker-item[data-current="true"] { font-weight:500; }
.antigravity-orch-picker-item[data-current="true"]:not(:hover):not([data-submenu-open="true"]) { background:rgba(127,127,127,.06); }
.antigravity-orch-picker-item-main { display:inline-flex; align-items:baseline; gap:5px; min-width:0; flex:1; overflow:hidden; }
.antigravity-orch-picker-item-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.antigravity-orch-picker-item-effort { flex:none; font-size:12px; color:var(--dsw-alias-label-tertiary); font-weight:400; }
.antigravity-orch-picker-item-arrow { flex:none; color:var(--dsw-alias-label-tertiary); display:inline-flex; align-items:center; }
.antigravity-orch-picker-empty { padding:16px 10px; text-align:center; font-size:12px; color:var(--dsw-alias-label-secondary); }
.antigravity-orch-effort-item { width:100%; border:none; border-radius:8px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:13px; line-height:20px; padding:6px 10px; text-align:left; cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:12px; white-space:nowrap; }
.antigravity-orch-effort-item:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10)); color:var(--dsw-alias-label-primary); }
.antigravity-orch-effort-item[data-active="true"] { color:var(--dsw-alias-label-primary); font-weight:500; }
.antigravity-orch-arrow { flex:none; color:var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary)); font-size:11px; }
.antigravity-orch-count { flex:none; padding:1px 6px; border-radius:999px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); color:var(--dsw-alias-label-secondary); font-size:11.5px; font-variant-numeric:tabular-nums; }
.antigravity-orch-actions { display:flex; align-items:center; gap:2px; flex:none; }
.antigravity-orch-btn { border:none; border-radius:999px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; height:26px; padding:0 9px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; white-space:nowrap; transition:background .12s ease, color .12s ease; }
.antigravity-orch-btn:hover:not(:disabled) { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10)); }
.antigravity-orch-btn:disabled { opacity:.45; cursor:not-allowed; }
.antigravity-orch-icon-btn { width:28px; height:28px; border:none; border-radius:999px; background:transparent; color:var(--dsw-alias-label-tertiary); cursor:pointer; display:inline-flex; align-items:center; justify-content:center; padding:0; transition:background .12s ease, color .12s ease; }
.antigravity-orch-icon-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10)); color:var(--dsw-alias-label-secondary); }
.antigravity-orch-icon-btn:disabled { opacity:.45; cursor:not-allowed; }
.antigravity-orch-off-btn { border:1px solid var(--dsw-alias-border-l1); border-radius:999px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; font-weight:500; height:26px; padding:0 9px 0 7px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; white-space:nowrap; transition:background .12s ease, color .12s ease, border-color .12s ease; }
.antigravity-orch-off-btn:hover:not(:disabled) { border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 40%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 10%, transparent); color:var(--dsw-alias-state-error-primary, #e5484d); }
.antigravity-orch-off-btn:disabled { opacity:.45; cursor:not-allowed; }
.antigravity-orch-sr { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
.antigravity-orch-output { isolation:isolate; box-sizing:border-box; border:0; border-radius:var(--dsw-radius-md, 10px); --dsw-elevation-stroke-color:var(--dsw-alias-border-l1); box-shadow:var(--dsw-elevation-panel, 0 1px 3px rgba(0,0,0,.06), 0 0 0 1px var(--dsw-alias-border-l1)); padding:8px 10px 10px; position:relative; min-width:0; overflow:hidden; }
.antigravity-orch-output::before { z-index:-1; border-radius:inherit; background:var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1)); backdrop-filter:var(--dsw-menu-backdrop-filter); content:""; pointer-events:none; position:absolute; inset:0; }
.antigravity-orch-output[data-tier="toast"] { padding:6px 6px 8px 10px; }
.antigravity-orch-output[data-tier="notice"] { --dsw-elevation-stroke-color:color-mix(in srgb, var(--dsw-alias-state-warning-primary, #d97706) 45%, transparent); }
.antigravity-orch-output[data-kind="error"] { --dsw-elevation-stroke-color:color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 45%, transparent); }
.antigravity-orch-output-head { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:24px; min-width:0; }
.antigravity-orch-output-title { display:flex; align-items:center; gap:6px; font-size:12.5px; font-weight:500; color:var(--dsw-alias-label-primary); min-width:0; flex:1; }
.antigravity-orch-toast-summary { min-width:0; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; font-weight:400; color:var(--dsw-alias-label-secondary); user-select:text; }
.antigravity-orch-pill { font-size:11px; padding:1px 7px; border-radius:999px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); color:var(--dsw-alias-label-secondary); font-weight:500; flex:none; }
.antigravity-orch-output[data-tier="notice"] .antigravity-orch-pill { color:var(--dsw-alias-state-warning-primary, #d97706); background:color-mix(in srgb, var(--dsw-alias-state-warning-primary, #d97706) 13%, transparent); }
.antigravity-orch-output[data-kind="error"] .antigravity-orch-pill { color:var(--dsw-alias-state-error-primary, #e5484d); background:color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 12%, transparent); }
.antigravity-orch-pinned-pill { display:none; font-size:11px; padding:1px 6px; border-radius:999px; background:rgba(59,130,246,.12); color:#2563eb; font-weight:500; flex:none; }
.antigravity-orch-output[data-pinned="true"] .antigravity-orch-pinned-pill { display:inline-flex; align-items:center; }
.antigravity-orch-toast-track { position:absolute; left:0; right:0; bottom:0; height:2px; background:rgba(127,127,127,.10); overflow:hidden; pointer-events:none; }
.antigravity-orch-toast-bar { height:100%; width:100%; transform-origin:left center; background:rgba(59,130,246,.55); animation:antigravity-toast-drain 4000ms linear forwards; }
.antigravity-orch-output[data-paused="true"] .antigravity-orch-toast-bar { animation-play-state:paused; }
.antigravity-orch-output[data-pinned="true"] .antigravity-orch-toast-track { display:none; }
@keyframes antigravity-toast-drain { from { transform:scaleX(1); } to { transform:scaleX(0); } }
@media (prefers-reduced-motion: reduce) { .antigravity-orch-toast-bar { animation:none; } }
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
.antigravity-swarm-dock-badge { flex:0 1 auto; min-width:0; max-width:min(380px, 60%); overflow:hidden; }
.antigravity-swarm-badge-text { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.antigravity-swarm-dock-stats { flex:0 0 auto; white-space:nowrap; font-size:12.5px; color:var(--dsw-alias-label-tertiary); }
.antigravity-swarm-dot { width:6px; height:6px; border-radius:50%; flex:none; background:#8b5cf6; }
.antigravity-swarm-panel { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--dsw-alias-label-primary); font-size:13px; background:var(--dsw-alias-bg-base); }
.antigravity-swarm-head { padding:12px 14px 10px; border-bottom:1px solid var(--dsw-alias-border-l1); display:flex; flex-direction:column; gap:8px; flex:none; }
.antigravity-swarm-title-row { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.antigravity-swarm-title { font-size:14px; font-weight:600; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.antigravity-swarm-stats { display:flex; flex-wrap:wrap; align-items:center; gap:6px; font-size:11.5px; color:var(--dsw-alias-label-secondary); }
.antigravity-swarm-chip { padding:1px 7px; border-radius:999px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); font-variant-numeric:tabular-nums; }
.antigravity-swarm-tabs { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 14px; border-bottom:1px solid var(--dsw-alias-border-l1); flex:none; }
.antigravity-swarm-tabs-left { display:flex; align-items:center; gap:4px; }
.antigravity-swarm-tab { border:none; border-radius:999px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; font-weight:500; padding:4px 10px; cursor:pointer; }
.antigravity-swarm-tab[data-active="true"] { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); color:var(--dsw-alias-label-primary); }
.antigravity-swarm-sort-btn { display:inline-flex; align-items:center; gap:4px; border:1px solid var(--dsw-alias-border-l1); border-radius:999px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:11.5px; font-weight:500; line-height:16px; padding:3px 8px; cursor:pointer; white-space:nowrap; transition:background .12s ease, color .12s ease, border-color .12s ease; }
.antigravity-swarm-sort-btn:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10)); color:var(--dsw-alias-label-primary); }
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
.antigravity-swarm-state-dot[data-state="paused"] { background:#f59e0b; }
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
.antigravity-swarm-graph-layouts { position:absolute; top:8px; left:8px; display:inline-flex; align-items:center; gap:2px; padding:3px; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, rgba(255,255,255,.9)); backdrop-filter:blur(6px); z-index:2; }
.antigravity-swarm-layout-btn { border:none; border-radius:5px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:11px; font-weight:500; height:24px; padding:0 7px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; white-space:nowrap; transition:background .12s ease, color .12s ease; }
.antigravity-swarm-layout-btn:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); color:var(--dsw-alias-label-primary); }
.antigravity-swarm-layout-btn[data-active="true"] { background:rgba(139,92,246,.14); color:#7c3aed; font-weight:600; }
.antigravity-swarm-graph-tools { position:absolute; top:8px; right:8px; display:inline-flex; align-items:center; gap:2px; padding:3px; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, rgba(255,255,255,.9)); backdrop-filter:blur(6px); z-index:2; }
.antigravity-swarm-graph-btn { border:none; border-radius:5px; background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:11.5px; font-weight:500; min-width:24px; height:24px; padding:0 6px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; font-variant-numeric:tabular-nums; }
.antigravity-swarm-graph-btn:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); }
.antigravity-swarm-graph-filters { position:absolute; top:40px; right:8px; display:inline-flex; align-items:center; gap:2px; padding:3px; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, rgba(255,255,255,.9)); backdrop-filter:blur(6px); z-index:2; }
.antigravity-swarm-filter-btn { border:none; border-radius:5px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:11px; font-weight:500; height:22px; padding:0 6px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; white-space:nowrap; transition:background .12s ease, color .12s ease; }
.antigravity-swarm-filter-btn:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); color:var(--dsw-alias-label-primary); }
.antigravity-swarm-filter-btn[data-active="true"] { background:rgba(139,92,246,.14); color:#7c3aed; font-weight:600; }
.antigravity-swarm-graph-legend { position:absolute; left:8px; bottom:8px; display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:4px 8px; border-radius:7px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, rgba(255,255,255,.9)); font-size:10.5px; color:var(--dsw-alias-label-secondary); pointer-events:none; }
.antigravity-swarm-legend-item { display:inline-flex; align-items:center; gap:4px; }
`;

    const swarmLocale = 'antigravity-swarm';
    const ORCHESTRATOR_PROJECTION_KEY = 'antigravityOrchestratorV6';
    const SWARM_PROJECTION_KEY = 'antigravitySwarmV3';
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
      notice: 'Notice',
      pinned: 'Pinned',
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
      sortNewest: 'Newest',
      sortOldest: 'Oldest',
      sortToOldestTip: 'Newest first — click to sort oldest first',
      sortToNewestTip: 'Oldest first — click to sort newest first',
      latestInput: 'Latest update',
      noLiveInput: 'No live updates yet',
      kindSystem: 'System',
      kindBrief: 'Brief',
      kindPost: 'Post',
      kindStatus: 'Status',
      kindApproval: 'Approval',
      stateWorking: 'working',
      stateWaiting: 'waiting',
      statePaused: 'paused',
      stateStopped: 'stopped',
      stateKilled: 'killed',
      roleVerifier: 'verifier',
      roleMonitor: 'monitor',
      rootRole: 'root',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      resetView: 'Focus coordinator',
      fitView: 'Fit entire graph',
      layoutGroup: 'Graph layout',
      layoutSpine: 'Spine',
      layoutSpineTip: '2-Column Spine Tree',
      layoutHorizontal: 'Tree',
      layoutHorizontalTip: 'Left-to-Right Tree',
      layoutIndented: 'Outline',
      layoutIndentedTip: 'Indented Tree + Arc Rail',
      layoutRadial: 'Radial',
      layoutRadialTip: 'Hub-and-Spoke Radial Ellipse',
      filterGroup: 'Member filter',
      filterActive: 'Active',
      filterDefault: 'Default',
      filterAll: 'All',
      filterActiveTip: 'Show active members only',
      filterDefaultTip: 'Hide oldest terminated members with no links',
      filterAllTip: 'Show all members',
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
      turnOff: '停用',
      dismiss: '收起提示',
      ok: '完成',
      notice: '提示',
      pinned: '已锁定',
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
      sortNewest: '从新到旧',
      sortOldest: '从旧到新',
      sortToOldestTip: '当前从新到旧，点击切换为从旧到新',
      sortToNewestTip: '当前从旧到新，点击切换为从新到旧',
      latestInput: '最新动态',
      noLiveInput: '暂无动态输入',
      kindSystem: '系统',
      kindBrief: '指派',
      kindPost: '汇报',
      kindStatus: '状态',
      kindApproval: '审批',
      stateWorking: '执行中',
      stateWaiting: '等待中',
      statePaused: '限流暂停',
      stateStopped: '已停止',
      stateKilled: '已终止',
      roleVerifier: '验证者',
      roleMonitor: '监控者',
      rootRole: '根协调者',
      zoomIn: '放大',
      zoomOut: '缩小',
      resetView: '聚焦协调者',
      fitView: '适应全图',
      layoutGroup: '关系图布局',
      layoutSpine: '双列',
      layoutSpineTip: '双列总线树',
      layoutHorizontal: '横树',
      layoutHorizontalTip: '左→右层级树',
      layoutIndented: '大纲',
      layoutIndentedTip: '缩进树 + 通信轨',
      layoutRadial: '星网',
      layoutRadialTip: '中心星网椭圆',
      filterGroup: '成员筛选',
      filterActive: '仅活跃',
      filterDefault: '默认',
      filterAll: '全部',
      filterActiveTip: '仅显示活跃成员',
      filterDefaultTip: '默认隐藏无连线的最旧已终止成员',
      filterAllTip: '显示全部成员',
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
            subcommand: typeof payload?.subcommand === 'string' ? payload.subcommand : '',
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
        clearAll(dispose = false) {
          map.clear();
          if (dispose) listeners.clear();
          else notify();
        },
      };
    }

    const orchOutputStore = createCommandOutputStore();
    const swarmOutputStore = createCommandOutputStore();

    const PERSISTENT_QUERY_SUBCMDS = new Set(['status', 'models', 'help', 'board']);
    const TOAST_AUTO_DISMISS_MS = 4000;

    function classifyCommandOutput(output) {
      if (!output) return 'toast';
      if (output.kind === 'error') return 'error';
      const text = typeof output.text === 'string' ? output.text : '';
      const sub = typeof output.subcommand === 'string' ? output.subcommand.toLowerCase() : '';
      if (PERSISTENT_QUERY_SUBCMDS.has(sub)) return 'query';
      if (/(?:^|\n)(?:Warning|Note|Tip):/im.test(text) || /dirty worktree|fell back|unavailable/i.test(text)) {
        return 'notice';
      }
      const lineCount = text ? text.split(/\r?\n/).length : 0;
      if (
        lineCount > 5
        || /^(?:Orchestrator:\s*(?:ON|OFF)|Swarm:\s*(?:ON|OFF)|Current model:|Usage:|Recent board|Swarm board)/m.test(text)
      ) {
        return 'query';
      }
      return 'toast';
    }

    function useCommandFeedback(store, sessionId, running) {
      const output = store.get(sessionId);
      const [, setOutput] = useState(output);
      const [busy, setBusy] = useState(false);
      const prevRunningRef = useRef(false);
      const boxRef = useRef(null);
      const toastTimerRef = useRef(null);
      const toastRemainRef = useRef(TOAST_AUTO_DISMISS_MS);
      const toastStartRef = useRef(0);
      const toastPinnedRef = useRef(false);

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

      const tier = classifyCommandOutput(output);
      const isToast = Boolean(output && tier === 'toast');
      const outputSeq = output?.seq ?? 0;

      useEffect(() => {
        if (toastTimerRef.current) {
          clearTimeout(toastTimerRef.current);
          toastTimerRef.current = null;
        }
        toastPinnedRef.current = false;
        toastRemainRef.current = TOAST_AUTO_DISMISS_MS;
        const el = boxRef.current;
        if (el?.dataset) {
          delete el.dataset.pinned;
          delete el.dataset.paused;
        }
        if (!isToast || !sessionId || typeof setTimeout !== 'function') return undefined;
        toastStartRef.current = Date.now();
        toastTimerRef.current = setTimeout(() => {
          toastTimerRef.current = null;
          if (!toastPinnedRef.current) store.clear(sessionId);
        }, TOAST_AUTO_DISMISS_MS);
        return () => {
          if (toastTimerRef.current) {
            clearTimeout(toastTimerRef.current);
            toastTimerRef.current = null;
          }
        };
      }, [store, sessionId, isToast, outputSeq]);

      const pauseToast = () => {
        if (!isToast || toastPinnedRef.current) return;
        if (toastTimerRef.current) {
          clearTimeout(toastTimerRef.current);
          toastTimerRef.current = null;
          const elapsed = Math.max(0, Date.now() - toastStartRef.current);
          toastRemainRef.current = Math.max(150, toastRemainRef.current - elapsed);
        }
        if (boxRef.current?.dataset) boxRef.current.dataset.paused = 'true';
      };

      const resumeToast = () => {
        if (!isToast || toastPinnedRef.current || toastTimerRef.current || !sessionId) return;
        if (boxRef.current?.dataset) delete boxRef.current.dataset.paused;
        if (typeof setTimeout !== 'function') return;
        toastStartRef.current = Date.now();
        toastTimerRef.current = setTimeout(() => {
          toastTimerRef.current = null;
          if (!toastPinnedRef.current) store.clear(sessionId);
        }, toastRemainRef.current);
      };

      // Pin in place via dataset mutation (no React state re-render) so text
      // drag-selection inside the toast is never interrupted.
      const pinToastInPlace = () => {
        if (!isToast || toastPinnedRef.current) return;
        toastPinnedRef.current = true;
        if (toastTimerRef.current) {
          clearTimeout(toastTimerRef.current);
          toastTimerRef.current = null;
        }
        if (boxRef.current?.dataset) {
          boxRef.current.dataset.pinned = 'true';
          delete boxRef.current.dataset.paused;
        }
      };

      return {
        output,
        busy,
        setBusy,
        feedbackControls: { boxRef, tier, isToast, pauseToast, resumeToast, pinToastInPlace },
      };
    }

    async function executeDockCommand(getRemoteRunner, store, sessionId, line, clearOnSuccess, setBusy) {
      const runRemoteCommand = typeof getRemoteRunner === 'function' ? getRemoteRunner() : null;
      if (!sessionId || typeof runRemoteCommand !== 'function') return;
      setBusy(true);
      try {
        await runRemoteCommand(sessionId, line, { dockStore: store, clearOnSuccess });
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

    function renderPowerGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      }, h('path', { d: 'M8 2.4v4.6 M4.9 4.5a4.8 4.8 0 1 0 6.2 0' }));
    }

    function renderCommandOutputBox({ commandName, output, onDismiss, controls, t }) {
      if (!output) return null;
      const tier = controls?.tier ?? classifyCommandOutput(output);
      const isToast = controls ? controls.isToast : tier === 'toast';
      const pillText = tier === 'error'
        ? t('error')
        : tier === 'notice'
          ? t('notice')
          : t('ok');
      const summaryLine = firstLine(output.text || '');

      return h('div', {
        ref: controls?.boxRef,
        key: `cmd-out-${output.seq ?? 0}`,
        className: 'antigravity-orch-output',
        'data-kind': output.kind,
        'data-tier': tier,
        onMouseEnter: isToast ? controls?.pauseToast : undefined,
        onMouseLeave: isToast ? controls?.resumeToast : undefined,
        onPointerDown: isToast ? controls?.pinToastInPlace : undefined,
      },
      h('div', { className: 'antigravity-orch-output-head' },
        h('div', { className: 'antigravity-orch-output-title' },
          h('span', { style: { flex: 'none' } }, `>_ /${commandName}`),
          h('span', { className: 'antigravity-orch-pill' }, pillText),
          isToast && h('span', { className: 'antigravity-orch-pinned-pill' }, t('pinned')),
          isToast && summaryLine && h('span', {
            className: 'antigravity-orch-toast-summary',
            title: output.text,
          }, summaryLine)),
        h('button', {
          type: 'button', className: 'antigravity-orch-icon-btn',
          title: t('dismiss'), 'aria-label': t('dismiss'),
          onPointerDown: (event) => { event?.stopPropagation?.(); },
          onClick: onDismiss,
        }, renderCloseGlyph(), h('span', { className: 'antigravity-orch-sr' }, t('dismiss')))),
      !isToast && output.text && h('pre', { className: 'antigravity-orch-pre' }, output.text),
      isToast && h('div', { className: 'antigravity-orch-toast-track', 'aria-hidden': true },
        h('div', { className: 'antigravity-orch-toast-bar' })));
    }

    function formatShortRoute(route) {
      if (!route || !route.provider || !route.model) return '(unset)';
      return route.reasoningEffort
        ? `${route.provider}/${route.model}@${route.reasoningEffort}`
        : `${route.provider}/${route.model}`;
    }

    function findCatalogModel(groups, provider, modelId) {
      if (!Array.isArray(groups) || !provider || !modelId) return null;
      for (const group of groups) {
        if (group?.id !== provider) continue;
        for (const model of group.models ?? []) {
          if (model?.id === modelId) return { group, model };
        }
      }
      return null;
    }

    function formatEffortLabel(effortId, catalogModel) {
      if (!effortId) return '';
      const matched = catalogModel?.reasoning?.efforts?.find?.((e) => e?.id === effortId);
      if (matched?.name) return matched.name;
      return String(effortId)
        .replace(/[_-]+/g, ' ')
        .replace(/\b[a-z]/g, (c) => c.toUpperCase());
    }

    function resolveRouteDisplay(route, groups) {
      if (!route || !route.provider || !route.model) {
        return { providerLabel: '', modelLabel: '(unset)', effortLabel: '', canonical: '(unset)', catalogModel: null };
      }
      const entry = findCatalogModel(groups, route.provider, route.model);
      const providerLabel = entry?.group?.name || route.provider;
      const modelLabel = entry?.model?.name || route.model;
      const effectiveEffort = route.reasoningEffort ?? entry?.model?.reasoning?.defaultEffort ?? '';
      const effortLabel = formatEffortLabel(effectiveEffort, entry?.model);
      return {
        providerLabel,
        modelLabel,
        effortLabel,
        canonical: formatShortRoute(route),
        catalogModel: entry?.model ?? null,
      };
    }

    function createOrchestratorDock(getRemoteRunner, fetchModelCatalog, usePresetVisible) {
      return function OrchestratorDock({ sessionId, useSession, useProjection, t }) {
        const state = typeof useProjection === 'function' ? useProjection(ORCHESTRATOR_PROJECTION_KEY) : null;
        const visible = usePresetVisible(sessionId, useProjection);
        const running = typeof useSession === 'function' ? Boolean(useSession((s) => s?.running)) : false;
        const { output, busy, setBusy, feedbackControls } = useCommandFeedback(orchOutputStore, sessionId, running);

        const [picker, setPicker] = useState(null);
        const openRole = picker?.sessionId === sessionId ? picker?.role : null;
        const [anchorRect, setAnchorRect] = useState(null);
        const [query, setQuery] = useState('');
        const [hoveredModel, setHoveredModel] = useState(null);
        const [catalogState, setCatalogState] = useState({ status: 'idle', groups: [], error: '' });
        const plannerBtnRef = useRef(null);
        const executorBtnRef = useRef(null);
        const popoverRef = useRef(null);
        const mainPopoverRef = useRef(null);
        const pickerListRef = useRef(null);
        const hoveredRowRef = useRef(null);

        const actionDisabled = busy || running;
        const enabled = visible && Boolean(state?.enabled);

        const closePicker = () => {
          setPicker(null);
          setHoveredModel(null);
          hoveredRowRef.current = null;
        };

        useEffect(() => {
          if (!enabled || actionDisabled || (picker && picker.sessionId !== sessionId)) closePicker();
        }, [enabled, actionDisabled, sessionId, picker]);

        useEffect(() => {
          if (!enabled || catalogState.status !== 'idle' || typeof fetchModelCatalog !== 'function') return undefined;
          let cancelled = false;
          fetchModelCatalog(false).then((res) => {
            if (cancelled) return;
            if (res?.ok && Array.isArray(res.groups)) {
              setCatalogState({ status: 'ready', groups: res.groups, error: '' });
            }
          }).catch(() => {});
          return () => { cancelled = true; };
        }, [enabled]);

        useEffect(() => {
          if (!openRole || typeof window === 'undefined' || typeof document === 'undefined') return undefined;
          const onMouseDown = (event) => {
            const target = event?.target;
            if (!target) return;
            if (popoverRef.current?.contains?.(target)) return;
            if (plannerBtnRef.current?.contains?.(target) || executorBtnRef.current?.contains?.(target)) return;
            closePicker();
          };
          const onKeyDown = (event) => {
            if (event?.key === 'Escape') closePicker();
          };
          const onResize = () => closePicker();
          document.addEventListener('mousedown', onMouseDown);
          document.addEventListener('keydown', onKeyDown);
          window.addEventListener('resize', onResize);
          return () => {
            document.removeEventListener('mousedown', onMouseDown);
            document.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('resize', onResize);
          };
        }, [openRole]);

        if (!visible || (!enabled && !output)) return null;

        const runRemoteCommand = typeof getRemoteRunner === 'function' ? getRemoteRunner() : null;
        const runQuick = (line, clearOnSuccess = false) => {
          if (actionDisabled) return undefined;
          return executeDockCommand(getRemoteRunner, orchOutputStore, sessionId, line, clearOnSuccess, setBusy);
        };

        const loadCatalog = async (force = false) => {
          if (typeof fetchModelCatalog !== 'function') {
            setCatalogState({ status: 'error', groups: [], error: t('modelsError') });
            return;
          }
          setCatalogState((prev) => ({
            status: 'loading',
            groups: Array.isArray(prev?.groups) ? prev.groups : [],
            error: '',
          }));
          try {
            const res = await fetchModelCatalog(force);
            if (res?.ok && Array.isArray(res.groups)) {
              setCatalogState({ status: 'ready', groups: res.groups, error: '' });
            } else {
              setCatalogState((prev) => ({
                status: 'error',
                groups: Array.isArray(prev?.groups) ? prev.groups : [],
                error: res?.error || t('modelsError'),
              }));
            }
          } catch (error) {
            setCatalogState((prev) => ({
              status: 'error',
              groups: Array.isArray(prev?.groups) ? prev.groups : [],
              error: error instanceof Error ? error.message : String(error),
            }));
          }
        };

        const computeSubmenuTop = (rowEl, effortCount, hasDefaultOption) => {
          const rowRect = rowEl?.getBoundingClientRect?.();
          const popRect = mainPopoverRef.current?.getBoundingClientRect?.();
          if (!rowRect || !popRect || typeof rowRect.top !== 'number' || typeof popRect.top !== 'number') {
            return 0;
          }
          const winH = typeof window !== 'undefined' && typeof window.innerHeight === 'number' ? window.innerHeight : 768;
          const itemCount = effortCount + (hasDefaultOption ? 1 : 0);
          const estSubH = Math.min(260, Math.max(44, itemCount * 33 + 12));
          const idealViewportTop = rowRect.top - 5;
          const maxViewportTop = Math.max(8, winH - estSubH - 8);
          const clampedViewportTop = Math.max(8, Math.min(idealViewportTop, maxViewportTop));
          return Math.round(clampedViewportTop - popRect.top);
        };

        const openPicker = (role, event) => {
          if (actionDisabled || !runRemoteCommand || !sessionId) return;
          if (openRole === role) {
            closePicker();
            return;
          }
          const btnEl = role === 'planner' ? plannerBtnRef.current : executorBtnRef.current;
          const rect = btnEl?.getBoundingClientRect?.() ?? event?.currentTarget?.getBoundingClientRect?.() ?? null;
          setAnchorRect(rect ? { left: rect.left, top: rect.top, width: rect.width } : null);
          setQuery('');
          hoveredRowRef.current = null;
          setHoveredModel(null);
          setPicker({ sessionId, role });
          void loadCatalog(false);
        };

        const selectRoute = (role, provider, model, reasoningEffort) => {
          const spec = reasoningEffort ? `${provider}/${model}@${reasoningEffort}` : `${provider}/${model}`;
          closePicker();
          void runQuick(`/orchestrator set ${role} ${spec}`, true);
        };

        const phase = state?.phase || 'planning';
        const phaseLabel = phase === 'executing' ? t('executing') : phase === 'reviewing' ? t('reviewing') : t('planning');
        const phaseHint = phase === 'executing' ? t('executing') : phase === 'reviewing' ? t('reviewingHint') : t('planningHint');
        const handoffCount = state?.handoffCount ?? 0;
        const barTooltip = handoffCount > 0
          ? `${t('title')} · ${phaseHint} · ${t('handoffs')}: ${handoffCount}`
          : `${t('title')} · ${phaseHint}`;
        const switchPhaseLabel = phase === 'executing' ? t('toPlanning') : t('toExecuting');
        const plannerDisplay = resolveRouteDisplay(state?.planner, catalogState.groups);
        const executorDisplay = resolveRouteDisplay(state?.executor, catalogState.groups);
        const routeSummary = `${plannerDisplay.canonical} → ${executorDisplay.canonical}`;
        const powerGlyph = renderPowerGlyph();
        const swapGlyph = h('svg', {
          width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': true, focusable: 'false',
        }, h('path', { d: 'M3 5.5h9.5 L10 3 M13 10.5H3.5 L6 13' }));
        const routeCaretGlyph = h('svg', {
          className: 'antigravity-orch-route-caret',
          width: 10, height: 10, viewBox: '0 0 16 16', fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': true, focusable: 'false',
        }, h('path', { d: 'M4.5 6.5 8 10l3.5-3.5' }));
        const submenuArrowGlyph = h('svg', {
          width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': true, focusable: 'false',
        }, h('path', { d: 'M6 4l4 4-4 4' }));
        const checkGlyph = h('svg', {
          width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': true, focusable: 'false',
        }, h('path', { d: 'M3.5 8.5 6.5 11.5 12.5 4.5' }));

        const renderRouteTrigger = (role, display, active, routeRef) => {
          const roleLabel = role === 'planner' ? t('planner') : t('executor');
          const tooltip = actionDisabled
            ? `${roleLabel}: ${display.canonical} · ${t('lockedWhileRunning')}`
            : `${roleLabel}: ${display.canonical} · ${t('pickerHint')}`;
          return h('button', {
            ref: routeRef,
            type: 'button',
            className: 'antigravity-orch-route-btn',
            'data-role': role,
            'data-active': active ? 'true' : undefined,
            disabled: actionDisabled || !runRemoteCommand || !sessionId,
            'aria-haspopup': 'listbox',
            'aria-expanded': openRole === role ? 'true' : 'false',
            title: tooltip,
            onClick: (event) => openPicker(role, event),
          },
          display.providerLabel && h('span', { className: 'antigravity-orch-provider-tag' }, display.providerLabel),
          h('span', { className: 'antigravity-orch-model-wrap' },
            h('span', { className: 'antigravity-orch-model-name' }, display.modelLabel),
            display.effortLabel && h('span', { className: 'antigravity-orch-effort-tag' }, display.effortLabel)),
          routeCaretGlyph);
        };

        let popoverElement = null;
        if (enabled && openRole) {
          const roleRoute = openRole === 'planner' ? state?.planner : state?.executor;
          const groups = Array.isArray(catalogState.groups) ? catalogState.groups : [];
          const totalModels = groups.reduce((acc, g) => acc + (Array.isArray(g?.models) ? g.models.length : 0), 0);
          const needle = query.trim().toLowerCase();
          const filteredGroups = groups
            .map((group) => {
              const gName = String(group?.name || group?.id || '');
              const gId = String(group?.id || '');
              const models = (group?.models ?? []).filter((model) => {
                if (!needle) return true;
                const hay = `${gId} ${gName} ${model?.id || ''} ${model?.name || ''}`.toLowerCase();
                return hay.includes(needle);
              });
              return { ...group, models };
            })
            .filter((group) => group.models.length > 0);

          const hoveredEntry = hoveredModel
            ? findCatalogModel(groups, hoveredModel.provider, hoveredModel.model)
            : null;
          const hoveredProvider = hoveredEntry?.group?.id ?? hoveredModel?.provider ?? null;
          const hoveredModelId = hoveredEntry?.model?.id ?? hoveredModel?.model ?? null;
          const hoveredModelObj = hoveredEntry?.model ?? null;
          const efforts = hoveredModelObj?.reasoning?.efforts ?? [];
          const defaultEffort = hoveredModelObj?.reasoning?.defaultEffort;
          const matchesRoleModel = Boolean(
            roleRoute?.provider && roleRoute?.model
            && hoveredProvider === roleRoute.provider
            && hoveredModelId === roleRoute.model,
          );
          const activeEffortId = matchesRoleModel
            ? (roleRoute?.reasoningEffort ?? defaultEffort ?? null)
            : (defaultEffort ?? null);

          const winW = typeof window !== 'undefined' && typeof window.innerWidth === 'number' ? window.innerWidth : 1024;
          const winH = typeof window !== 'undefined' && typeof window.innerHeight === 'number' ? window.innerHeight : 768;
          const popLeft = anchorRect
            ? Math.max(12, Math.min(anchorRect.left, winW - 284))
            : 12;
          const popBottom = anchorRect ? Math.max(12, winH - anchorRect.top + 6) : 56;
          const popMaxHeight = anchorRect ? Math.max(180, anchorRect.top - 16) : 380;
          const flipLeft = Boolean(anchorRect && (popLeft + 272 + 168 > winW - 12));
          const shellStyle = flipLeft
            ? { right: `${Math.max(12, Math.round(winW - (anchorRect.left + anchorRect.width)))}px`, bottom: `${Math.round(popBottom)}px` }
            : { left: `${Math.round(popLeft)}px`, bottom: `${Math.round(popBottom)}px` };

          const clearHovered = () => {
            hoveredRowRef.current = null;
            setHoveredModel(null);
          };

          const handleListScroll = () => {
            if (!hoveredModel || !hoveredRowRef.current) return;
            const listRect = pickerListRef.current?.getBoundingClientRect?.();
            const rowRect = hoveredRowRef.current?.getBoundingClientRect?.();
            if (listRect && rowRect && (rowRect.bottom <= listRect.top || rowRect.top >= listRect.bottom)) {
              clearHovered();
              return;
            }
            const nextTop = computeSubmenuTop(hoveredRowRef.current, efforts.length, defaultEffort === undefined);
            if (nextTop !== hoveredModel.top) {
              setHoveredModel((prev) => (prev ? { ...prev, top: nextTop } : prev));
            }
          };

          const popoverNode = h('div', {
            ref: popoverRef,
            className: 'antigravity-orch-menu-shell',
            'data-role': openRole,
            'data-flip': flipLeft ? 'left' : undefined,
            style: shellStyle,
            onMouseLeave: clearHovered,
          },
          h('style', null, orchStyles),
          h('div', {
            ref: mainPopoverRef,
            className: 'antigravity-orch-popover',
            role: 'dialog',
            'aria-label': openRole === 'planner' ? t('pickPlanner') : t('pickExecutor'),
            style: { maxHeight: `${Math.round(popMaxHeight)}px` },
          },
          h('div', {
            className: 'antigravity-orch-picker-head',
            onMouseEnter: clearHovered,
          },
          h('span', null, openRole === 'planner' ? t('pickPlanner') : t('pickExecutor')),
          h('button', {
            type: 'button',
            className: 'antigravity-orch-picker-refresh',
            disabled: catalogState.status === 'loading',
            onClick: () => void loadCatalog(true),
          }, t('refreshModels'))),
          (totalModels > 6 || query !== '') && h('div', {
            className: 'antigravity-orch-picker-search-wrap',
            onMouseEnter: clearHovered,
          },
          h('input', {
            type: 'search',
            className: 'antigravity-orch-picker-search',
            placeholder: t('searchModels'),
            value: query,
            onChange: (event) => {
              clearHovered();
              setQuery(event?.target?.value ?? '');
            },
          })),
          h('div', {
            ref: pickerListRef,
            className: 'antigravity-orch-picker-list',
            role: 'listbox',
            onScroll: handleListScroll,
          },
          catalogState.status === 'loading' && groups.length === 0
            ? h('div', { className: 'antigravity-orch-picker-empty' }, t('loadingModels'))
            : catalogState.status === 'error' && groups.length === 0
              ? h('div', { className: 'antigravity-orch-picker-empty' }, catalogState.error || t('modelsError'))
              : filteredGroups.length === 0
                ? h('div', { className: 'antigravity-orch-picker-empty' }, t('noModels'))
                : filteredGroups.map((group) => h('div', { key: group.id },
                  h('div', { className: 'antigravity-orch-picker-group' }, group.name || group.id),
                  group.models.map((model) => {
                    const isCurrent = roleRoute?.provider === group.id && roleRoute?.model === model.id;
                    const hasEfforts = Array.isArray(model.reasoning?.efforts) && model.reasoning.efforts.length > 0;
                    const isSubmenuOpen = Boolean(hoveredModel && hoveredModel.provider === group.id && hoveredModel.model === model.id && hasEfforts);
                    const rowEffortLabel = isCurrent
                      ? formatEffortLabel(roleRoute?.reasoningEffort ?? model.reasoning?.defaultEffort, model)
                      : formatEffortLabel(model.reasoning?.defaultEffort, model);
                    return h('button', {
                      key: `${group.id}/${model.id}`,
                      type: 'button',
                      role: 'option',
                      className: 'antigravity-orch-picker-item',
                      'aria-selected': isCurrent ? 'true' : 'false',
                      'data-current': isCurrent ? 'true' : undefined,
                      'data-submenu-open': isSubmenuOpen ? 'true' : undefined,
                      'data-provider': group.id,
                      'data-model': model.id,
                      onMouseEnter: (event) => {
                        if (hasEfforts) {
                          hoveredRowRef.current = event?.currentTarget ?? null;
                          const top = computeSubmenuTop(
                            event?.currentTarget,
                            model.reasoning.efforts.length,
                            model.reasoning?.defaultEffort === undefined,
                          );
                          setHoveredModel({ provider: group.id, model: model.id, top });
                        } else {
                          clearHovered();
                        }
                      },
                      onClick: () => {
                        const directEffort = isCurrent
                          ? (roleRoute?.reasoningEffort ?? model.reasoning?.defaultEffort ?? undefined)
                          : (model.reasoning?.defaultEffort ?? undefined);
                        selectRoute(openRole, group.id, model.id, directEffort);
                      },
                    },
                    h('span', { className: 'antigravity-orch-picker-item-main', title: `${group.id}/${model.id}` },
                      h('span', { className: 'antigravity-orch-picker-item-name' }, model.name || model.id),
                      rowEffortLabel && h('span', { className: 'antigravity-orch-picker-item-effort' }, rowEffortLabel)),
                    hasEfforts
                      ? h('span', { className: 'antigravity-orch-picker-item-arrow' }, submenuArrowGlyph)
                      : (isCurrent ? h('span', { className: 'antigravity-orch-picker-item-arrow' }, checkGlyph) : null));
                  }))))),
          hoveredModel && efforts.length > 0 && hoveredProvider && hoveredModelId && h('div', {
            className: 'antigravity-orch-subpopover',
            role: 'menu',
            'aria-label': t('effortLabel'),
            style: { top: `${hoveredModel.top ?? 0}px` },
          },
          defaultEffort === undefined && h('button', {
            key: '__default__',
            type: 'button',
            role: 'menuitemradio',
            className: 'antigravity-orch-effort-item',
            'data-active': activeEffortId === null ? 'true' : undefined,
            onClick: () => selectRoute(openRole, hoveredProvider, hoveredModelId, undefined),
          },
          h('span', null, t('effortDefault')),
          activeEffortId === null && checkGlyph),
          efforts.map((effort) => h('button', {
            key: effort.id,
            type: 'button',
            role: 'menuitemradio',
            className: 'antigravity-orch-effort-item',
            'data-effort': effort.id,
            'data-active': activeEffortId === effort.id ? 'true' : undefined,
            onClick: () => selectRoute(openRole, hoveredProvider, hoveredModelId, effort.id),
          },
          h('span', null, effort.name || effort.id),
          activeEffortId === effort.id && checkGlyph))));

          const createPortalFn = getCreatePortal();
          popoverElement = createPortalFn && typeof document !== 'undefined' && document.body
            ? createPortalFn(popoverNode, document.body)
            : popoverNode;
        }

        return h('div', { className: 'antigravity-orch-dock' },
          h('style', null, orchStyles),
          enabled && h('div', { className: 'antigravity-orch-bar', 'data-phase': phase, title: barTooltip },
            h('div', { className: 'antigravity-orch-meta' },
              h('span', { className: 'antigravity-orch-phase', title: phaseHint },
                h('span', { className: 'antigravity-orch-dot', 'aria-hidden': true }),
                h('span', null, phaseLabel)),
              h('div', { className: 'antigravity-orch-routes', title: routeSummary },
                renderRouteTrigger('planner', plannerDisplay, phase !== 'executing', plannerBtnRef),
                h('span', { className: 'antigravity-orch-arrow', 'aria-hidden': true }, '→'),
                renderRouteTrigger('executor', executorDisplay, phase === 'executing', executorBtnRef))),
            runRemoteCommand && sessionId && h('div', { className: 'antigravity-orch-actions' },
              h('button', {
                type: 'button',
                className: 'antigravity-orch-icon-btn',
                disabled: actionDisabled,
                title: switchPhaseLabel,
                'aria-label': switchPhaseLabel,
                onClick: () => runQuick(phase === 'executing' ? '/orchestrator phase planning' : '/orchestrator phase executing'),
              }, swapGlyph, h('span', { className: 'antigravity-orch-sr' }, switchPhaseLabel)),
              h('button', {
                type: 'button', className: 'antigravity-orch-off-btn', disabled: actionDisabled,
                title: t('turnOff'), 'aria-label': t('turnOff'),
                onClick: () => runQuick('/orchestrator off', true),
              }, powerGlyph, h('span', null, t('turnOff'))))),
          popoverElement,
          renderCommandOutputBox({
            commandName: 'orchestrator',
            output,
            onDismiss: () => orchOutputStore.clear(sessionId),
            controls: feedbackControls,
            t,
          }));
      };
    }

    function clipDisplayTitle(raw, max = 35) {
      const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
      if (text.length <= max) return text;
      return `${text.slice(0, max)}...`;
    }

    function createSwarmDock(getRemoteRunner, openSwarmTab, usePresetVisible) {
      return function SwarmDock({ sessionId, useSession, useProjection, t }) {
        const state = typeof useProjection === 'function' ? useProjection(SWARM_PROJECTION_KEY) : null;
        const visible = usePresetVisible(sessionId, useProjection);
        const running = typeof useSession === 'function' ? Boolean(useSession((s) => s?.running)) : false;
        const { output, busy, setBusy, feedbackControls } = useCommandFeedback(swarmOutputStore, sessionId, running);

        const enabled = visible && Boolean(state?.enabled);
        if (!visible || (!enabled && !output)) return null;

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
        const fullTitle = typeof state?.title === 'string' ? state.title.trim() : '';
        const fullLabel = fullTitle ? `${t('badge')} · ${fullTitle}` : t('badge');
        const displayTitle = fullTitle ? clipDisplayTitle(fullTitle, 35) : '';
        const label = displayTitle ? `${t('badge')} · ${displayTitle}` : t('badge');
        const statsLine = `${workingCount} ${t('working')} · ${activeCount} ${t('members')} · ${state?.totalPosts ?? 0} ${t('posts')}`;

        return h('div', { className: 'antigravity-orch-dock' },
          h('style', null, orchStyles),
          enabled && h('div', { className: 'antigravity-orch-bar', title: fullLabel },
            h('div', { className: 'antigravity-orch-meta' },
              h('span', { className: 'antigravity-swarm-badge antigravity-swarm-dock-badge', title: fullLabel },
                h('span', { className: 'antigravity-swarm-dot', 'aria-hidden': true }),
                h('span', { className: 'antigravity-swarm-badge-text' }, label)),
              h('span', { className: 'antigravity-swarm-dock-stats', title: statsLine }, statsLine),
              pendingApprovals > 0 && h('span', { className: 'antigravity-orch-pill' }, `${pendingApprovals} ${t('approvalsPending')}`)),
            h('div', { className: 'antigravity-orch-actions' },
              typeof openSwarmTab === 'function' && sessionId && h('button', {
                type: 'button', className: 'antigravity-orch-btn', disabled: actionDisabled,
                onClick: () => openSwarmTab(sessionId),
              }, t('panel')),
              runRemoteCommand && sessionId && h('button', {
                type: 'button', className: 'antigravity-orch-off-btn', disabled: actionDisabled,
                title: t('turnOff'), 'aria-label': t('turnOff'),
                onClick: () => runQuick('/swarm off', true),
              }, renderPowerGlyph(), h('span', null, t('turnOff'))))),
          renderCommandOutputBox({
            commandName: 'swarm',
            output,
            onDismiss: () => swarmOutputStore.clear(sessionId),
            controls: feedbackControls,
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
        case 'paused': return t('statePaused');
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

    const SWARM_GRAPH_LAYOUTS = ['radial', 'spine', 'horizontal', 'indented'];
    const DEFAULT_SWARM_GRAPH_LAYOUT = 'radial';
    const SWARM_LAYOUT_STORAGE_KEY = 'dsh-antigravity:swarm-graph-layout';
    const SWARM_BOARD_SORT_STORAGE_KEY = 'dsh-antigravity:swarm-board-sort';
    const SWARM_MIN_READABLE_SCALE = 0.76;

    function readSavedBoardSort() {
      try {
        const saved = typeof window !== 'undefined' && window?.localStorage?.getItem?.(SWARM_BOARD_SORT_STORAGE_KEY);
        return saved === 'asc' || saved === 'desc' ? saved : 'desc';
      } catch {
        return 'desc';
      }
    }

    function saveBoardSort(order) {
      if (order !== 'asc' && order !== 'desc') return;
      try {
        if (typeof window !== 'undefined' && window?.localStorage?.setItem) {
          window.localStorage.setItem(SWARM_BOARD_SORT_STORAGE_KEY, order);
        }
      } catch {
        /* ignore storage errors */
      }
    }

    function readSavedSwarmLayout() {
      try {
        const saved = typeof window !== 'undefined' && window?.localStorage?.getItem?.(SWARM_LAYOUT_STORAGE_KEY);
        return SWARM_GRAPH_LAYOUTS.includes(saved) ? saved : DEFAULT_SWARM_GRAPH_LAYOUT;
      } catch {
        return DEFAULT_SWARM_GRAPH_LAYOUT;
      }
    }

    function saveSwarmLayout(mode) {
      if (!SWARM_GRAPH_LAYOUTS.includes(mode)) return;
      try {
        if (typeof window !== 'undefined' && window?.localStorage?.setItem) {
          window.localStorage.setItem(SWARM_LAYOUT_STORAGE_KEY, mode);
        }
      } catch {
        /* ignore storage errors */
      }
    }

    function buildQuadPaths(p0, ctrl, p2, bidirectional, halfGap = 2.8) {
      const dx = p2.x - p0.x;
      const dy = p2.y - p0.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;
      const quadStr = (sign, reverseDir) => {
        const ox = sign * halfGap * nx;
        const oy = sign * halfGap * ny;
        const sx = p0.x + ox;
        const sy = p0.y + oy;
        const cx = ctrl.x + ox;
        const cy = ctrl.y + oy;
        const ex = p2.x + ox;
        const ey = p2.y + oy;
        return reverseDir
          ? `M ${ex} ${ey} Q ${cx} ${cy} ${sx} ${sy}`
          : `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`;
      };
      if (!bidirectional) {
        return { forwardD: quadStr(0, false), reverseD: null };
      }
      return {
        forwardD: quadStr(-1, false),
        reverseD: quadStr(1, true),
      };
    }

    function filterSwarmForGraph(swarm, filterMode = 'default') {
      const members = Object.values(swarm?.members ?? {});
      const posts = Array.isArray(swarm?.posts) ? swarm.posts : [];
      const memberMap = new Map(members.map((m) => [m.name, m]));
      const parentOf = new Map();
      for (const m of members) {
        parentOf.set(m.name, m.parent && m.parent !== m.name && memberMap.has(m.parent) ? m.parent : 'coordinator');
      }

      const validIds = new Set(['coordinator', ...memberMap.keys()]);
      const commNodeIds = new Set();
      for (const p of posts) {
        if (!validIds.has(p.from)) continue;
        for (const target of p.to ?? []) {
          if (!validIds.has(target) || p.from === target) continue;
          commNodeIds.add(p.from);
          commNodeIds.add(target);
        }
      }

      const protectedFromDefault = new Set();
      const markAncestors = (name, targetSet) => {
        let cur = name;
        const seen = new Set();
        while (cur && cur !== 'coordinator' && !seen.has(cur)) {
          seen.add(cur);
          targetSet.add(cur);
          cur = parentOf.get(cur);
        }
      };

      let activeCount = 0;
      let killedCount = 0;
      for (const m of members) {
        const isKilled = m.state === 'killed';
        if (isKilled) killedCount += 1;
        else activeCount += 1;
        if (!isKilled || commNodeIds.has(m.name)) {
          markAncestors(m.name, protectedFromDefault);
        }
      }

      const silentKilledIds = new Set();
      for (const m of members) {
        if (m.state === 'killed' && !commNodeIds.has(m.name) && !protectedFromDefault.has(m.name)) {
          silentKilledIds.add(m.name);
        }
      }

      const keptIds = new Set();
      if (filterMode === 'active') {
        for (const m of members) {
          if (m.state !== 'killed') markAncestors(m.name, keptIds);
        }
      } else if (filterMode === 'all') {
        for (const m of members) keptIds.add(m.name);
      } else {
        for (const m of members) {
          if (!silentKilledIds.has(m.name)) keptIds.add(m.name);
        }
      }

      const filteredMembers = {};
      for (const m of members) {
        if (keptIds.has(m.name)) filteredMembers[m.name] = m;
      }

      return {
        filteredSwarm: swarm ? { ...swarm, members: filteredMembers } : swarm,
        totalMembers: members.length,
        activeCount,
        killedCount,
        silentKilledCount: silentKilledIds.size,
        hiddenCount: members.length - keptIds.size,
      };
    }

    function buildSwarmGraphTopology(swarm, t) {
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
      calcSpan('coordinator');

      let maxDepth = 0;
      for (const d of depthOf.values()) {
        if (d > maxDepth) maxDepth = d;
      }

      const makePairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
      const hierarchyPairs = [];
      const hierarchyPairSet = new Map();
      for (const [parentId, kids] of treeChildren.entries()) {
        for (const kidId of kids) {
          const pairKey = makePairKey(parentId, kidId);
          const item = { key: `h:${parentId}:${kidId}`, pairKey, parentId, childId: kidId };
          hierarchyPairs.push(item);
          hierarchyPairSet.set(pairKey, item);
        }
      }

      const rawPairs = new Map();
      const validIds = new Set(['coordinator', ...memberMap.keys()]);
      for (const p of posts) {
        if (!validIds.has(p.from)) continue;
        for (const target of p.to ?? []) {
          if (!validIds.has(target) || p.from === target) continue;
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
      const commSpecs = [];
      for (const [pairKey, entry] of rawPairs.entries()) {
        const bidirectional = entry.abCount > 0 && entry.baCount > 0;
        let fromId;
        let toId;
        if (!bidirectional) {
          fromId = entry.abCount > 0 ? entry.a : entry.b;
          toId = entry.abCount > 0 ? entry.b : entry.a;
        } else if (entry.a === 'coordinator') {
          fromId = 'coordinator';
          toId = entry.b;
        } else if (entry.b === 'coordinator') {
          fromId = 'coordinator';
          toId = entry.a;
        } else {
          const da = depthOf.get(entry.a) || 0;
          const db = depthOf.get(entry.b) || 0;
          if (da !== db) {
            fromId = da < db ? entry.a : entry.b;
            toId = da < db ? entry.b : entry.a;
          } else {
            fromId = entry.firstSender;
            toId = entry.firstSender === entry.a ? entry.b : entry.a;
          }
        }
        const hierInfo = hierarchyPairSet.get(pairKey);
        commSpecs.push({
          key: pairKey,
          bidirectional,
          fromId,
          toId,
          isHierarchy: Boolean(hierInfo),
          hierParentId: hierInfo?.parentId ?? null,
          hierChildId: hierInfo?.childId ?? null,
        });
      }

      const makeNode = (nodeId, x, y) => {
        const member = memberMap.get(nodeId);
        return nodeId === 'coordinator'
          ? {
            name: 'coordinator',
            x,
            y,
            label: `@${t('coordinator')}`,
            sub: swarm?.title || 'coordinator',
            state: 'working',
            isRoot: true,
          }
          : {
            name: nodeId,
            x,
            y,
            label: `@${nodeId}`,
            sub: formatShortRoute(member?.model) || member?.workspace || '',
            state: member?.state || 'waiting',
            isRoot: false,
          };
      };

      return {
        members,
        memberMap,
        treeChildren,
        depthOf,
        span,
        maxDepth,
        hierarchyPairs,
        commPairKeys,
        commSpecs,
        makeNode,
      };
    }

    function computeRadialGraphLayout(topo) {
      const nodeW = 148;
      const nodeH = 50;
      const { memberMap, treeChildren, depthOf, span, maxDepth, commSpecs, makeNode } = topo;
      const positions = new Map();
      const topKids = treeChildren.get('coordinator') ?? [];

      if (topo.members.length === 0) {
        positions.set('coordinator', makeNode('coordinator', 210, 150));
        return { mode: 'radial', width: 420, height: 300, nodeW, nodeH, positions, hierPaths: [], commPaths: [] };
      }

      if (topo.members.length === 1 && topKids.length === 1) {
        positions.set('coordinator', makeNode('coordinator', 210, 96));
        positions.set(topKids[0], makeNode(topKids[0], 210, 214));
      } else {
        const rawPts = new Map([['coordinator', { x: 0, y: 0 }]]);
        const placedList = [{ x: 0, y: 0 }];
        const gapW = nodeW + 14;
        const gapH = nodeH + 14;
        const collidesWithAny = (ringPts) => {
          for (let i = 0; i < ringPts.length; i += 1) {
            const p = ringPts[i];
            for (const q of placedList) {
              if (Math.abs(p.x - q.x) < gapW && Math.abs(p.y - q.y) < gapH) return true;
            }
            for (let j = i + 1; j < ringPts.length; j += 1) {
              const q = ringPts[j];
              if (Math.abs(p.x - q.x) < gapW && Math.abs(p.y - q.y) < gapH) return true;
            }
          }
          return false;
        };

        const placeRing = (ids, startRx, startRy, angleOfMap, angleOffset = 0) => {
          let rx = startRx;
          let ry = startRy;
          let ringPts = [];
          for (let iter = 0; iter < 100; iter += 1) {
            ringPts = ids.map((id, i) => {
              const ang = angleOfMap ? (angleOfMap.get(id) || 0) : (-Math.PI / 2 + angleOffset + (i / ids.length) * Math.PI * 2);
              return { id, x: rx * Math.cos(ang), y: ry * Math.sin(ang) };
            });
            if (!collidesWithAny(ringPts)) break;
            rx += 14;
            ry += 14;
          }
          for (const pt of ringPts) {
            rawPts.set(pt.id, { x: pt.x, y: pt.y });
            placedList.push({ x: pt.x, y: pt.y });
          }
          return { rx, ry };
        };

        const chunkArray = (list, firstCap, nextCap) => {
          const out = [];
          let idx = 0;
          while (idx < list.length) {
            const cap = out.length === 0 ? firstCap : nextCap;
            out.push(list.slice(idx, idx + cap));
            idx += cap;
          }
          return out;
        };

        if (maxDepth === 1 && topKids.length > 5) {
          const workingKids = [];
          const otherActiveKids = [];
          const killedKids = [];
          for (const id of topKids) {
            const st = memberMap.get(id)?.state;
            if (st === 'killed') killedKids.push(id);
            else if (st === 'working') workingKids.push(id);
            else otherActiveKids.push(id);
          }
          const activeKids = [...workingKids, ...otherActiveKids];
          const rings = [
            ...chunkArray(activeKids, 8, 12),
            ...chunkArray(killedKids, 12, 16),
          ];
          let prevRx = 0;
          let prevRy = 0;
          for (let r = 0; r < rings.length; r += 1) {
            const ringIds = rings[r];
            if (ringIds.length === 0) continue;
            const startRx = r === 0 ? 165 : prevRx + 152;
            const startRy = r === 0 ? 145 : prevRy + 126;
            const angleOffset = r % 2 === 1 ? Math.PI / ringIds.length : 0;
            const placed = placeRing(ringIds, startRx, startRy, null, angleOffset);
            prevRx = placed.rx;
            prevRy = placed.ry;
          }
        } else {
          const leafKilledTop = maxDepth >= 2 && topKids.length >= 8
            ? topKids.filter((id) => memberMap.get(id)?.state === 'killed' && (treeChildren.get(id)?.length ?? 0) === 0)
            : [];
          const leafKilledSet = new Set(leafKilledTop);
          const getRadialKids = (parentId) => {
            const kids = treeChildren.get(parentId) ?? [];
            return parentId === 'coordinator' && leafKilledSet.size > 0
              ? kids.filter((id) => !leafKilledSet.has(id))
              : kids;
          };

          const angleOf = new Map([['coordinator', 0]]);
          const assignWedges = (parentId, wStart, wEnd) => {
            const kids = getRadialKids(parentId);
            if (kids.length === 0) return;
            if (kids.length === 1) {
              const k = kids[0];
              angleOf.set(k, (wStart + wEnd) / 2);
              assignWedges(k, wStart, wEnd);
              return;
            }
            let totalW = 0;
            for (const k of kids) totalW += Math.max(1, span.get(k) || 1);
            let cursor = wStart;
            for (const k of kids) {
              const share = ((Math.max(1, span.get(k) || 1)) / totalW) * (wEnd - wStart);
              const mid = cursor + share / 2;
              angleOf.set(k, mid);
              assignWedges(k, cursor, cursor + share);
              cursor += share;
            }
          };
          assignWedges('coordinator', -Math.PI / 2, -Math.PI / 2 + Math.PI * 2);

          const nodesByDepth = [];
          for (let d = 0; d <= maxDepth; d += 1) nodesByDepth.push([]);
          for (const [id, d] of depthOf.entries()) {
            if (d === 1 && leafKilledSet.has(id)) continue;
            nodesByDepth[d].push(id);
          }

          let prevRx = 0;
          let prevRy = 0;
          for (let d = 1; d <= maxDepth; d += 1) {
            const ids = nodesByDepth[d];
            if (!ids || ids.length === 0) continue;
            const startRx = d === 1 ? 148 : prevRx + 148;
            const startRy = d === 1 ? 174 : prevRy + 128;
            const placed = placeRing(ids, startRx, startRy, angleOf);
            prevRx = placed.rx;
            prevRy = placed.ry;
          }

          if (leafKilledTop.length > 0) {
            const outerRings = chunkArray(leafKilledTop, 12, 16);
            for (let r = 0; r < outerRings.length; r += 1) {
              const ringIds = outerRings[r];
              const placed = placeRing(ringIds, prevRx + 152, prevRy + 126, null, Math.PI / ringIds.length);
              prevRx = placed.rx;
              prevRy = placed.ry;
            }
          }
        }

        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const p of rawPts.values()) {
          if (p.x - nodeW / 2 < minX) minX = p.x - nodeW / 2;
          if (p.x + nodeW / 2 > maxX) maxX = p.x + nodeW / 2;
          if (p.y - nodeH / 2 < minY) minY = p.y - nodeH / 2;
          if (p.y + nodeH / 2 > maxY) maxY = p.y + nodeH / 2;
        }
        const hasPeerArcs = commSpecs.some((c) => c.fromId !== 'coordinator' && c.toId !== 'coordinator' && !c.isHierarchy);
        const pad = hasPeerArcs ? 54 : 40;
        const width = Math.max(420, Math.round(maxX - minX + pad * 2));
        const height = Math.max(300, Math.round(maxY - minY + pad * 2));
        const shiftX = (width - (maxX + minX)) / 2;
        const shiftY = (height - (maxY + minY)) / 2;
        for (const [id, p] of rawPts.entries()) {
          positions.set(id, makeNode(id, p.x + shiftX, p.y + shiftY));
        }

        return finalizeRadialEdges(positions, width, height, nodeW, nodeH, topo);
      }

      return finalizeRadialEdges(positions, 420, 300, nodeW, nodeH, topo);
    }

    function finalizeRadialEdges(positions, width, height, nodeW, nodeH, topo) {
      const { hierarchyPairs, commPairKeys, commSpecs } = topo;
      const coord = positions.get('coordinator') ?? { x: width / 2, y: height / 2 };
      const buildRadialEdge = (fromId, toId, isHubOrHier, bidirectional) => {
        const a = positions.get(fromId);
        const b = positions.get(toId);
        if (!a || !b) return { forwardD: '', reverseD: null };
        if (isHubOrHier) {
          const p0 = clipToRectEdge(b, a, nodeW / 2 + 2, nodeH / 2 + 2);
          const p2 = clipToRectEdge(a, b, nodeW / 2 + 2, nodeH / 2 + 2);
          return buildQuadPaths(p0, { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 }, p2, bidirectional, 2.8);
        }
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const vx = mx - coord.x;
        const vy = my - coord.y;
        const vl = Math.hypot(vx, vy);
        let ctrl;
        if (vl < 8) {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          ctrl = { x: mx + (-dy / dist) * 70, y: my + (dx / dist) * 70 };
        } else {
          ctrl = { x: mx + (vx / vl) * 38, y: my + (vy / vl) * 38 };
        }
        const p0 = clipToRectEdge(ctrl, a, nodeW / 2 + 2, nodeH / 2 + 2);
        const p2 = clipToRectEdge(ctrl, b, nodeW / 2 + 2, nodeH / 2 + 2);
        return buildQuadPaths(p0, ctrl, p2, bidirectional, 2.8);
      };

      const hierPaths = [];
      for (const h of hierarchyPairs) {
        if (commPairKeys.has(h.pairKey)) continue;
        hierPaths.push({ key: h.key, d: buildRadialEdge(h.parentId, h.childId, true, false).forwardD });
      }
      const commPaths = commSpecs.map((ch) => {
        const isHubOrHier = ch.isHierarchy || ch.fromId === 'coordinator' || ch.toId === 'coordinator';
        return { key: ch.key, bidirectional: ch.bidirectional, ...buildRadialEdge(ch.fromId, ch.toId, isHubOrHier, ch.bidirectional) };
      });
      return { mode: 'radial', width, height, nodeW, nodeH, positions, hierPaths, commPaths };
    }

    function computeSpineGraphLayout(topo) {
      const nodeW = 148;
      const nodeH = 50;
      const rowGap = 22;
      const pitchY = nodeH + rowGap;
      const { treeChildren, maxDepth, hierarchyPairs, commPairKeys, commSpecs, makeNode } = topo;
      const maxExtraIndent = Math.min(2, Math.max(0, maxDepth - 1)) * 14;
      const leftX = 118 + maxExtraIndent;
      const spineX = leftX + 104;
      const rightX = spineX + 104;
      const width = rightX + 118 + maxExtraIndent;

      const positions = new Map([['coordinator', makeNode('coordinator', spineX, 48)]]);
      const sideOf = new Map();
      const colY = { left: 116, right: 116 };

      const placeSub = (id, side, depth) => {
        const indent = Math.min(2, Math.max(0, depth - 1)) * 14;
        const cx = side === 'left' ? leftX - indent : rightX + indent;
        const cy = colY[side];
        colY[side] += pitchY;
        sideOf.set(id, side);
        positions.set(id, makeNode(id, cx, cy));
        for (const kid of treeChildren.get(id) ?? []) {
          placeSub(kid, side, depth + 1);
        }
      };

      for (const topKid of treeChildren.get('coordinator') ?? []) {
        const side = colY.left <= colY.right ? 'left' : 'right';
        placeSub(topKid, side, 1);
      }

      const hasWorkers = (treeChildren.get('coordinator') ?? []).length > 0;
      const maxBottom = hasWorkers
        ? Math.max(73, colY.left - rowGap + nodeH / 2, colY.right - rowGap + nodeH / 2)
        : 73;
      const height = Math.max(250, Math.round(maxBottom + 36));
      const root = positions.get('coordinator');

      const spinePath = (workerId, oy, reverse) => {
        const w = positions.get(workerId);
        const side = sideOf.get(workerId);
        const sx = spineX + (side === 'left' ? -Math.abs(oy) : Math.abs(oy));
        const sy = root.y + nodeH / 2;
        const ex = side === 'left' ? w.x + nodeW / 2 + 1 : w.x - nodeW / 2 - 1;
        const ey = w.y + oy;
        const dirX = side === 'left' ? -1 : 1;
        const r = 8;
        return reverse
          ? `M ${ex} ${ey} L ${sx + dirX * r} ${ey} Q ${sx} ${ey} ${sx} ${ey - r} L ${sx} ${sy}`
          : `M ${sx} ${sy} L ${sx} ${ey - r} Q ${sx} ${ey} ${sx + dirX * r} ${ey} L ${ex} ${ey}`;
      };

      const subTreePath = (parentId, childId, off, reverse) => {
        const p = positions.get(parentId);
        const c = positions.get(childId);
        const side = sideOf.get(childId);
        const px = side === 'left' ? p.x + nodeW / 2 - 10 + off : p.x - nodeW / 2 + 10 + off;
        const py = p.y + nodeH / 2;
        const cx = side === 'left' ? c.x + nodeW / 2 + 1 : c.x - nodeW / 2 - 1;
        const cy = c.y + off;
        const dirX = side === 'left' ? -1 : 1;
        const r = 7;
        return reverse
          ? `M ${cx} ${cy} L ${px + dirX * r} ${cy} Q ${px} ${cy} ${px} ${cy - r} L ${px} ${py}`
          : `M ${px} ${py} L ${px} ${cy - r} Q ${px} ${cy} ${px + dirX * r} ${cy} L ${cx} ${cy}`;
      };

      const peerPath = (fromId, toId, bidirectional) => {
        const a = positions.get(fromId);
        const b = positions.get(toId);
        const sA = sideOf.get(fromId);
        const sB = sideOf.get(toId);
        if (sA && sB && sA !== sB && Math.abs(a.y - b.y) < 4) {
          const leftNode = a.x < b.x ? a : b;
          const rightNode = a.x < b.x ? b : a;
          const ltr = a === leftNode;
          const xL = leftNode.x + nodeW / 2 + 1;
          const xR = rightNode.x - nodeW / 2 - 1;
          const mk = (oy, rev) => (rev
            ? `M ${xR} ${leftNode.y + oy} L ${xL} ${leftNode.y + oy}`
            : `M ${xL} ${leftNode.y + oy} L ${xR} ${leftNode.y + oy}`);
          return bidirectional
            ? { forwardD: mk(-2.6, !ltr), reverseD: mk(2.6, ltr) }
            : { forwardD: mk(0, !ltr), reverseD: null };
        }
        if (sA && sA === sB) {
          const sign = sA === 'left' ? -1 : 1;
          const xA = sA === 'left' ? a.x - nodeW / 2 - 1 : a.x + nodeW / 2 + 1;
          const xB = sB === 'left' ? b.x - nodeW / 2 - 1 : b.x + nodeW / 2 + 1;
          const bow = Math.min(34, 18 + Math.abs(b.y - a.y) * 0.08);
          const ctrl = { x: (xA + xB) / 2 + sign * bow, y: (a.y + b.y) / 2 };
          return buildQuadPaths({ x: xA, y: a.y }, ctrl, { x: xB, y: b.y }, bidirectional, 2.5);
        }
        const ctrl = { x: spineX, y: (a.y + b.y) / 2 };
        const p0 = clipToRectEdge(ctrl, a, nodeW / 2 + 2, nodeH / 2 + 2);
        const p2 = clipToRectEdge(ctrl, b, nodeW / 2 + 2, nodeH / 2 + 2);
        return buildQuadPaths(p0, ctrl, p2, bidirectional, 2.5);
      };

      const hierLookup = new Map(hierarchyPairs.map((h) => [h.pairKey, h]));
      const hierPaths = [];
      for (const h of hierarchyPairs) {
        if (commPairKeys.has(h.pairKey)) continue;
        hierPaths.push({
          key: h.key,
          d: h.parentId === 'coordinator' ? spinePath(h.childId, 0, false) : subTreePath(h.parentId, h.childId, 0, false),
        });
      }

      const commPaths = commSpecs.map((ch) => {
        const h = hierLookup.get(ch.key);
        if (h) {
          const down = ch.fromId === h.parentId;
          if (h.parentId === 'coordinator') {
            return ch.bidirectional
              ? { key: ch.key, bidirectional: true, forwardD: spinePath(h.childId, -2.6, !down), reverseD: spinePath(h.childId, 2.6, down) }
              : { key: ch.key, bidirectional: false, forwardD: spinePath(h.childId, 0, !down), reverseD: null };
          }
          return ch.bidirectional
            ? { key: ch.key, bidirectional: true, forwardD: subTreePath(h.parentId, h.childId, -2.4, !down), reverseD: subTreePath(h.parentId, h.childId, 2.4, down) }
            : { key: ch.key, bidirectional: false, forwardD: subTreePath(h.parentId, h.childId, 0, !down), reverseD: null };
        }
        return { key: ch.key, bidirectional: ch.bidirectional, ...peerPath(ch.fromId, ch.toId, ch.bidirectional) };
      });

      return { mode: 'spine', width, height, nodeW, nodeH, positions, hierPaths, commPaths };
    }

    function computeHorizontalGraphLayout(topo) {
      const nodeW = 148;
      const nodeH = 50;
      const pitchX = 192;
      const pitchY = 66;
      const padX = 24;
      const padY = 28;
      const { treeChildren, depthOf, span, maxDepth, hierarchyPairs, commPairKeys, commSpecs, makeNode } = topo;
      const totalUnits = span.get('coordinator') || 1;
      const positions = new Map();

      const place = (id, topUnit) => {
        const mySpan = span.get(id) || 1;
        const depth = depthOf.get(id) || 0;
        positions.set(id, makeNode(id, padX + nodeW / 2 + depth * pitchX, padY + (topUnit + mySpan / 2) * pitchY));
        let cursor = topUnit;
        for (const kid of treeChildren.get(id) ?? []) {
          place(kid, cursor);
          cursor += span.get(kid) || 1;
        }
      };
      place('coordinator', 0);

      const width = Math.max(400, Math.round(padX * 2 + nodeW + maxDepth * pitchX + 44));
      const height = Math.max(250, Math.round(padY * 2 + totalUnits * pitchY));
      const hCubic = (p, c, oy, rev) => {
        const x1 = p.x + nodeW / 2 + 1;
        const x2 = c.x - nodeW / 2 - 1;
        const midX = (x1 + x2) / 2;
        const y1 = p.y + oy;
        const y2 = c.y + oy;
        return rev
          ? `M ${x2} ${y2} C ${midX} ${y2}, ${midX} ${y1}, ${x1} ${y1}`
          : `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
      };

      const hierLookup = new Map(hierarchyPairs.map((h) => [h.pairKey, h]));
      const hierPaths = [];
      for (const h of hierarchyPairs) {
        if (commPairKeys.has(h.pairKey)) continue;
        hierPaths.push({ key: h.key, d: hCubic(positions.get(h.parentId), positions.get(h.childId), 0, false) });
      }

      const commPaths = commSpecs.map((ch) => {
        const h = hierLookup.get(ch.key);
        if (h) {
          const p = positions.get(h.parentId);
          const c = positions.get(h.childId);
          const fwdRight = ch.fromId === h.parentId;
          return ch.bidirectional
            ? { key: ch.key, bidirectional: true, forwardD: hCubic(p, c, -2.6, !fwdRight), reverseD: hCubic(p, c, 2.6, fwdRight) }
            : { key: ch.key, bidirectional: false, forwardD: hCubic(p, c, 0, !fwdRight), reverseD: null };
        }
        const a = positions.get(ch.fromId);
        const b = positions.get(ch.toId);
        if (Math.abs(a.x - b.x) < 4) {
          const xEdge = a.x + nodeW / 2 + 1;
          const bow = Math.min(36, 18 + Math.abs(b.y - a.y) * 0.14);
          const ctrl = { x: xEdge + bow, y: (a.y + b.y) / 2 };
          return { key: ch.key, bidirectional: ch.bidirectional, ...buildQuadPaths({ x: xEdge, y: a.y }, ctrl, { x: xEdge, y: b.y }, ch.bidirectional, 2.5) };
        }
        const ctrl = { x: (a.x + b.x) / 2, y: Math.max(8, Math.min(a.y, b.y) - 24) };
        const p0 = clipToRectEdge(ctrl, a, nodeW / 2 + 2, nodeH / 2 + 2);
        const p2 = clipToRectEdge(ctrl, b, nodeW / 2 + 2, nodeH / 2 + 2);
        return { key: ch.key, bidirectional: ch.bidirectional, ...buildQuadPaths(p0, ctrl, p2, ch.bidirectional, 2.5) };
      });

      return { mode: 'horizontal', width, height, nodeW, nodeH, positions, hierPaths, commPaths };
    }

    function computeIndentedGraphLayout(topo) {
      const nodeW = 148;
      const nodeH = 50;
      const pitchY = 62;
      const indentStep = 24;
      const baseLeft = 24;
      const padY = 26;
      const { treeChildren, depthOf, hierarchyPairs, commSpecs, makeNode } = topo;
      const order = [];
      const walk = (id) => {
        order.push(id);
        for (const kid of treeChildren.get(id) ?? []) walk(kid);
      };
      walk('coordinator');

      let maxRight = 0;
      const positions = new Map();
      order.forEach((id, idx) => {
        const depth = depthOf.get(id) || 0;
        const cx = baseLeft + depth * indentStep + nodeW / 2;
        const cy = padY + nodeH / 2 + idx * pitchY;
        if (cx + nodeW / 2 > maxRight) maxRight = cx + nodeW / 2;
        positions.set(id, makeNode(id, cx, cy));
      });

      const railX = maxRight + 12;
      const sortedComms = [...commSpecs].sort((u, v) => {
        const du = Math.abs(positions.get(u.fromId).y - positions.get(u.toId).y);
        const dv = Math.abs(positions.get(v.fromId).y - positions.get(v.toId).y);
        return du - dv;
      });

      const width = Math.max(340, Math.round(railX + 34 + Math.min(110, sortedComms.length * 11)));
      const height = Math.max(250, Math.round(padY * 2 + Math.max(0, order.length - 1) * pitchY + nodeH));

      const hierPaths = hierarchyPairs.map((h) => {
        const p = positions.get(h.parentId);
        const c = positions.get(h.childId);
        const px = p.x - nodeW / 2 + 12;
        const py = p.y + nodeH / 2;
        const cx = c.x - nodeW / 2 - 1;
        const cy = c.y;
        return {
          key: h.key,
          d: `M ${px} ${py} L ${px} ${cy - 6} Q ${px} ${cy} ${px + 6} ${cy} L ${cx} ${cy}`,
        };
      });

      const commPaths = sortedComms.map((ch, idx) => {
        const a = positions.get(ch.fromId);
        const b = positions.get(ch.toId);
        const ax = a.x + nodeW / 2 + 2;
        const bx = b.x + nodeW / 2 + 2;
        const spanNorm = Math.abs(b.y - a.y) / Math.max(1, height);
        const arcOut = railX + 18 + (idx % 6) * 11 + spanNorm * 46;
        const mk = (oy, rev) => {
          const sx = ax;
          const sy = a.y + oy;
          const ex = bx;
          const ey = b.y + oy;
          const c1x = arcOut + oy * 1.4;
          const c2x = arcOut + oy * 1.4;
          return rev
            ? `M ${ex} ${ey} C ${c2x} ${ey}, ${c1x} ${sy}, ${sx} ${sy}`
            : `M ${sx} ${sy} C ${c1x} ${sy}, ${c2x} ${ey}, ${ex} ${ey}`;
        };
        return ch.bidirectional
          ? { key: ch.key, bidirectional: true, forwardD: mk(-2.5, false), reverseD: mk(2.5, true) }
          : { key: ch.key, bidirectional: false, forwardD: mk(0, false), reverseD: null };
      });

      return { mode: 'indented', width, height, nodeW, nodeH, positions, hierPaths, commPaths };
    }

    function computeSwarmGraphLayout(swarm, t, requestedMode = DEFAULT_SWARM_GRAPH_LAYOUT) {
      const mode = SWARM_GRAPH_LAYOUTS.includes(requestedMode) ? requestedMode : DEFAULT_SWARM_GRAPH_LAYOUT;
      const topo = buildSwarmGraphTopology(swarm, t);
      switch (mode) {
        case 'spine': return computeSpineGraphLayout(topo);
        case 'horizontal': return computeHorizontalGraphLayout(topo);
        case 'indented': return computeIndentedGraphLayout(topo);
        case 'radial':
        default:
          return computeRadialGraphLayout(topo);
      }
    }

    function computeSwarmFocusView(layout, stageW, stageH) {
      const safeW = stageW > 40 ? stageW : 360;
      const safeH = stageH > 40 ? stageH : 480;
      const fitScale = Math.min(safeW / layout.width, safeH / layout.height);
      if (!Number.isFinite(fitScale) || fitScale <= 0 || fitScale >= SWARM_MIN_READABLE_SCALE) {
        return { scale: 1, tx: 0, ty: 0 };
      }
      const scale = Math.min(3.5, SWARM_MIN_READABLE_SCALE / fitScale);
      const coord = layout.positions.get('coordinator') ?? { x: layout.width / 2, y: layout.height / 2 };
      const visW = safeW / fitScale;
      const visH = safeH / fitScale;
      const leftU = (layout.width - visW) / 2;
      const topU = (layout.height - visH) / 2;

      if (layout.mode === 'radial') {
        return {
          scale,
          tx: layout.width / 2 - coord.x * scale,
          ty: layout.height / 2 - coord.y * scale,
        };
      }
      if (layout.mode === 'horizontal') {
        const tx = layout.width * scale <= visW
          ? layout.width / 2 - (layout.width / 2) * scale
          : (leftU + 16 / fitScale) - (coord.x - layout.nodeW / 2) * scale;
        const ty = layout.height * scale <= visH
          ? layout.height / 2 - (layout.height / 2) * scale
          : layout.height / 2 - coord.y * scale;
        return { scale, tx, ty };
      }
      // spine / indented: center horizontally and keep coordinator just below top toolbars
      const tx = layout.width / 2 - (layout.width / 2) * scale;
      const ty = layout.height * scale <= visH
        ? layout.height / 2 - (layout.height / 2) * scale
        : (topU + 66 / fitScale) - coord.y * scale;
      return { scale, tx, ty };
    }

    function SwarmGraphCanvas({ swarm, t }) {
      const reactMod = typeof require === 'function' ? require('react') : null;
      const useHookState = typeof reactMod?.useState === 'function' ? reactMod.useState : useState;
      const useHookRef = typeof reactMod?.useRef === 'function' ? reactMod.useRef : (init) => ({ current: init });
      const useHookEffect = typeof reactMod?.useEffect === 'function' ? reactMod.useEffect : () => {};

      const [layoutMode, setLayoutMode] = useHookState(() => readSavedSwarmLayout());
      const [graphFilter, setGraphFilter] = useHookState('default');
      const [stageSize, setStageSize] = useHookState({ width: 360, height: 480 });
      const filterInfo = filterSwarmForGraph(swarm, graphFilter);
      const layout = computeSwarmGraphLayout(filterInfo.filteredSwarm, t, layoutMode);
      const { width, height, nodeW, nodeH, positions, hierPaths, commPaths } = layout;
      const focusView = computeSwarmFocusView(layout, stageSize.width, stageSize.height);

      const [view, setView] = useHookState(() => focusView);
      const [dragging, setDragging] = useHookState(false);
      const stageRef = useHookRef(null);
      const svgRef = useHookRef(null);
      const dragRef = useHookRef(null);
      const userAdjustedRef = useHookRef(false);

      const safeStageW = stageSize.width > 40 ? stageSize.width : 360;
      const safeStageH = stageSize.height > 40 ? stageSize.height : 480;
      const fitScale = Math.min(safeStageW / width, safeStageH / height) || 1;
      const clampScale = (s) => Math.max(0.35, Math.min(Math.max(3.2, focusView.scale * 2.2), s));

      useHookEffect(() => {
        const el = stageRef.current;
        if (!el) return undefined;
        const measure = () => {
          const rect = el.getBoundingClientRect?.();
          if (!rect || rect.width <= 40 || rect.height <= 40) return;
          const w = Math.round(rect.width);
          const hVal = Math.round(rect.height);
          setStageSize((prev) => (prev.width === w && prev.height === hVal ? prev : { width: w, height: hVal }));
        };
        measure();
        let ro = null;
        if (typeof ResizeObserver === 'function') {
          ro = new ResizeObserver(measure);
          ro.observe(el);
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', measure);
        }
        return () => {
          ro?.disconnect?.();
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('resize', measure);
          }
        };
      }, []);

      useHookEffect(() => {
        if (!userAdjustedRef.current) {
          setView(focusView);
        }
      }, [layoutMode, graphFilter, width, height, stageSize.width, stageSize.height]);

      const zoomAtSvgPoint = (factor, ux, uy) => {
        userAdjustedRef.current = true;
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
      const resetView = () => {
        userAdjustedRef.current = false;
        setView(focusView);
      };
      const fitAllView = () => {
        userAdjustedRef.current = true;
        setView({ scale: 1, tx: 0, ty: 0 });
      };
      const selectLayout = (nextMode) => {
        if (!SWARM_GRAPH_LAYOUTS.includes(nextMode)) return;
        saveSwarmLayout(nextMode);
        userAdjustedRef.current = false;
        const nextLayout = computeSwarmGraphLayout(filterInfo.filteredSwarm, t, nextMode);
        setLayoutMode(nextMode);
        setView(computeSwarmFocusView(nextLayout, stageSize.width, stageSize.height));
      };
      const selectFilter = (nextFilter) => {
        if (nextFilter !== 'active' && nextFilter !== 'default' && nextFilter !== 'all') return;
        userAdjustedRef.current = false;
        const nextInfo = filterSwarmForGraph(swarm, nextFilter);
        const nextLayout = computeSwarmGraphLayout(nextInfo.filteredSwarm, t, layoutMode);
        setGraphFilter(nextFilter);
        setView(computeSwarmFocusView(nextLayout, stageSize.width, stageSize.height));
      };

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
        if (e.target && typeof e.target.closest === 'function') {
          if (
            e.target.closest('.antigravity-swarm-graph-tools')
            || e.target.closest('.antigravity-swarm-graph-layouts')
            || e.target.closest('.antigravity-swarm-graph-filters')
          ) {
            return;
          }
        }
        const svgEl = svgRef.current;
        const rect = svgEl && typeof svgEl.getBoundingClientRect === 'function'
          ? svgEl.getBoundingClientRect()
          : { width, height };
        const renderScale = rect.width > 0 && rect.height > 0
          ? Math.min(rect.width / width, rect.height / height)
          : 1;
        userAdjustedRef.current = true;
        dragRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          startTx: view.tx,
          startTy: view.ty,
          renderScale: renderScale || 1,
        };
        setDragging(true);
      };

      const stateColors = { working: '#10b981', waiting: '#3b82f6', paused: '#f59e0b', stopped: '#6b7280', killed: '#9ca3af' };
      const layoutChoices = [
        { id: 'radial', labelKey: 'layoutRadial', tipKey: 'layoutRadialTip' },
        { id: 'spine', labelKey: 'layoutSpine', tipKey: 'layoutSpineTip' },
        { id: 'horizontal', labelKey: 'layoutHorizontal', tipKey: 'layoutHorizontalTip' },
        { id: 'indented', labelKey: 'layoutIndented', tipKey: 'layoutIndentedTip' },
      ];
      const filterChoices = filterInfo.killedCount > 0
        ? (filterInfo.silentKilledCount > 0
          ? [
            { id: 'active', label: `${t('filterActive')} (${filterInfo.activeCount})`, tip: t('filterActiveTip'), active: graphFilter === 'active' },
            { id: 'default', label: `${t('filterDefault')} (-${filterInfo.silentKilledCount})`, tip: `${t('filterDefaultTip')} (${filterInfo.silentKilledCount})`, active: graphFilter === 'default' },
            { id: 'all', label: `${t('filterAll')} (${filterInfo.totalMembers})`, tip: t('filterAllTip'), active: graphFilter === 'all' },
          ]
          : [
            { id: 'active', label: `${t('filterActive')} (${filterInfo.activeCount})`, tip: t('filterActiveTip'), active: graphFilter === 'active' },
            { id: 'all', label: `${t('filterAll')} (${filterInfo.totalMembers})`, tip: t('filterAllTip'), active: graphFilter !== 'active' },
          ])
        : [];
      const fitFrameGlyph = h('svg', {
        width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      }, h('path', { d: 'M2.5 5.5v-3h3 M10.5 2.5h3v3 M13.5 10.5v3h-3 M5.5 13.5h-3v-3' }));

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
        'data-layout': layoutMode,
        'data-dragging': dragging ? 'true' : undefined,
        onMouseDown: handleMouseDown,
      },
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
        hierPaths.map((edge) => h('path', {
          key: edge.key,
          d: edge.d,
          fill: 'none',
          stroke: 'currentColor',
          strokeOpacity: 0.24,
          strokeWidth: 1.5,
        })),
        commPaths.map((ch) => (ch.bidirectional
          ? h('g', { key: ch.key, 'data-comm-mode': 'bidirectional' },
            renderCommLane('fwd', ch.forwardD, '#8b5cf6'),
            renderCommLane('rev', ch.reverseD, '#10b981'))
          : h('g', { key: ch.key, 'data-comm-mode': 'unidirectional' },
            renderCommLane('u', ch.forwardD, '#8b5cf6')))),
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
      h('div', { className: 'antigravity-swarm-graph-layouts', role: 'group', 'aria-label': t('layoutGroup') },
        layoutChoices.map((choice) => h('button', {
          key: choice.id,
          type: 'button',
          className: 'antigravity-swarm-layout-btn',
          'data-layout': choice.id,
          'data-active': layoutMode === choice.id ? 'true' : undefined,
          'aria-pressed': layoutMode === choice.id ? 'true' : 'false',
          title: t(choice.tipKey),
          onClick: () => selectLayout(choice.id),
        }, t(choice.labelKey)))),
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
        }, `${Math.round(view.scale * fitScale * 100)}%`),
        h('button', {
          type: 'button',
          className: 'antigravity-swarm-graph-btn',
          'aria-label': t('zoomIn'),
          title: t('zoomIn'),
          onClick: () => zoomBy(1.25),
        }, '+'),
        h('button', {
          type: 'button',
          className: 'antigravity-swarm-graph-btn',
          'aria-label': t('fitView'),
          title: t('fitView'),
          onClick: fitAllView,
        }, fitFrameGlyph)),
      filterChoices.length > 0 && h('div', { className: 'antigravity-swarm-graph-filters', role: 'group', 'aria-label': t('filterGroup') },
        filterChoices.map((fc) => h('button', {
          key: fc.id,
          type: 'button',
          className: 'antigravity-swarm-filter-btn',
          'data-filter': fc.id,
          'data-active': fc.active ? 'true' : undefined,
          'aria-pressed': fc.active ? 'true' : 'false',
          title: fc.tip,
          onClick: () => selectFilter(fc.id),
        }, fc.label))),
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

    function createSwarmPanel(getRemoteRunner, usePresetVisible) {
      return function SwarmPanel({ sessionId, useProjection, t }) {
        const swarm = typeof useProjection === 'function' ? useProjection(SWARM_PROJECTION_KEY) : null;
        const orch = typeof useProjection === 'function' ? useProjection(ORCHESTRATOR_PROJECTION_KEY) : null;
        const visible = usePresetVisible(sessionId, useProjection);
        const [activeTab, setActiveTab] = useState('board');
        const [boardSort, setBoardSort] = useState(() => readSavedBoardSort());
        const [killing, setKilling] = useState(null);
        const [expandedPosts, setExpandedPosts] = useState({});
        const [expandedMembers, setExpandedMembers] = useState({});
        if (!visible) return null;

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
        const indexedPosts = posts.map((post, idx) => ({ post, seq: idx + 1 }));
        const orderedPosts = boardSort === 'asc' ? indexedPosts : [...indexedPosts].reverse();

        const toggleBoardSort = () => {
          const next = boardSort === 'asc' ? 'desc' : 'asc';
          saveBoardSort(next);
          setBoardSort(next);
        };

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
              h('span', { className: 'antigravity-swarm-title', title: swarm?.title || t('panelTitle') }, swarm?.title || t('panelTitle')),
              h('span', { className: 'antigravity-swarm-badge' },
                h('span', { className: 'antigravity-swarm-dot', 'aria-hidden': true }),
                swarm?.enabled ? t('on') : t('off'))),
            (swarm?.defaultWorktree || orch?.enabled) && h('div', { className: 'antigravity-swarm-stats' },
              swarm?.defaultWorktree && h('span', { className: 'antigravity-swarm-chip' }, t('worktree')),
              orch?.enabled && h('span', { className: 'antigravity-swarm-chip' }, `${t('orchestratorLabel')}: ${orch.phase}`))),
          h('div', { className: 'antigravity-swarm-tabs' },
            h('div', { className: 'antigravity-swarm-tabs-left', role: 'tablist' },
              ['board', 'members', 'graph'].map((tabKey) => h('button', {
                key: tabKey,
                type: 'button',
                role: 'tab',
                className: 'antigravity-swarm-tab',
                'data-active': activeTab === tabKey ? 'true' : undefined,
                onClick: () => setActiveTab(tabKey),
              }, tabKey === 'members' ? t('roster') : t(tabKey)))),
            activeTab === 'board' && h('button', {
              type: 'button',
              className: 'antigravity-swarm-sort-btn',
              'data-sort': boardSort,
              title: boardSort === 'asc' ? t('sortToNewestTip') : t('sortToOldestTip'),
              'aria-label': boardSort === 'asc' ? t('sortToNewestTip') : t('sortToOldestTip'),
              onClick: toggleBoardSort,
            },
            h('svg', {
              width: 12,
              height: 12,
              viewBox: '0 0 16 16',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 1.5,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
              'aria-hidden': true,
              focusable: 'false',
            }, h('path', {
              d: boardSort === 'asc'
                ? 'M5.5 13V3 M5.5 3L3 5.5 M5.5 3L8 5.5 M10.5 3v10 M10.5 13l-2-2 M10.5 13l2-2'
                : 'M5.5 3v10 M5.5 13L3 10.5 M5.5 13L8 10.5 M10.5 13V3 M10.5 3l-2 2 M10.5 3l2 2',
            })),
            h('span', null, boardSort === 'asc' ? t('sortOldest') : t('sortNewest')))),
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
                      orderedPosts.map(({ post: p, seq }) => {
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
                            h('span', { className: 'antigravity-orch-pill' }, getMemberStateLabel(m.state, t)),
                            m.role && m.role !== 'worker' && h('span', { className: 'antigravity-orch-pill' },
                              m.role === 'verifier' ? t('roleVerifier') : t('roleMonitor'))),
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

    const settingsLocale = 'antigravity-settings';
    const settingsEn = {
      title: 'Antigravity Mode Defaults',
      subtitle: 'Saved automatically. Context compaction takes effect on the next step; Orchestrator and Swarm defaults apply to newly enabled sessions.',
      saved: 'Saved',
      saving: 'Saving…',
      synced: 'Synced',
      loadError: 'Failed to load defaults',
      saveError: 'Failed to save setting',
      reset: 'Reset defaults',
      resetDone: 'Defaults restored',
      groupCompaction: 'Context & Auto-Compaction',
      groupOrchestrator: 'Orchestrator (Dual-Model)',
      groupSwarm: 'Swarm Collaboration',
      compactTitle: 'Soft auto-compaction threshold',
      compactDesc: 'Triggers 9-section compaction early across single-model sessions, Orchestrator, and Swarm workers / subagents.',
      modeDual: 'Smart dual (Recommended)',
      modeTokens: 'Fixed tokens',
      modeRatio: 'Window %',
      modeNative: 'Native (90%)',
      ratioCapLabel: 'Window cap',
      tokenCapLabel: 'Token cap',
      takeMin: 'min of both',
      presetsLabel: 'Presets',
      customLabel: 'Custom',
      nativeHint: 'Delegates auto-compaction to DSH native model window pressure (~90%).',
      plannerTitle: 'Default Planner model',
      plannerDesc: 'Used for read-only planning and post-edit review; leave unset to follow the current session model.',
      executorTitle: 'Default Executor model',
      executorDesc: 'Used to apply code edits and run commands; leave unset to follow the current session model.',
      followCurrent: 'Follow current session model',
      followCurrentOpt: 'Follow current session model (unset)',
      clearRoute: 'Clear saved model',
      staleBadge: 'Unavailable',
      staleNotice: 'This saved model is no longer in the DSH model list; starting Orchestrator will fall back to the current session model.',
      clearStale: 'Clear stale model',
      autoReviewTitle: 'Auto-review after file edits',
      autoReviewDesc: 'Automatically hands back to Planner for read-only review after Executor modifies workspace files.',
      frictionTitle: 'Consecutive failure hand-back threshold',
      frictionDesc: 'Returns control to Planner for replanning after this many consecutive tool/command failures (1–10).',
      timesUnit: '×',
      worktreeTitle: 'Enable Git Worktree isolation by default',
      worktreeDesc: 'Spawns Swarm workers in isolated Git worktrees by default to avoid concurrent edit conflicts.',
      maxWorkersTitle: 'Maximum concurrent workers',
      maxWorkersDesc: 'Upper limit on active Swarm workers (1–16, default 8); also bounded by host subagent concurrency.',
      workersUnit: '',
      approvalTitle: 'Worker write approval policy',
      approvalDesc: 'Controls how high-privilege file writes and shell mutations from Swarm workers are approved.',
      policyDelegate: 'Delegate root',
      policyAutoRead: 'Auto-read',
      policyStrict: 'Strict',
      policyDelegateDesc: 'Root session approves worker actions under the active session permission policy (default).',
      policyAutoReadDesc: 'Read-only inspection is auto-allowed; file edits and mutating commands still prompt.',
      policyStrictDesc: 'Every approval-gated worker tool call prompts explicitly.',
      loadingModels: 'Loading models…',
      noModels: 'No models available',
      companionHint: 'Recommended companion: Antigravity theme (dsh-antigravity-theme) for an experience closer to native Antigravity.',
    };
    const settingsZh = {
      title: 'Antigravity 模式默认配置',
      subtitle: '修改后实时自动保存。软压缩设置下一步立即生效；编排器与 Swarm 默认项对新开启的会话生效，不打断运行中的会话。',
      saved: '已自动保存',
      saving: '正在保存…',
      synced: '已与本地存储同步',
      loadError: '加载默认配置失败',
      saveError: '保存配置失败',
      reset: '恢复默认',
      resetDone: '已恢复出厂默认',
      groupCompaction: '上下文与自动压缩',
      groupOrchestrator: 'Orchestrator 双模型编排',
      groupSwarm: 'Swarm 蜂群协作',
      compactTitle: '自动软压缩阈值',
      compactDesc: '在上下文接近物理上限前自动触发 9 段式压缩；同时对普通单模型会话、Orchestrator 及 Swarm Worker / 子智能体生效。',
      modeDual: '智能双约束（推荐）',
      modeTokens: '仅固定 Token',
      modeRatio: '仅窗口百分比',
      modeNative: '跟随原生（90%）',
      ratioCapLabel: '比例上限',
      tokenCapLabel: 'Token 封顶',
      takeMin: '取较小值',
      presetsLabel: '快捷预设',
      customLabel: '自定义',
      nativeHint: '不设额外软阈值，完全交给当前模型在 DSH 内的原生上下文窗口（约 90%）触发压缩。',
      plannerTitle: '默认 Planner 模型',
      plannerDesc: '负责规划方案、拆解步骤与改后审查；未固定时自动沿用当前会话模型。',
      executorTitle: '默认 Executor 模型',
      executorDesc: '负责按计划修改代码与执行命令；未固定时自动沿用当前会话模型。',
      followCurrent: '跟随当前会话模型',
      followCurrentOpt: '跟随当前会话模型（不固定）',
      clearRoute: '清除固定模型，恢复跟随当前会话',
      staleBadge: '已失效',
      staleNotice: '该模型已从当前 DSH 模型列表中移除；开启编排器时会自动回退到当前会话模型并清理此项。',
      clearStale: '清除失效项',
      autoReviewTitle: '改完文件自动触发审查',
      autoReviewDesc: 'Executor 修改工作区文件后，本轮结束自动切回 Planner 只读复核改动。',
      frictionTitle: '连续失败自动回退阈值',
      frictionDesc: 'Executor 连续触发工具或命令失败达到该次数后，自动切回 Planner 重新规划（范围 1–10）。',
      timesUnit: ' 次',
      worktreeTitle: '默认启用 Git Worktree 隔离工作区',
      worktreeDesc: '新建 Swarm 成员默认使用独立 Git Worktree 分支，避免多 Worker 并发写冲突；派发时仍可单独覆盖。',
      maxWorkersTitle: '最大 Worker 并发上限',
      maxWorkersDesc: '单次 Swarm 允许同时活跃的 Worker 数量上限（1–16，默认 8）；实际并发同时受宿主子智能体上限约束。',
      workersUnit: ' 个',
      approvalTitle: 'Worker 写操作审批策略',
      approvalDesc: '控制蜂群成员调用文件变更与高权限命令时的审批流转方式。',
      policyDelegate: '主会话代审',
      policyAutoRead: '只读免批',
      policyStrict: '严格审批',
      policyDelegateDesc: '由主会话按当前工作区权限策略统一代审，协作最流畅（默认）。',
      policyAutoReadDesc: '只读查询自动放行；文件写入与变更命令仍需人工确认。',
      policyStrictDesc: '所有需要审批的工具调用均逐项弹窗确认，安全边界最严格。',
      loadingModels: '正在加载模型列表…',
      noModels: '暂无可用模型',
      companionHint: '推荐搭配主题插件 (dsh-antigravity-theme)，体验更接近原生 Antigravity。',
    };

    const settingsStyles = `
.ag-cfg { display:flex; flex-direction:column; gap:18px; color:var(--dsw-alias-label-primary); font-size:13px; padding:4px 0 6px; min-width:0; }
.ag-cfg-head { display:flex; flex-wrap:wrap; align-items:flex-start; justify-content:space-between; gap:10px; }
.ag-cfg-head-text { display:flex; flex-direction:column; gap:3px; min-width:0; flex:1; }
.ag-cfg-title-row { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
.ag-cfg-title { margin:0; font-size:14px; font-weight:600; color:var(--dsw-alias-label-primary); line-height:1.4; }
.ag-cfg-sub { margin:0; font-size:12px; color:var(--dsw-alias-label-secondary); line-height:1.5; }
.ag-cfg-pill { display:inline-flex; align-items:center; gap:5px; padding:1px 8px; border-radius:999px; font-size:11.5px; line-height:18px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); color:var(--dsw-alias-label-secondary); }
.ag-cfg-pill[data-tone="ok"] { color:var(--dsw-alias-state-success-primary, #059669); background:color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 12%, transparent); }
.ag-cfg-pill[data-tone="err"] { color:var(--dsw-alias-state-error-primary, #e5484d); background:color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 12%, transparent); }
.ag-cfg-pill[data-tone="warn"] { color:var(--dsw-alias-state-warning-primary, #d97706); background:color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 14%, transparent); font-weight:500; }
.ag-cfg-btn { display:inline-flex; align-items:center; justify-content:center; gap:5px; height:30px; padding:0 11px; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, transparent); color:var(--dsw-alias-label-primary); font:inherit; font-size:12px; font-weight:500; cursor:pointer; transition:background .12s ease, border-color .12s ease, opacity .12s ease; white-space:nowrap; }
.ag-cfg-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); }
.ag-cfg-btn:disabled { opacity:.45; cursor:not-allowed; }
.ag-cfg-section { display:flex; flex-direction:column; gap:8px; min-width:0; }
.ag-cfg-section-head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:0 2px; }
.ag-cfg-section-title { font-size:12px; font-weight:600; color:var(--dsw-alias-label-secondary); letter-spacing:.01em; }
.ag-cfg-list { display:flex; flex-direction:column; gap:8px; min-width:0; }
.ag-cfg-row { display:flex; flex-direction:column; gap:10px; padding:12px 14px; border-radius:12px; border:1px solid var(--dsw-alias-border-l1); background:color-mix(in srgb, var(--dsw-alias-label-primary) 2.5%, var(--dsw-alias-bg-layer-1, transparent)); min-width:0; }
.ag-cfg-row[data-stale="true"] { border-color:color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 42%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 6%, var(--dsw-alias-bg-layer-1, transparent)); }
.ag-cfg-row-main { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px 14px; min-width:0; }
.ag-cfg-row-info { display:flex; flex-direction:column; gap:2px; min-width:0; flex:1 1 240px; }
.ag-cfg-row-title { display:flex; flex-wrap:wrap; align-items:center; gap:6px; font-size:13.5px; font-weight:500; color:var(--dsw-alias-label-primary); line-height:1.4; }
.ag-cfg-row-desc { font-size:12px; color:var(--dsw-alias-label-secondary); line-height:1.45; }
.ag-cfg-row-ctrl { display:flex; align-items:center; gap:6px; flex:none; position:relative; }
.ag-cfg-row-sub { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px 12px; padding-top:9px; border-top:1px solid var(--dsw-alias-border-l1); font-size:12px; color:var(--dsw-alias-label-secondary); }
.ag-cfg-toggle { position:relative; width:38px; height:22px; border-radius:999px; border:none; padding:0; background:color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent); cursor:pointer; flex:none; transition:background .15s ease; }
.ag-cfg-toggle[aria-checked="true"] { background:var(--dsw-alias-label-primary); }
.ag-cfg-toggle-thumb { position:absolute; top:2px; left:2px; width:18px; height:18px; border-radius:50%; background:var(--dsw-alias-bg-base, #fff); transition:transform .15s ease; box-shadow:0 1px 2px rgba(0,0,0,.18); }
.ag-cfg-toggle[aria-checked="true"] .ag-cfg-toggle-thumb { transform:translateX(16px); }
.ag-cfg-stepper { display:inline-flex; align-items:center; gap:4px; }
.ag-cfg-step-btn { width:28px; height:28px; padding:0; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, transparent); color:var(--dsw-alias-label-primary); font:inherit; font-size:14px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; }
.ag-cfg-step-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); }
.ag-cfg-step-btn:disabled { opacity:.4; cursor:not-allowed; }
.ag-cfg-step-val { min-width:48px; text-align:center; font-size:12.5px; font-weight:500; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-primary); }
.ag-cfg-seg { display:inline-flex; flex-wrap:wrap; align-items:center; gap:2px; padding:2px; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.06)); max-width:100%; }
.ag-cfg-seg-btn { border:none; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:11.5px; padding:4px 7px; cursor:pointer; transition:background .12s ease, color .12s ease; white-space:nowrap; }
.ag-cfg-seg-btn:hover:not([data-active="true"]) { color:var(--dsw-alias-label-primary); }
.ag-cfg-seg-btn[data-active="true"] { background:var(--dsw-alias-bg-base, #fff); color:var(--dsw-alias-label-primary); font-weight:500; box-shadow:0 1px 2px rgba(0,0,0,.08); }
.ag-cfg-field { display:inline-flex; align-items:center; gap:4px; white-space:nowrap; }
.ag-cfg-chip { border:1px solid var(--dsw-alias-border-l1); border-radius:6px; background:var(--dsw-alias-bg-base, transparent); color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; padding:3px 8px; cursor:pointer; font-variant-numeric:tabular-nums; }
.ag-cfg-chip:hover { color:var(--dsw-alias-label-primary); }
.ag-cfg-chip[data-active="true"] { border-color:rgba(59,130,246,.55); background:rgba(59,130,246,.11); color:#2563eb; font-weight:500; }
.ag-cfg-input { width:56px; height:28px; padding:0 6px; border-radius:6px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, transparent); color:var(--dsw-alias-label-primary); font:inherit; font-size:12px; font-variant-numeric:tabular-nums; text-align:right; }
.ag-cfg-input:focus { outline:none; border-color:#3b82f6; }
.ag-cfg-picker-btn { display:inline-flex; align-items:center; gap:6px; height:30px; max-width:300px; padding:0 9px; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, transparent); color:var(--dsw-alias-label-primary); font:inherit; font-size:12px; cursor:pointer; }
.ag-cfg-picker-btn:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.07)); }
.ag-cfg-picker-clear { width:28px; height:28px; padding:0; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base, transparent); color:var(--dsw-alias-label-secondary); cursor:pointer; display:inline-flex; align-items:center; justify-content:center; }
.ag-cfg-picker-clear:hover { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); }
.ag-cfg-popover { position:absolute; right:0; top:calc(100% + 6px); z-index:90; width:300px; max-width:calc(100vw - 48px); max-height:310px; overflow-y:auto; padding:6px; border-radius:12px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1, #fff)); box-shadow:var(--dsw-elevation-panel, 0 10px 28px rgba(0,0,0,.15)); display:flex; flex-direction:column; gap:4px; }
.ag-cfg-pop-group { padding:5px 8px 2px; font-size:11px; font-weight:600; color:var(--dsw-alias-label-tertiary); }
.ag-cfg-pop-item { border:none; border-radius:8px; background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:12px; padding:6px 8px; text-align:left; cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; }
.ag-cfg-pop-item:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); }
.ag-cfg-pop-item[data-active="true"] { background:rgba(59,130,246,.10); color:#2563eb; font-weight:500; }
.ag-cfg-pop-efforts { display:flex; flex-wrap:wrap; gap:4px; padding:2px 8px 5px; }
.ag-cfg-stale-line { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding-top:8px; border-top:1px solid color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 25%, transparent); font-size:12px; color:var(--dsw-alias-state-warning-primary, #d97706); }
.ag-cfg-companion { margin:2px 0 0; padding-top:10px; border-top:1px solid var(--dsw-alias-border-l1); font-size:12px; color:var(--dsw-alias-label-tertiary); line-height:1.5; }
`;

    function detectCompactMode(compaction) {
      const hasTok = typeof compaction?.compactThresholdTokens === 'number' && compaction.compactThresholdTokens > 0;
      const hasRat = typeof compaction?.compactThresholdRatio === 'number' && compaction.compactThresholdRatio > 0;
      if (hasTok && hasRat) return 'dual';
      if (hasTok) return 'tokens';
      if (hasRat) return 'ratio';
      return 'native';
    }

    function isAtFactoryDefaults(data) {
      if (!data) return true;
      const f = data.factoryDefaults ?? {
        compaction: { compactThresholdTokens: 375000, compactThresholdRatio: 0.6 },
        orchestrator: { planner: null, executor: null, autoReview: true, frictionThreshold: 2 },
        swarm: { defaultWorktree: false, maxWorkers: 8, approvalPolicy: 'delegate-root' },
      };
      return (
        (data.compaction?.compactThresholdTokens ?? null) === f.compaction.compactThresholdTokens
        && (data.compaction?.compactThresholdRatio ?? null) === f.compaction.compactThresholdRatio
        && (data.orchestrator?.planner ?? null) === null
        && (data.orchestrator?.executor ?? null) === null
        && (data.orchestrator?.autoReview ?? true) === f.orchestrator.autoReview
        && (data.orchestrator?.frictionThreshold ?? 2) === f.orchestrator.frictionThreshold
        && (data.swarm?.defaultWorktree ?? false) === f.swarm.defaultWorktree
        && (data.swarm?.maxWorkers ?? 8) === f.swarm.maxWorkers
        && (data.swarm?.approvalPolicy ?? 'delegate-root') === f.swarm.approvalPolicy
      );
    }

    function formatDualPreview(ratio, tokens) {
      const windows = [
        { label: '128k', size: 128000 },
        { label: '200k', size: 200000 },
        { label: '400k', size: 400000 },
        { label: '1M', size: 1000000 },
      ];
      return windows.map((w) => {
        const eff = Math.min(Math.floor(w.size * ratio), tokens);
        const k = Math.round(eff / 1000);
        return `${w.label}→${k}k`;
      }).join(' · ');
    }

    function createSettingsPanel(fetchModelCatalog, fetchDefaultsApi) {
      return function AntigravitySettingsPanel({ t }) {
        const [data, setData] = useState(null);
        const [status, setStatus] = useState({ tone: 'idle', text: '' });
        const [models, setModels] = useState({ status: 'idle', groups: [] });
        const [openRole, setOpenRole] = useState(null);
        const [draftTokK, setDraftTokK] = useState('375');
        const [draftRatioPct, setDraftRatioPct] = useState('60');

        const syncDrafts = (next) => {
          if (typeof next?.compaction?.compactThresholdTokens === 'number') {
            setDraftTokK(String(Math.round(next.compaction.compactThresholdTokens / 1000)));
          }
          if (typeof next?.compaction?.compactThresholdRatio === 'number') {
            setDraftRatioPct(String(Math.round(next.compaction.compactThresholdRatio * 100)));
          }
        };

        useEffect(() => {
          let cancelled = false;
          fetchDefaultsApi('GET').then((res) => {
            if (cancelled) return;
            if (res?.ok && res.value) {
              setData(res.value);
              syncDrafts(res.value);
              setStatus({ tone: 'ok', text: t('synced') });
            } else {
              setStatus({ tone: 'err', text: res?.error || t('loadError') });
            }
          }).catch(() => {
            if (!cancelled) setStatus({ tone: 'err', text: t('loadError') });
          });
          if (typeof fetchModelCatalog === 'function') {
            fetchModelCatalog(false).then((res) => {
              if (!cancelled && res?.ok && Array.isArray(res.groups)) {
                setModels({ status: 'ready', groups: res.groups });
              }
            }).catch(() => {});
          }
          return () => { cancelled = true; };
        }, []);

        useEffect(() => {
          if (!openRole || typeof document === 'undefined') return undefined;
          const onKey = (ev) => { if (ev?.key === 'Escape') setOpenRole(null); };
          document.addEventListener('keydown', onKey);
          return () => document.removeEventListener('keydown', onKey);
        }, [openRole]);

        const applyPatch = async (payload, okMsg) => {
          setStatus({ tone: 'idle', text: t('saving') });
          try {
            const res = await fetchDefaultsApi('POST', payload);
            if (res?.ok && res.value) {
              setData(res.value);
              syncDrafts(res.value);
              setStatus({ tone: 'ok', text: okMsg || t('saved') });
            } else {
              setStatus({ tone: 'err', text: res?.error || t('saveError') });
            }
          } catch {
            setStatus({ tone: 'err', text: t('saveError') });
          }
        };

        const current = data ?? {
          compaction: { compactThresholdTokens: 375000, compactThresholdRatio: 0.6 },
          orchestrator: { planner: null, executor: null, autoReview: true, frictionThreshold: 2 },
          swarm: { defaultWorktree: false, maxWorkers: 8, approvalPolicy: 'delegate-root' },
          stale: { planner: false, executor: false },
        };

        const compactMode = detectCompactMode(current.compaction);
        const curTokens = current.compaction?.compactThresholdTokens ?? 375000;
        const curRatio = current.compaction?.compactThresholdRatio ?? 0.6;
        const atFactory = isAtFactoryDefaults(data);

        const setCompactMode = (mode) => {
          const safeTok = Math.min(2000000, Math.max(64000, Number(curTokens) || 375000));
          const safeRat = Math.min(0.95, Math.max(0.1, Number(curRatio) || 0.6));
          if (mode === 'dual') {
            void applyPatch({ compaction: { compactThresholdTokens: safeTok, compactThresholdRatio: safeRat } });
          } else if (mode === 'tokens') {
            void applyPatch({ compaction: { compactThresholdTokens: safeTok, compactThresholdRatio: null } });
          } else if (mode === 'ratio') {
            void applyPatch({ compaction: { compactThresholdTokens: null, compactThresholdRatio: safeRat } });
          } else {
            void applyPatch({ compaction: { compactThresholdTokens: null, compactThresholdRatio: null } });
          }
        };

        const commitTokensK = (rawK, keepRatio) => {
          const clampedK = Math.min(2000, Math.max(64, Math.round(Number(rawK) || 375)));
          setDraftTokK(String(clampedK));
          void applyPatch({
            compaction: {
              compactThresholdTokens: clampedK * 1000,
              compactThresholdRatio: keepRatio ? (current.compaction?.compactThresholdRatio ?? 0.6) : null,
            },
          });
        };

        const commitRatioPct = (rawPct, keepTokens) => {
          const clampedPct = Math.min(95, Math.max(10, Math.round(Number(rawPct) || 60)));
          setDraftRatioPct(String(clampedPct));
          void applyPatch({
            compaction: {
              compactThresholdTokens: keepTokens ? (current.compaction?.compactThresholdTokens ?? 375000) : null,
              compactThresholdRatio: Math.round(clampedPct * 100) / 10000,
            },
          });
        };

        const renderRouteRow = (role, titleKey, descKey) => {
          const route = current.orchestrator?.[role] ?? null;
          const stale = Boolean(current.stale?.[role]);
          const display = route ? resolveRouteDisplay(route, models.groups) : null;
          const isOpen = openRole === role;

          return h('div', { className: 'ag-cfg-row', 'data-stale': stale ? 'true' : undefined, 'data-role': role },
            h('div', { className: 'ag-cfg-row-main' },
              h('div', { className: 'ag-cfg-row-info' },
                h('div', { className: 'ag-cfg-row-title' },
                  h('span', null, t(titleKey)),
                  stale && h('span', { className: 'ag-cfg-pill', 'data-tone': 'warn' }, t('staleBadge'))),
                h('div', { className: 'ag-cfg-row-desc' }, t(descKey))),
              h('div', { className: 'ag-cfg-row-ctrl' },
                h('button', {
                  type: 'button',
                  className: 'ag-cfg-picker-btn',
                  'aria-expanded': isOpen ? 'true' : 'false',
                  onClick: () => {
                    const nextOpen = isOpen ? null : role;
                    setOpenRole(nextOpen);
                    if (nextOpen && models.status === 'idle' && typeof fetchModelCatalog === 'function') {
                      setModels((prev) => ({ ...prev, status: 'loading' }));
                      fetchModelCatalog(false).then((res) => {
                        if (res?.ok && Array.isArray(res.groups)) setModels({ status: 'ready', groups: res.groups });
                        else setModels((prev) => ({ ...prev, status: 'ready' }));
                      }).catch(() => setModels((prev) => ({ ...prev, status: 'ready' })));
                    }
                  },
                },
                display
                  ? h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', minWidth: 0, overflow: 'hidden' } },
                    display.providerLabel && h('span', { className: 'antigravity-orch-provider-tag' }, display.providerLabel),
                    h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: stale ? 'line-through' : undefined } }, display.modelLabel),
                    display.effortLabel && h('span', { className: 'antigravity-orch-effort-tag' }, display.effortLabel))
                  : h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, t('followCurrent')),
                h('span', { style: { opacity: 0.65, flex: 'none' }, 'aria-hidden': true }, '▾')),
                route && h('button', {
                  type: 'button',
                  className: 'ag-cfg-picker-clear',
                  title: t('clearRoute'),
                  'aria-label': t('clearRoute'),
                  onClick: () => {
                    setOpenRole(null);
                    void applyPatch({ orchestrator: { [role]: null } });
                  },
                }, '×'),
                isOpen && h('div', { className: 'ag-cfg-popover', role: 'dialog' },
                  h('button', {
                    type: 'button',
                    className: 'ag-cfg-pop-item',
                    'data-active': !route ? 'true' : undefined,
                    onClick: () => {
                      setOpenRole(null);
                      void applyPatch({ orchestrator: { [role]: null } });
                    },
                  }, h('span', null, t('followCurrentOpt')), !route && h('span', null, '✓')),
                  models.status === 'loading' && models.groups.length === 0
                    ? h('div', { style: { padding: '10px', textAlign: 'center', color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' } }, t('loadingModels'))
                    : models.groups.length === 0
                      ? h('div', { style: { padding: '10px', textAlign: 'center', color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' } }, t('noModels'))
                      : models.groups.map((group) => h('div', { key: group.id },
                        h('div', { className: 'ag-cfg-pop-group' }, group.name || group.id),
                        (group.models ?? []).map((model) => {
                          const isModel = Boolean(route && route.provider === group.id && route.model === model.id);
                          const efforts = Array.isArray(model.reasoning?.efforts) ? model.reasoning.efforts : [];
                          return h('div', { key: `${group.id}/${model.id}` },
                            h('button', {
                              type: 'button',
                              className: 'ag-cfg-pop-item',
                              'data-active': isModel && !route?.reasoningEffort ? 'true' : undefined,
                              onClick: () => {
                                setOpenRole(null);
                                const defEff = model.reasoning?.defaultEffort;
                                void applyPatch({
                                  orchestrator: {
                                    [role]: { provider: group.id, model: model.id, ...(defEff ? { reasoningEffort: defEff } : {}) },
                                  },
                                });
                              },
                            }, h('span', null, model.name || model.id), isModel && !route?.reasoningEffort && h('span', null, '✓')),
                            efforts.length > 0 && h('div', { className: 'ag-cfg-pop-efforts' },
                              efforts.map((eff) => h('button', {
                                key: eff.id,
                                type: 'button',
                                className: 'ag-cfg-chip',
                                'data-active': isModel && route?.reasoningEffort === eff.id ? 'true' : undefined,
                                onClick: () => {
                                  setOpenRole(null);
                                  void applyPatch({
                                    orchestrator: { [role]: { provider: group.id, model: model.id, reasoningEffort: eff.id } },
                                  });
                                },
                              }, eff.name || eff.id))));
                        }),
                      ),
                    ),
                ),
              ),
            ),
            stale && h('div', { className: 'ag-cfg-stale-line' },
              h('span', null, t('staleNotice')),
              h('button', {
                type: 'button',
                className: 'ag-cfg-btn',
                onClick: () => void applyPatch({ orchestrator: { [role]: null } }),
              }, t('clearStale'))));
        };

        const policy = current.swarm?.approvalPolicy ?? 'delegate-root';
        const policyDesc = policy === 'auto-read'
          ? t('policyAutoReadDesc')
          : policy === 'strict'
            ? t('policyStrictDesc')
            : t('policyDelegateDesc');

        return h('div', { className: 'ag-cfg' },
          h('style', null, `${orchStyles}\n${settingsStyles}`),
          // Header
          h('div', { className: 'ag-cfg-head' },
            h('div', { className: 'ag-cfg-head-text' },
              h('div', { className: 'ag-cfg-title-row' },
                h('h3', { className: 'ag-cfg-title' }, t('title')),
                status.text && h('span', { className: 'ag-cfg-pill', 'data-tone': status.tone }, status.text)),
              h('p', { className: 'ag-cfg-sub' }, t('subtitle'))),
            h('button', {
              type: 'button',
              className: 'ag-cfg-btn',
              disabled: atFactory,
              onClick: () => void applyPatch({ reset: true }, t('resetDone')),
            }, t('reset'))),

          // Group 1: Context & Auto-Compaction (1 item)
          h('section', { className: 'ag-cfg-section' },
            h('div', { className: 'ag-cfg-section-head' },
              h('span', { className: 'ag-cfg-section-title' }, t('groupCompaction'))),
            h('div', { className: 'ag-cfg-list' },
              h('div', { className: 'ag-cfg-row', 'data-setting': 'compaction' },
                h('div', { className: 'ag-cfg-row-main' },
                  h('div', { className: 'ag-cfg-row-info' },
                    h('div', { className: 'ag-cfg-row-title' }, t('compactTitle')),
                    h('div', { className: 'ag-cfg-row-desc' }, t('compactDesc'))),
                  h('div', { className: 'ag-cfg-seg', role: 'group' },
                    [
                      ['dual', 'modeDual'],
                      ['tokens', 'modeTokens'],
                      ['ratio', 'modeRatio'],
                      ['native', 'modeNative'],
                    ].map(([mode, labelKey]) => h('button', {
                      key: mode,
                      type: 'button',
                      className: 'ag-cfg-seg-btn',
                      'data-mode': mode,
                      'data-active': compactMode === mode ? 'true' : undefined,
                      onClick: () => setCompactMode(mode),
                    }, t(labelKey))))),
                compactMode === 'dual' && h('div', { className: 'ag-cfg-row-sub' },
                  h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 8px' } },
                    h('span', { className: 'ag-cfg-field' },
                      h('span', null, t('ratioCapLabel')),
                      h('input', {
                        type: 'number', min: 10, max: 95, step: 5, className: 'ag-cfg-input',
                        value: draftRatioPct,
                        onChange: (ev) => setDraftRatioPct(ev?.target?.value ?? ''),
                        onBlur: () => commitRatioPct(draftRatioPct, true),
                      }),
                      h('span', null, '%')),
                    h('span', { className: 'ag-cfg-pill' }, t('takeMin')),
                    h('span', { className: 'ag-cfg-field' },
                      h('span', null, t('tokenCapLabel')),
                      h('input', {
                        type: 'number', min: 64, max: 2000, step: 25, className: 'ag-cfg-input',
                        value: draftTokK,
                        onChange: (ev) => setDraftTokK(ev?.target?.value ?? ''),
                        onBlur: () => commitTokensK(draftTokK, true),
                      }),
                      h('span', null, 'k tok'))),
                  h('span', { style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '11.5px' } },
                    formatDualPreview(curRatio, curTokens))),
                compactMode === 'tokens' && h('div', { className: 'ag-cfg-row-sub' },
                  h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' } },
                    h('span', null, t('presetsLabel')),
                    [200, 300, 375, 500].map((k) => h('button', {
                      key: k,
                      type: 'button',
                      className: 'ag-cfg-chip',
                      'data-active': curTokens === k * 1000 ? 'true' : undefined,
                      onClick: () => commitTokensK(k, false),
                    }, `${k}k`))),
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
                    h('span', null, t('customLabel')),
                    h('input', {
                      type: 'number', min: 64, max: 2000, step: 25, className: 'ag-cfg-input',
                      value: draftTokK,
                      onChange: (ev) => setDraftTokK(ev?.target?.value ?? ''),
                      onBlur: () => commitTokensK(draftTokK, false),
                    }),
                    h('span', null, 'k tok'))),
                compactMode === 'ratio' && h('div', { className: 'ag-cfg-row-sub' },
                  h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' } },
                    h('span', null, t('presetsLabel')),
                    [40, 60, 75, 85].map((pct) => h('button', {
                      key: pct,
                      type: 'button',
                      className: 'ag-cfg-chip',
                      'data-active': Math.round(curRatio * 100) === pct ? 'true' : undefined,
                      onClick: () => commitRatioPct(pct, false),
                    }, `${pct}%`))),
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
                    h('span', null, t('customLabel')),
                    h('input', {
                      type: 'number', min: 10, max: 95, step: 5, className: 'ag-cfg-input',
                      value: draftRatioPct,
                      onChange: (ev) => setDraftRatioPct(ev?.target?.value ?? ''),
                      onBlur: () => commitRatioPct(draftRatioPct, false),
                    }),
                    h('span', null, '%'))),
                compactMode === 'native' && h('div', { className: 'ag-cfg-row-sub' }, t('nativeHint'))))),

          // Group 2: Orchestrator (4 items)
          h('section', { className: 'ag-cfg-section' },
            h('div', { className: 'ag-cfg-section-head' },
              h('span', { className: 'ag-cfg-section-title' }, t('groupOrchestrator'))),
            h('div', { className: 'ag-cfg-list' },
              renderRouteRow('planner', 'plannerTitle', 'plannerDesc'),
              renderRouteRow('executor', 'executorTitle', 'executorDesc'),
              h('div', { className: 'ag-cfg-row' },
                h('div', { className: 'ag-cfg-row-main' },
                  h('div', { className: 'ag-cfg-row-info' },
                    h('div', { className: 'ag-cfg-row-title' }, t('autoReviewTitle')),
                    h('div', { className: 'ag-cfg-row-desc' }, t('autoReviewDesc'))),
                  h('button', {
                    type: 'button',
                    role: 'switch',
                    className: 'ag-cfg-toggle',
                    'aria-checked': current.orchestrator?.autoReview !== false ? 'true' : 'false',
                    'aria-label': t('autoReviewTitle'),
                    onClick: () => void applyPatch({ orchestrator: { autoReview: !(current.orchestrator?.autoReview !== false) } }),
                  }, h('span', { className: 'ag-cfg-toggle-thumb' })))),
              h('div', { className: 'ag-cfg-row' },
                h('div', { className: 'ag-cfg-row-main' },
                  h('div', { className: 'ag-cfg-row-info' },
                    h('div', { className: 'ag-cfg-row-title' }, t('frictionTitle')),
                    h('div', { className: 'ag-cfg-row-desc' }, t('frictionDesc'))),
                  h('div', { className: 'ag-cfg-stepper' },
                    h('button', {
                      type: 'button',
                      className: 'ag-cfg-step-btn',
                      disabled: (current.orchestrator?.frictionThreshold ?? 2) <= 1,
                      onClick: () => void applyPatch({ orchestrator: { frictionThreshold: Math.max(1, (current.orchestrator?.frictionThreshold ?? 2) - 1) } }),
                    }, '−'),
                    h('span', { className: 'ag-cfg-step-val' }, `${current.orchestrator?.frictionThreshold ?? 2}${t('timesUnit')}`),
                    h('button', {
                      type: 'button',
                      className: 'ag-cfg-step-btn',
                      disabled: (current.orchestrator?.frictionThreshold ?? 2) >= 10,
                      onClick: () => void applyPatch({ orchestrator: { frictionThreshold: Math.min(10, (current.orchestrator?.frictionThreshold ?? 2) + 1) } }),
                    }, '+')))))),

          // Group 3: Swarm (3 items)
          h('section', { className: 'ag-cfg-section' },
            h('div', { className: 'ag-cfg-section-head' },
              h('span', { className: 'ag-cfg-section-title' }, t('groupSwarm'))),
            h('div', { className: 'ag-cfg-list' },
              h('div', { className: 'ag-cfg-row' },
                h('div', { className: 'ag-cfg-row-main' },
                  h('div', { className: 'ag-cfg-row-info' },
                    h('div', { className: 'ag-cfg-row-title' }, t('worktreeTitle')),
                    h('div', { className: 'ag-cfg-row-desc' }, t('worktreeDesc'))),
                  h('button', {
                    type: 'button',
                    role: 'switch',
                    className: 'ag-cfg-toggle',
                    'aria-checked': Boolean(current.swarm?.defaultWorktree) ? 'true' : 'false',
                    'aria-label': t('worktreeTitle'),
                    onClick: () => void applyPatch({ swarm: { defaultWorktree: !current.swarm?.defaultWorktree } }),
                  }, h('span', { className: 'ag-cfg-toggle-thumb' })))),
              h('div', { className: 'ag-cfg-row' },
                h('div', { className: 'ag-cfg-row-main' },
                  h('div', { className: 'ag-cfg-row-info' },
                    h('div', { className: 'ag-cfg-row-title' }, t('maxWorkersTitle')),
                    h('div', { className: 'ag-cfg-row-desc' }, t('maxWorkersDesc'))),
                  h('div', { className: 'ag-cfg-stepper' },
                    h('button', {
                      type: 'button',
                      className: 'ag-cfg-step-btn',
                      disabled: (current.swarm?.maxWorkers ?? 8) <= 1,
                      onClick: () => void applyPatch({ swarm: { maxWorkers: Math.max(1, (current.swarm?.maxWorkers ?? 8) - 1) } }),
                    }, '−'),
                    h('span', { className: 'ag-cfg-step-val' }, `${current.swarm?.maxWorkers ?? 8}${t('workersUnit')}`),
                    h('button', {
                      type: 'button',
                      className: 'ag-cfg-step-btn',
                      disabled: (current.swarm?.maxWorkers ?? 8) >= 16,
                      onClick: () => void applyPatch({ swarm: { maxWorkers: Math.min(16, (current.swarm?.maxWorkers ?? 8) + 1) } }),
                    }, '+')))),
              h('div', { className: 'ag-cfg-row' },
                h('div', { className: 'ag-cfg-row-main' },
                  h('div', { className: 'ag-cfg-row-info' },
                    h('div', { className: 'ag-cfg-row-title' }, t('approvalTitle')),
                    h('div', { className: 'ag-cfg-row-desc' }, t('approvalDesc'))),
                  h('div', { className: 'ag-cfg-seg', role: 'group' },
                    [
                      ['delegate-root', 'policyDelegate'],
                      ['auto-read', 'policyAutoRead'],
                      ['strict', 'policyStrict'],
                    ].map(([val, labelKey]) => h('button', {
                      key: val,
                      type: 'button',
                      className: 'ag-cfg-seg-btn',
                      'data-policy': val,
                      'data-active': policy === val ? 'true' : undefined,
                      onClick: () => void applyPatch({ swarm: { approvalPolicy: val } }),
                    }, t(labelKey))))),
                h('div', { className: 'ag-cfg-row-sub' },
                  h('span', null, policyDesc),
                  h('span', { style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '11.5px' } }, policy))))),

          // Minimalist companion plugin recommendation
          h('p', { className: 'ag-cfg-companion' }, t('companionHint')));
      };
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
        let nextGeneration = 0;

        /** Share one transport generation between a session's docks and slash source. */
        function commandScope(sid) {
          if (!availableCache.has(sid)) {
            availableCache.set(sid, { id: String(++nextGeneration), names: null, pending: null, controller: new AbortController() });
          }
          return availableCache.get(sid);
        }

        /** Losing the preset revokes pending responses as well as already issued claims. */
        function invalidateSession(sid) {
          if (typeof sid !== 'string') return;
          availableCache.get(sid)?.controller.abort();
          availableCache.delete(sid);
          orchOutputStore.clear(sid);
          swarmOutputStore.clear(sid);
        }

        /** Discard old responses on reconnect, retaining subscribers until unload. */
        function resetSessions(dispose = false) {
          for (const scope of availableCache.values()) scope.controller.abort();
          availableCache.clear();
          orchOutputStore.clearAll(dispose);
          swarmOutputStore.clearAll(dispose);
          catalogCache = null;
        }

        /** A missing or unrecorded preset is not evidence that the session switched away. */
        function usePresetVisible(sessionId, useProjection) {
          const preset = typeof useProjection === 'function' ? useProjection('agentPreset') : undefined;
          const visible = typeof preset !== 'string' || preset === 'antigravity';
          useEffect(() => {
            if (!visible) invalidateSession(sessionId);
          }, [sessionId, visible]);
          return visible;
        }

        const recordCommandFeedback = (sessionId, cmdName, result, line = '') => {
          if (!sessionId) return;
          const parts = typeof line === 'string' ? line.trim().split(/\s+/u) : [];
          const subcommand = parts.length >= 2 ? parts[1].toLowerCase() : '';
          const payload = {
            kind: result?.kind === 'error' ? 'error' : 'success',
            text: typeof result?.text === 'string' ? result.text : '',
            subcommand,
          };
          if (cmdName === 'orchestrator') orchOutputStore.set(sessionId, payload);
          else if (cmdName === 'swarm') swarmOutputStore.set(sessionId, payload);
        };

        let runRemoteCommand = null;
        if (typeof ctx.inject === 'function') {
          ctx.inject(['remote', 'remote.commands'], (rCtx) => {
            const commandsRemote = rCtx.remote?.commands;
            runRemoteCommand = commandsRemote ? (sid, line) => commandsRemote.execute(sid, line, []) : null;
            const offPreset = rCtx.remote?.$on?.('agent-preset/selected', invalidateSession);
            rCtx.effect?.(() => () => {
              if (typeof offPreset === 'function') offPreset();
              runRemoteCommand = null;
            }, 'antigravity: remote commands');
          });
        }

        let remoteModelCatalog = null;
        let catalogCache = null;
        if (typeof ctx.inject === 'function') {
          ctx.inject(['remote', 'remote.session'], (sCtx) => {
            const sessionRemote = sCtx.remote?.session;
            remoteModelCatalog = typeof sessionRemote?.modelCatalog === 'function'
              ? () => sessionRemote.modelCatalog()
              : null;
            sCtx.effect?.(() => () => { remoteModelCatalog = null; }, 'antigravity: remote modelCatalog');
          });
        }

        const fetchModelCatalog = async (force = false) => {
          if (!force && catalogCache && Date.now() - catalogCache.ts < 60_000) {
            return { ok: true, groups: catalogCache.groups };
          }
          if (typeof remoteModelCatalog === 'function') {
            try {
              const res = await remoteModelCatalog();
              if (res?.ok && Array.isArray(res.value?.groups)) {
                catalogCache = { ts: Date.now(), groups: res.value.groups };
                return { ok: true, groups: res.value.groups };
              }
            } catch {
              // Fall back to Host authenticated HTTP catalog route.
            }
          }
          if (typeof fetch === 'function') {
            try {
              const response = await fetch('api/dsh-antigravity/models', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{}',
              });
              const data = await response.json().catch(() => null);
              if (response.ok && data?.ok === true && Array.isArray(data.value?.groups)) {
                catalogCache = { ts: Date.now(), groups: data.value.groups };
                return { ok: true, groups: data.value.groups };
              }
              return { ok: false, error: data?.error?.message || `HTTP ${response.status}` };
            } catch (error) {
              return { ok: false, error: error instanceof Error ? error.message : String(error) };
            }
          }
          return { ok: false, error: 'Model catalog unavailable.' };
        };

        /** Use the plugin transport first; preserve the legacy runner only for missing routes. */
        async function sendCommand(sessionId, line, scope, signal) {
          if (typeof fetch === 'function') {
            let response;
            try {
              response = await fetch('api/dsh-antigravity/command', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ sessionId, line }),
                ...(signal ? { signal } : {}),
              });
            } catch (error) {
              if (!(error instanceof TypeError && /parse URL|Invalid URL/i.test(error.message) && runRemoteCommand)) throw error;
            }
            if (response) {
              const data = await response.json().catch(() => null);
              if (response.ok && data?.ok === true) return data;
              if (response.status !== 404 || data?.error?.code || !runRemoteCommand) {
                return { ok: false, error: data?.error ?? { code: 'antigravity/http', message: 'HTTP ' + response.status } };
              }
            }
          }
          if (runRemoteCommand && !signal?.aborted && availableCache.get(sessionId) === scope) return runRemoteCommand(sessionId, line);
          return { ok: false, error: { code: 'antigravity/unavailable', message: 'Command runner unavailable.' } };
        }

        /** Commit command feedback only while the original session generation is current. */
        async function runAntigravityCommand(sessionId, line, opts = {}) {
          const scope = commandScope(sessionId);
          let res;
          try {
            res = await sendCommand(sessionId, line, scope, opts.signal ?? scope.controller.signal);
          } catch (error) {
            res = { ok: false, error: { message: error instanceof Error ? error.message : String(error) } };
          }
          if (availableCache.get(sessionId) !== scope) return { ok: false, error: { message: tOrch('cmdExpired') } };
          if (['antigravity/unknown-command', 'antigravity/no-agent'].includes(res?.error?.code)) {
            invalidateSession(sessionId);
            return res;
          }
          const result = res?.ok ? res.value?.result : { kind: 'error', text: res?.error?.message || 'Command failed' };
          if (opts.recordOutput && result) {
            const name = res?.value?.name ?? line.trim().split(/\s+/u)[0].slice(1).toLowerCase();
            recordCommandFeedback(sessionId, name, result, line);
          } else if (opts.dockStore) {
            if (result?.kind === 'error') opts.dockStore.set(sessionId, result);
            else if (opts.clearOnSuccess) opts.dockStore.clear(sessionId);
          }
          return res;
        }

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
          ? ctx.on('connection/reset', () => resetSessions())
          : undefined;
        ctx.effect(() => () => {
          if (typeof offCommandExecuted === 'function') offCommandExecuted();
          if (typeof offConnReset === 'function') offConnReset();
          resetSessions(true);
        }, 'antigravity: command feedback cleanup');

        ctx.effect(() => ctx.locale.register(orchLocale, { en: orchEn, zh: orchZh }), 'antigravity: orchestrator locale');
        ctx.effect(() => ctx.locale.register(swarmLocale, { en: swarmEn, zh: swarmZh }), 'antigravity: swarm locale');
        ctx.effect(() => ctx.locale.register(settingsLocale, { en: settingsEn, zh: settingsZh }), 'antigravity: settings locale');

        const fetchDefaultsApi = async (method = 'GET', payload) => {
          if (typeof fetch !== 'function') {
            return { ok: false, error: 'Defaults RPC unavailable.' };
          }
          try {
            const response = await fetch('api/dsh-antigravity/defaults', {
              method,
              ...(payload !== undefined
                ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }
                : {}),
            });
            const json = await response.json().catch(() => null);
            if (response.ok && json?.ok === true) return { ok: true, value: json.value };
            return { ok: false, error: json?.error?.message || `HTTP ${response.status}` };
          } catch (error) {
            return { ok: false, error: error instanceof Error ? error.message : String(error) };
          }
        };

        const tOrch = typeof ctx.locale?.bind === 'function' ? ctx.locale.bind(orchLocale) : (k) => k;
        const getRunner = () => runAntigravityCommand;
        const OrchestratorDock = createOrchestratorDock(getRunner, fetchModelCatalog, usePresetVisible);
        const SwarmDock = createSwarmDock(getRunner, openSwarmTab, usePresetVisible);
        const SwarmPanel = createSwarmPanel(getRunner, usePresetVisible);
        const SettingsPanel = createSettingsPanel(fetchModelCatalog, fetchDefaultsApi);

        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: 'dsh-antigravity-preset', locale: settingsLocale,
        }, SettingsPanel));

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

            const tSwarm = typeof ctx.locale?.bind === 'function' ? ctx.locale.bind(swarmLocale) : (k) => k;

            const COMMANDS = {
              orchestrator: { t: tOrch, icon: OrchestratorMenuIcon, hint: '[on|off|status|models|set|config|phase]' },
              swarm: { t: tSwarm, icon: SwarmMenuIcon, hint: '[on|off|status|title|config|board|kill]' },
            };

            /** Never infer plugin commands from built-ins or from a failed directory request. */
            async function loadDirectory(sid, scope) {
              try {
                const response = await fetch('api/dsh-antigravity/commands', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ sessionId: sid }),
                  signal: scope.controller.signal,
                });
                const payload = await response.json().catch(() => null);
                const commands = payload?.value?.commands;
                if (!response.ok || payload?.ok !== true || !Array.isArray(commands)) {
                  throw new Error(payload?.error?.message || tOrch('cmdUnavailable'));
                }
                if (availableCache.get(sid) !== scope) throw new Error(tOrch('cmdExpired'));
                const names = new Set(commands.map((item) => item?.name).filter((name) => Object.hasOwn(COMMANDS, name)));
                // Losing a command revokes chips issued for the old directory even when
                // a best-effort preset notification was missed during a reconnect.
                if (scope.names && [...scope.names].some((name) => !names.has(name))) invalidateSession(sid);
                const current = commandScope(sid);
                current.names = names;
                return current;
              } catch (error) {
                if (availableCache.get(sid) === scope) availableCache.delete(sid);
                throw error;
              } finally {
                scope.pending = null;
              }
            }

            /** Cancelling one caller must neither block on the network nor cancel other waiters. */
            async function waitForDirectory(pending, signal) {
              if (!signal) return pending;
              let onAbort;
              const cancelled = new Promise((_, reject) => {
                onAbort = () => reject(signal.reason);
                signal.addEventListener('abort', onAbort, { once: true });
              });
              try {
                return await Promise.race([pending, cancelled]);
              } finally {
                signal.removeEventListener('abort', onAbort);
              }
            }

            /** Share one lookup; a generation change must never silently submit a prompt. */
            async function fetchAvailable(sid, signal) {
              if (typeof sid !== 'string' || !sid.trim()) return undefined;
              signal?.throwIfAborted();
              const scope = commandScope(sid);
              scope.pending ??= loadDirectory(sid, scope);
              const current = await waitForDirectory(scope.pending, signal);
              signal?.throwIfAborted();
              if (availableCache.get(sid) !== current) throw new Error(tOrch('cmdExpired'));
              return current;
            }

            /** Capture identity, never the mutable composer context, when issuing a claim. */
            function makeClaim(sid, cmdName, scope) {
              if (!scope?.names?.has(cmdName) || availableCache.get(sid) !== scope) return undefined;
              return {
                name: cmdName,
                token: '/' + cmdName + ' ',
                hint: COMMANDS[cmdName].hint,
                submit: async (args) => {
                  if (availableCache.get(sid) !== scope) return { kind: 'error', text: tOrch('cmdExpired') };
                  const suffix = typeof args === 'string' && args ? ' ' + args : '';
                  const res = await runAntigravityCommand(sid, '/' + cmdName + suffix, { recordOutput: true });
                  if (!res?.ok) return { kind: 'error', text: res?.error?.message || 'Command failed' };
                  return res.value?.result?.kind === 'error' ? res.value.result : { kind: 'success' };
                },
              };
            }

            /** Return the host pick shape only for a currently available claim. */
            function pickOutcome(claim) {
              return claim ? { claim } : undefined;
            }

            /** Keep row identity stable within a generation, but distinct for each command. */
            function candidateValue(scope, name) {
              return scope.id + ':' + name;
            }

            /** Enter and persisted chips must surface lookup failures rather than sending a prompt. */
            async function resolveClaim(sid, token, signal) {
              if (!token?.startsWith('/') || !Object.hasOwn(COMMANDS, token.slice(1))) return undefined;
              const scope = await fetchAvailable(sid, signal);
              if (scope && availableCache.get(sid) !== scope) throw new Error(tOrch('cmdExpired'));
              return makeClaim(sid, token.slice(1), scope);
            }

            tCtx.effect?.(() => inputTriggers.registerSource({
              trigger: '/',
              name: 'antigravity',
              order: 2,
              warm: (session) => {
                fetchAvailable(session?.sessionId).catch(() => {});
              },
              candidates: async (session, req) => {
                if (req?.position !== 'leading') return [];
                const scope = await fetchAvailable(session?.sessionId, req?.signal).catch(() => null);
                if (!scope || availableCache.get(session.sessionId) !== scope) return [];
                const allItems = Object.entries(COMMANDS)
                  .filter(([name]) => scope.names.has(name))
                  .map(([name, { t, icon, hint }]) => ({
                    name, icon, hint,
                    value: candidateValue(scope, name),
                    label: t('cmdLabel'),
                    section: t('cmdSection'),
                    description: t('cmdDesc'),
                  }));
                const q = typeof req?.query === 'string' ? req.query.trim().toLowerCase() : '';
                if (!q) return allItems;
                return allItems.filter((item) => item.name.includes(q) || item.label.toLowerCase().includes(q));
              },
              onPick: ({ session, candidate }) => {
                const sid = session?.sessionId;
                const scope = availableCache.get(sid);
                if (!scope || candidate.value !== candidateValue(scope, candidate.name)) return undefined;
                return pickOutcome(makeClaim(sid, candidate.name, scope));
              },
              matchSpace: (session, token) => {
                if (!token?.startsWith('/')) return undefined;
                const sid = session?.sessionId;
                const scope = availableCache.get(sid);
                if (scope?.pending) return undefined;
                return pickOutcome(makeClaim(sid, token.slice(1), scope));
              },
              matchClaim: (session, token, signal) => resolveClaim(session?.sessionId, token, signal),
              matchEnter: async (session, line, signal) => {
                const token = typeof line === 'string' ? line.trim().split(/\s+/u)[0].toLowerCase() : '';
                return pickOutcome(await resolveClaim(session?.sessionId, token, signal));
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
