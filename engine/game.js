// 対戦の進行。状態 g を受け取って書き換える純粋なロジック（DOMに触れない）。
// 画面側は、操作の前後で render するだけ。
import { cfg, VERBS, tReq, costOf, cCost, fieldColors } from './rules.js';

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
  // res：解決中のカードのスタック（誘発が割り込むと上に積まれる）。空のときは null
  const g = { ps, cur: first, first, turn: 1, drew: false, winner: null, pending: null, res: null, log: [], botActs: 0, botPlan: null, rng };
  log(g, `${ps[0].deckName} 対 ${ps[1].deckName}。コイントスで${ps[first].name}が先攻`);
  startTurn(g);
  return g;
}

// ---- 色 ----
export function avail(p) {
  const c = { 1: 0, 2: 0, 3: 0 }; let r = 0;
  // 場のカードは、止められていなければ自分の色を全部同時に出す（r は旧形式の名残で常に0）
  p.field.forEach(f => { if (f.lock) return; fieldColors(f.card).forEach(k => { c[k] = (c[k] || 0) + 1; }); });
  return [c, r];
}
export function ok(p, req) {
  const [c, r] = avail(p), need = {};
  req.forEach(x => need[x] = (need[x] || 0) + 1);
  let d = 0;
  for (const k in need) d += Math.max(0, need[k] - (c[k] || 0));
  return d <= r;
}
export const fireIdx = (p, c) => (c.texts || []).map((t, i) => ok(p, tReq(t)) ? i : -1).filter(i => i >= 0);
// 場の重ねがけ：同じ色の場が2枚以上ある色を、発動するテキストが使うなら、その色1つにつきコスト-1（0より下がらない）
// 止められている場は数えない。色を足した場は、足した色にも1枚ずつ数える
export function costP(p, c, idx) {
  const base = costOf(c, idx);
  if (c.type === 'field' || !cfg.fieldDisc) return base;
  const [have] = avail(p), cols = new Set(idx.flatMap(i => tReq(c.texts[i])));
  let d = 0; for (const k of cols) if ((have[k] || 0) >= 2) d += cfg.fieldDisc;
  return Math.max(0, base - d);
}
export const nowCost = (p, c, only) => c.type === 'field' ? cCost(c) : costP(p, c, only || fireIdx(p, c));
export function minCost(p, c) {
  if (c.type === 'field') return cCost(c);
  const fi = fireIdx(p, c);
  return fi.length ? Math.min(...fi.map(i => costP(p, c, [i]))) : costOf(c, []);
}
export const canPay = (p, c, z) => p.hand.length - (z === 'hand' ? 1 : 0) >= minCost(p, c);
// 誘発できるか：誘発付きの攻撃カードなら、場の色に関係なく誘発できる（中のテキストは色がある分だけ発動）
// 場の色の条件はないが、誘発を付けたテキストが1つも発動できない（色がない）なら誘発しない（使っても何も起きないため）
export const canTrigger = (p, c) => !!(c && c.type === 'atk' && c.trigger) && fireIdx(p, c).some(i => c.texts[i].trig);
// 誘発するか：相手のターン中に、相手のカードの効果で山札から離れたとき（引かされた・削られた・山札の下から除外された）。
// 自分のターンのドロー（ターン開始・自分の「引く」）や、自分の誘発で引いたカードでは誘発しない（連鎖を防ぐ）
const triggers = (g, d) => ['force', 'mill', 'bexile'].includes(d.why) && d.who !== g.cur;

// ---- 勝敗 ----
export function checkLO(g) {
  if (g.winner != null) return true;
  const o = opp(g), p = me(g);
  if (o.deck.length === 0) { g.winner = g.cur; log(g, `${o.name}の山札が0枚になり、${p.name}の勝ち`); }
  else if (p.deck.length === 0) { g.winner = 1 - g.cur; log(g, `${p.name}の山札が0枚になり、${o.name}の勝ち`); }
  if (g.winner != null) { g.res = null; g.pending = null; }
  return g.winner != null;
}

// ---- 山札から1枚ずつ動かす（引く＝手札へ、削る＝墓地へ、山札の下を除外＝除外へ）。誘発付きなら、そこで止めて使うか聞く ----
// d: { who, left, done, why }。途中で止まったら d を残しておき、続きから再開する
function drawSome(g, d) {
  const P = g.ps[d.who];
  const to = d.to || 'hand';
  while (d.left > 0 && P.deck.length) {
    const c = d.from === 'bottom' ? P.deck.pop() : P.deck.shift(); P[to].push(c); d.left--; d.done++;
    if (triggers(g, d) && canTrigger(P, c)) {
      g.pending = { kind: 'trigger', who: d.who, uid: c.uid, zone: to };
      return 'wait';
    }
  }
  d.left = 0;
  if (d.fin) return null; d.fin = true; // ログは1回だけ
  if (d.why === 'mill') { log(g, `  ${P.name}の山札を${d.done}枚削った`); return null; }
  if (d.why === 'bexile') { log(g, `  ${P.name}の山札の下から${d.done}枚除外`); return null; }
  if (d.done && d.why) log(g, `  ${d.why === 'self' ? '' : P.name + 'に'}${d.done}枚${d.why === 'self' ? '引いた' : '引かせた'}`);
  return null;
}

