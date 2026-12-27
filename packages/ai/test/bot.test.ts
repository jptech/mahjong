/** House players: they judge a hand by what the ruleset would let it win, and say why they move. */
import { describe, expect, test } from 'bun:test';
import { Game, kindOf, parseKinds, projectView, stackWall, type PlayerView, type RulesetConfig, type Seat } from '@mahjong/engine';
import { assessThreats, decide, explain, handProgress, persona, seenCounts, tileDanger } from '../src/index.ts';

const kind = (n: string) => parseKinds(n)[0]!;
const owl = persona('owl');
const steady = () => 0.5;

function deal(config: RulesetConfig, hands: (string | null)[], draws: string): Game {
  const wall = stackWall(config, { hands, draws }, { seed: 'bot' });
  const g = Game.create(config, 'bot', { walls: [wall] });
  g.start();
  return g;
}
const holding = (v: PlayerView) => [...v.hand, ...(v.drawn !== null ? [v.drawn] : [])];

describe('handProgress', () => {
  test('shanghai counts toward a hand that may win, not toward any complete shape', () => {
    const v = projectView(deal({ variant: 'shanghai', opts: {} }, ['123m456p789s99m23s'], '4z'), 0);
    // one tile from a complete hand, but nowhere near a flush, All Pungs or Seven Pairs
    expect(handProgress(v, v.hand)!.shanten).toBeGreaterThanOrEqual(3);
    const any = projectView(deal({ variant: 'shanghai', opts: { requirement: 'any' } }, ['123m456p789s99m23s'], '4z'), 0);
    expect(handProgress(any, any.hand)!.shanten).toBe(0);
  });

  test('sichuan leaves the missing suit out', () => {
    const g = deal({ variant: 'sichuan', opts: { exchangeThree: false } }, ['123m456m789m11p23s'], '9s');
    for (let s = 0; s < 4; s++) g.act(s as Seat, { type: 'dingque', suit: 1 });
    const v = projectView(g, 0);
    // the pair of dots cannot be the pair of a winning hand
    expect(handProgress(v, v.hand)!.shanten).toBeGreaterThanOrEqual(1);
    expect(seenCounts(v).unseen.slice(27)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  test('a complete shape that falls short of the minimum has no winning waits', () => {
    const g = deal({ variant: 'hk', opts: { flowers: 'off' } }, ['111m456p789s99m23s'], '4z');
    const v = projectView(g, 0);
    expect(handProgress(v, v.hand)!.shanten).toBeGreaterThan(0);
  });

  test('a five-set table can be ready with 16 concealed tiles', () => {
    const v = projectView(deal({ variant: 'taiwan', opts: {} }, ['111m777p333s666s55z11z'], '8p'), 0);
    expect(handProgress(v, v.hand)).toEqual({ shanten: 0, improving: 4 });
    expect(decide(v, owl, steady)).toEqual({ type: 'discard', tile: v.drawn! });
    expect(explain(v, owl, steady).plan?.shanten).toBe(0);
  });

  test('a quad kept as two pairs can leave a legal Seven Pairs wait', () => {
    const g = deal({ variant: 'sichuan', opts: { exchangeThree: false } }, ['1111m33557799p3m'], '8m');
    for (let s = 0; s < 4; s++) g.act(s, { type: 'dingque', suit: 2 });
    const v = projectView(g, 0);
    expect(handProgress(v, v.hand)).toEqual({ shanten: 0, improving: 3 });
    const x = explain(v, owl, steady);
    expect(x.action).toEqual({ type: 'discard', tile: v.drawn! });
    expect(x.plan).toMatchObject({ shape: 'pairs', shanten: 0 });
  });
});

describe('decisions', () => {
  test('ready on Thirteen Orphans, keep the wait without aborting or staking a stick', () => {
    const v = projectView(deal({ variant: 'riichi', opts: {} }, ['19m19p19s1123456z'], '5m'), 0);
    expect(v.options).toMatchObject({ kind: 'turn', kyuushu: true });
    expect(decide(v, owl, steady)).toEqual({ type: 'discard', tile: v.drawn! });
    expect(explain(v, owl, steady).plan).toMatchObject({ shape: 'orphans', shanten: 0 });
  });

  test('an opponent’s missing suit carries no deal-in danger', () => {
    const g = deal({ variant: 'sichuan', opts: { exchangeThree: false } }, ['111m456m789m99m23s'], '4s');
    for (let s = 0; s < 4; s++) g.act(s, { type: 'dingque', suit: 1 });
    const v = projectView(g, 0);
    const threat = { seat: 1, level: 1, safe: new Set<number>(), flush: null };
    expect(tileDanger(v, kind('5p'), threat, seenCounts(v))).toBe(0);
    expect(tileDanger(v, kind('5s'), threat, seenCounts(v))).toBeGreaterThan(0);
  });

  test('a self-draw table never folds against an ordinary discard threat', () => {
    const v = projectView(deal({ variant: 'guangdong', opts: {} }, ['111m456p789s99m23s'], '6m'), 0);
    v.players[1]!.melds = [0, 4, 8].map((k) => ({ type: 'pon', tiles: [36 + k, 37 + k, 38 + k] }));
    expect(assessThreats(v, 0)).toEqual([]);
  });

  test('a win on offer is taken, by draw and by discard', () => {
    const config: RulesetConfig = { variant: 'hk', opts: { minFaan: 0 } };
    const self = projectView(deal(config, ['123m456p789s1122z'], '1z'), 0);
    expect(decide(self, owl, steady)).toEqual({ type: 'tsumo' });
    const g = deal(config, [null, '123m456p789s1122z'], '1z');
    g.act(0, { type: 'discard', tile: projectView(g, 0).drawn! });
    expect(decide(projectView(g, 1), owl, steady)).toEqual({ type: 'ron' });
  });

  test('riichi: no riichi into a wait the player has already thrown away', () => {
    const config: RulesetConfig = { variant: 'riichi', opts: {} };
    // discard the 4s, then come back ready on 1s/4s: furiten, and the 1s are nearly gone
    const g = deal(config, ['111m456p789s99m23s', '111s'], '4s' + '5z6z7z' + '2z');
    g.act(0, { type: 'discard', tile: holding(projectView(g, 0)).find((t) => kindOf(t) === kind('4s'))! });
    for (let seat = 1; seat <= 3; seat++) {
      for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
      g.act(seat as Seat, { type: 'discard', tile: projectView(g, seat as Seat).drawn! });
    }
    for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
    const v = projectView(g, 0);
    expect(v.furiten).toBe(true);
    const o = v.options!;
    expect(o.kind === 'turn' && o.riichi.length > 0).toBe(true);
    const a = decide(v, owl, steady);
    expect(a.type).toBe('discard');
    expect(a.type === 'discard' && !!a.riichi).toBe(false);
  });

  test('explain reports the plan and, against a riichi, that safety decided the discard', () => {
    const config: RulesetConfig = { variant: 'riichi', opts: {} };
    // seat 0 (dealer) is ready and declares at once; seat 1 holds scraps
    const g = deal(config, ['234m345p55p34s678s', '147m258p369s1234z'], '1z' + '5z');
    const first = explain(projectView(g, 0), owl, steady);
    expect(first.action.type === 'discard' && first.action.riichi).toBe(true);
    expect(first.plan?.shanten).toBe(0);
    expect(first.defensive).toBe(false);
    g.act(0, first.action);
    for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
    const v = projectView(g, 1);
    const x = explain(v, persona('tortoise'), steady);
    expect(x.threats.map((t) => t.seat)).toEqual([0]);
    expect(x.fold).toBeGreaterThan(0);
    // the only tile certain to be safe is the one the riichi player just threw: East
    expect(x.action.type === 'discard' && kindOf(x.action.tile)).toBe(kind('1z'));
    expect(x.defensive).toBe(true);
  });
});
