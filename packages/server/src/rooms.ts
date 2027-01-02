/**
 * Online lobby: sessions, rooms, seats and one MatchHost per running room. Transport-independent:
 * main.ts/server.ts adapt Bun WebSockets to `Transport`, a browser that hosts a table adapts its
 * own connections (client/src/net/host.ts), and tests drive it directly with a fake clock.
 *
 * ── Message flow (client → server ⇒ server → client) ──────────────────────────────────────────
 * Every frame is one JSON object (types in @mahjong/protocol). Failures are answered with
 * `{t:'error', code, message}` (`ErrorCode` in protocol) and leave state unchanged.
 *
 * 1. Open ws(s)://<host>/ws and send `hello {protocol: PROTOCOL_VERSION, name, avatar, token?}`
 *    ⇒ `welcome {protocol, token, name, serverTime}`. Keep the token (e.g. localStorage) and send
 *      it in every later hello. An unknown/expired token yields a NEW token — always store the one
 *      from welcome. `name` is the cleaned display name.
 *    ⇒ `room {room}`: the room this session is in, or `room: null`.
 *    ⇒ if that room has a match: one `game {update}` with `update.snapshot === true` (your seat's
 *      view while you hold a seat in the running match; the spectator view otherwise, and after
 *      the match has finished).
 *    Wrong protocol ⇒ error bad_protocol, then the socket is closed (4000). Any message other
 *    than hello/ping before hello ⇒ error hello_required.
 * 2. Lobby (room.phase 'lobby' or 'finished'):
 *      createRoom {config, timing?, level?, listed?} ⇒ room   (you are host, seated at 0, other
 *                                              seats open)
 *      joinRoom {code, sit?}        ⇒ room   (code is case-insensitive. You watch, or with `sit`
 *                                              take the first open seat and are ready. If a match
 *                                              is running you also get a snapshot, and with `sit`
 *                                              the seat you left, if the house still plays it)
 *      takeSeat {seat}              open seats only; moves you if you are already seated
 *      stand                        give up your seat and watch (mid-match the house takes it)
 *      setAvatar {avatar}           play as another character, if nobody else here does. Whoever
 *                                              joins looking like somebody at the table gets a free
 *                                              one
 *      ready {ready}                seated humans only
 *      host only: setConfig {config, timing?} (resets everyone's ready flag),
 *                 setLevel {level, seat?} (how hard one house player plays, those who will fill
 *                 the open seats when `seat` is one, or all of them),
 *                 kick {member} (they may not come back), setListed {listed},
 *                 setSeat {seat, kind:'bot'|'open', persona?} (a human in that seat is moved to
 *                 the spectators — this is also how the host can kick or unseat themself),
 *                 start
 *      leaveRoom                    ⇒ `room: null` to you
 *    Every change ⇒ `room {room}` to every member, with `seats[i].you`, `spectators[j].you` and
 *    `youAreHost` set per recipient. `hostSeat` is -1 when the host is not seated.
 * 3. start: every seated human except the host must be ready (the host's start implies it); open
 *    seats become bots. ⇒ `room` (phase 'playing') to everyone, then a stream of `game {update}`
 *    (seat-redacted for players, spectator view for the rest). Whenever `update.decisionId` is
 *    non-null, answer with `action {decisionId, action}`; a refusal ⇒ error `rejected` (nothing
 *    changed — the decision is still pending until its deadline), or `late` when the decision was
 *    no longer open.
 * 4. Match end ⇒ the final `game` update (view.over, standings), then `room` (phase 'finished',
 *    all ready flags reset). Seats are kept (players who left are bots now); the host may change
 *    seats/config and `start` again for a rematch.
 *    While it runs, someone watching may `takeSeat` from a house player and play on from there, but
 *    not at a second seat in the same hand, whose tiles they would then know (error `seen_hand`).
 * Any time after hello: `resync` ⇒ room + snapshot (if a match exists); `chat {text}` or
 * `quick {phrase}` ⇒ `chat {from, seat|null, text, phrase?, at, you}` to the whole room;
 * `browse` ⇒ `tables {tables}`, the listed tables whose host is on your network; `ping {at, rtt?}`
 * ⇒ `pong {at, serverTime}` (also allowed before hello). The round trip a client reports gives its
 * seat that much longer to answer and is shown to the room.
 *
 * Disconnects: a dropped socket keeps the session, room membership and seat for the grace period
 * (default 90 s; the seat shows connected:false). Mid-match the seat is auto-played meanwhile;
 * reconnecting with the token restores it: welcome → room → snapshot. After the grace period the
 * session leaves the room (mid-match a bot takes the seat). `leaveRoom` mid-match also hands the
 * seat to a bot; coming back with `joinRoom {sit}` reclaims it. If the host leaves, host passes to
 * the next seated human (connected first), else to a spectator. A socket that does not say hello in
 * time is closed (4003). Opening the same token on a second socket closes the first one (error
 * session_replaced, close code 4001). Flooding closes with 4008; a full server closes with 1013.
 * Empty rooms are deleted shortly after the last member leaves. `close()` ends every room for good
 * (a browser host closing the table): members get error room_closed.
 */
import { isLevel, persona as personaById, PERSONAS, type Level } from '@mahjong/ai';
import { seatCount, type RulesetConfig, type Seat } from '@mahjong/engine';
import {
  DEFAULT_PACING,
  MatchHost,
  realScheduler,
  type HostOptions,
  type Pacing,
  type Recipient,
  type Scheduler,
  type SeatSetup,
} from '@mahjong/host';
import {
  cleanName,
  DEFAULT_TIMING,
  linkQuality,
  parseClientMessage,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ErrorCode,
  type GameUpdate,
  type QuickPhrase,
  type RoomInfo,
  type SeatInfo,
  type ServerMessage,
  type TableInfo,
  type TimingConfig,
} from '@mahjong/protocol';
import type { MatchStore, PersistedMember, PersistedPast, PersistedRoom, PersistedTable } from './persist.ts';
import {
  cleanAvatar,
  cleanChat,
  errText,
  isPersona,
  newToken,
  normalizeCode,
  pickPersona,
  randomCode,
  safeScheduler,
  sanitizeConfig,
  TokenBucket,
} from './util.ts';

