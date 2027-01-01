// グラフ(SVG を自前で)。線は2px・棒の端は丸く・目盛りは控えめ・指でなぞると値が出る
import React, { useState, useRef, useMemo } from 'react';
import htm from 'htm';
import { useGrow, Num, reduced } from './motion.js';
const html = htm.bind(React.createElement);

// ---- 円グラフ(ドーナツ)。中央に合計、押したところの内訳
// id を渡すと、はじめて画面に入ったときに1回だけ伸びる。value + fmt を渡すと中央の数字が0から数え上がる
export function Donut({ data, size = 200, thick = 26, center, value, fmt, sub, onPick, picked, labels, id }) {
  const [gref, grow] = useGrow(id);
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const r = (size - thick) / 2;
  const c = size / 2;
  const C = 2 * Math.PI * r;
  const gap = data.length > 1 ? 2 : 0; // 隣とのすき間(面の色)
  let acc = 0;
  const pick = picked != null ? data.find((d) => d.key === picked) : null;
  // 大きい扇には名前を書く(凡例を行き来しなくてよいように)
  let sofar = 0;
  const names = !labels ? [] : data.map((d) => {
    const mid = ((sofar + d.value / 2) / total) * 2 * Math.PI - Math.PI / 2;
    sofar += d.value;
    return d.value / total >= 0.09 && d.label.length <= 6 ? { key: d.key, label: d.label, x: c + r * Math.cos(mid), y: c + r * Math.sin(mid) } : null;
  }).filter(Boolean);
  return html`<div class=${'donut' + grow} ref=${gref} style=${{ width: size, height: size }}>
    <svg viewBox="0 0 ${size} ${size}" width=${size} height=${size} role="img" aria-label="内訳の円グラフ">
      <circle cx=${c} cy=${c} r=${r} fill="none" stroke="var(--track)" stroke-width=${thick} />
      ${data.map((d) => {
        const len = (d.value / total) * C;
        const dash = Math.max(0, len - gap);
        const off = -acc;
        acc += len;
        const dim = pick && pick.key !== d.key;
        return html`<circle key=${d.key} cx=${c} cy=${c} r=${r} fill="none" stroke=${d.color} stroke-width=${pick?.key === d.key ? thick + 6 : thick}
          stroke-dasharray=${`${dash} ${C - dash}`} stroke-dashoffset=${off} transform=${`rotate(-90 ${c} ${c})`}
          style=${{ opacity: dim ? 0.28 : 1, transition: 'opacity .2s, stroke-width .2s', cursor: 'pointer' }}
          onClick=${(e) => onPick && onPick(pick?.key === d.key ? null : d.key, spot(e))}><title>${d.label}</title></circle>`;
      })}
      ${names.map((n) => html`<text key=${'t' + n.key} x=${n.x} y=${n.y + 4} class=${'donut-label' + (n.label.length > 4 ? ' long' : '')}>${n.label}</text>`)}
    </svg>
    <div class="donut-center">
      ${pick
        ? html`<div class="dc-sub">${pick.icon || ''} ${pick.label}</div><div class="dc-main num">${pick.fmt}</div><div class="dc-sub">${Math.round((pick.value / total) * 100)}%</div>`
        : html`<div class="dc-sub">${sub}</div><div class="dc-main num">${value != null ? html`<${Num} v=${value} fmt=${fmt} id=${id && id + ':n'} />` : center}</div>`}
    </div>
  </div>`;
}

// 押した点(そこへ寄るため)
const spot = (e) => ({ getBoundingClientRect: () => ({ left: e.clientX, top: e.clientY, width: 0, height: 0 }) });

