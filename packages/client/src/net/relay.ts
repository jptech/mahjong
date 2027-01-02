/**
 * A table without a direct connection: some networks let no browser through, and then the game's
 * messages travel sealed over the same brokers that introduced the two. Brokers promise nothing, so
 * every frame is numbered, acknowledged, put in order and sent again until it has arrived. A hand
 * comes to 30–140 KB for each guest, after compression.
 */
import { realScheduler, type Scheduler } from '@mahjong/host';
import { MAX_FRAME, type Channel } from './channel.ts';
import type { Bytes } from './seal.ts';

const DATA = 1, FIN = 2, PING = 4, PONG = 8;
const HEAD = 9;
/** Messages that belong together leave in one frame. */
const GATHER = 12;
/** How long to wait for an acknowledgement before the first round trips have been timed, and its limits after. */
const RESEND_FIRST = 1200;
const RESEND_MIN = 350;
const RESEND_MAX = 6000;
/** Something is said at least this often, so that silence means the other end is gone. */
const BEAT = 5000;
const SILENT_BEATS = 4;
/** When there is doubt, how long the other end has to show itself, at the least. */
const DOUBT = 2500;
const MAX_WAITING = 400;
/** Bytes kept for frames whose turn has not come. They stay packed: a small one can hold a lot. */
const MAX_HELD = 2 * 1024 * 1024;
/** How long a goodbye waits for what was said before it. */
const LAST_WORDS = 3000;

export async function deflate(text: string): Promise<Bytes> {
  return new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}

/** Throws when it is not deflated text, or longer than `max`. */
export async function inflate(data: Bytes, max: number): Promise<string> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Bytes[] = [];
  for (let size = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) return await new Blob(parts).text();
    if ((size += value.length) > max) {
      await reader.cancel();
      throw new Error('too long');
    }
    parts.push(value);
  }
}

/** The messages in a frame, or null if it is not one of ours. */
async function unpack(body: Bytes): Promise<string[] | null> {
  try {
    const texts: unknown = JSON.parse(await inflate(body, MAX_FRAME * 8));
    return Array.isArray(texts) && texts.every((t) => typeof t === 'string') ? texts : null;
  } catch {
    return null;
  }
}

export class RelayChannel implements Channel {
  readonly path = 'relay' as const;
  onMessage: (text: string) => void = () => {};
  onClose: () => void = () => {};
  private texts: string[] = [];
  private gather: unknown = null;
  private nextOut = 1;
  private waiting = new Map<number, { frame: Promise<Bytes>; at: number; tries: number }>();
  /** Smoothed round trip, ms. */
  private trip: number | null = null;
  /** The first number that has not come yet. */
  private nextIn = 1;
  /** Came before their turn. */
  private early = new Map<number, Bytes>();
  /** In their turn, to be unpacked one after the other. */
  private ready: Bytes[] = [];
  /** The size of both, in bytes. */
  private held = 0;
  private reading = false;
  /** The number of the other end's goodbye, once it has come. */
  private last = Infinity;
  private farewell: unknown = null;
  private resend: unknown = null;
  private beat: unknown;
  private silent = 0;
  /** Questions and answers are numbered too, so that one sent again by a stranger is no sign of life. */
  private asked = 0;
  private lastPing = 0;
  private lastPong = 0;
  private doubt: unknown = null;
  private closed = false;

  constructor(
    /** Pass a frame on. `again`: the quick way did not work, try every way. */
    private readonly pass: (frame: Bytes, again: boolean) => void,
    private readonly clock: Scheduler = realScheduler,
    /** It is over, and nothing more will come or go. */
    private readonly ended: () => void = () => {},
  ) {
    this.beat = clock.setTimeout(() => this.onBeat(), BEAT);
  }

  /** Bytes waiting for frames that have not come. */
  get holds(): number {
    return this.held;
  }

  send(text: string): void {
    if (this.closed) return;
    this.texts.push(text);
    this.gather ??= this.clock.setTimeout(() => this.flush(), GATHER);
  }

  private flush(): void {
    this.gather = null;
    if (!this.texts.length || this.closed) return;
    if (this.waiting.size >= MAX_WAITING) return this.end();
    const body = deflate(JSON.stringify(this.texts.splice(0)));
    const seq = this.nextOut++;
    const frame = body.then((b) => this.frame(DATA, seq, b));
    this.waiting.set(seq, { frame, at: this.clock.now(), tries: 0 });
    // even if the channel has closed in the meantime
    void frame.then((f) => this.stamp(f, false));
    this.plan();
  }

  private frame(flags: number, seq: number, body?: Uint8Array): Bytes {
    const f = new Uint8Array(HEAD + (body?.length ?? 0));
    const view = new DataView(f.buffer);
    f[0] = flags;
    view.setUint32(1, seq);
    if (body) f.set(body, HEAD);
    return f;
  }

  private out(frame: Bytes, again: boolean): void {
    if (!this.closed) this.stamp(frame, again);
  }

