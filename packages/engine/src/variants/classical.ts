/**
 * Chinese Classical house table. All four hands score points and doubles. Only the three
 * non-winners compare scores, and every payment involving East is doubled after the cap.
 */
import type { GameState } from '../core/state.ts';
import type { Meld, ScoreItem, Transfer, WinEvaluation } from '../core/types.ts';
import type { Variant, WinContext } from '../core/variant.ts';
import { countIds, isDragon, isFlowerKind, isWind, isYaochu, kindOf, type Kind, type TileId } from '../tiles.ts';
import { countAll, GREEN_KINDS, isSetLike, item, meldSet, nineGates, readings, suitProfile, withGroups, type Reading, type SetInfo } from './shared.ts';
import { bust, matchRules, money, stakes, startingPoints, windFormats, windLength } from './match.ts';
import { rounds, seats, singleWait, total, traditionalRules } from './traditional.ts';

interface Holding {
  melds: Meld[];
  flowers: TileId[];
  seatWind: number;
  roundWind: number;
}

const points = (key: string, name: string, native: string, n: number) => item(key, name, native, n, 'pts');
const double = (key: string, name: string, native: string, n = 1) => item(key, name, native, n, n === 1 ? 'double' : 'doubles');
const pairValue = (k: Kind, h: Holding) => 2 * (Number(isDragon(k)) + Number(k === 27 + h.seatWind) + Number(k === 27 + h.roundWind));

/** Points and doubles earned even if somebody else goes out. Chows earn none. */
function common(h: Holding, sets: SetInfo[], pairs: Kind[]): ScoreItem[] {
  const items: ScoreItem[] = [];
  const pungs = sets.filter(isSetLike);
  let pungPoints = 0, kongPoints = 0;
  for (const s of pungs) {
    const v = (s.open ? 2 : 4) * (isYaochu(s.kind) ? 2 : 1);
    if (s.type === 'kan') kongPoints += v * 4;
    else pungPoints += v;
  }
  const pairPoints = pairs.reduce((sum, k) => sum + pairValue(k, h), 0);
  if (pungPoints) items.push(points('pungs', 'Pungs', '刻子', pungPoints));
  if (kongPoints) items.push(points('kongs', 'Kongs', '槓子', kongPoints));
  if (pairPoints) items.push(points('pairs', 'Value Pairs', '將眼', pairPoints));
  if (h.flowers.length) {
    items.push(points('bonus', 'Bonus Tiles', '花牌', 4 * h.flowers.length));
    const kinds = h.flowers.map(kindOf);
    const flowers = kinds.filter(isFlowerKind).length;
    if (kinds.includes(34 + h.seatWind) && kinds.includes(38 + h.seatWind)) items.push(double('seat_bonus', 'Seat Flower and Season', '正花'));
    if (flowers === 4) items.push(double('flowers', 'All Flowers', '一台花'));
    if (kinds.length - flowers === 4) items.push(double('seasons', 'All Seasons', '一台季'));
  }
  const dragons = pungs.filter(s => isDragon(s.kind)).length;
  if (dragons === 3) items.push(double('big_dragons', 'Big Three Dragons', '大三元', 5));
  else if (dragons === 2 && pairs.some(isDragon)) items.push(double('small_dragons', 'Little Three Dragons', '小三元', 3));
  else if (dragons) items.push(double('dragons', 'Dragon Sets', '三元牌', dragons));
  const winds = pungs.filter(s => isWind(s.kind));
  if (winds.length === 4) items.push(double('big_winds', 'Big Four Winds', '大四喜', 4));
  else {
    if (winds.length === 3 && pairs.some(isWind)) items.push(double('small_winds', 'Little Four Winds', '小四喜'));
    if (winds.some(s => s.kind === 27 + h.seatWind)) items.push(double('seat', 'Seat Wind', '門風'));
    if (winds.some(s => s.kind === 27 + h.roundWind)) items.push(double('round', 'Round Wind', '圈風'));
  }
  // Claiming the fourth tile directly preserves the hidden pung for doubles, but
  // adding a fourth tile to an exposed pung does not. Both score exposed kong points.
  const concealed = pungs.filter(s => !s.open).length + h.melds.filter(m => m.type === 'minkan').length;
  if (concealed >= 3) items.push(double('concealed_pungs', 'Three Concealed Pungs', '三暗刻'));
  return items;
}

