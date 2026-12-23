// 規則測試（M1～M11）：純 node，不開瀏覽器。跑法：node tests/rules.cjs
// 地形用簡單的函式代替真的沙丘；手感的數字從 rules.js 的 K 讀，不寫死。案例說明見 e2e測試.md
'use strict';
const path = require('path');
const R = require(process.env.RULES || path.join(__dirname, '../src/rules.js')), K = R.K, W = require(process.env.WORLD || path.join(__dirname, '../src/world.js'));
const results = [];
function test(id, name, fn) {
  try { const note = fn(); results.push([id, true]); console.log(`✔ ${id} ${name}${note ? '　' + note : ''}`); }
  catch (e) { if (!e.expected) throw e; results.push([id, false]); console.log(`✘ ${id} ${name}\n    ${e.message}`); }
}
const ok = (c, m) => { if (!c) { const e = new Error(m); e.expected = true; throw e; } };
const f1 = x => x.toFixed(1);

/* 前進是 -Z：down(k) 往前是下坡、up(k) 往前是上坡 */
const down = k => (x, z) => k * z, up = k => (x, z) => -k * z, flat = () => 0;
function world(height, o) { const w = R.create(Object.assign({ height }, o)); R.start(w, o && o.v != null ? o.v : 20); return w; }
/* 走 sec 秒；ctl 是操作（物件或函式），each 每一步都呼叫 */
function run(w, sec, ctl, each) { const n = Math.round(sec / K.STEP), ev = []; for (let i = 0; i < n; i++) { R.step(w, typeof ctl === 'function' ? ctl(w, i * K.STEP) : ctl || {}); ev.push(...w.events); w.events.length = 0; if (each) each(w); } return ev; }

test('M1', '下坡壓低比較快', () => {
  const a = world(down(.3)), b = world(down(.3)); run(a, 2, { press: true }); run(b, 2, {});
  ok(a.speed > b.speed * 1.15, `壓低 ${f1(a.speed)}、不壓 ${f1(b.speed)}`); return `壓低 ${f1(a.speed)}、不壓 ${f1(b.speed)} m/s`;
});

test('M2', '稜線放開飛得比較久', () => {
  const ridge = (x, z) => 14 * Math.exp(-((z / 32) ** 2)), go = c => { const w = world(ridge, { z: 85, v: 42 }); let air = 0; run(w, 9, c, w => { if (!w.ground) air = Math.max(air, w.airT); }); ok(w.ground, '9 秒了還沒落地'); return air; };
  const free = go(w => ({ press: w.z > 12 && w.ground })), hold = go({ press: true });
  ok(free > hold + .5, `放開 ${free.toFixed(2)}、按住 ${hold.toFixed(2)}`);
  const w = world(flat, { v: 42 }); const ev = run(w, 3, (w, t) => ({ press: t % 1 < .7 })); ok(!ev.some(e => e.type === 'jump'), '平地上一放一按就跳起來，變成跳躍鍵了'); return `放開 ${free.toFixed(2)} 秒、按住 ${hold.toFixed(2)} 秒`;
});

test('M3', '落在下坡保住速度、落在上坡掉速', () => {
  const land = (h, vy = -14) => { const w = world(h, { z: 0, v: 30 }); w.ground = false; w.airT = 1; w.y = h(0, 0) + (vy < -5 ? 1.5 : .2); w.vx = 0; w.vy = vy; w.vz = -30; const v0 = Math.hypot(vy, 30); let e; for (let i = 0; i < 400 && !e; i++) { R.step(w, { press: true }); e = w.events.find(q => q.type === 'land'); w.events.length = 0; } ok(e, '沒有落地'); return { perfect: e.perfect, keep: w.speed / v0, n: w.perfects }; };
  const a = land(down(.45)), b = land(up(.35)), c = land(flat, -3); ok(!c.perfect && c.n === 0, '輕輕落在平地也算完美落地');
  ok(a.perfect && a.n === 1, '落在下坡沒算完美落地'); ok(!b.perfect && b.n === 0, '落在上坡卻算完美落地');
  ok(a.keep > 1 && b.keep < .85, `下坡留 ${a.keep.toFixed(2)}、上坡留 ${b.keep.toFixed(2)}`); return `下坡 ×${a.keep.toFixed(2)}、上坡 ×${b.keep.toFixed(2)}`;
});

test('M4', '什麼都不按也會自己滑起來', () => {
  const spots = { 平地: flat, 谷底: (x, z) => .012 * z * z, 正對陡坡: up(.62), 側著坡: x => .6 * x, 小坑: (x, z) => -3 * Math.exp(-(x * x + z * z) / 30), 稜線上: (x, z) => -.02 * x * x };
  const out = []; for (const k in spots) { const w = world(spots[k], { v: 0 }); run(w, 6, {}); const d = Math.hypot(w.x, w.z); out.push(k + ' ' + d.toFixed(0) + 'm'); ok(d > 25 && w.speed > 3, `${k}：6 秒只走了 ${f1(d)} 公尺、速度 ${f1(w.speed)}`); } return out.join('、');
});