// ---- ターン ----
// ターン開始：墓地の一番古いカードを除外 → 1枚ドロー（必須）。最後の1枚を引いて山札が0枚になったら負け
function startTurn(g) {
  const p = me(g);
  if (cfg.decay && p.grave.length) { const c = p.grave.shift(); p.exile.push(c); log(g, `墓地の一番古い「${c.name}」を除外（膠着対策）`); }
  g.drew = true;
  if (p.deck.length) {
    log(g, `1枚ドロー（残り山札 ${p.deck.length - 1}）`);
    const d = { who: g.cur, left: 1, done: 0, why: null };
    if (drawSome(g, d) === 'wait') { g.res = [{ card: null, owner: g.cur, draw: d }]; return; } // 誘発の判断を待つ
  }
  checkLO(g);
}
export function endTurn(g) {
  if (g.winner != null || g.pending || g.res) return;
  save(g); log(g, 'ターンエンド');
  g.ps.forEach(p => p.field.forEach(f => { if (f.lock && f.lock.exp <= g.turn) f.lock = null; }));
  g.turn++; g.cur = 1 - g.cur; g.botActs = 0; g.botPlan = null;
  startTurn(g);
}

// ---- カードを使う：テキスト選択 → コスト → 対象選択 → 解決 ----
export function tryPlay(g, z, u) {
  if (g.winner != null || g.pending || g.res) return;
  const p = me(g), card = p[z].find(c => c.uid === u); if (!card) return;
  if (card.type !== 'field') {
    const fi = fireIdx(p, card);
    if (fi.length > 1) { g.pending = { kind: 'texts', zone: z, uid: u, on: fi.slice(), fi, who: g.cur }; return; }
    return payFor(g, z, u, fi);
  }
  payFor(g, z, u, null);
}
export function payFor(g, z, u, only) {
  const p = me(g), card = p[z].find(c => c.uid === u), cost = nowCost(p, card, only), have = p.hand.length - (z === 'hand' ? 1 : 0);
  if (have < cost) { notify(g, `手札が足りません（手札から${cost}枚必要）`); return; }
  if (cost === 0) return doPlay(g, z, u, [], only);
  g.pending = { kind: 'cost', zone: z, uid: u, need: cost, sel: [], only, who: g.cur };
}
function doPlay(g, z, u, costs, only) {
  save(g);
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
  pushFrame(g, card, g.cur, only || fireIdx(p, card));
  resolve(g);
}
const pushFrame = (g, card, owner, only, trig = false) => { (g.res = g.res || []).push({ card, owner, i: 0, only, draw: null, trig }); };

// スタックの一番上から順に解決する。誘発や対象選択で止まったら抜け、選択が済んだらまた呼ばれる
function resolve(g) {
  while (g.res && g.res.length) {
    const fr = g.res[g.res.length - 1];
    if (fr.draw) {
      if (drawSome(g, fr.draw) === 'wait') return; // ドローの途中で誘発（最後の1枚で止まっていたら、ここでログを出して終わる）
      fr.draw = null;
    }
    if (!fr.card) { g.res.pop(); continue; } // ターン開始のドローだけの枠
    if (checkLO(g)) return;
    const p = g.ps[fr.owner], o = g.ps[1 - fr.owner];
    if (fr.i < fr.card.texts.length) {
      const t = fr.card.texts[fr.i]; fr.i++;
      if (!fr.only.includes(fr.i - 1)) { log(g, `  ${ok(p, tReq(t)) ? '発動しない（選ばなかった）' : '不発（色が足りない）'}：${VERBS[t.v].name}`); continue; }
      if (effect(g, t, fr, p, o) === 'wait') return;
      continue;
    }
    p.exile.push(fr.card); g.res.pop();
  }
  g.res = null;
  checkLO(g);
}
function effect(g, t, fr, p, o) {
  // 誘発で使ったときは、枚数が半分（切り上げ：4→2、3→2、2→1、1→1）
  const n = fr.trig && cfg.trigHalf ? Math.ceil((t.n || 1) / 2) : (t.n || 1), own = fr.owner, other = 1 - fr.owner;
  switch (t.v) {
    case 'mill': fr.draw = { who: other, left: n, done: 0, why: 'mill', to: 'grave' }; return drawSome(g, fr.draw);
    case 'gexile': {
      if (t.sel === 'any' && o.grave.length) {
        const k = Math.min(n, o.grave.length);
        g.pending = { kind: 'pick', who: own, title: `${o.name}の墓地から${k}枚選んで除外`, src: [other, 'grave'], need: k, sel: [], act: 'exile' };
        return 'wait';
      }
      const m = o.grave.splice(Math.max(0, o.grave.length - n)); o.exile.push(...m); log(g, `  ${o.name}の墓地から${m.length}枚除外`); break;
    }
    case 'bexile': fr.draw = { who: other, left: n, done: 0, why: 'bexile', to: 'exile', from: 'bottom' }; return drawSome(g, fr.draw);
    case 'draw': fr.draw = { who: own, left: n, done: 0, why: 'self' }; return drawSome(g, fr.draw);
    case 'force': fr.draw = { who: other, left: n, done: 0, why: 'force' }; return drawSome(g, fr.draw);
    case 'recycle': {
      if (t.sel === 'any' && p.grave.length) {
        const k = Math.min(n, p.grave.length);
        g.pending = { kind: 'pick', who: own, title: `自分の墓地から${k}枚選んで山札の下へ`, src: [own, 'grave'], need: k, sel: [], act: 'recycle' };
        return 'wait';
      }
      const m = p.grave.splice(0, n); p.deck.push(...m); log(g, `  墓地から${m.length}枚を山札の下へ（残り山札 ${p.deck.length}）`); break;
    }
    case 'lock': {
      if (!o.field.some(f => !f.card.resist)) { log(g, '  止められる場のカードがない'); break; }
      g.pending = { kind: 'pick', who: own, title: `${o.name}の場のカードを1枚選んで止める`, src: [other, 'field'], need: 1, sel: [], act: 'lock', period: t.period };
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
      g.pending = { kind: 'pick', who: other, title: `${o.name}が手札から${k}枚選んで除外`, src: [other, 'hand'], need: k, sel: [], act: 'exile' };
      return 'wait';
    }
  }
}

