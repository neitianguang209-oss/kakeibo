// 入力: 1件の記録(電卓つき)・レシートをAIで読む・ほかのアプリの記録を貼り付けて取り込む
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { html, Sheet, Seg, Keypad, evalExpr, useApp, Bar, useDirty, useDraft, SumRow } from './ui.js';
import { Radios, Skel, Fold, Chev } from './parts.js';
import { Meter } from './charts.js';
import { markFlash } from './motion.js';
import * as S from './store.js';
import { fn, getKey, lsGet, lsSet } from './api.js';
import { catList, catInfo, guessCat, INV_CATS, today, addDays, yen, uid, mdw, fold, vibrate, periodKeyOf, PAY, subsOf, tagsOf, tagKey, IN_IDS } from './util.js';
import { Totals, totalTitle } from './records.js';
import { txs, memoHistory, getConf, sumOf, insights } from './calc.js';
import { guessSub, subHistory } from './genre.js';
import { TxRow } from './home.js';
import { ItemRows, cleanItems, itemsSum } from './items.js';
import { Icon, CatIcon } from './icons.js';
import { MoreFields, PrevRecords, favs, favLabel, savePhotos, shrink, PHOTO_MAX } from './detail.js';

// よく入れる記録(ここ90日で3回以上、同じ カテゴリ・ジャンル・内容・金額)。今の時間帯に入れたことが多いものを前に
const sameOf = (t) => [t.type, t.cat, t.sub || '', t.memo || '', t.amount].join('|');
function usualList(all, type, favKeys) {
  const since = addDays(today(), -90);
  const hr = new Date().getHours();
  const m = new Map();
  for (const t of all) {
    if (t.type !== type || t.rec || t.src === 'plan' || t.date < since || (!t.memo && !t.sub)) continue;
    const k = sameOf(t);
    const o = m.get(k) || { t, n: 0, near: 0 };
    o.n++;
    if (t.t && Math.abs(new Date(t.t).getHours() - hr) <= 2) o.near++;
    m.set(k, o);
  }
  return [...m.entries()].filter(([k, o]) => o.n >= 3 && !favKeys.has(k)).sort((a, b) => b[1].n + b[1].near * 1.5 - (a[1].n + a[1].near * 1.5)).slice(0, 6).map(([, o]) => o.t);
}
const chipLabel = (t) => `${(t.memo || t.sub || t.cat).slice(0, 12)} ${yen(t.amount)}`;

const TYPES = [
  { v: 'out', label: '支出', color: 'var(--accent)' },
  { v: 'in', label: '収入', color: 'var(--c-in)' },
  { v: 'inv', label: '投資へ', color: 'var(--c-inv)' },
  { v: 'move', label: '口座間の移動', color: 'var(--c-cash)' },
];
// 上の切りかえは 支出 / 収入 / 振替。振替の中に「投資へ」と「口座間の移動」
const TOPS = [TYPES[0], TYPES[1], { v: 'tr', label: '振替', color: 'var(--c-inv)' }];
const isTr = (t) => t === 'inv' || t === 'move';

const lastCatOf = (type) => lsGet('kakeibo:lastcat:' + type) || null;
// 支払い方法は前回のものを引き継ぐ(「選ばない」で記録したら、次も選ばないまま)
const lastPay = () => {
  const v = lsGet('kakeibo:lastpay');
  if (v != null) return v;
  const hit = txs().filter((t) => t.type === 'out' && PAY.includes(t.pay)).sort((a, b) => (b.t || 0) - (a.t || 0))[0];
  return hit?.pay || '';
};

const copyLike = (t) => ({ type: t.type, amount: t.amount, cat: t.cat, sub: t.sub, tags: t.tags, memo: t.memo, store: t.store, pay: t.pay });
const PAY_SHORT = { 'QR・電子マネー': 'QR・電子', 口座引き落とし: '引き落とし' };

