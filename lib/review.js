/**
 * 整理：自省候选、archive/unarchive/core/merge/edit、忘记（留快照）、核心上限。
 *
 * 所有写操作都同步 FTS；归档的记录从 FTS 移除，恢复时重建。
 */
import { retrievability } from './engine.js';

export const CORE_LIMIT = 30;

function nowMs() {
  return Date.now();
}

function short(text, max = 120) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function normalizeText(text) {
  return String(text ?? '').replace(/\s+/g, '').replace(/[，。；、？！,.;?!:："“”‘’（）()【】\[\]]/g, '');
}

/** 字符二元组（bigram）多重集，用于近似重复判定。 */
function bigrams(text) {
  const map = new Map();
  for (let i = 0; i + 1 < text.length; i += 1) {
    const gram = text.slice(i, i + 2);
    map.set(gram, (map.get(gram) || 0) + 1);
  }
  return map;
}

/** Dice 系数：对“只差最后一个字”这类改动比前缀比较稳。 */
function diceSimilarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  if (a.length < 2 || b.length < 2) return 0;
  const ga = bigrams(a);
  const gb = bigrams(b);
  let overlap = 0;
  for (const [gram, count] of ga) {
    const other = gb.get(gram);
    if (other) overlap += Math.min(count, other);
  }
  const total = (a.length - 1) + (b.length - 1);
  return total ? (2 * overlap) / total : 0;
}

/**
 * 找近似重复组。
 *
 * 早先用“归一化后前 40 字完全相同”分组，对短文本等于整串比较：
 * “……内容一”和“……内容二”最后一个字不同就分不到一组（实测漏判）。
 * 现在改成：先用前 12 字做桶，桶内用 bigram Dice 相似度（≥ 0.85）聚类。
 */
export function findDuplicateGroups(rows, { bucketChars = 12, threshold = 0.85, maxGroup = 6 } = {}) {
  const items = rows
    .map((row) => ({ row, norm: normalizeText(row.text) }))
    .filter((item) => item.norm.length > 0);
  if (items.length < 2) return [];

  const buckets = new Map();
  for (const item of items) {
    const key = item.norm.slice(0, Math.max(4, Math.min(16, bucketChars)));
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }

  const groups = [];
  const seen = new Set();
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;
    // 桶太大时只两两比较前 120 个，避免 O(n²) 失控
    const list = bucket.length > 120 ? bucket.slice(0, 120) : bucket;
    for (let i = 0; i < list.length; i += 1) {
      if (seen.has(list[i].row.id)) continue;
      const group = [list[i]];
      for (let j = i + 1; j < list.length; j += 1) {
        if (seen.has(list[j].row.id)) continue;
        if (diceSimilarity(list[i].norm, list[j].norm) >= threshold) group.push(list[j]);
      }
      if (group.length > 1) {
        for (const item of group) seen.add(item.row.id);
        groups.push(group.map((item) => ({
          id: item.row.id,
          text: short(item.row.text, 80),
          importance: Number(item.row.importance),
        })));
        if (groups.length >= maxGroup) break;
      }
    }
    if (groups.length >= maxGroup) break;
  }
  return groups;
}

export function syncMemoryIndex(store, id) {
  const row = store.db.prepare('SELECT * FROM memories WHERE id = ?').get(String(id));
  if (row) store.indexMemory(row);
  else store.removeFts(String(id));
}

function archiveMemory(store, id, now) {
  const row = store.db.prepare('SELECT * FROM memories WHERE id = ?').get(String(id));
  if (!row) return false;
  store.db.prepare('UPDATE memories SET archived = 1, core = 0, core_since = NULL, archived_at = ? WHERE id = ?')
    .run(now, String(id));
  store.removeFts(String(id));
  return true;
}

export function countCore(store) {
  return Number(store.db.prepare('SELECT COUNT(*) AS n FROM memories WHERE core = 1').get()?.n || 0);
}

export function listCore(store, limit = CORE_LIMIT) {
  return store.db.prepare('SELECT id, title, text, importance, scope FROM memories WHERE core = 1 ORDER BY core_since DESC LIMIT ?')
    .all(limit);
}

export function setCore(store, id, core, { now = nowMs(), limit = CORE_LIMIT } = {}) {
  const row = store.db.prepare('SELECT id, core FROM memories WHERE id = ?').get(String(id));
  if (!row) throw Object.assign(new Error('记忆不存在'), { code: 'NOT_FOUND' });
  if (core && !row.core) {
    const total = countCore(store);
    if (total >= limit) throw Object.assign(new Error(`核心记忆最多 ${limit} 条，已达上限`), { code: 'CORE_LIMIT' });
    store.db.prepare('UPDATE memories SET core = 1, core_since = ? WHERE id = ?').run(now, String(id));
  } else if (!core && row.core) {
    store.db.prepare('UPDATE memories SET core = 0, core_since = NULL WHERE id = ?').run(String(id));
  }
  return { id: String(id), core: Boolean(core), total: countCore(store), limit };
}

