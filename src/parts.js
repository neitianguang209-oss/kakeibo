// 共通の部品: 折りたたみ・カルーセル・ラジオ・検索つきプルダウン・絞り込み・並走する帯・予算超過の帯・エラー表示
import React, { useState, useRef, useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { html, Sheet, radioKeys } from './ui.js';
import { yen, fold, vibrate } from './util.js';
import { lsGet, lsSet, lsJson } from './api.js';
import { reduced } from './motion.js';

// ---- 開いた場所・絞り込みを覚えておく(この端末だけ)
const OPEN = 'kakeibo:open';
let opens = lsJson(OPEN, {});
let over = 0;
const osubs = new Set();
function putOpen(patch) {
  opens = { ...opens, ...patch };
  const k = Object.keys(opens);
  if (k.length > 500) opens = Object.fromEntries(k.slice(-400).map((x) => [x, opens[x]])); // 古い分から捨てる
  lsSet(OPEN, JSON.stringify(opens));
  over++;
  osubs.forEach((f) => f());
}
const osub = (f) => { osubs.add(f); return () => osubs.delete(f); };
export function useOpens() { useSyncExternalStore(osub, () => over); return opens; }
export function useOpen(id, def = false) {
  const o = useOpens()[id] ?? def;
  return [o, (v) => putOpen({ [id]: v ?? !o })];
}
export const setOpens = (ids, v) => putOpen(Object.fromEntries(ids.map((i) => [i, v])));

export function usePersist(key, init) {
  const k = 'kakeibo:ui:' + key;
  const [v, setV] = useState(() => ({ ...init, ...lsJson(k, {}) }));
  const put = (patch) => setV((x) => { const n = { ...x, ...patch }; lsSet(k, JSON.stringify(n)); return n; });
  return [v, put];
}

// ---- 折りたたみ。中身は、はじめて開いたときに作る。開いている途中でも押せる
export function Fold({ open, children, id }) {
  const [made, setMade] = useState(open);
  useEffect(() => { if (open) setMade(true); }, [open]);
  const show = open || made;
  return html`<div class=${'fold' + (open ? ' open' : '')} id=${id} aria-hidden=${!open} ref=${(el) => { if (el) el.inert = !open; }}><div class="fold-in">${show && (typeof children === 'function' ? children() : children)}</div></div>`;
}
export const Chev = ({ open }) => html`<span class=${'chev rot' + (open ? ' open' : '')} aria-hidden="true">›</span>`;
export function Acc({ id, def, head, note, children, cls = '' }) {
  const [open, toggle] = useOpen(id, def);
  return html`<section class=${'acc ' + cls}><button class="acc-h" aria-expanded=${open} onClick=${() => { vibrate(4); toggle(); }}><span>${head}</span>${note != null && html`<small class="num">${note}</small>`}<${Chev} open=${open} /></button><${Fold} open=${open}>${children}</${Fold}></section>`;
}
// 「ぜんぶ開く・閉じる」
export function AllToggle({ ids, def = false }) {
  const o = useOpens();
  if (ids.length < 2) return null;
  const any = ids.some((i) => o[i] ?? def);
  return html`<button class="text-btn all-toggle" onClick=${() => setOpens(ids, !any)}>${any ? 'ぜんぶ閉じる' : 'ぜんぶ開く'}</button>`;
}

// ---- カルーセル。次のカードの端・点をいつも見せる(何枚目かは読み上げだけ)。指でも ‹ › でも送れる
// keys: カードの並び, at: いまの位置, onAt(i), render(key, i)。dots: { n, i } 点の数と位置, count: 読み上げる言葉
export function Carousel({ keys, at, onAt, render, label, dots, count, children, cls = '' }) {
  const ref = useRef(null);
  const tm = useRef(0);
  const mine = useRef(false);
  const last = useRef(at);
  const leftOf = (i) => { const c = ref.current?.children[i]; return c ? c.offsetLeft - (ref.current.clientWidth - c.offsetWidth) / 2 : 0; };
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (mine.current) { mine.current = false; last.current = at; return; } // 指で送った結果なら、もう位置は合っている
    const far = Math.abs(last.current - at) > 1 || last.current === at;
    last.current = at;
    el.scrollTo({ left: leftOf(at), behavior: far || reduced() ? 'instant' : 'smooth' });
  }, [at, keys.length, keys[0]]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !window.ResizeObserver) return undefined;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; el.scrollTo({ left: leftOf(last.current), behavior: 'instant' }); } });
    ro.observe(el);
    return () => { ro.disconnect(); clearTimeout(tm.current); };
  }, []);
  const settle = () => {
    const el = ref.current;
    if (!el) return;
    const mid = el.scrollLeft + el.clientWidth / 2;
    let best = 0, d = Infinity;
    [...el.children].forEach((c, i) => { const x = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); if (x < d) { d = x; best = i; } });
    if (best !== last.current) { mine.current = true; last.current = best; onAt(best); }
  };
  const n = dots || { n: keys.length, i: at };
  const move = (d) => { const i = at + d; if (i >= 0 && i < keys.length) { vibrate(4); onAt(i); } };
  return html`<div class=${'caro ' + cls} role="group" aria-roledescription="カルーセル" aria-label=${label}>
    <div class="caro-v" ref=${ref} onScroll=${() => { clearTimeout(tm.current); tm.current = setTimeout(settle, 110); }}>
      ${keys.map((k, i) => html`<div key=${k} class=${'caro-c' + (i === at ? ' on' : '')} aria-hidden=${i !== at} ref=${(el) => { if (el) el.inert = i !== at; }} onClick=${i !== at ? () => onAt(i) : null}>${Math.abs(i - at) <= 2 ? render(k, i) : null}</div>`)}
    </div>
    <div class="caro-f">
      <button class="caro-b" onClick=${() => move(-1)} disabled=${at <= 0} aria-label=${`前の${label}`}>‹</button>
      <span class="caro-i">${n.n <= 14 && html`<span class="dots" aria-hidden="true">${Array.from({ length: n.n }, (_, i) => html`<i key=${i} class=${i === n.i ? 'on' : ''}></i>`)}</span>`}
      <span class="sr" aria-live="polite">${count || `${keys.length}枚中 ${at + 1}`}</span></span>
      ${children}
      <button class="caro-b" onClick=${() => move(1)} disabled=${at >= keys.length - 1} aria-label=${`次の${label}`}>›</button>
    </div>
  </div>`;
}

