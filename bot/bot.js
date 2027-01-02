// 単純なbot。engine にだけ依存する。
// 方針：山札を減らす効果（勝ち筋）を優先し、払えるコストの範囲で一番得なテキストの組み合わせを撃つ。
// ドローはターン開始時に自動で行われる。
import { cCost, costOf, fieldColors, trigPayOf, isRefl, amount } from '../engine/rules.js';
import { me, opp, avail, fxOn, fireIdx, trigIdx, costP, endTurn, tryPlay, chooseTexts, confirmPick, useTrigger, useReflect, useBlock, reflIdx, reflCost } from '../engine/game.js';

// テキスト1つの価値
export function textVal(t, p, o, hand = p.hand.length) { // hand：払ったあとの手札（潤沢の枚数を数えるため）
  const n = amount(t, hand);
  switch (t.v) {
    case 'mill': case 'bexile': return Math.min(n, o.deck.length) * 3;
    case 'force': return Math.min(n, o.deck.length) * 2.2;
    case 'gexile': return Math.min(n, o.grave.length) * 1.2;
    case 'hdisc': return Math.min(n, o.hand.length) * 1.6;
    case 'hexile': return Math.min(n, o.hand.length) * 2;
    case 'lock': return o.field.some(f => !f.card.resist && !f.lock) ? (t.period === 'long' ? 3 : 1.2) : 0;
    case 'back': return Math.min(n, p.exile.length) * 1.6; // 引くと違い、山札が減らない
    case 'draw': return p.deck.length > n + 2 ? n * 1.2 : -50;
  }
  return 0;
}
const deckDmg = (t, o, hand) => ['mill', 'bexile', 'force'].includes(t.v) ? Math.min(amount(t, hand), o.deck.length) : 0;

// 発動するテキストの組み合わせを全部試して、一番良いものを返す（free：誘発で使う。1テキストだけで、コストは枚数で決まる）
export function planCard(p, o, c, z, free = false) {
  const hand = p.hand.length - (z === 'hand' ? 1 : 0), fi = free ? trigIdx(p, c, hand) : fireIdx(p, c); if (!fi.length) return null; // 誘発で使うときは誘発テキストだけ
  let best = null;
  for (let m = 1; m < (1 << fi.length); m++) {
    const S = fi.filter((_, k) => m >> k & 1), cost = free ? trigPayOf(c.texts[S[0]]) : costP(p, c, S);
    if (free && S.length > 1) continue; // 誘発で使うときは1テキストだけ
    if (cost > hand) continue;
    let v = S.reduce((a, i) => a + textVal(c.texts[i], p, o, hand - cost), 0);
    // 戻す：動かす枚数ぶん、除外から山札の下へ。山札はライフなので、1枚削るのに近い価値がある
    const lim = { mill: o.deck.length, bexile: o.deck.length, force: o.deck.length, draw: p.deck.length, gexile: o.grave.length, hdisc: o.hand.length, hexile: o.hand.length, back: p.exile.length };
    const mv = S.filter(i => c.texts[i].ret).reduce((a, i) => a + Math.min(c.texts[i].n || 1, lim[c.texts[i].v] || 0), 0);
    if (mv) v += Math.min(mv, p.exile.length) * 2.5;
    if (S.reduce((a, i) => a + deckDmg(c.texts[i], o, hand - cost), 0) >= o.deck.length) v += 100; // とどめ
    const score = v - cost * 1.5 - (z === 'hand' ? (p.thrift ? 3 : 0.8) : 0);
    if (!best || score > best.score) best = { S, score, cost };
  }
  return best;
}

// 手放しても惜しくない順の目安（小さいほど手放してよい）
export function keepVal(p, c) {
  if (c.type === 'field') {
    if (c.fx && !fxOn(p, c.fx, c.color)) return c.fx === 'abil' || c.fx === 'guard' ? 4.5 : 3.5; // まだ働いていない効果は惜しい
    const [cnt] = avail(p), ks = fieldColors(c);
    if (ks.length > 1) return 2 + ks.length; // 複数色の場は手放したくない
    return cnt[c.color] >= 2 ? 0.5 : cnt[c.color] === 1 ? 1.5 : 3;
  }
  if (isRefl(c)) return 3.5; // 相手の番まで持っておく
  return 2 + (c.texts || []).length + (c.trigger ? 1 : 0);
}

// 次の自分のターンに場のカードを置いた後の自分。誘発を待つかどうかの比較に使う
function afterFields(P) {
  const fs = [...P.hand, ...P.grave].filter(c => c.type === 'field' && cCost(c) === 0);
  if (!fs.length) return null;
  return { ...P, field: [...P.field, ...fs.map(card => ({ card, lock: null }))], hand: P.hand.filter(c => !fs.includes(c)), grave: P.grave.filter(c => !fs.includes(c)) };
}
// 誘発するか：今すぐ手札を払って撃つ価値と、場を置いてから誘発分+1を払って撃つ価値を比べる
export function decideTrigger(g, pd) {
  const z = pd.zone || 'hand', P = g.ps[pd.who], O = g.ps[1 - pd.who], c = P[z].find(x => x.uid === pd.uid);
  if (!c) return null;
  const now = planCard(P, O, c, z, true);
  // 除外されたカードは今しか使えない。手札・墓地なら後で自分のターンに使える
  const F = z === 'exile' ? null : afterFields(P), later = F && planCard(F, O, c, z, false);
  // 誘発は相手のターン中なので、待てば使えるのは次の自分のターン。手札破壊などのリスクで少し割り引く
  const laterScore = later ? later.score * 0.85 : -Infinity;
  if (now && now.score >= 90) return now; // 今使えば勝てるなら必ず使う
  if (now && now.score > 0 && now.score >= laterScore) return now;
  return null; // 待つ（手札に残す）
}

