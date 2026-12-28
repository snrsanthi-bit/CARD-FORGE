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
  const { smartStep } = await import('../bot/smart.js');
  const { createGame, actor } = await import('../engine/game.js');
  const { TEMPLATES } = await import('../engine/templates.js');
  for (const lv of ['hard', 'max']) {
    const g = createGame([{ deckName: 'A', cards: TEMPLATES[0].cards, ctl: 'bot' }, { deckName: 'B', cards: TEMPLATES[3].cards, ctl: 'bot' }], { first: 0, rng: () => 0.3 });
    let guard = 0, slow = 0;
    while (g.winner == null && guard++ < 3000) { const t = Date.now(); actor(g) === 0 ? smartStep(g, lv) : botStep(g); slow = Math.max(slow, Date.now() - t); }
    assert.notEqual(g.winner, null);
    assert.ok(slow < 2000, `${lv} の1手が ${slow}ms`);
  }
});

test('誘発で使えば勝てるなら、BOTは必ず使う（ふつう・つよい・最強）', async () => {
  const { smartStep } = await import('../bot/smart.js');
  for (const lv of ['normal', 'hard', 'max']) {
    const g = forced({ ...AT('とどめ', T('mill', 2)), uid: 'w1' }, [F(1)], [F(1), F(3), ...[1, 2, 3].map(() => A('', T('mill')))]);
    g.ps[0].deck = g.ps[0].deck.slice(0, 1); // 相手（P1）の山札は残り1枚
    assert.equal(g.pending.kind, 'trigger');
    lv === 'normal' ? botStep(g) : smartStep(g, lv);
    for (let k = 0; k < 5 && g.pending; k++) lv === 'normal' ? botStep(g) : smartStep(g, lv); // 誘発のコストを払う
    assert.equal(g.winner, 1, lv);
  }
});
