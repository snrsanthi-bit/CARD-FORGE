// カーナビ型のbot（難易度「つよい」「最強」）。
// 自分のターンの始めに、
//   1. ターンの終わりまでの手順（ルート）を何本も出す（route.js の探索を使う）
//   2. それぞれのルートを進めた続きを、単純なbotどうしで最後まで試しに対戦させる
//   3. 勝てそうなルートほど多く試して絞り込み、一番よいルートを選ぶ
// 途中で崩されて予定の手が打てなくなったら、そこから組み直す。
//   つよい：相手の手札と山札は見ない（見えたカードから、ありえそうな中身を作って試す）
//   最強  ：相手の手札と山札の並びも見えている
// 誘発を使うかどうかは smart.js、コストの払い方や対象の選び方は bot.js の考え方を使う。
import { endTurn, canPay } from '../engine/game.js';
import { botStep } from './bot.js';
import { smartStep, determinize, rngOf, LEVELS } from './smart.js';
import { oneTurn, veil, clone, settle, play, quiet, kind } from './route.js';

const ROUTES = 14;                          // 試すルートの数（別に「何もしない」も入れる）
const ROUNDS = [[8, 8], [24, 3], [60, 1]];  // [1本あたりの試合数の合計, 残す本数] を順に
const LEAD = 0.5;                           // 勝ち負けに加えて、最後の山札の差をどれだけ見るか

// ルート q を進めて、最後まで対戦させる。席 i から見た良さを返す
function trial(g, i, q, seed, hidden) {
  const s = clone(g); s.rng = rngOf(seed); for (const p of s.ps) p.thrift = true; // 続きは墓地から優先して使う（bot.js）
  // 「最強」は、半分を本当の並びで、半分を相手の並びだけ混ぜて試す（本当の並びだけだと毎回ほぼ同じ展開になり、かえって弱かった）
  if (hidden) determinize(s, i, rngOf(seed + 1), true);
  else if (seed % 2) determinize(s, i, rngOf(seed + 1), 'list');
  for (const m of q) {
    const c = s.winner == null && s.cur === i && s.ps[i][m.z].find(c => c.uid === m.u);
    if (!c || !canPay(s.ps[i], c, m.z)) break;
    play(s, i, m); settle(s);
  }
  if (s.winner == null && s.cur === i) endTurn(s);
  const until = s.turn + 40; let n = 0;
  while (s.winner == null && s.turn <= until && n++ < 4000) botStep(s);
  const lead = (s.ps[i].deck.length - s.ps[1 - i].deck.length) / 12;
  return (s.winner == null ? 0.5 : s.winner === i ? 1 : 0) + LEAD * Math.max(-1, Math.min(1, lead));
}

// ルートを選ぶ。少しずつ進められるように、試し対戦1回ごとに yield する
function* chooseGen(g, i, hidden) {
  const cand = new Map([['', { q: [], v: 0, n: 0 }]]);
  for (const e of oneTurn(veil(g, i), i, 0).slice(0, ROUTES)) {
    if (e.s.winner === i) return e.q; // 今すぐ勝てる
    const p = e.s.ps[i], o = e.s.ps[1 - i];
    const k = [p.hand.map(kind).sort(), p.grave.map(kind), p.field.length, p.deck.length, o.deck.length, o.hand.length, o.field.filter(f => f.lock).length].join('|');
    if (e.q.length && !cand.has(k)) cand.set(k, { q: e.q, v: 0, n: 0 });
  }
  let list = [...cand.values()];
  if (list.length === 1) return list[0].q;
  for (const [upto, keep] of ROUNDS) {
    for (const e of list) while (e.n < upto) { e.v += trial(g, i, e.q, 7919 * (e.n + 1) + g.turn * 31, hidden); e.n++; yield; }
    list = list.sort((a, b) => b.v / b.n - a.v / a.n).slice(0, keep);
  }
  return list[0].q;
}

const possible = (g, m) => { const c = g.ps[g.cur][m.z].find(c => c.uid === m.u); return !!c && canPay(g.ps[g.cur], c, m.z); };
const needs = g => g.winner == null && !g.pending && !g.res && (!g.nav || g.nav.t !== g.turn || (g.nav.q.length > 0 && !possible(g, g.nav.q[0])));

/**
 * このターンのルートを選ぶ。返り値の関数を呼ぶたびに少し進み、選び終わると true を返す。
 * 先に済ませておけば、navStep は待たずに打てる（済ませていなければ navStep の中で選ぶ）
 */
export function plan(g, level) {
  if (!needs(g)) return () => true;
  const i = g.cur, turn = g.turn; let it = null;
  return () => {
    const x = quiet(() => (it = it || chooseGen(g, i, LEVELS[level].hidden)).next());
    if (x.done) g.nav = { t: turn, q: x.value.slice() };
    return !!x.done;
  };
}

/** カーナビ型botの1手。level は 'hard' か 'max' */
export function navStep(g, level = 'hard') {
  if (g.winner != null) return;
  if (g.pending || g.res) return smartStep(g, level);
  g.botActs = (g.botActs || 0) + 1; if (g.botActs > 40) return endTurn(g);
  const step = plan(g, level); while (!step());
  const m = g.nav.q.shift();
  return m && possible(g, m) ? play(g, g.cur, m) : endTurn(g);
}
