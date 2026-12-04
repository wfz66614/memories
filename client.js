/**
 * dsh-three-drop-of-water-memory —— 客户端半边：DSH 设置里的「记忆库」窗口。
 *
 * 视觉参考鹰角（Arknights）的界面语言：切角面板、细切线、等宽小字标签、
 * 警示琥珀色、扫描线纹理、编号索引。底色与正文继承宿主主题，只额外叠加
 * 少量自有强调色，保证明暗两套主题下都可读。
 *
 * 数据流：本组件 ⇄ /dsh-three-drop-of-water-memory/api/*（同源 fetch）⇄ 宿主进程里的记忆库。
 */
const PLUGIN_ID = 'dsh-three-drop-of-water-memory';
const API_BASE = `/${PLUGIN_ID}/api`;

window.__ModuleLoader__.load({
  id: PLUGIN_ID,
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

    const API = API_BASE;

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
      titleLabel: '标题',
      titleHint: '留空自动取正文前 40 字',
      detailLabel: '细节',
      detailHint: '补充背景，卡片上会显示',
      entitiesLabel: '实体',
      entitiesHint: '人名 / 项目 / 模块，逗号分隔',
      tags: '标签',
      tagsHint: '逗号分隔',
      importance: '重要度',
      visibility: '可见性',
      targetScope: '写入工作区',
      targetFollow: '默认（{scope}）',
      targetHint: '不选则跟随上方筛选；筛选是「全部」时写入默认工作区',
      visSummary: '摘要',
      visPublic: '公开',
      visSecret: '机密',
      visSummaryHint: '同工作区可读，其他工作区只看摘要',
      visPublicHint: '所有工作区都能读全文',
      visSecretHint: '只在本工作区可见',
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
      clearFilters: '清除筛选',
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
      maintain: '立即维护',
      reviewNow: '立即自省',
      exportJsonl: '导出 JSONL',
      exportMd: '导出 Markdown',
      importBtn: '导入',
      importing: '导入中…',
      lastMaintain: '上次维护',
      lastReview: '上次自省',
      never: '从未',
      loading: '读取中…',
      error: '出错了',
      retry: '重试',
      loadFailed: '读不到记忆库',
      loadFailedHint: '宿主那边没返回数据，库锁着或服务没起来时会这样',
      created: '建立',
      seen: '最近',
      recallTimes: '次召回',
      noTags: '无标签',
      writing: '写入中…',
      working: '处理中…',
      sameExists: '这条已存在，已刷新时间与实体',
      confirmDelete: '确认删除？会留快照，但默认搜不回来。',
      confirmDeleteCore: '这是核心记忆。确认删除？会留快照。',
      confirmYes: '确认',
      confirmNo: '取消',
      coreFirst: '核心记忆要先取消核心才能归档',
      coreLimit: '核心已到 30 条上限，先取消一条',
      notFound: '这条已不在了',
      colon: '：',
      sortLabel: '排序',
      sortRecent: '最近活跃',
      sortCreated: '最新创建',
      sortOldest: '最早创建',
      sortImportance: '重要度',
      sortFading: '最久未看',
      bandLabel: '记忆强度',
      bandAll: '全部强度',
      bandClear: '清晰',
      bandFuzzy: '模糊',
      bandDim: '快忘',
      bandClearHint: '近期用过，还很清楚',
      bandFuzzyHint: '有一阵没提起了，细节在淡',
      bandDimHint: '快要忘记，除非再去碰它',
      showing: '显示 {n} / 共 {total} 条',
      loadMore: '加载更多',
      selectMode: '多选',
      selectExit: '退出多选',
      selectedN: '已选 {n} 条',
      selectAll: '全选本页',
      selectNone: '清空',
      archiveSelected: '批量归档',
      importReply: '新增 {imported} · 合并 {deduped} · 跳过 {skipped}',
      importBadLines: '{n} 行无法解析',
      importTruncated: '超出 5000 条，只导入了前面部分',
      maintainReply: '归档 {archived} · 去重 {deduped} · {ms}ms',
      exportReply: '{n} 条 → {path}',
      modeLabel: '模式',
      modeLocal: '本地',
      autoReviewLabel: '自省',
      maintainLabel: '维护',
      scoreLabel: '评分',
      reasonKeyword: '命中关键词',
      reasonRecent: '本区最近',
      reasonRelated: '关联「{term}」',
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
      titleLabel: 'Title',
      titleHint: 'Leave empty to use the first 40 chars',
      detailLabel: 'Detail',
      detailHint: 'Background context, shown on the card',
      entitiesLabel: 'Entities',
      entitiesHint: 'People / projects / modules, comma separated',
      tags: 'Tags',
      tagsHint: 'Comma separated',
      importance: 'Importance',
      visibility: 'Visibility',
      targetScope: 'Write to',
      targetFollow: 'Default ({scope})',
      targetHint: 'Falls back to the filter above; "All" writes to the default workspace',
      visSummary: 'Summary',
      visPublic: 'Public',
      visSecret: 'Secret',
      visSummaryHint: 'Full text here, summary elsewhere',
      visPublicHint: 'Full text readable from any workspace',
      visSecretHint: 'Only visible in this workspace',
      total: 'Records',
      active: 'Active',
      core: 'Core',
      archivedCount: 'Archived',
      nodes: 'Entities',
      edges: 'Links',
      empty: 'No matching records',
      emptyHint: 'Try another keyword, or write one',
      emptyLib: 'The library is empty',
      emptyLibHint: 'Write the first record and it will show up here',
      writeFirst: 'Write the first one',
      clearFilters: 'Clear filters',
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
      maintain: 'Maintain',
      reviewNow: 'Review now',
      exportJsonl: 'Export JSONL',
      exportMd: 'Export Markdown',
      importBtn: 'Import',
      importing: 'Importing…',
      lastMaintain: 'Last maintain',
      lastReview: 'Last review',
      never: 'never',
      loading: 'Loading…',
      error: 'Error',
      retry: 'Retry',
      loadFailed: 'Cannot read the library',
      loadFailedHint: 'The host returned nothing; the database may be locked or the service down',
      created: 'Created',
      seen: 'Seen',
      recallTimes: 'recalls',
      noTags: 'no tags',
      writing: 'Writing…',
      working: 'Working…',
      sameExists: 'Already existed; time and entities refreshed',
      confirmDelete: 'Delete? A snapshot is kept, but search will not find it.',
      confirmDeleteCore: 'This is a core record. Delete anyway? A snapshot is kept.',
      confirmYes: 'Confirm',
      confirmNo: 'Cancel',
      coreFirst: 'Unset core first, then archive',
      coreLimit: 'Core limit (30) reached; unset one first',
      notFound: 'This record is gone',
      colon: ': ',
      sortLabel: 'Sort',
      sortRecent: 'Recently active',
      sortCreated: 'Newest first',
      sortOldest: 'Oldest first',
      sortImportance: 'Importance',
      sortFading: 'Least recently seen',
      bandLabel: 'Strength',
      bandAll: 'Any strength',
      bandClear: 'Clear',
      bandFuzzy: 'Fuzzy',
      bandDim: 'Fading',
      bandClearHint: 'Used recently, still sharp',
      bandFuzzyHint: 'Not mentioned for a while, details fading',
      bandDimHint: 'Almost forgotten unless touched again',
      showing: '{n} of {total} shown',
      loadMore: 'Load more',
      selectMode: 'Select',
      selectExit: 'Exit selection',
      selectedN: '{n} selected',
      selectAll: 'Select page',
      selectNone: 'Clear',
      archiveSelected: 'Archive selected',
      importReply: 'added {imported} · merged {deduped} · skipped {skipped}',
      importBadLines: '{n} lines unreadable',
      importTruncated: 'over 5000 records, only the first part was imported',
      maintainReply: 'archived {archived} · deduped {deduped} · {ms}ms',
      exportReply: '{n} records → {path}',
      modeLabel: 'Mode',
      modeLocal: 'Local',
      autoReviewLabel: 'Review',
      maintainLabel: 'Maintain',
      scoreLabel: 'Score',
      reasonKeyword: 'keyword hit',
      reasonRecent: 'recent in this scope',
      reasonRelated: 'related to "{term}"',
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

    /** 模板插值：`{n}` 这种占位符，别用 %s 拼字符串。 */
    function fill(template, vars = {}) {
      if (typeof template !== 'string') return '';
      return template.replace(/\{(\w+)\}/g, (whole, key) => (vars[key] === undefined ? whole : String(vars[key])));
    }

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
      // 跨年的记录补上年份，否则「05.17」分不清是今年还是三年前。
      if (d.getFullYear() !== new Date().getFullYear()) {
        return `${String(d.getFullYear()).slice(2)}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
      }
      return `${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
    }

    const TERM_SPLIT = /[\s，。；、？！,.;?!:：()（）[\]【】"'“”‘’]+/;
    function splitTerms(query) {
      return String(query || '')
        .split(TERM_SPLIT)
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 6);
    }

    /** 把命中词包成 <mark>；词多时长的优先，避免短词把长词切碎。 */
    function highlight(text, terms) {
      const source = String(text ?? '');
      if (!terms || !terms.length || !source) return source;
      const escaped = [...terms]
        .sort((a, b) => b.length - a.length)
        .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      let re;
      try {
        re = new RegExp(`(${escaped.join('|')})`, 'gi');
      } catch {
        return source;
      }
      const parts = source.split(re);
      return parts.map((part, index) => (index % 2 === 1
        ? h('mark', { key: `m${index}`, className: 'dm-mark' }, part)
        : part));
    }

    function bandLabel(band) {
      if (band === 'clear') return tr('bandClear');
      if (band === 'fuzzy') return tr('bandFuzzy');
      return tr('bandDim');
    }
    function bandHint(band) {
      if (band === 'clear') return tr('bandClearHint');
      if (band === 'fuzzy') return tr('bandFuzzyHint');
      return tr('bandDimHint');
    }
    function reasonText(reason) {
      const s = String(reason || '');
      if (!s) return '';
      if (s === '命中关键词') return tr('reasonKeyword');
      if (s === '本 scope 最近') return tr('reasonRecent');
      const related = s.match(/^关联[「"](.+)[」"]$/);
      if (related) return fill(tr('reasonRelated'), { term: related[1] });
      return s;
    }
    function visibilityLabel(value) {
      if (value === 'public') return tr('visPublic');
      if (value === 'secret') return tr('visSecret');
      return tr('visSummary');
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
.dm-stat span{display:block;font-family:var(--dm-mono);font-size:9px;letter-spacing:.18em;text-transform:uppercase;color:var(--dm-dim);margin-bottom:2px}
.dm-stat b{font-size:19px;font-weight:600;letter-spacing:.02em}

.dm-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
.dm-bar.filters{margin-bottom:14px}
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
.dm-select.sm{min-width:104px;font-size:11px;padding:7px 8px}
.dm-btn{
  font:inherit;font-size:12px;letter-spacing:.06em;padding:8px 14px;cursor:pointer;
  color:var(--dm-ink);background:transparent;border:1px solid var(--dm-line);
  transition:background .12s,border-color .12s,color .12s;white-space:nowrap;
}
.dm-btn:hover:not(:disabled){border-color:var(--dm-amber);color:var(--dm-amber-text)}
.dm-btn:disabled{opacity:.45;cursor:default}
.dm-btn.primary{background:var(--dm-amber);border-color:var(--dm-amber);color:#101215;font-weight:600}
.dm-btn.primary:hover:not(:disabled){background:#ffc333;color:#101215}
.dm-btn.primary:disabled{background:transparent;border-color:var(--dm-line);color:var(--dm-dim);opacity:1}
.dm-btn.on{border-color:var(--dm-amber);color:var(--dm-amber-text);background:var(--dm-amber-soft)}
.dm-btn.danger:hover:not(:disabled){border-color:var(--dm-danger);color:var(--dm-danger)}
.dm-btn.ghost{border-color:transparent;color:var(--dm-dim);padding:8px 10px}
.dm-btn.ghost:hover:not(:disabled){color:var(--dm-amber-text)}
.dm-toggle{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dm-dim);cursor:pointer;user-select:none}
.dm-toggle input{accent-color:var(--dm-amber)}

.dm-listhead{
  display:flex;align-items:center;gap:10px;margin:0 0 8px;
  font-family:var(--dm-mono);font-size:10px;letter-spacing:.12em;color:var(--dm-dim);
}
.dm-listhead .dm-spacer{flex:1}
.dm-list{display:flex;flex-direction:column;gap:8px}
.dm-list.is-loading{opacity:.55;transition:opacity .12s}
.dm-card{
  position:relative;border:1px solid var(--dm-line);background:var(--dm-panel);
  padding:12px 14px 12px 16px;display:flex;gap:12px;align-items:flex-start;
}
.dm-card:before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--dm-line)}
.dm-card.core:before{background:var(--dm-amber)}
.dm-card.archived:before{background:var(--dm-dim)}
.dm-card.selected{border-color:var(--dm-amber)}
.dm-idx{
  font-family:var(--dm-mono);font-size:10px;color:var(--dm-dim);letter-spacing:.06em;
  min-width:34px;padding-top:3px;text-align:right;
}
.dm-check{margin:4px 0 0;accent-color:var(--dm-amber);flex:0 0 auto;cursor:pointer}
.dm-body{flex:1;min-width:0}
.dm-meta{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:5px}
.dm-tag{
  font-family:var(--dm-mono);font-size:9px;letter-spacing:.14em;text-transform:uppercase;
  padding:2px 6px;border:1px solid var(--dm-line);color:var(--dm-dim);
}
.dm-tag.core{border-color:var(--dm-amber);color:var(--dm-amber-text)}
.dm-tag.danger{border-color:var(--dm-danger);color:var(--dm-danger)}
.dm-tag.ok{border-color:var(--dm-ok);color:var(--dm-ok)}
.dm-tag.band-clear{border-color:var(--dm-ok);color:var(--dm-ok)}
.dm-tag.band-fuzzy{border-color:var(--dm-amber);color:var(--dm-amber-text)}
.dm-tag.band-dim{border-color:var(--dm-danger);color:var(--dm-danger)}
.dm-text{margin:0;font-size:13.5px;line-height:21px;word-break:break-word}
.dm-detail{margin:4px 0 0;font-size:12px;line-height:19px;color:var(--dm-dim);word-break:break-word;white-space:pre-wrap}
.dm-mark{background:var(--dm-amber-soft);color:inherit;box-shadow:inset 0 -1px 0 var(--dm-amber);padding:0 1px}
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
.dm-mini:hover:not(:disabled){border-color:var(--dm-amber);color:var(--dm-amber-text)}
.dm-mini:disabled{opacity:.45;cursor:default}
.dm-mini.danger{color:var(--dm-danger);border-color:var(--dm-danger);margin-left:6px}
.dm-mini.danger:hover:not(:disabled){background:var(--dm-danger);color:var(--dm-panel)}

.dm-empty{border:1px dashed var(--dm-line);padding:34px 16px;text-align:center;color:var(--dm-dim)}
.dm-empty b{display:block;font-size:14px;color:var(--dm-ink);margin-bottom:4px;letter-spacing:.04em}
.dm-empty .dm-empty-err{
  display:block;margin-top:6px;font-family:var(--dm-mono);font-size:11px;
  color:var(--dm-danger);word-break:break-word;
}

.dm-form{border:1px solid var(--dm-amber);background:var(--dm-panel);padding:16px;margin-bottom:12px}
.dm-form h3{margin:0 0 10px;font-size:12px;font-family:var(--dm-mono);letter-spacing:.2em;text-transform:uppercase;color:var(--dm-amber-text)}
.dm-field{margin-bottom:10px;min-width:0}
.dm-field > label{display:block;font-family:var(--dm-mono);font-size:9px;letter-spacing:.16em;text-transform:uppercase;color:var(--dm-dim);margin-bottom:4px}
.dm-field > label.dm-label{display:flex;align-items:baseline;justify-content:flex-start;gap:8px}
.dm-label b{font-family:var(--dm-mono);font-size:11px;color:var(--dm-ink);font-weight:600;letter-spacing:0}
.dm-area{
  width:100%;min-height:64px;resize:vertical;padding:8px 10px;font:inherit;font-size:13px;
  color:var(--dm-ink);background:var(--dm-sunken);border:1px solid var(--dm-line);outline:none;
}
.dm-area:focus{border-color:var(--dm-amber)}
.dm-area.short{min-height:52px}
.dm-row{display:flex;gap:10px;flex-wrap:wrap}
.dm-row > *{flex:1 1 160px;min-width:130px}
.dm-hint{font-size:11px;color:var(--dm-dim);margin-top:3px}
.dm-note{
  font-family:var(--dm-mono);font-size:10px;letter-spacing:.04em;color:var(--dm-dim);
  margin:2px 0 10px;
}

.dm-selbar{
  display:flex;gap:8px;align-items:center;flex-wrap:wrap;
  border:1px solid var(--dm-amber);background:var(--dm-amber-soft);
  padding:7px 12px;margin-bottom:8px;font-size:12px;
}
.dm-selbar .dm-grow{flex:1}

.dm-footbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:14px;padding-top:12px;border-top:1px solid var(--dm-line-soft)}
.dm-status{font-family:var(--dm-mono);font-size:10px;letter-spacing:.04em;color:var(--dm-dim);margin-left:auto;word-break:break-word;text-align:right;max-width:56%}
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
  .dm-status{margin-left:0;max-width:none;text-align:left}
}
@media (max-width:720px){
  .dm-stats{grid-template-columns:repeat(3,1fr)}
  .dm-stat:nth-child(3n){border-right:0}
  .dm-card{flex-wrap:wrap;gap:10px}
  .dm-body{flex:1 1 240px}
  .dm-idx{min-width:22px;padding-top:4px}
  .dm-actions{max-width:none;justify-content:flex-start;flex:1 1 100%;padding-left:0;margin-top:2px}
}
`;

    // ── 组件 ────────────────────────────────────────────────────────
    function useStyleTag() {
      useEffect(() => {
        const style = document.createElement('style');
        style.setAttribute('data-dsh-three-drop-of-water-memory', '1');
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

    function MemoryCard({
      item, index, busy, pendingDelete, selectMode, selected, terms, searching,
      onToggleSelect, onAction, onConfirmDelete, onCancelDelete,
    }) {
      const marks = [];
      if (item.core) marks.push(h('i', { key: 'core', className: 'dm-tag core' }, tr('coreMark')));
      if (item.archived) marks.push(h('i', { key: 'arch', className: 'dm-tag' }, tr('archivedMark')));
      if (item.visibility === 'secret') marks.push(h('i', { key: 'sec', className: 'dm-tag danger' }, tr('secretMark')));
      if (item.visibility === 'public') marks.push(h('i', { key: 'pub', className: 'dm-tag ok' }, tr('publicMark')));
      if (item.foreign) {
        marks.push(h('i', { key: 'fr', className: 'dm-tag', title: item.foreignHint || tr('foreignMark') }, tr('foreignMark')));
      }

      const band = item.band || 'clear';
      const r = Number(item.retrievability);
      const rText = Number.isFinite(r) ? (Math.round(r * 100) / 100).toFixed(2) : '—';

      const meta = h('div', { className: 'dm-meta' },
        h('i', { className: 'dm-tag' }, item.scope || 'global'),
        h('i', { className: `dm-tag band-${band}`, title: bandHint(band) }, `R${rText} · ${bandLabel(band)}`),
        ...marks,
        item.importance >= 70 ? h('i', { className: 'dm-tag' }, `IMP ${item.importance}`) : null);

      const foot = h('div', { className: 'dm-foot' },
        h('span', null, `${tr('created')} ${fmtShort(item.created_at)}`),
        h('span', null, `${tr('seen')} ${fmtShort(item.last_seen_at)}`),
        h('span', null, `${item.recall_count} ${tr('recallTimes')}`),
        (item.tags && item.tags.length)
          ? h('span', null, item.tags.join(' / '))
          : h('span', null, tr('noTags')),
        searching && item.reason ? h('span', null, reasonText(item.reason)) : null,
        searching && Number.isFinite(Number(item.score)) && Number(item.score) > 0
          ? h('span', null, `${tr('scoreLabel')} ${Math.round(Number(item.score))}`)
          : null);

      const body = h('div', { className: 'dm-body' },
        meta,
        h('p', { className: 'dm-text' }, highlight(item.text, terms)),
        item.detail ? h('p', { className: 'dm-detail' }, highlight(item.detail, terms)) : null,
        foot,
        pendingDelete
          ? h('div', { className: 'dm-confirm' },
            h('span', null, item.core ? tr('confirmDeleteCore') : tr('confirmDelete')),
            h('button', { type: 'button', className: 'dm-mini danger', disabled: busy, onClick: () => onConfirmDelete(item) }, tr('confirmYes')),
            h('button', { type: 'button', className: 'dm-mini', disabled: busy, onClick: onCancelDelete }, tr('confirmNo')))
          : null);

      const actions = h('div', { className: 'dm-actions' },
        h('button', {
          type: 'button',
          className: 'dm-mini',
          disabled: busy,
          onClick: () => onAction(item.core ? 'un-core' : 'core', item),
        }, item.core ? tr('unsetCore') : tr('setCore')),
        item.archived
          ? h('button', { type: 'button', className: 'dm-mini', disabled: busy, onClick: () => onAction('unarchive', item) }, tr('restore'))
          : h('button', { type: 'button', className: 'dm-mini', disabled: busy, onClick: () => onAction('archive', item) }, tr('archive')),
        h('button', { type: 'button', className: 'dm-mini danger', disabled: busy, onClick: () => onAction('delete', item) }, tr('remove')));

      const className = `dm-card dm-cut-sm${item.core ? ' core' : ''}${item.archived ? ' archived' : ''}${selected ? ' selected' : ''}`;
      return h('div', { className },
        selectMode
          ? h('input', {
            type: 'checkbox',
            className: 'dm-check',
            checked: Boolean(selected),
            disabled: busy,
            'aria-label': item.text.slice(0, 40),
            onChange: () => onToggleSelect(item.id),
          })
          : null,
        h('div', { className: 'dm-idx' }, `#${pad(index + 1)}`),
        body,
        actions);
    }

    function MemorySection() {
      useStyleTag();
      const [data, setData] = useState(null);
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [loadError, setLoadError] = useState('');
      const [actionError, setActionError] = useState('');
      const [notice, setNotice] = useState('');
      const [q, setQ] = useState('');
      const [appliedQ, setAppliedQ] = useState('');
      const [scope, setScope] = useState('');
      const [includeArchived, setIncludeArchived] = useState(false);
      const [sort, setSort] = useState('recent');
      const [band, setBand] = useState('');
      const [reloadToken, setReloadToken] = useState(0);
      const [composing, setComposing] = useState(false);
      const [pendingDelete, setPendingDelete] = useState('');
      const [selectMode, setSelectMode] = useState(false);
      const [selected, setSelected] = useState([]);
      const [form, setForm] = useState({
        text: '', title: '', detail: '', tags: '', entities: '',
        importance: 50, visibility: 'summary', scope: '',
      });

      const debounceRef = useRef(null);
      const fileRef = useRef(null);
      // 请求序号：防抖之后连发几个请求，先发后到会用旧结果盖掉新结果。
      const seqRef = useRef(0);
      const latest = useRef({});

      // 唯一的数据读取入口：受控于筛选条件 + reloadToken；append=true 时接着往下翻。
      const load = useCallback(async (append = false) => {
        const token = ++seqRef.current;
        const now = latest.current;
        const params = new URLSearchParams();
        if (now.appliedQ) params.set('q', now.appliedQ);
        if (now.scope) {
          params.set('scope', now.scope);
          params.set('scopeMode', 'scope');
        }
        if (now.includeArchived) params.set('archived', '1');
        if (now.sort && now.sort !== 'recent') params.set('sort', now.sort);
        if (now.band) params.set('band', now.band);
        if (append && now.offset > 0) params.set('offset', String(now.offset));
        setLoading(true);
        try {
          const result = await call(`/state?${params.toString()}`);
          if (token !== seqRef.current) return;
          setLoadError('');
          setData((prev) => (append && prev
            ? { ...result, items: [...prev.items, ...result.items] }
            : result));
        } catch (err) {
          if (token !== seqRef.current) return;
          setLoadError(String(err?.message ?? err));
          if (!append) setData(null);
        } finally {
          if (token === seqRef.current) setLoading(false);
        }
      }, []);

      useEffect(() => {
        void load(false);
      }, [load, appliedQ, scope, includeArchived, sort, band, reloadToken]);

      // 筛选条件变了就回到第一页，并清掉已选（选中的 id 可能已经不在列表里）。
      useEffect(() => {
        setSelected([]);
      }, [appliedQ, scope, includeArchived, sort, band]);

      const onSearch = useCallback((value) => {
        setQ(value);
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => setAppliedQ(value), 260);
      }, []);

      useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

      // Esc 关掉删除确认和新建表单。
      useEffect(() => {
        const onKey = (event) => {
          if (event.key !== 'Escape') return;
          if (pendingDelete) { setPendingDelete(''); return; }
          if (composing) setComposing(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [pendingDelete, composing]);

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
          // 归档/删除的结果直接在列表里看得见，状态栏不再重复报一遍数量。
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
          const base = fill(tr('maintainReply'), {
            archived: result.archived ?? 0,
            deduped: result.deduped ?? 0,
            ms: result.durationMs ?? 0,
          });
          const review = result.autoReview;
          if (review && review.ok === false) {
            const reasons = tr('reviewReasons') || {};
            return { ok: false, text: `${base} · ${tr('reviewNow')}${tr('colon')}${reasons[review.reason] || review.reason}` };
          }
          if (review && review.ok) return { ok: true, text: `${base} · ${tr('reviewNow')} ✓` };
          return { ok: true, text: base };
        }
        if (action === 'export') {
          if (!result.path) return { ok: false, text: tr('error') };
          return { ok: true, text: fill(tr('exportReply'), { n: result.records ?? 0, path: result.path }) };
        }
        if (action === 'import') {
          const text = fill(tr('importReply'), {
            imported: result.imported ?? 0,
            deduped: result.deduped ?? 0,
            skipped: result.skipped ?? 0,
          });
          const extras = [];
          if (result.badLineCount > 0) extras.push(fill(tr('importBadLines'), { n: result.badLineCount }));
          if (result.truncated) extras.push(tr('importTruncated'));
          return { ok: true, text: extras.length ? `${text} · ${extras.join(' · ')}` : text };
        }
        if (action === 'write') {
          return { ok: true, text: result.deduped ? tr('sameExists') : '' };
        }
        return { ok: true, text: '' };
      }, []);

      const run = useCallback(async (fn, label, action) => {
        setBusy(true);
        setActionError('');
        setNotice(`${label}…`);
        try {
          const result = await fn();
          const verdict = describeResult(action, result);
          if (verdict.ok) {
            setNotice(verdict.text ? `${label} ✓ · ${verdict.text}` : `${label} ✓`);
          } else {
            setNotice('');
            setActionError(`${label}${tr('colon')}${verdict.text}`);
          }
          setReloadToken((n) => n + 1);
          return verdict.ok ? result : null;
        } catch (err) {
          setNotice('');
          setActionError(`${label}${tr('colon')}${String(err?.message ?? err)}`);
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
          if (item.core) { setActionError(tr('coreFirst')); return; }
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
            title: form.title.trim() || undefined,
            detail: form.detail.trim() || undefined,
            scope: form.scope || scope || undefined,
            tags: form.tags.split(/[,，]/).map((x) => x.trim()).filter(Boolean),
            entities: form.entities.split(/[,，]/).map((x) => x.trim()).filter(Boolean),
            importance: Number.isFinite(Number(form.importance)) ? Number(form.importance) : 50,
            visibility: form.visibility,
          },
        }), tr('write'), 'write');
        // 只有写成功才清空；失败时把用户写的内容留着。
        if (result) {
          setForm({
            text: '', title: '', detail: '', tags: '', entities: '',
            importance: 50, visibility: 'summary', scope: '',
          });
          setComposing(false);
        }
      }, [form, run, scope]);

      const toggleSelect = useCallback((id) => {
        setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
      }, []);

      const archiveSelected = useCallback(async () => {
        const ids = selected.slice();
        if (!ids.length) return;
        const result = await run(() => call('/forget', {
          method: 'POST',
          body: { ids, mode: 'archive', reason: '设置页批量归档' },
        }), tr('archiveSelected'), 'forget');
        if (result) setSelected([]);
      }, [selected, run]);

      const pickFile = useCallback(async (event) => {
        const file = event.target.files && event.target.files[0];
        event.target.value = '';
        if (!file) return;
        let content = '';
        try {
          content = await file.text();
        } catch (err) {
          setActionError(`${tr('importBtn')}${tr('colon')}${String(err?.message ?? err)}`);
          return;
        }
        const format = /\.json$/i.test(file.name) ? 'json' : 'jsonl';
        await run(() => call('/import', { method: 'POST', body: { content, format } }), tr('importBtn'), 'import');
      }, [run]);

      const clearFilters = useCallback(() => {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        setQ('');
        setAppliedQ('');
        setScope('');
        setBand('');
        setIncludeArchived(false);
      }, []);

      const stats = data?.stats;
      const items = data?.items || [];
      // load() 在事件里读取，所以每次渲染都把“当前筛选”同步进去；offset 就是已拿到的条数。
      latest.current = { appliedQ, scope, includeArchived, sort, band, offset: items.length };
      const total = Number(data?.total) || 0;
      const hasMore = Boolean(data?.hasMore);
      const terms = useMemo(() => splitTerms(appliedQ), [appliedQ]);
      const scopes = useMemo(() => {
        const list = (data?.scopes || []).map((row) => row.scope).filter(Boolean);
        const extra = [data?.defaultScope, data?.scope].filter(Boolean);
        return Array.from(new Set([...list, ...extra]));
      }, [data]);
      const targetScope = form.scope || scope || data?.defaultScope || 'global';
      const filtersActive = Boolean(appliedQ || scope || band || includeArchived);

      return h('div', { className: 'dm-root' },
        h('header', { className: 'dm-head dm-cut' },
          h('p', { className: 'dm-kicker' }, h('i'), tr('kicker')),
          h('h1', { className: 'dm-title' }, tr('title'), h('em', null, 'ARCHIVE')),
          h('p', { className: 'dm-sub' }, tr('subtitle')),
          h('div', { className: 'dm-head-right' },
            h('span', { className: 'dm-chip' }, h('i'), tr('modeLabel'), ' ', h('b', null, tr('modeLocal'))),
            h('span', { className: 'dm-chip ok' }, h('i'), tr('autoReviewLabel'), ' ', h('b', null, lastReviewShort(stats))),
            h('span', { className: 'dm-chip warn' }, h('i'), tr('maintainLabel'), ' ', h('b', null, lastMaintainShort(stats))))),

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
          h('button', { type: 'button', className: 'dm-btn', disabled: loading, onClick: () => void load(false) },
            loading ? tr('loading') : tr('refresh')),
          h('button', { type: 'button', className: 'dm-btn primary', onClick: () => setComposing((v) => !v) }, tr('newRecord'))),

        h('div', { className: 'dm-bar filters' },
          h('select', {
            className: 'dm-select sm',
            value: scope,
            onChange: (e) => setScope(e.target.value),
            'aria-label': tr('scope'),
          },
            h('option', { value: '' }, tr('allScopes')),
            ...scopes.map((s) => h('option', { key: s, value: s }, s))),
          h('select', {
            className: 'dm-select sm',
            value: sort,
            onChange: (e) => setSort(e.target.value),
            'aria-label': tr('sortLabel'),
          },
            h('option', { value: 'recent' }, tr('sortRecent')),
            h('option', { value: 'created' }, tr('sortCreated')),
            h('option', { value: 'oldest' }, tr('sortOldest')),
            h('option', { value: 'importance' }, tr('sortImportance')),
            h('option', { value: 'fading' }, tr('sortFading'))),
          h('select', {
            className: 'dm-select sm',
            value: band,
            onChange: (e) => setBand(e.target.value),
            'aria-label': tr('bandLabel'),
          },
            h('option', { value: '' }, tr('bandAll')),
            h('option', { value: 'clear' }, tr('bandClear')),
            h('option', { value: 'fuzzy' }, tr('bandFuzzy')),
            h('option', { value: 'dim' }, tr('bandDim'))),
          h('label', { className: 'dm-toggle' },
            h('input', {
              type: 'checkbox',
              checked: includeArchived,
              onChange: (e) => setIncludeArchived(e.target.checked),
            }),
            tr('archived')),
          h('button', {
            type: 'button',
            className: `dm-btn${selectMode ? ' on' : ''}`,
            onClick: () => { setSelectMode((v) => !v); setSelected([]); },
          }, selectMode ? tr('selectExit') : tr('selectMode')),
          h('button', {
            type: 'button',
            className: 'dm-btn',
            disabled: busy,
            onClick: () => { if (fileRef.current) fileRef.current.click(); },
          }, busy ? tr('working') : tr('importBtn')),
          h('input', {
            type: 'file',
            ref: fileRef,
            accept: '.jsonl,.json,application/json',
            style: { display: 'none' },
            onChange: (e) => void pickFile(e),
          })),

        composing ? h('div', { className: 'dm-form dm-cut-sm' },
          h('h3', null, tr('newRecord')),
          h('div', { className: 'dm-field' },
            h('label', { htmlFor: 'dm-text' }, tr('text')),
            h('textarea', {
              id: 'dm-text',
              className: 'dm-area',
              value: form.text,
              placeholder: tr('textHint'),
              onChange: (e) => setForm({ ...form, text: e.target.value }),
              onKeyDown: (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void submit();
                }
              },
            })),
          h('div', { className: 'dm-row' },
            h('div', { className: 'dm-field' },
              h('label', { htmlFor: 'dm-title' }, tr('titleLabel')),
              h('input', {
                id: 'dm-title',
                className: 'dm-input',
                style: { width: '100%', minWidth: 0 },
                value: form.title,
                placeholder: tr('titleHint'),
                onChange: (e) => setForm({ ...form, title: e.target.value }),
              })),
            h('div', { className: 'dm-field' },
              h('label', { htmlFor: 'dm-tags' }, tr('tags')),
              h('input', {
                id: 'dm-tags',
                className: 'dm-input',
                style: { width: '100%', minWidth: 0 },
                value: form.tags,
                placeholder: tr('tagsHint'),
                onChange: (e) => setForm({ ...form, tags: e.target.value }),
              })),
            h('div', { className: 'dm-field' },
              h('label', { htmlFor: 'dm-entities' }, tr('entitiesLabel')),
              h('input', {
                id: 'dm-entities',
                className: 'dm-input',
                style: { width: '100%', minWidth: 0 },
                value: form.entities,
                placeholder: tr('entitiesHint'),
                onChange: (e) => setForm({ ...form, entities: e.target.value }),
              }))),
          h('div', { className: 'dm-field' },
            h('label', { htmlFor: 'dm-detail' }, tr('detailLabel')),
            h('textarea', {
              id: 'dm-detail',
              className: 'dm-area short',
              value: form.detail,
              placeholder: tr('detailHint'),
              onChange: (e) => setForm({ ...form, detail: e.target.value }),
            })),
          h('div', { className: 'dm-row' },
            h('div', { className: 'dm-field' },
              h('label', { className: 'dm-label', htmlFor: 'dm-importance' },
                h('span', null, tr('importance')),
                h('b', null, form.importance)),
              h('input', {
                id: 'dm-importance',
                type: 'range', min: 0, max: 100, step: 5,
                value: form.importance,
                onChange: (e) => setForm({ ...form, importance: Number(e.target.value) }),
                style: { width: '100%', accentColor: 'var(--dm-amber)' },
              })),
            h('div', { className: 'dm-field' },
              h('label', { htmlFor: 'dm-visibility' }, tr('visibility')),
              h('select', {
                id: 'dm-visibility',
                className: 'dm-select',
                style: { width: '100%' },
                value: form.visibility,
                onChange: (e) => setForm({ ...form, visibility: e.target.value }),
              },
                h('option', { value: 'summary' }, tr('visSummary')),
                h('option', { value: 'public' }, tr('visPublic')),
                h('option', { value: 'secret' }, tr('visSecret'))),
              h('div', { className: 'dm-hint' },
                form.visibility === 'public' ? tr('visPublicHint')
                  : form.visibility === 'secret' ? tr('visSecretHint') : tr('visSummaryHint'))),
            h('div', { className: 'dm-field' },
              h('label', { htmlFor: 'dm-scope' }, tr('targetScope')),
              h('select', {
                id: 'dm-scope',
                className: 'dm-select',
                style: { width: '100%' },
                value: form.scope,
                onChange: (e) => setForm({ ...form, scope: e.target.value }),
              },
                h('option', { value: '' }, fill(tr('targetFollow'), { scope: data?.defaultScope || 'global' })),
                ...scopes.map((s) => h('option', { key: s, value: s }, s))))),
          h('div', { className: 'dm-note' }, `${tr('targetScope')}${tr('colon')}${targetScope} · ${tr('targetHint')}`),
          h('div', { className: 'dm-bar', style: { marginBottom: 0 } },
            h('button', { type: 'button', className: 'dm-btn primary', disabled: busy || !form.text.trim(), onClick: () => void submit() },
              busy ? tr('writing') : tr('write')),
            h('button', { type: 'button', className: 'dm-btn ghost', onClick: () => setComposing(false) }, tr('cancel')))) : null,

        // 动作失败（写/归档/导出）走这条：只出现一次，且不再被转成大写。
        actionError
          ? h('div', { className: 'dm-danger-text', role: 'alert' }, actionError)
          : null,

        selectMode
          ? h('div', { className: 'dm-selbar' },
            h('span', null, fill(tr('selectedN'), { n: selected.length })),
            h('button', {
              type: 'button', className: 'dm-mini', disabled: busy || !items.length,
              onClick: () => setSelected(items.map((item) => item.id)),
            }, tr('selectAll')),
            h('button', {
              type: 'button', className: 'dm-mini', disabled: busy || !selected.length,
              onClick: () => setSelected([]),
            }, tr('selectNone')),
            h('span', { className: 'dm-grow' }),
            h('button', {
              type: 'button', className: 'dm-mini danger',
              disabled: busy || !selected.length,
              onClick: () => void archiveSelected(),
            }, tr('archiveSelected')))
          : null,

        // 翻页失败时列表还在，得单独说一句，否则会静默什么都不发生。
        loadError && items.length
          ? h('div', { className: 'dm-danger-text', role: 'alert' },
            `${tr('loadFailed')}${tr('colon')}${loadError}`)
          : null,

        items.length
          ? h('div', { className: 'dm-listhead' },
            h('span', null, fill(tr('showing'), { n: items.length, total: Math.max(total, items.length) })),
            h('span', { className: 'dm-spacer' }),
            hasMore
              ? h('button', { type: 'button', className: 'dm-mini', disabled: loading, onClick: () => void load(true) },
                loading ? tr('loading') : tr('loadMore'))
              : null)
          : null,

        h('div', { className: `dm-list${loading && items.length ? ' is-loading' : ''}` }, renderList()),

        h('div', { className: 'dm-footbar' },
          h('button', {
            type: 'button',
            className: 'dm-btn',
            disabled: busy,
            onClick: () => void run(() => call('/maintain', { method: 'POST', body: { force: true } }), tr('maintain'), 'maintain'),
          }, busy ? tr('working') : tr('maintain')),
          h('button', {
            type: 'button',
            className: 'dm-btn',
            disabled: busy,
            onClick: () => void run(() => call('/maintain', { method: 'POST', body: { force: true, reviewNow: true } }), tr('reviewNow'), 'maintain'),
          }, busy ? tr('working') : tr('reviewNow')),
          h('button', {
            type: 'button',
            className: 'dm-btn',
            disabled: busy,
            onClick: () => void run(() => call('/export', { method: 'POST', body: { format: 'jsonl' } }), tr('exportJsonl'), 'export'),
          }, tr('exportJsonl')),
          h('button', {
            type: 'button',
            className: 'dm-btn',
            disabled: busy,
            onClick: () => void run(() => call('/export', { method: 'POST', body: { format: 'markdown' } }), tr('exportMd'), 'export'),
          }, tr('exportMd')),
          h('span', {
            className: `dm-status${actionError ? ' bad' : notice ? ' ok' : ''}`,
            role: 'status',
            'aria-live': 'polite',
          }, actionError
            || notice
            || (stats ? `${tr('lastMaintain')} ${fmtTime(stats.lastMaintainAt)} · ${tr('lastReview')} ${fmtTime(stats.lastAutoReviewAt)}` : ''))));

      // 列表区四种状态：读失败 / 空库 / 无匹配 / 有数据。
      function renderList() {
        if (loadError && !items.length) {
          return h('div', { className: 'dm-empty dm-cut-sm', role: 'alert' },
            h('b', null, tr('loadFailed')),
            h('span', null, tr('loadFailedHint')),
            h('span', { className: 'dm-empty-err' }, loadError),
            h('div', { style: { marginTop: '12px' } },
              h('button', { type: 'button', className: 'dm-btn', disabled: loading, onClick: () => void load(false) },
                loading ? tr('loading') : tr('retry'))));
        }
        if (loading && !items.length) return h('div', { className: 'dm-empty' }, h('b', null, tr('loading')));
        if (items.length) {
          return items.map((item, index) => h(MemoryCard, {
            key: item.id,
            item,
            index,
            busy,
            pendingDelete: pendingDelete === item.id,
            selectMode,
            selected: selected.includes(item.id),
            terms,
            searching: Boolean(appliedQ),
            onToggleSelect: toggleSelect,
            onAction,
            onConfirmDelete: confirmDelete,
            onCancelDelete: () => setPendingDelete(''),
          }));
        }
        if (loadError) {
          return h('div', { className: 'dm-empty dm-cut-sm', role: 'alert' },
            h('b', null, tr('loadFailed')),
            h('span', { className: 'dm-empty-err' }, loadError),
            h('div', { style: { marginTop: '12px' } },
              h('button', { type: 'button', className: 'dm-btn', disabled: loading, onClick: () => void load(false) },
                loading ? tr('loading') : tr('retry'))));
        }
        if (stats && stats.counts.memories === 0) {
          return h('div', { className: 'dm-empty dm-cut-sm' },
            h('b', null, tr('emptyLib')),
            h('span', null, tr('emptyLibHint')),
            h('div', { style: { marginTop: '12px' } },
              h('button', { type: 'button', className: 'dm-btn primary', onClick: () => setComposing(true) }, tr('writeFirst'))));
        }
        return h('div', { className: 'dm-empty dm-cut-sm' },
          h('b', null, tr('empty')),
          h('span', null, tr('emptyHint')),
          filtersActive
            ? h('div', { style: { marginTop: '12px' } },
              h('button', { type: 'button', className: 'dm-btn', onClick: clearFilters }, tr('clearFilters')))
            : null);
      }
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
          ctx.effect(() => ctx.locale.register(PLUGIN_ID, 'zh', ZH), `${PLUGIN_ID}: locale zh`);
          ctx.effect(() => ctx.locale.register(PLUGIN_ID, 'en', EN), `${PLUGIN_ID}: locale en`);
          if (typeof ctx.locale.bind === 'function') {
            const bound = ctx.locale.bind(PLUGIN_ID);
            if (typeof bound === 'function') tr = (key) => bound(key) || ZH[key] || key;
          }
        }
      } catch {}

      ctx.effect(
        () => ctx.slots.inject('settings.section', () => ctx.slots.register(
          { name: 'settings.section', id: PLUGIN_ID, order: 17, label: () => tr('nav') },
          MemorySection,
        ), `${PLUGIN_ID}: settings section`),
        `${PLUGIN_ID}: settings section`,
      );
    }

    return { inject, apply, MemorySection };
  },
});