/** How the lobby talks to one connection. */
export interface Transport {
  send(msg: ServerMessage): void;
  close(code: number, reason: string): void;
  /** Which network it comes from (`networkOf`), if known: listed tables show to the same one. */
  readonly network?: string;
}

export interface RateConfig {
  perSecond: number;
  burst: number;
}

export interface LobbyOptions {
  scheduler?: Scheduler;
  /** Bot pacing for matches. */
  pacing?: Pacing;
  /** How long a disconnected member keeps their seat / room membership (ms). */
  graceMs?: number;
  /** How long a new connection may take to say hello (ms). */
  helloMs?: number;
  /** Delay before an empty room is deleted (ms). */
  emptyRoomMs?: number;
  /** How long a disconnected session outside any room stays resumable (ms). */
  sessionTtlMs?: number;
  maxRooms?: number;
  maxConnections?: number;
  maxSessions?: number;
  /** Seated + spectating members per room. */
  maxMembersPerRoom?: number;
  /** Per-connection message budget. */
  rate?: RateConfig;
  /** Per-session chat budget. */
  chatRate?: RateConfig;
  /** Dropped (rate-limited) messages tolerated before the connection is closed. */
  maxDropped?: number;
  /** Where running matches are persisted; null/undefined disables persistence. */
  store?: MatchStore | null;
  /** Debounce for persisting a changed match (ms). */
  persistDebounceMs?: number;
  /** Match seed generator (tests); random when absent. */
  seed?: () => string;
  /** Room code generator; six random letters and digits when absent. */
  code?: () => string;
  log?: (msg: string) => void;
}

/** Close codes used by the lobby. */
export const CLOSE = {
  badProtocol: 4000,
  replaced: 4001,
  rateLimit: 4008,
  serverFull: 1013,
  ended: 4002,
  silent: 4003,
} as const;

/** Persona used to auto-play a disconnected human (before the grace period runs out). */
const AUTOPLAY_PERSONA = 'owl';
const MAX_CHAT = 200;
/** Every clock allows this much for the tile to land on the player's screen (ms)... */
const LAG_BASE = 600;
/** ...and up to this much for the connection. */
const LAG_MAX = 2500;

type Phase = RoomInfo['phase'];

type RoomSeat = { kind: 'human'; session: Session; ready: boolean } | { kind: 'bot'; persona: string; level: Level } | { kind: 'open' };

/** One WebSocket connection. */
export class Client {
  session: Session | null = null;
  closed = false;
  helloTimer: unknown = null;
  dropped = 0;
  lastRateError = -Infinity;
  constructor(
    readonly id: number,
    readonly transport: Transport,
    readonly bucket: TokenBucket,
  ) {}
}

/** A player identity that survives reconnects (identified by its token). */
export class Session {
  client: Client | null = null;
  room: Room | null = null;
  graceTimer: unknown = null;
  expiryTimer: unknown = null;
  /** Snapshot updates delivered (used to avoid duplicate snapshots on reconnect). */
  snapshots = 0;
  /** Round trip the client last reported (ms). */
  rtt: number | undefined;
  constructor(
    /** Names the session to others, who never see its token. */
    readonly id: number,
    readonly token: string,
    public name: string,
    public avatar: string,
    readonly chat: TokenBucket,
  ) {}
}

export class Room {
  phase: Phase = 'lobby';
  readonly seats: RoomSeat[];
  /** Everyone in the room, seated or not, in join order. */
  readonly members = new Set<Session>();
  host: Session | null = null;
  match: MatchHost | null = null;
  /** Seats the house took over mid-match, by the token of the player who may have them back. */
  readonly vacated = new Map<string, Seat>();
  /** The last seat each player gave up mid-match, and in which hand: they know its tiles. */
  readonly knows = new Map<string, { seat: Seat; hand: number }>();
  /** Tokens of members the host removed. */
  readonly removed = new Set<string>();
  deleteTimer: unknown = null;
  persistTimer: unknown = null;

  constructor(
    readonly code: string,
    public config: RulesetConfig,
    public timing: TimingConfig,
    public level: Level,
    public listed = true,
  ) {
    this.seats = Array.from({ length: seatCount(config) }, () => ({ kind: 'open' }));
  }

  /** Keep all humans seated when shrinking a room, including a host sitting at North. */
  resize(count: number): void {
    while (this.seats.length < count) this.seats.push({ kind: 'open' });
    if (this.seats.length === count) return;
    const seats = this.seats.slice(0, count);
    for (const seat of this.seats.slice(count)) {
      if (seat.kind !== 'human') continue;
      let vacancy = seats.findIndex(s => s.kind === 'open');
      if (vacancy < 0) vacancy = seats.findIndex(s => s.kind === 'bot');
      if (vacancy < 0) fail('too_many_players', 'Please open a seat before switching to three-player rules.');
      seats[vacancy] = seat;
    }
    this.seats.splice(0, this.seats.length, ...seats);
  }

  seatOf(s: Session): number {
    return this.seats.findIndex((x) => x.kind === 'human' && x.session === s);
  }

  personas(): string[] {
    return this.seats.flatMap((x) => (x.kind === 'bot' ? [x.persona] : []));
  }

  /** The portraits of the people seated. */
  faces(): string[] {
    return this.seats.flatMap((x) => (x.kind === 'human' ? [x.session.avatar] : []));
  }

  /** Who already plays as whom: everyone here but `s`, watching or seated, and the house players. */
  facesBut(s: Session): Set<string> {
    return new Set([...this.personas(), ...[...this.members].filter((m) => m !== s).map((m) => m.avatar)]);
  }

  /** People know each other at the table by their character. One who would look like another gets a free one. */
  faceFor(s: Session, wanted: string): string {
    const taken = this.facesBut(s);
    return [wanted, s.avatar, ...PERSONAS.map((p) => p.portrait)].find((x) => !taken.has(x)) ?? wanted;
  }

