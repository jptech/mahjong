/** Taiwanese sixteen-tile table. Five sets and a pair, with additive tai and dealer streaks. */
import type { ScoreItem } from '../core/types.ts';
import type { Variant, WinContext } from '../core/variant.ts';
import { bonusNumber, isDragon, isWind, kindOf } from '../tiles.ts';
import { countAll, isClosedHand, isSetLike, item, suitProfile, type StandardReading } from './shared.ts';
import { bust, matchRules, money, stakes, startingPoints, windFormats, windLength } from './match.ts';
import { bestReading, rounds, seats, singleWait, total, traditionalRules } from './traditional.ts';

function score(ctx: WinContext, r: StandardReading, single: boolean, everyFlower: boolean): ScoreItem[] {
  const items: ScoreItem[] = [];
  const add = (key: string, name: string, native: string, n = 1) => items.push(item(key, name, native, n, 'tai'));
  const suit = suitProfile(countAll(ctx));
  const pungs = r.sets.filter(isSetLike);
  const dragons = pungs.filter(s => isDragon(s.kind)).length;
  const winds = pungs.filter(s => isWind(s.kind)).length;
  const closed = isClosedHand(ctx);
  if (ctx.tenhou) add('heaven', 'Heavenly Hand', '天胡', 24);
  else if (ctx.chiihou) add('earth', 'Earthly Hand', '地胡', 16);
  else if (closed && ctx.tsumo) add('closed_draw', 'Concealed Self-Draw', '門清一摸三', 3);
  else if (closed) add('closed', 'Concealed Hand', '門清');
  else if (ctx.tsumo) add('self_drawn', 'Self-Drawn', '自摸');
  if (ctx.rinshan) add('replacement', 'Kong Replacement', '槓上開花');
  if (ctx.chankan) add('robbing', 'Robbing a Kong', '搶槓');
  if (ctx.haitei) add('last', 'Last Draw', '海底撈月');
  if (!ctx.tsumo && ctx.melds.filter(m => m.type !== 'ankan').length === 5) add('exposed', 'Fully Exposed', '全求');
  if (single && (r.wait === 'tanki' || r.wait === 'penchan' || r.wait === 'kanchan')) add('single', 'Single Wait', '獨聽');
  if (!ctx.tsumo && !single && !pungs.length && !suit.honors && !ctx.flowers.length) add('chows', 'Flat Hand', '平胡', 2);
  if (pungs.length === 5) add('all_pungs', 'All Pungs', '碰碰胡', 4);
  const concealed = pungs.filter(s => !s.open).length;
  if (concealed >= 3) add('concealed_pungs', 'Concealed Pungs', '暗刻', concealed === 5 ? 8 : concealed === 4 ? 5 : 2);
  if (suit.allHonors) add('honors', 'All Honors', '字一色', 8);
  else if (suit.pure) add('pure', 'All One Suit', '清一色', 8);
  else if (suit.mixed) add('mixed', 'Mixed One Suit', '混一色', 4);
  if (dragons === 3) add('dragons', 'Big Three Dragons', '大三元', 8);
  else if (dragons === 2 && isDragon(r.pair)) add('little_dragons', 'Small Three Dragons', '小三元', 4);
  else if (dragons) add('dragon', 'Dragon Sets', '三元牌', dragons);
  if (winds === 4) add('winds', 'Big Four Winds', '大四喜', 16);
  else if (winds === 3 && isWind(r.pair)) add('little_winds', 'Small Four Winds', '小四喜', 8);
  else {
    if (pungs.some(s => s.kind === 27 + ctx.seatWind)) add('seat', 'Seat Wind', '門風');
    if (pungs.some(s => s.kind === 27 + ctx.roundWind)) add('round', 'Round Wind', '圈風');
  }
  const flowers = ctx.flowers.filter(t => everyFlower || bonusNumber(kindOf(t)) === ctx.seatWind + 1);
  if (ctx.flowers.length === 8) add('eight', 'Eight Immortals', '八仙過海', 8);
  else if (flowers.length) add('flowers', 'Bonus Tiles', '花牌', flowers.length);
  const openKongs = pungs.filter(s => s.type === 'kan' && s.open).length;
  const closedKongs = pungs.filter(s => s.type === 'kan' && !s.open).length;
  if (openKongs) add('open_kongs', 'Exposed Kongs', '明槓', openKongs);
  if (closedKongs) add('closed_kongs', 'Concealed Kongs', '暗槓', closedKongs * 2);
  return items;
}

export const taiwan: Variant = {
  ...rounds,
  id: 'taiwan', name: 'Taiwanese 16-Tile', native: '台灣十六張',
  tagline: 'Five sets, a pair and a bonus for the dealer',
  description: 'Start with 16 tiles and build one extra set. Every win earns a base payment plus tai for patterns, flowers and the way you win. With dealer bonuses on, the dealer’s stake rises with each repeat.',
  optionDefs: [
    windLength,
    startingPoints(500, [200, 500, 1000, 2000, 5000, 20000]),
    stakes,
    money,
    bust,
    { key: 'base', type: 'select', default: 3, label: 'Base payment', choices: [1, 3, 5, 10].map(value => ({ value, label: String(value) })) },
    { key: 'allFlowers', type: 'bool', default: false, label: 'Score every flower and season', description: 'Otherwise only the ones matching your seat score individually.' },
    { key: 'dealerBonus', type: 'bool', default: true, label: 'Dealer and repeat bonuses' },
  ],
  presets: [
    { id: 'standard', name: 'Standard', description: 'Base 3, seat flowers and a bonus for the dealer.', opts: {} },
    { id: 'flowers', name: 'All flowers', description: 'Every flower and season scores, and the dealer earns no bonus.', opts: { allFlowers: true, dealerBonus: false } },
  ],
  formats: windFormats({ high: 10, knockout: { startingPoints: 200, stakes: 5 } }),
  coreRules: (opts) => traditionalRules({
    ...matchRules(opts), bonusTiles: true, deadWall: 16, maxKans: 20,
    forms: { sets: 5, sevenPairs: false, thirteenOrphans: false },
  }),
  evaluate(g, ctx) {
    const single = singleWait(ctx, g.rules);
    return bestReading(ctx, g.rules, r => {
      if (r.form !== 'standard') throw new Error('Taiwanese hands require five sets');
      const items = score(ctx, r, single, !!g.config.opts.allFlowers);
      const tai = total(items);
      const base = Number(g.config.opts.base);
      const basePoints = base + tai;
      return {
        valid: true, items, title: `${tai} tai`, summary: { tai, base }, basePoints,
        value: basePoints * (ctx.tsumo ? 3 : 1), grade: tai >= 12 ? 3 : tai >= 8 ? 2 : tai >= 4 ? 1 : 0,
      };
    });
  },
  winTransfers(g, w) {
    const payers = w.tsumo ? seats.filter(s => s !== w.seat) : [w.from!];
    return payers.map(from => {
      const dealer = g.dealer === w.seat || g.dealer === from;
      const bonus = g.config.opts.dealerBonus && dealer ? 1 + 2 * g.honba : 0;
      return { from, to: w.seat, amount: w.evaluation.basePoints + bonus, reason: bonus ? 'dealer bonus included' : w.tsumo ? 'self-drawn' : 'discard' };
    });
  },
};
