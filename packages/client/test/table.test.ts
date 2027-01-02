/**
 * A table hosted in a browser: every ruleset dealt to guests who each see only their own tiles, the
 * host's reload, and the client that finds the table, loses it and comes back.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { seatCount, VARIANT_LIST, type RulesetConfig } from '@mahjong/engine';
import { PROTOCOL_VERSION, UNTIMED, type ClientMessage, type ServerMessage } from '@mahjong/protocol';
import { Bus } from '../src/net/bus.ts';
import type { Channel } from '../src/net/channel.ts';
import { savedTable, TableHost } from '../src/net/host.ts';
import { CodeLink, TableLink } from '../src/net/links.ts';
import { isClaimed } from '../src/net/awake.ts';
import { Door } from '../src/net/meet.ts';
import { OnlineClient } from '../src/net/online.ts';
import { keyPair } from '../src/net/seal.ts';
import { FakeLocks, FakeRtc, hurried, pretendBrowser, until } from './net-helpers.ts';
import { broker, type Service } from './services.ts';

type Msg<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;
const nowhere = { brokers: [], trackers: [], ice: [] };
const RIICHI: RulesetConfig = { variant: 'riichi', opts: {} };

const locks = new FakeLocks();
let undo: () => void;
beforeAll(() => {
  undo = pretendBrowser({ RTCPeerConnection: FakeRtc, navigator: { locks } });
});
afterAll(() => undo());

const ends: (() => unknown)[] = [];
beforeEach(() => localStorage.clear());
afterEach(async () => {
  for (const end of ends.splice(0).reverse()) await end();
  FakeRtc.blocked = false;
});

/** One player on a channel: the host's own, or one made of two functions. */
class Player {
  readonly got: ServerMessage[] = [];
  closed = false;
  constructor(private readonly channel: Channel, token?: string) {
    channel.onMessage = (text) => this.got.push(JSON.parse(text) as ServerMessage);
    channel.onClose = () => (this.closed = true);
    this.say({ t: 'hello', name: 'Player', avatar: 'cat', protocol: PROTOCOL_VERSION, ...(token ? { token } : {}) });
  }
  say(m: ClientMessage) {
    this.channel.send(JSON.stringify(m));
  }
  all<T extends ServerMessage['t']>(t: T): Msg<T>[] {
    return this.got.filter((m): m is Msg<T> => m.t === t);
  }
  get room() {
    return this.all('room').at(-1)?.room ?? null;
  }
  get game() {
    return this.all('game').at(-1)?.update;
  }
  get token() {
    return this.all('welcome')[0]?.token;
  }
  close() {
    this.channel.close();
  }
}

/** Both ends of a channel in memory. */
function join(host: TableHost, token?: string): Player {
  const end = (): Channel => ({ path: 'direct', onMessage: () => {}, onClose: () => {}, send: () => {}, close: () => {} });
  const near = end(), far = end();
  let open = true;
  for (const [a, b] of [[near, far], [far, near]] as const) {
    a.send = (text) => void (open && b.onMessage(text));
    a.close = () => {
      if (!open) return;
      open = false;
      near.onClose();
      far.onClose();
    };
  }
  host.attach(far);
  return new Player(near, token);
}

function open(resume = false): TableHost {
  const host = new TableHost({ net: nowhere, bus: new Bus(nowhere), clock: hurried(50) }, resume);
  ends.push(() => host.close());
  return host;
}
const tick = () => Bun.sleep(0);

describe('deal, privacy and reconnect', () => {
  for (const v of VARIANT_LIST) for (const preset of v.presets) {
    test(`${v.id}/${preset.id}`, async () => {
      const table = open();
      const config = { variant: v.id, opts: preset.opts };
      const host = new Player(table.connect());
      host.say({ t: 'createRoom', config, timing: UNTIMED });
      await tick();
      const code = host.room!.code;
      expect(table.code.value).toBe(code);
      const n = seatCount(config);
      // one more than there are seats: they watch
      const guests = Array.from({ length: n }, () => join(table));
      for (const g of guests) g.say({ t: 'joinRoom', code, sit: true });
      host.say({ t: 'start' });
      await tick();
      [host, ...guests].forEach((p, seat) => {
        const game = p.all('game')[0]!.update;
        expect(game.view.seat).toBe(seat < n ? seat : null);
        expect(game.view.hand.length > 0).toBe(seat < n);
        const deal = game.events.find((e) => e.type === 'handStart')!;
        deal.hands.forEach((hand, i) => expect(hand.every((tile) => (i === seat ? tile >= 0 : tile === -1))).toBeTrue());
        for (const e of game.events) if (e.type === 'draw' && e.seat !== seat) expect(e.tile).toBe(-1);
        expect(game.view).not.toHaveProperty('seed');
        expect(game.view.wall).not.toHaveProperty('tiles');
      });
      const guest = guests[0]!;
      expect(guest.token).toMatch(/^[\w-]{32}$/);
      guest.close();
      const back = join(table, guest.token);
      expect(back.game?.snapshot).toBeTrue();
      expect(back.game?.view.seat).toBe(1);
      expect(back.game?.view.hand).toEqual(guest.all('game')[0]!.update.view.hand);
    });
  }
});

