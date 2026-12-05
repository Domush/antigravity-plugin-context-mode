import React, { useState, useMemo, useEffect } from 'react';
import {
  Shield,
  Zap,
  Terminal,
  Database,
  Search,
  Cpu,
  FileCode,
  CheckCircle,
  Copy,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Filter,
  BarChart3,
  Layers,
  ArrowRight,
  AlertTriangle,
  RefreshCw,
  Sparkles,
  Lock,
  HardDrive,
  Code2,
  Trash2,
  Check,
  Server,
  Activity,
  Maximize2,
  Minimize2,
  Info,
  Calendar,
  Tag,
  ArrowLeft,
  BookOpen,
  LayoutDashboard,
  FolderGit2,
  FileSpreadsheet
} from 'lucide-react';

// Pre-structured static fallback changelog data
const BUNDLED_CHANGELOG = [
  {
    version: '2.1.0',
    date: '2026-12-05',
    isLatest: true,
    added: [
      {
        title: 'Project-Scoped Search Isolation & Multi-Path Support (Schema v5)',
        desc: 'Isolates indexed files and searches strictly per workspace by default, prevents cross-project filename collisions (e.g. README.md), supports string or array paths (e.g. [".", "../shared-lib"]) in ctx_search, and provides scope: "all" for explicit cross-project search.'
      },
      {
        title: 'Smart Directory Scan Guards & .gitignore Awareness',
        desc: 'Broad directory scans default to 2 levels deep, respect .gitignore rules, skip dot-prefixed, build, log, temp, and third-party folders unless explicitly targeted, and enforce a configurable pre-index scan byte cap with subdirectory breakdowns.'
      },
      {
        title: 'Layered JSON Configuration (context-mode.json & .agents/context-mode.json)',
        desc: 'Adds user-editable global (~/.context-mode/context-mode.json) and per-project (.agents/context-mode.json) settings with environment variable overrides.'
      },
      {
        title: 'Automatic TTL Retention, 500 MB DB Cap & Compact Sidecar UI',
        desc: 'Scales auto-indexing to 5x cutoff (250 KB-2 MB) and output previews to 0.5x cutoff (1 KB-16 KB), prunes unused files (30d) and outputs/events (60d) with incremental SQLite vacuum, and introduces a compact header, 3-column metrics strip, DB Size card, and collapsible Advanced panel.'
      }
    ],
    fixed: []
  },
  {
    version: '2.0.2',
    date: '2026-12-04',
    isLatest: false,
    added: [
      {
        title: 'Faster Hook Execution & Configurable Source File Ceiling',
        desc: 'Added a zero-database fast path for guaranteed-safe tool calls, opt-in source file ceiling (CONTEXT_MODE_SOURCE_MAX_BYTES), adaptive line-range scaling, and hardened shell command checks.'
      }
    ],
    fixed: []
  },
  {
    version: '2.0.1',
    date: '2026-11-27',
    isLatest: false,
    added: [
      {
        title: 'Streamlined Plugin Identity & Structured Markdown Outputs',
        desc: 'Simplified tool headers to context-mode_ctx and formatted all MCP tool responses as clean, easy-to-scan Markdown.'
      }
    ],
    fixed: []
  },
  {
    version: '2.0.0',
    date: '2026-11-21',
    isLatest: false,
    added: [
      {
        title: 'Multi-Language Semantic Chunking Engine (lib/chunker.js)',
        desc: 'Replaced arbitrary newline byte-bucket slicing with an intelligent, syntax- and format-aware chunking engine. Supports 15+ programming languages (Python, JS/TS, Java, C#, Go, Rust, Ruby, PHP, C/C++, Shell/PowerShell, SQL), Markdown heading hierarchies, JSON/YAML, TOML/INI, HTML/XML, and logs. Preserves complete methods, docstrings, classes, and stack traces without mid-block slicing.'
      },
      {
        title: 'Context-Expanding Search Results (ctx_search)',
        desc: 'ctx_search delivers entire complete source code methods, paragraphs, or markdown sections intact (up to 2,048 bytes) instead of arbitrary word-chopped snippets. Larger files expand to clean line boundaries with line-range headers.'
      },
      {
        title: 'Structural Line Range & Scope Metadata',
        desc: 'Search hits now include startLine, endLine, context (e.g. class FlightController > def calculate_trajectory), title, and rrfScore for instant structural orientation.'
      },
      {
        title: 'SQLite Schema v4 with Unindexed Metadata Columns',
        desc: 'Upgraded SQLite virtual tables chunks and chunks_tri to schema v4 with unindexed start_line, end_line, and context columns with seamless automatic database migration.'
      },
      {
        title: 'Comprehensive 46-Test Test Suite',
        desc: 'Added 15 dedicated unit tests covering language detection, AST/syntax boundary preservation across all formats, and end-to-end SQLite search integration.'
      }
    ],
    fixed: [
      {
        title: 'Log Stack Trace Grouping',
        desc: 'Multi-line exception stack traces (Java, Node, Python at ..., Caused by:, ... 15 more) are now guaranteed to stay within the same chunk as the initiating error header.'
      },
      {
        title: 'Eliminated Mid-Word Snippet Truncation',
        desc: 'Snippet boundary snapping strictly aligns to complete lines and logical blocks, preventing broken identifiers and syntax errors.'
      }
    ]
  },
  {
    version: '1.5.0',
    date: '2026-11-21',
    isLatest: false,
    added: [
      {
        title: 'Just-In-Time On-Demand Auto-Indexing (ctx_search)',
        desc: 'ctx_search now accepts file, directory, and URL paths, automatically checking file modification timestamps (mtime) and indexing on-demand in a single call.'
      },
      {
        title: 'Tail-First Log Search (reverse: true)',
        desc: 'Added reverse parameter to ctx_search to inspect chunks in reverse ordinal order, prioritizing newest errors and fatal crashes at the end of large log files first.'
      },
      {
        title: 'Automatic Indexing Redirection on Interception',
        desc: 'When read_file or cat/Get-Content is intercepted by PreToolUse, it automatically indexes the target file into SQLite FTS5 (up to 50 MB) and provides workspace-relative search instructions.'
      },
      {
        title: 'SQLite Schema v3 (Normalized Path Primary Key)',
        desc: 'Normalized path as the primary key across sources and chunks, eliminating surrogate ID generators.'
      },
      {
        title: 'Live Active Cutoff & Exemption Injections (SessionStart & PreInvocation)',
        desc: 'Injected system notices dynamically report active single-read limits and exempt file categories, updating immediately if configurations change mid-session.'
      },
      {
        title: 'Auto-Index Limit Selector in Sidecar Dashboard',
        desc: 'Interactive selector (1MB, 5MB, 10MB, 50MB, 100MB, Off) and /api/auto-index-limit endpoint.'
      }
    ],
    fixed: [
      {
        title: 'Retired ctx_index and Surrogate sourceId',
        desc: 'Removed obsolete ctx_index tool and surrogate sourceId identifiers in favor of unified path-based ctx_search.'
      },
      {
        title: 'Double-Counting Prevention in Statistics',
        desc: 'Refactored getStats() to ensure auto-indexed files logged through read_file or run_command interceptions are not double-counted.'
      }
    ]
  },
  {
    version: '1.4.0',
    date: '2026-11-18',
    isLatest: false,
    added: [
      {
        title: 'Category Exemption Group Toggles',
        desc: 'Interactive 1-click category pills in sidecar dashboard (Images, Documents, Source Code, 3D Models, Music, Video, Archives).'
      },
      {
        title: 'Custom File Extensions Manager',
        desc: 'Dynamic addition and removal of custom user extensions (.parquet, .csv, .dump) with immediate SQLite persistence.'
      }
    ],
    fixed: [
      {
        title: 'Subagent and Primary Agent Unified Lifecycle Hooks',
        desc: 'PreToolUse evaluates all checks identically across both primary agents and subagents.'
      }
    ]
  },
  {
    version: '1.3.2',
    date: '2026-11-15',
    isLatest: false,
    added: [
      {
        title: 'Subagent & Primary Agent Unified Lifecycle Hooks',
        desc: 'PreToolUse now evaluates all lifecycle checks (un-paged file reads, unbounded command dumps, active cutoffs, and file category exemptions) identically across both primary agents and subagents.'
      },
      {
        title: 'Shared Conversation Dashboard for Subagents',
        desc: 'Interceptions and metrics generated by subagents now resolve to the root/parent conversation ID (resolveSharedSessionId), feeding directly into the active conversation dashboard in real-time with subagent badges.'
      },
      {
        title: 'Session Lifecycle Overrides Reset',
        desc: 'Added clearSessionOverrides() to ContextModeStore, clearing transient session overrides on application restart so sessions begin fresh with the Lifetime default.'
      },
      {
        title: 'Direct Indexing Telemetry (ctx_index)',
        desc: 'ctx_index now records events in the SQLite journal upon successful indexing, immediately crediting kept-out tokens.'
      }
    ],
    fixed: [
      {
        title: 'Lifetime Cutoff Propagation to New Sessions and Conversations',
        desc: 'Changing the cutoff in Lifetime scope updates cutoff:global in SQLite and clears transient session-level overrides, properly propagating to new conversations.'
      },
      {
        title: 'Accurate Context Saved Calculations (Eliminated Double-Counting)',
        desc: 'Refactored getStats() to prevent execution outputs from being counted twice across events and sources.'
      },
      {
        title: 'MCP Server Root Session Binding',
        desc: 'Bound session ID resolution to ANTIGRAVITY_ROOT_CONVERSATION_ID and ANTIGRAVITY_PARENT_CONVERSATION_ID.'
      }
    ]
  },
  {
    version: '1.2.1',
    date: '2026-11-15',
    isLatest: false,
    added: [],
    fixed: [
      {
        title: 'CI Test Database Contention (CONTEXT_MODE_DB_PATH)',
        desc: 'Configured test suites to run in dedicated isolated temporary directories, preventing database lock contention (SQLITE_BUSY).'
      },
      {
        title: 'SQLite Busy Timeout',
        desc: 'Added PRAGMA busy_timeout = 5000; to database initialization with robust fallback handling for concurrent WAL operations.'
      },
      {
        title: 'Category Exemption Group Toggles',
        desc: 'Replaced long lists of individual chips with 1-click category pills (Images, Documents, 3D Models, Music, Video, Archives, Source Code).'
      },
      {
        title: 'Streamlined Custom File Types & Status Banner',
        desc: 'Restricted exemption tags to user-added custom types (.csv, .parquet) and replaced distracting animations with steady indicators.'
      },
      {
        title: 'Dynamic Upper-Right Version Badge',
        desc: 'Displays the active plugin version badge in the top-right header cluster of the dashboard.'
      }
    ]
  },
  {
    version: '1.2.0',
    date: '2026-11-15',
    isLatest: false,
    added: [],
    fixed: [
      {
        title: 'Quoted Path Stripping in PreToolUse',
        desc: 'Added path argument sanitization to strip enclosing quotes, decode URI schemes, and trim line anchor fragments.'
      },
      {
        title: 'Dynamic Command Inspection (No Hardcoded Extension Whitelist)',
        desc: 'Dynamically extracts target paths in cat, type, and Get-Content commands, checking against active cutoffs.'
      },
      {
        title: 'Live Interception Feed in Dashboard & Active/Paused Toggle',
        desc: 'Interactive button allowing users to pause context mode on demand, persisting state in SQLite.'
      },
      {
        title: 'Dual-Color Single Progress Bar & Reformatted Metric Rows',
        desc: 'Replaced tall vertical card stacks with space-efficient horizontal key-value rows and dual-color context reduction bar.'
      }
    ]
  },
  {
    version: '1.1.0',
    date: '2026-11-14',
    isLatest: false,
    added: [
      {
        title: '3-Way Telemetry Scope Toggle',
        desc: 'Switch between Conversation (active chat UUID), Session (current app run), and Lifetime (all-time cumulative database metrics).'
      },
      {
        title: 'Interactive Cutoff Dropdown & Dynamic Line Slice Gating',
        desc: 'Scoped cutoff selector (2 KB to 64 KB, none) with dynamic line slice scaling.'
      },
      {
        title: 'Default MS Office Exemptions',
        desc: 'Added .docx, .xlsx, .pptx to default binary exemptions.'
      },
      {
        title: 'Automated LRU Database Pruning',
        desc: 'Capped stored sources to 50 per session and 200 total to prevent unbounded SQLite growth.'
      }
    ],
    fixed: [
      {
        title: 'Sidecar Token Authentication & Dual GET/POST Support',
        desc: 'Fixed sidecar authentication to prevent 401/405 errors inside Antigravity aux pane webviews.'
      }
    ]
  },
  {
    version: '1.0.0',
    date: '2026-11-14',
    isLatest: false,
    added: [
      {
        title: 'Native Antigravity App Plugin Bundle',
        desc: 'Complete manifest and customization suite (plugin.json, hooks.json, mcp_config.json).'
      },
      {
        title: 'Stdio MCP Server with 8 Core Context Tools',
        desc: 'Zero-dependency JSON-RPC server implementing ctx_execute, ctx_batch, ctx_index, ctx_search, ctx_resume, ctx_stats, ctx_doctor, ctx_purge.'
      },
      {
        title: 'SQLite FTS5 Storage Engine & RRF Ranking',
        desc: 'Native node:sqlite DatabaseSync layer with WAL mode and BM25 + Trigram Reciprocal Rank Fusion.'
      },
      {
        title: 'Auxiliary Pane Sidecar Web UI',
        desc: 'Real-time telemetry dashboard featuring reduction rate metrics and interactive FTS5 search.'
      }
    ],
    fixed: []
  }
];

