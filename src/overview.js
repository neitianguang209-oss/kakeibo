// 期間のカード(月・週)・12か月の一覧・週ごとの集計・レビュー履歴
import React, { useMemo } from 'react';
import { html, useApp, Empty, PageHead } from './ui.js';
import { Carousel, Pick, BudgetLeft, Acc, AllToggle } from './parts.js';
import { MiniDonut, Bars } from './charts.js';
import { CatIcon } from './icons.js';
import { yen, short, md, today, addDays, addMonths, parseD, periodKeyOf, periodOf, sum, groupBy, catInfo } from './util.js';
import { txs, getConf, sumOf, rangeSummary } from './calc.js';
import { transition } from './motion.js';

// レポートで見ていた期間(ほかの画面から「この月を見る」ときもここに入れる)
export const mem = { view: 'month', key: null, wk: null, yr: null, mode: 'out' };

export const weekOf = (d) => addDays(d, -((parseD(d).getDay() + 6) % 7)); // 月曜はじまり
export function weeksIn(start, end) { const o = []; for (let d = weekOf(start); d <= end; d = addDays(d, 7)) o.push(d); return o; }
export const weekLabel = (d) => `${md(d)}〜${md(addDays(d, 6))}`;
export const weekSum = (list, d) => rangeSummary(list, { key: d, start: d, end: addDays(d, 6) });
export function monthKeys(list, conf, ahead = 0) {
  const cur = periodKeyOf(today(), conf.startDay);
  const first = list.length ? periodKeyOf(list[list.length - 1].date, conf.startDay) : cur;
  const o = [];
  for (let k = first < cur ? first : cur; k <= addMonths(cur, ahead); k = addMonths(k, 1)) o.push(k);
  return o;
}

// ---- 月・週のカード。中の 支出/収入/投資 は、onMode があれば切りかえ(ラジオ)になる
export function PeriodCards({ kind = 'month', keys, k, onKey, mode, onMode, conf, list, footer }) {
  const app = useApp();
  const at = Math.max(0, keys.indexOf(k));
  const week = kind === 'week';
  const cur = week ? weekOf(today()) : periodKeyOf(today(), conf.startDay);
  const go = (i) => transition(i > at ? 'next' : 'prev', () => onKey(keys[i]));
  const jump = (key) => { const t = keys.includes(key) ? key : key < keys[0] ? keys[0] : keys[keys.length - 1]; if (t !== k) transition(t > k ? 'next' : 'prev', () => onKey(t)); };
  const card = (key, i) => {
    const s = week ? weekSum(list, key) : sumOf(key, conf);
    const on = i === at;
    const net = s.in - s.out;
    const title = week ? weekLabel(key) : `${key.slice(0, 4)}年${+key.slice(5)}月`;
    const cell = (v, l, a, c) => {
      const inner = html`<${React.Fragment}><small>${l}</small><b class=${'num ' + c}>${yen(a)}</b></${React.Fragment}>`;
      const cls = v === 'out' ? 'mc-o' : '';
      return onMode ? html`<button key=${v} role="radio" aria-checked=${mode === v} class=${cls + (mode === v ? ' on' : '')} onClick=${() => onMode(v)}>${inner}</button>` : html`<span key=${v} class=${cls}>${inner}</span>`;
    };
    const empty = !s.list.length && i > 0 && key <= cur;
    return html`<div class=${'mcard' + (on ? ' on' : '')}>
      <div class="mc-h"><b>${title}</b><small>${[key === cur ? (week ? '今週' : '今月') : key > cur ? '予定' : '', !week && conf.startDay > 1 ? `${md(s.start)}〜${md(s.end)}` : ''].filter(Boolean).join('・')}</small></div>
      <div class="mc-3" role=${onMode ? 'radiogroup' : null} aria-label=${onMode ? '見るお金' : null}>${cell('out', '支出', s.out, 'out')}${cell('in', '収入', s.in, 'in')}${cell('inv', '投資', s.inv, 'inv')}<span><small>収支</small><b class=${'num ' + (net >= 0 ? 'in' : 'out')}>${yen(net, true)}</b></span></div>
      <div class="mc-f">${empty
        ? html`<button class="text-btn" onClick=${() => go(i - 1)}>${week ? '前の週' : key === cur ? '先月' : '前の月'}を開く</button>`
        : html`${!week && conf.budget > 0 && key <= cur ? html`<${BudgetLeft} k=${key} out=${s.out} budget=${conf.budget} isCur=${on && key === cur} onClick=${(e) => app.go('budget', 'in', e.currentTarget)} />` : html`<span></span>`}${footer?.(s, key)}`}</div>
    </div>`;
  };
  const y = k.slice(0, 4);
  const years = [...new Set(keys.map((x) => x.slice(0, 4)))].reverse();
  const near = week ? keys.filter((x) => x.slice(0, 7) === k.slice(0, 7)) : null;
  const pastN = keys.filter((x) => x <= cur).length;
  return html`<${Carousel} keys=${keys} at=${at} onAt=${go} render=${card} label=${week ? '週' : '月'} cls="periods"
    dots=${week ? { n: near.length, i: near.indexOf(k) } : { n: 12, i: +k.slice(5) - 1 }}
    count=${week ? `${keys.length}週中 ${at + 1}` : k > cur ? `${+k.slice(5)}月の予定` : `${+k.slice(5)}月・${pastN}か月中 ${at + 1}`}>
    ${years.length > 1 && html`<${Pick} label="年" noAll value=${y} options=${years.map((v) => ({ v, label: v + '年' }))} onChange=${(v) => jump(week ? keys.find((x) => x >= `${v}-${k.slice(5)}`) || keys[keys.length - 1] : v + k.slice(4))} />`}
    ${k !== cur && html`<button class="btn small now-btn" onClick=${() => jump(cur)}>${week ? '今週' : '今月'}</button>`}
  </${Carousel}>`;
}

