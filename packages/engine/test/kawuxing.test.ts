/** Xiangyang Kawuxing: scoring, hands laid open, who pays what, and what stays hidden. */
import { describe, expect, test } from 'bun:test';
import {
  countIds, Game, HIDDEN, kindOf, parseKinds, projectView, redactEvent, Rng, scoreHand, shanten, stackWall, tileToString,
  type Action, type GameEvent, type HandSpec, type OptionValue, type RulesetConfig, type Seat, type TileId, type TurnOptions, type WallSpec,
} from '../src/index.ts';

const score = (spec: HandSpec) => scoreHand({ variant: 'kawuxing', ...spec });
const keys = (spec: HandSpec) => score(spec)!.items.map((i) => i.key);
const worth = (spec: HandSpec) => score(spec)!.summary.times;

describe('scoring', () => {
  test('a plain hand is worth one, and the pair can be anything', () => {
    expect(keys({ hand: '123789p234678s5z', win: '5z' })).toEqual(['basic']);
    expect(score({ hand: '123789p234678s5z', win: '5z' })).toMatchObject({ valid: true, title: 'Basic hand', basePoints: 1, grade: 0 });
  });
  test('Five Star is a 5 between a 4 and a 6, in any reading of the hand', () => {
    const gap = { hand: '123p22789s666z46p', win: '5p' };
    expect(keys(gap)).toEqual(['five_star']);
    expect(worth(gap)).toBe(4);
    expect(worth({ ...gap, opts: { fiveStar: 2 } })).toBe(2);
    // the source's own examples: 4556, 2245667 and 2245556 all win on a 5 as Five Star
    expect(keys({ hand: '123789p111s4556s', win: '5s' })).toContain('five_star');
    expect(keys({ hand: '111789p2245667s', win: '5s' })).toContain('five_star');
    expect(keys({ hand: '111789p2245556s', win: '5s' })).toEqual(['five_star', 'hidden_fourth']);
    // a 5 at the end of a run or in the pair is not
    expect(keys({ hand: '123789p222s3466s', win: '5s' })).toEqual(['basic']);
    expect(keys({ hand: '123789p222678s5s', win: '5s' })).toEqual(['basic']);
  });
  test('the fourth copy counts more when the other three are hidden', () => {
    const shape = { hand: '34p789p22s', melds: ['pon:222p', 'pon:555z'] };
    expect(keys({ ...shape, win: '2p' })).toEqual(['open_fourth']);
    expect(worth({ ...shape, win: '2p' })).toBe(2);
    expect(keys({ hand: '22234p789p22s', melds: ['pon:555z'], win: '2p' })).toEqual(['hidden_fourth']);
    expect(worth({ hand: '22234p789p22s', melds: ['pon:555z'], win: '2p' })).toBe(4);
    // four of another kind in the hand are not the winning tile
    expect(keys({ hand: '222234p78p22s', melds: ['pon:555z'], win: '9p' })).toEqual(['basic']);
  });
  test('seven pairs with one or two fours, and no bonus for the fourth or for one suit', () => {
    const at = (hand: string, win: string) => [keys({ hand, win })[0], worth({ hand, win })];
    expect(at('1122p3344s55667z', '7z')).toEqual(['pairs', 4]);
    expect(at('1111p3344s55667z', '7z')).toEqual(['luxury', 8]);
    expect(at('1111p3333s55667z', '7z')).toEqual(['double_luxury', 16]);
    expect(keys({ hand: '1111p3344s55667z', win: '7z' })).toEqual(['luxury']);
    expect(keys({ hand: '111p334477s5566z', win: '1p' })).toEqual(['luxury']);
    expect(keys({ hand: '1122335577994p', win: '4p' })).toEqual(['pairs']);
  });
  test('pungs, one tile in hand, dragons and one suit', () => {
    expect(keys({ hand: '222p888p333s5s', melds: ['pon:111s'], win: '5s' })).toEqual(['all_pungs']);
    expect(keys({ hand: '5s', melds: ['pon:111s', 'pon:222p', 'ankan:8888p', 'pon:333s'], win: '5s' })).toEqual(['one_in_hand']);
    expect(keys({ hand: '55566677z12p456s', win: '3p' })).toEqual(['little_dragons']);
    expect(keys({ hand: '555666777z12p55s', win: '3p' })).toEqual(['big_dragons']);
    expect(keys({ hand: '1112345678889p', win: '9p' })).toEqual(['pure']);
    expect(worth({ hand: '1112345678889p', win: '9p' })).toBe(4);
  });
  test('how the tile came doubles, each once', () => {
    const hand = '123789p234678s5z';
    for (const [flag, key] of [['rinshan', 'kong_draw'], ['haitei', 'last_tile']] as const) {
      expect(keys({ hand, win: '5z', tsumo: true, [flag]: true })).toEqual([key]);
    }
    for (const [flag, key] of [['afterKanDiscard', 'kong_discard'], ['chankan', 'rob_kong']] as const) {
      expect(keys({ hand, win: '5z', [flag]: true })).toEqual([key]);
    }
    expect(worth({ hand, win: '5z', tsumo: true, rinshan: true, haitei: true })).toBe(4);
    // the last discard is nothing special here
    expect(keys({ hand, win: '5z', houtei: true })).toEqual(['basic']);
  });
  test('the limit stops everything but Double Luxury Seven Pairs', () => {
    const big = { hand: '1111p3333s55667z', win: '7z' };
    expect(score({ ...big, reveal: true })).toMatchObject({ basePoints: 16, title: '×16 limit' });
    expect(score({ hand: '555666777z46p55s', win: '5p' })).toMatchObject({ basePoints: 8, title: '×8 limit', grade: 3 });
    expect(score({ hand: '555666777z46p55s', win: '5p', opts: { cap: 32 } })).toMatchObject({ basePoints: 32, title: '×32' });
    expect(score({ ...big, opts: { cap: 32 }, reveal: true })!.basePoints).toBe(32);
  });
  test('two to win: a plain hand must be drawn, unless it lies open', () => {
    const spec = { hand: '123789p234678s5z', win: '5z', opts: { discardMinimum: true } };
    expect(score(spec)).toMatchObject({ valid: false, invalidReason: 'Needs a ×2 hand to win on a discard' });
    expect(score({ ...spec, tsumo: true })!.valid).toBe(true);
    expect(score({ ...spec, reveal: true })!.valid).toBe(true);
  });
});

