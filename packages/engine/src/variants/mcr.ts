/** Mahjong Competition Rules. Each reading is scored independently to avoid mixing different
 * splits of the same tiles. See WMO, Mahjong Competition Rules (2021), §§3.7–3.9 and Appendix 1. */
import type { CoreRules, HandGroup, WinEvaluation } from '../core/types.ts';
import type { Variant, WinContext } from '../core/variant.ts';
import { decompose } from '../hand/agari.ts';
import { countIds, HAKU, isDragon, isTerminal, isWind, isYaochu, kindOf, type Kind } from '../tiles.ts';
import {
  countAll, GREEN_KINDS, handGroups, isClosedHand, isSetLike, item, meldSet, nineGates,
  readings, setHasYaochu, suitProfile, type SetInfo, type WaitShape,
} from './shared.ts';
import { money, pointValue, roundHands, roundsOf, windLength } from './match.ts';
import { rounds, seats, singleWait, traditionalRules } from './traditional.ts';
import { combinations } from './mcr-combinations.ts';
import { MCR_PATTERNS, type Fan } from './mcr-fan.ts';
import { KNITS, distinctHonors, knittedCount } from './mcr-shapes.ts';

export { MCR_PATTERNS };
const REVERSIBLE = new Set([9, 10, 11, 12, 13, 16, 17, 19, 21, 22, 23, 25, 26, HAKU]);

interface Split {
  sets: SetInfo[];
  pair: Kind;
  wait?: WaitShape;
  groups: HandGroup[] | undefined;
  special?: 'orphans' | 'pairs' | 'shifted_pairs' | 'knitted' | 'greater' | 'lesser';
  wholeKnit?: boolean;
}

function knittedSplits(ctx: WinContext): Split[] {
  if (ctx.melds.length > 1) return [];
  const c = countIds(ctx.concealed), w = kindOf(ctx.tile);
  const honors = distinctHonors(c);
  const out: Split[] = [];
  for (const knit of KNITS) {
    const n = knittedCount(c, knit);
    if (!ctx.melds.length && n + honors === 14) {
      out.push({
        sets: [], pair: -1, groups: undefined,
        special: honors === 7 ? 'greater' : 'lesser', wholeKnit: n === 9,
      });
    }
    if (n !== 9) continue;
    const rest = c.slice();
    for (const k of knit) rest[k]!--;
    // After reserving the nine singles, the remaining tiles must be exactly a pair and one
    // set (possibly called). The winning tile can belong to either part of the hand.
    for (const d of decompose(rest)) {
      const block = d.blocks[0];
      const set = ctx.melds[0] ? meldSet(ctx.melds[0]) : block && { ...block, open: false, meld: false };
      if (!set) continue;
      const residual = block ? block.type === 'run'
        ? [block.kind, block.kind + 1, block.kind + 2] : [block.kind, block.kind, block.kind] : [];
      const groups = [knit.slice(0, 3), knit.slice(3, 6), knit.slice(6), residual, [d.pair, d.pair]];
      groups.forEach((kinds, i) => {
        if (!kinds.includes(w)) return;
        const split: Split = {
          sets: [{ ...set, open: set.open || (i === 3 && !ctx.tsumo && set.type === 'set') }],
          pair: d.pair, special: 'knitted',
          groups: groups.map((kinds, j): HandGroup => i === j ? { kinds, win: true } : { kinds }).filter(g => g.kinds.length),
        };
        if (i === 4) split.wait = 'tanki';
        if (i === 3 && set.type === 'run') {
          if (w === set.kind + 1) split.wait = 'kanchan';
          else if ((set.kind % 9 === 0 && w === set.kind + 2) || (set.kind % 9 === 6 && w === set.kind)) split.wait = 'penchan';
        }
        out.push(split);
      });
    }
  }
  return out;
}

function splits(ctx: WinContext, rules: CoreRules): Split[] {
  if (ctx.concealed.length + ctx.melds.length * 3 !== 14) return [];
  const out = knittedSplits(ctx);
  for (const r of readings(ctx, rules.forms)) {
    const groups = handGroups(ctx, r);
    if (r.form === 'standard') out.push({ ...r, groups });
    else if (r.form === 'thirteenOrphans') out.push({ sets: [], pair: -1, groups, special: 'orphans' });
    else {
      const first = r.pairs[0]!;
      const shifted = first < 27 && first % 9 <= 2 && r.pairs.every((k, i) => k === first + i);
      out.push({ sets: [], pair: -1, groups, special: shifted ? 'shifted_pairs' : 'pairs' });
    }
  }
  return out;
}