// ---- 12か月の一覧: 小さな円が12個。押すとその月を開く
export function YearGrid({ year, conf, onPick }) {
  const cur = periodKeyOf(today(), conf.startDay);
  const ms = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).map((key) => sumOf(key, conf));
  return html`<div class="ygrid">${ms.map((s) => {
    const over = conf.budget > 0 && s.out > conf.budget;
    const has = s.list.length > 0;
    return html`<button key=${s.key} class=${'yg' + (over ? ' over' : '') + (s.key === cur ? ' cur' : '')} disabled=${!has && s.key !== cur} onClick=${(e) => onPick(s.key, e.currentTarget)} aria-label=${`${+s.key.slice(5)}月 支出 ${yen(s.out)}${over ? ' 予算超過' : ''}`}>
      <b>${+s.key.slice(5)}月</b><${MiniDonut} data=${s.byCat.map((c) => ({ key: c.cat, value: c.amount, color: catInfo(c.cat, conf).color }))} />
      <span class="num">${has ? short(s.out) : '—'}</span>${over && html`<em>超過 ${short(s.out - conf.budget)}</em>`}</button>`;
  })}</div>`;
}

// 1年の分類トップ(1枚ずつ。ここ6か月の棒つき)
export function TopCats({ s, conf, months, year, onZoom, at, onAt }) {
  const list = s.byCat.slice(0, 6);
  if (!list.length) return null;
  const cur = periodKeyOf(today(), conf.startDay);
  const last = `${year}-12` < cur ? `${year}-12` : cur;
  const keys = Array.from({ length: 6 }, (_, i) => addMonths(last, i - 5));
  const i = Math.min(at, list.length - 1);
  return html`<h4 class="grp">${year}年に支出が多かった分類</h4>
    <${Carousel} keys=${list.map((c) => c.cat)} at=${i} onAt=${onAt} label="分類" render=${(k, n) => {
      const c = list[n];
      return html`<div class="mcard tcard"><button class="mc-h" onClick=${(e) => onZoom(k, e.currentTarget)}><b><${CatIcon} id=${k} conf=${conf} size="20" /> ${k}</b><span class="num">${Math.round((c.amount / (s.out || 1)) * 100)}%</span><span class="chev">›</span></button>
        <div class="tc-n"><span><small>1年の合計</small><b class="num">${yen(c.amount)}</b></span><span><small>月の平均</small><b class="num">${yen(c.amount / months)}</b></span></div>
        <${Bars} id=${`top:${year}:${k}`} labels=${keys.map((x) => +x.slice(5) + '月')} height=${110} fmt=${(v, full) => (full ? yen(v) : short(v))} series=${[{ key: 'v', label: 'ここ6か月', color: catInfo(k, conf).color, values: keys.map((x) => sumOf(x, conf).byCat.find((y) => y.cat === k)?.amount || 0) }]} /></div>`;
    }} />`;
}

