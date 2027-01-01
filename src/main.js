// 家計簿アプリの土台: 下のタブ・左上のメニュー・画面の切りかえ・窓・同期
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { html, AppCtx, useStore, Toasts, Ask, askInSheet } from './ui.js';
import * as S from './store.js';
import { takeKeyFromUrl, getKey, lsGet, lsSet, lsJson } from './api.js';
import { onQuotes } from './quotes.js';
import { ensureAuto, insights, txs, getConf } from './calc.js';
import { Records } from './records.js';
import { Report, CatPage, TrendPage, TipsPage, ForecastPage } from './report.js';
import { ReviewsPage } from './overview.js';
import { Budget } from './budget.js';
import { StockDetail, GoalSheet, LotSheet, PlanSheet, PlanBaseSheet, WatchSheet, CashSheet, EarningsPage, ComparePage, refreshQuotes } from './assets.js';
import { Wealth, AssetSheet } from './wealth.js';
import { NoteSheet } from './notes.js';
import { SnapSheet } from './monthly.js';
import { TxDetail, CatChangeSheet } from './detail.js';
import { Icon } from './icons.js';
import { PortfolioPage } from './portfolio.js';
import { ItemsPage } from './items.js';
import { Settings, Recs, PlansPage, RecSheet, BudgetSheet, CatsSheet, PurgeSheet, applyColors, applyTheme } from './settings.js';
import { EntrySheet, ImportSheet, ReceiptSheet } from './input.js';
import { SortPage, GenreSheet } from './genre.js';
import { GroupSheet } from './breakdown.js';
import { GenrePage, HabitsPage } from './review.js';
import { Menu } from './menu.js';
import { Boundary } from './parts.js';
import { route, go, listen } from './nav.js';

takeKeyFromUrl();
applyColors(lsJson('kakeibo:colors', { skin: lsGet('kakeibo:skin') || 'orange' }));
applyTheme(lsGet('kakeibo:theme') || 'auto');

// 下のタブ: 入力 / カレンダー / レポート / 資産。1段下の画面でも、どのタブの中にいるかを光らせる
const TABS = [['input', '入力', 'edit'], ['records', 'カレンダー', 'cal'], ['report', 'レポート', 'pie'], ['assets', '資産', 'chart']];
// ここに無い画面(メニューから開くもの)は、直前にいたタブの中として扱う
const PARENT = { stock: 'assets', port: 'assets', earnings: 'assets', compare: 'assets', items: 'report', cat: 'report', tips: 'report', overview: 'report', genre: 'report' };
let lastTab = 'input', lastPath = 'input';

