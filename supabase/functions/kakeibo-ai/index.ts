// 家計簿(kakeibo)の AI 用 Edge Function。合言葉(x-kb-key)で守る。
//  classify : 記録の内容(本の題名・店・品名)から、ジャンル(sub)とタグを選ぶ案を返す。記録は書き換えない(保存はアプリで本人が押す)
// Gemini のキーと使えるモデルの一覧は、あさよみが毎日確かめているもの(asayomi_secret)を借りる
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-kb-key, authorization, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function authOk(req: Request) {
  const key = req.headers.get('x-kb-key') || '';
  if (key.length < 6) return false;
  const { data } = await db.from('jibun_access').select('token_hash').eq('token_hash', await sha256(key)).maybeSingle();
  return !!data;
}

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/';
const MODELS = ['gemini-flash-latest', 'gemini-2.5-flash'];
async function geminiSetup() {
  const { data } = await db.from('asayomi_secret').select('k,v').in('k', ['gemini_key', 'gemini_models']);
  const get = (k: string) => (data || []).find((r: { k: string }) => r.k === k)?.v || '';
  let models = MODELS;
  try {
    const m = JSON.parse(get('gemini_models') || '{}');
    if (Array.isArray(m.text) && m.text.length) models = [...new Set([...m.text.slice(0, 4), ...MODELS])];
  } catch { /* 決まった順で */ }
  return { key: Deno.env.get('GEMINI_API_KEY') || get('gemini_key'), models };
}

type Item = { id: string; text: string; amount?: number };
async function classify(cat: string, subs: string[], tags: Record<string, string[]>, items: Item[]) {
  const { key, models } = await geminiSetup();
  if (!key) return { error: 'AIのキーがありません' };
  const sys = [
    `あなたは家計簿の整理係です。カテゴリ「${cat}」の記録それぞれに、ジャンル(sub)を次の候補から1つ選んでください: ${subs.join(' / ')}`,
    'ジャンルのタグ候補(この中からだけ、0〜2個): ' + subs.map((s) => `${s}=[${(tags[s] || []).join(', ')}]`).join(' '),
    '本の題名(『』の中)なら、その本の内容から判断する(小説・ミステリー・ビジネス・自己啓発・教養・新書・社会・経済・哲学・思想・科学・エッセイ・雑誌・マンガ など、タグ候補にあるもの)。知らない本は題名から推し量ってよいが、まったく分からなければ tags は空。',
    'どのジャンルにも当てはまらなければ sub は空文字。候補にない言葉は作らない。',
    '答えは JSON だけ: {"results":[{"id":"...","sub":"読書","tags":["小説"]}]}',
  ].join('\n');
  const user = items.map((x) => `${x.id}\t${x.text}${x.amount ? `\t${x.amount}円` : ''}`).join('\n');
  for (const model of models) {
    const r = await fetch(`${GEMINI}models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sys }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 8192, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(60000),
    }).catch(() => null);
    if (!r) continue;
    if (!r.ok) {
      if (r.status === 401 || r.status === 403) return { error: 'AIのキーが使えませんでした' };
      continue;
    }
    // deno-lint-ignore no-explicit-any
    const j: any = await r.json().catch(() => ({}));
    // deno-lint-ignore no-explicit-any
    const raw = (j?.candidates?.[0]?.content?.parts || []).filter((p: any) => p.text && !p.thought).map((p: any) => p.text).join('');
    try {
      const out = JSON.parse(raw.replace(/^```(?:json)?|```$/g, '').trim());
      const ids = new Set(items.map((x) => x.id));
      // deno-lint-ignore no-explicit-any
      const results = (Array.isArray(out?.results) ? out.results : []).filter((x: any) => ids.has(String(x?.id)) && subs.includes(x?.sub)).map((x: any) => ({
        id: String(x.id), sub: x.sub, tags: (Array.isArray(x.tags) ? x.tags : []).filter((g: string) => (tags[x.sub] || []).includes(g)).slice(0, 2),
      }));
      return { results };
    } catch { continue; }
  }
  return { error: 'AIが混んでいます。少しあとでもう一度' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!(await authOk(req))) return json({ error: 'bad key' }, 401);
  // deno-lint-ignore no-explicit-any
  let b: any = {};
  try { b = await req.json(); } catch { /* 空 */ }
  try {
    if (b.action === 'classify') {
      const subs = (Array.isArray(b.subs) ? b.subs : []).map(String).slice(0, 40);
      const tags: Record<string, string[]> = {};
      for (const s of subs) tags[s] = (Array.isArray(b.tags?.[s]) ? b.tags[s] : []).map(String).slice(0, 40);
      const items: Item[] = (Array.isArray(b.items) ? b.items : []).slice(0, 60).map((x: Item) => ({ id: String(x.id), text: String(x.text || '').slice(0, 160), amount: +x.amount || 0 }));
      if (!subs.length || !items.length) return json({ results: [] });
      return json(await classify(String(b.cat || ''), subs, tags, items));
    }
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
