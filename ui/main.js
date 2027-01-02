// 画面・操作・保存。ルールは engine/、botは bot/ にある。
import { COL, CJ, HEX, TRIGGER_HEX, COLORS, fieldColors, VERBS, cfg, tReq, tUp, tCost, cCost, autoName, sync, T, F, A, deckProblem, DECK_SIZE, normalizeCard, canRet, trigPayOf, isRefl, isStop, reflPay, fxFor, FIELD_FX, ABIL, ABIL_SHORT, fxText, canRich, amount } from '../engine/rules.js';
import { TEMPLATES } from '../engine/templates.js';
import { hooks, createGame, me, opp, avail, ok, nowCost, canPay, endTurn, tryPlay, chooseTexts, confirmPick, cancelPending, pendingItems, actor, useTrigger, trigIdx, useReflect, useBlock, reflIdx, reflCost, fireIdx } from '../engine/game.js';
import { CHOICES, levelName, levelStep } from '../bot/levels.js';
import { ponder } from '../bot/route.js';
import { initRecap, syncRecap, cutting, recent, viewer, itemH, moveH } from './recap.js';
import { plan } from '../bot/nav.js';
import { simulate } from '../sim/simulate.js';
import { encodeDeck, decodeDeck, keyIndex, cleanLine, cleanAv, LINE_MAX } from '../engine/deckcode.js';
import { STEPS, PART_NAMES, TUT_P1, TUT_P2, TUT_EXTRA, tutorialBot } from './tutorial.js';
import { controls, paint, reactionSE, turnWait, turnAgain } from './effects.js';
import { okAct } from '../engine/match.js';
import * as friend from './friend.js';

const KEY = 'cardedit-mock-v1';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
// デッキのカードを写し、キーカードの位置を印に直す（印はカードに付けて、並べ替えてもついていくようにする）
const withKey = d => { const k = keyIndex(d); return clone(d.cards).map((c, i) => { delete c.key; if (i === k) c.key = true; return c; }); };
let uc = 1;
const uid = () => 'u' + Date.now().toString(36) + (uc++);

// ---- 状態 ----
let G = null, hist = [], botTimer = null;
let lib = { mine: [
  { id: 'm-1', name: 'マイデッキ1', cards: withKey(TEMPLATES[0]), line: TEMPLATES[0].line, av: TEMPLATES[0].av },
  { id: 'm-2', name: 'マイデッキ2', cards: withKey(TEMPLATES[1]), line: TEMPLATES[1].line, av: TEMPLATES[1].av },
] };
let setup = { p: [{ deck: 'm-1', ctl: 'human', lvl: 'normal' }, { deck: 't-control', ctl: 'bot', lvl: 'normal' }], speed: 700, first: null };
const lvlOf = st => CHOICES.includes(st && st.lvl) ? st.lvl : 'normal';
let S = { view: 'decks', deckView: 'decks', edit: 'm-1', sel: 0, hide: true, log: true, modal: null, msg: '', drag: null, light: false, simRes: null, simN: 100, showBot: false, page: 'list', move: null, menu: false, dock: false };
const DOCK_KEY = 'cardforge-rules-dock'; // PCのデッキ編集で、ルールを横に開いたままにするか
try { S.dock = localStorage.getItem(DOCK_KEY) === '1'; } catch (e) {}

// スマホ（幅が狭い、または横向きで高さが低い）。対戦画面を1画面に収め、カードはタップで拡大してから使う。CSS側の条件と揃えること
const SMALL = matchMedia('(max-width:760px),(max-height:480px)');
const small = () => SMALL.matches;
// 横画面の並び（body.land）：端末が横向きのときと、縦のまま盤面を90度回しているとき（body.rot90。全画面や向きの固定ができない iPhone 用）
const LOW = matchMedia('(max-height:480px)'), PORTRAIT = matchMedia('(orientation:portrait)');
const turned = () => !!S.turn && small() && PORTRAIT.matches;
// スマホの横画面のデッキ編集は2列（左に一覧、右に編集・確認・ルール）。チュートリアルは説明で幅を使うので1画面ずつ
const two = () => small() && (LOW.matches || turned()) && !S.tut;
// 文字の大きさ。CSSの --fs に倍率を渡すだけで、枠や余白は変えない
const FONT = [['小', 1, 'small'], ['標準', 1.12, 'medium'], ['大', 1.4, 'large']], FONT_KEY = 'cardforge-font';
let font = 1; try { font = Math.max(0, Math.min(FONT.length - 1, +(localStorage.getItem(FONT_KEY) ?? 1))) || 0; } catch (e) {}
const applyFont = () => { const e = document.documentElement; e.style.setProperty('--fs', FONT[font][1]); e.dataset.fontSize = FONT[font][2]; };
function setFont(i) { font = i; applyFont(); try { localStorage.setItem(FONT_KEY, i); } catch (e) {} }
applyFont();
// 全画面＋横向き。できる端末では本物の全画面と向きの固定を使い、できなければ盤面を回す
async function toggleFull() {
  const el = document.documentElement, FULL_TIP = 'cardforge-full-tip';
  if (document.fullscreenElement) { S.turn = false; await document.exitFullscreen().catch(() => {}); return render(); }
  if (S.turn) { S.turn = false; return render(); }
  let full = false;
  if (el.requestFullscreen) { try { await el.requestFullscreen({ navigationUI: 'hide' }); full = true; } catch (e) {} }
  if (full) { try { await screen.orientation.lock('landscape'); } catch (e) { S.turn = true; } }
  else {
    S.turn = true;
    const app = matchMedia('(display-mode:standalone),(display-mode:fullscreen)').matches || navigator.standalone;
    let told = true; try { told = !!localStorage.getItem(FULL_TIP); localStorage.setItem(FULL_TIP, '1'); } catch (e) {}
    if (!app && !told) flash('スマホを横に持ってください。「ホーム画面に追加」から開くと、アドレスバーも消えます');
  }
  render();
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { S.turn = false; try { screen.orientation.unlock(); } catch (e) {} } render(); });

