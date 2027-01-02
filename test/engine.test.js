import { encodeDeck, decodeDeck } from '../engine/deckcode.js';
// engine のテスト： node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cfg, setCfg, DEF_CFG, costOf, cCost, autoName, T, F, A, AT, normalizeCard, deckProblem, trigPayOf, isStop, reflPay } from '../engine/rules.js';
import { TEMPLATES } from '../engine/templates.js';
import { createGame, me, opp, endTurn, tryPlay, chooseTexts, confirmPick, cancelPending, fireIdx, useTrigger, costP, useReflect } from '../engine/game.js';
import { VERBS } from '../engine/rules.js';
import { simulate } from '../sim/simulate.js';

// 決まった順に値を返す乱数（先攻などを固定する）
const fixedRng = () => 0.1;
// 山札の上から並べたカードで対戦を作る。足りない分は場のカード（赤）で埋める
const deckOf = cards => [...cards, ...Array(20 - cards.length).fill(0).map(() => F(1))];
const game = (c1, c2, opts = {}) => createGame([
  { deckName: 'A', cards: deckOf(c1) }, { deckName: 'B', cards: deckOf(c2) },
], { rng: fixedRng, first: 0, ...opts });
const uidOf = (p, z, name) => p[z].find(c => c.name === name).uid;
// カードを使い、コストがかかれば手札の後ろのカードから払う（攻撃カードは最低1かかる）
function use(g, p, name, z = 'hand') {
  const uid = uidOf(p, z, name);
  tryPlay(g, z, uid);
  if (g.pending?.kind === 'cost') { g.pending.sel = p.hand.filter(c => c.uid !== uid).slice(-g.pending.need).map(c => c.uid); confirmPick(g); }
}

test('テンプレートはすべて20枚', () => {
  for (const t of TEMPLATES) assert.equal(deckProblem(t.cards), null, t.name);
});

test('20枚ちょうどでないデッキは対戦に使えない', () => {
  assert.match(deckProblem(TEMPLATES[0].cards.slice(0, 19)), /19枚/);
  assert.match(deckProblem([...TEMPLATES[0].cards, F(1)]), /21枚/);
});

test('コスト：攻撃カードは最低1、枚数+1、テキスト追加+1、引くは+1', () => {
  setCfg(DEF_CFG);
  assert.equal(cCost(A('', T('mill'))), 1);
  assert.equal(cCost(A('', T('mill', 2))), 1);
  assert.equal(cCost(A('', T('draw'))), 1);
  assert.equal(cCost(A('', T('draw', 2))), 2);
  assert.equal(cCost(F(1)), 0); // 場のカードは0のまま
  assert.equal(cCost(A('', T('mill', 3))), 2);
  assert.equal(cCost(A('', T('mill'), T('draw'))), 2);
  assert.equal(cCost(A('', T('lock', 1, { period: 'long' }))), 1);
  assert.equal(cCost(F(1, { adds: [3], resist: true })), 2);
  assert.equal(cCost(F(1, { adds: [2, 3] })), 2);
  // 発動するテキストの分だけ数える
  const c = A('', T('mill', 2), T('bexile'));
  assert.equal(costOf(c, [0]), 1);
  assert.equal(costOf(c, [1]), 0);
  assert.equal(costOf(c, [0, 1]), 2);
});

test('コストの数値の変更が反映される', () => {
  setCfg({ ...DEF_CFG, addText: 3 });
  assert.equal(cCost(A('', T('mill'), T('draw'))), 4);
  setCfg(DEF_CFG);
  assert.equal(cfg.addText, 1);
});

test('自動の名前', () => {
  assert.equal(autoName(A('', T('mill', 3), T('lock', 1, { period: 'long' }))), '三連削り・長封じ');
  assert.equal(autoName(F(1, { adds: [3], resist: true })), '堅牢な赤青の場');
  assert.equal(autoName(F(3)), '青の場');
});

test('旧形式の「何色としても使える」は、残りの色を全部足した場として読み込む', () => {
  const c = normalizeCard({ type: 'field', color: 2, rainbow: true });
  assert.deepEqual(c.adds, [1, 3]);
  assert.equal(c.name, '紫赤青の場');
});

test('色を足した場のカードは、全部の色を同時に出す（1枚で2色の効果を撃てる）', () => {
  const g = game([F(1, { adds: [3] }), A('足止め', T('lock'))], [F(2)]);
  const p1 = me(g);
  tryPlay(g, 'hand', uidOf(p1, 'hand', '赤青の場')); // コスト1：手札（1ターン目に引いた1枚）から払う
  assert.equal(g.pending.kind, 'cost');
  g.pending.sel = [p1.hand.find(c => c.name !== '赤青の場' && c.name !== '足止め').uid];
  confirmPick(g);
  const c = p1.hand.find(x => x.name === '足止め');
  assert.deepEqual(fireIdx(p1, c), [0]); // 赤＋青の「止める」が1枚で撃てる
});

test('読み込んだカードを正しい形に直す', () => {
  const c = normalizeCard({ type: 'atk', texts: [{ v: 'mill', n: 9 }, { v: 'unknown' }], color: 7 });
  assert.equal(c.texts.length, 1);
  assert.equal(c.texts[0].n, 4);
  assert.equal(c.color, 1);
  assert.equal(c.name, '四連削り');
});

test('初期手札は2枚、ターン開始時に1枚ドロー（必須）', () => {
  const g = game([], []);
  assert.equal(me(g).hand.length, 3); // 先攻も1ターン目に引く
  assert.equal(me(g).deck.length, 17);
  assert.equal(opp(g).hand.length, 2);
  endTurn(g);
  assert.equal(me(g).hand.length, 3);
  assert.equal(me(g).deck.length, 17);
});

test('最後の1枚を引くと山札が0枚になって負ける（詰み状態にならない）', () => {
  const g = game([], []);
  endTurn(g);           // P2のターン
  opp(g).deck.splice(1); // P1の山札を1枚にする
  endTurn(g);           // P1のターン開始で強制ドロー → 0枚
  assert.equal(g.winner, 1);
});

test('色が足りないテキストは発動しない', () => {
  const g = game([F(1), A('二刀', T('mill'), T('bexile'))], []);
  const p = me(g);
  tryPlay(g, 'hand', uidOf(p, 'hand', '赤の場'));
  const c = p.hand.find(x => x.name === '二刀');
  assert.deepEqual(fireIdx(p, c), [0]); // 紫がないので「山札の下を除外」は発動しない
  use(g, p, '二刀');
  assert.equal(opp(g).deck.length, 17); // 削る1枚だけ
  assert.equal(opp(g).exile.length, 0);
  assert.equal(p.exile.length, 1); // 使ったカードは除外
});

