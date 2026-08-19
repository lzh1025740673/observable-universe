# Observable Universe Illustrated User Guide

This guide is for first-time Windows users. Papers, candidate edits, revision history, and provider configuration remain on the local computer. AI cannot modify LaTeX source before explicit confirmation.

## 1. Prerequisites and Installation

1. Install TeX Live and confirm that Windows Terminal can run:

   ```powershell
   latexmk -version
   pdftocairo -v
   synctex help
   ```

2. Download the ZIP from GitHub Releases and verify the SHA-256 shown on the release page.
3. Extract the entire directory. Do not copy only the EXE; Codex and Electron resources are stored beside it.
4. Double-click `Observable Universe.exe`. If Windows displays a security warning on first run, verify that the file came from this project's GitHub Release before deciding whether to run it.

## 2. Workspace Overview

![Complete workspace](images/workspace-overview.png)

From left to right:

1. **Paper library:** Papers, file tree, and section outline.
2. **LaTeX editor:** Monaco editing, search, save, and text zoom.
3. **PDF preview:** High-resolution Poppler/Cairo pages, PDF text layer, and SyncTeX reverse navigation.
4. **AI assistant:** Original selection, candidate, task request, and user confirmation.

The lock icon in the top bar means panel dividers are locked. Unlock the layout before changing pane widths or the AI split ratio, then lock it again. Double-click the AI divider to restore its default ratio. The window menu can hide any pane or switch directly to a code-and-PDF-only layout.

## 3. Importing and Deleting Papers

Select **Import paper** in the top bar. You can import a `.tex` file, project directory, LaTeX project `.zip`, or PDF-only document. Observable Universe detects the main `.tex` file when a directory or archive is imported.

Use **Delete** or the paper-library context menu to remove an imported paper. Confirmation permanently removes the local working copy, revisions, tasks, and candidates, so preserve the original project elsewhere first.

## 4. Compilation and High-Resolution PDF

Select **Compile PDF** in the top bar or press `Ctrl+Enter` in the editor. After the build:

- select **Fit to window** to match the current PDF-pane width;
- use `− / +` to change the PDF reading scale;
- use the editor's `A− / A+` controls to change LaTeX text size independently;
- the PDF reloads only after recompilation or an explicit refresh.

Pages are rendered at 2.5–3 times the physical pixel density. Long documents keep only visible and neighboring pages active; revisiting an older page restores it from the local cache.

The diagnostics drawer opens automatically when a build fails or reports warnings. The **Problems** tab separates errors, warnings, and information; select a diagnostic with a file and line to jump to its source. The **Raw log** tab remains available for uncommon toolchain messages. While a build runs, the top button changes to **Cancel compile**. A build is stopped after 45 seconds without output or after 180 seconds total, and the previous successful PDF remains available.

## 5. Navigating from PDF to LaTeX

1. Compile the project with Observable Universe so that a `.synctex.gz` file is generated.
2. Click a line of text in the PDF to move the editor near the corresponding source.
3. For greater precision, drag-select PDF text and release the mouse. The status message shows the target `.tex` file and line.

If navigation fails, confirm that the paper is not a PDF-only import, recompile instead of using a stale external PDF, and verify that TeX Live's `synctex` command is available.

## 6. Creating PDF Anchored Tasks

1. Select **Text annotation** in the PDF toolbar and select PDF text. For a formula, figure, or arbitrary area, select **Region annotation** and drag a rectangle.
2. Enter a title and optional explanation, choose the severity, and select **Create task**.
3. Open **Tasks** in the PDF toolbar to review all cards. Change a card between **Open**, **In progress**, **Resolved**, and **Dismissed**.
4. Select a card to center its PDF anchor. If SyncTeX resolved a source location, the LaTeX editor also jumps to that line.

Task cards are stored locally. Each card records the workspace revision at creation; a warning appears if later source edits may have made its saved source location stale.

## 7. Signing In to Codex

1. Open Settings from the top-right corner.
2. Find **Codex · Sign in with ChatGPT**.
3. Select **Sign in to Codex with ChatGPT**.
4. Complete the official sign-in flow in the system browser, then return to the application and refresh the status.

The official Codex CLI manages the authentication token; the Observable Universe renderer never reads it. Third-party provider API keys are a separate optional configuration. Enter only the provider-generated key in the key field, never `POST https://...`.

## 8. Asking Codex to Analyze or Edit

1. Select the target paragraph in the LaTeX editor. The selection appears in the AI assistant, but no model is called yet.
2. Choose a task type such as proof review, LaTeX rewriting, or filling a proof gap.
3. Choose the Codex model and reasoning level. Medium reasoning is suitable for ordinary rewriting; increase it for difficult proof review.
4. Enter a concrete request, for example: “Preserve labels and notation; add only the missing justification for this inequality.”
5. Select **Send to Codex**.
6. Analysis results are read-only. Edit results appear as candidates. Review the candidate and choose **Reject** or **Confirm replacement**.

![Reviewing a candidate edit](images/candidate-review.png)

The source remains unchanged when a candidate appears. You may edit the candidate before confirmation. If the source changes while the task is running, the old candidate becomes stale and a new task must be created from the new revision.

## 9. Third-party Models and ChatGPT MCP

Expand **Advanced options and manual collaboration** to configure a third-party provider, generate a complete incremental prompt without sending it automatically, paste a result from an external model, or create a `paperproof.*` MCP task.

Signed-in Codex is the recommended path. ChatGPT MCP is an optional advanced workflow. Remote ChatGPT cannot access `127.0.0.1` directly; read [ChatGPT MCP setup](CHATGPT_MCP_SETUP.md) before configuring it.

## 10. Revision History and Recovery

Every effective source change saves a revision; the latest 20 are retained. Expand **Revision history**, choose an older revision, and select **Preview**:

![Revision recovery diff](images/version-restore-preview.png)

- Green indicates content added by recovery.
- Red indicates content removed by recovery.
- Yellow indicates content replaced by the historical version.
- Recover either the current `.tex` file or the complete workspace.

Recovery never moves the revision number backward. The application preserves the current state first and then creates a higher revision, keeping the operation traceable.

## 11. Troubleshooting

### Compilation Never Finishes

Inspect the compile log. Common causes include a missing package, a compiler waiting for interactive input, incorrect main-file detection, or TeX Live not being on `PATH`. Cancel the build if needed; the Windows application terminates the complete LaTeX child-process tree.

### PDF Looks Blurry

Confirm that the status bar shows the high-resolution Poppler/Cairo renderer, select **Fit to window**, and verify that `pdftocairo` is available. The compatibility canvas is a fallback for missing tools and may be less sharp.

### Codex Button Is Disabled

Open Settings and verify that Codex is signed in and the local service is running. Sign out and in again, or restart the application and refresh the status.

### API Connection Error

Verify that provider, model name, base URL, and key belong to the same service. Revoke and replace any key that has ever appeared in a chat, screenshot, or public issue.

### Reporting a Problem

Include the application version, Windows version, reproduction steps, expected behavior, actual behavior, and redacted logs in a GitHub Issue. Never upload an unpublished paper, API key, Codex authentication file, or personal database.
