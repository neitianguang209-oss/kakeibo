// ふりかえり: 月のペースと先月との増減(レポートの上)・ジャンル別・お金の使い方のくせ
import React, { useState, useMemo } from 'react';
import { html, useApp, Seg, Empty, PageHead } from './ui.js';
import { LineChart, Bars } from './charts.js';
import { CatIcon } from './icons.js';
import { TxRow } from './home.js';
import { MonthPill, YearPill } from './records.js';
import { yen, short, md, today, addDays, addMonths, periodKeyOf, periodOf, parseD, sum, groupBy, catInfo, normPay, storeOf, PAY } from './util.js';
import { txs, summary, getConf } from './calc.js';
import { Chev } from './parts.js';
import { linesOf, partOf, hasGenre, tagPart, NONE } from './breakdown.js';
import * as S from './store.js';

const daysOf = (start, end) => { const o = []; for (let d = start; d <= end; d = addDays(d, 1)) o.push(d); return o; };
const outOnly = (l) => l.filter((t) => t.type === 'out');

// ---- 月のふりかえり(レポートの月間の上)
export function ReviewCard({ s, conf, list }) {
  const app = useApp();
  const t0 = today();
  const isCur = t0 >= s.start && t0 <= s.end;
  const future = t0 < s.start;
  if (future) return null;
  const last = isCur ? t0 : s.end;
  const days = daysOf(s.start, s.end);
  const done = days.filter((d) => d <= last);
  const p = periodOf(addMonths(s.key, -1), conf.startDay);
  const pdays = daysOf(p.start, p.end);
  const pout = outOnly(list.filter((t) => t.date >= p.start && t.date <= p.end));
  const byDay = groupBy(s.outList, (t) => t.date);
  const pByDay = groupBy(pout, (t) => t.date);
  let acc = 0, pacc = 0;
  const cur = days.map((d) => { acc += sum(byDay.get(d) || [], (t) => t.amount); return d <= last ? acc : null; });
  const prev = days.map((_, i) => { if (i < pdays.length) pacc += sum(pByDay.get(pdays[i]) || [], (t) => t.amount); return pacc; });
  // 比べるのは「先月の同じ日数まで」(月の途中でも公平に)
  const cutoff = pdays[Math.min(done.length, pdays.length) - 1] || p.end;
  const pSame = pout.filter((t) => t.date <= cutoff);
  const prevAt = prev[done.length - 1] || 0;
  const varList = s.outList.filter((t) => !t.rec);
  const perDay = sum(varList, (t) => t.amount) / Math.max(1, done.length);
  const noSpend = done.filter((d) => !(byDay.get(d) || []).some((t) => !t.rec)).length;
  const big = [...varList].sort((a, b) => b.amount - a.amount)[0];
  const m = new Map();
  for (const t of s.outList) m.set(t.cat, (m.get(t.cat) || 0) + t.amount);
  const pm = new Map();
  for (const t of pSame) pm.set(t.cat, (pm.get(t.cat) || 0) + t.amount);
  const changes = [...new Set([...m.keys(), ...pm.keys()])].map((c) => ({ cat: c, now: m.get(c) || 0, diff: (m.get(c) || 0) - (pm.get(c) || 0) })).filter((x) => Math.abs(x.diff) >= 300).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 4);
  const lbl = `${+s.key.slice(5)}月`;
  const diffAll = acc - (isCur ? prevAt : pacc);
  return html`<section class="card review">
    <div class="card-h"><h3>ふりかえり</h3><small class=${'num rv-diff' + (diffAll > 0 ? ' more' : '')}>${isCur ? '先月の同じ時期より' : '先月より'} ${diffAll > 0 ? '+' : diffAll < 0 ? '−' : '±'}${yen(Math.abs(diffAll))}</small></div>
    <${LineChart} id=${'rv:' + s.key} xs=${days} height=${150} zero fmtY=${(v, full) => (full ? yen(v) : short(v))} fmtX=${(d) => md(d)}
      series=${[{ key: 'cur', label: lbl, color: 'var(--out)', values: cur }, { key: 'prev', label: `${+p.key.slice(5)}月`, color: 'var(--ink3)', values: prev, dash: true }]}
      baseline=${conf.budget > 0 ? conf.budget : null} />
    ${conf.budget > 0 && html`<p class="fine rv-note">横の線は予算 ${yen(conf.budget)}。線より下なら予算内のペース。</p>`}
    <div class="rv-stats">
      <div><small>ふだんの出費 1日あたり</small><b class="num">${yen(perDay)}</b></div>
      <div><small>使わなかった日</small><b class="num">${noSpend}<em>/${done.length}日</em></b></div>
      <div><small>記録</small><b class="num">${s.list.length}<em>件</em></b></div>
      ${big ? html`<button onClick=${() => app.open('detail', big.id)}><small>いちばん大きな出費</small><b class="num">${yen(big.amount)}</b><em class="rv-sub">${big.memo || big.cat}</em></button>` : html`<div><small>いちばん大きな出費</small><b>—</b></div>`}
    </div>
    ${changes.length > 0 && html`<div class="rv-ch"><h4 class="sub-h">${isCur ? '先月の同じ時期と比べて' : '先月と比べて'}</h4>
      ${changes.map((x) => html`<button key=${x.cat} class="row" onClick=${(e) => app.go(['cat', 'out', encodeURIComponent(x.cat), s.start, s.end].join('/'), 'in', e.currentTarget)}>
        <span class="ri"><${CatIcon} id=${x.cat} conf=${conf} size="20" /></span><span class="rm"><span class="rt">${x.cat}</span><small>${yen(x.now)}</small></span>
        <b class=${'num ' + (x.diff > 0 ? 'out' : 'in')}>${x.diff > 0 ? '+' : '−'}${yen(Math.abs(x.diff))}</b><span class="chev">›</span></button>`)}</div>`}
  </section>`;
}