function score(ctx: WinContext, r: Split, onlyWait: boolean): WinEvaluation {
  const fans = new Map<Fan, number>();
  function add(key: Fan, n = 1) {
    if (n > 0) fans.set(key, (fans.get(key) ?? 0) + n);
  }
  const has = (key: Fan) => fans.has(key);
  const closed = isClosedHand(ctx);
  if (r.special) add(r.special);
  if (r.wholeKnit) add('knitted');
  if (ctx.haitei) add('last_draw');
  if (ctx.houtei) add('last_claim');
  if (ctx.rinshan && !ctx.flowerReplacement) add('replacement');
  if (ctx.chankan) add('rob');
  else if (ctx.lastCopy) add('last_copy');
  if (ctx.tsumo) {
    if (closed) add('fully_closed');
    else if (!has('last_draw') && !has('replacement')) add('draw');
  } else if (ctx.melds.length === 4 && ctx.melds.every(m => m.type !== 'ankan')) add('melded');

  // These special hands do not earn Concealed Hand, Single Wait or All Types.
  const singles = has('greater') || has('lesser') || has('orphans');
  if (!singles) {
    const counts = countAll(ctx), suit = suitProfile(counts);
    const kinds: Kind[] = [];
    for (let k = 0; k < 34; k++) if (counts[k]) kinds.push(k);
    const pungs = r.sets.filter(isSetLike);
    const runs = r.sets.filter(s => s.type === 'run');
    const hidden = pungs.filter(s => !s.open).length;
    const kongs = pungs.filter(s => s.type === 'kan');
    const secret = kongs.filter(s => !s.open).length;
    const winds = pungs.filter(s => isWind(s.kind));
    const dragons = pungs.filter(s => isDragon(s.kind)).length;
    const seat = 27 + ctx.seatWind, round = 27 + ctx.roundWind;
    const allPungs = pungs.length === 4;
    const allChows = (runs.length === 4 || (has('knitted') && runs.length === 1)) && r.pair < 27;

    for (const fan of combinations(runs.map(s => s.kind), true, r.pair)) add(fan);
    for (const fan of combinations(pungs.map(s => s.kind).filter(k => k < 27), false, r.pair)) add(fan);

    if (kinds.every(k => GREEN_KINDS.has(k))) add('green');
    if (kinds.every(k => REVERSIBLE.has(k))) add('reversible');
    if (suit.allHonors) add('honors');
    else if (suit.allTerminals) add('terminals');
    else if (suit.allYaochu) add('mixed_terminals');
    else if (r.sets.length === 4 && isYaochu(r.pair) && r.sets.every(setHasYaochu)) add('outside');
    if (suit.pure && nineGates(ctx).pure) add('gates');
    else if (suit.pure && !has('shifted_pairs') && !has('pure_ends')) add('flush');
    if (suit.mixed) add('half');
    if (suit.suits.size === 2 && !has('reversible')) add('void');
    if (suit.suits.size === 3 && kinds.some(isDragon) && kinds.some(isWind)) add('types');

    if (!suit.honors) {
      const numbers = kinds.map(k => k % 9 + 1);
      const min = Math.min(...numbers), max = Math.max(...numbers);
      if (min >= 7) add('upper');
      else if (min >= 6) add('upper_four');
      else if (max <= 3) add('lower');
      else if (max <= 4) add('lower_four');
      else if (min >= 4 && max <= 6) add('middle');
      if (allPungs && numbers.every(n => n % 2 === 0)) add('even');
      if (r.sets.length === 4 && r.pair % 9 === 4 && pungs.every(s => s.kind % 9 === 4)
          && runs.every(s => s.kind % 9 >= 2 && s.kind % 9 <= 4)) add('fives');
      if (suit.allSimples && !has('even') && !has('middle') && !has('fives')) add('simples');
      if (!suit.pure && !suit.allTerminals && !suit.allSimples && !allChows && min < 6 && max > 4) add('no_honors');
    }

    if (winds.length === 4) add('big_four');
    else {
      if (winds.length === 3) add(isWind(r.pair) ? 'little_four' : 'winds');
      if (winds.some(s => s.kind === seat)) add('seat');
      if (winds.some(s => s.kind === round)) add('prevalent');
    }
    if (dragons === 3) add('big_three');
    else if (dragons === 2) add(isDragon(r.pair) ? 'little_three' : 'dragons');
    else if (dragons === 1) add('dragon');
    const onlyEnds = suit.allYaochu || suit.allTerminals || suit.allHonors;
    if (!onlyEnds && !has('gates')) {
      const plainWinds = winds.length >= 3 ? 0 : winds.filter(s => s.kind !== seat && s.kind !== round).length;
      add('terminal_pung', plainWinds + pungs.filter(s => isTerminal(s.kind)).length);
    }

    if (kongs.length === 4) add('four_kongs');
    if (kongs.length === 3) add('three_kongs');
    if (kongs.length === 2 && secret < 2) add('two_kongs');
    if (secret >= 2) add('two_hidden_kongs');
    else if (secret === 1) add('hidden_kong');
    else if (kongs.length === 1) add('melded_kong');
    if (hidden === 4) add('four_hidden');
    else if (hidden === 3) add('three_hidden');
    else if (hidden === 2 && secret < 2) add('two_hidden');

    if (!has('quadruple')) add('hog', counts.filter(n => n === 4).length - kongs.length);
    if (allPungs && !onlyEnds && !has('even') && !has('four_hidden') && !has('four_shifted_pungs')
        && !has('big_four') && !has('four_kongs')) add('pungs');
    if (allChows && !has('pure_ends') && !has('mixed_ends')) add('chows');
    if (closed && !ctx.tsumo && r.sets.length && !has('gates') && !has('four_hidden')) add('closed');
    if (onlyWait && !has('melded') && !has('four_kongs')) {
      if (r.wait === 'penchan') add('edge');
      if (r.wait === 'kanchan') add('gap');
      if (r.wait === 'tanki') add('single');
    }
  }
  if (!fans.size) add('chicken');
  add('flowers', ctx.flowers.length);
  const items = [...fans].map(([key, n]) => {
    const [name, native, points] = MCR_PATTERNS[key];
    return item(key, n > 1 ? name + ' ×' + n : name, native, points * n, 'fan');
  }).sort((a, b) => b.value - a.value);
  const basePoints = items.reduce((n, it) => n + it.value, 0);
  const flowers = ctx.flowers.length, fan = basePoints - flowers;
  const valid = fan >= 8;
  return {
    valid, ...(!valid ? { invalidReason: 'Needs 8 fan before flowers' } : {}), items, basePoints,
    summary: { fan, flowers }, value: 24 + (ctx.tsumo ? 3 : 1) * basePoints,
    grade: fan >= 64 ? 3 : fan >= 32 ? 2 : fan >= 16 ? 1 : 0,
    title: basePoints + ' fan', ...(r.groups ? { groups: r.groups } : {}),
  };
}

