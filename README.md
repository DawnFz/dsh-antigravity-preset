# Antigravity 模式 (`dsh-antigravity-preset`)

> 语言切换：[简体中文](./README.md) · [English](./README.en.md)

为 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 打造的 **Google Antigravity 智能体模式插件**（当前版本 `v0.8.2`）。

本插件将 Antigravity 的原生行为提示词、底层工具接口、9 段式上下文压缩以及可按需启用的**双模型编排（Orchestrator）**与**原生无 Sidecar 多智能体协作（Swarm）**整合进 DSH，同时完整保留 DSH 原生的沙箱权限、文件策略、作业管理与 JSONL V4 会话持久化体系。

---

## 核心特性

- **原味 Antigravity 行为规范与底层工具**：精简代码阅读、单轮并行工具调用、克制规划与诚实汇报，注册 `read_file`、`write_file`、`edit_file`、`run_command`、`update_steps`、`update_focus` 共 6 个核心工具，并在会话轨迹中以本地化标题与图标展示。
- **双模型编排闭环（Orchestrator）**：可选开启 `Planner`（规划/审查只读模型）↔ `Executor`（编码执行模型）协作流，具备只读硬护栏、显式/自动摩擦退回、变更后自动复核以及持久化的默认模型配置。
- **原生无外置服务 Swarm**：直接复用 DSH 内置 `ctx.subagents` 与会话投影实现多智能体并发协作，支持 `@mention` / `@all` / `@coordinator` 看板消息唤醒、可选 Git Worktree 隔离（`.agents/worktrees/<worker>`）以及细粒度审批桥接。
- **独立 `/` 菜单分组与原生桌面 UI**：输入 `/` 时在独立的 `Antigravity` 分类下呈现带图标、大写名称与中英文说明的 `Orchestrator` / `Swarm` 入口；输入栏上方提供状态栏（运行中禁用操作防止误触），右侧栏提供 `Swarm` 面板（非对齐折叠消息板、倒序扁平列表、可缩放/拖拽且带流动圆点与呼吸光效的关系图）。
- **关闭态零开销**：未执行 `/orchestrator on` 或 `/swarm on` 时，不对模型侧注入任何额外工具与系统提示词，也不会拦截常规工具/回合钩子。
- **9 段式续写压缩 & Workflow 技能**：独立 `compaction-antigravity` 引擎（保留 `Files Already Read` 与 `Code Map`）及适配 DSH 的 `workflow-orchestration` 技能。

---

## 系统架构

```mermaid
flowchart LR
  subgraph Host["DSH Host 平面 (全局持久化与 HTTP 路由)"]
    Idx["index.js<br/>SessionProjections & StorageDomain"]
    Bus["projections.js<br/>状态折叠 & Antigravity 命令总线"]
    Routes["POST /api/dsh-antigravity/commands<br/>POST /api/dsh-antigravity/command"]
  end

  subgraph Preset["Antigravity Preset 隔离作用域 (cordis.patch.yml)"]
    Prompt["prompt-text.js / sections.js"]
    CoreTools["tools.js (6 核心工具)<br/>compaction.js (9 段压缩)"]
    Orch["orchestrator.js<br/>只读护栏 · 摩擦回退 · 自动审查"]
    Swarm["swarm.js + swarm-worktree.js<br/>+ swarm-approval.js"]
  end

  subgraph Client["DSH Web 桌面客户端 (client.js)"]
    Dock["OrchestratorDock / SwarmDock<br/>(运行中动作按钮保持可见并禁用)"]
    Slash["inputTriggers ('/')<br/>Antigravity 独立分组"]
    Panel["右侧栏 Swarm 面板<br/>消息板 / 成员 / 流动动效关系图"]
    Rows["tool.call.toolview<br/>10 个本地化工具行"]
  end

  Orch -->|registerAntigravityCommand| Bus
  Swarm -->|registerAntigravityCommand| Bus
  Idx --> Routes
  Routes --> Bus
  Slash -->|fetch JSON| Routes
  Panel -->|useProjection / 命令| Routes
  Dock -->|状态订阅 / 命令| Routes
  Preset -->|V4 Ignorable 事件| Idx
```

---

## 提示词与核心工具

### 行为提示词移植策略

基础提示词从 Antigravity 实机系统提示词提取，仅将模板变量字面化并把工具名称映射到 DSH 工具体系：

