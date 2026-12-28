#!/usr/bin/env node
import { isExecutedAsMain } from "../lib/platform.js";
import { ContextModeStore } from "../lib/store.js";
import { resolveSharedSessionId } from "./pre-tool-use.js";
import { buildStatusMessage } from "./session-start.js";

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

async function main() {
  const rawInput = await readStdin();
  let payload = {};
  try {
    if (rawInput && rawInput.trim()) {
      payload = JSON.parse(rawInput);
    }
  } catch (err) {
    process.stderr.write(`[context-mode pre-invocation] Failed to parse hook payload: ${err.message}\n`);
  }

  const cwd = payload.cwd || process.cwd();
  const sessionId = resolveSharedSessionId(payload);

  try {
    const store = new ContextModeStore({ cwd });
    const cutoff = store.getCutoff(sessionId, cwd);
    const exemptCats = store.getExemptCategories(sessionId);
    const exemptExts = store.getExemptExtensions(sessionId);
    const customExts = store.getCustomExemptExtensions(sessionId);
    const exemptPaths = store.getExemptPaths(sessionId, { cwd });

    const sig = `${cutoff}:${exemptExts.slice().sort().join(",")}:${exemptPaths.slice().sort().join(",")}`;
    const lastInformed = store.getMeta(`informed_config:session:${sessionId}`);

    if (lastInformed !== sig) {
      store.setMeta(`informed_config:session:${sessionId}`, sig);
      store.close();

      const message = buildStatusMessage({
        cutoff,
        exemptCategories: exemptCats,
        exemptExtensions: exemptExts,
        customExtensions: customExts,
        exemptPaths,
        isUpdate: Boolean(lastInformed)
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
      return;
    }

    store.close();
  } catch (err) {
    process.stderr.write(`[context-mode pre-invocation] Failed to check session config: ${err.message}\n`);
  }

  process.stdout.write(JSON.stringify({}) + "\n");
}

if (isExecutedAsMain(import.meta.url, process.argv[1])) {
  main().catch(() => {
    process.stdout.write(JSON.stringify({}) + "\n");
  });
}
