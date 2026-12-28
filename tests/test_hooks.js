import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { ContextModeStore } from "../lib/store.js";

const tmpHookDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-hooks-"));
const tmpHookDb = path.join(tmpHookDir, "hooks.db");
process.env.CONTEXT_MODE_DB_PATH = tmpHookDb;

function runHook(hookPath, stdinJson, env = {}) {
  return new Promise((resolve, reject) => {
    const childEnv = { ...process.env, ...env };
    delete childEnv.ANTIGRAVITY_CONVERSATION_ID;
    delete childEnv.ANTIGRAVITY_ROOT_CONVERSATION_ID;
    delete childEnv.ANTIGRAVITY_PARENT_CONVERSATION_ID;
    const child = spawn(process.execPath, [hookPath], {
      stdio: ["pipe", "pipe", "pipe"],
      env: childEnv
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (c) => (stdout += c));
    child.stderr.on("data", (c) => (stderr += c));

    child.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(`Hook exited with code ${code}: ${stderr}`));
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (err) {
        reject(new Error(`Failed to parse hook output: ${stdout}`));
      }
    });

    child.stdin.end(JSON.stringify(stdinJson));
  });
}

test("PreToolUse hook - allow safe small read (< 8 KB)", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpFile = path.join(os.tmpdir(), "small_test.txt");
  fs.writeFileSync(tmpFile, "safe small content");

  try {
    const result = await runHook(hookFile, {
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile }
      }
    });

    assert.equal(result.decision, "allow");
  } finally {
    fs.unlinkSync(tmpFile);
  }
});

test("PreToolUse hook - deny un-paged file read over 8 KB default", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpFile = path.join(os.tmpdir(), "large_test.txt");
  // Write 10 KB (> 8 KB default)
  fs.writeFileSync(tmpFile, "A".repeat(10 * 1024));

  try {
    const result = await runHook(hookFile, {
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile }
      }
    });

    assert.equal(result.decision, "deny");
    assert.ok(result.reason.includes("context-mode protection"));
    assert.ok(result.reason.includes("8 KB context limit"));
  } finally {
    fs.unlinkSync(tmpFile);
  }
});

test("PreToolUse hook - allow read over 8 KB when tight line range provided", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpFile = path.join(os.tmpdir(), "paged_test.txt");
  // 500 lines of 50 bytes each (~25 KB)
  const lines = Array.from({ length: 500 }, (_, i) => `line ${i} some content here to fill up space`).join("\n");
  fs.writeFileSync(tmpFile, lines);

  try {
    const result = await runHook(hookFile, {
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile, StartLine: 10, EndLine: 60 }
      }
    });

    assert.equal(result.decision, "allow");
  } finally {
    fs.unlinkSync(tmpFile);
  }
});

test("PreToolUse hook - respects CONTEXT_MODE_MAX_READ_BYTES env variable", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpFile = path.join(os.tmpdir(), "env_test.txt");
  // Write 12 KB
  fs.writeFileSync(tmpFile, "B".repeat(12 * 1024));

  try {
    // With env var set to 16 KB (16384), 12 KB is allowed
    const allowResult = await runHook(
      hookFile,
      {
        toolCall: {
          name: "read_file",
          args: { Path: tmpFile }
        }
      },
      { CONTEXT_MODE_MAX_READ_BYTES: "16384" }
    );
    assert.equal(allowResult.decision, "allow");

    // With env var set to 4 KB (4096), 12 KB is denied
    const denyResult = await runHook(
      hookFile,
      {
        toolCall: {
          name: "read_file",
          args: { Path: tmpFile }
        }
      },
      { CONTEXT_MODE_MAX_READ_BYTES: "4096" }
    );
    assert.equal(denyResult.decision, "deny");
    assert.ok(denyResult.reason.includes("4 KB context limit"));
  } finally {
    fs.unlinkSync(tmpFile);
  }
});

test("PreToolUse hook - deny unbounded command dumps", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const result = await runHook(hookFile, {
    toolCall: {
      name: "run_command",
      args: { CommandLine: "Get-Content build.log" }
    }
  });

  assert.equal(result.decision, "deny");
  assert.ok(result.reason.includes("context-mode protection"));
});

test("PreToolUse hook - exempts PDF documents over cutoff", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpFile = path.join(os.tmpdir(), "sample.pdf");
  // Write 50 KB dummy PDF
  fs.writeFileSync(tmpFile, "%PDF-1.5 dummy binary stream content " + "0".repeat(50 * 1024));

  try {
    const result = await runHook(hookFile, {
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile }
      }
    });

    assert.equal(result.decision, "allow");
  } finally {
    fs.unlinkSync(tmpFile);
  }
});

test("PreToolUse hook - exempts images and binary files over cutoff", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpFile = path.join(os.tmpdir(), "screenshot.png");
  // Write 40 KB PNG
  fs.writeFileSync(tmpFile, "\x89PNG\r\n\x1a\n" + "X".repeat(40 * 1024));

  try {
    const result = await runHook(hookFile, {
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile }
      }
    });

    assert.equal(result.decision, "allow");
  } finally {
    fs.unlinkSync(tmpFile);
  }
});

test("PreToolUse hook - exempts user prompt attachments in .user_uploaded", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const uploadDir = path.join(os.tmpdir(), ".user_uploaded");
  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
  const tmpFile = path.join(uploadDir, "drag_drop_doc.txt");
  // Write 30 KB text file inside .user_uploaded
  fs.writeFileSync(tmpFile, "C".repeat(30 * 1024));

  try {
    const result = await runHook(hookFile, {
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile }
      }
    });

    assert.equal(result.decision, "allow");
  } finally {
    fs.unlinkSync(tmpFile);
    fs.rmdirSync(uploadDir);
  }
});

test("PreToolUse hook - exempts MS Office documents (.docx, .xlsx) over cutoff", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpDocx = path.join(os.tmpdir(), "quarterly_report.docx");
  fs.writeFileSync(tmpDocx, "PK\x03\x04" + "D".repeat(40 * 1024));

  try {
    const result = await runHook(hookFile, {
      toolCall: {
        name: "read_file",
        args: { Path: tmpDocx }
      }
    });

    assert.equal(result.decision, "allow");
  } finally {
    fs.unlinkSync(tmpDocx);
  }
});