// ───────────────────────────── at the table ─────────────────────────────

const config = (opts: Record<string, OptionValue> = {}): RulesetConfig => ({ variant: 'kawuxing', opts });
function deal(spec: WallSpec, opts: Record<string, OptionValue> = {}): Game {
  const g = Game.create(config(opts), 'kwx', { walls: [stackWall(config(opts), spec)] });
  g.start();
  return g;
}
const has = (g: Game, seat: Seat, k: string): TileId => {
  const t = g.hand.players[seat]!.hand.filter((x) => kindOf(x) === parseKinds(k)[0]);
  const { drawn } = g.hand.players[seat]!;
  return drawn !== null && t.includes(drawn) ? drawn : t[0]!;
};
/** Throw a tile, and let everybody pass unless `claim` says otherwise. */
function throwTile(g: Game, seat: Seat, k: string, reveal = false, claims: Partial<Record<Seat, Action>> = {}): GameEvent[] {
  const events = g.act(seat, { type: 'discard', tile: has(g, seat, k), ...(reveal ? { reveal: true } : {}) });
  for (let d = g.decisions()[0]; g.hand.phase.t === 'claim' && d; d = g.decisions()[0]) events.push(...g.act(d.seat, claims[d.seat] ?? { type: 'pass' }));
  return events;
}
const turn = (g: Game, seat: Seat): TurnOptions => {
  const o = g.optionsFor(seat);
  if (o?.kind !== 'turn') throw new Error('expected a turn');
  return o;
};
const paid = (g: Game) => g.state.lastResult!.deltas;
/** Ready on 3p and 6p, for one point. */
const READY = '45789p11234678s';
/** Ready on the same tiles. */
const CLOSED = '45789p23456799s';
/** No pair and far from ready: these two never claim anything. */
const IDLE = ['124689p13579s67z', '135678p35689s67z'];

