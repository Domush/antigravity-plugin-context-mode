import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import { DEFAULT_EXEMPT_PATHS } from "../lib/exempt-paths.js";
import { FILE_CATEGORIES } from "../lib/store.js";

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServerReady(baseUrl, { timeoutMs = 5000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/stats`);
      if (res.ok) return;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Dashboard server did not become ready at ${baseUrl} within ${timeoutMs}ms: ${lastErr?.message || "timeout"}`);
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.killed) {
      return resolve();
    }
    child.once("exit", () => resolve());
    child.kill("SIGTERM");
  });
}

test("Dashboard standalone server - /api/stats and /api/exemptions path actions + validation", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxm-dashboard-"));
  const dbPath = path.join(tmpDir, "dashboard.db");
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const serverScript = path.resolve("sidecars/dashboard/server.mjs");

  const childEnv = {
    ...process.env,
    PORT: String(port),
    CONTEXT_MODE_DB_PATH: dbPath
  };
  delete childEnv.ANTIGRAVITY_LS_ADDRESS;
  delete childEnv.ANTIGRAVITY_CSRF_TOKEN;
  delete childEnv.ANTIGRAVITY_SIDECAR_WEB_PORT;
  delete childEnv.CONTEXT_MODE_EXEMPT_PATHS;

  const child = spawn(process.execPath, [serverScript], {
    stdio: ["ignore", "pipe", "pipe"],
    env: childEnv
  });

  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  t.after(async () => {
    await stopChild(child);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  await waitForServerReady(baseUrl);

  // 1. GET /api/stats exposes all exempt path scopes and full fileCategories
  const statsRes = await fetch(`${baseUrl}/api/stats?scope=lifetime`);
  assert.equal(statsRes.status, 200, `Unexpected status ${statsRes.status}: ${stderr}`);
  const stats = await statsRes.json();

  assert.deepEqual(stats.defaultExemptPaths, [...DEFAULT_EXEMPT_PATHS]);
  assert.deepEqual(stats.exemptPaths, [...DEFAULT_EXEMPT_PATHS]);
  assert.deepEqual(stats.conversationExemptPaths, [...DEFAULT_EXEMPT_PATHS]);
  assert.deepEqual(stats.appExemptPaths, [...DEFAULT_EXEMPT_PATHS]);
  assert.deepEqual(stats.globalExemptPaths, [...DEFAULT_EXEMPT_PATHS]);
  assert.deepEqual(stats.customExemptPaths, []);
  assert.deepEqual(stats.conversationCustomExemptPaths, []);
  assert.deepEqual(stats.appCustomExemptPaths, []);
  assert.deepEqual(stats.globalCustomExemptPaths, []);
  assert.equal(Array.isArray(stats.fileCategories), true);
  assert.equal(stats.fileCategories.length, Object.keys(FILE_CATEGORIES).length);

  const serverCodeCat = stats.fileCategories.find((c) => c.id === "code");
  assert.deepEqual(serverCodeCat.extensions, FILE_CATEGORIES.code.extensions);
  assert.equal(serverCodeCat.extensions.length, 31);

  // 2. POST /api/exemptions addPath (custom path)
  const addRes = await fetch(`${baseUrl}/api/exemptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "addPath", path: "docs/custom-specs/", scope: "lifetime" })
  });
  assert.equal(addRes.status, 200);
  const addBody = await addRes.json();
  assert.equal(addBody.ok, true);
  assert.deepEqual(addBody.customExemptPaths, ["docs/custom-specs/"]);
  assert.ok(addBody.exemptPaths.includes("docs/custom-specs/"));
  assert.equal(addBody.exemptPaths.length, DEFAULT_EXEMPT_PATHS.length + 1);

  // 3. POST /api/exemptions removePath (custom path, including trailing-slash variant)
  const removeCustomRes = await fetch(`${baseUrl}/api/exemptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "removePath", path: "docs/custom-specs", scope: "lifetime" })
  });
  assert.equal(removeCustomRes.status, 200);
  const removeCustomBody = await removeCustomRes.json();
  assert.equal(removeCustomBody.ok, true);
  assert.deepEqual(removeCustomBody.customExemptPaths, []);
  assert.deepEqual(removeCustomBody.exemptPaths, [...DEFAULT_EXEMPT_PATHS]);

  // 4. POST /api/exemptions setPaths replaces custom paths while preserving all 8 built-in defaults
  const setRes = await fetch(`${baseUrl}/api/exemptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "setPaths", paths: ["docs/alpha/", "docs/beta/"], scope: "lifetime" })
  });
  assert.equal(setRes.status, 200);
  const setBody = await setRes.json();
  assert.equal(setBody.ok, true);
  assert.deepEqual(setBody.customExemptPaths, ["docs/alpha/", "docs/beta/"]);
  assert.deepEqual(setBody.exemptPaths, [...DEFAULT_EXEMPT_PATHS, "docs/alpha/", "docs/beta/"]);

  // 5. POST /api/exemptions resetPaths clears custom paths while keeping all 8 defaults active
  const resetPathsRes = await fetch(`${baseUrl}/api/exemptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "resetPaths", scope: "lifetime" })
  });
  assert.equal(resetPathsRes.status, 200);
  const resetPathsBody = await resetPathsRes.json();
  assert.equal(resetPathsBody.ok, true);
  assert.deepEqual(resetPathsBody.customExemptPaths, []);
  assert.deepEqual(resetPathsBody.exemptPaths, [...DEFAULT_EXEMPT_PATHS]);

  // 6. POST /api/exemptions reset restores categories, custom extensions, and clears custom paths (defaults remain)
  await fetch(`${baseUrl}/api/exemptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "setPaths", paths: ["docs/only/"], scope: "lifetime" })
  });
  const resetRes = await fetch(`${baseUrl}/api/exemptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reset", scope: "lifetime" })
  });
  assert.equal(resetRes.status, 200);
  const resetBody = await resetRes.json();
  assert.equal(resetBody.ok, true);
  assert.deepEqual(resetBody.customExemptPaths, []);
  assert.deepEqual(resetBody.exemptPaths, [...DEFAULT_EXEMPT_PATHS]);
  assert.deepEqual(resetBody.customExtensions, []);

  // 7. Negative paths: invalid/root entries return HTTP 400 with explicit error text
  for (const badPath of ["/", "~/", "C:/", ""]) {
    const badRes = await fetch(`${baseUrl}/api/exemptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "addPath", path: badPath, scope: "lifetime" })
    });
    assert.equal(badRes.status, 400, `Expected HTTP 400 for invalid path ${JSON.stringify(badPath)}`);
    const badBody = await badRes.json();
    assert.equal(badBody.ok, false);
    assert.equal(typeof badBody.error, "string");
    assert.ok(badBody.error.length > 0);
  }

  // 8. [DEF-09] Non-array/non-string setPaths and non-string addPath return HTTP 400
  for (const badPaths of [123, { a: 1 }, true, null]) {
    const badSetRes = await fetch(`${baseUrl}/api/exemptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "setPaths", paths: badPaths, scope: "lifetime" })
    });
    assert.equal(badSetRes.status, 400, `Expected HTTP 400 for setPaths payload ${JSON.stringify(badPaths)}`);
    const badSetBody = await badSetRes.json();
    assert.equal(badSetBody.ok, false);
    assert.ok(badSetBody.error.includes("must be an array or string"));
  }

  for (const badAdd of [123, ["docs/a/"], {}, null]) {
    const badAddRes = await fetch(`${baseUrl}/api/exemptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "addPath", path: badAdd, scope: "lifetime" })
    });
    assert.equal(badAddRes.status, 400, `Expected HTTP 400 for addPath payload ${JSON.stringify(badAdd)}`);
    const badAddBody = await badAddRes.json();
    assert.equal(badAddBody.ok, false);
  }

  // 9. Immutable built-in default paths cannot be added or removed via /api/exemptions (HTTP 400)
  for (const defPath of ["~/.gemini/config/plugins/", "/.user_uploaded/", "~/.gemini/config/plugins"]) {
    const addDefRes = await fetch(`${baseUrl}/api/exemptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "addPath", path: defPath, scope: "lifetime" })
    });
    assert.equal(addDefRes.status, 400, `Expected HTTP 400 when adding default path ${JSON.stringify(defPath)}`);
    const addDefBody = await addDefRes.json();
    assert.equal(addDefBody.ok, false);
    assert.ok(addDefBody.error.includes("already exempt by default"));

    const rmDefRes = await fetch(`${baseUrl}/api/exemptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "removePath", path: defPath, scope: "lifetime" })
    });
    assert.equal(rmDefRes.status, 400, `Expected HTTP 400 when removing default path ${JSON.stringify(defPath)}`);
    const rmDefBody = await rmDefRes.json();
    assert.equal(rmDefBody.ok, false);
    assert.ok(rmDefBody.error.includes("cannot be removed"));
  }

  // 10. [DEF-09] GET /api/search works matching POST /api/search
  const getSearchRes = await fetch(`${baseUrl}/api/search?query=nonexistent`);
  assert.equal(getSearchRes.status, 200);
  const getSearchBody = await getSearchRes.json();
  assert.equal(Array.isArray(getSearchBody.hits), true);

  const postSearchRes = await fetch(`${baseUrl}/api/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: "nonexistent" })
  });
  assert.equal(postSearchRes.status, 200);
  const postSearchBody = await postSearchRes.json();
  assert.deepEqual(getSearchBody.hits, postSearchBody.hits);
});

