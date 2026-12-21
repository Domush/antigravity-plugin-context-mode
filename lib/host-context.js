import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fileUriToPath } from "./platform.js";

const HOST_CONTEXT_DIR = "host-context";
// The hook runner adds one shell layer (cmd/sh -> host). Keep only that shell
// and its parent so shared ancestors like the terminal or IDE are never written.
const MAX_ANCESTORS = 2;
const HOST_CONTEXT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function canonicalPath(value) {
  const absolute = path.resolve(value);
  let resolved = absolute;
  try {
    resolved = fs.realpathSync.native(absolute);
  } catch {
    // A non-existent or inaccessible path is compared in its resolved form.
  }
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

const PLUGIN_ROOT_CANONICAL = canonicalPath(PLUGIN_ROOT);

function isPluginRoot(value) {
  return canonicalPath(value) === PLUGIN_ROOT_CANONICAL;
}

function positivePid(value) {
  const pid = Number(value);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}

function stateDirectory(env = process.env) {
  const override = typeof env.CONTEXT_MODE_DB_PATH === "string" ? env.CONTEXT_MODE_DB_PATH.trim() : "";
  return override ? path.dirname(path.resolve(override)) : path.join(os.homedir(), ".context-mode");
}

function hostContextDir(env = process.env) {
  return path.join(stateDirectory(env), HOST_CONTEXT_DIR);
}

/** Path of the hook-written host context record for one host process. */
export function hostContextFilePath(pid, env = process.env) {
  return path.join(hostContextDir(env), `${positivePid(pid) ?? 0}.json`);
}

function windowsAncestors(start) {
  const script = [
    `$p=Get-CimInstance Win32_Process -Filter ('ProcessId='+${start}) -ErrorAction SilentlyContinue`,
    `if($null -eq $p){ '${start}' } else { '${start},' + [int]$p.ParentProcessId }`
  ].join(";");
  const out = execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { encoding: "utf8", windowsHide: true, timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }
  );
  return String(out).trim();
}

function linuxAncestors(start) {
  const pids = [start];
  let current = start;
  for (let depth = 1; depth < MAX_ANCESTORS; depth += 1) {
    let stat;
    try {
      stat = fs.readFileSync(`/proc/${current}/stat`, "utf8");
    } catch {
      // A hidden or already-exited ancestor ends the walk; keep what we have.
      break;
    }
    const close = stat.lastIndexOf(")");
    if (close < 0) break;
    const parent = positivePid(stat.slice(close + 2).split(" ")[1]);
    if (parent === null || pids.includes(parent)) break;
    pids.push(parent);
    current = parent;
  }
  return pids.join(",");
}

function psAncestors(start) {
  const out = execFileSync("ps", ["-axo", "pid=,ppid="], {
    encoding: "utf8",
    timeout: 3000,
    stdio: ["ignore", "pipe", "ignore"]
  });
  const parents = new Map();
  for (const line of String(out).split(/\r?\n/)) {
    const [pidText, parentText] = line.trim().split(/\s+/);
    const pid = positivePid(pidText);
    const parent = positivePid(parentText);
    if (pid !== null && parent !== null) parents.set(pid, parent);
  }
  const pids = [start];
  let current = start;
  for (let depth = 1; depth < MAX_ANCESTORS; depth += 1) {
    const parent = parents.get(current);
    if (parent === undefined || pids.includes(parent)) break;
    pids.push(parent);
    current = parent;
  }
  return pids.join(",");
}

/**
 * Best-effort host-process ancestry for a hook process. The first PID is always
 * the supplied one; failures from OS process inspection return just that PID.
 */
export function ancestorPids(pid = process.ppid, platform = process.platform) {
  const start = positivePid(pid);
  if (start === null) return [];
  let text = "";
  try {
    if (platform === "win32") text = windowsAncestors(start);
    else if (platform === "linux") text = linuxAncestors(start);
    else text = psAncestors(start);
  } catch {
    text = "";
  }
  const pids = [];
  for (const part of `${start},${text}`.split(",")) {
    const candidate = positivePid(part);
    if (candidate !== null && (pids.length === 0 || candidate > 1) && !pids.includes(candidate)) {
      pids.push(candidate);
    }
    if (pids.length >= MAX_ANCESTORS) break;
  }
  return pids;
}

function workspacePath(value) {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const raw = fileUriToPath(value.trim());
  // Relative paths would resolve against the hook's cwd (the plugin folder),
  // so reject them instead of recording a fake workspace.
  if (!raw || !path.isAbsolute(raw)) return null;
  return path.resolve(raw);
}

function pidIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to another user.
    return error && error.code === "EPERM";
  }
}

function pruneHostContext(env, cutoff, keepPids) {
  try {
    const dir = hostContextDir(env);
    for (const name of fs.readdirSync(dir)) {
      if (!/^\d+\.json$/.test(name)) continue;
      const pid = Number(name.slice(0, -5));
      if (keepPids.has(pid)) continue;
      const file = path.join(dir, name);
      try {
        const stat = fs.statSync(file);
        if (stat.mtimeMs < cutoff || !pidIsAlive(pid)) fs.unlinkSync(file);
      } catch {
        // Another hook may have removed or replaced the file.
      }
    }
  } catch {
    // A missing directory or unreadable entry is not an error for a hook.
  }
}

/**
 * Save the hook-observed conversation and workspace against the hook shell and
 * its host parent. The MCP server runs as a child of that host, so it can
 * recover the active workspace and conversation even when its own cwd is the
 * plugin directory and initialize carries no session or workspace fields.
 */
export function saveHostContext(
  { sessionId, cwd, workspacePaths } = {},
  { pids, env = process.env, now = Date.now() } = {}
) {
  try {
    const normalizedSession = typeof sessionId === "string" ? sessionId.trim() : "";
    if (!normalizedSession || normalizedSession.startsWith("unscoped:")) return false;

    const candidates = [];
    for (const value of [cwd, ...(Array.isArray(workspacePaths) ? workspacePaths : [])]) {
      const workspace = workspacePath(value);
      if (workspace && !isPluginRoot(workspace) && !candidates.includes(workspace)) {
        candidates.push(workspace);
      }
    }
    const root = candidates[0];
    if (!root) return false;

    const updatedAt = Number.isFinite(now) ? now : Date.now();
    const record = JSON.stringify({
      version: 1,
      sessionId: normalizedSession,
      cwd: root,
      workspacePaths: candidates,
      updatedAt
    });
    const targets = [...new Set((pids ?? ancestorPids(process.ppid)).map(positivePid).filter(Boolean))]
      .slice(0, MAX_ANCESTORS);
    if (targets.length === 0) return false;

    const dir = hostContextDir(env);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (process.platform !== "win32") {
      try {
        fs.chmodSync(dir, 0o700);
      } catch {
        // Keep the directory's existing permissions if chmod is not allowed.
      }
    }
    pruneHostContext(env, updatedAt - HOST_CONTEXT_TTL_MS, new Set(targets));

    let wrote = false;
    for (const target of targets) {
      const file = hostContextFilePath(target, env);
      const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
      try {
        fs.writeFileSync(temp, record, { encoding: "utf8", mode: 0o600 });
        fs.renameSync(temp, file);
        wrote = true;
      } catch {
        try {
          fs.unlinkSync(temp);
        } catch {
          // The temporary file may not have been created.
        }
      }
    }
    return wrote;
  } catch {
    return false;
  }
}

/** Save the workspace and conversation that a hook payload describes, when it has both. */
export function saveHostContextForPayload(payload, sessionId, options = {}) {
  const workspace = payload?.cwd || (Array.isArray(payload?.workspacePaths)
    ? payload.workspacePaths.find((value) => typeof value === "string" && value.trim().length > 0)
    : "");
  if (!workspace) return false;
  return saveHostContext(
    { sessionId, cwd: workspace, workspacePaths: payload.workspacePaths },
    options
  );
}

/** Read and validate the hook-written host context for this MCP process's parent. */
export function readHostContext(pid = process.ppid, { env = process.env, now = Date.now() } = {}) {
  try {
    const target = positivePid(pid);
    if (target === null) return null;
    const parsed = JSON.parse(fs.readFileSync(hostContextFilePath(target, env), "utf8"));
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.sessionId !== "string" ||
      parsed.sessionId.trim().length === 0 ||
      parsed.sessionId.startsWith("unscoped:") ||
      typeof parsed.cwd !== "string" ||
      !path.isAbsolute(parsed.cwd) ||
      !Number.isFinite(parsed.updatedAt) ||
      now - parsed.updatedAt > HOST_CONTEXT_TTL_MS
    ) {
      return null;
    }
    return {
      version: 1,
      sessionId: parsed.sessionId,
      cwd: parsed.cwd,
      workspacePaths: Array.isArray(parsed.workspacePaths)
        ? parsed.workspacePaths.filter((value) => typeof value === "string" && path.isAbsolute(value))
        : [],
      updatedAt: parsed.updatedAt
    };
  } catch {
    return null;
  }
}
