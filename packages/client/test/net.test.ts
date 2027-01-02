/**
 * Two browsers find each other and keep talking, over real sockets to brokers and trackers on this
 * machine: notes that are lost, repeated and out of order, services that go away, wrong codes, and
 * networks that let nothing through.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { Bus } from '../src/net/bus.ts';
import type { Channel } from '../src/net/channel.ts';
import { call, Door, MeetError, type MeetStep } from '../src/net/meet.ts';
import { PacketReader, ping, publish, subscribe, type Packet } from '../src/net/mqtt.ts';
import { deflate, RelayChannel } from '../src/net/relay.ts';
import { agree, concat, fingerprint, hex, keyPair, meeting, packKeys, seal, unpackKeys, unseal, type Bytes, type KeyPair } from '../src/net/seal.ts';
import { FakeRtc, hurried, listen, pretendBrowser, until } from './net-helpers.ts';
import { broker, tracker, type Service } from './services.ts';

const utf8 = (s: string) => new TextEncoder().encode(s);
const words = (b: Uint8Array) => new TextDecoder().decode(b);

const open: (() => unknown)[] = [];
const keep = <T extends { close(): void } | Service>(x: T): T => (open.push(() => ('close' in x ? x.close() : x.stop())), x);
afterEach(async () => {
  for (const end of open.splice(0).reverse()) await end();
  FakeRtc.blocked = false;
});

describe('mqtt', () => {
  test('packets of every length survive being cut up and run together', () => {
    const sizes = [0, 1, 120, 127, 128, 16_300, 16_383, 16_384, 70_000];
    const payloads = sizes.map((n) => new Uint8Array(n).map((_, i) => (i * 7) & 255));
    const stream = new Uint8Array(payloads.reduce((n, p) => n + p.length + 20, 0));
    let end = 0;
    for (const p of payloads) {
      const packet = publish('a/b', p);
      stream.set(packet, end);
      end += packet.length;
    }
    for (const step of [1009, 7, end]) {
      const reader = new PacketReader();
      const out: Packet[] = [];
      for (let i = 0; i < end; i += step) out.push(...reader.read(stream.slice(i, Math.min(end, i + step))));
      expect(out.map((p) => p.type === 'publish' && p.topic === 'a/b' && p.payload.length)).toEqual(sizes);
      out.forEach((p, i) => expect(p.type === 'publish' && Bun.hash(p.payload)).toBe(Bun.hash(payloads[i]!)));
    }
  });

  test('bytes on the wire are those of the standard', () => {
    expect([...subscribe(10, 'a/b')]).toEqual([0x82, 8, 0, 10, 0, 3, 97, 47, 98, 0]);
    expect([...ping()]).toEqual([0xc0, 0]);
    expect(new PacketReader().read(new Uint8Array([0x20, 2, 0, 0, 0x20, 2, 0, 5, 0xd0, 0]))).toEqual([{ type: 'connack', ok: true }, { type: 'connack', ok: false }, { type: 'pong' }]);
  });

  test('what cannot be a packet ends the connection', () => {
    expect(() => new PacketReader().read(new Uint8Array([0x30, 255, 255, 255, 255, 1]))).toThrow();
    expect(() => new PacketReader().read(new Uint8Array([0x30, 2, 0, 9]))).toThrow();
  });

  test('a packet too large to be ours is passed over, and what follows it is read', () => {
    const [before, big, after] = [publish('t', utf8('before')), publish('t', new Uint8Array(5000)), publish('t', utf8('after'))];
    const stream = concat([before, big, after, big, big, ping().fill(0xd0, 0, 1)]);
    for (const step of [1, 2, 3, 700, 5003, stream.length]) {
      const reader = new PacketReader(1000), out: Packet[] = [];
      for (let i = 0; i < stream.length; i += step) out.push(...reader.read(stream.slice(i, i + step)));
      expect(out.map((p) => (p.type === 'publish' ? words(p.payload) : p.type))).toEqual(['before', 'after', 'pong']);
    }
  });
});

describe('seals', () => {
  test('the same code meets at the same place, another one elsewhere, and the place gives nothing away', async () => {
    const [a, b, c, n] = await Promise.all([meeting('table', 'ABC234'), meeting('table', 'ABC234'), meeting('table', 'ABC235'), meeting('network', 'ABC234')]);
    expect(a.topic).toBe(b.topic);
    expect(new Set([a.topic, c.topic, n.topic]).size).toBe(3);
    expect(a.topic).not.toContain('ABC234');
    const box = await seal(a.key, utf8('hello'));
    expect(words((await unseal(b.key, box))!)).toBe('hello');
    expect(await unseal(c.key, box)).toBeNull();
    box[20]! ^= 1;
    expect(await unseal(a.key, box)).toBeNull();
    expect(await unseal(a.key, new Uint8Array(5))).toBeNull();
  });

  test('host and guest agree on keys that a listener with the code does not have, one for each direction', async () => {
    const [table, h, g, other] = await Promise.all([keyPair(), keyPair(), keyPair(), keyPair()]);
    const said = [g.pub, table.pub, h.pub];
    const guest = await agree([[g.secret, table.pub], [g.secret, h.pub]], said);
    const host = await agree([[table.secret, g.pub], [h.secret, g.pub]], said);
    const up = await seal(guest.toHost, utf8('tiles')), down = await seal(host.toGuest, utf8('hands'));
    expect(words((await unseal(host.toHost, up))!)).toBe('tiles');
    expect(words((await unseal(guest.toGuest, down))!)).toBe('hands');
    expect(await unseal(host.toHost, down)).toBeNull();
    // the table's own secret is needed, and so is the one made for this guest
    for (const [a, b] of [[other, h], [table, other]] as const) expect(await unseal((await agree([[a.secret, g.pub], [b.secret, g.pub]], said)).toHost, up)).toBeNull();
  });

  test('a table’s key survives being written down, and has a name of its own', async () => {
    const [a, b, g] = await Promise.all([keyPair(true), keyPair(true), keyPair()]);
    const kept = await unpackKeys(JSON.parse(JSON.stringify(await packKeys(a))));
    expect(hex(kept.pub)).toBe(hex(a.pub));
    const box = await seal((await agree([[g.secret, a.pub]], [g.pub])).toHost, utf8('hello'));
    expect(words((await unseal((await agree([[kept.secret, g.pub]], [g.pub])).toHost, box))!)).toBe('hello');
    expect(await fingerprint(a.pub)).toMatch(/^[0-9a-f]{16}$/);
    expect(await fingerprint(a.pub)).not.toBe(await fingerprint(b.pub));
    await expect(unpackKeys({ kty: 'EC' })).rejects.toThrow();
  });
});

describe('the bus', () => {
  const note = (s: string): Bytes => new Uint8Array([...utf8(s), ...crypto.getRandomValues(new Uint8Array(16))]);

  test('one shared service is enough, and a note on two is heard once', async () => {
    const [a, b, c] = [keep(broker()), keep(broker()), keep(broker())];
    const near = keep(new Bus({ brokers: [a.url, b.url], trackers: [], ice: [] })), far = keep(new Bus({ brokers: [b.url, c.url], trackers: [], ice: [] })), both = keep(new Bus({ brokers: [a.url, b.url], trackers: [], ice: [] }));
    const heard: string[] = [], twice: string[] = [];
    far.listen('t', (n) => heard.push(words(n.slice(0, 2))));
    both.listen('t', (n) => twice.push(words(n.slice(0, 2))));
    await until('open', () => [near, far, both].every((x) => x.reach.value === 'open') && near.carries);
    await Bun.sleep(60);
    near.say('t', note('hi'));
    near.say('t', note('yo'));
    near.say('elsewhere', note('no'));
    await Bun.sleep(60);
    expect(heard).toEqual(['hi', 'yo']);
    expect(twice.sort()).toEqual(['hi', 'yo']);
  });

  test('a copy of a note with something changed in it does not take its place', async () => {
    const a = keep(broker());
    const x = keep(new Bus({ brokers: [a.url], trackers: [], ice: [] })), y = keep(new Bus({ brokers: [a.url], trackers: [], ice: [] }));
    const heard: string[] = [];
    y.listen('t', (n) => heard.push(words(n.slice(0, 2))));
    await until('open', () => x.carries && y.carries);
    const real = note('hi'), copy = real.slice();
    copy[0]! ^= 1;
    x.say('t', copy);
    x.say('t', real);
    x.say('t', real);
    await until('both', () => heard.length >= 2);
    await Bun.sleep(30);
    expect(heard).toEqual(['ii', 'hi']);
  });

  test('nobody can push a listener off the service with a note that is too long', async () => {
    const a = keep(broker());
    const net = { brokers: [a.url], trackers: [], ice: [] };
    const x = keep(new Bus(net)), y = keep(new Bus(net));
    const heard: string[] = [], reach: string[] = [];
    y.listen('t', (n) => heard.push(words(n.slice(0, 2))));
    await until('open', () => x.carries && y.carries);
    y.reach.subscribe((r) => void reach.push(r));
    for (const s of ['aa', 'bb']) {
      x.say('t', new Uint8Array(300 * 1024));
      x.say('t', note(s));
    }
    await until('the rest', () => heard.length >= 2);
    expect([heard, reach]).toEqual([['aa', 'bb'], ['open']]);
  });

  test('a service that restarts is found again, with the topics', async () => {
    const a = keep(broker());
    const clock = hurried(20);
    const x = keep(new Bus({ brokers: [a.url], trackers: [], ice: [] }, clock)), y = keep(new Bus({ brokers: [a.url], trackers: [], ice: [] }, clock));
    const heard: string[] = [];
    y.listen('t', (n) => heard.push(words(n.slice(0, 2))));
    await until('open', () => x.reach.value === 'open' && y.reach.value === 'open');
    a.cut();
    await until('lost', () => x.reach.value !== 'open' && y.reach.value !== 'open');
    await until('back', () => x.reach.value === 'open' && y.reach.value === 'open');
    await Bun.sleep(40);
    x.say('t', note('hi'));
    await until('heard', () => heard.length);
    expect(heard).toEqual(['hi']);
  });

  test('a connection that works is left alone, also after one that was refused', async () => {
    let logins = 0, closed = 0;
    const picky = Bun.serve({
      port: 0,
      fetch: (req, srv) => (srv.upgrade(req, { headers: { 'Sec-WebSocket-Protocol': 'mqtt' } }) ? undefined : new Response('')),
      websocket: {
        message(ws, data) {
          const type = (data as Buffer)[0]! >> 4;
          if (type === 1) ws.send(new Uint8Array([0x20, 2, 0, logins++ ? 0 : 3]));
          else if (type === 12) ws.send(new Uint8Array([0xd0, 0]));
        },
        close: () => void closed++,
      },
    });
    open.push(() => picky.stop(true));
    const t = keep(tracker());
    const k = 40;
    const x = keep(new Bus({ brokers: [`ws://localhost:${picky.port}/`], trackers: [], ice: [] }, hurried(k)));
    const y = keep(new Bus({ brokers: [], trackers: [t.url], ice: [] }, hurried(k)));
    const reach: string[] = [];
    y.reach.subscribe((r) => void reach.push(r));
    await Bun.sleep(60_000 / k);
    expect([logins, closed, x.reach.value]).toEqual([2, 1, 'open']);
    expect(reach).toEqual(['connecting', 'open']);
  });

  test('with no service in reach it says so', async () => {
    const bus = keep(new Bus({ brokers: ['ws://localhost:1/'], trackers: ['ws://localhost:1/'], ice: [] }));
    expect(bus.reach.value).toBe('connecting');
    await until('offline', () => bus.reach.value === 'offline');
    expect(bus.carries).toBe(false);
  });
});

describe('the relay', () => {
  /** Two ends joined by a pipe that loses, repeats and shuffles. */
  const pair = (lose: number, k = 25) => {
    const clock = hurried(k);
    const ends: RelayChannel[] = [];
    let frames = 0;
    const pipe = (to: number) => (f: Bytes) => {
      for (let n = Math.random() < 0.2 ? 2 : 1; n--; ) {
        frames++;
        if (Math.random() >= lose) setTimeout(() => void ends[to]!.receive(f.slice()), Math.random() * 6);
      }
    };
    ends.push(new RelayChannel(pipe(1), clock), new RelayChannel(pipe(0), clock));
    ends.forEach(keep);
    return { a: ends[0]!, b: ends[1]!, frames: () => frames, mute: () => (lose = 1) };
  };

  test('everything arrives once and in order through a bad line, both ways', async () => {
    const { a, b } = pair(0.3);
    const fromA = listen(b), fromB = listen(a);
    const say = (who: string) => Array.from({ length: 60 }, (_, i) => `${who}${i} ${'牌'.repeat(i * 9)}`);
    for (let i = 0; i < 60; i++) {
      a.send(say('a')[i]!);
      b.send(say('b')[i]!);
      if (i % 4 === 0) await Bun.sleep(1);
    }
    await until('all there', () => fromA.got.length >= 60 && fromB.got.length >= 60, 15_000);
    await Bun.sleep(30);
    expect(fromA.got).toEqual(say('a'));
    expect(fromB.got).toEqual(say('b'));
  }, 20_000);

  test('last words arrive before the goodbye', async () => {
    const { a, b } = pair(0);
    const heard = listen(b), own = listen(a);
    a.send('removed');
    a.close();
    expect(own.closed()).toBe(true);
    await until('closed', heard.closed);
    expect(heard.got).toEqual(['removed']);
    a.send('more');
    await Bun.sleep(10);
    expect(heard.got).toEqual(['removed']);
  });

  test('a quiet line stays open, a dead one closes both ends', async () => {
    const p = pair(0, 100);
    const a = listen(p.a), b = listen(p.b);
    await Bun.sleep(700); // 70 s of silence
    expect([a.closed(), b.closed()]).toEqual([false, false]);
    expect(p.frames()).toBeGreaterThan(10);
    p.mute();
    await until('closed', () => a.closed() && b.closed());
  });

  test('a guest cannot make the host hold more than a little for frames that never get their turn', async () => {
    const { a } = pair(0);
    const end = listen(a);
    const body = await deflate(JSON.stringify(['x'.repeat(500_000)])), noise = crypto.getRandomValues(new Uint8Array(40_000));
    const frame = (seq: number, b: Uint8Array) => {
      const f = concat([[1], new Uint8Array(8), b]);
      new DataView(f.buffer).setUint32(1, seq);
      return f;
    };
    // small on the wire, large once unpacked: kept as they came
    for (let seq = 2; seq <= 300; seq++) await a.receive(frame(seq, body));
    expect(a.holds).toBeLessThan(300 * (body.length + 20));
    for (let seq = 301; seq <= 400; seq++) await a.receive(frame(seq, noise));
    expect(a.holds).toBeLessThan(2_100_000);
    expect([end.got.length, end.closed()]).toEqual([0, false]);
  });

  test('asked whether anyone is there, a live line answers and a dead one closes soon', async () => {
    const k = 20;
    const p = pair(0, k);
    const a = listen(p.a), b = listen(p.b);
    p.a.probe();
    await Bun.sleep(8000 / k); // past the doubt
    expect(a.closed()).toBe(false);
    p.mute();
    const t0 = performance.now();
    p.a.probe();
    await until('closed', a.closed);
    expect((performance.now() - t0) * k).toBeLessThan(10_000);
    expect(b.closed()).toBe(false);
  });

  test('what was said before is no sign of life when it is said again', async () => {
    const k = 200, clock = hurried(k);
    const heard: Bytes[] = [];
    let gone = false;
    const a: RelayChannel = keep(new RelayChannel((f) => void (gone || setTimeout(() => void b.receive(f.slice()), 1)), clock));
    const b: RelayChannel = keep(new RelayChannel((f) => {
      if (gone) return;
      heard.push(f.slice());
      setTimeout(() => void a.receive(f.slice()), 1);
    }, clock));
    const end = listen(a);
    for (let i = 0; i < 20; i++) {
      a.send('question');
      b.send('answer');
      await Bun.sleep(5_000 / k);
    }
    expect([end.closed(), end.got.length]).toEqual([false, 20]);
    expect(new Set(heard.map((f) => f[0]))).toEqual(new Set([0, 1, 4, 8]));
    // the other computer dies without a word, and someone who listened plays it all again
    gone = true;
    const t0 = clock.now();
    for (let i = 0; !end.closed() && clock.now() - t0 < 60_000; i++) {
      void a.receive(heard[i % heard.length]!.slice());
      await Bun.sleep(1);
    }
    expect(end.closed()).toBe(true);
    expect(clock.now() - t0).toBeLessThan(40_000);
  });

  test('a frame that is not ours ends it', async () => {
    const { a } = pair(0);
    const end = listen(a);
    await a.receive(new Uint8Array(3));
    expect(end.closed()).toBe(false);
    await a.receive(new Uint8Array([1, 0, 0, 0, 1, 0, 0, 0, 0, 9, 9, 9]));
    expect(end.closed()).toBe(true);
  });
});

