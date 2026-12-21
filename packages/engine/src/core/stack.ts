/**
 * Prepared walls: lay out a wall so a hand deals exactly the tiles you ask for. Used by the
 * tutorial (each lesson is a real hand on the real engine) and by tests.
 *
 *   const wall = stackWall({ variant: 'hk', opts: {} }, {
 *     hands: ['123m456p789s1122z3s'],   // seat 0's 13 tiles; other seats get filler
 *     draws: '4s9p',                     // the dealer's first draw, then seat 1's, ...
 *   });
 *   const g = Game.create(config, seed, { walls: [wall] });
 *
 * The deal follows the engine: from the head of the wall, the dealer and then each seat in turn
 * order take four tiles three times, then one each. Live draws continue from the head. Replacement
 * draws (kans, flowers) come from the tail, and riichi's dora indicators sit at fixed places in
 * the dead wall. Every unspecified position is filled with the remaining tiles, shuffled from the
 * seed; unrequested bonus tiles go to the far end of the live wall, out of a short lesson's reach.
 */
import { Rng } from '../rng.ts';
import { parseTiles, type TileId } from '../tiles.ts';
import type { RulesetConfig, Seat } from './types.ts';
import { tailPosition, defaultsOf, variantFor } from './game.ts';

export interface WallSpec {
  /** Starting hands by seat: up to 13 tiles each, the rest (and missing seats) dealt filler. */
  hands?: (string | null | undefined)[];
  /** Live draws after the deal, in order: the dealer's first draw, then the next seat's, … */
  draws?: string;
  /** Replacement draws from the tail of the wall (kans, bonus tiles), in order. */
  tail?: string;
  /** Dora indicators, in the order they are revealed (riichi). */
  dora?: string;
  /** Ura dora indicators (riichi). */
  ura?: string;
}

export interface StackOptions {
  dealer?: Seat;
  seed?: string;
}

/** Build a complete wall (a permutation of the ruleset's tile set) that deals `spec`. */
export function stackWall(config: RulesetConfig, spec: WallSpec, o: StackOptions = {}): TileId[] {
  const variant = variantFor(config.variant);
  const rules = variant.coreRules({ ...defaultsOf(variant), ...config.opts });
  const all: TileId[] = [];
  for (let id = 0; id < (rules.honors ? 136 : 108); id++) all.push(id);
  if (rules.bonusTiles) for (let id = 136; id < 144; id++) all.push(id);
  const allowed = new Set(all);
  const n = all.length;
  const dealer = o.dealer ?? 0;

  const used = new Set<TileId>();
  const take = (s: string | null | undefined): TileId[] => {
    if (!s) return [];
    const ids = parseTiles(s, used);
    for (const id of ids) if (!allowed.has(id)) throw new Error(`stackWall: ${s} uses a tile this ruleset does not have`);
    return ids;
  };
  // Parse in a fixed order so red fives and copies are allocated predictably.
  const hands = [0, 1, 2, 3].map((seat) => take(spec.hands?.[seat]));
  hands.forEach((h, seat) => {
    if (h.length > 13) throw new Error(`stackWall: seat ${seat} is dealt 13 tiles, not ${h.length}`);
  });
  const draws = take(spec.draws);
  const tail = take(spec.tail);
  const dora = take(spec.dora);
  const ura = take(spec.ura);

  const wall: (TileId | undefined)[] = new Array(n);
  const place = (pos: number, id: TileId) => {
    if (wall[pos] !== undefined) throw new Error(`stackWall: two tiles placed at position ${pos}`);
    wall[pos] = id;
  };

  // Dealing order: positions 0..51 go round by round, four (then one) at a time.
  const dealPositions: number[][] = [[], [], [], []];
  let pos = 0;
  for (let round = 0; round < 3; round++)
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) dealPositions[(dealer + i) % 4]!.push(pos++);
  for (let i = 0; i < 4; i++) dealPositions[(dealer + i) % 4]!.push(pos++);
  hands.forEach((h, seat) => h.forEach((id, k) => place(dealPositions[seat]![k]!, id)));
  draws.forEach((id, k) => place(52 + k, id));
  tail.forEach((id, k) => place(tailPosition(n, k), id));
  dora.forEach((id, k) => place(n - 6 - 2 * k, id));
  ura.forEach((id, k) => place(n - 5 - 2 * k, id));

  // Fill the rest: ordinary tiles shuffled; bonus tiles just short of the tail, where replacement
  // draws (from the very end) and live draws (from the head) are least likely to reach them.
  const rng = new Rng(`${o.seed ?? 'stack'}:fill`);
  const rest = rng.shuffle(all.filter((id) => !used.has(id)));
  const plain = rest.filter((id) => id < 136);
  const bonus = rest.filter((id) => id >= 136);
  const free: number[] = [];
  for (let i = 0; i < n; i++) if (wall[i] === undefined) free.push(i);
  const far = free.filter((p) => p >= 52 && p < n - 16);
  const bonusAt = new Set(far.slice(Math.max(0, far.length - bonus.length)));
  let b = 0;
  let q = 0;
  for (const p of free) wall[p] = bonusAt.has(p) && b < bonus.length ? bonus[b++]! : plain[q++] ?? bonus[b++]!;
  return wall as TileId[];
}
