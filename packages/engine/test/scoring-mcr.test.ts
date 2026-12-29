/** WMO scoring, knitted shapes and a full public last-copy sequence through claim and replay. */
import { describe, expect, test } from 'bun:test';
import {
  countIds, Game, isAgari, kindOf, MCR_PATTERNS, mcr, parseKinds, parseTiles, projectView,
  scoreHand, shanten, stackWall, waitOutlook, waitsOf, type HandSpec,
} from '../src/index.ts';
import { KNITS } from '../src/variants/mcr-shapes.ts';

const config = { variant: 'mcr', opts: {} } as const;
const rules = mcr.coreRules({});
const score = (spec: HandSpec) => scoreHand({ ...config, ...spec })!;
const keys = (spec: HandSpec) => score(spec).items.map(i => i.key).sort();
const example = { hand: '123m123p12s456m55z', win: '3s' };
const below = { hand: '123m123p456m23s55z', win: '4s' };

test('full sessions award table points, share ties and preserve raw totals', () => {
  const g = Game.create(config, 'standings');
  g.state.points = [-15, 30, -20, 5];
  expect(mcr.standings(g.state).map(s => [s.points, s.rank, s.score])).toEqual([
    [30, 1, 4], [5, 2, 2], [-15, 3, 1], [-20, 4, 0],
  ]);
  g.state.points = [15, 15, -15, -15];
  expect(mcr.standings(g.state).map(s => [s.rank, s.score])).toEqual([[1, 3], [1, 3], [3, 0.5], [3, 0.5]]);
  expect(g.state.points).toEqual([15, 15, -15, -15]);
  const quick = Game.create({ variant: 'mcr', opts: { length: 'east' } }, 'quick');
  quick.state.points = [-15, 30, -20, 5];
  expect(mcr.standings(quick.state).map(s => s.score)).toEqual([30, 5, -15, -20]);
});

