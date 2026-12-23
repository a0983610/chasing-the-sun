/* ============================================================
   main.js — 把規則、畫面、聲音、介面接起來：載入、標題、滑行、暫停、拍照、兩種結局
   測試和截圖用 window.__game：直接跳到某個時刻、自動駕駛、鎖解析度、手動一格一格走（見 e2e測試.md）。
   ============================================================ */
(function () {
'use strict';
const T = THREE, G = window.G, U = G.U, R = window.Rules, W = window.World;
const { sin, cos, abs, min, max, hypot, PI, atan2, exp } = Math;
const $ = id => document.getElementById(id);
const canvas = $('view'), V3 = T.Vector3;
let renderer, scene, camera, wd, w, mode = 'loading', prevMode = 'title', H;

/* ---------- 載入 ---------- */
const load = { bake: 0, mesh: 0, rest: 0 };
function progress(k, v) { load[k] = v; const t = load.bake * .3 + load.mesh * .5 + load.rest * .2; $('bar').setAttribute('stroke-dasharray', (t * 100).toFixed(1) + ' 100'); $('core').setAttribute('r', 6 + 16 * t); $('loadText').textContent = load.bake < 1 ? '風正在堆起沙丘' : load.mesh < 1 ? '沙底下的石頭正在醒來' : '太陽快要下山了'; }
const nap = () => new Promise(r => setTimeout(r));

async function boot() {
  const t0 = performance.now();
  renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
  if (!renderer.getContext().getExtension('EXT_color_buffer_float')) throw new Error('這張顯示卡不支援浮點畫布');
  renderer.setPixelRatio(1); renderer.toneMapping = T.NoToneMapping; renderer.outputColorSpace = T.LinearSRGBColorSpace; renderer.info.autoReset = false;
  G.probe(renderer);
  scene = new T.Scene(); camera = new T.PerspectiveCamera(58, 1, .25, 16000);
  const meshes = G.meshAll(['colossus', 'torso', 'head', 'arm', 'leg', 'gate0', 'gate1', 'hand', 'column', 'fallen', 'broken', 'gateFar', 'seg', 'inner', 'board', 'rubble', 'segFar'], v => progress('mesh', v));
  await nap(); await G.Terrain.bake(renderer, v => progress('bake', v)); H = G.Terrain.height;
  wd = W.make(H, pick());
  const geos = await meshes;
  G.buildShadows(renderer, scene); G.Terrain.build(scene); G.buildSky(scene); await nap(); progress('rest', .2);
  G.Rider.build(scene, geos); G.Ruins.build(scene, geos, wd); G.Fx.build(renderer, scene, wd); G.buildPost(renderer); progress('rest', .4); await nap(); Sound.prepare(); await nap();
  resize(); toTitle(true);
  // 先把每種材質都編好再開場，玩到一半才不會頓一下
  scene.traverse(o => { if (o.isMesh) { o.userData.fc = o.frustumCulled; o.userData.vi = o.visible; o.frustumCulled = false; o.visible = true; } });
  if (renderer.compileAsync) await renderer.compileAsync(scene, camera); progress('rest', .8); await nap();
  frame(1 / 60); scene.traverse(o => { if (o.isMesh) { o.frustumCulled = o.userData.fc; o.visible = o.userData.vi; } });
  U.uStorm.value = .5; G.Fx.stormMesh.visible = true; frame(1 / 60); U.uStorm.value = 0; progress('rest', 1);
  API.bootMs = performance.now() - t0; API.ready = window.ready = true;
  $('loading').classList.remove('on'); last = performance.now(); requestAnimationFrame(loop);
}

/* ---------- 視窗大小與自動解析度 ---------- */
/* 畫布幾個像素。手機螢幕很密，照 CSS 的大小畫會糊；超過兩倍看不出差別，只會變慢 */
const dense = () => G.touch ? min(devicePixelRatio || 1, 2) : 1, size = () => [Math.round(innerWidth * dense()), Math.round(innerHeight * dense())];
const guess = () => { const [a, b] = size(); return Math.round(G.clamp((G.touch ? .5 : .68) * Math.sqrt(2073600 / (a * b)), .5, 1) * 50) / 50; };      // UHD 770 在 1080p 大約撐得住 0.68（見 開發筆記 D015）；手機先保守一點，撐得住會自己升
const auto = { scale: guess(), lo: G.touch ? .4 : .5, hi: 1, lock: false, gpu: 0, dt: 16.7, wait: 1.5, good: 0, cap: 1 };
function resize() {
  const [a, b] = size(); renderer.setSize(a, b, false); camera.aspect = a / b;
  camera.zoom = a < b ? Math.pow(a / b, .55) : 1;            // 直的畫面：上下看多一點，左右才不會窄到看不見下一座沙丘
  camera.updateProjectionMatrix(); G.post.resize(a, b, auto.scale);
}
/* 顯卡實際花多久：有計時擴充就用，沒有就看每幀間隔 */
let tq = null, tExt = G.touch ? false : null, tBusy = [];         // 計時的目標毫秒數是照電腦調的，手機看每幀間隔就好
function gpuBegin() { const gl = renderer.getContext(); if (tExt === null) tExt = gl.getExtension('EXT_disjoint_timer_query_webgl2') || false; if (!tExt || tBusy.length > 3) return; tq = gl.createQuery(); gl.beginQuery(tExt.TIME_ELAPSED_EXT, tq); }
function gpuEnd() {
  const gl = renderer.getContext(); if (tq) { gl.endQuery(tExt.TIME_ELAPSED_EXT); tBusy.push(tq); tq = null; }
  while (tBusy.length && gl.getQueryParameter(tBusy[0], gl.QUERY_RESULT_AVAILABLE)) { const q = tBusy.shift(), ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q); if (!gl.getParameter(tExt.GPU_DISJOINT_EXT) && ms < 200) auto.gpu += (ms - auto.gpu) * .06; }
}
function autoScale(dt) {
  if (auto.lock || mode === 'photo') return;
  auto.dt += (min(dt * 1000, 34) - auto.dt) * .04; auto.wait -= dt; if (auto.wait > 0) return;
  let s = auto.scale;
  if (tExt && auto.gpu) {
    // 花費＝固定的一份＋跟像素數成正比的一份，直接算出該用多少，不用上上下下試。目標 12.2 毫秒，瀏覽器自己合成畫面還要一點
    const want = s * Math.sqrt((12.2 - 3.5) / max(auto.gpu - 3.5, 1)); if (want < s - .02) s = max(want, s * .85); else if (want > s + .04) s += min((want - s) * .6, .08);
  } else if (auto.dt > 19.5) { s *= G.touch ? G.clamp(17 / auto.dt, .8, .93) : .93; auto.good = 0; auto.cap = auto.scale - .03; } else if (auto.dt < 17.4 && ++auto.good > 240) { s = min(s + .03, auto.cap); auto.good = 0; }
  s = Math.round(G.clamp(s, auto.lo, auto.hi) * 50) / 50;
  if (abs(s - auto.scale) > .015) { auto.gpu *= (3.5 + (auto.gpu - 3.5) * s * s / (auto.scale * auto.scale)) / max(auto.gpu, .1); auto.scale = s; auto.wait = 1; G.post.resize(...size(), s); }
}

/* ---------- 輸入 ---------- */
const key = {}, mouse = { x: 0, on: false, down: false, travel: 0 };
let wantDash = false;
const isDown = c => !!key[c];
addEventListener('keydown', e => {
  if (e.repeat) { if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); return; }
  key[e.code] = true; Sound.unlock(); touchUI(false);
  if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(e.code)) mouse.on = false, mouse.travel = 0;
  if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') wantDash = true;
  if (e.code === 'KeyM') { Sound.setMuted(!Sound.muted); label(); }
  if (e.code === 'KeyH' && mode !== 'photo') document.body.classList.toggle('noui');
  if (e.code === 'Escape') { if (mode === 'run') pause(true); else if (mode === 'pause') pause(false); else if (mode === 'photo') photo(false); }
  if (e.code === 'KeyP') { if (mode === 'photo') photo(false); else if (['run', 'pause', 'title', 'arrive', 'night'].includes(mode)) photo(true); }
  if ((e.code === 'Space' || e.code === 'Enter') && mode === 'title') start();
  else if (e.code === 'Enter' && $('end').classList.contains('on')) start();
  else if ((e.code === 'Space' || e.code === 'Enter') && (mode === 'arrive' || mode === 'night') && S.endT > 2.5 && !$('end').classList.contains('on')) results();
});
addEventListener('keyup', e => { key[e.code] = false; });
addEventListener('blur', () => { for (const k in key) key[k] = false; mouse.down = false; if (mode === 'run' && !API.manual && !API.keepOnBlur) pause(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'run' && !API.manual) pause(true); last = performance.now(); if (G.touch) Sound.suspend(document.hidden); });      // 手機切到別的 App 還會繼續出聲，要自己停
addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') { touchMove(e); return; } if (e.movementX || e.movementY) touchUI(false);
  mouse.x = e.clientX / innerWidth * 2 - 1; mouse.travel += abs(e.movementX) + abs(e.movementY); if (mouse.travel > 60) mouse.on = true;
  if (mode === 'photo' && ph.drag) {
    if (ph.drag === 2) slide(e.movementX, e.movementY, ph.d * .0016); else orbit(e.movementX, e.movementY);
  }
});
/* 拍照的鏡頭：轉、平移（每個像素幾公尺）、遠近 */
const orbit = (dx, dy) => { ph.a -= dx * .005; ph.e = G.clamp(ph.e + dy * .004, -1.2, 1.45); };
const slide = (dx, dy, s) => { ph.at.addScaledVector(new V3().setFromMatrixColumn(camera.matrixWorld, 0), -dx * s).addScaledVector(new V3().setFromMatrixColumn(camera.matrixWorld, 1), dy * s); };
const dolly = k => { ph.d = G.clamp(ph.d * k, 1.1, 400); };
addEventListener('pointerdown', e => { Sound.unlock(); if (e.pointerType === 'touch') { touchUI(true); touchDown(e); return; } touchUI(false); if (e.target !== canvas) return; if (mode === 'photo') { ph.drag = e.button === 2 ? 2 : 1; return; } if (e.button === 0) mouse.down = true; if (e.button === 2 && mode === 'run') wantDash = true; });
addEventListener('pointerup', e => { if (e.pointerType === 'touch') { Sound.unlock(); touchUp(e); return; } mouse.down = false; ph.drag = 0; });      // 手指要等放開，瀏覽器才肯出聲
addEventListener('pointercancel', e => touchUp(e));
addEventListener('click', () => Sound.unlock());
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => { if (mode === 'photo') dolly(exp(e.deltaY * .001)); }, { passive: true });