function parseMarkdownToChangelog(markdown) {
  try {
    const lines = markdown.split('\n');
    const releases = [];
    let currentRelease = null;
    let currentSection = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      const versionMatch = line.match(/^##\s+\[?v?([0-9]+\.[0-9]+\.[0-9]+)\]?\s*(?:-\s*([0-9]{4}-[0-9]{2}-[0-9]{2}))?/);
      if (versionMatch) {
        if (currentRelease) releases.push(currentRelease);
        currentRelease = {
          version: versionMatch[1],
          date: versionMatch[2] || 'Latest',
          isLatest: releases.length === 0,
          added: [],
          fixed: []
        };
        currentSection = null;
        continue;
      }

      if (!currentRelease) continue;

      if (line.startsWith('### Added')) {
        currentSection = 'added';
        continue;
      } else if (line.startsWith('### Fixed')) {
        currentSection = 'fixed';
        continue;
      } else if (line.startsWith('###')) {
        currentSection = 'added';
        continue;
      }

      if (currentSection && line.startsWith('- ')) {
        const itemText = line.substring(2).trim();
        const titleMatch = itemText.match(/^\*\*([^*]+)\*\*:\s*(.+)$/);
        if (titleMatch) {
          currentRelease[currentSection].push({
            title: titleMatch[1],
            desc: titleMatch[2]
          });
        } else {
          currentRelease[currentSection].push({
            title: itemText.split(':')[0] || 'Change',
            desc: itemText
          });
        }
      }
    }

    if (currentRelease) releases.push(currentRelease);
    return releases.length > 0 ? releases : null;
  } catch (err) {
    return null;
  }
}

