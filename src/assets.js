// 資産: 総資産の推移・保有株(買った値段と今)・積立NISA・半導体指数との比較・ウォッチ
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { html, useApp, Seg, Sheet, Empty, Field, NumInput, PageHead, useDirty, SumRow } from './ui.js';
import { Radios, Skel, Acc } from './parts.js';
import { HoldingCard } from './wealth.js';
import { LineChart, Spark } from './charts.js';
import { yen, pm, pct, tone, today, addDays, addMonths, periodKeyOf, parseD, short, uid, sum, ym, jpDay, md, normPay } from './util.js';
import { txs, getConf, summary, cashAt, positions, holdingSeries, planBuys, planAt, planDue, planNow, priceAt, unitOf, isFundSym } from './calc.js';
import { getQuotes, loadQuotes, getEarnings, loadEarnings, waiting, PRESET_WATCH, PRESET_FUNDS, PRESET_SEMI } from './quotes.js';
import * as S from './store.js';
import { fn, getKey } from './api.js';
import { upTo } from './nav.js';

export const viewBy = { v: null }; // 内訳の分け方(口座のパンくずから戻るとき)
import { NoteBar, notesOf, noteMarks } from './notes.js';

const RANGES = [
  { v: 30, label: '1か月' },
  { v: 91, label: '3か月' },
  { v: 182, label: '6か月' },
  { v: 365, label: '1年' },
];
const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];

// 評価に使う値段: ふだんは1年分、積立の投信は設定来の全部
export function quotesForCalc() {
  const a = getQuotes('1y');
  const all = getQuotes('all');
  const out = { ...a };
  for (const [k, v] of Object.entries(all)) if (v?.points?.length) out[k] = { ...a[k], ...v, cur: a[k]?.cur ?? v.cur, prev: a[k]?.prev ?? v.prev };
  return out;
}
// 長い期間(3年・全部)のグラフ用: 1年より前は週ごとの5年分の値段をつなぐ
export function quotesLong() {
  const base = quotesForCalc();
  const long = getQuotes('5y');
  const out = { ...base };
  for (const [k, v] of Object.entries(long)) {
    if (!v?.points?.length) continue;
    const bp = base[k]?.points || [];
    const first = bp.length ? bp[0][0] : Infinity;
    out[k] = { ...v, ...(base[k] || {}), points: [...v.points.filter((p) => p[0] < first), ...bp] };
  }
  return out;
}
export const loadLong = (syms) => loadQuotes([...new Set([...syms, 'JPY=X'])], '5y');
export function allSymbols() {
  const w = S.all('watch').map((x) => x.symbol);
  const conf = getConf();
  return [...new Set([...S.all('lot').map((l) => l.symbol), ...S.all('plan').map((p) => p.symbol), ...w, conf.bench || '^SOX', 'JPY=X'])];
}
export async function refreshQuotes(force = false) {
  const syms = allSymbols();
  const planSyms = [...new Set(S.all('plan').map((p) => p.symbol))];
  await Promise.all([loadQuotes(syms, '1y', force), planSyms.length ? loadQuotes(planSyms, 'all', force) : null, loadEarnings(syms, force)]);
}

// ---- 決算日の表示(12/5(金)・あと12日・目安)
const isStockSym = (s) => !/^\^|=X$/.test(s) && !isFundSym(s);
const daysTo = (d) => Math.round((parseD(d) - parseD(today())) / 864e5);
function earnLabel(e, short = false) {
  if (!e?.next) return '';
  const n = daysTo(e.next);
  const d = `${+e.next.slice(5, 7)}/${+e.next.slice(8)}`;
  if (short) return `決算 ${d}${e.est ? 'ごろ' : ''}`;
  return `${d}${e.est ? 'ごろ' : ''}・${n === 0 ? '今日' : n > 0 ? `あと${n}日` : `${-n}日前`}`;
}

const fmtX = (t, full) => {
  const d = new Date(t);
  return full ? `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}` : `${d.getMonth() + 1}/${d.getDate()}`;
};

export function PosRow({ p, q }) {
  const app = useApp();
  const pts = (q[p.symbol]?.points || []).slice(-30).map((x) => x[1]);
  const u = unitOf(p.symbol);
  const e = getEarnings()[p.symbol];
  return html`<button class="pos-row" onClick=${(e) => app.go('stock/' + encodeURIComponent(p.symbol), 'in', e.currentTarget)}>
    <span class="pr-main"><b>${shortName(p.name)}</b><small>${e?.next && daysTo(e.next) >= 0 && daysTo(e.next) <= 30 ? earnLabel(e, true) + '・' : ''}${p.kind === 'fund' ? `${Math.round(p.qty).toLocaleString()}口` : `${p.qty.toLocaleString()}株`}・平均 ${p.qty ? ((p.cost / p.qty) * u).toLocaleString('ja-JP', { maximumFractionDigits: 1 }) : '—'}${p.currency === 'USD' ? '円換算' : '円'}${p.accts.length ? '・' + p.accts.join('/') : ''}</small></span>
    <${Spark} values=${pts} />
    <span class="pr-val"><b class="num">${p.value != null ? yen(p.value) : waitPrice(p.symbol)}</b>
      <small class=${'num ' + tone(p.pl)}>${p.pl != null ? `${pm(p.pl)}円 (${pct(p.plRate)})` : ''}</small>
      <small class=${'num ' + tone(p.dayChange)}>前日比 ${p.value != null ? pm(p.dayChange) : ''}</small></span><span class="chev">›</span>
  </button>`;
}

export function PlanRow({ p, q }) {
  const app = useApp();
  const pl = p.plan;
  const now = planNow(pl);
  const pts = (q[p.symbol]?.points || []).slice(-60).map((x) => x[1]);
  return html`<button class="pos-row" onClick=${(e) => app.go('stock/' + encodeURIComponent(p.symbol), 'in', e.currentTarget)}>
    <span class="pr-main"><b>${shortName(p.name)}</b><small>毎月${now.day === 'end' ? '末日' : now.day + '日'} ${yen(now.amount)}・${(p.planBuys || []).length}回${pl.acct ? '・' + pl.acct : ''}</small></span>
    <${Spark} values=${pts} />
    <span class="pr-val"><b class="num">${p.value != null ? yen(p.value) : waitPrice(p.symbol)}</b>
      <small>元本 ${yen(p.cost)}</small>
      <small class=${'num ' + tone(p.pl)}>${p.pl != null ? `${pm(p.pl)}円 (${pct(p.plRate)})` : ''}</small></span><span class="chev">›</span>
  </button>`;
}

