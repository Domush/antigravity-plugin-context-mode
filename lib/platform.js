import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const POSIX_SHELL_NAMES = new Set(["sh", "bash", "zsh", "dash", "ksh", "ash", "mksh"]);
const DEFAULT_POSIX_SHELLS = ["/bin/sh", "/usr/bin/sh", "/bin/bash", "/usr/bin/bash"];

/**
 * Convert a file:// URI (or plain path) to a local filesystem path across Windows, macOS, and Linux.
 * Preserves leading '/' on POSIX paths, strips leading '/' only before Windows drive letters,
 * and preserves UNC host paths (//server/share/...).
 */
export function fileUriToPath(rawPath) {
  if (typeof rawPath !== "string") return "";
  let p = rawPath.trim().replace(/#L\d+(-L\d+)?$/i, "");
  if (!p) return "";

  if (!p.toLowerCase().startsWith("file://")) {
    return p;
  }

  let rest = p.slice(7);
  if (rest.toLowerCase().startsWith("localhost/")) {
    rest = rest.slice(9);
  } else if (!rest.startsWith("/")) {
    // UNC network share URI: file://server/share/path -> //server/share/path
    rest = "//" + rest;
  }

  try {
    rest = decodeURIComponent(rest);
  } catch {
    // Keep original URI-decoded fallback if malformed percent sequence
  }

  rest = rest.replace(/#L\d+(-L\d+)?$/i, "");

  // Strip leading slash before Windows drive letters (e.g. /C:/Users -> C:/Users)
  if (/^\/[A-Za-z]:(?:[\\/]|$)/.test(rest)) {
    rest = rest.slice(1);
  }

  return rest;
}

/**
 * Determine whether the current ES module was invoked directly as the main entrypoint,
 * resolving symlinks so symlinked plugin directories and npm bins match on macOS/Linux.
 */
export function isExecutedAsMain(metaUrl, argv1 = process.argv[1], platform = process.platform) {
  if (!metaUrl || !argv1 || typeof argv1 !== "string") return false;
  const resolveReal = (target) => {
    const abs = path.resolve(target);
    try {
      return fs.realpathSync.native ? fs.realpathSync.native(abs) : fs.realpathSync(abs);
    } catch {
      return abs;
    }
  };
  const modulePath = resolveReal(fileURLToPath(metaUrl));
  const entryPath = resolveReal(argv1);
  return platform === "win32"
    ? modulePath.toLowerCase() === entryPath.toLowerCase()
    : modulePath === entryPath;
}

/**
 * Compare two filesystem paths for equality after resolving symlinks when available.
 */
export function isSamePath(pathA, pathB, platform = process.platform) {
  if (!pathA || !pathB || typeof pathA !== "string" || typeof pathB !== "string") {
    return false;
  }
  const resolveReal = (target) => {
    const abs = path.resolve(target);
    try {
      return fs.realpathSync.native ? fs.realpathSync.native(abs) : fs.realpathSync(abs);
    } catch {
      return abs;
    }
  };
  const a = resolveReal(pathA);
  const b = resolveReal(pathB);
  return platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * Build ordered candidate specifiers for loading Antigravity's sidecar_sdk across platforms.
 */
export function resolveSidecarSdkCandidates({
  env = process.env,
  homedir = os.homedir(),
  baseDir = process.cwd()
} = {}) {
  const candidates = [{ type: "bare", specifier: "sidecar_sdk" }];
  const seenFiles = new Set();

  const addFileCandidate = (rawFilePath) => {
    if (!rawFilePath || typeof rawFilePath !== "string") return;
    const resolved = path.resolve(rawFilePath);
    const key = process.platform === "win32" ? resolved.toLowerCase() : resolved;
    if (seenFiles.has(key)) return;
    seenFiles.add(key);
    candidates.push({
      type: "file",
      filePath: resolved,
      specifier: pathToFileURL(resolved).href
    });
  };

  if (typeof env.ANTIGRAVITY_SIDECAR_SDK_PATH === "string" && env.ANTIGRAVITY_SIDECAR_SDK_PATH.trim()) {
    const customPath = env.ANTIGRAVITY_SIDECAR_SDK_PATH.trim();
    const target = /\.(mjs|js)$/i.test(customPath) ? customPath : path.join(customPath, "index.mjs");
    addFileCandidate(target);
  }

  // Relative to global plugin dir (~/.gemini/config/plugins/context-mode/sidecars/dashboard)
  addFileCandidate(path.resolve(baseDir, "../../../../node_modules/sidecar_sdk/index.mjs"));

  // Standard user-home plugin node_modules across Windows, macOS, and Linux
  const homes = [homedir, env.HOME, env.USERPROFILE].filter(
    (h) => typeof h === "string" && h.trim().length > 0
  );
  for (const h of homes) {
    addFileCandidate(path.join(h.trim(), ".gemini", "config", "node_modules", "sidecar_sdk", "index.mjs"));
  }

  return candidates;
}

/**
 * Load SidecarApp and Response from Antigravity's sidecar_sdk if available.
 */
export async function loadSidecarSdk(options = {}) {
  const candidates = resolveSidecarSdkCandidates(options);
  for (const candidate of candidates) {
    if (candidate.type === "file" && !fs.existsSync(candidate.filePath)) {
      continue;
    }
    try {
      const sdkModule = await import(candidate.specifier);
      if (sdkModule && sdkModule.SidecarApp) {
        return {
          SidecarApp: sdkModule.SidecarApp,
          ResponseClass: sdkModule.Response || null
        };
      }
    } catch {
      // Try next candidate
    }
  }
  return { SidecarApp: null, ResponseClass: null };
}

/**
 * Parse POSIX `ps ax -o lstart=,args=` output (under LC_ALL=C) for the earliest
 * Antigravity or language_server process start timestamp in ms.
 */
export function parsePosixPsStartTimes(psOutput) {
  if (typeof psOutput !== "string" || !psOutput.trim()) return null;
  let earliest = null;
  const lineRe = /^\s*([A-Z][a-z]{2}\s+[A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(.+?)\s*$/;
  const targetRe = /(?:^|[/\\])(?:language_server(?:_[^\s/]*)?|antigravity)(?:\s|$)/i;

  for (const line of psOutput.split(/\r?\n/)) {
    const match = line.match(lineRe);
    if (!match) continue;
    const [, dateStr, cmd] = match;
    if (/^\s*ps\b/i.test(cmd) || cmd.includes("lstart=,args=") || cmd.includes("sidecars/dashboard/server.mjs")) {
      continue;
    }
    if (!targetRe.test(cmd)) continue;
    const ts = new Date(dateStr).getTime();
    if (Number.isFinite(ts) && ts > 0 && (earliest === null || ts < earliest)) {
      earliest = ts;
    }
  }
  return earliest;
}

/**
 * Detect the Antigravity host app start time across Windows, macOS, and Linux,
 * falling back to the current process start time if detection is unavailable.
 */
export function detectAppStartTime({
  platform = process.platform,
  execFn = execSync,
  uptimeSeconds = process.uptime(),
  now = Date.now()
} = {}) {
  try {
    if (platform === "win32") {
      const out = execFn(
        'powershell -NoProfile -Command "(Get-Process -Name language_server, Antigravity | Measure-Object -Property StartTime -Minimum).Minimum.ToUniversalTime().ToString(\'yyyy-MM-ddTHH:mm:ss.fffZ\')"',
        { encoding: "utf8", timeout: 3000, windowsHide: true }
      );
      const ts = new Date(String(out || "").trim()).getTime();
      if (!Number.isNaN(ts) && ts > 0) return ts;
    } else {
      const out = execFn("ps ax -o lstart=,args=", {
        encoding: "utf8",
        timeout: 3000,
        env: { ...process.env, LC_ALL: "C" }
      });
      const ts = parsePosixPsStartTimes(out);
      if (ts !== null) return ts;
    }
  } catch {
    // Ignore process inspection failure and fall back to process uptime
  }
  return now - Math.round(uptimeSeconds * 1000);
}

/**
 * Resolve a POSIX-compatible shell binary on macOS and Linux.
 * Avoids non-POSIX login shells (such as fish, nushell, tcsh) and non-existent paths.
 */
export function resolvePosixShell(env = process.env, existsFn = fs.existsSync) {
  const rawShell = typeof env?.SHELL === "string" ? env.SHELL.trim() : "";
  if (rawShell) {
    const base = path.posix.basename(rawShell).toLowerCase();
    if (POSIX_SHELL_NAMES.has(base) && existsFn(rawShell)) {
      return rawShell;
    }
  }
  for (const candidate of DEFAULT_POSIX_SHELLS) {
    if (existsFn(candidate)) {
      return candidate;
    }
  }
  return "/bin/sh";
}
