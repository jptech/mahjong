/** Garden card Mahjong. A single exact matcher backs wins, waits, calls and coaching. */
import type { Meld, WinEvaluation } from '../core/types.ts';
import type { Variant, WinContext } from '../core/variant.ts';
import type { PlayerView } from '../core/view.ts';
import { isBonusId, isJoker, JOKER, kindOf, type Kind, type TileId } from '../tiles.ts';
import { diagram, FLOWER, PAIRS, targets, type CardLine, type Group, type Target } from './american-card.ts';
import { bust, fixedHands, handFormats, handsLength, matchRules, money, stakes, startingPoints } from './match.ts';
import { rounds, seats, traditionalRules } from './traditional.ts';
export { AMERICAN_CARD, type CardLine } from './american-card.ts';

const cardKind = (t: TileId) => isBonusId(t) ? FLOWER : kindOf(t);
const copies = (k: Kind) => k >= FLOWER ? 8 : 4;
function counts(tiles: readonly TileId[]) {
  const c = new Int8Array(JOKER + 1);
  for (const t of tiles) c[cardKind(t)]!++;
  return c;
}

// A card group has one size and one kind. Index its possible exposures once,
// since every discard can produce claims by all three other players.
const open = new Map<number, Target[]>();
for (const goal of targets) {
  if (goal.line.concealed) continue;
  for (const { kind, count } of goal.groups) if (count >= 3) {
    const key = kind * 10 + count;
    if (!open.has(key)) open.set(key, []);
    open.get(key)!.push(goal);
  }
}

function candidates(melds: readonly Meld[]): Target[] {
  if (!melds.length) return targets;
  const exposed = new Set<Kind>();
  let compatible: Target[] | undefined;
  for (const m of melds) {
    if (m.type !== 'expose' || m.called === undefined || isJoker(m.called)) return [];
    const k = cardKind(m.called);
    if (exposed.has(k) || m.tiles.some((t) => !isJoker(t) && cardKind(t) !== k)) return [];
    exposed.add(k);
    const matches = open.get(k * 10 + m.tiles.length);
    if (!matches) return [];
    compatible = compatible ? compatible.filter((goal) => matches.includes(goal)) : matches;
  }
  return compatible!.map(({ line, groups }) => ({ line, groups: groups.filter((g) => !exposed.has(g.kind)) }));
}

function exposures(tiles: readonly TileId[], melds: readonly Meld[], called: TileId): TileId[][] {
  if (isJoker(called)) return [];
  const k = cardKind(called);
  const same = tiles.filter((t) => cardKind(t) === k);
  const jokers = tiles.filter(isJoker);
  const choices: TileId[][] = [];
  for (let n = 2; n <= Math.min(5, same.length + jokers.length, tiles.length - 1); n++) {
    if (!open.has(k * 10 + n + 1)) continue;
    for (let j = Math.max(0, n - same.length); j <= Math.min(n, jokers.length); j++) {
      const own = same.slice(0, n - j).concat(jokers.slice(0, j));
      if (!melds.length || candidates([...melds, { type: 'expose', tiles: [...own, called], called }]).length)
        choices.push(own);
    }
  }
  return choices;
}

function total(tiles: readonly TileId[], melds: readonly Meld[]): number {
  return melds.reduce((n, m) => n + m.tiles.length, tiles.length);
}

/** Singletons and pairs require naturals. Jokers cover only remaining larger groups. */
function missing(groups: Group[], c: Int8Array, limit = 14): number {
  let fixed = 0, wild = -c[JOKER]!;
  for (const { kind, count } of groups) {
    const need = count - c[kind]!;
    if (need <= 0) continue;
    if (count < 3) fixed += need;
    else wild += need;
    if (fixed > limit || fixed + wild > limit) return limit + 1;
  }
  return fixed + Math.max(0, wild);
}

function progress(tiles: readonly TileId[], melds: readonly Meld[]): number {
  const c = counts(tiles);
  let n = 14;
  for (const { groups } of candidates(melds)) n = Math.min(n, missing(groups, c, n));
  return n - 1;
}

