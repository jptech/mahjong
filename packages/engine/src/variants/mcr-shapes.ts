/** Competition shapes shared by the exact win check, wait finder, bots and scorer. */
import type { Kind } from '../tiles.ts';

// Every permutation assigns 147, 258 and 369 to three different suits.
export const KNITS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
  .map(order => order.flatMap((suit, i) => [0, 3, 6].map(n => suit * 9 + i + n)));

export function knittedCount(c: number[], knit: Kind[]): number {
  let n = 0;
  for (const k of knit) if (c[k]) n++;
  return n;
}

export function distinctHonors(c: number[]): number {
  let n = 0;
  for (let k = 27; k < 34; k++) if (c[k]) n++;
  return n;
}

/** Most tiles the residual hand can supply for one pair and, unless already called, one set.
 * A tile in a chow can also be the pair's kind only if enough other copies remain. */
function residual(c: number[], called: boolean): number {
  let singles = 0, pairs = 0;
  for (let k = 0; k < 34; k++) {
    if (c[k]! > 0) singles++;
    if (c[k]! >= 2) pairs++;
  }
  const eye = pairs ? 2 : singles ? 1 : 0;
  if (called || !eye) return eye;
  let best = eye;
  for (let k = 0; k < 34; k++) {
    const a = c[k]!;
    if (a) {
      // A pung and a pair of the same kind would need five copies.
      const other = pairs > Number(a >= 2) ? 2 : singles > 1 ? 1 : 0;
      best = Math.max(best, Math.min(3, a) + other);
    }
    if (k < 27 && k % 9 <= 6) {
      const b = c[k + 1]!, d = c[k + 2]!;
      const run = Number(!!a) + Number(!!b) + Number(!!d);
      if (run + eye > best) {
        const pair = pairs > Number(a === 2) + Number(b === 2) + Number(d === 2);
        const single = singles > Number(a === 1) + Number(b === 1) + Number(d === 1);
        best = Math.max(best, run + (pair ? 2 : single ? 1 : 0));
      }
    }
    if (best === 3 + eye) break;
  }
  return best;
}

/** Minimum of the existing distance, Knitted Straight + set + pair and Honors and Knitted Tiles.
 * Reserve the matched knitted tiles first. When the missing knitted tiles alone cannot improve
 * the distance we can skip all set/pair work for that permutation. */
export function knittedShanten(c: number[], melds: number, best: number): number {
  const honors = melds ? 0 : distinctHonors(c);
  for (const knit of KNITS) {
    const n = knittedCount(c, knit);
    if (!melds) best = Math.min(best, 13 - Math.min(14, honors + n));
    if (8 - n >= best) continue;
    const rest = c.slice();
    for (const k of knit) if (rest[k]) rest[k]!--;
    best = Math.min(best, (melds ? 10 : 13) - n - residual(rest, !!melds));
  }
  return best;
}

export function isKnitted(c: number[]): boolean {
  let size = 0;
  for (const n of c) size += n;
  return (size === 14 || size === 11) && knittedShanten(c, size === 11 ? 1 : 0, 0) === -1;
}