export function reviewCandidates(store, {
  limit = 12,
  dimBelow = 0.35,
  duplicatePrefix = 40,
  coreImportance = 70,
  coreMentions = 2,
  now = nowMs(),
} = {}) {
  const db = store.db;
  const rows = db.prepare('SELECT * FROM memories WHERE archived = 0').all();
  const dim = [];
  for (const row of rows) {
    const r = retrievability(row, now);
    if (!row.core && r < dimBelow) {
      dim.push({ id: row.id, text: short(row.text, 100), r: Math.round(r * 100) / 100, importance: Number(row.importance) });
    }
  }
  dim.sort((a, b) => a.r - b.r || a.importance - b.importance);

  const duplicates = findDuplicateGroups(rows, {
    bucketChars: Math.max(4, Math.min(16, Number(duplicatePrefix) || 12)),
    threshold: 0.85,
    maxGroup: 6,
  });

  const nameOf = new Map(db.prepare('SELECT id, name FROM nodes').all().map((x) => [x.id, x.name]));
  const suspicious = db.prepare("SELECT from_id, to_id, relation, confidence FROM edges WHERE relation NOT IN ('mentions','topic') AND confidence < 0.5 AND COALESCE(status,'active') = 'active' LIMIT 8")
    .all()
    .map((edge) => ({
      edge: `${nameOf.get(edge.from_id) || '?'} —${edge.relation}→ ${nameOf.get(edge.to_id) || '?'}`,
      confidence: Number(edge.confidence),
    }));

  const coreCandidates = db.prepare(`
    SELECT m.id, m.text, m.importance, COUNT(e.id) AS mentions
    FROM memories m
    JOIN edges e ON e.from_id = m.id AND e.relation = 'mentions'
    WHERE m.archived = 0 AND m.core = 0 AND m.importance >= ?
    GROUP BY m.id
    HAVING mentions >= ?
    ORDER BY m.importance DESC, mentions DESC
    LIMIT 10
  `).all(coreImportance, coreMentions).map((row) => ({
    id: row.id,
    text: short(row.text, 110),
    importance: Number(row.importance),
    mentions: Number(row.mentions),
  }));

  return {
    dim: dim.slice(0, Math.max(1, Number(limit) || 12)),
    duplicates,
    suspicious,
    coreCandidates,
    totals: {
      memories: rows.length,
      dim: dim.length,
      duplicates: duplicates.length,
      suspicious: suspicious.length,
      coreCandidates: coreCandidates.length,
    },
  };
}

function moveEdges(store, fromId, toId) {
  const db = store.db;
  db.prepare('UPDATE OR IGNORE edges SET from_id = ? WHERE from_id = ?').run(String(toId), String(fromId));
  db.prepare('DELETE FROM edges WHERE from_id = ?').run(String(fromId));
}