const shared = () => lib.shared || (lib.shared = []);
const deckById = id => TEMPLATES.find(t => t.id === id) || lib.mine.find(m => m.id === id) || shared().find(m => m.id === id) || lib.mine[0] || TEMPLATES[0];
const sameCards = (a, b) => JSON.stringify(a.map(c => [cardColors(c), c.fx, c.resist, c.texts])) === JSON.stringify(b.map(c => [cardColors(c), c.fx, c.resist, c.texts]));
const tplSame = dk => TEMPLATES.find(t => sameCards(t.cards, dk.cards));
// デッキの一文。まだ書いていなくても、中身がテンプレートのままならその一文を使う
const lineOf = dk => dk.line ?? tplSame(dk)?.line ?? '';
// デッキのアイコン（ui/avatars/ の画像）。選んでいないデッキは、中身がテンプレートのままならその絵、違えば中折れ帽
const AVATARS = { fedora: '中折れ帽', cat: '猫', chihuahua: 'チワワ', wolf: '狼', owl: 'フクロウ', raven: 'カラス', cobra: 'コブラ', knight: 'ナイト', crown: '王冠', jester: '道化師', rose: 'バラ', skull: 'ドクロ' };
const okAv = v => Object.hasOwn(AVATARS, v || '') ? v : 'fedora';
const avOf = dk => okAv(dk.av || tplSame(dk)?.av);
const avImg = v => `<img src="./ui/avatars/${okAv(v)}.png" alt="" width="164" height="164">`;
const avBtn = dk => `<button type="button" class="avatar" data-a="avEdit" data-id="${dk.id}" aria-label="アイコンを変える（今は${AVATARS[avOf(dk)]}）" title="アイコンを変える">${avImg(avOf(dk))}</button>`;
// 編集できないデッキ：テンプレート（t-）と、受け取ったデッキ（s-）
const isTpl = id => id.startsWith('t-') || id.startsWith('s-');
const isShared = id => id.startsWith('s-');
// ---- 共有 ----
const baseUrl = () => location.origin + location.pathname;
const deckUrl = dk => `${baseUrl()}?deck=${encodeDeck(dk)}`;
const xUrl = (text, url) => `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
const xBtn = (text, url, label = 'Xに投稿') => `<a class="xbtn" href="${esc(xUrl(text, url))}" target="_blank" rel="noopener">${label}</a>`;
// 受け取ったデッキを保存する（同じものは1つにまとめ、新しい10個まで）
function addShared(d) {
  const code = encodeDeck(d), hit = shared().find(m => m.code === code);
  if (hit) return hit.id;
  const id = 's-' + uid();
  shared().unshift({ id, name: d.name, code, cards: d.cards, line: d.line, face: d.face, av: d.av });
  lib.shared = shared().slice(0, 10);
  persist();
  return id;
}
const edDeck = () => deckById(S.edit);
const edc = () => edDeck().cards[S.sel];
const isBot = i => G.ps[i].ctl === 'bot'; // フレンド戦の相手の席も、ここでは「自分が操作しない席」として true
const nm = i => G.net ? (i ? '相手' : 'あなた') : `PLAYER ${i + 1}`;
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify({ lib, setup })); } catch (e) {} };
function flash(t) { S.msg = t; render(); setTimeout(() => { S.msg = ''; render(); }, 2200); }

// ---- engine とのつなぎ ----
hooks.save = g => { if (g === G && !g.net) { hist.push(JSON.stringify(G)); if (hist.length > 80) hist.shift(); } };
hooks.notify = m => { if (!G || !G.net || G.cur === 0) flash(m); };
const restore = json => { const g = JSON.parse(json); g.rng = Math.random; return g; };
// 対戦に使えないデッキがあれば、その説明を返す
function setupProblem() {
  for (const [i, st] of setup.p.entries()) {
    const dk = deckById(st.deck), pr = deckProblem(dk.cards);
    if (pr) return `PLAYER ${i + 1}の「${dk.name}」は${pr}`;
  }
  return null;
}
// 結果の画面から直すデッキの席：人が1人ならその人、2人なら負けた人。BOT同士なら無し
const fixSeat = () => { const h = [0, 1].filter(i => !isBot(i)); return h.length === 2 ? (G.winner < 0 ? 0 : 1 - G.winner) : h.length ? h[0] : null; };
// 「このデッキを修正する」から来て、そのデッキを開いているか（同じ相手との再戦を出す）
const again = () => S.again && S.again.id === S.edit && !friend.room() ? S.again : null;
let opening = null; // 始めたばかりの対戦。対戦画面に最初に出たときに、どちらの番からかを見せる
// 対戦を始める。20枚でないデッキがあれば始めない（false を返す）
function newGame() {
  if (botTimer) { clearTimeout(botTimer); botTimer = null; }
  if (setupProblem()) { G = null; hist = []; return false; }
  G = createGame(setup.p.map(st => { const dk = deckById(st.deck); return { deckName: dk.name, cards: dk.cards, ctl: st.ctl, av: avOf(dk) }; }), { first: setup.first === 0 || setup.first === 1 ? setup.first : null }); // null はコイントス
  G.ps.forEach((p, i) => { p.lvl = lvlOf(setup.p[i]); p.deckId = setup.p[i].deck; }); // BOTの強さと、使ったデッキ（結果の画面から直しに行くため）
  hist = []; opening = G;
  return true;
}
// botの番なら少し待ってから1手進める
// ルール・メニュー・カードの拡大を開いている間は、BOTも待つ（閉じると再開する）
const reading = () => S.rules || S.menu || S.zoom || S.modal === 'recap' || cutting();
function schedule() {
  think();
  if (reading() || !G || G.net || G.winner != null || botTimer || !isBot(actor(G))) return;
  const act = () => { botTimer = null; if (!reading() && G && G.winner == null && isBot(actor(G))) { if (S.tut && G.tutorial && !G.pending) tutorialBot(G); else levelStep(G, G.ps[actor(G)].lvl || 'normal'); render(); } };
  botTimer = setTimeout(() => {
    const lv = G && G.winner == null && isBot(actor(G)) ? G.ps[actor(G)].lvl : null;
    if (reading() || (S.tut && G.tutorial) || !['hard', 'max'].includes(lv)) return act();
    // 「つよい」「最強」は考えることが多いので、画面が止まらないように少しずつ考えてから打つ
    const step = plan(G, lv);
    const tick = () => { const t = performance.now(); let done; do done = step(); while (!done && performance.now() - t < 12); if (done) act(); else botTimer = setTimeout(tick, 0); };
    tick();
  }, S.tut && G.tutorial ? 1100 : Math.max(setup.speed, viewer(G) < 0 ? 0 : turnWait()));
}
// 「やさしい」のBOTは、相手の番のあいだに先のルートを組んでおく。操作が引っかからないよう、少しずつ進める
let thinking = null;
function think() {
  if (!G || G.net || G.tutorial || G.winner != null || G.pending || G.res || (thinking && thinking.g === G && thinking.t === G.turn)) return;
  const i = 1 - G.cur; if (!isBot(i) || G.ps[i].lvl !== 'easy') return;
  const me = thinking = { g: G, t: G.turn }, step = ponder(G, i);
  const tick = () => {
    if (thinking !== me || G !== me.g || G.turn !== me.t || G.winner != null) return; // 番が変わった、対戦が変わった
    const t = performance.now(); let done; do done = step(); while (!done && performance.now() - t < 8);
    if (!done) setTimeout(tick, 30);
  };
  setTimeout(tick, 50);
}
function runSim(n) {
  const decks = setup.p.map(st => { const dk = deckById(st.deck); return { name: dk.name, cards: dk.cards }; });
  S.simRes = simulate(decks, n); S.modal = 'simres'; render();
}

/* ================= 部品（The Midnight Club デザイン） ================= */
// カードの真ん中のマーク。文字の♥♣♠♦は機種によって形が変わるので、図形で描く（1赤♥ 2紫♣ 3青♠ 4反射♦）
const SUIT={1:'M50 90C22 66 9 50 9 32 9 18 19 9 30 9 40 9 47 15 50 25 53 15 60 9 70 9 81 9 91 18 91 32 91 50 78 66 50 90Z',2:'M50 8a20 20 0 0 1 17 31 20 20 0 1 1-11 28C57 80 61 87 68 92H32C39 87 43 80 44 67A20 20 0 1 1 33 39 20 20 0 0 1 50 8Z',3:'M50 6C68 24 92 42 92 64 92 77 83 85 72 85 63 85 57 81 53 73 54 83 59 90 67 95H33C41 90 46 83 47 73 43 81 37 85 28 85 17 85 8 77 8 64 8 42 32 24 50 6Z',4:'M50 4 86 50 50 96 14 50Z'};
// 攻撃カードはマークだけ。場のカードは、カジノのチップの中にその色のマーク。2色以上の場は、チップの縁を色ごとに塗り分ける
const emblem=(c,ks)=>{const k=ks[0]||1,N=ks.length===3?12:10,w=360/N;if(c.type!=='field')return`<svg viewBox="0 0 100 100"><path fill="${HEX[k]}" d="${SUIT[k]}"/></svg>`;
 return`<svg class="chipmark" viewBox="0 0 100 100"><g fill="none">${ks.map((x,j)=>`<g stroke="${HEX[x]}" stroke-width="12.5">${Array.from({length:N},(_,i)=>i).filter(i=>i%ks.length===j).map(i=>{const a=(i+.21)*w*Math.PI/180,b=(i+.79)*w*Math.PI/180,q=t=>`${(50+43*Math.sin(t)).toFixed(1)} ${(50-43*Math.cos(t)).toFixed(1)}`;return`<path d="M${q(a)}A43 43 0 0 1 ${q(b)}"/>`}).join('')}</g>`).join('')}<circle cx="50" cy="50" r="36.5" stroke="${HEX[k]}" stroke-width="1.2"/><circle cx="50" cy="50" r="32.5" stroke="${HEX[k]}" stroke-width="1.8"/></g><path fill="${HEX[k]}" d="${SUIT[k]}" transform="translate(30 30.5) scale(.4)"/></svg>`};
// コストの表示。反射は、相手の番に使うときに払う手札の枚数
const costNum=c=>isRefl(c)?reflPay(isStop(c)):cCost(c);
const kwCost=t=>t.trig?cfg.trigger:t.ret?cfg.ret:t.rich?cfg.rich:0;
const pad=i=>String(i).padStart(2,'0');
const orbs=ks=>ks.map(k=>`<i class="orb" style="--c:${k==='R'?'conic-gradient(#D8433B,#8450C6,#2A7AD6,#D8433B)':k==='T'?TRIGGER_HEX:HEX[k]}"></i>`).join('');
const cardColors=c=>c.type==='field'?fieldColors(c):[...new Set((c.texts||[]).flatMap(tReq))];
const fieldDesc=c=>fieldColors(c).map(k=>CJ[k]).join('と')+'を出す'+(c.resist?'／相手に止められない':'')+(c.fx?'／'+fxText(c):'');
const effText=c=>c.type==='field'?fieldDesc(c):(c.texts||[]).map(t=>VERBS[t.v].d(t)).join(' / ');
function cardH(c,o={}){
 if(o.back)return'<div class="card back" role="img" aria-label="裏向きのカード"></div>';
 const cs=cardColors(c),stripe=cs.length>1?'linear-gradient(90deg,'+cs.map(k=>HEX[k]).join(',')+')':(HEX[cs[0]]||'#8a8270');
 const p=o.p,cost=isRefl(c)?(p?reflCost(p,isStop(c)):reflPay(isStop(c))):p&&c.type!=='field'?nowCost(p,c):cCost(c);
 const eff=c.type==='field'?`<div class="effect">${orbs(fieldColors(c))}<span>${c.fx?(o.full?`［${FIELD_FX[c.fx]}］${fxText(c)}`:c.fx==='abil'?ABIL_SHORT[c.color]:c.fx==='guard'?'相手の攻撃を1回防ぐ':`${CJ[c.color]}のカードが${cfg.fieldDisc}安い`):fieldColors(c).map(k=>CJ[k]).join('と')+'を出す'}${c.resist?'／相手に止められない':''}</span></div>`:(c.texts||[]).map(t=>`<div class="effect${t.trig?' trig':''}${p&&!ok(p,tReq(t))?' faded':''}">${orbs(t.trig?[...tReq(t),'T']:tReq(t))}<span>${t.trig?'［誘発］':t.ret?'［戻す］':''}${esc(VERBS[t.v].d(t))}</span></div>`).join('');
 const cls='card'+(o.cls?' '+o.cls:''),st=`--suit:${HEX[cs[0]]||'#8a8270'};--stripe:${stripe}`,ti=`${esc(c.name)}｜${esc(effText(c))}`;
 const inner=`<div class="stripe"></div><div class="cardtitle"><span>${esc(c.name)}</span>${cost?`<span class="cost">${cost}</span>`:''}</div><div class="emblem" aria-hidden="true">${emblem(c,cs)}</div><div class="effects">${eff}</div>${o.tag||''}`;
 return o.a?`<button type="button" class="${cls}" style="${st}" title="${ti}" data-a="${o.a}" ${o.data||''}>${inner}</button>`:`<div class="${cls}" style="${st}" title="${ti}">${inner}</div>`;
}
function modalH(title,content,foot,cancel){
 return`<div class="modalback"><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${content}<div class="modalfoot">${cancel?`<button type="button" data-a="${cancel}">やめる</button>`:'<span></span>'}<span class="flex">${foot}</span></div></div></div>`;
}

/* ================= ルール ================= */
// ヘッダーの「ルール」からいつでも開ける。数字は cfg から出すので、調整しても文とずれない
// c を渡すと編集用：編集に使う項目を先に並べ、そのカードに関係する行に印を付ける
function rulesBody(c){
 const used=c?new Set(c.type==='atk'?(c.texts||[]).map(t=>t.v):[]):new Set(),has=f=>!!c&&c.type==='atk'&&c.texts.some(f),field=!!c&&c.type==='field';
 const on=(x,y)=>x?`<span class="now">${y}</span>`:y;
 const verbs=Object.entries(VERBS).map(([k,V])=>`<li${used.has(k)?' class="now"':''}>${orbs(V.colors)} <b>${V.name}</b>：${esc(V.d({n:1,sel:'new',period:'short'}))}</li>`).join('');
 const sec=(h,items,tag='ul')=>`<section><h3>${h}</h3><${tag}>${items.map(x=>`<li>${x}</li>`).join('')}</${tag}></section>`;
 const basics=`${sec('勝ち方',['相手の山札を0枚にしたら<b>勝ち</b>','自分の山札が0枚になったら<b>負け</b>'])}
 ${sec('始め方',[`デッキは${DECK_SIZE}枚ちょうど`,'シャッフルしない。並べた順に上から引く','初期手札は上から2枚。先攻はコイントスで決まる'])}
 ${sec('ターンの流れ',['自分の墓地の一番古い1枚を除外','場の能力が働く','1枚引く（必ず引く）','カードを使う（場のカードも攻撃カードも、何枚でも）','ターンエンド'],'ol')}
 ${sec('カードの使い方',['手札からも墓地からも使える','場のカードは場に残り、色を出す','攻撃カードは、場に色が揃っているテキストだけ発動する','使った攻撃カードは除外される'])}`;
 const cost=sec('コスト',['右上の数字の枚数だけ、手札を墓地へ送る','墓地のカードでは払えない',`攻撃カードは最低${cfg.minAtk}`,'発動するテキストの分だけ払う',`軽減の場があると、その色を使うカードが${cfg.fieldDisc}安い`]);
 const price=sec('カードを強くするときのコスト',[on(has(t=>t.n>1),`枚数を1枚増やす +${cfg.step}`),on(!!c&&c.type==='atk'&&c.texts.length>1,`テキストを1つ追加 +${cfg.addText}`),on(has(t=>t.v==='draw'||t.v==='back'),`「引く」「拾う」 +${cfg.drawBase}`),on(has(t=>t.sel==='any'),`除外するカードを選ぶ +${cfg.anySel}`),on(has(t=>t.period==='long'),`止める期間を延ばす +${cfg.lockLong}`),on(has(t=>t.trig),`誘発を付ける +${cfg.trigger}（誘発で使うときは手札${cfg.trigPay}枚、${cfg.trigBig}枚以上のテキストは${cfg.trigPayBig}枚）`),on(has(t=>t.ret),`戻すを付ける +${cfg.ret}`),on(has(t=>t.rich),`潤沢を付ける +${cfg.rich}`),on(field&&c.adds?.length,`場：色を1色足す +${cfg.addColor}`),on(field&&c.fx,`場：軽減か能力を付ける +${cfg.fieldFx}`),on(field&&c.resist,`場：ロックが効かない +${cfg.resist}`)]);
 const fx=sec('場の効果',[`場のカードには、効果を1つ付けられる（+${cfg.fieldFx}）`,'<b>軽減</b>（赤・紫・金）：その色を使うカードが安くなる','<b>能力</b>（赤・紫・青）：自分のターン開始時に、色ごとの効果が起きる',...COLORS.filter(k=>fxFor(k).includes('abil')).map(k=>on(field&&c.fx==='abil'&&c.color===k,`${orbs([k])} ${CJ[k]}：${ABIL[k]}`)),'<b>守り</b>（青）：相手のターンに、相手の攻撃カード1枚を丸ごと防げる。防いだ場は次の自分のターン開始まで止まる。守りだけは、置いた枚数だけ防げる','同じ色の同じ効果は、何枚置いても1回分','止められている間は、色も効果も働かない']);
 const kw=sec('誘発',['相手のターン中に、相手の効果で山札から離れたとき（引かされた・削られた・除外された）、その場で使える',`コストは手札から。${cfg.trigBig-1}枚までのテキストは${cfg.trigPay}枚、${cfg.trigBig}枚以上は${cfg.trigPayBig}枚。払えなければ使えない`,'発動するのは、誘発を付けたテキストのうち1つだけ','使うかどうかは自由','1つのテキストに付けられるキーワードは1つだけ'])+sec('戻す',['そのテキストで動かした枚数だけ、自分の除外から山札の下へ戻す（新しい順）','山札はライフなので、戻した分だけ回復する'])+sec('潤沢',['「引かせる」に付けられる',`使う人の手札が${cfg.richAt}枚以上なら、引かせる枚数が${cfg.richN}枚増える`,'数えるのは、コストを払ったあとの手札']);
 const rf=sec('反射',['相手の番に、相手が手札か墓地から攻撃カードを使ったとき、効果が出る前に手札から使って、テキスト1つを相手に跳ね返す（♦の場が必要）。残りのテキストはそのまま発動する',`コストは、何枚の効果を返しても手札${cfg.reflPay}枚。♦の軽減の場があれば1安い（最低1）。反射のカード自身では払えない`,'「引く」「拾う」と、誘発で使われたカードは返せない。跳ね返した効果では誘発は起きず、「戻す」も働かない','1枚の攻撃カードに1回まで。使った反射は除外される。反射は、テキストが1つだけのカードにする',`<b>ターン終了</b>（+${cfg.reflStop}）：反射に付けられるキーワード。跳ね返したあと、相手のターンが終わる`]);
 const list=`<section><h3>効果と必要な色</h3><ul class="verbs">${verbs}</ul></section>`;
 return`<div class="rules">${c!==undefined?list+price+fx+kw+rf+cost+basics:basics+cost+fx+kw+rf+list+price}</div>`;
}
const rulesH=()=>modalH('ルール',rulesBody(),'<button type="button" class="primary" data-a="closeRules">閉じる</button>');
// デッキ編集の横（スマホは「ルール」のタブ）に出すルール。開いたまま編集できる
const rulesPane=c=>`<section class="pane rulespane" data-p="rules" aria-label="ルール"><h2>ルール${small()?'':'<button type="button" data-a="rules" aria-label="ルールを閉じる">✕</button>'}</h2>${c?`<p class="subtitle"><span class="now">光っている行</span>は、いま選んでいるカードに関係する項目です。</p>`:''}${rulesBody(c||null)}</section>`;

/* ================= ヘッダー ================= */
/* ================= チュートリアル ================= */
const TUT_KEY = 'cardforge-tutorial-done';
const tutStep = () => S.tut ? STEPS[S.tut.i] : null;
// コストの画面で光らせる場所：選び終わっていれば「決定」、まだなら選んでほしいカード
const pickEl = name => document.querySelector('.modal [data-a=ok]:not([disabled])') || [...document.querySelectorAll('.modal [data-a=pick]')].find(e => e.querySelector('.cardtitle span')?.textContent === name) || null;
const tutCtx = () => ({ G, S, lib, edDeck, cardEl, pickEl });
// 下の盤面（あなた）で、その名前のカードの要素を探す
function cardEl(name, zone) {
  const side = document.querySelectorAll('.side')[1]; if (!side) return null;
  const zones = side.querySelectorAll('.zone');
  const box = zone === 'grave' ? zones[1] : zones[2];
  return [...(box ? box.querySelectorAll('.card') : [])].find(e => e.querySelector('.cardtitle span')?.textContent === name) || null;
}
function startTutorial() {
  if (botTimer) { clearTimeout(botTimer); botTimer = null; }
  G = createGame([{ deckName: 'あなた（練習）', cards: TUT_P1, ctl: 'human' }, { deckName: '練習相手', cards: TUT_P2, ctl: 'bot' }], { first: 0 });
  G.tutorial = true; hist = [];
  G.ps[0].hand.push(...G.ps[0].deck.splice(0, TUT_EXTRA)); // 練習なので、手札を少し多めに配る
  S.tut = { i: 0 }; S.view = 'play'; S.modal = null; S.zoom = null; S.slog = false; S.menu = false; S.move = null; S.page = 'list'; S.hide = true; S.log = true;
  enterStep();
}
function enterStep() { const st = tutStep(); if (!st) return; S.view = st.view; if (st.enter) st.enter(tutCtx()); }
function endTutorial(done) {
  S.tut = null; S.modal = null; S.zoom = null; S.slog = false;
  try { localStorage.setItem(TUT_KEY, '1'); } catch (e) {}
  if (G && G.tutorial) newGame();
  S.view = S.deckView = done ? 'edit' : 'decks';
  if (done) flash('チュートリアル完了！');
}
function nextStep() { if (!S.tut) return; S.tut.i++; S.slog = false; if (S.tut.i >= STEPS.length) return endTutorial(true); enterStep(); }
// 手順が許す操作か
function tutAllows(a, d) {
  const st = tutStep(); if (!st || !G || !G.tutorial) return true;
  const al = st.allow || {};
  if (a === 'play') { const c = G.ps[0][d.z]?.find(x => x.uid === d.u); return !!(c && (al.play || []).some(([z, n]) => z === d.z && n === c.name)); }
  if (a === 'end') return !!al.end;
  if (a === 'pick' && al.pay) { const c = G.ps[0].hand.find(x => x.uid === d.u); return !!(c && c.name === al.pay); }
  if (a === 'cancel') return true;
  if (a === 'trigN') return false;
  if (a === 'trigY') return !!al.trigger;
  if (['undo', 'new', 'sim'].includes(a)) return false;
  return true;
}
const tutCardOk = (c, z) => tutAllows('play', { z, u: c.uid });
// 相手の番を待っている間
const tutWaiting = st => !!(st.wait && G && G.tutorial && G.cur === 1 && !(G.pending && G.pending.who === 0));
function coachH() {
  const st = tutStep(); if (!st) return '';
  const waiting = tutWaiting(st);
  const nth = STEPS.filter(x => x.part === st.part), k = nth.indexOf(st) + 1;
  return `<div class="coach" role="dialog" aria-label="チュートリアル"><div class="coachhead"><span>チュートリアル　第${st.part}部 ${PART_NAMES[st.part]}　${k} / ${nth.length}</span><button type="button" data-a="tutSkip">スキップ</button></div>
  <h3>${st.title}</h3><p>${waiting ? st.wait : st.text}</p>${st.done ? '' : `<div class="flex" style="justify-content:flex-end"><button type="button" class="primary" data-a="tutNext">${S.tut.i === STEPS.length - 1 ? 'おしまい' : st.part === 1 && STEPS[S.tut.i + 1]?.part === 2 ? 'デッキ編集へ' : '次へ'}</button></div>`}</div>`;
}
// 光らせている場所だけを残して、周りを暗くする。カードや盤面の枠で影が切れないよう、一番外側に同じ大きさの枠を置いて位置を追いかける
function tutSpot(els) {
  if (!els.length) return;
  const box = document.createElement('div'); box.className = 'tutorial-highlight'; box.setAttribute('aria-hidden', 'true');
  document.querySelector('#root').append(box);
  let last = '';
  const follow = () => {
    if (!box.isConnected) return;
    const rs = els.map(e => e.getBoundingClientRect());
    const L = Math.min(...rs.map(r => r.left)), T = Math.min(...rs.map(r => r.top)), R = Math.max(...rs.map(r => r.right)), B = Math.max(...rs.map(r => r.bottom));
    const at = turned() ? [T, innerWidth - R, B - T, R - L] : [L, T, R - L, B - T], k = at.map(Math.round).join(); // 盤面を90度回しているときは、縦横を入れ替える
    if (k !== last) { last = k; ['left', 'top', 'width', 'height'].forEach((n, i) => { box.style[n] = at[i] + 'px'; }); }
    requestAnimationFrame(follow);
  };
  follow();
}
// 描画のたびに：光らせる、満たしていたら次へ
function tutAfterRender() {
  const st = tutStep(); if (!st) return;
  if (st.done && st.done(tutCtx())) { nextStep(); return render(); }
  document.documentElement.style.setProperty('--coach', (document.querySelector('.coach')?.offsetHeight || 0) + 'px');
  let el = !tutWaiting(st) && st.target && st.target(tutCtx()); // 待っている間は光らせない
  if (S.zoom && G && G.tutorial) el = document.querySelector('.zoom [data-a=play]') || document.querySelector('.zoom .modalfoot [data-a=closeZ]'); // スマホで拡大中
  if (el) {
    el.classList.add('tut-hl');
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) { if (Math.max(r.width, r.height) < 300) el.scrollIntoView({ block: 'center' }); } // 押す場所がスクロールの外なら、見える所まで動かす
  }
  tutSpot(el ? [el, ...(st.also && !S.zoom ? [st.also()].filter(Boolean) : [])] : []);
  // 説明の場所はいつも同じ（PCは右下、スマホ横は左下）。押す場所に重なるときだけ上へ動かす。スマホ縦は幅がいっぱいなので、押す場所が下半分なら上に出す
  const coach = document.querySelector('.coach');
  if (coach) {
    const r = el && el.getBoundingClientRect(), c = coach.getBoundingClientRect(), low = !!r && r.top + r.height / 2 > innerHeight / 2;
    const hit = !!r && Math.max(r.width, r.height) < 300 && r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < c.bottom;
    coach.classList.toggle('up', low && !document.querySelector('.modal') && (small() || hit));
  }
}

// PCのヘッダーの「A A ▾」（スマホは☰の中）。開いている間は S.menu が 'font'
const fontH=()=>{const on=S.menu==='font';return`<div class="font-size"><button type="button" class="font-sizetrigger" data-a="fontMenu" aria-label="文字サイズを変更（今は${FONT[font][0]}）" title="文字サイズを変更" aria-expanded="${on}" aria-controls="font-menu"><span class="small-a">A</span><span class="large-a">A</span><span class="arrow">▾</span></button>${on?`<div id="font-menu" class="font-sizemenu"><p>文字サイズ</p>${FONT.map(([l,k],i)=>`<button type="button" data-a="font" data-i="${i}" aria-pressed="${i===font}" style="font-size:${Math.round(14.3*k)}px">${l}</button>`).join('')}</div>`:''}</div>`};
const fontFocus=()=>document.querySelector('.font-sizetrigger')?.focus();
function headerH(){
 const tab=(v,ic,l)=>`<button type="button" data-a="tab" data-v="${v}" aria-label="${l}" class="${S.view===v||(v==='decks'&&S.view==='edit')?'current':''}">${ic}<span class="tx"> ${l}</span></button>`;
 const theme='<button type="button" data-a="theme" aria-label="明るさを切り替え" title="明るさを切り替え">◐',tut='<button type="button" data-a="tutStart" aria-label="遊び方">？<span class="tx"> 遊び方</span></button>';
 if(!small())return`<header><div class="brand">CARD FORGE<small>THE MIDNIGHT CLUB</small></div><nav>${controls()}${tab('decks','▤','デッキ')}${tab('play','⚔','対戦')}${friend.room()?`<button type="button" data-a="openM" data-v="room" class="${S.modal==='room'?'current':''}">◈ 部屋</button>`:''}<button type="button" data-a="rules"${S.view==='edit'?` class="${S.dock?'current':''}" aria-pressed="${S.dock}"`:''}>☰ ルール</button>${tut}${fontH()}${theme}</button></nav></header>`;
 // スマホ：対戦中はターンの表示と操作もここに並べ、設定は☰にまとめる
 const inplay=S.view==='play'&&G;
 return`<header><nav>${tab('decks','▤','デッキ')}${tab('play','⚔','対戦')}${tut}</nav>${inplay?turnH():''}<div class="tools"><button type="button" class="${S.turn||document.fullscreenElement?'current':''}" data-a="full" aria-label="全画面・横向き">⛶</button>${inplay?`<button type="button" data-a="slog">ログ</button><button type="button" data-a="undo" aria-label="元に戻す"${hist.length?'':' disabled'}>↶</button>`:''}</div><button type="button" class="menubtn" data-a="menu" aria-expanded="${!!S.menu}" aria-label="メニュー">☰</button>${S.menu?`<div class="menu"><button type="button" data-a="rules">ルールを見る</button>${friend.room()?'<button type="button" data-a="openM" data-v="room">フレンド戦の部屋</button>':''}${inplay&&!G.net?'<button type="button" data-a="openM" data-v="setup">対戦設定</button>':''}<b>表示とサウンド</b>${controls().replace('<input','<label>BGM 音量<input')+'</label>'}<div class="fontrow"><span>文字</span>${FONT.map(([l],i)=>`<button type="button" data-a="font" data-i="${i}" aria-pressed="${i===font}">${l}</button>`).join('')}</div>${theme}　明るさを切り替え</button>${inplay?viewOpts():''}</div>`:''}</header>`;
}
const turnH=()=>{const over=G.winner!=null;return`<div class="turn"><strong>${pad(G.turn)}</strong><div><div class="subtitle">TURN</div><b>${over?(G.winner<0?'引き分け':G.net?`${nm(G.winner)}の勝ち`:`PLAYER ${G.winner+1} の勝ち`):G.net?`${nm(G.cur)}のターン`:isBot(G.cur)?`P${G.cur+1}（BOT）のターン`:`P${G.cur+1} のターン`}</b></div></div>`};
const endH=()=>`<button type="button" class="primary" data-a="end"${G.winner!=null||G.pending||G.res||isBot(G.cur)?' disabled':''}>ターンエンド</button>`;

/* ================= 対戦画面 ================= */
function zoneH(label,n,cards,cls,right){
 // スマホ：cards は1枚ずつの配列。枚数が増えたら自動で重なるように、1枚ずつ包む（幅の計算は phone.css）。手札は扇形に傾ける
 if(Array.isArray(cards)){const m=cards.length,tilt=cls==='hand'?Math.min(7,20/m):0;cards=small()?cards.map((h,j)=>`<span class="fan"${tilt?` style="rotate:${((j-(m-1)/2)*tilt).toFixed(1)}deg"`:''}>${h}</span>`).join(''):cards.join('')}
 return`<div class="zone ${cls||''}"><div class="zonehead"><span>${label} <b>${n}</b></span>${right||''}</div><div class="cards">${cards||'<span class="empty">—</span>'}</div></div>`;
}
function sideH(i){
 const P=G.ps[i],act=i===G.cur&&G.winner==null,human=P.ctl!=='bot',busy=!!(G.pending||G.res),[c,r]=avail(P);
 const hide=G.net?i===1:P.ctl==='bot'?!S.showBot:(S.hide&&i!==G.cur&&G.ps[G.cur].ctl!=='bot');
 const can=act&&human&&!busy;
 const okc=(x,z)=>!S.tut||!G.tutorial||tutCardOk(x,z);
 // スマホでは、使えるカードもそうでないカードも、まず拡大する
 const sc=(x,z,ok)=>small()?{a:'zoom',data:`data-z="${z}" data-u="${x.uid}" data-i="${i}"`}:{a:ok?'play':'',data:`data-z="${z}" data-u="${x.uid}"`};
 const stats=`<div class="stats"><div class="identity"><span class="avatar" aria-hidden="true">${avImg(P.av)}</span><div><b>${G.net?(i?'':'あなた'):small()?(P.ctl==='bot'?'':'P'+(i+1)):`PLAYER ${i+1}`}${G.net?(i?'<span class="botbadge">フレンド</span>':''):P.ctl==='bot'?` <span class="botbadge">BOT・${levelName(P.lvl||'normal')}</span>`:''}</b><div class="subtitle">${act?(P.ctl==='bot'?(G.net?'◆ 考え中…':'◆ 思考中…'):'◆ 行動中'):G.winner===i?'◆ 勝利':'待機中'}</div><div class="subtitle deckname" title="${esc(P.deckName)}">${esc(P.deckName)}</div></div></div>
 <div class="life"><div class="deckglyph" aria-hidden="true">♠</div><div><div class="subtitle">山札 / LIFE</div><strong>${P.deck.length}</strong></div></div>
 ${small()?`<div class="handcount">手札<b>${P.hand.length}</b></div>`:''}<div class="subtitle collabel">使用可能な色</div><div class="resources">${COLORS.filter(k=>k<4||c[4]).map(k=>`<span class="resource" title="${COL[k]}">${orbs([k])}<b>${c[k]}</b></span>`).join('')}${r?`<span class="resource" title="万色">${orbs(['R'])}<b>${r}</b></span>`:''}</div></div>`;
 const field=P.field.map(f=>cardH(f.card,{...(small()?sc(f.card,'field'):{}),cls:f.lock?'locked':'',tag:f.lock?`<span class="tag">停止・${f.lock.exp>G.turn?'次ターンまで':'今ターン'}</span>`:''}));
 const grave=P.grave.map((x,j)=>{const ok=can&&canPay(P,x,'grave')&&okc(x,'grave');return cardH(x,{p:P,...sc(x,'grave',ok),cls:ok?'playable':'',tag:j===0&&cfg.decay?'<span class="tag">次に除外</span>':''})});
 const hand=P.hand.map(x=>{if(hide)return cardH(x,{back:true});const ok=can&&canPay(P,x,'hand')&&okc(x,'hand');return cardH(x,{p:P,...sc(x,'hand',ok),cls:ok?'playable':(can?'unpay':'')})});
 const exBtn=`<span>${small()?'':'古い順　'}<button type="button" data-a="exile" data-i="${i}" style="font-size:calc(10px*var(--fs));padding:0 4px">除外 ${P.exile.length}</button></span>`;
 // スマホのターンエンドは、いま操作する人の盤面の右下に置く（BOTの番は、人の側に）
 const seat=isBot(G.cur)?Math.max(0,G.ps.findIndex(p=>p.ctl!=='bot')):G.cur;
 return`<section class="side ${i===1?'top ':''}${hide?'hidehand ':''}${act?'active':''}" aria-label="${nm(i)}の盤面">${stats}<div class="zones"><div class="public">${zoneH('場<i> / FIELD</i>',P.field.length,field)}${zoneH('墓地<i> / GRAVEYARD</i>',P.grave.length,grave,'',exBtn)}</div>${zoneH('手札<i> / HAND</i>',P.hand.length,hand,'hand')}</div>${small()&&i===seat?endH():''}</section>`;
}
function playH(){
 if(!G)return`<div class="layout closed"><section class="pane" style="max-width:560px;margin:40px auto;height:auto"><h2>対戦の準備</h2><p>${esc(setupProblem()||'デッキを選んでください')}</p><p class="subtitle">対戦には${DECK_SIZE}枚ちょうどのデッキが必要です。</p><div class="flex"><button type="button" class="primary" data-a="openM" data-v="setup">対戦設定</button><button type="button" data-a="tab" data-v="edit">デッキ編集へ</button></div></section></div>`;
 const actions=small()?'':`<div class="actions">${turnH()}
 ${endH()}
 ${G.net?'<button type="button" data-a="openM" data-v="room">フレンド戦</button>':`<button type="button" data-a="undo" title="元に戻す" aria-label="元に戻す"${hist.length?'':' disabled'}>↶</button>
 <button type="button" data-a="openM" data-v="setup" title="対戦設定" aria-label="対戦設定">⚙</button>`}
 ${viewOpts()}${S.log?'':recapBtn()}</div>`;
 const logs=G.log.slice().reverse().map(e=>`<div class="entry"><b>TURN ${e.t} · ${e.p}</b>${e.lines.map((l,i)=>i?`<br>・${esc(l)}`:esc(l)).join('')}</div>`).join('');
 return`<div class="layout ${S.log||small()?'':'closed'}${S.slog?' showlog':''}"><div class="board">${sideH(1)}${small()?recapBtn():actions}${sideH(0)}</div><aside class="logpanel" aria-label="対戦ログ"><div class="logtitle"><span>対戦ログ</span><button type="button" data-a="logT" aria-label="${S.log||small()?'ログを閉じる':'ログを開く'}">${small()?'✕':S.log?'»':'«'}</button></div><div class="logs">${logs}</div>${small()?'':recapSide()}</aside></div>`;
}
// 手札の見え方の切り替え（PCは盤面の中央、スマホは☰に出す）
function viewOpts(){
 if(G&&G.net)return'';
 return`<label><input type="checkbox" data-f="hide"${S.hide?' checked':''}> 手札を隠す</label>${G&&G.ps.some(p=>p.ctl==='bot')?`<label><input type="checkbox" data-f="showBot"${S.showBot?' checked':''}> BOTの手札を見る</label>`:''}`;
}
// スマホ：タップしたカードを大きく出す。使えるカードなら、ここから使う
function zoomH(){
 const {i,z,u}=S.zoom,P=G.ps[i],x=z==='field'?P.field.find(f=>f.card.uid===u)?.card:P[z].find(c=>c.uid===u);
 if(!x||G.pending)return''; // 使った・動いたあとは閉じる
 const mine=i===G.cur&&G.winner==null&&P.ctl!=='bot'&&!G.res&&z!=='field',pay=mine&&canPay(P,x,z),okT=!S.tut||!G.tutorial||tutCardOk(x,z),use=pay&&okT,cost=x.type==='field'?cCost(x):nowCost(P,x);
 const why=z==='field'||i!==G.cur||P.ctl==='bot'?'':isRefl(x)?'反射は、相手の番に相手が攻撃カードを使ったときに使えます。':!pay&&mine?'コストを払う手札が足りません。':'';
 return`<div class="modalback zoom" data-a="closeZ"><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(x.name)}" data-a="noop"><div class="preview">${cardH(x,{p:z==='field'?null:P,full:true})}</div>${why?`<p class="subtitle">${why}</p>`:''}<div class="modalfoot"><button type="button" data-a="closeZ">閉じる</button>${use?`<button type="button" class="primary" data-a="play" data-z="${z}" data-u="${u}">${x.type==='field'?'場に置く':'使う'}${cost?`（コスト${cost}）`:''}</button>`:''}</div></div></div>`;
}
// 直前の相手の番にしたこと。ボタンには名前だけを並べ、押すと一覧
const none=()=>G.cur===viewer(G)&&G.turn>1?'前の番は、何も使わなかった':'まだ何もしていない';
// PCはログの下に、結果まで並べて常に出す（ログを閉じているときとスマホは、下のボタン）。逆順に並べて column-reverse で見せるので、いつも最後の動きが見える
const recapSide=()=>{if(!G||S.tut||viewer(G)<0)return'';const r=recent(G);return`<section class="recapside" aria-label="相手の動き"><div class="recaphead"><b>相手の動き</b>${r.length?'<button type="button" data-a="openM" data-v="recap">カードで見る</button>':''}</div><div class="recapscroll">${r.map(moveH).reverse().join('')||`<p class="subtitle">${none()}</p>`}</div></section>`};
const recapBtn=()=>{if(!G||S.tut||viewer(G)<0)return'';const r=recent(G);return`<button type="button" class="recapbtn" data-a="openM" data-v="recap"${r.length?'':' disabled'}><small>相手の動き</small><span>${r.length?(r.length>3?`ほか${r.length-3} → `:'')+r.slice(-3).map(x=>esc(x.card.name)).join(' → '):none()}</span></button>`};
function playModalH(){
 if(!G)return'';
 if(S.modal==='recap')return modalH('相手の動き',`<div class="recaplist">${recent(G).map(x=>itemH(x)).join('')||`<p>${none()}</p>`}</div>`,'<button type="button" class="primary" data-a="closeM">閉じる</button>');
 if(S.zoom&&!S.modal){const h=zoomH();if(h)return h;S.zoom=null}
 if(S.modal&&S.modal.startsWith('exile:')){const k=+S.modal.slice(6),P=G.ps[k];return modalH(`${nm(k)}${G.net?'の':' '}除外カード`,`<div class="cards">${P.exile.map(c=>cardH(c)).join('')||'<span class="empty">—</span>'}</div>`,'<button type="button" class="primary" data-a="closeM">閉じる</button>')}
 if(S.hold&&G.net)return modalH('相手の反応を待っています…','<p class="subtitle">相手が「反射」を持っていれば、ここで使えます。</p>','');
 const pd=G.pending;
 if(!pd){
  if(G.tutorial)return'';
  if(G.net&&G.winner!=null&&!S.modal){const w=G.winner,l=1-w;return modalH(w?'あなたの負け…':'あなたの勝ち！',`<div style="text-align:center;font:90px Georgia;color:var(--gold)" aria-hidden="true">◇</div><p>「${esc(G.ps[w].deckName)}」の勝ち。${G.concede?`${nm(l)}が降参しました`:`${nm(l)}の山札が0枚になりました`}（ターン${G.turn}）。</p>`,`${resultShare()}<button type="button" data-a="closeM" data-v="seen">盤面を見る</button><button type="button" class="primary" data-a="openM" data-v="room">もう一度・デッキを変える</button>`)}
  if(G.winner!=null&&S.modal!=='seen'&&!S.modal){const f=fixSeat(),lost=f!=null&&G.winner===1-f;return modalH(`PLAYER ${G.winner+1} WINS`,`<div style="text-align:center;font:90px Georgia;color:var(--gold)" aria-hidden="true">◇</div><p>${esc(G.ps[G.winner].deckName)}の勝ち。PLAYER ${2-G.winner} の山札が0枚になりました（ターン${G.turn}）。</p>`,`${resultShare()}<button type="button" data-a="closeM" data-v="seen">盤面を見る</button><button type="button" data-a="openM" data-v="setup">対戦設定</button>${f==null?'':`<button type="button"${lost?' class="primary"':''} data-a="fixDeck">このデッキを修正する</button>`}<button type="button"${lost?'':' class="primary"'} data-a="new">もう一度対戦</button>`)}
  return'';
 }
 if(isBot(actor(G)))return'';
 if(pd.kind==='trigger'){
  const P=G.ps[pd.who],z=pd.zone||'hand',card=P[z].find(c=>c.uid===pd.uid),pays=[...new Set(trigIdx(P,card,P.hand.length-(z==='hand'?1:0)).map(i=>trigPayOf(card.texts[i])))].sort(),how={hand:'引かされました',grave:'削られて墓地へ行きました',exile:'山札の下から除外されました'}[z];
  return modalH(G.net?'誘発':`PLAYER ${pd.who+1}：誘発`,`<p>「${esc(card.name)}」が${how}。誘発カードなので、<b>手札を${pays.join('枚か')}枚払えば</b>今すぐ使えます。</p><p class="subtitle">発動するのは、誘発を付けたテキストのうち1つ（場に色があるもの）です。</p><div class="cards">${cardH(card,{p:P})}</div><p class="subtitle">${{hand:'使わなければ、そのまま手札に残ります。',grave:'使わなければ墓地に残ります（自分のターンに墓地から使えます）。',exile:'使わなければ除外されたままです。'}[z]}</p>`,`<button type="button" data-a="rules">ルール</button><button type="button" data-a="trigN">使わない</button><button type="button" class="primary" data-a="trigY">誘発で使う</button>`);
 }
 if(pd.kind==='block'){
  const P=G.ps[pd.who],n=P.field.filter(f=>!f.lock&&f.card.fx==='guard').length,fr=G.res[G.res.length-1];
  return modalH(G.net?'守り':`PLAYER ${pd.who+1}：守り`,`<p>${G.net?'相手':`PLAYER ${2-pd.who}`}が「${esc(pd.card.name)}」を使いました。<b>守りの青の場</b>で、このカードを丸ごと防げます。</p><div class="cards">${cardH(pd.card)}</div>${pd.card.texts.map((t,i)=>`<div class="modalrow${fr.only.includes(i)?'':' faded'}">${orbs(tReq(t))}<span>${esc(VERBS[t.v].d(t))}</span></div>`).join('')}<p class="subtitle">防いだ場は、次のあなたのターン開始まで止まります（青も出ません）。今使える守りの場：${n}枚。あなたの山札は残り${P.deck.length}枚です。</p>`,`<button type="button" data-a="rules">ルール</button><button type="button" data-a="blockN">受ける</button><button type="button" class="primary" data-a="blockY">防ぐ</button>`);
 }
 if(pd.kind==='reflect'){
  const P=G.ps[pd.who],fr=G.res[G.res.length-1],fi=[...new Set(pd.alts.flatMap(a=>reflIdx(P,fr,a.stop)))],many=pd.alts.length>1;
  // 反射の種類ごとに、カードとボタンを並べる（1種類なら1つだけ）
  const pick=pd.alts.map(a=>`<div class="reflpick">${cardH(P.hand.find(c=>c.uid===a.uid))}<button type="button" class="primary" data-a="reflY" data-u="${a.uid}">${many?(a.stop?'ターン終了':'ふつう'):'反射する'}<small>手札${reflCost(P,a.stop)}枚</small></button></div>`).join('');
  return modalH(G.net?'反射':`PLAYER ${pd.who+1}：反射`,`<div class="refltop">${cardH(pd.card)}<div><p>${G.net?'相手':`PLAYER ${2-pd.who}`}が「${esc(pd.card.name)}」を使いました。テキスト1つを相手に跳ね返せます。</p>${fi.map(i=>`<div class="modalrow">${orbs(tReq(pd.card.texts[i]))}<span>${esc(VERBS[pd.card.texts[i].v].d(pd.card.texts[i]))}</span></div>`).join('')}</div></div><div class="step">${many?'どの反射を使う？':'手札の反射'}</div><div class="reflpicks">${pick}</div><p class="subtitle">反射のカードとは別に、コストの手札を払います。使わなければ、反射は手札に残ります。</p>`,`<button type="button" data-a="rules">ルール</button><button type="button" data-a="reflN">使わない</button>`);
 }
 if(pd.kind==='texts'){
  const p=pd.trigger||pd.reflect?G.ps[pd.who]:me(G),card=pd.trigger||pd.reflect?pd.card:p[pd.zone].find(c=>c.uid===pd.uid),cost=pd.reflect?reflCost(p,pd.stop):pd.trigger?trigPayOf(card.texts[pd.on[0]]):nowCost(p,card,pd.on);
  const rows=card.texts.map((t,i)=>{const can=pd.fi.includes(i);return`<label class="modalrow${can?'':' faded'}"><input type="${pd.single?'radio':'checkbox'}" name="tsel" data-a="tog" data-j="${i}"${can?'':' disabled'}${pd.on.includes(i)?' checked':''}>${orbs(tReq(t))}<span>${esc(VERBS[t.v].d(t))}${can?'':pd.reflect?t.v==='draw'?'（跳ね返せない）':reflCost(p,pd.stop)>p.hand.length-1?'（手札が足りない）':'（発動しない）':pd.trigger&&!t.trig?'（誘発なし）':pd.trigger&&ok(p,tReq(t))?'（手札が足りない）':'（色が足りない）'}</span>${pd.reflect?can?`<b>手札${reflCost(p,t)}枚</b>`:'':pd.trigger?t.trig?`<b>手札${trigPayOf(t)}枚</b>`:'':`<b>+${tCost(t)+kwCost(t)}</b>`}</label>`}).join('');
  return modalH(pd.reflect?`「${card.name}」：跳ね返すテキストを1つ選ぶ`:pd.single?`「${card.name}」：誘発で発動するテキストを1つ選ぶ`:`「${card.name}」で発動するテキストを選ぶ`,`<p class="subtitle">${pd.reflect?'選んだテキストは、使った相手に効きます。残りのテキストはそのまま発動します。':pd.single?'誘発で使うときは、誘発を付けたテキストのうち1つだけが発動します。':`場に色が揃っているテキストだけ選べます。2つ目からはテキスト追加分（+${cfg.addText}）もかかります。攻撃カードのコストは最低${cfg.minAtk}です。`}</p>${rows}`,`<span>${pd.reflect?`反射のコスト ${cost}`:pd.trigger?`誘発のコスト ${cost}`:'コスト '+cost}</span><button type="button" class="primary" data-a="ok">決定</button>`,pd.trigger||pd.reflect?'':'cancel');
 }
 const[pi,z]=pd.kind==='cost'?[pd.who??G.cur,'hand']:pd.src,P=G.ps[pi];
 const items=pendingItems(G);
 const title=pd.kind==='cost'?`${pd.reflect?'反射のコスト':pd.trigger?`「${pd.card.name}」の誘発コスト`:'コスト'}：手札から${pd.need}枚を墓地へ`:pd.title;
 const no=c=>pd.sel.indexOf(c.uid)+1,many=pd.need>1,n=pd.sel.length,full=n>=pd.need,cost=pd.kind==='cost';
 const from={hand:'手札',grave:'墓地',field:'場',exile:'除外'}[z]||'';
 const row=items.map(c=>{const k=no(c);return cardH(c,{p:(z==='hand'||z==='grave')?P:null,a:'pick',data:`data-u="${c.uid}" aria-pressed="${k>0}"${many&&full&&!k?' aria-disabled="true"':''}`,cls:k?'selected':''}).replace(/^/,`<div class="pickcard${k?' on':''}" data-pc="${c.uid}">`)+(k?`<span class="seal${S.sealNew===c.uid?' new':''}" aria-hidden="true">${many?k:'✓'}</span>`:'')+'</div>'}).join('');
 // 選んだカードを、選んだ順に並べて見せる（押すと外れる）
 const slots=Array.from({length:pd.need},(_,i)=>{const k=items.findIndex(x=>x.uid===pd.sel[i]),c=items[k];return c?`<button type="button" class="pickslot on" data-a="unpick" data-u="${c.uid}" aria-label="${i+1}番目、「${esc(c.name)}」を外す"><span class="mini" style="--ink:${HEX[cardColors(c)[0]]||'#8a8270'}">${emblem(c,cardColors(c))}</span><span class="slotname"><small>${i+1}<em>${from}${k+1}</em></small>${esc(c.name)}</span><i aria-hidden="true">×</i></button>`:`<span class="pickslot" aria-hidden="true">${i+1}</span>`}).join('');
 const goes=cost?'選んだ順に墓地へ送ります。':pd.act==='exile'?'選んだ順に除外します。':'';
 // 潤沢：払ったあとの手札で、今なら何枚になるか
 const src=cost&&pd.card||cost&&G.ps[pd.who][pd.zone||'hand'].find(c=>c.uid===pd.uid),rest=items.length-pd.need;
 const rich=cost&&!pd.reflect&&src?(pd.only||fireIdx(P,src)).map(i=>src.texts[i]).filter(t=>t?.rich).map(t=>`払ったあとの手札は${rest}枚なので、${amount(t,rest)}枚引かせます。`).join(''):'';
 const tip=rich+(S.pickOver&&full?'入れ替えるには、選んだ1枚を先に外してください。':!many?'':full?`${goes}よければ決定を押してください。`:`あと${pd.need-n}枚。${goes}`);
 const head=esc(title).replace(`${pd.need}枚`,`<strong>${pd.need}枚</strong>`);
 const ok=`<button type="button" class="primary" data-a="ok"${n===pd.need?'':' disabled'}>決定</button>`,cancel=cost&&!pd.trigger&&!pd.reflect?'<button type="button" data-a="cancel">やめる</button>':'';
 return`<div class="modalback"><div class="modal picker${many?' many':''}" role="dialog" aria-modal="true" aria-label="${esc(title)}" style="${pickTone(pd.who??G.cur)};--n:${items.length}"><div class="pickhead"><h2>${head}</h2><p class="pickprog"><span class="sr">選択 </span><b>${n}</b> / ${pd.need}</p></div>${cost||G.net?'':`<p class="subtitle">選ぶ人：PLAYER ${pd.who+1}</p>`}<div class="cards">${row}</div>${many?`<div class="picksep"><span>選んだ順番</span><button type="button" data-a="pickClear"${n?'':' disabled'}>すべて外す</button></div><div class="pickslots" style="--k:${Math.min(pd.need,5)}">${slots}</div>`:''}<div class="modalfoot"><p class="pickmsg" role="status">${tip}</p><span class="flex">${cancel}${ok}</span></div></div></div>`;
}
// 勝敗をXに投稿する（人が操作した側の結果として書く）
function resultShare(){
 const hi=G.ps.findIndex(p=>p.ctl!=='bot');if(hi<0||G.winner==null||G.winner<0)return'';
 if(G.net){const w=G.winner===0,a=G.ps[0].deckName,b=G.ps[1].deckName;return xBtn(w?`Card Forgeのフレンド戦で「${b}」に勝ちました！（使ったデッキ：「${a}」・${G.turn}ターン）#CardForge`:`Card Forgeのフレンド戦で「${b}」に負けました…（${G.turn}ターン）#CardForge`,w?deckUrl({name:a,cards:G.mine||[]}):baseUrl(),'結果をXに投稿')}
 const me_=G.ps[hi],op=G.ps[1-hi],win=G.winner===hi,dk=deckById(setup.p[hi].deck),od=deckById(setup.p[1-hi].deck);
 const text=win?`Card Forgeで「${op.deckName}」に勝ちました！（使ったデッキ：「${me_.deckName}」・${G.turn}ターン）このデッキに挑戦してみて #CardForge`:`Card Forgeで「${op.deckName}」に負けました…（${G.turn}ターン）このデッキ強い #CardForge`;
 return xBtn(text,win?deckUrl(dk):deckUrl(od),'結果をXに投稿');
}
// フレンド戦の部屋
function roomH(){
 const N=friend.room(),live=friend.live(),st=friend.status(),dk=deckById(N.deck),pr=deckProblem(dk.cards),dead=['version','full','browser','desync'].includes(N.err);
 const bar=st?`<p class="frstat${N.err||(N.match&&!N.on)?' bad':''}" role="status">${esc(st)}</p>`:'';
 const diag=dead?'':`<div class="block"><button type="button" data-a="frDiag" aria-expanded="${!!S.frDiag}">${N.on?'通信の状態':'つながらないとき'}</button>${S.frDiag?`<p class="subtitle" style="margin-top:8px">${N.on?'相手の手が遅れて届くときは、遅いと感じたときにこの文字をコピーして開発者に送ってください（住所や名前は入っていません）。':'部屋を作った人のページが開いているか、2人とも最新のページかを確かめてください。同じWi-Fiだとつながりやすくなります。それでもだめなら、下の文字を開発者に送ってください（住所や名前は入っていません）。'}</p><textarea id="fr-info" class="nameinput" readonly rows="3" aria-label="接続の状態">${esc(friend.info())}</textarea><div class="flex" style="margin-top:8px"><button type="button" data-a="copyText" data-v="fr-info">コピー</button></div>`:''}</div>`;
 if(live)return modalH('フレンド戦',`${bar||'<p class="frstat ok">相手とつながっています。</p>'}<p>「${esc(G.ps[0].deckName)}」対「${esc(G.ps[1].deckName)}」・ターン${G.turn}</p><p class="subtitle">ページを閉じてしまっても、同じリンクを開けば続きから戻れます。</p>${diag}`,`${N.err==='desync'||N.err==='version'||N.left?'<button type="button" data-a="frLeave">部屋を出る</button>':'<button type="button" data-a="openM" data-v="gg">降参する</button>'}<button type="button" class="primary" data-a="closeM">盤面に戻る</button>`);
 const link=N.role==='h'&&!N.on?`<div class="block"><div class="blockhead"><b>1. リンクを友達に送る</b></div><textarea id="room-url" class="nameinput" readonly rows="2" aria-label="部屋のリンク">${esc(friend.roomUrl())}</textarea><div class="flex" style="margin-top:8px"><button type="button" data-a="copyText" data-v="room-url">コピー</button>${navigator.share?'<button type="button" data-a="frShare">共有</button>':''}</div><p class="subtitle">友達が入るまで、このページを開いたままにしてください。<b>スマホでは、リンクを送ったらこの画面に戻って待ってください</b>（ほかのアプリを開いている間は、友達が入れません）。待っている間にデッキを直しても大丈夫です。</p></div>`:'';
 const row=(l,v,ok)=>`<div class="frrow"><span>${l}</span><b class="${ok?'ok':''}">${v}</b></div>`;
 return modalH('フレンド戦の部屋',`${bar}${dead?'':`${link}<div class="block"><div class="blockhead"><b>${link?'2. ':''}デッキを選んで準備</b></div><p><label>あなたのデッキ <select id="fr-deck" data-f="frDeck" class="nameinput"${N.ready?' disabled':''}>${deckOpts(N.deck)}</select></label></p>${lineH(dk)}${pr?`<p class="frstat bad">このデッキは${esc(pr)}</p>`:''}${row('あなた',N.ready?'準備OK':'選んでいます',N.ready)}${row('相手',N.on?(N.theirs?'準備OK':'選んでいます'):'まだいません',N.on&&N.theirs)}<p class="subtitle">2人とも「準備OK」になると始まります。先攻はコイントスで決まります。相手のデッキ名は、始まるまで見えません。</p></div>${diag}`}`,`<button type="button" data-a="frLeave">部屋を出る</button><button type="button" data-a="closeM"${G&&G.net&&G.winner!=null?' data-v="seen"':''}>閉じる</button>${dead?'':N.ready?'<button type="button" class="primary" data-a="frReady">準備を取り消す</button>':`<button type="button" class="primary" data-a="frReady" data-v="1"${pr||!N.on?' disabled':''}>${N.on?'準備OK':'相手を待っています'}</button>`}`);
}
/* 対戦設定とシミュレーション結果（どちらの画面からも開ける） */
const deckOpts=sel=>`<optgroup label="テンプレート">${TEMPLATES.map(t=>`<option value="${t.id}"${t.id===sel?' selected':''}>${esc(t.name)}</option>`).join('')}</optgroup><optgroup label="マイデッキ">${lib.mine.map(m=>`<option value="${m.id}"${m.id===sel?' selected':''}>${esc(m.name)}（${m.cards.length}枚${m.cards.length!==DECK_SIZE?'・対戦不可':''}）</option>`).join('')}</optgroup>${shared().length?`<optgroup label="みんなのデッキ">${shared().map(m=>`<option value="${m.id}"${m.id===sel?' selected':''}>${esc(m.name)}</option>`).join('')}</optgroup>`:''}`;
function commonModalH(){
 if(S.modal==='setup'){
  const seat=i=>{const st=setup.p[i],dk=deckById(st.deck);return`<div class="block"><div class="blockhead"><b>PLAYER ${i+1}</b><span>${isShared(st.deck)?'みんなのデッキ':isTpl(st.deck)?'テンプレート':'マイデッキ'}</span></div>
   <p><label>デッキ <select id="su-d${i}" data-f="suDeck" data-i="${i}" class="nameinput">${deckOpts(st.deck)}</select></label></p>${lineH(dk)}${dk.cards.length!==20?`<p style="color:var(--red)">このデッキは${dk.cards.length}枚です（20枚が基準）</p>`:''}
   <div class="chips">${[['human','人が操作'],['bot','BOT']].map(([v,l])=>`<button type="button" class="chip${st.ctl===v?' current':''}" data-a="suCtl" data-i="${i}" data-v="${v}" aria-pressed="${st.ctl===v}">${l}</button>`).join('')}</div>${st.ctl==='bot'?`<p class="subtitle">BOTの強さ</p><div class="chips">${CHOICES.map(v=>`<button type="button" class="chip${lvlOf(st)===v?' current':''}" data-a="suLvl" data-i="${i}" data-v="${v}" aria-pressed="${lvlOf(st)===v}">${levelName(v)}</button>`).join('')}</div><p class="subtitle">${{easy:'自分の引きだけを読んで、手順をまとめて組む。相手の出方は考えない',normal:'相手の見えないカードを推測しながら、1手ずつ先読みする',hard:'ターンの手順を何通りも組み、それぞれ最後まで試して、一番勝てそうな道を選ぶ',max:'「つよい」と同じ考え方で、相手の手札・山札の並びも全部見えている'}[lvlOf(st)]}</p>`:''}</div>`};
  return modalH('対戦設定',`<div class="block friendblock"><div class="blockhead"><b>フレンドと対戦</b></div><div class="flex"><span class="subtitle">リンクを送って、離れた友達と対戦します。</span><button type="button" data-a="${friend.room()?'openM':'frOpen'}" data-v="room">${friend.room()?'部屋に戻る':'部屋を作る'}</button></div></div>${seat(0)}${seat(1)}<div class="block"><div class="blockhead"><b>先攻・後攻</b><span>PLAYER 1 から見て</span></div><div class="chips">${[['','ランダム'],['0','先攻'],['1','後攻']].map(([v,l])=>{const on=String(setup.first??'')===v;return`<button type="button" class="chip${on?' current':''}" data-a="suFirst" data-v="${v}" aria-pressed="${on}">${l}</button>`}).join('')}</div></div><div class="block"><div class="blockhead"><b>相手が使ったカードの表示</b></div><div class="chips">${[['auto','自動で進む'],['tap','タップで進む'],['off','出さない']].map(([v,l])=>`<button type="button" class="chip${(setup.cut||'auto')===v?' current':''}" data-a="suCut" data-v="${v}">${l}</button>`).join('')}</div></div><div class="block"><div class="blockhead"><b>BOTの速さ</b></div><div class="chips">${[[1200,'ゆっくり'],[700,'普通'],[250,'速い']].map(([v,l])=>`<button type="button" class="chip${setup.speed===v?' current':''}" data-a="suSpeed" data-v="${v}">${l}</button>`).join('')}</div>
   <p class="subtitle">シミュレーション：両方を簡単な考え方のBOTにして、上のデッキ同士で高速に対戦し、勝率を出します。</p><div class="flex"><select id="su-n" data-f="simN" class="nameinput" style="width:auto">${[50,100,300].map(n=>`<option value="${n}"${S.simN===n?' selected':''}>${n}戦</option>`).join('')}</select><button type="button" data-a="sim"${setupProblem()?' disabled':''}>シミュレーション</button></div></div>`,`${setupProblem()?`<span style="color:var(--red);font-size:calc(12px*var(--fs))">${esc(setupProblem())}</span>`:''}<button type="button" class="primary" data-a="new"${setupProblem()?' disabled':''}>この設定で対戦開始</button>`,'closeM');
 }
 if(S.modal==='room'&&friend.room())return roomH();
 if(S.modal==='gg')return modalH('降参しますか？','<p>この対戦は、あなたの負けになります。</p>','<button type="button" data-a="openM" data-v="room">やめる</button><button type="button" class="primary" data-a="frGG">降参する</button>');
 if(S.modal==='tutOffer')return modalH('はじめての方へ','<p>遊びながら覚えるチュートリアル（5分ほど）があります。対戦の基本、デッキの作り方、共有のしかたを順番に案内します。</p><p class="subtitle">あとからでも、ヘッダーの「遊び方」で始められます。</p>','<button type="button" data-a="tutLater">あとで</button><button type="button" data-a="rules">ルールだけ読む</button><button type="button" class="primary" data-a="tutStart">チュートリアルを始める</button>');
 if(S.modal==='incoming'&&S.incoming){
  const dk=deckById(S.incoming),nF=dk.cards.filter(c=>c.type==='field').length;
  const mine=setup.p[0].deck&&!isShared(setup.p[0].deck)?setup.p[0].deck:lib.mine[0].id;
  const list=dk.cards.map((c,i)=>`<div class="slot" style="cursor:default"><small>${pad(i+1)}</small>${orbs(cardColors(c))}<span class="name">${esc(c.name)}</span><small>${c.type==='field'?'場':''}${costNum(c)?'コスト'+costNum(c):''}</small></div>`).join('');
  return modalH(`デッキが届きました：「${dk.name}」`,`${lineH(dk)}<p class="subtitle">${dk.cards.length}枚（場 ${nF}枚・攻撃 ${dk.cards.length-nF}枚）。このデッキをBOTが使い、あなたは自分のデッキで挑みます。</p>
   <p><label>あなたのデッキ <select id="in-my" data-f="inMy" class="nameinput">${deckOpts(S.inMy||mine)}</select></label></p>
   <details><summary>デッキの中身を見る</summary><div class="slots" style="max-height:260px;overflow:auto;margin-top:8px">${list}</div></details>`,
   `${(()=>{const pr=deckProblem(dk.cards)?`届いたデッキは${deckProblem(dk.cards)}`:deckProblem(deckById(S.inMy||mine).cards)?`あなたのデッキは${deckProblem(deckById(S.inMy||mine).cards)}`:'';return (pr?`<span style="color:var(--red);font-size:calc(12px*var(--fs))">${esc(pr)}</span>`:'')+`<button type="button" data-a="copyShared">コピーしてマイデッキにする</button><button type="button" class="primary" data-a="fightShared"${pr?' disabled':''}>このデッキ（BOT）に挑む</button>`})()}`,'closeM');
 }
 if(S.modal==='share'){
  const dk=edDeck(),full={...dk,line:lineOf(dk),av:avOf(dk)},code=encodeDeck(full),url=deckUrl(full);
  return modalH(`デッキコード：「${dk.name}」`,`<p class="subtitle">このURLを開いた人は、あなたのデッキ（BOT）と対戦できます。</p>
   <p>共有URL <button type="button" data-a="copyText" data-v="share-url" style="padding:3px 10px">コピー</button></p><textarea id="share-url" class="nameinput" readonly rows="3" aria-label="共有URL">${esc(url)}</textarea>
   <p>デッキコード <button type="button" data-a="copyText" data-v="share-code" style="padding:3px 10px">コピー</button></p><textarea id="share-code" class="nameinput" readonly rows="3" aria-label="デッキコード">${esc(code)}</textarea>`,
   xBtn(`Card Forgeで最強デッキ「${dk.name}」を組みました。勝てるものなら勝ってみて #CardForge`,url),'closeM');
 }
 if(S.modal==='simres'&&S.simRes){
  const r=S.simRes,pc=x=>Math.round(x/r.n*100);
  const bar=(i)=>`<div class="modalrow"><span><b>PLAYER ${i+1}</b>　${esc(r.names[i])}</span><b>${r.w[i]}勝（${pc(r.w[i])}%）</b></div><div class="simbar"><i style="width:${pc(r.w[i])}%"></i></div>`;
  return modalH(`シミュレーション結果（${r.n}戦）`,`${bar(0)}${bar(1)}<p>引き分け（150ターン超）${r.draw}　・平均 ${(r.turns/r.n).toFixed(1)} ターン　・先攻の勝率 ${Math.round(r.first/Math.max(1,r.n-r.draw)*100)}%</p><p class="subtitle">BOTは「山札を減らす効果を優先し、払えるコストの範囲で一番得なテキストを撃つ」単純な判断です。デッキの相対的な強さの目安として見てください。</p>`,'<button type="button" data-a="sim">もう一度</button><button type="button" class="primary" data-a="openM" data-v="setup">対戦設定へ</button>','closeM');
 }
 return'';
}

