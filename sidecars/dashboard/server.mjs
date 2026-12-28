import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { computePreviewLimitBytes } from "../../lib/config.js";
import { DEFAULT_EXEMPT_PATHS } from "../../lib/exempt-paths.js";
import { detectAppStartTime, loadSidecarSdk } from "../../lib/platform.js";
import { ContextModeStore, FILE_CATEGORIES } from "../../lib/store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const store = new ContextModeStore();
const HTML_FILE = path.join(__dirname, "index.html");

function getPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../../package.json"), "utf8"));
    if (pkg.version) return pkg.version;
  } catch (err) {
    process.stderr.write(`[context-mode dashboard] Failed to read package.json version: ${err.message}\n`);
  }
  return "1.0.0";
}

function getRenderedHtml() {
  const raw = fs.readFileSync(HTML_FILE, "utf8");
  const ver = getPackageVersion();
  return raw.replace('id="dashboard-version">--</span>', `id="dashboard-version">v${ver}</span>`);
}

const appStartTime = detectAppStartTime();

// Clear session-level overrides on app session restart
try {
  const recordedSessionTime = store.getMeta("app_session_start_time");
  if (!recordedSessionTime || recordedSessionTime !== String(appStartTime)) {
    store.clearSessionOverrides();
    store.setMeta("app_session_start_time", String(appStartTime));
  }
} catch (err) {
  process.stderr.write(`[context-mode dashboard] Failed to reset session overrides on startup: ${err.message}\n`);
}

function resolveTargetSession(data, defaultConvId = "default") {
  const scope = data.scope || (data.sessionId === "all" ? "lifetime" : (data.sessionId === "app" ? "app" : "conversation"));
  const convId = data.conversationId || (data.sessionId !== "all" && data.sessionId !== "app" && data.sessionId ? data.sessionId : (defaultConvId || "default"));
  let targetSid = convId;
  if (scope === "lifetime" || scope === "all") targetSid = "all";
  else if (scope === "app" || scope === "session") targetSid = "app";
  return { scope, convId, targetSid };
}

function getStatsPayload(data, defaultConvId = "default") {
  const { scope, convId, targetSid } = resolveTargetSession(data, defaultConvId);
  let stats;
  if (scope === "lifetime" || scope === "all") {
    stats = store.getStats("all");
  } else if (scope === "app" || scope === "session") {
    stats = store.getStats("app", { sinceTs: appStartTime });
  } else {
    stats = store.getStats(convId);
  }

  stats.scope = scope;
  stats.conversationId = convId;
  stats.appStartTime = appStartTime;
  stats.conversationCutoffBytes = store.getCutoff(convId);
  stats.appCutoffBytes = store.getCutoff("app");
  stats.globalCutoffBytes = store.getCutoff(null);
  stats.hasConversationCutoffOverride = store.hasCutoffOverride(convId);
  stats.hasAppCutoffOverride = store.hasCutoffOverride("app");
  stats.cutoffBytes = scope === "lifetime"
    ? stats.globalCutoffBytes
    : (scope === "app" ? stats.appCutoffBytes : stats.conversationCutoffBytes);

  stats.conversationMaxAutoIndexBytes = store.getMaxAutoIndexBytes(convId);
  stats.appMaxAutoIndexBytes = store.getMaxAutoIndexBytes("app");
  stats.globalMaxAutoIndexBytes = store.getMaxAutoIndexBytes(null);
  stats.maxAutoIndexBytes = scope === "lifetime"
    ? stats.globalMaxAutoIndexBytes
    : (scope === "app" ? stats.appMaxAutoIndexBytes : stats.conversationMaxAutoIndexBytes);

  stats.conversationExemptExtensions = store.getExemptExtensions(convId);
  stats.appExemptExtensions = store.getExemptExtensions("app");
  stats.globalExemptExtensions = store.getExemptExtensions(null);
  stats.exemptExtensions = scope === "lifetime"
    ? stats.globalExemptExtensions
    : (scope === "app" ? stats.appExemptExtensions : stats.conversationExemptExtensions);

  stats.fileCategories = Object.values(FILE_CATEGORIES);
  stats.conversationExemptCategories = store.getExemptCategories(convId);
  stats.appExemptCategories = store.getExemptCategories("app");
  stats.globalExemptCategories = store.getExemptCategories(null);
  stats.exemptCategories = scope === "lifetime"
    ? stats.globalExemptCategories
    : (scope === "app" ? stats.appExemptCategories : stats.conversationExemptCategories);

  stats.conversationCustomExtensions = store.getCustomExemptExtensions(convId);
  stats.appCustomExtensions = store.getCustomExemptExtensions("app");
  stats.globalCustomExtensions = store.getCustomExemptExtensions(null);
  stats.customExtensions = scope === "lifetime"
    ? stats.globalCustomExtensions
    : (scope === "app" ? stats.appCustomExtensions : stats.conversationCustomExtensions);

  stats.defaultExemptPaths = [...DEFAULT_EXEMPT_PATHS];
  stats.conversationExemptPaths = store.getExemptPaths(convId);
  stats.appExemptPaths = store.getExemptPaths("app");
  stats.globalExemptPaths = store.getExemptPaths(null);
  stats.exemptPaths = scope === "lifetime"
    ? stats.globalExemptPaths
    : (scope === "app" ? stats.appExemptPaths : stats.conversationExemptPaths);

  stats.conversationCustomExemptPaths = store.getCustomExemptPaths(convId);
  stats.appCustomExemptPaths = store.getCustomExemptPaths("app");
  stats.globalCustomExemptPaths = store.getCustomExemptPaths(null);
  stats.customExemptPaths = scope === "lifetime"
    ? stats.globalCustomExemptPaths
    : (scope === "app" ? stats.appCustomExemptPaths : stats.conversationCustomExemptPaths);

  const cfg = store.getConfig();
  stats.sandboxCapBytes = computePreviewLimitBytes(stats.cutoffBytes, cfg.maxOutputPreviewBytes);
  stats.dbSizeBytes = store.getDatabaseSizeBytes();
  stats.maxDatabaseSizeMB = cfg.maxDatabaseSizeMB;
  stats.isPaused = store.isPaused(targetSid);
  stats.version = getPackageVersion();

  return stats;
}

