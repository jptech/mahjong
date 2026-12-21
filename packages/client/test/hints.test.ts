/**
 * Hints and coach wording: "ready" must mean "can win". Each case deals seat 0 a prepared hand and
 * checks what the tile tip, the ready card and the coach would say about it.
 */
import { describe, expect, test } from 'bun:test';
import { Game, kindOf, parseKinds, projectView, stackWall, type PlayerView, type RulesetConfig, type Seat, type TileId } from '@mahjong/engine';
import { discardHint, handHint, handStatus, waysNote } from '../src/state/hints.ts';
import { advise } from '../src/tutorial/coach.ts';

const kind = (n: string) => parseKinds(n)[0]!;
const nameOf = (s: Seat) => ['You', 'Fox', 'Tiger', 'Crane'][s]!;

/** A game where seat 0 (the dealer) holds `hand` and has just drawn `draw`. */
function deal(config: RulesetConfig, hand: string, draw: string, more: { hands?: (string | null)[]; draws?: string } = {}): Game {
  const wall = stackWall(config, { hands: [hand, ...(more.hands ?? [])], draws: draw + (more.draws ?? '') }, { seed: 'hints' });
  const g = Game.create(config, 'hints', { walls: [wall] });
  g.start();
  return g;
}
const tileIn = (v: PlayerView, n: string): TileId => [...v.hand, ...(v.drawn !== null ? [v.drawn] : [])].find((t) => kindOf(t) === kind(n))!;
function passAll(g: Game): void {
  for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
}

describe('riichi', () => {
  const config: RulesetConfig = { variant: 'riichi', opts: {} };

  test('a closed hand with no yaku: self-draw only, and riichi is what fixes it', () => {
    const v = projectView(deal(config, '111m456p789s99m23s', '4z'), 0);
    const h = discardHint(v, tileIn(v, '4z'))!;
    expect(h.waits.map((w) => w.kind)).toEqual(parseKinds('14s'));
    expect(h.ways).toBe('selfDraw');
    expect(h.needsRiichi).toBe(true);
    expect(waysNote(h)).toBe('A discard would not win (no yaku): only a tile you draw yourself does. Declare riichi and a discard wins too.');
    // with the riichi button pressed, every wait wins and there is nothing to warn about
    const r = discardHint(v, tileIn(v, '4z'), { riichi: true })!;
    expect(r.ways).toBe('any');
    expect(waysNote(r)).toBeNull();
    // the coach says the same
    const a = advise(v, nameOf)!;
    expect(a.action).toBe('riichi');
    expect(a.say).toContain('Riichi gives the hand its yaku');
  });

  test('a closed hand that already has a yaku: riichi only adds to it', () => {
    // 234m 345p 34s 678s 55p: All Simples whichever of 2s or 5s arrives
    const v = projectView(deal(config, '234m345p55p34s678s', '1z'), 0);
    const h = discardHint(v, tileIn(v, '1z'))!;
    expect(h.ways).toBe('any');
    expect(h.needsRiichi).toBe(false);
    const a = advise(v, nameOf)!;
    expect(a.action).toBe('riichi');
    expect(a.say).toContain('Riichi adds a han');
    expect(a.say).not.toContain('gives the hand its yaku');
  });

  test('a wait among your own discards is furiten: the tip, the card and the note all say so', () => {
    // discard a 4s, then hold 23s: the wait on 1s/4s includes that 4s
    const g = deal(config, '111m456p789s99m23s', '4s', { draws: '1z2z3z4z' });
    g.act(0, { type: 'discard', tile: tileIn(projectView(g, 0), '4s') });
    for (let seat = 1; seat <= 3; seat++) {
      passAll(g);
      const v = projectView(g, seat as Seat);
      g.act(seat as Seat, { type: 'discard', tile: v.drawn! });
    }
    passAll(g);
    const v = projectView(g, 0);
    expect(v.furiten).toBe(true);
    expect(v.furitenWhy).toBe('discards');
    const st = handStatus(v)!;
    expect(st.hint.furiten).toBe(true);
    expect(st.hint.ways).toBe('selfDraw');
    expect(st.hint.waits.every((w) => !w.ron && w.tsumo)).toBe(true);
    expect(st.note).toContain('Furiten');
    // riichi would not help: furiten blocks a discard win whatever the hand is worth
    expect(st.hint.needsRiichi).toBe(false);
  });

  test('an open hand with no yaku is not called ready', () => {
    const v = projectView(deal(config, '111m456p789s99m23s', '4z'), 0);
    const open = handHint(v, v.hand.filter((t) => kindOf(t) !== kind('1m')), {
      melds: [{ type: 'pon', tiles: v.hand.filter((t) => kindOf(t) === kind('1m')), called: v.hand.find((t) => kindOf(t) === kind('1m'))!, from: 1 }],
    })!;
    expect(open.ways).toBe('none');
    expect(open.reason).toBe('No yaku');
    expect(open.shanten).toBeGreaterThanOrEqual(1);
    expect(waysNote(open)).toBe('None of these would be a legal win yet (no yaku).');
  });

  test('a hand that is not one tile from complete has no ready card', () => {
    const v = projectView(deal(config, '147m258p369s1234z', '5z'), 0);
    expect(handStatus(v)).toBeNull();
    const h = discardHint(v, tileIn(v, '5z'))!;
    expect(h.waits).toEqual([]);
    expect(h.shanten).toBeGreaterThan(1);
  });
});

