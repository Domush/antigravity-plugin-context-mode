import os from "node:os";
import path from "node:path";
import { fileUriToPath } from "./platform.js";

/**
 * Default path patterns exempt from the active read cutoff.
 * Covers user prompt upload folders, Antigravity plugins, and skills.
 */
export const DEFAULT_EXEMPT_PATHS = Object.freeze([
  "/.user_uploaded/",
  "/user_uploaded/",
  "/.system_generated/uploads/",
  "~/.gemini/config/plugins/",
  "/.gemini/plugins/",
  "~/.gemini/config/skills/",
  "/.agents/skills/",
  "/.gemini/skills/"
]);

const DRIVE_PREFIX_RE = /^[a-zA-Z]:(?:\/|$)/;
const BARE_DRIVE_ROOT_RE = /^[a-zA-Z]:\/?$/;

/**
 * Built-in leading-slash patterns that match as directory segments anywhere in a path
 * rather than being anchored strictly to filesystem root.
 */
const SEGMENT_EXEMPT_KEYS = new Set([
  "/.user_uploaded",
  "/user_uploaded",
  "/.system_generated/uploads",
  "/.gemini/plugins",
  "/.agents/skills",
  "/.gemini/skills"
]);

/**
 * Build a canonical deduplication/comparison key for an already-normalized exempt path pattern.
 * Strips trailing slashes (except root) and lowercases on Windows.
 */
export function exemptPathDedupKey(normalized, { platform = process.platform } = {}) {
  let key = normalized;
  if (key.length > 1 && key.endsWith("/") && !BARE_DRIVE_ROOT_RE.test(key)) {
    key = key.replace(/\/+$/, "");
  }
  if (platform === "win32") {
    key = key.toLowerCase();
  }
  return key;
}

/**
 * Expand a leading '~' or '~/' / '~\' prefix to the resolved home directory.
 */
export function expandHomePrefix(filePath, { env = process.env, homeDir, platform = process.platform } = {}) {
  if (typeof filePath !== "string") return "";
  const resolvedHome = (homeDir ?? resolveHomeDir(env, platform)).trim();
  if (!resolvedHome) return filePath;
  if (filePath === "~") {
    return resolvedHome;
  }
  if (filePath.startsWith("~/") || filePath.startsWith("~\\")) {
    return resolvedHome.replace(/[\\/]+$/, "") + filePath.slice(1);
  }
  return filePath;
}

/**
 * Collapse duplicate slashes while preserving a leading double slash for UNC paths.
 */
function collapseSlashes(raw) {
  const withForward = raw.replace(/\\/g, "/");
  if (withForward.startsWith("//")) {
    return "//" + withForward.slice(2).replace(/\/{2,}/g, "/");
  }
  return withForward.replace(/\/{2,}/g, "/");
}

/**
 * Resolve the user's home directory consistently across Windows and POSIX.
 */
export function resolveHomeDir(env = process.env, platform = process.platform) {
  if (platform === "win32") {
    return (env?.USERPROFILE || env?.HOME || os.homedir() || "").trim();
  }
  return (env?.HOME || env?.USERPROFILE || os.homedir() || "").trim();
}

/**
 * Validate and normalize a single exempt path pattern.
 * Rejects empty/non-string values and overly broad root wildcards with explicit errors.
 */
export function validateExemptPathPattern(raw, { platform = process.platform } = {}) {
  if (typeof raw !== "string") {
    throw new TypeError(`Invalid exempt path pattern: expected a string, got ${typeof raw}`);
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Invalid exempt path pattern: path cannot be empty.");
  }
  if (trimmed.includes("\0")) {
    throw new Error(`Invalid exempt path pattern "${trimmed}": null bytes are not allowed.`);
  }

  let normalized = collapseSlashes(trimmed);

  // Reject overly broad root/wildcard patterns that would disable context protection
  if (
    normalized === "/" ||
    normalized === "//" ||
    normalized === "~" ||
    normalized === "~/" ||
    normalized === "*" ||
    normalized === "/**" ||
    BARE_DRIVE_ROOT_RE.test(normalized)
  ) {
    throw new Error(
      `Invalid exempt path pattern "${trimmed}": root or home wildcard patterns are not allowed because they disable context protection.`
    );
  }

  // Reject wildcard patterns (e.g. /*, ~/*, C:/*, //server/share/*)
  if (normalized.includes("*")) {
    throw new Error(
      `Invalid exempt path pattern "${trimmed}": wildcard '*' patterns are not allowed.`
    );
  }

  // Reject dot traversal segments (e.g. ./, .., ~/.., ~/.gemini/config/plugins/../../secret/)
  if (normalized.split("/").some((seg) => seg === "." || seg === "..")) {
    throw new Error(
      `Invalid exempt path pattern "${trimmed}": relative '.' or '..' traversal segments are not allowed.`
    );
  }

  // Reject bare UNC host without a share name (e.g. //server or //server/)
  if (normalized.startsWith("//")) {
    const uncParts = normalized.slice(2).split("/").filter(Boolean);
    if (uncParts.length < 2) {
      throw new Error(
        `Invalid exempt path pattern "${trimmed}": UNC path must include both host and share name.`
      );
    }
  }

  if (platform === "win32") {
    normalized = normalized.toLowerCase();
  }

  return normalized;
}