// ---- 回せる円グラフ(資産の内訳だけ)。‹ › か横なぞりで回し、真上に来たものを中央に出す。勝手には回らない
export function Orbit({ data, size = 230, thick = 40, center, sub, id }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const [st, setSt] = useState({ i: -1, a: 0 }); // i: 真上のもの(-1 = 全体), a: 回した角度
  const [drag, setDrag] = useState(null);
  const [gref, grow] = useGrow(id);
  const from = useRef(null);
  let acc = 0;
  const parts = data.map((d) => { const s = acc; acc += (d.value / total) * 360; return { ...d, s, mid: (s + acc) / 2, len: acc - s }; });
  const n = parts.length;
  // いちばん近い向きで、その一切れを真上へ
  const turn = (i, a0) => { const t = -parts[i].mid; setSt({ i, a: t + Math.round((a0 - t) / 360) * 360 }); };
  const step = (d) => turn(st.i < 0 ? (d > 0 ? 0 : n - 1) : (st.i + d + n) % n, st.a);
  const topAt = (a) => { const x = ((-a % 360) + 360) % 360; const k = parts.findIndex((q) => x >= q.s && x < q.s + q.len); return k < 0 ? n - 1 : k; };
  const down = (e) => { from.current = { x: e.clientX, y: e.clientY, a: st.a, on: false }; };
  const move = (e) => {
    const f = from.current;
    if (!f) return;
    const dx = e.clientX - f.x;
    if (!f.on && Math.abs(dx) < 8) return;
    if (!f.on) { f.on = true; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* なし */ } }
    setDrag(f.a + dx * 0.7);
  };
  const up = () => { const f = from.current; from.current = null; if (f?.on && drag != null) turn(topAt(drag), drag); setDrag(null); };
  const a = drag ?? st.a;
  const i = drag != null ? topAt(drag) : st.i;
  const cur = i >= 0 ? parts[i] : null;
  const R = (size - thick) / 2, c = size / 2, C = 2 * Math.PI * R;
  const gap = n > 1 ? 2 : 0;
  if (!n) return null;
  return html`<div class="orbit">
    <button class="caro-b" onClick=${() => step(-1)} aria-label="前の内訳を上に回す" disabled=${n < 2}>‹</button>
    <div class=${'donut orb' + grow} ref=${gref} style=${{ width: size, height: size }} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${() => { from.current = null; setDrag(null); }}>
      <i class="orb-mark" aria-hidden="true"></i>
      <svg viewBox="0 0 ${size} ${size}" width=${size} height=${size} role="img" aria-label=${'内訳の円グラフ: ' + parts.map((d) => `${d.label} ${Math.round((d.value / total) * 100)}%`).join('、')}>
        <g class="orb-g" style=${{ transform: `rotate(${a}deg)`, transition: drag != null || reduced() ? 'none' : null }}>
          ${parts.map((d, k) => html`<circle key=${d.key} cx=${c} cy=${c} r=${R} fill="none" stroke=${d.color} stroke-width=${thick} stroke-dasharray=${`${Math.max(0, (d.len / 360) * C - gap)} ${C}`} stroke-dashoffset=${-(d.s / 360) * C} transform=${`rotate(-90 ${c} ${c})`} style=${{ opacity: cur && k !== i ? 0.45 : 1 }} onClick=${() => (st.i === k ? setSt({ i: -1, a: 0 }) : turn(k, st.a))} />`)}
        </g>
      </svg>
      <div class="donut-center" aria-live="polite">${cur ? html`<div class="dc-sub">${cur.label}</div><div class="dc-main num">${cur.fmt}</div><div class="dc-sub num">${((cur.value / total) * 100).toFixed(1)}%</div>` : html`<div class="dc-sub">${sub}</div><div class="dc-main num">${center}</div><div class="dc-sub"> </div>`}</div>
    </div>
    <button class="caro-b" onClick=${() => step(1)} aria-label="次の内訳を上に回す" disabled=${n < 2}>›</button>
  </div>`;
}

// ---- 目盛り(きりのいい数)
function niceTicks(min, max, n = 4) {
  if (min === max) { max = min + 1; }
  const span = max - min;
  const step0 = span / n;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || mag * 10;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
  return ticks;
}

// 指・マウスの位置から、いちばん近い点
function useHover(n, padL, W, padR) {
  const [i, setI] = useState(null);
  const ref = useRef(null);
  const at = (e) => {
    const el = ref.current;
    if (!el || !n) return;
    const rect = el.getBoundingClientRect();
    const x = ((e.touches ? e.touches[0].clientX : e.clientX) - rect.left) * (W / rect.width);
    const k = Math.round(((x - padL) / (W - padL - padR)) * (n - 1));
    setI(Math.max(0, Math.min(n - 1, k)));
    return Math.max(0, Math.min(n - 1, k));
  };
  return { i, ref, at, on: { onPointerMove: at, onPointerDown: at, onPointerLeave: () => setI(null), onTouchMove: at } };
}

