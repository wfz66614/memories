import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeTempStore } from './helpers.mjs';
import { normalizeConfig } from '../lib/config.js';
import { createApiHandlers } from '../lib/api.js';

function setup() {
  const t = makeTempStore();
  const config = normalizeConfig({});
  const api = createApiHandlers({ store: t.store, config, log: () => {} });
  return { t, api };
}

test('state：空库返回零统计', () => {
  const { t, api } = setup();
  try {
    const result = api.state({});
    assert.equal(result.ok, true);
    assert.equal(result.stats.counts.memories, 0);
    assert.deepEqual(result.items, []);
  } finally {
    t.cleanup();
  }
});

test('write → state：写入后能查到，字段齐全', () => {
  const { t, api } = setup();
  try {
    const written = api.write({
      text: '这个项目用 pnpm',
      tags: ['约定'],
      importance: 80,
      visibility: 'public',
    });
    assert.equal(written.ok, true);
    assert.ok(written.id.startsWith('mem_'));

    const state = api.state({ q: 'pnpm' });
    assert.equal(state.items.length, 1);
    const item = state.items[0];
    assert.equal(item.text, '这个项目用 pnpm');
    assert.equal(item.importance, 80);
    assert.equal(item.visibility, 'public');
    assert.deepEqual(item.tags, ['约定']);
    assert.equal(item.core, false);
    assert.equal(item.archived, false);
  } finally {
    t.cleanup();
  }
});

test('review：核心操作生效，候选可读', () => {
  const { t, api } = setup();
  try {
    const written = api.write({ text: '老王负责登录模块', importance: 80, entities: ['老王', '登录模块'] });
    const candidates = api.review({});
    assert.equal(candidates.ok, true);
    assert.ok(Array.isArray(candidates.candidates.coreCandidates));

    const applied = api.review({ operations: [{ op: 'core', id: written.id }] });
    assert.equal(applied.ok, true);
    const state = api.state({});
    assert.equal(state.items[0].core, true);
  } finally {
    t.cleanup();
  }
});

test('forget：归档后可含归档列出，恢复后再回来', () => {
  const { t, api } = setup();
  try {
    const written = api.write({ text: '会被归档的一条' });
    api.forget({ ids: [written.id], mode: 'archive' });
    assert.equal(api.state({}).items.length, 0);
    const withArchived = api.state({ archived: '1' });
    assert.equal(withArchived.items.length, 1);
    assert.equal(withArchived.items[0].archived, true);

    api.review({ operations: [{ op: 'unarchive', id: written.id }] });
    assert.equal(api.state({}).items.length, 1);
  } finally {
    t.cleanup();
  }
});

test('maintain：返回 pruned 字段，reviewNow 未接时忽略', async () => {
  const { t, api } = setup();
  try {
    const result = await api.maintain({ force: true, reviewNow: true });
    assert.equal(result.ok, true);
    assert.ok(result.pruned && typeof result.pruned.nodes === 'number');
    assert.equal(result.autoReview, undefined);
  } finally {
    t.cleanup();
  }
});

test('export：写出文件并返回路径', () => {
  const { t, api } = setup();
  try {
    api.write({ text: '导出测试' });
    const result = api.exportData({ format: 'markdown' });
    assert.equal(result.ok, true);
    assert.equal(result.records, 1);
    assert.ok(fs.existsSync(result.path));
  } finally {
    t.cleanup();
  }
});

test('秘密可见性：设置页同 scope 能看到 secret', () => {
  const { t, api } = setup();
  try {
    api.write({ text: '机密规则', visibility: 'secret', scope: 'project:ui' });
    const state = api.state({ scope: 'project:ui' });
    assert.equal(state.items.length, 1);
    assert.equal(state.items[0].visibility, 'secret');
  } finally {
    t.cleanup();
  }
});

test('scopeMode=scope：只列本工作区，不再带其他区的 summary', () => {
  const { t, api } = setup();
  try {
    api.write({ text: '甲区的约定', scope: 'project:a', visibility: 'summary' });
    api.write({ text: '乙区的约定', scope: 'project:b', visibility: 'summary' });

    const all = api.state({ scope: 'project:a' });
    assert.equal(all.items.length, 2, '默认跨区可读');

    const onlyA = api.state({ scope: 'project:a', scopeMode: 'scope' });
    assert.equal(onlyA.items.length, 1);
    assert.equal(onlyA.items[0].scope, 'project:a');
  } finally {
    t.cleanup();
  }
});

test('核心记忆：不传 force 时返回 skipped(core)，不能静默归档', () => {
  const { t, api } = setup();
  try {
    const written = api.write({ text: '重要的核心约定', importance: 90 });
    api.review({ operations: [{ op: 'core', id: written.id }] });

    const blocked = api.forget({ ids: [written.id], mode: 'archive' });
    assert.equal(blocked.skipped.length, 1);
    assert.equal(blocked.skipped[0].reason, 'core');
    assert.equal(blocked.forgotten.length, 0);

    const forced = api.forget({ ids: [written.id], mode: 'archive', force: true });
    assert.equal(forced.forgotten.length, 1);
  } finally {
    t.cleanup();
  }
});

test('state 检索不抬高 recall_count（设置页只是看，不改记忆强度）', () => {
  const { t, api } = setup();
  try {
    const written = api.write({ text: '部署脚本放在 scripts 下' });
    api.state({ q: '部署脚本' });
    api.state({ q: '部署脚本' });
    const row = t.store.db.prepare('SELECT recall_count FROM memories WHERE id = ?').get(written.id);
    assert.equal(Number(row.recall_count), 0, '浏览/搜索不应回补 R');
  } finally {
    t.cleanup();
  }
});

test('搜索 + 含归档：归档项能被补回来', () => {
  const { t, api } = setup();
  try {
    const a = api.write({ text: '部署脚本放在 scripts 下' });
    api.forget({ ids: [a.id], mode: 'archive' });

    const active = api.state({ q: '部署脚本' });
    assert.equal(active.items.length, 0);

    const withArchived = api.state({ q: '部署脚本', archived: '1' });
    assert.equal(withArchived.items.length, 1);
    assert.equal(withArchived.items[0].archived, true);
  } finally {
    t.cleanup();
  }
});