// 値段の待ち: 取り寄せ中は灰色の枠、取れなかったときは「—」(枠の大きさは同じ)
export const waitPrice = (sym) => (waiting('q', sym) ? html`<${Skel} w="5em" h="1em" />` : '—');
// ---- 自分の株 と 半導体指数 を、同じ日を100として重ねる(単位がちがうので割合でそろえる)
function Compare({ open, q }) {
  const conf = getConf();
  const [range, setRange] = useState(91);
  const bench = conf.bench || '^SOX';
  const benchQ = q[bench];
  const stockPos = open.filter((p) => q[p.symbol]?.points?.length > 2);
  const [sel, setSel] = useState(null);
  const chosen = sel || [...stockPos.filter((p) => !p.plan), ...stockPos.filter((p) => p.plan)].slice(0, 2).map((p) => p.symbol);
  const from = parseD(addDays(today(), -range)).getTime();
  // 日付をそろえる(指数の日付を軸に)
  const axis = (benchQ?.points || []).filter((p) => p[0] >= from).map((p) => p[0]);
  const idx = (sym) => {
    const sq = q[sym];
    if (!sq?.points?.length || !axis.length) return [];
    const vals = axis.map((t) => {
      let v = null;
      for (const p of sq.points) { if (p[0] <= t + 18 * 3600e3) v = p[1]; else break; }
      return v;
    });
    const base = vals.find((v) => v != null);
    return vals.map((v) => (v == null || !base ? null : (v / base) * 100));
  };
  // 持っている株ぜんぶ(今の数で重みづけ)
  const mine = (() => {
    if (!stockPos.length || !axis.length) return [];
    const tot = axis.map((t) => {
      let s = 0, ok = false;
      for (const p of stockPos) {
        const v = priceAt(q[p.symbol], ymdOf(t));
        if (v != null) { s += (p.qty * v * (q[p.symbol].currency === 'USD' ? q['JPY=X']?.cur || 150 : 1)) / unitOf(p.symbol); ok = true; }
      }
      return ok ? s : null;
    });
    const b = tot.find((v) => v);
    return tot.map((v) => (v && b ? (v / b) * 100 : null));
  })();
  const series = [
    { key: 'bench', label: benchQ?.name ? shortName(benchQ.name) : '半導体指数', color: 'var(--ink3)', values: idx(bench), dash: true },
    ...(stockPos.length > 1 ? [{ key: 'mine', label: '持ち株ぜんぶ', color: 'var(--s1)', values: mine }] : []),
    ...chosen.slice(0, 3).map((s, i) => ({ key: s, label: shortName(q[s]?.name || s), color: SERIES[i + 1], values: idx(s) })),
  ].filter((s) => s.values.length);
  const last = (v) => [...v].reverse().find((x) => x != null);
  const benchList = [...PRESET_WATCH, ...S.all('watch')].filter((w, i, a) => a.findIndex((x) => x.symbol === w.symbol) === i);
  return html`<section class="card">
    <div class="card-h"><h3>くらべる指数</h3>
      <select class="mini-sel" value=${bench} onChange=${(e) => S.setConf({ bench: e.target.value })} aria-label="くらべる指数">${benchList.map((w) => html`<option key=${w.symbol} value=${w.symbol}>${shortName(w.name)}</option>`)}</select></div>
    <p class="muted small">${range === 30 ? '1か月' : range === 91 ? '3か月' : range === 182 ? '半年' : '1年'}前を100として、どれだけ上がった・下がったか</p>
    <${Seg} small value=${range} onChange=${setRange} options=${RANGES} />
    ${series.length ? html`<${LineChart} xs=${axis} series=${series} baseline=${100} height=${200} fmtX=${fmtX} fmtY=${(v, full) => (full ? (v - 100 >= 0 ? '+' : '') + (v - 100).toFixed(1) + '%' : Math.round(v))} />
      <div class="cmp-sum">${series.map((s) => { const v = last(s.values); return v != null && html`<span key=${s.key}><i style=${{ background: s.color }}></i>${s.label}<b class=${'num ' + tone(v - 100)}>${pct((v - 100) / 100)}</b></span>`; })}</div>`
      : html`<${LineChart} xs=${[]} series=${[]} height=${200} loading=${!benchQ && waiting('q', bench)} empty=${!getKey() ? '合言葉を入れると表示されます' : !benchQ ? '値段を取れませんでした' : 'まだ表示できるデータがありません'} />`}
    ${stockPos.length > 1 && html`<div class="row-chips">${stockPos.map((p) => html`<button key=${p.symbol} class=${'chip small' + (chosen.includes(p.symbol) ? ' on' : '')} onClick=${() => setSel(chosen.includes(p.symbol) ? chosen.filter((x) => x !== p.symbol) : [...chosen, p.symbol].slice(-3))}>${shortName(p.name)}</button>`)}</div>`}
  </section>`;
}
const ymdOf = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// 投信は呼び名(オルカン など)で
const NICK = [[/全世界株式\(?オール/, 'オルカン'], [/eMAXIS ?Slim ?米国株式/, 'eMAXIS Slim S&P500'], [/SBI・V・S&P500/, 'SBI・V・S&P500'], [/楽天・全米株式/, '楽天VTI']];
export const shortName = (n) => (NICK.find(([re]) => re.test(String(n || '').normalize('NFKC')))?.[1]) || String(n || '').replace(/^PHLX Semiconductor$/, '半導体株指数(SOX)').replace(/^Nikkei 225$/, '日経平均').replace(/^S&P 500$/, 'S&P500').replace(/フィラデルフィア半導体株指数\(SOX\)/, '半導体株指数(SOX)').replace(/ホールディングス$/, 'HD').slice(0, 22);

// ---- 買いたい株・ウォッチ(持っていないけど見ておきたい銘柄・指数)。買いたい値段・株数・メモを持てる
export function Watch({ q }) {
  const app = useApp();
  const w = S.all('watch');
  const items = w.length ? w : PRESET_WATCH.slice(0, 1);
  useEffect(() => { loadQuotes(items.map((x) => x.symbol), '1y'); loadEarnings(items.map((x) => x.symbol)); }, [w.length]);
  const earn = getEarnings();
  return html`<section class="card">
    <div class="card-h"><h3>買いたい株・ウォッチ</h3><button class="text-btn" onClick=${() => app.open('watch')}>＋ 買いたい株を追加</button></div>
    ${items.map((x) => {
      const d = q[x.symbol] || getQuotes('1y')[x.symbol];
      const ch = d?.cur != null && d?.prev ? (d.cur - d.prev) / d.prev : null;
      const tg = +x.target || 0;
      const gap = tg && d?.cur ? (d.cur - tg) / tg : null;
      const e = earn[x.symbol];
      const usd = d?.currency === 'USD';
      const fx = getQuotes('1y')['JPY=X']?.cur || 150;
      const need = +x.qty && d?.cur ? (+x.qty * d.cur * (usd ? fx : 1)) / unitOf(x.symbol) : null;
      return html`<button key=${x.symbol} class=${'pos-row watch-row' + (gap != null && gap <= 0 ? ' hit' : '')} onClick=${(ev) => app.go('stock/' + encodeURIComponent(x.symbol), 'in', ev.currentTarget)}>
        <span class="pr-main"><b>${shortName(d?.name || x.name)}</b>
          <small>${[x.symbol.replace(/\.T$/, ''), e?.next && earnLabel(e, true), x.memo].filter(Boolean).join('・')}</small>
          ${tg > 0 && html`<small class="tg">${gap != null && gap <= 0 ? '買いたい値段になりました' : `買いたい値段 ${usd ? '$' : ''}${tg.toLocaleString()}${gap != null ? `(あと ${pct(-gap, 1).replace('+', '')} 下がったら)` : ''}`}</small>`}
          ${+x.qty > 0 && html`<small>${x.qty}株買うと ${need ? `約${yen(need)}` : '—'}</small>`}</span>
        <${Spark} values=${(d?.points || []).slice(-30).map((p) => p[1])} />
        <span class="pr-val"><b class="num">${d?.cur != null ? (usd ? '$' : '') + d.cur.toLocaleString('ja-JP', { maximumFractionDigits: 2 }) : waitPrice(x.symbol)}</b><small class=${'num ' + tone(ch)}>${ch != null ? pct(ch, 2) : ''}</small></span><span class="chev">›</span>
      </button>`;
    })}
  </section>`;
}

// 1銘柄の評価額を、持っている数の割合で口座に分ける
export function acctSplit(p) {
  const held = Object.entries(p.byAcct || {}).filter(([, n]) => n > 1e-9);
  const total = sum(held, ([, n]) => n);
  if (!total) return [['口座の指定なし', p.value]];
  return held.map(([a, n]) => [a || '口座の指定なし', (p.value * n) / total]);
}

// その年の、これから来る積立
const planAheadYear = (pl, year) => (pl.active === false ? [] : Array.from({ length: 12 }, (_, i) => planDue(pl, `${year}-${String(i + 1).padStart(2, '0')}`)).filter((b) => b && b.date > today()));
// ---- NISAの枠(今年どれだけ使ったか)。つみたて投資枠は年120万円、成長投資枠は年240万円、生涯1800万円
export function NisaCard({ q, open }) {
  const year = String(new Date().getFullYear());
  const fx = q['JPY=X']?.cur || 150;
  let tsumi = 0, growth = 0;
  for (const l of S.all('lot')) {
    if (l.side === 'sell' || !String(l.date).startsWith(year) || !/NISA/.test(l.acct || '')) continue;
    const amt = (+l.qty * +l.price * (l.currency === 'USD' ? +l.fx || fx : 1)) / unitOf(l.symbol) + (+l.fee || 0);
    if (/つみたて/.test(l.acct)) tsumi += amt; else growth += amt;
  }
  let planLeft = 0;
  for (const pl of S.all('plan')) {
    if (!/NISA/.test(pl.acct || '')) continue;
    const buys = planBuys(pl, q[pl.symbol]).filter((b) => b.date.startsWith(year) && !(pl.base?.date && b.date <= pl.base.date));
    const used = sum(buys, (b) => b.amount);
    if (/つみたて/.test(pl.acct)) tsumi += used; else growth += used;
    if (/つみたて/.test(pl.acct)) planLeft += sum(planAheadYear(pl, year), (b) => b.amount);
  }
  const life = sum(open.filter((p) => p.accts.some((a) => /NISA/.test(a)) || /NISA/.test(p.plan?.acct || '')), (p) => p.cost || 0);
  if (!tsumi && !growth && !life) return null;
  const bar = (used, max, color) => html`<div class="nisa-bar"><div class="meter"><i style=${{ width: Math.min(100, (used / max) * 100) + '%', background: color }}></i></div><div class="nb-foot"><span>使った ${yen(used)}</span><span>残り ${yen(Math.max(0, max - used))}</span></div></div>`;
  return html`<section class="card">
    <div class="card-h"><h3>NISAの枠(${year}年)</h3></div>
    <div class="nisa-l"><b>つみたて投資枠</b><small>年120万円</small></div>${bar(tsumi, 1200000, 'var(--c-inv)')}
    ${planLeft > 0 && html`<small class="muted">この年の残りの積立予定 約${yen(planLeft)}(積立日までに入る分)</small>`}
    <div class="nisa-l"><b>成長投資枠</b><small>年240万円</small></div>${bar(growth, 2400000, 'var(--s1)')}
    <div class="nisa-l"><b>生涯の枠(目安)</b><small>1,800万円</small></div>${bar(life, 18000000, 'var(--ink3)')}
    <p class="fine">年の枠は、その年に買った金額で数えます(売っても、その年の枠は戻りません)。生涯の枠は、いま持っているNISAの買った値段の合計(目安)です。</p>
  </section>`;
}

// ---- 決算の予定(持っている株・買いたい株)
function EarningsCard({ open }) {
  const app = useApp();
  const held = open.filter((p) => isStockSym(p.symbol)).map((p) => ({ symbol: p.symbol, name: p.name, own: true }));
  const want = S.all('watch').filter((x) => isStockSym(x.symbol) && !held.some((h) => h.symbol === x.symbol)).map((x) => ({ symbol: x.symbol, name: x.name, own: false }));
  const all = [...held, ...want];
  useEffect(() => { all.length && loadEarnings(all.map((x) => x.symbol)); }, [all.length]);
  if (!all.length) return html`<${Empty} title="持っている株・買いたい株がまだありません" />`;
  const e = getEarnings();
  const rows = all.map((x) => ({ ...x, e: e[x.symbol] })).sort((a, b) => (a.e?.next || '9') < (b.e?.next || '9') ? -1 : 1);
  return html`<section class="card">
    ${rows.map((x) => html`<button key=${x.symbol} class=${'row earn-row' + (x.e?.next && daysTo(x.e.next) <= 7 && daysTo(x.e.next) >= 0 ? ' soon' : '')} onClick=${() => app.go('stock/' + encodeURIComponent(x.symbol))}>
      <span class="rm">${shortName(getQuotes('1y')[x.symbol]?.name || x.name)}<small>${x.own ? '持ち株' : '買いたい株'}${x.e?.last ? `・前回 ${+x.e.last.slice(5, 7)}/${+x.e.last.slice(8)}` : ''}</small></span>
      <span class="ev">${x.e?.next ? html`<b class="num">${+x.e.next.slice(5, 7)}/${+x.e.next.slice(8)}${x.e.est ? 'ごろ' : ''}</b><small>${daysTo(x.e.next) === 0 ? '今日' : 'あと' + daysTo(x.e.next) + '日'}</small>` : html`<small>${!waiting('earn', x.symbol) || x.e ? '日付の情報なし' : html`<${Skel} w="4em" h="1em" />`}</small>`}</span><span class="chev">›</span></button>`)}
    <p class="fine">日本株は Yahoo!ファイナンス、米国株は Nasdaq の情報です。「ごろ」は会社がまだ日付を出していないので、前回から約3か月後の目安です。</p>
  </section>`;
}

// ---- 決算の予定 / 指数とくらべる(それぞれ1画面)
export function EarningsPage() {
  const q = quotesForCalc();
  const open = positions(q, q['JPY=X']?.cur).filter((p) => !p.closed);
  return html`<div class="page"><${PageHead} title="決算の予定" /><${EarningsCard} open=${open} /><div class="bottom-space"></div></div>`;
}
export function ComparePage() {
  const q = quotesForCalc();
  const open = positions(q, q['JPY=X']?.cur).filter((p) => !p.closed);
  useEffect(() => { refreshQuotes(); }, []);
  return html`<div class="page"><${PageHead} title="指数とくらべる" /><${Compare} open=${open} q=${q} /><div class="bottom-space"></div></div>`;
}

// ---- 1銘柄のくわしい画面
const DRANGE = [
  { v: '1d', label: '1日' },
  { v: '1mo', label: '1か月' },
  { v: '6mo', label: '6か月' },
  { v: '1y', label: '1年' },
  { v: '5y', label: '5年' },
];
export function StockDetail({ symbol }) {
  const app = useApp();
  const [range, setRange] = useState(isFundSym(symbol) ? '1y' : '1mo');
  const [, force] = useState(0);
  const [cmp, setCmp] = useState(false);
  const conf = getConf();
  const bench = conf.bench || '^SOX';
  useEffect(() => {
    let alive = true;
    const r = range === '5y' && isFundSym(symbol) ? 'all' : range;
    Promise.all([loadQuotes([symbol], r), cmp ? loadQuotes([bench], r) : null, loadEarnings([symbol])]).then(() => alive && force((x) => x + 1));
    return () => { alive = false; };
  }, [range, symbol, cmp]);
  const rq = getQuotes(range === '5y' && isFundSym(symbol) ? 'all' : range);
  const d = rq[symbol] || getQuotes('1y')[symbol];
  const qc = quotesForCalc();
  const fx = qc['JPY=X']?.cur;
  const p = positions(qc, fx).find((x) => x.symbol === symbol);
  const lots = S.all('lot').filter((l) => l.symbol === symbol).sort((a, b) => (a.date < b.date ? 1 : -1));
  const plan = S.all('plan').find((x) => x.symbol === symbol);
  let pts = d?.points || [];
  if (range === '5y' && isFundSym(symbol)) pts = pts.filter((x) => x[0] >= Date.now() - 5 * 365 * 864e5);
  const xs = pts.map((x) => x[0]);
  const vals = pts.map((x) => x[1]);
  const markers = [];
  for (const l of lots) {
    const t = parseD(l.date).getTime();
    if (!xs.length || t < xs[0]) continue;
    let i = xs.findIndex((x) => x >= t - 12 * 3600e3);
    if (i < 0) i = xs.length - 1;
    markers.push({ i, color: l.side === 'sell' ? 'var(--down)' : 'var(--up)' });
  }
  const avg = p && p.qty ? (p.cost / p.qty) * unitOf(symbol) / (d?.currency === 'USD' ? fx || 150 : 1) : null;
  const ch = d?.cur != null && d?.prev ? d.cur - d.prev : null;
  const benchVals = (() => {
    if (!cmp) return null;
    const bq = getQuotes(range === '5y' && isFundSym(symbol) ? '5y' : range)[bench];
    if (!bq?.points?.length || !xs.length) return null;
    const out = xs.map((t) => {
      let v = null;
      for (const pp of bq.points) { if (pp[0] <= t + 18 * 3600e3) v = pp[1]; else break; }
      return v;
    });
    const b0 = out.find((v) => v != null);
    return out.map((v) => (v == null ? null : (v / b0) * 100));
  })();
  const own = vals.length ? vals.map((v) => (v / vals[0]) * 100) : [];
  const ccy = d?.currency === 'USD' ? '$' : '';
  const fmtP = (v) => ccy + Number(v).toLocaleString('ja-JP', { maximumFractionDigits: v < 100 ? 2 : 0 });

  // 自分の持ち分の推移(評価額と投資した元本)
  const [hrange, setHrange] = useState(365);
  const [hpick, setHpick] = useState(null);
  useEffect(() => { if (plan) loadQuotes([symbol], 'all').then(() => force((x) => x + 1)); }, [symbol, !!plan]);
  useEffect(() => { if (hrange > 365 && !isFundSym(symbol)) loadLong([symbol]).then(() => force((x) => x + 1)); }, [symbol, hrange]);
  const ql = hrange > 365 ? quotesLong() : qc;
  const mineSeries = useMemo(() => (plan || lots.length ? holdingSeries([symbol], ql, fx, hrange) : []), [S.getVersion(), symbol, hrange, ql[symbol]?.points?.length, qc[symbol]?.cur, fx]);
  const mineXs = mineSeries.map((x) => x.ts);
  const myNotes = notesOf(['sym:' + symbol]);
  const want = S.all('watch').find((w) => w.symbol === symbol);

  return html`<div class="page detail">
    <${PageHead} title=${shortName(d?.name || p?.name || symbol)} right=${html`<span class="sym">${symbol.replace(/\.T$/, '')}</span>`} trail=${[{ label: '資産', to: 'assets' }, (p?.accts?.[0] || plan?.acct) && { label: p?.accts?.[0] || plan.acct, to: 'assets/split', onClick: () => { viewBy.v = 'acct'; upTo('assets/split'); } }].filter(Boolean)} />
    <section class="card">
      ${isStockSym(symbol) && html`<div class="earn-line">次の決算 ${earnLabel(getEarnings()[symbol]) || (getEarnings()[symbol] || !waiting('earn', symbol) ? '日付の情報なし' : html`<${Skel} w="6em" h="1em" />`)}${getEarnings()[symbol]?.last ? `(前回 ${+getEarnings()[symbol].last.slice(5, 7)}/${+getEarnings()[symbol].last.slice(8)})` : ''}</div>`}
      <div class="px"><b class="num">${d?.cur != null ? fmtP(d.cur) : waitPrice(symbol)}</b>${ch != null && html`<span class=${'num ' + tone(ch)}>${pm(ch, ch && Math.abs(ch) < 10 ? 2 : 0)} (${pct(ch / d.prev, 2)})</span>`}</div>
      <${Seg} small value=${range} onChange=${setRange} options=${isFundSym(symbol) ? DRANGE.slice(1) : DRANGE} />
      ${cmp && benchVals
        ? html`<${LineChart} xs=${xs} baseline=${100} height=${220} fmtX=${fmtX} fmtY=${(v, full) => (full ? (v - 100 >= 0 ? '+' : '') + (v - 100).toFixed(1) + '%' : Math.round(v))}
            series=${[{ key: 'b', label: shortName(getQuotes('1y')[bench]?.name || bench), color: 'var(--ink3)', values: benchVals, dash: true }, { key: 's', label: shortName(d?.name || symbol), color: 'var(--s1)', values: own }]} />`
        : html`<${LineChart} xs=${xs} height=${220} fmtX=${range === '1d' ? (t, full) => { const x = new Date(t); return (full ? fmtX(t, true) + ' ' : '') + `${x.getHours()}:${String(x.getMinutes()).padStart(2, '0')}`; } : fmtX} fmtY=${(v) => fmtP(v)}
            series=${[{ key: 's', label: '値段', color: vals.at(-1) >= vals[0] ? 'var(--up)' : 'var(--down)', values: vals, area: true }]} markers=${markers} baseline=${avg && range !== '1d' ? avg : null} legend=${false} loading=${!vals.length && waiting('q', symbol)} empty="値段を取れませんでした" />`}
      <div class="chart-notes">
        ${!cmp && avg && html`<span><i class="base-i"></i>平均取得単価 ${fmtP(avg)}</span>`}
        ${!cmp && markers.length > 0 && html`<span><i class="dot up"></i>買った日</span>`}
        ${!isFundSym(symbol) && symbol !== bench && html`<label class="cmp-t"><input type="checkbox" checked=${cmp} onChange=${(e) => setCmp(e.target.checked)} /> ${shortName(getQuotes('1y')[bench]?.name || '半導体指数')}とくらべる</label>`}
      </div>
    </section>
    ${p && !p.closed && html`<section class="card">
      <div class="pl-grid">
        <div><span>持っている数</span><b class="num">${p.kind === 'fund' ? Math.round(p.qty).toLocaleString() + '口' : p.qty.toLocaleString() + '株'}</b></div>
        <div><span>評価額</span><b class="num">${p.value != null ? yen(p.value) : '—'}</b></div>
        <div><span>投資した額</span><b class="num">${yen(p.cost)}</b></div>
        <div><span>損益</span><b class=${'num ' + tone(p.pl)}>${p.pl != null ? pm(p.pl) + '円' : '—'} <em>${p.plRate != null ? pct(p.plRate) : ''}</em></b></div>
        ${avg && html`<div><span>平均取得単価</span><b class="num">${fmtP(avg)}</b></div>`}
        ${p.realized ? html`<div><span>確定した損益</span><b class=${'num ' + tone(p.realized)}>${pm(p.realized)}円</b></div>` : null}
      </div>
    </section>`}
    ${p && !p.closed && html`<${HoldingCard} key=${p.symbol} p=${p} />`}
    ${(plan || lots.length > 0) && html`<section class="card">
      <div class="card-h"><h3>${plan ? '積立の推移' : '自分の持ち分の推移'}</h3></div>
      <${Seg} small value=${hrange} onChange=${(v) => { setHrange(v); setHpick(null); }} options=${[{ v: 30, label: '1か月' }, { v: 91, label: '3か月' }, { v: 365, label: '1年' }, { v: 1096, label: '3年' }, { v: 3650, label: '全部' }]} />
      <${LineChart} xs=${mineXs} height=${190} loading=${!ql[symbol]?.points?.length && waiting('q', symbol)} fmtX=${fmtX} fmtY=${(v, full) => (full ? yen(v) : short(v))} notes=${noteMarks(mineXs, myNotes)} onTap=${setHpick}
        series=${[{ key: 'v', label: '評価額', color: 'var(--c-inv)', values: mineSeries.map((x) => x.value), area: true }, { key: 'p', label: plan ? '積み立てた額' : '投資した元本', color: 'var(--ink3)', values: mineSeries.map((x) => x.cost), dash: true }]} />
      <${NoteBar} xs=${mineXs} notes=${myNotes} scope=${'sym:' + symbol} picked=${hpick} />
      ${plan && html`<div class="row-btns"><button class="btn small" onClick=${() => app.open('plan', plan)}>積立の設定を直す</button><button class="btn small ghost" onClick=${() => app.open('planbase', plan)}>口数を合わせる</button></div>`}
    </section>`}
    <section class="card">
      <div class="card-h"><h3>売り買いの記録</h3></div>
      ${lots.length ? lots.map((l) => html`<button key=${l.id} class="row" onClick=${() => app.open('lot', l)}>
        <span class="rm">${jpDay(l.date)} ${l.side === 'sell' ? '売却' : '買付'}<small>${isFundSym(symbol) ? Math.round(l.qty).toLocaleString() + '口' : l.qty + '株'} × ${fmtP(l.price)}${l.acct ? '・' + l.acct : ''}</small></span>
        <b class="num">${yen((l.qty * l.price * (l.currency === 'USD' ? +l.fx || fx || 150 : 1)) / unitOf(symbol))}</b><span class="chev">›</span></button>`)
        : html`<p class="muted">${plan ? '積立のほかに買った分はありません' : 'まだありません'}</p>`}
      <div class="row-btns">
        <button class="btn small" onClick=${() => app.open('lot', { symbol, name: d?.name || p?.name, side: 'buy' })}>＋ 買付を記録</button>
        ${p && p.qty > 0 && html`<button class="btn small ghost" onClick=${() => app.open('lot', { symbol, name: d?.name || p?.name, side: 'sell' })}>売却を記録</button>`}
        ${!p && !S.all('watch').some((w) => w.symbol === symbol) && html`<button class="btn small ghost" onClick=${() => app.open('watch', { symbol, name: d?.name || symbol })}>買いたい株に追加</button>`}
      </div>
    </section>
    ${want && html`<div class="sec"><button class="row" onClick=${() => app.open('watch', want)}><span class="rm"><span class="rt">買いたい値段・株数・メモ</span><small>${[want.target ? `買いたい値段 ${ccy}${(+want.target).toLocaleString()}` : '', want.qty ? `${want.qty}株` : '', want.memo].filter(Boolean).join('・') || '未設定'}</small></span><span class="chev">›</span></button></div>`}
    <div class="bottom-space"></div>
  </div>`;
}

// ---- 銘柄さがし
function SymbolSearch({ onPick, presets, placeholder = '会社名・コード(例: 8035、レーザーテック)' }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [busy, setBusy] = useState(false);
  const tm = useRef(0);
  useEffect(() => {
    clearTimeout(tm.current);
    if (!q.trim()) { setBusy(false); return setRes([]); }
    setBusy(true);
    tm.current = setTimeout(async () => {
      try {
        const r = await fn('search', { q });
        setRes(r.results || []);
      } catch { setRes([]); }
      setBusy(false);
    }, 450);
  }, [q]);
  return html`<div class="sym-search">
    <input type="search" placeholder=${placeholder} value=${q} onChange=${(e) => setQ(e.target.value)} />
    ${busy && !res.length && [0, 1, 2, 3].map((i) => html`<div key=${i} class="row"><span class="rm"><${Skel} w="60%" h="15px" /><small><${Skel} w="5em" h="11px" /></small></span></div>`)}
    ${!busy && q.trim() && !res.length && html`<p class="muted">「${q}」に合う銘柄はありません</p>`}
    ${res.map((r) => html`<button key=${r.symbol} class="row" onClick=${() => onPick(r)}><span class="rm">${r.name}<small>${r.symbol}${r.kind === 'fund' ? '・投資信託' : ''}</small></span><span class="chev">›</span></button>`)}
    ${!q && presets && presets.map((g) => html`<div key=${g.title} class="preset"><div class="ph">${g.title}</div><div class="row-chips wrap">${g.items.map((r) => html`<button key=${r.symbol} class="chip" onClick=${() => onPick(r)}>${r.nick || r.name}</button>`)}</div></div>`)}
  </div>`;
}

// ---- 買った・売った
export function LotSheet({ lot, onClose }) {
  const app = useApp();
  const editing = !!lot?.id;
  const [sym, setSym] = useState(lot?.symbol ? { symbol: lot.symbol, name: lot.name } : null);
  const [side, setSide] = useState(lot?.side || 'buy');
  const [date, setDate] = useState(lot?.date || today());
  const [qty, setQty] = useState(lot?.qty != null ? String(lot.qty) : '');
  const [price, setPrice] = useState(lot?.price != null ? String(lot.price) : '');
  const [amt, setAmt] = useState('');
  const [acct, setAcct] = useState(lot?.acct || 'NISA 成長投資枠');
  const [fee, setFee] = useState(lot?.fee ? String(lot.fee) : '');
  const [cash, setCash] = useState(lot ? !!lot.cashTx || !editing : true);
  const fund = sym && isFundSym(sym.symbol);
  const [, bump] = useState(0);
  useEffect(() => {
    if (!sym) return;
    loadQuotes([sym.symbol], isFundSym(sym.symbol) ? 'all' : '1y').then(() => bump((x) => x + 1));
  }, [sym?.symbol]);
  const qd = sym ? getQuotes(isFundSym(sym.symbol) ? 'all' : '1y')[sym.symbol] : null;
  const usd = qd?.currency === 'USD';
  const fx = getQuotes('1y')['JPY=X']?.cur || 150;
  const suggested = qd ? priceAt(qd, date) : null;
  // 投信は金額で買うことが多いので、金額から口数を出す
  const effQty = fund && amt && (price || suggested) ? (+amt / +(price || suggested)) * 10000 : +qty;
  const effPrice = +(price || suggested || 0);
  const total = sym ? (effQty * effPrice * (usd ? fx : 1)) / unitOf(sym.symbol) + (+fee || 0) : 0;
  const save = async (close) => {
    if (!sym || !effQty || !effPrice) return app.toast('銘柄・数・値段を入れてください');
    const id = lot?.id || uid('l');
    const rec = { id, t: lot?.t || Date.now(), symbol: sym.symbol, name: sym.name || qd?.name || sym.symbol, side, date, qty: Math.round(effQty * 1000) / 1000, price: effPrice, acct, fee: +fee || 0, currency: usd ? 'USD' : 'JPY', fx: usd ? fx : undefined, cashTx: cash ? `l_${id}` : null };
    await S.save('lot', rec);
    if (cash) await S.save('tx', { id: `l_${id}`, type: 'inv', amount: Math.round(side === 'sell' ? -(total - 2 * (+fee || 0)) : total), cat: isFundSym(sym.symbol) ? '投資信託' : '株', date, memo: `${shortName(rec.name)} ${side === 'sell' ? '売った' : '買った'}`, src: 'lot', t: Date.now() });
    else if (lot?.cashTx) await S.remove(lot.cashTx);
    close();
    app.toast(`${shortName(rec.name)} を記録しました`);
    refreshQuotes();
  };
  const dirty = useDirty([sym?.symbol, side, date, qty, price, amt, acct, fee, cash]);
  const del = async (close) => {
    if (!(await app.ask({ title: 'この売り買いを消しますか?', body: `${shortName(lot.name)} ${lot.date}`, ok: 'この売り買いを消す', danger: true }))) return;
    await S.remove(lot.id);
    if (lot.cashTx) await S.remove(lot.cashTx);
    close();
    app.toast('消しました', () => { S.restore(lot.id); lot.cashTx && S.restore(lot.cashTx); });
  };
  return html`<${Sheet} title=${editing ? '売り買いを直す' : side === 'sell' ? '売却を記録' : '買付を記録'} onClose=${onClose} full dirty=${dirty}
    foot=${sym && ((close) => html`<${SumRow} label=${side === 'sell' ? '売却の合計' : '買付の合計'} value=${yen(side === 'sell' ? total - 2 * (+fee || 0) : total)} />${editing && html`<button class="btn ghost danger" onClick=${() => del(close)}>売り買いを消す</button>`}<button class="btn primary wide" onClick=${() => save(close)}>${editing ? '直して保存する' : side === 'sell' ? '売却を記録する' : '買付を記録する'}</button>`)}>
    ${!sym ? html`<${SymbolSearch} onPick=${setSym} presets=${[{ title: '半導体', items: PRESET_SEMI }, { title: '投資信託', items: PRESET_FUNDS }]} />`
    : html`<div class="form">
      <div class="picked"><b>${shortName(sym.name || qd?.name)}</b><small>${sym.symbol}</small>${!editing && html`<button class="text-btn" onClick=${() => setSym(null)}>銘柄を選び直す</button>`}</div>
      <${Seg} value=${side} onChange=${setSide} options=${[{ v: 'buy', label: '買付', color: 'var(--up)' }, { v: 'sell', label: '売却', color: 'var(--down)' }]} />
      <${Field} label="日付"><input type="date" value=${date} max=${today()} onChange=${(e) => setDate(e.target.value)} /></${Field}>
      ${fund ? html`
        <${Field} label="金額(円)" hint="投信は金額で買ったときはこちら。口数はその日の基準価額から計算します"><${NumInput} value=${amt} onChange=${setAmt} placeholder="例: 30000" suffix="円" /></${Field}>
        <${Field} label="または 口数"><${NumInput} value=${qty} onChange=${(v) => { setQty(v); setAmt(''); }} placeholder="例: 8433" suffix="口" /></${Field}>
        <${Field} label="基準価額(1万口あたり)" hint=${suggested ? `その日の基準価額: ${suggested.toLocaleString()}円` : ''}><${NumInput} value=${price} onChange=${setPrice} placeholder=${suggested ? String(suggested) : ''} suffix="円" /></${Field}>`
      : html`
        <${Field} label="株数"><${NumInput} value=${qty} onChange=${setQty} placeholder="例: 100" suffix="株" /></${Field}>
        <${Field} label=${`1株の値段${usd ? '(ドル)' : ''}`} hint=${suggested ? `その日の終値: ${usd ? '$' : ''}${suggested.toLocaleString()}${usd ? ` ・1ドル ${fx.toFixed(1)}円で円に直します` : '円'}` : ''}><${NumInput} value=${price} onChange=${setPrice} placeholder=${suggested ? String(suggested) : ''} suffix=${usd ? 'ドル' : '円'} /></${Field}>`}
      <${Field} label="口座"><select value=${acct} onChange=${(e) => setAcct(e.target.value)}>${['NISA 成長投資枠', 'NISA つみたて投資枠', '特定口座', '一般口座'].map((a) => html`<option key=${a}>${a}</option>`)}</select></${Field}>
      <${Field} label="手数料(あれば)"><${NumInput} value=${fee} onChange=${setFee} placeholder="0" suffix="円" /></${Field}>
      <label class="check"><input type="checkbox" checked=${cash} onChange=${(e) => setCash(e.target.checked)} /> 家計簿にも「投資へ」として記録する(手元のお金から${side === 'sell' ? '戻った' : '出た'}お金)</label>
    </div>`}
  </${Sheet}>`;
}

// ---- 積立の登録・変更。金額と積立日は「いつから」とセットで覚える(前の月の計算は変えない)
const dLabel = (d) => (d === 'end' ? '末日' : `${d}日`);
// これからの予定: 月ごとの棒と、同じ額が続く月のまとめ、1年の合計
export function PlanForecast({ plan, year = today().slice(0, 4) }) {
  const ms = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const due = ms.map((m) => planDue(plan, m));
  const max = Math.max(1, ...due.map((b) => b?.amount || 0));
  const runs = [];
  due.forEach((b, i) => {
    if (!b || b.date <= today()) return;
    const day = planAt(plan, ms[i]).day;
    const last = runs[runs.length - 1];
    if (last && last.amount === b.amount && last.day === day && last.to === i) { last.to = i + 1; last.n++; } else runs.push({ date: b.date, from: i + 1, to: i + 1, n: 1, amount: b.amount, day });
  });
  const total = sum(due, (b) => b?.amount || 0);
  return html`<div class="fcst">
    <div class="fc-bars" aria-hidden="true">${due.map((b, i) => html`<span key=${i} class=${b && b.date <= today() ? 'done' : ''}><i style=${{ height: `${((b?.amount || 0) / max) * 46}px` }}></i>${i + 1}</span>`)}</div>
    ${runs.map((r) => html`<div key=${r.from} class="fc-r"><span>${r.n === 1 ? md(r.date) : `${md(r.date)}〜${r.to}月 毎月${dLabel(r.day)}`}</span><b class="num">${yen(r.amount)}${r.n > 1 ? html`<small> × ${r.n}回</small>` : ''}</b></div>`)}
    ${!runs.length && html`<p class="muted">${year}年のこれからの積立はありません</p>`}
    <div class="fc-r sum"><span>${year}年の合計</span><b class="num">${yen(total)}</b></div></div>`;
}
const mName = (m) => `${m.slice(0, 4) !== today().slice(0, 4) ? m.slice(0, 4) + '年' : ''}${+m.slice(5)}月`;
export function PlanSheet({ plan, onClose }) {
  const app = useApp();
  const editing = !!plan?.id;
  const cm = ym(today());
  // 今月の積立日がもう来ていたら、変えられるのは来月の分から
  const first = editing && planDue(plan, cm)?.date <= today() ? addMonths(cm, 1) : cm;
  const second = addMonths(first, 1);
  const init = editing ? planAt(plan, first) : { amount: '', day: 1 };
  const [sym, setSym] = useState(plan ? { symbol: plan.symbol, name: plan.name } : null);
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : '');
  const [day, setDay] = useState(init.day);
  const [when, setWhen] = useState(first);
  const [other, setOther] = useState(addMonths(first, 2));
  const [pay, setPay] = useState(plan?.pay || '');
  const [changes, setChanges] = useState(plan?.changes || []);
  const [start, setStart] = useState(plan?.start || cm + '-01');
  const [acct, setAcct] = useState(plan?.acct || 'NISA つみたて投資枠');
  const [cash, setCash] = useState(plan ? plan.cash !== false : true);
  const [stopped, setStopped] = useState(!!plan?.stopFrom);
  const dirty = useDirty([sym?.symbol, amount, day, pay, changes, start, acct, cash, stopped]);
  const from = when === 'other' ? other : when;
  // いま画面に入っている内容で保存したときの姿(下の「これからの予定」もこれで出す)
  const build = () => {
    const base = { ...(plan || {}), amount: +amount || 0, day: day === 'end' ? 'end' : +day, start, changes };
    if (editing) {
      const keep = { ...plan, start, changes };
      const at = planAt(keep, from);
      let next = changes;
      if (at.amount !== +amount || String(at.day) !== String(day)) {
        next = changes.length ? changes : [{ from: plan.start, amount: +plan.amount, day: plan.day }];
        next = [...next.filter((c) => ym(c.from) !== from || c.from === plan.start), { from: from + '-01', amount: +amount || 0, day: base.day }].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
      }
      const now = planAt({ ...keep, changes: next }, cm);
      // 前の版のアプリでも今の額が出るように、いちばん外側の額にも今月の分を入れておく
      Object.assign(base, { changes: next, amount: now.amount, day: next.length ? plan.day : base.day });
    }
    return { ...base, acct, cash, ...(pay ? { pay } : { pay: undefined }), cashFrom: plan?.cashFrom || cm + '-01', stopFrom: stopped ? plan?.stopFrom || today() : null, active: !stopped };
  };
  const draft = sym ? build() : null;
  const later = changes.filter((c) => ym(c.from) >= first && c.from > today().slice(0, 8));
  const save = async (close) => {
    if (!sym || !+amount) return app.toast('ファンドと毎月の金額を入れてください');
    await S.save('plan', { ...draft, id: plan?.id || uid('p'), symbol: sym.symbol, name: sym.name });
    close();
    app.toast(editing ? '積立の予定を保存しました' : '積立を登録しました', editing ? () => S.save('plan', plan) : null);
    refreshQuotes();
  };
  const del = async (close) => {
    if (!(await app.ask({ title: 'この積立を消しますか?', body: '口数と評価額の計算からも外れます。やめただけなら「積立をやめた」を選んでください。', ok: 'この積立を消す', danger: true }))) return;
    await S.remove(plan.id);
    close();
    app.toast('積立を消しました', () => S.restore(plan.id));
  };
  const more = html`<${React.Fragment}>
      <${Field} label="積立を始めた日" hint="過去にさかのぼって入れると、その日からの基準価額で口数を計算します"><input type="date" value=${start} max=${editing ? today() : null} onChange=${(e) => setStart(e.target.value)} /></${Field}>
      <${Field} label="口座"><select value=${acct} onChange=${(e) => setAcct(e.target.value)}>${['NISA つみたて投資枠', 'NISA 成長投資枠', '特定口座', 'iDeCo'].map((a) => html`<option key=${a}>${a}</option>`)}</select></${Field}>
      <label class="check"><input type="checkbox" checked=${cash} onChange=${(e) => setCash(e.target.checked)} /> 毎月の積立を家計簿にも「投資へ」として自動で記録する(今月から)</label>
      ${editing && html`<label class="check"><input type="checkbox" checked=${stopped} onChange=${(e) => setStopped(e.target.checked)} /> 積立をやめた(持っている分はそのまま評価します)</label>`}</${React.Fragment}>`;
  return html`<${Sheet} title=${editing ? '積立の予定を変える' : '積立を登録'} onClose=${onClose} full dirty=${dirty}
    foot=${sym && ((close) => html`${editing && html`<button class="btn ghost danger" onClick=${() => del(close)}>積立を消す</button>`}<button class="btn primary wide" onClick=${() => save(close)}>${editing ? '積立の予定を保存する' : '積立を登録する'}</button>`)}>
    ${!sym ? html`<${SymbolSearch} onPick=${setSym} placeholder="ファンド名・協会コード(例: 0331418A)" presets=${[{ title: 'よく使われる投資信託', items: PRESET_FUNDS }]} />`
    : html`<div class="form">
      <div class="picked"><b>${sym.name}</b><small>${sym.symbol}</small>${!editing && html`<button class="text-btn" onClick=${() => setSym(null)}>銘柄を選び直す</button>`}</div>
      <${Field} label="毎月の金額"><${NumInput} value=${amount} onChange=${setAmount} placeholder="例: 30000" suffix="円" /></${Field}>
      ${editing && html`<div class="field"><span>いつから</span><${Radios} label="いつから" value=${when} onChange=${setWhen} options=${[{ v: first, label: `${mName(first)}分から` }, { v: second, label: `${mName(second)}分から` }, { v: 'other', label: '月を選ぶ' }]} />
        ${when === 'other' && html`<input type="month" value=${other} min=${first} onChange=${(e) => e.target.value && setOther(e.target.value < first ? first : e.target.value)} aria-label="変える月" />`}</div>`}
      <${Field} label="積立日"><select value=${day} onChange=${(e) => setDay(e.target.value === 'end' ? 'end' : +e.target.value)}>${Array.from({ length: 28 }, (_, i) => html`<option key=${i} value=${i + 1}>毎月${i + 1}日</option>`)}<option value="end">毎月末</option></select></${Field}>
      <div class="field"><span>払い方</span><${Radios} label="払い方" value=${normPay(pay)} onChange=${setPay} options=${[{ v: 'カード', label: 'カード' }, { v: '口座引き落とし', label: '口座引き落とし' }]} /></div>
      ${later.length > 0 && html`<div class="field"><span>もう入っている変更</span>${later.map((c) => html`<div key=${c.from} class="fc-r"><span>${mName(ym(c.from))}分から 毎月${dLabel(c.day ?? plan.day)}</span><b class="num">${yen(c.amount)}</b><button class="btn small" onClick=${() => setChanges(changes.filter((x) => x !== c))}>取り消す</button></div>`)}</div>`}
      <div class="field"><span>これからの予定</span><${PlanForecast} plan=${draft} />${+from.slice(0, 4) > +today().slice(0, 4) && html`<${PlanForecast} plan=${draft} year=${from.slice(0, 4)} />`}</div>
      ${editing ? html`<${Acc} id="plan-more" head="始めた日・口座・やめるとき" note=${acct}>${more}</${Acc}>` : more}
    </div>`}
  </${Sheet}>`;
}