/* ================= デッキ編集画面 ================= */
const PH={0:'1〜2　初期手札',2:'3〜7　序盤',7:'8〜14　中盤',14:'15〜20　終盤'};
// スマホの編集は「一覧・編集・確認」を1画面ずつ出す（S.page）。並べ替えは「移動」→行き先をタップ（S.move に元の位置）
function touchbarH(dk,c){
 const w=two(),p=w&&S.page==='list'?'edit':S.page,moving=S.move!=null,b=(v,l)=>`<button type="button" data-a="page" data-v="${v}" class="${p===v&&!moving?'current':''}"${v!=='list'&&!c?' disabled':''}>${l}</button>`;
 if(moving)return`<div class="touchbar"><b>${S.move+1}枚目「${esc(dk.cards[S.move]?.name||'')}」の移動先をタップ</b><div><button type="button" data-a="moveX">中止</button></div></div>`;
 return`<div class="touchbar"><b>${p==='list'||!c?`${esc(dk.name)}　${dk.cards.length} / ${DECK_SIZE}枚`:`${pad(S.sel+1)}　${esc(c.name)}${isRefl(c)?'':`　コスト${cCost(c)}`}`}</b><div>${w?'':b('list','一覧')}${b('edit','編集')}${b('preview','確認')}${b('rules','ルール')}${c&&!isTpl(dk.id)?'<button type="button" data-a="move">移動</button>':''}<button type="button" class="primary" data-a="${again()?'rematch">再戦':'useDeck">対戦'}</button></div></div>`;
}
function editH(){
 const dk=edDeck(),D=dk.cards,ro=isTpl(dk.id),c=D[S.sel],nF=D.filter(x=>x.type==='field').length;
 if(!c&&S.page!=='list')S.page='list';
 let slots='';
 for(let i=0;i<Math.max(20,D.length);i++){
  if(PH[i])slots+=`<div class="group">${PH[i]}</div>`;
  if(i===20)slots+=`<div class="group" style="color:var(--red)">20枚を超えています</div>`;
  if(i<D.length){
   const x=D[i],on=i===S.sel,k=costNum(x);
   slots+=`<div class="slot${on?' sel':''}"${ro||small()?'':` draggable="true" data-drag="${i}"`} data-a="sel" data-i="${i}" role="button" tabindex="0"${i>=20?' style="border-color:var(--red)"':''}><small>${ro||small()?'':'⠿ '}${pad(i+1)}</small>${orbs(cardColors(x))}<span class="slotbody"><span class="name">${x.key?'<b class="keymark" title="キーカード">★</b>':''}${esc(x.name)}</span><small>${x.type==='field'?'場':''}${k?(x.type==='field'?'・':'')+'コスト'+k:''}</small></span>${on&&!ro&&S.move==null?`<span class="updown"><button type="button" data-a="up" data-i="${i}" aria-label="上へ"${i?'':' disabled'}>↑</button><button type="button" data-a="down" data-i="${i}" aria-label="下へ"${i<D.length-1?'':' disabled'}>↓</button></span>`:''}</div>`;
  }else if(!ro)slots+=`<div class="slot" style="cursor:default;opacity:.75"><small>&nbsp; ${pad(i+1)}</small><span class="name subtitle">空きスロット</span><button type="button" data-a="addF" style="padding:3px 8px;font-size:calc(12px*var(--fs))">＋場</button><button type="button" data-a="addA" style="padding:3px 8px;font-size:calc(12px*var(--fs))">＋攻撃</button></div>`;
 }
 if(small()&&!two()&&S.move!=null)return touchbarH(dk,c)+`<div class="builder"><section class="pane" data-p="list"><div class="slots">${slots}</div></section></div>`;
 const track=`<section class="pane" data-p="list"><h2>デッキトラック</h2>${S.tut?'':'<button type="button" class="todecks" data-a="tab" data-v="decks">← デッキ一覧</button>'}
 <label class="subtitle" for="ed-deck">編集するデッキ</label><select id="ed-deck" data-f="editDeck" class="nameinput">${deckOpts(dk.id)}</select>
 ${ro?`<p class="subtitle">${isShared(dk.id)?'みんなのデッキ':'テンプレート'}。このデッキは編集できません。</p><button type="button" class="primary" data-a="copyDeck">コピーしてマイデッキにする</button>`:`<div class="flex" style="margin-top:8px;flex-wrap:nowrap">${S.tut?'':avBtn(dk)}<input id="ed-name" class="nameinput" data-f="deckName" maxlength="24" value="${esc(dk.name)}" aria-label="デッキ名"></div>
 <div class="flex" style="margin-top:8px"><button type="button" data-a="newDeck">新規</button><button type="button" data-a="copyDeck">複製</button><button type="button" data-a="delDeck"${lib.mine.length>1?'':' disabled'}>削除</button></div>`}
 <p class="subtitle"><b${D.length!==DECK_SIZE?' style="color:var(--red)"':''}>${D.length} / ${DECK_SIZE}枚</b>${D.length!==DECK_SIZE?`<span style="color:var(--red)">（${DECK_SIZE}枚ちょうどでないと対戦できません）</span>`:''}　場 ${nF}枚　攻撃 ${D.length-nF}枚${ro?'':small()?'':'　・ドラッグで並べ替え'}</p><div class="slots">${slots}</div>${!ro&&D.length>=20?`<div class="flex" style="margin-top:10px"><button type="button" data-a="addF">＋ 場のカード</button><button type="button" data-a="addA">＋ 攻撃カード</button></div>`:''}</section>`;
 let edit='<section class="pane" data-p="edit"><h2>カード編集</h2><p class="subtitle">左のデッキトラックからカードを選んでください。</p></section>',prev='<section class="pane preview" data-p="preview"><h2>プレビュー</h2>';
 if(c&&ro){edit=`<section class="pane" data-p="edit"><h2>カード編集 <small class="subtitle">SLOT ${pad(S.sel+1)}</small></h2><p class="subtitle">テンプレートのカードは編集できません。「コピーしてマイデッキにする」と、このデッキを元に自由に編集できます。</p><div class="block"><b>${esc(c.name)}</b><p>${esc(effText(c))}</p></div></section>`}
 else if(c){
  let body;
  if(c.type==='field')body=`<div class="block"><p>色を選択</p><div class="chips">${COLORS.map(k=>`<button type="button" class="chip${c.color===k?' current':''}" data-a="swatch" data-c="${k}">${orbs([k])}${CJ[k]}（${COL[k]}）</button>`).join('')}</div><p>色を足す（1色ごとに+${cfg.addColor}。足した色も同時に出す）</p><div class="chips">${COLORS.filter(k=>k!==c.color).map(k=>{const on=(c.adds||[]).includes(k);return`<button type="button" class="chip${on?' current':''}" data-a="addColor" data-c="${k}" aria-pressed="${on}">${on?'✓ ':'+ '}${orbs([k])}${CJ[k]}</button>`}).join('')}</div><label><input type="checkbox" id="f-rs" data-f="resist"${c.resist?' checked':''}> 相手に止められない（+${cfg.resist}）</label></div><div class="block"><p>効果（どれか1つ）</p><div class="chips">${[['','ノーマル'],...Object.entries(FIELD_FX).filter(([k])=>fxFor(c.color).includes(k)).map(([k,n])=>[k,`${n}（+${cfg.fieldFx}）`])].map(([k,l])=>`<button type="button" class="chip${(c.fx||'')===k?' current':''}" data-a="fx" data-k="${k}" aria-pressed="${(c.fx||'')===k}">${l}</button>`).join('')}</div>${fxFor(c.color).includes('disc')?`<p class="subtitle"><b>軽減</b>：${fxText({...c,fx:'disc'})}。</p>`:''}${fxFor(c.color).includes('abil')?`<p class="subtitle"><b>能力</b>：${fxText({...c,fx:'abil'})}。</p>`:''}${fxFor(c.color).includes('guard')?`<p class="subtitle"><b>守り</b>：${fxText({...c,fx:'guard'})}。何枚か置けば、その枚数だけ防げます。</p>`:''}<p class="subtitle">同じ色の同じ効果は、何枚置いても1回分です（守りを除く）。${(c.adds||[]).length?`効果が働くのは、基本の色（${CJ[c.color]}）だけです。`:''}</p></div>`;
  else body=c.texts.map((t,j)=>{const V=VERBS[t.v];return`<div class="block"><div class="blockhead"><b>テキスト ${j+1}</b><span>${t.v==='refl'?'':`${j?`追加+${cfg.addText}・`:''}修飾+${tUp(t)}${t.trig?`・誘発+${cfg.trigger}`:t.ret?`・戻す+${cfg.ret}`:t.rich?`・潤沢+${cfg.rich}`:''} ＝ +${(j?cfg.addText:0)+tCost(t)+kwCost(t)} `}${c.texts.length>1?`<button type="button" data-a="delT" data-j="${j}" aria-label="テキスト${j+1}を削除" style="padding:2px 7px">×</button>`:''}</span></div>
   <div class="chips">${Object.entries(VERBS).map(([k,v])=>`<button type="button" class="chip${t.v===k?' current':''}" data-a="verb" data-j="${j}" data-k="${k}" aria-pressed="${t.v===k}"${k==='refl'&&c.texts.length>1?' disabled title="反射は、テキストが1つのカードだけ"':''}>${orbs(v.colors)}${v.name}</button>`).join('')}</div>
   ${V.count&&small()?`<div class="step nums">枚数 ${[1,2,3,4].map(n=>`<button type="button" data-a="cnt" data-j="${j}" data-d="${n-t.n}" class="${n===t.n?'current':''}" aria-pressed="${n===t.n}">${n}枚</button>`).join('')}</div>`:V.count?`<div class="step">枚数 <button type="button" data-a="cnt" data-j="${j}" data-d="-1" aria-label="枚数を減らす"${t.n<=1?' disabled':''}>−</button><b>${t.n}</b><button type="button" data-a="cnt" data-j="${j}" data-d="1" aria-label="枚数を増やす"${t.n>=4?' disabled':''}>＋</button></div>`:''}
   ${V.sel?`<label><input type="checkbox" id="f-s${j}" data-f="sel" data-j="${j}"${t.sel==='any'?' checked':''}> 除外するカードを任意に選ぶ（+${cfg.anySel}）</label>`:''}
   ${V.period?`<label><input type="checkbox" id="f-p${j}" data-f="period" data-j="${j}"${t.period==='long'?' checked':''}> 相手の次のターン終了まで（+${cfg.lockLong}）</label>`:''}
   ${t.v==='back'?'<p class="subtitle">使い終わったカードや除外されたカードを、新しい順に手札へ戻します。コストは「引く」と同じです。</p>':''}
   ${t.v==='refl'?'<p class="subtitle">相手の番に、相手が攻撃カードを使ったとき、手札から使うカードです。場に♦（金の場）が必要です。コストは、何枚の効果を返しても手札'+cfg.reflPay+'枚です。ほかのテキストとは組み合わせられません。</p>'+`<div class="step">キーワード</div><div class="chips">${[['','なし'],['stop',`ターン終了（+${cfg.reflStop}）`]].map(([k,l])=>{const on=(t.stop?'stop':'')===k;return`<button type="button" class="chip${on?' current':''}" data-a="kw" data-j="${j}" data-k="${k}" aria-pressed="${on}">${l}</button>`}).join('')}</div><p class="subtitle"><b>ターン終了</b>：跳ね返したあと、そのカードの残りのテキストまで済んだら、相手のターンが終わる。相手の手札は減らない。♦の軽減の場があれば、コストが1安い。</p></div>`:`<div class="step">キーワード</div><div class="chips">${[['','なし'],['trig',`誘発（+${cfg.trigger}）`],...(canRet(t)?[['ret',`戻す（+${cfg.ret}）`]]:[]),...(canRich(t)?[['rich',`潤沢（+${cfg.rich}）`]]:[])].map(([k,l])=>{const on=(t.trig?'trig':t.ret?'ret':t.rich?'rich':'')===k;return`<button type="button" class="chip${on?' current':''}" data-a="kw" data-j="${j}" data-k="${k}" aria-pressed="${on}">${l}</button>`}).join('')}</div></div>`}`}).join('')+(isRefl(c)?'':'<button type="button" data-a="addT">＋ テキストを追加</button>')+(isRefl(c)?'':`<div class="block"><p class="subtitle">キーワードは、1つのテキストに1つだけ付けられます。</p><p class="subtitle">${orbs(['T'])} <b>誘発</b>：相手のターン中に、相手の効果でこのカードが山札から離れたとき（引かされた・削られた・除外された）、手札を払って使える（${cfg.trigBig-1}枚までのテキストは${cfg.trigPay}枚、${cfg.trigBig}枚以上は${cfg.trigPayBig}枚）。発動するのは誘発を付けたテキストのうち1つだけ。</p><p class="subtitle"><b>戻す</b>：そのテキストで実際に動かした枚数だけ、自分の除外から新しい順に山札の下へ戻す。山札はライフなので、その分だけ回復する。</p><p class="subtitle"><b>潤沢</b>（「引かせる」だけ）：コストを払ったあと、自分の手札が${cfg.richAt}枚以上なら、枚数が${cfg.richN}枚増える。</p></div>`);
  const nameH=`<p>カード名 <span class="subtitle">${c.auto?'（自動・中身に合わせて変わります）':`（自由記述・自動なら「${esc(autoName(c))}」）`}</span></p><div class="flex" style="flex-wrap:nowrap"><input class="nameinput" id="f-name" data-f="name" maxlength="30" value="${esc(c.name)}" placeholder="${esc(autoName(c))}" aria-label="カード名">${c.auto?'':'<button type="button" data-a="autoName" style="white-space:nowrap">自動に戻す</button>'}</div>`;
  edit=`<section class="pane" data-p="edit"><h2>カード編集 <small class="subtitle">SLOT ${pad(S.sel+1)}</small></h2><div class="flex"><button type="button" data-a="kind" data-k="field" class="${c.type==='field'?'current':''}">場のカード</button><button type="button" data-a="kind" data-k="atk" class="${c.type==='atk'?'current':''}">攻撃カード</button><button type="button" data-a="key" class="keybtn${c.key?' current':''}" aria-pressed="${!!c.key}" title="デッキ一覧に、このカードを出します">${c.key?'★ キーカード':'☆ キーカードにする'}</button></div>
  ${small()?body+nameH:nameH+body}<div class="flex" style="margin-top:16px"><button type="button" data-a="dup" data-i="${S.sel}">複製</button><button type="button" data-a="del" data-i="${S.sel}">削除</button></div></section>`;
 }
 if(c){const k=cCost(c);prev+=`${cardH(c)}<div class="total"><div><span>合計コスト</span><small>${isRefl(c)?`相手の番に、手札${reflPay(isStop(c))}枚を墓地へ`:`手札${k}枚を墓地へ`}${c.type==='atk'&&c.texts.length>1?'<br>（全テキスト発動時）':''}</small></div><strong class="cost-value">${isRefl(c)?reflPay(isStop(c)):k}</strong></div>`}
 prev+=`${again()?'<button type="button" class="primary" data-a="rematch">直したデッキで再戦</button><p></p>':''}<button type="button"${again()?'':' class="primary"'} data-a="useDeck">このデッキで対戦設定へ</button><p></p>${ro?'':'<button type="button" data-a="allAuto">全カードを自動の名前に</button><p></p>'}<button type="button" data-a="openM" data-v="share">デッキコード・Xに投稿</button><p></p><button type="button" data-a="openM" data-v="json">JSON 入出力</button></section>`;
 if(two())return touchbarH(dk,c)+`<div class="builder two">${track}${{preview:prev,rules:rulesPane(c)}[S.page]||edit}</div>`;
 if(small())return touchbarH(dk,c)+`<div class="builder">${{list:track,edit,preview:prev,rules:rulesPane(c)}[S.page]}</div>`;
 const dock=S.dock&&!S.tut; // チュートリアルは4列を前提にしていない
 return`<div class="builder${dock?' docked':''}">${track}${edit}${prev}${dock?rulesPane(c):''}</div>`;
}
const lineH=dk=>lineOf(dk)?`<p class="deckline">${esc(lineOf(dk))}</p>`:'';
/* デッキ一覧（最初の画面）：何をするデッキかを一文で見比べて、対戦か編集に進む */
// 選んだカードの色：選ぶ人のデッキの、キーカードの色（2色なら混ざる）。デッキが分からないときは金
const pickTone=i=>{const cs=G.net?i===0&&G.mine:!S.tut&&G.ps[i].deckId&&deckById(G.ps[i].deckId)?.cards,f=cs&&cs.length?faceOf(G.net?{cards:cs}:deckById(G.ps[i].deckId)):null,k=f?cardColors(f).filter(x=>HEX[x]):[];const a=HEX[k[0]]||HEX[4],b=HEX[k[1]]||a;return`--pk:${a};--pk2:${b};--pkink:${a===HEX[4]?'#211307':'#fff'}`};
const faceOf=dk=>dk.cards[keyIndex(dk)]||dk.cards.filter(c=>c.type==='atk').sort((a,b)=>cCost(b)-cCost(a))[0]||dk.cards[0];
// 削除できるのは、マイデッキ（最後の1つは残す）と、みんなのデッキ
const canDel=dk=>isShared(dk.id)||(!isTpl(dk.id)&&lib.mine.length>1);
const delBtn=dk=>canDel(dk)?`<button type="button" class="deckdel" data-a="delDeck" data-id="${dk.id}" aria-label="「${esc(dk.name)}」を削除（長押し）" title="長押しで削除"><span>削除</span></button>`:'';
function deckCardH(dk){
 const f=faceOf(dk),line=lineOf(dk),mine=!isTpl(dk.id),pr=deckProblem(dk.cards),ks=COLORS.filter(k=>dk.cards.some(c=>cardColors(c).includes(k)));
 return`<article class="deckcard">${f?cardH(f):'<div class="card noface" aria-hidden="true"></div>'}<div class="deckinfo"><div class="deckhead">${mine?avBtn(dk):`<span class="avatar" aria-hidden="true">${avImg(avOf(dk))}</span>`}<h3>${esc(dk.name)}</h3></div><div class="deckcolors">${ks.map(k=>`<span>${orbs([k])}${CJ[k]}</span>`).join('')}</div>
 ${line?`<p>${esc(line)}${mine?` <button type="button" class="link" data-a="lineEdit" data-id="${dk.id}">書き直す</button>`:''}</p>`:mine?`<p class="subtitle">このデッキは、何をして勝つ？<br><button type="button" class="link" data-a="lineEdit" data-id="${dk.id}">一文を書く</button></p>`:''}
 ${pr?`<p class="short">${esc(pr)}</p>`:''}<div class="flex"><button type="button" class="primary" data-a="deckPlay" data-id="${dk.id}"${pr?' disabled':''}>対戦する</button><button type="button" data-a="deckEdit" data-id="${dk.id}">${mine?'編集':'中を見る'}</button>${delBtn(dk)}</div></div></article>`;
}
function decksH(){
 const sec=(t,n,ds,more='')=>`<section><h2>${t} <small>${n}</small></h2><div class="deckgrid">${ds.map(deckCardH).join('')}${more}</div></section>`;
 const first=sec('まずはこれで遊ぶ','気になった動きを選んで、そのまま対戦できます',TEMPLATES.filter(t=>t.first));
 const mine=sec('マイデッキ','自分で組んだデッキ',lib.mine,'<div class="deckadd"><button type="button" data-a="newDeck">＋ 新しいデッキ</button><button type="button" data-a="openM" data-v="json">コードから読み込む</button></div>');
 const all=sec('みんなのデッキ','友達からリンクで受け取ったデッキ',shared(),shared().length?'':'<p class="deckempty">まだありません。友達のデッキのリンクを開くと、ここに並びます。</p>');
 const rest=sec('テンプレート','ほかの見本のデッキ',TEMPLATES.filter(t=>!t.first));
 // 自分で組み始めた人には、マイデッキを先に出す
 return`<div class="pane decks" data-p="decks">${lib.mine.some(m=>!tplSame(m))?mine+first:first+mine}${all}${rest}</div>`;
}
function editModalH(){
 if(S.modal==='avatar'){const dk=deckById(S.avFor);return modalH(`「${dk.name}」のアイコン`,`<div class="avlist">${Object.entries(AVATARS).map(([v,l])=>`<button type="button" class="avatar" data-a="avOk" data-v="${v}" aria-pressed="${avOf(dk)===v}" aria-label="${l}" title="${l}">${avImg(v)}</button>`).join('')}</div><p class="subtitle">対戦中に、このデッキを使う人の絵になります。フレンド戦や共有リンクでは、相手にも見えます。</p>`,'','closeM')}
 if(S.modal==='line'){const dk=deckById(S.lineFor);return modalH(`「${dk.name}」は、何をして勝つ？`,`<textarea id="deck-line" class="nameinput" rows="3" maxlength="${LINE_MAX}" placeholder="例：赤の場を早く並べて、一気に削る" aria-label="デッキの一文">${esc(lineOf(dk))}</textarea><p class="subtitle">${LINE_MAX}字まで。空のままでも遊べます。デッキを共有すると、この一文も相手に見えます。</p>`,'<button type="button" class="primary" data-a="lineOk">決定</button>','closeM')}
 if(S.modal==='delDeck'){const dk=deckById(S.delFor);return modalH(`「${dk.name}」を削除しますか？`,isShared(dk.id)?'<p>一覧から消えます。同じリンクをもう一度開くと、また追加できます。</p>':'<p>このデッキは元に戻せません。</p>','<button type="button" class="primary" data-a="delDeckOk">削除する</button>','closeM')}
 if(S.modal==='json')return modalH('JSON 入出力',`<p>マイデッキの書き出し <button type="button" data-a="copy" style="padding:3px 10px">コピー</button></p><textarea id="exp" class="nameinput" readonly rows="4" aria-label="書き出し">${esc(JSON.stringify(lib.mine))}</textarea><p>読み込み（JSON、またはデッキコード・共有URLを貼り付け）。読み込んだデッキはマイデッキに追加されます。</p><textarea id="imp" class="nameinput" rows="4" aria-label="読み込み"></textarea>`,'<button type="button" class="primary" data-a="import">読み込む</button>','closeM');
  return'';
}

