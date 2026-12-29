/** Three players from the first deal to final standings, including North timing and tsumo loss. */
import { describe, expect, test } from 'bun:test';
import {
  dealOrder, Game, HIDDEN, IllegalActionError, kindOf, NORTH, parseKinds, parseTiles, projectView,
  redactEvent, scoreHand, seatCount, stackWall, waitOutlook, type RulesetConfig, type WallSpec,
} from '../src/index.ts';

const config: RulesetConfig = { variant: 'sanma', opts: {} };
const ready = '123456p34578s99m';
const northWait = '1122p3344s55664z';
const secondWait = '1122s3344p55774z';

function deal(spec: WallSpec, rules = config): Game {
  const g = Game.create(rules, 'sanma', { walls: [stackWall(rules, spec)] });
  g.start();
  return g;
}

function pass(g: Game): void {
  for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
}

function discard(g: Game, seat: number, riichi = false): void {
  g.act(seat, { type: 'discard', tile: g.hand.players[seat]!.drawn!, riichi });
  pass(g);
}

function kita(g: Game, seat = 0) {
  const o = g.optionsFor(seat);
  if (o?.kind !== 'turn' || !o.kita?.length) throw new Error('expected North extraction');
  return g.act(seat, { type: 'kita', tile: o.kita[0]! });
}

describe('Sanma table', () => {
  test('the full wall, packet deal, seat winds and turn order use exactly three seats', () => {
    expect(seatCount(config)).toBe(3);
    for (let dealer = 0; dealer < 3; dealer++) {
      const order = [dealer, (dealer + 1) % 3, (dealer + 2) % 3];
      const packet = order.flatMap((seat) => [seat, seat, seat, seat]);
      expect(dealOrder(dealer, 13, 3)).toEqual([...packet, ...packet, ...packet, ...order]);
      const wall = stackWall(config, { hands: [ready], draws: '7z1m1p', dora: '9m' }, { dealer });
      const g = Game.create(config, 'positions', { firstDealer: dealer, walls: [wall] });
      const events = g.start();
      expect(events[0]).toMatchObject({ type: 'handStart', points: [35000, 35000, 35000] });
      expect(new Set(wall).size).toBe(108);
      expect(wall.every((id) => id < 4 || (id >= 32 && id < 136))).toBe(true);
      const v = projectView(g, 0);
      expect(v.hand.map(kindOf)).toEqual(parseKinds(ready).sort((a, b) => a - b));
      expect(v.wall).toMatchObject({ head: 40, deadWall: 18, remaining: 50, doraPositions: [98] });
      expect(v.players).toHaveLength(3);
      expect(order.map((seat) => v.players[seat]!.wind)).toEqual([0, 1, 2]);
      expect(() => g.act(3, { type: 'pass' })).toThrow(IllegalActionError);
      for (const seat of order) {
        expect(g.decisions().map((d) => d.seat)).toEqual([seat]);
        discard(g, seat);
      }
      expect(g.decisions()[0]?.seat).toBe(dealer);
    }
  });

  test('prepared walls and score examples reject missing tiles and illegal calls', () => {
    expect(() => stackWall(config, { hands: ['2m'] })).toThrow();
    expect(() => stackWall(config, { hands: [null, null, null, '1m'] })).toThrow();
    expect(() => Game.create(config, 'bad', { firstDealer: 3 })).toThrow();
    expect(() => Game.create(config, 'bad', { points: [0, 0, 0, 0] })).toThrow();
    const wall = stackWall(config, {});
    wall[0] = 4;
    expect(() => Game.create(config, 'bad', { walls: [wall] })).toThrow();
    expect(scoreHand({ variant: 'sanma', hand: '123m456p789s5552z', win: '2z' })).toBeNull();
    expect(scoreHand({ variant: 'sanma', hand: '456p789s5552z', win: '2z', melds: ['chi:123p'] })).toBeNull();
    expect(() => scoreHand({ variant: 'sanma', hand: ready, win: '9s', kita: '3z' })).toThrow();
  });

  test('no Chi even from the previous seat, and no Kita immediately after Pon', () => {
    const g = deal({ hands: [null, '1123p345789s444z'], draws: '1p' });
    g.act(0, { type: 'discard', tile: g.hand.players[0]!.drawn! });
    const o = g.optionsFor(1);
    if (o?.kind !== 'claim') throw new Error('expected Pon');
    expect(o.chi).toEqual([]);
    expect(o.pon.length).toBeGreaterThan(0);
    g.act(1, { type: 'pon', tiles: o.pon[0]! });
    pass(g);
    const next = g.optionsFor(1);
    expect(next?.kind === 'turn' && next.kita?.length).toBeFalsy();
    expect(() => g.act(1, { type: 'kita', tile: g.hand.players[1]!.hand.find((t) => kindOf(t) === NORTH)! })).toThrow(IllegalActionError);
  });

  test('three matching first winds and three Riichi declarations do not abort the hand', () => {
    const g = deal({ hands: [ready, '1122p3344s55661z', '1122s3344p55662z'], draws: '333z' });
    for (let seat = 0; seat < 3; seat++) discard(g, seat, true);
    expect(g.state.pot).toBe(3000);
    expect(g.hand.phase).toMatchObject({ t: 'turn', seat: 0 });
  });
});