// ---- 積立の口数を、証券会社の画面に合わせる
export function PlanBaseSheet({ plan, onClose }) {
  const app = useApp();
  const [units, setUnits] = useState(plan.base?.units ? String(plan.base.units) : '');
  const [cost, setCost] = useState(plan.base?.cost ? String(plan.base.cost) : '');
  const [date, setDate] = useState(plan.base?.date || today());
  const save = async (close) => {
    await S.save('plan', { ...plan, base: units ? { units: +units, cost: +cost || 0, date } : null });
    close();
    app.toast('口数を合わせました');
  };
  return html`<${Sheet} title="口数を合わせる" onClose=${onClose} dirty=${useDirty([units, cost, date])}
    foot=${(close) => html`<button class="btn primary wide" onClick=${() => save(close)}>口数を保存する</button>`}>
    <p class="muted">証券会社のアプリの「保有口数」と「取得金額(買付金額)」を入れると、その日までの分はこの数字を使い、それより後は積立日ごとに足していきます。</p>
    <div class="form">
      <${Field} label="この日の時点で"><input type="date" value=${date} max=${today()} onChange=${(e) => setDate(e.target.value)} /></${Field}>
      <${Field} label="保有口数"><${NumInput} value=${units} onChange=${setUnits} placeholder="例: 152340" suffix="口" /></${Field}>
      <${Field} label="取得金額(投資した合計)"><${NumInput} value=${cost} onChange=${setCost} placeholder="例: 480000" suffix="円" /></${Field}>
    </div>
  </${Sheet}>`;
}