function waits(tiles: readonly TileId[], melds: readonly Meld[]): Kind[] {
  if (total(tiles, melds) !== 13) return [];
  const c = counts(tiles);
  const held = c.slice();
  for (const m of melds) for (const t of m.tiles) held[cardKind(t)]!++;
  const found = new Set<Kind>();
  for (const { groups } of candidates(melds)) {
    if (missing(groups, c, 1) !== 1) continue;
    const fixed = groups.find((g) => g.count < 3 && c[g.kind]! < g.count);
    if (fixed) found.add(fixed.kind);
    else {
      for (const g of groups) if (c[g.kind]! < g.count) found.add(g.kind);
      found.add(JOKER);
    }
  }
  return [...found].filter((k) => held[k]! < copies(k)).sort((a, b) => a - b);
}

function evaluate(ctx: WinContext): WinEvaluation | null {
  if (total(ctx.concealed, ctx.melds) !== 14 || ctx.flowers.length || (!ctx.tsumo && isJoker(ctx.tile))) return null;
  const c = counts(ctx.concealed);
  const natural = c[JOKER] === 0 && !ctx.melds.some((m) => m.tiles.some(isJoker));
  let best: Target | null = null;
  let basePoints = 0;
  for (const target of candidates(ctx.melds)) {
    if (missing(target.groups, c, 0)) continue;
    const price = target.line.value * (natural && target.line.category !== PAIRS ? 2 : 1);
    if (price > basePoints) {
      best = target;
      basePoints = price;
    }
  }
  if (!best) return null;
  const { key, name, value } = best.line;
  const items = [{ key, name, value, unit: 'pts' }];
  if (basePoints > value) items.push({ key: 'jokerless', name: 'Jokerless', value, unit: 'pts' });
  const jokers = ctx.concealed.filter(isJoker);
  const groups = best.groups.map(({ kind, count }) => {
    const tiles = ctx.concealed.filter((t) => cardKind(t) === kind);
    while (tiles.length < count) tiles.push(jokers.shift()!);
    return { kinds: tiles.map(kindOf), ...(tiles.includes(ctx.tile) ? { win: true as const } : {}) };
  });
  return {
    valid: true, items, groups, summary: { card: value, jokerless: Number(basePoints > value) },
    basePoints, value: basePoints * (ctx.tsumo ? 6 : 4), title: basePoints + ' points',
    grade: basePoints >= 70 ? 3 : basePoints >= 50 ? 2 : basePoints >= 35 ? 1 : 0,
  };
}

function ownMelds(view: PlayerView) {
  return view.seat === null ? [] : view.players[view.seat]!.melds;
}
export function americanProgress(view: PlayerView, tiles: readonly TileId[], melds: readonly Meld[] = ownMelds(view)): number {
  return progress(tiles, melds);
}
export function americanWaits(view: PlayerView, tiles: readonly TileId[], melds: readonly Meld[] = ownMelds(view)): Kind[] {
  return waits(tiles, melds);
}

export interface AmericanPlan extends CardLine {
  /** Filled slots are kept. Distance is tiles still needed, minus one. */
  keep: TileId[];
  distance: number;
  groups: Group[];
  /** No combination of unseen tiles currently completes this line. */
  blocked: boolean;
  /** Minimum additional jokers needed even if every unseen natural arrives. */
  neededJokers: number;
  merit: number;
}

/**
 * Find a practical line using the rack and public exposures/discards only.
 * A discarded fourth natural can kill a pair, while a pung could still use
 * a joker. Prefer lines with fewer bottlenecks and more possible calls.
 */
