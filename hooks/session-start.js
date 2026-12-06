#!/usr/bin/env node
import { ContextModeStore, buildStorageDiagnosticHint, formatExemptSummary } from "../lib/store.js";
import { resolveSharedSessionId, formatBytes, getMaxLineRange, isMainEntrypoint } from "./pre-tool-use.js";

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => {
      resolve(data);
    });
  });
}

export function buildStatusMessage({
  cutoff = 8192,
  exemptCategories = [],
  exemptExtensions = [],
  customExtensions = [],
  isUpdate = false,
  warning = null
} = {}) {
  const cutoffFormatted =
    cutoff === 0
      ? "Disabled (unlimited)"
      : `${formatBytes(cutoff)} (${cutoff.toLocaleString()} bytes)`;

  const exemptSummary = formatExemptSummary({
    activeCats: exemptCategories,
    customs: customExtensions
  });

  const header = isUpdate
    ? "[context-mode config update]"
    : "[context-mode active]";

  const lines = [
    header,
    `• Read cutoff: ${cutoffFormatted}`,
    `• Exempt file types: ${exemptSummary || "None"}`,
    `• Search tip: ctx_search defaults to pre-indexed content in the active project; pass path (e.g. "." or ["src", "lib"]) to auto-index unindexed files on disk`
  ];

  if (warning) {
    lines.push(`• Warning: ${warning}`);
  }

  return lines.join("\n");
}

async function main() {
  const rawInput = await readStdin();
  let payload = {};
  try {
    if (rawInput && rawInput.trim()) {
      payload = JSON.parse(rawInput);
    }
  } catch (parseErr) {
    process.stderr.write(`[context-mode session-start] Failed to parse hook stdin JSON: ${parseErr?.message || String(parseErr)}\n`);
  }

  const cwd = payload.cwd || process.cwd();
  const sessionId = resolveSharedSessionId(payload);
  let cutoff = 8192;
  let exemptCats = [];
  let exemptExts = [];
  let customExts = [];
  let storageWarning = null;

  let store = null;
  try {
    store = new ContextModeStore({ cwd });
    store.clearSessionOverrides();
    store.pruneDatabase({ cwd, runVacuum: true });
    cutoff = store.getCutoff(sessionId, cwd);
    exemptCats = store.getExemptCategories(sessionId);
    exemptExts = store.getExemptExtensions(sessionId);
    customExts = store.getCustomExemptExtensions(sessionId);

    // Save informed configuration signature for this session so PreInvocation stays in sync
    const sig = `${cutoff}:${exemptExts.slice().sort().join(",")}`;
    store.setMeta(`informed_config:session:${sessionId}`, sig);
  } catch (err) {
    const codeTag = err?.code ? ` (${err.code})` : "";
    const msg = err?.message || String(err);
    const hint = buildStorageDiagnosticHint(err, store?.dbPath || "");
    storageWarning = `Storage unavailable${codeTag}: ${msg}${hint ? ` — ${hint}` : ""}`;
    process.stderr.write(`[context-mode session-start] ${storageWarning}\n`);
  } finally {
    if (store) {
      store.close();
    }
  }

  const message = buildStatusMessage({
    cutoff,
    exemptCategories: exemptCats,
    exemptExtensions: exemptExts,
    customExtensions: customExts,
    isUpdate: false,
    warning: storageWarning
  });

  const response = {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: message
        }
      }
    ]
  };

  process.stdout.write(JSON.stringify(response) + "\n");
}

const isMain = isMainEntrypoint(import.meta.url);

if (isMain) {
  main().catch((err) => {
    process.stderr.write(
      `[context-mode session-start] Unexpected hook error in Node ${process.version} (${process.execPath}): ${err?.message || String(err)}\n`
    );
    process.stdout.write(JSON.stringify({}) + "\n");
  });
}
