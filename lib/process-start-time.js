import path from "node:path";
import { execFileSync as defaultExecFileSync } from "node:child_process";

export const DEFAULT_COMMAND_TIMEOUT_MS = 3000;
export const DEFAULT_ETIME_TOLERANCE_MS = 3000;
export const WINDOWS_POWERSHELL_COMMAND =
  "(Get-Process -Name language_server, Antigravity | Measure-Object -Property StartTime -Minimum).Minimum.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')";

const TARGET_PROCESS_NAME_PATTERN = /^(?:antigravity|language_server(?:[._-].*)?)$/i;
const MONTHS = Object.freeze({
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11
});

// Standard POSIX C-locale ctime(3) output from `LC_ALL=C ps -p <PID> -o lstart=`
// e.g. "Sun Dec  6 16:57:51 2026" or "Mon Oct 12 09:05:03 2026"
const LSTART_PATTERN =
  /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})\b/;

// Standard POSIX `ps -p <PID> -o etime=` output: mm:ss, hh:mm:ss, or dd-hh:mm:ss
const ETIME_PATTERN = /^(?:(?:(\d+)-)?(\d{1,2}):)?(\d{1,2}):(\d{2})$/;

const LOG_PREFIX = "[context-mode sidecar]";

function formatError(err) {
  if (!err) return "unknown error";
  if (typeof err === "string") return err;
  const code = err.code ? `[${err.code}] ` : "";
  return `${code}${err.message || String(err)}`.trim();
}

function logWarn(logger, message) {
  if (logger && typeof logger.warn === "function") {
    logger.warn(`${LOG_PREFIX} ${message}`);
  }
}

function logDebug(logger, message) {
  if (logger && typeof logger.debug === "function") {
    logger.debug(`${LOG_PREFIX} ${message}`);
  }
}

function parsePositiveTimestamp(raw) {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

/**
 * Parse C-locale `ps -p <PID> -o lstart=` output into an epoch millisecond timestamp.
 * Uses regex extraction + native `Date.parse()` rather than fixed-column splitting.
 *
 * @param {string} output
 * @returns {number | null}
 */
export function parsePsLstart(output) {
  if (typeof output !== "string" || !output.trim()) return null;
  const match = output.match(LSTART_PATTERN);
  if (!match) return null;

  const monthIndex = MONTHS[match[1]];
  const day = Number.parseInt(match[2], 10);
  const hour = Number.parseInt(match[3], 10);
  const minute = Number.parseInt(match[4], 10);
  const second = Number.parseInt(match[5], 10);
  const year = Number.parseInt(match[6], 10);

  if (
    monthIndex === undefined ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }

  const normalized = match[0].replace(/\s+/g, " ");
  const ts = Date.parse(normalized);
  if (!Number.isFinite(ts) || ts <= 0) return null;

  // Guard against calendar rollover (e.g. "Feb 31" rolling into March)
  const date = new Date(ts);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== monthIndex ||
    date.getDate() !== day
  ) {
    return null;
  }

  return ts;
}

/**
 * Parse `ps -p <PID> -o etime=` output (`mm:ss`, `hh:mm:ss`, or `dd-hh:mm:ss`) into elapsed milliseconds.
 *
 * @param {string} output
 * @returns {number | null}
 */
