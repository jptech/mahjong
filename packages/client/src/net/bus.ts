/**
 * One place to pass notes, made of every public service the page can reach. A note goes out on all
 * of them and is heard once, from whichever brings it first, so any one that two players share will
 * do. Notes can be lost, and arrive in any order.
 */
import { signal } from '@preact/signals';
import { realScheduler, type Scheduler } from '@mahjong/host';
import { awakeClock } from './awake.ts';
import { Broker, Tracker, type Carrier } from './carriers.ts';
import { netConfig, type NetConfig } from './config.ts';
import { hex, type Bytes } from './seal.ts';

/** `via` is the service a note came by: the quickest way back. */
type Listener = (note: Bytes, via: Carrier) => void;

export class Bus {
  /** Whether any service can be reached. 'offline' after all have failed once. */
  readonly reach = signal<'connecting' | 'open' | 'offline'>('connecting');
  private readonly carriers: Carrier[] = [];
  private readonly listeners = new Map<string, Listener>();
  /** The latest notes, by the tag each ends in. */
  private readonly seen = new Map<string, Bytes>();
  private readonly failed = new Set<Carrier>();
  private readonly opened = new Set<(c: Carrier) => void>();
  private readonly wasOpen = new Set<Carrier>();
  private readonly online = () => this.wake();
  /** A page that slept may find its connections dead without having been told. */
  private readonly visible = () => document.visibilityState === 'visible' && this.wake();

  constructor(config: NetConfig = netConfig(), clock: Scheduler = realScheduler) {
    const add = (make: (events: { note(topic: string, note: Bytes): void; change(): void }) => Carrier) => {
      // the events can only come after the constructor has returned
      const carrier: Carrier = make({ note: (topic, note) => this.hear(topic, note, carrier), change: () => this.changed(carrier) });
      this.carriers.push(carrier);
    };
    for (const url of config.brokers) add((events) => new Broker(url, events, clock));
    for (const url of config.trackers) add((events) => new Tracker(url, events, clock));
    if (!this.carriers.length) this.reach.value = 'offline';
    if (typeof window !== 'undefined') window.addEventListener('online', this.online);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.visible);
  }

  private changed(c: Carrier): void {
    if (c.open) {
      this.failed.delete(c);
      if (!this.wasOpen.has(c)) {
        this.wasOpen.add(c);
        for (const fn of [...this.opened]) fn(c);
      }
    } else {
      this.wasOpen.delete(c);
      this.failed.add(c);
    }
    this.reach.value = this.carriers.some((x) => x.open) ? 'open' : this.failed.size >= this.carriers.length ? 'offline' : 'connecting';
  }

  private hear(topic: string, note: Bytes, via: Carrier): void {
    const fn = this.listeners.get(topic);
    if (!fn) return;
    // a sealed note ends in a tag like no other, unless a stranger has copied it
    const tag = hex(note.subarray(-16)), before = this.seen.get(tag);
    if (before && before.length === note.length && before.every((b, i) => b === note[i])) return;
    this.seen.set(tag, note);
    if (this.seen.size > 500) this.seen.delete(this.seen.keys().next().value!);
    fn(note, via);
  }

  /** One listener to a topic. With `broadcast`, only where others can listen to it too. */
  listen(topic: string, fn: Listener, broadcast = false): () => void {
    this.listeners.set(topic, fn);
    const by = this.carriers.filter((c) => c.broadcast || !broadcast);
    for (const c of by) c.listen(topic);
    return () => {
      if (this.listeners.get(topic) !== fn) return;
      this.listeners.delete(topic);
      for (const c of by) c.unlisten(topic);
    };
  }

  /** Pass a note on by one service, or by all of them. */
  say(topic: string, note: Bytes, via?: Carrier): void {
    if (via?.open) return via.say(topic, note);
    for (const c of this.carriers) if (c.open) c.say(topic, note);
  }

  /** Say something wherever everyone listening hears it. */
  broadcast(topic: string, note: Bytes): void {
    for (const c of this.carriers) if (c.open && c.broadcast) c.say(topic, note);
  }

  /** Whether game traffic can go this way at all. */
  get carries(): boolean {
    return this.carriers.some((c) => c.open && c.broadcast);
  }

  /** Called for every service that is open, now and later. */
  onOpen(fn: (c: Carrier) => void): () => void {
    this.opened.add(fn);
    for (const c of this.carriers) if (c.open) fn(c);
    return () => this.opened.delete(fn);
  }

  /** Try the services that are down now rather than later, and ask the others for a sign of life. */
  wake(): void {
    for (const c of this.carriers) c.wake();
  }

  close(): void {
    if (typeof window !== 'undefined') window.removeEventListener('online', this.online);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.visible);
    this.listeners.clear();
    this.opened.clear();
    for (const c of this.carriers) c.close();
  }
}

let shared: { bus: Bus; users: number; closing: ReturnType<typeof setTimeout> | null } | null = null;

/** The page's own bus: connected while something uses it, and a little longer. */
export function useBus(): { bus: Bus; release: () => void } {
  shared ??= { bus: new Bus(netConfig(), awakeClock()), users: 0, closing: null };
  const own = shared;
  if (own.closing) clearTimeout(own.closing);
  own.closing = null;
  own.users++;
  let used = true;
  return {
    bus: own.bus,
    release: () => {
      if (!used) return;
      used = false;
      if (--own.users) return;
      own.closing = setTimeout(() => {
        own.bus.close();
        if (shared === own) shared = null;
      }, 15_000);
    },
  };
}
