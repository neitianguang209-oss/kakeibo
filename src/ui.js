// 画面の部品: 下から出る窓・切りかえ・電卓・お知らせ
import React, { useState, useEffect, useRef, useContext, createContext, useSyncExternalStore } from 'react';
import htm from 'htm';
import * as S from './store.js';
import { Icon } from './icons.js';
import { vibrate } from './util.js';
import { openLayer, back, upTo } from './nav.js';
import { lsGet, lsSet } from './api.js';
export const html = htm.bind(React.createElement);

export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

// 記録が変わったら描き直す
export function useStore() {
  return useSyncExternalStore(S.subscribe, S.getVersion);
}

// ---- 窓(モーダル)。×・外を押す・戻る・Esc で閉じる。書きかけ(dirty)があるときは、閉じる前に聞く
export function useLayer(tryClose) {
  const ref = useRef(tryClose);
  ref.current = tryClose;
  useEffect(() => {
    document.body.classList.add('noscroll');
    const off = openLayer(() => ref.current());
    return () => {
      off();
      setTimeout(() => { if (!document.querySelector('.sheet-wrap, .drawer-wrap')) document.body.classList.remove('noscroll'); }, 0);
    };
  }, []);
}
// 窓の外へタブキーで出ないようにし、閉じたら元の場所に戻す
export function useFocusIn(ref) {
  useEffect(() => {
    const before = document.activeElement;
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const k = (e) => {
      if (e.key !== 'Tab' || !el) return;
      const l = [...el.querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]')].filter((x) => !x.disabled && x.offsetParent && !x.closest('[inert]'));
      if (!l.length) return;
      if (e.shiftKey && (document.activeElement === l[0] || document.activeElement === el)) { e.preventDefault(); l[l.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === l[l.length - 1]) { e.preventDefault(); l[0].focus(); }
    };
    el?.addEventListener('keydown', k);
    return () => { el?.removeEventListener('keydown', k); if (before?.isConnected) before.focus?.({ preventScroll: true }); };
  }, []);
}
// 窓の上に窓を重ねない: 開いている窓があれば、確認はその窓のいちばん下で聞く
const askers = [];
export const askInSheet = (q) => (askers.length ? askers[askers.length - 1](q) : null);
// 中身を切りかえるとき(写真を大きく見る・レシートを読む)は view = { title, back, body | pane, dirty }。× の場所が「もどる」になる
// pane は、本文と下のボタンを自分で持つ中身
export function Sheet({ title, onClose, children, full, foot, right, dirty, crumbs, onDiscard, view, pane }) {
  const [closing, setClosing] = useState(false);
  const [q, setQ] = useState(null);
  const from = useRef(null);
  const box = useRef(null);
  const gone = useRef(false);
  const close = () => {
    if (gone.current) return;
    gone.current = true;
    setClosing(true);
    setTimeout(onClose, 180);
  };
  const ask = (x) => new Promise((resolve) => { from.current = document.activeElement; setQ({ ...x, resolve }); });
  const answer = (v) => {
    q.resolve(v);
    setQ(null);
    setTimeout(() => { if (from.current?.isConnected) from.current.focus?.({ preventScroll: true }); }, 0);
  };
  const lose = (what, ok, then) => ask({ title: '書きかけがあります', body: `${what}と、いま入れた内容は消えます。`, no: '続ける', ok, soft: true }).then((v) => v && then());
  const tryClose = () => {
    if (q) return answer(false);
    if (view) return view.dirty ? lose('もどる', '捨ててもどる', view.back) : view.back();
    if (dirty) return lose('閉じる', '捨てて閉じる', () => { onDiscard?.(); close(); });
    return close();
  };
  useEffect(() => {
    askers.push(ask);
    return () => { askers.splice(askers.indexOf(ask), 1); };
  }, []);
  useLayer(tryClose);
  useFocusIn(box);
  return html`<div class=${'sheet-wrap' + (closing ? ' closing' : '')} onClick=${(e) => e.target === e.currentTarget && tryClose()}>
    <div class=${'sheet' + (full ? ' full' : '') + (q ? ' asking' : '')} role="dialog" aria-modal="true" aria-label=${view?.title || title} ref=${box} tabIndex="-1">
      <div class="sheet-head">
        <div class="sheet-title"><button class="icon-btn" onClick=${tryClose} aria-label=${view ? 'もどる' : '閉じる'}><${Icon} k=${view ? 'back' : 'close'} size="20" /></button><h2>${view?.title || title}</h2><div class="sheet-right">${!view && !q && right}</div></div>
        ${crumbs && !view && html`<div class="mini-crumbs">${crumbs.filter(Boolean).join(' › ')}</div>`}
      </div>
      <div class="sheet-main" hidden=${!!view} ref=${(el) => { if (el) el.inert = !!q; }}>${pane ? pane(close) : html`<${React.Fragment}>
        <div class="sheet-body">${typeof children === 'function' ? children(close) : children}</div>
        ${foot && html`<div class="sheet-foot">${typeof foot === 'function' ? foot(close) : foot}</div>`}</${React.Fragment}>`}</div>
      ${view && html`<div class="sheet-main" ref=${(el) => { if (el) el.inert = !!q; }}>${view.pane ? view.pane(close) : html`<div class="sheet-body">${view.body}</div>`}</div>`}
      ${q && html`<div class="ask-bar" role="alertdialog" aria-label=${q.title}><b>${q.title}</b>${q.body && html`<p>${q.body}</p>`}
        <div class="ask-b"><button class=${'btn' + (q.soft ? ' primary' : '')} autoFocus onClick=${() => answer(false)}>${q.no || 'やめる'}</button><button class=${'btn ' + (q.soft ? 'danger' : q.danger ? 'danger-fill' : 'primary')} onClick=${() => answer(true)}>${q.ok}</button></div></div>`}
    </div>
  </div>`;
}
// 消す前などの確認。app.ask({ title, body, ok, danger }) → true / false。窓が開いていないときだけ、この形で出す(ok は「◯◯を消す」のように起きることを書く)
export function Ask({ q, onAnswer }) {
  const box = useRef(null);
  useLayer(() => onAnswer(false));
  useFocusIn(box);
  return html`<div class="sheet-wrap mid" onClick=${(e) => e.target === e.currentTarget && onAnswer(false)}><div class="ask" role="alertdialog" aria-modal="true" aria-label=${q.title} ref=${box} tabIndex="-1">
    <b>${q.title}</b>${q.body && html`<p>${q.body}</p>`}
    <div class="ask-b"><button class="btn" onClick=${() => onAnswer(false)}>やめる</button><button class=${'btn ' + (q.danger ? 'danger-fill' : 'primary')} onClick=${() => onAnswer(true)}>${q.ok}</button></div>
  </div></div>`;
}

// 開いたときから変わったか
export function useDirty(value) {
  const s = JSON.stringify(value);
  const first = useRef(s);
  return s !== first.current;
}
// 書きかけの控え。アプリが途中で閉じられても、次に開いたときに戻せる(ふつうに閉じたら消す)
export function useDraft(key, dirty, value, apply, keep = false) {
  const k = 'kakeibo:draft:' + key;
  const [found, setFound] = useState(false);
  useEffect(() => {
    let d = null;
    try { d = JSON.parse(lsGet(k)); } catch { /* こわれた控え */ }
    if (d && Date.now() - d.at < 7 * 864e5) { apply(d.v); setFound(true); } else if (d) lsSet(k, null);
    return () => { if (!keep) lsSet(k, null); };
  }, []);
  const s = JSON.stringify(value);
  const ready = useRef(false);
  useEffect(() => {
    if (!ready.current) { ready.current = true; return; }
    lsSet(k, dirty ? JSON.stringify({ at: Date.now(), v: JSON.parse(s) }) : null);
  }, [s, dirty]);
  return { found, hide: () => setFound(false), clear: () => { lsSet(k, null); setFound(false); } };
}

// 1つだけ選ぶ切りかえ(見た目は横並び、読み上げではラジオとして伝わる)。左右キーでも動く
export function radioKeys(e, options, value, onChange) {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!d) return;
  e.preventDefault();
  const i = options.findIndex((o) => o.v === value);
  const n = (Math.max(0, i) + d + options.length) % options.length;
  onChange(options[n].v);
  const box = e.currentTarget;
  setTimeout(() => box.querySelectorAll('[role="radio"]')[n]?.focus(), 0);
}
export function Seg({ value, options, onChange, small, label }) {
  const none = !options.some((o) => o.v === value);
  return html`<div class=${'seg' + (small ? ' small' : '')} role="radiogroup" aria-label=${label} onKeyDown=${(e) => radioKeys(e, options, value, onChange)}>
    ${options.map((o, i) => html`<button key=${o.v} role="radio" aria-checked=${value === o.v} tabIndex=${value === o.v || (none && !i) ? 0 : -1} class=${value === o.v ? 'on' : ''} style=${value === o.v && o.color ? { '--seg': o.color } : null} onClick=${() => { vibrate(5); onChange(o.v); }}>${o.label}</button>`)}
  </div>`;
}

