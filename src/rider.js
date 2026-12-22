/* ============================================================
   rider.js — 旅人：距離場塑形的身體（骨架帶動）、滑板、布料模擬的披風（見 開發筆記 D013）
   身體的座標：腳下是原點、面向 -Z、右手邊 +X，身高約 1.75。
   Rider.update(dt, s)：s 只看狀態（位置、朝向、壓低、騰空…），不管規則。
   ============================================================ */
(function () {
'use strict';
const T = THREE, G = window.G;
const { sin, cos, abs, min, max, hypot, sqrt, atan2, exp, PI } = Math;
const Rider = G.Rider = {};

/* ---------- 站直時的關節 ---------- */
const J = {
  shL: [-.185, 1.375, 0], elL: [-.335, 1.145, .03], wrL: [-.455, .930, -.03], haL: [-.490, .845, -.055],
  hiL: [-.085, .900, 0], knL: [-.120, .500, -.03], anL: [-.140, .110, .02],
};
const mir = a => [-a[0], a[1], a[2]];
for (const k of ['sh', 'el', 'wr', 'ha', 'hi', 'kn', 'an']) J[k + 'R'] = mir(J[k + 'L']);
const PELVIS = [0, .93, 0], CHEST = [0, 1.06, 0], NECK = [0, 1.45, 0];

const NB = 13;     // 0骨盆 1胸 2頭 3左上臂 4左前臂 5右上臂 6右前臂 7左大腿 8左小腿 9右大腿 10右小腿 11左腳 12右腳
function paint(geo, colors) {
  const ids = geo.userData.ids, c = new Float32Array(ids.length * 4);
  for (let i = 0; i < ids.length; i++) c.set(colors[ids[i]], i * 4);
  geo.setAttribute('aCol', new T.BufferAttribute(c, 4));                       // rgb＝顏色、a＝料子（<.5 布、~1 金屬、2 發光）
}

/* ---------- 材質：布、皮、青銅同一支 shader ---------- */
const LIT = G.GLSL.lit = `
/* 站在沙海裡的物件怎麼受光：太陽（含沙丘影子）、藍紫的天光、腳下整片亮沙的反光、逆光的邊 */
vec3 litObject(vec3 alb,vec3 N,vec3 V,vec3 P,float ao,float gloss,float metal,float wrap,float shOut,float above){
  vec4 S=textureLod(uShadeTex,tileUV(P.xz),1.); float hor=S.z-max(above,0.)*.012;       // above：離沙面多高，越高越容易照到太陽
  float sh=shOut*duneShadow(hor);
  vec3 L=uSunDir; float nl=dot(N,L), d=max((nl+wrap)/(1.+wrap),0.); d*=d*wrap+1.-wrap;
  vec3 H=normalize(L+V); float NH=max(dot(N,H),0.), NV=max(dot(N,V),0.), F=pow(1.-NV,4.);
  float up=N.y*.5+.5;
  vec3 amb=mix(uBounce*1.5+uSunCol*.045*(.35+.65*duneShadow(S.z)),uAmbUp*1.05,smoothstep(.1,.95,up))+uHorSun*.13*max(dot(N.xz,uSunAz),0.)+uHorAway*.10*max(-dot(N.xz,uSunAz),0.);
  vec3 c=alb*(uSunCol*sh*d+amb*ao)*(1.-metal*.75);
  vec3 spec=mix(vec3(.045),alb*1.5,metal);
  c+=spec*uSunCol*sh*pow(NH,mix(8.,90.,gloss))*mix(.5,5.5,gloss)*step(0.,nl);
#ifdef ROUGH
  vec3 env=mix(uBounce*2.2+uSunCol*.05,uSkyMid,smoothstep(-.2,.4,N.y));      // 石頭幾乎不反光，不用認真算倒影
#else
  vec3 R=reflect(-V,N); vec3 env=R.y>0.?skyBase(R):mix(uBounce*2.2+uSunCol*.05,skyBase(vec3(R.x,.02,R.z)),exp(R.y*5.));
#endif
  c+=env*(spec*(.25+.75*metal)+F*.10)*ao*mix(.35,1.,gloss);
  c+=(alb*.6+.05)*uSunCol*F*sh*(.35+max(dot(-V,L),0.)*1.6)*smoothstep(-.6,.2,nl);
  vec3 ML=vec3(-.700,.420,.578); c+=alb*uMoonCol*1.4*max(dot(N,ML)*.7+.3,0.)+F*uMoonCol*.25;
  return c;
}
`;
const SKIN_V = `
attribute vec3 aBone,aWt; attribute vec4 aCol; attribute float aAO; uniform mat4 uB[${NB}];
varying vec3 vP,vN,vB; varying vec4 vC; varying float vA;
void main(){
  mat4 M=uB[int(aBone.x)]*aWt.x+uB[int(aBone.y)]*aWt.y+uB[int(aBone.z)]*aWt.z;
  vec4 w=modelMatrix*(M*vec4(position,1.)); vP=w.xyz; vB=position; vC=aCol; vA=aAO;
  vN=mat3(modelMatrix)*(mat3(M)*normal); gl_Position=projectionMatrix*viewMatrix*w;
}`;
const RIGID_V = `
attribute vec4 aCol; attribute float aAO; varying vec3 vP,vN,vB; varying vec4 vC; varying float vA;
void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vB=position; vC=aCol; vA=aAO; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*w; }`;
const BODY_F = LIT + `
varying vec3 vP,vN,vB; varying vec4 vC; varying float vA; uniform float uDash;
void main(){
#ifdef BOARD
  float bw=.158*sqrt(max(1.-pow(abs(vB.z/1.02),3.2),0.))*(1.-.10*exp(-vB.z*vB.z*8.6));
  float line=smoothstep(.0085,.0045,abs(abs(vB.x)-bw*.56))*step(.3,vN.y+.6)*smoothstep(.98,.90,abs(vB.z)); float inlay=smoothstep(.004,.002,abs(abs(fract(vB.z*6.)-.5)*.16-abs(vB.x)-.012))*step(abs(vB.x),.05);
#endif
  vec3 N=normalize(vN), V=normalize(uCam-vP), alb=vC.rgb; float metal=step(.75,vC.a)*step(vC.a,1.5), glow=step(1.5,vC.a);
  // 布紋、金屬的刮痕：站直時的座標上算，跟著身體走
  vec3 q=vB*230.; float weave=sin(q.x+q.z)*sin(q.y)*.5+.5;
  float n=texture2D(uNoise,vB.xy*3.1+vB.z*2.).r, n2=texture2D(uNoise,vB.zy*9.+vB.x*5.).a;
  alb*=mix(.80+.28*weave,1.,metal)*(.72+.56*n);
  alb=mix(alb,alb*.45,metal*smoothstep(.50,.72,n2)*.8);
  N=normalize(N+(vec3(n2,n,weave)-.5)*mix(.16,.10,metal));
  // 褲腳、袍角沾的沙
  float dust=smoothstep(.62,.08,vB.y)*(.45+.5*n); alb=mix(alb,vec3(.46,.29,.17),dust*.55*(1.-metal*.5));
  float sh=propShadow(vP+N*.012);
  vec3 c=litObject(alb,N,V,vP,vA,mix(.12,.62,metal),metal,mix(.18,0.,metal),sh,vP.y-uRider.y);
  c+=glow*vec3(3.6,2.1,.75)*(.55+uDash*3.);
#ifdef BOARD
  c=mix(c,c*.35,inlay); c+=line*vec3(2.6,1.30,.38)*(.42+uDash*4.);
#endif
  gl_FragColor=vec4(applyFog(c,vP),0.);
}`;

/* ---------- 披風 ---------- */
const CW = 25, CH = 34, CLEN = 1.62;
const CAPE_F = LIT + `
varying vec3 vP,vN; varying vec2 vU; uniform float uDash;
void main(){
  vec2 u=vU; // x 0～1 左到右、y 0～1 領口到下襬
  float edge=min(u.x,1.-u.x), hem=1.-u.y;
  float fr=texture2D(uNoise,vec2(u.x*3.7,.31)).b*.5+texture2D(uNoise,vec2(u.x*1.3,.77)).r;
  if(hem<(fr-.55)*.055) discard;                                     // 下襬磨得毛毛的
  vec3 V=normalize(uCam-vP), N0=normalize(vN), N=gl_FrontFacing?N0:-N0;
  float wv=sin(u.x*1900.)*sin(u.y*2300.)*.5+.5, n=texture2D(uNoise,u*vec2(1.7,2.3)).r, th=texture2D(uNoise,u*vec2(26.,3.)).a;
  vec3 alb=mix(vec3(.350,.030,.030),vec3(.215,.016,.026),n)*(.80+.10*wv+.30*th);
  // 金線：兩側和下襬的邊、背上的日輪紋
  float px=.0035;
  float band=smoothstep(px,-px,abs(edge-.030)-.008)+smoothstep(px,-px,abs(edge-.052)-.0022)*.9;
  float hb=smoothstep(px,-px,abs(hem-.075)-.010)+smoothstep(px,-px,abs(hem-.105)-.0025);
  float zig=abs(fract(u.x*22.)-.5)*.034; hb+=smoothstep(px,-px,abs(hem-.128-zig)-.0024);
  hb*=step(.052,edge); band*=step(.062,hem);
  vec2 p=(u-vec2(.5,.52))*vec2(1.18,1.42); float r=length(p), a=atan(p.y,p.x);
  float sun=smoothstep(px,-px,abs(r-.150)-.0062)+smoothstep(px,-px,abs(r-.118)-.0025)+smoothstep(px,-px,r-.040);
  float ray=smoothstep(.10,.06,abs(fract(a*16./6.2831853)-.5)*r*4.)*smoothstep(.164,.170,r)*smoothstep(.236-.030*step(.5,fract(a*8./6.2831853)),.222-.030*step(.5,fract(a*8./6.2831853)),r);
  float gold=clamp(band+hb+sun+ray,0.,1.)*(.62+.38*th)*smoothstep(.25,.45,n+.2);
  if(!gl_FrontFacing){ alb*=.72; gold*=.25; }
  alb=mix(alb,vec3(.66,.40,.13),gold);
  N=normalize(N+vec3(th-.5,wv-.5,n-.5)*.10);
  float sh=propShadow(vP+N*.03);
  vec3 c=litObject(alb,N,V,vP,.92-.25*(1.-smoothstep(0.,.16,u.y)),mix(.05,.55,gold),gold*.8,.22,sh,vP.y-uRider.y);
  // 逆光時整片布透出顏色，邊緣絨絨的亮
  float hor=textureLod(uShadeTex,tileUV(vP.xz),1.).z-max(vP.y-uRider.y,0.)*.012, sd=duneShadow(hor);
  float thru=max(-dot(N,uSunDir),0.)*.75+.12, fw=pow(max(dot(-V,uSunDir),0.),3.);
  c+=vec3(.46,.078,.030)*uSunCol*sd*thru*(.24+.60*fw)*(1.-gold*.85)*(.62+.55*th);
  c+=vec3(.50,.16,.09)*uSunCol*sd*pow(1.-max(dot(N,V),0.),3.5)*(.10+.30*fw);
  c+=(gold*vec3(3.4,1.75,.45)+vec3(.30,.05,.02))*uDash*(.6+.4*sin(uTime*9.-u.y*14.));
  gl_FragColor=vec4(applyFog(c,vP),0.);
}`;

Rider.build = function (scene, geos) {
  const uB = [], uDash = { value: 0 };
  for (let i = 0; i < NB; i++) uB.push(new T.Matrix4());
  const root = Rider.root = new T.Group(); root.matrixAutoUpdate = false; scene.add(root);
  const bg = geos.body;
  paint(bg, [[.052, .070, .098, 0], [.285, .024, .027, 0], [.50, .40, .29, 0], [.62, .36, .15, 1], [.13, .075, .045, .2], [.9, .6, .2, 2]]);
  const bu = { uB: { value: uB }, uDash };
  const bm = Rider.body = new T.Mesh(bg, G.mat({ uniforms: bu, vertexShader: SKIN_V, fragmentShader: BODY_F }));
  bm.userData.depthMat = G.depthMat(SKIN_V, bu);
  const pg = geos.board;
  paint(pg, [[.155, .080, .045, 1], [.9, .55, .2, 2]]);
  const pm = Rider.board = new T.Mesh(pg, G.mat({ uniforms: { uDash }, vertexShader: RIGID_V, fragmentShader: BODY_F, defines: { BOARD: 1 } }));
  pm.userData.depthMat = G.depthMat(RIGID_V, {});
  for (const m of [bm, pm]) { m.frustumCulled = false; m.matrixAutoUpdate = false; root.add(m); G.shadows.add(m, 0); }

  /* ----- 披風的布 ----- */
  const N = CW * CH, X = new Float32Array(N * 3), Y = new Float32Array(N * 3), NR = new Float32Array(N * 3);
  const cons = [];                                                   // a, b, 長度, 硬度
  const wAt = j => .60 + 1.18 * Math.pow(j / (CH - 1), .85), dy = CLEN / (CH - 1);
  const link = (i, j, k, l, st) => {
    const x1 = (i / (CW - 1) - .5) * wAt(j), x2 = (k / (CW - 1) - .5) * wAt(l), y1 = j * dy, y2 = l * dy;
    cons.push(j * CW + i, l * CW + k, hypot(x1 - x2, y1 - y2), st);
  };
  for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
    if (i < CW - 1) link(i, j, i + 1, j, 1);
    if (j < CH - 1) link(i, j, i, j + 1, 1);
    if (i < CW - 1 && j < CH - 1) { link(i, j, i + 1, j + 1, .5); link(i + 1, j, i, j + 1, .5); }
    if (i < CW - 2) link(i, j, i + 2, j, .30);
    if (i < CW - 6 && j > 2) link(i, j, i + 6, j, .10);
    if (j < CH - 2) link(i, j, i, j + 2, .16);
  }
  const C = new Float32Array(cons), pins = [];
  for (let i = 0; i < CW; i++) { const a = (i / (CW - 1) - .5) * 2 * 1.78; pins.push([sin(a) * .212, 1.437 - .030 * abs(sin(a)), .010 + cos(a) * .152]); }
  const RW = CW * 2 - 1, RH = CH * 2 - 1, RN = RW * RH, rp = new Float32Array(RN * 3), rn = new Float32Array(RN * 3), uv = new Float32Array(RN * 2), ix = [];
  for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
    uv[(j * RW + i) * 2] = i / (RW - 1); uv[(j * RW + i) * 2 + 1] = j / (RH - 1);
    if (i < RW - 1 && j < RH - 1) { const a = j * RW + i; ix.push(a, a + RW, a + 1, a + 1, a + RW, a + RW + 1); }
  }
  const cg = new T.BufferGeometry();
  const ap = new T.BufferAttribute(rp, 3).setUsage(T.DynamicDrawUsage), an = new T.BufferAttribute(rn, 3).setUsage(T.DynamicDrawUsage);
  cg.setAttribute('position', ap); cg.setAttribute('normal', an); cg.setAttribute('uv', new T.BufferAttribute(uv, 2)); cg.setIndex(ix);
  const CV = 'varying vec3 vP,vN; varying vec2 vU; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normal; vU=uv; gl_Position=projectionMatrix*viewMatrix*w; }';
  const cape = Rider.cape = new T.Mesh(cg, G.mat({ side: T.DoubleSide, uniforms: { uDash }, vertexShader: CV, fragmentShader: CAPE_F }));
  cape.userData.depthMat = G.depthMat(CV, {});
  cape.frustumCulled = false; cape.matrixAutoUpdate = false; scene.add(cape); G.shadows.add(cape, 0);

  /* ----- 擺姿勢 ----- */
  const M4 = () => new T.Matrix4(), V3 = (a) => new T.Vector3().fromArray(a || [0, 0, 0]);
  const eul = new T.Euler(0, 0, 0, 'YXZ'), qt = new T.Quaternion(), t1 = V3(), t2 = V3(), t3 = V3(), m1 = M4(), m2 = M4(), one = new T.Vector3(1, 1, 1);
  const about = (out, pos, bind, y, x, z) => { eul.set(x, y, z); qt.setFromEuler(eul); out.compose(pos, qt, one); return out.multiply(m1.makeTranslation(-bind[0], -bind[1], -bind[2])); };
  const frame = (out, dir, pole) => {
    const yv = t1.copy(dir).normalize(), xv = t2.crossVectors(pole, yv).normalize(), zv = t3.crossVectors(xv, yv);
    return out.makeBasis(xv, yv, zv);
  };
  const seg = (out, a0, b0, pole0, a, b, pole) => {
    const d0 = V3(b0).sub(V3(a0)), d = b.clone().sub(a);
    frame(m1, d0, pole0); m1.transpose(); frame(m2, d, pole); m2.multiply(m1);
    out.copy(m2).setPosition(a); return out.multiply(m1.makeTranslation(-a0[0], -a0[1], -a0[2]));
  };
  /* 兩節骨頭搆到目標：回傳中間關節的位置 */
  const ik = (a, t, l1, l2, pole) => {
    const d = t.clone().sub(a); let L = d.length(); const mx = (l1 + l2) * .998; if (L > mx) { d.multiplyScalar(mx / L); t.copy(a).add(d); L = mx; }
    const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(max(l1 * l1 - x * x, 0)); d.multiplyScalar(1 / L);
    const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    return a.clone().addScaledVector(d, x).addScaledVector(p, h);
  };
  const len = (a, b) => V3(a).distanceTo(V3(b));
  const LA1 = len(J.shL, J.elL), LA2 = len(J.elL, J.wrL), LL1 = len(J.hiL, J.knL), LL2 = len(J.knL, J.anL);
  const F0 = V3([0, 0, -1]), B0 = V3([0, 0, 1]);
  const P = Rider.pose = { crouch: 0, lean: 0, air: 0, dash: 0, look: 0, stand: 0, hit: 0, hitV: 0, arm: 0 };
  function pose(time) {
    const c = P.crouch, le = P.lean, a = P.air, st = P.stand, sp = 1 - st, wob = sin(time * 2.3) * .012 + sin(time * 5.1) * .006;
    const py = .845 - .27 * c + .05 * a - P.hit * .16 + .085 * st;
    const yaw = -.95 * sp - .12 * st;
    const pel = t1.set(le * .16 * sp, py, .03 + c * .05).clone();
    about(uB[0], pel, PELVIS, yaw, -(.10 + c * .22) * sp, -le * .22);
    const cp = V3(CHEST).applyMatrix4(uB[0]);
    about(uB[1], cp, CHEST, yaw * .45 + le * .10, -(.18 + c * .62 + P.dash * .12) * sp + a * .10 - st * .02, -le * .34 + wob * sp);
    const np = V3(NECK).applyMatrix4(uB[1]);
    about(uB[2], np, NECK, -.10 * sp - P.look * .55 + .18 * st, (.02 + c * .16) * sp - st * .02 - a * .12, -le * .14);
    const w = (x, y, z) => V3([x, y, z]);
    // 手：前手壓低指路、後手在高處平衡；騰空時張開；衝刺時往後收
    const sw = sin(time * 1.9) * .02;
    const mixv = (u, v, k) => u.lerp(v, k);
    let hl = w(-.34 - .10 * le, 1.02 - .30 * c + sw, -.36 - .06 * c), hr = w(.50 - .06 * le, 1.12 - .12 * c - sw, .22 + .05 * c);
    mixv(hl, w(-.62, 1.34 - .12 * le + sw * 2, -.10), a); mixv(hr, w(.62, 1.38 + .12 * le - sw * 2, .06), a);
    mixv(hl, w(-.32, .86, .30), P.dash * .8); mixv(hr, w(.40, .88, .38), P.dash * .8);
    mixv(hl, w(-.27, .84, .04), st); mixv(hr, w(.27, .84, .04), st);
    mixv(hr, w(.34, 1.62, -.34), P.arm);                                       // 伸手迎向光（日輪的結局）
    const shl = V3(J.shL).applyMatrix4(uB[1]), shr = V3(J.shR).applyMatrix4(uB[1]);
    const el = ik(shl, hl, LA1, LA2, w(-.5, -.75, .45)), er = ik(shr, hr, LA1, LA2, w(.5, -.75, .45));
    seg(uB[3], J.shL, J.elL, B0, shl, el, B0); seg(uB[4], J.elL, J.wrL, B0, el, hl, B0);
    seg(uB[5], J.shR, J.elR, B0, shr, er, B0); seg(uB[6], J.elR, J.wrR, B0, er, hr, B0);
    // 腳釘在板上，一前一後；標題站姿時並排
    const fl = w(-.02 * sp - .078 * st, .122, -.33 * sp - .21 * st), fr = w(.02 * sp + .078 * st, .122, .30 * sp + .15 * st);
    const hpl = V3(J.hiL).applyMatrix4(uB[0]), hpr = V3(J.hiR).applyMatrix4(uB[0]);
    const kl = w(.62 * sp - .06 * st, .1, -.85), kr = w(.95 * sp + .06 * st, .1, -.25 * sp - .85 * st);
    const kpl = ik(hpl, fl, LL1, LL2, kl), kpr = ik(hpr, fr, LL1, LL2, kr);
    seg(uB[7], J.hiL, J.knL, F0, hpl, kpl, kl); seg(uB[8], J.knL, J.anL, F0, kpl, fl, kl);
    seg(uB[9], J.hiR, J.knR, F0, hpr, kpr, kr); seg(uB[10], J.knR, J.anR, F0, kpr, fr, kr);
    about(uB[11], fl, J.anL, -1.05 * sp + .12 * st, 0, 0); about(uB[12], fr, J.anR, -1.35 * sp - .12 * st, 0, 0);
  }

  /* ----- 布料 ----- */
  const caps = [];                                                    // 身體的碰撞膠囊（跟布同一個座標）
  for (let i = 0; i < 8; i++) caps.push({ a: V3(), b: V3(), r: 0 });
  const CAPDEF = [[1, [0, 1.02, 0], [0, 1.36, .0], .150], [2, [0, 1.56, .0], [0, 1.64, .06], .150], [0, [0, .84, 0], [0, 1.0, 0], .155],
    [7, J.hiL, J.knL, .115], [9, J.hiR, J.knR, .115], [8, J.knL, J.anL, .085], [10, J.knR, J.anR, .085], [1, [-.17, 1.375, .01], [.17, 1.375, .01], .085]];
  const rot = M4(), gN = V3([0, 1, 0]), accW = V3(), wind = V3();
  const pinW = pins.map(() => V3());
  let first = true, clothT = 0, carry = 0, spreadS = 1;
  function pinsNow() { m2.multiplyMatrices(rot, uB[1]); for (let i = 0; i < CW; i++) pinW[i].fromArray(pins[i]).applyMatrix4(m2); }
  function resetCloth(dir) {
    pinsNow();
    for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
      const k = (j * CW + i) * 3, p = pinW[i], s = j / (CH - 1);
      X[k] = Y[k] = p.x + dir.x * s * 1.3; X[k + 1] = Y[k + 1] = p.y - s * .75; X[k + 2] = Y[k + 2] = p.z + dir.z * s * 1.3;
    }
  }
  const CP = new Float32Array(8 * 8);                                  // 膠囊攤平：起點、方向、1／長度平方、半徑平方
  /* 每格走好幾次、每次上萬個點，這裡不用 Math.hypot（在 V8 裡比 sqrt 慢很多） */
  function clothStep(h) {
    clothT += h;
    const damp = .986, h2 = h * h, wl = wind.length() || 1, ux = -wind.z / wl, uz = wind.x / wl;
    // 每個點的法線（鄰點叉積）
    for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
      const k = (j * CW + i) * 3, l = (j * CW + max(i - 1, 0)) * 3, r = (j * CW + min(i + 1, CW - 1)) * 3, u = (max(j - 1, 0) * CW + i) * 3, d = (min(j + 1, CH - 1) * CW + i) * 3;
      const ax = X[r] - X[l], ay = X[r + 1] - X[l + 1], az = X[r + 2] - X[l + 2], bx = X[d] - X[u], by = X[d + 1] - X[u + 1], bz = X[d + 2] - X[u + 2];
      const nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax, q = 1 / (sqrt(nx * nx + ny * ny + nz * nz) || 1);
      NR[k] = nx * q; NR[k + 1] = ny * q; NR[k + 2] = nz * q;
    }
    for (let j = 1; j < CH; j++) {
      const s = j / (CH - 1);
      for (let i = 0; i < CW; i++) {
        const k = (j * CW + i) * 3, vx = (X[k] - Y[k]) / h, vy = (X[k + 1] - Y[k + 1]) / h, vz = (X[k + 2] - Y[k + 2]) / h;
        // 風：一波一波往下襬傳，布才會真的在飄，不是一片板子
        const ph = clothT * 11.5 - s * 7.5 + i * .13, g1 = sin(ph) * .5 + sin(ph * 1.73 + 1.3 + i * .21) * .32 + sin(clothT * 3.1 + i * .35) * .3;
        const gx = wind.x * (1 + g1 * .16) + ux * g1 * wl * .46, gy = wind.y + sin(ph * .87 + 2 + i * .3) * wl * .24, gz = wind.z * (1 + g1 * .16) + uz * g1 * wl * .46;
        const rx = gx - vx, ry = gy - vy, rz = gz - vz, nx = NR[k], ny = NR[k + 1], nz = NR[k + 2], dn = (rx * nx + ry * ny + rz * nz) * 5.2;
        const fx = nx * dn + rx * .55 - accW.x, fy = ny * dn + ry * .55 - accW.y - 9.8, fz = nz * dn + rz * .55 - accW.z;
        // 兩側被風往外撐：不然迎面的風會把布捲成一根筒
        const sp = (i / (CW - 1) - .5) * s * wl * 2.1; const ox = ux * sp * spreadS, oz = uz * sp * spreadS;
        const px = X[k], py = X[k + 1], pz = X[k + 2];
        X[k] += (px - Y[k]) * damp + (fx + ox) * h2; X[k + 1] += (py - Y[k + 1]) * damp + fy * h2; X[k + 2] += (pz - Y[k + 2]) * damp + (fz + oz) * h2;
        Y[k] = px; Y[k + 1] = py; Y[k + 2] = pz;
      }
    }
    for (let q = 0; q < 8; q++) { const s = caps[q], k = q * 8, ex = s.b.x - s.a.x, ey = s.b.y - s.a.y, ez = s.b.z - s.a.z; CP[k] = s.a.x; CP[k + 1] = s.a.y; CP[k + 2] = s.a.z; CP[k + 3] = ex; CP[k + 4] = ey; CP[k + 5] = ez; CP[k + 6] = 1 / (ex * ex + ey * ey + ez * ez); CP[k + 7] = s.r; }
    const gnx = gN.x, gny = gN.y, gnz = gN.z, lift = Rider.lift - .04;
    for (let it = 0; it < 7; it++) {
      for (let i = 0; i < CW; i++) { const p = pinW[i], k = i * 3; X[k] = p.x; X[k + 1] = p.y; X[k + 2] = p.z; }
      for (let c = 0; c < C.length; c += 4) {
        const a = C[c] * 3, b = C[c + 1] * 3, dx = X[b] - X[a], dy_ = X[b + 1] - X[a + 1], dz = X[b + 2] - X[a + 2], L = sqrt(dx * dx + dy_ * dy_ + dz * dz) || 1e-6;
        const pa = C[c] < CW, pb = C[c + 1] < CW; if (pa && pb) continue;
        const f = (L - C[c + 2]) / L * C[c + 3] * (pa || pb ? 1 : .5);
        if (!pa) { X[a] += dx * f; X[a + 1] += dy_ * f; X[a + 2] += dz * f; }
        if (!pb) { X[b] -= dx * f; X[b + 1] -= dy_ * f; X[b + 2] -= dz * f; }
      }
      if (it % 2 === 0) for (let k = CW * 3; k < N * 3; k += 3) {
        for (let q = 0; q < 64; q += 8) {
          const ex = CP[q + 3], ey = CP[q + 4], ez = CP[q + 5], rr = CP[q + 7], qx = X[k] - CP[q], qy = X[k + 1] - CP[q + 1], qz = X[k + 2] - CP[q + 2];
          let t = (qx * ex + qy * ey + qz * ez) * CP[q + 6]; t = t < 0 ? 0 : t > 1 ? 1 : t; const cx = qx - ex * t, cy = qy - ey * t, cz = qz - ez * t, d2 = cx * cx + cy * cy + cz * cz;
          if (d2 < rr * rr) { const d = sqrt(d2) || 1e-5, f = (rr - d) / d; X[k] += cx * f; X[k + 1] += cy * f; X[k + 2] += cz * f; }
        }
        const gd = X[k] * gnx + X[k + 1] * gny + X[k + 2] * gnz + lift;             // 不穿進沙裡
        if (gd < 0) { X[k] -= gnx * gd; X[k + 1] -= gny * gd; X[k + 2] -= gnz * gd; Y[k] += (X[k] - Y[k]) * .3; Y[k + 2] += (X[k + 2] - Y[k + 2]) * .3; }
      }
    }
  }
  Rider.lift = 0;
  /* 布的格子補成兩倍密（Catmull-Rom），輪廓才圓順 */
  function skinCloth() {
    const at = (i, j, c) => X[(min(max(j, 0), CH - 1) * CW + min(max(i, 0), CW - 1)) * 3 + c];
    const mid = (a, b, c, d) => (-a + 9 * b + 9 * c - d) / 16;
    for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) for (let c = 0; c < 3; c++) {
      const k = (j * 2 * RW + i * 2) * 3 + c; rp[k] = at(i, j, c);
      if (i < CW - 1) rp[k + 3] = mid(at(i - 1, j, c), at(i, j, c), at(i + 1, j, c), at(i + 2, j, c));
    }
    for (let j = 0; j < CH - 1; j++) for (let i = 0; i < RW; i++) for (let c = 0; c < 3; c++) {
      const r = q => rp[(min(max(q, 0), CH - 1) * 2 * RW + i) * 3 + c]; rp[((j * 2 + 1) * RW + i) * 3 + c] = mid(r(j - 1), r(j), r(j + 1), r(j + 2));
    }
    for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
      const k = (j * RW + i) * 3, l = (j * RW + max(i - 1, 0)) * 3, r = (j * RW + min(i + 1, RW - 1)) * 3, u = (max(j - 1, 0) * RW + i) * 3, d = (min(j + 1, RH - 1) * RW + i) * 3;
      const ax = rp[r] - rp[l], ay = rp[r + 1] - rp[l + 1], az = rp[r + 2] - rp[l + 2], bx = rp[d] - rp[u], by = rp[d + 1] - rp[u + 1], bz = rp[d + 2] - rp[u + 2];
      const nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax, q = 1 / (sqrt(nx * nx + ny * ny + nz * nz) || 1); rn[k] = nx * q; rn[k + 1] = ny * q; rn[k + 2] = nz * q;
    }
    ap.needsUpdate = true; an.needsUpdate = true;
  }

  /* ----- 每幀 ----- */
  const prevV = V3(), yAxis = V3([0, 1, 0]), fwd = V3(), right = V3(), upv = V3();
  /* s：pos、vel（世界）、yaw（0＝朝 -Z、正＝往右）、up（站的面的法線）、crouch、steer、air、dash、stand、lift（離地）、ground（腳下沙面法線） */
  Rider.update = function (dt, s) {
    const k = (r) => 1 - exp(-r * dt);
    P.crouch += (s.crouch - P.crouch) * k(9); P.lean += (s.steer - P.lean) * k(6); P.air += (s.air - P.air) * k(5);
    P.dash += (s.dash - P.dash) * k(7); P.stand += (s.stand - P.stand) * k(3); P.look += ((s.look || 0) - P.look) * k(4); P.arm += ((s.arm || 0) - P.arm) * k(1.6);
    P.hitV += (s.hit || 0) * 9; P.hitV += (-P.hit * 190 - P.hitV * 17) * dt; P.hit += P.hitV * dt; P.hit = G.clamp(P.hit, -.6, 1.4);
    if (first) { P.crouch = s.crouch; P.stand = s.stand; P.lean = s.steer; P.air = s.air; }
    uDash.value = P.dash;
    pose(G.U.uTime.value);
    // 板子貼著面、朝著前進方向；轉彎時整個人往裡倒
    fwd.set(sin(s.yaw), 0, -cos(s.yaw)); upv.copy(s.up).normalize();
    right.crossVectors(fwd, upv).normalize(); fwd.crossVectors(upv, right).normalize();
    rot.makeBasis(right, upv, fwd.clone().negate());
    m1.makeRotationZ(-P.lean * .26 * (1 - P.stand)); rot.multiply(m1);
    root.matrix.copy(rot).setPosition(s.pos); root.updateMatrixWorld(true);
    pm.matrix.makeTranslation(0, P.stand > .5 ? -.0 : .0, 0);
    // 風＝迎面風（縮小、封頂，照真的速度布會直直貼成一片）＋沙海上的風
    const a = Math.min(dt, 1 / 20);
    accW.copy(s.vel).sub(prevV).divideScalar(max(dt, 1e-3)).multiplyScalar(.30).clampLength(0, 26); prevV.copy(s.vel);
    if (first) accW.set(0, 0, 0);
    const v = s.vel.length(), w = v > .1 ? min(v * .30, 12.5) / v : 0;
    wind.set(-s.vel.x * w, -s.vel.y * w * .8 + .9 * P.air, -s.vel.z * w);
    const gust = .75 + .25 * sin(G.U.uTime.value * .7) + .2 * sin(G.U.uTime.value * 1.9 + 1);
    const amb = (3.2 + 3.0 * P.stand) * gust, wd = s.windDir || G.wind; wind.x += wd.x * amb; wind.z += wd.y * amb; wind.y += .9 * P.stand;
    gN.copy(s.ground || yAxis); Rider.lift = s.lift || 0;
    pinsNow();
    spreadS = (pinW[CW - 1].x - pinW[0].x) * -wind.z + (pinW[CW - 1].z - pinW[0].z) * wind.x > 0 ? 1 : -1;   // 布的左右跟風的左右對上
    for (let i = 0; i < 8; i++) { const d = CAPDEF[i]; m2.multiplyMatrices(rot, uB[d[0]]); caps[i].a.fromArray(d[1]).applyMatrix4(m2); caps[i].b.fromArray(d[2]).applyMatrix4(m2); caps[i].r = d[3]; }
    if (first || s.reset) { resetCloth(wind.clone().normalize()); for (let i = 0, n = first ? 150 : 70; i < n; i++) clothStep(1 / 120); first = false; }
    carry = min(carry + a, 1 / 20); while (carry >= 1 / 120) { clothStep(1 / 120); carry -= 1 / 120; }
    skinCloth();
    cape.matrix.makeTranslation(s.pos.x, s.pos.y, s.pos.z); cape.matrixWorld.copy(cape.matrix);
  };
  Rider.visible = v => { root.visible = v; cape.visible = v; };
};
})();