export function WatchSheet({ item, onClose }) {
  const app = useApp();
  const editing = !!item?.id;
  const [sym, setSym] = useState(item?.symbol ? { symbol: item.symbol, name: item.name } : null);
  const [target, setTarget] = useState(item?.target ? String(item.target) : '');
  const [qty, setQty] = useState(item?.qty ? String(item.qty) : '');
  const [memo, setMemo] = useState(item?.memo || '');
  const [, bump] = useState(0);
  useEffect(() => { sym && loadQuotes([sym.symbol], '1y').then(() => bump((x) => x + 1)); }, [sym?.symbol]);
  const d = sym ? getQuotes('1y')[sym.symbol] : null;
  const usd = d?.currency === 'USD';
  const save = async (close) => {
    const dup = S.all('watch').find((w) => w.symbol === sym.symbol && w.id !== item?.id);
    if (dup) return app.toast('もう入っています');
    await S.save('watch', { ...(item?.id ? item : {}), id: item?.id || uid('w'), symbol: sym.symbol, name: sym.name || d?.name || sym.symbol, target: +target || null, qty: +qty || null, memo: memo.trim() });
    close();
    app.toast(`${shortName(sym.name || d?.name)} を${editing ? '直しました' : '買いたい株に追加'}`);
    loadEarnings([sym.symbol]);
  };
  const dirty = useDirty([sym?.symbol, target, qty, memo]);
  const del = async (close) => {
    if (!(await app.ask({ title: `${shortName(item.name)} を一覧から外しますか?`, ok: '一覧から外す', danger: true }))) return;
    await S.remove(item.id);
    close();
    app.toast('外しました', () => S.restore(item.id));
  };
  return html`<${Sheet} title=${editing ? '買いたい株を直す' : '買いたい株・ウォッチに追加'} onClose=${onClose} full dirty=${dirty}
    foot=${sym && ((close) => html`${editing && html`<button class="btn ghost danger" onClick=${() => del(close)}>一覧から外す</button>`}<button class="btn primary wide" onClick=${() => save(close)}>${editing ? '買いたい株を保存する' : '買いたい株に追加する'}</button>`)}>
    ${!sym ? html`<${SymbolSearch} onPick=${setSym} presets=${[{ title: '半導体の会社', items: PRESET_SEMI }, { title: '指数', items: [...PRESET_WATCH, { symbol: 'SOXX', name: '半導体ETF(SOXX)' }, { symbol: '^IXIC', name: 'ナスダック総合' }] }]} />`
    : html`<div class="form">
      <div class="picked"><b>${shortName(sym.name || d?.name)}</b><small>${sym.symbol}${d?.cur != null ? `・いま ${usd ? '$' : ''}${d.cur.toLocaleString()}` : ''}</small>${!editing && html`<button class="text-btn" onClick=${() => setSym(null)}>銘柄を選び直す</button>`}</div>
      <${Field} label=${`買いたい値段(1株${usd ? '・ドル' : ''})`} hint="この値段まで下がると、一覧の色が変わります(なくてもよい)"><${NumInput} value=${target} onChange=${setTarget} placeholder=${d?.cur ? String(Math.round(d.cur * 0.9)) : ''} suffix=${usd ? 'ドル' : '円'} /></${Field}>
      <${Field} label="買う予定の株数(なくてもよい)" hint="日本株はふつう100株から"><${NumInput} value=${qty} onChange=${setQty} placeholder="例: 100" suffix="株" /></${Field}>
      <${Field} label="メモ(買いたい理由など)"><input value=${memo} onChange=${(e) => setMemo(e.target.value)} maxLength="40" placeholder="例: 決算のあとに下がったら" /></${Field}>
    </div>`}
  </${Sheet}>`;
}