// ---- ラジオ(○ つき)
export function Radios({ value, options, onChange, label, col }) {
  const none = !options.some((o) => o.v === value);
  return html`<div class=${'rads' + (col ? ' col' : '')} role="radiogroup" aria-label=${label} onKeyDown=${(e) => radioKeys(e, options, value, onChange)}>
    ${options.map((o, i) => html`<button key=${String(o.v)} type="button" role="radio" aria-checked=${value === o.v} tabIndex=${value === o.v || (none && !i) ? 0 : -1} class=${'rad' + (value === o.v ? ' on' : '')} onClick=${() => { vibrate(5); onChange(o.v); }}><i></i><span>${o.label}</span>${o.note && html`<small class="num">${o.note}</small>`}</button>`)}
  </div>`;
}

// ---- プルダウン。候補が8個を超えたら検索つきの一覧になる。options: [{ v, label, note }]
export function Pick({ label, value, options, onChange, all = 'すべて', noAll, wide }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.v === value);
  const on = !noAll && value !== '' && value != null;
  if (options.length <= 8) {
    return html`<label class=${'pick' + (on ? ' on' : '') + (wide ? ' wide' : '')}><small>${label}</small><select value=${value ?? ''} onChange=${(e) => onChange(e.target.value)} aria-label=${label}>${!noAll && html`<option value="">${all}</option>`}${options.map((o) => html`<option key=${o.v} value=${o.v}>${o.label}${o.note ? ` (${o.note})` : ''}</option>`)}</select></label>`;
  }
  return html`<${React.Fragment}><button type="button" class=${'pick' + (on ? ' on' : '') + (wide ? ' wide' : '')} aria-haspopup="dialog" onClick=${() => setOpen(true)}><small>${label}</small><b>${cur?.label || (value || all)}</b></button>
    ${open && html`<${PickList} label=${label} value=${value} options=${options} all=${noAll ? null : all} onPick=${onChange} onClose=${() => setOpen(false)} />`}</${React.Fragment}>`;
}
function PickList({ label, value, options, all, onPick, onClose }) {
  const [q, setQ] = useState('');
  const f = fold(q);
  const l = f ? options.filter((o) => fold(`${o.label} ${o.kana || ''}`).includes(f)) : options;
  return html`<${Sheet} title=${`${label}を選ぶ`} onClose=${onClose} full>${(close) => html`<${React.Fragment}>
    <input class="pl-q" type="search" placeholder=${`${label}をさがす`} value=${q} onChange=${(e) => setQ(e.target.value)} aria-label=${`${label}をさがす`} />
    <${Radios} col label=${label} value=${value ?? ''} onChange=${(v) => { onPick(v); close(); }} options=${[...(all && !f ? [{ v: '', label: all }] : []), ...l]} />
    ${!l.length && html`<p class="muted center">「${q}」に合うものはありません</p>`}
  </${React.Fragment}>`}</${Sheet}>`;
}

