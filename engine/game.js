// 対戦の進行。状態 g を受け取って書き換える純粋なロジック（DOMに触れない）。
// 画面側は、操作の前後で render するだけ。
import { cfg, VERBS, tReq, costOf, cCost, fieldColors, trigPayOf, isRefl, isStop, canRefl, reflPay, amount } from './rules.js';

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

// 直前のログに「だれが・どのカードを・どう使ったか」を付ける（画面で相手の動きを見せるため。ルールには関係しない）
// at〜end：その結果の行　d・a：使う前と終わった後の山札の枚数　on：反射や守りの相手になったカード
function mark(g, who, kind, card, from, on) {
  const e = g.log[g.log.length - 1]; if (!e || !card) return;
  (e.ev = e.ev || []).push({ who, kind, card, ...(from ? { from } : {}), ...(on ? { on: on.uid, onName: on.name } : {}), at: e.lines.length, d: g.ps.map(p => p.deck.length) });
}
// カードの効果が終わったところで、記録を閉じる
function unmark(g, card) {
  for (const e of g.log.slice(-4)) for (const x of e.ev || []) if (x.end == null && (x.card.uid === card.uid && x.kind !== 'field' && x.kind !== 'abil' || x.on === card.uid)) { x.end = e.lines.length; x.a = g.ps.map(p => p.deck.length); }
}

/**
 * 対戦を始める。
 * seats: [{ deckName, cards, ctl: 'human' | 'bot', av: アイコン（省略可） }, …] の2人分
 * 席に name を渡すとログの呼び名になり、id を渡すとカードの uid が「id＋並び順」に固定される（フレンド戦で、2台のカードを同じ名前で呼ぶため）
 * rng: 乱数（テストで固定するため差し替え可能）
 * first: 先攻の席（0か1）。省くとコイントスで決める　coin: ログに「コイントスで」と出すか（フレンド戦は、先に決めた結果を first で渡す）
 */
export function createGame(seats, { rng = Math.random, first, coin = first == null } = {}) {
  const ps = seats.map((s, i) => ({
    name: s.name || 'P' + (i + 1), deckName: s.deckName, ...(s.av ? { av: s.av } : {}), ctl: s.ctl === 'bot' ? 'bot' : 'human',
    deck: clone(s.cards).map((c, k) => (c.uid = s.id ? s.id + k : uid(), c)), hand: [], grave: [], exile: [], field: [],
  }));
  ps.forEach(p => p.hand.push(...p.deck.splice(0, 2)));
  if (first == null) first = rng() < 0.5 ? 0 : 1;
  // res：解決中のカードのスタック（誘発が割り込むと上に積まれる）。空のときは null
  const g = { ps, cur: first, first, turn: 1, drew: false, winner: null, pending: null, res: null, log: [], botActs: 0, botPlan: null, rng };
  log(g, `${ps[0].deckName} 対 ${ps[1].deckName}。${coin ? 'コイントスで' : ''}${ps[first].name}が先攻`);
  startTurn(g);
  return g;
}

