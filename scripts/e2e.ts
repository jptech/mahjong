/**
 * Friends at one table, each in a browser of their own: `bun run e2e`. Takes less than a minute.
 *
 * Plays the static build under /mahjong/, as GitHub Pages serves it, in headless Chrome with real
 * WebRTC. The public services are stand-ins on this machine (packages/client/test/services.ts), so
 * nothing leaves it. One scene plays on the Bun server instead. `bun run e2e --public` uses the real
 * services, to see whether they still answer, and `--live` does so on the published page. `--shots <dir>` keeps pictures, `--only <words>` plays
 * the scenes named so. `--soft` is for a computer without graphics, such as a CI runner: the
 * processor draws, and the scenes take turns. Fails on any error or warning in a console.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { UNTIMED } from '@mahjong/protocol';
import { broker, stun, tracker } from '../packages/client/test/services.ts';
import { withChrome, type Browser, type Page, type PageOptions } from './chrome.ts';

const root = resolve(import.meta.dir, '..');
/** The page everyone else plays on, after a deployment. */
const LIVE = process.argv.includes('--live');
const PUBLIC = LIVE || process.argv.includes('--public');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : undefined;
const SOFT = process.argv.includes('--soft');
/** Only the scenes with this in their name. */
const ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : undefined;
const out = mkdtempSync(join(tmpdir(), 'mahjong-e2e-'));

