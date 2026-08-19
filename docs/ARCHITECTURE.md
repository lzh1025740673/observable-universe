# MCP Studio Architecture

## Data Flow

```text
Monaco selection
  → LatexSelection (file, range, selection hash, file hash, WorkspaceRevision)
  → PendingTask (user request, mode, and the same revision binding)
  → read-only ChatGPT MCP tools read the task and latest context
  → submit_candidate_edit stores CandidateEdit + EditPatch
  → the candidate pane polls and receives the candidate
  → local confirmation dialog
  → snapshot + revision recheck + three-way merge
  → source write + WorkspaceRevision + 1
  → optional controlled LaTeX build
```

## Process Boundaries

- **Renderer:** Monaco editor, PDF preview, task staging, candidate editing, and final confirmation. It has no Node.js privileges.
- **Preload:** Exposes only allowlisted IPC methods.
- **Electron main:** Path validation, SQLite, snapshots, revision control, compilation, arXiv, and the MCP service.
- **MCP server:** A standalone Streamable HTTP service bound to `127.0.0.1`, creating a stateless MCP transport for each request.
- **ChatGPT:** The only model-reasoning location in the optional MCP workflow. The desktop application does not embed chat history or call a model API for that workflow.

## Task State Machine

```text
pending → reading → candidate_received → applied
                  ↘ analysis_received
pending/reading → stale
any unfinished state → cancelled
```

`submit_candidate_edit` cannot set a task to `applied`. That transition occurs only after the local user selects **Confirm replacement** and the source write succeeds.

## Consecutive Edits

The workspace is the single source of truth. `workspace_state` stores a monotonically increasing revision for each paper. `revision_changes` records `initial`, `manual_save`, `confirmed_candidate`, `external_change`, `restore`, `merge`, and `import` events. Every MCP context request rechecks the task revision before returning; indexed results carry the same revision.

After the first candidate is confirmed, the revision increments and the first task becomes stale. A second task must use a new selection from the current working copy and is naturally bound to the latest revision. Tests cover two consecutive confirmed edits and rejection of a stale submission after a manual write.

## Candidate Application

Each candidate contains:

- `workspaceRevision`
- `fileVersionHash`
- `baseSelectionContentHash`
- `clientRequestId`
- `patchId`

Confirmation revalidates both task and candidate revisions, creates a pre-application snapshot, and reconstructs the proposed full text from the selection snapshot. If the source changed unexpectedly, the application enters a three-way merge and never overwrites the current file when a conflict exists.
