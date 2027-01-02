// 先読みするbot（難易度「ふつう」）。
// 自分の番の「何を使うか／ターンエンドか」と、誘発・反射の「使うか（どのテキストで）」、守りの「防ぐか」の場面で、
// 候補の手をひとつずつ試し、その後を bot.js の単純なbotどうしで最後まで対戦させて、一番勝てる手を選ぶ（モンテカルロ法）。
//   自分の山札は知っている（自分で組んだデッキなので並び順も分かる）。
//   相手の手札と山札は見えないので、相手の見えたカード（墓地・除外・場）から、ありえそうな中身を作って試す。
// 「つよい」「最強」（nav.js）も、誘発・反射・守りを使うかどうかはここで決める。「最強」だけは相手の手札・山札も見える。
// コストの払い方や対象の選び方など細かい判断は、bot.js と同じ考え方を使う。
import { actor, me, opp, fireIdx, trigIdx, nowCost, canPay, canTrigger, tryPlay, endTurn, useTrigger, useBlock, useReflect, reflIdx, hooks } from '../engine/game.js';
import { botStep, decideReflect } from './bot.js';
import { TEMPLATES } from '../engine/templates.js';

export const LEVELS = {
  easy: { name: 'やさしい' }, // route.js
  normal: { name: 'ふつう', samples: 30, hidden: true, horizon: 40 },
  hard: { name: 'つよい', samples: 30, hidden: true, horizon: 40, thrift: true }, // 自分の番は nav.js
  list: { name: '（実験）中身だけ知っている', samples: 30, hidden: 'list', horizon: 40 },
  max: { name: '最強', samples: 30, hidden: false, horizon: 40, thrift: true }, // 自分の番は nav.js
};

