// 效能測試（P1～P6）：真顯卡、1920×1080。跑法：node tests/perf.cjs
// 一定要單獨跑，跑的時候電腦不要做別的事（編譯、掃毒都會讓數字變差，見 開發筆記 D015）。exit 0 通過、1 沒過、2 測試自己壞掉
'use strict';
const path = require('path');
const HTML = 'file:///' + path.join(__dirname, '../index.html').replace(/\\/g, '/') + '?map=7';      // 固定同一張圖，前後兩次才能比
function loadPlaywright() {
  const a = process.env.APPDATA || '', tried = [];
  for (const t of ['playwright', path.join(a, 'npm/node_modules/@playwright/mcp/node_modules/playwright'), path.join(a, 'npm/node_modules/@playwright/cli/node_modules/playwright'), path.join(a, 'npm/node_modules/playwright')]) { try { return require(t); } catch (e) { tried.push(t); } }
  console.error('找不到 Playwright，找過：\n  ' + tried.join('\n  ')); process.exit(2);
}
const FPS = 55, BOOT = 6000, HITCH = 100;                // 及格線：平均至少幾 fps、開場最多幾毫秒、按下啟程最久那格幾毫秒
const SEG = [['標題', '__game.toTitle()'], ['沙海', '__game.jump({s:300})'], ['巨像列柱', '__game.jump({s:1750})'], ['沙鰩', '__game.jump({s:2700,sun:.8})'], ['沙暴', '__game.jump({s:3700,sun:.7})'], ['日落', '__game.jump({s:5000,sun:.6})'], ['日輪', '__game.jump({s:5900,sun:.6})']];
let bad = 0; const say = (id, good, t) => { if (!good) bad++; console.log(`${good ? '✔' : '✘'} ${id} ${t}`); };

