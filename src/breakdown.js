// 何に使ったかの仕分け: カテゴリ → ジャンル → 買ったもの
// 記録は書き換えない。見せるときに、品目・ジャンル・内容から分けて集計する
import React, { useState } from 'react';
import { html, useApp, Sheet, Empty } from './ui.js';
import { Fold, Chev, useOpen } from './parts.js';
import { guessSub, subHistory } from './genre.js';
import { itemTag, itemsSum } from './items.js';
import { txs, getConf } from './calc.js';
import { yen, sum, fold, md, groupBy, storeOf, subsOf, tagSplit } from './util.js';
import * as S from './store.js';

export const NONE = 'まだ分けていない';

// 書き方のちがう同じジャンルを、1つの名前にそろえる
const ALIAS = {
  食費: { 野菜: '野菜・果物', 果物: '野菜・果物', パン: '米・パン・麺', 米: '米・パン・麺', 麺: '米・パン・麺', おやつ: 'お菓子', スイーツ: 'お菓子', 惣菜: '惣菜・弁当', 弁当: '惣菜・弁当', 飲料: '飲み物', 外食メニュー: '外食', そのほか: '' },
  日用品: { 洗剤: '掃除・洗濯', 柔軟剤: '掃除・洗濯', ハンドソープ: '衛生用品', ボディソープ: '衛生用品', シャンプー: '衛生用品', ティッシュ: '消耗品', トイレットペーパー: '消耗品' },
};
// 店で食べた分は、頼んだ料理で分けず「外食」などのまま数える
const EAT_OUT = new Set(['外食', 'カフェ', '学食']);

const catOf = (t) => t.cat || (t.type === 'in' ? 'その他収入' : 'その他');
const canon = (cat, sub, conf) => {
  if (!sub) return '';
  if (conf.subs2?.[cat]?.includes(sub)) return sub; // 自分で決めた候補は、そのまま使う
  return ALIAS[cat]?.[sub] ?? sub;
};
// 品目ごとにジャンルを分ける記録か(食費のレシート)
export const byItems = (t) => t.cat === '食費' && t.items?.length > 0 && !EAT_OUT.has(t.sub);

// メモに「店：もやし89・納豆48」と書かれた品目を読む。全部読めて、合計が金額とほぼ合うときだけ使う
function memoItems(t) {
  const m = String(t.memo || '').normalize('NFKC').match(/^[^:]{2,30}:(.+)$/);
  if (!m) return null;
  const parts = m[1].replace(/\([^()]*\)\s*$/, '').split('・').map((x) => x.trim().match(/^(.+?)(?:(\d+)[個袋本])?(\d+)円?$/));
  if (parts.length < 3 || parts.some((x) => !x)) return null;
  const list = parts.map((x) => ({ n: x[1], a: +x[3], ...(+x[2] > 1 ? { q: +x[2] } : {}) }));
  const s = itemsSum(list);
  return s >= t.amount * 0.85 && s <= t.amount * 1.15 ? list : null;
}

// 記録の内容を、買ったものの名前らしく短くする
function nameOf(t) {
  const m = String(t.memo || '').trim();
  const book = m.match(/『[^』]+』/);
  if (book) return book[0];
  const s = m.replace(/^メルカリ(購入)?\s*/, '').replace(/[・、]?送料込み$/, '').replace(/[(（]メルカリ[)）]|\s*メルカリ購入$/g, '').trim();
  return s || (t.tags || []).join('・') || t.store || t.sub || '(内容なし)';
}