// ---- 折れ線(複数の線は同じ目盛り1本で。違う単位は混ぜない)
// series: [{key,label,color,values:[number|null], area?, dash?}], xs: [ts], fmtY, fmtX, markers: [{i, label, color}]
// notes: [{i, text}] その点に付けたメモ(上に小さな旗)。onTap(i): なぞった点の番号(グラフの下の「この日にメモ」に使う)
export function LineChart({ xs, series, height = 200, fmtY = (v) => v, fmtX = (t) => '', fmtTip, markers = [], baseline, zero = false, legend = true, notes = [], onTap, id, loading, empty = 'まだ表示できるデータがありません' }) {
  const [gref, grow] = useGrow(id);
  const W = 360, H = height, padL = 6, padR = 46, padT = 12, padB = 22;
  const all = series.flatMap((s) => s.values.filter((v) => v != null));
  const hv = useHover(xs.length, padL, W, padR);
  // 読み込み中・データなしでも、本物のグラフと同じ高さを取っておく(あとから下がずれないように)
  if (!xs.length || !all.length) return html`<div class="chart">${legend && series.length > 1 && html`<div class="legend">${series.map((s) => html`<span key=${s.key}><i style=${{ background: s.color }}></i>${s.label}</span>`)}</div>`}<div class=${'chart-hold' + (loading ? ' skel' : '')} style=${{ aspectRatio: `${W} / ${H}` }} role="status" aria-label=${loading ? '読み込み中' : null}>${!loading && empty}</div></div>`;
  let min = Math.min(...all, ...(baseline != null ? [baseline] : [])), max = Math.max(...all, ...(baseline != null ? [baseline] : []));
  if (zero) min = Math.min(0, min);
  const pad = (max - min) * 0.08 || Math.abs(max) * 0.05 || 1;
  // 全部プラスの金額なのに、余白のせいで目盛りがマイナスにならないように
  const ticks = niceTicks(min >= 0 ? Math.max(0, min - pad) : min - pad, max + pad);
  const y0 = ticks[0], y1 = ticks.at(-1);
  const n = xs.length;
  const X = (i) => padL + (n === 1 ? 0.5 : i / (n - 1)) * (W - padL - padR);
  const Y = (v) => padT + (1 - (v - y0) / (y1 - y0 || 1)) * (H - padT - padB);
  const path = (vals) => {
    let d = '', on = false;
    vals.forEach((v, i) => {
      if (v == null) { on = false; return; }
      d += (on ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1);
      on = true;
    });
    return d;
  };
  const xt = [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i);
  const hi = hv.i;
  return html`<div class=${'chart' + grow} ref=${gref}>
    ${legend && series.length > 1 && html`<div class="legend">${series.map((s) => html`<span key=${s.key}><i style=${{ background: s.color, ...(s.dash ? { backgroundImage: 'none', border: `1.5px dashed ${s.color}`, background: 'transparent' } : {}) }}></i>${s.label}</span>`)}</div>`}
    <div class="chart-box">
    <svg ref=${hv.ref} viewBox="0 0 ${W} ${H}" class="chart-svg" ...${hv.on} ...${onTap ? { onPointerMove: (e) => onTap(hv.at(e)), onPointerDown: (e) => onTap(hv.at(e)), onTouchMove: (e) => onTap(hv.at(e)) } : {}} style=${{ touchAction: 'pan-y' }}>
      ${ticks.map((t) => html`<g key=${t}><line x1=${padL} x2=${W - padR} y1=${Y(t)} y2=${Y(t)} class="grid" /><text x=${W - padR + 6} y=${Y(t) + 3.5} class="tick">${fmtY(t)}</text></g>`)}
      ${baseline != null && html`<line x1=${padL} x2=${W - padR} y1=${Y(baseline)} y2=${Y(baseline)} class="base" />`}
      ${xt.map((i) => html`<text key=${'x' + i} x=${X(i)} y=${H - 6} class="tick" text-anchor=${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>${fmtX(xs[i])}</text>`)}
      <g class="lines">${series.map((s) => s.area && html`<path key=${'a' + s.key} d=${path(s.values) + `L${X(n - 1)} ${Y(y0)}L${X(s.values.findIndex((v) => v != null))} ${Y(y0)}Z`} fill=${s.solid ? `color-mix(in srgb, ${s.color} 38%, var(--card))` : s.color} opacity=${s.solid ? '1' : '0.10'} />`)}
      ${series.map((s) => html`<path key=${s.key} d=${path(s.values)} fill="none" stroke=${s.color} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray=${s.dash ? '4 4' : null} />`)}</g>
      ${markers.map((m, k) => {
        const s = series.find((x) => x.key === (m.series || series[0].key));
        const v = s?.values[m.i];
        if (v == null) return null;
        return html`<circle key=${'m' + k} cx=${X(m.i)} cy=${Y(v)} r="4.5" fill=${m.color || 'var(--accent)'} stroke="var(--card)" stroke-width="2" />`;
      })}
      ${notes.map((m, k) => html`<g key=${'n' + k} class="note-flag"><line x1=${X(m.i)} x2=${X(m.i)} y1=${padT - 6} y2=${H - padB} /><rect x=${X(m.i) - 3.5} y=${padT - 9} width="7" height="7" rx="1.5" /></g>`)}
      ${hi != null && html`<g>
        <line x1=${X(hi)} x2=${X(hi)} y1=${padT} y2=${H - padB} class="cross" />
        ${series.map((s) => s.values[hi] != null && html`<circle key=${'h' + s.key} cx=${X(hi)} cy=${Y(s.values[hi])} r="4" fill=${s.color} stroke="var(--card)" stroke-width="2" />`)}
      </g>`}
      <rect x="0" y="0" width=${W} height=${H} fill="transparent" />
    </svg>
    ${hi != null && html`<div class="ctip" style=${{ left: `${(X(hi) / W) * 100}%`, transform: `translateX(${X(hi) / W > 0.6 ? '-100%' : '0'})` }}>
      <div class="ctip-h">${fmtX(xs[hi], true)}</div>
      ${fmtTip ? fmtTip(hi) : series.map((s) => s.values[hi] != null && html`<div key=${s.key} class="ctip-r"><i style=${{ background: s.color }}></i>${s.label}<b class="num">${fmtY(s.values[hi], true)}</b></div>`)}
      ${notes.filter((m) => Math.abs(m.i - hi) <= Math.max(0, Math.round(n / 90))).map((m, k) => html`<div key=${'tn' + k} class="ctip-note">${m.text}</div>`)}
    </div>`}
    </div>
  </div>`;
}

// ---- 積み上げ面(資産の中身がどう増えたか)。下の系列から順に積む。なぞると、それぞれの額と合計
export function StackChart({ xs, series, height = 200, fmtY, fmtX, notes, onTap, id, loading, empty }) {
  const acc = xs.map(() => 0);
  const layers = series.map((s) => {
    const values = s.values.map((v, i) => (acc[i] += v || 0));
    return { ...s, values: [...values], own: s.values, area: true, solid: true };
  }).reverse(); // 上の層から描くと、下の層が手前に重なる
  const tip = (i) => html`<${React.Fragment}>${series.slice().reverse().map((s) => html`<div key=${s.key} class="ctip-r"><i style=${{ background: s.color }}></i>${s.label}<b class="num">${fmtY(s.values[i] || 0, true)}</b></div>`)}<div class="ctip-r">合計<b class="num">${fmtY(acc[i], true)}</b></div></${React.Fragment}>`;
  return html`<${LineChart} xs=${xs} series=${layers} height=${height} fmtY=${fmtY} fmtX=${fmtX} fmtTip=${tip} zero legend=${false} notes=${notes} onTap=${onTap} id=${id} loading=${loading} empty=${empty} />`;
}

// ---- 棒(月ごとの収入と支出)。2本並べ、すき間をあける
export function Bars({ labels, series, height = 180, fmt = (v) => v, onPick, picked, id }) {
  const [gref, grow] = useGrow(id);
  const W = 360, H = height, padL = 4, padR = 40, padT = 10, padB = 22;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const ticks = niceTicks(0, max, 3);
  const top = ticks.at(-1);
  const n = labels.length;
  const bw = (W - padL - padR) / n;
  const inner = Math.min(14, (bw - 8) / series.length - 2);
  const Y = (v) => padT + (1 - v / top) * (H - padT - padB);
  const [hi, setHi] = useState(null);
  const cur = picked ?? hi;
  return html`<div class=${'chart' + grow} ref=${gref}>
    <div class="legend">${series.map((s) => html`<span key=${s.key}><i style=${{ background: s.color }}></i>${s.label}</span>`)}</div>
    <div class="chart-box">
    <svg viewBox="0 0 ${W} ${H}" class="chart-svg">
      ${ticks.map((t) => html`<g key=${t}><line x1=${padL} x2=${W - padR} y1=${Y(t)} y2=${Y(t)} class="grid" /><text x=${W - padR + 6} y=${Y(t) + 3.5} class="tick">${fmt(t)}</text></g>`)}
      ${labels.map((l, i) => {
        const cx = padL + bw * i + bw / 2;
        const w = series.length * inner + (series.length - 1) * 2;
        return html`<g key=${i} onPointerEnter=${() => setHi(i)} onPointerLeave=${() => setHi(null)} onClick=${(e) => onPick && onPick(i, spot(e))} style=${{ cursor: onPick ? 'pointer' : 'default' }}>
          <rect x=${padL + bw * i} y=${padT} width=${bw} height=${H - padT - padB} fill=${cur === i ? 'var(--hover)' : 'transparent'} rx="6" />
          ${series.map((s, k) => {
            const v = s.values[i] || 0;
            const h = Math.max(v > 0 ? 2 : 0, H - padB - Y(v));
            const x = cx - w / 2 + k * (inner + 2);
            const r = Math.min(4, inner / 2, h);
            return h > 0 && html`<path key=${s.key} class="rise" d=${`M${x} ${H - padB}V${H - padB - h + r}Q${x} ${H - padB - h} ${x + r} ${H - padB - h}H${x + inner - r}Q${x + inner} ${H - padB - h} ${x + inner} ${H - padB - h + r}V${H - padB}Z`} fill=${s.color} />`;
          })}
          <text x=${cx} y=${H - 6} class=${'tick' + (cur === i ? ' strong' : '')} text-anchor="middle">${l}</text>
        </g>`;
      })}
    </svg>
    ${cur != null && html`<div class="ctip" style=${{ left: `${((padL + bw * cur + bw / 2) / W) * 100}%`, transform: `translateX(${cur > n / 2 ? '-100%' : '0'})`, top: 0 }}>
      <div class="ctip-h">${labels[cur]}</div>
      ${series.map((s) => html`<div key=${s.key} class="ctip-r"><i style=${{ background: s.color }}></i>${s.label}<b class="num">${fmt(s.values[cur] || 0, true)}</b></div>`)}
    </div>`}
    </div>
  </div>`;
}

// ---- 小さな線(一覧用)
export function Spark({ values, w = 72, h = 26, color }) {
  const v = values.filter((x) => x != null);
  if (v.length < 2) return html`<svg width=${w} height=${h}></svg>`;
  const min = Math.min(...v), max = Math.max(...v);
  const d = v.map((x, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * (w - 2) + 1).toFixed(1)} ${(h - 2 - ((x - min) / (max - min || 1)) * (h - 4)).toFixed(1)}`).join('');
  const c = color || (v.at(-1) >= v[0] ? 'var(--up)' : 'var(--down)');
  return html`<svg width=${w} height=${h} viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d=${d} fill="none" stroke=${c} stroke-width="1.6" stroke-linejoin="round" /></svg>`;
}

// ---- 横の棒(カテゴリの内訳・予算)
export function Meter({ value, max, color = 'var(--accent)', mark, id }) {
  const [gref, grow] = useGrow(id);
  const r = max > 0 ? Math.min(1, value / max) : 0;
  return html`<div class=${'meter' + grow} ref=${gref}><i style=${{ width: `${r * 100}%`, background: value > max && max > 0 ? 'var(--warn)' : color }}></i>${mark != null && html`<b style=${{ left: `${Math.min(100, mark * 100)}%` }}></b>`}</div>`;
}

// ---- 月ごとの小さな円(12か月の一覧)。文字は外に出す
export function MiniDonut({ data, size = 64, thick = 11 }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const R = (size - thick) / 2, c = size / 2, C = 2 * Math.PI * R;
  let acc = 0;
  return html`<svg class="mini-donut" viewBox="0 0 ${size} ${size}" width=${size} height=${size} aria-hidden="true"><circle cx=${c} cy=${c} r=${R} fill="none" stroke="var(--track)" stroke-width=${thick} />
    ${total > 0 && data.map((d) => { const len = (d.value / total) * C; const off = -acc; acc += len; return html`<circle key=${d.key} cx=${c} cy=${c} r=${R} fill="none" stroke=${d.color} stroke-width=${thick} stroke-dasharray=${`${Math.max(0, len - (data.length > 1 ? 0.8 : 0))} ${C}`} stroke-dashoffset=${off} transform=${`rotate(-90 ${c} ${c})`} />`; })}</svg>`;
}
export const useMemoChart = useMemo;
