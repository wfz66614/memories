/**
 * 导出：把记忆库写成用户可读的 JSONL / Markdown。
 *
 * 只读：不修改记忆库，只往 exports/ 写文件。
 */
import fs from 'node:fs';
import path from 'node:path';

function stamp(now = Date.now()) {
  const d = new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function safeJson(text, fallback) {
  try { return JSON.parse(text); } catch { return fallback; }
}

function rowToRecord(row) {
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
    archived: Boolean(row.archived),
    archived_at: row.archived_at,
  };
}

function dateOnly(ms) {
  if (!ms) return '????-??-??';
  const d = new Date(Number(ms));
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function renderMarkdown(records, { exportedAt }) {
  const lines = [];
  lines.push('# 记忆导出');
  lines.push('');
  lines.push(`- 导出时间：${new Date(exportedAt).toLocaleString('sv-SE')}`);
  lines.push(`- 条数：${records.length}`);
  lines.push('');
  const groups = new Map();
  for (const record of records) {
    const key = record.scope || 'global';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  for (const [scope, items] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push(`## ${scope}`);
    lines.push('');
    for (const item of items) {
      const marks = [];
      if (item.core) marks.push('核心');
      if (item.archived) marks.push('已归档');
      if (item.visibility !== 'summary') marks.push(item.visibility);
      const suffix = marks.length ? `（${marks.join('，')}）` : '';
      lines.push(`- **${dateOnly(item.created_at)}**${suffix} ${String(item.text).replace(/\n/g, ' ')}`);
      if (item.detail) lines.push(`  - 细节：${String(item.detail).replace(/\n/g, ' ')}`);
      if (item.tags?.length) lines.push(`  - 标签：${item.tags.join(' / ')}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function exportMemories(store, config, {
  format = 'jsonl',
  scope = '',
  includeArchived = false,
  now = Date.now(),
  logger = () => {},
} = {}) {
  const where = [];
  const args = [];
  if (!includeArchived) where.push('archived = 0');
  if (scope) {
    where.push('scope = ?');
    args.push(scope);
  }
  const sql = `SELECT * FROM memories ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at ASC`;
  const rows = store.db.prepare(sql).all(...args);
  const records = rows.map(rowToRecord);

  const dir = path.join(store.dir, 'exports');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  const useMarkdown = String(format).toLowerCase() === 'markdown' || String(format).toLowerCase() === 'md';
  const ext = useMarkdown ? 'md' : 'jsonl';
  const file = path.join(dir, `memory-${stamp(now)}.${ext}`);

  let body;
  if (useMarkdown) {
    body = renderMarkdown(records, { exportedAt: now });
  } else {
    body = records.map((record) => JSON.stringify(record)).join('\n');
    if (body) body += '\n';
  }
  fs.writeFileSync(file, body, { encoding: 'utf8', mode: 0o600 });

  const bytes = Buffer.byteLength(body, 'utf8');
  logger(`导出 ${records.length} 条 → ${file}（${bytes} 字节）`);
  return { path: file, bytes, records: records.length };
}
