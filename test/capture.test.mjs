import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTempStore } from './helpers.mjs';
import {
  detectExplicit, detectWorthRemembering, lastUserMessage, scopeFromSession,
  stripDirective, createCapture, buildInjectedMessage, assertInjectableMessage,
} from '../lib/capture.js';
import { normalizeConfig } from '../lib/config.js';

function fakeSession({ cwd = 'C:\\work\\acme-web', texts = [], toolNames = [] } = {}) {
  const events = [];
  for (const text of texts) {
    events.push({ type: 'user/message', data: { message: { role: 'user', content: [{ type: 'text', text }] } } });
  }
  for (const name of toolNames) events.push({ type: 'tool/call', data: { name } });
  return {
    id: 'session-test',
    header: { cwd },
    ownEvents: () => events,
    seq: 10,
  };
}

test('L1：识别“记住/以后都/别再”并剥掉指令前缀', () => {
  assert.equal(detectExplicit('记住：这个项目用 pnpm'), true);
  assert.equal(detectExplicit('以后都用 pnpm'), true);
  assert.equal(detectExplicit('别再给我用 npm'), true);
  assert.equal(detectExplicit('今天天气不错'), false);
  assert.equal(stripDirective('记住：这个项目用 pnpm'), '这个项目用 pnpm');
  assert.equal(stripDirective('以后都用 pnpm'), '用 pnpm');
});

test('L3：识别决策/偏好', () => {
  assert.equal(detectWorthRemembering('我们决定这个项目统一用 pnpm'), true);
  assert.equal(detectWorthRemembering('我习惯用 pnpm 而不是 npm'), true);
  assert.equal(detectWorthRemembering('好的'), false);
});

test('scope 按会话 cwd 推导；最后一条用户消息可读', () => {
  const config = normalizeConfig({});
  const session = fakeSession({ texts: ['第一条', '第二条'] });
  assert.equal(scopeFromSession(session, config), 'project:acme-web');
  assert.equal(lastUserMessage(session), '第二条');
});

test('L1 捕获：写入本工作区、source=explicit', () => {
  const t = makeTempStore();
  try {
    const config = normalizeConfig({});
    const capture = createCapture({ store: t.store, config, log: () => {} });
    const session = fakeSession({ texts: ['记住：这个项目用 pnpm，不要用 npm'] });
    const result = capture.captureExplicit({ id: 'a' }, session);
    assert.ok(result?.id);
    const row = t.store.db.prepare('SELECT * FROM memories WHERE id = ?').get(result.id);
    assert.equal(row.source, 'explicit');
    assert.equal(row.scope, 'project:acme-web');
    assert.equal(row.visibility, 'secret', '自动捕获默认 secret，不出本工作区');
    assert.equal(row.text, '这个项目用 pnpm，不要用 npm');
  } finally {
    t.cleanup();
  }
});

test('capture.visibility 可覆盖：改成 summary 就允许跨区读', () => {
  const t = makeTempStore();
  try {
    const config = normalizeConfig({ capture: { visibility: 'summary' } });
    const capture = createCapture({ store: t.store, config, log: () => {} });
    const result = capture.captureExplicit({ id: 'a' }, fakeSession({ texts: ['记住：这个项目用 pnpm'] }));
    const row = t.store.db.prepare('SELECT visibility FROM memories WHERE id = ?').get(result.id);
    assert.equal(row.visibility, 'summary');
  } finally {
    t.cleanup();
  }
});

test('L3 提醒：不替模型写，只注入一句', () => {
  const t = makeTempStore();
  try {
    const config = normalizeConfig({});
    const capture = createCapture({ store: t.store, config, log: () => {} });
    const session = fakeSession({ texts: ['我们决定这个项目统一用 pnpm 而不是 npm，记一下这条规则'] });
    const injected = [];
    const hint = capture.maybeNudge({ id: 'a', inject: (message) => injected.push(message) }, session);
    assert.ok(hint);
    assert.equal(injected.length, 1);
    assert.equal(t.store.db.prepare('SELECT COUNT(*) AS n FROM memories').get().n, 0);
  } finally {
    t.cleanup();
  }
});

test('L3 注入的是 UserMessage 对象，不是裸字符串（回归：5064a33 的崩溃）', () => {
  const t = makeTempStore();
  try {
    const config = normalizeConfig({});
    const capture = createCapture({ store: t.store, config, log: () => {} });
    const session = fakeSession({ texts: ['以后都用 pnpm，不要用 npm，这条算规则'] });
    const injected = [];
    capture.maybeNudge({ id: 'a', inject: (message) => injected.push(message) }, session);
    assert.equal(injected.length, 1);
    const message = injected[0];
    assert.equal(typeof message, 'object');
    assert.equal(message.role, 'user');
    assert.equal(typeof message.id, 'string');
    assert.ok(message.id.length > 0);
    assert.deepEqual(message.source, { kind: 'plugin', plugin: 'dsh-three-drop-of-water-memory' });
    assert.equal(message.content.length, 1);
    assert.equal(message.content[0].type, 'text');
    assert.match(message.content[0].text, /^<system-reminder>/);
    assert.deepEqual(assertInjectableMessage(message), []);
  } finally {
    t.cleanup();
  }
});