// ---- 週ごとの集計(1枚)
export function WeekCard({ d, list, conf, bare }) {
  const app = useApp();
  const s = weekSum(list, d);
  const p = weekSum(list, addDays(d, -7));
  const t0 = today();
  const isCur = t0 >= s.start && t0 <= s.end;
  const last = isCur ? t0 : s.end;
  // 途中の週は、前の週の同じ曜日までと比べる
  const pOut = sum(p.outList.filter((t) => t.date <= addDays(last, -7)), (t) => t.amount);
  const diff = s.out - pOut;
  const days = Array.from({ length: 7 }, (_, i) => addDays(d, i));
  const by = groupBy(s.outList, (t) => t.date);
  const zero = days.filter((x) => x <= last && !(by.get(x) || []).some((t) => !t.rec)).length;
  const big = [...s.outList].filter((t) => !t.rec).sort((a, b) => b.amount - a.amount)[0];
  const top = s.byCat[0];
  return html`<div class=${bare ? 'wcard' : 'mcard wcard'}>
    <div class="mc-h"><b>${weekLabel(d)}</b>${isCur && html`<small>今週</small>`}<span class="num">支出 ${yen(s.out)}</span></div>
    <${Bars} id=${'wk:' + d} labels=${['月', '火', '水', '木', '金', '土', '日']} height=${100} fmt=${(v, full) => (full ? yen(v) : short(v))} series=${[{ key: 'v', label: '1日ごとの支出', color: 'var(--out)', values: days.map((x) => sum(by.get(x) || [], (t) => t.amount)) }]} />
    <div class="wc-l">
      <div><small>${isCur ? '前の週の同じ曜日まで' : '前の週'}より</small><b class=${'num' + (diff > 0 ? ' warn-t' : '')}>${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${yen(Math.abs(diff))}</b></div>
      <div><small>使わなかった日</small><b class="num">${zero}日</b></div>
      <div><small>支出が多い分類</small><b>${top ? `${top.cat} ${yen(top.amount)}` : '—'}</b></div>
      ${big ? html`<button onClick=${() => app.open('detail', big.id)}><small>金額の大きい支出</small><b class="num">${yen(big.amount)}</b><span class="chev">›</span></button>` : html`<div><small>金額の大きい支出</small><b>—</b></div>`}
    </div></div>`;
}
export function WeekReviews({ s, list, conf, at, onAt }) {
  const keys = weeksIn(s.start, s.end < today() ? s.end : today()).filter((d) => d <= today());
  if (!keys.length || s.start > today()) return null;
  const i = at == null || at >= keys.length ? keys.length - 1 : at;
  return html`<h4 class="grp">週ごとの集計</h4><${Carousel} keys=${keys} at=${i} onAt=${onAt} label="週" count=${`${+s.key.slice(5)}月の ${keys.length}週中 ${i + 1}`} render=${(d) => html`<${WeekCard} d=${d} list=${list} conf=${conf} />`} />`;
}

