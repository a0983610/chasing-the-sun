/* ============================================================
   figure.js — 旅人和滑板的造型（距離場）、骨架、每個頂點跟哪根骨頭走（見 開發筆記 D021）
   單位公尺：腳下是原點、面向 -Z、右手邊 +X，身高約 1.8，手臂微微張開站直。
   軀幹、頭、右手、右腳分開塑，左邊用鏡像：各用各的細度，骨頭也不會互相拉扯。
   整個 figureLib 會轉成字串丟進 Worker（見 sdf.js），所以裡面不能用外面的變數。
   ============================================================ */
window.figureLib = function (S) {
const { sin, cos, abs, min, max, hypot, atan2, exp, pow, floor, sqrt, PI } = Math;
const J = {
  shR: [.166, 1.404, .012], elR: [.300, 1.160, .040], wrR: [.398, .945, -.012],
  hiR: [.088, .935, .008], knR: [.108, .525, -.022], anR: [.118, .108, .020],
};
const mir = a => [-a[0], a[1], a[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], size = a => sqrt(dot(a, a)), unit = a => { const q = 1 / size(a); return [a[0] * q, a[1] * q, a[2] * q]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], along = (a, d, t) => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
for (const k of ['sh', 'el', 'wr', 'hi', 'kn', 'an']) J[k + 'L'] = mir(J[k + 'R']);
const sat = (x, a, b) => { const t = min(max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
/* 布的皺褶：一道一道圓圓鼓起來、中間夾著窄溝，順著 v 拉長。大約 -1～1 */
const fold = (u, v, k) => abs(S.noise(u + S.noise(u * .45, v * .6, k) * .8, v * .32, k * 1.7)) * 2.4 - .8;
const capA = (p, a, b, r1, r2) => S.cap(p[0], p[1], p[2], a[0], a[1], a[2], b[0], b[1], b[2], r1, r2);
/* mat：哪種料子（顏色在 rider.js 的 LOOK）；ed：離滾邊多遠（負的是裡面那一側），金線和裡布照這個畫，才不會跟著網格鋸齒 */
let mat = 0, ed = 1;

/* ---------- 軀幹：交領上衣、纏腰、披肩 ---------- */
const hemY = an => 1.285 - .038 * cos(2 * an) - .028 * exp(-pow((abs(an) - PI) / .45, 2)) + .008 * sin(an * 5 + 1);      // 兩肩短、前後長：手抬起來時不會像兩片硬翅膀
const mantle = (X, y, z) => {                                                   // 披肩的外側；皺褶從胸口的扣環往外散開
  const x = abs(X), an = atan2(X, z), low = min(max((1.46 - y) / .20, 0), 1.25), ca = atan2(x, 1.40 - y);
  let d = S.smin(S.ell(x, max(y - 1.300, 0), z - .006, .262, .180, .166), S.cap(x, y, z, 0, 1.480, .012, .176, 1.406, .012, .078, .086), .06);
  d -= max(1.31 - y, 0) * .30 + max(1.39 - y, 0) * .32 * sat(x, .10, .24);                      // 兩側多撐開一點，手臂垂下來才不會戳穿
  const flute = cos(an * 8 + S.noise(sin(an) * 1.6, cos(an) * 1.6, y * 3) * 3.0), pull = z < 0 ? sat(-z, .02, .12) * exp(-pow(hypot(x, y - 1.39) / .15, 2)) : 0;
  return d - low * low * (.0130 * flute * (.75 + .25 * flute) + .004 * cos(an * 17 + y * 9)) - pull * .009 * fold(ca * 4.5, hypot(x, y - 1.39) * 6, 11) - (1 - low) * .004 * fold(an * 2.2 + y * 16, y * 8, 12);
};
function torso(X, y, z) {
  const x = abs(X), an = atan2(X, z); let d = 9; mat = 0; ed = 1;
  const base = S.smin(S.ell(x, y - 1.285, z - .004, .148, .190, .100), S.cap(x, y, z * 1.14, 0, 1.14, 0, 0, .965, .006, .102, .118), .09);
  // 上衣：左襟蓋過右襟，襟邊一條金線
  const lap = X * .80 - (y - 1.10) * .55 - .012;
  d = base - (z < 0 ? .007 * min(max(-lap / .010 + .5, 0), 1) * min(-z * 18, 1) : 0) + .0045 * fold(X * 15 + y * 9, y * 6 - X * 4, 3);
  if (z < 0 && lap < 0) ed = -lap;
  if (y < .972) { mat = 7; ed = 1; }
  // 纏腰：一圈一圈疊上去，邊緣有厚度
  const ys = y + .014 * sin(an + .8), q = ys * 38 + S.noise(sin(an) * 1.7, cos(an) * 1.7, 1) * .55, qf = q - floor(q), sash = S.smax(base - .012 - .010 * qf * (1 - sat(qf, .72, 1)), abs(ys - 1.024) - .056, .012) * .8;
  if (sash < d) { d = sash; mat = 6; ed = 1; }
  const cord = S.smax(base - .029, abs(ys - 1.014) - .0085, .008); if (cord < d) { d = cord; mat = 4; ed = 1; }
  const buckle = min(S.ell(X, y - 1.016, z + .140, .030, .030, .011), S.torus(X, z + .140, y - 1.016, .031, .0055)); if (buckle < d) { d = buckle; mat = 3; ed = 1; }
  const knot = S.smin(S.ell(X - .116, y - 1.016, z + .074, .034, .026, .030), S.ell(X - .132, y - .994, z + .082, .020, .030, .022), .012) + .003 * fold(y * 40, X * 20, 2); if (knot < d) { d = knot; mat = 6; ed = 1; }      // 結打在右邊（滑行時的後側），尾巴才會往後飄，不會橫過肚子
  // 左後腰一只皮囊
  const bx = X + .098, by = y - .944, bz = z - .120, bag = min(S.box(bx, by, bz, .046, .042, .022, .014), S.box(bx, by - .016, bz - .006, .049, .030, .021, .012)); if (bag < d) { d = bag; mat = 4; ed = 1; }
  // 披肩：一片有厚度的布，下襬不貼身
  const c = mantle(X, y, z), h = hemY(an), cl = S.smax(S.smax(c, -(c + .022), .006), h - y, .008) * .86;      // 太薄網格會破洞
  if (cl < d) { d = cl; mat = 1; ed = c > -.005 ? max(y - h, 0) : c; }
  // 胸口的扣環：一枚小日輪
  const cz = z + .166 + (y - 1.378) * -.35, clasp = min(S.ell(X, y - 1.378, cz, .017, .017, .012), S.torus(X, cz, y - 1.378, .029, .0055)); if (clasp < d) { d = clasp; mat = 3; ed = 1; }
  return d;
}

/* ---------- 頭：深兜帽、層層的領巾、青銅面具 ---------- */
function head(X, y, z) {
  const x = abs(X), an = atan2(X, z - .01); let d = 9; mat = 1; ed = 1;
  let h = S.ell(x, y - 1.620, z - .014, .112, .146, .136);
  h = S.smin(h, S.ell(x, y - 1.505, z - .026, .136, .095, .124), .09);                           // 往下撐開，順著落到肩上，脖子才不會細細一根
  h = S.smin(h, S.cap(x, y, z, 0, 1.706, -.010, 0, 1.694, -.134, .070, .026), .075);           // 前緣往前探，臉才會藏在影子裡
  h = S.smin(h, S.cap(x, y, z, 0, 1.664, .056, 0, 1.478, .128, .088, .070), .09);                // 後腦的布順著落到肩上；翹出來會像一張朝後的臉
  const back = sat(z, -.10, .05), a2 = atan2(y - 1.46, z + .17), rr = hypot(y - 1.46, z + .17);
  h -= back * (.0100 * fold(a2 * 5.2 + x * 4 + rr * 2, rr * 7, 4) + .0035 * fold(a2 * 13 + x * 9, rr * 12, 9)) - .004 * exp(-pow(x / .007, 2)) * back;
  const open = S.ell(x, y - 1.578, z + .152, .076 - max(1.56 - y, 0) * .10, .119, .128);
  const hood = S.smax(h, -open, .010);
  d = hood; ed = -open > h - .003 ? min(h, 0) : z < .02 ? max(open, 0) : 1;                      // 負的＝裡面那一側，shader 換成裡布的顏色（用網格換色會有鋸齒）
  // 領巾：兩圈鬆鬆地疊著，往前墜
  const n1 = S.noise(sin(an) * 1.5, cos(an) * 1.5, 4), n2 = S.noise(sin(an) * 1.7 + 5, cos(an) * 1.7, 8), k1 = .0070 * fold(cos(an) * 1.6 + y * 34, sin(an) * 1.6, 6) + .0028 * fold(cos(an) * 5 + y * 70, sin(an) * 3, 7);
  const c1 = S.torus(x * .95, y - 1.520 - .050 * cos(an) - .010 * n1, z - .004, .104 + .008 * n2, .034 + .007 * n1), c2 = S.torus(x * .90, y - 1.502 - .070 * cos(an + .15) - .010 * n2, z + .004, .124 + .010 * n1, .034 + .007 * n2);
  const scarf = min(c1, c2) - k1 + .030 * sat(z, -.03, .07); if (scarf < d) { d = scarf; mat = 9; ed = 1; }
  // 面具：眉弓、鼻樑、顴骨到下巴收尖；眼睛是兩道光，在 shader 裡畫
  const mx = x * (1 + max(1.580 - y, 0) * 4.2);
  let m = S.smax(S.ell(mx, y - 1.586, z + .026, .062, .100, .080), z + .012, .02);
  m = S.smin(m, S.cap(x, y, z, .004, 1.618, -.104, .050, 1.632, -.082, .010, .007), .014);
  m = S.smin(m, S.cap(x, y, z, 0, 1.622, -.104, 0, 1.566, -.116, .006, .0105), .014);
  m += .0055 * exp(-(pow((x - .031) / .017, 2) + pow((y - 1.603) / .010, 2)));
  if (m < d) { d = m; mat = 5; ed = 1; }
  return d * .9;
}

/* ---------- 右手：寬袖、護腕、皮手套 ---------- */
const AU = unit(sub(J.elR, J.shR)), AD = unit(sub(J.wrR, J.elR)), A1 = size(sub(J.elR, J.shR)), A2 = size(sub(J.wrR, J.elR));
const AS = unit(along([0, 0, -1], AD, AD[2])), AN = (n => n[0] < 0 ? n : [-n[0], -n[1], -n[2]])(cross(AD, AS));      // 拇指那側朝哪、手心朝哪
const CUFF = along(J.elR, AD, A2 * .40), GLOVE = along(J.elR, AD, A2 * .84);
const FINGER = [[.029, .034, .028, .010], [.0105, .038, .032, .0], [-.0085, .036, .030, -.006], [-.0265, .029, .024, -.014]];
function arm(x, y, z) {
  const p = [x, y, z], e = sub(p, J.elR), b = dot(e, AD), a = b > 0 ? A1 + b : min(dot(sub(p, J.shR), AU), A1), g = atan2(dot(e, AN), dot(e, AS)); let d = 9; mat = 0; ed = 1;
  const v = cos(g) * .9 + sin(g) * .5, A = .0028 + .0075 * exp(-pow((a - A1 + .005) / .070, 2)) + .0055 * exp(-pow((b - A2 * .38) / .035, 2));
  let s = S.smin(capA(p, J.shR, J.elR, .044, .054), capA(p, J.elR, CUFF, .054, .060), .035) - A * fold(a * 31 + v, v * 2.2, 5);
  // 肩頭那一截不做：藏在披肩底下，手一抬反而會戳出來
  s = S.smax(S.smax(s, b - A2 * .49, .020), .060 - a, .012); d = s; ed = max(A2 * .49 - b, 0) + .002;
  const f = capA(p, J.elR, J.wrR, .045, .033), bt = b / A2, br = max(f - .0035 * exp(-pow((bt - .53) / .035, 2)) - .0045 * exp(-pow((bt - .87) / .030, 2)) - .002 * exp(-pow((bt - .70) / .02, 2)), abs(bt - .70) * A2 - .045); if (br < d) { d = br; mat = 3; ed = 1; }
  const w = sub(p, J.wrR), ha = dot(w, AD), hs = dot(w, AS), hn = dot(w, AN);
  let hd = S.smin(capA(p, GLOVE, J.wrR, .0345, .0265), S.box(ha - .046, hs, hn - .002, .046, .036 - max(.03 - ha, 0) * .25, .0135, .013), .022);
  FINGER.forEach(([s0, l1, l2, sp], i) => {
    const x0 = .084 - abs(i - 1.2) * .004, x1 = x0 + l1 * .95, n1 = .003 + l1 * (.34 + i * .05), x2 = x1 + l2 * .66, n2 = n1 + l2 * .76, r = .0098 - i * .0005;
    hd = S.smin(hd, min(S.cap(ha, hs, hn, x0, s0, .002, x1, s0 + sp * .5, n1, r, r * .92), S.cap(ha, hs, hn, x1, s0 + sp * .5, n1, x2, s0 + sp * .7, n2, r * .92, r * .74)), .005);
  });
  hd = S.smin(hd, S.cap(ha, hs, hn, .016, .024, .006, .050, .047, .016, .0135, .0105), .014); hd = S.smin(hd, S.cap(ha, hs, hn, .050, .047, .016, .080, .050, .024, .0105, .0080), .004);
  if (hd < d) { d = hd; mat = 4; ed = 1; }
  return d * .92;
}

/* ---------- 右腳：收口的寬褲、綁腿、軟靴 ---------- */
const LD = unit(sub(J.anR, J.knR)), L2 = size(sub(J.anR, J.knR)), BLOUSE = along(J.knR, LD, L2 * .36), SHIN = along(J.knR, LD, L2 * .28);
function leg(x, y, z) {
  const p = [x, y, z], e = sub(p, J.knR), b = dot(e, LD), g = atan2(e[0], e[2]); let d = 9; mat = 7; ed = 1;
  const v = cos(g) * .9 + sin(g) * .5, gather = sat(b, -.02, L2 * .40), knee = exp(-pow((b + .01) / .075, 2));
  // 大腿根特意做瘦：那一段永遠蓋在長衣底下，照真的粗細做，抬腿時會從布裡鼓出來
  let t = S.smin(capA(p, J.hiR, J.knR, .054, .082),capA(p, J.knR, BLOUSE, .080, .073), .05);
  t -= .0040 * fold(b * 13 + v * 2, v * 2, 7) * (1 - gather) + .0045 * knee * fold(b * 30 + v, v * 2, 2) + gather * (1 - sat(b, L2 * .28, L2 * .40)) * .0060 * cos(g * 9 + S.noise(cos(g) * 2, sin(g) * 2, b * 9) * 2);
  d = S.smax(t, b - L2 * .41, .022);
  const calf = S.smin(capA(p, SHIN, J.anR, .056, .041), S.ell(x - .112, y - .368, z - .004, .047, .10, .047), .04), q = b * 33 + g / (2 * PI);      // 綁腿：斜斜一圈一圈往上纏
  const tie = S.smax(calf - .0105, abs(b - L2 * .425) - .0095, .007) * .85; if (tie < d) { d = tie; mat = 4; }      // 褲腳束一條皮繩
  const wrap = S.smax(calf - .0060 * (q - floor(q)), L2 * .37 - b, .01) * .85; if (wrap < d) { d = wrap; mat = 10; }
  let boot = S.smin(S.cap(x, y, z, .117, .182, .016, .118, .100, .020, .050, .044), S.ell(x - .119, y - .060, z - .034, .036, .054, .048), .03);
  boot = S.smin(boot, S.cap(x, y, z, .118, .090, .004, .124, .046, -.102, .042, .029), .03); boot = S.smin(boot, S.ell(x - .1255, y - .040, z + .128, .039, .027, .062), .03);
  boot -= .003 * exp(-pow((y - .105) / .035, 2)) * fold(y * 60 + z * 20, x * 30, 6);
  const cuff = S.torus((x - .117) * .98, y - .186, z - .016, .047, .0125) + .002 * fold(cos(g) * 3, y * 30 + sin(g) * 2, 3);
  boot = S.smax(S.smin(boot, cuff, .008), .013 - y, .006); boot = min(boot, max(S.ell(x - .121, y - .018, z + .052, .046, .10, .142), abs(y - .019) - .0065));      // 鞋底多出一圈
  if (boot < d) { d = boot; mat = y < .027 ? 11 : 4; }
  const strap = max(S.cap(x, y, z, .117, .140, .018, .118, .108, .018, .0515, .0495), abs(y - .124 + z * .22) - .010); if (strap < d) { d = strap; mat = 11; }
  return d * .92;
}

/* ---------- 滑板：板頭像船首翹起、板尾燕尾；兩條皮帶扣住靴子 ---------- */
const BL = .93, FEET = [[-.012, -.300, -.80], [.012, .270, -1.42]];                  // 腳放哪（x、z）、朝哪（轉幾弧度），rider.js 擺姿勢也用這個
const deckY = z => .024 + .205 * pow(max(-z - .36, 0) / .57, 2.3) + .045 * pow(max(z - .60, 0) / .33, 2);
const halfW = z => { const u = abs(z) / BL; return (z < 0 ? .150 * pow(max(1 - pow(u, 2.3), 0), .74) : .150 * pow(max(1 - pow(u, 4.5), 0), .5) * (1 - .14 * u)) * (1 - .07 * exp(-z * z * 12)); };
function board(x, y, z) {
  const q = abs(x), y0 = deckY(z), w = halfW(z), yy = y - y0 + q * q * .35; mat = 12; ed = w - q;
  const end = max(abs(z) - BL, (z - BL + .105 - q * 1.15) * .66);
  let d = S.smax(S.smax(q - w, abs(yy) - .0105, .010), end, .010) * .74;
  const rail = S.smax(sqrt((q - w + .007) * (q - w + .007) + yy * yy) - .0145, end, .008) * .70; if (rail < d) d = rail;      // 板緣包銅：顏色在 shader 裡照離邊多遠畫
  const fin = S.smax(abs(x) - .006, max(abs(z - .60 + (y - y0) * .6) - .075, y - y0, y0 - .050 - y), .004); if (fin < d) { d = fin; mat = 3; }
  for (const [fx, fz, yaw] of FEET) {
    const c = cos(yaw), s = sin(yaw), dx = x - fx, dz = z - fz, a = -(dx * s + dz * c), b = dx * c - dz * s;       // a＝腳尖方向、b＝腳的左右
    const pad = max(S.box(a - .035, b, 0, .135, .056, 9, .05), abs(yy - .0125) - .0045); if (pad < d) { d = pad; mat = 11; }
    const r = sqrt(b * b / (.055 * .055) + yy * yy / (.094 * .094)), st = S.smax(S.smax((abs(r - 1) * .055 - .0055) * .7, abs(a - .052 - yy * .12) - .017, .004), -yy, .004); if (st < d) { d = st; mat = 4; }
  }
  return d;
}

/* ---------- 每個頂點跟哪根骨頭走：每一塊只跟自己的骨頭，關節附近慢慢換手 ----------
   0骨盆 1腰 2胸 3頭 4帽尖 5左上臂 6左前臂 7左手 8右上臂 9右前臂 10右手 11左大腿 12左小腿 13左腳 14右大腿 15右小腿 16右腳 */
const bisect = (a, b) => unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]]), KN = bisect(unit(sub(J.knR, J.hiR)), LD), EN = bisect(AU, AD);
function weigh(part, x, y, z, m) {
  const p = [x, y, z];
  if (part === 'arm') { const w1 = sat(dot(sub(p, J.elR), EN), -.045, .045), w2 = sat(dot(sub(p, J.wrR), AD), -.022, .016); return [8, 1 - w1, 9, w1 * (1 - w2), 10, w1 * w2]; }
  if (part === 'leg') { const w0 = sat(y, .86, 1.0), w1 = sat(dot(sub(p, J.knR), KN), -.065, .065), w2 = sat(J.anR[1] + .045 - y, -.030, .030); return w1 > 0 ? [14, 1 - w1, 15, w1 * (1 - w2), 16, w1 * w2] : [14, 1 - w0, 0, w0, 15, 0]; }
  if (part === 'head') { const h = sat(y, 1.455, 1.555), t = h * sat(z + (y - 1.6) * .15, .085, .230); return [2, 1 - h, 3, h - t, 4, t]; }
  const c = sat(y, 1.06, 1.20), b = 1 - sat(y, .955, 1.055), u = m === 0 ? .4 * sat(abs(x), .11, .20) * sat(y, 1.25, 1.33) : .82 * sat(abs(x), .055, .190) * sat(y, 1.15, 1.20) * (1 - .4 * sat(y, 1.42, 1.49));      // 披肩的兩側跟著手臂走，袖子才不會戳出來；上衣只跟一點
  return u > 0 ? [2, c - u, x < 0 ? 5 : 8, u, 1, 1 - c] : [2, c, 1, 1 - c - b, 0, b];
}
function dress(part, fn, m) {
  const n = m.P.length / 3; m.ed = new Float32Array(n); if (part !== 'board') { m.bi = new Float32Array(n * 3); m.bw = new Float32Array(n * 3); }
  for (let i = 0; i < n; i++) {
    const x = m.P[i * 3], y = m.P[i * 3 + 1], z = m.P[i * 3 + 2]; fn(x, y, z); m.ids[i] = mat; m.ed[i] = min(ed, .2);
    if (m.bi) { const w = weigh(part, x, y, z, mat); for (let k = 0; k < 3; k++) { m.bi[i * 3 + k] = w[k * 2]; m.bw[i * 3 + k] = w[k * 2 + 1]; } }
  }
  return m;
}
const all = {
  torso: { fn: torso, lo: [-.35, .78, -.26], hi: [.35, 1.60, .26], cell: .0080, o: { ao: .026, lip: 1.5, eps: .35 } },
  head: { fn: head, lo: [-.19, 1.36, -.20], hi: [.19, 1.81, .29], cell: .0060, o: { ao: .024, lip: 1.5, eps: .35 } },
  arm: { fn: arm, lo: [.07, .72, -.12], hi: [.52, 1.50, .13], cell: .0062, o: { ao: .014, lip: 1.4, eps: .35 } },
  leg: { fn: leg, lo: [-.03, -.01, -.22], hi: [.23, 1.06, .13], cell: .0070, o: { ao: .018, lip: 1.4, eps: .35 } },
  board: { fn: board, lo: [-.20, -.06, -.98], hi: [.20, .27, .98], cell: .0085, o: { ao: .016, lip: 1.5, eps: .3 } },
};
return { names: Object.keys(all), run: (name, mesh) => { const s = all[name]; return dress(name, s.fn, mesh(Object.assign({ mat: () => mat }, s))); }, J, FEET, PALM: AN, hemY, mantle, weigh };
};
