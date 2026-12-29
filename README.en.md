# Antigravity Mode (`dsh-antigravity-preset`)

> Language: [简体中文](./README.md) · [English](./README.en.md)

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-1-orchestrator.png" alt="Dual-model Orchestrator cascading model and reasoning-effort picker" width="100%" />
      <br />
      <sub><b>Dual-Model Orchestrator</b> · Cascading Picker &amp; Power-Off Control</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-2-swarm-graph.png" alt="Swarm Graph default radial focus view and four-layout switcher" width="100%" />
      <br />
      <sub><b>Swarm Graph</b> · Radial Focus, Dual-Ring Folding &amp; 4 Layouts</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-3-swarm-board.png" alt="Swarm Message Board newest-first default and sort toggle" width="100%" />
      <br />
      <sub><b>Swarm Message Board</b> · Newest-First Default &amp; Role Cards</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-4-swarm-members.png" alt="Swarm Members roster and independent Antigravity slash menu section" width="100%" />
      <br />
      <sub><b>Members Roster &amp; / Menu</b> · Dedicated Antigravity Section</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-5-steps-recall.png" alt="update_steps checklist card, post-compaction search_transcript recall, and direct file links" width="100%" />
      <br />
      <sub><b>Steps Card &amp; Transcript Recall</b> · Compact Toggle &amp; Direct Links</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/DawnFz/dsh-antigravity-preset/main/assets/screenshot-6-compaction.png" alt="9-section Antigravity compaction summary and post-compaction transcript recall footer" width="100%" />
      <br />
      <sub><b>9-Section Compaction</b> · Continuation Summary &amp; Recall Footer</sub>
    </td>
  </tr>
</table>

**Google Antigravity Agent Mode Plugin** for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) (`v0.9.3`, requires DSH `^0.4.0-rc.1`).

