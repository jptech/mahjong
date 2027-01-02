/** Regional deals, scoring boundaries, claim eligibility and final payments. */
import { describe, expect, test } from 'bun:test';
import {
  Game, VARIANT_LIST, countIds, kindOf, parseKinds, projectView,
  scoreHand, shanten, stackWall, waitOutlook, type HandSpec, type RulesetConfig, type WallSpec,
} from '../src/index.ts';

function passClaims(g: Game) {
  while (g.state.hand!.phase.t === 'claim') g.act(g.decisions()[0]!.seat, { type: 'pass' });
}

function prepared(config: RulesetConfig, spec: WallSpec, dealer = 0) {
  const wall = stackWall(config, spec, { dealer });
  const g = Game.create(config, 'prepared', { firstDealer: dealer, walls: [wall] });
  g.start();
  return g;
}

for (const { id: variant } of VARIANT_LIST) {
  test(`${variant}: a pair alone cannot supply the missing sets`, () => {
    expect(scoreHand({ variant, hand: '2p', win: '2p', tsumo: true, ...(variant === 'wuhan' ? { wild: '1z' } : {}) })).toBeNull();
  });
}

const taiwan: RulesetConfig = { variant: 'taiwan', opts: {} };
describe('Taiwanese sixteen-tile hands', () => {
  const hand = '123555m456p234s77z11p';
  test('deal order, replacement, first draw, visible waits and replay at each dealer', () => {
    for (let dealer = 0; dealer < 4; dealer++) {
      const hands = Array.from({ length: 4 }, (_, s) => s === dealer ? '123555m456p234s77z1p1f' : null);
      const g = prepared(taiwan, { hands, tail: '1p', draws: '7z' }, dealer);
      const view = projectView(g, dealer);
      expect(view.wall.remaining).toBe(62);
      expect(view.hand.map(kindOf)).toEqual(parseKinds(hand).sort((a, b) => a - b));
      expect(kindOf(view.drawn!)).toBe(33);
      expect(view.players[dealer]!.flowers).toHaveLength(1);
      expect(view.players.map(p => p.handCount)).toEqual(hands.map(h => h ? 17 : 16));
      expect(view.options).toMatchObject({ kind: 'turn', tsumo: true });
      expect(shanten(countIds(view.hand), 0, g.rules.forms)).toBe(0);
      expect(shanten(countIds([...view.hand, view.drawn!]), 0, g.rules.forms)).toBe(-1);
      expect(waitOutlook(view, view.hand).map(w => w.kind)).toEqual([9, 33]);
      g.act(dealer, { type: 'tsumo' });
      const w = g.state.lastResult!.wins[0]!;
      expect(w.evaluation.groups).toHaveLength(6);
      expect(w.evaluation.items.map(i => i.key)).toContain('heaven');
      expect(w.transfers.map(t => t.amount)).toEqual(Array(3).fill(w.evaluation.basePoints + 1));
      const replay = Game.replay(taiwan, 'prepared', g.log, { firstDealer: dealer, walls: g.state.walls });
      expect(replay.state).toEqual(g.state);
    }
  });
  test('five sets are required even with melds', () => {
    expect(scoreHand({ variant: 'taiwan', hand: '123555m456p77z11p', win: '7z' })).toBeNull();
    const e = scoreHand({ variant: 'taiwan', hand: '123555m456p77z11p', melds: ['chi:234s'], win: '7z' })!;
    expect(e.summary).toEqual({ base: 3, tai: 1 });
    expect(e.groups).toHaveLength(5);
    expect(e.groups?.find(x => x.win)?.kinds).toEqual([33, 33, 33]);
  });
  test('concealed self-draw, seat flowers, all flowers, dragon upgrades and double wind', () => {
    const e = scoreHand({ variant: 'taiwan', hand: '111555666777z123m1p', win: '1p', flowers: '1f2y', tsumo: true })!;
    const keys = e.items.map(i => i.key);
    expect(keys).toEqual(['closed_draw', 'single', 'concealed_pungs', 'dragons', 'seat', 'round', 'flowers']);
    expect(e.summary.tai).toBe(20);
    const all = scoreHand({ variant: 'taiwan', hand, win: '7z', flowers: '1f2y', opts: { allFlowers: true } })!;
    expect(all.summary.tai).toBe(4);
    const flat = scoreHand({ variant: 'taiwan', hand: '123456m234567p34s88m', win: '5s' })!;
    expect(flat.summary.tai).toBe(3);
  });
  test('dealer streak applies only to payments involving East', () => {
    const g = prepared(taiwan, {});
    g.state.honba = 2;
    const evaluation = scoreHand({ variant: 'taiwan', hand, win: '7z', tsumo: true })!;
    const win = { seat: 1, from: null, tsumo: true, evaluation };
    const paid = g.variant.winTransfers(g.state, win, 0, 1);
    expect(paid.map(t => t.amount - evaluation.basePoints)).toEqual([5, 0, 0]);
    g.state.config.opts.dealerBonus = false;
    expect(g.variant.winTransfers(g.state, win, 0, 1).map(t => t.amount)).toEqual(Array(3).fill(evaluation.basePoints));
  });
  test('Flat Hand, Single Wait and Fully Exposed depend on the shape before the win', () => {
    const melds = ['chi:123m', 'chi:456m', 'chi:789m', 'chi:123m'];
    const keys = (s: HandSpec) => scoreHand({ variant: 'taiwan', melds, ...s })!.items.map(i => i.key);
    expect(keys({ hand: '35s88p', win: '4s' })).toEqual(['single']);
    expect(keys({ hand: '34s88p', win: '5s' })).toEqual(['chows']);
    expect(keys({ hand: '34s88p', win: '5s', chankan: true })).toEqual(['robbing', 'chows']);
    expect(keys({ hand: '34s88p', win: '5s', flowers: '2y' })).toEqual([]);
    const exposed = { hand: '8p', win: '8p', melds: [...melds, 'chi:456p'] };
    expect(keys(exposed)).toEqual(['exposed', 'single']);
    expect(keys({ ...exposed, tsumo: true })).toEqual(['self_drawn', 'single']);
  });
  test('only the best concealed-pung bonus applies, and all eight flowers replace individual bonuses', () => {
    const items = (s: HandSpec) => scoreHand({ variant: 'taiwan', ...s })!.items;
    const byPair = { hand: '222555m444p333777s6z', win: '6z' };
    expect(items(byPair).filter(i => i.key === 'concealed_pungs')).toMatchObject([{ value: 8 }]);
    expect(items({ hand: '222555m444p33377s66z', win: '7s' }).filter(i => i.key === 'concealed_pungs')).toMatchObject([{ value: 5 }]);
    const eight = items({ ...byPair, flowers: '1234f1234y', opts: { allFlowers: true } });
    expect(eight.find(i => i.key === 'eight')?.value).toBe(8);
    expect(eight.some(i => i.key === 'flowers')).toBe(false);
  });
});

