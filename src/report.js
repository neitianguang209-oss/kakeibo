// レポート: 円グラフ → カテゴリ(その場で開く: 小分類 › 明細) → 先月との比較 の順に見る。推移・見直し・見通しは1段下の画面に
import React, { useState, useMemo, useRef } from 'react';
import { html, useApp, Seg, Empty, PageHead, Bar } from './ui.js';
import { Donut, Bars } from './charts.js';
import { Icon, CatIcon } from './icons.js';
import { TxRow } from './home.js';
import { Totals } from './records.js';
import { yen, pct, today, periodKeyOf, periodOf, addMonths, addDays, sum, catInfo, short, md, mdw, groupBy, storeOf, normPay, PAY } from './util.js';
import { txs, summary, getConf, insights, nextMonthPlan, monthLabel, sumOf } from './calc.js';
import * as S from './store.js';
import { shortName } from './assets.js';
import { ReviewCard, CatMonthTable } from './review.js';
import { genres, genreColor, genreId, GenreRows, partOf, hasGenre, tagPart, tagsIn, NONE } from './breakdown.js';
import { mem, PeriodCards, YearGrid, TopCats, WeekReviews, WeekCard, monthKeys, weeksIn, weekOf, weekSum, periodTitle } from './overview.js';
import { Fold, Chev, useOpen, AllToggle, Track, BudgetLeft, Pick, FilterBar, SORTS, sortTx, usePersist } from './parts.js';
import { transition, useGrow } from './motion.js';
import { upTo } from './nav.js';

const mergeCats = (arrs) => {
  const m = new Map();
  for (const a of arrs) for (const r of a) { const x = m.get(r.cat) || { cat: r.cat, amount: 0, n: 0 }; x.amount += r.amount; x.n += r.n; m.set(r.cat, x); }
  return [...m.values()].sort((a, b) => b.amount - a.amount);
};
// 月ごとの集計をまとめて、1年・全期間の集計にする
const merge = (ss) => ({
  key: ss[0].key, start: ss[0].start, end: ss[ss.length - 1].end,
  list: ss.flatMap((x) => x.list),
  out: sum(ss, (x) => x.out), in: sum(ss, (x) => x.in), inv: sum(ss, (x) => x.inv), fixed: sum(ss, (x) => x.fixed), variable: sum(ss, (x) => x.variable),
  byCat: mergeCats(ss.map((x) => x.byCat)), incByCat: mergeCats(ss.map((x) => x.incByCat)),
  invRows: ss.flatMap((x) => x.invRows),
});

function useRange(conf, list) {
  const curKey = periodKeyOf(today(), conf.startDay);
  const firstKey = list.length ? periodKeyOf(list[list.length - 1].date, conf.startDay) : curKey;
  return { curKey, firstKey, allKeys: monthKeys(list, conf) };
}

// カテゴリ1行。押すとその場で開き、中に小分類と明細。いちばん下の行で、そのカテゴリの画面へ
function CatBlock({ r, mode, color, tot, diff, inside, prevInside, conf, onZoom }) {
  const app = useApp();
  const [on, toggle] = useOpen(`c:${mode}:${r.cat}`);
  const top = inside.filter((g) => g.k !== NONE).slice(0, 3).map((g) => `${g.k} ${yen(g.a)}`).join('・');
  return html`<div class="cat-acc">
    <button class=${'row cat-row' + (on ? ' on' : '')} aria-expanded=${on} onClick=${() => toggle()}>
      <span class="ri"><${CatIcon} id=${r.cat} conf=${conf} /></span>
      <span class="rm"><span class="rt">${r.cat}${diff != null && Math.abs(diff) >= 100 && html`<small class=${'mdiff ' + (diff > 0 ? 'up' : 'dn')}>${diff > 0 ? '+' : '−'}${short(Math.abs(diff))}</small>`}</span>${!on && top && html`<small class="what">${top}</small>`}<span class="share"><i style=${{ width: `${(r.amount / (tot || 1)) * 100}%`, background: color }}></i></span></span>
      <span class="rv"><b class="num">${yen(r.amount)}</b><em class="num">${((r.amount / (tot || 1)) * 100).toFixed(1)}%</em></span><${Chev} open=${on} /></button>
    <${Fold} open=${on}>${() => html`<div class="cat-in"><${GenreRows} rows=${inside} total=${r.amount} prev=${prevInside?.()} mode=${mode} cat=${r.cat} onZoom=${(k, el) => onZoom(r.cat, el, k)} />
      <button class="row in-row" onClick=${(e) => onZoom(r.cat, e.currentTarget)}><span class="rm">${r.cat}の推移と記録</span><span class="chev">›</span></button>
      <button class="row in-row" onClick=${() => app.open('group', { cat: r.cat, mode })}><span class="rm">${r.cat}の分け方を変える</span><span class="chev">›</span></button></div>`}</${Fold}>
  </div>`;
}

