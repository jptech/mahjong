/**
 * Regression tests for a batch of rules fixes:
 *   1. riichi `abortiveDraws` does not control triple ron (its own option does)
 *   2. multi-win 'upToTwo' caps a triple ron at the two claimants closest to the discarder
 *   3. agari-yame never ends the game after an abortive draw
 *   4. Sichuan kong refund (退税) skips income already passed on by call transfer (呼叫转移)
 *   5. riichi Blessing of Man as mangan is a limit: max(mangan, the hand without it)
 *   6. riichi liability (pao) counts concealed kans among the dragon / wind sets
 *
 * Settlement cases drive a real Game whose wall is stacked after the deal (see `rig`).
 */
import { describe, expect, test } from 'bun:test';
import {
  buildContext,
  Game,
  kindOf,
  parseKinds,
  parseTiles,
  riichi,
  scoreHand,
  type HandResult,
  type HandSpec,
  type Seat,
  type TileId,
  type WinContext,
} from '../src/index.ts';
import { tailPosition } from '../src/core/game.ts';

// ───────────────────────────── helpers ─────────────────────────────

interface RigSpec {
  /** Concealed tiles per seat, as currently dealt (the riichi dealer already holds 14). */
  hands: [string, string, string, string];
  /** Next live draws, in order. */
  draws?: string;
  /** Replacement (tail) draws, in order. */
  tail?: string;
  /** First dora indicator (riichi). */
  dora?: string;
}

/**
 * Replace the freshly dealt hands and restack the wall so the hand plays out as scripted. Must be
 * called right after `start()` (before any `decisions()` call) so no cached options are stale.
 */
function rig(g: Game, spec: RigSpec): void {
  const h = g.state.hand!;
  const used = new Set<TileId>();
  const hands = spec.hands.map((s) => parseTiles(s, used));
  const draws = parseTiles(spec.draws ?? '', used);
  const tail = parseTiles(spec.tail ?? '', used);
  const dora = parseTiles(spec.dora ?? '', used);
  hands.forEach((ts, s) => expect(ts.length).toBe(h.players[s]!.hand.length));
  const n = h.wall.length;
  const wall: (TileId | undefined)[] = new Array(n);
  let pos = 0;
  for (const ts of hands) for (const t of ts) wall[pos++] = t;
  expect(pos).toBe(h.head);
  for (const t of draws) wall[pos++] = t;
  tail.forEach((t, k) => (wall[tailPosition(n, k)] = t));
  if (dora.length) wall[n - 6] = dora[0]!;
  const rest = h.wall.filter((t) => !used.has(t));
  for (let i = 0; i < n; i++) if (wall[i] === undefined) wall[i] = rest.shift()!;
  h.wall = wall as TileId[];
  hands.forEach((ts, s) => {
    const p = h.players[s]!;
    p.hand = ts.slice();
    if (p.drawn !== null) p.drawn = ts.at(-1)!;
  });
}

/** A tile of the given kind (notation like "5p") from a seat's concealed hand. */
function tileOf(g: Game, seat: Seat, notation: string): TileId {
  const k = parseKinds(notation)[0]!;
  const t = g.state.hand!.players[seat]!.hand.find((x) => kindOf(x) === k);
  if (t === undefined) throw new Error(`seat ${seat} holds no ${notation}`);
  return t;
}

function ackAll(g: Game): void {
  for (let s = 0; s < 4; s++) g.act(s, { type: 'continue' });
}

const total = (g: Game) => g.state.points.reduce((a, b) => a + b, 0) + g.state.pot;

// ───────────────────────────── 1 + 2: multiple ron ─────────────────────────────

/**
 * Dealer (seat 0) throws 7z; seat 1 draws 5p and throws it. Seats 2, 3 and 0 can all ron on 5p:
 *   seat 2  345m 567m 345s 88s 4(5)6p        tanyao, 40 fu          1,300
 *   seat 3  456m 678s 567s 22p (5)67p        tanyao + pinfu         2,000
 *   seat 0  234m 678m 234s 66s 34(5)p        tanyao + pinfu (dealer) 2,900
 * In turn order from the discarder that is 2, 3, 0, so the dealer is the third claimant.
 */