// ---- 電卓つきの金額入力(+ − で足し引きできる)
export function evalExpr(s) {
  const toks = String(s).replace(/[^\d+\-×÷.]/g, '').match(/\d+(\.\d+)?|[+\-×÷]/g) || [];
  let acc = 0, op = '+', mul = null, mop = null;
  // 掛け算・割り算を先に
  const nums = [];
  const ops = [];
  for (const t of toks) {
    if (/[+\-×÷]/.test(t)) ops.push(t);
    else nums.push(+t);
  }
  if (!nums.length) return 0;
  const stack = [nums[0]];
  const sops = [];
  for (let i = 0; i < ops.length && i + 1 < nums.length; i++) {
    const o = ops[i], v = nums[i + 1];
    if (o === '×') stack[stack.length - 1] *= v;
    else if (o === '÷') stack[stack.length - 1] = v ? stack[stack.length - 1] / v : 0;
    else { sops.push(o); stack.push(v); }
  }
  acc = stack[0];
  sops.forEach((o, i) => { acc = o === '+' ? acc + stack[i + 1] : acc - stack[i + 1]; });
  void op; void mul; void mop;
  return Math.round(acc);
}
export function Keypad({ expr, setExpr, onDone, doneLabel = 'OK', accent }) {
  const press = (k) => {
    vibrate(6);
    if (k === '⌫') return setExpr(expr.slice(0, -1));
    if (k === 'C') return setExpr('');
    if (/[+\-×÷]/.test(k)) {
      if (!expr) return;
      return setExpr(/[+\-×÷]$/.test(expr) ? expr.slice(0, -1) + k : expr + k);
    }
    if (k === '=') return setExpr(String(evalExpr(expr) || ''));
    if (expr.replace(/[^\d]/g, '').length > 11) return;
    if ((k === '0' || k === '00') && (!expr || /[+\-×÷]$/.test(expr))) return;
    setExpr(expr + k);
  };
  const hasOp = /[+\-×÷]/.test(expr);
  const k = (key, label = key, cls = '') => html`<button key=${key} class=${cls} onClick=${() => press(key)}>${label}</button>`;
  // 5列: 数字3列 + 消す・計算。登録は画面の下の大きなボタン
  return html`<div class="keypad">
    ${k('7')}${k('8')}${k('9')}${k('⌫', '⌫', 'op')}${k('÷', '÷', 'op')}
    ${k('4')}${k('5')}${k('6')}${k('-', '−', 'op')}${k('×', '×', 'op')}
    ${k('1')}${k('2')}${k('3')}${k('+', '+', 'op')}${k('C', 'C', 'kp-c')}
    ${k('0', '0', 'k0')}${k('00')}${k('=', '=', 'op k2')}
  </div>`;
}