> **Recommended Companion**: Pair with **[Antigravity Theme (`dsh-antigravity-theme`)](https://github.com/DawnFz/dsh-antigravity-theme)** (zero hard dependency — install or uninstall independently) for an experience closer to native Antigravity.

Integrates Antigravity's native behavioral directives, low-level file/shell/checklist/transcript-recall tools, and preset-wide 9-section continuation compaction into DSH, alongside opt-in **dual-model Orchestrator** (`Planner <-> Executor <-> Reviewer`) and **native no-sidecar Swarm** multi-agent coordination — while fully honoring DSH sandboxing, approvals, job lifecycles, and V4 JSONL session persistence.

---

## Highlights

- **Antigravity Directives, Core Toolset & Transcript Recall**: Economical code reading, parallel batching, disciplined planning, and strict final-answer accuracy backed by `read_file`, `write_file`, `edit_file`, `run_command`, `update_steps`, `search_transcript`, and `read_transcript` (seven core tools).
- **Dual-Model Orchestrator (`/orchestrator`)**: Enforces read-only planning & post-mutation review on the Planner model across both the root session and delegated subagents, while delegating edits to the Executor model (`fast_track: true` skips post-edit auto-review). Uses a static system prefix + append-only `<orchestrator_state>` runtime context (including live `active_model`) for KV-cache stability, 3-level graceful fallback & auto-cleanup for deleted saved models, automatic friction hand-back, verbatim `activePlan` recovery after compaction, and persisted route defaults.
- **Native No-Sidecar Swarm (`/swarm`)**: Coordinates multiple worker subagents directly over DSH's built-in `ctx.subagents` and session projections with a static role-neutral system section to prevent cross-agent prefix-cache thrashing. Supports one-shot `/swarm <task>` kickoff, scoped `worker` / read-only `verifier` / read-only `monitor` roles, exclusive board channel enforcement, cold-restored worker model switching, `@mention` / `@all` / `@coordinator` board wakeups, non-destructive `.agents/worktrees/<worker>` isolation with `land` merging, HTTP 429/quota `paused` state tracking, and configurable approval policies.
- **Dedicated `/` Menu, Tiered Feedback & Visual Settings Panel**: Isolates `Orchestrator` and `Swarm` under an independent `Antigravity` section in the `/` slash menu; dock bars feature a linear power-SVG `Off` button (kept visible yet disabled while running) and tiered feedback (4s auto-dismiss toast with hover pause & click-to-pin, persistent amber notices, persistent query/error blocks); the DSH **Plugins → Antigravity Mode → Settings** panel exposes all 8 persisted defaults with live save and one-click Reset.
- **Zero Overhead When Off**: When neither `/orchestrator on` nor `/swarm on` is active, zero extra orchestration/swarm tools, prompt tokens, or lifecycle overhead are added.
- **Preset-Wide Smart Dual-Constraint Compaction & Workflow Skill**: Custom `compaction-antigravity` engine applies `min(60% window, 375k)` soft auto-compaction across single-model sessions, Orchestrator, and Swarm workers/subagents, appends a 2-line idempotent recall footer for verbatim lookup, and bundles the DSH-adapted `workflow-orchestration` skill.

---

## Architecture

```mermaid
flowchart LR
  subgraph Host["DSH Host Plane (Persistence & HTTP Routes)"]
    Idx["index.js<br/>SessionProjections & StorageDomain"]
    Bus["projections.js<br/>Projection Folds & Command Bus"]
    Routes["POST /api/dsh-antigravity/commands · /command<br/>POST /api/dsh-antigravity/models · /defaults"]
  end

  subgraph Preset["Antigravity Preset Isolated Scope (cordis.patch.yml)"]
    Prompt["prompt-text.js / sections.js"]
    CoreTools["tools.js (7 core tools)<br/>compaction.js (9-section summary)"]
    Orch["orchestrator.js<br/>Read-only Guard · Friction · Auto-review"]
    Swarm["swarm.js + swarm-worktree.js<br/>+ swarm-approval.js"]
  end

  subgraph Client["DSH Web Client (client.js)"]
    Dock["OrchestratorDock / SwarmDock<br/>(Disabled & visible while running)"]
    Slash["inputTriggers ('/')<br/>Antigravity Section"]
    Panel["Right-Sidebar Swarm Panel<br/>Board / Members / Animated Graph"]
    Rows["tool.call.toolview<br/>11 Localized Tool Rows"]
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

### Localized Tool Rows (`11` total)

| Tool | Scope | Behavior |
| --- | --- | --- |
| `read_file` | Core (`tools.js`) | Bounded line ranges via `StartLine` / `LineCount` (2,000 lines or 46,080 source bytes max per page, resumable via `ByteOffset`) and PNG / JPEG / GIF / WebP image routing |
| `write_file` | Core (`tools.js`) | Auto-creates parent directories, protects existing files unless `Overwrite: true` or `Append: true` |
| `edit_file` | Core (`tools.js`) | Literal replacement with total count reporting: `Target` must be unique by default, while `AllowMultiple: true` replaces every occurrence. `Edits: [{ Target, Replacement }]` applies non-overlapping edits to one file against the pre-call snapshot; a failed batch writes nothing. The first line locates the overlap; details list conflicting pairs and any omission count (an empty `Replacement` deletes text) |
| `run_command` | Core (`tools.js`) | Fresh shell per invocation (PowerShell backend on Windows), requiring `Command` (optional `Summary`, `WaitMs` default `10000`, `IsDaemon`, `NotificationTimeoutSeconds`) and detaching to DSH background jobs |
| `update_steps` | Core (`tools.js`) | Submits up to 12 imperative steps as `Steps: [{ Title, Status }]` with 5 states, rendered as a persistent checklist card |
| `search_transcript` | Core (`transcript.js`) | Find `Query` in recorded text from the current session, newest first, including pre-compaction history. Short hits include the text; long ones include `Seq` and a byte position |
| `read_transcript` | Core (`transcript.js`) | Read text by `Seq` with optional neighboring events and a related tool call or result identified by call ID |
| `orchestrator_handoff_to_executor` | Orchestrator | Transfers a verified plan, `replan_triggers`, or `fast_track` from Planner to Executor |
| `orchestrator_request_replan` | Orchestrator | Hands control back from Executor to Planner with diagnostic `reason` |
| `swarm` | Swarm | Spawns workers (`add`, `n`, `tasks`, `role`), lists routes/status, switches models (including waiting/paused cold restores), `land`s branches, and safely `kill`s finished workers |
| `swarm_post` | Swarm | Posts messages to the Swarm board and wakes `@worker` / `@all` / `@coordinator` recipients |

### Tool Parameter Contract

All seven core tools use PascalCase for input parameters, including nested fields under `ArtifactMetadata`, `Edits`, and `Steps`; only canonical names are advertised in the schema. A whitelisted normalization runs before schema validation, while recorded session arguments remain exactly as supplied by the model.

- **Spellings**: accept case variants, camelCase, snake_case, and explicit aliases, including nested fields. `Query` and `query` are equivalent. `is_regex` / `Regex` → `IsRegex`, `MaxResults` → `Limit`, `Sequence` / `EventSeq` → `Seq`.
- **Semantic aliases**: `read_file` accepts `Count` / `Limit` → `LineCount`; `run_command` accepts `CommandLine` → `Command`, `ToolSummary` / `description` → `Summary` (display-only summary), and `WaitMsBeforeAsync` → `WaitMs`. Aliases are case-insensitive too.
- **Conflicts and unknown fields**: different values for the same canonical field are rejected as a conflict, while identical duplicates are accepted once. Unlisted fields are not guessed and remain rejected as unknown; for example `timeoutMs` (a total timeout, distinct from the initial wait `WaitMs`), `workdir`, legacy `EndLine`, `justification`, `LineRange`, and `BypassSandbox` are not accepted.
- **Placeholders and types**: only designated optional fields treat blank strings or `null` as missing. `EventTypes: []` means no filter. Preserve `false`, `0`, and literal payloads. Only approved numeric fields accept safe decimal integer strings; search flags accept `"true"` or `"false"`. Overwrite, append, replace-all, daemon and `fast_track` flags do not accept string booleans.
- **Conditional tools**: Orchestrator accepts spelling variants while keeping its lowercase schema and phase and role checks. `swarm` and `swarm_post` retain strict names because raw `action` affects permission checks and `mentions` determines delivery.
- **Checklist output**: `update_steps` still returns lowercase `{ steps: [{ title, status }] }`. Client tool rows and the read-only command guards in Orchestrator / Swarm recognize both canonical and legacy spellings.

### Recall after compaction

Recall is limited to the invoking agent’s session. It accepts no session ID and needs no separate index. The preset no longer mounts the official experimental tools or exports `./session-query`. Independently enabled official tools and sidebar search are unaffected. Data never saved in an event, external attachments and already discarded text cannot be recovered.

1. Try `search_transcript({"Query":"Target overlaps"})`. Optional filters include `EventTypes`, `CaseSensitive`, `IsRegex`, and inclusive `SeqFrom` / `SeqTo`. The current step is excluded. Results show the first hit per matching text block. `Limit` is 1–50 (default 20); regular expressions are limited to 256 characters. Narrow the range on timeout.
2. A scan covers up to 4,096 events and 8 MiB of text, with up to 16 KiB of hit text. Incomplete scans and truncated results are distinct: use the returned `SeqTo` for older results. Read an oversized event directly by number.
3. For a known number, use `read_transcript({"Seq":42})` (zero-based). `Before` and `After` each accept 0–5. Continue a 12 KiB page with the same `Seq` and the returned UTF-8 `ByteOffset`. A read from the beginning verifies source references and call IDs, looking up to 128 events in the relevant direction when needed. Related and neighboring excerpts are bounded separately.

**Failed edit batches:** even a shared newline overlaps. Only one independent pair with unique targets and a demonstrably unchanged shared edge can produce a read-only merge suggestion. Review it, keep the other edits and resubmit the entire corrected batch. `AllowMultiple` cannot resolve overlaps. Submit dependent changes separately.

### Independent `/` Slash Category

Typing `/` presents a dedicated **`Antigravity`** group above/outside generic host commands:

- **`Orchestrator`** (`/orchestrator`) — blue swap icon, capitalized label, localized English/Chinese descriptions
- **`Swarm`** (`/swarm`) — purple cluster icon, capitalized label, localized English/Chinese descriptions

Space completes a command only after the host confirms it is available in this session. Switching to another preset turns off Orchestrator and Swarm and clears their dock bars and command feedback. Switching back to Antigravity Mode keeps both off until you run `/orchestrator on` or `/swarm on` again. Saved defaults are preserved.

---

## Dual-Model Orchestrator (`/orchestrator`)

Enable via `/orchestrator on [<planner>] <executor>` (on a fresh setup with no saved defaults, bare `/orchestrator on` activates immediately using your current session model and opens the dock bar so you can pick Planner and Executor routes directly from modern `[Provider] [Model Effort]` pill triggers). When active, the system prompt section (`antigravity:orchestrator`) remains 100% static across phases while phase/route updates append at the tail via `ctx.systemPrompt.context` (`<orchestrator_state>`), protecting KV prefix cache across `planning <-> executing <-> reviewing` transitions. Clicking either route pill in `OrchestratorDock` opens a cascading drop-up model & reasoning-effort menu; while a turn is running, clicking is disabled (`not-allowed`) without greying out model names.

### Command Reference & Usage

| Command | Usage Example | Purpose |
| --- | --- | --- |
| `/orchestrator status` | `/orchestrator status` | Show current phase (`off`/`planning`/`executing`/`reviewing`), Planner/Executor routes, auto-review, friction threshold, auto-compact threshold, and session handoffs |
| `/orchestrator models` | `/orchestrator models` | List available `provider/model` routes from `ctx.llm` along with copy-ready enable examples |
| `/orchestrator on [<planner>] <executor>` | `/orchestrator on`<br>`/orchestrator on workbuddy/gemini-4-carbon@high workbuddy/deepseek-v4.1-flash@low`<br>`/orchestrator on workbuddy/deepseek-v4.1-flash@low` | Enable dual-model Orchestrator: zero-arg `/orchestrator on` initializes with saved defaults (or current model on first run) and reveals the interactive dock; explicit routes persist defaults immediately |
| `/orchestrator off` | `/orchestrator off` | Disable Orchestrator for the current session and lift read-only guards while staying on the current model |
| `/orchestrator set planner\|executor <route>` | `/orchestrator set planner deepseek-official/deepseek-reasoner` | Update and persist default Planner or Executor route into `storageDomain` (hot-switches immediately if currently in that role) |
| `/orchestrator config auto-review on\|off` | `/orchestrator config auto-review off` | Toggle automatic read-only `reviewing` pass after Executor modifies files (persisted, default `on`) |
| `/orchestrator config friction <1-10>` | `/orchestrator config friction 3` | Configure consecutive tool-failure threshold that triggers automatic hand-back to Planner (persisted, default `2`) |
| `/orchestrator config compact <tokens\|percent%\|percent%+tokens\|off>` | `/orchestrator config compact 60%+375k`<br>`/orchestrator config compact 300k`<br>`/orchestrator config compact 60%`<br>`/orchestrator config compact off` | Configure preset-wide soft auto-compaction (default dual constraint `min(60%, 375k)`, single token `64k`–`2000k`, single ratio `10%`–`95%`, or `off` for native 90%) across single-model, Orchestrator, and Swarm worker / subagent sessions |
| `/orchestrator phase planning\|executing` | `/orchestrator phase executing` | Manually switch the active phase and select its matching Planner/Executor model route |

---

## Native Swarm Coordination (`/swarm`)

Enable via `/swarm on [title]` for zero-sidecar multi-agent collaboration. The system prompt section (`antigravity:swarm`) is static and role-neutral so concurrent worker state flips (`working`/`waiting`/`killed`), board posts, and `fork` children never invalidate sibling KV caches.

### Command Reference & Usage

| Command | Usage Example | Purpose |
| --- | --- | --- |
| `/swarm status` | `/swarm status` | Inspect active state, display title, `worktree`/`max-workers`/`approval` settings, active worker count, and member roster |
| `/swarm on [title]` | `/swarm on Telemetry Fix`<br>`/swarm on` | Enable native Swarm in the current root session (with optional panel title) and admit `swarm` + `swarm_post` tools |
| `/swarm <task>` | `/swarm Audit error paths and add regression tests` | Enable Swarm, post the task goal to the board, and dispatch an immediate coordinator kickoff |
| `/swarm off` | `/swarm off` | Interrupt and dispose all active workers, clean clean worktrees (preserving any dirty worktrees safely), and disable Swarm |
| `/swarm title <title>` | `/swarm title Auth Refactor` | Update the Swarm display title shown in the dock and sidebar header |
| `/swarm config worktree on\|off` | `/swarm config worktree on` | Toggle default workspace isolation for newly spawned workers (`off` shares root dir `inherit`; `on` creates `.agents/worktrees/<worker>` `worktree`), persisted |
| `/swarm config max-workers <1-16>` | `/swarm config max-workers 6` | Configure concurrent non-`killed` worker cap (`1`–`16`, default `8`, clamped at spawn time by host `maxActiveSubagents`), persisted across sessions |
| `/swarm config approval delegate-root\|auto-read\|strict` | `/swarm config approval auto-read` | Configure how worker approval requests are handled (`delegate-root` forwards to root approval; `auto-read` auto-allows read-only checks; `strict` tightens approval gating), persisted |
| `/swarm board [limit]` | `/swarm board 20`<br>`/swarm board` | View the most recent `N` board posts (`1`–`50`, default `12`) from the bounded projection (retains last `120` posts / `40` approvals) |
| `/swarm land <name> [auto\|ff-only\|no-ff]` | `/swarm land feat` | Verify cleanliness and merge a worker's committed worktree branch into the root repository (aborting cleanly on conflict) |
| `/swarm kill <name\|all> [force]` | `/swarm kill worker-1`<br>`/swarm kill worker-1 force` | Dispose activation and stop a named worker (or all); defaults to `force=false` to protect uncommitted worktree changes |

Right-sidebar **`Swarm`** panel features:
- **Board**: Asymmetric responsive cards (left-aligned purple for Coordinator, right-aligned green for workers, centered dashed banners for system/status) with `#seq` badges and kind pills, collapsed by default with click-to-expand and top `Expand all` / `Collapse all`.
- **Members**: Flat hairline-divided list ordered reverse-chronologically (newest worker on top, `@Coordinator` at the bottom), omitting static briefs and revealing dynamic latest updates on click.
- **Graph**: BFS-layered collision-free SVG layout with wheel zoom (`0.35x`–`2.4x`), click-drag pan, floating `− / % / +` controls, breathing `working` / `waiting` dots, unidirectional purple dotted flow tracks, and unified dual-lane purple/green bidirectional flow tracks.

---

## Installation

1. Install from npm via DSH CLI / Plugin Manager (`dsh plugin add dsh-antigravity-preset`), or clone this repository to a local folder containing `package.json`:
   ```powershell
   git clone https://github.com/DawnFz/dsh-antigravity-preset.git
   ```
2. In DSH Desktop **Plugins**, add or install `dsh-antigravity-preset`.
3. **Restart DSH Desktop** so Host HTTP routes and projections register cleanly.
4. Select **「Antigravity 模式」** as the session preset.

### Updating an existing installation

In **Plugins → Antigravity Mode**, update directly to `0.9.3`. There is no need to disable or uninstall the plugin first.

If DSH says the update is installed but requires a restart, an existing session may still be using the old code. Let active tasks finish, then restart DSH. You don't need to reinstall. A message saying the previous version was restored means the update actually failed.

---

## Testing

The five source-only suites cover Host contracts, tools, Orchestrator, Swarm, and upgrades. Derive compatibility from schemas and test aliases, placeholders, conflicts, zero side effects on invalid input, guards and previews. Document exceptions. The upgrade tests require a full Git checkout, `tar` and `node`. They run the installed DSH updater and session services in a temporary `DSH_HOME`, substituting offline files only for package lookup, installation and removal. They do not contact npm or change the desktop profile.

Host and preset modules live in `runtime-0.9.3/`. Each release uses a distinct directory so active sessions can retain older code without mixing modules. Upgrade fixtures cover `0.8.9`, `0.8.10`, `0.9.0`, `0.9.1` and `0.9.2`. Before the manifest advances, only a temporary copy uses the next version’s runtime directory.

```powershell
# 1. Syntax & manifest check
Get-ChildItem -File *.js, *.mjs, runtime-*/*.js, test-support/*.mjs | ForEach-Object { node --check $_.FullName }
node -e "for (const file of ['package.json', 'locale/zh.json', 'locale/en.json']) JSON.parse(require('fs').readFileSync(file, 'utf8'))"

# 2. Run all tests on Windows using DSH's Electron Node runtime (pipe to Out-String)
$env:ELECTRON_RUN_AS_NODE = "1"
$env:DSH_INSTALL_DIR = "<DSH_INSTALL_ROOT>\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh"
$env:AG_PRESET_TEST_DIR = (Get-Location).Path
& "<DSH_INSTALL_ROOT>\DeepSeek Harness.exe" --test host-contract.test.mjs tools.test.mjs orchestrator.test.mjs swarm.test.mjs upgrade.test.mjs | Out-String
```

---

## License

Released under the [MIT License](./LICENSE).
