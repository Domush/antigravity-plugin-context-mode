# Plan: Configurable Path-Based Read-Cutoff Exemptions & Full Category Tooltips

- **Date:** 2026-12-27
- **Repository:** `Domush/antigravity-plugin-context-mode`
- **Scope:** Standard (feature + UI fix + tests + docs)
- **Status:** Draft — awaiting user approval before implementation

---

## Goal

1. **Exempt plugin & skill directories by default** (`~/.gemini/config/plugins/`, `/.gemini/plugins/`, `~/.gemini/config/skills/`, `/.agents/skills/`, `/.gemini/skills/`) alongside existing user upload directories (`/.user_uploaded/`, `/user_uploaded/`, `/.system_generated/uploads/`) so plugin rules, skills, configs, and manifests bypass the active read cutoff cleanly.
2. **Replace hardcoded path exemptions with a single configurable `exemptPaths` system** layered consistently across defaults, `~/.context-mode/context-mode.json`, `<project>/.agents/context-mode.json` (additive merge onto global defaults), environment variables, SQLite/dashboard overrides (via **one unified Custom Exemptions control with an `Ext | Path` toggle**), hooks (`PreToolUse`, `SessionStart`, `PreInvocation`), `ctx_stats`, `ctx_doctor`, and documentation — with zero legacy aliases or parallel hardcoded `isUserAttachedFile()` paths.
3. **Show all extensions in every dashboard category tooltip**, removing the 6-extension truncation (`slice(0, 6)`) and syncing stale fallback category metadata.

---

## Architecture & Design Decisions

### Single Unified Path-Matching Module: `lib/exempt-paths.js`

Create a small, zero-dependency, pure helper module (`lib/exempt-paths.js`) used by `lib/config.js`, `lib/store.js`, `hooks/*.js`, and `sidecars/dashboard/server.mjs`.

- **`DEFAULT_EXEMPT_PATHS`:**
  ```js
  [
    "/.user_uploaded/",
    "/user_uploaded/",
    "/.system_generated/uploads/",
    "~/.gemini/config/plugins/",
    "/.gemini/plugins/",
    "~/.gemini/config/skills/",
    "/.agents/skills/",
    "/.gemini/skills/",
  ]
  ```
