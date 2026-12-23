/* ============================================================
   rider.js — 旅人：材質、姿勢、身上的布（造型在 figure.js、布料模擬在 cloth.js，見 開發筆記 D021、D022）
   身體的座標：腳下是原點、面向 -Z、右手邊 +X，身高約 1.8。左腳在前、右腳在後，側身站在板上。
   Rider.update(dt, s)：s 只看狀態（位置、朝向、壓低、騰空…），不管規則。
   ============================================================ */
(function () {
'use strict';
const T = THREE, G = window.G;
const { sin, cos, abs, min, max, hypot, atan2, exp, PI } = Math;
const Rider = G.Rider = {}, clamp = G.clamp, mix = G.lerp;

/* ---------- 共用的受光（遺跡、沙鰩也用這支） ---------- */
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
/* 布的手感：凹凸（高度是公尺，遠近都對）、滾邊的線（自己抗鋸齒）、絨毛的反光（Charlie 分布，見 D021 的出處） */
const FABRIC = `
vec3 bumpN(vec3 N,vec3 P,float h){ vec3 a=dFdx(P), b=dFdy(P), r1=cross(b,N), r2=cross(N,a); float d=dot(a,r1); return normalize(abs(d)*N-sign(d)*(dFdx(h)*r1+dFdy(h)*r2)); }
float band(float e,float a,float b){ float w=max(fwidth(e)*.75,1e-4); return smoothstep(a-w,a+w,e)*(1.-smoothstep(b-w,b+w,e)); }
vec3 sheen(vec3 tint,vec3 N,vec3 V,float r){ vec3 L=uSunDir, H=normalize(L+V); float nh=clamp(dot(N,H),0.,1.), nv=max(dot(N,V),.03), nl=max(dot(N,L),0.), i=1./r; return tint*(2.+i)*pow(sqrt(1.-nh*nh),i)/6.2832*nl/(4.*(nl+nv-nl*nv)); }
/* 經緯線：一格 2.4 公釐，遠到一個像素裝不下就淡掉，不會變成粗麻布 */
float weave(vec2 p){ vec2 q=p*2618.; float w=max(fwidth(q.x),fwidth(q.y)); return sin(q.x)*sin(q.y)*(1.-smoothstep(.8,2.4,w)); }
`;

/* ---------- 身體 ---------- */
const NB = 17;     // 0骨盆 1腰 2胸 3頭 4帽尖 5左上臂 6左前臂 7左手 8右上臂 9右前臂 10右手 11左大腿 12左小腿 13左腳 14右大腿 15右小腿 16右腳
/* 每種料子的顏色和質地：a＝0 布、.3 皮和木頭、1 青銅、1.3 面具 */
const LOOK = {
  0: [.040, .055, .090, 0], 1: [.170, .022, .025, 0], 3: [.56, .335, .145, 1], 4: [.092, .046, .026, .3], 5: [.50, .315, .150, 1.3], 6: [.33, .165, .048, 0],
  7: [.058, .053, .058, 0], 9: [.33, .165, .048, 0], 10: [.260, .200, .140, 0], 11: [.036, .021, .015, .3], 12: [.105, .043, .020, .3],
};
/* 幾塊網格接成一塊，一次畫完。flip＝左右鏡像，骨頭換到左邊那組 */
const LEFT = { 8: 5, 9: 6, 10: 7, 14: 11, 15: 12, 16: 13 };
function join(parts) {
  const nv = parts.reduce((a, [g]) => a + g.attributes.position.count, 0), ni = parts.reduce((a, [g]) => a + g.index.count, 0), size = { position: 3, normal: 3, aAO: 1, aEd: 1, aBone: 3, aWt: 3, aCol: 4 };
  const skinned = !!parts[0][0].attributes.aBone, out = {}, ix = new Uint32Array(ni); let v0 = 0, i0 = 0; for (const k in size) if (skinned || !/Bone|Wt/.test(k)) out[k] = new Float32Array(nv * size[k]);
  for (const [g, flip] of parts) {
    const n = g.attributes.position.count, idx = g.index.array;
    for (const k in out) if (k !== 'aCol') out[k].set(g.attributes[k].array, v0 * size[k]);
    for (let i = 0; i < n; i++) out.aCol.set(LOOK[g.userData.ids[i]] || LOOK[0], (v0 + i) * 4);
    if (flip) for (let i = v0; i < v0 + n; i++) { out.position[i * 3] *= -1; out.normal[i * 3] *= -1; for (let k = 0; k < 3; k++) { const b = out.aBone[i * 3 + k]; out.aBone[i * 3 + k] = LEFT[b] || b; } }
    for (let i = 0; i < idx.length; i += 3) { ix[i0 + i] = idx[i] + v0; ix[i0 + i + 1] = idx[i + (flip ? 2 : 1)] + v0; ix[i0 + i + 2] = idx[i + (flip ? 1 : 2)] + v0; }
    v0 += n; i0 += idx.length;
  }
  const g = new T.BufferGeometry(); for (const k in out) g.setAttribute(k, new T.BufferAttribute(out[k], size[k])); g.setIndex(new T.BufferAttribute(ix, 1)); return g;
}
/* 遠看用的粗網格：每個小格子、每個朝向併成一個頂點（分朝向，薄布的兩面才不會黏在一起） */
function thin(g, cell) {
  const A = {}, n = g.attributes.position.count, P = g.attributes.position.array, N = g.attributes.normal.array, at = new Map(), to = new Uint32Array(n), first = [], cnt = [], ids = [], ix = [], q = v => Math.floor(v / cell) + 512;
  for (let i = 0; i < n; i++) {
    const k = i * 3, a = abs(N[k]), b = abs(N[k + 1]), c = abs(N[k + 2]), ax = a > b && a > c ? 0 : b > c ? 1 : 2, key = ((q(P[k]) * 1024 + q(P[k + 1])) * 1024 + q(P[k + 2])) * 6 + ax * 2 + (N[k + ax] > 0 ? 1 : 0);
    let v = at.get(key); if (v === undefined) { v = first.length; at.set(key, v); first.push(i); cnt.push(0); ids.push(g.userData.ids[i]); } to[i] = v; cnt[v]++;
  }
  for (const k in g.attributes) {
    const s = g.attributes[k].array, m = s.length / n, mean = !/Bone|Wt/.test(k), o = new Float32Array(first.length * m); A[k] = { array: o, count: first.length };
    if (mean) for (let i = 0; i < n; i++) for (let c = 0; c < m; c++) o[to[i] * m + c] += s[i * m + c] / cnt[to[i]]; else first.forEach((i, v) => { for (let c = 0; c < m; c++) o[v * m + c] = s[i * m + c]; });      // 骨頭的編號不能平均，照第一個頂點的
  }
  for (let i = 0, I = g.index.array; i < I.length; i += 3) { const a = to[I[i]], b = to[I[i + 1]], c = to[I[i + 2]]; if (a !== b && b !== c && a !== c) ix.push(a, b, c); }
  return { attributes: A, index: { array: ix, count: ix.length }, userData: { ids } };
}
const SKIN_V = `
attribute vec3 aBone,aWt; attribute vec4 aCol; attribute float aAO,aEd; uniform mat4 uB[${NB}];
varying vec3 vP,vN,vB; varying vec4 vC; varying vec2 vA;
void main(){
  mat4 M=uB[int(aBone.x)]*aWt.x+uB[int(aBone.y)]*aWt.y+uB[int(aBone.z)]*aWt.z;
  vec4 w=modelMatrix*(M*vec4(position,1.)); vP=w.xyz; vB=position; vC=aCol; vA=vec2(aAO,aEd);
  vN=mat3(modelMatrix)*(mat3(M)*normal); gl_Position=projectionMatrix*viewMatrix*w;
}`;
const RIGID_V = `
attribute vec4 aCol; attribute float aAO,aEd; varying vec3 vP,vN,vB; varying vec4 vC; varying vec2 vA;
void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vB=position; vC=aCol; vA=vec2(aAO,aEd); vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*w; }`;
const BODY_F = LIT + FABRIC + `
varying vec3 vP,vN,vB; varying vec4 vC; varying vec2 vA; uniform float uDash;
void main(){
  vec3 N=normalize(vN), V=normalize(uCam-vP), alb=vC.rgb, glow=vec3(0.); float k=vC.a, ao=vA.x, e=vA.y;
  float metal=step(.65,k), hide=step(.15,k)*(1.-metal), cloth=1.-metal-hide, face=step(1.15,k), gold=0., bump=0., gloss=.10;
  vec3 b=vB; float n=texture2D(uNoise,b.xy*1.9+b.z*1.3).r, n2=texture2D(uNoise,b.zy*7.+b.x*5.).a, n3=texture2D(uNoise,vec2(b.x+b.z,b.y)*5.3).r;
#ifdef BOARD
  // 木頭：順著板子的紋路，邊緣包一圈銅；中間一道光，板頭一枚日紋，沿著板緣一條細金線
  float ew=max(fwidth(e),1e-4), rail=(1.-smoothstep(.0125-ew,.0125+ew,e))*hide*step(.098,vC.r); alb=mix(alb,vec3(.40,.235,.10),rail); hide*=1.-rail; metal=max(metal,rail);
  float grain=texture2D(uNoise,vec2(b.x*6.,b.z*.55)).r, fine=texture2D(uNoise,vec2(b.x*34.,b.z*1.7)).a, deck=hide*step(.098,vC.r)*step(0.,N.y+.4);
  alb*=mix(1.,.45+1.1*grain,deck)*mix(1.,.72+.45*fine,deck); bump+=deck*(fine*.0006+grain*.0015); gloss=mix(.16,.42,deck);
  float sr=length(b.xz-vec2(0.,-.60)), sa=atan(b.x,b.z+.60), px=fwidth(sr);
  gold=deck*max(band(e,.020,.0245),max(band(sr,.026,.031),max(1.-smoothstep(.015-px,.015+px,sr),band(sr,.036,.050)*step(.62,cos(sa*12.)))));
  float mid=deck*(1.-smoothstep(.0028,.0028+max(fwidth(b.x),.0012),abs(b.x)))*smoothstep(-.53,-.50,b.z)*smoothstep(.80,.74,b.z);
  glow+=mid*vec3(2.8,1.35,.38)*(.55+uDash*4.);
#else
  float wv=weave(vec2(b.x+b.z,b.y)), wr=texture2D(uNoise,vec2((b.x+b.z)*3.1+b.y*2.,b.y*1.2)).r;
  alb*=mix(1.,(.86+.10*wv)*(.70+.62*n),cloth); bump+=cloth*(wv*.00022+wr*.0055+n3*.0016);
  gold=cloth*(band(e,.0045,.0150)+band(e,.0205,.0235)); { float w=max(fwidth(e),1e-4); alb=mix(alb,vec3(.034,.006,.010),cloth*(1.-smoothstep(-.0045-w,-.0045+w,e))); }      // 兜帽、披肩的裡布
  { float u=smoothstep(.78,.90,b.y)*step(b.y,.968)*step(abs(b.x),.20)*cloth; alb=mix(alb,vec3(.038,.052,.085),u); ao*=1.-.45*u; }      // 長衣罩著的大腿：跟長衣同色，貼得再近也看不出穿幫
  // 皮：顆粒、磨白的稜角
  alb*=mix(1.,.62+.75*n3,hide); alb=mix(alb,alb*2.1+.012,hide*smoothstep(.62,.86,n2)*.55); bump+=hide*(n2*.0011+n3*.0016); gloss=mix(gloss,.30,hide);
  // 面具：兩道斜斜的光當眼睛、額上一枚日紋、順著臉頰一道刻線
  if(face>.5){
    vec2 q=vec2(abs(b.x),b.y); float t=clamp((q.x-.0125)/.036,0.,1.), ey=abs(q.y-1.5985-(q.x-.030)*.34-.004*t*t), eh=.0043*sqrt(max(t*(1.-t)*4.,0.));
    float w=max(fwidth(b.y),2e-4), eye=smoothstep(eh+w,eh-w,ey)*step(.001,t)*step(t,.999); glow+=eye*vec3(5.6,2.7,.72)*(1.+uDash*2.);
    float r=length(b.xy-vec2(0.,1.6525)); glow+=(1.-smoothstep(.0046-w,.0046+w,r))*vec3(3.2,1.5,.42); alb*=1.-.6*band(r,.0068,.0088);
    alb*=1.-.55*band(abs(q.x-.030-(1.592-q.y)*-.10-max(1.565-q.y,0.)*.35),-1.,.0012)*step(q.y,1.588)*step(1.505,q.y); alb*=.55+.6*smoothstep(1.49,1.66,b.y);
  }
#endif
  // 青銅：磨亮的稜角、縫裡發黑
  alb*=mix(1.,.50+.62*n3,metal); alb=mix(alb,alb*vec3(.34,.38,.36),metal*smoothstep(.60,.30,ao+.25*(n2-.5))); gloss=mix(gloss,.46+.25*n3,metal); bump+=metal*n2*.0005;
#ifdef BOARD
  gloss=mix(gloss,.16,metal);                                                   // 板緣的銅條很細，太亮會碎成一點一點
#endif
  alb=mix(alb,vec3(.62,.33,.085),clamp(gold,0.,1.));
  alb*=mix(1.,mix(.42,1.,smoothstep(.15,.95,ao)),cloth);                        // 摺縫裡連太陽都照不太進去
  N=bumpN(N,vP,bump);
  // 褲腳、靴子沾的沙
  float dust=smoothstep(.55,.02,vP.y-uRider.y)*(.25+.75*n3); alb=mix(alb,vec3(.46,.29,.17),dust*.42*(1.-metal*.6));
  float g=clamp(gold,0.,1.), m=max(metal,g*.35), sh=propShadow(vP+N*.014);
  vec3 c=litObject(alb,N,V,vP,ao,mix(gloss,.5,g),m,mix(.16,0.,m),sh,vP.y-uRider.y);
  float sd=sh*duneShadow(textureLod(uShadeTex,tileUV(vP.xz),1.).z-max(vP.y-uRider.y,0.)*.012);
  c+=sheen(alb*.9+.018,N,V,.38)*uSunCol*sd*cloth*(1.-g)*ao+g*vec3(.30,.13,.028)*(uHorSun+uHorAway*.6);      // 金線在陰影裡也映著天邊的光
#ifndef BOARD
  c+=(g*vec3(3.0,1.5,.40)+cloth*vC.r*vec3(.9,.16,.06))*uDash*.55;
#endif
  gl_FragColor=vec4(applyFog(c+glow,vP),0.);
}`;

/* ---------- 布：披風、長衣、腰帶尾巴。vR＝攤平時的位置（公尺）、vE＝離邊多遠、沿邊多長 ---------- */
const CLOTH_F = LIT + FABRIC + `
varying vec3 vP,vN; varying vec2 vR,vE; uniform float uDash;
void main(){
  vec3 V=normalize(uCam-vP), N0=normalize(vN), N=gl_FrontFacing?N0:-N0; float back=gl_FrontFacing?0.:1.;
  float n=texture2D(uNoise,vR*vec2(1.3,.9)+.17).r, wr=texture2D(uNoise,vec2(vR.x*2.6+vR.y*.35,vR.y*.55)).r, fi=texture2D(uNoise,vec2(vR.x*9.+vR.y,vR.y*1.6)).r, wv=weave(vR), e=vE.x, gold=0., ao=1.;
  if(e<(texture2D(uNoise,vec2(vE.y*2.7,.4)).r-.62)*.030) discard;             // 磨破的邊
#ifdef CAPE
  vec3 alb=mix(vec3(.300,.030,.028),vec3(.185,.012,.020),smoothstep(.25,.75,n+vR.y*.08)); vec3 thruC=vec3(.44,.050,.022);
  // 滾邊：一條寬金線、一條細金線、一排菱形
  float dia=abs(fract(vE.y/.052)-.5)*.052+abs(e-.0560); gold=band(e,.0090,.0250)+band(e,.0330,.0365)+(1.-smoothstep(.0085,.0085+max(fwidth(e),.0012),dia));
  // 背上的日輪：一枚實心的太陽，光芒往兩條燕尾灑下去
  vec2 p=vR-vec2(0.,.285); float r=length(p), a=atan(p.x,p.y), px=max(fwidth(r),1e-4);
  float s=a*22./6.2832, id=floor(s+.5), f=abs(s-id)/22.*6.2832*r, dn=pow(max(cos(id/22.*6.2832),0.),2.2), len=.125+.030*mod(abs(id),2.)+dn*(.30-.10*mod(abs(id),2.));
  float ray=(1.-smoothstep(0.,max(fwidth(f),.0008),f-.0052*(1.-smoothstep(.094,len,r))))*smoothstep(.094-px,.094+px,r)*(1.-smoothstep(len-.01,len,r));
  gold+=(1.-smoothstep(.050-px,.050+px,r))+band(r,.066,.0725)+ray; ao=mix(.62,1.,smoothstep(0.,.10,vR.y));
#endif
#ifdef COAT
  vec3 alb=vec3(.038,.052,.085)*(.72+.6*n)*(back>.5?.55:1.), thruC=vec3(.012,.014,.020); gold=band(e,.0060,.0165)+band(e,.0230,.0260); ao=mix(.55,1.,smoothstep(0.,.14,vR.y));
#endif
#ifdef SASH
  vec3 alb=vec3(.40,.200,.056)*(.75+.5*n), thruC=vec3(.34,.13,.025); float st=vR.y; gold=band(e,.003,.0055); alb=mix(alb,vec3(.20,.014,.020),band(fract(st*5.)*.2,.150,.172)*step(.32,st));
#endif
  gold=clamp(gold,0.,1.);
  if(back>.5){ alb*=vec3(.62,.60,.66); gold*=.12; }                              // 裡布：暗一階，金線只透出一點
  alb*=(.90+.10*wv)*(.84+.32*fi); alb=mix(alb,vec3(.62,.33,.085)*(.80+.4*fi),gold);
  N=bumpN(N,vP,(wr*.011+fi*.0016+wv*.00022+gold*.0007)*(back>.5?-1.:1.));
  float sh=propShadow(vP+uSunDir*.035);
  vec3 c=litObject(alb,N,V,vP,ao,mix(.06,.5,gold),gold*.35,.20,sh,vP.y-uRider.y);
  float sd=sh*duneShadow(textureLod(uShadeTex,tileUV(vP.xz),1.).z-max(vP.y-uRider.y,0.)*.012), bk=max(-dot(N,uSunDir),0.), fw=pow(max(dot(-V,uSunDir),0.),3.);
  c+=sheen(alb*.9+vec3(.030,.014,.012),N,V,.36)*uSunCol*sd*(1.-gold);
  // 逆光時整片布透出顏色；布疊起來的皺褶比較厚，透得少
  c+=thruC*((uSunCol*sd*bk*(.42+.85*fw))*(.45+.85*wr)+(uHorSun*.30+uHorAway*.22)*(.6+.6*wr))*(1.-gold*.9)*(.80+.3*wv);
  c+=gold*vec3(.30,.13,.028)*(uHorSun+uHorAway*.6)*(back>.5?.3:1.);            // 金線在陰影裡也映著天邊的光
#ifdef CAPE
  c+=(gold*vec3(3.4,1.75,.45)+vec3(.26,.035,.015))*uDash*(.65+.35*sin(uTime*9.-vR.y*14.));
#else
  c+=gold*vec3(2.6,1.3,.35)*uDash*.7;
#endif
  gl_FragColor=vec4(applyFog(c,vP),0.);
}`;

Rider.build = function (scene, geos) {
  const F = G.figure, J = F.J, uB = [], uDash = { value: 0 };
  for (let i = 0; i < NB; i++) uB.push(new T.Matrix4());
  const root = Rider.root = new T.Group(); root.matrixAutoUpdate = false; scene.add(root);
  const bu = { uB: { value: uB }, uDash };
  const skin = G.mat({ uniforms: bu, vertexShader: SKIN_V, fragmentShader: BODY_F }), wood = G.mat({ uniforms: { uDash }, vertexShader: RIGID_V, fragmentShader: BODY_F, defines: { BOARD: 1 } });
  // 細的給近看（標題、拍照），粗的給滑行和影子：遊戲中一個像素約 1 公分，細網格的三角形比像素還小，每個都白算好幾次
  const pair = (parts, mat, dm) => [0, .013].map(c => { const lo = parts.map(p => c ? thin(p, c) : p), m = new T.Mesh(join(lo.length > 1 ? [[lo[0]], [lo[1]], [lo[2]], [lo[2], true], [lo[3]], [lo[3], true]] : [[lo[0]]]), mat); m.frustumCulled = false; m.matrixAutoUpdate = false; root.add(m); if (c) { m.userData.depthMat = dm; G.shadows.add(m, 0); } return m; });
  const body = pair([geos.torso, geos.head, geos.arm, geos.leg], skin, G.depthMat(SKIN_V, bu)), deck = pair([geos.board], wood, G.depthMat(RIGID_V, {}));
  Rider.body = body;
  /* px：旅人那麼遠的地方，一個像素是幾公尺 */
  Rider.detail = px => { for (const [fine, low] of [body, deck]) { fine.visible = px < .0065; if (fine.visible) low.layers.disable(0); else low.layers.enable(0); } };

  /* ---------- 小工具 ---------- */
  const M4 = () => new T.Matrix4(), V3 = (x, y, z) => Array.isArray(x) ? new T.Vector3().fromArray(x) : new T.Vector3(x || 0, y || 0, z || 0);
  const q1 = new T.Quaternion(), q2 = new T.Quaternion(), AX = V3(1, 0, 0), AY = V3(0, 1, 0), AZ = V3(0, 0, 1), t1 = V3(), t2 = V3(), t3 = V3(), m1 = M4(), m2 = M4(), m3 = M4(), one = V3(1, 1, 1);
  /* 轉一塊骨頭：先轉身（yaw 正＝往左），再往前倒 fwd、往右倒 side（弧度）。pivot＝站直時的關節位置，轉完要落在 pos */
  const turn = (out, pos, pivot, yaw, fwd, side) => { q1.setFromAxisAngle(AX, -fwd).multiply(q2.setFromAxisAngle(AZ, -side)).multiply(q2.setFromAxisAngle(AY, yaw)); out.compose(pos, q1, one); return out.multiply(m1.makeTranslation(-pivot[0], -pivot[1], -pivot[2])); };
  const frame = (out, dir, pole) => { const y = t1.copy(dir).normalize(), x = t2.crossVectors(pole, y).normalize(), z = t3.crossVectors(x, y); return out.makeBasis(x, y, z); };
  /* 一節手腳：站直時從 a0 指到 b0、彎向 p0，現在要從 a 指到 b、彎向 p */
  const seg = (out, a0, b0, p0, a, b, p) => { frame(m1, V3(b0).sub(V3(a0)), p0); m1.transpose(); frame(m2, b.clone().sub(a), p); m2.multiply(m1); out.copy(m2).setPosition(a); return out.multiply(m1.makeTranslation(-a0[0], -a0[1], -a0[2])); };
  /* 兩節骨頭搆到目標：回傳中間的關節和它彎向哪邊 */
  const ik = (a, t, l1, l2, pole) => {
    const d = t.clone().sub(a); let L = d.length(); const mx = (l1 + l2) * .995; if (L > mx) { d.multiplyScalar(mx / L); t.copy(a).add(d); L = mx; }
    const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(max(l1 * l1 - x * x, 0)); d.multiplyScalar(1 / L);
    const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(); return { mid: a.clone().addScaledVector(d, x).addScaledVector(p, h), p };
  };
  const len = (a, b) => V3(a).distanceTo(V3(b)), bent = (a, m, b) => { const d = V3(b).sub(V3(a)).normalize(), e = V3(m).sub(V3(a)); return e.addScaledVector(d, -e.dot(d)).normalize(); };
  const LA1 = len(J.shR, J.elR), LA2 = len(J.elR, J.wrR), LL1 = len(J.hiR, J.knR), LL2 = len(J.knR, J.anR), BEND = {}, PALM = { R: V3(F.PALM), L: V3(-F.PALM[0], F.PALM[1], F.PALM[2]) }, TIP = {};
  for (const s of 'LR') { BEND['a' + s] = bent(J['sh' + s], J['el' + s], J['wr' + s]); BEND['l' + s] = bent(J['hi' + s], J['kn' + s], J['an' + s]); TIP[s] = V3(J['wr' + s]).multiplyScalar(2).sub(V3(J['el' + s])).toArray(); }
  const PELVIS = [0, .93, 0], WAIST = [0, 1.02, 0], CHEST = [0, 1.15, 0], NECK = [0, 1.470, .005], TAIL = [0, 1.690, .095];

  /* 彈簧：k 是名字、f 每秒晃幾次、z 多快停（小於 1 會晃過頭再回來）。部位各用各的快慢，動作才有先後（見 D022） */
  const springs = {}; let fresh = true;
  const spring = (k, to, f, z, dt, push) => {
    let s = springs[k]; if (!s || fresh) { s = springs[k] = { x: to, v: 0 }; return to; }
    const w = 2 * PI * f, n = Math.ceil(dt * 120), h = dt / n; for (let i = 0; i < n; i++) { s.v += ((to - s.x) * w * w - 2 * z * w * s.v + (push || 0)) * h; s.x += s.v * h; } return s.x;
  };
  /* 平常滑著也不會定格：每隔幾秒挑一個小動作疊上去——挪重心、甩手平衡、撇頭看風景、彎腰摸沙 */
  const rnd = G.rng(20261223), fid = { kind: -1, t: 0, T: 1, wait: 1.5, dir: 1, w: 0 };
  function fidget(dt, calm) {
    if (fresh) { fid.kind = -1; fid.wait = 1.5; fid.w = 0; }
    if (fid.kind < 0) { fid.w = 0; if ((fid.wait -= dt) < 0) { fid.kind = Math.floor(rnd() * 4); fid.t = 0; fid.T = 1.5 + rnd() * 1.1; fid.dir = rnd() < .5 ? -1 : 1; } } else if ((fid.t += dt) > fid.T) { fid.kind = -1; fid.wait = 1.2 + rnd() * 2.6; }
    fid.calm = spring('calm', calm, 1.2, 1, dt); fid.w = fid.kind < 0 ? 0 : Math.pow(sin(PI * min(fid.t / fid.T, 1)), 2) * fid.calm; return i => fid.kind === i ? fid.w : 0;
  }

  /* ---------- 姿勢 ----------
     crouch、dash 給測試、鏡頭、光用，其他都從彈簧來。A＝身體感受到的加速度、U＝真正的上方（都換成身體的座標） */
  const P = Rider.pose = { crouch: 0, dash: 0, air: 0, stand: 0, arm: 0, sink: 0, sinkV: 0 }, B = M4();
  const w3 = (a, b, k) => { a[0] += (b[0] - a[0]) * k; a[1] += (b[1] - a[1]) * k; a[2] += (b[2] - a[2]) * k; };
  function pose(dt, t, s, A, U, v) {
    const st = P.stand * P.stand * (3 - 2 * P.stand), sp = 1 - st, fly = s.air > 0, vf = clamp((v - 14) / 48, 0, 1), dz = P.dash;
    const cr = spring('cr', clamp((s.crouch - .28) / .72, 0, 1), 2.1, .72, dt), gl = spring('gl', fly && s.air > .5 ? 1 : 0, 1.7, .62, dt), dv = spring('dv', fly && s.air <= .5 ? 1 : 0, 2.4, .75, dt);
    const reach = spring('rc', fly && s.vel.y < -1 && s.lift < -s.vel.y * .34 ? 1 : 0, 2.8, .9, dt);             // 快落地了，腳先伸出去等
    // 轉彎：頭先看過去，板子跟上，再來是胯、胸，手最後才甩到
    const L = s.steer * (.62 + .38 * vf) * (fly ? .55 : 1) * sp, hd = spring('hd', L, 4.2, .85, dt), bd = spring('bd', L, 2.2, .72, dt), hp = spring('hp', L, 1.45, .60, dt), ch = spring('ch', L, 1.15, .52, dt), ar = spring('ar', L, .95, .42, dt);
    const swing = min(abs(springs.hp.v) * .035, .075), toe = max(hp, 0), heel = max(-hp, 0), cToe = max(ch, 0), cHeel = max(-ch, 0);
    const f = fidget(dt, sp * (1 - dz) * (fly ? 0 : 1) * clamp(1.25 - abs(L) * 2.2, 0, 1) * (1 - cr * .6)), fd = fid.dir, buzz = (sin(t * 31) + sin(t * 47 + 1)) * .5 * (fly ? 0 : 1) * sp;
    // 腿是避震器：谷底被壓低、過稜線伸長、落地整個沉下去再彈回來
    if (fresh) P.sink = P.sinkV = 0; else for (let i = 0, n = Math.ceil(dt * 120), h = dt / n; i < n; i++) { P.sinkV += (-A.y * .50 * sp - 175 * P.sink - 13.5 * P.sinkV) * h; P.sink += P.sinkV * h; }
    P.sinkV -= (s.hit || 0) * 2.4; if (P.sink < -.25) { P.sink = -.25; P.sinkV = max(P.sinkV, 0); } else if (P.sink > .08) { P.sink = .08; P.sinkV = min(P.sinkV, 0); }

    // 板子：立刃、甩尾、壓頭
    const roll = bd * .40 + buzz * .006 * (1 + vf) + gl * .10 * sin(t * 1.3), yawB = -bd * .16 - gl * .16;
    q1.setFromAxisAngle(AY, yawB).multiply(q2.setFromAxisAngle(AZ, -roll)).multiply(q2.setFromAxisAngle(AX, gl * .07 - dv * .10 + buzz * .004 * vf + f(0) * fd * .03));
    B.compose(t1.set(0, abs(sin(roll)) * .085, 0), q1, one);

    // 胯：往彎的內側倒。朝右（腳尖側）整個人挺出去，朝左（腳跟側）往後坐
    let h = mix(.775 - .025 * vf, .600, cr); h = mix(h, .620, dz); h = mix(h, .775, gl); h = mix(h, .600, dv); h = mix(h, .862, st);
    h = clamp(h + P.sink + swing + reach * .07 - heel * .055 - toe * .02 - f(3) * .13 + buzz * .003 * vf + sin(t * 1.55) * .0035, .44, .885);
    const lean = hp * .47, lat = lean + U.x * mix(.30, 1, st), dn = U.z * mix(.22, .9, st), yP = mix(-.92 - toe * .12 + heel * .32, -.80, st) + dz * .45 + gl * .16 + dv * .25;      // 站著時照真的上方站直，不跟著坡面歪
    const pel = V3(sin(lat) * h - heel * .06 + toe * .03 + f(0) * .02, cos(lat) * h, mix(-.015 - cr * .015 - dz * .05 + dv * .03, .045, st) + dn * h + f(0) * fd * .055 + sin(t * .9) * .006);
    turn(uB[0], pel, PELVIS, yP, .04 + .10 * cr + .28 * dz + .04 * vf + .30 * dv - dn, (lat * mix(.75, 1, st) + (.10 + .14 * cr) * sp) * (1 - dz * .5) + st * -.03);
    // 胸：比胯多轉一點朝前，壓低時往前趴；左轉時上身往外折回來平衡
    const yC = mix(-.52 - cToe * .30 + cHeel * .40, -.50, st) + dz * .40 + dv * .28 + gl * .12 + f(1) * fd * .22, brth = sin(t * 1.55) * .010;
    const fC = .09 + .24 * cr + .66 * dz + .08 * vf + .56 * dv - .10 * gl - P.sink * .9 - dn * .85 + f(3) * .10 - brth - st * .11 + buzz * .006 * dz, sC = (ch * .42 + (.17 + .30 * cr) * sp + cHeel * .36 - cToe * .04 + U.x * mix(.22, 1, st) + f(3) * .34 - gl * .10) * (1 - dz * .72) * (1 - dv * .5) + st * .03;
    const wp = V3(WAIST).applyMatrix4(uB[0]); turn(uB[1], wp, WAIST, (yP + yC) / 2, (fC + .04) * .52, (sC + lat * .75) * .5);
    const cp = V3(CHEST).applyMatrix4(uB[1]); turn(uB[2], cp, CHEST, yC, fC, sC);
    // 頭：身體怎麼倒，視線都盡量平；轉彎先往裡看。站著時望向太陽
    const sun = atan2(sin(G.SUN_AZ - s.yaw), cos(G.SUN_AZ - s.yaw)), yH = spring('yh', mix(-.10, clamp(-sun * .85, -1.2, .5), st) + f(2) * fd * .62 + dz * .06, 3, .85, dt) - hd * .58, fH = .05 + .06 * cr + .20 * dz + .14 * dv - .05 * gl - st * .03 - P.sink * .3 + f(3) * .08;
    turn(uB[3], V3(NECK).applyMatrix4(uB[2]), NECK, yH, fH - dn * st, hp * .12 + mix(sC * .22, U.x, st) + f(2) * fd * -.05);
    // 帽尖：被風拉直、轉頭時慢半拍
    const flut = sin(t * 9.1) * .5 + sin(t * 13.7 + 2) * .5, lift = spring('tl', .10 * vf * sp + .08 * gl + flut * (.03 + .05 * vf), 2.4, .30, dt, -A.y * .4), side = spring('ts', -springs.yh.v * .11 + flut * .05, 2.0, .32, dt);
    q1.setFromAxisAngle(AY, side).multiply(q2.setFromAxisAngle(AX, -lift)); m3.compose(t1.fromArray(TAIL), q1, one).multiply(m1.makeTranslation(-TAIL[0], -TAIL[1], -TAIL[2])); uB[4].multiplyMatrices(uB[3], m3);

    // 手：先決定手要在胸口的哪個方位，再讓它慢半拍甩過去
    const cc = V3(0, 1.32, 0).applyMatrix4(uB[2]), a = clamp(abs(ar) * 1.35, 0, 1.15), sway = sin(t * 1.9) * .022, l = [-.36, -.14 + sway, -.42], r = [.45, -.12 - sway, .34];
    if (ar > 0) { w3(l, [-.52, .05, -.30], a); w3(r, [.47, -.46, .10], a); } else { w3(l, [-.48, -.46, .00], a); w3(r, [.58, .03, .24], a); }
    w3(l, [-.10, -.36, -.40], cr * (1 - a * .6)); w3(r, [.33, .00, .41], cr * (1 - a * .6));                    // 壓低：前手貼著前膝切風，後手翹起來平衡
    w3(l, [-.56, .06, -.20], gl); w3(r, [.56, .10, .18], gl);                                              // 滑翔：兩手攤開當翅膀
    w3(l, [-.33, -.12, .40], dv); w3(r, [.34, -.08, .42], dv); w3(l, [-.36, -.10, .42], dz); w3(r, [.37, -.05, .41], dz);      // 俯衝、疾走：兩手往後甩
    l[1] += f(1) * .22 - reach * .10; r[1] += f(1) * .16 - reach * .12; l[2] -= f(1) * .06; w3(r, [.44, -.50, .10], f(3) * .9);
    w3(l, [-.215, -.415, -.165], st); w3(r, [.235, -.440, .105], st); w3(r, [.20, .40, -.40], P.arm);           // 站著自然垂下；結局伸手迎向光
    const tilt = lat * .55 * sp, place = (o, n) => { const x = o[0] * cos(tilt) + o[1] * sin(tilt), y = -o[0] * sin(tilt) + o[1] * cos(tilt); return V3(spring(n + 'x', cc.x + x, 2.1, .50, dt, -A.x * .30), max(spring(n + 'y', cc.y + y, 2.1, .50, dt, -A.y * .30), .10), spring(n + 'z', cc.z + o[2], 2.1, .50, dt, -A.z * .30)); };
    const hl = place(l, 'l'), hr = place(r, 'r'), up = o => clamp(o[1] + .15, 0, .5) * .10;
    for (const [n, hand, o, k, m] of [['L', hl, l, 5, -1], ['R', hr, r, 8, 1]]) {
      const sh = V3(J['sh' + n]); sh.y += up(o); sh.applyMatrix4(uB[2]); const e = ik(sh, hand, LA1, LA2, V3(m * .55, -.70, .30 + .25 * gl)), sv = springs[n.toLowerCase() + 'y'].v;
      seg(uB[k], J['sh' + n], J['el' + n], BEND['a' + n], sh, e.mid, e.p); seg(uB[k + 1], J['el' + n], J['wr' + n], BEND['a' + n], e.mid, hand, e.p);
      const dir = hand.clone().sub(e.mid).normalize(); dir.y += gl * .28 - .06 - clamp(sv * .12, -.4, .4); dir.z += .16 * sp; dir.x += m * .05;
      seg(uB[k + 2], J['wr' + n], TIP[n], PALM[n], hand, hand.clone().add(dir), V3(-m * (.35 + .65 * st), -.75 * sp - .05, .25 * sp));
    }

    // 腳：踩死在板子上，膝蓋吸收其他所有的動
    const knee = [V3(.70 + .3 * toe, 0, -.62 + .25 * heel), V3(.92, 0, .22 - .5 * cr - .3 * dz)];
    ['L', 'R'].forEach((n, i) => {
      const [fx, fz, yaw] = F.FEET[i], k = 11 + i * 3, foot = V3(fx, .136, fz).applyMatrix4(B), hip = V3(J['hi' + n]).applyMatrix4(uB[0]), e = ik(hip, foot, LL1, LL2, knee[i]);
      seg(uB[k], J['hi' + n], J['kn' + n], BEND['l' + n], hip, e.mid, e.p); seg(uB[k + 1], J['kn' + n], J['an' + n], BEND['l' + n], e.mid, foot, e.p);
      const a0 = J['an' + n]; uB[k + 2].makeRotationY(yaw).setPosition(fx, .136, fz).premultiply(B).multiply(m1.makeTranslation(-a0[0], -a0[1], -a0[2]));
    });
    for (const m of deck) m.matrix.copy(B);
  }

  /* ---------- 身上的布 ---------- */
  const part = (a, b, t) => a.map((v, i) => mix(v, b[i], t)), caps = [], CAPDEF = [
    [2, [0, 1.13, .0], [0, 1.31, .005], .108], [2, [-.15, 1.395, .012], [.15, 1.395, .012], .088], [3, [0, 1.52, .01], [0, 1.66, .02], .125], [0, [0, .90, .004], [0, 1.04, 0], .112],
    [11, J.hiL, J.knL, .090], [14, J.hiR, J.knR, .090], [12, J.knL, J.anL, .066], [15, J.knR, J.anR, .066], [5, J.shL, J.elL, .062], [8, J.shR, J.elR, .062],
    [0, [0, .84, .03], [0, 1.00, .02], .150], [11, part(J.hiL, J.knL, .25), J.knL, .100, .055], [14, part(J.hiR, J.knR, .25), J.knR, .100, .055], [0, [0, .90, 0], [0, 1.03, 0], .130],      // 10 給披風：隔著長衣的厚度；13 是腰帶的厚度
    [11, part(J.hiL, J.knL, .50), part(J.hiR, J.knR, .50), .060, .060, 14], [11, part(J.hiL, J.knL, .92), part(J.hiR, J.knR, .92), .075, .075, 14]];
  // 11、12 是長衣底下的大腿：根部細、膝蓋粗。抬腿時根部會高過腰帶，做一樣粗的話布上下都沒地方去，會被扯成兩半
  // 14、15 是撐在兩條大腿中間的橫桿：長衣包在兩條腿外面，不會掉進腿中間
  for (const d of CAPDEF) caps.push({ a: V3(), b: V3(), r: d[3], r0: d[4] || d[3] });
  const mats = { cape: { CAPE: 1 }, coat: { COAT: 1 }, sash: { SASH: 1 } }, make = (n, o) => G.Cloth(scene, o, { fragmentShader: CLOTH_F, uniforms: { uDash }, defines: mats[n] });
  const sat = (a, b, x) => G.smooth(a, b, x);
  // 披風：掛在披肩的下襬裡面，往下分成兩條燕尾，尾尖在外側
  const cape = make('cape', { cols: 26, rows: 30, weld: 15, wind: 1, spread: 3.0, flap: 1, iter: 7, skip: 3, pad: .030, caps: [0, 1, 2, 4, 5, 6, 7, 8, 9, 10], rest: (u, v) => { const x0 = v < .53 ? 0 : .10 * Math.pow((v - .53) / .47, 1.2), x1 = .265 + .50 * Math.pow(v, .80); return [mix(x0, x1, u), v * (1.22 + .44 * Math.pow(sin(min(u / .78, 1) * PI / 2), 1.6) - .16 * sat(.78, 1, u))]; } });
  // 長衣：腰帶底下圍一圈，前後都是縫一段再開衩，前短後長，跨在板上腿才施展得開
  const coat = make('coat', { cols: 24, rows: 11, weld: 5, wrap: 4, wind: .30, heavy: 1.5, spread: 0, flap: 2.6, iter: 5, damp: .978, bend: .22, pad: .016, caps: [13, 14, 15, 11, 12, 6, 7], under: cape, belt: 13, rest: (u, v) => [u * (.408 + .42 * v), v * (.665 - .22 * sat(.50, 1, u) - .03 * (1 - u))] });
  // 腰帶尾巴：一長一短
  const sash = make('sash', { cols: 6, rows: 14, weld: -1, wind: .95, spread: 0, flap: 1.5, iter: 4, pad: .050, caps: [3, 5, 7], rest: (u, v, s) => [.004 + u * (.040 + .030 * v), v * (s < 0 ? .86 : .66) + u * .03 * v] });
  const tied = (c, at) => { const list = []; for (let i = 0; i < c.W; i++) { const h = c.W / 2, s = i < h ? -1 : 1, u = s < 0 ? (h - 1 - i) / (h - 1) : (i - h) / (h - 1), p = at(u, s), w = F.weigh('torso', ...p); list.push({ p: V3(p), w }); } return list; };
  const onMantle = (u, s) => { const an = s * u * 1.18, y = F.hemY(an) + .012; let a = .05, b = .40; for (let i = 0; i < 24; i++) { const r = (a + b) / 2; if (F.mantle(sin(an) * r, y, cos(an) * r) < -.010) a = r; else b = r; } return [sin(an) * a, y, cos(an) * a]; };
  const PIECES = [
    [cape, tied(cape, onMantle), 0], [coat, tied(coat, (u, s) => { const an = s * u * PI; return [sin(an) * .137, .976, cos(an) * .121 + .004]; }), .25],
    [sash, tied(sash, (u, s) => [.128 + s * (.004 + u * .020), .990, -.094 - s * .006]), .2]];
  Object.assign(Rider, { bones: uB, cloths: { cape, coat, sash }, caps });      // 給測試看的（E22、E23）
  const rot = M4(), accW = V3(), wind = V3(), gN = V3(0, 1, 0), E = { wind, acc: accW, gN, lift: 0, caps }, bones = uB.map(() => M4());
  function hang() {
    for (let i = 0; i < NB; i++) bones[i].multiplyMatrices(rot, uB[i]);
    for (const [c, list] of PIECES) list.forEach(({ p, w }, i) => { t2.set(0, 0, 0); for (let k = 0; k < 6; k += 2) if (w[k + 1] > 0) t2.addScaledVector(t1.copy(p).applyMatrix4(bones[w[k]]), w[k + 1]); t2.toArray(c.pin, i * 3); });
    CAPDEF.forEach((d, i) => { caps[i].a.fromArray(d[1]).applyMatrix4(bones[d[0]]); caps[i].b.fromArray(d[2]).applyMatrix4(bones[d[5] || d[0]]); });
  }

  /* 換地方之後把布重新鋪好：披風、腰帶順著風；長衣先照兩腿垂直的樣子圍一圈，再讓腿抬到真正的姿勢把它頂起來。
     直接照抬著腿的姿勢鋪，布會落在大腿的另一側，從此卡在那裡 */
  function settle(n) {
    const wdir = t3.copy(wind).normalize().multiplyScalar(.8).clone(); wdir.y = -.5; const down = V3(0, -.95, 0).transformDirection(bones[0]).multiplyScalar(.95);
    for (const [c, , out] of PIECES) {
      const legs = c !== coat ? [] : [6, 7, 11, 12, 14, 15].map(i => [caps[i], caps[i].a.clone(), caps[i].b.clone(), V3(CAPDEF[i][1]).applyMatrix4(bones[0]), V3(CAPDEF[i][2]).applyMatrix4(bones[0])]);
      c.reset(c === coat ? down : wdir, out);
      for (let i = 1; i <= n; i++) { const k = min(i / (n * .7), 1); for (const [q, a, b, a0, b0] of legs) { q.a.lerpVectors(a0, a, k); q.b.lerpVectors(b0, b, k); } c.step(1 / 120, E); }
    }
  }

  /* ---------- 每幀 ---------- */
  const prevV = V3(), fwd = V3(), right = V3(), upv = V3(), acc = V3(), A = V3(), upL = V3(), inv = M4(); let first = true, carry = 0;
  /* s：pos、vel（世界）、yaw（0＝朝 -Z、正＝往右）、up（站的面的法線）、crouch、steer、air（0 貼地、.25 俯衝、1 滑翔）、dash、stand、lift（離地）、ground（腳下沙面法線）、arm、hit、reset */
  Rider.update = function (dt, s) {
    const k = r => 1 - exp(-r * dt); fresh = first || !!s.reset;
    P.crouch += (s.crouch - P.crouch) * k(9); P.dash += (s.dash - P.dash) * k(7); P.air += (s.air - P.air) * k(5); P.stand += (s.stand - P.stand) * k(2.4); P.arm += ((s.arm || 0) - P.arm) * k(1.6);
    if (fresh) { P.crouch = s.crouch; P.stand = s.stand; P.air = s.air; P.dash = s.dash; P.arm = s.arm || 0; prevV.copy(s.vel); }
    uDash.value = P.dash;
    // 腳下的面：貼著沙、朝著前進方向。身體怎麼倒全在 pose 裡
    fwd.set(sin(s.yaw), 0, -cos(s.yaw)); upv.copy(s.up).normalize(); right.crossVectors(fwd, upv).normalize(); fwd.crossVectors(upv, right).normalize();
    rot.makeBasis(right, upv, t1.copy(fwd).negate());
    acc.copy(s.vel).sub(prevV).divideScalar(max(dt, 1e-3)); prevV.copy(s.vel);
    inv.copy(rot).transpose(); A.copy(acc).clampLength(0, 60).applyMatrix4(inv); upL.set(0, 1, 0).applyMatrix4(inv);
    const v = s.vel.length(), time = G.U.uTime.value; pose(dt, time, s, A, upL, v);
    root.matrix.copy(rot).setPosition(s.pos); root.updateMatrixWorld(true);
    // 風＝迎面風（縮小、封頂，照真的速度布會直直貼成一片）＋沙海上的風
    accW.copy(acc).multiplyScalar(.30).clampLength(0, 26);
    const w = v > .1 ? min(v * .30, 12.5) / v : 0; wind.set(-s.vel.x * w, -s.vel.y * w * .5 + .6 * P.air, -s.vel.z * w);
    const gust = .75 + .25 * sin(time * .7) + .2 * sin(time * 1.9 + 1), amb = (3.2 + 2.6 * P.stand) * gust, wd = s.windDir || G.wind; wind.x += wd.x * amb; wind.z += wd.y * amb; wind.y += .7 * P.stand;
    gN.copy(s.ground || AY); E.lift = s.lift || 0;
    hang();
    if (fresh) { settle(first ? 150 : 80); first = fresh = false; }
    carry = min(carry + min(dt, 1 / 20), 1 / 20); while (carry >= 1 / 120) { for (const [c] of PIECES) c.step(1 / 120, E); carry -= 1 / 120; }
    for (const [c] of PIECES) c.show(s.pos);
  };
};
})();
