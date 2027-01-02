/**
 * Shared hand-reading utilities for variant scorers. A "reading" is one way to interpret a winning
 * hand: which tiles form which sets, where the pair is, and which set the winning tile completed.
 * Scorers evaluate every reading and keep the best, as all rulesets require.
 */
import { decompose, decomposeWild, isSevenPairs, isThirteenOrphans, type HandForms } from '../hand/agari.ts';
import type { HandGroup, Meld, ScoreItem } from '../core/types.ts';
import type { WinContext } from '../core/variant.ts';
import { countIds, isBonusId, isHonor, isTerminal, isYaochu, kindOf, suitOf, type Kind, type TileId } from '../tiles.ts';

export interface SetInfo {
  type: 'run' | 'set' | 'kan';
  /** First kind of a run, or the kind of a set/kan. */
  kind: Kind;
  /** Exposed (called) — for fu/ankou purposes a set completed by ron also counts as open. */
  open: boolean;
  /** Came from a declared meld. */
  meld: boolean;
  /** Places a wild tile fills. */
  wild?: number[];
}

export type WaitShape = 'ryanmen' | 'kanchan' | 'penchan' | 'shanpon' | 'tanki';

export interface StandardReading {
  form: 'standard';
  sets: SetInfo[];
  pair: Kind;
  /** How many of the pair are wild. */
  pairWild?: number;
  wait: WaitShape;
  /** Index into `sets` of the set the winning tile completed, or -1 when it completed the pair. */
  winAt: number;
}

export interface PairsReading {
  form: 'sevenPairs';
  /** One entry per pair (a quad appears twice when allowed). */
  pairs: Kind[];
  /** Wild tiles in each pair, where there are any. */
  wild?: number[];
}

export interface OrphansReading {
  form: 'thirteenOrphans';
  /** The 13 tiles before winning were all distinct (13-sided wait). */
  thirteenWait: boolean;
}

/** Nothing but tiles of a few kinds, which wins in any shape (Wuhan). */
export interface LooseReading {
  form: 'loose';
  kinds: readonly Kind[];
}

export type Reading = StandardReading | PairsReading | OrphansReading;

export function meldSet(m: Meld): SetInfo {
  const kind = kindOf(m.tiles[0]!);
  if (m.type === 'chi') return { type: 'run', kind: Math.min(...m.tiles.map(kindOf)), open: true, meld: true };
  if (m.type === 'pon') return { type: 'set', kind, open: true, meld: true };
  return { type: 'kan', kind, open: m.type !== 'ankan', meld: true };
}

function waitShape(block: { type: 'run' | 'set'; kind: Kind }, w: Kind): WaitShape {
  if (block.type === 'set') return 'shanpon';
  const r = block.kind;
  if (w === r + 1) return 'kanchan';
  if (w === r) return r % 9 === 6 ? 'penchan' : 'ryanmen';
  return r % 9 === 0 ? 'penchan' : 'ryanmen';
}

/**
 * All readings of a winning hand under the given forms. Where no score depends on the split, a
 * scorer can ask for just a few of the many a wild tile allows.
 */
