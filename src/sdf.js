/* ============================================================
   sdf.js — 距離場塑形，再轉成網格（人物、遺跡共用，見 開發筆記 D007、D013、D021）
   形狀函式 fn(x,y,z) 回傳離表面多遠（裡面是負的）。圓滑融接、挖洞、缺角都是距離的加減。
   sdfCore 不用任何外面的東西，整個函式轉成字串丟進 blob Worker 平行跑（file:// 不能載 Worker 檔，見 D004）。
   ============================================================ */
(function () {
'use strict';
function sdfCore() {
const { sqrt, abs, min, max, hypot, floor } = Math;
/* ---------- 形狀 ---------- */
const S = {
  smin(a, b, k) { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; },
  smax(a, b, k) { const h = max(k - abs(a - b), 0) / k; return max(a, b) + h * h * k * 0.25; },
  box(x, y, z, bx, by, bz, r) {
    const qx = abs(x) - bx + r, qy = abs(y) - by + r, qz = abs(z) - bz + r;
    return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - r;
  },
  ell(x, y, z, rx, ry, rz) {
    const k0 = hypot(x / rx, y / ry, z / rz), k1 = hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
    return k1 < 1e-9 ? -min(rx, ry, rz) : k0 * (k0 - 1) / k1;
  },
  /* 兩頭粗細不同的膠囊 */
  cap(px, py, pz, ax, ay, az, bx, by, bz, r1, r2) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, qx = px - ax, qy = py - ay, qz = pz - az;
    const t = min(max((qx * dx + qy * dy + qz * dz) / (dx * dx + dy * dy + dz * dz), 0), 1);
    return hypot(qx - dx * t, qy - dy * t, qz - dz * t) - (r1 + (r2 - r1) * t);
  },
  torus(x, y, z, R, r) { return hypot(hypot(x, z) - R, y) - r; },          // 躺平的甜甜圈（軸是 y）
  cyl(x, y, z, r, h, k) {                                                   // 直立圓柱，半高 h，圓角 k
    const a = hypot(x, z) - r + k, b = abs(y) - h + k; return min(max(a, b), 0) + hypot(max(a, 0), max(b, 0)) - k;
  },
};
/* 立體雜訊（值雜訊），塑形用 */
const H = new Float32Array(4096);
{ let s = 20261222; for (let i = 0; i < 4096; i++) { s = (s * 16807) % 2147483647; H[i] = s / 1073741823.5 - 1; } }
const hs = (x, y, z) => H[(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 7 & 4095];
S.noise = function (x, y, z) {
  const X = floor(x), Y = floor(y), Z = floor(z);
  let u = x - X, v = y - Y, w = z - Z;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = hs(X, Y, Z), b = hs(X + 1, Y, Z), c = hs(X, Y + 1, Z), d = hs(X + 1, Y + 1, Z);
  const e = hs(X, Y, Z + 1), f = hs(X + 1, Y, Z + 1), g = hs(X, Y + 1, Z + 1), h = hs(X + 1, Y + 1, Z + 1);
  const p = a + (b - a) * u, q = c + (d - c) * u, r = e + (f - e) * u, s = g + (h - g) * u;
  const m = p + (q - p) * v, n = r + (s - r) * v;
  return m + (n - m) * w;
};
S.fbm = (x, y, z) => S.noise(x, y, z) * 0.55 + S.noise(x * 2.1 + 7, y * 2.1, z * 2.1) * 0.3 + S.noise(x * 4.3, y * 4.3 + 3, z * 4.3) * 0.15;

/* ---------- 轉網格：先用大格跳過離表面很遠的地方，再用 surface nets 抽出表面，最後把頂點拉回真正的表面 ---------- */
function mesh(sh) {
  const { fn, lo, hi, cell } = sh, o = sh.o || {}, idOf = sh.mat;
  const B = 8;
  const n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / cell / B) * B + 1);
  const [nx, ny, nz] = n, sxy = nx * ny, d = new Float32Array(nx * ny * nz);
  const R = B * cell * 0.5 * 1.733 * (o.lip || 1.15) + cell * 2;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = fn(lo[0] + (i + B / 2) * cell, lo[1] + (j + B / 2) * cell, lo[2] + (k + B / 2) * cell), far = abs(c) > R;
    const k1 = min(k + B, nz), j1 = min(j + B, ny), i1 = min(i + B, nx);
    for (let kk = k; kk < k1; kk++) for (let jj = j; jj < j1; jj++) {
      let p = kk * sxy + jj * nx + i;
      for (let ii = i; ii < i1; ii++) d[p++] = far ? c : fn(lo[0] + ii * cell, lo[1] + jj * cell, lo[2] + kk * cell);
    }
  }
  const id = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const off = [0, 1, nx, nx + 1, sxy, sxy + 1, sxy + nx, sxy + nx + 1], v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const p = k * sxy + j * nx + i; let mask = 0;
    for (let c = 0; c < 8; c++) if ((v[c] = d[p + off[c]]) < 0) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, m = 0;
    for (let e = 0; e < 12; e++) {
      const a = E[e][0], b = E[e][1];
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const t = v[a] / (v[a] - v[b]);
      x += (a & 1) + ((b & 1) - (a & 1)) * t; y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; m++;
    }
    id[p] = pos.length / 3;
    pos.push(lo[0] + (i + x / m) * cell, lo[1] + (j + y / m) * cell, lo[2] + (k + z / m) * cell);
  }
  const quad = (a, b, c, e, flip) => { if (a < 0 || b < 0 || c < 0 || e < 0) return; if (flip) idx.push(a, c, b, b, c, e); else idx.push(a, b, c, b, e, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const p = k * sxy + j * nx + i, s = d[p] < 0;
    if (s !== d[p + 1] < 0) quad(id[p - nx - sxy], id[p - sxy], id[p - nx], id[p], !s);
    if (s !== d[p + nx] < 0) quad(id[p - 1 - sxy], id[p - sxy], id[p - 1], id[p], s);
    if (s !== d[p + sxy] < 0) quad(id[p - 1 - nx], id[p - nx], id[p - 1], id[p], !s);
  }
  // 拉回真正的表面、算法線和遮蔽
  const N = pos.length / 3, P = new Float32Array(pos), nor = new Float32Array(N * 3), ao = new Float32Array(N), e = cell * (o.eps || 0.5);
  const grad = (x, y, z) => {
    const a = fn(x + e, y - e, z - e), b = fn(x - e, y - e, z + e), c = fn(x - e, y + e, z - e), f = fn(x + e, y + e, z + e);
    let gx = a - b - c + f, gy = -a - b + c + f, gz = -a + b - c + f; const l = hypot(gx, gy, gz) || 1; return [gx / l, gy / l, gz / l];
  };
  const as = o.ao || cell * 3;
  for (let i = 0; i < N; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], g = grad(x, y, z);
    for (let r = 0; r < 2; r++) { const q = min(max(fn(x, y, z), -cell), cell) * 0.9; x -= g[0] * q; y -= g[1] * q; z -= g[2] * q; }
    g = grad(x, y, z);
    let oc = 0, w = 1;
    for (let r = 1; r <= 4; r++) { const h = as * r * r * 0.5; oc += max(h - fn(x + g[0] * h, y + g[1] * h, z + g[2] * h), 0) / h * w; w *= 0.72; }
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; nor[i * 3] = g[0]; nor[i * 3 + 1] = g[1]; nor[i * 3 + 2] = g[2];
    ao[i] = min(max(1 - oc * 0.36, 0.04), 1);
  }
  // 三角形的正面朝外：抽出來的方向本來就一致，只要整批決定要不要翻（一片一片看法線翻，凹槽附近會翻錯、破洞）
  let vote = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const A = idx[t] * 3, B1 = idx[t + 1] * 3, C = idx[t + 2] * 3, ux = P[B1] - P[A], uy = P[B1 + 1] - P[A + 1], uz = P[B1 + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2];
    vote += (uy * vz - uz * vy) * nor[A] + (uz * vx - ux * vz) * nor[A + 1] + (ux * vy - uy * vx) * nor[A + 2] < 0 ? -1 : 1;
  }
  if (vote < 0) for (let t = 0; t < idx.length; t += 3) { const q = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = q; }
  if (o.vote) o.vote(vote, idx.length / 3);
  // 每個頂點是哪種料子（有給 mat 才算）
  let ids = null;
  if (idOf) { ids = new Uint8Array(N); for (let i = 0; i < N; i++) { fn(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); ids[i] = idOf(); } }
  return { P, nor, ao, ids, idx: N > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
}
return { S, mesh };
}

