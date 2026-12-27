/** Chinese Classical scoring, including the worked settlement in the rule book. */
import { describe, expect, test } from 'bun:test';
import { Game, kindOf, projectView, scoreHand, stackWall, waitOutlook, type HandSpec, type RulesetConfig } from '../src/index.ts';

const config: RulesetConfig = { variant: 'classical', opts: {} };
const chows = { hand: '123m456p789s23s77m', win: '4s', seatWind: 1 };
const score = (s: HandSpec) => scoreHand({ ...s, variant: 'classical' })!;
const keys = (s: HandSpec) => score(s).items.map(i => i.key);

describe('Chinese Classical points and doubles', () => {
  test('a discard and a concealed self-draw pay everyone’s shares, with East doubled', () => {
    const won = score(chows);
    expect(won.summary).toEqual({ points: 10, doubles: 1 });
    expect([won.basePoints, won.value]).toEqual([20, 80]);
    const drawn = score({ ...chows, tsumo: true });
    expect(drawn.summary).toEqual({ points: 12, doubles: 2 });
    expect([drawn.basePoints, drawn.value]).toEqual([48, 192]);
    expect(score({ ...chows, seatWind: 0 }).value).toBe(120);
    expect(score({ ...chows, opts: { winPoints: 20 } }).value).toBe(160);
  });

  test('a pair finish earns separate points for a major pair and a single wait', () => {
    // Concealed 222s + 111p = 12, exposed 555m + added red kong = 18.
    // 30 + 10 for winning + 2 + 2 + 2. The dragon kong and All Pungs each double it.
    const h = { hand: '222s111p1z', win: '1z', seatWind: 3, roundWind: 1, melds: ['pon:555m', 'kakan:7777z'] };
    expect(score(h).summary).toEqual({ points: 46, doubles: 2 });
    expect(score(h).basePoints).toBe(184);
    expect(score({ ...h, seatWind: 0, roundWind: 0 }).basePoints).toBe(200);
    expect(score(h).groups?.at(-1)?.win).toBe(true);
  });

  test('a claimed kong preserves a concealed pung for doubles but scores exposed points', () => {
    const hand = { hand: '111m222p34s66z', win: '5s', tsumo: true };
    expect(score({ ...hand, melds: ['minkan:8888s'] }).summary).toEqual({ points: 34, doubles: 2 });
    expect(score({ ...hand, melds: ['kakan:8888s'] }).summary).toEqual({ points: 34, doubles: 0 });
    expect(score({ ...hand, melds: ['ankan:8888s'] }).summary).toEqual({ points: 42, doubles: 2 });
  });

  test('dragon combinations replace the individual doubles and keep the pair points', () => {
    const little = { hand: '123m789p5556667z', win: '7z' };
    expect(score(little).summary).toEqual({ points: 34, doubles: 3 });
    expect(keys(little)).not.toContain('dragons');
    const big = { hand: '123m55p55566677z', win: '7z' };
    expect(keys(big)).toContain('big_dragons');
    expect(keys(big)).not.toContain('dragons');
    expect(score(big).summary.doubles).toBe(5);
    expect(score({ ...big, opts: { limit: 500 } }).basePoints).toBe(500);
  });

  test('wind doubles stack and a value pair prevents All Chows', () => {
    const east = score({ hand: '234m456p78s55z', win: '9s', melds: ['pon:111z'] });
    expect(east.summary).toEqual({ points: 16, doubles: 2 });
    expect(keys({ ...chows, hand: '123m456p789s23s11z' })).not.toContain('all_chows');
    expect(keys({ ...chows, hand: '123m456p789s23s33z' })).toContain('all_chows');
  });

  test('seat bonuses need both matching tiles. All eight add 32 points and three doubles.', () => {
    expect(score({ ...chows, flowers: '2f' }).summary).toEqual({ points: 14, doubles: 1 });
    expect(score({ ...chows, flowers: '2f2y' }).summary).toEqual({ points: 18, doubles: 2 });
    expect(score({ ...chows, flowers: '1234f1234y' }).summary).toEqual({ points: 42, doubles: 4 });
    const plain = Game.create({ variant: 'classical', opts: { flowers: false } }, 'plain');
    plain.start();
    expect(plain.hand.wall).toHaveLength(136);
    expect(plain.remainingLive()).toBe(69);
  });

  test('last draw replaces the ordinary self-draw bonus and may stack with a kong replacement', () => {
    const last = { ...chows, tsumo: true, haitei: true };
    expect(score(last).summary).toEqual({ points: 10, doubles: 3 });
    expect(keys({ ...last, rinshan: true })).toContain('replacement');
    expect(keys({ ...last, flowerReplacement: true })).not.toContain('replacement');
  });

  test('a named limit beats a capped split, and otherwise the best uncapped split is shown', () => {
    // 111 222 333 44 and 11 123 234 234 both reach 500 with East and the flowers.
    const h = { hand: '1112223334m111z', win: '4m', flowers: '1234f1y', opts: { limit: 500 } };
    const treasure = score({ ...h, tsumo: true });
    expect(treasure.items).toMatchObject([{ key: 'treasure', limit: true }]);
    expect(treasure.groups?.at(-1)).toEqual({ kinds: [3, 3], win: true });
    const discard = score(h);
    expect(discard.items.map(i => i.key)).toContain('all_pungs');
    expect(discard.groups).toEqual(treasure.groups);
    expect(discard.basePoints).toBe(500);
  });

  test('limit hands are exclusive and respect the selected cap', () => {
    const examples: [string, HandSpec][] = [
      ['heaven', { ...chows, seatWind: 0, tsumo: true, tenhou: true }],
      ['orphans', { hand: '19m19p19s1234567z', win: '7z' }],
      ['four_kongs', { hand: '5p', win: '5p', melds: ['ankan:1111m', 'minkan:2222p', 'minkan:3333s', 'kakan:4444s'] }],
      ['big_winds', { hand: '22p11122233344z', win: '4z' }],
      ['scholars', { hand: '222m55p55566677z', win: '7z' }],
      ['honors', { hand: '1112225556667z', win: '7z' }],
      ['terminals', { hand: '111999m11199p99s', win: '9s' }],
      ['green', { hand: '223344666888s6z', win: '6z' }],
      ['gates', { hand: '1112345678999m', win: '5m' }],
      ['treasure', { hand: '111m333p555777s2z', win: '2z', tsumo: true }],
      ['concealed_suit', { hand: '1233445567899p', win: '9p', tsumo: true }],
      ['moon', { hand: '123m456p789s23p77m', win: '1p', houtei: true }],
      ['plum', { hand: '123m456p789s46p77m', win: '5p', tsumo: true, rinshan: true }],
      ['pole', { hand: '123m456p789s34s77m', win: '2s', chankan: true }],
    ];
    for (const [key, spec] of examples) {
      const e = score({ ...spec, opts: { limit: 500 } });
      expect(e.items).toMatchObject([{ key, value: 500, limit: true }]);
      expect(e.summary).toEqual({});
      expect(e.basePoints).toBe(500);
    }
    expect(score({ hand: '1199m3344p5566s7z', win: '7z' })).toBeNull();
  });
});