export const mcr: Variant = {
  ...rounds,
  id: 'mcr', name: 'Mahjong Competition Rules', native: '國標麻將',
  tagline: 'Combine 81 scoring patterns to reach eight fan',
  description: 'Build a hand worth at least eight fan before flowers. Plan a straight across three suits, collect pairs or weave a knitted hand. Everyone pays a base of eight points.',
  optionDefs: [windLength, money],
  presets: [
    { id: 'standard', name: 'Standard', description: 'The World Mahjong Organization rules.', opts: {} },
  ],
  formats: [
    { id: 'quick', name: 'Quick', description: 'The East round alone. Totals only, no table points.', opts: { length: 'east' } },
    { id: 'half', name: 'Half', description: 'East and South. Totals only, no table points.', opts: { length: 'south' } },
    { id: 'standard', name: 'Standard', description: 'The full competition match, ranked by table points.', opts: {} },
    { id: 'marathon', name: 'Marathon', description: 'Two full matches back to back, then one ranking.', opts: { length: 'double' } },
    { id: 'high', name: 'High stakes', description: 'The full competition match, settled in thousands of dollars of play money a point.', opts: { money: 1_000_000 } },
  ],
  matchHands: (opts) => roundHands(opts, 4, true),
  coreRules: opts => traditionalRules({
    forms: { sevenPairs: true, sevenPairsAllowQuad: true, thirteenOrphans: true, knitted: true },
    hiddenKongs: true, lastCopy: true, deadWall: 0, bonusTiles: true, startingPoints: 0,
    ...pointValue(opts, 0),
    // A shorter match is a friendly one. Only a full game or more awards table points.
    ...(roundsOf(opts) < 4 ? {} : { placementPoints: [4, 2, 1, 0] }),
  }),
  standings(g) {
    const ranked = rounds.standings(g);
    const prizes = g.rules.placementPoints;
    if (!prizes) return ranked;
    // Ties share the points for all occupied places, without giving an advantage to first East.
    for (let first = 0; first < ranked.length;) {
      let next = first + 1;
      while (next < ranked.length && ranked[next]!.points === ranked[first]!.points) next++;
      const score = prizes.slice(first, next).reduce((sum, n) => sum + n, 0) / (next - first);
      for (let i = first; i < next; i++) ranked[i] = { ...ranked[i]!, rank: first + 1, score };
      first = next;
    }
    return ranked;
  },
  dealerRepeatsAfterWin: () => false,
  exhaustiveDraw: () => ({ transfers: [], notes: [], reveal: [], tenpai: [], dealerRepeats: false }),
  evaluate(g, ctx) {
    const all = splits(ctx, g.rules);
    if (!all.length) return null;
    const onlyWait = all.some(r => r.wait === 'penchan' || r.wait === 'tanki' || r.wait === 'kanchan')
      && singleWait(ctx, g.rules);
    let best: WinEvaluation | null = null;
    for (const split of all) {
      const result = score(ctx, split, onlyWait);
      if (!best || result.value > best.value) best = result;
    }
    return best;
  },
  winTransfers(_g, w) {
    return seats.filter(s => s !== w.seat).map(from => ({
      from, to: w.seat, amount: 8 + (w.tsumo || from === w.from ? w.evaluation.basePoints : 0),
      reason: w.tsumo ? 'self-drawn' : from === w.from ? 'discard' : 'base',
    }));
  },
};
