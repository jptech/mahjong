/**
 * Browser storage keys, in one place. Earlier builds used a "jade-lantern:" prefix; the first
 * import carries any of those values over (settings, a saved game, an online seat) and drops them.
 */
export const KEYS = {
  settings: 'mahjong:settings:v1',
  save: 'mahjong:save:v1',
  token: 'mahjong:token',
  room: 'mahjong:room',
  /** The table this browser hosts, to open it again after a reload. */
  table: 'mahjong:table:v1',
  /** That table's key pair, by which its guests know it. */
  tableKey: 'mahjong:table-key:v1',
  /** The seat at the last table joined by its code, to return to it. */
  seat: 'mahjong:seat:v1',
  /** sessionStorage: what this tab was doing at a table, so that a reload goes straight back. */
  tab: 'mahjong:tab',
  /** Lessons finished. */
  lessons: 'mahjong:lessons:v1',
  /** Best streaks and the last step chosen in each practice drill. */
  drills: 'mahjong:drills:v1',
  /** Play money won and lost against the house, over all matches. */
  winnings: 'mahjong:winnings:v1',
  /** The drawing quality this device settled on, and when. */
  quality: 'mahjong:quality:v1',
} as const;

const OLD = 'jade-lantern:';

function migrate(store: Storage | undefined): void {
  if (!store) return;
  try {
    const old: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k?.startsWith(OLD)) old.push(k);
    }
    for (const k of old) {
      const next = `mahjong:${k.slice(OLD.length)}`;
      const v = store.getItem(k);
      if (v !== null && store.getItem(next) === null) store.setItem(next, v);
      store.removeItem(k);
    }
  } catch {
    /* storage unavailable (private mode): nothing to carry over */
  }
}

migrate(typeof localStorage === 'undefined' ? undefined : localStorage);
migrate(typeof sessionStorage === 'undefined' ? undefined : sessionStorage);
