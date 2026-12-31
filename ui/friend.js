// フレンド戦の部屋：作る・入る・準備・対戦の同期・つなぎ直し。盤面のルールは engine/match.js、通信は ui/net.js
import { openLink } from './net.js';
import { makeMatch, applyAct, matchKey, replay, codeProblem, other } from '../engine/match.js';
import { concede } from '../engine/game.js';

let N = null, X = null, RULE = ''; // N：今の部屋。X：main.js から渡される関数
export const init = x => { X = x; };
export const room = () => N;
export const live = () => !!(N && N.match && !N.over);
const KEY = 'cardforge-room:', DAY = 864e5;
const rid = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
export const roomUrl = () => `${location.origin}${location.pathname}?room=${N.room}`;
const setUrl = r => history.replaceState(null, '', location.pathname + (r ? '?room=' + r : ''));

// ルールのファイルの中身から作る番号。2人の版が違うと盤面がずれるので、始める前に見比べる
async function ruleId() {
  if (RULE) return RULE;
  const t = await Promise.all(['rules', 'game', 'match', 'deckcode'].map(f => fetch(new URL(`../engine/${f}.js`, import.meta.url), { cache: 'force-cache' }).then(r => r.text())));
  let h = 5381; for (const c of t.join('')) h = (Math.imul(h, 33) ^ c.codePointAt(0)) >>> 0;
  return RULE = h.toString(36);
}

// ---- 保存：開き直しても続きから戻れるように、部屋ごとに残す（2日で消す） ----
const key = (r, role) => KEY + r + ':' + role;
const load = (r, role) => { try { return JSON.parse(localStorage.getItem(key(r, role))); } catch (e) { return null; } };
function save() { if (N) try { localStorage.setItem(key(N.room, N.role), JSON.stringify({ gid: N.gid, guest: N.guest, match: N.match, acts: N.acts, gg: N.gg, at: Date.now() })); } catch (e) {} }
function sweep() { try { for (const k of Object.keys(localStorage)) if (k.startsWith(KEY) && !(Date.now() - (JSON.parse(localStorage.getItem(k)) || {}).at < 2 * DAY)) localStorage.removeItem(k); } catch (e) {} }
// 同じブラウザの別のタブが、もうその役で入っているか（自分のリンクを隣のタブで試したとき、2人目として入れるように）
const claim = (r, role) => !navigator.locks ? Promise.resolve(() => {}) : new Promise(ok => navigator.locks.request(key(r, role), { ifAvailable: true }, l => l ? new Promise(free => ok(free)) : (ok(null), undefined)));

// ---- 部屋 ----
async function open(r, role, deck) {
  sweep();
  const free = await claim(r, role); if (!free) return false;
  const s = load(r, role) || {};
  const n = N = { room: r, role, free, gid: s.gid || rid(12), guest: s.guest || null, deck, ready: false, theirs: null, on: false, seen: false, wait: role === 'h' ? 'open' : 'find', err: '', match: s.match || null, acts: s.acts || [], gg: s.gg || null, over: false };
  setUrl(r); save();
  try { n.rule = await ruleId(); } catch (e) { n.err = 'offline'; }
  if (N !== n) return true;
  if (n.match) begin(true);
  n.link = openLink({
    room: r, host: role === 'h',
    hello: () => ({ rule: n.rule, gid: n.gid, mid: n.match && n.match.id, n: n.acts.length }),
    accept: (m, up) => !n.guest || m.gid === n.guest || (!up && !live()),
    on: {
      ready: () => { n.wait = 'guest'; if (n.err === 'offline') n.err = ''; X.render(); },
      up: () => { n.on = n.seen = true; n.left = false; if (n.err !== 'desync') n.err = ''; },
      down: () => { n.on = false; n.theirs = null; X.render(); },
      step: () => X.render(),
      fail: w => { if (w === 'absent') { if (n.err === 'route') n.err = ''; if (n.wait !== 'absent') { n.wait = 'absent'; X.render(); } return; } if (n.err !== w) { n.err = w; X.render(); } },
      msg: m => { if (N === n) { try { handle(m); } catch (e) { console.error(e); } X.render(); } },
    },
  });
  X.render();
  return true;
}
export async function createRoom(deck) { if (N) return; await open(rid(8), 'h', deck); }
/** リンクで開かれたとき。自分が作った部屋なら、その続きに戻る */
export async function enterRoom(r, deck) {
  if (N || !/^[a-z0-9]{4,16}$/.test(r)) return false;
  if (load(r, 'h') && await open(r, 'h', deck)) return true;
  return open(r, 'g', deck);
}
export function leave() {
  if (!N) return;
  N.link && N.link.send({ t: 'bye' }); N.link && N.link.close(); N.free();
  try { localStorage.removeItem(key(N.room, N.role)); } catch (e) {}
  N = null; setUrl(''); document.title = TITLE;
}

// ---- 準備 ----
export function setReady(code) {
  if (code && codeProblem(code)) return;
  N.ready = !!code; N.code = code || null;
  N.link.send({ t: 'ready', code: N.code }); tryStart();
}
function tryStart() {
  if (N.role !== 'h' || !N.on || !N.ready || !N.theirs || live()) return;
  N.match = makeMatch({ h: N.code, g: N.theirs }); N.acts = []; N.gg = null;
  N.link.send({ t: 'match', m: N.match, acts: [], gg: null }); begin();
}
function begin(quiet) {
  let g = null; try { g = replay(N.match, N.role, N.acts); } catch (e) {}
  if (!g) { N.match = null; N.acts = []; N.gg = null; N.over = false; save(); return; }
  if (N.gg) concede(g, N.gg === N.role ? 0 : 1);
  N.ready = false; N.theirs = null; N.code = null; N.over = g.winner != null; save();
  X.start(g, quiet);
}