/* ---------- 觸控：左半邊左右滑＝轉向，右半邊按住＝壓低，兩根拇指同時用（見 開發筆記 D017） ---------- */
const REACH = 54;                                              // 手指滑開幾個 CSS 像素算轉到底
const fingers = new Map(), tc = { on: false, steer: null, press: null, x: 0, v: 0 };
/* 最後用的是手指還是鍵盤滑鼠，畫面上的說明和按鈕就跟著換 */
function touchUI(on) { if (tc.on === on) return; tc.on = on; document.body.classList.toggle('touch', on); mouse.on = false; mouse.travel = 0; if (!on) letGo(); }
function touchDown(e) {
  if (e.target !== canvas) return; fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (mode === 'run') {
    if (e.clientX < innerWidth / 2) { if (tc.steer === null) { tc.steer = e.pointerId; tc.x = e.clientX; tc.v = 0; mark('stick', e.clientX, e.clientY - 58); $('knob').style.transform = ''; $('zoneL').classList.add('used'); } }
    else if (tc.press === null) { tc.press = e.pointerId; mark('grip', e.clientX, e.clientY); $('zoneR').classList.add('used'); }
  } else if ((mode === 'arrive' || mode === 'night') && S.endT > 2.5 && !$('end').classList.contains('on')) results();
}
function touchMove(e) {
  const f = fingers.get(e.pointerId); if (!f) return; const x = e.clientX, y = e.clientY, dx = x - f.x, dy = y - f.y;
  if (mode === 'photo') {
    const o = [...fingers.values()].find(q => q !== f);
    if (!o) orbit(dx, dy); else { dolly(max(hypot(f.x - o.x, f.y - o.y), 20) / max(hypot(x - o.x, y - o.y), 20)); slide(dx / 2, dy / 2, 2 * ph.d * Math.tan(ph.fov * PI / 360) / camera.zoom / innerHeight); }
  }
  f.x = x; f.y = y;
  if (e.pointerId === tc.steer) {
    // 滑過頭時中心跟著手指走，往回滑馬上就會轉回來
    if (abs(x - tc.x) > REACH) { tc.x = x - Math.sign(x - tc.x) * REACH; mark('stick', tc.x, y - 58); }
    const m = (x - tc.x) / REACH, a = abs(m); tc.v = a < .06 ? 0 : m * (.5 + .5 * a); $('knob').style.transform = `translateX(${(x - tc.x).toFixed(1)}px)`;
  }
}
function touchUp(e) {
  fingers.delete(e.pointerId);
  if (e.pointerId === tc.steer) { tc.steer = null; tc.v = 0; $('stick').classList.remove('on'); }
  if (e.pointerId === tc.press) { tc.press = null; $('grip').classList.remove('on'); }
}
function letGo() { fingers.clear(); tc.steer = tc.press = null; tc.v = 0; $('stick').classList.remove('on'); $('grip').classList.remove('on'); }
function mark(id, x, y) { const e = $(id); e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; e.classList.add('on'); }
/* 手機：滿版、轉成橫的。iPhone 的瀏覽器兩樣都沒有，就照原本的樣子玩 */
async function immerse() {
  if (!G.touch || document.fullscreenElement) return;
  try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); } catch (e) { /* 沒有就算了 */ }
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && mode === 'run' && !API.manual) pause(true); });      // 手機按返回鍵會先離開滿版
touchUI(G.touch); if (!document.fullscreenEnabled) document.body.classList.add('nofull');
/* 手機切出去再回來，系統可能把顯示卡的東西整個收走，沙丘要重算，只能重新載入 */
canvas.addEventListener('webglcontextlost', () => { mode = 'lost'; show('lost'); });
$('reload').onclick = () => location.reload();