  /** Every frame carries the latest word on what has arrived here. */
  private stamp(frame: Bytes, again: boolean): void {
    new DataView(frame.buffer).setUint32(5, this.nextIn - 1);
    this.pass(frame.slice(), again);
  }

  private get patience(): number {
    return this.trip === null ? RESEND_FIRST : Math.min(RESEND_MAX, Math.max(RESEND_MIN, this.trip * 2.5 + 100));
  }

  private plan(): void {
    this.clock.clearTimeout(this.resend);
    const first = this.waiting.values().next().value;
    if (!first || this.closed) return;
    const due = first.at + Math.min(RESEND_MAX, this.patience * 1.6 ** first.tries);
    this.resend = this.clock.setTimeout(() => {
      const now = this.clock.now();
      // the oldest decides; those sent in the same while go with it
      for (const w of this.waiting.values()) {
        if (now - w.at < this.patience) break;
        w.at = now;
        w.tries++;
        void w.frame.then((f) => this.out(f, true));
      }
      this.plan();
    }, Math.max(0, due - this.clock.now()));
  }

  /** A frame from the other end, in any order and any number of times. */
  async receive(frame: Bytes): Promise<void> {
    if (this.closed || frame.length < HEAD) return;
    const view = new DataView(frame.buffer, frame.byteOffset);
    const flags = frame[0]!, seq = view.getUint32(1), arrived = view.getUint32(5);
    let confirmed = false;
    for (const [n, w] of this.waiting) {
      if (n > arrived) break;
      this.waiting.delete(n);
      confirmed = true;
      // after a resend there is no telling which one this answers
      if (!w.tries) this.trip = this.trip === null ? this.clock.now() - w.at : this.trip * 0.8 + (this.clock.now() - w.at) * 0.2;
    }
    if (confirmed) {
      this.heard();
      this.plan();
    }
    if (flags & PING) {
      if (seq > this.lastPing) this.heard();
      this.lastPing = Math.max(this.lastPing, seq);
      // answered here and now: a page in the background would keep a timer waiting for a minute
      this.out(this.frame(PONG, seq), false);
    }
    if (flags & PONG && seq > this.lastPong) {
      this.lastPong = seq;
      this.heard();
    }
    if (flags & FIN) {
      this.last = seq;
      this.farewell ??= this.clock.setTimeout(() => this.end(), LAST_WORDS);
      return this.deliver();
    }
    if (!(flags & DATA)) return;
    const room = this.held + frame.length <= MAX_HELD || (seq === this.nextIn && !this.ready.length);
    if (room && seq >= this.nextIn && seq <= this.nextIn + MAX_WAITING && !this.early.has(seq)) {
      this.heard();
      this.held += frame.length;
      this.early.set(seq, frame.slice(HEAD));
      for (let next; (next = this.early.get(this.nextIn)); ) {
        this.early.delete(this.nextIn++);
        this.ready.push(next);
      }
    }
    this.out(this.frame(0, 0), false);
    await this.deliver();
  }

  private async deliver(): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    for (let next; !this.closed && (next = this.ready.shift()); ) {
      this.held -= next.length + HEAD;
      const texts = await unpack(next);
      if (!texts) return this.close();
      for (const t of texts) if (!this.closed) this.onMessage(t);
    }
    this.reading = false;
    if (this.nextIn >= this.last) this.end();
  }

  /** The other end said something it had not said before, so it is there. */
  private heard(): void {
    this.silent = 0;
    this.clock.clearTimeout(this.doubt);
    this.doubt = null;
  }

  private ask(again: boolean): void {
    this.out(this.frame(PING, ++this.asked), again);
  }

  /** Something suggests that the other end is gone: ask it, twice, as one note may be lost. */
  probe(): void {
    if (this.closed || this.doubt !== null) return;
    const wait = Math.max(DOUBT, this.patience * 3) / 2;
    this.ask(true);
    this.doubt = this.clock.setTimeout(() => {
      this.ask(true);
      this.doubt = this.clock.setTimeout(() => this.close(), wait);
    }, wait);
  }

  private onBeat(): void {
    if (++this.silent >= SILENT_BEATS) return this.close();
    this.ask(this.silent > 1);
    this.beat = this.clock.setTimeout(() => this.onBeat(), BEAT);
  }

  close(): void {
    if (this.closed) return;
    this.flush();
    const seq = this.nextOut, sent = [...this.waiting.values()].map((w) => w.frame);
    // what was said last goes ahead of the goodbye, once: nobody is left to send it again
    void Promise.all(sent).then(() => this.pass(this.frame(FIN, seq), true));
    this.end();
  }

  private end(): void {
    if (this.closed) return;
    this.closed = true;
    for (const t of [this.gather, this.resend, this.beat, this.farewell, this.doubt]) this.clock.clearTimeout(t);
    this.waiting.clear();
    this.early.clear();
    this.ready = [];
    this.onClose();
    // the goodbye still has to get out
    this.clock.setTimeout(this.ended, LAST_WORDS);
  }
}
