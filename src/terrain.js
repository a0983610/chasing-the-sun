/* ============================================================
   terrain.js — 沙丘：顯卡烘焙高度圖（畫面和物理共用）、分層網格、沙的材質（見 開發筆記 D006、D011）
   ============================================================ */
(function () {
'use strict';
const T = THREE, G = window.G, U = G.U;
const SIZE = 2048;                    // 高度圖一邊幾格（一格一公尺）
const Terrain = G.Terrain = {};

/* ---------- 烘焙 ---------- */
const NOISE = `
uint uh(uvec2 p){ p*=uvec2(1597334673U,3812015801U); uint h=(p.x^p.y)*1597334673U; h^=h>>15; h*=2246822519U; h^=h>>13; h*=3266489917U; h^=h>>16; return h; }
float cellRnd(ivec2 i,int per,int seed){ ivec2 m=((i%per)+per)%per; return float(uh(uvec2(m)+uvec2(seed*131+7,seed*733+3))&0xffffffU)/16777216.; }
vec2 cellGrad(ivec2 i,int per,int seed){ float a=cellRnd(i,per,seed)*6.2831853; return vec2(cos(a),sin(a)); }
/* 四邊接得起來的梯度雜訊，約 -0.7～0.7 */
float gn(vec2 x,int per,int seed){
  x*=float(per); vec2 f=floor(x); ivec2 i=ivec2(f); f=x-f;
  vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  float a=dot(cellGrad(i,per,seed),f), b=dot(cellGrad(i+ivec2(1,0),per,seed),f-vec2(1,0));
  float c=dot(cellGrad(i+ivec2(0,1),per,seed),f-vec2(0,1)), d=dot(cellGrad(i+ivec2(1,1),per,seed),f-vec2(1,1));
  return mix(mix(a,b,u.x),mix(c,d,u.x),u.y);
}
`;
/* 沙丘：不是雜訊堆出來的圓山丘，是一列一列往下風走的波。迎風面緩緩爬、過了稜線以安息角滑下去。
   相位加雜訊讓稜線蜿蜒，高度沿著稜線起伏讓它斷開、接續 */
const HEIGHT_FRAG = NOISE + `
uniform vec2 uK1,uK2,uK3;
float phase(vec2 uv,vec2 k,float a,float b,float c,int s){
  return dot(k,uv)+a*gn(uv,4,s)+b*gn(uv,9,s+1)+c*gn(uv,23,s+2);
}
/* 回傳 x＝高度、y＝離稜線多近（1＝稜線）、z＝是不是在陡面 */
vec3 train(vec2 uv,vec2 k,float a,float b,float c,int s,float H,float curve){
  const float E=1./2048.;
  float p0=phase(uv,k,a,b,c,s);
  vec2 gp=vec2(phase(uv+vec2(E,0),k,a,b,c,s)-p0,phase(uv+vec2(0,E),k,a,b,c,s)-p0);
  float lam=1./max(length(gp),1e-4);                         // 這裡一列沙丘實際多長（公尺）
  float t=fract(p0);
  float amp=.80+.75*gn(uv,5,s+3)+.40*gn(uv,13,s+4);
  float Hm=H*clamp(amp,.16,1.25)*clamp(lam*length(k)/2048.,.45,1.3);
  float slip=clamp(Hm/(.60*lam),.03,.46), cr=1.-slip;
  float u=t/cr, q=(t-cr)/slip;
  float up=mix(u,u*u*(3.-2.*u),curve);
  float dn=1.-q; dn=dn<.22?dn*dn/.44+.0:dn-.11; dn/=.89;     // 坡腳慢慢收平
  float h=t<cr?up:dn;
  float crest=t<cr?u:1.-q;
  return vec3(Hm*h,crest,t<cr?0.:1.);
}
float smax(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return max(a,b)+h*h*k*.25; }
void main(){
  vec2 uv=vUv;
  float base=24.*gn(uv,3,11)+9.*gn(uv,7,12)+2.*gn(uv,19,13);
  vec3 a=train(uv,uK1,1.45,.50,.05,21,32.,.35);
  vec3 b=train(uv,uK2,1.7,.55,.07,41,18.,.35);
  float m=smoothstep(-.32,.30,gn(uv,5,61));
  float h=smax(a.x,b.x*(.30+.80*m),2.5);
  // 小沙丘只長在迎風面和平地，陡面保持光滑
  vec3 c=train(uv,uK3,1.5,.8,.25,71,2.1,.3);
  float flat_=(1.-a.z)*(1.-smoothstep(.72,.97,a.y));
  h+=c.x*flat_*smoothstep(-.25,.35,gn(uv,8,81));
  gl_FragColor=vec4(base+h,0.,0.,1.);
}`;
/* 沙太陡會自己滑下來：反覆把超過安息角的往低處搬，最後輕輕抹平一次（稜線留一點厚度，不會鋸齒） */
const RELAX_FRAG = `
uniform sampler2D uH; uniform float uTalus,uBlur;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); float h=texelFetch(uH,p,0).x, d=0., s=0., w=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    if(i==0&&j==0)continue;
    float n=texelFetch(uH,(p+ivec2(i,j))&2047,0).x, L=(i!=0&&j!=0)?1.41421:1.;
    float e=n-h, ex=max(abs(e)-uTalus*L,0.); d+=sign(e)*ex/L;
    float g=(i!=0&&j!=0)?1.:2.; s+=n*g; w+=g;
  }
  float r=h+d*.12;
  gl_FragColor=vec4(mix(r,(s+h*4.)/(w+4.),uBlur),0.,0.,1.);
}`;
/* 坡度（轉成世界方向）、朝太陽那邊的地平線有多高、四周遮蔽 */
const SHADE_FRAG = G.GLSL.height + `
uniform sampler2D uH; uniform vec2 uSunT; uniform vec2 uRot;
float H(vec2 uv){ return heightAt(uH,uv,0.); }
void main(){
  const float E=1./2048.; vec2 uv=vUv; float h=H(uv);
  float dx=(H(uv+vec2(E,0))-H(uv-vec2(E,0)))*.5, dy=(H(uv+vec2(0,E))-H(uv-vec2(0,E)))*.5;
  vec2 g=vec2(uRot.x*dx+uRot.y*dy,-uRot.y*dx+uRot.x*dy);
  float hor=-1., d=1.5;
  for(int i=0;i<90;i++){ hor=max(hor,(H(uv+uSunT*d*E)-h)/d); d+=.8+d*.055; }
  float ao=0.;
  for(int k=0;k<10;k++){
    float a=float(k)*.6283185+.2; vec2 v=vec2(cos(a),sin(a)); float m=0., s=2.;
    for(int i=0;i<9;i++){ m=max(m,(H(uv+v*s*E)-h)/s); s*=1.62; }
    ao+=1.-m/sqrt(1.+m*m);
  }
  gl_FragColor=vec4(g,hor,ao/10.);
}`;
/* 雜訊小圖（8 位元、四邊相接）：R 團狀、G 另一組團狀、B 細沙粒、A 絲狀 */
const NOISE_FRAG = NOISE + `
float fbm(vec2 u,int p,int s){ float a=0.,w=.5; for(int i=0;i<5;i++){ a+=w*gn(u,p,s+i); p*=2; w*=.5; } return a; }
void main(){
  float r=fbm(vUv,4,101)*1.05+.5, g=fbm(vUv,5,131)*1.05+.5;
  float b=.55*cellRnd(ivec2(gl_FragCoord.xy),512,151)+.45*cellRnd(ivec2(gl_FragCoord.xy*.5),256,152);
  float a=0.,w=.55; int p=5; for(int i=0;i<4;i++){ a+=w*(1.-abs(gn(vUv,p,161+i))*2.6); p*=2; w*=.5; }
  gl_FragColor=vec4(r,g,b,a);
}`;
/* 風吹的波紋：RG＝坡度、B＝高度、A＝大尺度深淺 */
const RIPPLE_FRAG = NOISE + `
float rip(vec2 uv){
  float w=.60*gn(uv,2,201)+.22*gn(uv,5,202)+.05*gn(uv,13,203);
  float ph=15.*uv.x+w*2.1; float t=fract(ph);
  float am=clamp(.80+.75*gn(uv,4,204)+.35*gn(uv,9,205),.25,1.3);
  float c=.70; float h=t<c?smoothstep(0.,1.,t/c):1.-smoothstep(0.,1.,(t-c)/(1.-c));
  float ph2=31.*uv.x+3.*uv.y+w*3.4+.8*gn(uv,11,207); h+=.22*(.5+.5*sin(ph2*6.2831853));
  return h*am;
}
void main(){
  const float E=1./1024.; float h=rip(vUv);
  vec2 g=vec2(rip(vUv+vec2(E,0))-rip(vUv-vec2(E,0)),rip(vUv+vec2(0,E))-rip(vUv-vec2(0,E)))*.5/E/64.;
  gl_FragColor=vec4(clamp(g*.5+.5,0.,1.),h*.6,gn(vUv,6,209)+.5);
}`;

Terrain.bake = async function (renderer, progress) {
  const step = async (t) => { progress(t); await new Promise(r => setTimeout(r)); };
  // 旋轉後的風向、太陽方向（高度圖座標系）
  const rot = v => { const c = Math.cos(G.TILE_ROT), s = Math.sin(G.TILE_ROT); return new T.Vector2(c * v.x - s * v.y, s * v.x + c * v.y); };
  const kOf = (azOff, lam) => {                      // 每列沙丘的方向和長度，湊成整數才接得起來
    const a = G.WIND_AZ + azOff, w = rot(new T.Vector2(Math.sin(a), -Math.cos(a)));
    return new T.Vector2(Math.round(w.x * G.TILE / lam), Math.round(w.y * G.TILE / lam));
  };
  const soft = G.softLinear, near = soft ? { minFilter: T.NearestFilter, magFilter: T.NearestFilter } : {};      // 不會內插的顯示卡，濾鏡設成線性連原值都讀不到
  const f32 = Object.assign({ type: T.FloatType, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping }, near);
  // 手機一次算太久，系統會當成當機把畫面收走，切成一條一條做
  const cuts = G.touch ? 8 : 1, sliced = async (mat, rt, a, b) => {
    for (let i = 0; i < cuts; i++) { rt.scissorTest = cuts > 1; rt.scissor.set(0, SIZE / cuts * i, SIZE, SIZE / cuts); G.fsPass(renderer, mat, rt); await step(G.lerp(a, b, (i + 1) / cuts)); }
    rt.scissorTest = false;
  };
  let A = G.rt(SIZE, SIZE, f32), B = G.rt(SIZE, SIZE, f32);
  await sliced(G.fsMat(HEIGHT_FRAG, { uK1: { value: kOf(0, 186) }, uK2: { value: kOf(0.55, 118) }, uK3: { value: kOf(-0.25, 37) } }), A, 0, 0.3);
  const relax = G.fsMat(RELAX_FRAG, { uH: { value: null }, uTalus: { value: 0.64 }, uBlur: { value: 0 } });
  const swap = () => { relax.uniforms.uH.value = A.texture; G.fsPass(renderer, relax, B); const t = A; A = B; B = t; };
  for (let i = 0; i < 36; i++) { swap(); if (G.touch && i % 6 === 5) await step(0.3 + 0.2 * i / 36); }
  relax.uniforms.uBlur.value = 0.6; relax.uniforms.uTalus.value = 9;
  swap(); swap();
  await step(0.5);
  const shade = G.rt(SIZE, SIZE, { wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, anisotropy: 4 });
  const sunT = rot(G.sunAz);
  await sliced(G.fsMat(SHADE_FRAG, { uH: { value: A.texture }, uSunT: { value: sunT }, uRot: { value: new T.Vector2(Math.cos(G.TILE_ROT), Math.sin(G.TILE_ROT)) } }, { defines: G.softDefines() }), shade, 0.5, 0.7);
  // 讀回 CPU：物理和畫面用同一份高度
  const raw = new Float32Array(SIZE * SIZE * 4);
  renderer.readRenderTargetPixels(A, 0, 0, SIZE, SIZE, raw);
  const h = Terrain.data = new Float32Array(SIZE * SIZE);
  let lo = 1e9, hi = -1e9;
  for (let i = 0; i < h.length; i++) { const v = h[i] = raw[i * 4]; if (v < lo) lo = v; if (v > hi) hi = v; }
  Terrain.min = lo; Terrain.max = hi;
  // 頂點讀的高度圖：自己算縮小版，遠處網格讀模糊的那層，稜線才不會跳
  const mips = [{ data: h, width: SIZE, height: SIZE }];
  for (let n = SIZE >> 1; n >= 1; n >>= 1) {
    const s = mips[mips.length - 1], d = new Float32Array(n * n), m = n * 2;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const a = y * 2 * m + x * 2;
      d[y * n + x] = (s.data[a] + s.data[a + 1] + s.data[a + m] + s.data[a + m + 1]) * 0.25;
    }
    mips.push({ data: d, width: n, height: n });
  }
  const ht = new T.DataTexture(h, SIZE, SIZE, T.RedFormat, T.FloatType);
  ht.mipmaps = mips; ht.generateMipmaps = false;
  ht.minFilter = soft ? T.NearestMipmapNearestFilter : T.LinearMipmapLinearFilter; ht.magFilter = soft ? T.NearestFilter : T.LinearFilter;
  ht.wrapS = ht.wrapT = T.RepeatWrapping; ht.needsUpdate = true;
  Terrain.heightTex = ht;
  A.dispose(); B.dispose();
  const small = (frag, n) => {
    const r = G.rt(n, n, { type: T.UnsignedByteType, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, anisotropy: 4 });
    G.fsPass(renderer, G.fsMat(frag), r); return r.texture;
  };
  U.uNoise.value = small(NOISE_FRAG, 512);
  U.uNoise.value.anisotropy = 2;
  U.uRipple.value = small(RIPPLE_FRAG, 1024);
  U.uShadeTex.value = shade.texture;
  renderer.setRenderTarget(null);
  await step(1);
};

/* ---------- 高度（給物理、鏡頭、擺東西用） ---------- */
const M = SIZE - 1;
Terrain.height = function (x, z) {
  const c = Math.cos(G.TILE_ROT), s = Math.sin(G.TILE_ROT), k = SIZE / G.TILE;
  const u = (c * x - s * z) * k - 0.5, v = (s * x + c * z) * k - 0.5;
  const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, h = Terrain.data;
  const x0 = iu & M, x1 = (iu + 1) & M, y0 = (iv & M) * SIZE, y1 = ((iv + 1) & M) * SIZE;
  const a = h[y0 + x0], b = h[y0 + x1], d = h[y1 + x0], e = h[y1 + x1];
  return (a + (b - a) * fu) * (1 - fv) + (d + (e - d) * fu) * fv;
};

/* ---------- 網格：四分樹選塊，近處密遠處疏，交界處慢慢變形接上（不會有裂縫、不會跳） ---------- */
const GRID = 48, LEAF = 24, LEVELS = 9, R0 = 84, MAXN = 1400;
Terrain.build = function (scene) {
  const g = new T.InstancedBufferGeometry();
  const pos = [], idx = [];
  for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) pos.push(i, 0, j);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const a = j * (GRID + 1) + i, b = a + 1, c = a + GRID + 1, d = c + 1;
    if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const nodes = new T.InstancedBufferAttribute(new Float32Array(MAXN * 4), 4);
  nodes.setUsage(T.DynamicDrawUsage);
  g.setAttribute('aNode', nodes);
  const mat = Terrain.material = G.mat({
    uniforms: {
      uHeightTex: { value: Terrain.heightTex },
      uTrail: { value: null }, uTrailC: { value: new T.Vector3(0, 0, 96) },
      uLodCam: { value: new T.Vector3() },
    },
    vertexShader: `
      attribute vec4 aNode; uniform sampler2D uHeightTex; uniform vec3 uLodCam; varying vec3 vP,vFC;
      void main(){
        float cell=aNode.z/${GRID}.;
        vec2 gp=position.xz, w=aNode.xy+gp*cell;
        float R=${R0}.*exp2(aNode.w), d=distance(w,uLodCam.xz);
        float k=clamp((d-R*.72)/(R*.24),0.,1.);
        gp-=fract(gp*.5)*2.*k; w=aNode.xy+gp*cell;
        float lod=max(aNode.w-1.+k,0.);
        float h=heightAt(uHeightTex,tileUV(w),lod);
        vP=vec3(w.x,h,w.y); vFC=fogColor(normalize(vP-uCam));      // 霧的顏色變化很慢，頂點算就夠
        gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
      }`,
    fragmentShader: SAND_FRAG,
  });
  const mesh = Terrain.mesh = new T.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 10;
  scene.add(mesh);
  const planes = new T.Frustum(), pm = new T.Matrix4(), box = new T.Box3();
  let n = 0, arr = nodes.array, cx = 0, cz = 0;
  function visit(x, z, size, level) {
    box.min.set(x, Terrain.min - 2, z); box.max.set(x + size, Terrain.max + 2, z + size);
    if (!planes.intersectsBox(box)) return;
    const dx = Math.max(x - cx, 0, cx - x - size), dz = Math.max(z - cz, 0, cz - z - size);
    if (level > 0 && dx * dx + dz * dz < Math.pow(R0 * Math.pow(2, level - 1), 2)) {
      const s = size / 2;
      visit(x, z, s, level - 1); visit(x + s, z, s, level - 1); visit(x, z + s, s, level - 1); visit(x + s, z + s, s, level - 1);
      return;
    }
    if (n >= MAXN) return;
    arr[n * 4] = x; arr[n * 4 + 1] = z; arr[n * 4 + 2] = size; arr[n * 4 + 3] = level; n++;
  }
  Terrain.update = function (camera) {
    cx = camera.position.x; cz = camera.position.z;
    mat.uniforms.uLodCam.value.copy(camera.position);
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    planes.setFromProjectionMatrix(pm);
    n = 0;
    const size = LEAF * Math.pow(2, LEVELS - 1), bx = Math.floor(cx / size) * size, bz = Math.floor(cz / size) * size;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) visit(bx + i * size, bz + j * size, size, LEVELS - 1);
    g.instanceCount = n;
    nodes.clearUpdateRanges(); nodes.addUpdateRange(0, n * 4); nodes.needsUpdate = true;
    Terrain.nodes = n;
  };
};