// 候補チップ(細分類・タグ共通)。足す・外すもここで。multi のときは複数選べる
function ChipPicker({ label, list, value, multi, onChange, onStore, placeholder, resetKey }) {
  const [mode, setMode] = useState(null); // null | 'add' | 'edit'
  const [v, setV] = useState('');
  useEffect(() => { setMode(null); setV(''); }, [resetKey]);
  const sel = multi ? value : value ? [value] : [];
  const has = (x) => sel.includes(x);
  const pick = (x) => {
    vibrate(5);
    if (multi) onChange(has(x) ? value.filter((y) => y !== x) : [...value, x]);
    else onChange(value === x ? '' : x);
  };
  const add = () => {
    const n = v.trim().replace(/^#/, '').slice(0, 16);
    if (n) {
      if (!list.includes(n)) onStore([...list, n]);
      if (!has(n)) multi ? onChange([...value, n]) : onChange(n);
    }
    setV('');
    setMode(null);
  };
  const drop = (x) => {
    onStore(list.filter((y) => y !== x));
    if (has(x)) multi ? onChange(value.filter((y) => y !== x)) : onChange('');
  };
  const shown = [...list, ...sel.filter((x) => !list.includes(x))];
  return html`<div class="pick-row"><span class="fl">${label}</span><div class="pick-body">
    <div class="row-chips wrap">
      ${shown.map((x) => (mode === 'edit'
        ? html`<button key=${x} class="chip small del" aria-label=${`${x}を候補から外す`} onClick=${() => drop(x)}>${x} ✕</button>`
        : html`<button key=${x} class=${'chip small' + (has(x) ? ' on' : '')} aria-pressed=${has(x)} onClick=${() => pick(x)}>${x}</button>`))}
      ${mode !== 'edit' && html`<button class="chip small ghost" onClick=${() => setMode(mode === 'add' ? null : 'add')}>＋ ${label}を追加</button>`}
      ${list.length > 0 && html`<button class="chip small ghost" onClick=${() => setMode(mode === 'edit' ? null : 'edit')}>${mode === 'edit' ? '編集を終える' : '候補を編集'}</button>`}
    </div>
    ${mode === 'add' && html`<div class="inline"><input autoFocus value=${v} maxLength="16" placeholder=${placeholder} onChange=${(e) => setV(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && add()} /><button class="btn small primary" onClick=${add}>追加</button></div>`}
  </div></div>`;
}

// 大分類 → 細分類 → タグ。細分類を選ぶと、その中のタグ(品目)が出る
function SubPicker({ cat, value, onChange }) {
  const conf = getConf();
  return html`<${ChipPicker} label="ジャンル" list=${subsOf(cat, conf)} value=${value} onChange=${onChange} resetKey=${cat}
    onStore=${(next) => S.setConf({ subs2: { ...(getConf().subs2 || {}), [cat]: next } })} placeholder=${`${cat}のジャンル(例: 読書)`} />`;
}
function TagPicker({ cat, sub, value, onChange }) {
  const conf = getConf();
  return html`<${ChipPicker} label="タグ" multi list=${tagsOf(cat, sub, conf)} value=${value} onChange=${onChange} resetKey=${cat + '/' + sub}
    onStore=${(next) => S.setConf({ tagsets: { ...(getConf().tagsets || {}), [tagKey(cat, sub)]: next } })} placeholder=${`${sub}の中身(例: キャベツ)`} />`;
}
// 記録に使ったタグを、次から候補に出す
function rememberTags(cat, sub, tags) {
  if (!sub || !tags?.length) return;
  const conf = getConf();
  const list = tagsOf(cat, sub, conf);
  const fresh = tags.filter((g) => !list.includes(g));
  if (fresh.length) S.setConf({ tagsets: { ...(conf.tagsets || {}), [tagKey(cat, sub)]: [...list, ...fresh] } });
}

export function EntrySheet({ tx, preset = {}, onClose, page = false }) {
  const app = useApp();
  const conf = getConf();
  const editing = !!tx;
  const init = tx || preset;
  const type0 = init.type || 'out';
  const [type, setType] = useState(type0);
  const [expr, setExpr] = useState(init.amount ? String(init.amount) : '');
  const [cat, setCat] = useState(init.cat || lastCatOf(type0));
  const [catTouched, setCatTouched] = useState(!!init.cat);
  const [date, setDate] = useState(init.date || today());
  const [memo, setMemo] = useState(init.memo || '');
  const moreOf = (x) => ({ store: x.store || '', pay: x.pay || '', note: x.note || '', photos: (x.photos || []).map((id) => ({ id })) });
  const [more, setMore] = useState(() => moreOf(editing || init.pay ? init : { ...init, pay: lastPay() }));
  const [subcat, setSubcat0] = useState(init.sub || '');
  const [subTouched, setSubTouched] = useState(!!init.sub);
  const [memoFocus, setMemoFocus] = useState(false);
  const [tags, setTags] = useState(init.tags || []);
  // 細分類を変えたら、タグは選び直し
  const setSubcat = (v) => { if (v !== subcat) setTags([]); setSubcat0(v); };
  const [kp, setKp] = useState(false); // テンキーは「金額」を押したときだけ
  const midRef = useRef(null);
  const kpRef = useRef(null);
  useEffect(() => {
    if (!kp) return;
    if (page) { midRef.current?.scrollTo({ top: 0 }); midRef.current?.querySelector('.afield')?.scrollIntoView({ block: 'nearest' }); } // 小さい画面でも、打っている金額が見えるように
    else setTimeout(() => kpRef.current?.scrollIntoView({ block: 'end' }), 30);
  }, [kp]);
  const [cont, setCont] = useState(false);
  const [count, setCount] = useState(0);
  const [showReceipt, setShowReceipt] = useState(false);
  const [items, setItems] = useState(init.items || []);
  const [prevOn, setPrevOn] = useState(false); // 「前の記録から選ぶ」を開いているか
  const [moreOn, setMoreOn] = useState(false); // 「お店・写真・メモ・内訳」を開いているか
  const [rcDirty, setRcDirty] = useState(false);
  const [fromId, setFromId] = useState(init.fromId || '');
  const [toPick, setToId] = useState(init.toId ?? (init.type === 'move' ? '' : null)); // null = まだ選んでいない(最初の預金口座にする)
  const toId = toPick ?? (S.all('asset').find((a) => (a.group || 'cash') === 'cash')?.id || '');
  const noInv = !isTr(type);
  const all = useMemo(() => txs(), [S.getVersion()]);
  const hist = useMemo(() => memoHistory(all), [all]);
  const sHist = useMemo(() => subHistory(all), [all]);
  const [moreCats, setMoreCats] = useState(false);
  const todo = useMemo(() => (page ? insights(all, conf).filter((x) => x.level === 'todo') : []), [all]);
  // よく使うカテゴリを前に(ここ90日の回数)
  const usage = useMemo(() => {
    const m = new Map();
    const since = addDays(today(), -90);
    for (const t of all) if (t.date >= since && !t.rec) m.set(t.cat, (m.get(t.cat) || 0) + 1);
    return m;
  }, [all]);
  const baseCats = type === 'move' ? [] : type === 'inv' ? INV_CATS : catList(type, conf);
  const cats = [...baseCats].map((c, i) => ({ ...c, i })).sort((a, b) => (conf.catSort === 'fixed' ? 0 : (usage.get(b.id) || 0) - (usage.get(a.id) || 0)) || a.i - b.i);
  const LIMIT = 11;
  const shownCats = moreCats || cats.length <= LIMIT + 1 ? cats : (() => { const top = cats.slice(0, LIMIT); const picked = cats.find((c) => c.id === cat); if (picked && !top.some((c) => c.id === cat)) top[LIMIT - 1] = picked; return top; })();
  // 内容を打つと、前に同じことばで入れた記録を出す(押すとカテゴリ・ジャンル・金額まで入る)
  const sugg = useMemo(() => {
    const f = fold(memo);
    if (!f || editing) return [];
    const seen = new Set(), out = [];
    for (const t of all) {
      if (t.type !== type || !t.memo || t.rec) continue;
      const k = fold(t.memo);
      if (seen.has(k) || !k.includes(f) || k === f) continue;
      seen.add(k);
      out.push(t);
      if (out.length >= 8) break;
    }
    return out;
  }, [memo, type, all]);
  const typed = evalExpr(expr);
  // 金額を入れていなければ、内訳の合計を金額にする
  const amount = typed || (type === 'out' ? Math.max(0, itemsSum(items)) : 0);
  const dateRef = useRef(null);

  useEffect(() => {
    if (!catTouched) {
      const g = guessCat(memo, hist);
      if (g && cats.some((c) => c.id === g)) setCat(g);
    }
  }, [memo]);
  // ジャンルを、内容・前の記録から自動で選ぶ(自分で選んだら、そちらが優先)
  useEffect(() => {
    if (subTouched || editing || !noInv || !cat) return;
    const g = guessSub({ cat, memo, store: more.store, items }, sHist, conf);
    setSubcat0(g ? g.sub : '');
    if (g?.tags?.length) setTags(g.tags);
  }, [memo, cat]);
  useEffect(() => {
    if (type !== 'move' && !cats.some((c) => c.id === cat)) { const l = lastCatOf(type); setCat(l && cats.some((c) => c.id === l) ? l : null); setSubcat0(''); setTags([]); }
  }, [type]);

  // 前の記録・よく使う記録を、そのまま入れる
  const fill = (x, keepAmount) => {
    setType(x.type || 'out');
    if (!(keepAmount && evalExpr(expr))) setExpr(x.amount ? String(Math.abs(x.amount)) : '');
    setSubTouched(!!x.sub);
    setCat(x.cat);
    setCatTouched(true);
    setMemo(x.memo || '');
    setSubcat0(x.sub || '');
    setTags(x.tags || []);
    setMore((m) => moreOf({ ...x, pay: x.pay || m.pay }));
    setItems(x.items || []);
  };

  // 書きかけ: 窓は外を押しても消えない。入力画面は、タブを移っても・アプリが閉じても残る
  const presetKey = editing ? '' : JSON.stringify(preset);
  const now = { type, expr, memo, date, cat, catTouched, subcat, subTouched, tags, items, more: { ...more, photos: more.photos.filter((p) => !p.fresh) }, fromId, toId, p: presetKey };
  const changed = useDirty([type, expr, memo, date, catTouched && cat, subTouched && subcat, items, more, type === 'move' && [fromId, toPick]]);
  const dirty = page ? !!(expr || memo.trim() || items.length || more.store || more.note || more.photos.length) : changed;
  const draft = useDraft(page ? 'entry' : editing ? 'tx:' + tx.id : 'new', dirty, now, (d) => {
    if (d.p !== presetKey) return;
    setType(d.type); setExpr(d.expr); setMemo(d.memo); setDate(page && !d.expr ? today() : d.date); setCat(d.cat); setCatTouched(d.catTouched); setSubcat0(d.subcat); setSubTouched(d.subTouched); setTags(d.tags || []); setItems(d.items || []); setMore(d.more); setFromId(d.fromId || ''); setToId(d.toId ?? null);
  }, page);
  const clear = () => { setExpr(''); setMemo(''); setItems([]); setSubcat0(''); setTags([]); setKp(false); setMore((m) => moreOf({ pay: m.pay })); setCatTouched(false); setSubTouched(false); setPrevOn(false); setMoreOn(false); };

  const doSave = async (close) => {
    if (!amount) { setKp(true); return app.toast('金額を入れてください'); }
    if (type === 'move' && fromId === toId) return app.toast('「どこから」と「どこへ」に、ちがう口座を選んでください');
    const useCat = type === 'move' ? '口座間の移動' : cat || (type === 'in' ? 'その他収入' : type === 'inv' ? 'その他投資' : 'その他');
    const id = tx?.id || uid('t');
    const rec = { ...(tx || {}), ...(preset.symbol ? { symbol: preset.symbol } : {}), id, type, amount: Math.abs(amount), cat: useCat, date, memo: memo.trim(), pay: type === 'out' ? more.pay : '', t: tx?.t || Date.now(), src: tx?.src || 'manual' };
    delete rec.pending;
    for (const [k, v] of [['fromId', fromId], ['toId', toId]]) { if (type === 'move' && v) rec[k] = v; else delete rec[k]; }
    if (noInv && subcat) rec.sub = subcat;
    else delete rec.sub;
    if (noInv && tags.length) rec.tags = tags;
    else delete rec.tags;
    const its = type === 'out' ? cleanItems(items, useCat) : [];
    if (its.length) rec.items = its;
    else delete rec.items;
    const photoIds = await savePhotos(more.photos, tx?.photos || [], id);
    for (const [k, v] of Object.entries({ store: more.store.trim(), note: more.note.trim(), photos: photoIds })) {
      if (v.length) rec[k] = v;
      else delete rec[k];
    }
    markFlash(id);
    await S.save('tx', rec);
    if (noInv) rememberTags(useCat, subcat, tags);
    if (cat && type !== 'move') lsSet('kakeibo:lastcat:' + type, cat);
    if (type === 'out' && !editing) lsSet('kakeibo:lastpay', more.pay);
    vibrate(12);
    const done = `${useCat} ${yen(amount)} を記録`;
    if ((cont || page) && !editing) {
      setCount((c) => c + 1);
      clear();
      draft.hide();
      midRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      app.toast(done, () => S.remove(id));
      return;
    }
    close();
    app.toast(editing ? '直しました' : done, editing ? () => S.save('tx', tx) : () => S.remove(id));
  };
  const del = async (close) => {
    if (!(await app.ask({ title: 'この記録を消しますか?', body: `${mdw(tx.date)} ${tx.cat} ${yen(tx.amount)}`, ok: 'この記録を消す', danger: true }))) return;
    await S.remove(tx.id);
    close();
    app.toast('消しました', () => S.restore(tx.id));
  };
  const accent = TYPES.find((t) => t.v === type).color;

  const regLabel = editing ? '直して保存する' : (type === 'in' ? '収入' : type === 'inv' ? '投資' : type === 'move' ? '移動' : '支出') + 'を記録する';
  const seg = html`<${Seg} label="記録の種類" value=${isTr(type) ? 'tr' : type} onChange=${(v) => setType(v === 'tr' ? 'inv' : v)} options=${TOPS} />`;
  const favList = !editing ? favs().filter((f) => f.type === type).slice(0, 8) : [];
  const usual = useMemo(() => (editing ? [] : usualList(all, type, new Set(favList.map(sameOf)))), [all, type, editing]);
  const accts = [{ v: '', label: '手元のお金' }, ...S.all('asset').map((a) => ({ v: a.id, label: a.name }))];
  const itemN = items.filter((x) => x.n || x.a).length;
  const filled = [more.photos.length ? `写真${more.photos.length}` : '', more.store, more.note ? 'メモ' : '', type === 'out' && itemN ? `内訳${itemN}点` : ''].filter(Boolean).join('・');
  const top = html`
      ${draft.found && dirty && html`<div class="strip draft"><span>書きかけを戻しました</span><button class="btn small" onClick=${() => { if (page) clear(); draft.clear(); if (!page) onClose(); }}>捨てる</button></div>`}
      ${isTr(type) && html`<div class="pick-row"><span class="fl">種類</span><div class="pick-body"><${Radios} label="振替の種類" value=${type} onChange=${setType} options=${[{ v: 'inv', label: '投資へ' }, { v: 'move', label: '口座間の移動' }]} /></div></div>`}
      <div class="frow"><span class="fl">日付</span>
        <button class="dn" onClick=${() => setDate(addDays(date, -1))} aria-label="前の日">‹</button>
        <label class="dpill"><b>${+date.slice(5, 7)}月${+date.slice(8)}日(${mdw(date).slice(-2, -1)})</b>${date.slice(0, 4) !== today().slice(0, 4) && html`<small>${date.slice(0, 4)}年</small>`}<input ref=${dateRef} type="date" value=${date} onChange=${(e) => e.target.value && setDate(e.target.value)} class="hidden-date" /></label>
        <button class="dn" onClick=${() => setDate(addDays(date, 1))} aria-label="次の日">›</button>
        ${date !== today() ? html`<button class="today-btn" onClick=${() => setDate(today())}>今日</button>` : html`<button class="today-btn" onClick=${() => setDate(addDays(today(), -1))}>昨日</button>`}</div>
      <div class="frow"><span class="fl">内容</span><input class="memo" placeholder="なくてもよい" value=${memo} onFocus=${() => { setKp(false); setMemoFocus(true); }} onBlur=${() => setMemoFocus(false)} onChange=${(e) => setMemo(e.target.value)} maxLength="60" />${!editing && html`<button class="hist-btn" aria-expanded=${prevOn} onClick=${() => { setKp(false); setPrevOn(!prevOn); }}>前の記録から選ぶ</button>`}</div>
      ${!editing && html`<div class="row-chips favs">${memoFocus && sugg.length > 0
        ? sugg.map((x) => html`<button key=${x.id} class="chip small" onMouseDown=${(e) => e.preventDefault()} onClick=${() => { vibrate(5); fill(copyLike(x), true); setMemoFocus(false); document.activeElement?.blur?.(); }}>${x.memo}<small>${x.sub || x.cat}</small>${yen(x.amount)}</button>`)
        : html`${favList.map((f) => html`<button key=${f.id} class="chip small" onClick=${() => { vibrate(5); fill(f); }}><span class="star">★</span>${favLabel(f)}</button>`)}${usual.map((t) => html`<button key=${t.id} class="chip small" onClick=${() => { vibrate(5); fill(copyLike(t)); }}>${chipLabel(t)}</button>`)}`}</div>
        <${Fold} open=${prevOn} id="prev-rec">${() => html`<${PrevRecords} key=${type} type=${type} onPick=${(x) => { vibrate(5); fill(x); setPrevOn(false); }} />`}</${Fold}>`}
      <div class="frow" style=${{ '--ac': accent }}><span class="fl">金額</span>
        <button class=${'afield' + (kp ? ' on' : '')} aria-expanded=${kp} aria-label=${`金額 ${amount}円。押すとテンキー`} onClick=${() => { vibrate(5); document.activeElement?.blur?.(); setKp(!kp); }}><b class="num">${amount ? amount.toLocaleString('ja-JP') : '0'}</b>${/[+\-×÷]/.test(expr) && html`<small class="expr">${expr}</small>`}</button><span class="fu">円</span></div>
      ${tx?.pending && html`<div class="note warn">仮の金額で入っています。明細を見て、金額を直して保存してください。</div>`}
      ${type === 'move' && html`<div class="mv">
        <label class="field"><span>どこから</span><select value=${fromId} onChange=${(e) => setFromId(e.target.value)}>${accts.map((a) => html`<option key=${a.v} value=${a.v}>${a.label}</option>`)}</select></label>
        <button class="icon-btn" aria-label="どこから と どこへ を入れかえる" onClick=${() => { setFromId(toId); setToId(fromId); }}><${Icon} k="swap" size="20" /></button>
        <label class="field"><span>どこへ</span><select value=${toId} onChange=${(e) => setToId(e.target.value)}>${accts.map((a) => html`<option key=${a.v} value=${a.v}>${a.label}</option>`)}</select></label></div>
        <p class="fine">口座の間でお金を動かしただけの記録です。支出・収入・収支には数えず、それぞれの残高だけが変わります。${accts.length < 2 ? '先に口座を登録してください。' : ''}</p>
        ${accts.length < 2 && html`<button class="btn small" onClick=${() => app.open('asset')}>口座を追加</button>`}`}
      ${type !== 'move' && html`<div class="cat-grid">
        ${shownCats.map((c) => {
          const ci = catInfo(c.id, conf);
          return html`<button key=${c.id} class=${'cat' + (cat === c.id ? ' on' : '')} aria-pressed=${cat === c.id} style=${{ '--cc': type === 'inv' ? 'var(--c-inv)' : ci.color }} onClick=${() => { vibrate(5); if (c.id !== cat) { setSubcat(''); setSubTouched(false); } setCat(c.id); setCatTouched(true); if (!amount && conf.autoPad !== false && !kp) { document.activeElement?.blur?.(); setKp(true); } }}>
            <${CatIcon} id=${c.id} conf=${conf} /><span class="cn">${c.id}</span></button>`;
        })}
        ${shownCats.length < cats.length
          ? html`<button class="cat more" onClick=${() => setMoreCats(true)}><${Icon} k="list" /><span class="cn">ほか${cats.length - shownCats.length}つ</span></button>`
          : noInv && html`<button class="cat more" onClick=${() => { if (!page) onClose(); app.open('cats'); }}><${Icon} k="edit" /><span class="cn">編集</span></button>`}
      </div>`}
      ${noInv && cat && html`<${SubPicker} cat=${cat} value=${subcat} onChange=${(v) => { setSubTouched(true); setSubcat(v); }} />`}
      ${noInv && cat && subcat && html`<${TagPicker} cat=${cat} sub=${subcat} value=${tags} onChange=${setTags} />`}
      ${type === 'out' && html`<div class="pick-row"><span class="fl">払い方</span><div class="pick-body"><${Radios} label="払い方" value=${more.pay} onChange=${(p) => setMore((m) => ({ ...m, pay: p }))} options=${[...PAY, ...(more.pay && !PAY.includes(more.pay) ? [more.pay] : []), ''].map((p) => ({ v: p, label: p ? PAY_SHORT[p] || p : 'なし' }))} /></div></div>`}
      <div class="more-box"><button class="more-h" aria-expanded=${moreOn} aria-controls="more-fields" onClick=${() => { vibrate(4); setKp(false); setMoreOn(!moreOn); }}><span>${type === 'out' ? 'お店・写真・メモ・内訳' : type === 'in' ? '入金元・写真・メモ' : type === 'inv' ? '投資先・メモ' : 'お店・写真・メモ'}</span>${filled && html`<small>${filled}</small>`}<${Chev} open=${moreOn} /></button>
        <${Fold} open=${moreOn} id="more-fields">${() => html`<${MoreFields} type=${type} value=${more} onChange=${setMore} items=${items} onItems=${setItems} cat=${cat} typed=${typed} />`}</${Fold}></div>`;
  const tools = kp && html`<div class="ktool">
        <button class="tax" onClick=${() => amount && setExpr(String(Math.round(amount * 1.08)))}>税込8%</button>
        <button class="tax" onClick=${() => amount && setExpr(String(Math.round(amount * 1.1)))}>税込10%</button>
        <button class="tax kp-close" onClick=${() => { if (/[+\-×÷]/.test(expr)) setExpr(String(evalExpr(expr) || '')); setKp(false); }}>テンキーを閉じる</button>
      </div>`;
  const pad = kp && html`<div ref=${kpRef}><${Keypad} expr=${expr} setExpr=${setExpr} /></div>`;
  const reg = (close) => html`<${SumRow} label=${[type === 'in' ? '収入の合計' : type === 'inv' ? '投資の合計' : type === 'move' ? '移動する金額' : '支出の合計', type !== 'move' && cat].filter(Boolean).join('・')} value=${yen(amount)} /><button class="btn primary wide reg" style=${{ background: accent }} onClick=${() => doSave(close)}>${regLabel}</button>`;

  if (page) {
    const key = periodKeyOf(today(), conf.startDay);
    const s = sumOf(key, conf);
    const todayList = all.filter((t) => t.date === today() && !t.rec && t.src !== 'plan');
    return html`<${React.Fragment}><div class="entry-page">
    <${Bar} right=${html`<button class="icon-btn" onClick=${() => setShowReceipt(true)} aria-label="レシートを読む"><${Icon} k="camera" /></button>`}>${seg}</${Bar}>
      <${Totals} compact title=${totalTitle(key, conf.startDay)} s=${s} onClick=${() => app.go('records')}>${conf.budget > 0 && html`<${Meter} value=${s.out} max=${conf.budget} color="var(--out)" /><span class=${'tt-bud' + (s.out > conf.budget ? ' warn-t' : '')}>${conf.budget - s.out >= 0 ? `予算まであと ${yen(conf.budget - s.out)}` : `予算超過 ${yen(s.out - conf.budget)}`}</span>`}</${Totals}>
    <div class="ep-mid entry" ref=${midRef}>
      ${todo.length > 0 && html`<button class="strip warn" onClick=${() => (todo[0].tx ? app.edit(S.getOne(todo[0].tx)) : app.go(todo[0].go || 'recs'))}><span>確認してほしいこと ${todo.length}件(${todo[0].title})</span><span class="chev">›</span></button>`}
      ${top}
      ${todayList.length > 0 && html`<div class="today-list"><button class="tl-h" onClick=${() => app.go('records')}><span>今日の記録 ${todayList.length}件</span><b class="num">${yen(todayList.filter((t) => t.type === 'out').reduce((a, t) => a + t.amount, 0))}</b><span class="chev">›</span></button>
        ${todayList.slice(0, 4).map((t) => html`<${TxRow} key=${t.id} t=${t} conf=${conf} />`)}</div>`}</div>
    <div class="ep-bot">${tools}${pad}${reg(() => {})}</div>
  </div>${showReceipt && html`<${ReceiptSheet} onClose=${() => setShowReceipt(false)} />`}</${React.Fragment}>`;
  }

  return html`<${Sheet} title=${editing ? '記録を直す' : '記録を追加'} onClose=${onClose} full dirty=${dirty} onDiscard=${draft.clear}
    view=${showReceipt && { title: 'レシートを読む', back: () => setShowReceipt(false), dirty: rcDirty, pane: (close) => html`<${ReceiptPane} close=${close} onDirty=${setRcDirty} />` }}
    right=${!editing && html`<button class="icon-btn" onClick=${() => setShowReceipt(true)} aria-label="レシートを読む"><${Icon} k="camera" /></button>`}
    foot=${(close) => reg(close)}>
    ${(close) => html`<div class="entry">
      ${seg}
      ${top}
      ${tools}
      ${pad}
      ${editing && html`<div class="entry-foot"><button class="text-btn danger" onClick=${() => del(close)}>この記録を消す</button></div>`}
      ${!editing && html`<label class="cont"><input type="checkbox" checked=${cont} onChange=${(e) => setCont(e.target.checked)} /> 続けて入力${count ? `(${count})` : ''}</label>`}
    </div>`}
  </${Sheet}>`;
}

// レシートを読む: 入力の画面からは新しい窓で、記録の窓の中からは中身を切りかえて使う(窓は重ねない)
export function ReceiptSheet({ onClose }) {
  const [dirty, setDirty] = useState(false);
  return html`<${Sheet} title="レシートを読む" onClose=${onClose} full dirty=${dirty} pane=${(close) => html`<${ReceiptPane} close=${close} onDirty=${setDirty} />`} />`;
}
function ReceiptPane({ close, onDirty }) {
  const app = useApp();
  const conf = getConf();
  const [state, setState] = useState('pick');
  const [img, setImg] = useState(null);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const [keepPhoto, setKeepPhoto] = useState(true);
  const fileData = useRef(null);
  const inRef = useRef(null);
  const cats = catList('out', conf).map((c) => c.id);
  useEffect(() => { onDirty(state === 'check'); return () => onDirty(false); }, [state]);
  const go = async (file) => {
    if (!file) return;
    if (!getKey()) return setErr('レシートを読むには、設定で合言葉を入れてください');
    setState('busy');
    setErr('');
    try {
      const s = await shrink(file);
      fileData.current = file;
      setImg(s.preview);
      const r = await fn('receipt', { image: s.data, mime: 'image/jpeg', categories: cats, today: today() }, 90000);
      if (r.error) throw new Error(r.error);
      const parts = (r.parts?.length ? r.parts : [{ category: 'その他', amount: r.total, memo: '' }]).map((p) => ({ cat: cats.includes(p.category) ? p.category : 'その他', amount: Math.round(+p.amount || 0), memo: p.memo || '', items: (p.items || []).map((x) => ({ n: x.name || '', a: Math.round(+x.price || 0), q: +x.qty || 1, tag: x.tag || '' })) }));
      setRes({ store: r.store || '', date: /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') ? r.date : today(), total: r.total, pay: r.pay, parts });
      setState('check');
    } catch (e) {
      setErr(e.message || '読めませんでした');
      setState(fileData.current ? 'err' : 'pick');
    }
  };
  const save = async () => {
    const list = res.parts.filter((p) => p.amount > 0).map((p, i) => ({ ...(cleanItems(p.items, p.cat).length ? { items: cleanItems(p.items, p.cat) } : {}), ...(res.store ? { store: res.store.slice(0, 40) } : {}), id: uid('t'), type: 'out', amount: p.amount, cat: p.cat, date: res.date, memo: [res.store, p.memo].filter(Boolean).join(' ').slice(0, 60), pay: /カード/.test(res.pay || '') ? 'カード' : /電子|QR|pay/i.test(res.pay || '') ? 'QR・電子マネー' : /現金/.test(res.pay || '') ? '現金' : '', src: 'receipt', t: Date.now() + i }));
    // レシートの写真も、記録に残す(分けた記録どうしで1枚を共有)
    if (keepPhoto && fileData.current && list.length) {
      const small = await shrink(fileData.current, PHOTO_MAX, 0.68);
      const ids = await savePhotos([{ id: uid('ph'), img: small.preview, fresh: true }]);
      for (const x of list) x.photos = ids;
    }
    await S.saveMany('tx', list);
    close();
    app.toast(`レシートから ${list.length}件・${yen(list.reduce((s, x) => s + x.amount, 0))} を記録`);
  };
  const upd = (i, k, v) => setRes({ ...res, parts: res.parts.map((p, j) => (j === i ? { ...p, [k]: v } : p)) });
  const partsSum = res ? res.parts.reduce((s, p) => s + (+p.amount || 0), 0) : 0;
  const photo = html`<div class="rc-photo">${img ? html`<img src=${img} alt="選んだレシート" />` : html`<${Skel} h="100%" />`}</div>`;
  return html`<${React.Fragment}><div class="sheet-body">
    ${state === 'pick' && html`<div class="receipt-pick">
      <p class="muted">レシート・支払い画面・明細のスクショから、お店・日付・金額・カテゴリ・買ったものを読み取ります。</p>
      <button class="btn primary wide big" onClick=${() => inRef.current.click()}>写真を撮る・選ぶ</button>
      <input ref=${inRef} type="file" accept="image/*" hidden onChange=${(e) => go(e.target.files[0])} />
      ${err && html`<div class="note warn" role="alert">${err}</div>`}
    </div>`}
    ${state === 'busy' && html`<div class="receipt-check" role="status" aria-label="レシートを読み取り中">${photo}
      <div class="form-grid"><div class="field"><span>お店</span><${Skel} h="46px" /></div><div class="field"><span>日付</span><${Skel} h="46px" /></div></div>
      ${[0, 1].map((i) => html`<div key=${i} class="rc-block"><div class="rc-part"><${Skel} h="44px" /><div class="rc-memo"><${Skel} h="44px" /></div><${Skel} h="44px" /><span></span></div><p class="rc-sk-i">内訳</p></div>`)}</div>`}
    ${state === 'err' && html`<div class="receipt-check">${photo}<div class="note warn" role="alert">${err}</div><button class="btn primary wide" onClick=${() => go(fileData.current)}>同じ写真でもう一度読み取る</button><button class="btn wide" onClick=${() => { setErr(''); setState('pick'); }}>写真を選び直す</button></div>`}
    ${state === 'check' && res && html`<div class="receipt-check">
      ${photo}
      <div class="form-grid">
        <label class="field"><span>お店</span><input value=${res.store} onChange=${(e) => setRes({ ...res, store: e.target.value })} /></label>
        <label class="field"><span>日付</span><input type="date" value=${res.date} onChange=${(e) => setRes({ ...res, date: e.target.value })} /></label>
      </div>
      ${res.parts.map((p, i) => html`<div key=${i} class="rc-block"><div class="rc-part">
        <select value=${p.cat} aria-label="カテゴリ" onChange=${(e) => upd(i, 'cat', e.target.value)}>${cats.map((c) => html`<option key=${c} value=${c}>${c}</option>`)}</select>
        <input class="rc-memo" value=${p.memo} placeholder="内容" onChange=${(e) => upd(i, 'memo', e.target.value)} />
        <input class="rc-amt num" inputmode="numeric" aria-label="金額" value=${p.amount} onChange=${(e) => upd(i, 'amount', +e.target.value.replace(/\D/g, '') || 0)} />
        <button class="icon-btn" aria-label="この行を消す" onClick=${() => setRes({ ...res, parts: res.parts.filter((_, j) => j !== i) })}>✕</button>
      </div>
      <details class="rc-items"><summary>内訳 ${p.items?.length || 0}点</summary><${ItemRows} items=${p.items || []} cat=${p.cat} onChange=${(v) => upd(i, 'items', v)} /></details></div>`)}
      <button class="text-btn" onClick=${() => setRes({ ...res, parts: [...res.parts, { cat: 'その他', amount: 0, memo: '' }] })}>＋ 支出を追加</button>
      <label class="check"><input type="checkbox" checked=${keepPhoto} onChange=${(e) => setKeepPhoto(e.target.checked)} /> レシートの写真も残す</label>
      ${res.total && Math.abs(res.total - partsSum) > 1 && html`<div class="note warn">レシートに書かれた合計は ${yen(res.total)} です。下の合計と ${yen(Math.abs(res.total - partsSum))} ちがいます。</div>`}
    </div>`}
  </div>
  ${(state === 'busy' || state === 'check') && html`<div class="sheet-foot"><${SumRow} label="支出の合計" value=${state === 'check' ? yen(partsSum) : '—'} /><button class="btn primary wide reg" disabled=${state === 'busy' || !partsSum} onClick=${save}>${state === 'busy' ? '読み取り中…' : '支出を記録する'}</button></div>`}</${React.Fragment}>`;
}

// ---- ほかのアプリの記録を貼り付け / CSV で取り込む
function parseLines(text, conf) {
  const cats = [...catList('out', conf), ...catList('in', conf)].map((c) => c.id);
  const hist = memoHistory(txs());
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  const year = today().slice(0, 4);
  for (const ln of lines) {
    const cells = ln.includes('\t') ? ln.split('\t') : ln.includes(',') ? ln.split(',').map((c) => c.replace(/^"|"$/g, '')) : ln.split(/\s+/);
    let date = null, amount = null, cat = null, type = 'out';
    const rest = [];
    for (const raw of cells) {
      const c = raw.trim().normalize('NFKC');
      if (!c) continue;
      let m;
      if (!date && (m = c.match(/^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?/))) { date = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; continue; }
      if (!date && (m = c.match(/^(\d{1,2})[\/月](\d{1,2})日?$/))) { date = `${year}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; continue; }
      if (amount == null && (m = c.match(/^([+\-−]?)[¥￥]?([\d,]+)円?$/))) {
        const v = +m[2].replace(/,/g, '');
        if (v > 0 && v < 1e8) { amount = v; if (m[1] === '+') type = 'in'; continue; }
      }
      if (/^(収入|入金)$/.test(c)) { type = 'in'; continue; }
      if (/^(支出|出金)$/.test(c)) { type = 'out'; continue; }
      const hit = cats.find((x) => x === c);
      if (!cat && hit) { cat = hit; continue; }
      rest.push(c);
    }
    if (!amount) continue;
    const memo = rest.join(' ').slice(0, 60);
    if (!cat) cat = guessCat(memo, hist) || (type === 'in' ? 'その他収入' : 'その他');
    if (IN_IDS.has(cat)) type = 'in';
    out.push({ date: date || today(), amount, cat, memo, type, on: true });
  }
  return out;
}
// CSV を1文字ずつ読む(メモの中のカンマ・改行・"" に対応)
function csvRows(text) {
  const out = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}
// シンプル家計簿(MoneyNote)の書き出し: #DAILY_DATAS(記録)と #CATEGORIES(カテゴリ名)の2つの表を使う
function parseMoneyNote(text) {
  if (!/^﻿?#DAILY_DATAS/.test(text)) return null;
  const rows = csvRows(text.replace(/^﻿/, ''));
  const sec = {};
  let cur = null;
  for (const r of rows) {
    if (r[0] && r[0].startsWith('#')) { cur = r[0].slice(1); sec[cur] = []; continue; }
    if (cur && r.some((c) => c !== '')) sec[cur].push(r);
  }
  const catName = new Map((sec.CATEGORIES || []).slice(1).map((r) => [r[0], r[1]]));
  const out = [];
  for (const r of (sec.DAILY_DATAS || []).slice(1)) {
    const [d, amt, memo, cid, typ] = r;
    const m = (d || '').match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
    const amount = Math.round(+amt);
    if (!m || !(amount > 0)) continue;
    const name = catName.get(cid) || 'その他';
    let type = typ === '1' ? 'in' : 'out';
    let cat = name;
    if (name === '投資') { type = 'out'; cat = '趣味'; } // 前のアプリの「投資」は自己投資(カメラ・本など)。株の売買ではない
    else if (name === 'バイト' && type === 'out') cat = 'その他';
    out.push({ date: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, amount, cat, memo: (memo || '').replace(/\\n/g, ' ').trim().slice(0, 60), type, on: true });
  }
  return out;
}
export function ImportSheet({ onClose }) {
  const app = useApp();
  const conf = getConf();
  const [text, setText] = useState('');
  const mn = useMemo(() => parseMoneyNote(text), [text]);
  const rows = useMemo(() => mn || parseLines(text, conf), [text, mn]);
  const [off, setOff] = useState(new Set());
  const existing = useMemo(() => new Set(txs().map((t) => `${t.date}|${t.amount}|${fold(t.memo)}`)), []);
  // MoneyNote は「日付・種類・金額」が同じ記録を1件ずつ突き合わせる(取り込み済みの分は二重に入れない)
  const mnDup = useMemo(() => {
    if (!mn) return null;
    const have = new Map();
    for (const t of txs()) { const k = `${t.date}|${t.type}|${t.amount}`; have.set(k, (have.get(k) || 0) + 1); }
    return mn.map((r) => { const k = `${r.date}|${r.type}|${r.amount}`; const n = have.get(k) || 0; if (n > 0) { have.set(k, n - 1); return true; } return false; });
  }, [mn]);
  const isDup = (r, i) => (mnDup ? mnDup[i] : existing.has(`${r.date}|${r.amount}|${fold(r.memo)}`));
  const fileRef = useRef(null);
  const loadFile = async (f) => {
    if (!f) return;
    const buf = await f.arrayBuffer();
    let t = new TextDecoder('utf-8').decode(buf);
    if (t.includes('�')) t = new TextDecoder('shift_jis').decode(buf);
    setText(t);
  };
  const use = rows.filter((r, i) => !off.has(i) && !isDup(r, i));
  const save = async (close) => {
    await S.saveMany('tx', use.map((r, i) => ({ id: uid(mn ? 'mn' : 'i'), type: r.type, amount: r.amount, cat: r.cat, date: r.date, memo: r.memo, src: mn ? 'moneynote' : 'import', t: Date.now() + i })));
    close();
    app.toast(`${use.length}件を取り込みました`);
  };
  return html`<${Sheet} title="まとめて取り込む" onClose=${onClose} full dirty=${!!text.trim()}
    foot=${(close) => html`<button class="btn primary wide" disabled=${!use.length} onClick=${() => save(close)}>${use.length}件を記録する</button>`}>
    <p class="muted">今までの家計簿アプリの書き出し(CSV)や、メモ・Claudeの返事を貼り付けてください。1行に「日付・金額・カテゴリ・メモ」があれば、順番はばらばらで大丈夫です。</p>
    <textarea class="paste" rows="6" placeholder=${'例)\n2026/11/20 食費 1280 スーパー\n11/21 ランチ 980\n11/25 給料 +180000'} value=${text} onChange=${(e) => setText(e.target.value)}></textarea>
    <button class="text-btn" onClick=${() => fileRef.current.click()}>CSVファイルを選ぶ</button>
    <input ref=${fileRef} type="file" accept=".csv,.txt,text/*" hidden onChange=${(e) => loadFile(e.target.files[0])} />
    ${mn && html`<div class="note">シンプル家計簿(MoneyNote)の書き出しを見つけました。${mn.length}件のうち、記録ずみ ${mnDup.filter(Boolean).length}件・新しく入れる ${use.length}件です。</div>`}
    ${rows.length > 0 && html`<div class="import-list">
      ${(mn ? rows.map((r, i) => [r, i]).filter(([, i]) => !mnDup[i]).slice(-300) : rows.map((r, i) => [r, i])).map(([r, i]) => {
        const dup = isDup(r, i);
        return html`<label key=${i} class=${'imp-row' + (dup ? ' dup' : '')}>
          <input type="checkbox" checked=${!off.has(i) && !dup} disabled=${dup} onChange=${() => { const n = new Set(off); n.has(i) ? n.delete(i) : n.add(i); setOff(n); }} />
          <span class="d">${r.date.slice(5).replace('-', '/')}</span><span>${r.cat}</span><span class="m">${r.memo}${dup ? '(記録ずみ)' : ''}</span><b class=${'num ' + (r.type === 'in' ? 'in' : '')}>${r.type === 'in' ? '+' : ''}${yen(r.amount)}</b>
        </label>`;
      })}
    </div>`}
  </${Sheet}>`;
}