describe('Guangdong Push Down', () => {
  const gd: RulesetConfig = { variant: 'guangdong', opts: {} };
  const hand = '234m456s777p34p88s';
  test('normal discards cannot win, but an added kong may be robbed', () => {
    const g = prepared(gd, { hands: [hand], draws: '5p' });
    const v = projectView(g, 0);
    expect(v.wall.size).toBe(108);
    expect(waitOutlook(v, v.hand).every(w => w.tsumo && !w.ron)).toBe(true);
    expect(scoreHand({ variant: 'guangdong', hand, win: '5p' })?.valid).toBe(false);
    expect(scoreHand({ variant: 'guangdong', hand, win: '5p', chankan: true })?.valid).toBe(true);
    expect(scoreHand({ variant: 'guangdong', hand, win: '5p', chankan: true, opts: { robKong: false } })?.valid).toBe(false);
    const initial = prepared(gd, { hands: [null, hand], draws: '5p' });
    initial.act(0, { type: 'discard', tile: projectView(initial, 0).drawn! });
    const offer = initial.decisions().find(d => d.seat === 1);
    expect(offer?.options.kind).not.toBe('claim');
  });
  test('a concealed kong pays before a replacement win and both affect the result', () => {
    const g = prepared(gd, { hands: [hand], draws: '7p', tail: '5p' });
    g.act(0, { type: 'ankan', kind: 15 });
    expect(g.state.points).toEqual([106, 98, 98, 98]);
    g.act(0, { type: 'tsumo' });
    expect(g.state.lastResult?.deltas).toEqual([9, -3, -3, -3]);
    const result = projectView(g, 1).lastResult!;
    expect(result.kongPayments).toEqual([1, 2, 3].map(from => ({ from, to: 0, amount: 2, reason: 'kong' })));
    expect(result.transfers).toHaveLength(0);
    expect(result.wins[0]!.transfers.map(t => t.amount)).toEqual([1, 1, 1]);
  });
  test('additive hands and exclusive large hands', () => {
    const value = (hand: string, win: string) => scoreHand({ variant: 'guangdong', hand, win, tsumo: true })?.basePoints;
    expect(value('222m555m333p666s8s', '8s')).toBe(3);
    expect(value('111144m6677p889s', '9s')).toBe(5);
    expect(value('1112345678999m', '4m')).toBe(10);
    expect(value('111999m111p999s1s', '1s')).toBe(9);
    expect(value('2223334446668s', '8s')).toBe(10);
  });
  test('a terminal pair by itself does not score Mixed Outside', () => {
    const keys = (hand: string) => scoreHand({ variant: 'guangdong', hand, win: '9m', tsumo: true })!.items.map(i => i.key);
    expect(keys('234m345678p456s9m')).toEqual(['plain']);
    expect(keys('123m345678p456s9m')).toEqual(['outside']);
  });
});