// ---- 保留中の選択（g.pending）を進める ----
// 誘発を使うかどうか（任意）。使うならその場でコスト0で解決し、終わったら元の処理の続きに戻る
export function useTrigger(g, yes) {
  const pd = g.pending; if (!pd || pd.kind !== 'trigger') return;
  g.pending = null;
  const z = pd.zone || 'hand', P = g.ps[pd.who], card = P[z].find(c => c.uid === pd.uid);
  if (yes && card) {
    save(g);
    P[z] = P[z].filter(c => c.uid !== pd.uid);
    log(g, `  ${P.name}が「${card.name}」を誘発で使用（コスト0）`);
    const fi = fireIdx(P, card).filter(i => card.texts[i].trig); // 誘発で使うと、誘発の付いたテキストだけ発動
    // 誘発テキストが2つ以上発動できるなら、どれか1つを選ぶ（盛るほど撃ち返しが大きくなるのを防ぐ）
    if (fi.length > 1) { g.pending = { kind: 'texts', trigger: true, single: true, card, on: [fi[0]], fi, who: pd.who }; return; }
    pushFrame(g, card, pd.who, fi, true);
  }
  resolve(g);
}
// テキスト選択を確定する
export function chooseTexts(g, on) {
  const pd = g.pending; if (!pd || pd.kind !== 'texts') return;
  g.pending = null;
  let sel = on.filter(i => pd.fi.includes(i));
  if (pd.single) sel = sel.slice(0, 1);
  if (pd.trigger) { pushFrame(g, pd.card, pd.who, sel, true); return resolve(g); }
  payFor(g, pd.zone, pd.uid, sel);
}
// コストのカード、または対象を確定する（pd.sel に uid が入っていること）
export function confirmPick(g) {
  const pd = g.pending; if (!pd || pd.sel.length !== pd.need) return;
  if (pd.kind === 'cost') { g.pending = null; return doPlay(g, pd.zone, pd.uid, pd.sel, pd.only); }
  const [pi, z] = pd.src, P = g.ps[pi];
  if (pd.act === 'recycle') {
    const m = P.grave.filter(c => pd.sel.includes(c.uid));
    P.grave = P.grave.filter(c => !pd.sel.includes(c.uid)); P.deck.push(...m);
    log(g, `  ${m.map(c => c.name).join('、')}を山札の下へ（残り山札 ${P.deck.length}）`);
  } else if (pd.act === 'lock') {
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
// やめられるのは、自分で使い始めたカードのテキスト選択とコストだけ
export const cancelPending = g => { if (g.pending && (g.pending.kind === 'cost' || (g.pending.kind === 'texts' && !g.pending.trigger))) g.pending = null; };
// 選択の候補（UIとbotの両方で使う）
export function pendingItems(g) {
  const pd = g.pending; if (!pd || !pd.need) return [];
  const [pi, z] = pd.kind === 'cost' ? [g.cur, 'hand'] : pd.src, P = g.ps[pi];
  return z === 'field' ? P.field.filter(f => !f.card.resist).map(f => f.card) : P[z].filter(c => c.uid !== pd.uid);
}
// 今、判断する番のプレイヤー（誘発や対象選択では、その人）
export const actor = g => g.winner == null && g.pending && g.pending.who != null ? g.pending.who : g.cur;
