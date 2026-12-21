/** Prepared walls: stackWall deals exactly what it is asked to, and Game honours preset walls. */
import { describe, expect, test } from 'bun:test';
import { Game, isValidWall, kindOf, parseKinds, stackWall, type RulesetConfig, type Seat } from '../src/index.ts';

const kinds = (ids: readonly number[]) => ids.map(kindOf).sort((a, b) => a - b);
const want = (s: string) => parseKinds(s).sort((a, b) => a - b);

describe('stackWall', () => {
  const cases = {
    riichi: { hands: ['123m456p789s1122z', null, '19m19p19s1234567z', null], draw: '7z' },
    hk: { hands: ['123m456p789s1122z', '234m', null, '5556667778889m'].map((h) => (h === '234m' ? null : h)), draw: '7z' },
    sichuan: { hands: ['1112345678999m', '1112345678999p', '1112345678999s', null], draw: '5m' },
    shanghai: { hands: [null, '123m456p789s1122z', null, null], draw: '7z' },
  } as const;

  for (const [variant, c] of Object.entries(cases) as [keyof typeof cases, (typeof cases)[keyof typeof cases]][]) {
    test(`${variant}: deals the requested hands and the dealer's first draw`, () => {
      const config: RulesetConfig = { variant, opts: {} };
      for (const dealer of [0, 1, 2, 3] as Seat[]) {
        const wall = stackWall(config, { hands: c.hands as (string | null)[], draws: c.draw }, { dealer, seed: `x${dealer}` });
        const rules = Game.create(config, 's').rules;
        expect(isValidWall(wall, rules.honors, rules.bonusTiles)).toBe(true);
        const g = Game.create(config, 'seed', { walls: [wall], firstDealer: dealer });
        g.start();
        const h = g.state.hand!;
        if (variant === 'sichuan') expect(kindOf(h.wall[52]!)).toBe(parseKinds(c.draw)[0]!);
        c.hands.forEach((spec, seat) => {
          if (!spec) return;
          const held = h.players[seat]!.hand;
          expect(kinds(held.slice(0, 13))).toEqual(want(spec));
          // Sichuan draws after the exchange; elsewhere the dealer already holds its 14th tile.
          if (seat === dealer && variant !== 'sichuan') expect(kindOf(held[13]!)).toBe(parseKinds(c.draw)[0]!);
        });
      }
    });
  }

  test('walls travel with the state; hands without one are shuffled', () => {
    const config: RulesetConfig = { variant: 'hk', opts: {} };
    const w0 = stackWall(config, { hands: ['111222333m4445p'] });
    expect(w0.length).toBe(144);
    const g = Game.create(config, 'seed', { walls: [w0] });
    expect(Game.restore(g.state).state.walls?.[0]).toEqual(w0);
    g.start();
    expect(kinds(g.state.hand!.players[0]!.hand.slice(0, 13))).toEqual(want('111222333m4445p'));
  });

  test('tail, dora and ura positions', () => {
    const config: RulesetConfig = { variant: 'riichi', opts: {} };
    const wall = stackWall(config, { hands: ['1112345678999m'], tail: '7z', dora: '3p', ura: '4p' });
    const n = wall.length;
    expect(kindOf(wall[n - 6]!)).toBe(parseKinds('3p')[0]!);
    expect(kindOf(wall[n - 5]!)).toBe(parseKinds('4p')[0]!);
    expect(kindOf(wall[n - 2]!)).toBe(parseKinds('7z')[0]!);
  });

  test('partial hands get filler; stray bonus tiles sit far from both ends', () => {
    const config: RulesetConfig = { variant: 'hk', opts: {} };
    const wall = stackWall(config, { hands: ['123m'], draws: '5z' }, { seed: 'p' });
    const g = Game.create(config, 'seed', { walls: [wall] });
    g.start();
    expect(kinds(g.state.hand!.players[0]!.hand.slice(0, 3))).toEqual(want('123m'));
    const n = wall.length;
    wall.forEach((id, pos) => {
      if (id >= 136) expect(pos >= 52 + 30 && pos < n - 16).toBe(true);
    });
  });

  test('rejects impossible requests', () => {
    expect(() => stackWall({ variant: 'sichuan', opts: {} }, { hands: ['1234567z123456m'] })).toThrow();
    expect(() => stackWall({ variant: 'hk', opts: {} }, { hands: ['11112222333344m'] })).toThrow();
    expect(() => stackWall({ variant: 'hk', opts: {} }, { hands: ['11111m22223333p'] })).toThrow();
    expect(() => Game.create({ variant: 'hk', opts: {} }, 's', { walls: [[1, 2, 3]] })).toThrow();
  });
});
