// 月末の残高: 月に1回、口座・資産クラスごとの残高を残す(kind = snap、id = snap_YYYY-MM で2台でも重ならない)
// 入れる画面には、記録と株価から計算した値を先に入れておく。合っていればそのまま保存、違えば直すだけ
import React, { useState, useMemo, useEffect } from 'react';
import { html, useApp, Seg, Sheet, NumInput } from './ui.js';
import { StackChart } from './charts.js';
import { yen, pm, tone, today, sum, short, ym, addMonths, daysInMonth } from './util.js';
import { txs, getConf, cashAt, qtyAt, priceAt, unitOf, isFundSym, assetValueAt } from './calc.js';
import { quotesLong, loadLong, shortName } from './assets.js';
import { NoteBar, notesOf, noteMarks } from './notes.js';
import * as S from './store.js';

export const CLS = {
  cash: { label: '現金・預金', color: 'var(--c-cash)' },
  other: { label: 'その他の資産', color: 'var(--c-oasset)' },
  fund: { label: '投資信託', color: 'var(--c-fund)' },
  stock: { label: '個別株', color: 'var(--c-stock)' },
};
const ORDER = ['cash', 'other', 'fund', 'stock'];
const PAL = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', '#d99400', '#e0709f', '#09a5cc', '#a9673c', '#7a9a1e'];

const p2 = (n) => String(n).padStart(2, '0');
export const monthEnd = (m) => { const e = `${m}-${p2(daysInMonth(m))}`; return e < today() ? e : today(); };
const mLabel = (m) => `${m.slice(0, 4)}年${+m.slice(5)}月`;
export const snaps = () => S.all('snap').filter((x) => x.month).sort((a, b) => (a.month < b.month ? -1 : 1));
export const snapOf = (m) => S.getOne('snap_' + m);
export const snapTotals = (s) => {
  const t = { cash: 0, other: 0, fund: 0, stock: 0 };
  for (const r of s?.rows || []) t[r.cls] = (t[r.cls] || 0) + (+r.v || 0);
  return { ...t, total: sum(ORDER, (k) => t[k]) };
};

// 記録と株価から出した、その月末の値
export function autoRows(month, q) {
  const d = monthEnd(month);
  const fx = q['JPY=X']?.cur || 150;
  const rows = [];
  const c = cashAt(txs(), getConf(), d);
  if (c != null) rows.push({ k: 'cash', label: '手元のお金', cls: 'cash', v: Math.round(c) });
  for (const a of S.all('asset')) {
    if (!(a.history || []).some((h) => h[0] <= d)) continue;
    rows.push({ k: 'a:' + a.id, label: a.name, cls: a.group === 'other' ? 'other' : 'cash', v: Math.round(assetValueAt(a, d)) });
  }
  const names = {};
  for (const l of S.all('lot')) names[l.symbol] = names[l.symbol] || l.name;
  for (const p of S.all('plan')) names[p.symbol] = names[p.symbol] || p.name;
  for (const s of Object.keys(names)) {
    const qty = qtyAt(s, d, q);
    if (!qty) continue;
    const px = d === today() ? q[s]?.cur ?? priceAt(q[s], d) : priceAt(q[s], d);
    const rate = q[s]?.currency === 'USD' ? fx : 1;
    rows.push({ k: 's:' + s, label: shortName(q[s]?.name || names[s] || s), cls: isFundSym(s) ? 'fund' : 'stock', v: px != null ? Math.round((qty * px * rate) / unitOf(s)) : null, qty });
  }
  return rows;
}
const firstMonth = () => {
  const ds = [...S.all('lot').map((l) => l.date), ...S.all('plan').map((p) => p.start), ...S.all('asset').flatMap((a) => (a.history || []).map((h) => h[0])), getConf().cashStart?.date].filter(Boolean).sort();
  return ds.length ? ym(ds[0]) : null;
};

