/** Hangzhou and Wuhan: scoring, payments and the table flow that comes with a wild tile. */
import { describe, expect, test } from 'bun:test';
import { CHUN, Game, HAKU, kindOf, parseTiles, previewWin, projectView, stackWall, waitOutlook, wildAfter, wildPosition, type Action, type Seat, type WallSpec } from '../src/index.ts';
import { scoreHand, type HandSpec } from '../src/testing.ts';

const hz = (s: Partial<HandSpec> & Pick<HandSpec, 'hand' | 'win'>) => scoreHand({ variant: 'hangzhou', tsumo: true, ...s });
const wh = (s: Partial<HandSpec> & Pick<HandSpec, 'hand' | 'win'>) => scoreHand({ variant: 'wuhan', wild: '5p', ...s });
const names = (e: ReturnType<typeof scoreHand>) => e?.items.map((i) => i.name);

function table(variant: 'hangzhou' | 'wuhan', wall: WallSpec, opts = {}) {
  const config = { variant, opts };
  const g = Game.create(config, 'wild', { walls: [stackWall(config, wall)] });
  g.start();
  const options = (seat: Seat) => g.decisions().find((d) => d.seat === seat)?.options ?? null;
  const pass = () => {
    for (let d = g.decisions()[0]; d?.options.kind === 'claim'; d = g.decisions()[0]) g.act(d.seat, { type: 'pass' });
  };
  const has = (seat: Seat, tile: string) => {
    const k = kindOf(parseTiles(tile)[0]!);
    return g.state.hand!.players[seat]!.hand.find((t) => kindOf(t) === k)!;
  };
  const discard = (seat: Seat, tile: string) => g.act(seat, { type: 'discard', tile: has(seat, tile) });
  return { g, options, pass, has, discard, act: (seat: Seat, a: Action) => g.act(seat, a) };
}

describe('Hangzhou scoring', () => {
  test('a plain hand is one point', () => {
    expect(hz({ hand: '123m456m789p11s34s', win: '5s' })).toMatchObject({ valid: true, basePoints: 1, title: '1 point' });
  });
  test('a wild tile fills any place, and as itself', () => {
    expect(hz({ hand: '123m456m789p11s35z', win: '3z' })).toMatchObject({ valid: true, basePoints: 1 });
    expect(hz({ hand: '123m456m789p55z34s', win: '5s' })).toMatchObject({ valid: true });
    expect(hz({ hand: '123m456m789p11s34s', win: '5z' })).toMatchObject({ valid: true });
  });
  test('wins are self-drawn', () => {
    expect(hz({ hand: '123m456m789p11s34s', win: '5s', tsumo: false })).toMatchObject({ valid: false, invalidReason: 'Self-draw only' });
  });
  test('a wait on any tile is a double, and each floated wild another', () => {
    const hand = '123m456m789p234s5z';
    expect(hz({ hand, win: '1z' })).toMatchObject({ basePoints: 2 });
    expect(names(hz({ hand, win: '1z' }))).toEqual(['Any-Tile Wait']);
    expect(hz({ hand, win: '1z', wildsThrown: 1 })).toMatchObject({ basePoints: 4 });
    expect(hz({ hand, win: '1z', wildsThrown: 2 })).toMatchObject({ basePoints: 8 });
    // two wild tiles beside a loose pair are open to anything as well
    expect(names(hz({ hand: '123m456m789p11s55z', win: '9m' }))).toEqual(['Any-Tile Wait']);
  });
  test('floating a wild counts only on an any-tile wait', () => {
    expect(hz({ hand: '123m456m789p11s34s', win: '5s', wildsThrown: 1 })).toMatchObject({ basePoints: 1 });
  });
  test('Seven Pairs, without a wild tile, and with four of a kind', () => {
    expect(hz({ hand: '11m33m55p77p99s22z3z', win: '3z' })).toMatchObject({ basePoints: 4 });
    expect(hz({ hand: '1111m55p77p99s22z3z', win: '3z' })).toMatchObject({ basePoints: 8 });
    expect(hz({ hand: '11m33m55p77p99s2z5z3z', win: '3z' })).toMatchObject({ basePoints: 2 });
    expect(names(hz({ hand: '11m33m55p77p99s22z5z', win: '3z' }))).toEqual(['Seven Pairs', 'Any-Tile Wait']);
    expect(hz({ hand: '11m33m55p77p99s22z3z', win: '3z', opts: { sevenPairs: false } })).toBeNull();
  });
  test('kongs in a row each double', () => {
    const s = { hand: '123m456m789p4s', win: '4s', melds: ['ankan:1111p'], rinshan: true };
    expect(hz({ ...s, hand: '123m456m3s4s11z', win: '5s', melds: ['ankan:1111p'] })).toMatchObject({ basePoints: 2 });
    expect(hz({ ...s, hand: '123m3s4s11z', win: '5s', melds: ['ankan:1111p', 'kakan:9999p'], kongRow: 2 })).toMatchObject({ basePoints: 4 });
  });
  test('strict rules: with a wild tile, only an any-tile wait wins', () => {
    const opts = { strictWild: true };
    expect(hz({ hand: '123m456m789p11s35z', win: '3z', opts })).toMatchObject({ valid: false });
    expect(hz({ hand: '123m456m789p234s5z', win: '1z', opts })).toMatchObject({ valid: true });
    expect(hz({ hand: '123m456m789p11s34s', win: '5s', opts })).toMatchObject({ valid: true });
  });
  test('the split on the result sheet shows where the wild tile went', () => {
    const e = hz({ hand: '123m456m789p11s35z', win: '3z' })!;
    expect(e.groups!.some((g) => g.wild)).toBe(true);
  });
});

