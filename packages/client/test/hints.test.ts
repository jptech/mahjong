/**
 * Hints and coach wording: "ready" must mean "can win". Each case deals seat 0 a prepared hand and
 * checks what the tile tip, the ready card and the coach would say about it.
 */
import { describe, expect, test } from 'bun:test';
import { Game, kindOf, parseKinds, parseTiles, projectView, stackWall, type PlayerView, type RulesetConfig, type Seat, type TileId } from '@mahjong/engine';
import { discardHint, handHint, handStatus, waysNote } from '../src/state/hints.ts';
import { advise } from '../src/tutorial/coach.ts';

const kind = (n: string) => parseKinds(n)[0]!;
const nameOf = (s: Seat) => ['You', 'Fox', 'Tiger', 'Crane'][s]!;

/** A game where seat 0 (the dealer) holds `hand` and has just drawn `draw`. */
function deal(config: RulesetConfig, hand: string, draw: string, more: { hands?: (string | null)[]; draws?: string; dora?: string } = {}): Game {
  const { hands = [], draws = '', dora } = more;
  const wall = stackWall(config, { hands: [hand, ...hands], draws: draw + draws, ...(dora ? { dora } : {}) }, { seed: 'hints' });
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

  test('chows in different suits can leave a hand one tile from a complete shape with no route to a legal wait in one draw', () => {
    const g = deal(config, '1278m4555p34s247z', '5z', { draws: '11z3m11z6p', dora: '2z' });
    const discard = (seat: Seat, notation: string) => g.act(seat, { type: 'discard', tile: tileIn(projectView(g, seat), notation) });
    const otherTurn = (seat: Seat, notation: string) => {
      passAll(g);
      discard(seat, notation);
    };
    const chow = () => {
      const o = projectView(g, 0).options;
      if (o?.kind !== 'claim' || !o.chi[0]) throw new Error('expected a chow');
      g.act(0, { type: 'chi', tiles: o.chi[0] });
      passAll(g);
    };
    discard(0, '5z');
    otherTurn(1, '1z');
    otherTurn(2, '1z');
    otherTurn(3, '3m');
    chow();
    discard(0, '7z');
    otherTurn(1, '1z');
    otherTurn(2, '1z');
    otherTurn(3, '6p');
    chow();
    const v = projectView(g, 0);
    // Completing 789 Characters or either Bamboo run leaves a wait with no yaku.
    expect(discardHint(v, tileIn(v, '4z'))).toMatchObject({ shanten: 2, improving: 0, waits: [] });
    expect(advise(v, nameOf)!.say).not.toContain('one draw from ready');
  });

  test('one draw from ready counts copies with a live legal wait, and the coach uses the same count', () => {
    // Draw 1/4 Bamboo to wait on a dragon, or pair either dragon to wait on 1/4 Bamboo.
    const v = projectView(deal(config, '123m456p789s23s57z', '4z', { dora: '2z' }), 0);
    const tile = tileIn(v, '4z');
    expect(discardHint(v, tile)).toMatchObject({ shanten: 1, improving: 14, waits: [] });
    const advice = advise(v, nameOf)!;
    expect(advice.tile).toBe(tile);
    expect(advice.say).toContain('one draw from ready. 14 unseen tiles could get you ready with one draw and discard.');

    // Expose all the copies of both Bamboo waits. Pairing a dragon now leaves a dead wait.
    const discards = parseTiles('11114444s').map((tile, seq) => ({ tile, seq, tsumogiri: true, riichi: false, claimed: false }));
    const exposed = { ...v, players: v.players.map((p) => p.seat === 1 ? { ...p, discards } : p) };
    expect(discardHint(exposed, tile)).toMatchObject({ shanten: 2, improving: 0 });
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
