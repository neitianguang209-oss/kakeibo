// 予算: 「あといくら使えるか」を、全体とカテゴリごとに見る(予算の設定がないものは、赤字扱いにしない)
import React, { useState } from 'react';
import { html, useApp, Empty, PageHead } from './ui.js';
import { Icon, CatIcon } from './icons.js';
import { Meter } from './charts.js';
import { MonthPill } from './records.js';
import { yen, today, periodKeyOf, addMonths, parseD, catInfo, catList } from './util.js';
import { txs, summary, getConf } from './calc.js';

export function Budget() {
  const app = useApp();
  const conf = getConf();
  const list = txs();
  const curKey = periodKeyOf(today(), conf.startDay);
  const [key, setKey] = useState(curKey);
  const s = summary(list, key, conf);
  const isCur = key === curKey;
  // 予算は今の分類の分だけ(前の分類に入れていた予算は数えない)
  const ids = new Set(catList('out', conf).map((c) => c.id));
  const cb = Object.fromEntries(Object.entries(conf.catBudgets || {}).filter(([k]) => ids.has(k)));
  const sumCat = Object.values(cb).reduce((a, v) => a + (+v || 0), 0);
  const total = conf.budget || 0;
  const days = (parseD(s.end) - parseD(s.start)) / 864e5 + 1;
  const elapsed = isCur ? (parseD(today()) - parseD(s.start)) / 864e5 + 1 : days;
  const pace = isCur ? Math.min(1, elapsed / days) : null; // 今日までに使ってよい割合の目安
  const left = total - s.out;
  const spent = new Map(s.byCat.map((x) => [x.cat, x.amount]));
  const cats = [...new Set([...Object.keys(cb), ...s.byCat.map((x) => x.cat)])]
    .map((c) => ({ cat: c, b: +cb[c] || 0, used: spent.get(c) || 0 }))
    .sort((a, b) => (b.b > 0) - (a.b > 0) || b.used - a.used);
  const edit = () => app.open('budget');

  return html`<div class="page budget">
    <${PageHead} title="予算" right=${html`<button class="icon-btn" onClick=${edit} aria-label="予算を設定する"><${Icon} k="gear" size="20" /></button>`} />
    <${MonthPill} s=${s} onPrev=${() => setKey(addMonths(key, -1))} onNext=${() => setKey(addMonths(key, 1))} onToday=${() => setKey(curKey)} />
    ${total > 0
      ? html`<button class="card bud-total" onClick=${edit} aria-label="予算を設定する">
          <div class="bt-top"><span>予算の合計</span><b class="num">${yen(total)}</b><span class="chev">›</span></div>
          <div class="bt-left"><span>${left >= 0 ? '残り' : '予算超過'}</span><b class=${'num ' + (left >= 0 ? '' : 'warn-t')}>${left >= 0 ? yen(left) : yen(-left)}</b></div>
          <${Meter} id=${'bud:' + key} value=${s.out} max=${total} mark=${pace} />
          <div class="bt-foot"><span>使った額 ${yen(s.out)}(${Math.round((s.out / total) * 100)}%)</span>${isCur && pace != null && html`<span>今日までの目安 ${yen(total * pace)}</span>`}</div>
        </button>`
      : html`<${Empty} title="月の予算は、まだ決めていません"><button class="btn small primary" onClick=${edit}>予算を設定する</button></${Empty}>`}
    ${sumCat > 0 && total > 0 && sumCat > total && html`<div class="note">カテゴリごとの予算の合計(${yen(sumCat)})が、全体の予算より多くなっています。</div>`}
    <div class="sec flush">
      ${cats.length ? cats.map((c) => {
        const ci = catInfo(c.cat, conf);
        const r = c.b - c.used;
        return html`<button key=${c.cat} class="row" onClick=${edit}>
          <span class="ri"><${CatIcon} id=${c.cat} conf=${conf} /></span>
          <span class="br-main">
            <span class="br-top"><b>${c.cat}</b>${c.b > 0 ? html`<span class=${'num ' + (r < 0 ? 'warn-t' : '')}>${r >= 0 ? '残り ' + yen(r) : '予算超過 ' + yen(-r)}</span>` : html`<span class="muted-s">${ids.has(c.cat) ? '予算なし' : '前の分類(書き換え待ち)'}</span>`}</span>
            ${c.b > 0 && html`<${Meter} id=${`bud:${key}:${c.cat}`} value=${c.used} max=${c.b} color=${ci.color} mark=${pace} />`}
            <small>${c.b > 0 ? `${Math.round((c.used / c.b) * 100)}%・予算 ${yen(c.b)}・使った額 ${yen(c.used)}` : `使った額 ${yen(c.used)}`}</small>
          </span><span class="chev">›</span></button>`;
      }) : html`<${Empty} title="この月はまだ記録がありません" body="記録を入れると、カテゴリごとの使った額がここに並びます。" />`}
    </div>
    <div class="bottom-space"></div>
  </div>`;
}
