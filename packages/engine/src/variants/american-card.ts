/**
 * The Garden card. Original lines, independent of any published league or year.
 * Expand each recipe once. The rule book, scoring, call legality and coach all
 * use these same concrete 14-tile targets.
 */
import { kindToString, type Kind } from '../tiles.ts';

export interface CardLine {
  key: string;
  category: string;
  name: string;
  description: string;
  example: string;
  value: number;
  concealed: boolean;
}

export type Group = { kind: Kind; count: number };
export type Target = { line: CardLine; groups: Group[] };
type Recipe = [kind: Kind, count: number][];
const lines: CardLine[] = [];
export const AMERICAN_CARD: readonly CardLine[] = lines;
export const targets: Target[] = [];

export const FLOWER = 34;
const F = FLOWER;
const winds = [27, 28, 29, 30];
const dragons = [33, 31, 32]; // red, white, green
const suits = [0, 9, 18];
const ranks = Array.from({ length: 9 }, (_, i) => i);
const dragon = (s: number) => dragons[s / 9]!;
const other = (s: number): [number, number] => s === 0 ? [9, 18] : s === 9 ? [0, 18] : [0, 9];
const third = (a: number, b: number) => 27 - a - b;

export function diagram(groups: Group[]): string {
  return groups.map(({ kind, count }) => {
    if (kind === F) return '1234'.slice(0, count) + 'f' + (count > 4 ? '12'.slice(0, count - 4) + 'y' : '');
    const code = kindToString(kind);
    return code[0]!.repeat(Math.min(count, 4)) + code[1] + (count > 4 ? '1'.repeat(count - 4) + 'j' : '');
  }).join(' ');
}

function line(category: string, name: string, value: number, description: string, concealed = false) {
  const entry: CardLine = { category, key: name.toLowerCase().replaceAll(' ', '_'), name, value, description, example: '', concealed };
  lines.push(entry);
  return (...recipe: Recipe) => {
    const groups = recipe.map(([kind, count]) => ({ kind, count }));
    if (groups.reduce((n, g) => n + g.count, 0) !== 14 || new Set(groups.map((g) => g.kind)).size !== groups.length)
      throw new Error('Bad card line: ' + name);
    if (!entry.example) entry.example = diagram(groups);
    targets.push({ line: entry, groups });
  };
}

const like = 'Like numbers';
const honors = 'Winds and dragons';
const bridges = line(like, 'Three bridges', 25, 'One number in all three suits. Make two pungs and one kong, plus a pair of Easts and a pair of flowers.');
const harvest = line(like, 'Harvest', 25, 'One number in all three suits. Make two pungs and one kong, plus a flower kong.');
const bells = line(like, 'Bells', 30, 'One number in all three suits. Make two kongs and one pung, plus a pung of the dragon matching the numbered pung.');
const ponds = line(honors, 'Two ponds', 25, 'Choose two suits. In each, make a numbered kong and a matching dragon pung. Use different numbers.');
for (const a of suits) {
  const [b, c] = other(a);
  for (const n of ranks) {
    bridges([b + n, 3], [c + n, 3], [a + n, 4], [27, 2], [F, 2]);
    harvest([b + n, 3], [c + n, 3], [a + n, 4], [F, 4]);
    bells([b + n, 4], [c + n, 4], [a + n, 3], [dragon(a), 3]);
    for (const s of other(a)) if (a < s) for (const m of ranks) if (m !== n)
      ponds([a + n, 4], [dragon(a), 3], [s + m, 4], [dragon(s), 3]);
  }
}

const runs = 'Consecutive numbers';
const stairs = line(runs, 'Staircase', 30, 'Five consecutive numbers in one suit. In order, a pair, pung, kong, pung and pair.');
const gate = line(runs, 'Garden gate', 25, 'Four consecutive numbers in one suit. Make pungs of the outside numbers and kongs of the middle two.');
const paths = line(runs, 'Crossed paths', 25, 'Two consecutive numbers. Make both pungs in one suit and both kongs in a second suit.');
const vines = line(runs, 'Twining vines', 25, 'Four consecutive numbers alternating between two suits. Make pungs of the first and third, kongs of the second and fourth.');
const flags = line(runs, 'Flags', 25, 'Three consecutive pungs in three different suits, a kong of flowers and any single wind.');
const steps = line(runs, 'Stone steps', 35, 'In one suit, three consecutive singles followed by three consecutive pungs. Add a pair of the matching dragon.', true);
for (const a of suits) for (const n of ranks) {
  const x = a + n;
  if (n <= 4) stairs([x, 2], [x + 1, 3], [x + 2, 4], [x + 3, 3], [x + 4, 2]);
  if (n <= 5) gate([x, 3], [x + 1, 4], [x + 2, 4], [x + 3, 3]);
  if (n <= 3) steps([x, 1], [x + 1, 1], [x + 2, 1], [x + 3, 3], [x + 4, 3], [x + 5, 3], [dragon(a), 2]);
  for (const b of other(a)) {
    const y = b + n;
    const z = third(a, b) + n;
    if (n <= 7) paths([x, 3], [x + 1, 3], [y, 4], [y + 1, 4]);
    if (n <= 5) vines([x, 3], [y + 1, 4], [x + 2, 3], [y + 3, 4]);
    if (n <= 6) for (const w of winds) flags([x, 3], [y + 1, 3], [z + 2, 3], [F, 4], [w, 1]);
  }
}

