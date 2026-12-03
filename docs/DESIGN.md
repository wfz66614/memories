# dsh-memory 插件设计

> 状态：**P0 已实现**（2026-12-02）；本文是抽取前的设计稿，正文里的 `plugins/dsh-memory/` 指当时的单仓路径，代码现已独立为 `dsh-memory` 仓库；实现记录见 §17。
> 目标：把本工作区里「记忆 + 记忆整理」的能力从 SurfCore / QQ 桥接中抽出来，做成一个可独立安装、可给别人用的 DSH 插件。
> 选定范围（已与用户确认）：**记忆图引擎** + **Agent 工具** + **定时整理**；暂不做设置页 UI，暂不做自动抽取/自动注入。
> 本文是实现前的唯一依据；实现完成后，把「已验证 / 偏离 / 未验证」追加到文末。

---

## 0. 一页结论

### 0.1 做不做、做什么

| 项 | 结论 |
| --- | --- |
| 抽哪套引擎 | **记忆图**（SQLite：记忆 + 节点/边/别名 + 检索 + 遗忘曲线 + 自省候选） |
| 不抽哪套 | 记忆卡（衰减卡/全量卡）、QQ 桥接、QQ/B站 MCP 工具层、`memory-*.html` 控制台 |
| 交付形态 | 一个 DSH bundle：`plugins/dsh-memory/` |
| Agent 工具 | 8 个：`memory_write / search / get / forget / review / link / maintain / stats`；`list` 合入 `search`、`core` 合入 `review`；`alias / export` 放 P1；**不做 `memory_import`**（原记忆是个人痕迹，不随插件带） |
| 自动整理 | 插件进程内定时器：每日遗忘扫描 + 精确去重 + 容量保护 + 备份；**不调用模型** |
| 存储 | `~/.dsh/dsh-memory/memory.db`（SQLite WAL，单写者） |
| 隐私 | 本地库、脱敏写入、删除留快照、默认按 scope 检索 |
| P0 不做的 | 设置页 UI、自动模型抽取、自动提示词注入、QQ/B站 适配、多用户/云同步 |

### 0.2 五个必须守住的设计决定

1. **单写者**：只有插件进程写库；不再有「桥接 append + 插件改卡」两套写者。
2. **唯一遗忘状态**：用可解释的 `R`（可提取度）做唯一判据，不再同时维护 `strength` 和 `retrievability` 两套互相打架的衰减。
3. **归档可逆、删除留证**：默认 `archive`；`delete` 前把整条快照写进 `deletions.jsonl`。
4. **scope + visibility 代替 QQ 角色**：不再有「姐姐/妹妹/可共享」的 witness；用 `scope`（哪个项目/会话）和 `visibility`（secret/summary/public）表达边界。
5. **工具名可配置**：默认 `memory_*`，冲突时改 `toolPrefix`；注册失败逐项兜错，不拖垮整个插件。

### 0.3 第一道闸门（已通过，2026-12-02）

用 Electron 自带的 Node 跑探针（不装插件）：

```bash
ELECTRON_RUN_AS_NODE=1 "<DSH install>/DeepSeek Harness.exe" -e "...node:sqlite..."
```

结果：

- `process.versions.node = 24.21.0`，`electron = 44.7.0`；
- `node:sqlite` 的 `DatabaseSync` 可建表、写入、读取；
- FTS5 可用，`tokenize='trigram'` 可命中 3 字以上中文；2 字词（如「项目」）`MATCH` 不命中，需要 LIKE 兜底。

结论：P0 直接用 `node:sqlite` + FTS5，不需要切备选。细节见 §6.9 与 §14.1。

---

## 1. 现状勘察

### 1.1 两套引擎

| | 记忆图（当前使用） | 记忆卡（当前停用） |
| --- | --- | --- |
| 代码 | `surfcore/src/memory-graph.js`，830 行 | `surfcore/src/memory-card.js`，2070 行 |
| 存储 | SQLite：`state/memory-graph.db` | JSON + Markdown + JSONL 全量归档 |
| 当前状态 | `config.json` 里 `memory.engine=graph` | `engine=graph` 时定时器跳过，不再写卡 |
| 核心概念 | memories / nodes / edges / aliases / scope / visibility / core / archived | 重要度评分 / 四档清晰度 / 每日衰减 / 容量压缩 / 全量 JSONL / 初次相遇 |
| 整理方式 | `reviewCandidates()` 给候选，`applyReview()` 执行 archive/unarchive/core/un-core/merge | `maintainMemoryCard()` 摄取 → 归档 → 每日衰减 → 压缩 → 告警 |
| 强项 | 关系检索、别名归一、1 跳扩展、可解释的 R、删除留证 | 「像人一样慢慢忘记」、容量告警、完整归档 |
| 弱项 | 两套衰减判据（见 §1.5）、QQ 耦合、无界面 | 平台/主人概念重、当前没在用 |

**结论**：以记忆图为底座；记忆卡的「容量/归档/遗忘」思想只作为整理策略的参考，不迁移代码。

### 1.2 「整理」现在散在哪

| 位置 | 职责 | 抽离后 |
| --- | --- | --- |
| `surfcore/src/bridge.js` `runMemoryReview()` `reviewTick()` | 每晚随机时间把候选清单投给 QQ 会话，让 agent 用 `qq_memory_review` 整理 | **不迁移**；改成 `memory_review` 工具 + 可选提示 |
| `surfcore/src/bridge.js` 每小时 `graphDecay()` | `strength` 指数衰减，低于 0.15 归档 | 改成每日 `R` 扫描归档（§6.3） |
| `surfcore/plugins/surfcore/lib/memory-card.js` | 每 10 分钟维护记忆卡 | **不迁移**（记忆卡不在范围内） |
| MCP `qq_memory_*` / `qq_graph_*` | 工具层，绑定 QQ 会话令牌 | 重新写成 DSH Host 工具 |

### 1.3 与 QQ / B站 强耦合、必须剥离的点

| 耦合点 | 现状 | 抽离后 |
| --- | --- | --- |
| 摄取源 | `memory-inbox.jsonl`（QQ/桌宠）+ `state/bili-memory.json` | 无自动摄取；只接受 `memory_write` |
| 会话 key | `private:QQ号` / `group:群号` / `internal:maintenance` | 通用 `scope` 字符串；不做 QQ 解析 |
| 角色边界 | `witness = 姐姐/妹妹/可共享`，检索时按 viewer 过滤 | 删除；改 `visibility` + `scope` |
| 主人特权 | `ownerKey`、主人私聊告警、`minOwnerImportance` | 删除；改为 importance + core |
| 整理投递 | 通过 `deliverPrompt()` 投到 QQ 会话 | 删除；工具由当前 agent 调用 |
| 告警出口 | QQ 私聊 + 控制台 | P0 只写日志；P2 可接 DSH 通知 |
| 抽取 | `extractMemoryGraph()` 调外部 DeepSeek API | P0 不做；P2 可选 `ctx.llm` |

### 1.4 现有数据体量（2026-12-02 实测）

```text
memories 2520（其中 archived 979，core 20）
nodes    1611
edges    8687
aliases  1638
```

这决定了：

- 迁移可以在秒级完成；
- `FTS5 trigram + 2 字 LIKE` 在 5k 行规模足够；向量/语义检索不先上；
- 备份/校验可以全量做，不需要分片。

### 1.5 来自现有系统的教训（直接影响本设计）

| 教训 | 出处 | 本设计怎么吸收 |
| --- | --- | --- |
| 两个进程写同一份数据会互相覆盖 | PITFALLS #14 | 单写者；插件独占 DB |
| 归档必须发生在遗忘/压缩之前 | PITFALLS #15 | 删除前快照；`archive` 是默认 |
| 图检索沿边扩展会循环/灌水 | PITFALLS #79 | 保留 surfcore 的扇出归一 + 1 跳上限；不扩展系统节点 |
| 记忆源切换后旧链路还在写/告警 | PITFALLS #90 | 插件只有一条链路；没有第二套引擎 |
| 删除必须留证、可恢复 | PITFALLS #129 | `deletions.jsonl` + `archive` 默认 |
| 记忆通道会串人/串会话 | PITFALLS #135/#136 | `scope` 默认只搜当前范围；`allScopes` 显式开启 |
| **两套衰减判据互相打架**（本设计新发现） | `decay()` 用 `strength`，`retrievability()` 用时间戳，`search()` 用 R | 统一成 R 一个判据（§6.2） |

> **关于第 7 条**：`decay()` 把 `strength` 乘 `exp(-days/tau)`，低于 0.15 就归档；
> `retrievability(row)` 完全不看 `strength`，而是按 `created_at/last_recall_at` 算幂律 R；
> `search()` 又用 R 过滤和排序。
> 结果同一条记忆可能「R 还有 0.27、但已经被 strength 判死归档」。
> 新插件不复制这个分裂，只保留 R。

---

## 2. 目标与非目标

### 2.1 目标

1. 任何 DSH agent 都能通过工具写入、检索、整理自己的长期记忆。
2. 记忆跨会话可复用，但默认不越 `scope` 泄漏。
3. 记忆会随时间变淡、可归档、可恢复；整理过程可解释、可审计、可回滚。
4. 记忆关系（人/项目/话题）可被记录和检索，检索能沿关系扩展。
5. 零外部服务依赖：不需要 QQ、B站、API key；装好即用。
6. 数据只在本机 `~/.dsh` 下，卸载插件不销毁用户数据（除非显式删除）。

### 2.2 非目标（P0 明确不做）

- 不做设置页/记忆浏览器（P2）。
- 不做自动从对话抽取记忆（P2，且必须显式开启）。
- 不做自动把记忆注入 system prompt（用户已明确不选；P2 再议）。
- 不做 QQ/B站/桌宠 适配。
- 不做多用户、云同步、远程访问。
- 不迁移「记忆卡」的清晰度/容量告警/全量卡。
- 不保证「像人一样」的准确度；只保证规则确定、可测试、可回滚。

### 2.3 四条路线比较（为什么选记忆图）

