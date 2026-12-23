/* ============================================================
   sound.js — 聲音：全部用 Web Audio 現場合成，不用音檔（做法參考 sand-beach 的 sound.js）
   一直響的：風（跟速度走）、滑沙（貼地才有）、沙暴、配樂墊底。一次性的：撿光、門的鐘聲、落地、疾走…
   瀏覽器要使用者按過一次才肯出聲。殘響、噪音要算 0.2 秒，載入時先備好（prepare），第一次按鍵只要放行（unlock），按下「啟程」才不會頓一下。
   ============================================================ */
(function () {
'use strict';
const KEY = 'zhuri.mute', VOL = 0.62;
let ac = null, master, wet, dry, broken = false, muted = false, allowed = false, noiseBuf, meter = null;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* 不能存就算了 */ }
const played = {}, L = {};
const hz = n => 440 * Math.pow(2, (n - 69) / 12);

function noise() {
  if (noiseBuf) return noiseBuf;
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate); const d = noiseBuf.getChannelData(0); let s = 7;
  for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1; }
  return noiseBuf;
}
/* 大空間的殘響：一段慢慢變暗的噪音 */
function impulse(sec) {
  const n = ac.sampleRate * sec, b = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { const t = i / n, k = .55 - .5 * t; lp += ((Math.random() * 2 - 1) - lp) * k; d[i] = lp * Math.pow(1 - t, 2.6) * (i < 900 ? i / 900 : 1); } }
  return b;
}
const G = (v, to) => { const g = ac.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
const filt = (type, f, q) => { const x = ac.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q || .7; return x; };
function loop(type, f, q, send) {
  const s = ac.createBufferSource(); s.buffer = noise(); s.loop = true; const x = filt(type, f, q), g = G(0, dry); s.connect(x); x.connect(g); if (send) g.connect(G(send, wet)); s.start(0, Math.random() * 3); return { f: x.frequency, g: g.gain, q: x.Q };
}
function tone(t, o) {
  const s = ac.createOscillator(), g = G(0, dry); s.type = o.wave || 'sine'; s.frequency.setValueAtTime(o.f, t); if (o.f1) s.frequency.exponentialRampToValueAtTime(o.f1, t + (o.slide || o.d));
  if (o.det) s.detune.value = o.det;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.g, t + (o.a || .005)); g.gain.exponentialRampToValueAtTime(0.0001, t + (o.a || .005) + o.d);
  s.connect(g); if (o.wet) g.connect(G(o.wet, wet)); s.start(t); s.stop(t + (o.a || .005) + o.d + .05);
}
function burst(t, o) {
  const s = ac.createBufferSource(), x = filt(o.type || 'bandpass', o.f, o.q), g = G(0, dry); s.buffer = noise(); s.loop = true; if (o.f1) { x.frequency.setValueAtTime(o.f, t); x.frequency.exponentialRampToValueAtTime(o.f1, t + o.a + o.d); }
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.g, t + o.a); g.gain.exponentialRampToValueAtTime(0.0001, t + o.a + o.d);
  s.connect(x); x.connect(g); if (o.wet) g.connect(G(o.wet, wet)); s.start(t, Math.random() * 3); s.stop(t + o.a + o.d + .05);
}
/* 撥弦（Karplus-Strong）：先算成一段聲音存起來 */
const plucks = {};
function pluck(t, n, vol, w) {
  if (!plucks[n]) {
    const f = hz(n), sr = ac.sampleRate, N = Math.round(sr / f), len = Math.floor(sr * 3.2), b = ac.createBuffer(1, len, sr), d = b.getChannelData(0), ring = new Float32Array(N); let lp = 0;
    for (let i = 0; i < N; i++) { lp += ((Math.random() * 2 - 1) - lp) * .45; ring[i] = lp; }
    for (let i = 0, p = 0; i < len; i++) { const q = (p + 1) % N; d[i] = ring[p]; ring[p] = (ring[p] * .5 + ring[q] * .5) * .9965; p = q; }
    plucks[n] = b;
  }
  const s = ac.createBufferSource(), g = G(vol, dry); s.buffer = plucks[n]; s.connect(g); g.connect(G(w || .8, wet)); s.start(t);
}
/* 沙漠調式：D 弗里吉亞屬音階一帶，撿光從這裡往上走 */
const SCALE = [62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86, 89];
const VOICES = {
  orb(t, o) { const k = Math.min((o && o.chain || 1) - 1, SCALE.length - 1), f = hz(SCALE[k] + 12); tone(t, { f, g: .085, d: .55, wet: .9 }); tone(t, { f: f * 2.003, g: .030, d: .32, wet: .7 }); tone(t, { f: f * 3.01, g: .012, d: .16, wet: .5 }); },
  gate(t) {
    // 低沉的大鐘：不成整數倍的泛音
    for (const [r, g, d] of [[1, .30, 6.5], [2.01, .16, 5], [2.74, .10, 4], [3.76, .07, 3], [5.4, .045, 2], [6.9, .02, 1.2]]) tone(t, { f: 73.4 * r, g, d, a: .006, wet: 1, det: (Math.random() - .5) * 8 });
    tone(t, { f: 46, f1: 34, g: .38, d: 1.6, a: .004 }); burst(t, { f: 2400, f1: 500, q: .5, g: .05, a: .02, d: 1.4, wet: 1 });
    [62, 69, 74, 77].forEach((n, i) => pluck(t + .16 + i * .10, n, .16, 1));
  },
  perfect(t, o) { const c = Math.min(o && o.combo || 1, 5); [69, 74, 77 + c].forEach((n, i) => tone(t + i * .05, { f: hz(n + 5), g: .06, d: .7, wet: .9, wave: 'triangle' })); burst(t, { f: 900, f1: 3800, q: .6, g: .10, a: .05, d: .45, wet: .4 }); },
  land(t, o) { const h = o && o.hard || .3; tone(t, { f: 92, f1: 38, g: .12 + .34 * h, d: .22 }); burst(t, { type: 'lowpass', f: 1500, f1: 320, q: .4, g: .12 + .30 * h, a: .006, d: .34 }); },
  jump(t) { burst(t, { f: 700, f1: 2100, q: .5, g: .07, a: .05, d: .32 }); },
  hit(t) { tone(t, { f: 130, f1: 44, g: .5, d: .35 }); burst(t, { type: 'lowpass', f: 1900, f1: 200, q: .6, g: .4, a: .003, d: .45, wet: .6 }); },
  dash(t) { burst(t, { f: 320, f1: 4200, q: .7, g: .26, a: .22, d: 1.1, wet: .7 }); [50, 57, 62, 69].forEach((n, i) => tone(t + i * .02, { f: hz(n), f1: hz(n + 12), slide: .5, g: .06, d: 1.3, a: .05, wave: 'sawtooth', wet: .8 })); },
  full(t) { [81, 86].forEach((n, i) => tone(t + i * .09, { f: hz(n), g: .05, d: .8, wet: 1 })); },
  splash(t, o) { const p = Math.min(1, (o && o.pow || 10) / 17); burst(t, { type: 'lowpass', f: 900, f1: 130, q: .5, g: .30 * p, a: .05, d: 1.3, wet: .6 }); tone(t, { f: 60, f1: 30, g: .25 * p, d: .8 }); },
  manta(t) { tone(t, { f: 146, f1: 98, slide: 1.6, g: .10, d: 2.4, a: .35, wet: 1.2 }); tone(t + .1, { f: 293, f1: 220, slide: 1.4, g: .045, d: 2.0, a: .3, wet: 1.2 }); },
  arrive(t) { VOICES.gate(t); [50, 57, 62, 66, 69, 74, 78, 81].forEach((n, i) => { tone(t + .3 + i * .16, { f: hz(n), g: .075, d: 6, a: .5, wet: 1.1, wave: 'triangle' }); pluck(t + 1.4 + i * .22, n + 12, .13, 1); }); },
  night(t) { [50, 57, 60, 65].forEach((n, i) => tone(t + i * .5, { f: hz(n), g: .07, d: 7, a: 1.4, wet: 1.2 })); pluck(t + 2.6, 74, .12, 1); pluck(t + 3.6, 69, .10, 1); pluck(t + 5.0, 62, .10, 1); },
  start(t) { [50, 62, 69, 74].forEach((n, i) => pluck(t + i * .12, n, .2, 1)); burst(t, { f: 400, f1: 1500, q: .5, g: .10, a: .5, d: 1.4, wet: .5 }); },
  click(t) { pluck(t, 74, .10, .5); },
  photo(t) { burst(t, { type: 'highpass', f: 2600, g: .16, a: .002, d: .03 }); burst(t + .09, { type: 'highpass', f: 1800, g: .14, a: .002, d: .05 }); },
};