describe('North timing and privacy', () => {
  test('Blessing of Man requires a discard, even before the first Kita completes', () => {
    const rules = { ...config, opts: { renhou: 'yakuman' } };
    const spec = { hands: [null, '123456p789s111m4z', northWait], draws: '4z' };
    const draw = deal(spec, rules);
    kita(draw);
    expect(draw.optionsFor(1)).toBeNull();
    draw.act(2, { type: 'ron' });
    expect(draw.hand.wins[0]!.evaluation.items.map(i => i.key)).toContain('chiitoitsu');
    expect(draw.hand.wins[0]!.evaluation.summary.yakuman).toBeUndefined();

    const discard = deal(spec, rules);
    discard.act(0, { type: 'discard', tile: discard.hand.players[0]!.drawn! });
    discard.act(1, { type: 'ron' });
    pass(discard);
    expect(discard.hand.wins[0]!.evaluation.items.map(i => i.key)).toEqual(['renhou']);
  });

  test('replacement win stays closed, consumes a live draw, earns rinshan, no dealer blessing or new indicator', () => {
    const g = deal({ hands: [ready], draws: '4z', tail: '9s', dora: '3z' });
    const north = g.hand.players[0]!.drawn!;
    expect(() => g.act(0, { type: 'kita', tile: g.hand.players[0]!.hand[0]! })).toThrow(IllegalActionError);
    const events = kita(g);
    expect(events.map((e) => redactEvent(e, 1))).toEqual([
      { type: 'kita', seat: 0, tile: north },
      { type: 'draw', seat: 0, tile: HIDDEN, tail: true },
    ]);
    expect(projectView(g, null).players[0]).toMatchObject({ flowers: [north], melds: [], discards: [] });
    expect(g.remainingLive()).toBe(49);
    expect(g.hand.kans).toEqual([]);
    expect(g.hand.doraRevealed).toBe(1);
    g.act(0, { type: 'tsumo' });
    const w = g.hand.wins[0]!;
    expect(w.flowers).toEqual([north]);
    expect(w.evaluation.summary).toEqual({ han: 5, fu: 20 });
    expect(w.evaluation.value).toBe(8000);
    expect(w.transfers.map((t) => [t.from, t.amount])).toEqual([[1, 4000], [2, 4000]]);
    expect(g.state.lastResult?.deltas).toEqual([8000, -4000, -4000]);
  });

  test('four Kita and four kans use eight distinct replacements before the first indicator', () => {
    const g = deal({ hands: ['1111222233334p'], draws: '4z', tail: '444z44455p', dora: '12345s', ura: '56789s' });
    for (let i = 0; i < 4; i++) kita(g);
    expect(g.hand.doraRevealed).toBe(1);
    for (const kind of parseKinds('1234p')) {
      const events = g.act(0, { type: 'ankan', kind });
      expect(events.find((e) => e.type === 'dora')?.indicator).toBe(g.doraIndicators().at(-1)!);
    }
    expect(g.hand.players[0]!.flowers).toHaveLength(4);
    expect(projectView(g, 1).wall).toMatchObject({
      remaining: 42, tailTaken: [106, 107, 104, 105, 102, 103, 100, 101], doraPositions: [98, 96, 94, 92, 90],
    });
    expect(g.doraIndicators().map(kindOf)).toEqual(parseKinds('12345s'));
    expect(g.uraIndicators().map(kindOf)).toEqual(parseKinds('56789s'));
    g.act(0, { type: 'tsumo' });
    expect(g.hand.wins[0]!.evaluation.items.some((i) => i.name === 'Four Kans')).toBe(true);
    expect(g.hand.wins[0]!.evaluation.items.some((i) => i.key === 'kita')).toBe(false);
  });

  test('both opponents can win on a Kita, without a false chankan yaku or a replacement', () => {
    const g = deal({ hands: [null, northWait, secondWait], draws: '4z' });
    kita(g);
    expect(projectView(g, 1)).toMatchObject({ claimSource: 'kita', waitingOn: [1], options: { ron: true, chi: [], pon: [], minkan: false } });
    expect(projectView(g, null).waitingOn).toEqual([]);
    g.act(2, { type: 'ron' });
    g.act(1, { type: 'ron' });
    expect(g.hand.wins.map((w) => w.seat)).toEqual([1, 2]);
    for (const w of g.hand.wins) {
      expect(w.robbedKita).toBe(true);
      expect(w.robbedKong).toBeUndefined();
      expect(w.evaluation.items.some((i) => i.key === 'chankan')).toBe(false);
    }
    expect(g.hand.players[0]!.flowers).toEqual([]);
    expect(g.hand.tailTaken).toEqual([]);
  });

  test('winning on North still requires a yaku, and passing a legal claim triggers temporary furiten', () => {
    const g = deal({ hands: [null, '123456p456789s4z', secondWait], draws: '4z' });
    kita(g);
    expect(g.decisions().map((d) => d.seat)).toEqual([2]);
    g.act(2, { type: 'pass' });
    expect(projectView(g, 2).furitenWhy).toBe('passed');
    expect(projectView(g, 0).players[0]!.flowers).toHaveLength(1);
  });

  test('only a new North can be extracted under Riichi, and extracting it breaks Ippatsu', () => {
    const g = deal({ hands: ['123456p34578s44z'], draws: '7z9m1m4z', tail: '9s' });
    discard(g, 0, true);
    discard(g, 1);
    discard(g, 2);
    const p = g.hand.players[0]!;
    expect(p.riichi?.ippatsu).toBe(true);
    expect(g.optionsFor(0)).toMatchObject({ kita: [p.drawn] });
    const held = p.hand.find((t) => kindOf(t) === NORTH && t !== p.drawn)!;
    expect(() => g.act(0, { type: 'kita', tile: held })).toThrow(IllegalActionError);
    kita(g);
    expect(p.riichi?.ippatsu).toBe(false);
    g.act(0, { type: 'tsumo' });
    expect(g.state.pot).toBe(0);
  });

  test('no Kita with an empty live wall, and no double Riichi after extraction', () => {
    const g = deal({ hands: [ready], draws: '4z', tail: '7z' });
    const last = Game.restore(g.state);
    last.hand.drawn = last.hand.wall.length - last.rules.deadWall;
    expect(() => kita(last)).toThrow();
    kita(g);
    discard(g, 0, true);
    expect(g.hand.players[0]!.riichi?.double).toBe(false);
  });
});

