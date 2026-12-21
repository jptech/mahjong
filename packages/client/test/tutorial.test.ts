import { describe, expect, test } from 'bun:test';
import { INSTANT_PACING } from '@mahjong/host';
import type { GameUpdate } from '@mahjong/protocol';
import { kindOf, parseKinds, type Action } from '@mahjong/engine';
import { LESSONS, TRACKS } from '../src/tutorial/lessons.ts';
import { explainWin, patternDescription } from '../src/rules/scoring.ts';
import { accepts, PausableScheduler, restrict, TutorialMatch } from '../src/tutorial/runner.ts';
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
      if (lesson.id === 'sichuan-1') expect(explanation).toContain('plus 10 for the self-draw');
      if (lesson.id === 'riichi-2') expect(explanation).toContain('26 rounded up');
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
    const claim = { kind: 'claim' as const, tile: 8, from: 3 as const, source: 'discard' as const, ron: true, pon: [[9, 10]] as [number, number][], minkan: false, chi: [[0, 4]] as [number, number][] };
    expect(restrict(claim, { do: 'chi' })).toMatchObject({ ron: false, pon: [], chi: [[0, 4]] });
    expect(restrict(claim, { do: 'kan' })).toBeNull();
    const a = (x: Action) => x;
    expect(accepts({ do: 'discard', tile: '1m' }, a({ type: 'discard', tile: 1 }))).toBe(true);
    expect(accepts({ do: 'discard', tile: '1m' }, a({ type: 'discard', tile: 4 }))).toBe(false);
    expect(accepts({ do: 'riichi' }, a({ type: 'discard', tile: 4 }))).toBe(false);
    expect(accepts({ do: 'riichi' }, a({ type: 'discard', tile: 4, riichi: true }))).toBe(true);
    expect(accepts({ do: 'kan' }, a({ type: 'ankan', kind: 4 }))).toBe(true);
    expect(accepts({ do: 'next' }, a({ type: 'pass' }))).toBe(false);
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
