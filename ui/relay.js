// フレンド戦の予備の通り道。2台を直接つなげないときだけ、Firebase の Realtime Database を通して手を送る。
// ライブラリは使わず、普通の Web 通信（fetch と EventSource）だけで読み書きする。書き込みの決まりは firebase/database.rules.json。
//
//   rooms/部屋/in/ID/m000001   入る側 → 作った側（IDは、つなぐたびに変わる）
//   rooms/部屋/out/ID/m000001  作った側 → 入る側
//   …/p                        「まだいる」のしるし（時刻を上書きするだけ）
//
// 受け取ったものはすぐ消すので、データベースには残らない。
// net.js から見ると、PeerJS の接続と同じ形（open / send / on / close）をしている。
const URL_ = () => (window.CARDFORGE_RELAY ?? 'https://card-forge-ef059-default-rtdb.asia-southeast1.firebasedatabase.app').replace(/\/$/, '');
const PULSE = 3000, TRIES = 8, GONE = 30000;
const LIMIT = [2500, 4000, 6000]; // 1回の書き込みを待つ上限。電波が一瞬切れると返事が来ないままになるので、待ち続けずに送り直す
const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const key = n => 'm' + String(n).padStart(6, '0');
const wait = ms => new Promise(ok => setTimeout(ok, ms));

/**
 * host: 作った側か ／ onConn(c): 作った側に、新しい相手が来た ／ onState(): 状態が変わった
 * 返り値の connect() は入る側が使う
 */
