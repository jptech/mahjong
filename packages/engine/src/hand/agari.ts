/**
 * Winning-shape recognition and decomposition. All functions operate on 34-length count arrays
 * of the *concealed* part of a hand (melds already removed), so a hand with k melds has
 * 14 - 3k tiles here (17 - 3k at five-set tables).
 */
import type { Kind } from '../tiles.ts';
import { isKnitted } from '../variants/mcr-shapes.ts';
import { blocksAway, isSpecial, shanten } from './shanten.ts';

export type BlockType = 'run' | 'set';

/** A concealed block of a decomposition: a run (shuntsu/chow) starting at `kind`, or a set (koutsu/pung). */
export interface Block {
  type: BlockType;
  kind: Kind;
  /** Places in the block (0..2) filled by wild tiles. */
  wild?: number[];
}

export interface Decomposition {
  pair: Kind;
  /** How many of the pair's two tiles are wild. */
  pairWild?: number;
  blocks: Block[];
}

/** Which special (non 4-sets-and-a-pair) shapes a ruleset recognizes. */
export interface HandForms {
  /** Sets in a standard hand, excluding the pair. Defaults to four. */
  sets?: 4 | 5;
  sevenPairs: boolean;
  thirteenOrphans: boolean;
  /** Whether a seven-pairs hand may contain four of a kind counted as two pairs (Sichuan "dragon seven pairs"). */
  sevenPairsAllowQuad?: boolean;
  /** A knitted straight plus a set and pair, or distinct honors and knitted tiles. */
  knitted?: boolean;
  /** Tiles of this kind stand in for any tile of a concealed hand. */
  wild?: Kind;
  /** A hand of nothing but the kinds in one of these lists wins whatever shape it has. */
  loose?: readonly (readonly Kind[])[];
  /** Kinds no finished hand may contain. */
  idle?: readonly Kind[];
}

export const ALL_FORMS: HandForms = { sevenPairs: true, thirteenOrphans: true };

const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

function canFormSets(c: number[], start: number): boolean {
  let i = start;
  while (i < 34 && c[i] === 0) i++;
  if (i >= 34) return true;
  // set
  if (c[i]! >= 3) {
    c[i]! -= 3;
    const ok = canFormSets(c, i);
    c[i]! += 3;
    if (ok) return true;
  }
  // run
  if (i < 27 && i % 9 <= 6 && c[i + 1]! > 0 && c[i + 2]! > 0) {
    c[i]!--;
    c[i + 1]!--;
    c[i + 2]!--;
    const ok = canFormSets(c, i);
    c[i]!++;
    c[i + 1]!++;
    c[i + 2]!++;
    if (ok) return true;
  }
  return false;
}

/** Is this a complete standard hand (n sets + one pair)? `c` is mutated temporarily but restored. */
export function isStandardAgari(c: number[]): boolean {
  let total = 0;
  for (let i = 0; i < 34; i++) total += c[i]!;
  if (total % 3 !== 2) return false;
  for (let p = 0; p < 34; p++) {
    if (c[p]! >= 2) {
      c[p]! -= 2;
      const ok = canFormSets(c, 0);
      c[p]! += 2;
      if (ok) return true;
    }
  }
  return false;
}

export function isSevenPairs(c: number[], allowQuad = false): boolean {
  let pairs = 0;
  let total = 0;
  for (let i = 0; i < 34; i++) {
    const n = c[i]!;
    total += n;
    if (n === 2) pairs++;
    else if (n === 4 && allowQuad) pairs += 2;
    else if (n !== 0) return false;
  }
  return total === 14 && pairs === 7;
}

export function isThirteenOrphans(c: number[]): boolean {
  let total = 0;
  let pair = false;
  for (let i = 0; i < 34; i++) total += c[i]!;
  if (total !== 14) return false;
  for (const k of ORPHANS) {
    const n = c[k]!;
    if (n === 0 || n > 2) return false;
    if (n === 2) {
      if (pair) return false;
      pair = true;
    }
  }
  return pair;
}

/** Is the concealed portion `c` (with melds removed) a complete hand under the given forms? */
export function isAgari(c: number[], forms: HandForms = ALL_FORMS): boolean {
  if (isSpecial(forms)) {
    let tiles = 0;
    for (let i = 0; i < 34; i++) tiles += c[i]!;
    return tiles % 3 === 2 && shanten(c, (forms.sets ?? 4) - (tiles - 2) / 3, forms) < 0;
  }
  if (isStandardAgari(c)) return true;
  if (forms.sevenPairs && isSevenPairs(c, forms.sevenPairsAllowQuad)) return true;
  if (forms.thirteenOrphans && isThirteenOrphans(c)) return true;
  if (forms.knitted && isKnitted(c)) return true;
  return false;
}

