/**
 * dsh-memory 配置：默认值 + 归一化 + 路径解析。
 *
 * 纯函数，不读环境以外的状态；插件与测试共用。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  dataDir: '',
  toolPrefix: 'memory',
  defaultScope: 'global',
  defaultVisibility: 'summary',
  maxTextChars: 2000,
  maxActiveRecords: 5000,
  search: Object.freeze({
    defaultLimit: 8,
    maxLimit: 30,
    boostRecall: true,
    crossScope: true,
    markForeign: true,
  }),
  decay: Object.freeze({
    enabled: true,
    hour: 4,
    archiveBelow: 0.15,
  }),
  dedupe: Object.freeze({ exact: true }),
  review: Object.freeze({
    dimBelow: 0.35,
    duplicatePrefix: 40,
    coreLimit: 30,
    coreImportance: 70,
    coreMentions: 2,
    maxOps: 20,
  }),
  maintain: Object.freeze({
    intervalMinutes: 30,
    startupDelayMs: 10000,
  }),
  backup: Object.freeze({ enabled: true, retain: 14 }),
  redact: Object.freeze({ enabled: true, urls: false }),
  tools: Object.freeze({ readOnly: false }),
  promptPolicy: Object.freeze({ enabled: true }),
  capture: Object.freeze({
    explicit: true,
    nudge: true,
    extract: true,
    visibility: 'secret',
    scopeMode: 'project',
    extractMaxPerHour: 20,
    extractMinChars: 40,
    nudgeMinChars: 8,
    nudgeCooldownTurns: 3,
  }),
  autoReview: Object.freeze({
    enabled: true,
    start: '23:40',
    end: '00:20',
    maxOps: 20,
    notifyThreshold: 5,
    cwd: '',
    agentPreset: '',
  }),
});

const VISIBILITIES = new Set(['secret', 'summary', 'public']);

function num(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function bool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function str(value, fallback) {
  const s = String(value ?? '').trim();
  return s || fallback;
}

function oneOf(value, allowed, fallback) {
  const s = String(value ?? '').trim();
  return allowed.has(s) ? s : fallback;
}

function obj(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/** 把用户配置归一化成可安全使用的值；未知字段忽略。 */
export function normalizeConfig(raw = {}) {
  const r = obj(raw);
  const search = obj(r.search);
  const decay = obj(r.decay);
  const dedupe = obj(r.dedupe);
  const review = obj(r.review);
  const maintain = obj(r.maintain);
  const backup = obj(r.backup);
  const redact = obj(r.redact);
  const tools = obj(r.tools);
  const promptPolicy = obj(r.promptPolicy);
  const capture = obj(r.capture);
  const autoReview = obj(r.autoReview);
  const extract = obj(capture.extract);
  const extractEnabled = typeof capture.extract === 'boolean' ? capture.extract : bool(extract.enabled, DEFAULT_CONFIG.capture.extract);

  return {
    enabled: bool(r.enabled, DEFAULT_CONFIG.enabled),
    dataDir: str(r.dataDir, ''),
    toolPrefix: str(r.toolPrefix, DEFAULT_CONFIG.toolPrefix),
    defaultScope: str(r.defaultScope, DEFAULT_CONFIG.defaultScope),
    defaultVisibility: oneOf(r.defaultVisibility, VISIBILITIES, DEFAULT_CONFIG.defaultVisibility),
    maxTextChars: num(r.maxTextChars, DEFAULT_CONFIG.maxTextChars, 100, 10000),
    maxActiveRecords: num(r.maxActiveRecords, DEFAULT_CONFIG.maxActiveRecords, 100, 100000),
    search: {
      defaultLimit: num(search.defaultLimit, DEFAULT_CONFIG.search.defaultLimit, 1, 30),
      maxLimit: num(search.maxLimit, DEFAULT_CONFIG.search.maxLimit, 1, 100),
      boostRecall: bool(search.boostRecall, DEFAULT_CONFIG.search.boostRecall),
      crossScope: bool(search.crossScope, DEFAULT_CONFIG.search.crossScope),
      markForeign: bool(search.markForeign, DEFAULT_CONFIG.search.markForeign),
    },
    decay: {
      enabled: bool(decay.enabled, DEFAULT_CONFIG.decay.enabled),
      hour: num(decay.hour, DEFAULT_CONFIG.decay.hour, 0, 23),
      archiveBelow: num(decay.archiveBelow, DEFAULT_CONFIG.decay.archiveBelow, 0.01, 0.99),
    },
    dedupe: { exact: bool(dedupe.exact, DEFAULT_CONFIG.dedupe.exact) },
    review: {
      dimBelow: num(review.dimBelow, DEFAULT_CONFIG.review.dimBelow, 0.01, 0.99),
      duplicatePrefix: num(review.duplicatePrefix, DEFAULT_CONFIG.review.duplicatePrefix, 8, 200),
      coreLimit: num(review.coreLimit, DEFAULT_CONFIG.review.coreLimit, 1, 100),
      coreImportance: num(review.coreImportance, DEFAULT_CONFIG.review.coreImportance, 0, 100),
      coreMentions: num(review.coreMentions, DEFAULT_CONFIG.review.coreMentions, 1, 100),
      maxOps: num(review.maxOps, DEFAULT_CONFIG.review.maxOps, 1, 100),
    },
    maintain: {
      intervalMinutes: num(maintain.intervalMinutes, DEFAULT_CONFIG.maintain.intervalMinutes, 1, 1440),
      startupDelayMs: num(maintain.startupDelayMs, DEFAULT_CONFIG.maintain.startupDelayMs, 0, 600000),
    },
    backup: {
      enabled: bool(backup.enabled, DEFAULT_CONFIG.backup.enabled),
      retain: num(backup.retain, DEFAULT_CONFIG.backup.retain, 1, 365),
    },
    redact: {
      enabled: bool(redact.enabled, DEFAULT_CONFIG.redact.enabled),
      urls: bool(redact.urls, DEFAULT_CONFIG.redact.urls),
    },
    tools: { readOnly: bool(tools.readOnly, DEFAULT_CONFIG.tools.readOnly) },
    promptPolicy: { enabled: bool(promptPolicy.enabled, DEFAULT_CONFIG.promptPolicy.enabled) },
    capture: {
      explicit: bool(capture.explicit, DEFAULT_CONFIG.capture.explicit),
      nudge: bool(capture.nudge, DEFAULT_CONFIG.capture.nudge),
      extract: extractEnabled,
      visibility: oneOf(capture.visibility, VISIBILITIES, DEFAULT_CONFIG.capture.visibility),
      scopeMode: oneOf(capture.scopeMode, new Set(['project', 'session', 'global']), DEFAULT_CONFIG.capture.scopeMode),
      extractMaxPerHour: num(
        extract.maxPerHour ?? capture.extractMaxPerHour,
        DEFAULT_CONFIG.capture.extractMaxPerHour, 0, 500,
      ),
      extractMinChars: num(
        extract.minChars ?? capture.extractMinChars,
        DEFAULT_CONFIG.capture.extractMinChars, 4, 5000,
      ),
      nudgeMinChars: num(capture.nudgeMinChars, DEFAULT_CONFIG.capture.nudgeMinChars, 4, 500),
      nudgeCooldownTurns: num(capture.nudgeCooldownTurns, DEFAULT_CONFIG.capture.nudgeCooldownTurns, 1, 100),
    },
    autoReview: {
      enabled: bool(autoReview.enabled, DEFAULT_CONFIG.autoReview.enabled),
      start: str(autoReview.start, DEFAULT_CONFIG.autoReview.start),
      end: str(autoReview.end, DEFAULT_CONFIG.autoReview.end),
      maxOps: num(autoReview.maxOps, DEFAULT_CONFIG.autoReview.maxOps, 1, 100),
      notifyThreshold: num(autoReview.notifyThreshold, DEFAULT_CONFIG.autoReview.notifyThreshold, 1, 100),
      cwd: str(autoReview.cwd, ''),
      agentPreset: str(autoReview.agentPreset, ''),
    },
  };
}

