/**
 * What the 3D table costs to draw, without needing an old laptop to hand. Usage: bun run perf
 *
 * Opens the same deal at each quality level in headless Chrome at 1366×768, a common size on older
 * laptops, with Chrome's software renderer in place of the graphics chip. Every pixel then costs CPU
 * time, so the milliseconds compare one version of the renderer with another. They are not the frame
 * times of any real machine, and they exaggerate antialiasing and geometry next to a real chip.
 * A second pass on this machine's own graphics counts frames and looks for stalls in play.
 * CHROME=/path/to/chrome overrides the browser. `bun run perf morning` measures another room.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CHROME = process.env['CHROME'] ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const ROOM = process.argv[2] ?? 'teahouse';
const PORT = 4900 + Math.floor(Math.random() * 90);
const URL = `http://localhost:${PORT}/`;
const SOFTWARE = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
/** rAF as fast as it can go, as on a display with a very high refresh rate. */
const UNCAPPED = ['--disable-frame-rate-limit', '--disable-gpu-vsync'];

interface Reply { id?: number; result?: { result?: { value?: unknown }; exceptionDetails?: { exception?: { description?: string } } } }

class Page {
  private n = 0;
  private waiting = new Map<number, (r: Reply) => void>();

  private constructor(private ws: WebSocket) {
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as Reply;
      if (m.id) this.waiting.get(m.id)?.(m);
    };
  }

  static async open(port: string, init: string): Promise<Page> {
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()) as { webSocketDebuggerUrl: string };
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    const p = new Page(ws);
    await p.send('Page.enable');
    await p.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: init });
    return p;
  }

  send(method: string, params: object = {}): Promise<Reply> {
    return new Promise((r) => {
      this.waiting.set(++this.n, r);
      this.ws.send(JSON.stringify({ id: this.n, method, params }));
    });
  }

  async eval<T = unknown>(expression: string): Promise<T> {
    const { result } = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'page error');
    return result?.result?.value as T;
  }

  async until(expression: string, ms = 30_000): Promise<void> {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(80)) {
      if (await this.eval<boolean>(expression).catch(() => false)) return;
    }
    throw new Error(`timed out waiting for ${expression}`);
  }

  /** Start a house game and stop at the player's first decision (or keep going with autoplay). */
  async play(query: string): Promise<void> {
    await this.send('Page.navigate', { url: `${URL}?debug${query}` });
    await this.until("globalThis.__mj?.screen.value === 'title'");
    await this.eval("__mj.screen.value = 'setup'");
    await this.until("!!document.querySelector('.setup .sheet-foot .primary')");
    await this.eval("document.querySelector('.setup .sheet-foot .primary').click()");
    if (!query) {
      await this.until('__mj.session.value?.options.value != null');
      await Bun.sleep(1000);
    }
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

async function withChrome<T>(flags: string[], run: (port: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'mahjong-perf-'));
  const chrome = Bun.spawn([CHROME, '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', ...flags, 'about:blank'], { stdout: 'ignore', stderr: 'ignore' });
  try {
    const file = Bun.file(join(dir, 'DevToolsActivePort'));
    for (let i = 0; i < 100 && !(await file.exists()); i++) await Bun.sleep(100);
    await Bun.sleep(200);
    return await run((await file.text()).split('\n')[0]!);
  } finally {
    chrome.kill();
    await chrome.exited;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

interface Cost { moving: number; still: number; draws: number; triangles: number; pixels: string; samples: number }

const data = mkdtempSync(join(tmpdir(), 'mahjong-perf-data-'));
const server = Bun.spawn([process.execPath, resolve(import.meta.dir, '../packages/server/src/main.ts')], { env: { ...process.env, PORT: String(PORT), DATA_DIR: data }, stdout: 'ignore', stderr: 'ignore' });
try {
  for (let i = 0; i < 50 && !(await fetch(URL).then((r) => r.ok, () => false)); i++) await Bun.sleep(100);

  console.log(`Room: ${ROOM}`);
  console.log('Software rendering, 1366×768\n\nlevel      tiles moving   tiles still   draws   triangles   pixels      antialiasing');
  await withChrome(SOFTWARE, async (port) => {
    for (const level of ['full', 'balanced', 'saver'] as const) {
      const page = await Page.open(port, init(level === 'saver' ? 'low' : 'high', 4));
      await page.play('');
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
      await page.send('Page.close');
    }
  });

  console.log("\nThis machine's graphics");
  const frames = '__mj.stage.value.renderer.info.render.frame';
  const graphics = process.platform === 'darwin' ? ['--use-angle=metal'] : [];
  await withChrome(graphics, async (port) => {
    const wait = await Page.open(port, init('high', 4));
    await wait.play('');
    await Bun.sleep(4000);
    const before = await wait.eval<number>(frames);
    await Bun.sleep(2000);
    console.log(`waiting for the player: ${(await wait.eval<number>(frames)) - before} frames in 2 s`);
    await wait.send('Page.close');

    const play = await Page.open(port, init('high', 1));
    await play.play('&autoplay');
    await Bun.sleep(9000);
    console.log(`main thread held for over 50 ms, from page load: ${(await play.eval<number[]>('stalls')).map((ms) => `${ms} ms`).join(', ') || 'never'}`);
  });
  await withChrome([...graphics, ...UNCAPPED], async (port) => {
    const play = await Page.open(port, init('high', 1));
    await play.play('&autoplay');
    await play.until('!!__mj.stage.value');
    await play.eval(`(() => { let last = 0, seen = ${frames}; globalThis.gaps = [];
      const tick = (t) => { const f = ${frames}; if (f !== seen) { if (last && t - last < 50) gaps.push(t - last); last = t; seen = f; } requestAnimationFrame(tick); };
      requestAnimationFrame(tick); })()`);
    await Bun.sleep(3000);
    const gaps = await play.eval<number[]>('gaps.sort((a, b) => a - b)');
    console.log(`in motion on a very fast display: ${(1000 / gaps[gaps.length >> 1]!).toFixed(0)} frames a second`);
  });
} finally {
  server.kill();
  await server.exited;
  rmSync(data, { recursive: true, force: true });
}
