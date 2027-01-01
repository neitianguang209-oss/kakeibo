// 動きの決まりを1か所に。どれも短く(0.1〜0.45秒)、動いている間もタップを受け付ける。
// 端末の「視差効果を減らす」がオンのとき・対応していない端末では、動かさずにすぐ切りかえる
import React, { useState, useRef, useLayoutEffect, useEffect } from 'react';
import { flushSync } from 'react-dom';
import htm from 'htm';
const html = htm.bind(React.createElement);

export const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

// ---- 画面の切りかえ。kind: in(寄る)・out(引いて戻る)・crane(引いて全体を見る)・next / prev(横に振る)
let cur = null;
export function transition(kind, fn, el) {
  const root = document.documentElement;
  if (!kind || reduced() || document.hidden || !document.startViewTransition || document.querySelector('.sheet-wrap, .drawer-wrap')) return fn();
  // 押した場所から寄る(戻るときは、最後に寄った場所へ引く)
  const r = el?.getBoundingClientRect?.();
  if (r) {
    root.style.setProperty('--vx', `${Math.round(r.left + r.width / 2)}px`);
    root.style.setProperty('--vy', `${Math.round(r.top + r.height / 2)}px`);
  }
  cur?.skipTransition?.();
  root.dataset.vt = kind;
  let done = false;
  const once = () => { if (!done) { done = true; flushSync(fn); } };
  try {
    const t = document.startViewTransition(once);
    cur = t;
    t.ready.catch(() => {});
    t.updateCallbackDone.catch(() => {});
    t.finished.catch(() => {}).finally(() => { if (cur === t) { cur = null; delete root.dataset.vt; } });
    setTimeout(once, 160); // 画面が隠れるなどで始まらなかったときも、切りかえは必ず済ませる
  } catch { once(); }
}

// ---- グラフは、画面に入ったときに1回だけ伸びる。同じものは、戻ってきてもくり返さない
const seen = new Set();
export function useGrow(id) {
  const ref = useRef(null);
  const [on, setOn] = useState(false);
  useLayoutEffect(() => {
    setOn(false);
    const el = ref.current;
    if (!el || !id || seen.has(id) || reduced() || document.hidden) return undefined;
    let tm = 0;
    const off = () => clearTimeout(tm);
    const go = () => { if (seen.has(id)) return; seen.add(id); setOn(true); tm = setTimeout(() => setOn(false), 620); };
    const r = el.getBoundingClientRect();
    if (r.top < innerHeight * 0.92 && r.bottom > 0) { go(); return off; }
    if (!window.IntersectionObserver) return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { threshold: 0.15 });
    io.observe(el);
    return () => { io.disconnect(); off(); };
  }, [id]);
  return [ref, on ? ' grow' : ''];
}

// ---- 数字のカウントアップ。最後の値の幅を先に取っておくので、位置も大きさも変わらない
export function Num({ v, fmt, id, cls = '' }) {
  const [ref, grow] = useGrow(id);
  const [now, setNow] = useState(null);
  useEffect(() => {
    if (!grow) { setNow(null); return undefined; }
    const t0 = performance.now();
    let f = 0;
    const step = (t) => {
      const r = Math.min(1, (t - t0) / 450);
      setNow(r < 1 ? v * (1 - Math.pow(1 - r, 3)) : null);
      if (r < 1) f = requestAnimationFrame(step);
    };
    f = requestAnimationFrame(step);
    const end = setTimeout(() => setNow(null), 700);
    return () => { cancelAnimationFrame(f); clearTimeout(end); setNow(null); };
  }, [grow, v]);
  return html`<span ref=${ref} class=${'cnt-num num ' + cls}><span style=${now != null ? { visibility: 'hidden' } : null}>${fmt(v)}</span>${now != null && html`<span class="cnt-run" aria-hidden="true">${fmt(now)}</span>`}</span>`;
}

// ---- 変えた行を一瞬だけ光らせる
const flashes = new Map();
export const markFlash = (id) => flashes.set(id, Date.now());
export const isFlash = (id) => Date.now() - (flashes.get(id) || 0) < 1600;
