import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeTempStore } from './helpers.mjs';
import { addMemory } from '../lib/engine.js';
import { exportMemories } from '../lib/export.js';
import { normalizeConfig } from '../lib/config.js';

function seed(store) {
  addMemory(store, { text: '这个项目用 pnpm', scope: 'project:a', tags: ['约定'], importance: 80 });
  addMemory(store, { text: '用户喜欢深色主题', scope: 'global', tags: ['偏好'], importance: 60 });
  const archived = addMemory(store, { text: '一条被归档的旧记忆', scope: 'project:a' });
  store.db.prepare('UPDATE memories SET archived = 1 WHERE id = ?').run(archived.id);
  store.removeFts(archived.id);
}

test('导出 JSONL：默认不含归档', () => {
  const t = makeTempStore();
  try {
    seed(t.store);
    const result = exportMemories(t.store, normalizeConfig({}), { format: 'jsonl' });
    assert.equal(result.records, 2);
    assert.ok(result.bytes > 0);
    assert.ok(fs.existsSync(result.path));
    const lines = fs.readFileSync(result.path, 'utf8').trim().split('\n');
    assert.equal(lines.length, 2);
    const first = JSON.parse(lines[0]);
    assert.ok(first.id.startsWith('mem_'));
    assert.ok(Array.isArray(first.tags));
  } finally {
    t.cleanup();
  }
});

test('导出 Markdown：按 scope 分组，含归档选项', () => {
  const t = makeTempStore();
  try {
    seed(t.store);
    const result = exportMemories(t.store, normalizeConfig({}), { format: 'markdown', includeArchived: true });
    assert.equal(result.records, 3);
    const body = fs.readFileSync(result.path, 'utf8');
    assert.match(body, /# 记忆导出/);
    assert.match(body, /## project:a/);
    assert.match(body, /## global/);
    assert.match(body, /已归档/);
  } finally {
    t.cleanup();
  }
});

test('导出按 scope 过滤', () => {
  const t = makeTempStore();
  try {
    seed(t.store);
    const result = exportMemories(t.store, normalizeConfig({}), { scope: 'project:a' });
    assert.equal(result.records, 1);
  } finally {
    t.cleanup();
  }
});
