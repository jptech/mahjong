/** Compare the coach, opponents and last-discard tip with the actual draw settlement. */
import { expect, test } from 'bun:test';
import { drawOutlook, Game, isJoker, projectView, stackWall, type RulesetConfig } from '@mahjong/engine';
import { decide, persona } from '@mahjong/ai';
import { discardHint, finalDiscardNote, handStatus } from '../src/state/hints.ts';
import { advise } from '../src/tutorial/coach.ts';

function lastTurn(config: RulesetConfig, seat: number, hand: string, seed: string) {
  const hands = Array<string | null>(seat).fill(null).concat(hand);
  const wall = stackWall(config, { hands }, { seed });
  const g = Game.create(config, seed, { walls: [wall] });
  g.start();
  while (g.remainingLive()) {
    const { seat, options } = g.decisions()[0]!;
    if (options.kind === 'dingque') g.act(seat, { type: 'dingque', suit: 2 });
    else if (options.kind === 'claim') g.act(seat, { type: 'pass' });
    else if (options.kind === 'turn') {
      const drawn = g.hand.players[seat]!.drawn!;
      g.act(seat, { type: 'discard', tile: options.discard.includes(drawn) ? drawn : options.discard[0]! });
    } else throw new Error('Unexpected decision');
  }
  const view = projectView(g, seat);
  expect(view.options).toMatchObject({ kind: 'turn', tsumo: false });
  const tip = advise(view, String)!;
  const tile = tip.tile!;
  expect(decide(view, persona('owl'), () => 0.5)).toEqual({ type: 'discard', tile });
  expect(discardHint(view, tile)).toBeNull();
  expect(handStatus(view)).toBeNull();
  expect(tip.say).not.toMatch(/waiting on|one draw|Win on/);
  g.act(seat, { type: 'discard', tile });
  for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
  expect(g.state.lastResult?.kind).toBe('exhaustive');
  return { view, tip, tile, result: g.state.lastResult! };
}

for (const [variant, seat] of [['riichi', 1], ['sanma', 2], ['sichuan', 3]] as const) {
  test(`${variant} keeps a ready hand through the last discard`, () => {
    const hand = variant === 'sichuan' ? '111m456p789p99m23p' : '111m456p789s99m23s';
    const opts: RulesetConfig['opts'] = variant === 'sichuan' ? { exchangeThree: false } : {};
    const { view, tip, tile, result } = lastTurn({ variant, opts }, seat, hand, variant + '0');
    expect(drawOutlook(view, tile)?.ready).toBe(true);
    expect(result.tenpai).toContain(seat);
    expect(tip.say).toContain(finalDiscardNote(view, tile)!);
    if (variant === 'sichuan') {
      expect(tip.say).toContain('10 points');
      expect(result.transfers).toContainEqual(expect.objectContaining({ to: seat, amount: 10, reason: 'not ready' }));
    }
  });
}

test('Guangdong ends on a discard without offering an ordinary discard win', () => {
  const { tip } = lastTurn({ variant: 'guangdong', opts: {} }, 3, '111m456p789p99m23p', 'push down');
  expect(tip.say).toContain('Nobody can win on a discard');
});

test('a joker is a safe last discard on the Garden card', () => {
  const { tile, tip } = lastTurn({ variant: 'american', opts: { charleston: false } }, 3, '123m5678p369s125z', 'american31');
  expect(isJoker(tile)).toBeTrue();
  expect(tip.say).toContain('Nobody can claim a joker');
});

test('Nagashi Mangan needs an unclaimed row of terminals and honors right through the final discard', () => {
  const config = { variant: 'riichi', opts: {} } as const;
  const wall = stackWall(config, { hands: ['234567m345p456s1z'], draws: '2p' });
  const g = Game.create(config, 'nagashi', { walls: [wall] });
  g.start();
  const view = projectView(g, 0);
  const east = view.hand.find(t => t >= 108)!;
  expect(drawOutlook(view, east)).toBeNull();
  view.wall.remaining = 0;
  expect(drawOutlook(view, east)?.nagashi).toBe(true);
  expect(drawOutlook(view, view.drawn!)?.nagashi).toBe(false);
  expect(advise(view, String)?.say).toContain('Nagashi Mangan');
  view.players[0]!.discards.push({ tile: 0, claimed: true, seq: 0, riichi: false, tsumogiri: false });
  expect(drawOutlook(view, east)?.nagashi).toBe(false);
});
