// bot同士の対戦を高速に回して集計する。ブラウザとNodeの両方で使う。
import { createGame } from '../engine/game.js';
import { botStep } from '../bot/bot.js';

/** 1試合をbot同士で最後まで回す。150ターンを超えたら打ち切り（引き分け扱い。ドロー必須なので通常は起きない） */
export function playOut(decks, opts = {}) {
  const g = createGame(decks.map(d => ({ deckName: d.name, cards: d.cards, ctl: 'bot' })), opts);
  let guard = 0;
  while (g.winner == null && g.turn <= (opts.maxTurns || 150) && guard++ < 20000) botStep(g);
  return g;
}

/**
 * decks: [{ name, cards }, { name, cards }]
 * 戻り値: { n, w:[P1勝,P2勝], draw, turns(合計), first(先攻の勝ち数), names }
 */
export function simulate(decks, n = 100, opts = {}) {
  const r = { n, w: [0, 0], draw: 0, turns: 0, first: 0, names: decks.map(d => d.name) };
  for (let k = 0; k < n; k++) {
    const g = playOut(decks, opts);
    if (g.winner == null || g.winner < 0) r.draw++;
    else { r.w[g.winner]++; if (g.winner === g.first) r.first++; }
    r.turns += g.turn;
  }
  return r;
}