export function parsePsEtimeToMs(output) {
  if (typeof output !== "string") return null;
  const trimmed = output.trim();
  if (!trimmed) return null;

  const match = trimmed.match(ETIME_PATTERN);
  if (!match) return null;

  const days = match[1] !== undefined ? Number.parseInt(match[1], 10) : 0;
  const hours = match[2] !== undefined ? Number.parseInt(match[2], 10) : 0;
  const minutes = Number.parseInt(match[3], 10);
  const seconds = Number.parseInt(match[4], 10);

  if (
    !Number.isSafeInteger(days) ||
    !Number.isSafeInteger(hours) ||
    !Number.isSafeInteger(minutes) ||
    !Number.isSafeInteger(seconds) ||
    minutes < 0 ||
    minutes >= 60 ||
    seconds < 0 ||
    seconds >= 60 ||
    hours < 0 ||
    (match[1] !== undefined && hours >= 24)
  ) {
    return null;
  }

  const elapsedMs = (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
  return Number.isSafeInteger(elapsedMs) && elapsedMs >= 0 ? elapsedMs : null;
}

/**
 * Parse `ps -eo pid=,comm=` output and return deduplicated PIDs matching Antigravity or language_server.
 *
 * @param {string} output
 * @returns {number[]}
 */
export function parseUnixProcessList(output) {
  if (typeof output !== "string" || !output.trim()) return [];
  const pids = new Set();

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^(\d+)\s+(.+)$/);
    if (!match) continue;

    const pid = Number.parseInt(match[1], 10);
    if (!Number.isSafeInteger(pid) || pid <= 0) continue;

    const comm = match[2].trim().replace(/\/+$/, "");
    const basename = path.posix.basename(comm);
    if (TARGET_PROCESS_NAME_PATTERN.test(basename)) {
      pids.add(pid);
    }
  }

  return Array.from(pids);
}

/**
 * Resolve a single Unix process start timestamp via `LC_ALL=C ps -p <PID> -o lstart=`
 * with automatic fallback to `ps -p <PID> -o etime=`.
 *
 * @param {number} pid
 * @param {object} [options]
 * @returns {{ startTime: number | null, source: "ps-lstart" | "ps-etime" | "unavailable", error: string | null, code?: string | null }}
 */
export function getUnixProcessStartTime(pid, options = {}) {
  const {
    execFileSync = defaultExecFileSync,
    env = process.env,
    now = Date.now,
    timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS
  } = options;

  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return { startTime: null, source: "unavailable", error: `Invalid PID: ${pid}`, code: null };
  }

  const childEnv = { ...env, LC_ALL: "C" };
  const execOpts = {
    encoding: "utf8",
    timeout: timeoutMs,
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"]
  };

  let lstartError = null;
  try {
    const lstartOut = execFileSync("ps", ["-p", String(pid), "-o", "lstart="], execOpts);
    const parsed = parsePsLstart(lstartOut);
    if (parsed !== null) {
      return { startTime: parsed, source: "ps-lstart", error: null, code: null };
    }
    lstartError = `Unparseable lstart output for PID ${pid}`;
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return { startTime: null, source: "unavailable", error: formatError(err), code: "ENOENT" };
    }
    lstartError = formatError(err);
  }

  // Fallback: compute start timestamp from `ps -p <PID> -o etime=`
  try {
    const etimeOut = execFileSync("ps", ["-p", String(pid), "-o", "etime="], execOpts);
    const elapsedMs = parsePsEtimeToMs(etimeOut);
    if (elapsedMs !== null) {
      const estimatedStart = Math.floor((now() - elapsedMs) / 1000) * 1000;
      if (Number.isFinite(estimatedStart) && estimatedStart > 0) {
        return { startTime: estimatedStart, source: "ps-etime", error: lstartError, code: null };
      }
    }
    const etimeError = `Unparseable etime output for PID ${pid}`;
    return {
      startTime: null,
      source: "unavailable",
      error: `${lstartError}; fallback failed: ${etimeError}`,
      code: null
    };
  } catch (err) {
    return {
      startTime: null,
      source: "unavailable",
      error: `${lstartError}; fallback failed: ${formatError(err)}`,
      code: err && err.code ? err.code : null
    };
  }
}

/**
 * Resolve host Antigravity start timestamp on Windows using the existing PowerShell query.
 *
 * @param {object} [options]
 * @returns {{ startTime: number | null, source: "powershell" | "unavailable", reliable: boolean, error: string | null }}
 */
