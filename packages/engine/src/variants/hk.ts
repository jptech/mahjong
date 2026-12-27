/**
 * Hong Kong Old Style (香港古典麻雀).
 *
 * 144 tiles with flowers and seasons, or 136 without. Faan-based scoring with a minimum to win (default 3) and
 * a faan limit (default 13). Faan convert to points by the "half-spicy" (半辣) or "full-spicy" (全辣)
 * table. The discarder pays for a discard win; everyone pays half for a self-draw.
 */
import type { GameState } from '../core/state.ts';
import type { CoreRules, HandResult, Meld, OptionDef, OptionValue, ScoreItem, Seat, Standing, Transfer, WinEvaluation } from '../core/types.ts';
import type { DrawSettlement, Variant, WinContext, WinSettlement } from '../core/variant.ts';
import { bonusNumber, isDragon, isFlowerKind, isSeasonKind, isWind, kindOf } from '../tiles.ts';
import { countAll, isClosedHand, isSetLike, item, nineGates, readings, suitProfile, withGroups, type Reading, type SuitProfile } from './shared.ts';

interface HkOpts {
  length: 'east' | 'full';
  minFaan: number;
  maxFaan: number;
  table: 'half' | 'full';
  payment: 'all' | 'half';
  flowers: 'count' | 'bonus' | 'off';
  liability: boolean;
  honorLimits: boolean;
  sevenPairs: boolean;
  dealerRepeatsOnDraw: boolean;
  startingPoints: number;
}

const o = (g: GameState) => g.config.opts as unknown as HkOpts;
const F = 'faan';
const STAKE = 4;

const HALF_TABLE = [1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384];

export function hkTableValue(faan: number, table: 'half' | 'full'): number {
  const f = Math.max(0, Math.min(13, faan));
  return table === 'full' ? 2 ** f : HALF_TABLE[f]!;
}

function limitItem(game: GameState, ctx: WinContext, r: Reading, prof: SuitProfile): ScoreItem | null {
  const op = o(game);
  const lim = (key: string, name: string, native: string) => item(key, name, native, op.maxFaan, F, true);
  if (r.form === 'thirteenOrphans') return lim('thirteen_orphans', 'Thirteen Orphans', '十三么');
  if (ctx.tenhou) return lim('heavenly', 'Heavenly Hand', '天糊');
  const h = game.hand!;
  if (ctx.renhou && ctx.from === h.dealer && h.players[h.dealer]!.discards.length === 1) return lim('earthly', 'Earthly Hand', '地糊');
  if (prof.allHonors) return lim('all_honors', 'All Honors', '字一色');
  if (r.form === 'standard') {
    const sets = r.sets;
    const winds = sets.filter((s) => isWind(s.kind)).length;
    if (winds === 4) return lim('great_winds', 'Great Winds', '大四喜');
    if (op.honorLimits && winds === 3 && isWind(r.pair)) return lim('small_winds', 'Small Winds', '小四喜');
    if (op.honorLimits && sets.filter((s) => isDragon(s.kind)).length === 3) return lim('great_dragons', 'Great Dragons', '大三元');
    if (prof.allTerminals) return lim('all_terminals', 'All Terminals', '清么九');
    if (sets.filter((s) => s.type === 'kan').length === 4) return lim('four_kongs', 'Eighteen Arhats (Four Kongs)', '十八羅漢');
    if (isClosedHand(ctx) && sets.filter((s) => isSetLike(s) && !s.open).length === 4) return lim('concealed_pungs', 'All Concealed Pungs', '坎坎糊');
  }
  if (prof.pure && nineGates(ctx).yes) return lim('nine_gates', 'Nine Gates', '九子連環');
  if (game.rules.bonusTiles && ctx.flowers.length === 8) return lim('eight_immortals', 'Eight Immortals (All Bonus Tiles)', '八仙過海');
  return null;
}

