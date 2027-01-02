/**
 * How a guest who knows a table's code gets a channel to the browser that hosts it.
 *
 *   guest  knock   its own public key, sealed with the code's key                      → the table
 *   host   state   its public key, then its half of a WebRTC introduction, sealed with
 *                  the key the two now share                                           → the guest
 *   guest  state   the other half                                                      → the table
 *
 * Both sides repeat their latest state until the connection opens, so a lost note does no harm. If
 * no direct connection comes about, the guest starts to talk through the broker instead and the
 * host follows (relay.ts). Notes on the wire:
 *
 *   to the table   0 · sealed(code key, guest id 8 + public key 65)
 *                  1 · guest id 8 · sealed(shared key, body)
 *   to a guest     2 · host's public key 65 · sealed(shared key, body)
 *   body           0 · RtcState as JSON, or 1 · a relay frame
 */
import { realScheduler, type Scheduler } from '@mahjong/host';
import type { Carrier } from './carriers.ts';
import type { Channel } from './channel.ts';
import type { Bus } from './bus.ts';
import { RelayChannel } from './relay.ts';
import { canConnect, DirectChannel, type RtcState } from './rtc.ts';
import { agree, hex, keyPair, meeting, PUBLIC_KEY_BYTES, seal, unseal, type Bytes, type Meeting } from './seal.ts';

const ID_BYTES = 8;
const KNOCK = 0, FROM_GUEST = 1, FROM_HOST = 2;
const STATE = 0, FRAME = 1;

/** A guest asks this often until the host answers, and repeats its state this often after that. */
const REPEAT = 2000;
/** No answer for this long while a service is reachable: nobody is hosting under this code. */
const NOBODY = 9000;
/** Nothing reachable for this long. */
const UNREACHABLE = 12_000;
/** A direct connection takes a second or two when it is going to work at all. */
const DIRECT = 7000;
/** A tracker may introduce the two while the brokers are still connecting. */
const BROKER_SOON = 8000;
/** A caller who never gets through. */
const CALLER_LIMIT = 45_000;
const MAX_CALLERS = 24;

export interface MeetOptions {
  ice: RTCIceServer[];
  relayOnly?: boolean;
  clock?: Scheduler;
}

