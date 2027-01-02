import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../engine/game.js';
import { botStep } from '../bot/bot.js';
import { TEMPLATES } from '../engine/templates.js';

test('相手の動きの記録：結果の行と山札の枚数が、実際に起きたことと合う', async () => {
  globalThis.document = { addEventListener() {} };
  const { events } = await import('../ui/recap.js');
  const seen = new Set();
  for (let s = 1; s <= 40; s++) {
    let x = s * 7919; const rng = () => (x = (x * 16807) % 2147483647) / 2147483647;
    const seat = (k, ctl) => ({ deckName: 'x', cards: TEMPLATES[k % 7].cards, ctl });
    const g = createGame([seat(s, 'human'), seat(s * 3 + 1, 'bot')], { rng });
    for (let k = 0; k < 3000 && g.winner == null; k++) botStep(g);
    for (const e of events(g)) {
      seen.add(e.kind); assert.ok(e.card.name); assert.ok(e.lines.every(l => !/コストとして|を誘発で使用$/.test(l)));
      // 使う前から後までに減った枚数は、その間の「削った・除外・引かせた」の合計を下回らない
      const hit = e.lines.reduce((a, l) => a + +((l.match(/^あなたの山札(?:を|の下から)(\d+)枚/) || l.match(/^あなたに(\d+)枚引かせた/) || [])[1] || 0), 0);
      assert.ok(e.d[0] - e.after[0] >= hit - e.lines.filter(l => l.startsWith('戻す')).length * 4, `${e.card.name} ${e.d} ${e.after} ${e.lines}`);
    }
  }
  for (const k of ['play', 'field', 'abil', 'trig', 'refl', 'block']) assert.ok(seen.has(k), k);
});
