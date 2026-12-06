import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  fileUriToPath,
  isExecutedAsMain,
  resolveSidecarSdkCandidates,
  loadSidecarSdk,
  parsePosixPsStartTimes,
  detectAppStartTime,
  resolvePosixShell
} from "../lib/platform.js";
import { cleanFilePath } from "../hooks/pre-tool-use.js";

test("fileUriToPath - converts POSIX, macOS, Linux, Windows, localhost, and UNC file URIs", () => {
  assert.equal(
    fileUriToPath("file:///Users/alice/my%20project/app.js#L10-L25"),
    "/Users/alice/my project/app.js"
  );
  assert.equal(
    fileUriToPath("file:///home/bob/logs/server.log"),
    "/home/bob/logs/server.log"
  );
  assert.equal(
    fileUriToPath("file://localhost/Users/alice/app.js"),
    "/Users/alice/app.js"
  );
  assert.equal(
    fileUriToPath("file:///C:/Users/alice/app.js#L5"),
    "C:/Users/alice/app.js"
  );
  assert.equal(
    fileUriToPath("file:///c%3A/Users/alice/app.js"),
    "c:/Users/alice/app.js"
  );
  assert.equal(
    fileUriToPath("file://localhost/C:/Users/alice/app.js"),
    "C:/Users/alice/app.js"
  );
  assert.equal(
    fileUriToPath("file://fileserver/share/docs/readme.md"),
    "//fileserver/share/docs/readme.md"
  );
  assert.equal(fileUriToPath("/var/log/syslog"), "/var/log/syslog");
  assert.equal(fileUriToPath(""), "");

  // cleanFilePath must preserve leading root separator for POSIX file:/// URIs
  const cleanedPosix = cleanFilePath('file:///Users/alice/project/app.js#L1-L10');
  assert.ok(
    cleanedPosix.startsWith("/") || cleanedPosix.startsWith("\\"),
    `Expected rooted path, got: ${cleanedPosix}`
  );
  assert.equal(cleanedPosix.replace(/\\/g, "/"), "/Users/alice/project/app.js");
});

