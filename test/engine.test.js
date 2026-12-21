// engine のテスト： node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cfg, setCfg, DEF_CFG, costOf, cCost, autoName, T, F, A, normalizeCard } from '../engine/rules.js';
import { TEMPLATES } from '../engine/templates.js';
import { createGame, me, opp, draw, endTurn, tryPlay, chooseTexts, confirmPick, fireIdx } from '../engine/game.js';
import { simulate } from '../sim/simulate.js';

// 決まった順に値を返す乱数（先攻などを固定する）
const fixedRng = () => 0.1;
// 山札の上から並べたカードで対戦を作る。足りない分は場のカード（赤）で埋める
const deckOf = cards => [...cards, ...Array(20 - cards.length).fill(0).map(() => F(1))];
const game = (c1, c2, opts = {}) => createGame([
  { deckName: 'A', cards: deckOf(c1) }, { deckName: 'B', cards: deckOf(c2) },
], { rng: fixedRng, first: 0, ...opts });
const uidOf = (p, z, name) => p[z].find(c => c.name === name).uid;

test('テンプレートはすべて20枚', () => {
  for (const t of TEMPLATES) assert.equal(t.cards.length, 20, t.name);
});

test('コスト：無編集0、枚数+1、テキスト追加+1', () => {
  setCfg(DEF_CFG);
  assert.equal(cCost(A('', T('mill'))), 0);
  assert.equal(cCost(A('', T('mill', 3))), 2);
  assert.equal(cCost(A('', T('mill'), T('draw'))), 1);
  assert.equal(cCost(A('', T('lock', 1, { period: 'long' }))), 1);
  assert.equal(cCost(F(1, { rainbow: true, resist: true })), 2);
  // 発動するテキストの分だけ数える
  const c = A('', T('mill', 2), T('bexile'));
  assert.equal(costOf(c, [0]), 1);
  assert.equal(costOf(c, [1]), 0);
  assert.equal(costOf(c, [0, 1]), 2);
});

test('コストの数値の変更が反映される', () => {
  setCfg({ ...DEF_CFG, addText: 3 });
  assert.equal(cCost(A('', T('mill'), T('draw'))), 3);
  setCfg(DEF_CFG);
  assert.equal(cfg.addText, 1);
});

test('自動の名前', () => {
  assert.equal(autoName(A('', T('mill', 3), T('lock', 1, { period: 'long' }))), '三連削り・長封じ');
  assert.equal(autoName(F(2, { rainbow: true, resist: true })), '堅牢な万色の場');
  assert.equal(autoName(F(3)), '青の場');
});

test('読み込んだカードを正しい形に直す', () => {
  const c = normalizeCard({ type: 'atk', texts: [{ v: 'mill', n: 9 }, { v: 'unknown' }], color: 7 });
  assert.equal(c.texts.length, 1);
  assert.equal(c.texts[0].n, 4);
  assert.equal(c.color, 1);
  assert.equal(c.name, '四連削り');
});

test('初期手札は2枚、ドローは1ターン1回', () => {
  const g = game([], []);
  assert.equal(me(g).hand.length, 2);
  draw(g); draw(g);
  assert.equal(me(g).hand.length, 3);
  assert.equal(me(g).deck.length, 17);
});

test('色が足りないテキストは発動しない', () => {
  const g = game([F(1), A('二刀', T('mill'), T('bexile'))], []);
  const p = me(g);
  tryPlay(g, 'hand', uidOf(p, 'hand', '赤の場'));
  const c = p.hand.find(x => x.name === '二刀');
  assert.deepEqual(fireIdx(p, c), [0]); // 紫がないので「山札の下を除外」は発動しない
  tryPlay(g, 'hand', c.uid);
  assert.equal(opp(g).deck.length, 17); // 削る1枚だけ
  assert.equal(opp(g).exile.length, 0);
  assert.equal(p.exile.length, 1); // 使ったカードは除外
});

