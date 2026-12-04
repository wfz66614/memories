/**
 * 设置页用的 JSON API（同源 fetch ⇄ 宿主）。
 *
 * 只给本机回环用：非回环直接 403；写操作要求 application/json，跨站预检会被浏览器挡掉。
 * 所有 handler 都是纯函数（参数进、JSON 出），HTTP 只是薄薄一层，方便单测。
 */
import { addMemory, getMemories, listMemories, searchMemories, stats } from './engine.js';
import { applyReview, forgetMemories, reviewCandidates } from './review.js';
import { maintain as runMaintain } from './maint.js';
import { exportMemories } from './export.js';
import { importMemories } from './import.js';

const MAX_BODY = 1024 * 1024 * 4;

/** 排序白名单：和 engine 的 SORTS 对齐，未知值一律回落到 recent。 */
const SORTS = new Set(['recent', 'created', 'oldest', 'importance', 'fading']);
/** 记忆强度档位：clear / fuzzy / dim（见 engine.bandOf）。 */
const BANDS = new Set(['clear', 'fuzzy', 'dim']);

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function clampLimit(value, fallback = 50, max = 200) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.floor(n));
}

function clampOffset(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

export function createApiHandlers({ store, config, log = () => {}, runAutoReview }) {
  function state(query = {}) {
    const scope = String(query.scope || config.defaultScope || 'global');
    const q = String(query.q || '').trim();
    const includeArchived = query.archived === '1' || query.archived === true;
    // scopeMode='scope' 时才真的是“只看这个工作区”，默认仍可读其他工作区的 summary。
    const allScopes = String(query.scopeMode || 'all') !== 'scope';
    const limit = clampLimit(query.limit);
    const offset = clampOffset(query.offset);
    const sort = SORTS.has(String(query.sort)) ? String(query.sort) : 'recent';
    const band = BANDS.has(String(query.band)) ? String(query.band) : '';
    const minImportance = Number(query.minImportance) > 0 ? Math.min(100, Number(query.minImportance)) : 0;
    const base = { scope, allScopes, now: Date.now() };
    let listed;
    let total;
    let hasMore;
    if (q) {
      // 设置页只是“看”：搜索不能抬高 recall_count / R（引擎的 boostRecall 默认 true，
      // 不关掉的话，每翻一次列表都会把命中项变“新”，遗忘曲线就废了）。
      const found = searchMemories(store, { ...base, query: q, limit, offset, boostRecall: false });
      listed = [...(found.items || [])];
      total = Number(found.total) || listed.length;
      hasMore = Boolean(found.hasMore);
      // FTS 搜索只返回活跃记录；勾了“含归档”时用 LIKE 再补一遍归档项。
      // 补充项只挂第一页（否则翻页会重复）。
      if (includeArchived && offset === 0) {
        const seen = new Set(listed.map((item) => item.id));
        const extra = listMemories(store, { ...base, query: q, includeArchived: true, limit });
        for (const item of extra.items || []) if (!seen.has(item.id)) listed.push(item);
        total = Math.max(total, listed.length);
      }
      // band 是算出来的量，搜索路径在内存里筛一遍（搜索页最多 30 条）。
      if (band) {
        listed = listed.filter((item) => item.band === band);
        hasMore = false;
      }
    } else {
      const page = listMemories(store, {
        ...base, query: '', includeArchived, limit, offset, sort, band, minImportance,
      });
      listed = page.items || [];
      total = Number(page.total) || 0;
      hasMore = Boolean(page.hasMore);
    }
    const counts = stats(store);
    // summaryView 是给模型看的精简视图（无 archived/detail）；设置页要完整字段，
    // 所以拿 id 再取一次 recordView，两个视图合并。getMemories 单次最多 20 个 id，分块取。
    const ids = listed.map((item) => item.id);
    const fullItems = [];
    for (let i = 0; i < ids.length; i += 20) {
      const chunk = getMemories(store, ids.slice(i, i + 20), { includeArchived: true, now: base.now });
      fullItems.push(...chunk.items);
    }
    const fullById = new Map(fullItems.map((item) => [item.id, item]));
    return {
      ok: true,
      query: q,
      scope,
      defaultScope: config.defaultScope || 'global',
      includeArchived,
      sort,
      band,
      minImportance,
      total,
      offset,
      limit,
      hasMore,
      stats: counts,
      scopes: counts.scopes || [],
      items: listed.map((summary) => {
        const item = fullById.get(summary.id) || summary;
        return {
          id: item.id,
          title: item.title,
          text: item.text,
          detail: item.detail || '',
          scope: item.scope,
          visibility: item.visibility,
          importance: item.importance,
          emotional: item.emotional,
          tags: item.tags || [],
          core: Boolean(item.core),
          archived: Boolean(item.archived),
          source: item.source,
          created_at: item.created_at,
          last_seen_at: item.last_seen_at,
          recall_count: item.recall_count || 0,
          retrievability: item.retrievability,
          band: item.band,
          score: summary.score,
          reason: summary.reason || '',
          foreign: Boolean(summary.foreign),
          foreignHint: summary.foreignHint || '',
        };
      }),
    };
  }

  function write(body = {}) {
    const result = addMemory(store, {
      text: body.text,
      title: body.title,
      detail: body.detail,
      tags: body.tags,
      entities: body.entities,
      importance: body.importance,
      emotional: body.emotional,
      scope: body.scope ? String(body.scope) : config.defaultScope,
      visibility: body.visibility || config.defaultVisibility,
      source: 'ui',
      speaker: body.speaker,
      saidBy: body.saidBy,
    });
    log(`UI 写入记忆 ${result.id}${result.deduped ? '（去重）' : ''}`);
    return { ok: true, ...result };
  }

  function review(body = {}) {
    if (Array.isArray(body.operations) && body.operations.length) {
      const result = applyReview(store, body.operations, {
        maxOps: Number(config.review?.maxOps ?? 20),
        logger: log,
      });
      return { ok: true, applied: result };
    }
    const candidates = reviewCandidates(store, {
      limit: clampLimit(body.limit, 12, 60),
      dimBelow: config.review.dimBelow,
      duplicatePrefix: config.review.duplicatePrefix,
      coreImportance: config.review.coreImportance,
      coreMentions: config.review.coreMentions,
      now: Date.now(),
    });
    return { ok: true, candidates };
  }

  function forget(body = {}) {
    const ids = asArray(body.ids).map(String).filter(Boolean);
    const result = forgetMemories(store, ids, {
      mode: body.mode === 'delete' ? 'delete' : 'archive',
      reason: String(body.reason || '设置页操作'),
      force: body.force === true,
      now: Date.now(),
    });
    return { ok: true, ...result };
  }

  async function maintain(body = {}) {
    const result = await runMaintain(store, config, {
      force: body.force === true,
      dedupe: body.dedupe !== false,
      logger: log,
    });
    const out = { ...result };
    if (body.reviewNow === true && typeof runAutoReview === 'function') {
      out.autoReview = await runAutoReview({ force: true });
    }
    return { ok: true, ...out };
  }

  function exportData(body = {}) {
    const result = exportMemories(store, config, {
      format: String(body.format || 'jsonl'),
      scope: body.scope ? String(body.scope) : '',
      includeArchived: body.includeArchived === true,
      logger: log,
    });
    return { ok: true, ...result };
  }

  function importData(body = {}) {
    const result = importMemories(store, {
      content: String(body.content || ''),
      format: String(body.format || 'jsonl'),
      scope: body.scope ? String(body.scope) : '',
      logger: log,
    });
    return { ok: true, ...result };
  }

  return { state, write, review, forget, maintain, exportData, importData };
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(body);
}

function isLoopback(req) {
  const address = String(req.socket?.remoteAddress || '');
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function sameOrigin(req) {
  const origin = req.headers?.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === String(req.headers.host || '');
  } catch {
    return false;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch { reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

export function registerMemoryApi({ webServer }, deps) {
  const api = createApiHandlers(deps);
  const log = deps.log ?? (() => {});

  const route = (kind, path, handler) => webServer.register({
    kind,
    path,
    handler: async (req, res) => {
      if (!isLoopback(req)) return json(res, 403, { ok: false, error: '只接受本机访问' });
      if (req.method !== 'GET' && !sameOrigin(req)) {
        return json(res, 403, { ok: false, error: '跨站请求被拒绝' });
      }
      if (req.method !== 'GET') {
        const type = String(req.headers['content-type'] || '').toLowerCase();
        if (!type.includes('application/json')) {
          return json(res, 415, { ok: false, error: '写操作必须是 application/json' });
        }
      }
      try {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const body = req.method === 'GET' ? {} : await readBody(req);
        await handler(url, body, res);
      } catch (error) {
        log(`UI API 失败：${error?.message ?? error}`);
        json(res, Number(error?.status) || 500, { ok: false, error: String(error?.message ?? error) });
      }
    },
  });

  const API_PREFIX = '/dsh-three-drop-of-water-memory/api';

  const disposers = [
    route('prefix', `${API_PREFIX}/state`, async (url, _body, res) => {
      json(res, 200, api.state(Object.fromEntries(url.searchParams.entries())));
    }),
    route('exact', `${API_PREFIX}/write`, async (_url, body, res) => {
      json(res, 200, api.write(body));
    }),
    route('exact', `${API_PREFIX}/review`, async (_url, body, res) => {
      json(res, 200, api.review(body));
    }),
    route('exact', `${API_PREFIX}/forget`, async (_url, body, res) => {
      json(res, 200, api.forget(body));
    }),
    route('exact', `${API_PREFIX}/maintain`, async (_url, body, res) => {
      json(res, 200, await api.maintain(body));
    }),
    route('exact', `${API_PREFIX}/export`, async (_url, body, res) => {
      json(res, 200, api.exportData(body));
    }),
    route('exact', `${API_PREFIX}/import`, async (_url, body, res) => {
      json(res, 200, api.importData(body));
    }),
  ];

  return () => {
    for (const dispose of disposers) {
      try { dispose(); } catch {}
    }
  };
}