test('コストは手札から墓地へ。墓地のカードは使える', () => {
  const g = game([F(1), A('連撃', T('mill', 2)), A('強襲', T('mill'))], []);
  const p = me(g);
  tryPlay(g, 'hand', uidOf(p, 'hand', '赤の場'));
  tryPlay(g, 'hand', uidOf(p, 'hand', '連撃'));
  assert.equal(g.pending.kind, 'cost');
  g.pending.sel = [uidOf(p, 'hand', '強襲')];
  confirmPick(g);
  assert.equal(opp(g).deck.length, 16);
  assert.equal(p.grave[0].name, '強襲');
  p.hand.push(p.deck.shift()); // 墓地から使うときもコスト1がかかる
  use(g, p, '強襲', 'grave');
  assert.equal(opp(g).deck.length, 15);
});

test('発動するテキストを選べる', () => {
  const g = game([F(1), A('掘削', T('mill'), T('mill', 2))], []);
  const p = me(g);
  tryPlay(g, 'hand', uidOf(p, 'hand', '赤の場'));
  tryPlay(g, 'hand', uidOf(p, 'hand', '掘削'));
  assert.equal(g.pending.kind, 'texts');
  chooseTexts(g, [0]); // 1つ目だけならコスト1（2つとも撃つなら2）
  assert.equal(g.pending.need, 1);
  g.pending.sel = [p.hand.find(c => c.name !== '掘削').uid]; confirmPick(g);
  assert.equal(opp(g).deck.length, 17);
});

test('ロックは期間が切れると解ける', () => {
  const g = game([F(1), F(3), A('封印', T('lock', 1, { period: 'long' }))], [F(2)]);
  // P1：場を2枚出す。P2：場を1枚出す。P1：止める
  const p1 = me(g);
  tryPlay(g, 'hand', uidOf(p1, 'hand', '赤の場'));
  tryPlay(g, 'hand', uidOf(p1, 'hand', '青の場'));
  endTurn(g);
  const p2 = me(g);
  tryPlay(g, 'hand', uidOf(p2, 'hand', '紫の場'));
  endTurn(g); // ターン開始のドローでコスト1を払う手札が来る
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
  tryPlay(g, 'hand', uidOf(p, 'hand', '赤の場'));
  p.hand.push(...p.deck.splice(0, 3)); // コスト3を払う手札を用意する
  tryPlay(g, 'hand', uidOf(p, 'hand', '猛襲'));
  assert.equal(g.pending.kind, 'cost');
  g.pending.sel = p.hand.filter(c => c.name !== '猛襲').slice(0, 3).map(c => c.uid);
  confirmPick(g);
  assert.equal(g.winner, 0);
});

// 戻す：手札に card、除外に3枚（除0〜除2）がある場面で使い、山札の一番下に戻った名前を返す
function returned(color, card, prep) {
  const g = game([F(color), card], []), p = me(g);
  use(g, p, F(color).name);
  p.hand.push(...p.deck.splice(0, 5));
  p.exile.push(...[0, 1, 2].map(i => ({ ...A('除' + i, T('mill')), uid: 'x' + i })));
  if (prep) prep(g);
  use(g, p, card.name);
  if (g.pending?.kind === 'pick') { g.pending.sel = g.ps[g.pending.src[0]][g.pending.src[1]].slice(0, g.pending.need).map(c => c.uid); confirmPick(g); }
  assert.equal(g.pending, null);
  assert.equal(p.grave.some(c => c.name.startsWith('除')), false);
  return p.deck.map(c => c.name).filter(n => n.startsWith('除'));
}
const R = t => ({ ...t, ret: true });

test('戻す：動かした枚数だけ、自分の除外から新しい順に山札の下へ', () => {
  assert.deepEqual(returned(1, A('削', R(T('mill', 2)))), ['除1', '除2']);
  assert.deepEqual(returned(3, A('引', R(T('draw', 2)))), ['除1', '除2']);
  assert.deepEqual(returned(3, A('押', R(T('force', 1)))), ['除2']);
  // 相手の墓地が1枚なら、除外3でも戻るのは1枚
  assert.deepEqual(returned(2, A('掃', R(T('gexile', 3))), g => g.ps[1].grave.push({ ...F(1), uid: 'g1' })), ['除2']);
  // 任意に選ぶ除外でも、選んだ枚数だけ戻る
  assert.deepEqual(returned(2, A('選', R(T('gexile', 1, { sel: 'any' }))), g => g.ps[1].grave.push({ ...F(1), uid: 'g1' }, { ...F(1), uid: 'g2' })), ['除2']);
});

test('戻す：数えるのは、戻すを付けたテキストの分だけ', () => {
  const g = game([F(1), A('二段', R(T('mill')), T('mill', 2))], []), p = me(g);
  use(g, p, '赤の場');
  p.hand.push(...p.deck.splice(0, 5));
  p.exile.push(...[0, 1, 2].map(i => ({ ...A('除' + i, T('mill')), uid: 'x' + i })));
  tryPlay(g, 'hand', uidOf(p, 'hand', '二段')); chooseTexts(g, [0, 1]);
  g.pending.sel = p.hand.filter(c => c.name !== '二段').slice(0, g.pending.need).map(c => c.uid); confirmPick(g);
  assert.equal(opp(g).deck.length, 15);
  assert.equal(p.deck.filter(c => c.name.startsWith('除')).length, 1);
  assert.equal(p.deck.at(-1).name, '除2'); // 山札の一番下
});

test('誘発と戻すは、1つのテキストにどちらか片方だけ。止めるには戻すを付けられない', () => {
  const c = normalizeCard({ type: 'atk', auto: true, texts: [{ ...T('mill'), trig: true, ret: true }, R(T('lock')), R(T('mill', 2))] });
  assert.deepEqual(c.texts.map(t => [!!t.trig, !!t.ret]), [[true, false], [false, false], [false, true]]);
  assert.equal(cCost(A('', R(T('mill', 2)))), 2);
});

test('旧形式の動詞「戻す」は「引く」として読む', () => {
  const c = normalizeCard({ type: 'atk', auto: true, texts: [{ v: 'recycle', n: 2, trig: true }] });
  assert.equal(c.texts[0].v, 'draw'); assert.equal(c.texts[0].n, 2); assert.ok(c.texts[0].trig);
});

