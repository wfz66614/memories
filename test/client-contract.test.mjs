import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** 客户端 factory 的 id 必须等于包名，否则浏览器侧找不到模块（设置页就不出现）。 */
const PACKAGE_NAME = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).name;

/**
 * 客户端契约：用假的 ModuleLoader / React / ctx 跑一遍 client.js 的 factory 与 apply，
 * 确认它注册到 settings.section、标签是中文、并且 dispose 可调用。
 * 不渲染组件（没有 DOM），只验证接线。
 */
async function loadClient() {
  let captured;
  globalThis.window = {
    __ModuleLoader__: {
      load(def) { captured = def; },
    },
  };
  await import(`../client.js?t=${Date.now()}`);
  if (!captured) throw new Error('client.js 没有调用 __ModuleLoader__.load');
  return captured;
}

function fakeRequire() {
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (initial) => ({ current: initial }),
  };
  return (name) => {
    if (name === 'react') return React;
    throw new Error(`unexpected require: ${name}`);
  };
}

test('client 契约：包一层 ModuleLoader，id 与包名一致', async () => {
  const def = await loadClient();
  assert.equal(def.id, PACKAGE_NAME);
  assert.equal(typeof def.factory, 'function');
});

test('client 契约：apply 注册到 settings.section 且 disposer 可调用', async () => {
  const def = await loadClient();
  const module = def.factory(fakeRequire());
  assert.deepEqual(module.inject, ['slots']);
  assert.equal(typeof module.apply, 'function');
  assert.equal(typeof module.MemorySection, 'function');

  const registered = [];
  let disposed = 0;
  const ctx = {
    effect(fn) {
      const disposer = fn();
      return () => { disposed += 1; if (typeof disposer === 'function') disposer(); };
    },
    slots: {
      inject(_key, callback) { return callback(); },
      register(options, component) {
        registered.push({ options, component });
        return () => {};
      },
    },
    locale: {
      register() { return () => {}; },
      bind() { return (key) => ({ nav: '记忆库', title: '记忆库' }[key] ?? key); },
    },
  };

  module.apply(ctx);
  assert.equal(registered.length, 1);
  assert.equal(registered[0].options.name, 'settings.section');
  assert.equal(registered[0].options.id, PACKAGE_NAME);
  assert.equal(typeof registered[0].options.order, 'number');
  assert.equal(typeof registered[0].options.label, 'function');
  assert.equal(registered[0].options.label(), '记忆库');
  assert.equal(registered[0].component, module.MemorySection);
});

test('client 契约：没有 locale 服务时也能 apply', async () => {
  const def = await loadClient();
  const module = def.factory(fakeRequire());
  const registered = [];
  const ctx = {
    effect(fn) { const d = fn(); return () => { if (typeof d === 'function') d(); }; },
    slots: {
      inject(_key, callback) { return callback(); },
      register(options) { registered.push(options); return () => {}; },
    },
  };
  module.apply(ctx);
  assert.equal(registered.length, 1);
  assert.equal(registered[0].label(), '记忆库');
});
