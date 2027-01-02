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
import { RelayChannel } from '../src/net/relay.ts';
import { agree, hex, keyPair, meeting, seal, unseal, type Bytes } from '../src/net/seal.ts';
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
    expect(() => new PacketReader(100).read(new Uint8Array([0x30, 200, 1]))).toThrow();
    expect(() => new PacketReader().read(new Uint8Array([0x30, 2, 0, 9]))).toThrow();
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

  test('host and guest agree on a key that a listener with the code does not have', async () => {
    const [g, h, other] = await Promise.all([keyPair(), keyPair(), keyPair()]);
    const box = await seal(await agree(g.secret, h.pub, g.pub, h.pub), utf8('tiles'));
    expect(words((await unseal(await agree(h.secret, g.pub, g.pub, h.pub), box))!)).toBe('tiles');
    expect(await unseal(await agree(other.secret, g.pub, g.pub, h.pub), box)).toBeNull();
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
    const p = pair(0, 400);
    const a = listen(p.a), b = listen(p.b);
    await Bun.sleep(400); // 160 s of silence
    expect([a.closed(), b.closed()]).toEqual([false, false]);
    expect(p.frames()).toBeGreaterThan(10);
    p.mute();
    await until('closed', () => a.closed() && b.closed());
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
  const scene = async (services: { brokers?: Service[]; trackers?: Service[] }, o: { code?: string; relayOnly?: boolean; k?: number } = {}) => {
    const net = { brokers: (services.brokers ?? []).map((s) => s.url), trackers: (services.trackers ?? []).map((s) => s.url), ice: [] };
    const clock = hurried(o.k ?? 1);
    const hostBus = keep(new Bus(net, clock)), guestBus = keep(new Bus(net, clock));
    const arrived: Channel[] = [];
    const door = keep(new Door(hostBus, (c) => {
      arrived.push(c);
      c.onMessage = (t) => c.send(`echo ${t}`);
    }, { ice: [], clock }));
    await door.open('ABC234');
    const steps: MeetStep[] = [];
    const ring = (code = o.code ?? 'ABC234', signal?: AbortSignal) => call(guestBus, code, { ice: [], clock, onStep: (s) => steps.push(s), ...(o.relayOnly ? { relayOnly: true } : {}), ...(signal ? { signal } : {}) });
    return { ring, arrived, steps, hostBus, guestBus };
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
    const p = why(s.ring('ZZZ999', gone.signal));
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
});
