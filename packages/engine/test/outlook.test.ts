/** waitOutlook / previewWin: a wait counts only if the ruleset would really allow the win. */
import { describe, expect, test } from 'bun:test';
import { Game, parseKinds, parseTiles, projectView, seatCount, stackWall, VARIANT_LIST, waitOutlook, type Meld, type PlayerView, type RulesetConfig } from '../src/index.ts';

/** Seat 0's view of a fresh hand dealt `hand` (13 tiles) plus a first draw. */
function viewOf(config: RulesetConfig, hand: string, draw = '1z'): PlayerView {
  const wall = stackWall(config, { hands: [hand], draws: draw }, { seed: 'outlook' });
  const g = Game.create(config, 'outlook', { walls: [wall] });
  g.start();
  return projectView(g, 0);
}
const kinds = (s: string) => parseKinds(s);

for (const variant of ['riichi', 'sanma'] as const) {
  test(`${variant}: a plain five indicator can make the red five the only possible draw`, () => {
    const config = { variant, opts: {} };
    const wall = stackWall(config, {
      hands: ['55p123p234s678s22z'], dora: '5p', draws: variant === 'sanma' ? '1z9s8s0p' : '1z9s8s7s0p',
    });
    const g = Game.create(config, 'red wait', { walls: [wall] });
    g.start();
    const v = projectView(g, 0);
    const five = waitOutlook(v, v.hand).find(w => w.kind === kinds('5p')[0])!;
    expect(five.tsumo?.summary).toEqual({ han: 2, fu: 30 });
    expect(five.ron).toBeNull(); // The red bonus alone cannot supply a yaku.
    for (const { seat } of v.players) {
      g.act(seat, { type: 'discard', tile: g.hand.players[seat]!.drawn! });
      for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
    }
    g.act(0, { type: 'tsumo' });
    expect(g.hand.wins[0]!.evaluation.summary).toEqual(five.tsumo!.summary);
  });
}

test('a proposed discard, pond or meld can account for the last plain five', () => {
  const config = { variant: 'riichi', opts: {} } as const;
  const wall = stackWall(config, { hands: ['46p123s678s999p22z'], draws: '5p', dora: '1m' });
  const g = Game.create(config, 'public fives', { walls: [wall] });
  g.start();
  const v = projectView(g, 0);
  const five = () => waitOutlook(v, v.hand).find(w => w.kind === kinds('5p')[0])!.tsumo!;
  expect(five().summary.han).toBe(1); // A plain five might still arrive.
  const opponent = v.players[1]!;
  const used = new Set([...v.hand, v.drawn!]);
  opponent.melds.push({ type: 'chi', tiles: parseTiles('345p', used) });
  opponent.discards.push({ tile: parseTiles('5p', used)[0]!, claimed: false, riichi: false, tsumogiri: true, seq: 0 });
  expect(five().summary.han).toBe(2);
  // Even an exhausted wait matters for furiten. Keep the shape and a plain estimate.
  opponent.discards.push({ tile: parseTiles('0p')[0]!, claimed: false, riichi: false, tsumogiri: true, seq: 1 });
  expect(five().summary.han).toBe(1);
});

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
    expect(r[0]!.ron!.items.map((i) => i.key)).toContain('double_riichi');

    // An earlier call removes the double even before this player's first discard.
    v.players[1]!.melds = [{ type: 'ankan', tiles: parseTiles('5555z') }];
    const interrupted = waitOutlook(v, v.hand, { riichi: true });
    expect(interrupted[0]!.ron!.items.map((i) => i.key)).toContain('riichi');
    // A subsequent call cannot remove an already accepted Double Riichi.
    v.players[0]!.riichi = { double: true, accepted: true, discardIndex: 0 };
    expect(waitOutlook(v, v.hand)[0]!.ron!.items.map((i) => i.key)).toContain('double_riichi');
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

describe('ordinary waits agree with legal decisions and settlement', () => {
  for (const { id: variant } of VARIANT_LIST) for (const tsumo of [false, true]) {
    test(`${variant} by ${tsumo ? 'self-draw' : 'discard'}`, () => {
      const config: RulesetConfig = { variant, opts: {} };
      if (variant === 'sichuan') config.opts.exchangeThree = false;
      if (variant === 'american') config.opts.charleston = false;
      const rack = variant === 'american' ? '333m333p333s11z12f' : '1112223334445p' + (variant === 'taiwan' ? '666p' : '');
      const win = variant === 'american' ? '3m' : '5p';
      const hands = variant === 'sichuan' ? ['1122334455667s', rack, '1122334455667m'] : [null, rack];
      // Let South discard once before taking a preview, so no first-turn bonuses apply.
      const draws = '12s' + (tsumo ? (seatCount(config) === 3 ? '34s' : '346s') : '') + win;
      const wall = stackWall(config, { hands, draws });
      const g = Game.create(config, 'ordinary wait', { walls: [wall] });
      g.start();
      if (variant === 'sichuan') {
        for (const { seat } of g.decisions()) g.act(seat, { type: 'dingque', suit: seat < 2 ? 0 : 2 });
      }
      function discard(seat: number) {
        g.act(seat, { type: 'discard', tile: g.hand.players[seat]!.drawn! });
      }
      function passClaims() {
        for (const { seat, options } of g.decisions()) if (options.kind === 'claim') g.act(seat, { type: 'pass' });
      }
      discard(0);
      passClaims();
      discard(1);
      passClaims();
      const view = projectView(g, 1);
      const wait = waitOutlook(view, view.hand).find(w => w.kind === kinds(win)[0])!;
      const preview = tsumo ? wait.tsumo : wait.ron;
      const before = g.state.points[1]!;
      if (variant === 'wuhan') {
        // A hand with no calls cannot win. `scoring-wild.test.ts` plays one that has called.
        expect(preview).toBeNull();
        expect(wait.reason).toBe('Make a call first');
        return;
      }
      if (tsumo) {
        for (let i = 2; i <= view.players.length; i++) {
          discard(i % view.players.length);
          passClaims();
        }
        g.act(1, { type: 'tsumo' });
      } else {
        discard(2);
        if (g.rules.noDiscardWins) {
          expect(preview).toBeNull();
          const options = g.optionsFor(1);
          expect(options?.kind === 'claim' && options.ron).toBeFalsy();
          return;
        }
        g.act(1, { type: 'ron' });
        passClaims();
      }
      const result = g.hand.wins[0]!;
      expect(result.seat).toBe(1);
      // Classical adds the other players’ scores only at settlement.
      if (!preview) throw new Error('Missing win preview');
      expect(result.evaluation).toMatchObject(preview);
      const paid = result.transfers.reduce((sum, t) => sum + (t.to === 1 ? t.amount : 0), 0);
      // East pays one extra tai for a non-dealer’s self-draw on the first deal, and double in Hangzhou.
      const extra = variant === 'taiwan' && tsumo ? 1 : variant === 'hangzhou' ? preview.basePoints : 0;
      expect(paid).toBe(preview.value + extra);
      expect(paid).toBeGreaterThan(0);
      expect(g.state.points[1]! - before).toBe(paid);
    });
  }
});
