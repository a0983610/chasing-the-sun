/* ============================================================
   ruins.js — 遺跡、日輪、沙鰩：把 shapes.js 塑好的網格擺進世界，加上石頭和布的材質
   擺哪裡是 world.js 決定的，這裡只管長什麼樣子。
   ============================================================ */
(function () {
'use strict';
const T = THREE, G = window.G;
const Ruins = G.Ruins = {};
const { sin, cos, PI, max, min } = Math;

/* ---------- 石頭：顏色有層次、朝上的面積沙、底部跟沙融在一起、刻槽會發光 ---------- */
const STONE_V = `
attribute float aAO; varying vec3 vP,vN,vB,vFC; varying float vA,vGr; uniform sampler2D uHeightTex;
#ifdef USE_INSTANCING
#define MM modelMatrix*instanceMatrix
#else
#define MM modelMatrix
#endif
void main(){ mat4 M=MM; vec4 w=M*vec4(position,1.); vP=w.xyz; vB=position; vA=aAO; vN=mat3(M)*normal; vGr=heightAt(uHeightTex,tileUV(vP.xz),0.); vFC=fogColor(normalize(vP-uCam)); gl_Position=projectionMatrix*viewMatrix*w; }`;
const STONE_F = G.GLSL.lit + `
varying vec3 vP,vN,vB,vFC; varying float vA,vGr; uniform float uLit,uSeed,uFlash; uniform vec3 uGlowCol;
/* 發光的刻槽在哪：直接用 shapes.js 同一條式子算，線才是直的（用頂點記的話會一節一節歪掉） */
float glowLine(vec3 p){
#if GLOW==1
  float dy=p.y-30., gr=p.y>29.?abs(length(vec2(p.x,dy))-24.2):abs(abs(p.x)-24.2), kr=length(vec2(p.x,dy-28.5));
  return max(smoothstep(.36,.20,gr)*step(3.,abs(p.z)),smoothstep(.36,.22,abs(kr-2.35))*step(4.6,abs(p.z)));
#elif GLOW==2
  float v=length(vec2(p.x,p.y+300.))-300., u=atan(p.x,p.y+300.)*300.;
  return max(smoothstep(1.,.6,abs(v+11.5))*step(10.,abs(p.z)),smoothstep(.95,.55,abs(u))*smoothstep(16.,18.,v)*smoothstep(51.,48.,v));
#elif GLOW==3
  return smoothstep(.95,.6,abs(length(vec2(p.x,p.y+214.))-215.4))*step(4.,abs(p.z));
#elif GLOW==4
  // 巨像：閉著的眼縫、額頭和胸口的日紋
  float x=abs(p.x)/62., y=p.y/62.+1.16, z=p.z/62.;
  float eye=smoothstep(.0042,.0018,abs(y-1.587-pow((x-.036)*3.1,2.)*1.))*smoothstep(.013,.018,x)*smoothstep(.061,.055,x)*step(z,-.06);
  float br=smoothstep(.0040,.0018,abs(length(vec2(x,y-1.652))-.016))*step(z,-.10), ch=smoothstep(.0055,.0025,abs(length(vec2(x,y-1.33))-.043))*step(z,-.15);
  return max(eye,max(br,ch)*.8);
#else
  return 0.;
#endif
}
vec4 tri(vec3 p,vec3 b){ return texture2D(uNoise,p.zy)*b.x+texture2D(uNoise,p.xz)*b.y+texture2D(uNoise,p.xy)*b.z; }
void main(){
  vec3 N0=normalize(vN), b=pow(abs(N0),vec3(4.)); b/=b.x+b.y+b.z;
  vec3 q=vB+uSeed*37.; float sc=SCALE;
  vec4 n1=tri(q/(31.*sc),b), n2=tri(q/(6.3*sc),b);
  vec3 V=uCam-vP; float dist=length(V); V/=dist;
  // 凹凸：雜訊當高度用螢幕微分算坡度，遠了就收掉
  float vG=glowLine(vB); float hB=n2.r*.40+n2.a*.34+n1.a*.45; vec3 dpx=dFdx(vP), dpy=dFdy(vP); float hx=dFdx(hB), hy=dFdy(hB);
  vec3 r1=cross(dpy,N0), r2=cross(N0,dpx); float det=dot(dpx,r1); vec3 gr=sign(det)*(hx*r1+hy*r2);
  vec3 N=normalize(abs(det)*N0-gr*.95*sc*exp(-dist*.0035));
  // 一層一層的砂岩
  float ly=vB.y/(2.2*sc)+n1.r*3.4; float strata=texture2D(uNoise,vec2(ly*.11,.37+uSeed)).r*.65+texture2D(uNoise,vec2(ly*.43,.71)).g*.35;
  vec3 alb=mix(vec3(.265,.190,.140),vec3(.455,.325,.215),smoothstep(.30,.70,strata));
  alb=mix(alb,vec3(.245,.205,.185),smoothstep(.48,.72,n1.g)*.6); alb*=.78+.44*n2.r; alb*=mix(.62,1.,vA); alb*=1.-.42*smoothstep(.030,.004,abs(n2.g-.5))*smoothstep(.45,.62,n1.a);      // 細裂縫
  // 從上往下流的水漬、風化的深色
  float st=texture2D(uNoise,vec2((vB.x+vB.z)/(9.*sc),vB.y/(90.*sc))).a; alb*=1.-.35*smoothstep(.55,.85,st)*(1.-abs(N0.y)); float nt=uNight*uNight*.55;
  float ab=vP.y-vGr;
  vec3 sand=vec3(.600,.345,.175)*(.92+.16*n2.b);
  float pile=smoothstep(.50,.80,N0.y+(n2.r-.5)*.55+(n1.g-.5)*.4)*.85;                       // 平台上積的沙
  float base=1.-smoothstep(.15,2.6+3.2*n1.r,ab+(n2.r-.5)*2.6);                             // 被沙埋住的底部
  float cover=clamp(max(pile,base),0.,1.); alb=mix(alb,sand,cover); alb=mix(alb,vec3(.33,.36,.42)*(alb.g*2.3),nt); N=normalize(mix(N,mix(N0,vec3(0.,1.,0.),base*.75),cover));
  float ao=vA*(.45+.55*smoothstep(-.5,7.*sc,ab));
  float sh=0.; if(dot(N0,uSunDir)>-.25) sh=propShadow(vP+N0*.5);      // 背光面本來就照不到
  vec3 c=litObject(alb,N,V,vP,mix(ao,1.,base*.6),.10,0.,.06,sh,ab);
  c*=1.-vG*.85; float pulse=.82+.18*sin(uTime*1.7+vB.y*.13);
  c+=vG*uGlowCol*(uLit*pulse+uFlash*2.4)+uGlowCol*(uFlash*.10*vA+uLit*.012);
#ifdef FARFOG
  // 日輪大到從起點就要看得到：霧薄一點，但顏色照樣融進天空
  float f=pow(fogAmount(vP),.30)*(1.-uStorm*.96); gl_FragColor=vec4(mix(vFC,c,f*.94)+vG*uGlowCol*uLit*.35*(1.-uStorm),1.);
#else
  float fa=fogAmount(vP); gl_FragColor=vec4(mix(vFC,c,fa)+vG*uGlowCol*(uLit*pulse*.55+uFlash)*(1.-fa)*exp(-dist*.0016),1.);
#endif
}`;
function stoneMat(o) {
  return G.mat({
    vertexShader: STONE_V, fragmentShader: STONE_F, defines: Object.assign({ ROUGH: 1, SCALE: (o.scale || 1).toFixed(2), GLOW: o.glow || 0 }, o.far ? { FARFOG: 1 } : {}),
    uniforms: { uHeightTex: { value: G.Terrain.heightTex }, uLit: o.lit || { value: 0 }, uFlash: o.flash || { value: 0 }, uSeed: { value: o.seed || 0 }, uGlowCol: { value: new T.Vector3(3.6, 1.45, .30) } },
  });
}

/* ---------- 沙鰩：布做的巨大魟魚 ---------- */
function mantaGeo() {
  const NU = 56, NV = 44, pos = [], uv = [], nor = [], idx = [];
  const lead = a => -.62 + 1.12 * Math.pow(a, 1.9), trail = a => .42 - .95 * a + 1.04 * a * a;      // 翅膀往後掠、收成尖的
  const P = (u, v) => {                                        // v：0～.5 背面從前到後、.5～1 肚子從後到前
    const a = Math.abs(u), top = v < .5, t = top ? v * 2 : 2 - v * 2, z0 = lead(a), z1 = max(trail(a), z0 + .015), z = z0 + (z1 - z0) * t;
    const th = (.185 * Math.exp(-a * a * 10) + .050 * (1 - a)) * Math.pow(sin(PI * Math.pow(t, .72)), .8);
    // 頭鰭：兩側往前伸出來捲起
    const hf = Math.exp(-Math.pow((a - .15) / .045, 2)) * Math.pow(1 - t, 6) * .20;
    return [u * 1.18, (top ? th : -th * .55) - hf * .35, z - hf];
  };
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) { const u = i / NU * 2 - 1, v = j / NV, p = P(u, v); pos.push(...p); uv.push(u, v); nor.push(0, 1, 0); }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i; idx.push(a, a + NU + 1, a + 1, a + 1, a + NU + 1, a + NU + 2); }
  // 尾巴：一條長的、兩條短的布帶；uv.x 存 2 以上當記號
  for (const [x0, w, L, z0] of [[0, .030, 2.3, .40], [-.13, .045, 1.15, .36], [.13, .045, 1.15, .36]]) {
    const b = pos.length / 3, n = 30;
    for (let j = 0; j <= n; j++) for (const s of [-1, 1]) { const t = j / n; pos.push(x0 * (1 + t * .8) + s * w * (1 - t * .75), .01, z0 + t * L); uv.push(3 + s * .5, t); nor.push(0, 1, 0); }
    for (let j = 0; j < n; j++) { const a = b + j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const MANTA_V = `
varying vec3 vP,vN; varying vec2 vU; uniform float uPhase,uFlap;
vec3 bend(vec3 p){
  float a=abs(p.x), t=uTime*1.5+uPhase; float tail=max(p.z-.35,0.);
  p.y+=sin(t-a*1.9-p.z*.9)*pow(a,1.55)*.46*uFlap+pow(a,2.2)*.10;
  p.y+=sin(t*1.25-p.z*3.1)*tail*.11; p.x+=sin(t*.8-p.z*2.3)*tail*.13; p.x-=sign(p.x)*pow(a,3.)*.10*(.5+.5*cos(t-a*1.9));
  return p;
}
void main(){
  vec3 p=position, q=bend(p); float e=.02; vec3 dx=(bend(p+vec3(e,0,0))-q)/e, dz=(bend(p+vec3(0,0,e))-q)/e, dy=vec3(0.,1.,0.); vec3 n=normalize(normal.x*cross(dy,dz)+normal.y*cross(dz,dx)+normal.z*cross(dx,dy));
  vec4 w=modelMatrix*vec4(q,1.); vP=w.xyz; vU=uv; vN=normalize(mat3(modelMatrix)*n); gl_Position=projectionMatrix*viewMatrix*w; }`;
const MANTA_F = G.GLSL.lit + `
varying vec3 vP,vN; varying vec2 vU; uniform sampler2D uHeightTex;
void main(){
  vec3 V=normalize(uCam-vP), N=normalize(vN); if(!gl_FrontFacing) N=-N;
  bool tail=vU.x>1.5; float a=abs(vU.x), v=vU.y<.5?vU.y*2.:2.-vU.y*2.; bool belly=vU.y>.5&&!tail;
  vec2 u=vec2(a*2.6,v*1.9); float n=texture2D(uNoise,u*.9).r, th=texture2D(uNoise,vec2(a*21.,v*2.5)).a, wv=texture2D(uNoise,u*7.).b;
  // 背上靛藍、往翅尖轉成青綠；靠近脊背深、邊緣淺
  vec3 alb=mix(vec3(.022,.050,.098),vec3(.030,.128,.150),smoothstep(.05,.85,a+(n-.5)*.35))*(.62+.62*th)*(.88+.24*wv);
  // 一片一片縫起來的布、金線紋
  float seam=smoothstep(.018,.006,abs(fract(a*7.+.10*sin(v*7.))-.5)); float edge=tail?1.-smoothstep(.0,.2,abs(abs(vU.x-3.)-.42)):smoothstep(.055,.035,min(v,1.-v))+smoothstep(.93,.97,a);
  float vein=(v-.5)/(.18+.9*a)*3.2; float arcs=smoothstep(.070,.030,abs(fract(vein)-.5))*smoothstep(.92,.80,a)*smoothstep(.20,.30,a)*step(abs(vein),2.6)*(.55+.45*step(.5,fract(a*14.+floor(vein)*.37))); float eye=smoothstep(.016,.008,abs(length((vec2(a,v)-vec2(.46,.50))*vec2(1.2,.55))-.10));
  float gold=clamp(edge+arcs*.8+eye,0.,1.)*(.6+.4*th); if(belly){ alb=mix(alb,vec3(.30,.245,.185)*(.55+.6*n)*(.8+.3*th),.80*(1.-smoothstep(.45,.95,a))); gold*=.5; }
  alb*=1.-seam*.45; alb=mix(alb,vec3(.62,.40,.15),gold);
  float ab=vP.y-heightAt(uHeightTex,tileUV(vP.xz),1.), sh=propShadow(vP);
  vec3 c=litObject(alb,N,V,vP,.9,mix(.06,.5,gold),gold*.7,.25,sh,ab);
  float hor=textureLod(uShadeTex,tileUV(vP.xz),1.).z-max(ab,0.)*.012;
  c+=mix(vec3(.05,.30,.30),vec3(.55,.35,.12),gold)*uSunCol*duneShadow(hor)*max(-dot(N,uSunDir),0.)*.30*(tail?1.:smoothstep(.10,.75,a));
  c+=gold*vec3(1.6,.80,.24)*.20;
  float dust=1.-smoothstep(0.,1.8,ab); c=mix(c,vec3(.60,.34,.17)*(uAmbUp*1.4+uSunCol*.18),dust*.6);
  gl_FragColor=vec4(applyFog(c,vP),1.);
}`;

Ruins.build = function (scene, geos, wd) {
  const H = G.Terrain.height, list = Ruins.list = [];               // wd 會換：每張圖叫一次 Ruins.arrange
  const depth = G.depthMat('attribute float aAO;\n#ifdef USE_INSTANCING\n#define MM modelMatrix*instanceMatrix\n#else\n#define MM modelMatrix\n#endif\nvoid main(){ gl_Position=projectionMatrix*viewMatrix*(MM*vec4(position,1.)); }', {});
  const q1 = new T.Quaternion(), q2 = new T.Quaternion(), Y = new T.Vector3(0, 1, 0), ax = new T.Vector3();
  const place = (mesh, x, y, z, yaw, tilt, dir, s) => {
    q1.setFromAxisAngle(Y, yaw); ax.set(cos(dir || 0), 0, sin(dir || 0)); q2.setFromAxisAngle(ax, tilt || 0);
    mesh.quaternion.copy(q2).multiply(q1); mesh.position.set(x, y, z); mesh.scale.setScalar(s || 1); mesh.updateMatrix(); mesh.matrixWorld.copy(mesh.matrix); mesh.matrixAutoUpdate = false; mesh.matrixWorldAutoUpdate = false;
  };
  const mats = {}; Ruins.eyes = { value: .06 };
  const baseOff = { column: 0, broken: 0, fallen: 1.6, rubble: .4, colossus: 4, hand: 2 };
  const putProps = () => {
    for (const o of list) { scene.remove(o.m); G.shadows.drop(o.m, 1); } list.length = 0; let seed = 0;
    for (const p of wd.props) {
      const key = p.type + (seed++ % 3), sc = p.type === 'colossus' ? 1.15 : p.type === 'rubble' ? .55 : .8;
      const m = new T.Mesh(geos[p.type], mats[key] || (mats[key] = stoneMat({ scale: sc, seed: (seed % 3) * .37 + p.type.length * .1, glow: p.type === 'colossus' ? 4 : 0, lit: p.type === 'colossus' ? Ruins.eyes : null })));
      let tilt = p.tilt, dir = p.tiltDir, y = p.y + (baseOff[p.type] || 0) * p.scale;
      if (p.type === 'fallen') {                               // 躺著的柱子順著沙面的坡
        const c = cos(p.yaw), s = -sin(p.yaw), L = 13 * p.scale, a = H(p.x + c * L, p.z + s * L), b = H(p.x - c * L, p.z - s * L);
        tilt = Math.atan2(a - b, 2 * L); dir = Math.atan2(c, -s); y = (a + b) / 2 + .9 * p.scale;
      }
      place(m, p.x, y, p.z, p.yaw, tilt, dir, p.scale);
      m.userData.depthMat = depth; scene.add(m); G.shadows.add(m, 1); list.push({ m, z: p.z, far: p.type === 'colossus' ? 2600 : p.type === 'rubble' ? 700 : 1900 });
    }
  };
  /* 拱門：近的用細網格、遠的用粗的 */
  Ruins.gates = wd.gates.map((g, i) => {
    const lit = { value: .22 }, flash = { value: 0 }, mat = stoneMat({ scale: 1, seed: i * .29, lit, flash, glow: 1 });
    const a = new T.Mesh(geos['gate' + (i % 2)], mat), b = new T.Mesh(geos.gateFar, mat);
    for (const m of [a, b]) { m.userData.depthMat = depth; scene.add(m); }
    G.shadows.add(a, 1);
    return { a, b, lit, flash, x: 0, y: 0, z: 0, target: .22 };
  });
  const putGates = () => wd.gates.forEach((g, i) => {
    const o = Ruins.gates[i]; o.x = g.x; o.z = g.z; o.y = Math.min(H(g.x + cos(g.yaw) * 28, g.z + sin(g.yaw) * 28), H(g.x - cos(g.yaw) * 28, g.z - sin(g.yaw) * 28), H(g.x, g.z)) - 2.0;
    for (const m of [o.a, o.b]) place(m, g.x, o.y, g.z, -g.yaw + (i % 4 > 1 ? PI : 0), .012 * ((i * 7) % 5 - 2), i, 1);
  });
  /* 日輪：外圈 36 節、內圈 24 節（會轉） */
  const ringLit = Ruins.ringLit = { value: .5 }, ringFlash = Ruins.ringFlash = { value: 0 };
  const ring = Ruins.ring = new T.Group(); scene.add(ring);
  const rmat = glow => stoneMat({ scale: 4, seed: .5, lit: ringLit, flash: ringFlash, far: true, glow }), rm = rmat(2), rmIn = rmat(3);
  const inst = (geo, n, R, skip, rm) => {
    const m = new T.InstancedMesh(geo, rm, n), M = new T.Matrix4(), t = new T.Matrix4(); let k = 0;
    for (let i = 0; i < n; i++) { if (skip && skip(i)) continue; M.makeRotationZ(i / n * PI * 2); t.makeTranslation(0, R, 0); m.setMatrixAt(k++, M.multiply(t)); }
    m.count = k; m.frustumCulled = false; return m;
  };
  const near = inst(geos.seg, 36, 300, i => i === 5, rm), far = inst(geos.segFar, 36, 300, i => i === 5, rm), inr = Ruins.inner = inst(geos.inner, 24, 214, i => i === 21 || i === 20 || i === 9, rmIn);
  ring.add(near, far, inr);
  near.userData.depthMat = depth; G.shadows.add(near, 1);
  Ruins.spin = 0;

  /* 沙鰩三隻 */
  const mg = mantaGeo(); const mm = [];
  Ruins.mantas = [[17, 46, 0, 7.4, 30], [9, -31, 2.3, 5.6, 6], [7, -52, 4.1, 5.0, 34]].map(([s, lat, ph, per, ahead]) => {
    const u = { uPhase: { value: ph * 2 }, uFlap: { value: 1 }, uHeightTex: { value: G.Terrain.heightTex } };
    const m = new T.Mesh(mg, G.mat({ side: T.DoubleSide, uniforms: u, vertexShader: MANTA_V, fragmentShader: MANTA_F }));
    m.userData.depthMat = G.depthMat(MANTA_V, u); m.frustumCulled = false; m.visible = false; m.scale.setScalar(s); scene.add(m); G.shadows.add(m, 1);
    const o = { m, s, lat, ph, per, ahead, z: 0, on: false, wasIn: true, y: 0 }; mm.push(o); return o;
  });
  const f = new T.Vector3(), r = new T.Vector3(), u = new T.Vector3(), M = new T.Matrix4(), p0 = new T.Vector3(), p1 = new T.Vector3();

  /* 換一張圖：石頭重擺，拱門、日輪、沙鰩搬過去。造型和材質沿用，不用重新編譯 */
  Ruins.arrange = function (next) {
    wd = next; putProps(); putGates();
    ring.position.set(wd.ring.x, Ruins.ringY = wd.ring.y, wd.ring.z); ring.rotation.y = -wd.ring.yaw; ring.updateMatrixWorld(true);
    for (const o of mm) { o.on = false; o.wasIn = true; o.m.visible = false; }
  };
  Ruins.arrange(wd);

  /* cam 鏡頭位置；rider {x,z,s}；splash(x,y,z,力道) 鑽進鑽出沙面時噴沙 */
  Ruins.moving = () => mm.some(o => o.m.visible);                // 有會動的東西要投影
  Ruins.update = function (dt, cam, rider, splash) {
    const t = G.U.uTime.value;
    for (const o of list) o.m.visible = Math.hypot(o.m.position.x - cam.x, o.z - cam.z) < o.far * (1 - G.U.uStorm.value * .75);
    for (const g of Ruins.gates) {
      const d = Math.hypot(g.x - cam.x, g.z - cam.z); g.a.visible = d < 620; g.b.visible = d >= 620 && d < 3600;
      g.lit.value += (g.target - g.lit.value) * (1 - Math.exp(-dt * 2.5)); g.flash.value *= Math.exp(-dt * 1.5);
    }
    // 從巨像跟前滑過，它的眼睛會亮起來
    { const m = (wd.gates[1].s + wd.gates[2].s) / 2, k = Math.max(0, 1 - Math.abs(rider.s - m + 25) / 150); Ruins.eyes.value += (.06 + 1.5 * Math.min(1, k * 1.7) - Ruins.eyes.value) * (1 - Math.exp(-dt * 1.6)); }
    const rd = Math.abs(wd.ring.z - cam.z); near.visible = rd < 1500; far.visible = !near.visible;
    ringFlash.value *= Math.exp(-dt * .5); inr.matrix.makeRotationZ(Ruins.spin); inr.matrixAutoUpdate = false; inr.matrixWorld.multiplyMatrices(ring.matrixWorld, inr.matrix);
    // 沙鰩：沿著路線陪跑，一下躍出沙面、一下鑽回去
    const inZone = rider.s > wd.gates[2].s + 40 && rider.s < wd.gates[3].s + 60;
    for (const o of mm) {
      if (!inZone && !o.on) { o.m.visible = false; continue; }
      const T0 = tt => {
        const s = rider.s + o.ahead + 10 * sin(tt * .5 + o.ph), z = wd.startZ - s, x = wd.center(z) + o.lat + 7 * sin(tt * .7 + o.ph * 2);
        const c = tt / o.per * PI * 2 + o.ph; return [x, H(x, z) + o.s * (1.02 * sin(c) + .10), z, c];
      };
      const a = T0(t), b = T0(t + .12); p0.set(a[0], a[1], a[2]); p1.set(b[0], b[1], b[2] - rider.v * .12);
      const above = a[1] - H(a[0], a[2]) + o.s * .1;
      if (!o.on) { if (above > -o.s * .7) { o.m.visible = false; continue; } o.on = true; }
      if (o.on && !inZone && above < -o.s * .6) { o.on = false; o.m.visible = false; continue; }
      o.m.visible = above > -o.s * .75;
      f.copy(p1).sub(p0).normalize(); const roll = .30 * sin(t * .9 + o.ph) + (o.lat > 0 ? .22 : -.22); r.crossVectors(f, Y).normalize(); u.crossVectors(r, f);
      u.applyAxisAngle(f, roll); r.crossVectors(f, u); M.makeBasis(r, u, f.clone().negate());
      o.m.quaternion.setFromRotationMatrix(M); o.m.position.copy(p0); o.m.updateMatrixWorld();
      const isIn = above < 0; if (isIn !== o.wasIn && splash) splash(a[0], H(a[0], a[2]), a[2], o.s); o.wasIn = isIn; o.y = above;
      if (Math.abs(above) < o.s * .28 && splash && Math.random() < dt * 26) splash(a[0] + (Math.random() - .5) * o.s, H(a[0], a[2]), a[2] + (Math.random() - .5) * o.s, o.s * .35);
    }
  };
};
})();