// ---- 期間をえらぶ(月・年・全期間)。画面ごとに覚えておく
const mem = {};
function usePeriod(name) {
  const conf = getConf();
  const list = txs();
  const curKey = periodKeyOf(today(), conf.startDay);
  const firstKey = list.length ? periodKeyOf(list[list.length - 1].date, conf.startDay) : curKey;
  const [st, setSt0] = useState(mem[name] || { view: 'month', key: curKey, yr: +curKey.slice(0, 4) });
  const setSt = (p) => { const n = { ...st, ...p }; mem[name] = n; setSt0(n); };
  let start, end, label, months;
  if (st.view === 'month') { const p = periodOf(st.key, conf.startDay); start = p.start; end = p.end; label = `${+st.key.slice(5)}月`; months = 1; }
  else if (st.view === 'year') { start = periodOf(`${st.yr}-01`, conf.startDay).start; end = periodOf(`${st.yr}-12`, conf.startDay).end; label = `${st.yr}年`; months = 12; }
  else { start = periodOf(firstKey, conf.startDay).start; end = periodOf(curKey, conf.startDay).end; label = '全期間'; months = Math.max(1, (+curKey.slice(0, 4) - +firstKey.slice(0, 4)) * 12 + +curKey.slice(5) - +firstKey.slice(5) + 1); }
  const head = html`<${React.Fragment}>
    <${Seg} label="期間" value=${st.view} onChange=${(v) => setSt({ view: v })} options=${[{ v: 'month', label: '月間' }, { v: 'year', label: '年間' }, { v: 'all', label: '全期間' }]} />
    ${st.view === 'month' && html`<${MonthPill} s=${periodOf(st.key, conf.startDay)} onPrev=${() => setSt({ key: addMonths(st.key, -1) })} onNext=${() => setSt({ key: addMonths(st.key, 1) })} onToday=${() => setSt({ key: curKey })} />`}
    ${st.view === 'year' && html`<${YearPill} year=${st.yr} onChange=${(y) => setSt({ yr: y })} />`}
  </${React.Fragment}>`;
  return { conf, list, start, end, label, months, head, rows: list.filter((t) => t.date >= start && t.date <= end) };
}

