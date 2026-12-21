# Plan: Antigravity CLI host context for Context Mode

## Goal

Keep Context Mode's search scope and conversation statistics attached to the Antigravity CLI conversation that is actually active. The CLI starts the plugin's MCP server from the plugin directory and sends no workspace or session ID in `initialize`, so the hook context and MCP context currently disagree.

## Observed Gaps

- `server.js` starts with `process.cwd()` as the worktree. In Antigravity CLI this is the installed plugin directory, not the workspace in the hook payload. A pathless `ctx_search` therefore misses indexed worktree content, and a relative `path` resolves against the wrong directory.
- The MCP server falls back to `mcp:<pid>-<uuid>` when the host supplies no session ID. Every `agy --print` invocation starts a new MCP process, so an otherwise continuing conversation loses its session-scoped statistics. `ctx_stats` then reports zeros even though rows exist in `context.db`.
- The hooks do receive the real `cwd`, `workspacePaths`, `conversationId`, and `rootConversationId`. The missing piece is a durable bridge from that hook-observed context to the MCP process.

## Implementation

1. Add `lib/host-context.js`:
   - Persist a small per-host-PID context record under the same state directory as `context.db`.
   - Resolve the hook shell and its host parent when a hook saves context (the hook may run below a shell).
   - Read and validate a record for the MCP server's parent PID.
   - Keep all parsing and filesystem failures non-fatal for hooks and MCP calls.
2. Write the record from the `SessionStart` hook when the payload supplies both a real conversation ID and a workspace path. Prefer `payload.cwd`; fall back to the first usable `workspacePaths` entry, never to the hook process's plugin directory. Refresh it from `PreInvocation` on the first model call of a turn because `agy --conversation` can resume in a new process without another `SessionStart`.
3. In `server.js`, make the active cwd and session ID fall back to the hook context when the host did not provide them through env or `initialize`. Explicit env/initialize/tool values keep precedence. Report the bridged session as a host session in `ctx_doctor`.
4. Make `ctx_stats` report the session scope when it has data; otherwise show the all-time scope with an explicit label. Add an optional `scope: "auto" | "session" | "all"` argument so callers can request either view explicitly.
5. Document the behavior in README and CHANGELOG.

## Edge Cases

- Hook payloads without `cwd` or `workspacePaths` must not record the plugin directory as a workspace.
- Synthetic unscoped session IDs must not be recorded as a host conversation.
- A missing, truncated, or invalid host-context record must leave the existing env/initialize fallbacks unchanged.
- Relative and pathless searches must work after a fresh MCP server process reads the context written by the previous CLI invocation.
- Explicit `sessionId` / `rootPath` / `rootUri` / `workspaceFolders` and tool-argument session IDs must still win over the bridge.
- PID ancestry lookup must be best-effort on Windows, macOS, and Linux; failure only means the bridge is unavailable.
- Test runs use `CONTEXT_MODE_DB_PATH`; host-context records stay under that temporary state directory and do not touch the real home directory.

## Verification

- Unit tests for host-context persistence, validation, and parent-PID selection.
- Hook tests: SessionStart and PreInvocation write the conversation ID and workspace for the parent process.
- MCP integration tests with an agy-shaped `initialize` (no root/session fields): hook context gives relative-path and pathless `ctx_search` the right worktree; a second server process reads the same session statistics; `ctx_stats` falls back to labelled all-time totals for an empty session; explicit host fields still win.
- Full `npm test`, plus a live `agy --print` run against the installed modified plugin to repeat the original two probes.
