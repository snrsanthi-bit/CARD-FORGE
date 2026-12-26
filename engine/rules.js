// ルールの定義：色、動詞、コスト、命名規則。DOMにも対戦の状態にも触れない。

export const COL = { 1: '山札破壊', 2: '墓地破壊', 3: '手札補充' };
export const CJ = { 1: '赤', 2: '紫', 3: '青' };
export const HEX = { 1: '#D8433B', 2: '#8450C6', 3: '#2A7AD6' };
export const TRIGGER_HEX = '#1B8A7A'; // 誘発の目印の色（場の色ではない）
// 場のカードが出せる色
export const COLORS = [1, 2, 3];
// 誘発：攻撃カードに付けるキーワード。相手のターン中に、相手の効果で引かされたとき、その場でコスト0で使える（任意）。
// 場の色の条件はない。中のテキストは場に色がある分だけ発動する。自分で使うときはコスト+1

// コストの数値。UIの「コストの数値」から書き換えられる（Object.assignで中身を更新する）
export const DEF_CFG = { addText: 1, step: 1, anySel: 1, lockLong: 1, addColor: 1, resist: 1, trigger: 2, fieldDisc: 1, decay: true, trigHalf: true };
export const cfg = { ...DEF_CFG };
export function setCfg(c) {
  const o = { ...DEF_CFG };
  for (const k in o) {
    if (c && typeof c[k] === typeof o[k] && (typeof o[k] !== 'number' || isFinite(c[k]))) o[k] = c[k];
  }
  Object.assign(cfg, o);
  return cfg;
}

// 動詞。colors は発動に必要な色、count/sel/period は付けられる修飾
export const VERBS = {
  mill:   { name: '削る',           colors: [1],    count: 1, d: t => `相手の山札の上から${t.n}枚を墓地へ` },
  gexile: { name: '除外する',       colors: [2],    count: 1, sel: 1, d: t => `相手の墓地から${t.sel === 'any' ? '選んだ' : '最も新しい'}${t.n}枚を除外` },
  bexile: { name: '山札の下を除外', colors: [2],    count: 1, d: t => `相手の山札の下から${t.n}枚を除外` },
  draw:   { name: '引く',           colors: [3],    count: 1, d: t => `自分の山札から${t.n}枚引く` },
  recycle:{ name: '戻す',           colors: [3],    count: 1, sel: 1, d: t => `自分の墓地から${t.sel === 'any' ? '選んだ' : '古い順に'}${t.n}枚を山札の下へ` },
  force:  { name: '引かせる',       colors: [3],    count: 1, d: t => `相手に山札から${t.n}枚引かせる` },
  lock:   { name: '止める',         colors: [1, 3], period: 1, d: t => `相手の場の1枚を${t.period === 'long' ? '相手の次のターン終了まで' : 'このターンの間'}止める` },
  hdisc:  { name: '捨てさせる',     colors: [1, 2], count: 1, d: t => `相手の手札からランダムに${t.n}枚を墓地へ` },
  hexile: { name: '除外させる',     colors: [2, 3], count: 1, d: t => `相手が選んだ手札${t.n}枚を除外` },
};

// ---- コスト（＝手札から墓地へ送る枚数。無編集なら0） ----
export const tReq = t => VERBS[t.v].colors;
export function tUp(t) {
  const v = VERBS[t.v];
  let s = 0;
  if (v.count) s += ((t.n || 1) - 1) * cfg.step;
  if (v.sel && t.sel === 'any') s += cfg.anySel;
  if (v.period && t.period === 'long') s += cfg.lockLong;
  return s;
}
export const tCost = t => tUp(t);
// idx：発動するテキストの番号。2つ目からはテキスト追加分もかかる
// 場のカードの色：基本の1色＋足した色。場にある間、全部の色を同時に出す
export const fieldColors = c => [...new Set([c.color, ...(c.adds || [])])].filter(k => COLORS.includes(k));
// 誘発はテキストごとに付ける。自分で使うときは、発動する誘発テキスト1つにつき+2。誘発で使うときは0
// 場のカード：色を1色足すごとに+1（コストを払って1枚で済ませるか、タダで2枚置くかの選択）
export const costOf = (c, idx) => c.type === 'field'
  ? (fieldColors(c).length - 1) * cfg.addColor + (c.resist ? cfg.resist : 0)
  : idx.reduce((a, i) => a + tCost(c.texts[i]), 0) + Math.max(0, idx.length - 1) * cfg.addText + idx.filter(i => c.texts[i].trig).length * cfg.trigger;