function tally(items: ScoreItem[], limit: number) {
  const pts = total(items.filter(i => i.unit === 'pts'));
  const doubles = total(items.filter(i => i.unit !== 'pts'));
  return { points: pts, doubles, score: Math.min(limit, pts * 2 ** doubles) };
}

/** A non-winner may keep several value pairs. An undeclared four scores as a pung. */
function otherScore(g: GameState, seat: number): number {
  const h = g.hand!;
  const p = h.players[seat]!;
  const sets = p.melds.map(meldSet);
  const pairs: Kind[] = [];
  countIds(p.hand).forEach((n, kind) => {
    if (n >= 3) sets.push({ kind, type: 'set', open: false, meld: false });
    else if (n === 2) pairs.push(kind);
  });
  const holding = { melds: p.melds, flowers: p.flowers, roundWind: h.roundWind, seatWind: (seat - h.dealer + 4) % 4 };
  return tally(common(holding, sets, pairs), Number(g.config.opts.limit)).score;
}

function evaluateReading(g: GameState, ctx: WinContext, r: Reading, single: boolean): WinEvaluation {
  const cap = Number(g.config.opts.limit);
  const take = ctx.isDealer ? 6 : 4;
  const limit = (key: string, name: string, native: string): WinEvaluation => ({
    valid: true, items: [item(key, name, native, cap, 'pts', true)], summary: {}, basePoints: cap,
    title: 'Limit Hand', grade: 3, value: cap * take,
    ...(r.form === 'thirteenOrphans' ? { extra: { thirteenOrphans: true } } : {}),
  });
  if (r.form === 'thirteenOrphans') return limit('orphans', 'Thirteen Orphans', '十三么');
  if (r.form !== 'standard') throw new Error('Unexpected Chinese Classical hand');
  if (ctx.tenhou) return limit('heaven', 'Heavenly Hand', '天胡');
  if (ctx.openingDiscard) return limit('earth', 'Earthly Hand', '地胡');
  const win = kindOf(ctx.tile);
  if ((ctx.haitei || ctx.houtei) && win === 9) return limit('moon', 'Moon from the Sea', '海底撈月');
  if (ctx.rinshan && win === 13) return limit('plum', 'Plum Blossom on the Roof', '梅花落頂');
  if (ctx.chankan && win === 19) return limit('pole', 'Robbing the Bamboo Pole', '搶槓');
  const counts = countAll(ctx);
  const suit = suitProfile(counts);
  const pungs = r.sets.filter(isSetLike);
  const closedDraw = ctx.tsumo && ctx.melds.every(m => m.type === 'ankan' || m.type === 'minkan');
  if (pungs.filter(s => s.type === 'kan').length === 4) return limit('four_kongs', 'Four Kongs', '十八羅漢');
  if (pungs.filter(s => isWind(s.kind)).length === 4) return limit('big_winds', 'Big Four Winds', '大四喜');
  if (pungs.length === 4 && pungs.filter(s => isDragon(s.kind)).length === 3) return limit('scholars', 'Three Great Scholars', '大三元碰碰胡');
  if (suit.allHonors) return limit('honors', 'All Honors', '字一色');
  if (suit.allTerminals) return limit('terminals', 'All Terminals', '清老頭');
  if (counts.every((n, k) => !n || GREEN_KINDS.has(k))) return limit('green', 'All Green', '綠一色');
  if (suit.pure && nineGates(ctx).yes) return limit('gates', 'Nine Gates', '九蓮寶燈');
  if (pungs.length === 4 && closedDraw) return limit('treasure', 'Hidden Treasure', '四暗刻');
  if (suit.pure && closedDraw) return limit('concealed_suit', 'Concealed One Suit', '門清清一色');

  const items = [points('win', 'Winning', '胡牌', Number(g.config.opts.winPoints)), ...common(ctx, r.sets, [r.pair])];
  if (ctx.tsumo && !ctx.haitei) items.push(points('draw', 'Self-Drawn', '自摸', 2));
  if (r.wait === 'tanki') {
    items.push(points('pair_finish', 'Pair Finish', '單吊', 2));
    if (isYaochu(r.pair)) items.push(points('major_pair', 'Terminal or Honor Finish', '么九單吊', 2));
  }
  if (single) items.push(points('single', 'Single Wait', '獨聽', 2));
  if (closedDraw) items.push(double('concealed', 'Concealed Self-Draw', '門清自摸'));
  if (pungs.length === 0 && !pairValue(r.pair, ctx)) items.push(double('all_chows', 'All Chows', '平胡'));
  if (pungs.length === 4) items.push(double('all_pungs', 'All Pungs', '碰碰胡'));
  if (suit.allYaochu) items.push(double('outside', 'Terminals and Honors', '混老頭'));
  if (suit.pure) items.push(double('pure', 'All One Suit', '清一色', 3));
  else if (suit.mixed) items.push(double('mixed', 'Mixed One Suit', '混一色'));
  if (ctx.haitei) items.push(double('last_draw', 'Last Draw', '海底撈月'));
  if (ctx.houtei) items.push(double('last_discard', 'Last Discard', '河底撈魚'));
  if (ctx.rinshan) items.push(double('replacement', 'Kong Replacement', '槓上開花'));
  if (ctx.chankan) items.push(double('robbing', 'Robbing a Kong', '搶槓'));
  const { points: pts, doubles, score } = tally(items, cap);
  return {
    valid: true, items, summary: { points: pts, doubles }, title: score === cap ? 'Limit Hand' : `${score} points`,
    basePoints: score, value: score * take, grade: score === cap ? 3 : score >= 240 ? 2 : score >= 80 ? 1 : 0,
  };
}

