/**
 * Hangzhou: White Dragons are wild, every win is self-drawn, and hands grow by doubling. The big
 * one is the open wait (爆頭), a hand so nearly complete that any tile at all finishes it. Towns
 * differ on the smaller points; the options and the rule book say what this table plays.
 */
import type { ScoreItem } from '../core/types.ts';
import type { Variant, WinContext } from '../core/variant.ts';
import { handForms } from '../core/wild.ts';
import type { HandForms } from '../hand/agari.ts';
import { anyTileWins } from '../hand/shanten.ts';
import { countIds, HAKU, kindOf } from '../tiles.ts';
import { item, type Reading } from './shared.ts';
import { bust, fixedHands, handFormats, handsLength, matchRules, money, stakes, startingPoints } from './match.ts';
import { bestReading, rounds, seats, total, traditionalRules } from './traditional.ts';

const double = (key: string, name: string, native: string, n = 1): ScoreItem => item(key, name, native, n, n === 1 ? 'double' : 'doubles');

/** Before the winning tile came, would any tile at all have finished the hand? */
function openWait(ctx: WinContext, forms: HandForms): boolean {
  const c = countIds(ctx.concealed);
  c[kindOf(ctx.tile)]!--;
  return anyTileWins(c, ctx.melds.length, forms);
}

function doubles(ctx: WinContext, r: Reading, open: boolean): ScoreItem[] {
  const out: ScoreItem[] = [];
  if (r.form === 'sevenPairs') {
    const c = countIds(ctx.concealed);
    out.push(double('pairs', 'Seven Pairs', '七對'));
    if (!c[HAKU]) out.push(double('pairs_hard', 'No Wild Tile', '清七對'));
    const fours = c.filter((n, k) => n === 4 && k !== HAKU).length;
    if (fours) out.push(double('fours', 'Four of a Kind', '豪華', fours));
  }
  if (open) {
    out.push(double('open_wait', 'Any-Tile Wait', '爆頭'));
    if (ctx.wildsThrown) out.push(double('float', 'Floated Wild', '財飄', ctx.wildsThrown));
  }
  if (ctx.rinshan && ctx.kongRow) out.push(double('kong', 'After a Kong', '槓開', ctx.kongRow));
  return out;
}

/** The dealer plays for more the longer they deal: double, four times, then eight times. */
export const dealerFactor = (pay: unknown, honba: number): number => (pay === 'eight' ? 8 : 2 ** (1 + Math.min(2, honba)));

export const hangzhou: Variant = {
  ...rounds,
  id: 'hangzhou', name: 'Hangzhou', native: '杭州麻將',
  tagline: 'White Dragons are wild, and every win is self-drawn',
  description: 'A White Dragon stands in for any tile in your hand. Draw your own winning tile, and wait for a hand that any tile completes. Payments to and from the dealer are at least double.',
  optionDefs: [
    handsLength(8, [4, 8, 16, 32]),
    startingPoints(200, [100, 200, 500, 1000, 2000, 10000]),
    stakes,
    money,
    bust,
    {
      key: 'dealerPay', label: 'Dealer pays and collects', type: 'select', default: 'rising',
      choices: [{ value: 'rising', label: '×2, then ×4, then ×8' }, { value: 'eight', label: 'Always ×8' }],
      description: 'The multiplier goes up each time the same player deals again.',
    },
    { key: 'sevenPairs', label: 'Allow Seven Pairs', type: 'bool', default: true },
    { key: 'strictWild', label: 'With a wild tile, win only on an any-tile wait', type: 'bool', default: false },
  ],
  presets: [
    { id: 'standard', name: 'Standard', description: 'The dealer’s multiplier climbs with each repeat deal.', opts: {} },
    { id: 'strict', name: 'Strict', description: 'If you hold a wild tile, you can win only when any tile would finish your hand.', opts: { strictWild: true } },
    { id: 'eight', name: 'Three-deal dealer', description: 'The dealer always pays and collects eight times.', opts: { dealerPay: 'eight' } },
  ],
  formats: handFormats({ high: 20, knockout: { startingPoints: 100, stakes: 5 } }),
  matchHands: fixedHands,
  coreRules: (o) => traditionalRules({
    ...matchRules(o), noDiscardWins: true, deadWall: 0, wild: HAKU, wildStopsCalls: true,
    forms: { sevenPairs: !!o.sevenPairs, sevenPairsAllowQuad: true, thirteenOrphans: false },
  }),
  evaluate(g, ctx) {
    const open = openWait(ctx, handForms(g.rules, ctx.wild, ctx.melds));
    const held = ctx.concealed.some(t => kindOf(t) === HAKU);
    return bestReading(ctx, g.rules, r => {
      const invalidReason = !ctx.tsumo ? 'Self-draw only' : g.config.opts.strictWild && held && !open ? 'With a wild tile, any tile must win' : undefined;
      const items = doubles(ctx, r, open);
      const n = total(items);
      const points = 2 ** n;
      return {
        valid: !invalidReason, ...(invalidReason ? { invalidReason } : {}),
        items: items.length ? items : [item('plain', 'Plain Hand', '平胡', 1, 'point')],
        title: `${points} ${points === 1 ? 'point' : 'points'}`, summary: { doubles: n },
        basePoints: points, value: points * 3, grade: n >= 4 ? 3 : n >= 3 ? 2 : n >= 2 ? 1 : 0,
      };
    }, [], 1); // no score here depends on how the sets divide
  },
  winTransfers(g, w) {
    const h = g.hand!;
    const factor = dealerFactor(g.config.opts.dealerPay, h.honba);
    return seats.filter(s => s !== w.seat).map(from => {
      const dealer = from === h.dealer || w.seat === h.dealer;
      return { from, to: w.seat, amount: w.evaluation.basePoints * (dealer ? factor : 1), reason: dealer ? `self-drawn, dealer ×${factor}` : 'self-drawn' };
    });
  },
  advance(g, r) {
    if (r.wins.length) g.dealer = r.wins[0]!.seat;
    g.honba = r.dealerRepeats ? g.honba + 1 : 0;
    g.handNumber++;
    return { over: g.handsPlayed + 1 >= Number(g.config.opts.hands) };
  },
  handLabel: (g) => `Hand ${g.handsPlayed + 1}`,
};
