/** Guangdong Push Down, a suit-only table with immediate kong payments. */
import type { ScoreItem } from '../core/types.ts';
import type { Variant, WinContext } from '../core/variant.ts';
import { countAll, GREEN_KINDS, isSetLike, item, nineGates, setHasTerminal, suitProfile, type Reading } from './shared.ts';
import { bust, fixedHands, handFormats, handsLength, matchRules, money, stakes, startingPoints } from './match.ts';
import { bestReading, rounds, seats, total, traditionalRules } from './traditional.ts';

function patterns(ctx: WinContext, r: Reading): ScoreItem[] {
  const counts = countAll(ctx);
  const suit = suitProfile(counts);
  const score = (key: string, name: string, native: string, n: number) => item(key, name, native, n, 'units');
  if (ctx.tenhou) return [score('heavenly', 'Heavenly Hand', '天胡', 13)];
  if (ctx.chiihou) return [score('earthly', 'Earthly Hand', '地胡', 13)];
  if (nineGates(ctx).yes) return [score('nine_gates', 'Nine Gates', '九蓮寶燈', 10)];
  if (counts.every((n, k) => !n || GREEN_KINDS.has(k))) return [score('green', 'All Green', '綠一色', 10)];
  if (suit.allTerminals) return [score('terminals', 'All Terminals', '清老頭', 9)];
  const out: ScoreItem[] = [];
  if (suit.allSimples) out.push(score('simples', 'All Simples', '斷么九', 1));
  if (r.form === 'standard') {
    if (r.sets.some(setHasTerminal)) out.push(score('outside', 'Mixed Outside', '混邊', 1));
    if (r.sets.every(isSetLike)) out.push(score('all_pungs', 'All Pungs', '碰碰胡', 2));
  }
  if (r.form === 'sevenPairs') {
    out.push(counts.includes(4) ? score('luxury', 'Luxury Seven Pairs', '豪華七對', 5) : score('pairs', 'Seven Pairs', '七對', 3));
  }
  if (suit.pure) out.push(score('pure', 'All One Suit', '清一色', 5));
  return out.length ? out : [score('plain', 'Plain Hand', '平胡', 1)];
}

export const guangdong: Variant = {
  ...rounds,
  id: 'guangdong', name: 'Guangdong Push Down', native: '廣東推倒胡',
  tagline: 'Three suits, no chows, win by self-draw',
  description: 'Draw your own winning tile. You can still call pungs and kongs, and a kong pays straight away. By default you can also win by robbing an added kong.',
  optionDefs: [
    handsLength(8, [4, 8, 16, 32]),
    startingPoints(100, [50, 100, 200, 500, 1000, 10000]),
    stakes,
    money,
    bust,
    { key: 'robKong', label: 'Allow robbing an added kong', type: 'bool', default: true },
    { key: 'sevenPairs', label: 'Allow Seven Pairs', type: 'bool', default: true },
  ],
  presets: [
    { id: 'standard', name: 'Standard', description: 'Win by self-draw, or by robbing an added kong.', opts: {} },
    { id: 'selfdraw', name: 'Self-draw only', description: 'Nobody can rob a kong. Every win comes from your own draw.', opts: { robKong: false } },
  ],
  formats: handFormats({ high: 10, knockout: { startingPoints: 50, stakes: 5 } }),
  matchHands: fixedHands,
  coreRules: (o) => traditionalRules({
    ...matchRules(o), honors: false, chi: false, noDiscardWins: true, deadWall: 0,
    forms: { sevenPairs: !!o.sevenPairs, sevenPairsAllowQuad: true, thirteenOrphans: false },
  }),
  evaluate(g, ctx) {
    if (countAll(ctx).slice(27).some(Boolean) || ctx.melds.some(m => m.type === 'chi')) return null;
    const valid = ctx.tsumo || (ctx.chankan ? !!g.config.opts.robKong : !g.rules.noDiscardWins);
    return bestReading(ctx, g.rules, r => {
      const items = patterns(ctx, r);
      const n = total(items);
      return {
        valid, ...(!valid ? { invalidReason: g.config.opts.robKong ? 'Self-draw or rob a kong' : 'Self-draw only' } : {}),
        items, title: `${n} ${n === 1 ? 'point' : 'points'}`, summary: { units: n },
        basePoints: n, value: n * 3, grade: n >= 9 ? 3 : n >= 5 ? 2 : n >= 3 ? 1 : 0,
      };
    });
  },
  winTransfers(_g, w) {
    const amount = w.evaluation.basePoints;
    return w.tsumo ? seats.filter(s => s !== w.seat).map(from => ({ from, to: w.seat, amount, reason: 'self-drawn' }))
      : [{ from: w.from!, to: w.seat, amount: 3 * amount, reason: 'robbed kong' }];
  },
  kanTransfers(_g, to, m) {
    if (m.type === 'minkan') return [{ from: m.from!, to, amount: 3, reason: 'kong' }];
    return seats.filter(s => s !== to).map(from => ({ from, to, amount: m.type === 'ankan' ? 2 : 1, reason: 'kong' }));
  },
  advance(g, r) {
    if (r.wins.length) g.dealer = r.wins[0]!.seat;
    g.honba = r.dealerRepeats ? g.honba + 1 : 0;
    g.handNumber++;
    return { over: g.handsPlayed + 1 >= Number(g.config.opts.hands) };
  },
  handLabel: (g) => `Hand ${g.handsPlayed + 1}`,
};
