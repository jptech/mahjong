/**
 * What every tile is called: its name in the player's language, the traditional characters
 * beside the English, and what kind of tile it is. One source for the hover decoder, tile tooltips and screen-reader
 * announcements. Kinds: 0–8 characters, 9–17 dots, 18–26 bamboo, 27–30 winds, 31–33 dragons
 * (white, green, red), 34–37 flowers, 38–41 seasons.
 */
import { kindOf, type TileId } from '@mahjong/engine';
import { pack, t, tr } from '../i18n/index.ts';

export interface SuitName {
  /** "Characters" */
  plural: string;
  /** "Character" */
  singular: string;
  /** "萬" */
  glyph: string;
}

export const SUIT_NAMES: readonly SuitName[] = [
  { plural: 'Characters', singular: 'Character', glyph: '萬' },
  { plural: 'Dots', singular: 'Dot', glyph: '筒' },
  { plural: 'Bamboo', singular: 'Bamboo', glyph: '索' },
];

/** "Dots" */
export const suitName = (suit: number): string => tr(SUIT_NAMES[suit]!.plural);

const NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

const HONORS = [
  { name: 'East Wind', native: '東風', category: 'Wind' },
  { name: 'South Wind', native: '南風', category: 'Wind' },
  { name: 'West Wind', native: '西風', category: 'Wind' },
  { name: 'North Wind', native: '北風', category: 'Wind' },
  { name: 'White Dragon', native: '白板', category: 'Dragon' },
  { name: 'Green Dragon', native: '發財', category: 'Dragon' },
  { name: 'Red Dragon', native: '紅中', category: 'Dragon' },
];

const BONUS = [
  { name: 'Plum', native: '梅' },
  { name: 'Orchid', native: '蘭' },
  { name: 'Chrysanthemum', native: '菊' },
  { name: 'Bamboo flower', native: '竹' },
  { name: 'Spring', native: '春' },
  { name: 'Summer', native: '夏' },
  { name: 'Autumn', native: '秋' },
  { name: 'Winter', native: '冬' },
];

const SEAT_WINDS = ['East', 'South', 'West', 'North'];

export interface TileInfo {
  kind: number;
  /** "5 Dots", "East Wind", "Plum" */
  name: string;
  /** "五筒", "東風", "梅", to print beside an English name. Empty where the name is Chinese already. */
  native: string;
  /** "Simple", "Terminal", "Wind", "Dragon", "Flower", "Season". Show it with `tr`. */
  category: string;
  /** Suited tiles: 1–9. */
  number?: number;
  /** Suited tiles: 0 characters, 1 dots, 2 bamboo. */
  suit?: number;
  /** Extra line: red fives, which seat a bonus tile belongs to. */
  note?: string;
}

export function tileInfo(kind: number, red = false): TileInfo {
  const info = english(kind, red);
  return { ...info, name: tr(info.name), native: pack() ? '' : info.native };
}

function english(kind: number, red: boolean): TileInfo {
  if (kind < 27) {
    const suit = Math.floor(kind / 9);
    const n = (kind % 9) + 1;
    const s = SUIT_NAMES[suit]!;
    return {
      kind,
      name: `${red ? 'Red ' : ''}${n} ${n === 1 ? s.singular : s.plural}`,
      native: `${NUMERALS[n - 1]}${s.glyph}`,
      category: n === 1 || n === 9 ? 'Terminal' : 'Simple',
      number: n,
      suit,
      ...(red ? { note: t('Red five: an ordinary 5 that counts as one extra dora.') } : {}),
    };
  }
  if (kind < 34) return { kind, ...HONORS[kind - 27]! };
  if (kind === 42) return { kind, name: 'Joker', native: '', category: 'Wild tile', note: t('Replaces a tile in a group of three or more identical tiles. Never pass one in the Charleston.') };
  const b = BONUS[kind - 34]!;
  const i = (kind - 34) % 4;
  const flower = kind < 38;
  const whose = { number: i + 1, wind: tr(SEAT_WINDS[i]!) };
  return {
    kind,
    name: b.name,
    native: b.native,
    category: flower ? 'Flower' : 'Season',
    note: flower ? t('Bonus tile {number}: {wind}’s own flower.', whose) : t('Bonus tile {number}: {wind}’s own season.', whose),
  };
}

/** Plain words for a tile, for sentences and screen readers: "5 Dots", "Red Dragon". */
export function tileWords(id: TileId, redFives = false): string {
  if (id < 0) return t('a tile');
  const red = redFives && (id === 16 || id === 52 || id === 88);
  return tileInfo(kindOf(id), red).name;
}

/** Name of a tile kind (no red flag). */
export function kindName(kind: number): string {
  return kind >= 0 && kind <= 42 ? tileInfo(kind).name : t('Tile');
}

/** A tile kind in the [notation] that `RichText` draws as a tile: [5p], [7z], [2f]. */
export function kindNotation(kind: number): string {
  if (kind < 27) return `[${(kind % 9) + 1}${'mps'[Math.floor(kind / 9)]}]`;
  if (kind < 34) return `[${kind - 26}z]`;
  if (kind === 42) return '[1j]';
  return kind < 38 ? `[${kind - 33}f]` : `[${kind - 37}y]`;
}
