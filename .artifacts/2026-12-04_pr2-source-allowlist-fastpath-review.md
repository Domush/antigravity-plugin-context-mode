# PR #2 Review: `perf(hooks): add fast-path bypass and configurable source file allowlist`

- **PR:** https://github.com/Domush/antigravity-plugin-context-mode/pull/2
- **Author:** `liuye0209`
- **Files Changed:** `README.md`, `hooks/pre-tool-use.js`, `lib/store.js`, `tests/test_hooks.js`
- **Overall Assessment:** Solid performance and ergonomics improvement with well-structured tests and careful backward-compatibility guards (especially around lower SQLite dashboard cutoffs). There are a few medium/low code and security items worth addressing or noting before merge.

---

## 1. Code & Runtime Issues

### 1.1 Exported Helper Functions Changed from Sync to `async` (`hooks/pre-tool-use.js`)
- **Finding:** `getMaxAutoIndexBytes`, `getMaxReadBytes`, `getExemptExtensions`, `getActiveExemptSummary`, and `inspectCommand` were changed from synchronous functions to `async` functions returning Promises.
- **Impact:** All existing callers inside `hooks/session-start.js` and `hooks/pre-invocation.js` only import `resolveSharedSessionId`, `formatBytes`, and `getMaxLineRange` (which remain synchronous), so nothing in the current repo breaks. However, any external script or future test calling `inspectCommand(...)` without `await` will receive a `Promise` object where `inspection.shouldDeny` is `undefined` (falsy), silently allowing the command.
- **Recommendation:** Document this breaking signature change if any external consumers exist, or keep a JSDoc `@returns {Promise<...>}` annotation on each async export.

### 1.2 `CONTEXT_MODE_SOURCE_MAX_BYTES` Not Applied to `cat` / `Get-Content` in `inspectCommand()` (`hooks/pre-tool-use.js`)
- **Finding:** In `main()`, `read_file` / `view_file` applies `effectiveMaxReadBytes = Math.max(maxReadBytes, sourceMaxBytes)` for programming source files. In `inspectCommand()`, `cat` / `type` / `Get-Content` / `gc` still checks `stat.size > maxReadBytes` without considering `CONTEXT_MODE_SOURCE_MAX_BYTES`.
- **Impact:** Reading a 20 KB `.ts` file via `read_file` is allowed when `CONTEXT_MODE_SOURCE_MAX_BYTES=65536`, while `cat app.ts` is still blocked at 8 KB. That is arguably desirable (encouraging `read_file` over raw shell dumps), but `README.md` does not clarify that `CONTEXT_MODE_SOURCE_MAX_BYTES` applies only to `read_file` / `view_file`.
- **Recommendation:** Either clarify this scope in `README.md` or apply the same `effectiveMaxReadBytes` logic inside `inspectCommand()` if parity is desired.

### 1.3 Inconsistent Env Parsing in `getMaxReadBytes` / `getMaxAutoIndexBytes` Fallbacks (`hooks/pre-tool-use.js`)
- **Finding:** `getSourceMaxBytes()` and `getMaxLineRange()` use the new strict `parsePositiveInt()` helper (`/^\d+$/` + `Number.isSafeInteger`), whereas the `catch` fallback blocks in `getMaxReadBytes()` and `getMaxAutoIndexBytes()` still use `parseInt(envVal, 10)` (which accepts trailing garbage like `"8192abc"` and negative numbers).
- **Recommendation:** Reuse `parseNonNegativeInt()` in those fallback blocks for consistency.

### 1.4 `initSchema()` Early Return Skips `PRAGMA journal_mode = WAL;` and Catches All Errors (`lib/store.js`)
- **Finding:** `initSchema()` checks `SELECT value FROM meta WHERE key = 'schema_version'` inside a `try/catch` that swallows any error (not just `no such table: meta`) and returns early when `value === '4'`.
- **Impact:**
  - If the database is already at schema v4 and in WAL mode, skipping `PRAGMA journal_mode = WAL;` and `UPDATE meta` eliminates unnecessary write locks.
  - However, if an existing v4 DB was ever switched out of WAL mode externally, WAL will not be re-enabled.
  - Also, if the `SELECT` fails due to `SQLITE_BUSY` after the 5s timeout, swallowing the exception causes execution to fall through to `PRAGMA journal_mode = WAL;` and DDL statements, which will also fail.
- **Recommendation:** Only fall through when the error indicates a missing `meta` table (e.g., `/no such table/i.test(err.message)`), and rethrow or handle lock errors explicitly.

