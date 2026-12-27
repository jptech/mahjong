/** Which hands are laid open when a hand ends, and how big a win each ruleset says it is. */
import { describe, expect, test } from 'bun:test';
import { Game, isJoker, scoreHand, sortTiles, VARIANT_LIST } from '../src/index.ts';
import type { VariantId } from '../src/index.ts';

/** Win whenever possible, else throw the drawn tile. */
function playHand(variant: VariantId, seed: string): Game {
  const g = Game.create({ variant, opts: {} }, seed);
  g.start();
  while (g.state.hand!.phase.t !== 'handEnd') {
    const { seat, options: o } = g.decisions()[0]!;
    const p = g.state.hand!.players[seat]!;
    if (o.kind === 'claim') g.act(seat, { type: o.ron ? 'ron' : 'pass' });
    else if (o.kind === 'turn') g.act(seat, o.tsumo ? { type: 'tsumo' } : { type: 'discard', tile: p.drawn !== null && o.discard.includes(p.drawn) ? p.drawn : o.discard[0]! });
    else if (o.kind === 'dingque') g.act(seat, { type: 'dingque', suit: o.suggested });
    else if (o.kind === 'exchange') {
      if (o.charleston) {
        const buttons = o.charleston.stage === 'vote' || o.charleston.stage === 'offer';
        g.act(seat, buttons ? { type: 'exchange', count: 0, tiles: [] } : { type: 'exchange', tiles: p.hand.filter(t => !isJoker(t)).slice(0, o.count) });
        continue;
      }
      const suit = [0, 1, 2].map((q) => p.hand.filter((t) => Math.floor((t >> 2) / 9) === q)).find((x) => x.length >= 3)!;
      g.act(seat, { type: 'exchange', tiles: suit.slice(0, 3) as [number, number, number] });
    }
  }
  return g;
}

describe('hands laid open at the end', () => {
  test('every winner is shown, in order, without the winning tile; so is everyone a draw shows', () => {
    let won = 0;
    for (const { id: variant } of VARIANT_LIST) {
      for (let i = 0; i < 60; i++) {
        const r = playHand(variant, `reveal-${i}`).state.lastResult!;
        for (const x of r.revealed) expect(x.tiles).toEqual(sortTiles(x.tiles.slice()));
        expect(new Set(r.revealed.map((x) => x.seat)).size).toBe(r.revealed.length);
        for (const w of r.wins) {
          won++;
          const shown = r.revealed.find((x) => x.seat === w.seat)!;
          expect(shown.tiles).toEqual(sortTiles(w.hand.filter((t) => t !== w.tile)));
        }
      }
    }
    expect(won).toBeGreaterThan(0);
  });
});

describe('how big a win is', () => {
  const grade = (s: Parameters<typeof scoreHand>[0]) => scoreHand(s)!.grade;
  test('riichi: from an everyday hand to a yakuman', () => {
    expect(grade({ variant: 'riichi', hand: '234m567p34588s67s', win: '5s', riichi: true })).toBe(0);
    expect(grade({ variant: 'riichi', hand: '1122123456789m', win: '2m', tsumo: true })).toBeGreaterThanOrEqual(2);
    expect(grade({ variant: 'riichi', hand: '19m19p19s1234567z', win: '1z' })).toBe(3);
  });
  test('the Chinese rulesets reserve the top for limit hands', () => {
    expect(grade({ variant: 'hk', hand: '123m456p789s1122z', win: '2z', tsumo: true, seatWind: 0 })).toBe(0);
    expect(grade({ variant: 'hk', hand: '19m19p19s1234567z', win: '1z' })).toBe(3);
    expect(grade({ variant: 'sichuan', hand: '123m456m789p2255s', win: '2s' })).toBe(0);
  });
});