function input() {
  let steer = (isDown('KeyD') || isDown('ArrowRight') ? 1 : 0) - (isDown('KeyA') || isDown('ArrowLeft') ? 1 : 0);
  if (!steer && tc.steer !== null) steer = tc.v;
  if (!steer && mouse.on) { const m = mouse.x, d = .06; steer = abs(m) < d ? 0 : G.clamp((m - Math.sign(m) * d) * 1.9, -1, 1); }
  const press = isDown('Space') || isDown('KeyS') || isDown('ArrowDown') || mouse.down || tc.press !== null, dash = wantDash; wantDash = false;
  return { steer, press, dash };
}

/* ---------- 狀態 ---------- */
const S = { steer: 0, sunE: 10, shown: 1, t: 0, shake: 0, stage: -1, endT: 0, slow: 1, standT: 0, hint: 0, lastOrbS: 0, spin: 0, fade: 1, flash: 0, gateT: 0, crouch: 0, reset: false, sunRise: 0 };
const cam = { yaw: 0, pos: new V3(), look: new V3(), fov: 58, y: 0, roll: 0, cut: true, d: 6 };
function layer(id, on) { $(id).classList.toggle('on', on); }
function show(...ids) { letGo(); for (const i of ['title', 'hud', 'pause', 'photo', 'end', 'lost']) layer(i, ids.includes(i)); document.body.classList.toggle('playing', ids.length === 1 && ids[0] === 'hud'); }
function label() { $('mute').textContent = $('tMute').textContent = '聲音：' + (Sound.muted ? '關' : '開'); }
const best = () => { try { return JSON.parse(localStorage.getItem('zhuri.best') || 'null'); } catch (e) { return null; } };

