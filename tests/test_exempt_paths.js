import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  DEFAULT_EXEMPT_PATHS,
  resolveHomeDir,
  expandHomePrefix,
  exemptPathDedupKey,
  validateExemptPathPattern,
  normalizeExemptPathPattern,
  normalizeExemptPaths,
  matchesExemptPath,
  isDefaultExemptPath,
  stripDefaultExemptPaths,
  withDefaultExemptPaths,
  formatExemptPathSummary
} from "../lib/exempt-paths.js";

test("DEFAULT_EXEMPT_PATHS contains all 8 upload, plugin, and skill paths", () => {
  assert.equal(Object.isFrozen(DEFAULT_EXEMPT_PATHS), true);
  assert.deepEqual(DEFAULT_EXEMPT_PATHS, [
    "/.user_uploaded/",
    "/user_uploaded/",
    "/.system_generated/uploads/",
    "~/.gemini/config/plugins/",
    "/.gemini/plugins/",
    "~/.gemini/config/skills/",
    "/.agents/skills/",
    "/.gemini/skills/"
  ]);
  assert.equal(DEFAULT_EXEMPT_PATHS.length, 8);
});

test("resolveHomeDir respects platform priority and trims whitespace", () => {
  assert.equal(
    resolveHomeDir({ USERPROFILE: "  C:\\Users\\Alice  ", HOME: "/home/alice" }, "win32"),
    "C:\\Users\\Alice"
  );
  assert.equal(
    resolveHomeDir({ HOME: "  /home/bob  ", USERPROFILE: "C:\\Users\\Bob" }, "linux"),
    "/home/bob"
  );
  assert.equal(
    resolveHomeDir({ USERPROFILE: "C:\\Users\\Fallback" }, "linux"),
    "C:\\Users\\Fallback"
  );
  assert.equal(
    resolveHomeDir({ HOME: "/home/fallback" }, "win32"),
    "/home/fallback"
  );
});

test("normalizeExemptPathPattern and validateExemptPathPattern handle slashes, casing, and UNC", () => {
  assert.equal(
    normalizeExemptPathPattern("  ~/.gemini\\config\\plugins\\  ", { platform: "posix" }),
    "~/.gemini/config/plugins/"
  );
  assert.equal(
    normalizeExemptPathPattern("C:\\Users\\Alice\\.gemini\\\\config//plugins/", { platform: "win32" }),
    "c:/users/alice/.gemini/config/plugins/"
  );
  assert.equal(
    normalizeExemptPathPattern("C:\\Users\\Alice\\Docs\\", { platform: "linux" }),
    "C:/Users/Alice/Docs/"
  );
  assert.equal(
    normalizeExemptPathPattern("\\\\server\\\\share\\\\folder///sub", { platform: "win32" }),
    "//server/share/folder/sub"
  );
  assert.equal(
    validateExemptPathPattern("  .agents//skills/  ", { platform: "linux" }),
    ".agents/skills/"
  );
});

test("normalizeExemptPaths handles arrays, CSV, JSON arrays, null/undefined, and preserves order", () => {
  assert.deepEqual(
    normalizeExemptPaths(
      ["  /.agents/skills/ ", ".agents\\skills/", "docs/specs/", "DOCS/SPECS/"],
      { platform: "win32" }
    ),
    ["/.agents/skills/", ".agents/skills/", "docs/specs/"]
  );

  assert.deepEqual(
    normalizeExemptPaths(["docs/A/", "docs/a/", "docs/B/"], { platform: "linux" }),
    ["docs/A/", "docs/a/", "docs/B/"]
  );

  assert.deepEqual(
    normalizeExemptPaths("~/.gemini/config/plugins/ , /.agents/skills/ , ~/.gemini/config/plugins/", { platform: "linux" }),
    ["~/.gemini/config/plugins/", "/.agents/skills/"]
  );

  assert.deepEqual(
    normalizeExemptPaths('["docs/one/", "docs/two/", "docs/one/"]', { platform: "linux" }),
    ["docs/one/", "docs/two/"]
  );

  assert.deepEqual(
    normalizeExemptPaths(["docs/Foo/", "docs/Foo"], { platform: "linux" }),
    ["docs/Foo/"]
  );

  // exemptPathDedupKey strips trailing slashes, preserves root/drive, lowercases on win32
  assert.equal(exemptPathDedupKey("docs/Foo/", { platform: "linux" }), "docs/Foo");
  assert.equal(exemptPathDedupKey("docs/Foo", { platform: "linux" }), "docs/Foo");
  assert.equal(exemptPathDedupKey("C:/Users/Alice/", { platform: "win32" }), "c:/users/alice");
  assert.equal(exemptPathDedupKey("C:/", { platform: "win32" }), "c:/");
  assert.equal(exemptPathDedupKey("/", { platform: "linux" }), "/");

  assert.deepEqual(normalizeExemptPaths(""), []);
  assert.deepEqual(normalizeExemptPaths("   "), []);
  assert.deepEqual(normalizeExemptPaths(null), []);
  assert.deepEqual(normalizeExemptPaths(undefined), []);
});

