# Plan: Cross-Platform Compatibility Fixes for macOS and Linux

## Goal
Resolve all macOS and Linux compatibility defects across the Context Mode dashboard sidecar, lifecycle hooks, sandboxed executor, MCP server, and CLI installer while preserving full Windows support and zero runtime dependencies.

## Identified Issues & Implementation Steps

### 1. Create Shared Cross-Platform Helper Module (`lib/platform.js`)
- `fileUriToPath(rawPath)`: Correctly convert `file://` URIs across Windows, macOS, and Linux:
  - Preserve leading `/` for POSIX URIs (`file:///Users/alice/foo` -> `/Users/alice/foo`, `file://localhost/home/alice/foo` -> `/home/alice/foo`).
  - Strip leading slash only for Windows drive URIs (`file:///C:/foo` -> `C:/foo`).
  - Preserve UNC paths (`file://server/share/foo` -> `//server/share/foo`).
  - Decode percent-encoded characters safely and strip `#L...` line anchors.
- `isExecutedAsMain(metaUrl, argv1)`: Resolve symlinks via `fs.realpathSync` (with `path.resolve` fallback) so symlinked plugin directories or `npx` bins execute properly on macOS/Linux, and gate `.toLowerCase()` strictly on `process.platform === "win32"`.
- `resolveSidecarSdkCandidates({ env, homedir, baseDir })`: Replace the hardcoded `file:///C:/Users/domus/.gemini/config/node_modules/sidecar_sdk/index.mjs` import with portable candidate resolution (`sidecar_sdk`, `ANTIGRAVITY_SIDECAR_SDK_PATH`, relative `~/.gemini/config/node_modules/sidecar_sdk/index.mjs`, and `os.homedir()` / `HOME` / `USERPROFILE` paths via `pathToFileURL`).
- `detectAppStartTime({ platform, execFn, uptimeSeconds })`: Use `powershell` (with `windowsHide: true`) only on `win32`; on `darwin`/`linux`, inspect running `language_server` / `Antigravity` processes via POSIX `ps ax -o lstart=,args=` with `LC_ALL=C`, falling back to `process.uptime()`.
- `resolvePosixShell(env)`: Validate `env.SHELL` against POSIX-compatible shells (`sh`, `bash`, `zsh`, `dash`, `ksh`, `ash`, `mksh`) that exist on disk, falling back to `/bin/sh` so non-POSIX login shells (e.g. `fish`, `nushell`) do not break `ctx_execute` / `ctx_batch`.

### 2. Fix Sidecar Dashboard (`sidecars/dashboard/server.mjs`)
- Remove the hardcoded `C:/Users/domus/...` `sidecar_sdk` import and use `resolveSidecarSdkCandidates`.
- Replace the unconditional `powershell` `execSync` call with `detectAppStartTime()`.

### 3. Fix Lifecycle Hooks (`hooks/pre-tool-use.js`, `hooks/session-start.js`, `hooks/pre-invocation.js`)
- Update `cleanFilePath()` in `hooks/pre-tool-use.js` to use `fileUriToPath()` so `file:///...` URIs on macOS/Linux retain their leading `/`.
- Replace direct `isMain` path comparisons in all three hooks with `isExecutedAsMain(import.meta.url, process.argv[1])`.
- Handle `stdin` `error` events in `readStdin()`.
- In `hooks/pre-tool-use.js`:
  - Support bounded `tail` pipe limiters (`| tail -n <N>`, `| tail -<N>`) in `BOUNDED_PIPE_LIMITER_RE` alongside `head`, `more`, and `Select-Object`.
  - Allow leading short flags (e.g., `cat -n file.txt`) when extracting the target file argument in `inspectCommand`.
  - Emit platform-appropriate limiter examples in denial reasons (`| head -n <lines>` on POSIX, `-Head <lines>` / `Select-Object` on Windows).
  - Pass `cwd` to `resolveEffectiveMaxReadBytes` and `getMaxLineRange` inside `inspectCommand`.

### 4. Fix Sandboxed Executor (`lib/executor.js`)
- Wait for child `"close"` rather than `"exit"` in `runProcess()` so buffered `stdout`/`stderr` on fast POSIX commands is never truncated.
- On non-Windows, spawn with `detached: true` and kill the entire process group (`process.kill(-child.pid, "SIGKILL")`) on timeout to avoid orphaned subprocesses holding pipes open.
- Use `pwsh` (without `-ExecutionPolicy Bypass`) for PowerShell on macOS/Linux.
- Fail fast with an explicit diagnostic when `cmd`/`bat` is requested on non-Windows.
- Fall back from `python3` to `python` on `ENOENT` on non-Windows.
- Use `resolvePosixShell()` and direct `[scriptPath, ...args]` execution for shell script files on non-Windows.

### 5. Fix MCP Server & CLI Installer (`server.js`, `lib/cli.js`)
- In `server.js` `initialize`: fall back to `params.rootUri` or `params.workspaceFolders[0].uri` (via `fileUriToPath`) when `params.rootPath` is omitted.
- In `lib/cli.js`: prefer `HOME` before `USERPROFILE` on non-Windows, and `chmodSync(..., 0o755)` on installed `server.js` and `hooks/*.js` on non-Windows. Set executable git index mode (`+x`) on `server.js` and `hooks/*.js`.

### 6. Edge Cases & Verification
- Edge cases: `file://localhost/...`, `file://host/share/...` (UNC), percent-encoded spaces (`%20`), non-POSIX `$SHELL` like `/usr/bin/fish`, missing `python3` fallback to `python`, symlinked hook scripts, `sidecar_sdk` discovery when installed in workspace vs global plugins dir.
- Verification: Add targeted cross-platform unit and integration tests covering `lib/platform.js`, `cleanFilePath`, symlinked hook execution, `lib/executor.js`, `sidecars/dashboard/server.mjs`, and `server.js` `rootUri` initialization; run `npm test` and write full logs to `Logs/npm-test.log`.
