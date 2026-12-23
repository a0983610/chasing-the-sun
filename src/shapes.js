/* ============================================================
   shapes.js — 用距離場塑出來的遺跡：拱門、柱子、巨像、巨手、日輪（旅人和滑板在 figure.js）
   整個 shapeLib 會轉成字串丟進 Worker（見 sdf.js），所以裡面不能用外面的變數。
   ============================================================ */
window.shapeLib = function (S) {
const { sin, cos, abs, min, max, hypot, atan2, exp, pow, floor, round, PI } = Math;
/* ============ 遺跡（單位公尺，y＝0 大約是沙面，往下多做一截埋在沙裡） ============ */
let rm = 0;
const groove = (q, w, dp) => dp * exp(-(q * q) / (w * w));       // 石塊接縫：往裡凹一條
const wear = (x, y, z, k) => S.fbm(x * .16 + k * 9, y * .16, z * .16) * .95 + S.noise(x * .75, y * .75 + k * 5, z * .75) * .24;
/* 拱門：兩座往上收的塔身撐著一圈日輪，頂上七道光芒（有些斷了）。v 是第幾種殘破 */
const RAYLEN = [[9, 11.5, 13.5, 17, 13.5, 4.5, 9], [3.5, 11.5, 13.5, 17, 7, 11.5, 2.5]];
const CUT = [[31, 55, 11], [-35, 47, 12.5]];
const gate = v => (x, y, z) => {
  const cy = 30, ax = abs(x), az = abs(z), dy = y - cy, r = hypot(x, dy), a = atan2(dy, x), er = wear(x, y, z, v + 1);
  let ring = S.smax(abs(r - 28) - 5.8, az - 4.3, .7);
  const js = a / (PI / 16); ring += groove((js - round(js)) * (PI / 16) * r, .17, .34) + groove(r - 30.4, .15, .22);
  ring = max(ring, cy - 5 - y);
  const low = max(cy - y, 0), hw = 6.3 + low * .058, hz = 4.9 + low * .05, qx = abs(ax - 28) - hw;
  let py = S.smax(qx, az - hz, .7);
  const row = floor(y / 3.3), jy = y / 3.3 - row - .5, off = (row & 1) * 3.2, jx = (ax + off) / 6.4;
  py += groove((abs(jy) - .5) * 3.3, .16, .32) + (az > hz - 1 ? groove((jx - round(jx)) * 6.4, .16, .26) : groove(((z + off) / 5 - round((z + off) / 5)) * 5, .16, .26));
  py = max(py, y - cy - 1.5, -24 - y);
  // 塔身正面凹進去的長框，裡面一枚圓紋
  const fx = ax - 28, fy = y - (cy - 15);
  py = max(py, -S.box(fx, fy, az - hz - .3, 3.3, 9.6, 1.25, .25));
  const fr = hypot(fx, fy - 3.4); py = min(py, max(abs(fr - 2.1) - .34, az - hz + .15, hz - 2 - az), max(fr - .85, az - hz + .15, hz - 2 - az));
  for (let k = 0; k < 3; k++) py = min(py, max(abs(fx) - 2.3, abs(fy + 2.4 + k * 2.1) - .36, az - hz + .30, hz - 2 - az));
  let d = S.smin(ring, py, 1.1);
  // 層層的簷口
  d = min(d, S.box(ax - 28, y - cy + .6, z, hw + 1.25, 1.15, hz + 1.0, .3), S.box(ax - 28, y - cy + 2.4, z, hw + .65, .75, hz + .5, .2), S.box(ax - 28, y - 3.4, z, 6.3 + 1.55 + 1.3, 1.2, 4.9 + 1.33 + 1.1, .35));
  // 拱心石和日盤
  d = min(d, S.box(x, y - cy - 28, z, 4.1, 7.6, 5.5, .5));
  const kr = hypot(x, y - cy - 28.5); d = min(d, max(kr - 3.3, az - 6.1)); d = max(d, -max(abs(kr - 2.35) - .32, 5.5 - az));
  // 光芒
  for (let k = 0; k < 7; k++) {
    const an = PI / 2 + (3 - k) * .36, c = cos(an), s = sin(an), u = x * c + dy * s - 32, w = abs(-x * s + dy * c), L = RAYLEN[v][k];
    if (u < -3 || u > L + 3) continue; const t = max(u / 17, 0), st = L < 9 ? S.noise(x * .9, y * .9, z * .9) * 1.6 : 0;
    d = min(d, max(w - (2.0 - 1.55 * t), az - (1.9 - 1.15 * t), -u, u - L - st) * .92);
  }
  // 崩掉的地方
  const [cx, cu, cr] = CUT[v], cut = hypot(x - cx, y - cu, z * .75 - 3) - cr + S.fbm(x * .22, y * .22, z * .22 + v * 7) * 7;
  d = S.smax(d, -cut, .5) + er * .42 * (1 + .6 * exp(-low * .0)) - .12;
  // 發光的刻槽：沿著門洞內緣一圈，順著塔身往下
  const gr = y > cy - 1 ? abs(r - 24.2) : abs(ax - 24.2), gd = max(gr - .30, (y > cy - 1 ? 4.3 : hz) - .85 - az);
  d = max(d, -gd); rm = 0;                                                    // 發光在 ruins.js 的 glowLine 用同一條式子算
  return d * .86;
};
/* 柱子：帶凹槽的柱身一節一節疊起來，柱頭往外張開托著方板 */
const shaft = (x, y, z, k) => {
  const r = hypot(x, z), a = atan2(x, z), R = 3.25 - max(y, 0) * .011, q = y / 6.4, j = (q - round(q)) * 6.4;
  let d = r - R + .17 * abs(cos(a * 9)) + groove(j, .20, .34);
  d = S.smin(d, S.cyl(x, y + .2, z, 4.5, 1.1, .35), .4); return min(d, S.cyl(x, y + 7.6, z, 5.2, 6.6, .4));
};
const column = (x, y, z) => {
  let d = max(shaft(x, y, z, 0), y - 40), r = hypot(x, z);
  const t = min(max((y - 38.5) / 6, 0), 1), fl = max(r - (3.0 + 2.5 * t * t) - .16 * cos(atan2(x, z) * 9) * (1 - t), 38.5 - y, y - 44.4);
  d = S.smin(d, fl, .3); d = min(d, S.box(x, y - 45.4, z, 5.3, 1.05, 5.3, .25), S.torus(x, y - 38.3, z, 3.15, .42));
  const cut = hypot(x - 5.4, y - 46, z - 3) - 4.2 + S.fbm(x * .5, y * .5, z * .5) * 3;
  rm = 0; return (S.smax(d, -cut, .3) + wear(x, y, z, 3) * .34 - .05) * .88;
};
const broken = (x, y, z) => {
  const top = 19 + x * .85 - z * .5 + S.fbm(x * .42, y * .3, z * .42) * 6.5;
  rm = 0; return (S.smax(shaft(x, y, z, 1), (y - top) * .62, .35) + wear(x, y, z, 5) * .42 - .05) * .86;
};
/* 倒在沙上的柱子：斷成三節，錯開一點 */
const fallen = (x, y, z) => {
  let d = 99;
  for (const [c, h, oy, oz, t] of [[-11.5, 6.2, .5, 0, .03], [2.6, 5.4, .1, 1.1, -.05], [13.2, 3.6, -.5, -1.0, .16]]) {
    const u = x - c, w = z - oz - u * t, q = hypot(y - oy, w), a = atan2(y - oy, w), j = (u / 6.4 - round(u / 6.4)) * 6.4;
    d = min(d, S.smax(q - 3.1 + .17 * abs(cos(a * 9)) + groove(j, .2, .3), abs(u) - h - S.noise(u * .6, y * .7, z * .7 + c) * 1.1, .4));
  }
  rm = 0; return (d + wear(x, y, z, 8) * .38 - .05) * .86;
};
const rubble = (x, y, z) => { rm = 0;
  const d = min(S.box(x * .94 + y * .2, y - .3 - x * .12, z * .97 - x * .2, 2.3, 1.5, 1.9, .25), S.box(x - 2.9, y + .3 - z * .2, z + 1.6 + x * .3, 1.2, 1.0, 1.4, .2), S.box(x + 2.4, y + .6, z - 2.2 - y * .3, .9, .8, .9, .15));
  return (d + wear(x * 2, y * 2, z * 2, 2) * .34) * .86; };
/* 巨像：跟旅人同一個裝束的守望者，只剩胸口以上露在沙上。先用旅人的比例算，再放大 62 倍 */
const BK = 62;
const colossus = (X, Y, Z) => {
  const x0 = X / BK, y = Y / BK + 1.16, z = Z / BK, x = abs(x0), an = atan2(x0, z);
  let d = S.ell(x0, y - 1.17, z, .315, .250, .190);
  d = S.smin(d, S.cap(x, y, z, .235, 1.300, .0, .335, .98, -.03, .098, .092), .07);
  d += (sin(an * 12 + y * 16) * .0052 + sin(an * 25 - y * 8) * .0022) * min(max((1.40 - y) * 8, 0), 1);
  let co = S.ell(x0, y - 1.385, z - .004, .262, .092, .190) + sin(an * 10 + y * 22) * .0062; co = S.smin(co, S.torus(x0, y - 1.455, z + .004, .098, .050), .05);
  let h = S.ell(x, y - 1.600, z - .012, .128, .160, .150);
  h = S.smin(h, S.cap(x0, y, z, 0, 1.70, .06, 0, 1.67, .20, .066, .020), .09); h += abs(sin(hypot(y - 1.50, z + .10) * 52)) * -.0052 * min(max((z + .10) * 9, 0), 1);
  h = S.smax(h, -S.ell(x, y - 1.578, z + .120, .083, .118, .116), .016);
  d = min(S.smin(co, h, .05), S.smin(d, co, .015));
  // 面具：眉弓、鼻樑、閉著的眼、額上一枚日紋
  let m = S.smax(S.ell(x, y - 1.576, z + .056, .082, .114, .092), z + .010, .02);
  m = S.smin(m, S.cap(x, y, z, 0, 1.618, -.140, 0, 1.558, -.156, .012, .018), .018); m = S.smin(m, S.cap(x, y, z, .008, 1.626, -.138, .060, 1.616, -.112, .013, .010), .018);
  m += .010 * exp(-(pow((x - .038) / .022, 2) + pow((y - 1.596) / .013, 2)));                  // 眼窩
  m += -.007 * exp(-(pow(x / .024, 2) + pow((y - 1.516) / .011, 2))) + .007 * exp(-(pow(x / .030, 2) + pow((y - 1.534) / .009, 2)));      // 嘴：上面一道凹、下面一道凸
  d = min(d, m);
  d = min(d, max(hypot(x0, y - 1.33) - .062, abs(z + .170) - .034));
  // 石塊接縫、缺角、風化
  const q = y / .072, jj = (q - round(q)) * .072; d += .0038 * exp(-pow(jj / .0026, 2));
  const cut = hypot(x0 + .30, y - 1.44, z + .02) - .145 + S.fbm(X * .10, Y * .10, Z * .10) * .10, cut2 = hypot(x0 - .10, y - 1.79, z - .10) - .085 + S.fbm(X * .13, Y * .13, Z * .13 + 4) * .06;
  d = S.smax(S.smax(d, -cut, .008), -cut2, .006); rm = 0;
  return (d * BK + wear(X, Y, Z, 4) * .40) * .80;
};
/* 從沙裡伸出來的巨手 */
const FING = [[-4.0, 14.6, 5.0, 4.4, 3.2, -.10], [-1.35, 15.6, 5.8, 4.9, 3.6, -.03], [1.35, 15.4, 5.5, 4.7, 3.4, .04], [3.9, 14.2, 4.3, 3.7, 2.8, .13]];
const hand = (x, y, z) => {
  let d = S.box(x, y - 10, z + (y - 10) * .06, 5.1, 5.4, 1.75, 1.5);
  d = S.smin(d, S.cap(x, y, z, 0, 5, .2, 0, -9, .8, 3.1, 3.5), 2.2);
  for (const [fx, fy, a, b, c, sp] of FING) {
    let px = fx, py = fy, pz = -.3, bend = .10;
    for (const L of [a, b, c]) { const nx = px + sp * L, ny = py + cos(bend) * L, nz = pz - sin(bend) * L; d = S.smin(d, S.cap(x, y, z, px, py, pz, nx, ny, nz, 1.32, 1.12), .55); px = nx; py = ny; pz = nz; bend += .42 + abs(sp) * .4; }
  }
  d = S.smin(d, S.cap(x, y, z, 4.2, 7.4, -.4, 7.6, 10.8, -2.2, 1.7, 1.45), 1.2); d = S.smin(d, S.cap(x, y, z, 7.6, 10.8, -2.2, 8.2, 14.6, -4.4, 1.35, 1.05), .5);
  d = min(d, max(abs(hypot(x, (z - .4) * 1.02) - 3.9) - .75, abs(y - 1.6) - 1.5)); d += groove(hypot(x, y - 10) - 3.1, .22, z < 0 ? .5 : 0) + groove(hypot(x, y - 10) - 1.2, .2, z < 0 ? .4 : 0);
  const q = y / 4.1; d += groove((q - round(q)) * 4.1, .14, .24);
  const cut = hypot(x + 4.9, y - 27.5, z + 4) - 3.2 + S.fbm(x * .5, y * .5, z * .5) * 2; rm = 0;
  return (S.smax(d, -cut, .3) + wear(x, y, z, 6) * .34) * .84;
};
/* 日輪：一圈 36 節，每節 10 度。原點在節的中間，y＝往外的方向 */
const RR = 300;
const seg = (x, y, z) => {
  const r = hypot(x, y + RR), v = r - RR, th = atan2(x, y + RR), u = th * RR, az = abs(z), end = abs(u) - RR * PI / 36;
  let d = S.smax(abs(v) - 14, az - 9.5, 1.2);
  d = min(d, S.box(v + 11.5, z, 0, 5.2, 12.2, 9, .8), S.box(v - 12.4, z, 0, 3.2, 11.2, 9, .6));
  d = max(d, -S.box(v - 1.6, az - 10, 0, 7.6, 2.2, 9, .3), -S.box(v + 1, az - 9.6, 0, .55, 3.4, 9, .1));
  const q = u / 13.09, jq = (q - round(q)) * 13.09; d += groove(jq, .35, .8);
  const pr = hypot(jq > 0 ? jq - 6.5 : jq + 6.5, v - 1.6); d = min(d, max(abs(pr - 4.2) - .75, az - 9.4), max(pr - 1.7, az - 9.4));
  // 外圈的光芒，一節一道
  const t = max((v - 14) / 44, 0); d = min(d, max(abs(u) * (r / RR) - (9.5 - 8.4 * t), az - (6.5 - 4.6 * t), 13 - v, v - 58) * .9);
  d = max(d, -max(abs(u) - .8 + t * .5, v - 50, 17 - v, 4.4 - 3.2 * t - az));
  d = max(d, -max(abs(v + 11.5) - .85, 10.9 - az)); d = max(d, end + .35);
  rm = 0;
  return (d + S.fbm(x * .09, y * .09, z * .09) * 1.1 + S.noise(x * .4, y * .4, z * .4) * .25) * .86;
};
const inner = (x, y, z) => {
  const R2 = 214, r = hypot(x, y + R2), v = r - R2, u = atan2(x, y + R2) * R2, az = abs(z);
  let d = min(S.box(v, z, 0, 5.2, 5.4, 9, .7), S.box(v + 5, z, 0, 1.8, 7.2, 9, .5)); d = max(d, -max(abs(v - 1.4) - .8, 4.4 - az));
  const pet = hypot(u, v - 4) - 9.5; d = min(d, max(pet, 4 - v, az - 3.6), max(abs(pet + 1.6) - .5, 4 - v, az - 4.4));
  const e = u / 9.34; d += groove((e - round(e)) * 9.34, .3, .6); d = max(d, abs(u) - R2 * PI / 24 + .5);
  rm = 0; return (d + S.fbm(x * .12, y * .12, z * .12) * .7) * .86;
};

const stone = (fn, lo, hi, cell, ao) => ({ fn, lo, hi, cell, mat: () => rm, o: { ao: ao || cell * 3, lip: 1.25, eps: .45 } });
const all = {
  gate0: stone(gate(0), [-46, -22, -9], [46, 82, 9], .52, 1.5), gate1: stone(gate(1), [-46, -22, -9], [46, 82, 9], .52, 1.5),
  gateFar: stone(gate(0), [-46, -22, -9], [46, 82, 9], 1.5, 3),
  column: stone(column, [-6.6, -13, -6.6], [6.6, 48, 6.6], .30, .9), broken: stone(broken, [-6.6, -13, -6.6], [6.6, 28, 6.6], .30, .9),
  fallen: stone(fallen, [-20, -5, -6], [19, 6, 6], .30, .9), rubble: stone(rubble, [-5, -3.5, -5], [5.5, 4, 5], .20, .6),
  colossus: stone(colossus, [-30, -14, -17], [30, 42, 22], .52, .8), hand: stone(hand, [-9, -9, -16], [11, 34, 6], .34, 1.0),
  seg: stone(seg, [-28, -20, -13], [28, 60, 13], 1.05, 3), segFar: stone(seg, [-28, -20, -13], [28, 60, 13], 3.6, 5),
  inner: stone(inner, [-30, -12, -9], [30, 16, 9], .95, 2.5),
};
return { names: Object.keys(all), run: (name, mesh) => mesh(all[name]) };
};