describe('laying the hand open', () => {
  test('is offered for the discards that leave the hand ready, and for no others', () => {
    const g = deal({ hands: [READY], draws: '5z' });
    const o = turn(g, 0);
    expect(o.reveal!.map(kindOf)).toEqual(parseKinds('5z'));
    expect(o.riichi).toEqual([]);
    expect(() => g.act(0, { type: 'discard', tile: has(g, 0, '1s'), reveal: true })).toThrow('reveal');
    expect(() => g.act(0, { type: 'discard', tile: has(g, 0, '5z'), riichi: true })).toThrow('riichi');
  });
  test('needs twelve tiles left in the wall', () => {
    const g = deal({ hands: [READY, ...IDLE] });
    const offered: [number, boolean][] = [];
    while (g.hand.phase.t === 'turn') {
      const { seat } = g.hand.phase;
      if (seat === 0) offered.push([g.remainingLive(), turn(g, 0).reveal!.length > 0]);
      throwTile(g, seat, tileToString(g.hand.players[seat]!.drawn!));
    }
    expect(offered.slice(-5)).toEqual([[14, true], [11, false], [8, false], [5, false], [2, false]]);
  });
  test('locks the hand: the draw goes back, no pungs, and the option is gone', () => {
    const g = deal({ hands: [READY, ...IDLE], draws: '5z1s7z9s' });
    throwTile(g, 0, '5z', true);
    // seat 0 holds a pair of 1s, but an open hand calls no pung
    g.act(1, { type: 'discard', tile: has(g, 1, '1s') });
    expect(g.hand.phase).toMatchObject({ t: 'turn', seat: 2 });
    throwTile(g, 2, '7z');
    const o = turn(g, 0);
    expect(o.discard.map((t) => tileToString(t))).toEqual(['9s']);
    expect(o.reveal).toEqual([]);
  });
  test('a concealed kong stays allowed while the waits are the same', () => {
    const at = (hand: string, kind: string) => {
      const g = deal({ hands: [hand, ...IDLE], draws: `9p7z7z${kind}` });
      throwTile(g, 0, '9p', true);
      throwTile(g, 1, '7z');
      throwTile(g, 2, '7z');
      return turn(g, 0).ankan;
    };
    expect(at('45p11234678s555z', '5z')).toEqual(parseKinds('5z'));
    // 2223 waits on 1, 3 and 4; without the three 2s only the 3 is left
    expect(at('789p2223678s555z', '2s')).toEqual([]);
  });
  test('a discarded fourth tile can be konged from an open hand', () => {
    const g = deal({ hands: ['45p11234678s555z', ...IDLE], draws: '9p5z' });
    throwTile(g, 0, '9p', true);
    g.act(1, { type: 'discard', tile: has(g, 1, '5z') });
    expect(g.optionsFor(0)).toMatchObject({ kind: 'claim', minkan: true, pon: [], ron: false });
    const e = g.act(0, { type: 'minkan' });
    expect(e.flatMap((x) => (x.type === 'payment' ? x.transfers : []))).toEqual([{ from: 1, to: 0, amount: 4, reason: 'kong' }]);
    expect(projectView(g, 1).players[0]!.reveal!.tiles.map(kindOf)).toEqual(parseKinds('45p11234678s'));
  });
  test('can follow a pung, which the tile drawn later may raise to a kong', () => {
    const g = deal({ hands: ['459p11234678s55z', ...IDLE], draws: '9p5z7z7z5z' });
    throwTile(g, 0, '9p');
    const pair = g.hand.players[0]!.hand.filter((t) => kindOf(t) === parseKinds('5z')[0]);
    throwTile(g, 1, '5z', false, { 0: { type: 'pon', tiles: [pair[0]!, pair[1]!] } });
    expect(turn(g, 0).reveal!.map(kindOf)).toEqual(parseKinds('9p'));
    throwTile(g, 0, '9p', true);
    throwTile(g, 1, '7z');
    throwTile(g, 2, '7z');
    expect(turn(g, 0).kakan.map((t) => tileToString(t))).toEqual(['5z']);
    const e = g.act(0, { type: 'kakan', tile: turn(g, 0).kakan[0]! });
    expect(e.flatMap((x) => (x.type === 'payment' ? x.transfers.map((t) => t.amount) : []))).toEqual([2, 2]);
  });
  test('a win passed up is blocked until the next discard', () => {
    const g = deal({ hands: [READY, ...IDLE], draws: '5z3p6p9s3p' });
    throwTile(g, 0, '5z', true);
    g.act(1, { type: 'discard', tile: has(g, 1, '3p') });
    expect(g.optionsFor(0)).toMatchObject({ kind: 'claim', ron: true });
    g.act(0, { type: 'pass' });
    g.act(2, { type: 'discard', tile: has(g, 2, '6p') });
    expect(g.hand.phase).toMatchObject({ t: 'turn', seat: 0 });
    throwTile(g, 0, '9s');
    g.act(1, { type: 'discard', tile: has(g, 1, '3p') });
    expect(g.optionsFor(0)).toMatchObject({ kind: 'claim', ron: true });
  });
});

