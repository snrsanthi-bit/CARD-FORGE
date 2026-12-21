// 対戦の進行。状態 g を受け取って書き換える純粋なロジック（DOMに触れない）。
// 画面側は、操作の前後で render するだけ。
import { cfg, VERBS, tReq, tCost, costOf, cCost } from './rules.js';

// 画面側が差し込むフック。save は「元に戻す」用のスナップショット、notify はエラー表示
export const hooks = { save: null, notify: null };
const save = g => hooks.save && hooks.save(g);
const notify = (g, m) => hooks.notify && hooks.notify(m);

let uc = 1;
const uid = () => 'u' + Date.now().toString(36) + (uc++);
const clone = o => JSON.parse(JSON.stringify(o));

export const me = g => g.ps[g.cur];
export const opp = g => g.ps[1 - g.cur];
export const isOver = g => g.winner != null;

export function log(g, m) {
  if (m.startsWith('  ') && g.log.length) g.log[g.log.length - 1].lines.push(m.trim());
  else g.log.push({ t: g.turn, p: g.ps[g.cur].name, lines: [m] });
}

/**
 * 対戦を始める。
 * seats: [{ deckName, cards, ctl: 'human' | 'bot' }, …] の2人分
 * rng: 乱数（テストで固定するため差し替え可能）
 */
export function createGame(seats, { rng = Math.random, first } = {}) {
  const ps = seats.map((s, i) => ({
    name: 'P' + (i + 1), deckName: s.deckName, ctl: s.ctl === 'bot' ? 'bot' : 'human',
    deck: clone(s.cards).map(c => (c.uid = uid(), c)), hand: [], grave: [], exile: [], field: [],
  }));
  ps.forEach(p => p.hand.push(...p.deck.splice(0, 2)));
  if (first == null) first = rng() < 0.5 ? 0 : 1;
  const g = { ps, cur: first, first, turn: 1, drew: false, winner: null, pending: null, res: null, log: [], botActs: 0, botPlan: null, idle: 0, acted: false, rng };
  log(g, `${ps[0].deckName} 対 ${ps[1].deckName}。コイントスで${ps[first].name}が先攻`);
  return g;
}

// ---- 色 ----
export function avail(p) {
  const c = { 1: 0, 2: 0, 3: 0 }; let r = 0;
  p.field.forEach(f => { if (f.lock) return; if (f.card.rainbow) r++; else c[f.card.color]++; });
  return [c, r];
}
export function ok(p, req) {
  const [c, r] = avail(p), need = { 1: 0, 2: 0, 3: 0 };
  req.forEach(x => need[x]++);
  let d = 0;
  for (const k in need) d += Math.max(0, need[k] - c[k]);
  return d <= r;
}
export const fireIdx = (p, c) => (c.texts || []).map((t, i) => ok(p, tReq(t)) ? i : -1).filter(i => i >= 0);
export const nowCost = (p, c, only) => c.type === 'field' ? cCost(c) : costOf(c, only || fireIdx(p, c));
export function minCost(p, c) {
  if (c.type === 'field') return cCost(c);
  const fi = fireIdx(p, c);
  return fi.length ? Math.min(...fi.map(i => tCost(c.texts[i]))) : 0;
}
export const canPay = (p, c, z) => p.hand.length - (z === 'hand' ? 1 : 0) >= minCost(p, c);

// ---- 勝敗 ----
export function checkLO(g) {
  if (g.winner != null) return true;
  const o = opp(g), p = me(g);
  if (o.deck.length === 0) { g.winner = g.cur; log(g, `${o.name}の山札が0枚になり、${p.name}の勝ち`); }
  else if (p.deck.length === 0) { g.winner = 1 - g.cur; log(g, `${p.name}の山札が0枚になり、${o.name}の勝ち`); }
  return g.winner != null;
}

