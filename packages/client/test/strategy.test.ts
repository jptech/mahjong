/**
 * Lessons where the learner decides. Every wrong answer has to explain itself and allow another
 * try, every right one has to lead to the end, and every count, wait and comparison in the
 * feedback is worked out again here from the table the learner sees.
 */
import { describe, expect, test } from 'bun:test';
import { assessThreats, seenCounts, tileDanger } from '@mahjong/ai';
import { countIds, getVariant, kindOf, parseKinds, scoreHand, shanten, waitOutlook, type Action, type PlayerView } from '@mahjong/engine';
import type { GameUpdate } from '@mahjong/protocol';
import { bestMoves, bestOf, judgeMove, rankDiscards, type DiscardRank } from '../src/tutorial/judge.ts';
import { LESSONS, lessonById } from '../src/tutorial/lessons.ts';
import { accepts, type TutorialMatch } from '../src/tutorial/runner.ts';
import type { Lesson } from '../src/tutorial/types.ts';
import { playLesson, type Run } from './drive.ts';

const rulesOf = (v: PlayerView) => getVariant(v.variant).coreRules(v.config.opts);
const tilesOf = (v: PlayerView) => [...v.hand, ...(v.drawn !== null ? [v.drawn] : [])];
const meldsOf = (v: PlayerView) => v.players[0]!.melds.length;

/** Every different move the engine allows. */
function legal(v: PlayerView): Action[] {
  const o = v.options;
  if (o?.kind === 'turn') {
    return [
      ...o.discard.map((tile): Action => ({ type: 'discard', tile })),
      ...o.riichi.map((tile): Action => ({ type: 'discard', tile, riichi: true })),
      ...(o.reveal ?? []).map((tile): Action => ({ type: 'discard', tile, reveal: true })),
      ...o.ankan.map((kind): Action => ({ type: 'ankan', kind })),
      ...o.kakan.map((tile): Action => ({ type: 'kakan', tile })),
      ...(o.tsumo ? [{ type: 'tsumo' } as const] : []),
    ];
  }
  if (o?.kind !== 'claim') return [];
  return [
    { type: 'pass' },
    ...o.pon.map((tiles): Action => ({ type: 'pon', tiles })),
    ...o.chi.map((tiles): Action => ({ type: 'chi', tiles })),
    ...(o.minkan ? [{ type: 'minkan' } as const] : []),
    ...(o.ron ? [{ type: 'ron' } as const] : []),
  ];
}

const ranksOf = (v: PlayerView): DiscardRank[] => rankDiscards(countIds(tilesOf(v)), meldsOf(v), rulesOf(v).forms, seenCounts(v).unseen);

/** Steps from ready after a call and the best discard that follows it. */
function afterCall(v: PlayerView, a: Action): number {
  const used = 'tiles' in a ? a.tiles : [];
  const left = countIds(tilesOf(v).filter((t) => !used.includes(t)));
  return rankDiscards(left, meldsOf(v) + 1, rulesOf(v).forms, seenCounts(v).unseen)[0]!.shanten;
}

