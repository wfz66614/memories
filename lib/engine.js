/**
 * 记忆图引擎：写入、检索（FTS5 trigram + 2 字 LIKE + 关系扩展）、R 遗忘曲线。
 *
 * R 是唯一遗忘判据（不再维护 strength）：
 *   高 importance / 高情绪 / 多次回忆 → S 大 → 衰减慢；
 *   core → S ×3650，几乎不衰减。
 */
import crypto from 'node:crypto';

const CJK_RE = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
const FTS_MIN_CHARS = 3;

function nowMs() {
  return Date.now();
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function safeJson(text, fallback) {
  try { return JSON.parse(text); } catch { return fallback; }
}

function short(text, max = 240) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function canonicalName(name) {
  return String(name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeTags(tags) {
  if (Array.isArray(tags)) {
    return [...new Set(tags.map((x) => String(x ?? '').trim()).filter(Boolean))].slice(0, 8);
  }
  if (typeof tags === 'string' && tags.trim()) {
    return [...new Set(tags.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean))].slice(0, 8);
  }
  return [];
}

function uid(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function guessKind(name) {
  const s = String(name ?? '');
  if (/^\d{5,}$/.test(s)) return 'person';
  if (s.startsWith('group:') || s.startsWith('private:')) return 'group';
  if (s.startsWith('project:')) return 'project';
  return 'topic';
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function retrievability(row, now = nowMs()) {
  if (!row) return 0;
  const importance = Number(row.importance) || 40;
  let s0 = importance >= 85 ? 90 : importance >= 60 ? 30 : importance >= 30 ? 10 : 3;
  if (Math.abs(Number(row.emotional) || 0) > 0.6) s0 *= 1.8;
  const recalls = Number(row.recall_count) || 0;
  let s = s0 * (1 + 0.5 * recalls);
  if (row.core) s *= 3650;
  const last = Number(row.last_recall_at) || Number(row.created_at) || now;
  const days = Math.max(0, (now - last) / 86400000);
  return Math.pow(1 + days / Math.max(0.5, s), -0.6);
}

export function bandOf(r) {
  if (r >= 0.5) return 'clear';
  if (r >= 0.15) return 'fuzzy';
  return 'dim';
}

function visibilityAllows(row, scope, allScopes) {
  if (row.scope === scope) return true;
  if (row.visibility === 'public') return true;
  if (allScopes && row.visibility === 'summary') return true;
  return false;
}

function recordView(row, now = nowMs()) {
  return {
    id: row.id,
    title: row.title,
    text: row.text,
    detail: row.detail,
    importance: Number(row.importance),
    emotional: Number(row.emotional),
    tags: safeJson(row.tags, []),
    visibility: row.visibility,
    scope: row.scope,
    source: row.source,
    speaker: row.speaker || '',
    said_by: row.said_by || 'unknown',
    created_at: row.created_at,
    last_seen_at: row.last_seen_at,
    recall_count: Number(row.recall_count) || 0,
    last_recall_at: row.last_recall_at,
    core: Boolean(row.core),
    core_since: row.core_since,
    archived: Boolean(row.archived),
    archived_at: row.archived_at,
    retrievability: Math.round(retrievability(row, now) * 100) / 100,
    band: bandOf(retrievability(row, now)),
  };
}

function scopeLabel(scope) {
  const s = String(scope || 'global');
  if (s === 'global') return '全局';
  if (s.startsWith('project:')) return `项目「${s.slice(8)}」`;
  if (s.startsWith('session:')) return '本会话';
  return s;
}

function summaryView(row, { score = 0, reason = '', now = nowMs(), scope = '', markForeign = true } = {}) {
  const view = recordView(row, now);
  const foreign = Boolean(scope) && view.scope !== scope;
  const out = {
    id: view.id,
    title: view.title,
    text: short(view.text, 240),
    importance: view.importance,
    tags: view.tags,
    scope: view.scope,
    visibility: view.visibility,
    core: view.core,
    created_at: view.created_at,
    retrievability: view.retrievability,
    band: view.band,
    score: Math.round(score),
    reason,
    crossSession: foreign,
  };
  if (foreign && markForeign) {
    out.foreign = true;
    out.foreignHint = `来自另一个工作区：${scopeLabel(view.scope)}`;
  }
  return out;
}

export function upsertNode(store, name, kind = 'topic') {
  const db = store.db;
  const clean = String(name ?? '').trim();
  if (!clean) return null;
  const canonical = canonicalName(clean);
  const alias = db.prepare('SELECT node_id FROM aliases WHERE alias = ?').get(canonical);
  if (alias?.node_id) {
    const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(alias.node_id);
    if (node) {
      db.prepare('UPDATE nodes SET last_seen_at = ? WHERE id = ?').run(nowMs(), node.id);
      return node;
    }
  }
  const id = `${kind}:${crypto.createHash('sha1').update(canonical).digest('hex').slice(0, 10)}`;
  const found = db.prepare('SELECT * FROM nodes WHERE id = ?').get(id);
  if (found) {
    db.prepare('UPDATE nodes SET last_seen_at = ? WHERE id = ?').run(nowMs(), id);
    return found;
  }
  const at = nowMs();
  db.prepare('INSERT INTO nodes (id, name, kind, importance, created_at, last_seen_at) VALUES (?, ?, ?, 50, ?, ?)')
    .run(id, clean, kind, at, at);
  db.prepare('INSERT OR IGNORE INTO aliases (alias, node_id, confidence, source, created_at) VALUES (?, ?, 1.0, ?, ?)')
    .run(canonical, id, 'auto', at);
  return { id, name: clean, kind };
}

export function addEdge(store, fromName, toName, relation = 'related', options = {}) {
  const db = store.db;
  const a = upsertNode(store, fromName, guessKind(fromName));
  const b = upsertNode(store, toName, guessKind(toName));
  if (!a || !b) throw new Error('节点名不能为空');
  const at = options.now ?? nowMs();
  const confidence = clamp(Number(options.confidence) || 1, 0, 1);
  const source = String(options.source || 'manual');
  const note = options.note ? String(options.note).slice(0, 200) : null;
  const existing = db.prepare('SELECT id FROM edges WHERE from_id = ? AND to_id = ? AND relation = ?')
    .get(a.id, b.id, String(relation));
  if (existing) {
    db.prepare('UPDATE edges SET weight = weight + 0.2, last_seen_at = ?, confidence = MAX(confidence, ?), note = COALESCE(?, note) WHERE id = ?')
      .run(at, confidence, note, existing.id);
    return { edge: existing.id, from: a.id, to: b.id };
  }
  const id = uid('edge');
  db.prepare('INSERT INTO edges (id, from_id, to_id, relation, weight, confidence, source, status, note, created_at, last_seen_at) VALUES (?, ?, ?, ?, 1.0, ?, ?, \'active\', ?, ?, ?)')
    .run(id, a.id, b.id, String(relation), confidence, source, note, at, at);
  return { edge: id, from: a.id, to: b.id };
}

export function addAlias(store, alias, canonical, options = {}) {
  const db = store.db;
  const node = upsertNode(store, canonical, guessKind(canonical));
  if (!node) throw new Error('canonical 不能为空');
  const key = canonicalName(alias);
  if (!key) throw new Error('alias 不能为空');
  const occupied = db.prepare('SELECT node_id FROM aliases WHERE alias = ?').get(key);
  if (occupied && occupied.node_id !== node.id) {
    throw new Error(`别名「${alias}」已经指向另一个节点`);
  }
  db.prepare('INSERT OR REPLACE INTO aliases (alias, node_id, confidence, source, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(key, node.id, clamp(Number(options.confidence) || 1, 0, 1), String(options.source || 'manual'), nowMs());
  return { alias: key, node: node.id };
}

export function listAliases(store, limit = 200) {
  return store.db.prepare('SELECT alias, node_id, confidence, source FROM aliases ORDER BY created_at DESC LIMIT ?')
    .all(limit);
}

/** 写入一条记忆；同 scope 同正文视为重复，只刷新时间/重要度并补实体。 */
export function addMemory(store, input = {}) {
  const db = store.db;
  const body = String(input.text ?? '').trim();
  if (!body) throw Object.assign(new Error('text 不能为空'), { code: 'EMPTY_TEXT' });
  const at = input.now ?? nowMs();
  const scope = String(input.scope || 'global').trim() || 'global';
  const visibility = ['secret', 'summary', 'public'].includes(input.visibility) ? input.visibility : 'summary';
  const importance = clamp(Number(input.importance) || 40, 0, 100);
  const emotional = clamp(Number(input.emotional) || 0, 0, 1);
  const tags = normalizeTags(input.tags);
  const entities = (Array.isArray(input.entities) ? input.entities : [])
    .map((x) => String(x ?? '').trim())
    .filter(Boolean)
    .slice(0, 12);
  const source = String(input.source || 'tool').slice(0, 40);
  const saidBy = ['self', 'other', 'unknown'].includes(input.saidBy) ? input.saidBy : 'unknown';
  const speaker = input.speaker ? String(input.speaker).slice(0, 40) : null;
  const title = String(input.title || '').trim().slice(0, 200) || body.slice(0, 40);

  const existing = db.prepare('SELECT * FROM memories WHERE text = ? AND scope = ? AND archived = 0 ORDER BY created_at ASC LIMIT 1')
    .get(body, scope);
  if (existing) {
    db.prepare('UPDATE memories SET last_seen_at = ?, importance = MAX(importance, ?), tags = ?, visibility = ? WHERE id = ?')
      .run(at, importance, JSON.stringify(tags), visibility, existing.id);
    const updated = db.prepare('SELECT * FROM memories WHERE id = ?').get(existing.id);
    store.indexMemory(updated);
    const nodes = linkEntities(store, existing.id, entities, at);
    return { id: existing.id, deduped: true, entities: nodes };
  }

  const id = uid('mem');
  db.prepare(`INSERT INTO memories
    (id, title, text, detail, importance, emotional, tags, visibility, scope, source, speaker, said_by, created_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, title, body, String(input.detail || '').slice(0, 4000), importance, emotional,
      JSON.stringify(tags), visibility, scope, source, speaker, saidBy, at, at);
  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id);
  store.indexMemory(row);
  const nodes = linkEntities(store, id, entities, at);
  return { id, deduped: false, entities: nodes };
}

function linkEntities(store, memoryId, entities, at) {
  const db = store.db;
  const nodeIds = [];
  for (const name of entities) {
    const node = upsertNode(store, name, guessKind(name));
    if (!node) continue;
    if (!nodeIds.includes(node.id)) nodeIds.push(node.id);
    const existing = db.prepare("SELECT id FROM edges WHERE from_id = ? AND to_id = ? AND relation = 'mentions'")
      .get(memoryId, node.id);
    if (existing) {
      db.prepare('UPDATE edges SET weight = weight + 0.2, last_seen_at = ? WHERE id = ?').run(at, existing.id);
    } else {
      db.prepare('INSERT INTO edges (id, from_id, to_id, relation, weight, confidence, source, created_at, last_seen_at) VALUES (?, ?, ?, \'mentions\', 1.0, 1.0, \'auto\', ?, ?)')
        .run(uid('edge'), memoryId, node.id, at, at);
    }
  }
  return nodeIds;
}

export function boostRecall(store, ids = [], now = nowMs()) {
  if (!ids.length) return;
  const stmt = store.db.prepare('UPDATE memories SET recall_count = recall_count + 1, last_recall_at = ?, last_seen_at = ? WHERE id = ?');
  for (const id of ids) {
    try { stmt.run(now, now, String(id)); } catch {}
  }
}

export function getMemories(store, ids = [], { includeArchived = true, now = nowMs() } = {}) {
  const db = store.db;
  const list = (Array.isArray(ids) ? ids : [ids]).map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 20);
  if (!list.length) return { items: [], missing: [] };
  const mark = list.map(() => '?').join(',');
  const rows = db.prepare(`SELECT * FROM memories WHERE id IN (${mark}) ${includeArchived ? '' : 'AND archived = 0'}`).all(...list);
  const found = new Set(rows.map((row) => row.id));
  const items = rows.map((row) => {
    const view = recordView(row, now);
    const links = db.prepare(`
      SELECT e.relation AS relation, n.name AS name, n.kind AS kind, e.confidence AS confidence
      FROM edges e JOIN nodes n ON n.id = e.to_id
      WHERE e.from_id = ? AND e.relation NOT IN ('mentions','topic')
      ORDER BY e.confidence DESC, e.weight DESC LIMIT 20
    `).all(row.id);
    return { ...view, links };
  });
  return { items, missing: list.filter((id) => !found.has(id)) };
}

function buildListWhere({ scope, query, days, includeArchived, allScopes, now, coreOnly = false, visibility = '', minImportance = 0 }) {
  const where = [];
  const args = [];
  if (!includeArchived) where.push('archived = 0');
  if (coreOnly) where.push('core = 1');
  if (Number(minImportance) > 0) {
    where.push('importance >= ?');
    args.push(Number(minImportance));
  }
  if (visibility) {
    where.push('visibility = ?');
    args.push(String(visibility));
  }
  if (days > 0) {
    where.push('created_at >= ?');
    args.push(Number(now) - days * 86400000);
  }
  if (query) {
    const like = `%${escapeLike(query)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')");
    args.push(like, like, like);
  }
  // 跨工作区默认可读（用户要求）；secret 仍只留在原 scope。
  if (!allScopes) {
    where.push("(scope = ? OR visibility = 'public')");
    args.push(scope);
  } else {
    where.push("(scope = ? OR visibility IN ('public','summary'))");
    args.push(scope);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', args };
}

/** 排序白名单：只允许这几列，避免把用户输入拼进 SQL。 */
const SORTS = {
  recent: 'last_seen_at DESC, created_at DESC',
  created: 'created_at DESC',
  oldest: 'created_at ASC',
  importance: 'importance DESC, last_seen_at DESC',
  fading: 'created_at ASC',
};

export function listMemories(store, {
  scope = 'global', query = '', days = 0, limit = 20, offset = 0, includeArchived = false,
  allScopes = true, markForeign = true, now = nowMs(), sort = 'recent',
  coreOnly = false, visibility = '', minImportance = 0, band = '',
} = {}) {
  const cap = clamp(Number(limit) || 20, 1, 200);
  const skip = Math.max(0, Math.floor(Number(offset) || 0));
  const order = SORTS[String(sort)] || SORTS.recent;
  const { sql, args } = buildListWhere({ scope, query, days, includeArchived, allScopes, now, coreOnly, visibility, minImportance });

  // band 是算出来的（Ebbinghaus R），SQL 里给不出来，只能取一回再按档位筛。
  // 5000 行封顶：本地记忆库远超这个量级时，筛选结果会静默截断，所以一并回传 scanned。
  if (band) {
    const rows = store.db.prepare(`SELECT * FROM memories ${sql} ORDER BY ${order} LIMIT 5000`).all(...args);
    const kept = rows.filter((row) => bandOf(retrievability(row, now)) === band);
    const page = kept.slice(skip, skip + cap);
    return {
      count: page.length,
      total: kept.length,
      offset: skip,
      limit: cap,
      hasMore: skip + page.length < kept.length,
      scanned: rows.length,
      items: page.map((row) => summaryView(row, { now, scope, markForeign })),
    };
  }

  const total = Number(store.db.prepare(`SELECT COUNT(*) AS n FROM memories ${sql}`).get(...args)?.n || 0);
  const rows = store.db.prepare(`SELECT * FROM memories ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...args, cap, skip);
  return {
    count: rows.length,
    total,
    offset: skip,
    limit: cap,
    hasMore: skip + rows.length < total,
    items: rows.map((row) => summaryView(row, { now, scope, markForeign })),
  };
}

function ftsPhrase(term) {
  return `"${String(term).replace(/"/g, '""')}"`;
}

function ftsCandidates(store, term, limit = 200) {
  try {
    return store.db.prepare('SELECT memory_id AS id FROM mem_fts WHERE mem_fts MATCH ? LIMIT ?')
      .all(ftsPhrase(term), limit)
      .map((row) => row.id);
  } catch {
    return [];
  }
}

function likeCandidates(store, term, limit = 200) {
  const like = `%${escapeLike(term)}%`;
  return store.db.prepare("SELECT id FROM memories WHERE archived = 0 AND (title LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\') LIMIT ?")
    .all(like, like, like, limit)
    .map((row) => row.id);
}

/** 中文长句拆成 3 字窗口；短词原样。 */
function termVariants(term) {
  const s = String(term ?? '').trim();
  if (!s) return [];
  if (!CJK_RE.test(s) || s.length <= 8 || s.length < FTS_MIN_CHARS) return [s];
  const out = [];
  for (let i = 0; i + 3 <= s.length && out.length < 8; i += 1) out.push(s.slice(i, i + 3));
  return out.length ? out : [s];
}

function queryTerms(query) {
  const raw = String(query ?? '').trim();
  if (!raw) return [];
  return raw
    .split(/[\s，。；、？！,.;?!:：()（）\[\]【】"'“”‘’]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 6);
}

function nodeCandidates(store, term) {
  const db = store.db;
  const key = canonicalName(term);
  const ids = [];
  const alias = db.prepare('SELECT node_id FROM aliases WHERE alias = ?').get(key);
  if (alias?.node_id) ids.push(alias.node_id);
  const byName = db.prepare('SELECT id FROM nodes WHERE lower(name) = ?').get(key);
  if (byName?.id) ids.push(byName.id);
  const out = new Set();
  for (const nodeId of [...new Set(ids)]) {
    const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId);
    if (!node) continue;
    const mounted = db.prepare(`
      SELECT m.* FROM edges e JOIN memories m ON m.id = e.from_id
      WHERE e.to_id = ? AND e.relation IN ('mentions','topic') AND m.archived = 0
      ORDER BY m.importance DESC, m.last_seen_at DESC LIMIT 8
    `).all(nodeId);
    for (const row of mounted) out.add(row.id);
    const like = `%${escapeLike(node.name)}%`;
    const byText = db.prepare("SELECT id FROM memories WHERE archived = 0 AND (title LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\') LIMIT 8")
      .all(like, like);
    for (const row of byText) out.add(row.id);
  }
  return out;
}

function textHasTerm(row, term) {
  const body = `${row.title || ''} ${row.text || ''} ${row.tags || ''}`.toLowerCase();
  return body.includes(String(term).toLowerCase());
}

/**
 * 检索：关键词（FTS trigram / 2 字 LIKE）AND + 别名/节点关系扩展。
 * query 为空时退化为 listMemories。
 */
export function searchMemories(store, {
  query = '', scope = 'global', limit = 8, offset = 0, allScopes = true,
  boostRecall: shouldBoost = true, markForeign = true, now = nowMs(),
} = {}) {
  const cap = clamp(Number(limit) || 8, 1, 30);
  const skip = Math.max(0, Math.floor(Number(offset) || 0));
  const q = String(query ?? '').trim();
  if (!q) {
    return { total: 0, items: [], mode: 'list', ...listMemories(store, { scope, limit: cap, offset: skip, allScopes, markForeign, now }) };
  }

  const terms = queryTerms(q);
  if (!terms.length) {
    return { total: 0, items: [], mode: 'search' };
  }

  const reasons = new Map();
  const keywordIds = new Set();
  let first = true;

  for (const term of terms) {
    const variants = termVariants(term);
    const groupIds = new Set();
    for (const variant of variants) {
      for (const id of (variant.length >= FTS_MIN_CHARS ? ftsCandidates(store, variant) : likeCandidates(store, variant))) {
        groupIds.add(id);
      }
      // FTS 失败或短词时再用 LIKE 兜底
      for (const id of likeCandidates(store, variant)) groupIds.add(id);
    }
    if (!groupIds.size) {
      // 关键词组没命中：允许别名/节点命中作为这一组
      const nodes = nodeCandidates(store, term);
      if (!nodes.size) {
        keywordIds.clear();
        break;
      }
      for (const id of nodes) {
        groupIds.add(id);
        if (!reasons.has(id)) reasons.set(id, `关联「${term}」`);
      }
    } else {
      for (const id of groupIds) if (!reasons.has(id)) reasons.set(id, '命中关键词');
    }
    if (first) {
      for (const id of groupIds) keywordIds.add(id);
      first = false;
    } else {
      for (const id of [...keywordIds]) if (!groupIds.has(id)) keywordIds.delete(id);
    }
  }

  const candidates = new Set(keywordIds);
  // 补充节点/别名扩展的候选
  for (const term of terms) {
    for (const id of nodeCandidates(store, term)) {
      candidates.add(id);
      if (!reasons.has(id)) reasons.set(id, `关联「${term}」`);
    }
  }

  // 完全没有关键词命中时，用关系扩展/当前 scope 最近兜底
  if (!keywordIds.size) {
    candidates.clear();
    for (const term of terms) for (const id of nodeCandidates(store, term)) candidates.add(id);
  }

  let rows = [];
  if (candidates.size) {
    const ids = [...candidates].slice(0, 400);
    const mark = ids.map(() => '?').join(',');
    rows = store.db.prepare(`SELECT * FROM memories WHERE archived = 0 AND id IN (${mark})`).all(...ids);
  }
  if (!rows.length) {
    const list = listMemories(store, { scope, limit: cap, offset: skip, allScopes, markForeign, now });
    return {
      total: list.items.length,
      items: list.items.map((item) => ({ ...item, reason: item.reason || '本 scope 最近' })),
      mode: 'fallback',
      offset: skip,
      limit: cap,
      hasMore: Boolean(list.hasMore),
    };
  }

  const scored = [];
  for (const row of rows) {
    if (!visibilityAllows(row, scope, allScopes)) continue;
    const r = retrievability(row, now);
    const exact = terms.some((term) => textHasTerm(row, term));
    if (r < 0.15 && !row.core && !exact) continue;
    let score = 40 + (Number(row.importance) || 40) * 0.3 + r * 30;
    if (row.core) score += 6;
    if (row.scope === scope) score += 8;
    const reason = reasons.get(row.id) || '关联';
    if (reason.startsWith('关联')) score += 25;
    if (exact) score += 10;
    scored.push({ row, score, reason, r });
  }

  scored.sort((a, b) => b.score - a.score || b.r - a.r);
  const top = scored.slice(skip, skip + cap);
  const ids = top.map((x) => x.row.id);
  if (shouldBoost && ids.length) boostRecall(store, ids, now);

  return {
    total: scored.length,
    mode: 'search',
    offset: skip,
    limit: cap,
    hasMore: skip + top.length < scored.length,
    items: top.map(({ row, score, reason }) => summaryView(row, { score, reason, now, scope, markForeign })),
  };
}

export function stats(store, now = nowMs()) {
  const db = store.db;
  const one = (sql) => Number(db.prepare(sql).get()?.n || 0);
  const scopes = db.prepare('SELECT scope, COUNT(*) AS n FROM memories WHERE archived = 0 GROUP BY scope ORDER BY n DESC LIMIT 10').all();
  const oldest = db.prepare('SELECT created_at FROM memories WHERE archived = 0 ORDER BY created_at ASC LIMIT 1').get();
  const newest = db.prepare('SELECT created_at FROM memories WHERE archived = 0 ORDER BY created_at DESC LIMIT 1').get();
  const result = {
    counts: {
      memories: one('SELECT COUNT(*) AS n FROM memories'),
      active: one('SELECT COUNT(*) AS n FROM memories WHERE archived = 0'),
      archived: one('SELECT COUNT(*) AS n FROM memories WHERE archived = 1'),
      core: one('SELECT COUNT(*) AS n FROM memories WHERE core = 1'),
      nodes: one('SELECT COUNT(*) AS n FROM nodes'),
      edges: one('SELECT COUNT(*) AS n FROM edges'),
      aliases: one('SELECT COUNT(*) AS n FROM aliases'),
      deletions: one('SELECT COUNT(*) AS n FROM deletions'),
    },
    scopes: scopes.map((row) => ({ scope: row.scope, count: Number(row.n) })),
    dbBytes: store.dbBytes(),
  };
  if (oldest?.created_at != null) result.oldestAt = oldest.created_at;
  if (newest?.created_at != null) result.newestAt = newest.created_at;
  const lastMaintainAt = store.metaGet('last_maintain_at', null);
  if (lastMaintainAt != null) result.lastMaintainAt = lastMaintainAt;
  const lastDecayDate = store.metaGet('last_decay_date', null);
  if (lastDecayDate != null) result.lastDecayDate = lastDecayDate;
  const lastAutoReviewAt = store.metaGet('last_auto_review_at', null);
  if (lastAutoReviewAt != null) result.lastAutoReviewAt = lastAutoReviewAt;
  const lastAutoReviewSession = store.metaGet('last_auto_review_session', null);
  if (lastAutoReviewSession != null) result.lastAutoReviewSession = String(lastAutoReviewSession);
  return result;
}

export function formatRecallText(result, { maxChars = 1800 } = {}) {
  if (!result?.items?.length) return '';
  const lines = result.items.map((item) => {
    const tags = item.tags?.length ? `（${item.tags.slice(0, 3).join('/')}）` : '';
    const mark = item.band === 'fuzzy' ? '｜记不太清' : item.band === 'dim' ? '｜几乎想不起' : '';
    const core = item.core ? '｜核心记忆' : '';
    return `- ${short(item.text, 200)}${tags}${mark}${core}`;
  });
  return `【记忆检索】\n${lines.join('\n')}`.slice(0, maxChars);
}

export { canonicalName, nowMs, short };
