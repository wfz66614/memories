/**
 * Config schema：让用户在 Plugins → dsh-memory → 配置里改，不用手改 profile。
 *
 * schemastery 从 profile 的 node_modules 解析（见 lib/schemastery.js）；
 * 拿不到就返回 undefined，插件照常工作，只是设置页不显示可编辑项。
 *
 * 注意：这里**不声明 volatile**。本插件在 apply 时把配置归一化并缓存，
 * 若把字段标成 volatile，改完不会重启插件、也就不会生效——那是静默失败。
 * 全部走默认的「改配置 → 重建插件」，行为可预期。
 */
import { loadSchemastery } from './schemastery.js';

export function buildConfigSchema() {
  const z = loadSchemastery();
  if (!z) return undefined;

  return z.object({
    enabled: z.boolean().default(true).description('总开关'),

    dataDir: z.string().default('').description('数据目录；空 = ~/.dsh/dsh-three-drop-of-water-memory/<profile>'),
    toolPrefix: z.string().default('memory').description('工具前缀（改完要重载插件）'),

    defaultScope: z.string().default('global').description('写入/检索默认 scope'),
    defaultVisibility: z.union([
      z.const('secret'), z.const('summary'), z.const('public'),
    ]).default('summary').description('默认可见性'),

    maxTextChars: z.number().default(2000).min(100).max(10000)
      .description('单条记忆字数上限'),
    maxActiveRecords: z.number().default(5000).min(100).max(100000)
      .description('活跃记录软上限；超过按 R 归档'),

    search: z.object({
      defaultLimit: z.number().default(8).min(1).max(30).description('默认返回条数'),
      maxLimit: z.number().default(30).min(1).max(100).description('最大返回条数'),
      boostRecall: z.boolean().default(true).description('命中即回补 R'),
      crossScope: z.boolean().default(true).description('默认跨工作区可读 summary'),
      markForeign: z.boolean().default(true).description('跨区命中时带 foreign 标记'),
    }).default({}),

    decay: z.object({
      enabled: z.boolean().default(true).description('每日 R 扫描'),
      hour: z.number().default(4).min(0).max(23).description('几点后执行'),
      archiveBelow: z.number().default(0.15).min(0.01).max(0.99)
        .description('R 低于此值归档（可恢复）'),
    }).default({}),

    dedupe: z.object({
      exact: z.boolean().default(true).description('精确去重'),
    }).default({}),

    review: z.object({
      dimBelow: z.number().default(0.35).min(0.01).max(0.99).description('快模糊阈值'),
      duplicatePrefix: z.number().default(40).min(8).max(200).description('近似重复前缀长度'),
      coreLimit: z.number().default(30).min(1).max(100).description('核心记忆上限'),
      coreImportance: z.number().default(70).min(0).max(100).description('设核心的建议重要度'),
      coreMentions: z.number().default(2).min(1).max(100).description('设核心的建议提及次数'),
      maxOps: z.number().default(20).min(1).max(100).description('一次整理最多操作数'),
    }).default({}),

    maintain: z.object({
      intervalMinutes: z.number().default(30).min(1).max(1440).description('维护间隔（分钟）'),
      startupDelayMs: z.number().default(10000).min(0).max(600000).description('启动后首次维护延迟'),
    }).default({}),

    backup: z.object({
      enabled: z.boolean().default(true).description('每日备份'),
      retain: z.number().default(14).min(1).max(365).description('保留天数'),
    }).default({}),

    redact: z.object({
      enabled: z.boolean().default(true).description('写入脱敏'),
      urls: z.boolean().default(false).description('是否连 URL 一起抹掉'),
    }).default({}),

    tools: z.object({
      readOnly: z.boolean().default(false).description('只读模式'),
    }).default({}),

    promptPolicy: z.object({
      enabled: z.boolean().default(true)
        .description('注册记忆使用策略（2~3 行，不含记忆正文）'),
    }).default({}),

    capture: z.object({
      explicit: z.boolean().default(true).description('L1：用户说“记住”时直接写'),
      nudge: z.boolean().default(true).description('L3：回合末提醒'),
      extract: z.boolean().default(true).description('L4：小模型自动抽取'),
      visibility: z.union([
        z.const('secret'), z.const('summary'), z.const('public'),
      ]).default('secret').description('自动捕获的可见性；默认 secret = 不出本工作区'),
      scopeMode: z.union([
        z.const('project'), z.const('session'), z.const('global'),
      ]).default('project').description('L1/L4 写到哪'),
      extractMaxPerHour: z.number().default(20).min(0).max(500).description('L4 每会话每小时上限'),
      extractMinChars: z.number().default(40).min(4).max(5000).description('L4 只处理多长的消息'),
      nudgeMinChars: z.number().default(8).min(4).max(500).description('L3 最短触发长度'),
      nudgeCooldownTurns: z.number().default(3).min(1).max(100).description('L3 冷却轮数'),
    }).default({}),

    autoReview: z.object({
      enabled: z.boolean().default(true).description('夜间自动自省（开隔离会话）'),
      start: z.string().default('23:40').description('时间窗开始 HH:MM'),
      end: z.string().default('00:20').description('时间窗结束 HH:MM（可跨午夜）'),
      maxOps: z.number().default(20).min(1).max(100).description('一次自省最多改几条'),
      notifyThreshold: z.number().default(5).min(1).max(100).description('候选少于多少就不开会话'),
      cwd: z.string().default('').description('自省会话工作目录；空 = 默认'),
      agentPreset: z.string().default('').description('自省会话 preset；空 = 默认'),
    }).default({}),
  });
}

export const Config = buildConfigSchema();