| 路线 | 收益 | 成本 | 风险 | 回滚难度 | 结论 |
| --- | --- | --- | --- | --- | --- |
| **记忆图** | 关系检索、别名归一、遗忘曲线、自省候选都已现成；现有 2520 条仅作形态参考（不迁移） | 中（去 QQ 耦合 + 补工具层） | `node:sqlite` 可用性；schema 演进 | 低（无数据迁移） | **选** |
| 记忆卡 | 重要度评分、四档清晰度、容量压缩、全量归档 | 中（平台/主人概念要重写） | 与记忆图概念重复；两套真相 | 中 | 不选 |
| 两者合并 | 能力最全 | 高（两套规则 + 两套迁移） | 规则冲突、整理语义不清 | 高 | 不选（P0） |
| 轻量 JSON | 最快落地；无 SQLite 依赖 | 低 | 关系检索弱；10 万条后不可用 | 低 | 仅作 `node:sqlite` 失败时的备选 |

---

## 3. 抽离边界

### 3.1 源文件 → 目标模块

| 源 | 函数 | 去向 | 处理 |
| --- | --- | --- | --- |
| `memory-graph.js` | `openGraph` | `lib/store.js` | 去 `cardJsonl` 自动导入；改成版本化迁移 |
| | `upsertNode` / `addMemory` / `addEdge` / `addAlias` / `listAliases` | `lib/engine.js` | 去 `witness`、`saidBy` 默认值通用化 |
| | `retrievability` / `bandOf` | `lib/engine.js` | 保留公式；作为唯一遗忘判据 |
| | `search` / `formatRecall` | `lib/engine.js` | 去 `viewer/witness`；`formatRecall` 改名为 `formatRecallText`（P2 注入用，P1 可供 `memory_export`） |
| | `boostRecall` | `lib/engine.js` | 检索命中时调用；可配置关闭 |
| | `decay` | `lib/maint.js` | **重写**成 R 扫描归档；不再改 `strength` |
| | `reviewCandidates` / `applyReview` | `lib/review.js` | 去 QQ 通知；保留候选分类与 op |
| | `listMemories` / `forgetMemories` | `lib/engine.js` / `lib/review.js` | 去 `witness/viewer`；删除留快照 |
| | `setCore` / `countCore` / `listCore` | `lib/review.js` | 保留 30 条上限 |
| | `stats` | `lib/engine.js` | 增加 DB 字节数、最后整理时间 |
| | `writeNote` | `lib/engine.js` | 变成 `addMemory` 的薄封装 |
| | `importCard` / `backfillSaidBy` / `backfillNodes` / `pendingTopicMemories` / `applyTopics` / `countPendingTopics` / `shareMemories` | **不迁移** | 记忆卡导入、老库回填、话题批处理、角色共享都不属于本插件 |
| `bridge.js` | `graphRecallBlock` / `extractMemoryGraph` / `runMemoryReview` / `reviewTick` / graph API actions | **不迁移** | 由工具 + 插件定时器替代 |
| `plugins/surfcore/lib/memory-card.js` | 定时维护、告警 | **不迁移** | 记忆卡不在范围 |
| `memory-card.js` | 评分/衰减/压缩/全量归档 | **仅参考** | 不复制代码 |
| `config.json` `memory.graph` | 开关/时间窗/上限 | 新 `Config` | 语义重写 |

### 3.2 保留的核心行为

- 别名归一：`alias → node`，同名词命中节点，再沿 `mentions/topic` 边取挂载记忆。
- 图 1 跳扩展：只走非 `mentions/topic` 的语义边，`confidence < 0.5` 不参与，扇出按 `1/log2(N+2)` 归一。
- 关键词 AND 检索 + 当前 scope 最近兜底。
- R 排序、`band`（clear/fuzzy/dim）、`crossSession` 标记。
- 核心记忆免疫、上限 30。
- `archive` 可逆；`delete` 留快照。

### 3.3 明确不保留

- `witness`（姐姐/妹妹/可共享）与任何 viewer 过滤。
- `said_by` 的「self/other」保留为可选来源标记，但不再参与权限。
- `source_id`、`topics_done`、`audited_at`（导入时可忽略）。
- 「第一次和主人说话」「初次相遇」「最近加成」等记忆卡规则。
- QQ 私聊告警、容量三档弹窗、全量卡常驻。

### 3.4 与 SurfCore 的行为差异

| 行为 | SurfCore | dsh-memory | 原因 |
| --- | --- | --- | --- |
| 遗忘判据 | `strength` + `R` 两套 | 只用 `R` | 单一真相，测试可预期 |
| 归档阈值 | `strength < 0.15` | `R < 0.15`（可配） | 与检索过滤一致：搜不到的才归档 |
| 检索默认范围 | `allScopes: true`（QQ 全局共享） | 默认当前 scope + public；`allScopes` 显式开 | 防止工作项目之间串记忆 |
| 整理触发 | 每晚 QQ 投递 | `memory_review` 工具 + 每日自动扫描 | 不依赖 QQ 会话 |
| 删除 | archive/delete，快照写 bridge state | archive/delete，快照写插件 `deletions.jsonl` | 自包含 |
| 共享 | witness 单向升级 | `visibility: public` | 通用化 |
| 存取 | 桥接 + 插件双写 | 插件单写 | 消除并发覆盖 |
| 抽取 | 外部 API + 收尾钩子 | P0 无；P2 可选 `ctx.llm` | 控制成本与噪声 |

---

## 4. 插件骨架

### 4.1 目录

```text
plugins/dsh-memory/
├── package.json
├── cordis.patch.yml
├── index.js                 # Host apply：Config、DB 生命周期、工具注册、定时器
├── lib/
│   ├── config.js            # 默认值 + normalize（纯函数，可单测）
│   ├── store.js             # SQLite 打开/迁移/备份/关闭/单写者队列
│   ├── engine.js            # add/search/list/get/link/alias/stats/R
│   ├── review.js            # 候选、applyReview、核心记忆、forget
│   ├── maint.js             # 每日扫描、精确去重、容量保护
│   ├── redact.js            # 写入前脱敏（从 memory-card.js 提炼）
│   ├── import-surfcore.js   # P1：只读导入
│   └── tools.js             # 工具 schema + 执行 + 渲染
├── locale/
│   ├── en.json
│   └── zh.json
├── docs/
│   └── DETAIL.md            # 插件详情页（功能/用法/限制）
├── icon.svg
└── test/
    ├── engine.test.mjs
    ├── review.test.mjs
    ├── maint.test.mjs
    ├── import.test.mjs
    └── plugin-smoke.test.mjs
```

### 4.2 模块职责

| 模块 | 职责 | 禁止 |
| --- | --- | --- |
| `index.js` | 读 Config、开库、注册工具、挂定时器、卸载时关闭 | 不写业务 SQL |
| `store.js` | 打开 DB、`PRAGMA`、schema 版本、备份、写队列 | 不做检索/评分 |
| `engine.js` | 纯引擎：写入、检索、R、节点/边/别名、统计 | 不读 Config 文件、不碰 DSH 上下文 |
| `review.js` | 候选、操作校验、核心上限、忘记留证 | 不自动调用模型 |
| `maint.js` | 每日扫描、去重、容量、备份编排 | 不投递消息、不发 QQ |
| `tools.js` | 工具契约、参数校验、错误码、返回渲染 | 不直接开新 DB 连接 |
| `redact.js` | 密钥/PII 脱敏 | 不改变正文语义 |

### 4.3 运行时拓扑

```text
DSH Host 进程
├── dsh-memory 插件
│   ├── Config（cordis.patch.yml 的 config）
│   ├── store（单连接 + promise 写队列）
│   ├── tools（ctx.tools.register × N）
│   └── timer（ctx.timer.interval 或 setInterval）
└── ~/.dsh/dsh-memory/
    ├── memory.db / memory.db-wal / memory.db-shm
    ├── deletions.jsonl
    ├── backups/memory-YYYY-MM-DD.db
    └── exports/
```

没有任何独立进程、没有 HTTP 端口、没有 MCP server。

---

## 5. 数据模型

### 5.1 Schema（v1）

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memories (
  id             TEXT PRIMARY KEY,
  title          TEXT NOT NULL DEFAULT '',
  text           TEXT NOT NULL,
  detail         TEXT NOT NULL DEFAULT '',
  importance     INTEGER NOT NULL DEFAULT 40 CHECK (importance BETWEEN 0 AND 100),
  emotional      REAL NOT NULL DEFAULT 0,
  tags           TEXT NOT NULL DEFAULT '[]',
  visibility     TEXT NOT NULL DEFAULT 'summary'
                  CHECK (visibility IN ('secret','summary','public')),
  scope          TEXT NOT NULL DEFAULT 'global',
  source         TEXT NOT NULL DEFAULT 'manual',
  source_id      TEXT,
  speaker        TEXT,
  said_by        TEXT NOT NULL DEFAULT 'unknown', -- self | other | unknown
  created_at     INTEGER NOT NULL,
  last_seen_at   INTEGER NOT NULL,
  recall_count   INTEGER NOT NULL DEFAULT 0,
  last_recall_at INTEGER,
  core           INTEGER NOT NULL DEFAULT 0,
  core_since     INTEGER,
  archived       INTEGER NOT NULL DEFAULT 0,
  archived_at    INTEGER
);

CREATE INDEX IF NOT EXISTS idx_mem_scope     ON memories(scope);
CREATE INDEX IF NOT EXISTS idx_mem_archived  ON memories(archived);
CREATE INDEX IF NOT EXISTS idx_mem_seen      ON memories(last_seen_at);
CREATE INDEX IF NOT EXISTS idx_mem_core      ON memories(core);
CREATE INDEX IF NOT EXISTS idx_mem_created   ON memories(created_at);

