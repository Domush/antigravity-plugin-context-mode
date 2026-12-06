import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { ContextModeStore } from "../lib/store.js";
import {
  WINDOWS_POWERSHELL_COMMAND,
  parsePsLstart,
  parsePsEtimeToMs,
  parseUnixProcessList,
  getUnixProcessStartTime,
  detectAppStartTime,
  syncAppSessionState
} from "../lib/process-start-time.js";

function createTestLogger() {
  const warnings = [];
  const debugs = [];
  return {
    warnings,
    debugs,
    warn(msg) {
      warnings.push(String(msg));
    },
    debug(msg) {
      debugs.push(String(msg));
    }
  };
}

function makeEnoentError(cmd) {
  const err = new Error(`spawnSync ${cmd} ENOENT`);
  err.code = "ENOENT";
  return err;
}

test("parsePsLstart - parses standard C-locale timestamps and rejects invalid inputs", () => {
  const singleDigitDay = parsePsLstart("  Sun Dec  6 16:57:51 2026  \n");
  assert.equal(singleDigitDay, Date.parse("Sun Dec 6 16:57:51 2026"));

  const doubleDigitDay = parsePsLstart("Mon Oct 12 09:05:03 2026\n");
  assert.equal(doubleDigitDay, Date.parse("Mon Oct 12 09:05:03 2026"));

  const leapDay = parsePsLstart("Thu Feb 29 23:59:59 2024");
  assert.equal(leapDay, Date.parse("Thu Feb 29 23:59:59 2024"));

  // Reject calendar rollover, impossible clock values, localized non-English output, and empty strings
  assert.equal(parsePsLstart("Sun Feb 31 16:57:51 2026"), null);
  assert.equal(parsePsLstart("Sun Dec  6 25:00:00 2026"), null);
  assert.equal(parsePsLstart("日 12  6 16:57:51 2026"), null);
  assert.equal(parsePsLstart(""), null);
  assert.equal(parsePsLstart(null), null);
});

test("parsePsEtimeToMs - parses mm:ss, hh:mm:ss, and dd-hh:mm:ss formats accurately", () => {
  assert.equal(parsePsEtimeToMs("00:00"), 0);
  assert.equal(parsePsEtimeToMs("  36:43 \n"), (36 * 60 + 43) * 1000);
  assert.equal(parsePsEtimeToMs("01:23:45"), ((1 * 60 + 23) * 60 + 45) * 1000);
  assert.equal(parsePsEtimeToMs("3-04:05:06"), (((3 * 24 + 4) * 60 + 5) * 60 + 6) * 1000);
  assert.equal(parsePsEtimeToMs("12-00:00:01"), (((12 * 24) * 60) * 60 + 1) * 1000);

  // Reject malformed strings
  assert.equal(parsePsEtimeToMs("3-05:06"), null);
  assert.equal(parsePsEtimeToMs("0-24:00:00"), null);
  assert.equal(parsePsEtimeToMs("12:60"), null);
  assert.equal(parsePsEtimeToMs("01:60:00"), null);
  assert.equal(parsePsEtimeToMs("1-24:00:00"), null);
  assert.equal(parsePsEtimeToMs("-05:00"), null);
  assert.equal(parsePsEtimeToMs("ELAPSED\n36:43"), null);
  assert.equal(parsePsEtimeToMs(""), null);
});

test("parseUnixProcessList - extracts Antigravity and language_server PIDs on macOS and Linux", () => {
  const macPsOutput = [
    "  PID COMM",
    " 2073 /Applications/Antigravity.app/Contents/MacOS/Antigravity",
    " 2077 /Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper",
    " 2288 /Applications/Antigravity.app/Contents/Resources/bin/language_server",
    " 2299 /Users/demo/My Apps/Antigravity.app/Contents/Resources/bin/language_server_macos_arm",
    " 3001 /usr/local/bin/node"
  ].join("\n");

  assert.deepEqual(parseUnixProcessList(macPsOutput), [2073, 2288, 2299]);

  const linuxPsOutput = [
    "  101 systemd",
    "  512 antigravity",
    "  599 language_server",
    "  599 language_server",
    "  600 language_server_linux_x64",
    "  700 bash"
  ].join("\n");

  assert.deepEqual(parseUnixProcessList(linuxPsOutput), [512, 599, 600]);
});

