/* ============================================================
   fx.js — 會動的小東西：光之碎片、滑板的溝、噴沙、稜線飛沙、空中塵粒、沙暴、拱門的光
   能在顯卡上算的就只丟時間進去，CPU 只管會跟旅人互動的噴沙。
   ============================================================ */
(function () {
'use strict';
const T = THREE, G = window.G, U = G.U;
const Fx = G.Fx = {};
const { sin, cos, abs, min, max, hypot, PI, random } = Math;
const quad = () => { const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); return g; };
const add = { transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor };
// 一般半透明：顏色先乘好透明度；alpha 留給動態模糊用，不能動
const over = { transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor };

Fx.build = function (renderer, scene, wd) {
  const put = [];                                    // 換圖時要重擺的東西，見最下面的 Fx.arrange
  /* ---------- 光之碎片 ---------- */
  {
    const n = 1024, g = quad(), p = new Float32Array(n * 4), got = new Float32Array(n).fill(-1);      // 每張圖的數量不一樣（約 500），先留夠：排得最密也隔 6 公尺多，6600 公尺放不滿
    const ap = new T.InstancedBufferAttribute(p, 4); g.setAttribute('aP', ap); const ag = new T.InstancedBufferAttribute(got, 1).setUsage(T.DynamicDrawUsage); g.setAttribute('aGot', ag);
    const mat = G.mat(Object.assign({
      uniforms: {},
      vertexShader: `attribute vec4 aP; attribute float aGot; varying vec2 vQ; varying float vF,vK,vD;
        void main(){
          vec3 c=aP.xyz; c.y+=sin(uTime*2.1+aP.w*5.)*.13; float k=aGot<0.?0.:clamp((uTime-aGot)/.42,0.,1.); vK=k;
          float d=distance(c,uCam); vD=d; if(k>0.) c=mix(c,uRider.xyz+vec3(0.,1.,0.),k*k);
          float s=(.62+.06*sin(uTime*3.3+aP.w*9.))*(1.-k*.75)*(1.+max(d-25.,0.)*.016)*(.45+.55*smoothstep(3.,14.,d));      // 靠近鏡頭縮小，不會糊成一大團
          vQ=position.xy*1.6; vF=1.-smoothstep(330.,430.,d);
          if(k>=1.||d>430.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          vec4 v=viewMatrix*vec4(c,1.); v.xy+=position.xy*s*1.6; v.z+=.4; gl_Position=projectionMatrix*v; }`,
      fragmentShader: `varying vec2 vQ; varying float vF,vK,vD; void main(){
          float r=length(vQ); if(r>1.6) discard; float a=atan(vQ.y,vQ.x);
          float core=smoothstep(.22,.03,r), halo=exp(-r*r*6.)*.40+exp(-r*2.6)*.10*(1.-smoothstep(1.2,1.6,r));
          vec2 q=abs(vQ); float star=exp(-q.y*34.)*exp(-q.x*3.4)+exp(-q.x*34.)*exp(-q.y*3.4);        // 四芒的星光
          float ring=smoothstep(.030,.0,abs(r-.34))*.30*(.6+.4*sin(a*2.+uTime*2.4));
          vec3 c=vec3(1.,.90,.64)*core*4.6+vec3(1.,.62,.22)*(halo*2.1+ring*1.6+star*1.7);
          c*=(1.-vK)*vF*(1.-uStorm*.55*smoothstep(30.,140.,vD)); gl_FragColor=vec4(c,0.); }`,
    }, add));
    const m = Fx.orbs = new T.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 70; scene.add(m);
    put.push(wd => { wd.orbs.forEach((o, i) => p.set([o.x, o.y, o.z, i * .37], i * 4)); ap.needsUpdate = true; g.instanceCount = wd.orbs.length; });
    Fx.gotOrb = i => { got[i] = U.uTime.value; ag.needsUpdate = true; };
    Fx.resetOrbs = () => { got.fill(-1); ag.needsUpdate = true; };
  }

  /* ---------- 滑過的溝：一張跟著人走、會繞回來用的貼圖（R＝高低、G＝波紋被抹掉多少） ---------- */
  {
    const SZ = 64, N = 1024; let A = G.rt(N, N, { wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping }), B = G.rt(N, N, { wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping });
    renderer.setRenderTarget(A); renderer.clear(); renderer.setRenderTarget(B); renderer.clear(); renderer.setRenderTarget(null);
    const u = { tex: { value: null }, a: { value: new T.Vector2() }, b: { value: new T.Vector2() }, c: { value: new T.Vector2() }, pc: { value: new T.Vector2() }, w: { value: .2 }, on: { value: 0 }, fade: { value: 1 } };
    const mat = G.fsMat(`uniform sampler2D tex; uniform vec2 a,b,c,pc; uniform float w,on,fade; const float SZ=${SZ}.;
      float hh(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
      float vn(vec2 p){ vec2 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y); }
      vec2 wp(vec2 uv,vec2 k){ return uv*SZ+SZ*floor((k-uv*SZ)/SZ+.5); }
      void main(){ vec2 p=wp(vUv,c), q=wp(vUv,pc); vec4 t=textureLod(tex,vUv,0.); if(distance(p,q)>1.) t=vec4(0.); t*=fade;
        if(on>.0&&distance(a,b)>1e-3){ vec2 d=b-a; float L=length(d); d/=L; vec2 e=p-a; float k=dot(e,d), r=abs(e.x*d.y-e.y*d.x)/(w*(1.+.30*(vn(p*3.1)-.5)+.5*(vn(p*9.)-.5)));      // 只畫這一小段的正側面，頭尾不收圓，接起來才是一條連續的溝
          float h=-exp(-r*r*1.1)+.62*exp(-pow((r-1.9)/.55,2.)), m=(1.-smoothstep(1.9,3.1,r))*on*step(-.05,k)*step(k,L+.05); t.x=mix(t.x,h,m); t.y=max(t.y,m); }
        gl_FragColor=t; }`, u);
    const prev = new T.Vector2(1e9, 0); let had = false;
    const TU = G.Terrain.material.uniforms; TU.uTrail.value = A.texture; TU.uTrailC.value.set(0, 0, SZ);
    Fx.trail = function (x, z, on, width, dt) {
      u.c.value.set(x, z); if (prev.x > 1e8) prev.set(x, z); u.pc.value.copy(prev);
      if (hypot(prev.x - x, prev.y - z) > 20) had = false;
      u.a.value.copy(had ? prev : u.c.value); u.b.value.set(x, z); u.on.value = on; u.w.value = width; u.fade.value = Math.exp(-dt * .05);
      u.tex.value = A.texture; const ac = renderer.autoClear; renderer.autoClear = false; G.fsPass(renderer, mat, B); renderer.autoClear = ac;
      const t = A; A = B; B = t; TU.uTrail.value = A.texture; TU.uTrailC.value.set(x, z, SZ); prev.set(x, z); had = true;
    };
  }

  /* ---------- 噴沙：沙粒（小、快、會掉）和沙霧（大、淡、會散） ---------- */
  {
    const N = 1500, g = quad(), p = new Float32Array(N * 4), q = new Float32Array(N * 4), v = new Float32Array(N * 3), life = new Float32Array(N), full = new Float32Array(N), kind = new Uint8Array(N), size = new Float32Array(N);
    const ap = new T.InstancedBufferAttribute(p, 4).setUsage(T.DynamicDrawUsage), aq = new T.InstancedBufferAttribute(q, 4).setUsage(T.DynamicDrawUsage);
    g.setAttribute('aP', ap); g.setAttribute('aQ', aq);
    const mat = G.mat(Object.assign({
      vertexShader: `attribute vec4 aP,aQ; varying vec2 vQ; varying vec4 vI; varying vec3 vP;
        void main(){ vQ=position.xy; vI=vec4(aQ.x,aQ.w,aP.w,0.); vP=aP.xyz; if(aQ.x<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          vec4 c=viewMatrix*vec4(aP.xyz,1.); vec2 o=position.xy*aP.w;
          vec2 sv=aQ.yz; float L=length(sv); if(aQ.w<.5&&L>.001){ vec2 d=sv/L; o=d*position.y*(aP.w+L*.5)+vec2(-d.y,d.x)*position.x*aP.w; }   // 沙粒沿著飛的方向拉長
          c.xy+=o; gl_Position=projectionMatrix*c; }`,
      fragmentShader: `varying vec2 vQ; varying vec4 vI; varying vec3 vP;
        void main(){ float r=length(vQ); if(r>1.) discard; float puff=vI.y;
          float n=puff>.5?texture2D(uNoise,vQ*.16+vP.xz*.021+vP.y*.03).r:.6;
          float a=puff>.5?smoothstep(1.,.15,r)*smoothstep(.34,.72,n+.18*(1.-r))*.34:smoothstep(1.,.3,r)*.9; a*=vI.x;
          vec3 V=normalize(uCam-vP); float back=pow(max(dot(-V,uSunDir),0.),2.5);
          float hor=textureLod(uShadeTex,tileUV(vP.xz),2.).z; float sh=duneShadow(hor-.02)*propShadow(vP+vec3(0.,.25,0.)); a*=smoothstep(1.6,6.5,distance(vP,uCam));      // 影子裡的沙不發亮；貼著鏡頭的淡掉
          vec3 c=vec3(.66,.42,.24)*(uSunCol*sh*(.16+.62*back)+uAmbUp*1.25+uMoonCol*.6);
          float f=fogAmount(vP); c=mix(fogColor(-V),c,f); gl_FragColor=vec4(c*a,a); }`,
    }, over));
    const m = new T.Mesh(g, mat); g.instanceCount = N; m.frustumCulled = false; m.renderOrder = 72; scene.add(m);
    let head = 0;
    Fx.emit = function (x, y, z, vx, vy, vz, sz, lf, k) {
      const i = head; head = (head + 1) % N; p[i * 4] = x; p[i * 4 + 1] = y; p[i * 4 + 2] = z; size[i] = sz; v[i * 3] = vx; v[i * 3 + 1] = vy; v[i * 3 + 2] = vz; life[i] = full[i] = lf; kind[i] = k;
    };
    const mv = new T.Vector3();
    Fx.particles = function (dt, cam) {
      const e = cam.matrixWorldInverse.elements, W = G.wind;
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) { q[i * 4] = 0; continue; }
        life[i] -= dt; const t = max(life[i] / full[i], 0), a = i * 3, b = i * 4, puff = kind[i];
        const dr = Math.exp(-dt * (puff ? 1.9 : .7)); v[a] = v[a] * dr + (puff ? W.x * 4 * (1 - dr) : 0); v[a + 2] = v[a + 2] * dr + (puff ? W.y * 4 * (1 - dr) : 0); v[a + 1] = v[a + 1] * dr - (puff ? -.35 : 9.8) * dt;
        p[b] += v[a] * dt; p[b + 1] += v[a + 1] * dt; p[b + 2] += v[a + 2] * dt;
        p[b + 3] = puff ? size[i] * (1 + 2.6 * (1 - t)) : size[i];
        if (!puff && p[b + 1] < G.Terrain.height(p[b], p[b + 2])) life[i] = 0;
        mv.set(e[0] * v[a] + e[4] * v[a + 1] + e[8] * v[a + 2], e[1] * v[a] + e[5] * v[a + 1] + e[9] * v[a + 2], 0).multiplyScalar(.022);
        q[b] = puff ? min(1, (1 - t) * 7) * t * t : min(1, t * 2.5); q[b + 1] = mv.x; q[b + 2] = mv.y; q[b + 3] = puff;
      }
      ap.needsUpdate = true; aq.needsUpdate = true;
    };
    /* 滑行時板邊一直噴；轉彎往外側甩一整片 */
    let acc = 0;
    Fx.spray = function (dt, s) {                     // s：x y z vx vy vz speed steer ground press
      if (!s.ground || s.speed < 7) return;
      const k = min((s.speed - 7) / 40, 1), st = abs(s.steer), rate = 26 + 150 * k + 260 * st * k + (s.press ? 90 * k : 0);
      acc += rate * dt; const f = 1 / max(s.speed, 1), fx = s.vx * f, fz = s.vz * f, rx = -fz, rz = fx;
      while (acc > 1) {
        acc--; const side = st > .15 ? (random() < .88 ? -Math.sign(s.steer) : Math.sign(s.steer)) : random() < .5 ? -1 : 1, b = random() * 1.5 - .5, u = random();
        const x = s.x - fx * b + rx * side * .16 - s.vx * dt * random(), z = s.z - fz * b + rz * side * .16 - s.vz * dt * random(), y = s.y + .05;
        const out = (1.2 + 3.6 * u + st * 6.5 * u) * (.45 + k * .75), up = (.7 + 2.6 * random() * (.5 + k) + st * 3.2 * random() * k);
        const gx = s.vx * (.34 + .30 * random()), gz = s.vz * (.34 + .30 * random());
        if (random() < .74) Fx.emit(x, y, z, gx + rx * side * out, s.vy * .5 + up, gz + rz * side * out, .010 + random() * .016, .45 + random() * .5, 0);
        else Fx.emit(x, y + .05, z, gx * .75 + rx * side * out * .5, s.vy * .4 + up * .35, gz * .75 + rz * side * out * .5, .16 + random() * .24 + st * .14, .55 + random() * .75, 1);
      }
    };
    /* 一次爆開：落地、撞柱子、沙鰩進出 */
    Fx.burst = function (x, y, z, vx, vz, pow, big) {
      const n = Math.round(18 + 70 * min(pow, 1.6)), R = big || 1;
      for (let i = 0; i < n; i++) {
        const a = random() * PI * 2, r = random(), o = (1.5 + 5 * r) * (.5 + pow) * Math.sqrt(R), c = cos(a), s = sin(a), up = (1 + 4.5 * random()) * (.35 + pow * .8) * Math.sqrt(R);
        if (i % 3) Fx.emit(x + c * .3 * R, y + .05, z + s * .3 * R, vx * .4 + c * o, up, vz * .4 + s * o, (.011 + random() * .018) * (R > 1 ? 5 : 1), .5 + random() * .6 * Math.sqrt(R), 0);
        else Fx.emit(x + c * .4 * R, y + .1 * R, z + s * .4 * R, vx * .35 + c * o * .6, up * .35, vz * .35 + s * o * .6, (.28 + random() * .4) * R * .8, (.8 + random() * .9) * Math.sqrt(R), 1);
      }
    };
    Fx.clear = () => { life.fill(0); };
  }

  /* ---------- 稜線上被風帶走的沙：順風飄的薄紗 ---------- */
  {
    const N = 90, g = quad(), p = new Float32Array(N * 4), q = new Float32Array(N * 4); const slot = [];
    const ap = new T.InstancedBufferAttribute(p, 4).setUsage(T.DynamicDrawUsage), aq = new T.InstancedBufferAttribute(q, 4).setUsage(T.DynamicDrawUsage); g.setAttribute('aP', ap); g.setAttribute('aQ', aq);
    for (let i = 0; i < N; i++) { slot.push({ t: 1e9, len: 1 }); q[i * 4 + 2] = 0; }
    const mat = G.mat(Object.assign({ side: T.DoubleSide,
      vertexShader: `attribute vec4 aP,aQ; varying vec2 vQ; varying vec4 vI; varying vec3 vP;
        void main(){ vQ=vec2(position.x*.5+.5,position.y*.5+.5); vI=aQ; if(aQ.z<=.001){ gl_Position=vec4(2.,2.,2.,1.); return; }
          vec3 W=vec3(uWind.x,0.,uWind.y), X=vec3(-W.z,0.,W.x); vec3 c=aP.xyz+W*(vQ.x*aQ.x)+X*(position.y*aP.w)+vec3(0.,1.,0.)*(sin(vQ.x*3.)*.9*aQ.y+vQ.y*.0);
          vec3 cr=cross(normalize(uCam-c),W), up=normalize(cr); vI.z*=smoothstep(.35,.75,length(cr));      // 順著風看過去會縮成一條直線，淡掉
          c=aP.xyz+W*(vQ.x*aQ.x)+up*(position.y*aP.w*(.25+.75*vQ.x))+vec3(0.,(.5+1.1*vQ.x)*aQ.y,0.); vP=c; gl_Position=projectionMatrix*viewMatrix*vec4(c,1.); }`,
      fragmentShader: `varying vec2 vQ; varying vec4 vI; varying vec3 vP;
        void main(){ vec2 u=vec2(vQ.x*vI.x*.030-uTime*.42+vI.w,vQ.y*.16+vI.w*3.); float n=texture2D(uNoise,u).a*.6+texture2D(uNoise,u*vec2(2.7,2.3)).r*.5;
          float e=smoothstep(0.,.07,vQ.x)*smoothstep(1.,.25,vQ.x)*smoothstep(0.,.35,vQ.y)*smoothstep(1.,.55,vQ.y); float a=smoothstep(.42,.86,n)*e*vI.z*.55;
          vec3 V=normalize(uCam-vP); float back=pow(max(dot(-V,uSunDir),0.),2.);
          vec3 c=vec3(.70,.46,.27)*(uSunCol*(.14+.60*back)*(.35+.65*duneShadow(textureLod(uShadeTex,tileUV(vP.xz),2.).z-.08))+uAmbUp*1.2+uMoonCol*.5);
          c=mix(fogColor(-V),c,fogAmount(vP)); a*=smoothstep(1.5,7.,distance(vP,uCam)); gl_FragColor=vec4(c*a,a); }`,
    }, over));
    const m = new T.Mesh(g, mat); g.instanceCount = N; m.frustumCulled = false; m.renderOrder = 71; scene.add(m);
    const H = G.Terrain.height, W = G.wind;
    /* 找稜線：順風方向前面突然往下掉的地方 */
    function find(cam, fwd) {
      for (let k = 0; k < 7; k++) {
        const d = 14 + 170 * random() * random(), a = Math.atan2(fwd.x, -fwd.z) + (random() - .5) * 2.0, x = cam.x + sin(a) * d, z = cam.z - cos(a) * d;
        let best = -1, bx = 0, bz = 0; for (let j = -16; j <= 16; j += 2) { const px = x + W.x * j, pz = z + W.y * j, h = H(px, pz), dn = h - H(px + W.x * 5, pz + W.y * 5), up = h - H(px - W.x * 5, pz - W.y * 5); const s = dn + max(up, 0) * .7; if (dn > 1.7 && up > .1 && s > best) { best = s; bx = px; bz = pz; } }
        if (best > 0) return [bx, H(bx, bz), bz];
      }
      return null;
    }
    Fx.crest = function (dt, cam, fwd) {
      let made = 0;
      for (let i = 0; i < N; i++) {
        const s = slot[i]; s.t += dt;
        if (s.t > s.len) { if (made > 2 || random() < .6) { q[i * 4 + 2] = 0; continue; } made++; const c = find(cam, fwd); if (!c) { q[i * 4 + 2] = 0; continue; } s.t = 0; s.len = 2.2 + random() * 2.6; p[i * 4] = c[0] - W.x * 1.2; p[i * 4 + 1] = c[1] + .05; p[i * 4 + 2] = c[2] - W.y * 1.2; p[i * 4 + 3] = .7 + random() * 1.7; q[i * 4] = 10 + random() * 17; q[i * 4 + 1] = .3 + random() * .9; q[i * 4 + 3] = random() * 9; }
        q[i * 4 + 2] = sin(min(s.t / s.len, 1) * PI) * (.75 + U.uStorm.value * .3);
      }
      ap.needsUpdate = true; aq.needsUpdate = true;
    };
  }

  /* ---------- 空中的塵粒：平常是逆光的金色微塵，沙暴裡變成橫掃的沙 ---------- */
  {
    const N = 1300, g = quad(), p = new Float32Array(N * 4), r = G.rng(5); for (let i = 0; i < N * 4; i++) p[i] = r();
    g.setAttribute('aR', new T.InstancedBufferAttribute(p, 4));
    const mu = { uVel: { value: new T.Vector3() }, uOff: { value: new T.Vector3() } }; Fx.motes = mu;
    const mat = G.mat(Object.assign({ uniforms: mu,
      vertexShader: `attribute vec4 aR; uniform vec3 uVel,uOff; varying vec2 vQ; varying float vA; varying vec3 vP;
        void main(){ vec3 B=mix(vec3(34.,14.,34.),vec3(44.,20.,44.),uStorm); vec3 c=(fract(aR.xyz+uOff/B)-.5)*B; c.y+=sin(uTime*.9+aR.w*40.)*.3*(1.-uStorm); c+=uCam+vec3(0.,1.5,0.); vP=c;
          vec4 v=viewMatrix*vec4(c,1.); vec3 rel=(viewMatrix*vec4(uVel,0.)).xyz; float L=length(rel.xy), z=-v.z; vec2 d=L>.01?rel.xy/L:vec2(0.,1.);
          float w=mix(.0065,.011,uStorm)*(.5+aR.w), len=w+L*mix(.0035,.0095,uStorm); vQ=position.xy; v.xy+=d*position.y*len+vec2(-d.y,d.x)*position.x*w;
          float show=step(aR.w,mix(.34,1.,uStorm)); vA=show*smoothstep(.8,3.,z)*(1.-smoothstep(13.,21.,z)); if(vA<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; } gl_Position=projectionMatrix*v; }`,
      fragmentShader: `varying vec2 vQ; varying float vA; varying vec3 vP; void main(){ float a=(1.-vQ.x*vQ.x)*(1.-vQ.y*vQ.y)*vA; vec3 V=normalize(uCam-vP); float b=pow(max(dot(-V,uSunDir),0.),4.);
          vec3 c=mix(uSunCol*(.02+.55*b)*vec3(1.,.8,.55),uStormCol*2.4+uSunCol*.10,uStorm); a*=mix(.75,.55,uStorm); gl_FragColor=vec4(c*a,a*uStorm*.6); }`,
    }, over));
    const m = new T.Mesh(g, mat); g.instanceCount = N; m.frustumCulled = false; m.renderOrder = 74; scene.add(m);
  }

  /* ---------- 沙暴：貼著鏡頭一層層捲過去的沙幕（只有起風時才畫） ---------- */
  {
    const mat = G.mat(Object.assign({ depthTest: false, uniforms: { uPInv: G.sky.mesh.material.uniforms.uPInv, uCamRot: G.sky.mesh.material.uniforms.uCamRot },
      vertexShader: 'uniform mat4 uPInv; uniform mat3 uCamRot; varying vec3 vD; void main(){ vec4 a=uPInv*vec4(position.xy,1.,1.); vD=uCamRot*(a.xyz/a.w); gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `varying vec3 vD; void main(){ vec3 d=normalize(vD); float az=atan(d.x,-d.z); vec2 u=vec2(az*.55,d.y*.85);
          u.y+=.10*sin(az*2.3+uTime*.35);
          float a=textureLod(uNoise,u*vec2(.55,1.1)+vec2(uTime*.17,uTime*.03),0.).r*.65+textureLod(uNoise,u*vec2(1.3,3.1)+vec2(uTime*.46,-uTime*.05),0.).g*.35;
          float s=textureLod(uNoise,vec2(u.x*1.6+uTime*1.1,u.y*13.+u.x*1.5),0.).r; float band=exp(-pow((d.y-.05)*3.6,2.));      // 沙牆貼著地平線最厚，腳邊和頭頂淡
          float k=(smoothstep(.30,.80,a)*.62+smoothstep(.45,.85,s)*.10)*uStorm*(.10+.90*band);
          float b=pow(max(dot(d,uSunDir),0.),3.); vec3 c=fogColor(d)*(.80+a*.55)+uSunCol*b*.05; gl_FragColor=vec4(c*k,k); }`,
    }, over));
    const m = Fx.stormMesh = new T.Mesh(G.fsTri, mat); m.frustumCulled = false; m.renderOrder = 80; m.visible = false; scene.add(m);
  }

  /* ---------- 門的光：下一道門中間有一團暖光，沙暴裡也看得到；穿過去時炸開一圈 ---------- */
  {
    const g = quad(), n = wd.gates.length + 1, a = new Float32Array(n * 4), b = new Float32Array(n * 4);
    const aa = new T.InstancedBufferAttribute(a, 4); put.push(wd => { wd.gates.forEach((q, i) => a.set([q.x, G.Ruins.gates[i].y + 27, q.z, 1], i * 4)); a.set([wd.ring.x, G.Ruins.ringY, wd.ring.z, 7], (n - 1) * 4); aa.needsUpdate = true; });
    const ab = new T.InstancedBufferAttribute(b, 4).setUsage(T.DynamicDrawUsage); g.setAttribute('aP', aa); g.setAttribute('aQ', ab);
    const mat = G.mat(Object.assign({
      vertexShader: `attribute vec4 aP,aQ; varying vec2 vQ; varying float vA,vB; void main(){ vQ=position.xy; float d=distance(aP.xyz,uCam); vA=aQ.x*smoothstep(12.,90.,d)*exp(-d*mix(.00045,.0016,uStorm)); vB=aQ.y;
          if(aQ.x+aQ.y<.001){ gl_Position=vec4(2.,2.,2.,1.); return; } vec4 v=viewMatrix*vec4(aP.xyz,1.); v.xy+=position.xy*(60.*aP.w+aQ.y*70.); gl_Position=projectionMatrix*v; gl_Position.z=min(gl_Position.z,gl_Position.w*.99999); }`,
      fragmentShader: `varying vec2 vQ; varying float vA,vB; void main(){ float r=length(vQ); if(r>1.) discard; float e=1.-smoothstep(.55,1.,r); float h=(exp(-r*r*16.)*.55+exp(-r*4.2)*.32)*e*vA;
          float w=1.-vB, sh=exp(-pow((r-w*.9)*13.,2.))*vB*vB*step(.001,vB); gl_FragColor=vec4(vec3(1.5,.86,.34)*h*(1.+uStorm*1.7)+vec3(2.6,1.6,.7)*sh*e,0.); }`,
    }, add));
    const m = new T.Mesh(g, mat); g.instanceCount = n; m.frustumCulled = false; m.renderOrder = 69; scene.add(m);
    Fx.beacon = function (dt, next, ring) {
      for (let i = 0; i < n; i++) { const t = i === n - 1 ? ring : i === next ? 1 : 0; b[i * 4] += (t - b[i * 4]) * (1 - Math.exp(-dt * 1.6)); b[i * 4 + 1] = max(0, b[i * 4 + 1] - dt * .75); } ab.needsUpdate = true;
    };
    Fx.shock = i => { b[(i < 0 ? n - 1 : i) * 4 + 1] = 1; };
    Fx.resetBeacon = () => { b.fill(0); };
  }

  /* 換一張圖：光和門的光搬到新的位置（要在 Ruins.arrange 之後，門的高度是那裡算的） */
  Fx.arrange = wd => { for (const f of put) f(wd); };
  Fx.arrange(wd);
};
})();