  spectators(): Session[] {
    return [...this.members].filter((s) => this.seatOf(s) < 0);
  }
}

const humanSetup = (s: Session): SeatSetup => ({ kind: 'human', name: s.name, avatar: s.avatar, persona: AUTOPLAY_PERSONA });
function botSetup(id: string, level: Level): SeatSetup {
  const p = personaById(id);
  return { kind: 'bot', name: p.name, avatar: p.portrait, persona: p.id, level };
}

class LobbyError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const fail = (code: ErrorCode, message: string): never => {
  throw new LobbyError(code, message);
};

export class Lobby {
  /** Timer source for everything, including matches; callbacks that throw are logged, not fatal. */
  private readonly sched: Scheduler;
  private readonly log: (msg: string) => void;
  private readonly o: Required<Omit<LobbyOptions, 'store' | 'seed' | 'code' | 'log' | 'scheduler'>>;
  private readonly store: MatchStore | null;
  private readonly rooms = new Map<string, Room>();
  private readonly sessions = new Map<string, Session>();
  private readonly clients = new Set<Client>();
  private nextClientId = 1;
  private nextSessionId = 1;

  constructor(private readonly opts: LobbyOptions = {}) {
    this.log = opts.log ?? ((m) => console.log(`[lobby] ${m}`));
    this.sched = safeScheduler(opts.scheduler ?? realScheduler, this.log);
    this.store = opts.store ?? null;
    this.o = {
      pacing: opts.pacing ?? DEFAULT_PACING,
      graceMs: opts.graceMs ?? 90_000,
      helloMs: opts.helloMs ?? 15_000,
      emptyRoomMs: opts.emptyRoomMs ?? 30_000,
      sessionTtlMs: opts.sessionTtlMs ?? 30 * 60_000,
      maxRooms: opts.maxRooms ?? 1000,
      maxConnections: opts.maxConnections ?? 5000,
      maxSessions: opts.maxSessions ?? 20_000,
      maxMembersPerRoom: opts.maxMembersPerRoom ?? 16,
      rate: opts.rate ?? { perSecond: 20, burst: 40 },
      chatRate: opts.chatRate ?? { perSecond: 0.5, burst: 5 },
      maxDropped: opts.maxDropped ?? 200,
      persistDebounceMs: opts.persistDebounceMs ?? 2000,
    };
  }

  // ───────────────────────────── transport entry points ─────────────────────────────

  get connectionCount(): number {
    return this.clients.size;
  }

  get canAccept(): boolean {
    return this.clients.size < this.o.maxConnections;
  }

  /** A new connection opened. */
  connect(transport: Transport): Client {
    const client = new Client(this.nextClientId++, transport, new TokenBucket(this.o.rate.perSecond, this.o.rate.burst, () => this.sched.now()));
    if (!this.canAccept) {
      client.closed = true;
      this.sendRaw(client, { t: 'error', code: 'server_full', message: 'server is full, try again later' });
      this.safeClose(client, CLOSE.serverFull, 'server full');
      return client;
    }
    this.clients.add(client);
    // one that says nothing would keep its place from somebody else
    client.helloTimer = this.sched.setTimeout(() => this.safeClose(client, CLOSE.silent, 'no hello'), this.o.helloMs);
    return client;
  }

  /** A frame arrived. `raw` is the text frame (or an already-parsed object in tests). */
  receive(client: Client, raw: unknown): void {
    if (client.closed) return;
    try {
      if (!client.bucket.take()) {
        client.dropped++;
        const now = this.sched.now();
        if (now - client.lastRateError >= 1000) {
          client.lastRateError = now;
          this.sendRaw(client, { t: 'error', code: 'rate_limited', message: 'too many messages' });
        }
        if (client.dropped > this.o.maxDropped) {
          this.log(`client ${client.id}: closing for flooding`);
          this.safeClose(client, CLOSE.rateLimit, 'rate limit');
        }
        return;
      }
      const msg = parseClientMessage(raw);
      if (!msg) {
        this.sendRaw(client, { t: 'error', code: 'bad_message', message: 'malformed or invalid message' });
        return;
      }
      this.dispatch(client, msg);
    } catch (e) {
      if (e instanceof LobbyError) {
        this.sendRaw(client, { t: 'error', code: e.code, message: e.message });
      } else {
        this.log(`client ${client.id}: handler error: ${errText(e)}`);
        this.sendRaw(client, { t: 'error', code: 'internal', message: 'internal server error' });
      }
    }
  }

  /** The connection closed. */
  disconnect(client: Client): void {
    try {
      client.closed = true;
      this.clearTimer(client.helloTimer);
      this.clients.delete(client);
      const s = client.session;
      client.session = null;
      if (!s || s.client !== client) return;
      s.client = null;
      const room = s.room;
      if (!room) {
        this.scheduleExpiry(s);
        return;
      }
      const seat = room.seatOf(s);
      if (seat >= 0 && room.phase === 'playing' && room.match) room.match.setConnected(seat, false);
      this.clearTimer(s.graceTimer);
      s.graceTimer = this.sched.setTimeout(() => this.graceExpired(s), this.o.graceMs);
      this.broadcastRoom(room);
    } catch (e) {
      this.log(`disconnect error: ${errText(e)}`);
    }
  }

  // ───────────────────────────── inspection / lifecycle ─────────────────────────────

  stats(): { rooms: number; playing: number; connections: number; sessions: number } {
    let playing = 0;
    for (const r of this.rooms.values()) if (r.phase === 'playing') playing++;
    return { rooms: this.rooms.size, playing, connections: this.clients.size, sessions: this.sessions.size };
  }

  room(code: string): Room | undefined {
    return this.rooms.get(normalizeCode(code));
  }

  session(token: string): Session | undefined {
    return this.sessions.get(token);
  }

  /** A room as others find it on their network. */
  tableInfo(room: Room): TableInfo {
    return {
      code: room.code,
      host: room.host?.name ?? '',
      avatar: room.host?.avatar ?? '',
      variant: room.config.variant,
      seats: room.seats.length,
      open: room.seats.filter((x) => x.kind === 'open').length,
      phase: room.phase,
    };
  }

