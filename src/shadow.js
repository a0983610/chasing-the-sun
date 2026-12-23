/* ============================================================
   shadow.js — 物件的影子：0 號只管旅人附近（要清楚）、1 號管遺跡（要涵蓋得遠）
   沙丘自己的影子不在這裡，是烘在高度圖旁邊的地平線（見 開發筆記 D006）。
   要投影的東西：mesh.layers.enable(1 或 2)，並給 mesh.userData.depthMat。
   ============================================================ */
(function () {
'use strict';
const T = THREE, G = window.G, U = G.U;
const BIAS = new T.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);

G.buildShadows = function (renderer, scene) {
  const make = (size, half, depth, layer, tex, mat) => {
    const rt = G.rt(size, size, { type: T.UnsignedByteType, depthBuffer: true });
    const d = rt.depthTexture = new T.DepthTexture(size, size, T.UnsignedIntType);
    d.format = T.DepthFormat; d.compareFunction = T.LessEqualCompare;
    d.minFilter = d.magFilter = T.LinearFilter;
    const cam = new T.OrthographicCamera(-half, half, half, -half, 1, depth);
    cam.layers.set(layer);
    tex.value = d;
    renderer.setRenderTarget(rt); renderer.clear();     // 先清一次，沒畫過的深度圖不能拿來讀
    return { rt, cam, size, half, depth, mat, layer, casters: [] };
  };
  const maps = [
    make(1024, 3.0, 80, 1, U.uShadow0, U.uShadowMat0),              // 剛好包住人和飛起來的披風：一格 6 公釐，手指、帽緣在身上的影子才清楚
    make(2048, 300, 1500, 2, U.uShadow1, U.uShadowMat1),
  ];
  renderer.setRenderTarget(null);
  const up = new T.Vector3(0, 1, 0), c = new T.Vector3(), q = new T.Vector3();
  const S = G.shadows = {
    maps,
    add(mesh, which) { mesh.layers.enable(which + 1); maps[which].casters.push(mesh); },
    drop(mesh, which) { const c = maps[which].casters, i = c.indexOf(mesh); if (i >= 0) c.splice(i, 1); },
    update(which, center) {
      const m = maps[which], low = G.sunElev < -0.6;
      U.uShadowOn.value.setComponent(which, low ? 0 : 1);
      if (low) return;
      const L = q.copy(U.uSunDir.value);
      if (L.y < 0.035) { L.y = 0.035; L.normalize(); }
      m.cam.position.set(0, 0, 0); m.cam.up.copy(up); m.cam.lookAt(-L.x, -L.y, -L.z); m.cam.updateMatrixWorld();
      // 對齊影子圖的格子，鏡頭移動時邊緣才不會爬
      c.copy(center).applyMatrix4(m.cam.matrixWorldInverse.copy(m.cam.matrixWorld).invert());
      const px = 2 * m.half / m.size; c.x = Math.round(c.x / px) * px; c.y = Math.round(c.y / px) * px;
      c.applyMatrix4(m.cam.matrixWorld);
      m.cam.position.copy(c).addScaledVector(L, m.depth * 0.5); m.cam.updateMatrixWorld();
      m.mat.value.multiplyMatrices(m.cam.projectionMatrix, m.cam.matrixWorldInverse).premultiply(BIAS);
      const keep = m.casters.map(o => { const k = o.material; o.material = o.userData.depthMat; return k; });
      renderer.setRenderTarget(m.rt); renderer.clear(); renderer.render(scene, m.cam);
      m.casters.forEach((o, i) => { o.material = keep[i]; });
      renderer.setRenderTarget(null);
    },
  };
  return S;
};
/* 只寫深度的材質：頂點怎麼動要跟畫面上的一樣 */
G.depthMat = (vertexShader, uniforms, extra) => G.mat(Object.assign({ vertexShader, fragmentShader: 'void main(){ gl_FragColor=vec4(1.); }', uniforms, side: T.DoubleSide, colorWrite: false }, extra || {}));
})();