CREATE TABLE IF NOT EXISTS nodes (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  kind           TEXT NOT NULL DEFAULT 'topic', -- person | group | topic | event | project | system
  importance     INTEGER NOT NULL DEFAULT 50,
  created_at     INTEGER NOT NULL,
  last_seen_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS edges (
  id             TEXT PRIMARY KEY,
  from_id        TEXT NOT NULL,
  to_id          TEXT NOT NULL,
  relation       TEXT NOT NULL,
  weight         REAL NOT NULL DEFAULT 1.0,
  confidence     REAL NOT NULL DEFAULT 1.0 CHECK (confidence BETWEEN 0 AND 1),
  source         TEXT NOT NULL DEFAULT 'manual',
  status         TEXT NOT NULL DEFAULT 'active', -- active | rejected
  note           TEXT,
  evidence_id    TEXT,
  created_at     INTEGER NOT NULL,
  last_seen_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_edge_from ON edges(from_id);
CREATE INDEX IF NOT EXISTS idx_edge_to   ON edges(to_id);
CREATE INDEX IF NOT EXISTS idx_edge_rel  ON edges(relation);

CREATE TABLE IF NOT EXISTS aliases (
  alias          TEXT PRIMARY KEY,
  node_id        TEXT NOT NULL,
  confidence     REAL NOT NULL DEFAULT 1.0,
  source         TEXT NOT NULL DEFAULT 'manual',
  created_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS deletions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  memory_id      TEXT NOT NULL,
  at             INTEGER NOT NULL,
  mode           TEXT NOT NULL,              -- archive | delete
  reason         TEXT,
  snapshot       TEXT NOT NULL               -- 整行 JSON
);
```

> `deletions` 同时写 DB 和 `deletions.jsonl`：DB 方便程序查，JSONL 方便用户导出与人工恢复。
> 两边都只保留最近 500 条。

### 5.2 `scope` 与 `visibility`

`scope` 是一个自由字符串，但推荐按这个语法写：

| 形式 | 例子 | 用途 |
| --- | --- | --- |
| `global` | `global` | 默认；跨会话共享 |
| `project:<slug>` | `project:acme-web` | 按工作目录/项目隔离 |
| `session:<id>` | `session:abc` | 只在当前会话用 |

`visibility`：

| 值 | 同 scope | 其他 scope | 说明 |
| --- | --- | --- | --- |
| `secret` | 可见 | **不可见** | 私密记忆；`allScopes` 也不放行 |
| `summary` | 可见 | `allScopes` 时可见 | 默认 |
| `public` | 可见 | 可见 | 明确可以跨项目复用 |

检索规则（与 surfcore 的 `visibleTo` 一致，但默认不扫全库）：

```text
默认：只见当前 scope 的记录 + public 记录
allScopes=true：见当前 scope + summary + public；secret 仍只在原 scope
```

### 5.3 不迁移原记忆

原记忆是**个人使用痕迹**，不导入、不映射；插件空库启动。详见 §10。

### 5.4 版本与迁移

- `meta.schema_version = '1'`；`meta.created_at`、`meta.last_maintain_at`、`meta.last_decay_date`。
- 升级时只允许「向前迁移」：`v1 → v2` 写在 `store.migrate()`，启动时跑，失败回滚事务并拒绝启动（避免半套 schema）。
- 不做自动降级；降级靠备份。

---

## 6. 记忆生命周期与整理

### 6.1 状态机

```text
写入 ──► active ──(R < archiveBelow，每日扫描)──► archived
           │                                          │
           │  core=1：永不扫描归档                     │ restore：last_seen_at/last_recall_at=now
           │                                          ▼
           └───────────── delete（留快照）─────────► 删除
```

- `active`：可检索、可召回。
- `archived`：不参与默认检索；可 `memory_search({ query:'', includeArchived:true })` 查看；可 `unarchive` 恢复。
- `delete`：从 `memories` 删除，edges 一并清理，快照保留在 `deletions`。

### 6.2 唯一遗忘公式

```js
function retrievability(row, now) {
  const imp = Number(row.importance) || 40;
  let S0 = imp >= 85 ? 90 : imp >= 60 ? 30 : imp >= 30 ? 10 : 3;
  if (Math.abs(Number(row.emotional) || 0) > 0.6) S0 *= 1.8;
  const recalls = Number(row.recall_count) || 0;
  let S = S0 * (1 + 0.5 * recalls);
  if (row.core) S *= 3650;
  const last = Number(row.last_recall_at) || Number(row.created_at) || now;
  const days = Math.max(0, (now - last) / 86400000);
  return Math.pow(1 + days / Math.max(0.5, S), -0.6);
}
```

现实值（2026-12-02 计算）：

| importance | 7 天 | 30 天 | 90 天 | 180 天 | 365 天 |
| --- | --- | --- | --- | --- | --- |
| 20 | 0.49 | 0.24 | 0.13 | 0.08 | 0.06 |
| 40 | 0.73 | 0.44 | 0.25 | 0.17 | 0.11 |
| 70 | 0.88 | 0.66 | 0.44 | 0.31 | 0.21 |
| 90 | 0.96 | 0.84 | 0.66 | 0.52 | 0.38 |
| core | — | — | — | — | ≈0.99 |

默认 `archiveBelow = 0.15`：importance 40 约 226 天归档；importance 90 一年后仍有 0.38，不会归档；core 免疫。
这比 surfcore 的 `strength < 0.15` 温和，且与「搜索里 R < 0.15 被过滤」完全一致——**搜不到才归档**。

`band`：

```text
R >= 0.50 → clear
R >= 0.15 → fuzzy
R <  0.15 → dim
```

### 6.3 每日整理

每天 `decay.hour`（默认 4 点）之后第一次 tick 执行；同一本地日期只跑一次（`meta.last_decay_date`）。

步骤：

```text
1. 备份：VACUUM INTO backups/memory-YYYY-MM-DD.db（默认保留 14 天）
2. 扫描：SELECT 全部 archived=0 且 core=0
3. 对每行算 R
4. R < archiveBelow → archived=1, archived_at=now
5. 写 meta.last_decay_date
6. 记日志：扫描数 / 归档数 / 耗时
```

要点：

- **不再写 `strength`**。R 由时间自然变化，停机期间「欠下的遗忘」在下次启动时自动体现，不需要补跑循环。
- core 永不归档；`importance >= 85` 实际上也很难到 0.15。
- 归档不删除正文，随时可恢复；恢复时把 `last_seen_at/last_recall_at` 设为 now，给它一次重新变清晰的机会。

### 6.4 去重与合并

**精确去重（自动，每次维护）**

```text
同一 scope + 完全相同 text + archived=0 的多条
→ 保留最早一条（created_at 最小）
→ 其余 archived=1
→ 边从被归档项移到保留项（能移则移）
```

**近似重复（只给候选，不自动合并）**

```text
text 去掉空白/标点后取前 duplicatePrefix（默认 40）字符
相同前缀且 >1 条 → review candidates.duplicates（最多 6 组）
```

**合并（`memory_review` 的 `merge` op）**

- 目标 id 保留；`ids` 里的其他记忆正文追加到目标 `detail`，然后归档。
- 边：`UPDATE OR IGNORE edges SET from_id=target WHERE from_id=source`，再删残余。
- 合并后 `last_seen_at`、`importance` 取目标与被合并项的最大值。
- 不允许把 `core` 记忆合并掉（与 surfcore 的「置顶不允许忘记」同理）。

### 6.5 容量保护

- `maxActiveRecords`（默认 5000）：当 `archived=0` 的记录数超过上限，按「R 最低、非 core、importance 最低」的顺序归档，直到回到 90%。
- 不做自动 `delete`；只 `archive`。
- 记录容量告警到日志；P2 再接 UI。

### 6.6 自省候选（`reviewCandidates`）

| 类别 | 条件 | 默认上限 |
| --- | --- | --- |
| `dim` | `archived=0`、`core=0`、`R < review.dimBelow`（0.35） | 12 |
| `duplicates` | 归一化前缀相同、>1 条 | 6 组 |
| `suspicious` | `relation NOT IN ('mentions','topic')`、`confidence < 0.5`、`status='active'` | 8 条 |
| `coreCandidates` | 非 core、`importance >= 70`、`mentions` 边 >= 2 | 10 条 |

返回 `totals`，方便 agent 判断「值不值得整理」。

### 6.7 忘记

| 模式 | 行为 | 可恢复 |
| --- | --- | --- |
| `archive`（默认） | `archived=1, core=0` | `unarchive` |
| `delete` | 写 `deletions` + `deletions.jsonl` → `DELETE` 行 + 相关边 | 靠快照人工恢复 |

保护：

- `core=1` 默认拒绝，需 `force: true`。
- 一次最多 20 条。
- 不存在的 id 放进 `missing`，不报错。
- 每条都记 `reason`（可选）、时间、来源 scope。

### 6.8 备份

- 每日维护前 `VACUUM INTO`，文件名 `memory-YYYY-MM-DD.db`；保留 14 天（可配）。
- 删除/合并前不单独备份（DB 自身有 WAL；但删除有快照）。
- 提供 `memory_export` 导出 JSONL/Markdown，作为用户侧的手动备份（P1）。

### 6.9 中文检索（P0 必须）

原 `search()` 按空格切词 + `LIKE`，对中文几乎不可用：整句变成一个超长 `LIKE`，命中率极低。P0 采用两层：

```sql
CREATE VIRTUAL TABLE IF NOT EXISTS mem_fts USING fts5(
  memory_id UNINDEXED,
  title,
  text,
  tags,
  tokenize = 'trigram'
);
```

1. **FTS5 trigram**：3 字及以上的中文词、2 字母以上的英文词走 `mem_fts MATCH`。
2. **LIKE 兜底**：1~2 字的中文词（如「项目」「记忆」）走 `title/text/tags LIKE '%词%'`；5k 行规模可接受。
3. **多词 AND**：每个词得到候选集合，取交集；结果再按命中数、图分数、R 排序。
4. **工具描述**明确要求「传 2~6 个关键词，空格分隔，不要整句」；这是 P0 的主要召回保障。

索引维护：

- 写入/更新/归档/删除时同步 `mem_fts`；归档的记录从索引删除，恢复时重建。
- 启动时若 `mem_fts` 行数与 `memories` 不一致，从 `memories` 重建（5k 行秒级）。
- 启动时 `PRAGMA integrity_check` 可选；FTS5 损坏时 drop 重建。

探针结果（2026-12-02）：Electron 44.7.0 / Node 24.21.0 的 `node:sqlite` 自带 FTS5；
`tokenize='trigram'` 可用，`MATCH '包管理器'` 命中；`MATCH '项目'`（2 字）命中 0，所以必须有 LIKE 兜底。

P0 不做：向量/语义检索；同义词靠 `memory_write` 的 `entities`/`tags`，alias 放 P1。
整句兜底（按标点切开后对超长中文段做 2~4 字滑窗）放 P0.5，不阻塞 P0。

---

## 7. 工具契约

### 7.1 命名与通用规则

- 默认前缀 `memory_`；`Config.toolPrefix` 可改（默认 `memory`）。注册前用 `tools.get(name)` 检查冲突；冲突则跳过该工具并记日志，不抛错。
- 所有工具返回 **JSON 对象**，`ok: true/false`。预期内的校验失败返回 `{ ok:false, error:{ code, message } }`；只有未预期异常才 throw。
- 写入前统一走 `redact()`：token/密码/密钥/手机号/身份证/银行卡；URL 默认保留。
- 文本上限 `maxTextChars`（默认 2000）；超出返回 `TEXT_TOO_LONG`，不静默截断（避免记忆失真）。
- 检索返回的 `text` 截到 240 字；完整正文用 `memory_get`。
- 每个工具都有 `output.schema` 与 `render`（返回 `[{type:'text', text: JSON.stringify(value)}]`）。
- **入参 schema 必须自带外壳**：用 `input({ 字段: {...} })` 生成 `{ type:'object', additionalProperties:false, properties, required }`。DSH 的 tools 服务把 `tool.parameters` **原样**发给模型当 function schema——直接铺字段表会被服务端判为非法 schema（400 invalid_request），表现是整轮对话一句输出都没有。字段级 `required: true` 由 `sanitizeSchema` 收拢成根上的 `required: [...]`。
- 注册前必须过 `assertToolSchema()`：非法 schema 记日志并跳过该工具，绝不交给 `tools.register()`（见 `test/tool-schema.test.mjs`）。

### 7.2 工具表

| 工具 | 作用 | 主要参数 | 主要返回 |
| --- | --- | --- | --- |
| `memory_write` | 写入一条记忆 | `text*`、`title`、`detail`、`importance`、`emotional`、`tags`、`entities`、`scope`、`visibility`、`source` | `id`、`deduped`、`entities` |
| `memory_search` | 检索；空 `query` 时按 scope 列最近记忆 | `query`（可空）、`limit`、`scope`、`allScopes`、`days`、`includeArchived` | `total`、`items[]` |
| `memory_get` | 按 id 取完整记录 | `ids*`（1..20） | `items[]`、`missing[]` |
| `memory_forget` | 归档/删除 | `ids*`、`mode`、`force`、`reason` | `forgotten[]`、`skipped[]`、`missing[]` |
| `memory_review` | 整理候选 / 执行整理（archive / unarchive / core / un-core / merge / edit） | `operations?[]`、`limit?` | `candidates?`、`applied?[]` |
| `memory_link` | 两个人/话题/项目连边 | `from*`、`to*`、`relation`、`confidence`、`note` | `edge`、`from`、`to` |
| `memory_maintain` | 立即维护 | `force`、`dedupe` | `daily`、`scanned`、`archived`、`deduped`、`capacity`、`backup` |
| `memory_stats` | 状态 | — | `counts`、`scopes`、`dbBytes`、`lastMaintainAt` |

> `memory_list` 不单独注册：`memory_search` 传空 `query` 就是 list（按 scope + days + includeArchived）。
> `memory_core` 不单独注册：`core` / `un-core` 是 `memory_review` 的 op。
> `memory_alias` / `memory_export` 放 P1；**`memory_import` 不做**（原记忆不随插件带）。P0 的别名靠 `memory_write.entities` + `upsertNode`。

### 7.3 关键 schema

`memory_write`：

```json
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "text": { "type": "string", "required": true, "description": "要记住的事实/原话；1~2000 字" },
    "title": { "type": "string", "description": "短标题；缺省取正文前 40 字" },
    "detail": { "type": "string", "description": "补充细节（可选）" },
    "importance": { "type": "number", "description": "0~100，默认 40；越高越不易遗忘" },
    "emotional": { "type": "number", "description": "0~1，默认 0；>0.6 会延长遗忘时间" },
    "tags": { "type": "array", "items": { "type": "string" }, "description": "标签，最多 8 个" },
    "entities": { "type": "array", "items": { "type": "string" }, "description": "人/项目/话题名；会建节点与 mentions 边" },
    "scope": { "type": "string", "description": "默认 Config.defaultScope" },
    "visibility": { "type": "string", "enum": ["secret", "summary", "public"] },
    "source": { "type": "string", "description": "来源标记，默认 tool" }
  }
}
```

`memory_search`：

```json
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "query": { "type": "string", "description": "2~6 个关键词，空格分隔；不要传整句。空字符串 = 按 scope 列最近记忆" },
    "limit": { "type": "number", "description": "1~30，默认 8" },
    "scope": { "type": "string", "description": "不传用 Config.defaultScope" },
    "allScopes": { "type": "boolean", "description": "true 时才跨 scope 检索 summary；secret 永远不出 scope" },
    "days": { "type": "number", "description": "只列最近 N 天（仅空 query 的 list 模式）" },
    "includeArchived": { "type": "boolean", "description": "list 模式是否包含已归档；默认 false" }
  }
}
```

`memory_review.operations`：

```json
{
  "type": "array",
  "items": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "op": { "type": "string", "enum": ["archive", "unarchive", "core", "un-core", "merge", "edit"] },
      "id": { "type": "string" },
      "ids": { "type": "array", "items": { "type": "string" } },
      "text": { "type": "string" },
      "title": { "type": "string" }
    }
  }
}
```

### 7.4 错误码

| code | 场景 | HTTP 语义（若以后有 API） |
| --- | --- | --- |
| `EMPTY_TEXT` | 正文为空 | 400 |
| `TEXT_TOO_LONG` | 超过 `maxTextChars` | 400 |
| `NOT_FOUND` | id 不存在 | 404 |
| `CORE_PROTECTED` | 核心记忆被删除/合并 | 409 |
| `LIMIT_EXCEEDED` | 批量超过 20 / 核心超过 30 | 409 |
| `UNKNOWN_OP` | `memory_review` 未知 op | 400 |
| `READ_ONLY` | `tools.readOnly=true` 时写操作 | 403 |
| `DB_UNAVAILABLE` | 打开/迁移失败 | 500 |


### 7.5 输出预算

- `memory_search` 最多 30 条，每条 240 字 + 元数据；总量约 8 KB，适合模型读。
- `memory_search` 的 list 模式最多 50 条，每条 200 字。
- `memory_review` 候选最多约 45 条（12+6×?+8+10），建议候选文本截 110 字。
- `memory_stats` 固定小对象。

### 7.6 使用示例

```text
用户：记住，这个项目用 pnpm，不要用 npm。
Agent → memory_write({
  text: "这个项目用 pnpm，不要用 npm。",
  tags: ["convention","tooling"],
  importance: 80,
  scope: "project:acme-web",
  visibility: "summary"
})

