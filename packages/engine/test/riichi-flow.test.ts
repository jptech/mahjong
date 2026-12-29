/** Claim timing, the fourth kan, and the house tournament preset. */
import { describe, expect, test } from 'bun:test';
import { Game, kindOf, parseKinds, projectView, riichi, scoreHand, stackWall, type RulesetConfig, type WallSpec } from '../src/index.ts';

const config: RulesetConfig = { variant: 'riichi', opts: {} };
function deal(spec: WallSpec, rules = config): Game {
  const wall = stackWall(rules, spec, { seed: 'flow' });
  const g = Game.create(rules, 'flow', { walls: [wall] });
  g.start();
  return g;
}

const kind = (s: string) => parseKinds(s)[0]!;
function discard(g: Game, seat: number, riichi = false): void {
  g.act(seat, { type: 'discard', tile: g.hand.players[seat]!.drawn!, riichi });
}
function pass(g: Game): void {
  for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
}

const ready = '234m678m234s66s34p'; // 2p or 5p
describe('furiten', () => {
  test('a no-yaku wait blocks a different ron until the next draw', () => {
    // 1m fails All Simples. 4m would make it, but the preceding discard prevents ron.
    const g = deal({ hands: [null, null, '23m345p55p444s678s'], draws: '14m2z' });
    discard(g, 0);
    pass(g);
    expect(projectView(g, 2).furitenWhy).toBe('passed');
    discard(g, 1);
    const o = g.optionsFor(2);
    expect(o?.kind === 'claim' && o.ron).toBe(false);
    pass(g);
    expect(projectView(g, 2).furitenWhy).toBeNull();
  });

  test('a call also clears temporary furiten', () => {
    const g = deal({ hands: [null, null, '23m345p55p444s678s'], draws: '1m4s' });
    discard(g, 0);
    pass(g);
    expect(projectView(g, 2).furitenWhy).toBe('passed');
    discard(g, 1);
    const o = g.optionsFor(2);
    if (o?.kind !== 'claim') throw new Error('expected pon');
    g.act(2, { type: 'pon', tiles: o.pon[0]! });
    pass(g);
    expect(projectView(g, 2).furitenWhy).toBeNull();
  });

  test('the longer discard restriction stays visible when a blocked wait goes by', () => {
    const g = deal({ hands: [ready], draws: '25p' });
    expect(g.waitsFor(0)).toEqual(parseKinds('25p'));
    discard(g, 0);
    pass(g);
    discard(g, 1);
    pass(g);
    expect(projectView(g, 0).furitenWhy).toBe('discards');
  });

  test('passing after riichi survives the player’s next draw', () => {
    const g = deal({ hands: [ready], draws: '1z5p27z2p' });
    discard(g, 0, true);
    pass(g);
    for (const seat of [1, 2, 3]) {
      discard(g, seat);
      pass(g);
    }
    expect(projectView(g, 0).furitenWhy).toBe('riichi');
    expect(g.optionsFor(0)).toMatchObject({ tsumo: true });
  });
});

describe('kans', () => {
  test('a robbed kan preserves ippatsu and reveals no additional dora', () => {
    const g = deal({ hands: [null, ready, '55p1z'], draws: '5p4z7z2z5p' });
    discard(g, 0);
    const claim = g.optionsFor(2);
    if (claim?.kind !== 'claim') throw new Error('expected pon');
    g.act(2, { type: 'pon', tiles: claim.pon[0]! });
    pass(g);
    g.act(2, { type: 'discard', tile: g.hand.players[2]!.hand.find((t) => kindOf(t) === kind('1z'))! });
    pass(g);
    for (const seat of [3, 0, 1]) {
      discard(g, seat, seat === 1);
      pass(g);
    }
    const declaration = g.act(2, { type: 'kakan', tile: g.hand.players[2]!.drawn! }).find(e => e.type === 'kan')!;
    g.act(1, { type: 'ron' });
    pass(g);
    const w = g.hand.wins[0]!;
    expect(w.robbedKong).toBe(true);
    expect(w.evaluation.items.map((i) => i.key)).toEqual(expect.arrayContaining(['riichi', 'ippatsu', 'chankan']));
    expect(w.doraIndicators).toHaveLength(1);
    expect(g.hand.players[2]!.melds[0]!.type).toBe('pon');
    expect(declaration.meld.type).toBe('kakan');
    expect(declaration.meld.tiles).toHaveLength(4);
  });

  function fourth(abortiveDraws: boolean): Game {
    const g = deal({
      hands: ['111122223333m6z', '4444p', '234s678s34s888p22p', '55s'],
      draws: '7z1s',
      tail: '123p5s',
    }, { variant: 'riichi', opts: { abortiveDraws } });
    for (const tile of ['1m', '2m', '3m']) g.act(0, { type: 'ankan', kind: kind(tile) });
    discard(g, 0);
    pass(g);
    g.act(1, { type: 'ankan', kind: kind('4p') });
    discard(g, 1);
    return g;
  }

  test('only ron can interrupt the four-kan abort', () => {
    const g = fourth(true);
    expect(g.optionsFor(2)).toMatchObject({ ron: true, chi: [] });
    expect(g.optionsFor(3)).toBeNull();
    pass(g);
    expect(g.state.lastResult?.abortive).toBe('suukaikan');
    const win = fourth(true);
    win.act(2, { type: 'ron' });
    expect(win.state.lastResult?.kind).toBe('win');
  });

  test('normal calls are still available with abortive draws disabled', () => {
    const g = fourth(false);
    const o = g.optionsFor(3);
    expect(o?.kind === 'claim' && o.pon.length > 0).toBe(true);
  });
});

describe('Riichi scoring and table choices', () => {
  test('an open hand cannot count riichi, ippatsu or ura', () => {
    const e = scoreHand({ hand: '678p456s23s55z', win: '1s', melds: ['chi:234m'], riichi: true, ippatsu: true, ura: '4z' });
    expect(e).toMatchObject({ valid: false, items: [] });
  });

  test('the tournament table pays its smaller uma, with one winner and no red fives', () => {
    const opts = riichi.presets.find((p) => p.id === 'tournament')!.opts;
    const g = Game.create({ variant: 'riichi', opts }, 'tournament');
    expect(g.rules).toMatchObject({ redFives: false, multiWin: 'headBump', startingPoints: 30000, abortiveDraws: false });
    expect(riichi.standings(g.state).map((s) => s.score)).toEqual([15, 5, -5, -15]);
    const score = scoreHand({ hand: '234m678p456s13s99p', win: '2s', seatWind: 1, renhou: true, opts });
    expect(score?.value).toBe(8000);
  });
});