test("Dashboard index.html - full category tooltips, exact DEFAULT_CATEGORIES_META sync, and unified Ext|Path UI", () => {
  const htmlPath = path.resolve("sidecars/dashboard/index.html");
  const html = fs.readFileSync(htmlPath, "utf8");

  // 1. No tooltip truncation (.slice(0, 6) or ', ...') and [DEF-10] escaped HTML in categoriesContainer.innerHTML
  assert.equal(html.includes(".slice(0, 6)"), false);
  assert.equal(html.includes("', ...'"), false);
  assert.equal(html.includes("const allExts = cat.extensions ? cat.extensions.join(', ') : '';"), true);
  assert.ok(html.includes("const safeId = escapeHtml(cat.id);"));
  assert.ok(html.includes("const safeName = escapeHtml(cat.name);"));
  assert.ok(html.includes("const tooltip = escapeHtml(`${cat.name} (${extCount} types: ${allExts}) — Click to ${isActive ? 'disable' : 'enable'}`);"));

  // [DEF-10] Static pre-hydration category buttons include extension lists in title attributes
  for (const cat of Object.values(FILE_CATEGORIES)) {
    const expectedTitle = `title="${cat.name} (${cat.extensions.length} types: ${cat.extensions.join(", ")}) — Click to `;
    assert.ok(
      html.includes(expectedTitle),
      `Expected static pre-hydration button title for '${cat.id}' to include full extension list`
    );
  }

  // 2. Unified Ext | Path toggle controls exist & built-in paths are non-editable note (no #exempt-paths-badge)
  assert.ok(html.includes('id="exempt-mode-ext"'));
  assert.ok(html.includes('id="exempt-mode-path"'));
  assert.ok(html.includes('id="new-exempt-input"'));
  assert.ok(html.includes('id="exempt-tags"'));
  assert.ok(html.includes('id="exempt-error"'));
  assert.ok(html.includes('id="custom-count"'));
  assert.equal(html.includes('id="exempt-paths-badge"'), false);
  assert.ok(html.includes("Uploads, plugins &amp; skills always exempt"));
  assert.ok(html.includes("No custom exemptions configured."));

  // #exempt-tags uses getActiveCustomExemptPaths(s) / customExemptPaths (never exemptPaths or defaultExemptPaths)
  assert.ok(html.includes("const pathList = getActiveCustomExemptPaths(s);"));
  const tagsFnMatch = html.match(/function updateExemptionsList\(s\) \{[\s\S]*?\n    \}/);
  assert.ok(tagsFnMatch, "Expected updateExemptionsList function in sidecars/dashboard/index.html");
  const tagsFnBody = tagsFnMatch[0];
  assert.equal(tagsFnBody.includes("defaultExemptPaths"), false);
  assert.equal(tagsFnBody.includes("s.exemptPaths"), false);
  for (const defPath of DEFAULT_EXEMPT_PATHS) {
    assert.equal(
      tagsFnBody.includes(defPath),
      false,
      `Expected no hardcoded built-in path literal '${defPath}' in updateExemptionsList`
    );
  }

  // 3. Fallback DEFAULT_CATEGORIES_META matches FILE_CATEGORIES exactly
  const metaMatch = html.match(/const DEFAULT_CATEGORIES_META = (\[[\s\S]*?\]);/);
  assert.ok(metaMatch, "Expected DEFAULT_CATEGORIES_META array in sidecars/dashboard/index.html");
  const parsedMeta = Function(`"use strict"; return (${metaMatch[1]});`)();
  const expectedCategories = Object.values(FILE_CATEGORIES);

  assert.equal(parsedMeta.length, expectedCategories.length);
  assert.equal(parsedMeta.length, 7);

  for (const expected of expectedCategories) {
    const actual = parsedMeta.find((c) => c.id === expected.id);
    assert.ok(actual, `Missing category '${expected.id}' in DEFAULT_CATEGORIES_META`);
    assert.equal(actual.name, expected.name);
    assert.deepEqual(actual.extensions, expected.extensions);
  }

  const codeMeta = parsedMeta.find((c) => c.id === "code");
  assert.equal(codeMeta.extensions.length, 31);
});
