// e2e 測試（E1～E24）：Playwright 用 file:// 開 index.html，按真的鍵盤滑鼠、用真的手指。跑法：node tests/e2e.cjs [E3 E9 …]
// 全部通過 exit 0、有失敗 exit 1、測試自己壞掉 exit 2。案例說明見 e2e測試.md
// 電腦四頁同時跑，跑完再跑手機三頁；速度不在這裡量（那是 perf.cjs，要單獨跑）
'use strict';
const path = require('path'), fs = require('fs');
const HTML = 'file:///' + (process.env.GAME || path.join(__dirname, '../index.html')).replace(/\\/g, '/'), MAP = '?map=7';      // 平常每次換一張圖，測試固定同一張才能重現；換圖的事 E20 自己測
const only = process.argv.slice(2).map(s => s.toUpperCase());

/* Playwright 不另外裝，用這台電腦上已經有的（D009） */
function loadPlaywright() {
  const a = process.env.APPDATA || '', tried = [];
  for (const t of ['playwright', path.join(a, 'npm/node_modules/@playwright/mcp/node_modules/playwright'), path.join(a, 'npm/node_modules/@playwright/cli/node_modules/playwright'), path.join(a, 'npm/node_modules/playwright')]) { try { return require(t); } catch (e) { tried.push(t); } }
  console.error('找不到 Playwright，找過：\n  ' + tried.join('\n  ')); process.exit(2);
}
/* 真顯卡；headless 預設是軟體算圖，又慢又不準 */
const ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];

const results = [];
async function test(id, name, fn) {
  if (only.length && !only.includes(id)) return;
  const t0 = Date.now(), sec = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
  try { const note = await fn(); results.push([id, true]); console.log(`✔ ${id} ${name}（${sec()}）${note ? '　' + note : ''}`); }
  catch (e) { if (!e.expected && e.name !== 'TimeoutError') { e.message = `${id}：${e.message}`; throw e; } results.push([id, false]); console.log(`✘ ${id} ${name}（${sec()}）\n    ${e.message.split('\n')[0]}`); }
}
const ok = (c, m) => { if (!c) { const e = new Error(m); e.expected = true; throw e; } };

const problems = [];                                     // 每一頁的錯誤、對外連線都記在這裡，E1 最後一起看
const PHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
async function open(browser, tag, ctx, init, map = MAP) {
  const page = await (await browser.newContext(Object.assign({ viewport: { width: 1280, height: 720 }, acceptDownloads: true }, ctx))).newPage(); if (init) await page.addInitScript(init);
  page.on('pageerror', e => problems.push(`${tag} 錯誤：${e.message}`));
  page.on('console', m => { if (/CONTEXT_LOST|Context Lost/i.test(m.text())) return;      // E19 故意弄掉的
    if (m.type() === 'error' || (m.type() === 'warning' && /THREE|WebGL|shader/i.test(m.text()))) problems.push(`${tag} 主控台：${m.text().slice(0, 300)}`); });
  page.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) problems.push(`${tag} 對外連線：${r.url()}`); });
  await page.goto(HTML + map); await page.waitForFunction(() => window.ready, null, { timeout: 60000 }); return page;
}
const until = (p, fn, arg, ms) => p.waitForFunction(fn, arg, { timeout: ms || 8000 });
/* 讓遊戲時間（不是牆上的時間）走 sec 秒，機器慢也一樣準 */
const play = async (p, sec) => { const t = await p.evaluate(() => __game.world.time); await until(p, t => __game.world.time >= t, t + sec, 15000); };

/* ---------- 第一頁：真的鍵盤滑鼠、真的時間 ---------- */
async function controls(p) {
  await test('E2', '標題按開始就滑出去', async () => {
    ok(await p.evaluate(() => __game.mode === 'title' && document.getElementById('title').classList.contains('on')), '沒有停在標題');
    await p.click('#go'); await until(p, () => __game.mode === 'run'); const z0 = await p.evaluate(() => __game.world.z); await play(p, 2);
    const r = await p.evaluate(() => ({ z: __game.world.z, hud: document.getElementById('hud').classList.contains('on') })); ok(z0 - r.z > 20, `2 秒只前進 ${(z0 - r.z).toFixed(1)} 公尺`); ok(r.hud, '太陽的弧線沒出現'); return `2 秒前進 ${(z0 - r.z).toFixed(0)} 公尺`;
  });

  await test('E3', '轉向沒有接反：鍵盤、方向鍵、滑鼠', async () => {
    // 同一個起點，各按一種，比滑了 1 秒之後在畫面上往哪邊偏
    const go = async (down, up) => {
      await p.evaluate(() => { __game.manual = true; __game.jump({ s: 300, speed: 30 }); __game.step(1); const w = __game.world, c = __game.camera; window.__at = [w.x, w.z]; window.__right = [c.matrixWorld.elements[0], c.matrixWorld.elements[2]]; });
      // 先按好再開始走，剛好走滿 1 秒那一格記下來，不受機器快慢影響
      await down(); await p.evaluate(() => { const w = __game.world, t = w.time; window.__side = null; __game.onFrame = () => { if (__side === null && w.time >= t + 1) __side = (w.x - __at[0]) * __right[0] + (w.z - __at[1]) * __right[1]; }; __game.manual = false; });
      await until(p, () => __side !== null); const r = await p.evaluate(() => { __game.onFrame = null; return __side; }); await up(); return r;
    };
    const K = k => [() => p.keyboard.down(k), () => p.keyboard.up(k)], none = await go(async () => { }, async () => { }), r = {};
    for (const [n, k] of [['A', 'KeyA'], ['D', 'KeyD'], ['←', 'ArrowLeft'], ['→', 'ArrowRight']]) r[n] = await go(...K(k)) - none;
    for (const [n, x] of [['滑鼠左', 200], ['滑鼠右', 1080]]) r[n] = await go(async () => { await p.mouse.move(640, 400); await p.mouse.move(x, 400, { steps: 6 }); }, async () => { await p.mouse.move(640, 400); await p.keyboard.press('KeyA'); }) - none;
    for (const n of ['A', '←', '滑鼠左']) ok(r[n] < -2, `${n} 沒有往左：${r[n].toFixed(1)} 公尺`); for (const n of ['D', '→', '滑鼠右']) ok(r[n] > 2, `${n} 沒有往右：${r[n].toFixed(1)} 公尺`);
    return Object.entries(r).map(([k, v]) => k + ' ' + v.toFixed(0)).join('、');
  });

  await test('E4', '空白鍵和滑鼠左鍵都能壓低', async () => {
    await p.evaluate(() => __game.jump({ s: 300 })); const pressed = v => until(p, v => __game.world.press === v, v, 3000);
    await pressed(false); await p.keyboard.down('Space'); await pressed(true); await p.keyboard.up('Space'); await pressed(false);
    await p.mouse.move(640, 400); await p.mouse.down(); await pressed(true); await p.mouse.up(); await pressed(false);
    const crouch = await p.evaluate(async () => { __game.manual = true; const f = on => { __game.input = { press: on }; __game.jump({ s: 300 }); __game.step(40); return G.Rider.pose.crouch; }; const r = [f(true), f(false)]; __game.input = null; __game.manual = false; return r; }); ok(crouch[0] > crouch[1] + .3, `畫面上的人沒有蹲下：${crouch.map(x => x && x.toFixed(2))}`);
  });

  await test('E8', '暫停與切走分頁都停住，回來不會跳一大段', async () => {
    const at = () => p.evaluate(() => { const w = __game.world; return { z: w.z, sun: w.sun, t: w.time, mode: __game.mode }; }), out = [];
    const ways = {
      Esc: [() => p.keyboard.press('Escape'), () => p.keyboard.press('Escape')],
      切分頁: [() => p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }), async () => { await p.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }); await p.click('#resume'); }],
      視窗失焦: [() => p.evaluate(() => window.dispatchEvent(new Event('blur'))), () => p.click('#resume')],
    };
    for (const n in ways) {
      await p.evaluate(() => __game.jump({ s: 300, sun: .8 })); await play(p, .5); await ways[n][0](); await until(p, () => __game.mode === 'pause' && document.getElementById('pause').classList.contains('on'), null, 3000);
      const a = await at(); await p.waitForTimeout(700); const b = await at(); ok(a.z === b.z && a.sun === b.sun && a.t === b.t, `${n}：暫停中還在動`);
      await p.evaluate(() => { let last = __game.world.time; window.__max = 0; window.__n = 0; __game.onFrame = () => { const t = __game.world.time; if (t > last) { __max = Math.max(__max, t - last); __n++; } last = t; }; });
      await ways[n][1](); await until(p, () => __n > 12); const c = await p.evaluate(() => { __game.onFrame = null; return __max; }); ok(c <= .11, `${n}：回來後一格就走了 ${c.toFixed(2)} 秒`); out.push(`${n} 最大一格 ${(c * 1000).toFixed(0)}ms`);
    }
    return out.join('、');
  });

  await test('E10', '靜音真的沒聲音，打開真的回來', async () => {
    await p.evaluate(() => __game.jump({ s: 300, speed: 45 })); await p.keyboard.press('KeyH'); await p.keyboard.press('KeyH'); await until(p, () => Sound.state === 'running');
    const loud = () => until(p, () => Sound.rms() > .004), quiet = () => until(p, () => Sound.rms() < .0002); if (await p.evaluate(() => Sound.muted)) await p.keyboard.press('KeyM');
    await loud(); const a = await p.evaluate(() => Sound.rms()); await p.keyboard.press('KeyM'); await quiet(); ok(await p.evaluate(() => Sound.muted), '狀態沒記成靜音'); await p.keyboard.press('KeyM'); await loud(); return `平常音量 ${a.toFixed(3)}`;
  });
}

