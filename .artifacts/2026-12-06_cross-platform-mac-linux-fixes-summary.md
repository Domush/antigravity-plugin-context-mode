# Implementation Summary: Cross-Platform Compatibility Fixes for macOS and Linux

## Created Files
- [lib/platform.js](file:///C:/GitHub/antigravity-plugin-context-mode/lib/platform.js)
  - `fileUriToPath()`: Converts `file://` URIs cleanly across Windows, macOS, and Linux, preserving the leading `/` on POSIX paths (`file:///Users/...`, `file:///home/...`, `file://localhost/...`), stripping the leading `/` only before Windows drive letters (`file:///C:/...`), and preserving UNC shares (`file://server/share/...`).
  - `isExecutedAsMain()`: Resolves symlinks with `fs.realpathSync` before comparing module entrypoints and restricts case-insensitive comparison to `win32`.
  - `resolveSidecarSdkCandidates()` and `loadSidecarSdk()`: Discovers Antigravity's `sidecar_sdk` dynamically across `sidecar_sdk` bare package resolution, `ANTIGRAVITY_SIDECAR_SDK_PATH`, relative plugin ancestors, and user home directories (`os.homedir()`, `HOME`, `USERPROFILE`).
  - `parsePosixPsStartTimes()` and `detectAppStartTime()`: Detects host `Antigravity` / `language_server` start times via `powershell` (`windowsHide: true`) on `win32` and via POSIX `ps ax -o lstart=,args=` (`LC_ALL=C`) on macOS and Linux, with uptime fallback.
  - `resolvePosixShell()`: Selects a verified POSIX-compatible shell on macOS/Linux (`sh`, `bash`, `zsh`, `dash`, `ksh`, `ash`, `mksh`), avoiding non-POSIX login shells (e.g., `fish`, `nushell`) and missing binaries.
- [tests/test_platform.js](file:///C:/GitHub/antigravity-plugin-context-mode/tests/test_platform.js)
  - Unit tests covering `fileUriToPath`, `cleanFilePath` with POSIX URIs, symlinked `isExecutedAsMain`, dynamic `sidecar_sdk` loading, macOS/Linux `ps` parsing in `detectAppStartTime`, and `resolvePosixShell`.

## Modified Files
- [sidecars/dashboard/server.mjs](file:///C:/GitHub/antigravity-plugin-context-mode/sidecars/dashboard/server.mjs)
  - Removed the hardcoded `file:///C:/Users/domus/.gemini/config/node_modules/sidecar_sdk/index.mjs` import and replaced it with `loadSidecarSdk({ baseDir: __dirname })`.
  - Replaced the unconditional Windows-only `powershell` `execSync` call with `detectAppStartTime()`.
- [hooks/pre-tool-use.js](file:///C:/GitHub/antigravity-plugin-context-mode/hooks/pre-tool-use.js), [hooks/session-start.js](file:///C:/GitHub/antigravity-plugin-context-mode/hooks/session-start.js), [hooks/pre-invocation.js](file:///C:/GitHub/antigravity-plugin-context-mode/hooks/pre-invocation.js)
  - Updated `cleanFilePath()` in `hooks/pre-tool-use.js` to use `fileUriToPath()` so POSIX `file:///` URIs retain their leading `/`.
  - Switched all three hooks to `isExecutedAsMain(import.meta.url, process.argv[1])` so symlinked plugin installs run properly on macOS and Linux, and added `stdin` `error` handlers.
  - Allowed bounded POSIX `tail` pipe limiters (`| tail -n <N>`, `| tail -<N>`) while continuing to deny unbounded `tail -f` and `tail -n +1`, skipped leading short flags (e.g., `cat -n`) when resolving target paths, emitted OS-appropriate limiter hints, and passed `cwd` to `resolveEffectiveMaxReadBytes` and `getMaxLineRange` in `inspectCommand`.
- [lib/executor.js](file:///C:/GitHub/antigravity-plugin-context-mode/lib/executor.js)
  - Waited on `"close"` rather than `"exit"` in `runProcess()` to prevent truncated stdout/stderr on fast-exiting commands.
  - Enabled `detached: true` on non-Windows with process-group termination (`process.kill(-child.pid, "SIGKILL")`) on timeout.
  - Added `pwsh` execution (without `-ExecutionPolicy Bypass`) on macOS/Linux, `python3` -> `python` fallback on `ENOENT`, fail-fast error for `cmd`/`bat` on non-Windows, and `resolvePosixShell()` with direct `[scriptPath, ...args]` execution for shell script files.
- [lib/cli.js](file:///C:/GitHub/antigravity-plugin-context-mode/lib/cli.js)
  - Prioritized `HOME` over `USERPROFILE` on non-Windows and set `0o755` permissions on installed `server.js` and `hooks/*.js` on non-Windows.
- [server.js](file:///C:/GitHub/antigravity-plugin-context-mode/server.js)
  - Added `rootUri` and `workspaceFolders[0].uri` fallback in MCP `initialize` when `rootPath` is omitted.
- [package.json](file:///C:/GitHub/antigravity-plugin-context-mode/package.json), [plugin.json](file:///C:/GitHub/antigravity-plugin-context-mode/plugin.json), [tests/test_executor.js](file:///C:/GitHub/antigravity-plugin-context-mode/tests/test_executor.js), [tests/test_hooks.js](file:///C:/GitHub/antigravity-plugin-context-mode/tests/test_hooks.js), [tests/test_mcp.js](file:///C:/GitHub/antigravity-plugin-context-mode/tests/test_mcp.js), [tests/test_cli.js](file:///C:/GitHub/antigravity-plugin-context-mode/tests/test_cli.js)
  - Bumped version to `2.1.1`, added cross-platform regression tests, and included `tests/test_platform.js` in `npm test`.
- [README.md](file:///C:/GitHub/antigravity-plugin-context-mode/README.md) & [CHANGELOG.md](file:///C:/GitHub/antigravity-plugin-context-mode/CHANGELOG.md)
  - Updated user documentation and added the `[2.1.1] - 2026-12-06` changelog entry for macOS and Linux support.
- Git file modes updated with `+x` for `server.js`, `hooks/pre-tool-use.js`, `hooks/session-start.js`, and `hooks/pre-invocation.js`.

## Verification
- Syntax checks (`node --check`) passed on all modified `.js` and `.mjs` files.
- Executed `npm test` (logged to [Logs/npm-test.log](file:///C:/GitHub/antigravity-plugin-context-mode/Logs/npm-test.log)): **81/81 tests passed** (`0` failed, `0` skipped).