test('軽減の場があっても攻撃カードは最低1（タダで撃ち続けるループができない）', () => {
  const P = { field: [F(2, { fx: 'disc' })].map(card => ({ card, lock: null })), hand: [] };
  assert.equal(costP(P, A('', R(T('bexile'))), [0]), 1);
  assert.equal(costP(P, A('', T('bexile')), [0]), 1);
});

test('シミュレーションが最後まで回り、テンプレート同士で引き分け（詰み）が起きない', () => {
  for (const a of TEMPLATES) for (const b of TEMPLATES) {
    if (a === b) continue;
    const r = simulate([a, b], 30);
    assert.equal(r.w[0] + r.w[1] + r.draw, 30);
    assert.equal(r.draw, 0, `${a.name} 対 ${b.name}`);
  }
});

test('コストを払えないカードは使えない', () => {
  const g = game([F(1), A('猛襲', T('mill', 4))], []);
  const p = me(g);
  tryPlay(g, 'hand', uidOf(p, 'hand', '赤の場'));
  tryPlay(g, 'hand', uidOf(p, 'hand', '猛襲'));
  assert.equal(g.pending, null);
  assert.equal(opp(g).deck.length, 18);
});

// ---- 誘発（場の色の条件なし） ----
test('誘発はテキストごと。自分で使うと、誘発を付けたテキスト1つにつき+2', () => {
  assert.equal(cCost(AT('', T('mill'))), 2);
  assert.equal(cCost(A('', { ...T('mill'), trig: true }, T('gexile'))), 3); // テキスト追加+1、誘発1つ+2
  assert.equal(costOf(A('', { ...T('mill'), trig: true }, T('gexile')), [1]), 0); // 誘発のないテキストだけなら+2はかからない
  assert.equal(autoName(AT('', T('mill', 2))), '誘発・二連削り');
});

// P1は赤と青が場にあり、手札に「誘い」（青：n枚引かせる）。P2の山札の一番上に top を置く
function forceScene(top, n = 1, p2field = []) {
  const g = game([F(1), F(3), A('誘い', T('force', n))], []);
  const p1 = g.ps[0], p2 = g.ps[1];
  const take = name => p1.hand.splice(p1.hand.findIndex(c => c.name === name), 1)[0];
  p1.field.push({ card: take('赤の場'), lock: null }, { card: take('青の場'), lock: null });
  p1.hand.push(...p1.deck.splice(0, 4)); // コストを払う手札
  p2.deck.unshift(...top);
  p2.field.push(...p2field.map(card => ({ card, lock: null })));
  return { g, p1, p2 };
}

test('自分のターンのドローでは誘発しない（ターン開始・自分の「引く」）', () => {
  const g = game([F(3), A('補給', T('draw')), F(1), AT('誘発削り', T('mill', 2)), AT('誘発削り', T('mill', 2))], []);
  const p1 = me(g);
  tryPlay(g, 'hand', uidOf(p1, 'hand', '青の場'));
  p1.hand.push({ ...F(2), uid: 'pay' }); // コスト1用
  tryPlay(g, 'hand', uidOf(p1, 'hand', '補給')); g.pending.sel = ['pay']; confirmPick(g); // 自分の「引く」で誘発カードを引く
  assert.equal(g.pending, null);
  endTurn(g); endTurn(g); // 3ターン目のドローでも誘発カードを引く
  assert.equal(g.pending, null);
  assert.equal(p1.hand.filter(c => c.name === '誘発削り').length, 2);
});

// 誘発で使い、コストは手札の一番上（選んだ順）で払う
function fire(g, on) {
  useTrigger(g, true);
  if (g.pending?.kind === 'texts') chooseTexts(g, on || [g.pending.fi[0]]);
  assert.equal(g.pending.kind, 'cost');
  assert.equal(g.pending.need, 1);
  g.pending.sel = [g.ps[g.pending.who].hand[0].uid]; confirmPick(g);
}

test('相手のターン中に引かされたら、手札を1枚払って誘発できる', () => {
  const { g, p1, p2 } = forceScene([AT('誘発削り', T('mill', 2))], 1, [F(1)]);
  use(g, p1, '誘い');
  assert.equal(g.pending.kind, 'trigger');
  assert.equal(g.pending.who, 1);
  const before = p1.deck.length, hand = p2.hand.length, grave = p2.grave.length;
  fire(g);
  assert.equal(p1.deck.length, before - 2);
  assert.equal(p2.hand.length, hand - 2); // 誘発カード自身と、コストの1枚
  assert.equal(p2.grave.length, grave + 1);
  assert.equal(p2.hand.some(c => c.name === '誘発削り'), false); // 手札から出て除外へ
  assert.equal(p2.exile.at(-1).name, '誘発削り');
});

test('誘発は任意：使わなければ手札に残り、自分で使うときは誘発分のコストがかかる', () => {
  const { g, p1, p2 } = forceScene([AT('誘発削り', T('mill'))], 1, [F(1)]);
  use(g, p1, '誘い');
  useTrigger(g, false);
  assert.ok(p2.hand.some(c => c.name === '誘発削り'));
  endTurn(g);
  tryPlay(g, 'hand', uidOf(p2, 'hand', '誘発削り'));
  assert.equal(g.pending.kind, 'cost');
  assert.equal(g.pending.need, 2);
});

test('誘発で使うと、誘発を付けたテキストだけ発動する', () => {
  const { g, p1, p2 } = forceScene([A('半誘発', { ...T('mill', 2), trig: true }, T('gexile', 2))], 1, [F(1), F(2)]);
  p1.grave.push(F(1), F(1));
  use(g, p1, '誘い');
  assert.equal(g.pending.kind, 'trigger');
  const deck = p1.deck.length, grave = p1.grave.length;
  fire(g);
  assert.equal(p1.deck.length, deck - 2); // 削る2（誘発あり）は発動
  assert.equal(p1.grave.length, grave + 2); // 削った2枚が墓地へ。墓地除外（誘発なし）は発動しない
});

test('削られて墓地へ行った誘発カードも、その場で誘発できる', () => {
  const g = game([F(1), A('削り', T('mill', 2))], []);
  const p1 = g.ps[0], p2 = g.ps[1];
  p1.field.push({ card: p1.hand.splice(p1.hand.findIndex(c => c.type === 'field'), 1)[0], lock: null });
  p1.hand.push(p1.deck.shift());
  p2.deck.unshift({ ...F(1), uid: 't1' }, { ...AT('撃ち返し', T('mill', 2)), uid: 't2' });
  p2.field.push({ card: F(1), lock: null });
  tryPlay(g, 'hand', uidOf(p1, 'hand', '削り'));
  if (g.pending.kind === 'cost') { g.pending.sel = [p1.hand.find(c => c.name !== '削り').uid]; confirmPick(g); }
  assert.equal(g.pending.kind, 'trigger');
  assert.equal(g.pending.zone, 'grave');
  assert.equal(p2.grave.length, 2); // 1枚目と、誘発カード（2枚目）まで削ったところで止まる
  const before = p1.deck.length;
  fire(g);
  assert.equal(p1.deck.length, before - 2);
  assert.equal(p2.exile.at(-1).name, '撃ち返し');
});

