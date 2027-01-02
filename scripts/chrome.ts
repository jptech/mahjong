/**
 * Headless Chrome for the scripts that need a real browser, over its own debugging protocol.
 * CHROME=/path/to/chrome overrides the browser.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env['CHROME'] ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');

interface Reply {
  id?: number;
  method?: string;
  params?: unknown;
  error?: { message: string };
  result?: Record<string, unknown>;
}
interface Evaluated {
  result?: { value?: unknown };
  exceptionDetails?: { text?: string; exception?: { description?: string } };
}

class Connection {
  private n = 0;
  private readonly waiting = new Map<number, (r: Reply) => void>();
  onEvent: (method: string, params: unknown) => void = () => {};

  private constructor(private readonly ws: WebSocket) {
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as Reply;
      if (m.id) {
        this.waiting.get(m.id)?.(m);
        this.waiting.delete(m.id);
      } else if (m.method) this.onEvent(m.method, m.params);
    };
  }

  static async to(url: string): Promise<Connection> {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    return new Connection(ws);
  }

  async send<T = Record<string, unknown>>(method: string, params: object = {}): Promise<T> {
    const reply = await new Promise<Reply>((resolve) => {
      this.waiting.set(++this.n, resolve);
      this.ws.send(JSON.stringify({ id: this.n, method, params }));
    });
    if (reply.error) throw new Error(`${method}: ${reply.error.message}`);
    return reply.result as T;
  }
}

export interface PageOptions {
  width?: number;
  height?: number;
  /** A phone: touch, a mobile layout and two pixels for one. */
  mobile?: boolean;
  /** Script to run before the page's own, on every load. */
  init?: string;
  /** Storage shared with other pages of this profile (`Browser.profile`). Left out: the browser's own. */
  profile?: string;
}

export class Page {
  /** Errors and warnings from the console, and uncaught exceptions. */
  readonly complaints: string[] = [];

  constructor(private readonly c: Connection) {
    c.onEvent = (method, params) => {
      if (method === 'Runtime.exceptionThrown') {
        const { exceptionDetails: d } = params as { exceptionDetails: NonNullable<Evaluated['exceptionDetails']> };
        this.complaints.push(d.exception?.description ?? d.text ?? 'exception');
      } else if (method === 'Runtime.consoleAPICalled') {
        const { type, args } = params as { type: string; args: { value?: unknown; description?: string }[] };
        if (type === 'error' || type === 'warning') this.complaints.push(args.map((a) => String(a.value ?? a.description)).join(' '));
      } else if (method === 'Log.entryAdded') {
        const { entry } = params as { entry: { level: string; text: string; url?: string } };
        if (entry.level === 'error' || entry.level === 'warning') this.complaints.push(`${entry.text} ${entry.url ?? ''}`);
      } else if (method === 'Page.javascriptDialogOpening') void c.send('Page.handleJavaScriptDialog', { accept: true });
    };
  }

  send = <T>(method: string, params: object = {}): Promise<T> => this.c.send<T>(method, params);

  async go(url: string): Promise<void> {
    await this.send('Page.navigate', { url });
  }

  async eval<T = unknown>(expression: string): Promise<T> {
    const r = await this.send<Evaluated>('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'page error');
    return r.result?.value as T;
  }

  async until(expression: string, ms = 30_000): Promise<void> {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) {
      if (await this.eval<boolean>(`!!(${expression})`).catch(() => false)) return;
    }
    throw new Error(`timed out waiting for ${expression}`);
  }

  /** Press the button or link with these words, once it is there and can be pressed. */
  async press(words: string, ms?: number): Promise<void> {
    const find = `[...document.querySelectorAll('button')].find((b) => !b.disabled && b.offsetParent && (b.innerText.trim() === ${JSON.stringify(words)} || b.ariaLabel === ${JSON.stringify(words)}))`;
    await this.until(find, ms);
    await this.eval(`${find}.click()`);
  }

  async type(selector: string, text: string): Promise<void> {
    await this.until(`document.querySelector(${JSON.stringify(selector)})`);
    await this.eval(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    await this.send('Input.insertText', { text });
  }

  async resize(width: number, height: number, mobile = false): Promise<void> {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
  }

  async screenshot(path: string): Promise<void> {
    const { data } = await this.send<{ data: string }>('Page.captureScreenshot', { format: 'png' });
    await Bun.write(path, Buffer.from(data, 'base64'));
  }

  async close(): Promise<void> {
    await this.send('Page.close');
  }
}

export class Browser {
  private constructor(private readonly port: string, private readonly c: Connection) {}

  static async at(port: string): Promise<Browser> {
    const { webSocketDebuggerUrl } = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()) as { webSocketDebuggerUrl: string };
    return new Browser(port, await Connection.to(webSocketDebuggerUrl));
  }

  /** Storage of its own, as another person's browser has. */
  async profile(): Promise<string> {
    return (await this.c.send<{ browserContextId: string }>('Target.createBrowserContext')).browserContextId;
  }

  /** Close every page of a profile and forget what it stored. */
  async forget(profile: string): Promise<void> {
    await this.c.send('Target.disposeBrowserContext', { browserContextId: profile });
  }

  async open({ width = 1440, height = 900, mobile = false, init, profile }: PageOptions = {}): Promise<Page> {
    const { targetId } = await this.c.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', newWindow: true, ...(profile ? { browserContextId: profile } : {}) });
    const page = new Page(await Connection.to(`ws://127.0.0.1:${this.port}/devtools/page/${targetId}`));
    await Promise.all(['Page', 'Runtime', 'Log'].map((domain) => page.send(`${domain}.enable`)));
    await page.resize(width, height, mobile);
    // as if in front on a computer of its own. Chrome draws windows behind others a few times a second, and slows their timers
    await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (init) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: init });
    return page;
  }
}

/** Run something with a browser that is gone afterwards, profile and all. */
export async function withChrome<T>(flags: string[], run: (browser: Browser) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'mahjong-chrome-'));
  const chrome = Bun.spawn([CHROME, '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', ...flags, 'about:blank'], { stdout: 'ignore', stderr: 'ignore' });
  try {
    const file = Bun.file(join(dir, 'DevToolsActivePort'));
    for (let i = 0; i < 100 && !(await file.exists()); i++) await Bun.sleep(100);
    await Bun.sleep(200);
    return await run(await Browser.at((await file.text()).split('\n')[0]!));
  } finally {
    chrome.kill();
    await chrome.exited;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