/* ---------- 第二、三頁：整趟（快轉）、拍照 ---------- */
async function journey(p, ids) {
  const test2 = (id, ...a) => ids.includes(id) ? test(id, ...a) : null;
  const ff = (auto, want, max) => p.evaluate(async ([auto, want, max]) => { __game.manual = true; __game.start(); __game.auto = auto; __game.input = auto ? null : {}; for (let t = 0; t < max && __game.mode === 'run'; t += 2) { __game.step(60, 1 / 30); await new Promise(r => setTimeout(r)); } const w = __game.world, r = { mode: __game.mode, time: w.time, gate: w.gate, got: w.got, sun: w.sun, perfects: w.perfects }; __game.auto = false; __game.input = null; for (let i = 0; i < 40 && !document.getElementById('end').classList.contains('on'); i++) __game.step(30, 1 / 30); return Object.assign(r, { end: document.getElementById('end').classList.contains('on'), title: document.getElementById('endName').textContent, stats: document.getElementById('endStats').textContent }); }, [auto, want, max]);
  const again = async () => { await p.waitForTimeout(50); await p.click('#again'); const r = await p.evaluate(() => { const w = __game.world; return { mode: __game.mode, gate: w.gate, sun: w.sun, time: w.time, got: w.got }; }); ok(r.mode === 'run' && r.gate === 0 && r.got === 0 && r.sun > .99 && r.time < 1, '再玩一次沒有從頭開始：' + JSON.stringify(r)); };

  await test2('E6', '自動駕駛走完全程，抵達日輪', async () => {
    const r = await ff(true, 'arrive', 320); ok(r.mode === 'arrive', `沒有抵達，停在 ${r.mode}，${r.time.toFixed(0)} 秒`); ok(r.gate === 7, `只過了 ${r.gate} 道門`); ok(r.end && r.title === '日輪' && /7／7/.test(r.stats), '成績沒出現或不對：' + r.title + ' ' + r.stats); ok(r.time > 120 && r.time < 260, `整趟 ${r.time.toFixed(0)} 秒，設計是 3 分鐘左右`);
    await again(); return `${r.time.toFixed(0)} 秒、光 ${r.got}、完美落地 ${r.perfects}`;
  });

  await test2('E7', '放著不管就天黑', async () => {
    const r = await ff(false, 'night', 200), K = await p.evaluate(() => Rules.K.SUN_TIME); ok(r.mode === 'night', `沒有天黑，停在 ${r.mode}`); ok(r.time >= K - 1 && r.time < K + 25, `${r.time.toFixed(0)} 秒才天黑`); ok(r.end && r.title === '入夜', '結局畫面沒出現：' + r.title);
    const elev = await p.evaluate(() => G.sunElev); ok(elev < -2, `太陽還在地平線上（${elev.toFixed(1)} 度）`); await again(); return `${r.time.toFixed(0)} 秒天黑`;
  });

  await test2('E9', '拍照模式：凍結、轉鏡頭、調太陽、存圖', async () => {
    await p.evaluate(() => { __game.manual = false; __game.jump({ s: 700, speed: 34, sun: .9 }); }); await play(p, .6); await p.keyboard.press('KeyP'); await until(p, () => __game.mode === 'photo');
    const at = () => p.evaluate(() => { const w = __game.world, c = __game.camera.position; return { z: w.z, sun: w.sun, cam: [c.x, c.y, c.z], elev: G.sunElev, col: G.U.uSunCol.value.toArray() }; }), a = await at();
    await p.mouse.move(600, 300); await p.mouse.down(); await p.mouse.move(850, 260, { steps: 5 }); await p.mouse.up(); const saw = (fn, arg, m) => until(p, fn, arg, 4000).catch(() => ok(false, m)); await saw(c => Math.hypot(__game.camera.position.x - c[0], __game.camera.position.y - c[1], __game.camera.position.z - c[2]) > 1, a.cam, '拖曳沒有轉鏡頭'); await p.waitForTimeout(300); const b = await at(); ok(a.z === b.z && a.sun === b.sun, '拍照中還在動');
    await p.focus('#pSun'); await p.keyboard.press('Home'); await saw(e => G.sunElev < e - 3, a.elev, '太陽沒有調低'); await p.keyboard.press('End'); await saw(e => G.sunElev > e + 3, a.elev, '太陽沒有調高');
    const [d] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click('#pSave')]), f = await d.path(), png = fs.readFileSync(f); ok(/^逐日-.+\.png$/.test(d.suggestedFilename()), '檔名不對：' + d.suggestedFilename());
    const s = await p.evaluate(async b64 => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = 64; c.height = 36; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 64, 36); const q = x.getImageData(0, 0, 64, 36).data; let m = 0, v = 0; const n = q.length / 4; for (let i = 0; i < n; i++) m += q[i * 4] + q[i * 4 + 1] + q[i * 4 + 2]; m /= n * 3; for (let i = 0; i < n; i++) v += ((q[i * 4] + q[i * 4 + 1] + q[i * 4 + 2]) / 3 - m) ** 2; return { w: im.width, h: im.height, mean: m, sd: Math.sqrt(v / n) }; }, png.toString('base64'));
    await d.delete(); ok(s.w === 2560 && s.h === 1440, `存出來是 ${s.w}×${s.h}，應該是畫面的兩倍`); ok(s.mean > 20 && s.mean < 235 && s.sd > 8, `存出來的圖沒內容：平均 ${s.mean.toFixed(0)}、變化 ${s.sd.toFixed(0)}`);
    await p.keyboard.press('Escape'); await until(p, () => __game.mode === 'pause'); return `${s.w}×${s.h}、${(png.length / 1e6).toFixed(1)}MB`;
  });
}

