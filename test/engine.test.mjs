import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMemory, getMemories, listMemories, searchMemories, retrievability, bandOf, stats,
} from '../lib/engine.js';
import { makeTempStore, ageMemory } from './helpers.mjs';

test('写入、读取与同 scope 去重', () => {
  const t = makeTempStore();
  try {
    const first = addMemory(t.store, { text: '这个项目用 pnpm，不要用 npm', scope: 'project:a', importance: 80 });
    const second = addMemory(t.store, { text: '这个项目用 pnpm，不要用 npm', scope: 'project:a', importance: 70 });
    assert.equal(first.deduped, false);
    assert.equal(second.deduped, true);
    assert.equal(first.id, second.id);
    assert.equal(stats(t.store).counts.memories, 1);
    const got = getMemories(t.store, [first.id]);
    assert.equal(got.items.length, 1);
    assert.equal(got.items[0].text, '这个项目用 pnpm，不要用 npm');
  } finally {
    t.cleanup();
  }
});

test('中文检索：3 字走 FTS、2 字走 LIKE、长句拆 3 字窗口', () => {
  const t = makeTempStore();
  try {
    addMemory(t.store, { text: '这个项目用 pnpm，不要用 npm', tags: ['convention'], scope: 'global' });
    addMemory(t.store, { text: '包管理器约定：pnpm', tags: ['包管理器'], scope: 'global' });

    const hit = searchMemories(t.store, { query: '包管理器', scope: 'global' });
    assert.equal(hit.mode, 'search');
    assert.equal(hit.items.length, 1);
    assert.match(hit.items[0].text, /包管理器/);

    const short = searchMemories(t.store, { query: '项目', scope: 'global' });
    assert.equal(short.items.length, 1);
    assert.match(short.items[0].text, /项目/);

    const sentence = searchMemories(t.store, { query: '我以前说的包管理器是什么', scope: 'global' });
    assert.ok(sentence.items.length >= 1);
    assert.match(sentence.items[0].text, /包管理器/);
  } finally {
    t.cleanup();
  }
});

test('scope + visibility：默认跨工作区可读 summary，secret 永不出 scope', () => {
  const t = makeTempStore();
  try {
    addMemory(t.store, { text: '项目 A 的内部密码规则', scope: 'project:a', visibility: 'secret' });
    addMemory(t.store, { text: '项目 A 的普通约定', scope: 'project:a', visibility: 'summary' });
    addMemory(t.store, { text: '公共约定：用 pnpm', scope: 'project:a', visibility: 'public' });

    // 默认：其他工作区的 summary / public 都能读到，并带 foreign 标记
    const defaultFromB = searchMemories(t.store, { query: '约定', scope: 'project:b' });
    assert.equal(defaultFromB.items.length, 2);
    assert.ok(defaultFromB.items.every((item) => item.foreign === true));
    assert.ok(defaultFromB.items.some((item) => /普通约定/.test(item.text)));
    assert.ok(defaultFromB.items.some((item) => /公共约定/.test(item.text)));
    assert.ok(!defaultFromB.items.some((item) => /密码规则/.test(item.text)));

    // 显式关掉跨 scope：只剩 public
    const localOnly = searchMemories(t.store, { query: '约定', scope: 'project:b', allScopes: false });
    assert.equal(localOnly.items.length, 1);
    assert.match(localOnly.items[0].text, /公共约定/);

    // secret 只在原 scope 可见
    const allFromB = searchMemories(t.store, { query: '密码规则', scope: 'project:b', allScopes: true });
    assert.equal(allFromB.items.length, 0);
    const allFromA = searchMemories(t.store, { query: '密码规则', scope: 'project:a', allScopes: true });
    assert.ok(allFromA.items.some((item) => /密码规则/.test(item.text)));
  } finally {
    t.cleanup();
  }
});

test('实体 / 别名 / 关系扩展', () => {
  const t = makeTempStore();
  try {
    addMemory(t.store, {
      text: '老王负责登录模块',
      entities: ['老王', '登录模块'],
      tags: ['项目'],
      importance: 70,
    });
    const byEntity = searchMemories(t.store, { query: '老王', scope: 'global' });
    assert.equal(byEntity.items.length, 1);
    assert.match(byEntity.items[0].text, /老王/);

    const alias = t.store.db.prepare("SELECT alias, node_id FROM aliases WHERE alias = '老王'").get();
    assert.ok(alias?.node_id);
  } finally {
    t.cleanup();
  }
});

test('R 曲线：只保留 R，importance 40 约 226 天到 0.15，core 几乎不衰减', () => {
  const now = Date.now();
  const base = { importance: 40, emotional: 0, recall_count: 0, created_at: now - 226 * 86400000, last_recall_at: null };
  const r = retrievability(base, now);
  assert.ok(r > 0.14 && r < 0.16, `R=${r}`);

  const core = retrievability({ ...base, core: 1 }, now);
  assert.ok(core > 0.98, `core R=${core}`);

  assert.equal(bandOf(0.6), 'clear');
  assert.equal(bandOf(0.2), 'fuzzy');
  assert.equal(bandOf(0.1), 'dim');
});

test('list 模式：空 query 按 scope 列最近，includeArchived 可看归档', () => {
  const t = makeTempStore();
  try {
    addMemory(t.store, { text: '最近的事', scope: 'global' });
    const old = addMemory(t.store, { text: '很久以前的事', scope: 'global' });
    ageMemory(t.store, old.id, 300);
    t.store.db.prepare('UPDATE memories SET archived = 1 WHERE id = ?').run(old.id);
    t.store.removeFts(old.id);

    const active = searchMemories(t.store, { query: '', scope: 'global' });
    assert.equal(active.mode, 'list');
    assert.equal(active.items.length, 1);

    const all = listMemories(t.store, { scope: 'global', includeArchived: true });
    assert.equal(all.items.length, 2);
    assert.ok(all.items.some((item) => item.id === old.id));
  } finally {
    t.cleanup();
  }
});

test('空库 stats 不输出 null 字段（DSH output schema 只接受声明的类型）', () => {
  const t = makeTempStore();
  try {
    const s = stats(t.store);
    assert.equal(s.counts.memories, 0);
    assert.equal('oldestAt' in s, false);
    assert.equal('newestAt' in s, false);
    assert.equal('lastMaintainAt' in s, false);
    assert.equal('lastDecayDate' in s, false);
  } finally {
    t.cleanup();
  }
});