// ---- ターン ----
function startTurn(g) {
  const p = me(g);
  if (cfg.decay && p.grave.length) { const c = p.grave.shift(); p.exile.push(c); log(g, `墓地の一番古い「${c.name}」を除外（膠着対策）`); }
}
export function draw(g) {
  if (g.drew || g.winner != null || g.pending || g.res) return;
  const p = me(g); if (!p.deck.length) return;
  save(g); p.hand.push(p.deck.shift()); g.drew = true; g.acted = true;
  log(g, `1枚ドロー（残り山札 ${p.deck.length}）`); checkLO(g);
}
export function endTurn(g) {
  if (g.winner != null || g.pending || g.res) return;
  save(g); log(g, 'ターンエンド');
  g.ps.forEach(p => p.field.forEach(f => { if (f.lock && f.lock.exp <= g.turn) f.lock = null; }));
  // 仮の処理：両者が3ターン続けて何もしなければ膠着として引き分け（winner = -1）
  g.idle = g.acted ? 0 : (g.idle || 0) + 1; g.acted = false;
  if (g.idle >= 6) { g.winner = -1; log(g, '両者が3ターン続けて何もしなかったため、膠着で引き分け（仮の処理）'); return; }
  g.turn++; g.cur = 1 - g.cur; g.drew = false; g.botActs = 0; g.botPlan = null;
  startTurn(g);
}

// ---- カードを使う：テキスト選択 → コスト → 対象選択 → 解決 ----
export function tryPlay(g, z, u) {
  if (g.winner != null || g.pending || g.res) return;
  const p = me(g), card = p[z].find(c => c.uid === u); if (!card) return;
  if (card.type !== 'field') {
    const fi = fireIdx(p, card);
    if (fi.length > 1) { g.pending = { kind: 'texts', zone: z, uid: u, on: fi.slice(), fi }; return; }
    return payFor(g, z, u, fi);
  }
  payFor(g, z, u, null);
}
export function payFor(g, z, u, only) {
  const p = me(g), card = p[z].find(c => c.uid === u), cost = nowCost(p, card, only), have = p.hand.length - (z === 'hand' ? 1 : 0);
  if (have < cost) { notify(g, `手札が足りません（手札から${cost}枚必要）`); return; }
  if (cost === 0) return doPlay(g, z, u, [], only);
  g.pending = { kind: 'cost', zone: z, uid: u, need: cost, sel: [], only };
}
function doPlay(g, z, u, costs, only) {
  save(g); g.acted = true;
  const p = me(g), card = p[z].find(c => c.uid === u);
  p[z] = p[z].filter(c => c.uid !== u);
  const from = z === 'grave' ? '墓地から' : '';
  log(g, card.type === 'field' ? `${from}「${card.name}」を場に配置` : `${from}「${card.name}」を使用`);
  if (costs.length) {
    const m = p.hand.filter(c => costs.includes(c.uid));
    p.hand = p.hand.filter(c => !costs.includes(c.uid)); p.grave.push(...m);
    log(g, `  コストとして${m.map(c => c.name).join('、')}を墓地へ`);
  }
  if (card.type === 'field') { p.field.push({ card, lock: null }); return; }
  g.res = { card, i: 0, only: only || fireIdx(p, card) };
  resolve(g);
}
function resolve(g) {
  const r = g.res, p = me(g), o = opp(g);
  while (r.i < r.card.texts.length) {
    const t = r.card.texts[r.i]; r.i++;
    if (!r.only.includes(r.i - 1)) { log(g, `  ${ok(p, tReq(t)) ? '発動しない（選ばなかった）' : '不発（色が足りない）'}：${VERBS[t.v].name}`); continue; }
    if (effect(g, t, p, o) === 'wait') return;
    if (checkLO(g)) break;
  }
  p.exile.push(r.card); g.res = null; checkLO(g);
}
function effect(g, t, p, o) {
  const n = t.n || 1;
  switch (t.v) {
    case 'mill': { const m = o.deck.splice(0, n); o.grave.push(...m); log(g, `  ${o.name}の山札を${m.length}枚削った`); break; }
    case 'gexile': {
      if (t.sel === 'any' && o.grave.length) {
        const k = Math.min(n, o.grave.length);
        g.pending = { kind: 'pick', who: g.cur, title: `${o.name}の墓地から${k}枚選んで除外`, src: [1 - g.cur, 'grave'], need: k, sel: [], act: 'exile' };
        return 'wait';
      }
      const m = o.grave.splice(Math.max(0, o.grave.length - n)); o.exile.push(...m); log(g, `  ${o.name}の墓地から${m.length}枚除外`); break;
    }
    case 'bexile': { const m = o.deck.splice(Math.max(0, o.deck.length - n)); o.exile.push(...m); log(g, `  ${o.name}の山札の下から${m.length}枚除外`); break; }
    case 'draw': { const m = p.deck.splice(0, n); p.hand.push(...m); log(g, `  ${m.length}枚引いた`); break; }
    case 'force': { const m = o.deck.splice(0, n); o.hand.push(...m); log(g, `  ${o.name}に${m.length}枚引かせた`); break; }
    case 'lock': {
      if (!o.field.some(f => !f.card.resist)) { log(g, '  止められる場のカードがない'); break; }
      g.pending = { kind: 'pick', who: g.cur, title: `${o.name}の場のカードを1枚選んで止める`, src: [1 - g.cur, 'field'], need: 1, sel: [], act: 'lock', period: t.period };
      return 'wait';
    }
    case 'hdisc': {
      let c = 0;
      for (let k = 0; k < n && o.hand.length; k++) { const j = Math.floor(g.rng() * o.hand.length); o.grave.push(...o.hand.splice(j, 1)); c++; }
      log(g, `  ${o.name}の手札をランダムに${c}枚墓地へ`); break;
    }
    case 'hexile': {
      const k = Math.min(n, o.hand.length);
      if (!k) { log(g, `  ${o.name}の手札がない`); break; }
      g.pending = { kind: 'pick', who: 1 - g.cur, title: `${o.name}が手札から${k}枚選んで除外`, src: [1 - g.cur, 'hand'], need: k, sel: [], act: 'exile' };
      return 'wait';
    }
  }
}