describe('Hangzhou at the table', () => {
  const wall = { hands: ['123m456m789p11s34s', '22m'], draws: '5s' };
  test('the dealer collects double, then four and eight times for repeat deals', () => {
    const config = { variant: 'hangzhou' as const, opts: {} };
    const one = stackWall(config, wall);
    const g = Game.create(config, 'deals', { walls: [one, one, one, one] });
    g.start();
    const paid: number[] = [];
    for (let i = 0; i < 4; i++) {
      g.act(0, { type: 'tsumo' });
      paid.push(g.state.hand!.wins[0]!.transfers[0]!.amount);
      for (const d of g.decisions()) g.act(d.seat, { type: 'continue' });
    }
    expect(paid).toEqual([2, 4, 8, 8]);
  });
  test('after a wild tile is thrown nobody else may call until that player throws again', () => {
    const t = table('hangzhou', {
      hands: ['5z1z', '11m9s', '22m', '33m'], draws: '9p1m2m3m',
    });
    t.discard(0, '5z');
    expect(t.options(1)?.kind).toBe('turn');
    // seat 1 throws a 9 Bamboo; then a 2 Characters comes round without an offer
    t.discard(1, '9s');
    t.pass();
    expect(t.g.state.hand!.players[2]!.melds).toHaveLength(0);
    t.discard(2, '2m');
    expect(t.options(3)?.kind).toBe('turn');
  });
  test('a wild tile cannot be claimed or used in a call', () => {
    const t = table('hangzhou', { hands: ['5z', '55z46p'], draws: '5p' });
    t.discard(0, '5z');
    expect(t.options(1)?.kind).toBe('turn');
  });
});

