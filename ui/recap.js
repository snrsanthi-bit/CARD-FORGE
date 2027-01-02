// 相手が何をしたかを見せる。
//   1. 反射・誘発・守りは、自分が使っても相手が使ってもカットインを出す（音も合わせる）。それ以外は、相手がカードを使ったとき、そのカードと結果を大きく出す（出している間はBOTを待たせる。タップで先へ）
//   2. 直前の相手の番にしたことを、対戦画面のボタンと一覧で見直せるようにする
// もとになる記録は、対戦ログの各項目に engine/game.js の mark() が付けた ev（だれが・どのカードを・どう使ったか）。
const TITLE = { play: 'カードを使った', grave: '墓地からカードを使った', field: '場に置いた', trig: '誘発で使った', refl: '反射で返した', block: '守りで防いだ', abil: '場の能力' };
// 割り込まれたとき（反射・誘発・守り）は、画面を横切るカットインで見せる：[英字, 日本語, ひとこと]
const BAND = {
  refl: ['REFLECT', '反射', (x, me) => `「${x.onName}」${me ? 'を跳ね返した' : 'が跳ね返された'}`],
  trig: ['TRIGGER', '誘発', x => `「${x.card.name}」が発動`],
  block: ['BLOCK', '守り', (x, me) => `「${x.onName}」${me ? 'を防いだ' : 'が防がれた'}`],
};
const MINE = 1800; // 自分が使ったときのカットイン。何をしたかはわかっているので、少し短め
const TIME = { abil: 1000, field: 1300, block: 2000, refl: 2500, trig: 2500 }, LONG = 2000, SOFT = 900; // SOFT：引く・拾うだけで、こちらには何も起きないカード
const soft = (x, v) => x.kind === 'play' && x.d[v] === x.after[v] && x.card.texts.every(t => ['draw', 'back'].includes(t.v));
let X, game = null, shown = 0, queue = [], now = null, timer = null, box = null, since = 0, hold = null;
// 出た直後に押されても飛ばさない。「決定」などを押した勢いの次の1回で、読む前に消えてしまうため（ミリ秒）
const HOLD = { band: 1000, mine: 600, card: 400 };
const skip = () => { if (now && performance.now() - since >= (!BAND[now.kind] ? HOLD.card : now.who === viewer(game) ? HOLD.mine : HOLD.band)) next(); };

/** x: { card(c), esc, done() 見せ終わった, mode() 'auto' | 'tap' | 'off' } */
export const initRecap = x => { X = x; };
/** 画面の前にいる人の席。1人で見ているときだけ（BOT同士と、1台で2人のときは -1） */
export const viewer = g => { const h = g ? [0, 1].filter(i => g.ps[i].ctl !== 'bot') : []; return h.length === 1 ? h[0] : -1; };
export const cutting = () => !!now || !!hold;
// 「ターン終了」つきの反射か。切り替わりの表示より先に反射を見せ、そのあとで切り替わりを出す
const ends = x => x.kind === 'refl' && x.card.texts.some(t => t.stop);
// 最初の1枚は、ターンの切り替わりの表示が終わってから
const start = () => { const w = X.wait(); if (!w || queue.some(ends)) return next(); document.body.classList.add('holding'); hold = setTimeout(next, w); };

// ログから、起きた順に取り出す。lines は、そのカードで起きたこと（コストの行は除く）
export function events(g) {
  const v = viewer(g), out = [];
  const you = s => v < 0 ? s : s.split(g.ps[v].name).join('あなた').split(g.ps[1 - v].name).join('相手');
  for (const [row, e] of g.log.entries()) (e.ev || []).forEach((x, i) => {
    // 間に割り込んだ誘発などの行は、そちらの結果なので除く
    const inner = e.ev.filter((y, k) => k > i && !y.on), lines = e.lines.filter((l, n) => n >= x.at && n < (x.end ?? e.lines.length) && !inner.some(y => n >= y.at && n < (y.end ?? e.lines.length)) && !/^コストとして|を誘発で使用$|^\S+が「.*」を使用$|が防いだ$/.test(l));
    out.push({ ...x, row, t: e.t, lines: lines.map(you) });
  });
  out.forEach((x, i) => { const later = out.find((y, k) => k > i && y.row !== x.row); x.after = x.a || (later ? later.d : g.ps.map(p => p.deck.length)); });
  return out;
}
/** 直前の（進行中なら今の）相手の番からあとに、相手がしたこと */
export function recent(g) {
  const v = viewer(g); if (v < 0) return [];
  const from = g.cur === v ? g.turn - 1 : g.turn;
  return events(g).filter(x => x.who !== v && x.t >= from);
}
const titleOf = x => TITLE[x.kind === 'play' && x.from === 'grave' ? 'grave' : x.kind];
export const itemH = (x, note = '') => `<div class="recapitem">${X.card(x.card)}<div><div class="subtitle">${titleOf(x)}</div><b>${X.esc(x.card.name)}</b>${x.onName ? `<div class="recapon">あなたの「${X.esc(x.onName)}」に対して</div>` : ''}${x.lines.length ? `<ul>${x.lines.map(l => `<li>${X.esc(l)}</li>`).join('')}</ul>` : ''}${note}</div></div>`;