function handleCutoff(data, defaultConvId) {
  const { scope, targetSid, convId } = resolveTargetSession(data, defaultConvId);
  const cutoffBytes = data.cutoff === "none" || data.cutoff === 0 || data.cutoff === "0" ? 0 : parseInt(data.cutoff, 10);
  const saved = store.setCutoff(cutoffBytes, targetSid);
  return {
    ok: true,
    cutoffBytes: saved,
    scope,
    sessionId: targetSid,
    globalCutoffBytes: store.getCutoff(null),
    appCutoffBytes: store.getCutoff("app"),
    conversationCutoffBytes: store.getCutoff(convId)
  };
}

function handleExemptions(data, defaultConvId) {
  const { scope, targetSid } = resolveTargetSession(data, defaultConvId);
  const action = data.action || "get";

  if (action === "toggleCategory" && data.category) {
    const enabled = data.enabled !== undefined
      ? (data.enabled === true || data.enabled === "true" || data.enabled === "1")
      : null;
    store.toggleExemptCategory(data.category, enabled, targetSid);
  } else if (action === "setCategories" && Array.isArray(data.categories)) {
    store.setExemptCategories(data.categories, targetSid);
  } else if (action === "add" && data.ext) {
    store.addCustomExemptExtension(data.ext, targetSid);
  } else if (action === "remove" && data.ext) {
    store.removeCustomExemptExtension(data.ext, targetSid);
  } else if (action === "addPath") {
    store.addExemptPath(data.path, targetSid);
  } else if (action === "removePath") {
    store.removeExemptPath(data.path, targetSid);
  } else if (action === "setPaths") {
    if (!Array.isArray(data.paths) && typeof data.paths !== "string") {
      throw new TypeError("Invalid setPaths payload: 'paths' must be an array or string.");
    }
    store.setExemptPaths(data.paths, targetSid);
  } else if (action === "resetPaths") {
    store.resetExemptPaths(targetSid);
  } else if (action === "reset") {
    store.setExemptCategories(null, targetSid);
    store.setCustomExemptExtensions([], targetSid);
    store.resetExemptPaths(targetSid);
  } else if (action === "set" && Array.isArray(data.extensions)) {
    store.setExemptExtensions(data.extensions, targetSid);
  }

  return {
    ok: true,
    exemptCategories: store.getExemptCategories(targetSid),
    customExtensions: store.getCustomExemptExtensions(targetSid),
    exemptExtensions: store.getExemptExtensions(targetSid),
    customExemptPaths: store.getCustomExemptPaths(targetSid),
    exemptPaths: store.getExemptPaths(targetSid),
    defaultExemptPaths: [...DEFAULT_EXEMPT_PATHS],
    scope,
    sessionId: targetSid
  };
}

function handleToggleActive(data, defaultConvId) {
  const { scope, targetSid } = resolveTargetSession(data, defaultConvId);
  const current = store.isPaused(targetSid);
  const newPaused = data.paused !== undefined
    ? (data.paused === true || data.paused === "true" || data.paused === "1")
    : !current;
  const saved = store.setPaused(newPaused, targetSid);
  return { ok: true, isPaused: saved, scope, sessionId: targetSid };
}

function handleResume(data, defaultConvId) {
  const { scope, convId } = resolveTargetSession(data, defaultConvId);
  if (scope === "lifetime" || scope === "all") {
    return store.getResumeState("all", 10);
  }
  if (scope === "app" || scope === "session") {
    return store.getResumeState("app", 10, { sinceTs: appStartTime });
  }
  return store.getResumeState(convId, 10);
}

function handleSourceChunks(data) {
  const sourceId = data.sourceId;
  if (!sourceId) return { ok: false, chunks: [] };
  const chunks = store.getSourceChunks(sourceId);
  return { ok: true, sourceId, chunks };
}

