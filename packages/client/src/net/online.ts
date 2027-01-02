/**
 * The client of a lobby, wherever that is: on the server, in this page or in another player's
 * browser (links.ts). Holds the room, the chat and the running match, measures the connection, and
 * comes back by itself after a drop.
 */
import { pack, t } from '../i18n/index.ts';
import { batch, signal } from '@preact/signals';
import type { Level } from '@mahjong/ai';
import type { Action, RulesetConfig, Seat, TileId } from '@mahjong/engine';
import { PROTOCOL_VERSION, type ClientMessage, type GameUpdate, type QuickPhrase, type RoomInfo, type ServerMessage, type TableInfo, type TimingConfig } from '@mahjong/protocol';
import { ahead, catchUp } from './ahead.ts';
import type { Channel } from './channel.ts';
import type { MatchTransport } from './transport.ts';
import { KEYS } from '../state/storage.ts';
import type { Link } from './links.ts';
import { MeetError, type MeetFailure, type MeetStep } from './meet.ts';

const ROOM_KEY = KEYS.room;
/** How long after the last sign of a room we still try to return to it on load. */
const ROOM_MEMORY_MS = 6 * 60 * 60 * 1000;

function rememberRoom(code: string): void {
  try {
    localStorage.setItem(ROOM_KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    /* storage full or blocked */
  }
}
export function forgetRoom(): void {
  try {
    localStorage.removeItem(ROOM_KEY);
  } catch {
    /* ignore */
  }
}
/** The room this browser was last seated in, if recent: worth reconnecting to on load. */
export function rememberedRoom(): string | null {
  try {
    const raw = localStorage.getItem(ROOM_KEY);
    if (!raw) return null;
    const { code, at } = JSON.parse(raw) as { code: string; at: number };
    if (typeof code !== 'string' || !(Date.now() - at < ROOM_MEMORY_MS)) {
      forgetRoom();
      return null;
    }
    return code;
  } catch {
    forgetRoom();
    return null;
  }
}

export interface ChatLine {
  id: number;
  from: string;
  /** Who they were at the time. Absent for somebody who had left. */
  avatar?: string;
  seat: Seat | null;
  text: string;
  phrase?: QuickPhrase;
  you: boolean;
  /** When it arrived, by this page's own clock (performance.now). */
  at: number;
}

export type ConnState = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'replaced' | 'outdated';

function errorText(code: string, message: string): string {
  switch (code) {
    case 'room_not_found': return t('No table has that code. Check it with the host.');
    case 'room_full': return t('That table is full.');
    case 'seat_taken': return t('Someone else took that seat.');
    case 'seen_hand': return t('You have seen another hand of this deal. You can sit here from the next hand on.');
    case 'too_many_players': return t('Four people are seated. Open a seat before switching to three-player rules.');
    case 'not_ready': return t('Everyone seated needs to be ready first.');
    case 'not_host': return t('Only the host can do that.');
    case 'removed': return t('The host removed you from the table.');
    case 'room_closed': return t('The host ended the table.');
    case 'bad_protocol': return t('This table uses a different version of the game. Reload the page on every device.');
    case 'session_replaced': return t('Your seat is open in another tab.');
    case 'rate_limited': return t('Slow down a little — too many messages.');
    case 'chat_rate_limited': return t('You are sending messages too quickly.');
    case 'server_full': return t('The server is full right now. Try again in a minute.');
    case 'bad_config': return t('The server did not accept those rules.');
    case 'rejected': return t('That move is not allowed right now.');
    // the rest are faults rather than news, and the server words them in English
    default: return pack() ? t('That did not work. Please try again.') : message;
  }
}

function failureText(why: MeetFailure): string {
  switch (why) {
    case 'nobody': return t('No table answers to that code. Check it with the host, whose page must stay open.');
    case 'offline': return t('The services that connect players cannot be reached. Check your internet connection.');
    default: return t('Your networks would not let the two browsers connect. Try another network, such as a phone hotspot.');
  }
}

/** Codes after which the lobby will not have us back. */
const FINAL = new Set(['removed', 'room_closed', 'bad_protocol', 'session_replaced']);

const PING_EVERY = 8000;
/** More of them at first, to know soon how far away the table is. */
const FIRST_PINGS = [1200, 2400, 3600, 5000];
/** This many pings in a row, over this long, without any answer: the connection counts as lost. */
const PING_MISSES = 3;
const SILENCE = 20_000;
const WELCOME_WITHIN = 12_000;
/** A host who reloads is back in seconds, one who walks to another room in minutes. */
const GIVE_UP = 6 * 60_000;
const RETRY_MAX = 15_000;
/** A discard shown ahead is confirmed within a round trip. After this long besides, ask how things stand. */
const UNCONFIRMED = 4000;
/** From here on a discard is shown before the table has answered (ahead.ts). Below, nobody can tell. */
const NOTICEABLE = 70;

export class OnlineClient {
  readonly state = signal<ConnState>('connecting');
  /** How far a first connection to another browser has come. */
  readonly step = signal<MeetStep>('looking');
  /** How the frames travel. */
  readonly path = signal<Channel['path'] | null>(null);
  readonly room = signal<RoomInfo | null>(null);
  /** Tables on this network, by the server's word. Null until it has given it. */
  readonly tables = signal<TableInfo[] | null>(null);
  readonly chat = signal<ChatLine[]>([]);
  readonly error = signal<string | null>(null);
  readonly name = signal('');
  /** Round trip to the lobby, ms. */
  readonly latency = signal<number | null>(null);
  private channel: Channel | null = null;
  private dialing: AbortController | null = null;
  private tries = 0;
  private lostAt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private welcomeTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private unanswered = 0;
  /** When the first of those pings went out. */
  private askedAt = 0;
  /** The last few round trips, ms. */
  private trips: number[] = [];
  private gameListeners = new Set<(u: GameUpdate) => void>();
  private lastGame: GameUpdate | null = null;
  /** A discard already on screen that the table has yet to confirm. */
  private shown: { decisionId: string; tile: TileId } | null = null;
  private outbox: ClientMessage[] = [];
  private greeted = false;
  /** Has been at this table before: its host may only be reloading. */
  private known = false;
  /** Has left a room, but the lobby has yet to say so: what it says about that room until then is old. */
  private leaving = false;
  private ended = false;
  private nextLine = 1;

  constructor(
    private profile: { name: string; avatar: string },
    readonly link: Link,
  ) {
    this.dial();
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('online', this.onNetwork);
  }

  /** The table is in a browser, this one or another. */
  get hosted(): boolean {
    return this.link.kind !== 'server';
  }

  // ───────────────────────────── connection ─────────────────────────────

  private dial(): void {
    if (this.ended) return;
    clearTimeout(this.retryTimer);
    const dialing = (this.dialing = new AbortController());
    this.link.open(dialing.signal, (s) => (this.step.value = s)).then(
      (channel) => {
        if (this.ended || this.dialing !== dialing) return channel.close();
        this.dialing = null;
        this.use(channel);
      },
      (e: unknown) => {
        if (this.ended || this.dialing !== dialing) return;
        this.dialing = null;
        const why = e instanceof MeetError ? e.why : 'offline';
        if (this.link.kind === 'server' || (this.known && this.link.kind === 'code' && Date.now() - this.lostAt < GIVE_UP)) this.retry();
        else this.end(this.known ? t('The table did not come back. The host may have closed it.') : failureText(why));
      },
    );
  }

  private use(channel: Channel): void {
    this.channel = channel;
    this.greeted = false;
    this.unanswered = 0;
    channel.onMessage = (text) => {
      if (this.channel === channel) this.receive(text);
    };
    channel.onClose = (code) => {
      if (this.channel === channel) this.lost(code);
    };
    this.welcomeTimer = setTimeout(() => this.hangUp(), WELCOME_WITHIN);
    const token = this.link.token();
    this.raw({ t: 'hello', protocol: PROTOCOL_VERSION, name: this.profile.name, avatar: this.profile.avatar, ...(token ? { token } : {}) });
  }

  /** Drop the connection ourselves, as if it had been lost. */
  private hangUp(): void {
    const channel = this.channel;
    if (!channel) return;
    this.lost();
    channel.close();
  }

  private lost(code?: number): void {
    this.channel = null;
    this.greeted = false;
    this.trips = [];
    this.shown = null;
    clearTimeout(this.welcomeTimer);
    clearInterval(this.pingTimer);
    batch(() => {
      this.path.value = null;
      this.latency.value = null;
    });
    if (this.ended) return;
    if (code === 4000) return this.end(errorText('bad_protocol', ''), 'outdated');
    if (code === 4001) return this.end(errorText('session_replaced', ''), 'replaced');
    if (this.link.kind === 'table' || this.link.kind === 'paired') return this.end(t('Connection lost. If the host is still playing, pair again to return to your seat.'));
    this.lostAt ||= Date.now();
    // a channel that opens and then says nothing is no better than none
    if (!this.known && this.hosted && this.tries >= 2) return this.end(failureText('blocked'));
    this.state.value = this.known ? 'reconnecting' : 'connecting';
    this.retry();
  }

  private retry(): void {
    const delay = Math.min(RETRY_MAX, 500 * 2 ** this.tries++) * (0.75 + Math.random() * 0.5);
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.dial(), delay);
  }

  /** Something has changed for the better: do not wait for the next try. */
  private onNetwork = () => {
    if (this.ended || this.channel || this.dialing) return;
    this.tries = 0;
    this.dial();
  };

  private onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    this.onNetwork();
    if (!this.greeted) return;
    // a page that slept may hold a connection that died: find out now
    this.ping();
    if (this.room.value?.phase === 'playing') this.send({ t: 'resync' });
  };

  private ping = (): void => {
    const now = performance.now();
    // by the clock as well: the first pings follow each other closely, and some lines stall for seconds
    if (this.unanswered >= PING_MISSES && now - this.askedAt >= SILENCE) return this.hangUp();
    if (!this.unanswered++) this.askedAt = now;
    const rtt = this.latency.value;
    this.raw({ t: 'ping', at: now, ...(rtt !== null && this.link.kind !== 'table' ? { rtt } : {}) });
  };

  // ───────────────────────────── messages ─────────────────────────────

  private receive(text: string): void {
    this.unanswered = 0;
    let m: ServerMessage;
    try {
      m = JSON.parse(text) as ServerMessage;
    } catch {
      return;
    }
    if (m && typeof m.t === 'string') this.handle(m);
  }

  private handle(m: ServerMessage): void {
    switch (m.t) {
      case 'welcome': {
        const { channel } = this;
        clearTimeout(this.welcomeTimer);
        this.link.remember(m.token);
        this.greeted = true;
        this.known = true;
        this.tries = this.lostAt = 0;
        batch(() => {
          this.name.value = m.name;
          this.state.value = 'open';
          this.path.value = this.channel?.path ?? null;
        });
        // the connection was lost before the lobby heard of it
        if (this.leaving && !this.outbox.some((q) => q.t === 'leaveRoom')) this.raw({ t: 'leaveRoom' });
        for (const q of this.outbox.splice(0)) this.raw(q);
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(this.ping, PING_EVERY);
        this.ping();
        for (const ms of FIRST_PINGS) setTimeout(() => this.greeted && this.channel === channel && this.ping(), ms);
        break;
      }
      case 'room':
        if (this.leaving && m.room) break;
        this.leaving = false;
        // back at a table whose host gave our place away, or there for the first time
        if (!m.room && this.link.code) {
          this.joinRoom(this.link.code);
          break;
        }
        // a rematch counts its updates from the beginning
        if (!m.room || (m.room.phase === 'playing' && this.room.value && this.room.value.phase !== 'playing')) this.lastGame = null;
        this.room.value = m.room;
        if (this.link.kind === 'server') {
          if (m.room) rememberRoom(m.room.code);
          else forgetRoom();
        }
        break;
      case 'game': {
        if (this.leaving) break;
        this.lastGame = m.update;
        const { shown } = this;
        // sent before the table had our discard, which is on its way
        if (shown && shown.decisionId === m.update.decisionId) break;
        this.shown = null;
        this.publish(shown ? catchUp(m.update, shown.tile) : m.update);
        break;
      }
      case 'chat': {
        const room = this.room.value;
        const avatar = (m.seat !== null ? room?.seats[m.seat] : room?.spectators.find((x) => (m.you ? x.you : x.name === m.from)))?.avatar;
        this.chat.value = [...this.chat.value.slice(-99), { id: this.nextLine++, from: m.from, seat: m.seat, text: m.text, you: m.you ?? false, at: performance.now(), ...(avatar ? { avatar } : {}), ...(m.phrase ? { phrase: m.phrase } : {}) }];
        break;
      }
      case 'tables':
        this.tables.value = m.tables;
        break;
      case 'pong': {
        this.trips = [...this.trips.slice(-4), Math.min(60_000, Math.max(0, performance.now() - m.at))];
        // the middle one: a slow answer now and then is not a slow connection
        this.latency.value = Math.round(this.trips.toSorted((a, b) => a - b)[this.trips.length >> 1]!);
        break;
      }
      case 'error':
        if (m.code === 'late' || m.code === 'rejected') this.send({ t: 'resync' });
        // the clock ran out while the move was on its way, and the player will see what was played instead
        if (m.code === 'late') break;
        if (FINAL.has(m.code) && (this.hosted || m.code !== 'removed')) {
          this.end(errorText(m.code, m.message), m.code === 'bad_protocol' ? 'outdated' : m.code === 'session_replaced' ? 'replaced' : 'closed');
          break;
        }
        // the lobby is there but the table is not, or has no room for us
        if (this.link.code && !this.room.value) {
          this.end(errorText(m.code, m.message));
          break;
        }
        this.complain(errorText(m.code, m.message));
        break;
    }
  }

  private publish(u: GameUpdate): void {
    for (const l of this.gameListeners) l(u);
  }

  private complain(text: string): void {
    this.error.value = text;
    setTimeout(() => {
      if (this.error.value === text && !this.ended) this.error.value = null;
    }, 5000);
  }

  private raw(m: ClientMessage): void {
    this.channel?.send(JSON.stringify(m));
  }

  send(m: ClientMessage): void {
    if (this.ended) return;
    // the answer is how things stand, whatever we have shown
    if (m.t === 'resync') this.shown = null;
    if (this.greeted) return this.raw(m);
    // a move made while cut off is asked for again once the table is back
    if (m.t !== 'action' && m.t !== 'resync' && m.t !== 'browse') this.outbox.push(m);
  }

  createRoom(config: RulesetConfig, level: Level, listed: boolean, timing?: TimingConfig): void {
    this.send({ t: 'createRoom', config, level, listed, ...(timing ? { timing } : {}) });
  }
  /** Join to play: an open seat if there is one. */
  joinRoom(code: string): void {
    this.send({ t: 'joinRoom', code: code.trim().slice(0, 12), sit: true });
  }

  /** Leave the table, and end it if it is ours. */
  leaveRoom(): void {
    this.send({ t: 'leaveRoom' });
    this.leaving = true;
    // drop the room locally at once, so nothing routes back to a table we are leaving
    this.room.value = null;
    this.lastGame = null;
    if (this.hosted) this.close();
    else forgetRoom();
  }

  /** The running match as a transport (valid while the room is playing). */
  match(): MatchTransport {
    const self = this;
    return {
      kind: 'online',
      subscribe(fn) {
        self.gameListeners.add(fn);
        if (self.lastGame) fn({ ...self.lastGame, snapshot: true, events: [] });
        return () => self.gameListeners.delete(fn);
      },
      submit(decisionId: string, action: Action) {
        self.send({ t: 'action', decisionId, action });
        const last = self.lastGame;
        if (!self.greeted || last?.decisionId !== decisionId || (self.latency.value ?? 0) < NOTICEABLE) return;
        const next = ahead(last, action);
        if (!next || action.type !== 'discard') return;
        const shown = (self.shown = { decisionId, tile: action.tile });
        self.publish(next);
        setTimeout(() => self.shown === shown && self.send({ t: 'resync' }), UNCONFIRMED + 2 * (self.latency.value ?? 0));
      },
      resync() {
        self.send({ t: 'resync' });
      },
      close() {
        /* the connection outlives a single match */
      },
    };
  }

  /** It is over, and the player should know why. */
  private end(why: string, state: ConnState = 'closed'): void {
    this.error.value = why;
    this.close(state);
  }

  close(state: ConnState = 'closed'): void {
    if (this.ended) return;
    this.ended = true;
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('online', this.onNetwork);
    clearTimeout(this.retryTimer);
    clearTimeout(this.welcomeTimer);
    clearInterval(this.pingTimer);
    this.dialing?.abort();
    const channel = this.channel;
    this.channel = null;
    channel?.close();
    this.link.close();
    batch(() => {
      if (this.hosted) this.room.value = null;
      this.lastGame = null;
      this.path.value = null;
      this.state.value = state;
    });
  }
}
