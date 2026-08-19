# Observable Universe v0.2.0

This maintenance release adds two review workflows requested by early users: actionable LaTeX build diagnostics and persistent tasks anchored directly to the PDF.

## Highlights

- A compile diagnostics center classifies errors, warnings, citations, references, bibliography messages, and overfull or underfull boxes.
- Diagnostics with a source location are clickable, while the complete raw `latexmk` log remains available.
- Builds can be cancelled from the top bar. Idle and hard limits stop stuck process trees and preserve the last successful PDF.
- Text selections, point markers, formulas, and figure regions can become local PDF review tasks.
- PDF task cards track severity, workflow status, optional SyncTeX source location, and the workspace revision at creation.
- Existing high-resolution Poppler/Cairo rendering and direct PDF-to-LaTeX navigation remain unchanged.

## Verification

- TypeScript production build passed.
- 32 unit/integration assertions passed; one environment-specific Codex test remains intentionally skipped.
- 5 Electron end-to-end workflows passed, including the new persistent PDF task-card flow.

## Getting Started

Download `Observable-Universe-Windows-Codex-v0.2.0.zip`, verify its SHA-256 checksum from the release page, extract the complete folder, and run `Observable Universe.exe`. TeX Live is required for compilation, Poppler/Cairo rendering, and SyncTeX navigation.

This remains an open-source preview. Review tasks assist human research workflows and are not a formal verification system.
