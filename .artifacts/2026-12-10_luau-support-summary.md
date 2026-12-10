# Luau & Lua support - summary

## Modified files
- `lib/chunker.js`: `.luau`/`.lua` map to a new `chunkLuau()` chunker that splits on top-level function and type declarations, keeps leading `--` doc comments with their declaration, and ignores strings, comments, long brackets, and Luau `if` expressions when tracking block depth.
- `hooks/pre-tool-use.js`: `.luau`/`.lua` added to the default source and known-text extension sets.
- `tests/test_chunker.js`: format detection and `chunkLuau` tests.
- `README.md`, `CHANGELOG.md`: documented the new language.
