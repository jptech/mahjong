/**
 * Tables on your own network, found without a code. Everyone behind one router has the same public
 * address, which a STUN server tells them. It makes the secret of a place to meet (seal.ts): hosts
 * answer there to anyone who asks. Strangers share an address too, on mobile networks and in large
 * offices, so a host can keep a table off the list.
 */
import { VARIANTS, type VariantId } from '@mahjong/engine';
import { cleanName, type TableInfo } from '@mahjong/protocol';
import { cleanAvatar, isValidCode, networkOf } from '@mahjong/server/util';
import type { Bus } from './bus.ts';
import { canConnect } from './rtc.ts';
import { canSeal, meeting, seal, unseal, type Bytes, type Meeting } from './seal.ts';

type Word = { t: 'seek' } | { t: 'here'; table: TableInfo } | { t: 'gone'; code: string };

/** The networks named by a browser's own candidates: an IPv4 address, or the /64 of an IPv6 one. */
export function networksIn(candidates: { candidate?: string }[]): string[] {
  const out = new Set<string>();
  for (const { candidate = '' } of candidates) {
    const f = candidate.split(' ');
    const address = f[4] ?? '', type = f[f.indexOf('typ') + 1];
    if (!address || address.endsWith('.local') || (type !== 'srflx' && !(type === 'host' && address.includes(':')))) continue;
    const network = networkOf(address);
    if (network !== 'local') out.add(network);
  }
  return [...out];
}

/** Ask a STUN server what we look like from outside. Empty when that cannot be found out. */
async function networks(ice: RTCIceServer[]): Promise<string[]> {
  if (!canConnect()) return [];
  const pc = new RTCPeerConnection({ iceServers: ice });
  try {
    const found: RTCIceCandidate[] = [];
    pc.createDataChannel('');
    const done = new Promise<void>((resolve) => {
      setTimeout(resolve, 4000);
      pc.onicecandidate = (e) => {
        if (!e.candidate) resolve();
        else {
          found.push(e.candidate);
          // the other servers have nothing to add
          if (e.candidate.type === 'srflx') setTimeout(resolve, 300);
        }
      };
    });
    await pc.setLocalDescription(await pc.createOffer());
    await done;
    return networksIn(found);
  } catch {
    return [];
  } finally {
    pc.close();
  }
}

let here: { at: number; places: Promise<Meeting[]> } | null = null;
/** Where people on this network meet. A laptop may have moved since the last time. */
async function places(ice: RTCIceServer[]): Promise<Meeting[]> {
  if (!here || Date.now() - here.at > 60_000) {
    here = { at: Date.now(), places: canSeal() ? networks(ice).then((ns) => Promise.all(ns.slice(0, 3).map((n) => meeting('network', n)))) : Promise.resolve([]) };
  }
  const now = here, all = await now.places;
  // nobody could say what our address is: ask again the next time
  if (!all.length && here === now) here = null;
  return all;
}
const ASK_AGAIN = 20_000;

const isVariant = (x: unknown): x is VariantId => typeof x === 'string' && Object.hasOwn(VARIANTS, x);

function readTable(x: unknown): TableInfo | null {
  if (typeof x !== 'object' || x === null) return null;
  const t = x as Record<string, unknown>;
  const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 4;
  if (typeof t.code !== 'string' || !isValidCode(t.code) || typeof t.host !== 'string' || typeof t.avatar !== 'string') return null;
  if (!isVariant(t.variant) || !count(t.seats) || !count(t.open)) return null;
  if (t.phase !== 'lobby' && t.phase !== 'playing' && t.phase !== 'finished') return null;
  return { code: t.code, host: cleanName(t.host), avatar: cleanAvatar(t.avatar), variant: t.variant, seats: t.seats, open: t.open, phase: t.phase };
}

export function readWord(text: string): Word | null {
  try {
    const m = JSON.parse(text) as Record<string, unknown> | null;
    if (m?.t === 'seek') return { t: 'seek' };
    if (m?.t === 'gone' && typeof m.code === 'string') return { t: 'gone', code: m.code };
    const table = m?.t === 'here' ? readTable(m.table) : null;
    return table && { t: 'here', table };
  } catch {
    return null;
  }
}

/** Hear and speak wherever people on this network meet. */
class Square {
  private stops: (() => void)[] = [];
  private places: Meeting[] = [];
  private closed = false;
  private again: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly bus: Bus,
    private readonly where: () => Promise<Meeting[]>,
    private readonly heard: (w: Word) => void,
    private readonly ready: () => void,
  ) {
    void this.settle();
  }

  private async settle(): Promise<void> {
    const all = await this.where();
    if (this.closed) return;
    if (!all.length) {
      this.again = setTimeout(() => void this.settle(), ASK_AGAIN);
      return;
    }
    this.places = all;
    for (const p of all) this.stops.push(this.bus.listen(p.topic, (note) => void this.hear(p, note), true));
    this.stops.push(this.bus.onOpen((c) => c.broadcast && this.ready()));
  }

  private async hear(p: Meeting, note: Bytes): Promise<void> {
    const text = await unseal(p.key, note);
    const word = text && readWord(new TextDecoder().decode(text));
    if (word && !this.closed) this.heard(word);
  }

  async say(w: Word): Promise<void> {
    const text = new TextEncoder().encode(JSON.stringify(w));
    for (const p of this.places) this.bus.broadcast(p.topic, await seal(p.key, text));
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.again);
    for (const fn of this.stops) fn();
  }
}

/** Shows a hosted table to the host's network for as long as `table` gives one. */
export class Beacon {
  private readonly square: Square;
  private shown: string | null = null;
  private wait: ReturnType<typeof setTimeout> | null = null;

  constructor(bus: Bus, ice: RTCIceServer[], private readonly table: () => TableInfo | null, where = () => places(ice)) {
    this.square = new Square(bus, where, (w) => w.t === 'seek' && this.answer(), () => this.answer());
  }

  /** The table has changed, or someone asked. Several at once get one answer. */
  answer(): void {
    this.wait ??= setTimeout(() => {
      this.wait = null;
      const table = this.table();
      if (table) void this.square.say({ t: 'here', table });
      else if (this.shown) void this.square.say({ t: 'gone', code: this.shown });
      this.shown = table?.code ?? null;
    }, 150);
  }

  close(): void {
    if (this.wait) clearTimeout(this.wait);
    if (this.shown) void this.square.say({ t: 'gone', code: this.shown });
    this.square.close();
  }
}

const ASK_EVERY = 8000;
const FORGET_AFTER = 20_000;

/** Keeps `show` up to date with the tables on this network, until stopped. */
export function lookAround(bus: Bus, ice: RTCIceServer[], show: (tables: TableInfo[]) => void, where = () => places(ice), every = ASK_EVERY): () => void {
  const seen = new Map<string, { table: TableInfo; at: number }>();
  const tell = () => show([...seen.values()].map((x) => x.table).sort((a, b) => a.code.localeCompare(b.code)));
  const square = new Square(bus, where, (w) => {
    if (w.t === 'here') seen.set(w.table.code, { table: w.table, at: Date.now() });
    else if (w.t !== 'gone' || !seen.delete(w.code)) return;
    tell();
  }, () => void square.say({ t: 'seek' }));
  const timer = setInterval(() => {
    const old = [...seen].filter(([, x]) => Date.now() - x.at > FORGET_AFTER);
    for (const [code] of old) seen.delete(code);
    if (old.length) tell();
    void square.say({ t: 'seek' });
  }, every);
  return () => {
    clearInterval(timer);
    square.close();
  };
}
