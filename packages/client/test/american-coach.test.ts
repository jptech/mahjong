/** Card coaching from visible tiles, including passes, real waits and payout arithmetic. */
import { expect, test } from 'bun:test';
import {
  americanPlan, Game, isJoker, kindOf, projectView, stackWall,
  type RulesetConfig, type WallSpec,
} from '@mahjong/engine';
import { americanMove, decide, handProgress, persona, seenCounts } from '@mahjong/ai';
import { americanAdvice } from '../src/tutorial/american.ts';

function deal(spec: WallSpec, charleston = false, seed = 'rack') {
  const config: RulesetConfig = { variant: 'american', opts: { charleston } };
  const g = Game.create(config, seed, { walls: [stackWall(config, spec, { seed })] });
  g.start();
  return g;
}

test('different hidden tiles give identical card advice and decisions', () => {
  const answers = ['rack-a', 'rack-b', 'rack-c', 'rack-d'].map((seed) => {
    const game = deal({ hands: ['333m333p333s11z12f'], draws: '9p' }, false, seed);
    const view = projectView(game, 0);
    const advice = americanAdvice(view);
    expect(advice.tile).toBe(view.drawn!);
    expect(advice.say).toContain('Three bridges');
    expect(advice.say).toContain('self-drawn joker');
    expect(advice.say).toContain('[3m]');
    expect(seenCounts(view).unseen[34]).toBe(6);
    expect(handProgress(view, view.hand)).toEqual({ shanten: 0, improving: 11 });
    const action = decide(view, persona('owl'));
    expect(action).toEqual({ type: 'discard', tile: view.drawn! });
    return JSON.stringify({ advice, action, plan: americanPlan(view, [...view.hand, view.drawn!]) });
  });
  expect(new Set(answers).size).toBe(1);
});

test('the Rainbow sextet needs jokers once all four naturals are accounted for', () => {
  const game = deal({ hands: ['3333m444p555s12f7z'], draws: '9s' });
  const v = projectView(game, 0);
  expect(americanPlan(v, [...v.hand, v.drawn!])).toMatchObject({ name: 'Rainbow', neededJokers: 2 });
  const tip = americanAdvice(v);
  expect(tip.say).toContain('2 more jokers');
  expect(tip.say).not.toContain('[3m]');
  const one = deal({ hands: ['3333m444p555s12f1j'], draws: '9s' });
  const next = projectView(one, 0);
  expect(americanPlan(next, [...next.hand, next.drawn!])?.neededJokers).toBe(1);
  expect(americanAdvice(next).say).toContain('Win on a self-drawn joker');
});

test('pair and flower waits never advertise a joker, even with hidden jokers available', () => {
  const game = deal({ hands: ['333m333p3333s11z3y'], draws: '9p' });
  const view = projectView(game, 0);
  const advice = americanAdvice(view);
  expect(advice.say).toContain('Win on any flower.');
  expect(advice.say).not.toContain('joker');
  expect(handProgress(view, view.hand)).toEqual({ shanten: 0, improving: 7 });
});

test('the coach identifies self-draw, discard and jokerless payments from the actual card score', () => {
  for (const draw of ['3s', '1j']) {
    const game = deal({ hands: ['333m333p333s11z12f'], draws: draw });
    const view = projectView(game, 0);
    const advice = americanAdvice(view);
    expect(advice.action).toBe('tsumo');
    expect(advice.say).toContain('Three bridges');
    game.act(0, americanMove(view));
    expect(advice.say).toContain('collect ' + game.state.lastResult!.deltas[0]! + ' points');
  }
  const game = deal({ hands: [null, '1112223334445z'], draws: '5z' });
  game.act(0, { type: 'discard', tile: game.hand.players[0]!.drawn! });
  const view = projectView(game, 1);
  expect(americanMove(view)).toEqual({ type: 'ron' });
  expect(americanAdvice(view).say).toContain('Gale and collect 280 points');
});

test('the house uses the same choices as its coach through both Charlestons and real play', () => {
  const kinds = new Set<string>();
  for (let i = 0; i < 4; i++) {
    const game = Game.create({ variant: 'american', opts: { hands: 1 } }, String(i));
    game.start();
    while (!game.over && game.log.length < 500) {
      const { seat } = game.decisions()[0]!;
      const view = projectView(game, seat);
      const action = decide(view, persona('owl'));
      const advice = americanAdvice(view);
      kinds.add(action.type);
      if (action.type === 'discard') expect(advice.tile).toBe(action.tile);
      else if (action.type === 'exchange') {
        if (action.count !== undefined) expect(advice.count).toBe(action.count);
        else expect(advice.exchange).toEqual(action.tiles);
        expect(action.tiles.some(isJoker)).toBeFalse();
      } else if (action.type === 'expose') {
        expect(advice.callTiles).toEqual(action.tiles);
        expect(action.tiles.every((t) => isJoker(t) || kindOf(t) === kindOf(view.claimTile!) || t >= 136 && view.claimTile! >= 136)).toBeTrue();
      } else if (action.type === 'redeem') expect(advice.callTiles).toEqual([action.tile, action.joker]);
      else expect(advice.action).toBe(action.type);
      game.act(seat, action);
    }
    expect(game.over).toBeTrue();
  }
  for (const k of ['exchange', 'discard', 'pass', 'redeem', 'expose', 'continue']) expect(kinds).toContain(k);
});
