import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { saveHostContext } from "../lib/host-context.js";

async function withMcpServer(fn, { dir: reuseDir, keepDir = false } = {}) {
  const tmpDir = reuseDir ?? fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-mcp-"));
  const tmpDbPath = path.join(tmpDir, "mcp-test.db");
  const serverPath = path.resolve("server.js");
  const childEnv = { ...process.env, CONTEXT_MODE_DB_PATH: tmpDbPath };
  delete childEnv.ANTIGRAVITY_ROOT_CONVERSATION_ID;
  delete childEnv.ANTIGRAVITY_PARENT_CONVERSATION_ID;
  delete childEnv.ANTIGRAVITY_CONVERSATION_ID;
  delete childEnv.CONVERSATION_ID;
  const child = spawn(process.execPath, [serverPath], {
    stdio: ["pipe", "pipe", "pipe"],
    env: childEnv
  });

  const rl = readline.createInterface({
    input: child.stdout,
    terminal: false
  });

  const stderrChunks = [];
  child.stderr.on("data", (chunk) => {
    stderrChunks.push(chunk.toString("utf8"));
  });

  const queuedResponses = [];
  const waiters = [];
  let parseError = null;

  function flushWaiters() {
    for (let i = 0; i < waiters.length; i += 1) {
      const waiter = waiters[i];
      if (parseError) {
        waiters.splice(i, 1);
        i -= 1;
        clearTimeout(waiter.timer);
        waiter.reject(parseError);
        continue;
      }
      const matchIdx = queuedResponses.findIndex((r) => r.id === waiter.id);
      if (matchIdx !== -1) {
        const [match] = queuedResponses.splice(matchIdx, 1);
        waiters.splice(i, 1);
        i -= 1;
        clearTimeout(waiter.timer);
        waiter.resolve(match);
      }
    }
  }

  rl.on("line", (line) => {
    if (line.trim()) {
      try {
        queuedResponses.push(JSON.parse(line));
      } catch (err) {
        parseError = new Error(`Malformed JSON on server stdout: ${line} (${err.message})`);
      }
      flushWaiters();
    }
  });

  function sendRaw(rawLine) {
    child.stdin.write(rawLine + "\n");
  }

  function send(msg) {
    sendRaw(JSON.stringify(msg));
  }

  function waitForResponse(id, timeoutMs = 5000) {
    if (parseError) {
      return Promise.reject(parseError);
    }
    const existingIdx = queuedResponses.findIndex((r) => r.id === id);
    if (existingIdx !== -1) {
      const [match] = queuedResponses.splice(existingIdx, 1);
      return Promise.resolve(match);
    }
    return new Promise((resolve, reject) => {
      const entry = { id, resolve, reject, timer: null };
      entry.timer = setTimeout(() => {
        const idx = waiters.indexOf(entry);
        if (idx !== -1) waiters.splice(idx, 1);
        const stderrText = stderrChunks.join("").trim();
        reject(
          new Error(
            `Timed out waiting for response id ${String(id)}${stderrText ? ` (stderr: ${stderrText})` : ""}`
          )
        );
      }, timeoutMs);
      waiters.push(entry);
    });
  }

  try {
    await fn({ tmpDir, send, sendRaw, waitForResponse });
  } finally {
    while (waiters.length > 0) {
      const waiter = waiters.pop();
      clearTimeout(waiter.timer);
      waiter.reject(new Error("MCP server test teardown"));
    }
    rl.close();
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (!settled) {
            settled = true;
            clearTimeout(termTimer);
            clearTimeout(killTimer);
            clearTimeout(hardTimer);
            resolve();
          }
        };

        child.once("exit", finish);

        const termTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) {
            child.kill();
          }
        }, 300);

        const killTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) {
            child.kill("SIGKILL");
          }
        }, 1500);

        const hardTimer = setTimeout(finish, 3000);

        child.stdin.end();
      });
    }
    if (!keepDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

test("MCP Server - JSON-RPC stdio handshake, tools/call (ctx_doctor, ctx_execute, ctx_search)", async () => {
  await withMcpServer(async ({ tmpDir, send, waitForResponse }) => {
    // 1. Initialize with rootPath set to isolated tmpDir
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", rootPath: tmpDir, sessionId: "mcp-suite" }
    });
    const initRes = await waitForResponse(1);
    assert.equal(initRes.result.serverInfo.name, "context-mode");

    // 2. tools/list
    send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: {}
    });
    const listRes = await waitForResponse(2);
    assert.ok(Array.isArray(listRes.result.tools));
    const toolNames = listRes.result.tools.map((t) => t.name);
    assert.ok(toolNames.includes("ctx_execute"));
    assert.ok(toolNames.includes("ctx_search"));
    assert.equal(toolNames.includes("ctx_index"), false);

    // 3. tools/call -> ctx_doctor
    send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "ctx_doctor", arguments: {} }
    });
    const docRes = await waitForResponse(3);
    assert.equal(docRes.result.isError, false);
    const docMd = docRes.result.content[0].text;
    assert.ok(docMd.startsWith("## ctx_doctor"), `Expected Markdown heading, got: ${docMd}`);
    assert.ok(docMd.includes("HEALTHY"), `Doctor reported non-healthy status: ${docMd}`);
    assert.throws(() => JSON.parse(docMd), "Expected Markdown text rather than raw JSON");

    // 4. tools/call -> ctx_execute returns Markdown
    send({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "ctx_execute",
        arguments: {
          language: "javascript",
          code: "console.log('MCP_EXEC_OUTPUT_789');",
          intent: "Verify ctx_execute over MCP"
        }
      }
    });
    const execRes = await waitForResponse(4);
    assert.equal(execRes.result.isError, false);
    const execMd = execRes.result.content[0].text;
    assert.ok(execMd.startsWith("## ctx_execute"));
    assert.ok(execMd.includes("- **Status:** OK (exit 0)"));
    assert.ok(execMd.includes("MCP_EXEC_OUTPUT_789"));
    assert.throws(() => JSON.parse(execMd));

    // 5. tools/call -> ctx_search returns Markdown and enforces 20-hit cap when limit > 20
    const capDir = path.join(tmpDir, "cap-dir");
    fs.mkdirSync(capDir, { recursive: true });
    for (let i = 1; i <= 25; i += 1) {
      const num = String(i).padStart(2, "0");
      fs.writeFileSync(
        path.join(capDir, `item-${num}.txt`),
        `UNIQUE_CAP_TOKEN_2026 entry_${num}\n`,
        "utf8"
      );
    }

    send({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "ctx_search",
        arguments: {
          queries: ["UNIQUE_CAP_TOKEN_2026"],
          path: "cap-dir/",
          limit: 50
        }
      }
    });
    const searchRes = await waitForResponse(5);
    assert.equal(searchRes.result.isError, false);
    const searchMd = searchRes.result.content[0].text;
    assert.ok(searchMd.startsWith("## ctx_search"));
    assert.ok(searchMd.includes("- **Matches:** 20 of 25 (offset 0)"), `Unexpected Matches line in:\n${searchMd}`);
    const hitHeadings = searchMd.match(/^### \d+\./gm) || [];
    assert.equal(hitHeadings.length, 20);
    assert.equal(searchMd.includes("### 21."), false);
    assert.throws(() => JSON.parse(searchMd));

    // 6. tools/call -> ctx_search 0-hit Markdown output
    send({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "ctx_search",
        arguments: {
          queries: ["NONEXISTENT_QUERY_XYZ_999"],
          path: "cap-dir/"
        }
      }
    });
    const zeroSearchRes = await waitForResponse(6);
    assert.equal(zeroSearchRes.result.isError, false);
    const zeroMd = zeroSearchRes.result.content[0].text;
    assert.ok(zeroMd.includes("- **Matches:** 0 of 0 (offset 0)"));
    assert.ok(zeroMd.includes("_No matching results found._"));

    // 7. tools/call -> ctx_search with array path across two directories
    const multiA = path.join(tmpDir, "multi-a");
    const multiB = path.join(tmpDir, "multi-b");
    fs.mkdirSync(multiA, { recursive: true });
    fs.mkdirSync(multiB, { recursive: true });
    fs.writeFileSync(path.join(multiA, "a.txt"), "MULTI_ARRAY_ALPHA_111", "utf8");
    fs.writeFileSync(path.join(multiB, "b.txt"), "MULTI_ARRAY_BETA_222", "utf8");

    send({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: {
        name: "ctx_search",
        arguments: {
          queries: ["MULTI_ARRAY_ALPHA_111", "MULTI_ARRAY_BETA_222"],
          path: ["multi-a", "multi-b"]
        }
      }
    });
    const multiRes = await waitForResponse(7);
    assert.equal(multiRes.result.isError, false);
    const multiMd = multiRes.result.content[0].text;
    assert.ok(multiMd.includes("- **Matches:** 2 of 2"), `Unexpected multi-path output:\n${multiMd}`);
    assert.ok(multiMd.includes("multi-a/a.txt"));
    assert.ok(multiMd.includes("multi-b/b.txt"));
  });
});