用户：我们之前说包管理器用什么？
Agent → memory_search({ query: "包管理器 pnpm npm", allScopes: true })
→ items: [{ text: "这个项目用 pnpm，不要用 npm。", reason: "命中关键词", band: "clear" }]

用户：整理一下记忆。
Agent → memory_review({})
→ candidates { dim: [...], duplicates: [...], coreCandidates: [...] }
Agent → memory_review({ operations: [
  { op: "archive", id: "mem_xxx" },
  { op: "merge", id: "mem_keep", ids: ["mem_dup1","mem_dup2"] },
  { op: "core", id: "mem_important" }
]})
```

---

## 8. 定时整理

### 8.1 时序

```text
插件 apply()
  ├── 打开 DB + 迁移
  ├── 注册工具
  └── 定时器：startupDelay（默认 10s）后跑一次；之后每 maintainIntervalMinutes（默认 30）一次
        ├── 若「本地日期 != last_decay_date」且 hour >= decay.hour → 每日扫描
        ├── 精确去重
        ├── 容量保护
        └── 写 meta.last_maintain_at
```

### 8.2 伪代码

```js
async function maintain({ force = false } = {}) {
  return store.serialize(async () => {
    const now = Date.now();
    let daily = false, scanned = 0, archived = 0;
    if (cfg.decay.enabled && (force || needsDaily(now))) {
      await backupIfEnabled(now);
      const result = archiveByRetrievability(store, { below: cfg.decay.archiveBelow, now });
      store.meta.set('last_decay_date', localDate(now));
      daily = true;
      scanned = result.scanned;
      archived = result.archived;
      log(`[dsh-memory] 每日扫描：归档 ${archived}/${scanned}`);
    }
    const deduped = cfg.dedupe.exact ? dedupeExact(store) : 0;
    const capacity = enforceCapacity(store, cfg.maxActiveRecords);
    store.meta.set('last_maintain_at', now);
    return { ok: true, daily, scanned, archived, deduped, capacity, durationMs: Date.now() - now };
  });
}
```

### 8.3 幂等与可观测

- `last_decay_date` 保证同日不重复；`force: true` 可强制跑。
- 去重/容量都是「达到条件才动」，重复跑不产生额外变化。
- 每次维护写一行日志：扫描/归档/去重/容量/耗时。日志前缀 `[dsh-memory]`。
- 维护失败不抛到定时器外：捕获后记录，下一次继续；DB 打不开才停插件。

---

## 9. DSH 集成

### 9.1 Config

`cordis.patch.yml`：

```yaml
- insert:
    - id: dsh-memory
      name: dsh-memory
      config: {}
