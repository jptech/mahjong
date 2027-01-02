/**
 * Hand-analysis primitives for the AI, operating on what a seat can legitimately see.
 */
import {
  blocksAway,
  getVariant,
  isDragon,
  isHonor,
  isSimple,
  isWind,
  isYaochu,
  kindOf,
  shantenEyes,
  shantenKnitted,
  shantenOrphans,
  shantenSevenPairs,
  shantenStandard,
  suitOf,
  type CoreRules,
  type Kind,
  type Meld,
  type PlayerView,
  type TileId,
} from '@mahjong/engine';

export interface Seen {
  /** Copies of each kind not visible to us (0..4, or 0..8 for card flowers and jokers). */
  unseen: number[];
}

/**
 * Count everything this seat can see on the table: own tiles, all discards, all melds, dora
 * indicators, hands laid open and the winning tile laid beside a player who has already won.
 */
export function seenCounts(view: PlayerView): Seen {
  // by tile id, so a tile shown in two roles (a discard that was then won on) counts once
  const rules = rulesOf(view);
  const ids = new Set<TileId>();
  const add = (t: TileId) => {
    if (t >= 0 && (rules.cardHand || t < 136)) ids.add(t);
  };
  view.hand.forEach(add);
  if (view.drawn !== null) add(view.drawn);
  for (const p of view.players) {
    p.flowers.forEach(add);
    for (const d of p.discards) if (!d.claimed) add(d.tile);
    for (const m of p.melds) m.tiles.forEach(add);
    if (p.winTile !== null) add(p.winTile);
    p.reveal?.tiles.forEach(add);
  }
  view.doraIndicators.forEach(add);
  if (view.wild?.indicator) add(view.wild.indicator.tile);
  const unseen = new Array<number>(rules.cardHand ? 43 : 34).fill(0);
  unseen.fill(4, 0, rules.honors ? 34 : 27);
  if (rules.cardHand) unseen[34] = unseen[42] = 8;
  for (const k of rules.excludedKinds ?? []) unseen[k] = 0;
  for (const t of ids) {
    const k = t >= 136 && t < 144 ? 34 : kindOf(t);
    if (unseen[k]) unseen[k]!--;
  }
  return { unseen };
}

/** The tiles opponents with an open hand are waiting on. Everyone can see them. */
export function openWaits(view: PlayerView): Set<Kind> {
  return new Set(view.players.flatMap((p) => (p.seat === view.seat ? [] : p.reveal?.waits ?? [])));
}

export function rulesOf(view: PlayerView): CoreRules {
  return getVariant(view.variant).coreRules(view.config.opts);
}

// ───────────────────────────── plans ─────────────────────────────

export type PlanShape = 'standard' | 'pungs' | 'pairs' | 'orphans' | 'knitted' | 'loose';

export interface Plan {
  id: string;
  label: string;
  shape: PlanShape;
  sets?: 4 | 5;
  allowQuad?: boolean;
  /** Tiles of this kind stand in for any other, up to `maxWild` of them. */
  wild?: Kind;
  maxWild?: number;
  /** Aim for the wait on any tile: everything complete, and one wild tile over. */
  anyTile?: boolean;
  /** The pair has to be one of these. */
  eyes?: readonly Kind[];
  /** Kinds allowed in the finished hand. */
  allowed: boolean[];
  /** Rough value of a win with this plan (variant points). */
  value: number;
}

export const ALL_KINDS: boolean[] = new Array(34).fill(true);

export function kindsWhere(pred: (k: Kind) => boolean): boolean[] {
  return Array.from({ length: 34 }, (_, k) => pred(k));
}

/** All-pungs shanten, with one more set required at a 16-tile table. */
export function shantenPungs(c: number[], melds: number, target = 4): number {
  let sets = 0,
    pairs = 0;
  for (let k = 0; k < 34; k++) {
    if (c[k]! >= 3) sets++;
    else if (c[k] === 2) pairs++;
  }
  const M = Math.min(target, melds + sets);
  const extraSets = melds + sets - M; // surplus triples act as pairs
  const P = Math.min(pairs + extraSets, target + 1 - M);
  return 2 * target - 2 * M - P;
}

/**
 * Shanten toward a plan. Off-plan tiles are ignored, and a lower bound accounts for the number of
 * usable tiles still missing (each draw adds at most one usable tile).
 */