// ---- 資産タブ「推移」の下に置く: 月末の残高の積み上げ
export function MonthCard() {
  const app = useApp();
  const [range, setRange] = useState(12);
  const [by, setBy] = useState('cls');
  const [picked, setPicked] = useState(null);
  const list = snaps();
  const prev = addMonths(ym(today()), -1);
  const missing = !snapOf(prev);
  const shown = range ? list.slice(-range) : list;
  const xs = shown.map((s) => new Date(monthEnd(s.month) + 'T12:00:00').getTime());
  const series = useMemo(() => {
    if (by === 'cls') return ORDER.filter((k) => shown.some((s) => snapTotals(s)[k] > 0)).map((k) => ({ key: k, label: CLS[k].label, color: CLS[k].color, values: shown.map((s) => snapTotals(s)[k]) }));
    // 個別株を銘柄ごとに(新しい月の大きい順に8つ、残りはまとめる)
    const last = {};
    for (const s of shown) for (const r of s.rows || []) if (r.cls === 'stock' && r.v) last[r.k] = { label: r.label, v: r.v };
    const keys = Object.keys(last).sort((a, b) => last[b].v - last[a].v);
    const top = keys.slice(0, 8);
    const rest = keys.slice(8);
    const val = (s, k) => +(s.rows || []).find((r) => r.k === k)?.v || 0;
    const out = top.map((k, i) => ({ key: k, label: last[k].label, color: PAL[i], values: shown.map((s) => val(s, k)) }));
    if (rest.length) out.push({ key: 'rest', label: `ほか${rest.length}銘柄`, color: 'var(--ink3)', values: shown.map((s) => sum(rest, (k) => val(s, k))) });
    return out.reverse();
  }, [S.getVersion(), range, by]);
  const notes = notesOf(['total']);
  const fill = async () => {
    const from = firstMonth();
    if (!from) return app.toast('まだ計算できる記録がありません');
    const start = from < addMonths(prev, -59) ? addMonths(prev, -59) : from;
    const syms = [...new Set([...S.all('lot').map((l) => l.symbol), ...S.all('plan').map((p) => p.symbol)])];
    app.toast('過去の値段を読みこんでいます…');
    await loadLong(syms);
    const q = quotesLong();
    const rows = [];
    for (let m = start; m <= prev; m = addMonths(m, 1)) {
      if (snapOf(m)) continue;
      const r = autoRows(m, q);
      if (r.length) rows.push({ id: 'snap_' + m, month: m, rows: r, auto: true });
    }
    if (!rows.length) return app.toast('埋める月はありませんでした');
    await S.saveMany('snap', rows);
    app.toast(`${rows.length}か月分を自動の値で埋めました(あとから直せます)`);
  };
  const recent = [...list].reverse().slice(0, 12);
  return html`<section class="card">
    <div class="card-h"><h3>月末の残高</h3><button class="text-btn" onClick=${() => app.open('snap', { month: missing ? prev : ym(today()) })}>＋ 記録</button></div>
    ${missing && html`<button class="note" style=${{ width: '100%', textAlign: 'left' }} onClick=${() => app.open('snap', { month: prev })}>${+prev.slice(5)}月末の残高がまだです。計算した値が入っているので、確かめて保存するだけです ›</button>`}
    ${list.length >= 2 ? html`<${React.Fragment}>
      <div class="row-btns" style=${{ marginTop: 0 }}>
        <${Seg} small value=${range} onChange=${setRange} options=${[{ v: 12, label: '1年' }, { v: 36, label: '3年' }, { v: 0, label: '全部' }]} />
        <${Seg} small value=${by} onChange=${setBy} options=${[{ v: 'cls', label: '種類' }, { v: 'stock', label: '個別株の銘柄' }]} />
      </div>
      <${StackChart} xs=${xs} height=${190} series=${series} notes=${noteMarks(xs, notes)} onTap=${setPicked}
        fmtX=${(t, full) => { const d = new Date(t); return full ? `${d.getFullYear()}年${d.getMonth() + 1}月末` : `${String(d.getFullYear()).slice(2)}/${d.getMonth() + 1}`; }}
        fmtY=${(v, full) => (full ? yen(v) : short(v))} />
      <div class="legend">${[...series].reverse().map((s) => html`<span key=${s.key}><i style=${{ background: s.color }}></i>${s.label}</span>`)}</div>
      <${NoteBar} xs=${xs} notes=${notes} scope="total" picked=${picked} />`
      : html`<p class="muted">月に1回、月末の口座・資産ごとの残高を残すと、総資産の推移が年単位で見られます。${list.length === 1 ? 'あと1か月分でグラフになります。' : ''}</p>`}
    ${firstMonth() && firstMonth() < prev && html`<button class="text-btn" onClick=${fill}>記録が無い過去の月を、計算した値で埋める ›</button>`}
    ${recent.length > 0 && html`<div class="sec flush" style=${{ marginTop: 8 }}>${recent.map((s, i) => {
      const t = snapTotals(s).total;
      const before = recent[i + 1] && recent[i + 1].month === addMonths(s.month, -1) ? snapTotals(recent[i + 1]).total : null;
      return html`<button key=${s.id} class="row" onClick=${() => app.open('snap', { month: s.month })}><span class="rm"><span class="rt">${mLabel(s.month)}末</span>${s.auto && html`<small>計算した値(未確認)</small>`}</span>
        <span class="rv"><b class="num">${yen(t)}</b>${before != null && html`<em class=${'num ' + tone(t - before)}>前月から ${pm(t - before)}円</em>`}</span><span class="chev">›</span></button>`;
    })}</div>`}
  </section>`;
}

