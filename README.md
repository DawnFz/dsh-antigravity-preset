# Antigravity 模式 (`dsh-antigravity-preset`)

> 语言切换：[简体中文](./README.md) · [English](./README.en.md)

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-1-orchestrator.png" alt="Orchestrator 双模型编排与级联模型选择器" width="100%" />
      <br />
      <sub><b>Orchestrator 双模型编排</b> · 级联选模 + 电源停用键</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-2-swarm-graph.png" alt="Swarm 默认星网关系图与四种布局切换" width="100%" />
      <br />
      <sub><b>Swarm 关系图</b> · 星网聚焦 + 双环折叠 + 4 种布局</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-3-swarm-board.png" alt="Swarm 消息板默认从新到旧排列与排序切换" width="100%" />
      <br />
      <sub><b>Swarm 消息板</b> · 默认从新到旧 + 角色分区卡片</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-4-swarm-members.png" alt="Swarm 成员视图与独立 Antigravity 斜杠命令分组" width="100%" />
      <br />
      <sub><b>成员视图 &amp; / 命令</b> · 独立 Antigravity 分组</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-5-steps-recall.png" alt="update_steps 步骤卡、search_transcript 压缩后原文回查与直链文件引用" width="100%" />
      <br />
      <sub><b>步骤卡 &amp; 原文回查</b> · 紧凑胶囊 + 压缩后反查 + 直链引用</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-6-compaction.png" alt="9 段式上下文压缩摘要与压缩后原文回查尾注" width="100%" />
      <br />
      <sub><b>9 段式压缩摘要</b> · 完整续写结构 + 原文回查尾注</sub>
    </td>
  </tr>
</table>

为 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 打造的 **Google Antigravity 智能体模式插件**（当前版本 `v0.9.3`，需 DSH `^0.4.0-rc.1`）。

