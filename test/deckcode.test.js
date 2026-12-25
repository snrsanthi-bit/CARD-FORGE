// デッキコードのテスト： node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { T, F, A, AT } from '../engine/rules.js';
import { TEMPLATES } from '../engine/templates.js';
import { encodeDeck, decodeDeck } from '../engine/deckcode.js';

test('テキストごとの誘発が戻る。旧形式（先頭の t）は全テキストに誘発', () => {
  const card = A('', { ...T('mill', 2), trig: true }, T('gexile'));
  const back = decodeDeck(encodeDeck({ name: 'x', cards: [card] })).cards[0];
  assert.deepEqual(back.texts.map(t => !!t.trig), [true, false]);
  const old = Buffer.from(JSON.stringify({ n: 'o', c: ['Atm2f1'] })).toString('base64url');
  assert.deepEqual(decodeDeck('1' + old).cards[0].texts.map(t => !!t.trig), [true, true]);
});

const strip = cards => cards.map(c => { const o = JSON.parse(JSON.stringify(c)); delete o.uid; return o; });

test('テンプレートはすべて、コードにして戻すと同じデッキになる', () => {
  for (const t of TEMPLATES) {
    const code = encodeDeck(t);
    const d = decodeDeck(code);
    assert.equal(d.name, t.name);
    assert.deepEqual(strip(d.cards), strip(t.cards), t.name);
  }
});

test('誘発・修飾・色を足した場・自由記述の名前も戻る', () => {
  const deck = { name: 'テスト', cards: [F(1, { adds: [3], resist: true }), AT('', T('mill', 3), T('lock', 1, { period: 'long' })), A('わたしの切り札', T('gexile', 2, { sel: 'any' }), T('recycle', 4))] };
  const d = decodeDeck(encodeDeck(deck));
  assert.deepEqual(strip(d.cards), strip(deck.cards));
  assert.equal(d.cards[2].name, 'わたしの切り札');
});

test('URLを丸ごと貼っても読める', () => {
  const code = encodeDeck(TEMPLATES[0]);
  assert.equal(decodeDeck(`https://example.com/CARD-FORGE/?deck=${code}`).name, TEMPLATES[0].name);
});

test('コードは短い（20枚でURLに載せられる長さ）', () => {
  for (const t of TEMPLATES) assert.ok(encodeDeck(t).length < 600, `${t.name}: ${encodeDeck(t).length}`);
});

test('壊れたコードは例外になる', () => {
  assert.throws(() => decodeDeck('xyz'));
  assert.throws(() => decodeDeck('1' + 'abc'));
});
