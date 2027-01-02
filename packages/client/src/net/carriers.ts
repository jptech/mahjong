/**
 * The two kinds of public service that can carry a sealed note from one browser to another. Each
 * keeps its own connection, comes back by itself after a drop, and loses whatever was said in the
 * meantime: whoever needs an answer asks again (meet.ts, relay.ts).
 */
import type { Scheduler } from '@mahjong/host';
import { connect, PacketReader, ping, publish, subscribe, unsubscribe } from './mqtt.ts';
import type { Bytes } from './seal.ts';

export interface Carrier {
  /** Ready to carry. */
  readonly open: boolean;
  /** Any number of people can listen to a topic, and it may be used for more than introductions. */
  readonly broadcast: boolean;
  listen(topic: string): void;
  unlisten(topic: string): void;
  say(topic: string, note: Bytes): void;
  /** Try again now, e.g. when the network is back. */
  wake(): void;
  close(): void;
}

export interface CarrierEvents {
  note(topic: string, note: Bytes): void;
  /** Opened, closed, or failed to open. */
  change(): void;
}

const RETRY_MAX = 30_000;

/** A WebSocket that reconnects. Subclasses say hello, read and keep it alive. */
abstract class Socket implements Carrier {
  abstract readonly broadcast: boolean;
  protected readonly topics = new Set<string>();
  protected ws: WebSocket | null = null;
  private up = false;
  private tries = 0;
  private retry: unknown = null;
  /** A blocked address can leave a socket hanging for minutes. */
  private limit: unknown = null;
  private done = false;

  constructor(
    private readonly url: string,
    private readonly protocol: string | undefined,
    protected readonly events: CarrierEvents,
    protected readonly clock: Scheduler,
  ) {
    this.dial();
  }

  protected abstract greet(ws: WebSocket): void;
  protected abstract read(data: unknown): void;
  protected abstract rest(): void;
  abstract say(topic: string, note: Bytes): void;
  protected abstract joined(topic: string): void;
  protected abstract left(topic: string): void;
  /** The network may have changed under an open socket: find out. */
  protected abstract check(): void;

  get open(): boolean {
    return this.up;
  }

  private dial(): void {
    if (this.done || this.ws) return;
    let ws: WebSocket;
    try {
      ws = this.protocol ? new WebSocket(this.url, this.protocol) : new WebSocket(this.url);
    } catch {
      return this.lost();
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.limit = this.clock.setTimeout(() => this.drop(), 12_000);
    ws.onopen = () => this.ws === ws && this.greet(ws);
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      try {
        this.read(e.data);
      } catch {
        this.drop();
      }
    };
    ws.onclose = ws.onerror = () => this.ws === ws && this.drop();
  }

  /** The service said yes. */
  protected ready(): void {
    if (this.up) return;
    this.up = true;
    this.tries = 0;
    this.clock.clearTimeout(this.limit);
    for (const topic of this.topics) this.joined(topic);
    this.events.change();
  }

  /** Give up on this socket and get another. */
  protected drop(): void {
    const ws = this.ws;
    this.ws = null;
    this.clock.clearTimeout(this.limit);
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      // closing one that is still connecting only adds a console warning, but it must not stay
      ws.close();
    }
    this.lost();
  }

  private lost(): void {
    const was = this.up;
    this.up = false;
    this.rest();
    if (this.done) return;
    this.clock.clearTimeout(this.retry);
    const wait = Math.min(RETRY_MAX, 1000 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6);
    this.retry = this.clock.setTimeout(() => this.dial(), wait);
    if (was || this.tries === 1) this.events.change();
  }

  wake(): void {
    if (this.done) return;
    if (this.ws) return this.up ? this.check() : undefined;
    this.clock.clearTimeout(this.retry);
    this.tries = 0;
    this.dial();
  }

  listen(topic: string): void {
    this.topics.add(topic);
    if (this.up) this.joined(topic);
  }

  unlisten(topic: string): void {
    if (this.topics.delete(topic) && this.up) this.left(topic);
  }

  protected send(data: string | Bytes): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(data);
  }

  close(): void {
    this.done = true;
    this.clock.clearTimeout(this.retry);
    this.drop();
  }
}

const KEEP_ALIVE = 60;

export class Broker extends Socket {
  readonly broadcast = true;
  private reader = new PacketReader();
  private packetId = 0;
  private timer: unknown = null;
  private heard = true;
  private readonly login: { user: string; password: string } | undefined;

  constructor(address: string, events: CarrierEvents, clock: Scheduler) {
    const url = new URL(address);
    const login = url.username ? { user: decodeURIComponent(url.username), password: decodeURIComponent(url.password) } : undefined;
    url.username = url.password = '';
    super(url.href, 'mqtt', events, clock);
    this.login = login;
  }

  protected greet(): void {
    this.reader = new PacketReader();
    this.send(connect(`mj${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`, KEEP_ALIVE, this.login));
  }

  protected read(data: unknown): void {
    if (!(data instanceof ArrayBuffer)) return;
    this.heard = true;
    for (const p of this.reader.read(new Uint8Array(data))) {
      if (p.type === 'publish') this.events.note(p.topic, p.payload);
      else if (p.type === 'connack') {
        if (!p.ok) return this.drop();
        this.beat();
        this.ready();
      }
    }
  }

