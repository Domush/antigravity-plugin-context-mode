# PR #5 Fixes & Release v2.2.0 Summary

- **Repository:** `Domush/antigravity-plugin-context-mode`
- **PR:** https://github.com/Domush/antigravity-plugin-context-mode/pull/5
- **Branch:** `pr-5-luau-support` (merged into `main`)
- **Version:** `2.2.0`
- **Review Reference:** `.artifacts/2026-12-23_lua-pr5-review.md`
- **Test Log:** `Logs/pr5-v220-test.log`

## Modified Files

- `lib/chunker.js`
  - Replaced word-only `if` heuristic and line-wide `!/\belse\s+if\b/` guard with a unified `blockStack` (`fn`, `do`, `repeat`, `if_stmt`, `if_expr`) and punctuation-aware tokenizer (`TOKEN_RE`) preserving `prevTok` and `prevWasExprIfBranch` across lines.
  - Added full expression-continuation token set (`EXPR_CONTINUE_TOKENS`) including `<`, `>`, `<=`, `>=`, `==`, `~=`, `%`, `^`, `#`, `..`, `//`, `::`, `while`, `until`, `elseif`, and `if`.
  - Handled nested Luau `if` expressions, chained `else if` expressions and statements, single-line statement `if` after `function(...)`/`repeat`/`;`, and `if` expressions returning function literals.
  - Skipped keyword depth tracking on field/method accesses (`.` and `:`, e.g., `t.end`, `t.function`).
  - Updated `DECL_PATTERNS` to match typed Luau local function assignments (`local name: Type = function`).
  - Added `countLeadingCommentLines()` to carry back both `--` line comments and multi-line `--[=[ ... ]=]` block doc comments without carrying unrelated long strings.
  - Emitted a space separator when closing long brackets in `codeOnly()`.
  - Tracked `currentBytes` incrementally instead of re-joining `currentLines` per declaration.
  - Updated top JSDoc language list and added `// 4b. LUAU / LUA CHUNKER` banner.
- `lib/markdown.js`
  - Added `.lua`, `.luau`, `.rb`, `.rake`, `.php`, `.phtml`, `.swift`, `.kt`, `.kts`, `.scala`, and `.csx` to `EXTENSION_LANG_MAP`.
- `lib/store.js`
  - Added `.kt`, `.kts`, `.scala`, `.swift`, `.rb`, `.php`, `.lua`, `.luau`, and `.csx` to `FILE_CATEGORIES.code.extensions`.
- `tests/test_chunker.js`, `tests/test_format.js`, `tests/test_store.js`
  - Added regression coverage for Luau `if`/continuation/typed-local/block-comment/field-access edge cases, fenced language inference, and Source Code category inclusion.
- `package.json`, `plugin.json`, `CHANGELOG.md`
  - Bumped version to `2.2.0` and updated changelog entry under `## [2.2.0] - 2026-12-23`.

## Verification

- `node --check` passed on `lib/chunker.js`, `lib/markdown.js`, `lib/store.js`, `tests/test_chunker.js`, `tests/test_format.js`, and `tests/test_store.js`.
- `npm test` (isolated temp `HOME`/`USERPROFILE` and unset `ANTIGRAVITY_CONVERSATION_ID` / `ANTIGRAVITY_ROOT_CONVERSATION_ID`): **83 passed, 0 failed** (`Logs/pr5-v220-test.log`).