describe('a host who reloads', () => {
  test('finds the running game as it was, and so does a guest', async () => {
    const before = open();
    const host = new Player(before.connect());
    host.say({ t: 'createRoom', config: RIICHI, timing: UNTIMED });
    await tick();
    const code = host.room!.code;
    const guest = join(before);
    guest.say({ t: 'joinRoom', code, sit: true });
    host.say({ t: 'start' });
    await until('a turn', () => host.game?.view.options);
    const { decisionId, view } = host.game!;
    expect(view.options!.kind).toBe('turn');
    host.say({ t: 'action', decisionId: decisionId!, action: { type: 'discard', tile: view.hand[0]! } });
    await until('the discard', () => guest.game?.view.players[0]!.discards.length);
    // the page goes, without a word to anyone
    window.dispatchEvent(new Event('pagehide'));
    const kept = localStorage.getItem('mahjong:table:v1')!;
    before.close();
    localStorage.setItem('mahjong:table:v1', kept);

    const after = open(true);
    expect(after.code.value).toBe(code);
    const again = new Player(after.connect(), after.token);
    await until('the host is back', () => again.game);
    expect(again.room).toMatchObject({ code, phase: 'playing', youAreHost: true });
    expect(again.game!.view.seat).toBe(0);
    expect(again.game!.view.players[0]!.discards.map((d) => d.tile)).toContain(view.hand[0]!);
    const return_ = join(after, guest.token);
    expect(return_.game?.view.seat).toBe(1);
    expect(return_.game?.view.hand.length).toBeGreaterThan(0);
  });

  test('finds a table that had not started, and nothing once it was ended', async () => {
    const before = open();
    const host = new Player(before.connect());
    host.say({ t: 'createRoom', config: { variant: 'sichuan', opts: {} }, timing: UNTIMED, level: 'easy' });
    host.say({ t: 'setSeat', seat: 2, kind: 'bot', persona: 'fox' });
    host.say({ t: 'setLevel', level: 'hard', seat: 2 });
    await tick();
    window.dispatchEvent(new Event('pagehide'));
    expect(savedTable()?.code).toBe(host.room!.code);
    const kept = localStorage.getItem('mahjong:table:v1')!;
    before.close();
    expect(savedTable()).toBeNull();
    localStorage.setItem('mahjong:table:v1', kept);
    const after = open(true);
    const again = new Player(after.connect(), after.token);
    await tick();
    expect(again.room).toMatchObject({ phase: 'lobby', youAreHost: true, config: { variant: 'sichuan' } });
    expect(again.room!.seats[2]).toMatchObject({ kind: 'bot', persona: 'fox', level: 'hard' });
  });

  test('a damaged or old record is not opened', () => {
    for (const bad of ['', '{', '{"code":"ABC234"}', 'null']) {
      localStorage.setItem('mahjong:table:v1', bad);
      expect(savedTable()).toBeNull();
    }
  });
});

