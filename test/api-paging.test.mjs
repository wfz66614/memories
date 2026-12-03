import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTempStore, ageMemory } from './helpers.mjs';
import { normalizeConfig } from '../lib/config.js';
import { createApiHandlers } from '../lib/api.js';
import { importMemories } from '../lib/import.js';
import { exportMemories } from '../lib/export.js';
import fs from 'node:fs';

function setup() {
  const t = makeTempStore();
  const config = normalizeConfig({});
  const api = createApiHandlers({ store: t.store, config, log: () => {} });
  return { t, api };
}

test('分页：state 回传 total / hasMore / offset，翻页不重复', () => {
  const { t, api } = setup();
  try {
    for (let i = 0; i < 12; i += 1) api.write({ text: `第 ${i} 条记录` });

    const first = api.state({ limit: '5' });
    assert.equal(first.total, 12);
    assert.equal(first.items.length, 5);
    assert.equal(first.hasMore, true);
    assert.equal(first.offset, 0);
    assert.equal(first.limit, 5);

    const second = api.state({ limit: '5', offset: '5' });
    assert.equal(second.items.length, 5);
    assert.equal(second.offset, 5);
    assert.equal(second.hasMore, true);

    const third = api.state({ limit: '5', offset: '10' });
    assert.equal(third.items.length, 2);
    assert.equal(third.hasMore, false);

    const seen = new Set([...first.items, ...second.items, ...third.items].map((x) => x.id));
    assert.equal(seen.size, 12, '三页拼起来不能重复也不能漏');
  } finally {
    t.cleanup();
  }
});

test('分页：超过 20 条时 detail 仍然完整（getMemories 单次上限 20）', () => {
  const { t, api } = setup();
  try {
    for (let i = 0; i < 25; i += 1) {
      api.write({ text: `带细节的记录 ${i}`, detail: `细节 ${i}` });
    }
    const page = api.state({ limit: '50' });
    assert.equal(page.items.length, 25);
    for (const item of page.items) {
      assert.ok(item.detail.startsWith('细节'), `${item.id} 的 detail 丢了`);
    }
  } finally {
    t.cleanup();
  }
});

test('排序：importance 降序、created 升序', () => {
  const { t, api } = setup();
  try {
    api.write({ text: '低重要度', importance: 10 });
    api.write({ text: '高重要度', importance: 90 });
    api.write({ text: '中等重要度', importance: 50 });

    const byImp = api.state({ sort: 'importance' });
    assert.deepEqual(byImp.items.map((x) => x.importance), [90, 50, 10]);

    const byOldest = api.state({ sort: 'oldest' });
    assert.equal(byOldest.items[0].text, '低重要度');

    const bogus = api.state({ sort: 'DROP TABLE' });
    assert.equal(bogus.sort, 'recent', '未知排序必须回落到 recent');
  } finally {
    t.cleanup();
  }
});

test('档位筛选：band=dim 只留快忘的，total 跟着变', () => {
  const { t, api } = setup();
  try {
    const fresh = api.write({ text: '昨天刚记的', importance: 90 }).id;
    const old = api.write({ text: '很久以前的一条', importance: 20 }).id;
    ageMemory(t.store, old, 900);
    assert.ok(fresh);

    const dim = api.state({ band: 'dim' });
    assert.equal(dim.band, 'dim');
    assert.equal(dim.items.length, 1);
    assert.equal(dim.items[0].id, old);
    assert.equal(dim.total, 1);
    assert.equal(dim.hasMore, false);

    const all = api.state({});
    assert.equal(all.items.length, 2);
  } finally {
    t.cleanup();
  }
});

test('导入：JSONL 能还原，重复正文记为 deduped', () => {
  const { t } = setup();
  try {
    const payload = [
      { text: '导入的第一条', tags: ['导入'], importance: 70 },
      { text: '导入的第二条', detail: '细节在这儿', scope: 'project:imp' },
    ].map((x) => JSON.stringify(x)).join('\n');

    const first = importMemories(t.store, { content: payload, format: 'jsonl' });
    assert.equal(first.imported, 2);
    assert.equal(first.skipped, 0);
    const row = t.store.db.prepare('SELECT * FROM memories WHERE text = ?').get('导入的第一条');
    assert.equal(row.importance, 70);
    assert.deepEqual(JSON.parse(row.tags), ['导入']);

    const again = importMemories(t.store, { content: payload, format: 'jsonl' });
    assert.equal(again.imported, 0);
    assert.equal(again.deduped, 2);
  } finally {
    t.cleanup();
  }
});

test('导入：坏行跳过不炸，空内容报错', () => {
  const { t } = setup();
  try {
    const content = `${JSON.stringify({ text: '好的那条' })}\n{{{ 不是 JSON\n`;
    const result = importMemories(t.store, { content, format: 'jsonl' });
    assert.equal(result.imported, 1);
    assert.equal(result.badLineCount, 1);
    assert.equal(result.badLines.length, 1);

    assert.throws(() => importMemories(t.store, { content: '   ', format: 'jsonl' }), /导入内容为空/);
  } finally {
    t.cleanup();
  }
});

test('导入：导出再导入能闭环（同库不重复）', () => {
  const { t } = setup();
  try {
    const config = normalizeConfig({});
    importMemories(t.store, { content: JSON.stringify({ text: '闭环记忆 A' }), format: 'json' });
    importMemories(t.store, { content: JSON.stringify({ text: '闭环记忆 B' }), format: 'json' });
    const out = exportMemories(t.store, config, { format: 'jsonl' });
    const content = fs.readFileSync(out.path, 'utf8');

    const again = importMemories(t.store, { content, format: 'jsonl' });
    assert.equal(again.imported, 0);
    assert.equal(again.deduped, 2);
    const count = t.store.db.prepare('SELECT COUNT(*) AS n FROM memories').get().n;
    assert.equal(count, 2);
  } finally {
    t.cleanup();
  }
});

test('导入接口：走 HTTP handler 也能用', () => {
  const { t, api } = setup();
  try {
    const result = api.importData({ content: '{"text":"从接口进来的"}\n', format: 'jsonl' });
    assert.equal(result.ok, true);
    assert.equal(result.imported, 1);
    assert.equal(api.state({}).items.length, 1);
  } finally {
    t.cleanup();
  }
});