export function Report({ year = false }) {
  const app = useApp();
  const conf = getConf();
  const list = txs();
  const { curKey, firstKey, allKeys } = useRange(conf, list);
  const [, bump] = useState(0);
  const set = (patch) => { Object.assign(mem, patch); bump((x) => x + 1); };
  const view = year ? 'year' : mem.view === 'year' ? 'month' : mem.view;
  const key = allKeys.includes(mem.key) ? mem.key : curKey;
  const wks = useMemo(() => weeksIn(periodOf(firstKey, conf.startDay).start, today()), [firstKey, conf.startDay]);
  const wk = wks.includes(mem.wk) ? mem.wk : weekOf(today());
  const yr = mem.yr || +key.slice(0, 4);
  const mode = mem.mode;
  const isM = view === 'month';
  const sums = useMemo(() => (view === 'week' ? [weekSum(list, wk)] : (isM ? [key] : year ? Array.from({ length: 12 }, (_, i) => `${yr}-${String(i + 1).padStart(2, '0')}`) : allKeys).map((k) => sumOf(k, conf))), [view, key, yr, wk, S.getVersion()]);
  const s = sums.length === 1 ? sums[0] : merge(sums);
  const tips = useMemo(() => insights(list, conf), [S.getVersion()]);
  const next = useMemo(() => nextMonthPlan(list, conf), [S.getVersion()]);
  const head = useRef(null);
  const [listRef, listGrow] = useGrow(`rows:${view}:${isM ? key : view === 'week' ? wk : yr}:${mode}`);

  // 投資は積立(銘柄)ごと
  const invBy = [...groupBy(s.invRows, (x) => shortName(x.name))].map(([cat, l]) => ({ cat, amount: sum(l, (x) => x.amount), n: l.length })).sort((a, b) => b.amount - a.amount);
  const rows = mode === 'out' ? s.byCat : mode === 'in' ? s.incByCat : invBy;
  const tot = mode === 'out' ? s.out : mode === 'in' ? s.in : s.inv;
  const word = mode === 'out' ? '支出' : mode === 'in' ? '収入' : '投資';
  const colorOf = (r, i) => (mode === 'inv' ? ['var(--c-inv)', 'var(--s1)', 'var(--s4)', 'var(--s2)'][i % 4] : catInfo(r.cat, conf).color);
  const donut = rows.map((r, i) => ({ key: r.cat, label: r.cat, value: r.amount, color: colorOf(r, i), fmt: yen(r.amount) }));
  const months = sums.filter((x) => x.out > 0 || x.in > 0).length || 1;
  const budget = conf.budget || 0;
  const itemN = s.list.filter((t) => t.items?.length).length;
  // 前の期間(月・週)との差
  const prevS = isM ? sumOf(addMonths(key, -1), conf) : view === 'week' ? weekSum(list, addDays(wk, -7)) : null;
  const done = isM ? key !== curKey : view === 'week' && wk !== weekOf(today());
  const prevOf = (cat) => (mode === 'out' ? prevS?.byCat : prevS?.incByCat)?.find((x) => x.cat === cat)?.amount || 0;
  const catName = (t) => t.cat || (mode === 'in' ? 'その他収入' : 'その他');
  const byCatGenres = useMemo(() => (mode === 'inv' ? new Map() : new Map([...groupBy(s.list.filter((t) => t.type === mode), catName)].map(([c, l]) => [c, genres(l)]))), [view, key, yr, wk, mode, S.getVersion()]);
  const noSub = s.list.filter((t) => t.type === 'out' && !t.sub && !t.rec).length;
  const zoom = (cat, el, sub) => app.go(mode === 'inv' ? 'assets/port' : ['cat', mode, encodeURIComponent(cat), s.start, s.end, ...(sub ? [encodeURIComponent(sub)] : [])].join('/'), 'in', el);
  const setView = (v) => {
    if (v === view) return;
    if (v === 'year') { mem.yr = +key.slice(0, 4); app.go('overview', 'crane'); return; }
    mem.view = v;
    if (year) app.go('report', 'in'); else transition('fade', () => bump((x) => x + 1));
  };
  const link = (label, to, value) => html`<button class="row" onClick=${(e) => app.go(to, 'in', e.currentTarget)}><span class="rm"><span class="rt">${label}</span></span>${value && html`<span class="rv"><em class="num">${value}</em></span>`}<span class="chev">›</span></button>`;
  const years = [...new Set(allKeys.map((k) => k.slice(0, 4)))].reverse();
  const title = isM ? `${+key.slice(5)}月` : view === 'week' ? periodTitle(s.start, s.end, conf).label : year ? `${yr}年` : '全期間';
  const dAll = prevS ? tot - (mode === 'out' ? prevS.out : mode === 'in' ? prevS.in : prevS.inv) : 0;
  const modes = [['out', '支出', s.out], ['in', '収入', s.in], ['inv', '投資', s.inv]];

  return html`<div class="page report">
    <${Bar} right=${year ? html`<button class="icon-btn" onClick=${() => setView('month')} aria-label="月を開く"><${Icon} k="near" size="22" /></button>` : html`<button class="icon-btn far-btn" onClick=${() => setView('year')} aria-label="12か月の一覧を開く"><${Icon} k="far" size="22" /></button>`}>
      <${Seg} label="期間" value=${view} onChange=${setView} options=${[{ v: 'week', label: '週' }, { v: 'month', label: '月' }, { v: 'year', label: '年' }, { v: 'all', label: '全期間' }]} /></${Bar}>
    <${Track} of=${head}><span>${title}の${word} <b class="num">${yen(tot)}</b></span>${isM && mode === 'out' && budget > 0 ? html`<${BudgetLeft} k=${key} out=${s.out} budget=${budget} />` : ''}${done && prevS && html`<span class="trk-x">${isM ? '前月' : '前の週'}比 <b class="num">${dAll > 0 ? '+' : dAll < 0 ? '−' : '±'}${yen(Math.abs(dAll))}</b></span>`}</${Track}>

    <div ref=${head}>
    ${isM && html`<${PeriodCards} keys=${allKeys} k=${key} onKey=${(k) => set({ key: k })} mode=${mode} onMode=${(m) => set({ mode: m })} conf=${conf} list=${list} />`}
    ${view === 'week' && html`<${PeriodCards} kind="week" keys=${wks} k=${wk} onKey=${(k) => set({ wk: k })} mode=${mode} onMode=${(m) => set({ mode: m })} conf=${conf} list=${list} />`}
    ${(year || view === 'all') && html`<div class="mcard on solo">
      <div class="mc-h"><b>${year ? `${yr}年の合計` : '全期間の合計'}</b>${year ? html`<${Pick} label="年" noAll value=${String(yr)} options=${years.map((v) => ({ v, label: v + '年' }))} onChange=${(v) => set({ yr: +v })} />` : html`<small>${+firstKey.slice(0, 4)}年${+firstKey.slice(5)}月〜いま</small>`}</div>
      <div class="mc-3" role="radiogroup" aria-label="見るお金">${modes.map(([v, l, a]) => html`<button key=${v} role="radio" aria-checked=${mode === v} class=${(v === 'out' ? 'mc-o' : '') + (mode === v ? ' on' : '')} onClick=${() => set({ mode: v })}><small>${l}</small><b class=${'num ' + v}>${yen(a)}</b></button>`)}<span><small>収支</small><b class=${'num ' + (s.in - s.out >= 0 ? 'in' : 'out')}>${yen(s.in - s.out, true)}</b></span></div>
      <div class="mc-f"><span>月の平均 支出 <b class="num">${yen(s.out / months)}</b></span></div></div>`}
    </div>

    <div class="pan-body">
    ${year && html`<${YearGrid} year=${yr} conf=${conf} onPick=${(k, el) => { mem.view = 'month'; mem.key = k; app.go('report', 'in', el); }} />
      <${TopCats} s=${s} conf=${conf} months=${months} year=${yr} at=${mem.top || 0} onAt=${(i) => set({ top: i })} onZoom=${(c, el) => app.go(['cat', 'out', encodeURIComponent(c), s.start, s.end].join('/'), 'in', el)} />
      <h4 class="grp">${yr}年の${word}の内訳</h4>`}
    ${rows.length ? html`
      <div class="donut-wrap"><${Donut} key=${mode} id=${`d:${view}:${title}:${mode}`} data=${donut} size=${270} thick=${60} labels value=${tot} fmt=${yen} sub=${word} onPick=${(k, el) => k && zoom(k, el)} /></div>
      ${mode !== 'inv' && html`<div class="tools end"><${AllToggle} ids=${rows.map((r) => `c:${mode}:${r.cat}`)} /></div>`}
      <div class=${'sec flush' + listGrow} ref=${listRef}>${rows.map((r, i) => (mode === 'inv'
        ? html`<button key=${r.cat} class="row cat-row" onClick=${(e) => zoom(r.cat, e.currentTarget)}><span class="ri"><${CatIcon} id="積立" conf=${conf} /></span><span class="rm"><span class="rt">${r.cat}</span><span class="share"><i style=${{ width: `${(r.amount / (tot || 1)) * 100}%`, background: colorOf(r, i) }}></i></span></span><span class="rv"><b class="num">${yen(r.amount)}</b><em class="num">${((r.amount / (tot || 1)) * 100).toFixed(1)}%</em></span><span class="chev">›</span></button>`
        : html`<${CatBlock} key=${r.cat} r=${r} mode=${mode} color=${colorOf(r, i)} tot=${tot} diff=${done ? r.amount - prevOf(r.cat) : null} inside=${byCatGenres.get(r.cat) || []} prevInside=${prevS && (() => genres(prevS.list.filter((t) => t.type === mode && catName(t) === r.cat)))} conf=${conf} onZoom=${zoom} />`))}</div>`
      : html`<${Empty} title=${`この期間の${word}はまだありません`}>${isM && key === curKey && html`<button class="btn" onClick=${() => app.go('input')}>入力画面を開く</button>`}</${Empty}>`}
    ${isM && html`<${ReviewCard} s=${s} conf=${conf} list=${list} /><${WeekReviews} key=${key} s=${s} list=${list} conf=${conf} at=${mem.rw?.[key]} onAt=${(i) => set({ rw: { [key]: i } })} />`}
    ${view === 'week' && html`<h4 class="grp">この週の集計</h4><section class="card"><${WeekCard} d=${wk} list=${list} conf=${conf} bare /></section>`}

    <h4 class="grp">そのほかの集計</h4>
    <div class="sec flush">
      ${link('レビュー履歴(週・月)', 'reviews')}
      ${link('ジャンル別', 'genre', noSub ? `ジャンルなし ${noSub}件` : '')}
      ${link('支出の傾向', 'habits')}
      ${link('月ごとの推移', 'trend')}
      ${link('買ったもの', 'items', itemN ? `内訳つき ${itemN}件` : '')}
      ${isM && link('支出の見直し', 'tips', tips.length ? `${tips.length}件` : '')}
      ${isM && link(`${+next.key.slice(5)}月の見通し`, 'forecast', next.fixedOut + next.variable ? yen(next.fixedOut + next.variable) : '')}
    </div>
    <p class="fine">投資は、積立日が来た分と、手で「投資へ」と記録した分の合計です。支出にはふくめず、収支は「収入 − 支出」です。</p>
    </div>
    <div class="bottom-space"></div>
  </div>`;
}

