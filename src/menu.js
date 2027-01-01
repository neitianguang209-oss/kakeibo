// 左上のメニュー。左から出て、外を押す・戻る で閉じる。項目の横に今の値を出す
import React, { useRef, useState } from 'react';
import { html, useApp, useLayer, useFocusIn } from './ui.js';
import { Icon } from './icons.js';
import { yen, sum, today, periodKeyOf, subsOf } from './util.js';
import { txs, getConf, sumOf, monthlyOf, upcoming, insights, nextMonthPlan } from './calc.js';
import { VERSION } from './settings.js';
import * as S from './store.js';

export function Menu({ onClose, page }) {
  const app = useApp();
  const box = useRef(null);
  const [closing, setClosing] = useState(false);
  const gone = useRef(false);
  const close = (then) => {
    if (gone.current) return;
    gone.current = true;
    setClosing(true);
    setTimeout(() => { onClose(); if (typeof then === 'function') then(); }, 160);
  };
  useLayer(() => close());
  useFocusIn(box);
  const conf = getConf();
  const list = txs();
  const cur = sumOf(periodKeyOf(today(), conf.startDay), conf);
  const fixed = sum(S.all('rec').filter((r) => r.active !== false && (r.type || 'out') === 'out'), monthlyOf);
  const plans = upcoming(62).filter((u) => u.plan);
  const nx = plans[0];
  const left = (conf.budget || 0) - cur.out;
  const noSub = list.filter((t) => (t.type === 'out' || t.type === 'in') && !t.rec && !t.sub && subsOf(t.cat, conf).length).length;
  const todo = insights(list, conf).filter((x) => x.level === 'todo');
  const next = nextMonthPlan(list, conf);
  const go = (to) => () => close(() => app.go(to));
  const open = (k) => () => close(() => app.open(k));
  const G = [
    ['お金の予定', [
      ['固定費・サブスク', go('recs'), fixed ? `月 ${yen(fixed)}` : '', 'recs'],
      ['積立予定', go('plans'), nx ? `${+nx.date.slice(5, 7)}/${+nx.date.slice(8)} ${yen(sum(plans.filter((u) => u.date === nx.date), (u) => u.amount))}` : '', 'plans'],
      ['予算', go('budget'), conf.budget ? (left >= 0 ? `あと ${yen(left)}` : `${yen(-left)} 超過`) : '未設定', 'budget', left < 0 && conf.budget > 0],
      ['貯める目標', open('goal'), conf.goal?.amount ? yen(conf.goal.amount) : '未設定'],
    ]],
    ['集計', [
      ['レビュー履歴(週・月)', go('reviews'), '', 'reviews'],
      ['月ごとの推移', go('trend'), '', 'trend'],
      ['支出の傾向', go('habits'), '', 'habits'],
      [`${+next.key.slice(5)}月の見通し`, go('forecast'), next.fixedOut + next.variable ? yen(next.fixedOut + next.variable) : '', 'forecast'],
    ]],
    ['カテゴリとジャンルの設定', [
      ['ジャンルを振り分ける', go('sort'), noSub ? `${noSub}件` : '', 'sort'],
      ['カテゴリの追加・非表示', open('cats'), ''],
      ['ジャンルとタグの候補', open('genre'), ''],
    ]],
    ['アプリ', [['設定', go('settings'), '', 'settings']]],
  ];
  return html`<div class=${'drawer-wrap' + (closing ? ' closing' : '')} onClick=${(e) => e.target === e.currentTarget && close()}>
    <div class="drawer" role="dialog" aria-modal="true" aria-label="メニュー" ref=${box} tabIndex="-1">
      <div class="dr-h"><button class="icon-btn" onClick=${() => close()} aria-label="メニューを閉じる"><${Icon} k="close" size="20" /></button><b>メニュー</b></div>
      ${todo.length > 0 && html`<button class="strip warn" onClick=${() => close(() => (todo[0].tx ? app.edit(S.getOne(todo[0].tx)) : app.go(todo[0].go || 'recs')))}><span>確認してほしいこと ${todo.length}件</span><span class="chev">›</span></button>`}
      ${G.map(([h, items]) => html`<div key=${h}><h4>${h}</h4>${items.map(([l, f, v, k, warn]) => html`<button key=${l} class=${'dr-i' + (k && k === page ? ' on' : '')} aria-current=${k && k === page ? 'page' : null} onClick=${f}><span>${l}</span>${v && html`<small class=${'num' + (warn ? ' warn-t' : '')}>${v}</small>`}</button>`)}</div>`)}
      <p class="fine">家計簿 v${VERSION}</p>
    </div></div>`;
}
