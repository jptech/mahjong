/** Play every guided hand and check the promised choices, scoring patterns and payouts. */
import { describe, expect, test } from 'bun:test';
import { INSTANT_PACING } from '@mahjong/host';
import type { GameUpdate } from '@mahjong/protocol';
import { kindOf, parseKinds, type Action } from '@mahjong/engine';
import { LESSONS, TRACKS } from '../src/tutorial/lessons.ts';
import { explainWin, patternDescription } from '../src/rules/scoring.ts';
import { accepts, PausableScheduler, restrict, TutorialMatch } from '../src/tutorial/runner.ts';
import type { Expect } from '../src/tutorial/types.ts';
import { FakeClock, playLesson } from './drive.ts';

const flush = () => new Promise<void>((r) => setImmediate(r));

describe('lessons', () => {
  for (const lesson of LESSONS) {
    test(`${lesson.id} plays to the end exactly as scripted`, async () => {
      const r = await playLesson(lesson);
      if (!r.complete || r.strays || r.error) console.log(r.log.join('\n'));
      expect(r.error).toBeUndefined();
      expect(r.complete).toBe(true);
      // every decision the player saw was one a beat asked for
      expect(r.strays).toBe(0);
      // and the lesson never talked past a hand the player could have won
      expect(r.hiddenWins).toBe(0);
      expect(r.beatsSeen).toBe(lesson.beats.length);
      if (lesson.ending === 'safe') {
        // somebody else paid: strategy.test.ts checks who and why
        expect(r.win).toBeNull();
        expect(r.result?.wins).toHaveLength(1);
        return;
      }
      // the player won the hand
      expect(r.log.some((l) => l.includes('WIN by You'))).toBe(true);
      expect(r.log.some((l) => l.includes('WIN by') && !l.includes('WIN by You'))).toBe(false);
      // Bloody battle freezes before handEnd, but must still have an explainable score.
      expect(r.win?.seat).toBe(0);
      const { config, dealer = 0 } = lesson;
      for (const item of r.win!.evaluation.items) expect(patternDescription(config.variant, item)).toBeTruthy();
      const explanation = explainWin({ config, variant: config.variant, dealer }, r.win!).join(' ');
      expect(explanation).toContain(r.win!.evaluation.basePoints.toLocaleString('en-US'));
      expect(explanation).not.toMatch(/undefined|NaN/);
      // Concrete amounts and named bonuses in the lesson text must survive rule changes.
      const { evaluation, transfers } = r.win!;
      const patterns = evaluation.items.map((item) => item.key);
      if (lesson.id === 'riichi-1') {
        expect(r.log.some((line) => line.includes('draws 0p'))).toBe(true);
        expect(patterns).toContain('ippatsu');
        expect(patterns).toContain('ura');
        expect(evaluation.summary.han).toBe(7);
      }
      if (lesson.id === 'hk-1') {
        expect(patterns).toContain('seat_flowers');
        expect(patterns).toContain('seat_seasons');
        expect(patterns).toContain('flower_replacement');
      }
      if (lesson.id === 'hk-2') {
        expect(evaluation.summary.faan).toBe(3);
        expect(patterns.sort()).toEqual(['concealed', 'no_flowers', 'self_drawn']);
      }
      if (lesson.id === 'sichuan-1') expect(explanation).toContain('plus 10 for the self-draw');
      if (lesson.id === 'mcr-1') {
        expect(evaluation.summary).toEqual({ fan: 11, flowers: 1 });
        expect(patterns.sort()).toEqual(['closed', 'flowers', 'mixed_triple', 'short']);
        expect(transfers.map(t => t.amount)).toEqual([20, 8, 8]);
      }
      if (lesson.id === 'mcr-2') {
        expect(evaluation.summary).toEqual({ fan: 22, flowers: 0 });
        expect(patterns.sort()).toEqual(['dragon', 'draw', 'knitted', 'single', 'types']);
        expect(transfers.map(t => t.amount)).toEqual([30, 30, 30]);
      }
      if (lesson.id === 'riichi-2') expect(explanation).toContain('26 rounded up');
      if (lesson.id === 'sanma-1') {
        expect(r.log.some((line) => line.includes('You set aside 4z'))).toBe(true);
        expect(patterns).toContain('pinfu');
        expect(patterns).toContain('rinshan');
        expect(patterns).toContain('kita');
        expect(patterns).toContain('dora');
        expect(evaluation.summary.han).toBe(5);
        expect(transfers.map(({ from, amount }) => [from, amount])).toEqual([[1, 4000], [2, 4000]]);
      }
      if (lesson.id === 'american-1') {
        expect(r.log.filter((line) => line.includes('exchange direction')).map((line) => line.trim())).toEqual([
          'exchange direction 1; you get 7m8s9p',
          'exchange direction 2; you get 5s6s7s',
          'exchange direction 3; you get 1f2f9s',
        ]);
        expect(evaluation.items.map((i) => i.name)).toEqual(['Three bridges', 'Jokerless']);
        expect(transfers.map((t) => t.amount)).toEqual([100, 50, 50]);
      }
      if (lesson.id === 'american-2') {
        expect(r.log.some((line) => line.includes('trade 3m for a joker'))).toBe(true);
        expect(evaluation.items.map((i) => i.name)).toEqual(['Three bridges']);
        expect(transfers.map((t) => t.amount)).toEqual([50, 50, 50]);
      }
      if (lesson.id === 'shanghai-1') expect(evaluation.summary).toMatchObject({ flowers: 4, fan: 1, points: 8 });
      if (lesson.id === 'taiwan-1') expect(transfers.map((t) => t.amount)).toEqual([6]);
      if (lesson.id === 'guangdong-1') expect(transfers.map((t) => t.amount)).toEqual([1, 1, 1]);
      if (lesson.id === 'zungjung-1') expect(transfers.map(({ from, amount }) => [from, amount])).toEqual([[1, 85], [2, 25], [3, 25]]);
      if (lesson.id === 'classical-1') {
        expect(evaluation.extra?.scores).toEqual([28, 4, 8, 0]);
        expect(transfers.map(({ from, to, amount }) => [from, to, amount])).toEqual([
          [1, 0, 56], [2, 0, 56], [3, 0, 56], [1, 2, 4], [3, 1, 4], [3, 2, 8],
        ]);
      }
    });
  }

  test('every track has lessons and every lesson a known track', () => {
    for (const t of TRACKS) expect(LESSONS.some((l) => l.track === t.id)).toBe(true);
    for (const l of LESSONS) expect(TRACKS.some((t) => t.id === l.track)).toBe(true);
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
  });
});