/* 每次換一張圖：起點、沙丘、路線的彎法、遺跡都不同（見 開發筆記 D020）。網址加 ?map=號碼 就固定那一張，測試和截圖才能重現 */
const fixed = +new URLSearchParams(location.search).get('map') || 0, pick = () => fixed || 1 + Math.floor(Math.random() * 999999);
function newMap() { wd = W.make(H, pick()); G.Ruins.arrange(wd); G.Fx.arrange(wd); }
function newWorld() {
  w = API.world = R.create({ height: H, cyl: wd.cyl, center: wd.center, gates: wd.gates.map(g => Object.assign({}, g)), orbs: wd.orbs.map(o => ({ x: o.x, y: o.y, z: o.z })), endZ: wd.endZ, x: wd.startX, z: wd.startZ });
  R.start(w, 0); G.Fx.resetOrbs(); G.Fx.clear(); G.Fx.resetBeacon(); G.Ruins.gates.forEach(g => { g.target = .22; g.lit.value = .22; g.flash.value = 0; }); G.Ruins.ringLit.value = .5; G.Ruins.ringFlash.value = 0; G.Ruins.spin = 0; S.spin = 0;
  Object.assign(S, { dir: null, stage: -1, endT: 0, slow: 1, hint: 0, shown: 1, steer: 0, crouch: 0, reset: true, flash: 0, sunRise: 0, gateT: 0 }); cam.cut = true;
}
function toTitle(first) {
  if (!first) newMap(); newWorld(); mode = 'title'; S.t = 0; show('title'); label(); const b = best(); $('best').textContent = b ? `最佳：${fmt(b.time)}　光 ${b.got}` : ''; if (!first) Sound.play('click');
}
function start() {
  // 從標題出發就是海報上那張圖；跑到一半「重新啟程」是同一張再來一次；看到結局之後再出發就換一張
  const still = mode === 'title'; if (mode === 'arrive' || mode === 'night') newMap(); newWorld(); if (still) S.reset = false;      // 從標題出發：人就站在原地，披風接著飄，不用重鋪（重鋪會頓一下）
  mode = 'run'; R.start(w, 9); S.standT = 0; show('hud'); Sound.play('start'); cam.cut = false; cam.fromTitle = 1; canvas.focus();
}
function pause(on) { if (on) { mode = 'pause'; show('pause'); label(); } else { mode = 'run'; show('hud'); last = performance.now(); for (const k in key) key[k] = false; } }
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/* 拍照：世界停住，鏡頭隨便轉 */
const ph = { a: 0, e: 0, d: 5, at: new V3(), drag: 0, sun: 8, fov: 50, dof: 0 };
function photo(on) {
  if (on) {
    prevMode = mode; mode = 'photo'; const v = camera.position.clone(); ph.at.copy(rs.pos).y += 1; v.sub(ph.at); ph.d = G.clamp(v.length(), 2, 40); ph.a = atan2(v.x, v.z); ph.e = Math.asin(G.clamp(v.y / v.length(), -1, 1)); ph.sun = G.sunElev; ph.fov = camera.fov; ph.dof = 0;
    $('pSun').value = ph.sun; $('pFov').value = ph.fov; $('pDof').value = 0; show('photo'); document.body.classList.remove('noui');
  } else { mode = prevMode; show(mode === 'run' ? 'hud' : mode === 'pause' ? 'pause' : mode === 'title' ? 'title' : S.endT > 5 ? 'end' : ''); last = performance.now(); cam.cut = true; if (mode === 'run') pause(true); }
}
$('pSun').oninput = e => { ph.sun = +e.target.value; }; $('pFov').oninput = e => { ph.fov = +e.target.value; }; $('pDof').oninput = e => { ph.dof = +e.target.value; };
/* 存圖：用兩倍解析度（最寬 3840）重畫一張；手機用螢幕本身的解析度 */
async function savePhoto(noDownload) {
  const [a, b] = size(), k = G.touch ? max(1, devicePixelRatio / dense()) : min(2, 3840 / a), W2 = Math.round(a * k), H2 = Math.round(b * k);
  renderer.setSize(W2, H2, false); G.post.resize(W2, H2, 1); frame(0); const p = new Promise(r => canvas.toBlob(r, 'image/png')); const blob = await p;
  renderer.setSize(a, b, false); G.post.resize(a, b, auto.scale); frame(0);
  Sound.play('photo'); const f = $('flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
  if (!noDownload) { const l = document.createElement('a'); l.href = URL.createObjectURL(blob); const d = new Date(), z = n => String(n).padStart(2, '0'); l.download = `逐日-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.png`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 5000); }
  return { blob, w: W2, h: H2 };
}
$('go').onclick = $('restart').onclick = $('again').onclick = () => { immerse(); start(); }; $('resume').onclick = () => { immerse(); pause(false); }; $('toPhoto').onclick = $('tPhoto').onclick = $('ePhoto').onclick = () => photo(true); $('mute').onclick = $('tMute').onclick = () => { Sound.setMuted(!Sound.muted); label(); }; $('toTitle').onclick = () => toTitle(); $('pauseBtn').onclick = () => pause(true); $('dashBtn').onpointerdown = () => { wantDash = true; }; $('endTitle').onclick = () => toTitle(); $('pSave').onclick = () => savePhoto(); $('pExit').onclick = () => photo(false);

/* ---------- 介面 ---------- */
{ let h = ''; for (let i = 0; i < 7; i++) h += `<circle class="tick" cx="${114 + i * 12}" cy="66" r="2.3" stroke="rgba(255,240,215,.6)" stroke-width="1"/>`; $('ticks').innerHTML = h; }
const ticks = [...document.querySelectorAll('.tick')];
let hudKey = '';
function hud() {
  const s = G.clamp(S.shown, 0, 1), k = [s.toFixed(3), w.energy.toFixed(2), w.gate, w.dash > 0].join(); if (k === hudKey) return; hudKey = k;
  // 太陽沿著弧線往右下落，剩多少一眼就看得出來
  const at = u => { const a = -PI / 2 * u; return `${(150 + 120 * cos(a)).toFixed(1)} ${(70 + 55 * sin(a)).toFixed(1)}`; };
  let d = 'M' + at(0); for (let i = 1; i <= 16; i++) d += 'L' + at(s * i / 16); $('arc').setAttribute('d', d); $('sun').setAttribute('transform', `translate(${at(s)})`);
  const full = `${((w.dash > 0 ? w.dash / R.K.DASH_TIME : w.energy) * 100).toFixed(0)} 100`; $('energy').setAttribute('stroke-dasharray', full); $('dashRing').setAttribute('stroke-dasharray', full); $('dashBtn').classList.toggle('on', w.energy >= 1 || w.dash > 0); $('halo').setAttribute('r', w.energy >= 1 || w.dash > 0 ? 24 : 15); $('dashTip').classList.toggle('on', w.energy >= 1);
  ticks.forEach((t, i) => t.setAttribute('fill', i < w.gate ? '#ffd08a' : 'none'));
}
function banner(small, big) { const e = $('stage'); e.innerHTML = `<small>${small}</small>${big}`; e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); }
function pop(t) { const e = $('pop'); e.textContent = t; e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); }
/* 教學：邊滑邊提示，做到了就換下一句。最後一欄是手機上的說法 */
const HINTS = [
  [() => w.time > 1.2, '下坡時按住 <b>空白鍵</b> 壓低身體，會越衝越快', () => S.hold > .9, '下坡時右手<b>按住</b>壓低，會越衝越快'],
  [() => true, '衝上稜線的瞬間<b>放開</b>，就會飛起來', () => S.jumped],
  [() => true, '<b>A</b><b>D</b> 或滑鼠轉向，跟著光走', () => w.got > 6, '左手<b>左右滑</b>轉向，跟著光走'],
  [() => w.energy >= 1, '光存滿了，按 <b>Shift</b> 光之疾走', () => w.dash > 0, '光存滿了，點一下 <b>疾走</b>'],
];
function hints(dt) {
  const h = HINTS[S.hint], e = $('hint'); if (!h) return; S.hold = w.press ? (S.hold || 0) + dt : S.hold || 0;
  if (!S.hintOn && h[0]() && (S.hintWait = (S.hintWait || 0) - dt) <= 0) { e.innerHTML = tc.on && h[3] || h[1]; e.classList.add('on'); S.hintOn = true; S.hintT = 0; }
  if (S.hintOn) { S.hintT += dt; if ((h[2]() && S.hintT > 1.4) || S.hintT > 11) { e.classList.remove('on'); S.hintOn = false; S.hint++; S.hintWait = 1.6; } }
}

