# Summary: accurate net payload statistics + paired A/B measurement

## What changed

`ctx_stats`, `ctx_resume`, the dashboard, and the markdown formatter now describe
an **estimated net payload reduction** instead of a gross "tokens kept out" figure.

- `baselineBytes` — counterfactual full input: unique `read_file` / `view_file`
  interceptions per `(session, worktree, path)` plus full execution/batch/passthrough
  outputs. Search results are not baseline input.
- `returnedBytes` — every recorded `ctx_*` payload returned to the model (search
  results, execute previews, and interception guidance). Legacy interception rows
  without `returned_bytes` are recounted from their persisted reason text.
- `netSavedBytes = max(0, baselineBytes - returnedBytes)`;
  `netSavingsPercent = netSavedBytes / baselineBytes`;
  `estimatedTokensSaved = round(netSavedBytes / 4)`.
- `indexedCorpusBytes` / `sourcesCount` / `chunksCount` are reported separately
  and never counted as savings.
- Repeated interceptions of one file in a conversation count once in the baseline.
- Blocked wide line ranges record the requested-line byte size instead of the whole file.
- `ctx_execute` now includes its truncation guidance in `returned_bytes`.
- Labels say "est." and "bytes / 4 heuristic, not tokenizer-measured"; dashboard,
  README, SKILL, package description, and `ctx_stats` tool schema updated.
- Proactive search-only activity is explicitly **not credited** (baseline 0; the
  report prints a note explaining why). This is a conservative lower bound, not a
  measurement of real token savings.

## Independent review

`agy` (1.6.1, conversation `ace74d00-b4d6-4ce8-a196-0adda458bb61`) independently
reproduced all 37-event snapshot numbers and **agreed with the core critique**.
It added: search results were never netted out of intercepted bytes; proactive
single-file `ctx_search` counted as 0; range-blocked reads recorded whole-file
size; `ctx_execute` truncation guidance was omitted. The implementation review
after the changes returned **"可以接受"** (no blocking issue; one minor test gap
and nits, subsequently addressed: ctx_execute truncation test added, dashboard
"avoided" wording, tool-schema/package description, 8 MB guard on range measuring).
Full review is in `.artifacts/2026-12-21_stats-accuracy-review.md` and the
implementation review in `Logs/agy-stats-impl-review.md`.

The 37-event snapshot on the new formula: baseline 361,479 B, returned 146,188 B,
net 215,291 B → **59.6% / ~53,823 est. tokens** (old display: 85.0% / ~201,077).
The real DB has since grown; the session is now at 45.1% net est. with 60 events.

## A/B test

- CLI: `agy 1.6.1`, pinned `--model gemini-4-hydrogen-high`,
  `--output-format json --dangerously-skip-permissions --print=<prompt>`.
- Plugin toggled between runs with `agy plugin disable/enable context-mode`;
  confirmed enabled again at the end.
- Two synthetic, deterministic tasks, all answers verified:
  1. **log** — 428 KB / 2,100-line log, one unique ERROR at line 1337 / code `E_SHARD_FLUSH_7F3A`.
  2. **code** — 92.7 KB / 3,031-line C# file, two buried answers
     (`ERR_SETTLEMENT_BATCH_LIMIT_7Q`, `legacy-reconcile-sentinel-92ZX`).
- 3 paired runs per task, alternating order (A→B / B→A), fresh workspace copy
  and fresh conversation per run.
- A = plugin disabled, B = plugin enabled.
- Actual token usage comes from `--output-format json`'s `usage`; confirmed equal
  to summing `input_tokens`, `cache_read_tokens`, `output_tokens` over every
  `PLANNER_RESPONSE` in `transcript.jsonl`.
- **All 12 runs answered correctly** (6/6 per side).

### Results (12 runs, 6 pairs)

| Metric | A: without plugin | B: with plugin | Change |
|---|---:|---:|---:|
| Prompt tokens processed mean (`input + cache_read`) | 101,971 | 84,894 | **−16.7%** |
| Prompt tokens processed median | 96,868 | 87,130 | −10.1% |
| Paired Δ prompt (6 pairs) | — | — | −33.4%, +53.6%, −33.5%, −9.7%, −34.5%, −4.8% (median **−21.6%**) |
| Peak step context mean (`input + cache_read`, max step) | 41,136 | 23,725 | **−42.3%** |
| Peak step context median | 43,853 | 23,495 | −46.4% |
| Output tokens total (incl. thinking) | 4,351 | 6,869 | **+57.9%** |
| `usage.total_tokens` mean (input + output, excl. cache) | 43,910 | 28,814 | −34.4% |
| Mean wall time | 17.9 s | 25.3 s | +41% |

Per task: `log` prompt mean −17.1% (median −33.4%), peak mean −26.1%; `code`
prompt mean −16.3% (median −9.7%), peak mean −52.7%.
High variance: in log r2 the no-plugin run happened to go straight to
`run_command` Select-String and used only 60,304 prompt tokens vs 92,638 with
plugin (+53.6%). In the two other log pairs and all three code pairs B used
fewer prompt tokens. Peak context was lower in five of six pairs.

### Important limit

In all six with-plugin A/B runs, `agy` followed the Context Mode skill and
called `ctx_search` **proactively**; no `read_file` was intercepted, so the new
`ctx_stats` reports baseline 0 / net saved 0 (indexed corpus still shows e.g.
428 KB). That is intentional: the plugin cannot know what the model would
otherwise have read, so it does not claim a saving. The real effect must be
read from the paired token measurements above. This is a small exploratory
sample (n=3 per task), so treat percentages as directional, not statistically
significant.

## Files

Modified: `lib/store.js`, `lib/tools.js`, `lib/format.js`, `hooks/pre-tool-use.js`,
`sidecars/dashboard/index.html`, `server.js`, `package.json`, `README.md`,
`CHANGELOG.md`, `skills/context-mode/SKILL.md`, `tests/test_store.js`,
`tests/test_hooks.js`, `tests/test_tools.js`, `tests/test_format.js`.

Added: `.artifacts/2026-12-21_stats-accuracy.md`,
`.artifacts/2026-12-21_stats-accuracy-review.md`,
`.artifacts/2026-12-21_stats-accuracy-summary.md`,
`Logs/agy-stats-review.md`, `Logs/agy-stats-impl-review.md`,
`Logs/npm-test-2026-12-21.log`.

Verification: `npm test` → **92 passed, 0 failed** (2026-12-21).