| 段落 | 说明 |
| --- | --- |
| `<identity>` | 身份定位与 `<USER_REQUEST>` 约定 |
| `<communication_style>` | 精简响应、Markdown、LaTeX 公式与 `file://` 可点击路径格式 |
| `<guidelines>` / `<efficient_code_reading>` / `<code_quality>` / `<final_answer_accuracy>` | 先检索定位再按行区间读取、禁止盲目重读、禁止逻辑重复、严禁虚构未核验事实 |
| `<work_efficiently>` | 单轮并行处理互相独立的操作 |
| `<messaging>` | 响应式等待通知，禁止循环轮询 |
| `<plan_execute_protocol>`（可选） | 开启 `/orchestrator on` 后启用规划 ↔ 执行协议 |
| `<subagents>` / Swarm（可选） | 开启 `/swarm on` 后注入多智能体看板协同规范 |

### 10 个本地化工具视图行

| 工具名 | 所属模块 | 功能说明 |
| --- | --- | --- |
| `read_file` | 基础工具 (`tools.js`) | 按 `StartLine` / `EndLine` 读取文件（单页上限 800 行或 46,080 字节，支持 `ByteOffset` 续读），支持 PNG / JPEG / GIF / WebP 图片路由 |
| `write_file` | 基础工具 (`tools.js`) | 自动建父目录，默认防覆盖；显式 `Overwrite` 替换或 `Append` 追加 |
| `edit_file` | 基础工具 (`tools.js`) | 精确字面替换全部匹配项并报告次数（空 `Replacement` 即删除） |
| `run_command` | 基础工具 (`tools.js`) | 新会话 shell 执行（Windows 为 PowerShell 后端），超过 `WaitMsBeforeAsync` 转入后台并由 DSH `job_*` 管理 |
| `update_steps` | 基础工具 (`tools.js`) | 提交最多 12 项完整步骤清单（5 种状态），渲染独立 Web 卡片且不随工具折叠 |
| `update_focus` | 焦点工具 (`focus.js`) | 输出当前任务阶段的一线实时焦点摘要，支持 JSONL V4 持久化与每轮重置 |
| `orchestrator_handoff_to_executor` | Orchestrator (`orchestrator.js`) | 规划完成后携带 `plan` 与 `replan_triggers` 交接至执行模型 |
| `orchestrator_request_replan` | Orchestrator (`orchestrator.js`) | 执行遇阻时携带 `reason` 显式退回规划模型 |
| `swarm` | Swarm (`swarm.js`) | 成员生成（单个 / `n` 副本 / `tasks` 分片）、状态/模型列表与权限控制下 `kill` |
| `swarm_post` | Swarm (`swarm.js`) | 发布看板消息，按 `@worker` / `@all` / `@coordinator` 定向或广播唤醒 |

---

## 独立 `/` 斜杠命令菜单

`/orchestrator` 与 `/swarm` 不挂载在 DSH 原生「指令」列表中，而是通过插件总线与客户端 `inputTriggers` 在 `/` 菜单下呈现为独立分组 **`Antigravity`**：

- **Orchestrator**（蓝色双向交换图标）：配置或切换双模型编排（规划模型 + 执行模型）
- **Swarm**（紫色集群拓扑图标）：开启或管理原生多智能体 Swarm 协作

点击菜单项、输入命令后按空格、或直接输入完整命令回车均可触发补全与执行，执行结果直接呈现在输入框上方的反馈卡片中。

---

## 双模型编排（Orchestrator）

开启方式：`/orchestrator on <planner> <executor>`（若只传一个路由，默认保留当前会话模型作为 Planner）。

### 命令参考

| 命令 | 作用 |
| --- | --- |
| `/orchestrator status` | 查看当前阶段、Planner/Executor 路由、自动审查与交接统计 |
| `/orchestrator models` | 列出当前已登录/可用的 `provider/model` 路由及启用示例 |
| `/orchestrator on [<planner>] <executor>` | 启用双模型编排（缺省参数时尝试自动加载已保存的默认配置） |
| `/orchestrator off` | 停用双模型编排并解除阶段限制 |
| `/orchestrator set planner\|executor <route>` | 更新并持久化默认 Planner 或 Executor 路由 |
| `/orchestrator config auto-review on\|off` | 开启/关闭写操作后自动进入 `reviewing` 复核阶段 |
| `/orchestrator config friction <1-10>` | 设置连续失败触发自动退回规划的阈值 |
| `/orchestrator phase planning\|executing` | 手动切换当前阶段与对应模型路由 |