test("detectAppStartTime - win32 preserves PowerShell query and UTC ISO parsing", () => {
  const calls = [];
  const logger = createTestLogger();
  const iso = "2026-12-06T08:57:51.123Z";

  const result = detectAppStartTime({
    platform: "win32",
    logger,
    execFileSync(cmd, args, opts) {
      calls.push({ cmd, args, opts });
      return `${iso}\r\n`;
    }
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, "powershell");
  assert.deepEqual(calls[0].args, ["-NoProfile", "-Command", WINDOWS_POWERSHELL_COMMAND]);
  assert.equal(result.reliable, true);
  assert.equal(result.source, "powershell");
  assert.equal(result.startTime, Date.parse(iso));
  assert.equal(result.error, null);
  assert.equal(logger.warnings.length, 0);
});

test("detectAppStartTime - darwin uses ps lstart= with LC_ALL=C and selects earliest matching PID", () => {
  const calls = [];
  const logger = createTestLogger();
  const tEarly = "Sun Dec  6 16:57:51 2026";
  const tLate = "Sun Dec  6 16:58:10 2026";

  const result = detectAppStartTime({
    platform: "darwin",
    env: { LC_ALL: "zh_CN.UTF-8", LANG: "zh_CN.UTF-8", LC_TIME: "zh_CN.UTF-8", PATH: "/usr/bin:/bin" },
    logger,
    execFileSync(cmd, args, opts) {
      calls.push({ cmd, args, opts });
      assert.equal(cmd, "ps");
      assert.equal(opts.env.LC_ALL, "C");
      if (args.includes("pid=,comm=")) {
        return [
          " 2288 /Applications/Antigravity.app/Contents/Resources/bin/language_server",
          " 2073 /Applications/Antigravity.app/Contents/MacOS/Antigravity"
        ].join("\n");
      }
      if (args.includes("2288") && args.includes("lstart=")) return `${tLate}\n`;
      if (args.includes("2073") && args.includes("lstart=")) return `${tEarly}\n`;
      throw new Error(`Unexpected ps call: ${args.join(" ")}`);
    }
  });

  assert.equal(result.reliable, true);
  assert.equal(result.source, "ps-lstart");
  assert.equal(result.startTime, Date.parse("Sun Dec 6 16:57:51 2026"));
  assert.equal(result.error, null);
  assert.equal(calls.every((c) => c.cmd === "ps"), true);
  assert.equal(calls.some((c) => c.cmd.toLowerCase().includes("powershell")), false);
  assert.equal(logger.warnings.length, 0);
});

test("detectAppStartTime - linux falls back to ps etime= when lstart= fails or is unparseable", () => {
  const fixedNow = Date.parse("2026-12-06T12:00:00.789Z");
  const cases = [
    { etime: "42:08", elapsedMs: (42 * 60 + 8) * 1000 },
    { etime: "02:15:30", elapsedMs: ((2 * 60 + 15) * 60 + 30) * 1000 },
    { etime: "1-03:04:05", elapsedMs: (((1 * 24 + 3) * 60 + 4) * 60 + 5) * 1000 }
  ];

  for (const { etime, elapsedMs } of cases) {
    const calls = [];
    const logger = createTestLogger();
    const result = detectAppStartTime({
      platform: "linux",
      now: () => fixedNow,
      logger,
      execFileSync(cmd, args, opts) {
        calls.push({ cmd, args, opts });
        assert.equal(cmd, "ps");
        assert.equal(opts.env.LC_ALL, "C");
        if (args.includes("pid=,comm=")) return " 9001 language_server\n";
        if (args.includes("lstart=")) return "unparseable-locale-string\n";
        if (args.includes("etime=")) return ` ${etime}\n`;
        throw new Error(`Unexpected ps call: ${args.join(" ")}`);
      }
    });

    const expectedStart = Math.floor((fixedNow - elapsedMs) / 1000) * 1000;
    assert.equal(result.reliable, true);
    assert.equal(result.source, "ps-etime");
    assert.equal(result.startTime, expectedStart);
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[1].args, ["-p", "9001", "-o", "lstart="]);
    assert.deepEqual(calls[2].args, ["-p", "9001", "-o", "etime="]);
  }

  // Also verify fallback triggers when lstart= throws a non-ENOENT error
  const errFallback = detectAppStartTime({
    platform: "darwin",
    now: () => fixedNow,
    pids: [9002],
    logger: createTestLogger(),
    execFileSync(_cmd, args, opts) {
      assert.equal(opts.env.LC_ALL, "C");
      if (args.includes("lstart=")) throw new Error("ps: lstart failed");
      if (args.includes("etime=")) return "10:00\n";
      throw new Error(`Unexpected args: ${args.join(" ")}`);
    }
  });
  assert.equal(errFallback.reliable, true);
  assert.equal(errFallback.source, "ps-etime");
  assert.equal(errFallback.startTime, Math.floor((fixedNow - 600_000) / 1000) * 1000);
});

