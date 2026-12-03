import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTempStore } from './helpers.mjs';
import { addMemory } from '../lib/engine.js';
import { pruneOrphanNodes, maintain } from '../lib/maint.js';

test('清理孤儿节点：删记忆后无引用的节点/别名被移除', () => {
  const t = makeTempStore();
  try {
    const row = addMemory(t.store, {
      text: '老王负责登录模块',
      entities: ['老王', '登录模块'],
      scope: 'global',
    });
    assert.equal(t.store.db.prepare('SELECT COUNT(*) AS n FROM nodes').get().n, 2);
    assert.equal(t.store.db.prepare('SELECT COUNT(*) AS n FROM aliases').get().n, 2);

    t.store.db.prepare('DELETE FROM memories WHERE id = ?').run(row.id);
    t.store.db.prepare('DELETE FROM edges').run();
    const pruned = pruneOrphanNodes(t.store);
    assert.equal(pruned.nodes, 2);
    assert.equal(pruned.aliases, 2);
    assert.equal(t.store.db.prepare('SELECT COUNT(*) AS n FROM nodes').get().n, 0);
    assert.equal(t.store.db.prepare('SELECT COUNT(*) AS n FROM aliases').get().n, 0);
  } finally {
    t.cleanup();
  }
});

test('清理孤儿节点：仍被引用的节点保留', () => {
  const t = makeTempStore();
  try {
    addMemory(t.store, { text: '老王负责登录模块', entities: ['老王'], scope: 'global' });
    const before = t.store.db.prepare('SELECT COUNT(*) AS n FROM nodes').get().n;
    const pruned = pruneOrphanNodes(t.store);
    assert.equal(pruned.nodes, 0, `应保留 ${before} 个节点`);
    assert.equal(t.store.db.prepare('SELECT COUNT(*) AS n FROM nodes').get().n, before);
  } finally {
    t.cleanup();
  }
});

test('maintain 会顺便清理孤儿节点', async () => {
  const t = makeTempStore();
  try {
    const row = addMemory(t.store, { text: '临时实体记忆', entities: ['临时实体'], scope: 'global' });
    t.store.db.prepare('DELETE FROM memories WHERE id = ?').run(row.id);
    t.store.db.prepare('DELETE FROM edges').run();
    const result = await maintain(t.store, { maxActiveRecords: 5000, decay: { enabled: false }, backup: { enabled: false }, dedupe: { exact: true } }, { logger: () => {} });
    assert.ok(result.pruned.nodes >= 1, JSON.stringify(result.pruned));
  } finally {
    t.cleanup();
  }
});