// ---- 月末の残高を入れる・直す
export function SnapSheet({ month: m0, onClose }) {
  const app = useApp();
  const [month, setMonth] = useState(m0 || addMonths(ym(today()), -1));
  const [rows, setRows] = useState(null);
  const [, bump] = useState(0);
  const saved = snapOf(month);
  const syms = [...new Set([...S.all('lot').map((l) => l.symbol), ...S.all('plan').map((p) => p.symbol)])];
  useEffect(() => { loadLong(syms).then(() => bump((x) => x + 1)); }, []);
  const auto = useMemo(() => autoRows(month, quotesLong()), [month, S.getVersion(), Object.keys(quotesLong()).length]);
  useEffect(() => {
    // 保存した値を先に、無い行は計算した値で
    const s = snapOf(month);
    const have = new Set((s?.rows || []).map((r) => r.k));
    setRows([...(s?.rows || []).map((r) => ({ ...r, v: r.v == null ? '' : String(r.v) })), ...auto.filter((r) => !have.has(r.k)).map((r) => ({ ...r, v: r.v == null ? '' : String(r.v) }))]);
  }, [month, !!saved, auto.length]);
  const [dirty, setDirty] = useState(false);
  const set = (k, v) => { setDirty(true); setRows((l) => l.map((r) => (r.k === k ? { ...r, v } : r))); };
  const resetAuto = () => setRows(auto.map((r) => ({ ...r, v: r.v == null ? '' : String(r.v) })));
  const save = async (close) => {
    const out = (rows || []).filter((r) => r.v !== '').map(({ k, label, cls, v, qty }) => ({ k, label, cls, v: +v || 0, ...(qty ? { qty } : {}) }));
    if (!out.length) return app.toast('残高を1つ以上入れてください');
    await S.save('snap', { id: 'snap_' + month, month, rows: out, auto: false });
    close();
    app.toast(`${mLabel(month)}末の残高を保存しました`);
  };
  const del = async (close) => {
    await S.remove('snap_' + month);
    close();
    app.toast('消しました', () => S.restore('snap_' + month));
  };
  const total = sum(rows || [], (r) => +r.v || 0);
  return html`<${Sheet} title="月末の残高" onClose=${onClose} dirty=${dirty} full
    foot=${(close) => html`${saved && html`<button class="btn ghost danger" onClick=${() => del(close)}>消す</button>`}<button class="btn primary wide" onClick=${() => save(close)}>保存</button>`}>
    <div class="form">
      <label class="field"><span>何月末</span><input type="month" value=${month} max=${ym(today())} onChange=${(e) => e.target.value && setMonth(e.target.value)} /></label>
      <div class="note">${saved && !saved.auto ? '保存した値です。直したいところだけ書きかえてください。' : '家計簿の記録と株価から計算した値が入っています。証券会社や通帳と違うところだけ直して保存してください。'}${month === ym(today()) ? '(今月は今日の値)' : ''}</div>
      ${ORDER.map((c) => {
        const l = (rows || []).filter((r) => r.cls === c);
        if (!l.length) return null;
        return html`<div key=${c}>
          <div class="snap-head"><span>${CLS[c].label}</span><b class="num">${yen(sum(l, (r) => +r.v || 0))}</b></div>
          ${l.map((r) => html`<div key=${r.k} class="snap-row"><span>${r.label}${r.qty ? html`<small>${r.cls === 'fund' ? Math.round(r.qty).toLocaleString() + '口' : (+r.qty).toLocaleString() + '株'}</small>` : r.k === 'cash' ? html`<small>記録から計算</small>` : null}</span><${NumInput} value=${r.v} onChange=${(v) => set(r.k, v)} placeholder="値段なし" suffix="円" /></div>`)}
        </div>`;
      })}
      ${rows && !rows.length && html`<p class="muted">口座や持っている株がまだありません。「内訳」から口座を足すか、株・投信を登録してください。</p>`}
      <div class="snap-head"><span>合計</span><b class="num">${yen(total)}</b></div>
      <button class="text-btn" onClick=${resetAuto}>計算した値に戻す</button>
      <p class="fine">口座は資産タブの「内訳 → 口座・資産を足す」で増やせます(証券口座の預り金なども)。株・投信は銘柄ごとの評価額で残ります。</p>
    </div>
  </${Sheet}>`;
}