function tripleRon(opts: Record<string, string | boolean>): Game {
  const g = Game.create({ variant: 'riichi', opts }, 'triple-ron');
  g.start();
  rig(g, {
    hands: ['234m678m234s66s34p7z', '1199m1199p1199s1z', '345m567m345s88s46p', '456m678s567s22p67p'],
    draws: '5p',
    dora: '3z',
  });
  g.act(0, { type: 'discard', tile: tileOf(g, 0, '7z') });
  g.act(1, { type: 'discard', tile: tileOf(g, 1, '5p') });
  const ronSeats = g
    .decisions()
    .filter((d) => d.options.kind === 'claim' && d.options.ron)
    .map((d) => d.seat)
    .sort();
  expect(ronSeats).toEqual([0, 2, 3]);
  for (const s of [2, 3, 0]) g.act(s, { type: 'ron' });
  return g;
}

describe('multiple ron (issues 1 and 2)', () => {
  test('upToTwo without triple-ron abort: only the two claimants closest to the discarder win', () => {
    const g = tripleRon({ tripleRonAbort: false });
    const r = g.state.lastResult!;
    expect(r.kind).toBe('win');
    expect(r.wins.map((w) => w.seat)).toEqual([2, 3]);
    expect(r.wins.every((w) => w.from === 1)).toBe(true);
    // the discarder pays exactly the two wins; the ignored third claimant (dealer) is untouched
    expect(r.deltas).toEqual([0, -3300, 1300, 2000]);
    expect(r.dealerRepeats).toBe(false);
    expect(total(g)).toBe(100000);
  });

  test('upToTwo with triple-ron abort (default): the hand is aborted', () => {
    const r = tripleRon({}).state.lastResult!;
    expect(r.kind).toBe('abortive');
    expect(r.abortive).toBe('sanchahou');
    expect(r.wins).toEqual([]);
  });

  test('triple-ron abort does not depend on the abortive-draws option', () => {
    const r = tripleRon({ abortiveDraws: false, tripleRonAbort: true }).state.lastResult!;
    expect(r.kind).toBe('abortive');
    expect(r.abortive).toBe('sanchahou');
  });

  test('head bump: only the first claimant after the discarder wins', () => {
    const r = tripleRon({ multiRon: 'headBump' }).state.lastResult!;
    expect(r.kind).toBe('win');
    expect(r.wins.map((w) => w.seat)).toEqual([2]);
  });

  test('the abortive-draws option description no longer claims to cover triple ron', () => {
    const def = riichi.optionDefs.find((d) => d.key === 'abortiveDraws')!;
    expect(def.description).not.toMatch(/triple ron[.,]?$/i);
    expect(def.description).toMatch(/own option/);
  });
});

// ───────────────────────────── 3: agari-yame ─────────────────────────────

const OTHERS = ['2233445566778m', '2233445566778p', '2233445566778s'] as const;

/** East 4 (all-last of an East-only game) with seat 3 dealing. */
function allLast(points: number[], dealerHand: string, opts: Record<string, string | boolean> = {}): Game {
  const g = Game.create({ variant: 'riichi', opts: { length: 'east', ...opts } }, 'all-last', { points });
  g.state.handNumber = 3;
  g.state.dealer = 3;
  g.start();
  rig(g, { hands: [OTHERS[0], OTHERS[1], OTHERS[2], dealerHand] });
  return g;
}

const LEADING = [20000, 20000, 20000, 40000];
const KYUUSHU = '19m19p19s12345z888m'; // eleven different terminals and honors
const TENHOU = '123m456p789s11122z'; // complete on the deal

