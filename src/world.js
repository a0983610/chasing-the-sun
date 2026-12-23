/* ============================================================
   world.js — 旅程的佈局：路線、七道拱門、光的線、遺跡擺哪裡、每一段的天氣
   跟 rules.js 一樣不碰 three，node 可以直接測。同一個種子、同一片沙丘，擺出來一定一樣。
   s＝從起點往前走了幾公尺（s = startZ - z）。
   ============================================================ */
(function (root, make) {
  const api = make();
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.World = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
'use strict';
const { sin, cos, abs, hypot, atan2, PI, max, min } = Math;
const LEN = 6600;
const smooth = (a, b, x) => { const t = min(max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/* 五段風景：名字給畫面上的字用 */
const STAGES = [
  { s: 0, name: '金色沙海' }, { s: 1480, name: '沉睡的巨像' }, { s: 2380, name: '沙鰩之徑' },
  { s: 3330, name: '沙暴' }, { s: 4420, name: '餘燼' }, { s: 5900, name: '日輪' },
];
const STORM = [3330, 3560, 4230, 4430];           // 沙暴：開始、最濃、還是最濃、散開
const stormAt = s => smooth(STORM[0], STORM[1], s) * (1 - smooth(STORM[2], STORM[3], s));
const stageAt = s => { let k = 0; for (let i = 0; i < STAGES.length; i++) if (s >= STAGES[i].s) k = i; return k; };

const SPAN = 2048;                                // 沙丘每隔幾公尺重複一次（高度圖的大小）
function make(height, seed) {
  seed = seed || 7; const R = rng(seed);
  /* 每張圖從沙海的不同地方出發、走不同的彎，一路上遇到的就是另一片沙丘，不用重新烘焙（見 開發筆記 D020） */
  const CX = Math.round((R() - .5) * SPAN), CZ = Math.round((R() - .5) * SPAN);
  const ra = 36 * PI / 180, RD = 580, ringAz = atan2(sin(ra) * RD, LEN + 125 + cos(ra) * RD);      // 太陽在前方偏右 36 度；從起點看，日輪在哪個方向
  /* 站在這裡往那個方向看，沙丘最高擋到多高（高度除以距離） */
  const block = (x, z, az, far) => { const y = height(x, z) + 1; let m = -1; for (let d = 6; d < far; d += max(3, d * .04)) m = max(m, (height(x + sin(az) * d, z - cos(az) * d) - y) / d); return m; };
  const hidden = (x, z) => max(block(x, z, ra, 400) - .05, 0) * 400 + max(block(x, z, ringAz, 2000) - .012, 0) * 800;      // 太陽和日輪被擋住就扣分
  /* 起點：附近最適合當海報的稜線——站得高、前面一大片往下，而且看得到太陽和遠方的日輪 */
  let best = -1e9, X0 = CX, Z0 = CZ;
  for (let z = CZ - 260; z <= CZ + 260; z += 4) for (let x = CX - 260; x <= CX + 260; x += 4) {
    const h = height(x, z);
    const drop = h - height(x, z - 42), back = h - height(x, z + 16), far = h - height(x, z - 110), side = abs(height(x + 14, z) - height(x - 14, z));
    let v = h * .5 + min(drop, 18) * 1.6 + min(far, 24) * .5 - abs(back - 2) * 1.2 - side * .5;
    if (v > best) v -= hidden(x, z);              // 比較花時間，有機會贏的才算
    if (v > best) { best = v; X0 = x; Z0 = z; }
  }
  // 站到稜線上
  { let bh = -1e9, bz = Z0; for (let z = Z0 - 10; z <= Z0 + 10; z += .5) { const h = height(X0, z) - hidden(X0, z); if (h > bh) { bh = h; bz = z; } } Z0 = bz; }

  let bendA, bendB;                                 // 大彎、小彎從哪裡開始
  const center = z => {
    const s = Z0 - z, w = smooth(60, 520, s) * (1 - smooth(5900, 6500, s));
    return X0 + w * (150 * sin(s / 620 + bendA) + 62 * sin(s / 263 + bendB));
  };
  const dirAt = z => atan2(center(z - 20) - center(z + 20), 40);               // 路線在這裡朝哪（yaw）
  const steep = () => { let m = 0; for (let s = 0; s <= LEN; s += 20) m = max(m, abs(dirAt(Z0 - s))); return m; };
  do { bendA = R() * PI * 2; bendB = R() * PI * 2; } while (steep() > .46);     // 頭尾收回中線時可能彎得太急，重抽

  /* 七道拱門：在預定位置前後找一塊平一點、高一點的地方 */
  const gates = [];
  [660, 1480, 2380, 3300, 4200, 5060, 5880].forEach((s0, i) => {
    let bv = -1e9, bs = s0;
    for (let s = s0 - 70; s <= s0 + 70; s += 5) {
      const z = Z0 - s, x = center(z), h = height(x, z), tilt = abs(height(x - 24, z) - height(x + 24, z)), up = height(x, z + 45) - h;
      const v = h * .25 - tilt * .8 - max(up, 0) * .6 - abs(s - s0) * .02; if (v > bv) { bv = v; bs = s; }
    }
    const z = Z0 - bs, x = center(z);
    gates.push({ x, z, yaw: dirAt(z), half: 21, s: bs, n: i + 1 });
  });

  /* 柱子、巨像、碎塊。sink：往沙裡埋多深 */
  const props = [], cyl = [];
  const put = (type, s, lat, o) => {
    const z = Z0 - s, x = center(z) + lat, p = Object.assign({ type, x, z, s, yaw: R() * PI * 2, tilt: 0, tiltDir: 0, scale: 1, sink: 0 }, o);
    p.y = height(x, z) - p.sink; props.push(p); return p;
  };
  const column = (type, s, lat, o) => { const p = put(type, s, lat, o); if (p.type !== 'fallen') cyl.push({ x: p.x, z: p.z, r: 3.5 * p.scale, top: p.y + (p.type === 'column' ? 46 : 22) * p.scale }); return p; };
  const g = i => gates[i].s;
  // 第一段：很空，只有遠遠幾根斷柱給尺度
  column('broken', 330, 74, { scale: .8, sink: 4, tilt: .10, tiltDir: 1 });
  column('broken', 356, 118, { scale: .7, sink: 6, tilt: .22, tiltDir: 2.6 });
  column('column', 1060, -92, { scale: .9, sink: 6, tilt: .07, tiltDir: .4 });
  put('fallen', 1095, -60, { scale: .9, yaw: 1.2, sink: 0 });
  // 第二段：半埋的列柱，中間躺著巨像
  for (let s = g(1) + 70, k = 0; s < g(2) - 60; s += 52, k++) for (const side of [-1, 1]) {
    const mid = (g(1) + g(2)) / 2; if (side < 0 && abs(s - mid) < 120) continue;
    const r = R(), lat = side * (33 + R() * 7), t = r < .52 ? 'column' : r < .82 ? 'broken' : 'fallen';
    column(t, s + R() * 8, t === 'fallen' ? lat * 1.35 : lat, { scale: .82 + R() * .16, sink: 5 + R() * 9, tilt: R() * .13, tiltDir: R() * 6.28 });
    if (R() < .5) put('rubble', s + 14 + R() * 20, lat * (1.1 + R() * .6), { scale: .6 + R() * 1.1 });
  }
  { const m = (g(1) + g(2)) / 2; put('colossus', m, -74, { yaw: -1.85, tilt: .15, tiltDir: 5.2, sink: 8, scale: 1.25 }); put('hand', m - 96, -42, { yaw: -2.5, tilt: .12, tiltDir: 1, sink: 3 });
    cyl.push({ x: center(Z0 - m) - 74, z: Z0 - m, r: 27, top: 1e3 }, { x: center(Z0 - m + 96) - 42, z: Z0 - m + 96, r: 6.5, top: 1e3 }); }
  // 第三段：沙鰩出沒，只留零星的柱子當影子
  for (const [s, l] of [[g(2) + 210, 70], [g(2) + 470, -84], [g(2) + 700, 62]]) column(R() < .5 ? 'column' : 'broken', s, l, { scale: .9, sink: 7, tilt: .12, tiltDir: R() * 6.28 });
  // 沙暴裡：路邊的斷柱從霧裡冒出來
  for (let s = g(3) + 110; s < g(4) - 60; s += 95) column(R() < .5 ? 'broken' : 'column', s, (R() < .5 ? -1 : 1) * (26 + R() * 16), { scale: .75 + R() * .2, sink: 5, tilt: R() * .2, tiltDir: R() * 6.28 });
  // 第五段：斜斜插在沙裡的碎片
  for (let s = g(4) + 260; s < g(5) + 700; s += 150) { const l = (R() < .5 ? -1 : 1) * (45 + R() * 60); column(R() < .6 ? 'broken' : 'column', s, l, { scale: .7 + R() * .5, sink: 6, tilt: .1 + R() * .28, tiltDir: R() * 6.28 }); }
  // 最後：整整齊齊兩排，一路排到日輪
  for (let s = g(6) + 60; s < LEN - 40; s += 54) for (const side of [-1, 1]) column('column', s, side * 38, { scale: 1, sink: 5, yaw: 0 });
  // 門邊的碎塊
  gates.forEach(q => { for (const side of [-1, 1]) for (let k = 0; k < 3; k++) put('rubble', q.s - 18 + R() * 44, side * (24 + R() * 26), { scale: .5 + R() * 1.2 }); });
  // 門柱也會擋人
  gates.forEach(q => { for (const side of [-1, 1]) cyl.push({ x: q.x + cos(q.yaw) * side * 27.5, z: q.z + sin(q.yaw) * side * 27.5, r: 6.4, top: 1e3 }); });

  /* 光：稜線後面照著飛的弧線排，其他地方貼著坡面排 */
  const orbs = [], path = s => { const z = Z0 - s; return center(z) + 20 * sin(s / 97) + 9 * sin(s / 41 + 1); };
  const H = s => height(path(s), Z0 - s);
  const clear = (x, z) => cyl.every(c => hypot(c.x - x, c.z - z) > c.r + 4);
  const add = (s, y, kind) => { const x = path(s), z = Z0 - s; if (clear(x, z)) orbs.push({ x, y, z, kind }); };
  let s = 95, last = 60;
  while (s < LEN - 90) {
    const h = H(s), isTop = h >= H(s - 5) && h > H(s + 5) && h >= H(s - 12) && h - H(s + 45) > 6;
    if (isTop && s - last > 26) {
      const v = 35; let vy = v * min(max((h - H(s - 12)) / 12, 0), .32) + 1.5, y = h + 1.2, q = s;
      for (let t = 0, k = 0; t < 4 && k < 14; k++) { if (k > 0 && y < H(q) + 1.2) break; add(q, max(y, H(q) + 1.2), 1); const dt = .19; vy -= 13 * dt; y += vy * dt; q += v * dt; t += dt; }
      last = q; s = q + 8; continue;
    }
    if (s - last > 46) {
      // 前面 60 公尺內沒有稜線才排貼地的線
      let top = false; for (let k = 6; k < 58; k += 4) if (H(s + k) > H(s + k - 4) && H(s + k) > H(s + k + 4) && H(s + k) - H(s + k + 40) > 6) top = true;
      if (!top) { for (let k = 0; k < 8; k++) add(s + k * 6.5, H(s + k * 6.5) + 1.15, 0); last = s + 52; s = last; continue; }
    }
    s += 2;
  }
  orbs.sort((a, b) => b.z - a.z);
  // 抵達後停下來的地方：終點再過去一點、往太陽那邊看出去最開闊的稜線
  let rest = null, rv = -1e9;
  for (let s = LEN + 60; s <= LEN + 190; s += 3) for (let l = -48; l <= 48; l += 4) {
    const x = X0 + l, z = Z0 - s, h = height(x, z); let m = -1; for (let d = 5; d < 330; d *= 1.25) m = max(m, (height(x + sin(ra) * d, z - cos(ra) * d) - h) / d);
    const flat = abs(height(x + 1.5, z) - height(x - 1.5, z)) + abs(height(x, z + 1.5) - height(x, z - 1.5)), v = h * .3 - max(m + .06, 0) * 160 - flat * 5 - abs(l) * .04; if (v > rv) { rv = v; rest = { x, z }; }
  }
  // 日輪：站在那裡往太陽的方向（前方偏右 36 度）看，太陽剛好在圓環中間
  const ring = { x: rest.x + sin(ra) * RD, z: rest.z - cos(ra) * RD, yaw: 27 * PI / 180, y: height(rest.x, rest.z) + 124 };
  return { seed, ring, rest, startX: X0, startZ: Z0, len: LEN, endZ: Z0 - LEN, center, dirAt, gates, props, cyl, orbs, path };
}
return { make, LEN, STAGES, STORM, stormAt, stageAt, rng };
});
