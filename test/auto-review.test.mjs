import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTempStore, ageMemory } from './helpers.mjs';
import { normalizeConfig } from '../lib/config.js';
import { addMemory } from '../lib/engine.js';
import {
  buildReviewPrompt, createAutoReview, inReviewWindow, reviewedToday,
} from '../lib/auto-review.js';

function at(hour, minute = 0) {
  const d = new Date(2026, 11, 2, hour, minute, 0, 0);
  return d.getTime();
}

test('时间窗：23:40–00:20 跨午夜', () => {
  const config = normalizeConfig({});
  assert.equal(inReviewWindow(config, at(23, 50)), true);
  assert.equal(inReviewWindow(config, at(0, 10)), true);
  assert.equal(inReviewWindow(config, at(12, 0)), false);
  assert.equal(inReviewWindow(config, at(23, 30)), false);
});

test('当天只跑一次', () => {
  const t = makeTempStore();
  try {
    assert.equal(reviewedToday(t.store, at(23, 50)), false);
    t.store.metaSet('last_auto_review_date', '2026-12-02');
    assert.equal(reviewedToday(t.store, at(23, 50)), true);
  } finally {
    t.cleanup();
  }
});

test('提示词包含候选与工具名', () => {
  const config = normalizeConfig({});
  const prompt = buildReviewPrompt({
    dim: [{ id: 'mem_a', text: '快忘了', r: 0.2, importance: 30 }],
    duplicates: [[{ id: 'mem_b', text: '重复' }, { id: 'mem_c', text: '重复' }]],
    coreCandidates: [{ id: 'mem_d', text: '重要', importance: 80, mentions: 3 }],
    suspicious: [{ edge: '甲 —喜欢→ 乙', confidence: 0.3 }],
  }, config);
  assert.match(prompt, /安静整理时间/);
  assert.match(prompt, /memory_review/);
  assert.match(prompt, /mem_a/);
  assert.match(prompt, /mem_b \/ mem_c/);
  assert.match(prompt, /核心/);
});

test('候选不足时不开会话', async () => {
  const t = makeTempStore();
  try {
    const config = normalizeConfig({});
    const review = createAutoReview({ store: t.store, config, log: () => {}, getSessionController: () => ({}) });
    const result = await review.run({ force: true });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'too-few-candidates');
  } finally {
    t.cleanup();
  }
});

test('开隔离会话并投递整理提示', async () => {
  const t = makeTempStore();
  try {
    // 造足够的候选：一批老到快模糊的记忆 + 重复组
    for (let i = 0; i < 8; i += 1) {
      const row = addMemory(t.store, { text: `很久以前的事 ${i}`, scope: 'global', importance: 30 });
      ageMemory(t.store, row.id, 300);
    }
    for (let i = 0; i < 4; i += 1) {
      addMemory(t.store, { text: `重复的约定内容 ${i % 2}`, scope: 'global', importance: 40 });
    }
    const config = normalizeConfig({});
    const created = [];
    const prompts = [];
    const controller = {
      create: async () => { const id = 'session-review-1'; created.push(id); return { sessionId: id }; },
      prompt: async (request) => { prompts.push(request); return { accepted: true }; },
    };
    const review = createAutoReview({
      store: t.store,
      config,
      log: () => {},
      getSessionController: () => controller,
      onSessionCreated: () => {},
    });
    const result = await review.run({ force: true });
    assert.equal(result.ok, true);
    assert.equal(created.length, 1);
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].sessionId, 'session-review-1');
    assert.match(prompts[0].content[0].text, /安静整理时间/);
    assert.equal(t.store.metaGet('last_auto_review_session'), 'session-review-1');
    assert.ok(t.store.metaGet('last_auto_review_date'));
  } finally {
    t.cleanup();
  }
});

test('prompt 失败后 30 分钟内不重复开会话（防重试风暴）', async () => {
  const t = makeTempStore();
  try {
    for (let i = 0; i < 8; i += 1) {
      const row = addMemory(t.store, { text: `很久以前的事 ${i}`, scope: 'global', importance: 30 });
      ageMemory(t.store, row.id, 300);
    }
    for (let i = 0; i < 4; i += 1) addMemory(t.store, { text: `重复 ${i % 2}`, scope: 'global' });

    const config = normalizeConfig({});
    let created = 0;
    const controller = {
      create: async () => { created += 1; return { sessionId: `session-fail-${created}` }; },
      prompt: async () => { throw new Error('prompt boom'); },
    };
    const review = createAutoReview({ store: t.store, config, log: () => {}, getSessionController: () => controller });

    const first = await review.run({ force: false, now: at(23, 50) });
    assert.equal(first.ok, false);
    assert.equal(first.reason, 'error');

    const second = await review.run({ force: false, now: at(23, 55) });
    assert.equal(second.ok, false);
    assert.equal(second.reason, 'recent-attempt');
    assert.equal(created, 1, '失败后不应在冷却期内再开新会话');
  } finally {
    t.cleanup();
  }
});

test('拿不到 sessionController 时安静失败', async () => {
  const t = makeTempStore();
  try {
    for (let i = 0; i < 8; i += 1) {
      const row = addMemory(t.store, { text: `很久以前的事 ${i}`, scope: 'global', importance: 30 });
      ageMemory(t.store, row.id, 300);
    }
    for (let i = 0; i < 4; i += 1) addMemory(t.store, { text: `重复 ${i % 2}`, scope: 'global' });
    const config = normalizeConfig({});
    const review = createAutoReview({ store: t.store, config, log: () => {}, getSessionController: () => undefined });
    const result = await review.run({ force: true });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'no-session-controller');
  } finally {
    t.cleanup();
  }
});