// ---- 相手から届いたもの ----
function handle(m) {
  const mine = N.match && N.match.id;
  switch (m.t) {
    case 'hello':
      if (m.rule !== N.rule) { N.err = 'version'; return; }
      if (N.role === 'h') {
        N.guest = m.gid; save();
        if (mine && m.mid !== mine && live()) N.link.send({ t: 'match', m: N.match, acts: N.acts, gg: N.gg });
      } else if (mine && !m.mid && live()) { N.match = null; N.acts = []; N.gg = null; save(); X.lost(); }
      if (mine && m.mid === mine) N.link.send({ t: 'acts', mid: mine, from: m.n, list: N.acts.slice(m.n), gg: N.gg });
      if (N.ready) N.link.send({ t: 'ready', code: N.code });
      return;
    case 'bye': N.left = true; N.theirs = null; return;
  }
  if (N.err === 'version') return;
  switch (m.t) {
    case 'ready':
      if (live()) return;
      N.theirs = m.code && !codeProblem(m.code) ? m.code : null; tryStart(); return;
    case 'match': // 部屋を作った側の対戦が正しいものとして、そのまま受け取る
      if (N.role !== 'g' || !m.m || codeProblem(m.m.codes.h) || codeProblem(m.m.codes.g)) return;
      N.match = m.m; N.acts = Array.isArray(m.acts) ? m.acts : []; N.gg = m.gg || null; N.err = ''; begin(); return;
    case 'need': if (N.role === 'h' && mine) N.link.send({ t: 'match', m: N.match, acts: N.acts, gg: N.gg }); return;
    case 'acts': {
      if (m.mid !== mine || !Array.isArray(m.list)) return;
      const g = X.game();
      for (let k = 0; k < m.list.length; k++) {
        const i = m.from + k, x = m.list[k];
        if (i < N.acts.length) continue;
        if (i > N.acts.length || x.by !== other(N.role) || !applyAct(g, 1, x.a) || matchKey(g, N.role) !== x.h) return heal();
        N.acts.push({ by: x.by, a: x.a, h: x.h });
      }
      if (m.gg && !N.gg) { N.gg = m.gg; concede(g, m.gg === N.role ? 0 : 1); }
      N.over = g.winner != null; save(); return;
    }
    case 'gg': if (m.mid === mine && !N.gg) { N.gg = other(N.role); concede(X.game(), 1); N.over = true; save(); } return;
  }
}

// 盤面がずれたら、部屋を作った側の記録にそろえ直す。3回続けて直らなければあきらめる
function heal() {
  N.heals = (N.heals || 0) + 1;
  if (N.heals > 3) { N.err = 'desync'; return; }
  if (N.role === 'g') return N.link.send({ t: 'need' });
  begin(); N.link.send({ t: 'match', m: N.match, acts: N.acts, gg: N.gg });
}

// ---- 自分の操作 ----
/** 自分の手を当てて、相手に送る。切れている間の手は、つながったときに送られる */
export function play(a) {
  if (!live() || N.err === 'desync' || N.err === 'version') return false;
  const g = X.game();
  if (!applyAct(g, 0, a)) return false;
  const x = { by: N.role, a, h: matchKey(g, N.role) };
  N.acts.push(x); N.over = g.winner != null; save();
  N.link && N.link.send({ t: 'acts', mid: N.match.id, from: N.acts.length - 1, list: [x] });
  return true;
}
export function giveUp() {
  if (!live()) return;
  concede(X.game(), 0); N.gg = N.role; N.over = true; save(); N.link && N.link.send({ t: 'gg', mid: N.match.id });
}

// ---- 表示 ----
const ERR = {
  version: '2人のゲームの版が違います。両方のページを読み込み直してから、同じリンクを開いてください。',
  desync: '2人の盤面がずれました。この対戦は続けられません。部屋を出て、もう一度作り直してください。',
  full: 'この部屋には、もう別の人が入っています。',
  offline: 'つなぐためのサーバーに届きません。通信の状態を確かめてください（自動で試し続けます）。',
  route: '相手は見つかりましたが、2台を直接つなげません（自動で試し続けます）。2人とも同じWi-Fiにするか、別の回線やブラウザで試してください。',
  browser: 'このブラウザでは、フレンド戦の通信が使えません。別のブラウザで開いてください。',
};
export function status() {
  if (!N) return '';
  if (N.err) return ERR[N.err];
  if (N.left) return '相手が部屋を出ました。';
  if (N.on) return '';
  if (N.seen || N.match) return '相手との接続が切れています。つなぎ直しています…';
  return { open: '部屋を作っています…', guest: '相手を待っています…', find: '部屋につないでいます…', absent: '部屋を作った人を待っています…（相手がページを閉じていると、つながりません）' }[N.wait];
}
/** つながらないときに送ってもらう、状態の文字（住所や名前は入れない） */
export const info = () => (N && N.link ? N.link.info() + (N.err ? ' / ' + N.err : '') : '');
export const broken = () => !!(N && N.match && !N.over && (N.err || !N.on));
const TITLE = document.title;
/** 自分の番になったら、ほかのタブを見ていても気づけるように題名を変える */
export function title(myTurn) { const t = N && live() && myTurn ? '● あなたの番 — Card Forge' : TITLE; if (document.title !== t) document.title = t; }