describe('agari-yame (issue 3)', () => {
  test('an abortive draw in all-last does not end the game even with the dealer leading', () => {
    const g = allLast(LEADING, KYUUSHU);
    g.act(3, { type: 'kyuushu' });
    expect(g.state.lastResult!.kind).toBe('abortive');
    ackAll(g);
    expect(g.over).toBe(false);
    // the hand is replayed: same dealer and hand number, one more honba
    const h = g.state.hand!;
    expect([h.dealer, h.handNumber, h.honba]).toEqual([3, 3, 1]);
  });

  test('a dealer win in all-last while leading still ends the game', () => {
    const g = allLast([25000, 25000, 25000, 25000], TENHOU);
    g.act(3, { type: 'tsumo' });
    ackAll(g);
    expect(g.over).toBe(true);
    expect(g.state.standings![0]!.seat).toBe(3);
  });

  test('dealer tenpai at an exhaustive draw in all-last while leading ends the game; abortive does not', () => {
    const base: HandResult = {
      kind: 'exhaustive',
      wins: [],
      tenpai: [3],
      revealed: [],
      transfers: [],
      notes: [],
      deltas: [0, 0, 0, 0],
      points: LEADING,
      dealerRepeats: true,
    };
    expect(riichi.advance(allLast(LEADING, KYUUSHU).state, base).over).toBe(true);
    const abortive: HandResult = { ...base, kind: 'abortive', abortive: 'suufon', tenpai: [] };
    const s = allLast(LEADING, KYUUSHU).state;
    expect(riichi.advance(s, abortive).over).toBe(false);
    expect([s.dealer, s.handNumber, s.honba]).toEqual([3, 3, 1]);
  });
});

// ───────────────────────────── 4: Sichuan call transfer vs kong refund ─────────────────────────────

/**
 * Seat 0 deals with 1111m and 555m (missing suit: sou). It draws 1p and makes a concealed kong of
 * 1m (group 1, 20 from each of seats 1-3), draws 5m from the tail and makes a second concealed kong
 * (group 2), draws 4s from the tail and must throw it. Seat 1 (123456789p 11s 23s) wins on it —
 * Cannon after a Kong — so with call transfer it takes group 2's 60. Everyone else then just throws
 * what they draw until the wall is empty; seat 0 (2m 8m 1p 3p 6p 7p 9p) ends not ready.
 */
function kongCannonThenDraw(callTransfer: boolean): Game {
  const g = Game.create({ variant: 'sichuan', opts: { exchangeThree: false, callTransfer } }, 'call-transfer');
  g.start();
  rig(g, {
    hands: ['1111m555m28m369p7p', '123456789p11s23s', '346679m2357899s', '234667899m4477p'],
    draws: '1p',
    tail: '5m4s',
  });
  const suits = [2, 0, 1, 2] as const;
  for (let s = 0; s < 4; s++) g.act(s, { type: 'dingque', suit: suits[s]! });
  g.act(0, { type: 'ankan', kind: parseKinds('1m')[0]! });
  g.act(0, { type: 'ankan', kind: parseKinds('5m')[0]! });
  g.act(0, { type: 'discard', tile: tileOf(g, 0, '4s') });
  expect(g.decisions().map((d) => d.seat)).toEqual([1]);
  g.act(1, { type: 'ron' });
  expect(g.state.hand!.wins[0]!.evaluation.items.map((i) => i.key)).toContain('kong_cannon');

  // play out the rest of the hand: throw the drawn tile, pass every claim
  let guard = 0;
  while (g.state.hand!.phase.t !== 'handEnd') {
    const d = g.decisions()[0]!;
    const o = d.options;
    if (o.kind === 'turn') {
      const p = g.state.hand!.players[d.seat]!;
      g.act(d.seat, { type: 'discard', tile: p.drawn !== null && o.discard.includes(p.drawn) ? p.drawn : o.discard[0]! });
    } else if (o.kind === 'claim') g.act(d.seat, { type: 'pass' });
    else throw new Error(`unexpected ${o.kind}`);
    if (++guard > 1000) throw new Error('runaway hand');
  }
  const r = g.state.lastResult!;
  expect(r.kind).toBe('exhaustive');
  expect(r.wins.map((w) => w.seat)).toEqual([1]);
  expect(r.tenpai).not.toContain(0);
  expect(total(g)).toBe(4000);
  return g;
}