```

`Config`（schemastery；字段名与默认值）：

| 字段 | 默认 | 说明 | volatile |
| --- | --- | --- | --- |
| `enabled` | `true` | 总开关；关掉时插件重建，工具与维护一起卸载 | 否 |
| `dataDir` | `""` | 空 = `~/.dsh/dsh-memory/<profile>`（无 profile 时 `default`）；支持 `~` | 否 |
| `toolPrefix` | `"memory"` | 工具前缀 | 否 |
| `defaultScope` | `"global"` | 写入/检索默认 scope | 是 |
| `defaultVisibility` | `"summary"` | 默认可见性 | 是 |
| `maxTextChars` | `2000` | 单条上限 | 否 |
| `maxActiveRecords` | `5000` | 活跃记录软上限 | 否 |
| `search.defaultLimit` | `8` | 默认返回条数 | 是 |
| `search.maxLimit` | `30` | 最大条数 | 否 |
| `search.boostRecall` | `true` | 命中即回补 R | 是 |
| `decay.enabled` | `true` | 每日扫描开关 | 是 |
| `decay.hour` | `4` | 几点后执行 | 是 |
| `decay.archiveBelow` | `0.15` | R 低于此值归档 | 否 |
| `dedupe.exact` | `true` | 精确去重 | 是 |
| `review.dimBelow` | `0.35` | 候选「快模糊」阈值 | 否 |
| `review.duplicatePrefix` | `40` | 近似重复前缀长度 | 否 |
| `review.coreLimit` | `30` | 核心记忆上限 | 否 |
| `review.coreImportance` | `70` | 设核心的建议重要度 | 否 |
| `review.coreMentions` | `2` | 设核心的建议提及次数 | 否 |
| `review.maxOps` | `20` | 一次整理最多操作数 | 否 |
| `maintain.intervalMinutes` | `30` | 维护间隔 | 否 |
| `maintain.startupDelayMs` | `10000` | 启动后首次维护延迟 | 否 |
| `backup.enabled` | `true` | 每日备份 | 是 |
| `backup.retain` | `14` | 保留天数 | 否 |
| `redact.enabled` | `true` | 写入脱敏 | 是 |
| `redact.urls` | `false` | 是否连 URL 一起抹掉 | 否 |
| `tools.readOnly` | `false` | 只读模式 | 否 |
| `promptPolicy.enabled` | `false` | 注册 2~3 行使用策略（不含记忆正文） | 是 |

> `volatile` 字段改动后不重启插件；其余字段改动会重建插件（重新注册工具/定时器）。`dataDir`、`toolPrefix` 必须非 volatile。
> 实现上，volatile 字段必须在**每次调用时**通过 `config.field.get()` 读取，不能在 `apply` 时缓存；否则声明了 volatile 也不会生效。
> **P0 实现偏差**：当前没有导出 `Config` schema，配置在 `apply` 时快照；改任何配置都需要重载插件。volatile 留到 P1。

### 9.2 注册与生命周期

**工具注册要防「服务未 ACTIVE」**（来自 `dsh-drawai` 的现场教训）：

```js
export const inject = ['tools'];

export function apply(ctx, config) {
  const store = createStore(resolveConfig(config));
  const tools = createTools(store, cfg);

  // 1) 能直接拿就拿
  // 2) 拿不到就 ctx.inject(['tools'], cb) 等 ACTIVE 再补注册
  // 3) 每个工具单独 try/catch，记录注册数；一个失败不带走其余
  // 4) 返回的 disposer 全部进 ctx.effect，卸载时逆序释放

  const timer = startMaintainTimer(ctx, store, cfg);
  ctx.effect(() => {
    return () => {
      timer.stop();
      store.close();
    };
  }, 'dsh-memory: lifecycle');
}
```

要求：

- `ctx.effect` 拥有定时器与 DB 关闭；插件卸载/重载时释放。
- 注册失败只记日志，不 throw（避免 apply 后半段全被带走）。
- 启动日志打印「已注册 N 个工具、DB 路径、维护间隔」，方便排障。
- 工具执行时捕获预期错误，返回 `ok:false`。

### 9.3 存储位置

```text
默认 ~/.dsh/dsh-memory/<profile>/
  memory.db
  memory.db-wal / memory.db-shm
  deletions.jsonl
  backups/
  exports/
```

- `dataDir` 支持 `~` 与绝对路径；相对路径解析到 `os.homedir()` 下。
- 默认按 `process.env.DSH_PROFILE` 分目录（无 profile 用 `default`），避免同机多 profile 串库。
- 目录创建 `mode: 0o700`；DB 文件尽量 `0o600`（Windows 由 ACL 继承）。
- **默认只写 `~/.dsh` 下**；`dataDir` 指向其他位置必须由用户显式配置，插件不隐式扩散。

### 9.4 依赖与版本

- 仅使用 Node 内建：`node:fs`、`node:path`、`node:crypto`、`node:os`、`node:sqlite`。
- Config 用 `@deepseek-ai/schemastery`（与 DSH 0.2.x 一致）。若包解析不到，用 `createRequire` 回退；不要新增第三方 schema 库。
- 目标 DSH：`0.2.2-rc.3`（本机实测版本）。最低版本写进 `docs/DETAIL.md`；升级后跑一次 smoke。
- 不依赖 `@deepseek-ai/dsh-client-ui-primitives` 或其他不得作为模块加载的 Client 包。

### 9.5 可选扩展（P0.5 / P2，不阻塞 P0）

| 扩展 | 需要 | 说明 |
| --- | --- | --- |
| 使用策略（P0 可选） | `ctx.systemPrompt.section()` | 2~3 行「何时 write/search、记忆是线索不是证据」；不含记忆正文；默认关 |
| 整句查询兜底（P0.5） | 纯本地 | 标点切分 + 超长中文段 2~4 字滑窗；不压过精确命中 |
| 设置页 | Client `settings.section` | 搜索/筛选/忘记/恢复/核心/统计 |
| 自动抽取 | `ctx.llm` + `agentDefaultModel` | 回合结束后把新事实抽成记忆；必须显式开启、限频、可预览 |
| 提示词注入 | `ctx.systemPrompt.section()` / `agent.inject()` | 核心记忆 + 最近重要记忆按预算注入 |
| 夜间提醒整理 | `agent.inject()` / `agent.followup()` | 需确认「唤醒 agent」是否可接受；默认关 |

---

## 10. 不迁移原有记忆（2026-12-02 决定）

> 用户明确：原先的记忆是**个人使用痕迹**，抽成插件时不要带。

因此：

- 插件以**空库**启动；`memory.db` 里没有任何预置记忆、节点、边或别名。
- 不提供 `memory_import` 工具，不读取 `surfcore/state/memory-graph.db`，也不复制任何 SurfCore 数据。
- 测试只用临时目录里的合成数据；仓库/插件包里不包含真实记忆内容。
- 安装/卸载都不动 SurfCore 的 `state/`；原记忆继续留在 SurfCore 原处。
- `DESIGN.md` 里的 2520/979 等只是设计评估用的聚合数字，不包含正文；插件包 `files` 也不包含 `DESIGN.md`。

如果以后插件作者想拿自己的记忆做个人使用，那是插件之外的、显式的本地操作；不随插件分发，也不默认启用。

---

## 11. 隐私与安全

| 规则 | 实现 |
| --- | --- |
| 只存本地 | `~/.dsh/dsh-memory`；无网络调用（P0） |
| 写入脱敏 | 复用 `memory-card.js` 的密钥/手机号/身份证/银行卡规则；**URL 默认保留**（与记忆卡不同，工作场景常要记链接；`redact.urls=true` 可改） |
| 默认不跨项目 | 检索默认当前 scope + public；`allScopes` 显式开 |
| 私密记忆 | `visibility='secret'`，`allScopes` 也不放行 |
| 删除留证 | `deletions` 表 + `deletions.jsonl`；保留 500 条 |
| 不可逆操作 | `delete` 必须显式 `mode:'delete'`；核心需 `force:true` |
| 文件权限 | 目录 0700；DB 尽量 0600；Windows ACL 由系统继承 |
| 卸载不销毁 | 数据目录独立于插件包；卸载只停止读写 |
| 导入只读 | 复制源库后打开副本；不碰 `surfcore/state/` |
| 日志不写正文 | 日志只写 id/数量/耗时，不写记忆正文 |

---

## 12. 验证计划

### 12.1 单元测试（`node --test`）

| 文件 | 用例 |
| --- | --- |
| `engine.test.mjs` | 写入/去重；scope+visibility 检索；别名归一；mentions 边挂载；1 跳扩展；R 公式边界；core 免疫；`memory_get` 完整正文；CJK trigram（≥3 字）与 2 字 LIKE；FTS 索引与 memories 同步 |
| `review.test.mjs` | 四类候选；archive/unarchive/core/un-core/merge/edit；merge 移边；核心 30 上限；批量 20 上限；非法 id |
| `maint.test.mjs` | R<0.15 归档；core 不归档；同日不重复；隔日补跑；精确去重保留最早；容量 90% 收敛；备份文件生成/清理 |
| `import.test.mjs` | 临时 fixture DB；计数；scope 前缀；archived/core 保留；幂等；dryRun 不写；源库 mtime 不变 |
| `plugin-smoke.test.mjs` | 假 ctx（tools/timer/effect）；注册 9 个工具；卸载释放；`tools.readOnly`；Config 默认值 |

### 12.2 集成/冒烟

1. 在临时目录建 DB，跑 `memory_write → search → review → forget → maintain` 一条链。
2. 关闭并重开 DB，确认数据/索引/WAL 正常。
3. `VACUUM INTO` 备份可打开，计数一致。
4. 用真实 DSH 安装后：新会话调 `memory_write`，重启 DSH，再 `memory_search` 能召回。

### 12.3 手动验收

- [ ] Plugins 页出现 `dsh-memory`，标题/描述/图标正确（P0 至少 locale/icon 就位）。
- [ ] 新会话调用 `memory_write`，返回 id；`memory_search` 能搜到。
- [ ] 中文检索冒烟：库里写「包管理器约定：pnpm」→ 搜「包管理器」命中（≥3 字走 FTS）；搜「项目」（2 字）命中（走 LIKE）。
- [ ] `memory_search({ query:'' })` 返回当前 scope 最近记忆，等价于旧 `list`。
- [ ] 重启 DSH 后仍能搜到（持久化）。
- [ ] `memory_forget mode:'archive'` 后默认搜不到；`memory_search({ query:'', includeArchived:true })` 能看到；`unarchive` 能恢复。
- [ ] `memory_forget mode:'delete'` 后 `deletions.jsonl` 有快照；`memory_get` 返回 `NOT_FOUND`。
- [ ] `memory_review` 返回四类候选；`merge` 后原记录归档、目标 detail 变长。
- [ ] `memory_maintain force:true` 生成备份、归档低 R 记录。
- [ ] `memory_stats` 计数与 SQL 一致。
- [ ] `tools.readOnly=true` 时写工具返回 `READ_ONLY`。
- [ ] 安装后 `memory_stats` 显示 `memories=0`（空库启动，不包含任何原记忆）。

### 12.4 性能

| 场景 | 目标 |
| --- | --- |
| 5k 活跃记忆 `memory_search` | p95 < 50 ms |
| 5k 记忆 + 10k 边 `memory_write` | < 20 ms |
| 全量每日扫描 | < 200 ms |
| DB 大小（5k 条） | < 50 MB |
| 插件启动 | < 100 ms（不含首次建库） |

---

## 13. 分期

| 阶段 | 内容 | 验收 | 估时 |
| --- | --- | --- | --- |
| **P0-0** | `node:sqlite` 探针 + FTS5 trigram 探针 | **已通过**（2026-12-02） | 0.5 h |
| **P0-1** | `store + engine + redact + FTS` | **已实现**：25 个单测全绿；5k 检索 p95 8ms | 1.5 d |
| **P0-2** | 8 个工具 + 注册/卸载 | **已实现**：smoke 通过 | 1 d |
| **P0-3** | 定时维护 + 备份 + 日志 | **已实现**：maint 单测通过 | 0.5 d |
| **P0-4** | locale/icon/DETAIL/README | **已安装并验证**：8/8 工具注册，真实工具链通过 | 0.5 d |
| **P1** | `memory_export` + 安装/重启验收 | 导出可读、重启可召回 | 0.5 d |
| **P2** | 设置页 UI | 搜索/忘记/核心/统计 | 2~3 d |
| **P2** | 自动抽取（可选） | 显式开启、预览、限频 | 1~2 d |
| **P2** | 提示词注入（可选） | 预算内、可关闭 | 1 d |

> 每个阶段都要：单测 + 手动验收 + 文档更新 + 回滚路径。缺一项不算完成。

---

## 14. 风险

### 14.1 `node:sqlite` 在 DSH 宿主不可用（最高风险，已缓解）

- 现象：`import('node:sqlite')` 抛 `ERR_UNKNOWN_BUILTIN_MODULE` 或 Electron 未编译该模块。
- **探针结果（2026-12-02）**：`ELECTRON_RUN_AS_NODE=1` + `DeepSeek Harness.exe` → Node 24.21.0 / Electron 44.7.0；`DatabaseSync` 与 FTS5 trigram 均可用。
- 仍保留备选，以防未来 Electron 升级移除模块：
  1. **`sql.js`（WASM）**：纯 JS、无原生构建；需要自己处理持久化（导出字节写文件）。适合 5k 行，但每次写全量导出较慢。
  2. **JSONL + 内存索引**：`memories.jsonl` 追加 + 启动时载入 Map；检索线性扫描。5k 行可接受，10 万行不可。
  3. **`better-sqlite3`**：需要 native 构建，跨平台安装成本高；不推荐给「给别人用」的插件。
- 决策：P0 直接走 `node:sqlite`；每次 DSH 大版本升级后重跑探针。

### 14.2 工具名冲突

- 现象：`tools.register` 对同名工具抛错，或另一个记忆插件已占用 `memory_*`。
- 处理：注册前 `tools.get(name)` 检查；冲突则跳过并日志；`toolPrefix` 可配；文档写清楚。

### 14.3 `DatabaseSync` 同步阻塞

- 现象：大库 `LIKE` 检索阻塞宿主事件循环。
- 处理：限制 `limit`；5k 行实测；P0 已用 FTS5 trigram + 2 字 LIKE；不在工具里做全表导出。

### 14.4 遗忘归档「太突然」

- 现象：用户以为记忆丢了。
- 处理：`archive` 可逆、`memory_search({ query:'', includeArchived:true })` 可查、`memory_stats` 显示归档数、日志可追溯；默认阈值 0.15 比 surfcore 温和；可配置关闭。

### 14.5 scope 泄漏

- 现象：`allScopes:true` 把别的项目 summary 带出来。
- 处理：默认不跨 scope；`secret` 永不跨；文档明确「summary 的语义是可被其他 scope 看见」；P2 UI 显示 scope。

### 14.6 数据损坏 / 并发

- 现象：WAL 损坏、两个连接写。
- 处理：单连接 + promise 写队列；每日 `VACUUM INTO` 备份；启动时 `PRAGMA integrity_check`（可选，5k 行很快）；坏库拒绝启动并提示从备份恢复。

### 14.7 DSH 升级导致 API 变化

- 现象：`ctx.tools` / `ctx.timer` / Config 行为变化。
- 处理：最小依赖；启动日志；升级后跑 smoke；不依赖 Client 包。

### 14.8 原记忆未随插件分发（已确认）

- 决定：原先的 2520 条记忆是用户个人使用痕迹，**不导入、不复制、不打包**。
- 实现：插件无 `memory_import`，启动即为空库；安装/卸载不动 SurfCore 的 `state/`。
- 验收：安装后 `memory_stats` 的 `memories` 必须为 0。

---

## 15. 开放问题（实现前可拍板）

| # | 问题 | 推荐 | 备选 |
| --- | --- | --- | --- |
| 1 | 默认 scope 用 `global` 还是按工作目录？ | `global`（跨会话记忆是核心价值；项目隔离靠显式 scope） | `project:<cwd>`（需要拿 Session 的 cwd，P0 复杂） |
| 2 | 默认 visibility 用 `summary` 还是 `secret`？ | `summary`（默认只在当前 scope 搜，不主动跨） | `secret`（更保守，但跨会话召回差） |
| 3 | `search.boostRecall` 默认开吗？ | 开（复习效应；否则搜过的记忆仍会衰减） | 关（更纯粹的遗忘） |
| 4 | `archiveBelow` 0.15 还是 0.25？ | 0.15（约 226 天归档 importance 40） | 0.25（约 90 天，更激进） |
| 6 | 默认 `toolPrefix` 用 `memory_` 还是 `mem_`？ | `memory_`（可读性好） | `mem_`（更短，冲突少） |
| 7 | 数据目录是否按 `DSH_PROFILE` 分目录？ | P0 不分；P1 加 | 从第一版就分（多 profile 更安全） |
| 8 | 是否保留 `memory_export`？ | 保留（用户侧备份/迁移） | 不做（减少工具面） |

---

## 附录 A：`memory_review` 候选返回形状

```json
{
  "ok": true,
  "candidates": {
    "dim": [
      { "id": "mem_xxx", "text": "……", "r": 0.31, "importance": 42 }
    ],
    "duplicates": [
      [ { "id": "mem_a", "text": "……" }, { "id": "mem_b", "text": "……" } ]
    ],
    "suspicious": [
      { "edge": "小王 —喜欢→ 咖啡", "confidence": 0.42 }
    ],
    "coreCandidates": [
      { "id": "mem_c", "text": "……", "importance": 82, "mentions": 3 }
    ]
  },
  "totals": {
    "memories": 2520,
    "dim": 12,
    "duplicates": 6,
    "suspicious": 8,
    "coreCandidates": 10
  }
}
```

## 附录 B：关键算法伪代码

```js
// R 检索打分（与 surfcore 一致，去 witness）
score = base + importance * factor + R * 30 + (core ? 6 : 0) + (scope === current ? 8 : 0)
filter: R >= 0.15 || core || 关键词精确命中