function App() {
  useStore();
  const [r, setR] = useState(route());
  const [qv, setQv] = useState(0);
  const [sheet, setSheet] = useState(null); // {kind, arg, preset}
  const [menu, setMenu] = useState(false);
  const [q, setQ] = useState(null); // 確認の窓
  const [toasts, setToasts] = useState([]);
  useEffect(() => listen(setR), []);
  useEffect(() => onQuotes(setQv), []);
  // 色の設定(別の端末で変えた分も)。次の起動ですぐ使えるように控えておく
  const look = JSON.stringify({ skin: S.conf().skin, colors: S.conf().colors });
  useEffect(() => {
    if (!S.getOne('conf')) return;
    const v = JSON.parse(look);
    applyColors(v);
    lsSet('kakeibo:colors', look);
  }, [look]);

  const toast = useCallback((msg, undo) => {
    const id = Math.random();
    const t = { id, msg, undo: undo ? () => { undo(); setToasts((l) => l.filter((x) => x.id !== id)); } : null };
    setToasts((l) => [...l.slice(-2), t]);
    setTimeout(() => setToasts((l) => l.filter((x) => x.id !== id)), undo ? 6000 : 2600);
  }, []);
  // 確認してほしいこと(未確定の記録など)の件数
  const todo = useMemo(() => { try { return insights(txs(), getConf()).filter((x) => x.level === 'todo').length; } catch { return 0; } }, [S.getVersion()]);

  const parts = r.split('/');
  const [page, arg] = parts;
  const dec = (s) => { try { return decodeURIComponent(s || ''); } catch { return s || ''; } };
  const PAGES = {
    input: () => html`<${EntrySheet} page />`,
    records: () => html`<${Records} />`,
    report: () => html`<${Report} key="report" />`,
    overview: () => html`<${Report} key="overview" year />`,
    cat: () => html`<${CatPage} key=${r} mode=${arg} cat=${dec(parts[2])} start=${parts[3]} end=${parts[4]} sub0=${parts[5] == null ? null : dec(parts[5])} />`,
    trend: () => html`<${TrendPage} />`,
    tips: () => html`<${TipsPage} />`,
    forecast: () => html`<${ForecastPage} />`,
    reviews: () => html`<${ReviewsPage} />`,
    budget: () => html`<${Budget} />`,
    assets: () => html`<${Wealth} tab=${arg} qv=${qv} />`,
    port: () => html`<${PortfolioPage} key=${arg} kind=${arg === 'fund' ? 'fund' : 'stock'} qv=${qv} />`,
    earnings: () => html`<${EarningsPage} />`,
    compare: () => html`<${ComparePage} />`,
    items: () => html`<${ItemsPage} key=${arg || ''} initialTag=${dec(arg)} />`,
    stock: () => html`<${StockDetail} key=${arg} symbol=${dec(arg)} qv=${qv} />`,
    settings: () => html`<${Settings} />`,
    recs: () => html`<${Recs} />`,
    plans: () => html`<${PlansPage} qv=${qv} />`,
    genre: () => html`<${GenrePage} />`,
    habits: () => html`<${HabitsPage} />`,
    sort: () => html`<${SortPage} key=${arg || ''} initialCat=${dec(arg)} />`,
  };
  const isTab = TABS.some(([k]) => k === page);
  const tab = PARENT[page] || (isTab ? page : PAGES[page] ? lastTab : 'records');
  if (isTab || PARENT[page]) { if (isTab || lastTab !== tab) lastPath = isTab ? r : tab; lastTab = tab; }

  const app = {
    go,
    open: (kind, a) => setSheet({ kind, arg: a, n: Date.now() }),
    edit: (tx, preset) => setSheet({ kind: 'entry', arg: tx, preset, n: Date.now() }),
    openMenu: () => setMenu(true),
    ask: (x) => askInSheet(x) || new Promise((resolve) => setQ({ ...x, resolve })),
    toast, qv, todo,
    trail: [{ label: TABS.find(([k]) => k === tab)[1], to: isTab ? tab : lastPath }],
  };
  // 詳細 → 直す のように窓を差しかえたとき、古い窓の「閉じる」で新しい窓まで消えないようにする
  const close = () => setSheet((cur) => (cur === sheet ? null : cur));

  const sh = sheet;
  const sheets = {
    entry: () => html`<${EntrySheet} key=${sh.n} tx=${sh.arg} preset=${sh.preset} onClose=${close} />`,
    detail: () => html`<${TxDetail} key=${sh.arg} id=${sh.arg} onClose=${close} />`,
    recat: () => html`<${CatChangeSheet} key=${'c' + sh.arg} id=${sh.arg} onClose=${close} />`,
    asset: () => html`<${AssetSheet} asset=${sh.arg} onClose=${close} />`,
    receipt: () => html`<${ReceiptSheet} onClose=${close} />`,
    import: () => html`<${ImportSheet} onClose=${close} />`,
    lot: () => html`<${LotSheet} lot=${sh.arg} onClose=${close} />`,
    plan: () => html`<${PlanSheet} plan=${sh.arg} onClose=${close} />`,
    planbase: () => html`<${PlanBaseSheet} plan=${sh.arg} onClose=${close} />`,
    watch: () => html`<${WatchSheet} item=${sh.arg} onClose=${close} />`,
    cash: () => html`<${CashSheet} onClose=${close} />`,
    rec: () => html`<${RecSheet} rec=${sh.arg} onClose=${close} />`,
    goal: () => html`<${GoalSheet} onClose=${close} />`,
    budget: () => html`<${BudgetSheet} onClose=${close} />`,
    cats: () => html`<${CatsSheet} onClose=${close} />`,
    genre: () => html`<${GenreSheet} initialCat=${sh.arg} onClose=${close} />`,
    group: () => html`<${GroupSheet} key=${sh.arg?.cat} cat=${sh.arg?.cat} mode=${sh.arg?.mode} onClose=${close} />`,
    purge: () => html`<${PurgeSheet} onClose=${close} />`,
    note: () => html`<${NoteSheet} key=${sh.arg?.id || sh.arg?.date} note=${sh.arg} onClose=${close} />`,
    snap: () => html`<${SnapSheet} key=${sh.arg?.month} month=${sh.arg?.month} onClose=${close} />`,
  };
  const Page = PAGES[page] || PAGES.records;
  const Win = sh && sheets[sh.kind];

  return html`<${AppCtx.Provider} value=${app}>
    <main class="main"><${Boundary} key=${r}>${Page()}</${Boundary}></main>
    <nav class="tabbar" aria-label="画面の切りかえ">
      ${TABS.map(([k, l, i]) => html`<a key=${k} href=${'#/' + k} class=${tab === k ? 'on' : ''} aria-current=${tab === k ? 'page' : null} onClick=${(e) => { e.preventDefault(); go(k); }}><${Icon} k=${i} size="24" w="1.7" /><span>${l}</span></a>`)}
    </nav>
    ${S.sync.state === 'err' && getKey() && html`<button class="sync-err" onClick=${() => S.pull()}>同期できませんでした(${S.sync.msg})・押してやり直す</button>`}
    ${menu && html`<${Boundary} sheet onRetry=${() => setMenu(false)}><${Menu} onClose=${() => setMenu(false)} page=${page} /></${Boundary}>`}
    ${Win && html`<${Boundary} key=${'s' + sh.n} sheet onRetry=${() => setSheet(null)}>${Win()}</${Boundary}>`}
    ${q && html`<${Ask} q=${q} onAnswer=${(v) => { q.resolve(v); setQ(null); }} />`}
    <${Toasts} list=${toasts} />
  </${AppCtx.Provider}>`;
}

async function start() {
  await S.boot();
  await ensureAuto();
  createRoot(document.getElementById('root')).render(html`<${App} />`);
  // クラウドと合わせてから、もう一度定期の分を確認(別の端末で作った分と重ならないように)
  await S.pull();
  await ensureAuto();
  refreshQuotes();
  let last = Date.now();
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    await S.pull();
    await ensureAuto();
    if (Date.now() - last > 10 * 60e3) { last = Date.now(); refreshQuotes(); }
  });
  setInterval(() => document.visibilityState === 'visible' && S.pull(), 90e3);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
