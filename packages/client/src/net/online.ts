/**
 * Shared lobby and match client. WebSockets can reconnect automatically, while a lost
 * nearby connection needs a new pairing before it can reclaim a seat.
 */
import { pack, t } from '../i18n/index.ts';
import { signal } from '@preact/signals';
import type { Level } from '@mahjong/ai';
import type { Action, RulesetConfig, Seat } from '@mahjong/engine';
import { PROTOCOL_VERSION, type ClientMessage, type GameUpdate, type RoomInfo, type ServerMessage, type TimingConfig } from '@mahjong/protocol';
import type { MatchTransport } from './transport.ts';
import { KEYS } from '../state/storage.ts';
import { NearbyGuest, NearbyHost, type Nearby } from './nearby.ts';

const TOKEN_KEY = KEYS.token;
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
function forgetRoom(): void {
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
  from: string;
  seat: Seat | null;
  text: string;
  at: number;
}

export type ConnState = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'replaced' | 'outdated';

function errorText(code: string, message: string): string {
  switch (code) {
    case 'room_not_found': return t('No room has that code. Check it with the host.');
    case 'room_full': return t('That room is full.');
    case 'seat_taken': return t('Someone else took that seat.');
    case 'too_many_players': return t('Four people are seated. Open a seat before switching to three-player rules.');
    case 'not_ready': return t('Everyone seated needs to be ready first.');
    case 'not_host': return t('Only the host can do that.');
    case 'rate_limited': return t('Slow down a little — too many messages.');
    case 'chat_rate_limited': return t('You are sending messages too quickly.');
    case 'server_full': return t('The server is full right now. Try again in a minute.');
    case 'bad_config': return t('The server did not accept those rules.');
    case 'rejected': return t('That move is not allowed right now.');
    // the rest are faults rather than news, and the server words them in English
    default: return pack() ? t('That did not work. Please try again.') : message;
  }
}

export class OnlineClient {
  readonly state = signal<ConnState>('connecting');
  readonly room = signal<RoomInfo | null>(null);
  readonly chat = signal<ChatLine[]>([]);
  readonly error = signal<string | null>(null);
  readonly name = signal('');
  private ws: WebSocket | null = null;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private joinTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private gameListeners = new Set<(u: GameUpdate) => void>();
  private lastGame: GameUpdate | null = null;
  private outbox: ClientMessage[] = [];
  private greeted = false;
  private closedByUser = false;
  readonly latency = signal<number | null>(null);

  constructor(
    private profile: { name: string; avatar: string },
    readonly nearby?: Nearby,
  ) {
    if (nearby) {
      this.joinTimer = setTimeout(() => {
        this.error.value = t('The table did not respond. Ask the host for a new invite.');
        this.close();
      }, 15000);
      nearby.receive = raw => this.receive(raw);
      nearby.disconnected = () => {
        if (this.closedByUser) return;
        this.error.value = this.state.value === 'outdated' ? t('Different game versions. Reload the game on both devices.')
          : this.state.value === 'replaced' ? t('Your seat is open in another tab.')
          : t('Table disconnected. If the host is still playing, pair again in this tab to return to your seat.');
        this.close();
      };
      this.hello(nearby instanceof NearbyGuest ? nearby.token : undefined);
    } else this.connect();
    document.addEventListener('visibilitychange', this.onVisible);
  }