export const cCost = c => costOf(c, (c.texts || []).map((_, i) => i));

// ---- 命名規則 ----
// 攻撃カード：テキストごとに「枚数＋選び＋長＋動詞の名詞形」を「・」でつなぐ
// 場のカード：「（堅牢な）赤／紫／青の場」。色を足したら「赤青の場」のように並べる
export const NW = { mill: '削り', gexile: '墓掃き', bexile: '底抜き', draw: '補給', recycle: '再生', force: '押し付け', lock: '封じ', hdisc: '払い落とし', hexile: '剥ぎ取り' };
const NN = { 2: '二連', 3: '三連', 4: '四連' };
export function autoName(c) {
  if (c.type === 'field') return (c.resist ? '堅牢な' : '') + fieldColors(c).map(k => CJ[k]).join('') + 'の場';
  return (c.trigger ? '誘発・' : '') + (c.texts || []).map(t => {
    const V = VERBS[t.v];
    return (V.count && NN[t.n] || '') + (V.sel && t.sel === 'any' ? '選び' : '') + (V.period && t.period === 'long' ? '長' : '') + NW[t.v];
  }).join('・') || '白紙';
}
export const sync = c => { if (c && c.type === 'atk') c.trigger = (c.texts || []).some(t => t.trig); if (c && c.auto) c.name = autoName(c); return c; };

// ---- デッキ ----
export const DECK_SIZE = 20;
// 対戦に使えないデッキなら理由を返す（使えるなら null）
export const deckProblem = cards => cards.length !== DECK_SIZE ? `${cards.length}枚です（${DECK_SIZE}枚ちょうどにしてください）` : null;

// ---- カードを作る ----
export const T = (v, n = 1, o = {}) => ({ v, n, sel: o.sel || 'new', period: o.period || 'short' });
export const F = (color, o = {}) => sync({ type: 'field', name: o.name || '', auto: !o.name, color, adds: (o.adds || []).filter(k => k !== color), resist: !!o.resist, texts: [] });
export const A = (name, ...texts) => sync({ type: 'atk', name: name || '', auto: !name, color: 1, adds: [], resist: false, trigger: false, texts });
// 誘発付きのカード
// 誘発付き：渡したテキスト全部に誘発を付ける。一部だけなら T(...) に { trig: true } を付けたものを A に渡す
export const AT = (name, ...texts) => A(name, ...texts.map(t => ({ ...t, trig: true })));

// 外から来たカード（JSON読み込みなど）を正しい形に直す
export function normalizeCard(c) {
  c = { ...c };
  c.type = c.type === 'field' ? 'field' : 'atk';
  // 誘発はテキストごと。旧形式（カードに誘発）は、全テキストに誘発が付いたものとして読む
  const anyTrig = (c.texts || []).some(t => t && t.trig), oldTrig = c.type !== 'field' && !anyTrig && !!c.trigger;
  c.texts = (c.texts || []).filter(t => t && VERBS[t.v]).map(t => ({ ...T(t.v, Math.min(4, Math.max(1, +t.n || 1)), t), ...((anyTrig ? t.trig : oldTrig) ? { trig: true } : {}) }));
  if (c.type === 'atk' && !c.texts.length) c.texts = [T('mill')];
  c.color = COLORS.includes(+c.color) ? +c.color : 1;
  // 旧形式の「何色としても使える」は、残りの色を全部足したものとして読み込む
  c.adds = c.rainbow ? COLORS.filter(k => k !== c.color) : (Array.isArray(c.adds) ? c.adds.map(Number).filter(k => COLORS.includes(k) && k !== c.color) : []);
  delete c.rainbow;
  c.resist = !!c.resist;
  if (c.type === 'atk') c.trigger = c.texts.some(t => t.trig); else delete c.trigger;
  c.auto = !!c.auto;
  c.name = String(c.name || '').slice(0, 30);
  if (!c.name) c.auto = true;
  delete c.uid;
  return sync(c);
}
