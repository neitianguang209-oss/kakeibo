// ジャンル(細分類 sub)とタグ: 推し量り・まとめて振り分ける画面・候補を整える窓
// 記録を勝手に書き換えない。振り分けは、本人が画面で確かめて「保存」を押したときだけ
import React, { useState, useMemo } from 'react';
import { html, Sheet, Empty, PageHead, useApp } from './ui.js';
import { CatIcon } from './icons.js';
import * as S from './store.js';
import { fn, getKey } from './api.js';
import { txs, getConf } from './calc.js';
import { catList, subsOf, tagsOf, tagKey, fold, yen, md, vibrate, catInfo } from './util.js';

// ---- ことばからジャンルを推し量る(過去に同じ内容で付けたジャンルが一番。なければ決まりごと)
const RULES = [
  ['*', /『|』|文庫|新書|単行本|書籍|小説|古本|ブックオフ|紀伊國屋|丸善|ジュンク堂|蔦屋書店|kindle/i, '読書'],
  ['*', /マンガ|漫画|コミック/, 'マンガ'],
  ['食費', /スタバ|スターバックス|ドトール|タリーズ|コメダ|星乃珈琲|カフェ|珈琲|コーヒー/, 'カフェ'],
  ['食費', /学食/, '学食'],
  ['食費', /ランチ|ディナー|夕食|昼食|定食|ラーメン|居酒屋|焼肉|寿司|マック|マクドナルド|すき家|松屋|吉野家|サイゼ|ガスト|麻辣|外食|伝票/, '外食'],
  ['食費', /お菓子|おやつ|チョコ|クッキー|ケーキ|アイス|シフォン|クレープ|大福|よもぎ|焼き芋/, 'お菓子'],
  ['食費', /弁当|惣菜|おにぎり|サンド|デリ|DELI/i, '惣菜・弁当'],
  ['食費', /お茶|ジュース|コーラ|水 |飲料|ドリンク/, '飲み物'],
  ['食費', /ビール|酒|ワイン|チューハイ|ハイボール/, 'お酒'],
  ['食費', /キャベツ|にんじん|玉ねぎ|もやし|トマト|ねぎ|きのこ|レタス|野菜/, '野菜'],
  ['光熱費', /電気/, '電気'],
  ['光熱費', /ガス/, 'ガス'],
  ['光熱費', /水道/, '水道'],
  ['光熱費', /家賃|管理費/, '家賃'],
  ['交通費', /定期/, '定期'],
  ['交通費', /タクシー/, 'タクシー'],
  ['交通費', /新幹線|飛行機|航空|高速バス/, '新幹線・飛行機'],
  ['交通費', /電車|バス|チャージ|suica|pasmo|ic/i, '電車・バス'],
  ['美容', /美容院|美容室|ヘアサロン|カット|カラー/, '美容院'],
  ['美容', /ネイル/, 'ネイル'],
  ['美容', /化粧水|乳液|美容液|パック|マスク|シカ|cica|日焼け止め|洗顔|スキンケア/i, 'スキンケア'],
  ['美容', /リップ|ファンデ|アイシャドウ|マスカラ|コスメ|チーク/, 'コスメ'],
  ['美容', /シャンプー|コンディショナー|トリートメント|ヘア/, 'ヘアケア'],
  ['医療費', /歯/, '歯医者'],
  ['医療費', /病院|クリニック|診察|皮膚科|内科|眼科/, '病院'],
  ['医療費', /薬|ビオフェルミン|ドラッグ|ロキソニン|目薬/, '薬'],
  ['日用品', /シャンプー|コンディショナー|ボディソープ|歯みがき|歯ブラシ|コットン|綿棒/, '衛生用品'],
  ['日用品', /洗剤|柔軟剤|スポンジ|掃除|洗濯/, '掃除・洗濯'],
  ['日用品', /ティッシュ|トイレットペーパー|ゴミ袋|ラップ|電池|封筒/, '消耗品'],
  ['遊び', /ライブ|コンサート|フェス/, 'ライブ'],
  ['遊び', /飲み会|打ち上げ/, '飲み会'],
  ['遊び', /映画/, '映画'],
  ['遊び', /カラオケ/, 'カラオケ'],
  ['遊び', /旅行|ホテル|旅館|宿/, '旅行'],
  ['遊び', /プレゼント|誕プレ|誕生日|お祝い/, 'プレゼント'],
  ['趣味', /ボイトレ|ボーカル/, 'ボイトレ'],
  ['趣味', /グッズ|推し/, '推し活'],
  ['趣味', /カメラ|レンズ|フィルム|現像/, 'カメラ'],
  ['サブスク', /spotify|apple ?music|music/i, '音楽'],
  ['サブスク', /netflix|prime|hulu|disney|u-next|youtube/i, '動画'],
  ['サブスク', /chatgpt|claude|gemini|notion|アプリ|ai/i, 'AI・アプリ'],
  ['サブスク', /icloud|google one|dropbox|ドライブ/i, 'クラウド'],
  ['その他', /携帯|スマホ代|通信|wifi|ahamo|povo|linemo/i, '通信'],
  ['その他', /手数料|送金/, '手数料'],
];
const textOf = (t) => `${t.memo || ''} ${t.store || ''} ${(t.items || []).map((x) => x.n).join(' ')}`.normalize('NFKC');
const hKey = (cat, memo) => `${cat}|${fold(memo)}`;
// 過去に付けたジャンル(同じカテゴリ・同じ内容)
export function subHistory(list) {
  const m = new Map();
  for (const t of [...list].reverse()) if (t.sub && t.memo) m.set(hKey(t.cat, t.memo), { sub: t.sub, tags: t.tags || [] });
  return m;
}
export function guessSub(t, hist, conf) {
  if (!t.cat) return null;
  const subs = subsOf(t.cat, conf);
  if (!subs.length) return null;
  const h = t.memo && hist?.get(hKey(t.cat, t.memo));
  if (h && subs.includes(h.sub)) return { sub: h.sub, tags: h.tags, why: '前と同じ' };
  const tx = textOf(t);
  if (!tx.trim()) return null;
  for (const [c, re, sub] of RULES) if ((c === '*' || c === t.cat) && subs.includes(sub) && re.test(tx)) return { sub, tags: [], why: 'ことばから' };
  return null;
}

