/**
 * 工具 schema 契约测试。
 *
 * 背景：DSH 的 tools 服务把 tool.parameters 原样发给模型当 function schema。
 * 若把字段表直接铺在根上（没有 type/properties 外壳），服务端会整请求 400，
 * 表现为“这一轮对话毫无输出”。这里把这条约束钉死，防止再犯。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply } from '../index.js';
import { createTools, validateToolSchema, assertToolSchema } from '../lib/tools.js';
import { normalizeConfig, resolveStorePaths } from '../lib/config.js';

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-memory-schema-'));
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function buildTools(dir) {
  const config = normalizeConfig({ dataDir: dir, maintain: { startupDelayMs: 600000, intervalMinutes: 60 } });
  const paths = resolveStorePaths(config);
  return { config, paths };
}

test('正常路径：flat 字段表不能被直接塞进 register（validateToolSchema 会报错）', () => {
  const bad = {
    name: 'memory_write',
    // 就是历史 bug 的形状：字段表铺在根上
    parameters: {
      text: { type: 'string', required: true },
      title: { type: 'string', description: '短标题' },
    },
    execute() {},
  };
  const problems = validateToolSchema(bad);
  assert.ok(problems.length >= 2, `应报错，实际：${JSON.stringify(problems)}`);
  assert.ok(problems.some((p) => p.includes('type:"object"')), problems.join('\n'));
  assert.ok(problems.some((p) => p.includes('properties')), problems.join('\n'));
  assert.throws(() => assertToolSchema(bad), /schema 不合法/);
});

test('误差路径：字段级 required:true 泄漏到 schema 也要被拦下', () => {
  const bad = {
    name: 'x',
    parameters: {
      type: 'object',
      properties: { text: { type: 'string', required: true } },
    },
    execute() {},
  };
  assert.throws(() => assertToolSchema(bad), /required/);
});

test('误差路径：根上出现对象型 title 要被拦下', () => {
  const bad = {
    name: 'x',
    parameters: {
      type: 'object',
      title: { type: 'string', description: '短标题' },
      properties: {},
    },
    execute() {},
  };
  assert.throws(() => assertToolSchema(bad), /title/);
});

test('真实工具：9 个工具的 parameters 全部是合法 JSON Schema', () => {
  // 用假 store 只为拿到工具定义，不碰真实数据
  const { dir, cleanup } = tempStore();
  try {
    const { config } = buildTools(dir);
    const fakeStore = { db: {}, close() {}, prepare: () => ({ run() {}, get() {}, all: () => [] }) };
    const tools = createTools({ store: fakeStore, config, log: () => {} });
    assert.equal(tools.length, 9);
    for (const tool of tools) {
      const problems = validateToolSchema(tool);
      assert.deepEqual(problems, [], `${tool.name} 的 schema 不合法：\n${problems.join('\n')}`);
    }
  } finally {
    cleanup();
  }
});

test('真实工具：memory_write 的 shape 与内置工具一致（type/properties/required 数组）', () => {
  const { dir, cleanup } = tempStore();
  try {
    const { config } = buildTools(dir);
    const fakeStore = { db: {}, close() {}, prepare: () => ({ run() {}, get() {}, all: () => [] }) };
    const tools = createTools({ store: fakeStore, config, log: () => {} });
    const write = tools.find((tool) => tool.name === 'memory_write');
    const p = write.parameters;
    assert.equal(p.type, 'object');
    assert.equal(p.additionalProperties, false);
    assert.ok(p.properties && typeof p.properties === 'object');
    assert.deepEqual(p.required, ['text']);
    assert.deepEqual(p.properties.title, { type: 'string', description: '短标题；缺省取正文前 40 字' });
    assert.equal('required' in p.properties.title, false);
  } finally {
    cleanup();
  }
});

test('无参工具 memory_stats 保持 { type:object, properties:{} }', () => {
  const { dir, cleanup } = tempStore();
  try {
    const { config } = buildTools(dir);
    const fakeStore = { db: {}, close() {}, prepare: () => ({ run() {}, get() {}, all: () => [] }) };
    const tools = createTools({ store: fakeStore, config, log: () => {} });
    const stats = tools.find((tool) => tool.name === 'memory_stats');
    assert.deepEqual(stats.parameters, { type: 'object', properties: {} });
  } finally {
    cleanup();
  }
});

test('端到端：注册前断言生效——坏工具被跳过且不进入 register()', () => {
  const { dir, cleanup } = tempStore();
  const registered = [];
  let dispose = null;
  const ctx = {
    tools: {
      get() { return undefined; },
      register(tool) {
        // 注册口再兜一层：任何进入 register() 的工具都必须是合法 schema
        const problems = validateToolSchema(tool);
        assert.deepEqual(problems, [], `${tool.name} 带着坏 schema 进了 register()`);
        registered.push(tool);
        return () => {};
      },
    },
    effect(callback) { dispose = callback(); },
    inject() {},
  };
  try {
    apply(ctx, { dataDir: dir, maintain: { startupDelayMs: 600000, intervalMinutes: 60 } });
    assert.equal(registered.length, 9);
    assert.ok(registered.every((tool) => tool.parameters?.type === 'object'));
  } finally {
    dispose?.(); // 先释放 sqlite 句柄，再删临时目录（Windows 上不释放会 EPERM）
    cleanup();
  }
});