// ---- 手元のお金(最初の残高・残高あわせ)
export function CashSheet({ onClose }) {
  const app = useApp();
  const conf = getConf();
  const list = txs();
  const cur = cashAt(list, conf);
  const [v, setV] = useState('');
  const save = async (close) => {
    const n = +v;
    if (!v) return;
    if (!conf.cashStart) {
      await S.setConf({ cashStart: { date: today(), amount: n } });
      // 今日の分はもう引かれた後の残高として扱うため、今日の記録は足し引きしない
      const td = list.filter((t) => t.date === today());
      const delta = td.reduce((s, t) => s + (t.type === 'in' ? t.amount : t.type === 'out' || t.type === 'inv' ? -t.amount : 0), 0);
      if (delta) await S.save('tx', { id: uid('a'), type: 'adj', amount: -delta, cat: '残高あわせ', date: today(), memo: '残高あわせ', t: Date.now() });
    } else {
      const diff = n - cur;
      if (diff) await S.save('tx', { id: uid('a'), type: 'adj', amount: diff, cat: '残高あわせ', date: today(), memo: '残高あわせ', t: Date.now() });
    }
    close();
    app.toast('手元のお金を合わせました');
  };
  return html`<${Sheet} title="手元のお金" onClose=${onClose} dirty=${!!v}
    foot=${(close) => html`<button class="btn primary wide" onClick=${() => save(close)}>残高を保存する</button>`}>
    <p class="muted">${conf.cashStart ? `アプリの計算ではいま ${yen(cur)}。銀行・財布・PayPayなどの実際の合計を入れると、差を「残高あわせ」として記録します(支出には数えません)。` : '銀行口座・財布・PayPayなどの、今の残高の合計を入れてください。ここから先は、記録した収入・支出・投資で自動で増減します(証券口座のお金は除く)。'}</p>
    <div class="form"><${Field} label="今の合計"><${NumInput} value=${v} onChange=${setV} placeholder=${cur != null ? String(cur) : '例: 250000'} suffix="円" /></${Field}></div>
  </${Sheet}>`;
}