// ---- 色 ----
export function avail(p) {
  const c = { 1: 0, 2: 0, 3: 0, 4: 0 }; let r = 0;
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
export const fireIdx = (p, c) => (c.texts || []).map((t, i) => !VERBS[t.v].hand && ok(p, tReq(t)) ? i : -1).filter(i => i >= 0);
// 場の効果 fx（'disc' 軽減／'abil' 能力）が、基本の色 k で働いているか。何枚あっても1回分。止められている場は働かない
export const fxOn = (p, fx, k) => p.field.some(f => !f.lock && f.card.fx === fx && f.card.color === k);
// 軽減：軽減の場がある色を、発動するテキストが使うなら、その色1つにつきコスト-1。攻撃カードは最低1
export function costP(p, c, idx) {
  const base = costOf(c, idx);
  if (c.type === 'field') return base;
  const cols = new Set(idx.flatMap(i => tReq(c.texts[i])));
  let d = 0; for (const k of cols) if (fxOn(p, 'disc', k)) d += cfg.fieldDisc;
  return Math.max(cfg.minAtk, base - d);
}
export const nowCost = (p, c, only) => c.type === 'field' ? cCost(c) : costP(p, c, only || fireIdx(p, c));
export function minCost(p, c) {
  if (c.type === 'field') return cCost(c);
  const fi = fireIdx(p, c);
  return fi.length ? Math.min(...fi.map(i => costP(p, c, [i]))) : costP(p, c, []);
}
export const canPay = (p, c, z) => !isRefl(c) && p.hand.length - (z === 'hand' ? 1 : 0) >= minCost(p, c);
// 誘発できるか：誘発付きの攻撃カードなら、場の色に関係なく誘発できる（中のテキストは色がある分だけ発動）
// 場の色の条件はないが、誘発を付けたテキストが1つも発動できない（色がない）なら誘発しない（使っても何も起きないため）
// have：コストに払える手札の枚数。テキストごとにコストが違うので、払えるものだけを数える
export const trigIdx = (p, c, have = p.hand.length) => c && c.type === 'atk' && c.trigger ? fireIdx(p, c).filter(i => c.texts[i].trig && trigPayOf(c.texts[i]) <= have) : [];
export const canTrigger = (p, c, have) => trigIdx(p, c, have).length > 0;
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
    // 誘発のコストを払う手札があるときだけ聞く（引かされたカード自身は、コストに使えない）
    if (triggers(g, d) && canTrigger(P, c, P.hand.length - (to === 'hand' ? 1 : 0))) {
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
// ターン開始：墓地の一番古いカードを除外 → 場の能力（赤 → 紫） → ドロー（必須。青の能力があれば1枚多く）。山札が0枚になったら負け
// 能力で相手の誘発が割り込むことがあるので、残りの手順を g.start に置き、解決が済んだら続きから進める
function startTurn(g) {
  const p = me(g);
  if (cfg.decay && p.grave.length) { const c = p.grave.shift(); p.exile.push(c); log(g, `墓地の一番古い「${c.name}」を除外（膠着対策）`); }
  g.drew = true; g.start = ['red', 'purple', 'draw'];
  runStart(g);
}
const abilCard = (p, k) => (p.field.find(f => !f.lock && f.card.fx === 'abil' && f.card.color === k) || {}).card;
function runStart(g) {
  const p = me(g), o = opp(g);
  // 相手の山札を1枚動かす。誘発の判断を待つなら true
  const hit = d => { d = { who: 1 - g.cur, left: 1, done: 0, ...d }; if (drawSome(g, d) !== 'wait') return false; g.res = [{ card: null, owner: g.cur, draw: d }]; return true; };
  while (g.start.length && g.winner == null) {
    const s = g.start.shift();
    if (s === 'red' && fxOn(p, 'abil', 1) && o.deck.length) {
      log(g, '赤の場の能力'); mark(g, g.cur, 'abil', abilCard(p, 1)); if (hit({ why: 'mill', to: 'grave' })) return;
    } else if (s === 'purple' && fxOn(p, 'abil', 2)) {
      log(g, '紫の場の能力'); mark(g, g.cur, 'abil', abilCard(p, 2));
      if (o.grave.length) { const c = o.grave.shift(); o.exile.push(c); log(g, `  ${o.name}の墓地の一番古い「${c.name}」を除外`); }
      else if (o.deck.length && hit({ why: 'bexile', to: 'exile', from: 'bottom' })) return;
    } else if (s === 'draw' && p.deck.length) {
      const n = Math.min(p.deck.length, fxOn(p, 'abil', 3) ? 2 : 1);
      log(g, `${n}枚ドロー（残り山札 ${p.deck.length - n}）${n > 1 ? '：青の場の能力' : ''}`);
      drawSome(g, { who: g.cur, left: n, done: 0, why: null });
    }
    checkLO(g);
  }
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
  const p = me(g), card = p[z].find(c => c.uid === u); if (!card || isRefl(card)) return; // 反射は自分の番には使えない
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
// 選んだカードを、選んだ順に取り出す（墓地は古い順に除外され、除外は新しい順に拾うので、順番に意味がある）
const inOrder = (cards, sel) => sel.map(u => cards.find(c => c.uid === u)).filter(Boolean);
function doPlay(g, z, u, costs, only) {
  save(g);
  const p = me(g), card = p[z].find(c => c.uid === u);
  p[z] = p[z].filter(c => c.uid !== u);
  const from = z === 'grave' ? '墓地から' : '';
  log(g, card.type === 'field' ? `${from}「${card.name}」を場に配置` : `${from}「${card.name}」を使用`);
  if (costs.length) {
    const m = inOrder(p.hand, costs);
    p.hand = p.hand.filter(c => !costs.includes(c.uid)); p.grave.push(...m);
    log(g, `  コストとして${m.map(c => c.name).join('、')}を墓地へ`);
  }
  mark(g, g.cur, card.type === 'field' ? 'field' : 'play', card, z);
  if (card.type === 'field') { p.field.push({ card, lock: null }); return; }
  pushFrame(g, card, g.cur, only || fireIdx(p, card));
  if (!askBlock(g) && !askReflect(g)) resolve(g);
}
// ---- 守り（青の場の効果）：相手の番に、相手が攻撃カードを使ったとき（効果が出る前）、そのカードを丸ごと防ぐ ----
// 防いだ場は、このターンの終わり（＝次の自分のターン開始）まで止まる。守りの場が複数あれば、1枚ずつ防げる
const guards = p => p.field.filter(f => !f.lock && f.card.fx === 'guard' && f.card.color === 3);
function askBlock(g) {
  const who = 1 - g.cur, fr = topFrame(g);
  if (!guards(g.ps[who]).length || !fr.only.some(i => canRefl(fr.card.texts[i]))) return false; // 自分だけに効くカード（引く・拾う）は防げない
  g.pending = { kind: 'block', who, card: fr.card };
  return true;
}
/** 守りで防ぐかどうか（任意） */
export function useBlock(g, yes) {
  const pd = g.pending; if (!pd || pd.kind !== 'block') return;
  g.pending = null;
  if (!yes) { if (!askReflect(g)) resolve(g); return; }
  save(g);
  const P = g.ps[pd.who], f = guards(P).sort((a, b) => fieldColors(a.card).length - fieldColors(b.card).length)[0];
  f.lock = { exp: g.turn }; topFrame(g).blocked = true; g.blockN = (g.blockN || 0) + 1;
  log(g, `  ${P.name}の「${f.card.name}」が防いだ`); mark(g, pd.who, 'block', f.card, null, pd.card);
  resolve(g);
}
// ---- 反射：相手の番に、相手が攻撃カードを使ったとき（効果が出る前）、手札から使う ----
// 跳ね返せるテキストの番号。have はコストに払える手札（反射のカード自身では払えない）
// コストは誘発と同じ（2枚までのテキストは1枚、3枚以上は2枚）。♦の軽減の場があれば1安い（最低1）
export const reflCost = (p, stop) => Math.max(cfg.minAtk, reflPay(stop) - (fxOn(p, 'disc', 4) ? cfg.fieldDisc : 0));
export const reflIdx = (p, fr, stop, have = p.hand.length - 1) => ok(p, VERBS.refl.colors) && reflCost(p, stop) <= have ? fr.only.filter(i => canRefl(fr.card.texts[i])) : [];
const topFrame = g => g.res[g.res.length - 1];
function askReflect(g) {
  const who = 1 - g.cur, P = g.ps[who], 
    // 手札の反射のうち、払えるもの。同じ反射はどれを使っても同じなので、種類ごとに1枚
    alts = [false, true].map(stop => ({ stop, c: P.hand.find(c => isRefl(c) && isStop(c) === stop) })).filter(a => a.c && reflIdx(P, topFrame(g), a.stop).length).map(a => ({ uid: a.c.uid, stop: a.stop }));
  if (!alts.length) return false;
  g.pending = { kind: 'reflect', who, uid: alts[0].uid, alts, card: topFrame(g).card };
  return true;
}
/** 反射を使うかどうか（任意）。uid：手札のどの反射を使うか（省けば最初の候補）。跳ね返せるテキストが2つ以上あれば、どれか1つを選ぶ */
export function useReflect(g, yes, uid) {
  const pd = g.pending; if (!pd || pd.kind !== 'reflect') return;
  const use = pd.alts.find(a => a.uid === uid) || pd.alts[0];
  g.pending = null;
  if (!yes) return resolve(g);
  save(g);
  Object.assign(pd, use); // uid と stop
  const fi = reflIdx(g.ps[pd.who], topFrame(g), pd.stop);
  if (fi.length > 1) { g.pending = { kind: 'texts', reflect: true, single: true, card: pd.card, uid: pd.uid, stop: pd.stop, on: [fi[0]], fi, who: pd.who }; return; }
  payReflect(g, pd, fi[0]);
}
function payReflect(g, pd, i) {
  g.pending = { kind: 'cost', reflect: true, card: pd.card, uid: pd.uid, stop: pd.stop, i, who: pd.who, need: reflCost(g.ps[pd.who], pd.stop), sel: [] };
}

const pushFrame = (g, card, owner, only) => { (g.res = g.res || []).push({ card, owner, i: 0, only, draw: null }); };

function resolve(g) {
  resolveStack(g);
  if (g.winner == null && !g.pending && !g.res && g.start && g.start.length) runStart(g); // ターン開始の途中だったら続きへ
  // 「ターン終了」つきの反射：カードの処理が全部済んだら、そのターンを終わらせる
  if (g.winner == null && !g.pending && !g.res && g.stopT === g.turn) { g.stopT = null; log(g, `  反射で、${me(g).name}のターンが終わる`); endTurn(g); }
}
// スタックの一番上から順に解決する。誘発や対象選択で止まったら抜け、選択が済んだらまた呼ばれる
function resolveStack(g) {
  while (g.res && g.res.length) {
    const fr = g.res[g.res.length - 1];
    if (fr.draw) {
      if (drawSome(g, fr.draw) === 'wait') return; // ドローの途中で誘発（最後の1枚で止まっていたら、ここでログを出して終わる）
      fr.moved = (fr.moved || 0) + fr.draw.done; // このカードで動かした枚数（戻すで使う）
      fr.draw = null;
    }
    if (fr.retFrom != null) { // 戻す：直前のテキストで動かした枚数だけ、自分の除外から山札の下へ（回復）
      const P = g.ps[fr.owner], k = Math.min(fr.moved - fr.retFrom, P.exile.length); fr.retFrom = null;
      if (k > 0) { P.deck.push(...P.exile.splice(P.exile.length - k)); log(g, `  戻す：除外から${k}枚を${P.name}の山札の下へ`); }
    }
    if (!fr.card) { g.res.pop(); continue; } // 場の能力で山札を動かしただけの枠
    if (checkLO(g)) return;
    const p = g.ps[fr.owner], o = g.ps[1 - fr.owner];
    if (!fr.blocked && fr.i < fr.card.texts.length) {
      const t = fr.card.texts[fr.i]; fr.i++;
      if (!fr.only.includes(fr.i - 1)) { log(g, `  ${ok(p, tReq(t)) ? '発動しない（選ばなかった）' : '不発（色が足りない）'}：${VERBS[t.v].name}`); continue; }
      const rf = fr.rf === fr.i - 1; // 跳ね返されたテキスト：撃った側と受ける側を入れ替えて解決する
      if (rf) log(g, `  反射：${VERBS[t.v].name}が${p.name}に跳ね返る`);
      if (t.ret && !rf) { fr.moved = fr.moved || 0; fr.retFrom = fr.moved; }
      if ((rf ? effect(g, t, fr, o, p, true) : effect(g, t, fr, p, o)) === 'wait') return;
      continue;
    }
    p.exile.push(fr.card); g.res.pop(); unmark(g, fr.card);
  }
  g.res = null;
  checkLO(g);
}
function effect(g, t, fr, p, o, rf) {
  const n = amount(t, p.hand.length), own = rf ? 1 - fr.owner : fr.owner, other = 1 - own;
  if (n > (t.n || 1)) log(g, `  潤沢：手札が${p.hand.length}枚あるので、${t.n}枚→${n}枚`);
  switch (t.v) {
    case 'mill': fr.draw = { who: other, left: n, done: 0, why: 'mill', to: 'grave' }; return drawSome(g, fr.draw);
    case 'gexile': {
      if (t.sel === 'any' && o.grave.length) {
        const k = Math.min(n, o.grave.length);
        g.pending = { kind: 'pick', who: own, title: `${o.name}の墓地から${k}枚選んで除外`, src: [other, 'grave'], need: k, sel: [], act: 'exile' };
        return 'wait';
      }
      const m = o.grave.splice(Math.max(0, o.grave.length - n)); o.exile.push(...m); fr.moved = (fr.moved || 0) + m.length; log(g, `  ${o.name}の墓地から${m.length}枚除外`); break;
    }
    case 'bexile': fr.draw = { who: other, left: n, done: 0, why: 'bexile', to: 'exile', from: 'bottom' }; return drawSome(g, fr.draw);
    case 'back': {
      const m = p.exile.splice(Math.max(0, p.exile.length - n)); p.hand.push(...m); fr.moved = (fr.moved || 0) + m.length;
      log(g, m.length ? `  除外から「${m.map(c => c.name).join('」「')}」を手札へ` : '  除外にカードがない'); break;
    }
    case 'draw': fr.draw = { who: own, left: n, done: 0, why: 'self' }; return drawSome(g, fr.draw);
    case 'force': fr.draw = { who: other, left: n, done: 0, why: 'force' }; return drawSome(g, fr.draw);
    case 'lock': {
      if (!o.field.some(f => !f.card.resist)) { log(g, '  止められる場のカードがない'); break; }
      g.pending = { kind: 'pick', who: own, title: `${o.name}の場のカードを1枚選んで止める`, src: [other, 'field'], need: 1, sel: [], act: 'lock', period: t.period };
      return 'wait';
    }
    case 'hdisc': {
      let c = 0;
      for (let k = 0; k < n && o.hand.length; k++) { const j = Math.floor(g.rng() * o.hand.length); o.grave.push(...o.hand.splice(j, 1)); c++; }
      fr.moved = (fr.moved || 0) + c; log(g, `  ${o.name}の手札をランダムに${c}枚墓地へ`); break;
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
// 誘発を使うかどうか（任意）。使うならその場で手札をコストに払って解決し、終わったら元の処理の続きに戻る
export function useTrigger(g, yes) {
  const pd = g.pending; if (!pd || pd.kind !== 'trigger') return;
  g.pending = null;
  const z = pd.zone || 'hand', P = g.ps[pd.who], card = P[z].find(c => c.uid === pd.uid);
  if (yes && card) {
    save(g);
    P[z] = P[z].filter(c => c.uid !== pd.uid);
    log(g, `  ${P.name}が「${card.name}」を誘発で使用`);
    const fi = trigIdx(P, card); // 誘発で使うと、誘発の付いたテキストだけ発動
    // 誘発テキストが2つ以上発動できるなら、どれか1つを選ぶ（盛るほど撃ち返しが大きくなるのを防ぐ）
    if (fi.length > 1) { g.pending = { kind: 'texts', trigger: true, single: true, card, on: [fi[0]], fi, who: pd.who }; return; }
    return payTrigger(g, card, pd.who, fi);
  }
  resolve(g);
}
// 誘発で使うときのコスト：手札から選んで払ってから発動する
function payTrigger(g, card, who, sel) {
  const need = sel.length ? trigPayOf(card.texts[sel[0]]) : 0;
  if (need) { g.pending = { kind: 'cost', trigger: true, card, only: sel, who, need, sel: [] }; return; }
  pushFrame(g, card, who, sel); resolve(g);
}
// テキスト選択を確定する
export function chooseTexts(g, on) {
  const pd = g.pending; if (!pd || pd.kind !== 'texts') return;
  g.pending = null;
  let sel = on.filter(i => pd.fi.includes(i));
  if (pd.single) sel = sel.slice(0, 1);
  if (pd.trigger) return payTrigger(g, pd.card, pd.who, sel);
  if (pd.reflect) return payReflect(g, pd, sel[0]);
  payFor(g, pd.zone, pd.uid, sel);
}
// コストのカード、または対象を確定する（pd.sel に uid が入っていること）
export function confirmPick(g) {
  const pd = g.pending; if (!pd || pd.sel.length !== pd.need) return;
  if (pd.kind === 'cost' && pd.trigger) {
    g.pending = null;
    const P = g.ps[pd.who], m = inOrder(P.hand, pd.sel);
    P.hand = P.hand.filter(c => !pd.sel.includes(c.uid)); P.grave.push(...m);
    log(g, `  コストとして${m.map(c => c.name).join('、')}を墓地へ`);
    mark(g, pd.who, 'trig', pd.card);
    pushFrame(g, pd.card, pd.who, pd.only); return resolve(g);
  }
  if (pd.kind === 'cost' && pd.reflect) {
    g.pending = null;
    const P = g.ps[pd.who], c = P.hand.find(x => x.uid === pd.uid), m = inOrder(P.hand, pd.sel);
    P.hand = P.hand.filter(x => x !== c && !m.includes(x)); P.grave.push(...m); P.exile.push(c);
    topFrame(g).rf = pd.i; g.reflN = (g.reflN || 0) + 1; if (pd.stop) g.stopT = g.turn;
    log(g, `  ${P.name}が「${c.name}」を使用`); log(g, `  コストとして${m.map(x => x.name).join('、')}を墓地へ`); mark(g, pd.who, 'refl', c, null, pd.card);
    return resolve(g);
  }
  if (pd.kind === 'cost') { g.pending = null; return doPlay(g, pd.zone, pd.uid, pd.sel, pd.only); }
  const [pi, z] = pd.src, P = g.ps[pi];
  if (pd.act === 'lock') {
    const f = P.field.find(f => f.card.uid === pd.sel[0]);
    f.lock = { exp: g.turn + (pd.period === 'long' ? 1 : 0) };
    log(g, `  「${f.card.name}」を止めた（${pd.period === 'long' ? '相手の次のターン終了まで' : 'このターンの間'}）`);
  } else {
    const m = inOrder(P[z], pd.sel);
    P[z] = P[z].filter(c => !pd.sel.includes(c.uid)); P.exile.push(...m);
    const fr = g.res && g.res[g.res.length - 1]; if (fr) fr.moved = (fr.moved || 0) + m.length;
    log(g, `  ${m.map(c => c.name).join('、')}を除外`);
  }
  g.pending = null; resolve(g);
}
// やめられるのは、自分で使い始めたカードのテキスト選択とコストだけ
export const canCancel = pd => !!pd && ['cost', 'texts'].includes(pd.kind) && !pd.trigger && !pd.reflect;
export const cancelPending = g => { if (canCancel(g.pending)) g.pending = null; };
// 選択の候補（UIとbotの両方で使う）
export function pendingItems(g) {
  const pd = g.pending; if (!pd || !pd.need) return [];
  const [pi, z] = pd.kind === 'cost' ? [pd.who, 'hand'] : pd.src, P = g.ps[pi];
  return z === 'field' ? P.field.filter(f => !f.card.resist).map(f => f.card) : P[z].filter(c => c.uid !== pd.uid);
}
// 今、判断する番のプレイヤー（誘発や対象選択では、その人）
export const actor = g => g.winner == null && g.pending && g.pending.who != null ? g.pending.who : g.cur;
// 降参する。いつでもできる（who = 降参した席）
export function concede(g, who) {
  if (g.winner != null) return false;
  log(g, `${g.ps[who].name}が降参した`);
  g.pending = null; g.res = null; g.start = []; g.winner = 1 - who; g.concede = true;
  return true;
}