// 1 跳扩展
for each nodeHit:
  neighbors = edges(from=node, relation NOT IN ('mentions','topic'), status='active')
              ORDER BY confidence DESC, weight DESC LIMIT 6
  for nb in neighbors:
    if SYS_NODE(nb) continue
    if nb.confidence < 0.5 continue
    total = count(edges to=nb, relation IN ('mentions','topic'), memory active)
    fanout = 1 / log2(total + 2)
    rows = memories mounted to nb LIMIT 4
    push(row, 20 + importance*0.1 + confidence*14*fanout)

// 归档扫描
for row in active non-core:
  if retrievability(row, now) < archiveBelow:
    archive(row)
```

## 附录 C：交付定义（Done）

1. 代码在 `plugins/dsh-memory/`，可安装、可卸载。
2. `node --test test/*.test.mjs` 全绿。
3. 手动验收 §12.3 全过。
4. `docs/DETAIL.md` 写清用法、配置、限制、卸载不删数据。
5. 回滚路径：备份 + `memory_forget mode:'archive'` + 卸载。
6. 一句话验证：新会话 `memory_write` → 重启 → `memory_search` 仍能召回。

---

## 16. 价值评估：给 DSH 使用者带来什么

> 2026-12-02，基于当前设计（R-only、Agent 工具 + 定时整理、无 UI / 无自动抽取）。

### 16.1 定位

它不是「聊天记录搜索」，而是 DSH 的**长期记忆层**：

| 层 | 内容 | 特点 |
| --- | --- | --- |
| 会话日志 | 逐字、完整的对话与工具调用 | 完整但贵；按会话隔离；适合精确回放 |
| `AGENTS.md` / 项目文档 | 稳定规则、架构、命令 | 常驻上下文；适合不变的东西 |
| skills | 流程与做法（怎么做） | 可复用；适合步骤性知识 |
| **dsh-memory** | 跨会话、会变化的事实、偏好、决策、关系 | 按需检索；按 R 衰减；按 scope 隔离；便宜 |

一句话：**日志记「发生过什么」，文档记「规定是什么」，skills 记「怎么做」，memory 记「已经确认过的事实」**。

### 16.2 五个具体便利

| # | 场景 | 没有记忆插件 | 有记忆插件 | 受益者 |
| --- | --- | --- | --- | --- |
| 1 | 新会话接手老项目 | 重新读文档、问用户「上次说到哪」 | `memory_search("项目 约定 包管理器")` 直接拿到 2~3 条 | 多会话开发者 |
| 2 | 稳定偏好/约定 | 每个项目重复说一遍 | 写一次 `scope:global`，以后按需召回 | 所有人 |
| 3 | 历史决策的「为什么」 | 翻会话日志；日志里混在几千条消息中 | 一条记忆带日期、来源、重要度；`memory_get` 看全文 | 长期项目 |
| 4 | 多 agent / 子代理 / 定时任务 | 每个会话各自失忆；子代理重复调研 | 共享一个库；子代理写入、主 agent 召回 | 用 subagent / schedule 的人 |
| 5 | 记忆减噪 | 日志越积越多；旧事实和当前事实混在一起 | R 衰减 + 精确去重 + 归档 + 核心记忆，库保持小而有用 | 长期使用者 |

补充：它还能把「人 / 项目 / 话题」连成图（`memory_link` / `memory_alias`），所以「这个人和哪个项目有关」「这个决定影响了谁」不必只靠关键词。

### 16.3 和 DSH 现有能力的分工

- **会话日志**是唯一事实源（DSH 的 fork/resume/replay 都靠它）；记忆是**派生缓存**，不能替代日志。
- **`AGENTS.md` / 文档**是权威规则；记忆适合「还没写进文档、但已经确认过」的事实。
- **skills** 是程序性知识；记忆是陈述性知识。两者互补，不冲突。
- **todo / workbench** 是「现在要做的事」；记忆是「以后还值得知道的事」。

### 16.4 谁最受益，谁不需要

| 最受益 | 原因 |
| --- | --- |
| 同一项目开很多会话的人 | 跨会话接续是刚需 |
| 用 subagent / agent team 的人 | 共享记忆能减少重复调研 |
| 用 schedule 做日报/巡检的人 | 每次新会话能接上上次的结论 |
| 有隐私要求、不想用云端记忆的人 | 本地 SQLite，无外部服务 |
| 喜欢可检查、可导出的人 | 表结构透明，JSONL/Markdown 可导出 |

| 不太需要 | 原因 |
| --- | --- |
| 一次性问答用户 | 没有跨会话价值 |
| 已经把项目规则写得非常完整的团队 | `AGENTS.md` 已覆盖大部分 |
| 期待「自动记住一切」的人 | P0 不自动抽取、不自动注入 |
| 需要语义搜索/向量召回的人 | P0 是关键词 + 别名 + 关系扩展 |

### 16.5 三个会削弱价值的现实问题

**① 中文召回（最严重）**

当前 `search()` 按空格切词：`q.split(/\s+/)`。中文查询通常没有空格，于是「我之前说的包管理器是什么」会变成一个超长 `LIKE` 条件，几乎不可能命中正文。
即使只查「包管理器」，如果记忆正文写的是「这个项目用 pnpm」，也不会命中（没有同义词/语义）。
后果：用户觉得「它记是记了，但搜不到」，插件价值直接打折。

**② 工具是被动的**

没有自动捕获、没有自动注入时，模型必须自己决定调 `memory_write` / `memory_search`。多数模型在没有明确策略时不会主动用。
后果：装上了但「从来没用过」。这是 P0 形态最大的 adoption 风险。

**③ 错误记忆比没有记忆更糟**

记忆是模型写的，会过时、会概括错、会把玩笑当事实。如果 agent 把记忆当「证据」直接断言，用户会觉得它「胡说八道」。
后果：需要明确的「记忆是线索，不是证据；回答前先核对文件/日志」策略，以及 `source`、日期、`memory_get`、删除入口。

补充两个工程成本：

- 8 个工具的 schema 会常驻每次请求（按经验约 2~3k tokens）；比 12 个轻，但仍需控制描述长度。
- 默认 `~/.dsh/dsh-memory` 已改为按 profile 分目录（§9.3），避免同机多 profile 串库。

### 16.6 已采纳的 P0 调整

1. **P0 加最小 CJK 支持**：FTS5 `tokenize='trigram'`（≥3 字）+ `LIKE`（1~2 字）+ 多词 AND；探针已确认可用（§6.9）。
2. **工具面收敛到 8 个**：`write / search / get / forget / review / link / maintain / stats`；`list` 合入 `search`，`core` 合入 `review`；`alias / export / import` 延后。
3. **加 2~3 行「使用策略」**（不是记忆内容注入）：`promptPolicy.enabled` 默认 **false**，用户可开；开启后只告诉模型「何时 write/search、记忆是线索不是证据」。
4. **profile 命名空间 + 不迁移原记忆**：数据目录按 `DSH_PROFILE` 分目录；插件以空库启动，不导入 SurfCore 记忆。

### 16.7 结论

- **上限高**：它是 DSH 缺的那层「跨会话、可整理、可回滚的长期事实层」，尤其适合多会话、多 agent、定时任务和隐私敏感场景。
- **下限低**：只有工具、没有自动捕获/注入时，价值取决于模型是否主动调用；中文检索不修，召回会很难看。
- **值得做，但要按「基础设施」而不是「魔法记忆」来定位**：P0 先证明「写得进、搜得到、整理得动、删得回」；真正的「无感便利」在 P1/P2 的自动捕获与按需注入，但那是另一笔成本/噪声/隐私的账。

---

## 17. P0 实现记录（2026-12-02）

### 17.1 交付

```text
plugins/dsh-memory/
  index.js                 插件生命周期（开库/注册 8 工具/定时器/卸载）
  lib/config.js            默认值 + 归一化 + profile 路径
  lib/store.js             SQLite schema + FTS5 + 备份 + 单写队列
  lib/engine.js            写入/检索（FTS + LIKE + 图扩展）/R/get/list/stats
  lib/review.js            自省候选/applyReview/forget/core
  lib/maint.js             R 扫描/精确去重/容量/备份
  lib/redact.js            密钥/PII 脱敏
  lib/tools.js             8 个 DSH 工具定义
  locale/{zh,en}.json      插件显示元数据
  docs/DETAIL.md           用户文档
  icon.svg / README.md    图标与说明
  test/*.test.mjs          25 个单测 + smoke
```

### 17.2 验证

- `npm test`：**25/25 通过**（`node --test --test-isolation=none`；本沙箱下 `--test` 默认 spawn 会 EPERM，所以用 none）。
- 5k 条合成数据：写入约 16.6s；CJK 检索 3~8ms（p95 8ms）；DB 约 10.8MB。
- FTS5 trigram 探针：`MATCH '包管理器'` 命中；`MATCH '项目'`（2 字）不命中 → LIKE 兜底已验证。
- `node --check` 全部源码通过；locale/package JSON 可解析；icon 为有效 SVG。
- **Electron 运行时验证**：`ELECTRON_RUN_AS_NODE=1 "DeepSeek Harness.exe"` 里直接 import `index.js` + fake ctx → 8/8 工具注册，`memory_write` → `memory_search`（CJK）通过。说明 `node:sqlite`、插件模块、工具执行在真实 Electron Node 里可用。
- **真实 DSH 安装验证（2026-12-02）**：`plugin_manager install_bundle` → `application: applied`；`plugin-status.json` 显示 `registered 8/8`；新会话（subagent）能看见全部 8 个 `memory_*` 工具。
- **真实工具链**：`memory_stats` 成功返回空库；`memory_write → search → forget(delete) → stats` 4/4 通过；`memory_review / memory_get / memory_maintain` 3/3 通过。安装后 `memories=0`，确认未带入任何原记忆。

### 17.3 实现偏差（与设计稿不同）

| 项 | 设计 | 实现 | 原因 |
| --- | --- | --- | --- |
| `Config` | schemastery 导出 + volatile | 未导出；`apply` 时归一化快照 | 避免第三方 schema 依赖；改配置需重载插件 |
| `memory_list` | 独立工具 | 合入 `memory_search` 空 query | 工具面收敛到 8 个 |
| `memory_core` | 独立工具 | 合入 `memory_review` 的 `core` / `un-core` op | 同上 |
| `memory_alias` | P0 工具 | 未暴露；靠 `memory_write.entities` 自动建别名 | 同上；P1 再加 |
| `memory_export/import` | P1 | `export` 延后；**`import` 不做** | 原记忆不随插件带 |
| `promptPolicy` | P0 可选 | 已实现；默认 false | 遵守“不自动注入记忆正文” |
| `strength` | 不再使用 | 新库无此列 | R-only |
| 归档阈值 | R < 0.15 | 同 | 与 search 过滤同源 |

### 17.4 尚未验证

- **重启 DSH 后的持久化召回**未实测（插件重载/新会话验证已通过，但没有重启整个桌面宿主）。
- 设置页仍是 P1/P2；自动抽取和提示词策略已在 P0.5 补上（§17.8）。
- **无导入功能**：插件以空库启动，不包含任何原记忆；安装后 `memories=0` 已确认。

### 17.5 下一步

1. 重启一次 DSH 桌面宿主，确认数据目录持久化、`memory_search` 仍能召回（本轮只验证了插件重载 + 新会话）。
2. P1：`memory_export`；不做 `memory_import`。
3. P2：设置页 UI。

### 17.6 安装时踩的坑（已修）

1. **output schema 不支持字段级 `required: true`**：DSH 报 `schema.properties.ok.required is not supported on type "boolean"`。
   - 修法：`sanitizeSchema()` 递归把字段级 `required: true` 收拢到对象级 `required: [...]` 数组；`parameters` 也需要 `{type:'object',properties:{...}}` 外壳，不能再把字段表铺在根上。
2. **`memory_stats` 返回 `null` 字段**：`oldestAt/newestAt/lastMaintainAt/lastDecayDate` 为 null 时触发 `must be a number` / schema 校验失败。
   - 修法：空值字段直接从返回值省略；`memory_maintain` 的 `backup` 为 null 时也省略。
3. **注册失败不可见**：插件 `apply` 里的错误只 console.log，宿主没有落盘日志。
   - 修法：写 `plugin-status.json`（`registered/tools/reason`），安装/重载后可直接取证。

### 17.7 真实安装状态（2026-12-02）

- Profile：`desktop`；entry：`include:dsh-memory`；状态 `active`。
- 数据目录：`~/.dsh/dsh-memory/default`（当前宿主未注入 `DSH_PROFILE`，回退 `default`）。
- `plugin-status.json`：`registered 8/8`。
- 库：`memories=0`、`nodes=0`、`edges=0`；只有两条测试用的 deletion 快照（安装自检 + 跨区验证，均非原记忆）。

### 17.8 P0.5：记忆捕获 + 跨工作区（2026-12-02）

用户指出“会话不主动抽取记忆就不会产生”，因此补上四档捕获，并改为默认跨工作区可读。

| 档 | 实现 | 默认 |
| --- | --- | --- |
| L1 显式 | `lib/capture.js` 正则识别“记住/以后都/别再” → 插件直接 `addMemory` | 开 |
| L2 策略 | `promptPolicy.enabled=true` 时注册 3 行 system prompt 小节 | 开 |
| L3 提醒 | 回合末命中决策/偏好且本轮未写 → `agent.inject()` 一句提醒 | 开 |
| L4 抽取 | 回合末 `llm.stream()` 小请求 → 最多 3 条 `source=auto` | 开 |

关键设计：

- L1 零成本、零噪声：用户明确说“记住”不需要模型判断。
- L3 **不替模型写**，只把候选摆到下一轮；有冷却（默认 3 轮）。
- L4 是**插件自己的独立模型调用**，不进入会话日志、用户看不到提示词；限频（默认 20 条/会话/小时）、只处理 ≥40 字的消息；失败静默。
- 捕获挂在 `agent/turn-stopping`（serial），L1/L3 同步、L4 后台跑，**不阻塞收尾**。

跨工作区：

- `search.crossScope` 默认 `true`：默认能读到其他工作区的 `summary`；`secret` 仍只在原 scope。
- 命中跨区时返回 `foreign:true` + `foreignHint:"来自另一个工作区：项目「xxx」"`；工具描述与策略都要求回答里明说来源。

验证：

- 31/31 单测通过（新增 `capture.test.mjs` 6 条）。
- 真实会话（subagent）确认：system prompt 里出现「记忆使用策略」；`memory_write(scope=project:smoke-a)` → `memory_search(scope=project:smoke-b)` 返回 `foreign:true` 与 `foreignHint`。
- 测试数据已用 `memory_forget mode=delete` 清理；库回到 `memories=0`。

### 17.9 P0.6：自动自省会话（2026-12-02）

用户明确：“开新会话，让 agent 自己翻记忆、合并重复、设核心。这部分是我之前自己加的，我觉得很必要。”

实现：`lib/auto-review.js`

| 项 | 做法 |
| --- | --- |
| 触发 | 每 5 分钟检查一次；进入 `23:40–00:20` 时间窗且今天未跑 → 开一次 |
| 开会话 | `ctx.get('sessionController').create({ cwd?, agentPreset? })` |
| 投递 | `controller.prompt(request, signal)` —— **必须显式传 AbortSignal** |
| 内容 | 四类候选（dim / duplicates / coreCandidates / suspicious）+ 规则 + 工具名 |
| 防递归 | 自省会话 id 记入 `ignoredSessions`，`agent/turn-stopping` 捕获时跳过 |
| 幂等 | `meta.last_auto_review_date` 保证每天一次 |
| 门槛 | 候选少于 `notifyThreshold`（默认 5）就不开 |
| 失败 | 拿不到 `sessionController` / create / prompt 失败 → 只记日志 |

与确定性维护的分工：

- `maint.js`：归档/去重/备份，纯 SQL，毫秒级，不调模型。
- `auto-review.js`：需要判断“是不是同一件事”“哪条值得设核心”，必须模型参与。

验证：

- 单测覆盖时间窗跨午夜、当天只跑一次、提示词内容、候选不足不开、开会话并投递、拿不到 controller 安静失败。
- **真实自省会话已经跑通（2026-12-02 19:29）**：`memory_maintain({ force:true, reviewNow:true })` → `autoReview.ok=true`，sessionId `session-a8e2341e-...`；随后 agent 真的调了 `memory_review`，把 7 条 `coreCandidates` 全部设为核心（库内 `core=7`）。

### 17.10 P0.7：Config schema + 手动自省 + 导出（2026-12-02）

用户要求补三件：

1. **`memory_maintain({ reviewNow:true })`** —— 不等时间窗，立即开一个自省会话。已验证（见 §17.9）。
2. **Config schema** —— `lib/config-schema.js` + `lib/schemastery.js`。
   - schemastery 从 profile 的 `node_modules` 探测（插件是 link 目录，模块解析走不到 profile）；
   - `Config` 已导出，`cordis_inspect_query Config.listConfigs` 状态从 `absent` 变为 `schema`；
   - 不声明 `volatile`：本插件在 apply 时快照配置，标 volatile 会“改了但不生效”，不如统一走“改配置 → 重建插件”。
3. **`memory_export`** —— `lib/export.js`，支持 JSONL / Markdown，按 scope 过滤，可选归档，只读不写库。

踩坑：

- `sessionController.prompt(request)` 少了第二个参数 `signal`，报 `Cannot read properties of undefined (reading 'throwIfAborted')`。已修：传 `AbortSignal.timeout(10min)`。
- 本插件的 `prompt` 调用必须给 `AbortSignal`，不是可选的。

验证：

- 9/9 工具注册（新增 `memory_export`）。
- Config schema 已被宿主识别（`status: schema`）。
- 真实导出与真实自省均已验证；测试数据已删除。

### 17.11 P0.8：近似重复修复 + 孤儿节点清理（2026-12-02）

验证自省时发现两个真问题：

1. **近似重复漏判**：原来用“归一化后前 40 字完全相等”分组。文本短于 40 字时等于整串比较，
   两条只差最后一个字的记忆会被分到不同组（实测“内容一 / 内容二”三组全部漏掉，`duplicates=0`）。
   - 修法：`findDuplicateGroups()` —— 先用归一化文本前 12 字做桶，桶内用 bigram Dice 相似度（≥0.85）聚类；
     桶超过 120 条时只比前 120 条，避免 O(n²)。
   - 实测：写入“不要用 npm / 不要用 yarn”两条，`memory_review` 正确返回 1 组 duplicates。
2. **删记忆后留下孤儿节点**：`memory_forget mode=delete` 只删 memories 和 edges，nodes/aliases 留了下来
   （实测 15 条测试记忆删掉后还剩 16 个节点）。
   - 修法：`pruneOrphanNodes()`，删除“没有任何边引用”的节点 + 指向已删节点的别名；
     每次 `maintain()` 都顺手跑。
   - 实测：`memory_maintain` 一次清掉 16 个节点 + 16 个别名。

验证：

- 47/47 单测通过（新增 `duplicates.test.mjs` 4 条 + `prune.test.mjs` 3 条）。
- 真实工具链：`memory_write` ×2 → `memory_review` 认出 1 组重复 → `memory_export` 导出 2 条 → `memory_forget` 删除。
- 测试结束后库：`memories=0`、`nodes=0`、`edges=0`、`aliases=0`（仅保留 19 条测试删除快照）。

### 17.12 设置页（P2 → 已做）：鹰角风格「记忆库」（2026-12-02）

用户要求：“捷一下设置 ui 吧，风格可以参考鹰角网络的风格”。

实现：

| 半 | 文件 | 做什么 |
| --- | --- | --- |
| 宿主 | `lib/api.js` | `/dsh-memory/api/*` 六个端点，只接受回环；写操作要 `application/json` + 同源 |
| 客户端 | `client.js` | 注册 `settings.section`（id `dsh-memory`, order 17, 标签「记忆库」） |

端点：`state`（GET，检索/列表/筛选/统计）、`write`、`review`、`forget`、`maintain`、`export`。

视觉：切角面板（`clip-path`）、1px 细线、等宽大写小字标签、琥珀色指示条与描边、无圆角。
底色/正文/边框全部走主题 token（`--dsw-alias-*`），琥珀只做描边与指示，
文字色用 `color-mix(in oklab, amber, ink 58%)` 混合，保证明暗两套主题都能读。

UX 评审后改掉的真问题（由独立 subagent 评审得出）：

1. **假成功**：原来只看 fetch 是否 resolve 就打 ✓。现在按动作校验返回体：
   `skipped[].reason`、`applied[].error`、`autoReview.ok===false` 都算失败并回显原因。
2. **表单失败被清空**：现在只有写入成功才清空/收起，失败时保留正文。
3. **删除对每条都 `force:true`**：现在只有核心记忆才 force，且核心走单独的确认文案；
   删除改成就地确认条，不再用原生 `confirm`；删除按钮常态即 danger 色。
4. **三态不全**：空库/无匹配/出错分开；出错带「重试」按钮；导出回显路径与条数，维护回显归档/去重/耗时。
5. **浅色主题下琥珀当文字色读不清**：改 `--dm-amber-text` 混合色；归档卡片不再整卡降透明度。
6. **窄屏挤压**：≤900px 头部状态移到标题下方；≤720px 卡片换行、操作单独一行。

另外修了：`scopeMode=scope` 时才是真的“只看本工作区”；搜索 + 含归档会补回归档项；
`load()` 不再被 onChange 重复调用（每次筛选只发一个请求）。

验证：

- 60/60 单测（新增 `api.test.mjs` 8 条 + `client-contract.test.mjs` 3 条）。
- 真实槽位：`settings.section` occupants 里出现 `dsh-memory`（order 17, active）。
- 真实 HTTP：`state` 200；`scopeMode=scope` 返回 1 条（默认跨区返回 2 条）；
  核心记忆不带 force 归档 → `skipped:[{reason:'core'}]`。
- **视觉验证未完成**：本环境沙箱禁止启动浏览器（Edge 的 mojo 通道被拦），
  按 DSH 验收规范也不应另起浏览器或做 mock 页冒充验证，因此渲染效果未经目视确认。

### 17.13 P0 加固（2026-12-02 晚，版本 0.2.0）

针对“默认值/后台任务会自己出错”的四项做最小修复，不做功能扩张：

| # | 问题 | 修法 | 文件 |
| --- | --- | --- | --- |
| 1 | 设置页检索会 `boostRecall`，浏览即抬高 `recall_count` / `R` | `api.state` 显式传 `boostRecall:false` | `lib/api.js` |
| 2 | 备份只在“每日 R 扫描”分支里跑，关掉衰减就永不备份 | 备份移出衰减分支；`store.backup()` 同日幂等 | `lib/maint.js` |
| 3 | 自省 `create/prompt` 失败不落 `last_auto_review_date`，5 分钟后连开空会话 | 先写 `last_auto_review_attempt`，30 分钟内不重试（`force` 不受限） | `lib/auto-review.js` |
| 4 | 自动捕获固定 `summary`，敏感对话会跨工作区可读 | 新增 `capture.visibility`，默认 `secret`；手工 `memory_write` 仍默认 `summary` | `lib/capture.js`、`lib/config.js`、`lib/config-schema.js` |
| 5 | 设置页写入总是落到 `defaultScope`（global） | 写入带上当前筛选的工作区 scope | `client.js` |

顺手：`index.js` / `tools.js` / `locale/*` 的“8 个工具”改为 9；版本 0.1.0 → 0.2.0。

验证：`node --test --test-isolation=none test/*.test.mjs` **67/67 通过**（新增 4 条：UI 检索不涨 recall、关衰减仍备份、自省失败冷却、capture.visibility 可覆盖）。

未变：跨工作区“默认可读 summary”仍然保留（这是用户明确要的功能）；`capture.visibility=summary` 可恢复旧行为。