// 1件の記録を、ジャンルごとの行に分ける。行の合計は、いつも記録の金額と同じになる
let cache = { v: -1, m: new Map(), hist: null };
export function linesOf(t) {
  const v = S.getVersion();
  if (cache.v !== v) cache = { v, m: new Map(), hist: null, conf: getConf() };
  const hit = cache.m.get(t.id);
  if (hit) return hit;
  const { conf } = cache;
  cache.hist ||= subHistory(txs());
  const cat = catOf(t);
  let base = canon(cat, t.sub, conf);
  let auto = false;
  if (!base && !t.sub) { const g = guessSub(t, cache.hist, conf); if (g) { base = canon(cat, g.sub, conf); auto = true; } }
  const items = t.items?.length ? t.items : cat === '食費' ? memoItems(t) : null;
  let out;
  const put = (b, n, a, q) => { const nm = b || NONE; return { t, base: nm, g: conf.genreMap?.[`${cat}/${nm}`] || nm, n, a, q, auto }; };
  if (items && itemsSum(items) > 0) {
    const s = itemsSum(items);
    // 税や値引きのずれは、品目の金額の割合で割りふる。大きく足りないときは「内訳にない分」を別の行に
    const near = s >= t.amount * 0.85;
    const k = near ? t.amount / s : 1;
    const split = cat === '食費' && !EAT_OUT.has(t.sub);
    out = items.map((x) => {
      const tag = split ? canon(cat, itemTag(x, cat), conf) : '';
      return put(tag || base, x.n || '(名前なし)', x.a * k, x.q);
    });
    if (!near) out.push(put(base, `${storeOf(t) || nameOf(t)}(内訳にない分)`, t.amount - s));
  } else out = [put(base, nameOf(t), t.amount)];
  cache.m.set(t.id, out);
  return out;
}
export const partOf = (t, g) => sum(linesOf(t).filter((l) => l.g === g), (l) => l.a);
export const hasGenre = (t, g) => linesOf(t).some((l) => l.g === g);
// タグごとの金額(ジャンルを選んでいるときは、そのジャンルの分だけ)
// 1枚のレシートが2つ以上のジャンルに分かれるときは、タグがどの品目のものか分からないので「タグなし」に数える
export const tagsIn = (t, g) => (g != null && new Set(linesOf(t).map((l) => l.g)).size > 1 ? [] : t.tags || []);
export const tagPart = (t, g) => { const r = g == null || !t.amount ? 1 : partOf(t, g) / t.amount; return tagSplit({ ...t, tags: tagsIn(t, g) }).map(([k, a]) => [k, a * r]); };

// ジャンルごとの合計(多い順。分けていない分は最後)
export function genres(list) {
  return [...groupBy(list.flatMap(linesOf), (l) => l.g)]
    .map(([k, l]) => ({ k, lines: l, a: sum(l, (x) => x.a), n: new Set(l.map((x) => x.t.id)).size }))
    .sort((a, b) => (a.k === NONE) - (b.k === NONE) || b.a - a.a);
}

const PALETTE = ['#ff8700', '#1586cc', '#00b547', '#ff54a8', '#8a63d2', '#f2b600', '#09b5d8', '#a9673c'];
export const genreColor = (g, i) => (g === NONE ? '#b9b6b0' : PALETTE[i] || '#8f8c86');

// ---- ジャンルを開いたとき: 買ったものの一覧(同じものは1行にまとめ、押すと買った日ごと)
function Bought({ lines }) {
  const app = useApp();
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const rows = [...groupBy(lines, (l) => fold(l.n))].map(([k, l]) => ({ k, n: l[0].n, l, a: sum(l, (x) => x.a), q: sum(l, (x) => x.q || 1) })).sort((a, b) => b.a - a.a);
  const where = (l) => [md(l.t.date), storeOf(l.t)].filter(Boolean).join('・');
  return html`<div class="bought">
    ${rows.slice(0, all ? rows.length : 12).map((r) => html`<div key=${r.k}>
      <button class="bt-line" aria-expanded=${r.l.length > 1 ? open === r.k : null} onClick=${() => (r.l.length > 1 ? setOpen(open === r.k ? null : r.k) : app.open('detail', r.l[0].t.id))}>
        <span class="bt-n">${r.n}<small>${r.l.length > 1 ? `${r.l.length}回・最近は ${where(r.l[0])}` : where(r.l[0])}${r.q > r.l.length ? `・${r.q}個` : ''}</small></span>
        <b class="num">${yen(r.a)}</b>${r.l.length > 1 ? html`<${Chev} open=${open === r.k} />` : html`<span class="chev">›</span>`}</button>
      ${open === r.k && r.l.map((l, i) => html`<button key=${i} class="bt-line deep" onClick=${() => app.open('detail', l.t.id)}><span class="bt-n">${where(l)}</span><b class="num">${yen(l.a)}</b><span class="chev">›</span></button>`)}
    </div>`)}
    ${rows.length > 12 && !all && html`<button class="text-btn" onClick=${() => setAll(true)}>あと${rows.length - 12}件を表示</button>`}
  </div>`;
}