/* ---------- 配樂：兩把低音弦＋一層會呼吸的和弦墊＋零星的撥弦 ---------- */
const CHORDS = [[38, 50, 57, 62, 65], [34, 53, 58, 62, 65], [36, 52, 55, 60, 67], [33, 52, 57, 61, 64], [38, 50, 57, 62, 69], [31, 50, 55, 58, 62], [34, 50, 58, 62, 65], [33, 49, 57, 61, 67]];
let pads = [], padF, padG, music, next = 0, bar = 0;
function startMusic() {
  music = G(.0, dry); const mw = G(.75, wet); music.connect(mw); padF = filt('lowpass', 420, .8); padG = G(.9, music); padF.connect(padG);
  for (let i = 0; i < 5; i++) { const g = G(i === 0 ? .15 : .042, padF), os = []; for (const d of [-7, 6]) { const o = ac.createOscillator(); o.type = i === 0 ? 'triangle' : 'sawtooth'; o.detune.value = d + i; o.frequency.value = hz(CHORDS[0][i]); o.connect(g); o.start(); os.push(o); } pads.push(os); }
  const lfo = ac.createOscillator(), lg = G(130, padF.frequency); lfo.frequency.value = .07; lfo.connect(lg); lfo.start();
  music.gain.setTargetAtTime(.55, ac.currentTime, 3); next = ac.currentTime + .2;
}
function schedule(mood) {                               // mood：energy 0～1、tense 0～1
  if (!music) return; const now = ac.currentTime, BAR = 7.2;
  if (now > next - .4) {
    const c = CHORDS[bar % CHORDS.length]; pads.forEach((os, i) => os.forEach(o => o.frequency.setTargetAtTime(hz(c[i]), next, .55)));
    const beats = mood.energy > .5 ? 8 : mood.energy > .2 ? 5 : 3;
    for (let k = 0; k < beats; k++) { if (Math.random() < .28) continue; const n = c[1 + Math.floor(Math.random() * 4)] + (Math.random() < .45 ? 12 : 0); pluck(next + (k + (Math.random() < .3 ? .5 : 0)) * BAR / beats, n, (.05 + .05 * Math.random()) * (1 - mood.tense * .6), 1); }
    if (mood.energy > .45) for (let k = 0; k < 4; k++) { const t = next + k * BAR / 4; tone(t, { f: 62, f1: 40, g: .10 * mood.energy, d: .4 }); if (k % 2) burst(t + BAR / 8, { f: 3600, q: 1.2, g: .012, a: .004, d: .09, wet: .6 }); }
    bar++; next += BAR;
  }
  padF.frequency.setTargetAtTime(300 + 900 * mood.energy + 200 * (1 - mood.tense), now, 2);
}