### 闭环机制与 Dock 交互

- **只读硬护栏**：处于 `planning` 或 `reviewing` 阶段时，`tools/pre-execute` 拦截所有文件写入工具以及含破坏/写入命令的 shell 调用。
- **自动摩擦退回**：执行阶段连续工具失败达到阈值、命令返回非零退出码或同一文件编辑频次过高（`HOT_FILE_EDIT_THRESHOLD = 4`）时，通过 `tools/post-execute` 自动退回 `planning` 并通知模型重规划。
- **自动审查与复位**：执行阶段产生变更并在回合结束时，自动切换至 Planner 模型运行一次只读 `reviewing` 复核，随后复位回 `planning` 等待下次交接。
- **Dock 状态条**：实时展示阶段、两条模型路由、交接次数及快捷切换/关闭按钮；会话运行期间按钮保持可见但自动置灰禁用（`cursor: not-allowed`），防止运行中误切换。

---

## 原生 Swarm 多智能体协作

开启方式：`/swarm on [标题]`，完全运行于当前 DSH 进程内部。

### 命令参考

| 命令 | 作用 |
| --- | --- |
| `/swarm status` | 查看集群状态、Worktree/审批配置与成员花名册 |
| `/swarm on [title]` | 启用原生 Swarm 并可选设置看板标题 |
| `/swarm off` | 停止全部活跃成员、清理关联 Git Worktree 并关闭 Swarm |
| `/swarm title <title>` | 更新集群显示标题 |
| `/swarm config worktree on\|off` | 切换是否默认启用 Git Worktree 隔离（默认 `off`） |
| `/swarm config max-workers <1-16>` | 设置最大同时在役成员数（不含 `killed`，上限 `16`） |
| `/swarm config approval delegate-root\|auto-read\|strict` | 设置子智能体需要审批的工具处置策略 |
| `/swarm board [limit]` | 查看最近发言记录（投影上限保留最近 `120` 条） |
| `/swarm kill <name\|all>` | 终止单个成员或全部活跃成员 |

### 工作区隔离与审批策略

- **Git Worktree 隔离（`swarm-worktree.js`）**：对配置 `workspace: "share"` / `"branch"` 且启用工作树隔离的成员，自动创建并校验安全路径 `.agents/worktrees/<worker>`；终止成员或关闭 Swarm 时自动清理 worktree（不动主仓提交）。
- **审批桥接（`swarm-approval.js`）**：
  - `delegate-root`（默认）：保留工作区读写授权与规则校验，并将关键敏感请求委派或记录到审批投影（上限 `40` 条）。
  - `auto-read`：自动放行只读工具查询，修改与命令继续受限审批。
  - `strict`：严格拦截或交由根审批流程把关。

### 右侧栏 `Swarm` 面板

- **消息板 (`Board`)**：非对齐响应式消息卡片（协调者左对齐紫边、Worker 右对齐绿边、系统/状态通知居中虚线框），带 `#序号` 与类型标签（系统/指派/汇报/状态/审批），默认折叠为单行预览，支持单条与一键全部展开。
- **成员 (`Members`)**：无外框纯分割线扁平列表，按生成时间**倒序从上往下排**（最新创建的 Worker 位于顶部，`@协调者` 固定于最底部）；过滤静态 `brief`，若有动态汇报或状态发言则提供默认折叠的 `#序号 · 最新动态` 展开条。
- **关系图 (`Graph`)**：基于 BFS + 子树跨度的防重叠分层布局，支持以指针为中心鼠标滚轮缩放（`0.35x`–`2.4x`）、左键拖拽平移与右上角 `− / % / +` 重置工具条；无箭头与计数胶囊干扰，**单向通信**为紫色虚线与等间距紫色流动圆点，**双向通信**合并为紫+绿平行双虚线双向流点，`执行中`（绿）与 `等待中`（蓝）节点呈呼吸光晕动效。

---

## 上下文压缩与工作流技能