/** Press Next through the reading beats until the lesson asks for a move. */
function readThrough(m: TutorialMatch): void {
  for (let i = 0; i < 20 && m.beat?.expect.do === 'next'; i++) m.next();
}

describe('lesson runner', () => {
  test('a wrong move is refused with a nudge, and the right one goes through', async () => {
    const clock = new FakeClock();
    const m = new TutorialMatch({ lesson: LESSONS[0]!, scheduler: clock, pacing: INSTANT_PACING }).start();
    let last: GameUpdate | null = null;
    m.subscribe((u) => (last = u));
    await flush();
    // the reading beats come first
    expect(m.beat?.expect.do).toBe('next');
    readThrough(m);
    await flush();
    const at = m.step.value;
    const u = last as unknown as GameUpdate;
    expect(u.decisionId).not.toBeNull();
    const o = u.view.options!;
    expect(o.kind).toBe('turn');
    // the player is only offered the North wind
    if (o.kind === 'turn') {
      expect(o.discard.length).toBeGreaterThan(0);
      expect(o.discard.every((t) => kindOf(t) === parseKinds('4z')[0])).toBe(true);
      expect(o.tsumo).toBe(false);
    }
    const wrong = u.view.hand.find((t) => kindOf(t) !== parseKinds('4z')[0])!;
    m.submit(u.decisionId!, { type: 'discard', tile: wrong });
    expect(m.nudge.value).not.toBeNull();
    expect(m.step.value).toBe(at);
    const right = [...u.view.hand, u.view.drawn!].find((t) => kindOf(t) === parseKinds('4z')[0])!;
    m.submit(u.decisionId!, { type: 'discard', tile: right });
    expect(m.step.value).toBe(at + 1);
    expect(m.nudge.value).toBeNull();
    m.close();
  });

  test('the table holds still while the player reads', async () => {
    const clock = new FakeClock();
    const m = new TutorialMatch({ lesson: LESSONS[0]!, scheduler: clock, pacing: INSTANT_PACING }).start();
    let last: GameUpdate | null = null;
    m.subscribe((u) => (last = u));
    readThrough(m);
    await flush();
    const u = last as unknown as GameUpdate;
    const tile = [...u.view.hand, u.view.drawn!].find((t) => kindOf(t) === parseKinds('4z')[0])!;
    m.submit(u.decisionId!, { type: 'discard', tile });
    // the beat after the discard is a reading beat: bots must not move however long the clock runs
    expect(m.beat?.expect.do).toBe('next');
    for (let i = 0; i < 50; i++) clock.step();
    await flush();
    const discardsBefore = (last as unknown as GameUpdate).view.players[1]!.discards.length;
    expect(discardsBefore).toBe(0);
    m.next();
    for (let i = 0; i < 50 && !(last as unknown as GameUpdate).view.players[1]!.discards.length; i++) {
      clock.step();
      await flush();
    }
    expect((last as unknown as GameUpdate).view.players[1]!.discards.length).toBe(1);
    m.close();
  });

  test('restrict and accepts agree', () => {
    const turn = { kind: 'turn' as const, discard: [0, 4, 8, 108], riichi: [108], tsumo: true, ankan: [], kakan: [], kyuushu: false };
    expect(restrict(turn, { do: 'discard', tile: '1z' })).toMatchObject({ discard: [108], riichi: [], tsumo: false });
    expect(restrict(turn, { do: 'tsumo' })).toMatchObject({ discard: [], tsumo: true });
    expect(restrict(turn, { do: 'pon' })).toBeNull();
    expect(restrict({ ...turn, kita: [120] }, { do: 'kita' })).toMatchObject({ discard: [], tsumo: false, kita: [120] });
    expect(restrict({ ...turn, kita: [120] }, { do: 'tsumo' })).toMatchObject({ kita: [], tsumo: true });
    const claim = { kind: 'claim' as const, tile: 8, from: 3 as const, source: 'discard' as const, ron: true, pon: [[9, 10]] as [number, number][], minkan: false, chi: [[0, 4]] as [number, number][] };
    expect(restrict(claim, { do: 'chi' })).toMatchObject({ ron: false, pon: [], chi: [[0, 4]] });
    expect(restrict(claim, { do: 'kan' })).toBeNull();
    const a = (x: Action) => x;
    expect(accepts({ do: 'discard', tile: '1m' }, a({ type: 'discard', tile: 1 }))).toBe(true);
    expect(accepts({ do: 'discard', tile: '1m' }, a({ type: 'discard', tile: 4 }))).toBe(false);
    expect(accepts({ do: 'riichi' }, a({ type: 'discard', tile: 4 }))).toBe(false);
    expect(accepts({ do: 'riichi' }, a({ type: 'discard', tile: 4, riichi: true }))).toBe(true);
    expect(accepts({ do: 'kan' }, a({ type: 'ankan', kind: 4 }))).toBe(true);
    expect(accepts({ do: 'exchange', count: 0 }, { type: 'exchange', count: 1, tiles: [] })).toBe(false);
    expect(accepts({ do: 'exchange', count: 0 }, { type: 'exchange', count: 0, tiles: [] })).toBe(true);
    expect(accepts({ do: 'expose', tiles: '3m1j' }, { type: 'expose', tiles: [149, 9] })).toBe(true);
    expect(accepts({ do: 'redeem', tile: '3m' }, { type: 'redeem', tile: 2, joker: 144 })).toBe(false);
    expect(accepts({ do: 'next' }, a({ type: 'pass' }))).toBe(false);
    // a decision offers everything, accepts only the right moves, and needs one of them to be legal
    const decide = { do: 'decide', other: '', choices: [{ move: { do: 'discard', tile: '1z' }, right: true, say: '' }, { move: { do: 'discard', tile: '1m' }, say: '' }] } as const satisfies Expect;
    const open: Expect = { ...decide, choices: [...decide.choices] };
    expect(restrict(turn, open)).toBe(turn);
    expect(restrict({ ...turn, discard: [0, 4] }, open)).toBeNull();
    expect(accepts(open, { type: 'discard', tile: 108 })).toBe(true);
    expect(accepts(open, { type: 'discard', tile: 1 })).toBe(false);
    expect(accepts({ do: 'ask', answers: [] }, { type: 'pass' })).toBe(false);
  });

  test('a paused scheduler holds timers and releases them in order', () => {
    const clock = new FakeClock();
    const s = new PausableScheduler(clock);
    const seen: number[] = [];
    s.setTimeout(() => seen.push(1), 10);
    const h = s.setTimeout(() => seen.push(2), 20);
    s.setTimeout(() => seen.push(3), 30);
    s.pause();
    while (clock.step());
    expect(seen).toEqual([]);
    s.clearTimeout(h);
    s.resume();
    while (clock.step());
    expect(seen).toEqual([1, 3]);
  });
});
