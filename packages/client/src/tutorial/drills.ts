/**
 * Practice drills: endless short exercises dealt from a seeded generator. The hands are random;
 * the answers, counts and explanations are worked out from them by the engine's hand analysis, so
 * there is no answer key to get wrong. Nothing here touches the DOM (see ui/Drills.tsx).
 */
import { decompose, Rng, shantenOrphans, shantenSevenPairs, suitOf, waitsOf, type HandForms, type Kind } from '@mahjong/engine';
import { para, t, type MessageKey } from '../i18n/index.ts';
import { bestOf, judgeDiscard, kinds, rankDiscards, type DiscardRank, type Verdict } from './judge.ts';

export type DrillId = 'waits' | 'discard';

/** Drills are about four sets and a pair. Hands close to another pattern are never dealt. */
const PLAIN: HandForms = { sevenPairs: false, thirteenOrphans: false };

export const DRILLS: { id: DrillId; name: MessageKey; ask: MessageKey; steps: { name: MessageKey; blurb: MessageKey }[] }[] = [
  {
    id: 'waits',
    name: 'Find the waits',
    ask: 'Which tiles complete this hand?',
    steps: [
      { name: 'Easy', blurb: 'Two kinds of tile, one or two answers' },
      { name: 'Medium', blurb: 'One suit, two answers or more' },
      { name: 'Hard', blurb: 'A longer hand in one suit' },
    ],
  },
  {
    id: 'discard',
    name: 'Choose a discard',
    ask: 'Which tile should go?',
    steps: [
      { name: 'Easy', blurb: 'One step from ready, with a clear answer' },
      { name: 'Medium', blurb: 'Several ways to be ready, one best wait' },
      { name: 'Hard', blurb: 'Two steps away, with close calls' },
    ],
  },
];

export interface WaitPuzzle {
  drill: 'waits';
  hand: Kind[];
  /** Sets already finished and not shown. */
  done: number;
  waits: Kind[];
  /** Tiles to choose from, a row for each suit in the hand and one for its honors. */
  rows: Kind[][];
}

export interface DiscardPuzzle {
  drill: 'discard';
  /** All fourteen tiles. */
  hand: Kind[];
  /** Every kind that could go, best first. */
  ranks: DiscardRank[];
  best: Kind[];
}

export type Puzzle = WaitPuzzle | DiscardPuzzle;

const counts = (hand: readonly Kind[]): number[] => {
  const c = new Array<number>(34).fill(0);
  for (const k of hand) c[k]!++;
  return c;
};
const tiles = (c: readonly number[]): Kind[] => c.flatMap((n, k) => new Array<Kind>(n).fill(k));

/** A finished hand of `sets` sets and a pair drawn from `pool`, or null if it needs a fifth copy. */
function complete(rng: Rng, sets: number, pool: readonly Kind[]): number[] | null {
  const c = new Array<number>(34).fill(0);
  const has = new Set(pool);
  const runs = pool.filter((k) => k < 27 && k % 9 <= 6 && has.has(k + 1) && has.has(k + 2));
  for (let i = 0; i < sets; i++) {
    if (runs.length && rng.next() < 0.72) {
      const k = rng.pick(runs);
      c[k]!++;
      c[k + 1]!++;
      c[k + 2]!++;
    } else c[rng.pick(pool)]! += 3;
  }
  c[rng.pick(pool)]! += 2;
  return c.every((n) => n <= 4) ? c : null;
}

const suit = (s: number): Kind[] => Array.from({ length: 9 }, (_, i) => s * 9 + i);
const HONORS: Kind[] = [27, 28, 29, 30, 31, 32, 33];

function waitPuzzle(rng: Rng, step: number): WaitPuzzle | null {
  const suits = rng.shuffle([0, 1, 2]);
  const pool = step === 0 ? [...suit(suits[0]!), ...(rng.next() < 0.4 ? HONORS : suit(suits[1]!))] : suit(suits[0]!);
  const sets = step === 2 ? 3 : 2;
  const c = complete(rng, sets, pool);
  if (!c) return null;
  c[rng.pick(tiles(c))]!--;
  // four of a kind would raise kongs and waits on a tile nobody can have
  if (c.some((n) => n > 3)) return null;
  const hand = tiles(c);
  const groups = new Set(hand.map(suitOf));
  const waits = waitsOf(c, PLAIN);
  if (step === 0 ? groups.size !== 2 || waits.length > 2 : waits.length < 2) return null;
  const rows = [...groups].sort((a, b) => a - b).map((s) => (s < 3 ? suit(s) : HONORS.filter((k) => c[k])));
  return { drill: 'waits', hand, done: 4 - sets, waits, rows };
}

