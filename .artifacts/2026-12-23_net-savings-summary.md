# Release v2.2.2 Summary: Backwards-Compatible Net Savings Accounting

- **Repository:** `Domush/antigravity-plugin-context-mode`
- **Branch:** `main`
- **Version:** `2.2.2`
- **Test Log:** `Logs/v222-net-savings-test.log`

## Modified Files

- `lib/store.js`
  - Simplified `getStats()` to remove the 3 duplicate `unrecordedSources` correlated subqueries (`-40` lines net).
  - Replaced per-row `SUM(MAX(0, raw - returned))` clamping with total-level `Math.max(0, totalRawBytes - totalReturnedBytes)` and excluded `kind = 'search'` from `totalRawBytes` so search snippet overhead subtracts from savings.
  - Deduplicated repeated `read_file`/`view_file` interceptions per `(session_id, worktree, COALESCE(path, 'seq:' || seq))` using `MAX(...)`.
  - Counted legacy interception rows stored with `returned_bytes = 0` via `MAX(returned_bytes, COALESCE(LENGTH(CAST(body AS BLOB)), 0))`.
  - Preserved all existing `getStats()` return keys and added `indexedBytes` for separate corpus reporting.
- `hooks/pre-tool-use.js`
  - Recorded `returnedBytes: Buffer.byteLength(reason || "", "utf8")` on `interception` events instead of `0` (without adding any extra file I/O).
- `lib/tools.js`
  - Computed `ctx_execute` `returnedBytes` from `responseText` (including the truncation notice).
  - Labeled `Tokens Kept Out` as `(net, est. bytes/4)` and added `Indexed Corpus` line (not counted as savings) to the `ctx_stats` report.
- `lib/format.js`
  - Updated `formatStats` to match the `(net, est. bytes/4)` label and display `Indexed Corpus` when `indexedBytes` is present.
- `tests/test_store.js`
  - Added regression test verifying indexed corpus exclusion, blocked-read deduplication, legacy body fallback, and search-overhead subtraction.
- `tests/test_hooks.js`
  - Updated two hook interception assertions to verify accurate net savings (< 100%, guidance bytes recorded, and repeated blocked reads of the same file deduplicated).
- `package.json`, `plugin.json`, `CHANGELOG.md`
  - Bumped version to `2.2.2` and added changelog entry.

## Verification

- `node --check` passed on `lib/store.js`, `hooks/pre-tool-use.js`, `lib/tools.js`, `lib/format.js`, `tests/test_store.js`, and `tests/test_hooks.js`.
- `npm test` (isolated temp `HOME`/`USERPROFILE` and conversation env vars unset): **87 passed, 0 failed** (`Logs/v222-net-savings-test.log`).