describe('Sichuan kong refund after call transfer (issue 4)', () => {
  test('income already passed on by call transfer is not refunded again', () => {
    const g = kongCannonThenDraw(true);
    const r = g.state.lastResult!;
    const callTransfer = r.wins[0]!.transfers.filter((t) => t.reason === 'call transfer');
    expect(callTransfer).toEqual([{ from: 0, to: 1, amount: 60, reason: 'call transfer', group: 2 }]);
    // only the first kong (group 1) is still held by seat 0, so only it is refunded
    const refunds = r.transfers.filter((t) => t.reason === 'kong refund');
    expect(refunds.map((t) => [t.from, t.to, t.amount])).toEqual([
      [0, 1, 20],
      [0, 2, 20],
      [0, 3, 20],
    ]);
    // seat 0 never gives back more kong income than it received
    const income = g.state.hand!.transfers.filter((t) => t.to === 0 && t.reason === 'kong').reduce((a, t) => a + t.amount, 0);
    const givenBack = [...callTransfer, ...refunds].reduce((a, t) => a + t.amount, 0);
    expect(income).toBe(120);
    expect(givenBack).toBe(120);
  });

  test('without call transfer the not-ready kong-maker refunds both kongs', () => {
    const r = kongCannonThenDraw(false).state.lastResult!;
    expect(r.wins[0]!.transfers.some((t) => t.reason === 'call transfer')).toBe(false);
    const refunds = r.transfers.filter((t) => t.reason === 'kong refund');
    expect(refunds.length).toBe(6);
    expect(refunds.reduce((a, t) => a + t.amount, 0)).toBe(120);
  });
});

// ───────────────────────────── 5: Blessing of Man as mangan ─────────────────────────────

const NON_DEALER = { seatWind: 1, roundWind: 0, renhou: true } as const;
const MANGAN = { renhou: 'mangan' } as const;
// 234m 678p 456s 1(2)3s 99p — no yaku of its own; 2m is dora with a 1m indicator.
const KANCHAN = { hand: '234m678p456s13s99p', win: '2s' };

function rs(spec: HandSpec) {
  const r = scoreHand(spec);
  if (!r) throw new Error('not a complete hand');
  return { r, keys: r.items.map((i) => i.key) };
}

describe('Blessing of Man as mangan (issue 5)', () => {
  test('on a hand with no other yaku it is a mangan: 8,000, scored on its own', () => {
    const { r, keys } = rs({ ...KANCHAN, ...NON_DEALER, opts: MANGAN });
    expect([r.valid, r.basePoints, r.value, r.title]).toEqual([true, 2000, 8000, 'Mangan']);
    expect(keys).toEqual(['renhou']);
    expect(r.summary).toEqual({ han: 5 });
  });

  test('it does not add dora: still 8,000 with a dora in hand (was 6 han, 12,000)', () => {
    const { r, keys } = rs({ ...KANCHAN, ...NON_DEALER, dora: '1m', opts: MANGAN });
    expect(r.value).toBe(8000);
    expect(keys).toEqual(['renhou']);
  });

  test('it does not add to other yaku: tanyao + pinfu (2,000) becomes a mangan, not 7 han', () => {
    const spec = { hand: '234m678p456s23s88p', win: '4s', ...NON_DEALER };
    expect(rs(spec).r.value).toBe(2000);
    const { r, keys } = rs({ ...spec, opts: MANGAN });
    expect(r.value).toBe(8000);
    expect(keys).toEqual(['renhou']);
  });

  test('a hand worth more on its own keeps its own value (baiman, not kazoe)', () => {
    // 123m 456m 789m (2)34m 55m: chinitsu 6 + ittsuu 2 + pinfu 1 = 9 han → baiman 16,000.
    const spec = { hand: '123456789m34m55m', win: '2m', ...NON_DEALER };
    const plain = rs(spec);
    const { r, keys } = rs({ ...spec, opts: MANGAN });
    expect(r.value).toBe(16000);
    expect(r.value).toBe(plain.r.value);
    expect(keys).not.toContain('renhou');
    expect(r.title).toBe('Baiman');
  });

  test('on equal value the regular reading is shown (closed honitsu + chun, 4 han 40 fu = mangan: 20+10+4 (888m)+4 (777z by ron)+2 (East pair))', () => {
    const { r, keys } = rs({ hand: '123m456m888m11z77z', win: '7z', ...NON_DEALER, opts: MANGAN });
    expect(r.value).toBe(8000);
    expect(keys).toEqual(expect.arrayContaining(['honitsu', 'yakuhai_chun']));
    expect(keys).not.toContain('renhou');
  });

  test('the yakuman setting is unchanged: a yakuman on its own, without dora', () => {
    const { r, keys } = rs({ ...KANCHAN, ...NON_DEALER, dora: '1m', opts: { renhou: 'yakuman' } });
    expect([r.summary.yakuman, r.value]).toEqual([1, 32000]);
    expect(keys).toEqual(['renhou']);
    // and it beats a baiman hand
    expect(rs({ hand: '123456789m34m55m', win: '2m', ...NON_DEALER, opts: { renhou: 'yakuman' } }).r.value).toBe(32000);
  });
});

