### 审阅结论：**可以接受**（无阻塞性缺陷；存在 1 项测试覆盖缺口及数处低优先级 nit，均不影响正确性与合入）

已完整核查工作区 `git diff` 全部 12 个修改文件，并在当前工作区只读执行 `npm test`：**91/91 测试全部通过**；同时用新实现 SQL 对真实会话 `ae9c9ab2-37e8-4955-a814-20db76d31a2f` 做了只读验证。

---

### 逐项核查结果

#### 1. `lib/store.js` 的 `getStats()` 新聚合 — **通过**
- **索引语料隔离**：[store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/store.js#L1057-L1089) 已彻底移除 `unrecordedSources`，`sources` 表仅汇总为独立的 `indexedCorpusBytes` / `sourcesCount` / `chunksCount`，目录扫描语料不再计入 `baselineBytes` 或 `netSavedBytes`。
- **`ctx_search` 不入 baseline**：`nonReadInterceptionStats`（[store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/store.js#L1042-L1047)）通过 `kind <> 'search'` 排除了搜索事件；`uniqueReadStats`（[store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/store.js#L1049-L1056)）限定 `kind = 'interception' AND tool IN ('read_file', 'view_file')`。搜索返回字节仅进入 `returnedBytes`，且 `netSavedBytes = Math.max(0, baselineBytes - returnedBytes)` 避免了负值。
- **三范围一致性**：`all`/`lifetime`、`app`（`created_at >= ?`）、`session`（`session_id = ?`）均复用同一套 4 条查询；`uniqueReadStats` 按 `GROUP BY session_id, worktree, COALESCE(path, 'seq:' || seq)` 聚合，保证同会话同文件多次拦截取 `MAX(...)` 只算一次，跨会话不去重。
- **Legacy 行 `reason` 回填**：[store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/store.js#L1030-L1039) 使用 `MAX(returned_bytes, COALESCE(LENGTH(CAST(body AS BLOB)), 0))`。经 `node:sqlite` 实测确认，`LENGTH(CAST(text AS BLOB))` 返回的是准确 UTF-8 字节数（而非字符数），可正确回填旧库 `returned_bytes = 0` 的拦截行。
- **真实库回放验证**（对 `ae9c9ab2-37e8-4955-a814-20db76d31a2f` 的 37 条快照 `seq <= 68`）：
  - `baselineBytes: 361,479 B`、`returnedBytes: 146,188 B`、`netSavedBytes: 215,291 B`（**`59.6%`**，`~53,823` est. tokens），`indexedCorpusBytes: 1,132,123 B`（112 sources / 302 chunks）。逻辑自洽、无虚增。
- **Nit（不影响合入）**：
  - `run_command` 拦截（如重复 `cat` 同一文件、或 `git log`/`curl` 的 `32768 B` 估计值）落在 `nonReadInterceptionStats` 中，未按目标去重。
  - 若 `ctx_execute` 全量输出仅比 `previewCapBytes`（4096 B）大几十字节（如 4150 B），追加 ~180 B 截断提示后 `returnedBytes`（~4276 B）会略大于 `fullBytes`，此时 `MAX(sandbox_bytes, bytes, returned_bytes)` 会使 `baselineBytes` 多计这 ~126 B（但 `netSavedBytes` 仍为 0）。

#### 2. `hooks/pre-tool-use.js` — **通过（附 1 条内存边界 nit）**
- [recordInterception](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks/pre-tool-use.js#L353-L375) 将 `returnedBytes` 设为 `Buffer.byteLength(reason || "", "utf8")`，准确记录拦截提示占用。
- [measureRequestedReadBytes](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks/pre-tool-use.js#L381-L392) 与调用点 [pre-tool-use.js](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks/pre-tool-use.js#L860) 在存在 `StartLine > 1` 或 `EndLine !== null` 时计算实际请求行区间字节，避免了宽行范围（>205 行）按整文件计入 baseline；读取异常时回退到 `totalSize`。
- **Nit（不影响合入）**：
  - [pre-tool-use.js](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks/pre-tool-use.js#L860) 在 `stat.size <= maxAutoIndexBytes` 检查（第 863 行）之前就无条件执行 `fs.readFileSync(absPath, "utf8")`。若模型对超大文件（如数百 MB 日志）发起带 `StartLine/EndLine` 的宽区间读取，会在 hook 中整文件读入内存；而对 `< 2 MB` 的自动索引文件则会同步读盘两次（第 384 行与第 865 行）。另外 `.split(/\r?\n/).join("\n")` 在 CRLF 文件上会少算每行 1 B 的 `\r`，可忽略。

#### 3. `lib/tools.js` — **通过**
- `ctx_execute`（[tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/tools.js#L112-L129)）：`returnedBytes = Buffer.byteLength(responseText, "utf8")` 已移到拼接 `... [truncated ...]` 提示之后（`ctx_batch` 在 [tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/tools.js#L186-L195) 原先就已在拼接后计算）。
- `ctx_stats` 的 `auto` fallback（[tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/tools.js#L329-L330)）：改为 `sessionStats.calls === 0 && sessionStats.indexedCorpusBytes === 0`，准确维持了“当前会话既无事件也无已索引来源时才回退 all-time”的原语义，而不再需要污染 `baselineBytes`。
- `ctx_resume`（[tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/tools.js#L306-L314)）：`stats` 字段名与 `getStats()` 及 `formatResume()` 完全对齐。

#### 4. `lib/format.js` / Dashboard / 文档一致性 — **通过（附 3 处次要文案 nit）**
- 全仓检索旧字段（`totalRawBytes`、`totalReturnedBytes`、`keptOutBytes`、`savingsPercent`、`tokensKeptOut`、`savedBytes`、`tokensSaved`）：除 [tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/tools.js#L152) 的 `ctx_batch` 局部变量与 [CHANGELOG.md](file:///D:/custom-tools/antigravity-plugin-context-mode/CHANGELOG.md#L143) 历史版本条目外，已无功能性遗留。
- [lib/format.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/format.js#L202-L273)、[sidecars/dashboard/index.html](file:///D:/custom-tools/antigravity-plugin-context-mode/sidecars/dashboard/index.html#L90-L135)、[README.md](file:///D:/custom-tools/antigravity-plugin-context-mode/README.md#L41-L43)、[CHANGELOG.md](file:///D:/custom-tools/antigravity-plugin-context-mode/CHANGELOG.md#L10)、[skills/context-mode/SKILL.md](file:///D:/custom-tools/antigravity-plugin-context-mode/skills/context-mode/SKILL.md#L79) 的字段和口径表述一致。
- **Nit（不影响合入）**：
  1. [sidecars/dashboard/index.html](file:///D:/custom-tools/antigravity-plugin-context-mode/sidecars/dashboard/index.html#L910-L911)：Recent Activity 列表中每条 `interception` 事件仍显示 `${formatBytes(ev.sandbox_bytes || 0)} saved`（同一文件被拦多次会逐条重复显示 `saved`），建议改为 `avoided` 或 `blocked` 以与顶部净节省卡片一致。
  2. [server.js](file:///D:/custom-tools/antigravity-plugin-context-mode/server.js#L134)：`ctx_stats` 工具 schema 描述仍写着 `"raw bytes vs tokens returned to LLM, savings percentage"`，可顺手改为净载荷估算描述。
  3. [package.json](file:///D:/custom-tools/antigravity-plugin-context-mode/package.json#L5)：`description` 仍保留 `"Save 90%+ of your prompt tokens"`（`README.md` 第 3 行已删除该宣传语）。

#### 5. 新测试覆盖度 — **6/7 项充分，1 项存在直接测试缺口**
- 已充分覆盖：
  - 索引语料不计入节省：[test_store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/tests/test_store.js#L311-L399)、[test_tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/tests/test_tools.js#L126-L140)
  - 重复拦截去重：[test_store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/tests/test_store.js#L331-L398)、[test_hooks.js](file:///D:/custom-tools/antigravity-plugin-context-mode/tests/test_hooks.js#L674-L680)
  - `ctx_search` 返回计入 `returnedBytes` 且不入 `baselineBytes`：[test_store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/tests/test_store.js#L371-L399)
  - legacy `interception` 行 `body` 回填：[test_store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/tests/test_store.js#L331-L345)（ASCII 测试，UTF-8 多字节已由 SQLite `LENGTH(CAST(... AS BLOB))` 保证）
  - 跨会话不去重（`scope: "all"`）：[test_store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/tests/test_store.js#L407-L420)
  - 宽行范围按请求字节记录：[test_hooks.js](file:///D:/custom-tools/antigravity-plugin-context-mode/tests/test_hooks.js#L867-L895)
- **缺失项（Minor 测试缺口）**：
  - **`ctx_execute` 截断提示字节未覆盖**：[test_tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/tests/test_tools.js#L21-L30) 中的 `ctx_execute` 只打印了一行短字符串（未超过 `previewCapBytes`），全仓测试中没有对超长输出触发截断并断言 `execRes.returnedBytes === Buffer.byteLength(execRes.output, "utf8")`（即包含 `\n\n... [truncated ...]` 提示字节）的用例。建议在 `tests/test_tools.js` 补一条 10 行左右的测试防回归，但不构成合入阻塞。

#### 6. `baseline=0` 时 Note + “proactive search 不记功”边界 — **诚实且可接受**
- 当 `agy` 遵循 rule 直接调用 `ctx_search` 而未触发 `read_file` 拦截或命令截断时，插件并无可靠依据推断“不装插件时模型会读整文件、读切片还是只跑 `rg`”；若硬把搜索命中或索引语料算作节省，反而会制造虚假收益。
- 新口径在此场景下展示 `baselineBytes = 0, netSavedBytes = 0`，同时在 `Indexed Corpus` 单独交代索引规模，并用 [tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/tools.js#L364-L366) 的 `Note` 和 [README.md](file:///D:/custom-tools/antigravity-plugin-context-mode/README.md#L41) 明确说明边界（真实端到端收益由配对 A/B 实验的 `transcript.jsonl` token 账单验证），是工程上最稳妥、诚实的做法。