test('山札の下から除外された誘発カードも誘発できる。使わなければ除外のまま', () => {
  const g = game([F(2), A('底抜き', T('bexile'))], []);
  const p1 = g.ps[0], p2 = g.ps[1];
  p1.field.push({ card: p1.hand.splice(p1.hand.findIndex(c => c.type === 'field'), 1)[0], lock: null });
  p2.deck.push({ ...AT('撃ち返し', T('mill')), uid: 't3' });
  p2.field.push({ card: F(1), lock: null }); // 撃ち返し（赤）を撃てる色
  use(g, p1, '底抜き');
  assert.equal(g.pending.kind, 'trigger');
  assert.equal(g.pending.zone, 'exile');
  useTrigger(g, false);
  assert.equal(p2.exile.at(-1).name, '撃ち返し');
});

const PF = (...fs) => ({ field: fs.map(card => ({ card, lock: null })) });
test('軽減の場があれば、その色を使うカードのコスト-1（色ごと・重ならない）', () => {
  const c = A('', T('mill', 3)), two = A('', T('mill', 2), T('gexile', 2)), D = (k, o) => F(k, { fx: 'disc', ...o });
  assert.equal(costP(PF(F(1), F(1)), c, [0]), 2); // ノーマルは何枚あっても軽減なし
  assert.equal(costP(PF(D(1)), c, [0]), 1);
  assert.equal(costP(PF(D(1), D(1)), A('', T('mill', 4)), [0]), 2); // 2枚あっても-1（3→2）
  assert.equal(costP(PF(F(1), D(2, { adds: [1] })), c, [0]), 2); // 軽減は基本の色（紫）だけ
  assert.equal(costP(PF(D(1), D(2)), two, [0, 1]), 1); // 赤と紫で-2（3→1）
  const locked = PF(D(1)); locked.field[0].lock = { exp: 99 };
  assert.equal(costP(locked, c, [0]), 2); // 止められた場は働かない
});

test('場の効果はどちらか1つで+1。名前に付き、以前のデッキの場はノーマルになる', () => {
  assert.equal(cCost(F(1)), 0);
  assert.equal(cCost(F(1, { fx: 'disc' })), 1);
  assert.equal(cCost(F(1, { fx: 'abil', adds: [3] })), 2);
  assert.equal(autoName(F(2, { fx: 'disc' })), '軽減の紫の場');
  assert.equal(autoName(F(2, { fx: 'abil', resist: true })), '能力の堅牢な紫の場');
  assert.equal('fx' in normalizeCard({ type: 'field', color: 1 }), false);
  assert.equal('fx' in normalizeCard({ type: 'field', color: 1, fx: 'constructor' }), false);
  assert.equal('fx' in normalizeCard({ type: 'atk', fx: 'disc', texts: [T('mill')] }), false);
});

// 能力の場を置いてから、相手のターンを挟んで自分のターンを始める
function abilScene(fields, setup = () => {}) {
  const g = createGame([1, 2].map(k => ({ deckName: 'D' + k, cards: Array.from({ length: 20 }, () => F(1)), ctl: 'human' })), { first: 0, rng: () => 0.5 });
  const [p1, p2] = g.ps; p1.field = fields.map((card, i) => ({ card: { ...card, uid: 'f' + i }, lock: null }));
  endTurn(g); setup(g, p1, p2); const at = { d1: p1.deck.length, h1: p1.hand.length, d2: p2.deck.length, g2: p2.grave.length, x2: p2.exile.length };
  endTurn(g); return { g, p1, p2, at };
}
const AB = k => F(k, { fx: 'abil' });
test('赤の能力：自分のターン開始時に相手の山札を1枚削る（2枚置いても1回分）', () => {
  const { p1, p2, at } = abilScene([AB(1), AB(1)]);
  assert.equal(p2.deck.length, at.d2 - 1); assert.equal(p2.grave.length, 1);
  assert.equal(p1.deck.length, at.d1 - 1); // 自分のドローはいつもどおり
});
test('紫の能力：相手の墓地の一番古い1枚を除外。空なら山札の下から1枚', () => {
  const a = abilScene([AB(2)], (g, p1, p2) => { p2.grave.push({ ...A('古い', T('mill')), uid: 'o1' }, { ...A('新しい', T('mill')), uid: 'o2' }); });
  assert.deepEqual(a.p2.grave.map(c => c.name), ['新しい']); assert.equal(a.p2.deck.length, a.at.d2);
  const b = abilScene([AB(2)]);
  assert.equal(b.p2.deck.length, b.at.d2 - 1); assert.equal(b.p2.exile.length, 1);
});
test('青の能力：1枚多く引く。引いて山札が0枚になれば負け', () => {
  const { p1, at } = abilScene([AB(3)]);
  assert.equal(p1.hand.length, at.h1 + 2); assert.equal(p1.deck.length, at.d1 - 2);
  assert.equal(abilScene([AB(3)], (g, p) => { p.deck.length = 2; }).g.winner, 1);
});
test('止められた場の能力は働かない', () => {
  const { p2, at } = abilScene([AB(1)], (g, p1) => { p1.field[0].lock = { exp: 99 }; });
  assert.equal(p2.deck.length, at.d2);
});
test('能力で山札から離れたカードは誘発でき、そのあと残りの開始処理（紫・ドロー）が続く', () => {
  const { g, p1, p2, at } = abilScene([AB(1), AB(2)], (g, p1, p2) => {
    p2.field.push({ card: F(1), lock: null }); p2.deck.unshift({ ...AT('撃ち返し', T('mill', 2)), uid: 'tr' });
  });
  assert.equal(g.pending.kind, 'trigger'); assert.equal(p1.hand.length, at.h1); // まだ引いていない
  fire(g);
  assert.equal(g.pending, null); assert.equal(g.res, null);
  assert.equal(p1.deck.length, at.d1 - 2 - 1); assert.equal(p1.hand.length, at.h1 + 1); // 撃ち返しで2枚、ドロー1枚
  assert.equal(p2.grave.length, 0); // 誘発のコストに払った1枚を、紫の能力が除外
  assert.equal(g.cur, 0);
});
test('赤の能力で相手の山札が0枚になれば、引く前に勝ち', () => {
  const { g } = abilScene([AB(1)], (g, p1, p2) => { p2.deck.length = 1; p1.deck.length = 1; });
  assert.equal(g.winner, 0);
});

