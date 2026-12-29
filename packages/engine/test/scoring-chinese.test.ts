/** Published pattern values, house switches, and settlements for the Chinese tables. */
import { describe, expect, test } from 'bun:test';
import { buildContext, Game, hk, projectView, scoreHand, shanghai, sichuan, stackWall, waitOutlook, type HandSpec, type RulesetConfig } from '../src/index.ts';

test('opening discard scores agree with live claims, distinct from later first-turn wins', () => {
  const hand = '123m123789p12s55s';
  const openingHand = { hand, win: '3s', seat: 1, openingDiscard: true };
  expect(buildContext(openingHand)).toMatchObject({ isDealer: false, from: 0, renhou: true });
  expect(() => buildContext({ ...openingHand, tsumo: true })).toThrow('opening discard');
  for (const variant of ['hk', 'classical', 'zungjung'] as const) {
    const config = { variant, opts: {} };
    const spec = { variant, hand, win: '3s', seatWind: 1 };
    const wall = stackWall(config, { hands: [null, hand], draws: spec.win });
    const g = Game.create(config, 'opening', { walls: [wall] });
    g.start();
    g.act(0, { type: 'discard', tile: g.hand.players[0]!.drawn! });
    g.act(1, { type: 'ron' });
    for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
    const opening = scoreHand({ ...spec, openingDiscard: true })!;
    expect(opening.items.map(i => i.name)).toContain('Earthly Hand');
    expect(g.hand.wins[0]!.evaluation.items).toEqual(opening.items);
    expect(scoreHand({ ...spec, renhou: true })!.items.map(i => i.name)).not.toContain('Earthly Hand');
  }
});

describe('Hong Kong Old Style', () => {
  const chows: HandSpec = { variant: 'hk', hand: '123m456p789s99m23s', win: '4s' };

  test('a flower-free hand and a table played without flowers are different', () => {
    const regular = scoreHand(chows)!;
    expect([regular.valid, regular.summary.faan, regular.value]).toEqual([true, 3, 32]);
    const club = hk.presets.find((p) => p.id === 'club')!;
    const config: RulesetConfig = { variant: 'hk', opts: club.opts };
    const wall = stackWall(config, { hands: [chows.hand], draws: '4z' });
    expect(wall.length).toBe(136);
    expect(wall.every((t) => t < 136)).toBe(true);
    const game = Game.create(config, 'club', { walls: [wall] });
    game.start();
    const view = projectView(game, 0);
    const waits = waitOutlook(view, view.hand);
    expect(waits).toHaveLength(2);
    for (const w of waits) {
      expect(w.ron).toBeNull();
      expect(w.tsumo?.summary.faan).toBe(3);
      expect(w.tsumo?.items.map((i) => i.key)).not.toContain('no_flowers');
    }
    expect(hk.exhaustiveDraw(game.state).dealerRepeats).toBe(false);
  });

  test('bonus-only flowers score after qualifying, including No Bonus Tiles and full sets', () => {
    const opts = { flowers: 'bonus' };
    for (const [flowers, count] of [['', 1], ['1f1y', 2], ['1234f1y', 3]] as const) {
      const short = scoreHand({ ...chows, flowers, opts })!;
      expect(short.valid).toBe(false);
      expect(short.invalidReason).toContain('before flower bonuses');
      const drawn = scoreHand({ ...chows, flowers, opts, tsumo: true })!;
      expect([drawn.valid, drawn.summary.faan]).toEqual([true, 3 + count]);
    }
    const all = scoreHand({ ...chows, flowers: '1234f1234y', opts })!;
    expect(all.valid).toBe(true);
    expect(all.items.map((i) => i.key)).toEqual(['eight_immortals']);
  });

  test('double East, a four-flower bouquet and a matching season score once each', () => {
    const ev = scoreHand({ variant: 'hk', hand: '123m456p789s9s', win: '9s', melds: ['pon:111z'], flowers: '1234f1y' })!;
    expect(ev.items.map((i) => i.key)).toEqual(['seat_wind', 'prevailing_wind', 'set_flowers', 'seat_seasons']);
    expect([ev.summary.faan, ev.value]).toEqual([5, 96]);
  });

  test('Great Dragons and Small Winds can score as limits, with no regular faan on top', () => {
    for (const [hand, win, key, faan] of [['123m55p55566677z', '7z', 'great_dragons', 8], ['123m1112223334z', '4z', 'small_winds', 9]] as const) {
      const spec: HandSpec = { variant: 'hk', hand, win, seatWind: 3, roundWind: 3, flowers: '1f' };
      // The concealed bonus is added to the named score. Small Winds is also Mixed One Suit.
      expect(scoreHand(spec)!.summary.faan).toBe(faan + 1);
      const limit = scoreHand({ ...spec, opts: { honorLimits: true } })!;
      expect(limit.items).toMatchObject([{ key, limit: true, value: 13 }]);
    }
  });

  function settlement(spec: HandSpec, suppliers: (number | null)[] = []) {
    const game = Game.create({ variant: 'hk', opts: { liability: true, ...spec.opts } }, 'payment');
    game.start();
    const ctx = buildContext({ seat: 1, seatWind: 1, ...spec });
    suppliers.forEach((seat, i) => {
      if (seat !== null) ctx.melds[i]!.from = seat;
    });
    const evaluation = hk.evaluate(game.state, ctx)!;
    expect(evaluation.valid).toBe(true);
    const transfers = hk.winTransfers(game.state, { ...ctx, evaluation }, 0, 1);
    expect(transfers.reduce((sum, t) => sum + t.amount, 0)).toBe(evaluation.value);
    return transfers;
  }

  test('liability follows the last qualifying call, including the original supplier of an upgraded pung', () => {
    const melds = ['ankan:5555z', 'pon:666z', 'kakan:7777z'];
    const spec = { hand: '123m5p', win: '5p', tsumo: true, melds };
    const first = settlement(spec, [null, 2, 0]);
    expect(first).toEqual([{ from: 0, to: 1, reason: 'pao', amount: 768 }]);
    const fourth = settlement({ ...spec, hand: '5p', melds: [...melds, 'chi:123m'] }, [null, 2, 0, 3]);
    expect(fourth).toEqual([{ from: 3, to: 1, reason: 'pao', amount: 768 }]);
    const normal = settlement({ ...spec, tsumo: false }, [null, 2, 0]);
    expect(normal).toEqual([{ from: 3, to: 1, reason: 'discard', amount: 384 }]);
    const concealed = settlement({ ...spec, melds: ['pon:555z', 'pon:666z', 'ankan:7777z'] });
    expect(concealed.map((t) => t.amount)).toEqual([256, 256, 256]);
  });

  test('robbing a kong adds one faan and, with liability, costs the kong owner all three shares', () => {
    const robbery = { ...chows, chankan: true, opts: { flowers: 'off', payment: 'half' } };
    expect(settlement(robbery)).toEqual([{ from: 3, to: 1, amount: 48, reason: 'pao' }]);
    const shared = settlement({ ...robbery, opts: { ...robbery.opts, liability: false } });
    expect(shared.map((t) => [t.from, t.amount])).toEqual([[0, 8], [2, 8], [3, 16]]);
  });
});