/** What each step asks of the best discard and of the gap to the next best. */
const DISCARD_STEPS = [
  { away: 1, swaps: 2, margin: 0.75 },
  { away: 0, swaps: 1, margin: 0.8 },
  { away: 2, swaps: 3, margin: 0.95 },
] as const;

function discardPuzzle(rng: Rng, step: number): DiscardPuzzle | null {
  const want = DISCARD_STEPS[step]!;
  const c = complete(rng, 4, [...suit(0), ...suit(1), ...suit(2), ...HONORS]);
  if (!c) return null;
  for (let i = 0; i < want.swaps; i++) c[rng.pick(tiles(c))]!--;
  for (let i = 0; i < want.swaps; i++) c[rng.int(34)]!++;
  if (c.some((n) => n > 3)) return null;
  const ranks = rankDiscards(c, 0, PLAIN, c.map((n) => 4 - n));
  const top = ranks[0]!;
  const best = bestOf(ranks);
  const next = ranks[best.length];
  if (top.shanten !== want.away || best.length > 3 || !next) return null;
  const near = ranks.filter((r) => r.shanten === top.shanten);
  // the medium step is a choice between ready hands, so there has to be one
  if (step !== 0 && near.length === best.length) return null;
  if (next.shanten === top.shanten && next.live > top.live * want.margin) return null;
  // another pattern as near as this one would make the question a different one
  if (shantenSevenPairs(c) <= top.shanten || shantenOrphans(c) <= top.shanten) return null;
  return { drill: 'discard', hand: tiles(c), ranks, best: best.map((r) => r.kind) };
}

/** Deal an exercise. The same drill, step and seed always give the same one. */
export function dealPuzzle(drill: DrillId, step: number, seed: string): Puzzle {
  const rng = new Rng(`drill:${drill}:${step}:${seed}`);
  for (let i = 0; i < 20_000; i++) {
    const p = drill === 'waits' ? waitPuzzle(rng, step) : discardPuzzle(rng, step);
    if (p) return p;
  }
  throw new Error(`no ${drill} exercise for step ${step}`);
}

/** The hand in the sets it makes with `tile`: the finished groups, in order. */
export function finished(p: WaitPuzzle, tile: Kind): Kind[][] {
  const reading = decompose(counts([...p.hand, tile]))[0];
  if (!reading) return [];
  const groups = reading.blocks.map((b) => (b.type === 'run' ? [b.kind, b.kind + 1, b.kind + 2] : [b.kind, b.kind, b.kind]));
  return [...groups.sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!), [reading.pair, reading.pair]];
}

export interface WaitVerdict extends Verdict {
  missed: Kind[];
  extra: Kind[];
}

export function gradeWaits(p: WaitPuzzle, picked: readonly Kind[]): WaitVerdict {
  const missed = p.waits.filter((k) => !picked.includes(k));
  const extra = picked.filter((k) => !p.waits.includes(k)).sort((a, b) => a - b);
  const n = p.waits.length;
  if (!missed.length && !extra.length) return { ok: true, missed, extra, say: n === 1 ? t('That’s the only one.') : n === 2 ? t('You found both.') : t('You found all {count}.', { count: n }) };
  return {
    ok: false, missed, extra,
    say: para(
      extra.length > 0 && t('{tiles} doesn’t complete the hand.|{tiles} don’t complete the hand.', { n: extra.length, tiles: kinds(extra) }),
      missed.length > 0 && t('You missed {tiles}.', { tiles: kinds(missed) }),
    ),
  };
}

export const gradeDiscard = (p: DiscardPuzzle, kind: Kind): Verdict => judgeDiscard(p.ranks, kind);
