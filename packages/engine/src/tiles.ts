/**
 * Tile model.
 *
 * A *kind* is one of the 34 distinct faces:
 *   0..8   man (characters) 1-9
 *   9..17  pin (circles)    1-9
 *   18..26 sou (bamboo)     1-9
 *   27..30 winds  E S W N
 *   31..33 dragons  haku (white), hatsu (green), chun (red)
 *
 * A *tile id* identifies one of the 136 physical tiles: kind = id >> 2, copy = id & 3.
 * Red fives (aka dora) are copy 0 of each five: ids 16 (0m), 52 (0p), 88 (0s).
 *
 * Bonus tiles (flowers & seasons, used by Chinese variants) are kinds 34..41 with ids 136..143:
 *   34..37 flowers: plum, orchid, chrysanthemum, bamboo   (numbered 1..4)
 *   38..41 seasons: spring, summer, autumn, winter        (numbered 1..4)
 * Bonus tiles never appear in hand-analysis count arrays (which are always 34 long).
 */

export type Kind = number;
export type TileId = number;

export const NUM_KINDS = 34;
export const NUM_TILES = 136;
export const NUM_BONUS = 8;
export const FIRST_BONUS_ID = 136;
export const FIRST_BONUS_KIND = 34;

export const enum Suit {
  Man = 0,
  Pin = 1,
  Sou = 2,
  Honor = 3,
}

export const EAST = 27;
export const SOUTH = 28;
export const WEST = 29;
export const NORTH = 30;
export const HAKU = 31;
export const HATSU = 32;
export const CHUN = 33;

/** Tile ids that are red fives when red fives are in play. */
export const RED_FIVE_IDS: readonly TileId[] = [16, 52, 88];

export const kindOf = (id: TileId): Kind => (id < 136 ? id >> 2 : id - 102);
export const isBonusId = (id: TileId): boolean => id >= 136;
export const isBonusKind = (k: Kind): boolean => k >= 34;
/** Bonus tile number 1..4 (matches seat: East=1 .. North=4). */
export const bonusNumber = (k: Kind): number => ((k - 34) % 4) + 1;
export const isFlowerKind = (k: Kind): boolean => k >= 34 && k <= 37;
export const isSeasonKind = (k: Kind): boolean => k >= 38 && k <= 41;
export const suitOf = (k: Kind): Suit => (k < 27 ? (((k / 9) | 0) as Suit) : Suit.Honor);
/** 1..9 for suited tiles, 1..7 for honors (E S W N Wh G R). */
export const numberOf = (k: Kind): number => (k < 27 ? (k % 9) + 1 : k - 26);
export const isHonor = (k: Kind): boolean => k >= 27;
export const isWind = (k: Kind): boolean => k >= 27 && k <= 30;
export const isDragon = (k: Kind): boolean => k >= 31;
export const isTerminal = (k: Kind): boolean => k < 27 && (k % 9 === 0 || k % 9 === 8);
/** Terminal or honor ("yaochuu"). */
export const isYaochu = (k: Kind): boolean => k >= 27 || k % 9 === 0 || k % 9 === 8;
export const isSimple = (k: Kind): boolean => !isYaochu(k);

export const YAOCHU_KINDS: readonly Kind[] = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

export function isRedId(id: TileId, redFives: boolean): boolean {
  return redFives && (id === 16 || id === 52 || id === 88);
}

/** The dora kind indicated by an indicator kind. */
export function doraFromIndicator(k: Kind): Kind {
  if (k < 27) return k - (k % 9) + ((k % 9) + 1) % 9;
  if (k <= 30) return 27 + ((k - 27 + 1) % 4);
  return 31 + ((k - 31 + 1) % 3);
}

const SUIT_CHARS = ['m', 'p', 's', 'z'] as const;

/** Short notation for a kind, e.g. "5m", "7z", "1f" (plum), "1y" (spring). */
export function kindToString(k: Kind): string {
  if (k >= 34) return `${bonusNumber(k)}${k < 38 ? 'f' : 'y'}`;
  return `${numberOf(k)}${SUIT_CHARS[suitOf(k)]}`;
}

/** Short notation for a tile id. Red fives print as "0m"/"0p"/"0s" when `redFives` is set. */
export function tileToString(id: TileId, redFives = true): string {
  const k = kindOf(id);
  if (isRedId(id, redFives)) return `0${SUIT_CHARS[suitOf(k)]}`;
  return kindToString(k);
}

export const WIND_NAMES = ['East', 'South', 'West', 'North'] as const;
export const WIND_KANJI = ['東', '南', '西', '北'] as const;