### 1.5 `getSourceExtensions()` Allocates a New `Set` on Every Call (`hooks/pre-tool-use.js`)
- **Finding:** `isSourceCodeExtension(ext, env)` calls `getSourceExtensions(env)`, which copies `DEFAULT_SOURCE_EXTENSIONS` into a `new Set(...)` on every invocation.
- **Impact:** Negligible per-process, but easily avoided by checking `DEFAULT_SOURCE_EXTENSIONS.has(lower)` first and only parsing `env.CONTEXT_MODE_SOURCE_EXTENSIONS` when needed.

---

## 2. Security & Bypass Issues

### 2.1 `isSafeUnwatchedCommand()` Inherits Regex Bypass Vectors (`hooks/pre-tool-use.js`)
Note: These regexes were pre-existing in `inspectCommand()`, and PR #2 extracts them into `isSafeUnwatchedCommand()` so they also run on the zero-SQLite fast path:
- **Command chaining / prefixing:** All three checks anchor with `^\s*` (`^\s*git\s+log\b`, `^\s*(curl|wget)\b`, `^\s*(cat|type|Get-Content|gc)\b`). Commands like `cd dir && cat huge.log`, `Write-Host ok; Get-Content huge.log`, `/bin/cat huge.log`, or `powershell -c "Get-Content huge.log"` bypass both `tryFastPathAllow()` and `inspectCommand()`.
- **`Select-Object` without `-First`:** In `cat` / `Get-Content`, the limiter regex allows `\|\s*(head|Select-Object|select\s+(-[a-zA-Z]+\s+)*-First|more|...)`. Because `Select-Object` has no `-First` requirement, `Get-Content huge.log | Select-Object *` is treated as bounded and allowed.
- **`git log` `-\d+` false positive:** `git log --author=user-1` or `git log v1.0-2` matches `-\d+` without a whitespace/start boundary, bypassing the count-limiter check.
- **`curl` / `wget` `>` false positive:** `curl https://example.com/huge -H "X-Note: >"` or a URL containing `>` matches `writesToFile` (`/`...`|>/`), bypassing the stdout guard.

### 2.2 `effectiveMaxLineRange` Scaling with Large `CONTEXT_MODE_SOURCE_MAX_BYTES` (`hooks/pre-tool-use.js`)
- **Finding:** `getMaxLineRange(effectiveMaxReadBytes)` scales linearly (`Math.round(bytes / 40)`). If a user sets `CONTEXT_MODE_SOURCE_MAX_BYTES=1048576` (1 MB) without setting `CONTEXT_MODE_MAX_LINE_RANGE`, a single paged read of up to `26,214` lines on an even larger file would be allowed.
- **Recommendation:** Consider capping the auto-scaled line range (e.g., `Math.min(2000, ...)` or documenting that `CONTEXT_MODE_MAX_LINE_RANGE` should be set when using very large `CONTEXT_MODE_SOURCE_MAX_BYTES` values).

### 2.3 Minified / Generated Files Under Source Extensions
- **Finding:** `DEFAULT_SOURCE_EXTENSIONS` includes `.js`, `.css`, `.html`, and `.sql`. Minified bundles (`app.min.js`, `styles.min.css`) or SQL dumps (`seed.sql`) up to `CONTEXT_MODE_SOURCE_MAX_BYTES` will be allowed, and a 64 KB single-line minified file can still consume ~16k–20k tokens.
- **Recommendation:** This is bounded by `CONTEXT_MODE_SOURCE_MAX_BYTES` (and opt-in), so risk is controlled, but worth noting in `README.md` or excluding `*.min.js` / `*.min.css` if desired.

---

## 3. Recommended Next Steps

1. Tighten `isSafeUnwatchedCommand()` regexes (require whitespace boundary before `-\d+` in `git log`, require `-First`/`-Last` on `Select-Object`, and consider splitting chained commands on `;`, `&&`, `||`, `&` before checking).
2. Check `DEFAULT_SOURCE_EXTENSIONS.has(lower)` before constructing a new `Set` in `isSourceCodeExtension()`, and use `parseNonNegativeInt()` in the `getMaxReadBytes` / `getMaxAutoIndexBytes` fallback blocks.
3. Clarify in `README.md` that `CONTEXT_MODE_SOURCE_MAX_BYTES` applies to `read_file`/`view_file` (and scales `CONTEXT_MODE_MAX_LINE_RANGE` dynamically unless explicitly overridden).
4. Narrow the `catch` in `ContextModeStore.initSchema()` so only missing-table errors fall through to full DDL initialization.