test("detectAppStartTime - handles ENOENT, missing processes, and unsupported platforms without throwing", () => {
  // 1. ENOENT on darwin/linux fails fast and logs warning
  const enoentLogger = createTestLogger();
  let psAttempts = 0;
  const enoentRes = detectAppStartTime({
    platform: "darwin",
    logger: enoentLogger,
    execFileSync(cmd) {
      psAttempts += 1;
      throw makeEnoentError(cmd);
    }
  });
  assert.equal(enoentRes.reliable, false);
  assert.equal(enoentRes.startTime, null);
  assert.equal(enoentRes.source, "unavailable");
  assert.match(enoentRes.error, /ENOENT/);
  assert.equal(psAttempts, 1);
  assert.ok(enoentLogger.warnings.length >= 1);

  // 2. ENOENT on win32 powershell logs warning and returns unavailable
  const winLogger = createTestLogger();
  const winRes = detectAppStartTime({
    platform: "win32",
    logger: winLogger,
    execFileSync(cmd) {
      throw makeEnoentError(cmd);
    }
  });
  assert.equal(winRes.reliable, false);
  assert.equal(winRes.startTime, null);
  assert.equal(winRes.source, "unavailable");
  assert.ok(winLogger.warnings.length >= 1);

  // 3. No matching host process on linux
  const noMatchLogger = createTestLogger();
  const noMatchRes = detectAppStartTime({
    platform: "linux",
    logger: noMatchLogger,
    execFileSync() {
      return " 1 init\n 42 node\n";
    }
  });
  assert.equal(noMatchRes.reliable, false);
  assert.equal(noMatchRes.startTime, null);
  assert.ok(noMatchLogger.warnings.length >= 1);

  // 4. Both lstart= and etime= fail for a matched PID
  const bothFailLogger = createTestLogger();
  const bothFailRes = detectAppStartTime({
    platform: "linux",
    pids: [4242],
    logger: bothFailLogger,
    execFileSync(_cmd, args) {
      if (args.includes("lstart=")) throw new Error("lstart unsupported");
      if (args.includes("etime=")) return "not-an-etime";
      return "";
    }
  });
  assert.equal(bothFailRes.reliable, false);
  assert.equal(bothFailRes.startTime, null);
  assert.ok(bothFailLogger.warnings.length >= 1);

  // 5. Unsupported platform
  const unsupportedLogger = createTestLogger();
  const unsupportedRes = detectAppStartTime({
    platform: "freebsd",
    logger: unsupportedLogger
  });
  assert.equal(unsupportedRes.reliable, false);
  assert.equal(unsupportedRes.startTime, null);
  assert.match(unsupportedRes.error, /Unsupported platform/);
  assert.ok(unsupportedLogger.warnings.length >= 1);
});

