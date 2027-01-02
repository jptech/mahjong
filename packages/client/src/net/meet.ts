/**
 * How a guest who knows a table's code gets a channel to the browser that hosts it.
 *
 *   guest  knock   its own public key, sealed with the code's key                      → the table
 *   host   state   the table's public key and one for this guest, then its half of a
 *                  WebRTC introduction, sealed with the key the two now share          → the guest
 *   guest  state   the other half                                                      → the table
 *
 * Both sides repeat their latest state until the connection opens, so a lost note does no harm. If
 * no direct connection comes about, the guest starts to talk through the broker instead and the
 * host follows (relay.ts). Everyone with the code can read a knock and answer it. A guest who has
 * the table's fingerprint, from its link or an earlier visit, listens only to the real host.
 *
 * Notes on the wire:
 *
 *   to the table   0 · sealed(code key, guest id 8 + public key 65)
 *                  1 · guest id 8 · sealed(key to the host, body)
 *   to a guest     2 · table's public key 65 · host's for this guest 65 · sealed(key to the guest, body)
 *                  3 · sealed(key to the guest, body), once the guest has the keys
 *                  4 · sealed(code key, guest id 8): the host knows no such guest (it has reloaded)
 *   body           0 · RtcState as JSON, or 1 · a relay frame
 */
import { realScheduler, type Scheduler } from '@mahjong/host';
import type { Carrier } from './carriers.ts';
import type { Channel } from './channel.ts';
import type { Bus } from './bus.ts';
import { RelayChannel } from './relay.ts';
import { canConnect, DirectChannel, type RtcState } from './rtc.ts';
import { agree, concat, fingerprint, hex, keyPair, meeting, PUBLIC_KEY_BYTES, seal, unseal, type Bytes, type KeyPair, type Meeting } from './seal.ts';

const ID_BYTES = 8;
const KNOCK = 0, FROM_GUEST = 1, FROM_HOST = 2, MORE = 3, STRANGER = 4;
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
/** A guest whose direct connection closed may be about to talk through the broker instead. */
const SECOND_TRY = 10_000;
const MAX_CALLERS = 24;
/** Callers who are through or gone. A knock heard again later is a recording. */
const MAX_PAST = 2000;
/** At most one guest in this long is told that the host does not know it. */
const TELL_STRANGERS = 250;

export interface MeetOptions {
  ice: RTCIceServer[];
  relayOnly?: boolean;
  clock?: Scheduler;
}

const packState = (s: RtcState | null): Bytes => concat([[STATE], new TextEncoder().encode(JSON.stringify(s ?? { sdp: '', ice: [] }))]);

function readState(body: Bytes): RtcState | null {
  try {
    const s = JSON.parse(new TextDecoder().decode(body.subarray(1))) as Partial<RtcState> | null;
    return s && typeof s.sdp === 'string' && Array.isArray(s.ice) && s.ice.length <= 64 && s.ice.every((c) => typeof c?.candidate === 'string') ? (s as RtcState) : null;
  } catch {
    return null;
  }
}

/** One conversation: what both ends do alike once they share their keys. */
class Talk {
  /** The service the other side was last heard on first. */
  private via: Carrier | undefined;
  relay: RelayChannel | null = null;

  constructor(
    private readonly bus: Bus,
    private readonly topic: string,
    /** What goes before the sealed part of a state, and of a frame. */
    private readonly head: { state: Bytes; frame: Bytes },
    private readonly key: { out: CryptoKey; in: CryptoKey },
    private readonly clock: Scheduler,
  ) {}

  async open(sealed: Bytes, via: Carrier): Promise<Bytes | null> {
    const body = await unseal(this.key.in, sealed);
    if (body) this.via = via;
    return body;
  }

  /** On every service at once: these are few, and the other side may share only one of them. */
  async tell(state: RtcState | null): Promise<void> {
    this.bus.say(this.topic, concat([this.head.state, await seal(this.key.out, packState(state))]));
  }

  startRelay(ended?: () => void): RelayChannel {
    return (this.relay ??= new RelayChannel((frame, again) => void this.pass(frame, again), this.clock, ended));
  }

  private async pass(frame: Bytes, again: boolean): Promise<void> {
    const note = concat([this.head.frame, await seal(this.key.out, concat([[FRAME], frame]))]);
    const via = this.via;
    if (!again && via?.open && via.broadcast) this.bus.say(this.topic, note, via);
    else this.bus.broadcast(this.topic, note);
  }
}

interface Caller {
  readonly id: string;
  talk: Promise<Talk | null>;
  direct: DirectChannel | null;
  /** Has answered with the keys we share, so this is no recording of a guest who has long gone. */
  proven: boolean;
  /** What the lobby has of this guest. */
  channel: Channel | null;
  limit: unknown;
}

