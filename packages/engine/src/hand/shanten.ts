/**
 * Shanten (tiles-away-from-ready) calculation.
 *
 * Standard form: shanten = 2·(target - M) - T - H, where M counts complete sets (including called melds),
 * T counts partial sets (pairs/adjacent/gapped), capped so that M + T ≤ target, and H is 1 if a pair is
 * used as the head. Each suit is evaluated independently and its Pareto-optimal (M, T, H) options are
 * memoised by suit pattern, so a full evaluation is a handful of table lookups and a small product.
 */
import type { HandForms } from './agari.ts';
import { knittedShanten } from '../variants/mcr-shapes.ts';

/** Distance to the nearest competition knitted hand, including the single-honor forms. */
export function shantenKnitted(c: number[], melds: number): number {
  return melds <= 1 ? knittedShanten(c, melds, 13) : 99;
}

// Packed option: head * 100 + sets * 10 + partials
type Packed = number;

const suitCache = new Map<number, Packed[]>();
const honorCache = new Map<number, Packed[]>();

function enumerate(c: number[], len: number, runs: boolean, i: number, m: number, t: number, h: number, out: Set<number>): void {
  while (i < len && c[i]! <= 0) i++;
  if (i >= len) {
    out.add(h * 100 + m * 10 + t);
    return;
  }
  const n = c[i]!;
  if (n >= 3) {
    c[i] = n - 3;
    enumerate(c, len, runs, i, m + 1, t, h, out);
    c[i] = n;
  }
  if (runs && i <= len - 3 && c[i + 1]! > 0 && c[i + 2]! > 0) {
    c[i]!--;
    c[i + 1]!--;
    c[i + 2]!--;
    enumerate(c, len, runs, i, m + 1, t, h, out);
    c[i]!++;
    c[i + 1]!++;
    c[i + 2]!++;
  }
  if (n >= 2) {
    c[i] = n - 2;
    if (h === 0) enumerate(c, len, runs, i, m, t, 1, out);
    enumerate(c, len, runs, i, m, t + 1, h, out);
    c[i] = n;
  }
  if (runs && i <= len - 2 && c[i + 1]! > 0) {
    c[i]!--;
    c[i + 1]!--;
    enumerate(c, len, runs, i, m, t + 1, h, out);
    c[i]!++;
    c[i + 1]!++;
  }
  if (runs && i <= len - 3 && c[i + 2]! > 0) {
    c[i]!--;
    c[i + 2]!--;
    enumerate(c, len, runs, i, m, t + 1, h, out);
    c[i]!++;
    c[i + 2]!++;
  }
  // leave one tile isolated
  c[i] = n - 1;
  enumerate(c, len, runs, i, m, t, h, out);
  c[i] = n;
}

function pareto(opts: Set<number>): Packed[] {
  const list = [...opts];
  const res: Packed[] = [];
  for (const a of list) {
    const ah = (a / 100) | 0,
      am = ((a / 10) | 0) % 10,
      at = a % 10;
    let dominated = false;
    for (const b of list) {
      if (b === a) continue;
      const bh = (b / 100) | 0,
        bm = ((b / 10) | 0) % 10,
        bt = b % 10;
      if (bh === ah && bm >= am && bt >= at) {
        dominated = true;
        break;
      }
    }
    if (!dominated) res.push(a);
  }
  return res;
}

function groupOptions(c: number[], offset: number, len: number, runs: boolean): Packed[] {
  let key = 0;
  for (let i = 0; i < len; i++) key = key * 5 + c[offset + i]!;
  const cache = runs ? suitCache : honorCache;
  let res = cache.get(key);
  if (res) return res;
  const local = c.slice(offset, offset + len);
  const out = new Set<number>();
  enumerate(local, len, runs, 0, 0, 0, 0, out);
  res = pareto(out);
  cache.set(key, res);
  return res;
}

/** Standard-form shanten. `c` is the concealed part; `melds` the number of called/kan sets. */
export function shantenStandard(c: number[], melds = 0, sets: 4 | 5 = 4): number {
  const g0 = groupOptions(c, 0, 9, true);
  const g1 = groupOptions(c, 9, 9, true);
  const g2 = groupOptions(c, 18, 9, true);
  const g3 = groupOptions(c, 27, 7, false);
  let best = 2 * sets;
  for (const a of g0) {
    const ah = (a / 100) | 0;
    const am = ((a / 10) | 0) % 10;
    const at = a % 10;
    for (const b of g1) {
      const bh = ah + ((b / 100) | 0);
      if (bh > 1) continue;
      const bm = am + (((b / 10) | 0) % 10);
      const bt = at + (b % 10);
      for (const d of g2) {
        const dh = bh + ((d / 100) | 0);
        if (dh > 1) continue;
        const dm = bm + (((d / 10) | 0) % 10);
        const dt = bt + (d % 10);
        for (const e of g3) {
          const h = dh + ((e / 100) | 0);
          if (h > 1) continue;
          const m = melds + dm + (((e / 10) | 0) % 10);
          let t = dt + (e % 10);
          if (m + t > sets) t = Math.max(0, sets - m);
          const s = 2 * (sets - m) - t - h;
          if (s < best) best = s;
        }
      }
    }
  }
  return best;
}

export function shantenSevenPairs(c: number[], allowQuad = false): number {
  let pairs = 0;
  let kinds = 0;
  for (let i = 0; i < 34; i++) {
    const n = c[i]!;
    if (n > 0) kinds++;
    if (allowQuad) pairs += n >> 1;
    else if (n >= 2) pairs++;
  }
  if (allowQuad) return 6 - Math.min(7, pairs);
  return 6 - pairs + Math.max(0, 7 - kinds);
}

const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

export function shantenOrphans(c: number[]): number {
  let kinds = 0;
  let pair = 0;
  for (const k of ORPHANS) {
    if (c[k]! > 0) kinds++;
    if (c[k]! >= 2) pair = 1;
  }
  return 13 - kinds - pair;
}

/** Minimum shanten over every form the ruleset allows. A knitted straight can include one call. */
export function shanten(c: number[], melds: number, forms: HandForms): number {
  let s = shantenStandard(c, melds, forms.sets);
  if (melds === 0) {
    if (forms.sevenPairs) s = Math.min(s, shantenSevenPairs(c, forms.sevenPairsAllowQuad));
    if (forms.thirteenOrphans) s = Math.min(s, shantenOrphans(c));
  }
  if (forms.knitted && melds <= 1) s = knittedShanten(c, melds, s);
  return s;
}
