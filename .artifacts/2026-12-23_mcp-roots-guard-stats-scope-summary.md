# Release v2.2.1 Summary: MCP `roots/list`, Plugin-Root Guard & `ctx_stats` Scope

- **Repository:** `Domush/antigravity-plugin-context-mode`
- **Branch:** `main`
- **Version:** `2.2.1`
- **Related PR:** Closed PR #6 with comment (`https://github.com/Domush/antigravity-plugin-context-mode/pull/6`)
- **Review Reference:** `.artifacts/2026-12-23_pr6-host-context-review.md`
- **Test Log:** `Logs/v221-roots-stats-test.log`

## Modified Files

- `lib/platform.js`
  - Added `isSamePath(pathA, pathB, platform)` helper resolving symlinks via `fs.realpathSync.native` with Windows case-insensitive comparison.
- `server.js`
  - Added standard MCP `roots/list` negotiation (triggered on `notifications/initialized` when `initialize` omits workspace info and client declares `capabilities.roots`, plus refresh on `notifications/roots/list_changed`).
  - Added bounded `ROOTS_REQUEST_TIMEOUT_MS` (`1500` ms) await before executing `tools/call` when a `roots/list` request is in flight, and handled server-initiated JSON-RPC responses without returning `-32600`.
  - Tracked `hasHostWorkspace` and `isPluginRootWorkspace` (`!hasHostWorkspace && isSamePath(currentCwd, __dirname)`), preserving explicit host-supplied workspace roots even when equal to the plugin repo itself.
  - Added `scope: "auto" | "session" | "all"` to `ctx_stats` tool schema.
- `lib/tools.js`
  - Added fail-fast plugin-root guard in `ctx_search` rejecting pathless default searches and relative paths when no host workspace was provided and `cwd` is the plugin install directory, while still allowing explicit absolute paths, URLs, and `scope: "all"`.
  - Added `scope: "auto" | "session" | "all"` support to `ctx_stats` (falling back to clearly labeled all-time totals in `auto` mode when the session has zero activity and `reset` is false).
  - Added `hasHostWorkspace` and `workspaceWarning` to `ctx_doctor`.
- `lib/format.js`
  - Displayed `Stats Scope` in `formatStats` and `Workspace Warning` in `formatDoctor`.
- `tests/test_mcp.js`
  - Added `waitForRequest()` helper and integration tests for MCP `roots/list`, `notifications/roots/list_changed`, plugin-root guard (`ctx_doctor` warning, pathless/relative failures, absolute path & `scope: "all"` success), and explicit `rootPath` matching the plugin repo.
- `tests/test_tools.js`
  - Added test for `ctx_stats` `scope` (`auto`, `session`, `all`) and `reset: true`.
- `package.json`, `plugin.json`, `CHANGELOG.md`
  - Bumped version to `2.2.1` and added changelog entry.

## Verification

- `node --check` passed on `server.js`, `lib/platform.js`, `lib/tools.js`, `lib/format.js`, `tests/test_mcp.js`, and `tests/test_tools.js`.
- `npm test` (isolated temp `HOME`/`USERPROFILE` and conversation env vars unset): **86 passed, 0 failed** (`Logs/v221-roots-stats-test.log`).
