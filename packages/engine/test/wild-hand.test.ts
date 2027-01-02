/** Wild tiles in hand analysis, checked against trying every tile each wild could stand for. */
import { describe, expect, test } from 'bun:test';
import { anyTileWins, countKinds, decompose, decomposeWild, isAgari, parseKinds, Rng, shanten, shantenEyes, waitsOf, type HandForms, type Kind } from '../src/index.ts';

const WILD = 31;
const plain: HandForms = { sevenPairs: true, thirteenOrphans: false, sevenPairsAllowQuad: true };
const forms: HandForms = { ...plain, wild: WILD };
const count = (s: string) => countKinds(parseKinds(s));

/** Is there any choice of tiles for the wilds that completes the hand? */
function byTrying(c: number[], from = 0): boolean {
  if (!c[WILD]) return isAgari(c, plain);
  for (let k = from; k < 34; k++) {
    if (k === WILD) continue;
    c[WILD]!--;
    c[k]!++;
    const ok = byTrying(c, k);
    c[k]!--;
    c[WILD]!++;
    if (ok) return true;
  }
  // the wild tiles may also count as themselves
  return from === 0 && isAgari(c, plain);
}

/** Hands near complete: a finished hand with some tiles turned wild and some swapped. */
function nearHand(rng: Rng, size: number): number[] {
  for (;;) {
    const c = new Array<number>(34).fill(0);
    for (let i = 0; i < 4; i++) {
      const k = rng.int(27);
      if (rng.int(3) && k % 9 <= 6) for (const d of [0, 1, 2]) c[k + d]!++;
      else c[k]! += 3;
    }
    c[rng.int(34)]! += 2;
    const tiles = rng.shuffle(c.flatMap((n, k) => new Array<Kind>(n).fill(k)));
    const wilds = rng.int(4);
    const swaps = rng.int(3);
    for (let i = 0; i < wilds; i++) tiles[i] = WILD;
    for (let i = wilds; i < wilds + swaps; i++) tiles[i] = rng.int(34);
    const out = countKinds(tiles.slice(0, size));
    if (out.every((n) => n <= 4)) return out;
  }
}

describe('wild tiles', () => {
  test('complete hands agree with trying every substitution', () => {
    const rng = new Rng('wild-agari');
    let won = 0;
    for (let i = 0; i < 700; i++) {
      const c = nearHand(rng, 14);
      const want = byTrying(c.slice());
      expect(isAgari(c, forms)).toBe(want);
      if (want) won++;
    }
    expect(won).toBeGreaterThan(200);
    expect(won).toBeLessThan(680);
  });

  test('readings exist exactly when a hand of sets is complete, and use every tile once', () => {
    const rng = new Rng('wild-read');
    for (let i = 0; i < 700; i++) {
      const c = nearHand(rng, 14);
      const all = decomposeWild(c, WILD);
      const sets = isAgari(c, { ...forms, sevenPairs: false });
      expect(all.length + decompose(c).length > 0).toBe(sets);
      for (const d of all) {
        const used = new Array<number>(34).fill(0);
        used[d.pair]! += 2 - (d.pairWild ?? 0);
        used[WILD]! += d.pairWild ?? 0;
        for (const b of d.blocks) for (const p of [0, 1, 2]) used[b.wild?.includes(p) ? WILD : b.type === 'run' ? b.kind + p : b.kind]!++;
        expect(used).toEqual(c);
      }
    }
  });

  test('distance is the number of useful draws', () => {
    const rng = new Rng('wild-shanten');
    for (let i = 0; i < 250; i++) {
      const c = nearHand(rng, 13);
      const s = shanten(c, 0, forms);
      expect(s === 0).toBe(waitsOf(c, forms).length > 0);
      if (!s) continue;
      // one draw can shorten it by one and never by more
      let best = 99;
      for (let k = 0; k < 34; k++) {
        if (c[k]! >= 4) continue;
        c[k]!++;
        for (let d = 0; d < 34; d++) {
          if (!c[d]) continue;
          c[d]!--;
          best = Math.min(best, shanten(c, 0, forms));
          c[d]!++;
        }
        c[k]!--;
      }
      expect(best).toBe(s - 1);
    }
  });

  test('a finished hand but for one wild tile wins on anything', () => {
    expect(waitsOf(count('123m456p789s222z5z'), forms)).toHaveLength(34);
    expect(waitsOf(count('1133m2244p5566s5z'), forms)).toHaveLength(34);
    expect(waitsOf(count('123m456p789s34s55z'), { ...forms, sevenPairs: false }).length).toBeGreaterThan(9);
  });

  test('a loose hand needs only the right tiles', () => {
    const loose = { ...forms, loose: [[1, 4, 7, 10, 13, 16, 19, 22, 25]] };
    expect(isAgari(count('22588m25588p2588s'), loose)).toBe(true);
    expect(isAgari(count('22588m25588p258s5z'), loose)).toBe(true);
    expect(isAgari(count('22588m25588p2589s'), loose)).toBe(false);
    expect(shanten(count('22588m25588p258s'), 0, loose)).toBe(0);
    expect(shanten(count('22589m25589p258s'), 0, loose)).toBe(2);
  });
});