function handleSearch(data) {
  const queries = Array.isArray(data.queries) ? data.queries : [data.query || ""];
  return store.search({ queries, limit: 5 });
}

function handlePurge(data, defaultConvId) {
  const { scope, convId } = resolveTargetSession(data, defaultConvId);
  if (scope === "lifetime" || scope === "all") {
    return store.purge({ scope: "all" });
  }
  if (scope === "app" || scope === "session") {
    return store.purge({ scope: "app", sinceTs: appStartTime });
  }
  return store.purge({ scope: "conversation", sessionId: convId });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

function dispatchHttpJson(req, res, url, handler) {
  const invoke = (data) => {
    try {
      sendJson(res, 200, handler(data));
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
  };

  if (req.method === "GET") {
    invoke(Object.fromEntries(url.searchParams.entries()));
    return;
  }

  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    try {
      invoke(JSON.parse(body || "{}"));
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
  });
}

const { SidecarApp, ResponseClass } = await loadSidecarSdk({ baseDir: __dirname });

const isSidecarEnv = Boolean(
  process.env.ANTIGRAVITY_LS_ADDRESS &&
  process.env.ANTIGRAVITY_CSRF_TOKEN &&
  process.env.ANTIGRAVITY_SIDECAR_WEB_PORT &&
  SidecarApp
);

if (isSidecarEnv) {
  const app = new SidecarApp();

  app.page("/", () => getRenderedHtml());
  app.api("/api/stats", (data) => getStatsPayload(data, app.config.conversationId), "GET");

  const cutoffHandler = (data) => handleCutoff(data, app.config.conversationId);
  app.api("/api/cutoff", cutoffHandler, "GET");
  app.api("/api/cutoff", cutoffHandler, "POST");

  const exemptionsHandler = (data) => {
    try {
      return handleExemptions(data, app.config.conversationId);
    } catch (err) {
      const payload = { ok: false, error: err.message };
      if (ResponseClass) {
        return new ResponseClass(JSON.stringify(payload), {
          status: 400,
          headers: { "Content-Type": "application/json" }
        });
      }
      return payload;
    }
  };
  app.api("/api/exemptions", exemptionsHandler, "GET");
  app.api("/api/exemptions", exemptionsHandler, "POST");

  const toggleHandler = (data) => handleToggleActive(data, app.config.conversationId);
  app.api("/api/toggle-active", toggleHandler, "GET");
  app.api("/api/toggle-active", toggleHandler, "POST");
  app.api("/api/paused", toggleHandler, "GET");
  app.api("/api/paused", toggleHandler, "POST");

  app.api("/api/doctor", () => store.doctor(), "GET");
  app.api("/api/resume", (data) => handleResume(data, app.config.conversationId), "GET");
  app.api("/api/source-chunks", handleSourceChunks, "GET");
  app.api("/api/search", handleSearch, "GET");
  app.api("/api/search", handleSearch, "POST");

  const purgeHandler = (data) => handlePurge(data, app.config.conversationId);
  app.api("/api/purge", purgeHandler, "GET");
  app.api("/api/purge", purgeHandler, "POST");

  await app.run();
  console.log("[context-mode sidecar] registered and running");
} else {
  const port = process.env.PORT || 8765;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);

    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(getRenderedHtml());
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/stats") {
      return dispatchHttpJson(req, res, url, (data) => getStatsPayload(data));
    }
    if ((req.method === "GET" || req.method === "POST") && url.pathname === "/api/cutoff") {
      return dispatchHttpJson(req, res, url, (data) => handleCutoff(data));
    }
    if ((req.method === "GET" || req.method === "POST") && (url.pathname === "/api/toggle-active" || url.pathname === "/api/paused")) {
      return dispatchHttpJson(req, res, url, (data) => handleToggleActive(data));
    }
    if ((req.method === "GET" || req.method === "POST") && url.pathname === "/api/exemptions") {
      return dispatchHttpJson(req, res, url, (data) => handleExemptions(data));
    }
    if ((req.method === "GET" || req.method === "POST") && url.pathname === "/api/purge") {
      return dispatchHttpJson(req, res, url, (data) => handlePurge(data));
    }
    if (req.method === "GET" && url.pathname === "/api/doctor") {
      return sendJson(res, 200, store.doctor());
    }
    if (req.method === "GET" && url.pathname === "/api/resume") {
      return dispatchHttpJson(req, res, url, (data) => handleResume(data));
    }
    if (req.method === "GET" && url.pathname === "/api/source-chunks") {
      return dispatchHttpJson(req, res, url, handleSourceChunks);
    }
    if ((req.method === "GET" || req.method === "POST") && url.pathname === "/api/search") {
      return dispatchHttpJson(req, res, url, handleSearch);
    }

    res.writeHead(404);
    res.end("Not Found");
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`[context-mode dashboard] standalone server listening at http://127.0.0.1:${port}`);
  });
}