/* ---------- 沙的材質 ---------- */
const SAND_LIB = G.GLSL.sand = `
/* 沙上一閃一閃：把地面切成小格，每格一顆朝向亂數的沙粒，剛好反射到眼睛才亮。格子大小跟著距離換，遠近都是小亮點 */
float glitter(vec2 p,float dist,vec3 N,vec3 H,float dens){
  float L=log2(max(dist,1.)*.0062*dens+.004)+8.; float l0=floor(L), f=L-l0, sum=0.;
  for(int k=0;k<2;k++){
    float s=exp2(l0+float(k)-8.); vec2 q=p/s, c=floor(q); vec3 r=hash32(c+17.*float(k)+l0*3.);
    vec2 o=fract(q)-.5-(r.xy-.5)*.55; float dotSize=smoothstep(.30,.05,length(o));
    vec3 n=N+(r.yzx-.5)*1.15;
    float a=dot(n,H)*inversesqrt(dot(n,n)); float tw=.6+.4*sin(uTime*3.+r.z*40.);
    sum+=dotSize*smoothstep(.9905,.9995,a)*tw*(k==0?1.-f:f)*step(.35,r.z);
  }
  return sum;
}
`;
const SAND_FRAG = SAND_LIB + `
varying vec3 vP,vFC; uniform sampler2D uTrail; uniform vec3 uTrailC;
void main(){
  vec3 V=uCam-vP; float dist=length(V); V/=dist;
  vec4 S=texture(uShadeTex,tileUV(vP.xz));
  // 輪廓上的三角形會露出一截稜線背面（照理看不到），改拿靠鏡頭這一側的坡來算，不然會有一點一點的亮斑
  if(dot(vec3(-S.x,1.,-S.y),V)<.03) S=textureLod(uShadeTex,tileUV(vP.xz+normalize(V.xz)*dist*.014),max(log2(dist*.004),0.));
  vec2 g=S.xy; float hor=S.z, ao=S.w, slope=length(g);
  float slip=smoothstep(.44,.60,slope);
  vec2 W=uWind, X=vec2(-W.y,W.x), q=vec2(dot(vP.xz,W),dot(vP.xz,X));
  vec4 mac=texture(uNoise,vP.xz/389.), mid=texture(uNoise,vP.zx/53.);

  // 波紋：兩種大小，順著風、隨地形彎；陡面是流沙，波紋很淡、改成往下流的細紋
  vec2 qb=q+(mac.rg-.5)*26.;
  vec3 r1=texture(uRipple,qb/vec2(6.1,7.4)).xyz, r2=texture(uRipple,(qb*mat2(.94,.34,-.34,.94))/vec2(37.,45.)).xyz;
  float keep=(1.-slip*.88)*(.35+.9*smoothstep(.34,.62,mid.r));
  float keep2=(1.-slip)*(.3+.9*smoothstep(.36,.60,mac.a*.6+mid.g*.4));
  vec2 dg=(r1.xy-.5)*(1.0*keep)+(r2.xy-.5)*(.40*keep2);
  float grain=(texture(uNoise,vP.xz*.47).b-.5)*(1.-smoothstep(16.,30.,dist));
  vec2 gw=W*dg.x+X*dg.y;

  // 滑過的溝
  float groove=0.;
  vec2 td=(vP.xz-uTrailC.xy)/uTrailC.z;
  if(max(abs(td.x),abs(td.y))<.485){
    vec2 tu=vP.xz/uTrailC.z; float e=1.3/1024.;
    vec2 t0=textureLod(uTrail,tu,0.).xy; float tx=textureLod(uTrail,tu+vec2(e,0),0.).x-textureLod(uTrail,tu-vec2(e,0),0.).x, ty=textureLod(uTrail,tu+vec2(0,e),0.).x-textureLod(uTrail,tu-vec2(0,e),0.).x;
    float fd=1.-smoothstep(.40,.485,max(abs(td.x),abs(td.y)));
    gw=mix(gw,gw*.25,clamp(t0.y,0.,1.)*fd)+vec2(tx,ty)*.85*fd; groove=t0.x*fd;
  }
  vec2 gn_=g+gw; vec3 N=normalize(vec3(-gn_.x,1.,-gn_.y)), N0=normalize(vec3(-g.x,1.,-g.y));
  vec3 L=uSunDir, H=normalize(L+V);

  // 顏色：迎風面偏金、陡面偏橘，谷底積著細塵比較淡
  vec3 alb=mix(vec3(.610,.345,.172),vec3(.540,.285,.135),slip);
  alb=mix(alb,vec3(.640,.400,.235),smoothstep(.45,.70,mac.g)*.55);
  alb*=1.+(mid.b-.5)*.05+grain*.30*exp(-dist*.13)+(r1.z-.33)*.22*keep;
  alb*=.90+.2*mac.r;
  alb=mix(alb,vec3(.33,.36,.42)*(alb.g*2.3),uNight*uNight*.66);                              // 夜裡眼睛分不出暖色，沙變成灰藍

  // 直射光：烘好的長影子，加遺跡和旅人的影子
  float sh=duneShadow(hor); if(sh>.01) sh*=propShadow(vP);          // 已經在沙丘影子裡就不用再查
  float nl=dot(N,L), nl0=dot(N0,L);
  float dif=max(nl,0.)*smoothstep(-.06,.10,nl0);
  float NV=max(dot(N0,V),0.), back=max(dot(-V,L),0.);
  vec3 sun=uSunCol*sh;
  vec3 col=alb*sun*dif*1.12;
  // 逆光：稜線薄薄的地方透光、貼著地面看過去整片泛金
  float rim=pow(1.-NV,5.);
  col+=alb*sun*rim*(.10+.62*back*back*back)*smoothstep(-.35,.1,nl0);
  // 寬寬的高光，沙海上朝太陽那條亮帶
  float NH=max(dot(normalize(N+N0*.6),H),0.);
  col+=sun*vec3(1.,.86,.68)*(pow(NH,34.)*.060+pow(NH,7.)*.010)*(.25+.75*pow(1.-max(dot(V,H),0.),3.)*3.)*step(0.,nl0+.05);
  // 環境光：上面是藍紫的天、朝太陽那邊暖一點、下面是沙地反光
  float up=N.y*.5+.5;
  vec3 amb=mix(uBounce,uAmbUp,up*up)+uHorSun*.085*max(dot(N.xz,uSunAz)+.35,0.)+uHorAway*.07*max(-dot(N.xz,uSunAz)+.25,0.);
  col+=alb*amb*(ao*ao*.80+.20)*1.55;
  // 月光（夜晚的結局）
  vec3 ML=vec3(-.700,.420,.578); col+=alb*uMoonCol*max(dot(N,ML),0.);
  // 沙粒的閃光
  if(dist<130.&&(sh>.02||uNight>.6)){
    vec3 Hq=uNight>.6?normalize(ML+V):H; float gl=glitter(vP.xz,dist,N,Hq,1.);
    col+=sun*gl*vec3(1.,.88,.70)*1.15*(1.-smoothstep(70.,130.,dist))*(.25+.75*mid.g*mid.g*2.);
    col+=uMoonCol*gl*9.*step(.6,uNight)*(1.-smoothstep(70.,130.,dist));
  }
  // 貼地飛沙：一絲一絲順著風跑
  vec4 st=texture(uNoise,vec2(q.x/70.-uTime*.27,q.y/8.)+(mid.rg-.5)*.12);
  float flow=smoothstep(.50,.84,st.a*.72+st.g*.42)*(.30+.7*(1.-slip))*(1.-groove*.6);
  float graz=pow(1.-NV,2.2), far=1.-exp(-dist*.05);
  float fa=flow*(.08+.46*graz)*far*(.55+uStorm*.45);
  vec3 dustC=alb*(uSunCol*(.10+.34*back*back)*(.25+.75*sh)+uAmbUp*.95);
  col=mix(col,dustC*1.12,clamp(fa,0.,.62));
  // 旅人腳下的接觸陰影、光之疾走照在沙上的光
  vec2 rd=vP.xz-uRider.xz; float r2d=dot(rd,rd);
  col*=1.-.55*exp(-r2d*2.6)*exp(-uRider.w*1.6);
  col+=alb*uGlowRider/(1.+r2d*.22)*.9;
  col*=1.-groove*.16;
  gl_FragColor=vec4(mix(vFC,col,fogAmount(vP)),1.);
}`;
})();