const join = (...parts: (Uint8Array | number[])[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const packState = (s: RtcState | null): Bytes => join([STATE], new TextEncoder().encode(JSON.stringify(s ?? { sdp: '', ice: [] })));

function readState(body: Bytes): RtcState | null {
  try {
    const s = JSON.parse(new TextDecoder().decode(body.subarray(1))) as Partial<RtcState> | null;
    return s && typeof s.sdp === 'string' && Array.isArray(s.ice) && s.ice.length <= 64 && s.ice.every((c) => typeof c?.candidate === 'string') ? (s as RtcState) : null;
  } catch {
    return null;
  }
}

/** One conversation: what both ends do alike once they share a key. */
class Talk {
  /** The service the other side was last heard on first. */
  private via: Carrier | undefined;
  relay: RelayChannel | null = null;

  constructor(
    private readonly bus: Bus,
    private readonly topic: string,
    private readonly head: Bytes,
    private readonly key: CryptoKey,
    private readonly clock: Scheduler,
  ) {}

  async open(sealed: Bytes, via: Carrier): Promise<Bytes | null> {
    const body = await unseal(this.key, sealed);
    if (body) this.via = via;
    return body;
  }

  /** On every service at once: these are few, and the other side may share only one of them. */
  async tell(state: RtcState | null): Promise<void> {
    this.bus.say(this.topic, join(this.head, await seal(this.key, packState(state))));
  }

  startRelay(ended?: () => void): RelayChannel {
    return (this.relay ??= new RelayChannel((frame, again) => void this.pass(frame, again), this.clock, ended));
  }

  private async pass(frame: Bytes, again: boolean): Promise<void> {
    const note = join(this.head, await seal(this.key, join([FRAME], frame)));
    const via = this.via;
    if (!again && via?.open && via.broadcast) this.bus.say(this.topic, note, via);
    else this.bus.broadcast(this.topic, note);
  }
}

interface Caller {
  talk: Promise<Talk | null>;
  direct: DirectChannel | null;
  /** The lobby has a channel to this guest. */
  attached: boolean;
  limit: unknown;
}

/** The host's side: answers everyone who knocks at the table, for as long as it is open. */
export class Door {
  private readonly callers = new Map<string, Caller>();
  private stop: (() => void) | null = null;
  private closed = false;
  private place: Meeting | null = null;
  private readonly clock: Scheduler;

  constructor(
    private readonly bus: Bus,
    private readonly attach: (c: Channel) => void,
    private readonly o: MeetOptions,
  ) {
    this.clock = o.clock ?? realScheduler;
  }

  async open(code: string): Promise<void> {
    const place = await meeting('table', code);
    if (this.closed) return;
    this.place = place;
    this.stop = this.bus.listen(place.topic, (note, via) => void this.hear(note, via));
  }

  private async hear(note: Bytes, via: Carrier): Promise<void> {
    if (note[0] === KNOCK) {
      const body = this.place && (await unseal(this.place.key, note.slice(1)));
      if (!body || body.length !== ID_BYTES + PUBLIC_KEY_BYTES || this.closed) return;
      const id = hex(body.subarray(0, ID_BYTES));
      const caller = this.callers.get(id);
      // knocking again: our first answer may have been lost
      if (caller) void caller.talk.then((t) => t && this.answer(caller, t));
      else if (this.callers.size < MAX_CALLERS) this.welcome(id, body.slice(ID_BYTES));
    } else if (note[0] === FROM_GUEST && note.length > 1 + ID_BYTES) {
      const caller = this.callers.get(hex(note.subarray(1, 1 + ID_BYTES)));
      const talk = await caller?.talk;
      const body = await talk?.open(note.slice(1 + ID_BYTES), via);
      if (!caller || !talk || !body || this.closed) return;
      if (body[0] === FRAME) this.relay(caller, talk, body.slice(1));
      else if (!caller.attached) {
        const state = readState(body);
        if (state?.sdp) await caller.direct?.meet(state, false).catch(() => {});
        // the guest repeats itself only until it is through, so it may still lack something
        await this.answer(caller, talk);
      }
    }
  }

  /** Our half of the introduction, as far as it goes. An empty one means: no direct connection, go by the broker. */
  private async answer(caller: Caller, talk: Talk): Promise<void> {
    const { direct, attached } = caller;
    // an offer still being made will be sent when it is ready
    if (!attached && (!direct || direct.state)) await talk.tell(direct?.state ?? null);
  }

  private welcome(id: string, guestKey: Bytes): void {
    const direct = this.o.relayOnly || !canConnect() ? null : new DirectChannel(this.o.ice);
    const caller: Caller = { talk: this.shake(id, guestKey), direct, attached: false, limit: this.clock.setTimeout(() => this.forget(id), CALLER_LIMIT) };
    this.callers.set(id, caller);
    void caller.talk.then(async (talk) => {
      if (!talk) return this.forget(id);
      if (!direct) return talk.tell(null);
      direct.onState = (s) => !caller.attached && void talk.tell(s);
      direct.onOpen = () => this.through(id, caller, direct);
      await direct.offer().catch(() => {
        caller.direct = null;
        return this.answer(caller, talk);
      });
    });
  }

  private async shake(id: string, guestKey: Bytes): Promise<Talk | null> {
    try {
      const own = await keyPair();
      const key = await agree(own.secret, guestKey, guestKey, own.pub);
      return new Talk(this.bus, `${this.place!.topic}/${id}`, join([FROM_HOST], own.pub), key, this.clock);
    } catch {
      return null; // not a key
    }
  }

  private relay(caller: Caller, talk: Talk, frame: Bytes): void {
    if (!talk.relay) {
      if (caller.attached) return;
      const channel = talk.startRelay();
      const id = [...this.callers].find(([, c]) => c === caller)?.[0];
      if (id === undefined) return;
      const direct = caller.direct;
      this.through(id, caller, channel);
      direct?.close();
    }
    void talk.relay?.receive(frame);
  }

  private through(id: string, caller: Caller, channel: Channel): void {
    if (this.closed || caller.attached) return channel.close();
    caller.attached = true;
    if (channel !== caller.direct) caller.direct = null;
    this.clock.clearTimeout(caller.limit);
    this.attach(channel);
    const gone = channel.onClose;
    channel.onClose = () => {
      this.callers.delete(id);
      gone();
    };
  }

  private forget(id: string): void {
    const caller = this.callers.get(id);
    if (!caller || caller.attached) return;
    this.callers.delete(id);
    this.clock.clearTimeout(caller.limit);
    caller.direct?.close();
  }

  close(): void {
    this.closed = true;
    this.stop?.();
    for (const id of [...this.callers.keys()]) this.forget(id);
  }
}

/** Why a guest did not get to the table. */
export type MeetFailure = 'offline' | 'nobody' | 'blocked' | 'stopped';
export class MeetError extends Error {
  constructor(readonly why: MeetFailure) {
    super(why);
  }
}

export type MeetStep = 'looking' | 'connecting' | 'relaying';

/** The guest's side: a channel to the table with this code, or a MeetError. */
export async function call(
  bus: Bus,
  code: string,
  /** `done`: the bus has served its purpose, which for a relay is when the channel closes. */
  o: MeetOptions & { signal?: AbortSignal; onStep?: (s: MeetStep) => void; done?: () => void },
): Promise<Channel> {
  const clock = o.clock ?? realScheduler;
  const [place, own] = await Promise.all([meeting('table', code), keyPair()]);
  if (o.signal?.aborted) {
    o.done?.();
    throw new MeetError('stopped');
  }
  const idBytes = crypto.getRandomValues(new Uint8Array(ID_BYTES));
  const topic = `${place.topic}/${hex(idBytes)}`;
  const direct = o.relayOnly || !canConnect() ? null : new DirectChannel(o.ice);
  const timers = new Set<unknown>();
  const undo: (() => void)[] = [];
  const leave = () => {
    for (const fn of undo.splice(0)) fn();
    o.done?.();
  };
  const after = (ms: number, fn: () => void) => {
    const h = clock.setTimeout(() => {
      timers.delete(h);
      fn();
    }, ms);
    timers.add(h);
  };

  return new Promise<Channel>((resolve, reject) => {
    let over = false;
    let talk: Promise<Talk> | null = null;
    const settle = () => {
      over = true;
      for (const h of timers) clock.clearTimeout(h);
      o.signal?.removeEventListener('abort', stopped);
    };
    const fail = (why: MeetFailure) => {
      if (over) return;
      settle();
      leave();
      direct?.close();
      reject(new MeetError(why));
    };
    const stopped = () => fail('stopped');
    o.signal?.addEventListener('abort', stopped);

    const knock = async () => bus.say(place.topic, join([KNOCK], await seal(place.key, join(idBytes, own.pub))));
    const repeat = () => {
      if (over) return;
      if (talk) void talk.then((t) => (over ? undefined : t.tell(direct?.state ?? null)));
      else void knock();
      after(REPEAT, repeat);
    };

    /** No direct way: talk through the broker, as soon as one is there. */
    let wanted = false;
    const relay = async () => {
      const t = await talk;
      if (over || !t) return;
      if (!bus.carries) {
        if (!wanted) after(BROKER_SOON, () => fail('blocked'));
        wanted = true;
        return;
      }
      settle();
      o.onStep?.('relaying');
      direct?.close();
      resolve(t.startRelay(leave));
    };

    const hear = async (note: Bytes, via: Carrier) => {
      if (note[0] !== FROM_HOST || note.length < 1 + PUBLIC_KEY_BYTES) return;
      const hostKey = note.slice(1, 1 + PUBLIC_KEY_BYTES), sealed = note.slice(1 + PUBLIC_KEY_BYTES);
      const fresh = !talk;
      const t = await (talk ??= agree(own.secret, hostKey, own.pub, hostKey).then((key) => new Talk(bus, place.topic, join([FROM_GUEST], idBytes), key, clock)));
      const body = await t.open(sealed, via);
      if (!body) {
        // someone else's answer must not keep the host's out
        if (fresh) talk = null;
        return;
      }
      if (body[0] === FRAME) return void t.relay?.receive(body.slice(1));
      const state = readState(body);
      if (over || !state) return;
      if (fresh) {
        o.onStep?.('connecting');
        after(DIRECT, () => void relay());
      }
      if (!direct || !state.sdp) return void relay();
      await direct.meet(state, true).catch(() => relay());
    };

    undo.push(bus.listen(topic, (note, via) => void hear(note, via).catch(() => (talk = null))));
    let first = true;
    undo.push(bus.onOpen((c) => {
      if (wanted && c.broadcast) return void relay();
      if (!talk) void knock();
      if (first) after(NOBODY, () => !talk && fail('nobody'));
      first = false;
    }));
    after(UNREACHABLE, () => bus.reach.value !== 'open' && fail('offline'));
    o.onStep?.('looking');
    after(REPEAT, repeat);

    if (direct) {
      direct.onState = (s) => void talk?.then((t) => (over ? undefined : t.tell(s)));
      direct.onClose = () => void relay();
      direct.onOpen = () => {
        if (over) return;
        settle();
        leave();
        direct.onState = () => {};
        direct.onClose = () => {};
        resolve(direct);
      };
    }
  });
}