// ---- ジャンル別: カテゴリをまたいで同じジャンルを1つに(例: 趣味の読書 + 教育費の読書)
export function GenrePage() {
  const app = useApp();
  const { conf, list, rows, head, label } = usePeriod('genre');
  const [open, setOpen] = useState(null);
  const out = outOnly(rows);
  const total = sum(out, (t) => t.amount);
  const groups = useMemo(() => {
    const m = new Map();
    for (const t of out) {
      // レシートの品目は、品目ごとのジャンルに分けて数える(レポートと同じ分け方)
      for (const name of new Set(linesOf(t).map((l) => l.g))) {
        const k = name === NONE ? '' : name;
        const part = partOf(t, name);
        const g = m.get(k) || { k, amount: 0, n: 0, cats: new Map(), tags: new Map(), list: [] };
        g.amount += part; g.n++; g.list.push(t);
        g.cats.set(t.cat, (g.cats.get(t.cat) || 0) + part);
        for (const [tg, a] of tagPart(t, name)) g.tags.set(tg, (g.tags.get(tg) || 0) + a);
        m.set(k, g);
      }
    }
    return [...m.values()].sort((a, b) => !a.k - !b.k || b.amount - a.amount);
  }, [rows]);
  const none = groups.find((g) => !g.k);
  const named = groups.filter((g) => g.k);
  const trend = (k) => {
    const cur = periodKeyOf(today(), conf.startDay);
    const keys = Array.from({ length: 6 }, (_, i) => addMonths(cur, i - 5));
    return { labels: keys.map((x) => +x.slice(5) + '月'), values: keys.map((x) => { const p = periodOf(x, conf.startDay); return sum(list.filter((t) => t.type === 'out' && t.date >= p.start && t.date <= p.end && hasGenre(t, k)), (t) => partOf(t, k)); }) };
  };
  return html`<div class="page genrepage">
    <${PageHead} title="ジャンル別" />
    ${head}
    <div class="totalbox"><div class="label">${label}の支出・ジャンル ${named.length}種類</div><div class="num hero-num out">${yen(total)}</div></div>
    ${none && html`<button class="strip" onClick=${() => app.go('sort')}><span>ジャンルなし ${none.n}件・${yen(none.amount)}(${Math.round((none.amount / (total || 1)) * 100)}%)</span><span class="chev-t">振り分ける ›</span></button>`}
    ${named.length ? html`<div class="sec flush">${named.map((g) => {
      const isOpen = open === g.k;
      const cats = [...g.cats].sort((a, b) => b[1] - a[1]);
      const tags = [...g.tags].filter(([k]) => k).sort((a, b) => b[1] - a[1]);
      const tr = isOpen ? trend(g.k) : null;
      return html`<div key=${g.k}>
        <button class=${'row cat-row' + (isOpen ? ' on' : '')} aria-expanded=${isOpen} onClick=${() => setOpen(isOpen ? null : g.k)}>
          <span class="ri"><${CatIcon} id=${cats[0][0]} conf=${conf} /></span>
          <span class="rm"><span class="rt">${g.k}</span><small>${cats.map(([c]) => c).join('・')}・${g.n}件</small><span class="share"><i style=${{ width: `${(g.amount / (total || 1)) * 100}%`, background: catInfo(cats[0][0], conf).color }}></i></span></span>
          <span class="rv"><b class="num">${yen(g.amount)}</b><em class="num">${((g.amount / (total || 1)) * 100).toFixed(1)}%</em></span><${Chev} open=${isOpen} /></button>
        ${isOpen && html`<div class="g-open">
          ${cats.length > 1 && html`<div class="g-cats">${cats.map(([c, a]) => html`<span key=${c}>${c} <b class="num">${yen(a)}</b></span>`)}</div>`}
          ${tags.length > 0 && html`<h4 class="sub-h">タグ</h4><div class="tag-bars">${tags.map(([k, a]) => html`<div key=${k} class="tb"><span>${k}</span><i style=${{ width: `${(a / g.amount) * 100}%` }}></i><b class="num">${yen(a)}</b></div>`)}</div>`}
          <h4 class="sub-h">ここ6か月</h4>
          <${Bars} labels=${tr.labels} height=${120} fmt=${(v, full) => (full ? yen(v) : short(v))} series=${[{ key: 'v', label: g.k, color: catInfo(cats[0][0], conf).color, values: tr.values }]} />
          <div class="dlist">${g.list.slice(0, 30).map((t) => html`<${TxRow} key=${t.id} t=${t} conf=${conf} />`)}</div>
          ${g.list.length > 30 && html`<p class="fine">ほか${g.list.length - 30}件</p>`}
        </div>`}
      </div>`;
    })}</div>` : html`<${Empty} title="ジャンルの付いた記録がまだありません" body="「ジャンルを振り分ける」で、まとめて付けられます。" />`}
    <p class="fine">ジャンルが同じ名前なら、カテゴリがちがっても1つにまとめています(例: 趣味の「読書」と教育費の「読書」)。タグが2つ以上の記録は金額をタグの数で等分しています。</p>
    <div class="bottom-space"></div>
  </div>`;
}