/** Hold one piece of feedback to the table. */
function checkFacts(v: PlayerView, a: Action, say: string): void {
  const { unseen } = seenCounts(v);
  if (a.type === 'discard') {
    const ranks = ranksOf(v);
    const mine = ranks.find((r) => r.kind === kindOf(a.tile))!;
    // the first count is of the tile just tried; any other must be the best on offer
    const counts = [...say.matchAll(/(\d+) unseen tiles|(?:leaves|at) (\d+)[.,]/g)].map((m) => Number(m[1] ?? m[2]));
    if (counts.length) expect(counts[0]).toBe(mine.live);
    for (const n of counts.slice(1)) expect(n).toBe(ranks[0]!.live);
    // `ready on` and `waits on` name exactly the tiles that win
    const waits = say.match(/(?:ready on|waits? on|ready, but only on) ((?:\[[^\]]+\](?: or | and )?)+)/i);
    if (waits && !say.includes('unlikely')) {
      const rest = tilesOf(v).filter((t) => t !== a.tile);
      const named = [...waits[1]!.matchAll(/\[([^\]]+)\]/g)].flatMap((m) => parseKinds(m[1]!)).sort((x, y) => x - y);
      expect(named).toEqual(waitOutlook(v, rest, { riichi: !!a.riichi }).map((w) => w.kind));
    }
    if (/No other discard leaves as many/.test(say)) expect(bestOf(ranks)).toEqual([mine]);
    if (/one step from ready/.test(say)) expect(mine.shanten).toBe(1);
    if (/no longer be ready|can’t be finished by one tile/.test(say)) expect(mine.shanten).toBeGreaterThan(0);
  }
  if (a.type === 'pon' || a.type === 'chi' || a.type === 'pass') {
    const now = shanten(countIds(tilesOf(v)), meldsOf(v), rulesOf(v).forms);
    const calls = legal(v).filter((x) => x.type === 'pon' || x.type === 'chi');
    for (const c of a.type === 'pass' ? calls : [a]) {
      if (/no closer|gains nothing/.test(say)) expect(afterCall(v, c)).toBeGreaterThanOrEqual(now);
      if (/brings you to ready/.test(say)) expect(afterCall(v, c)).toBe(0);
      if (/closer\.$/.test(say) && !/no closer/.test(say)) expect(afterCall(v, c)).toBeLessThan(now);
    }
  }
  const single = say.match(/(?:Only one more|a single) \[(\w\w)\] (?:is )?unseen/);
  if (single) expect(unseen[parseKinds(single[1]!)[0]!]).toBe(1);
  expect(say.length).toBeGreaterThan(20);
}

const describeMove = (l: Lesson, step: number, a: Action) => `${l.id} #${step} ${JSON.stringify(a)}`;

/** Try every wrong answer to the open question and make sure it is refused, explained and repeatable. */
function tryWrong(m: TutorialMatch, u: GameUpdate, seen: Set<string>): void {
  const e = m.beat!.expect;
  const step = m.step.value;
  expect(m.guide.value.quiet).toBe(e.do !== 'play');
  if (e.do === 'ask') {
    for (const [i, a] of e.answers.entries()) {
      if (a.right) continue;
      m.answer(i);
      expect(m.verdict.value).toEqual({ ok: false, say: a.say });
      expect(m.tried.value.has(i)).toBe(true);
      expect(m.step.value).toBe(step);
      expect(m.reading).toBe(false);
    }
    return;
  }
  const before = JSON.stringify(u.view.options);
  for (const a of legal(u.view)) {
    const right = e.do === 'decide' ? accepts(e, a) : judgeMove(u.view, a).ok;
    if (e.do === 'decide') {
      const i = e.choices.findIndex((c) => accepts(c.move, a));
      seen.add(`${step}:${i}`);
      checkFacts(u.view, a, i < 0 ? e.other : e.choices[i]!.say);
    }
    if (right) continue;
    m.submit(u.decisionId!, a);
    const say = m.verdict.value;
    if (!say || say.ok || m.step.value !== step) throw new Error(`no correction for ${describeMove(m.lesson, step, a)}`);
    expect(say.say).toBeTruthy();
    // the same question is still open, with nothing played and nothing taken away
    expect(m.reading).toBe(false);
  }
  expect(JSON.stringify(u.view.options)).toBe(before);
}

/** Follow every combination of right answers. */
async function everyPath(lesson: Lesson, visit: (r: Run) => void, onQuestion?: (m: TutorialMatch, u: GameUpdate) => void): Promise<number> {
  const todo: number[][] = [[]];
  let paths = 0;
  while (todo.length) {
    const prefix = todo.pop()!;
    const taken: number[] = [];
    visit(await playLesson(lesson, {
      ...(onQuestion ? { onQuestion } : {}),
      choose: (moves) => {
        const at = taken.length;
        if (at >= prefix.length) for (let j = 1; j < moves.length; j++) todo.push([...taken, j]);
        taken.push(prefix[at] ?? 0);
        return taken[at]!;
      },
    }));
    if (++paths > 200) throw new Error(`${lesson.id} branches too widely to check`);
  }
  return paths;
}