// ---- まとめて振り分ける(ジャンルが付いていない記録)
const BATCH = 40;
export function SortPage({ initialCat }) {
  const app = useApp();
  const conf = getConf();
  const all = txs();
  const [onlyEmpty, setOnlyEmpty] = useState(true);
  const pool = useMemo(() => all.filter((t) => (t.type === 'out' || t.type === 'in') && !t.rec && subsOf(t.cat, conf).length && (onlyEmpty ? !t.sub : !t.sub || !(t.tags || []).length)), [S.getVersion(), onlyEmpty]);
  const counts = useMemo(() => { const m = new Map(); for (const t of pool) m.set(t.cat, (m.get(t.cat) || 0) + 1); return m; }, [pool]);
  const cats = [...catList('out', conf), ...catList('in', conf)].map((c) => c.id).filter((c) => counts.get(c)).sort((a, b) => counts.get(b) - counts.get(a));
  const [cat, setCat] = useState(initialCat || '');
  const useCat = counts.get(cat) ? cat : cats[0] || '';
  const rows = pool.filter((t) => t.cat === useCat);
  const hist = useMemo(() => subHistory(all), [S.getVersion()]);
  const [edits, setEdits] = useState({}); // id -> {sub, tags, ai?}
  const [limit, setLimit] = useState(60);
  const [busy, setBusy] = useState(false);
  const subs = subsOf(useCat, conf);
  // 決まりごと・前と同じ の案は、最初から入れておく(保存するまで記録は変わらない)
  const guess = useMemo(() => {
    const m = {};
    for (const t of rows) { const g = !t.sub && guessSub(t, hist, conf); if (g) m[t.id] = { sub: g.sub, tags: g.tags || [], why: g.why }; }
    return m;
  }, [useCat, pool, hist]);
  const valOf = (t) => edits[t.id] || guess[t.id] || { sub: t.sub || '', tags: t.tags || [] };
  const changed = rows.filter((t) => { const v = valOf(t); return (v.sub || '') !== (t.sub || '') || (v.tags || []).join() !== (t.tags || []).join(); });
  const setOne = (t, patch) => { vibrate(5); setEdits((e) => ({ ...e, [t.id]: { ...valOf(t), ...patch, why: '' } })); };
  const save = async () => {
    const list = changed.map((t) => { const v = valOf(t); const r = { ...t, sub: v.sub }; if (!v.sub) delete r.sub; if (v.sub && v.tags?.length) r.tags = v.tags; else delete r.tags; return r; });
    if (!list.length) return;
    await S.saveMany('tx', list);
    setEdits({});
    app.toast(`${list.length}件にジャンルを付けました`);
  };
  const askAi = async () => {
    if (!getKey()) return app.toast('AIを使うには、左上のメニュー → 設定で合言葉を入れてください');
    const target = rows.slice(0, limit).filter((t) => !edits[t.id]?.ai).slice(0, BATCH);
    if (!target.length) return;
    setBusy(true);
    try {
      const tags = Object.fromEntries(subs.map((s) => [s, tagsOf(useCat, s, conf)]));
      const r = await fn('classify', { cat: useCat, subs, tags, items: target.map((t) => ({ id: t.id, text: textOf(t).slice(0, 120), amount: t.amount })) }, 90000, 'kakeibo-ai');
      if (r.error) throw new Error(r.error);
      const next = { ...edits };
      let n = 0;
      for (const x of r.results || []) {
        const t = target.find((y) => y.id === x.id);
        if (!t || !subs.includes(x.sub)) continue;
        next[t.id] = { sub: x.sub, tags: (x.tags || []).filter((g) => tagsOf(useCat, x.sub, conf).includes(g)), why: 'AIの案', ai: true };
        n++;
      }
      setEdits(next);
      app.toast(n ? `AIが ${n}件の案を出しました。確かめて保存してください` : 'AIの案はありませんでした');
    } catch (e) {
      app.toast(e.message || 'AIに聞けませんでした');
    } finally {
      setBusy(false);
    }
  };
  return html`<div class="page sortpage">
    <${PageHead} title="ジャンルを振り分ける" />
    <p class="muted">ジャンルが付いていない記録に、まとめて付けます。<b>案</b>は前と同じ内容・ことばから自動で入れたもの。押して変えられます。下の「保存」を押すまで、記録は変わりません。</p>
    <div class="row-chips">
      <button class=${'chip small' + (onlyEmpty ? ' on' : '')} onClick=${() => setOnlyEmpty(true)}>ジャンルなし</button>
      <button class=${'chip small' + (!onlyEmpty ? ' on' : '')} onClick=${() => setOnlyEmpty(false)}>タグもなし</button>
    </div>
    ${cats.length ? html`<${React.Fragment}>
      <div class="row-chips">${cats.map((c) => html`<button key=${c} class=${'chip' + (c === useCat ? ' on' : '')} onClick=${() => { setCat(c); setLimit(60); }}>${c}<small class="cnt">${counts.get(c)}</small></button>`)}</div>
      <div class="sort-tools">
        <span class="muted-s">${useCat} ${rows.length}件・案 ${Object.keys(guess).length + Object.values(edits).filter((e) => e.ai).length}件</span>
        <button class="btn small" disabled=${busy} onClick=${askAi}>${busy ? 'AIが考え中…' : `AIに案を出してもらう(${Math.min(BATCH, rows.length)}件)`}</button>
      </div>
      <div class="sec flush">${rows.slice(0, limit).map((t) => {
        const v = valOf(t);
        const why = (edits[t.id] || guess[t.id])?.why;
        const tagList = v.sub ? [...new Set([...tagsOf(useCat, v.sub, conf), ...(v.tags || [])])] : [];
        return html`<div key=${t.id} class="sort-row">
          <div class="sr-h"><span class="sr-m">${t.memo || t.store || '(内容なし)'}</span><span class="sr-r"><small>${md(t.date)}</small><b class="num">${yen(t.amount)}</b></span></div>
          <div class="row-chips wrap">${subs.map((s) => html`<button key=${s} class=${'chip small' + (v.sub === s ? ' on' : '') + (v.sub === s && why ? ' guess' : '')} onClick=${() => setOne(t, { sub: v.sub === s ? '' : s, tags: [] })}>${s}</button>`)}
            ${why && v.sub && html`<em class="why">${why}</em>`}</div>
          ${tagList.length > 0 && html`<div class="row-chips wrap tagline">${tagList.map((g) => html`<button key=${g} class=${'chip tiny' + ((v.tags || []).includes(g) ? ' on' : '')} onClick=${() => setOne(t, { tags: (v.tags || []).includes(g) ? v.tags.filter((x) => x !== g) : [...(v.tags || []), g] })}>${g}</button>`)}</div>`}
        </div>`;
      })}</div>
      ${rows.length > limit && html`<button class="text-btn" onClick=${() => setLimit(limit + 60)}>もっと見る(あと${rows.length - limit}件)</button>`}
      <div class="sticky-foot"><button class="btn primary wide" disabled=${!changed.length} onClick=${save}>${changed.length ? `${changed.length}件を保存する` : '変えた記録はまだありません'}</button></div>`
    : html`<${Empty} title="振り分ける記録はありません" body="ジャンルが付いていない記録が、ここに出ます。" />`}
    <div class="bottom-space"></div>
  </div>`;
}