function unlock() { allowed = true; prepare(); if (ac && ac.state !== 'running') ac.resume(); }      // iPhone 接完電話是 interrupted，不是 suspended
function prepare() {
  if (ac || broken) return;
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = G(muted ? 0 : VOL); const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; master.connect(comp); comp.connect(ac.destination);
    dry = G(1, master); wet = G(1); const cv = ac.createConvolver(); cv.buffer = impulse(4.2); wet.connect(cv); cv.connect(G(.62, master));
    L.wind = loop('bandpass', 420, .55, .12); L.high = loop('bandpass', 2300, 1.4, .1); L.sand = loop('bandpass', 3100, .5); L.low = loop('lowpass', 420, .4); L.storm = loop('lowpass', 520, .6, .25); L.howl = loop('bandpass', 640, 9, .5);
    startMusic();
  } catch (e) { broken = true; ac = null; }
}
const Sound = window.Sound = {
  prepare, unlock,
  play(name, o) { played[name] = (played[name] || 0) + 1; if (!ac || !allowed || !VOICES[name]) return; try { VOICES[name](ac.currentTime + .005, o); } catch (e) { /* 一個聲音壞掉不影響玩 */ } },
  /* 每幀：現在多快、有沒有貼地、轉多大、沙暴多大、安靜多少（暫停、拍照） */
  update(s) {
    if (!ac || ac.state !== 'running') return; const t = ac.currentTime, v = Math.min(s.speed / 60, 1.2), q = s.quiet ? .12 : 1, set = (p, x, k) => p.setTargetAtTime(x, t, k || .12);
    const gu = .8 + .2 * Math.sin(t * .9) + .15 * Math.sin(t * 2.3 + 1);
    set(L.wind.f, 260 + 720 * v * gu); set(L.wind.g, (.05 + .30 * v * v) * gu * q * (s.ground ? 1 : .72)); set(L.high.f, 1500 + 2100 * v * gu); set(L.high.g, .055 * v * v * q);
    set(L.sand.f, 2100 + 2600 * v); set(L.sand.g, (s.ground ? (.018 + .15 * v + .13 * Math.abs(s.steer) * v) : 0) * q, s.ground ? .05 : .09); set(L.low.g, (s.ground ? .16 * v + (s.press ? .10 * v : 0) : 0) * q, .07);
    set(L.storm.g, .42 * s.storm * gu * q, .4); set(L.howl.f, 420 + 330 * Math.sin(t * .37) + 160 * Math.sin(t * 1.1)); set(L.howl.g, (.02 + .30 * s.storm) * gu * q, .4);
    schedule(s.mood || { energy: 0, tense: 0 });
  },
  get muted() { return muted; },
  setMuted(m) { muted = !!m; try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) { /* 不能存就算了 */ } if (master) master.gain.setTargetAtTime(muted ? 0 : VOL, ac.currentTime, .05); },
  suspend(on) { if (ac) { if (on) ac.suspend(); else ac.resume(); } },
  /* 給測試用 */
  get played() { return played; }, get state() { return ac ? ac.state : broken ? 'broken' : 'off'; }, get level() { return master ? master.gain.value : 0; },
  /* 現在實際送出去的聲音有多大（均方根） */
  rms() { if (!ac) return 0; if (!meter) { meter = ac.createAnalyser(); meter.fftSize = 8192; master.connect(meter); } const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); let s = 0; for (const x of d) s += x * x; return Math.sqrt(s / d.length); },
};
})();
