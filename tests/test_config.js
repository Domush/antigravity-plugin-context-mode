import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DEFAULT_CONFIG, loadConfig, computeDefaultAutoIndexBytes, computeDefaultScanBytes, computePreviewLimitBytes } from "../lib/config.js";
import { resolveSharedSessionId } from "../hooks/pre-tool-use.js";

test("Config loader - layered precedence (defaults < global JSON < .agents/context-mode.json < env vars)", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-config-"));
  const dbPath = path.join(tmpRoot, "store", "context.db");
  const projDir = path.join(tmpRoot, "my-repo");
  fs.mkdirSync(path.join(projDir, ".agents"), { recursive: true });

  try {
    // 1. Auto-creates default global context-mode.json next to dbPath
    const cfg1 = loadConfig({ cwd: projDir, dbPath, env: {}, createGlobalIfMissing: true });
    const globalJsonPath = path.join(tmpRoot, "store", "context-mode.json");
    assert.equal(fs.existsSync(globalJsonPath), true);
    assert.equal(cfg1.maxDatabaseSizeMB, 500);
    assert.equal(cfg1.maxIndexedFileAgeDays, 30);
    assert.equal(cfg1.maxCommandOutputAgeDays, 60);
    assert.equal(cfg1.skipDotDirectories, true);
    assert.equal(cfg1.respectGitignore, true);
    assert.equal(cfg1.defaultScanDepth, 2);

    // 2. Global JSON overrides defaults
    fs.writeFileSync(
      globalJsonPath,
      JSON.stringify({
        maxReadBytes: 16384,
        maxDatabaseSizeMB: 250,
        maxIndexedFileAgeDays: 14,
        skipDotDirectories: false
      })
    );
    const cfg2 = loadConfig({ cwd: projDir, dbPath, env: {} });
    assert.equal(cfg2.maxReadBytes, 16384);
    assert.equal(cfg2.maxDatabaseSizeMB, 250);
    assert.equal(cfg2.maxIndexedFileAgeDays, 14);
    assert.equal(cfg2.skipDotDirectories, false);
    assert.ok(cfg2.ignoredDirs.includes(".git"));

    // 3. Per-project .agents/context-mode.json overrides global JSON
    fs.writeFileSync(
      path.join(projDir, ".agents", "context-mode.json"),
      JSON.stringify({
        maxReadBytes: 32768,
        maxDatabaseSizeMB: 750,
        maxScanBytes: 0,
        defaultSearchScope: "session"
      })
    );
    const cfg3 = loadConfig({ cwd: projDir, dbPath, env: {} });
    assert.equal(cfg3.maxReadBytes, 32768);
    assert.equal(cfg3.maxDatabaseSizeMB, 750);
    assert.equal(cfg3.maxScanBytes, 0);
    assert.equal(cfg3.defaultSearchScope, "session");
    assert.equal(cfg3.maxIndexedFileAgeDays, 14); // inherited from global

    // 4. Environment variables override per-project and global JSON
    const cfg4 = loadConfig({
      cwd: projDir,
      dbPath,
      env: {
        CONTEXT_MODE_MAX_READ_BYTES: "4096",
        CONTEXT_MODE_MAX_DATABASE_SIZE_MB: "1024",
        CONTEXT_MODE_SKIP_DOT_DIRECTORIES: "true"
      }
    });
    assert.equal(cfg4.maxReadBytes, 4096);
    assert.equal(cfg4.maxDatabaseSizeMB, 1024);
    assert.equal(cfg4.skipDotDirectories, true);

    // 5. Dynamic defaults for auto-index & pre-index scan limits
    assert.equal(computeDefaultAutoIndexBytes(8192), 250 * 1024);
    assert.equal(computeDefaultAutoIndexBytes(64 * 1024), 5 * 64 * 1024);
    assert.equal(computeDefaultAutoIndexBytes(1024 * 1024), 2 * 1024 * 1024);
    assert.equal(computeDefaultScanBytes(8192), 2 * 1024 * 1024);
    assert.equal(computeDefaultScanBytes(32 * 1024), 250 * 32 * 1024);
    assert.equal(computeDefaultScanBytes(128 * 1024), 10 * 1024 * 1024);

    // 6. Preview limit scales at 0.5x cutoff clamped [1 KB, 16 KB]
    assert.equal(computePreviewLimitBytes(8192), 4096);
    assert.equal(computePreviewLimitBytes(2048), 1024);
    assert.equal(computePreviewLimitBytes(1024), 1024);
    assert.equal(computePreviewLimitBytes(65536), 16384);
    assert.equal(computePreviewLimitBytes(0), 4096);
    assert.equal(computePreviewLimitBytes(8192, 6144), 6144);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("Session resolution - never falls back to global 'default' across projects", () => {
  const prevRoot = process.env.ANTIGRAVITY_ROOT_CONVERSATION_ID;
  const prevParent = process.env.ANTIGRAVITY_PARENT_CONVERSATION_ID;
  const prevConv = process.env.ANTIGRAVITY_CONVERSATION_ID;
  delete process.env.ANTIGRAVITY_ROOT_CONVERSATION_ID;
  delete process.env.ANTIGRAVITY_PARENT_CONVERSATION_ID;
  delete process.env.ANTIGRAVITY_CONVERSATION_ID;

  try {
    const sidA = resolveSharedSessionId({ cwd: "C:\\proj-alpha" });
    const sidB = resolveSharedSessionId({ cwd: "C:\\proj-beta" });
    assert.notEqual(sidA, "default");
    assert.notEqual(sidB, "default");
    assert.notEqual(sidA, sidB);
    assert.ok(sidA.startsWith("unscoped:"));
  } finally {
    if (prevRoot !== undefined) process.env.ANTIGRAVITY_ROOT_CONVERSATION_ID = prevRoot;
    if (prevParent !== undefined) process.env.ANTIGRAVITY_PARENT_CONVERSATION_ID = prevParent;
    if (prevConv !== undefined) process.env.ANTIGRAVITY_CONVERSATION_ID = prevConv;
  }
});
