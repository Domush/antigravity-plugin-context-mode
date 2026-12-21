已完成对仓库 `D:\custom-tools\antigravity-plugin-context-mode`（`HEAD 38665cd`）关键源码与数据库 [context.db](file:///C:/Users/nichengbiao/.context-mode/context.db) 的只读核查。

### 0. 先行说明：数据库快照状态差异

在查库取证时发现，会话 `ae9c9ab2-37e8-4955-a814-20db76d31a2f` **在你采样之后继续产生了新事件**：
- **你的 37 条事件快照**：对应 `seq = 32..68`（`09:17:51Z`–`09:24:57Z`，11 interception / 12 execution / 14 search）及 `sources.created_at <= 09:25:00Z`。
- **当前库内最新状态**：已增长至 **58 条事件**（`seq = 32..93`，`10:26:29Z`–`12:20:46Z` 新增了 7 interception + 14 search，共 18 interception / 12 execution / 28 search）。

下面按 **37 条快照精确复算** 逐点核对你的数字，同时列出 **当前 58 条全量状态** 供对照。

---

### 1. 独立复算核对表

| 指标 | 你的数字（37 条快照） | 我独立复算（`seq <= 68`） | 核对 | 当前全量（58 条） |
|---|---:|---:|:---:|---:|
| Events 数 | 37 (11/12/14) | 37 (11/12/14) | 一致 | 58 (18/12/28) |
| `eventStats.total_raw_bytes` | — | 589,598 B | — | 831,437 B |
| `unrecordedSources` 数量 / 字节 | 93 / 356,228 B | 93 / 356,228 B | 一致 | 103 / 660,960 B |
| `totalRawBytes` | 945,826 B | 945,826 B | 一致 | 1,492,397 B |
| `totalReturnedBytes` (Data Fed into LLM) | 141,518 B | 141,518 B | 一致 | 225,212 B |
| `keptOutBytes` | 804,308 B | 804,308 B | 一致 | 1,267,185 B |
| `savingsPercent` | 85.0% | `85`（精确 85.037%，`Number("85.0")` 展示为 `85%`） | 一致（微细格式差） | `84.9%` |
| `tokensKeptOut` (`round(keptOut/4)`) | 201,077 | 201,077 | 一致 | 316,796 |
| 重复拦截多算字节 | 119,042 B | 119,042 B | 一致 | 233,682 B |
| 拦截 `reason` 总字节 | ~4,670 B | 4,670 B（精确） | 一致 | 7,473 B |
| 剔除 unrecorded + 拦截去重（未扣 reason） | 69.9% / ~82,260 | 69.9% / 82,260 | 一致 | 62.3% / 93,136 |
| 剔除 unrecorded + 拦截去重 + 计入 reason | — | 68.9% / 81,092 | 补充 | 61.1% / 91,268 |

---

### 2. 逐点审阅结论

#### 结论 1：同意（并补充反向口径缺陷）
- **证据核实**：[store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/store.js#L1077-L1099) 中 `unrecordedSources` 将未在 `events` 中按 `e.path = s.path` / `e.path = s.label` 匹配到的非 execution source 整份加进 `totalRawBytes` 和 `keptOutBytes`。
- **来源取证**：这 93 条（`356,228 B`）全部创建于 `09:23:30.706Z`–`09:23:31.290Z`，紧邻 `seq=63`（`09:23:31.301Z` 的目录查询 `ctx_search(path: "Assets/3rdParty/AssetsPipeline/")`）。其中甚至包含 **67 个 Unity `.meta` 文件**（`11,349 B`）。把整目录自动索引语料计作“节省的上下文”明显高估。
- **额外发现（双向扭曲）**：同一段 `NOT EXISTS` 逻辑存在**相反方向的口径漏洞**：
  1. **数组路径同样误入 `unrecorded`**：[tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/tools.js#L261) 会把数组 `path` 拼成逗号字符串（如 58 条状态中的 `seq=90`），导致 `e.path = s.path` 失配，使 `CommonUiUtils.cs`（`101,713 B`）整份落入 `unrecordedSources`。
  2. **主动单文件 `ctx_search` 反而计为 0 节省**：37 条快照中有 4 个单文件通过 `ctx_search(path: "<file>")` 自动索引（合计 `517,942 B`，含 `AssetCollectAndPackSetting.json` `277,969 B`、`L22GenerateLocationListTask.cs` `84,943 B`、`L22GeneratePatchTask.cs` `66,729 B`、`AddressablesImpl.cs` `88,301 B`；58 条状态增至 7 个共 `889,657 B`）。因为它们精确命中了 `e.path = s.path`，既不在 `unrecordedSources` 里，又因 `ctx_search` 记了 `sandboxBytes: 0, bytes: returnedBytes`（[tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/tools.js#L262-L274)），其节省字节被记为 **0**。这说明 `unrecordedSources` 启发式规则在设计上本身就不自洽。

#### 结论 2：同意（并补充两项细节）
- **证据核实**：[pre-tool-use.js](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks/pre-tool-use.js#L353-L375) 每次拦截都直接 `INSERT` 一条 `bytes = sandboxBytes = stat.size` 的 `interception` 事件。37 条快照中 `GameResourceUpdater.cs`（`seq=41,42,53`，`49,714 B` × 3）与 `DownloadPanelHandler.cs`（`seq=39,40`，`19,614 B` × 2）确实多算了 `99,428 + 19,614 = 119,042 B`（到 58 条状态时，加上 `DLCStateManager.cs` 3 次与 `GameResourceUpdater.cs` 第 4 次，多算已扩大到 `233,682 B`）。
- **额外发现**：[pre-tool-use.js](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks/pre-tool-use.js#L827-L888) 在 `endLine - startLine > effectiveMaxLineRange`（205 行）拦截宽区间切片读时，记录的仍是**整文件** `stat.size`，而非模型请求的区间字节；且对 `run_command` 拦截若无法判定大小会硬编码 `32768 B`（[pre-tool-use.js](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks/pre-tool-use.js#L922)，本会话未触发）。

#### 结论 3：部分同意（核心事实准确，但需区分 Antigravity CLI 实际加载机制并补充更隐蔽的漏计项）
- **已验证准确**：
  - 11 条 `interception` 的 `body`（`reason`）精确 UTF-8 字节之和为 **`4,670 B`**，且 [pre-tool-use.js](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks/pre-tool-use.js#L369) 硬编码 `returnedBytes: 0`。
  - 本地 `C:\Users\nichengbiao\.gemini\antigravity-cli\mcp\context-mode_ctx\*.json` 7 个 schema 文件合计 **`3,813 B`**（约 3.8 KB；[server.js](file:///D:/custom-tools/antigravity-plugin-context-mode/server.js) 内 `TOOL_DEFINITIONS` 源码 `4,679 B`）。
  - 规则与技能文件大小：[AGENTS.md](file:///D:/custom-tools/antigravity-plugin-context-mode/rules/AGENTS.md) **`2,473 B`**（每会话必注入 `<user_rules>`）、[session-start.js](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks/session-start.js) 状态消息 **`468 B`**（每会话必注入，配置变更时 [pre-invocation.js](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks/pre-invocation.js) 再次注入）、[SKILL.md](file:///D:/custom-tools/antigravity-plugin-context-mode/skills/context-mode/SKILL.md) **`6,458 B`**（按需读取，系统提示中常驻摘要约 318 B）。
- **需精确修正的点**：
  - 在 `agy`（Antigravity CLI）中，`context-mode_ctx` 属于 **Lazy MCP**，系统提示默认只列 7 个工具名（约 100 B），这 `3,813 B` schema 只有在模型显式 `read_file` 读取 schema 文件时才会进入上下文（而非像 eager MCP 宿主那样无条件全量注入）。因此“固定常驻开销”在 `agy` 中主要是 `AGENTS.md`（2.47 KB）+ `SessionStart`（0.47 KB）+ skill 索引项与工具名列表，而不是直接加 3.8 KB + 6.46 KB。
- **你未提及但影响更大的漏计项**：
  1. **拦截后放行的切片 `read_file` 完全未计入 `Data Fed into LLM`**：[hooks.json](file:///D:/custom-tools/antigravity-plugin-context-mode/hooks.json) 只有 `PreToolUse`，没有 `PostToolUse`。本会话中有 5 个被拦文件（含 `GameResourceUpdater.cs`、`DownloadPanelHandler.cs`、`DLCStateManager.cs`）后续没有任何 `ctx_search` 记录——若模型遵照提示改用 `read_file(StartLine, EndLine)`（<= 205 行）分段读取，这些真实进入上下文的字节完全不入库。
  2. **`ctx_execute` 截断提示与 JSON 包装未计入**：[tools.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/tools.js#L112-L142) 在拼接 `... [truncated ...]`（每条 ~180 B）和返回 JSON 外壳之前就记录了 `returnedBytes`；宿主返回拦截错误时也会追加约 71 B 的固定错误前缀。

#### 结论 4：同意
- **证据核实**：[store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/store.js#L1099) 确为 `Math.round(keptOutBytes / 4)`。
- 补充：它甚至不是按字符数，而是按 **UTF-8 字节数 / 4**。对于英文/代码标识符大致在量级上接近，但对含大量符号/缩进的 C#/JSON 或 UTF-8 中文（3 字节/字）会产生不同方向的系统误差，不应以无说明的精确整数（如 `~201,077 tokens`）作为真实 token 计数。

#### 结论 5：部分同意（核心定性完全同意，但 `69.9% / ~82,260` 本身仍被系统性高估）
- **算术复核**：按你的口径（剔除 `unrecordedSources`，仅对重复拦截去重，不扣 `reason`），37 条快照精确为 `329,038 / 470,556 = 69.9%`、`round(329,038 / 4) = 82,260 tokens`；若再把 `4,670 B` 的 `reason` 计入返回字节，为 **`68.9%` / `81,092 tokens`**（当前 58 条全量状态下对应 **`62.3%`** / **`61.1%`**）。
- **核心定性完全同意**：“saved %” 绝不是整个上下文窗口或账单的节省率，且缺少无插件对照组时，“不装插件就会把整个文件读完”只是反事实假设（现实中模型也常使用 `grep`/行区间读取）。
- **独立审阅指出一个更深层的计算缺陷（连 `69.9%` 仍高估了）**：
  - 观察 [store.js](file:///D:/custom-tools/antigravity-plugin-context-mode/lib/store.js#L1060-L1066)：`events` 按单条事件独立求和，**`ctx_search` 的 `returned_bytes` 被同时加进了 `totalRawBytes` 和 `totalReturnedBytes`，但从未从对应被拦文件的 `keptOutBytes` 中扣减！**
  - 举例（本会话真实发生）：`domain-dlc.md`（`15,842 B`）先被拦截（`raw += 15,842, kept += 15,842`），紧接着模型调用 `ctx_search` 返回 `6,346 B`（`raw += 6,346, ret += 6,346, kept += 0`）。结果 `getStats()` 对这一个文件算出 `raw = 22,188, kept = 15,842 (71.4%)`，而实际净挡在上下文之外的最多只有 `15,842 - 6,346 = 9,496 B (60.0%)`！本会话 37 条快照中，3 个“拦截后紧跟 `ctx_search`”的文件 + 1 个“执行后 `ctx_search`”日志合计有 **`28,132 B`** 存在这种“既撑大分母又未扣分子”的虚增。
  - 再叠加前述“放行切片 `read_file` 未记账”以及反方向的“主动单文件 `ctx_search` 未计入原文件大小”，说明仅靠单侧插件埋点**无法**还原真实净节省，只能把它当作“插件工具层的截断/拦截量级参考”。

---

### 3. 修复方向评价

| 方向 | 评价 | 具体落地建议与坑点 |
|---|---|---|
| **(a) `unrecorded` 移出 saved，改为独立“已索引语料”指标** | **合理（强烈推荐）** | 直接删除 `getStats()` 中 `unrecordedBytes` 加入 `totalRawBytes` / `keptOutBytes` 的逻辑，改为在 `ctx_stats` 单独输出 `Indexed Corpus: N sources / X KB / M chunks`。顺带可检查目录自动索引是否应默认过滤 `.meta` 等低价值伴生文件。 |
| **(b) `interception` 按 `(session, path, size)` 去重** | **基本合理，建议微调键与联动逻辑** | 1) 保留原始 `interception` 事件行（便于诊断重复撞墙），仅在聚合统计时去重。<br>2) **建议对文件读取类拦截按 `(session_id, path)` 取 `MAX(bytes)` 而非 `(session, path, size)`**：同一会话编辑文件导致 `size` 微变时，按 3 元组仍会重复记整文件大小。<br>3) `run_command` 拦截不能按 `path` 粗暴去重，且需去掉 `32768 B` 硬编码假设。<br>4) **更进一步**：对同一 `(session_id, path)`，应把该文件后续 `ctx_search` 的 `returned_bytes` 从其 `keptOut` 中扣减（并停止把 `ctx_search` 返回量叠加进 `totalRawBytes`）。 |
| **(c) 将 `reason` 字节计入 `returned_bytes`** | **合理且低成本** | 在 `recordInterception()` 改为 `returnedBytes: Buffer.byteLength(reason || "", "utf8")` 即可。**关键坑点**：与 (b) 联用时，**重复拦截的文件 `raw` 只算 1 次，但每次拦截的 `reason` 都真实进了上下文，`returned_bytes` 必须保留全量累加，不可一并去重**！同时建议把 `ctx_execute` 截断提示文本也纳入 `returnedBytes`。 |
| **(d) token 明确标为估算或改报字节** | **合理（强烈推荐）** | 主输出改以字节为主，若保留 token 行则明确标明 `Est. (~bytes/4, heuristic)`；并将 `Reduction Rate: X% saved` 更名为更诚实的标签（如 `Tool Payload Reduction (counterfactual; excludes sliced reads & prompt overhead)`）。 |

---

### 4. “不装插件 vs 装插件” A/B 测试设计建议

#### 4.1 用什么指标？（附本地 `transcript.jsonl` 实证结论）
我直接检查了当前会话的 `transcript.jsonl`，实测确认每个 `PLANNER_RESPONSE` step 都有 `input_tokens`、`cache_read_tokens`、`output_tokens`，并且观察到相邻步满足：
$$\text{step}_k.\text{input\_tokens} + \text{step}_k.\text{cache\_read\_tokens} \approx \text{step}_{k+1}.\text{cache\_read\_tokens}$$
这说明在 `agy` 的 `transcript.jsonl` 中，**`input_tokens` 是未命中缓存的新增输入 token，与 `cache_read_tokens` 互斥**（二者之和才是该步总 prompt 长度）。

因此建议**以 `transcript.jsonl` 逐步聚合为主**（`agy -p --output-format json` / `stream-json` 可作为汇总交叉核对，使用前先核实其 `usage` 字段是末步值还是全步累加值，避免口径混用），同时追踪 **4 组正交指标**：

1. **峰值上下文占用（防压缩/长程能力）**
   - $\max_k (\text{input\_tokens}_k + \text{cache\_read\_tokens}_k)$ 及最终步总长。
2. **累计账单等价成本（核心效率指标，拆开报 + 加权报）**
   - 分别报告：$\sum \text{input\_tokens}$（未缓存输入）、$\sum \text{cache\_read\_tokens}$（缓存读取）、$\sum \text{output\_tokens}$（输出+thinking）。
   - 同时计算按所用模型真实单价比例加权的**等价成本分**（例如 $1.0 \times \sum \text{input} + c_{\text{cache}} \times \sum \text{cache\_read} + c_{\text{out}} \times \sum \text{output}$）。
   - **为什么必须拆开看**：插件若导致多次拦截重试，即使峰值上下文更小，增加的步数会让 $\sum \text{cache\_read\_tokens}$（随步数近似二次增长）和 $\sum \text{output\_tokens}$ 反而上升。
3. **任务质量与完成度（硬门槛 / 护栏指标）**
   - 客观评分：改代码类看测试通过率与 diff 验收；调研类看预先定义的事实核查清单命中率（Recall/Precision），防止“靠漏读省 token”。
4. **交互摩擦与时延**
   - `PLANNER_RESPONSE` 步数、工具调用次数、被拦截重试次数、端到端 wall-clock 秒数。

#### 4.2 如何控制变量与降低随机性 / 工具选择偏差
- **严格固定执行条件**：使用 `agy -p` 非交互模式，显式锁定 `--model`、`--effort`、`--mode`、相同仓库 commit（写任务每次基于干净 git worktree 副本）、完全相同的 prompt。
- **彻底隔离 A/B 组**：
  - **A 组（对照组）**：执行 `agy plugin disable context-mode`（或使用不含插件的隔离配置），确保 `SessionStart`、`AGENTS.md` 规则、`PreToolUse` hook 与 `context-mode_ctx` MCP 全部卸载。
  - **B 组（实验组）**：启用插件。**每次冷启动测试前重置或指向临时空 DB**，避免前序试验的持久化索引污染本次结果；若要评估跨会话索引收益，单独设 **B-warm** 组，不要与 **B-cold** 混在一起。
- **不要人为阉割对照组工具选择**：允许无插件组自由使用 `read_file(StartLine, EndLine)`、`rg`/`Select-String` 等原生能力——工具选择策略本身就是对照基线的一部分。事后通过 `transcript.jsonl` 的 `tool_calls` 字段做归因拆解。
- **任务分层抽样（避免挑选偏倚）**：至少准备 **6–9 个真实任务**，均匀覆盖 3 类场景：
  1. 大型日志/命令输出排障（插件预期正收益最大）；
  2. 大文件跨模块源码排查（类似本会话 Unity/C# 场景）；
  3. 中小文件常规开发与重构（检验插件常驻 prompt 开销与拦截摩擦是否造成负收益）。
- **交替顺序运行（A-B-B-A）**：减少服务端波动或限流带来的时间趋势干扰。

#### 4.3 重复次数与判定标准
- **重复次数**：每个任务至少 **$n = 3\text{–}5$ 次配对运行**（6–9 个任务 × 3–5 次 = 每组 18–45 次运行）。Token 消耗呈右偏分布，主统计量用 **中位数 + IQR（四分位距）**，辅以均值与最大/最小值；若某任务出现高方差离群点，将该任务补到 $n = 5\text{–}7$。
- **判定标准（分层判定，不做粗糙全局均值）**：
  1. **质量非劣效门槛（前置）**：B 组任务通过率/核查清单得分不低于 A 组（且无因截断导致的事实性遗漏）。
  2. **统计显著性**：对同任务配对差值 $\Delta = \text{Metric}(B) - \text{Metric}(A)$ 使用 **Wilcoxon 符号秩检验** 或 **配对 Bootstrap 95% 置信区间**，要求 95% CI 上界 $< 0$。
  3. **工程实用阈值**：在质量达标前提下，加权等价 token 成本中位数下降 **$\ge 15\%$**（或长会话峰值上下文下降 $\ge 25\%$），且端到端耗时增幅在可接受范围内（如 $\le +20\%$），方可判定插件在该类场景下具有明确净收益。

---

### 5. 总结论

**总体同意你的核心结论。**

你在 37 条事件快照上的全部数字复算准确无误，对 `unrecordedSources` 高估、重复拦截重复计数、`reason` 与固定提示开销漏计、`/4` 非真实 tokenizer、以及缺乏无插件 A/B 对照的反事实局限等核心批评均成立。仅需补充三点审阅修正：
1. 该会话数据库记录现已增至 58 条事件（重复拦截与 `unrecorded` 进一步放大）；
2. 在 `agy` 中 `context-mode_ctx` 走 Lazy MCP，固定常驻开销以 `AGENTS.md`（2.47 KB）+ `SessionStart`（0.47 KB）为主，3.8 KB schema 按需进入；
3. 即使按你的方式修正到 `69.9% / ~82,260 tokens`（扣 `reason` 后 `68.9%`），仍存在“同文件拦截后 `ctx_search` 未扣减 `keptOut`”、“放行切片 `read_file` 完全漏记”以及“主动单文件 `ctx_search` 反向计 0”等结构性失真，因此真正评估插件收益仍必须依赖上述基于 `transcript.jsonl` 真实 token 账单的配对 A/B 实验。


---

## Resolution (after the review)

- **Accepted (a)**: `unrecordedSources` no longer contributes to the baseline or savings. Indexed corpus bytes, source count, and chunk count are reported separately. Search-only and source-only scopes report 0 savings and never claim otherwise.
- **Accepted (b)**: read_file/view_file interceptions are deduped by `(session_id, worktree, path)` at aggregation time; raw event rows remain for diagnosis. `run_command` is not deduped. Range-blocked reads now record the requested-line bytes.
- **Accepted (c)**: interception `returned_bytes` now equals the UTF-8 byte length of the reason text. Historical rows are recounted from their persisted `body`. The `ctx_execute` truncation suffix is now included in returned bytes.
- **Accepted (d)**: labels now say "est."; the token line says "bytes / 4 heuristic, not tokenizer-measured".
- **Accepted deeper defect**: search results are excluded from the baseline and all recorded tool payloads are subtracted, so intercepted bytes are no longer credited without netting the search payload.
- **Not credited (by design)**: proactive single-file `ctx_search` without an interception is not counted as savings because there is no trustworthy counterfactual. The report prints a note when baseline is 0 and the docs state this limit explicitly. Actual benefit for such sessions must come from paired A/B measurement.
- The A/B design from section 4 is implemented with both tasks (large log, large source file), alternating order, fresh workspace per run, pinned model, and real token usage from `--output-format json` cross-checked against `transcript.jsonl`.
