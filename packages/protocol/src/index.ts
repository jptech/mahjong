/**
 * Wire protocol shared by client, local host and server. Every message is a JSON object with a
 * `t` (type) field. Incoming messages are validated before use; anything malformed is rejected.
 */
import { VARIANTS, type Action, type GameEvent, type PlayerView, type RulesetConfig, type Seat } from '@mahjong/engine';

export const PROTOCOL_VERSION = 4;

export interface DeadlineInfo {
  /** Milliseconds of base time for this decision. */
  base: number;
  /** Milliseconds of reserve (time bank) remaining. */
  bank: number;
  /** Server timestamp (ms) when the decision started. */
  startedAt: number;
}

export interface GameUpdate {
  /** Monotonic update counter for this match. */
  seq: number;
  /** Events since the previous update (redacted for the recipient). Empty for a snapshot. */
  events: GameEvent[];
  view: PlayerView;
  /** Identifies the viewer's pending decision; echo it back with the action. */
  decisionId: string | null;
  deadline: DeadlineInfo | null;
  /** This update is a full resync (no animation of events). */
  snapshot?: boolean;
}

export type SeatKind = 'human' | 'bot' | 'open';

export interface SeatInfo {
  seat: Seat;
  kind: SeatKind;
  name: string;
  avatar: string;
  /** Bot persona id, for bot seats. */
  persona?: string;
  connected: boolean;
  ready: boolean;
  /** Is this seat the recipient? */
  you?: boolean;
}

/** A room member who is not seated (watching). */
export interface SpectatorInfo {
  name: string;
  avatar: string;
  connected: boolean;
  /** Is this spectator the recipient? */
  you: boolean;
}

export interface RoomInfo {
  code: string;
  /** Seat of the room's host, or -1 when the host is currently not seated (spectating). */
  hostSeat: Seat;
  config: RulesetConfig;
  seats: SeatInfo[];
  phase: 'lobby' | 'playing' | 'finished';
  timing: TimingConfig;
  /** How hard the house plays (a level id; absent from older hosts). */
  level?: string;
  /** Unseated members (online server only). */
  spectators?: SpectatorInfo[];
  /** Is the recipient the host? (online server only; covers a spectating host) */
  youAreHost?: boolean;
}

export interface TimingConfig {
  /** Enforce per-decision time limits. */
  enabled: boolean;
  /** Base seconds for a turn decision. */
  turn: number;
  /** Base seconds for a claim decision. */
  claim: number;
  /** Reserve seconds per hand. */
  bank: number;
}

export const DEFAULT_TIMING: TimingConfig = { enabled: true, turn: 8, claim: 6, bank: 20 };
export const UNTIMED: TimingConfig = { enabled: false, turn: 8, claim: 6, bank: 20 };

// ───────────────────────────── messages ─────────────────────────────

export type ClientMessage =
  | { t: 'hello'; protocol: number; name: string; avatar: string; token?: string }
  | { t: 'createRoom'; config: RulesetConfig; timing?: TimingConfig; level?: string }
  | { t: 'joinRoom'; code: string }
  | { t: 'leaveRoom' }
  | { t: 'setConfig'; config: RulesetConfig; timing?: TimingConfig }
  | { t: 'setSeat'; seat: Seat; kind: 'bot' | 'open'; persona?: string }
  | { t: 'setLevel'; level: string }
  | { t: 'takeSeat'; seat: Seat }
  | { t: 'ready'; ready: boolean }
  | { t: 'start' }
  | { t: 'action'; decisionId: string; action: Action }
  | { t: 'resync' }
  | { t: 'chat'; text: string }
  | { t: 'ping'; at: number };

export type ServerMessage =
  | { t: 'welcome'; protocol: number; token: string; name: string; serverTime: number }
  | { t: 'error'; code: string; message: string }
  | { t: 'room'; room: RoomInfo | null }
  | { t: 'game'; update: GameUpdate }
  | { t: 'chat'; from: string; seat: Seat | null; text: string; at: number }
  | { t: 'pong'; at: number; serverTime: number };

/**
 * Values of `{t:'error'}.code` sent by the online server (the field stays a plain string).
 * - bad_message: not JSON / failed validation / binary frame
 * - bad_protocol: `hello.protocol` ≠ PROTOCOL_VERSION (the server then closes with 4000)
 * - hello_required, already_greeted: `hello` must be the first message, exactly once per connection
 * - session_replaced: the same token connected elsewhere (this connection is closed with 4001)
 * - rate_limited: too many messages (dropped; persistent flooding closes with 4008)
 * - chat_rate_limited: too many chat lines
 * - server_full: room / connection / session cap reached
 * - room_not_found, room_full, not_in_room, not_host, not_seated, seat_taken, not_ready, bad_phase
 * - bad_config (unknown variant), bad_persona, bad_level
 * - rejected: the match refused an `action` (message holds the reason, e.g. "stale decision")
 * - internal: unexpected server error (logged); the request had no effect or a partial one
 */