// ---- お金の使い方のくせ: 曜日・お店・払い方・金額の大きさ・大きな出費・使わなかった日
const BUCKETS = [[500, '〜500円'], [1000, '〜1,000円'], [3000, '〜3,000円'], [10000, '〜1万円'], [Infinity, '1万円〜']];
export function HabitsPage() {
  const { conf, rows, head, label, start, end } = usePeriod('habits');
  const out = outOnly(rows).filter((t) => !t.rec);
  const total = sum(out, (t) => t.amount);
  const last = end < today() ? end : today();
  const days = start <= last ? daysOf(start, last) : [];
  const WD = ['月', '火', '水', '木', '金', '土', '日'];
  const wdOf = (d) => (parseD(d).getDay() + 6) % 7;
  const wdN = WD.map((_, i) => days.filter((d) => wdOf(d) === i).length || 1);
  const wdSum = WD.map((_, i) => sum(out.filter((t) => wdOf(t.date) === i), (t) => t.amount));
  const stores = [...groupBy(out.filter((t) => storeOf(t)), (t) => storeOf(t))].map(([k, l]) => ({ k, n: l.length, a: sum(l, (t) => t.amount) })).sort((a, b) => b.a - a.a).slice(0, 10);
  const pays = [...groupBy(out, (t) => normPay(t.pay) || '未記入')].map(([k, l]) => ({ k, n: l.length, a: sum(l, (t) => t.amount) })).sort((a, b) => (a.k === '未記入') - (b.k === '未記入') || b.a - a.a);
  const buckets = BUCKETS.map(([max, l], i) => { const lo = i ? BUCKETS[i - 1][0] : 0; const x = out.filter((t) => t.amount > lo && t.amount <= max); return { l, n: x.length, a: sum(x, (t) => t.amount) }; });
  const big = [...out].sort((a, b) => b.amount - a.amount).slice(0, 10);
  const spent = new Set(out.map((t) => t.date));
  let streak = 0, best = 0;
  for (const d of days) { if (spent.has(d)) streak = 0; else best = Math.max(best, ++streak); }
  const noDays = days.filter((d) => !spent.has(d)).length;
  const bar = (a, max) => html`<i style=${{ width: `${(a / (max || 1)) * 100}%` }}></i>`;
  const maxB = Math.max(...buckets.map((b) => b.a), 1);
  return html`<div class="page habits">
    <${PageHead} title="お金の使い方のくせ" />
    ${head}
    <p class="muted">${label}の、固定費をのぞいたふだんの出費 ${yen(total)}(${out.length}件)から見ています。</p>
    ${!out.length ? html`<${Empty} title="この期間の出費はありません" />` : html`<${React.Fragment}>
    <section class="card"><h3>曜日ごと(1日あたり)</h3>
      <${Bars} id=${'hab:' + label} labels=${WD} height=${140} fmt=${(v, full) => (full ? yen(v) : short(v))} series=${[{ key: 'w', label: '1日あたり', color: 'var(--out)', values: wdSum.map((v, i) => Math.round(v / wdN[i])) }]} />
      <p class="fine">いちばん使う曜日は ${WD[wdSum.map((v, i) => v / wdN[i]).reduce((b, v, i, a) => (v > a[b] ? i : b), 0)]}曜日。</p></section>
    <section class="card"><h3>使わなかった日</h3>
      <div class="rv-stats two"><div><small>出費ゼロの日</small><b class="num">${noDays}<em>/${days.length}日</em></b></div><div><small>いちばん長く続いた</small><b class="num">${best}<em>日</em></b></div></div></section>
    <section class="card"><h3>1回の金額の大きさ</h3>
      <div class="hbars">${buckets.map((b) => html`<div key=${b.l} class="hb"><span>${b.l}</span><span class="hb-t">${bar(b.a, maxB)}</span><b class="num">${yen(b.a)}</b><small>${b.n}回</small></div>`)}</div>
      <p class="fine">小さな出費も、回数が多いと合計は大きくなります。</p></section>
    ${stores.length > 0 && html`<section class="card"><h3>よく使うお店</h3>
      <div class="hbars">${stores.map((x) => html`<div key=${x.k} class="hb"><span class="hb-n">${x.k}</span><span class="hb-t">${bar(x.a, stores[0].a)}</span><b class="num">${yen(x.a)}</b><small>${x.n}回</small></div>`)}</div>
      <p class="fine">お店の欄が空の記録は、内容の「◯◯店：」「(◯◯店)」から読み取っています。</p></section>`}
    <section class="card"><h3>払い方</h3>
      <div class="hbars">${pays.map((x) => html`<div key=${x.k} class="hb"><span class="hb-n">${x.k}</span><span class="hb-t">${bar(x.a, total)}</span><b class="num">${Math.round((x.a / (total || 1)) * 100)}%</b><small>${x.n}回</small></div>`)}</div>
      ${pays.some((x) => !PAY.includes(x.k) && x.k !== '未記入') && html`<p class="fine">「クレジットカード」「口座引落」などの書き方のちがいは、4つの払い方にまとめています。</p>`}</section>
    <h4 class="grp">大きな出費 トップ10</h4>
    <div class="dlist">${big.map((t) => html`<${TxRow} key=${t.id} t=${t} conf=${conf} />`)}</div>
    </${React.Fragment}>`}
    <div class="bottom-space"></div>
  </div>`;
}

