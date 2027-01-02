// デッキコード：デッキを短い文字列にして、URLに載せて渡せるようにする。
//
// 形式：'1' + base64url(UTF-8 の JSON)。JSON は { n: デッキ名, c: [カードの文字列, …], l: デッキの一文（あるときだけ）, k: キーカードの位置（あるときだけ）, a: アイコンの名前（あるときだけ） }
// カードの文字列：
//   場のカード    F + 色の数字（基本の色が先頭。例 F13 = 赤青の場）+ r（ロックが効かない）+ d（軽減）か a（能力）
//   攻撃カード    A + テキストを並べる（旧形式では先頭に t ＝カード全体に誘発）
//   テキスト      動詞の1文字 + 枚数（1〜4）+ 修飾（a = 任意に選ぶ、L = 次のターンまで）+ キーワード（T = 誘発、R = 戻す、H = 潤沢、S = ターン終了。反射だけ）
//   自由記述の名前があれば、末尾に「~名前」
import { VERBS, normalizeCard } from './rules.js';

const V2C = { mill: 'm', gexile: 'g', bexile: 'b', draw: 'd', force: 'f', lock: 'l', hdisc: 'h', hexile: 'x', refl: 'c', back: 'k' };
const C2V = Object.fromEntries(Object.entries(V2C).map(([v, c]) => [c, v]));
C2V.r = 'recycle'; // 旧形式の動詞「戻す」。normalizeCard で「引く」に置き換わる
const VERSION = '1';
/** デッキの一文（何をして勝つデッキか）を、保存できる形にそろえる */
export const LINE_MAX = 40;
export const cleanLine = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, LINE_MAX);

/** デッキのアイコンの名前（ui/avatars/ のファイル名）。形だけ確かめ、知らない名前の扱いは画面側で決める */
export const cleanAv = s => /^[a-z]{1,16}$/.test(s) ? s : undefined;

/** キーカードの位置。印（key）の付いたカード、なければ face。どちらもなければ -1 */
export const keyIndex = d => { const i = d.cards.findIndex(c => c.key); return i >= 0 ? i : Number.isInteger(d.face) && d.cards[d.face] ? d.face : -1; };

function cardToStr(c) {
  let s;
  if (c.type === 'field') s = 'F' + [c.color, ...(c.adds || [])].join('') + (c.resist ? 'r' : '') + (c.fx === 'disc' ? 'd' : c.fx === 'abil' ? 'a' : c.fx === 'guard' ? 'g' : '');
  else s = 'A' + (c.texts || []).map(t => {
    const V = VERBS[t.v];
    return V2C[t.v] + (V.count ? Math.min(4, Math.max(1, t.n || 1)) : '') + (V.sel && t.sel === 'any' ? 'a' : '') + (V.period && t.period === 'long' ? 'L' : '') + (t.trig ? 'T' : t.ret ? 'R' : t.rich ? 'H' : t.stop ? 'S' : '');
  }).join('');
  if (!c.auto && c.name) s += '~' + c.name;
  return s;
}

function strToCard(s) {
  const k = s.indexOf('~'), name = k >= 0 ? s.slice(k + 1) : '', body = k >= 0 ? s.slice(0, k) : s;
  let c;
  if (body[0] === 'F') {
    const m = body.slice(1).match(/^(\d+)(r?)([dag]?)$/);
    if (!m) throw new Error('場のカードの形式が不正です');
    const ks = [...m[1]].map(Number);
    c = { type: 'field', color: ks[0], adds: ks.slice(1), resist: !!m[2], fx: { d: 'disc', a: 'abil', g: 'guard' }[m[3]], texts: [] };
  } else if (body[0] === 'A') {
    let rest = body.slice(1);
    // 旧形式：先頭の t ＝カード全体に誘発（全テキストに誘発が付いたものとして読む）
    const trigger = rest[0] === 't'; if (trigger) rest = rest.slice(1);
    const texts = [];
    const re = /([a-z])([1-4]?)(a?)(L?)([TRSH]?)/y;
    while (re.lastIndex < rest.length) {
      const m = re.exec(rest);
      if (!m || !C2V[m[1]]) throw new Error('テキストの形式が不正です');
      texts.push({ v: C2V[m[1]], n: +m[2] || 1, sel: m[3] ? 'any' : 'new', period: m[4] ? 'long' : 'short', ...(m[5] === 'T' ? { trig: true } : m[5] === 'R' ? { ret: true } : m[5] === 'H' ? { rich: true } : m[5] === 'S' ? { stop: true } : {}) });
    }
    c = { type: 'atk', trigger, texts };
  } else throw new Error('カードの形式が不正です');
  c.name = name; c.auto = !name;
  return normalizeCard(c);
}

// UTF-8 ⇔ base64url（ブラウザと Node の両方で動く）
const toB64u = str => btoa(String.fromCharCode(...new TextEncoder().encode(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0)));

/** デッキ { name, cards, line } → デッキコード */
export function encodeDeck(deck) {
  return VERSION + toB64u(JSON.stringify({ n: String(deck.name || '').slice(0, 24), c: deck.cards.map(cardToStr), ...(cleanLine(deck.line) ? { l: cleanLine(deck.line) } : {}), ...(keyIndex(deck) >= 0 ? { k: keyIndex(deck) } : {}), ...(cleanAv(deck.av) ? { a: deck.av } : {}) }));
}

/** デッキコード → { name, cards, line, face, av }（face はキーカードの位置、av はアイコン。あるときだけ）。読めなければ例外 */
export function decodeDeck(code) {
  code = String(code || '').trim();
  // URLを丸ごと貼られても読めるようにする
  const m = code.match(/[?&#]deck=([^&#\s]+)/); if (m) code = decodeURIComponent(m[1]);
  if (code[0] !== VERSION) throw new Error('デッキコードの形式が違います');
  const o = JSON.parse(fromB64u(code.slice(1)));
  if (!o || !Array.isArray(o.c) || !o.c.length || o.c.length > 60) throw new Error('デッキの中身が読めません');
  return { name: String(o.n || '受け取ったデッキ').slice(0, 24), cards: o.c.map(strToCard), line: cleanLine(o.l), ...(Number.isInteger(o.k) && o.c[o.k] ? { face: o.k } : {}), ...(cleanAv(o.a) ? { av: o.a } : {}) };
}