test('コストは手札から墓地へ。墓地のカードは使える', () => {
  const g = game([F(1), A('連撃', T('mill', 2)), A('強襲', T('mill'))], []);
  const p = me(g);
  draw(g);
  tryPlay(g, 'hand', uidOf(p, 'hand', '赤の場'));
  tryPlay(g, 'hand', uidOf(p, 'hand', '連撃'));
  assert.equal(g.pending.kind, 'cost');
  g.pending.sel = [uidOf(p, 'hand', '強襲')];
  confirmPick(g);
  assert.equal(opp(g).deck.length, 16);
  assert.equal(p.grave[0].name, '強襲');
  tryPlay(g, 'grave', p.grave[0].uid); // 墓地から使う
  assert.equal(opp(g).deck.length, 15);
});

test('発動するテキストを選べる', () => {
  const g = game([F(1), A('掘削', T('mill'), T('mill', 2))], []);
  const p = me(g);
  tryPlay(g, 'hand', uidOf(p, 'hand', '赤の場'));
  tryPlay(g, 'hand', uidOf(p, 'hand', '掘削'));
  assert.equal(g.pending.kind, 'texts');
  chooseTexts(g, [0]); // 1つ目だけならコスト0
  assert.equal(g.pending, null);
  assert.equal(opp(g).deck.length, 17);
});

test('ロックは期間が切れると解ける', () => {
  const g = game([F(1), F(3), A('封印', T('lock', 1, { period: 'long' }))], [F(2)]);
  // P1：場を2枚出す。P2：場を1枚出す。P1：止める
  const p1 = me(g);
  draw(g);
  tryPlay(g, 'hand', uidOf(p1, 'hand', '赤の場'));
  tryPlay(g, 'hand', uidOf(p1, 'hand', '青の場'));
  endTurn(g);
  const p2 = me(g);
  tryPlay(g, 'hand', uidOf(p2, 'hand', '紫の場'));
  endTurn(g);
  draw(g); // コスト1を払う手札
  tryPlay(g, 'hand', uidOf(p1, 'hand', '封印'));
  assert.equal(g.pending.kind, 'cost');
  g.pending.sel = [p1.hand.find(c => c.name !== '封印').uid];
  confirmPick(g);
  assert.equal(g.pending.act, 'lock');
  g.pending.sel = [p2.field[0].card.uid];
  confirmPick(g);
  assert.ok(p2.field[0].lock);
  endTurn(g); // P2のターン：まだ止まっている
  assert.ok(p2.field[0].lock);
  endTurn(g); // P2のターン終了で解ける
  assert.equal(p2.field[0].lock, null);
});

test('相手の山札を0枚にすると勝つ', () => {
  const g = game([F(1), A('猛襲', T('mill', 4))], []);
  opp(g).deck.splice(0, 14); // 相手の山札を4枚にする
  const p = me(g);
  draw(g);
  tryPlay(g, 'hand', uidOf(p, 'hand', '赤の場'));
  p.hand.push(...p.deck.splice(0, 3)); // コスト3を払う手札を用意する
  tryPlay(g, 'hand', uidOf(p, 'hand', '猛襲'));
  assert.equal(g.pending.kind, 'cost');
  g.pending.sel = p.hand.filter(c => c.name !== '猛襲').slice(0, 3).map(c => c.uid);
  confirmPick(g);
  assert.equal(g.winner, 0);
});

test('両者が3ターン続けて何もしなければ引き分け（仮の処理）', () => {
  const g = game([], []);
  for (let k = 0; k < 6; k++) endTurn(g);
  assert.equal(g.winner, -1);
});

test('シミュレーションが最後まで回る', () => {
  const r = simulate([TEMPLATES[0], TEMPLATES[1]], 20);
  assert.equal(r.w[0] + r.w[1] + r.draw, 20);
});

test('コストを払えないカードは使えない', () => {
  const g = game([F(1), A('猛襲', T('mill', 4))], []);
  const p = me(g);
  tryPlay(g, 'hand', uidOf(p, 'hand', '赤の場'));
  tryPlay(g, 'hand', uidOf(p, 'hand', '猛襲'));
  assert.equal(g.pending, null);
  assert.equal(opp(g).deck.length, 18);
});
