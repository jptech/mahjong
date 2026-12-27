/**
 * Winning-shape recognition and decomposition. All functions operate on 34-length count arrays
 * of the *concealed* part of a hand (melds already removed), so a hand with k melds has
 * 14 - 3k tiles here (17 - 3k at five-set tables).
 */
import type { Kind } from '../tiles.ts';
import { isKnitted } from '../variants/mcr-shapes.ts';

export type BlockType = 'run' | 'set';

/** A concealed block of a decomposition: a run (shuntsu/chow) starting at `kind`, or a set (koutsu/pung). */
export interface Block {
  type: BlockType;
  kind: Kind;
}

export interface Decomposition {
  pair: Kind;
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