function flowerItems(ctx: WinContext): ScoreItem[] {
  const out: ScoreItem[] = [];
  const kinds = ctx.flowers.map(kindOf);
  if (!kinds.length) {
    out.push(item('no_flowers', 'No Bonus Tiles', '無花', 1, F));
    return out;
  }
  const seatNum = ctx.seatWind + 1;
  const groups: [(k: number) => boolean, string, string, string][] = [
    [isFlowerKind, 'flowers', 'Full Set of Flowers', '一台花'],
    [isSeasonKind, 'seasons', 'Full Set of Seasons', '一台季'],
  ];
  for (const [pred, key, name, native] of groups) {
    const g = kinds.filter(pred);
    if (g.length === 4) out.push(item(`set_${key}`, name, native, 2, F));
    else if (g.some((k) => bonusNumber(k) === seatNum)) out.push(item(`seat_${key}`, key === 'flowers' ? 'Seat Flower' : 'Seat Season', '正花', 1, F));
  }
  return out;
}

function regularItems(ctx: WinContext, r: Reading, prof: SuitProfile): ScoreItem[] {
  const out: ScoreItem[] = [];
  const add = (key: string, name: string, native: string, v: number) => out.push(item(key, name, native, v, F));
  const closed = isClosedHand(ctx);

  if (r.form === 'sevenPairs') add('seven_pairs', 'Seven Pairs', '七對子', 4);
  if (r.form === 'standard') {
    const sets = r.sets;
    const setLikes = sets.filter(isSetLike);
    const dragonSets = setLikes.filter((s) => isDragon(s.kind));
    if (sets.every((s) => s.type === 'run')) add('common_hand', 'Common Hand', '平糊', 1);
    if (setLikes.length === 4) add('all_pungs', 'All Pungs', '對對糊', 3);
    let dragonsCovered = false;
    if (dragonSets.length === 3) {
      add('great_dragons', 'Great Dragons', '大三元', 8);
      dragonsCovered = true;
    } else if (dragonSets.length === 2 && isDragon(r.pair)) {
      add('small_dragons', 'Small Dragons', '小三元', 5);
      dragonsCovered = true;
    }
    if (!dragonsCovered) for (const s of dragonSets) add(`dragon_${s.kind}`, ['White Dragon', 'Green Dragon', 'Red Dragon'][s.kind - 31]!, ['白', '發', '中'][s.kind - 31]!, 1);
    const windSets = setLikes.filter((s) => isWind(s.kind));
    if (windSets.length === 3 && isWind(r.pair)) add('small_winds', 'Small Winds', '小四喜', 6);
    for (const s of windSets) {
      if (s.kind === 27 + ctx.seatWind) add('seat_wind', 'Seat Wind', '門風', 1);
      if (s.kind === 27 + ctx.roundWind) add('prevailing_wind', 'Prevailing Wind', '圈風', 1);
    }
  }
  if (prof.pure) add('pure_suit', 'All One Suit', '清一色', 7);
  else if (prof.mixed) add('mixed_suit', 'Mixed One Suit', '混一色', 3);
  if (prof.allYaochu) add('mixed_orphans', 'Mixed Orphans', '花么九', 1);
  if (ctx.tsumo) add('self_drawn', 'Self-Drawn', '自摸', 1);
  if (closed) add('concealed', 'Concealed Hand', '門前清', 1);
  if (ctx.chankan) add('robbing_kong', 'Robbing the Kong', '搶槓', 1);
  if (ctx.rinshan) add('kong_replacement', 'Win on a Kong', '槓上開花', 1);
  if (ctx.flowerReplacement) add('flower_replacement', 'Win on a Bonus Tile', '花上自摸', 1);
  if (ctx.haitei) add('last_tile', 'Moon from the Sea Bottom', '海底撈月', 1);
  if (ctx.houtei) add('last_discard', 'Fish from the River', '河底撈魚', 1);
  return out;
}

/** A later call can replace earlier liability. A concealed kong counts as a set but has no supplier. */
function liableSeat(melds: Meld[]): Seat | undefined {
  let dragons = 0;
  let liable: Seat | undefined;
  for (const [i, meld] of melds.entries()) {
    const thirdDragon = isDragon(kindOf(meld.tiles[0]!)) && ++dragons === 3;
    if ((thirdDragon || i === 3) && meld.from !== undefined) liable = meld.from;
  }
  return liable;
}

