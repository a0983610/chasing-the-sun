/* ============================================================
   cloth.js — 會飄的布：披風、長衣下襬、腰帶尾巴共用同一套模擬（見 開發筆記 D021）
   一件布分左右兩半，前 weld 列縫在一起，再往下就分開：披風的燕尾、長衣的後開衩都是這樣來的。
   座標跟著旅人的位置走、方向是世界的方向。第 0 列釘在身上，每格由 rider.js 給位置。
   ============================================================ */
(function () {
'use strict';
const T = THREE, G = window.G;
const { sin, cos, min, max, sqrt, hypot } = Math;

/* o：cols（偶數）、rows、weld（-1＝兩半完全分開）、wrap（繞身體一圈的布：最外側兩邊也縫到第幾列）
      rest(u, v, side) 攤平時的位置 [離中線多遠, 往下多長]（u 0 中線～1 外側、v 0 領口～1 下襬、side -1 左 1 右）
      wind 吃多少風、heavy 多重（預設 1）、spread 被風往兩側撐多少、flap 抖多大、caps 會撞到哪幾個膠囊、pad 離身體多遠、under 穿在哪件布底下、belt 不翻過哪個膠囊的高度、
      iter 每步拉幾次、skip 每拉幾次查一次碰撞（預設 2） */
G.Cloth = function (scene, o, material) {
  const W = o.cols, H = o.rows, h = W / 2, weld = o.weld, N = W * H, X = new Float32Array(N * 3), Y = new Float32Array(N * 3), NR = new Float32Array(N * 3);
  const side = i => i < h ? -1 : 1, uOf = i => i < h ? (h - 1 - i) / (h - 1) : (i - h) / (h - 1);
  const flat = (u, v, s) => { const r = o.rest(u, v, s); return [r[0] * s, r[1]]; }, rest = (i, j) => flat(uOf(i), j / (H - 1), side(i));
  const wrap = o.wrap || -1, left = (i, j) => i === 0 ? (j <= wrap ? W - 2 : 0) : i === h ? (j <= weld ? h - 2 : h) : i - 1, right = (i, j) => i === W - 1 ? (j <= wrap ? 1 : i) : i === h - 1 ? (j <= weld ? h + 1 : h - 1) : i + 1;

  /* ----- 布的拉力：橫、直、斜、隔一格（抗折）、隔六格（撐開，不會捲成一條） ----- */
  const list = [], link = (i, j, k, l, st) => { const a = rest(i, j), b = rest(k, l); list.push(j * W + i, l * W + k, hypot(a[0] - b[0], a[1] - b[1]), st); };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const e = i < h ? h : W;
    if (j < H - 1) link(i, j, i, j + 1, 1);
    if (j < H - 2) link(i, j, i, j + 2, o.bend || .16);
    if (i < e - 1) link(i, j, i + 1, j, 1);
    if (i < e - 1 && j < H - 1) { link(i, j, i + 1, j + 1, .5); link(i + 1, j, i, j + 1, .5); }
    if (i < e - 2) link(i, j, i + 2, j, .30);
    if (i < e - 6 && j > 1) link(i, j, i + 6, j, .12);
  }
  for (let j = 1; j <= weld; j++) { link(h - 2, j, h + 1, j, .30); if (h > 4) link(h - 4, j, h + 3, j, .12); }
  for (let j = 1; j <= wrap; j++) list.push(j * W + 1, j * W + W - 2, rest(0, j)[0] * -2 / (h - 1), .30);      // 前襟縫合處的左右兩格
  const C = new Float32Array(list), pin = new Float32Array(W * 3), far = new Float32Array(N), sN = new Float32Array(N), lat = new Float32Array(N);
  const nl = new Int32Array(N), nr = new Int32Array(N), nu = new Int32Array(N), nd = new Int32Array(N);
  let wide = 0; for (let i = 0; i < W; i++) wide = max(wide, Math.abs(rest(i, H - 1)[0]));
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const q = j * W + i, a = rest(i, j), b = rest(i, 0); far[q] = hypot(a[0] - b[0], a[1] - b[1]) * 1.03; sN[q] = j / (H - 1); lat[q] = a[0] / wide * sN[q];
    nl[q] = (j * W + left(i, j)) * 3; nr[q] = (j * W + right(i, j)) * 3; nu[q] = (max(j - 1, 0) * W + i) * 3; nd[q] = (min(j + 1, H - 1) * W + i) * 3;
  }

  /* 穿在另一件布底下（長衣在披風裡面）：記住每個點上面蓋著哪一格，待會跑到外面就推回來 */
  const lid = new Int32Array(N).fill(-1); let lidSide = 1;
  function findLid(U, E) {
    const Z = U.X, M = U.NR, a = E.caps[0].a, last = (U.weld + 4) * U.W; let s = 0;
    for (let i = U.W * 2; i < U.W * 3; i++) s += M[i * 3] * (Z[i * 3] - a.x) + M[i * 3 + 1] * (Z[i * 3 + 1] - a.y) + M[i * 3 + 2] * (Z[i * 3 + 2] - a.z);
    lidSide = s < 0 ? -1 : 1;                                                    // 法線哪一邊是朝外
    for (let q = W; q < N; q++) {
      if (uOf(q % W) > .55) continue;                                            // 前襟不在披風底下
      const k = q * 3, x = X[k], y = X[k + 1], z = X[k + 2]; let best = .05, at = -1;
      for (let c = U.W; c < last; c++) { const dx = Z[c * 3] - x, dy = Z[c * 3 + 1] - y, dz = Z[c * 3 + 2] - z, d = dx * dx + dy * dy + dz * dz; if (d < best) { best = d; at = c; } }
      lid[q] = at * 3;
    }
  }

  /* 走一小步。每格走好幾次、每次上千個點，這裡不用 Math.hypot（在 V8 裡比 sqrt 慢很多，見 D013） */
  const CP = new Float32Array(16 * 9);
  let time = 0, spread = 1, tick = 0;
  function step(dt, E) {
    time += dt;
    const h2 = dt * dt, damp = o.damp || .986, wx = E.wind.x * o.wind, wy = E.wind.y * o.wind, wz = E.wind.z * o.wind, wl = sqrt(wx * wx + wy * wy + wz * wz) || 1, ux = -wz / wl, uz = wx / wl, ax0 = E.acc.x, ay0 = E.acc.y + 9.8 * (o.heavy || 1), az0 = E.acc.z, fl = o.flap;
    // 布的左右跟風的左右對上
    const pe = (W - 1) * 3; spread = (pin[pe] - pin[0]) * -wz + (pin[pe + 2] - pin[2]) * wx > 0 ? 1 : -1;
    for (let q = 0, k = 0; q < N; q++, k += 3) {
      const l = nl[q], r = nr[q], u = nu[q], d = nd[q], ax = X[r] - X[l], ay = X[r + 1] - X[l + 1], az = X[r + 2] - X[l + 2], bx = X[d] - X[u], by = X[d + 1] - X[u + 1], bz = X[d + 2] - X[u + 2];
      const nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax, s = 1 / (sqrt(nx * nx + ny * ny + nz * nz) || 1); NR[k] = nx * s; NR[k + 1] = ny * s; NR[k + 2] = nz * s;
    }
    for (let j = 1; j < H; j++) for (let i = 0; i < W; i++) {
      const q = j * W + i, k = q * 3, s = sN[q], vx = (X[k] - Y[k]) / dt, vy = (X[k + 1] - Y[k + 1]) / dt, vz = (X[k + 2] - Y[k + 2]) / dt;
      // 風：一波一波往下襬傳，布才會真的在飄，不是一片板子；左右兩條尾巴錯開，不會同手同腳
      const ph = time * 11.5 - s * 7.5 + i * .13 + (i < h ? 0 : 1.9), g1 = (sin(ph) * .5 + sin(ph * 1.73 + 1.3 + i * .21) * .32 + sin(time * 3.1 + i * .35) * .3) * fl * (.55 + .75 * s);
      const rx = wx * (1 + g1 * .16) + ux * g1 * wl * .46 - vx, ry = wy + sin(ph * .87 + 2 + i * .3) * wl * .24 * fl - vy, rz = wz * (1 + g1 * .16) + uz * g1 * wl * .46 - vz;
      const nx = NR[k], ny = NR[k + 1], nz = NR[k + 2], dn = (rx * nx + ry * ny + rz * nz) * 5.2, sp = lat[q] * wl * o.spread * spread;
      const px = X[k], py = X[k + 1], pz = X[k + 2];
      X[k] += (px - Y[k]) * damp + (nx * dn + rx * .55 - ax0 + ux * sp) * h2; X[k + 1] += (py - Y[k + 1]) * damp + (ny * dn + ry * .55 - ay0) * h2; X[k + 2] += (pz - Y[k + 2]) * damp + (nz * dn + rz * .55 - az0 + uz * sp) * h2;
      Y[k] = px; Y[k + 1] = py; Y[k + 2] = pz;
    }
    // 膠囊攤平：起點、方向、1／長度平方、起點的半徑、到終點變粗多少
    // 順便量出包住全部膠囊的方框：飄在身後的那一大片碰不到人，看一眼方框就跳過
    let x0 = 9, y0 = 9, z0 = 9, x1 = -9, y1 = -9, z1 = -9;
    for (const c of o.caps) { const s = E.caps[c], a = s.a, b = s.b, r = max(s.r, s.r0) + o.pad; x0 = min(x0, a.x - r, b.x - r); y0 = min(y0, a.y - r, b.y - r); z0 = min(z0, a.z - r, b.z - r); x1 = max(x1, a.x + r, b.x + r); y1 = max(y1, a.y + r, b.y + r); z1 = max(z1, a.z + r, b.z + r); }
    let nc = 0; for (const c of o.caps) { const s = E.caps[c], k = nc++ * 9, ex = s.b.x - s.a.x, ey = s.b.y - s.a.y, ez = s.b.z - s.a.z; CP[k] = s.a.x; CP[k + 1] = s.a.y; CP[k + 2] = s.a.z; CP[k + 3] = ex; CP[k + 4] = ey; CP[k + 5] = ez; CP[k + 6] = 1 / (ex * ex + ey * ey + ez * ez); CP[k + 7] = s.r0 + o.pad; CP[k + 8] = s.r - s.r0; } nc *= 9;
    const U = o.under; if (U && tick++ % 4 === 0) findLid(U, E);
    const belt = o.belt >= 0 ? E.caps[o.belt] : null; let hx = 0, hy = 0, hz = 0; if (belt) { hx = belt.b.x - belt.a.x; hy = belt.b.y - belt.a.y; hz = belt.b.z - belt.a.z; const s = 1 / sqrt(hx * hx + hy * hy + hz * hz); hx *= s; hy *= s; hz *= s; }
    const gx = E.gN.x, gy = E.gN.y, gz = E.gN.z, lift = E.lift - .03;
    for (let it = 0; it < o.iter; it++) {
      for (let k = 0; k < W * 3; k++) X[k] = pin[k];
      for (let c = 0; c < C.length; c += 4) {
        const a = C[c] * 3, b = C[c + 1] * 3, dx = X[b] - X[a], dy = X[b + 1] - X[a + 1], dz = X[b + 2] - X[a + 2], L = sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const pa = C[c] < W, pb = C[c + 1] < W; if (pa && pb) continue;
        const f = (L - C[c + 2]) / L * C[c + 3] * (pa || pb ? 1 : .5);
        if (!pa) { X[a] += dx * f; X[a + 1] += dy * f; X[a + 2] += dz * f; }
        if (!pb) { X[b] -= dx * f; X[b + 1] -= dy * f; X[b + 2] -= dz * f; }
      }
      for (let j = 1; j <= weld; j++) { const a = (j * W + h - 1) * 3; for (let c = 0; c < 3; c++) X[a + c] = X[a + 3 + c] = (X[a + c] + X[a + 3 + c]) * .5; }
      for (let j = 1; j <= wrap; j++) { const a = j * W * 3, b = a + (W - 1) * 3; for (let c = 0; c < 3; c++) X[a + c] = X[b + c] = (X[a + c] + X[b + c]) * .5; }
      if ((o.iter - 1 - it) % (o.skip || 2) === 0) for (let q = W, k = W * 3; q < N; q++, k += 3) {
        // 離釘住的那一點不能比布本身長：猛然加速時布才不會像橡皮筋
        const p = q % W * 3, tx = X[k] - pin[p], ty = X[k + 1] - pin[p + 1], tz = X[k + 2] - pin[p + 2], t2 = tx * tx + ty * ty + tz * tz; if (t2 > far[q] * far[q]) { const f = far[q] / sqrt(t2) - 1; X[k] += tx * f; X[k + 1] += ty * f; X[k + 2] += tz * f; }
        const l = lid[q]; if (l >= 0) { const Z = U.X, M = U.NR, nx = M[l] * lidSide, ny = M[l + 1] * lidSide, nz = M[l + 2] * lidSide, d = (X[k] - Z[l]) * nx + (X[k + 1] - Z[l + 1]) * ny + (X[k + 2] - Z[l + 2]) * nz + .016; if (d > 0) { X[k] -= nx * d; X[k + 1] -= ny * d; X[k + 2] -= nz * d; } }
        if (X[k] > x0 && X[k] < x1 && X[k + 1] > y0 && X[k + 1] < y1 && X[k + 2] > z0 && X[k + 2] < z1) for (let c = 0; c < nc; c += 9) {
          const ex = CP[c + 3], ey = CP[c + 4], ez = CP[c + 5], qx = X[k] - CP[c], qy = X[k + 1] - CP[c + 1], qz = X[k + 2] - CP[c + 2];
          let t = (qx * ex + qy * ey + qz * ez) * CP[c + 6]; t = t < 0 ? 0 : t > 1 ? 1 : t; const rr = CP[c + 7] + CP[c + 8] * t, cx = qx - ex * t, cy = qy - ey * t, cz = qz - ez * t, d2 = cx * cx + cy * cy + cz * cz;
          if (d2 < rr * rr) { const d = sqrt(d2) || 1e-5, f = (rr - d) / d; X[k] += cx * f; X[k + 1] += cy * f; X[k + 2] += cz * f; }
        }
        if (belt) { const d = (X[k] - pin[p]) * hx + (X[k + 1] - pin[p + 1]) * hy + (X[k + 2] - pin[p + 2]) * hz + .004; if (d > 0) { X[k] -= hx * d; X[k + 1] -= hy * d; X[k + 2] -= hz * d; } }      // 不會翻到腰帶上面
        const gd = X[k] * gx + X[k + 1] * gy + X[k + 2] * gz + lift;             // 不穿進沙裡
        if (gd < 0) { X[k] -= gx * gd; X[k + 1] -= gy * gd; X[k + 2] -= gz * gd; Y[k] += (X[k] - Y[k]) * .3; Y[k + 2] += (X[k + 2] - Y[k + 2]) * .3; }
      }
    }
  }
  /* 重新鋪好：從釘住的地方順著 dir 甩出去，out 讓它往外張一點 */
  function reset(dir, out) {
    let cx = 0, cy = 0, cz = 0; for (let p = 0; p < W * 3; p += 3) { cx += pin[p] / W; cy += pin[p + 1] / W; cz += pin[p + 2] / W; }
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const k = (j * W + i) * 3, p = i * 3, L = far[j * W + i], rx = pin[p] - cx, ry = pin[p + 1] - cy, rz = pin[p + 2] - cz, q = out / (hypot(rx, ry, rz) || 1);
      X[k] = Y[k] = pin[p] + (dir.x + rx * q) * L; X[k + 1] = Y[k + 1] = pin[p + 1] + (dir.y + ry * q) * L; X[k + 2] = Y[k + 2] = pin[p + 2] + (dir.z + rz * q) * L;
    }
  }

  /* ----- 畫出來的網格：格子補成兩倍密（Catmull-Rom），輪廓才圓順 ----- */
  const fw = 2 * h - 1, FW = fw * 2, FH = 2 * H - 1, FN = FW * FH, rp = new Float32Array(FN * 3), rn = new Float32Array(FN * 3), row = new Float32Array(H * FW * 3), aR = new Float32Array(FN * 2), aE = new Float32Array(FN * 2), ix = [];
  const fl = new Int32Array(FN), fr = new Int32Array(FN), fu = new Int32Array(FN), fd = new Int32Array(FN), mid = new Int32Array(H * FW * 4).fill(-1);
  const uF = f => f < fw ? 1 - f / (fw - 1) : (f - fw) / (fw - 1), sF = f => f < fw ? -1 : 1;
  for (let j = 0; j < H; j++) for (let f = 0; f < FW; f++) {
    const s = f < fw ? 0 : 1, g = f - s * fw, c = (g >> 1) + s * h, m = (j * FW + f) * 4;
    if (g & 1) { mid[m] = j * W + left(c, j); mid[m + 1] = j * W + c; mid[m + 2] = j * W + c + 1; mid[m + 3] = j * W + right(c + 1, j); } else mid[m + 1] = j * W + c;
  }
  // 邊界：外側往下、下襬往內、開衩往上，每個頂點記下離邊多遠、沿著邊走了多長（畫滾邊用）
  const edges = [-1, 1].map(s => { const p = []; for (let j = 0; j < FH; j++) p.push(flat(1, j / (FH - 1), s)); for (let f = fw - 2; f >= 0; f--) p.push(flat(f / (fw - 1), 1, s)); for (let j = FH - 2; j >= max(weld * 2, 0); j--) p.push(flat(0, j / (FH - 1), s)); return p; });
  for (let j = 0; j < FH; j++) for (let f = 0; f < FW; f++) {
    const q = j * FW + f, s = sF(f), p = flat(uF(f), j / (FH - 1), s), E = edges[s < 0 ? 0 : 1], w = j <= weld * 2, wf = j <= wrap * 2; aR.set(p, q * 2);
    let best = 9, at = 0, run = 0; for (let k = 1; k < E.length; k++) { const a = E[k - 1], b = E[k], ex = b[0] - a[0], ey = b[1] - a[1], L = hypot(ex, ey) || 1e-6, t = min(max(((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (L * L), 0), 1), d = hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t); if (d < best) { best = d; at = run + L * t; } run += L; }
    aE[q * 2] = best; aE[q * 2 + 1] = at;
    fl[q] = (j * FW + (f === 0 ? (wf ? FW - 2 : 0) : f === fw ? (w ? fw - 2 : fw) : f - 1)) * 3; fr[q] = (j * FW + (f === FW - 1 ? (wf ? 1 : f) : f === fw - 1 ? (w ? fw + 1 : f) : f + 1)) * 3; fu[q] = (max(j - 1, 0) * FW + f) * 3; fd[q] = (min(j + 1, FH - 1) * FW + f) * 3;
    if (f !== fw - 1 && f !== FW - 1 && j < FH - 1) ix.push(q, q + FW, q + 1, q + 1, q + FW, q + FW + 1);
  }
  const g = new T.BufferGeometry(), ap = new T.BufferAttribute(rp, 3).setUsage(T.DynamicDrawUsage), an = new T.BufferAttribute(rn, 3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position', ap); g.setAttribute('normal', an); g.setAttribute('aR', new T.BufferAttribute(aR, 2)); g.setAttribute('aE', new T.BufferAttribute(aE, 2)); g.setIndex(ix);
  const VERT = 'attribute vec2 aR,aE; varying vec3 vP,vN; varying vec2 vR,vE; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normal; vR=aR; vE=aE; gl_Position=projectionMatrix*viewMatrix*w; }';
  const mesh = new T.Mesh(g, G.mat(Object.assign({ side: T.DoubleSide, vertexShader: VERT }, material))); mesh.userData.depthMat = G.depthMat(VERT, {});
  mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; scene.add(mesh); G.shadows.add(mesh, 0);
  function show(pos) {
    for (let q = 0, m = 0, k = 0; q < H * FW; q++, m += 4, k += 3) {
      const b = mid[m + 1] * 3; if (mid[m] < 0) { row[k] = X[b]; row[k + 1] = X[b + 1]; row[k + 2] = X[b + 2]; continue; }
      const a = mid[m] * 3, c = mid[m + 2] * 3, d = mid[m + 3] * 3; for (let e = 0; e < 3; e++) row[k + e] = (9 * (X[b + e] + X[c + e]) - X[a + e] - X[d + e]) / 16;
    }
    const w3 = FW * 3;
    for (let j = 0; j < H; j++) { const r = j * w3; for (let k = 0; k < w3; k++) rp[2 * r + k] = row[r + k]; if (j < H - 1) { const a = max(j - 1, 0) * w3, d = min(j + 2, H - 1) * w3; for (let k = 0; k < w3; k++) rp[2 * r + w3 + k] = (9 * (row[r + k] + row[r + w3 + k]) - row[a + k] - row[d + k]) / 16; } }
    for (let q = 0, k = 0; q < FN; q++, k += 3) {
      const l = fl[q], r = fr[q], u = fu[q], d = fd[q], ax = rp[r] - rp[l], ay = rp[r + 1] - rp[l + 1], az = rp[r + 2] - rp[l + 2], bx = rp[d] - rp[u], by = rp[d + 1] - rp[u + 1], bz = rp[d + 2] - rp[u + 2];
      const nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax, s = 1 / (sqrt(nx * nx + ny * ny + nz * nz) || 1); rn[k] = nx * s; rn[k + 1] = ny * s; rn[k + 2] = nz * s;
    }
    ap.needsUpdate = true; an.needsUpdate = true; mesh.matrix.makeTranslation(pos.x, pos.y, pos.z); mesh.matrixWorld.copy(mesh.matrix);
  }
  return { mesh, pin, X, NR, W, H, weld, caps: o.caps, step, reset, show };
};
})();