/** 把 `~` / `~/...` 展开到 home；其他路径原样。 */
export function expandHome(value) {
  const s = String(value ?? '');
  if (s === '~') return os.homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.join(os.homedir(), s.slice(2));
  return s;
}

function sanitizeProfile(name) {
  const s = String(name ?? '').trim().replace(/[\\/:*?"<>|]/g, '_');
  return s || 'default';
}

/** 包名同时是数据目录名：默认 ~/.dsh/<包名>/<profile>（按 DSH_PROFILE 隔离）。 */
export const PACKAGE_DIR_NAME = 'dsh-three-drop-of-water-memory';
/** 改名前的目录。老库还在就继续用它，别让用户以为记忆丢了。 */
export const LEGACY_DIR_NAME = 'dsh-memory';

export function resolveDataDir(config = {}, env = process.env) {
  const raw = String(config?.dataDir ?? '').trim();
  if (raw) return path.resolve(expandHome(raw));
  const profile = sanitizeProfile(env?.DSH_PROFILE || 'default');
  const base = path.join(os.homedir(), '.dsh');
  const fresh = path.join(base, PACKAGE_DIR_NAME, profile);
  try {
    const legacy = path.join(base, LEGACY_DIR_NAME, profile);
    // 只在新目录还不存在时回退，避免把新库重新导回旧路径
    if (fs.existsSync(legacy) && !fs.existsSync(fresh)) return legacy;
  } catch {}
  return fresh;
}

/** 解析插件用到的所有路径。 */
export function resolveStorePaths(config = {}, env = process.env) {
  const dir = resolveDataDir(config, env);
  return {
    dir,
    db: path.join(dir, 'memory.db'),
    backupDir: path.join(dir, 'backups'),
    deletions: path.join(dir, 'deletions.jsonl'),
    exports: path.join(dir, 'exports'),
  };
}

/** 工具名前缀：memory -> memory_write；memory_ -> memory_write（不重复下划线）。 */
export function toolName(config, base) {
  const prefix = String(config?.toolPrefix ?? 'memory')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .replace(/_+$/, '') || 'memory';
  return `${prefix}_${base}`;
}