describe('what everybody can see', () => {
  test('exactly the open hand and its waits, and never the tile drawn since', () => {
    const g = deal({ hands: [READY, ...IDLE], draws: '5z7z7z9s' });
    expect(projectView(g, 1).players.every((p) => !('reveal' in p))).toBe(true);
    const hand = g.hand.players[0]!.hand.filter((t) => t !== has(g, 0, '5z')).sort((a, b) => a - b);
    const shown = throwTile(g, 0, '5z', true).find((e) => e.type === 'discard')!;
    for (const seat of [0, 1, 2, null]) {
      expect(redactEvent(shown, seat)).toMatchObject({ reveal: hand });
      const v = projectView(g, seat);
      expect(v.players[0]!.reveal).toEqual({ discardIndex: 0, tiles: hand, waits: parseKinds('36p') });
      expect('reveal' in v.players[1]! || 'reveal' in v.players[2]!).toBe(false);
    }
    throwTile(g, 1, '7z');
    const last = throwTile(g, 2, '7z');
    const drawn = g.hand.players[0]!.drawn!;
    expect(tileToString(drawn)).toBe('9s');
    for (const seat of [1, 2, null]) {
      const v = projectView(g, seat);
      expect(v.players[0]!).toMatchObject({ handCount: 14, hasDrawn: true });
      expect(v.players[0]!.reveal!.tiles).toEqual(hand);
      expect(last.map((e) => redactEvent(e, seat)).flatMap((e) => (e.type === 'draw' ? [e.tile] : []))).toEqual([HIDDEN]);
      // no number in the view is the drawn tile, or a tile from a hand that is still closed
      const numbers = new Set((JSON.stringify([v.hand, v.drawn, v.players.map((p) => [p.reveal, p.melds, p.discards.map((d) => d.tile)])]).match(/\d+/g) ?? []).map(Number));
      expect(numbers.has(drawn)).toBe(false);
      for (const other of [1, 2]) if (other !== seat) for (const t of g.hand.players[other]!.hand) expect(numbers.has(t)).toBe(false);
    }
  });
  test('the open hand is in the result, whoever wins', () => {
    const g = deal({ hands: [READY, CLOSED, IDLE[0]], draws: '5z6p' });
    throwTile(g, 0, '5z', true);
    g.act(1, { type: 'tsumo' });
    expect(g.state.lastResult!.revealed.map((r) => r.seat)).toEqual([0, 1]);
  });
});