describe('MCR fan and exclusions', () => {
  test('all 81 patterns, including the eight-point zero-pattern exception', () => {
    expect(Object.keys(MCR_PATTERNS)).toHaveLength(81);
    const zero = { hand: '345p678s44z34m', win: '2m', melds: ['chi:789m'] };
    expect(keys(zero)).toEqual(['chicken']);
    expect(score({ ...zero, flowers: '13y' })).toMatchObject({ valid: true, basePoints: 10, summary: { fan: 8 } });
    expect(score({ ...zero, tsumo: true, flowers: '1234y1234f' })).toMatchObject({ valid: false, summary: { fan: 1 } });
    expect(keys({ ...zero, tsumo: true })).toEqual(['draw']);
  });
  test('flowers add to the payout only after eight, with different draw and discard totals', () => {
    expect(score({ ...below, flowers: '1234f' })).toMatchObject({ valid: false, summary: { fan: 4, flowers: 4 } });
    expect(score({ ...below, lastCopy: true, flowers: '1234f' })).toMatchObject({ valid: true, summary: { fan: 8, flowers: 4 } });
    expect(keys(example)).toEqual(['closed', 'edge', 'mixed_triple', 'short']);
    expect(score(example)).toMatchObject({ value: 36, basePoints: 12 });
    expect(score({ ...example, tsumo: true })).toMatchObject({ value: 66, basePoints: 14 });
  });
  test('only a sole wait scores. A chow sharing the same edge tile can give multiple possibilities', () => {
    expect(keys(below)).toEqual(['closed', 'mixed_double', 'short']);
    expect(keys({ hand: '123m123p13s456m55z', win: '2s' })).toContain('gap');
    expect(keys({ hand: '123m123p123s456m5z', win: '5z' })).toContain('single');
    expect(keys({ hand: '123m123p123s456m5z', win: '5z' })).not.toContain('chows');
  });
  test('two-, three- and four-chow combinations respect the fresh-set rule', () => {
    const a = { hand: '123123456789m5p', win: '5p' };
    expect(keys(a)).toEqual(['chows', 'closed', 'pure_double', 'single', 'straight', 'void']);
    expect(keys({ hand: '123789m123789p5s', win: '5s' })).toEqual(['closed', 'mixed_ends', 'single']);
    expect(keys({ hand: '123123789789m5m', win: '5m' })).toEqual(['closed', 'pure_ends', 'single']);
    expect(keys({ hand: '111122223333m5s', win: '5s' })).toEqual(['chows', 'closed', 'quadruple', 'single', 'void']);
    const repeat = score({ hand: '123789m123789p9s', win: '9s' });
    expect(repeat.items.filter(i => ['mixed_double', 'two_ends'].includes(i.key)).reduce((s, i) => s + i.value, 0)).toBe(3);
  });
  test('Four Pure Shifted Pungs includes All Pungs but can earn a separate terminal point', () => {
    const low = { hand: '222333444m8s', win: '8s', melds: ['pon:111m'] };
    expect(keys(low)).toEqual(['four_shifted_pungs', 'no_honors', 'single', 'terminal_pung', 'three_hidden', 'void']);
    expect(score(low).basePoints).toBe(68);
    expect(keys({ hand: '666777888m8s', win: '8s', melds: ['minkan:9999m'] })).toContain('terminal_pung');
    expect(keys({ hand: '222333444m8s', win: '8s', melds: ['pon:555m'] })).not.toContain('terminal_pung');
  });
  test('one split only, with special hands and quads in pairs', () => {
    expect(keys({ hand: '1122334455667p', win: '7p' })).toEqual(['shifted_pairs']);
    expect(keys({ hand: '111199m2244p77s5z', win: '5z' })).toEqual(['hog', 'pairs']);
    expect(keys({ hand: '19m19p19s1234567z', win: '1m' })).toEqual(['orphans']);
    expect(keys({ hand: '119m19p19s123456z', win: '7z', tsumo: true })).toEqual(['fully_closed', 'orphans']);
    expect(keys({ hand: '1112345678999m', win: '9m' })).toEqual(['gates', 'hog', 'straight']);
    expect(keys({ hand: '1112345679999m', win: '8m' })).not.toContain('gates');
    expect(scoreHand({ ...config, hand: '147m258p369s12z', win: '3z' })).toBeNull();
  });
  test('value winds stack, while the strongest wind and dragon patterns remove implied bonuses', () => {
    expect(keys({ hand: '234m345p456s1166z', win: '1z' })).toEqual(['closed', 'mixed_shifted_chows', 'prevalent', 'seat', 'types']);
    expect(keys({ hand: '1112223334445z', win: '5z' })).toEqual(['big_four', 'four_hidden', 'honors', 'single']);
    expect(keys({ hand: '1115556667773z', win: '3z' })).toEqual(['big_three', 'four_hidden', 'honors', 'prevalent', 'seat', 'single']);
    expect(keys({ hand: '11122233344z34m', win: '2m' })).toEqual(['closed', 'half', 'little_four', 'prevalent', 'seat', 'three_hidden']);
  });
  test('a claimed pung loses its concealed-set bonus. Fully open wins exclude the pair wait', () => {
    const pung = { hand: '222m333p444s6677z', win: '6z' };
    expect(keys(pung)).toContain('three_hidden');
    expect(keys({ ...pung, tsumo: true })).toContain('four_hidden');
    expect(keys({ hand: '5z', win: '5z', melds: ['chi:123m', 'chi:123p', 'chi:123s', 'chi:456m'] }))
      .toEqual(['melded', 'mixed_triple', 'short']);
  });
  test('kong counts, concealed bonuses and the mixed six-point case', () => {
    const a = { hand: '123456m7z', win: '7z' };
    const mixed = score({ ...a, melds: ['ankan:2222s', 'kakan:8888p'] });
    expect(mixed.items.filter(i => i.key.includes('kong')).map(i => i.value)).toEqual([4, 2]);
    const hidden = keys({ ...a, melds: ['ankan:2222s', 'ankan:8888p'] });
    expect(hidden).toContain('two_hidden_kongs');
    expect(hidden).not.toContain('two_hidden');
    const melds = ['minkan:2222m', 'minkan:5555p', 'minkan:7777s'];
    expect(keys({ hand: '234s7z', win: '7z', melds })).toContain('three_kongs');
    expect(keys({ hand: '7z', win: '7z', melds: [...melds, 'minkan:6666z'] })).toEqual(['dragon', 'four_kongs', 'melded']);
    expect(keys({ hand: '123456m456p7z', win: '7z', melds: ['minkan:6666z'] })).toContain('melded_kong');
  });
  test('last draw, last discard, replacement, flower and robbing cases', () => {
    const open = { hand: '345p678s44z34m', win: '2m', melds: ['chi:789m'] };
    expect(keys({ ...open, houtei: true })).toEqual(['last_claim']);
    expect(keys({ ...open, tsumo: true, haitei: true })).toEqual(['last_draw']);
    expect(keys({ ...open, tsumo: true, rinshan: true })).toEqual(['replacement']);
    expect(keys({ ...open, tsumo: true, rinshan: true, flowerReplacement: true })).toEqual(['draw']);
    expect(keys({ ...open, chankan: true, lastCopy: true })).toEqual(['rob']);
  });
});

