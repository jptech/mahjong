/** waitOutlook / previewWin: a wait counts only if the ruleset would really allow the win. */
import { describe, expect, test } from 'bun:test';
import { Game, parseKinds, parseTiles, projectView, stackWall, waitOutlook, type Meld, type PlayerView, type RulesetConfig } from '../src/index.ts';

/** Seat 0's view of a fresh hand dealt `hand` (13 tiles) plus a first draw. */
function viewOf(config: RulesetConfig, hand: string, draw = '1z'): PlayerView {
  const wall = stackWall(config, { hands: [hand], draws: draw }, { seed: 'outlook' });
  const g = Game.create(config, 'outlook', { walls: [wall] });
  g.start();
  return projectView(g, 0);
}
const kinds = (s: string) => parseKinds(s);

describe('riichi', () => {
  const config: RulesetConfig = { variant: 'riichi', opts: {} };
  test('a closed hand with no yaku can only self-draw, until it declares riichi', () => {
    // 111m 456p 789s 99m 23s waits on 1s and 4s; the pung rules out Pinfu, so there is no yaku
    const v = viewOf(config, '111m456p789s99m23s', '4z');
    const w = waitOutlook(v, v.hand);
    expect(w.map((x) => x.kind)).toEqual(kinds('14s'));
    expect(w.every((x) => x.ron === null && x.tsumo !== null)).toBe(true);
    const r = waitOutlook(v, v.hand, { riichi: true });
    expect(r.every((x) => x.ron !== null)).toBe(true);
    expect(r[0]!.ron!.items.map((i) => i.key)).toContain('riichi');
  });

  test('an open hand with no yaku cannot win at all, and says why', () => {
    const v = viewOf(config, '123m456p789s99m23s', '4z');
    const tiles = parseTiles('456p789s99m23s', new Set());
    const meld: Meld = { type: 'chi', tiles: parseTiles('123m', new Set()), called: parseTiles('1m', new Set())[0]!, from: 3 };
    const w = waitOutlook(v, tiles, { melds: [meld] });
    expect(w.length).toBe(2);
    expect(w.every((x) => x.ron === null && x.tsumo === null && x.reason === 'No yaku')).toBe(true);
  });

  test('only the wait that makes a yaku wins on a discard', () => {
    // 23m 345p 55p 444s 678s waits on 1m and 4m; only the 4m keeps All Simples
    const v = viewOf(config, '23m345p55p444s678s', '4z');
    const w = waitOutlook(v, v.hand);
    const by = new Map(w.map((x) => [x.kind, x]));
    expect(by.get(kinds('1m')[0]!)!.ron).toBeNull();
    expect(by.get(kinds('4m')[0]!)!.ron).not.toBeNull();
  });
});

describe('hong kong', () => {
  const config: RulesetConfig = { variant: 'hk', opts: {} };
  test('a concealed all-chow hand with no flowers reaches 3 faan on a discard', () => {
    const v = viewOf(config, '123m456p789s99m23s', '4z');
    expect(v.players[0]!.flowers.length).toBe(0);
    const w = waitOutlook(v, v.hand);
    expect(w.every((x) => x.ron !== null && x.ron.summary['faan'] === 3)).toBe(true);
  });

  test('an open hand under the minimum is not a win, with the reason', () => {
    const v = viewOf(config, '123m456p789s99m23s', '4z');
    const tiles = parseTiles('456p789s99m23s', new Set());
    const meld: Meld = { type: 'chi', tiles: parseTiles('123m', new Set()), called: parseTiles('1m', new Set())[0]!, from: 3 };
    const w = waitOutlook(v, tiles, { melds: [meld] });
    // common hand + no flowers = 2 faan on a discard; a self-draw adds the third
    expect(w.every((x) => x.ron === null && x.tsumo !== null)).toBe(true);
  });
});

describe('shanghai and sichuan', () => {
  test('shanghai: a hand that is no flush, All Pungs or Seven Pairs cannot win', () => {
    const v = viewOf({ variant: 'shanghai', opts: {} }, '123m456p789s99m23s', '4z');
    const w = waitOutlook(v, v.hand);
    expect(w.length).toBe(2);
    expect(w.every((x) => !x.ron && !x.tsumo && x.reason === 'Needs a flush, All Pungs or Seven Pairs')).toBe(true);
  });

  test('sichuan: no win while a tile of the missing suit is held', () => {
    const config: RulesetConfig = { variant: 'sichuan', opts: { exchangeThree: false } };
    const deal = (hand: string) => {
      const wall = stackWall(config, { hands: [hand], draws: '9s' }, { seed: 'outlook' });
      const g = Game.create(config, 'outlook', { walls: [wall] });
      g.start();
      for (let s = 0; s < 4; s++) g.act(s, { type: 'dingque', suit: 1 });
      return projectView(g, 0);
    };
    const clear = deal('123m456m789m11m23s');
    expect(waitOutlook(clear, clear.hand).every((x) => x.ron !== null && x.tsumo !== null)).toBe(true);
    // the same wait with a pair of dots: dots are the missing suit
    const dots = deal('123m456m789m11p23s');
    const w = waitOutlook(dots, dots.hand);
    expect(w.map((x) => x.kind)).toEqual(kinds('14s'));
    expect(w.every((x) => !x.ron && !x.tsumo && x.reason === 'Still holding tiles of the missing suit')).toBe(true);
  });
});
