# Observable Universe Phase 2 Architecture

## Existing → Target

```text
Existing local workspace
  Monaco editor
  PDF / latexmk
  PaperStore + SQLite
  WorkspaceRevision + hashes
  selection snapshots
  PendingTask → Candidate → local confirmation
  PatchApplier + three-way merge
  MCP server and audit
             │
             ▼
Phase 2 research core
  GlobalPaperState (persistent, revision-bound)
  ResearchContext (global + structural + local)
  Human-controlled MathSkill registry
  PromptBuilder (compact and previewable)
  ResearchConversation (historical revision retained)
  AIProvider abstraction + one-turn guard
             │
             ▼
Future adapters and UI
  Codex / Manual ChatGPT / optional API providers
  Discussion / Analysis / Impact / Candidate / Diff / History
  incremental global-state synchronization
  complete recoverable workspace revisions
```

## Directly reused modules

- `PaperStore`: remains the authoritative local persistence boundary.
- `workspace_state` and `revision_changes`: remain the authoritative revision timeline.
- `SourceSelection`: supplies immutable source coordinates, selection hash, file hash and revision.
- `ContextEngine`: remains available to MCP; Phase 2 adds a typed research-context builder beside it.
- `McpWorkflowService`: existing pending-task and candidate flow remains unchanged.
- `PatchApplier`: remains the only path that applies a reviewed Candidate.
- Electron IPC and preload whitelist: extended with research preview/persistence calls; no Node access was added to the renderer.
- Existing layout, compiler, PDF preview, arXiv and MCP server are unchanged.

## Phase B implementation

### GlobalPaperState

`GlobalPaperStateService.synchronize()` performs an explicit initial scan of local `.tex` files and persists a compact mathematical structure:

- paper goal and abstract;
- assumptions and declared symbols;
- sections, definitions, theorem-like results and proofs;
- label/reference dependency edges;
- proof-architecture summaries and unresolved references.

The state is bound to `workspaceRevision`. Every real workspace write marks it `stale`. Research context and prompt construction refuse to run until the state is synchronized again.

Phase C is now implemented. The first synchronization scans all `.tex` sources. Later synchronization reads only files recorded in `revision_changes`; changes are classified as `LOCAL`, `STRUCTURAL`, or `GLOBAL`, and global changes deliberately fall back to a full scan. The last synchronization mode and files read are persisted in `GlobalPaperState.lastSync`.

Workspace history uses complete manifests backed by content-addressed blobs. It retains the newest 20 revisions, prunes unreferenced blobs, saves the current workspace before a restore, stages the target version, and swaps the workspace with rollback protection.

### ResearchContext

Each context contains only:

```text
compressed global state
+ current section/result
+ upstream/downstream dependencies
+ selection and bounded nearby text
+ a small recent conversation window
```

The full paper is not inserted into ordinary prompts.

### MathSkill and PromptBuilder

The first registry contains ten analysis-only, human-controlled skills. A skill returns one result and stops. It may suggest another skill, but cannot execute it. `PromptBuilder` emits a visible prompt with the required ROLE, revision, global, structural, dependency, local, discussion, task and output sections.

### ResearchConversation

Research conversations and messages use new SQLite tables rather than the legacy chat tables. Every message records its exact provider ID, skill ID and source workspace revision. Historical messages are retained after the paper changes.

### AIProvider

Phase B defines the provider contract and a `OneTurnGuard`. It does not connect to any model. Reusing a request ID cannot produce a second provider turn.

## Safety boundaries

- Research analysis does not write source, increment revisions or compile.
- No API key, account token or provider SDK was added in Phase B.
- No provider completion callback can start another turn through the core abstraction.
- Candidate editing still uses the existing revision/hash/snapshot/merge/confirm pipeline.
- `Workspace source → GlobalPaperState → AI` remains the authority order.

## Implemented after the core phase

- signed-in Codex one-turn integration and bundled official CLI;
- Manual ChatGPT prompt preview/copy/open/import workflow;
- encrypted optional API-provider credentials and thin protocol adapters;
- compact AI panel, math-skill selection, prompt preview and candidate review;
- content-addressed full workspace revisions, deterministic restore preview, current-file restore and full-workspace restore;
- incremental global-state synchronization and rollback re-synchronization.

## Deliberately deferred

- cross-revision selection-only restore, because line/range mapping must not guess and overwrite shifted mathematics;
- PDF visual diff; current restore colors describe deterministic source-file changes only;
- autonomous skill chaining remains prohibited by design.
