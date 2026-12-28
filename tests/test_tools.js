import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { ContextModeStore } from "../lib/store.js";
import { createTools } from "../lib/tools.js";

test("Tools suite - ctx_execute, ctx_search (JIT indexing), ctx_stats", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-tools-"));
  const dbPath = path.join(tmpDir, "tools.db");
  const store = new ContextModeStore({ dbPath });

  const tools = createTools({
    store,
    getCwd: () => tmpDir,
    getSessionId: () => "tools-session"
  });

  try {
    // 1. ctx_execute
    const execRes = await tools.ctx_execute({
      language: "javascript",
      code: "console.log('ANTIGRAVITY_SANDBOX_OUTPUT_123');",
      intent: "Verify sandbox execution"
    });

    assert.equal(execRes.ok, true);
    assert.ok(execRes.output.includes("ANTIGRAVITY_SANDBOX_OUTPUT_123"));
    assert.ok(execRes.path);

    // 2. ctx_index is completely removed
    assert.equal(tools.ctx_index, undefined);

    // 3. ctx_search with Just-In-Time auto-indexing of unindexed file
    const sampleFile = path.join(tmpDir, "physics.js");
    fs.writeFileSync(sampleFile, "export function calculateOrbitalVelocity(mass, radius) { return 7800; }");

    const searchRes1 = await tools.ctx_search({
      queries: ["calculateOrbitalVelocity"],
      path: "physics.js"
    });
    assert.ok(searchRes1.hits.length >= 1);
    assert.ok(searchRes1.hits[0].snippet.includes("calculateOrbitalVelocity"));
    assert.equal(searchRes1.hits[0].path, "physics.js");

    // 4. ctx_search updates JIT when file is modified
    fs.writeFileSync(sampleFile, "export function calculateEscapeVelocity(mass, radius) { return 11200; }");
    const searchRes2 = await tools.ctx_search({
      queries: ["calculateEscapeVelocity"],
      path: "physics.js"
    });
    assert.ok(searchRes2.hits.length >= 1);
    assert.ok(searchRes2.hits[0].snippet.includes("calculateEscapeVelocity"));

    // 5. ctx_search on directory path
    const srcDir = path.join(tmpDir, "sub");
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, "module.js"), "const SUPER_TOKEN_X99 = 42;");

    const searchDirRes = await tools.ctx_search({
      queries: ["SUPER_TOKEN_X99"],
      path: "sub/"
    });
    assert.ok(searchDirRes.hits.length >= 1);
    assert.ok(searchDirRes.hits[0].snippet.includes("SUPER_TOKEN_X99"));

    // 6. ctx_search with reverse: true for tail-first log searching
    const logFile = path.join(tmpDir, "Editor.log");
    // Generate multi-chunk log (> 4096 bytes per section to ensure multiple chunks)
    const logChunk0 = "[08:00:00] ERROR: Early morning worker hiccup\n" + "normal log info padding line\n".repeat(200);
    const logChunk1 = "[14:00:00] ERROR: Afternoon network timeout\n" + "normal log info padding line\n".repeat(200);
    const logChunk2 = "[19:00:00] ERROR: LATEST_FATAL_CRASH_PANIC at shutdown\n" + "normal log info padding line\n".repeat(200);
    fs.writeFileSync(logFile, logChunk0 + "\n" + logChunk1 + "\n" + logChunk2);

    const reverseRes = await tools.ctx_search({
      queries: ["ERROR"],
      path: "Editor.log",
      reverse: true,
      limit: 3
    });

    assert.ok(reverseRes.hits.length >= 2);
    assert.equal(reverseRes.reverse, true);
    // The top hit must be the newest log chunk from the bottom of the file
    assert.ok(reverseRes.hits[0].snippet.includes("LATEST_FATAL_CRASH_PANIC"));

    // 7. ctx_stats
    const statsRes = await tools.ctx_stats();
    assert.ok(statsRes.report.includes("Antigravity context-mode stats"));
    assert.ok(statsRes.report.includes("Active Read Cutoff:"));
    assert.ok(statsRes.report.includes("Preview Limit:"));
    assert.ok(statsRes.report.includes("Directory Scan Cap:"));
    assert.ok(statsRes.report.includes("Database Size:"));
    assert.ok(statsRes.report.includes("Exempt Categories:"));
    assert.ok(statsRes.report.includes("Exempt Paths:"));
    assert.ok(statsRes.report.includes("Built-in (uploads, plugins & skills)"));
    assert.ok(statsRes.stats.calls >= 1);
    assert.equal(statsRes.stats.activeCutoffBytes, 8192);
    assert.equal(statsRes.stats.previewLimitBytes, 4096);
    assert.equal(statsRes.stats.respectGitignore, true);
    assert.ok(statsRes.stats.exemptCategories.includes("images"));
    assert.ok(statsRes.stats.exemptExtensions.includes(".png"));
    assert.ok(statsRes.stats.exemptExtensions.includes(".pdf"));
    assert.deepEqual(statsRes.stats.customExemptPaths, []);
    assert.equal(Array.isArray(statsRes.stats.exemptPaths), true);
    assert.equal(statsRes.stats.exemptPaths.length, 8);
    assert.ok(statsRes.stats.exemptPaths.includes("/.user_uploaded/"));
    assert.ok(statsRes.stats.exemptPaths.includes("~/.gemini/config/plugins/"));
    assert.ok(statsRes.stats.exemptPaths.includes("/.agents/skills/"));

    // 8. ctx_doctor
    const docRes = await tools.ctx_doctor();
    assert.equal(docRes.doctor.status, "HEALTHY");
    assert.equal(docRes.doctor.activeCutoffBytes, 8192);
    assert.ok(docRes.doctor.exemptCategories.includes("images"));
    assert.ok(docRes.doctor.exemptExtensionsCount > 0);
    assert.deepEqual(docRes.doctor.customExemptPaths, []);
    assert.equal(Array.isArray(docRes.doctor.exemptPaths), true);
    assert.equal(docRes.doctor.exemptPathsCount, docRes.doctor.exemptPaths.length);
    assert.equal(docRes.doctor.exemptPathsCount, 8);
    assert.ok(docRes.doctor.exemptPaths.includes("~/.gemini/config/skills/"));

    // 8b. Adding a custom exempt path surfaces in both customExemptPaths and report
    store.addExemptPath("docs/specs/", "tools-session");
    const customStatsRes = await tools.ctx_stats();
    assert.deepEqual(customStatsRes.stats.customExemptPaths, ["docs/specs/"]);
    assert.ok(customStatsRes.report.includes("Built-in + docs/specs/"));
    const customDocRes = await tools.ctx_doctor();
    assert.deepEqual(customDocRes.doctor.customExemptPaths, ["docs/specs/"]);
    assert.equal(customDocRes.doctor.exemptPathsCount, 9);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Tools suite - ctx_stats scope auto/session/all and reset behavior", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-tools-scope-"));
  const dbPath = path.join(tmpDir, "scope.db");
  const store = new ContextModeStore({ dbPath });

  let activeSession = "session-alpha";
  const tools = createTools({
    store,
    getCwd: () => tmpDir,
    getSessionId: () => activeSession
  });

  try {
    await tools.ctx_execute({
      language: "javascript",
      code: "console.log('ALPHA_STATS_RUN');",
      intent: "Seed session alpha"
    });

    const alphaStats = await tools.ctx_stats();
    assert.equal(alphaStats.stats.statsScope, "session");
    assert.ok(alphaStats.stats.calls >= 1);

    // Switch to a brand new empty session
    activeSession = "session-beta";

    const autoStats = await tools.ctx_stats();
    assert.equal(autoStats.stats.statsScope, "all-time");
    assert.equal(autoStats.stats.statsScopeDetail, "all-time (no activity in this session yet)");
    assert.ok(autoStats.stats.calls >= 1);
    assert.ok(autoStats.report.includes("Stats Scope:           all-time (no activity in this session yet)"));

    const sessionOnly = await tools.ctx_stats({ scope: "session" });
    assert.equal(sessionOnly.stats.statsScope, "session");
    assert.equal(sessionOnly.stats.calls, 0);

    const allOnly = await tools.ctx_stats({ scope: "all" });
    assert.equal(allOnly.stats.statsScope, "all-time");
    assert.ok(allOnly.stats.calls >= 1);

    // reset: true stays on the reset session even in auto mode
    const afterReset = await tools.ctx_stats({ reset: true });
    assert.equal(afterReset.stats.statsScope, "session");
    assert.equal(afterReset.stats.calls, 0);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