export function readings(ctx: WinContext, forms: HandForms, maxWild?: number): Reading[] {
  // Shape analysis also accepts partial hands. A score requires the entire hand.
  if (ctx.concealed.length + 3 * ctx.melds.length !== 3 * (forms.sets ?? 4) + 2) return [];
  const c = countIds(ctx.concealed);
  const w = kindOf(ctx.tile);
  const res: Reading[] = [];
  const meldSets = ctx.melds.map(meldSet);
  const seen = new Set<string>();
  const { wild } = forms;
  if (forms.idle?.some((k) => c[k]!)) return [];
  for (const d of wild === undefined ? decompose(c) : [...decompose(c), ...decomposeWild(c, wild, maxWild)]) {
    if (wild !== undefined && (d.pairWild || d.blocks.some((b) => b.wild))) {
      // Which group a wild win finished makes no difference to any score, so one placement is enough.
      const holds = (kinds: Kind[], at: readonly number[] = []) => kinds.some((k, i) => (at.includes(i) ? wild : k) === w);
      const idx = d.blocks.findIndex((b) => holds(blockKinds(b), b.wild));
      res.push({
        form: 'standard', pair: d.pair, ...(d.pairWild ? { pairWild: d.pairWild } : {}),
        sets: [...meldSets, ...d.blocks.map((b): SetInfo => ({ type: b.type, kind: b.kind, open: false, meld: false, ...(b.wild ? { wild: b.wild } : {}) }))],
        wait: 'tanki', winAt: idx < 0 ? -1 : meldSets.length + idx,
      });
      continue;
    }
    const placements: { idx: number; wait: WaitShape }[] = [];
    if (d.pair === w) placements.push({ idx: -1, wait: 'tanki' });
    d.blocks.forEach((b, idx) => {
      const contains = b.type === 'set' ? b.kind === w : w >= b.kind && w <= b.kind + 2;
      if (contains) placements.push({ idx, wait: waitShape(b, w) });
    });
    for (const pl of placements) {
      const sets: SetInfo[] = d.blocks.map((b, i) => ({
        type: b.type,
        kind: b.kind,
        open: b.type === 'set' && i === pl.idx && !ctx.tsumo,
        meld: false,
      }));
      const key = `${d.pair}|${pl.wait}|${sets.map((s) => `${s.type}${s.kind}${s.open ? 'o' : ''}`).sort().join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      res.push({ form: 'standard', sets: [...meldSets, ...sets], pair: d.pair, wait: pl.wait, winAt: pl.idx < 0 ? -1 : meldSets.length + pl.idx });
    }
  }
  if (ctx.melds.length === 0) {
    if (forms.sevenPairs && isSevenPairs(c, forms.sevenPairsAllowQuad)) {
      const pairs: Kind[] = [];
      for (let k = 0; k < 34; k++) for (let i = 0; i < c[k]! >> 1; i++) pairs.push(k);
      res.push({ form: 'sevenPairs', pairs });
    } else if (forms.sevenPairs && wild !== undefined && c[wild]) {
      const r = wildPairs(c, wild);
      if (r) res.push(r);
    }
    if (forms.thirteenOrphans && isThirteenOrphans(c)) {
      res.push({ form: 'thirteenOrphans', thirteenWait: c[w] === 2 });
    }
  }
  return res;
}

/** The ways a hand wins whatever its shape, for the rulesets that have any. */
export function looseReadings(ctx: WinContext, forms: HandForms): LooseReading[] {
  if (ctx.concealed.length + 3 * ctx.melds.length !== 3 * (forms.sets ?? 4) + 2) return [];
  return (forms.loose ?? []).filter((kinds) => ctx.concealed.every((t) => kindOf(t) === forms.wild || kinds.includes(kindOf(t)))).map((kinds) => ({ form: 'loose', kinds }));
}

const blockKinds = (b: { type: SetInfo['type']; kind: Kind }): Kind[] => (b.type === 'run' ? [b.kind, b.kind + 1, b.kind + 2] : [b.kind, b.kind, b.kind]);

/** Seven Pairs where each odd tile is paired with a wild one. Four of a kind make two pairs. */
function wildPairs(c: readonly number[], wild: Kind): PairsReading | null {
  const r = { form: 'sevenPairs' as const, pairs: [] as Kind[], wild: [] as number[] };
  let spare = c[wild]!;
  const add = (k: Kind, wilds: number) => (r.pairs.push(k), r.wild.push(wilds));
  c.forEach((n, k) => {
    if (k === wild) return;
    for (let i = 0; i < n >> 1; i++) add(k, 0);
    if (n & 1) (add(k, 1), spare--);
  });
  for (; spare >= 2; spare -= 2) add(wild, 2);
  return spare === 0 && r.pairs.length === 7 ? r : null;
}

/** The concealed tiles of a reading as groups (see `WinEvaluation.groups`). */
export function handGroups(ctx: WinContext, r: Reading | LooseReading): HandGroup[] | undefined {
  if (r.form === 'thirteenOrphans' || r.form === 'loose') return undefined;
  const group = (kinds: Kind[], win: boolean, wild?: number[]): HandGroup => ({ kinds, ...(win ? { win: true } : {}), ...(wild?.length ? { wild } : {}) });
  // the wild tile of a pair goes second
  const pairPlaces = (n = 0) => (n === 2 ? [0, 1] : n ? [1] : undefined);
  if (r.form === 'sevenPairs') {
    const w = kindOf(ctx.tile);
    const at = r.wild && w === ctx.wild ? r.wild.findIndex(Boolean) : r.pairs.indexOf(w);
    return r.pairs.map((k, i) => group([k, k], i === at, pairPlaces(r.wild?.[i])));
  }
  const sets = r.sets
    .map((s, i) => ({ s, win: i === r.winAt }))
    .filter(({ s }) => !s.meld)
    .sort((a, b) => a.s.kind - b.s.kind)
    .map(({ s, win }) => group(blockKinds(s), win, s.wild));
  return [...sets, group([r.pair, r.pair], r.winAt < 0, pairPlaces(r.pairWild))];
}

/** `{ groups }` for a `WinEvaluation`, or nothing when the reading has none. */
export function withGroups(ctx: WinContext, r: Reading | LooseReading): { groups?: HandGroup[] } {
  const groups = handGroups(ctx, r);
  return groups ? { groups } : {};
}

/** Every playing tile of the hand (concealed + melds), as ids. */
export function allTiles(ctx: WinContext): TileId[] {
  const t = ctx.concealed.filter((x) => !isBonusId(x));
  for (const m of ctx.melds) t.push(...m.tiles);
  return t;
}

/** Kind counts over the whole hand (concealed + melds; kans count four). */
export function countAll(ctx: WinContext): number[] {
  return countIds(allTiles(ctx));
}

export function isClosedHand(ctx: WinContext): boolean {
  return ctx.melds.every((m) => m.type === 'ankan');
}

export interface SuitProfile {
  suits: Set<number>;
  honors: boolean;
  /** Only one suit, no honors. */
  pure: boolean;
  /** One suit plus honors. */
  mixed: boolean;
  allHonors: boolean;
  allTerminals: boolean;
  /** Only terminals and honors, with at least one honor and one terminal. */
  allYaochu: boolean;
  allSimples: boolean;
}

export function suitProfile(counts: number[]): SuitProfile {
  const suits = new Set<number>();
  let honors = false,
    terminals = 0,
    simples = 0,
    honorCount = 0;
  for (let k = 0; k < 34; k++) {
    if (!counts[k]) continue;
    if (isHonor(k)) {
      honors = true;
      honorCount++;
    } else {
      suits.add(suitOf(k));
      if (isTerminal(k)) terminals++;
      else simples++;
    }
  }
  return {
    suits,
    honors,
    pure: suits.size === 1 && !honors,
    mixed: suits.size === 1 && honors,
    allHonors: suits.size === 0 && honors,
    allTerminals: !honors && simples === 0 && terminals > 0,
    allYaochu: simples === 0 && honorCount > 0 && terminals > 0,
    allSimples: !honors && terminals === 0,
  };
}

export const isSetLike = (s: SetInfo): boolean => s.type !== 'run';

/** Does the set contain a terminal or honor? */
export function setHasYaochu(s: SetInfo): boolean {
  if (s.type === 'run') return s.kind % 9 === 0 || s.kind % 9 === 6;
  return isYaochu(s.kind);
}

export function setHasTerminal(s: SetInfo): boolean {
  if (s.type === 'run') return s.kind % 9 === 0 || s.kind % 9 === 6;
  return isTerminal(s.kind);
}

/** Is the original 13-tile hand (before the winning tile) the pure nine-gates shape? */
export function nineGates(ctx: WinContext): { yes: boolean; pure: boolean } {
  if (ctx.melds.length) return { yes: false, pure: false };
  const c = countIds(ctx.concealed);
  const p = suitProfile(c);
  if (!p.pure) return { yes: false, pure: false };
  const suit = [...p.suits][0]! * 9;
  const base = [3, 1, 1, 1, 1, 1, 1, 1, 3];
  for (let i = 0; i < 9; i++) if (c[suit + i]! < base[i]!) return { yes: false, pure: false };
  const w = kindOf(ctx.tile);
  const before = c.slice();
  before[w]!--;
  const pure = base.every((n, i) => before[suit + i] === n);
  return { yes: true, pure };
}

export const GREEN_KINDS = new Set([19, 20, 21, 23, 25, 32]); // 2s 3s 4s 6s 8s, green dragon

export function item(key: string, name: string, native: string, value: number, unit: string, limit = false): ScoreItem {
  return limit ? { key, name, native, value, unit, limit } : { key, name, native, value, unit };
}

/** Round up to the next multiple of 100. */
export const ceil100 = (n: number): number => Math.ceil(n / 100) * 100;