test("PreToolUse hook - denies un-paged .md and .cs files with quoted Path and records interception", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpMd = path.join(os.tmpdir(), "large_doc.md");
  const tmpCs = path.join(os.tmpdir(), "large_code.cs");
  const testConv = `test-conv-${Date.now()}`;

  fs.writeFileSync(tmpMd, "# Header\n" + "Word ".repeat(6000)); // ~30 KB
  fs.writeFileSync(tmpCs, "namespace Foo {\n" + "  int x = 1;\n".repeat(2000) + "}"); // ~28 KB

  try {
    // 1. Test .md with outer double quotes in Path
    const resMd = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "read_file",
        args: { Path: `"${tmpMd}"` }
      }
    });

    assert.equal(resMd.decision, "deny");
    assert.ok(resMd.reason.includes("context-mode protection"));

    // 2. Test .cs with outer double quotes in Path
    const resCs = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "read_file",
        args: { Path: `"${tmpCs}"` }
      }
    });

    assert.equal(resCs.decision, "deny");
    assert.ok(resCs.reason.includes("context-mode protection"));

    // 3. Verify interception events were recorded in store
    const { ContextModeStore } = await import("../lib/store.js");
    const store = new ContextModeStore();
    const stats = store.getStats(testConv);
    assert.ok(stats.calls >= 2, `Expected at least 2 calls, got ${stats.calls}`);
    assert.ok(stats.keptOutBytes > 20000, `Expected >20KB kept out, got ${stats.keptOutBytes}`);
    assert.ok(stats.totalReturnedBytes > 0, `Expected interception guidance bytes recorded, got ${stats.totalReturnedBytes}`);
    assert.ok(stats.savingsPercent > 90 && stats.savingsPercent < 100, `Expected net savings % < 100, got ${stats.savingsPercent}`);
  } finally {
    fs.unlinkSync(tmpMd);
    fs.unlinkSync(tmpCs);
  }
});

test("PreToolUse hook - denies unbounded Get-Content/cat on .md and .cs files with quotes", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testConv = `test-conv-cmd-${Date.now()}`;

  // 1. Quoted Get-Content on .md
  const res1 = await runHook(hookFile, {
    conversationId: testConv,
    toolCall: {
      name: "run_command",
      args: { CommandLine: 'Get-Content "examples\\GDD.md"' }
    }
  });
  assert.equal(res1.decision, "deny");

  // 2. Quoted gc on .cs
  const res2 = await runHook(hookFile, {
    conversationId: testConv,
    toolCall: {
      name: "run_command",
      args: { CommandLine: "gc 'src\\App.cs'" }
    }
  });
  assert.equal(res2.decision, "deny");

  // 3. curl on raw github .md
  const res3 = await runHook(hookFile, {
    conversationId: testConv,
    toolCall: {
      name: "run_command",
      args: { CommandLine: "curl.exe -s https://raw.githubusercontent.com/WinMerge/winmerge/master/Plugins/README.md" }
    }
  });
  assert.equal(res3.decision, "deny");

  // 4. Bounded Get-Content with -Head 100 should be allowed
  const res4 = await runHook(hookFile, {
    conversationId: testConv,
    toolCall: {
      name: "run_command",
      args: { CommandLine: 'Get-Content ".\\examples\\GDD.md" -Head 100' }
    }
  });
  assert.equal(res4.decision, "allow");
});

test("PreToolUse hook - run_command dynamically checks file size and user exemptions without hardcoded extensions", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testConv = `test-conv-dyn-${Date.now()}`;
  const { ContextModeStore } = await import("../lib/store.js");
  const store = new ContextModeStore();

  const tmpSmall = path.join(os.tmpdir(), "small_sample.anyext");
  const tmpLarge = path.join(os.tmpdir(), "large_sample.anyext");
  fs.writeFileSync(tmpSmall, "Hello world small file"); // ~22 bytes
  fs.writeFileSync(tmpLarge, "A".repeat(30 * 1024)); // ~30 KB

  try {
    // 1. Safe small file dump via cat is allowed without false positive
    const resSmall = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "run_command",
        args: { CommandLine: `cat "${tmpSmall}"` }
      }
    });
    assert.equal(resSmall.decision, "allow");

    // 2. Large un-exempt file dump via cat is denied
    const resLarge = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "run_command",
        args: { CommandLine: `cat "${tmpLarge}"` }
      }
    });
    assert.equal(resLarge.decision, "deny");
    assert.ok(resLarge.reason.includes("Command attempts an un-paged dump"));

    // 3. User configures .anyext as exempt in SQLite store
    store.addExemptExtension(".anyext", testConv);

    // 4. Large file dump is now allowed because .anyext is in user's dynamic exemptions
    const resExempt = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "run_command",
        args: { CommandLine: `cat "${tmpLarge}"` }
      }
    });
    assert.equal(resExempt.decision, "allow");

    // 5. Wildcard dumps are always denied
    const resWildcard = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "run_command",
        args: { CommandLine: 'Get-Content *.anyext' }
      }
    });
    assert.equal(resWildcard.decision, "deny");
    assert.ok(resWildcard.reason.includes("Wildcard file dump"));
  } finally {
    fs.unlinkSync(tmpSmall);
    fs.unlinkSync(tmpLarge);
  }
});