test('捨てさせるは赤紫、除外させるは紫青', () => {
  assert.deepEqual(VERBS.hdisc.colors, [1, 2]);
  assert.deepEqual(VERBS.hexile.colors, [2, 3]);
});

test('旧形式の「カードに誘発」は、全テキストに誘発が付いたものとして読む', () => {
  const c = normalizeCard({ type: 'atk', trigger: true, auto: true, texts: [T('mill'), T('force')] });
  assert.ok(c.trigger);
  assert.ok(c.texts.every(t => t.trig));
});

test('誘発を付けたテキストが1つも発動できない（色がない）なら、誘発は出ない', () => {
  const { g, p1, p2 } = forceScene([AT('再生', T('draw', 2))]);
  use(g, p1, '誘い');
  assert.equal(g.pending, null); // 青がないので誘発しても何も起きない → 聞かずに手札へ
  assert.ok(p2.hand.some(c => c.name === '再生'));
});

test('最後に引かせた1枚が誘発カードでも、「引かせた」ログが出る', () => {
  const { g, p1, p2 } = forceScene([F(1), AT('誘発削り', T('mill'))], 2, [F(1)]);
  use(g, p1, '誘い');
  assert.equal(g.pending.kind, 'trigger');
  useTrigger(g, false);
  assert.ok(g.log.at(-1).lines.some(l => l.includes('2枚引かせた')));
});

test('誘発で引いたカードは、相手のターン中でも誘発しない（連鎖しない）', () => {
  const { g, p1, p2 } = forceScene([AT('誘発補給', T('draw', 2)), AT('誘発削り', T('mill', 2)), AT('誘発削り', T('mill', 2))], 1, [F(3)]);
  use(g, p1, '誘い');
  assert.equal(g.pending.kind, 'trigger');
  fire(g); // 自分の「引く」で誘発カードを2枚引く
  assert.equal(g.pending, null);
  assert.equal(p2.hand.filter(c => c.name === '誘発削り').length, 2);
});

// 盤面を直接組み立てる：P1は赤と青が場にあり、手札に「連撃」（青：2枚引かせる → 赤：3枚削る）。P1の山札は1枚
// P2は赤が場にあり、山札4枚（一番上が誘発付きの「撃ち返し」＝削る2）
function triggerScene() {
  const { g, p1, p2 } = forceScene([]);
  p1.hand.push({ ...A('連撃', T('force', 2), T('mill', 3)), uid: 'rg' }, ...p1.deck.splice(0, 4));
  p1.deck = p1.deck.slice(0, 1);
  p2.field.push({ card: F(1), lock: null });
  p2.deck = [{ ...AT('撃ち返し', T('mill', 2)), uid: 'kb' }, ...p2.deck.slice(0, 3)];
  return { g, p1, p2 };
}
function playRengeki(g, p1) {
  tryPlay(g, 'hand', uidOf(p1, 'hand', '連撃'));
  if (g.pending.kind === 'texts') chooseTexts(g, [0, 1]);
  assert.equal(g.pending.kind, 'cost');
  g.pending.sel = p1.hand.filter(c => c.name !== '連撃').slice(0, g.pending.need).map(c => c.uid);
  confirmPick(g);
}

test('相手の「引かせる」の途中でも、引いた瞬間に誘発できる（後の「削る」より先）', () => {
  const { g, p1, p2 } = triggerScene();
  playRengeki(g, p1);
  assert.equal(g.pending.kind, 'trigger'); // 1枚目を引いた瞬間
  assert.equal(g.pending.who, 1);
  fire(g); // P1の最後の1枚を削る。「削る3」より先なので、P2の勝ち
  assert.equal(g.winner, 1);
  assert.equal(p2.deck.length, 3);
});

test('誘発しなければ、そのまま削られて負ける', () => {
  const { g, p1 } = triggerScene();
  playRengeki(g, p1);
  useTrigger(g, false); // 2枚引いて（4→2）、3枚削られて0枚
  assert.equal(g.winner, 0);
});

test('誘発テキストが2つ以上あるときは、どれか1つを選んで発動する', () => {
  const { g, p1, p2 } = forceScene([{ ...A('二択', { ...T('mill', 2), trig: true }, { ...T('force', 3), trig: true }), uid: 'q1' }], 1, [F(1), F(3)]);
  use(g, p1, '誘い');
  useTrigger(g, true);
  assert.equal(g.pending.kind, 'texts');
  assert.ok(g.pending.single);
  const deck = p1.deck.length, hand = p1.hand.length;
  chooseTexts(g, [0, 1]); // 2つ選んでも、最初の1つだけ
  g.pending.sel = [p2.hand[0].uid]; confirmPick(g);
  assert.equal(p1.deck.length, deck - 2);
  assert.equal(p1.hand.length, hand);
});

test('コストを払う手札がなければ、誘発は出ない（引かされたカード自身では払えない）', () => {
  const { g, p1, p2 } = forceScene([AT('誘発削り', T('mill', 2))], 1, [F(1)]);
  p2.hand = [];
  use(g, p1, '誘い');
  assert.equal(g.pending, null);
  assert.deepEqual(p2.hand.map(c => c.name), ['誘発削り']);
});

test('誘発のコストは取り消せない（使うと決めたあとに戻れない）', () => {
  const { g, p1 } = forceScene([AT('誘発削り', T('mill', 2))], 1, [F(1)]);
  use(g, p1, '誘い');
  useTrigger(g, true);
  cancelPending(g);
  assert.equal(g.pending.kind, 'cost');
});

test('先攻：指定すればその席から。省けばコイントスで、ログにもそう出る', () => {
  const seats = () => [0, 1].map(() => ({ deckName: 'd', cards: TEMPLATES[0].cards }));
  for (const f of [0, 1]) { const g = createGame(seats(), { first: f }); assert.equal(g.cur, f); assert.ok(!JSON.stringify(g.log).includes('コイントス')); }
  assert.equal(createGame(seats(), { rng: () => .1 }).cur, 0);
  const g = createGame(seats(), { rng: () => .9 }); assert.equal(g.cur, 1); assert.ok(JSON.stringify(g.log).includes('コイントス'));
});

