// デッキコードのテスト： node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { T, F, A, AT } from '../engine/rules.js';
import { TEMPLATES } from '../engine/templates.js';
import { encodeDeck, decodeDeck, keyIndex } from '../engine/deckcode.js';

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
  const deck = { name: 'テスト', cards: [F(1, { adds: [3], resist: true }), F(1, { adds: [3], resist: true, fx: 'disc' }), F(2, { fx: 'abil' }), AT('', T('mill', 3), T('lock', 1, { period: 'long' })), A('わたしの切り札', T('gexile', 2, { sel: 'any' }), { ...T('draw', 4), ret: true })] };
  const d = decodeDeck(encodeDeck(deck));
  assert.deepEqual(strip(d.cards), strip(deck.cards));
  assert.equal(d.cards[4].name, 'わたしの切り札');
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

test('戻すの付いたテキストが戻る。旧コードの動詞「戻す」（r）は「引く」になる', () => {
  const back = decodeDeck(encodeDeck({ name: 'x', cards: [A('', { ...T('mill', 2), ret: true }, T('gexile'))] })).cards[0];
  assert.deepEqual(back.texts.map(t => !!t.ret), [true, false]);
  const old = '1' + Buffer.from(JSON.stringify({ n: 'o', c: ['Ar2T'] })).toString('base64url');
  const t = decodeDeck(old).cards[0].texts[0];
  assert.equal(t.v, 'draw'); assert.equal(t.n, 2); assert.ok(t.trig);
});

test('デッキの一文も一緒に届く。書いていなければコードは変わらない。長すぎる文は切る', () => {
  const t = TEMPLATES[0], none = encodeDeck({ name: t.name, cards: t.cards });
  assert.equal(decodeDeck(encodeDeck(t)).line, t.line);
  assert.equal(decodeDeck(none).line, ''); assert.equal(encodeDeck({ name: t.name, cards: t.cards, line: '  ' }), none);
  assert.equal(decodeDeck(encodeDeck({ ...t, line: 'あ'.repeat(99) + '\n' })).line.length, 40);
  for (const x of TEMPLATES) { assert.ok(x.line.length <= 40, x.name); assert.ok(x.cards[x.face].type === 'atk'); }
});

test('キーカード：位置がコードに入り、読むと face で戻る。印がなければ何も入らない', () => {
  const cards = TEMPLATES[0].cards.map(c => ({ ...c })), plain = decodeDeck(encodeDeck({ name: 'x', cards }));
  assert.equal('face' in plain, false);
  cards[7].key = true;
  const d = decodeDeck(encodeDeck({ name: 'x', cards, face: 2 }));
  assert.equal(d.face, 7); assert.ok(d.cards.every(c => !('key' in c)));
  assert.equal(decodeDeck(encodeDeck({ name: 'x', cards: TEMPLATES[0].cards, face: 2 })).face, 2);
  assert.equal(keyIndex({ cards: TEMPLATES[0].cards, face: 99 }), -1);
});

test('デッキコード：反射の「ターン終了」も残る', () => {
  const c = A('', { ...T('refl'), stop: true }), b = decodeDeck(encodeDeck({ name: 'x', cards: [c, A('', T('refl'))] })).cards;
  assert.deepEqual(b.map(x => !!x.texts[0].stop), [true, false]); assert.equal(b[0].name, '反射・終了');
});
