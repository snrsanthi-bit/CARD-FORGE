// BOTの強さと、その1手。画面からはここだけを使う
import { LEVELS, smartStep } from './smart.js';
import { routeStep } from './route.js';
import { navStep } from './nav.js';

export const CHOICES = ['easy', 'normal', 'hard', 'max']; // 画面で選べる強さ（弱い順）
export const levelName = lv => LEVELS[lv].name;
export function levelStep(g, lv) {
  if (lv === 'easy') return routeStep(g);
  return lv === 'normal' ? smartStep(g, 'normal') : navStep(g, lv);
}
