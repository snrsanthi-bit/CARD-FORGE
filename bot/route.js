// ルートを組むbot（難易度「やさしい」）。
// デッキの並び順は変わらないので、自分が何を引くかは先まで分かる。それを使って、次のように動く。
//   相手のターン：この先の自分のターン FAR 回分の手順を組んでおく（ponder）
//   自分のターン：予定どおりの形なら、組んでおいた手順のまま進める。
//                 相手の効果で形が変わっていたら、今の形から NEAR 回分を組み直す
// 組むときは「相手は何もしない」と仮定する。相手の手札と山札の中身は見ない（白紙のカードに置き換えて考える）。
// コストの払い方や対象の選び方、誘発・反射は、bot.js と同じ考え方を使う。
import { actor, tryPlay, endTurn, fireIdx, costP, canPay, chooseTexts, avail, hooks } from '../engine/game.js';
import { isRefl, VERBS, A, T } from '../engine/rules.js';
import { botStep } from './bot.js';

const FAR = 6;     // 相手のターンに組んでおく長さ（自分のターン何回分か）
const NEAR = 2;    // 形が変わったときに組み直す長さ（その場で3以上組んでも強くならなかった）
const WIDTH = 14;  // 手順を1手のばすごとに残す候補の数
const KEEP = 6;    // 次のターンに持ち越す形の数
// ターンの終わりの形の良さ。山札（ライフ）・手札・次の番に残る墓地・使える色・場の効果・構えている反射
const EV = { opp: 1, own: 0.8, hand: 0.7, grave: 0.5, color: 1.2, fx: 2.5, refl: 1, low: 6 };

const blank = uid => ({ ...A('', T('mill')), uid });
export const clone = g => { const { rng, log } = g; g.rng = null; g.log = []; const c = JSON.parse(JSON.stringify(g)); g.rng = rng; g.log = log; c.rng = () => 0.5; c.route = null; return c; };
export const kind = c => c.type + c.name + JSON.stringify([c.color, c.adds, c.resist, c.fx, c.texts]);
// 予定どおりの形かを見分ける印
const sign = (g, i) => { const p = g.ps[i], u = z => p[z].map(c => c.uid).join(); return [p.hand.map(c => c.uid).sort().join(), u('grave'), u('deck'), p.field.map(f => f.card.uid + (f.lock ? 'L' : '')).sort().join()].join('|'); };

function score(g, i, h) {
  if (g.winner === i) return 1e6 - h * 1e4; // 早く勝てるほど良い
  if (g.winner != null) return -1e6;
  const p = g.ps[i], o = g.ps[1 - i], [a] = avail(p), own = p.deck.length;
  const usable = c => c.type === 'atk' && !isRefl(c) && c.texts.some(t => VERBS[t.v].colors.every(k => a[k]));
  const gr = p.grave.slice(1).filter(usable).length; // 一番古い1枚は、次の番が来ると除外される
  const rf = a[4] && p.hand.length > 1 ? Math.min(2, p.hand.filter(isRefl).length) : 0;
  return -EV.opp * o.deck.length + EV.own * own - (own < 4 ? EV.low * (4 - own) : 0) + EV.hand * Math.min(p.hand.length, 6)
    + EV.grave * Math.min(gr, 4) + EV.color * [1, 2, 3, 4].filter(k => a[k]).length + EV.fx * p.field.filter(f => f.card.fx).length + EV.refl * rf;
}

// 今できる手（同じ中身のカードは1つにまとめる）
function moves(g, i) {
  const p = g.ps[i], out = [], seen = new Set();
  for (const z of ['grave', 'hand']) for (const c of p[z]) {
    if (isRefl(c) || !canPay(p, c, z)) continue;
    const k = z + kind(c); if (seen.has(k)) continue; seen.add(k);
    if (c.type === 'field') { out.push({ z, u: c.uid, S: null }); continue; }
    const fi = fireIdx(p, c), have = p.hand.length - (z === 'hand' ? 1 : 0);
    for (let m = 1; m < 1 << fi.length; m++) { const S = fi.filter((_, q) => m >> q & 1); if (costP(p, c, S) <= have) out.push({ z, u: c.uid, S }); }
  }
  return out;
}
export const settle = s => { let n = 0; while (s.pending && s.winner == null && n++ < 40) botStep(s); };
export function play(g, i, m) { tryPlay(g, m.z, m.u); if (g.pending && g.pending.kind === 'texts' && actor(g) === i) chooseTexts(g, m.S); }