  /** End every room for good and tell its members. */
  close(): void {
    for (const room of [...this.rooms.values()]) {
      for (const m of room.members) this.send(m, { t: 'error', code: 'room_closed', message: 'the host ended the table' });
      this.deleteRoom(room);
    }
    for (const client of [...this.clients]) this.safeClose(client, CLOSE.ended, 'table ended');
    this.dispose();
  }

  /** Persist rooms now: those with unsaved changes, or all of them with `force`. */
  flushAll(force = false): void {
    for (const room of this.rooms.values()) {
      if (!force && room.persistTimer === null) continue;
      this.clearTimer(room.persistTimer);
      room.persistTimer = null;
      this.persistNow(room);
    }
  }

  /** Stop all matches and timers (tests, shutdown). Does not touch persisted files. */
  dispose(): void {
    for (const room of this.rooms.values()) {
      room.match?.dispose();
      this.clearTimer(room.deleteTimer);
      this.clearTimer(room.persistTimer);
    }
    for (const s of this.sessions.values()) {
      this.clearTimer(s.graceTimer);
      this.clearTimer(s.expiryTimer);
    }
    for (const c of this.clients) this.clearTimer(c.helloTimer);
    this.rooms.clear();
    this.sessions.clear();
  }

  /** Restore persisted rooms (call once at startup). Returns how many there were. */
  restore(): number {
    if (!this.store) return 0;
    let n = 0;
    for (const data of this.store.loadAll()) {
      try {
        if (this.restoreRoom(data)) n++;
      } catch (e) {
        this.log(`could not restore room ${data.code}: ${errText(e)}`);
      }
    }
    return n;
  }

  // ───────────────────────────── dispatch ─────────────────────────────

  private dispatch(client: Client, msg: ClientMessage): void {
    if (msg.t === 'ping') {
      if (msg.rtt !== undefined && client.session) this.measured(client.session, msg.rtt);
      this.sendRaw(client, { t: 'pong', at: msg.at, serverTime: this.sched.now() });
      return;
    }
    if (msg.t === 'hello') {
      this.hello(client, msg);
      return;
    }
    const s = client.session;
    if (!s) return fail('hello_required', 'send hello first');
    switch (msg.t) {
      case 'createRoom':
        return this.createRoom(s, msg.config, msg.timing, msg.level, msg.listed);
      case 'joinRoom':
        return this.joinRoom(s, msg.code, msg.sit);
      case 'leaveRoom':
        if (s.room) this.leave(s);
        else this.send(s, { t: 'room', room: null });
        return;
      case 'setConfig':
        return this.setConfig(s, msg.config, msg.timing);
      case 'setLevel':
        return this.setLevel(s, msg.level, msg.seat);
      case 'setListed':
        return this.setListed(s, msg.listed);
      case 'kick':
        return this.kick(s, msg.member);
      case 'setSeat':
        return this.setSeat(s, msg.seat, msg.kind, msg.persona);
      case 'takeSeat':
        return this.takeSeat(s, msg.seat);
      case 'stand':
        return this.stand(s);
      case 'setAvatar':
        return this.setAvatar(s, msg.avatar);
      case 'ready':
        return this.setReady(s, msg.ready);
      case 'start':
        return this.start(s);
      case 'action':
        return this.action(s, msg.decisionId, msg.action);
      case 'resync':
        return this.resync(s);
      case 'chat': {
        const text = cleanChat(msg.text, MAX_CHAT);
        return text ? this.chat(s, { text }) : fail('bad_message', 'empty chat message');
      }
      case 'quick':
        return this.chat(s, { text: '', phrase: msg.phrase });
      case 'browse':
        return this.browse(client, s);
    }
  }

  private hello(client: Client, msg: Extract<ClientMessage, { t: 'hello' }>): void {
    if (client.session) return fail('already_greeted', 'hello was already received on this connection');
    if (msg.protocol !== PROTOCOL_VERSION) {
      this.sendRaw(client, { t: 'error', code: 'bad_protocol', message: `server speaks protocol ${PROTOCOL_VERSION}; please reload` });
      this.safeClose(client, CLOSE.badProtocol, 'protocol mismatch');
      return;
    }
    const name = cleanName(msg.name);
    const avatar = cleanAvatar(msg.avatar);
    let s = msg.token ? this.sessions.get(msg.token) : undefined;
    if (s) {
      const old = s.client;
      if (old && old !== client) {
        old.session = null;
        s.client = null;
        this.sendRaw(old, { t: 'error', code: 'session_replaced', message: 'this session was opened on another connection' });
        this.safeClose(old, CLOSE.replaced, 'replaced');
      }
      this.clearTimer(s.graceTimer);
      this.clearTimer(s.expiryTimer);
      s.graceTimer = s.expiryTimer = null;
      // Names are fixed while playing (the match shows the name it started with).
      if (!(s.room?.phase === 'playing' && s.room.seatOf(s) >= 0)) {
        s.name = name;
        s.avatar = s.room?.faceFor(s, avatar) ?? avatar;
      }
    } else {
      if (this.sessions.size >= this.o.maxSessions) {
        this.sendRaw(client, { t: 'error', code: 'server_full', message: 'server is full, try again later' });
        this.safeClose(client, CLOSE.serverFull, 'server full');
        return;
      }
      s = this.newSession(newToken(), name, avatar);
    }
    this.clearTimer(client.helloTimer);
    s.client = client;
    client.session = s;
    this.send(s, { t: 'welcome', protocol: PROTOCOL_VERSION, token: s.token, name: s.name, serverTime: this.sched.now() });
    const room = s.room;
    if (!room) {
      this.send(s, { t: 'room', room: null });
      return;
    }
    this.broadcastRoom(room);
    this.sendSnapshot(s, room);
  }