/* ---------- 第四頁：畫面對不對 ---------- */
/* 從深度圖還原每個像素在世界的位置，跟規則用的高度比；只留沙地，其他東西先藏起來（E5、E18） */
async function sameGround(p) {
    const r = await p.evaluate(() => {
      const G = window.G, T = THREE, g = __game; g.manual = true; const q = new T.PlaneGeometry(2, 2), rt = new T.WebGLRenderTarget(320, 180, { type: T.FloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
      const mat = new T.ShaderMaterial({ uniforms: { d: { value: null } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform sampler2D d;varying vec2 u;void main(){gl_FragColor=vec4(texture2D(d,u).r,u,1.);}', depthTest: false }), sc = new T.Scene(); sc.add(new T.Mesh(q, mat)); const oc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), buf = new Float32Array(320 * 180 * 4), v = new T.Vector3(), near = [], far = [], foot = [];
      for (const s of [120, 900, 1700, 2700, 3900, 4900, 6100]) {
        g.jump({ s, lat: 12 }); g.input = {}; for (let i = 0; i < 40; i++) { g.step(1); if (g.world.ground) foot.push(Math.abs(g.rider.pos.y - G.Terrain.height(g.rider.pos.x, g.rider.pos.z))); }
        const hid = []; for (const o of G.Terrain.mesh.parent.children) if (o !== G.Terrain.mesh && o.visible) { o.visible = false; hid.push(o); } g.draw(); hid.forEach(o => { o.visible = true; });
        mat.uniforms.d.value = G.post.target.depthTexture; g.renderer.setRenderTarget(rt); g.renderer.render(sc, oc); g.renderer.readRenderTargetPixels(rt, 0, 0, 320, 180, buf); g.renderer.setRenderTarget(null); const C = g.camera;
        for (let i = 0; i < 320 * 180; i += 7) { const z = buf[i * 4]; if (z >= .99999) continue; v.set(buf[i * 4 + 1] * 2 - 1, buf[i * 4 + 2] * 2 - 1, z * 2 - 1).unproject(C); const d = v.distanceTo(C.position), e = Math.abs(v.y - G.Terrain.height(v.x, v.z)); if (d < 40) near.push(e); else if (d < 150) far.push(e); }
      }
      g.input = null; g.manual = false; const st = a => { a.sort((x, y) => x - y); return { n: a.length, p99: a[Math.floor(a.length * .99)], max: a[a.length - 1] }; }; return { near: st(near), far: st(far), foot: st(foot) };
    });
    ok(r.near.n > 3000 && r.far.n > 1000 && r.foot.n > 60, '取到的點太少，等於沒測：' + JSON.stringify(r)); ok(r.near.p99 < .08, `40 公尺內差到 ${r.near.p99.toFixed(3)} 公尺`); ok(r.far.p99 < .5, `150 公尺內差到 ${r.far.p99.toFixed(2)} 公尺`); ok(r.foot.max < .02, `貼地時人離沙面 ${r.foot.max.toFixed(3)} 公尺`); return `40m 內 99% 差 ${(r.near.p99 * 100).toFixed(1)}cm、150m 內 ${(r.far.p99 * 100).toFixed(0)}cm（${r.near.n + r.far.n} 點）`;
}
async function picture(p) {
  await test('E5', '畫面上的沙面跟物理用的一樣高，人踩在沙上', () => sameGround(p));

  await test('E11', '改視窗大小，畫面跟著填滿', async () => {
    await p.evaluate(() => __game.jump({ s: 300 })); const out = [];
    for (const [w, h] of [[900, 900], [1600, 700], [1280, 720]]) {
      await p.setViewportSize({ width: w, height: h }); await until(p, ([w, h]) => innerWidth === w && innerHeight === h && document.getElementById('view').width === w, [w, h], 4000).catch(() => ok(false, `改成 ${w}×${h} 後畫布沒跟著變`));
      const r = await p.evaluate(() => { const c = document.getElementById('view'), b = c.getBoundingClientRect(), e = __game.camera.projectionMatrix.elements, t = G.post.target; return { fill: b.left === 0 && b.top === 0 && b.width === innerWidth && b.height === innerHeight, cw: c.width, ch: c.height, asp: e[5] / e[0], rt: t.width / t.height }; });
      ok(r.fill && r.cw === w && r.ch === h, `${w}×${h} 沒填滿：${JSON.stringify(r)}`); ok(Math.abs(r.asp - w / h) < .01 && Math.abs(r.rt - w / h) < .02, `${w}×${h} 比例不對：鏡頭 ${r.asp.toFixed(2)}、畫布 ${r.rt.toFixed(2)}`); out.push(`${w}×${h}`);
    } return out.join('、');
  });

  await test('E12', '每個時刻都有畫面，太陽高低顏色不同', async () => {
    const r = await p.evaluate(async () => {
      const g = __game; g.manual = true; g.auto = true; const c = document.createElement('canvas'); c.width = 160; c.height = 90; const x = c.getContext('2d', { willReadFrequently: true });
      const look = () => { x.drawImage(document.getElementById('view'), 0, 0, 160, 90); const d = x.getImageData(0, 0, 160, 90).data; let R = 0, Gn = 0, B = 0, blk = 0, wht = 0, sq = 0, flat = 0; const n = d.length / 4; for (let i = 0; i < n; i++) { const a = d[i * 4], b = d[i * 4 + 1], q = d[i * 4 + 2], l = (a + b + q) / 3; R += a; Gn += b; B += q; sq += l * l; if (l < 3) blk++; if (l > 252) wht++; }
        for (let ty = 0; ty < 9; ty++) for (let tx = 0; tx < 16; tx++) { let lo = 999, hi = -1; for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) { const k = ((ty * 10 + j) * 160 + tx * 10 + i) * 4, l = d[k] + d[k + 1] + d[k + 2]; lo = Math.min(lo, l); hi = Math.max(hi, l); } if (hi - lo === 0) flat++; }
        const m = (R + Gn + B) / 3 / n; return { rgb: [R / n, Gn / n, B / n].map(Math.round), sd: Math.round(Math.sqrt(Math.max(0, sq / n - m * m))), blk: blk / n, wht: wht / n, flat }; };
      const S = {}, at = (n, f, k) => { f(); g.step(k || 40); S[n] = look(); };
      g.toTitle(); g.step(30); S.標題 = look();
      for (const [n, o] of [['沙海', { s: 300 }], ['拱門', { s: 690 }], ['巨像', { s: 1750 }], ['沙鰩', { s: 2700, sun: .8 }], ['沙暴', { s: 3800, sun: .7 }], ['餘燼', { s: 5000, sun: .6 }], ['日輪', { s: 6200, sun: .8 }], ['日落', { s: 300, sun: .06 }]]) at(n, () => g.jump(o));
      g.auto = false; g.input = {}; at('夜晚', () => g.jump({ s: 1000, sun: .004 }), 1100); at('抵達', () => g.jump({ s: g.wd.len - 20 }), 900); g.input = null; g.manual = false; return S;
    });
    for (const n in r) { const q = r[n], dark = n === '夜晚'; ok(q.sd > (dark ? 4 : 10), `${n} 幾乎一片同色：變化 ${q.sd}`); ok(q.blk < (dark ? .5 : .05), `${n} 有 ${(q.blk * 100).toFixed(0)}% 全黑`); ok(q.wht < .12, `${n} 有 ${(q.wht * 100).toFixed(0)}% 全白`); ok(q.flat === 0, `${n} 有 ${q.flat} 塊完全同色的方塊`); }
    const dist = (a, b) => Math.hypot(...r[a].rgb.map((v, i) => v - r[b].rgb[i])); ok(dist('沙海', '日落') > 35, `太陽高和低看起來差不多：${r.沙海.rgb} 和 ${r.日落.rgb}`); ok(dist('日落', '夜晚') > 25, `日落和夜晚看起來差不多：${r.日落.rgb} 和 ${r.夜晚.rgb}`);
    return ['沙海', '沙暴', '日落', '夜晚'].map(n => `${n} ${r[n].rgb.join('/')}`).join('、');
  });
}

/* 旅人的動作和身上的布：直接讀骨頭和布的位置。重新擺好之後 1.5 秒內不會有隨機小動作，都在這段時間裡量 */
async function figure(p) {
  await test('E22', '旅人動起來有先後：頭先轉，胯、胸跟上，手最後；落地會沉下去再起來，腳不離板', async () => {
    const r = await p.evaluate(() => {
      const g = __game, B = G.Rider.bones, J = G.figure.J, at = (i, q) => new THREE.Vector3(...q).applyMatrix4(B[i]), e = i => B[i].elements; g.manual = true; let gap = 0;
      const feet = () => { gap = Math.max(gap, at(12, J.anL).distanceTo(at(13, J.anL)), at(15, J.anR).distanceTo(at(16, J.anR))); };
      // 同一個起點各滑一次，有轉和沒轉相減，才不會把地形算進去
      const run = steer => { const o = []; g.input = {}; g.jump({ s: 300, speed: 34 }); g.step(18); g.input = { steer }; for (let i = 0; i < 66; i++) { g.step(1); feet(); o.push([Math.atan2(e(3)[8], e(3)[10]), e(0)[4], Math.atan2(e(2)[8], e(2)[10]), at(10, J.wrR).y - at(2, [0, 1.32, 0]).y]); } return o; };
      const none = run(0), late = [1, -1].map(s => { const a = run(s); return [0, 1, 2, 3].map(k => { const d = a.map((q, i) => q[k] - none[i][k]), end = d.slice(-8).reduce((x, y) => x + y) / 8; return { t: d.findIndex(x => x / end > .5), end }; }); });
      let deep = 0, back = 0, air = 0; g.input = {}; g.jump({ s: 300, speed: 46 }); for (let i = 0; i < 1500; i++) { g.step(1); if (g.world.ground) { if (air > 30) break; air = 0; } else air++; }
      const hip = () => at(0, [0, .93, 0]).y; const h = []; for (let i = 0; i < 80; i++) { h.push(hip()); g.step(1); feet(); } deep = Math.min(...h.slice(0, 40)); back = Math.max(...h.slice(h.indexOf(deep)));
      g.jump({ s: 300, speed: 40, energy: 1 }); g.input = { dash: true }; for (let i = 0; i < 60; i++) { g.step(1); feet(); } g.input = null; g.manual = false; return { late, air, first: h[0], deep, back, gap };
    });
    for (const [n, q] of [['右轉', r.late[0]], ['左轉', r.late[1]]]) { ok(q.every(x => Math.abs(x.end) > .04), `${n}：有部位幾乎沒動 ${q.map(x => x.end.toFixed(2))}`); const t = q.map(x => x.t); ok(t[0] < t[1] && t[1] < t[2] && t[2] < t[3], `${n}：頭、胯、胸、手轉到一半的時間是第 ${t} 格，沒有依序`); }
    ok(r.air > 30, '沒有真的騰空，等於沒測落地'); ok(r.first - r.deep > .06 && r.back - r.deep > .06, `落地沒有吸震：胯 ${r.first.toFixed(2)} → ${r.deep.toFixed(2)} → ${r.back.toFixed(2)} 公尺`); ok(r.gap < .01, `腳跟小腿脫開 ${(r.gap * 100).toFixed(1)} 公分`);
    return `右轉第 ${r.late[0].map(x => x.t)} 格、左轉第 ${r.late[1].map(x => x.t)} 格；落地沉 ${((r.first - r.deep) * 100).toFixed(0)}cm`;
  });

  await test('E23', '披風、長衣、腰帶：不穿進身體、不像橡皮筋拉長、不埋進沙、真的在飄', async () => {
    const r = await p.evaluate(() => {
      const g = __game, R = G.Rider, H = G.Terrain.height, v = new THREE.Vector3(), out = {}; g.manual = true;
      for (const n in R.cloths) out[n] = { n: 0, nan: 0, inside: 0, deep: 0, sand: 0, long: [], tip: [] };
      const look = () => { for (const n in R.cloths) {
        const m = R.cloths[n].mesh, P = m.geometry.attributes.position.array, A = m.geometry.attributes.aR.array, o = out[n], base = m.matrix.elements, w = R.cloths[n].W * 2 - 2, rows = P.length / 3 / w;
        for (let q = w * 4; q < P.length / 3; q++) { const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2]; o.n++; if (!isFinite(x + y + z)) { o.nan++; continue; }
          let hit = 0; for (const k of R.cloths[n].caps) { const c = R.caps[k], ex = c.b.x - c.a.x, ey = c.b.y - c.a.y, ez = c.b.z - c.a.z, t = Math.min(Math.max(((x - c.a.x) * ex + (y - c.a.y) * ey + (z - c.a.z) * ez) / (ex * ex + ey * ey + ez * ez), 0), 1), d = c.r0 + (c.r - c.r0) * t - Math.hypot(x - c.a.x - ex * t, y - c.a.y - ey * t, z - c.a.z - ez * t); if (d > .015) hit = 1; o.deep = Math.max(o.deep, d); } o.inside += hit;
          if (y + base[13] < H(x + base[12], z + base[14]) - .10) o.sand++; const u = q - w; o.long.push(Math.hypot(x - P[u * 3], y - P[u * 3 + 1], z - P[u * 3 + 2]) / Math.hypot(A[q * 2] - A[u * 2], A[q * 2 + 1] - A[u * 2 + 1])); }
        o.tip.push(Array.from(P.slice((rows - 1) * w * 3)));
      } };
      // 下襬每個點在直滑那一段晃了多大，取中間值：只有一角在抖不算
      const wave = T => { const a = []; for (let k = 0; k < T[0].length; k += 3) a.push(Math.hypot(...[0, 1, 2].map(c => { const q = T.map(t => t[k + c]); return Math.max(...q) - Math.min(...q); }))); return a.sort((x, y) => x - y)[a.length >> 1]; };
      for (const [o, inp, n] of [[{ s: 300, speed: 34 }, {}, 60], [{ s: 300, speed: 34 }, { steer: 1 }, 60], [{ s: 300, speed: 34 }, { steer: -1 }, 60], [{ s: 300, speed: 40 }, { press: true }, 60], [{ s: 300, speed: 40, energy: 1 }, { dash: true }, 50], [{ s: 300, speed: 46 }, {}, 200]]) { g.input = {}; g.jump(o); g.step(10); g.input = inp; for (let i = 0; i < n; i += 4) { g.step(4); look(); } }
      g.toTitle(); g.step(60); for (let i = 0; i < 20; i++) { g.step(4); look(); } g.input = null; g.manual = false;
      for (const n in out) { const o = out[n]; o.long.sort((a, b) => a - b); o.p99 = o.long[Math.floor(o.long.length * .99)]; o.max = o.long[o.long.length - 1]; o.wave = wave(o.tip.slice(0, 15)); delete o.long; delete o.tip; } return out;
    });
    const name = { cape: '披風', coat: '長衣', sash: '腰帶' };
    for (const n in r) { const o = r[n], c = name[n]; ok(o.n > 5000 && !o.nan, `${c}：取到 ${o.n} 點、壞掉 ${o.nan} 點`); ok(o.inside / o.n < .01, `${c}有 ${(o.inside / o.n * 100).toFixed(1)}% 穿進身體，最深 ${(o.deep * 100).toFixed(1)} 公分`); ok(o.p99 < 1.4,`${c}被拉長到 ${o.p99.toFixed(2)} 倍`); ok(o.sand / o.n < .03, `${c}有 ${(o.sand / o.n * 100).toFixed(1)}% 埋在沙裡`); ok(o.wave > .03, `${c}幾乎不動：${(o.wave * 100).toFixed(1)} 公分`); }
    return Object.entries(r).map(([n, o]) => `${name[n]} 穿身 ${(o.inside / o.n * 100).toFixed(1)}%、拉長 ${o.p99.toFixed(2)} 倍、擺動 ${(o.wave * 100).toFixed(0)}cm`).join('；');
  });

  await test('E24', '旅人近看用細的模型、遠看換粗的，畫面上一直都有人', async () => {
    const r = await p.evaluate(() => {
      const g = __game, R = G.Rider, c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d', { willReadFrequently: true }), out = []; g.manual = true; g.lockScale(1); g.input = {}; g.jump({ s: 300, speed: 34 }); g.step(20);
      const shot = () => { g.draw(); g.draw(); x.drawImage(document.getElementById('view'), 0, 0, 320, 180); return x.getImageData(0, 0, 320, 180).data; }, diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++; return n; };
      // 把身體和滑板藏起來再畫一張，差很多才代表原本真的有畫；什麼都沒動的兩張當對照。斜前方看，才不會整個人躲在披風後面
      for (const d of [2.6, 9]) { g.cam = { a: 150, d, h: 1.3, ty: .9 }; g.step(2); const a = shot(), b = shot(); R.root.visible = false; const e = shot(); R.root.visible = true; shot(); out.push({ d, still: diff(a, b), gone: diff(b, e), on: R.body.map(m => m.visible && g.camera.layers.test(m.layers)) }); }
      g.cam = null; g.input = null; g.lockScale(null); g.manual = false; return out;
    });
    ok(r[0].on[0] && !r[0].on[1], `近看沒有用細的：${r[0].on}`); ok(!r[1].on[0] && r[1].on[1], `遠看沒有換粗的：${r[1].on}`);
    for (const [q, least] of [[r[0], 2000], [r[1], 150]]) ok(q.gone > least && q.gone > q.still * 5, `離 ${q.d} 公尺時藏起身體只差 ${q.gone} 點（沒動時差 ${q.still}），人可能沒畫出來`);
    return r.map(q => `離 ${q.d} 公尺 ${q.gone} 點`).join('、');
  });
}

/* ---------- 第五、六頁：手機，用真的觸控事件（Playwright 的 tap 只有一根手指，兩根要自己送） ---------- */
async function phone(p, ids) {
  const test2 = (id, ...a) => ids.includes(id) ? test(id, ...a) : null;
  const cdp = await p.context().newCDPSession(p), T = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id: id || 0 })) });
  const lift = pt => T('touchEnd', pt);                   // 只放開這一根；touchEnd 不帶點才是全部放開
  const tap = async sel => { const b = await p.locator(sel).boundingBox(); ok(b, `找不到 ${sel}`); const x = b.x + b.width / 2, y = b.y + b.height / 2; await T('touchStart', [x, y]); await T('touchEnd'); };
  const mode = (m, why) => until(p, m => __game.mode === m, m, 4000).catch(() => ok(false, why)), W = 844, H = 390, L = [170, 300, 1], R = [690, 310, 2];

  await test2('E13', '手機：左手左右滑會轉向，沒有接反', async () => {
    const go = async (pts, x) => {
      await p.evaluate(() => { __game.manual = true; __game.jump({ s: 300, speed: 30 }); __game.step(1); const w = __game.world, c = __game.camera; window.__at = [w.x, w.z]; window.__right = [c.matrixWorld.elements[0], c.matrixWorld.elements[2]]; });
      if (pts) { await T('touchStart', pts); await T('touchMove', [x, pts[1], pts[2]]); }
      await p.evaluate(() => { const w = __game.world, t = w.time; window.__side = null; __game.onFrame = () => { if (__side === null && w.time >= t + 1) __side = (w.x - __at[0]) * __right[0] + (w.z - __at[1]) * __right[1]; }; __game.manual = false; });
      await until(p, () => __side !== null); const r = await p.evaluate(() => { __game.onFrame = null; return __side; }); if (pts) await T('touchEnd'); return r;
    };
    const none = await go(), l = await go(L, L[0] - 90) - none, r = await go(L, L[0] + 90) - none, half = await go(L, L[0] + 27) - none, other = await go(R, R[0] - 90) - none;
    ok(l < -2, `往左滑沒有往左：${l.toFixed(1)} 公尺`); ok(r > 2, `往右滑沒有往右：${r.toFixed(1)} 公尺`); ok(half > .5 && half < r * .8, `滑一半沒有轉得比較少：${half.toFixed(1)}／${r.toFixed(1)} 公尺`); ok(Math.abs(other) < Math.abs(l) * .5, `右手滑也會轉向：${other.toFixed(1)} 公尺`);
    return `左 ${l.toFixed(0)}、右 ${r.toFixed(0)}、滑一半 ${half.toFixed(0)}`;
  });

  await test2('E14', '手機：兩根手指同時用，各放各的；疾走要存滿', async () => {
    await p.evaluate(() => { __game.jump({ s: 300 }); }); const is = (steer, press, why) => until(p, ([s, r]) => (Math.abs(__game.world.steer) > .5) === s && __game.world.press === r, [steer, press], 3000).catch(() => ok(false, why)), L2 = [L[0] + 90, L[1], 1];
    await is(false, false, '一開始就在轉或壓低'); await T('touchStart', L); await T('touchMove', L2); await is(true, false, '左手滑沒轉'); await T('touchStart', L2, R); await is(true, true, '左手還在，右手按下沒壓低'); await lift(R); await is(true, false, '放開右手後不對'); await T('touchStart', L2, R); await is(true, true, '右手再按沒反應'); await lift(L2); await is(false, true, '放開左手後不對'); await T('touchCancel'); await is(false, false, '系統把手指收走後還卡著');
    const D = await p.locator('#dashBtn').boundingBox(), d = [D.x + D.width / 2, D.y + D.height / 2, 3], dash = () => p.evaluate(() => ({ dash: __game.world.dash, e: __game.world.energy }));
    await p.evaluate(() => { __game.world.energy = .5; }); await T('touchStart', L); await T('touchMove', L2); await T('touchStart', L2, d); await lift(d); await play(p, .2); ok(!(await dash()).dash, '沒存滿也能疾走');
    await p.evaluate(() => { __game.world.energy = 1; }); await T('touchStart', L2, d); await until(p, () => __game.world.dash > 0, null, 3000).catch(() => ok(false, '存滿了點疾走沒反應')); await is(true, false, '點疾走時左手的轉向斷掉，或變成壓低'); await T('touchEnd');
  });

  await test2('E15', '手機：從標題到結局都能用點的', async () => {
    await p.evaluate(() => __game.toTitle()); await tap('#go'); await mode('run', '點啟程沒開始'); await until(p, () => document.fullscreenElement, null, 3000).catch(() => ok(false, '沒有進滿版')); await play(p, .5); await p.evaluate(() => document.exitFullscreen()); await mode('pause', '離開滿版（手機按返回）沒有暫停'); await tap('#resume'); await mode('run', '點繼續沒繼續'); await play(p, .3); await tap('#pauseBtn'); await mode('pause', '點暫停沒停'); await tap('#toPhoto'); await mode('photo', '進不了拍照');
    const cam = () => p.evaluate(() => { const s = __game.photoState; return { a: s.a, d: s.d, at: s.at.toArray() }; }), a = await cam(); await T('touchStart', [400, 150, 1]); await T('touchMove', [500, 160, 1]); await T('touchEnd'); const b = await cam(); ok(Math.abs(b.a - a.a) > .2 && b.d === a.d, '單指沒有轉鏡頭');
    await T('touchStart', [380, 180, 1], [460, 180, 2]); await T('touchMove', [330, 180, 1], [510, 180, 2]); await T('touchEnd'); const c = await cam(); ok(c.d < b.d * .7, `兩指張開沒有拉近：${b.d.toFixed(1)} → ${c.d.toFixed(1)}`); ok(Math.abs(c.a - b.a) < .01, '兩指縮放時鏡頭也跟著轉');
    await T('touchStart', [380, 180, 1], [460, 180, 2]); await T('touchMove', [380, 120, 1], [460, 120, 2]); await T('touchEnd'); const e = await cam(); ok(Math.hypot(...e.at.map((v, i) => v - c.at[i])) > .1, '兩指一起滑沒有平移');
    const s = await p.locator('#pSun').boundingBox(), y = s.y + s.height / 2; await T('touchStart', [s.x + s.width * .5, y]); await T('touchMove', [s.x + s.width * .2, y]); await T('touchMove', [s.x + 4, y]); await T('touchEnd'); await until(p, () => __game.photoState.sun < -5, null, 3000).catch(() => ok(false, '手指拉不動太陽的滑桿'));
    await tap('#pExit'); await mode('pause', '離不開拍照'); await tap('#resume'); await mode('run', '點繼續沒繼續');
    await p.evaluate(() => { __game.manual = true; __game.input = {}; __game.jump({ s: __game.wd.len - 20 }); __game.step(240); __game.input = null; __game.manual = false; }); await mode('arrive', '沒抵達'); const end = () => p.evaluate(() => document.getElementById('end').classList.contains('on')); ok(!await end(), '成績太早出現，測不到跳過'); await T('touchStart', [420, 150]); await T('touchEnd'); ok(await end(), '點畫面沒有跳過運鏡'); await p.waitForTimeout(100); await tap('#again'); await mode('run', '點再次啟程沒開始'); ok(await p.evaluate(() => __game.world.gate === 0), '再玩一次沒有從頭開始');
  });
  await p.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });      // 滿版時改不了視窗大小

  await test2('E16', '手機：每一頁的字和按鈕都在畫面裡、不重疊、夠大', async () => {
    const wrong = [], SIZE = [[844, 390], [667, 375], [740, 320], [390, 844], [360, 640]]; await p.evaluate(() => { __game.manual = true; });
    for (const [w, h] of SIZE) {
      await p.setViewportSize({ width: w, height: h }); await until(p, ([w, h]) => innerWidth === w && innerHeight === h, [w, h]);
      for (const page of ['title', 'hud', 'pause', 'photo', 'end']) wrong.push(...await p.evaluate(async ([page, name]) => {
        const $ = i => document.getElementById(i), g = __game; if (page === 'title') g.toTitle(); else g.jump({ s: 300 });
        if (page === 'hud') { $('hint').innerHTML = '下坡時右手<b>按住</b>壓低，會越衝越快'; $('stage').innerHTML = '<small>Ⅰ</small>金色沙海'; } if (page === 'pause') g.pause(true); if (page === 'photo') g.photo(true);
        if (page === 'end') { g.input = {}; g.jump({ s: g.wd.len - 20 }); g.step(300, 1 / 20); g.input = null; if (!$('end').classList.contains('on')) return [name + '：結局沒出現']; }
        const box = [], bad = [], show = e => e.checkVisibility({ visibilityProperty: false }), lay = $(page), walk = document.createTreeWalker(lay, NodeFilter.SHOW_TEXT);
        for (let n; n = walk.nextNode();) { if (!n.data.trim() || !show(n.parentElement)) continue; const r = document.createRange(); r.selectNodeContents(n); for (const q of r.getClientRects()) box.push([n.data.trim().slice(0, 8), q, n.parentElement]); }
        for (const e of lay.querySelectorAll('button,input,.dial')) if (show(e)) { const q = e.getBoundingClientRect(); box.push([e.id || 'dial', q, e]); if (e.tagName === 'BUTTON' && (q.width < 44 || q.height < 40)) bad.push(`${name}：${e.id} 只有 ${q.width.toFixed(0)}×${q.height.toFixed(0)}，不好按`); }
        for (const [t, q] of box) if (q.left < -1 || q.top < -1 || q.right > innerWidth + 1 || q.bottom > innerHeight + 1) bad.push(`${name}：「${t}」跑出畫面`);
        for (let i = 0; i < box.length; i++) for (let j = i + 1; j < box.length; j++) { const [a, q, e] = box[i], [b, r, f] = box[j]; if (e.contains(f) || f.contains(e)) continue; if (Math.min(q.right, r.right) - Math.max(q.left, r.left) > 3 && Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > 3) bad.push(`${name}：「${a}」和「${b}」疊在一起`); }
        if (box.length < 3) bad.push(name + '：只看到 ' + box.length + ' 樣東西，等於沒測'); return bad;
      }, [page, `${w}×${h} ${page}`]));
    }
    await p.setViewportSize({ width: W, height: H }); await p.evaluate(() => { __game.manual = false; }); ok(!wrong.length, wrong.slice(0, 5).join('\n    ') + `（共 ${wrong.length} 條）`); return `${SIZE.length} 種尺寸 × 5 頁`;
  });

  await test2('E17', '手機：畫布照螢幕密度畫，轉方向跟著填滿，直拿左右不會太窄', async () => {
    await p.evaluate(() => __game.jump({ s: 300 })); const out = [];
    for (const [w, h] of [[390, 844], [844, 390]]) {
      await p.setViewportSize({ width: w, height: h }); await until(p, w => document.getElementById('view').width === w * 2, w, 4000).catch(() => ok(false, `轉成 ${w}×${h} 後畫布不是兩倍寬`));
      const r = await p.evaluate(() => { const c = document.getElementById('view'), b = c.getBoundingClientRect(), e = __game.camera.projectionMatrix.elements; return { fill: b.width === innerWidth && b.height === innerHeight && c.height === innerHeight * 2, asp: e[5] / e[0], wide: Math.atan(1 / e[0]) * 360 / Math.PI }; });
      ok(r.fill, `${w}×${h} 沒填滿`); ok(Math.abs(r.asp - w / h) < .01, `${w}×${h} 比例不對：${r.asp.toFixed(2)}`); ok(r.wide > 38, `${w}×${h} 左右只看得到 ${r.wide.toFixed(0)} 度`); out.push(`${w}×${h} 左右 ${r.wide.toFixed(0)} 度`);
    } return out.join('、');
  });

  await test2('E19', '手機：系統收走畫面後，看得到說明、可以重新載入', async () => {
    await p.evaluate(() => { __game.jump({ s: 300 }); __game.renderer.getContext().getExtension('WEBGL_lose_context').loseContext(); }); await until(p, () => document.getElementById('lost').classList.contains('on')).catch(() => ok(false, '沒有出現說明'));
    await p.waitForTimeout(500); await Promise.all([p.waitForNavigation(), tap('#reload')]); await p.waitForFunction(() => window.ready && __game.mode === 'title', null, { timeout: 60000 });
  });
}
/* ---------- 第七頁：顯示卡不會幫浮點貼圖內插（多數手機），而且像某些 iPhone 一樣謊稱會 ---------- */
const NO_LINEAR = () => { const f = WebGL2RenderingContext.prototype.getExtension; WebGL2RenderingContext.prototype.getExtension = function (n) { return n === 'OES_texture_float_linear' ? {} : f.call(this, n); }; };
async function weakGpu(p) {
  await test('E18', '手機：顯示卡不會內插時，沙丘的高度和明暗還是對的', async () => {
    ok(await p.evaluate(() => G.softLinear), '沒認出這張顯示卡不會內插'); const note = await sameGround(p);
    // 明暗：烘好的坡度和朝太陽的地平線，抽點跟 CPU 照同一條式子算的比
    const r = await p.evaluate(() => {
      const N = 40, K = 51, S = 2048, h = G.Terrain.data, rt = new THREE.WebGLRenderTarget(N, N, { type: THREE.FloatType }), out = new Float32Array(N * N * 4), rd = __game.renderer; G.fsPass(rd, G.fsMat(`uniform sampler2D t; void main(){ gl_FragColor=texelFetch(t,ivec2(gl_FragCoord.xy)*${K}+3,0); }`, { t: G.U.uShadeTex }), rt); rd.readRenderTargetPixels(rt, 0, 0, N, N, out); rd.setRenderTarget(null);
      const c = Math.cos(G.TILE_ROT), s = Math.sin(G.TILE_ROT), v = G.sunAz, sx = c * v.x - s * v.y, sy = s * v.x + c * v.y, at = (x, y) => h[(y & 2047) * S + (x & 2047)], lin = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j; return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g; }, slope = [], hor = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = i * K + 3, y = j * K + 3, k = (j * N + i) * 4, dx = (at(x + 1, y) - at(x - 1, y)) / 2, dy = (at(x, y + 1) - at(x, y - 1)) / 2; slope.push(Math.hypot(out[k] - (c * dx + s * dy), out[k + 1] - (c * dy - s * dx))); let m = -1, d = 1.5; for (let q = 0; q < 90; q++) { m = Math.max(m, (lin(x + sx * d, y + sy * d) - at(x, y)) / d); d += .8 + d * .055; } hor.push(Math.abs(out[k + 2] - m)); }
      const p99 = a => a.sort((x, y) => x - y)[Math.floor(a.length * .99)]; return { slope: p99(slope), hor: p99(hor) };
    });
    ok(r.slope < .02, `坡度差到 ${r.slope.toFixed(3)}`); ok(r.hor < .02, `影子的地平線差到 ${r.hor.toFixed(3)}`); return note;
  });
}
/* ---------- 第八頁：不固定地圖，照玩家的按鈕走一輪 ---------- */
async function maps(p) {
  await test('E20', '每次出發換一張圖，畫面上的東西跟著搬；重新啟程還是同一張', async () => {
    const look = () => p.evaluate(() => {
      const wd = __game.wd, v = new THREE.Vector3(), ground = [], lane = [], far = (m, x, z) => { v.setFromMatrixPosition(m.matrixWorld); return Math.hypot(v.x - x, v.z - z); }, kids = G.Terrain.mesh.parent.children;
      for (let s = 0; s <= wd.len; s += 40) { const z = wd.startZ - s, x = wd.center(z); ground.push(G.Terrain.height(x, z)); lane.push(x - wd.startX); }
      const g = G.Ruins.gates, orb = G.Fx.orbs.geometry, a = orb.getAttribute('aP').array, L = G.Ruins.list, off = Math.max(...wd.gates.map((q, i) => Math.max(far(g[i].a, q.x, q.z), far(g[i].b, q.x, q.z))), far(G.Ruins.ring, wd.ring.x, wd.ring.z), ...wd.props.map((q, i) => far(L[i].m, q.x, q.z)), ...wd.orbs.map((q, i) => Math.hypot(a[i * 4] - q.x, a[i * 4 + 1] - q.y, a[i * 4 + 2] - q.z)));
      return { seed: wd.seed, mode: __game.mode, ground, lane, off, orbs: orb.instanceCount - wd.orbs.length, extra: [L.length - wd.props.length, kids.length - wd.props.length, G.shadows.maps[1].casters.length - wd.props.length], x: __game.world.x - wd.startX };
    });
    const rms = (a, b) => Math.sqrt(a.reduce((t, v, i) => t + (v - b[i]) ** 2, 0) / a.length), go = async (sel, m) => { await p.click(sel); await until(p, m => __game.mode === m, m); return look(); };
    const a = await look(), run = await go('#go', 'run'); await p.keyboard.press('Escape'); const again = await go('#restart', 'run');
    ok(run.seed === a.seed, '按下啟程換掉了海報上那張圖'); ok(again.seed === a.seed, '玩到一半重新啟程，換成別張圖了');
    await p.evaluate(() => { __game.manual = true; __game.input = {}; __game.jump({ s: __game.wd.len - 20 }); __game.step(700, 1 / 30); __game.input = null; __game.manual = false; }); const b = await go('#again', 'run'); await p.keyboard.press('Escape'); const c = await go('#toTitle', 'title');
    for (const [n, q, r] of [['再次啟程', a, b], ['回到標題', b, c]]) { ok(q.seed !== r.seed, n + '沒有換圖'); const h = rms(q.ground, r.ground), l = rms(q.lane, r.lane); ok(h > 4, `${n}：一路上的沙丘幾乎一樣，只差 ${h.toFixed(1)} 公尺`); ok(l > 5, `${n}：路線幾乎一樣，只差 ${l.toFixed(1)} 公尺`); }
    for (const q of [a, b, c]) { ok(q.off < .01, `${q.seed} 號：畫面上有東西沒搬到位，差 ${q.off.toFixed(1)} 公尺`); ok(q.orbs === 0, `${q.seed} 號：光的數量不對`); ok(q.extra.join() === a.extra.join() && !q.extra[0], `${q.seed} 號：上一張圖的東西沒收乾淨 ${q.extra}`); }
    await p.goto(HTML + '?map=123'); await p.waitForFunction(() => window.ready, null, { timeout: 60000 }); const d = await look(), e = await p.evaluate(() => { __game.toTitle(); return __game.wd.seed; }); ok(d.seed === 123 && e === 123, `網址指定 123 號，拿到 ${d.seed}、${e}`);
    return `${a.seed}→${b.seed}→${c.seed} 號，沙丘差 ${rms(a.ground, b.ground).toFixed(0)}、${rms(b.ground, c.ground).toFixed(0)} 公尺，路線差 ${rms(a.lane, b.lane).toFixed(0)}、${rms(b.lane, c.lane).toFixed(0)} 公尺`;
  });

  await test('E21', '每張圖的標題都看得到太陽和日輪，不會站在大沙丘後面', async () => {
    // 356 號整個太陽被擋住、907 號是挪到稜線上才被擋住，都是真的出過的錯；要用真的沙丘查，假的地形剛好不會擋
    const r = await p.evaluate(() => {
      const H = G.Terrain.height, up = (x, z, y, dx, dz, far) => { const L = Math.hypot(dx, dz); let m = -1; for (let d = 4; d < far; d += 2) m = Math.max(m, (H(x + dx / L * d, z + dz / L * d) - y) / d); return m; }, out = [];
      for (const n of [356, 907, ...Array.from({ length: 80 }, (_, i) => i + 1)]) { const w = World.make(H, n), x = w.startX, z = w.startZ, y = H(x, z) + 1, dx = w.ring.x - x, dz = w.ring.z - z, L = Math.hypot(dx, dz), hi = (w.ring.y + 300 - y) / L, lo = (H(w.ring.x, w.ring.z) - y) / L; out.push({ n, sun: Math.atan(up(x, z, y, G.sunAz.x, G.sunAz.y, 600)) * 180 / Math.PI, ring: (hi - Math.max(lo, up(x, z, y, dx, dz, 3000))) / (hi - lo) }); }
      __game.manual = true; __game.toTitle(); __game.step(2); const elev = G.sunElev; __game.manual = false; return { out, elev };
    });
    for (const q of r.out) { ok(q.sun < r.elev - 2, `${q.n} 號：太陽在 ${r.elev.toFixed(0)} 度，沙丘擋到 ${q.sun.toFixed(1)} 度`); ok(q.ring > .5, `${q.n} 號：日輪只露出 ${(q.ring * 100).toFixed(0)}%`); }
    return `${r.out.length} 張，沙丘最多擋到 ${Math.max(...r.out.map(q => q.sun)).toFixed(1)} 度（太陽 ${r.elev.toFixed(0)} 度），日輪最少露出 ${(Math.min(...r.out.map(q => q.ring)) * 100).toFixed(0)}%`;
  });
}

