/**
 * 导入：把导出的 JSONL / JSON 再喂回记忆库。
 *
 * 走 addMemory，所以“同 scope 同正文”会自动并到已有记录上（记为 deduped），
 * 不会在库里留下两条一模一样的话。
 */
import { addMemory } from './engine.js';

const MAX_RECORDS = 5000;

function parseJsonl(content) {
  const records = [];
  const badLines = [];
  content.split(/\r?\n/).forEach((line, index) => {
    const text = line.trim();
    if (!text) return;
    try {
      const value = JSON.parse(text);
      if (value && typeof value === 'object' && !Array.isArray(value)) records.push(value);
      else badLines.push(index + 1);
    } catch {
      badLines.push(index + 1);
    }
  });
  return { records, badLines };
}

function parseJson(content) {
  const value = JSON.parse(content);
  if (Array.isArray(value)) return { records: value, badLines: [] };
  for (const key of ['items', 'memories', 'records']) {
    if (Array.isArray(value?.[key])) return { records: value[key], badLines: [] };
  }
  // 单条记录也认：{"text": "..."} 这种手写的 JSON 不该被拒。
  if (value && typeof value === 'object' && typeof (value.text ?? value.content) === 'string') {
    return { records: [value], badLines: [] };
  }
  throw Object.assign(new Error('JSON 里没有可导入的数组'), { code: 'BAD_JSON' });
}

export function importMemories(store, {
  content = '', format = 'jsonl', scope = '', now = Date.now(), logger = () => {},
} = {}) {
  const text = String(content ?? '');
  if (!text.trim()) throw Object.assign(new Error('导入内容为空'), { code: 'EMPTY' });

  let parsed;
  if (String(format).toLowerCase() === 'json') {
    parsed = parseJson(text);
  } else if (String(format).toLowerCase() === 'auto') {
    parsed = text.trimStart().startsWith('[') || text.trimStart().startsWith('{')
      ? parseJson(text)
      : parseJsonl(text);
  } else {
    parsed = parseJsonl(text);
  }

  const records = parsed.records.slice(0, MAX_RECORDS);
  let imported = 0;
  let deduped = 0;
  let skipped = 0;
  const errors = [];

  for (const record of records) {
    const body = String(record?.text ?? record?.content ?? '').trim();
    if (!body) { skipped += 1; continue; }
    try {
      const result = addMemory(store, {
        text: body,
        title: record.title,
        detail: record.detail,
        tags: record.tags,
        importance: record.importance,
        emotional: record.emotional,
        visibility: record.visibility,
        scope: String(record.scope || scope || '').trim() || undefined,
        source: 'import',
        speaker: record.speaker,
        saidBy: record.said_by,
        now,
      });
      if (result.deduped) deduped += 1;
      else imported += 1;
    } catch (error) {
      skipped += 1;
      if (errors.length < 5) errors.push(String(error?.message ?? error));
    }
  }

  const summary = {
    records: records.length,
    imported,
    deduped,
    skipped,
    badLines: parsed.badLines.slice(0, 20),
    badLineCount: parsed.badLines.length,
    truncated: parsed.records.length > MAX_RECORDS,
    errors,
  };
  logger(`导入：新增 ${imported} · 合并 ${deduped} · 跳过 ${skipped}`);
  return summary;
}
