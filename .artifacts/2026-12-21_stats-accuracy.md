# Plan: Accurate net payload statistics for `ctx_stats`

## Goal

Replace the inflated gross "raw bytes handled / tokens kept out" figures with a
clearly labelled counterfactual estimate that only credits payloads the agent
actually tried to pull into context.

An independent `agy` review (conversation `ace74d00-b4d6-4ce8-a196-0adda458bb61`)
agreed with the critique and independently reproduced every number in the
37-event snapshot. It also found three additional distortions that are covered
by this change: search results were never netted out of intercepted bytes,
proactive single-file searches were worth 0, and range-blocked reads recorded
the full file size instead of the requested range.

## Definitions

- `baselineBytes` (shown as **Full Input Avoided (est.)**):
  - all execution/batch/passthrough events: `MAX(sandbox_bytes, bytes, returned_bytes)`
  - `read_file` / `view_file` interception events: unique per
    `(session_id, worktree, path)`, taking the max recorded size for the group.
    Repeated blocks of the same file in one conversation count once. For a
    blocked wide line range, hooks record the byte size of the requested lines
    instead of the whole file.
  - search events: never baseline (a search result is spent context).
- `returnedBytes` (**Returned to LLM**): sum of `returned_bytes` for every event
  in scope. Interception rows count at least the persisted reason text
  (`body`), which retroactively fixes rows recorded before this change.
  `ctx_execute` now records its returned bytes after appending the truncation
  guidance.
- `netSavedBytes = MAX(0, baselineBytes - returnedBytes)`
- `netSavingsPercent = netSavedBytes / baselineBytes` (0 when baseline is 0)
- `estimatedTokensSaved = ROUND(netSavedBytes / 4)` — a heuristic, always shown
  as an estimate, never as a tokenizer measurement.
- `indexedCorpusBytes` plus `sourcesCount` / `chunksCount` are reported
  separately and are never added to the baseline or savings. Directory scans
  index many files the agent never asked to read.

## Edge cases

- A search-only / source-only conversation has baseline 0 and never claims
  savings; its indexed corpus is still reported.
- `scope: "auto"` keeps returning the session view when only indexed sources
  exist (`calls === 0` alone is not enough to trigger the all-time fallback).
- `scope: "all"` dedupes by `(session_id, worktree, path)` so separate
  conversations still each get their own counterfactual read.
- `run_command` interceptions are not deduped by path.
- `app` (since timestamp) and `all`/`lifetime` scopes use the same rules.
- Net savings clamp at 0 if returned payload exceeds the counterfactual.
- Report and dashboard text explicitly say the values are estimates and that
  proactive search-only activity is not credited.

## Files

- `lib/store.js` — rewritten `getStats` aggregation
- `lib/tools.js` — report text, new field names, `ctx_resume` stats, ctx_execute returned bytes
- `lib/format.js` — markdown labels
- `hooks/pre-tool-use.js` — count interception guidance bytes; range-aware blocked size
- `sidecars/dashboard/index.html` — labels and wire fields
- `README.md`, `CHANGELOG.md`, `skills/context-mode/SKILL.md` — docs
- `tests/test_store.js`, `tests/test_hooks.js`, `tests/test_tools.js`, `tests/test_format.js` — updated + new coverage

## Verification

1. `npm test` full suite.
2. Recompute the 37-event snapshot through the new store code: expect
   baseline 361,479 B, returned 146,188 B, net 215,291 B → 59.6% / ~53,823 tokens
   (old display: 85.0% / ~201,077).
3. Live agy `ctx_stats` output check.
4. Paired A/B runs of `agy --print` with Context Mode disabled vs enabled using
   actual token usage from `--output-format json` / `transcript.jsonl`.