describe('Sichuan Bloody Battle', () => {
  const simple = sichuan.presets.find((p) => p.id === 'simple')!.opts;
  const variant = 'sichuan';

  test('the short pattern list retains Seven Pairs and Roots but omits extra patterns', () => {
    const pungs = { hand: '222555888m2225p', win: '5p' };
    expect(scoreHand({ variant, ...pungs })!.summary.fan).toBe(3);
    const ordinary = scoreHand({ variant, ...pungs, opts: simple, tsumo: true, tenhou: true })!;
    expect(ordinary.items.map((i) => i.key)).toEqual(['all_pungs']);
    const outside = { hand: '11123789m12399p', win: '9p' };
    expect(scoreHand({ variant, ...outside })!.summary.fan).toBe(2);
    expect(scoreHand({ variant, ...outside, opts: simple })!.summary.fan).toBe(0);
    const pairs = scoreHand({ variant, hand: '11115566m22448p', win: '8p', opts: simple })!;
    expect(pairs.items.map((i) => i.key)).toEqual(['seven_pairs', 'gen']);
    expect(pairs.basePoints).toBe(80);
  });

  test('the scorer rejects impossible tile sets, exposed chows and three-suit wins', () => {
    expect(scoreHand({ variant, hand: '123m456m789p2255z', win: '2z' })).toBeNull();
    expect(scoreHand({ variant, hand: '456m789p2255p', win: '2p', melds: ['chi:123m'] })).toBeNull();
    expect(scoreHand({ variant, hand: '123m456m789p2255s', win: '2s' })!.valid).toBe(false);
    expect(scoreHand({ variant, hand: '123m456m789p2255p', win: '2p', missingSuit: 1 })!.valid).toBe(false);
  });

  test('three winners on one discard leave the deal with the discarder', () => {
    const config: RulesetConfig = { variant, opts: simple };
    const wall = stackWall(config, { hands: [null, '123456789m1555p', '123456789s1666p', '123456789m1777p'], draws: '1p' });
    const game = Game.create(config, 'triple', { walls: [wall] });
    game.start();
    for (const [seat, suit] of ([1, 2, 0, 2] as const).entries()) game.act(seat, { type: 'dingque', suit });
    game.act(0, { type: 'discard', tile: projectView(game, 0).drawn! });
    for (const seat of [3, 1, 2]) game.act(seat, { type: 'ron' });
    const result = game.state.lastResult!;
    expect(result.wins.map((w) => w.seat)).toEqual([1, 2, 3]);
    expect(result.dealerRepeats).toBe(true);
    for (const seat of [0, 1, 2, 3]) game.act(seat, { type: 'continue' });
    expect(game.state.dealer).toBe(0);
  });

  test('the third self-draw has a single payer and a later dealer win does not keep the deal', () => {
    const config: RulesetConfig = { variant, opts: simple };
    const wall = stackWall(config, {
      hands: ['123456789m1555p', '123456789s2666p', '123456789m3777p', '123456789s8889p'],
      draws: '42361p',
    });
    const game = Game.create(config, 'three draws', { walls: [wall] });
    game.start();
    for (const [seat, suit] of ([2, 0, 2, 0] as const).entries()) game.act(seat, { type: 'dingque', suit });
    expect(sichuan.exhaustiveDraw(game.state).dealerRepeats).toBe(true);
    game.act(0, { type: 'discard', tile: projectView(game, 0).drawn! });
    game.act(1, { type: 'tsumo' });
    game.act(2, { type: 'tsumo' });
    game.act(3, { type: 'discard', tile: projectView(game, 3).drawn! });
    const view = projectView(game, 0);
    expect(waitOutlook(view, view.hand)[0]!.tsumo!.value).toBe(20);
    game.act(0, { type: 'tsumo' });
    const result = game.state.lastResult!;
    expect(result.wins.map((w) => w.evaluation.value)).toEqual([60, 40, 20]);
    expect(result.wins.at(-1)!.transfers).toEqual([{ from: 3, to: 0, amount: 20, reason: 'self-drawn' }]);
    expect(result.dealerRepeats).toBe(false);
    for (const seat of [0, 1, 2, 3]) game.act(seat, { type: 'continue' });
    expect(game.state.dealer).toBe(1);
  });
});

