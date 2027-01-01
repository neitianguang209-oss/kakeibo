// カレンダー: いつ・いくら使ったか。見方は「カレンダー / 週ごと / 月ごと」の3つ。下に収入・支出・合計と日ごとの一覧
import React, { useState, useMemo, useRef } from 'react';
import { html, useApp, Empty, Seg, Bar } from './ui.js';
import { Icon } from './icons.js';
import { TxRow } from './home.js';
import { itemText } from './items.js';
import { yen, today, periodKeyOf, parseD, addDays, groupBy, sum, fold, mdw, md, catList, storeOf, normPay, PAY } from './util.js';
import { txs, sumOf, getConf, upcoming, insights } from './calc.js';
import { Fold, Chev, useOpen, setOpens, AllToggle, Track, BudgetLeft, Pick, FilterBar, SORTS, sortTx, usePersist } from './parts.js';
import { PeriodCards, monthKeys } from './overview.js';
import { transition } from './motion.js';
import * as S from './store.js';

const WEEK = ['月', '火', '水', '木', '金', '土', '日'];
export const rangeLabel = (s) => `(${+s.start.slice(5, 7)}月${+s.start.slice(8)}日〜${+s.end.slice(5, 7)}月${+s.end.slice(8)}日)`;

// 月の選択(‹ 2026年11月 (11月1日〜11月30日) ›)
export function MonthPill({ s, onPrev, onNext, onToday }) {
  return html`<div class="mpill">
    <button class="mp-b" onClick=${onPrev} aria-label="前の月">‹</button>
    <button class="mp-c" onClick=${onToday}><b>${s.key.slice(0, 4)}年${+s.key.slice(5)}月</b><small>${rangeLabel(s)}</small></button>
    <button class="mp-b" onClick=${onNext} aria-label="次の月">›</button>
  </div>`;
}
export function YearPill({ year, onChange }) {
  return html`<div class="mpill">
    <button class="mp-b" onClick=${() => onChange(year - 1)} aria-label="前の年">‹</button>
    <button class="mp-c" onClick=${() => onChange(+today().slice(0, 4))}><b>${year}年</b><small>(1月〜12月)</small></button>
    <button class="mp-b" onClick=${() => onChange(year + 1)} aria-label="次の年">›</button>
  </div>`;
}
// どの画面でも同じ形の「今月の合計」: 支出・収入・投資、その下に収支(収入−支出)
export const totalTitle = (key, startDay = 1) => (key === periodKeyOf(today(), startDay) ? '今月の合計' : `${+key.slice(5)}月の合計`);
export function Totals({ title, s, compact, onClick, children }) {
  const net = s.in - s.out;
  const body = html`<${React.Fragment}>
    <span class="tt-h"><span>${title}</span><span class="tt-net">収支<b class=${'num ' + (net >= 0 ? 'in' : 'out')}>${yen(net, true)}</b>${onClick && html`<span class="chev">›</span>`}</span></span>
    <span class="tt-3">
      <span><small>支出</small><b class="num out">${yen(s.out)}</b></span>
      <span><small>収入</small><b class="num in">${yen(s.in)}</b></span>
      <span><small>投資</small><b class="num inv">${yen(s.inv)}</b></span>
    </span>
    ${children}
  </${React.Fragment}>`;
  const cls = 'totals' + (compact ? ' compact' : '');
  return onClick ? html`<button class=${cls} onClick=${onClick}>${body}</button>` : html`<div class=${cls}>${body}</div>`;
}

// 1日分。見出しを押すと、その日の明細をたたむ(たたんだ場所は覚えておく)
const dayId = (d) => 'd:' + d;
function DayBlock({ d, l, conf, picked, hl }) {
  const [open, toggle] = useOpen(dayId(d), true);
  const o = sum(l.filter((x) => x.type === 'out'), (x) => x.amount);
  return html`<div data-day=${d} class=${'day-group' + (picked === d ? ' picked' : '')}>
    <button class="day-h" aria-expanded=${open} onClick=${() => toggle()}><span>${d.slice(0, 4)}年${md(d).replace('/', '月')}日(${mdw(d).slice(-2, -1)})${!open ? `・${l.length}件` : ''}</span><span class="num">${o ? yen(o) : ''}</span><${Chev} open=${open} /></button>
    <${Fold} open=${open}>${() => l.map((t) => html`<${TxRow} key=${t.id} t=${t} conf=${conf} hl=${hl} />`)}</${Fold}></div>`;
}
function DayList({ list, conf, picked, hl }) {
  const days = [...groupBy(list, (t) => t.date)];
  return html`${days.length > 1 && html`<div class="tools in-list"><span class="muted-s">${list.length}件</span><${AllToggle} ids=${days.map(([d]) => dayId(d))} def /></div>`}
    ${days.map(([d, l]) => html`<${DayBlock} key=${d} d=${d} l=${l} conf=${conf} picked=${picked} hl=${hl} />`)}`;
}
function PeriodRow({ label, sub, inc, out, onClick, open }) {
  return html`<button class="row period-row" aria-expanded=${open} onClick=${onClick}>
    <span class="rm"><span class="rt">${label}</span>${sub && html`<small>${sub}</small>`}</span>
    <span class="rv">${inc > 0 && html`<b class="num in">${yen(inc)}</b>`}<b class="num out">${yen(out)}</b></span>
    ${open === undefined ? html`<span class="chev">›</span>` : html`<${Chev} open=${open} />`}</button>`;
}

