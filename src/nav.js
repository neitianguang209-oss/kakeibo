// 画面の行き来と「戻る」。窓(モーダル)が開いているときの「戻る」は、画面ではなく窓を閉じる
import { transition } from './motion.js';

export const route = () => location.hash.replace(/^#\/?/, '') || 'input';
const stack = [route()]; // この起動で通ってきた画面
const scrolls = new Map(); // 画面ごとの送った位置(戻ったときに元の場所へ)
let pending = null; // 自分で進むとき: { kind, el }
try { history.scrollRestoration = 'manual'; } catch { /* なし */ }

// 進む。kind は動き(in=寄る など)、el は押したもの
export function go(p, kind, el) {
  if (p === route()) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  scrolls.set(route(), window.scrollY);
  pending = { kind, el };
  // 窓のための1段が残っていたら、それと入れかえる(「戻る」が1回余らないように)
  if (history.state?.kb) location.replace('#/' + p);
  else location.hash = '#/' + p;
}
// 上の段へ戻る(パンくず)。通ってきた画面なら、履歴をそこまで戻す
export function upTo(p) {
  const at = stack.lastIndexOf(p, stack.length - 2);
  if (at >= 0 && stack.length > 1 && !history.state?.kb) history.go(at - (stack.length - 1));
  else { scrolls.delete(p); go(p, 'out'); }
}
export function back(fallback) {
  if (stack.length > 1) history.back();
  else go(fallback || 'records', 'out');
}

// 同じ画面の中の切りかえ(資産の見方など)。履歴は増やさず、場所だけ書きかえる
let put = null;
export function replace(p, kind, el) {
  history.replaceState(history.state, '', '#/' + p);
  stack[stack.length - 1] = p;
  transition(kind, () => put?.(p), el);
}

let uaMoved = false; // 端の「戻る」は端末が動かすので、こちらは重ねて動かさない
export function listen(setRoute) {
  put = setRoute;
  const f = () => {
    const r = route();
    if (r === stack[stack.length - 1]) { pending = null; return; }
    const mine = pending;
    pending = null;
    let kind = mine?.kind, top = 0;
    if (mine) stack.push(r);
    else {
      const at = stack.lastIndexOf(r, stack.length - 2);
      if (at >= 0) stack.length = at + 1; else stack.push(r);
      kind = uaMoved ? null : at >= 0 ? 'out' : null;
      top = scrolls.get(r) || 0;
    }
    if (mine && mine.kind === 'out') top = 0;
    uaMoved = false;
    transition(kind, () => { setRoute(r); window.scrollTo(0, 0); }, mine?.el);
    if (top) { const to = () => window.scrollTo(0, top); requestAnimationFrame(to); setTimeout(to, 60); setTimeout(to, 200); }
  };
  const pop = (e) => { uaMoved = !!e.hasUAVisualTransition; };
  window.addEventListener('popstate', pop);
  window.addEventListener('hashchange', f);
  return () => { window.removeEventListener('hashchange', f); window.removeEventListener('popstate', pop); };
}

// ---- 開いている窓。いちばん上の1つだけが「戻る」と Esc を受ける
const layers = [];
let tidy = 0;
const mark = () => { if (!history.state?.kb) history.pushState({ kb: 1 }, ''); };
export function openLayer(tryClose) {
  const l = { tryClose };
  layers.push(l);
  mark();
  return () => {
    const i = layers.indexOf(l);
    if (i >= 0) layers.splice(i, 1);
    // 窓を差しかえることがあるので、少し待ってから1段を片づける
    // (2枚が同時に閉じても、戻すのは1回だけ)
    clearTimeout(tidy);
    tidy = setTimeout(() => { if (!layers.length && history.state?.kb) history.back(); }, 80);
  };
}
window.addEventListener('popstate', () => {
  if (!layers.length || history.state?.kb) return;
  layers[layers.length - 1].tryClose();
  // 書きかけなどで閉じなかった・まだ下に窓がある → 「戻る」をもう1回受けられるようにする
  setTimeout(() => { if (layers.length) mark(); }, 260);
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && layers.length) { e.preventDefault(); layers[layers.length - 1].tryClose(); }
});
