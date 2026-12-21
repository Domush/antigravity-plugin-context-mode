import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ancestorPids,
  hostContextFilePath,
  readHostContext,
  saveHostContext,
  saveHostContextForPayload
} from "../lib/host-context.js";

const PLUGIN_ROOT = fileURLToPath(new URL("../", import.meta.url));

test("Host context - process ancestry is bounded to the hook shell and its host parent", () => {
  const chain = ancestorPids(process.pid);
  assert.equal(chain[0], process.pid);
  assert.ok(chain.length >= 1 && chain.length <= 2, chain.join(","));
});

test("Host context - stores a validated record per host PID under the state directory", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-host-context-"));
  const workDir = path.join(tmpDir, "workspace");
  const env = { ...process.env, CONTEXT_MODE_DB_PATH: path.join(tmpDir, "state", "context.db") };
  const now = Date.now();
  fs.mkdirSync(workDir, { recursive: true });

  try {
    assert.equal(
      saveHostContext(
        { sessionId: "  host-conversation  ", cwd: workDir, workspacePaths: [workDir, "", workDir] },
        { pids: [101, 202], env, now }
      ),
      true
    );

    assert.ok(hostContextFilePath(202, env).startsWith(path.join(tmpDir, "state", "host-context")));
    assert.deepEqual(readHostContext(202, { env, now }), {
      version: 1,
      sessionId: "host-conversation",
      cwd: path.resolve(workDir),
      workspacePaths: [path.resolve(workDir)],
      updatedAt: now
    });
    assert.equal(readHostContext(999, { env, now }), null);
    assert.equal(readHostContext(202, { env, now: now + 8 * 24 * 60 * 60 * 1000 }), null);

    // Incomplete and malformed records must not break the MCP server.
    fs.writeFileSync(hostContextFilePath(101, env), JSON.stringify({ sessionId: "only-an-id" }));
    assert.equal(readHostContext(101, { env, now }), null);
    fs.writeFileSync(hostContextFilePath(101, env), "{broken");
    assert.equal(readHostContext(101, { env, now }), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Host context - falls back to workspacePaths and rejects synthetic or incomplete records", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-host-context-"));
  const workDir = path.join(tmpDir, "workspace");
  const env = { ...process.env, CONTEXT_MODE_DB_PATH: path.join(tmpDir, "context.db") };
  const now = Date.now();
  fs.mkdirSync(workDir, { recursive: true });

  try {
    assert.equal(
      saveHostContext(
        { sessionId: "host-conversation-2", workspacePaths: [workDir] },
        { pids: [303], env, now }
      ),
      true
    );
    assert.equal(readHostContext(303, { env, now }).cwd, path.resolve(workDir));

    // A plugin directory passed as cwd must not block a valid workspacePaths fallback.
    assert.equal(
      saveHostContext(
        { sessionId: "host-conversation-3", cwd: PLUGIN_ROOT, workspacePaths: [workDir] },
        { pids: [606], env, now }
      ),
      true
    );
    assert.equal(readHostContext(606, { env, now }).cwd, path.resolve(workDir));
    assert.equal(
      saveHostContext(
        { sessionId: "host-conversation-4", cwd: "relative/workspace" },
        { pids: [707], env, now }
      ),
      false
    );
    assert.equal(readHostContext(707, { env, now }), null);
    assert.equal(saveHostContextForPayload({}, "host-conversation-5", { env }), false);
    assert.equal(
      saveHostContextForPayload(
        { cwd: workDir, workspacePaths: [workDir] },
        "host-conversation-5",
        { env, now }
      ),
      true
    );
    assert.equal(readHostContext(process.ppid, { env, now })?.cwd, path.resolve(workDir));

    assert.equal(
      saveHostContext(
        { sessionId: "unscoped:1234567890ab", cwd: workDir },
        { pids: [404], env }
      ),
      false
    );
    assert.equal(readHostContext(404, { env, now }), null);
    assert.equal(saveHostContext({ sessionId: "host-conversation-3" }, { pids: [505], env }), false);
    assert.equal(readHostContext(505, { env, now }), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