const DECIDING = LESSONS.filter((l) => l.beats.some((b) => ['ask', 'decide', 'play'].includes(b.expect.do)));

describe('lessons where the learner decides', () => {
  test('the strategy course asks for more decisions than it gives instructions', () => {
    const course = LESSONS.filter((l) => l.track === 'strategy');
    const asks = course.flatMap((l) => l.beats).filter((b) => ['ask', 'decide', 'play'].includes(b.expect.do)).length;
    const told = course.flatMap((l) => l.beats).filter((b) => b.expect.do === 'discard').length;
    expect(asks).toBeGreaterThan(told);
  });

  for (const lesson of DECIDING) {
    test(`${lesson.id}: wrong answers are explained and safe, and every right answer leads to the end`, async () => {
      const seen = new Set<string>();
      await everyPath(lesson, (r) => {
        if (!r.complete || r.error) console.log(r.log.join('\n'));
        expect(r.error).toBeUndefined();
        expect(r.complete).toBe(true);
        expect(r.strays).toBe(0);
        expect(r.hiddenWins).toBe(0);
        expect(r.win?.seat === 0).toBe(lesson.ending !== 'safe');
      }, (m, u) => tryWrong(m, u, seen));
      // every piece of feedback is reachable, so none is left over from an earlier draft
      lesson.beats.forEach((b, step) => {
        if (b.expect.do === 'decide') b.expect.choices.forEach((_, i) => expect(seen.has(`${step}:${i}`)).toBe(true));
        if (b.expect.do === 'ask') expect(b.expect.answers.filter((a) => a.right).length).toBe(1);
      });
    });
  }

  test('where the question is what to build, the right discards beat all the others', async () => {
    for (const id of ['play-1', 'play-2', 'taiwan-1', 'basics-2']) {
      await playLesson(lessonById(id)!, {
        onQuestion: (m, u) => {
          const e = m.beat!.expect;
          if (e.do !== 'decide' || u.view.options?.kind !== 'turn') return;
          const good = (r: DiscardRank) => e.choices.some((c) => c.right && c.move.do === 'discard' && parseKinds(c.move.tile!).includes(r.kind));
          const ranks = ranksOf(u.view);
          const worst = ranks.filter(good).at(-1)!;
          for (const r of ranks.filter((x) => !good(x))) {
            expect(r.shanten > worst.shanten || (r.shanten === worst.shanten && r.live <= worst.live)).toBe(true);
          }
        },
      });
    }
  });
});