test("isExecutedAsMain - handles direct, symlinked directory, negative, and platform case checks", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-main-"));
  try {
    const realDir = path.join(tmpRoot, "real-plugin");
    const linkDir = path.join(tmpRoot, "link-plugin");
    fs.mkdirSync(realDir, { recursive: true });
    const realScript = path.join(realDir, "hook.js");
    fs.writeFileSync(realScript, "export default 1;\n", "utf8");
    fs.symlinkSync(realDir, linkDir, process.platform === "win32" ? "junction" : "dir");

    const linkedScript = path.join(linkDir, "hook.js");
    const metaUrl = pathToFileURL(realScript).href;

    assert.equal(isExecutedAsMain(metaUrl, realScript), true);
    assert.equal(isExecutedAsMain(metaUrl, linkedScript), true);
    assert.equal(isExecutedAsMain(metaUrl, path.join(realDir, "other.js")), false);
    assert.equal(isExecutedAsMain(metaUrl, ""), false);
    assert.equal(isExecutedAsMain(metaUrl, null), false);

    // Case sensitivity check: Windows ignores case, POSIX preserves case
    // Use non-existent paths so realpathSync does not normalize on-disk NTFS casing during the test
    const missingLower = path.join(realDir, "missing.js");
    const missingUpper = path.join(realDir, "MISSING.JS");
    assert.equal(isExecutedAsMain(pathToFileURL(missingLower).href, missingUpper, "win32"), true);
    assert.equal(isExecutedAsMain(pathToFileURL(missingLower).href, missingUpper, "linux"), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("resolveSidecarSdkCandidates & loadSidecarSdk - resolves dynamically without hardcoded user paths", async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-sdk-"));
  try {
    const sdkDir = path.join(tmpHome, ".gemini", "config", "node_modules", "sidecar_sdk");
    fs.mkdirSync(sdkDir, { recursive: true });
    fs.writeFileSync(
      path.join(sdkDir, "index.mjs"),
      "export class SidecarApp {}\nexport class Response {}\n",
      "utf8"
    );

    const candidates = resolveSidecarSdkCandidates({
      env: {},
      homedir: tmpHome,
      baseDir: path.join(tmpHome, "workspace", ".gemini", "plugins", "context-mode", "sidecars", "dashboard")
    });

    assert.equal(
      candidates.some((c) => c.specifier.toLowerCase().includes("c:/users/domus")),
      false,
      "Must never hardcode developer-specific paths"
    );
    assert.ok(
      candidates.some((c) => c.filePath === path.join(sdkDir, "index.mjs")),
      "Should include os.homedir()/.gemini/config/node_modules/sidecar_sdk/index.mjs"
    );

    const loaded = await loadSidecarSdk({
      env: {},
      homedir: tmpHome,
      baseDir: path.join(tmpHome, "workspace", ".gemini", "plugins", "context-mode", "sidecars", "dashboard")
    });
    assert.equal(typeof loaded.SidecarApp, "function");
    assert.equal(typeof loaded.ResponseClass, "function");
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test("parsePosixPsStartTimes & detectAppStartTime - parses macOS and Linux ps output without invoking PowerShell", () => {
  const macPsOutput = [
    "Sat Dec  6 08:00:00 2026 /sbin/launchd",
    "Sat Dec  6 09:10:15 2026 /Applications/Antigravity.app/Contents/MacOS/Antigravity",
    "Sat Dec  6 09:10:20 2026 /Users/alice/.antigravity/bin/language_server_macos_arm --port 1234",
    "Sat Dec  6 09:15:00 2026 node /Users/alice/.gemini/config/plugins/context-mode/sidecars/dashboard/server.mjs",
    "Sat Dec  6 09:16:00 2026 ps ax -o lstart=,args="
  ].join("\n");

  const macStart = parsePosixPsStartTimes(macPsOutput);
  assert.equal(macStart, new Date("Sat Dec  6 09:10:15 2026").getTime());

  const linuxPsOutput = [
    "Sat Dec  6 07:30:00 2026 /usr/share/antigravity/antigravity --no-sandbox",
    "Sat Dec  6 07:30:05 2026 /home/bob/.antigravity/language_server_linux_x64"
  ].join("\n");
  const linuxStart = parsePosixPsStartTimes(linuxPsOutput);
  assert.equal(linuxStart, new Date("Sat Dec  6 07:30:00 2026").getTime());

  // Verify detectAppStartTime uses ps (never powershell) on darwin/linux
  const calls = [];
  const darwinTs = detectAppStartTime({
    platform: "darwin",
    execFn: (cmd) => {
      calls.push(cmd);
      return macPsOutput;
    }
  });
  assert.equal(darwinTs, new Date("Sat Dec  6 09:10:15 2026").getTime());
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith("ps "));
  assert.equal(calls[0].includes("powershell"), false);

  // Fallback to uptime when process lookup fails
  const now = 1700000000000;
  const fallbackTs = detectAppStartTime({
    platform: "linux",
    execFn: () => {
      throw new Error("ps failed");
    },
    uptimeSeconds: 12,
    now
  });
  assert.equal(fallbackTs, now - 12000);
});

test("resolvePosixShell - skips non-POSIX shells and missing binaries", () => {
  const existing = new Set(["/usr/bin/fish", "/bin/zsh", "/bin/sh"]);
  const existsFn = (p) => existing.has(p);

  assert.equal(resolvePosixShell({ SHELL: "/usr/bin/fish" }, existsFn), "/bin/sh");
  assert.equal(resolvePosixShell({ SHELL: "/usr/local/bin/nu" }, existsFn), "/bin/sh");
  assert.equal(resolvePosixShell({ SHELL: "/bin/missing-zsh" }, existsFn), "/bin/sh");
  assert.equal(resolvePosixShell({ SHELL: "/bin/zsh" }, existsFn), "/bin/zsh");
  assert.equal(resolvePosixShell({}, existsFn), "/bin/sh");
});