// ---- 年のカテゴリ×月の表(推移の画面の下)
export function CatMonthTable({ keys, list, conf }) {
  const app = useApp();
  const ms = keys.map((k) => summary(list, k, conf));
  const cats = [...new Set(ms.flatMap((m) => m.byCat.map((c) => c.cat)))].map((c) => ({ c, tot: sum(ms, (m) => m.byCat.find((x) => x.cat === c)?.amount || 0) })).sort((a, b) => b.tot - a.tot);
  const max = Math.max(1, ...ms.flatMap((m) => m.byCat.map((c) => c.amount)));
  if (!cats.length) return null;
  return html`<section class="card"><h3>カテゴリ × 月</h3>
    <div class="cm-wrap"><table class="cm">
      <thead><tr><th></th>${ms.map((m) => html`<th key=${m.key}>${+m.key.slice(5)}月</th>`)}</tr></thead>
      <tbody>${cats.map(({ c }) => html`<tr key=${c}><th>${c}</th>${ms.map((m) => {
        const a = m.byCat.find((x) => x.cat === c)?.amount || 0;
        return html`<td key=${m.key} style=${a ? { background: `color-mix(in srgb, ${catInfo(c, conf).color} ${Math.round(10 + (a / max) * 60)}%, transparent)` } : null} onClick=${(e) => a && app.go(['cat', 'out', encodeURIComponent(c), m.start, m.end].join('/'), 'in', e.currentTarget)}>${a ? short(a) : ''}</td>`;
      })}</tr>`)}</tbody>
    </table></div>
    <p class="fine">色が濃いほど多い月。押すとその月の記録。</p></section>`;
}
