# Implementation Summary: Project-Root Search Fix & Scaled Auto-Index Ceiling

## Modified Files
- [lib/store.js](file:///C:/GitHub/antigravity-plugin-context-mode/lib/store.js)
  - Fixed `ensurePathIndexed()` so resolving the project root (`""` from `resolveFilePath(".", normCwd)`) no longer appends `"/"` to become `"/"` (drive root).
  - Updated `search()` (both Porter FTS5 `chunks` and Trigram FTS5 `chunks_tri` queries) so when `isDir && pathFilter === ""`, queries filter to workspace-relative project files (scoped to `worktree` in `chunks`) and exclude synthetic (`*://`) or absolute external paths.
  - Replaced the fixed `50 MB` `DEFAULT_MAX_AUTO_INDEX_BYTES` with `computeDefaultAutoIndexBytes(cutoffBytes)`, scaling to `5×` the active read cutoff clamped between `250 KB` (`256,000` bytes) and `2 MB` (`2,097,152` bytes). Updated `getMaxAutoIndexBytes()` to use this dynamic default when no session, env, or global override is set.
- [hooks/pre-tool-use.js](file:///C:/GitHub/antigravity-plugin-context-mode/hooks/pre-tool-use.js)
  - Updated `FALLBACK_MAX_AUTO_INDEX_BYTES` from `50 MB` to `250 KB` (`250 * 1024`).
- [sidecars/dashboard/index.html](file:///C:/GitHub/antigravity-plugin-context-mode/sidecars/dashboard/index.html)
  - Updated `#auto-index-select` options (`250 KB`, `512 KB`, `1 MB`, `2 MB`, `5 MB`, `10 MB`, `Off`) and default fallback to `256000` (`250 KB`).
- [README.md](file:///C:/GitHub/antigravity-plugin-context-mode/README.md) & [CHANGELOG.md](file:///C:/GitHub/antigravity-plugin-context-mode/CHANGELOG.md)
  - Documented the `5×` cutoff (`250 KB`–`2 MB`) auto-index ceiling default and project-root search support.
- [tests/test_store.js](file:///C:/GitHub/antigravity-plugin-context-mode/tests/test_store.js)
  - Updated auto-index default assertions to verify `250 KB` at `8 KB` cutoff, `5×` scaling at `64 KB` cutoff, `2 MB` upper clamp at `1 MB` cutoff, and `250 KB` lower clamp at `0` cutoff.
  - Added regression assertions for `store.search()` with `path: "."` and `path: "./"` across nested subdirectories and sessions.

## Verification
- Executed `npm test` (logged to [Logs/npm-test.log](file:///C:/GitHub/antigravity-plugin-context-mode/Logs/npm-test.log)): **69/69 tests passed** (`0` failed, `0` skipped).
