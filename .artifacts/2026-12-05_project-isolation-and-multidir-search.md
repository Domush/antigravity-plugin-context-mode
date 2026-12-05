# Plan: Project-Scoped Search Isolation, No Global `"default"`, & Multi-Directory Search

## Goal
Eliminate cross-project search leaks and global `"default"` session pooling in `context-mode`, keep `ctx_search` fast and project-scoped by default with multi-directory `path` support and `scope: "all"` override, replace fixed row-count pruning with TTL + `500 MB` DB size pruning + incremental vacuum, and add layered JSON configuration (`~/.context-mode/context-mode.json` + per-project `.agents/context-mode.json` + env overrides).

## Root Causes Addressed
1. **Shared `"default"` fallback:** When a host omits `sessionId` / `conversationId`, `server.js` and `hooks/pre-tool-use.js` fall back to `"default"`, pooling unrelated conversations and projects into one bucket.
2. **Missing `worktree` isolation in `chunks_tri`:** `chunks_tri` (Trigram FTS5) has no `worktree` column and never filters by `worktree`, causing `scope: "worktree"`, `path: "."`, and relative `path` searches to leak trigram hits across projects.
3. **Cross-project key collisions in `sources`:** `sources` uses workspace-relative `path` (e.g. `README.md`, `src/index.ts`) as its sole `PRIMARY KEY`, causing different projects with matching relative paths to overwrite each other and share freshness (`mtime`/`size`) checks.
4. **Session-first default scope & single-path limit:** `ctx_search` defaults to `scope: "session"` (which misses unindexed project files and relies on `sessionId`) and accepts only a single `path` string.

## Implementation Phases

### Phase 1: Schema v5 & Per-Worktree Storage Isolation (`lib/store.js`)
1. **Normalize `worktree` helper:** Add `normalizeWorktree(cwd)` (resolves path, normalizes separators to `/`, strips trailing slash except drive/root) and apply it consistently in `indexContent`, `ensurePathIndexed`, `search`, `recordEvent`, `getStats`, `getSessionResume`, and `purge`.
2. **Composite key for `sources`:** Change `sources` primary key from `path TEXT PRIMARY KEY` to `PRIMARY KEY (worktree, path)` so identical relative paths in separate repositories never collide or overwrite each other.
3. **Add `worktree UNINDEXED` to `chunks_tri`:** Align `chunks_tri` columns with `chunks` so both FTS5 tables carry `worktree`.
4. **Scoped deletes & freshness checks:**
   - Update `indexContent()` chunk replacement from `DELETE FROM chunks/chunks_tri WHERE path = ?` to `WHERE worktree = ? AND path = ?`.
   - Update `ensurePathIndexed()` freshness query from `WHERE path = ?` to `WHERE worktree = ? AND path = ?`.
5. **Automatic v4 → v5 Migration:** In `initSchema()`, detect `schema_version !== "5"`, migrate `sources` to `PRIMARY KEY (worktree, path)` and rebuild `chunks_tri` with `worktree UNINDEXED` (backfilling `worktree` from `chunks`/`sources`), then record `schema_version = '5'`.

### Phase 2: Eliminate Global `"default"` Pooling (`server.js`, `hooks/pre-tool-use.js`, `lib/tools.js`)
1. **MCP Server (`server.js`):** When no host `sessionId` / `conversationId` is supplied via env, `initialize`, or `tools/call`, generate a **per-process ephemeral session ID** (e.g. `mcp:<worktree-hash>:<pid>-<ts>`) instead of `"default"`, and track `hasHostSessionId` so `ctx_doctor` / `ctx_stats` explicitly surface when the host did not provide a session ID.
2. **Hooks (`hooks/pre-tool-use.js`, `hooks/session-start.js`, `hooks/pre-invocation.js`):** Replace `"default"` fallback in `resolveSharedSessionId()` with a deterministic worktree-scoped fallback (e.g. `worktree:<worktree-hash>`) and flag missing host IDs in diagnostics rather than pooling across projects.
3. **Store (`lib/store.js`):** Require explicit or worktree-qualified `sessionId` (never fall back to a global `"default"` string).