export function getWindowsAppStartTime(options = {}) {
  const {
    execFileSync = defaultExecFileSync,
    timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS
  } = options;

  try {
    const out = execFileSync(
      "powershell",
      ["-NoProfile", "-Command", WINDOWS_POWERSHELL_COMMAND],
      {
        encoding: "utf8",
        timeout: timeoutMs,
        stdio: ["ignore", "pipe", "pipe"]
      }
    );
    const ts = Date.parse(String(out || "").trim());
    if (Number.isFinite(ts) && ts > 0) {
      return { startTime: ts, source: "powershell", reliable: true, error: null };
    }
    return {
      startTime: null,
      source: "unavailable",
      reliable: false,
      error: "PowerShell returned an empty or invalid StartTime"
    };
  } catch (err) {
    return {
      startTime: null,
      source: "unavailable",
      reliable: false,
      error: formatError(err)
    };
  }
}

/**
 * Cross-platform detection of the earliest running Antigravity / language_server start timestamp.
 *
 * @param {object} [options]
 * @returns {{ startTime: number | null, source: "powershell" | "ps-lstart" | "ps-etime" | "unavailable", reliable: boolean, error: string | null }}
 */
export function detectAppStartTime(options = {}) {
  const {
    platform = process.platform,
    execFileSync = defaultExecFileSync,
    env = process.env,
    now = Date.now,
    timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS,
    logger = console,
    pids = null
  } = options;

  if (platform === "win32") {
    const res = getWindowsAppStartTime({ execFileSync, timeoutMs });
    if (!res.reliable) {
      logWarn(logger, `Failed to detect Windows app start time: ${res.error}`);
    }
    return res;
  }

  if (platform === "darwin" || platform === "linux") {
    let targetPids = null;

    if (Array.isArray(pids)) {
      targetPids = pids.filter((p) => Number.isSafeInteger(p) && p > 0);
    } else {
      try {
        const listOut = execFileSync("ps", ["-eo", "pid=,comm="], {
          encoding: "utf8",
          timeout: timeoutMs,
          env: { ...env, LC_ALL: "C" },
          stdio: ["ignore", "pipe", "pipe"]
        });
        targetPids = parseUnixProcessList(listOut);
      } catch (err) {
        const error = formatError(err);
        logWarn(logger, `Failed to enumerate processes on ${platform}: ${error}`);
        return { startTime: null, source: "unavailable", reliable: false, error };
      }
    }

    if (!targetPids || targetPids.length === 0) {
      const error = "No matching Antigravity or language_server process found";
      logWarn(logger, `Unable to detect app start time on ${platform}: ${error}`);
      return { startTime: null, source: "unavailable", reliable: false, error };
    }

    let best = null;
    const errors = [];

    for (const pid of targetPids) {
      const res = getUnixProcessStartTime(pid, { execFileSync, env, now, timeoutMs });
      if (res.startTime !== null) {
        if (
          !best ||
          res.startTime < best.startTime ||
          (res.startTime === best.startTime && res.source === "ps-lstart" && best.source !== "ps-lstart")
        ) {
          best = res;
        }
      } else {
        if (res.error) errors.push(res.error);
        if (res.code === "ENOENT") break;
      }
    }

    if (best) {
      if (best.source === "ps-etime") {
        logDebug(logger, `Resolved app start time via ps etime= fallback (${best.error || "lstart unavailable"})`);
      }
      return {
        startTime: best.startTime,
        source: best.source,
        reliable: true,
        error: null
      };
    }

    const error = errors.join("; ") || "Unable to read process start time via ps";
    logWarn(logger, `Failed to detect app start time on ${platform}: ${error}`);
    return { startTime: null, source: "unavailable", reliable: false, error };
  }

  const error = `Unsupported platform: ${platform}`;
  logWarn(logger, `Unable to detect app start time: ${error}`);
  return { startTime: null, source: "unavailable", reliable: false, error };
}