test("validateExemptPathPattern and normalizeExemptPaths reject invalid and overly broad inputs", () => {
  const nonStrings = [null, undefined, 42, true, {}, []];
  for (const val of nonStrings) {
    assert.throws(
      () => validateExemptPathPattern(val),
      (err) => err instanceof TypeError && err.message.includes("expected a string")
    );
  }

  for (const empty of ["", "   ", "\t\n"]) {
    assert.throws(
      () => validateExemptPathPattern(empty),
      (err) => err instanceof Error && err.message.includes("cannot be empty")
    );
  }

  assert.throws(
    () => validateExemptPathPattern("~/.gemini/config/plugins/\0evil"),
    (err) => err instanceof Error && err.message.includes("null bytes")
  );

  const dangerousRoots = ["/", "//", "\\", "\\\\", "~", "~/", "~\\", "*", "/**", "C:", "C:/", "C:\\", "d:/"];
  for (const root of dangerousRoots) {
    assert.throws(
      () => validateExemptPathPattern(root, { platform: "win32" }),
      (err) => err instanceof Error && err.message.includes("root or home wildcard patterns are not allowed")
    );
  }

  const bareUnc = ["//server", "//server/", "\\\\host"];
  for (const unc of bareUnc) {
    assert.throws(
      () => validateExemptPathPattern(unc, { platform: "win32" }),
      (err) => err instanceof Error && err.message.includes("UNC path must include both host and share name")
    );
  }

  // [DEF-05] Wildcard patterns rejected
  const wildcards = ["/*", "~/*", "C:/*", "//server/share/*", "docs/*"];
  for (const wc of wildcards) {
    assert.throws(
      () => validateExemptPathPattern(wc, { platform: "win32" }),
      (err) => err instanceof Error && err.message.includes("wildcard '*' patterns are not allowed")
    );
  }

  // [DEF-05] Dot-traversal segments rejected
  const traversals = ["./", "..", "~/..", "~/.gemini/config/plugins/../../secret/"];
  for (const tr of traversals) {
    assert.throws(
      () => validateExemptPathPattern(tr, { platform: "win32" }),
      (err) => err instanceof Error && err.message.includes("relative '.' or '..' traversal segments are not allowed")
    );
  }

  assert.throws(
    () => normalizeExemptPaths("[not valid json"),
    (err) => err instanceof Error && err.message.includes("Invalid exemptPaths JSON array")
  );
  assert.throws(
    () => normalizeExemptPaths('{"not":"array"}'),
    (err) => err instanceof TypeError && err.message.includes("expected an array of path strings")
  );
  assert.throws(
    () => normalizeExemptPaths(12345),
    (err) => err instanceof TypeError && err.message.includes("expected an array or string")
  );
});

