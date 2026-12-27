/** The automatic-play switches: they take wins, never pass one by, and stay within the options offered. */
import { describe, expect, test } from 'bun:test';
import { decide, persona } from '@mahjong/ai';
import { Game, projectView, Rng, VARIANT_LIST, type Options, type PlayerView, type Seat } from '@mahjong/engine';
import { autoMove, NO_AUTOS } from '../src/state/auto.ts';

function base(): PlayerView {
  const g = Game.create({ variant: 'riichi', opts: {} }, 'auto');
  g.start();
  return projectView(g, g.decisions()[0]!.seat);
}
const view = base();
const drawn = view.drawn!;
const ALL = { win: true, pass: true, discard: true };
const withOptions = (options: Options, patch: Partial<PlayerView> = {}): PlayerView => ({ ...view, options, ...patch });
const claim = (ron: boolean): Options => ({ kind: 'claim', tile: 5, from: 1, source: 'discard', ron, pon: [[4, 6]], minkan: false, chi: [] });
const turn = (o: object = {}): Options => ({ kind: 'turn', discard: [...view.hand, drawn], riichi: [], tsumo: false, ankan: [], kakan: [], kyuushu: false, ...o });
const inRiichi = (v: PlayerView): PlayerView => ({
  ...v,
  players: v.players.map((p) => (p.seat === v.seat ? { ...p, riichi: { discardIndex: 0, double: false, accepted: true } } : p)),
});

describe('automatic play', () => {
  test('with nothing on, every decision is the player’s', () => {
    expect(autoMove(withOptions(claim(false)), NO_AUTOS)).toBeNull();
    expect(autoMove(withOptions(claim(true)), NO_AUTOS)).toBeNull();
    expect(autoMove(withOptions(turn()), NO_AUTOS)).toBeNull();
  });

  test('a North extraction or joker trade remains a choice even on auto-discard', () => {
    const kita = turn({ kita: [drawn], discard: [drawn] });
    expect(autoMove(inRiichi(withOptions(kita)), NO_AUTOS)).toBeNull();
    expect(autoMove(withOptions(kita), ALL)).toBeNull();
    expect(autoMove(withOptions(turn({ redeem: [{ tile: drawn, joker: 144 }] })), ALL)).toBeNull();
  });

  test('auto-win takes a win on a discard and by self-draw', () => {
    const on = { ...NO_AUTOS, win: true };
    expect(autoMove(withOptions(claim(true)), on)).toEqual({ type: 'ron' });
    expect(autoMove(withOptions(turn({ tsumo: true })), on)).toEqual({ type: 'tsumo' });
    expect(autoMove(withOptions(claim(false)), on)).toBeNull();
  });

  test('no calls and auto-discard never wave a win by', () => {
    const on = { win: false, pass: true, discard: true };
    expect(autoMove(withOptions(claim(false)), on)).toEqual({ type: 'pass' });
    expect(autoMove(withOptions(claim(true)), on)).toBeNull();
    expect(autoMove(withOptions(turn({ tsumo: true })), on)).toBeNull();
    expect(autoMove(withOptions(turn()), on)).toEqual({ type: 'discard', tile: drawn });
  });

  test('auto-discard leaves a drawn tile that may not be thrown, and the discard after a call, to the player', () => {
    const on = { ...NO_AUTOS, discard: true };
    expect(autoMove(withOptions(turn({ discard: view.hand.slice(0, 2) })), on)).toBeNull();
    expect(autoMove(withOptions(turn(), { drawn: null }), on)).toBeNull();
  });

  test('after riichi the forced discard is made, but a concealed kan is asked about', () => {
    expect(autoMove(inRiichi(withOptions(turn({ discard: [drawn] }))), NO_AUTOS)).toEqual({ type: 'discard', tile: drawn });
    expect(autoMove(inRiichi(withOptions(turn({ discard: [drawn], ankan: [3] }))), NO_AUTOS)).toBeNull();
    expect(autoMove(inRiichi(withOptions(turn({ discard: [drawn], tsumo: true }))), NO_AUTOS)).toBeNull();
  });

  for (const { id: variant } of VARIANT_LIST) {
    test(`${variant}: every automatic move is legal through four real hands`, () => {
      const g = Game.create({ variant, opts: {} }, `auto-${variant}`);
      g.start();
      const rng = new Rng('auto');
      let moves = 0;
      while (!g.state.over && g.state.handsPlayed < 4) {
        const d = g.decisions()[0]!;
        const v = projectView(g, d.seat);
        // seat 0 lets the switches play; act() throws on anything the engine did not offer
        const auto = d.seat === (0 as Seat) ? autoMove(v, ALL) : null;
        if (auto) moves++;
        g.act(d.seat, auto ?? decide(v, persona('owl'), () => rng.next()));
      }
      expect(moves).toBeGreaterThan(20);
    });
  }
});