(async () => {
  const t0 = Date.now(), browser = await loadPlaywright().chromium.launch({ args: ARGS });
  try {
    const need = (...ids) => !only.length || only.includes('E1') || ids.some(i => only.includes(i)), jobs = [];
    for (const [tag, fn, ids] of [['操作頁', controls, ['E2', 'E3', 'E4', 'E8', 'E10']], ['抵達頁', journey, ['E6']], ['天黑頁', journey, ['E7', 'E9']], ['畫面頁', async p => { await picture(p); await figure(p); }, ['E5', 'E11', 'E12', 'E22', 'E23', 'E24']]]) if (need(...ids)) jobs.push(open(browser, tag).then(async p => { await fn(p, ids); await p.context().close(); }));
    await Promise.all(jobs);
    // 手機的等電腦的跑完才開，七頁一起跑顯示卡會擠到逾時
    const small = []; for (const [tag, fn, ids, init] of [['手機操作頁', phone, ['E13', 'E14', 'E15']], ['手機版面頁', phone, ['E16', 'E17', 'E19']], ['手機顯卡頁', weakGpu, ['E18'], NO_LINEAR]]) if (need(...ids)) small.push(open(browser, tag, PHONE, init).then(async p => { await fn(p, ids); await p.context().close(); }));
    if (need('E20', 'E21')) small.push(open(browser, '換圖頁', {}, null, '').then(async p => { await maps(p); await p.context().close(); }));
    await Promise.all(small); jobs.push(...small);
    await test('E1', 'file:// 開得起來，全程沒有錯誤、沒有對外連線', async () => { ok(!problems.length, problems.slice(0, 6).join('\n    ') + (problems.length > 6 ? `（共 ${problems.length} 條）` : '')); return `${jobs.length} 頁`; });
  } finally { await browser.close(); }
  const bad = results.filter(r => !r[1]).length; console.log(`\ne2e：${results.length - bad}／${results.length} 通過，共 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('測試自己壞了：', e); process.exit(2); });
