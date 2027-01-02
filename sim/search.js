// デッキの探索。bot が使ったときに強いデッキを、山登り＋焼きなましで探す。
//   最速キル：何もしない相手（場のカードだけのデッキ）を何ターンで倒せるか
//   対戦：決まった相手たちに対する勝ち数（先攻・後攻の両方）
import { createGame, actor, endTurn } from '../engine/game.js';
import { botStep } from '../bot/bot.js';
import { COLORS, T, F, A, AT, VERBS, normalizeCard, cCost } from '../engine/rules.js';

// 乱数（シード付き）。探索の再現と、手札破壊のランダムを固定するため
export function rngOf(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

const PASSIVE = Array.from({ length: 20 }, () => F(1));

/** 何もしない相手に対して、先攻で何ターン目（自分のターン数）に勝てるか。勝てなければ 99 */
export function killTurn(cards) {
  const g = createGame([{ deckName: 'A', cards, ctl: 'bot' }, { deckName: 'P', cards: PASSIVE, ctl: 'bot' }], { first: 0, rng: rngOf(7) });
  let guard = 0;
  while (g.winner == null && guard++ < 5000) {
    if (actor(g) === 0 || g.pending) botStep(g); else endTurn(g);
  }
  return g.winner === 0 ? (g.turn + 1) / 2 : 99;
}

/** a と b を、先攻・後攻で1回ずつ戦わせる。a の勝ち数（0〜2）と、決着の差（細かい比較用） */
export function duel(a, b, seed = 7) {
  let w = 0, margin = 0;
  for (const first of [0, 1]) {
    const g = createGame([{ deckName: 'A', cards: a, ctl: 'bot' }, { deckName: 'B', cards: b, ctl: 'bot' }], { first, rng: rngOf(seed + first) });
    let guard = 0;
    while (g.winner == null && g.turn <= 150 && guard++ < 20000) botStep(g);
    if (g.winner === 0) { w++; margin += 200 - g.turn; }
    else { margin += g.ps[0].deck.length - g.ps[1].deck.length - 50; }
  }
  return { w, margin };
}

// ---- 変異 ----
const ATK_VERBS = Object.keys(VERBS);
const FX = [undefined, 'disc', 'abil'];
const pick = (r, xs) => xs[Math.floor(r() * xs.length)];
function randText(r) {
  const v = pick(r, ATK_VERBS), V = VERBS[v];
  return T(v, V.count ? 1 + Math.floor(r() * 4) : 1, { sel: V.sel && r() < 0.3 ? 'any' : 'new', period: V.period && r() < 0.5 ? 'long' : 'short' });
}
function randCard(r) {
  if (r() < 0.3) { const c = pick(r, COLORS); return normalizeCard(F(c, { adds: COLORS.filter(k => k !== c && r() < 0.2), fx: pick(r, FX) })); }
  const k = r() < 0.75 ? 1 : 2, texts = Array.from({ length: k }, () => randText(r));
  return normalizeCard(r() < 0.2 ? AT('', ...texts) : A('', ...texts));
}
function tweak(r, c) {
  c = JSON.parse(JSON.stringify(c));
  if (c.type === 'field') {
    if (r() < 0.35) return normalizeCard({ ...c, fx: pick(r, FX), auto: true }); // 効果：なし・軽減・能力
    if (r() < 0.5) c.color = pick(r, COLORS);
    else { const k = pick(r, COLORS); c.adds = c.adds.includes(k) ? c.adds.filter(x => x !== k) : [...c.adds, k]; }
    return normalizeCard({ ...c, auto: true });
  }
  const j = Math.floor(r() * c.texts.length), t = c.texts[j], x = r();
  if (x < 0.4 && VERBS[t.v].count) t.n = Math.min(4, Math.max(1, t.n + (r() < 0.5 ? -1 : 1)));
  else if (x < 0.6) c.texts[j] = randText(r);
  else if (x < 0.7) { const k = Math.floor(r() * 4); delete t.trig; delete t.ret; delete t.rich; if (k === 1) t.trig = true; if (k === 2) t.ret = true; if (k === 3) t.rich = true; } // キーワード：なし・誘発・戻す・潤沢（付けられないものは normalizeCard が外す）
  else if (x < 0.8 && c.texts.length < 3) c.texts.push(randText(r));
  else if (x < 0.9 && c.texts.length > 1) c.texts.splice(j, 1);
  else c.texts[j] = { ...t, v: pick(r, ['mill', 'force', 'bexile', 'draw']) };
  return normalizeCard({ ...c, auto: true });
}
export function mutate(r, deck) {
  const d = deck.slice(), x = r(), i = Math.floor(r() * 20);
  if (x < 0.35) { const j = Math.floor(r() * 20); [d[i], d[j]] = [d[j], d[i]]; }        // 並び替え
  else if (x < 0.75) d[i] = tweak(r, d[i]);                                              // 1枚いじる
  else if (x < 0.9) d[i] = randCard(r);                                                  // 1枚入れ替え
  else { const j = Math.floor(r() * 20); d[i] = JSON.parse(JSON.stringify(d[j])); }       // 別のカードを複製
  return d;
}

/** 焼きなまし。score は大きいほど良い */
export function anneal(start, score, { iters = 3000, seed = 1, T0 = 2, log } = {}) {
  const r = rngOf(seed);
  let cur = start, cs = score(cur), best = cur, bs = cs;
  for (let k = 0; k < iters; k++) {
    const temp = T0 * (1 - k / iters) + 0.01;
    const nx = mutate(r, cur), ns = score(nx);
    if (ns >= cs || r() < Math.exp((ns - cs) / temp)) { cur = nx; cs = ns; }
    if (cs > bs) { best = cur; bs = cs; if (log) log(k, bs, best); }
  }
  return { deck: best, score: bs };
}
