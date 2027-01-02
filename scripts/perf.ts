/**
 * What the 3D table costs to draw, without needing an old laptop to hand. Usage: bun run perf
 *
 * Opens the same deal at each quality level in headless Chrome at 1366×768, a common size on older
 * laptops, with Chrome's software renderer in place of the graphics chip. Every pixel then costs CPU
 * time, so the milliseconds compare one version of the renderer with another. They are not the frame
 * times of any real machine, and they exaggerate antialiasing and geometry next to a real chip.
 * A second pass on this machine's own graphics counts frames and looks for stalls in play.
 * `bun run perf morning` measures another room.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { withChrome, type Page } from './chrome.ts';

const ROOM = process.argv[2] ?? 'teahouse';
const PORT = 4900 + Math.floor(Math.random() * 90);
const URL = `http://localhost:${PORT}/`;
const SOFTWARE = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
/** rAF as fast as it can go, as on a display with a very high refresh rate. */
const UNCAPPED = ['--disable-frame-rate-limit', '--disable-gpu-vsync'];

/** The size measured at. */
const SCREEN = { width: 1366, height: 768 };

/** Start a house game and stop at the player's first decision (or keep going with autoplay). */
async function play(page: Page, query: string): Promise<void> {
  await page.go(`${URL}?debug${query}`);
  await page.until("globalThis.__mj?.screen.value === 'title'");
  await page.eval("__mj.screen.value = 'setup'");
  await page.until("document.querySelector('.setup .sheet-foot .primary')");
  await page.eval("document.querySelector('.setup .sheet-foot .primary').click()");
  if (!query) {
    await page.until('__mj.session.value?.options.value != null');
    await Bun.sleep(1000);
  }
}

/** The same deal every time, and the settings under test. */
const init = (quality: 'high' | 'low', speed: number) => `
  let r = 7;
  const next = () => (r = (r * 16807) % 2147483647) / 2147483647;
  Math.random = next;
  crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) a[i] = next() * 256; return a; };
  localStorage.clear();
  localStorage.setItem('mahjong:settings:v1', JSON.stringify({ room: '${ROOM}', speed: ${speed}, quality: '${quality}', ambience: false, hints: false }));
  globalThis.stalls = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) stalls.push(Math.round(e.duration)); }).observe({ type: 'longtask' });`;

interface Cost { moving: number; still: number; draws: number; triangles: number; pixels: string; samples: number }

const data = mkdtempSync(join(tmpdir(), 'mahjong-perf-data-'));
const server = Bun.spawn([process.execPath, resolve(import.meta.dir, '../packages/server/src/main.ts')], { env: { ...process.env, PORT: String(PORT), DATA_DIR: data }, stdout: 'ignore', stderr: 'ignore' });
try {
  for (let i = 0; i < 50 && !(await fetch(URL).then((r) => r.ok, () => false)); i++) await Bun.sleep(100);

  console.log(`Room: ${ROOM}`);
  console.log('Software rendering, 1366×768\n\nlevel      tiles moving   tiles still   draws   triangles   pixels      antialiasing');
  await withChrome(SOFTWARE, async (browser) => {
    for (const level of ['full', 'balanced', 'saver'] as const) {
      const page = await browser.open({ ...SCREEN, init: init(level === 'saver' ? 'low' : 'high', 4) });
      await play(page, '');
      const c = await page.eval<Cost>(`(() => {
        const s = __mj.stage.value, r = s.renderer, gl = r.getContext(), px = new Uint8Array(4);
        s.budget.sample = () => false;
        if (s.budget.level !== '${level}') { s.budget.level = '${level}'; s.resize(); }
        // reading a pixel back waits for the frame to finish
        const frame = (shadows) => {
          r.shadowMap.needsUpdate = shadows && r.shadowMap.enabled;
          r.render(s.scene, s.camera);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        };
        // the lower quartile: interruptions only ever add time
        const time = (shadows) => {
          frame(shadows); frame(shadows);
          const ms = Array.from({ length: 24 }, () => { const t = performance.now(); frame(shadows); return performance.now() - t; });
          return ms.sort((a, b) => a - b)[6];
        };
        const still = time(false), moving = time(true), { calls, triangles } = r.info.render;
        return { moving, still, draws: calls, triangles, pixels: gl.drawingBufferWidth + '×' + gl.drawingBufferHeight, samples: gl.getParameter(gl.SAMPLES) };
      })()`);
      console.log(`${level.padEnd(10)} ${c.moving.toFixed(1).padStart(9)} ms ${c.still.toFixed(1).padStart(10)} ms ${String(c.draws).padStart(7)} ${String(c.triangles).padStart(11)}   ${c.pixels.padEnd(11)} ${c.samples > 1 ? `${c.samples}×` : 'off'}`);
      await page.close();
    }
  });

  console.log("\nThis machine's graphics");
  const frames = '__mj.stage.value.renderer.info.render.frame';
  const graphics = process.platform === 'darwin' ? ['--use-angle=metal'] : [];
  await withChrome(graphics, async (browser) => {
    const wait = await browser.open({ ...SCREEN, init: init('high', 4) });
    await play(wait, '');
    await Bun.sleep(4000);
    const before = await wait.eval<number>(frames);
    await Bun.sleep(2000);
    console.log(`waiting for the player: ${(await wait.eval<number>(frames)) - before} frames in 2 s`);
    await wait.close();

    const page = await browser.open({ ...SCREEN, init: init('high', 1) });
    await play(page, '&autoplay');
    await Bun.sleep(9000);
    console.log(`main thread held for over 50 ms, from page load: ${(await page.eval<number[]>('stalls')).map((ms) => `${ms} ms`).join(', ') || 'never'}`);
  });
  await withChrome([...graphics, ...UNCAPPED], async (browser) => {
    const page = await browser.open({ ...SCREEN, init: init('high', 1) });
    await play(page, '&autoplay');
    await page.until('__mj.stage.value');
    await page.eval(`(() => { let last = 0, seen = ${frames}; globalThis.gaps = [];
      const tick = (t) => { const f = ${frames}; if (f !== seen) { if (last && t - last < 50) gaps.push(t - last); last = t; seen = f; } requestAnimationFrame(tick); };
      requestAnimationFrame(tick); })()`);
    await Bun.sleep(3000);
    const gaps = await page.eval<number[]>('gaps.sort((a, b) => a - b)');
    console.log(`in motion on a very fast display: ${(1000 / gaps[gaps.length >> 1]!).toFixed(0)} frames a second`);
  });
} finally {
  server.kill();
  await server.exited;
  rmSync(data, { recursive: true, force: true });
}