describe('Wuhan scoring', () => {
  const melds = ['pon:999s'];
  const small = { hand: '123m456m22p78s', win: '9s', melds: ['chi:678p'] };
  test('an ordinary win needs a call and a pair of 2s, 5s or 8s', () => {
    expect(wh({ ...small })).toMatchObject({ valid: true, title: 'Ordinary win' });
    expect(names(wh(small))).toEqual(['Ordinary Win', 'Calls', 'No Wild Help']);
    expect(wh({ ...small, hand: '123m456m11p78s' })).toMatchObject({ valid: false, invalidReason: 'The pair must be 2s, 5s or 8s' });
    expect(wh({ hand: '123m456m22p78s678p', win: '9s' })).toMatchObject({ valid: false, invalidReason: 'Make a call first' });
    expect(wh({ hand: '123m456m22p78s', win: '9s', melds: ['ankan:1111z'] })).toMatchObject({ valid: false, invalidReason: 'Make a call first' });
  });
  test('an ordinary win takes one wild tile at most', () => {
    expect(wh({ ...small, hand: '12m456m22p78s5p' })).toMatchObject({ valid: true });
    expect(names(wh({ ...small, hand: '12m456m22p78s5p' }))).toEqual(['Ordinary Win', 'Calls']);
    expect(wh({ ...small, hand: '12m46m22p78s55p' })).toMatchObject({ valid: false, invalidReason: 'Only one wild tile in an ordinary hand' });
  });
  test('a hand holding a Red Dragon cannot win', () => {
    expect(wh({ hand: '123m456m22p77z', win: '7z', melds })).toBeNull();
  });
  test('big wins are ten points each and add up', () => {
    expect(wh({ hand: '111m333m777p1s', win: '1s', melds })).toMatchObject({ valid: true, title: 'Big win', summary: { base: 10 } });
    expect(names(wh({ hand: '111m333m777m9m', win: '9m', melds: ['pon:555m'] }))).toEqual(['All Pungs', 'All One Suit', 'Calls', 'No Wild Help']);
    expect(names(wh({ hand: '22558m2285s2p', win: '5s', melds: ['pon:888s'] }))![0]).toBe('All 2-5-8');
    expect(names(wh({ hand: '1122446612z', win: '6z', melds: ['pon:333z'] }))![0]).toBe('All Honors');
  });
  test('any-shape hands need their calls to fit too', () => {
    expect(wh({ hand: '22558m2285s2p', win: '5s', melds: ['pon:111s'] })).toBeNull();
  });
  test('a wild tile fits a big win, and costs only the double for doing without', () => {
    expect(names(wh({ hand: '111m333m777p5p', win: '1s', melds }))).toEqual(['All Pungs', 'Calls']);
    expect(names(wh({ hand: '123m456m88m5p5p', win: '9m', melds: ['pon:111m'] }))![0]).toBe('All One Suit');
  });
  test('the situational wins want a 2-5-8 pair', () => {
    expect(names(wh({ ...small, tsumo: true, rinshan: true }))![0]).toBe('After a Kong');
    expect(names(wh({ ...small, chankan: true }))![0]).toBe('Robbing a Kong');
    expect(names(wh({ ...small, tsumo: true, haitei: true }))![0]).toBe('Last Tile');
    expect(wh({ ...small, hand: '123m456m11p78s', tsumo: true, rinshan: true })).toMatchObject({ valid: false });
    const four = { hand: '2p', win: '2p', melds: ['chi:123m', 'pon:777s', 'chi:456m', 'pon:111z'] };
    expect(names(wh(four))![0]).toBe('Melded Hand');
    expect(wh({ ...four, tsumo: true })).toMatchObject({ title: 'Ordinary win' });
  });
  test('kongs, Red Dragons and wild tiles laid down are doubles', () => {
    const e = wh({ ...small, melds: ['minkan:1111z'], solo: '77z5p' })!;
    // kong 2, two Red Dragons 2, a wild tile 2, and no wild in the hand 1
    expect(e.summary).toEqual({ base: 1, doubles: 7 });
  });
});

