# dsh-three-drop-of-water-memory

给 DSH Agent 的**本地长期记忆层**：跨会话的事实、偏好、决策与关系，按需检索、按 R 衰减、按 scope 隔离。

不是聊天记录搜索，也不替代 `AGENTS.md` / skills / 会话日志：

- 日志记「发生过什么」（逐字、完整、贵）；
- 文档 / `AGENTS.md` 记「规定是什么」（常驻上下文）；
- skills 记「怎么做」（程序性知识）；
- **dsh-three-drop-of-water-memory 记「已经确认过的事实」**（按需检索、会遗忘、可整理）。

## 安装

要求：DSH `0.2.2-rc.3` 或更高；Node 24（DSH 桌面版自带）。

**从源码链接（开发时用这个）**

```bash
git clone https://github.com/wfz66614/memories.git
```

在 `~/.dsh/profiles/<profile>/package.json` 的 `dependencies` 里加一行，指向 clone 下来的绝对路径：

```json
"dsh-three-drop-of-water-memory": "link:/absolute/path/to/memories"
```

然后在该 profile 目录跑 `pnpm install`，重启 DSH。

**通过插件管理器**

Plugins → Add plugin → 选择插件目录，安装后新开会话即可使用。

装好后 `memory_stats` 应返回 0 条——插件以空库启动，没有导入器。

## 设置页（记忆库）

刷新一次页面后，设置面板左侧会多一项「记忆库」，就在「插件」下面。

这一页能做：

- 检索（关键词，空 = 列最近，命中词高亮，带命中理由与评分）、按工作区 / 记忆强度筛选、
  按最近活跃 / 创建时间 / 重要度 / 最久未看排序、看已归档、翻页（`n / 总数` + 加载更多）；
- 新建一条记忆（正文 / 标题 / 细节 / 标签 / 实体 / 重要度 / 可见性 / 目标工作区，
  `Ctrl+Enter` 提交，`Esc` 关闭）；
- 每条显示当前 R 值与档位（清晰 / 模糊 / 快忘），以及细节行；
- 对单条做：设为核心、取消核心、归档、恢复、删除（删除会二次确认）；
- 多选批量归档；
- 底部：立即维护、立即自省、导出 JSONL、导出 Markdown（两者都能再导入回来）；
- 顶部：记录数 / 活跃 / 核心 / 归档 / 实体 / 关系；右上角显示上次自省与上次维护时间。

`GET /state` 支持 `q`、`scope`、`scopeMode`、`archived`、`sort`、`band`、`minImportance`、
`limit`、`offset`，回传 `total / offset / limit / hasMore`；`POST /import` 接受导出的
JSONL / JSON 原文。

接口在 `/dsh-three-drop-of-water-memory/api/*`，只接受本机回环请求；写操作要求 `application/json`，并要求同源。

## 9 个工具

| 工具 | 用途 |
| --- | --- |
| `memory_write` | 记住一条已确认的事实/偏好/约定 |
| `memory_search` | 检索；空 `query` 时列出当前 scope 最近记忆；默认跨工作区 |
| `memory_get` | 按 id 取完整正文 |
| `memory_forget` | 归档（可恢复）或删除（留快照）；核心需 `force` |
| `memory_review` | 返回自省候选，或执行 archive/unarchive/core/un-core/merge/edit |
| `memory_link` | 在实体之间连边（人—项目—话题） |
| `memory_maintain` | 立即跑维护；`reviewNow=true` 额外开一个自省会话 |
| `memory_stats` | 数量、scope 分布、DB 大小、上次维护、上次自省 |
| `memory_export` | 导出 JSONL / Markdown 到 `exports/`，只读不改库 |

## 最小用法

```text
用户：记住，这个项目用 pnpm，不要用 npm。
Agent → memory_write({
  text: "这个项目用 pnpm，不要用 npm。",
  tags: ["约定","tooling"],
  entities: ["pnpm"],
  importance: 80,
  scope: "project:my-project"
})

用户：我们之前说包管理器用什么？
Agent → memory_search({ query: "pnpm 包管理器 约定", allScopes: true })
```

`query` 请传 **2~6 个关键词**，空格分隔；不要传整句。中文 3 字及以上走 FTS5 trigram，1~2 字走 LIKE。

## 记忆整理（R-only）

