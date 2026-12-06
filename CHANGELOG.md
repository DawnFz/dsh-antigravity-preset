# 更新日志 / Changelog

All notable changes to `dsh-antigravity-preset` are documented in this file.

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
