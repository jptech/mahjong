/** Alan Kwan's Zung Jung v3.3. Each series contributes only its strongest eligible pattern. */
import type { ScoreItem } from '../core/types.ts';
import type { Variant, WinContext } from '../core/variant.ts';
import { isDragon, isWind, isYaochu, kindOf } from '../tiles.ts';
import { countAll, isClosedHand, isSetLike, item, nineGates, setHasYaochu, suitProfile, type Reading } from './shared.ts';
import { bust, matchRules, money, roundHands, stakes, startingPoints, windFormats, windLength } from './match.ts';
import { bestReading, rounds, seats, total, traditionalRules } from './traditional.ts';

// Shared with the reference in the rule book to keep the point values in step.
export const ZJ_PATTERNS = {
  plain: ['Plain Hand', '雞和', 1],
  chows: ['All Chows', '平和', 5],
  closed: ['Concealed Hand', '門前清', 5],
  simples: ['All Simples', '斷么九', 5],
  mixed: ['Mixed One Suit', '混一色', 40],
  pure: ['All One Suit', '清一色', 80],
  gates: ['Nine Gates', '九蓮寶燈', 480],
  honor: ['Value Honors', '番牌', 10],
  small_dragons: ['Small Three Dragons', '小三元', 40],
  dragons: ['Big Three Dragons', '大三元', 130],
  small_three: ['Small Three Winds', '小三風', 30],
  three_winds: ['Big Three Winds', '大三風', 120],
  small_four: ['Small Four Winds', '小四喜', 320],
  four_winds: ['Big Four Winds', '大四喜', 400],
  honors: ['All Honors', '字一色', 320],
  pungs: ['All Pungs', '對對和', 30],
  two_hidden: ['Two Concealed Pungs', '二暗刻', 5],
  three_hidden: ['Three Concealed Pungs', '三暗刻', 30],
  four_hidden: ['Four Concealed Pungs', '四暗刻', 125],
  one_kong: ['One Kong', '一槓', 5],
  two_kongs: ['Two Kongs', '二槓', 20],
  three_kongs: ['Three Kongs', '三槓', 120],
  four_kongs: ['Four Kongs', '四槓', 480],
  double: ['Identical Chows', '一般高', 10],
  twice: ['Two Pairs of Identical Chows', '兩般高', 60],
  triple: ['Three Identical Chows', '一色三同順', 120],
  quad: ['Four Identical Chows', '一色四同順', 480],
  similar: ['Three Similar Chows', '三色同順', 35],
  small_similar: ['Two Similar Pungs and a Pair', '三色小同刻', 30],
  similar_pungs: ['Three Similar Pungs', '三色同刻', 120],
  straight: ['Nine-Tile Straight', '一氣通貫', 40],
  three_run: ['Three Consecutive Pungs', '三連刻', 100],
  four_run: ['Four Consecutive Pungs', '四連刻', 200],
  mixed_out: ['Mixed Outside Hand', '混全帶么', 40],
  pure_out: ['Pure Outside Hand', '純全帶么', 50],
  mixed_ends: ['Terminals and Honors', '混么九', 100],
  ends: ['All Terminals', '清么九', 400],
  last: ['Final Draw', '海底撈月', 10],
  river: ['Final Discard', '河底撈魚', 10],
  replacement: ['Kong Replacement', '嶺上開花', 10],
  rob: ['Robbing a Kong', '搶槓', 10],
  heaven: ['Heavenly Hand', '天和', 155],
  earth: ['Earthly Hand', '地和', 155],
  orphans: ['Thirteen Orphans', '十三么九', 160],
  pairs: ['Seven Pairs', '七對子', 30],
} as const;

