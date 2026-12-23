# PR #5 Review: `Add Luau/Lua support (syntax-aware chunking)`

- **Repository:** `Domush/antigravity-plugin-context-mode` (no PR exists on `Domush/antigravity-plugin-token-tracker`)
- **PR:** https://github.com/Domush/antigravity-plugin-context-mode/pull/5
- **Author:** `hackpro8000`
- **Branch / Commit:** `luau-support` (`275a69bdec04888481b72c7ea88ff264f869c659`), fetched locally as `pr-5-luau-support`
- **Base:** `main` (`04c3bf625dd03381cfabbee31121c5f671acb36e`) — mergeable
- **Files Changed:** `.artifacts/2026-12-10_luau-support-summary.md`, `CHANGELOG.md`, `README.md`, `hooks/pre-tool-use.js`, `lib/chunker.js`, `tests/test_chunker.js`
- **Overall Assessment:** **Changes Requested.** Integration with the plugin's extension lists, `detectFormat()`, `chunkContent()`, chunk schema, docs, and summary artifact aligns well with how other languages (especially Ruby and Shell) are handled. However, `chunkLuau()` has reproducible block-depth tracking bugs with nested/continued Luau `if` expressions and single-line `if` statements that either swallow the rest of the file into one chunk or prematurely split inner functions as top-level declarations, plus two minor declaration/doc-comment gaps.

---

## 1. Alignment With Current Design & Other Languages

| Area | Status | Notes |
| :--- | :--- | :--- |
| `hooks/pre-tool-use.js` (`DEFAULT_SOURCE_EXTENSIONS`, `KNOWN_TEXT_EXTENSIONS`) | Aligned | `.luau` and `.lua` added to both sets alongside `.rb`, `.php`, `.swift`, `.kt`, `.scala`. |
| `lib/chunker.js` (`EXTENSION_MAP`, `detectFormat`, `chunkContent`) | Aligned | Maps `.luau` and `.lua` to `"luau"` (case-insensitive via `toLowerCase()`), dispatches to `chunkLuau(text, { softLimit, hardLimit, filePath })`. |
| Chunk object schema & line integrity | Aligned | Returns `{ text, startLine, endLine, context, kind: "luau_block" }`, matching `ruby_block` / `shell_block`. Round-trip text join and `startLine`/`endLine` counts match. Oversized chunks fall back to `splitOversizedChunk()` in `chunkContent()`. |
| `lib/chunker.js` context label style | Minor divergence | Uses comma-joined declaration names (`"function a, function b (+2 more)"`) rather than `scopeStack.join(" > ")` used by `chunkRuby`/`chunkBraceCode`. Reasonable for flat Lua/Luau modules without formal classes. |
| `lib/markdown.js` (`EXTENSION_LANG_MAP`) | Pre-existing gap | `.lua`/`.luau` absent, so fenced snippets render as `text` (same gap already exists for `.rb`, `.php`, `.swift`, `.kt`, `.scala`). |
| `lib/store.js` (`FILE_CATEGORIES.code`) | Pre-existing gap | `.lua`/`.luau` absent (same gap already exists for `.rb`, `.php`, `.swift`, `.kt`, `.scala`, `.csx`, `.kts`). |
| Docs (`README.md`, `CHANGELOG.md`, `.artifacts/`) | Aligned | Matches `AGENTS.md` (end-user friendly, positive, targeted, no historical references). Note: `CHANGELOG.md` uses `## [Unreleased]`, so move it under the next version heading before tagging a release so `.github/workflows/publish.yml` extracts it. |

---

## 2. Reproducible Findings in `chunkLuau()` (`lib/chunker.js`)

