# Changelog

## 0.2.0 - 2026-08-19

- Added a structured compile diagnostics center with clickable errors, warnings, citations, references, bibliography messages, layout overflow notices, raw logs, duration, and reason-aware cancellation.
- Added 45-second idle and 180-second hard build timeouts while preserving the last successful PDF.
- Added persistent PDF anchored review tasks for text, point, formula, and figure regions.
- Added task severity and workflow states (`open`, `in_progress`, `resolved`, and `dismissed`), revision drift warnings, source jumps, and local SQLite persistence.
- Added compiler parser, annotation persistence, and Electron task-card end-to-end coverage.

## 0.1.0 - 2026-08-19

- Local-first four-pane LaTeX/PDF workspace for Windows.
- High-resolution Poppler/Cairo PDF rendering, fit-to-window scaling, and SyncTeX reverse navigation by click or selection.
- Official Codex CLI with ChatGPT sign-in, optional third-party providers, and optional ChatGPT MCP.
- User-confirmed candidate edits, revision/hash stale-result protection, and 20 workspace versions.
- File/workspace recovery preview, layout locking, hideable panes, and adjustable LaTeX and AI text sizes.
- Windows process-tree cancellation, serialized atomic database persistence, and packaged end-to-end tests.