// 見方を覚えておく(詳細を見て戻ってきたときのため)
const memory = { view: 'cal', key: null, search: false };

export function Records() {
  const app = useApp();
  const conf = getConf();
  const list = txs();
  const curKey = periodKeyOf(today(), conf.startDay);
  const [view, setViewS] = useState(memory.view);
  const [key, setKeyS] = useState(memory.key || curKey);
  const setView = (v) => { memory.view = v; transition('fade', () => setViewS(v)); };
  const setKey = (k) => { memory.key = k; setKeyS(k); setSel(null); setWeek(null); };
  const [year, setYear] = useState(+(memory.key || curKey).slice(0, 4));
  const [sel, setSel] = useState(null);
  const [week, setWeek] = useState(null);
  const [q, setQ] = useState('');
  const [fl, setFl] = usePersist('search', { cat: '', sub: '', store: '', pay: '', by: 'new' });
  const { cat } = fl;
  const [searchOn, setSearchOnS] = useState(memory.search);
  const setSearchOn = (v) => { memory.search = v; setSearchOnS(v); };
  const head = useRef(null);
  const keys = useMemo(() => monthKeys(list, conf, 2), [list.length, conf.startDay]);
  const s = sumOf(key, conf);
  const isCur = key === curKey;
  const todo = useMemo(() => insights(list, conf).filter((x) => x.level === 'todo'), [S.getVersion()]);

  const days = [];
  for (let d = s.start; d <= s.end; d = addDays(d, 1)) days.push(d);
  const byDay = groupBy(s.list, (t) => t.date);
  const outOf = (d) => sum((byDay.get(d) || []).filter((t) => t.type === 'out'), (t) => t.amount);
  const inOf = (d) => sum((byDay.get(d) || []).filter((t) => t.type === 'in'), (t) => t.amount);
  const lead = (parseD(s.start).getDay() + 6) % 7; // 月曜はじまり
  const upBy = groupBy(useMemo(() => upcoming(62), [S.getVersion()]), (u) => u.date);
  const t0 = today();

  const active = [fl.cat, fl.sub, fl.store, fl.pay];
  const searching = q.trim() || active.some(Boolean);
  const payOf = (t) => normPay(t.pay) || '未記入';
  const found = useMemo(() => {
    if (!searching) return [];
    const f = fold(q);
    return sortTx(list.filter((t) => (!cat || t.cat === cat) && (!fl.sub || t.sub === fl.sub) && (!fl.store || storeOf(t) === fl.store) && (!fl.pay || payOf(t) === fl.pay) && (!f || fold(`${t.memo} ${t.sub || ''} ${t.cat} ${t.amount} ${t.note || ''} ${(t.tags || []).join(' ')} ${itemText(t)}`).includes(f))), fl.by);
  }, [q, fl, S.getVersion()]);
  const opts = useMemo(() => {
    if (!searchOn) return null;
    const count = (l, f) => [...groupBy(l.filter(f), f)].map(([k, x]) => ({ v: k, label: k, n: x.length, note: `${x.length}件` })).sort((a, b) => b.n - a.n);
    const inCat = cat ? list.filter((t) => t.cat === cat) : list;
    return { cats: [...catList('out', conf), ...catList('in', conf)].map((c) => ({ v: c.id, label: c.id })), subs: count(inCat, (t) => t.sub), stores: count(inCat, storeOf), pays: count(list, payOf).sort((a, b) => PAY.indexOf(a.v) - PAY.indexOf(b.v)) };
  }, [searchOn, cat, S.getVersion()]);
  const dlistRef = useRef(null);
  // 日付を押すと、下の一覧のその日へ移る
  const pickDay = (d) => {
    const next = sel === d ? null : d;
    setSel(next);
    if (!next || !byDay.get(next)) return;
    setOpens([dayId(next)], true);
    requestAnimationFrame(() => dlistRef.current?.querySelector(`[data-day="${next}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  // 週ごと(月曜はじまり)
  const weeks = [];
  for (const d of days) {
    if (!weeks.length || (parseD(d).getDay() + 6) % 7 === 0) weeks.push([]);
    weeks[weeks.length - 1].push(d);
  }
  // 月ごと
  const months = view === 'month' ? Array.from({ length: 12 }, (_, i) => sumOf(`${year}-${String(i + 1).padStart(2, '0')}`, conf)) : [];

  const budget = conf.budget || 0;
  const left = budget - s.out;

  return html`<div class="page records">
    <${Bar} right=${html`<button class="icon-btn" onClick=${() => setSearchOn(!searchOn)} aria-label=${searchOn ? 'さがすのをやめる' : 'さがす'}><${Icon} k=${searchOn ? 'close' : 'search'} size="20" />${!searchOn && active.some(Boolean) && html`<i class="dot-on"></i>`}</button>`}>
      ${searchOn ? html`<h1>さがす</h1>` : html`<${Seg} label="見方" value=${view} onChange=${(v) => { setView(v); setYear(+key.slice(0, 4)); }} options=${[{ v: 'cal', label: 'カレンダー' }, { v: 'week', label: '週' }, { v: 'month', label: '月' }]} />`}</${Bar}>
    ${searchOn && html`<div class="search"><input type="search" autoFocus=${!searching} placeholder="内容・お店・タグ・品名・金額" value=${q} onChange=${(e) => setQ(e.target.value)} aria-label="ことばでさがす" /></div>
      <${FilterBar} active=${active} onClear=${() => setFl({ cat: '', sub: '', store: '', pay: '' })}>
        <${Pick} label="分類" value=${fl.cat} options=${opts.cats} onChange=${(v) => setFl({ cat: v, sub: '' })} />
        <${Pick} label="小分類" value=${fl.sub} options=${opts.subs} onChange=${(v) => setFl({ sub: v })} />
        <${Pick} label="お店" value=${fl.store} options=${opts.stores} onChange=${(v) => setFl({ store: v })} />
        <${Pick} label="払い方" value=${fl.pay} options=${opts.pays} onChange=${(v) => setFl({ pay: v })} />
        <${Pick} label="並び" noAll value=${fl.by} options=${SORTS} onChange=${(v) => setFl({ by: v })} />
      </${FilterBar}>`}
    ${searchOn ? html`
      ${searching ? html`<div class="found-sum">${found.length}件・支出 ${yen(sum(found.filter((t) => t.type === 'out'), (t) => t.amount))}</div>
        ${found.length ? html`<div class="dlist">${fl.by === 'new' || fl.by === 'old' ? html`<${DayList} list=${found.slice(0, 300)} conf=${conf} hl=${q.trim()} />` : html`<div class="day-group">${found.slice(0, 300).map((t) => html`<${TxRow} key=${t.id} t=${t} conf=${conf} hl=${q.trim()} dated />`)}</div>`}</div>` : html`<${Empty} title="合う記録はありません" body="言葉を短くするか、しぼり込みを外してみてください。"><button class="btn" onClick=${() => { setQ(''); setFl({ cat: '', sub: '', store: '', pay: '' }); }}>すべて外す</button></${Empty}>`}
        ${found.length > 300 && html`<p class="fine center">はじめの300件を出しています。条件を足すとしぼれます。</p>`}` : html`<${Empty} title="言葉・分類・お店・払い方でさがせます" />`}`
    : view === 'month' ? html`
      <${YearPill} year=${year} onChange=${setYear} />
      <${Totals} title=${`${year}年の合計`} s=${{ in: sum(months, (m) => m.in), out: sum(months, (m) => m.out), inv: sum(months, (m) => m.inv) }} />
      <div class="sec flush">${months.filter((m) => m.in || m.out).reverse().map((m) => html`<${PeriodRow} key=${m.key} label=${`${+m.key.slice(5)}月`} sub=${`収支 ${yen(m.in - m.out, true)}${m.inv ? `・投資 ${yen(m.inv)}` : ''}`} inc=${m.in} out=${m.out} onClick=${(e) => { memory.view = 'cal'; transition('in', () => { setKey(m.key); setViewS('cal'); window.scrollTo(0, 0); }, e.currentTarget); }} />`)}</div>
      ${!months.some((m) => m.in || m.out) && html`<${Empty} title="この年の記録はありません" />`}`
    : html`
      <${Track} of=${head}><span>${totalTitle(s.key, conf.startDay)} 支出 <b class="num">${yen(s.out)}</b></span>${budget > 0 && html`<${BudgetLeft} k=${key} out=${s.out} budget=${budget} />`}</${Track}>
      <div ref=${head}><${PeriodCards} keys=${keys} k=${key} onKey=${setKey} conf=${conf} list=${list} /></div>
      <div class="pan-body">
      ${view === 'cal' && html`<div class="cal">
        <div class="cal-grid head">${WEEK.map((w, i) => html`<span key=${w} class=${i === 6 ? 'sun' : i === 5 ? 'sat' : ''}>${w}</span>`)}</div>
        <div class="cal-grid">
          ${Array.from({ length: lead }, (_, i) => html`<span key=${'b' + i} class="cd blank"></span>`)}
          ${days.map((d) => {
            const o = outOf(d), inc = inOf(d);
            const dow = (parseD(d).getDay() + 6) % 7;
            return html`<button key=${d} class=${'cd' + (d === t0 ? ' today' : '') + (sel === d ? ' sel' : '')} aria-label=${`${md(d)} 支出${o}円 収入${inc}円`} onClick=${() => pickDay(d)}>
              <span class=${'cdn' + (dow === 6 ? ' sun' : dow === 5 ? ' sat' : '')}>${+d.slice(8)}</span>
              ${inc > 0 && html`<span class="cdi num">${inc.toLocaleString('ja-JP')}</span>`}
              ${o > 0 && html`<span class="cdo num">${o.toLocaleString('ja-JP')}</span>`}
              ${d > t0 && upBy.get(d) && html`<span class="cdp" title="支払いの予定"></span>`}
            </button>`;
          })}
          ${Array.from({ length: (7 - ((lead + days.length) % 7)) % 7 }, (_, i) => html`<span key=${'e' + i} class="cd blank"></span>`)}
        </div>
      </div>`}
      ${budget > 0 && html`<button class=${'strip' + (left < 0 ? ' warn' : '')} onClick=${(e) => app.go('budget', 'in', e.currentTarget)}><span>${left >= 0 ? (isCur ? '今月あと使える' : '予算の残り') : '予算を超えた額'}<b class="num">${yen(Math.abs(left))}</b></span><span class="chev">›</span></button>`}
      ${todo.length > 0 && html`<button class="strip warn" onClick=${() => (todo[0].tx ? app.edit(S.getOne(todo[0].tx)) : app.go(todo[0].go || 'recs'))}><span>確認してほしいこと ${todo.length}件</span><span class="chev">›</span></button>`}
      ${view === 'week' ? html`<div class="sec flush">${weeks.map((w, i) => {
        const l = s.list.filter((t) => t.date >= w[0] && t.date <= w[w.length - 1]);
        const open = week === i;
        return html`<div key=${w[0]}><${PeriodRow} label=${`${md(w[0])} 〜 ${md(w[w.length - 1])}`} sub=${`${l.length}件`} open=${open}
          inc=${sum(l.filter((t) => t.type === 'in'), (t) => t.amount)} out=${sum(l.filter((t) => t.type === 'out'), (t) => t.amount)} onClick=${() => setWeek(open ? null : i)} />
          ${open && html`<div class="period-body"><${DayList} list=${l} conf=${conf} /></div>`}</div>`;
      })}</div>`
      : html`
        ${sel && html`<div class="sel-bar"><b>${mdw(sel)}</b><span>${byDay.get(sel) ? `支出 ${yen(outOf(sel))}` : '記録なし'}</span><button class="btn small" onClick=${() => app.edit(null, { date: sel })}>＋ この日に記録</button></div>`}
        ${sel && (upBy.get(sel) || []).map((u, i) => html`<div key=${i} class="row plan"><span class="rm"><span class="rt">${u.rec?.name || u.plan?.name + ' 積立'}</span><small>支払いの予定</small></span><b class="num">${yen(u.amount)}</b></div>`)}
        <div class="dlist" ref=${dlistRef}><${DayList} list=${s.list} conf=${conf} picked=${sel} /></div>
        ${!s.list.length && html`<${Empty} title="この月の記録はまだありません"><button class="btn" onClick=${() => app.edit(null, { date: sel || (isCur ? t0 : s.start) })}>記録する</button></${Empty}>`}`}
      </div>`}
    <div class="bottom-space"></div>
  </div>`;
}