export const classical: Variant = {
  ...rounds,
  id: 'classical', name: 'Chinese Classical', native: '中國古典麻將',
  tagline: 'Every hand scores and East pays or collects double',
  description: 'Win with four sets and a pair or Thirteen Orphans. Each opponent pays your score, then the other three settle the differences between their hands. Even an unfinished hand can earn points.',
  optionDefs: [
    windLength,
    startingPoints(2000, [1000, 2000, 5000, 10000, 20000, 50000]),
    stakes,
    money,
    bust,
    { key: 'limit', type: 'select', label: 'Hand limit', default: 1000, choices: [500, 1000].map(value => ({ value, label: String(value) })) },
    { key: 'winPoints', type: 'select', label: 'Points for winning', default: 10, choices: [10, 20].map(value => ({ value, label: String(value) })) },
    { key: 'flowers', type: 'bool', label: 'Flowers and seasons', default: true },
  ],
  presets: [
    { id: 'standard', name: 'Standard', description: 'Flowers, and a 1,000-point limit on each hand. Winning is worth 10 points.', opts: {} },
    { id: 'limit', name: 'Lower limit', description: 'No hand counts for more than 500 points.', opts: { limit: 500 } },
    { id: 'simple', name: 'No flowers', description: '136 tiles. Winning is worth 20 points.', opts: { flowers: false, winPoints: 20 } },
  ],
  formats: windFormats({ high: 2, knockout: { startingPoints: 1000, stakes: 2 } }),
  coreRules: o => traditionalRules({
    ...matchRules(o), bonusTiles: !!o.flowers, forms: { sevenPairs: false, thirteenOrphans: true },
    kokushiRobsAnkan: true, scoreAllHands: true, lastReplacementCounts: true,
  }),
  evaluate(g, ctx) {
    const options = readings(ctx, g.rules.forms);
    if (!options.length) return null;
    const single = singleWait(ctx, g.rules);
    // A cheaper split can also hit the cap. Show the named limit when available,
    // otherwise the reading with the largest score before the cap.
    let best: WinEvaluation | null = null;
    let highest = -1;
    for (const r of options) {
      const e = evaluateReading(g, ctx, r, single);
      if (e.items[0]?.limit) return { ...e, ...withGroups(ctx, r) };
      const raw = e.summary.points! * 2 ** e.summary.doubles!;
      if (raw > highest) {
        highest = raw;
        best = { ...e, ...withGroups(ctx, r) };
      }
    }
    return best;
  },
  winTransfers(g, { seat, evaluation }) {
    // Only now, after the win is final, may the other hands affect settlement.
    const scores = seats.map(s => s === seat ? evaluation.basePoints : otherScore(g, s));
    evaluation.extra = { ...evaluation.extra, scores };
    const transfers: Transfer[] = [];
    function pay(from: number, to: number, value: number, reason: string) {
      const multiplier = from === g.hand!.dealer || to === g.hand!.dealer ? 2 : 1;
      transfers.push({ from, to, amount: value * multiplier, reason });
    }
    const others = seats.filter(s => s !== seat);
    for (const s of others) pay(s, seat, evaluation.basePoints, 'hand value');
    for (const from of others) for (const to of others) {
      const difference = scores[to]! - scores[from]!;
      if (difference > 0) pay(from, to, difference, 'score difference');
    }
    return transfers;
  },
};
