/** Deal hundreds of exercises and recount every answer by brute force. */
import { describe, expect, test } from 'bun:test';
import { countKinds, isStandardAgari, parseKinds, shantenStandard } from '@mahjong/engine';
import { readDrills } from '../src/state/drills.ts';
import { dealPuzzle, DRILLS, finished, gradeDiscard, gradeWaits, type DiscardPuzzle, type WaitPuzzle } from '../src/tutorial/drills.ts';

const ALL = Array.from({ length: 34 }, (_, k) => k);
const SEEDS = Array.from({ length: 250 }, (_, i) => `t${i}`);

describe('find the waits', () => {
  for (const step of DRILLS[0]!.steps.keys()) {
    test(`step ${step + 1}: the answers are exactly the tiles that finish the hand`, () => {
      const hands = new Set<string>();
      for (const seed of SEEDS) {
        const p = dealPuzzle('waits', step, seed) as WaitPuzzle;
        hands.add(p.hand.join());
        expect(p.hand.length + 3 * p.done).toBe(13);
        const wins = ALL.filter((k) => isStandardAgari(countKinds([...p.hand, k])));
        expect(p.waits).toEqual(wins);
        expect(wins.length).toBeGreaterThan(0);
        // every answer can be picked, and every tile can be drawn
        for (const k of wins) expect(p.rows.flat()).toContain(k);
        expect(Math.max(...countKinds(p.hand))).toBeLessThan(4);
        if (step === 0) expect(wins.length).toBeLessThanOrEqual(2);
        else {
          expect(p.rows).toHaveLength(1);
          expect(wins.length).toBeGreaterThanOrEqual(2);
        }

        // the explanation uses the same tiles: sets, then a pair
        for (const k of wins) {
          const groups = finished(p, k);
          expect(groups.flat().sort((a, b) => a - b)).toEqual([...p.hand, k].sort((a, b) => a - b));
          expect(groups.map((g) => g.length)).toEqual([...new Array<number>(4 - p.done).fill(3), 2]);
        }

        expect(gradeWaits(p, [...wins].reverse()).ok).toBe(true);
        const wrong = p.rows.flat().find((k) => !wins.includes(k))!;
        expect(gradeWaits(p, [...wins, wrong])).toMatchObject({ ok: false, missed: [], extra: [wrong] });
        expect(gradeWaits(p, wins.slice(1))).toMatchObject({ ok: false, missed: [wins[0]!], extra: [] });
      }
      expect(hands.size).toBeGreaterThan(SEEDS.length * 0.8);
    });
  }
});

describe('choose a discard', () => {
  for (const step of DRILLS[1]!.steps.keys()) {
    test(`step ${step + 1}: nothing beats an accepted discard, and every count holds`, () => {
      for (const seed of SEEDS) {
        const p = dealPuzzle('discard', step, seed) as DiscardPuzzle;
        expect(p.hand).toHaveLength(14);
        const held = countKinds(p.hand);
        // recount each discard from nothing but the fourteen tiles
        const field = [...new Set(p.hand)].map((kind) => {
          const c = held.slice();
          c[kind]!--;
          const now = shantenStandard(c);
          const helps = ALL.filter((k) => held[k]! < 4 && shantenStandard(c.map((n, i) => (i === k ? n + 1 : n))) < now);
          return { kind, shanten: now, helps, live: helps.reduce((n, k) => n + 4 - held[k]!, 0) };
        });
        const near = Math.min(...field.map((r) => r.shanten));
        const most = Math.max(...field.filter((r) => r.shanten === near).map((r) => r.live));
        const best = field.filter((r) => r.shanten === near && r.live === most);
        expect(near).toBe([1, 0, 2][step]!);
        expect(p.best).toEqual(best.map((r) => r.kind).sort((a, b) => a - b));
        for (const r of field) {
          expect(p.ranks.find((x) => x.kind === r.kind)).toEqual(r);
          const v = gradeDiscard(p, r.kind);
          expect(v.ok).toBe(best.includes(r));
          const said = [...v.say.matchAll(/(\d+) unseen|leaves (\d+)\./g)].map((m) => Number(m[1] ?? m[2]));
          if (v.ok) expect(said).toEqual([r.live]);
          else if (r.shanten === near) expect(said).toEqual([r.live, most]);
          else expect(v.say).toContain(near ? `${near} step${near === 1 ? '' : 's'} from ready` : 'keeps the hand ready');
          if (v.ok && best.length > 1) expect(v.say).toContain('just as well');
        }
      }
    });
  }
});

test('the same seed deals the same exercise, and different seeds differ', () => {
  for (const d of DRILLS) {
    expect(dealPuzzle(d.id, 0, 'a')).toEqual(dealPuzzle(d.id, 0, 'a'));
    expect(dealPuzzle(d.id, 0, 'a')).not.toEqual(dealPuzzle(d.id, 0, 'b'));
  }
});

test('feedback reads as sentences', () => {
  const p = { drill: 'waits', hand: parseKinds('45p11z'), done: 3, waits: parseKinds('36p'), rows: [] } as WaitPuzzle;
  expect(gradeWaits(p, parseKinds('36p')).say).toBe('You found both.');
  expect(gradeWaits(p, parseKinds('34p')).say).toBe('[4p] doesn’t complete the hand. You missed [6p].');
  expect(gradeWaits(p, parseKinds('2346p')).say).toBe('[2p] [4p] don’t complete the hand.');
});

test('saved progress survives missing and damaged values', () => {
  const fresh = { waits: { step: 0, best: [0, 0, 0] }, discard: { step: 0, best: [0, 0, 0] } };
  for (const raw of [null, '', 'nonsense', '[]', '3', 'null', '{"waits":null}', '{"waits":{"step":-1,"best":"x"}}']) expect(readDrills(raw)).toEqual(fresh);
  expect(readDrills('{"waits":{"step":9,"best":[4,"x"]},"discard":{"step":1,"best":[1,2,3,4]}}')).toEqual({
    waits: { step: 2, best: [4, 0, 0] },
    discard: { step: 1, best: [1, 2, 3] },
  });
});
