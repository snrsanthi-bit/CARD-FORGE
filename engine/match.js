// フレンド戦の進行。通信はしない（ui/net.js が運ぶ）。
//
// お互いのデッキと先攻だけを最初にそろえ、あとは「打った手」を順番に送り合う。
// 2台が同じ手を同じ順に当てるので、盤面そのものは送らなくても同じになる。
// 役割は h（部屋を作った人）と g（入った人）。どちらの画面でも、自分は席0（手前）、相手は席1（奥）。
import { createGame, tryPlay, endTurn, useTrigger, useReflect, useBlock, chooseTexts, confirmPick, cancelPending, canCancel, pendingItems, canPay, actor } from './game.js';
import { decodeDeck } from './deckcode.js';
import { deckProblem } from './rules.js';

export const other = r => (r === 'h' ? 'g' : 'h');

// 2台で同じ並びになる乱数
function seeded(a) {
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };

// 対戦の元になるもの（部屋を作った側が決めて、相手に送る）
export function makeMatch(codes, rnd = Math.random) {
  return { id: Math.floor(rnd() * 2 ** 40).toString(36), codes: { h: codes.h, g: codes.g }, first: rnd() < 0.5 ? 'h' : 'g', seed: Math.floor(rnd() * 2 ** 31) };
}
/** デッキコードが対戦に使えるか。使えなければ理由を返す */
export function codeProblem(code) {
  try { return deckProblem(decodeDeck(code).cards); } catch (e) { return 'デッキを読み込めません'; }
}
/** role から見た対戦を作る。相手の席は、画面側で操作できない扱い（ctl: 'bot'、net: true）にする */
export function createMatch(m, role) {
  const seat = (r, name, ctl) => { const d = decodeDeck(m.codes[r]); return { name, id: r, ctl, deckName: d.name, cards: d.cards, av: d.av }; };
  const g = createGame([seat(role, 'あなた', 'human'), seat(other(role), '相手', 'bot')], { rng: seeded(m.seed), first: m.first === role ? 0 : 1, coin: true });
  g.net = true;
  return g;
}

// ---- 打った手 ----
// { k:'play', z, u } { k:'end' } { k:'trig', yes } { k:'refl', yes, stop } { k:'block', yes } { k:'texts', on } { k:'pick', sel } { k:'cancel' }
/** seat の人の手を当てる。今できない手なら何もせず false（相手から届いた手も、必ずここで確かめる） */
export function applyAct(g, seat, a) {
  if (!a || g.winner != null || actor(g) !== seat) return false;
  const pd = g.pending;
  switch (a.k) {
    case 'play': {
      if (pd || g.res || !['hand', 'grave'].includes(a.z)) return false;
      const p = g.ps[seat], c = p[a.z].find(x => x.uid === a.u);
      if (!c || !canPay(p, c, a.z)) return false;
      tryPlay(g, a.z, a.u); return true;
    }
    case 'end': if (pd || g.res) return false; endTurn(g); return true;
    case 'trig': if (!pd || pd.kind !== 'trigger') return false; useTrigger(g, !!a.yes); return true;
    case 'refl': if (!pd || pd.kind !== 'reflect') return false; useReflect(g, !!a.yes, (pd.alts.find(x => x.stop === !!a.stop) || {}).uid); return true;
    case 'block': if (!pd || pd.kind !== 'block') return false; useBlock(g, !!a.yes); return true;
    case 'texts': {
      if (!pd || pd.kind !== 'texts' || !Array.isArray(a.on)) return false;
      const on = [...new Set(a.on)].filter(i => pd.fi.includes(i)).sort((x, y) => x - y);
      if (on.length !== a.on.length || (pd.single && on.length !== 1)) return false;
      chooseTexts(g, on); return true;
    }
    case 'pick': {
      if (!pd || !pd.need || !Array.isArray(a.sel)) return false;
      const can = pendingItems(g).map(c => c.uid), sel = [...new Set(a.sel)].filter(u => can.includes(u));
      if (sel.length !== a.sel.length || sel.length !== pd.need) return false;
      pd.sel = sel; confirmPick(g); return true;
    }
    case 'cancel': if (!canCancel(pd)) return false; cancelPending(g); return true;
  }
  return false;
}
/** 今選んでいる内容を、送れる形の手にする（「決定」を押したとき） */
export const okAct = pd => pd.kind === 'texts' ? { k: 'texts', on: pd.on.slice() } : { k: 'pick', sel: pd.sel.slice() };

/** 盤面の照合用の短い文字列。どちらの席から見ても同じ値になる */
export function matchKey(g, role) {
  const seat = r => (r === role ? 0 : 1), who = i => (i == null ? '' : i === 0 ? role : other(role));
  const side = r => { const p = g.ps[seat(r)]; return [p.deck, p.hand, p.grave, p.exile].map(z => z.map(c => c.uid).join()).join('/') + '/' + p.field.map(f => f.card.uid + (f.lock ? '!' + f.lock.exp : '')).join(); };
  return hash([g.turn, who(g.cur), who(g.winner), g.pending ? g.pending.kind + who(g.pending.who) : '', side('h'), side('g')].join('|'));
}
/** 途中まで進んだ対戦を、手の並びから作り直す（つなぎ直したとき・開き直したとき） */
export function replay(m, role, acts) {
  const g = createMatch(m, role);
  for (const x of acts) if (!applyAct(g, x.by === role ? 0 : 1, x.a)) return null;
  return g;
}