export function applyReview(store, operations = [], { maxOps = 20, now = nowMs(), logger = () => {} } = {}) {
  const db = store.db;
  const ops = (Array.isArray(operations) ? operations : []).slice(0, Math.max(1, Number(maxOps) || 20));
  const applied = [];

  for (const op of ops) {
    const kind = String(op?.op ?? '').trim();
    const id = String(op?.id ?? (Array.isArray(op?.ids) ? op.ids[0] : '') ?? '').trim();
    if (!kind || !id) continue;
    try {
      if (kind === 'archive') {
        if (!archiveMemory(store, id, now)) throw Object.assign(new Error('记忆不存在'), { code: 'NOT_FOUND' });
      } else if (kind === 'unarchive') {
        const row = db.prepare('SELECT id FROM memories WHERE id = ?').get(id);
        if (!row) throw Object.assign(new Error('记忆不存在'), { code: 'NOT_FOUND' });
        db.prepare('UPDATE memories SET archived = 0, archived_at = NULL, last_seen_at = ?, last_recall_at = ? WHERE id = ?')
          .run(now, now, id);
        syncMemoryIndex(store, id);
      } else if (kind === 'core') {
        setCore(store, id, true, { now });
      } else if (kind === 'un-core') {
        setCore(store, id, false, { now });
      } else if (kind === 'merge') {
        const target = db.prepare('SELECT * FROM memories WHERE id = ?').get(id);
        if (!target) throw Object.assign(new Error('目标记忆不存在'), { code: 'NOT_FOUND' });
        if (target.core) throw Object.assign(new Error('核心记忆不能作为被合并项'), { code: 'CORE_PROTECTED' });
        const extras = (Array.isArray(op.ids) ? op.ids : []).map(String).filter((x) => x && x !== id).slice(0, 19);
        let maxImportance = Number(target.importance) || 40;
        const details = [];
        for (const srcId of extras) {
          const src = db.prepare('SELECT * FROM memories WHERE id = ?').get(srcId);
          if (!src) continue;
          if (src.core) {
            applied.push({ op: kind, id, warning: `跳过核心记忆 ${srcId}` });
            continue;
          }
          details.push(String(src.text || '').slice(0, 200));
          maxImportance = Math.max(maxImportance, Number(src.importance) || 0);
          moveEdges(store, srcId, id);
          archiveMemory(store, srcId, now);
        }
        if (details.length) {
          db.prepare('UPDATE memories SET detail = COALESCE(detail, \'\') || ?, importance = ?, last_seen_at = ? WHERE id = ?')
            .run(`\n${details.join('\n')}`, maxImportance, now, id);
          syncMemoryIndex(store, id);
        }
      } else if (kind === 'edit') {
        const text = String(op.text ?? '').trim();
        if (!text) throw Object.assign(new Error('text 不能为空'), { code: 'EMPTY_TEXT' });
        const title = String(op.title ?? '').trim().slice(0, 200) || text.slice(0, 40);
        const row = db.prepare('SELECT id FROM memories WHERE id = ?').get(id);
        if (!row) throw Object.assign(new Error('记忆不存在'), { code: 'NOT_FOUND' });
        db.prepare('UPDATE memories SET text = ?, title = ?, last_seen_at = ? WHERE id = ?')
          .run(text.slice(0, 4000), title, now, id);
        syncMemoryIndex(store, id);
      } else {
        throw Object.assign(new Error(`未知 op：${kind}`), { code: 'UNKNOWN_OP' });
      }
      applied.push({ op: kind, id });
    } catch (error) {
      applied.push({ op: kind, id, error: String(error?.message ?? error), code: error?.code });
    }
  }

  if (applied.some((item) => item.error)) {
    logger(`整理有 ${applied.filter((item) => item.error).length} 条失败`);
  }
  return { applied };
}

export function forgetMemories(store, ids = [], {
  mode = 'archive',
  force = false,
  reason = '',
  now = nowMs(),
  logger = () => {},
} = {}) {
  const db = store.db;
  const list = (Array.isArray(ids) ? ids : [ids]).map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 20);
  const useDelete = String(mode) === 'delete';
  const forgotten = [];
  const skipped = [];
  const missing = [];

  for (const id of list) {
    const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id);
    if (!row) { missing.push(id); continue; }
    if (row.core && !force) {
      skipped.push({ id, reason: 'core', text: short(row.text, 60) });
      continue;
    }
    try {
      if (useDelete) {
        const snapshot = JSON.stringify(row);
        db.prepare('INSERT INTO deletions (memory_id, at, mode, reason, snapshot) VALUES (?, ?, ?, ?, ?)')
          .run(id, now, 'delete', String(reason || '').slice(0, 200), snapshot);
        db.prepare('DELETE FROM edges WHERE from_id = ? OR to_id = ?').run(id, id);
        db.prepare('DELETE FROM memories WHERE id = ?').run(id);
        store.removeFts(id);
        store.appendDeletionJsonl({ memory_id: id, at: now, mode: 'delete', reason: String(reason || ''), snapshot: JSON.parse(snapshot) });
      } else {
        db.prepare('UPDATE memories SET archived = 1, core = 0, core_since = NULL, archived_at = ? WHERE id = ?').run(now, id);
        store.removeFts(id);
        store.appendDeletionJsonl({ memory_id: id, at: now, mode: 'archive', reason: String(reason || ''), snapshot: { id, text: row.text, scope: row.scope } });
      }
      forgotten.push({ id, mode: useDelete ? 'delete' : 'archive', text: short(row.text, 80), scope: row.scope });
    } catch (error) {
      skipped.push({ id, reason: String(error?.message ?? error) });
    }
  }

  // 只保留最近 500 条删除快照
  try {
    db.prepare('DELETE FROM deletions WHERE id NOT IN (SELECT id FROM deletions ORDER BY id DESC LIMIT 500)').run();
  } catch {}

  if (forgotten.length) logger(`忘记 ${forgotten.length} 条（${useDelete ? 'delete' : 'archive'}）`);
  return { forgotten, skipped, missing };
}