test("MCP Server - ephemeral session ID warning when host omits sessionId", async () => {
  await withMcpServer(async ({ tmpDir, send, waitForResponse }) => {
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", rootPath: tmpDir }
    });
    await waitForResponse(1);

    send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "ctx_doctor", arguments: {} }
    });
    const docRes = await waitForResponse(2);
    assert.equal(docRes.result.isError, false);
    const docMd = docRes.result.content[0].text;
    assert.ok(docMd.includes("ephemeral session ID"), `Expected ephemeral session ID warning in:\n${docMd}`);
  });
});

test("MCP Server - negative-path JSON-RPC protocol validation", async () => {
  await withMcpServer(async ({ send, sendRaw, waitForResponse }) => {
    // 1. Malformed JSON -> -32700
    sendRaw("{not valid json");
    const parseErr = await waitForResponse(null);
    assert.equal(parseErr.id, null);
    assert.equal(parseErr.error.code, -32700);
    assert.equal(parseErr.error.message, "Parse error");

    // 2. JSON null / array / number -> -32600
    for (const raw of ["null", "[1, 2, 3]", "42"]) {
      sendRaw(raw);
      const invalidReq = await waitForResponse(null);
      assert.equal(invalidReq.id, null);
      assert.equal(invalidReq.error.code, -32600);
      assert.ok(invalidReq.error.message.includes("Invalid Request"));
    }

    // 3. Missing, empty, or non-string method -> -32600
    const badMethods = [
      { id: 10 },
      { id: 11, method: "" },
      { id: 12, method: "   " },
      { id: 13, method: 123 }
    ];
    for (const req of badMethods) {
      send({ jsonrpc: "2.0", ...req });
      const res = await waitForResponse(req.id);
      assert.equal(res.id, req.id);
      assert.equal(res.error.code, -32600);
      assert.ok(res.error.message.includes("method must be a non-empty string"));
    }

    // 4. Invalid initialize params -> -32602
    const badInitParams = [
      { id: 20, params: [] },
      { id: 21, params: "bad" },
      { id: 22, params: { rootPath: "" } },
      { id: 23, params: { rootPath: 123 } },
      { id: 24, params: { sessionId: "   " } }
    ];
    for (const req of badInitParams) {
      send({ jsonrpc: "2.0", id: req.id, method: "initialize", params: req.params });
      const res = await waitForResponse(req.id);
      assert.equal(res.error.code, -32602);
    }

    // 5. tools/call invalid params / name / arguments -> -32602
    const badToolCalls = [
      { id: 30, params: null },
      { id: 31, params: [] },
      { id: 32, params: { arguments: {} } },
      { id: 33, params: { name: "", arguments: {} } },
      { id: 34, params: { name: 99, arguments: {} } },
      { id: 35, params: { name: "ctx_doctor", arguments: [] } },
      { id: 36, params: { name: "ctx_doctor", arguments: null } },
      { id: 37, params: { name: "ctx_doctor", arguments: "bad" } }
    ];
    for (const req of badToolCalls) {
      send({ jsonrpc: "2.0", id: req.id, method: "tools/call", params: req.params });
      const res = await waitForResponse(req.id);
      assert.equal(res.error.code, -32602, `Expected -32602 for id ${req.id}`);
    }

    // 6. Unknown tool, prototype property names, and unknown method -> -32601
    for (const [id, toolName] of [
      [40, "ctx_nonexistent"],
      [41, "constructor"],
      [42, "toString"]
    ]) {
      send({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: toolName, arguments: {} }
      });
      const res = await waitForResponse(id);
      assert.equal(res.error.code, -32601);
      assert.equal(res.error.message, `Unknown tool: ${toolName}`);
    }

    send({ jsonrpc: "2.0", id: 43, method: "unknown/method", params: {} });
    const unknownMethodRes = await waitForResponse(43);
    assert.equal(unknownMethodRes.error.code, -32601);
    assert.equal(unknownMethodRes.error.message, "Method not found: unknown/method");
  });
});