describe('Three-player scoring', () => {
  test('character indicators wrap in both directions and West doubles extracted North, including ura', () => {
    for (const [terminal, indicator] of [['111m', '9m'], ['999m', '1m']] as const) {
      const ev = scoreHand({
        variant: 'sanma', hand: terminal + '123456p789s2z', win: '2z', seatWind: 1,
        kita: '4z', dora: indicator + '3z', ura: '3z', riichi: true,
      })!;
      expect(ev.items.map((i) => [i.key, i.value])).toEqual([['riichi', 1], ['kita', 1], ['dora', 4], ['ura', 1]]);
      expect(ev.value).toBe(12000);
    }
    expect(scoreHand({ variant: 'sanma', hand: '123456p456789s4z', win: '4z', kita: '4z', dora: '3z' })?.valid).toBe(false);
  });

  test('tsumo loss, deposit award, honba and ron pay from exactly the responsible seats', () => {
    const spec = { variant: 'sanma', hand: ready, win: '9s', seatWind: 1, riichi: true, kita: '44z' } as const;
    const g = deal({});
    const evaluation = scoreHand({ ...spec, tsumo: true })!;
    expect(evaluation.value).toBe(6000);
    g.hand.honba = 1;
    g.state.pot = 1000;
    const tsumo = g.variant.winTransfers(g.state, { seat: 1, tsumo: true, evaluation, from: null }, 0, 1);
    expect(tsumo.map((t) => [t.from, t.amount])).toEqual([[0, 4000], [2, 2000], [0, 100], [2, 100], ['pot', 1000]]);
    const ron = scoreHand({ ...spec, kita: '444z' })!;
    expect(ron.value).toBe(8000);
    const payments = g.variant.winTransfers(g.state, { seat: 1, tsumo: false, evaluation: ron, from: 2 }, 1, 2);
    expect(payments.map((t) => [t.from, t.amount])).toEqual([[2, 8000], [2, 200]]);
  });

  test('wait previews use actual Kita and payment values without damaging the view', () => {
    const g = deal({ hands: [ready], draws: '4z', tail: '7z', dora: '3z' });
    kita(g);
    const v = projectView(g, 0);
    const before = structuredClone(v);
    const waits = waitOutlook(v, v.hand);
    expect(waits.map((w) => w.kind)).toEqual(parseKinds('69s'));
    expect(waits[0]?.tsumo?.value).toBe(5200);
    expect(v).toEqual(before);
  });

  test('2,000 points are shared in a draw. Nagashi replaces the ready payment.', () => {
    const g = deal({ hands: [ready, '19m158p248s12356z', '19m158p248s12356z'] });
    g.hand.players[0]!.hand.pop();
    const draw = () => g.variant.exhaustiveDraw(g.state);
    expect(draw().tenpai).toEqual([0]);
    expect(draw().transfers.map((t) => [t.from, t.to, t.amount])).toEqual([[1, 0, 1000], [2, 0, 1000]]);
    g.hand.players[1]!.hand = parseTiles(northWait);
    expect(draw().transfers.map((t) => [t.from, t.to, t.amount])).toEqual([[2, 0, 1000], [2, 1, 1000]]);
    g.hand.players[1]!.discards.push({ tile: 0, claimed: false, tsumogiri: true, riichi: false, seq: 0 });
    expect(draw().transfers.map((t) => [t.from, t.to, t.amount])).toEqual([[0, 1, 4000], [2, 1, 2000]]);
  });

  test('all six deals, three acknowledgments, final tie break, placement bonuses and replay', () => {
    const rules: RulesetConfig = { ...config, opts: { extension: false } };
    const opts = {
      firstDealer: 2, walls: Array.from({ length: 6 }, (_, i) => {
        const dealer = (i + 2) % 3;
        const hands = Array.from({ length: 3 }, (_, s) => s === i % 3 ? northWait : null);
        return stackWall(rules, { hands, draws: '4z', dora: '1m' }, { dealer });
      }),
    };
    const g = Game.create(rules, 'six', opts);
    g.start();
    for (let i = 0; i < 6; i++) {
      const dealer = (i + 2) % 3;
      const view = projectView(g, dealer);
      expect(view.handLabel).toBe((i < 3 ? 'East ' : 'South ') + (1 + i % 3));
      g.act(dealer, { type: 'discard', tile: view.drawn! });
      g.act(i % 3, { type: 'ron' });
      pass(g);
      expect(g.decisions().map((d) => d.seat)).toEqual([0, 1, 2]);
      for (const d of g.decisions()) g.act(d.seat, { type: 'continue' });
    }
    expect(g.over).toBe(true);
    expect(g.state.standings?.map((s) => [s.seat, s.points, s.score])).toEqual([[2, 35000, 25], [0, 35000, -5], [1, 35000, -20]]);
    expect(Game.replay(rules, 'six', g.log, opts).state).toEqual(g.state);
  });
});