/* ---------- 規則丟出來的事件 → 畫面和聲音 ---------- */
function events() {
  for (const e of w.events) {
    if (e.type === 'orb') { G.Fx.gotOrb(e.i); Sound.play('orb', e); }
    else if (e.type === 'gate') { const g = G.Ruins.gates[e.i]; g.target = 1.3; g.flash.value = 1.4; G.Fx.shock(e.i); S.flash = 1; Sound.play('gate'); }
    else if (e.type === 'miss') G.Ruins.gates[e.i].target = .05;
    else if (e.type === 'jump') { S.jumped = true; if (e.v > 18) Sound.play('jump'); G.Fx.burst(w.x, w.y, w.z, w.vx, w.vz, .25 + e.v * .006); }
    else if (e.type === 'land') { S.hit = .25 + e.hard * .9; S.shake = max(S.shake, e.hard * .8); Sound.play('land', e); G.Fx.burst(w.x, w.y, w.z, w.vx, w.vz, .3 + e.hard * 1.1 + min(e.air, 2) * .2); if (e.perfect) { Sound.play('perfect', e); pop(e.combo > 1 ? `完美落地 ×${e.combo}` : '完美落地'); S.flash = max(S.flash, .35); } }
    else if (e.type === 'dash') { Sound.play('dash'); S.shake = max(S.shake, .4); }
    else if (e.type === 'full') Sound.play('full');
    else if (e.type === 'hit') { Sound.play('hit'); S.shake = 1.3; S.hit = 1; G.Fx.burst(w.x, w.y + .6, w.z, 0, 0, 1); }
    else if (e.type === 'arrive') finish(true); else if (e.type === 'night') finish(false);
  }
  w.events.length = 0;
}
function finish(ok) {
  mode = ok ? 'arrive' : 'night'; S.endT = 0; Sound.play(ok ? 'arrive' : 'night'); $('hint').classList.remove('on'); show('');
  if (ok) { G.Ruins.ringFlash.value = 2.2; G.Fx.shock(-1); S.flash = 1.6; const b = best(); if (!b || w.time < b.time) try { localStorage.setItem('zhuri.best', JSON.stringify({ time: w.time, got: w.got })); } catch (e) { /* 不能存就算了 */ } }
}
function results() {
  const ok = mode === 'arrive', km = max(0, (wd.startZ - w.z) / 1000);
  $('endName').textContent = ok ? '日輪' : '入夜';
  $('endText').innerHTML = ok ? (w.gate === 7 ? '七道門都亮著。太陽停在你抵達的那一刻，又慢慢升了起來。' : '你趕上了。太陽在日輪裡停了一下，又慢慢升了起來。') : `光走完了，沙還是溫的。<br>你留下的痕跡，風會替你記到天亮。`;
  $('endStats').innerHTML = [['時間', fmt(w.time)], ['路程', km.toFixed(1) + '<small>公里</small>'], ['拱門', w.gate + '<small>／7</small>'], ['光', w.got], ['完美落地', w.perfects], ['最長滯空', w.bestAir.toFixed(1) + '<small>秒</small>']].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  show('end');
}

