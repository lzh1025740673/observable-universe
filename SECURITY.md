# Security Policy

## Reporting a Vulnerability

Do not disclose exploitable vulnerabilities, API keys, Codex authentication material, or user papers in a public issue. Use a private GitHub Security Advisory. If the repository has not enabled that channel, provide the maintainer with only the minimum information needed to reproduce the issue.

## Data Boundaries

- User papers, databases, revision snapshots, and compile caches remain local by default.
- Codex authentication is managed by the official CLI; the renderer never reads its token.
- Provider keys are encrypted by the Electron main process; the renderer sees only whether a provider is configured.
- MCP binds to `127.0.0.1` by default. Network exposure requires trusted authentication and transport encryption.

See [docs/SECURITY.md](docs/SECURITY.md) for the complete threat and trust boundaries.