function evaluate(game: GameState, ctx: WinContext): WinEvaluation | null {
  const op = o(game);
  const rs = readings(ctx, game.rules.forms);
  if (!rs.length) return null;
  const prof = suitProfile(countAll(ctx));
  const bonus = game.rules.bonusTiles ? flowerItems(ctx) : [];
  const flowerFaan = bonus.reduce((sum, i) => sum + i.value, 0);
  // The same flower points apply to every regular reading. Compare the patterns before capping.
  let best: { items: ScoreItem[]; raw: number; limit: boolean; r: Reading } | null = null;
  for (const r of rs) {
    const lim = limitItem(game, ctx, r, prof);
    if (lim) {
      best = { items: [lim], raw: op.maxFaan, limit: true, r };
      break;
    }
    const items = regularItems(ctx, r, prof);
    const raw = items.reduce((a, b) => a + b.value, 0);
    if (!best || raw > best.raw) best = { items, raw, limit: false, r };
  }
  const b = best!;
  const faan = Math.min(op.maxFaan, b.raw + (b.limit ? 0 : flowerFaan));
  const valid = (op.flowers === 'bonus' ? b.raw : faan) >= op.minFaan;
  const points = hkTableValue(faan, op.table) * STAKE;
  const liable = op.liability ? (ctx.chankan ? ctx.from : ctx.tsumo ? liableSeat(ctx.melds) : undefined) : undefined;
  return {
    valid,
    ...(valid ? {} : { invalidReason: `Needs at least ${op.minFaan} faan${op.flowers === 'bonus' ? ' before flower bonuses' : ''}` }),
    items: b.limit ? b.items : [...b.items, ...bonus],
    ...withGroups(ctx, b.r),
    summary: { faan },
    title: faan >= op.maxFaan ? 'Limit Hand' : `${faan} Faan`,
    grade: faan >= op.maxFaan ? 3 : faan >= 7 ? 2 : faan >= 5 ? 1 : 0,
    basePoints: points,
    value: ctx.tsumo || liable != null ? (points / 2) * 3 : points,
    ...(liable != null ? { extra: { paoSeat: liable } } : {}),
  };
}

function winTransfers(game: GameState, w: WinSettlement): Transfer[] {
  const op = o(game);
  const T = w.evaluation.basePoints;
  const t: Transfer[] = [];
  const liable = w.evaluation.extra?.paoSeat;
  if (typeof liable === 'number') return [{ from: liable, to: w.seat, amount: w.evaluation.value, reason: 'pao' }];
  if (w.tsumo) {
    for (let s = 0; s < 4; s++) if (s !== w.seat) t.push({ from: s, to: w.seat, amount: T / 2, reason: 'self-drawn' });
  } else if (op.payment === 'all') {
    t.push({ from: w.from!, to: w.seat, amount: T, reason: 'discard' });
  } else {
    for (let s = 0; s < 4; s++) {
      if (s === w.seat) continue;
      t.push({ from: s, to: w.seat, amount: s === w.from ? T / 2 : T / 4, reason: s === w.from ? 'discard' : 'share' });
    }
  }
  return t;
}

function exhaustiveDraw(game: GameState): DrawSettlement {
  return { transfers: [], notes: [], tenpai: [], reveal: [], dealerRepeats: o(game).dealerRepeatsOnDraw };
}

/** Safety valve: no match runs forever, whatever the deal-repeat rules. */
export const MAX_HANDS = 96;

export function windRoundAdvance(game: GameState, result: HandResult, rounds: number): { over: boolean } {
  if (game.handsPlayed + 1 >= MAX_HANDS) return { over: true };
  if (result.dealerRepeats) {
    game.honba++;
    return { over: false };
  }
  game.honba = 0;
  game.dealer = (game.dealer + 1) % 4;
  game.handNumber++;
  if (game.handNumber === 4) {
    game.handNumber = 0;
    game.roundWind++;
  }
  return { over: game.roundWind >= rounds };
}

export function simpleStandings(game: GameState): Standing[] {
  const order = [0, 1, 2, 3].map((i) => (game.initialDealer + i) % 4);
  const ranked = order.slice().sort((a, b) => game.points[b]! - game.points[a]! || order.indexOf(a) - order.indexOf(b));
  return ranked.map((seat, i) => ({ seat, rank: i + 1, points: game.points[seat]!, score: game.points[seat]! }));
}

const WINDS = ['East', 'South', 'West', 'North'];