// ---- お知らせ(元に戻す つき)
export function Toasts({ list }) {
  return html`<div class="toasts">${list.map((t) => html`<div key=${t.id} class="toast">${t.msg}${t.undo && html`<button onClick=${t.undo}>元に戻す</button>`}</div>`)}</div>`;
}

// 確定ボタンのすぐ上の、合計の行(入力欄 → 合計 → ボタン の順)
export const SumRow = ({ label, value, cls = '' }) => html`<div class="sum-row"><span>${label}</span><b class=${'num ' + cls}>${value}</b></div>`;

export function Empty({ title, body, children }) {
  return html`<div class="empty"><b>${title}</b>${body && html`<p>${body}</p>`}${children}</div>`;
}

// パンくず: どこにいるか。途中を押すと1回で戻れる。items: [{ label, to | onClick }](最後が今いる場所)
export function Crumbs({ items }) {
  const ref = useRef(null);
  const l = items.filter((x) => x && x.label);
  useEffect(() => { if (ref.current) ref.current.scrollLeft = ref.current.scrollWidth; }, [l.map((x) => x.label).join()]);
  return html`<nav class="crumbs" aria-label="今いる場所" ref=${ref}>${l.map((x, i) => (i === l.length - 1
    ? html`<b key=${i} aria-current="page">${x.label}</b>`
    : html`<span key=${i}><button onClick=${() => (x.onClick ? x.onClick() : upTo(x.to))}>${x.label}</button><i aria-hidden="true">›</i></span>`))}</nav>`;
}
// おもな4画面の見出し(左上は、いつもメニュー。確認してほしいことがあれば件数を出す)
export function Bar({ title, children, right }) {
  const app = useApp();
  return html`<header class="bar"><button class="icon-btn menu-btn" onClick=${() => app.openMenu()} aria-label=${app.todo ? `メニュー(確認 ${app.todo}件)` : 'メニュー'}><${Icon} k="menu" />${app.todo > 0 && html`<em>${app.todo}</em>`}</button>${children || html`<h1>${title}</h1>`}${right || html`<span class="bar-r"></span>`}</header>`;
}
// 1段下の画面の見出し(戻る・今いる場所)。trail を渡さないときは、いるタブの名前から始める
export function PageHead({ title, right, trail }) {
  const app = useApp();
  const up = trail || app.trail || [];
  return html`<div class="top-wrap"><header class="top"><button class="icon-btn" onClick=${() => back(up[up.length - 1]?.to)} aria-label="もどる"><${Icon} k="back" /></button><h1>${title}</h1>${right || html`<span class="bar-r"></span>`}</header>
    <${Crumbs} items=${[...up, { label: title }]} /></div>`;
}

export function Field({ label, children, hint }) {
  return html`<label class="field"><span>${label}</span>${children}${hint && html`<small>${hint}</small>`}</label>`;
}

// 数字の入力欄(キーボードは数字)
export function NumInput({ value, onChange, placeholder, step, suffix }) {
  return html`<div class="num-in"><input inputmode="decimal" value=${value ?? ''} placeholder=${placeholder} step=${step}
    onChange=${(e) => onChange(e.target.value.replace(/[^\d.\-]/g, ''))} />${suffix && html`<em>${suffix}</em>`}</div>`;
}