(async () => {
  const b = await loadPlaywright().chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(); p.on('pageerror', e => say('錯誤', false, e.message));
    await p.addInitScript(() => { window.__bar = []; document.addEventListener('DOMContentLoaded', () => { const e = document.getElementById('bar'); new MutationObserver(() => __bar.push(parseFloat(e.getAttribute('stroke-dasharray')))).observe(e, { attributes: true }); }); });
    await p.goto(HTML); await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
    const boot = await p.evaluate(() => { const g = __game.renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return { ms: Math.round(__game.bootMs), bar: __bar, gpu: e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '' }; });
    console.log(boot.gpu); if (/SwiftShader|Basic Render/i.test(boot.gpu)) { console.error('這是軟體算圖，數字沒有意義'); process.exit(2); }
    await p.evaluate(() => { __game.auto = true; __game.keepOnBlur = true; });

    // P5：真的按下「啟程」，看頭 3 秒最久的一格。用畫面的時間量，遊戲自己的時間會被切在 0.1 秒
    await p.waitForTimeout(1500); await p.evaluate(() => { window.__gap = []; let q = performance.now(); const f = () => { const t = performance.now(); __gap.push(t - q); q = t; if (Array.isArray(__gap)) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await p.click('#go'); await p.waitForTimeout(3000); const gap = await p.evaluate(() => { const g = __gap; window.__gap = { push() { } }; return { max: Math.max(...g), slow: g.filter(x => x > 25).length, n: g.length, mode: __game.mode }; });
    const hitch = [gap.mode === 'run' && gap.max < HITCH, `按下啟程最久的一格 ${gap.max.toFixed(0)}ms，3 秒內掉 ${gap.slow}／${gap.n} 格`];

    const seg = [];
    for (const [n, js] of SEG) {
      const r = await p.evaluate(async js => {
        eval(js); await new Promise(r => setTimeout(r, 1800)); const a = []; __game.onFrame = d => a.push(d * 1000); await new Promise(r => setTimeout(r, 3500)); __game.onFrame = null;
        a.sort((x, y) => x - y); const q = __game.quality; return { fps: 1000 * a.length / a.reduce((x, y) => x + y, 0), p95: a[Math.floor(a.length * .95)], gpu: q.gpu, cpu: __game.cpu, scale: q.scale };
      }, js); seg.push([n, r]);
      console.log(`    ${n.padEnd(5, '　')} ${r.fps.toFixed(1)} fps　95% 在 ${r.p95.toFixed(1)}ms 內　顯卡 ${r.gpu.toFixed(1)}ms　CPU ${r.cpu.toFixed(1)}ms　內部解析度 ${r.scale}`);
    }
    const slow = seg.reduce((a, c) => c[1].fps < a[1].fps ? c : a), heavy = seg.reduce((a, c) => c[1].scale < a[1].scale ? c : a);
    say('P1', slow[1].fps >= FPS, `每一段都在 ${FPS} fps 以上，最慢的是${slow[0]} ${slow[1].fps.toFixed(1)} fps`);
    const g = Math.max(...seg.map(s => s[1].gpu)); say('P2', g > 0 && g < 16.7, `顯卡最多花 ${g.toFixed(1)}ms，離 16.7ms 還剩 ${(16.7 - g).toFixed(1)}ms；最重的是${heavy[0]}（內部解析度 ${heavy[1].scale}）`);

    // P3：把視窗放大成 2560×1440 加重負擔，再變回來
    const watch = async (w, h) => { await p.setViewportSize({ width: w, height: h }); return p.evaluate(async () => { const q = __game.quality, a = [q.scale]; __game.jump({ s: 300 }); __game.onFrame = () => { if (q.scale !== a[a.length - 1]) a.push(q.scale); }; await new Promise(r => setTimeout(r, 6000)); __game.onFrame = null; return a; }); };
    await watch(1920, 1080); const up = await watch(2560, 1440), back = await watch(1920, 1080), flips = a => { let n = 0, d = 0; for (let i = 1; i < a.length; i++) { const s = Math.sign(a[i] - a[i - 1]); if (d && s !== d) n++; d = s; } return n; }, end = a => a[a.length - 1];
    say('P3', end(up) < up[0] - .03 && end(back) > back[0] + .03 && flips(up) < 3 && flips(back) < 3, `加重 ${up.join('→')}；變回來 ${back.join('→')}`);
    const mono = boot.bar.every((v, i) => !i || v >= boot.bar[i - 1]); say('P4', boot.ms < BOOT && mono && boot.bar.length > 8, `載入 ${(boot.ms / 1000).toFixed(1)} 秒，進度更新 ${boot.bar.length} 次${mono ? '' : '，但會倒退'}`);
    say('P5', ...hitch); await p.context().close();

    // P6：手機沒有顯示卡計時可用，只看每幀間隔。開一個這張顯示卡撐不住的大小，看會不會自己降、降完不會來回跳。真手機跑多快這裡量不到
    const m = await (await b.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage(); m.on('pageerror', e => say('錯誤', false, e.message)); await m.goto(HTML); await m.waitForFunction(() => window.ready, null, { timeout: 60000 });
    const ph = await m.evaluate(async () => { const q = __game.quality, a = [q.scale]; __game.auto = true; __game.keepOnBlur = true; __game.jump({ s: 1750 }); __game.onFrame = () => { if (q.scale !== a[a.length - 1]) a.push(q.scale); }; await new Promise(r => setTimeout(r, 6000)); __game.onFrame = null; return { a, touch: G.touch, gpu: q.gpu, lo: q.lo }; });
    say('P6', ph.touch && !ph.gpu && end(ph.a) < ph.a[0] - .03 && end(ph.a) >= ph.lo && !flips(ph.a), `手機模式太重時自己降：${ph.a.join('→')}（最低 ${ph.lo}）`);
  } finally { await b.close(); }
  console.log(bad ? `\n效能：${bad} 條沒過` : '\n效能：全部通過'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('測試自己壞了：', e); process.exit(2); });
