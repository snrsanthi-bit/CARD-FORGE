// bot の判断のテスト： node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { T, F, A, AT } from '../engine/rules.js';
import { createGame, endTurn, tryPlay, confirmPick } from '../engine/game.js';
import { decideTrigger, botStep } from '../bot/bot.js';

const deckOf = cards => [...cards, ...Array(20 - cards.length).fill(0).map(() => F(2))];
const game = (c1, c2) => createGame([{ deckName: 'A', cards: deckOf(c1), ctl: 'bot' }, { deckName: 'B', cards: deckOf(c2), ctl: 'bot' }], { rng: () => 0.1, first: 0 });

// P1（赤・青が場）が「誘い」で1枚引かせ、P2が誘発カード top を引いた場面を作る
function forced(top, p2field, p2hand = []) {
  const g = game([F(1), F(3), A('誘い', T('force'))], []);
  const p1 = g.ps[0], p2 = g.ps[1];
  const take = name => p1.hand.splice(p1.hand.findIndex(c => c.name === name), 1)[0];
  p1.field.push({ card: take('赤の場'), lock: null }, { card: take('青の場'), lock: null });
  p2.field.push(...p2field.map(card => ({ card, lock: null })));
  p2.hand.push(...p2hand);
  p2.deck.unshift(top);
  p1.hand.push({ ...F(2), uid: 'pay' }); // 誘いのコスト1
  tryPlay(g, 'hand', p1.hand.find(c => c.name === '誘い').uid);
  g.pending.sel = ['pay']; confirmPick(g);
  return g;
}

test('手札の場を置けば次のターンにもっと強く撃てるなら、誘発せずに待つ', () => {
  // 今：赤の「削る1」だけ（手札1枚）。待つ：青も置いて両方撃てる（コスト4）→ 待つほうが得
  const g = forced(AT('二刀', T('mill'), T('force', 3)), [F(1)], [F(3), ...[1, 2, 3, 4].map(() => A('', T('mill')))]);
  assert.equal(g.pending.kind, 'trigger');
  assert.equal(decideTrigger(g, g.pending), null);
});

test('待っても変わらないなら、安いうちに誘発する', () => {
  const g = forced(AT('誘発削り', T('mill', 2)), [F(1)]);
  assert.equal(g.pending.kind, 'trigger');
  const pl = decideTrigger(g, g.pending);
  assert.ok(pl);
  assert.deepEqual(pl.S, [0]);
});

test('先読みbot（つよい・最強）で最後まで対戦でき、1手が重すぎない', async () => {
  const { levelStep } = await import('../bot/levels.js');
  const { createGame, actor } = await import('../engine/game.js');
  const { TEMPLATES } = await import('../engine/templates.js');
  for (const lv of ['normal', 'hard', 'max']) {
    const g = createGame([{ deckName: 'A', cards: TEMPLATES[0].cards, ctl: 'bot' }, { deckName: 'B', cards: TEMPLATES[3].cards, ctl: 'bot' }], { first: 0, rng: () => 0.3 });
    let guard = 0, slow = 0;
    while (g.winner == null && guard++ < 3000) { const t = Date.now(); actor(g) === 0 ? levelStep(g, lv) : botStep(g); slow = Math.max(slow, Date.now() - t); }
    assert.notEqual(g.winner, null);
    assert.ok(slow < 2000, `${lv} の1手が ${slow}ms`);
  }
});

test('誘発で使えば勝てるなら、BOTは必ず使う（すべての強さ）', async () => {
  const { levelStep, CHOICES } = await import('../bot/levels.js');
  for (const lv of CHOICES) {
    const g = forced({ ...AT('とどめ', T('mill', 2)), uid: 'w1' }, [F(1)], [F(1), F(3), ...[1, 2, 3].map(() => A('', T('mill')))]);
    g.ps[0].deck = g.ps[0].deck.slice(0, 1); // 相手（P1）の山札は残り1枚
    assert.equal(g.pending.kind, 'trigger');
    levelStep(g, lv);
    for (let k = 0; k < 5 && g.pending; k++) levelStep(g, lv); // 誘発のコストを払う
    assert.equal(g.winner, 1, lv);
  }
});

test('「やさしい」：相手の番に先のルートを組んでおき、形が変わらなければその通りに、変わっていれば組み直して最後まで戦える', async () => {
  const { routeStep, ponder } = await import('../bot/route.js');
  const { createGame, actor, endTurn } = await import('../engine/game.js');
  const { TEMPLATES } = await import('../engine/templates.js');
  const start = (a, b) => createGame([{ deckName: 'A', cards: TEMPLATES[a].cards, ctl: 'bot' }, { deckName: 'B', cards: TEMPLATES[b].cards, ctl: 'bot' }], { first: 0, rng: () => 0.3 });
  const strip = g => JSON.stringify({ ...g, route: null });
  // 考えても対戦の状態は変わらない。相手が何もしなければ、組んだ手順をそのまま使う
  const g = start(0, 3), before = strip(g), step = ponder(g, 1);
  let n = 0; while (!step() && n++ < 500);
  assert.equal(strip(g), before);
  const plan = g.route[1].rest[0].q.map(m => m.u);
  endTurn(g); const used = [];
  for (let k = 0; k < 40 && g.cur === 1; k++) { const free = !g.pending && !g.res, q = g.route[1].t === g.turn ? g.route[1].q : g.route[1].rest[0].q; if (free && q[0]) used.push(q[0].u); routeStep(g); }
  assert.deepEqual(used, plan);
  // ルートBOTどうしで決着まで
  for (const [a, b] of [[5, 0], [4, 1], [2, 3]]) {
    const m = start(a, b); let k = 0, slow = 0, t = 0;
    while (m.winner == null && k++ < 3000) { if (m.turn !== t) { t = m.turn; const s = ponder(m, 1 - m.cur); let c = 0; while (!s() && c++ < 500); } const at = Date.now(); routeStep(m); slow = Math.max(slow, Date.now() - at); }
    assert.notEqual(m.winner, null); assert.ok(slow < 1000, `1手が ${slow}ms`);
  }
});

test('「つよい」：ルートを少しずつ選べて、考えても対戦の状態は変わらない。選んだ後は待たずに打てる', async () => {
  const { plan, navStep } = await import('../bot/nav.js');
  const { createGame } = await import('../engine/game.js');
  const { TEMPLATES } = await import('../engine/templates.js');
  const g = createGame([{ deckName: 'A', cards: TEMPLATES[0].cards, ctl: 'bot' }, { deckName: 'B', cards: TEMPLATES[3].cards, ctl: 'bot' }], { first: 0, rng: () => 0.3 });
  const strip = x => JSON.stringify({ ...x, nav: null }), before = strip({ ...g, nav: null });
  const step = plan(g, 'hard'); let n = 0; while (!step() && n++ < 5000);
  assert.ok(n > 5); assert.equal(strip(g), before);
  assert.equal(plan(g, 'hard')(), true); // もう選んである
  const q = g.nav.q.length; navStep(g, 'hard'); assert.ok(q === 0 ? g.cur === 1 : g.nav.q.length === q - 1);
});