test("matchesExemptPath - Windows drive casing, POSIX case rules, home expansion, and file URIs", () => {
  const winOpts = { homeDir: "C:\\Users\\Alice", platform: "win32", cwd: "C:\\repo" };
  const posixOpts = { homeDir: "/home/alice", platform: "linux", cwd: "/repo" };

  // Home prefix expansion & case insensitivity on win32
  assert.equal(
    matchesExemptPath("c:\\users\\alice\\.gemini\\config\\plugins\\demo\\SKILL.md", DEFAULT_EXEMPT_PATHS, winOpts),
    true
  );
  assert.equal(
    matchesExemptPath("C:/Users/Alice/.GEMINI/config/SKILLS/test/SKILL.md", DEFAULT_EXEMPT_PATHS, winOpts),
    true
  );
  // Tilde in candidate path
  assert.equal(
    matchesExemptPath("~/.gemini/config/plugins/my-plugin/rules.md", DEFAULT_EXEMPT_PATHS, posixOpts),
    true
  );

  // POSIX case sensitivity
  assert.equal(
    matchesExemptPath("/home/alice/.gemini/config/plugins/demo/rules.md", DEFAULT_EXEMPT_PATHS, posixOpts),
    true
  );
  assert.equal(
    matchesExemptPath("/home/alice/.GEMINI/config/plugins/demo/rules.md", DEFAULT_EXEMPT_PATHS, posixOpts),
    false
  );

  // Relative segment matching
  assert.equal(
    matchesExemptPath("/workspace/app/.agents/skills/helper/SKILL.md", DEFAULT_EXEMPT_PATHS, posixOpts),
    true
  );
  assert.equal(
    matchesExemptPath("C:\\workspace\\app\\.gemini\\plugins\\tool\\index.js", DEFAULT_EXEMPT_PATHS, winOpts),
    true
  );
  assert.equal(
    matchesExemptPath("/workspace/.user_uploaded/doc.txt", DEFAULT_EXEMPT_PATHS, posixOpts),
    true
  );
  assert.equal(
    matchesExemptPath("C:\\workspace\\user_uploaded\\notes.txt", DEFAULT_EXEMPT_PATHS, winOpts),
    true
  );
  assert.equal(
    matchesExemptPath("/tmp/.system_generated/uploads/big.txt", DEFAULT_EXEMPT_PATHS, posixOpts),
    true
  );

  // Explicit drive-letter and UNC prefix matching
  assert.equal(
    matchesExemptPath("C:\\Shared\\Specs\\api.md", ["c:/shared/specs/"], winOpts),
    true
  );
  assert.equal(
    matchesExemptPath("C:\\Shared\\Specs", ["c:/shared/specs/"], winOpts),
    true
  );
  assert.equal(
    matchesExemptPath("\\\\fileserver\\team\\docs\\spec.md", ["//fileserver/team/docs/"], winOpts),
    true
  );

  // file:// URIs on both Windows and POSIX
  assert.equal(
    matchesExemptPath("file:///C:/Users/Alice/.gemini/config/plugins/demo/README.md", DEFAULT_EXEMPT_PATHS, winOpts),
    true
  );
  assert.equal(
    matchesExemptPath("file:///home/alice/.gemini/config/skills/demo/SKILL.md", DEFAULT_EXEMPT_PATHS, posixOpts),
    true
  );
  assert.equal(
    matchesExemptPath("file:///C:/Users/Alice/secrets/large.txt", DEFAULT_EXEMPT_PATHS, winOpts),
    false
  );
});