// ---- カテゴリ1つ: 合計 → 月ごとの動き → 記録(押すと中身)
export function CatPage({ mode, cat, start, end, sub0 }) {
  const app = useApp();
  const conf = getConf();
  const list = txs();
  const of = (t) => t.type === mode && (t.cat || (mode === 'in' ? 'その他収入' : 'その他')) === cat;
  const rows = list.filter((t) => of(t) && t.date >= start && t.date <= end);
  const total = sum(rows, (t) => t.amount);
  const endKey = periodKeyOf(end < today() ? end : today(), conf.startDay);
  const keys = Array.from({ length: 6 }, (_, i) => addMonths(endKey, i - 5));
  const [limit, setLimit] = useState(100);
  const pickSub = sub0 || null;
  const [fl, setFl] = usePersist(`cat:${mode}:${cat}`, { store: '', pay: '', by: 'new' });
  const bySub = genres(rows);
  const guessed = new Set(bySub.flatMap((g) => g.lines.filter((l) => l.auto).map((l) => l.t.id))).size;
  const [pickTag, setPickTag] = useState(null);
  const subRows = pickSub == null ? rows : rows.filter((t) => hasGenre(t, pickSub));
  // タグごとの金額(1件にタグが2つ以上なら等分)
  const tagMap = new Map();
  for (const t of subRows) for (const [k, a] of tagPart(t, pickSub)) { const x = tagMap.get(k) || { k, n: 0, a: 0 }; x.n++; x.a += a; tagMap.set(k, x); }
  const byTag = [...tagMap.values()].sort((a, b) => !a.k - !b.k || b.a - a.a);
  const hasTag = pickSub != null && byTag.some((x) => x.k);
  const multiTag = subRows.some((t) => tagsIn(t, pickSub).length > 1);
  const amt = (t) => (pickSub == null ? t.amount : partOf(t, pickSub));
  const subTotal = sum(subRows, amt);
  const tagged = !hasTag || pickTag == null ? subRows : subRows.filter((t) => (pickTag ? tagsIn(t, pickSub).includes(pickTag) : !tagsIn(t, pickSub).length));
  const payOf = (t) => normPay(t.pay) || '未記入';
  const shown = sortTx(tagged.filter((t) => (!fl.store || storeOf(t) === fl.store) && (!fl.pay || payOf(t) === fl.pay)), fl.by, amt);
  const count = (f) => [...groupBy(tagged.filter(f), f)].map(([k, l]) => ({ v: k, label: k, note: `${l.length}件` })).sort((a, b) => parseInt(b.note, 10) - parseInt(a.note, 10));
  const stores = count(storeOf), pays = count(payOf).sort((a, b) => PAY.indexOf(a.v) - PAY.indexOf(b.v));
  const base = ['cat', mode, encodeURIComponent(cat), start, end].join('/');
  const per = periodTitle(start, end, conf);
  const upPer = () => { if (per.kind === 'year') { mem.yr = +per.key; upTo('overview'); return; } mem.view = per.kind; mem.mode = mode; if (per.kind === 'month') mem.key = per.key; if (per.kind === 'week') mem.wk = per.key; upTo('report'); };
  const upReport = () => { mem.mode = mode; upTo('report'); };
  const prevK = per.kind === 'month' ? periodOf(addMonths(per.key, -1), conf.startDay) : null;
  const chooseSub = (k, el) => (k ? app.go(`${base}/${encodeURIComponent(k)}`, 'in', el) : upTo(base));
  const byDay = fl.by === 'new' || fl.by === 'old';
  // 棒グラフは、選んだジャンル・タグに合わせる
  const narrow = (t) => (pickSub == null || hasGenre(t, pickSub)) && (pickTag == null || (pickTag ? tagsIn(t, pickSub).includes(pickTag) : !tagsIn(t, pickSub).length));
  const vals = keys.map((k) => { const p = periodOf(k, conf.startDay); return sum(list.filter((t) => of(t) && t.date >= p.start && t.date <= p.end && narrow(t)), amt); });
  const allVals = keys.map((k) => { const p = periodOf(k, conf.startDay); return sum(list.filter((t) => of(t) && t.date >= p.start && t.date <= p.end), (t) => t.amount); });
  const budget = mode === 'out' ? conf.catBudgets?.[cat] : 0;
  const oneMonth = (new Date(end) - new Date(start)) / 864e5 < 32;
  const prev = allVals.slice(2, 5).filter((v) => v > 0);
  const avg = prev.length ? sum(prev) / prev.length : 0;
  return html`<div class="page catpage">
    <${PageHead} title=${pickSub || cat} trail=${[{ label: 'レポート', to: 'report', onClick: upReport }, { label: per.label, to: per.kind === 'year' ? 'overview' : 'report', onClick: upPer }, ...(pickSub ? [{ label: cat, to: base }] : [])]} />
    <div class="totalbox"><div class="label">${md(start)}(${start.slice(0, 4)}年)〜 ${md(end)}・${subRows.length}件</div>
      <div class=${'num hero-num ' + mode}>${yen(pickSub ? subTotal : total)}</div>
      <div class="deltas">
        ${pickSub && html`<span>${cat}の <b class="num">${Math.round((subTotal / (total || 1)) * 100)}%</b></span>`}
        ${!pickSub && oneMonth && avg > 0 && html`<span>前の3か月の平均<b class="num">${yen(avg)}</b>(${pct((total - avg) / avg, 0)})</span>`}
        ${!pickSub && oneMonth && budget > 0 && html`<span>予算 ${yen(budget)}<b class=${'num ' + (budget < total ? 'warn-t' : '')}>${budget >= total ? `あと ${yen(budget - total)}` : `${yen(total - budget)} 超過`}</b></span>`}
      </div></div>
    <section class="card">
      <${Bars} id=${`cb:${base}:${pickSub || ''}:${pickTag || ''}`} labels=${keys.map((k) => +k.slice(5) + '月')} height=${150} fmt=${(v, full) => (full ? yen(v) : short(v))}
        series=${[{ key: 'v', label: [cat, pickSub, pickTag].filter(Boolean).join(' › '), color: catInfo(cat, conf).color, values: vals }]} />
    </section>
    ${!pickSub && bySub.length > 0 && html`${bySub.length > 1 && html`<div class="donut-wrap"><${Donut} id=${'cd:' + base} data=${bySub.map((g, i) => ({ key: g.k, label: g.k, value: g.a, color: genreColor(g.k, i), fmt: yen(g.a) }))} size=${230} thick=${48} labels value=${total} fmt=${yen} sub=${cat} onPick=${chooseSub} /></div>`}
      <div class="tools"><button class="text-btn" onClick=${() => app.open('group', { cat, mode })}>分け方を変える</button><${AllToggle} ids=${bySub.map((g) => genreId(mode, cat, g.k))} /></div>
      <div class="sec flush"><${GenreRows} rows=${bySub} total=${total} prev=${prevK && genres(list.filter((t) => of(t) && t.date >= prevK.start && t.date <= prevK.end))} mode=${mode} cat=${cat} onZoom=${chooseSub} /></div>
      ${bySub.some((g) => g.k === NONE) && html`<button class="row in-more" onClick=${() => app.go('sort/' + encodeURIComponent(cat), 'in')}><span class="rm"><span class="rt">まだ分けていない記録を振り分ける</span></span><span class="chev">›</span></button>`}
      ${guessed > 0 && html`<p class="fine">ジャンルのない記録 ${guessed}件は、内容から推し量って分けています。記録を開くと直せます。</p>`}`}
    ${hasTag && html`<h4 class="grp">${pickSub}のタグ</h4><div class="sec flush">${byTag.map((x) => html`<button key=${x.k || 'none'} class=${'row sub-row' + (pickTag === x.k ? ' on' : '')} aria-pressed=${pickTag === x.k} onClick=${() => setPickTag(pickTag === x.k ? null : x.k)}>
      <span class="rm"><span class="rt">${x.k || 'タグなし'}</span><small>${x.n}件</small></span>
      <span class="rv"><b class="num">${yen(x.a)}</b><em class="num">${((x.a / (subTotal || 1)) * 100).toFixed(1)}%</em></span></button>`)}</div>
      ${multiTag && html`<p class="fine">タグが2つ以上ついた記録は、金額をタグの数で等分して数えています。</p>`}`}
    ${rows.length > 0 && html`<h4 class="grp">記録</h4>
      <${FilterBar} active=${[fl.store, fl.pay]} hit=${shown.length} total=${tagged.length} onClear=${() => setFl({ store: '', pay: '' })}>
        ${bySub.length > 1 && html`<${Pick} label="小分類" value=${pickSub || ''} options=${bySub.map((g) => ({ v: g.k, label: g.k, note: `${g.n}件` }))} onChange=${(v) => chooseSub(v)} />`}
        <${Pick} label="お店" value=${fl.store} options=${stores} onChange=${(v) => setFl({ store: v })} />
        <${Pick} label="払い方" value=${fl.pay} options=${pays} onChange=${(v) => setFl({ pay: v })} />
        <${Pick} label="並び" noAll value=${fl.by} options=${SORTS} onChange=${(v) => setFl({ by: v })} />
      </${FilterBar}>`}
    <div class="dlist">${byDay ? [...groupBy(shown.slice(0, limit), (t) => t.date)].map(([d, l]) => html`<div key=${d} class="day-group">
      <div class="day-h"><span>${d.slice(0, 4)}年${md(d).replace('/', '月')}日(${mdw(d).slice(-2, -1)})</span></div>
      ${l.map((t) => html`<${TxRow} key=${t.id} t=${t} conf=${conf} />`)}</div>`) : html`<div class="day-group">${shown.slice(0, limit).map((t) => html`<${TxRow} key=${t.id} t=${t} conf=${conf} dated />`)}</div>`}</div>
    ${rows.length > 0 && !shown.length && html`<p class="muted center">この条件に合う記録はありません</p>`}
    ${shown.length > limit && html`<button class="text-btn" onClick=${() => setLimit(limit + 200)}>あと${shown.length - limit}件を表示</button>`}
    ${!rows.length && html`<${Empty} title="この期間の記録はありません" />`}
    <div class="bottom-space"></div>
  </div>`;
}