test("PreToolUse hook - allows all tool calls through without interception when paused", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpFile = path.join(os.tmpdir(), "large_paused_test.txt");
  fs.writeFileSync(tmpFile, "x".repeat(30000)); // 30 KB
  const testConv = `test-paused-${Date.now()}`;
  const store = new ContextModeStore();

  try {
    // 1. Verify it denies when active
    const resActive = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile }
      }
    });
    assert.equal(resActive.decision, "deny");

    // 2. Pause protection
    store.setPaused(true, testConv);

    // 3. Verify it allows when paused
    const resPaused = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile }
      }
    });
    assert.equal(resPaused.decision, "allow");

    // 4. Resume protection
    store.setPaused(false, testConv);
    const resResumed = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile }
      }
    });
    assert.equal(resResumed.decision, "deny");
  } finally {
    store.close();
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test("SessionStart hook - injects status system message and resets session overrides", async () => {
  const hookFile = path.resolve("hooks/session-start.js");
  const { ContextModeStore } = await import("../lib/store.js");
  const store = new ContextModeStore();

  try {
    store.setCutoff(4096, "all");
    store.setCutoff(16384, "app");
    assert.equal(store.getCutoff("app"), 16384);

    const result = await runHook(hookFile, {
      conversationId: "test-conv-123"
    });

    assert.ok(result.injectSteps);
    assert.equal(result.injectSteps.length, 1);
    const sysMsg = result.injectSteps[0].systemMessage.systemMessage;
    assert.ok(sysMsg.includes("[context-mode active]"));
    assert.ok(sysMsg.includes("Read cutoff: 4 KB (4,096 bytes)"));
    assert.ok(sysMsg.includes("Exempt file types:"));
    assert.ok(sysMsg.includes("Images"));
    assert.ok(sysMsg.includes("Documents & Office"));
    assert.ok(sysMsg.includes(".pdf"));
    assert.ok(sysMsg.includes(".png"));

    // Session override was cleared, so session cutoff defaults back to lifetime cutoff (4096)
    assert.equal(store.getCutoff("app"), 4096);
    assert.equal(store.getCutoff("test-conv-new"), 4096);
  } finally {
    store.close();
  }
});

test("PreToolUse hook - dynamically respects live exempt categories and custom extensions", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-dyn-exempt-"));
  const customFile = path.join(tmpDir, "data.supercustom");
  fs.writeFileSync(customFile, "Y".repeat(20000)); // 20 KB

  const { ContextModeStore } = await import("../lib/store.js");
  const store = new ContextModeStore();
  const testConv = `conv-dyn-exempt-${Date.now()}`;

  try {
    // 1. Custom extension .supercustom is not yet exempt -> denied
    const res1 = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "read_file",
        args: { Path: customFile }
      }
    });
    assert.equal(res1.decision, "deny");

    // 2. Add custom extension .supercustom -> now allowed
    store.addCustomExemptExtension(".supercustom", testConv);
    const res2 = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "read_file",
        args: { Path: customFile }
      }
    });
    assert.equal(res2.decision, "allow");

    // 3. Remove custom extension .supercustom -> denied again
    store.removeCustomExemptExtension(".supercustom", testConv);
    const res3 = await runHook(hookFile, {
      conversationId: testConv,
      toolCall: {
        name: "read_file",
        args: { Path: customFile }
      }
    });
    assert.equal(res3.decision, "deny");
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("PreInvocation hook - announces active limit and exempt files when config changes, quiet when unchanged", async () => {
  const hookFile = path.resolve("hooks/pre-invocation.js");
  const { ContextModeStore } = await import("../lib/store.js");
  const store = new ContextModeStore();
  const testSid = `conv-preinv-${Date.now()}`;

  try {
    store.setCutoff(8192, testSid);

    // 1. First invocation (not yet informed)
    const res1 = await runHook(hookFile, {
      conversationId: testSid
    });
    assert.ok(res1.injectSteps);
    assert.equal(res1.injectSteps.length, 1);
    const msg1 = res1.injectSteps[0].systemMessage.systemMessage;
    assert.ok(msg1.includes("[context-mode active]"));
    assert.ok(msg1.includes("Read cutoff: 8 KB"));
    assert.ok(msg1.includes("Exempt file types:"));
    assert.ok(msg1.includes(".pdf"));
    assert.ok(msg1.includes(".png"));

    // 2. Second invocation with no changes -> quiet, outputs empty object
    const res2 = await runHook(hookFile, {
      conversationId: testSid
    });
    assert.equal(res2.injectSteps, undefined);

    // 3. User changes cutoff to 32 KB
    store.setCutoff(32768, testSid);
    const res3 = await runHook(hookFile, {
      conversationId: testSid
    });
    assert.ok(res3.injectSteps);
    assert.equal(res3.injectSteps.length, 1);
    const msg3 = res3.injectSteps[0].systemMessage.systemMessage;
    assert.ok(msg3.includes("[context-mode config update]"));
    assert.ok(msg3.includes("Read cutoff: 32 KB (32,768 bytes)"));

    // 4. Invocations stay quiet after update
    const res4 = await runHook(hookFile, {
      conversationId: testSid
    });
    assert.equal(res4.injectSteps, undefined);

    // 5. User adds a custom exempt extension (.parquet)
    store.addCustomExemptExtension(".parquet", testSid);
    const res5 = await runHook(hookFile, {
      conversationId: testSid
    });
    assert.ok(res5.injectSteps);
    const msg5 = res5.injectSteps[0].systemMessage.systemMessage;
    assert.ok(msg5.includes(".parquet"));
  } finally {
    store.close();
  }
});