describe('Chinese Classical settlement', () => {
  const hands = ['111m222p3456789p', chows.hand, '999m123456789p1z', '234568m123467s2z'];
  function win(draws: string) {
    const wall = stackWall(config, { hands, draws });
    const g = Game.create(config, 'settle', { walls: [wall] });
    g.start();
    const view = projectView(g, 1);
    expect(view.lastResult).toBeNull();
    expect(waitOutlook(view, view.hand)[0]?.ron?.extra?.scores).toBeUndefined();
    for (let step = 0; step < 5; step++) {
      const seat = step % 4;
      const tile = g.hand.players[seat]!.drawn!;
      g.act(seat, { type: 'discard', tile });
      for (const { seat: to, options } of g.decisions()) if (options.kind === 'claim') {
        g.act(to, { type: to === 1 && options.ron ? 'ron' : 'pass' });
      }
      if (g.state.lastResult) break;
    }
    expect(g.state.lastResult?.kind).toBe('win');
    expect(Game.replay(config, 'settle', g.log, { walls: [wall] }).state).toEqual(g.state);
    return g.state.lastResult!;
  }

  test('all four hands are shown and the rule book’s three comparisons balance', () => {
    const result = win('3456z4s');
    expect(result.revealed).toHaveLength(4);
    expect(result.wins[0]!.evaluation.extra?.scores).toEqual([12, 20, 8, 0]);
    expect(result.deltas).toEqual([-8, 80, -20, -52]);
    expect(result.wins[0]!.transfers).toHaveLength(6);
  });

  test('winning on East’s opening discard pays an Earthly Hand before differences', () => {
    const result = win('4s');
    expect(result.wins[0]!.evaluation.items[0]!.key).toBe('earth');
    expect(result.deltas).toEqual([-1968, 4000, -1000, -1032]);
    expect(result.dealerRepeats).toBe(false);
  });

  test('Thirteen Orphans can rob a concealed kong', () => {
    const wall = stackWall(config, { hands: ['1111m', '9m19p19s12345677z'], draws: '2s' });
    const g = Game.create(config, 'rob', { walls: [wall] });
    g.start();
    g.act(0, { type: 'ankan', kind: kindOf(g.hand.players[0]!.hand[0]!) });
    expect(g.optionsFor(1)).toMatchObject({ ron: true });
    g.act(1, { type: 'ron' });
    expect(g.hand.wins[0]?.evaluation.extra?.thirteenOrphans).toBe(true);
    expect(g.hand.players[0]!.melds).toHaveLength(0);
  });
});