describe('Zung Jung v3.3', () => {
  const score = (spec: HandSpec) => scoreHand({ ...spec, variant: 'zungjung' })!;
  const config: RulesetConfig = { variant: 'zungjung', opts: {} };
  test('one point or a five-point minimum, no round wind bonus', () => {
    const plain = { hand: '123m456p789s2z', win: '2z', melds: ['pon:111z'], seatWind: 1 };
    expect(score(plain).basePoints).toBe(1);
    expect(score({ ...plain, opts: { minimum: true } }).valid).toBe(false);
    expect(score({ ...plain, seatWind: 0 }).basePoints).toBe(10);
  });
  test('choose one split, one pattern per series, with no closed bonus for pairs', () => {
    expect(score({ hand: '112233m445566p7z', win: '7z' }).basePoints).toBe(70);
    expect(score({ hand: '111144m6677p889s', win: '9s' }).basePoints).toBe(30);
    expect(score({ hand: '111222333444m5p', win: '5p', tsumo: true }).basePoints).toBe(320);
    expect(score({ hand: '111122223333m5p', win: '5p' }).basePoints).toBe(480);
    expect(score({ hand: '1112345678999m', win: '5m' }).basePoints).toBe(480);
    expect(score({ hand: '1123455678999m', win: '1m' }).basePoints).toBeLessThan(480);
    expect(score({ hand: '19m19p19s1234567z', win: '2z' }).basePoints).toBe(160);
  });
  test('count each value honor in addition to dragon patterns, but listed limits stand alone', () => {
    const big = score({ hand: '123m2p555666777z', win: '2p' });
    expect(big.items.find(i => i.key === 'honor')?.value).toBe(30);
    expect(big.basePoints).toBe(5 + 30 + 30 + 130);
    expect(score({ hand: '111222333444z5m', win: '5m' }).items).toMatchObject([{ key: 'four_winds', value: 400 }]);
    expect(score({ hand: '1199m1199p1199s7z', win: '7z' }).basePoints).toBe(130);
    expect(score({ hand: '5s', win: '5s', melds: ['ankan:1111m', 'minkan:2222p', 'kakan:3333s', 'ankan:6666z'] }).items)
      .toMatchObject([{ key: 'four_kongs', value: 480 }]);
  });
  test('a final kong replacement earns both bonuses, plus one kong bonus', () => {
    const h = { hand: '123m456p789s2z', win: '2z', melds: ['minkan:1111z'], seatWind: 1, tsumo: true, haitei: true, rinshan: true };
    expect(score(h).items.map(i => i.key)).toEqual(['last', 'replacement', 'one_kong']);
    expect(score(h).basePoints).toBe(25);
  });
  test('only East’s first uninterrupted discard gives Earthly Hand', () => {
    const wait = '123m123789p12s55s';
    for (const early of [true, false]) {
      const g = prepared(config, { hands: [null, null, wait], draws: early ? '3s' : '1z3s' });
      if (!early) {
        g.act(0, { type: 'discard', tile: projectView(g, 0).drawn! });
        passClaims(g);
      }
      const from = early ? 0 : 1;
      g.act(from, { type: 'discard', tile: projectView(g, from).drawn! });
      g.act(2, { type: 'ron' });
      passClaims(g);
      expect(g.state.lastResult!.wins[0]!.evaluation.basePoints).toBe(early ? 200 : 45);
    }
  });
  test('repeated discard shifts liability to the first discarder or cancels it', () => {
    const g = prepared(config, { hands: ['123m123789p12s55s'], draws: '1z3s3s' });
    g.act(0, { type: 'discard', tile: projectView(g, 0).drawn! });
    passClaims(g);
    g.act(1, { type: 'discard', tile: projectView(g, 1).drawn! });
    expect(projectView(g, 0).options).toMatchObject({ ron: true });
    passClaims(g);
    g.act(2, { type: 'discard', tile: projectView(g, 2).drawn! });
    g.act(0, { type: 'ron' });
    passClaims(g);
    expect(g.state.lastResult?.deltas).toEqual([135, -85, -25, -25]);
    expect(g.state.lastResult?.dealerRepeats).toBe(false);
    const h = prepared(config, { hands: ['123m123789p12s55s'], draws: '3s3s' });
    h.act(0, { type: 'discard', tile: projectView(h, 0).drawn! });
    passClaims(h);
    h.act(1, { type: 'discard', tile: projectView(h, 1).drawn! });
    h.act(0, { type: 'ron' });
    passClaims(h);
    expect(h.state.lastResult?.deltas).toEqual([135, -45, -45, -45]);
  });
});
