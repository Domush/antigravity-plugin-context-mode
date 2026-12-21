# Summary: Antigravity CLI host context

## Behavior

Antigravity CLI hooks report the active workspace and conversation in their payload, while its MCP server starts in the plugin folder with no workspace or session in `initialize`.

- `SessionStart` and the first `PreInvocation` of a turn now persist that hook-observed context under the Context Mode state directory. Records are keyed to the hook's parent host process, atomic, short-lived, and pruned when their PID is no longer alive.
- The MCP server reads the record for its parent process. A host-provided environment, `initialize` workspace/session, or tool-argument session still takes precedence.
- With the active workspace available, relative and pathless `ctx_search` calls use the conversation's worktree. Conversation statistics also survive a fresh MCP process such as `agy --print --conversation`.
- `ctx_stats` defaults to this conversation. When it has no activity yet, it returns clearly labelled all-time totals. The optional `scope` argument accepts `auto`, `session`, or `all`; `reset` keeps the session view.

## Files

Created:

- `lib/host-context.js`
- `tests/test_host_context.js`
- `.artifacts/2026-12-21_agy-cli-host-context.md`
- `.artifacts/2026-12-21_agy-cli-host-context-review.md`
- `.artifacts/2026-12-21_agy-cli-host-context-summary.md`

Modified:

- `server.js`
- `lib/tools.js`
- `lib/format.js`
- `hooks/session-start.js`
- `hooks/pre-invocation.js`
- `tests/test_hooks.js`
- `tests/test_mcp.js`
- `tests/test_tools.js`
- `README.md`
- `CHANGELOG.md`
- `skills/context-mode/SKILL.md`
- `plugin.json`
- `package.json`

## Verification

- `npm test`: 89 passed, 0 failed.
- `node --check` passed for changed runtime files.
- Live `agy 1.6.0`: relative and pathless `ctx_search` both hit the only ERROR line (1337) in a 235.5 KB test log.
- Live `agy --print --conversation`: a new MCP process reported session scope, 2 operations, and the same conversation ID.
- Independent agy review: all blocking findings fixed; re-review reported no blocking issues.