// ---- 月ごとの推移
export function TrendPage() {
  const app = useApp();
  const conf = getConf();
  const list = txs();
  const { curKey, allKeys } = useRange(conf, list);
  const [span, setSpan] = useState(6);
  const [pick, setPick] = useState(null);
  const keys = span ? Array.from({ length: span }, (_, i) => addMonths(curKey, i - span + 1)) : allKeys;
  const ms = keys.map((k) => summary(list, k, conf));
  const years = [...groupBy(ms, (x) => x.key.slice(0, 4))].map(([y, l]) => merge(l));
  const cols = span ? ms : years;
  const label = (x) => (span ? `${+x.key.slice(5)}月` : `${x.key.slice(0, 4)}年`);
  return html`<div class="page trend">
    <${PageHead} title="月ごとの推移" />
    <${Seg} label="期間" value=${span} onChange=${(v) => { setSpan(v); setPick(null); }} options=${[{ v: 6, label: '6か月' }, { v: 12, label: '1年' }, { v: 0, label: '年ごと' }]} />
    <${Totals} title=${span ? `${span === 12 ? '1年' : '6か月'}の支出` : '全期間の支出'} s=${{ in: sum(ms, (x) => x.in), out: sum(ms, (x) => x.out), inv: sum(ms, (x) => x.inv) }} />
    <section class="card">
      <${Bars} id=${'trend:' + span} labels=${cols.map(label)} fmt=${(v, full) => (full ? yen(v) : short(v))}
        series=${[{ key: 'in', label: '収入', color: 'var(--inc)', values: cols.map((x) => x.in) }, { key: 'out', label: '支出', color: 'var(--out)', values: cols.map((x) => x.out) }, { key: 'inv', label: '投資', color: 'var(--c-inv)', values: cols.map((x) => x.inv) }]}
        picked=${pick} onPick=${(i) => setPick(pick === i ? null : i)} />
      <div class="table-mini">
        <div class="tm-h"><span></span><span>収入</span><span>支出</span><span>残った割合</span><span></span></div>
        ${cols.slice().reverse().map((x) => {
          const inner = html`<${React.Fragment}><span>${label(x)}</span><span class="num">${short(x.in)}</span><span class="num">${short(x.out)}</span><span class=${'num ' + (!x.in ? '' : x.in - x.out >= 0 ? 'in' : 'out')}>${x.in ? Math.round(((x.in - x.out) / x.in) * 100) + '%' : '—'}</span></${React.Fragment}>`;
          return span ? html`<button key=${x.key} class="tm-r" onClick=${() => { mem.view = 'month'; mem.key = x.key; app.go('report', 'in'); }}>${inner}<span class="chev">›</span></button>` : html`<div key=${x.key} class="tm-r">${inner}<span></span></div>`;
        })}
      </div>
    </section>
    ${span > 0 && html`<${CatMonthTable} keys=${keys} list=${list} conf=${conf} />`}
    <div class="bottom-space"></div>
  </div>`;
}