// 反射するか：受けずに済む分と、相手が受ける分を足して、コストに見合うなら一番痛いテキストを跳ね返す
export function decideReflect(g, pd) {
  const P = g.ps[pd.who], O = g.ps[1 - pd.who], fr = g.res[g.res.length - 1];
  const lethal = fr.only.reduce((a, i) => a + deckDmg(fr.card.texts[i], P, O.hand.length), 0) >= P.deck.length;
  let best = null;
  for (const { uid, stop } of pd.alts) for (const i of reflIdx(P, fr, stop)) {
    const t = fr.card.texts[i];
    let s = textVal(t, O, P) + textVal(t, P, O) - reflCost(P, stop) * 1.5 - 1.5 + (stop ? Math.min(5, O.hand.length) * 0.6 : 0); // 手札が多い相手ほど、ターンを終わらせる値打ちがある
    if (deckDmg(t, O, P.hand.length - 1 - reflCost(P, stop)) >= O.deck.length) s += 100; // 跳ね返せば勝ち
    if (lethal) s += 50 + deckDmg(t, P, O.hand.length); // 受けたら負け
    if (s > 1.5 && (!best || s > best.s)) best = { s, i, uid };
  }
  return best;
}

function pickTargets(g, pd) {
  const [pi, z] = pd.src, P = g.ps[pi];
  if (pd.act === 'lock') {
    const [cnt] = avail(P);
    // 複数色の場、能力の場、または唯一の色の供給源を止めたい
    const rank = f => f.lock ? 9 : Math.min(...fieldColors(f.card).map(k => cnt[k])) - fieldColors(f.card).length - (f.card.fx === 'abil' || f.card.fx === 'guard' ? 2 : 0);
    return P.field.filter(f => !f.card.resist).sort((a, b) => rank(a) - rank(b)).slice(0, pd.need).map(f => f.card.uid);
  }
  const own = pd.who === pi; // 自分の手札から選ぶなら要らないもの、相手の墓地から選ぶなら要るもの
  return P[z].slice().sort((a, b) => own ? keepVal(P, a) - keepVal(P, b) : keepVal(P, b) - keepVal(P, a)).slice(0, pd.need).map(c => c.uid);
}

/** botが1手だけ進める。対戦が終わるまで繰り返し呼ぶ。 */
// 防ぐ値打ち：受けたら減る枚数。負けるなら必ず防ぐ
function blockWorth(g, pd) {
  const p = g.ps[pd.who], on = g.res[g.res.length - 1].only.map(i => pd.card.texts[i]), n = t => amount(t, g.ps[1 - pd.who].hand.length);
  const deck = on.filter(t => ['mill', 'bexile', 'force'].includes(t.v)).reduce((a, t) => a + n(t), 0);
  if (deck >= p.deck.length) return 99;
  return deck + on.filter(t => ['hexile', 'hdisc'].includes(t.v)).reduce((a, t) => a + Math.min(n(t), p.hand.length), 0) + on.filter(t => t.v === 'gexile' || t.v === 'lock').length;
}
export function botStep(g) {
  if (g.winner != null) return;
  const pd = g.pending;
  if (pd) {
    if (pd.kind === 'trigger') {
      const pl = decideTrigger(g, pd);
      if (pl) { g.botPlan = { uid: pd.uid, S: pl.S }; return useTrigger(g, true); }
      return useTrigger(g, false);
    }
    if (pd.kind === 'block') return useBlock(g, blockWorth(g, pd) >= 2);
    if (pd.kind === 'reflect') {
      const b = decideReflect(g, pd);
      if (b) g.botPlan = { uid: b.uid, S: [b.i] };
      return useReflect(g, !!b, b && b.uid);
    }
    if (pd.kind === 'texts') { const key = pd.trigger ? pd.card.uid : pd.uid; return chooseTexts(g, g.botPlan && g.botPlan.uid === key ? g.botPlan.S : pd.fi); }
    if (pd.kind === 'cost') {
      const p = g.ps[pd.who];
      pd.sel = p.hand.filter(c => c.uid !== pd.uid).sort((a, b) => keepVal(p, a) - keepVal(p, b)).slice(0, pd.need).map(c => c.uid);
      return confirmPick(g);
    }
    pd.sel = pickTargets(g, pd); return confirmPick(g);
  }
  const p = me(g), o = opp(g);
  g.botActs = (g.botActs || 0) + 1;
  if (g.botActs > 40) return endTurn(g);
  // 場のカードを出す（コスト0、または手札に余裕があるとき）。まだ働いていない効果の場は、手札が減っても早めに置く
  for (const z of ['grave', 'hand']) {
    const wants = c => {
      const rest = p.hand.length - (z === 'hand' ? 1 : 0) - cCost(c);
      if (c.fx === 'abil' && c.color === 3 && p.deck.length < 6) return false; // 山札が少ないときに引く枚数を増やさない
      return cCost(c) === 0 || rest >= 2 || (c.fx && !fxOn(p, c.fx, c.color) && rest >= (c.fx === 'disc' ? 1 : 0));
    };
    const f = p[z].find(c => c.type === 'field' && wants(c));
    if (f) return tryPlay(g, z, f.uid);
  }
  let best = null;
  for (const z of ['grave', 'hand']) for (const c of p[z]) {
    if (c.type === 'field') continue;
    const pl = planCard(p, o, c, z);
    if (pl && (!best || pl.score > best.score)) best = Object.assign(pl, { z, uid: c.uid });
  }
  if (best && best.score > 0) { g.botPlan = { uid: best.uid, S: best.S }; return tryPlay(g, best.z, best.uid); }
  return endTurn(g);
}