  private createRoom(s: Session, config: RulesetConfig, timing: TimingConfig | undefined, level = 'normal', listed = true): void {
    if (this.rooms.size >= this.o.maxRooms) return fail('server_full', 'too many rooms, try again later');
    const cfg = sanitizeConfig(config) ?? fail('bad_config', `unknown variant ${String(config.variant)}`);
    if (!isLevel(level)) return fail('bad_level', `unknown level ${level}`);
    if (s.room) this.leave(s);
    const make = this.opts.code ?? randomCode;
    let code = make();
    while (this.rooms.has(code)) code = make();
    const room = new Room(code, cfg, { ...(timing ?? DEFAULT_TIMING) }, level, listed);
    this.rooms.set(code, room);
    room.members.add(s);
    room.seats[0] = { kind: 'human', session: s, ready: false };
    room.host = s;
    s.room = room;
    this.log(`room ${code} created (${cfg.variant})`);
    this.broadcastRoom(room);
  }

  private joinRoom(s: Session, input: string, sit = false): void {
    const room = this.rooms.get(normalizeCode(input)) ?? fail('room_not_found', 'no room with that code');
    if (s.room === room) {
      this.resync(s);
      return;
    }
    if (room.removed.has(s.token)) return fail('removed', 'the host removed you from this table');
    if (room.members.size >= this.o.maxMembersPerRoom) return fail('room_full', 'room is full');
    if (s.room) this.leave(s);
    room.members.add(s);
    s.room = room;
    this.clearTimer(room.deleteTimer);
    room.deleteTimer = null;
    room.host ??= s;
    s.avatar = room.faceFor(s, s.avatar);
    if (sit) this.seatArrival(s, room);
    this.broadcastRoom(room);
    if (room.match) this.sendSnapshot(s, room);
  }

  /** Someone who came to play: the first open seat, or mid-match the one they left. */
  private seatArrival(s: Session, room: Room): void {
    if (room.phase !== 'playing') {
      const open = room.seats.findIndex((x) => x.kind === 'open');
      if (open >= 0) room.seats[open] = { kind: 'human', session: s, ready: true };
      return;
    }
    const mine = room.vacated.get(s.token);
    if (mine !== undefined && room.seats[mine]?.kind === 'bot' && !this.knowsAnother(room, mine, s)) this.humanTakeover(room, mine, s);
  }

  private setConfig(s: Session, config: RulesetConfig, timing: TimingConfig | undefined): void {
    const room = this.requireHost(s);
    this.requireLobby(room);
    const next = sanitizeConfig(config) ?? fail('bad_config', `unknown variant ${String(config.variant)}`);
    room.resize(seatCount(next));
    room.config = next;
    if (timing) room.timing = { ...timing };
    for (const x of room.seats) if (x.kind === 'human') x.ready = false;
    this.broadcastRoom(room);
  }

  private setLevel(s: Session, level: string, seat: Seat | undefined): void {
    const room = this.requireHost(s);
    this.requireLobby(room);
    if (!isLevel(level)) return fail('bad_level', `unknown level ${level}`);
    if (seat === undefined) {
      room.level = level;
      for (const x of room.seats) if (x.kind === 'bot') x.level = level;
    } else {
      const x = room.seats[seat];
      if (!x || x.kind === 'human') return fail('seat_taken', 'no house player sits there');
      // whoever the house sends to an open seat plays at the room's level
      if (x.kind === 'open') room.level = level;
      else x.level = level;
    }
    this.broadcastRoom(room);
  }

  private setAvatar(s: Session, wanted: string): void {
    const room = this.requireRoom(s), avatar = cleanAvatar(wanted);
    // the match shows the character it started with
    if (room.phase === 'playing' && room.seatOf(s) >= 0) return fail('bad_phase', 'a match is in progress');
    if (room.facesBut(s).has(avatar)) return fail('avatar_taken', 'somebody at the table plays as that character');
    s.avatar = avatar;
    this.broadcastRoom(room);
  }

  private setListed(s: Session, listed: boolean): void {
    const room = this.requireHost(s);
    room.listed = listed;
    this.broadcastRoom(room);
  }

  private kick(s: Session, member: number): void {
    const room = this.requireHost(s);
    const out = [...room.members].find((m) => m.id === member);
    if (!out || out === s) return fail('not_in_room', 'there is no such player at this table');
    this.send(out, { t: 'error', code: 'removed', message: 'the host removed you from this table' });
    this.leave(out);
    room.vacated.delete(out.token);
    room.removed.add(out.token);
  }

  /** Listed tables around this connection. */
  private browse(client: Client, s: Session): void {
    const here = client.transport.network;
    const tables = here === undefined ? [] : [...this.rooms.values()].filter((r) => r.listed && r.host?.client?.transport.network === here && !r.removed.has(s.token));
    this.send(s, { t: 'tables', tables: tables.slice(0, 20).map((r) => this.tableInfo(r)) });
  }

  private setSeat(s: Session, seat: Seat, kind: 'bot' | 'open', persona: string | undefined): void {
    const room = this.requireHost(s);
    this.requireLobby(room);
    if (!room.seats[seat]) fail('seat_taken', 'there is no such seat at this table');
    if (kind === 'bot') {
      if (persona !== undefined && !isPersona(persona)) return fail('bad_persona', `unknown persona ${persona}`);
      const others = room.seats.flatMap((x, i) => (x.kind === 'bot' && i !== seat ? [x.persona] : []));
      const was = room.seats[seat];
      room.seats[seat] = { kind: 'bot', persona: persona ?? pickPersona(others, room.faces()), level: was?.kind === 'bot' ? was.level : room.level };
    } else {
      room.seats[seat] = { kind: 'open' };
    }
    // a human who sat there (possibly the host) is now a spectator: still a member
    this.broadcastRoom(room);
  }