/**
 * Normalize a single exempt path pattern (validates and fails fast on invalid inputs).
 */
export function normalizeExemptPathPattern(raw, options = {}) {
  return validateExemptPathPattern(raw, options);
}

/**
 * Normalize and deduplicate a list of exempt path patterns while preserving order.
 * Accepts an array of strings, a JSON array string, or a comma-separated string.
 */
export function normalizeExemptPaths(input, { platform = process.platform } = {}) {
  let items;
  if (Array.isArray(input)) {
    items = input;
  } else if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch (err) {
        throw new Error(`Invalid exemptPaths JSON array: ${err.message}`);
      }
      if (!Array.isArray(parsed)) {
        throw new TypeError("Invalid exemptPaths JSON: expected an array of path strings.");
      }
      items = parsed;
    } else {
      items = trimmed.split(",").map((part) => part.trim()).filter(Boolean);
    }
  } else if (input === null || input === undefined) {
    return [];
  } else {
    throw new TypeError(`Invalid exemptPaths: expected an array or string, got ${typeof input}`);
  }

  const result = [];
  const seen = new Set();
  for (const raw of items) {
    const normalized = validateExemptPathPattern(raw, { platform });
    const dedupKey = exemptPathDedupKey(normalized, { platform });
    if (!seen.has(dedupKey)) {
      seen.add(dedupKey);
      result.push(normalized);
    }
  }
  return result;
}

/**
 * Canonicalize a candidate filesystem path or file:// URI for safe boundary matching.
 * Resolves '..' traversal segments so spoofing cannot escape an exempt directory.
 */
