/** North can be a bonus, a pair, a winning draw or a winning claim. Keep the helpers in sync. */
import { expect, test } from 'bun:test';
import { decide, persona, seenCounts } from '@mahjong/ai';
import { Game, kindOf, NORTH, parseKinds, projectView, stackWall, type WallSpec } from '@mahjong/engine';
import { autoMove, NO_AUTOS } from '../src/state/auto.ts';
import { discardHint } from '../src/state/hints.ts';
import { advise } from '../src/tutorial/coach.ts';

function deal(spec: WallSpec) {
  const config = { variant: 'sanma', opts: {} } as const;
  const g = Game.create(config, 'advice', { walls: [stackWall(config, spec)] });
  g.start();
  return g;
}

const nameOf = (seat: number) => ['East', 'South', 'West'][seat]!;

for (const variant of ['riichi', 'sanma'] as const) {
  test(`${variant} keeps all nine True Nine Gates waits instead of declaring on a cheaper hand`, () => {
    const config = { variant, opts: {} };
    const wall = stackWall(config, { hands: ['1112345678999p'], draws: '7z', dora: '1s' });
    const g = Game.create(config, 'nine gates', { walls: [wall] });
    g.start();
    const view = projectView(g, 0);
    const discard = view.drawn!;
    expect(view.options?.kind === 'turn' && view.options.riichi.length).toBeGreaterThan(1);
    expect(decide(view, persona('owl'), () => 0.5)).toEqual({ type: 'discard', tile: discard });
    const tip = advise(view, nameOf)!;
    expect(tip.tile).toBe(discard);
    expect(tip.action).toBeUndefined();
    expect(discardHint(view, discard)?.waits.map(w => w.kind)).toEqual(parseKinds('123456789p'));
    expect(tip.say).toContain('23 unseen');
  });
}

test('Kita must not split a Little Four Winds wait, even when North is the draw', () => {
  for (const [hand, draws] of [['1112223334z123s', '5p'], ['111222333z123s5p', '4z']] as const) {
    const g = deal({ hands: [hand], draws: draws + '4z' });
    const v = projectView(g, 0);
    const five = [...v.hand, v.drawn!].find(t => kindOf(t) === parseKinds('5p')[0])!;
    const move = decide(v, persona('owl'), () => 0.5);
    expect(move).toEqual({ type: 'discard', tile: five });
    expect(advise(v, nameOf)).toMatchObject({ tile: five });
    expect(discardHint(v, five)?.waits).toEqual([{ kind: NORTH, ron: true, tsumo: true, left: 3 }]);
    g.act(0, move);
    for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
    g.act(1, { type: 'discard', tile: g.hand.players[1]!.drawn! });
    g.act(0, { type: 'ron' });
    for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
    expect(g.hand.wins[0]!.evaluation.items.map(i => i.key)).toContain('shousuushii');
  }
});

test('Kita leaves a normal Riichi opportunity. The coach, counts and tile tips agree.', () => {
  const g = deal({ hands: ['123456p34578s99m'], draws: '4z', tail: '7z', dora: '3z' });
  const before = projectView(g, 0);
  expect(autoMove(before, { ...NO_AUTOS, discard: true })).toBeNull();
  expect(advise(before, nameOf)).toMatchObject({ action: 'kita', callTiles: [before.drawn] });
  const move = decide(before, persona('owl'), () => 0.5);
  expect(move).toEqual({ type: 'kita', tile: before.drawn! });
  g.act(0, move);
  const after = projectView(g, 0);
  const { unseen } = seenCounts(after);
  expect(unseen[NORTH]).toBe(3);
  expect(unseen.slice(1, 8)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  const advice = advise(after, nameOf)!;
  expect(advice).toMatchObject({ action: 'riichi', tile: after.drawn });
  expect(advice.say).not.toContain('Double Riichi');
  const tip = discardHint(after, after.drawn!, { riichi: true })!;
  expect(tip.doubleRiichi).toBeFalsy();
  expect(tip.waits.map((w) => w.kind)).toEqual(parseKinds('69s'));
  expect(tip.waits.reduce((sum, w) => sum + w.left, 0)).toBe(8);
});

test('the coach keeps a useful North pair and prioritizes a win over extraction', () => {
  const pair = projectView(deal({ hands: ['123456p34578s44z'], draws: '7z', dora: '3z' }), 0);
  expect(advise(pair, nameOf)).toMatchObject({ action: 'riichi', tile: pair.drawn });
  expect(discardHint(pair, pair.drawn!, { riichi: true })?.doubleRiichi).toBe(true);
  const orphans = projectView(deal({ hands: ['19m19p19s1235677z'], draws: '4z' }), 0);
  expect(orphans.options).toMatchObject({ tsumo: true, kita: [orphans.drawn] });
  expect(advise(orphans, nameOf)?.action).toBe('tsumo');
  expect(autoMove(orphans, { ...NO_AUTOS, win: true })).toEqual({ type: 'tsumo' });
});

test('an opponent’s Kita can be won by Ron. No-calls must leave a winning decision open.', () => {
  const g = deal({ hands: [null, '1122p3344s55664z'], draws: '4z' });
  g.act(0, { type: 'kita', tile: projectView(g, 0).drawn! });
  const claim = projectView(g, 1);
  expect(advise(claim, nameOf)?.action).toBe('ron');
  expect(autoMove(claim, { ...NO_AUTOS, pass: true })).toBeNull();
  expect(autoMove(claim, { ...NO_AUTOS, win: true })).toEqual({ type: 'ron' });
});
