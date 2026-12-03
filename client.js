/**
 * dsh-memory —— 客户端半边：DSH 设置里的「记忆库」窗口。
 *
 * 视觉参考鹰角（Arknights）的界面语言：切角面板、细切线、等宽小字标签、
 * 警示琥珀色、扫描线纹理、编号索引。底色与正文继承宿主主题，只额外叠加
 * 少量自有强调色，保证明暗两套主题下都可读。
 *
 * 数据流：本组件 ⇄ /dsh-memory/api/*（同源 fetch）⇄ 宿主进程里的记忆库。
 */
window.__ModuleLoader__.load({
  id: 'dsh-memory',
  factory(require) {
    const React = require('react');
    const {
      createElement: h,
      useCallback,
      useEffect,
      useMemo,
      useRef,
      useState,
    } = React;

    const API = '/dsh-memory/api';

    // ── 文案 ────────────────────────────────────────────────────────
    const ZH = {
      nav: '记忆库',
      kicker: 'DSH / MEMORY ARCHIVE',
      title: '记忆库',
      subtitle: '本地长期记忆 · 可检索 · 会自动遗忘',
      search: '检索记忆',
      searchHint: '关键词，空格分隔；留空列出最近记录',
      scope: '工作区',
      allScopes: '全部工作区',
      archived: '含归档',
      refresh: '刷新',
      newRecord: '新建记录',
      write: '写入',
      cancel: '取消',
      text: '正文',
      textHint: '要记住的那件事，用一句完整的话写',
      tags: '标签',
      tagsHint: '逗号分隔',
      importance: '重要度',
      visibility: '可见性',
      total: '记忆',
      active: '活跃',
      core: '核心',
      archivedCount: '归档',
      nodes: '实体',
      edges: '关系',
      empty: '没有匹配的记录',
      emptyHint: '换个关键词，或者先写一条',
      emptyLib: '库里还是空的',
      emptyLibHint: '写第一条之后，这里会列出来',
      writeFirst: '写入第一条',
      archivedIgnored: '',
      coreMark: '核心',
      archivedMark: '归档',
      secretMark: '机密',
      publicMark: '公开',
      foreignMark: '他处',
      setCore: '设为核心',
      unsetCore: '取消核心',
      archive: '归档',
      restore: '恢复',
      remove: '删除',
      removeConfirm: '真的删除这条记忆？会留一份快照，但默认搜不回来了。',
      maintain: '立即维护',
      reviewNow: '立即自省',
      exporting: '导出中…',
      exportJsonl: '导出 JSONL',
      exportMd: '导出 Markdown',
      lastMaintain: '上次维护',
      lastReview: '上次自省',
      never: '从未',
      loading: '读取中…',
      error: '出错了',
      retry: '重试',
      created: '建立',
      seen: '最近',
      recallTimes: '次召回',
      noTags: '无标签',
      writing: '写入中…',
      working: '处理中…',
      sameExists: '这条已存在，已刷新时间与实体',
      opsHint: '共 %n 条',
      confirmDelete: '确认删除？会留快照，但默认搜不回来。',
      confirmDeleteCore: '这是核心记忆。确认删除？会留快照。',
      confirmYes: '确认',
      confirmNo: '取消',
      coreFirst: '核心记忆要先取消核心才能归档',
      coreLimit: '核心已到 30 条上限，先取消一条',
      notFound: '这条已不在了',
      skippedCore: '被跳过（核心）',
      reviewReasons: {
        'outside-window': '不在自省时间窗内',
        'already-reviewed-today': '今天已经自省过',
        'recent-attempt': '刚试过，30 分钟后自动重试',
        'too-few-candidates': '候选不足，不用整理',
        running: '已经有一轮在跑',
        disabled: '自动自省已关闭',
        'no-session-controller': '宿主没有会话服务',
        error: '自省出错',
      },
    };
    const EN = {
      nav: 'Memory',
      kicker: 'DSH / MEMORY ARCHIVE',
      title: 'Memory',
      subtitle: 'Local long-term memory · searchable · decays on its own',
      search: 'Search',
      searchHint: 'Keywords, space separated; empty lists recent',
      scope: 'Workspace',
      allScopes: 'All workspaces',
      archived: 'Archived',
      refresh: 'Refresh',
      newRecord: 'New record',
      write: 'Write',
      cancel: 'Cancel',
      text: 'Text',
      textHint: 'One complete sentence',
      tags: 'Tags',
      tagsHint: 'Comma separated',
      importance: 'Importance',
      visibility: 'Visibility',
      total: 'Records',
      active: 'Active',
      core: 'Core',
      archivedCount: 'Archived',
      nodes: 'Entities',
      edges: 'Links',
      empty: 'No matching records',
      emptyHint: 'Try another keyword, or write one',
      coreMark: 'CORE',
      archivedMark: 'ARCHIVED',
      secretMark: 'SECRET',
      publicMark: 'PUBLIC',
      foreignMark: 'FOREIGN',
      setCore: 'Set core',
      unsetCore: 'Unset core',
      archive: 'Archive',
      restore: 'Restore',
      remove: 'Delete',
      removeConfirm: 'Delete this record? A snapshot is kept, but search will not find it.',
      maintain: 'Maintain',
      reviewNow: 'Review now',
      exporting: 'Exporting…',
      exportJsonl: 'Export JSONL',
      exportMd: 'Export Markdown',
      lastMaintain: 'Last maintain',
      lastReview: 'Last review',
      never: 'never',
      loading: 'Loading…',
      error: 'Error',
      retry: 'Retry',
      created: 'Created',
      seen: 'Seen',
      recallTimes: 'recalls',
      noTags: 'no tags',
      writing: 'Writing…',
      working: 'Working…',
      sameExists: 'Already existed; time and entities refreshed',
      opsHint: '%n records',
      confirmDelete: 'Delete? A snapshot is kept, but search will not find it.',
      confirmDeleteCore: 'This is a core record. Delete anyway? A snapshot is kept.',
      confirmYes: 'Confirm',
      confirmNo: 'Cancel',
      coreFirst: 'Unset core first, then archive',
      coreLimit: 'Core limit (30) reached; unset one first',
      notFound: 'This record is gone',
      skippedCore: 'skipped (core)',
      reviewReasons: {
        'outside-window': 'outside the review window',
        'already-reviewed-today': 'already reviewed today',
        'recent-attempt': 'recently attempted; retry in 30 min',
        'too-few-candidates': 'not enough candidates',
        running: 'a review is already running',
        disabled: 'auto review is off',
        'no-session-controller': 'host has no session service',
        error: 'review failed',
      },
    };

    let DICT = ZH;
    let tr = (key) => DICT[key] ?? ZH[key] ?? key;

    // ── 工具 ────────────────────────────────────────────────────────
    const pad = (n) => String(n).padStart(2, '0');
    function fmtTime(ms) {
      if (!ms) return tr('never');
      const d = new Date(Number(ms));
      if (Number.isNaN(d.getTime())) return tr('never');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
    function fmtShort(ms) {
      if (!ms) return '—';
      const d = new Date(Number(ms));
      if (Number.isNaN(d.getTime())) return '—';
      return `${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
    }

    async function call(path, { method = 'GET', body } = {}) {
      const options = { method, headers: { accept: 'application/json' } };
      if (body !== undefined) {
        options.headers['content-type'] = 'application/json';
        options.body = JSON.stringify(body);
      }
      const res = await fetch(`${API}${path}`, options);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      return data;
    }

    // ── 样式 ────────────────────────────────────────────────────────
    const CSS = `
.dm-root{
  --dm-ink:var(--dsw-alias-label-primary);
  --dm-dim:var(--dsw-alias-label-secondary);
  --dm-line:var(--dsw-alias-border-l2);
  --dm-line-soft:var(--dsw-alias-border-l1);
  --dm-panel:var(--dsw-alias-bg-layer-1);
  --dm-sunken:var(--dsw-alias-bg-layer-2);
  --dm-amber:#ffb400;
  --dm-amber-text:color-mix(in oklab, var(--dm-amber), var(--dm-ink) 58%);
  --dm-amber-soft:rgba(255,180,0,.14);
  --dm-danger:var(--dsw-alias-state-error-primary);
  --dm-ok:var(--dsw-alias-state-success-primary);
  --dm-mono:"JetBrains Mono","Cascadia Mono",Consolas,"SF Mono",ui-monospace,monospace;
  max-width:1080px;margin:0 auto;color:var(--dm-ink);
  font-size:13px;line-height:20px;
  font-variant-numeric:tabular-nums;
}
.dm-root *{box-sizing:border-box}
.dm-cut{clip-path:polygon(0 0,calc(100% - 14px) 0,100% 14px,100% 100%,14px 100%,0 calc(100% - 14px))}
.dm-cut-sm{clip-path:polygon(0 0,calc(100% - 9px) 0,100% 9px,100% 100%,0 100%)}

.dm-head{
  position:relative;padding:20px 22px 16px;margin-bottom:14px;
  border:1px solid var(--dm-line);background:var(--dm-panel);
  background-image:repeating-linear-gradient(0deg,rgba(255,180,0,.028) 0 1px,transparent 1px 3px);
}
.dm-head:before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--dm-amber)}
.dm-kicker{
  font-family:var(--dm-mono);font-size:10px;letter-spacing:.26em;text-transform:uppercase;
  color:var(--dm-dim);margin:0 0 6px;display:flex;align-items:center;gap:8px;
}
.dm-kicker i{display:inline-block;width:26px;height:1px;background:var(--dm-amber);opacity:.85}
.dm-title{
  margin:0;font-size:23px;line-height:30px;font-weight:700;letter-spacing:.06em;
  display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;
}
.dm-title em{
  font-style:normal;font-family:var(--dm-mono);font-size:10px;letter-spacing:.2em;
  color:var(--dm-amber-text);border:1px solid var(--dm-amber);padding:2px 6px;vertical-align:middle;
}
.dm-sub{margin:6px 0 0;color:var(--dm-dim);font-size:12px}
.dm-head-right{position:absolute;right:18px;top:18px;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;max-width:52%}
.dm-chip{
  font-family:var(--dm-mono);font-size:10px;letter-spacing:.1em;text-transform:uppercase;
  border:1px solid var(--dm-line);color:var(--dm-dim);padding:3px 7px;display:inline-flex;align-items:center;gap:5px;
}
.dm-chip b{color:var(--dm-ink);font-weight:600;font-size:11px}
.dm-chip i{width:5px;height:5px;background:var(--dm-amber);display:inline-block}
.dm-chip.ok i{background:var(--dm-ok)}
.dm-chip.warn i{background:var(--dm-amber)}

.dm-stats{display:grid;grid-template-columns:repeat(6,1fr);gap:0;border:1px solid var(--dm-line);margin-bottom:14px;background:var(--dm-panel)}
.dm-stat{padding:10px 12px;border-right:1px solid var(--dm-line-soft);position:relative}
.dm-stat:last-child{border-right:0}
.dm-stat span{display:block;font-family:var(--dm-mono);font-size:9px;letter-spacing:.2em;text-transform:uppercase;color:var(--dm-dim);margin-bottom:2px}
.dm-stat b{font-size:19px;font-weight:600;letter-spacing:.02em}

.dm-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
.dm-input{
  flex:1 1 220px;min-width:160px;padding:8px 10px;font:inherit;font-size:13px;
  color:var(--dm-ink);background:var(--dm-sunken);border:1px solid var(--dm-line);outline:none;
}
.dm-input:focus{border-color:var(--dm-amber)}
.dm-input::placeholder{color:var(--dm-dim);opacity:.7}
.dm-select{
  padding:8px 10px;font:inherit;font-size:12px;color:var(--dm-ink);
  background:var(--dm-sunken);border:1px solid var(--dm-line);outline:none;min-width:120px;
}
.dm-btn{
  font:inherit;font-size:12px;letter-spacing:.06em;padding:8px 14px;cursor:pointer;
  color:var(--dm-ink);background:transparent;border:1px solid var(--dm-line);
  transition:background .12s,border-color .12s,color .12s;white-space:nowrap;
}
.dm-btn:hover:not(:disabled){border-color:var(--dm-amber);color:var(--dm-amber-text)}
.dm-btn:disabled{opacity:.45;cursor:default}
.dm-btn.primary{background:var(--dm-amber);border-color:var(--dm-amber);color:#101215;font-weight:600}
.dm-btn.primary:hover:not(:disabled){background:#ffc333;color:#101215}
.dm-btn.danger:hover:not(:disabled){border-color:var(--dm-danger);color:var(--dm-danger)}
.dm-btn.ghost{border-color:transparent;color:var(--dm-dim);padding:8px 10px}
.dm-btn.ghost:hover:not(:disabled){color:var(--dm-amber-text)}
.dm-toggle{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dm-dim);cursor:pointer;user-select:none}
.dm-toggle input{accent-color:var(--dm-amber)}

.dm-list{display:flex;flex-direction:column;gap:8px}
.dm-card{
  position:relative;border:1px solid var(--dm-line);background:var(--dm-panel);
  padding:12px 14px 12px 16px;display:flex;gap:12px;align-items:flex-start;
}
.dm-card:before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--dm-line)}
.dm-card.core:before{background:var(--dm-amber)}
.dm-card.archived:before{background:var(--dm-dim)}
.dm-idx{
  font-family:var(--dm-mono);font-size:10px;color:var(--dm-dim);letter-spacing:.06em;
  min-width:34px;padding-top:3px;text-align:right;
}
.dm-body{flex:1;min-width:0}
.dm-meta{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:5px}
.dm-tag{
  font-family:var(--dm-mono);font-size:9px;letter-spacing:.14em;text-transform:uppercase;
  padding:2px 6px;border:1px solid var(--dm-line);color:var(--dm-dim);
}
.dm-tag.core{border-color:var(--dm-amber);color:var(--dm-amber-text)}
.dm-tag.danger{border-color:var(--dm-danger);color:var(--dm-danger)}
.dm-tag.ok{border-color:var(--dm-ok);color:var(--dm-ok)}
.dm-text{margin:0;font-size:13.5px;line-height:21px;word-break:break-word}
.dm-card.archived .dm-text{text-decoration:line-through;text-decoration-color:var(--dm-dim)}
.dm-foot{
  display:flex;gap:10px;flex-wrap:wrap;margin-top:6px;
  font-family:var(--dm-mono);font-size:10px;letter-spacing:.05em;color:var(--dm-dim);
}
.dm-actions{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;align-items:flex-start;max-width:270px}
.dm-mini{
  font:inherit;font-family:var(--dm-mono);font-size:10px;letter-spacing:.08em;text-transform:uppercase;
  padding:4px 7px;cursor:pointer;color:var(--dm-dim);background:transparent;
  border:1px solid var(--dm-line-soft);white-space:nowrap;
}
.dm-mini:hover{border-color:var(--dm-amber);color:var(--dm-amber-text)}
.dm-mini.danger{color:var(--dm-danger);border-color:var(--dm-danger);margin-left:6px}
.dm-mini.danger:hover{background:var(--dm-danger);color:var(--dm-panel)}

.dm-empty{border:1px dashed var(--dm-line);padding:34px 16px;text-align:center;color:var(--dm-dim)}
.dm-empty b{display:block;font-size:14px;color:var(--dm-ink);margin-bottom:4px;letter-spacing:.04em}

.dm-form{border:1px solid var(--dm-amber);background:var(--dm-panel);padding:16px;margin-bottom:12px}
.dm-form h3{margin:0 0 10px;font-size:12px;font-family:var(--dm-mono);letter-spacing:.2em;text-transform:uppercase;color:var(--dm-amber-text)}
.dm-field{margin-bottom:10px}
.dm-field label{display:block;font-family:var(--dm-mono);font-size:9px;letter-spacing:.18em;text-transform:uppercase;color:var(--dm-dim);margin-bottom:4px}
.dm-area{
  width:100%;min-height:64px;resize:vertical;padding:8px 10px;font:inherit;font-size:13px;
  color:var(--dm-ink);background:var(--dm-sunken);border:1px solid var(--dm-line);outline:none;
}
.dm-area:focus{border-color:var(--dm-amber)}
.dm-row{display:flex;gap:10px;flex-wrap:wrap}
.dm-row > *{flex:1 1 140px;min-width:120px}
.dm-hint{font-size:11px;color:var(--dm-dim);margin-top:3px}

.dm-footbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:14px;padding-top:12px;border-top:1px solid var(--dm-line-soft)}
.dm-status{font-family:var(--dm-mono);font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--dm-dim);margin-left:auto}
.dm-status.ok{color:var(--dm-ok)}
.dm-status.bad{color:var(--dm-danger)}
.dm-danger-text{color:var(--dm-danger);font-size:12px;margin-top:8px}

