/**
 * 自动自省（夜间整理）：开一个隔离会话，让 agent 自己翻记忆、合并重复、设核心。
 *
 * 为什么单开会话：
 *   · 整理是"慢思考"，塞进正常对话会占 token、打断用户；
 *   · 独立会话有自己的上下文，不会污染正在进行的对话；
 *   · 结果只落在记忆库里，用户下次检索就能看到。
 *
 * 和确定性维护（maint.js）的分工：
 *   · maint：归档/去重/备份，纯 SQL，毫秒级，不调模型；
 *   · auto-review：需要判断"这两条是不是同一件事""哪条值得设核心"，必须模型参与。
 *
 * 失败不影响主流程：拿不到 sessionController、模型不可用、会话创建失败，都只记日志。
 */
import { reviewCandidates } from './review.js';

function nowMs() {
  return Date.now();
}

function dateKey(now = nowMs()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function clockToMin(value, fallback) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!m) return fallback;
  return Math.max(0, Math.min(1439, Number(m[1]) * 60 + Number(m[2])));
}

/** 当前是否在自省时间窗内。跨午夜（23:40 → 00:20）也支持。 */
export function inReviewWindow(config, now = nowMs()) {
  const cfg = config?.autoReview ?? {};
  const start = clockToMin(cfg.start, 23 * 60 + 40);
  const end = clockToMin(cfg.end, 20);
  const d = new Date(now);
  const cur = d.getHours() * 60 + d.getMinutes();
  return start < end ? (cur >= start && cur < end) : (cur >= start || cur < end);
}

/** 今天是否已经跑过。 */
export function reviewedToday(store, now = nowMs()) {
  return String(store.metaGet('last_auto_review_date', '') || '') === dateKey(now);
}

/** 把候选整理成一段给 agent 看的提示词。 */
export function buildReviewPrompt(candidates, config) {
  const prefix = String(config?.toolPrefix ?? 'memory');
  const maxOps = Number(config?.autoReview?.maxOps ?? config?.review?.maxOps ?? 20);
  const parts = [];

  parts.push('【安静整理时间】现在没人找你，你可以翻一翻自己的记忆，想留的留、想淡的就让它淡。');
  parts.push(`规则：只整理、不新增；最多改 ${maxOps} 条；不确定就跳过；整理完直接结束，不要写总结给用户。`);

  if (candidates.dim.length) {
    parts.push('\n【快想不起来的（可归档或设为核心）】');
    for (const item of candidates.dim) {
      parts.push(`- ${item.id}｜R=${item.r}｜重要度 ${item.importance}｜${item.text}`);
    }
  }
  if (candidates.duplicates.length) {
    parts.push('\n【可能重复的（可 merge 成一条）】');
    for (const group of candidates.duplicates) {
      parts.push(`- ${group.map((x) => x.id).join(' / ')}｜${group[0].text}`);
    }
  }
  if (candidates.coreCandidates.length) {
    parts.push('\n【值得长期记住的（可设核心，总量上限 30）】');
    for (const item of candidates.coreCandidates) {
      parts.push(`- ${item.id}｜重要度 ${item.importance}｜被提到 ${item.mentions} 次｜${item.text}`);
    }
  }
  if (candidates.suspicious.length) {
    parts.push('\n【可疑关系（仅参考，不需要处理）】');
    for (const item of candidates.suspicious) {
      parts.push(`- ${item.edge}（confidence ${item.confidence}）`);
    }
  }

  parts.push(`\n用 ${prefix}_review 执行：operations 是数组，op 可取 archive / unarchive / core / un-core / merge（merge 时 ids=[保留的 id, 被合并的 id...]）。`);
  parts.push('注意：merge 的 id 必须是保留项，且不能是核心记忆；不确定就不要动。');
  return parts.join('\n');
}

/**
 * @param {object} options
 * @param {object} options.store
 * @param {object} options.config
 * @param {Function} [options.log]
 * @param {Function} [options.getSessionController]  () => sessionController | undefined
 * @param {Function} [options.onSessionCreated]      (sessionId) => void，用于让 capture 忽略这个会话
 */