const skip = 'Odds, evens and threes';
const arches = line(skip, 'Odd arches', 30, 'Pungs of 1, 3, 7 and 9 in one suit with a pair of 5s in another.');
const rows = line(skip, 'Even rows', 25, 'A pung of 2s and a kong of 4s in one suit, then a pung of 6s and a kong of 8s in a different suit.');
const trellis = line(skip, 'Trellis', 30, 'In one suit, make a kong of 3s, a pung of 6s and a kong of 9s. Add a flower pung.');
const terraces = line(skip, 'Terraces', 25, 'Three numbers spaced two apart, such as 2, 4, 6. Make a pung of each in one suit. Add a flower pair and any dragon pung.');
for (const a of suits) {
  trellis([a + 2, 4], [a + 5, 3], [a + 8, 4], [F, 3]);
  for (const b of other(a)) {
    arches([a, 3], [a + 2, 3], [b + 4, 2], [a + 6, 3], [a + 8, 3]);
    rows([a + 1, 3], [a + 3, 4], [b + 5, 3], [b + 7, 4]);
  }
  for (const n of ranks.slice(0, 5)) for (const d of dragons)
    terraces([a + n, 3], [a + n + 2, 3], [a + n + 4, 3], [F, 2], [d, 3]);
}

const compass = line(honors, 'Compass', 30, 'One of each wind. Add a flower pung, a numbered kong and the matching dragon pung.');
const weather = line(honors, 'Weather vane', 25, 'Pungs of two different winds, pungs of the same number in two suits and a pair of flowers.');
const aviary = line(honors, 'Aviary', 30, 'Pungs of all three dragons, a pung of any wind and a pair of any suited tile.');
const gale = line(honors, 'Gale', 35, 'A pung of each wind and a pair of any dragon. Keep everything concealed.', true);
for (const d of dragons) gale([27, 3], [28, 3], [29, 3], [30, 3], [d, 2]);
for (const a of suits) for (const n of ranks) {
  compass([30, 1], [27, 1], [29, 1], [28, 1], [F, 3], [a + n, 4], [dragon(a), 3]);
  for (const w of winds) {
    aviary([31, 3], [32, 3], [33, 3], [w, 3], [a + n, 2]);
    for (const v of winds) if (v > w) for (const b of other(a)) if (b > a)
      weather([w, 3], [v, 3], [a + n, 3], [b + n, 3], [F, 2]);
  }
}

const large = 'Quints and sextets';
const lanterns = line(large, 'Lanterns', 40, 'Quints of one number in two different suits, plus a kong of the same number in the third suit.');
const dovecote = line(large, 'Dovecote', 35, 'A numbered quint, a pung of its matching dragon and pungs of two different winds.');
const summer = line(large, 'High summer', 35, 'Six flowers and two numbered kongs. Use the same number in two different suits.');
const rainbow = line(large, 'Rainbow', 45, 'Three consecutive numbers in three different suits. Make a sextet of the first, a pung of the second and a pung of the third. Add a flower pair.');
for (const a of suits) for (const n of ranks) {
  const [b, c] = other(a);
  lanterns([b + n, 5], [c + n, 5], [a + n, 4]);
  summer([F, 6], [b + n, 4], [c + n, 4]);
  for (const w of winds) for (const v of winds) if (v > w)
    dovecote([a + n, 5], [dragon(a), 3], [w, 3], [v, 3]);
  if (n <= 6) for (const s of other(a)) rainbow([a + n, 6], [s + n + 1, 3], [third(a, s) + n + 2, 3], [F, 2]);
}

export const PAIRS = 'Singles and pairs';
const lace = line(PAIRS, 'Lace', 50, 'Pairs of 1, 3, 5, 7 and 9 in one suit, a pair of its matching dragon and a flower pair.', true);
const stars = line(PAIRS, 'Seven stars', 50, 'Choose two consecutive numbers and collect a pair of each in all three suits. Add any wind pair.', true);
const clouds = line(PAIRS, 'Cloud garden', 60, 'Single 1 through 9 in one suit, one of each dragon and a flower pair.', true);
const orchard = line(PAIRS, 'Orchard', 50, 'Pairs of all four winds, pairs of any two different dragons and a pair of any suited tile.', true);
for (const a of suits) {
  lace([a, 2], [a + 2, 2], [a + 4, 2], [a + 6, 2], [a + 8, 2], [dragon(a), 2], [F, 2]);
  clouds(...ranks.map((n): [Kind, number] => [a + n, 1]), [31, 1], [32, 1], [33, 1], [F, 2]);
  for (const n of ranks) for (const d of dragons) for (const e of dragons) if (e > d)
    orchard([27, 2], [28, 2], [29, 2], [30, 2], [d, 2], [e, 2], [a + n, 2]);
}
for (const n of ranks.slice(0, 8)) for (const w of winds)
  stars([n, 2], [n + 1, 2], [n + 9, 2], [n + 10, 2], [n + 18, 2], [n + 19, 2], [w, 2]);
