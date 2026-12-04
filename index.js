/**
 * dsh-memory —— DSH Host 插件入口。
 *
 * 只做生命周期：打开库、注册 9 个工具、挂维护定时器、卸载时清理。
 */
import fs from 'node:fs';
import path from 'node:path';
import { normalizeConfig, resolveStorePaths, toolName } from './lib/config.js';
import { openStore } from './lib/store.js';
import { createTools, assertToolSchema } from './lib/tools.js';
import { createCapture } from './lib/capture.js';
import { createAutoReview } from './lib/auto-review.js';
import { maintain } from './lib/maint.js';
import { registerMemoryApi } from './lib/api.js';
import { Config } from './lib/config-schema.js';

export { Config };

export const inject = ['tools'];

function makeLogger() {
  return (...args) => {
    try { console.log('[dsh-three-drop-of-water-memory]', ...args); } catch {}
  };
}

export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig);
  const log = makeLogger();

  if (!config.enabled) {
    log('已禁用：不打开库、不注册工具');
    return;
  }

  const paths = resolveStorePaths(config);
  let store;
  try {
    store = openStore({
      dir: paths.dir,
      dbFile: paths.db,
      backupDir: paths.backupDir,
      deletionsFile: paths.deletions,
      backupRetain: config.backup.retain,
      logger: log,
    });
  } catch (error) {
    log('打开记忆库失败：', error?.message ?? error);
    return;
  }

  const toolDefs = createTools({ store, config, log, runAutoReview: (options) => autoReview.run(options) });
  const disposers = [];
  let registered = false;
  let timer = null;
  let stopped = false;
  const registration = [];
  const statusFile = path.join(paths.dir, 'plugin-status.json');

  function writeStatus(note = '') {
    try {
      fs.writeFileSync(statusFile, JSON.stringify({
        at: Date.now(),
        note,
        profile: process.env.DSH_PROFILE || null,
        dataDir: paths.dir,
        registered,
        toolCount: registration.filter((item) => item.ok).length,
        tools: registration,
      }, null, 2), 'utf8');
    } catch {}
  }

  function toolsService(candidate) {
    const candidateTools = candidate ?? null;
    if (candidateTools && typeof candidateTools.register === 'function') return candidateTools;
    return null;
  }

  function registerTools(candidate) {
    if (registered) return;
    const service = toolsService(candidate);
    if (!service) return;
    let count = 0;
    for (const tool of toolDefs) {
      try {
        const existing = typeof service.get === 'function' ? service.get(tool.name) : undefined;
        if (existing) {
          registration.push({ name: tool.name, ok: false, reason: 'exists' });
          log(`工具 ${tool.name} 已存在，跳过注册`);
          continue;
        }
        // 注册前先校验 schema：坏 schema 会被服务端整请求 400 拒掉，
        // 表现是“对话完全没反应”。宁可这个工具不注册，也不要把坏 schema 交出去。
        try {
          assertToolSchema(tool);
        } catch (error) {
          const problems = error?.problems ?? [String(error?.message ?? error)];
          registration.push({ name: tool.name ?? '<unnamed>', ok: false, reason: 'invalid-schema', problems });
          log(`工具 ${tool.name ?? '<unnamed>'} schema 非法，已跳过注册：\n  - ${problems.join('\n  - ')}`);
          continue;
        }
        const dispose = service.register(tool);
        if (typeof dispose === 'function') {
          disposers.push(dispose);
          count += 1;
          registration.push({ name: tool.name, ok: true });
        } else {
          registration.push({ name: tool.name, ok: false, reason: 'register() 未返回 disposer' });
        }
      } catch (error) {
        registration.push({ name: tool.name, ok: false, error: String(error?.message ?? error) });
        log(`工具 ${tool.name} 注册失败：${error?.message ?? error}`);
      }
    }
    registered = count > 0;
    log(`已注册 ${count}/${toolDefs.length} 个工具`);
    writeStatus(`registered ${count}/${toolDefs.length}`);
  }

  // tools 服务可能还没 ACTIVE：先直接试，拿不到就 inject 等就绪。
  try {
    if (ctx?.tools) registerTools(ctx.tools);
  } catch (error) {
    log('读取 ctx.tools 失败：', error?.message ?? error);
  }
  if (!registered && typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['tools'], (sub) => registerTools(sub?.tools ?? (typeof sub?.get === 'function' ? sub.get('tools') : undefined)));
    } catch (error) {
      log('等待 tools 服务失败：', error?.message ?? error);
    }
  }
  if (!registered && typeof ctx?.inject !== 'function') {
    log('没有拿到 tools 服务：工具未注册');
    writeStatus('no tools service and no ctx.inject');
  }

  // ── 自动自省：夜间开一个隔离会话，让 agent 自己翻记忆、合并、设核心 ──────
  const ignoredSessions = new Set();
  const autoReview = createAutoReview({
    store,
    config,
    log,
    getSessionController: () => {
      try { return typeof ctx?.get === 'function' ? ctx.get('sessionController') : undefined; } catch { return undefined; }
    },
    onSessionCreated: (sessionId) => ignoredSessions.add(sessionId),
  });

  let reviewTimer = null;
  if (config.autoReview?.enabled) {
    try {
      reviewTimer = autoReview.startTimer();
      log(`自动自省定时器：${config.autoReview.start}–${config.autoReview.end} 时间窗内每天一次`);
    } catch (error) {
      log(`启动自动自省失败：${error?.message ?? error}`);
    }
  }

  // ── 记忆捕获：让记忆在模型没主动写的时候也能产生 ────────────────────
  const capture = createCapture({
    store,
    config,
    log,
    llm: () => { try { return typeof ctx?.get === 'function' ? ctx.get('llm') : undefined; } catch { return undefined; } },
    model: () => {
      try {
        const service = typeof ctx?.get === 'function' ? ctx.get('agentDefaultModel') : undefined;
        return service?.currentSelection?.();
      } catch { return undefined; }
    },
    getSession: (id) => {
      try {
        const service = typeof ctx?.get === 'function' ? ctx.get('sessions') : undefined;
        return service?.get?.(id);
      } catch { return undefined; }
    },
  });

  if (config.capture?.explicit || config.capture?.nudge || config.capture?.extract) {
    try {
      if (typeof ctx?.on === 'function') {
        ctx.on('agent/turn-stopping', (payload) => {
          if (stopped) return;
          // 自省会话自己不改记忆（避免“整理时又产生新记忆”的递归）
          try {
            const id = String(payload?.agent?.id ?? '');
            if (id && ignoredSessions.has(id)) return;
          } catch {}
          try { capture.onTurnStopping(payload?.agent); } catch (error) { log(`捕获失败：${error?.message ?? error}`); }
        });
        log(`记忆捕获已挂载：explicit=${config.capture.explicit} nudge=${config.capture.nudge} extract=${config.capture.extract}`);
      } else {
        log('ctx.on 不可用：记忆捕获未挂载');
      }
    } catch (error) {
      log(`挂载记忆捕获失败：${error?.message ?? error}`);
    }
  }

  // ── 设置页 JSON API（同源 fetch）────────────────────────────────
  let apiDispose = null;
  function mountApi(webServer) {
    if (!webServer || apiDispose || stopped) return;
    try {
      apiDispose = registerMemoryApi({ webServer }, {
        store,
        config,
        log,
        runAutoReview: (options) => autoReview.run(options),
      });
      log('设置页 API 已挂载：/dsh-three-drop-of-water-memory/api/*');
    } catch (error) {
      log(`挂载设置页 API 失败：${error?.message ?? error}`);
    }
  }
  try {
    mountApi(typeof ctx?.get === 'function' ? ctx.get('webServer') : undefined);
  } catch (error) {
    log(`读取 webServer 失败：${error?.message ?? error}`);
  }
  if (!apiDispose && typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['webServer'], (sub) => {
        mountApi(sub?.webServer ?? (typeof sub?.get === 'function' ? sub.get('webServer') : undefined));
      });
    } catch (error) {
      log(`等待 webServer 失败：${error?.message ?? error}`);
    }
  }

  // 可选的 2~3 行使用策略（不含记忆正文；默认关）。
  const POLICY_TEXT = [
    '记忆使用策略：',
    `- 被问到“以前/上次/之前说过的决定”时，先用 ${toolName(config, 'search')}；确认的稳定事实才用 ${toolName(config, 'write')}。`,
    '- 默认可以检索到其他工作区的记忆；命中 foreign:true 时，回答里要明确说出它来自哪个工作区。',
    '- 记忆是线索不是证据：回答前先核对文件/日志；不确定就说不确定。',
  ].join('\n');
  if (config.promptPolicy.enabled && typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['systemPrompt'], (sub) => {
        const systemPrompt = sub?.systemPrompt ?? (typeof sub?.get === 'function' ? sub.get('systemPrompt') : undefined);
        if (!systemPrompt || typeof systemPrompt.section !== 'function') return;
        try {
          const dispose = systemPrompt.section({
            name: 'dsh-three-drop-of-water-memory:usage',
            order: 1000,
            interpolate: false,
            text: POLICY_TEXT,
          });
          if (typeof dispose === 'function') disposers.push(dispose);
          log('已注册记忆使用策略');
        } catch (error) {
          log('注册记忆使用策略失败：', error?.message ?? error);
        }
      });
    } catch (error) {
      log('等待 systemPrompt 服务失败：', error?.message ?? error);
    }
  }

  function runMaintenance(force = false) {
    if (stopped) return;
    void maintain(store, config, { force, logger: log }).catch((error) => {
      log('维护失败：', error?.message ?? error);
    });
  }

  function startTimer() {
    let initial = null;
    let interval = null;
    const delay = Math.max(0, Number(config.maintain.startupDelayMs) || 0);
    initial = setTimeout(() => runMaintenance(false), delay);
    initial?.unref?.();
    interval = setInterval(() => runMaintenance(false), Math.max(60000, Number(config.maintain.intervalMinutes) * 60000));
    interval?.unref?.();
    log(`维护定时器：启动 ${delay}ms 后首次，每 ${config.maintain.intervalMinutes} 分钟`);
    return {
      stop() {
        if (initial) clearTimeout(initial);
        if (interval) clearInterval(interval);
      },
    };
  }

  try {
    timer = startTimer();
  } catch (error) {
    log('启动维护定时器失败：', error?.message ?? error);
  }

  function dispose() {
    if (stopped) return;
    stopped = true;
    try { timer?.stop?.(); } catch {}
    try { reviewTimer?.stop?.(); } catch {}
    try { apiDispose?.(); } catch {}
    for (const disposeTool of disposers.reverse()) {
      try { disposeTool(); } catch {}
    }
    try { store.close(); } catch {}
    log('已卸载：工具与库已关闭');
  }

  if (typeof ctx?.effect === 'function') {
    ctx.effect(() => dispose, 'dsh-three-drop-of-water-memory: lifecycle');
  }

  log(`就绪：库 ${paths.db}，只读=${config.tools.readOnly}`);
}
