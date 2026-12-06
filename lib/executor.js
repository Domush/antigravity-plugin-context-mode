import { spawn } from "node:child_process";
import path from "node:path";
import { resolvePosixShell } from "./platform.js";

export const DEFAULT_TIMEOUT_MS = 30000; // 30s timeout

/** Run a process and capture stdout / stderr with time and byte bounding */
export function runProcess({
  cmd,
  args = [],
  cwd,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxBytes = 10 * 1024 * 1024,
  env = process.env,
  stdinData = null
}) {
  return new Promise((resolve) => {
    const stdoutBuffer = [];
    const stderrBuffer = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let finished = false;

    const child = spawn(cmd, args, {
      cwd: cwd || process.cwd(),
      env: { ...process.env, ...env },
      detached: process.platform !== "win32",
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (process.platform === "win32") {
          spawn("taskkill", ["/F", "/T", "/PID", String(child.pid)], { windowsHide: true });
        } else {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            child.kill("SIGKILL");
          }
        }
      } catch {
        // kill failed
      }
    }, timeoutMs);

    if (stdinData && child.stdin) {
      try {
        child.stdin.end(stdinData);
      } catch {
        // ignore
      }
    } else if (child.stdin) {
      try {
        child.stdin.end();
      } catch {
        // ignore
      }
    }

    child.stdout.on("data", (chunk) => {
      stdoutBytes += chunk.byteLength;
      if (stdoutBytes <= maxBytes) {
        stdoutBuffer.push(chunk);
      }
    });

    child.stderr.on("data", (chunk) => {
      stderrBytes += chunk.byteLength;
      if (stderrBytes <= maxBytes) {
        stderrBuffer.push(chunk);
      }
    });

    const onFinish = (exitCode, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);

      const stdout = Buffer.concat(stdoutBuffer).toString("utf8");
      const stderr = Buffer.concat(stderrBuffer).toString("utf8");
      const rawBytes = stdoutBytes + stderrBytes;

      resolve({
        ok: exitCode === 0 && !timedOut,
        exitCode: timedOut ? 124 : (exitCode ?? (signal ? 1 : 0)),
        signal,
        timedOut,
        stdout,
        stderr,
        rawBytes
      });
    };

    child.on("error", (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({
        ok: false,
        exitCode: 1,
        signal: null,
        timedOut: false,
        errorCode: err && err.code ? err.code : null,
        stdout: "",
        stderr: String(err && err.message ? err.message : err),
        rawBytes: 0
      });
    });

    child.on("close", (code, sig) => onFinish(code, sig));
  });
}

/** Execute code in specified runtime (nodejs, python, shell, pwsh, cmd) */
export async function executeCode({
  language = "shell",
  code = "",
  file = "",
  args = [],
  cwd,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  env = {}
}) {
  const normLang = String(language || "shell").toLowerCase().trim();
  const workdir = cwd || process.cwd();

  // 1. Node.js
  if (normLang === "nodejs" || normLang === "node" || normLang === "javascript" || normLang === "js") {
    if (file) {
      const scriptPath = path.isAbsolute(file) ? file : path.resolve(workdir, file);
      return runProcess({
        cmd: process.execPath,
        args: [scriptPath, ...args],
        cwd: workdir,
        timeoutMs,
        env
      });
    }
    return runProcess({
      cmd: process.execPath,
      args: ["-e", code, "--", ...args],
      cwd: workdir,
      timeoutMs,
      env
    });
  }

  // 2. Python
  if (normLang === "python" || normLang === "python3" || normLang === "py") {
    const pythonArgs = file
      ? [path.isAbsolute(file) ? file : path.resolve(workdir, file), ...args]
      : ["-c", code, ...args];

    const primaryBin = process.platform === "win32" ? "python" : "python3";
    const first = await runProcess({
      cmd: primaryBin,
      args: pythonArgs,
      cwd: workdir,
      timeoutMs,
      env
    });

    if (process.platform !== "win32" && first.errorCode === "ENOENT") {
      return runProcess({
        cmd: "python",
        args: pythonArgs,
        cwd: workdir,
        timeoutMs,
        env
      });
    }
    return first;
  }

  // 3. PowerShell
  if (normLang === "pwsh" || normLang === "powershell") {
    const isWin = process.platform === "win32";
    const bin = isWin ? "powershell.exe" : "pwsh";
    const baseArgs = isWin
      ? ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"]
      : ["-NoProfile", "-NonInteractive"];

    if (file) {
      const scriptPath = path.isAbsolute(file) ? file : path.resolve(workdir, file);
      return runProcess({
        cmd: bin,
        args: [...baseArgs, "-File", scriptPath, ...args],
        cwd: workdir,
        timeoutMs,
        env
      });
    }
    return runProcess({
      cmd: bin,
      args: [...baseArgs, "-Command", code],
      cwd: workdir,
      timeoutMs,
      env
    });
  }

  // 4. Windows CMD
  if (normLang === "cmd" || normLang === "bat") {
    if (process.platform !== "win32") {
      return {
        ok: false,
        exitCode: 1,
        signal: null,
        timedOut: false,
        stdout: "",
        stderr: `Language '${normLang}' is only supported on Windows.`,
        rawBytes: 0
      };
    }
    return runProcess({
      cmd: "cmd.exe",
      args: ["/d", "/s", "/c", code || (file ? `call "${file}"` : "")],
      cwd: workdir,
      timeoutMs,
      env
    });
  }

  // 5. Default Shell
  if (process.platform === "win32") {
    return runProcess({
      cmd: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", code || (file ? `& "${file}"` : "")],
      cwd: workdir,
      timeoutMs,
      env
    });
  }

  const shell = resolvePosixShell(env);
  if (!code && file) {
    const scriptPath = path.isAbsolute(file) ? file : path.resolve(workdir, file);
    return runProcess({
      cmd: shell,
      args: [scriptPath, ...args],
      cwd: workdir,
      timeoutMs,
      env
    });
  }
  return runProcess({
    cmd: shell,
    args: ["-c", code],
    cwd: workdir,
    timeoutMs,
    env
  });
}
