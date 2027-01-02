/**
 * What is kept of a room so that a restart does not lose it: the MatchHost's deterministic replay
 * record, or the table as it is laid between matches, plus the seat → session-token mapping, so
 * returning clients resume with their token. Browser-safe: a table hosted in a browser keeps the
 * same record in its storage. The server writes it to disk (files.ts).
 */
import { seatCount, type RulesetConfig } from '@mahjong/engine';
import { isLevel, type Level } from '@mahjong/ai';
import type { SavedMatch } from '@mahjong/host';
import { validConfig, validTiming, type TimingConfig } from '@mahjong/protocol';
import { isPersona, isValidCode } from './util.ts';

export interface PersistedMember {
  token: string;
  name: string;
  avatar: string;
  /** Seated and ready for the next match. */
  ready?: boolean;
}

/** What the table remembers of someone by their token, whether or not they are still at it. */
export interface PersistedPast extends PersistedMember {
  /** The host sent them away. */
  removed?: boolean;
  /** The seat they gave up in the running match, and may have back. */
  seat?: number;
  /** The last hand of tiles they saw there, by the number of hands played before it. */
  knows?: { seat: number; hand: number };
}

/** The table between matches. */
export interface PersistedTable {
  config: RulesetConfig;
  timing: TimingConfig;
  seats: ({ kind: 'human' } | { kind: 'open' } | { kind: 'bot'; persona: string; level: Level })[];
}

export interface PersistedRoom {
  version: 1;
  code: string;
  savedAt: number;
  /** The running match, or null between matches (then there is a `table`). */
  match: SavedMatch | null;
  table?: PersistedTable;
  /** How hard the house plays (absent from files written before there were levels). */
  level?: Level;
  listed?: boolean;
  /** Per seat: the human session occupying it, or null for bots and open seats. */
  humans: (PersistedMember | null)[];
  spectators: PersistedMember[];
  past?: PersistedPast[];
  hostToken: string | null;
}

export interface MatchStore {
  save(room: PersistedRoom): void;
  remove(code: string): void;
  loadAll(): PersistedRoom[];
}

/** In-memory store (tests, or to disable disk writes while keeping the code path). */
export class MemoryStore implements MatchStore {
  readonly rooms = new Map<string, string>();
  save(room: PersistedRoom): void {
    this.rooms.set(room.code, JSON.stringify(room));
  }
  remove(code: string): void {
    this.rooms.delete(code);
  }
  loadAll(): PersistedRoom[] {
    return [...this.rooms.values()].map((s) => JSON.parse(s) as PersistedRoom);
  }
}

function isMember(x: unknown): x is PersistedMember {
  if (typeof x !== 'object' || x === null) return false;
  const m = x as Record<string, unknown>;
  return typeof m['token'] === 'string' && typeof m['name'] === 'string' && typeof m['avatar'] === 'string';
}

function isPast(x: unknown): x is PersistedPast {
  if (!isMember(x)) return false;
  const { removed, seat, knows } = x as unknown as Record<string, unknown>;
  const k = knows as Record<string, unknown> | null | undefined;
  return (removed === undefined || typeof removed === 'boolean') && (seat === undefined || typeof seat === 'number') && (k === undefined || (typeof k?.['seat'] === 'number' && typeof k['hand'] === 'number'));
}

function isTable(x: unknown): x is PersistedTable {
  if (typeof x !== 'object' || x === null) return false;
  const t = x as Record<string, unknown>;
  return (
    validConfig(t['config']) &&
    validTiming(t['timing']) &&
    Array.isArray(t['seats']) &&
    t['seats'].length === seatCount(t['config']) &&
    (t['seats'] as Record<string, unknown>[]).every((s) => s?.['kind'] === 'human' || s?.['kind'] === 'open' || (s?.['kind'] === 'bot' && typeof s['persona'] === 'string' && isPersona(s['persona']) && isLevel(s['level'])))
  );
}

function isMatch(x: unknown): x is SavedMatch {
  if (typeof x !== 'object' || x === null) return false;
  const m = x as Record<string, unknown>;
  return m['version'] === 1 && validConfig(m['config']) && Array.isArray(m['seats']) && m['seats'].length === seatCount(m['config']) && Array.isArray(m['log']) && typeof m['seed'] === 'string';
}

/** Structural check of a persisted room (the replay itself is validated by the engine). */
export function isPersistedRoom(x: unknown): x is PersistedRoom {
  if (typeof x !== 'object' || x === null) return false;
  const r = x as Record<string, unknown>;
  const laid = isMatch(r['match']) ? r['match'] : r['match'] === null && isTable(r['table']) ? r['table'] : null;
  return (
    laid !== null &&
    r['version'] === 1 &&
    typeof r['code'] === 'string' &&
    isValidCode(r['code']) &&
    Array.isArray(r['humans']) &&
    r['humans'].length === laid.seats.length &&
    r['humans'].every((h) => h === null || isMember(h)) &&
    Array.isArray(r['spectators']) &&
    r['spectators'].every(isMember) &&
    (r['past'] === undefined || (Array.isArray(r['past']) && r['past'].every(isPast))) &&
    (r['hostToken'] === null || typeof r['hostToken'] === 'string')
  );
}
