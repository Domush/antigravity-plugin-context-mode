# Summary: Configurable Path-Based Read-Cutoff Exemptions & Full Category Tooltips

- **Date:** 2026-12-27
- **Repository:** `Domush/antigravity-plugin-context-mode`
- **Plan Reference:** [2026-12-27_configurable-exempt-paths-and-tooltips.md](file:///c:/GitHub/antigravity-plugin-context-mode/.artifacts/2026-12-27_configurable-exempt-paths-and-tooltips.md)
- **Version:** `2.3.0` (bumped from `2.2.2` in `package.json`, `plugin.json`, and `CHANGELOG.md`)
- **Test Log:** [Logs/immutable-defaults-test.log](file:///c:/GitHub/antigravity-plugin-context-mode/Logs/immutable-defaults-test.log) (`104 / 104` pass, `0` fail, `0` skipped, `0` unexpected stderr/warnings)
- **Audit Verdict:** `PASS` (initial post-QA audit + delta re-audit + immutable built-in defaults delta re-audit)

---

## Created & Modified Files

### Created
- [lib/exempt-paths.js](file:///c:/GitHub/antigravity-plugin-context-mode/lib/exempt-paths.js) (302 lines) — Pure zero-dependency helper exporting `DEFAULT_EXEMPT_PATHS`, `SEGMENT_EXEMPT_KEYS`, `resolveHomeDir`, `expandHomePrefix`, `exemptPathDedupKey`, `validateExemptPathPattern`, `normalizeExemptPathPattern`, `normalizeExemptPaths`, `matchesExemptPath`, and `formatExemptPathSummary`.
- [tests/test_exempt_paths.js](file:///c:/GitHub/antigravity-plugin-context-mode/tests/test_exempt_paths.js) (403 lines) — Unit tests covering defaults, home expansion, root-anchored POSIX vs. segment matching, anti-spoofing, traversal rejection, wildcard rejection, trailing-slash deduplication, and fail-fast error handling.
- [tests/test_dashboard.js](file:///c:/GitHub/antigravity-plugin-context-mode/tests/test_dashboard.js) (280 lines) — Live standalone HTTP API tests (`/api/stats`, `/api/exemptions` path actions + `400` validation errors, `GET`/`POST /api/search`) and static checks for `index.html` full category tooltips, `escapeHtml` usage, pre-hydration tooltips, and `DEFAULT_CATEGORIES_META` parity.

### Modified Production & Config
- [lib/config.js](file:///c:/GitHub/antigravity-plugin-context-mode/lib/config.js) (358 lines) — Added `exemptPaths: [...DEFAULT_EXEMPT_PATHS]` to `DEFAULT_CONFIG`; global config replaces defaults (`null` restores defaults); project `.agents/context-mode.json` **appends/merges** (deduplicated) onto global/defaults; added `CONTEXT_MODE_EXEMPT_PATHS` (CSV or JSON array).
- [lib/store.js](file:///c:/GitHub/antigravity-plugin-context-mode/lib/store.js) (1,869 lines, waived pre-existing ceiling) — Added `getExemptPaths`, `setExemptPaths`, `addExemptPath`, `removeExemptPath`, `resetExemptPaths`, and dynamic `formatExemptSummary`/`getExemptSummary`; eliminated **all** empty `catch {}` blocks across the entire file (including the 11 pre-existing blocks at lines 246, 254, 260, 609, 1356, 1364, 1373, 1423, 1431, 1440, and 1705, now handling `ENOENT` explicitly or logging diagnostics to `process.stderr`).
- [hooks/pre-tool-use.js](file:///c:/GitHub/antigravity-plugin-context-mode/hooks/pre-tool-use.js) (975 lines, waived pre-existing ceiling) — Removed hardcoded `isUserAttachedFile()` and dead `getActiveExemptSummary()`; expanded `~/` before `path.resolve()`/`fs.existsSync()`; gated fast-path allow on `!fs.existsSync(dbPath)` so SQLite removals take effect immediately; applied `matchesExemptPath()` to both `read_file`/`view_file` and `inspectCommand()` (`cat`/`type`/`Get-Content`/`gc`); narrowed `getExemptPaths()` fallback to store-unavailable errors; replaced silent catches with stderr diagnostics.
- [hooks/session-start.js](file:///c:/GitHub/antigravity-plugin-context-mode/hooks/session-start.js) (118 lines) & [hooks/pre-invocation.js](file:///c:/GitHub/antigravity-plugin-context-mode/hooks/pre-invocation.js) (87 lines) — Included `exemptPaths` in session status messages and `informed_config` signatures; removed unused `getMaxLineRange` import; replaced silent catches with stderr diagnostics.
- [lib/tools.js](file:///c:/GitHub/antigravity-plugin-context-mode/lib/tools.js) (472 lines) & [lib/format.js](file:///c:/GitHub/antigravity-plugin-context-mode/lib/format.js) (417 lines) — Surfaced `exemptPaths` and `exemptPathsCount` in `ctx_stats`, `ctx_doctor`, `formatStats`, and `formatDoctor`.
- [sidecars/dashboard/server.mjs](file:///c:/GitHub/antigravity-plugin-context-mode/sidecars/dashboard/server.mjs) (356 lines) — Deduplicated shared route handlers; exposed `exemptPaths`, `defaultExemptPaths`, and scoped path fields in `/api/stats`; added `addPath`, `removePath`, `setPaths`, `resetPaths`, and full `reset` in `/api/exemptions` with HTTP `400` validation errors; aligned standalone `/api/search` to support `GET` and `POST`; replaced silent catches with stderr diagnostics.
- [sidecars/dashboard/index.html](file:///c:/GitHub/antigravity-plugin-context-mode/sidecars/dashboard/index.html) (1,202 lines, waived pre-existing ceiling) — Removed `.slice(0, 6)` truncation so all category tooltips display every included extension (both pre-hydration static buttons and dynamic render); synced `DEFAULT_CATEGORIES_META` with all 7 categories and 31 `code` extensions; implemented the unified Custom Exemptions control with an `Ext | Path` toggle and shared `#exempt-tags` chip list displaying **only** user-added custom extensions and custom paths (none of the 8 built-in defaults are displayed or editable; header shows static note `Uploads, plugins & skills always exempt`); escaped `cat.id`, `cat.name`, and `tooltip` with `escapeHtml()`.
- [package.json](file:///c:/GitHub/antigravity-plugin-context-mode/package.json) — Added `tests/test_exempt_paths.js` and `tests/test_dashboard.js` to `scripts.test`; bumped `"version"` from `2.2.2` → `2.3.0`.
- [plugin.json](file:///c:/GitHub/antigravity-plugin-context-mode/plugin.json) — Bumped `"version"` from `2.2.2` → `2.3.0`.

### Modified Tests
- [tests/test_config.js](file:///c:/GitHub/antigravity-plugin-context-mode/tests/test_config.js)
- [tests/test_store.js](file:///c:/GitHub/antigravity-plugin-context-mode/tests/test_store.js)
- [tests/test_hooks.js](file:///c:/GitHub/antigravity-plugin-context-mode/tests/test_hooks.js) (also fixed subagent env isolation by deleting `ANTIGRAVITY_ROOT_CONVERSATION_ID` and `ANTIGRAVITY_PARENT_CONVERSATION_ID`)
- [tests/test_tools.js](file:///c:/GitHub/antigravity-plugin-context-mode/tests/test_tools.js)
- [tests/test_format.js](file:///c:/GitHub/antigravity-plugin-context-mode/tests/test_format.js)

### Modified Docs
- [README.md](file:///c:/GitHub/antigravity-plugin-context-mode/README.md)
- [CHANGELOG.md](file:///c:/GitHub/antigravity-plugin-context-mode/CHANGELOG.md)
- [skills/context-mode/SKILL.md](file:///c:/GitHub/antigravity-plugin-context-mode/skills/context-mode/SKILL.md)
- [rules/AGENTS.md](file:///c:/GitHub/antigravity-plugin-context-mode/rules/AGENTS.md)

---

## Implemented Behavior

1. **Built-in Default Exempt Paths (`DEFAULT_EXEMPT_PATHS`):**
   - Upload paths: `/.user_uploaded/`, `/user_uploaded/`, `/.system_generated/uploads/`
   - Plugin directories: `~/.gemini/config/plugins/`, `/.gemini/plugins/`
   - Skill directories: `~/.gemini/config/skills/`, `/.agents/skills/`, `/.gemini/skills/`
2. **Layered Config & Precedence:**
   - `session` (`exempt_paths:session:<id>`) > `app` (`exempt_paths:session:app`) > `CONTEXT_MODE_EXEMPT_PATHS` env > `global` (`exempt_paths:global`) > config (`project` append/merge onto `global` > `default`).
3. **Security & Path Hardening:**
   - Root-anchored POSIX absolute paths, Windows drive/UNC prefix boundaries, built-in segment-boundary matching, `~/` home expansion before `path.resolve()`, strict rejection of `*` wildcards / `.` / `..` traversal / root wildcards (`/`, `~`, `C:/`, `//server`), and canonical trailing-slash deduplication.
4. **Unified Dashboard UI & Full Category Tooltips:**
   - Single Custom Exemptions input with an `Ext | Path` toggle and shared chip list (`EXT` / `PATH` tags with remove buttons and inline validation errors).
   - Every category pill displays its complete extension list in tooltips both before and after live data loads (e.g., all 31 Source Code extensions).

---

## QA & Audit Summary

- **QA (`Logs/immutable-defaults-test.log`):** `104 / 104` passed, `0` failed, `0` skipped, `0` unexpected stderr/runtime warnings (only Node's built-in `ExperimentalWarning: SQLite` across 5 worker processes).
- **Immutable Built-In Defaults Refinement:** `DEFAULT_EXEMPT_PATHS` are now immutable across `lib/exempt-paths.js`, `lib/config.js`, `lib/store.js`, `hooks/pre-tool-use.js`, `sidecars/dashboard/server.mjs`, and `sidecars/dashboard/index.html` — built-in paths can never be removed or modified (API returns HTTP `400`), are omitted from `#exempt-tags` / `#custom-count`, and fast-path-allow unconditionally even when SQLite exists.
- **Delta Re-Audit:** `VERDICT: PASS`.
- **Live Sync:** `12 / 12` runtime/doc files synced and SHA-256 verified against `C:\Users\domus\.gemini\config\plugins\domush--context-mode`; live installed smoke check confirmed `customExemptPaths: []`, `8` immutable defaults, and HTTP `400` on `removePath("/.user_uploaded/")`.
- **Non-blocking pre-existing notes:** 5 waived pre-existing >500-line files (`lib/store.js`, `hooks/pre-tool-use.js`, `sidecars/dashboard/index.html`, `tests/test_store.js`, `tests/test_hooks.js`).