.dm-confirm{
  display:flex;gap:8px;align-items:center;flex-wrap:wrap;
  margin-top:8px;padding:6px 8px;border:1px solid var(--dm-danger);
  font-size:12px;color:var(--dm-ink);background:var(--dm-sunken);
}
.dm-confirm span{flex:1 1 200px}

@media (max-width:900px){
  .dm-head-right{position:static;max-width:none;margin-top:10px;justify-content:flex-start}
}
@media (max-width:720px){
  .dm-stats{grid-template-columns:repeat(3,1fr)}
  .dm-stat:nth-child(3n){border-right:0}
  .dm-card{flex-wrap:wrap}
  .dm-body{flex:1 1 100%}
  .dm-idx{min-width:24px}
  .dm-actions{max-width:none;justify-content:flex-start;flex:1 1 100%;padding-left:36px}
}
`;

    // ── 组件 ────────────────────────────────────────────────────────
    function useStyleTag() {
      useEffect(() => {
        const style = document.createElement('style');
        style.setAttribute('data-dsh-memory', '1');
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => { style.remove(); };
      }, []);
    }

    function Stat({ label, value }) {
      return h('div', { className: 'dm-stat' },
        h('span', null, label),
        h('b', null, value));
    }

    function MemoryCard({ item, index, busy, pendingDelete, onAction, onConfirmDelete, onCancelDelete }) {
      const marks = [];
      if (item.core) marks.push(h('i', { key: 'core', className: 'dm-tag core' }, tr('coreMark')));
      if (item.archived) marks.push(h('i', { key: 'arch', className: 'dm-tag' }, tr('archivedMark')));
      if (item.visibility === 'secret') marks.push(h('i', { key: 'sec', className: 'dm-tag danger' }, tr('secretMark')));
      if (item.visibility === 'public') marks.push(h('i', { key: 'pub', className: 'dm-tag ok' }, tr('publicMark')));
      if (item.foreign) marks.push(h('i', { key: 'fr', className: 'dm-tag' }, tr('foreignMark')));

      const meta = h('div', { className: 'dm-meta' },
        h('i', { className: 'dm-tag' }, item.scope || 'global'),
        ...marks,
        item.importance >= 70 ? h('i', { className: 'dm-tag' }, `IMP ${item.importance}`) : null);

      const foot = h('div', { className: 'dm-foot' },
        h('span', null, `${tr('created')} ${fmtShort(item.created_at)}`),
        h('span', null, `${tr('seen')} ${fmtShort(item.last_seen_at)}`),
        h('span', null, `${item.recall_count} ${tr('recallTimes')}`),
        (item.tags && item.tags.length)
          ? h('span', null, item.tags.join(' / '))
          : h('span', null, tr('noTags')));

      const body = h('div', { className: 'dm-body' },
        meta,
        h('p', { className: 'dm-text' }, item.text),
        foot,
        pendingDelete
          ? h('div', { className: 'dm-confirm' },
            h('span', null, item.core ? tr('confirmDeleteCore') : tr('confirmDelete')),
            h('button', { className: 'dm-mini danger', disabled: busy, onClick: () => onConfirmDelete(item) }, tr('confirmYes')),
            h('button', { className: 'dm-mini', disabled: busy, onClick: onCancelDelete }, tr('confirmNo')))
          : null);

      const actions = h('div', { className: 'dm-actions' },
        h('button', {
          className: 'dm-mini',
          disabled: busy,
          onClick: () => onAction(item.core ? 'un-core' : 'core', item),
        }, item.core ? tr('unsetCore') : tr('setCore')),
        item.archived
          ? h('button', { className: 'dm-mini', disabled: busy, onClick: () => onAction('unarchive', item) }, tr('restore'))
          : h('button', { className: 'dm-mini', disabled: busy, onClick: () => onAction('archive', item) }, tr('archive')),
        h('button', { className: 'dm-mini danger', disabled: busy, onClick: () => onAction('delete', item) }, tr('remove')));

      const className = `dm-card dm-cut-sm${item.core ? ' core' : ''}${item.archived ? ' archived' : ''}`;
      return h('div', { className }, h('div', { className: 'dm-idx' }, `#${pad(index + 1)}`), body, actions);
    }

    function MemorySection() {
      useStyleTag();
      const [data, setData] = useState(null);
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const [notice, setNotice] = useState('');
      const [q, setQ] = useState('');
      const [appliedQ, setAppliedQ] = useState('');
      const [scope, setScope] = useState('');
      const [includeArchived, setIncludeArchived] = useState(false);
      const [reloadToken, setReloadToken] = useState(0);
      const [composing, setComposing] = useState(false);
      const [pendingDelete, setPendingDelete] = useState('');
      const [form, setForm] = useState({ text: '', tags: '', importance: 50, visibility: 'summary' });
      const debounceRef = useRef(null);
      const latest = useRef({ appliedQ: '', scope: '', includeArchived: false });
      latest.current = { appliedQ, scope, includeArchived };

      // 唯一的数据读取入口：受控于 (appliedQ, scope, includeArchived, reloadToken)。
      const load = useCallback(async () => {
        const params = new URLSearchParams();
        const now = latest.current;
        if (now.appliedQ) params.set('q', now.appliedQ);
        if (now.scope) {
          params.set('scope', now.scope);
          params.set('scopeMode', 'scope');
        }
        if (now.includeArchived) params.set('archived', '1');
        setLoading(true);
        try {
          const result = await call(`/state?${params.toString()}`);
          setData(result);
          setError('');
        } catch (err) {
          setError(String(err?.message ?? err));
        } finally {
          setLoading(false);
        }
      }, []);

      useEffect(() => { void load(); }, [load, appliedQ, scope, includeArchived, reloadToken]);

      const onSearch = useCallback((value) => {
        setQ(value);
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => setAppliedQ(value), 260);
      }, []);

      useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

      // 把后端结果翻译成“真的成功了 / 为什么没成功”，不要一律打勾。
      const describeResult = useCallback((action, result) => {
        if (!result) return { ok: false, text: tr('error') };
        if (action === 'forget') {
          const skipped = result.skipped || [];
          if (skipped.length) {
            const reason = String(skipped[0].reason || '');
            return { ok: false, text: reason === 'core' ? tr('coreFirst') : reason };
          }
          if ((result.missing || []).length) return { ok: false, text: tr('notFound') };
          return { ok: true, text: '' };
        }
        if (action === 'review') {
          const applied = result.applied || [];
          const failed = applied.find((x) => x.error);
          if (failed) {
            const code = String(failed.error ?? '');
            if (code.includes('CORE_LIMIT') || code.includes('核心上限')) return { ok: false, text: tr('coreLimit') };
            if (code.includes('NOT_FOUND')) return { ok: false, text: tr('notFound') };
            return { ok: false, text: code };
          }
          const warning = applied.find((x) => x.warning);
          return { ok: true, text: warning ? String(warning.warning) : '' };
        }
        if (action === 'maintain') {
          const base = `归档 ${result.archived ?? 0} · 去重 ${result.deduped ?? 0} · ${result.durationMs ?? 0}ms`;
          const review = result.autoReview;
          if (review && review.ok === false) {
            const reasons = tr('reviewReasons') || {};
            return { ok: false, text: `${base} · ${tr('reviewNow')}：${reasons[review.reason] || review.reason}` };
          }
          if (review && review.ok) return { ok: true, text: `${base} · ${tr('reviewNow')} ✓` };
          return { ok: true, text: base };
        }
        if (action === 'export') {
          if (!result.path) return { ok: false, text: tr('error') };
          return { ok: true, text: `${result.records ?? 0} 条 → ${result.path}` };
        }
        if (action === 'write') {
          return { ok: true, text: result.deduped ? tr('sameExists') : '' };
        }
        return { ok: true, text: '' };
      }, []);

      const run = useCallback(async (fn, label, action) => {
        setBusy(true);
        setError('');
        setNotice(`${label}…`);
        try {
          const result = await fn();
          const verdict = describeResult(action, result);
          if (verdict.ok) {
            setNotice(verdict.text ? `${label} ✓ · ${verdict.text}` : `${label} ✓`);
          } else {
            setNotice('');
            setError(`${label}：${verdict.text}`);
          }
          setReloadToken((n) => n + 1);
          return verdict.ok ? result : null;
        } catch (err) {
          setNotice('');
          setError(`${label}：${String(err?.message ?? err)}`);
          return null;
        } finally {
          setBusy(false);
        }
      }, [describeResult]);

      const onAction = useCallback(async (action, item) => {
        setPendingDelete('');
        if (action === 'delete') {
          setPendingDelete(item.id);
          return;
        }
        if (action === 'archive') {
          if (item.core) { setError(tr('coreFirst')); return; }
          await run(() => call('/forget', { method: 'POST', body: { ids: [item.id], mode: 'archive', reason: '设置页归档' } }), tr('archive'), 'forget');
          return;
        }
        const label = action === 'core' ? tr('setCore') : action === 'un-core' ? tr('unsetCore') : tr('restore');
        await run(() => call('/review', {
          method: 'POST',
          body: { operations: [{ op: action, id: item.id }] },
        }), label, 'review');
      }, [run]);

      const confirmDelete = useCallback(async (item) => {
        setPendingDelete('');
        await run(() => call('/forget', {
          method: 'POST',
          // 只有核心记忆才显式 force；普通记忆仍走后端的保护逻辑。
          body: { ids: [item.id], mode: 'delete', force: item.core === true, reason: '设置页删除' },
        }), tr('remove'), 'forget');
      }, [run]);

      const submit = useCallback(async () => {
        const text = form.text.trim();
        if (!text) return;
        const result = await run(() => call('/write', {
          method: 'POST',
          body: {
            text,
            scope: scope || undefined,
            tags: form.tags.split(/[,，]/).map((x) => x.trim()).filter(Boolean),
            importance: Number.isFinite(Number(form.importance)) ? Number(form.importance) : 50,
            visibility: form.visibility,
          },
        }), tr('write'), 'write');
        // 只有写成功才清空；失败时把用户写的内容留着。
        if (result) {
          setForm({ text: '', tags: '', importance: 50, visibility: 'summary' });
          setComposing(false);
        }
      }, [form, run, scope]);

      const stats = data?.stats;
      const items = data?.items || [];
      const scopes = useMemo(() => {
        const list = (data?.scopes || []).map((row) => row.scope).filter(Boolean);
        return Array.from(new Set(list));
      }, [data]);

      return h('div', { className: 'dm-root' },
        h('header', { className: 'dm-head dm-cut' },
          h('p', { className: 'dm-kicker' }, h('i'), tr('kicker')),
          h('h1', { className: 'dm-title' }, tr('title'), h('em', null, 'ARCHIVE')),
          h('p', { className: 'dm-sub' }, tr('subtitle')),
          h('div', { className: 'dm-head-right' },
            h('span', { className: 'dm-chip' }, h('i'), 'MODE ', h('b', null, 'LOCAL')),
            h('span', { className: 'dm-chip ok' }, h('i'), 'AUTO-REVIEW ', h('b', null, lastReviewShort(stats))),
            h('span', { className: 'dm-chip warn' }, h('i'), 'MAINTAIN ', h('b', null, lastMaintainShort(stats))))),

        h('div', { className: 'dm-stats' },
          h(Stat, { label: tr('total'), value: stats ? stats.counts.memories : '—' }),
          h(Stat, { label: tr('active'), value: stats ? stats.counts.active : '—' }),
          h(Stat, { label: tr('core'), value: stats ? stats.counts.core : '—' }),
          h(Stat, { label: tr('archivedCount'), value: stats ? stats.counts.archived : '—' }),
          h(Stat, { label: tr('nodes'), value: stats ? stats.counts.nodes : '—' }),
          h(Stat, { label: tr('edges'), value: stats ? stats.counts.edges : '—' })),

        h('div', { className: 'dm-bar' },
          h('input', {
            className: 'dm-input',
            placeholder: tr('searchHint'),
            value: q,
            onChange: (e) => onSearch(e.target.value),
            'aria-label': tr('search'),
          }),
          h('select', {
            className: 'dm-select',
            value: scope,
            onChange: (e) => { setScope(e.target.value); },
            'aria-label': tr('scope'),
          },
            h('option', { value: '' }, tr('allScopes')),
            ...scopes.map((s) => h('option', { key: s, value: s }, s))),
          h('label', { className: 'dm-toggle' },
            h('input', {
              type: 'checkbox',
              checked: includeArchived,
              onChange: (e) => { setIncludeArchived(e.target.checked); },
            }),
            tr('archived')),
          h('button', { className: 'dm-btn', disabled: loading, onClick: () => void load() }, tr('refresh')),
          h('button', { className: 'dm-btn primary', onClick: () => setComposing((v) => !v) }, tr('newRecord'))),

        composing ? h('div', { className: 'dm-form dm-cut-sm' },
          h('h3', null, tr('newRecord')),
          h('div', { className: 'dm-field' },
            h('label', null, tr('text')),
            h('textarea', {
              className: 'dm-area',
              value: form.text,
              placeholder: tr('textHint'),
              onChange: (e) => setForm({ ...form, text: e.target.value }),
            })),
          h('div', { className: 'dm-row' },
            h('div', { className: 'dm-field' },
              h('label', null, tr('tags')),
              h('input', {
                className: 'dm-input',
                style: { width: '100%' },
                value: form.tags,
                placeholder: tr('tagsHint'),
                onChange: (e) => setForm({ ...form, tags: e.target.value }),
              })),
            h('div', { className: 'dm-field' },
              h('label', null, `${tr('importance')} ${form.importance}`),
              h('input', {
                type: 'range', min: 0, max: 100, step: 5,
                value: form.importance,
                onChange: (e) => setForm({ ...form, importance: Number(e.target.value) }),
                style: { width: '100%', accentColor: 'var(--dm-amber)' },
              })),
            h('div', { className: 'dm-field' },
              h('label', null, tr('visibility')),
              h('select', {
                className: 'dm-select',
                style: { width: '100%' },
                value: form.visibility,
                onChange: (e) => setForm({ ...form, visibility: e.target.value }),
              },
                h('option', { value: 'summary' }, 'summary'),
                h('option', { value: 'public' }, 'public'),
                h('option', { value: 'secret' }, 'secret')))),
          h('div', { className: 'dm-bar', style: { marginBottom: 0 } },
            h('button', { className: 'dm-btn primary', disabled: busy || !form.text.trim(), onClick: () => void submit() }, busy ? tr('writing') : tr('write')),
            h('button', { className: 'dm-btn ghost', onClick: () => setComposing(false) }, tr('cancel')))) : null,

        error ? h('div', { className: 'dm-danger-text' },
          `${error}`,
          h('button', {
            className: 'dm-btn',
            style: { marginLeft: '10px', padding: '3px 10px' },
            disabled: loading,
            onClick: () => setReloadToken((n) => n + 1),
          }, tr('retry'))) : null,

        h('div', { className: 'dm-list' },
          loading && !items.length
            ? h('div', { className: 'dm-empty' }, h('b', null, tr('loading')))
            : items.length
              ? items.map((item, index) => h(MemoryCard, {
                key: item.id, item, index, busy,
                pendingDelete: pendingDelete === item.id,
                onAction, onConfirmDelete: confirmDelete, onCancelDelete: () => setPendingDelete(''),
              }))
              : stats && stats.counts.memories === 0
                ? h('div', { className: 'dm-empty dm-cut-sm' },
                  h('b', null, tr('emptyLib')),
                  h('span', null, tr('emptyLibHint')),
                  h('div', { style: { marginTop: '12px' } },
                    h('button', { className: 'dm-btn primary', onClick: () => setComposing(true) }, tr('writeFirst'))))
                : h('div', { className: 'dm-empty dm-cut-sm' },
                  h('b', null, tr('empty')),
                  h('span', null, tr('emptyHint')))),

        h('div', { className: 'dm-footbar' },
          h('button', {
            className: 'dm-btn',
            disabled: busy,
            onClick: () => void run(() => call('/maintain', { method: 'POST', body: { force: true } }), tr('maintain'), 'maintain'),
          }, busy ? tr('working') : tr('maintain')),
          h('button', {
            className: 'dm-btn',
            disabled: busy,
            onClick: () => void run(() => call('/maintain', { method: 'POST', body: { force: true, reviewNow: true } }), tr('reviewNow'), 'maintain'),
          }, busy ? tr('working') : tr('reviewNow')),
          h('button', {
            className: 'dm-btn',
            disabled: busy,
            onClick: () => void run(() => call('/export', { method: 'POST', body: { format: 'jsonl' } }), tr('exportJsonl'), 'export'),
          }, tr('exportJsonl')),
          h('button', {
            className: 'dm-btn',
            disabled: busy,
            onClick: () => void run(() => call('/export', { method: 'POST', body: { format: 'markdown' } }), tr('exportMd'), 'export'),
          }, tr('exportMd')),
          h('span', { className: `dm-status${notice ? ' ok' : ''}${error ? ' bad' : ''}` },
            error || notice || (stats ? `${tr('lastMaintain')} ${fmtTime(stats.lastMaintainAt)} · ${tr('lastReview')} ${fmtTime(stats.lastAutoReviewAt)}` : ''))));
    }

    function lastReviewShort(stats) {
      if (!stats?.lastAutoReviewAt) return '—';
      return fmtShort(stats.lastAutoReviewAt);
    }
    function lastMaintainShort(stats) {
      if (!stats?.lastMaintainAt) return '—';
      return fmtShort(stats.lastMaintainAt);
    }

    const inject = ['slots'];

    function apply(ctx) {
      DICT = ZH;
      tr = (key) => DICT[key] ?? ZH[key] ?? key;
      try {
        if (ctx?.locale && typeof ctx.locale.register === 'function') {
          ctx.effect(() => ctx.locale.register('dsh-memory', 'zh', ZH), 'dsh-memory: locale zh');
          ctx.effect(() => ctx.locale.register('dsh-memory', 'en', EN), 'dsh-memory: locale en');
          if (typeof ctx.locale.bind === 'function') {
            const bound = ctx.locale.bind('dsh-memory');
            if (typeof bound === 'function') tr = (key) => bound(key) || ZH[key] || key;
          }
        }
      } catch {}

      ctx.effect(
        () => ctx.slots.inject('settings.section', () => ctx.slots.register(
          { name: 'settings.section', id: 'dsh-memory', order: 17, label: () => tr('nav') },
          MemorySection,
        ), 'dsh-memory: settings section'),
        'dsh-memory: settings section',
      );
    }

    return { inject, apply, MemorySection };
  },
});