> **推荐配套**：可按需搭配姐妹主题插件 **[Antigravity 主题 (`dsh-antigravity-theme`)](https://github.com/DawnFz/dsh-antigravity-theme)**（零依赖绑定，独立装卸），获得更接近原生 Antigravity 的桌面视觉体验。

本插件将 Antigravity 的原生行为提示词、底层工具接口、9 段式上下文压缩（含压缩后原文回查与全预设智能双约束自动压缩）以及可按需启用的**双模型编排（Orchestrator）**与**原生无 Sidecar 多智能体协作（Swarm）**整合进 DSH，同时完整保留 DSH 原生的沙箱权限、文件策略、作业管理与 JSONL V4 会话持久化体系。

---

## 核心特性

- **原味 Antigravity 行为规范与底层工具**：精简代码阅读、单轮并行工具调用、克制规划与诚实汇报，注册 `read_file`、`write_file`、`edit_file`、`run_command`、`update_steps`、`search_transcript`、`read_transcript` 共 7 个基础工具。
- **双模型编排闭环（Orchestrator）**：可选开启 `Planner`（规划/审查只读模型）↔ `Executor`（编码执行模型）协作流，具备只读护栏（覆盖根会话与委派子智能体）、`fast_track` 免复核直通、显式/自动摩擦退回、变更后自动复核、静态系统前缀（动态状态与当前激活模型改走尾部 `runtime-context` 增量追加以保护前缀 KV 缓存）、失效模型三级渐进回退与自动清理、压缩后 `activePlan` 原文无损恢复与持久化默认配置。
- **原生无外置服务 Swarm**：直接复用 DSH 内置 `ctx.subagents` 与会话投影实现多智能体并发协作，采用角色无关静态系统提示词避免子智能体状态切换击穿前缀 KV 缓存；支持 `/swarm <task>` 一键启停与任务派发、`worker` / 只读 `verifier` / 只读 `monitor` 分工、`@mention` / `@all` / `@coordinator` 看板消息唤醒、独占协同通道、安全的 Git Worktree 隔离（`.agents/worktrees/<worker>`）与 `land` 分支合并、限流 `paused` 自动感知以及细粒度审批桥接。
- **独立 `/` 菜单分组、分级反馈与可视化设置页**：输入 `/` 时在独立的 `Antigravity` 分类下呈现 `Orchestrator` / `Swarm` 入口；输入栏上方提供状态栏（带线性电源图标 +「停用」按钮、运行中禁用防误触、以及按轻提示 4s 自动收起 / 警告常驻 / 查询报错常驻分级的命令反馈条）；「插件 → Antigravity 模式 → 设置」页支持可视化调整全部 8 项持久化配置与一键恢复默认；右侧栏提供 `Swarm` 面板（非对齐折叠消息板、倒序扁平列表、可缩放/拖拽且带流动圆点与呼吸光效的关系图）。
- **关闭态零开销**：未执行 `/orchestrator on` 或 `/swarm on` 时，不对模型侧注入任何额外编排/蜂群工具与提示词，也不会拦截常规工具/回合钩子。
- **全预设 9 段式智能软压缩 & 原文回查**：独立 `compaction-antigravity` 引擎默认启用 `min(60% 窗口, 375k)` 智能双约束软自动压缩（同时保护单模型会话、Orchestrator 及 Swarm Worker / 子智能体），摘要末尾确定性附带 2 行原文回查尾注，配合 `search_transcript` + `read_transcript` 回查本会话中已保存的历史文本与工具输出；另附适配 DSH 的 `workflow-orchestration` 技能。

---

## 系统架构

```mermaid
flowchart LR
  subgraph Host["DSH Host 平面 (全局持久化与 HTTP 路由)"]
    Idx["index.js<br/>SessionProjections & StorageDomain"]
    Bus["projections.js<br/>状态折叠 & Antigravity 命令总线"]
    Routes["POST /api/dsh-antigravity/commands · /command<br/>POST /api/dsh-antigravity/models · /defaults"]
  end

  subgraph Preset["Antigravity Preset 隔离作用域 (cordis.patch.yml)"]
    Prompt["prompt-text.js / sections.js"]
    CoreTools["tools.js (7 核心工具)<br/>compaction.js (9 段压缩)"]
    Orch["orchestrator.js<br/>只读护栏 · 摩擦回退 · 自动审查"]
    Swarm["swarm.js + swarm-worktree.js<br/>+ swarm-approval.js"]
  end

  subgraph Client["DSH Web 桌面客户端 (client.js)"]
    Dock["OrchestratorDock / SwarmDock<br/>(运行中动作按钮保持可见并禁用)"]
    Slash["inputTriggers ('/')<br/>Antigravity 独立分组"]
    Panel["右侧栏 Swarm 面板<br/>消息板 / 成员 / 流动动效关系图"]
    Rows["tool.call.toolview<br/>11 个本地化工具行"]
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
| `<identity>` | `harness:identity` 诚实声明 DeepSeek Harness（Antigravity 模式）并动态注入当前 `{{model}}` |
| `<conversation_transcript>` | 缺少细节时检索本会话（`search_transcript`），已知编号时精读（`read_transcript`） |
| `<communication_style>` | 精简响应、Markdown、LaTeX 公式与 DSH 原生直链文件路径格式（禁用 `file://`） |
| `<guidelines>` / `<efficient_code_reading>` / `<code_quality>` / `<final_answer_accuracy>` | 先检索定位再按行区间读取、禁止盲目重读、禁止逻辑重复、严禁虚构未核验事实 |
| `<work_efficiently>` | 单轮并行处理互相独立的操作 |
| `<messaging>` | 响应式等待通知，禁止循环轮询 |
| `<plan_execute_protocol>`（可选） | 开启 `/orchestrator on` 后启用规划 ↔ 执行协议 |
| `<subagents>` / Swarm（可选） | 开启 `/swarm on` 后注入多智能体看板协同规范 |

### 11 个本地化工具视图行

| 工具名 | 所属模块 | 功能说明 |
| --- | --- | --- |
| `read_file` | 基础工具 (`tools.js`) | 按 `StartLine` / `LineCount` 读取文件（单页上限 2,000 行或 46,080 字节，支持 `ByteOffset` 续读），支持 PNG / JPEG / GIF / WebP 图片路由 |
| `write_file` | 基础工具 (`tools.js`) | 自动建父目录，默认防覆盖；显式 `Overwrite` 替换或 `Append` 追加 |
| `edit_file` | 基础工具 (`tools.js`) | 精确字面替换并报告替换总数：默认 `Target` 必须唯一，`AllowMultiple: true` 时替换全部出现项；`Edits: [{ Target, Replacement }]` 基于调用前快照原子提交同一文件的多块不重叠编辑，任一失败均不写入。首行定位重叠，详情列出冲突配对或明确省略数量（空 `Replacement` 即删除） |
| `run_command` | 基础工具 (`tools.js`) | 新会话 shell 执行（Windows 为 PowerShell 后端），必填 `Command`（可选 `Summary`、`WaitMs` 默认 `10000`、`IsDaemon`、`NotificationTimeoutSeconds`），超时转入后台并由 DSH `job_*` 管理 |
| `update_steps` | 基础工具 (`tools.js`) | 以 `Steps: [{ Title, Status }]` 提交最多 12 项完整步骤清单（5 种状态），渲染独立 Web 卡片且不随工具折叠 |
| `search_transcript` | 基础工具 (`transcript.js`) | 按 `Query` 从新到旧搜索本会话中已记录的文本，包括压缩前的历史。短命中返回正文，长命中附 `Seq` 与续读位置 |
| `read_transcript` | 基础工具 (`transcript.js`) | 按 `Seq` 精读，按需带相邻事件，按调用标识关联工具输入和结果 |
| `orchestrator_handoff_to_executor` | Orchestrator (`orchestrator.js`) | 规划完成后携带 `plan`、`replan_triggers` 或 `fast_track` 交接至执行模型 |
| `orchestrator_request_replan` | Orchestrator (`orchestrator.js`) | 执行遇阻时携带 `reason` 显式退回规划模型 |
| `swarm` | Swarm (`swarm.js`) | 成员生成（单个 / `n` / `tasks`，支持 `worker`/`verifier`/`monitor` 角色）、状态/模型列表、等待/暂停态冷恢复换模、分支 `land` 合并与安全 `kill` |
| `swarm_post` | Swarm (`swarm.js`) | 发布看板消息，按 `@worker` / `@all` / `@coordinator` 定向或广播唤醒 |

### 工具参数契约

七个核心工具的输入参数统一使用 PascalCase（`ArtifactMetadata`、`Edits`、`Steps` 的嵌套字段同样如此），对外 Schema 仅声明规范名。插件在宿主校验前按白名单归一化已收到的参数，保留会话中的原始调用：

- **字段拼写**：接受大小写、camelCase、snake_case 和明确的旧别名，包括嵌套字段。例如 `Query`、`query` 等价，`is_regex` / `Regex` → `IsRegex`，`MaxResults` → `Limit`，`Sequence` / `EventSeq` → `Seq`。
- **语义别名**：`read_file` 接受 `Count` / `Limit` → `LineCount`；`run_command` 接受 `CommandLine` → `Command`、`ToolSummary` / `description` → `Summary`（仅作为展示摘要）、`WaitMsBeforeAsync` → `WaitMs`。别名同样不区分大小写。
- **冲突与未知字段**：不同写法指向同一规范字段但值不同时整次拒绝，相同值去重接受；未列出的字段不会被猜测映射，仍按未知参数拒绝。例如 `timeoutMs`（总超时，不等于首轮等待 `WaitMs`）、`workdir`、旧 `EndLine`、`justification`、`LineRange`、`BypassSandbox` 均不接受。
- **空值与类型**：仅指定的可选字段将空串、空白或 `null` 视作省略；`EventTypes: []` 不限制类型。保留 `false`、`0` 和原始正文。仅白名单数字字段接受安全整数字符串，搜索布尔选项可接受 `"true"` / `"false"`。覆写、追加、多处替换、守护进程和 `fast_track` 不会把字符串转换为开关。
- **专用工具**：两个 Orchestrator 工具保留小写规范名，兼容拼写，不改变角色和交接阶段。`swarm` 的 `action` 在执行前参与权限判断，`swarm_post` 的 `mentions` 决定投递范围，因此这两个工具仍严格使用原参数。
- **清单输出**：`update_steps` 仍输出小写 `{ steps: [{ title, status }] }`；客户端工具行以及 Orchestrator / Swarm 的只读命令护栏同步识别新旧拼写。

---

## 压缩后如何回查

只在当前智能体的会话内查找，不接受会话 ID，不依赖全文索引。本预设不再主动加载官方实验性工具，已移除 `./session-query` 导出。自行启用的官方工具和侧边栏搜索不受影响。回查无法恢复未写入事件的输出、外部附件或历史中已被裁掉的部分。

1. 用 `search_transcript({"Query":"Target overlaps"})` 搜索。可加 `EventTypes`、`CaseSensitive`、`IsRegex` 或包含两端的 `SeqFrom` / `SeqTo`。排除正在执行的步骤，每个文本块取第一次命中。`Limit` 为 1–50，默认 20；正则最长 256 个字符，超时请缩小范围。
2. 单次最多扫描 4,096 个事件、8 MiB 文本，命中正文合计最多 16 KiB。扫描不完整与结果截断会分别提示；按返回的 `SeqTo` 向前续查。超过扫描预算的单个事件会标明编号，改用精读。
3. 已知事件编号时调用 `read_transcript({"Seq":42})`（编号从 0 开始）。`Before`、`After` 各可取 0–5。目标正文每次最多 12 KiB；沿用同一 `Seq` 和返回的 UTF-8 `ByteOffset` 续读。首次从头精读时，优先核实来源引用和调用标识，否则在对应方向的 128 个事件内查找；关联内容和相邻记录单独限长。

**多块编辑失败时**：各 `Target` 按调用前快照定位，共享换行也算重叠。仅对一对唯一、独立且保留共享边界的冲突给出只读合并建议。先检查建议，保留其他修改后重发完整批次。`AllowMultiple` 不能解决重叠；有先后依赖的修改请分次提交。

## 独立 `/` 斜杠命令菜单

`/orchestrator` 与 `/swarm` 不挂载在 DSH 原生「指令」列表中，而是通过插件总线与客户端 `inputTriggers` 在 `/` 菜单下呈现为独立分组 **`Antigravity`**：

- **Orchestrator**（蓝色双向交换图标）：配置或切换双模型编排（规划模型 + 执行模型）
- **Swarm**（紫色集群拓扑图标）：开启或管理原生多智能体 Swarm 协作

点击菜单项、输入命令后按空格、或直接输入完整命令回车均可触发补全与执行，执行结果直接呈现在输入框上方的反馈卡片中。只有在当前会话已确认命令可用时，空格才会触发补全。

在同一会话中切换到其他预设时，Orchestrator 和 Swarm 会关闭，状态条和命令反馈也会收起。切回 Antigravity 模式不会自动重新开启；需要时请再次输入 `/orchestrator on` 或 `/swarm on`。已保存的默认设置不变。

---

## 双模型编排（Orchestrator）

开启方式：`/orchestrator on [<planner>] <executor>`（首次无持久化配置且未传参时，直接输入 `/orchestrator on` 即可开启并在输入框上方弹出 Dock 状态条，默认暂将两端设为当前会话模型，随后可直接在状态条点击切换）。启用后系统提示词段（`antigravity:orchestrator`）全程保持 100% 静态不变，阶段与路由变更仅通过 `ctx.systemPrompt.context`（`<orchestrator_state>`）在对话尾部增量追加，避免跨阶段切换击穿历史前缀 KV 缓存。

### 命令参考与使用方式

| 命令 | 使用方式示例 | 用途说明 |
| --- | --- | --- |
| `/orchestrator status` | `/orchestrator status` | 查看当前阶段（`off`/`planning`/`executing`/`reviewing`）、Planner/Executor 路由、自动审查、摩擦阈值、自动压缩阈值与本会话交接次数 |
| `/orchestrator models` | `/orchestrator models` | 列出当前已登录/可用的 `provider/model` 路由，并给出可直接复制的启用示例 |
| `/orchestrator on [<planner>] <executor>` | `/orchestrator on`<br>`/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low`<br>`/orchestrator on workbuddy/deepseek-v4.1-flash@low` | 启用双模型编排：无参且无历史配置时以当前会话模型立即开启并弹出状态条供鼠标点选；传双参数或单参数时显式绑定并持久化 |
| `/orchestrator off` | `/orchestrator off` | 停用当前会话的双模型编排，解除规划/复核阶段只读限制并保持当前模型 |
| `/orchestrator set planner\|executor <route>` | `/orchestrator set planner deepseek-official/deepseek-reasoner`<br>`/orchestrator set executor workbuddy/deepseek-v4.1-flash@low` | 更新并持久化默认 Planner 或 Executor 模型路由至 `storageDomain`；若当前正处于该角色阶段会立即热切换 |
| `/orchestrator config auto-review on\|off` | `/orchestrator config auto-review off` | 开启或关闭执行阶段改动文件后的自动只读复核（`reviewing`），配置持久化，默认 `on` |
| `/orchestrator config friction <1-10>` | `/orchestrator config friction 3` | 设置连续工具失败多少次后自动退回 Planner 重规划（范围 `1`–`10`），配置持久化，默认 `2` |
| `/orchestrator config compact <tokens\|percent%\|percent%+tokens\|off>` | `/orchestrator config compact 60%+375k`<br>`/orchestrator config compact 300k`<br>`/orchestrator config compact 60%`<br>`/orchestrator config compact off` | 设置全预设自动软压缩阈值（默认智能双约束 `60%+375k`，即 `min(窗口×60%, 375k)`；亦支持仅固定 Token `64k`–`2000k`、仅窗口百分比 `10%`–`95%`，或 `off` 跟随 DSH 原生 90%），同时覆盖普通单模型、Orchestrator 及子智能体 / Swarm Worker |
| `/orchestrator phase planning\|executing` | `/orchestrator phase executing` | 手动强制切换当前工作阶段，并同步切换对应的 Planner（只读）或 Executor（可写）模型路由 |

### 闭环机制、缓存保护与 Dock 交互

- **静态系统前缀 + 尾部上下文**：`antigravity:orchestrator` 段保持静态常量，动态 `<orchestrator_state>` 挂载在 `ctx.systemPrompt.context`，在 `planning` → `executing` → `reviewing` → `planning` 往返时最大程度保留各模型的 KV 前缀缓存。
- **双约束软压缩与原计划防丢**：全预设默认套用 `min(60% 窗口, 375k)` 智能双约束软自动压缩（并按软阈值等比缩放 `quoteTokens` 与保留尾），亦可在编排器会话内通过 `/orchestrator config compact` 覆盖；一旦执行或复核期发生 `compaction/summary`，自动在 `<orchestrator_state>` 中补回原版 `<active_plan>` 与 `Replan triggers`，直到退回重规划或进入下一用户回合再清理。
- **只读护栏与 `fast_track`**：处于 `planning` 或 `reviewing` 阶段时，`tools/pre-execute` 在根会话及全部委派子智能体上统一拦截文件写入工具、副作用工具（`schedule_*`、`update_goal`、`plugin_*`、`swarm` 变更操作）以及**基于启发式检测**的写入/破坏性 shell 命令（非形式化 OS 沙箱）。若规划交接时传入 `fast_track: true`，执行完成后将跳过自动复核并直接复位至 `planning`。
- **自动摩擦退回**：执行阶段连续工具失败达到阈值、命令返回非零退出码，或同一文件编辑达到阈值（`HOT_FILE_EDIT_THRESHOLD = 4`）后紧邻再次失败（`failed && hotFile`）时，通过 `tools/post-execute` 自动退回 `planning` 并通知模型重规划。
- **自动审查与复位**：执行阶段产生变更并在回合结束时，自动切换至 Planner 模型运行一次只读 `reviewing` 复核，随后复位回 `planning` 等待下次交接。
- **Dock 状态条与点击选模**：实时展示 `[提供商] [模型 推理强度]` 风格的 Planner / Executor 胶囊按钮、当前阶段、交接次数及快捷切换与电源图标「停用」按钮；点击任意路由胶囊即可向上弹出双栏级联选模菜单（左侧选模型、右侧滑出对应推理强度子菜单，支持搜索与持久化保存）。会话运行期间模型胶囊保持原有对比度不置灰（仅禁用点击并显示 `not-allowed` 光标），右侧切换与停用按钮同样保持可见且禁用防误触。

---

## 原生 Swarm 多智能体协作

开启方式：`/swarm on [标题]`，完全运行于当前 DSH 进程内部。系统提示词段（`antigravity:swarm`）采用与角色和实时人数完全解耦的静态常量协议，确保子智能体 `working`/`waiting`/`killed` 状态变化、消息板发帖或 `fork` 派生不会改写任何成员的前缀 KV 缓存。

### 命令参考与使用方式

| 命令 | 使用方式示例 | 用途说明 |
| --- | --- | --- |
| `/swarm status` | `/swarm status` | 查看集群开关、标题、`worktree`/`max-workers`/`approval` 配置、活跃成员数与完整成员花名册 |
| `/swarm on [title]` | `/swarm on 遥测修复集群`<br>`/swarm on` | 在当前根会话启用原生 Swarm（可选传入面板显示标题），向模型开放 `swarm` 与 `swarm_post` 工具 |
| `/swarm <task>` | `/swarm 审计所有错误处理并补充回归测试` | 一键开启 Swarm、记录任务目标并自动向 `@coordinator` 派发拆解与协同启动指令 |
| `/swarm off` | `/swarm off` | 中断并释放全部活跃成员激活句柄、清理干净的 worktree（自动保留未提交改动的脏 worktree 并提示路径），随后关闭 Swarm |
| `/swarm title <title>` | `/swarm title Auth 模块重构` | 动态更新 Swarm Dock 条与右侧栏面板顶部显示标题 |
| `/swarm config worktree on\|off` | `/swarm config worktree on` | 设置新建成员的默认工作区隔离方式（`off` 为共享根目录 `inherit`，`on` 为创建隔离工作树 `worktree`），配置持久化 |
| `/swarm config max-workers <1-16>` | `/swarm config max-workers 6` | 设置同时在役（非 `killed`）成员上限（`1`–`16`，默认 `8`），配置持久化；实际并发上限受宿主 `maxActiveSubagents` 约束 |
| `/swarm config approval delegate-root\|auto-read\|strict` | `/swarm config approval auto-read` | 设置子智能体工具审批策略（`delegate-root` 委派至根审批、`auto-read` 自动放行只读工具、`strict` 严格把关），配置持久化 |
| `/swarm board [limit]` | `/swarm board 20`<br>`/swarm board` | 查看最近 `N` 条消息板发言记录（范围 `1`–`50`，默认 `12`；投影最多保留最近 `120` 条） |
| `/swarm land <name> [auto\|ff-only\|no-ff]` | `/swarm land feat` | 核对工作树与主仓干净度后将指定成员分支合并回根仓库；若存在合并冲突则自动 `git merge --abort` 保持主仓整洁 |
| `/swarm kill <name\|all> [force]` | `/swarm kill worker-1`<br>`/swarm kill worker-1 force` | 停止成员并释放其 DSH 常驻槽位；默认 `force=false` 拒绝删除含未提交改动的 worktree（传入 `force` 可显式丢弃） |

### 角色约束、独占通道与工作区安全

- **成员角色 (`role`) 与限流感知 (`paused`)**：`swarm(action="add")` 支持 `worker`（默认）、只读 `verifier`（阻断文件写入与启发式写入 shell）与只读 `monitor`（轻量停滞巡检提醒）。子智能体触发 HTTP `429`/配额限流时自动标为 `paused` 并在看板通知 `@coordinator`，随后可通过 `swarm(action="model")` 换模并在下次唤醒/冷恢复时自动同步生效。
- **独占协同通道 & 容量回滚**：Swarm 启用期间拦截通用 `subagent` / `subagent_fork` / `send_message` 绕行，强制经由看板记录；批量生成成员部分失败时自动原子回滚已建激活与 worktree。
- **Git Worktree 隔离与合并（`swarm-worktree.js`）**：对 `workspace: "worktree" | "share" | "branch"` 或开启默认工作树隔离的成员，自动创建并校验 `.agents/worktrees/<worker>`；终止成员时默认保护未提交改动，通过 `swarm(action="land")` 安全合入主仓。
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

- **9 段式续写压缩与原文回查（`compaction.js`）**：在隔离分组中继承 `BasicCompactionEngine`，完整保留 DSH Token 计价、检查点锁与 `/compact`，并将压缩摘要模板替换为 9 段式结构：`Task Overview` → `Done` → `Files Already Read` → `Code Map` → `Key Findings` → `Errors & Fixes` → `Active Context` → `Next Steps` → `Commitments & Constraints`，摘要末尾自动附加 2 行幂等原文回查尾注。默认全预设启用 `min(60% 窗口, 375k)` 双约束软自动压缩，同时覆盖单模型会话、Orchestrator 与 Swarm Worker / 子智能体，可在插件设置页或 `/orchestrator config compact` 中随时调整。
- **`workflow-orchestration` 技能**：位于 `skills/workflow-orchestration/SKILL.md`，通过 `customSkillDirs` 挂入本预设作用域，指导模型使用 DSH 原生 JavaScript `workflow` 工具进行扇出、管道与聚合编排。

---

## 安装指南

### 更新已有安装

在 DSH 的 **插件 → Antigravity 模式** 中直接更新到 `0.9.3`，无需先停用或卸载。

看到「已安装，重启后生效」时，可能仍有会话在使用旧版。请等当前任务结束后重启 DSH，不必重复安装。如果显示「更新失败，已恢复到旧版」，则这次更新没有成功。

### 方式一：通过 npm / 插件市场安装（推荐）

```powershell
dsh plugin add dsh-antigravity-preset
```

或在 DSH 客户端左侧 **插件市场** 搜索 `dsh-antigravity-preset` 一键安装（支持在「插件」页检测 npm 新版本与一键更新）。

### 方式二：通过源码目录安装

1. 克隆本仓库或解压发布的安装包至本地任意目录（确保目录根下直接包含 `package.json`）：
   ```powershell
   git clone https://github.com/DawnFz/dsh-antigravity-preset.git
   ```
2. 在 DeepSeek Harness 客户端打开 **插件** → 选择「添加插件」并指向上述目录。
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
├── client.js                          # Web 客户端：工具行、Dock、Slash 菜单与 Swarm 面板
├── runtime-0.9.3/                     # Host 与预设代码，目录名随发布版本更新
│   ├── index.js                       # Host 入口：投影注册、Defaults 域与 HTTP 命令路由
│   ├── adapters.js                    # 跨作用域安全模块解析器 (`resolveHostModule`)
│   ├── tools.js / tool-params.js       # 工具实现与参数归一化
│   ├── transcript.js / transcript-regex.js  # 当前会话回查与隔离正则匹配
│   ├── edit-plan.js                   # 快照定位与只读冲突诊断
│   ├── projections.js                 # Orchestrator & Swarm 会话投影及命令总线
│   ├── llm-routes.js                  # 路由规格解析、模型目录枚举与持久化 Defaults
│   ├── orchestrator.js                # 双模型规划/执行/审查编排、状态上下文与护栏插件
│   ├── swarm.js                       # 原生无 Sidecar Swarm 核心与 @mention 调度
│   ├── swarm-worktree.js              # .agents/worktrees/<worker> 隔离管理与路径校验
│   ├── swarm-approval.js              # Worker approval/request 审批桥接器
│   ├── compaction.js                  # 继承 BasicCompactionEngine 的 9 段式压缩与软阈值控制
│   └── prompt-text.js / sections.js   # 移植系统提示词与按段注入组装
├── locale/                            # 插件标题与精简说明本地化 (`en.json`, `zh.json`)
├── skills/workflow-orchestration/     # DSH 原生 workflow 编排技能文档 (`SKILL.md`)
├── host-contract.test.mjs             # 宿主导出、压缩、UI 槽位与发版目录检查
├── upgrade.test.mjs / test-support/   # 跨版本更新、回退后重试与会话恢复
├── tools.test.mjs                     # 基础工具、分页、原文搜索、空占位兼容、步骤卡与客户端行测试
├── orchestrator.test.mjs              # Orchestrator 状态机、失效模型回退、默认设置 RPC、全预设双约束软压缩与选模 UI 测试
├── swarm.test.mjs                     # Swarm 看板、Worktree、审批、角色/限流、缓存与 UI 测试
└── icon.svg / LICENSE / README*.md / CHANGELOG.md / screenshots.json
```

---

## 开发与测试

五组自动化测试仅随源码提供。新增工具应从 Schema 派生兼容规则，测试别名、占位、冲突、非法输入零副作用、权限和预览；例外须说明原因。升级测试需要完整的 Git 历史、`tar` 和 `node`。它在临时 `DSH_HOME` 中运行 DSH 自带的更新器和会话服务，仅用离线文件模拟包查询、安装与移除，不连接 npm，也不操作桌面端配置。覆盖 `0.8.9`、`0.8.10`、`0.9.0`、`0.9.1` 和 `0.9.2`；工作树尚未升版时只在临时副本模拟下一版本目录。

```powershell
# 1. JS 语法与清单校验
Get-ChildItem -File *.js, *.mjs, runtime-*/*.js, test-support/*.mjs | ForEach-Object { node --check $_.FullName }
node -e "for (const file of ['package.json', 'locale/zh.json', 'locale/en.json']) JSON.parse(require('fs').readFileSync(file, 'utf8'))"

# 2. 运行全部测试 (Windows 需使用 DSH 内置 Electron Node 运行时，并管道至 Out-String)
$env:ELECTRON_RUN_AS_NODE = "1"
$env:DSH_INSTALL_DIR = "<DSH_INSTALL_ROOT>\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh"
$env:AG_PRESET_TEST_DIR = (Get-Location).Path
& "<DSH_INSTALL_ROOT>\DeepSeek Harness.exe" --test host-contract.test.mjs tools.test.mjs orchestrator.test.mjs swarm.test.mjs upgrade.test.mjs | Out-String
```

---

## 开源协议

基于 [MIT License](./LICENSE) 开源。
