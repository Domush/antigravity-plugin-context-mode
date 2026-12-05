# PR #2 Hardening Summary

- **Branch:** `perf/pre-tool-use-fast-path-and-source-allowlist`
- **Tests:** `npm test` — **69/69 passed** (0 failed, 0 skipped; logged to `Logs/pr2-hardened-test.log`).

## Modified Files

1. `hooks/pre-tool-use.js`
   - Added JSDoc `@returns {Promise<...>}` annotations to `getMaxAutoIndexBytes`, `getMaxReadBytes`, `getExemptExtensions`, `getActiveExemptSummary`, and `inspectCommand`.
   - Added `isMinifiedSourceFile()` (`*.min.js`, `*.min.mjs`, `*.min.cjs`, `*.min.css`) and `resolveEffectiveMaxReadBytes()` so minified bundles remain gated at the general cutoff and `inspectCommand()` (`cat` / `Get-Content` / `type` / `gc`) shares the same `CONTEXT_MODE_SOURCE_MAX_BYTES` logic as `read_file` / `view_file`.
   - Updated `getMaxLineRange()` to scale linearly up to 32 KB and taper sublinearly above 32 KB with a 2,000-line ceiling (`MAX_DYNAMIC_LINE_RANGE`), while still honoring explicit `CONTEXT_MODE_MAX_LINE_RANGE` overrides.
   - Hardened `isSafeUnwatchedCommand()` and `inspectCommand()` via `splitShellSegments()`, `stripQuotedStrings()`, and `isSafeCommandSegment()` to inspect chained commands (`;`, `&&`, `||`, newlines), require whitespace boundaries before `git log -<N>`, require `-First`/`-Last` with `Select-Object`/`select`, and ignore `>` inside quoted strings.
   - Updated `isSourceCodeExtension()` to check `DEFAULT_SOURCE_EXTENSIONS` before allocating a `Set`, and updated `getMaxAutoIndexBytes` / `getMaxReadBytes` fallbacks to use `parseNonNegativeInt()`.

2. `lib/store.js`
   - Narrowed the `catch` block in `ContextModeStore.initSchema()` so only missing-table errors (`no such table`) fall through to full DDL initialization instead of swallowing `SQLITE_BUSY` or other database errors.

3. `README.md`
   - Updated the `CONTEXT_MODE_MAX_LINE_RANGE` and `CONTEXT_MODE_SOURCE_MAX_BYTES` descriptions to reflect the adaptive `50`–`2000` dynamic range and exclusion of minified bundles (`*.min.js` / `*.min.css`).

4. `tests/test_hooks.js`
   - Added 2 test suites verifying minified bundle exclusion, `inspectCommand()` source ceiling parity, adaptive `getMaxLineRange()` scaling, and hardened `run_command` bypass checks.