/**
 * Reconcile detected host app start time with SQLite session metadata.
 * Only clears session overrides when a reliable restart transition is observed;
 * degrades safely without wiping overrides when process detection fails.
 *
 * @param {import("./store.js").ContextModeStore} store
 * @param {{ startTime: number | null, source: string, reliable: boolean, error?: string | null }} detection
 * @param {object} [options]
 * @returns {{ appStartTime: number, clearedOverrides: boolean, degraded: boolean, source: string }}
 */
export function syncAppSessionState(store, detection, options = {}) {
  const {
    now = Date.now,
    uptime = process.uptime,
    logger = console,
    etimeToleranceMs = DEFAULT_ETIME_TOLERANCE_MS
  } = options;

  const fallbackNow = () => Math.max(1, now() - Math.round(uptime() * 1000));

  let recordedTs = null;
  let recordedSource = null;
  try {
    recordedTs = parsePositiveTimestamp(store.getMeta("app_session_start_time"));
    recordedSource = store.getMeta("app_session_start_source");
  } catch (err) {
    logWarn(logger, `Failed to read persisted app session metadata: ${formatError(err)}`);
    const ts = detection && detection.reliable && detection.startTime > 0 ? detection.startTime : fallbackNow();
    return { appStartTime: ts, clearedOverrides: false, degraded: true, source: "fallback-memory" };
  }

  const isReliable = Boolean(
    detection &&
    detection.reliable &&
    Number.isFinite(detection.startTime) &&
    detection.startTime > 0
  );

  // Safe degradation: NEVER clear session overrides or overwrite recorded session start time on failure
  if (!isReliable) {
    logWarn(
      logger,
      `Process start time unavailable (${detection?.error || "unknown error"}); preserving existing session overrides.`
    );
    if (recordedTs !== null) {
      return {
        appStartTime: recordedTs,
        clearedOverrides: false,
        degraded: true,
        source: "preserved"
      };
    }
    return {
      appStartTime: fallbackNow(),
      clearedOverrides: false,
      degraded: true,
      source: "fallback-memory"
    };
  }

  const detectedTs = detection.startTime;
  const detectedSource = detection.source || "unknown";

  try {
    if (recordedTs === null) {
      store.setMeta("app_session_start_time", String(detectedTs));
      store.setMeta("app_session_start_source", detectedSource);
      return {
        appStartTime: detectedTs,
        clearedOverrides: false,
        degraded: false,
        source: detectedSource
      };
    }

    const usesEtimeTolerance = detectedSource === "ps-etime" || recordedSource === "ps-etime";
    const isSameSession =
      detectedTs === recordedTs ||
      (usesEtimeTolerance && Math.abs(detectedTs - recordedTs) <= etimeToleranceMs);

    if (isSameSession) {
      // If previously recorded via approximate etime= and now resolved with exact lstart=/powershell,
      // upgrade the stored timestamp without clearing session overrides.
      if (recordedSource === "ps-etime" && detectedSource !== "ps-etime") {
        store.setMeta("app_session_start_time", String(detectedTs));
        store.setMeta("app_session_start_source", detectedSource);
        return {
          appStartTime: detectedTs,
          clearedOverrides: false,
          degraded: false,
          source: detectedSource
        };
      }
      return {
        appStartTime: recordedTs,
        clearedOverrides: false,
        degraded: false,
        source: detectedSource
      };
    }

    // Genuine app session restart confirmed by reliable OS process start time
    store.clearSessionOverrides();
    store.setMeta("app_session_start_time", String(detectedTs));
    store.setMeta("app_session_start_source", detectedSource);
    return {
      appStartTime: detectedTs,
      clearedOverrides: true,
      degraded: false,
      source: detectedSource
    };
  } catch (err) {
    logWarn(logger, `Failed to persist app session metadata: ${formatError(err)}`);
    return {
      appStartTime: recordedTs ?? detectedTs,
      clearedOverrides: false,
      degraded: true,
      source: "preserved"
    };
  }
}
