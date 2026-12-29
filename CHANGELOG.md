# 更新日志 / Changelog

All notable changes to `dsh-antigravity-preset` are documented in this file.

## [0.9.3] - 2026-12-30

### Fixed
- 从 Antigravity 模式切到其他预设时，关闭当前会话的 Orchestrator 和 Swarm，收起状态条、选模弹层与命令反馈。隔离旧版会话检查点，防止切换前启动的命令和目录请求在切换后重新激活功能或恢复失效的命令。切回后需手动开启，保留已保存的默认设置。（[Issue #4](https://github.com/DawnFz/dsh-antigravity-preset/issues/4)）

### Tests
- 补充预设切换、旧版检查点恢复、异步操作失效及命令缓存的回归测试，增加从 `0.9.2` 升级的正式版样本。（[Issue #4](https://github.com/DawnFz/dsh-antigravity-preset/issues/4)）

## [0.9.2] - 2026-12-30

### Changed
- 七个基础工具及两个 Orchestrator 交接工具按 Schema 统一处理参数拼写、明确别名和允许的空占位，先合并等价值再由宿主校验。保留空文件、删除、命令原文和严格布尔开关。`swarm` 与 `swarm_post` 仍使用原始封闭参数。
- 原文回查限定在当前智能体会话。`search_transcript` 改为近期优先，保留旧参数，明确区分扫描未完成与结果截断；`read_transcript` 按 `Seq` 精读、关联工具调用和结果，支持有界上下文与 UTF-8 字节续读。同步压缩尾注、只读审批策略和中英文工具行。
- 不再主动挂载实验性的五个 `session_*` 工具；删除 `./session-query` 包导出及兼容层。不修改用户另行启用的官方工具或全局搜索索引。

### Fixed
- `edit_file` 诊断按原始快照完整收集冲突配对、首行显示位置和未写入状态，长报告列出省略数量。仅对无歧义的共享边界提供只读合并建议，仍须重发完整批次。
- 拒绝互斥输入的误导性预览；统一只读命令护栏与实际执行使用的命令拼写规则。

### Tests
- 增加原文回查、参数兼容、编辑区间穷举与角色边界用例；补充 `0.9.1` 正式版升级样本，覆盖 `0.8.9`、`0.8.10`、`0.9.0`、`0.9.1` 升级至 `0.9.2` 以及回退后重试。

## [0.9.1] - 2026-12-29

### Fixed
- **修复 `session_*` 会话查询工具传入空占位参数误报存储不可用（`session-query.js` / `cordis.patch.yml` / `package.json`）**：
  - 新增薄兼容包装模块 `dsh-antigravity-preset/session-query` 委托宿主 `@deepseek-ai/dsh-tool-session-query`，保留原生 Schema、跨工作区权限校验与输出格式不变。
  - 在校验、执行与调用卡片渲染前按封闭白名单将可选空占位参数（如 `session_id: ""` / 纯空格、空时间串、空 `fields: []` / `session_ids: []` / `parent_session_ids: []` 及 `null`）归一化为省略，避免触发持久化路径编码异常而被误报为 `Error: session history storage is unavailable`；同时严格保留合法的 `0` / `false`、必填字段、未知字段及外部会话跨工作区鉴权。

### Added
- **补充 `session-query` 兼容测试与 `0.9.0` 升级回归基线（`tools.test.mjs` / `host-contract.test.mjs` / `upgrade.test.mjs`）**：
  - 新增空占位参数归一化单测及基于真实 `SessionQueryEngine` + `JsonlSessionPersistence` 的端到端集成测试；在 `upgrade.test.mjs` 中补充 `0.9.0` 正式版升级基线（有/无保留会话升级），全套自动化测试扩展至 86 项。

## [0.9.0] - 2026-12-29

### Fixed
- **修复启用状态下更新后自动回退**：后台代码按发布版本分目录加载，避免旧会话仍在使用的模块与新版入口混用。`0.8.9` 和 `0.8.10` 用户可直接更新，无需先停用或卸载。旧会话仍占用旧版时，DSH 可能提示安装成功后重启。
- **修复更新成功却无法创建新会话**：Orchestrator 以 `antigravityOrchestratorV5` 登记新版状态，避免与 `0.8.9` 的旧格式冲突。Dock 和 Swarm 侧栏同步读取新状态，保留历史事件名称与已保存的配置。

### Added
- **跨版本更新回归测试**：在隔离环境中验证两个旧版在有、无会话占用时直接升级，以及更新失败回退后的同进程重试；检查新旧会话的工具、命令与历史状态恢复。新增打包目录与版本号一致性检查。

## [0.8.10] - 2026-12-29

### Added
- **压缩后原文回查体系（`cordis.patch.yml` / `tools.js` / `compaction.js` / `prompt-text.js` / `sections.js`）**：
  - 原生接入 DSH 会话查询套件 `@deepseek-ai/dsh-tool-session-query`（`session_search`、`session_event_search`、`session_event_read` 等 5 个工具），支持跨会话搜索与按事件序号精读上下文。
  - 新增并行安全只读工具 `search_transcript`（直扫当前会话原始事件日志，含被压缩折叠的历史事件与完整未截断的 `tool/result` 正文，支持字面/正则匹配、事件类型与序号范围过滤，自动排除当前进行中的未闭合步骤），并同步加入只读审批白名单与参数归一化。
  - 9 段式压缩摘要末尾确定性附加 2 行幂等原文回查尾注，配合 `<conversation_transcript>` 规范提示模型按需反查被压缩的历史细节。
- **插件详情页可视化设置面板与鉴权默认配置接口（`index.js` / `client.js` / `package.json`）**：
  - 在鉴权 RPC 通道挂载 `/api/dsh-antigravity/defaults`（`GET` / `POST` / `PATCH` / `DELETE`），支持读取、校验更新、探测失效模型及一键恢复出厂默认。
  - 在 DSH「插件 → Antigravity 模式 → 设置」页挂载 3 分组共 8 项可视化配置（全预设自动软压缩阈值与实时窗口触发预览、Orchestrator 默认 Planner/Executor 路由与失效警示清理、改后自动审查、连续失败回退阈值、Swarm 默认 Worktree 隔离、最大 Worker 并发上限、审批策略），支持实时保存、一键恢复默认与底部配套主题提示。
- **全预设双约束智能软自动压缩（`compaction.js` / `projections.js` / `llm-routes.js` / `orchestrator.js`）**：
  - 将软自动压缩从仅限 Orchestrator 扩展至整个 Antigravity 模式预设，默认采用双约束 `min(60% 窗口, 375k)`（同时覆盖普通单模型会话、Orchestrator 以及 Swarm Worker / 子智能体），兼容旧版持久化配置并支持 `/orchestrator config compact <60%+375k|300k|60%|off>`。
  - 对齐 DSH `0.4.x` 原生 `90%` / `32k` 参数，按软阈值等比缩减摘要引用预算（`quoteTokens`），并在软阈值瞬时未收敛且仍远低于原生硬上限时静默延后，避免消耗原生失败熔断计数。

### Changed
- **提示词精简、真实模型身份注入与 DSH 原生直链文件引用（`prompt-text.js` / `orchestrator.js`）**：
  - `harness:identity` 启用模板插值，诚实声明 DeepSeek Harness（Antigravity 模式）并动态注入当前 `{{model}}`；Orchestrator 尾部 `<orchestrator_state>` 同步透出实时激活模型 `active_model`。
  - 文件引用规范改为 DSH 原生可点击路径格式（工作区相对路径、`C:/...` 正斜杠路径、`#L10-L20` 与空格 `%20` 编码），明确禁止 `file://` 前缀导致链接无法打开。
  - 统一代码阅读与并行批处理提示词，消除过时行数上限与标签冲突；移除无客户端展示宿主的 `update_focus` 工具及 `focus.js`。
- **Orchestrator 失效模型三级渐进回退（`orchestrator.js`）**：命令行显式输入不存在的模型仍直接报错；隐式读取持久化或会话内旧路由时按「降级无效推理强度 → 有效默认路由 → 当前会话模型」三级自动回退，自动清理已删除的失效默认配置并输出明确警告，同时覆盖手动切阶段、交接、退回、自动复核与 `/plan` 联动路径。
- **Dock「停用」按钮与命令分级反馈条（`client.js`）**：
  - `OrchestratorDock` 与 `SwarmDock` 右侧由容易混淆的纯 `×` 升级为线性电源 SVG +「停用 / Off」按钮（悬停浅红提示，运行期间保持可见并禁用防误触）。
  - 命令反馈升级为分级展示：常规操作轻提示 4 秒后自动收起（悬停暂停、点击原地钉住不重渲染），警告采用常驻琥珀条，状态查询与报错采用常驻详情框。
- **全新靛蓝紫矢量图标与 6 张真实 DSH 实机特点图（`icon.svg` / `package.json` / `assets/` / `screenshots.json` / `README*.md`）**：
  - 补齐 `package.json` 顶层 `"icon": "./icon.svg"` 与 `"dsh.manifestVersion": 1`，修复 DSH `0.4.x` 插件顶栏与侧栏不显示自定义图标的问题，并换装与 `dsh-antigravity-theme` 呼应的靛蓝紫姐妹图标。
  - 将演示画廊由 4 张手绘示意图升级为 6 张真实 DSH 实机浅色模式截图（新增步骤卡与原文回查、9 段式压缩摘要两张实机图），并在 README 与设置页底部补充零绑定的 `dsh-antigravity-theme` 配套推荐。

### Fixed
- **修复 Host 初始化异步竞态（`index.js`）**：修复 `index.js` 在 Cordis 异步 `ctx.inject` 下过早结束初始化导致会话投影注册与默认存储域未就绪的问题。
- **单元测试扩展至 76 项**：`host-contract.test.mjs`（4 项）、`tools.test.mjs`（26 项）、`orchestrator.test.mjs`（21 项）、`swarm.test.mjs`（25 项），在 DSH `0.4.0-rc.1` 上全部通过。

## [0.8.9] - 2026-12-27

### Changed & Fixed
- **迁移至 DSH `^0.4.0-rc.1` 宿主基线（`package.json` / `cordis.patch.yml` / `swarm.js` / `README*.md`）**：
  - 将 `package.json` 中的 `"engines.dsh"` 升级为 `"^0.4.0-rc.1"`，匹配 DSH `0.4.x` 版本校验。
  - 从 `cordis.patch.yml` 移除 DSH `0.4.0-rc.1` 已删除的 `@deepseek-ai/dsh-workflow-ptc`、`@deepseek-ai/dsh-tool-workflow` 及外层 `delegation` / `workflowEngine` 隔离组，直接平铺保留 `tool-subagent-control`（`interrupt: true`）、`tool-subagent` 与 `tool-subagent-fork`。
  - 将 `swarm.js` 的 429/额度受限自动暂停监听从已移除的 `agent/request-error` 迁移至 `agent/request-finish`（在 `reason.kind` 为 `error` 或 `aborted` 时通过 `reason.failure` 识别限流并置为 `paused`）。
- **同步 0.4.x 契约与单元测试（`host-contract.test.mjs` / `swarm.test.mjs` / `orchestrator.test.mjs`）**：更新 `engines.dsh`（拒绝 `0.2.x` 与 `0.3.x`）、`cordis.patch.yml` 包存在性、`agent/request-finish` 生命周期钩子及 `BasicCompactionEngine` 压缩测试桩；全套 72 项测试在 DSH `0.4.0-rc.1` 上全部通过。

## [0.8.8] - 2026-12-25

### Fixed
- **修复 `edit_file` 空占位参数误判互斥及空 `Edits: []` 预览异常（`tools.js` / `tools.test.mjs`）**：
  - 仅当 `Target` / `Replacement` 为非空字符串且 `Edits` 为非空数组时才判定为同时提供两种编辑形式；`Edits` 附带空串 `Target: ""` / `Replacement: ""` 占位时正常执行多块编辑，单块编辑附带空数组 `Edits: []` 时忽略空数组并完整保留单块 `Replacement: ""` 的删除语义，非空冲突及缺字段报错均列出具体字段名与 `Edits` 条数。
  - 同步修复 `presentCall` 在 `Edits: []` 配单块编辑时输出空 `diffs: []` 预览卡片的问题，并补强 Schema 字段描述中的互斥省略提示。（[Issue #3](https://github.com/DawnFz/dsh-antigravity-preset/issues/3)）
- **单元测试扩展至 72 项**：`host-contract.test.mjs`（4 项）、`tools.test.mjs`（24 项）、`orchestrator.test.mjs`（19 项）、`swarm.test.mjs`（25 项）。（[Issue #3](https://github.com/DawnFz/dsh-antigravity-preset/issues/3)）

## [0.8.7] - 2026-12-18

### Added
- **`edit_file` 多块原子编辑与重复替换控制（`tools.js` / `tools.test.mjs`）**：
  - 新增 `AllowMultiple`（默认 `false`）：为 `true` 时替换每个 `Target` 的全部出现项，并对 `Edits` 中每个 `Target` 生效；默认多匹配时返回 `FS_AMBIGUOUS_EDIT` 并提示补充上下文或启用 `AllowMultiple`。
  - 新增 `Edits: [{ Target, Replacement }]`（1–50 项），与单块 `Target`/`Replacement` 互斥。所有 `Target` 在调用前的 LF 归一化文件快照上定位；跨编辑重叠、未找到、空目标或默认多匹配会一次列明全部失败项且不写入。全部通过后以一次版本受保护的宿主 `editText` 整文件提交，复用宿主的行尾恢复、大小边界、原子发布与策略处理；空 `Replacement` 删除匹配文本，结果报告替换总数，展示卡片为每项生成一条 diff。（[PR #2](https://github.com/DawnFz/dsh-antigravity-preset/pull/2)）
- **工具参数前置归一化（`tool-params.js` / `package.json`）**：新增 `normalizeToolArguments` / `withNormalizedArguments` / `commandArgumentForGuard`，在 `defineTool` 校验前按封闭白名单归一化六个核心工具及其嵌套字段（`ArtifactMetadata`、`Edits[]`、`Steps[]`）；支持规范字段大小写回退与既有别名，冲突和未知字段仍拒绝，不修改调用方入参快照或 enum/自由文本。打包清单 `files` 同步加入 `tool-params.js`。（[PR #2](https://github.com/DawnFz/dsh-antigravity-preset/pull/2)）

### Changed
- **六个核心工具的规范入参统一为 PascalCase（`tools.js` / `focus.js` / `tool-params.js` / `README*.md`）**：`run_command` 使用 `Command` / `Summary` / `WaitMs` / `IsDaemon` / `NotificationTimeoutSeconds`，`update_steps` 输入使用 `Steps[].Title/Status`，`update_focus` 使用 `Focus`；`read_file` / `write_file` 及其嵌套字段同样支持归一化回退。兼容规则：规范字段匹配大小写不敏感；`read_file` 接受 `Count` / `Limit` → `LineCount`；`run_command` 接受 `CommandLine` → `Command`、`ToolSummary` / `description` → `Summary`（仅展示摘要）、`WaitMsBeforeAsync` → `WaitMs`。不同值的冲突写法整次拒绝，相同值去重接受；`timeoutMs`、`workdir`、旧 `EndLine`、`justification`、`LineRange`、`BypassSandbox` 等不支持字段不做猜测映射，仍按未知参数拒绝。输出形状不变（`update_steps` 仍为小写 `{ steps: [{ title, status }] }`，`update_focus` 仍为 `{ focus }`）；会话记录保留原始参数，客户端工具行与 Orchestrator / Swarm 只读命令护栏同步识别新旧拼写。（[PR #2](https://github.com/DawnFz/dsh-antigravity-preset/pull/2)）
- **`edit_file` 单块替换默认要求唯一匹配（`tools.js` / `tools.test.mjs`）**：不再默认替换全部匹配项；`Target` 恰好出现一次才成功，需要替换全部出现项时显式传入 `AllowMultiple: true`。（[PR #2](https://github.com/DawnFz/dsh-antigravity-preset/pull/2)）
- **补充「工具参数契约」文档（`README.md` / `README.en.md`）**：更新六个核心工具的参数说明，新增规范字段、大小写/别名回退、冲突与未知字段拒绝以及稳定输出形状的说明。（[PR #2](https://github.com/DawnFz/dsh-antigravity-preset/pull/2)）
- **单元测试扩展至 71 项**：`host-contract.test.mjs`（4 项）、`tools.test.mjs`（22 项）、`orchestrator.test.mjs`（20 项）、`swarm.test.mjs`（25 项）。（[PR #2](https://github.com/DawnFz/dsh-antigravity-preset/pull/2)）

### Fixed
- **文件工具行长路径布局修复（`client.js` / `tools.test.mjs`）**：`read_file` / `write_file` / `edit_file` 的目标路径过长时，工具行触发按钮不再被 flex 压缩，标签文字不再覆盖分隔圆点、路径不再左移贴到标签；仅带文件目标的行（`data-target`）固定 trigger，`run_command` 与失败/准备状态行保持原有收缩与省略行为。（[PR #1](https://github.com/DawnFz/dsh-antigravity-preset/pull/1)）

## [0.8.6] - 2026-12-13

### Added
- **声明 DSH `^0.3.0-rc.1` 宿主版本要求与契约测试（`package.json` / `host-contract.test.mjs`）**：在 `package.json` 中新增 `"engines": { "dsh": "^0.3.0-rc.1" }` 供插件市场识别宿主兼容性；新增 `host-contract.test.mjs`（4 项测试）校验宿主导出、压缩/子智能体原型、`cordis.patch.yml` 包解析及 UI 槽位服务。
- **步骤清单胶囊折叠与正文边界自动下沉（`client.js`）**：
  - 将步骤卡标题升级为浅底圆角胶囊按钮（展示汇总状态图标与完成计数，如 `4/4 步骤`），支持随时点击展开/收起；运行中默认展开，本轮结束后（含正常完成与报错中断）自动折叠为紧凑胶囊，完整保留每轮历史步骤且避免中断续跑时上下叠出两张大清单。
  - 连续工具调用与思考期间步骤卡保持稳定不跳动，避免切分下方实时状态条；仅在模型输出可见正文后自动下沉到正文正下方、后续工具调用上方，且不越过最终答复（同时兼容历史会话分页回放）。
- **Orchestrator 百分比软自动压缩与反复改错回退护栏（`orchestrator.js` / `llm-routes.js` / `projections.js` / `compaction.js`）**：`/orchestrator config compact` 扩展支持 `<tokens|percent%|off>`（`10%`–`95%`）并持久化保存，按当前模型上下文窗口动态换算软压缩阈值并自适应保护小窗口尾部保留量；摩擦检测新增同一文件反复编辑失败震荡识别，触发后自动退回规划模型重规划。
- **Swarm 未合并提交保护、看板查询与星网双环布局优化（`swarm.js` / `swarm-worktree.js` / `client.js`）**：
  - `kill` 与 `/swarm off` 新增未合并提交保护，默认拒绝删除存在未合并提交的工作树（需先 `land` 合并或显式传入 `force: true`）；`land` 合并结果返回目标分支名。
  - `swarm(action="board", limit?)` 支持按需查询最近 `1`–`50` 条消息（默认 `20`，单条裁剪 160 字符）；`swarm(action="status")` 透出配置上限、宿主并发上限与实际生效上限（`configuredMaxWorkers` / `hostMaxActiveSubagents` / `effectiveMaxWorkers`）。
  - 星网关系图升级为**同心双环布局与静默节点折叠**：默认折叠无通信关联的已终止历史成员，将活跃成员紧凑排布于内环、有通信记录的已终止成员错位排布于外环，并在画布右上角提供 `仅活跃 / 默认 / 全部` 筛选切换；`/swarm <task>` 任务标题与 `SwarmDock` 状态条统一按 35 字符截断并固定右侧统计区防挤压。

### Changed & Fixed
- **适配 DSH `0.3.0-rc.1` 基线变更（`cordis.patch.yml` / `adapters.js` / `focus.js` / `compaction.js` / `orchestrator.js` / `swarm.js`）**：将宿主已移除的 `tool-office` 替换为 `tool-document`（`@deepseek-ai/dsh-tool-document`）；会话记录读写统一接入 `@deepseek-ai/dsh-session-store`；条件工具改用 `ctx.tools.include(...)` 动态控制可见性；为压缩引擎补齐 `sessionProjections` 依赖。
- **`read_file` 参数重构与行数上限提升（`tools.js` / `prompt-text.js` / `README*.md`）**：以 `LineCount` 替代易填反的 `EndLine`，单次读取上限由 `800` 行提升至 `2000` 行（保留 `46080` 字节硬上限与 `ByteOffset` 续读）。
- **Swarm 并发派发与权限边界加固（`swarm.js`）**：Swarm 开启期间同步拦截 `workflow` 绕过；加固 `verifier` / `monitor` 只读权限；严格校验 `fork` 目标并在回退时给出明确提示；并发派生增加同步槽位预留防超限；关闭释放前等待子智能体进入空闲状态。
- **单元测试扩展至 65 项**：`host-contract.test.mjs`（4 项）、`tools.test.mjs`（17 项）、`orchestrator.test.mjs`（19 项）、`swarm.test.mjs`（25 项）。

## [0.8.5] - 2026-12-06

### Added
- **Orchestrator 级联选模与一键启用（`index.js` / `orchestrator.js` / `client.js`）**：新增鉴权 Host 路由 `POST /api/dsh-antigravity/models` 枚举可用模型与推理强度；支持 `/orchestrator on` 无参立即启用并在 `OrchestratorDock` 状态条中直点选模、悬停切换推理强度并持久化路由。
- **Orchestrator 扩展只读护栏与 `fast_track`（`orchestrator.js` / `projections.js`）**：规划与审查阶段的只读护栏延伸覆盖委派子智能体、副作用工具及启发式变更 Shell 命令检测；`orchestrator_handoff_to_executor` 新增 `fast_track` 参数支持免复核直通。
- **Swarm 角色边界、安全工作树合并与限流治理（`swarm.js` / `swarm-worktree.js` / `projections.js`）**：支持 `/swarm <task>` 一键启停与任务派发、`worker` / 只读 `verifier` / 只读 `monitor` 分工（保持 `antigravity:swarm` 系统前缀静态一致）、独占看板通道（Swarm 开启期间拦截通用 `subagent`/`send_message` 绕过）、安全 worktree 删除（默认拒绝删除含未提交改动的工作树）、`/swarm land` / `swarm(action="land")` 分支合并（冲突时自动 `git merge --abort`）、HTTP 429/限流 `paused` 状态感知、停滞看门狗提醒以及冷恢复换模同步。
- **Swarm 关系图四种布局、消息板排序切换与成员视图增强（`client.js`）**：关系图默认启用「星网」布局并提供「星网 / 双列 / 横树 / 大纲」切换及协调者可读缩放聚焦（含「适应全图」按钮）；消息板默认「从新到旧」并支持切换「从旧到新」；成员面板展示 `paused` 状态与角色徽章。
- **原创「星网核心」矢量图标与 2×2 界面演示画廊（`icon.svg` / `assets/` / `screenshots.json` / `README*.md`）**：重绘原创 `180×180` 星网核心插件图标；更新 4 张高清脱敏界面演示截图、`screenshots.json` 及中英文 README 顶部的 2×2 预览表格。

### Changed & Fixed
- **`run_command` 最小参数调用（`tools.js`）**：仅传 `{ command }` 即可执行（自动补全摘要与默认 `10000` ms 等待阈值），并拒绝空白命令。
- **生命周期与压缩降级加固（`compaction.js` / `index.js` / `cordis.patch.yml` / `swarm.js`）**：宿主缺失压缩基类方法时降级告警；`index.js` 完善子智能体判定与 Fiber 状态常量；`cordis.patch.yml` 技能路径解析增加兜底；`swarm.js` 退出/终止时释放激活句柄、遵循宿主 `maxActiveSubagents` 并发上限并在批量派生失败时回滚。
- **测试扩展至 54 项**：`tools.test.mjs`（16 项）、`orchestrator.test.mjs`（18 项）、`swarm.test.mjs`（20 项）。

## [0.8.4] - 2026-12-06

### Added
- **Orchestrator 可配置软自动压缩（`compaction.js` / `orchestrator.js` / `llm-routes.js`）**：开启 Orchestrator 后默认按 `300k`（300,000 tokens）触发软自动压缩并收紧尾部保留预算（约 `45k`），通过 `/orchestrator config compact <tokens|off>` 支持 `64k`–`2000k` 自定义或 `off` 关闭，并持久化到 `storageDomain`。
- **压缩后原计划无损补回（`projections.js` / `orchestrator.js`）**：在 `orchestrator_handoff_to_executor` 时记录当前回合 `activePlan` 与 `replanTriggers`，一旦执行/复核期间发生 `compaction/summary`，自动在尾部 `<orchestrator_state>` 中无损恢复计划原文。
- **命令使用说明升级**：在 `README.md` 与 `README.en.md` 中补充了 `/orchestrator` 与 `/swarm` 全部子命令的使用方式、示例与用途说明。

### Fixed
- **Swarm & Orchestrator 前缀缓存静态化（`swarm.js` / `orchestrator.js`）**：
  - 将 `antigravity:swarm` 静态化为角色无关常量协议，消除子智能体状态翻转（`working`/`waiting`/`killed`）、`swarm_post` 发帖及 `fork` 时反复覆写 System Prompt `node 0` 导致的全集群 KV 缓存雪崩。
  - 将 `antigravity:orchestrator` 静态化为固定协议段，动态阶段/路由状态迁移至基于尾部追加的 `ctx.systemPrompt.context('antigravity:orchestrator-state')`，避免 `planning` ↔ `executing` ↔ `reviewing` 切换击穿历史前缀缓存。

## [0.8.3] - 2026-12-03

### Fixed
- 补全 `locale/en.json` 英文标题（`Antigravity Mode`）与英文简介，修复英文语言环境下仍显示中文元信息的问题。

### Added
- 仓库根目录新增 `screenshots.json` 与 `assets/` 界面演示截图，供 `dsh-market` 商店自动抓取展示。

## [0.8.2] - 2026-12-02

### Added
- **Dual-Model Orchestrator (`orchestrator.js`)**：支持 Planner ↔ Executor ↔ Reviewer 闭环，包含 `tools/pre-execute` 只读硬护栏、`tools/post-execute` 摩擦自动回退、变更后自动复核、`/orchestrator` 命令集、共享 `storageDomain` 默认路由持久化以及 V4 JSONL 投影冷重载。
- **Native No-Sidecar Swarm (`swarm.js`, `swarm-worktree.js`, `swarm-approval.js`)**：基于 `ctx.subagents` 与投影事件实现多智能体并发协作，包含 `swarm` / `swarm_post` 工具、`@mention` / `@all` / `@coordinator` 定向唤醒、可选 `.agents/worktrees/<worker>` Git Worktree 隔离以及 `delegate-root` / `auto-read` / `strict` 审批策略。
- **Host HTTP 命令路由与独立 `/` 分组 (`index.js`, `projections.js`, `client.js`)**：挂载 `/api/dsh-antigravity/commands` 与 `/api/dsh-antigravity/command`，客户端注册独立 `inputTriggers` 源，将 `/orchestrator` 与 `/swarm` 从内置「指令」拆出至独立的 `Antigravity` 分组，配备自定义 SVG 图标、首字母大写名称及中英文描述。
- **完整客户端交互界面 (`client.js`)**：
  - 全部 10 个工具的本地化图标与动作行呈现。
  - 输入框上方 `OrchestratorDock` 与 `SwarmDock` 状态条（会话运行中操作按钮保持可见并禁用点击）。
  - 右侧栏 `Swarm` 面板（非对齐默认折叠消息板、倒序扁平动态成员列表、支持滚轮缩放/拖拽与等间距流点动效/呼吸状态点的关系图）。
- **测试体系（38 项单元测试）**：覆盖 [tools.test.mjs](tools.test.mjs)（15 项）、[orchestrator.test.mjs](orchestrator.test.mjs)（13 项）与 [swarm.test.mjs](swarm.test.mjs)（10 项）。

### Changed
- 统一插件及预设显示名称为 **「Antigravity 模式」**，精简预设简介文案并补全中英文 `README`。
- 调整 `SwarmTabTitle` 图标间距与 `paddingRight: 30px`，对齐宿主自带页签避免关闭按钮遮挡。