// ---- ジャンルとタグの候補を整える(足す・並べ替え・外す。外しても記録は消えない)
export function GenreSheet({ onClose, initialCat }) {
  const conf = getConf();
  const cats = [...catList('out', conf), ...catList('in', conf)];
  const [cat, setCat] = useState(initialCat || cats[0].id);
  const [open, setOpen] = useState(null);
  const [v, setV] = useState('');
  const [tv, setTv] = useState('');
  const subs = subsOf(cat, conf);
  const putSubs = (next) => S.setConf({ subs2: { ...(getConf().subs2 || {}), [cat]: next } });
  const putTags = (sub, next) => S.setConf({ tagsets: { ...(getConf().tagsets || {}), [tagKey(cat, sub)]: next } });
  const move = (i, d) => { const n = [...subs]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; putSubs(n); };
  const addSub = () => { const n = v.trim().slice(0, 16); if (n && !subs.includes(n)) putSubs([...subs, n]); setV(''); };
  const addTag = (sub) => { const n = tv.trim().replace(/^#/, '').slice(0, 16); const l = tagsOf(cat, sub, getConf()); if (n && !l.includes(n)) putTags(sub, [...l, n]); setTv(''); };
  return html`<${Sheet} title="ジャンルとタグを整える" onClose=${onClose} full>
    <p class="muted small">カテゴリの中を「ジャンル」で分け、ジャンルの中を「タグ」で分けます(例: 趣味 → 読書 → 小説)。外しても、今までの記録はそのままです。</p>
    <div class="row-chips">${cats.map((c) => html`<button key=${c.id} class=${'chip small' + (c.id === cat ? ' on' : '')} onClick=${() => { setCat(c.id); setOpen(null); }}>${c.id}</button>`)}</div>
    <div class="sec flush genre-list">
      ${subs.map((s, i) => {
        const tags = tagsOf(cat, s, conf);
        return html`<div key=${s} class="g-item">
          <div class="g-row">
            <button class="g-name" onClick=${() => setOpen(open === s ? null : s)} aria-expanded=${open === s}><${CatIcon} id=${cat} conf=${conf} size="18" /><span>${s}</span><small>タグ ${tags.length}</small></button>
            <button class="g-btn" aria-label=${`${s}を上へ`} onClick=${() => move(i, -1)} disabled=${i === 0}>↑</button>
            <button class="g-btn" aria-label=${`${s}を下へ`} onClick=${() => move(i, 1)} disabled=${i === subs.length - 1}>↓</button>
            <button class="g-btn del" aria-label=${`${s}を候補から外す`} onClick=${() => putSubs(subs.filter((x) => x !== s))}>✕</button>
          </div>
          ${open === s && html`<div class="g-tags">
            <div class="row-chips wrap">${tags.map((g) => html`<button key=${g} class="chip small del" aria-label=${`${g}を外す`} onClick=${() => putTags(s, tags.filter((x) => x !== g))}>${g} ✕</button>`)}</div>
            <div class="inline"><input value=${tv} maxLength="16" placeholder=${`${s}のタグを足す(例: 小説)`} onChange=${(e) => setTv(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && !e.isComposing && addTag(s)} /><button class="btn small" onClick=${() => addTag(s)}>足す</button></div>
          </div>`}
        </div>`;
      })}
    </div>
    <div class="inline"><input value=${v} maxLength="16" placeholder=${`${cat}のジャンルを足す`} onChange=${(e) => setV(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && !e.isComposing && addSub()} /><button class="btn small primary" onClick=${addSub}>足す</button></div>
    <p class="fine">色: ${html`<i class="dot" style=${{ background: catInfo(cat, conf).color }}></i>`} ${cat}</p>
  </${Sheet}>`;
}