### Phase 3: Unified Search Filter Builder, Default `worktree` Scope, & Multi-Path Support (`lib/store.js`, `lib/tools.js`, `server.js`)
1. **Shared SQL `WHERE` clause builder:** Extract a single helper `buildSearchFilterClause({ targets, scope, sessionId, worktree })` used identically by **both** `chunks` (Porter) and `chunks_tri` (Trigram) queries—zero duplicated filter logic and guaranteed parity.
2. **Default to project (`worktree`) isolation:**
   - Default `scope` in `ctx_search` and `store.search()` becomes `"worktree"` (`AND worktree = ?`).
   - `scope: "session"` filters by `AND session_id = ? AND worktree = ?` (session working memory within the current project).
   - `scope: "all"` remains the explicit global override across all indexed projects and sessions.
3. **Multi-directory / multi-project `path` support:**
   - Accept `string | string[]` directly on `path` (e.g. `path: [".", "../shared-lib"]`) using JSON Schema `oneOf` in `server.js`, normalizing to an array and calling `ensurePathIndexed()` on each target.
   - Combine per-target predicates with `OR` inside parentheses (`(pred1 OR pred2)`), enforcing `worktree = ?` on workspace-relative targets and normalized absolute `path` / `path LIKE '<absDir>%'` matching for external targets.
4. **Pre-indexed only for pathless searches & explicit agent guidance:**
   - Omitting `path` searches only already-indexed content in the active `worktree` (fast SQLite-only lookup, no disk walk).
   - Update `ctx_search`'s `inputSchema` description in `server.js` and the `session-start.js` system message so agents explicitly know `path` (a file, directory, or array of paths) is required to auto-index unindexed files on disk.
5. **Ignore noisy/ephemeral directories during recursive walks (unless explicitly passed):**
   - Skip common non-source, ephemeral, log, temp, build, and third-party directories by default (`node_modules`, `.git`, `dist`, `build`, `out`, `target`, `.next`, `.nuxt`, `.cache`, `.venv`, `venv`, `__pycache__`, `coverage`, `logs`, `log`, `tmp`, `temp`, `scratch`, `vendor`, `third_party`, `third-party`, `packages`, `library`, `libs`, `.artifacts`) during recursive directory scans.
   - If the caller explicitly passes one of those directories as `path` (e.g. `path: "Logs/"` or `path: ["logs", "tmp"]`), scan it normally rather than skipping the root target.
6. **Scan depth & pre-index byte budget guards:**
   - Default recursive directory scan depth to `2`, allow optional `depth` (up to e.g. `5`) **only** for specific subdirectories (reject `depth > 2` on project root `"."` or filesystem/drive roots), and return `skippedDirs` in `ctx_search` output when deeper subdirectories are skipped.
   - Pre-scan unindexed/modified files before indexing and fail fast if total bytes exceed `maxScanBytes` (default: `250×` cutoff clamped to `[2 MB, 10 MB]`, overridable via config/env including `0` for unlimited), listing the heaviest subdirectories in the error.

### Phase 4: Layered Config (`lib/config.js`), TTL + 500 MB Pruning, & Incremental Vacuum
1. **Layered JSON configuration (`lib/config.js`):**
   - Resolution order (lowest → highest priority): built-in defaults → global `~/.context-mode/context-mode.json` (auto-created with documented defaults if missing, or beside `CONTEXT_MODE_DB_PATH` in tests) → per-project `<worktree>/.agents/context-mode.json` → environment variables (`CONTEXT_MODE_*`) → runtime dashboard/session SQLite overrides.
   - Configurable keys: `maxReadBytes`, `maxLineRange`, `sourceMaxBytes`, `sourceExtensions`, `maxAutoIndexBytes`, `maxScanBytes`, `defaultScanDepth`, `maxSubdirScanDepth`, `ignoredDirs`, `maxDbBytes` (`500 MB`), `fileTtlDays` (`30`), `outputTtlDays` (`60`), `eventTtlDays` (`60`), `defaultSearchScope` (`"worktree"`).
