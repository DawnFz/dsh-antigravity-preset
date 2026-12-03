# Antigravity Mode (`dsh-antigravity-preset`)

> Language: [简体中文](./README.md) · [English](./README.en.md)

**Google Antigravity Agent Mode Plugin** for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) (`v0.8.3`).

Integrates Antigravity's native behavioral directives, low-level file/shell/checklist tools, and 9-section continuation compaction into DSH, alongside opt-in **dual-model Orchestrator** (`Planner <-> Executor <-> Reviewer`) and **native no-sidecar Swarm** multi-agent coordination — while fully honoring DSH sandboxing, approvals, job lifecycles, and V4 JSONL session persistence.

---

## Highlights

- **Antigravity Directives & Core Toolset**: Economical code reading, single-turn parallel calls, restrained planning, and strict final-answer accuracy backed by `read_file`, `write_file`, `edit_file`, `run_command`, `update_steps`, and `update_focus`.
- **Dual-Model Orchestrator (`/orchestrator`)**: Enforces read-only planning & post-mutation review on the Planner model while delegating code edits & command execution to the Executor model, with automatic friction hand-back and persisted route defaults.
- **Native No-Sidecar Swarm (`/swarm`)**: Coordinates multiple worker subagents directly over DSH's built-in `ctx.subagents` and session projections, complete with `@mention` / `@all` / `@coordinator` board wakeups, opt-in `.agents/worktrees/<worker>` git worktree isolation, and configurable approval policies.
- **Dedicated `/` Menu Category & Native UI**: Isolates `Orchestrator` and `Swarm` under an independent `Antigravity` section in the `/` slash menu (with custom icons, capitalized labels, and bilingual descriptions), dock status bars above the composer (keeping action buttons visible yet disabled while a turn is running), and a right-sidebar `Swarm` panel featuring collapsible asymmetric board cards, reverse-chronological flat member rows, and an interactive pan/zoom graph with uniform flowing-dot channels and breathing status dots.
- **Zero Overhead When Off**: When neither `/orchestrator on` nor `/swarm on` is active, zero extra tools, zero prompt tokens, and zero lifecycle overhead are added.
- **9-Section Compaction & Workflow Skill**: Custom `compaction-antigravity` engine (`Files Already Read` + `Code Map` preservation) and the DSH-adapted `workflow-orchestration` skill.

---

## Architecture

```mermaid
flowchart LR
  subgraph Host["DSH Host Plane (Persistence & HTTP Routes)"]
    Idx["index.js<br/>SessionProjections & StorageDomain"]
    Bus["projections.js<br/>Projection Folds & Command Bus"]
    Routes["POST /api/dsh-antigravity/commands<br/>POST /api/dsh-antigravity/command"]
  end

  subgraph Preset["Antigravity Preset Isolated Scope (cordis.patch.yml)"]
    Prompt["prompt-text.js / sections.js"]
    CoreTools["tools.js (6 core tools)<br/>compaction.js (9-section summary)"]
    Orch["orchestrator.js<br/>Read-only Guard · Friction · Auto-review"]
    Swarm["swarm.js + swarm-worktree.js<br/>+ swarm-approval.js"]
  end

  subgraph Client["DSH Web Client (client.js)"]
    Dock["OrchestratorDock / SwarmDock<br/>(Disabled & visible while running)"]
    Slash["inputTriggers ('/')<br/>Antigravity Section"]
    Panel["Right-Sidebar Swarm Panel<br/>Board / Members / Animated Graph"]
    Rows["tool.call.toolview<br/>10 Localized Tool Rows"]
  end

  Orch -->|registerAntigravityCommand| Bus
  Swarm -->|registerAntigravityCommand| Bus
  Idx --> Routes
  Routes --> Bus
  Slash -->|fetch JSON| Routes
  Panel -->|useProjection / commands| Routes
  Dock -->|state / commands| Routes
  Preset -->|V4 Ignorable Events| Idx
```

---

## Prompt & Tooling

### Localized Tool Rows (`10` total)

| Tool | Scope | Behavior |
| --- | --- | --- |
| `read_file` | Core (`tools.js`) | Bounded line ranges via `StartLine` / `EndLine` (800 lines or 46,080 source bytes max per page, resumable via `ByteOffset`) and PNG / JPEG / GIF / WebP image routing |
| `write_file` | Core (`tools.js`) | Auto-creates parent directories, protects existing files unless `Overwrite: true` or `Append: true` |
| `edit_file` | Core (`tools.js`) | Literal match-all replacement with count reporting (empty replacement deletes target text) |
| `run_command` | Core (`tools.js`) | Fresh shell per invocation (PowerShell backend on Windows), detaching to DSH background jobs after `WaitMsBeforeAsync` |
| `update_steps` | Core (`tools.js`) | Up to 12 imperative steps with 5 states rendered as a persistent checklist card |
| `update_focus` | Focus (`focus.js`) | Concise live phase status line backed by V4 ignorable session records |
| `orchestrator_handoff_to_executor` | Orchestrator | Transfers a verified plan and `replan_triggers` from Planner to Executor |
| `orchestrator_request_replan` | Orchestrator | Hands control back from Executor to Planner with diagnostic `reason` |
| `swarm` | Swarm | Spawns workers (`add`, `n`, `tasks`), lists routes/status, sets title, and enforces scoped `kill` |
| `swarm_post` | Swarm | Posts messages to the Swarm board and wakes `@worker` / `@all` / `@coordinator` recipients |