test('注入闸门：字符串、缺 source、空 content 一律拦截', () => {
  assert.notDeepEqual(assertInjectableMessage('这轮有一条值得记住的内容'), []);
  assert.notDeepEqual(assertInjectableMessage(null), []);
  assert.notDeepEqual(assertInjectableMessage({ id: 'x', role: 'user', content: [{ type: 'text', text: 'hi' }] }), []);
  assert.notDeepEqual(assertInjectableMessage({ id: 'x', role: 'user', content: [], source: { kind: 'plugin', plugin: 'dsh-three-drop-of-water-memory' } }), []);
  assert.notDeepEqual(assertInjectableMessage({ id: 'x', role: 'user', content: [{ type: 'text', text: 'hi' }], source: { kind: 'plugin' } }), []);
  assert.deepEqual(
    assertInjectableMessage({ id: 'x', role: 'user', content: [{ type: 'text', text: 'hi' }], source: { kind: 'plugin', plugin: 'dsh-three-drop-of-water-memory' } }),
    [],
  );
  // 只有空文本时根本不造消息
  assert.equal(buildInjectedMessage('   '), null);
});

test('回归：harness 的 receipt 扫描能消费注入消息（不再读 undefined.kind）', () => {
  const message = buildInjectedMessage('这轮里可能有一条值得记住的内容：「用 pnpm」');
  assert.deepEqual(assertInjectableMessage(message), []);
  // 与 harness 同形的折叠逻辑：agent/inbox/spliced -> inserted[] -> message.source.kind
  const events = [{ type: 'agent/inbox/spliced', seq: 1, data: { target: 'next-step', start: 0, inserted: [message] } }];
  const seen = new Set();
  let scanned = 0;
  for (const event of events) {
    const messages = event.type === 'agent/inbox/spliced' ? event.data.inserted : [event.data];
    for (const item of messages) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      const source = item.source;
      if (source.kind === 'user' || source.kind === 'retry') scanned += 1;
    }
  }
  assert.equal(scanned, 0, 'plugin 来源不该被当成用户请求回执');
  assert.equal(typeof message.id, 'string');
});

test('L4 抽取：模型返回 JSON 时写 source=auto，限频生效', async () => {
  const t = makeTempStore();
  try {
    const config = normalizeConfig({});
    const capture = createCapture({
      store: t.store,
      config,
      log: () => {},
      llm: () => ({
        stream: () => (async function* stream() {
          yield { type: 'text-delta', text: '{"memories":[{"text":"用户偏好 pnpm 而非 npm","tags":["偏好"],"importance":50}]}' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })(),
      }),
      model: () => ({ provider: 'test', model: 'test-model' }),
    });
    const session = fakeSession({ texts: ['我一直都用 pnpm，不太喜欢 npm，以后也请按这个来，项目里别再出现 npm 了。'] });
    const result = await capture.maybeExtract({ id: 'a' }, session);
    assert.equal(result?.written, 1);
    const row = t.store.db.prepare('SELECT * FROM memories').get();
    assert.equal(row.source, 'auto');
    assert.match(row.text, /pnpm/);
  } finally {
    t.cleanup();
  }
});

test('L3 冷却按轮计：过了冷却轮会继续提醒，不是终身 3 次上限', () => {
  const t = makeTempStore();
  try {
    const config = normalizeConfig({});
    const capture = createCapture({ store: t.store, config, log: () => {} });
    const agent = { id: 'agent-long', inject: () => {} };
    const marks = [];
    for (let turn = 1; turn <= 12; turn += 1) {
      const session = {
        id: 'session-long',
        header: { cwd: 'C:\\work\\acme-web' },
        seq: turn,
        ownEvents: () => [{
          type: 'user/message',
          data: { message: { role: 'user', content: [{ type: 'text', text: `第${turn}轮：我们决定这个项目统一用 pnpm` }] } },
        }],
      };
      marks.push(capture.maybeNudge(agent, session) ? 'Y' : 'N');
    }
    // 冷却 3 轮：第 1、4、7、10 轮提醒，其余轮沉默
    assert.equal(marks.filter((mark) => mark === 'Y').length, 4, `实际：${marks.join(' ')}`);
  } finally {
    t.cleanup();
  }
});

test('lastUserMessage 跳过插件注入的提醒，L1 仍按真实用户消息触发', () => {
  const t = makeTempStore();
  try {
    const config = normalizeConfig({});
    const session = {
      id: 'session-shadow',
      header: { cwd: 'C:\\work\\acme-web' },
      seq: 3,
      ownEvents: () => [
        {
          type: 'user/message',
          data: { message: { role: 'user', content: [{ type: 'text', text: '记住：这个项目用 pnpm' }], source: { kind: 'user' } } },
        },
        {
          type: 'user/message',
          data: {
            message: {
              role: 'user',
              content: [{ type: 'text', text: '<system-reminder>这轮里可能有一条值得记住的内容：「用 pnpm」</system-reminder>' }],
              source: { kind: 'plugin', plugin: 'dsh-three-drop-of-water-memory' },
            },
          },
        },
      ],
    };
    // 注入的提醒在事件序列末尾，但不能被当成"用户这轮说的话"
    assert.equal(lastUserMessage(session), '记住：这个项目用 pnpm');
    const capture = createCapture({ store: t.store, config, log: () => {} });
    const result = capture.captureExplicit({ id: 'a' }, session);
    assert.ok(result?.id, 'L1 应当仍能识别真实用户消息里的"记住"');
    const row = t.store.db.prepare('SELECT text FROM memories WHERE id = ?').get(result.id);
    assert.equal(row.text, '这个项目用 pnpm');
  } finally {
    t.cleanup();
  }
});
