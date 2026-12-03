/**
 * SQLite 存储层：打开/迁移/备份/FTS 索引。
 *
 * 单写者：一个 DatabaseSync 连接 + 一条 promise 链串行化维护任务。
 * 工具调用是同步的，维护任务用 serialize() 排队，避免备份/重建与写入交错。
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const SCHEMA_VERSION = 1;

const SCHEMA = `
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
  said_by        TEXT NOT NULL DEFAULT 'unknown',
  created_at     INTEGER NOT NULL,
  last_seen_at   INTEGER NOT NULL,
  recall_count   INTEGER NOT NULL DEFAULT 0,
  last_recall_at INTEGER,
  core           INTEGER NOT NULL DEFAULT 0,
  core_since     INTEGER,
  archived       INTEGER NOT NULL DEFAULT 0,
  archived_at    INTEGER
);

CREATE INDEX IF NOT EXISTS idx_mem_scope    ON memories(scope);
CREATE INDEX IF NOT EXISTS idx_mem_archived ON memories(archived);
CREATE INDEX IF NOT EXISTS idx_mem_seen     ON memories(last_seen_at);
CREATE INDEX IF NOT EXISTS idx_mem_core     ON memories(core);
CREATE INDEX IF NOT EXISTS idx_mem_created  ON memories(created_at);

CREATE TABLE IF NOT EXISTS nodes (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'topic',
  importance  INTEGER NOT NULL DEFAULT 50,
  created_at  INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS edges (
  id          TEXT PRIMARY KEY,
  from_id     TEXT NOT NULL,
  to_id       TEXT NOT NULL,
  relation    TEXT NOT NULL,
  weight      REAL NOT NULL DEFAULT 1.0,
  confidence  REAL NOT NULL DEFAULT 1.0 CHECK (confidence BETWEEN 0 AND 1),
  source      TEXT NOT NULL DEFAULT 'manual',
  status      TEXT NOT NULL DEFAULT 'active',
  note        TEXT,
  evidence_id TEXT,
  created_at  INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_edge_from ON edges(from_id);
CREATE INDEX IF NOT EXISTS idx_edge_to   ON edges(to_id);
CREATE INDEX IF NOT EXISTS idx_edge_rel  ON edges(relation);

CREATE TABLE IF NOT EXISTS aliases (
  alias      TEXT PRIMARY KEY,
  node_id    TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 1.0,
  source     TEXT NOT NULL DEFAULT 'manual',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS deletions (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  memory_id TEXT NOT NULL,
  at        INTEGER NOT NULL,
  mode      TEXT NOT NULL,
  reason    TEXT,
  snapshot  TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS mem_fts USING fts5(
  memory_id UNINDEXED,
  title,
  text,
  tags,
  tokenize = 'trigram'
);
`;

function dateKey(now = Date.now()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function quoteSqlitePath(value) {
  return String(value).replace(/'/g, "''");
}

function safeJson(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

/**
 * @param {object} options
 * @param {string} options.dir 数据目录
 * @param {string} options.dbFile
 * @param {string} [options.backupDir]
 * @param {string} [options.deletionsFile]
 * @param {number} [options.backupRetain]
 * @param {Function} [options.logger]
 */