const build = Bun.spawn([process.execPath, join(root, 'scripts/build.ts')], { env: { ...process.env, OUT_DIR: out }, stdout: 'ignore', stderr: 'inherit' });
if (await build.exited) process.exit(1);
const site = Bun.serve({
  port: 0,
  async fetch(req) {
    const path = new URL(req.url).pathname;
    const file = Bun.file(join(out, path === '/mahjong/' ? 'index.html' : path.replace(/^\/mahjong\//, '')));
    return path.startsWith('/mahjong/') && !path.includes('..') && (await file.exists()) ? new Response(file) : new Response('not found', { status: 404 });
  },
});
const SITE = LIVE ? 'https://jptech.github.io/mahjong/' : `http://localhost:${site.port}/mahjong/`;
const [mqtt, far, torrent] = [broker(), broker(), tracker()];
/** Two networks, so that the scenes do not find each other's tables. */
const addresses = [await stun('203.0.113.7'), await stun('198.51.100.9')];
/** As far away as another continent. */
far.trouble = { delay: 260 };

type Net = { brokers?: string[]; trackers?: string[]; ice?: { urls: string }[]; relayOnly?: boolean };
const [HOME, WORK] = addresses.map((a): Net => ({ brokers: [mqtt.url], trackers: [torrent.url], ice: [{ urls: a.url }] })) as [Net, Net];

/** For a page where the players, the house included, think five times as fast. */
const HURRIED = 'delete globalThis.Worker; { const wait = setTimeout; globalThis.setTimeout = (fn, ms = 0, ...a) => wait(fn, ms / 5, ...a); }';

const NOWHERE: Net = { brokers: [], trackers: [], ice: [] };

/** One person: a browser profile with a name, and the pages it opens. */
class Friend {
  readonly pages: Page[] = [];
  constructor(private readonly b: Browser, private readonly profile: string, private readonly name: string, private readonly net: Net, private readonly screen: PageOptions) {}

  async open(hash = '', query = '?debug&autoplay', site = SITE): Promise<Page> {
    const page = await this.b.open({
      ...this.screen,
      profile: this.profile,
      init: `${this.screen.init ?? ''}
        ${PUBLIC ? '' : `globalThis.__mjNet = ${JSON.stringify(this.net)};`}
        if (!localStorage.getItem('mahjong:settings:v1')) localStorage.setItem('mahjong:settings:v1', JSON.stringify({ name: '${this.name}', speed: 4, quality: 'low', ambience: false }));`,
    });
    this.pages.push(page);
    await page.go(site + query + hash);
    return page;
  }

  async close(page: Page): Promise<void> {
    this.pages.splice(this.pages.indexOf(page), 1);
    await page.close();
  }

  leave = (): Promise<void> => this.b.forget(this.profile);
}

/** The Bun server as `bun run start` runs it, on a port of its own. */
class House {
  private readonly data = mkdtempSync(join(tmpdir(), 'mahjong-server-'));
  private readonly port: number;
  private proc: Bun.Subprocess | null = null;
  constructor() {
    const free = Bun.serve({ port: 0, fetch: () => new Response() });
    this.port = free.port!;
    void free.stop(true);
  }

  get url(): string {
    return `http://localhost:${this.port}/`;
  }

  async start(): Promise<void> {
    this.proc = Bun.spawn([process.execPath, join(root, 'packages/server/src/main.ts')], { env: { ...process.env, NODE_ENV: 'production', PORT: String(this.port), DATA_DIR: this.data }, stdout: 'ignore', stderr: 'inherit' });
    for (let i = 0; i < 100; i++, await Bun.sleep(100)) if (await fetch(`${this.url}health`).then((r) => r.ok, () => false)) return;
    throw new Error('the server did not start');
  }

  async stop(): Promise<void> {
    this.proc?.kill();
    await this.proc?.exited;
  }

  async close(): Promise<void> {
    await this.stop();
    rmSync(this.data, { recursive: true, force: true });
  }
}

const SEATED = "document.querySelector('.room-code')";
const code = (p: Page) => p.until(SEATED).then(() => p.eval<string>(`${SEATED}.textContent.replace(' ', '')`));
/** What the button gives to paste to a friend: the link, which names the table's key as well. */
async function invite(p: Page): Promise<string> {
  await p.until(SEATED);
  await p.eval("Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (x) => void (globalThis.__copied = x) }, configurable: true })");
  await p.until("__mj.online.value.link.host.fingerprint.value");
  await p.press('Copy invite link');
  await p.until('globalThis.__copied');
  return p.eval<string>('__copied');
}
/** The discards of everyone, as this page shows them. */
const table = (p: Page) => p.eval<string>('JSON.stringify(__mj.session.value?.view.value?.players.map((x) => x.discards.map((d) => d.tile)) ?? null)');
const played = (p: Page) => p.eval<number>('(__mj.session.value?.view.value?.players ?? []).reduce((n, x) => n + x.discards.length, 0) + 1000 * (__mj.session.value?.view.value?.handsPlayed ?? 0)');
async function goesOn(pages: Page[], moves = 4): Promise<void> {
  const from = await Promise.all(pages.map(played));
  await Promise.all(pages.map((p, i) => p.until(`(${'__mj.session.value?.view.value?.players ?? []'}).reduce((n, x) => n + x.discards.length, 0) + 1000 * (__mj.session.value?.view.value?.handsPlayed ?? 0) >= ${from[i]! + moves} || __mj.session.value?.view.value?.handsPlayed > ${Math.floor(from[i]! / 1000)}`, 25_000)));
}
function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(what);
}

interface Scene {
  friend(name: string, net?: Net, screen?: PageOptions): Promise<Friend>;
  note(text: string): void;
}
const LONGEST = 'a match and a rematch';
const scenes: Record<string, (s: Scene) => Promise<void>> = {
  /** Another continent, and networks that let nothing through. */
  async 'far apart, by relay'(s) {
    const net: Net = { brokers: [far.url], trackers: [], ice: [], relayOnly: true };
    const [ada, ben] = await Promise.all([s.friend('Ada', net), s.friend('Ben', net)]);
    const host = await ada.open('', '?debug&autoplay');
    await host.press('Play with friends');
    await host.press('Open a table');
    const t0 = performance.now();
    const guest = await ben.open(`#table=${await code(host)}`, '?debug');
    await guest.until(SEATED);
    s.note(`seated after ${Math.round(performance.now() - t0)} ms`);
    await guest.until("document.querySelector('.path')?.textContent.startsWith('Connected through a relay')");
    await host.press('Start the game');
    // nobody plays for this one: wave everything by until its own turn
    await guest.until(`(() => {
      const s = __mj.session.value, o = s?.options.value;
      if (o?.kind === 'claim') s.act({ type: 'pass' });
      else if (o?.kind === 'continue') s.act({ type: 'continue' });
      return o?.kind === 'turn';
    })()`, 60_000);
    // the discard leaves the hand before any answer could have come
    const ms = await guest.eval<number>(`(async () => {
      const s = __mj.session.value, tile = s.options.value.discard.at(-1), t = performance.now();
      s.clickTile(tile);
      while (!s.latest.view.players[s.view.value.seat].discards.some((d) => d.tile === tile)) await new Promise((r) => setTimeout(r, 1));
      return performance.now() - t;
    })()`);
    const rtt = await guest.eval<number>("Number(/\\d+/.exec(document.querySelector('.plate .signal')?.title ?? '0')[0])");
    s.note(`a discard shows after ${ms.toFixed(0)} ms on a connection of ${rtt} ms`);
    check(rtt > 70 && ms < 40, 'the discard waited for the table');
    await goesOn([host], 3);
  },

  /** Two laptops and a phone: by the network list, by link, and by typing the code. */
  async 'same room, direct connections'(s) {
    // by IPv6 the other scenes are on this network too, so this host has a name of their own
    const [dora, ben, cho] = await Promise.all([s.friend('Dora', HOME), s.friend('Ben', HOME), s.friend('Cho', HOME, { width: 390, height: 844, mobile: true })]);
    const host = await dora.open();
    await host.press('Play with friends');
    await host.press('Open a table');
    const key = await code(host);

    const guest = await ben.open();
    await guest.press('Play with friends');
    const t0 = performance.now();
    await guest.press('Join Dora’s table', 20_000);
    await guest.until(SEATED);
    s.note(`on the network list and seated after ${Math.round(performance.now() - t0)} ms`);

    // trying one's own link does no harm
    await host.eval(`void (location.hash = ${JSON.stringify(new URL(await invite(host)).hash)})`);
    await Bun.sleep(200);
    check((await code(host)) === key, 'the host’s own link ended the table');

    const phone = await cho.open();
    await phone.press('Play with friends');
    await phone.type('input.code', `${key.slice(0, 3).toLowerCase()} ${key.slice(3)}`);
    await phone.press('Join');
    await phone.until(SEATED);
    await host.until("document.querySelectorAll('.seat-tools button[aria-label^=Remove]').length === 2");
    for (const p of [guest, phone]) check((await p.eval<string>("document.querySelector('.path')?.textContent ?? ''").then(async (x) => x || (await p.until("document.querySelector('.path')"), p.eval<string>("document.querySelector('.path').textContent")))).startsWith('Connected directly'), 'not a direct connection');

    await phone.press('Good luck!');
    await host.until("document.querySelector('.chat-log')?.textContent.includes('Good luck!')");
    if (SHOTS) await Promise.all([host.screenshot(join(SHOTS, 'room-host.png')), phone.screenshot(join(SHOTS, 'room-phone.png'))]);
    await host.press('Start the game');
    await Promise.all([host, guest, phone].map((p) => p.until('__mj.session.value?.view.value')));
    await goesOn([host, guest, phone], 8);
    if (SHOTS) await Promise.all([host.screenshot(join(SHOTS, 'game-host.png')), phone.screenshot(join(SHOTS, 'game-phone.png'))]);

    // the table disappears with the host, and everyone is told
    await host.press('Menu');
    await host.press('End the table');
    await host.until("document.querySelector('.confirm')");
    await host.eval("document.querySelector('.confirm .danger').click()");
    await Promise.all([guest, phone].map((p) => p.until("document.querySelector('.seat-help')?.textContent === 'The host ended the table.'")));
  },

  /** Introduced by a tracker alone: no broker to fall back on. */
  async 'a tracker is enough'(s) {
    const net = { ...WORK, brokers: [] };
    const [ada, ben] = await Promise.all([s.friend('Ada', net), s.friend('Ben', net)]);
    const host = await ada.open();
    await host.press('Play with friends');
    await host.press('Open a table');
    const guest = await ben.open(`#table=${await code(host)}`);
    await guest.until(SEATED);
  },

  /** Reloads in the middle of a game, first the guest's, then the one that runs the table. */
  async 'reloads in the middle of a game'(s) {
    const [ada, ben] = await Promise.all([s.friend('Ada', WORK), s.friend('Ben', WORK)]);
    const host = await ada.open();
    await host.press('Play with friends');
    await host.press('Open a table');
    const guest = await ben.open(new URL(await invite(host)).hash);
    await guest.until(SEATED);
    await host.press('Start the game');
    await Promise.all([host, guest].map((p) => p.until('__mj.session.value?.view.value')));
    await goesOn([host, guest]);
    const back = '__mj.session.value?.view.value?.seat';

    await guest.send('Page.reload');
    await Bun.sleep(300);
    await guest.until(`${back} === 1`);
    await goesOn([host, guest]);

    const t0 = performance.now();
    await host.send('Page.reload');
    await Bun.sleep(300);
    await host.until(`${back} === 0`);
    await guest.until(`${back} === 1 && __mj.session.value.connection.value === 'ok'`);
    s.note(`all back ${Math.round(performance.now() - t0)} ms after the host reloads`);
    await goesOn([host, guest]);
    // stop both and compare what they show
    await Promise.all([host, guest].map((p) => p.eval('globalThis.__autoplay = false')));
    let same = false;
    for (let i = 0; i < 40 && !same; i++) {
      await Bun.sleep(250);
      const [a, b] = await Promise.all([host, guest].map(table));
      same = a === b && a !== 'null';
    }
    check(same, 'host and guest show different tables');
  },

  /** A table has one tab, a tab has one table, and giving up is not for good. */
  async 'second tabs and second thoughts'(s) {
    const [ada, ben] = await Promise.all([s.friend('Ada', WORK), s.friend('Ben', WORK)]);
    const host = await ada.open();
    await host.press('Play with friends');
    await host.press('Open a table');
    const key = await code(host), link = new URL(await invite(host)).hash;
    check(new RegExp(`^#table=${key}\\.[0-9a-f]{16}$`).test(link), `the link does not name the table’s key: ${link}`);
    const guest = await ben.open(link);
    await guest.until('globalThis.__mj?.online.value');
    check((await guest.eval('__mj.online.value.link.table')) === link.split('.')[1], 'the guest would take anyone for the host');
    await guest.until(SEATED);
    await host.until("localStorage.getItem('mahjong:table:v1')");

    // another tab of the host neither offers the open table nor takes its place
    const second = await ada.open();
    await second.press('Play with friends');
    await second.press('Open a table');
    await second.until("document.querySelector('.seat-help')?.textContent === 'You are already hosting a table in another tab.'");
    check(!(await second.eval("!!document.querySelector('.kept')")), 'the open table is offered as closed');

    // the host’s first tab goes, and the guest reloads and gives up waiting
    await ada.close(host);
    await guest.send('Page.reload');
    await Bun.sleep(300);
    await guest.until("document.querySelector('.connecting')");
    await guest.press('Back');
    // the second tab can have the table now
    await second.eval("document.dispatchEvent(new Event('visibilitychange'))");
    await second.until("document.querySelector('.kept') && !document.querySelector('.seat-help')");
    await second.press('Open it again');
    check((await code(second)) === key, 'another table');
    await guest.eval(`void (location.hash = ${JSON.stringify(link)})`);
    await guest.until(`${SEATED} && __mj.online.value.room.value.seats[1].you`);
    await second.until('__mj.online.value.room.value.seats[1].connected');

    // a host who opens someone else’s invitation is asked first
    for (const other of ['#table=ABC234', '#nearby=abc']) {
      await second.eval(`void (location.hash = '${other}')`);
      await second.until("document.querySelector('.confirm[open]')");
      if (other.startsWith('#table')) await second.press('Stay');
      // as Escape does, which would go to the window in front
      else await second.eval("document.querySelector('.confirm').requestClose()");
      await second.until("!document.querySelector('.confirm')");
      check((await code(second)) === key && !(await second.eval('location.hash')), 'the invitation is still there');
    }
    await second.eval("void (location.hash = '#nearby=abc')");
    await second.until("document.querySelector('.confirm[open]')");
    await second.eval("document.querySelector('.confirm .danger').click()");
    await second.until("document.querySelector('.pair-step textarea')?.value === '#nearby=abc'");
    await guest.until("document.querySelector('.seat-help')?.textContent === 'The host ended the table.'");

    // and the other way round: a table of the guest’s own, and the host gives up another one for it
    await guest.press('Open a table');
    const theirs = new URL(await invite(guest)).hash;
    await second.press('Cancel');
    await second.press('Open a table');
    await second.until(SEATED);
    await second.eval(`void (location.hash = ${JSON.stringify(theirs)})`);
    await second.until("document.querySelector('.confirm[open]')");
    await second.eval("document.querySelector('.confirm .danger').click()");
    await guest.until('__mj.online.value.room.value.seats[1].connected && __mj.online.value.room.value.seats[1].name === "Ada"');
    // the guest’s browser is closed, and the table no longer wanted
    await ben.close(guest);
    const later = await ben.open();
    await later.press('Play with friends');
    await later.press('Forget it');
    await later.until("!document.querySelector('.kept')");
    check(!(await later.eval("localStorage.getItem('mahjong:table:v1')")), 'the table is kept');

    // the friends screen was open already when this link came
    await second.press('Leave the table');
    await second.press('Open a table');
    await second.until(SEATED);
    await second.press('Back');
    await second.eval("document.querySelector('.confirm .danger').click()");
    await second.until("document.querySelector('.join')");
    await second.eval("void (location.hash = '#nearby=abc')");
    await second.until("document.querySelector('.pair-step textarea')");
  },

  /** One short match and straight into another, with house players of different levels at the table. */
  async 'a match and a rematch'(s) {
    const [ada, ben, cho] = await Promise.all([s.friend('Ada', WORK, { init: HURRIED }), s.friend('Ben', WORK, { init: HURRIED, width: 844, height: 390, mobile: true }), s.friend('Cho', WORK, { init: HURRIED })]);
    const host = await ada.open();
    await host.press('Play with friends');
    await host.press('Open a table');
    const link = new URL(await invite(host)).hash;
    const guest = await ben.open(link);
    await guest.until(SEATED);
    const watcher = await cho.open(link);
    await watcher.press('Stand up and watch');
    const say = (m: object) => host.eval(`__mj.online.value.send(${JSON.stringify(m)})`);
    await say({ t: 'setConfig', config: { variant: 'american', opts: { hands: 1 } }, timing: UNTIMED });
    for (const [seat, level] of [[2, 'easy'], [3, 'hard']] as const) {
      await host.until(`!document.querySelector('[aria-label="Who sits in seat ${seat + 1}"]').disabled`);
      await say({ t: 'setSeat', seat, kind: 'bot' });
      await say({ t: 'setLevel', seat, level });
    }
    await guest.until("document.querySelector('.lobby').textContent.includes('House player, hard') && document.querySelector('.lobby').textContent.includes('House player, easy')");
    // the rules are others than the ones this guest said yes to
    await guest.until("document.querySelector('.seat-help')?.textContent.startsWith('The host has changed the rules')");
    await guest.press('I’m ready');
    await host.press('Start the game');
    const all = [host, guest, watcher];
    await Promise.all(all.map((p) => p.until("document.querySelector('.standings')", 75_000)));
    if (SHOTS) await Promise.all([host.screenshot(join(SHOTS, 'standings-host.png')), guest.screenshot(join(SHOTS, 'standings-guest.png'))]);
    // two go back to the room, and the one who watches keeps looking at the standings
    await guest.press('Play again');
    await guest.until(SEATED);
    await host.press('Back to the table');
    await host.press('Start a rematch');
    await Promise.all(all.map((p) => p.until("!document.querySelector('.standings') && __mj.session.value?.view.value?.over === false")));
    await goesOn(all, 2);
  },

  /** No services at all: two devices show each other a code. */
  async 'paired by hand, without internet'(s) {
    const [ada, ben] = await Promise.all([s.friend('Ada', NOWHERE), s.friend('Ben', NOWHERE)]);
    const host = await ada.open();
    await host.press('Play with friends');
    await host.press('Open a table');
    await host.press('Pair devices by hand');
    const shown = "document.querySelector('.pair-copy input')?.value";
    await host.until(shown);
    const guest = await ben.open(new URL(await host.eval<string>(shown)).hash);
    await guest.press('Create reply');
    await guest.until(shown);
    await host.type('.pair-step textarea', await guest.eval<string>(shown));
    await host.press('Connect player');
    await guest.until(SEATED);
    await host.press('Start the game');
    await Promise.all([host, guest].map((p) => p.until('__mj.session.value?.view.value')));
    await goesOn([host, guest]);
  },

  /** The same screens on the Bun server, which restarts in the middle and outlives its host. */
  async 'on the Bun server'(s) {
    const house = new House();
    try {
      await house.start();
      const [ada, ben] = await Promise.all([s.friend('Ada'), s.friend('Ben')]);
      const host = await ada.open('', undefined, house.url);
      await host.press('Play with friends');
      await host.press('Open a table');
      await host.until(SEATED);
      const guest = await ben.open('', undefined, house.url);
      await guest.press('Play with friends');
      const t1 = performance.now();
      await guest.press('Join Ada’s table', 20_000);
      await guest.until(SEATED);
      s.note(`on the network list and seated after ${Math.round(performance.now() - t1)} ms`);
      const key = await code(host);
      const cho = await (await s.friend('Cho')).open('', `?debug&autoplay&room=${key}`, house.url);
      await cho.until(SEATED);
      if (SHOTS) await host.screenshot(join(SHOTS, 'server-room.png'));
      await host.press('Start the game');
      const all = [host, guest, cho];
      await Promise.all(all.map((p) => p.until('__mj.session.value?.view.value')));
      await goesOn(all, 2);

      await house.stop();
      await guest.until("__mj.session.value?.connection.value === 'reconnecting'");
      const t0 = performance.now();
      await house.start();
      await Promise.all(all.map((p) => p.until("__mj.session.value?.connection.value === 'ok'")));
      s.note(`all back ${Math.round(performance.now() - t0)} ms after the server starts again`);
      await goesOn(all, 2);
      // the browser says so itself when a socket is refused
      for (const p of all) p.complaints.splice(0, Infinity, ...p.complaints.filter((x) => !x.includes('WebSocket connection to')));

      await host.press('Menu');
      await host.press('Leave the table');
      await guest.until('__mj.online.value?.room.value?.youAreHost');
      await goesOn([guest, cho], 2);
    } finally {
      await house.close();
    }
  },
};
/** What can be asked of services that belong to others: one short visit. */
const visit: typeof scenes = {
  async 'the public services'(s) {
    const [ada, ben, cho] = await Promise.all([s.friend('Ada'), s.friend('Ben'), s.friend('Cho')]);
    const host = await ada.open();
    await host.press('Play with friends');
    await host.press('Open a table');
    const link = new URL(await invite(host)).hash;
    const t0 = performance.now();
    const guest = await ben.open(link);
    await guest.until(SEATED);
    s.note(`seated after ${Math.round(performance.now() - t0)} ms`);
    await guest.until("document.querySelector('.path')", 8000);
    s.note(await guest.eval<string>("document.querySelector('.path').textContent"));
    const other = await cho.open();
    await other.press('Play with friends');
    await other.until("document.querySelector('[aria-label=\"Join Ada’s table\"]')", 15_000);
    s.note('the table is on the network list');
    await host.press('Start the game');
    await Promise.all([host, guest].map((p) => p.until('__mj.session.value?.view.value')));
    await goesOn([host, guest]);
  },
};

let failed = 0;
const begun = performance.now();
try {
  // addresses in plain sight: machines without multicast cannot look up the names Chrome hides them behind
  await withChrome([...(SOFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : process.platform === 'darwin' ? ['--use-angle=metal'] : []), ...(PUBLIC ? [] : ['--disable-features=WebRtcHideLocalIpsWithMdns'])], async (b) => {
    const perform = async (name: string, play: (s: Scene) => Promise<void>) => {
      const notes: string[] = [], friends: Friend[] = [], t0 = performance.now();
      const scene: Scene = {
        note: (text) => void notes.push(text),
        async friend(who, net = {}, screen = {}) {
          const f = new Friend(b, await b.profile(), who, net, { width: 1024, height: 700, ...screen });
          friends.push(f);
          return f;
        },
      };
      let wrong = '';
      try {
        await play(scene);
      } catch (e) {
        wrong = (e as Error).message;
        if (SHOTS) for (const [i, p] of friends.flatMap((f) => f.pages).entries()) await p.screenshot(join(SHOTS, `failed-${name.replace(/\W+/g, '-')}-${i}.png`));
      }
      // what the graphics driver says about itself is no fault of the page
      const said = friends.flatMap((f) => f.pages.flatMap((p) => p.complaints)).filter((x) => !x.includes('GL Driver Message'));
      if (said.length) wrong = [wrong, ...new Set(said)].filter(Boolean).join('\n    ');
      if (wrong) failed++;
      // a table left running would take its share of the machine from the others
      await Promise.all(friends.map((f) => f.leave()));
      console.log(`${wrong ? '✗' : '✓'} ${name} (${((performance.now() - t0) / 1000).toFixed(1)} s)${notes.map((n) => `\n    ${n}`).join('')}${wrong ? `\n    ${wrong}` : ''}`);
    };
    const [first, ...rest] = Object.entries(PUBLIC ? visit : scenes).filter(([name]) => !ONLY || name.includes(ONLY));
    // the first one measures time, so it has the machine to itself
    if (first) await perform(...first);
    // all at once they starve each other, and then any of them may run out of time
    const queue = rest.sort(([a], [b]) => Number(b === LONGEST) - Number(a === LONGEST));
    await Promise.all(Array.from({ length: SOFT ? 1 : 3 }, async () => {
      for (let x; (x = queue.shift()); ) await perform(...x);
    }));
  });
} finally {
  await Promise.all([site.stop(true), mqtt.stop(), far.stop(), torrent.stop()]);
  for (const a of addresses) a.stop();
  rmSync(out, { recursive: true, force: true });
}
console.log(failed ? `${failed} failed` : `All played in ${((performance.now() - begun) / 1000).toFixed(0)} s.`);
process.exit(failed ? 1 : 0);