  private takeSeat(s: Session, seat: Seat): void {
    const room = this.requireRoom(s);
    const current = room.seatOf(s);
    if (room.phase === 'playing') {
      if (current >= 0) return fail('bad_phase', 'a match is in progress');
      if (room.seats[seat]?.kind !== 'bot') return fail('seat_taken', 'that seat is not free');
      if (this.knowsAnother(room, seat, s)) return fail('seen_hand', 'you have seen another hand of this deal');
      this.humanTakeover(room, seat, s);
      this.broadcastRoom(room);
      this.sendSnapshot(s, room);
      return;
    }
    if (current === seat) {
      this.broadcastRoom(room);
      return;
    }
    if (room.seats[seat]?.kind !== 'open') return fail('seat_taken', 'that seat is not open');
    if (current >= 0) room.seats[current] = { kind: 'open' };
    room.seats[seat] = { kind: 'human', session: s, ready: false };
    this.broadcastRoom(room);
  }

  private stand(s: Session): void {
    const room = this.requireRoom(s);
    const seat = room.seatOf(s);
    if (seat < 0) return fail('not_seated', 'you are not seated');
    if (room.phase === 'playing') this.vacate(room, seat, s);
    else room.seats[seat] = { kind: 'open' };
    this.broadcastRoom(room);
    if (room.match) this.sendSnapshot(s, room);
  }

  private setReady(s: Session, ready: boolean): void {
    const room = this.requireRoom(s);
    this.requireLobby(room);
    const seat = room.seats[room.seatOf(s)];
    if (seat?.kind !== 'human') return fail('not_seated', 'take a seat first');
    seat.ready = ready;
    this.broadcastRoom(room);
  }

  private start(s: Session): void {
    const room = this.requireHost(s);
    this.requireLobby(room);
    const waiting = room.seats.flatMap((x) => (x.kind === 'human' && x.session !== s && !x.ready ? [x.session.name] : []));
    if (waiting.length) return fail('not_ready', `waiting for ${waiting.join(', ')}`);
    this.startMatch(room);
  }

  private action(s: Session, decisionId: string, action: Extract<ClientMessage, { t: 'action' }>['action']): void {
    const room = this.requireRoom(s);
    if (room.phase !== 'playing' || !room.match) return fail('bad_phase', 'no match is running');
    const seat = room.seatOf(s);
    if (seat < 0) return fail('not_seated', 'spectators cannot act');
    const res = room.match.submit(seat, decisionId, action);
    if (!res.ok) fail(res.late ? 'late' : 'rejected', res.error);
  }

  private resync(s: Session): void {
    const room = s.room;
    if (!room) {
      this.send(s, { t: 'room', room: null });
      return;
    }
    this.send(s, { t: 'room', room: this.roomInfo(room, s) });
    this.sendSnapshot(s, room);
  }

  private chat(s: Session, line: { text: string; phrase?: QuickPhrase }): void {
    const room = this.requireRoom(s);
    if (!s.chat.take()) return fail('chat_rate_limited', 'slow down');
    const seat = room.seatOf(s);
    for (const m of room.members) this.send(m, { t: 'chat', from: s.name, seat: seat >= 0 ? seat : null, ...line, at: this.sched.now(), you: m === s });
  }

  /** A client's own measure of its round trip. Others hear of it only when it changes how it feels. */
  private measured(s: Session, rtt: number): void {
    const news = linkQuality(s.rtt) !== linkQuality(rtt);
    s.rtt = rtt;
    if (news && s.room) this.broadcastRoom(s.room);
  }

  // ───────────────────────────── rooms & matches ─────────────────────────────

  private requireRoom(s: Session): Room {
    return s.room ?? fail('not_in_room', 'join a room first');
  }

  private requireHost(s: Session): Room {
    const room = this.requireRoom(s);
    if (room.host !== s) return fail('not_host', 'only the host can do that');
    return room;
  }

  private requireLobby(room: Room): void {
    if (room.phase === 'playing') fail('bad_phase', 'a match is in progress');
  }

  private newSession(token: string, name: string, avatar: string): Session {
    const s = new Session(this.nextSessionId++, token, name, avatar, new TokenBucket(this.o.chatRate.perSecond, this.o.chatRate.burst, () => this.sched.now()));
    this.sessions.set(token, s);
    return s;
  }

  private matchOptions(room: Room): Omit<HostOptions, 'config' | 'seats' | 'seed' | 'timing'> {
    return {
      scheduler: this.sched,
      pacing: this.o.pacing,
      send: (to, update) => this.routeGame(room, to, update),
      lag: (seat) => {
        const x = room.seats[seat];
        return LAG_BASE + Math.min(LAG_MAX, (x?.kind === 'human' && x.session.rtt) || 0);
      },
      onChange: (h) => {
        if (room.match === h) this.persistSoon(room);
      },
      onGameOver: (h) => {
        if (room.match === h) this.finish(room);
      },
      log: (m) => this.log(`room ${room.code}: ${m}`),
    };
  }

  private startMatch(room: Room): void {
    const used = room.personas();
    room.seats.forEach((x, i) => {
      if (x.kind !== 'open') return;
      const p = pickPersona(used, room.faces());
      used.push(p);
      room.seats[i] = { kind: 'bot', persona: p, level: room.level };
    });
    room.vacated.clear();
    room.knows.clear();
    const seats: SeatSetup[] = room.seats.map((x) => {
      if (x.kind === 'human') return humanSetup(x.session);
      return x.kind === 'bot' ? botSetup(x.persona, x.level) : botSetup(AUTOPLAY_PERSONA, room.level);
    });
    room.match?.dispose();
    const host = new MatchHost({ config: room.config, seats, seed: this.opts.seed?.(), timing: room.timing, ...this.matchOptions(room) });
    room.match = host;
    room.phase = 'playing';
    room.seats.forEach((x, i) => {
      if (x.kind === 'human' && x.session.client) host.setConnected(i, true);
    });
    this.broadcastRoom(room);
    try {
      host.start();
    } catch (e) {
      host.dispose();
      room.match = null;
      room.phase = 'lobby';
      this.broadcastRoom(room);
      throw e;
    }
    this.log(`room ${room.code}: match started`);
    this.persistSoon(room);
  }

  private finish(room: Room): void {
    room.phase = 'finished';
    for (const x of room.seats) if (x.kind === 'human') x.ready = false;
    room.vacated.clear();
    this.log(`room ${room.code}: match finished`);
    this.broadcastRoom(room);
  }

