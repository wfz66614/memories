import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  applyReview, countCore, forgetMemories, reviewCandidates, setCore,
} from '../lib/review.js';
import { addEdge, addMemory } from '../lib/engine.js';
import { makeTempStore, ageMemory } from './helpers.mjs';

test('自省候选：dim / duplicates / suspicious / coreCandidates', () => {
  const t = makeTempStore();
  try {
    const old = addMemory(t.store, { text: '很久以前的低重要度记忆', importance: 30 });
    ageMemory(t.store, old.id, 300);

    addMemory(t.store, { text: '重复 约定 A', scope: 'global' });
    addMemory(t.store, { text: '重复约定A', scope: 'global' });

    addMemory(t.store, {
      text: '老王负责登录模块，也负责审计',
      entities: ['老王', '登录模块', '审计'],
      importance: 80,
    });

    addEdge(t.store, '甲', '乙', '喜欢', { confidence: 0.3 });

    const c = reviewCandidates(t.store, { dimBelow: 0.35, coreImportance: 70, coreMentions: 2 });
    assert.ok(c.dim.length >= 1);
    assert.ok(c.duplicates.length >= 1);
    assert.ok(c.suspicious.length >= 1);
    assert.ok(c.coreCandidates.length >= 1);
  } finally {
    t.cleanup();
  }
});

test('archive / unarchive / core / un-core / merge / edit', () => {
  const t = makeTempStore();
  try {
    const a = addMemory(t.store, { text: '要归档的记忆', importance: 40 });
    const b = addMemory(t.store, { text: '要保留的目标', importance: 50 });
    const s1 = addMemory(t.store, { text: '被合并的一', importance: 45 });
    const s2 = addMemory(t.store, { text: '被合并的二', importance: 55 });
    const e = addMemory(t.store, { text: '要编辑的记忆', importance: 40 });

    const archived = applyReview(t.store, [{ op: 'archive', id: a.id }]);
    assert.equal(archived.applied[0].error, undefined);
    assert.equal(t.store.db.prepare('SELECT archived FROM memories WHERE id = ?').get(a.id).archived, 1);

    applyReview(t.store, [{ op: 'unarchive', id: a.id }]);
    assert.equal(t.store.db.prepare('SELECT archived FROM memories WHERE id = ?').get(a.id).archived, 0);

    applyReview(t.store, [{ op: 'core', id: b.id }]);
    assert.equal(countCore(t.store), 1);
    applyReview(t.store, [{ op: 'un-core', id: b.id }]);
    assert.equal(countCore(t.store), 0);

    applyReview(t.store, [{ op: 'merge', id: b.id, ids: [s1.id, s2.id] }]);
    const target = t.store.db.prepare('SELECT * FROM memories WHERE id = ?').get(b.id);
    assert.match(target.detail, /被合并的一/);
    assert.match(target.detail, /被合并的二/);
    assert.equal(t.store.db.prepare('SELECT archived FROM memories WHERE id = ?').get(s1.id).archived, 1);
    assert.equal(t.store.db.prepare('SELECT archived FROM memories WHERE id = ?').get(s2.id).archived, 1);

    applyReview(t.store, [{ op: 'edit', id: e.id, text: '编辑后的正文', title: '新标题' }]);
    const edited = t.store.db.prepare('SELECT text, title FROM memories WHERE id = ?').get(e.id);
    assert.equal(edited.text, '编辑后的正文');
    assert.equal(edited.title, '新标题');
  } finally {
    t.cleanup();
  }
});

test('核心记忆上限', () => {
  const t = makeTempStore();
  try {
    const a = addMemory(t.store, { text: '核心一' });
    const b = addMemory(t.store, { text: '核心二' });
    setCore(t.store, a.id, true, { limit: 1 });
    assert.throws(() => setCore(t.store, b.id, true, { limit: 1 }), /核心记忆最多/);
  } finally {
    t.cleanup();
  }
});

test('忘记：默认归档、delete 留快照、核心需 force', () => {
  const t = makeTempStore();
  try {
    const a = addMemory(t.store, { text: '普通记忆', scope: 'global' });
    const core = addMemory(t.store, { text: '核心记忆', scope: 'global' });
    setCore(t.store, core.id, true);

    const archived = forgetMemories(t.store, [a.id], { reason: '测试' });
    assert.equal(archived.forgotten.length, 1);
    assert.equal(t.store.db.prepare('SELECT archived FROM memories WHERE id = ?').get(a.id).archived, 1);

    const skipped = forgetMemories(t.store, [core.id]);
    assert.equal(skipped.skipped.length, 1);
    assert.equal(skipped.skipped[0].reason, 'core');

    const forced = forgetMemories(t.store, [core.id], { mode: 'delete', force: true, reason: '确认删除' });
    assert.equal(forced.forgotten.length, 1);
    assert.equal(fileHasContent(t.store.deletionsFile), true);
    const lines = fs.readFileSync(t.store.deletionsFile, 'utf8').trim().split('\n').filter(Boolean);
    assert.ok(lines.some((line) => line.includes(core.id)));
    assert.equal(t.store.db.prepare('SELECT COUNT(*) AS n FROM deletions').get().n >= 1, true);
  } finally {
    t.cleanup();
  }
});

function fileHasContent(file) {
  return fs.existsSync(file) && fs.statSync(file).size > 0;
}