// 1ターン分の手順を広げて、ターンの終わりの形を良い順に返す
export function oneTurn(g, i, h) {
  const all = new Map([['', { s: g, q: [], v: score(g, i, h) }]]);
  let level = [{ s: g, q: [] }];
  for (let d = 0; d < 10 && level.length; d++) {
    const next = new Map();
    for (const x of level) for (const m of moves(x.s, i)) {
      const s = clone(x.s); play(s, i, m); settle(s);
      if (s.cur !== i && s.winner == null) continue;
      const p = s.ps[i], v = score(s, i, h), e = { s, q: [...x.q, m], v };
      const k = [p.hand.map(kind).sort(), p.grave.map(kind).sort(), p.field.length, p.deck.length, s.ps[1 - i].deck.length].join('|');
      if (!all.has(k) || all.get(k).v < v) { all.set(k, e); if (s.winner == null) next.set(k, e); }
    }
    level = [...next.values()].sort((a, b) => b.v - a.v).slice(0, WIDTH);
  }
  return [...all.values()].sort((a, b) => b.v - a.v);
}

// 考えている間は画面に触らない
export const quiet = f => { const saved = { ...hooks }; hooks.save = null; hooks.notify = null; try { return f(); } finally { Object.assign(hooks, saved); } };
// 自分のターンを終えて、相手が何もせずに返してくるところまで進める
function pass(s, i) { if (s.cur === i) { endTurn(s); settle(s); } if (s.winner == null) { endTurn(s); settle(s); } }

// 相手の手札と山札を白紙のカードに置き換えた写し
export function veil(g, i) { const s = clone(g), o = s.ps[1 - i]; o.hand = o.hand.map((_, k) => blank('h' + k)); o.deck = o.deck.map((_, k) => blank('d' + k)); return s; }

// ルートを組む。返り値は自分のターンごとの { at: そのターンの始まりの形, q: 手順 }。
// 少しずつ進められるように、1ターン分の探索ごとに yield する
function* routeGen(g, i, turns) {
  const s0 = veil(g, i); s0.pending = null; s0.res = null;
  if (s0.cur !== i) pass(s0, i);
  if (s0.winner != null) return [];
  let level = [{ s: s0, r: [] }], best = null;
  const keep = (v, r) => { if (!best || v > best.v) best = { v, r }; };
  for (let h = 0; h < turns && level.length; h++) {
    const last = h === turns - 1, next = [];
    for (const x of level) {
      yield;
      const at = sign(x.s, i);
      for (const e of oneTurn(x.s, i, h).slice(0, last ? 1 : KEEP)) {
        const r = [...x.r, { at, q: e.q }];
        if (last || e.s.winner != null) { keep(e.v, r); continue; }
        const s = clone(e.s); pass(s, i);
        if (s.winner != null) keep(score(s, i, h), r); else next.push({ s, r, v: score(s, i, h + 1) });
      }
    }
    level = next.sort((a, b) => b.v - a.v).slice(0, KEEP);
  }
  return best.r;
}
const makeRoute = (g, i, turns) => quiet(() => { const it = routeGen(g, i, turns); let x; do x = it.next(); while (!x.done); return x.value; });

/**
 * 相手のターンのあいだに、席 i の先のルートを組む。返り値の関数を呼ぶたびに少し進み、組み終わると true を返す。
 * 途中でやめてもよい（自分の番が来たときに、組み直すだけ）
 */
export function ponder(g, i) {
  let it = null;
  return () => {
    const x = quiet(() => (it = it || routeGen(g, i, FAR)).next());
    if (x.done) { g.route = g.route || [null, null]; g.route[i] = { t: -1, q: [], rest: x.value }; }
    return !!x.done;
  };
}

/** ルートを組むbotの1手。組んだルートは g.route に席ごとに持つ */
export function routeStep(g) {
  if (g.winner != null) return;
  if (g.pending || g.res) return botStep(g);
  g.botActs = (g.botActs || 0) + 1; if (g.botActs > 40) return endTurn(g);
  const i = g.cur; g.route = g.route || [null, null];
  const set = r => { const [now, ...rest] = r; return g.route[i] = { t: g.turn, q: now.q.slice(), rest }; };
  let R = g.route[i];
  if (!R || R.t !== g.turn) R = R && R.rest.length && R.rest[0].at === sign(g, i) ? set(R.rest) : set(makeRoute(g, i, NEAR));
  const ok = m => { const c = g.ps[i][m.z].find(c => c.uid === m.u); return c && canPay(g.ps[i], c, m.z); };
  if (R.q.length && !ok(R.q[0])) R = set(makeRoute(g, i, NEAR)); // 途中で崩された（反射や誘発など）
  const m = R.q.shift();
  return m && ok(m) ? play(g, i, m) : endTurn(g);
}