// ---- 支出の見直し(数字の根拠つき)
export function TipsPage() {
  const app = useApp();
  const conf = getConf();
  const list = txs();
  const tips = useMemo(() => insights(list, conf), [S.getVersion()]);
  const key = periodKeyOf(today(), conf.startDay);
  const askClaude = () => {
    const s = summary(list, key, conf);
    const prevs = [1, 2, 3].map((i) => summary(list, addMonths(key, -i), conf)).filter((p) => p.out > 0);
    const avgOf = (c) => (prevs.length ? sum(prevs, (p) => p.byCat.find((x) => x.cat === c)?.amount || 0) / prevs.length : null);
    const text = [
      `家計簿の${monthLabel(key)}のまとめです。来月どこを削れるか、具体的に3つ提案してください。`,
      `収入 ${yen(s.in)} / 支出 ${yen(s.out)}(固定費 ${yen(s.fixed)}・変動費 ${yen(s.variable)})/ 投資へ ${yen(s.inv)}`,
      '支出の内訳: ' + s.byCat.map((c) => `${c.cat} ${yen(c.amount)}(${c.n}回${avgOf(c.cat) != null ? `・3か月平均 ${yen(avgOf(c.cat))}` : ''})`).join('、'),
      '固定費・サブスク: ' + S.all('rec').filter((r) => r.active !== false && (r.type || 'out') === 'out').map((r) => `${r.name} ${yen(r.amount)}/${(+r.every || 1) === 12 ? '年' : (+r.every || 1) === 2 ? '2か月' : '月'}`).join('、'),
    ].join('\n');
    try { navigator.clipboard.writeText(text); } catch { /* なし */ }
    window.open('https://claude.ai/new?q=' + encodeURIComponent(text), '_blank');
  };
  return html`<div class="page tips">
    <${PageHead} title="支出の見直し" />
    ${tips.length ? html`<div class="sec">${tips.map((x) => {
      const inner = html`<span class="tip-m"><b>${x.title}</b><small>${x.body}</small></span>`;
      return x.tx || x.go ? html`<button key=${x.k} class="tip-row" onClick=${() => (x.tx ? app.edit(S.getOne(x.tx)) : app.go(x.go))}>${inner}<span class="chev">›</span></button>` : html`<div key=${x.k} class="tip-row">${inner}</div>`;
    })}</div>`
      : html`<${Empty} title="いまは見直すものがありません" body="1〜2か月分の記録が入ると、平均より増えた分類などがここに出ます。" />`}
    <button class="btn wide" onClick=${askClaude}>Claudeを開いて節約を相談する</button>
    <div class="bottom-space"></div>
  </div>`;
}

