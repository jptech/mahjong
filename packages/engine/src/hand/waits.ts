import type { Kind } from '../tiles.ts';
import { isAgari, type HandForms } from './agari.ts';
import { shanten } from './shanten.ts';

/**
 * Kinds that would complete a 3n+1 concealed hand. Pure shape: does not consider how many copies
 * remain. Pass `held` (own concealed + melded counts) to exclude waits on a fifth copy.
 */
export function waitsOf(c: number[], forms: HandForms, held?: number[]): Kind[] {
  const res: Kind[] = [];
  for (let k = 0; k < 34; k++) {
    if (c[k]! >= 4) continue;
    if (held && held[k]! >= 4) continue;
    c[k]!++;
    if (isAgari(c, forms)) res.push(k);
    c[k]!--;
  }
  return res;
}

export function isTenpai(c: number[], forms: HandForms, held?: number[]): boolean {
  return waitsOf(c, forms, held).length > 0;
}

export interface DiscardInfo {
  /** The kind discarded. */
  discard: Kind;
  shanten: number;
  /** Kinds that lower shanten after this discard. */
  improving: Kind[];
}

/**
 * For a 3n+2 hand, shanten after each possible discard and the kinds that would then improve it.
 * The workhorse for hints and for the AI.
 */
export function analyzeDiscards(c: number[], melds: number, forms: HandForms): DiscardInfo[] {
  const out: DiscardInfo[] = [];
  for (let d = 0; d < 34; d++) {
    if (c[d] === 0) continue;
    c[d]!--;
    const s = shanten(c, melds, forms);
    const improving: Kind[] = [];
    for (let k = 0; k < 34; k++) {
      if (c[k]! >= 4 || k === d) continue;
      c[k]!++;
      if (shanten(c, melds, forms) < s) improving.push(k);
      c[k]!--;
    }
    c[d]!++;
    out.push({ discard: d, shanten: s, improving });
  }
  return out;
}
