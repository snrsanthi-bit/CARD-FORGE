import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES } from '../engine/templates.js';
import { A, F, T } from '../engine/rules.js';
import { encodeDeck } from '../engine/deckcode.js';
import { actor, canPay, canCancel, pendingItems, concede, isOver } from '../engine/game.js';
import { makeMatch, createMatch, applyAct, matchKey, replay, codeProblem, other } from '../engine/match.js';

const rng = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const pickN = (xs, n, r) => { xs = xs.slice(); const o = []; while (o.length < n) o.push(xs.splice(Math.floor(r() * xs.length), 1)[0]); return o; };
let stops = 0;
// 今できる手から適当に1つ選ぶ
function randomAct(g, r) {
  const seat = actor(g), pd = g.pending, p = g.ps[seat];
  if (pd) {
    if (pd.kind === 'trigger') return { k: 'trig', yes: r() < 0.7 };
    if (pd.kind === 'block') return { k: 'block', yes: r() < 0.7 };
    if (pd.kind === 'reflect') { const a = pd.alts[Math.floor(r() * pd.alts.length)]; if (a.stop) stops++; return { k: 'refl', yes: r() < 0.7, stop: a.stop }; }
    if (pd.kind === 'texts') { const on = pd.single ? pickN(pd.fi, 1, r) : pd.fi.filter(() => r() < 0.7); return r() < 0.1 && canCancel(pd) ? { k: 'cancel' } : { k: 'texts', on: on.length ? on : pd.fi.slice(0, 1) }; }
    if (canCancel(pd) && r() < 0.1) return { k: 'cancel' };
    return { k: 'pick', sel: pickN(pendingItems(g).map(c => c.uid), pd.need, r) };
  }
  const can = ['hand', 'grave'].flatMap(z => p[z].filter(c => canPay(p, c, z)).map(c => ({ k: 'play', z, u: c.uid })));
  return can.length && r() < 0.8 ? can[Math.floor(r() * can.length)] : { k: 'end' };
}
// テンプレートの一部を反射と金の場に替えて、反射の手も通るようにする
const code = i => { const t = TEMPLATES[i % TEMPLATES.length]; return encodeDeck({ ...t, cards: t.cards.map((c, k) => k % 6 === 5 ? A('', { ...T('refl'), ...(k % 12 === 5 ? { stop: true } : {}) }) : k % 9 === 2 ? F(4) : c) }); };

test('フレンド戦：同じ手を当てると、2台の盤面がずっと一致する', () => {
  const kinds = new Set(); let done = 0;
  for (let s = 1; s <= 200; s++) {
    const r = rng(s * 7919), m = JSON.parse(JSON.stringify(makeMatch({ h: code(s), g: code(Math.floor(s / 5)) }, r)));
    const G = { h: createMatch(m, 'h'), g: createMatch(m, 'g') }, acts = [];
    assert.equal(matchKey(G.h, 'h'), matchKey(G.g, 'g'));
    for (let n = 0; n < 600 && !isOver(G.h); n++) {
      const by = actor(G.h) === 0 ? 'h' : 'g', a = JSON.parse(JSON.stringify(randomAct(G[by], r)));
      kinds.add(a.k);
      assert.ok(applyAct(G[by], 0, a)); assert.ok(applyAct(G[other(by)], 1, a));
      acts.push({ by, a });
      assert.equal(matchKey(G.h, 'h'), matchKey(G.g, 'g'), `${s}戦目 ${n}手目`);
    }
    if (isOver(G.h)) { done++; assert.equal(G.h.winner, 1 - G.g.winner); }
    for (const x of ['h', 'g']) assert.equal(matchKey(replay(m, x, acts), x), matchKey(G[x], x));
  }
  assert.ok(stops > 5, `ターン終了つきの反射 ${stops}回`); assert.ok(done > 150); assert.deepEqual([...kinds].sort(), ['block', 'cancel', 'end', 'pick', 'play', 'refl', 'texts', 'trig']);
});

test('フレンド戦：番でない人の手や、できない手は受け付けない', () => {
  const m = { ...makeMatch({ h: code(0), g: code(1) }, rng(5)), first: 'h' }, g = createMatch(m, 'g'), k = matchKey(g, 'g');
  for (const [seat, a] of [[0, { k: 'end' }], [1, { k: 'play', z: 'deck', u: 'h9' }], [1, { k: 'play', z: 'hand', u: 'g0' }], [1, { k: 'trig', yes: true }], [1, { k: 'pick', sel: [] }], [1, { k: 'texts', on: [0] }], [1, null], [1, { k: 'x' }]]) assert.equal(applyAct(g, seat, a), false);
  assert.equal(matchKey(g, 'g'), k);
  assert.equal(applyAct(g, 1, { k: 'end' }), true);
});

test('フレンド戦：降参といつもの長さでないデッキ', () => {
  const g = createMatch(makeMatch({ h: code(0), g: code(1) }), 'h');
  assert.ok(concede(g, 0)); assert.equal(g.winner, 1); assert.equal(concede(g, 1), false);
  assert.equal(codeProblem(code(0)), null || codeProblem(code(1)));
  assert.ok(codeProblem(encodeDeck({ name: 'x', cards: TEMPLATES[0].cards.slice(0, 5) }))); assert.ok(codeProblem('こわれた'));
});