  private beat(patience = (KEEP_ALIVE * 1000) / 2): void {
    this.clock.clearTimeout(this.timer);
    this.heard = false;
    this.send(ping());
    this.timer = this.clock.setTimeout(() => (this.heard ? this.beat() : this.drop()), patience);
  }
  protected check(): void {
    this.beat(5000);
  }

  protected rest(): void {
    this.clock.clearTimeout(this.timer);
  }

  private nextId(): number {
    return (this.packetId = (this.packetId % 65535) + 1);
  }
  protected joined(topic: string): void {
    this.send(subscribe(this.nextId(), topic));
  }
  protected left(topic: string): void {
    this.send(unsubscribe(this.nextId(), topic));
  }

  say(topic: string, note: Bytes): void {
    this.send(publish(topic, note));
  }
}

/** How many members of a swarm hear a guest: the host, and any others who are calling just then. */
const HEARD_BY = 4;

interface TrackerMessage {
  peer_id?: string;
  info_hash?: string;
  offer_id?: string;
  offer?: { sdp?: unknown };
  answer?: { sdp?: unknown };
  interval?: number;
}

/**
 * A WebTorrent tracker, used for what it does: passing connection offers to the members of a swarm,
 * and one answer to each back to whoever made it. A table is a swarm. The topic `mj1/<table>` is the
 * host's and `mj1/<table>/<guest>` a guest's, so a guest speaks in offers and the host in answers.
 */
export class Tracker extends Socket {
  readonly broadcast = false;
  private timer: unknown = null;
  /** The latest unanswered offer of each guest, by its topic. */
  private offers = new Map<string, { peer: string; offer: string }>();

  constructor(url: string, events: CarrierEvents, clock: Scheduler) {
    super(url, undefined, events, clock);
  }

  protected greet(): void {
    // a tracker has no greeting of its own
    this.ready();
  }

  private announce(topic: string, more: object): void {
    const [, table = '', guest] = topic.split('/');
    this.send(JSON.stringify({
      action: 'announce', info_hash: table.slice(0, 20), peer_id: guest ? `mjg-${guest}` : `mjh-${table.slice(16)}`,
      uploaded: 0, downloaded: 0, left: 1, ...more,
    }));
  }

  protected joined(topic: string): void {
    this.announce(topic, { event: 'started', numwant: 0, offers: [] });
    this.beat(120);
  }
  protected left(topic: string): void {
    this.announce(topic, { event: 'stopped', numwant: 0, offers: [] });
  }

  /** Members who fall silent are forgotten. */
  private beat(seconds: number): void {
    this.clock.clearTimeout(this.timer);
    this.timer = this.clock.setTimeout(() => {
      this.check();
      this.beat(seconds);
    }, seconds * 1000);
  }
  protected check(): void {
    for (const topic of this.topics) this.announce(topic, { numwant: 0, offers: [] });
  }

  protected rest(): void {
    this.clock.clearTimeout(this.timer);
    this.offers.clear();
  }

  protected read(data: unknown): void {
    if (typeof data !== 'string' || data.length > 64 * 1024) return;
    const m = JSON.parse(data) as TrackerMessage;
    if (typeof m.interval === 'number' && m.interval >= 20 && m.interval < 1800) this.beat(m.interval);
    const sdp = m.offer?.sdp ?? m.answer?.sdp;
    if (typeof sdp !== 'string' || typeof m.peer_id !== 'string') return;
    for (const topic of this.topics) {
      const [, table = '', guest] = topic.split('/');
      // the host hears offers, a guest hears answers
      if (!table.startsWith(m.info_hash ?? table) || !!guest !== !!m.answer) continue;
      if (m.offer && typeof m.offer_id === 'string' && m.peer_id.startsWith('mjg-')) {
        this.offers.set(`mj1/${table}/${m.peer_id.slice(4)}`, { peer: m.peer_id, offer: m.offer_id });
        if (this.offers.size > 50) this.offers.delete(this.offers.keys().next().value!);
      }
      const note = fromBase64(sdp);
      if (note) this.events.note(topic, note);
    }
  }

  say(topic: string, note: Bytes): void {
    const sdp = toBase64(note);
    const [, table, guest] = topic.split('/');
    if (guest) {
      const o = this.offers.get(topic);
      if (!o) return; // the guest will ask again, and bring an offer to answer
      this.offers.delete(topic);
      this.announce(`mj1/${table}`, { to_peer_id: o.peer, offer_id: o.offer, answer: { type: 'answer', sdp } });
      return;
    }
    const mine = [...this.topics].find((t) => t.startsWith(`${topic}/`));
    if (!mine) return;
    this.announce(mine, { numwant: HEARD_BY, offers: Array.from({ length: HEARD_BY }, () => ({ offer_id: crypto.randomUUID().replaceAll('-', '').slice(0, 20), offer: { type: 'offer', sdp } })) });
  }
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
}
export function fromBase64(s: string): Bytes | null {
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
