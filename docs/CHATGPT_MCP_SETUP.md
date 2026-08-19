# ChatGPT MCP Setup (Optional Advanced Workflow)

The simplest AI workflow in Observable Universe uses the bundled official `@openai/codex` CLI with ChatGPT account sign-in. ChatGPT MCP is a separate optional workflow for accounts or workspaces that support custom MCP apps.

ChatGPT plans, administrator policies, and MCP write capabilities may change. Refer to the current ChatGPT settings and official OpenAI documentation. If an account can call only read-only tools, it may read a task but cannot call `paperproof.submit_candidate_edit` to return a candidate to the workspace.

## Why `localhost` Is Not Enough

Observable Universe binds its MCP service to `127.0.0.1` as a security boundary. A remote ChatGPT server cannot access your local loopback address. To use ChatGPT MCP, publish the current MCP endpoint through a trusted secure tunnel with authenticated HTTPS access.

## Setup

1. Start Observable Universe and confirm under **Settings → MCP connection** that the local service is running.
2. Record the local endpoint and the six-digit code generated for this application session.
3. Publish the endpoint through a trusted secure tunnel and enable access authentication.
4. Add the HTTPS endpoint in the currently supported ChatGPT app/MCP settings and scan for tools.
5. Confirm that `paperproof.get_pending_task`, `paperproof.get_current_workspace_state`, and the submission tool are visible.
6. Select LaTeX in Observable Universe, create a task, and copy the fixed trigger prompt.
7. Send the trigger prompt in a ChatGPT conversation with the app enabled.
8. When the candidate appears, return to the local workspace, inspect it, and select **Confirm replacement** yourself.

## Security Checks

- Every call validates the task ID, session code, and revision.
- The session code rotates whenever the application restarts.
- A task is bound to workspace revision, file hash, and selection hash.
- MCP candidate submission does not write source files or start compilation.
- Workspace changes return `STALE_WORKSPACE_REVISION`, preventing old results from overwriting a newer paper.

## Troubleshooting

If tools are missing, verify that the local service and tunnel are both online, then rescan from ChatGPT. Organization accounts may also require an administrator to allow custom apps.

It is expected that the PDF remains unchanged when a candidate first appears. Review the candidate and select **Confirm replacement**; if automatic compilation is disabled, compile manually afterward.

API providers can be configured separately under **Settings → AI Provider**, but provider configuration is unrelated to MCP and Codex sign-in. Enter only the key in the key field, not a URL or the word `POST`. No OpenAI API key is required when using Codex account sign-in.