/* ---------- 每幀 ---------- */
const rs = { pos: new V3(), vel: new V3(), yaw: 0, up: new V3(0, 1, 0), ground: new V3(0, 1, 0), crouch: 0, steer: 0, air: 0, dash: 0, stand: 1, lift: 0, look: 0, arm: 0, hit: 0, windDir: null, reset: false };
const ZERO = new V3(), tmp = new V3(), tmp2 = new V3(), upS = new V3(0, 1, 0), fwd = new V3(), titleWind = new T.Vector2(-.80, .60).normalize();
let last = 0, shadowIn = 0, shadowSun = 99; const shadowAt = new V3();
const mem = {};
function tick(dt) {
  S.t += dt; if (mode !== 'photo' && mode !== 'pause') U.uTime.value += dt;
  if (mode === 'photo' || mode === 'pause') { Sound.update({ speed: 0, ground: true, steer: 0, storm: 0, quiet: true, mood: { energy: 0, tense: 0 } }); return; }
  const s = wd.startZ - w.z;
  if (mode === 'run') {
    const inp = API.auto ? R.autopilot(w, mem) : API.input || input();
    R.advance(w, dt, inp); events(); hints(dt); S.steer += (w.steer - S.steer) * (1 - exp(-dt * 10));
    const k = W.stageAt(s); if (k !== S.stage) { S.stage = k; if (w.time > .5 || k === 0) banner(['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ'][k], W.STAGES[k].name); }
  } else if (mode === 'arrive' || mode === 'night') {
    // 結局：順著滑一段，慢慢停下來站定
    S.endT += dt; w.state = 'end'; const keep = 1.6;
    if (mode === 'arrive' && w.ground) {
      // 抵達：滑向那座看得到日輪的稜線，越近越慢，停在上面
      const dx = wd.rest.x - w.x, dz = wd.rest.z - w.z, d = hypot(dx, dz), sp = d < .25 ? 0 : min(max(w.speed, 4), d * .85 + .15), turn = 1 - exp(-dt * 3); S.dir = S.dir || new T.Vector2(w.vx, w.vz).normalize();
      if (sp > 0) { S.dir.lerp(new T.Vector2(dx / d, dz / d), d < 12 ? 1 : turn).normalize(); w.x += S.dir.x * sp * dt; w.z += S.dir.y * sp * dt; const y = H(w.x, w.z); w.vy = (y - w.y) / max(dt, 1e-4); w.y = y; w.vx = S.dir.x * sp; w.vz = S.dir.y * sp; } else w.vx = w.vy = w.vz = 0;
      w.speed = sp; w.slow = 1; w.acc = 0; R.normal(w, w.x, w.z);
    } else if (S.endT < 40 && w.speed > .6 || !w.ground) { const q = S.endT > keep ? 1 - min((S.endT - keep) / 4, 1) : 1; R.advance(w, dt * max(q, w.ground ? 0 : .3), { steer: G.clamp(-w.yaw * 1.5, -1, 1), press: false }); w.events.length = 0; w.slow = q; if (q <= 0 && w.ground) { w.speed = w.vx = w.vy = w.vz = 0; } }
    S.steer *= exp(-dt * 3);
    const at = mode === 'arrive' ? 9.5 : 6; if (S.endT > at && S.endT - dt <= at) results();
    if (mode === 'arrive') { S.spin += (.055 - S.spin) * dt * .5; G.Ruins.ringLit.value += (2.0 - G.Ruins.ringLit.value) * dt * .8; }
  }
  // 太陽：剩多少決定高低，越後段本來就越低
  const p = G.clamp(s / wd.len, 0, 1), top = G.lerp(9.6, 5.6, p); S.shown += (w.sun - S.shown) * (1 - exp(-dt * 1.6));
  let e = mode === 'title' ? 7.0 : G.lerp(-1.3, top, Math.pow(S.shown, .85));
  if (mode === 'night') { S.sunRise = min(1, S.sunRise + dt / 9); e = G.lerp(-1.3, -10, G.smooth(0, 1, S.sunRise)); }
  if (mode === 'arrive') { S.sunRise = min(1, S.sunRise + dt / 10); e = G.lerp(e, 11.5, G.smooth(0, 1, S.sunRise)); }
  if (API.sun != null) e = API.sun;
  S.sunE = e; G.setSun(e);
  U.uStorm.value = API.storm != null ? API.storm : mode === 'title' ? 0 : W.stormAt(s); G.Fx.stormMesh.visible = U.uStorm.value > .01;
  // 沙暴裡太陽被沙遮住：直射變弱、影子變淡，整片泛著土黃的光
  { const k = U.uStorm.value; if (k > 0) { U.uSunCol.value.multiplyScalar(1 - .78 * k); U.uAmbUp.value.lerp(tmp.set(.52, .36, .24), .8 * k); U.uBounce.value.lerp(tmp.set(.30, .19, .11), .7 * k); } }
  // 旅人：步長之間剩下的時間用速度補上，畫面才不會一頓一頓
  const ex = mode === 'run' ? w.acc : 0, x = w.x + w.vx * ex, z = w.z + w.vz * ex, gy = H(x, z), y = w.ground ? gy : max(gy, w.y + w.vy * ex);
  rs.pos.set(x, y, z); rs.vel.set(w.vx, w.vy, w.vz); if (mode !== 'run' && w.slow != null && mode !== 'title') rs.vel.multiplyScalar(w.slow);
  const spd = rs.vel.length(); if (spd > 1) rs.yaw = atan2(w.vx, -w.vz); if (mode === 'title') rs.yaw = .22; else if (mode === 'arrive' && spd < 1) rs.yaw += (G.SUN_AZ - rs.yaw) * (1 - exp(-dt * .8));
  rs.lift = y - gy; rs.ground.set(w.nx, w.ny, w.nz);
  // 板子的面：貼地順著沙面，空中順著飛的方向
  if (w.ground) tmp.copy(rs.ground); else { tmp.copy(rs.vel).normalize(); tmp2.set(cos(rs.yaw), 0, sin(rs.yaw)); tmp.cross(tmp2).negate(); if (tmp.y < 0) tmp.negate(); tmp.lerp(tmp2.set(0, 1, 0), .35).normalize(); }
  upS.lerp(tmp, 1 - exp(-dt * (w.ground ? 16 : 5))).normalize(); if (cam.cut) upS.copy(tmp); rs.up.copy(upS);
  const stand = mode === 'title' || (S.endT > 6 && spd < 1.2) ? 1 : 0;
  rs.crouch = mode === 'run' ? (w.press ? 1 : w.ground ? .28 : .15) : .15; rs.steer = S.steer; rs.air = w.ground ? 0 : w.press ? .25 : 1; rs.dash = w.dash > 0 ? 1 : 0; rs.stand = stand; rs.look = S.steer; rs.arm = mode === 'arrive' && S.endT > 8 ? 1 : 0; rs.hit = S.hit || 0; S.hit = 0; rs.windDir = stand ? titleWind : null; rs.reset = S.reset; S.reset = false;
  G.Rider.update(max(dt, 1e-4), rs);
  U.uRider.value.set(x, y, z, rs.lift); const dg = G.Rider.pose.dash; U.uGlowRider.value.set(5.2, 2.7, .8).multiplyScalar(dg);
  // 沙：溝、噴沙、稜線的薄紗
  const on = w.ground && spd > 1.5 ? 1 : 0; G.Fx.trail(x, z, on, .10 + .05 * abs(S.steer) + (w.press ? .02 : 0), dt);
  if (mode !== 'title') G.Fx.spray(dt, { x, y, z, vx: rs.vel.x, vy: rs.vel.y, vz: rs.vel.z, speed: spd, steer: S.steer, ground: w.ground, press: w.press });
  G.Fx.motes.uVel.value.set(G.wind.x * (2 + 30 * U.uStorm.value) - rs.vel.x, 0, G.wind.y * (2 + 30 * U.uStorm.value) - rs.vel.z); G.Fx.motes.uOff.value.addScaledVector(tmp.set(G.wind.x, .1, G.wind.y), dt * (2 + 30 * U.uStorm.value));
  G.Ruins.spin += S.spin * dt; const ng = w.gates.findIndex(g => !g.done); G.Fx.beacon(dt, mode === 'title' || mode === 'night' ? -1 : ng, mode === 'arrive' ? .5 : s > wd.gates[6].s - 100 ? .22 : 0);
  G.Ruins.update(dt, camera.position, { s, v: spd, x, z }, (a, b, c, k) => { G.Fx.burst(a, b, c, 0, -spd * .5, .8, k * .36); if (k > 6) { Sound.play('splash', { pow: k }); if (Math.random() < .35) Sound.play('manta'); } });
  S.shake *= exp(-dt * 5); S.flash *= exp(-dt * 1.7);
  cameraMove(dt, s, spd);
  G.Fx.motes.uVel.value.sub(tmp.set(0, 0, 0)); G.Fx.particles(dt, camera); fwd.set(sin(cam.yaw), 0, -cos(cam.yaw)); G.Fx.crest(dt, camera.position, fwd);
  const st = U.uStorm.value; Sound.update({ speed: mode === 'title' ? 5 : spd, ground: w.ground, steer: S.steer, press: w.press, storm: st, mood: { energy: mode === 'run' ? G.clamp((spd - 18) / 40, .1, 1) * (.6 + .4 * p) : .08, tense: max(st, 1 - S.shown) } });
  if (mode === 'run') hud();
}

