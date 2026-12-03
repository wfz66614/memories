import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTempStore, ageMemory } from './helpers.mjs';
import { addMemory } from '../lib/engine.js';
import { findDuplicateGroups, reviewCandidates } from '../lib/review.js';

test('近似重复：只差最后一个字也能识别', () => {
  const rows = [
    { id: 'a1', text: '测试重复组甲：这是一段足够长的正文用来制造近似重复候选内容一', importance: 40 },
    { id: 'a2', text: '测试重复组甲：这是一段足够长的正文用来制造近似重复候选内容二', importance: 40 },
    { id: 'b1', text: '完全无关的另一条记忆内容，讲的是部署脚本。', importance: 40 },
  ];
  const groups = findDuplicateGroups(rows);
  assert.equal(groups.length, 1, JSON.stringify(groups));
  assert.deepEqual(groups[0].map((x) => x.id), ['a1', 'a2']);
});

test('近似重复：同一桶里三组互不干扰', () => {
  const rows = [
    { id: 'a1', text: '测试重复组甲：这是一段足够长的正文用来制造近似重复候选内容一', importance: 40 },
    { id: 'a2', text: '测试重复组甲：这是一段足够长的正文用来制造近似重复候选内容二', importance: 40 },
    { id: 'b1', text: '测试重复组乙：这是另一段足够长的正文用来制造第二个近似重复候选内容一', importance: 40 },
    { id: 'b2', text: '测试重复组乙：这是另一段足够长的正文用来制造第二个近似重复候选内容二', importance: 40 },
  ];
  const groups = findDuplicateGroups(rows);
  assert.equal(groups.length, 2, JSON.stringify(groups));
});

test('近似重复：明显不同的两条不会成组', () => {
  const rows = [
    { id: 'a', text: '用户喜欢深色主题，阅读时不要自动切换。', importance: 40 },
    { id: 'b', text: '部署脚本放在 scripts 目录，发布前要跑测试。', importance: 40 },
  ];
  assert.equal(findDuplicateGroups(rows).length, 0);
});

test('reviewCandidates 能报出近似重复组', () => {
  const t = makeTempStore();
  try {
    addMemory(t.store, { text: '项目约定甲：统一使用 pnpm 作为包管理器，不要用 npm。' });
    addMemory(t.store, { text: '项目约定甲：统一使用 pnpm 作为包管理器，不要用 yarn。' });
    const result = reviewCandidates(t.store, { limit: 12 });
    assert.ok(result.duplicates.length >= 1, JSON.stringify(result.duplicates));
  } finally {
    t.cleanup();
  }
});
