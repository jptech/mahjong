/**
 * Persistence of running matches so a server restart does not lose games. Each running room is
 * one JSON file (`<dir>/<CODE>.json`) holding the MatchHost's deterministic replay record plus the
 * seat → session-token mapping, so returning clients can resume with their token.
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seatCount } from '@mahjong/engine';
import type { Level } from '@mahjong/ai';
import type { SavedMatch } from '@mahjong/host';
import { validConfig } from '@mahjong/protocol';
import { isValidCode } from './util.ts';

export interface PersistedMember {
  token: string;
  name: string;
  avatar: string;
}

export interface PersistedRoom {
  version: 1;
  code: string;
  savedAt: number;
  match: SavedMatch;
  /** How hard the house plays (absent from files written before there were levels). */
  level?: Level;
  /** Per seat: the human session occupying it, or null for bots. */
  humans: (PersistedMember | null)[];
  spectators: PersistedMember[];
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

/** One JSON file per running match; writes are atomic (temp file + rename). */
export class FileStore implements MatchStore {
  constructor(
    readonly dir: string,
    private readonly log: (msg: string) => void = () => {},
  ) {
    mkdirSync(dir, { recursive: true });
  }

  private file(code: string): string {
    if (!isValidCode(code)) throw new Error(`invalid room code ${JSON.stringify(code)}`);
    return join(this.dir, `${code}.json`);
  }

  save(room: PersistedRoom): void {
    const path = this.file(room.code);
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(room));
    renameSync(tmp, path);
  }

  remove(code: string): void {
    rmSync(this.file(code), { force: true });
  }

  loadAll(): PersistedRoom[] {
    const out: PersistedRoom[] = [];
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return out;
    }
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const path = join(this.dir, name);
      try {
        const data = JSON.parse(readFileSync(path, 'utf8')) as unknown;
        if (isPersistedRoom(data) && `${data.code}.json` === name) out.push(data);
        else this.log(`ignoring malformed match file ${name}`);
      } catch (e) {
        this.log(`could not read match file ${name}: ${(e as Error).message}`);
      }
    }
    return out;
  }
}

function isMember(x: unknown): x is PersistedMember {
  if (typeof x !== 'object' || x === null) return false;
  const m = x as Record<string, unknown>;
  return typeof m['token'] === 'string' && typeof m['name'] === 'string' && typeof m['avatar'] === 'string';
}

/** Structural check of a persisted room (the replay itself is validated by the engine). */
export function isPersistedRoom(x: unknown): x is PersistedRoom {
  if (typeof x !== 'object' || x === null) return false;
  const r = x as Record<string, unknown>;
  const match = r['match'] as Record<string, unknown> | null;
  return (
    r['version'] === 1 &&
    typeof r['code'] === 'string' &&
    isValidCode(r['code']) &&
    typeof match === 'object' &&
    match !== null &&
    match['version'] === 1 &&
    validConfig(match['config']) &&
    Array.isArray(match['seats']) &&
    match['seats'].length === seatCount(match['config']) &&
    Array.isArray(match['log']) &&
    typeof match['seed'] === 'string' &&
    Array.isArray(r['humans']) &&
    r['humans'].length === match['seats'].length &&
    r['humans'].every((h) => h === null || isMember(h)) &&
    Array.isArray(r['spectators']) &&
    r['spectators'].every(isMember) &&
    (r['hostToken'] === null || typeof r['hostToken'] === 'string')
  );
}