export function americanPlan(view: PlayerView, tiles: readonly TileId[], melds: readonly Meld[] = ownMelds(view)): AmericanPlan | null {
  const c = counts(tiles);
  const known = new Set(tiles);
  for (const p of view.players) {
    for (const m of p.seat === view.seat ? melds : p.melds) for (const t of m.tiles) known.add(t);
    for (const d of p.discards) known.add(d.tile);
  }
  // Hypothetical discards and passes are still known to the viewer.
  for (const t of view.hand) known.add(t);
  if (view.drawn !== null) known.add(view.drawn);
  const seen = counts([...known]);
  let best: Target | null = null;
  let merit = -Infinity, distance = 13, blocked = false, neededJokers = 0;
  for (const goal of candidates(melds)) {
    const { groups, line } = goal;
    let fixed = 0, wild = 0, mustJoker = 0, dead = false, cost = 0;
    for (const { kind, count } of groups) {
      const need = count - c[kind]!;
      if (need <= 0) continue;
      const unseen = copies(kind) - seen[kind]!;
      if (count < 3) {
        fixed += need;
        if (need > unseen) dead = true;
        cost += need * 0.31 + (need === unseen ? 0.34 : 0);
      } else {
        wild += need;
        mustJoker += Math.max(0, need - unseen);
        cost += 0.09 * Math.max(0, need - 1) + 0.06 * Math.max(0, need + 1 - unseen);
      }
    }
    const shortage = Math.max(0, mustJoker - c[JOKER]!);
    dead ||= shortage > 8 - seen[JOKER]!;
    const n = fixed + Math.max(0, wild - c[JOKER]!);
    const score = -n - cost - (dead ? 50 : 0) - shortage * 0.37
      - (line.concealed && n > 1 ? 0.3 : 0) + line.value / 300;
    if (score > merit) {
      best = goal;
      merit = score;
      distance = n - 1;
      blocked = dead;
      neededJokers = shortage;
    }
  }
  if (!best) return null;
  const keep: TileId[] = [];
  const jokers = tiles.filter(isJoker);
  for (const { kind, count } of best.groups) {
    const group = tiles.filter((t) => cardKind(t) === kind).slice(0, count);
    keep.push(...group);
    if (count >= 3) keep.push(...jokers.splice(0, count - group.length));
  }
  return { ...best.line, keep, distance, blocked, neededJokers, merit, groups: best.groups, example: diagram(best.groups) };
}

export const american: Variant = {
  ...rounds,
  id: 'american',
  name: 'American Mahjong',
  native: '美式麻將',
  tagline: 'Pass tiles, trade jokers and match the Garden card.',
  description: 'Play the Charleston, then build one of the 14-tile hands on our original Garden card. Flowers stay in play. Trade matching tiles for exposed jokers.',
  presets: [
    { id: 'garden', name: 'Garden card', description: 'Charleston passes before every hand, with an optional second round.', opts: {} },
    { id: 'practice', name: 'Straight to play', description: 'No Charleston. Play the tiles you are dealt.', opts: { charleston: false } },
  ],
  formats: [
    { id: 'single', name: 'One hand', description: 'A single hand, good for practice.', opts: { hands: 1 } },
    { id: 'standard', name: 'Standard', description: 'Four hands. Everyone deals once.', opts: {} },
    { id: 'long', name: 'Long', description: 'Sixteen hands. Everyone deals four times.', opts: { hands: 16 } },
    ...handFormats({ high: 5, knockout: { startingPoints: 1000, stakes: 2 } }).filter((f) => f.id === 'marathon' || f.id === 'high' || f.id === 'knockout'),
  ],
  matchHands: fixedHands,
  optionDefs: [
    { key: 'charleston', label: 'Charleston', type: 'bool', default: true, description: 'Pass right, across and left. Vote on a second round, then offer a courtesy pass.' },
    handsLength(4, [1, 4, 8, 16, 32]),
    startingPoints(1000, [500, 1000, 2000, 5000, 10000, 50000]),
    stakes,
    money,
    bust,
  ],
  card: { waits, progress, exposures },
  coreRules: (opts) => traditionalRules({
    ...matchRules(opts), bonusTiles: true, cardHand: true, charleston: opts.charleston !== false, deadWall: 0,
    chi: false, pon: false, kan: false,
  }),
  evaluate: (_g, ctx) => evaluate(ctx),
  winTransfers: (_g, win) => seats.filter((s) => s !== win.seat).map((from) => ({
    from, to: win.seat, amount: win.evaluation.basePoints * (win.tsumo || from === win.from ? 2 : 1),
    reason: win.tsumo ? 'Self-draw' : from === win.from ? 'Winning discard' : 'Card payment',
  })),
  dealerRepeatsAfterWin: () => false,
  exhaustiveDraw: () => ({ transfers: [], notes: [], tenpai: [], reveal: [], dealerRepeats: false }),
  handLabel: (g) => 'Hand ' + (g.handsPlayed + 1),
  advance(g) {
    g.dealer = (g.dealer + 1) % 4;
    g.handNumber = (g.handNumber + 1) % 4;
    return { over: g.handsPlayed + 1 >= Number(g.config.opts.hands ?? 4) };
  },
};
