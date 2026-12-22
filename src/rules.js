/* ============================================================
   rules.js — 規則：滑行、太陽、光之疾走、拱門、碰撞、自動駕駛
   不碰 three、不碰畫面。地形高度用傳進來的函式 height(x, z) 取得，遊戲傳真的沙丘、測試傳一個斜坡，node 直接測（見 e2e測試.md）。
   固定步長 STEP，畫面幾 fps 都走到同一個地方。座標：前進 -Z、右 +X、上 +Y；yaw 0＝朝 -Z、正＝往右。
   ============================================================ */
(function (root, make) {
  const api = make();
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Rules = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
'use strict';
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const { sin, cos, abs, hypot, sqrt, exp, atan2, PI, max, min } = Math;

/* 手感的數字都在這裡（見 開發筆記 D014） */
const K = {
  STEP: 1 / 120,
  G: 16,                 // 平常的重力
  G_PRESS: 42,           // 壓低：下坡衝得快，上坡也比較吃力
  G_AIR: 10.5,            // 放開飛起來：披風滑翔，比較輕
  G_DIVE: 46,            // 空中壓低：往下栽
  DRAG: 0.0030,          // 空氣阻力（跟速度平方成正比），決定極速
  ROLL: 0.30,            // 沙的摩擦（固定的減速）
  PUSH: 18,              // 背後的風：速度低於 CRUISE 時推一把，所以不會停下來
  CRUISE: 40,
  TURN: 1.55, TURN_FAST: 0.80, TURN_AIR: 0.75,      // 轉向（弧度／秒）：慢速、高速、空中
  MAX_YAW: 1.25,         // 最多偏離前進方向幾弧度
  CHARGE: 0.55,          // 壓低幾秒蓄滿；放開後 .45 秒內過稜線就彈得更高
  POP: 3.2, POP_V: 0.085,
  LOOK: 0.35, LIFT: 1,    // 放開時往前看幾秒、會離沙面多高就起飛
  SKIM: 0.22,            // 離地後幾秒內擦到沙面不算落地
  STICK: 0.20,           // 壓低時貼住地面的容許高度
  PERFECT_ANGLE: 0.36,   // 落地方向和坡面差多少弧度內算完美
  PERFECT_AIR: 0.45,     // 至少飛幾秒才算
  LAND_KEEP: .45, LAND_LOSS: .38,                   // 落在上坡或平地：留住多少速度、撞得越正掉越多
  PERFECT_BOOST: 5.5, PERFECT_SUN: 0.022,
  SUN_TIME: 80,          // 什麼都不做，幾秒後天黑
  ORB_SUN: 0.0048, ORB_ENERGY: 0.034,
  GATE_SUN: 0.20,
  DASH_TIME: 1.7, DASH_ACC: 26, DASH_MAX: 78,
  WALL: 330,             // 離旅程中線多遠開始被風推回來
};

function create(o) {
  return {
    height: o.height,
    cyl: o.cyl || [],                     // 柱子：{x, z, r, top}
    gates: o.gates || [],                 // 拱門：{x, z, yaw, half}
    orbs: o.orbs || [],                   // 光：{x, y, z}
    center: o.center || (() => 0),        // 旅程中線在這個 z 的 x
    endZ: o.endZ != null ? o.endZ : -1e9,
    x: o.x || 0, z: o.z || 0, y: 0, vx: 0, vy: 0, vz: 0, yaw: o.yaw || 0,
    ground: true, airT: 0, airTop: 0, speed: 0, nx: 0, ny: 1, nz: 0,
    sun: 1, energy: 0, dash: 0, combo: 0, comboT: 0, gate: 0, orbHead: 0, got: 0, perfects: 0, bestAir: 0, topSpeed: 0,
    time: 0, acc: 0, state: 'run', drain: 1, events: [], press: false, steer: 0, chain: 0, chainT: 0, hitT: 0,
    charge: 0, lean: 0,
  };
}
/* 沙面法線：取寬一點，小波紋不會讓人抖 */
function normal(w, x, z) {
  const e = 1.1, h = w.height, a = (h(x + e, z) - h(x - e, z)) / (2 * e), b = (h(x, z + e) - h(x, z - e)) / (2 * e), q = 1 / sqrt(1 + a * a + b * b);
  w.nx = -a * q; w.ny = q; w.nz = -b * q;
}
function start(w, speed) {
  w.y = w.height(w.x, w.z); normal(w, w.x, w.z);
  const fx = sin(w.yaw), fz = -cos(w.yaw), d = fx * w.nx + fz * w.nz, tx = fx - w.nx * d, ty = -w.ny * d, tz = fz - w.nz * d, q = speed / (hypot(tx, ty, tz) || 1);
  w.vx = tx * q; w.vy = ty * q; w.vz = tz * q; w.speed = speed;
}
const emit = (w, type, data) => { w.events.push(Object.assign({ type }, data)); };

/* 一個固定步長 */
function step(w, inp) {
  const h = K.STEP;
  w.time += h;
  const press = w.press = !!inp.press, steer = w.steer = clamp(inp.steer || 0, -1, 1);
  // 光之疾走：存滿才能放
  if (inp.dash && w.dash <= 0 && w.energy >= 1) { w.energy = 0; w.dash = K.DASH_TIME; emit(w, 'dash'); }
  if (w.dash > 0) w.dash = max(0, w.dash - h);
  const dashing = w.dash > 0;

  // 轉向：把水平速度轉一個角度；越快轉得越慢。朝向靠近上限時轉不過去
  let hs = hypot(w.vx, w.vz);
  const fast = clamp((hs - 14) / 45, 0, 1);
  let rate = (w.ground ? K.TURN + (K.TURN_FAST - K.TURN) * fast : K.TURN_AIR) * steer;
  if (hs > .5) w.yaw = atan2(w.vx, -w.vz);
  // 太靠旁邊會被風慢慢帶回中線
  const off = w.x - w.center(w.z), over = abs(off) - K.WALL;
  if (over > 0) rate += -Math.sign(off) * min(over / 60, 1) * 1.3;
  if (steer === 0 && abs(w.yaw) > .75) rate -= Math.sign(w.yaw) * .35;       // 沒按的時候慢慢轉回前方
  const ny = clamp(w.yaw + rate * h, -K.MAX_YAW, K.MAX_YAW), da = abs(w.yaw) > K.MAX_YAW ? clamp(ny - w.yaw, -2.4 * h, 2.4 * h) : ny - w.yaw;
  if (da) { const c = cos(da), s = sin(da), x = w.vx * c - w.vz * s, z = w.vx * s + w.vz * c; w.vx = x; w.vz = z; w.yaw += da; }

  const fx = sin(w.yaw), fz = -cos(w.yaw);
  let v = hypot(w.vx, w.vy, w.vz);
  w.charge = w.ground && press ? min(1, w.charge + h / K.CHARGE) : max(0, w.charge - h / .45);
  if (w.ground) {
    normal(w, w.x, w.z);
    // 重力沿著坡面的分量；壓低時加重
    const g = press ? K.G_PRESS : K.G;
    const down = w.ny;
    let ax = g * down * w.nx, ay = -g + g * down * w.ny, az = g * down * w.nz;
    const vq = v > .01 ? 1 / v : 0;
    // 上坡壓低比較吃力，但不會吃到停下來
    const along = (ax * w.vx + ay * w.vy + az * w.vz) * vq;
    if (press && along < 0) { const f = .62; ax *= f; ay *= f; az *= f; }
    const fr = (K.ROLL + K.DRAG * v * v + abs(steer) * v * .035) * vq;
    ax -= w.vx * fr; ay -= w.vy * fr; az -= w.vz * fr;
    // 背後的風：慢的時候沿著面向的坡面推一把
    const d = fx * w.nx + fz * w.nz; let tx = fx - w.nx * d, ty = -w.ny * d, tz = fz - w.nz * d; const tq = 1 / (hypot(tx, ty, tz) || 1); tx *= tq; ty *= tq; tz *= tq;
    const slow = clamp(1 - v / K.CRUISE, 0, 1), need = max(0, -(ax * tx + ay * ty + az * tz));
    const push = slow > 0 ? K.PUSH * slow + need * clamp(slow * 2.2, 0, 1) : 0;
    ax += tx * push; ay += ty * push; az += tz * push;
    if (dashing && v < K.DASH_MAX) { ax += tx * K.DASH_ACC; ay += ty * K.DASH_ACC; az += tz * K.DASH_ACC; }
    w.vx += ax * h; w.vy += ay * h; w.vz += az * h;
    w.x += w.vx * h; w.y += w.vy * h; w.z += w.vz * h;
    const gy = w.height(w.x, w.z), gap = w.y - gy;
    normal(w, w.x, w.z);
    const vn = w.vx * w.nx + w.vy * w.ny + w.vz * w.nz;          // 正的＝正在離開地面
    // 壓低會把人貼在沙上；放開時，地面往下掉得比人快就飛起來
    const fly = press ? gap > K.STICK && vn > 7 : gap > .012 && vn > 1.1 || leaves(w, gy);
    if (fly && v > 9) {
      if (gap < 0) { w.y = gy; if (vn < 0) { w.vx -= w.nx * vn; w.vy -= w.ny * vn; w.vz -= w.nz * vn; } }
      const pop = press ? 0 : w.charge * (K.POP + K.POP_V * v); w.vy += pop; w.charge = 0;
      w.ground = false; w.airT = 0; w.airTop = 0; emit(w, 'jump', { v, up: w.vy, pop });
    } else {
      // 貼回沙面，速度轉成沿著坡面（大小不變，只吃掉撞進沙裡的那一點）
      w.y = gy; const v0 = hypot(w.vx, w.vy, w.vz);
      w.vx -= w.nx * vn; w.vy -= w.ny * vn; w.vz -= w.nz * vn;
      const v1 = hypot(w.vx, w.vy, w.vz) || 1, q = (v0 - max(0, -vn - 1.5) * .05) / v1; if (v0 > .01) { w.vx *= q; w.vy *= q; w.vz *= q; }
    }
  } else {
    w.airT += h;
    const g = press ? K.G_DIVE : (w.vy > 0 ? K.G : K.G_AIR);
    w.vy -= g * h;
    const dr = K.DRAG * .35 * v * h; w.vx -= w.vx * dr; w.vz -= w.vz * dr; if (!press && w.vy < 0) w.vy -= w.vy * .35 * h;
    if (dashing && hypot(w.vx, w.vz) < K.DASH_MAX) { w.vx += fx * K.DASH_ACC * h; w.vz += fz * K.DASH_ACC * h; w.vy += 7 * h; }
    w.x += w.vx * h; w.y += w.vy * h; w.z += w.vz * h;
    const gy = w.height(w.x, w.z); w.airTop = max(w.airTop, w.y - gy);
    if (w.y <= gy) {
      normal(w, w.x, w.z); const vn = w.vx * w.nx + w.vy * w.ny + w.vz * w.nz;
      // 剛離地就擦到沙面的小起伏：順著滑過去，不算落地，不然會變成一路小碎跳
      if (!press && w.airT < K.SKIM && vn > -2.5) { w.y = gy; if (vn < 0) { w.vx -= w.nx * vn; w.vy -= w.ny * vn; w.vz -= w.nz * vn; } }
      else land(w, gy, press);
    }
  }
  hitColumns(w);
  v = w.speed = hypot(w.vx, w.vy, w.vz); w.topSpeed = max(w.topSpeed, v);
  if (w.comboT > 0 && (w.comboT -= h) <= 0) w.combo = 0;
  if (w.chainT > 0 && (w.chainT -= h) <= 0) w.chain = 0;
  if (w.hitT > 0) w.hitT -= h;

  collect(w); gates(w);
  if (w.state === 'run') {
    w.sun = max(0, w.sun - h / K.SUN_TIME * w.drain);
    if (w.sun <= 0) { w.state = 'night'; emit(w, 'night'); }
    if (w.z < w.endZ) { w.state = 'arrive'; emit(w, 'arrive'); }
  }
}
/* 圓滑的稜線：照慣性往前飛 LOOK 秒，整段都在沙面上、最後離地 LIFT 公尺以上，就是該飛了。
   只看眼前一步的話，圓滑的稜線每一步都被貼回去，永遠飛不起來；只看終點的話，中間會撞回沙上，變成一路小碎跳 */
function leaves(w, gy) {
  const at = t => gy + w.vy * t - .5 * K.G * t * t - w.height(w.x + w.vx * t, w.z + w.vz * t);
  const need = K.LIFT * (1 - .8 * w.charge);                 // 剛蓄過力放開＝想飛，緩一點的稜線也讓他飛
  if (at(K.LOOK) < need) return false;
  for (const q of [.04, .08, .14, .22, .32, .45, .7]) if (at(K.LOOK * q) < need * q * q * .4) return false;      // 離地的高度跟時間平方走，一開始就得真的在離開
  return true;
}
/* 落地：方向跟坡面順就保住速度，撞進上坡就頓一下 */
function land(w, gy, press) {
  w.y = gy; normal(w, w.x, w.z);
  const v0 = hypot(w.vx, w.vy, w.vz), vn = w.vx * w.nx + w.vy * w.ny + w.vz * w.nz;
  w.vx -= w.nx * vn; w.vy -= w.ny * vn; w.vz -= w.nz * vn;
  const v1 = hypot(w.vx, w.vy, w.vz) || 1, ang = Math.asin(clamp(-vn / (v0 || 1), 0, 1));
  const downhill = w.vy < -.035 * v1, perfect = ang < K.PERFECT_ANGLE && downhill && press && w.airT > K.PERFECT_AIR;
  // 往下坡落：垂直的那份大多轉成往前；往平地、上坡落：損失跟撞擊角度走
  let v = downhill ? v1 + (v0 - v1) * .85 : (v1 + (v0 - v1) * K.LAND_KEEP) * (1 - clamp((ang - .25) * K.LAND_LOSS, 0, .35));
  if (perfect) {
    w.combo++; w.comboT = 9; w.perfects++;
    v += K.PERFECT_BOOST * (1 + min(w.combo - 1, 4) * .15); w.sun = min(1, w.sun + K.PERFECT_SUN);
  } else if (w.airT > .5 && !downhill) w.combo = 0;
  v = max(v, 7);
  w.vx *= v / v1; w.vy *= v / v1; w.vz *= v / v1; w.ground = true; w.bestAir = max(w.bestAir, w.airT);
  emit(w, 'land', { perfect, hard: clamp(-vn / 26, 0, 1), air: w.airT, combo: w.combo, downhill });
}
/* 柱子：圓柱，撞到彈開、掉速，不會死 */
function hitColumns(w) {
  const list = w.cyl;
  for (let i = 0; i < list.length; i++) {
    const c = list[i], dx = w.x - c.x, dz = w.z - c.z, r = c.r + .45;
    if (abs(dx) > r || abs(dz) > r || dx * dx + dz * dz > r * r || w.y > c.top) continue;
    const d = hypot(dx, dz) || .001, nx = dx / d, nz = dz / d, vn = w.vx * nx + w.vz * nz;
    w.x = c.x + nx * r; w.z = c.z + nz * r;
    if (vn < 0) {
      w.vx -= nx * vn * 1.45; w.vz -= nz * vn * 1.45;
      const k = 1 - clamp(-vn / 60, 0, .45); w.vx *= k; w.vz *= k;
      // 正面撞上時往旁邊讓開，不會卡在柱子前面來回彈
      const side = (-nz * sin(w.yaw) + nx * -cos(w.yaw)) >= 0 ? 1 : -1, s = max(6, -vn * .35); w.vx += -nz * side * s; w.vz += nx * side * s;
      if (w.vz > -2) w.vz = -2;
      if (w.hitT <= 0) { emit(w, 'hit', { v: -vn }); w.combo = 0; w.hitT = .5; }
    }
    if (w.ground) w.y = w.height(w.x, w.z);
  }
}
/* 光：照 z 排好的，只看附近的 */
function collect(w) {
  const o = w.orbs; while (w.orbHead < o.length && o[w.orbHead].z > w.z + 8) w.orbHead++;
  for (let i = w.orbHead; i < o.length && o[i].z > w.z - 8; i++) {
    const q = o[i]; if (q.got) continue;
    const dx = q.x - w.x, dy = q.y - (w.y + 1), dz = q.z - w.z, R = w.dash > 0 ? 6.5 : 3.6;
    if (dx * dx + dy * dy * .7 + dz * dz < R * R) {
      q.got = true; w.got++; w.chain++; w.chainT = 1.6;
      w.sun = min(1, w.sun + K.ORB_SUN); const full = w.energy >= 1; w.energy = min(1, w.energy + K.ORB_ENERGY); if (!full && w.energy >= 1) emit(w, 'full');
      emit(w, 'orb', { i, chain: w.chain });
    }
  }
}
/* 拱門：越過門的平面、而且在門洞裡面才算；每道只算一次，繞過去就放棄那一道 */
function gates(w) {
  for (let i = 0; i < w.gates.length; i++) {
    const g = w.gates[i]; if (g.done) continue;
    const c = cos(g.yaw), s = sin(g.yaw), dx = w.x - g.x, dz = w.z - g.z, side = -dx * s + dz * c, lat = dx * c + dz * s;
    const was = g.side; g.side = side;
    if (was == null || !(was > 0 && side <= 0)) continue;
    g.done = true;
    if (abs(lat) < g.half) { g.passed = true; w.gate++; w.sun = min(1, w.sun + K.GATE_SUN); emit(w, 'gate', { i, n: w.gate }); }
    else emit(w, 'miss', { i });
  }
}
/* 畫面每幀呼叫：把時間切成固定步長 */
function advance(w, dt, inp) {
  w.acc += min(dt, .25); let n = 0;
  while (w.acc >= K.STEP - 1e-9) { step(w, inp); w.acc -= K.STEP; n++; if (inp.dash) inp = Object.assign({}, inp, { dash: false }); }
  return n;
}
/* 從現在的位置往前推，壓低（或飄著）會落在哪、順不順坡 */
function foresee(w, dive) {
  let { x, y, z, vx, vy, vz } = w; const h = 1 / 30; let t = 0;
  for (; t < 3; t += h) { vy -= (dive ? K.G_DIVE : vy > 0 ? K.G : K.G_AIR) * h; x += vx * h; y += vy * h; z += vz * h; if (y <= w.height(x, z)) break; }
  const q = { height: w.height }; normal(q, x, z); const v = hypot(vx, vy, vz) || 1, vn = vx * q.nx + vy * q.ny + vz * q.nz;
  return { t, good: Math.asin(clamp(-vn / v, 0, 1)) < K.PERFECT_ANGLE * .9 && vy - q.ny * vn < -.05 * v && w.airT + t > K.PERFECT_AIR + .03 };
}
/* 自動駕駛：朝下一串光／下一道門走；下坡壓低、快到稜線放開、空中看準下坡再栽下去 */
function autopilot(w, mem) {
  const v = max(w.speed, 8), look = clamp(v * 1.5, 26, 70);
  let tx = null, tz = 0, best = 1e9;
  const g = w.gates.find(q => !q.done && q.z < w.z);
  if (g && w.z - g.z < 230) { tx = g.x; tz = g.z - 4; }
  else for (let i = w.orbHead; i < w.orbs.length && w.orbs[i].z > w.z - 130; i++) {
    const q = w.orbs[i], d = w.z - q.z; if (q.got || d < look * .45) continue;
    const s = abs(d - look) + abs(q.x - w.x) * .8; if (s < best) { best = s; tx = q.x; tz = q.z; }
  }
  if (tx == null) { tz = w.z - 120; tx = w.center(tz); }
  let steer = clamp((atan2(tx - w.x, w.z - tz) - w.yaw) * 2.6, -1, 1);
  // 前面有柱子就讓開
  const fx = sin(w.yaw), fz = -cos(w.yaw);
  for (const c of w.cyl) { const dx = c.x - w.x, dz = c.z - w.z, f = dx * fx + dz * fz, l = dx * -fz + dz * fx; if (f > 0 && f < v * 1.3 && abs(l) < c.r + 3) steer = l >= 0 ? -1 : 1; }
  const at = d => w.height(w.x + fx * d, w.z + fz * d);
  let press;
  if (w.ground) {
    // 下坡壓著；上坡快到頂的前一段先蓄力，過頂前一瞬間放開，讓自己飛出去
    let top = 99; for (let d = 0; d < v * 1.1; d += 1.5) if (at(d + 1.5) < at(d) - .05) { top = d / v; break; }
    const up = at(1) - at(-2) > .1; if (up && top < .13) w.letGo = w.time + .30;
    press = w.time > (w.letGo || 0) && (up ? top < .8 : at(1.5) - at(-1.5) < -.12);
  } else {
    // 空中：先算現在栽下去會落在哪裡，落在順坡就栽，不然繼續飄
    const f = foresee(w, true); press = f.good || foresee(w, false).t < .07;
  }
  return { steer, press, dash: w.energy >= 1 && w.ground && at(30) < w.y - 2 };
}
return { K, create, start, step, advance, normal, autopilot };
});