describe('what the lessons say about the table', () => {
  const at = async (id: string, step: number): Promise<PlayerView> => {
    let view: PlayerView | null = null;
    await playLesson(lessonById(id)!, { onQuestion: (m, u) => { if (m.step.value === step) view = u.view; } });
    if (!view) throw new Error(`${id} never asks anything at ${step}`);
    return view;
  };
  const shown = (v: PlayerView, kind: string) => v.players.flatMap((p) => p.discards).filter((d) => !d.claimed && kindOf(d.tile) === parseKinds(kind)[0]).length;

  test('play-2: two-sided, closed and edge waits, and the copies left', async () => {
    const forms = { sevenPairs: false, thirteenOrphans: false };
    const completes = (pair: string) => {
      const c = countIds([]);
      for (const k of parseKinds(pair + '11z')) c[k]!++;
      return Array.from({ length: 34 }, (_, k) => k).filter((k) => { c[k]!++; const won = shanten(c, 3, forms) < 0; c[k]!--; return won; });
    };
    expect(completes('12p')).toEqual(parseKinds('3p'));
    expect(completes('45p')).toEqual(parseKinds('36p'));
    expect(completes('46p')).toEqual(parseKinds('5p'));
    const v = await at('play-2', 3);
    const waits = waitOutlook(v, v.hand);
    expect(waits.map((w) => w.kind)).toEqual(parseKinds('25p'));
    expect(shown(v, '2p')).toBe(2);
    expect(waits.reduce((n, w) => n + seenCounts(v).unseen[w.kind]!, 0)).toBe(6);
  });

  test('play-3: a closed hand has the one faan it needs, and the open one gets it from the dragons', async () => {
    const config = { variant: 'hk', opts: { minFaan: 1, length: 'east', flowers: 'off' } } as const;
    expect(lessonById('play-3')!.config).toEqual(config);
    const closed = scoreHand({ ...config, hand: '234m555m78p456s99s', win: '9p' })!;
    expect(closed.valid).toBe(true);
    expect(closed.items.map((i) => i.key)).toEqual(['concealed']);
    expect(scoreHand({ ...config, hand: '555m78p456s99s', melds: ['chi:234m'], win: '9p' })!.valid).toBe(false);
    const r = await playLesson(lessonById('play-3')!);
    expect(r.win!.evaluation.items.map((i) => i.key)).toEqual(['dragon_32']);
    expect(r.win!.evaluation.summary.faan).toBe(1);
  });

  test('play-4: Owl shows three bamboo pungs and has thrown none, and the dangerous tile is the one that wins', async () => {
    const v = await at('play-4', 4);
    const owl = v.players[3]!;
    expect(owl.melds).toHaveLength(3);
    expect(owl.melds.every((m) => m.tiles.every((t) => kindOf(t) >= 18 && kindOf(t) < 27))).toBe(true);
    expect(owl.discards.map((d) => kindOf(d.tile))).toEqual(parseKinds('9m1p1z'));
    const seen = seenCounts(v);
    const threat = assessThreats(v, 0).find((t) => t.seat === 3)!;
    expect(threat.flush).toBe(2);
    const danger = (k: string) => tileDanger(v, parseKinds(k)[0]!, threat, seen);
    for (const k of ['1p', '3p']) expect(danger(k)).toBeLessThan(danger('5s') / 2);
    // [13p] really is the cheapest part of the hand to break
    const ranks = ranksOf(v).filter((r) => r.kind !== parseKinds('5s')[0]);
    expect(ranks.slice(0, 2).map((r) => r.kind).sort((a, b) => a - b)).toEqual(parseKinds('13p'));
    const later = await at('play-4', 5);
    expect(shown(later, '4z')).toBe(3);
    expect(seenCounts(later).unseen[parseKinds('4z')[0]!]).toBe(0);
    const r = await playLesson(lessonById('play-4')!);
    expect(r.log.some((l) => l.includes('WIN by Left ron'))).toBe(true);
    expect(r.log.findLast((l) => l.includes('discards'))).toContain('Right discards 5s');
    const [you, crane, tortoise] = r.result!.deltas;
    expect(crane!).toBeLessThan(you!);
    expect(crane!).toBeLessThan(tortoise!);
    // with the 5 of bamboo thrown instead, that bill would have been yours
    expect(you!).toBeLessThanOrEqual(0);
  });

  test('riichi-3: the safe tiles are the ones furiten rules out', async () => {
    for (const [step, tile, others] of [[3, '9s', '1p4z'], [4, '1p', '4z'], [5, '4z', '']] as const) {
      const v = await at('riichi-3', step);
      const t = assessThreats(v, 0).find((x) => x.seat === 2)!;
      expect(v.players[2]!.riichi).toBeTruthy();
      const held = new Set(tilesOf(v).map(kindOf));
      // the one named is certain, and nothing else in the hand is
      expect([...held].filter((k) => t.safe.has(k))).toEqual(parseKinds(tile));
      for (const k of others ? parseKinds(others) : []) expect(tileDanger(v, k, t, seenCounts(v))).toBeGreaterThan(0);
    }
  });

  test('play-5: no kong complicates the hand, and there is a call to make and one to refuse', async () => {
    const calls = new Set<string>();
    await playLesson(lessonById('play-5')!, {
      onQuestion: (_m, u) => {
        const o = u.view.options!;
        if (o.kind === 'turn') expect([...o.ankan, ...o.kakan]).toEqual([]);
        if (o.kind === 'claim' && !o.ron) {
          expect(o.minkan).toBe(false);
          calls.add(bestMoves(u.view)[0]!.type);
        }
      },
    });
    expect([...calls].sort()).toEqual(['pass', 'pon']);
  });
});
