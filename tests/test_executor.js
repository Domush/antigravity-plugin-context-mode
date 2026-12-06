import test from "node:test";
import assert from "node:assert/strict";
import { executeCode } from "../lib/executor.js";

test("executeCode - Node.js snippet execution", async () => {
  const result = await executeCode({
    language: "javascript",
    code: "console.log(JSON.stringify({ status: 'success', value: 42 }));"
  });

  assert.equal(result.ok, true);
  assert.equal(result.exitCode, 0);
  assert.ok(result.stdout.includes('"value": 42') || result.stdout.includes('"value":42'));
});

test("executeCode - Timeout handling", async () => {
  const result = await executeCode({
    language: "javascript",
    code: "setTimeout(() => {}, 5000);",
    timeoutMs: 300
  });

  assert.equal(result.ok, false);
  assert.equal(result.timedOut, true);
});

test("executeCode - flushes full stdout on fast exit and handles platform shells", async () => {
  const fast = await executeCode({
    language: "javascript",
    code: "for (let i = 0; i < 200; i++) process.stdout.write('LINE_' + i + '\\n');"
  });
  assert.equal(fast.ok, true);
  assert.ok(fast.stdout.includes("LINE_0"));
  assert.ok(fast.stdout.includes("LINE_199"));

  const cmdRes = await executeCode({
    language: "cmd",
    code: "echo hello"
  });
  if (process.platform === "win32") {
    assert.equal(cmdRes.ok, true);
    assert.ok(cmdRes.stdout.toLowerCase().includes("hello"));
  } else {
    assert.equal(cmdRes.ok, false);
    assert.ok(cmdRes.stderr.includes("only supported on Windows"));
  }
});
