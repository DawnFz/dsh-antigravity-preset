# 更新日志 / Changelog

All notable changes to `dsh-antigravity-preset` are documented in this file.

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