  /** Route a MatchHost update to the session(s) it is for. */
  private routeGame(room: Room, to: Recipient, update: GameUpdate): void {
    const msg: ServerMessage = { t: 'game', update };
    if (to === 'spectator') {
      for (const m of room.members) if (m.client && room.seatOf(m) < 0) this.send(m, msg);
      return;
    }
    const x = room.seats[to];
    if (x?.kind !== 'human' || !x.session.client) return;
    if (update.snapshot) x.session.snapshots++;
    this.send(x.session, msg);
  }

  /** Send a snapshot of the room's match to one member (seat view while playing their seat). */
  private sendSnapshot(s: Session, room: Room): void {
    const m = room.match;
    if (!m || !s.client) return;
    const seat = room.seatOf(s);
    if (room.phase === 'playing' && seat >= 0) {
      const before = s.snapshots;
      m.setConnected(seat, true); // re-plans timers; delivers a snapshot itself if it was away
      if (s.snapshots === before) this.send(s, { t: 'game', update: m.snapshot(seat) });
    } else {
      this.send(s, { t: 'game', update: m.snapshot('spectator') });
    }
  }

  /** A player gives up their seat in the running match, and may have it back. */
  private vacate(room: Room, seat: Seat, s: Session): void {
    room.vacated.set(s.token, seat);
    if (room.match) room.knows.set(s.token, { seat, hand: room.match.game.state.handsPlayed });
    this.botTakeover(room, seat);
  }

  /** Whether they have seen the tiles of a different seat in the hand being played. */
  private knowsAnother(room: Room, seat: Seat, s: Session): boolean {
    const known = room.knows.get(s.token);
    return known !== undefined && known.seat !== seat && known.hand === room.match?.game.state.handsPlayed;
  }

  /** Hand a seat in the running match to a bot. */
  private botTakeover(room: Room, seat: Seat): void {
    const p = pickPersona(room.personas(), room.faces());
    room.seats[seat] = { kind: 'bot', persona: p, level: room.level };
    room.match?.replaceSeat(seat, botSetup(p, room.level));
  }

  /** Hand a house player's seat in the running match to a member. Follow with sendSnapshot, which connects them. */
  private humanTakeover(room: Room, seat: Seat, s: Session): void {
    room.vacated.delete(s.token);
    room.seats[seat] = { kind: 'human', session: s, ready: true };
    room.match?.replaceSeat(seat, humanSetup(s));
  }

  /** Remove a session from its room. */
  private leave(s: Session): void {
    const room = s.room;
    if (!room) return;
    this.clearTimer(s.graceTimer);
    s.graceTimer = null;
    const seat = room.seatOf(s);
    if (seat >= 0) {
      if (room.phase === 'playing' && room.match) this.vacate(room, seat, s);
      else room.seats[seat] = { kind: 'open' };
    }
    room.members.delete(s);
    s.room = null;
    if (room.host === s) room.host = this.pickHost(room);
    if (s.client) this.send(s, { t: 'room', room: null });
    else this.scheduleExpiry(s);
    if (room.members.size === 0) this.scheduleDelete(room);
    this.broadcastRoom(room);
  }

  private graceExpired(s: Session): void {
    s.graceTimer = null;
    if (s.client || !s.room) return;
    this.log(`room ${s.room.code}: ${s.name} did not return in time`);
    this.leave(s);
  }

  private pickHost(room: Room): Session | null {
    const seated = room.seats.flatMap((x) => (x.kind === 'human' ? [x.session] : []));
    const specs = room.spectators();
    return (
      seated.find((m) => m.client) ?? seated[0] ?? specs.find((m) => m.client) ?? specs[0] ?? null
    );
  }

  private scheduleDelete(room: Room): void {
    if (room.deleteTimer !== null) return;
    room.deleteTimer = this.sched.setTimeout(() => {
      room.deleteTimer = null;
      if (room.members.size === 0 && this.rooms.get(room.code) === room) this.deleteRoom(room);
    }, this.o.emptyRoomMs);
  }

  private deleteRoom(room: Room): void {
    room.match?.dispose();
    room.match = null;
    this.clearTimer(room.persistTimer);
    room.persistTimer = null;
    this.rooms.delete(room.code);
    this.unpersist(room);
    for (const m of room.members) m.room = null;
    room.members.clear();
    this.log(`room ${room.code} deleted`);
  }

  private scheduleExpiry(s: Session): void {
    this.clearTimer(s.expiryTimer);
    s.expiryTimer = this.sched.setTimeout(() => {
      s.expiryTimer = null;
      if (!s.client && !s.room && this.sessions.get(s.token) === s) this.sessions.delete(s.token);
    }, this.o.sessionTtlMs);
  }

  // ───────────────────────────── room info ─────────────────────────────

  private roomInfo(room: Room, viewer: Session | null): RoomInfo {
    const seats: SeatInfo[] = room.seats.map((x, seat) => {
      if (x.kind === 'human') {
        const s = x.session;
        const rtt = s.client && s.rtt !== undefined ? { rtt: s.rtt } : {};
        return { seat, kind: 'human', name: s.name, avatar: s.avatar, member: s.id, ...rtt, connected: s.client !== null, ready: x.ready, you: s === viewer };
      }
      if (x.kind === 'bot') {
        const p = personaById(x.persona);
        return { seat, kind: 'bot', name: p.name, avatar: p.portrait, persona: p.id, level: x.level, connected: true, ready: true, you: false };
      }
      return { seat, kind: 'open', name: '', avatar: '', connected: false, ready: false, you: false };
    });
    return {
      code: room.code,
      hostSeat: room.host ? room.seatOf(room.host) : -1,
      config: room.config,
      seats,
      phase: room.phase,
      timing: room.timing,
      level: room.level,
      listed: room.listed,
      spectators: room.spectators().map((s) => ({ member: s.id, name: s.name, avatar: s.avatar, connected: s.client !== null, you: s === viewer })),
      youAreHost: viewer !== null && room.host === viewer,
    };
  }