test('a hand that needs a pair of 2s, 5s or 8s', () => {
  const eyes = [1, 4, 7, 10, 13, 16, 19, 22, 25];
  const done = (c: number[]) => decompose(c).some((d) => eyes.includes(d.pair));
  const rng = new Rng('eyes');
  let near = 0;
  for (let i = 0; i < 4000; i++) {
    // sets and a pair with a tile or two swapped keep the cases close to ready
    const c = new Array<number>(34).fill(0);
    for (let s = 0; s < 4; s++) {
      const k = rng.int(3) * 9 + rng.int(7);
      for (const x of rng.int(3) ? [k, k + 1, k + 2] : [k, k, k]) c[x]!++;
    }
    c[rng.int(27)]! += 2;
    for (let s = rng.int(3); s > 0; s--) {
      const held = c.flatMap((n, k) => (n ? [k] : []));
      c[held[rng.int(held.length)]!]!--;
      c[rng.int(27)]!++;
    }
    if (c.some((n) => n > 4)) continue;
    const s = shantenEyes(c, 0, eyes);
    expect(s === -1).toBe(done(c));
    if (s < 0) continue;
    // 14 tiles: ready after some discard means distance 0
    let ready = false;
    for (let d = 0; d < 34 && !ready; d++) {
      if (!c[d]) continue;
      c[d]!--;
      for (let k = 0; k < 27 && !ready; k++) {
        c[k]!++;
        ready = done(c);
        c[k]!--;
      }
      c[d]!++;
    }
    expect(s === 0).toBe(ready);
    near += Number(ready);
  }
  expect(near).toBeGreaterThan(200);
});

test('a wait on any tile is the same as trying every tile', () => {
  const rng = new Rng('any');
  let open = 0;
  for (let i = 0; i < 6000; i++) {
    const melds = rng.int(3);
    const c = new Array<number>(34).fill(0);
    const wilds = 1 + rng.int(3);
    for (let s = melds; s < 4; s++) {
      const k = rng.int(4) ? rng.int(3) * 9 + rng.int(7) : 27 + rng.int(4);
      for (const x of k < 27 && rng.int(3) ? [k, k + 1, k + 2] : [k, k, k]) c[x]!++;
    }
    for (let w = 1; w < wilds + rng.int(2); w++) {
      const held = c.flatMap((n, k) => (n && k !== WILD ? [k] : []));
      c[held[rng.int(held.length)]!]!--;
      if (w < wilds) c[WILD]!++;
      else c[rng.int(27)]!++;
    }
    c[WILD]!++;
    if (c.some((n) => n > 4) || c.reduce((a, n) => a + n, 0) !== 13 - 3 * melds) continue;
    const any = c.every((n, k) => {
      if (n === 4) return true; // there is no fifth to draw
      c[k]!++;
      const ok = isAgari(c, melds ? { ...forms, sevenPairs: false } : forms);
      c[k]!--;
      return ok;
    });
    expect(anyTileWins(c, melds, forms)).toBe(any);
    open += Number(any);
  }
  expect(open).toBeGreaterThan(200);
});