- **R** 是唯一遗忘判据：importance、情绪、回忆次数、最近一次回忆/创建时间决定可提取度。
- 默认 `decay.archiveBelow = 0.15`：R 低于 0.15 时归档（可恢复），与搜索过滤同源——搜不到才归档。
- `core` 记忆免疫；最多 30 条。
- `memory_review` 的候选：
  - `dim`：R < 0.35，快模糊；
  - `duplicates`：近似重复（归一化后先按前 12 字分桶，再用 bigram Dice ≥ 0.85 聚类）；
  - `suspicious`：confidence < 0.5 的关系；
  - `coreCandidates`：重要度高且被多次提及。
- 定时维护默认每 30 分钟跑一次；每日 4 点后做一次 R 扫描（每天一次）；**备份独立于衰减开关**——即使 `decay.enabled=false`，每天仍会生成一份当日备份；删除/合并前不额外备份，但删除有快照。
- 每次维护还会顺手清理“没有任何边引用”的孤儿节点/别名。

## 自动自省（夜间整理）

默认开：每天在 `23:40–00:20` 之间随机时间点，**开一个隔离会话**，让 agent 自己翻记忆、合并重复、设核心。

- 候选不够（少于 5 条）就不开会话，避免空跑。
- 隔离会话**不参与记忆捕获**（避免整理时又产生新记忆）。
- 结果只落在记忆库里；不通知、不打扰当前对话。
- 你可以在会话列表里看到它（标题由会话本身决定）；`memory_stats` 的 `lastAutoReviewSession` 也会指向它。
- 它会消耗一次会话的 token（候选清单 + 工具调用）。嫌贵就 `autoReview.enabled=false`，只保留确定性的归档/去重。
- 想立即验证：`memory_maintain({ force: true, reviewNow: true })` 会不等时间窗、立刻开一个自省会话。

两类整理的分工：

| | 确定性维护（maint） | 自动自省（auto-review） |
| --- | --- | --- |
| 做什么 | R 扫描归档、精确去重、容量、备份 | 判断“是不是同一件事”、合并、设核心 |
| 频率 | 每 30 分钟检查，每日扫描一次 | 每天一次（时间窗内） |
| 调模型 | 否 | 是（开一个会话） |
| 耗时 | 毫秒级 | 一次会话 |

## 记忆怎么产生

四档捕获，默认全开：

| 档 | 做什么 | 默认 |
| --- | --- | --- |
| **L1 显式** | 用户说“记住/以后都用/别再”时，插件**直接写**，不靠模型 | 开 |
| **L2 策略** | system prompt 里 2~3 行“何时 search / 何时 write” | 开 |
| **L3 提醒** | 回合末发现像决策/偏好但模型没写，给下一轮注入一句提醒（**不替模型写**） | 开 |
| **L4 抽取** | 回合末用小模型抽 1~3 条，`source=auto`、低重要度 | 开 |

- L4 的提示词是**插件自己的一次独立模型调用**，不进入会话日志、你看不到；只会看到库里多了一条 `source=auto` 的记忆。
- L4 限频：每会话每小时最多 `extractMaxPerHour` 条（默认 20），只处理 ≥40 字的消息。
- **自动捕获默认写 `secret`**：L1/L4 产生的记忆不会跨工作区可见（同 scope 内检索不受影响）；想让它们也能跨区读，把 `capture.visibility` 改成 `summary`。手工 `memory_write` 仍默认 `summary`，跨区共享走这条“显式”路径。
- L3 有冷却：同一会话每 `nudgeCooldownTurns` 轮最多提醒一次，避免叨叨。
- 全部可在 `capture.*` 里单独关掉。

## 跨工作区记忆

- **默认可以检索到其他工作区的记忆**（`search.crossScope=true`）。
- 命中其他工作区时，结果带 `foreign: true` 和 `foreignHint: "来自另一个工作区：项目「xxx」"`；策略要求模型在回答里明确说出它来自哪个工作区。
- `secret` 记忆**永远不出原 scope**，即使 `allScopes=true`。
- 想只看本工作区：`allScopes: false`，或把 `search.crossScope` 关掉。

## 存储

```text
~/.dsh/dsh-three-drop-of-water-memory/<profile>/
  memory.db        SQLite（WAL）
  deletions.jsonl  删除快照（最近 500 条）
  backups/         每日 VACUUM INTO 备份（保留 14 天）
```

