import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addMemory } from '../lib/engine.js';
import { maintain, needsDaily } from '../lib/maint.js';
import { makeTempStore, ageMemory } from './helpers.mjs';

function baseConfig(overrides = {}) {
  return {
    maxActiveRecords: 5000,
    decay: { enabled: true, hour: 0, archiveBelow: 0.15 },
    backup: { enabled: true, retain: 14 },
    dedupe: { exact: true },
    ...overrides,
  };
}

test('每日 R 扫描：归档低 R 的非核心记忆并生成备份', async () => {
  const t = makeTempStore();
  try {
    const old = addMemory(t.store, { text: '三百天前的低重要度记忆', importance: 30 });
    ageMemory(t.store, old.id, 300);
    const recent = addMemory(t.store, { text: '今天的重要记忆', importance: 80 });

    const result = await maintain(t.store, baseConfig(), { force: true, logger: () => {} });
    assert.equal(result.daily, true);
    assert.ok(result.archived >= 1);
    assert.equal(t.store.db.prepare('SELECT archived FROM memories WHERE id = ?').get(old.id).archived, 1);
    assert.equal(t.store.db.prepare('SELECT archived FROM memories WHERE id = ?').get(recent.id).archived, 0);
    assert.ok(result.backup);
    assert.ok(fs.existsSync(path.join(t.store.backupDir, result.backup)));
    assert.ok(t.store.metaGet('last_decay_date'));
  } finally {
    t.cleanup();
  }
});

test('同日不重复扫描；force 可重复', async () => {
  const t = makeTempStore();
  try {
    await maintain(t.store, baseConfig(), { force: true, logger: () => {} });
    assert.equal(needsDaily(t.store, baseConfig()), false);
    const second = await maintain(t.store, baseConfig(), { force: false, logger: () => {} });
    assert.equal(second.daily, false);
    const forced = await maintain(t.store, baseConfig(), { force: true, logger: () => {} });
    assert.equal(forced.daily, true);
  } finally {
    t.cleanup();
  }
});

test('关闭每日扫描也照样备份（备份不再依赖衰减）', async () => {
  const t = makeTempStore();
  try {
    addMemory(t.store, { text: '备份不该跟着衰减开关走' });
    const result = await maintain(t.store, baseConfig({
      decay: { enabled: false, hour: 0, archiveBelow: 0.15 },
    }), { logger: () => {} });
    assert.equal(result.daily, false);
    assert.ok(result.backup, '关闭 decay 时也应生成当日备份');
    assert.ok(fs.existsSync(path.join(t.store.backupDir, result.backup)));
  } finally {
    t.cleanup();
  }
});

test('精确去重：保留最早一条，其余归档，边移到保留项', async () => {
  const t = makeTempStore();
  try {
    const keep = addMemory(t.store, { text: '重复正文', scope: 'global', importance: 40 });
    // 绕过 addMemory 的自动去重，直接插一条重复
    const now = Date.now();
    t.store.db.prepare(`INSERT INTO memories
      (id, title, text, detail, importance, emotional, tags, visibility, scope, source, created_at, last_seen_at)
      VALUES (?, ?, ?, '', 55, 0, '[]', 'summary', 'global', 'tool', ?, ?)`)
      .run('mem_duplicate', '重复正文', '重复正文', now + 1, now + 1);
    t.store.indexMemory(t.store.db.prepare('SELECT * FROM memories WHERE id = ?').get('mem_duplicate'));

    const result = await maintain(t.store, baseConfig({ decay: { enabled: false, hour: 0, archiveBelow: 0.15 } }), { logger: () => {} });
    assert.equal(result.deduped, 1);
    assert.equal(t.store.db.prepare('SELECT archived FROM memories WHERE id = ?').get('mem_duplicate').archived, 1);
    const target = t.store.db.prepare('SELECT * FROM memories WHERE id = ?').get(keep.id);
    assert.equal(Number(target.importance), 55);
  } finally {
    t.cleanup();
  }
});

test('容量保护：超过上限时归档到 90%', async () => {
  const t = makeTempStore();
  try {
    for (let i = 0; i < 120; i += 1) {
      addMemory(t.store, { text: `容量测试 ${i}`, importance: 20 + (i % 30) });
    }
    const result = await maintain(t.store, baseConfig({
      maxActiveRecords: 100,
      decay: { enabled: false, hour: 0, archiveBelow: 0.15 },
    }), { logger: () => {} });
    assert.ok(result.capacity.archived >= 30);
    const active = Number(t.store.db.prepare('SELECT COUNT(*) AS n FROM memories WHERE archived = 0').get().n);
    assert.ok(active <= 90, `active=${active}`);
  } finally {
    t.cleanup();
  }
});