describe('payments', () => {
  test('between closed hands only the discarder pays', () => {
    const g = deal({ hands: [READY, ...IDLE], draws: '5z3p' });
    throwTile(g, 0, '5z');
    throwTile(g, 1, '3p', false, { 0: { type: 'ron' } });
    expect(paid(g)).toEqual([1, -1, 0]);
  });
  test('thrown from a closed hand into an open one: doubled, and for both', () => {
    const g = deal({ hands: [READY, ...IDLE], draws: '5z3p' });
    throwTile(g, 0, '5z', true);
    throwTile(g, 1, '3p', false, { 0: { type: 'ron' } });
    expect(g.state.lastResult!.wins[0]!.transfers.map((t) => [t.from, t.amount, t.reason])).toEqual([[1, 2, 'discard'], [1, 2, 'revealed liability']]);
    expect(paid(g)).toEqual([4, -4, 0]);
  });
  test('a self-draw collects double from each', () => {
    const g = deal({ hands: [READY, ...IDLE], draws: '5z7z7z3p' });
    throwTile(g, 0, '5z', true);
    throwTile(g, 1, '7z');
    throwTile(g, 2, '7z');
    g.act(0, { type: 'tsumo' });
    expect(paid(g)).toEqual([4, -2, -2]);
  });
  test('between two open hands: doubled once, and no liability', () => {
    const g = deal({ hands: [READY, '12355678p12789s', IDLE[0]], draws: '5z5z7z3s' });
    throwTile(g, 0, '5z', true);
    throwTile(g, 1, '5z', true);
    throwTile(g, 2, '7z');
    throwTile(g, 0, '3s', false, { 1: { type: 'ron' } });
    expect(paid(g)).toEqual([-2, 2, 0]);
  });
  test('an open hand also pays double when a closed hand wins', () => {
    const g = deal({ hands: [READY, CLOSED, IDLE[0]], draws: '5z6p' });
    throwTile(g, 0, '5z', true);
    g.act(1, { type: 'tsumo' });
    expect(paid(g)).toEqual([-2, 3, -1]);
  });
  test('the limit covers the doubling too', () => {
    const g = deal({ hands: ['1111p3344s55667z'], draws: '9p7z' });
    throwTile(g, 0, '9p', true);
    throwTile(g, 1, '7z', false, { 0: { type: 'ron' } });
    expect(g.state.lastResult!.wins[0]!.transfers.map((t) => t.amount)).toEqual([8, 8]);
  });
  test('kongs pay at once, and a second in a row doubles', () => {
    const g = deal({ hands: ['111145789p222s6z'], draws: '2s', tail: '6z7z' });
    const amounts = (e: GameEvent[]) => e.flatMap((x) => (x.type === 'payment' ? x.transfers.map((t) => t.amount) : []));
    expect(amounts(g.act(0, { type: 'ankan', kind: parseKinds('1p')[0]! }))).toEqual([2, 2]);
    expect(amounts(g.act(0, { type: 'ankan', kind: parseKinds('2s')[0]! }))).toEqual([4, 4]);
    expect(projectView(g, 0).players.map((p) => p.points)).toEqual([112, 94, 94]);
    // a discard ends the run
    throwTile(g, 0, '7z');
    expect(g.hand.kanStreak).toBeUndefined();
  });
  test('the winner deals next; when two win on one tile, its owner does', () => {
    const one = deal({ hands: [IDLE[0], IDLE[1], READY], draws: '3p' });
    throwTile(one, 0, '3p', false, { 2: { type: 'ron' } });
    const two = deal({ hands: [READY, IDLE[0], CLOSED], draws: '5z3p' });
    throwTile(two, 0, '5z');
    const both = throwTile(two, 1, '3p', false, { 0: { type: 'ron' }, 2: { type: 'ron' } });
    expect(both.filter((e) => e.type === 'win')).toHaveLength(2);
    expect(paid(two)).toEqual([1, -2, 1]);
    for (const [g, dealer] of [[one, 2], [two, 1]] as const) {
      expect(g.state.lastResult!.dealerRepeats).toBe(false);
      for (const seat of [0, 1, 2]) g.act(seat, { type: 'continue' });
      expect(g.hand.dealer).toBe(dealer);
    }
  });
});