test("syncAppSessionState - preserves overrides on same session and failed detection, clears on real restart", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-session-sync-"));
  const dbPath = path.join(tmpDir, "session.db");
  const store = new ContextModeStore({ dbPath });

  try {
    const logger = createTestLogger();
    const firstBoot = 1796547471000;

    // 1. Initial reliable boot records start time
    const s1 = syncAppSessionState(
      store,
      { startTime: firstBoot, source: "ps-lstart", reliable: true, error: null },
      { logger }
    );
    assert.equal(s1.appStartTime, firstBoot);
    assert.equal(s1.clearedOverrides, false);
    assert.equal(s1.degraded, false);
    assert.equal(store.getMeta("app_session_start_time"), String(firstBoot));

    // User sets a session-scoped cutoff override (16 KB)
    store.setCutoff(16384, "app");
    assert.equal(store.getCutoff("app"), 16384);

    // 2. Sidecar restarts within same Antigravity session -> same timestamp preserves overrides
    const s2 = syncAppSessionState(
      store,
      { startTime: firstBoot, source: "ps-lstart", reliable: true, error: null },
      { logger }
    );
    assert.equal(s2.appStartTime, firstBoot);
    assert.equal(s2.clearedOverrides, false);
    assert.equal(store.getCutoff("app"), 16384);

    // 3. Sidecar restarts while detection fails (e.g. ENOENT) -> safe degradation preserves overrides & timestamp!
    const s3 = syncAppSessionState(
      store,
      { startTime: null, source: "unavailable", reliable: false, error: "spawnSync ps ENOENT" },
      { logger, now: () => firstBoot + 600_000, uptime: () => 1 }
    );
    assert.equal(s3.degraded, true);
    assert.equal(s3.clearedOverrides, false);
    assert.equal(s3.source, "preserved");
    assert.equal(s3.appStartTime, firstBoot);
    assert.equal(store.getMeta("app_session_start_time"), String(firstBoot));
    assert.equal(store.getCutoff("app"), 16384);
    assert.ok(logger.warnings.length >= 1);

    // 4. Sidecar restarts using etime= fallback with +/- 1s jitter -> preserves overrides & avoids drift
    const s4 = syncAppSessionState(
      store,
      { startTime: firstBoot + 1000, source: "ps-etime", reliable: true, error: null },
      { logger }
    );
    assert.equal(s4.clearedOverrides, false);
    assert.equal(s4.appStartTime, firstBoot);
    assert.equal(store.getMeta("app_session_start_time"), String(firstBoot));
    assert.equal(store.getCutoff("app"), 16384);

    // 5. Genuine Antigravity app restart (new boot timestamp) -> clears session overrides and updates timestamp
    const secondBoot = firstBoot + 3_600_000;
    const s5 = syncAppSessionState(
      store,
      { startTime: secondBoot, source: "ps-lstart", reliable: true, error: null },
      { logger }
    );
    assert.equal(s5.clearedOverrides, true);
    assert.equal(s5.degraded, false);
    assert.equal(s5.appStartTime, secondBoot);
    assert.equal(store.getMeta("app_session_start_time"), String(secondBoot));
    assert.equal(store.hasCutoffOverride("app"), false);
    assert.equal(store.getCutoff("app"), 8192);

    // 6. Genuine restart detected via ps-etime (> tolerance) -> clears session overrides
    store.setCutoff(4096, "app");
    const thirdBoot = secondBoot + 120_000;
    const s6 = syncAppSessionState(
      store,
      { startTime: thirdBoot, source: "ps-etime", reliable: true, error: null },
      { logger }
    );
    assert.equal(s6.clearedOverrides, true);
    assert.equal(s6.appStartTime, thirdBoot);
    assert.equal(store.getMeta("app_session_start_time"), String(thirdBoot));
    assert.equal(store.getMeta("app_session_start_source"), "ps-etime");
    assert.equal(store.hasCutoffOverride("app"), false);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("syncAppSessionState - degraded fresh DB does not clear pre-existing overrides or persist fake timestamp", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-session-fresh-"));
  const dbPath = path.join(tmpDir, "session.db");
  const store = new ContextModeStore({ dbPath });

  try {
    const logger = createTestLogger();
    store.setCutoff(32768, "app");

    const nowMs = 1796550000000;
    const result = syncAppSessionState(
      store,
      { startTime: null, source: "unavailable", reliable: false, error: "ps failed" },
      { logger, now: () => nowMs, uptime: () => 2 }
    );

    assert.equal(result.degraded, true);
    assert.equal(result.clearedOverrides, false);
    assert.equal(result.source, "fallback-memory");
    assert.equal(result.appStartTime, nowMs - 2000);
    assert.equal(store.getMeta("app_session_start_time"), null);
    assert.equal(store.getCutoff("app"), 32768);
    assert.ok(logger.warnings.length >= 1);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("syncAppSessionState - upgrading from ps-etime to ps-lstart within tolerance preserves overrides", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-session-upgrade-"));
  const dbPath = path.join(tmpDir, "session.db");
  const store = new ContextModeStore({ dbPath });

  try {
    const logger = createTestLogger();
    const etimeBoot = 1796547472000;
    const exactBoot = 1796547471000;

    syncAppSessionState(
      store,
      { startTime: etimeBoot, source: "ps-etime", reliable: true, error: null },
      { logger }
    );
    store.setCutoff(4096, "app");

    const upgraded = syncAppSessionState(
      store,
      { startTime: exactBoot, source: "ps-lstart", reliable: true, error: null },
      { logger }
    );
    assert.equal(upgraded.clearedOverrides, false);
    assert.equal(upgraded.appStartTime, exactBoot);
    assert.equal(store.getMeta("app_session_start_time"), String(exactBoot));
    assert.equal(store.getMeta("app_session_start_source"), "ps-lstart");
    assert.equal(store.getCutoff("app"), 4096);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("getUnixProcessStartTime - live host verification on macOS/Linux against current Node process", { skip: process.platform === "win32" }, () => {
  const live = getUnixProcessStartTime(process.pid);
  assert.equal(live.source, "ps-lstart");
  assert.equal(typeof live.startTime, "number");
  assert.ok(live.startTime > 0);

  const expectedApprox = Date.now() - Math.round(process.uptime() * 1000);
  assert.ok(
    Math.abs(live.startTime - expectedApprox) < 5000,
    `Expected live ps startTime (${live.startTime}) within 5s of Node uptime (${expectedApprox})`
  );
});