### Independent `/` Slash Category

Typing `/` presents a dedicated **`Antigravity`** group above/outside generic host commands:

- **`Orchestrator`** (`/orchestrator`) — blue swap icon, capitalized label, localized English/Chinese descriptions
- **`Swarm`** (`/swarm`) — purple cluster icon, capitalized label, localized English/Chinese descriptions

---

## Dual-Model Orchestrator (`/orchestrator`)

Enable via `/orchestrator on <planner> <executor>` (or `/orchestrator on <executor>` to retain the current model as Planner).

| Command | Description |
| --- | --- |
| `/orchestrator status` | Show current phase, routes, auto-review/friction settings, and handoff count |
| `/orchestrator models` | List available `provider/model` routes from `ctx.llm` |
| `/orchestrator on [<planner>] <executor>` | Enable Orchestrator (or auto-load persisted defaults if omitted) |
| `/orchestrator off` | Disable Orchestrator |
| `/orchestrator set planner\|executor <route>` | Save persistent default route |
| `/orchestrator config auto-review on\|off` | Toggle automatic read-only review after mutations |
| `/orchestrator config friction <1-10>` | Configure consecutive error threshold for automatic replan hand-back |
| `/orchestrator phase planning\|executing` | Switch active phase and model route manually |

---

## Native Swarm Coordination (`/swarm`)

Enable via `/swarm on [title]` for zero-sidecar multi-agent collaboration.

| Command | Description |
| --- | --- |
| `/swarm status` | Inspect active roster, worktree/approval policy, and board counts |
| `/swarm on [title]` | Activate Swarm with an optional cluster title |
| `/swarm off` | Terminate active workers, clean up isolated worktrees, and disable Swarm |
| `/swarm title <title>` | Update display title |
| `/swarm config worktree on\|off` | Toggle default `.agents/worktrees/<worker>` isolation (default `off`) |
| `/swarm config max-workers <1-16>` | Set concurrent non-killed worker cap (1–16) |
| `/swarm config approval delegate-root\|auto-read\|strict` | Configure worker tool approval policy |
| `/swarm board [limit]` | View recent board messages (bounded projection retains last `120` posts / `40` approvals) |
| `/swarm kill <name\|all>` | Terminate a worker or all active workers |

Right-sidebar **`Swarm`** panel features:
- **Board**: Asymmetric responsive cards (left-aligned purple for Coordinator, right-aligned green for workers, centered dashed banners for system/status) with `#seq` badges and kind pills, collapsed by default with click-to-expand and top `Expand all` / `Collapse all`.
- **Members**: Flat hairline-divided list ordered reverse-chronologically (newest worker on top, `@Coordinator` at the bottom), omitting static briefs and revealing dynamic latest updates on click.
- **Graph**: BFS-layered collision-free SVG layout with wheel zoom (`0.35x`–`2.4x`), click-drag pan, floating `− / % / +` controls, breathing `working` / `waiting` dots, unidirectional purple dotted flow tracks, and unified dual-lane purple/green bidirectional flow tracks.

---

## Installation

1. Clone this repository or extract a release archive to a local folder containing `package.json`:
   ```powershell
   git clone https://github.com/DawnFz/dsh-antigravity-preset.git
   ```
2. In DSH Desktop **Plugins**, add the folder (`dsh-antigravity-preset`).
3. **Restart DSH Desktop** so Host HTTP routes and projections register cleanly.
4. Select **「Antigravity 模式」** as the session preset.

---

## Testing

All **38 automated unit tests** run against the bundled DSH Node/Electron host modules (`tools.test.mjs`: 15, `orchestrator.test.mjs`: 13, `swarm.test.mjs`: 10):

```powershell
# 1. Syntax & manifest check
Get-ChildItem *.js | ForEach-Object { node --check $_.FullName }
node -e "JSON.parse(require('fs').readFileSync('package.json', 'utf8'))"

# 2. Run all 38 tests on Windows using DSH's Electron Node runtime
$env:ELECTRON_RUN_AS_NODE = "1"
$env:DSH_INSTALL_DIR = "D:\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh"
$env:AG_PRESET_TEST_DIR = (Get-Location).Path
& "D:\DeepSeek Harness\DeepSeek Harness.exe" --test tools.test.mjs orchestrator.test.mjs swarm.test.mjs
```

---

## License

Released under the [MIT License](./LICENSE).
