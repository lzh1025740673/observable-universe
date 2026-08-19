# Security and Privacy Boundaries

## Default Boundaries

- MCP listens only on `127.0.0.1`, never on every network interface.
- Remote ChatGPT access requires a supported secure tunnel and HTTPS trust boundary.
- The MCP workflow uses no API keys, cookies, browser automation, web scraping, private ChatGPT tokens, or embedded model SDKs.
- The renderer uses sandboxing and context isolation with Node integration disabled; external navigation is blocked.
- File access is restricted to the current paper workspace and rejects path traversal.
- LaTeX runs through `latexmk -no-shell-escape` with `openin_any=p`, `openout_any=p`, and a 60-second timeout.

## MCP Protections

- Tool calls must include the task ID and the code generated for the current application session.
- A task can read only the paper, selection, and context associated with its own revision.
- MCP accepts at most 120 requests per minute and a maximum request body of 2 MB.
- Requests are accepted only with no Origin, a ChatGPT/OpenAI HTTPS Origin, or a local Origin; every other Origin receives HTTP 403.
- Tool metadata declares `readOnlyHint`, `destructiveHint=false`, `openWorldHint=false`, and the appropriate idempotency properties.
- Every tool call writes a success, rejection, or error event to `mcp_audit`; session codes are never logged.
- The code rotates on every start. Old codes, tasks, and revision hashes cannot submit candidates.

## Write Boundary

`paperproof.submit_candidate_edit` writes a candidate, not a source file. Its result explicitly contains `sourceModified: false` and `compileStarted: false`. Actual source modification is available only through the local `confirmCandidate` IPC path, which is not exposed as an MCP tool.

## Operational Guidance

- Do not change the `127.0.0.1` listener into a public network listener.
- Do not paste the session code into unrelated conversations or permanent public documents.
- Connect only trusted ChatGPT workspaces and MCP tunnels.
- A remote endpoint should use TLS, short-lived authentication, and the smallest possible access scope. Treat tunnel shutdown as the end of remote access.