function canonicalizeCandidate(candidatePath, { homeDir, env, platform, cwd }) {
  if (typeof candidatePath !== "string") return "";
  let decoded = fileUriToPath(candidatePath).trim();
  if (!decoded || decoded.includes("\0")) return "";

  decoded = expandHomePrefix(decoded, { env, homeDir, platform });

  const pathImpl = platform === "win32" ? path.win32 : path.posix;
  const normalizedInput = platform === "win32" ? decoded.replace(/\//g, "\\") : decoded.replace(/\\/g, "/");
  const abs = pathImpl.isAbsolute(normalizedInput)
    ? pathImpl.resolve(normalizedInput)
    : pathImpl.resolve(cwd, normalizedInput);

  let canonical = collapseSlashes(abs);
  if (canonical.length > 1 && canonical.endsWith("/") && !BARE_DRIVE_ROOT_RE.test(canonical)) {
    canonical = canonical.replace(/\/+$/, "");
  }
  if (platform === "win32") {
    canonical = canonical.toLowerCase();
  }
  return canonical;
}

/**
 * Return true when a candidate path matches any configured exempt path pattern.
 * Enforces strict directory-segment boundaries to prevent prefix spoofing
 * (e.g. 'plugins-evil/' never matches 'plugins/').
 */
export function matchesExemptPath(
  candidatePath,
  patterns,
  { homeDir, env = process.env, platform = process.platform, cwd = process.cwd() } = {}
) {
  if (!candidatePath || !Array.isArray(patterns) || patterns.length === 0) {
    return false;
  }

  const candidate = canonicalizeCandidate(candidatePath, { homeDir, env, platform, cwd });
  if (!candidate) return false;

  const resolvedHomeRaw = (homeDir ?? resolveHomeDir(env, platform)).trim();
  let resolvedHome = resolvedHomeRaw ? collapseSlashes(resolvedHomeRaw).replace(/\/+$/, "") : "";
  if (platform === "win32") {
    resolvedHome = resolvedHome.toLowerCase();
  }

  for (const rawPattern of patterns) {
    const pattern = validateExemptPathPattern(rawPattern, { platform });

    // 1. Home prefix pattern (~/.gemini/config/plugins/)
    if (pattern.startsWith("~/")) {
      if (!resolvedHome) continue;
      const expanded = (resolvedHome + pattern.slice(1)).replace(/\/+$/, "");
      if (candidate === expanded || candidate.startsWith(expanded + "/")) {
        return true;
      }
      continue;
    }

    // 2. Explicit absolute drive-letter, UNC, or POSIX root-anchored prefix pattern
    const patternKey = exemptPathDedupKey(pattern, { platform });
    const isSegmentBuiltin = SEGMENT_EXEMPT_KEYS.has(patternKey.toLowerCase());
    if (DRIVE_PREFIX_RE.test(pattern) || pattern.startsWith("//") || (pattern.startsWith("/") && !isSegmentBuiltin)) {
      const prefix = pattern.replace(/\/+$/, "");
      if (candidate === prefix || candidate.startsWith(prefix + "/")) {
        return true;
      }
      continue;
    }

    // 3. Directory-segment pattern (built-in segment defaults or relative non-leading-slash patterns)
    const withoutSlashes = pattern.replace(/^\/+/, "").replace(/\/+$/, "");
    if (!withoutSlashes) continue;
    const segment = "/" + withoutSlashes;
    if (candidate === segment || candidate.includes(segment + "/") || candidate.endsWith(segment)) {
      return true;
    }
  }

  return false;
}

const DEFAULT_EXEMPT_PATH_KEYS = new Set(
  DEFAULT_EXEMPT_PATHS.map((p) => {
    const key = p.length > 1 && p.endsWith("/") ? p.replace(/\/+$/, "") : p;
    return key.toLowerCase();
  })
);

/**
 * Return true when a path pattern matches one of the immutable built-in DEFAULT_EXEMPT_PATHS.
 */
export function isDefaultExemptPath(rawPath, { platform = process.platform } = {}) {
  const normalized = validateExemptPathPattern(rawPath, { platform });
  const key = exemptPathDedupKey(normalized, { platform }).toLowerCase();
  return DEFAULT_EXEMPT_PATH_KEYS.has(key);
}

/**
 * Normalize, deduplicate, and strip any built-in DEFAULT_EXEMPT_PATHS entries from a path list.
 */
export function stripDefaultExemptPaths(paths, { platform = process.platform } = {}) {
  const normalized = normalizeExemptPaths(paths, { platform });
  return normalized.filter((p) => !DEFAULT_EXEMPT_PATH_KEYS.has(exemptPathDedupKey(p, { platform }).toLowerCase()));
}

/**
 * Merge custom exempt paths on top of the immutable built-in DEFAULT_EXEMPT_PATHS.
 */
export function withDefaultExemptPaths(paths, { platform = process.platform } = {}) {
  return [...DEFAULT_EXEMPT_PATHS, ...stripDefaultExemptPaths(paths, { platform })];
}

/**
 * Format active exempt paths into a concise human-readable summary.
 */
export function formatExemptPathSummary(paths) {
  if (!Array.isArray(paths) || paths.length === 0) {
    return "";
  }
  const hasDefault = paths.some((p) => {
    if (typeof p !== "string") return false;
    const key = p.length > 1 && p.endsWith("/") ? p.replace(/\/+$/, "") : p;
    return DEFAULT_EXEMPT_PATH_KEYS.has(key.toLowerCase());
  });
  const custom = stripDefaultExemptPaths(paths);
  const maxListed = 6;
  const formatCustomList = (list) =>
    list.length <= maxListed
      ? list.join(", ")
      : `${list.slice(0, maxListed).join(", ")}, +${list.length - maxListed} more`;

  if (hasDefault) {
    if (custom.length === 0) {
      return "built-in exempt paths (uploads, plugins & skills)";
    }
    return `built-in exempt paths (uploads, plugins & skills) + custom (${formatCustomList(custom)})`;
  }
  return `exempt paths (${formatCustomList(custom)})`;
}
