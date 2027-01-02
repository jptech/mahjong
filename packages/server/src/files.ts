/** Rooms on disk: one JSON file each (`<dir>/<CODE>.json`), written atomically (temp file + rename). */
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isPersistedRoom, type MatchStore, type PersistedRoom } from './persist.ts';
import { isValidCode } from './util.ts';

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