// ───────────────────────────── 6: liability with concealed kans ─────────────────────────────

/** Evaluate under riichi with the melds' discarders set explicitly (null = leave as parsed). */
function evalWithFroms(spec: HandSpec, froms: (Seat | null)[]) {
  const g = Game.create({ variant: 'riichi', opts: spec.opts ?? {} }, 'pao');
  g.start();
  const ctx: WinContext = buildContext(spec);
  ctx.melds.forEach((m, i) => {
    const f = froms[i];
    if (f !== null && f !== undefined && m.type !== 'ankan') m.from = f;
  });
  const ev = riichi.evaluate(g.state, ctx)!;
  return { g, ev };
}

// Winner sits South (seat 1); buildContext makes a ron come from seat 3.
const WINNER = { seat: 1, seatWind: 1, roundWind: 0 } as const;
const DRAGONS = { hand: '123m4p', win: '4p', ...WINNER };

describe('liability with concealed kans (issue 6)', () => {
  test('concealed kan of haku, then hatsu and chun called: the chun discarder is liable', () => {
    const { ev } = evalWithFroms({ ...DRAGONS, melds: ['ankan:5555z', 'pon:666z', 'pon:777z'] }, [null, 2, 0]);
    expect(ev.items.map((i) => i.key)).toContain('daisangen');
    expect(ev.extra).toMatchObject({ paoSeat: 0, paoMult: 1 });
  });

  test('a concealed kan in the middle still counts as one of the sets', () => {
    const { ev } = evalWithFroms({ ...DRAGONS, melds: ['pon:555z', 'ankan:6666z', 'pon:777z'] }, [2, null, 0]);
    expect(ev.extra).toMatchObject({ paoSeat: 0, paoMult: 1 });
  });

  test('no liability when the completing set is a concealed kan', () => {
    const { ev } = evalWithFroms({ ...DRAGONS, melds: ['pon:555z', 'pon:666z', 'ankan:7777z'] }, [2, 0, null]);
    expect(ev.items.map((i) => i.key)).toContain('daisangen');
    expect(ev.extra?.['paoSeat']).toBeUndefined();
  });

  test('no liability when the third dragon set is concealed in hand', () => {
    const { ev } = evalWithFroms({ hand: '777z123m4p', win: '4p', ...WINNER, melds: ['pon:555z', 'pon:666z'] }, [2, 0]);
    expect(ev.items.map((i) => i.key)).toContain('daisangen');
    expect(ev.extra?.['paoSeat']).toBeUndefined();
  });

  test('big four winds with a concealed kan among the first three: the fourth feeder is liable (double)', () => {
    const { ev } = evalWithFroms(
      { hand: '1m', win: '1m', ...WINNER, melds: ['ankan:1111z', 'pon:222z', 'pon:333z', 'pon:444z'] },
      [null, 2, 3, 0],
    );
    expect(ev.items.map((i) => i.key)).toContain('daisuushii');
    expect(ev.extra).toMatchObject({ paoSeat: 0, paoMult: 2 });
  });

  test('settlement: on a self-draw the liable player pays the whole yakuman', () => {
    const { g, ev } = evalWithFroms({ ...DRAGONS, tsumo: true, melds: ['ankan:5555z', 'pon:666z', 'pon:777z'] }, [null, 2, 0]);
    const t = riichi.winTransfers(g.state, { seat: 1, from: null, tsumo: true, evaluation: ev }, 0, 1);
    expect(t).toEqual([{ from: 0, to: 1, amount: 32000, reason: 'pao' }]);
  });

  test('settlement: on a ron by someone else the discarder and the liable player split it', () => {
    const { g, ev } = evalWithFroms({ ...DRAGONS, melds: ['ankan:5555z', 'pon:666z', 'pon:777z'] }, [null, 2, 0]);
    const t = riichi.winTransfers(g.state, { seat: 1, from: 3, tsumo: false, evaluation: ev }, 0, 1);
    expect(t.map((x) => [x.from, x.amount, x.reason])).toEqual([
      [3, 16000, 'ron'],
      [0, 16000, 'pao'],
    ]);
  });
});