test('M5', '高速衝各種地形，不陷進去也不浮空', () => {
  const hill = (x, z) => 9 * Math.sin(z / 23) + 6 * Math.sin(x / 31 + z / 47) + 2.2 * Math.sin(z / 7.3 + x / 11) + .8 * Math.sin(z / 3.1);
  let seed = 5, air = 0, n = 0; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const v of [20, 45, 75]) { const w = world(hill, { v }); let c = {}; run(w, 25, (w, t) => { if (rnd() < .02) c = { steer: rnd() * 2 - 1, press: rnd() < .5 }; return c; }, w => { n++; if (!w.ground) air++; const g = hill(w.x, w.z); ok(!Number.isNaN(w.x), '位置變成 NaN'); ok(w.y > g - .01, `陷進去 ${(g - w.y).toFixed(3)} 公尺`); ok(!w.ground || w.y < g + .02, `貼地卻浮空 ${(w.y - g).toFixed(3)} 公尺`); }); }
  ok(air > n * .05, '整段幾乎沒騰空，等於沒測到落地'); return `${n} 步、騰空 ${(air / n * 100).toFixed(0)}%`;
});

test('M6', '30／60／144 fps 走到同一個地方', () => {
  const hill = (x, z) => 7 * Math.sin(z / 25) + 3 * Math.sin(x / 19 + z / 40), ops = [{ press: true }, { steer: 1 }, { press: true, steer: -.6 }, {}, { steer: -1 }, { press: true }];
  const go = fps => { const w = world(hill); for (let i = 0; i < 12 * fps; i++) R.advance(w, 1 / fps, ops[Math.floor(i / fps) % ops.length]); return w; };
  const a = go(30); for (const f of [60, 144]) { const b = go(f), d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); ok(d < 1e-6, `${f} fps 差了 ${d} 公尺`); } ok(Math.abs(a.z) > 150, '根本沒走遠'); return `都走到 (${f1(a.x)}, ${f1(a.z)})`;
});

test('M7', '太陽：會沉、會回升、不會超過滿', () => {
  const line = n => Array.from({ length: n }, (_, i) => ({ x: 0, y: 1, z: -5 - i * 4 })), go = (orbs, sun, sec) => { const w = world(flat, { orbs }); w.sun = sun; let top = 0, dark = 0; const ev = run(w, sec, {}, w => { top = Math.max(top, w.sun); if (w.state === 'night' && !dark) dark = w.time; }); return { w, top, ev, dark }; };
  const idle = go([], 1, K.SUN_TIME + 1); ok(idle.w.state === 'night' && idle.ev.some(e => e.type === 'night'), '時間到了沒有天黑'); ok(Math.abs(idle.dark - K.SUN_TIME) < .1, `天黑在 ${f1(idle.dark)} 秒，應該是 ${K.SUN_TIME}`);
  const none = go([], .5, 6), got = go(line(100), .5, 6); ok(none.w.sun < .5, '沒收集太陽卻沒沉'); ok(got.w.got > 20 && got.w.sun > none.w.sun + .05, '收集了太陽沒有回升');
  const full = go(line(100), 1, 6); ok(full.top <= 1, '太陽超過上限'); return `${f1(idle.dark)} 秒天黑；6 秒後 不收集 ${none.w.sun.toFixed(2)}、收集 ${got.w.sun.toFixed(2)}`;
});

test('M8', '光之疾走：存滿才能放、放完就沒了', () => {
  const go = (e, twice) => { const w = world(flat, { v: 25 }); w.energy = e; let ev = run(w, K.STEP, { dash: true }); ev = ev.concat(run(w, .5, twice ? { dash: true } : {})); return { w, n: ev.filter(q => q.type === 'dash').length }; };
  const part = go(.9), full = go(1), again = go(1, true);
  ok(part.n === 0 && part.w.energy === .9, '沒存滿卻放得出來'); ok(full.n === 1 && full.w.energy === 0, '存滿放不出來或沒扣掉'); ok(full.w.speed > part.w.speed + 5, `衝刺沒變快：${f1(part.w.speed)} → ${f1(full.w.speed)}`); ok(again.n === 1, '連按放了兩次'); return `${f1(part.w.speed)} → ${f1(full.w.speed)} m/s`;
});