/** The host's side: answers everyone who knocks at the table, for as long as it is open. */
export class Door {
  private readonly callers = new Map<string, Caller>();
  private readonly past = new Set<string>();
  private told = -Infinity;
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

  async open(code: string, table: KeyPair): Promise<void> {
    const place = await meeting('table', code);
    if (this.closed) return;
    this.place = place;
    this.stop = this.bus.listen(place.topic, (note, via) => void this.hear(place, table, note, via));
  }

  private async hear(place: Meeting, table: KeyPair, note: Bytes, via: Carrier): Promise<void> {
    if (note[0] === KNOCK) {
      const body = await unseal(place.key, note.slice(1));
      if (!body || body.length !== ID_BYTES + PUBLIC_KEY_BYTES || this.closed) return;
      const id = hex(body.subarray(0, ID_BYTES));
      const caller = this.callers.get(id);
      // knocking again: our first answer may have been lost
      if (caller) void caller.talk.then((t) => t && this.answer(caller, t));
      else if (!this.past.has(id) && this.room()) this.welcome(place, table, id, body.slice(ID_BYTES));
    } else if (note[0] === FROM_GUEST && note.length > 1 + ID_BYTES) {
      const id = note.slice(1, 1 + ID_BYTES);
      const caller = this.callers.get(hex(id));
      if (!caller) return this.disown(place, id);
      const talk = await caller.talk;
      const body = await talk?.open(note.slice(1 + ID_BYTES), via);
      if (!talk || !body || this.closed) return;
      caller.proven = true;
      if (body[0] === FRAME) this.relay(caller, talk, body.slice(1));
      else if (!caller.channel) {
        const state = readState(body);
        if (state?.sdp) await caller.direct?.meet(state, false).catch(() => {});
        // the guest repeats itself only until it is through, so it may still lack something
        await this.answer(caller, talk);
      }
    }
  }

  /** Whether another caller fits. Old knocks sent again must not keep real guests out. */
  private room(): boolean {
    if (this.callers.size < MAX_CALLERS) return true;
    const longest = [...this.callers.values()].find((c) => !c.proven && !c.channel);
    if (longest) this.forget(longest);
    return !!longest;
  }

  /** Someone goes on talking to a host from before a reload. They need not wait to find out. */
  private async disown(place: Meeting, id: Bytes): Promise<void> {
    const now = this.clock.now();
    if (now - this.told < TELL_STRANGERS) return;
    this.told = now;
    this.bus.broadcast(`${place.topic}/${hex(id)}`, concat([[STRANGER], await seal(place.key, id)]));
  }

  /** Our half of the introduction, as far as it goes. An empty one means: no direct connection, go by the broker. */
  private async answer(caller: Caller, talk: Talk): Promise<void> {
    const { direct, channel } = caller;
    if (this.callers.get(caller.id) !== caller) return;
    // an offer still being made will be sent when it is ready
    if (!channel && (!direct || direct.state)) await talk.tell(direct?.state ?? null);
  }

  private welcome(place: Meeting, table: KeyPair, id: string, guestKey: Bytes): void {
    const direct = this.o.relayOnly || !canConnect() ? null : new DirectChannel(this.o.ice);
    const caller: Caller = { id, talk: this.shake(`${place.topic}/${id}`, table, guestKey), direct, proven: false, channel: null, limit: null };
    caller.limit = this.clock.setTimeout(() => this.forget(caller), CALLER_LIMIT);
    this.callers.set(id, caller);
    void caller.talk.then(async (talk) => {
      if (!talk) return this.forget(caller);
      if (!direct) return this.answer(caller, talk);
      direct.onState = (s) => !caller.channel && void talk.tell(s);
      direct.onOpen = () => this.through(caller, direct);
      await direct.offer().catch(() => {
        caller.direct = null;
        return this.answer(caller, talk);
      });
    });
  }

  private async shake(topic: string, table: KeyPair, guest: Bytes): Promise<Talk | null> {
    try {
      const own = await keyPair();
      const keys = await agree([[table.secret, guest], [own.secret, guest]], [guest, table.pub, own.pub]);
      return new Talk(this.bus, topic, { state: concat([[FROM_HOST], table.pub, own.pub]), frame: new Uint8Array([MORE]) }, { out: keys.toGuest, in: keys.toHost }, this.clock);
    } catch {
      return null; // not a key
    }
  }

  private relay(caller: Caller, talk: Talk, frame: Bytes): void {
    if (!talk.relay) {
      // the guest has made its choice, even if the direct way opened here a moment ago
      const { direct } = caller;
      caller.direct = null;
      this.through(caller, talk.startRelay());
      direct?.close();
    }
    void talk.relay?.receive(frame);
  }