export default function App() {
  const [currentPage, setCurrentPage] = useState('home');
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedToolCode, setCopiedToolCode] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Live Dynamic Plugin Metadata
  const [latestVersion, setLatestVersion] = useState('2.1.0');
  const [isLiveVersion, setIsLiveVersion] = useState(false);
  const [changelogData, setChangelogData] = useState(BUNDLED_CHANGELOG);

  // Changelog Filtering State
  const [changelogSearch, setChangelogSearch] = useState('');
  const [changelogFilterType, setChangelogFilterType] = useState('all');

  // Playground / Simulator State
  const [selectedWorkload, setSelectedWorkload] = useState('crash_dump');
  const [workloadCategory, setWorkloadCategory] = useState('enterprise');
  const [cutoffKb, setCutoffKb] = useState(8);
  const [isProtected, setIsProtected] = useState(true);
  const [searchTerm, setSearchTerm] = useState('SIGSEGV');
  const [searchActiveCategory, setSearchActiveCategory] = useState('all');

  // MCP Tools Explorer State
  const [selectedToolIndex, setSelectedToolIndex] = useState(0);

  // File Extension Tester State
  const [customExtInput, setCustomExtInput] = useState('');
  const [customExtensions, setCustomExtensions] = useState(['.parquet', '.csv', '.dump']);

  // FAQ Accordion State
  const [openFaq, setOpenFaq] = useState(0);
  const [osTab, setOsTab] = useState('windows');
  const [installTab, setInstallTab] = useState('npx'); // 'npx' | 'git'
  const [gitOsTab, setGitOsTab] = useState('windows'); // 'windows' | 'unix'

  const formatSize = (kb) => {
    if (kb >= 1024) return `${(kb / 1024).toFixed(0)} MB`;
    return `${kb} KB`;
  };

  useEffect(() => {
    const handleHash = () => {
      if (window.location.hash === '#changelog') {
        setCurrentPage('changelog');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setCurrentPage('home');
      }
    };

    handleHash();
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  useEffect(() => {
    fetch('https://registry.npmjs.org/antigravity-plugin-context-mode/latest')
      .then((res) => {
        if (!res.ok) throw new Error('NPM API error');
        return res.json();
      })
      .then((data) => {
        if (data && data.version) {
          setLatestVersion(data.version);
          setIsLiveVersion(true);
        }
      })
      .catch(() => {});

    fetch('https://raw.githubusercontent.com/Domush/antigravity-plugin-context-mode/main/CHANGELOG.md')
      .then((res) => {
        if (!res.ok) throw new Error('GitHub Raw error');
        return res.text();
      })
      .then((markdown) => {
        const parsed = parseMarkdownToChangelog(markdown);
        if (parsed && parsed.length > 0) {
          setChangelogData(parsed);
        }
      })
      .catch(() => {});
  }, []);

  const navigateTo = (page, anchorId = null) => {
    setCurrentPage(page);
    setMobileMenuOpen(false);
    if (page === 'changelog') {
      window.location.hash = 'changelog';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.location.hash = '';
      if (anchorId) {
        setTimeout(() => {
          const el = document.getElementById(anchorId);
          if (el) el.scrollIntoView({ behavior: 'smooth' });
        }, 100);
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const handleCopy = (text, type = 'cmd') => {
    navigator.clipboard.writeText(text);
    if (type === 'cmd') {
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2000);
    } else {
      setCopiedToolCode(type);
      setTimeout(() => setCopiedToolCode(null), 2000);
    }
  };

  // Comprehensive Workload Dictionary including Crash Dumps, 350+ Server Logs, and 15,000-File Monorepo
  const workloads = {
    crash_dump: {
      category: 'enterprise',
      name: 'read_file("crash_dump.dmp")',
      type: '100 MB Crash Dump',
      rawKb: 102400, // 100 MB
      rawTokens: 25600000, // ~25.6M tokens
      lines: 1850000,
      description: 'Agent attempting an unbounded read of a 100 MB native application crash dump with stack traces and memory registers.',
      rawSample: `[DUMP HEADER] SIGSEGV (0x00007fff8921a000) Crash Thread: 0x7fa2
Process: engine_server.exe | Subsystem: VulkanCore
Registers: RAX=0x0000000000000000 RBX=0x0000000000000000 RCX=0x00007fa214b8
... [1,850,000 lines of register dumps, heap hex, and un-paged stack frames] ...
[FAULTING INSTRUCTION] mov rax, [rbx + 0x18] (NullPointer dereference)
Stacktrace: at RenderBufferPool.AllocateHeap(buffer.cc:842)`,
      filteredSnippet: `[SQLite FTS5 BM25 match (Score 26.4)]:
[FAULTING INSTRUCTION] mov rax, [rbx + 0x18] (NullPointer dereference)
Faulting Address: 0x00007fff8921a412 | Thread 0x7fa2
Stacktrace: at RenderBufferPool.AllocateHeap(buffer.cc:842)
Resolution: Initialize SwapChain RenderTargetBuffer prior to invocation.`,
      filteredTokens: 88,
    },
    logs_cluster: {
      category: 'enterprise',
      name: 'grep -rn "502 Bad Gateway" /var/log/nginx/*.log',
      type: '350+ Rotating Logs',
      rawKb: 491520, // 480 MB
      rawTokens: 122880000, // 122.8M tokens
      lines: 4200000,
      description: 'Agent attempting recursive grep/read across 350 rotating NGINX and cluster logs for intermittent 502/504 gateway timeouts.',
      rawSample: `[2026-11-16 02:14:08] 192.168.1.42 GET /api/v2/telemetry HTTP/1.1 200 142ms
[2026-11-16 02:14:09] 192.168.1.18 POST /api/v2/auth HTTP/1.1 200 89ms
... [4,200,000 lines of repetitive access logs across 350 .log files] ...
[2026-11-16 03:22:41] 10.0.4.12 POST /api/v2/checkout HTTP/1.1 502 Bad Gateway upstream timed out (110: Connection timed out) while connecting to upstream: "http://10.0.12.88:8080/checkout"`,
      filteredSnippet: `[SQLite FTS5 BM25 + Trigram RRF across 350 files (Query: "502 Bad Gateway upstream timed out")]:
File: /var/log/nginx/access.2026-11-16.log:3,842,110
[2026-11-16 03:22:41] POST /api/v2/checkout 502 Bad Gateway
Upstream: 10.0.12.88:8080 (checkout-service-pod-3b)
Root Cause: Upstream TCP SYN timeout (110: Connection timed out). 34 instances aggregated.`,
      filteredTokens: 92,
    },
    monorepo_search: {
      category: 'enterprise',
      name: 'Full Monorepo Search ("deprecatedVerifyToken")',
      type: '15,000-File Monorepo',
      rawKb: 358400, // 350 MB
      rawTokens: 89600000, // 89.6M tokens
      lines: 3600000,
      description: 'Agent searching across a 15,000-file repository to audit deprecated authentication call sites without flooding the prompt with whole files.',
      rawSample: `// packages/auth/src/legacy/auth_v1.ts: 850 lines
// packages/billing/src/payment_handler.ts: 1,420 lines
... [3.6 million lines across 15,000 TypeScript, Python, and Go source files] ...
import { deprecatedVerifyToken } from '@enterprise/auth-legacy';
export async function handleBillingSession(token: string) {
  return deprecatedVerifyToken(token, { bypassMfa: false });
}`,
      filteredSnippet: `[SQLite FTS5 Codebase Index: 15,000 files in ~/.context-mode/context.db]:
Matches for "deprecatedVerifyToken": 2 call sites found in 4.8ms:
1. packages/billing/src/session.ts:42
   -> deprecatedVerifyToken(token, { bypassMfa: false })
2. services/gateway/src/middleware/auth.ts:188
   -> const session = await deprecatedVerifyToken(headerToken);`,
      filteredTokens: 104,
    },
    editor_log: {
      category: 'dev',
      name: 'Get-Content Logs/Editor.log',
      type: 'Local Editor Trace',
      rawKb: 65,
      rawTokens: 16250,
      lines: 2450,
      description: 'Editor trace with thousands of debug logs & 1 critical crash trace.',
      rawSample: `[2026-11-15 18:20:11.102] [DEBUG] Initializing engine core...
[2026-11-15 18:20:11.145] [DEBUG] Loading render subsystem Vulkan 1.3...
[2026-11-15 18:20:12.890] [INFO] Allocated 4096MB VRAM pool
... [2,430 lines of verbose shader compilation & texture loading] ...
[2026-11-15 18:23:45.912] [FATAL] NullPointerException: RenderTargetBuffer is uninitialized at Line 412
[2026-11-15 18:23:45.915] [ERROR] Stacktrace: at VulkanPipeline.renderFrame(pipeline.cc:412)
[2026-11-15 18:23:45.919] [FATAL] Application terminated abnormally with code 0xC0000005`,
      filteredSnippet: `[SQLite FTS5 BM25 match (Score 18.4)]:
[2026-11-15 18:23:45.912] [FATAL] NullPointerException: RenderTargetBuffer is uninitialized at Line 412
[2026-11-15 18:23:45.915] [ERROR] Stacktrace: at VulkanPipeline.renderFrame(pipeline.cc:412)
[2026-11-15 18:23:45.919] [FATAL] Application terminated abnormally with code 0xC0000005`,
      filteredTokens: 85,
    },
    vitest_output: {
      category: 'dev',
      name: 'vitest run --coverage',
      type: 'Full Test Runner',
      rawKb: 128,
      rawTokens: 32000,
      lines: 4800,
      description: 'Full test runner output across 240 test suites with 1 failed assertion.',
      rawSample: `✓ src/auth/login.test.ts (14 tests) 42ms
✓ src/db/schema.test.ts (28 tests) 110ms
... [4,780 lines of passing unit and integration checks] ...
FAIL src/billing/webhook.test.ts > handles Stripe invoice.payment_failed
AssertionError: expected 'active' to equal 'past_due'
  - Expected: "past_due"
  + Received: "active"
  at /app/src/billing/webhook.test.ts:89:22`,
      filteredSnippet: `[Thinking in Code ctx_execute extraction]:
FAIL src/billing/webhook.test.ts > handles Stripe invoice.payment_failed
AssertionError: expected 'active' to equal 'past_due'
  - Expected: "past_due"
  + Received: "active"
  at /app/src/billing/webhook.test.ts:89:22`,
      filteredTokens: 112,
    },
    git_diff: {
      category: 'dev',
      name: 'git diff main..feature-branch',
      type: 'VCS Multi-File Diff',
      rawKb: 92,
      rawTokens: 23000,
      lines: 3200,
      description: 'Large refactor diff containing package lockfile changes & 1 breaking signature change.',
      rawSample: `diff --git a/package-lock.json b/package-lock.json
index 4b8c9d1..9e2a1b4 100644
--- a/package-lock.json
+++ b/package-lock.json
... [3,150 lines of dependency hashes and lockfile updates] ...
diff --git a/src/api/auth.ts b/src/api/auth.ts
- export function verifySessionToken(token: string): boolean
+ export async function verifySessionToken(token: string, req: Request): Promise<AuthContext>`,
      filteredSnippet: `[SQLite FTS5 Trigram Diff Analysis]:
File: src/api/auth.ts:44
- export function verifySessionToken(token: string): boolean
+ export async function verifySessionToken(token: string, req: Request): Promise<AuthContext>`,
      filteredTokens: 96,
    }
  };

  const currentWorkload = workloads[selectedWorkload] || workloads.crash_dump;
  const isBlocked = isProtected && (cutoffKb > 0 && currentWorkload.rawKb > cutoffKb);

  const effectiveTokens = isBlocked ? currentWorkload.filteredTokens : currentWorkload.rawTokens;
  const tokensSaved = currentWorkload.rawTokens - effectiveTokens;
  const percentSaved = ((tokensSaved / currentWorkload.rawTokens) * 100).toFixed(
    currentWorkload.rawKb >= 1024 ? 4 : 1
  );
  const costDollars = (tokensSaved / 1_000_000) * 3.0;
  const savedCost = costDollars < 0.01 ? '< $0.01' : `$${costDollars.toFixed(2)}`;

  // Filtered changelog releases
  const filteredChangelog = useMemo(() => {
    const q = changelogSearch.toLowerCase().trim();
    return changelogData
      .map((release) => {
        const addedMatches = (release.added || []).filter((item) => {
          const matchesQuery = !q || item.title.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q);
          const matchesFilter = changelogFilterType === 'all' || changelogFilterType === 'added';
          return matchesQuery && matchesFilter;
        });

        const fixedMatches = (release.fixed || []).filter((item) => {
          const matchesQuery = !q || item.title.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q);
          const matchesFilter = changelogFilterType === 'all' || changelogFilterType === 'fixed';
          return matchesQuery && matchesFilter;
        });

        return {
          ...release,
          added: addedMatches,
          fixed: fixedMatches,
          hasMatches: addedMatches.length > 0 || fixedMatches.length > 0 || (!q && changelogFilterType === 'all')
        };
      })
      .filter((r) => r.hasMatches);
  }, [changelogData, changelogSearch, changelogFilterType]);

  // MCP Tools catalog (7 specialized tools)
  const mcpTools = [
    {
      id: 'ctx_execute',
      name: 'ctx_execute',
      tag: 'Sandboxing',
      summary: 'Runs sandboxed Node.js, Python, or PowerShell scripts with token & memory limits.',
      whenToUse: 'When an agent needs to inspect a large JSON payload, filter build errors, or slice logs without loading raw data.',
      params: [
        { name: 'code', type: 'string', required: true, desc: 'Script code to execute' },
        { name: 'language', type: "'node' | 'python' | 'powershell' | 'shell'", required: false, desc: 'Runtime environment (default: shell)' },
        { name: 'intent', type: 'string', required: false, desc: 'Description of what the script accomplishes' }
      ],
      exampleSnippet: `// Example agent call to inspect a 200MB JSON response
const res = await call_mcp_tool({
  ServerName: "antigravity-plugin-context-mode_context-mode",
  ToolName: "ctx_execute",
  Arguments: {
    language: "node",
    code: \`
      const fs = require('fs');
      const data = JSON.parse(fs.readFileSync('output.json', 'utf8'));
      const errors = data.events.filter(e => e.level === 'error');
      console.log(JSON.stringify(errors.slice(0, 3), null, 2));
    \`
  }
});`
    },
    {
      id: 'ctx_search',
      name: 'ctx_search',
      tag: 'Search & JIT Index',
      summary: 'Searches SQLite FTS5 using BM25 stemming & Trigram RRF with language-aware semantic chunking and JIT auto-indexing.',
      whenToUse: 'When locating functions, symbols, configs, or errors in any file, directory, or URL. Automatically indexes on-demand and returns complete methods intact.',
      params: [
        { name: 'queries', type: 'string[]', required: true, desc: 'Keywords, exact phrases, or identifiers' },
        { name: 'path', type: 'string | string[]', required: false, desc: 'File, directory, URL, or array of paths (required to auto-index unindexed files on disk)' },
        { name: 'depth', type: 'number', required: false, desc: 'Directory scan depth (default 2; max 2 at root, up to 5 on explicit subdirectories)' },
        { name: 'scope', type: "'worktree' | 'session' | 'all'", required: false, desc: 'Scope when path is omitted (default: worktree)' },
        { name: 'reverse', type: 'boolean', required: false, desc: 'Tail-first inspection for logs (newest errors first)' },
        { name: 'limit', type: 'number', required: false, desc: 'Max ranked chunks to return (default: 5)' }
      ],
      exampleSnippet: `// Search across project files or multiple directories with JIT auto-indexing
const res = await call_mcp_tool({
  ServerName: "context-mode_ctx",
  ToolName: "ctx_search",
  Arguments: {
    queries: ["computeDeltaV"],
    path: ["src/", "../shared-math/"]
  }
});
// Hits return: { startLine: 12, endLine: 24, context: "class NavigationService > computeDeltaV", snippet: "..." }`
    },
    {
      id: 'ctx_batch',
      name: 'ctx_batch',
      tag: 'Batching',
      summary: 'Runs multiple shell commands in batch and indexes the combined output into SQLite FTS5.',
      whenToUse: 'Run git status, git log -n 5, and npm test simultaneously, indexing results without prompt flooding.',
      params: [
        { name: 'commands', type: 'string[]', required: true, desc: 'Array of shell commands to execute' },
        { name: 'queries', type: 'string[]', required: false, desc: 'Optional queries to filter batch output' }
      ],
      exampleSnippet: `// Batch triage commands
const res = await call_mcp_tool({
  ServerName: "antigravity-plugin-context-mode_context-mode",
  ToolName: "ctx_batch",
  Arguments: {
    commands: ["git status --short", "git branch -v", "npm test"],
    queries: ["failing", "error"]
  }
});`
    },
    {
      id: 'ctx_stats',
      name: 'ctx_stats',
      tag: 'Metrics',
      summary: 'Displays a formatted savings report, prompt tokens spared, and database health metrics.',
      whenToUse: 'Inspect how many tokens and dollars your agent saved during the current session.',
      params: [],
      exampleSnippet: `// Fetch session token savings
const res = await call_mcp_tool({
  ServerName: "antigravity-plugin-context-mode_context-mode",
  ToolName: "ctx_stats",
  Arguments: {}
});
// Output: { totalQueries: 48, rawTokensIntercepted: 125000000, deliveredTokens: 14200, savingsRatio: '99.98%' }`
    },
    {
      id: 'ctx_resume',
      name: 'ctx_resume',
      tag: 'Session',
      summary: 'Returns recent indexed sources, active search pointers, and session checkpoints.',
      whenToUse: 'Re-orienting the agent after context compaction or long multi-turn sessions.',
      params: [
        { name: 'sessionId', type: 'string', required: false, desc: 'Target session ID' }
      ],
      exampleSnippet: `const res = await call_mcp_tool({
  ServerName: "antigravity-plugin-context-mode_context-mode",
  ToolName: "ctx_resume",
  Arguments: {}
});`
    },
    {
      id: 'ctx_doctor',
      name: 'ctx_doctor',
      tag: 'Diagnostics',
      summary: 'Performs health checks on SQLite WAL mode, database integrity, and platform runtimes.',
      whenToUse: 'Verify that node:sqlite, python3, and powershell/bash are properly detected.',
      params: [],
      exampleSnippet: `const res = await call_mcp_tool({
  ServerName: "antigravity-plugin-context-mode_context-mode",
  ToolName: "ctx_doctor",
  Arguments: {}
});
// Output: { sqlite: '3.45.1 (node:sqlite)', walMode: true, node: 'v24.13.0', python: '3.12.2', status: 'HEALTHY' }`
    },
    {
      id: 'ctx_purge',
      name: 'ctx_purge',
      tag: 'Maintenance',
      summary: 'Clears stored sources, SQLite FTS5 records, and event logs for a fresh task.',
      whenToUse: 'Wipe conversation index when starting an unrelated project or clearing test artifacts.',
      params: [
        { name: 'olderThanHours', type: 'number', required: false, desc: 'Optional age filter' }
      ],
      exampleSnippet: `const res = await call_mcp_tool({
  ServerName: "antigravity-plugin-context-mode_context-mode",
  ToolName: "ctx_purge",
  Arguments: {
    olderThanHours: 0 // Purge all
  }
});`
    }
  ];

  // Search Inspector Mock Data with multi-log and monorepo matches (v2.0 Intact Chunks)
  const searchResults = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    const mockDb = [
      {
        id: 1,
        source: 'services/navigation.ts',
        category: 'code',
        startLine: 24,
        endLine: 38,
        line: 24,
        score: 31.5,
        matchType: 'Intact Method (v2.0 Chunker)',
        content: `  public async computeOrbitalDeltaV(burnTimeSeconds: number): Promise<number> {
    const thrustNewtons = 450000;
    const massKg = 25000;
    const acceleration = thrustNewtons / massKg;
    return acceleration * burnTimeSeconds;
  }`,
        context: 'class NavigationService > computeOrbitalDeltaV()'
      },
      {
        id: 2,
        source: '/var/log/nginx/access.2026-11-21.log',
        category: 'logs',
        startLine: 3842,
        endLine: 3844,
        line: 3842,
        score: 29.2,
        matchType: 'BM25 Exact (350 Logs Cluster)',
        content: '[2026-11-21 03:22:41] POST /api/v2/checkout HTTP/1.1 502 Bad Gateway upstream timed out (110: Connection timed out)',
        context: 'Log Cluster Search: Upstream 10.0.12.88:8080 timeout across 350 rotating server logs'
      },
      {
        id: 3,
        source: 'packages/billing/src/session.ts',
        category: 'code',
        startLine: 35,
        endLine: 49,
        line: 42,
        score: 28.1,
        matchType: 'Trigram Match (15,000 Files Monorepo)',
        content: `  async verifyTokenWithFallback(token: string) {
    // Audit site: deprecated token validation
    const authResult = await deprecatedVerifyToken(token, { bypassMfa: false });
    return authResult.valid;
  }`,
        context: 'class SessionManager > verifyTokenWithFallback()'
      },
      {
        id: 4,
        source: 'crash_dump.dmp',
        category: 'logs',
        startLine: 1842010,
        endLine: 1842018,
        line: 1842010,
        score: 26.4,
        matchType: 'BM25 Exact + Trigram',
        content: '[FAULTING INSTRUCTION] mov rax, [rbx + 0x18] (SIGSEGV address boundary fault)',
        context: '100 MB Crash Dump: RenderBufferPool::AllocateHeap() thread fault'
      },
      {
        id: 5,
        source: 'Logs/Editor.log',
        category: 'logs',
        startLine: 410,
        endLine: 425,
        line: 412,
        score: 22.8,
        matchType: 'Grouped Error & Stack Trace',
        content: `[2026-11-21 12:00:30] [FATAL] NullPointerException: RenderTargetBuffer is uninitialized at Line 412
    at VulkanPipeline.bindSwapchain (/engine/vulkan_pipeline.cc:412:12)
    at RenderLoop.renderFrame (/engine/render_loop.cc:184:5)
    Caused by: FramebufferBindingException: Swapchain image count mismatch`,
        context: '[FATAL] NullPointerException: RenderTargetBuffer is uninitialized'
      },
      {
        id: 6,
        source: 'docs/architecture.md',
        category: 'code',
        startLine: 45,
        endLine: 62,
        line: 45,
        score: 21.4,
        matchType: 'Intact Markdown Section',
        content: `### SQLite Virtual Tables

Using FTS5 virtual tables with trigram tokenizers for sub-token matching.

| Table | Tokenizer | UNINDEXED Columns |
| :--- | :--- | :--- |
| chunks | porter unicode61 | start_line, end_line, context |
| chunks_tri | trigram | start_line, end_line, context |`,
        context: '# Architecture > ## Storage Engine > ### SQLite Virtual Tables'
      }
    ];

    if (!q) return mockDb;
    return mockDb.filter((item) => {
      const matchesSearch =
        item.content.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q) ||
        item.context.toLowerCase().includes(q);
      const matchesCategory = searchActiveCategory === 'all' || item.category === searchActiveCategory;
      return matchesSearch && matchesCategory;
    });
  }, [searchTerm, searchActiveCategory]);

  const addCustomExtension = (e) => {
    e.preventDefault();
    let ext = customExtInput.trim().toLowerCase();
    if (!ext) return;
    if (!ext.startsWith('.')) ext = '.' + ext;
    if (!customExtensions.includes(ext)) {
      setCustomExtensions([...customExtensions, ext]);
    }
    setCustomExtInput('');
  };

  const removeCustomExtension = (ext) => {
    setCustomExtensions(customExtensions.filter((e) => e !== ext));
  };

  const faqs = [
    {
      q: 'How does intelligent content chunking work in v2.0?',
      a: 'In v2.0, chunking is syntax- and language-aware. Rather than splitting on arbitrary byte or line buckets, Context Mode uses dedicated parsers for 15+ programming languages (Python, TypeScript, JS, Java, C#, Go, Rust, Ruby, PHP, C++, Shell, SQL), Markdown, JSON, YAML, TOML, and logs. It keeps complete functions, classes, markdown sections, and multi-line stack traces intact without mid-statement fracturing.'
    },
    {
      q: 'How do search results provide contextual information without truncation in v2.0?',
      a: 'ctx_search returns complete source code methods, paragraphs, or markdown sections whenever possible (up to 2,048 bytes) instead of chopped snippet fragments. It also includes startLine, endLine, and context (enclosing scope e.g. class FlightComputer > calculateTrajectory()) so the model immediately understands the code structure.'
    },
    {
      q: 'How does Just-In-Time (JIT) auto-indexing & project isolation work with ctx_search?',
      a: 'Omitting path searches pre-indexed content strictly within your active project (worktree). Passing path (a file, directory, URL, or array of paths like [".", "../shared-lib"]) automatically indexes unindexed or modified files Just-In-Time while respecting .gitignore, dot-directory, depth (default 2), and scan-byte guards. Use scope: "all" when you intentionally want cross-project results.'
    },
    {
      q: 'How can I customize cutoffs, ignored directories, and database retention?',
      a: 'Edit ~/.context-mode/context-mode.json (auto-created with defaults) for global settings or add .agents/context-mode.json inside any repository for per-project overrides, with CONTEXT_MODE_* environment variables taking top precedence. By default, unused files expire after 30 days, command outputs/events after 60 days, and database size stays capped at 500 MB via incremental vacuum.'
    },
    {
      q: 'Does Antigravity Context Mode send any files or prompt data over the internet?',
      a: 'No, absolutely never. Context Mode is 100% local-first. All indexing is performed locally inside your home directory (~/.context-mode/context.db) using Node.js’s native SQLite engine (DatabaseSync). Zero telemetry, zero external APIs, zero network round-trips.'
    },
    {
      q: 'How does Context Mode differ from standard context compression or compaction?',
      a: 'Standard compaction happens reactively after your context window has already filled up, which causes severe "agent amnesia" (erasing earlier system prompt instructions and constraints). Context Mode is proactive: it uses a Pre-Tool-Use lifecycle hook to intercept massive outputs before they enter the prompt in the first place.'
    },
    {
      q: 'How does Context Mode handle searching hundreds of rotating log files or a 15,000-file monorepo?',
      a: 'Instead of having the agent execute an unbounded grep or dump 100MB+ of text into the conversation history, Context Mode indexes files into SQLite FTS5. The agent then runs ctx_search to execute a sub-5ms BM25 + Trigram query with Reciprocal Rank Fusion, returning only the exact ranked lines without polluting the prompt.'
    },
    {
      q: 'Are images, PDFs, and 3D models blocked by Context Mode?',
      a: 'No. Visual and document attachments (PNG, JPG, PDF, SVG, Blend, FBX, etc.) are exempted by default. Multimodal coding agents need to see actual images and blueprints to understand UI and 3D scenes. Only unbounded text files, crash dumps, and source dumps are gated.'
    },
    {
      q: 'What is the "Thinking in Code" pattern?',
      a: 'Instead of an agent reading an entire 100 MB crash dump or database export into its prompt to search for an error, the agent calls ctx_execute to run a 3-line sandboxed script (Node.js, Python, or PowerShell). The script filters the data locally and returns only the final summary (e.g. 50 tokens instead of 25,000,000).'
    },
    {
      q: 'Can I adjust the 8 KB cutoff threshold?',
      a: 'Yes. You can configure it dynamically via the CONTEXT_MODE_MAX_READ_BYTES environment variable (e.g., 2048 for 2 KB, 16384 for 16 KB) or set it to 0 to disable byte limits completely. Line-range slices scale automatically (2 KB: ≤ 50 lines, 8 KB: ≤ 200 lines, 32 KB: ≤ 800 lines).'
    },
    {
      q: 'Does this require Python or C++ compiler dependencies on Windows?',
      a: 'Zero compilation needed! Context Mode uses native Node 22+ node:sqlite (DatabaseSync) and standard child_process. There is no node-gyp, no Python requirement, and no native C++ rebuild required.'
    }
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans selection:bg-emerald-500/30 selection:text-emerald-200">
      {/* Top Announcement Banner with Dynamic Live Version */}
      <div className="bg-gradient-to-r from-emerald-950/80 via-slate-900 to-cyan-950/80 border-b border-emerald-500/20 py-2 px-4 text-center text-xs sm:text-sm font-mono text-emerald-300 flex items-center justify-center gap-2">
        <Sparkles className="w-4 h-4 text-emerald-400 animate-pulse shrink-0" />
        <span className="font-semibold text-white">v{latestVersion} Released:</span>
        <span className="hidden sm:inline">Project-Scoped Search, Layered JSON Config &amp; Auto-Pruning!</span>
        <code className="bg-emerald-500/10 px-2 py-0.5 rounded text-emerald-200 border border-emerald-500/30 flex items-center gap-1.5 ml-1">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
          npx antigravity-plugin-context-mode install
        </code>
        <button
          onClick={() => navigateTo('changelog')}
          className="underline hover:text-white transition-colors ml-1 hidden sm:inline"
        >
          View Changelog →
        </button>
      </div>

      {/* Main Navigation Header */}
      <header className="sticky top-0 z-50 backdrop-blur-md bg-slate-950/80 border-b border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div
            onClick={() => navigateTo('home')}
            className="flex items-center gap-3 cursor-pointer group"
          >
            <div className="relative flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/10 border border-emerald-500/30 shadow-inner group-hover:border-emerald-500/60 transition-colors">
              <Shield className="w-5 h-5 text-emerald-400" />
              <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
              </span>
            </div>
            <div className="flex-shrink-0">
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-tight text-white text-base sm:text-lg whitespace-nowrap">
                  Context Mode
                </span>
                <span className="bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 px-2 py-0.5 rounded-full text-xs font-mono flex items-center gap-1 whitespace-nowrap flex-shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
                  v{latestVersion}
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block whitespace-nowrap">For Google Antigravity App</p>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-4 lg:gap-6 text-sm font-medium text-slate-300">
            <button
              onClick={() => navigateTo('home', 'how-it-works')}
              className={`hover:text-emerald-400 transition-colors whitespace-nowrap ${currentPage === 'home' ? 'text-slate-200' : 'text-slate-400'}`}
            >
              How It Works
            </button>
            <button
              onClick={() => navigateTo('home', 'simulator')}
              className="hover:text-emerald-400 transition-colors whitespace-nowrap"
            >
              Simulator & Scenarios
            </button>
            <button
              onClick={() => navigateTo('home', 'dashboard-screenshot')}
              className="hover:text-emerald-400 transition-colors whitespace-nowrap"
            >
              Sidecar UI
            </button>
            <button
              onClick={() => navigateTo('home', 'mcp-tools')}
              className="hover:text-emerald-400 transition-colors whitespace-nowrap"
            >
              7 MCP Tools
            </button>
            <button
              onClick={() => navigateTo('changelog')}
              className={`flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                currentPage === 'changelog' ? 'text-emerald-400 font-bold' : 'hover:text-emerald-400'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
              <span>Changelog</span>
            </button>
          </nav>

          <div className="hidden sm:flex items-center gap-3">
            <a
              href="https://github.com/Domush/antigravity-plugin-context-mode"
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900/80 text-xs font-medium text-slate-200 hover:border-slate-600 transition-colors"
              title="GitHub Repository"
            >
              <Code2 className="w-3.5 h-3.5 text-slate-400" />
              GitHub
            </a>
          </div>

          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 text-slate-400 hover:text-white"
            aria-label="Toggle navigation"
          >
            <ChevronDown
              className={`w-5 h-5 transform transition-transform ${mobileMenuOpen ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-b border-slate-800 bg-slate-900 px-4 py-4 space-y-3">
            <button
              onClick={() => navigateTo('home', 'how-it-works')}
              className="block w-full text-left text-slate-300 hover:text-emerald-400"
            >
              How It Works
            </button>
            <button
              onClick={() => navigateTo('home', 'simulator')}
              className="block w-full text-left text-slate-300 hover:text-emerald-400"
            >
              Live Simulator & Scenarios
            </button>
            <button
              onClick={() => navigateTo('home', 'dashboard-screenshot')}
              className="block w-full text-left text-slate-300 hover:text-emerald-400"
            >
              Sidecar UI Preview
            </button>
            <button
              onClick={() => navigateTo('home', 'mcp-tools')}
              className="block w-full text-left text-slate-300 hover:text-emerald-400"
            >
              7 MCP Tools
            </button>
            <button
              onClick={() => navigateTo('changelog')}
              className="block w-full text-left text-emerald-400 font-semibold"
            >
              Changelog (v{latestVersion})
            </button>
            <button
              onClick={() => navigateTo('home', 'installation')}
              className="block w-full text-left text-slate-300 hover:text-emerald-400"
            >
              Installation
            </button>
            <div className="pt-2 border-t border-slate-800 flex gap-2">
              <a
                href="https://github.com/Domush/antigravity-plugin-context-mode"
                target="_blank"
                rel="noreferrer"
                className="w-1/2 py-2 text-center rounded bg-slate-800 text-xs text-white"
              >
                GitHub
              </a>
              <a
                href="https://www.npmjs.com/package/antigravity-plugin-context-mode"
                target="_blank"
                rel="noreferrer"
                className="w-1/2 py-2 text-center rounded bg-emerald-500 text-slate-950 font-semibold text-xs"
              >
                npm v{latestVersion}
              </a>
            </div>
          </div>
        )}
      </header>

      {/* ========================================================================= */}
      {/* CONDITIONAL VIEW: CHANGELOG PAGE                                         */}
      {/* ========================================================================= */}
      {currentPage === 'changelog' ? (
        <main className="py-12 sm:py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="mb-8 flex items-center justify-between">
              <button
                onClick={() => navigateTo('home')}
                className="inline-flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-emerald-400 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Main Page
              </button>

              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-slate-500">Live Sync:</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  GitHub main branch
                </span>
              </div>
            </div>

            <div className="text-center max-w-3xl mx-auto mb-12 space-y-4">
              <div className="inline-flex items-center gap-2 bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 px-3 py-1 rounded-full text-xs font-mono">
                <BookOpen className="w-3.5 h-3.5" />
                Release History & Updates
              </div>
              <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
                Changelog
              </h1>
              <p className="text-slate-300 text-sm sm:text-base">
                All notable releases, subagent enhancements, SQLite FTS5 optimizations, and bug fixes for{' '}
                <strong className="text-white">antigravity-plugin-context-mode</strong>.
              </p>
            </div>

            <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 sm:p-5 backdrop-blur-sm mb-10 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="relative w-full sm:w-96">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={changelogSearch}
                  onChange={(e) => setChangelogSearch(e.target.value)}
                  placeholder="Filter changes by keyword (e.g. subagent, cutoff, sqlite)..."
                  className="w-full bg-black/70 border border-slate-800 focus:border-emerald-500 focus:outline-none rounded-lg pl-10 pr-4 py-2 text-xs sm:text-sm text-white font-mono placeholder:text-slate-600 transition-colors"
                />
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
                <button
                  onClick={() => setChangelogFilterType('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition-colors ${
                    changelogFilterType === 'all'
                      ? 'bg-emerald-500 text-slate-950 font-bold'
                      : 'bg-black/40 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  All Types
                </button>
                <button
                  onClick={() => setChangelogFilterType('added')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition-colors ${
                    changelogFilterType === 'added'
                      ? 'bg-emerald-500 text-slate-950 font-bold'
                      : 'bg-black/40 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  Added Only
                </button>
                <button
                  onClick={() => setChangelogFilterType('fixed')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition-colors ${
                    changelogFilterType === 'fixed'
                      ? 'bg-emerald-500 text-slate-950 font-bold'
                      : 'bg-black/40 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  Fixed Only
                </button>
              </div>
            </div>

            <div className="space-y-8">
              {filteredChangelog.length === 0 ? (
                <div className="text-center py-16 bg-slate-900/40 border border-slate-800 rounded-xl font-mono text-xs text-slate-400">
                  No release entries match "{changelogSearch}". Try another search term.
                </div>
              ) : (
                filteredChangelog.map((rel) => (
                  <article
                    key={rel.version}
                    className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 sm:p-8 backdrop-blur-sm hover:border-emerald-500/50 transition-colors duration-200 relative"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4 mb-6">
                      <div className="flex items-center gap-3">
                        <span className="text-2xl font-extrabold text-white font-mono">
                          v{rel.version}
                        </span>
                        {rel.isLatest && (
                          <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold">
                            Latest Published
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-4 text-xs font-mono text-slate-400">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span>{rel.date}</span>
                        </div>
                        <a
                          href={`https://github.com/Domush/antigravity-plugin-context-mode/releases/tag/v${rel.version}`}
                          target="_blank"
                          rel="noreferrer"
                          className="hover:text-emerald-400 transition-colors flex items-center gap-1"
                        >
                          GitHub Tag <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>

                    {rel.added && rel.added.length > 0 && (
                      <div className="mb-6 space-y-3">
                        <div className="flex items-center gap-2">
                          <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded text-[11px] font-mono font-bold uppercase tracking-wider">
                            Added
                          </span>
                          <span className="text-xs text-slate-400 font-mono">
                            ({rel.added.length} new features)
                          </span>
                        </div>
                        <ul className="space-y-2.5">
                          {rel.added.map((item, idx) => (
                            <li
                              key={idx}
                              className="text-xs sm:text-sm text-slate-300 bg-black/40 border border-slate-800/80 rounded-lg p-3.5 leading-relaxed"
                            >
                              <strong className="text-emerald-300 font-semibold block mb-1">
                                {item.title}
                              </strong>
                              <span className="text-slate-400">{item.desc}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {rel.fixed && rel.fixed.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <span className="bg-amber-500/10 text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded text-[11px] font-mono font-bold uppercase tracking-wider">
                            Fixed & Optimized
                          </span>
                          <span className="text-xs text-slate-400 font-mono">
                            ({rel.fixed.length} improvements)
                          </span>
                        </div>
                        <ul className="space-y-2.5">
                          {rel.fixed.map((item, idx) => (
                            <li
                              key={idx}
                              className="text-xs sm:text-sm text-slate-300 bg-black/40 border border-slate-800/80 rounded-lg p-3.5 leading-relaxed"
                            >
                              <strong className="text-amber-300 font-semibold block mb-1">
                                {item.title}
                              </strong>
                              <span className="text-slate-400">{item.desc}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>

            <div className="text-center mt-12 pt-8 border-t border-slate-800 text-xs text-slate-400">
              <span>View the complete commit history on GitHub: </span>
              <a
                href="https://github.com/Domush/antigravity-plugin-context-mode/commits/main"
                target="_blank"
                rel="noreferrer"
                className="text-emerald-400 underline hover:text-emerald-300"
              >
                github.com/Domush/antigravity-plugin-context-mode/commits
              </a>
            </div>
          </div>
        </main>
      ) : (
        /* ========================================================================= */
        /* MAIN LANDING PAGE VIEW                                                   */
        /* ========================================================================= */
        <main>
          {/* Hero Section */}
          <section className="relative overflow-hidden pt-12 pb-20 sm:pt-20 sm:pb-28">
            <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[350px] bg-emerald-500/10 blur-[130px] rounded-full pointer-events-none -z-10" />
            <div className="absolute top-1/3 left-1/4 w-[350px] h-[250px] bg-cyan-500/10 blur-[110px] rounded-full pointer-events-none -z-10" />

            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center max-w-3xl mx-auto space-y-6">
                <div className="inline-flex items-center gap-2 bg-slate-900 border border-slate-800 px-3.5 py-1.5 rounded-full text-xs font-medium text-slate-300 shadow-sm">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span>Google Antigravity Agent Plugin</span>
                  <span className="text-slate-600">|</span>
                  <span className="text-emerald-400 font-mono">v{latestVersion} Published</span>
                </div>

                <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight text-white leading-tight">
                  Stop context bloat.{' '}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-teal-300 to-cyan-400">
                    Save 90%+
                  </span>{' '}
                  of prompt tokens.
                </h1>

                <p className="text-lg sm:text-xl text-slate-300 leading-relaxed font-normal">
                  Keep your AI coding agents blazing fast, laser-focused, and free from agent amnesia.
                  Intercepts runaway 100+ MB crash dumps, rotating cluster logs, and massive monorepo file reads before they wreck your conversation history.
                </p>

                <div className="flex flex-wrap items-center justify-center gap-4 pt-4">
                  <a
                    href="#simulator"
                    className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-6 py-3 rounded-xl flex items-center gap-2 shadow-lg hover:shadow-emerald-500/20 transition-all text-sm sm:text-base"
                  >
                    <Zap className="w-5 h-5 text-slate-950 fill-slate-950" />
                    Try Live Simulator
                  </a>

                  <button
                    onClick={() => navigateTo('changelog')}
                    className="bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold px-6 py-3 rounded-xl flex items-center gap-2 transition-all text-sm sm:text-base"
                  >
                    <BookOpen className="w-5 h-5 text-emerald-400" />
                    Changelog (v{latestVersion})
                  </button>

                  <a
                    href="https://github.com/Domush/antigravity-plugin-context-mode"
                    target="_blank"
                    rel="noreferrer"
                    className="bg-transparent hover:bg-slate-900/80 border border-slate-800 text-slate-400 hover:text-white px-5 py-3 rounded-xl flex items-center gap-2 transition-all text-sm"
                  >
                    <ExternalLink className="w-4 h-4" />
                    GitHub
                  </a>
                </div>

                <div className="pt-2 max-w-lg mx-auto">
                  <div
                    onClick={() => handleCopy('npx antigravity-plugin-context-mode install')}
                    className="cursor-pointer group bg-black/80 border border-slate-800 hover:border-emerald-500/50 rounded-lg p-2.5 px-4 font-mono text-xs sm:text-sm text-slate-300 flex items-center justify-between transition-colors shadow-inner"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className="text-emerald-500 font-bold">$</span>
                      <span className="text-slate-200">npx antigravity-plugin-context-mode install</span>
                    </div>
                    <span className="text-slate-500 group-hover:text-emerald-400 flex items-center gap-1 text-xs shrink-0">
                      {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedCmd ? 'Copied' : 'Copy'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1.5 font-mono text-center">
                    ⚡ 1-click global install into <code className="text-slate-400">~/.gemini/config/plugins/</code>
                  </p>
                </div>
              </div>

              {/* Key Metrics Strip - Genuine, Calibrated Figures */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-16 max-w-5xl mx-auto">
                <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm hover:border-emerald-500/50 transition-colors duration-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono text-slate-400 uppercase tracking-wider">Token Reduction</span>
                    <Sparkles className="w-4 h-4 text-emerald-400" />
                  </div>
                  <div className="text-3xl font-extrabold text-white">90% – 99%+</div>
                  <p className="text-xs text-slate-400 mt-1">Blocks runaway dumps up to 100+ MB per call</p>
                </div>

                <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm hover:border-emerald-500/50 transition-colors duration-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono text-slate-400 uppercase tracking-wider">Privacy & Network</span>
                    <Lock className="w-4 h-4 text-cyan-400" />
                  </div>
                  <div className="text-3xl font-extrabold text-white">0 Calls</div>
                  <p className="text-xs text-slate-400 mt-1">100% Local SQLite. Zero network telemetry</p>
                </div>

                <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm hover:border-emerald-500/50 transition-colors duration-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono text-slate-400 uppercase tracking-wider">Search Latency</span>
                    <Zap className="w-4 h-4 text-emerald-400" />
                  </div>
                  <div className="text-3xl font-extrabold text-white">&lt; 5 ms</div>
                  <p className="text-xs text-slate-400 mt-1">FTS5 BM25 + Trigram RRF ranking</p>
                </div>

                <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm hover:border-emerald-500/50 transition-colors duration-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono text-slate-400 uppercase tracking-wider">MCP Protocol</span>
                    <Server className="w-4 h-4 text-cyan-400" />
                  </div>
                  <div className="text-3xl font-extrabold text-white">7 Tools</div>
                  <p className="text-xs text-slate-400 mt-1">Native JSON-RPC tool integrations</p>
                </div>
              </div>
            </div>
          </section>

          {/* OFFICIAL README SCREENSHOT & SIDECAR UI SECTION */}
          <section id="dashboard-screenshot" className="py-16 border-t border-slate-900 bg-slate-950/70">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center max-w-3xl mx-auto mb-10">
                <div className="inline-flex items-center gap-2 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-3 py-1 rounded-full text-xs font-mono mb-2">
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  Native Antigravity Sidecar UI
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Live Auxiliary Sidecar Dashboard
                </h2>
                <p className="text-sm text-slate-400 mt-2">
                  Context Mode includes a native web dashboard that opens directly in Antigravity's Auxiliary (Side) Pane, displaying real-time telemetry across primary agents and subagents.
                </p>
              </div>

              <div className="relative rounded-2xl border border-slate-800 bg-slate-900/70 p-3 sm:p-5 backdrop-blur-sm shadow-2xl overflow-hidden max-w-4xl mx-auto group">
                <div className="flex items-center justify-between pb-3 px-2 border-b border-slate-800/80 mb-4 text-xs font-mono text-slate-400">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-red-500/60 inline-block"></span>
                    <span className="w-3 h-3 rounded-full bg-amber-500/60 inline-block"></span>
                    <span className="w-3 h-3 rounded-full bg-emerald-500/60 inline-block"></span>
                    <span className="ml-2 text-slate-300">Antigravity Sidecar Dashboard (Live Screenshot)</span>
                  </div>
                  <span className="text-emerald-400 text-[11px]">Synced from Plugin Repo</span>
                </div>

                <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-black">
                  <img
                    src="https://github.com/user-attachments/assets/2b89e947-4b53-42a6-a0ad-ea744de96c41"
                    alt="Antigravity Context Mode Dashboard"
                    className="w-full h-auto object-contain mx-auto rounded-lg shadow-lg"
                    loading="lazy"
                  />
                </div>

                <div className="mt-4 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between text-xs text-slate-400 gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Compact Saved Tokens summary, DB Size health, live search inspector, and collapsible Advanced panel.</span>
                  </div>
                  <a
                    href="https://github.com/Domush/antigravity-plugin-context-mode"
                    target="_blank"
                    rel="noreferrer"
                    className="text-emerald-400 hover:underline flex items-center gap-1 font-mono text-[11px]"
                  >
                    View in GitHub README →
                  </a>
                </div>
              </div>
            </div>
          </section>

          {/* The Problem vs Solution Comparison Card */}
          <section className="py-12 border-t border-slate-900 bg-slate-950/60">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center max-w-2xl mx-auto mb-10">
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Why Unbounded Context Destroys Agents
                </h2>
                <p className="text-sm text-slate-400 mt-2">
                  Whether reading a 100 MB crash dump or searching across 350 log files, unbounded commands exhaust context limits and cause agent amnesia.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
                {/* Without Context Mode */}
                <div className="bg-slate-900/70 border border-red-900/40 rounded-xl p-6 backdrop-blur-sm relative flex flex-col justify-between">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full bg-red-500"></span>
                        <h3 className="text-lg font-semibold text-white">Without Context Mode</h3>
                      </div>
                      <span className="bg-red-500/10 text-red-400 border border-red-500/20 px-2.5 py-0.5 rounded text-xs font-mono">
                        Up to 25M+ Tokens Dumped
                      </span>
                    </div>

                    <p className="text-xs text-slate-400">
                      Standard tool runs dump massive crash dumps or 350+ log files directly into conversation memory:
                    </p>

                    <div className="bg-black/80 border border-slate-800 rounded-lg font-mono text-xs text-slate-300 p-4 space-y-1.5 overflow-hidden max-h-56">
                      <div className="text-red-400">$ read_file("crash_dump.dmp") # 100 MB</div>
                      <div className="text-slate-500">[0.001s] [HEADER] SIGSEGV at 0x00007fff8921a412</div>
                      <div className="text-slate-500">[0.012s] Dumping thread registers: RAX, RBX, RCX...</div>
                      <div className="text-slate-600 italic">... [1,850,000 lines of memory dumps & hex dumps] ...</div>
                      <div className="text-slate-500">[12.14s] Dumping heap address space: 0x100000 to 0x7ffffff</div>
                      <div className="text-red-300 font-bold bg-red-950/40 p-1 rounded">
                        [CRASH] Context window flooded! Model context ceiling exceeded (Rate limit / OOM).
                      </div>
                    </div>

                    <div className="space-y-2 text-xs text-slate-300">
                      <div className="flex items-center gap-2 text-red-400">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span><strong>Catastrophic Flooding:</strong> 100+ MB dumps blow past context ceilings instantly.</span>
                      </div>
                      <div className="flex items-center gap-2 text-red-400">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span><strong>Agent Amnesia:</strong> Earlier user rules & instructions drown in millions of tokens.</span>
                      </div>
                      <div className="flex items-center gap-2 text-red-400">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span><strong>Massive Cost:</strong> Single unbounded reads burn $50.00+ on commercial API tokens.</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs font-mono text-red-400">
                    <span>Prompt Cost: ~$50+ / call</span>
                    <span>Context Health: Blown / Context Ceiling Exceeded</span>
                  </div>
                </div>

                {/* With Context Mode */}
                <div className="bg-slate-900/70 border border-emerald-500/40 rounded-xl p-6 backdrop-blur-sm relative flex flex-col justify-between shadow-lg shadow-emerald-950/20">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full bg-emerald-400 animate-pulse"></span>
                        <h3 className="text-lg font-semibold text-white">With Antigravity Context Mode</h3>
                      </div>
                      <span className="bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 px-3 py-1 rounded-full text-xs font-mono">
                        Only 88 Tokens (99.999% Saved)
                      </span>
                    </div>

                    <p className="text-xs text-slate-400">
                      Lifecycle hook intercepts the 100 MB dump and returns only the relevant diagnostic:
                    </p>

                    <div className="bg-black/80 border border-slate-800 rounded-lg font-mono text-xs text-slate-300 p-4 space-y-2 overflow-hidden max-h-56">
                      <div className="text-emerald-400 flex items-center gap-2">
                        <Shield className="w-3.5 h-3.5" />
                        <span>Hook Gate: Blocked 100 MB dump (exceeds 8 KB limit)</span>
                      </div>
                      <div className="text-cyan-400">$ ctx_search(query="SIGSEGV Faulting Instruction", limit=1)</div>
                      <div className="bg-emerald-950/30 border border-emerald-500/30 p-2.5 rounded text-emerald-200">
                        <div className="text-slate-400 font-semibold mb-1">Rank 1 (BM25: 26.4) - Line 1,842,010:</div>
                        <div>[FAULTING INSTRUCTION] mov rax, [rbx + 0x18] (NullPointer dereference)</div>
                        <div className="text-slate-400 text-[11px] mt-1">Faulting Address: 0x00007fff8921a412 | Thread 0x7fa2</div>
                      </div>
                    </div>

                    <div className="space-y-2 text-xs text-slate-300">
                      <div className="flex items-center gap-2 text-emerald-400">
                        <CheckCircle className="w-4 h-4 shrink-0" />
                        <span><strong>100% Intact Memory:</strong> Agent preserves all initial prompts, rules, and conversation context.</span>
                      </div>
                      <div className="flex items-center gap-2 text-emerald-400">
                        <CheckCircle className="w-4 h-4 shrink-0" />
                        <span><strong>Instant Responses:</strong> Slices 100 MB down to under 5ms SQLite retrieval.</span>
                      </div>
                      <div className="flex items-center gap-2 text-emerald-400">
                        <CheckCircle className="w-4 h-4 shrink-0" />
                        <span><strong>Micro-Cents Cost:</strong> Spares millions of tokens and dozens of dollars in one tool call.</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs font-mono text-emerald-400">
                    <span>Prompt Cost: ~$0.0002 / turn</span>
                    <span>Context Health: Optimal (&lt; 2% Full)</span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Interactive Live Simulator & Scenarios Playground */}
          <section id="simulator" className="py-16 sm:py-24 border-t border-slate-900 bg-slate-950">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="flex flex-col md:flex-row md:items-end justify-between mb-8 gap-4">
                <div>
                  <div className="inline-flex items-center gap-2 bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 px-3 py-1 rounded-full text-xs font-mono mb-2">
                    <Activity className="w-3.5 h-3.5" />
                    Interactive Live Playground
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                    Context Savings Simulator & Scenarios
                  </h2>
                  <p className="text-sm text-slate-400 mt-1">
                    Select a real-world enterprise scenario to see how Context Mode intercepts and compresses prompt loads.
                  </p>
                </div>

                <div className="flex items-center gap-3 bg-slate-900 border border-slate-800 px-4 py-2 rounded-xl text-xs font-mono">
                  <span className="text-slate-400">Engine State:</span>
                  <button
                    onClick={() => setIsProtected(!isProtected)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold transition-colors ${
                      isProtected
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                        : 'bg-red-500/20 text-red-400 border border-red-500/40'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${isProtected ? 'bg-emerald-400 animate-pulse' : 'bg-red-400'}`}></span>
                    {isProtected ? 'ACTIVE (Protected)' : 'BYPASS (Unprotected)'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Controls Column (5 cols) */}
                <div className="lg:col-span-5 space-y-4">
                  {/* Workload Picker */}
                  <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 backdrop-blur-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-mono text-slate-400 uppercase tracking-wider block">
                        1. Select Workload Scenario
                      </label>
                      <div className="flex bg-black/50 p-0.5 rounded border border-slate-800 text-[10px] font-mono">
                        <button
                          onClick={() => setWorkloadCategory('all')}
                          className={`px-2 py-0.5 rounded transition-colors ${
                            workloadCategory === 'all' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400'
                          }`}
                        >
                          All
                        </button>
                        <button
                          onClick={() => setWorkloadCategory('enterprise')}
                          className={`px-2 py-0.5 rounded transition-colors ${
                            workloadCategory === 'enterprise' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400'
                          }`}
                        >
                          Big Data (100MB+)
                        </button>
                        <button
                          onClick={() => setWorkloadCategory('dev')}
                          className={`px-2 py-0.5 rounded transition-colors ${
                            workloadCategory === 'dev' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400'
                          }`}
                        >
                          Dev
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {Object.entries(workloads)
                        .filter(([_, item]) => workloadCategory === 'all' || item.category === workloadCategory)
                        .map(([key, item]) => (
                          <button
                            key={key}
                            onClick={() => {
                              setSelectedWorkload(key);
                              if (key === 'crash_dump') setSearchTerm('SIGSEGV');
                              else if (key === 'logs_cluster') setSearchTerm('502 Bad Gateway');
                              else if (key === 'monorepo_search') setSearchTerm('deprecatedVerifyToken');
                              else if (key === 'editor_log') setSearchTerm('NullPointerException');
                              else if (key === 'vitest_output') setSearchTerm('AssertionError');
                              else if (key === 'git_diff') setSearchTerm('verifySessionToken');
                            }}
                            className={`w-full text-left p-3 rounded-lg border text-xs transition-all flex items-center justify-between ${
                              selectedWorkload === key
                                ? 'bg-emerald-500/10 border-emerald-500 text-white shadow-sm'
                                : 'bg-black/40 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                            }`}
                          >
                            <div className="truncate pr-2">
                              <div className="font-mono font-medium text-slate-200 truncate">{item.name}</div>
                              <div className="text-[11px] text-slate-500">{item.type} • {item.lines.toLocaleString()} lines</div>
                            </div>
                            <span className="shrink-0 font-mono text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                              {formatSize(item.rawKb)}
                            </span>
                          </button>
                        ))}
                    </div>
                  </div>

                  {/* Cutoff Threshold Dropdown */}
                  <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 backdrop-blur-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-mono text-slate-400 uppercase tracking-wider block">
                        2. Cutoff Threshold
                      </label>
                      <span className="text-xs font-mono text-cyan-400">
                        {cutoffKb === 0 ? 'Disabled' : `${cutoffKb} KB (≤ ${cutoffKb * 25} lines)`}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {[2, 4, 8, 16, 32, 64].map((kb) => (
                        <button
                          key={kb}
                          onClick={() => setCutoffKb(kb)}
                          className={`py-2 px-3 rounded-lg text-xs font-mono text-center border transition-all ${
                            cutoffKb === kb
                              ? 'bg-emerald-500 text-slate-950 font-bold border-emerald-400'
                              : 'bg-black/50 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-white'
                          }`}
                        >
                          {kb} KB
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() => setCutoffKb(0)}
                      className={`w-full py-1.5 rounded-lg text-xs font-mono text-center border transition-all ${
                        cutoffKb === 0
                          ? 'bg-red-500/20 text-red-300 border-red-500/40'
                          : 'bg-black/30 border-slate-800/80 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      None (Bypass Cutoff)
                    </button>
                  </div>

                  {/* Realtime Economics Card */}
                  <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 backdrop-blur-sm space-y-3">
                    <div className="text-xs font-mono text-slate-400 uppercase tracking-wider">
                      3. Turn Economics
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-center">
                      <div className="bg-black/50 border border-slate-800 p-2.5 rounded-lg">
                        <div className="text-[11px] text-slate-500">Tokens Delivered</div>
                        <div className="text-lg font-bold text-white font-mono mt-0.5 truncate">
                          {effectiveTokens.toLocaleString()}
                        </div>
                      </div>
                      <div className="bg-black/50 border border-slate-800 p-2.5 rounded-lg">
                        <div className="text-[11px] text-slate-500">Savings Ratio</div>
                        <div className="text-lg font-bold text-emerald-400 font-mono mt-0.5">
                          {isBlocked ? `${percentSaved}%` : '0%'}
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-400 pt-1 flex items-center justify-between">
                      <span>Tokens spared this turn:</span>
                      <span className="font-mono text-emerald-400 font-semibold truncate max-w-[150px]">
                        +{tokensSaved.toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 flex items-center justify-between">
                      <span>Approx API cost spared:</span>
                      <span className="font-mono text-emerald-400 font-semibold">
                        +{savedCost}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right Simulation Execution Console (7 cols) */}
                <div className="lg:col-span-7 flex flex-col justify-between bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm">
                  <div className="space-y-4">
                    {/* Simulated Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                      <div className="flex items-center gap-2 font-mono text-xs text-slate-300 truncate">
                        <Terminal className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Command:</span>
                        <span className="text-white font-bold bg-slate-800 px-2 py-0.5 rounded truncate max-w-[280px]">
                          {currentWorkload.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-mono text-slate-400">
                          Volume: {formatSize(currentWorkload.rawKb)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-mono font-medium ${
                            isBlocked
                              ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {isBlocked ? 'INTERCEPTED' : 'PASSED DIRECTLY'}
                        </span>
                      </div>
                    </div>

                    {/* Hook Interception Flow Banner */}
                    {isBlocked ? (
                      <div className="bg-amber-950/20 border border-amber-500/30 rounded-lg p-3 text-xs space-y-1">
                        <div className="flex items-center gap-2 text-amber-300 font-semibold">
                          <Shield className="w-4 h-4 text-amber-400" />
                          <span>Lifecycle Hook Gate: PreToolUse intercept triggered</span>
                        </div>
                        <p className="text-slate-400 text-[11px]">
                          Volume ({formatSize(currentWorkload.rawKb)}) exceeds the configured cutoff of {cutoffKb} KB. Raw dump prevented.
                          Antigravity redirected the query to the local SQLite FTS5 engine.
                        </p>
                      </div>
                    ) : (
                      <div className="bg-red-950/20 border border-red-500/30 rounded-lg p-3 text-xs space-y-1">
                        <div className="flex items-center gap-2 text-red-300 font-semibold">
                          <AlertTriangle className="w-4 h-4 text-red-400" />
                          <span>Warning: Protection inactive or below cutoff</span>
                        </div>
                        <p className="text-slate-400 text-[11px]">
                          The full {formatSize(currentWorkload.rawKb)} ({currentWorkload.rawTokens.toLocaleString()} tokens) is injected directly into agent context.
                        </p>
                      </div>
                    )}

                    {/* Terminal Payload Viewer */}
                    <div>
                      <div className="flex items-center justify-between text-xs font-mono text-slate-400 mb-1.5">
                        <span>Resulting Output Injected into Agent Context:</span>
                        <span className="text-emerald-400">
                          {isBlocked ? 'Filtered via SQLite BM25/Trigram' : 'Raw Un-paged Content'}
                        </span>
                      </div>

                      <div className="bg-black/90 border border-slate-800 rounded-lg font-mono text-xs p-4 text-slate-300 overflow-x-auto min-h-[220px] max-h-[320px]">
                        {isBlocked ? (
                          <div className="space-y-3">
                            <div className="text-cyan-400">
                              // Query executed: ctx_search(query="{searchTerm}", limit=1)
                            </div>
                            <div className="text-emerald-300 font-mono whitespace-pre-wrap leading-relaxed">
                              {currentWorkload.filteredSnippet}
                            </div>
                            <div className="pt-2 text-slate-500 text-[11px] border-t border-slate-800">
                              -- End of filtered context mode slice ({currentWorkload.filteredTokens} tokens delivered out of {currentWorkload.rawTokens.toLocaleString()}) --
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2 text-slate-400">
                            <div className="text-red-400">// Warning: Millions of raw tokens loaded into prompt!</div>
                            <div className="whitespace-pre-wrap leading-relaxed text-slate-500">
                              {currentWorkload.rawSample}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bottom Simulator Stats Footnote */}
                  <div className="mt-6 pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between text-xs text-slate-400 gap-2">
                    <div className="flex items-center gap-2">
                      <Database className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Local SQLite Index: <code className="text-slate-300">~/.context-mode/context.db</code></span>
                    </div>
                    <div className="text-emerald-400 font-mono">
                      {isBlocked ? `✓ Saved ${percentSaved}% of prompt bandwidth` : '⚠ Context Bloat in progress'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* How It Works & Architecture Section */}
          <section id="how-it-works" className="py-16 sm:py-24 border-t border-slate-900 bg-slate-950/80">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center max-w-3xl mx-auto mb-16">
                <div className="inline-flex items-center gap-2 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-3 py-1 rounded-full text-xs font-mono mb-3">
                  <Layers className="w-3.5 h-3.5" />
                  Engine Pipeline Architecture
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  How Antigravity Context Mode Intercepts & Filters
                </h2>
                <p className="text-slate-400 text-sm sm:text-base mt-2">
                  A high-performance local pipeline built on native Node.js lifecycle hooks, sandboxing, and SQLite FTS5.
                </p>
              </div>

              {/* 4 Step Pipeline Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
                <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm hover:border-emerald-500/50 transition-colors duration-200 relative group">
                  <div className="w-10 h-10 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 font-mono font-bold mb-4">
                    01
                  </div>
                  <h3 className="text-lg font-semibold text-white mb-2">Pre-Tool Hook &amp; JIT Auto-Indexing</h3>
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    Intercepts unbounded reads (&gt;8 KB) and unpaged shell commands before prompt bloat. Files auto-index up to 5× the cutoff (250 KB–2 MB) with .gitignore and scan-size guards.
                  </p>
                  <div className="mt-4 pt-4 border-t border-slate-800 text-xs font-mono text-slate-500">
                    Hook Gate: Enforces cutoff & auto-indexes JIT.
                  </div>
                </div>

                <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm hover:border-cyan-500/50 transition-colors duration-200 relative group">
                  <div className="w-10 h-10 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 font-mono font-bold mb-4">
                    02
                  </div>
                  <h3 className="text-lg font-semibold text-white mb-2">Multi-Language Semantic Chunking</h3>
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    v2.0 engine parses 15+ languages, Markdown, JSON, YAML, TOML, and logs. Keeps entire methods, classes, and stack traces intact without arbitrary byte cuts.
                  </p>
                  <div className="mt-4 pt-4 border-t border-slate-800 text-xs font-mono text-slate-500">
                    Chunker: Syntax- & scope-aware boundary splits.
                  </div>
                </div>

                <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm hover:border-emerald-500/50 transition-colors duration-200 relative group">
                  <div className="w-10 h-10 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 font-mono font-bold mb-4">
                    03
                  </div>
                  <h3 className="text-lg font-semibold text-white mb-2">SQLite FTS5 Schema v5 (BM25 + Trigram)</h3>
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    Project-isolated dual FTS5 tables with Porter BM25 stemming, trigram matching, TTL retention, and incremental auto-vacuum under a 500 MB ceiling.
                  </p>
                  <div className="mt-4 pt-4 border-t border-slate-800 text-xs font-mono text-slate-500">
                    Engine: Native Node.js DatabaseSync (Schema v5).
                  </div>
                </div>

                <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm hover:border-cyan-500/50 transition-colors duration-200 relative group">
                  <div className="w-10 h-10 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 font-mono font-bold mb-4">
                    04
                  </div>
                  <h3 className="text-lg font-semibold text-white mb-2">Context-Rich Snippet Delivery</h3>
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    Search results return complete methods, markdown sections, or log blocks (up to 2 KB) with line numbers (Lines X–Y) and enclosing scope context.
                  </p>
                  <div className="mt-4 pt-4 border-t border-slate-800 text-xs font-mono text-slate-500">
                    Output: Intact source snippets with line ranges.
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Interactive FTS5 Search & Query Inspector */}
          <section id="search-inspector" className="py-16 sm:py-24 border-t border-slate-900 bg-slate-950">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="flex flex-col md:flex-row md:items-end justify-between mb-8 gap-4">
                <div>
                  <div className="inline-flex items-center gap-2 bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 px-3 py-1 rounded-full text-xs font-mono mb-2">
                    <Search className="w-3.5 h-3.5" />
                    Live Index Explorer
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                    Interactive SQLite FTS5 Inspector
                  </h2>
                  <p className="text-sm text-slate-400 mt-1">
                    Test how the Porter BM25 + Trigram RRF engine scores and retrieves exact matches across 350+ rotating logs or monorepo files.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-400 mr-1">Try queries:</span>
                  {['502 Bad Gateway', 'deprecatedVerifyToken', 'SIGSEGV', 'NullPointerException'].map((term) => (
                    <button
                      key={term}
                      onClick={() => setSearchTerm(term)}
                      className="text-xs font-mono px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 transition-colors"
                    >
                      {term}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm space-y-6">
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Enter keywords, symbols, or error traces..."
                      className="w-full bg-black/70 border border-slate-800 focus:border-emerald-500 focus:outline-none rounded-lg pl-10 pr-4 py-2.5 text-sm text-white font-mono placeholder:text-slate-600 transition-colors"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 self-center sm:self-auto overflow-x-auto pb-1 sm:pb-0">
                    {[
                      { id: 'all', label: 'All Sources' },
                      { id: 'logs', label: 'Cluster Logs' },
                      { id: 'code', label: 'Monorepo Code' }
                    ].map((cat) => (
                      <button
                        key={cat.id}
                        onClick={() => setSearchActiveCategory(cat.id)}
                        className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                          searchActiveCategory === cat.id
                            ? 'bg-emerald-500 text-slate-950 font-bold'
                            : 'bg-black/50 text-slate-400 hover:text-slate-200 border border-slate-800'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-mono text-slate-400 px-1">
                    <span>Ranked Reciprocal Rank Fusion Matches ({searchResults.length})</span>
                    <span>SQLite Table: <code className="text-slate-300">fts_sources_idx</code></span>
                  </div>

                  {searchResults.length === 0 ? (
                    <div className="p-8 text-center text-slate-500 bg-black/40 rounded-lg border border-slate-800 font-mono text-xs">
                      No matches found for "{searchTerm}". Try another keyword like "502 Bad Gateway" or "deprecatedVerifyToken".
                    </div>
                  ) : (
                    searchResults.map((item, idx) => (
                      <div
                        key={item.id}
                        className="bg-black/80 border border-slate-800 hover:border-emerald-500/50 rounded-lg p-4 transition-colors font-mono space-y-2 group"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 truncate">
                            <span className="w-5 h-5 rounded bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-[11px]">
                              #{idx + 1}
                            </span>
                            <span className="text-white font-semibold truncate">{item.source}</span>
                            <span className="text-slate-500">
                              {item.startLine && item.endLine
                                ? `Lines ${item.startLine.toLocaleString()}–${item.endLine.toLocaleString()}`
                                : `Line ${item.line.toLocaleString()}`}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 px-2 py-0.5 rounded text-[11px]">
                              {item.matchType}
                            </span>
                            <span className="text-slate-400 text-xs">
                              Score: <strong className="text-emerald-400">{item.score}</strong>
                            </span>
                          </div>
                        </div>

                        <div className="p-2.5 rounded bg-slate-950/80 border border-slate-800/80 text-emerald-300 text-xs break-all group-hover:border-slate-700 transition-colors">
                          {item.content}
                        </div>

                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                          <Info className="w-3.5 h-3.5 text-slate-400" />
                          <span>Context: {item.context}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* The 7 Available MCP Tools Explorer */}
          <section id="mcp-tools" className="py-16 sm:py-24 border-t border-slate-900 bg-slate-950/90">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center max-w-3xl mx-auto mb-16">
                <div className="inline-flex items-center gap-2 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-3 py-1 rounded-full text-xs font-mono mb-3">
                  <Cpu className="w-3.5 h-3.5" />
                  Native Agent Protocol
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  The 7 Dedicated MCP Tools
                </h2>
                <p className="text-slate-400 text-sm sm:text-base mt-2">
                  Context Mode registers 7 lazy-loaded Model Context Protocol tools for search, sandboxing, session recovery, and stats.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-4 space-y-2">
                  {mcpTools.map((tool, idx) => (
                    <button
                      key={tool.id}
                      onClick={() => setSelectedToolIndex(idx)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-center justify-between ${
                        selectedToolIndex === idx
                          ? 'bg-slate-900 border-emerald-500 text-white shadow-md'
                          : 'bg-slate-900/40 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold text-sm text-emerald-400">{tool.name}</span>
                      </div>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {tool.tag}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="lg:col-span-8 bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-4">
                    <div>
                      <div className="flex items-center gap-3">
                        <h3 className="text-2xl font-bold font-mono text-white">
                          {mcpTools[selectedToolIndex].name}
                        </h3>
                        <span className="bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 px-3 py-0.5 rounded-full text-xs font-mono">
                          {mcpTools[selectedToolIndex].tag}
                        </span>
                      </div>
                      <p className="text-sm text-slate-300 mt-2">
                        {mcpTools[selectedToolIndex].summary}
                      </p>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                      When the Agent Uses This:
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-300 bg-slate-950/60 p-3 rounded-lg border border-slate-800">
                      {mcpTools[selectedToolIndex].whenToUse}
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs font-mono text-slate-400 mb-2">
                      <span>Example Agent Invocation</span>
                      <button
                        onClick={() =>
                          handleCopy(mcpTools[selectedToolIndex].exampleSnippet, mcpTools[selectedToolIndex].id)
                        }
                        className="flex items-center gap-1 hover:text-white transition-colors"
                      >
                        {copiedToolCode === mcpTools[selectedToolIndex].id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Code</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="bg-black/90 border border-slate-800 rounded-lg p-4 font-mono text-xs text-slate-300 overflow-x-auto">
                      <pre className="text-emerald-300/90 whitespace-pre">
                        {mcpTools[selectedToolIndex].exampleSnippet}
                      </pre>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Installation & Configuration Guide */}
          <section id="installation" className="py-16 sm:py-24 border-t border-slate-900 bg-slate-950/90">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center max-w-3xl mx-auto mb-12">
                <div className="inline-flex items-center gap-2 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-3 py-1 rounded-full text-xs font-mono mb-3">
                  <Terminal className="w-3.5 h-3.5" />
                  Quickstart in 60 Seconds
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Installation & Setup
                </h2>
                <p className="text-slate-400 text-sm sm:text-base mt-2">
                  Choose the 1-click automatic CLI installer or clone directly into Antigravity via Git for easy updates.
                </p>

                {/* Method Switcher Tabs */}
                <div className="inline-flex bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs font-mono mt-6">
                  <button
                    onClick={() => setInstallTab('npx')}
                    className={`px-4 py-2 rounded-lg font-semibold transition-all flex items-center gap-2 ${
                      installTab === 'npx'
                        ? 'bg-emerald-500 text-slate-950 shadow-md'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    1-Click npx Installer (Fastest)
                  </button>
                  <button
                    onClick={() => setInstallTab('git')}
                    className={`px-4 py-2 rounded-lg font-semibold transition-all flex items-center gap-2 ${
                      installTab === 'git'
                        ? 'bg-emerald-500 text-slate-950 shadow-md'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <FolderGit2 className="w-3.5 h-3.5" />
                    Git Clone (Easy git pull Updates)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                {/* Left Column: Install Steps */}
                <div className="lg:col-span-6 space-y-6">
                  {installTab === 'npx' ? (
                    <>
                      {/* NPX Option: Global */}
                      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 font-mono text-sm text-white font-bold">
                            <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-xs">
                              1
                            </span>
                            Global User Install (Recommended)
                          </div>
                          <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30">
                            All Workspaces
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">
                          Automatically detects your OS, unpacks into <code className="text-slate-300">~/.gemini/config/plugins/</code>, and configures lifecycle hooks:
                        </p>
                        <div
                          onClick={() => handleCopy('npx antigravity-plugin-context-mode install')}
                          className="cursor-pointer group bg-black/90 border border-slate-800 hover:border-emerald-500/50 rounded-lg p-3.5 font-mono text-xs text-slate-300 flex items-center justify-between shadow-inner"
                        >
                          <div className="flex items-center gap-2 truncate">
                            <span className="text-emerald-500 font-bold">$</span>
                            <code className="text-slate-200">npx antigravity-plugin-context-mode install</code>
                          </div>
                          <span className="text-slate-500 group-hover:text-emerald-400 flex items-center gap-1 text-xs shrink-0">
                            {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedCmd ? 'Copied' : 'Copy'}
                          </span>
                        </div>
                      </div>

                      {/* NPX Option: Workspace only */}
                      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 font-mono text-sm text-white font-bold">
                            <span className="w-6 h-6 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center text-xs">
                              2
                            </span>
                            Workspace-Only Install (Optional)
                          </div>
                          <span className="text-xs font-mono text-slate-400 bg-slate-800 px-2 py-0.5 rounded">
                            Local Project
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">
                          To install strictly into the current project's <code className="text-slate-300">.gemini/plugins/</code>:
                        </p>
                        <div
                          onClick={() => handleCopy('npx antigravity-plugin-context-mode install --workspace')}
                          className="cursor-pointer group bg-black/90 border border-slate-800 hover:border-emerald-500/50 rounded-lg p-3.5 font-mono text-xs text-slate-300 flex items-center justify-between shadow-inner"
                        >
                          <div className="flex items-center gap-2 truncate">
                            <span className="text-emerald-500 font-bold">$</span>
                            <code className="text-slate-200">npx antigravity-plugin-context-mode install --workspace</code>
                          </div>
                          <span className="text-slate-500 group-hover:text-emerald-400 flex items-center gap-1 text-xs shrink-0">
                            {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedCmd ? 'Copied' : 'Copy'}
                          </span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Git Clone Option */}
                      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 font-mono text-sm text-white font-bold">
                            <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-xs">
                              1
                            </span>
                            Clone into Plugins Directory
                          </div>

                          {/* OS Switcher for Git Clone */}
                          <div className="flex bg-black/60 p-1 rounded-lg border border-slate-800 text-[11px] font-mono">
                            <button
                              onClick={() => setGitOsTab('windows')}
                              className={`px-2.5 py-0.5 rounded transition-colors ${
                                gitOsTab === 'windows' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              PowerShell
                            </button>
                            <button
                              onClick={() => setGitOsTab('unix')}
                              className={`px-2.5 py-0.5 rounded transition-colors ${
                                gitOsTab === 'unix' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              macOS / Linux
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-slate-400">
                          Clone directly into the Antigravity user plugins discovery folder:
                        </p>

                        <div
                          onClick={() =>
                            handleCopy(
                              gitOsTab === 'windows'
                                ? 'git clone https://github.com/Domush/antigravity-plugin-context-mode.git "$env:USERPROFILE\\.gemini\\config\\plugins\\antigravity-plugin-context-mode"'
                                : 'git clone https://github.com/Domush/antigravity-plugin-context-mode.git ~/.gemini/config/plugins/antigravity-plugin-context-mode'
                            )
                          }
                          className="cursor-pointer group bg-black/90 border border-slate-800 hover:border-emerald-500/50 rounded-lg p-3.5 font-mono text-xs text-slate-300 flex items-center justify-between shadow-inner"
                        >
                          <div className="truncate pr-2">
                            {gitOsTab === 'windows' ? (
                              <code>git clone https://github.com/Domush/antigravity-plugin-context-mode.git "$env:USERPROFILE\.gemini\config\plugins\antigravity-plugin-context-mode"</code>
                            ) : (
                              <code>git clone https://github.com/Domush/antigravity-plugin-context-mode.git ~/.gemini/config/plugins/antigravity-plugin-context-mode</code>
                            )}
                          </div>
                          <span className="text-slate-500 group-hover:text-emerald-400 flex items-center gap-1 text-xs shrink-0">
                            {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedCmd ? 'Copied' : 'Copy'}
                          </span>
                        </div>
                      </div>

                      {/* Git Pull Updates */}
                      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm space-y-4">
                        <div className="flex items-center gap-2 font-mono text-sm text-white font-bold">
                          <span className="w-6 h-6 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center text-xs">
                            2
                          </span>
                          Updating Later with Git
                        </div>
                        <p className="text-xs text-slate-400">
                          Whenever a new update drops, pull down the latest commits in one command:
                        </p>
                        <div
                          onClick={() => handleCopy('cd ~/.gemini/config/plugins/antigravity-plugin-context-mode && git pull')}
                          className="cursor-pointer group bg-black/90 border border-slate-800 hover:border-emerald-500/50 rounded-lg p-3.5 font-mono text-xs text-slate-300 flex items-center justify-between shadow-inner"
                        >
                          <code>cd ~/.gemini/config/plugins/antigravity-plugin-context-mode && git pull</code>
                          <span className="text-slate-500 group-hover:text-emerald-400 flex items-center gap-1 text-xs shrink-0">
                            {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedCmd ? 'Copied' : 'Copy'}
                          </span>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div className="lg:col-span-6 bg-slate-900/70 border border-slate-800 rounded-xl p-6 backdrop-blur-sm flex flex-col justify-between">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 font-mono text-sm text-white font-bold">
                        <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-xs">
                          3
                        </span>
                        Environment Customization
                      </div>

                      <div className="flex bg-black/60 p-1 rounded-lg border border-slate-800 text-[11px] font-mono">
                        <button
                          onClick={() => setOsTab('windows')}
                          className={`px-2.5 py-1 rounded transition-colors ${
                            osTab === 'windows' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          PowerShell
                        </button>
                        <button
                          onClick={() => setOsTab('bash')}
                          className={`px-2.5 py-1 rounded transition-colors ${
                            osTab === 'bash' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          macOS / Linux
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-slate-400">
                      Configure cutoff thresholds or script execution timeouts via standard environment variables:
                    </p>

                    <div className="bg-black/90 border border-slate-800 rounded-lg p-3.5 font-mono text-xs text-slate-300">
                      {osTab === 'windows' ? (
                        <div className="space-y-1">
                          <div className="text-slate-500"># Windows 11 PowerShell:</div>
                          <div>$env:CONTEXT_MODE_MAX_READ_BYTES = "8192"</div>
                          <div>$env:CONTEXT_MODE_MAX_LINE_RANGE = "200"</div>
                          <div>$env:CONTEXT_MODE_TIMEOUT_MS = "30000"</div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="text-slate-500"># macOS / Linux Bash or Zsh:</div>
                          <div>export CONTEXT_MODE_MAX_READ_BYTES=8192</div>
                          <div>export CONTEXT_MODE_MAX_LINE_RANGE=200</div>
                          <div>export CONTEXT_MODE_TIMEOUT_MS=30000</div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-800 text-xs font-mono text-slate-500 flex items-center justify-between">
                    <span>Database Path:</span>
                    <span className="text-slate-300">~/.context-mode/context.db</span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Frequently Asked Questions */}
          <section id="faq" className="py-16 sm:py-24 border-t border-slate-900 bg-slate-950">
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center max-w-2xl mx-auto mb-16">
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Frequently Asked Questions
                </h2>
                <p className="text-slate-400 text-sm mt-2">
                  Everything you need to know about safety, privacy, and token optimization.
                </p>
              </div>

              <div className="space-y-3">
                {faqs.map((faq, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div
                      key={idx}
                      className="bg-slate-900/70 border border-slate-800 rounded-xl overflow-hidden backdrop-blur-sm transition-colors"
                    >
                      <button
                        onClick={() => setOpenFaq(isOpen ? null : idx)}
                        className="w-full text-left p-5 flex items-center justify-between gap-4 hover:text-emerald-400 transition-colors"
                      >
                        <span className="font-medium text-sm sm:text-base text-white">{faq.q}</span>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 shrink-0 transform transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-emerald-400' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="px-5 pb-5 pt-1 text-xs sm:text-sm text-slate-300 leading-relaxed border-t border-slate-800/60">
                          {faq.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </main>
      )}

      {/* Footer */}
      <footer className="border-t border-slate-900 bg-black/60 py-12 text-xs text-slate-400">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center">
              <Shield className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <span className="font-bold text-white tracking-tight">Antigravity Context Mode</span>
              <p className="text-[11px] text-slate-500">
                Stop context bloat. Save 90%+ of your prompt tokens.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-6 font-mono text-xs">
            <button
              onClick={() => navigateTo('changelog')}
              className="hover:text-emerald-400 transition-colors"
            >
              Changelog (v{latestVersion})
            </button>
            <a
              href="https://github.com/Domush/antigravity-plugin-context-mode"
              target="_blank"
              rel="noreferrer"
              className="hover:text-emerald-400 transition-colors"
            >
              GitHub (github.com/Domush)
            </a>
            <a
              href="https://www.npmjs.com/package/antigravity-plugin-context-mode"
              target="_blank"
              rel="noreferrer"
              className="hover:text-emerald-400 transition-colors"
            >
              npm Package
            </a>
            <span className="text-slate-600">|</span>
            <span>MIT License © Phillip Webber</span>
          </div>

          <div className="text-slate-500 text-[11px]">
            A native Google Antigravity App plugin
          </div>
        </div>
      </footer>
    </div>
  );
}