export const SORTS = [{ v: 'new', label: '新しい順' }, { v: 'old', label: '古い順' }, { v: 'big', label: '金額の大きい順' }, { v: 'small', label: '金額の小さい順' }];
export const sortTx = (l, by, amt = (t) => t.amount) => (by === 'old' ? [...l].reverse() : by === 'big' ? [...l].sort((a, b) => amt(b) - amt(a)) : by === 'small' ? [...l].sort((a, b) => amt(a) - amt(b)) : l);
// 絞り込みの帯。絞っている間は、条件と「すべて表示」を出しつづける
export function FilterBar({ children, active, hit, total, onClear }) {
  const l = active.filter(Boolean);
  return html`<div class="filters"><div class="pick-row2">${children}</div>
    ${l.length > 0 && html`<div class="f-on"><span>${l.join('・')} でしぼり込み中${hit != null ? `(${hit}件${total != null ? ` / ${total}件` : ''})` : ''}</span><button class="btn small" onClick=${onClear}>すべて表示</button></div>`}</div>`;
}

// ---- 並走: 元の合計(of)が画面の上へ消えたときだけ、見出しの下に細い帯で付いてくる
export function Track({ of, children }) {
  const [on, setOn] = useState(false);
  const [top, setTop] = useState(52);
  useEffect(() => {
    let f = 0;
    const check = () => {
      f = 0;
      const el = of.current;
      const head = document.querySelector('.page .bar, .page .top-wrap');
      if (!el || !head) return setOn(false);
      const h = head.getBoundingClientRect().bottom;
      setTop(Math.round(h));
      return setOn(el.getBoundingClientRect().bottom < h + 4);
    };
    const s = () => { if (!f) f = requestAnimationFrame(check); };
    window.addEventListener('scroll', s, { passive: true });
    window.addEventListener('resize', s);
    check();
    return () => { cancelAnimationFrame(f); window.removeEventListener('scroll', s); window.removeEventListener('resize', s); };
  }, []);
  return html`<div class=${'track' + (on ? ' on' : '')} style=${{ top }} aria-hidden="true">${children}</div>`;
}

// ---- 予算の残り。今月はじめて超えたときだけ、後ろの帯が1回ふくらむ(金額の文字は動かさない)
export function BudgetLeft({ k, out, budget, isCur, onClick }) {
  const left = budget - out;
  const [dz, setDz] = useState(false);
  useEffect(() => {
    if (!budget || left >= 0 || !isCur || lsGet('kakeibo:over') === k) return undefined;
    lsSet('kakeibo:over', k);
    if (reduced()) return undefined;
    setDz(true);
    const t = setTimeout(() => setDz(false), 900);
    return () => clearTimeout(t);
  }, [k, left < 0, isCur]);
  if (!budget) return null;
  const inner = html`<span class=${'bleft' + (left < 0 ? ' over' : '') + (dz ? ' dz' : '')}>${left >= 0 ? '予算まであと ' : '予算超過 '}<b class="num">${yen(Math.abs(left))}</b></span>`;
  return onClick ? html`<button class="bud-link" onClick=${onClick}>${inner}<span class="chev">›</span></button>` : inner;
}

// ---- 読み込み中の形
export const Skel = ({ h = 20, w = '100%' }) => html`<span class="skel" style=${{ height: h, width: w }} role="status" aria-label="読み込み中"></span>`;

// ---- どこか1つの画面が失敗しても、その画面だけに「やり直す」を出す
export class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(e) { console.error(e); }
  render() {
    if (!this.state.err) return this.props.children;
    const retry = () => { this.props.onRetry?.(); this.setState({ err: null }); };
    if (this.props.sheet) return html`<div class="sheet-wrap mid"><div class="ask" role="alert"><b>この窓を表示できませんでした</b><p>記録は消えていません。</p><div class="ask-b"><button class="btn primary" onClick=${retry}>閉じる</button></div></div></div>`;
    return html`<div class="page"><div class="empty err" role="alert"><b>この画面を表示できませんでした</b><p>記録は消えていません。下のタブから、ほかの画面は使えます。</p><button class="btn primary" onClick=${retry}>やり直す</button><p class="fine">${String(this.state.err?.message || '').slice(0, 120)}</p></div></div>`;
  }
}