/* ---------- 鏡頭 ---------- */
function cameraMove(dt, s, spd) {
  const k = r => 1 - exp(-r * dt), P = rs.pos, vf = G.clamp((spd - 14) / 48, 0, 1);
  let fov, roll = 0; cam.sx = cam.sy = 0;
  if (mode === 'title') {
    // 海報：旅人站在稜線上，左邊遠遠是日輪、右邊是太陽
    // 直的畫面塞不下這麼寬：退遠一點、繞到旅人左後方，讓他靠近太陽那一側
    const tall = camera.aspect < 1, a = (tall ? .25 : -.085) + sin(S.t * .11) * .025, d = (tall ? 6.2 : 3.95) + sin(S.t * .07) * .12, look = tall ? .34 : .30; fov = 50; cam.yaw = look;
    cam.pos.set(P.x - sin(a) * d, P.y + .98 + sin(S.t * .13) * .05, P.z + cos(a) * d); cam.look.set(cam.pos.x + sin(look), cam.pos.y + .06, cam.pos.z - cos(look)); cam.y = P.y;
  } else if (mode === 'arrive' || mode === 'night') {
    // 日輪：繞旅人一整圈，停在他背後，太陽正從圓環中間升起來。天黑：慢慢退遠、抬頭看星星
    const t = S.endT, ok = mode === 'arrive'; if (cam.endYaw == null) { cam.endYaw = cam.yaw; cam.off = cam.pos.clone().sub(P); cam.offL = cam.look.clone().sub(P); }
    const a0 = cam.endYaw, u = ok ? G.smooth(1.2, 11, t) : G.smooth(1.5, 9, t), a = ok ? a0 + u * (2 * PI + G.SUN_AZ * .93 - a0) + sin(max(0, t - 11) * .09) * .10 : a0 + u * .30 + sin(max(0, t - 3) * .05) * .10, d = G.lerp(7.5, ok ? 7.4 : 9.2, u); cam.yaw = a;
    tmp.set(-sin(a) * d, G.lerp(2.3, ok ? 1.0 : .85, u), cos(a) * d); cam.off.lerp(tmp, k(3.5)); cam.pos.copy(P).add(cam.off); tmp.set(0, G.lerp(1.4, ok ? 3.3 : 4.8, u), 0).add(tmp2.set(cos(a), 0, sin(a)).multiplyScalar(ok ? -.9 * u : -1.6 * u)); cam.offL.lerp(tmp, k(4)); cam.look.copy(P).add(cam.offL); fov = G.lerp(62, ok ? 62 : 66, u);
    // 小螢幕的成績會蓋到人：直的排在下半部，整個景往上挪；矮的排在左半部，景往右挪
    if (camera.aspect < 1) cam.sy = (ok ? .17 : .25) * u; else if (innerHeight <= 520) cam.sx = -.12 * u;
  } else {
    cam.endYaw = null; let dy = rs.yaw - cam.yaw; dy = atan2(sin(dy), cos(dy)); cam.yaw += dy * (cam.cut ? 1 : k(w.ground ? 3.4 : 2.2));
    const dash = G.Rider.pose.dash, D = 5.7 + 1.9 * vf + dash * 1.2 + (w.ground ? 0 : .8), hgt = 1.95 + .35 * vf + (w.ground ? 0 : .45);
    // 上下另外跟：起飛時人先離開、鏡頭慢半拍，才有飛起來的感覺
    cam.y += (P.y - cam.y) * (cam.cut ? 1 : k(w.ground ? 11 : 6.5)); const slope = w.ground ? -rs.vel.y / max(spd, 6) : -rs.vel.y / max(spd, 10) * .55; cam.sl = (cam.sl || 0) + (slope - (cam.sl || 0)) * k(3);
    tmp.set(P.x - sin(cam.yaw) * D, cam.y + hgt + cam.sl * D * .56, P.z + cos(cam.yaw) * D); if (cam.fromTitle > 0) { cam.fromTitle = max(0, cam.fromTitle - dt / 1.6); const q = G.smooth(0, 1, 1 - cam.fromTitle); cam.pos.lerp(tmp, q); } else cam.pos.copy(tmp);
    tmp.set(P.x + sin(cam.yaw) * 5, cam.y + 1.62 - cam.sl * 2.5, P.z - cos(cam.yaw) * 5); if (cam.fromTitle > 0) cam.look.lerp(tmp, G.smooth(0, 1, 1 - cam.fromTitle)); else cam.look.copy(tmp);
    fov = 57 + 15 * vf + dash * 9; cam.roll += (-S.steer * .045 * (.4 + vf) - cam.roll) * k(4); roll = cam.roll;
  }
  if (API.cam) { const c = API.cam, a = (c.abs ? 0 : rs.yaw) + (c.a || 0) * PI / 180; cam.pos.set(P.x - sin(a) * c.d + (c.x || 0), P.y + c.h, P.z + cos(a) * c.d); cam.look.set(P.x + (c.tx || 0), P.y + (c.ty == null ? 1.2 : c.ty), P.z + (c.tz || 0)); fov = c.fov || 55; roll = 0; if (c.from) { cam.pos.set(...c.from); cam.look.set(...c.to); } camera.fov = fov; }
  // 不鑽進沙裡：鏡頭和旅人之間有沙丘也要抬高
  let g = H(cam.pos.x, cam.pos.z) + .75; for (const q of [.3, .6]) { const X = G.lerp(cam.pos.x, P.x, q), Z = G.lerp(cam.pos.z, P.z, q), need = (H(X, Z) + .45 - (P.y + 1.1) * q) / (1 - q); g = max(g, need); } if (cam.pos.y < g) cam.pos.y = g;
  camera.position.copy(cam.pos);
  const sh = S.shake * .05 + (mode === 'run' ? vf * vf * .010 + U.uStorm.value * .014 : 0), t = U.uTime.value; camera.position.x += sin(t * 37.1) * sh; camera.position.y += sin(t * 43.7 + 1) * sh;
  camera.fov += (fov - camera.fov) * (cam.cut ? 1 : k(3.2)); camera.up.set(0, 1, 0); camera.lookAt(cam.look); if (roll) camera.rotateZ(roll); cam.cut = false;
}