const KIND_NAMES_HONOR = ['East', 'South', 'West', 'North', 'White Dragon', 'Green Dragon', 'Red Dragon'];
const BONUS_NAMES = ['Plum', 'Orchid', 'Chrysanthemum', 'Bamboo', 'Spring', 'Summer', 'Autumn', 'Winter'];
const SUIT_NAMES = ['Characters', 'Dots', 'Bamboo'];

/** Human readable name, e.g. "5 Dots", "Red Dragon", "Plum". */
export function kindName(k: Kind): string {
  if (k >= 34) return BONUS_NAMES[k - 34]!;
  if (k >= 27) return KIND_NAMES_HONOR[k - 27]!;
  return `${numberOf(k)} ${SUIT_NAMES[suitOf(k)]}`;
}

/**
 * Parse compact hand notation into kinds, e.g. "123m456p789s11z" or "0m" (red five → kind 4).
 * Intended for tests, tools and debug consoles.
 */
export function parseKinds(s: string): Kind[] {
  const out: Kind[] = [];
  let digits: number[] = [];
  for (const ch of s.replace(/\s+/g, '')) {
    if (ch >= '0' && ch <= '9') {
      digits.push(ch === '0' ? 5 : Number(ch));
      continue;
    }
    const suit = SUIT_CHARS.indexOf(ch as (typeof SUIT_CHARS)[number]);
    if (suit < 0) throw new Error(`bad tile notation: ${s}`);
    for (const d of digits) {
      if (suit === 3 && (d < 1 || d > 7)) throw new Error(`bad honor: ${d}z`);
      out.push(suit * 9 + d - 1);
    }
    digits = [];
  }
  if (digits.length) throw new Error(`dangling digits in ${s}`);
  return out;
}

/**
 * Parse notation into concrete tile ids, allocating copies in order. "0m" allocates the red copy.
 * Throws if more than four copies of a kind are requested.
 */
export function parseTiles(s: string, used: Set<TileId> = new Set()): TileId[] {
  const out: TileId[] = [];
  let digits: string[] = [];
  for (const ch of s.replace(/\s+/g, '')) {
    if (ch >= '0' && ch <= '9') {
      digits.push(ch);
      continue;
    }
    if (ch === 'f' || ch === 'y') {
      for (const d of digits) {
        const id = 136 + (ch === 'f' ? 0 : 4) + Number(d) - 1;
        if (used.has(id)) throw new Error(`bonus tile reused: ${s}`);
        used.add(id);
        out.push(id);
      }
      digits = [];
      continue;
    }
    const suit = SUIT_CHARS.indexOf(ch as (typeof SUIT_CHARS)[number]);
    if (suit < 0) throw new Error(`bad tile notation: ${s}`);
    for (const d of digits) {
      const red = d === '0';
      const kind = suit * 9 + (red ? 5 : Number(d)) - 1;
      let id = -1;
      if (red) {
        id = kind * 4;
        if (used.has(id)) throw new Error(`red five already used: ${s}`);
      } else {
        // prefer non-red copies first
        for (const c of [1, 2, 3, 0]) {
          if (!used.has(kind * 4 + c)) {
            id = kind * 4 + c;
            break;
          }
        }
      }
      if (id < 0) throw new Error(`too many copies of ${d}${ch} in ${s}`);
      used.add(id);
      out.push(id);
    }
    digits = [];
  }
  return out;
}

/** Build a 34-length count array from kinds or ids. */
export function countKinds(kinds: Iterable<Kind>): number[] {
  const c = new Array<number>(NUM_KINDS).fill(0);
  for (const k of kinds) c[k]!++;
  return c;
}

/** Count array over the 34 playing kinds. Bonus tiles are ignored. */
export function countIds(ids: Iterable<TileId>): number[] {
  const c = new Array<number>(NUM_KINDS).fill(0);
  for (const id of ids) if (id < 136) c[id >> 2]!++;
  return c;
}

/** Sort comparator placing tiles in natural order (red five sorts with its kind, before plain fives). */
export function compareTiles(a: TileId, b: TileId): number {
  return a - b;
}

export function sortTiles(ids: TileId[]): TileId[] {
  return ids.sort(compareTiles);
}

/** True if `wall` is a permutation of the ruleset's tile set. */
export function isValidWall(wall: readonly TileId[], honors: boolean, bonusTiles: boolean): boolean {
  const n = (honors ? 136 : 108) + (bonusTiles ? 8 : 0);
  if (wall.length !== n) return false;
  const seen = new Set<TileId>();
  for (const id of wall) {
    const ok = id >= 0 && (id < (honors ? 136 : 108) || (bonusTiles && id >= 136 && id < 144));
    if (!ok || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}