// ---- カテゴリの中身: 小分類 › 明細(買ったもの)。開いた場所は覚えておく。onZoom: その小分類の画面へ
export const genreId = (mode, cat, k) => `g:${mode}:${cat}:${k}`;
export function GenreRows({ rows, total, prev, mode, cat, onZoom }) {
  return html`<div class="genre-rows">${rows.map((r, i) => html`<${GenreRow} key=${r.k} r=${r} i=${i} total=${total} before=${prev?.find((x) => x.k === r.k)?.a || 0} id=${genreId(mode, cat, r.k)} onZoom=${onZoom} />`)}</div>`;
}
function GenreRow({ r, i, total, before, id, onZoom }) {
  const [on, toggle] = useOpen(id);
  return html`<div>
    <button class=${'row cat-row' + (on ? ' on' : '')} aria-expanded=${on} onClick=${() => toggle()}>
      <i class="g-dot" style=${{ background: genreColor(r.k, i) }}></i>
      <span class="rm"><span class="rt">${r.k}</span><small>${r.n}件${before > 0 ? `・前の月 ${yen(before)}` : ''}</small><span class="share"><i style=${{ width: `${(r.a / (total || 1)) * 100}%`, background: genreColor(r.k, i) }}></i></span></span>
      <span class="rv"><b class="num">${yen(r.a)}</b><em class="num">${((r.a / (total || 1)) * 100).toFixed(1)}%</em></span><${Chev} open=${on} /></button>
    <${Fold} open=${on}>${() => html`<${React.Fragment}><${Bought} lines=${r.lines} />${onZoom && html`<button class="row in-row deep-in" onClick=${(e) => onZoom(r.k, e.currentTarget)}><span class="rm">${r.k}の推移と記録</span><span class="chev">›</span></button>`}</${React.Fragment}>`}</${Fold}>
  </div>`;
}

// ---- 分け方を変える: ジャンルを別のジャンルにまとめる・名前を変える(記録はそのまま)
export function GroupSheet({ cat, mode = 'out', onClose }) {
  const conf = getConf();
  const map = conf.genreMap || {};
  const [typing, setTyping] = useState(null);
  const [v, setV] = useState('');
  const lines = txs().filter((t) => t.type === mode && catOf(t) === cat).flatMap(linesOf);
  const bases = [...groupBy(lines, (l) => l.base)].map(([k, l]) => ({ k, a: sum(l, (x) => x.a) })).filter((b) => b.k !== NONE).sort((a, b) => b.a - a.a);
  const names = [...new Set([...bases.map((b) => b.k), ...bases.map((b) => map[`${cat}/${b.k}`]).filter(Boolean), ...subsOf(cat, conf).map((x) => canon(cat, x, conf))])].filter(Boolean);
  const put = (k, to) => {
    const next = { ...(getConf().genreMap || {}) };
    if (to && to !== k) next[`${cat}/${k}`] = to; else delete next[`${cat}/${k}`];
    S.setConf({ genreMap: next });
  };
  const pick = (k, to) => { if (to === '+') { setTyping(k); setV(''); } else { setTyping(null); put(k, to); } };
  const done = (k) => { const n = v.trim().slice(0, 16); if (n) put(k, n); setTyping(null); };
  return html`<${Sheet} title=${`${cat}の分け方`} onClose=${onClose} full>
    <p class="muted small">変わるのはレポートの見え方だけで、記録はそのままです。</p>
    ${bases.length ? html`<div class="sec flush">${bases.map((b) => html`<div key=${b.k}>
      <label class="row"><span class="rm"><span class="rt">${b.k}</span><small>これまで ${yen(b.a)}</small></span>
        <select value=${typing === b.k ? '+' : map[`${cat}/${b.k}`] || ''} onChange=${(e) => pick(b.k, e.target.value)} aria-label=${`${b.k}のまとめ先`}>
          <option value="">そのまま</option>${names.filter((n) => n !== b.k).map((n) => html`<option key=${n} value=${n}>${n}</option>`)}<option value="+">新しい名前…</option></select></label>
      ${typing === b.k && html`<div class="inline gm-in"><input value=${v} autoFocus maxLength="16" placeholder="例: 自炊" onChange=${(e) => setV(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && done(b.k)} /><button class="btn small primary" onClick=${() => done(b.k)}>この名前にする</button></div>`}
    </div>`)}</div>` : html`<${Empty} title="まだジャンルがありません" />`}
  </${Sheet}>`;
}