test('M9', '拱門：穿過算、繞過不算、折返不重複', () => {
  const go = x => { const w = world(flat, { x, z: 30, v: 30, gates: [{ x: 0, z: 0, yaw: 0, half: 21 }] }); w.sun = .5; const ev = run(w, 2.5, {}); return { w, ev }; };
  const mid = go(0), side = go(26); ok(mid.w.gate === 1 && mid.ev.some(e => e.type === 'gate') && mid.w.sun > .5, '穿過沒有算'); ok(side.w.gate === 0 && side.ev.some(e => e.type === 'miss'), '繞過去卻算了');
  mid.w.z = 30; run(mid.w, 2.5, {}); ok(mid.w.z < 0 && mid.w.gate === 1, '第二次穿過又算了一次');
  const turn = world(flat, { x: 5, z: 30, v: 30, yaw: .6, gates: [{ x: 15, z: 0, yaw: .6, half: 21 }] }); run(turn, 2.5, { steer: .3 }); ok(turn.gate === 1, '斜著擺的門沒算到');
});

test('M10', '高速撞柱子：彈開、掉速、繼續滑', () => {
  for (const x of [0, .8, -2.5]) {
    const c = { x: 0, z: 0, r: 3, top: 50 }, w = world(flat, { x, z: 60, v: 60, cyl: [c] }); let inside = 0, before = 0, after = 99; const ev = run(w, 6, {}, w => { if (Math.hypot(w.x, w.z) < c.r) inside++; if (w.z > 6) before = w.speed; else if (w.z > -6) after = Math.min(after, w.speed); });
    ok(ev.some(e => e.type === 'hit'), `x=${x} 沒撞到`); ok(!inside, `x=${x} 穿進柱子裡`); ok(after < before * .8, `x=${x} 沒掉速：${f1(before)} → ${f1(after)}`); ok(w.z < -40, `x=${x} 卡住了，停在 z=${f1(w.z)}`);
  }
  const over = world(flat, { z: 40, v: 40, cyl: [{ x: 0, z: 0, r: 3, top: -1 }] }), ev = run(over, 2, {}); ok(!ev.some(e => e.type === 'hit'), '從柱子上面飛過也算撞到');
});

test('M11', '換一張圖：同號碼一模一樣，不同號碼真的不同，每張都走得完', () => {
  const dune = (x, z) => 15 * Math.sin(z / 31 + 1.8 * Math.sin(x / 97)) + 9 * Math.sin(x / 53 + z / 87) + 8 * Math.sin(x / 311 + 1) * Math.sin(z / 270), N = 30;
  const flat = o => JSON.stringify([o.startX, o.startZ, o.gates, o.props, o.orbs, o.ring, o.rest]), maps = Array.from({ length: N }, (_, i) => W.make(dune, i + 1)); ok(flat(W.make(dune, 5)) === flat(maps[4]), '同一個號碼擺出來不一樣');
  // 路線的彎法：離起點的左右距離，每兩張都要差得出來
  const lane = m => { const a = []; for (let s = 0; s <= m.len; s += 100) a.push(m.center(m.startZ - s) - m.startX); return a; }, L = maps.map(lane), gap = (a, b) => Math.sqrt(a.reduce((t, v, i) => t + (v - b[i]) ** 2, 0) / a.length), D = []; for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) D.push(gap(L[i], L[j])); D.sort((a, b) => a - b); ok(D[D.length >> 1] > 60, `路線幾乎都一樣，一般只差 ${f1(D[D.length >> 1])} 公尺`);
  ok(new Set(maps.map(m => m.startX + ',' + m.startZ)).size > N * .7, '起點大多一樣');
  let late = 0; for (const m of maps) {
    ok(m.gates.length === 7 && m.gates.every((g, i) => !i || g.z < m.gates[i - 1].z - 400), `${m.seed} 號：拱門數量或順序不對`); ok(m.orbs.length > 200 && m.orbs.length <= 1024, `${m.seed} 號：光有 ${m.orbs.length} 顆`); for (let s = 0; s < m.len; s += 20) ok(Math.abs(m.dirAt(m.startZ - s)) < .5, `${m.seed} 號：${s} 公尺處彎得太急`);
    const w = R.create({ height: dune, cyl: m.cyl, center: m.center, gates: m.gates.map(g => Object.assign({}, g)), orbs: m.orbs.map(o => ({ x: o.x, y: o.y, z: o.z })), endZ: m.endZ, x: m.startX, z: m.startZ }), mem = {}; R.start(w, 9); while (w.state === 'run' && w.time < 400) { R.advance(w, 1 / 60, R.autopilot(w, mem)); w.events.length = 0; } ok(w.state === 'arrive', `${m.seed} 號走不完：${w.state}，${f1(m.startZ - w.z)} 公尺`); late = Math.max(late, w.time);
  } return `${N} 張都抵達，最慢 ${late.toFixed(0)} 秒；路線一般差 ${D[D.length >> 1].toFixed(0)} 公尺`;
});

const bad = results.filter(r => !r[1]).length;
console.log(`\n規則：${results.length - bad}／${results.length} 通過`);
process.exit(bad ? 1 : 0);
