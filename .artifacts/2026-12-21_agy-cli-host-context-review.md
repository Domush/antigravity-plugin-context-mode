# Review: Antigravity CLI host context

## Reviewer

- `agy` 1.6.0, fresh review of the uncommitted working tree, followed by a re-review of the fixes.

## First Review

The first review returned two high, five medium, and two low findings:

1. Windows ancestry discovery blocked a hook for roughly 2.6 seconds and had no cycle guard.
2. Writing the context to up to sixteen ancestor PIDs could overwrite shared ancestors, leak across conversations through PID reuse, and grow the record directory without bound.
3. Non-atomic writes could be read as truncated JSON, and one tool call re-read the record several times.
4. A Linux `/proc` read failure discarded ancestors already discovered.
5. Workspace validation accepted relative paths and did not robustly exclude the plugin root.
6. `ctx_stats` `reset` and source-only activity did not fit the automatic all-time fallback.
7. `test_hooks.js` cleared only one conversation environment variable, so tests run inside a host session were not isolated.
8. The README, CHANGELOG, plan, and package display name did not describe the `PreInvocation` refresh consistently.
9. The new host-context directory and records used default file modes.

## Resolution

- The Windows lookup now queries only the hook shell, follows one parent, has cycle protection, and runs only from `SessionStart` and the first `PreInvocation` of a turn.
- The bridge is limited to the hook shell and its host parent, has a seven-day TTL, prunes dead PIDs and expired records, and skips PID 1 as a stored parent.
- Record writes are atomic (temporary file plus rename) with private file and directory modes.
- Linux ancestry stops at the first unreadable `/proc` entry and keeps the PIDs already found.
- Workspace paths must be absolute, cannot be the plugin directory (realpath and Windows case folded), and `workspacePaths` provides a safe fallback.
- `ctx_stats` does not auto-fallback for a reset or when a source exists without events. `scope: "session"` and `"all"` remain explicit.
- Hook tests clear all four conversation environment variables; tests cover TTL, invalid paths, plugin-root rejection, source-only stats, reset, and explicit initialize precedence.
- Documentation and package metadata mention both hooks and App plus CLI.

## Re-review

The re-review returned **no blocking issues and approved submission**. It listed two low-priority observations. PID 1 exclusion was applied; the Windows lookup was reduced to a single-process query. The repeated in-call host-context reads remain an accepted low-risk simplification because the record is read-only, small, and written atomically.

## Evidence

- `npm test`: 89 passed, 0 failed.
- Live agy run: relative `ctx_search` and pathless `ctx_search` both returned the expected log hit at line 1337.
- Live resume in a fresh `agy --print` process: `ctx_stats` reported `session` scope, 2 operations, and the conversation ID.
- Host-context records after a run: 2 files for the active conversation (hook shell and host parent), not the earlier ancestor tree.
