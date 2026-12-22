/* ============================================================
   sky.js — 天空：天色（core 的 skyBase）＋太陽圓盤＋兩層雲＋夜晚的星河
   最後才畫、只補沒被擋住的地方，雲再貴也只算看得到的天空。
   ============================================================ */
(function () {
'use strict';
const T = THREE, G = window.G;
G.GLSL.clouds = `
/* 高空的雲：一層拉成絲的卷雲、一層成片的小雲塊。往太陽偏一點再取一次，差多少就是受光多少 */
vec4 clouds(vec3 d){
  if(d.y<.012) return vec4(0.);
  vec2 p=d.xz/(d.y+.11);
  vec2 W=uWind, X=vec2(-W.y,W.x);
  vec2 q=vec2(dot(p,W),dot(p,X));
  float t=uTime*.0016;
  vec4 w=textureLod(uNoise,q*.062+vec2(-t*.6,.13),0.);
  vec2 c=q*vec2(.045,.23)+(w.rg-.5)*.30+vec2(-t,0.);
  float a=textureLod(uNoise,c,0.).a*.52+textureLod(uNoise,c*3.7+.37,0.).a*.30+textureLod(uNoise,c*vec2(9.,13.)+.71,0.).r*.22;
  float cover=smoothstep(.44,.70,w.r);
  float cir=smoothstep(.50,.95,a)*(.10+.90*cover);
  vec2 m=q*.17+(w.gr-.5)*.20+vec2(-t*1.7,.4);
  float b=textureLod(uNoise,m,0.).r*.50+textureLod(uNoise,m*3.3,0.).g*.30+textureLod(uNoise,m*9.7,0.).r*.22;
  vec2 lo=normalize(uSunAz)*.020; lo=vec2(dot(lo,W),dot(lo,X));
  float b2=textureLod(uNoise,m+lo,0.).r*.50+textureLod(uNoise,(m+lo)*3.3,0.).g*.30+.11;
  float band=smoothstep(.50,.66,textureLod(uNoise,q*.024+vec2(.6-t*.3,.21),0.).g);
  float puff=smoothstep(.52,.70,b)*band;
  float lit=clamp(.5+(b-b2)*5.5,0.,1.);
  float mu=max(dot(d,uSunDir),0.);
  float hz=smoothstep(.012,.13,d.y);
  vec3 sunC=uSunCol*.155+uHorSun*.36;
  vec3 dark=mix(uSkyMid,uHorAway,.55)*.80+uAmbUp*.10;
  vec3 cC=mix(dark,sunC,.50+.5*pow(mu,3.))*(1.+1.6*pow(mu,14.));
  vec3 cP=mix(dark*.82,sunC*1.05,lit*(.45+.55*mu))*(1.+2.2*pow(mu,18.)*(1.-puff*.6));
  float al=clamp(cir*.62+puff*.86,0.,1.)*hz;
  vec3 col=mix(cC,cP,clamp(puff*1.4/(cir+puff+.001),0.,1.));
  return vec4(col,al*(1.-uNight*.55));
}
vec3 stars(vec3 d){
  vec3 s=vec3(0.);
  if(uNight<.02) return s;
  float el=uTime*.0012; d.xz=mat2(cos(el),-sin(el),sin(el),cos(el))*d.xz;
  for(int k=0;k<3;k++){
    float sc=80.+float(k)*95.; vec3 q=d*sc, c=floor(q); vec3 r=hash33(c+float(k)*31.7);
    if(r.x>.86){ float D=length(fract(q)-.25-r*.5); float mag=pow(r.y,8.)*7.+.22;
      float tw=.75+.25*sin(uTime*(1.5+r.z*4.)+r.y*60.);
      s+=mix(vec3(.65,.78,1.),vec3(1.,.82,.62),r.z*r.z)*exp(-D*D*(150.-float(k)*48.))*mag*tw; }
  }
  // 銀河：斜斜跨過前方的天空
  float m=dot(d,vec3(.8995,-.433,.061)); vec2 mp=vec2(atan(dot(d,vec3(.322,.75,.578)),dot(d,vec3(.296,.5,-.814)))*1.1,m*2.2);
  float n=textureLod(uNoise,mp*.32,0.).r*.6+textureLod(uNoise,mp*.93,0.).g*.4, dk=textureLod(uNoise,mp*.61+.3,0.).a;
  float mw=exp(-m*m*15.)*smoothstep(.28,.78,n)*(1.-.75*smoothstep(.55,.85,dk)*exp(-m*m*70.));
  s+=mix(vec3(.10,.14,.28),vec3(.34,.24,.26),exp(-m*m*60.))*mw*.85;
  { vec3 q=d*330., c=floor(q), r=hash33(c); float D=length(fract(q)-.25-r*.5); s+=vec3(.8,.87,1.)*step(.55,r.x)*exp(-D*D*26.)*(mw*.55+.02)*r.y; }
  return s*uNight*uNight*smoothstep(.0,.22,d.y);
}
/* 完整的天空，給天空本身用 */
vec3 skyFull(vec3 d){
  vec3 c=skyBase(d);
  c+=stars(d);
  float mu=dot(d,uSunDir), ang=acos(clamp(mu,-1.,1.));
  vec4 cl=clouds(d);
  float disc=smoothstep(.0262,.0243,ang);
  float limb=.55+.45*sqrt(max(1.-pow(ang/.0262,2.),0.));
  vec3 sunD=(uSunCol*vec3(3.6,3.1,2.2)+vec3(5.,1.6,.35))*disc*limb*uSunVis*smoothstep(-.03,.012,d.y);
  c+=sunD*(1.-cl.a*.75);
  c=mix(c,cl.rgb,cl.a);
  // 地平線那一線的塵霧
  float h=exp(-max(d.y,0.)*34.); c=mix(c,fogColor(d),h*.8);
  return mix(c,fogColor(d),clamp(uStorm*1.15*exp(-max(d.y,0.)*1.4),0.,1.));
}
`;
G.buildSky = function (scene) {
  const mat = G.mat({
    depthWrite: false, depthTest: true, depthFunc: T.LessEqualDepth,
    uniforms: { uPInv: { value: new T.Matrix4() }, uCamRot: { value: new T.Matrix3() } },
    // 只用鏡頭的旋轉求視線方向，不經過世界座標，跑遠了也不會抖
    vertexShader: `uniform mat4 uPInv; uniform mat3 uCamRot; varying vec3 vD; void main(){
      vec4 a=uPInv*vec4(position.xy,1.,1.); vD=uCamRot*(a.xyz/a.w); gl_Position=vec4(position.xy,1.,1.); }`,
    fragmentShader: G.GLSL.clouds + `varying vec3 vD; void main(){ gl_FragColor=vec4(skyFull(normalize(vD)),1.); }`,
  });
  const m = new T.Mesh(G.fsTri, mat);
  m.frustumCulled = false; m.renderOrder = 50;
  scene.add(m);
  G.sky = {
    mesh: m,
    update(camera) {
      mat.uniforms.uPInv.value.copy(camera.projectionMatrixInverse);
      mat.uniforms.uCamRot.value.setFromMatrix4(camera.matrixWorld);
    },
  };
};
})();
