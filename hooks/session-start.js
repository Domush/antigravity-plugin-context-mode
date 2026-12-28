#!/usr/bin/env node
import { isExecutedAsMain } from "../lib/platform.js";
import { ContextModeStore, formatExemptSummary } from "../lib/store.js";
import { resolveSharedSessionId, formatBytes } from "./pre-tool-use.js";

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
    process.stdin.on("error", () => {
      resolve(data);
    });
  });
}

export function buildStatusMessage({
  cutoff = 8192,
  exemptCategories = [],
  exemptExtensions = [],
  customExtensions = [],
  exemptPaths = [],
  isUpdate = false
} = {}) {
  const cutoffFormatted =
    cutoff === 0
      ? "Disabled (unlimited)"
      : `${formatBytes(cutoff)} (${cutoff.toLocaleString()} bytes)`;

  const exemptSummary = formatExemptSummary({
    activeCats: exemptCategories,
    customs: customExtensions,
    exemptPaths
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

  return lines.join("\n");
}

async function main() {
  const rawInput = await readStdin();
  let payload = {};
  try {
    if (rawInput && rawInput.trim()) {
      payload = JSON.parse(rawInput);
    }
  } catch (err) {
    process.stderr.write(`[context-mode session-start] Failed to parse hook payload: ${err.message}\n`);
  }

  const cwd = payload.cwd || process.cwd();
  const sessionId = resolveSharedSessionId(payload);
  let cutoff = 8192;
  let exemptCats = [];
  let exemptExts = [];
  let customExts = [];
  let exemptPaths = [];

  try {
    const store = new ContextModeStore({ cwd });
    store.clearSessionOverrides();
    store.pruneDatabase({ cwd, runVacuum: true });
    cutoff = store.getCutoff(sessionId, cwd);
    exemptCats = store.getExemptCategories(sessionId);
    exemptExts = store.getExemptExtensions(sessionId);
    customExts = store.getCustomExemptExtensions(sessionId);
    exemptPaths = store.getExemptPaths(sessionId, { cwd });

    // Save informed configuration signature for this session so PreInvocation stays in sync
    const sig = `${cutoff}:${exemptExts.slice().sort().join(",")}:${exemptPaths.slice().sort().join(",")}`;
    store.setMeta(`informed_config:session:${sessionId}`, sig);
    store.close();
  } catch (err) {
    process.stderr.write(`[context-mode session-start] Failed to read session state: ${err.message}\n`);
  }

  const message = buildStatusMessage({
    cutoff,
    exemptCategories: exemptCats,
    exemptExtensions: exemptExts,
    customExtensions: customExts,
    exemptPaths,
    isUpdate: false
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

if (isExecutedAsMain(import.meta.url, process.argv[1])) {
  main().catch(() => {
    process.stdout.write(JSON.stringify({}) + "\n");
  });
}