// ---- 貯める目標(総資産がどこまで来たか・毎月の投資額)
export function GoalCard({ total, list, conf }) {
  const app = useApp();
  const g = conf.goal;
  const curKey = periodKeyOf(today(), conf.startDay);
  const past = [1, 2, 3].map((i) => summary(list, addMonths(curKey, -i), conf));
  const monthlyInv = Math.round(sum(past, (p) => p.inv) / 3);
  if (!g?.amount) {
    return html`<div class="sec flush"><button class="row" onClick=${() => app.open('goal')}><span class="rm"><span class="rt">貯める目標を設定する</span><small>例: 旅行資金 30万円${monthlyInv ? `・いま毎月 約${yen(monthlyInv)} を投資中` : ''}</small></span><span class="chev">›</span></button></div>`;
  }
  const r = Math.max(0, Math.min(1, total / g.amount));
  const left = g.amount - total;
  const months = g.date ? Math.max(0, Math.round((parseD(g.date) - parseD(today())) / 864e5 / 30.4)) : null;
  return html`<button class="card goal" onClick=${() => app.open('goal')}>
    <div class="card-h"><b class="h3">目標: ${g.name || '貯める'}</b><span class="num">${yen(g.amount)}</span></div>
    <div class="meter"><i style=${{ width: `${r * 100}%`, background: 'var(--c-inv)' }}></i></div>
    <div class="goal-foot"><span>${Math.round(r * 100)}% 達成</span><span>${left > 0 ? `あと ${yen(left)}` : '達成しました'}</span></div>
    ${left > 0 && months != null && months > 0 && html`<small class="muted">${g.date.slice(0, 4)}年${+g.date.slice(5, 7)}月まで あと${months}か月 → 毎月 約${yen(Math.ceil(left / months))} ずつ</small>`}
    ${monthlyInv > 0 && html`<small class="muted">いま毎月 約${yen(monthlyInv)} を投資に回しています(直近3か月の平均)</small>`}
  </button>`;
}

