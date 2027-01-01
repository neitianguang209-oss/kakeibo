// グラフの点に付けるメモ(「この時何があったか」)。kind = note: { date, text, scope }
// scope: total(総資産・月末の残高) / stock(個別株のまとめ) / fund(積立・投信のまとめ) / sym:<銘柄コード>(1銘柄)
import React, { useState } from 'react';
import { html, useApp, Sheet, Field, useDirty } from './ui.js';
import { today, uid, parseD, ymd, md } from './util.js';
import * as S from './store.js';

export const notesOf = (scopes) => S.all('note').filter((n) => scopes.includes(n.scope) && n.date && n.text).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

// グラフの点の番号に合わせる(いちばん近い点)。グラフの期間の外のメモは出さない
export function noteMarks(xs, notes) {
  if (!xs.length) return [];
  const n = xs.length;
  const step = n > 1 ? (xs[n - 1] - xs[0]) / (n - 1) : 864e5;
  const out = [];
  for (const m of notes) {
    const t = parseD(m.date).getTime();
    if (t < xs[0] - step / 2 || t > xs[n - 1] + step) continue;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(xs[i] - t) < Math.abs(xs[best] - t)) best = i;
    out.push({ i: best, text: `${md(m.date)} ${m.text}`, id: m.id });
  }
  return out;
}

// グラフの下: 「＋ この日にメモ」と、期間内のメモの一覧
export function NoteBar({ xs, notes, scope, picked, labelOf }) {
  const app = useApp();
  const [all, setAll] = useState(false);
  const date = picked != null && xs[picked] ? (ymd(new Date(xs[picked])) > today() ? today() : ymd(new Date(xs[picked]))) : today();
  const inRange = xs.length ? notes.filter((m) => parseD(m.date).getTime() >= xs[0] - 864e5 * 31) : [];
  const shown = [...inRange].reverse();
  const list = all ? shown : shown.slice(0, 4);
  return html`<div class="notes">
    <div class="notes-bar"><span class="fine" style=${{ margin: 0 }}>${picked != null ? '選んだ日' : ''}</span>
      <button class="text-btn" onClick=${() => app.open('note', { date, scope })}>＋ ${md(date)}にメモ</button></div>
    ${list.map((m) => html`<button key=${m.id} class="note-row" onClick=${() => app.open('note', m)}><span class="nd">${m.date.slice(0, 4)}/${md(m.date)}</span><span class="nt">${m.text}</span>${labelOf && m.scope !== scope && html`<span class="ns">${labelOf(m.scope)}</span>`}<span class="chev">›</span></button>`)}
    ${shown.length > 4 && html`<button class="text-btn" onClick=${() => setAll(!all)}>${all ? '4件だけ表示' : `メモを全部表示(${shown.length}件)`}</button>`}
  </div>`;
}

export function NoteSheet({ note, onClose }) {
  const app = useApp();
  const editing = !!note?.id;
  const [date, setDate] = useState(note?.date || today());
  const [text, setText] = useState(note?.text || '');
  const save = async (close) => {
    if (!text.trim() || !date) return app.toast('日付とメモを入れてください');
    await S.save('note', { ...(note || {}), id: note?.id || uid('nt'), date, text: text.trim(), scope: note?.scope || 'total' });
    close();
    app.toast('メモを保存しました');
  };
  const del = async (close) => {
    if (!(await app.ask({ title: 'このメモを消しますか?', body: note.text, ok: 'このメモを消す', danger: true }))) return;
    await S.remove(note.id);
    close();
    app.toast('メモを消しました', () => S.restore(note.id));
  };
  return html`<${Sheet} title=${editing ? 'メモを直す' : 'グラフにメモを追加'} onClose=${onClose} dirty=${useDirty([date, text])}
    foot=${(close) => html`${editing && html`<button class="btn ghost danger" onClick=${() => del(close)}>メモを消す</button>`}<button class="btn primary wide" onClick=${() => save(close)}>メモを保存する</button>`}>
    <div class="form">
      <${Field} label="日付"><input type="date" value=${date} max=${today()} onChange=${(e) => setDate(e.target.value)} /></${Field}>
      <${Field} label="何があったか" hint="グラフのこの日に印が付きます"><textarea rows="3" maxLength="200" value=${text} onChange=${(e) => setText(e.target.value)} placeholder="例: 決算で急落・ボーナスで買い増し・米国の利下げ" /></${Field}>
    </div>
  </${Sheet}>`;
}