test('誘発のコスト：2枚までのテキストは手札1枚、3枚以上は手札2枚。払えなければ聞かれない', () => {
  assert.deepEqual([1, 2, 3, 4].map(n => trigPayOf(T('mill', n))), [1, 1, 2, 2]);
  assert.equal(trigPayOf(T('lock')), 1);
  const scene = (card, keep) => {
    const { g, p1, p2 } = forceScene([card], 1, [F(1)]);
    p2.hand = p2.hand.slice(0, keep);
    use(g, p1, '誘い');
    return { g, p1, p2 };
  };
  const a = scene(AT('大', T('mill', 3)), 2), deck = a.p1.deck.length;
  assert.equal(a.g.pending.kind, 'trigger');
  useTrigger(a.g, true);
  assert.equal(a.g.pending.need, 2);
  a.g.pending.sel = a.p2.hand.map(c => c.uid).slice(0, 2); confirmPick(a.g);
  assert.equal(a.p1.deck.length, deck - 3);
  assert.equal(scene(AT('大', T('mill', 3)), 1).g.pending, null); // 手札1枚では払えない
  assert.equal(scene(AT('小', T('mill', 2)), 1).g.pending.kind, 'trigger');
  // 大小2つの誘発テキストがあり、手札が1枚なら、払える小さいほうだけになる
  const b = scene(AT('大小', T('mill', 3), T('mill', 1)), 1);
  useTrigger(b.g, true);
  assert.equal(b.g.pending.kind, 'cost'); assert.equal(b.g.pending.need, 1); assert.deepEqual(b.g.pending.only, [1]);
});

// 反射：P1が card を使う。P2は反射と、コスト用の手札 n 枚を持つ
function reflScene(card, n = 4, gold = F(4)) {
  const colors = [1, 2, 3];
  const g = game([F(1)], [F(1)]), p1 = me(g), p2 = opp(g);
  p1.field = colors.map((k, i) => ({ card: { ...F(k), uid: 'f' + i }, lock: null }));
  p1.hand = [{ ...card, uid: 'atk' }, ...[...Array(8)].map((_, i) => ({ ...F(1), uid: 'a' + i }))];
  p2.field = gold ? [{ card: { ...gold, uid: 'gold' }, lock: null }] : [];
  p2.hand = [{ ...A('反射', T('refl')), uid: 'rf' }, ...[...Array(n)].map((_, i) => ({ ...F(2), uid: 'b' + i }))];
  tryPlay(g, 'hand', 'atk');
  if (g.pending.kind === 'texts') chooseTexts(g, g.pending.fi);
  g.pending.sel = p1.hand.filter(c => c.uid !== 'atk').slice(0, g.pending.need).map(c => c.uid); confirmPick(g);
  return { g, p1, p2, d1: p1.deck.length, d2: p2.deck.length };
}
const payAll = g => { g.pending.sel = g.ps[g.pending.who].hand.filter(c => c.uid !== g.pending.uid).slice(0, g.pending.need).map(c => c.uid); confirmPick(g); };

test('反射：相手の攻撃カードのテキストを跳ね返す。コストは何枚の効果でも手札1枚', () => {
  const s = reflScene(A('削3', T('mill', 3)));
  assert.equal(s.g.pending.kind, 'reflect'); assert.equal(s.g.pending.who, 1);
  useReflect(s.g, true);
  assert.equal(s.g.pending.need, 1);
  cancelPending(s.g); assert.equal(s.g.pending.need, 1); // やめられない
  payAll(s.g);
  assert.equal(s.p1.deck.length, s.d1 - 3); assert.equal(s.p2.deck.length, s.d2);
  assert.equal(s.p2.hand.length, 3); assert.equal(s.p2.exile.at(-1).name, '反射'); assert.equal(s.p2.grave.length, 1);
  const t = reflScene(A('削2', T('mill', 2))); useReflect(t.g, true); assert.equal(t.g.pending.need, 1);
  assert.equal(s.g.cur, 0); assert.equal(s.g.pending, null);
});

const STOP = () => A('', { ...T('refl'), stop: true });
test('反射のターン終了：+1で付けられ、カードの残りのテキストまで済んでから相手のターンが終わる', () => {
  const c = normalizeCard(STOP()); assert.ok(isStop(c)); assert.equal(c.name, '反射・終了'); assert.equal(reflPay(true), 2);
  assert.ok(!isStop(normalizeCard({ ...A('', T('mill')), texts: [{ ...T('mill'), stop: true }] }))); // 反射だけに付く
  const s = reflScene(A('二段', T('mill', 2), T('force', 1))); // ふつうの反射だけ
  s.p2.hand.push({ ...STOP(), uid: 'rs' }); const g = s.g;
  // 手札に増えたので聞き直す代わりに、候補を作り直して確かめる
  g.pending.alts.push({ uid: 'rs', stop: true });
  useReflect(g, true, 'rs'); chooseTexts(g, [0]); assert.equal(g.pending.need, 2); g.pending.sel = ['b0', 'b1']; confirmPick(g);
  assert.equal(g.cur, 1); assert.equal(g.turn, 2);
  assert.ok(s.p2.hand.some(c => c.uid === 'rf')); assert.ok(s.p2.exile.some(c => c.uid === 'rs'));
  assert.equal(s.p1.deck.length, s.d1 - 2); assert.equal(s.p2.deck.length, s.d2 - 1 - 1); // 残りの「引かせる」1枚と、自分のターンのドロー
  // 手札2枚が払えないときは、ふつうの反射だけが候補になる。♦の軽減があれば1安い
  const ask = (hand, gold) => { const t = reflScene(A('削1', T('mill')), 0, gold); t.p2.hand = [{ ...A('反射', T('refl')), uid: 'rf' }, { ...STOP(), uid: 'rs' }, ...[...Array(hand)].map((_, i) => ({ ...F(2), uid: 'b' + i }))]; t.p1.hand.push({ ...A('削1', T('mill')), uid: 'n2' }); tryPlay(t.g, 'hand', 'n2'); payAll(t.g); return t.g.pending && t.g.pending.alts.map(a => a.stop); };
  assert.deepEqual(ask(1), [false, true]); assert.deepEqual(ask(0), [false]); assert.deepEqual(ask(0, F(4, { fx: 'disc' })), [false, true]);
});

test('反射：使わなければ普通に受けて、手札に残る。払えない・跳ね返せないなら聞かれない', () => {
  const s = reflScene(A('削3', T('mill', 3)));
  useReflect(s.g, false);
  assert.equal(s.p2.deck.length, s.d2 - 3); assert.ok(s.p2.hand.some(c => c.uid === 'rf'));
  assert.equal(reflScene(A('削3', T('mill', 3)), 0).g.pending, null);
  assert.equal(reflScene(A('引', T('draw', 2))).g.pending, null);
});

