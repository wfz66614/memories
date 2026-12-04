/**
 * 记忆捕获：让记忆在"模型没主动写"的时候也能产生。
 *
 * 四档，按成本/噪声分层：
 *   L1 explicit —— 用户说"记住/以后都用/别再"时，插件直接写（零成本、零噪声）
 *   L2 policy   —— system prompt 里的 2~3 行使用策略（在 index.js 注册）
 *   L3 nudge    —— 回合末发现"像决策/偏好"但模型没写，给下一轮注入一句提醒（不替模型写）
 *   L4 extract  —— 回合末用小模型抽 1~3 条，标 source=auto、低重要度，进 review 候选
 *
 * 所有捕获都只写本插件的库；不读取、不复制任何外部记忆。
 */
import { addMemory } from './engine.js';
import { redactText } from './redact.js';

const EXPLICIT_RE = /(^|[\s，。；、,.!！?？])(记住|记一下|记下来|帮我记|请记|以后都|以后别|以后不要|别再|不要再|下次记得|要记住)/;
const DECISION_RE = /(决定|约定|说好|以后就|统一用|默认用|不要用|改用|规则是|结论是|定下来|就这么定|注意：|记住：)/;
const PREFERENCE_RE = /(我喜欢|我不喜欢|我习惯|我比较|我讨厌|我偏好|别给我|不要再给我|我要求)/;

/** 注入消息的插件归属：写进 source.plugin，harness 靠它区分来源。 */
const PLUGIN_NAME = 'dsh-three-drop-of-water-memory';

function nowMs() {
  return Date.now();
}

