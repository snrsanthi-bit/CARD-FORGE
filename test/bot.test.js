// bot の判断のテスト： node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { T, F, A, AT } from '../engine/rules.js';
import { createGame, endTurn, tryPlay } from '../engine/game.js';
import { decideTrigger } from '../bot/bot.js';

const deckOf = cards => [...cards, ...Array(20 - cards.length).fill(0).map(() => F(2))];
const game = (c1, c2) => createGame([{ deckName: 'A', cards: deckOf(c1), ctl: 'bot' }, { deckName: 'B', cards: deckOf(c2), ctl: 'bot' }], { rng: () => 0.1, first: 0 });

test('自分のターン：手札の場を置けばもっと強く撃てるなら、誘発せずに待つ', () => {
  // 初期手札：赤の場・青の場。1ターン目は赤だけ置き、青は手札に残す
  // 3ターン目のドローで誘発カード「赤：削る1／青：引かせる3」を引く
  const g = game([F(1), F(3), F(2), AT('二刀', T('mill'), T('force', 3))], []);
  const p1 = g.ps[0];
  tryPlay(g, 'hand', p1.hand.find(c => c.name === '赤の場').uid);
  endTurn(g); endTurn(g);
  assert.equal(g.pending.kind, 'trigger');
  p1.hand.push(...[1, 2, 3, 4].map(() => A('', T('mill')))); // 後で払うための手札
  // 今：赤の「削る1」だけ（コスト0）。待つ：青も置いて両方撃てる（コスト4）→ 待つほうが得
  assert.equal(decideTrigger(g, g.pending), null);
});

test('自分のターン：待っても変わらないなら、コスト0のうちに誘発する', () => {
  const g = game([F(1), F(2), F(2), AT('誘発削り', T('mill', 2))], []);
  const p1 = g.ps[0];
  tryPlay(g, 'hand', p1.hand.find(c => c.name === '赤の場').uid);
  endTurn(g); endTurn(g);
  assert.equal(g.pending.kind, 'trigger');
  const pl = decideTrigger(g, g.pending);
  assert.ok(pl);
  assert.deepEqual(pl.S, [0]);
});
