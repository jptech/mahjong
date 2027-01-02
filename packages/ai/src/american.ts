/** Card play for the house players, and the reasoning behind the coach. Only the rack and public table are available. */
import {
  americanPlan, isBonusId, isJoker, kindOf,
  type Action, type AmericanPlan, type Meld, type PlayerView, type TileId,
} from '@mahjong/engine';
import { seenCounts } from './analysis.ts';
import { lapses, wobble, type Persona } from './personas.ts';

/** How far a full misreading moves a tile's worth (a tile the plan keeps is worth 25) and a call's merit. */
const TILE_ERROR = 36;
const MERIT_ERROR = 1.6;

const ck = (t: TileId) => isBonusId(t) ? 34 : kindOf(t);
const rack = (v: PlayerView) => v.drawn === null ? v.hand : [...v.hand, v.drawn];

/** `misjudged` is added to what each tile seems worth: 0 for a player who reads the rack perfectly. */
function spareFirst(view: PlayerView, plan: AmericanPlan | null, defense: number, misjudged: () => number) {
  const tiles = rack(view);
  const unseen = seenCounts(view).unseen;
  const matches = new Map<number, number>();
  for (const t of tiles) matches.set(ck(t), (matches.get(ck(t)) ?? 0) + 1);
  // Keep doubles and flexible wildcards for a pivot. Spare tiles already on
  // show in other players' exposures cannot fill a second group for them.
  const cost = (t: TileId) => {
    const k = ck(t);
    if (isJoker(t)) return plan?.keep.includes(t) ? 40 : 14;
    let weight = plan?.keep.includes(t) ? 25 : 0;
    weight += matches.get(k)! + (isBonusId(t) ? 2 : 0);
    if (view.phase === 'turn') {
      for (const p of view.players) if (p.seat !== view.seat) {
        const threat = p.melds.length;
        if (p.melds.some((m) => m.tiles.some((id) => ck(id) === k))) weight -= defense * threat;
        else if (threat >= 2 && !unseen[k]) weight += defense;
      }
    }
    return weight + unseen[k]! * 0.18;
  };
  const worth = new Map(tiles.map((t) => [t, cost(t) + misjudged()]));
  return tiles.toSorted((a, b) => worth.get(a)! - worth.get(b)!);
}

function exposure(view: PlayerView, tiles: TileId[]): Meld {
  if (view.options?.kind !== 'claim') throw new Error('Expected a claim');
  const { tile: called, from } = view.options;
  return { type: 'expose', called, from, tiles: [...tiles, called] };
}

function afterCall(view: PlayerView, tiles: TileId[]) {
  const melds = [...view.players[view.seat!]!.melds, exposure(view, tiles)];
  return americanPlan(view, view.hand.filter((t) => !tiles.includes(t)), melds);
}

function choose(view: PlayerView, plan: AmericanPlan | null, persona?: Persona, rand: () => number = Math.random): Action {
  const o = view.options;
  if (!o || view.seat === null) throw new Error('No card decision');
  if (o.kind === 'continue') return { type: 'continue' };
  const { misread, overlook, notice } = lapses(persona?.skill ?? 1);
  const misjudged = (scale: number) => (misread > 0 ? misread * scale * wobble(rand) : 0);
  const overlooked = () => overlook > 0 && rand() < overlook;
  if (o.kind === 'claim') {
    if (o.ron) return { type: 'ron' };
    if (overlooked()) return { type: 'pass' };
    let best: Action = { type: 'pass' };
    let gain = 0;
    for (const tiles of o.expose ?? []) {
      const next = afterCall(view, tiles);
      if (!next || next.blocked) continue;
      const locked = tiles.filter(isJoker).length;
      const penalty = next.distance <= 0 ? 0 : 0.18 + locked * 0.23 + (0.5 - (persona?.calls ?? 0.45)) * 0.65;
      const improvement = next.merit - (plan?.merit ?? -100) - penalty + misjudged(MERIT_ERROR);
      if (improvement > gain) {
        gain = improvement;
        best = { type: 'expose', tiles };
      }
    }
    return best;
  }
  const ordered = spareFirst(view, plan, (persona?.defense ?? 0.8) * notice, () => misjudged(TILE_ERROR));
  if (o.kind === 'exchange') {
    const naturals = ordered.filter((t) => !isJoker(t));
    const extra = naturals.filter((t) => !plan?.keep.includes(t)).length;
    const stage = o.charleston?.stage;
    if (stage === 'vote' || stage === 'offer') {
      const count = stage === 'vote' ? Number(extra >= 3) : Math.min(3, extra);
      return { type: 'exchange', tiles: [], count };
    }
    const n = o.charleston?.blind ? Math.min(extra, o.count) : o.count;
    return { type: 'exchange', tiles: naturals.slice(0, n) };
  }
  if (o.kind !== 'turn') throw new Error('Unknown card decision');
  if (o.tsumo) return { type: 'tsumo' };
  let best: Action | null = null;
  let merit = plan?.merit ?? -100;
  for (const swap of overlooked() ? [] : o.redeem ?? []) {
    const hand = ordered.map((t) => t === swap.tile ? swap.joker : t);
    const next = americanPlan(view, hand);
    if (next && next.merit >= merit && (!plan?.keep.includes(swap.tile) || next.merit > merit)) {
      merit = next.merit;
      best = { type: 'redeem', ...swap };
    }
  }
  if (best) return best;
  // Once swaps are finished, a discarded joker cannot give anyone the last win.
  if (!view.wall.remaining) {
    const joker = o.discard.find(isJoker);
    if (joker !== undefined) return { type: 'discard', tile: joker };
  }
  return { type: 'discard', tile: ordered.find((t) => o.discard.includes(t))! };
}

export function americanMove(view: PlayerView, persona?: Persona, rand?: () => number): Action {
  return choose(view, americanPlan(view, rack(view)), persona, rand);
}

export interface Counsel {
  /** The card line the rack is nearest to. */
  plan: AmericanPlan | null;
  /** What a player who reads the rack perfectly would do. */
  move: Action;
  /** After a call, the line it leads to. */
  next: AmericanPlan | null;
}

/** A move with the reasons for it, for the coach to put into words (the client's `tutorial/american.ts`). */
export function americanCounsel(view: PlayerView): Counsel {
  const plan = americanPlan(view, rack(view));
  const move = choose(view, plan);
  return { plan, move, next: move.type === 'expose' ? afterCall(view, move.tiles) : null };
}