function patterns(ctx: WinContext, r: Reading): ScoreItem[] {
  const items: ScoreItem[] = [];
  function add(key: keyof typeof ZJ_PATTERNS, count = 1) {
    const [name, native, points] = ZJ_PATTERNS[key];
    items.push(item(key, name, native, points * count, 'pts'));
  }
  const suit = suitProfile(countAll(ctx));
  if (ctx.tenhou) add('heaven');
  else if (ctx.openingDiscard) add('earth');
  if (ctx.haitei) add('last');
  else if (ctx.houtei) add('river');
  if (ctx.rinshan) add('replacement');
  if (ctx.chankan) add('rob');
  if (r.form === 'thirteenOrphans') {
    add('orphans');
    return items;
  }
  if (suit.allSimples) add('simples');
  if (suit.mixed) add('mixed');
  if (suit.pure) add('pure');
  if (suit.allHonors) add('honors');
  if (suit.allTerminals) add('ends');
  else if (suit.allYaochu) add('mixed_ends');
  else if (r.form === 'standard' && isYaochu(r.pair) && r.sets.every(setHasYaochu)) add(suit.honors ? 'mixed_out' : 'pure_out');
  if (r.form === 'sevenPairs') {
    add('pairs');
    return items;
  }
  if (isClosedHand(ctx)) add('closed');
  if (nineGates(ctx).pure) add('gates');
  const pungs = r.sets.filter(isSetLike);
  const runs = r.sets.filter(s => !isSetLike(s)).map(s => s.kind);
  if (runs.length === 4) add('chows');
  if (pungs.length === 4) add('pungs');
  const hidden = pungs.filter(s => !s.open).length;
  if (hidden >= 2) add(hidden === 4 ? 'four_hidden' : hidden === 3 ? 'three_hidden' : 'two_hidden');
  const kongs = pungs.filter(s => s.type === 'kan').length;
  if (kongs) add((['one_kong', 'two_kongs', 'three_kongs', 'four_kongs'] as const)[kongs - 1]!);
  const dragons = pungs.filter(s => isDragon(s.kind)).length;
  const winds = pungs.filter(s => isWind(s.kind)).length;
  const honors = dragons + Number(pungs.some(s => s.kind === 27 + ctx.seatWind));
  if (honors) add('honor', honors);
  if (dragons === 3) add('dragons');
  else if (dragons === 2 && isDragon(r.pair)) add('small_dragons');
  if (winds === 4) add('four_winds');
  else if (winds === 3) add(isWind(r.pair) ? 'small_four' : 'three_winds');
  else if (winds === 2 && isWind(r.pair)) add('small_three');

  const copies = [...new Set(runs)].map(k => runs.filter(x => x === k).length);
  if (copies.includes(4)) add('quad');
  else if (copies.includes(3)) add('triple');
  else if (copies.includes(2)) add(copies.filter(n => n === 2).length === 2 ? 'twice' : 'double');
  if (runs.some(k => k < 9 && runs.includes(k + 9) && runs.includes(k + 18))) add('similar');
  if (runs.some(k => k % 9 === 0 && runs.includes(k + 3) && runs.includes(k + 6))) add('straight');

  const triplets = new Set(pungs.map(s => s.kind).filter(k => k < 27));
  let longest = 0;
  for (const k of triplets) {
    let n = 1;
    while (k % 9 + n < 9 && triplets.has(k + n)) n++;
    longest = Math.max(longest, n);
  }
  if (longest >= 3) add(longest === 4 ? 'four_run' : 'three_run');
  for (let i = 0; i < 9; i++) {
    const ranks = [i, i + 9, i + 18];
    if (ranks.every(k => triplets.has(k))) add('similar_pungs');
    else if (ranks.every(k => k === r.pair || triplets.has(k))) add('small_similar');
  }
  if (!items.length) add('plain');
  return items;
}

export const zungjung: Variant = {
  ...rounds,
  id: 'zungjung', name: 'Zung Jung', native: '中庸麻雀',
  tagline: 'Add patterns together, rotate every hand',
  description: 'A point system by Alan Kwan. Combine scoring patterns and watch who discards each tile first. The dealer changes after every hand, even a draw.',
  optionDefs: [
    windLength,
    startingPoints(2000, [1000, 2000, 5000, 10000, 20000, 50000]),
    stakes,
    money,
    bust,
    { key: 'minimum', type: 'bool', default: false, label: 'Require five points to win', description: 'A plain one-point hand cannot win with this option.' },
  ],
  presets: [
    { id: 'standard', name: 'Standard', description: 'Any complete hand can win, even for one point.', opts: {} },
    { id: 'five', name: 'Five points', description: 'A hand needs at least five points to win.', opts: { minimum: true } },
  ],
  formats: windFormats({ high: 10, knockout: { startingPoints: 1000, stakes: 5 } }),
  matchHands: (opts) => roundHands(opts, 4, true),
  coreRules: (opts) => traditionalRules({
    ...matchRules(opts),
    forms: { sevenPairs: true, sevenPairsAllowQuad: true, thirteenOrphans: true },
    lastReplacementCounts: true,
  }),
  dealerRepeatsAfterWin: () => false,
  exhaustiveDraw: () => ({ transfers: [], notes: [], reveal: [], tenpai: [], dealerRepeats: false }),
  evaluate(g, ctx) {
    return bestReading(ctx, g.rules, r => {
      const all = patterns(ctx, r);
      const highest = all.reduce((a, b) => a.value >= b.value ? a : b);
      const items = highest.value >= 320 ? [highest] : all;
      const n = highest.value >= 320 ? highest.value : Math.min(320, total(all));
      const valid = !g.config.opts.minimum || n >= 5;
      return {
        valid, ...(!valid ? { invalidReason: 'Needs at least 5 points' } : {}),
        items, title: n === 1 ? '1 point' : `${n} points`, summary: { points: n }, basePoints: n,
        value: n * 3, grade: n >= 320 ? 3 : n >= 100 ? 2 : n >= 40 ? 1 : 0,
      };
    });
  },
  winTransfers(g, w) {
    const h = g.hand!;
    const n = w.evaluation.basePoints;
    let responsible = w.from;
    // Count from and including the winner's previous discard. A repeated discard
    // shifts liability to the first player to throw it, or cancels it for the winner.
    if (n > 25 && h.phase.t === 'claim' && h.phase.source === 'discard') {
      const k = kindOf(h.phase.tile);
      const start = h.players[w.seat]!.discards.at(-1)?.seq ?? 0;
      let first = Infinity;
      for (const s of seats) for (const d of h.players[s]!.discards) {
        if (d.seq >= start && d.seq < first && kindOf(d.tile) === k) {
          first = d.seq;
          responsible = s === w.seat ? null : s;
        }
      }
    }
    const share = responsible === null ? n : Math.min(25, n);
    return seats.filter(s => s !== w.seat).map(from => ({
      from, to: w.seat, amount: from === responsible ? 3 * n - 2 * share : share,
      reason: w.tsumo ? 'self-drawn' : from === responsible && n > 25 ? 'responsibility' : 'share',
    }));
  },
};
