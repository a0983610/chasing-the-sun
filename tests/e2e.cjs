// e2e 測試（E1～E12）：Playwright 用 file:// 開 index.html，按真的鍵盤滑鼠。跑法：node tests/e2e.cjs [E3 E9 …]
// 全部通過 exit 0、有失敗 exit 1、測試自己壞掉 exit 2。案例說明見 e2e測試.md
// 分四頁同時跑；速度不在這裡量（那是 perf.cjs，要單獨跑）
'use strict';
const path = require('path'), fs = require('fs');
const HTML = 'file:///' + (process.env.GAME || path.join(__dirname, '../index.html')).replace(/\\/g, '/');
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
async function open(browser, tag) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true })).newPage();
  page.on('pageerror', e => problems.push(`${tag} 錯誤：${e.message}`));
  page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /THREE|WebGL|shader/i.test(m.text()))) problems.push(`${tag} 主控台：${m.text().slice(0, 300)}`); });
  page.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) problems.push(`${tag} 對外連線：${r.url()}`); });
  await page.goto(HTML); await page.waitForFunction(() => window.ready, null, { timeout: 60000 }); return page;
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
async function picture(p) {
  await test('E5', '畫面上的沙面跟物理用的一樣高，人踩在沙上', async () => {
    // 從深度圖還原每個像素在世界的位置，跟規則用的高度比；只留沙地，其他東西先藏起來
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
  });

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

(async () => {
  const t0 = Date.now(), browser = await loadPlaywright().chromium.launch({ args: ARGS });
  try {
    const need = (...ids) => !only.length || only.includes('E1') || ids.some(i => only.includes(i)), jobs = [];
    for (const [tag, fn, ids] of [['操作頁', controls, ['E2', 'E3', 'E4', 'E8', 'E10']], ['抵達頁', journey, ['E6']], ['天黑頁', journey, ['E7', 'E9']], ['畫面頁', picture, ['E5', 'E11', 'E12']]]) if (need(...ids)) jobs.push(open(browser, tag).then(async p => { await fn(p, ids); await p.context().close(); }));
    await Promise.all(jobs);
    await test('E1', 'file:// 開得起來，全程沒有錯誤、沒有對外連線', async () => { ok(!problems.length, problems.slice(0, 6).join('\n    ') + (problems.length > 6 ? `（共 ${problems.length} 條）` : '')); return `${jobs.length} 頁`; });
  } finally { await browser.close(); }
  const bad = results.filter(r => !r[1]).length; console.log(`\ne2e：${results.length - bad}／${results.length} 通過，共 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('測試自己壞了：', e); process.exit(2); });
