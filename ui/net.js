// フレンド戦の通信。2台のブラウザを直接つなぐ（WebRTC）。直接つなげないときだけ、予備の通り道（relay.js）に切り替える。
import { openRelay } from './relay.js';
// 相手を見つけるための橋渡しだけ、PeerJS の公開サーバーを使う（対戦の中身は通らない）。
// ほかの方式（Firebase など）に替えるときは、このファイルの openLink だけを同じ形で作り直せばよい。
const PREFIX = 'cardforge-r1-';
const PING = 4000, DEAD = 14000, RETRY = 2500, AWAY = 5000, STUCK = 20000, SWITCH = 5000, QUIET = 5500;
// 使っているブラウザと端末（つながらないときの「状態の文字」用）
const device = () => { const u = navigator.userAgent, v = r => (u.match(r) || [])[1] || '', os = /iPhone|iPad/.test(u) ? 'iOS' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'ほか', b = /CriOS|FxiOS|Line\/|FBAN|Instagram|Twitter/.test(u) ? 'アプリ内/' + (u.match(/CriOS|FxiOS|Line|FBAN|Instagram|Twitter/) || [])[0] : /Edg\//.test(u) ? 'Edge' + v(/Edg\/([\d]+)/) : /Firefox/.test(u) ? 'Firefox' + v(/Firefox\/([\d]+)/) : /Chrome/.test(u) ? 'Chrome' + v(/Chrome\/([\d]+)/) : 'Safari' + v(/Version\/([\d.]+)/); return `${os} ${b}`; };

let lib;
const loadPeer = () => lib || (lib = new Promise((ok, ng) => {
  const s = document.createElement('script'); s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
  s.onload = () => ok(window.Peer); s.onerror = () => { lib = null; s.remove(); ng(new Error('load')); }; document.head.append(s);
}));

/**
 * 部屋につなぐ。切れても、close するまで自動でつなぎ直す
 * host: 部屋を作った側か ／ hello(): つながった直後に送る内容 ／ accept(msg): 部屋側で、その相手を入れてよいか
 * on.msg(内容) on.up() つながった on.down() 切れた on.ready() 部屋が開いて待てる状態になった on.fail(理由) on.step() 進み具合が変わった
 */
export function openLink({ room, host, hello, accept, on }) {
  let peer = null, conn = null, last = 0, closed = false, timer = null, up = false, away = 0, tries = 0, pc = null, relay = null;
  const kinds = new Set(); let cuts = 0; // 自分の経路の種類（host 同じ回線の中／srflx 外から見える住所／relay 中継）。住所そのものは残さない
  const opts = window.CARDFORGE_PEER || {}; // 確認用に、橋渡しのサーバーを差し替えられる
  const later = f => { clearTimeout(timer); timer = setTimeout(() => { if (!closed) f(); }, RETRY); };
  const put = (c, m) => { try { if (c && c.open) c.send(m); } catch (e) {} };
  const down = () => { if (conn) { const c = conn; conn = null; try { c.close(); } catch (e) {} } if (up) { up = false; cuts++; on.down(); if (host && relay) relay.again(); } if (!host) later(dial); };
  function take(c, m) { // 相手の hello を受け取って、つながったことにする。直接つながっているなら、予備は使わない
    if (c.relay && up && conn && !conn.relay) return c.close();
    if (conn && conn !== c) { const o = conn; conn = null; try { o.close(); } catch (e) {} }
    conn = c; last = Date.now(); up = true; on.up(); on.msg(m);
  }
  // 相手から返事は来たのに、まだつながっていない（＝2台の間の経路が作れない）
  const answered = c => !!(c && !c.open && c.peerConnection && c.peerConnection.remoteDescription);
  // 予備の通り道に切り替える。一度使った部屋では、開き直したときも最初から使う
  const memo = 'cardforge-room:' + room + ':relay';
  function useRelay() {
    if (closed || up) return;
    if (!relay) {
      relay = openRelay({ room, host, onConn: wire, onState: () => { if (!closed) on.step(); } });
      try { localStorage.setItem(memo, JSON.stringify({ at: Date.now() })); } catch (e) {}
    }
    if (!host) { const c = relay.connect(); if (c) wire(c); }
  }
  function wire(c) {
    if (!c.relay) { tries++; pc = c.peerConnection || null; setTimeout(() => { if (!c.open && (host || answered(c))) useRelay(); }, SWITCH); }
    if (pc && !c.relay) {
      pc.addEventListener('icecandidate', e => { const k = e.candidate && (e.candidate.candidate.match(/ typ (\w+)/) || [])[1]; if (k) kinds.add(k); });
      pc.addEventListener('iceconnectionstatechange', () => { if (!closed) on.step(); });
    }
    let opened = false; c.on('open', () => { opened = true; });
    setTimeout(() => { if (!closed && !up && answered(c)) on.fail('route'); }, STUCK);
    const greet = () => put(c, { t: 'hello', ...hello() });
    if (c.open) greet(); else c.on('open', greet);
    c.on('data', m => {
      if (closed || !m || typeof m !== 'object') return;
      if (m.t === 'hello' && c !== conn) {
        if (host && !accept(m, up)) { put(c, { t: 'full' }); setTimeout(() => c.close(), 500); return; }
        return take(c, m);
      }
      if (m.t === 'full') { closed = true; stop(); return on.fail('full'); }
      if (c !== conn) return;
      last = Date.now();
      if (m.t !== 'ping') on.msg(m);
    });
    c.on('close', () => { if (c === conn) down(); else if (!host && !conn) later(dial); });
    c.on('error', e => { if (c === conn) down(); else if (!opened && !closed && !up && e && e.type === 'negotiation-failed') useRelay(); });
  }
  function dial() {
    if (closed || up) return;
    if (relay) useRelay();
    if (!peer || peer.destroyed) return start();
    if (peer.disconnected) { try { peer.reconnect(); } catch (e) {} return later(dial); }
    if (!peer.open) return later(dial);
    wire(peer.connect(PREFIX + room, { reliable: true, serialization: 'json' }));
    clearTimeout(timer); timer = setTimeout(dial, 9000); // 返事がなければ、もう一度
  }
  async function start() {
    if (closed) return;
    let Peer; try { Peer = await loadPeer(); } catch (e) { on.fail('offline'); return later(start); }
    if (closed || (peer && !peer.destroyed)) return;
    const p = peer = host ? new Peer(PREFIX + room, opts) : new Peer(opts);
    p.on('open', () => { if (p !== peer) return; if (host) on.ready(); else dial(); });
    p.on('connection', c => { if (host) wire(c); else c.close(); });
    p.on('disconnected', () => { if (p === peer && !closed && !p.destroyed) later(() => { if (p === peer && p.disconnected && !p.destroyed) try { p.reconnect(); } catch (e) {} }); });
    p.on('error', e => {
      if (closed || p !== peer) return;
      if (e.type === 'peer-unavailable') { on.fail('absent'); return later(dial); } // 相手がまだ部屋を開いていない
      if (e.type === 'browser-incompatible') return on.fail('browser');
      if (e.type === 'webrtc') return;
      if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') { if (!up) { on.fail('offline'); useRelay(); } }
      // unavailable-id：開き直した直後は、前の自分がまだ残っていることがある
      if (p.destroyed || !p.open) { if (!up) { try { p.destroy(); } catch (_) {} later(start); } }
    });
  }
  // 予備の通り道で相手の声がしばらく聞こえないときは、切れたと決める前に聞き直す（読んでいない手は、聞き直せば全部届く）
  let heardAt = 0;
  const beat = setInterval(() => { if (!up) return; if (conn && conn.relay && Date.now() - last > QUIET && Date.now() - heardAt > QUIET) { heardAt = Date.now(); relay.again(); } if (Date.now() - last > DEAD) return down(); put(conn, { t: 'ping' }); }, PING);
  // スマホは、ほかのアプリに移っている間ページを止める。戻ったとき橋渡しのサーバーとは切れていても気づけないので、つなぎ直す（同じ部屋の名前のまま）
  const wake = () => {
    if (closed) return;
    if (document.hidden) { away = away || Date.now(); return; }
    const long = away && Date.now() - away > AWAY; away = 0;
    if (long && relay) relay.again();
    if (long && peer && peer.open && !peer.destroyed) try { peer.disconnect(); } catch (e) {}
    if (up) { put(conn, { t: 'ping' }); if (Date.now() - last > DEAD) down(); } if (peer && peer.disconnected && !peer.destroyed) try { peer.reconnect(); } catch (e) {} if (!up && !host) later(dial);
  };
  document.addEventListener('visibilitychange', wake); addEventListener('online', wake); addEventListener('pageshow', wake);
  function stop() { clearTimeout(timer); clearInterval(beat); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); removeEventListener('pageshow', wake); const p = peer; peer = conn = null; up = false; if (relay) relay.close(); try { localStorage.removeItem(memo); } catch (e) {} setTimeout(() => { try { p && p.destroy(); } catch (e) {} }, 400); }
  start();
  try { if (localStorage.getItem(memo)) useRelay(); } catch (e) {}
  /** どこまで進んでいるか。友達に送ってもらえば、つながらない場所がわかる */
  const info = () => [device(), host ? '作った側' : '入る側', `サーバー${peer && peer.open ? '○' : '×'}`, `相手${up ? '○' : pc && pc.remoteDescription ? '返事あり' : tries ? '返事なし' : '未着'}`, `経路${pc ? pc.iceConnectionState : 'なし'}`, `種類${[...kinds].sort().join('+') || 'なし'}`, `${tries}回`, `予備${!relay ? '未使用' : conn && conn.relay ? '使用中' : { on: '○', wait: '準備中', ng: '×', off: '−' }[relay.state()]}`, ...(relay ? [`速さ${relay.speed()}`] : []), `切断${cuts}回`].join(' / ');
  return { info, send: m => put(conn, m), close: () => { closed = true; stop(); } };
}