- **9 段式续写压缩（`compaction.js`）**：在隔离分组中继承 `BasicCompactionEngine`，完整保留 DSH Token 计价、检查点锁与 `/compact`，并将压缩摘要模板替换为 9 段式结构：`Task Overview` → `Done` → `Files Already Read` → `Code Map` → `Key Findings` → `Errors & Fixes` → `Active Context` → `Next Steps` → `Commitments & Constraints`。
- **`workflow-orchestration` 技能**：位于 `skills/workflow-orchestration/SKILL.md`，通过 `customSkillDirs` 挂入本预设作用域，指导模型使用 DSH 原生 JavaScript `workflow` 工具进行扇出、管道与聚合编排。

---

## 安装指南

### 方式一：通过插件目录安装（推荐）

1. 克隆本仓库或解压发布的安装包至本地任意目录（确保目录根下直接包含 `package.json`）：
   ```powershell
   git clone https://github.com/DawnFz/dsh-antigravity-preset.git
   ```
2. 在 DeepSeek Harness 客户端打开 **插件** → 选择「添加插件」并指向上述目录（如需直接体验本地开发，也可安装桌面 profile 目录链接）。
3. **重启 DSH Desktop** 让 Host 路由与投影注册生效。
4. 在新会话右上角/输入框模式菜单切换至 **「Antigravity 模式」**。

> [!NOTE]
> 所有文件读写、命令执行、作业与权限检查均继续遵循 DSH 当前会话的沙箱模式与审批规则，插件不会绕过宿主安全边界。

---

## 仓库目录结构

```text
dsh-antigravity-preset/
├── package.json                       # 插件清单、exports 与 DSH 客户端注入声明
├── cordis.patch.yml                   # Antigravity 模式 Cordis 分组与插件装配配置
├── index.js                           # Host 入口：投影注册、Defaults 域与 HTTP 命令路由
├── client.js                          # Web 客户端：工具行、Dock、Slash 菜单与 Swarm 面板
├── adapters.js                        # 跨作用域安全模块解析器 (`resolveHostModule`)
├── tools.js                           # Antigravity 风格基础工具实现与路径/边界保护
├── focus.js                           # update_focus 工具与 V4 忽略记录投影
├── projections.js                     # Orchestrator & Swarm 会话投影及命令总线
├── llm-routes.js                      # 路由规格解析、模型目录枚举与持久化 Defaults
├── orchestrator.js                    # 双模型规划/执行/审查编排与护栏插件
├── swarm.js                           # 原生无 Sidecar Swarm 核心与 @mention 调度
├── swarm-worktree.js                  # .agents/worktrees/<worker> 隔离管理与路径校验
├── swarm-approval.js                  # Worker approval/request 审批桥接器
├── compaction.js                      # 继承 BasicCompactionEngine 的 9 段式压缩引擎
├── prompt-text.js / sections.js       # 移植系统提示词与按段注入组装
├── locale/                            # 插件标题与精简说明本地化 (`en.json`, `zh.json`)
├── skills/workflow-orchestration/     # DSH 原生 workflow 编排技能文档 (`SKILL.md`)
├── tools.test.mjs                     # 基础工具、分页、PowerShell 作业与客户端行测试 (15 项)
├── orchestrator.test.mjs              # Orchestrator 状态机、护栏、持久化与路由测试 (13 项)
├── swarm.test.mjs                     # Swarm 看板、Worktree、审批与 UI 测试 (10 项)
├── icon.svg / LICENSE / README*.md / CHANGELOG.md
```

---

## 开发与测试

全套共 **38 项自动化测试**（依赖 DSH 运行时宿主模块解析）：

```powershell
# 1. JS 语法与清单校验
Get-ChildItem *.js | ForEach-Object { node --check $_.FullName }
node -e "JSON.parse(require('fs').readFileSync('package.json', 'utf8'))"

# 2. 运行全部 38 项单元测试 (Windows 需使用 DSH 内置 Electron Node 运行时)
$env:ELECTRON_RUN_AS_NODE = "1"
$env:DSH_INSTALL_DIR = "D:\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh"
$env:AG_PRESET_TEST_DIR = (Get-Location).Path
& "D:\DeepSeek Harness\DeepSeek Harness.exe" --test tools.test.mjs orchestrator.test.mjs swarm.test.mjs
```

---

## 开源协议

基于 [MIT License](./LICENSE) 开源。
