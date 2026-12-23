// デッキ探索のコマンド。
//   node sim/search-cli.js kill  [回数]   何もしない相手を最速何ターンで倒せるデッキがあるか
//   node sim/search-cli.js chain [世代]   「前のデッキに勝つデッキ」を探すのをくり返し、総当たりの表を出す
// 見つかったデッキはデッキコードで出力する（アプリの JSON 入出力に貼ると読み込める）。
// botが使ったときの結果なので、目安として見ること。
import { killTurn, duel, anneal } from './search.js';
import { TEMPLATES } from '../engine/templates.js';
import { encodeDeck } from '../engine/deckcode.js';

const [mode = 'kill', arg] = process.argv.slice(2);
const starts = TEMPLATES.map(t => t.cards);

function fastest(runs) {
  let best = null; const ks = [];
  for (let s = 1; s <= runs; s++) {
    const r = anneal(starts[(s - 1) % starts.length], d => -killTurn(d), { iters: 12000, seed: s, T0: 1.5 });
    ks.push(-r.score); if (!best || r.score > best.score) best = r;
  }
  console.log(`最速キル：自分の${-best.score}ターン目（.5は相手のターン中）　各回 ${ks.join(', ')}`);
  return best.deck;
}

if (mode === 'kill') {
  const d = fastest(+arg || 8);
  console.log(d.map((c, i) => `${i + 1}. ${c.name}`).join('\n'));
  console.log('デッキコード:', encodeDeck({ name: '最速', cards: d }));
} else if (mode === 'chain') {
  const chain = [{ name: 'D0', cards: fastest(4) }];
  for (let gen = 1; gen <= (+arg || 4); gen++) {
    const tgt = chain.at(-1).cards, fit = d => { const r = duel(d, tgt); return r.w * 1000 + r.margin; };
    const pool = [...starts, ...chain.map(c => c.cards)];
    let best = null;
    for (let s = 1; s <= 4; s++) { const r = anneal(pool[(s * 3 + gen) % pool.length], fit, { iters: 5000, seed: gen * 10 + s, T0: 200 }); if (!best || r.score > best.score) best = r; }
    chain.push({ name: 'D' + gen, cards: best.deck });
    console.log(`D${gen}：D${gen - 1}に ${duel(best.deck, tgt).w}/2勝・最速キル ${killTurn(best.deck)}`);
  }
  const all = [...chain, ...TEMPLATES.map(t => ({ name: t.name.replace(/（.*/, ''), cards: t.cards }))];
  console.log('\n勝ち数（行のデッキが列のデッキに、先攻・後攻1回ずつ。2点満点）');
  console.log('      ' + all.map(a => a.name.slice(0, 4).padEnd(5)).join(''));
  for (const a of all) console.log(a.name.slice(0, 5).padEnd(6) + all.map(b => a === b ? '  -  ' : String(duel(a.cards, b.cards).w).padEnd(5)).join(''));
  for (const c of chain) console.log(c.name, encodeDeck({ name: c.name, cards: c.cards }));
} else console.log('使い方: node sim/search-cli.js kill [回数] | chain [世代]');