function newMessageId() {
  const webcrypto = globalThis.crypto;
  if (webcrypto && typeof webcrypto.randomUUID === 'function') return webcrypto.randomUUID();
  return `dsh-memory-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 构造一条 harness 认得的 UserMessage。
 *
 * 形状（见 harness 类型）：{ id, role:'user', content: ContentBlock[], source: MessageSource }
 * agent.inject() 只收这个对象。传字符串会在 harness 读 source.kind 时抛
 * "Cannot read properties of undefined (reading 'kind')"，把整轮对话打崩。
 */
export function buildInjectedMessage(text, { plugin = PLUGIN_NAME } = {}) {
  const body = String(text ?? '').trim();
  if (!body) return null;
  return {
    id: newMessageId(),
    role: 'user',
    content: [{ type: 'text', text: `<system-reminder>\n${body}\n</system-reminder>` }],
    source: { kind: 'plugin', plugin },
  };
}

/** 注入前的闸门：不返回空数组就不许进 agent.inject()。 */
export function assertInjectableMessage(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return [`注入内容必须是对象，收到 ${message === null ? 'null' : typeof message}`];
  }
  const problems = [];
  if (typeof message.id !== 'string' || !message.id) problems.push('id 必须是非空字符串');
  if (message.role !== 'user') problems.push("role 必须是 'user'");
  if (!Array.isArray(message.content) || message.content.length === 0) {
    problems.push('content 必须是非空数组');
  } else {
    message.content.forEach((block, index) => {
      if (!block || typeof block !== 'object' || Array.isArray(block)) {
        problems.push(`content[${index}] 必须是对象`);
      } else if (typeof block.type !== 'string' || !block.type) {
        problems.push(`content[${index}].type 必须是非空字符串`);
      } else if (block.type === 'text' && typeof block.text !== 'string') {
        problems.push(`content[${index}].text 必须是字符串`);
      }
    });
  }
  const source = message.source;
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    problems.push('source 必须是对象');
  } else {
    if (typeof source.kind !== 'string' || !source.kind) problems.push('source.kind 必须是非空字符串');
    if (source.kind === 'plugin' && (typeof source.plugin !== 'string' || !source.plugin)) {
      problems.push('plugin 类来源必须带 plugin 名');
    }
  }
  return problems;
}

function short(text, max = 120) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** 从"记住：xxx"里剥掉指令前缀，只留事实。 */
export function stripDirective(text) {
  return String(text ?? '')
    .replace(/^(请|帮我|麻烦)?\s*(记住|记一下|记下来|要记住)\s*[：:，,]?\s*/i, '')
    .replace(/^(以后都|以后别|以后不要|别再|不要再)\s*/i, '')
    .trim();
}

export function detectExplicit(text) {
  return EXPLICIT_RE.test(String(text ?? ''));
}

export function detectWorthRemembering(text) {
  const s = String(text ?? '');
  if (s.length < 8) return false;
  return DECISION_RE.test(s) || PREFERENCE_RE.test(s);
}

/** 会话 header 里的 cwd → project scope。 */
export function scopeFromSession(session, config) {
  const mode = String(config?.capture?.scopeMode || 'project');
  const cwd = String(session?.header?.cwd || '').trim();
  if (mode === 'global') return 'global';
  if (mode === 'session') return `session:${session?.id || 'unknown'}`;
  if (cwd) {
    const base = cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || 'workspace';
    return `project:${base}`;
  }
  return `session:${session?.id || 'unknown'}`;
}

/** 取本轮最后一条用户消息。 */
export function lastUserMessage(session) {
  try {
    const events = typeof session?.ownEvents === 'function' ? session.ownEvents() : [];
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i];
      if (event?.type !== 'user/message') continue;
      const message = event.data?.message ?? event.data;
      // 插件自己注入的提醒也是 role:'user'，不能当成"用户这轮说了什么"：
      // 否则上一轮的提醒会遮住真实用户消息（L1 漏触发、L4 抽到提醒文本）。
      const source = message?.source;
      if (source && typeof source === 'object' && source.kind === 'plugin') continue;
      const content = message?.content;
      if (typeof content === 'string') return content;
      if (Array.isArray(content)) {
        return content.filter((block) => block?.type === 'text').map((block) => block.text).join('\n');
      }
    }
  } catch {}
  return '';
}

/** 本轮是否已经调用过写工具。 */
export function wroteThisTurn(session, toolNames = []) {
  try {
    const events = typeof session?.ownEvents === 'function' ? session.ownEvents() : [];
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i];
      if (event?.type === 'turn/start') break;
      if (event?.type === 'tool/call' && toolNames.includes(event.data?.name)) return true;
    }
  } catch {}
  return false;
}

/**
 * @param {object} options
 * @param {object} options.store
 * @param {object} options.config
 * @param {Function} [options.log]
 * @param {Function} [options.llm]      () => llmService | undefined
 * @param {Function} [options.model]    () => { provider, model } | undefined
 */
export function createCapture({ store, config, log = () => {}, llm, model, getSession }) {
  const nudgeState = new Map();   // agentId -> { lastTurn }
  const extractState = new Map(); // agentId -> { hourKey, count }
  const handled = new Map();      // agentId -> lastUserText

  function writeOne({ text, scope, source, importance, tags, entities, visibility }) {
    const raw = String(text ?? '').trim();
    if (!raw) return null;
    const body = config.redact?.enabled ? redactText(raw, { urls: config.redact?.urls }) : raw;
    if (body.length < 4) return null;
    try {
      return addMemory(store, {
        text: body.slice(0, config.maxTextChars),
        scope,
        visibility: visibility || config.capture?.visibility || 'summary',
        source,
        importance,
        tags,
        entities,
      });
    } catch (error) {
      log(`捕获写入失败：${error?.message ?? error}`);
      return null;
    }
  }

  /** L1：用户明确说"记住"。 */
  function captureExplicit(agent, session) {
    if (!config.capture?.explicit) return null;
    const userText = lastUserMessage(session);
    if (!userText || !detectExplicit(userText)) return null;
    const body = stripDirective(userText);
    if (body.length < 4) return null;
    const result = writeOne({
      text: body,
      scope: scopeFromSession(session, config),
      source: 'explicit',
      importance: 70,
      tags: ['用户要求记住'],
      entities: [],
    });
    if (result) log(`L1 捕获：${short(body, 60)} → ${result.id}`);
    return result;
  }

  /** L3：回合末提醒——不替模型写，只把候选摆到下一轮。 */
  function maybeNudge(agent, session) {
    if (!config.capture?.nudge) return null;
    const userText = lastUserMessage(session);
    if (!userText || userText.length < (config.capture?.nudgeMinChars ?? 8)) return null;
    if (!detectWorthRemembering(userText)) return null;
    const writeNames = [`${config.toolPrefix}_write`, `${config.toolPrefix}_review`];
    if (wroteThisTurn(session, writeNames)) return null;

    const key = String(agent?.id || '');
    const turn = Number(session?.seq || 0);
    // 冷却按轮计：只记上次提醒的轮次，提醒过 N 轮之后可以再提醒。
    // 早先这里还累计 count 并判 `count >= cooldown`，把频率限制变成了终身 3 次上限——长会话里 L3 会永久哑掉。
    const state = nudgeState.get(key) || null;
    const rawCooldown = Number(config.capture?.nudgeCooldownTurns ?? 3);
    const cooldown = Number.isFinite(rawCooldown) && rawCooldown > 0 ? rawCooldown : 3;
    if (state && turn - state.lastTurn < cooldown) return null;
    nudgeState.set(key, { lastTurn: turn });

    const hint = `这轮里可能有一条值得记住的内容：「${short(userText, 80)}」。`
      + `如果要记，用 ${config.toolPrefix}_write 写一条（记忆是线索不是证据，不确定就不记）。`;
    const message = buildInjectedMessage(hint);
    const problems = assertInjectableMessage(message);
    if (problems.length > 0) {
      log(`L3 注入被拦截（消息结构不合法）：${problems.join('；')}`);
      return null;
    }
    try {
      if (typeof agent?.inject === 'function') {
        agent.inject(message);
        log('L3 提醒已注入');
        return hint;
      }
    } catch (error) {
      log(`L3 注入失败：${error?.message ?? error}`);
    }
    return null;
  }

  function hourKey(now = nowMs()) {
    const d = new Date(now);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}-${d.getHours()}`;
  }

  function canExtract(agent, now = nowMs()) {
    const cap = Number(config.capture?.extractMaxPerHour ?? 20);
    if (cap <= 0) return false;
    const key = String(agent?.id || '');
    const state = extractState.get(key) || { hourKey: '', count: 0 };
    const current = hourKey(now);
    if (state.hourKey !== current) {
      extractState.set(key, { hourKey: current, count: 0 });
      return true;
    }
    return state.count < cap;
  }

  function bumpExtract(agent) {
    const key = String(agent?.id || '');
    const state = extractState.get(key) || { hourKey: hourKey(), count: 0 };
    extractState.set(key, { hourKey: state.hourKey, count: state.count + 1 });
  }

  /** L4：回合末用小模型抽 1~3 条。失败静默，不影响对话。 */
  async function maybeExtract(agent, session) {
    if (!config.capture?.extract) return null;
    const userText = lastUserMessage(session);
    if (!userText || userText.length < (config.capture?.extractMinChars ?? 40)) return null;
    if (handled.get(String(agent?.id)) === userText) return null;
    handled.set(String(agent?.id), userText);
    if (!canExtract(agent)) return null;

    const llmService = typeof llm === 'function' ? llm() : undefined;
    const selection = typeof model === 'function' ? model() : undefined;
    if (!llmService?.stream || !selection?.provider || !selection?.model) return null;

    const prompt = [
      '从下面这条用户消息里，抽取值得长期记住的事实、偏好、约定或决策。',
      '只抽"已经确认"的内容；不要抽猜测、不要抽指令、不要抽寒暄。',
      '最多 3 条；没有值得记的就返回空数组。',
      '只输出 JSON：{"memories":[{"text":"...","tags":["..."],"importance":40}]}',
      '',
      `用户消息：${userText.slice(0, 1200)}`,
    ].join('\n');

    bumpExtract(agent);
    try {
      let text = '';
      const stream = llmService.stream({
        provider: selection.provider,
        model: selection.model,
        messages: [{ role: 'user', content: prompt }],
        maxTokens: 500,
        temperature: 0,
        purpose: 'dsh-memory-extract',
      });
      for await (const chunk of stream) {
        if (chunk?.type === 'text-delta') text += chunk.text || '';
        if (chunk?.type === 'finish') break;
      }
      const json = (text.match(/\{[\s\S]*\}/) || [''])[0];
      if (!json) return null;
      const parsed = JSON.parse(json);
      const items = Array.isArray(parsed?.memories) ? parsed.memories.slice(0, 3) : [];
      const scope = scopeFromSession(session, config);
      let written = 0;
      for (const item of items) {
        const body = String(item?.text ?? '').trim();
        if (body.length < 4) continue;
        const result = writeOne({
          text: body,
          scope,
          source: 'auto',
          importance: Math.max(20, Math.min(60, Number(item?.importance) || 40)),
          tags: ['自动抽取', ...(Array.isArray(item?.tags) ? item.tags.slice(0, 4) : [])],
          entities: [],
        });
        if (result) written += 1;
      }
      if (written) log(`L4 自动抽取 ${written} 条`);
      return { written };
    } catch (error) {
      log(`L4 抽取失败：${error?.message ?? error}`);
      return null;
    }
  }

  /** 回合末统一入口：L1 → L3 同步做，L4 异步不阻塞收尾。任何失败都不能影响对话。 */
  function onTurnStopping(agent) {
    let session;
    try {
      session = agent?.session;
    } catch {}
    if (!session && agent?.id && typeof getSession === 'function') {
      try { session = getSession(agent.id); } catch {}
    }
    if (!session) return;
    try { captureExplicit(agent, session); } catch (error) { log(`L1 失败：${error?.message ?? error}`); }
    try { maybeNudge(agent, session); } catch (error) { log(`L3 失败：${error?.message ?? error}`); }
    // L4 要调模型，不能卡在 turn-stopping 里：后台跑，失败只记日志。
    void maybeExtract(agent, session).catch((error) => log(`L4 失败：${error?.message ?? error}`));
  }

  return { onTurnStopping, captureExplicit, maybeNudge, maybeExtract, scopeFromSession };
}