  private through(caller: Caller, channel: Channel): void {
    if (this.closed) return channel.close();
    caller.channel = channel;
    this.clock.clearTimeout(caller.limit);
    this.attach(channel);
    const gone = channel.onClose;
    channel.onClose = () => {
      if (caller.channel === channel) {
        caller.channel = caller.direct = null;
        if (channel.path === 'relay') this.leave(caller);
        else caller.limit = this.clock.setTimeout(() => this.forget(caller), SECOND_TRY);
      }
      gone();
    };
  }

  private leave(caller: Caller): void {
    this.callers.delete(caller.id);
    this.past.add(caller.id);
    if (this.past.size > MAX_PAST) this.past.delete(this.past.values().next().value!);
  }

  private forget(caller: Caller): void {
    if (caller.channel || this.callers.get(caller.id) !== caller) return;
    this.leave(caller);
    this.clock.clearTimeout(caller.limit);
    caller.direct?.close();
  }

  close(): void {
    this.closed = true;
    this.stop?.();
    for (const caller of [...this.callers.values()]) this.forget(caller);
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
  o: MeetOptions & {
    /** The fingerprint of the table, if it is known: nobody else will do. */
    table?: string;
    /** Called with the fingerprint of the one that answered. */
    onTable?: (fingerprint: string) => void;
    signal?: AbortSignal;
    onStep?: (s: MeetStep) => void;
    /** The bus has served its purpose, which for a relay is when the channel closes. */
    done?: () => void;
  },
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
    /** Once the host has answered, and the keys it answered with. */
    let talk: Talk | null = null, host = '';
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

    const knock = async () => bus.say(place.topic, concat([[KNOCK], await seal(place.key, concat([idBytes, own.pub]))]));
    const repeat = () => {
      if (over) return;
      void (talk ? talk.tell(direct?.state ?? null) : knock());
      after(REPEAT, repeat);
    };

    /** No direct way: talk through the broker, as soon as one is there. */
    let wanted = false;
    const relay = () => {
      if (over || !talk) return;
      if (!bus.carries) {
        if (!wanted) after(BROKER_SOON, () => fail('blocked'));
        wanted = true;
        return;
      }
      settle();
      o.onStep?.('relaying');
      direct?.close();
      resolve(talk.startRelay(leave));
    };

    /** The host's first words: work out the keys it shares with us, and see whether they open them. */
    const greet = async (note: Bytes, via: Carrier): Promise<Bytes | null> => {
      const tableKey = note.slice(1, 1 + PUBLIC_KEY_BYTES), hostKey = note.slice(1 + PUBLIC_KEY_BYTES, 1 + 2 * PUBLIC_KEY_BYTES), sealed = note.slice(1 + 2 * PUBLIC_KEY_BYTES);
      const from = hex(note.subarray(1, 1 + 2 * PUBLIC_KEY_BYTES));
      if (talk) return from === host ? talk.open(sealed, via) : null;
      const name = await fingerprint(tableKey);
      if (o.table && name !== o.table) return null;
      const keys = await agree([[own.secret, tableKey], [own.secret, hostKey]], [own.pub, tableKey, hostKey]);
      const head = concat([[FROM_GUEST], idBytes]);
      const first = new Talk(bus, place.topic, { state: head, frame: head }, { out: keys.toHost, in: keys.toGuest }, clock);
      const body = await first.open(sealed, via);
      // another note may have been quicker
      if (!body || (talk && host !== from)) return null;
      if (!talk && !over) {
        talk = first;
        host = from;
        o.onTable?.(name);
        o.onStep?.('connecting');
        after(DIRECT, relay);
      }
      return body;
    };

    const hear = async (note: Bytes, via: Carrier) => {
      if (note[0] === STRANGER) {
        const id = talk?.relay && (await unseal(place.key, note.slice(1)));
        if (id && hex(id) === hex(idBytes)) talk?.relay?.probe();
        return;
      }
      const body = note[0] === MORE ? await talk?.open(note.slice(1), via) : note[0] === FROM_HOST && note.length > 1 + 2 * PUBLIC_KEY_BYTES ? await greet(note, via) : null;
      if (!body) return;
      if (body[0] === FRAME) return void talk?.relay?.receive(body.slice(1));
      const state = readState(body);
      if (over || !state) return;
      if (!direct || !state.sdp) return relay();
      await direct.meet(state, true).catch(relay);
    };

    undo.push(bus.listen(topic, (note, via) => void hear(note, via).catch(() => {})));
    let first = true;
    undo.push(bus.onOpen((c) => {
      if (wanted && c.broadcast) return relay();
      if (!talk) void knock();
      if (first) after(NOBODY, () => !talk && fail('nobody'));
      first = false;
    }));
    after(UNREACHABLE, () => bus.reach.value !== 'open' && fail('offline'));
    o.onStep?.('looking');
    after(REPEAT, repeat);

    if (direct) {
      direct.onState = (s) => !over && void talk?.tell(s);
      direct.onClose = relay;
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
