// 演出・効果音・BGM（The Midnight Club）。ゲームの処理には触れず、描画の前後の盤面を比べて演出だけを足す。
//   controls()：ヘッダーに置く「演出／効果音／Jazz／音量」のボタン
//   paint(game, playing)：render のたびに呼ぶ。前回からの変化（山札の増減・場・除外・ロック・誘発・勝敗）に演出を付ける
// 演出は「視差効果を減らす」設定のときは出さない。音は最初のクリックで有効になる（ブラウザの自動再生の制限のため）。
import { viewer } from './recap.js';
import { makeCue } from './cues.js';
var gold = "#ffdb88";
var blue = "#83deff";
var red = "#ff765b";
var purple = "#dea4ff";
var previous;
var audio;
var beatTimer;
var beat = 0;
var options = { motion: true, sound: true, jazz: false };
var allowed = () => options.motion && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
function controls() {
  return Object.entries({ motion: "✦ 演出", sound: "効果音", jazz: "♫ Jazz" }).map(([key, name]) => `<button type="button" data-fx="${key}" aria-pressed="${options[key]}">${name} ${options[key] ? "ON" : "OFF"}</button>`).join("") + `<input id="musicVolume" type="range" min="0" max="100" value="${musicLevel}" aria-label="BGM音量" title="BGM音量" style="width:72px;accent-color:var(--gold)">`;
}
function unlock() {
  if (!window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === "suspended") audio.resume().catch(() => {
  });
}
function note(hz, volume, length, delay = 0, wave = "sine", end = hz) {
  if (!audio || document.hidden) return;
  const at = audio.currentTime + delay, gain = audio.createGain();
  const tone = audio.createOscillator();
  tone.type = wave;
  tone.frequency.setValueAtTime(hz, at);
  tone.frequency.exponentialRampToValueAtTime(end, at + length);
  gain.gain.setValueAtTime(1e-4, at);
  gain.gain.linearRampToValueAtTime(volume, at + 6e-3);
  gain.gain.exponentialRampToValueAtTime(1e-4, at + length);
  tone.connect(gain).connect(audio.destination);
  tone.start(at);
  tone.stop(at + length);
}
var playCue = makeCue(note);
// 反射・誘発・守り（と誘発の予告）の音。効果音OFFと、別のタブを見ているときは鳴らさない
export function reactionSE(kind) {
  if (audio && options.sound && !document.hidden) playCue(kind, audio.currentTime);
}
var lastSlide = -1;
function rustle(longSlide = false) {
  if (!audio || !options.sound || document.hidden) return;
  const now = audio.currentTime;
  if (now - lastSlide < 0.095) return;
  lastSlide = now;
  const duration = (longSlide ? 0.235 : 0.155) + Math.random() * 0.025;
  const buffer = audio.createBuffer(1, Math.round(audio.sampleRate * duration), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const t = i / samples.length;
    const face = Math.sin(Math.PI * t) ** 2;
    const edge = Math.exp(-(((t - 0.76) / 0.085) ** 2));
    const grain = 1 + 0.12 * Math.sin(85 * t + 12 * t * t);
    samples[i] = (Math.random() - 0.5) * (0.64 * face + 0.36 * edge) * grain;
  }
  const src = audio.createBufferSource();
  src.buffer = buffer;
  const filter = audio.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = 0.72;
  filter.frequency.setValueAtTime(720 + Math.random() * 110, now);
  filter.frequency.linearRampToValueAtTime(1360, now + duration * 0.65);
  filter.frequency.linearRampToValueAtTime(560, now + duration);
  const volume = audio.createGain();
  volume.gain.value = 0.052;
  src.connect(filter).connect(volume).connect(audio.destination);
  src.start(now);
}
let musicBus, nextBar, musicLevel=28;
try { musicLevel=Number(localStorage.getItem('clubMusicVolume')??28); } catch {}
const pulse=60/68;
// Bass, second bass note, piano voicing, melody (swing beat, pitch).
const score=[
  [38,45,[53,60,64,69],[[1.64,69],[2,72],[3.64,76]]],
  [35,42,[53,57,62,65],[[0,74],[2.64,69]]],
  [40,46,[55,58,62,65],[[1,67],[1.64,69],[2,70]]],
  [33,40,[55,58,61,64],[[0,69],[3,64]]],
  [38,41,[53,57,60,64],[[0,65],[2.64,64],[3,62]]],
  [36,43,[52,58,62,67],[]],
  [41,36,[52,57,60,67],[[.64,72],[1,69],[2.64,67]]],
  [34,41,[50,56,60,65],[[0,65],[3.64,68]]],
  [39,46,[55,58,62,65],[[0,67],[2,70],[2.64,74]]],
  [44,39,[54,58,60,65],[[0,72],[1.64,70],[2,68]]],
  [38,45,[53,60,64,69],[[0,69],[3,65]]],
  [43,38,[53,57,59,64],[]],
  [40,46,[55,58,62,65],[[.64,67],[1,70],[2.64,74]]],
  [33,40,[55,58,61,65],[[0,73],[1.64,70],[2,69]]],
  [38,45,[53,57,59,64],[[0,65],[1.64,64],[2,62]]],
  [33,37,[52,55,61,65],[]]
];
function voice(midi,time,duration,level,bass=false){
  const hz=440*2**((midi-69)/12);
  const partials=bass?[1,.55,.18,.09]:[1,.055];
  partials.forEach((weight,i)=>{
    const osc=audio.createOscillator(), env=audio.createGain();
    const pitch=hz*(i+1)*(1+i*i*.00035);
    const until=time+duration/(1+i*.65);
    osc.frequency.setValueAtTime(pitch*(bass?1.025:1),time);
    osc.frequency.exponentialRampToValueAtTime(pitch,time+.055);
    env.gain.setValueAtTime(.000001,time);
    env.gain.linearRampToValueAtTime(level*weight,time+(bass?.014:.052));
    env.gain.exponentialRampToValueAtTime(level*weight*.32,time+.18);
    env.gain.exponentialRampToValueAtTime(.000001,until);
    osc.connect(env).connect(musicBus);
    osc.start(time);osc.stop(until);
  });
}
function scheduleMusic(){
  if(nextBar<audio.currentTime)nextBar=audio.currentTime+.05;
  if(nextBar>audio.currentTime+.25)return;
  const [root,fifth,chord,melody]=score[beat%score.length];
  const secondPass=Math.floor(beat/16)%2;
  voice(root,nextBar,1.65,.134,true);
  voice(fifth,nextBar+2*pulse,1.28,.085,true);
  const offset=[.06,.64,.04,.1][beat%4];
  chord.forEach((pitch,i)=>voice(pitch,nextBar+offset*pulse+i*.018,2.9,.039));
  if(beat%3===0)chord.slice(1).forEach((n,i)=>voice(n,nextBar+2.64*pulse+i*.012,1.3,.021));
  if(!secondPass||beat%4!==1)melody.forEach(([pos,n],i)=>{
    voice(n-12,nextBar+pos*pulse+.035,1.85,i?.035:.046);
  });
  nextBar+=4*pulse;
  beat++;
}
function updateMusic(){
  clearInterval(beatTimer);
  if(musicBus){
    const old=musicBus;
    old.gain.setTargetAtTime(0,audio.currentTime,.045);
    setTimeout(()=>old.disconnect(),350);
    musicBus=null;
  }
  if(!options.jazz||document.hidden||!audio)return;
  musicBus=audio.createGain();
  musicBus.gain.value=0;
  musicBus.gain.setTargetAtTime(musicLevel/100,audio.currentTime,.1);
  const warmth=audio.createBiquadFilter();
  warmth.type='lowpass';
  warmth.frequency.value=470;
  warmth.Q.value=.5;
  musicBus.connect(warmth).connect(audio.destination);
  nextBar=audio.currentTime+.055;
  scheduleMusic();
  beatTimer=setInterval(scheduleMusic,90);
}
document.addEventListener('visibilitychange',updateMusic);
document.addEventListener('input',event=>{
  if(event.target.id!=='musicVolume')return;
  musicLevel=Number(event.target.value);
  musicBus?.gain.setTargetAtTime(musicLevel/100,audio.currentTime,.035);
  try {localStorage.setItem('clubMusicVolume',String(musicLevel))}catch{}
});
function animate(node, frames, duration = 500, delay = 0) {
  if (!allowed() || !node?.animate) return;
  return node.animate(frames, { duration, delay, easing: "cubic-bezier(.2,.68,.28,1)", fill: "backwards" });
}
function floatAt(node, color, frames, duration, text = "", banner = false) {
  if (!allowed() || !node) return;
  const box = node.getBoundingClientRect();
  const el = document.createElement("span");
  el.className = "clubFx " + (banner ? "cinema" : text ? "score" : "ember");
  el.style.left = box.left + box.width / 2 + "px";
  el.style.top = box.top + box.height / 2 + "px";
  el.style.color = color;
  el.textContent = text;
  el.setAttribute("aria-hidden", "true");
  document.body.append(el);
  const effect2 = animate(el, frames, duration);
  if (effect2) effect2.onfinish = effect2.oncancel = () => el.remove();
  else el.remove();
  return el;
}
function burst(node, color, count = 16, inward = false) {
  if (!allowed() || !node) return;
  for (let i = 0; i < count; i++) {
    const angle = i * 360 / count;
    const path = [
      { transform: `rotate(${angle}deg) translateX(6px)`, opacity: 1 },
      { transform: `rotate(${angle}deg) translateX(${45 + Math.random() * 100}px) scale(.25)`, opacity: 0 }
    ];
    floatAt(node, color, inward ? path.reverse() : path, 370 + Math.random() * 440);
  }
}
// ターンの切り替わり。出ている間は、BOTの行動と次のカットインを待たせる（turnWait が残り時間）
var TURN_MS = 1500, turnUntil = 0;
export const turnWait = () => Math.max(0, turnUntil - performance.now());
// 自分の番は明るい金で左から、相手の番は暗い紺で右から入る（2人で遊ぶときとBOT同士は、P1が金・P2が紺）
function turnCut(node, name, turn, mine) {
  const el = floatAt(node, "", [
    { transform: `translate(calc(-50% ${mine ? "-" : "+"} 110px),-50%)`, opacity: 0 },
    { transform: "translate(-50%,-50%)", opacity: 1, offset: 0.13 },
    { transform: "translate(-50%,-50%)", opacity: 1, offset: 0.86 },
    { transform: `translate(calc(-50% ${mine ? "+" : "-"} 70px),-50%)`, opacity: 0 }
  ], TURN_MS, name, true);
  if (!el) return;
  el.classList.add("turncut", mine ? "mine" : "theirs");
  const sub = document.createElement("small"); sub.textContent = "TURN " + turn; el.append(sub);
}
// 切り替わりの表示を出す。反射でターンが終わったときは、反射のカットインのあとに recap.js がもう一度呼ぶ
export function turnAgain(game) {
  const board = document.querySelector(".board");
  if (!board || !game || game.winner != null) return;
  turnUntil = allowed() ? performance.now() + TURN_MS : 0;
  const me = game.net ? 0 : viewer(game);
  turnCut(board.querySelector(".actions") || board, me < 0 ? "PLAYER " + (game.cur + 1) + " のターン" : game.cur === me ? "あなたのターン" : "相手のターン", game.turn, me < 0 ? !game.cur : game.cur === me);
}
function callout(node, text, color, banner = false) {
  floatAt(node, color, [
    { transform: "translate(-50%,-45%) scale(.6)", opacity: 0 },
    { transform: "translate(-50%,-75%) scale(1.08)", opacity: 1, offset: 0.22 },
    { transform: "translate(-50%,-85%)", opacity: 1, offset: 0.72 },
    { transform: "translate(-50%,-145%)", opacity: 0 }
  ], banner ? 930 : 720, text, banner);
}
document.addEventListener("click", (event) => {
  const button = event.target.closest("button:enabled");
  if (!button) return;
  const key = button.dataset.fx;
  if (key) {
    options[key] = !options[key];
    button.setAttribute("aria-pressed", String(options[key]));
    button.textContent = button.textContent.replace(/ON$|OFF$/, options[key] ? "ON" : "OFF");
    if (key === "jazz") {
      if(options.jazz)unlock();
      updateMusic();
    }
    if (key === "motion") burst(button, gold);
    if (key === "sound") {
      unlock();
      rustle(true);
    }
    return;
  }
  if (options.sound) unlock();
  if (["play", "pick", "unpick", "trigY", "verb", "cnt"].includes(button.dataset.a)) {
    burst(button, gold);
    rustle();
  }
}, true);
function snapshot(p) {
  return {
    deck: new Set(p.deck.map((c) => c.uid)),
    field: p.field.length,
    exile: p.exile.length,
    locks: p.field.map((f) => !!f.lock),
    hand: new Set(p.hand.map((c) => c.uid))
  };
}
function paint(game, playing) {
  const old = previous;
  const board = document.querySelector(".board");
  previous = playing && game && board ? { game, refl: game.reflN || 0, players: game.ps.map(snapshot), turn: game.turn, winner: game.winner, pending: game.pending } : null;
  if (!previous) return;
  if (old?.game !== game) {
    board.querySelectorAll(".hand .card").forEach((card, i) => animate(card, [
      { opacity: 0, transform: "translate(85px,-24px) rotate(20deg) scale(.7)" },
      { opacity: 1, transform: "none" }
    ], 390, i * 58));
    rustle();
    return;
  }
  const sides = [board.querySelector(".side:not(.top)"), board.querySelector(".side.top")];
  if (!sides.every(Boolean)) return;
  const trigger2 = game.pending?.kind === "trigger" && game.pending !== old.pending;
  if (old.turn !== game.turn && !trigger2 && game.winner == null) {
    turnAgain(game);
    rustle(true);
  }
  game.ps.forEach((p, i) => {
    const side = sides[i], before = old.players[i], after = previous.players[i];
    const life = side.querySelector(".life strong");
    const delta = after.deck.size - before.deck.size;
    const draws = p.hand.filter((c) => before.deck.has(c.uid)).length;
    if (delta) {
      const hit = delta < 0 && !draws, color = hit ? red : blue;
      callout(life, (hit ? "山札 " : delta > 0 ? "回復 +" : "ドロー ") + delta, color);
      animate(life, [{ color, transform: "scale(1.48)" }, { transform: "scale(1)" }]);
      if (hit) {
        rustle(true);
        burst(life, red, 24);
        animate(side, [0, -5, 4, -3, 2, 0].map((x) => ({ transform: "translateX(" + x + "px)" })), 270);
      } else if (delta > 0) {
        burst(life, blue, 25, true);
        rustle(true);
      }
    }
    if (draws) {
      rustle();
      animate([...side.querySelectorAll(".hand .card")].pop(), [{ transform: "translateX(-80px) rotate(-15deg)", opacity: 0.15 }, { transform: "none" }]);
    }
    if (after.field > before.field) {
      const card = [...side.querySelectorAll(".public .zone:first-child .card")].pop();
      burst(card, card?.style.getPropertyValue("--suit") || gold);
      animate(card, [{ transform: "translateY(28px) scale(.8)" }, { transform: "scale(1.06)" }, { transform: "none" }]);
      animate(side.querySelector(".resources"), [{ filter: "brightness(3)" }, { filter: "none" }], 700);
    }
    if (after.exile > before.exile) {
      const target = side.querySelector('[data-a="exile"]');
      burst(target, purple, 10, true);
      animate(target, [{ boxShadow: "0 0 28px 12px #b476e0", filter: "blur(2px)" }, { boxShadow: "none", filter: "none" }], 540);
    }
    if (after.locks.some((locked, k) => locked && !before.locks[k])) {
      callout(side.querySelector(".public .zone"), "⛓ LOCK ⛓", purple);
      animate(side.querySelector(".card.locked"), [{ transform: "rotate(-7deg)" }, { transform: "rotate(5deg)" }, { transform: "none" }]);
    }
  });
  if (trigger2) {
    animate(board, [{ filter: "brightness(.3)" }, { filter: "brightness(1)" }], 850);
    callout(board, "♦ TRIGGER ♦", gold, true);
    burst(board, gold, 28);
    reactionSE("prompt");
  }
  if (previous.refl > old.refl) {
    animate(board, [{ filter: "brightness(1.8)" }, { filter: "brightness(1)" }], 600);
    callout(board, "♦ REFLECT ♦", gold, true);
    burst(board, gold, 34);
    // 反射の音は、カットインに合わせて recap.js から鳴らす
  }
  if (game.winner != null && old.winner == null) {
    const win = game.winner;
    const loss = win >= 0 && game.ps[win].ctl === "bot" && game.ps[1 - win].ctl !== "bot";
    const result = win < 0 ? "DRAW" : loss ? "DEFEAT" : "P" + (win + 1) + "  VICTORY";
    animate(board, [{ filter: "grayscale(1)" }, { filter: "none" }], 1450);
    burst(board, loss ? red : gold, 60);
    callout(board, result, loss ? red : gold, true);
    if (options.sound) (loss ? [293, 220, 146] : [293, 370, 440, 587]).forEach((n, i) => note(n, 0.0045, 0.6, i * 0.13));
  }
}

export { controls, paint };