test("PreToolUse hook - applies to subagents and primary agents alike and shares the same conversation dashboard", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const tmpFile = path.join(os.tmpdir(), "subagent_large_file.txt");
  fs.writeFileSync(tmpFile, "Z".repeat(35000)); // 35 KB

  const primaryConvId = `conv-shared-${Date.now()}`;
  const subagentConvId = `subagent-${Date.now()}`;
  const { ContextModeStore } = await import("../lib/store.js");
  const store = new ContextModeStore();

  try {
    // 1. Primary agent sets cutoff for this conversation to 8 KB
    store.setCutoff(8192, primaryConvId);

    // 2. Primary agent calls read_file on 35 KB file -> denied and intercepted
    const resPrimary = await runHook(hookFile, {
      conversationId: primaryConvId,
      agent: "antigravity",
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile }
      }
    });
    assert.equal(resPrimary.decision, "deny");
    assert.ok(resPrimary.reason.includes("context-mode protection"));

    // 3. Subagent calls read_file on 35 KB file with parentConversationId pointing to primaryConvId
    const resSubagent = await runHook(hookFile, {
      conversationId: subagentConvId,
      parentConversationId: primaryConvId,
      agent: "researcher",
      subagent: true,
      toolCall: {
        name: "read_file",
        args: { Path: tmpFile }
      }
    });
    assert.equal(resSubagent.decision, "deny");
    assert.ok(resSubagent.reason.includes("context-mode protection"));

    // 4. Verify both interceptions are recorded under the shared conversation ID,
    // with the repeated blocked read of the same file deduplicated in net savings.
    const stats = store.getStats(primaryConvId);
    assert.equal(stats.calls, 2);
    assert.equal(stats.totalRawBytes, 35000);
    assert.equal(stats.totalReturnedBytes, Buffer.byteLength(resPrimary.reason, "utf8") + Buffer.byteLength(resSubagent.reason, "utf8"));
    assert.equal(stats.keptOutBytes, Math.max(0, 35000 - stats.totalReturnedBytes));
    assert.ok(stats.savingsPercent > 90 && stats.savingsPercent < 100);

    // 5. Verify the resume state includes the subagent's role
    const resume = store.getResumeState(primaryConvId, 10);
    const subagentEvent = resume.recentEvents.find(e => e.agent === "researcher");
    assert.ok(subagentEvent);
    assert.equal(subagentEvent.sandbox_bytes, 35000);
  } finally {
    store.close();
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test("PreToolUse hook - auto-indexes read_file over cutoff with workspace-relative path", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = path.join(os.tmpdir(), `ctxm-autoindex-${Date.now()}`);
  fs.mkdirSync(testDir, { recursive: true });
  const testFile = path.join(testDir, "large_data.json");
  const sampleData = JSON.stringify({
    service: "OrbitalTelemetry",
    records: Array.from({ length: 400 }, (_, i) => ({ id: i, velocity: 7800 + i, tag: "supercluster-beta" }))
  }, null, 2);
  fs.writeFileSync(testFile, sampleData);

  const testConvId = `conv-autoindex-${Date.now()}`;
  const { ContextModeStore } = await import("../lib/store.js");
  const store = new ContextModeStore();

  try {
    const result = await runHook(hookFile, {
      conversationId: testConvId,
      cwd: testDir,
      toolCall: {
        name: "read_file",
        args: { Path: testFile }
      }
    });

    assert.equal(result.decision, "deny");
    assert.ok(result.reason.includes("[context-mode protection: auto-indexed]"));
    assert.ok(result.reason.includes("large_data.json"));
    assert.ok(result.reason.includes("ctx_search"));
    assert.ok(result.reason.includes('path: "large_data.json"'));

    // Verify file content was actually indexed into SQLite FTS5 under path
    const chunks = store.getSourceChunks("large_data.json");
    assert.ok(chunks.length >= 1);
    assert.ok(chunks[0].body.includes("OrbitalTelemetry"));

    // Verify search works immediately on the indexed content
    const searchRes = store.search({
      queries: ["supercluster-beta"],
      path: "large_data.json",
      worktree: testDir,
      sessionId: testConvId
    });
    assert.ok(searchRes.hits.length >= 1);
    assert.ok(searchRes.hits[0].snippet.includes("supercluster-beta"));
  } finally {
    store.close();
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - auto-indexes file dump commands (cat, Get-Content)", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = path.join(os.tmpdir(), `ctxm-cat-autoindex-${Date.now()}`);
  fs.mkdirSync(testDir, { recursive: true });
  const testFile = path.join(testDir, "app.log");
  const logData = "CRITICAL: Database connection pool exhausted\n".repeat(400); // ~18 KB
  fs.writeFileSync(testFile, logData);

  const testConvId = `conv-cat-autoindex-${Date.now()}`;
  const { ContextModeStore } = await import("../lib/store.js");
  const store = new ContextModeStore();

  try {
    const result = await runHook(hookFile, {
      conversationId: testConvId,
      cwd: testDir,
      toolCall: {
        name: "run_command",
        args: { CommandLine: `cat "${testFile}"` }
      }
    });

    assert.equal(result.decision, "deny");
    assert.ok(result.reason.includes("[context-mode protection: auto-indexed]"));
    assert.ok(result.reason.includes("app.log"));
    assert.ok(result.reason.includes("ctx_search"));

    // Verify indexed
    const chunks = store.getSourceChunks("app.log");
    assert.ok(chunks.length >= 1);
  } finally {
    store.close();
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - skips auto-indexing when file exceeds max auto-index limit or limit is 0", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = path.join(os.tmpdir(), `ctxm-limit-skip-${Date.now()}`);
  fs.mkdirSync(testDir, { recursive: true });
  const testFile = path.join(testDir, "huge.txt");
  fs.writeFileSync(testFile, "X".repeat(25000)); // 25 KB

  const testConvId = `conv-limit-skip-${Date.now()}`;
  const { ContextModeStore } = await import("../lib/store.js");
  const store = new ContextModeStore();

  try {
    // 1. Set max auto-index limit to 10 KB (below 25 KB)
    store.setMaxAutoIndexBytes(10 * 1024, testConvId);

    const result1 = await runHook(hookFile, {
      conversationId: testConvId,
      cwd: testDir,
      toolCall: {
        name: "read_file",
        args: { Path: testFile }
      }
    });

    assert.equal(result1.decision, "deny");
    // Standard protection without auto-indexed
    assert.ok(result1.reason.includes("[context-mode protection]"));
    assert.equal(result1.reason.includes("[context-mode protection: auto-indexed]"), false);

    // 2. Set auto-index to 0 (disabled)
    store.setMaxAutoIndexBytes(0, testConvId);

    const result2 = await runHook(hookFile, {
      conversationId: testConvId,
      cwd: testDir,
      toolCall: {
        name: "read_file",
        args: { Path: testFile }
      }
    });

    assert.equal(result2.decision, "deny");
    assert.ok(result2.reason.includes("[context-mode protection]"));
    assert.equal(result2.reason.includes("[context-mode protection: auto-indexed]"), false);
  } finally {
    store.close();
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - source file allowlist defaults to disabled and ignores invalid/zero values", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-src-default-"));
  const testDb = path.join(testDir, "test.db");
  const tsFile = path.join(testDir, "service.ts");
  fs.writeFileSync(tsFile, "export const line = 'x'.repeat(20);\n".repeat(600)); // ~21 KB

  try {
    // Unset -> preserves default 8 KB cutoff
    const resDefault = await runHook(
      hookFile,
      {
        cwd: testDir,
        toolCall: { name: "read_file", args: { Path: tsFile } }
      },
      { CONTEXT_MODE_DB_PATH: testDb }
    );
    assert.equal(resDefault.decision, "deny");
    assert.ok(resDefault.reason.includes("8 KB context limit"));

    // 0, negative, and non-numeric values fall back safely to standard cutoff
    for (const badVal of ["0", "-4096", "abc", "64kb"]) {
      const resBad = await runHook(
        hookFile,
        {
          cwd: testDir,
          toolCall: { name: "read_file", args: { Path: tsFile } }
        },
        { CONTEXT_MODE_DB_PATH: testDb, CONTEXT_MODE_SOURCE_MAX_BYTES: badVal }
      );
      assert.equal(resBad.decision, "deny", `Expected deny for CONTEXT_MODE_SOURCE_MAX_BYTES=${badVal}`);
    }
  } finally {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - CONTEXT_MODE_SOURCE_MAX_BYTES allows programming source files up to ceiling and excludes data files by default", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-src-allow-"));
  const testDb = path.join(testDir, "test.db");
  const tsWithin = path.join(testDir, "app.ts");
  const pyWithin = path.join(testDir, "worker.py");
  const jsonFile = path.join(testDir, "package-lock.json");
  const yamlFile = path.join(testDir, "config.yaml");
  const tsOver = path.join(testDir, "oversized.ts");

  fs.writeFileSync(tsWithin, "export const a = 1;\n".repeat(1200)); // ~24 KB
  fs.writeFileSync(pyWithin, "def work():\n    return 1\n".repeat(950)); // ~23 KB
  fs.writeFileSync(jsonFile, JSON.stringify({ items: Array.from({ length: 600 }, (_, i) => ({ id: i, name: "entry" })) }, null, 2)); // ~28 KB
  fs.writeFileSync(yamlFile, "key: value_padding_data\n".repeat(1000)); // ~24 KB
  fs.writeFileSync(tsOver, Array.from({ length: 1200 }, (_, i) => `export const item_${i} = "padding_text_value";`).join("\n")); // ~54 KB

  const env = { CONTEXT_MODE_DB_PATH: testDb, CONTEXT_MODE_SOURCE_MAX_BYTES: "32768" }; // 32 KB

  try {
    // Programming source files <= 32 KB pass through
    const resTs = await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: tsWithin } } }, env);
    assert.equal(resTs.decision, "allow");

    const resPy = await runHook(hookFile, { cwd: testDir, toolCall: { name: "view_file", args: { Path: pyWithin } } }, env);
    assert.equal(resPy.decision, "allow");

    // Data/config formats (.json, .yaml) are excluded from the default source allowlist
    const resJson = await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: jsonFile } } }, env);
    assert.equal(resJson.decision, "deny");
    assert.ok(resJson.reason.includes("8 KB context limit"));

    const resYaml = await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: yamlFile } } }, env);
    assert.equal(resYaml.decision, "deny");
    assert.ok(resYaml.reason.includes("8 KB context limit"));

    // Source file exceeding 32 KB ceiling is denied & auto-indexed with the 32 KB limit reported
    const resOver = await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: tsOver } } }, env);
    assert.equal(resOver.decision, "deny");
    assert.ok(resOver.reason.includes("[context-mode protection: auto-indexed]"));
    assert.ok(resOver.reason.includes("32 KB context limit"));

    // Paged read within scaled line range for 32 KB (round(32768/40) = 819 lines) is allowed
    const resPaged = await runHook(
      hookFile,
      { cwd: testDir, toolCall: { name: "read_file", args: { Path: tsOver, StartLine: 1, EndLine: 500 } } },
      env
    );
    assert.equal(resPaged.decision, "allow");
  } finally {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - CONTEXT_MODE_SOURCE_EXTENSIONS extends built-in source allowlist and respects higher global cutoff", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-src-ext-"));
  const testDb = path.join(testDir, "test.db");
  const jsonFile = path.join(testDir, "schema.json");
  const yamlFile = path.join(testDir, "pipeline.YAML");
  const tsFile = path.join(testDir, "module.ts");
  const logFile = path.join(testDir, "debug.log");

  fs.writeFileSync(jsonFile, "A".repeat(20 * 1024));
  fs.writeFileSync(yamlFile, "B".repeat(20 * 1024));
  fs.writeFileSync(tsFile, "C".repeat(28 * 1024));
  fs.writeFileSync(logFile, "D".repeat(20 * 1024));

  try {
    const extEnv = {
      CONTEXT_MODE_DB_PATH: testDb,
      CONTEXT_MODE_SOURCE_MAX_BYTES: "32768",
      CONTEXT_MODE_SOURCE_EXTENSIONS: "json, .yaml , ."
    };

    // Added custom extensions (.json, .yaml case-insensitive) are allowed up to 32 KB
    assert.equal((await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: jsonFile } } }, extEnv)).decision, "allow");
    assert.equal((await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: yamlFile } } }, extEnv)).decision, "allow");
    // Built-in programming extensions remain active (additive merge)
    assert.equal((await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: tsFile } } }, extEnv)).decision, "allow");
    // Non-source logs remain protected at 8 KB
    assert.equal((await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: logFile } } }, extEnv)).decision, "deny");

    // A smaller CONTEXT_MODE_SOURCE_MAX_BYTES never downgrades a higher general cutoff
    const higherGlobalEnv = {
      CONTEXT_MODE_DB_PATH: testDb,
      CONTEXT_MODE_MAX_READ_BYTES: "65536",
      CONTEXT_MODE_SOURCE_MAX_BYTES: "16384"
    };
    assert.equal((await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: tsFile } } }, higherGlobalEnv)).decision, "allow");
  } finally {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - fast-path bypass skips SQLite initialization completely for guaranteed-safe calls", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-fastpath-"));
  const neverCreatedDb = path.join(testDir, "sub", "never-created.db");
  const largeTxt = path.join(testDir, "big.txt");
  const smallTxt = path.join(testDir, "tiny.txt");
  const sourceTs = path.join(testDir, "fast.ts");
  const pngFile = path.join(testDir, "pic.png");

  fs.writeFileSync(largeTxt, Array.from({ length: 400 }, (_, i) => `line ${i} padding text content`).join("\n"));
  fs.writeFileSync(smallTxt, "short text");
  fs.writeFileSync(sourceTs, "export const ok = true;\n".repeat(1000)); // ~24 KB
  fs.writeFileSync(pngFile, "\x89PNG\r\n\x1a\n" + "P".repeat(25 * 1024));

  const baseEnv = { CONTEXT_MODE_DB_PATH: neverCreatedDb };

  try {
    // 1. Non-guarded tool
    assert.equal((await runHook(hookFile, { toolCall: { name: "write_file", args: {} } }, baseEnv)).decision, "allow");
    // 2. Safe run_command (unwatched and bounded watched commands)
    assert.equal((await runHook(hookFile, { toolCall: { name: "run_command", args: { CommandLine: "git status --short" } } }, baseEnv)).decision, "allow");
    assert.equal((await runHook(hookFile, { toolCall: { name: "run_command", args: { CommandLine: "git log -n 5 --oneline" } } }, baseEnv)).decision, "allow");
    assert.equal((await runHook(hookFile, { toolCall: { name: "run_command", args: { CommandLine: "Get-Content app.log -Head 20" } } }, baseEnv)).decision, "allow");
    // 3. Tight line range slice (<= 50 lines)
    assert.equal((await runHook(hookFile, { toolCall: { name: "read_file", args: { Path: largeTxt, StartLine: 1, EndLine: 40 } } }, baseEnv)).decision, "allow");
    // 4. Binary file
    assert.equal((await runHook(hookFile, { toolCall: { name: "read_file", args: { Path: pngFile } } }, baseEnv)).decision, "allow");
    // 5. Source allowlist hit
    assert.equal(
      (await runHook(hookFile, { toolCall: { name: "read_file", args: { Path: sourceTs } } }, { ...baseEnv, CONTEXT_MODE_SOURCE_MAX_BYTES: "32768" })).decision,
      "allow"
    );
    // 6. Small file when DB does not exist yet
    assert.equal((await runHook(hookFile, { toolCall: { name: "read_file", args: { Path: smallTxt } } }, baseEnv)).decision, "allow");

    // Proof that SQLite was never opened or created by any of the fast-path calls above
    assert.equal(fs.existsSync(neverCreatedDb), false);
  } finally {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - fast-path never bypasses lower SQLite Dashboard cutoff (2 KB) or explicit CONTEXT_MODE_MAX_LINE_RANGE", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-safety-"));
  const midTxt = path.join(testDir, "four_kb.txt");
  const pagedTxt = path.join(testDir, "paged_lines.txt");
  fs.writeFileSync(midTxt, "M".repeat(4 * 1024)); // 4 KB (< 8 KB default, > 2 KB dashboard override)
  fs.writeFileSync(pagedTxt, Array.from({ length: 300 }, (_, i) => `row ${i} with some extra text content`).join("\n")); // ~11 KB

  const testConv = `conv-low-cutoff-${Date.now()}`;
  const store = new ContextModeStore();

  try {
    // User lowers cutoff to 2 KB via Dashboard
    store.setCutoff(2048, testConv);

    const resLow = await runHook(hookFile, {
      conversationId: testConv,
      cwd: testDir,
      toolCall: { name: "read_file", args: { Path: midTxt } }
    });
    assert.equal(resLow.decision, "deny");
    assert.ok(resLow.reason.includes("2 KB context limit"));

    // Explicit CONTEXT_MODE_MAX_LINE_RANGE=20 must reject a 35-line slice (< 50 default floor)
    const resLineCap = await runHook(
      hookFile,
      {
        conversationId: testConv,
        cwd: testDir,
        toolCall: { name: "read_file", args: { Path: pagedTxt, StartLine: 1, EndLine: 36 } }
      },
      { CONTEXT_MODE_MAX_LINE_RANGE: "20" }
    );
    assert.equal(resLineCap.decision, "deny");
  } finally {
    store.close();
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - handles 8 concurrent hook invocations cleanly without SQLITE_BUSY", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-parallel-"));
  const smallFile = path.join(testDir, "small.txt");
  const largeFile = path.join(testDir, "large.txt");
  fs.writeFileSync(smallFile, "small parallel test\n");
  fs.writeFileSync(largeFile, "P".repeat(16 * 1024));

  const convId = `conv-parallel-${Date.now()}`;

  try {
    const tasks = Array.from({ length: 8 }, (_, idx) =>
      runHook(hookFile, {
        conversationId: convId,
        cwd: testDir,
        toolCall: {
          name: "read_file",
          args: { Path: idx % 2 === 0 ? smallFile : largeFile }
        }
      })
    );
    const results = await Promise.all(tasks);
    for (let i = 0; i < results.length; i++) {
      assert.equal(results[i].decision, i % 2 === 0 ? "allow" : "deny");
    }
  } finally {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - excludes minified bundles from source allowlist and applies source ceiling to shell dumps", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-src-harden-"));
  const testDb = path.join(testDir, "test.db");
  const minJs = path.join(testDir, "bundle.min.js");
  const minCss = path.join(testDir, "styles.min.css");
  const srcTs = path.join(testDir, "feature.ts");

  fs.writeFileSync(minJs, "var x=1;\n".repeat(2500)); // ~22 KB
  fs.writeFileSync(minCss, "body{margin:0}\n".repeat(1600)); // ~22 KB
  fs.writeFileSync(srcTs, "export const v = 1;\n".repeat(1200)); // ~24 KB

  const env = { CONTEXT_MODE_DB_PATH: testDb, CONTEXT_MODE_SOURCE_MAX_BYTES: "65536" };

  try {
    // Minified bundles are excluded from source allowlist
    const resMinJs = await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: minJs } } }, env);
    assert.equal(resMinJs.decision, "deny");
    assert.ok(resMinJs.reason.includes("8 KB context limit"));

    const resMinCss = await runHook(hookFile, { cwd: testDir, toolCall: { name: "read_file", args: { Path: minCss } } }, env);
    assert.equal(resMinCss.decision, "deny");

    // Non-minified source file is allowed in both read_file and cat/Get-Content
    const resCatSrc = await runHook(hookFile, { cwd: testDir, toolCall: { name: "run_command", args: { CommandLine: `cat "${srcTs}"` } } }, env);
    assert.equal(resCatSrc.decision, "allow");

    // Minified bundle is still denied in cat/Get-Content
    const resCatMin = await runHook(hookFile, { cwd: testDir, toolCall: { name: "run_command", args: { CommandLine: `cat "${minJs}"` } } }, env);
    assert.equal(resCatMin.decision, "deny");
  } finally {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - adaptive getMaxLineRange and hardened run_command bypass checks", async () => {
  const { getMaxLineRange } = await import("../hooks/pre-tool-use.js");
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-cmd-harden-"));
  const testDb = path.join(testDir, "test.db");
  const hugeLog = path.join(testDir, "huge.log");
  fs.writeFileSync(hugeLog, "ERR line\n".repeat(3000)); // ~27 KB

  const env = { CONTEXT_MODE_DB_PATH: testDb };

  try {
    // Adaptive scaling: linear up to 32 KB, sublinear & capped at 2000 for very large limits
    assert.equal(getMaxLineRange(2048), 51);
    assert.equal(getMaxLineRange(8192), 205);
    assert.equal(getMaxLineRange(32768), 819);
    const at64k = getMaxLineRange(65536);
    assert.ok(at64k > 819 && at64k < 1300, `Expected tapered 64KB line range, got ${at64k}`);
    assert.equal(getMaxLineRange(1024 * 1024), 2000);

    // Chained command bypass attempt
    const resChain = await runHook(hookFile, { cwd: testDir, toolCall: { name: "run_command", args: { CommandLine: `cd "${testDir}" && cat huge.log` } } }, env);
    assert.equal(resChain.decision, "deny");

    // Select-Object without -First must not bypass
    const resSelect = await runHook(hookFile, { cwd: testDir, toolCall: { name: "run_command", args: { CommandLine: `Get-Content "${hugeLog}" | Select-Object *` } } }, env);
    assert.equal(resSelect.decision, "deny");

    // git log --author=user-1 must not match -1 count limiter
    const resGitAuthor = await runHook(hookFile, { cwd: testDir, toolCall: { name: "run_command", args: { CommandLine: "git log --author=user-1" } } }, env);
    assert.equal(resGitAuthor.decision, "deny");

    // curl with '>' inside quoted header must not bypass stdout check
    const resCurlQuote = await runHook(hookFile, { cwd: testDir, toolCall: { name: "run_command", args: { CommandLine: 'curl -H "X-Note: >" https://example.com/huge.txt' } } }, env);
    assert.equal(resCurlQuote.decision, "deny");

    // Bounded POSIX tail pipes and leading cat flags work cleanly
    const resTailBounded = await runHook(hookFile, { cwd: testDir, toolCall: { name: "run_command", args: { CommandLine: `cat "${hugeLog}" | tail -n 20` } } }, env);
    assert.equal(resTailBounded.decision, "allow");

    // tail -f and tail -n +1 must NOT bypass
    const resTailFollow = await runHook(hookFile, { cwd: testDir, toolCall: { name: "run_command", args: { CommandLine: `cat "${hugeLog}" | tail -f` } } }, env);
    assert.equal(resTailFollow.decision, "deny");
    const resTailFromStart = await runHook(hookFile, { cwd: testDir, toolCall: { name: "run_command", args: { CommandLine: `cat "${hugeLog}" | tail -n +1` } } }, env);
    assert.equal(resTailFromStart.decision, "deny");

    // cat -n on small file resolves the file rather than misparsing '-n' as path
    const smallFile = path.join(testDir, "small.log");
    fs.writeFileSync(smallFile, "ok\n");
    const resCatFlag = await runHook(hookFile, { cwd: testDir, toolCall: { name: "run_command", args: { CommandLine: `cat -n "${smallFile}"` } } }, env);
    assert.equal(resCatFlag.decision, "allow");

    // Hook invoked through symlinked plugin directory must still execute main() and deny oversized read
    const linkRoot = path.join(testDir, "symlinked-plugin");
    fs.symlinkSync(path.resolve("."), linkRoot, process.platform === "win32" ? "junction" : "dir");
    const linkedHook = path.join(linkRoot, "hooks", "pre-tool-use.js");
    const resLinked = await runHook(linkedHook, { cwd: testDir, toolCall: { name: "read_file", args: { Path: hugeLog } } }, env);
    assert.equal(resLinked.decision, "deny");
  } finally {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse hook - plugin and skill paths bypass read_file and inspectCommand; siblings are blocked", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-exempt-hooks-"));
  const fakeHome = path.join(testDir, "home");
  const repoDir = path.join(testDir, "repo");
  const testDb = path.join(testDir, "exempt.db");
  const largeContent = "E".repeat(12 * 1024); // > 8 KB cutoff

  const exemptFiles = [
    path.join(fakeHome, ".gemini", "config", "plugins", "demo-plugin", "rules.md"),
    path.join(repoDir, ".gemini", "plugins", "local-plugin", "manifest.md"),
    path.join(fakeHome, ".gemini", "config", "skills", "demo-skill", "SKILL.md"),
    path.join(repoDir, ".agents", "skills", "proj-skill", "SKILL.md"),
    path.join(repoDir, ".gemini", "skills", "gem-skill", "SKILL.md")
  ];

  const siblingNonExemptFiles = [
    path.join(fakeHome, ".gemini", "config", "plugins-evil", "payload.md"),
    path.join(repoDir, ".agents", "skills-old", "SKILL.md")
  ];

  for (const file of [...exemptFiles, ...siblingNonExemptFiles]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, largeContent);
  }

  const env = {
    CONTEXT_MODE_DB_PATH: testDb,
    HOME: fakeHome,
    USERPROFILE: fakeHome
  };

  try {
    // 1. All 5 plugin/skill paths bypass read_file and cat/Get-Content
    for (const file of exemptFiles) {
      const readRes = await runHook(hookFile, { cwd: repoDir, toolCall: { name: "read_file", args: { Path: file } } }, env);
      assert.equal(readRes.decision, "allow", `Expected read_file allow for ${file}`);

      const catRes = await runHook(hookFile, { cwd: repoDir, toolCall: { name: "run_command", args: { CommandLine: `cat "${file}"` } } }, env);
      assert.equal(catRes.decision, "allow", `Expected cat allow for ${file}`);

      const gcRes = await runHook(hookFile, { cwd: repoDir, toolCall: { name: "run_command", args: { CommandLine: `Get-Content "${file}"` } } }, env);
      assert.equal(gcRes.decision, "allow", `Expected Get-Content allow for ${file}`);
    }

    // 2. Non-exempt sibling paths over cutoff are denied
    for (const file of siblingNonExemptFiles) {
      const readRes = await runHook(hookFile, { cwd: repoDir, toolCall: { name: "read_file", args: { Path: file } } }, env);
      assert.equal(readRes.decision, "deny", `Expected read_file deny for sibling ${file}`);

      const catRes = await runHook(hookFile, { cwd: repoDir, toolCall: { name: "run_command", args: { CommandLine: `cat "${file}"` } } }, env);
      assert.equal(catRes.decision, "deny", `Expected cat deny for sibling ${file}`);
    }

    // 3. [DEF-04] Tilde (~/) paths in run_command expand against HOME/USERPROFILE (not cwd)
    const secretHomeFile = path.join(fakeHome, "large-secret.txt");
    fs.writeFileSync(secretHomeFile, largeContent);
    const tildeAllowRes = await runHook(
      hookFile,
      { cwd: repoDir, toolCall: { name: "run_command", args: { CommandLine: "cat ~/.gemini/config/plugins/demo-plugin/rules.md" } } },
      env
    );
    assert.equal(tildeAllowRes.decision, "allow", "Expected cat ~/.gemini/config/plugins/demo-plugin/rules.md to be allowed");

    const tildeDenyRes = await runHook(
      hookFile,
      { cwd: repoDir, toolCall: { name: "run_command", args: { CommandLine: "cat ~/large-secret.txt" } } },
      env
    );
    assert.equal(tildeDenyRes.decision, "deny", "Expected cat ~/large-secret.txt (>8 KB) to be intercepted");
  } finally {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("PreToolUse fast-path safety - built-in defaults stay exempt while removed custom paths enforce cutoff immediately", async () => {
  const hookFile = path.resolve("hooks/pre-tool-use.js");
  const { tryFastPathAllow } = await import("../hooks/pre-tool-use.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-fastpath-"));
  const fakeHome = path.join(testDir, "home");
  const repoDir = path.join(testDir, "repo");
  const testDb = path.join(testDir, "override.db");
  const pluginFile = path.join(fakeHome, ".gemini", "config", "plugins", "demo", "big.md");
  const uploadFile = path.join(repoDir, ".user_uploaded", "big.txt");
  const customSpecFile = path.join(repoDir, "docs", "specs", "architecture.md");

  fs.mkdirSync(path.dirname(pluginFile), { recursive: true });
  fs.mkdirSync(path.dirname(uploadFile), { recursive: true });
  fs.mkdirSync(path.dirname(customSpecFile), { recursive: true });
  fs.mkdirSync(path.join(repoDir, ".agents"), { recursive: true });
  fs.writeFileSync(pluginFile, "X".repeat(12 * 1024));
  fs.writeFileSync(uploadFile, "U".repeat(12 * 1024));
  fs.writeFileSync(customSpecFile, "S".repeat(12 * 1024));
  fs.writeFileSync(
    path.join(repoDir, ".agents", "context-mode.json"),
    JSON.stringify({ exemptPaths: ["docs/specs/"] })
  );

  const env = {
    CONTEXT_MODE_DB_PATH: testDb,
    HOME: fakeHome,
    USERPROFILE: fakeHome
  };

  // Before DB exists, fast-path allows both built-in defaults and configured custom paths
  assert.equal(
    tryFastPathAllow({ cwd: repoDir, toolCall: { name: "read_file", args: { Path: pluginFile } } }, env),
    true
  );
  assert.equal(
    tryFastPathAllow({ cwd: repoDir, toolCall: { name: "read_file", args: { Path: uploadFile } } }, env),
    true
  );
  assert.equal(
    tryFastPathAllow({ cwd: repoDir, toolCall: { name: "read_file", args: { Path: customSpecFile } } }, env),
    true
  );

  const store = new ContextModeStore({ dbPath: testDb, cwd: repoDir });
  const convId = "conv-custom-fastpath";
  try {
    // Removing a custom path in SQLite (or setting empty custom list) disables fast-path for that custom path
    store.setExemptPaths([], convId);

    // Built-in defaults remain unconditionally fast-path-allowed even when DB exists
    assert.equal(
      tryFastPathAllow({ cwd: repoDir, toolCall: { name: "read_file", args: { Path: pluginFile } } }, env),
      true
    );
    assert.equal(
      tryFastPathAllow({ cwd: repoDir, toolCall: { name: "read_file", args: { Path: uploadFile } } }, env),
      true
    );

    // Custom path must NOT short-circuit once DB exists and must be denied by PreToolUse
    assert.equal(
      tryFastPathAllow({ cwd: repoDir, toolCall: { name: "read_file", args: { Path: customSpecFile } } }, env),
      false
    );

    const specRes = await runHook(
      hookFile,
      { conversationId: convId, cwd: repoDir, toolCall: { name: "read_file", args: { Path: customSpecFile } } },
      env
    );
    assert.equal(specRes.decision, "deny");

    // Built-in default files are still allowed
    const pluginRes = await runHook(
      hookFile,
      { conversationId: convId, cwd: repoDir, toolCall: { name: "read_file", args: { Path: pluginFile } } },
      env
    );
    assert.deepEqual(pluginRes, { decision: "allow" });

    const uploadRes = await runHook(
      hookFile,
      { conversationId: convId, cwd: repoDir, toolCall: { name: "read_file", args: { Path: uploadFile } } },
      env
    );
    assert.deepEqual(uploadRes, { decision: "allow" });
  } finally {
    store.close();
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});

test("SessionStart & PreInvocation - dynamic exemptPaths summary and mid-session sig change detection", async () => {
  const sessionStartHook = path.resolve("hooks/session-start.js");
  const preInvocationHook = path.resolve("hooks/pre-invocation.js");
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-session-exempt-"));
  const testDb = path.join(testDir, "session.db");
  const convId = "conv-exempt-sig";
  const env = { CONTEXT_MODE_DB_PATH: testDb };

  const store = new ContextModeStore({ dbPath: testDb, cwd: testDir });
  try {
    // 1. Set a custom path globally before SessionStart (built-in defaults remain active)
    store.setExemptPaths(["docs/allowed-only/"], null);

    const startRes = await runHook(sessionStartHook, { conversationId: convId, cwd: testDir }, env);
    const startMsg = startRes.injectSteps[0].systemMessage.systemMessage;
    assert.ok(startMsg.includes("built-in exempt paths (uploads, plugins & skills) + custom (docs/allowed-only/)"));
    assert.equal(startMsg.includes(".user_uploaded/"), false);

    // 2. Unchanged config -> PreInvocation stays quiet
    const quietRes = await runHook(preInvocationHook, { conversationId: convId, cwd: testDir }, env);
    assert.deepEqual(quietRes, {});

    // 3. Mid-session custom exemptPaths addition -> PreInvocation announces update once
    store.addExemptPath("docs/new-path/", convId);
    const updateRes = await runHook(preInvocationHook, { conversationId: convId, cwd: testDir }, env);
    const updateMsg = updateRes.injectSteps[0].systemMessage.systemMessage;
    assert.ok(updateMsg.includes("[context-mode config update]"));
    assert.ok(updateMsg.includes("docs/new-path/"));

    // 4. Subsequent invocation with same exemptPaths stays quiet
    const quietAgain = await runHook(preInvocationHook, { conversationId: convId, cwd: testDir }, env);
    assert.deepEqual(quietAgain, {});

    // 5. Mid-session custom exemptPaths removal -> PreInvocation announces update once
    store.removeExemptPath("docs/new-path/", convId);
    const removeRes = await runHook(preInvocationHook, { conversationId: convId, cwd: testDir }, env);
    const removeMsg = removeRes.injectSteps[0].systemMessage.systemMessage;
    assert.ok(removeMsg.includes("[context-mode config update]"));
    assert.ok(removeMsg.includes("built-in exempt paths (uploads, plugins & skills) + custom (docs/allowed-only/)"));
    assert.equal(removeMsg.includes("docs/new-path/"), false);
  } finally {
    store.close();
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});
