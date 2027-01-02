/** Play money: what a point is worth, how sums read, and the record of winnings. */
import { expect, test } from 'bun:test';
import { decide, PERSONAS } from '@mahjong/ai';
import { defaultsOf, Game, getVariant, projectView, Rng, VARIANT_LIST, type OptionValue, type VariantId } from '@mahjong/engine';
import { change, dollars, LONG, pointValueOf, sum, TIGHT, unitOf, worth, writer } from '../src/state/money.ts';
import { counted, countWinnings, setWinnings, standing, totalOf, winnings } from '../src/state/winnings.ts';

const table = (variant: VariantId, opts: Record<string, OptionValue> = {}) => ({ variant, config: { opts: { ...defaultsOf(getVariant(variant)), ...opts } } });

test('a stack at a money table is about what the option says, in round steps', () => {
  for (const v of VARIANT_LIST) {
    expect(pointValueOf(table(v.id))).toBe(0);
    const money = v.optionDefs.find((d) => d.key === 'money')!;
    const stacks = v.optionDefs.find((d) => d.key === 'startingPoints')?.choices?.map((c) => Number(c.value)) ?? [0];
    for (const startingPoints of stacks) for (const c of money.choices!.slice(1)) {
      const each = pointValueOf(table(v.id, { money: c.value, ...(startingPoints ? { startingPoints } : {}) }));
      expect(String(each)).toMatch(/^(1|15|2|25|3|4|5)0*$/);
      const ratio = (each * (startingPoints || 200)) / Number(c.value);
      expect(ratio).toBeGreaterThan(0.8);
      // whole dollars leave nothing between $1 and $2, which a 70,000-point Sanma stack would want
      expect(ratio).toBeLessThan(each === 2 ? 1.41 : 1.21);
    }
  }
});

test('sums read as points or as money, never a mixture', () => {
  const points = table('hk'), money = table('hk', { money: 1_000_000 });
  expect([sum(points, 8000), change(points, 8000), change(points, -8000), worth(points, 1), worth(points, 1000)]).toEqual(['8,000', '+8,000', '-8,000', '1 point', '1,000 points']);
  expect([sum(money, 2000), change(money, 8), change(money, -8), change(money, 0), worth(money, 1)]).toEqual(['$1,000,000', '+$4,000', '-$4,000', '$0', '$500']);
  expect([unitOf(points), unitOf(money), writer(points)(1234), writer(money)(1234)]).toEqual([1, 500, '1,234', '$1,234']);
});

test('only long sums are cut short, and only where asked', () => {
  expect([dollars(9_999_500, LONG), dollars(12_345_678, LONG), dollars(-1_204_000_000, LONG), dollars(1_204_000_000), dollars(-40_000, TIGHT), dollars(9_500, TIGHT)]).toEqual(['$9,999,500', '$12.35M', '-$1.204B', '$1,204,000,000', '-$40K', '$9,500']);
});

test('the record replaces the match in progress and adds up finished ones', () => {
  let w = counted(null, 'a', 500);
  w = counted(w, 'a', -200);
  expect([totalOf(w), w.matches, standing(w)]).toEqual([-200, 1, 'You’re down $200']);
  w = counted(w, 'b', 1000);
  expect([totalOf(w), w.matches, standing(w)]).toEqual([800, 2, 'You’re up $800']);
  expect(standing(counted(w, 'b', 200))).toBe('You’re even');
});

test('a solo match is counted from its finished hands, once each, and only when it is for money', () => {
  const play = (money: number) => {
    const g = Game.create({ variant: 'hk', opts: { money, length: 'east', stakes: 20 } }, 'purse'), rng = new Rng('purse');
    const seen: number[] = [];
    g.start();
    while (!g.over) {
      const d = g.decisions()[0]!;
      g.act(d.seat, decide(projectView(g, d.seat), PERSONAS[d.seat]!, () => rng.next()));
      countWinnings(g);
      const now = winnings.value?.now;
      if (now !== undefined && now !== seen.at(-1)) seen.push(now);
    }
    return { g, seen };
  };
  setWinnings(null);
  expect(play(0).seen).toEqual([]);
  const { g, seen } = play(1_000_000);
  const won = (g.state.points[0]! - 2000) * 500;
  expect(won).not.toBe(0);
  expect(seen.length).toBeLessThanOrEqual(g.state.handsPlayed);
  expect(winnings.value).toEqual({ before: 0, match: 'purse', now: won, matches: 1 });
  // a save that is played back reports the same match again
  countWinnings(Game.replay(g.state.config, 'purse', g.log));
  expect(totalOf(winnings.value!)).toBe(won);
  setWinnings(null);
});