// ログの下に並べる短い形
const SHORT = { play: '', grave: '墓地から', field: '場へ', trig: '誘発', refl: '反射', block: '守り', abil: 'ターン開始' };
export const moveH = x => { const k = SHORT[x.kind === 'play' && x.from === 'grave' ? 'grave' : x.kind]; return `<div class="recapline k-${x.kind}"><b>${X.esc(x.card.name)}</b>${k ? `<small>${k}</small>` : ''}${[x.onName ? `あなたの「${x.onName}」を${x.kind === 'block' ? '防いだ' : '跳ね返した'}` : '', ...x.lines].filter(Boolean).map(l => `<div>${X.esc(l)}</div>`).join('')}</div>`; };

function next() {
  const was = now;
  clearTimeout(timer); clearTimeout(hold); timer = hold = null; document.body.classList.remove('holding');
  if (was && ends(was)) {
    X.turn();
    if (queue.length && X.wait()) { now = null; document.body.classList.remove('cutting'); box.innerHTML = ''; return start(); }
  }
  now = queue.shift() || null;
  document.body.classList.toggle('cutting', !!now);
  if (!now) { if (box) box.innerHTML = ''; X.done(); return; }
  since = performance.now();
  // 山札の増減は、使われた側（相手の動きなら自分、自分の動きなら相手）の数字を出す
  const v = viewer(game), me = now.who === v, hit = 1 - now.who, a = now.d[hit], b = now.after[hit], tap = X.mode() === 'tap';
  const life = a !== b ? `<p class="cutlife">${me ? '相手' : 'あなた'}の山札 <s>${a}</s> → <strong>${b}</strong></p>` : '';
  if (!box) { box = document.createElement('div'); box.id = 'cut'; box.addEventListener('click', e => { e.stopPropagation(); skip(); }); document.body.append(box); }
  const hint = `${tap ? 'タップで次へ' : 'タップで飛ばす'}${queue.length ? `（あと${queue.length}）` : ''}`, band = BAND[now.kind];
  // カットインでは、結果のうち山札の増減は数字で出すので、それ以外の行だけを添える
  if (band) box.innerHTML = `<div class="cutin k-${now.kind}${me ? ' mine' : ''}" role="status"><div class="cutin-card">${X.card(now.card)}</div><div class="cutin-content"><h2 class="cutin-title" aria-hidden="true">${band[0]}</h2><div class="cutin-subtitle"><span>${me ? 'あなた' : '相手'}の${band[1]}</span></div><p class="cutin-description">${X.esc(band[2](now, me))}</p>${now.lines.filter(l => !/^反射：/.test(l)).slice(0, 2).map(l => `<p class="cutin-description">${X.esc(l)}</p>`).join('')}${ends(now) ? `<p class="cutin-end">${me ? '相手' : 'あなた'}のターン終了</p>` : ''}${life}</div><span class="cutin-skip">${hint}</span></div>`;
  else box.innerHTML = `<div class="cutcard k-${now.kind}" role="status"><div class="cuthead">${now.kind === 'abil' ? '相手のターン開始：' : '相手が'}${titleOf(now)}</div>${itemH(now, life)}<div class="cutnext">${hint}</div></div>`;
  if (band) X.sound(now.kind);
  if (!tap) timer = setTimeout(next, band && me ? MINE : soft(now, v) ? SOFT : TIME[now.kind] || LONG);
}
/** 描画のたびに呼ぶ。新しく起きた相手の動きを見せる */
export function syncRecap(g, on) {
  const n = g ? g.log.reduce((a, e) => a + (e.ev ? e.ev.length : 0), 0) : 0;
  if (!g || !on || g !== game || n < shown || X.mode() === 'off' || viewer(g) < 0) { // 対戦が替わった・戻した：途中のものは見せない
    // カットインを出さない設定やBOT同士でも、新しく起きたぶんの音だけは鳴らす
    if (g && on && g === game && n > shown) for (const x of events(g).slice(shown)) if (BAND[x.kind]) X.sound(x.kind);
    const was = now || hold; clearTimeout(hold); hold = null; document.body.classList.remove('holding'); game = g; shown = n; queue = [];
    if (was) { now = null; clearTimeout(timer); document.body.classList.remove('cutting'); if (box) box.innerHTML = ''; }
    return;
  }
  if (n === shown) return;
  queue.push(...events(g).slice(shown).filter(x => x.who !== viewer(g) || BAND[x.kind])); shown = n;
  if (!now && !hold && queue.length) start();
}
document.addEventListener('keydown', e => { if (now && ['Enter', ' ', 'Escape'].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) skip(); } }, true);
