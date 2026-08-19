# Contributing to Observable Universe

Thank you for helping improve this local tool for LaTeX and mathematical research. Feature proposals, bug reports, tests, documentation, translations, and code are all valuable. Sustained contributors are also welcome to join long-term maintenance.

## Filing an Issue

Search for an existing issue before opening a new one. A bug report should include:

- the Observable Universe and Windows versions;
- the TeX Live version;
- minimal reproduction steps, expected behavior, and actual behavior;
- a redacted compile log or screenshot.

Never submit API keys, Codex authentication files, personal databases, unpublished papers, or paths containing private information. Feature requests should describe a concrete research workflow.

## Local Development

```powershell
pnpm install
pnpm prepare:codex
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

Node.js 20+, pnpm, and TeX Live are required. `prepare:codex` copies the official npm package's platform-specific Codex runtime into the local build directory. These binaries are never committed to Git.

## Security Invariants

Every pull request must preserve these boundaries:

- AI and MCP may submit analysis or candidates, but cannot write the paper directly.
- Only an explicit action by the local user can apply a candidate.
- Tasks and candidates remain bound to workspace revisions and hashes; stale content cannot be applied.
- Provider keys and Codex authentication tokens must not reach the renderer, logs, or repository.
- PDF click/selection navigation must continue to use matching SyncTeX data.
- Recovery must show a preview and create a traceable new revision.

## Pull Request Checklist

- The change has a clear scope and rationale.
- New behavior has unit tests or Electron end-to-end coverage.
- `pnpm typecheck` and `pnpm test` pass.
- PDF changes verify high-density rendering and SyncTeX click/selection navigation.
- Candidate changes verify that the source remains unchanged before confirmation.
- UI changes include screenshots and corresponding documentation updates.
- No build output, user data, credentials, or large binaries are committed.

## Co-maintenance

Sustained help with issue triage, release verification, Windows/TeX Live compatibility, mathematical workflows, or documentation is welcome. State the area you would like to own in a feature issue. Maintainer access is granted gradually based on reliable, respectful, continuing contributions.
