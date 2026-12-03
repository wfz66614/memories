/**
 * 定时整理：每日 R 扫描归档、精确去重、容量保护、备份。
 *
 * 不调用模型，全部是确定性操作；重复跑不会产生额外变化。
 */
import path from 'node:path';
import { syncMemoryIndex } from './review.js';
import { retrievability } from './engine.js';

function nowMs() {
  return Date.now();
}

function dateKey(now = nowMs()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function moveEdges(store, fromId, toId) {
  const db = store.db;
  db.prepare('UPDATE OR IGNORE edges SET from_id = ? WHERE from_id = ?').run(String(toId), String(fromId));
  db.prepare('DELETE FROM edges WHERE from_id = ?').run(String(fromId));
}

function archiveRow(store, row, now) {
  store.db.prepare('UPDATE memories SET archived = 1, core = 0, core_since = NULL, archived_at = ? WHERE id = ?')
    .run(now, row.id);
  store.removeFts(row.id);
}

export function needsDaily(store, config, now = nowMs()) {
  const last = String(store.metaGet('last_decay_date', '') || '');
  if (last === dateKey(now)) return false;
  return new Date(now).getHours() >= Number(config.decay.hour ?? 4);
}

export function archiveByRetrievability(store, { below = 0.15, now = nowMs() } = {}) {
  const rows = store.db.prepare('SELECT * FROM memories WHERE archived = 0 AND core = 0').all();
  let archived = 0;
  for (const row of rows) {
    if (retrievability(row, now) < below) {
      archiveRow(store, row, now);
      archived += 1;
    }
  }
  return { scanned: rows.length, archived };
}

export function dedupeExact(store, { now = nowMs() } = {}) {
  const groups = store.db.prepare(`
    SELECT scope, text, COUNT(*) AS n
    FROM memories
    WHERE archived = 0
    GROUP BY scope, text
    HAVING COUNT(*) > 1
  `).all();
  let deduped = 0;
  for (const group of groups) {
    const rows = store.db.prepare('SELECT * FROM memories WHERE archived = 0 AND scope = ? AND text = ? ORDER BY created_at ASC, id ASC')
      .all(group.scope, group.text);
    if (rows.length < 2) continue;
    const keep = rows[0];
    let maxImportance = Number(keep.importance) || 40;
    for (const row of rows.slice(1)) {
      maxImportance = Math.max(maxImportance, Number(row.importance) || 0);
      moveEdges(store, row.id, keep.id);
      archiveRow(store, row, now);
      deduped += 1;
    }
    store.db.prepare('UPDATE memories SET importance = ?, last_seen_at = ? WHERE id = ?')
      .run(maxImportance, now, keep.id);
    syncMemoryIndex(store, keep.id);
  }
  return deduped;
}

export function enforceCapacity(store, maxActiveRecords, { now = nowMs() } = {}) {
  const max = Math.max(100, Number(maxActiveRecords) || 5000);
  const active = Number(store.db.prepare('SELECT COUNT(*) AS n FROM memories WHERE archived = 0').get()?.n || 0);
  if (active <= max) return { archived: 0, before: active, after: active };
  const target = Math.max(1, Math.floor(max * 0.9));
  const rows = store.db.prepare('SELECT * FROM memories WHERE archived = 0 AND core = 0').all();
  const ranked = rows.map((row) => ({ row, r: retrievability(row, now) }))
    .sort((a, b) => a.r - b.r || (Number(a.row.importance) || 0) - (Number(b.row.importance) || 0));
  let archived = 0;
  let remaining = active;
  for (const item of ranked) {
    if (remaining <= target) break;
    archiveRow(store, item.row, now);
    archived += 1;
    remaining -= 1;
  }
  return { archived, before: active, after: remaining };
}

/**
 * 清理孤儿节点：记忆被删除/合并后，nodes/aliases 可能留下无人引用的条目。
 * 只删“没有任何边引用”的节点，以及指向已删节点的别名。
 */
export function pruneOrphanNodes(store) {
  const db = store.db;
  const beforeNodes = Number(db.prepare('SELECT COUNT(*) AS n FROM nodes').get()?.n || 0);
  const beforeAliases = Number(db.prepare('SELECT COUNT(*) AS n FROM aliases').get()?.n || 0);
  db.prepare(`
    DELETE FROM nodes
    WHERE id NOT IN (SELECT from_id FROM edges UNION SELECT to_id FROM edges)
  `).run();
  db.prepare(`
    DELETE FROM aliases WHERE node_id NOT IN (SELECT id FROM nodes)
  `).run();
  const afterNodes = Number(db.prepare('SELECT COUNT(*) AS n FROM nodes').get()?.n || 0);
  const afterAliases = Number(db.prepare('SELECT COUNT(*) AS n FROM aliases').get()?.n || 0);
  return {
    nodes: beforeNodes - afterNodes,
    aliases: beforeAliases - afterAliases,
  };
}

/**
 * 跑一次维护。返回 Promise；并发调用会排队。
 */
export function maintain(store, config = {}, {
  force = false,
  dedupe = true,
  now = nowMs(),
  logger = () => {},
} = {}) {
  return store.serialize(() => {
    const started = nowMs();
    let daily = false;
    let scanned = 0;
    let archived = 0;
    let backup = null;

    // 备份与衰减解耦：即使关掉每日 R 扫描，也要保证每天有一份备份。
    // store.backup() 按日期命名且同日幂等，重复调用只多一次 stat。
    if (config.backup?.enabled !== false) {
      try { backup = store.backup(now); } catch (error) { logger(`备份失败：${error?.message ?? error}`); }
    }

    if (config.decay?.enabled !== false && (force || needsDaily(store, config, now))) {
      const result = archiveByRetrievability(store, { below: Number(config.decay?.archiveBelow ?? 0.15), now });
      scanned = result.scanned;
      archived = result.archived;
      store.metaSet('last_decay_date', dateKey(now));
      daily = true;
      logger(`每日扫描：归档 ${archived}/${scanned}`);
    }

    const deduped = (config.dedupe?.exact !== false && dedupe) ? dedupeExact(store, { now }) : 0;
    const capacity = enforceCapacity(store, config.maxActiveRecords, { now });
    const pruned = pruneOrphanNodes(store);
    store.metaSet('last_maintain_at', now);

    const result = {
      ok: true,
      daily,
      scanned,
      archived,
      deduped,
      capacity,
      pruned,
      durationMs: nowMs() - started,
    };
    if (backup) result.backup = path.basename(backup);
    logger(`维护完成：扫描 ${scanned}，归档 ${archived}，去重 ${deduped}，容量 ${capacity.archived}，清理节点 ${pruned.nodes}，耗时 ${result.durationMs}ms`);
    return result;
  });
}
