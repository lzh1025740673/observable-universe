# Observable Universe v0.1.0

The first open-source preview release of Observable Universe, built for LaTeX-based mathematical research workflows on Windows.

## Highlights

- High-resolution PDF rendering with Poppler/Cairo and SyncTeX reverse navigation by clicking or selecting PDF content.
- Official Codex CLI integration with ChatGPT sign-in.
- AI output is staged as a candidate and never changes source files until the user explicitly confirms it.
- Incremental paper context, version/hash stale-result protection, and restoration of the 20 most recent workspace versions.
- Hideable and full-screen panes, layout locking, and independent LaTeX and AI text-size controls.

## Getting Started

Download `Observable-Universe-Windows-Codex.zip`, verify its SHA-256 checksum, extract the entire directory, and run `Observable Universe.exe`. See `docs/USER_GUIDE.md` in the repository for the complete illustrated guide.

TeX Live is required. Ensure that `latexmk`, `pdftocairo`, and `synctex` are available on `PATH`.

## Preview Notice

This is an open-source preview. AI-assisted proof review is not a substitute for formal verification. Bug reports, feature proposals, pull requests, and long-term co-maintainers are warmly welcome.