describe('other rulesets', () => {
  test('hong kong: under the minimum on a discard, enough on a self-draw', () => {
    // open chow + all chows = 1 faan, no flowers = 1 more: 2 on a discard, 3 self-drawn
    const v = projectView(deal({ variant: 'hk', opts: {} }, '123m456p789s99m23s', '4z'), 0);
    const chow = v.hand.filter((t) => [kind('1m'), kind('2m'), kind('3m')].includes(kindOf(t)));
    const h = handHint(v, v.hand.filter((t) => !chow.includes(t)), { melds: [{ type: 'chi', tiles: chow, called: chow[0]!, from: 3 }] })!;
    expect(h.ways).toBe('selfDraw');
    expect(waysNote(h)).toBe('A discard would not win (needs at least 3 faan): only a tile you draw yourself does.');
  });

  test('shanghai: a complete shape that is no flush, All Pungs or Seven Pairs cannot win', () => {
    const v = projectView(deal({ variant: 'shanghai', opts: {} }, '123m456p789s99m23s', '4z'), 0);
    const h = discardHint(v, tileIn(v, '4z'))!;
    expect(h.ways).toBe('none');
    expect(h.reason).toBe('Needs a flush, All Pungs or Seven Pairs');
    // the distance shown is to a hand that could win, not to this shape
    expect(h.shanten).toBeGreaterThanOrEqual(2);
    const st = handStatus({ ...v, drawn: null })!;
    expect(st.hint.ways).toBe('none');
    const a = advise(v, nameOf)!;
    expect(a.say).not.toContain('You would be ready');
  });

  test('sichuan: your own discards never make you furiten', () => {
    const config: RulesetConfig = { variant: 'sichuan', opts: { exchangeThree: false } };
    const g = deal(config, '111m456m789m99m23s', '4s', { draws: '1p2p3p4p' });
    for (let s = 0; s < 4; s++) g.act(s as Seat, { type: 'dingque', suit: 1 });
    g.act(0, { type: 'discard', tile: tileIn(projectView(g, 0), '4s') });
    const v = projectView(g, 0);
    const st = handStatus(v)!;
    expect(st.hint.waits.map((w) => w.kind)).toEqual(parseKinds('14s'));
    expect(st.hint.furiten).toBe(false);
    expect(st.hint.ways).toBe('any');
    expect(st.note).toBeNull();
  });

  test('sichuan: ready in shape while holding the missing suit is not ready', () => {
    const config: RulesetConfig = { variant: 'sichuan', opts: { exchangeThree: false } };
    const g = deal(config, '123m456m789m11p23s', '9s');
    for (let s = 0; s < 4; s++) g.act(s as Seat, { type: 'dingque', suit: 1 });
    const v = projectView(g, 0);
    // the engine insists on a dot first, and the hint for it does not promise a win
    const o = v.options!;
    expect(o.kind === 'turn' && o.discard.every((t) => kindOf(t) === kind('1p'))).toBe(true);
    const h = discardHint(v, tileIn(v, '1p'))!;
    expect(h.ways === 'none' || h.waits.length === 0).toBe(true);
    expect(advise(v, nameOf)!.say).toContain('missing suit');
  });
});