// ---- 来月の見通し
export function ForecastPage() {
  const app = useApp();
  const conf = getConf();
  const next = nextMonthPlan(txs(), conf);
  return html`<div class="page forecastpage">
    <${PageHead} title=${`${monthLabel(next.key)}の見通し`} />
    <div class="totalbox"><div class="label">支出の目安</div><div class="num hero-num">${yen(next.fixedOut + next.variable)}</div></div>
    <section class="card"><div class="forecast">
      <div><span>決まっている支出</span><b class="num">${yen(next.fixedOut)}</b></div>
      <div><span>ふだんの変動費(3か月平均)</span><b class="num">${yen(next.variable)}</b></div>
      ${next.fixedIn > 0 && html`<div><span>決まっている収入</span><b class="num in">${yen(next.fixedIn)}</b></div>`}
    </div></section>
    ${next.items.length > 0 && html`<div class="sec">${next.items.filter((i) => (i.rec.type || 'out') === 'out').map((i, k) => html`<div key=${k} class="row"><span class="ri"><${CatIcon} id=${i.rec.cat} conf=${conf} /></span><span class="rm"><span class="rt">${i.rec.name}</span><small>${md(i.date)}${(+i.rec.every || 1) === 12 ? '・年1回' : (+i.rec.every || 1) === 2 ? '・2か月ごと' : ''}${i.rec.variable ? '・金額は目安' : ''}</small></span><b class="num">${yen(i.amount)}</b></div>`)}</div>`}
    ${!next.items.length && html`<p class="muted">固定費を登録すると、決まっている支出の一覧がここに出ます。</p>`}
    <div class="sec"><button class="row" onClick=${() => app.go('recs')}><span class="rm"><span class="rt">固定費・サブスク</span></span><span class="chev">›</span></button></div>
    <div class="bottom-space"></div>
  </div>`;
}