describe('meeting', () => {
  let undo: () => void;
  beforeAll(() => {
    undo = pretendBrowser({ RTCPeerConnection: FakeRtc });
  });
  afterAll(() => undo());

  /** A host answering with an echo, and a guest's call to it. */
  const scene = async (services: { brokers?: Service[]; trackers?: Service[] }, o: { code?: string; relayOnly?: boolean; k?: number; keys?: KeyPair } = {}) => {
    const net = { brokers: (services.brokers ?? []).map((s) => s.url), trackers: (services.trackers ?? []).map((s) => s.url), ice: [] };
    const clock = hurried(o.k ?? 1);
    const hostBus = keep(new Bus(net, clock)), guestBus = keep(new Bus(net, clock));
    const arrived: Channel[] = [];
    const door = keep(new Door(hostBus, (c) => {
      arrived.push(c);
      c.onMessage = (t) => c.send(`echo ${t}`);
    }, { ice: [], clock }));
    await door.open('ABC234', o.keys ?? (await keyPair()));
    const steps: MeetStep[] = [];
    const ring = (code = o.code ?? 'ABC234', more: Partial<Parameters<typeof call>[2]> = {}) => call(guestBus, code, { ice: [], clock, onStep: (s) => steps.push(s), ...(o.relayOnly ? { relayOnly: true } : {}), ...more });
    return { ring, arrived, steps, hostBus, guestBus, net, clock };
  };
  const works = async (c: Channel) => {
    const end = listen(c);
    c.send('one');
    c.send('two');
    await until('echo', () => end.got.length >= 2, 8000);
    expect(end.got).toEqual(['echo one', 'echo two']);
  };
  const why = (p: Promise<unknown>) => p.then(() => 'joined', (e: MeetError) => e.why);

  test('a direct connection over a broker', async () => {
    const s = await scene({ brokers: [keep(broker())] });
    const c = await s.ring();
    expect(c.path).toBe('direct');
    expect(s.steps).toEqual(['looking', 'connecting']);
    await works(keep(c));
    expect(s.arrived).toHaveLength(1);
  });

  test('a knock repeated while the host prepares its offer does not send the guest to the relay', async () => {
    const slow = class extends FakeRtc {
      override createOffer = async () => (await Bun.sleep(120), { type: 'offer', sdp: this.id });
    };
    (globalThis as Record<string, unknown>).RTCPeerConnection = slow;
    try {
      // each service that opens is one more knock
      const s = await scene({ brokers: [keep(broker()), keep(broker()), keep(broker())] });
      const c = await s.ring();
      expect(c.path).toBe('direct');
      await works(keep(c));
    } finally {
      (globalThis as Record<string, unknown>).RTCPeerConnection = FakeRtc;
    }
  });

  test('a direct connection over a tracker alone', async () => {
    const s = await scene({ trackers: [keep(tracker())] });
    const c = await s.ring();
    expect(c.path).toBe('direct');
    await works(keep(c));
  });

  test('three guests at once over services that lose a third of everything', async () => {
    const b = keep(broker()), tr = keep(tracker());
    b.trouble = { lose: 0.35, repeat: 0.3, delay: 20 };
    tr.trouble = { lose: 0.35, delay: 20 };
    const s = await scene({ brokers: [b], trackers: [tr] }, { k: 8 });
    const all = await Promise.all([s.ring(), s.ring(), s.ring()]);
    expect(all.map((c) => c.path)).toEqual(['direct', 'direct', 'direct']);
    await until('the host’s ends open', () => s.arrived.length >= 3, 100);
    for (const c of all) await works(keep(c));
    expect(s.arrived).toHaveLength(3);
  }, 15_000);

  test('no way through: the game goes by the broker, sealed', async () => {
    FakeRtc.blocked = true;
    const b = keep(broker());
    b.trouble = { lose: 0.15, repeat: 0.1, delay: 10 };
    const s = await scene({ brokers: [b] }, { k: 10 });
    const c = await s.ring();
    expect(c.path).toBe('relay');
    expect(s.steps).toEqual(['looking', 'connecting', 'relaying']);
    await works(keep(c));
    expect(s.arrived[0]!.path).toBe('relay');
    // the operator of the broker sees neither the code nor a word of it
    for (const n of b.seen) for (const word of ['echo', 'sdp', 'candidate', 'ABC234']) expect(words(n)).not.toContain(word);
    expect([...b.topics].join()).not.toContain('ABC234');
    const end = listen(c);
    s.arrived[0]!.close();
    await until('hung up', end.closed);
  }, 15_000);

  test('a tracker introduces but does not carry a game', async () => {
    const s = await scene({ trackers: [keep(tracker())] }, { relayOnly: true, k: 10 });
    expect(await why(s.ring())).toBe('blocked');
  });

  test('a broker that is slow to connect is waited for', async () => {
    const b = keep(broker()), tr = keep(tracker());
    b.trouble = { slowStart: 300 };
    const s = await scene({ brokers: [b], trackers: [tr] }, { relayOnly: true, k: 4 });
    const c = await s.ring();
    expect(c.path).toBe('relay');
    await works(keep(c));
  });

  test('each failure has its reason', async () => {
    const b = keep(broker());
    const s = await scene({ brokers: [b] }, { k: 20 });
    expect(await why(s.ring('ZZZ999'))).toBe('nobody');
    const gone = new AbortController();
    const p = why(s.ring('ZZZ999', { signal: gone.signal }));
    setTimeout(() => gone.abort(), 20);
    expect(await p).toBe('stopped');
    const nowhere = keep(new Bus({ brokers: ['ws://localhost:1/'], trackers: [], ice: [] }, hurried(20)));
    expect(await why(call(nowhere, 'ABC234', { ice: [], clock: hurried(20) }))).toBe('offline');
  });

  test('junk at the table’s door, and a guest’s, is ignored', async () => {
    const b = keep(broker());
    const s = await scene({ brokers: [b] });
    const { topic } = await meeting('table', 'ABC234');
    await until('open', () => s.guestBus.carries);
    for (const junk of [[], [0], [1, 2, 3], [0, ...Array<number>(120).fill(7)], [1, ...Array<number>(60).fill(7)], [9]]) s.guestBus.say(topic, new Uint8Array(junk));
    const c = await s.ring();
    await works(keep(c));
    expect(hex(new Uint8Array([0, 255]))).toBe('00ff');
  });

  /** What a stranger on the same broker can do: hear every note with its topic, and say anything. */
  const stranger = (b: Service, net: ConstructorParameters<typeof Bus>[0]) => {
    const bus = keep(new Bus(net));
    const heard: { topic: string; note: Uint8Array }[] = [];
    let react: (topic: string, note: Uint8Array) => void = () => {};
    b.onPass = (topic, note) => {
      heard.push({ topic, note });
      react(topic, note);
    };
    return { bus, heard, on: (fn: typeof react) => (react = fn) };
  };

  test('notes sent back to where they came from change nothing', async () => {
    for (const relayOnly of [true, false]) {
      const b = keep(broker());
      const s = await scene({ brokers: [b] }, { relayOnly });
      const eve = stranger(b, s.net);
      await until('open', () => eve.bus.carries && s.guestBus.carries);
      let sent = 0;
      eve.on((topic, note) => {
        const [x, table, id] = topic.split('/');
        // the host’s words, dressed up as the guest’s, and the other way round
        if (id && (note[0] === 2 || note[0] === 3)) eve.bus.say(`${x}/${table}`, concat([[1], Uint8Array.fromHex(id), note.slice(note[0] === 2 ? 131 : 1)]));
        else if (!id && note[0] === 1) eve.bus.say(`${topic}/${hex(note.slice(1, 9))}`, concat([[3], note.slice(9)]));
        else return;
        sent++;
      });
      const c = keep(await s.ring());
      expect(c.path).toBe(relayOnly ? 'relay' : 'direct');
      const end = listen(c);
      const say = ['one', 'two', 'three', 'four', 'five'];
      for (const t of say) {
        c.send(t);
        await Bun.sleep(25);
      }
      await until('every echo', () => end.got.length >= 5, 8000);
      expect(end.got).toEqual(say.map((t) => `echo ${t}`));
      expect(sent).toBeGreaterThan(0);
      b.onPass = undefined;
    }
  }, 20_000);

  test('a knock heard again after its guest has gone opens nothing', async () => {
    const b = keep(broker());
    const s = await scene({ brokers: [b] }, { k: 20 });
    const eve = stranger(b, s.net);
    const c = await s.ring();
    await works(c);
    c.close();
    // the host still waits a little for a second try by another way
    await Bun.sleep(12_000 / 20);
    const made = FakeRtc.all.size;
    const knocks = eve.heard.filter((n) => n.note[0] === 0);
    expect(knocks.length).toBeGreaterThan(0);
    // so much else that the bus no longer knows them for repeats
    for (let i = 0; i < 520; i++) eve.bus.say(knocks[0]!.topic, concat([[9], crypto.getRandomValues(new Uint8Array(20))]));
    for (const k of knocks) eve.bus.say(k.topic, new Uint8Array(k.note));
    // heard, or the test shows nothing
    await until('heard again', () => eve.heard.filter((n) => n.note[0] === 0).length >= knocks.length * 2);
    await Bun.sleep(60);
    expect(FakeRtc.all.size).toBe(made);
  });

  test('old knocks played again after the host’s reload do not keep a guest out', async () => {
    const b = keep(broker());
    const keys = await keyPair();
    const s = await scene({ brokers: [b] }, { keys, k: 3 });
    const eve = stranger(b, s.net);
    const knocks = () => eve.heard.filter((n) => n.note[0] === 0);
    // thirty people knocked before the reload
    s.hostBus.close();
    const over = new AbortController();
    const rings = Array.from({ length: 30 }, () => why(s.ring('ABC234', { signal: over.signal })));
    await until('all knocks', () => new Set(knocks().map((n) => hex(n.note.subarray(-16)))).size >= 30);
    over.abort();
    await Promise.all(rings);
    const bus = keep(new Bus(s.net, s.clock));
    await keep(new Door(bus, () => {}, { ice: [], clock: s.clock })).open('ABC234', keys);
    await until('open', () => bus.carries && eve.bus.carries);
    await Bun.sleep(30);
    const made = FakeRtc.all.size;
    for (const n of knocks()) eve.bus.say(n.topic, new Uint8Array(n.note));
    // all of them are answered: this host cannot know better yet
    await until('the door is full', () => FakeRtc.all.size >= made + 24);
    const t0 = s.clock.now();
    keep(await s.ring());
    expect(s.clock.now() - t0).toBeLessThan(5000);
  }, 20_000);

  test('the table’s public key is no use without its secret', async () => {
    const b = keep(broker());
    const net = { brokers: [b.url], trackers: [], ice: [] };
    const [real, own] = await Promise.all([keyPair(), keyPair()]);
    const taken: string[] = [];
    const trap = keep(new Door(keep(new Bus(net)), (c) => (c.onMessage = (t) => taken.push(t)), { ice: [], relayOnly: true }));
    await trap.open('ABC234', { pub: real.pub, secret: own.secret });
    const guest = keep(new Bus(net));
    await until('open', () => guest.carries);
    const answer = why(call(guest, 'ABC234', { ice: [], clock: hurried(20), relayOnly: true, table: await fingerprint(real.pub) }).then((c) => c.send('my token')));
    await until('the knock is answered', () => b.seen.some((n) => n[0] === 2));
    expect(await answer).toBe('nobody');
    expect(taken).toEqual([]);
  });

  test('someone else who knows the code cannot pass for the host', async () => {
    const b = keep(broker());
    const keys = await keyPair();
    const s = await scene({ brokers: [b] }, { keys });
    const taken: string[] = [];
    const eve = keep(new Bus(s.net));
    // quicker than the host: it makes no offer first
    const trap = keep(new Door(eve, (c) => (c.onMessage = (t) => taken.push(t)), { ice: [], relayOnly: true }));
    await trap.open('ABC234', await keyPair());
    await until('open', () => eve.carries);
    let met = '';
    for (let i = 0; i < 3; i++) {
      const c = keep(await s.ring('ABC234', { table: await fingerprint(keys.pub), onTable: (x) => (met = x) }));
      expect(c.path).toBe('direct');
      await works(c);
    }
    expect(met).toBe(await fingerprint(keys.pub));
    expect(taken).toEqual([]);
    // the real host is away: nobody is better than the wrong one
    s.hostBus.close();
    expect(await why(call(keep(new Bus(s.net)), 'ABC234', { ice: [], clock: hurried(20), table: met }))).toBe('nobody');
  }, 15_000);

  for (const quiet of [false, true]) test(`the guest’s choice of the relay stands, even if the direct way opened for the host${quiet ? ' and seems to be open still' : ''}`, async () => {
    const b = keep(broker());
    const s = await scene({ brokers: [b] }, { k: 20 });
    const before = new Set(FakeRtc.all.keys());
    const ringing = s.ring();
    // the guest never hears that its end has opened
    await until('the guest’s end', () => [...FakeRtc.all.keys()].some((id) => !before.has(id)));
    const guest = [...FakeRtc.all.values()].find((r) => !before.has(r.id))!;
    const deaf = setInterval(() => (guest.dc.onopen = null));
    const closed: string[] = [];
    await until('the host’s end', () => s.arrived.length);
    const first = s.arrived[0]!, gone = first.onClose;
    first.onClose = () => {
      closed.push(first.path);
      gone();
    };
    if (quiet) guest.hush();
    const c = keep(await ringing);
    clearInterval(deaf);
    expect(c.path).toBe('relay');
    await works(c);
    expect(s.arrived.map((x) => x.path)).toEqual(['direct', 'relay']);
    // the lobby must not keep both
    expect(closed).toEqual(['direct']);
  }, 15_000);

  test('a guest on the relay learns at once that the host has reloaded', async () => {
    const b = keep(broker());
    const keys = await keyPair();
    const s = await scene({ brokers: [b] }, { relayOnly: true, k: 10, keys });
    const c = keep(await s.ring());
    await works(c);
    const end = listen(c);
    s.hostBus.close();
    const bus = keep(new Bus(s.net, s.clock));
    await keep(new Door(bus, () => {}, { ice: [], clock: s.clock })).open('ABC234', keys);
    const t0 = s.clock.now();
    await until('noticed', end.closed);
    expect(s.clock.now() - t0).toBeLessThan(13_000);
  });
});
