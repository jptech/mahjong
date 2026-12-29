/** The competition coach and house players must judge the same visible hand as the scorer. */
import { expect, test } from 'bun:test';
import { Game, kindOf, parseKinds, projectView, readyDrawCount, stackWall } from '@mahjong/engine';
import { explain, handProgress, persona } from '@mahjong/ai';
import { advise } from '../src/tutorial/coach.ts';
import { discardHint, handStatus, waitLabel, waysNote } from '../src/state/hints.ts';
import { MCR } from '../src/rules/mcr.ts';

const config = { variant: 'mcr', opts: {} } as const;

function deal(hand: string, draws: string, tail?: string) {
  const wall = stackWall(config, { hands: [hand], draws, tail });
  const game = Game.create(config, 'mcr coach', { walls: [wall] });
  game.start();
  return projectView(game, 0);
}

test('the competition chart covers all fan and separates the two last tile awards', () => {
  const rows = MCR.scoring.flatMap(g => g.items);
  expect(new Set(rows.map(i => i.name)).size).toBe(81);
  expect(rows.filter(i => i.example)).toHaveLength(66);
  expect(rows.find(i => i.name === 'Last Tile')?.value).toBe('4');
  expect(rows.find(i => i.name === 'Last Tile Draw')?.value).toBe('8');
});

test('an apparent eight with one flower is refused and the coach explains a qualifying wait', () => {
  const view = deal('123456m123p24s55z', '1f', '3s');
  expect(view.options?.kind === 'turn' && view.options.tsumo).toBe(false);
  const tip = advise(view, String)!;
  expect(kindOf(tip.tile!)).toBe(parseKinds('4s')[0]!);
  expect(tip.say).toContain('11 fan before flowers');
  expect(tip.say).toContain('Mixed Triple Chow');
  const waits = discardHint(view, tip.tile!)!.waits;
  expect(waits).toMatchObject([
    { kind: parseKinds('1s')[0]!, ron: true, tsumo: true },
    { kind: parseKinds('4s')[0]!, ron: false, tsumo: false },
  ]);
});

function afterChow(hand: string, tile: string) {
  const wall = stackWall(config, { hands: [hand], draws: tile }, { dealer: 3 });
  const game = Game.create(config, 'mcr coach', { walls: [wall], firstDealer: 3 });
  game.start();
  game.act(3, { type: 'discard', tile: projectView(game, 3).drawn! });
  const claim = projectView(game, 0).options;
  if (claim?.kind !== 'claim' || !claim.chi[0]) throw new Error('Expected a chow');
  game.act(0, { type: 'chi', tiles: claim.chi[0] });
  return game;
}

test('Chicken Hand waits qualify on a discard but an ordinary self-draw earns only one fan', () => {
  const game = afterChow('456p678s44z34m78m5z', '9m');
  const view = projectView(game, 0);
  const tip = advise(view, String)!;
  const hint = discardHint(view, tip.tile!)!;
  expect(hint.ways).toBe('discard');
  expect(hint.waits.map(w => w.kind)).toEqual(parseKinds('25m'));
  expect(hint.waits.map(w => waitLabel(hint, w))).toEqual(['4 unseen · discard', '4 unseen · discard']);
  expect(waysNote(hint)).toContain('another player’s discard');
  expect(tip.say).toContain(waysNote(hint)!);
  expect(tip.say).toContain('Chicken Hand');
  game.act(0, { type: 'discard', tile: tip.tile! });
  expect(handStatus(projectView(game, 0))?.note).toBe(waysNote(hint));
});

test('only the Chicken Hand wait is marked discard-only alongside a Mixed Straight wait', () => {
  const view = projectView(afterChow('23445m123p78s44z5z', '9s'), 0);
  const tip = advise(view, String)!;
  const hint = discardHint(view, tip.tile!)!;
  expect(hint.ways).toBe('some');
  expect(hint.waits.map(w => w.kind)).toEqual(parseKinds('36m'));
  expect(hint.waits.map(w => waitLabel(hint, w))).toEqual(['3 unseen · discard', '4 unseen']);
  expect(waysNote(hint)).toContain('marked “discard”');
  expect(tip.say).toContain('[3m] only from a discard');
});

test('throwing back a third copy can get a short hand ready on Last Tile', () => {
  const wall = stackWall(config, { hands: ['123m123p456m35s55z'], draws: '4z44s7z6z123p4s4s' });
  const g = Game.create(config, 'third copy', { walls: [wall] });
  g.start();
  const four = parseKinds('4s')[0]!;
  for (let i = 0; i < 10; i++) {
    const seat = i % 4;
    const v = projectView(g, seat);
    if (i === 4) {
      // Isolate the two unseen copies of 4 Bamboo from all other improvements.
      const unseen = Array<number>(34).fill(0);
      unseen[four] = 2;
      expect(readyDrawCount(v, v.hand, unseen, { melds: [], discarding: v.drawn! })).toBe(2);
    }
    if (i === 8) {
      expect(v.options).toMatchObject({ tsumo: false });
      expect(handStatus(v)?.hint.waits).toEqual([{ kind: four, left: 1, ron: true, tsumo: true }]);
      expect(handStatus(v)?.hint).toEqual(discardHint(v, v.drawn!)!);
      expect(handProgress(v, v.hand)).toEqual({ shanten: 0, improving: 1 });
    }
    g.act(seat, { type: 'discard', tile: v.drawn! });
    for (const d of g.decisions()) if (d.options.kind === 'claim') {
      g.act(d.seat, { type: i === 9 && d.seat === 0 ? 'ron' : 'pass' });
    }
  }
  expect(g.hand.wins[0]!.evaluation.items.map(i => i.key)).toContain('last_copy');
});

test('the bot protects the knitted numbers and the ready card counts the live knitted waits', () => {
  const near = deal('147m258p369s55z14z', '2m');
  const plan = explain(near, persona('owl'), () => 0.5);
  expect(plan.plan).toMatchObject({ shape: 'knitted', shanten: 1 });
  expect(plan.action).toEqual({ type: 'discard', tile: near.drawn! });
  expect(advise(near, String)?.say).toContain('knitted hand');
  const ready = deal('147m258p36s12345z', '2m');
  expect(handProgress(ready, ready.hand)).toEqual({ shanten: 0, improving: 12 });
  const legal = discardHint(ready, ready.drawn!)!.waits.filter(w => w.ron && w.tsumo);
  expect(legal.map(w => w.kind)).toEqual(parseKinds('9s67z'));
  expect(advise(ready, String)?.say).toContain('24 fan before flowers');
});