describe('the client', () => {
  // one for all: the page keeps its bus for a while after the last table
  let service: Service;
  beforeAll(() => {
    service = broker();
  });
  beforeEach(() => {
    (globalThis as Record<string, unknown>).__mjNet = { brokers: [service.url], trackers: [], ice: [] };
  });
  afterAll(() => {
    delete (globalThis as Record<string, unknown>).__mjNet;
    return service.stop();
  });

  const client = (link: ConstructorParameters<typeof OnlineClient>[1], name: string) => {
    const c = new OnlineClient({ name, avatar: 'fox' }, link);
    ends.push(() => c.close());
    return c;
  };
  /** A table over the broker, each page with connections of its own. */
  const table = async () => {
    const bus = new Bus({ brokers: [service.url], trackers: [], ice: [] });
    ends.push(() => bus.close());
    const th = new TableHost({ net: { brokers: [service.url], trackers: [], ice: [] }, bus, clock: hurried(20) });
    const host = client(new TableLink(th), 'Ada');
    host.createRoom(RIICHI, 'normal', false, UNTIMED);
    await until('the room', () => host.room.value);
    return { host, th, code: host.room.value!.code };
  };

  test('joins by code, talks, plays, and returns to its seat after a cut', async () => {
    const { host, code } = await table();
    const guest = client(new CodeLink(code), 'Ben');
    await until('at the table', () => guest.room.value, 10_000);
    expect([guest.state.value, guest.path.value]).toEqual(['open', 'direct']);
    expect(guest.room.value!.seats[1]).toMatchObject({ you: true, name: 'Ben', ready: true });
    guest.send({ t: 'quick', phrase: 'hello' });
    await until('the greeting', () => host.chat.value.length);
    expect(host.chat.value[0]).toMatchObject({ from: 'Ben', seat: 1, phrase: 'hello', you: false });
    await until('its round trip', () => guest.latency.value !== null);
    host.send({ t: 'start' });
    let hand: number[] = [];
    guest.match().subscribe((u) => (hand = u.view.hand));
    await until('the deal', () => hand.length);
    const dealt = hand;
    hand = [];

    FakeRtc.cutAll();
    await until('the cut', () => guest.state.value === 'reconnecting');
    expect(guest.room.value).not.toBeNull();
    await until('the return', () => guest.state.value === 'open' && hand.length, 8000);
    expect(hand).toEqual(dealt);
    expect(host.room.value!.seats[1]).toMatchObject({ kind: 'human', name: 'Ben', connected: true });
  }, 25_000);

  test('one tab has the seat of this browser, until it gives it up or never gets to it', async () => {
    const { code } = await table();
    const free = async () => !(await isClaimed(`seat:${code}`));
    const one = client(new CodeLink(code), 'Ben');
    await until('at the table', () => one.room.value, 10_000);
    expect(await free()).toBe(false);
    const two = client(new CodeLink(code), 'Ben');
    await until('another one at the table', () => two.room.value, 10_000);
    expect(two.room.value!.seats.map((s) => s.you)).toEqual([false, false, true, false]);
    one.close();
    await until('given up', free);
    // closed before it had asked for the seat
    const three = new CodeLink(code);
    const opening = three.open(new AbortController().signal, () => {}).then((c) => c.close(), () => {});
    three.close();
    await opening;
    expect(await free()).toBe(true);
  }, 25_000);

  test('a guest the host removes is told so and does not come back', async () => {
    const { host, code } = await table();
    const guest = client(new CodeLink(code), 'Ben');
    await until('at the table', () => host.room.value!.seats[1]!.kind === 'human', 10_000);
    host.send({ t: 'kick', member: host.room.value!.seats[1]!.member! });
    await until('removed', () => guest.state.value === 'closed');
    expect(guest.error.value).toBe('The host removed you from the table.');
    expect(guest.room.value).toBeNull();
  });

  test('the end of the table reaches the guests, relayed ones too', async () => {
    FakeRtc.blocked = true;
    (globalThis as Record<string, unknown>).__mjNet = { brokers: [service.url], trackers: [], ice: [], relayOnly: true };
    const { host, code } = await table();
    const guest = client(new CodeLink(code), 'Ben');
    await until('at the table', () => guest.room.value, 10_000);
    expect(guest.path.value).toBe('relay');
    host.leaveRoom();
    await until('ended', () => guest.state.value === 'closed');
    expect(guest.error.value).toBe('The host ended the table.');
    expect(savedTable()).toBeNull();
  }, 15_000);

  test('a guest finds the same table again after the host’s reload, and takes no other for it', async () => {
    const net = { brokers: [service.url], trackers: [], ice: [] };
    const { th, code } = await table();
    const guest = client(new CodeLink(code), 'Ben');
    await until('at the table', () => guest.room.value, 10_000);
    const key = th.fingerprint.value!;
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    // met by the code alone, and known from now on
    expect(JSON.parse(localStorage.getItem('mahjong:seat:v1')!)).toMatchObject({ code, table: key });

    // someone else at the table has the code too, and answers knocks at once
    const taken: string[] = [];
    const eve = new Bus(net);
    const trap = new Door(eve, (c) => (c.onMessage = (text) => taken.push(text)), { ice: [], relayOnly: true });
    ends.push(() => eve.close(), () => trap.close());
    await trap.open(code, await keyPair());
    await until('the trap', () => eve.carries);

    const keep = ['mahjong:table:v1', 'mahjong:table-key:v1'].map((k) => [k, () => localStorage.getItem(k)!] as const);
    window.dispatchEvent(new Event('pagehide'));
    const kept = keep.map(([k, get]) => [k, get()] as const);
    th.close();
    for (const [k, v] of kept) localStorage.setItem(k, v);
    await until('the cut', () => guest.state.value === 'reconnecting');
    const bus = new Bus(net);
    const after = new TableHost({ net, bus, clock: hurried(20) }, true);
    ends.push(() => bus.close(), () => after.close());
    await until('the return', () => guest.state.value === 'open', 12_000);
    expect(after.fingerprint.value).toBe(key);
    expect(guest.room.value!.seats[1]).toMatchObject({ you: true, name: 'Ben', connected: true });
    expect(taken).toEqual([]);
  }, 20_000);
});