2. **TTL + 500 MB DB Pruning & `incremental_vacuum` (`lib/store.js`, `hooks/session-start.js`):**
   - Enable `PRAGMA auto_vacuum = INCREMENTAL;` (and run one-time `VACUUM` during v4 → v5 migration so existing databases convert to incremental auto-vacuum).
   - Update `accessed_ts` on `search()` hits and `ensurePathIndexed()` freshness checks for true LRU behavior.
   - Replace fixed `50`/`200` row caps in `pruneStaleSources()` with `pruneDatabase()`:
     - Delete file sources missing on disk or with `accessed_ts` older than `fileTtlDays` (`30` days).
     - Delete non-file sources (`ctx_execute`, `ctx_batch`, `web`) and `events` older than `outputTtlDays` / `eventTtlDays` (`60` days).
     - If actual DB size on disk (`fs.statSync(dbPath).size` / SQLite `page_count * page_size`) exceeds `maxDbBytes` (`500 MB`), evict oldest `accessed_ts` sources in batches until under budget.
     - Run `PRAGMA incremental_vacuum(200);` after deletions to reclaim disk pages without blocking.
   - Trigger `pruneDatabase()` once per session in `hooks/session-start.js` (and keep lightweight byte-cap checks on `indexContent()`).

### Phase 5: Tests, Docs, & Verification
1. **Tests (`tests/test_store.js`, `tests/test_tools.js`, `tests/test_hooks.js`, `tests/test_mcp.js`, `tests/test_config.js`):**
   - Verify two projects with identical relative file paths (`src/index.ts`, `README.md`) stay isolated and don't overwrite each other.
   - Verify `scope: "worktree"` (default) and `scope: "session"` never leak Porter or Trigram hits across projects, while `scope: "all"` does.
   - Verify array `path: [".", "../other-repo"]` indexes and searches across all listed directories, noisy directories are skipped unless explicitly passed, `depth > 2` on project root is rejected, and `maxScanBytes` guard fails fast with subdirectory breakdown.
   - Verify `server.js` and `resolveSharedSessionId()` never emit a global `"default"` session ID.
   - Verify layered config precedence (defaults < global JSON < `.agents/context-mode.json` < env vars < SQLite overrides).
   - Verify TTL + byte-cap pruning, `accessed_ts` updates, and v4 → v5 SQLite schema migration.
2. **Documentation:** Update `README.md`, `CHANGELOG.md`, `skills/context-mode/SKILL.md`, and `rules/AGENTS.md` to document project-scoped default search, multi-path array support, `scope: "all"`, `context-mode.json` / `.agents/context-mode.json`, and pruning rules.
3. **Verification:** Run `npm test` (logged to `Logs/npm-test.log`) and verify 0 failures and 0 warnings.

## Edge Cases
- **External directory outside `cwd` (e.g. `path: "../other-repo"`):** Stored with normalized absolute `path` (`C:/GitHub/other-repo/...`) under `worktree = "__external__"` (rather than the caller's `worktree`) so external files never collide with workspace-relative paths *and* never pollute future pathless `scope: "worktree"` searches in the caller's project.
- **Pathless `ctx_search` in a fresh repo with 0 indexed files:** Searches only pre-indexed sources in `worktree` (returns 0 hits cleanly without scanning disk); tool description and `session-start.js` instruct agents to pass `path` (e.g. `"."` or `["dir1", "dir2"]`) to auto-index unindexed files.
- **Concurrent hook / MCP processes during v4 → v5 migration:** Wrap schema migration in `BEGIN IMMEDIATE` transaction with `busy_timeout = 5000` so parallel processes migrate safely without `SQLITE_BUSY` or partial state.