- 只写本地；只有 L4 抽取会调用**你自己的**模型（一次小请求），不向任何第三方发送数据。
- 按 `DSH_PROFILE` 分目录，多 profile 不串库。
- 卸载插件**不删除**数据目录；要清理由用户手动做。
- 卸载前建议先 `memory_stats` 看一眼数量，再决定是否备份。
- **插件以空库启动**：没有 `memory_import`，不读取 SurfCore 或其他应用的原始记忆；安装后 `memory_stats` 的 `memories` 应为 0。
- **导出**：`memory_export` 写 `exports/memory-YYYYMMDD-HHMMSS.{jsonl,md}`，不修改记忆库。

## 配置

在 `cordis.patch.yml` 的 `config` 里改，或在 Plugins → dsh-three-drop-of-water-memory 的配置面板改（会重启插件）。

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 总开关 |
| `dataDir` | `""` | 空 = `~/.dsh/dsh-three-drop-of-water-memory/<profile>`（旧 `~/.dsh/dsh-memory/<profile>` 存在时沿用旧路径） |
| `toolPrefix` | `memory` | 工具前缀 |
| `defaultScope` | `global` | 默认 scope |
| `defaultVisibility` | `summary` | secret / summary / public |
| `maxTextChars` | `2000` | 单条上限 |
| `maxActiveRecords` | `5000` | 活跃记录软上限 |
| `search.defaultLimit` | `8` | 默认返回条数 |
| `search.boostRecall` | `true` | 命中即回补 R |
| `search.crossScope` | `true` | 默认跨工作区可读 summary |
| `search.markForeign` | `true` | 跨区命中时带 foreign 标记 |
| `decay.enabled` | `true` | 每日扫描 |
| `decay.hour` | `4` | 几点后执行 |
| `decay.archiveBelow` | `0.15` | R 低于此值归档 |
| `backup.enabled` | `true` | 每日备份 |
| `backup.retain` | `14` | 保留天数 |
| `tools.readOnly` | `false` | 只读模式 |
| `promptPolicy.enabled` | `true` | 注册 2~3 行“何时 write/search + 跨区要明说来源”（不含记忆正文） |
| `capture.explicit` | `true` | L1：用户说“记住”时直接写 |
| `capture.nudge` | `true` | L3：回合末提醒 |
| `capture.extract` | `true` | L4：小模型自动抽取 |
| `capture.visibility` | `secret` | 自动捕获（L1/L4）的可见性；`secret` = 不出本工作区，改 `summary` 才跨区可读 |
| `capture.scopeMode` | `project` | L1/L4 写到哪：project / session / global |
| `capture.extractMaxPerHour` | `20` | L4 每会话每小时上限 |
| `capture.extractMinChars` | `40` | L4 只处理多长的消息 |
| `capture.nudgeCooldownTurns` | `3` | L3 冷却轮数 |
| `autoReview.enabled` | `true` | 夜间自动自省 |
| `autoReview.start` | `23:40` | 时间窗开始 |
| `autoReview.end` | `00:20` | 时间窗结束（可跨午夜） |
| `autoReview.maxOps` | `20` | 一次自省最多改几条 |
| `autoReview.notifyThreshold` | `5` | 候选少于多少就不开会话 |
| `autoReview.cwd` | `""` | 自省会话的工作目录；空 = 默认 |
| `autoReview.agentPreset` | `""` | 自省会话用哪个 preset；空 = 默认 |

> 配置面板已可用（Config schema 已导出）；改任意字段会重启插件，不需要手改 profile。

## 已知限制

- **L4 抽取会花模型 token**：每轮一条符合条件的消息就可能触发一次小请求；嫌贵就 `capture.extract=false`，靠 L1/L3。
- **L4 会产生错误记忆**：自动抽取是启发式，可能概括错；它标 `source=auto`、重要度低（20~60），用 `memory_review` 定期清。
- **L3 只是提醒，不是写入**：模型可以不理它。
- **不是语义搜索**：关键词 + 别名 + 关系扩展；同义词需要 `entities` / tags 或后续 alias。
- **记忆是线索不是证据**：会过时、会概括错；回答事实前先核对文件/日志。
- 中文 1~2 字查询走 LIKE，5k 行内可接受，更大库需要 FTS 方案升级。

## 验证

```bash
npm test
```

手动：新会话 `memory_write` → 重启 DSH → `memory_search` 仍能召回；`memory_forget mode:'archive'` 后默认搜不到；`memory_review` 返回候选。

改代码的流程、目录结构和几条必须守住的约定见 [CONTRIBUTING.md](../CONTRIBUTING.md)；数据模型与设计取舍见 [DESIGN.md](DESIGN.md)。