All findings below were verified against commit `275a69b` using Node.js `v24.13.0` (the PR's own unit test also passed).

### 2.1 High — Nested Luau `if` expressions permanently corrupt `depth` (`lib/chunker.js:884`)
- **Code:** `else if (tok === "if" && (t > 0 ? ["then", "do", "else"].includes(tokens[t - 1]) && !/\belse\s+if\b/.test(codeTrim) : !continues)) depth++;`
- **Issue:** In `local x = if a then if b then 1 else 2 else 3`, the inner `if` immediately follows `then`, so `depth` is incremented with no matching `end`.
- **Repro:** A file with `function first(a, b)` containing `local x = if a then if b then 1 else 2 else 3`, followed by `function second()` and `function third()` (> `softLimit / 2`), collapsed into **1 chunk** (`lines 1–512`, context `"function first"`), swallowing both subsequent top-level functions.

### 2.2 Medium — Single-line statement `if` and line-wide `else if` check drop `depth` early (`lib/chunker.js:884`)
- **Issue A (line-wide `else if` guard):** `!/\belse\s+if\b/.test(codeTrim)` suppresses *every* `t > 0` `if` on any line containing `else if`, including real statement forms like `if a then foo() else if b then bar() end end`.
  - **Repro:** `depth` dropped to `0` prematurely inside `branchy()`, causing `local inner = function()` to be labeled as a top-level declaration (`"function branchy, function inner"`).
- **Issue B (missing predecessor tokens):** Statement `if` immediately after `function(...)`, `repeat`, or `;` (`function outer(cond) if cond then`, `repeat if cond then break end`, `if a then foo() end; if b then`) has `tokens[t - 1]` outside `["then", "do", "else"]`, so it is skipped and its matching `end` decrements `depth` early.
  - **Repro:** `if a then foo() end; if b then ... local inner2 = function() ... end end` dropped `depth` to `0` and split `inner2` out as its own top-level chunk (`lines 255–506`, context `"function inner2"`). `function outer(cond) if cond then` falsely labeled `inner` as top-level (`"function outer, function inner"`).

### 2.3 Medium — Incomplete continuation operator regex for multi-line `if` expressions (`lib/chunker.js:879`)
- **Code:** `const continues = /(?:[=(,{+\-*/.]|\breturn|\belse|\band|\bor|\bnot)\s*$/.test(prevCode);`
- **Issue:** Omits `<`, `>`, `%`, `^`, `#` (`==`, `~=`, `<=`, `>=`, and `..` match accidentally only because they end in `=` or `.`).
- **Repro:** `local ok = a <\n\tif b then 1 else 2` incremented `depth` to `2` with no matching `end`, swallowing `function afterLt()` into the first chunk (`lines 1–508`, context `"function lt"`).

### 2.4 Medium — Typed Luau local function assignments missed (`lib/chunker.js:785`)
- **Code:** `[/^(?:local\s+)?([A-Za-z_][\w.]*)\s*=\s*function\b/, (m) => \`function ${m[1]}\`]`
- **Issue:** Luau type annotations between the variable name and `=` prevent matching.
- **Repro:** `local typedFn: (number) -> number = function(x)` was ignored; the entire file stayed in **1 chunk** (`lines 1–507`, context `"function first"`).

### 2.5 Low — Multi-line `--[[ ... ]]` block doc comments are left in the previous chunk (`lib/chunker.js:867`)
- **Code:** `while (carry < currentLines.length && currentLines[currentLines.length - 1 - carry].trim().startsWith("--")) carry++;`
- **Issue:** The closing `]]` line does not start with `--`, so `carry` stops at `0` and detaches block doc comments from their declaration.
- **Repro:** `--[[\n  Block doc comment for second.\n]]\nfunction second()` produced chunk 2 starting at `function second()`, leaving the comment in chunk 1.

### 2.6 Low — Minor consistency & hygiene items
- `lib/chunker.js:5`: Top JSDoc language list does not mention Luau/Lua.
- `lib/chunker.js:770`: Missing section banner comment matching the surrounding chunkers (`// 4. RUBY CHUNKER`, `// 5. SHELL & POWERSHELL CHUNKER`).
- `lib/chunker.js:813,820`: Closing a long bracket `[[...]]` in `codeOnly()` does not emit a space separator (unlike quoted strings on line 826, which emit `" "`), which can glue adjacent tokens on minified code.
- `lib/chunker.js:865`: Re-joins `currentLines` and calls `Buffer.byteLength()` per declaration rather than tracking `currentBytes` incrementally (mirrors `chunkRuby`, though `chunkBraceCode` tracks incrementally).
- `tests/test_chunker.js`: Only includes a single happy-path `chunkLuau` test (plus two `detectFormat` assertions). Missing coverage for `chunkContent` dispatch, `type function`, typed `local fn: (...) -> ... = function`, nested `if` expressions, single-line `function ... if ... then`, `else if` statements, multi-line continuation operators, and block doc comments.

### Confirmed Working Correctly
- Case-insensitive format detection (`.lua`, `.luau`, `.LUA`, `.LUAU` -> `"luau"`).
- `chunkContent` dispatch returns `kind: "luau_block"`.
- Level-1+ long brackets (`[=[ ... ]=]`) and triple-dash doc comments (`---[[`).
- Generic Luau function declarations (`function Service.map<T, U>(...)`).
- `export type` and `export type function` declarations.
- `line` start/end numbering and round-trip text preservation across multi-declaration splits and comment carry.

---

## 3. Recommended Next Steps

1. Fix `if` expression vs. `if` statement tracking in `chunkLuau()` (track whether `if` is in expression context rather than checking only the previous word token, handle `then`/`do`/`else`/`function`/`repeat`/`;` properly, and avoid the line-wide `!/\belse\s+if\b/` suppression).
2. Add `<`, `>`, `%`, `^`, `#` to the `continues` operator check, and allow optional Luau type annotations in the `local name: Type = function` declaration pattern.
3. Extend doc-comment carry-back to handle multi-line `--[[ ... ]]` block comments (and emit a space when closing long brackets in `codeOnly()`).
4. Add focused regression tests in `tests/test_chunker.js` covering nested `if` expressions, single-line statement `if`, `else if` statements, multi-line `<` continuation, typed `local` function assignments, block doc comments, and `chunkContent` dispatch.
5. Update the top JSDoc list and add a section banner in `lib/chunker.js`; optionally add `.lua`/`.luau` to `lib/markdown.js` (`EXTENSION_LANG_MAP`) and `lib/store.js` (`FILE_CATEGORIES.code`) as a follow-up parity pass alongside `.rb`/`.php`/`.swift`/`.kt`/`.scala`.
