import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply } from '../index.js';

function fakeCtx() {
  const registered = [];
  let disposed = 0;
  let lifecycle = null;
  return {
    ctx: {
      tools: {
        get() { return undefined; },
        register(tool) {
          registered.push(tool);
          return () => { disposed += 1; };
        },
      },
      effect(callback) {
        lifecycle = callback();
        return () => {};
      },
      inject() {},
    },
    registered,
    get disposed() { return disposed; },
    dispose() { lifecycle?.(); },
  };
}

test('注册 9 个工具、写/搜/统计、卸载释放', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-memory-plugin-'));
  const fake = fakeCtx();
  try {
    apply(fake.ctx, {
      dataDir: dir,
      maintain: { startupDelayMs: 600000, intervalMinutes: 60 },
      search: { defaultLimit: 5 },
    });
    assert.equal(fake.registered.length, 9);
    const names = fake.registered.map((tool) => tool.name).sort();
    assert.deepEqual(names, ['memory_export', 'memory_forget', 'memory_get', 'memory_link', 'memory_maintain',
      'memory_review', 'memory_search', 'memory_stats', 'memory_write']);

    const write = fake.registered.find((tool) => tool.name === 'memory_write');
    const search = fake.registered.find((tool) => tool.name === 'memory_search');
    const stats = fake.registered.find((tool) => tool.name === 'memory_stats');
    const maintain = fake.registered.find((tool) => tool.name === 'memory_maintain');

    const written = write.execute({ text: '这个项目用 pnpm，不要用 npm', importance: 80, tags: ['约定'] });
    assert.equal(written.ok, true);

    const found = search.execute({ query: 'pnpm 包管理器' });
    assert.equal(found.ok, true);
    assert.ok(found.items.length >= 1);

    const status = stats.execute({});
    assert.equal(status.ok, true);
    assert.equal(status.counts.memories, 1);

    const maintained = await maintain.execute({ force: true });
    assert.equal(maintained.ok, true);
    assert.ok(maintained.durationMs >= 0);
  } finally {
    fake.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('只读模式拒绝写操作', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-memory-readonly-'));
  const fake = fakeCtx();
  try {
    apply(fake.ctx, {
      dataDir: dir,
      tools: { readOnly: true },
      maintain: { startupDelayMs: 600000, intervalMinutes: 60 },
    });
    const write = fake.registered.find((tool) => tool.name === 'memory_write');
    const review = fake.registered.find((tool) => tool.name === 'memory_review');
    assert.equal(write.execute({ text: '写不进去' }).error.code, 'READ_ONLY');
    assert.equal(review.execute({ operations: [{ op: 'archive', id: 'x' }] }).error.code, 'READ_ONLY');
  } finally {
    fake.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tools 未就绪时通过 inject 补注册', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-memory-deferred-'));
  const registered = [];
  let injectCallback = null;
  let lifecycle = null;
  const ctx = {
    inject(names, callback) {
      if (Array.isArray(names) && names.includes('tools')) injectCallback = callback;
    },
    effect(callback) { lifecycle = callback(); },
  };
  try {
    apply(ctx, { dataDir: dir, maintain: { startupDelayMs: 600000, intervalMinutes: 60 } });
    assert.equal(registered.length, 0);
    injectCallback({
      tools: {
        get() { return undefined; },
        register(tool) { registered.push(tool); return () => {}; },
      },
    });
    assert.equal(registered.length, 9);
  } finally {
    lifecycle?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
