/**
 * Hand-analysis primitives for the AI, operating on what a seat can legitimately see.
 */
import {
  getVariant,
  isDragon,
  isHonor,
  isSimple,
  isWind,
  isYaochu,
  kindOf,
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
  /** Copies of each kind not visible to us (0..4). */
  unseen: number[];
}

/** Count everything this seat can see: own tiles, all discards, all melds, dora indicators. */
export function seenCounts(view: PlayerView): Seen {
  const vis = new Array<number>(34).fill(0);
  const add = (t: TileId) => {
    if (t >= 0 && t < 136) vis[kindOf(t)]!++;
  };
  view.hand.forEach(add);
  if (view.drawn !== null) add(view.drawn);
  for (const p of view.players) {
    for (const d of p.discards) if (!d.claimed) add(d.tile);
    for (const m of p.melds) m.tiles.forEach(add);
  }
  view.doraIndicators.forEach(add);
  return { unseen: vis.map((n) => Math.max(0, 4 - n)) };
}

export function rulesOf(view: PlayerView): CoreRules {
  return getVariant(view.variant).coreRules(view.config.opts);
}

// ───────────────────────────── plans ─────────────────────────────

export type PlanShape = 'standard' | 'pungs' | 'pairs';

export interface Plan {
  id: string;
  label: string;
  shape: PlanShape;
  /** Kinds allowed in the finished hand. */
  allowed: boolean[];
  /** Rough value of a win with this plan (variant points). */
  value: number;
}

export const ALL_KINDS: boolean[] = new Array(34).fill(true);

export function kindsWhere(pred: (k: Kind) => boolean): boolean[] {
  return Array.from({ length: 34 }, (_, k) => pred(k));
}

/** All-pungs shanten: four sets of three and a pair. */
export function shantenPungs(c: number[], melds: number): number {
  let sets = 0,
    pairs = 0;
  for (let k = 0; k < 34; k++) {
    if (c[k]! >= 3) sets++;
    else if (c[k] === 2) pairs++;
  }
  const M = Math.min(4, melds + sets);
  const extraSets = melds + sets - M; // surplus triples act as pairs
  const P = Math.min(pairs + extraSets, 5 - M);
  return 8 - 2 * M - P;
}

/**
 * Shanten toward a plan. Off-plan tiles are ignored, and a lower bound accounts for the number of
 * usable tiles still missing (each draw adds at most one usable tile).
 */
export function planShanten(c: number[], melds: number, plan: Plan): number {
  const f = new Array<number>(34);
  let usable = 0;
  for (let k = 0; k < 34; k++) {
    const n = plan.allowed[k] ? c[k]! : 0;
    f[k] = n;
    usable += n;
  }
  let raw: number;
  if (plan.shape === 'pairs') {
    if (melds > 0) return 99;
    raw = shantenSevenPairs(f);
  } else if (plan.shape === 'pungs') raw = shantenPungs(f, melds);
  else raw = shantenStandard(f, melds);
  const need = 13 - 3 * melds;
  const bound = need - usable;
  return Math.max(raw, bound);
}

export function planUkeire(c: number[], melds: number, plan: Plan, seen: Seen, base?: number): { shanten: number; ukeire: number; kinds: Kind[] } {
  const s = base ?? planShanten(c, melds, plan);
  let ukeire = 0;
  const kinds: Kind[] = [];
  for (let k = 0; k < 34; k++) {
    if (!plan.allowed[k] || seen.unseen[k] === 0 || c[k]! >= 4) continue;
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
  for (const m of melds) {
    for (const t of m.tiles) if (!plan.allowed[kindOf(t)]) return false;
    if (plan.shape === 'pungs' && m.type === 'chi') return false;
    if (plan.shape === 'pairs') return false;
  }
  return true;
}

/** Rough probability of completing a hand from a given shanten. */
export function winChance(shanten: number, ukeire: number, tilesLeft: number): number {
  const base = [1, 0.55, 0.32, 0.17, 0.08, 0.035, 0.015, 0.006][shanten + 1] ?? 0.003;
  if (shanten < 0) return 1;
  const uk = Math.min(1.35, 0.45 + ukeire / 22);
  const time = Math.max(0.12, Math.min(1, tilesLeft / (12 + 10 * shanten)));
  return Math.min(0.95, base * uk * time);
}

export const yakuhaiKinds = (view: PlayerView, seat: number): Kind[] => {
  const p = view.players[seat]!;
  return [31, 32, 33, 27 + p.wind, 27 + view.roundWind];
};

export { isDragon, isHonor, isSimple, isWind, isYaochu, suitOf };