  private hello(token?: string): void {
    this.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: this.profile.name, avatar: this.profile.avatar, ...(token ? { token } : {}) });
  }

  private receive(raw: string): void {
    if (this.closedByUser) return;
    let m: ServerMessage;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m && typeof m.t === 'string') this.handle(m);
  }

  private onVisible = () => {
    if (document.visibilityState === 'visible') {
      if (this.state.value === 'reconnecting' && this.retryTimer) {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
        this.connect();
      } else if (this.state.value === 'open' && this.room.value?.phase === 'playing') this.send({ t: 'resync' });
    }
  };

  private connect(): void {
    this.greeted = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => this.hello(localStorage.getItem(TOKEN_KEY) ?? undefined);
    ws.onmessage = ev => this.receive(String(ev.data));
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.pingTimer) clearInterval(this.pingTimer);
      if (this.closedByUser) return;
      if (ev.code === 4000) {
        this.state.value = 'outdated';
        return;
      }
      if (ev.code === 4001) {
        this.state.value = 'replaced';
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    this.state.value = 'reconnecting';
    const delay = Math.min(15000, 500 * 2 ** this.retry) * (0.75 + Math.random() * 0.5);
    this.retry++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, delay);
  }

  private handle(m: ServerMessage): void {
    switch (m.t) {
      case 'welcome':
        if (!this.nearby) localStorage.setItem(TOKEN_KEY, m.token);
        if (this.nearby instanceof NearbyGuest) this.nearby.remember(m);
        this.name.value = m.name;
        this.greeted = true;
        this.retry = 0;
        this.state.value = 'open';
        for (const q of this.outbox.splice(0)) this.send(q);
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => this.send({ t: 'ping', at: performance.now() }), 15000);
        break;
      case 'room':
        if (m.room && this.joinTimer) clearTimeout(this.joinTimer);
        this.room.value = m.room;
        if (!m.room) this.lastGame = null;
        if (!this.nearby) {
          if (m.room) rememberRoom(m.room.code);
          else forgetRoom();
        } else if (!m.room && this.nearby instanceof NearbyGuest) {
          this.joinRoom(this.nearby.details.code);
        }
        break;
      case 'game':
        this.lastGame = m.update;
        for (const l of this.gameListeners) l(m.update);
        break;
      case 'chat':
        this.chat.value = [...this.chat.value.slice(-99), { from: m.from, seat: m.seat, text: m.text, at: m.at }];
        break;
      case 'pong':
        this.latency.value = Math.round(performance.now() - m.at);
        break;
      case 'error': {
        if (m.code === 'bad_protocol') this.state.value = 'outdated';
        if (m.code === 'session_replaced') this.state.value = 'replaced';
        const text = errorText(m.code, m.message);
        this.error.value = text;
        if (this.nearby && !this.room.value) {
          this.close();
          return;
        }
        setTimeout(() => {
          if (this.error.value === text) this.error.value = null;
        }, 5000);
        break;
      }
    }
  }

  send(m: ClientMessage): void {
    if (this.closedByUser) return;
    if (this.nearby && (this.greeted || m.t === 'hello')) return this.nearby.send(m);
    if (this.ws && this.ws.readyState === WebSocket.OPEN && (this.greeted || m.t === 'hello' || m.t === 'ping')) this.ws.send(JSON.stringify(m));
    else if (m.t !== 'ping') this.outbox.push(m);
  }

  createRoom(config: RulesetConfig, level: Level, timing?: TimingConfig): void {
    this.send({ t: 'createRoom', config, level, ...(timing ? { timing } : {}) });
  }
  joinRoom(code: string): void {
    this.send({ t: 'joinRoom', code: code.trim() });
  }
  leaveRoom(): boolean {
    if (this.nearby instanceof NearbyHost && !confirm(t('End this table for everyone? The game cannot be resumed.'))) return false;
    this.send({ t: 'leaveRoom' });
    // drop the room locally at once, so nothing routes back to a table we are leaving
    this.room.value = null;
    this.lastGame = null;
    if (this.nearby) this.close();
    else forgetRoom();
    return true;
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
      },
      resync() {
        self.send({ t: 'resync' });
      },
      close() {
        /* the connection outlives a single match */
      },
    };
  }

  close(): void {
    if (this.closedByUser) return;
    this.closedByUser = true;
    document.removeEventListener('visibilitychange', this.onVisible);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.joinTimer) clearTimeout(this.joinTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.ws?.close(1000);
    this.nearby?.close();
    if (this.nearby) {
      this.room.value = null;
      this.lastGame = null;
    }
    this.state.value = 'closed';
  }
}