export function openRelay({ room, host, onConn, onState }) {
  const base = `${URL_()}/rooms/${room}`, conns = new Map(), held = new Map(), done = new Set();
  const stat = { ms: [], again: 0 }; // 届くまでの時間と、送り直した回数（「状態の文字」用）
  let es = null, state = 'off', shut = false, retry = null;
  const set = s => { if (s !== state) { state = s; onState(); } };
  const del = (path, keepalive) => fetch(`${base}/${path}.json?print=silent`, { method: 'DELETE', keepalive: !!keepalive }).catch(() => {});
  async function write(path, value, tries = TRIES) {
    for (let i = 0; i < tries; i++) {
      const stop = new AbortController(), t = setTimeout(() => stop.abort(), LIMIT[Math.min(i, LIMIT.length - 1)]), from = Date.now();
      try {
        const r = await fetch(`${base}/${path}.json?print=silent`, { method: 'PUT', body: JSON.stringify(value), signal: stop.signal });
        if (r.ok) { stat.ms.push(Date.now() - from); if (stat.ms.length > 20) stat.ms.shift(); return true; }
        if (r.status === 400 || r.status === 401 || r.status === 403) { set('ng'); return false; } // 決まりに合わない書き込みは、くり返しても通らない
      } catch (e) {} finally { clearTimeout(t); }
      stat.again++;
      await wait(Math.min(1500, 200 * (i + 1)));
    }
    return false;
  }

  function makeConn(id, out, inn) {
    const on = { open: [], data: [], close: [], error: [] }, fire = (k, x) => on[k].slice().forEach(f => f(x));
    let sent = 0, got = 0, line = Promise.resolve(), pulsing = false, heard = false, lastP = null, late = new Map();
    const c = {
      relay: true, id, open: host, on: (k, f) => { on[k].push(f); },
      send(m) {
        if (!c.open) return;
        if (m.t === 'ping') { if (pulsing) return; pulsing = true; const p = () => write(`${out}/p`, { '.sv': 'timestamp' }, 1); (heard ? p() : line = line.then(p)).then(() => { pulsing = false; }); return; }
        // 番号を付けて送り、受け取る側が番号順に並べ直す。1つが遅れても、ほかの手は止めない。
        // 相手から何か届くまでは（あいさつが先に着く必要があるので）1つずつ書く
        const n = ++sent, s = JSON.stringify(m), w = () => write(`${out}/${key(n)}`, s);
        const job = heard ? w() : line.then(w); line = Promise.all([line, job]).then(r => r[1]);
        job.then(ok => { if (!ok && c.open) c.drop(); });
      },
      ready() { if (!c.open) { c.open = true; fire('open'); } },
      take(k, v) { // 相手から届いたもの
        if (v == null) return;
        // 聞き直すと前のしるしがもう一度届く。時刻が変わっていなければ、新しい声とは数えない
        if (k === 'p') { if (v === lastP) return; lastP = v; }
        heard = true;
        if (k === 'p') return fire('data', { t: 'ping' });
        if (k === key(999999)) return c.drop(true); // 作った側が開き直していて、入り直しが必要
        const n = +k.slice(1); del(`${inn}/${k}`);
        if (!(n > got) || typeof v !== 'string') return;
        late.set(n, v);
        // 番号はいつも1から。先に着いた手は、前の番号（最初のあいさつなど）が届くまで待たせる
        while (late.has(got + 1)) {
          const s = late.get(++got); late.delete(got);
          let m; try { m = JSON.parse(s); } catch (e) { continue; }
          if (m && m.t === 'end') return c.drop(true);
          fire('data', m);
        }
      },
      /** 相手に知らせずに閉じる */
      drop(quiet) { if (c.gone) return; c.gone = true; c.open = false; conns.delete(id); done.add(id); if (!quiet || host) setTimeout(() => { del(`in/${id}`); del(`out/${id}`); }, 4000); fire('close'); },
      close() { if (c.gone) return; if (c.open) c.send({ t: 'end' }); line.then(() => c.drop()); c.open = false; },
    };
    conns.set(id, c);
    return c;
  }

  // 届いた変化を、どの相手の何番かに分ける。first：聞き始めたときに、すでにあったもの
  function feed(id, k, v, first) {
    if (done.has(id)) return;
    let c = conns.get(id);
    if (c) return c.take(k, v);
    if (!host || v == null) return;
    const h = held.get(id) || {}; held.set(id, h); if (k !== 'p') h[k] = v;
    if (first) return; // 前の対戦の残りかもしれないので、相手が今いるとわかるまで待つ
    held.delete(id);
    if (!Object.values(h).some(x => typeof x === 'string' && x.includes('"t":"hello"'))) { // こちらが開き直して、前のあいさつを知らない → 入り直してもらう
      done.add(id); write(`out/${id}/${key(999999)}`, JSON.stringify({ t: 'end' })); setTimeout(() => { del(`in/${id}`); del(`out/${id}`); }, 4000); return;
    }
    c = makeConn(id, `out/${id}`, `in/${id}`); onConn(c);
    for (const x of Object.keys(h).sort()) c.take(x, h[x]);
  }
  const spread = (id, o, first) => { if (o && typeof o === 'object') for (const k of Object.keys(o).sort()) feed(id, k, o[k], first); };

  function listen(path, mine) {
    clearTimeout(retry); if (es) es.close(); if (shut) return;
    set('wait');
    const s = es = new EventSource(`${base}/${path}.json`);
    const change = e => {
      if (s !== es) return;
      let x; try { x = JSON.parse(e.data); } catch (_) { return; }
      const at = x.path.split('/').filter(Boolean), first = !at.length && state !== 'on'; if (mine) at.unshift(mine);
      if (!at.length) for (const id of Object.keys(x.data || {})) spread(id, x.data[id], first);
      else if (at.length === 1) spread(at[0], x.data, first);
      else feed(at[0], at[1], x.data, first);
      if (state !== 'on') { set('on'); for (const c of conns.values()) c.ready(); if (host) setTimeout(() => { for (const id of held.keys()) del(`in/${id}`); held.clear(); }, GONE); }
    };
    s.addEventListener('put', change); s.addEventListener('patch', e => { // まとめて変わったとき
      let x; try { x = JSON.parse(e.data); } catch (_) { return; }
      for (const k of Object.keys(x.data || {})) change({ data: JSON.stringify({ path: (x.path === '/' ? '' : x.path) + '/' + k, data: x.data[k] }) });
    });
    const again = () => { if (s !== es) return; s.close(); set('ng'); retry = setTimeout(() => listen(path, mine), 5000); };
    s.addEventListener('cancel', again);
    s.onerror = () => { if (s === es && s.readyState === 2) again(); else if (s === es) set('wait'); }; // 2：断られた。それ以外はブラウザが自動でつなぎ直す
  }

  let cur = null, pulse = null;
  const bye = () => { if (cur && !cur.gone) { del(`in/${cur.id}`, true); del(`out/${cur.id}`, true); } };
  if (host) listen('in', '');
  else addEventListener('pagehide', bye);
  return {
    state: () => state,
    /** 届くまでの時間（最近の真ん中の値）と、送り直した回数 */
    speed: () => { const m = stat.ms.slice().sort((a, b) => a - b); return m.length ? `${m[m.length >> 1]}ms（最大${m[m.length - 1]}）・再送${stat.again}` : '−'; },
    /** 入る側：作った側へつなぐ。もうつないでいれば何もしない */
    connect() {
      if (shut || (cur && !cur.gone)) return null;
      const id = newId(), c = cur = makeConn(id, `in/${id}`, `out/${id}`);
      clearInterval(pulse); pulse = setInterval(() => { if (c.gone) return clearInterval(pulse); c.send({ t: 'ping' }); }, PULSE); // 作った側に、今いることを知らせる（返事が来るまで）
      c.on('data', () => clearInterval(pulse));
      listen(`out/${id}`, id);
      return c;
    },
    /** スマホで離れていたあと、聞き直す */
    again() { if (shut) return; if (host) listen('in', ''); else if (cur && !cur.gone) listen(`out/${cur.id}`, cur.id); },
    close() {
      shut = true; clearInterval(pulse); clearTimeout(retry); removeEventListener('pagehide', bye);
      for (const c of [...conns.values()]) c.close();
      const s = es; es = null; if (s) s.close(); if (host) setTimeout(() => fetch(`${base}.json?print=silent`, { method: 'DELETE' }).catch(() => {}), 5000);
    },
  };
}
