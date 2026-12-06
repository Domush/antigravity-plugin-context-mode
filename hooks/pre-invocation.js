#!/usr/bin/env node
import { ContextModeStore, buildStorageDiagnosticHint } from "../lib/store.js";
import { resolveSharedSessionId, isMainEntrypoint } from "./pre-tool-use.js";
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
  });
}

async function main() {
  const rawInput = await readStdin();
  let payload = {};
  try {
    if (rawInput && rawInput.trim()) {
      payload = JSON.parse(rawInput);
    }
  } catch (parseErr) {
    process.stderr.write(`[context-mode pre-invocation] Failed to parse hook stdin JSON: ${parseErr?.message || String(parseErr)}\n`);
  }

  const cwd = payload.cwd || process.cwd();
  const sessionId = resolveSharedSessionId(payload);

  let store = null;
  try {
    store = new ContextModeStore({ cwd });
    const cutoff = store.getCutoff(sessionId, cwd);
    const exemptCats = store.getExemptCategories(sessionId);
    const exemptExts = store.getExemptExtensions(sessionId);
    const customExts = store.getCustomExemptExtensions(sessionId);

    const sig = `${cutoff}:${exemptExts.slice().sort().join(",")}`;
    const lastInformed = store.getMeta(`informed_config:session:${sessionId}`);

    if (lastInformed !== sig) {
      store.setMeta(`informed_config:session:${sessionId}`, sig);

      const message = buildStatusMessage({
        cutoff,
        exemptCategories: exemptCats,
        exemptExtensions: exemptExts,
        customExtensions: customExts,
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
  } catch (err) {
    const codeTag = err?.code ? ` (${err.code})` : "";
    const hint = buildStorageDiagnosticHint(err, store?.dbPath || "");
    process.stderr.write(
      `[context-mode pre-invocation] Storage error${codeTag}: ${err?.message || String(err)}${hint ? ` — ${hint}` : ""}\n`
    );
  } finally {
    if (store) {
      store.close();
    }
  }

  process.stdout.write(JSON.stringify({}) + "\n");
}

const isMain = isMainEntrypoint(import.meta.url);

if (isMain) {
  main().catch((err) => {
    process.stderr.write(
      `[context-mode pre-invocation] Unexpected hook error in Node ${process.version} (${process.execPath}): ${err?.message || String(err)}\n`
    );
    process.stdout.write(JSON.stringify({}) + "\n");
  });
}