test("MCP Server - initialize accepts rootUri when rootPath is omitted", async () => {
  await withMcpServer(async ({ tmpDir, send, waitForResponse }) => {
    const uriDir = path.join(tmpDir, "uri-proj");
    fs.mkdirSync(uriDir, { recursive: true });
    fs.writeFileSync(path.join(uriDir, "hello.txt"), "ROOT_URI_TOKEN_987\n", "utf8");

    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        rootUri: pathToFileURL(uriDir).href,
        sessionId: "mcp-root-uri"
      }
    });
    const initRes = await waitForResponse(1);
    assert.equal(initRes.result.serverInfo.name, "context-mode");

    send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "ctx_search",
        arguments: { queries: ["ROOT_URI_TOKEN_987"], path: "hello.txt" }
      }
    });
    const searchRes = await waitForResponse(2);
    assert.equal(searchRes.result.isError, false);
    const md = searchRes.result.content[0].text;
    assert.ok(md.includes("- **Matches:** 1 of 1"), `Expected hit via rootUri cwd, got:\n${md}`);
  });
});

test("MCP Server - hook host context supplies an agy-shaped session's cwd and survives a new process", async () => {
  const sharedDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-agy-host-"));
  const dbPath = path.join(sharedDir, "mcp-test.db");
  const workDir = path.join(sharedDir, "project");
  const sessionId = "agy-host-session-1";
  const env = { ...process.env, CONTEXT_MODE_DB_PATH: dbPath };
  fs.mkdirSync(workDir, { recursive: true });
  fs.writeFileSync(path.join(workDir, "build.log"), "AGY_BRIDGE_TOKEN_12345\n", "utf8");

  const call = async (send, waitForResponse, id, name, args = {}) => {
    send({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args }
    });
    const res = await waitForResponse(id);
    assert.equal(res.result.isError, false, `${name} failed: ${res.result.content?.[0]?.text}`);
    return res.result.content[0].text;
  };

  try {
    assert.equal(
      saveHostContext(
        { sessionId, cwd: workDir, workspacePaths: [workDir] },
        { pids: [process.pid], env }
      ),
      true
    );

    await withMcpServer(
      async ({ send, waitForResponse }) => {
        send({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2024-11-05",
            clientInfo: { name: "antigravity-client", version: "v1.0.0" }
          }
        });
        await waitForResponse(1);

        const relativeMd = await call(send, waitForResponse, 2, "ctx_search", {
          queries: ["AGY_BRIDGE_TOKEN_12345"],
          path: "build.log"
        });
        assert.ok(relativeMd.includes("- **Matches:** 1 of 1"), relativeMd);

        const pathlessMd = await call(send, waitForResponse, 3, "ctx_search", {
          queries: ["AGY_BRIDGE_TOKEN_12345"]
        });
        assert.ok(pathlessMd.includes("- **Matches:** 1 of 1"), pathlessMd);

        const doctorMd = await call(send, waitForResponse, 4, "ctx_doctor");
        assert.ok(!doctorMd.includes("ephemeral session ID"), doctorMd);
      },
      { dir: sharedDir, keepDir: true }
    );

    await withMcpServer(
      async ({ send, waitForResponse }) => {
        send({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2024-11-05" }
        });
        await waitForResponse(1);

        const statsMd = await call(send, waitForResponse, 2, "ctx_stats");
        assert.ok(statsMd.includes(`[session: ${sessionId}]`), statsMd);
        assert.match(statsMd, /\*\*Total Operations:\*\* [1-9]\d*/);

        saveHostContext(
          { sessionId: "agy-host-session-2", cwd: workDir, workspacePaths: [workDir] },
          { pids: [process.pid], env }
        );

        const fallbackMd = await call(send, waitForResponse, 3, "ctx_stats");
        assert.ok(fallbackMd.includes("[session: agy-host-session-2]"), fallbackMd);
        assert.ok(fallbackMd.includes("**Stats Scope:** all-time"), fallbackMd);
        assert.match(fallbackMd, /\*\*Total Operations:\*\* [1-9]\d*/);

        const sessionOnlyMd = await call(send, waitForResponse, 4, "ctx_stats", {
          scope: "session"
        });
        assert.ok(sessionOnlyMd.includes("**Stats Scope:** session"), sessionOnlyMd);
        assert.ok(sessionOnlyMd.includes("**Total Operations:** 0"), sessionOnlyMd);

        const allTimeMd = await call(send, waitForResponse, 5, "ctx_stats", {
          scope: "all"
        });
        assert.ok(allTimeMd.includes("**Stats Scope:** all-time"), allTimeMd);
        assert.match(allTimeMd, /\*\*Total Operations:\*\* [1-9]\d*/);
      },
      { dir: sharedDir, keepDir: true }
    );
  } finally {
    fs.rmSync(sharedDir, { recursive: true, force: true });
  }
});