// シード付き乱数（試しの対戦ごとに変える）
export function rngOf(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
const clone = g => { const r = g.rng; g.rng = null; const log = g.log; g.log = []; const c = JSON.parse(JSON.stringify(g)); g.rng = r; g.log = log; return c; };
const key = c => JSON.stringify([c.type, c.color, c.adds, c.resist, c.fx, c.texts]);
let uc = 1;
const reuid = c => ({ ...JSON.parse(JSON.stringify(c)), uid: 'z' + (uc++).toString(36) });

// 候補の手。同じ中身のカードは1つにまとめる
function candidates(g) {
  const pd = g.pending, P = g.ps[actor(g)];
  if (pd && pd.kind === 'trigger') {
    const z = pd.zone || 'hand', c = P[z].find(x => x.uid === pd.uid), out = [{ kind: 'trigN' }];
    if (!c) return out;
    const fi = trigIdx(P, c, P.hand.length - (z === 'hand' ? 1 : 0));
    for (const i of fi) out.push({ kind: 'trigY', S: [i] }); // 誘発で使うときは1テキストだけ選ぶ
    if (!fi.length) out.push({ kind: 'trigY', S: [] });
    return out;
  }
  if (pd && pd.kind === 'block') return [{ kind: 'blockN' }, { kind: 'blockY' }];
  if (pd && pd.kind === 'reflect') return [{ kind: 'reflN' }, ...pd.alts.flatMap(x => reflIdx(P, g.res[g.res.length - 1], x.stop).map(i => ({ kind: 'reflY', i, uid: x.uid })))];
  const out = [{ kind: 'end' }], seen = new Set();
  for (const z of ['hand', 'grave']) for (const c of P[z]) {
    if (!canPay(P, c, z)) continue;
    const have = P.hand.length - (z === 'hand' ? 1 : 0);
    if (c.type === 'field') { const k = 'F' + z + key(c); if (!seen.has(k)) { seen.add(k); out.push({ kind: 'play', z, uid: c.uid, S: null }); } continue; }
    const fi = fireIdx(P, c);
    for (let m = 1; m < 1 << fi.length; m++) {
      const S = fi.filter((_, k) => (m >> k) & 1);
      if (nowCost(P, c, S) > have) continue;
      const k = z + key(c) + S.join(',');
      if (seen.has(k)) continue; seen.add(k);
      out.push({ kind: 'play', z, uid: c.uid, S });
    }
  }
  return out;
}

function apply(g, a) {
  if (a.kind === 'end') return endTurn(g);
  if (a.kind === 'blockN' || a.kind === 'blockY') return useBlock(g, a.kind === 'blockY');
  if (a.kind === 'trigN') return useTrigger(g, false);
  if (a.kind === 'trigY') { g.botPlan = { uid: g.pending.uid, S: a.S }; return useTrigger(g, true); }
  if (a.kind === 'reflN') return useReflect(g, false);
  if (a.kind === 'reflY') { // 跳ね返すテキストの選択とコストの支払いまで進める
    g.botPlan = { uid: a.uid, S: [a.i] }; useReflect(g, true, a.uid);
    let k = 0; while (g.pending && g.pending.reflect && k++ < 5) botStep(g);
    return;
  }
  g.botPlan = { uid: a.uid, S: a.S || [] };
  g.botActs = (g.botActs || 0) + 1;
  tryPlay(g, a.z, a.uid);
  // 発動するテキストの選択・コストの支払いは、決めた計画どおりに進める
  let guard = 0;
  while (g.pending && actor(g) === g.cur && ['texts', 'cost'].includes(g.pending.kind) && guard++ < 5) botStep(g);
}

// 「つよい」用：相手の見えないカード（手札・山札）を、見えたカードから作り直す
export function determinize(s, who, rng, mode) {
  const o = s.ps[1 - who];
  if (mode === 'list') { // 中身は知っているが、並びと手札は分からない：見えない分を混ぜ直す
    const all = [...o.hand, ...o.deck];
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    o.hand = all.slice(0, o.hand.length); o.deck = all.slice(o.hand.length); return;
  }
  let pool = [...o.grave, ...o.exile, ...o.field.map(f => f.card)];
  if (pool.length < 4) pool = pool.concat(TEMPLATES.flatMap(t => t.cards)); // まだほとんど見えていなければ、よくある構成で補う
  const pick = () => reuid(pool[Math.floor(rng() * pool.length)]);
  o.hand = o.hand.map(pick);
  o.deck = o.deck.map(pick);
}

// 最後まで（または一定ターンまで）単純なbotどうしで対戦させ、who から見た評価を返す
function playout(s, who, horizon) {
  const until = s.turn + horizon; let guard = 0;
  while (s.winner == null && s.turn <= until && guard++ < 4000) botStep(s);
  if (s.winner === who) return 1;
  if (s.winner != null) return 0;
  const me_ = s.ps[who], op = s.ps[1 - who];
  return 0.5 + Math.max(-0.4, Math.min(0.4, (me_.deck.length - op.deck.length) / 40));
}

/** 先読みbotの1手。level は LEVELS の名前 */
export function smartStep(g, level = 'normal') {
  const L = LEVELS[level];
  if (!L || !L.samples || g.winner != null) return botStep(g);
  const pd = g.pending;
  if (pd && !['trigger', 'block', 'reflect'].includes(pd.kind)) return botStep(g); // 細かい選択は bot.js と同じ
  if (!pd && (g.botActs || 0) > 40) return endTurn(g);
  const who = actor(g), cs = candidates(g);
  if (cs.length === 1) return apply(g, cs[0]);
  // すぐ勝てる手があれば、試すまでもなくそれを打つ
  const saved0 = { ...hooks }; hooks.save = null; hooks.notify = null;
  let win = null;
  try { for (const a of cs) { if (['end', 'trigN', 'reflN'].includes(a.kind)) continue; const s = clone(g); s.rng = rngOf(1); apply(s, a); let k = 0; while (s.winner == null && s.pending && actor(s) === who && k++ < 10) botStep(s); if (s.winner === who) { win = a; break; } } }
  finally { Object.assign(hooks, saved0); }
  if (win) return apply(g, win);
  const saved = { ...hooks }; hooks.save = null; hooks.notify = null; // 試しの対戦では画面に触らない
  let best = null;
  // 反射は、ふだんは bot.js の考え方で決めておき、試しの対戦ではっきり良いときだけ変える（試しの続きは単純なbotなので、小さな差は当てにならない）
  const refl = pd && pd.kind === 'reflect', b0 = refl && decideReflect(g, pd), usual = a => refl && (b0 ? a.kind === 'reflY' && a.i === b0.i && a.uid === b0.uid : a.kind === 'reflN');
  try {
    const seeds = Array.from({ length: L.samples * (refl ? 2 : 1) }, (_, k) => 7919 * (k + 1) + g.turn * 31);
    for (const a of cs) {
      let sum = 0;
      for (const sd of seeds) {
        const s = clone(g); s.rng = rngOf(sd); if (L.thrift) for (const p of s.ps) p.thrift = true; // 続きは墓地から優先して使う
        if (L.hidden) determinize(s, who, rngOf(sd + 1), L.hidden);
        apply(s, a);
        sum += playout(s, who, L.horizon);
        if (refl) sum += Math.max(-1, Math.min(1, (s.ps[who].deck.length - s.ps[1 - who].deck.length) / 12)) * 0.5; // 負けるにしても、差が小さいほうがよい
      }
      // 同じくらいなら、ターンエンドより行動を、誘発を見送るより使うほうを選ぶ
      const v = sum / seeds.length + (a.kind === 'end' || a.kind === 'trigN' ? -0.001 : 0) + (usual(a) ? 0.12 : 0);
      if (!best || v > best.v) best = { a, v };
    }
  } finally { Object.assign(hooks, saved); }
  return apply(g, best.a);
}