/* ================= 描画 ================= */
// 作り直しても、開いていた欄のスクロール位置は変えない（別のカードや欄に移ったら先頭から。一覧だけは戻っても覚えておく）
const scrolls={};let scrollKey='';
const paneKey=p=>p.dataset.p==='edit'?`edit:${S.edit}:${S.sel}`:p.dataset.p==='list'?`list:${S.edit}`:p.dataset.p;
// 横に並ぶカード：同じ並びのままなら、選んだあとも見ていた場所から動かさない（盤面は場所ごと、確認画面は中身が同じとき）
const rows=()=>[...document.querySelectorAll('.cards')].map((e,i)=>{const m=e.closest('.modal');return[m?'m:'+[...e.querySelectorAll('[data-u]')].map(c=>c.dataset.u):G?`b:${i}`:'',e,m]}).filter(x=>x[0]);
let rowsOf=null;
function render(){
 const was=new Map(rowsOf===G&&G?rows().map(([k,e,m])=>[k,[e.scrollLeft,m?m.scrollTop:0]]):[]);
 if(S.view!=='play')S.deckView=S.view;
 document.querySelectorAll('.pane[data-p]').forEach(p=>{scrolls[p.dataset.key]=p.scrollTop});
 document.body.classList.toggle('light',!!S.light);document.body.classList.toggle('inplay',S.view==='play'&&!!G);document.body.classList.toggle('rot90',turned());document.body.classList.toggle('land',LOW.matches||turned());
 const body=(S.view==='decks'?decksH()+editModalH():S.view==='edit'?editH()+editModalH():playH()+playModalH())+commonModalH()+(S.rules?rulesH():'');
 document.getElementById('root').innerHTML=headerH()+'<main>'+body+'</main>'+(S.rules?'':coachH())+(friend.broken()&&S.modal!=='room'?`<button type="button" class="netbar" data-a="openM" data-v="room" role="status">${esc(friend.status())}</button>`:'')+(S.msg?`<div class="toast" role="status">${esc(S.msg)}</div>`:'');
 document.querySelectorAll('.pane[data-p]').forEach(p=>{p.dataset.key=paneKey(p);p.scrollTop=scrolls[p.dataset.key]||0});
 if(was.size)for(const[k,e,m]of rows()){const w=was.get(k);if(!w)continue;if(w[0])e.scrollLeft=w[0];if(m&&w[1])m.scrollTop=w[1]}
 rowsOf=G;
 paint(G, S.view === 'play'); if(opening&&S.view==='play'&&!S.modal){if(opening===G&&G.turn===1)turnAgain(G);opening=null} // 先に描く：ターンの切り替わりが出ているかを、次の2つが見る
 syncRecap(G,S.view==='play'&&!S.tut);schedule();friend.title(!!G&&!!G.net&&G.winner==null&&actor(G)===0);
 tutAfterRender();
}