/* 一次算好幾個形狀：開幾個 Worker 分著做，做完回報進度；開不起來就在原地算 */
const T = THREE, G = window.G, LIBS = [window.shapeLib, window.figureLib];
G.figure = window.figureLib(sdfCore().S);                   // 旅人的骨架和披肩的形狀，擺姿勢、掛披風要用
G.meshAll = async function (names, progress) {
  const out = {}, t0 = performance.now(); let done = 0;
  const toGeo = m => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(m.P, 3)); g.setAttribute('normal', new T.BufferAttribute(m.nor, 3)); g.setAttribute('aAO', new T.BufferAttribute(m.ao, 1));
    g.setIndex(new T.BufferAttribute(m.idx, 1)); g.userData.ids = m.ids;
    if (m.ed) g.setAttribute('aEd', new T.BufferAttribute(m.ed, 1));
    if (m.bi) { g.setAttribute('aBone', new T.BufferAttribute(m.bi, 3)); g.setAttribute('aWt', new T.BufferAttribute(m.bw, 3)); }
    g.computeBoundingSphere(); return g;
  };
  const got = (name, m) => { out[name] = toGeo(m); progress(++done / names.length); };
  const here = async list => { const c = sdfCore(), L = LIBS.map(f => f(c.S)); for (const n of list) { got(n, L.find(l => l.names.includes(n)).run(n, c.mesh)); await new Promise(r => setTimeout(r)); } };
  let url;
  try {
    const src = `'use strict';const c=(${sdfCore.toString()})();const L=[${LIBS.map(String).join(',')}].map(f=>f(c.S));onmessage=e=>{const m=L.find(l=>l.names.includes(e.data)).run(e.data,c.mesh);postMessage({name:e.data,m},[m.P.buffer,m.nor.buffer,m.ao.buffer,m.idx.buffer]);};`;
    url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const queue = names.slice(), n = Math.min(queue.length, Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 2)));
    await Promise.all(Array.from({ length: n }, () => new Promise((ok, bad) => {
      const w = new Worker(url), next = () => { const q = queue.shift(); if (!q) { w.terminate(); ok(); } else w.postMessage(q); };
      w.onmessage = e => { got(e.data.name, e.data.m); next(); };
      w.onerror = e => { w.terminate(); bad(new Error(e.message)); };
      next();
    })));
  } catch (e) {
    console.warn('Worker 不能用，改在主執行緒算：' + e.message);
    await here(names.filter(n => !out[n]));
  } finally { if (url) URL.revokeObjectURL(url); }
  G.meshMs = performance.now() - t0;
  return out;
};
})();