export function openStore(options = {}) {
  const {
    dir,
    dbFile,
    backupDir = path.join(dir, 'backups'),
    deletionsFile = path.join(dir, 'deletions.jsonl'),
    backupRetain = 14,
    logger = () => {},
  } = options;

  if (!dir || !dbFile) throw new Error('openStore 需要 dir 和 dbFile');

  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });

  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);

  const metaGetStmt = db.prepare('SELECT v FROM meta WHERE k = ?');
  const metaSetStmt = db.prepare('INSERT OR REPLACE INTO meta(k, v) VALUES (?, ?)');
  const ftsDeleteStmt = db.prepare('DELETE FROM mem_fts WHERE memory_id = ?');
  const ftsInsertStmt = db.prepare('INSERT INTO mem_fts(memory_id, title, text, tags) VALUES (?, ?, ?, ?)');

  function metaGet(key, fallback = null) {
    const row = metaGetStmt.get(String(key));
    if (!row) return fallback;
    return safeJson(row.v, row.v);
  }

  function metaSet(key, value) {
    metaSetStmt.run(String(key), typeof value === 'string' ? value : JSON.stringify(value));
  }

  const existingVersion = metaGet('schema_version', null);
  if (existingVersion === null) {
    metaSet('schema_version', String(SCHEMA_VERSION));
    metaSet('created_at', Date.now());
  } else if (Number(existingVersion) !== SCHEMA_VERSION) {
    throw new Error(`记忆库 schema 版本不兼容：期望 ${SCHEMA_VERSION}，实际 ${existingVersion}`);
  }

  function removeFts(id) {
    ftsDeleteStmt.run(String(id));
  }

  function indexMemory(row) {
    removeFts(row.id);
    if (Number(row.archived) === 1) return;
    ftsInsertStmt.run(
      String(row.id),
      String(row.title ?? ''),
      String(row.text ?? ''),
      String(row.tags ?? '[]'),
    );
  }

  function rebuildFts() {
    db.exec('DELETE FROM mem_fts');
    const rows = db.prepare('SELECT id, title, text, tags, archived FROM memories').all();
    let indexed = 0;
    for (const row of rows) {
      if (Number(row.archived) === 1) continue;
      ftsInsertStmt.run(
        String(row.id),
        String(row.title ?? ''),
        String(row.text ?? ''),
        String(row.tags ?? '[]'),
      );
      indexed += 1;
    }
    metaSet('fts_built_at', Date.now());
    return indexed;
  }

  let chain = Promise.resolve();
  function serialize(task) {
    const next = chain.then(task, task);
    chain = next.catch(() => {});
    return next;
  }

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  function backup(now = Date.now()) {
    const target = path.join(backupDir, `memory-${dateKey(now)}.db`);
    if (fs.existsSync(target)) return target;
    db.exec(`VACUUM INTO '${quoteSqlitePath(target)}'`);
    pruneBackups(backupRetain);
    return target;
  }

  function pruneBackups(retain = backupRetain) {
    let names = [];
    try { names = fs.readdirSync(backupDir); } catch { return 0; }
    const files = names
      .filter((name) => /^memory-\d{4}-\d{2}-\d{2}\.db$/.test(name))
      .sort();
    let removed = 0;
    while (files.length > retain) {
      const name = files.shift();
      try {
        fs.rmSync(path.join(backupDir, name), { force: true });
        removed += 1;
      } catch {}
    }
    return removed;
  }

  function appendDeletionJsonl(entry) {
    const line = `${JSON.stringify(entry)}\n`;
    try {
      fs.appendFileSync(deletionsFile, line, { encoding: 'utf8', mode: 0o600 });
      const text = fs.readFileSync(deletionsFile, 'utf8');
      const lines = text.split('\n').filter(Boolean);
      if (lines.length > 500) {
        fs.writeFileSync(deletionsFile, `${lines.slice(-500).join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
      }
    } catch (error) {
      logger('删除快照写入失败：', error?.message ?? error);
    }
  }

  function dbBytes() {
    try {
      let total = 0;
      for (const file of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) {
        try { total += fs.statSync(file).size; } catch {}
      }
      return total;
    } catch {
      return 0;
    }
  }

  const indexed = rebuildFts();
  logger(`打开库 ${dbFile}，FTS 建立 ${indexed} 条`);

  const store = {
    db,
    dir,
    dbFile,
    backupDir,
    deletionsFile,
    metaGet,
    metaSet,
    removeFts,
    indexMemory,
    rebuildFts,
    serialize,
    transaction,
    backup,
    pruneBackups,
    appendDeletionJsonl,
    dbBytes,
    close() {
      try { db.close(); } catch {}
    },
    get chain() { return chain; },
  };
  return store;
}
