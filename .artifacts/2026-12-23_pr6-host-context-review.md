# PR #6 Review: `fix(agy): share hook workspace and session context with MCP`

- **Repository:** `Domush/antigravity-plugin-context-mode`
- **PR:** https://github.com/Domush/antigravity-plugin-context-mode/pull/6
- **Author:** `pine314159`
- **Branch:** `fix/agy-cli-host-context` (`b67fc81738dfd3b430c274e2d393de2ccc018eab`), fetched locally as `pr-6-host-context`
- **Base:** `04c3bf6` (behind current `main` `266380d` / `v2.2.0`)
- **Merge Status:** **Conflicts** in `CHANGELOG.md`, `package.json`, and `plugin.json`
- **Overall Assessment:** **Changes Requested (Split PR & Rebase).** The problem described in the PR title/body (commit `38665cd`) is a real, well-motivated bug in Antigravity CLI (`agy`). However, PR #6 also bundles an unrelated, unmentioned second commit (`b67fc81`) that refactors `store.getStats()`, changes public return keys, rewrites README marketing copy, and commits 6 raw `Logs/` files.

---

## 1. What PR #6 Is Trying to Solve

### Commit 1 (`38665cd`): Antigravity CLI Hook-to-MCP Context Bridge (matches PR title/body)
When running inside the **Antigravity CLI** (`agy`, e.g., `agy --print`):
1. `agy` spawns the plugin's MCP server (`server.js`) with `cwd` set to the plugin installation directory (`~/.gemini/config/plugins/context-mode`) and sends **no** workspace or conversation ID in MCP `initialize`.
2. As a result, `ctx_search` with relative or omitted `path` searched the plugin folder instead of the user's project workspace (returning 0 hits), and `server.js` generated an ephemeral `mcp:<pid>-...` session ID so `ctx_stats` lost continuity across CLI invocations (such as `agy --print --conversation`).
3. **Solution:** `hooks/session-start.js` and `hooks/pre-invocation.js` (when `invocationNum === 0`) write the hook-observed `{ sessionId, cwd, workspacePaths, updatedAt }` to `~/.context-mode/host-context/<pid>.json` for the hook shell and its immediate parent (`MAX_ANCESTORS = 2`). `server.js` reads `readHostContext(process.ppid)` as a fallback *only* when env vars and MCP `initialize` omit them. `ctx_stats` also adds `scope: "auto" | "session" | "all"`, falling back to clearly labelled all-time totals when the current session has no activity.

### Commit 2 (`b67fc81`): Unmentioned Net-Payload Statistics Refactor (NOT in PR title/body)
Refactors `store.getStats()`, `hooks/pre-tool-use.js`, `lib/tools.js`, `lib/format.js`, `sidecars/dashboard/index.html`, `README.md`, `package.json`, and `CHANGELOG.md` to:
- Exclude auto-indexed directory-scan corpus bytes from savings (reporting `indexedCorpusBytes` separately).
- Deduplicate repeated `read_file`/`view_file` interceptions per file per conversation.
- Record requested line-range bytes instead of full file size when blocking wide bounded slices.
- Subtract interception guidance text and search payloads from savings.
- Replace `totalRawBytes` / `totalReturnedBytes` / `keptOutBytes` / `savingsPercent` / `tokensKeptOut` with `baselineBytes` / `returnedBytes` / `netSavedBytes` / `netSavingsPercent` / `estimatedTokensSaved`.
- Tone down marketing copy in `README.md` and `package.json` (`Save 90%+ of your prompt tokens` removed) and commit 6 raw `Logs/` files (`ab-analysis.md`, `ab-data.json`, `agy-stats-*.md/json`).

---

## 2. Key Review Findings

### 2.1 High — Unrelated Second Commit Bundled & Unmentioned
- Commit `b67fc81` is a product/API/positioning change that is completely separate from the CLI host-context fix and is not described in PR #6's title or body.
- It breaks the `store.getStats()` return contract (renaming all core fields) and changes `README.md` and `package.json` marketing copy, plus commits 6 files under `Logs/` (4 `agy-stats-*` review logs and 2 A/B benchmark artifacts).
- **Recommendation:** Split `b67fc81` into its own PR for independent product/API review, and remove the committed `Logs/` outputs from git.

### 2.2 High — Merge Conflicts With `main` (`v2.2.0`)
- `git merge-tree --write-tree main pr-6-host-context` reports conflicts in `CHANGELOG.md`, `package.json`, and `plugin.json` following the merge of PR #5 (`v2.2.0`).

### 2.3 Medium — Windows Hook Latency (`lib/host-context.js:51-62`)
- `windowsAncestors()` spawns `powershell.exe -NoProfile -NonInteractive -Command Get-CimInstance Win32_Process ...` synchronously (5s timeout) on every `SessionStart` and every turn's `PreInvocation` (`invocationNum === 0`).
- On Windows PowerShell 5.1, cold-starting PowerShell + CIM can add ~300–1,000+ ms latency to every turn start.
- **Recommendation:** Skip spawning PowerShell when `server.js` already receives context or cache the parent PID lookup per process (Wait: hooks are short-lived, so consider only walking when `ANTIGRAVITY_CONVERSATION_ID` / CLI env indicates `agy`, or using a lighter/fast check).

### 2.4 Medium — PID Reuse Risk in `host-context/<pid>.json` (`lib/host-context.js:144-165, 256-286`)
- Records are keyed purely by numeric PID with a 7-day TTL and checked via `process.kill(pid, 0)`.
- Short-lived CLI processes (`agy --print`) can have their PIDs recycled by the OS within 7 days, which would let an unrelated session inherit the old session's `cwd` and `sessionId`.
- **Recommendation:** Consider a much shorter TTL for CLI records (or store the parent process start time on Linux/macOS/Windows to verify PID identity).

### 2.5 Low — Minor Code Notes in `lib/host-context.js`
- `readHostContext()` does not re-verify `!isPluginRoot(parsed.cwd)` (checked only on write).
- Note that `saveHostContext()` / `readHostContext()` silently swallow errors on I/O or JSON parse — fine for non-blocking hook best-effort bridging, though malformed JSON leaves the file on disk until TTL/dead-PID pruning.
- `package.json` description in `b67fc81` and `README.md` changes should be reviewed explicitly against repo documentation/positioning guidelines in `AGENTS.md` (*sales appropriate, end-user friendly*).

---

## 3. Recommended Next Steps

1. Review Commit 1 (`38665cd`) separately: cherry-pick/extract the CLI host-context bridge onto `main` (`v2.2.0`), resolve the minor Windows/PID-reuse concerns, verify `npm test`, and merge.
2. Decide separately whether to adopt Commit 2 (`b67fc81`, net-payload stats refactor) — especially the `getStats()` schema rename and `README.md`/`package.json` wording — without committing raw `Logs/` files.
3. Comment on PR #6 asking `pine314159` to split the two commits and rebase on `main` (`v2.2.0`).
