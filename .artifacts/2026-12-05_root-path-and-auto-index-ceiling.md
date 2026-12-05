# Plan: Fix Project Root (`path: "."`) Search & Reduce Default Auto-Index Ceiling

## Goal
1. Fix `ctx_search` / `ContextModeStore.ensurePathIndexed` + `search` when targeting the project root (`"."`, `"./"`, or the workspace directory itself) so it scopes to the project root instead of `"/"` (drive root).
2. Reduce the default auto-index file size ceiling from `50 MB` to `5x` the active read cutoff, clamped between `250 KB` (`256,000` bytes) and `2 MB` (`2,097,152` bytes).

## Implementation Steps
1. **Fix Project Root Path Handling (`lib/store.js`):**
   - In `ensurePathIndexed()`, only append `"/"` to `canonicalDir` when `canonicalDir` is non-empty (`if (canonicalDir && !canonicalDir.endsWith("/")) canonicalDir += "/";`), so `path: "."` resolves to `""` (project root) rather than `"/"`.
   - In `search()`, when `isDir && pathFilter === ""` (project root):
     - In the Porter FTS5 `chunks` query, filter by `worktree = ?` (when `worktree` is provided) and exclude synthetic/external paths (`path NOT LIKE '%://%' AND path NOT LIKE '/%' AND path NOT LIKE '_:/%'`).
     - In the Trigram FTS5 `chunks_tri` query, filter out synthetic/external paths (`path NOT LIKE '%://%' AND path NOT LIKE '/%' AND path NOT LIKE '_:/%'`) so workspace-relative files in the project root match across sessions.
2. **Dynamic Default Auto-Index Ceiling (`lib/store.js`, `hooks/pre-tool-use.js`):**
   - Add `MIN_DEFAULT_AUTO_INDEX_BYTES = 250 * 1024` (250 KB), `MAX_DEFAULT_AUTO_INDEX_BYTES = 2 * 1024 * 1024` (2 MB), `DEFAULT_MAX_AUTO_INDEX_BYTES = MIN_DEFAULT_AUTO_INDEX_BYTES`, and `computeDefaultAutoIndexBytes(cutoffBytes)`.
   - Update `ContextModeStore.getMaxAutoIndexBytes(sessionId)` fallback to `computeDefaultAutoIndexBytes(this.getCutoff(sessionId))`.
   - Update `FALLBACK_MAX_AUTO_INDEX_BYTES` in `hooks/pre-tool-use.js` to `250 * 1024`.
3. **Dashboard, Docs & Tests (`sidecars/dashboard/index.html`, `README.md`, `CHANGELOG.md`, `tests/test_store.js`):**
   - Update `#auto-index-select` options and fallback in `sidecars/dashboard/index.html` to include `250 KB` (`256000`), `512 KB` (`524288`), `1 MB`, `2 MB` (`2097152`), `5 MB`, `10 MB`, `Off`.
   - Update `README.md` and `CHANGELOG.md` to reflect the new `5x` cutoff (250 KB–2 MB) auto-index ceiling and project-root search support.
   - Update `tests/test_store.js` to test the clamped `5x` cutoff auto-index default and add regression tests for `path: "."` / `"./"` directory search.

## Edge Cases
- `cutoff === 0` (read cutoff disabled): `computeDefaultAutoIndexBytes(0)` clamps to `250 KB` so auto-indexing remains bounded unless explicitly disabled with `max_auto_index = 0`.
- Explicit overrides (session, `CONTEXT_MODE_MAX_AUTO_INDEX_BYTES`, or global SQLite setting, including `0` for disabled) continue to take precedence over the dynamic default.
- Absolute external directory paths (e.g. `C:\other` or `/etc`) still produce non-empty `canonicalDir` from `resolveFilePath()` and use `path LIKE ?`.

## Verification Strategy
- Run `npm test` and save output to `Logs/npm-test.log`.
- Verify all 69+ unit and integration tests pass with 0 failures.