test('反射：跳ね返すのは選んだ1つだけ。残りはそのまま発動する', () => {
  const s = reflScene(A('二段', T('mill', 2), T('force', 1), T('draw', 1)));
  useReflect(s.g, true);
  assert.equal(s.g.pending.kind, 'texts'); assert.deepEqual(s.g.pending.fi, [0, 1]); // 引くは選べない
  chooseTexts(s.g, [1]); assert.equal(s.g.pending.need, 1); payAll(s.g);
  assert.equal(s.p2.deck.length, s.d2 - 2);      // 削る2は受ける
  assert.equal(s.p1.deck.length, s.d1 - 1 - 1);  // 押し付けが返って1枚、自分の「引く」で1枚
});

test('反射：止める・手札破壊・墓地除外・戻すも、撃った側に返る', () => {
  const l = reflScene(A('封', T('lock'))); useReflect(l.g, true); payAll(l.g);
  assert.equal(l.g.pending.kind, 'pick'); assert.equal(l.g.pending.who, 1); assert.equal(l.g.pending.src[0], 0);
  const h = reflScene(A('捨', T('hdisc', 2))), n = h.p1.hand.length; useReflect(h.g, true); payAll(h.g);
  assert.equal(h.p1.hand.length, n - 2);
  const x = reflScene(A('除', T('hexile', 1))); useReflect(x.g, true); payAll(x.g);
  assert.equal(x.g.pending.who, 0); // 撃った側が、自分の手札から選んで除外する
  const r = reflScene(A('戻', { ...T('mill', 2), ret: true })); r.p1.exile.push({ ...F(1), uid: 'z' }); useReflect(r.g, true); payAll(r.g);
  assert.equal(r.p1.deck.length, r.d1 - 2); assert.ok(r.p1.exile.some(c => c.uid === 'z')); // 回復しない
});

test('反射：跳ね返して山札が0枚になれば、撃った側の負け。誘発は起きない', () => {
  const s = reflScene(A('削3', T('mill', 3)));
  s.p1.deck = s.p1.deck.slice(0, 3); useReflect(s.g, true); payAll(s.g);
  assert.equal(s.g.winner, 1);
  const f = reflScene(A('押', T('force', 1))); f.p1.deck[0] = { ...AT('誘', T('mill')), uid: 'tr' };
  useReflect(f.g, true); payAll(f.g);
  assert.equal(f.g.pending, null); assert.ok(f.p1.hand.some(c => c.uid === 'tr'));
});

test('反射は単独のカード。自分の番には使えない', () => {
  assert.deepEqual(normalizeCard({ type: 'atk', auto: true, texts: [T('mill', 3), { ...T('refl'), trig: true }] }).texts, [T('refl')]);
  const g = game([A('反射', T('refl')), F(1)], []); tryPlay(g, 'hand', uidOf(me(g), 'hand', '反射'));
  assert.equal(g.pending, null); assert.equal(me(g).hand.length, 3);
});

test('金（♦）の場：反射には♦の場がいる。軽減で1安くなり、止められると使えない。能力は付けられない', () => {
  assert.equal(reflScene(A('削3', T('mill', 3)), 4, null).g.pending, null);
  assert.equal(reflScene(A('削3', T('mill', 3)), 4, F(3)).g.pending, null);
  const s = reflScene(A('削3', T('mill', 3)), 4, F(4, { fx: 'disc' })); s.p2.hand.push({ ...A('', { ...T('refl'), stop: true }), uid: 'rs' }); s.g.pending.alts.push({ uid: 'rs', stop: true }); useReflect(s.g, true, 'rs'); assert.equal(s.g.pending.need, 1); // ターン終了つきが2→1
  const m = reflScene(A('削1', T('mill')), 4, F(4, { fx: 'disc' })); useReflect(m.g, true); assert.equal(m.g.pending.need, 1); // 最低1
  assert.equal(reflScene(A('削1', T('mill')), 4, F(3, { adds: [4] })).g.pending.kind, 'reflect'); // 足した色でもよい
  assert.equal(normalizeCard(F(4, { fx: 'abil' })).fx, undefined); assert.equal(normalizeCard(F(4, { fx: 'disc' })).fx, 'disc');
  const l = reflScene(A('削1', T('mill'))); useReflect(l.g, false);
  l.p2.field[0].lock = { exp: 99 }; l.p1.hand.push({ ...A('削1', T('mill')), uid: 'n2' }); tryPlay(l.g, 'hand', 'n2'); payAll(l.g);
  assert.equal(l.g.pending, null);
});

test('拾う：除外から新しい順に手札へ。コストは引くと同じ', () => {
  assert.deepEqual([1, 2, 3, 4].map(n => cCost(A('', T('back', n)))), [1, 2, 3, 4].map(n => cCost(A('', T('draw', n)))));
  const run = (card, ex) => {
    const g = game([F(1)], [F(1)]), p = me(g);
    p.field = [{ card: { ...F(3), uid: 'f' }, lock: null }];
    p.hand = [{ ...card, uid: 'k' }, ...[...Array(5)].map((_, i) => ({ ...F(2), uid: 'c' + i }))];
    p.exile = ex.map(n => ({ ...A(n, T('mill')), uid: n }));
    const deck = p.deck.length; tryPlay(g, 'hand', 'k'); const need = g.pending.need;
    g.pending.sel = p.hand.filter(c => c.uid !== 'k').slice(0, need).map(c => c.uid); confirmPick(g);
    return { g, p, need, up: p.deck.length - deck };
  };
  const a = run(A('拾2', T('back', 2)), ['古', '中', '新']);
  assert.equal(a.need, 2);
  assert.deepEqual(a.p.hand.slice(-2).map(c => c.name), ['中', '新']);
  assert.deepEqual(a.p.exile.map(c => c.name), ['古', '拾2']); // 使ったカード自身は、解決してから除外へ
  const r = run(A('拾戻', { ...T('back', 1), ret: true }), ['古', '新']); // 1枚拾い、残りから1枚回復
  assert.equal(r.up, 1); assert.equal(r.p.hand.at(-1).name, '新'); assert.equal(r.p.deck.at(-1).name, '古');
  assert.equal(run(A('拾2', T('back', 2)), []).p.exile.length, 1); // 除外が空なら何も起きない
});