// ---- レビュー履歴: 週と月の集計を、今ある記録から月ごとに
export function ReviewsPage() {
  const app = useApp();
  const conf = getConf();
  const list = txs();
  const keys = useMemo(() => monthKeys(list, conf).reverse().filter((k) => sumOf(k, conf).list.length), [list.length]);
  const ids = keys.map((k) => 'rv:' + k);
  return html`<div class="page reviews"><${PageHead} title="レビュー履歴" />
    ${keys.length ? html`<div class="tools"><span class="muted-s">${keys.length}か月分</span><${AllToggle} ids=${ids.slice(0, 24)} /></div>
    ${keys.map((k, i) => {
      const s = sumOf(k, conf);
      const p = sumOf(addMonths(k, -1), conf);
      const diff = s.out - p.out;
      const isCur = k === periodKeyOf(today(), conf.startDay);
      return html`<${Acc} key=${k} id=${ids[i]} def=${i === 0} head=${`${k.slice(0, 4)}年${+k.slice(5)}月`} note=${`支出 ${yen(s.out)}`}>${() => html`<div class="rvb">
        <div class="wc-l"><div><small>収支</small><b class=${'num ' + (s.in - s.out >= 0 ? 'in' : 'out')}>${yen(s.in - s.out, true)}</b></div>
          <div><small>${isCur ? '先月の合計' : '前の月'}より</small><b class="num">${p.out ? `${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${yen(Math.abs(diff))}` : '—'}</b></div>
          ${conf.budget > 0 && html`<div><small>今の予算 ${yen(conf.budget)} と比べて</small><b class=${'num' + (s.out > conf.budget ? ' warn-t' : '')}>${s.out > conf.budget ? `${yen(s.out - conf.budget)} 超過` : `あと ${yen(conf.budget - s.out)}`}</b></div>`}
          <div><small>支出が多かった分類</small><b>${s.byCat.slice(0, 2).map((c) => c.cat).join('・') || '—'}</b></div></div>
        ${weeksIn(s.start, s.end).filter((d) => d <= today()).reverse().map((d) => { const w = weekSum(list, d); return html`<button key=${d} class="row" onClick=${(e) => { mem.view = 'week'; mem.wk = d; app.go('report', 'in', e.currentTarget); }}><span class="rm"><span class="rt">${weekLabel(d)}</span><small>${w.byCat[0] ? `${w.byCat[0].cat} ${yen(w.byCat[0].amount)}・${w.outList.length}件` : '支出なし'}</small></span><b class="num">${yen(w.out)}</b><span class="chev">›</span></button>`; })}
        <button class="btn wide" onClick=${(e) => { mem.view = 'month'; mem.key = k; app.go('report', 'in', e.currentTarget); }}>${+k.slice(5)}月のレポートを開く</button></div>`}</${Acc}>`;
    })}` : html`<${Empty} title="まだ記録がありません" body="記録を入れると、週と月の集計がここに並びます。" />`}
    <div class="bottom-space"></div></div>`;
}
export const periodTitle = (start, end, conf) => {
  const k = periodKeyOf(start, conf.startDay);
  const p = periodOf(k, conf.startDay);
  if (p.start === start && p.end === end) return { kind: 'month', key: k, label: `${k.slice(0, 4) !== today().slice(0, 4) ? k.slice(0, 4) + '年' : ''}${+k.slice(5)}月` };
  if (addDays(start, 6) === end) return { kind: 'week', key: start, label: weekLabel(start) };
  if ((parseD(end) - parseD(start)) / 864e5 < 367 && k.slice(5) === '01') return { kind: 'year', key: k.slice(0, 4), label: k.slice(0, 4) + '年' };
  return { kind: 'all', key: '', label: '全期間' };
};