describe('Wuhan at the table', () => {
  test('the tile after the one turned over is wild, and Red Dragon never is', () => {
    const after = (t: string) => wildAfter(kindOf(parseTiles(t)[0]!));
    const k = (t: string) => kindOf(parseTiles(t)[0]!);
    for (const [from, to] of [['1m', '2m'], ['9p', '1p'], ['1z', '2z'], ['4z', '1z'], ['5z', '6z'], ['6z', '5z'], ['7z', '6z']]) expect(after(from!)).toBe(k(to!));
  });
  test('everyone sees the tile turned over, nobody draws it, and the last ten stay', () => {
    const t = table('wuhan', { flip: '4p' });
    const view = projectView(t.g, 1);
    expect(view.wild).toEqual({ kind: kindOf(parseTiles('5p')[0]!), indicator: { tile: t.g.state.hand!.wall[126]!, position: 126 } });
    expect(wildPosition(136)).toBe(126);
    const drawn = new Set<number>();
    while (t.g.decisions()[0]!.options.kind !== 'continue') {
      const d = t.g.decisions()[0]!;
      const o = d.options;
      if (o.kind === 'turn') {
        const solo = o.kita?.[0];
        t.g.act(d.seat, solo === undefined ? { type: 'discard', tile: o.discard[0]! } : { type: 'kita', tile: solo });
      } else t.g.act(d.seat, { type: 'pass' });
      t.g.state.hand!.players.forEach((p) => p.hand.forEach((x) => drawn.add(x)));
    }
    expect(drawn.has(t.g.state.hand!.wall[126]!)).toBe(false);
    expect(t.g.state.lastResult!.kind).toBe('exhaustive');
  });
  test('Red Dragons and wild tiles are laid down, not thrown', () => {
    const t = table('wuhan', { hands: ['7z5p123m456m789s1z'], flip: '4p', draws: '9p', tail: '1s' });
    const o = t.options(0);
    if (o?.kind !== 'turn') throw new Error('expected a turn');
    expect(o.kita!.map(kindOf).sort((a, b) => a - b)).toEqual([13, CHUN]);
    expect(o.discard.some((x) => [13, CHUN].includes(kindOf(x)))).toBe(false);
    t.act(0, { type: 'kita', tile: t.has(0, '7z') });
    const p = t.g.state.hand!.players[0]!;
    expect(p.flowers.map(kindOf)).toEqual([CHUN]);
    expect(kindOf(p.drawn!)).toBe(kindOf(parseTiles('1s')[0]!));
  });
  test('each payment uses the doubles of both players, and the discarder pays more', () => {
    const t = table('wuhan', { hands: ['123m456m55s78s678p', '7z'], flip: '1z', draws: '1p9m' });
    const g = t.g;
    // give seat 0 a call by hand: a real one is tested in play by the simulation
    g.state.hand!.players[0]!.melds.push({ type: 'chi', tiles: parseTiles('678p'), called: parseTiles('6p')[0]!, from: 3 });
    g.state.hand!.players[0]!.hand = [...parseTiles('123m456m55s78s'), ...parseTiles('1p')];
    g.state.hand!.players[0]!.drawn = null;
    g.state.hand!.players[1]!.flowers.push(132);
    const w = { seat: 0, from: 2, tsumo: false, evaluation: wh({ hand: '123m456m55s78s', win: '9s', melds: ['chi:678p'], wild: '2z' })! };
    const due = g.variant.winTransfers(g.state, w, 0, 1).map((x) => x.amount);
    // base 1, dealer ×2, a call and no wild help ×4: 8 from a plain loser, 16 with a Red Dragon down, 16 for the discarder
    expect(due).toEqual([16, 16, 8]);
  });
  test('payments stop at the limit, and go a third over it when everyone reaches it', () => {
    const t = table('wuhan', { flip: '1z' });
    const evaluation = wh({ hand: '111m333m777m9m', win: '9m', melds: ['minkan:2222m'], solo: '77z', tsumo: true, wild: '2z' })!;
    expect(t.g.variant.winTransfers(t.g.state, { seat: 0, from: null, tsumo: true, evaluation }, 0, 1).map((x) => x.amount)).toEqual([400, 400, 400]);
  });
});

test('a hand opened in play wins for what the preview said, each loser paying their own share', () => {
  const t = table('wuhan', { hands: [null, '123m456m55s78s99p1z', '7z'], flip: '1z', draws: '9p4z9s', tail: '3z' });
  t.discard(0, '9p');
  const o = t.options(1);
  if (o?.kind !== 'claim') throw new Error('expected a call');
  t.act(1, { type: 'pon', tiles: o.pon[0]! });
  t.pass();
  t.discard(1, '1z');
  t.pass();
  const view = projectView(t.g, 1);
  const wait = waitOutlook(view, view.hand).find((w) => w.kind === 26)!;
  expect(wait.ron).toMatchObject({ valid: true, basePoints: 4 });
  t.act(2, { type: 'kita', tile: t.has(2, '7z') });
  t.discard(2, '3z');
  t.pass();
  t.discard(3, '9s');
  t.act(1, { type: 'ron' });
  t.pass();
  const win = t.g.state.hand!.wins[0]!;
  expect(win.evaluation).toMatchObject(wait.ron!);
  // a call and no wild help make 4: the dealer doubles it, so does a Red Dragon laid down, and so does discarding
  expect(win.transfers.map((x) => [x.from, x.amount])).toEqual([[0, 8], [2, 8], [3, 8]]);
  // nobody but the winner gains, and the next deal is theirs
  expect(t.g.state.lastResult!.deltas).toEqual([-8, 24, -8, -8]);
  for (const d of t.g.decisions()) t.act(d.seat, { type: 'continue' });
  expect(t.g.state.dealer).toBe(1);
});

test('hints score wild hands from public facts only', () => {
  const t = table('hangzhou', { hands: ['123m456m789p234s5z'], draws: '1z' });
  const view = projectView(t.g, 0);
  const waits = waitOutlook(view, parseTiles('123m456m789p234s5z'));
  expect(waits).toHaveLength(34);
  expect(waits.every((w) => w.tsumo?.basePoints === 2 && !w.ron)).toBe(true);
  expect(previewWin(view, { concealed: parseTiles('123m456m789p234s5z'), kind: 27, tsumo: true, proposedDiscards: [HAKU] })!.basePoints).toBe(4);
});