  /** Something about the room changed: tell its members, and keep it. */
  private broadcastRoom(room: Room): void {
    this.persistSoon(room);
    for (const m of room.members) if (m.client) this.send(m, { t: 'room', room: this.roomInfo(room, m) });
  }

  // ───────────────────────────── persistence ─────────────────────────────

  private persistSoon(room: Room): void {
    if (!this.store || room.persistTimer !== null || this.rooms.get(room.code) !== room) return;
    room.persistTimer = this.sched.setTimeout(() => {
      room.persistTimer = null;
      this.persistNow(room);
    }, this.o.persistDebounceMs);
  }

  private persistNow(room: Room): void {
    if (!this.store || this.rooms.get(room.code) !== room) return;
    const running = room.phase === 'playing' && room.match && !room.match.over ? room.match : null;
    const table: PersistedTable = {
      config: room.config,
      timing: room.timing,
      seats: room.seats.map((x) => (x.kind === 'bot' ? { kind: 'bot', persona: x.persona, level: x.level } : { kind: x.kind })),
    };
    const member = (s: Session, ready = false): PersistedMember => ({ token: s.token, name: s.name, avatar: s.avatar, ...(ready ? { ready } : {}) });
    const past = [...new Set([...room.removed, ...room.vacated.keys(), ...room.knows.keys()])].flatMap((token): PersistedPast[] => {
      const s = this.sessions.get(token), seat = room.vacated.get(token), knows = room.knows.get(token);
      // once the lobby has forgotten someone, their token opens nothing any more
      if (!s) return [];
      return [{ ...member(s), ...(room.removed.has(token) ? { removed: true } : {}), ...(seat === undefined ? {} : { seat }), ...(knows ? { knows } : {}) }];
    });
    const data: PersistedRoom = {
      version: 1,
      code: room.code,
      savedAt: Date.now(),
      match: running?.serialize() ?? null,
      ...(running ? {} : { table }),
      level: room.level,
      listed: room.listed,
      humans: room.seats.map((x) => (x.kind === 'human' ? member(x.session, x.ready) : null)),
      spectators: room.spectators().map((s) => member(s)),
      ...(past.length ? { past } : {}),
      hostToken: room.host?.token ?? null,
    };
    try {
      this.store.save(data);
    } catch (e) {
      this.log(`room ${room.code}: could not persist: ${errText(e)}`);
    }
  }

  private unpersist(room: Room): void {
    try {
      this.store?.remove(room.code);
    } catch (e) {
      this.log(`room ${room.code}: could not remove its record: ${errText(e)}`);
    }
  }

  private restoreRoom(data: PersistedRoom): boolean {
    if (this.rooms.has(data.code)) return false;
    const saved = data.match, laid = saved ?? data.table;
    if (!laid) return false;
    const config = sanitizeConfig(laid.config) ?? fail('bad_config', `unknown variant ${String(laid.config.variant)}`);
    // rooms saved before there were levels played their best
    const room = new Room(data.code, config, laid.timing, isLevel(data.level) ? data.level : 'hard', data.listed ?? true);
    const match = saved ? MatchHost.restore(saved, this.matchOptions(room)) : null;
    if (match?.over) {
      match.dispose();
      this.unpersist(room);
      return false;
    }
    const claim = (m: PersistedMember): Session | null => {
      const existing = this.sessions.get(m.token);
      if (existing?.room) return null;
      const s = existing ?? this.newSession(m.token, cleanName(m.name), cleanAvatar(m.avatar));
      room.members.add(s);
      s.room = room;
      return s;
    };
    const orphaned: Seat[] = [];
    laid.seats.forEach((x, i) => {
      const h = data.humans[i];
      const s = x.kind === 'human' && h ? claim(h) : null;
      if (s) room.seats[i] = { kind: 'human', session: s, ready: saved !== null || h?.ready === true };
      else if (x.kind === 'bot' && x.persona && isPersona(x.persona)) room.seats[i] = { kind: 'bot', persona: x.persona, level: x.level ?? room.level };
      else if (saved) orphaned.push(i);
    });
    for (const m of data.spectators) claim(m);
    for (const p of data.past ?? []) {
      if (!this.sessions.has(p.token)) this.scheduleExpiry(this.newSession(p.token, cleanName(p.name), cleanAvatar(p.avatar)));
      if (p.removed) room.removed.add(p.token);
      if (p.seat !== undefined) room.vacated.set(p.token, p.seat);
      if (p.knows) room.knows.set(p.token, p.knows);
    }
    const hostSession = data.hostToken ? this.sessions.get(data.hostToken) : undefined;
    room.host = hostSession && room.members.has(hostSession) ? hostSession : this.pickHost(room);
    this.rooms.set(room.code, room);
    if (match) {
      room.match = match;
      room.phase = 'playing';
      for (const i of orphaned) this.botTakeover(room, i);
      match.start();
    }
    for (const s of room.members) {
      this.clearTimer(s.graceTimer);
      s.graceTimer = this.sched.setTimeout(() => this.graceExpired(s), this.o.graceMs);
    }
    if (room.members.size === 0) this.scheduleDelete(room);
    return true;
  }

  // ───────────────────────────── low-level send ─────────────────────────────

  private send(s: Session, msg: ServerMessage): void {
    if (s.client) this.sendRaw(s.client, msg);
  }

  private sendRaw(client: Client, msg: ServerMessage): void {
    if (client.closed && msg.t !== 'error') return;
    try {
      client.transport.send(msg);
    } catch (e) {
      this.log(`client ${client.id}: send failed: ${errText(e)}`);
    }
  }

  /** Close a connection; frames that still arrive before the close event are ignored. */
  private safeClose(client: Client, code: number, reason: string): void {
    client.closed = true;
    try {
      client.transport.close(code, reason);
    } catch (e) {
      this.log(`client ${client.id}: close failed: ${errText(e)}`);
    }
  }

  private clearTimer(h: unknown): void {
    if (h !== null && h !== undefined) this.sched.clearTimeout(h);
  }
}
