/**
 * The split of a winning hand that the result sheet shows (`WinEvaluation.groups`): it must be
 * the split that was scored, use exactly the concealed tiles, and mark where the winning tile went.
 */
import { describe, expect, test } from 'bun:test';
import { kindOf, parseTiles, scoreHand } from '../src/index.ts';
import type { HandSpec } from '../src/testing.ts';
import type { VariantId } from '../src/index.ts';

const kinds = (s: string) => parseTiles(s).map(kindOf);
const groupsOf = (spec: HandSpec) => scoreHand(spec)?.groups;

describe('the scored split of a winning hand', () => {
  test('three identical runs that score better as three pungs are shown as pungs', () => {
    // self-drawn and closed: three concealed pungs (2 han) beats pure double chow (1 han)
    const ev = scoreHand({ hand: '111222333m45p77s', win: '6p', tsumo: true })!;
    expect(ev.items.some((i) => i.key === 'sanankou')).toBe(true);
    expect(ev.groups!.map((g) => g.kinds)).toEqual([kinds('111m'), kinds('222m'), kinds('333m'), kinds('456p'), kinds('77s')]);
    expect(ev.groups!.filter((g) => g.win).map((g) => g.kinds)).toEqual([kinds('456p')]);
  });

  test('the same tiles won on a discard into the runs are shown as runs when that scores more', () => {
    // ron on 1m: as pungs the 1m set is open (two concealed pungs, no yaku); as runs it is
    // pure double chow, so the runs are what was scored
    const ev = scoreHand({ hand: '11222333m456p77s', win: '1m' })!;
    expect(ev.valid).toBe(true);
    expect(ev.groups!.filter((g) => g.kinds[0] !== g.kinds[1]).length).toBeGreaterThanOrEqual(3);
  });

  test('a pair wait marks the pair', () => {
    const g = groupsOf({ hand: '123m456p789s222z5m', win: '5m' })!;
    expect(g[g.length - 1]).toEqual({ kinds: kinds('55m'), win: true });
    expect(g.filter((x) => x.win).length).toBe(1);
  });

  test('called sets are left out: only concealed tiles are split', () => {
    const g = groupsOf({ hand: '234m55p67s', win: '8s', melds: ['pon:777z', 'chi:345p'] });
    if (!g) throw new Error('no groups');
    expect(g.map((x) => x.kinds)).toEqual([kinds('234m'), kinds('678s'), kinds('55p')]);
    expect(g.filter((x) => x.win).map((x) => x.kinds)).toEqual([kinds('678s')]);
  });

  test('seven pairs are seven pairs, with the winning pair marked once', () => {
    const g = groupsOf({ hand: '1199m2288p3377s5z', win: '5z' })!;
    expect(g.length).toBe(7);
    expect(g.every((x) => x.kinds.length === 2 && x.kinds[0] === x.kinds[1])).toBe(true);
    expect(g.filter((x) => x.win).map((x) => x.kinds)).toEqual([kinds('55z')]);
  });

  test('thirteen orphans has no split', () => {
    const ev = scoreHand({ hand: '19m19p19s1234567z', win: '1m' })!;
    expect(ev.valid).toBe(true);
    expect(ev.groups).toBeUndefined();
  });

  const cases: [VariantId, HandSpec][] = [
    ['riichi', { hand: '234m456p678s2255z', win: '5z', riichi: true }],
    ['hk', { hand: '111m999m123p5577z', win: '7z', tsumo: true }],
    ['sichuan', { hand: '111222m345p6688p', win: '8p', missingSuit: 2 }],
    ['shanghai', { hand: '111m444m777p2299p', win: '9p', tsumo: true }],
  ];
  for (const [variant, spec] of cases) {
    test(`${variant}: the groups use exactly the concealed tiles and mark one group`, () => {
      const ev = scoreHand({ ...spec, variant })!;
      const all = ev.groups!.flatMap((g) => g.kinds).sort((a, b) => a - b);
      expect(all).toEqual(kinds(spec.hand + spec.win).sort((a, b) => a - b));
      const win = ev.groups!.filter((g) => g.win);
      expect(win.length).toBe(1);
      expect(win[0]!.kinds).toContain(kinds(spec.win)[0]!);
    });
  }
});