/* ================= 操作 ================= */
const MUT=['key','up','down','dup','del','addF','addA','allAuto','kind','verb','kw','cnt','swatch','addColor','fx','addT','delT','autoName'];
const NEEDS_GAME=['play','end','undo','pick','unpick','pickClear','tog','ok','cancel','trigY','trigN','exile','logT'];
function act(a,d){
 if(a==='noop')return;
 if(a==='zoom'){S.zoom={i:+d.i,z:d.z,u:d.u};return render()}
 if(a==='closeZ'){S.zoom=null;return render()}
 if(a==='slog'){S.slog=!S.slog;return render()}
 if(a==='full'){toggleFull();return}
 if(a==='fontMenu'){S.menu=S.menu==='font'?false:'font';render();return S.menu?document.querySelector('.font-sizemenu [aria-pressed=true]')?.focus():fontFocus()}
 if(a==='menu'){S.menu=!S.menu;return render()}
 if(a!=='theme'&&a!=='font')S.menu=false;
 if(a==='font'){const pc=S.menu==='font';if(pc)S.menu=false;setFont(+d.i);render();return pc?fontFocus():undefined}
 if(a==='page'){S.page=d.v;S.move=null;return render()}
 if(a==='move'){S.move=S.sel;return render()}
 if(a==='moveX'){S.move=null;return render()}
 if(a==='logT'&&small()){S.slog=false;return render()}
 // デッキ編集中は、閉じずに見られる形で開く（確認画面やチュートリアルの間は、その上に重ねる）
 if(a==='rules'&&S.view==='edit'&&!S.modal&&!S.tut){if(small()){S.page='rules';S.move=null}else{S.dock=!S.dock;try{localStorage.setItem(DOCK_KEY,S.dock?'1':'0')}catch(e){}}return render()}
 if(a==='rules'){S.rules=true;return render()}
 if(a==='closeRules'){S.rules=false;return render()}
 // フレンド戦の途中は、ほかの対戦で盤面を上書きしない
 if(friend.live()&&['new','fightShared','tutStart','frOpen'].includes(a)){flash('フレンド戦の途中です。先に決着をつけるか、降参してください');return}
 if(a==='frOpen'){friend.createRoom(setup.p[0].deck);S.modal='room';return render()}
 if(a==='frReady'){friend.setReady(d.v?(dk=>encodeDeck({...dk,line:lineOf(dk),av:avOf(dk)}))(deckById(friend.room().deck)):null);return render()}
 if(a==='frShare'){navigator.share({title:'Card Forge',text:'Card Forgeで対戦しよう',url:friend.roomUrl()}).catch(()=>{});return}
 if(a==='frGG'){S.modal=null;friend.giveUp();return render()}
 if(a==='frLeave'){friend.leave();S.modal=null;if(G&&G.net)newGame();return render()}
 if(a==='openM'&&d.v==='setup'&&G&&G.net)d={v:'room'};
 if(G&&G.net&&['play','end','trigY','trigN','reflY','reflN','blockY','blockN','ok','cancel','undo'].includes(a)){
  if(S.hold)return;
  const pd=G.pending,x={play:()=>({k:'play',z:d.z,u:d.u}),end:()=>({k:'end'}),trigY:()=>({k:'trig',yes:true}),trigN:()=>({k:'trig',yes:false}),reflY:()=>({k:'refl',yes:true,stop:!!pd?.alts?.find(a=>a.uid===d.u)?.stop}),reflN:()=>({k:'refl',yes:false}),blockY:()=>({k:'block',yes:true}),blockN:()=>({k:'block',yes:false}),ok:()=>pd&&okAct(pd),cancel:()=>({k:'cancel'})}[a];
  // 攻撃カードを使うときは、相手が反射を持っていなくても少し待つ（待ち時間で手札が分からないように）
  const atk=a==='ok'&&pd&&pd.kind==='cost'&&!pd.trigger&&!pd.reflect&&pd.sel.length===pd.need&&G.ps[0][pd.zone]?.find(c=>c.uid===pd.uid)?.type==='atk';
  if(atk&&actor(G)===0&&G.ps[1].hand.length>1){const g=G,go=x();S.hold=true;setTimeout(()=>{S.hold=false;if(G===g)friend.play(go);render()},700+Math.random()*1300);return render()}
  if(x&&actor(G)===0)friend.play(x());
  return render();
 }
 if(a==='tutStart'){startTutorial();return render()}
 if(a==='tutSkip'){endTutorial(false);return render()}
 if(a==='tutNext'){nextStep();return render()}
 if(a==='tutLater'){S.modal=null;try{localStorage.setItem(TUT_KEY,'1')}catch(e){}return render()}
 if(S.tut&&!tutAllows(a,d))return;
 if(!G&&NEEDS_GAME.includes(a))return;
 const dk=edDeck(),D=dk.cards,i=+d.i;
 if(MUT.includes(a)&&isTpl(dk.id))return;
 if(G&&G.pending&&['pick','tog','ok','cancel','trigY','trigN','reflY','reflN','blockY','blockN'].includes(a)&&isBot(actor(G)))return;
 switch(a){
 // 「デッキ」は、対戦から戻るときは前に見ていたほう（一覧か編集）へ、編集中に押すと一覧へ
 case'tab':if(d.v==='decks'){S.view=S.tut?'edit':S.view==='play'?S.deckView:'decks';S.move=null}else S.view=d.v;S.modal=null;break;
 case'deckEdit':S.again=null;S.edit=d.id;S.sel=0;S.page='list';S.move=null;S.view='edit';break;
 case'deckPlay':S.edit=d.id;S.sel=0;if(setup.p[1].deck===d.id&&!friend.room())setup.p[1].deck=TEMPLATES.find(t=>t.first&&t.id!==d.id).id; // 相手まで同じデッキにしない
  return act('useDeck',{});
 case'avEdit':S.avFor=d.id;S.modal='avatar';break;
 case'avOk':{const m=lib.mine.find(m=>m.id===S.avFor);if(m&&Object.hasOwn(AVATARS,d.v))m.av=d.v;S.modal=null;break}
 case'lineEdit':S.lineFor=d.id;S.modal='line';render();document.getElementById('deck-line')?.focus();return;
 case'lineOk':{const m=lib.mine.find(m=>m.id===S.lineFor);if(m)m.line=cleanLine(document.getElementById('deck-line').value);S.modal=null;break}
 case'sel':
  if(S.move!=null){if(!isTpl(dk.id)&&D[S.move]&&i!==S.move){const[x]=D.splice(S.move,1);D.splice(i,0,x)}S.move=null;S.sel=i;S.page='list';break}
  S.sel=i;if(!two()||S.page==='list')S.page='edit';break; // 2列のときは、確認やルールを開いたままカードを選べる
 case'up':if(i>0){[D[i-1],D[i]]=[D[i],D[i-1]];S.sel=i-1}break;
 case'down':if(i<D.length-1){[D[i+1],D[i]]=[D[i],D[i+1]];S.sel=i+1}break;
 case'key':{const c=D[S.sel];if(!c)break;const on=!c.key;D.forEach(x=>{delete x.key});if(on)c.key=true;flash(on?`「${c.name}」をキーカードにしました`:'キーカードを外しました。一覧には、一番コストの高いカードが出ます');return persist()}
 case'dup':if(D[i]){D.splice(i+1,0,clone(D[i]));delete D[i+1].key;S.sel=i+1}break;
 case'del':if(D[i]){D.splice(i,1);S.sel=Math.max(0,Math.min(S.sel,D.length-1));S.page='list'}break;
 case'addF':D.push(F(1));S.sel=D.length-1;S.page='edit';break;
 case'addA':D.push(A('',T('mill')));S.sel=D.length-1;S.page='edit';break;
 case'allAuto':D.forEach(c=>{c.auto=true;sync(c)});break;
 case'kind':{const c=edc();c.type=d.k;c.texts=c.texts||[];if(c.type==='atk'&&!c.texts.length)c.texts=[T('mill')];if(!c.color)c.color=1;sync(c);break}
 case'verb':{const c=edc(),j=+d.j,o=c.texts[j];if(d.k==='refl'&&c.texts.length>1)break;c.texts[j]=T(d.k,o.n);if(o.trig)c.texts[j].trig=true;else if(o.ret&&canRet(c.texts[j]))c.texts[j].ret=true;else if(o.rich&&canRich(c.texts[j]))c.texts[j].rich=true;sync(c);break}
 case'kw':{const c=edc(),t=c.texts[+d.j];delete t.trig;delete t.ret;delete t.rich;delete t.stop;if(d.k)t[d.k]=true;sync(c);break}
 case'cnt':{const c=edc(),t=c.texts[+d.j];t.n=Math.min(4,Math.max(1,(t.n||1)+ +d.d));sync(c);break}
 case'swatch':{const c=edc();c.color=+d.c;c.adds=(c.adds||[]).filter(k=>k!==c.color);if(!fxFor(c.color).includes(c.fx))delete c.fx;sync(c);break}
 case'fx':{const c=edc();if(d.k)c.fx=d.k;else delete c.fx;sync(c);break}
 case'addColor':{const c=edc(),k=+d.c;c.adds=c.adds||[];c.adds=c.adds.includes(k)?c.adds.filter(x=>x!==k):[...c.adds,k];sync(c);break}
 case'addT':if(isRefl(edc()))break;edc().texts.push(T('mill'));sync(edc());break;
 case'delT':edc().texts.splice(+d.j,1);sync(edc());break;
 case'autoName':edc().auto=true;sync(edc());break;
 case'newDeck':{const id='m-'+uid();lib.mine.push({id,name:'新しいデッキ',cards:[]});S.edit=id;S.sel=0;S.page='list';S.view='edit';break}
 case'frDiag':S.frDiag=!S.frDiag;break;
 case'fixDeck':{const seat=fixSeat(),used=seat==null?null:G.ps[seat].deckId,src=used&&deckById(used);if(!src)break;if(src.id!==used){flash('使ったデッキは、もう削除されています');break}
  let id=used;if(isTpl(id)){id='m-'+uid();lib.mine.push({id,name:src.name.replace(/（コピー）$/,'')+'（コピー）',line:lineOf(src),av:avOf(src),cards:withKey(src).map(c=>{delete c.uid;return c})})}
  S.edit=id;S.sel=0;S.page='list';S.move=null;S.modal=null;S.view='edit';S.again={seat,id};persist();if(id!==used){flash('マイデッキにコピーしました');return}break}
 case'rematch':{const a=again();if(!a)break;const pr=deckProblem(dk.cards);if(pr){flash(`このデッキは${pr}`);break}setup.p[a.seat].deck=a.id;S.again=null;persist();return act('new',{})}
 case'copyDeck':{const id='m-'+uid();lib.mine.push({id,name:dk.name.replace(/（コピー）$/,'')+'（コピー）',line:lineOf(dk),av:avOf(dk),cards:withKey(dk).map(c=>{delete c.uid;return c})});S.edit=id;S.sel=0;S.page='list';flash('マイデッキにコピーしました');return persist()}
 case'delDeck':S.delFor=d.id||dk.id;S.modal='delDeck';break;
 case'delDeckOk':{const id=S.delFor,x=[...lib.mine,...shared()].find(m=>m.id===id);S.modal=null;S.delFor=null;if(!x||!canDel(x))break;lib.mine=lib.mine.filter(m=>m.id!==id);lib.shared=shared().filter(m=>m.id!==id);setup.p.forEach((p,k)=>{if(p.deck===id)p.deck=k?'t-control':lib.mine[0].id});if(S.incoming===id)S.incoming=null;if(S.inMy===id)S.inMy=null;if(S.edit===id){S.edit=lib.mine[0].id;S.sel=0}S.view='decks';flash(`「${x.name}」を削除しました`);break}
 case'copyText':{const el=document.getElementById(d.v);try{navigator.clipboard.writeText(el.value).then(()=>flash('コピーしました'),()=>{el.select();flash('選択しました。手動でコピーしてください')})}catch(e){el.select();flash('選択しました。手動でコピーしてください')}return}
 case'fightShared':{setup.p[0]={deck:S.inMy||(setup.p[0].deck&&!isShared(setup.p[0].deck)?setup.p[0].deck:lib.mine[0].id),ctl:'human'};setup.p[1]={deck:S.incoming,ctl:'bot',lvl:lvlOf(setup.p[1])};S.modal=null;if(!newGame()){S.modal='setup';flash(setupProblem())}S.view='play';break}
 case'copyShared':{const sd=deckById(S.incoming),id='m-'+uid();lib.mine.push({id,name:sd.name,line:lineOf(sd),av:avOf(sd),cards:clone(sd.cards)});S.edit=id;S.sel=0;S.page='list';S.modal=null;S.view='edit';flash('マイデッキにコピーしました');break}
 case'useDeck':if(friend.live()){flash('今の対戦が終わってから選べます');return}if(friend.room()){if(!friend.room().ready)friend.room().deck=dk.id;S.modal='room';break}setup.p[0].deck=dk.id;S.modal='setup';break;
 case'suCtl':setup.p[i].ctl=d.v;break;
 case'suLvl':setup.p[i].lvl=d.v;break;
 case'suCut':setup.cut=d.v;break;
 case'suSpeed':setup.speed=+d.v;break;
 case'suFirst':setup.first=d.v===''?null:+d.v;break;
 case'sim':if(setupProblem()){flash(setupProblem());break}runSim(S.simN||100);return persist();
 case'theme':S.light=!S.light;break;
 case'openM':S.modal=d.v;break;
 case'closeM':S.modal=d.v||null;break;
 case'copy':try{navigator.clipboard.writeText(JSON.stringify(lib.mine)).then(()=>flash('コピーしました'),()=>flash('コピーできませんでした。欄から手動でコピーしてください'))}catch(e){flash('コピーできませんでした')}return;
 case'import':try{
   const raw=document.getElementById('imp').value.trim();
   if(raw&&!/^[\[{]/.test(raw)){const d=decodeDeck(raw);const id='m-'+uid();lib.mine.push({id,name:d.name,cards:withKey(d),line:d.line,av:d.av});S.edit=id;S.sel=0;S.modal=null;persist();flash(`「${d.name}」を読み込みました`);return}
   let v=JSON.parse(raw);
   if(v&&Array.isArray(v.p1)&&Array.isArray(v.p2))v=[{name:'読み込み1',cards:v.p1},{name:'読み込み2',cards:v.p2}];
   if(!Array.isArray(v)||!v.length)throw 0;
   const add=v.map((m,k)=>{if(!m||!Array.isArray(m.cards))throw 0;return{id:'m-'+uid(),name:String(m.name||'読み込み'+(k+1)).slice(0,24),cards:m.cards.map(normalizeCard),...(typeof m.line==='string'?{line:cleanLine(m.line)}:{}),...(cleanAv(m.av)?{av:m.av}:{})}});
   lib.mine.push(...add);S.edit=add[0].id;S.sel=0;S.modal=null;persist();flash(`${add.length}個のデッキを読み込みました`);return
  }catch(e){flash('読み込めませんでした（形式を確認してください）');return}
 case'logT':S.log=!S.log;break;
 case'exile':S.modal='exile:'+d.i;break;
 case'play':if(isBot(G.cur))return;tryPlay(G,d.z,d.u);break;
 case'end':if(isBot(G.cur))return;endTurn(G);break;
 case'undo':if(hist.length){if(botTimer){clearTimeout(botTimer);botTimer=null}G=restore(hist.pop());while(hist.length&&G.winner==null&&isBot(G.cur)&&G.ps.some(p=>p.ctl!=='bot'))G=restore(hist.pop());S.modal=null}break;
 case'new':if(!newGame()){S.view='play';S.modal='setup';flash(setupProblem());break}S.view='play';S.modal=null;flash(`${setup.first==null?'コイントスの結果、':''}先攻は PLAYER ${G.first+1}${isBot(G.first)?'（BOT）':''}`);return;
 case'pickClear':case'unpick':case'pick':{const pd=G.pending;if(!pd||!pd.sel)break;const s=pd.sel,k=s.indexOf(d.u);S.pickOver=false;S.sealNew=null;if(a==='pickClear')s.length=0;else if(k>=0)s.splice(k,1);else if(a==='unpick')break;else if(s.length<pd.need||pd.need===1){if(s.length>=pd.need)s.length=0;s.push(d.u);S.sealNew=d.u}else S.pickOver=true;break}
 case'trigY':useTrigger(G,true);break;
 case'reflY':useReflect(G,true,d.u);break;
 case'reflN':useReflect(G,false);break;
 case'blockY':useBlock(G,true);break;
 case'blockN':useBlock(G,false);break;
 case'trigN':useTrigger(G,false);break;
 case'tog':{const pd=G.pending,j=+d.j,k=pd.on.indexOf(j);if(pd.single){pd.on=[j];break}if(k>=0)pd.on.splice(k,1);else{pd.on.push(j);pd.on.sort((a,b)=>a-b)}break}
 case'ok':{const pd=G.pending;if(!pd)break;if(pd.kind==='texts')chooseTexts(G,pd.on.slice());else confirmPick(G);break}
 case'cancel':cancelPending(G);break;
 }
 persist();render();
}
function setField(el){
 const f=el.dataset.f;
 if(f==='hide'){S.hide=el.checked;return render()}
 if(f==='showBot'){S.showBot=el.checked;return render()}
 if(f==='editDeck'){S.edit=el.value;S.sel=0;return render()}
 if(f==='suDeck'){setup.p[+el.dataset.i].deck=el.value;persist();return render()}
 if(f==='frDeck'){friend.room().deck=el.value;return render()}
 if(f==='inMy'){S.inMy=el.value;return render()}
 if(f==='simN'){S.simN=+el.value||100;return render()}
 const dk=edDeck();if(isTpl(dk.id))return;
 if(f==='deckName'){dk.name=el.value.trim().slice(0,24)||'名無しのデッキ';persist();return render()}
 const c=edc();if(!c)return;const j=+el.dataset.j;
 switch(f){
 case'name':{const v=el.value.trim().slice(0,30);if(v&&v!==autoName(c)){c.name=v;c.auto=false}else c.auto=true;break}
 case'resist':c.resist=el.checked;break;
 case'sel':c.texts[j].sel=el.checked?'any':'new';break;
 case'period':c.texts[j].period=el.checked?'long':'short';break;
 }
 sync(c);persist();render();
}
// ☰は、外を押したら閉じるだけ（下にあるものは押さない）
// 文字サイズのメニューは、外を押したら閉じて、押したものはそのまま効かせる
document.addEventListener('click',e=>{if(S.menu==='font'&&!e.target.closest('.font-size')){S.menu=false;document.querySelector('.font-sizemenu')?.remove();document.querySelector('.font-sizetrigger')?.setAttribute('aria-expanded','false');schedule()}},true);
document.addEventListener('click',e=>{if(S.menu===true&&!e.target.closest('.menu,.menubtn')){e.stopImmediatePropagation();e.preventDefault();S.menu=false;render()}},true);
// デッキ一覧の「削除」：押し続けて、赤いゲージがたまったら消す。途中で離すと何も起きない。
// キーボードと読み上げでは長押しができないので、確認の画面を出す
const HOLD_MS=1200;let hold=null;
const holdBtn=()=>hold&&[...document.querySelectorAll('.deckdel')].find(b=>b.dataset.id===hold.id); // 途中で画面が描き直されても、同じデッキのボタンを探し直す
function holdEnd(hint){if(!hold)return;cancelAnimationFrame(hold.raf);const b=holdBtn();hold=null;if(b){b.classList.remove('holding');b.style.removeProperty('--hold')}if(hint)flash('削除するには、ゲージがたまるまで押し続けてください')}
function holdTick(){if(!hold)return;const p=Math.min(1,(performance.now()-hold.t0)/HOLD_MS),b=holdBtn();if(!b)return holdEnd();b.classList.add('holding');b.style.setProperty('--hold',p);if(p<1){hold.raf=requestAnimationFrame(holdTick);return}S.delFor=hold.id;holdEnd();act('delDeckOk',{})}
const linkPick=e=>{document.querySelectorAll('.pickcard.linked').forEach(x=>x.classList.remove('linked'));const b=e.type!=='focusout'&&e.target.closest?.('.pickslot.on');if(b)document.querySelector(`.pickcard[data-pc="${b.dataset.u}"]`)?.classList.add('linked')};
['mouseover','focusin','focusout'].forEach(t=>document.addEventListener(t,linkPick)); // カードを選ぶ画面：下の枠に触れると、上の同じカードを示す
document.addEventListener('pointerdown',e=>{const b=e.target.closest('.deckdel');if(!b||e.button||!e.isPrimary)return;holdEnd();hold={id:b.dataset.id,t0:performance.now(),x:e.clientX,y:e.clientY};holdTick()});
document.addEventListener('pointermove',e=>{if(hold&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>24)holdEnd()});
document.addEventListener('pointerup',()=>holdEnd(true));document.addEventListener('pointercancel',()=>holdEnd());window.addEventListener('blur',()=>holdEnd());
document.addEventListener('contextmenu',e=>{if(e.target.closest('.deckdel'))e.preventDefault()});
document.addEventListener('click',e=>{if(e.detail&&e.target.closest('.deckdel')){e.preventDefault();e.stopImmediatePropagation()}},true);
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b||b.disabled)return;if(b.tagName==='INPUT'&&b.type==='checkbox'){act(b.dataset.a,b.dataset);return}e.preventDefault();act(b.dataset.a,b.dataset)});
document.addEventListener('change',e=>{const t=e.target;if(t.dataset&&t.dataset.f)setField(t)});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){if(S.menu){const pc=S.menu==='font';S.menu=false;render();if(pc)fontFocus()}else if(S.rules){S.rules=false;render()}else if(S.zoom){S.zoom=null;render()}else if(G&&G.pending&&G.pending.kind!=='pick'&&!isBot(actor(G))){act('cancel',{})}else if(S.modal&&S.modal!=='seen'){S.modal=null;render()}return}
 const t=e.target;if((e.key==='Enter'||e.key===' ')&&t.getAttribute&&t.getAttribute('role')==='button'&&t.dataset.a){e.preventDefault();act(t.dataset.a,t.dataset)}
});
/* デッキトラックのドラッグで並べ替え */
// カードの並べ替え（PCのドラッグ）。一覧の上下の端に近づけるほど速く自動でスクロールする。落とす場所には線を出す
let dragPos=null,dropTo=null;
const EDGE=80,DRAG_MAX=1; // 端から何pxで動き始めるか／1ミリ秒で動く最大px
function markDrop(to){
 dropTo=to;
 document.querySelectorAll('[data-drag]').forEach(e=>{const on=to!=null&&to!==S.drag&&+e.dataset.drag===to;e.classList.toggle('dropup',on&&to<S.drag);e.classList.toggle('dropdown',on&&to>S.drag)});
}
function endDrag(){S.drag=dragPos=null;dragAt=0;markDrop(null);document.querySelector('.slot.dragging')?.classList.remove('dragging')}
let dragAt=0;
function dragScroll(now){
 if(S.drag==null)return;
 const dt=Math.min(50,Math.max(0,now-(dragAt||now)));dragAt=now;
 const pane=document.querySelector('[data-drag]')?.closest('.pane');
 if(pane&&dragPos){
  const own=pane.scrollHeight>pane.clientHeight+1&&getComputedStyle(pane).overflowY!=='visible',r=pane.getBoundingClientRect(); // 一覧だけが動く画面と、ページごと動く画面がある
  const top=own?Math.max(0,r.top):0,bottom=own?Math.min(innerHeight,r.bottom):innerHeight,{x,y}=dragPos;
  const near=x<r.left||x>r.right?0:y<top+EDGE?-(top+EDGE-y):y>bottom-EDGE?y-(bottom-EDGE):0;
  if(near)(own?pane:document.scrollingElement).scrollTop+=Math.sign(near)*Math.max(1,Math.min(1,Math.abs(near)/EDGE)*DRAG_MAX*dt);
 }
 requestAnimationFrame(dragScroll);
}
document.addEventListener('dragstart',e=>{const r=e.target.closest&&e.target.closest('[data-drag]');if(!r)return;S.drag=+r.dataset.drag;dragPos=null;r.classList.add('dragging');e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain',r.dataset.drag)}catch(_){}requestAnimationFrame(dragScroll)});
document.addEventListener('dragover',e=>{
 if(S.drag==null)return;
 dragPos={x:e.clientX,y:e.clientY};
 // カードの間や一覧の余白では、縦に一番近いカードに落とす
 let r=e.target.closest&&e.target.closest('[data-drag]');
 if(!r&&e.target.closest&&e.target.closest('.pane[data-p=list]')){let d=1/0;document.querySelectorAll('[data-drag]').forEach(x=>{const b=x.getBoundingClientRect(),k=Math.abs(b.top+b.height/2-e.clientY);if(k<d){d=k;r=x}})}
 const to=r?+r.dataset.drag:null;if(to!==dropTo)markDrop(to);
 if(dropTo!=null)e.preventDefault();
});
document.addEventListener('drop',e=>{if(S.drag==null||dropTo==null)return;e.preventDefault();const dk=edDeck(),D=dk.cards,from=S.drag,to=dropTo;endDrag();if(isTpl(dk.id)||from===to)return;const[x]=D.splice(from,1);D.splice(to,0,x);S.sel=to;persist();render()});
document.addEventListener('dragend',endDrag);


/* ================= フレンド戦とのつなぎ ================= */
initRecap({card:c=>cardH(c),esc,mode:()=>setup.cut||'auto',sound:reactionSE,wait:turnWait,turn:()=>turnAgain(G),done:()=>schedule()});
friend.init({
  render, game: () => G,
  start(g, quiet) { // 対戦が始まった、または続きに戻った
    if (botTimer) { clearTimeout(botTimer); botTimer = null; }
    if (S.tut) endTutorial(false);
    G = g; G.mine = deckCards(friend.room()); hist = []; S.zoom = null; S.view = 'play'; S.modal = quiet && g.winner != null ? 'room' : null; if (!quiet && !friend.room().acts.length) opening = G; render();
  },
  lost() { newGame(); S.modal = 'room'; flash('部屋を作った人の記録がなくなったため、対戦を続けられません。もう一度準備してください'); },
});
// 結果の投稿に付ける、自分のデッキの中身
const deckCards = N => { try { return withKey(decodeDeck(N.match.codes[N.role])); } catch (e) { return []; } };

/* ================= 起動 ================= */
const okDeckRef = id => TEMPLATES.some(t => t.id === id) || lib.mine.some(m => m.id === id) || shared().some(m => m.id === id);
function boot() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s) {
      if (s.lib && Array.isArray(s.lib.mine) && s.lib.mine.length) lib = s.lib;
      else if (s.decks && Array.isArray(s.decks.p1) && Array.isArray(s.decks.p2)) lib = { mine: [{ id: 'm-1', name: 'マイデッキ1', cards: s.decks.p1 }, { id: 'm-2', name: 'マイデッキ2', cards: s.decks.p2 }] };
      if (s.setup && Array.isArray(s.setup.p)) setup = s.setup;
    }
  } catch (e) {}
  // 保存してあったデッキを、今のルールの形に直す（なくなった動詞や、カード単位だった誘発など）
  for (const m of [...lib.mine, ...shared()]) { try { m.cards = (m.cards || []).map(normalizeCard); } catch (e) { m.cards = []; } }
  setup.p.forEach(p => { if (!okDeckRef(p.deck)) p.deck = lib.mine[0].id; if (p.ctl !== 'bot') p.ctl = 'human'; });
  if (!okDeckRef(S.edit)) S.edit = lib.mine[0].id;
  newGame();
  // 共有URL（?deck=コード）で開かれたら、受け取ったデッキとして保存して、挑戦するか聞く
  const code = new URLSearchParams(location.search).get('deck');
  if (code) {
    try { S.incoming = addShared(decodeDeck(code)); S.modal = 'incoming'; }
    catch (e) { S.msg = 'デッキコードを読み込めませんでした'; setTimeout(() => { S.msg = ''; render(); }, 2500); }
    history.replaceState(null, '', baseUrl());
  }
  let seen = false; try { seen = !!localStorage.getItem(TUT_KEY); } catch (e) {}
  const rm = new URLSearchParams(location.search).get('room');
  if (rm) { S.modal = 'room'; friend.enterRoom(rm.toLowerCase(), setup.p[0].deck).then(ok => { if (ok === false && !friend.room()) { S.modal = null; flash('部屋のリンクを読み込めませんでした。リンクをもう一度確かめてください'); } else render(); }); }
  if (!seen && !S.modal) S.modal = 'tutOffer';
  render();
}
SMALL.addEventListener('change', () => { S.zoom = null; S.menu = false; S.move = null; render(); });
for (const q of [LOW, PORTRAIT]) q.addEventListener('change', render);
boot();