- **Path normalization (`normalizeExemptPathPattern(raw)`):**
  - Trim whitespace; convert backslashes (`\`) to forward slashes (`/`).
  - Collapse duplicate slashes (preserving leading `//` for UNC paths if present).
  - Reject empty/non-string values and overly broad root wildcards (`/`, `~`, `~/`, or bare Windows drive roots like `C:/` / `C:`) so a typo cannot silently disable all context protection.
  - Lowercase patterns on `win32` (or pass `platform` explicitly for deterministic cross-platform unit tests).
  - Deduplicate while preserving order.
- **Matching rules (`matchesExemptPath(candidatePath, patterns, { homeDir, platform })`):**
  1. Canonicalize candidate via `fileUriToPath()` + `path.resolve()` (blocks `..` traversal spoofing such as `~/.gemini/config/plugins/../../secret.txt`), normalize `\` → `/`, and lowercase on Windows.
  2. Classify each normalized pattern:
     - **Absolute / Home Prefix** (starts with `~/`, drive letter `^[a-z]:/`, or UNC `//`; or absolute path not matching a directory-segment convention): expand `~` using `homeDir` (`env.USERPROFILE || env.HOME` on `win32`, `env.HOME || env.USERPROFILE` on POSIX, fallback `os.homedir()`). Match exact path or strict directory boundary (`candidate === prefix || candidate.startsWith(prefix + "/")`). Prevents prefix spoofing (`~/.gemini/config/plugins-evil/` must **not** match `~/.gemini/config/plugins/`).
     - **Relative Segment Pattern** (e.g. `/.user_uploaded/`, `/.gemini/plugins/`, or user-entered `.agents/skills/` / `docs/prompts/`): normalize to leading `/` and match at a `/` segment boundary (`candidate.includes(segWithTrailingSlash)` or ends with exact segment without trailing slash followed by `/` boundary). Prevents `/.gemini/plugins/` from matching `/.gemini/plugins-backup/file.md`.
  3. **Symlink handling:** Check the resolved lexical `absPath` so dev-linked/junctioned plugin folders installed inside `~/.gemini/config/plugins/` or `.gemini/plugins/` remain recognized, while `path.resolve()` prevents `..` traversal out of an exempt path.

### Layered Precedence & Semantics

Match the existing `getCutoff()` precedence in `lib/store.js`:

1. `exempt_paths:session:${sessionId}` (conversation override)
2. `exempt_paths:session:app` (app/session override, when `sessionId !== "app"`)
3. `CONTEXT_MODE_EXEMPT_PATHS` environment variable (comma-separated string, or JSON array string if starting with `[`)
4. `exempt_paths:global` (dashboard lifetime override)
5. `loadConfig({ cwd }).exemptPaths` (project `.agents/context-mode.json` → global `~/.context-mode/context-mode.json` → `DEFAULT_EXEMPT_PATHS`)

> **Design Note — Project Merge Behavior:**
> - **Global config (`~/.context-mode/context-mode.json`)**: If `exemptPaths` is specified, it replaces `DEFAULT_EXEMPT_PATHS` (so you can customize or remove any built-in default globally).
> - **Project config (`<project>/.agents/context-mode.json`)**: `exemptPaths` **appends/merges** (deduplicated) onto the global/default list so a repo can add project-specific exempt directories (e.g. `docs/specs/`) without wiping out your global plugin, skill, or upload exemptions.
> - **Environment & Dashboard (SQLite) overrides**: Follow the precedence order above; the dashboard UI lets you add or remove individual extensions and paths cleanly, and `Reset Defaults` restores `DEFAULT_EXEMPT_PATHS`.

### Pre-Tool Fast-Path Safety

In `hooks/pre-tool-use.js`:
- `tryFastPathAllow()` currently calls hardcoded `isUserAttachedFile()` **before** opening SQLite. Because users will be able to **remove** default exempt paths in SQLite/dashboard, `tryFastPathAllow()` must only fast-path-allow `exemptPaths` when the SQLite DB file does not exist yet (`!fs.existsSync(resolveDbPath(env))`). Once a DB exists, fall through to `main()` so SQLite overrides are always honored immediately.
- Also evaluate `isExemptPath()` inside `inspectCommand()` (`cat` / `type` / `Get-Content` / `gc`) alongside `exemptExtensions.includes(ext)` for full parity between file reads and shell dumps (fixing the current gap where upload/plugin paths bypassed `read_file` but were not checked in `inspectCommand()`).

---

## Implementation Phases

### Phase 1: Pure Path Helper & Config Layer
- **New file:** `lib/exempt-paths.js`
  - Export `DEFAULT_EXEMPT_PATHS`, `normalizeExemptPathPattern`, `normalizeExemptPaths`, `resolveHomeDir`, `matchesExemptPath`, `formatExemptPathSummary`, and `validateExemptPathPattern` (fail-fast diagnostic errors for invalid/root entries).
- **Modify:** `lib/config.js` (334 → ~380 lines)
  - Add `exemptPaths: [...DEFAULT_EXEMPT_PATHS]` to `DEFAULT_CONFIG`.
  - Apply `exemptPaths` in `applyConfigLayer(target, layer, { mergeExemptPaths })`: global config replaces defaults; project `.agents/context-mode.json` **appends/merges** (deduplicated) onto the global/default list.
  - Support `CONTEXT_MODE_EXEMPT_PATHS` in `loadConfig()`.
  - Import `DEFAULT_EXEMPT_PATHS` from `lib/exempt-paths.js` (single source of truth).

### Phase 2: Store Persistence & Summary Formatting
- **Modify:** `lib/store.js` *(note: already 1,747 lines; keep additions minimal and delegate pure logic to `lib/exempt-paths.js`)*
  - Add `getExemptPaths(sessionId, options)`, `setExemptPaths(paths, sessionId)`, `addExemptPath(rawPath, sessionId)`, `removeExemptPath(rawPath, sessionId)`, and `resetExemptPaths(sessionId)` using `meta` keys `exempt_paths:session:${sid}` and `exempt_paths:global` (no schema version bump needed since `meta` is already a generic key-value table in schema v5).
  - Update `formatExemptSummary({ activeCats, customs, exemptPaths })` to render active `exemptPaths` dynamically instead of hardcoding `"prompt attachments in .user_uploaded/"`.
  - Update `getExemptSummary(sessionId)` to pass `this.getExemptPaths(sessionId)`.
  - Ensure `clearSessionOverrides()` keeps cleaning `%:session:app` and `%:session:default` keys (already matched automatically by wildcard).

### Phase 3: Hooks (`PreToolUse`, `SessionStart`, `PreInvocation`)
- **Modify:** `hooks/pre-tool-use.js` *(remove hardcoded `isUserAttachedFile()` completely — zero legacy code)*
  - Use `matchesExemptPath()` against `loadConfig({ cwd, env }).exemptPaths` in `tryFastPathAllow()` **only when** `!fs.existsSync(dbPath)`.
  - Use `matchesExemptPath()` against `store.getExemptPaths(sessionId, { cwd })` in both `main()` (`read_file`/`view_file`) and `inspectCommand()` (`cat`/`type`/`Get-Content`/`gc`).
  - Update fallback summary in `getActiveExemptSummary()` to use `DEFAULT_EXEMPT_PATHS`.
- **Modify:** `hooks/session-start.js` (109 lines) & `hooks/pre-invocation.js` (81 lines)
  - Fetch `exemptPaths = store.getExemptPaths(sessionId, { cwd })`.
  - Pass `exemptPaths` into `buildStatusMessage()` → `formatExemptSummary()`.
  - Include normalized sorted `exemptPaths` in the `informed_config:session:${sessionId}` signature (`sig`) so mid-session path changes trigger an updated session notice (and stay quiet when unchanged).

### Phase 4: MCP Tools & Output Formatters
- **Modify:** `lib/tools.js` (466 → ~488 lines; stay under 500-line ceiling) & `lib/format.js` (408 → ~425 lines)
  - `ctx_stats`: include `exemptPaths` in both `report` text and structured `stats`.
  - `ctx_doctor`: include `exemptPaths` and `exemptPathsCount`.
  - `formatStats` & `formatDoctor`: render active exempt paths cleanly.

### Phase 5: Dashboard API & UI (Configurable Paths + Full Category Tooltips)
- **Modify:** `sidecars/dashboard/server.mjs` (449 → ~480 lines; stay under 500-line ceiling by extracting shared route handler logic used by both `SidecarApp` and standalone HTTP server)
  - `GET /api/stats`: add `exemptPaths`, `defaultExemptPaths`, `conversationExemptPaths`, `appExemptPaths`, and `globalExemptPaths`.
  - `GET|POST /api/exemptions`: support path actions `addPath`, `removePath`, `setPaths`, `resetPaths` (and update `reset` to also restore `DEFAULT_EXEMPT_PATHS`). Return `exemptPaths` in all responses and return HTTP `400` with explicit error text on invalid/root path inputs.
- **Modify:** `sidecars/dashboard/index.html`
  - **Full category tooltips (bugfix):** Remove `.slice(0, 6)` and `', ...'` at line 650 so **every** extension in each category is displayed in its `title` tooltip:
    `${cat.name} (${extCount} types: ${allExts}) — Click to ${isActive ? 'disable' : 'enable'}`.
  - **Sync stale fallback metadata:** Update `DEFAULT_CATEGORIES_META` (line 605) so all 7 categories match `FILE_CATEGORIES` in `lib/store.js` (including all 31 `code` extensions).
  - **Unified Custom Exemptions UI with `Ext | Path` toggle** inside the existing Custom Exemptions section (single form, zero stacked duplicate inputs):
    - Replace the hardcoded `@ / Drag-drop attachments always exempt` badge with a live exempt-path count/summary badge.
    - Add a compact **`Ext | Path` toggle** next to the existing `#new-exempt-input` + `+ Add` button (placeholder switches dynamically: e.g. `.log, .csv` in `Ext` mode vs `~/.gemini/config/plugins/ or .agents/skills/` in `Path` mode).
    - Render both active custom extensions and active exempt paths in the **same** `#exempt-tags` chip list with clear subtle `EXT` / `PATH` styling and a `×` remove button on each chip (plus a tooltip on path chips showing absolute-prefix vs. segment matching).
    - Inline validation error feedback for invalid/root path entries (`/` , `~`, `C:/`).
    - Wire `Reset Defaults` to reset categories, custom extensions, and exempt paths (`DEFAULT_EXEMPT_PATHS`).
    - *(Under the hood, `customExemptExtensions` and `exemptPaths` remain cleanly separated typed fields in config/SQLite so `exemptExtensions` counts stay accurate and JSON configs stay self-describing.)*

### Phase 6: Tests & Documentation
- **New:** `tests/test_exempt_paths.js` — normalization, Windows `\`/case-insensitivity, `~` expansion, segment vs. prefix matching, anti-spoofing (`plugins-evil/`), `..` traversal rejection, root wildcard rejection (`/`, `C:/`), deduplication.
- **Update:** `tests/test_config.js` — `DEFAULT_EXEMPT_PATHS` (including plugin, skill, and upload paths), global JSON replace, **project `.agents/context-mode.json` additive merge** onto global defaults, `CONTEXT_MODE_EXEMPT_PATHS` env override, invalid entries.
- **Update:** `tests/test_store.js` — `get/set/add/remove/resetExemptPaths`, full scope precedence (`session` > `app` > `env` > `global` > `config` > `default`).
- **Update:** `tests/test_hooks.js` — plugin and skill paths (`~/.gemini/config/plugins/...`, `<repo>/.gemini/plugins/...`, `~/.gemini/config/skills/...`, `<repo>/.agents/skills/...`) bypass `read_file` and `inspectCommand`; removing a default path in SQLite disables fast-path allow and enforces cutoff; `SessionStart` lists active exempt paths; `PreInvocation` detects mid-session `exemptPaths` changes.
- **Update:** `tests/test_tools.js` & `tests/test_format.js` — verify `exemptPaths` appears in `ctx_stats`, `ctx_doctor`, `formatStats`, and `formatDoctor`.
- **New:** `tests/test_dashboard.js` — test `/api/stats` and `/api/exemptions` path actions (add/remove/set/reset/invalid root), verify `index.html` has no `.slice(0, 6)` truncation, and verify fallback `DEFAULT_CATEGORIES_META` matches `FILE_CATEGORIES`.
- **Update Docs (current state only, end-user friendly, positive framing, targeted edits):**
  - `README.md` (config table + exemption overview)
  - `CHANGELOG.md`
  - `skills/context-mode/SKILL.md`
  - `rules/AGENTS.md`

---

## Edge Cases & Guardrails

- **Windows & POSIX path separators / casing:** Normalize `\` → `/`, expand `~/` against `homeDir`, handle drive-letter casing (`c:/` vs `C:/`), and compare case-insensitively on Windows.
- **Prefix & segment spoofing:** `~/.gemini/config/plugins/` must NOT match `~/.gemini/config/plugins-other/file.md`; `/.gemini/plugins/` must NOT match `/.gemini/plugins2/file.md`.
- **Traversal spoofing:** `~/.gemini/config/plugins/../../secret.txt` resolves to `~/.gemini/secret.txt` before matching and MUST be blocked if over cutoff.
- **Overly broad patterns:** Reject `/`, `\`, `~`, `~/`, `C:/`, `C:\`, and empty strings with clear diagnostic errors.
- **Fast-path vs. SQLite consistency:** Never bypass SQLite overrides in `tryFastPathAllow()` when the DB file exists on disk.
- **File URIs:** Handle `file:///C:/Users/.../.gemini/plugins/...` cleanly via `fileUriToPath()`.
- **Pre-existing >500-line files:** `lib/store.js` (1,747 lines) and `hooks/pre-tool-use.js` (953 lines) already exceed the agent-team 500-line source ceiling; `sidecars/dashboard/index.html` is 1,072 lines. Extracting the pure path logic into `lib/exempt-paths.js` keeps this change small and avoids duplicating matching rules or growing `store.js`/`pre-tool-use.js` further, without refactoring unrelated existing code. `lib/tools.js` (466) and `sidecars/dashboard/server.mjs` (449) stay under 500 lines.
- **Static audit gate:** Run the `agent-team` plugin's static gate on all modified/created files: `node "C:\Users\domus\.gemini\config\plugins\domush--agent-team\scripts\audit-gate.js" -f "<files>"`.

---

## Verification Strategy

1. Run the `agent-team` static audit gate (`node "C:\Users\domus\.gemini\config\plugins\domush--agent-team\scripts\audit-gate.js" -f "<files>"`) before handoff.
2. Run `npm test` (including new `tests/test_exempt_paths.js` and `tests/test_dashboard.js`) and log output to `Logs/exempt-paths-test.log`. Expect 0 failures and 0 warnings.
3. Verify `PreToolUse` directly against >8 KB files in `~/.gemini/config/plugins/` and `~/.gemini/config/skills/` (allowed) and against a >8 KB file in a sibling non-exempt path (intercepted), then verify removing the path in SQLite enforces the cutoff immediately.
4. Verify `sidecars/dashboard/index.html` tooltip output contains **all** extensions for every category (10 images, 9 documents, 31 code, 10 models3d, 8 music, 8 video, 6 archives) and that the unified `Ext | Path` toggle adds/removes both cleanly.
5. Optional post-approval step: sync updated plugin files to `~/.gemini/config/plugins/domush--context-mode` so live Antigravity sessions pick up the change immediately.

---

## Explicit Model Routing (Once Approved)

| Stage | Subagent | Explicit `Model` | Rationale |
| :--- | :--- | :--- | :--- |
| Implementation (Phases 1–5 + Docs) | `@team-coder` | `Gemini Helium (Medium)` | Multi-file feature across config, store, hooks, tools, dashboard |
| Test Authoring (Phase 6) | `@team-test` | `Gemini Helium (Medium)` | New unit/dashboard tests + hook/store/config negative-path tests |
| QA Execution | `@team-qa` | `flash` | Run `npm test` into `Logs/`, verify zero warnings & visual tooltip check |
| Consolidated Audit | `@team-auditor` | `Gemini Helium (High)` | Single post-QA security/path-traversal & boundary audit across code + tests |