function collectSets(c: number[], start: number, acc: Block[], out: Block[][]): void {
  let i = start;
  while (i < 34 && c[i] === 0) i++;
  if (i >= 34) {
    out.push(acc.slice());
    return;
  }
  if (c[i]! >= 3) {
    c[i]! -= 3;
    acc.push({ type: 'set', kind: i });
    collectSets(c, i, acc, out);
    acc.pop();
    c[i]! += 3;
  }
  if (i < 27 && i % 9 <= 6 && c[i + 1]! > 0 && c[i + 2]! > 0) {
    c[i]!--;
    c[i + 1]!--;
    c[i + 2]!--;
    acc.push({ type: 'run', kind: i });
    collectSets(c, i, acc, out);
    acc.pop();
    c[i]!++;
    c[i + 1]!++;
    c[i + 2]!++;
  }
}

/**
 * Every way to read the concealed tiles as sets + one pair. Distinct readings matter for scoring
 * (e.g. 111222333m as three sets or three runs).
 */
export function decompose(c: number[]): Decomposition[] {
  const res: Decomposition[] = [];
  let total = 0;
  for (let i = 0; i < 34; i++) total += c[i]!;
  if (total % 3 !== 2) return res;
  const cc = c.slice();
  for (let p = 0; p < 34; p++) {
    if (cc[p]! >= 2) {
      cc[p]! -= 2;
      const out: Block[][] = [];
      collectSets(cc, 0, [], out);
      for (const blocks of out) res.push({ pair: p, blocks });
      cc[p]! += 2;
    }
  }
  return res;
}

/** Readings kept of one hand. Three or four wild tiles can fill a hand in very many equal ways. */
export const MAX_READINGS = 400;

/**
 * `decompose` for a hand where tiles of kind `wild` stand in for others. A wild tile counted as
 * itself is left to `decompose`. Three wild tiles together read as a set of their own kind, and
 * two as a pair of it.
 */
export function decomposeWild(c: readonly number[], wild: Kind, max = MAX_READINGS): Decomposition[] {
  const spare = c[wild]!;
  if (!spare || c.reduce((a, n) => a + n, 0) % 3 !== 2) return [];
  const cc = c.slice();
  cc[wild] = 0;
  const sets = (c.reduce((a, n) => a + n, 0) - 2) / 3;
  const res: Decomposition[] = [];
  const seen = new Set<string>();
  const acc: Block[] = [];
  const rec = (start: number, left: number, pair: Kind, pairWild: number): void => {
    if (res.length >= max) return;
    let i = start;
    while (i < 34 && !cc[i]) i++;
    if (i >= 34) {
      if (left % 3) return;
      const blocks = [...acc, ...Array.from({ length: left / 3 }, (): Block => ({ type: 'set', kind: wild, wild: [0, 1, 2] }))];
      const key = `${pair}w${pairWild}|${blocks.map((b) => `${b.type}${b.kind}w${b.wild?.join('') ?? ''}`).sort().join()}`;
      if (!seen.has(key)) {
        seen.add(key);
        res.push({ pair, ...(pairWild ? { pairWild } : {}), blocks });
      }
      return;
    }
    // give up at once on a split the wild tiles left cannot finish
    if (blocksAway(cc, acc.length, sets) > left) return;
    const n = cc[i]!;
    for (let own = Math.min(3, n); own >= 1 && 3 - own <= left; own--) {
      cc[i] = n - own;
      acc.push({ type: 'set', kind: i, ...(own < 3 ? { wild: [2, 1].slice(0, 3 - own).sort() } : {}) });
      rec(i, left - 3 + own, pair, pairWild);
      acc.pop();
      cc[i] = n;
    }
    if (i >= 27) return;
    // `i` is the lowest tile left, so any lower place in its run is wild
    for (let first = Math.max(i - 2, i - (i % 9)); first <= i && first % 9 <= 6; first++) {
      for (let mask = 0; mask < 8; mask++) {
        const at = [0, 1, 2].filter((p) => mask & (1 << p));
        if (at.length > left || at.includes(i - first) || [0, 1, 2].some((p) => !at.includes(p) && !cc[first + p])) continue;
        for (let p = 0; p < 3; p++) if (!at.includes(p)) cc[first + p]!--;
        acc.push({ type: 'run', kind: first, ...(at.length ? { wild: at } : {}) });
        rec(i, left - at.length, pair, pairWild);
        acc.pop();
        for (let p = 0; p < 3; p++) if (!at.includes(p)) cc[first + p]!++;
      }
    }
  };
  for (let p = 0; p < 34; p++) {
    for (let own = Math.min(2, cc[p]!); own >= 1 && 2 - own <= spare && res.length < max; own--) {
      cc[p]! -= own;
      rec(0, spare - 2 + own, p, 2 - own);
      cc[p]! += own;
    }
  }
  if (spare >= 2) rec(0, spare - 2, wild, 2);
  return res;
}