export function createAutoReview({ store, config, log = () => {}, getSessionController, onSessionCreated }) {
  let running = false;

  async function run({ force = false, now = nowMs() } = {}) {
    const cfg = config?.autoReview ?? {};
    if (!cfg.enabled) return { ok: false, reason: 'disabled' };
    if (running) return { ok: false, reason: 'running' };
    if (!force) {
      if (!inReviewWindow(config, now)) return { ok: false, reason: 'outside-window' };
      if (reviewedToday(store, now)) return { ok: false, reason: 'already-reviewed-today' };
      // 失败冷却：prompt/create 失败时不写 last_auto_review_date，
      // 若不节流，5 分钟一次的定时器会在同一个时间窗里连开多个空会话。
      const lastAttempt = Number(store.metaGet('last_auto_review_attempt', 0) || 0);
      if (lastAttempt && now - lastAttempt < 30 * 60 * 1000) {
        return { ok: false, reason: 'recent-attempt' };
      }
    }

    const candidates = reviewCandidates(store, {
      limit: 12,
      dimBelow: config.review.dimBelow,
      duplicatePrefix: config.review.duplicatePrefix,
      coreImportance: config.review.coreImportance,
      coreMentions: config.review.coreMentions,
      now,
    });
    const total = candidates.dim.length + candidates.duplicates.length + candidates.coreCandidates.length;
    if (total < Number(cfg.notifyThreshold ?? 5)) {
      return { ok: false, reason: 'too-few-candidates', total };
    }

    const controller = typeof getSessionController === 'function' ? getSessionController() : undefined;
    if (!controller?.create || !controller?.prompt) {
      log('自省跳过：拿不到 sessionController');
      return { ok: false, reason: 'no-session-controller' };
    }

    // 先记账再开工：create/prompt 任何一步失败，都要计入 30 分钟冷却。
    store.metaSet('last_auto_review_attempt', now);
    running = true;
    try {
      const created = await controller.create({
        ...(cfg.cwd ? { cwd: String(cfg.cwd) } : {}),
        ...(cfg.agentPreset ? { agentPreset: String(cfg.agentPreset) } : {}),
      });
      const sessionId = created?.sessionId;
      if (!sessionId) throw new Error('create() 没有返回 sessionId');
      try { onSessionCreated?.(String(sessionId)); } catch {}

      const prompt = buildReviewPrompt(candidates, config);
      // controller.prompt(request, signal) 需要显式 AbortSignal；不传会让宿主读 undefined.throwIfAborted() 报错。
      const signal = typeof AbortSignal?.timeout === 'function'
        ? AbortSignal.timeout(10 * 60 * 1000)
        : new AbortController().signal;
      await controller.prompt({
        requestId: `memory-review-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: prompt }],
      }, signal);

      store.metaSet('last_auto_review_date', dateKey(now));
      store.metaSet('last_auto_review_at', now);
      store.metaSet('last_auto_review_session', String(sessionId));
      log(`自省会话已开：${sessionId}（候选 ${candidates.dim.length} 模糊 / ${candidates.duplicates.length} 重复 / ${candidates.coreCandidates.length} 核心候选）`);
      return { ok: true, sessionId, total, candidates: {
        dim: candidates.dim.length,
        duplicates: candidates.duplicates.length,
        coreCandidates: candidates.coreCandidates.length,
      } };
    } catch (error) {
      log(`自省失败：${error?.message ?? error}`);
      return { ok: false, reason: 'error', error: String(error?.message ?? error) };
    } finally {
      running = false;
    }
  }

  /** 定时检查：每 5 分钟看一次是否进了时间窗。 */
  function startTimer() {
    const interval = setInterval(() => {
      void run({ force: false }).catch((error) => log(`自省检查失败：${error?.message ?? error}`));
    }, 5 * 60 * 1000);
    interval?.unref?.();
    return {
      stop() { if (interval) clearInterval(interval); },
    };
  }

  return { run, startTimer, inReviewWindow, reviewedToday };
}
