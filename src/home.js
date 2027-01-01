// 1件の記録の行(カレンダー・検索・カテゴリ画面で共通)。一覧は短く、押すと中身(写真・メモなど)が開く
import React from 'react';
import { html, useApp } from './ui.js';
import { Icon, CatIcon } from './icons.js';
import { yen, fold } from './util.js';
import { isFlash } from './motion.js';
import * as S from './store.js';

// 口座間の移動の「どこから → どこへ」。id が無い側は手元のお金
export const acctName = (id) => (id ? S.getOne(id)?.name || '口座' : '手元のお金');
export const moveLabel = (t) => `${acctName(t.fromId)} → ${acctName(t.toId)}`;

export function TxRow({ t, conf, hl = '', dated }) {
  const app = useApp();
  const sign = t.type === 'in' ? '+' : t.type === 'adj' && t.amount >= 0 ? '+' : '';
  const f = fold(hl);
  const hit = f ? (t.items || []).find((x) => fold(`${x.n} ${x.tag || ''}`).includes(f)) : null;
  const memo = t.memo && t.memo !== t.cat ? t.memo : '';
  // 品目があれば「もやし・ちくわ ほか2点」のように、買ったものを見せる
  const names = (t.items || []).map((x) => x.n).filter(Boolean);
  const bought = names.length ? names.slice(0, 2).join('・') + (names.length > 2 ? ` ほか${names.length - 2}点` : '') : '';
  // 「野菜(キャベツ・にんじん)」のように、分類とタグを並べる
  const kind = t.sub && t.tags?.length ? `${t.sub}(${t.tags.join('・')})` : t.sub || (t.tags || []).join('・');
  const line = [kind, memo || bought || t.store].filter(Boolean).join('・');
  const sub = (dated ? t.date.replace(/-/g, '/') + '・' : '') + (hit ? `${hit.n} ${yen(hit.a)}` : t.type === 'move' ? [moveLabel(t), memo].filter(Boolean).join('・') : line || (t.type === 'adj' ? '残高あわせ' : ''));
  const tap = () => {
    if (t.pending) app.edit(t);
    else app.open('detail', t.id);
  };
  const cls = 'row tx' + (isFlash(t.id) ? ' flash' : '');
  const body = html`<${React.Fragment}>
    <span class="ri"><${CatIcon} id=${t.type === 'adj' ? '残高あわせ' : t.type === 'move' ? '口座間の移動' : t.cat} conf=${conf} /></span>
    <span class="rm"><span class="rt">${t.type === 'move' ? '口座間の移動' : t.cat}${t.pending && html`<em class="tag warn">未確定</em>`}${t.photos?.length ? html`<${Icon} k="image" size="13" />` : null}</span>
      ${sub && html`<small>${sub}</small>`}</span>
    <b class=${'num ' + (t.type === 'in' ? 'in' : t.type === 'inv' ? 'inv' : '')}>${sign}${yen(t.amount)}</b>
  </${React.Fragment}>`;
  // 残高あわせは開く中身がないので、ただの行(›なし)
  if (t.type === 'adj') return html`<div class=${cls}>${body}</div>`;
  return html`<button class=${cls} onClick=${tap}>${body}<span class="chev">›</span></button>`;
}
