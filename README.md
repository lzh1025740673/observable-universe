# Observable Universe

A local-first Windows workspace for LaTeX and PDF research: high-resolution PDF rendering, bidirectional SyncTeX navigation, version recovery, and an AI-assisted workflow in which source files can only be changed after explicit user confirmation.

> `v0.2.0` is an open-source preview focused on Windows 10/11. Bug reports, feature proposals, code, documentation, and long-term co-maintainers are welcome.

![Observable Universe workspace](docs/images/workspace-overview.png)

## Highlights

- **High-resolution PDF:** Poppler/Cairo from TeX Live renders pages at 2.5–3 times the physical pixel density. Fit-to-window balances sharpness and reading size.
- **PDF-to-LaTeX navigation:** Click or select PDF text to jump to the corresponding `.tex` file and source line through SyncTeX.
- **PDF anchored tasks:** Select PDF text or draw a region around a formula or figure to create a persistent review card with severity, status, source location, and workspace revision.
- **Compile diagnostics center:** LaTeX errors, warnings, missing citations/references, and layout issues are classified and clickable. Idle and hard timeouts stop stuck builds without discarding the last successful PDF.
- **Safe AI edits:** Codex, ChatGPT MCP, and third-party providers can only return analysis or staged candidates. Source changes require an explicit **Confirm replacement** action.
- **Incremental context:** The first task establishes the global paper state; later tasks synchronize only changed files and structure instead of repeatedly reading the full paper.
- **20 workspace versions:** Content-hash deduplication, deterministic diff preview, and single-file or full-workspace recovery. Recovery itself creates a newer revision.
- **Stable layout:** The library, editor, PDF, and AI panes can each be hidden or maximized. The layout is locked by default, and LaTeX and AI text sizes are independently adjustable.
- **Local and optional cloud models:** The official `@openai/codex` CLI uses ChatGPT sign-in. OpenAI, DeepSeek, Kimi, GLM, Claude, Gemini, and compatible endpoints can also be configured separately.

## Download and First Run

1. Download `Observable-Universe-Windows-Codex-v0.2.0.zip` from the GitHub **Releases** page.
2. Verify the SHA-256 checksum shown on the release page, then extract the **entire directory**.
3. Install [TeX Live](https://tug.org/texlive/) and confirm that `latexmk`, `pdftocairo`, and `synctex` are available on `PATH`.
4. Double-click `Observable Universe.exe` in Windows File Explorer. Do not open the EXE in a text editor such as VS Code.
5. Select **Import paper** and choose a `.tex` file, a project directory, a `.zip` archive, or a PDF.

See the [illustrated user guide](docs/USER_GUIDE.md) for complete setup, AI sign-in, PDF navigation, and troubleshooting instructions.

## Shortest AI Workflow

1. Select LaTeX in the center editor.
2. Choose the task type, model, and reasoning level on the right, then enter the request.
3. Select **Send to Codex**. On first use, complete ChatGPT sign-in from Settings.
4. The result appears under Analysis or Candidate and does not modify the paper.
5. Review the candidate diff, edit it if necessary, and select **Confirm replacement**.
6. The source revision increases, and the PDF is recompiled if automatic compilation is enabled.

![A candidate is written only after confirmation](docs/images/candidate-review.png)

## PDF Sharpness and Navigation Guarantees

The persistent preview uses one high-resolution mode; users never need to switch between separate viewers. Poppler/Cairo generates high-density page images while PDF.js supplies only the transparent text-coordinate layer. The viewer renders visible and neighboring pages to bound memory usage on long papers.

Reverse navigation requires a matching `.synctex.gz` file. Observable Universe enables SyncTeX in controlled builds. Precise navigation is unavailable for PDF-only imports, projects without LaTeX source, or external PDFs without matching SyncTeX data.

The interaction model is inspired by TeXstudio, but this implementation does not copy, link, or adapt TeXstudio's GPL source code.

Use **Text annotation** to select prose, or **Region annotation** to draw around a formula or figure. Each anchor creates a local task card. When SyncTeX can resolve the anchor, the card also links to the corresponding source line. Cards keep the revision at which they were created and warn when the current workspace has moved on.

## Version Safety

- Every effective source change creates a monotonically increasing `WorkspaceRevision`.
- Tasks, selections, and candidates are bound to revision, file hash, and selection hash.
- A candidate becomes stale after the workspace changes and cannot overwrite a newer revision.
- Recovery requires a deterministic diff preview. Recovering a file or the complete workspace first preserves the current state.
- Database writes are serialized through temporary files and atomic replacement. Cancelling compilation terminates the full LaTeX child-process tree.

![Deterministic diff before version recovery](docs/images/version-restore-preview.png)

## Development from Source

Requirements: Node.js 20+, pnpm, Windows 10/11, and TeX Live. Codex binaries are not committed; they are prepared from the official npm package.

```powershell
pnpm install
pnpm prepare:codex
pnpm typecheck
pnpm test
pnpm dev
```

Run Electron end-to-end tests:

```powershell
pnpm build
pnpm test:e2e
```

Create the Windows distribution:

```powershell
pnpm dist
```

`pnpm dist` runs `prepare:codex` before building the application. The source repository excludes Codex executables, user papers, API keys, databases, build output, and release archives.

## Codex's Contribution

Observable Universe was developed from requirements, test feedback, and release decisions supplied by the project owner. OpenAI Codex assisted with architecture, the Electron/React/TypeScript implementation, SyncTeX and Poppler/Cairo integration, Codex App Server integration, revision safety, automated testing, packaging, and documentation.

Product goals, interaction tradeoffs, acceptance criteria, and the final release remain human decisions. AI-generated code was tested locally and reviewed by the project owner. Observable Universe is a community project, not an official OpenAI product, and is not endorsed or warranted by OpenAI.

## Contributing and Co-maintenance

The goal is to turn this preview into a dependable long-term research tool. You can:

- report reproducible bugs through GitHub Issues;
- propose improvements for LaTeX, mathematical research, PDF accessibility, or AI collaboration;
- submit pull requests for code, tests, documentation, or localization;
- help with roadmap planning, issue triage, releases, and long-term maintenance.

Read the [contribution guide](CONTRIBUTING.md) and [security policy](SECURITY.md) before getting started. See [Architecture](docs/ARCHITECTURE.md) for system design and [ChatGPT MCP setup](docs/CHATGPT_MCP_SETUP.md) for the optional MCP workflow.

## Current Limitations

- Windows is the currently validated platform; macOS and Linux packaging have not reached the same acceptance level.
- Compilation, high-resolution preview, and SyncTeX require a local TeX Live toolchain.
- AI-assisted proof review is not formal verification and cannot replace expert review.
- Recovering only an arbitrary historical selection is not implemented; current-source-file and full-workspace recovery are supported.

## License

[MIT](LICENSE)