// ---- 保留中の選択（g.pending）を進める ----
// テキスト選択を確定する
export function chooseTexts(g, on) {
  const pd = g.pending; if (!pd || pd.kind !== 'texts') return;
  g.pending = null; payFor(g, pd.zone, pd.uid, on.filter(i => pd.fi.includes(i)));
}
// コストのカード、または対象を確定する（pd.sel に uid が入っていること）
export function confirmPick(g) {
  const pd = g.pending; if (!pd || pd.sel.length !== pd.need) return;
  if (pd.kind === 'cost') { g.pending = null; return doPlay(g, pd.zone, pd.uid, pd.sel, pd.only); }
  const [pi, z] = pd.src, P = g.ps[pi];
  if (pd.act === 'lock') {
    const f = P.field.find(f => f.card.uid === pd.sel[0]);
    f.lock = { exp: g.turn + (pd.period === 'long' ? 1 : 0) };
    log(g, `  「${f.card.name}」を止めた（${pd.period === 'long' ? '相手の次のターン終了まで' : 'このターンの間'}）`);
  } else {
    const m = P[z].filter(c => pd.sel.includes(c.uid));
    P[z] = P[z].filter(c => !pd.sel.includes(c.uid)); P.exile.push(...m);
    log(g, `  ${m.map(c => c.name).join('、')}を除外`);
  }
  g.pending = null; resolve(g);
}
export const cancelPending = g => { if (g.pending && g.pending.kind !== 'pick') g.pending = null; };
// 選択の候補（UIとbotの両方で使う）
export function pendingItems(g) {
  const pd = g.pending; if (!pd) return [];
  const [pi, z] = pd.kind === 'cost' ? [g.cur, 'hand'] : pd.src, P = g.ps[pi];
  return z === 'field' ? P.field.filter(f => !f.card.resist).map(f => f.card) : P[z].filter(c => c.uid !== pd.uid);
}
// 今、判断する番のプレイヤー（対象選択では選ぶ人）
export const actor = g => g.winner == null && g.pending && g.pending.kind === 'pick' ? g.pending.who : g.cur;
