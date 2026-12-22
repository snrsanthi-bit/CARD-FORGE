#!/usr/bin/env node
// テンプレートデッキ同士の勝率をNodeで出す。
//   node sim/cli.js                 … 全組み合わせの勝率表（各300戦）
//   node sim/cli.js t-rush t-mono 1000
//   node sim/cli.js --decks my.json  … JSON入出力で書き出したマイデッキも対象にする
import { readFileSync } from 'node:fs';
import { TEMPLATES } from '../engine/templates.js';
import { normalizeCard, deckProblem } from '../engine/rules.js';
import { simulate } from './simulate.js';

const args = process.argv.slice(2);
let pool = TEMPLATES.map(t => ({ id: t.id, name: t.name, cards: t.cards }));
const di = args.indexOf('--decks');
if (di >= 0) {
  const mine = JSON.parse(readFileSync(args[di + 1], 'utf8'));
  mine.forEach((m, k) => {
    const cards = m.cards.map(normalizeCard), pr = deckProblem(cards);
    if (pr) { console.error(`「${m.name}」は${pr}。シミュレーションから外します`); return; }
    pool.push({ id: m.id || 'm-' + k, name: m.name, cards });
  });
  args.splice(di, 2);
}
const find = id => pool.find(d => d.id === id || d.name === id) || (console.error(`デッキが見つかりません: ${id}`), process.exit(1));
const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '-';

if (args.length >= 2) {
  const n = +args[2] || 300, a = find(args[0]), b = find(args[1]);
  const r = simulate([a, b], n);
  console.log(`${a.name} 対 ${b.name}（${n}戦）`);
  console.log(`  P1 ${r.w[0]}勝（${pct(r.w[0], n)}）  P2 ${r.w[1]}勝（${pct(r.w[1], n)}）  引き分け ${r.draw}（${pct(r.draw, n)}）`);
  console.log(`  平均 ${(r.turns / n).toFixed(1)} ターン  先攻の勝率 ${pct(r.first, n - r.draw)}`);
} else {
  const n = +args[0] || 300;
  console.log(`全組み合わせ（各${n}戦）。表の値は「行のデッキ」の勝率 / 引き分け率`);
  const rows = [];
  for (const a of pool) {
    const row = { デッキ: a.name };
    for (const b of pool) {
      if (a === b) { row[b.name] = '—'; continue; }
      const r = simulate([a, b], n);
      row[b.name] = `${pct(r.w[0], n)} / ${pct(r.draw, n)}`;
    }
    rows.push(row);
  }
  console.table(rows);
}
