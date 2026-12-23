/* ============================================================
   core.js — 全遊戲共用：方位常數、共用 uniform、大氣（天色）、共用 GLSL、全螢幕 pass
   classic script，掛在 window.G。座標：前進是 -Z、右邊是 +X、上面是 +Y，單位公尺。
   天空、霧、環境光共用同一個天色函式，遠處沙丘才會自然融進天空（見 開發筆記 D007）。
   ============================================================ */
(function () {
'use strict';
const T = THREE;
const DEG = Math.PI / 180;
const G = window.G = {};
G.touch = matchMedia('(pointer: coarse)').matches;      // 這台主要用手指操作（手機、平板）。有觸控螢幕的筆電不算，它的主力還是滑鼠

/* ---------- 方位 ---------- */
G.TILE = 2048;                       // 高度圖一塊幾公尺（四邊接得起來）
G.TILE_ROT = Math.atan(0.382);       // 高度圖轉一個角度鋪，直直往前走不會走回同一片沙丘
G.SUN_AZ = 36 * DEG;                 // 太陽在前方偏右幾度，整場不變（影子才能先烘好，D006）
G.WIND_AZ = -40 * DEG;               // 風往前方偏左吹；沙丘的陡面朝這邊
const azDir = a => new T.Vector2(Math.sin(a), -Math.cos(a));
G.sunAz = azDir(G.SUN_AZ);
G.wind = azDir(G.WIND_AZ);
const cr = Math.cos(G.TILE_ROT), sr = Math.sin(G.TILE_ROT);
G.toTile = (x, z) => [(cr * x - sr * z) / G.TILE, (sr * x + cr * z) / G.TILE];

G.clamp = (x, a, b) => x < a ? a : x > b ? b : x;
G.lerp = (a, b, t) => a + (b - a) * t;
G.smooth = (a, b, x) => { const t = G.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
G.damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

/* 有種子的亂數：同一個種子同一片沙漠 */
G.rng = function (seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/* ---------- 共用 uniform：所有材質指到同一個物件，改一次全部跟著變 ---------- */
const V3 = (x, y, z) => ({ value: new T.Vector3(x, y, z) });
const U = G.U = {
  uTime: { value: 0 },
  uCam: V3(0, 0, 0),
  uSunDir: V3(0, 0.3, -1),
  uSunAz: { value: G.sunAz },
  uSunTan: { value: 0.3 },
  uSunCol: V3(7, 4.4, 2.3),
  uSunVis: { value: 1 },             // 太陽圓盤的亮度
  uSkyZen: V3(0, 0, 0), uSkyMid: V3(0, 0, 0),
  uHorSun: V3(0, 0, 0), uHorAway: V3(0, 0, 0), uGlow: V3(0, 0, 0),
  uAmbUp: V3(0, 0, 0), uBounce: V3(0, 0, 0),
  uMoonCol: V3(0, 0, 0),
  uNight: { value: 0 },
  uFog: { value: new T.Vector4(0.00026, 0.0016, 0.045, 0) },   // 底霧、谷霧濃度、谷霧隨高度變薄、谷霧基準高度
  uStorm: { value: 0 },
  uStormCol: V3(0.56, 0.37, 0.215),
  uWind: { value: G.wind },
  uNoise: { value: null },
  uRipple: { value: null },
  uShadeTex: { value: null },
  uTileRot: { value: new T.Vector2(cr, sr) },
  uShadow0: { value: null }, uShadow1: { value: null },
  uShadowMat0: { value: new T.Matrix4() }, uShadowMat1: { value: new T.Matrix4() },
  uShadowOn: { value: new T.Vector2(0, 0) },
  uRider: { value: new T.Vector4(0, 0, 0, 0) },                // 旅人位置、離地高度（接觸陰影用）
  uGlowRider: V3(0, 0, 0),                                     // 光之疾走時旅人照在沙上的光
};

/* ---------- 天色：照太陽仰角（度）排的色票，中間內插 ---------- */
const P = (e, zen, mid, away, hor, glow, sun, amb, bounce, moon, expo) => ({ e, zen, mid, away, hor, glow, sun, amb, bounce, moon, expo });
const PAL = [
  P(20,  [.030,.135,.205], [.095,.330,.375], [.430,.400,.370], [.90,.600,.330], [.55,.31,.12], [5.6,3.65,1.95], [.235,.270,.520], [.25,.15,.11], [0,0,0], 1.00),
  P(11,  [.027,.108,.180], [.100,.270,.325], [.400,.320,.325], [1.00,.560,.240], [.80,.38,.12], [6.2,3.45,1.50], [.235,.240,.510], [.26,.14,.10], [0,0,0], 1.00),
  P(5.5, [.026,.072,.155], [.145,.195,.290], [.340,.215,.285], [1.20,.460,.145], [1.20,.40,.09], [6.9,2.85,.90], [.235,.205,.480], [.26,.12,.10], [0,0,0], 1.02),
  P(1.5, [.026,.045,.120], [.170,.110,.215], [.250,.135,.225], [1.25,.290,.085], [1.30,.27,.05], [6.2,1.75,.42], [.195,.150,.390], [.20,.075,.08], [0,0,0], 1.08),
  P(-3,  [.010,.019,.056], [.045,.042,.110], [.065,.055,.115], [.460,.120,.075], [.30,.06,.02], [.6,.12,.03], [.062,.066,.160], [.03,.02,.03], [.05,.08,.14], 1.25),
  P(-10, [.0035,.0075,.021],[.0085,.018,.042],[.016,.028,.056], [.038,.036,.066], [0,0,0], [0,0,0], [.026,.044,.108], [.01,.012,.02], [.150,.250,.46], 1.55),
];
const lerpArr = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
G.palette = function (e) {
  if (e >= PAL[0].e) return PAL[0];
  for (let i = 1; i < PAL.length; i++) if (e >= PAL[i].e) {
    const a = PAL[i], b = PAL[i - 1], t = (e - a.e) / (b.e - a.e), o = {};
    for (const k in a) o[k] = Array.isArray(a[k]) ? lerpArr(a[k], b[k], t) : a[k] + (b[k] - a[k]) * t;
    return o;
  }
  return PAL[PAL.length - 1];
};
G.sunElev = 14;
G.exposure = 1;
G.setSun = function (elevDeg) {
  const p = G.palette(elevDeg), e = elevDeg * DEG;
  G.sunElev = elevDeg;
  U.uSunDir.value.set(G.sunAz.x * Math.cos(e), Math.sin(e), G.sunAz.y * Math.cos(e));
  U.uSunTan.value = Math.tan(e);
  U.uSunCol.value.fromArray(p.sun);
  U.uSkyZen.value.fromArray(p.zen); U.uSkyMid.value.fromArray(p.mid);
  U.uHorSun.value.fromArray(p.hor); U.uHorAway.value.fromArray(p.away);
  U.uGlow.value.fromArray(p.glow);
  U.uAmbUp.value.fromArray(p.amb); U.uBounce.value.fromArray(p.bounce);
  U.uMoonCol.value.fromArray(p.moon);
  U.uSunVis.value = G.smooth(-2.2, 0.5, elevDeg);
  U.uNight.value = 1 - G.smooth(-9, 0.5, elevDeg);
  G.exposure = p.expo;
};

/* ---------- 共用 GLSL ---------- */
const GLSL = G.GLSL = {};
GLSL.uniforms = `
uniform float uTime, uSunTan, uSunVis, uNight, uStorm;
uniform vec3 uCam, uSunDir, uSunCol, uSkyZen, uSkyMid, uHorSun, uHorAway, uGlow, uAmbUp, uBounce, uMoonCol, uStormCol, uGlowRider;
uniform vec2 uSunAz, uWind, uTileRot, uShadowOn;
uniform vec4 uFog, uRider;
uniform sampler2D uNoise, uRipple, uShadeTex;
uniform mat4 uShadowMat0, uShadowMat1;
`;
GLSL.hash = `
float hash11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2  hash22(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
vec3  hash32(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yxz+33.33); return fract((p3.xxy+p3.yzz)*p3.zyx); }
vec3  hash33(vec3 p3){ p3=fract(p3*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yxz+33.33); return fract((p3.xxy+p3.yxx)*p3.zyx); }
`;
/* 天色（不含太陽圓盤、雲、星星）和霧 */
GLSL.atmos = `
vec3 skyBase(vec3 d){
  float y=max(d.y,0.);
  vec2 dh=normalize(d.xz+vec2(1e-5));
  float az=dot(dh,uSunAz)*.5+.5;
  float warm=az*az*(.35+.65*az);
  vec3 hor=mix(uHorAway,uHorSun,warm);
  vec3 c=mix(hor,uSkyMid,(1.-exp(-y*6.2))*(1.-.22*warm));
  c=mix(c,uSkyZen,1.-exp(-y*y*3.6));
  float mu=max(dot(d,uSunDir),0.);
  c+=uGlow*(.16*pow(mu,5.)+.34*pow(mu,26.)+.75*pow(mu,190.));
  return c;
}
/* 霧的顏色＝地平線那個方位的天色 */
vec3 fogColor(vec3 rd){
  vec3 c=skyBase(normalize(vec3(rd.x,clamp(rd.y*.5+.012,.012,.2),rd.z)));
  float f=.62+.38*(dot(normalize(rd.xz+vec2(1e-5)),uSunAz)*.5+.5);
  return mix(c,uStormCol*f*(mix(vec3(dot(uHorSun,vec3(.33))),uHorSun,.45)*.9+.28),uStorm);
}
/* 回傳剩多少透過去：底霧跟距離成正比，谷霧隨高度變薄（解析積分） */
float fogAmount(vec3 p){
  vec3 v=p-uCam; float d=length(v);
  float k=uFog.z*v.y;
  float h=abs(k)>1e-3?(1.-exp(-k))/k:1.-k*.5;
  float od=d*uFog.x+d*uFog.y*exp(-uFog.z*max(uCam.y-uFog.w,-10.))*h;
  od+=uStorm*(d*.0165);
  return exp(-od);
}
vec3 applyFog(vec3 c,vec3 p){
  vec3 rd=normalize(p-uCam);
  return mix(fogColor(rd),c,fogAmount(p));
}
`;
/* 高度圖座標、烘好的坡度／地平線／遮蔽 */
GLSL.tile = `
vec2 tileUV(vec2 p){ return vec2(uTileRot.x*p.x-uTileRot.y*p.y, uTileRot.y*p.x+uTileRot.x*p.y)/2048.; }
float duneShadow(float hor){ float w=.035+hor*.10; return smoothstep(hor-w,hor+w,uSunTan+.012); }
`;
/* 讀高度圖（32 位元浮點）。手機的顯示卡多半不會幫這種貼圖內插，讀出來全是 0，沙丘會整片變平，就自己內插（見 開發筆記 D018） */
GLSL.height = `
#ifdef SOFT_LINEAR
float heightTexel(sampler2D m,vec2 uv,int l){
  ivec2 n=textureSize(m,l); vec2 p=fract(uv)*vec2(n)-.5, i=floor(p), f=p-i; ivec2 a=ivec2(i), b=(a+1)&(n-1); a&=n-1;
  return mix(mix(texelFetch(m,a,l).x,texelFetch(m,ivec2(b.x,a.y),l).x,f.x),mix(texelFetch(m,ivec2(a.x,b.y),l).x,texelFetch(m,b,l).x,f.x),f.y);
}
float heightAt(sampler2D m,vec2 uv,float lod){ int l=int(lod); float f=lod-float(l), h=heightTexel(m,uv,l); return f>0.?mix(h,heightTexel(m,uv,l+1),f):h; }
#else
float heightAt(sampler2D m,vec2 uv,float lod){ return textureLod(m,uv,lod).x; }
#endif
`;
/* 兩張影子：0 管旅人附近，1 管遺跡 */
GLSL.shadow = `
uniform highp sampler2DShadow uShadow0, uShadow1;
float shadowTap(highp sampler2DShadow m, vec3 s, float r){
  float a=0.;
  a+=textureLod(m,vec3(s.xy+vec2(-.6,-.35)*r,s.z),0.); a+=textureLod(m,vec3(s.xy+vec2(.35,-.7)*r,s.z),0.);
  a+=textureLod(m,vec3(s.xy+vec2(.7,.3)*r,s.z),0.);    a+=textureLod(m,vec3(s.xy+vec2(-.3,.75)*r,s.z),0.);
  return a*.25;
}
float propShadow(vec3 p){
  float s=1.;
  if(uShadowOn.x>.5){
    vec3 q=(uShadowMat0*vec4(p,1.)).xyz; vec2 e=abs(q.xy-.5);
    if(max(e.x,e.y)<.49&&q.z<1.) s=min(s,shadowTap(uShadow0,vec3(q.xy,q.z-.00035),1./420.));
  }
  if(uShadowOn.y>.5){
    vec3 q=(uShadowMat1*vec4(p,1.)).xyz; vec2 e=abs(q.xy-.5); float m=max(e.x,e.y);
    if(m<.495&&q.z<1.) s=min(s,mix(shadowTap(uShadow1,vec3(q.xy,q.z-.0011),1./1300.),1.,smoothstep(.42,.495,m)));
  }
  return s;
}
`;
G.common = GLSL.uniforms + GLSL.hash + GLSL.atmos + GLSL.tile + GLSL.height + GLSL.shadow;

/* 材質：把共用 uniform 和 GLSL 都接上 */
G.mat = function (o) {
  const m = new T.ShaderMaterial(Object.assign({}, o, {
    defines: Object.assign({}, o.defines, G.softDefines()),
    uniforms: Object.assign({}, U, o.uniforms || {}),
    vertexShader: G.common + o.vertexShader,
    fragmentShader: G.common + o.fragmentShader,
  }));
  return m;
};

/* ---------- 全螢幕 pass ---------- */
const tri = new T.BufferGeometry();
tri.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
G.fsTri = tri;
const fsCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const fsScene = new T.Scene();
const fsMesh = new T.Mesh(tri, null);
fsMesh.frustumCulled = false;
fsScene.add(fsMesh);
fsScene.matrixWorldAutoUpdate = false;
G.fsVert = 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }';
G.fsMat = (frag, uniforms, extra) => new T.ShaderMaterial(Object.assign({
  vertexShader: G.fsVert, fragmentShader: 'precision highp float; precision highp int; varying vec2 vUv;\n' + frag,
  uniforms: uniforms || {}, depthTest: false, depthWrite: false,
}, extra || {}));
G.fsPass = function (renderer, mat, target) {
  fsMesh.material = mat;
  renderer.setRenderTarget(target || null);
  renderer.render(fsScene, fsCam);
};
G.rt = function (w, h, o) {
  return new T.WebGLRenderTarget(w, h, Object.assign({
    type: T.HalfFloatType, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter,
    depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
  }, o || {}));
};
/* 這台的顯示卡會不會幫浮點貼圖內插。只問有沒有支援不夠：有的 iPhone 說有、實際沒做，所以拿 0 和 1 的中間點真的讀一次，要讀到 0.5 */
G.softLinear = false;
G.softDefines = () => G.softLinear ? { SOFT_LINEAR: 1 } : {};
G.probe = function (renderer) {
  G.softLinear = true; if (!renderer.getContext().getExtension('OES_texture_float_linear')) return;
  const t = new T.DataTexture(new Float32Array([0, 1]), 2, 1, T.RedFormat, T.FloatType), r = G.rt(1, 1, { type: T.UnsignedByteType }), m = G.fsMat('uniform sampler2D t; void main(){ gl_FragColor=vec4(textureLod(t,vec2(.5),0.).x); }', { t: { value: t } }), px = new Uint8Array(4);
  t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true;
  G.fsPass(renderer, m, r); renderer.readRenderTargetPixels(r, 0, 0, 1, 1, px); renderer.setRenderTarget(null); t.dispose(); r.dispose(); m.dispose();
  G.softLinear = Math.abs(px[0] - 128) > 20;
};
G.setSun(14);
})();