describe('knitted competition shapes', () => {
  test('all six assignments, with and without an exposed set, share exact shanten and waits', () => {
    for (const knit of KNITS) for (const melds of [0, 1]) {
      const c = Array<number>(34).fill(0);
      for (const k of knit) c[k] = 1;
      if (!melds) c[31] = 3;
      c[27] = 2;
      const original = c.slice();
      expect(isAgari(c, rules.forms)).toBe(true);
      expect(isAgari(c)).toBe(false);
      expect(shanten(c, melds, rules.forms)).toBe(-1);
      for (const k of knit) {
        c[k]!--;
        expect(shanten(c, melds, rules.forms)).toBe(0);
        expect(waitsOf(c, rules.forms)).toContain(k);
        c[k]!++;
      }
      expect(c).toEqual(original);
    }
  });
  test('knitted singles, pairs, melds and wait placement', () => {
    expect(keys({ hand: '147m258p3s123456z', win: '7z' })).toEqual(['greater']);
    expect(keys({ hand: '147m258p36s12345z', win: '6z' })).toEqual(['lesser']);
    expect(keys({ hand: '147m258p369s1234z', win: '5z' })).toEqual(['knitted', 'lesser']);
    const called = { hand: '147m258p369s1z', win: '1z', melds: ['pon:555z'] };
    expect(keys(called)).toEqual(['dragon', 'knitted', 'single', 'types']);
    expect(score(called).groups?.filter(g => g.win)).toEqual([{ kinds: [27, 27], win: true }]);
    expect(keys({ ...called, hand: '147m258p36s11z', win: '9s' })).toEqual(['dragon', 'knitted', 'types']);
    const c = countIds(parseTiles('147m258p369s1234z'));
    expect(waitsOf(c, rules.forms)).toEqual(parseKinds('567z'));
    expect(scoreHand({ ...config, hand: '147m258p369s1123z', win: '4z' })).toBeNull();
  });
});

test('discarding a third copy enables Last Tile on the fourth in a prospective wait', () => {
  const wall = stackWall(config, { hands: [below.hand], draws: '4z44s7z4s' });
  const g = Game.create(config, 'last copy projection', { walls: [wall] });
  g.start();
  for (let seat = 0; seat < 4; seat++) {
    g.act(seat, { type: 'discard', tile: g.hand.players[seat]!.drawn! });
    for (const d of g.decisions()) if (d.options.kind === 'claim') g.act(d.seat, { type: 'pass' });
  }
  const v = projectView(g, 0), k = kindOf(v.drawn!);
  expect(waitOutlook(v, v.hand).find(w => w.kind === k)?.ron).toBeNull();
  expect(waitOutlook(v, v.hand, { proposedDiscards: [k] }).find(w => w.kind === k)?.ron?.basePoints).toBe(8);
});

test('MCR Last Tile uses three previously exposed copies in outlook, actual claim and replay', () => {
  const wall = stackWall(config, { hands: [below.hand], draws: '4z444s7z4s' });
  const g = Game.create(config, 'last copy', { walls: [wall] });
  g.start();
  for (let step = 0; step < 6; step++) {
    const seat = step % 4;
    if (step === 0 || step === 4) {
      const v = projectView(g, 0);
      const w = waitOutlook(v, v.hand).find(w => w.kind === kindOf(parseTiles('4s')[0]!));
      expect(w?.ron?.basePoints ?? null).toBe(step ? 8 : null);
    }
    g.act(seat, { type: 'discard', tile: g.hand.players[seat]!.drawn! });
    for (const d of g.decisions()) if (d.options.kind === 'claim') {
      if (d.seat === 0) expect(d.options.ron).toBe(step === 5);
      g.act(d.seat, { type: d.seat === 0 && d.options.ron ? 'ron' : 'pass' });
    }
  }
  expect(g.state.lastResult?.deltas).toEqual([32, -16, -8, -8]);
  expect(g.state.lastResult?.wins[0]?.evaluation.items.some(i => i.key === 'last_copy')).toBe(true);
  expect(Game.replay(config, 'last copy', g.log, { walls: [wall] }).state).toEqual(g.state);
});