describe('Shanghai', () => {
  const variant = 'shanghai';
  const strict = shanghai.presets.find((p) => p.id === 'strict')!.opts;
  const pairs = { hand: '1199m3344p5566s7z', win: '7z' };

  test('strict Qing-Hun-Peng removes both special forms and still recognizes standard hands', () => {
    for (const spec of [pairs, { hand: '19m19p19s1234567z', win: '7z' }]) {
      expect(scoreHand({ variant, ...spec })!.valid).toBe(true);
      expect(scoreHand({ variant, ...spec, opts: strict })).toBeNull();
    }
    expect(scoreHand({ variant, hand: '222m555p888s1177z', win: '7z', opts: strict })!.valid).toBe(true);
    const ordinary = { hand: '123m456p789s99m23s', win: '4s' };
    expect(scoreHand({ variant, ...ordinary, opts: strict })!.invalidReason).toBe('Needs a flush or All Pungs');
    expect(scoreHand({ variant, ...ordinary, opts: { requirement: 'any' } })!.valid).toBe(true);
    const config: RulesetConfig = { variant, opts: strict };
    const wall = stackWall(config, { hands: [pairs.hand], draws: '7z' });
    const game = Game.create(config, 'strict', { walls: [wall] });
    game.start();
    const view = projectView(game, 0);
    expect(waitOutlook(view, view.hand)).toEqual([]);
    expect(view.options).toMatchObject({ kind: 'turn', tsumo: false });
  });

  test('an honor pung made with a discard is worth one flower, made on a draw it is worth two', () => {
    const hand: HandSpec = { variant, hand: '123456789m1144z', win: '4z', flowers: '1f' };
    // Mixed One Suit and Concealed Hand both double the base plus the flowers.
    expect(scoreHand(hand)!.summary).toEqual({ flowers: 4, fan: 2, points: 16 });
    const drawn = scoreHand({ ...hand, tsumo: true })!;
    expect(drawn.summary).toEqual({ flowers: 5, fan: 2, points: 20 });
    expect(drawn.value).toBe(60);
  });

  test('when two readings reach the fence the result shows the higher scoring hand', () => {
    // Both four chows and Seven Pairs reach 100, but Seven Pairs adds two fan.
    const ev = scoreHand({ variant, hand: '1122334455667p', win: '7p' })!;
    expect(ev.summary).toEqual({ flowers: 12, fan: 6, points: 100 });
    expect(ev.groups).toHaveLength(7);
    expect(ev.items.map((i) => i.key)).toContain('seven_pairs');
  });

  test('a robbed kong pays one or three shares after applying the fence', () => {
    for (const [opts, amount, reason] of [[{}, 100, 'discard'], [strict, 300, 'pao']] as const) {
      const spec: HandSpec = { variant, opts, hand: '1233445568999p', win: '7p', chankan: true };
      const evaluation = scoreHand(spec)!;
      expect(evaluation.basePoints).toBe(100);
      expect(evaluation.value).toBe(amount);
      const game = Game.create({ variant, opts }, 'robbery');
      const transfers = shanghai.winTransfers(game.state, { ...buildContext(spec), evaluation }, 0, 1);
      expect(transfers).toEqual([{ from: 2, to: 0, amount, reason }]);
    }
  });
});