export function GoalSheet({ onClose }) {
  const app = useApp();
  const g = getConf().goal || {};
  const [name, setName] = useState(g.name || '');
  const [amount, setAmount] = useState(g.amount ? String(g.amount) : '');
  const [date, setDate] = useState(g.date || '');
  const save = async (close) => {
    await S.setConf({ goal: +amount > 0 ? { name: name.trim(), amount: +amount, date } : null });
    close();
    app.toast(+amount > 0 ? '目標を保存しました' : '目標をはずしました');
  };
  return html`<${Sheet} title="貯める目標" onClose=${onClose} dirty=${useDirty([name, amount, date])} foot=${(close) => html`<button class="btn primary wide" onClick=${() => save(close)}>目標を保存する</button>`}>
    <div class="form">
      <${Field} label="名前(なくてもよい)"><input value=${name} onChange=${(e) => setName(e.target.value)} placeholder="例: 旅行資金" /></${Field}>
      <${Field} label="めざす額" hint="総資産(手元のお金+投資の評価額)がこの額に届くまでを表示します。空にして保存すると、目標をはずせます"><${NumInput} value=${amount} onChange=${setAmount} placeholder="例: 1000000" suffix="円" /></${Field}>
      <${Field} label="いつまでに(なくてもよい)"><input type="date" value=${date} onChange=${(e) => setDate(e.target.value)} /></${Field}>
    </div>
  </${Sheet}>`;
}