describe('a drawn hand', () => {
  /** Everybody throws what they draw, and nobody takes a win. */
  const play = (reveals: Seat[]) => {
    const g = deal({ hands: [READY, CLOSED, IDLE[0]], draws: '7z5z' });
    for (let first = true; g.hand.phase.t === 'turn'; first = false) {
      const { seat } = g.hand.phase;
      const open = !first && reveals.includes(seat) && !g.hand.players[seat]!.reveal;
      throwTile(g, seat, tileToString(g.hand.players[seat]!.drawn!), open);
    }
    return g;
  };
  test('the first to lay a hand open pays each opponent one', () => {
    // seat 1 opens a turn before seat 0
    const g = play([0, 1]);
    expect(g.state.lastResult).toMatchObject({ kind: 'exhaustive', deltas: [1, -2, 1], dealerRepeats: true });
    expect(g.state.lastResult!.revealed.map((r) => r.seat)).toEqual([0, 1]);
  });
  test('with no open hand nobody pays', () => {
    expect(play([]).state.lastResult).toMatchObject({ kind: 'exhaustive', deltas: [0, 0, 0], transfers: [], revealed: [] });
  });
});

/** Plays towards a ready hand, lays most of them open, and takes what it can. */
function eager(g: Game, seat: Seat, rng: Rng): Action {
  const o = g.optionsFor(seat)!;
  if (o.kind === 'claim') {
    if (o.ron) return { type: 'ron' };
    return o.minkan ? { type: 'minkan' } : o.pon.length && rng.next() < 0.5 ? { type: 'pon', tiles: o.pon[0]! } : { type: 'pass' };
  }
  if (o.kind !== 'turn') return { type: 'continue' };
  if (o.tsumo) return { type: 'tsumo' };
  if (o.ankan.length) return { type: 'ankan', kind: o.ankan[0]! };
  if (o.kakan.length) return { type: 'kakan', tile: o.kakan[0]! };
  if (o.reveal!.length && rng.next() < 0.7) return { type: 'discard', tile: rng.pick(o.reveal!), reveal: true };
  const { hand, melds } = g.hand.players[seat]!;
  const after = (t: TileId) => shanten(countIds(hand.filter((x) => x !== t)), melds.length, g.rules.forms);
  return { type: 'discard', tile: o.discard.reduce((best, t) => (after(t) < after(best) ? t : best)) };
}

test('matches with reveals, kongs and draws balance, and replay exactly', () => {
  for (const opts of [{ hands: 16 }, { hands: 8, discardMinimum: true }, { hands: 8, cap: 16 }] as Record<string, OptionValue>[]) {
    const rng = new Rng(JSON.stringify(opts));
    const g = Game.create(config(opts), 'kwx-match');
    g.start();
    const seen = new Set<string>();
    while (!g.state.over) {
      const { seat } = g.decisions()[0]!;
      const a = eager(g, seat, rng);
      seen.add(a.type === 'discard' && a.reveal ? 'reveal' : a.type);
      g.act(seat, a);
      expect(g.state.points.reduce((x, y) => x + y, 0)).toBe(300);
    }
    for (const what of ['reveal', 'ron', 'tsumo', 'ankan']) expect(seen).toContain(what);
    const again = Game.replay(config(opts), 'kwx-match', g.log);
    expect(Bun.deepEquals(again.state, g.state, true)).toBe(true);
  }
});