test("MCP Server - explicit initialize workspace and session override host hook context", async () => {
  await withMcpServer(async ({ tmpDir, send, waitForResponse }) => {
    const hookWorkspace = path.join(tmpDir, "hook-workspace");
    const initWorkspace = path.join(tmpDir, "init-workspace");
    fs.mkdirSync(hookWorkspace, { recursive: true });
    fs.mkdirSync(initWorkspace, { recursive: true });
    fs.writeFileSync(path.join(initWorkspace, "hello.txt"), "INIT_WORKSPACE_TOKEN_4321\n", "utf8");
    const env = { ...process.env, CONTEXT_MODE_DB_PATH: path.join(tmpDir, "mcp-test.db") };
    saveHostContext(
      { sessionId: "hook-session", cwd: hookWorkspace, workspacePaths: [hookWorkspace] },
      { pids: [process.pid], env }
    );

    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        rootPath: initWorkspace,
        sessionId: "explicit-session"
      }
    });
    await waitForResponse(1);

    send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "ctx_search",
        arguments: { queries: ["INIT_WORKSPACE_TOKEN_4321"], path: "hello.txt" }
      }
    });
    const searchRes = await waitForResponse(2);
    assert.equal(searchRes.result.isError, false);
    assert.ok(searchRes.result.content[0].text.includes("- **Matches:** 1 of 1"), searchRes.result.content[0].text);

    send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "ctx_stats", arguments: {} }
    });
    const statsRes = await waitForResponse(3);
    assert.ok(statsRes.result.content[0].text.includes("[session: explicit-session]"), statsRes.result.content[0].text);
  });
});