test("matchesExemptPath - anti-spoofing boundary checks and traversal rejection", () => {
  const winOpts = { homeDir: "C:\\Users\\Alice", platform: "win32", cwd: "C:\\repo" };
  const posixOpts = { homeDir: "/home/alice", platform: "linux", cwd: "/repo" };

  // Prefix spoofing must NOT match
  assert.equal(
    matchesExemptPath("/home/alice/.gemini/config/plugins-evil/foo.md", ["~/.gemini/config/plugins/"], posixOpts),
    false
  );
  assert.equal(
    matchesExemptPath("C:\\Users\\Alice\\.gemini\\config\\plugins-evil\\foo.md", ["~/.gemini/config/plugins/"], winOpts),
    false
  );
  assert.equal(
    matchesExemptPath("/repo/.gemini/plugins-backup/foo.md", ["/.gemini/plugins/"], posixOpts),
    false
  );
  assert.equal(
    matchesExemptPath("/repo/.agents/skills-old/SKILL.md", ["/.agents/skills/"], posixOpts),
    false
  );
  assert.equal(
    matchesExemptPath("/repo/.user_uploaded_fake/big.txt", ["/.user_uploaded/"], posixOpts),
    false
  );

  // Directory traversal spoofing must resolve via path.resolve() and NOT match
  assert.equal(
    matchesExemptPath("~/.gemini/config/plugins/../../secret.txt", DEFAULT_EXEMPT_PATHS, posixOpts),
    false
  );
  assert.equal(
    matchesExemptPath("/home/alice/.gemini/config/plugins/../../../secret.txt", DEFAULT_EXEMPT_PATHS, posixOpts),
    false
  );
  assert.equal(
    matchesExemptPath("C:\\Users\\Alice\\.gemini\\config\\plugins\\..\\..\\secret.txt", DEFAULT_EXEMPT_PATHS, winOpts),
    false
  );
  assert.equal(
    matchesExemptPath(path.posix.join("/repo/.agents/skills", "../../README.md"), DEFAULT_EXEMPT_PATHS, posixOpts),
    false
  );

  // [DEF-01] Root-anchored POSIX absolute paths must NOT match nested same-name directories
  assert.equal(
    matchesExemptPath("/home/alice/x/f.txt", ["/home/alice/x/"], posixOpts),
    true
  );
  assert.equal(
    matchesExemptPath("/tmp/home/alice/x/f.txt", ["/home/alice/x/"], posixOpts),
    false
  );
  assert.equal(
    matchesExemptPath("/tmp/foo/etc/bar.txt", ["/etc/"], posixOpts),
    false
  );
  assert.equal(
    matchesExemptPath("/etc/hosts", ["/etc/"], posixOpts),
    true
  );
  // Relative patterns and built-in segment defaults still match nested segments
  assert.equal(
    matchesExemptPath("/workspace/nested/docs/specs/design.md", ["docs/specs/"], posixOpts),
    true
  );
  assert.equal(
    matchesExemptPath("/nested/project/.user_uploaded/file.txt", DEFAULT_EXEMPT_PATHS, posixOpts),
    true
  );
  assert.equal(
    matchesExemptPath("/nested/project/.gemini/plugins/tool/index.js", DEFAULT_EXEMPT_PATHS, posixOpts),
    true
  );
  assert.equal(
    matchesExemptPath("/nested/project/.agents/skills/helper/SKILL.md", DEFAULT_EXEMPT_PATHS, posixOpts),
    true
  );

  // Empty/invalid candidates and empty pattern lists return false cleanly
  assert.equal(matchesExemptPath("", DEFAULT_EXEMPT_PATHS, posixOpts), false);
  assert.equal(matchesExemptPath("   ", DEFAULT_EXEMPT_PATHS, posixOpts), false);
  assert.equal(matchesExemptPath("/home/alice/.gemini/config/plugins/\0bad", DEFAULT_EXEMPT_PATHS, posixOpts), false);
  assert.equal(matchesExemptPath("/home/alice/.gemini/config/plugins/a.md", [], posixOpts), false);
  assert.equal(matchesExemptPath("/home/alice/.gemini/config/plugins/a.md", null, posixOpts), false);

  // [DEF-02] Invalid pattern inside list fails fast by throwing
  for (const invalidList of [["/"], ["~/"], ["C:/"], ["docs/*"], ["~/.."]]) {
    assert.throws(
      () => matchesExemptPath("/home/alice/secret.txt", invalidList, winOpts),
      (err) => err instanceof Error && err.message.includes("Invalid exempt path pattern")
    );
  }
});

test("expandHomePrefix - expands POSIX, Windows, bare tilde, and preserves non-tilde paths", () => {
  assert.equal(
    expandHomePrefix("~/docs/file.txt", { homeDir: "/home/alice", platform: "linux" }),
    "/home/alice/docs/file.txt"
  );
  assert.equal(
    expandHomePrefix("~/docs/file.txt", { homeDir: "C:\\Users\\Alice", platform: "win32" }),
    "C:\\Users\\Alice/docs/file.txt"
  );
  assert.equal(
    expandHomePrefix("~\\docs\\file.txt", { homeDir: "C:\\Users\\Alice\\", platform: "win32" }),
    "C:\\Users\\Alice\\docs\\file.txt"
  );
  assert.equal(
    expandHomePrefix("~", { homeDir: "/home/alice", platform: "linux" }),
    "/home/alice"
  );
  assert.equal(
    expandHomePrefix("/abs/path/file.txt", { homeDir: "/home/alice", platform: "linux" }),
    "/abs/path/file.txt"
  );
  assert.equal(
    expandHomePrefix("~otheruser/file.txt", { homeDir: "/home/alice", platform: "linux" }),
    "~otheruser/file.txt"
  );
  assert.equal(expandHomePrefix(null, { homeDir: "/home/alice", platform: "linux" }), "");
});