test('拾う：反射できない。誘発でも使え、直前に使った反射を拾い直せる', () => {
  assert.equal(reflScene(A('拾', T('back', 1))).g.pending, null);
  const { g, p2 } = forceScene([AT('誘発拾い', T('back', 2))], 1, [F(3)]);
  p2.exile.push({ ...A('反射', T('refl')), uid: 'rx' });
  use(g, me(g), '誘い'); assert.equal(g.pending.kind, 'trigger');
  useTrigger(g, true); assert.equal(g.pending.need, 1); payAll(g);
  assert.ok(p2.hand.some(c => c.uid === 'rx'));
});

test('青の場に軽減は付けられない：以前の「軽減の青の場」はノーマルになる（先攻1ターン目に勝つループの対策）', () => {
  const c = normalizeCard({ ...F(3, { fx: 'disc' }), auto: true });
  assert.equal('fx' in c, false); assert.equal(autoName(c), '青の場'); assert.equal(cCost(c), 0);
  assert.equal(normalizeCard(F(3, { fx: 'abil' })).fx, 'abil');
  assert.equal(normalizeCard(F(3, { adds: [1], fx: 'disc' })).fx, undefined); // 青が基本の多色も同じ
  assert.equal(normalizeCard(F(1, { adds: [3], fx: 'disc' })).fx, 'disc'); // 赤が基本なら、安くなるのは赤だけ
  assert.equal(costP(PF(F(1, { adds: [3], fx: 'disc' })), A('', T('draw', 3)), [0]), 3);
});

test('デッキのアイコン：コードで渡せて、おかしな値は捨てる。対戦の席にも付く', () => {
  const d = { name: 'x', cards: [F(1), A('', T('mill'))], av: 'cobra' };
  assert.equal(decodeDeck(encodeDeck(d)).av, 'cobra');
  assert.equal('av' in decodeDeck(encodeDeck({ ...d, av: '../x"' })), false);
  assert.equal('av' in decodeDeck(encodeDeck({ ...d, av: undefined })), false);
  const g = createGame([{ ...d, deckName: 'a', ctl: 'human' }, { cards: d.cards, deckName: 'b', ctl: 'bot' }], { first: 0 });
  assert.equal(g.ps[0].av, 'cobra'); assert.equal('av' in g.ps[1], false);
});

test('守りの青の場：相手の攻撃カードを丸ごと防ぎ、次の自分のターン開始まで止まる。1枚につき1回', async () => {
  const { avail, useBlock, endTurn: end, tryPlay: tp, confirmPick: cp } = await import('../engine/game.js');
  const m3 = () => A('', T('mill', 3)), g = createGame([{ deckName: 'a', cards: Array.from({ length: 20 }, m3), ctl: 'human' }, { deckName: 'b', cards: Array.from({ length: 20 }, () => A('', T('draw'))), ctl: 'human' }], { first: 0 });
  const [p, o] = g.ps; p.field = [{ card: { ...F(1), uid: 'r' }, lock: null }]; o.field = [{ card: { ...F(3, { fx: 'guard' }), uid: 'w' }, lock: null }];
  p.hand = Array.from({ length: 12 }, (_, i) => ({ ...m3(), uid: 'h' + i }));
  const shot = () => { tp(g, 'hand', p.hand[0].uid); while (g.pending && g.pending.kind === 'cost') { g.pending.sel = p.hand.slice(1, 1 + g.pending.need).map(c => c.uid); cp(g); } };
  const n = o.deck.length;
  shot(); assert.equal(g.pending.kind, 'block'); useBlock(g, true);
  assert.equal(o.deck.length, n); assert.equal(avail(o)[0][3] || 0, 0); // 防いだ。止まっている間は青も出ない
  shot(); assert.equal(g.pending, null); assert.equal(o.deck.length, n - 3); // 2回目は防げない
  end(g); assert.equal(o.field[0].lock, null); assert.equal(avail(o)[0][3], 1); // 自分のターンには戻っている
  assert.equal(cCost(F(3, { fx: 'guard' })), 1);
});

test('コストは選んだ順に墓地へ行く', () => {
  const g = createGame([{ cards: Array(20).fill(F(1)), ctl: 'human' }, { cards: Array(20).fill(F(1)), ctl: 'human' }], { first: 0, rng: () => 0.5 });
  const p = g.ps[0];
  p.field = [{ card: { ...F(1), uid: 'f' }, lock: null }]; p.grave = [];
  p.hand = [{ ...A('', T('mill', 3)), uid: 'x' }, { ...F(1), uid: 'a' }, { ...F(1), uid: 'b' }, { ...F(1), uid: 'c' }];
  tryPlay(g, 'hand', 'x');
  assert.equal(g.pending.need, 2);
  g.pending.sel = ['c', 'a'];
  confirmPick(g);
  assert.deepEqual(p.grave.slice(0, 2).map(c => c.uid), ['c', 'a']);
});

test('潤沢：払ったあとの手札が4枚以上なら、引かせる枚数が3枚増える', () => {
  for (const [hand, drew] of [[6, 4], [5, 1]]) { // 使うカード1枚＋コスト1枚で、残りは4枚か3枚
    const g = createGame([{ cards: Array(20).fill(F(3)), ctl: 'human' }, { cards: Array(20).fill(F(1)), ctl: 'human' }], { first: 0, rng: () => 0.5 });
    const p = g.ps[0], before = g.ps[1].deck.length;
    p.field = [{ card: { ...F(3), uid: 'f' }, lock: null }];
    p.hand = [{ ...A('', { ...T('force'), rich: true }), uid: 'x' }, ...Array.from({ length: hand - 1 }, (_, i) => ({ ...F(3), uid: 'h' + i }))];
    tryPlay(g, 'hand', 'x');
    assert.equal(g.pending.need, 1);
    g.pending.sel = ['h0']; confirmPick(g);
    assert.equal(before - g.ps[1].deck.length, drew);
  }
});
test('潤沢は「引かせる」だけに付き、ほかのキーワードとは一緒に付かない', () => {
  assert.equal(normalizeCard(A('', { ...T('mill'), rich: true })).texts[0].rich, undefined);
  assert.equal(normalizeCard(A('', { ...T('force'), rich: true, ret: true })).texts[0].rich, undefined);
  const d = { name: 'x', cards: Array.from({ length: 20 }, () => normalizeCard(A('', { ...T('force', 2), rich: true }))) };
  const r = decodeDeck(encodeDeck(d)).cards[0];
  assert.equal(r.texts[0].rich, true); assert.equal(r.texts[0].n, 2); assert.equal(cCost(r), 2); assert.equal(autoName(r), '潤沢二連押し付け');
});