export function planShanten(c: number[], melds: number, plan: Plan): number {
  const f = new Array<number>(34);
  const wilds = plan.wild === undefined ? 0 : Math.min(plan.maxWild ?? 4, c[plan.wild]!);
  if (plan.anyTile && !wilds) return 99;
  let usable = wilds;
  for (let k = 0; k < 34; k++) {
    const n = plan.allowed[k] && k !== plan.wild ? c[k]! : 0;
    f[k] = n;
    usable += n;
  }
  const target = plan.sets ?? 4;
  let raw: number;
  if (plan.shape === 'pairs') {
    if (melds > 0) return 99;
    raw = shantenSevenPairs(f, plan.allowQuad);
  } else if (plan.shape === 'orphans') {
    if (melds > 0) return 99;
    raw = shantenOrphans(f);
  } else if (plan.shape === 'knitted') raw = shantenKnitted(f, melds);
  else if (plan.shape === 'pungs') raw = shantenPungs(f, melds, target);
  else if (plan.shape === 'loose') raw = -1; // any shape will do, so only the missing tiles count
  else if (plan.anyTile) raw = blocksAway(f, melds, target);
  else if (plan.eyes) raw = shantenEyes(f, melds, plan.eyes, target);
  else raw = shantenStandard(f, melds, target);
  const need = 3 * (target - melds) + 1;
  const bound = need - usable;
  return Math.max(raw - wilds + Number(!!plan.anyTile), bound);
}

export function planUkeire(c: number[], melds: number, plan: Plan, seen: Seen, base?: number): { shanten: number; ukeire: number; kinds: Kind[] } {
  const s = base ?? planShanten(c, melds, plan);
  let ukeire = 0;
  const kinds: Kind[] = [];
  for (let k = 0; k < 34; k++) {
    if ((!plan.allowed[k] && k !== plan.wild) || seen.unseen[k] === 0 || c[k]! >= 4) continue;
    c[k]!++;
    const s2 = planShanten(c, melds, plan);
    c[k]!--;
    if (s2 < s) {
      ukeire += seen.unseen[k]!;
      kinds.push(k);
    }
  }
  return { shanten: s, ukeire, kinds };
}

export function meldsCompatible(melds: Meld[], plan: Plan): boolean {
  if (plan.shape === 'knitted' && melds.length > 1) return false;
  for (const m of melds) {
    for (const t of m.tiles) if (!plan.allowed[kindOf(t)]) return false;
    if (plan.shape === 'pungs' && m.type === 'chi') return false;
    if (plan.shape === 'pairs' || plan.shape === 'orphans') return false;
  }
  return true;
}

// ───────────────────────────── chances ─────────────────────────────

/**
 * Chance that a ready hand wins before the wall runs out. `live` is the count of unseen winning
 * tiles (a tile that can only be self-drawn counts for a fraction), `unseenTotal` every tile not
 * in view. Each tile still to be drawn may be one of them; one drawn by another player wins only
 * if they let it go, and someone else may win first.
 */
export function readyChance(live: number, tilesLeft: number, unseenTotal: number): number {
  if (live <= 0 || tilesLeft <= 0) return 0;
  const each = Math.min(0.9, live / Math.max(live, unseenTotal));
  return 0.7 * (1 - (1 - each) ** (tilesLeft * 0.45));
}

/** Tiles a hand typically accepts at each distance from ready, once past its present step. */
const TYPICAL_ACCEPTANCE = [0, 16, 28, 36];
/** Winning tiles a hand typically ends up waiting on. */
const TYPICAL_WAIT = 5;

/**
 * Chance of winning from `shanten` tiles short of ready with `ukeire` unseen tiles that bring the
 * hand a step closer. The wall that is left is shared out between the steps still to take: each
 * needs one of its tiles to arrive in the player's own draws (or a call), and then the ready hand
 * has to win. One model for every distance, so a ready hand and a hand still building compare
 * fairly at any point in the hand. `breadth` (0..1) is the share of the tiles in play that the
 * hand being built can use at all: a flush takes far fewer tiles at each later step than a hand
 * that may use anything.
 */
export function winChance(shanten: number, ukeire: number, tilesLeft: number, unseenTotal: number, breadth = 1): number {
  if (shanten < 0) return 1;
  if (shanten === 0) return readyChance(ukeire, tilesLeft, unseenTotal);
  const share = tilesLeft / (shanten + 1);
  const total = Math.max(1, unseenTotal);
  const step = (accepts: number) => 1 - (1 - Math.min(0.9, accepts / total)) ** (0.35 * share);
  let p = step(ukeire);
  for (let s = shanten - 1; s >= 1; s--) p *= step((TYPICAL_ACCEPTANCE[s] ?? 40) * breadth);
  p *= readyChance(TYPICAL_WAIT, share, total);
  // the steps rarely take equal time: a fixed share for each undercounts
  return Math.min(0.95, p * (1 + 0.25 * shanten));
}

export const yakuhaiKinds = (view: PlayerView, seat: number): Kind[] => {
  const p = view.players[seat]!;
  if (view.variant === 'kawuxing') return []; // no set of dragons scores by itself
  if (view.variant === 'zungjung') return [31, 32, 33, 27 + p.wind];
  return [31, 32, 33, 27 + p.wind, 27 + view.roundWind];
};

export { isDragon, isHonor, isSimple, isWind, isYaochu, suitOf };