export type ErrorCode =
  | 'bad_message'
  | 'bad_protocol'
  | 'hello_required'
  | 'already_greeted'
  | 'session_replaced'
  | 'rate_limited'
  | 'chat_rate_limited'
  | 'server_full'
  | 'room_not_found'
  | 'room_full'
  | 'not_in_room'
  | 'not_host'
  | 'not_seated'
  | 'seat_taken'
  | 'too_many_players'
  | 'not_ready'
  | 'bad_phase'
  | 'bad_config'
  | 'bad_persona'
  | 'bad_level'
  | 'rejected'
  | 'internal';

// ───────────────────────────── validation ─────────────────────────────

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi;
const isStr = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;
const isTile = (x: unknown): x is number => isInt(x, 0, 151);

export function validConfig(x: unknown): x is RulesetConfig {
  if (!isObj(x) || typeof x.variant !== 'string' || !Object.hasOwn(VARIANTS, x.variant) || !isObj(x.opts)) return false;
  const opts = x['opts'];
  if (Object.keys(opts).length > 64) return false;
  return Object.values(opts).every((v) => typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || isStr(v, 64));
}

export function validTiming(x: unknown): x is TimingConfig {
  return isObj(x) && typeof x['enabled'] === 'boolean' && isInt(x['turn'], 3, 120) && isInt(x['claim'], 2, 60) && isInt(x['bank'], 0, 300);
}

export function validAction(x: unknown): x is Action {
  if (!isObj(x) || typeof x['type'] !== 'string') return false;
  switch (x['type']) {
    case 'discard':
      return isTile(x['tile']) && [x['riichi'], x['reveal']].every((flag) => flag === undefined || typeof flag === 'boolean');
    case 'kita':
    case 'kakan':
      return isTile(x['tile']);
    case 'redeem':
      return isInt(x.tile, 0, 143) && isInt(x.joker, 144, 151);
    case 'expose':
      return Array.isArray(x.tiles) && x.tiles.length >= 2 && x.tiles.length <= 5 && x.tiles.every(isTile) && new Set(x.tiles).size === x.tiles.length;
    case 'ankan':
      return isInt(x['kind'], 0, 33);
    case 'chi':
    case 'pon':
      return Array.isArray(x['tiles']) && x['tiles'].length === 2 && x['tiles'].every(isTile);
    case 'exchange':
      return Array.isArray(x.tiles) && x.tiles.length <= 3 && x.tiles.every(isTile) && new Set(x.tiles).size === x.tiles.length &&
        (x.count === undefined || isInt(x.count, 0, 3));
    case 'dingque':
      return isInt(x['suit'], 0, 2);
    case 'tsumo':
    case 'kyuushu':
    case 'ron':
    case 'minkan':
    case 'pass':
    case 'continue':
      return true;
    default:
      return false;
  }
}

/** Parse and validate a client message. Returns null if invalid. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  let x: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.length > 16_384) return null;
    try {
      x = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isObj(x) || typeof x['t'] !== 'string') return null;
  const m = x;
  switch (m['t']) {
    case 'hello':
      return isInt(m['protocol'], 0, 1e6) && isStr(m['name'], 32) && isStr(m['avatar'], 32) && (m['token'] === undefined || isStr(m['token'], 128))
        ? (m as ClientMessage)
        : null;
    case 'createRoom':
      return validConfig(m['config']) && (m['level'] === undefined || isStr(m['level'], 16)) && (m['timing'] === undefined || validTiming(m['timing'])) ? (m as ClientMessage) : null;
    case 'setConfig':
      return validConfig(m['config']) && (m['timing'] === undefined || validTiming(m['timing'])) ? (m as ClientMessage) : null;
    case 'joinRoom':
      return isStr(m['code'], 12) ? (m as ClientMessage) : null;
    case 'setSeat':
      return isInt(m['seat'], 0, 3) && (m['kind'] === 'bot' || m['kind'] === 'open') && (m['persona'] === undefined || isStr(m['persona'], 32))
        ? (m as ClientMessage)
        : null;
    case 'setLevel':
      return isStr(m['level'], 16) ? (m as ClientMessage) : null;
    case 'takeSeat':
      return isInt(m['seat'], 0, 3) ? (m as ClientMessage) : null;
    case 'ready':
      return typeof m['ready'] === 'boolean' ? (m as ClientMessage) : null;
    case 'action':
      return isStr(m['decisionId'], 64) && validAction(m['action']) ? (m as ClientMessage) : null;
    case 'chat':
      return isStr(m['text'], 280) && (m['text'] as string).trim().length > 0 ? (m as ClientMessage) : null;
    case 'ping':
      return typeof m['at'] === 'number' ? (m as ClientMessage) : null;
    case 'leaveRoom':
    case 'start':
    case 'resync':
      return m as ClientMessage;
    default:
      return null;
  }
}

/** Sanitise a display name. */
export function cleanName(name: string): string {
  const n = name.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 20);
  return n || 'Player';
}
