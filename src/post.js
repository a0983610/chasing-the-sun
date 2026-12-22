/* ============================================================
   post.js — 後製：泛光、陽光光束、動態模糊、調色、反鋸齒、銳化放大；內部解析度可調
   場景先畫到半浮點畫布（alpha＝要不要動態模糊，旅人寫 0），再一路處理到螢幕。
   ============================================================ */
(function () {
'use strict';
const T = THREE, G = window.G;
const LEVELS = 6;
// 這裡讀貼圖一律 textureLod：放在 if／迴圈裡的 texture() 要算梯度，D3D 會把整段攤平照跑（見 開發筆記 D012）
const LUM = 'float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }\n';

const DOWN = LUM + `
uniform sampler2D tex; uniform vec2 px; uniform float first;
vec3 s(vec2 o){ vec3 c=min(textureLod(tex,vUv+o*px,0.).rgb,vec3(40.)); if(first>.5) c/=1.+lum(c)*.12; return c; }
void main(){
  vec3 c=s(vec2(0))*.25+(s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)))*.125+(s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,-2))+s(vec2(0,2)))*.0625;
  if(first>.5){ float l=lum(c); c*=smoothstep(.75,2.6,l)*.92+.08; }
  gl_FragColor=vec4(c,1.);
}`;
const UP = `
uniform sampler2D tex, base; uniform vec2 px; uniform float w;
void main(){
  vec3 c=textureLod(tex,vUv,0.).rgb*.25;
  c+=(textureLod(tex,vUv+px*vec2(-1,0),0.).rgb+textureLod(tex,vUv+px*vec2(1,0),0.).rgb+textureLod(tex,vUv+px*vec2(0,-1),0.).rgb+textureLod(tex,vUv+px*vec2(0,1),0.).rgb)*.125;
  c+=(textureLod(tex,vUv+px*vec2(-1,-1),0.).rgb+textureLod(tex,vUv+px*vec2(1,-1),0.).rgb+textureLod(tex,vUv+px*vec2(-1,1),0.).rgb+textureLod(tex,vUv+px*vec2(1,1),0.).rgb)*.0625;
  gl_FragColor=vec4(textureLod(base,vUv,0.).rgb+c*w,1.);
}`;
/* 光束：只留天空裡靠太陽的亮光，再朝太陽的位置一路抹開 */
const RAY_MASK = LUM + `
uniform sampler2D tex, dep; uniform vec2 sun; uniform float asp;
void main(){
  float d=textureLod(dep,vUv,0.).x; vec3 c=min(textureLod(tex,vUv,0.).rgb,vec3(6.));
  vec2 v=(vUv-sun)*vec2(asp,1.); float r=exp(-dot(v,v)*3.2);
  gl_FragColor=vec4(c*step(.99999,d)*r*smoothstep(.35,1.6,lum(c)),1.);
}`;
const RAY_BLUR = `
uniform sampler2D tex; uniform vec2 sun; uniform float len;
void main(){ vec2 v=(sun-vUv)*len; vec3 c=vec3(0.); float w=0.;
  for(int i=0;i<7;i++){ float k=1.-float(i)*.085; c+=textureLod(tex,vUv+v*float(i)/7.,0.).rgb*k; w+=k; }
  gl_FragColor=vec4(c/w,1.); }`;

const COMPOSITE = LUM + `
uniform sampler2D tex, dep, bloom, rays;
uniform mat4 uReproj; uniform vec2 res, sun; uniform float uBlur, uBloom, uRays, uExpo, uSat, uCold, uDash, uRed, uDof, uFocus, uNear, uFar, uTimeP, uAsp, uSunOn, uFade;
vec3 aces(vec3 v){
  v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
  vec3 a=v*(v+.0245786)-.000090537, b=v*(.983729*v+.4329510)+.238081; v=a/b;
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.);
}
float h12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
void main(){
  float d=textureLod(dep,vUv,0.).x;
  vec4 c0=textureLod(tex,vUv,0.); vec3 c=c0.rgb;
  if(uBlur>.001){
    vec4 q=uReproj*vec4(vUv*2.-1.,d*2.-1.,1.); vec2 v=(vUv-(q.xy/q.w*.5+.5))*uBlur*c0.a;
    float l=length(v*vec2(uAsp,1.)); v*=min(1.,.045/max(l,1e-5));
    if(l>.0012){
      float j=h12(gl_FragCoord.xy+fract(uTimeP)*61.)-.5, w=1.;
      for(int i=0;i<5;i++){ vec4 s=textureLod(tex,vUv+v*((float(i)+j)/5.-.4),0.); float k=.02+s.a; c+=min(s.rgb,vec3(24.))*k; w+=k; }
      c/=w;
    }
  }
#ifdef DOF
  if(uDof>.001){
    float z=uNear*uFar/(uFar-d*(uFar-uNear)); float co=clamp(abs(z-uFocus)/z*uDof,0.,1.)*.0085*smoothstep(uFocus*.98,uFocus*1.3,z+step(z,uFocus)*uFocus);
    float w=1., an=h12(gl_FragCoord.xy)*6.283;
    for(int i=0;i<18;i++){ float r=sqrt((float(i)+.5)/18.); an+=2.39996; vec2 o=vec2(cos(an),sin(an))*r*co*vec2(1./uAsp,1.);
      float zs=uNear*uFar/(uFar-textureLod(dep,vUv+o,0.).x*(uFar-uNear)); float k=step(uFocus*.8,zs)*step(z*.82,zs)+.001; c+=min(textureLod(tex,vUv+o,0.).rgb,vec3(20.))*k; w+=k; }
    c/=w;
  }
#endif
  vec3 b=textureLod(bloom,vUv,0.).rgb;
  c+=b*uBloom;
  c+=textureLod(rays,vUv,0.).rgb*uRays;
  // 鏡頭眩光：太陽附近一圈很淡的暖暈＋一道橫光，被沙丘擋住就沒有
  vec2 sv=(vUv-sun)*vec2(uAsp,1.); float sr=length(sv);
  c+=vec3(1.,.55,.25)*uSunOn*(exp(-abs(sv.y)*190.)*exp(-abs(sv.x)*3.4)*.16+exp(-pow((sr-.36)*26.,2.))*.012);
  c*=uExpo;
  // 調色：暗部推青藍、亮部推金，飽和度跟著太陽與速度走
  float l=lum(c);
  vec3 sh=mix(vec3(1.),vec3(.88,.98,1.17),(1.-smoothstep(0.,.42,l))*uCold);
  vec3 hi=mix(vec3(1.),vec3(1.035,1.,.94),smoothstep(.35,1.6,l));
  c*=sh*hi; c=max(mix(vec3(lum(c)),c,uSat),0.);
  c=aces(c*1.02);
  c=pow(c,vec3(1./2.2));
  c=mix(c,c*c*(3.-2.*c),.20);                               // 輕輕加一點對比
  vec2 e=vUv-.5; float vg=dot(e,e);
  c*=1.-vg*(.42+uDash*.35)*vec3(.92,1.,1.04);
  c=mix(c,c*vec3(1.05,.86,.80),uRed*vg*1.6);
  c*=uFade;
  gl_FragColor=vec4(c,lum(c));
}`;
/* 反鋸齒＋銳化＋放大到螢幕＋細顆粒，全部擠在一個 pass（分開寫要多付 0.7 毫秒，見 開發筆記 D012）。
   顆粒順便把天空漸層的色帶打散 */
const FINAL = `
uniform sampler2D tex; uniform vec2 px; uniform float uTimeP, uSharp, uAb;
float h12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
void main(){
  vec4 m=textureLod(tex,vUv,0.), a=textureLod(tex,vUv+px*vec2(-1,-1),0.), b=textureLod(tex,vUv+px*vec2(1,-1),0.), c=textureLod(tex,vUv+px*vec2(-1,1),0.), d=textureLod(tex,vUv+px*vec2(1,1),0.);
  float lo=min(m.a,min(min(a.a,b.a),min(c.a,d.a))), hi=max(m.a,max(max(a.a,b.a),max(c.a,d.a)));
  vec3 o;
  if(hi-lo<max(.030,hi*.09)){
    vec3 mn=min(m.rgb,min(min(a.rgb,b.rgb),min(c.rgb,d.rgb))), mx=max(m.rgb,max(max(a.rgb,b.rgb),max(c.rgb,d.rgb)));
    o=clamp(m.rgb+(m.rgb*4.-a.rgb-b.rgb-c.rgb-d.rgb)*uSharp,mn*.96,mx*1.04);
  }else{
    vec2 dir=vec2(-((a.a+b.a)-(c.a+d.a)),(a.a+c.a)-(b.a+d.a));
    float rd=max((a.a+b.a+c.a+d.a)*.03,.004), k=1./(min(abs(dir.x),abs(dir.y))+rd);
    dir=clamp(dir*k,-8.,8.)*px;
    vec4 A=.5*(textureLod(tex,vUv+dir*(-1./6.),0.)+textureLod(tex,vUv+dir*(1./6.),0.));
    vec4 B=A*.5+.25*(textureLod(tex,vUv-dir*.5,0.)+textureLod(tex,vUv+dir*.5,0.));
    o=(B.a<lo||B.a>hi)?A.rgb:B.rgb;
  }
  if(uAb>.001){ vec2 ed=vUv-.5, q=ed*dot(ed,ed)*uAb; o.r=mix(o.r,textureLod(tex,vUv+q,0.).r,.85); o.b=mix(o.b,textureLod(tex,vUv-q,0.).b,.85); }
  float n=h12(gl_FragCoord.xy+fract(uTimeP*.37)*911.)+h12(gl_FragCoord.xy+fract(uTimeP*.71)*577.)-1.;
  gl_FragColor=vec4(o+n*(.008+.010*(1.-dot(o,vec3(.33)))),1.);
}`;

G.buildPost = function (renderer) {
  const tx = () => ({ value: null }), v2 = () => ({ value: new T.Vector2() }), f = x => ({ value: x });
  const mDown = G.fsMat(DOWN, { tex: tx(), px: v2(), first: f(0) });
  const mUp = G.fsMat(UP, { tex: tx(), base: tx(), px: v2(), w: f(1) });
  const mMask = G.fsMat(RAY_MASK, { tex: tx(), dep: tx(), sun: v2(), asp: f(1.7) });
  const mRay = G.fsMat(RAY_BLUR, { tex: tx(), sun: v2(), len: f(0.3) });
  const mComp = G.fsMat(COMPOSITE, {
    tex: tx(), dep: tx(), bloom: tx(), rays: tx(), uReproj: f(new T.Matrix4()), res: v2(), sun: v2(),
    uBlur: f(0.5), uBloom: f(0.055), uRays: f(0.5), uExpo: f(1), uSat: f(1.06), uCold: f(1), uDash: f(0), uRed: f(0),
    uDof: f(0), uFocus: f(6), uNear: f(0.3), uFar: f(16000), uTimeP: f(0), uAsp: f(1.7), uSunOn: f(0), uFade: f(1),
  }, { defines: {} });
  const mFinal = G.fsMat(FINAL, { tex: tx(), px: v2(), uTimeP: f(0), uSharp: f(0.12), uAb: f(0) });
  let scene = null, ldr, ray, down = [], up = [], W = 0, H = 0;
  const post = G.post = { comp: mComp.uniforms, final: mFinal.uniforms, scale: 1 };
  const prevVP = new T.Matrix4(), vp = new T.Matrix4(), inv = new T.Matrix4(), sp = new T.Vector4();
  let havePrev = false;
  const free = r => { if (r) { if (r.depthTexture) r.depthTexture.dispose(); r.dispose(); } };

  post.resize = function (cssW, cssH, scale) {
    post.scale = scale; W = Math.max(64, Math.round(cssW * scale)); H = Math.max(64, Math.round(cssH * scale));
    [scene, ldr, ...down, ...up].forEach(free); if (ray) ray.forEach(free);
    scene = G.rt(W, H, { depthBuffer: true });
    scene.depthTexture = new T.DepthTexture(W, H, T.UnsignedIntType);
    scene.depthTexture.format = T.DepthFormat;
    const b8 = { type: T.UnsignedByteType };
    ldr = G.rt(W, H, b8);
    down = []; up = []; const bl = { type: T.UnsignedInt101111Type, format: T.RGBFormat };      // 泛光不用透明度，三個通道擠在 32 位元裡，頻寬少一半
    let w = W, h = H;
    for (let i = 0; i < LEVELS; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); down.push(G.rt(w, h, bl)); if (i < LEVELS - 1) up.push(G.rt(w, h, bl)); }
    ray = [0, 1].map(() => G.rt(Math.max(2, W >> 2), Math.max(2, H >> 2)));
    post.target = scene; post.w = W; post.h = H; havePrev = false;
  };
  const pass = (m, t) => G.fsPass(renderer, m, t);

  post.render = function (camera, dt, o) {
    const dof = o.dof || 0;                                   // 景深只有標題和拍照用，另編一支，平常不付錢
    if (!!dof !== !!mComp.defines.DOF) { if (dof) mComp.defines.DOF = 1; else delete mComp.defines.DOF; mComp.needsUpdate = true; }
    mComp.uniforms.uDof.value = dof;
    renderer.autoClear = false;                               // 每個 pass 都會整張蓋掉，不用先清
    // 泛光
    let src = scene.texture, sw = W, sh = H;
    for (let i = 0; i < LEVELS; i++) {
      mDown.uniforms.tex.value = src; mDown.uniforms.px.value.set(1 / sw, 1 / sh); mDown.uniforms.first.value = i === 0 ? 1 : 0;
      pass(mDown, down[i]); src = down[i].texture; sw = down[i].width; sh = down[i].height;
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      mUp.uniforms.tex.value = src; mUp.uniforms.base.value = down[i].texture; mUp.uniforms.px.value.set(1 / sw, 1 / sh); mUp.uniforms.w.value = 1.15;
      pass(mUp, up[i]); src = up[i].texture; sw = up[i].width; sh = up[i].height;
    }
    // 太陽在畫面上的位置
    const L = G.U.uSunDir.value;
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    sp.set(camera.position.x + L.x * 5000, camera.position.y + L.y * 5000, camera.position.z + L.z * 5000, 1).applyMatrix4(vp);
    const front = sp.w > 0, sx = sp.x / sp.w * 0.5 + 0.5, sy = sp.y / sp.w * 0.5 + 0.5;
    const near = front ? 1 - G.smooth(0.55, 1.05, Math.max(Math.abs(sx - 0.5), Math.abs(sy - 0.5))) : 0;
    const vis = near * G.U.uSunVis.value * (1 - G.U.uStorm.value * 0.8);
    if (vis > 0.01) {
      mMask.uniforms.tex.value = scene.texture; mMask.uniforms.dep.value = scene.depthTexture; mMask.uniforms.sun.value.set(sx, sy); mMask.uniforms.asp.value = W / H;
      pass(mMask, ray[0]);
      mRay.uniforms.sun.value.set(sx, sy);
      let a = 0;
      for (const l of [0.14, 0.42, 0.9]) { mRay.uniforms.tex.value = ray[a].texture; mRay.uniforms.len.value = l; pass(mRay, ray[1 - a]); a = 1 - a; }
      mComp.uniforms.rays.value = ray[a].texture;
    }
    const c = mComp.uniforms;
    c.tex.value = scene.texture; c.dep.value = scene.depthTexture; c.bloom.value = src; c.res.value.set(W, H); c.sun.value.set(sx, sy);
    c.uRays.value = 0.62 * vis; c.uSunOn.value = o.sunSeen * vis; c.uAsp.value = W / H;
    c.uNear.value = camera.near; c.uFar.value = camera.far; c.uTimeP.value = G.U.uTime.value; c.uExpo.value = G.exposure * (o.expo || 1);
    // 動態模糊：這一格的位置用上一格的鏡頭看會在哪；快門時間固定，跟 fps 無關
    inv.copy(vp).invert();
    c.uReproj.value.multiplyMatrices(prevVP, inv);
    c.uBlur.value = havePrev && !o.still ? G.clamp(o.blur * (1 / 60) / Math.max(dt, 1 / 240), 0, 1) : 0;
    prevVP.copy(vp); havePrev = true;
    pass(mComp, ldr);
    mFinal.uniforms.tex.value = ldr.texture; mFinal.uniforms.px.value.set(1 / W, 1 / H); mFinal.uniforms.uTimeP.value = G.U.uTime.value;
    mFinal.uniforms.uSharp.value = 0.10 + (1 - post.scale) * 0.12;
    pass(mFinal, null);
    renderer.autoClear = true;
  };
};
})();
