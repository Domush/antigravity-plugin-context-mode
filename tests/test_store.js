import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import { ContextModeStore, DEFAULT_EXEMPT_PATHS, normalizeWorktree } from "../lib/store.js";

test("ContextModeStore - initialization, FTS5 schema, indexing, and RRF search", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const store = new ContextModeStore({ dbPath });

  try {
    const doc = store.doctor();
    assert.equal(doc.status, "HEALTHY");
    assert.equal(doc.allOk, true);

    const sampleText = `
      class FlightComputerService {
        calculateOrbitalVelocity(mass, radius) {
          const G = 6.67430e-11;
          return Math.sqrt((G * mass) / radius);
        }
      }
      export default FlightComputerService;
    `;

    const indexRes = store.indexContent({
      sessionId: "session-1",
      worktree: tmpDir,
      agent: "antigravity",
      kind: "content",
      label: "flight_computer.js",
      content: sampleText
    });

    assert.ok(indexRes.path);
    assert.equal(indexRes.chunkCount >= 1, true);
    assert.equal(indexRes.bytesTotal, Buffer.byteLength(sampleText, "utf8"));

    // BM25 / RRF Search: Porter search
    const searchRes = store.search({
      queries: ["calculateOrbitalVelocity"],
      worktree: tmpDir,
      sessionId: "session-1"
    });
    assert.ok(searchRes.hits.length >= 1);
    assert.ok(searchRes.hits[0].snippet.includes("calculateOrbitalVelocity"));

    // Trigram search: symbol substring
    const triRes = store.search({
      queries: ["6.67430e-11"],
      worktree: tmpDir,
      sessionId: "session-1"
    });
    assert.ok(triRes.hits.length >= 1);
    assert.ok(triRes.hits[0].snippet.includes("6.67430e-11"));

    // Event recording and stats
    store.recordEvent({
      sessionId: "session-1",
      worktree: tmpDir,
      agent: "antigravity",
      kind: "execution",
      tool: "ctx_execute",
      bytes: 2048,
      sandboxBytes: 2048,
      returnedBytes: 256
    });

    const stats = store.getStats("session-1");
    assert.equal(stats.calls, 1);
    assert.ok(stats.totalRawBytes >= 2048);
    assert.equal(stats.totalReturnedBytes, 256);
    assert.ok(stats.savingsPercent > 80);

    // Resume state
    const state = store.getResumeState("session-1");
    assert.equal(state.recentSources.length, 1);
    assert.equal(state.recentEvents.length, 1);

    // Chunks inspection by path
    const chunks = store.getSourceChunks(indexRes.path);
    assert.ok(chunks.length >= 1);
    assert.ok(chunks[0].body.includes("FlightComputerService"));

    // Purge
    const purgeRes = store.purge({ scope: "session", sessionId: "session-1" });
    assert.equal(purgeRes.ok, true);

    const statsAfterPurge = store.getStats("session-1");
    assert.equal(statsAfterPurge.calls, 0);

    // Active/Paused state toggle
    assert.equal(store.isPaused("session-1"), false);
    store.setPaused(true, "session-1");
    assert.equal(store.isPaused("session-1"), true);
    store.setPaused(false, "session-1");
    assert.equal(store.isPaused("session-1"), false);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ContextModeStore - file category toggles and custom extensions", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-test-cats-"));
  const dbPath = path.join(tmpDir, "test.db");
  const store = new ContextModeStore({ dbPath });

  try {
    const sid = "test-session-cats";

    // 1. Defaults: Standard media/doc categories active, code inactive
    const defaultCats = store.getExemptCategories(sid);
    assert.ok(defaultCats.includes("images"));
    assert.ok(defaultCats.includes("documents"));
    assert.ok(defaultCats.includes("models3d"));
    assert.ok(defaultCats.includes("music"));
    assert.ok(defaultCats.includes("video"));
    assert.ok(defaultCats.includes("archives"));
    assert.equal(defaultCats.includes("code"), false);

    const defaultCustoms = store.getCustomExemptExtensions(sid);
    assert.deepEqual(defaultCustoms, []);

    const defaultExts = store.getExemptExtensions(sid);
    assert.ok(defaultExts.includes(".png"));
    assert.ok(defaultExts.includes(".pdf"));
    assert.ok(defaultExts.includes(".blend"));
    assert.ok(defaultExts.includes(".mp3"));
    assert.equal(defaultExts.includes(".py"), false);

    // 2. Toggle code ON
    store.toggleExemptCategory("code", true, sid);
    assert.ok(store.getExemptCategories(sid).includes("code"));
    assert.ok(store.getExemptExtensions(sid).includes(".py"));
    assert.ok(store.getExemptExtensions(sid).includes(".js"));
    assert.ok(store.getExemptExtensions(sid).includes(".lua"));
    assert.ok(store.getExemptExtensions(sid).includes(".luau"));
    assert.ok(store.getExemptExtensions(sid).includes(".rb"));

    // 3. Toggle code OFF
    store.toggleExemptCategory("code", false, sid);
    assert.equal(store.getExemptCategories(sid).includes("code"), false);
    assert.equal(store.getExemptExtensions(sid).includes(".py"), false);

    // 4. Add custom extension
    store.addCustomExemptExtension(".parquet", sid);
    assert.deepEqual(store.getCustomExemptExtensions(sid), [".parquet"]);
    assert.ok(store.getExemptExtensions(sid).includes(".parquet"));

    // 5. Remove custom extension
    store.removeCustomExemptExtension(".parquet", sid);
    assert.deepEqual(store.getCustomExemptExtensions(sid), []);
    assert.equal(store.getExemptExtensions(sid).includes(".parquet"), false);

    // 6. Reset exemptions
    store.setExemptExtensions(null, sid);
    assert.deepEqual(store.getCustomExemptExtensions(sid), []);
    assert.equal(store.getExemptCategories(sid).includes("code"), false);
    assert.ok(store.getExemptCategories(sid).includes("images"));
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ContextModeStore - lifetime cutoff updates defaults for new sessions and new conversations", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-test-cutoff-"));
  const dbPath = path.join(tmpDir, "test.db");
  const store = new ContextModeStore({ dbPath });

  try {
    // 1. Initial defaults without any configuration should be 8192 (8 KB)
    assert.equal(store.getCutoff(null), 8192);
    assert.equal(store.getCutoff("app"), 8192);
    assert.equal(store.getCutoff("conv-1"), 8192);

    // 2. Change cutoff in lifetime (scope = "lifetime" / "all") to 4096 (4 KB)
    store.setCutoff(4096, "all");
    assert.equal(store.getCutoff(null), 4096);
    // New sessions and new conversations inherit this global lifetime default
    assert.equal(store.getCutoff("app"), 4096);
    assert.equal(store.getCutoff("conv-new"), 4096);
    assert.equal(store.hasCutoffOverride("conv-new"), false);
    assert.equal(store.hasCutoffOverride("app"), false);

    // 3. User sets a session-specific override (e.g. 16 KB) during an app session
    store.setCutoff(16384, "app");
    assert.equal(store.getCutoff("app"), 16384);
    assert.equal(store.hasCutoffOverride("app"), true);
    // Conversations in this session without an explicit override inherit the session cutoff
    assert.equal(store.getCutoff("conv-in-session"), 16384);

    // 4. User changes cutoff in lifetime to 2048 (2 KB).
    // This MUST change the defaults for new sessions and new conversations by clearing session-level overrides
    store.setCutoff(2048, "lifetime");
    assert.equal(store.getCutoff(null), 2048);
    assert.equal(store.getCutoff("app"), 2048);
    assert.equal(store.getCutoff("conv-brand-new"), 2048);
    assert.equal(store.hasCutoffOverride("app"), false);

    // 5. Test specific conversation override is preserved
    store.setCutoff(32768, "conv-custom");
    assert.equal(store.getCutoff("conv-custom"), 32768);
    assert.equal(store.hasCutoffOverride("conv-custom"), true);
    // New conversation still inherits lifetime default
    assert.equal(store.getCutoff("conv-another-new"), 2048);

    // 6. Test clearSessionOverrides()
    store.setCutoff(8192, "app");
    assert.equal(store.getCutoff("app"), 8192);
    store.clearSessionOverrides();
    // After session reset, session defaults back to lifetime cutoff (2048)
    assert.equal(store.getCutoff("app"), 2048);
    assert.equal(store.hasCutoffOverride("app"), false);

    // 7. Setting cutoff to 0 (disabled) in lifetime
    store.setCutoff(0, "all");
    assert.equal(store.getCutoff(null), 0);
    assert.equal(store.getCutoff("app"), 0);
    assert.equal(store.getCutoff("conv-disabled-test"), 0);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ContextModeStore - accurate context saved calculations without double-counting", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-test-savings-"));
  const dbPath = path.join(tmpDir, "test.db");
  const store = new ContextModeStore({ dbPath });

  try {
    const convId = "test-conv-savings";

    // 1. Record an execution event (produced 10,000 bytes raw, preview truncated to 2,000 bytes)
    // AND indexed into sources with kind: 'execution' (10,000 bytes)
    store.indexContent({
      sessionId: convId,
      worktree: tmpDir,
      agent: "antigravity",
      kind: "execution",
      label: "python script",
      content: "A".repeat(10000)
    });
    store.recordEvent({
      sessionId: convId,
      worktree: tmpDir,
      agent: "antigravity",
      kind: "execution",
      tool: "ctx_execute",
      bytes: 10000,
      sandboxBytes: 10000,
      returnedBytes: 2000
    });

    const s1 = store.getStats(convId);
    // Raw bytes must be exactly 10,000 (NOT double-counted to 20,000!)
    assert.equal(s1.totalRawBytes, 10000);
    assert.equal(s1.totalReturnedBytes, 2000);
    assert.equal(s1.keptOutBytes, 8000);
    assert.equal(s1.savingsPercent, 80.0);
    assert.equal(s1.tokensKeptOut, 2000);

    // 2. Record an interception event (blocked a 40,000 byte un-paged read)
    store.recordEvent({
      sessionId: convId,
      worktree: tmpDir,
      agent: "researcher-subagent",
      kind: "interception",
      tool: "read_file",
      bytes: 40000,
      sandboxBytes: 40000,
      returnedBytes: 0
    });

    const s2 = store.getStats(convId);
    assert.equal(s2.totalRawBytes, 50000);
    assert.equal(s2.totalReturnedBytes, 2000);
    assert.equal(s2.keptOutBytes, 48000);
    assert.equal(s2.savingsPercent, 96.0);
    assert.equal(s2.tokensKeptOut, 12000);

    // 3. Passthrough command event (returned everything, 0 saved, must not penalize other savings)
    store.recordEvent({
      sessionId: convId,
      worktree: tmpDir,
      agent: "antigravity",
      kind: "cmd",
      tool: "pwsh",
      bytes: 1500,
      sandboxBytes: 0,
      returnedBytes: 1500
    });

    const s3 = store.getStats(convId);
    assert.equal(s3.totalRawBytes, 51500);
    assert.equal(s3.totalReturnedBytes, 3500);
    assert.equal(s3.keptOutBytes, 48000); // 48,000 preserved, not reduced by the passthrough!
    assert.equal(s3.savingsPercent, 93.2);

    // 4. Verify getResumeState returns agent information for subagent
    const resume = store.getResumeState(convId, 10);
    assert.ok(resume.recentEvents.some(e => e.agent === "researcher-subagent"));
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ContextModeStore - net savings excludes indexed corpus, dedupes blocked reads, and subtracts search/guidance overhead", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-test-net-"));
  const dbPath = path.join(tmpDir, "test.db");
  const store = new ContextModeStore({ dbPath });

  try {
    const convId = "test-conv-net";

    // Indexed file from directory scan (must NOT count as savings)
    store.indexContent({
      sessionId: convId,
      worktree: tmpDir,
      agent: "antigravity",
      kind: "file",
      path: "src/huge.js",
      content: "X".repeat(25000)
    });

    // Blocked read retried twice on the same file: baseline counted ONCE (40,000),
    // guidance returned bytes counted on BOTH rows (legacy body fallback + explicit returnedBytes).
    store.recordEvent({
      sessionId: convId,
      worktree: tmpDir,
      agent: "antigravity",
      kind: "interception",
      tool: "read_file",
      path: "src/big.js",
      bytes: 40000,
      sandboxBytes: 40000,
      body: "A".repeat(200),
      returnedBytes: 0
    });
    store.recordEvent({
      sessionId: convId,
      worktree: tmpDir,
      agent: "antigravity",
      kind: "interception",
      tool: "read_file",
      path: "src/big.js",
      bytes: 40000,
      sandboxBytes: 40000,
      body: "B".repeat(300),
      returnedBytes: 300
    });

    // Search overhead (bytes == returnedBytes, sandboxBytes == 0): must subtract from keptOutBytes!
    store.recordEvent({
      sessionId: convId,
      worktree: tmpDir,
      agent: "antigravity",
      kind: "search",
      tool: "ctx_search",
      path: "src/big.js",
      bytes: 1500,
      sandboxBytes: 0,
      returnedBytes: 1500
    });

    const stats = store.getStats(convId, { worktree: tmpDir });
    assert.equal(stats.totalRawBytes, 40000);
    assert.equal(stats.totalReturnedBytes, 200 + 300 + 1500);
    assert.equal(stats.keptOutBytes, 38000);
    assert.equal(stats.savingsPercent, 95.0);
    assert.equal(stats.tokensKeptOut, 9500);
    assert.equal(stats.indexedBytes, 25000);
    assert.equal(stats.sourcesCount, 1);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ContextModeStore - max auto-index bytes cascade and resolveFileSourceId", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-test-autoindex-"));
  const dbPath = path.join(tmpDir, "test.db");
  const store = new ContextModeStore({ dbPath });

  try {
    const sid = "test-session-autoindex";

    // 1. Default max auto-index bytes scales as 5x cutoff, clamped to [250 KB, 2 MB]
    assert.equal(store.getMaxAutoIndexBytes(sid), 250 * 1024);
    assert.equal(store.getMaxAutoIndexBytes(null), 250 * 1024);

    // 1b. Scaling with session cutoff (64 KB -> 320 KB, 1 MB -> clamped to 2 MB, 0 -> clamped to 250 KB)
    store.setCutoff(64 * 1024, sid);
    assert.equal(store.getMaxAutoIndexBytes(sid), 5 * 64 * 1024);
    store.setCutoff(1024 * 1024, sid);
    assert.equal(store.getMaxAutoIndexBytes(sid), 2 * 1024 * 1024);
    store.setCutoff(0, sid);
    assert.equal(store.getMaxAutoIndexBytes(sid), 250 * 1024);
    store.setCutoff(8192, sid);

    // 2. Set lifetime limit to 10 MB
    store.setMaxAutoIndexBytes(10 * 1024 * 1024, "all");
    assert.equal(store.getMaxAutoIndexBytes(null), 10 * 1024 * 1024);
    assert.equal(store.getMaxAutoIndexBytes("new-session"), 10 * 1024 * 1024);

    // 3. Set session-specific override
    store.setMaxAutoIndexBytes(1 * 1024 * 1024, sid);
    assert.equal(store.getMaxAutoIndexBytes(sid), 1 * 1024 * 1024);
    assert.equal(store.getMaxAutoIndexBytes("new-session"), 10 * 1024 * 1024);

    // 4. Set to 0 (disabled)
    store.setMaxAutoIndexBytes(0, sid);
    assert.equal(store.getMaxAutoIndexBytes(sid), 0);

    // 5. Test resolveFileSourceId
    const projectDir = path.join(tmpDir, "my-project");
    fs.mkdirSync(projectDir, { recursive: true });
    const subFile = path.join(projectDir, "src", "index.ts");

    const relSourceId = store.resolveFileSourceId(subFile, projectDir);
    assert.equal(relSourceId, "src/index.ts");

    const outsideFile = path.join(tmpDir, "other", "config.json");
    const absSourceId = store.resolveFileSourceId(outsideFile, projectDir);
    assert.equal(absSourceId.includes("\\"), false); // Normalized with forward slashes
    assert.ok(absSourceId.endsWith("other/config.json"));

    // 6. Test idempotent re-indexing: old chunks are replaced, not duplicated
    const content1 = "First version with alpha keyword";
    const res1 = store.indexContent({
      path: "docs/readme.md",
      sessionId: sid,
      kind: "file",
      label: "docs/readme.md",
      content: content1
    });
    assert.equal(store.getSourceChunks("docs/readme.md").length, 1);
    assert.ok(store.search({ queries: ["alpha"], sessionId: sid }).hits.length >= 1);

    const content2 = "Second version with beta keyword replaced";
    const res2 = store.indexContent({
      path: "docs/readme.md",
      sessionId: sid,
      kind: "file",
      label: "docs/readme.md",
      content: content2
    });
    // Chunk count must still be 1 (not 2 from accumulating)
    assert.equal(store.getSourceChunks("docs/readme.md").length, 1);
    assert.ok(store.getSourceChunks("docs/readme.md")[0].body.includes("beta"));
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ContextModeStore - ensurePathIndexed and search with file and directory paths Just-In-Time", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-test-jit-"));
  const dbPath = path.join(tmpDir, "test.db");
  const store = new ContextModeStore({ dbPath });

  try {
    const sid = "test-session-jit";
    const subDir = path.join(tmpDir, "src", "services");
    fs.mkdirSync(subDir, { recursive: true });

    // 1. Unindexed file on disk
    const targetFile = path.join(subDir, "AuthService.ts");
    fs.writeFileSync(targetFile, "export class AuthService { authenticateUser(token: string) { return true; } }");

    // Search targeting path "src/services/AuthService.ts" before it has been explicitly indexed
    const res1 = store.search({
      queries: ["authenticateUser"],
      path: "src/services/AuthService.ts",
      sessionId: sid,
      worktree: tmpDir
    });

    assert.ok(res1.hits.length >= 1);
    assert.ok(res1.hits[0].snippet.includes("authenticateUser"));
    assert.equal(res1.hits[0].path, "src/services/AuthService.ts");

    // 2. Modify the file on disk (update mtime and content)
    // Ensure mtime changes by advancing time or writing new content
    const statBefore = fs.statSync(targetFile);
    fs.writeFileSync(targetFile, "export class AuthService { validateMfaChallenge(code: string) { return 42; } }");
    // Ensure mtimeMs is strictly greater
    fs.utimesSync(targetFile, statBefore.atimeMs / 1000 + 10, statBefore.mtimeMs / 1000 + 10);

    const res2 = store.search({
      queries: ["validateMfaChallenge"],
      path: "src/services/AuthService.ts",
      sessionId: sid,
      worktree: tmpDir
    });

    assert.ok(res2.hits.length >= 1);
    assert.ok(res2.hits[0].snippet.includes("validateMfaChallenge"));

    // 3. Search directory path "src/"
    const helperFile = path.join(tmpDir, "src", "helper.ts");
    fs.writeFileSync(helperFile, "export function superHelperToken() { return 999; }");

    const resDir = store.search({
      queries: ["superHelperToken"],
      path: "src/",
      sessionId: sid,
      worktree: tmpDir
    });

    assert.ok(resDir.hits.length >= 1);
    assert.ok(resDir.hits[0].snippet.includes("superHelperToken"));
    assert.equal(resDir.hits[0].path, "src/helper.ts");

    // 4. Search project root "." and "./" (must resolve to project root, not "/")
    const rootSubDir = path.join(tmpDir, "docs", "nested");
    fs.mkdirSync(rootSubDir, { recursive: true });
    fs.writeFileSync(
      path.join(rootSubDir, "capability.md"),
      "Permission Diff: No capability changes since installed version."
    );

    const resRootDot = store.search({
      queries: ["Permission Diff", "No capability changes since installed version"],
      path: ".",
      sessionId: sid,
      worktree: tmpDir
    });
    assert.ok(resRootDot.hits.length >= 1);
    assert.equal(resRootDot.hits[0].path, "docs/nested/capability.md");

    const resRootDotSlash = store.search({
      queries: ["No capability changes since installed version"],
      path: "./",
      sessionId: "other-session-id",
      worktree: tmpDir
    });
    assert.ok(resRootDotSlash.hits.length >= 1);
    assert.equal(resRootDotSlash.hits[0].path, "docs/nested/capability.md");
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ContextModeStore - legacy schema reset to clean v5 schema (composite PK, chunks_tri worktree, incremental auto_vacuum)", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-migrate-"));
  const dbPath = path.join(tmpDir, "legacy_v2.db");

  // Create legacy v2 database manually
  const rawDb = new DatabaseSync(dbPath);
  rawDb.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO meta(key, value) VALUES ('schema_version', '2');

    CREATE TABLE sources (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      worktree TEXT NOT NULL,
      agent TEXT NOT NULL,
      kind TEXT NOT NULL,
      label TEXT NOT NULL,
      bytes_total INTEGER NOT NULL DEFAULT 0,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      created_ts INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      accessed_ts INTEGER NOT NULL,
      mtime INTEGER DEFAULT 0
    );

    CREATE VIRTUAL TABLE chunks USING fts5(
      source_id UNINDEXED,
      session_id UNINDEXED,
      worktree UNINDEXED,
      agent UNINDEXED,
      ord UNINDEXED,
      body,
      title,
      tokenize = 'porter unicode61 remove_diacritics 2'
    );

    CREATE VIRTUAL TABLE chunks_tri USING fts5(
      source_id UNINDEXED,
      session_id UNINDEXED,
      ord UNINDEXED,
      body,
      tokenize = 'trigram'
    );
  `);
  rawDb.close();

  // Now open with ContextModeStore which resets legacy schema cleanly to v5
  const store = new ContextModeStore({ dbPath, cwd: tmpDir });
  try {
    store.open();

    const version = store.getMeta("schema_version");
    assert.equal(version, "5");

    const avRow = store.db.prepare("PRAGMA auto_vacuum").get();
    assert.equal(avRow.auto_vacuum, 2);

    const sourceInfo = store.db.prepare("PRAGMA table_info(sources)").all();
    const pkCols = sourceInfo.filter((c) => c.pk > 0).map((c) => c.name);
    assert.deepEqual(pkCols.sort(), ["path", "worktree"]);

    const triCols = store.db.prepare("PRAGMA table_info(chunks_tri)").all().map((c) => c.name);
    assert.ok(triCols.includes("worktree"));

    // Verify index and search work on fresh v5 database
    store.indexContent({
      path: "migrated/file.js",
      worktree: tmpDir,
      content: "export function migratedV5Function() { return 123; }",
      sessionId: "migrated-session"
    });

    const searchRes = store.search({
      queries: ["migratedV5Function"],
      path: "migrated/file.js",
      worktree: tmpDir,
      sessionId: "migrated-session"
    });

    assert.ok(searchRes.hits.length >= 1);
    assert.equal(searchRes.hits[0].path, "migrated/file.js");
    assert.ok(searchRes.hits[0].snippet.includes("migratedV5Function"));
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ContextModeStore - project isolation, no README collision, multi-dir path array, and scope: all override", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-iso-"));
  const dbPath = path.join(tmpRoot, "shared.db");
  const projA = path.join(tmpRoot, "project-a");
  const projB = path.join(tmpRoot, "project-b");
  fs.mkdirSync(path.join(projA, "src"), { recursive: true });
  fs.mkdirSync(path.join(projB, "src"), { recursive: true });

  fs.writeFileSync(path.join(projA, "README.md"), "# Project Alpha\nAlphaUniqueToken_9911");
  fs.writeFileSync(path.join(projB, "README.md"), "# Project Beta\nBetaUniqueToken_8822");
  fs.writeFileSync(path.join(projA, "src", "app.js"), "export const alphaSub = 'alpha_trigram_xyz';");
  fs.writeFileSync(path.join(projB, "src", "app.js"), "export const betaSub = 'beta_trigram_xyz';");

  const store = new ContextModeStore({ dbPath, cwd: projA });
  try {
    // Index both projects via JIT search
    const hitA = store.search({ queries: ["AlphaUniqueToken_9911"], path: "README.md", worktree: projA, sessionId: "sA" });
    const hitB = store.search({ queries: ["BetaUniqueToken_8822"], path: "README.md", worktree: projB, sessionId: "sB" });
    assert.equal(hitA.hits.length, 1);
    assert.equal(hitB.hits.length, 1);

    // Project A's README.md must still exist and not be overwritten by Project B's README.md
    const recheckA = store.search({ queries: ["AlphaUniqueToken_9911"], worktree: projA, sessionId: "sA" });
    assert.equal(recheckA.hits.length, 1);

    // Pathless default (scope: worktree) in Project A must NOT return Project B (Porter or Trigram)
    store.search({ queries: ["beta_trigram_xyz"], path: "src/", worktree: projB, sessionId: "sB" });
    const leakCheck = store.search({ queries: ["beta_trigram_xyz"], worktree: projA, sessionId: "sA" });
    assert.equal(leakCheck.hits.length, 0);

    // Explicit scope: "all" searches across all indexed projects
    const globalRes = store.search({ queries: ["BetaUniqueToken_8822"], scope: "all", worktree: projA, sessionId: "sA" });
    assert.equal(globalRes.hits.length, 1);

    // Multi-directory array path searches both projects explicitly without leaking into projA pathless searches
    const multiRes = store.search({
      queries: ["AlphaUniqueToken_9911", "beta_trigram_xyz"],
      path: [".", "../project-b/src"],
      worktree: projA,
      sessionId: "sA"
    });
    assert.equal(multiRes.hits.length, 2);

    const postMultiPathless = store.search({ queries: ["beta_trigram_xyz"], worktree: projA, sessionId: "sA" });
    assert.equal(postMultiPathless.hits.length, 0);
  } finally {
    store.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("ContextModeStore - scan depth guards, dot/ignored dirs, maxScanBytes guard, and TTL pruning", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-guards-"));
  const dbPath = path.join(tmpRoot, "guards.db");
  const proj = path.join(tmpRoot, "repo");
  fs.mkdirSync(path.join(proj, "a", "b", "c", "d"), { recursive: true });
  fs.mkdirSync(path.join(proj, ".hidden"), { recursive: true });
  fs.mkdirSync(path.join(proj, "Logs"), { recursive: true });

  fs.writeFileSync(path.join(proj, "a", "b", "top.js"), "const SHALLOW_TOKEN = 1;");
  fs.writeFileSync(path.join(proj, "a", "b", "c", "d", "deep.js"), "const DEEP_TOKEN_444 = 2;");
  fs.writeFileSync(path.join(proj, ".hidden", "secret.txt"), "const DOT_DIR_TOKEN = 3;");
  fs.writeFileSync(path.join(proj, "Logs", "app.log"), "const LOG_DIR_TOKEN = 4;");

  const store = new ContextModeStore({ dbPath, cwd: proj });
  try {
    // 1. Default depth 2 finds top.js (depth 2) and skips deeper dir + dot/Logs dirs
    const rootRes = store.search({
      queries: ["SHALLOW_TOKEN", "DEEP_TOKEN_444", "DOT_DIR_TOKEN", "LOG_DIR_TOKEN"],
      path: ".",
      worktree: proj,
      sessionId: "s1"
    });
    assert.equal(rootRes.hits.length, 1);
    assert.equal(rootRes.hits[0].path, "a/b/top.js");
    assert.ok(Array.isArray(rootRes.skippedDirs) && rootRes.skippedDirs.includes("a/b/c"));

    // 2. Prohibits depth > 2 on project root
    assert.throws(
      () => store.search({ queries: ["DEEP_TOKEN_444"], path: ".", depth: 4, worktree: proj, sessionId: "s1" }),
      /prohibited/i
    );

    // 3. Allows depth > 2 on explicit subdirectory
    const subRes = store.search({
      queries: ["DEEP_TOKEN_444"],
      path: "a/b",
      depth: 3,
      worktree: proj,
      sessionId: "s1"
    });
    assert.equal(subRes.hits.length, 1);
    assert.equal(subRes.hits[0].path, "a/b/c/d/deep.js");

    // 4. Explicitly passing dot dir or ignored dir searches it
    const dotRes = store.search({ queries: ["DOT_DIR_TOKEN"], path: ".hidden", worktree: proj, sessionId: "s1" });
    assert.equal(dotRes.hits.length, 1);
    const logRes = store.search({ queries: ["LOG_DIR_TOKEN"], path: "Logs", worktree: proj, sessionId: "s1" });
    assert.equal(logRes.hits.length, 1);

    // 4b. Respects .gitignore rules unless explicitly targeted
    fs.mkdirSync(path.join(proj, "storybook-static"), { recursive: true });
    fs.writeFileSync(path.join(proj, ".gitignore"), "storybook-static/\n*.generated.js\n");
    fs.writeFileSync(path.join(proj, "storybook-static", "bundle.js"), "const STORYBOOK_IGNORED_TOKEN = 5;");
    fs.writeFileSync(path.join(proj, "schema.generated.js"), "const GEN_IGNORED_TOKEN = 6;");

    const gitignoreRootRes = store.search({
      queries: ["STORYBOOK_IGNORED_TOKEN", "GEN_IGNORED_TOKEN"],
      path: ".",
      worktree: proj,
      sessionId: "s1"
    });
    assert.equal(gitignoreRootRes.hits.length, 0);

    const explicitStorybookRes = store.search({
      queries: ["STORYBOOK_IGNORED_TOKEN"],
      path: "storybook-static",
      worktree: proj,
      sessionId: "s1"
    });
    assert.equal(explicitStorybookRes.hits.length, 1);

    // 5. Pre-index maxScanBytes guard throws with subdirectory breakdown
    const bigDir = path.join(proj, "bulk", "assets");
    fs.mkdirSync(bigDir, { recursive: true });
    fs.writeFileSync(path.join(bigDir, "chunk1.txt"), "A".repeat(120 * 1024));
    fs.mkdirSync(path.join(proj, ".agents"), { recursive: true });
    fs.writeFileSync(
      path.join(proj, ".agents", "context-mode.json"),
      JSON.stringify({ maxScanBytes: 50 * 1024 })
    );
    assert.throws(
      () => store.search({ queries: ["anything"], path: "bulk", worktree: proj, sessionId: "s1" }),
      /maxScanBytes/i
    );

    // 6. TTL pruning removes expired files, deleted files, expired outputs, and old events
    const oldTs = Date.now() - 35 * 86400000;
    const oldOutputTs = Date.now() - 65 * 86400000;
    store.db.prepare("UPDATE sources SET accessed_ts = ? WHERE worktree = ? AND path = ?").run(oldTs, normalizeWorktree(proj), "a/b/top.js");
    store.indexContent({ sessionId: "s1", worktree: proj, kind: "execution", path: "cmd://old", content: "old output" });
    store.db.prepare("UPDATE sources SET accessed_ts = ? WHERE path = 'cmd://old'").run(oldOutputTs);
    const oldEvIso = new Date(oldOutputTs).toISOString();
    store.db.prepare("INSERT INTO events (session_id, worktree, agent, kind, created_at) VALUES ('s1', ?, 'ag', 'tool', ?)").run(normalizeWorktree(proj), oldEvIso);

    const pruneRes = store.pruneDatabase({ cwd: proj, runVacuum: true });
    assert.ok(pruneRes.deletedSources >= 2);
    assert.ok(pruneRes.deletedEvents >= 1);
  } finally {
    store.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("ContextModeStore - exemptPaths CRUD, scope precedence, dynamic summary, and validation", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-store-exempt-"));
  const dbPath = path.join(tmpRoot, "store", "exempt.db");
  const projDir = path.join(tmpRoot, "repo");
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.mkdirSync(path.join(projDir, ".agents"), { recursive: true });

  const prevEnv = process.env.CONTEXT_MODE_EXEMPT_PATHS;
  delete process.env.CONTEXT_MODE_EXEMPT_PATHS;

  const store = new ContextModeStore({ dbPath, cwd: projDir });

  try {
    // 1. Default scope: always all 8 built-in defaults, zero custom paths
    assert.deepEqual(store.getCustomExemptPaths("conv-1", { cwd: projDir, env: {} }), []);
    assert.deepEqual(store.getExemptPaths("conv-1", { cwd: projDir, env: {} }), [...DEFAULT_EXEMPT_PATHS]);

    // 2. Config layer (project .agents/context-mode.json merges custom paths onto defaults)
    fs.writeFileSync(
      path.join(projDir, ".agents", "context-mode.json"),
      JSON.stringify({ exemptPaths: ["docs/project-only/"] })
    );
    assert.deepEqual(store.getCustomExemptPaths("conv-1", { cwd: projDir, env: {} }), ["docs/project-only/"]);
    const configList = store.getExemptPaths("conv-1", { cwd: projDir, env: {} });
    assert.ok(configList.includes("docs/project-only/"));
    for (const def of DEFAULT_EXEMPT_PATHS) {
      assert.ok(configList.includes(def));
    }

    // 3. Global SQLite override beats config custom paths while preserving all 8 defaults
    store.setExemptPaths(["docs/global-override/"], null);
    assert.deepEqual(store.getCustomExemptPaths(null, { cwd: projDir, env: {} }), ["docs/global-override/"]);
    assert.deepEqual(store.getExemptPaths(null, { cwd: projDir, env: {} }), [...DEFAULT_EXEMPT_PATHS, "docs/global-override/"]);
    assert.deepEqual(store.getExemptPaths("conv-1", { cwd: projDir, env: {} }), [...DEFAULT_EXEMPT_PATHS, "docs/global-override/"]);

    // 4. CONTEXT_MODE_EXEMPT_PATHS env beats global override while preserving all 8 defaults
    assert.deepEqual(
      store.getCustomExemptPaths("conv-1", { cwd: projDir, env: { CONTEXT_MODE_EXEMPT_PATHS: "docs/env-win/" } }),
      ["docs/env-win/"]
    );
    assert.deepEqual(
      store.getExemptPaths("conv-1", { cwd: projDir, env: { CONTEXT_MODE_EXEMPT_PATHS: "docs/env-win/" } }),
      [...DEFAULT_EXEMPT_PATHS, "docs/env-win/"]
    );

    // 5. App override beats env and global while preserving all 8 defaults
    store.setExemptPaths(["docs/app-override/"], "app");
    assert.deepEqual(
      store.getCustomExemptPaths("conv-1", { cwd: projDir, env: { CONTEXT_MODE_EXEMPT_PATHS: "docs/env-win/" } }),
      ["docs/app-override/"]
    );
    assert.deepEqual(
      store.getExemptPaths("conv-1", { cwd: projDir, env: { CONTEXT_MODE_EXEMPT_PATHS: "docs/env-win/" } }),
      [...DEFAULT_EXEMPT_PATHS, "docs/app-override/"]
    );

    // 6. Session override beats app, env, global, config, and default
    store.setExemptPaths(["docs/session-override/"], "conv-1");
    assert.deepEqual(
      store.getCustomExemptPaths("conv-1", { cwd: projDir, env: { CONTEXT_MODE_EXEMPT_PATHS: "docs/env-win/" } }),
      ["docs/session-override/"]
    );
    assert.deepEqual(
      store.getExemptPaths("conv-1", { cwd: projDir, env: { CONTEXT_MODE_EXEMPT_PATHS: "docs/env-win/" } }),
      [...DEFAULT_EXEMPT_PATHS, "docs/session-override/"]
    );
    // Sibling conversation still sees app override
    assert.deepEqual(
      store.getCustomExemptPaths("conv-2", { cwd: projDir, env: { CONTEXT_MODE_EXEMPT_PATHS: "docs/env-win/" } }),
      ["docs/app-override/"]
    );
    assert.deepEqual(
      store.getExemptPaths("conv-2", { cwd: projDir, env: { CONTEXT_MODE_EXEMPT_PATHS: "docs/env-win/" } }),
      [...DEFAULT_EXEMPT_PATHS, "docs/app-override/"]
    );

    // 7. addExemptPath / removeExemptPath / deduplication on custom paths
    const afterAdd = store.addExemptPath("docs/extra/", "conv-1");
    assert.deepEqual(afterAdd, [...DEFAULT_EXEMPT_PATHS, "docs/session-override/", "docs/extra/"]);
    const afterDupAdd = store.addExemptPath("docs\\extra\\", "conv-1");
    assert.equal(afterDupAdd.length, DEFAULT_EXEMPT_PATHS.length + 2);

    const afterRemove = store.removeExemptPath("docs/session-override/", "conv-1");
    assert.deepEqual(afterRemove, [...DEFAULT_EXEMPT_PATHS, "docs/extra/"]);

    // 8. Dynamic getExemptSummary reflects concise built-in + custom wording
    const summaryCustom = store.getExemptSummary("conv-1", { cwd: projDir });
    assert.ok(summaryCustom.includes("built-in exempt paths (uploads, plugins & skills) + custom (docs/extra/)"));
    assert.equal(summaryCustom.includes(".user_uploaded/"), false);

    // 9. setExemptPaths([]) and resetExemptPaths clear custom paths while keeping all 8 defaults active
    const afterEmpty = store.setExemptPaths([], "conv-1");
    assert.deepEqual(store.getCustomExemptPaths("conv-1", { cwd: projDir }), []);
    assert.deepEqual(afterEmpty, [...DEFAULT_EXEMPT_PATHS]);

    const summaryDefaultOnly = store.getExemptSummary("conv-1", { cwd: projDir });
    assert.ok(summaryDefaultOnly.includes("built-in exempt paths (uploads, plugins & skills)"));
    assert.equal(summaryDefaultOnly.includes("+ custom"), false);

    store.addExemptPath("docs/temp-custom/", "conv-1");
    const afterReset = store.resetExemptPaths("conv-1");
    assert.deepEqual(store.getCustomExemptPaths("conv-1", { cwd: projDir }), []);
    assert.deepEqual(afterReset, [...DEFAULT_EXEMPT_PATHS]);

    // Built-in defaults (including trailing-slash variants) cannot be added or removed
    for (const defPath of ["/.user_uploaded/", "~/.gemini/config/plugins/", "~/.gemini/config/plugins", "/.agents/skills"]) {
      assert.throws(
        () => store.addExemptPath(defPath, "conv-1"),
        /already exempt by default/
      );
      assert.throws(
        () => store.removeExemptPath(defPath, "conv-1"),
        /cannot be removed/
      );
    }

    // 10. setExemptPaths(null) clears override and falls back to app scope
    const afterClear = store.setExemptPaths(null, "conv-1");
    assert.deepEqual(store.getCustomExemptPaths("conv-1", { cwd: projDir, env: {} }), ["docs/app-override/"]);
    assert.deepEqual(afterClear, [...DEFAULT_EXEMPT_PATHS, "docs/app-override/"]);

    // [DEF-02] Corrupt JSON in exempt_paths:global logs to stderr and falls back cleanly
    const origStderrWrite = process.stderr.write.bind(process.stderr);
    let capturedStderr = "";
    process.stderr.write = (chunk) => {
      capturedStderr += String(chunk);
      return true;
    };
    try {
      store.setMeta("exempt_paths:global", "{not-valid-json");
      const fallback = store.getExemptPaths(null, { cwd: projDir, env: {} });
      assert.ok(fallback.includes("docs/project-only/"));
      assert.ok(capturedStderr.includes("Failed to parse stored exempt paths"));
    } finally {
      process.stderr.write = origStderrWrite;
    }

    // 11. Negative paths: invalid/root entries throw explicit errors
    for (const bad of ["", "   ", "/", "~/", "C:/", "\\\\server"]) {
      assert.throws(() => store.addExemptPath(bad, "conv-1"));
      assert.throws(() => store.setExemptPaths([bad], "conv-1"));
    }
    assert.throws(() => store.addExemptPath(123, "conv-1"), TypeError);
    assert.throws(() => store.setExemptPaths(123, "conv-1"), TypeError);
  } finally {
    if (prevEnv !== undefined) {
      process.env.CONTEXT_MODE_EXEMPT_PATHS = prevEnv;
    } else {
      delete process.env.CONTEXT_MODE_EXEMPT_PATHS;
    }
    store.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
