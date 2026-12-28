// フレンド戦の通信。2台のブラウザを直接つなぐ（WebRTC）。
// 相手を見つけるための橋渡しだけ、PeerJS の公開サーバーを使う（対戦の中身は通らない）。
// ほかの方式（Firebase など）に替えるときは、このファイルの openLink だけを同じ形で作り直せばよい。
const PREFIX = 'cardforge-r1-';
const PING = 4000, DEAD = 14000, RETRY = 2500;

let lib;
const loadPeer = () => lib || (lib = new Promise((ok, ng) => {
  const s = document.createElement('script'); s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
  s.onload = () => ok(window.Peer); s.onerror = () => { lib = null; s.remove(); ng(new Error('load')); }; document.head.append(s);
}));

/**
 * 部屋につなぐ。切れても、close するまで自動でつなぎ直す
 * host: 部屋を作った側か ／ hello(): つながった直後に送る内容 ／ accept(msg): 部屋側で、その相手を入れてよいか
 * on.msg(内容) on.up() つながった on.down() 切れた on.ready() 部屋が開いて待てる状態になった on.fail(理由)
 */
export function openLink({ room, host, hello, accept, on }) {
  let peer = null, conn = null, last = 0, closed = false, timer = null, up = false;
  const opts = window.CARDFORGE_PEER || {}; // 確認用に、橋渡しのサーバーを差し替えられる
  const later = f => { clearTimeout(timer); timer = setTimeout(() => { if (!closed) f(); }, RETRY); };
  const put = (c, m) => { try { if (c && c.open) c.send(m); } catch (e) {} };
  const down = () => { if (conn) { const c = conn; conn = null; try { c.close(); } catch (e) {} } if (up) { up = false; on.down(); } if (!host) later(dial); };
  function take(c, m) { // 相手の hello を受け取って、つながったことにする
    if (conn && conn !== c) { const o = conn; conn = null; try { o.close(); } catch (e) {} }
    conn = c; last = Date.now(); up = true; on.up(); on.msg(m);
  }
  function wire(c) {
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
    c.on('error', () => { if (c === conn) down(); });
  }
  function dial() {
    if (closed || up) return;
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
      if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') on.fail('offline');
      // unavailable-id：開き直した直後は、前の自分がまだ残っていることがある
      if (p.destroyed || !p.open) { if (!up) { try { p.destroy(); } catch (_) {} later(start); } }
    });
  }
  const beat = setInterval(() => { if (!up) return; if (Date.now() - last > DEAD) return down(); put(conn, { t: 'ping' }); }, PING);
  const wake = () => { if (closed || document.hidden) return; if (up) { put(conn, { t: 'ping' }); if (Date.now() - last > DEAD) down(); } if (peer && peer.disconnected && !peer.destroyed) try { peer.reconnect(); } catch (e) {} if (!up && !host) later(dial); };
  document.addEventListener('visibilitychange', wake); addEventListener('online', wake);
  function stop() { clearTimeout(timer); clearInterval(beat); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); const p = peer; peer = conn = null; up = false; setTimeout(() => { try { p && p.destroy(); } catch (e) {} }, 400); }
  start();
  return { send: m => put(conn, m), close: () => { closed = true; stop(); } };
}