const optionDefs: OptionDef[] = [
  {
    key: 'length',
    label: 'Match length',
    type: 'select',
    default: 'full',
    choices: [
      { value: 'east', label: 'East round only' },
      { value: 'full', label: 'Full game (four winds)' },
    ],
  },
  { key: 'minFaan', label: 'Minimum faan to win', type: 'select', default: 3, choices: [0, 1, 2, 3].map((v) => ({ value: v, label: `${v} faan` })) },
  { key: 'maxFaan', label: 'Faan limit', type: 'select', default: 13, choices: [8, 10, 13].map((v) => ({ value: v, label: `${v} faan` })) },
  {
    key: 'flowers',
    label: 'Flowers and seasons',
    type: 'select',
    default: 'count',
    choices: [
      { value: 'count', label: 'Count toward the minimum' },
      { value: 'bonus', label: 'Score only after qualifying' },
      { value: 'off', label: 'Play without flowers (136 tiles)' },
    ],
  },
  {
    key: 'table',
    label: 'Payout table',
    type: 'select',
    default: 'half',
    choices: [
      { value: 'half', label: 'Half-spicy (半辣)' },
      { value: 'full', label: 'Full-spicy (全辣) — doubles every faan' },
    ],
  },
  {
    key: 'payment',
    label: 'Discard win payment',
    type: 'select',
    default: 'all',
    choices: [
      { value: 'all', label: 'Discarder pays all' },
      { value: 'half', label: 'Discarder pays half, others share' },
    ],
  },
  { key: 'sevenPairs', label: 'Seven Pairs (4 faan)', description: 'Not part of strict Old Style; a common modern addition.', type: 'bool', default: false },
  { key: 'honorLimits', label: 'Great Dragons and Small Winds score the limit', type: 'bool', default: false },
  {
    key: 'liability',
    label: 'Liability payments (包牌)',
    description: 'Feed a fourth meld or third dragon set and you cover a self-draw. A robbed kong also costs all three shares.',
    type: 'bool',
    default: false,
  },
  { key: 'dealerRepeatsOnDraw', label: 'Dealer keeps the deal on a draw', type: 'bool', default: true },
  { key: 'startingPoints', label: 'Starting points', type: 'select', default: 2000, choices: [1000, 2000, 5000].map((v) => ({ value: v, label: v.toLocaleString('en-US') })) },
];

export const hk: Variant = {
  id: 'hk',
  name: 'Hong Kong Old Style',
  native: '香港古典麻雀',
  tagline: 'Cantonese faan scoring, flowers and big hands',
  description:
    'The classic Cantonese game with flowers and seasons. Hands score faan for patterns such as All Pungs, Mixed One Suit and dragon pungs; you need a minimum (usually 3 faan) to win. There is no furiten and no riichi: build big, flashy hands and watch the discards.',
  optionDefs,
  pointsLabel: 'pts',
  presets: [
    { id: 'standard', name: 'Standard (Full game)', description: 'Four wind rounds, 3-faan minimum, half-spicy payouts.', opts: {} },
    { id: 'quick', name: 'Quick (East round)', description: 'A single wind round.', opts: { length: 'east' } },
    { id: 'club', name: 'Club', description: 'No flowers, 10-faan limit and liability payments. The deal passes on a draw.', opts: { flowers: 'off', maxFaan: 10, liability: true, dealerRepeatsOnDraw: false } },
    { id: 'casual', name: 'Casual', description: 'No minimum faan, Seven Pairs allowed.', opts: { minFaan: 0, sevenPairs: true, length: 'east' } },
  ],
  coreRules(opts: Record<string, OptionValue>): CoreRules {
    const op = opts as unknown as HkOpts;
    return {
      honors: true,
      bonusTiles: op.flowers !== 'off',
      redFives: false,
      deadWall: 0,
      forms: { sevenPairs: !!op.sevenPairs, thirteenOrphans: true },
      chi: true,
      pon: true,
      kan: true,
      maxKans: 16,
      multiWin: 'headBump',
      tripleRonAbort: false,
      furiten: 'none',
      riichi: false,
      riichiCost: 0,
      kuikae: false,
      abortiveDraws: false,
      dora: false,
      kanDora: false,
      uraDora: false,
      kokushiRobsAnkan: false,
      bloodyBattle: false,
      missingSuit: false,
      exchangeThree: false,
      startingPoints: Number(op.startingPoints),
    };
  },
  evaluate,
  winTransfers,
  exhaustiveDraw,
  advance: (game, result) => windRoundAdvance(game, result, o(game).length === 'east' ? 1 : 4),
  standings: simpleStandings,
  handLabel: (g) => `${WINDS[g.roundWind % 4]} ${g.handNumber + 1}`,
};