/* ---------- 畫一格 ---------- */
function frame(dt) {
  if (mode === 'photo') {
    const c = cos(ph.e) * ph.d; camera.position.set(ph.at.x + sin(ph.a) * c, ph.at.y + sin(ph.e) * ph.d, ph.at.z + cos(ph.a) * c); const g = H(camera.position.x, camera.position.z) + .25; if (camera.position.y < g) camera.position.y = g; camera.up.set(0, 1, 0); camera.lookAt(ph.at); camera.fov = ph.fov; G.setSun(ph.sun); S.sunE = ph.sun;
  }
  if (mode !== 'photo' && (cam.sx || cam.sy)) camera.setViewOffset(innerWidth, innerHeight, cam.sx * innerWidth, cam.sy * innerHeight, innerWidth, innerHeight); else camera.view = null;
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(); U.uCam.value.copy(camera.position);
  G.Terrain.update(camera); G.sky.update(camera);
  G.Rider.detail(tmp.copy(rs.pos).setY(rs.pos.y + 1).distanceTo(camera.position) * 2 * Math.tan(camera.fov * PI / 360) / G.post.target.height);
  G.shadows.update(0, tmp.copy(rs.pos).setY(rs.pos.y + .9));
  // 遺跡不會動、太陽也慢，影子隔幾格重畫就好；沙鰩在場、或鏡頭跳到別處才馬上重畫
  camera.getWorldDirection(fwd); tmp.copy(camera.position).addScaledVector(fwd.setY(0).normalize(), 170); tmp.y = H(tmp.x, tmp.z) + 10;
  if (--shadowIn <= 0 || G.Ruins.moving() || tmp.distanceTo(shadowAt) > 25 || abs(S.sunE - shadowSun) > .05) { G.shadows.update(1, tmp); shadowIn = 8; shadowAt.copy(tmp); shadowSun = S.sunE; }
  renderer.setRenderTarget(G.post.target); renderer.render(scene, camera);
  const spd = w.speed, still = mode === 'photo' || mode === 'pause' || dt === 0, c = G.post.comp, vf = G.clamp((spd - 14) / 48, 0, 1);
  // 太陽有沒有被沙丘擋住（鏡頭眩光用）
  const L = U.uSunDir.value, P = camera.position; let seen = 1; for (let d = 6; d < 900; d *= 1.35) { const m = P.y + L.y / hypot(L.x, L.z) * d - H(P.x + G.sunAz.x * d, P.z + G.sunAz.y * d); seen = min(seen, G.smooth(-1, 1.5 + d * .02, m)); }
  S.seen = (S.seen == null ? seen : S.seen + (seen - S.seen) * .25);
  c.uDash.value = mode === 'run' ? G.Rider.pose.dash * .5 + vf * .35 : 0; c.uRed.value = mode === 'run' ? G.smooth(.28, .02, S.shown) : 0; c.uCold.value = 1; c.uSat.value = 1.05; G.post.final.uAb.value = mode === 'run' ? .010 * vf + .035 * G.Rider.pose.dash : 0; c.uBloom.value = .058 + .035 * S.flash; c.uFade.value = 1;
  c.uFocus.value = mode === 'photo' ? ph.d : 5.2;
  G.post.render(camera, max(dt, 1 / 240), { blur: .46, still, sunSeen: S.seen, expo: 1 + S.flash * .22, dof: mode === 'photo' ? ph.dof * 1.6 : 0 });
}
function loop(t) {
  requestAnimationFrame(loop); if (API.manual || mode === 'lost') { last = t; return; }
  const dt = G.clamp((t - last) / 1000, 0, .1); last = t; const a = performance.now(); tick(dt); gpuBegin(); frame(dt); gpuEnd(); API.cpu += (performance.now() - a - API.cpu) * .05; autoScale(dt); if (API.onFrame) API.onFrame(dt);
  renderer.info.reset();
}

/* ---------- 給測試、截圖用 ---------- */
const API = window.__game = {
  ready: false, manual: false, auto: false, input: null, cam: null, sun: null, storm: null, world: null, cpu: 0, keepOnBlur: false, bootMs: 0,
  get mode() { return mode; }, get wd() { return wd; }, get quality() { return auto; }, get camera() { return camera; }, get renderer() { return renderer; }, get view() { return S; }, get rider() { return rs; }, get photoState() { return ph; },
  start, toTitle, pause, photo, savePhoto, resize,
  lockScale(s) { auto.lock = s != null; if (s != null) { auto.scale = s; G.post.resize(...size(), s); } },
  /* 直接跳到旅程的某個地方：s 走了幾公尺、lat 離路線多遠、sun 剩多少、speed、gate 過了幾道門 */
  jump(o) {
    if (mode !== 'run') start(); newWorld(); mode = 'run'; show('hud'); const s = o.s || 0; w.z = wd.startZ - s; w.x = (o.path === false ? wd.center(w.z) : wd.path(s)) + (o.lat || 0); w.yaw = o.yaw != null ? o.yaw : wd.dirAt(w.z); if (o.sun != null) { w.sun = S.shown = o.sun; }
    wd.gates.forEach((g, i) => { if (g.s < s + 1) { w.gates[i].done = w.gates[i].passed = true; w.gate++; G.Ruins.gates[i].target = G.Ruins.gates[i].lit.value = 1.3; } }); w.energy = o.energy || 0; w.time = o.time || 1; R.start(w, o.speed || 34); S.stage = W.stageAt(s); S.hint = 9; S.reset = true; cam.cut = true; cam.fromTitle = 0; $('hint').classList.remove('on'); $('stage').classList.remove('show');
  },
  /* 手動走 n 格（每格 dt 秒），最後畫一張 */
  step(n, dt) { dt = dt || 1 / 60; for (let i = 0; i < n; i++) { tick(dt); if (i >= n - 2) frame(dt); } return mode; },
  draw() { frame(1 / 60); },
};
window.ready = false;
addEventListener('resize', () => { if (renderer && G.post && G.post.target) { resize(); if (mode === 'photo' || mode === 'pause' || API.manual) frame(0); } });
boot().catch(e => { console.error(e); const d = document.createElement('div'); d.className = 'err'; d.textContent = '開不起來：' + e.message + (G.touch ? '。請把瀏覽器更新到最新版再試；太舊的手機跑不動。' : '。請用 Chrome 或 Edge 開啟，並確認瀏覽器有開硬體加速。'); $('loading').appendChild(d); $('loadText').textContent = ''; });
})();