test("isDefaultExemptPath, stripDefaultExemptPaths, and withDefaultExemptPaths handle variants and immutability", () => {
  // All 8 built-in defaults are recognized
  for (const def of DEFAULT_EXEMPT_PATHS) {
    assert.equal(isDefaultExemptPath(def), true);
  }

  // Trailing-slash and backslash variants
  assert.equal(isDefaultExemptPath("~/.gemini/config/plugins", { platform: "linux" }), true);
  assert.equal(isDefaultExemptPath("~/.gemini/config/plugins/", { platform: "linux" }), true);
  assert.equal(isDefaultExemptPath("/.user_uploaded", { platform: "linux" }), true);
  assert.equal(isDefaultExemptPath("/.agents/skills", { platform: "win32" }), true);
  assert.equal(isDefaultExemptPath("\\.agents\\skills\\", { platform: "win32" }), true);

  // Windows case-insensitivity vs POSIX case-sensitivity
  assert.equal(isDefaultExemptPath("~/.GEMINI/Config/PLUGINS", { platform: "win32" }), true);
  assert.equal(isDefaultExemptPath("~/.GEMINI/Config/PLUGINS", { platform: "linux" }), true);
  assert.equal(isDefaultExemptPath("/.USER_UPLOADED", { platform: "win32" }), true);
  assert.equal(isDefaultExemptPath("/.USER_UPLOADED/", { platform: "linux" }), true);

  // Custom paths are NOT defaults
  assert.equal(isDefaultExemptPath("docs/specs/"), false);
  assert.equal(isDefaultExemptPath("~/.gemini/config/plugins-custom/"), false);
  assert.equal(isDefaultExemptPath("/.agents/skills-extra/"), false);

  // Invalid inputs still fail fast
  assert.throws(() => isDefaultExemptPath("/"), /root or home wildcard patterns are not allowed/);
  assert.throws(() => isDefaultExemptPath(""), /cannot be empty/);

  // stripDefaultExemptPaths removes defaults (including trailing-slash & case variants) and deduplicates custom paths
  assert.deepEqual(
    stripDefaultExemptPaths(
      [
        "/.user_uploaded/",
        "~/.gemini/config/plugins",
        "~/.GEMINI/config/SKILLS/",
        "docs/specs/",
        "docs/specs",
        "~/notes/"
      ],
      { platform: "win32" }
    ),
    ["docs/specs/", "~/notes/"]
  );
  assert.deepEqual(stripDefaultExemptPaths([...DEFAULT_EXEMPT_PATHS]), []);
  assert.deepEqual(stripDefaultExemptPaths([]), []);
  assert.deepEqual(stripDefaultExemptPaths(null), []);

  // withDefaultExemptPaths always prepends all 8 immutable defaults + deduplicated custom paths
  assert.deepEqual(withDefaultExemptPaths([]), [...DEFAULT_EXEMPT_PATHS]);
  assert.deepEqual(
    withDefaultExemptPaths(["~/.gemini/config/plugins", "docs/specs/", "DOCS/SPECS/"], { platform: "win32" }),
    [...DEFAULT_EXEMPT_PATHS, "docs/specs/"]
  );
  assert.deepEqual(
    withDefaultExemptPaths(["docs/A/", "docs/a/"], { platform: "linux" }),
    [...DEFAULT_EXEMPT_PATHS, "docs/A/", "docs/a/"]
  );
});

test("formatExemptPathSummary handles empty, built-in only, built-in + custom, and custom-only truncation", () => {
  assert.equal(formatExemptPathSummary([]), "");
  assert.equal(formatExemptPathSummary(null), "");
  assert.equal(
    formatExemptPathSummary([...DEFAULT_EXEMPT_PATHS]),
    "built-in exempt paths (uploads, plugins & skills)"
  );
  assert.equal(
    formatExemptPathSummary(["/.user_uploaded/", "/.agents/skills/"]),
    "built-in exempt paths (uploads, plugins & skills)"
  );
  assert.equal(
    formatExemptPathSummary([...DEFAULT_EXEMPT_PATHS, "docs/specs/", "~/notes/"]),
    "built-in exempt paths (uploads, plugins & skills) + custom (docs/specs/, ~/notes/)"
  );

  const eightCustom = Array.from({ length: 8 }, (_, i) => `/p${i}/`);
  assert.equal(
    formatExemptPathSummary([...DEFAULT_EXEMPT_PATHS, ...eightCustom]),
    "built-in exempt paths (uploads, plugins & skills) + custom (/p0/, /p1/, /p2/, /p3/, /p4/, /p5/, +2 more)"
  );

  const sixCustom = Array.from({ length: 6 }, (_, i) => `/p${i}/`);
  assert.equal(formatExemptPathSummary(sixCustom), `exempt paths (${sixCustom.join(", ")})`);

  const tenCustom = Array.from({ length: 10 }, (_, i) => `/p${i}/`);
  assert.equal(
    formatExemptPathSummary(tenCustom),
    "exempt paths (/p0/, /p1/, /p2/, /p3/, /p4/, /p5/, +4 more)"
  );
});
