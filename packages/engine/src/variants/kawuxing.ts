/**
 * Xiangyang Kawuxing, a three-player game from Hubei with two suits and the dragons. Patterns
 * multiply a one-point hand up to a cap, kongs pay at once, and a ready hand can be laid open: it
 * doubles what its owner wins or loses, and whoever throws into it from a closed hand pays for both.
 *
 * Sources disagree on several points. docs/rulesets.md lists them and says what was chosen here.
 */
import type { GameState } from '../core/state.ts';
import type { OptionValue, ScoreItem, Seat, Standing, Transfer, WinRecord } from '../core/types.ts';
import type { Variant, WinContext } from '../core/variant.ts';
import { countIds, kindOf } from '../tiles.ts';
import { bust, fixedHands, handFormats, handsLength, matchRules, money, stakes, startingPoints } from './match.ts';
import { countAll, isSetLike, item, suitProfile, type Reading } from './shared.ts';
import { bestReading, traditionalRules } from './traditional.ts';

/** Characters 1–9 and the four winds. */
const NOT_IN_PLAY = [0, 1, 2, 3, 4, 5, 6, 7, 8, 27, 28, 29, 30];
const DRAGONS = [31, 32, 33];
/** Double Luxury Seven Pairs is paid in full at tables with a lower cap. */
const TOP_CAP = 16;
/** A hand may be laid open while at least this many tiles are left to draw. */
const REVEAL_WALL = 12;

const times = (key: string, name: string, native: string, n: number) => item(key, name, native, n, 'times');

function patterns(ctx: WinContext, r: Reading, opts: Record<string, OptionValue>): ScoreItem[] {
  const counts = countAll(ctx);
  const { pure } = suitProfile(counts);
  const won = kindOf(ctx.tile);
  const out: ScoreItem[] = [];
  if (r.form === 'sevenPairs') {
    const fours = counts.filter((n) => n === 4).length;
    // one suit and seven pairs do not combine: the bigger of the two counts, and the pairs never lose
    out.push(fours > 1 ? times('double_luxury', 'Double Luxury Seven Pairs', '双龙七对', 16)
      : fours ? times('luxury', 'Luxury Seven Pairs', '龙七对', 8)
        : times('pairs', 'Seven Pairs', '七对', 4));
  } else if (r.form === 'standard') {
    const sets = DRAGONS.filter((k) => r.sets.some((s) => s.kind === k)).length;
    if (sets === 3) out.push(times('big_dragons', 'Big Three Dragons', '大三元', 8));
    else if (sets === 2 && r.pair >= 31) out.push(times('little_dragons', 'Little Three Dragons', '小三元', 4));
    if (pure) out.push(times('pure', 'All One Suit', '清一色', 4));
    // without chows four called sets are always pungs, so only the bigger of these counts
    if (ctx.melds.length === 4) out.push(times('one_in_hand', 'One in Hand', '手抓一', 4));
    else if (r.sets.every(isSetLike)) out.push(times('all_pungs', 'All Pungs', '碰碰胡', 2));
    if (won < 27 && won % 9 === 4 && r.wait === 'kanchan') out.push(times('five_star', 'Five Star', '卡五星', Number(opts.fiveStar)));
    if (ctx.melds.some((m) => m.type === 'pon' && kindOf(m.tiles[0]!) === won)) out.push(times('open_fourth', 'Open Fourth', '明四归一', 2));
    else if (countIds(ctx.concealed)[won] === 4) out.push(times('hidden_fourth', 'Hidden Fourth', '暗四归一', 4));
  }
  if (ctx.rinshan) out.push(times('kong_draw', 'Win on a Kong Draw', '杠上开花', 2));
  if (ctx.afterKanDiscard) out.push(times('kong_discard', 'Win on a Kong Discard', '杠上炮', 2));
  if (ctx.chankan) out.push(times('rob_kong', 'Robbing a Kong', '抢杠胡', 2));
  if (ctx.haitei) out.push(times('last_tile', 'Last Tile', '海底捞', 2));
  if (!out.length) out.push(times('basic', 'Basic Hand', '屁胡', 1));
  if (ctx.revealed) out.push(times('revealed', 'Revealed Hand', '亮倒', 2));
  return out;
}

const open = (g: GameState, seat: Seat): boolean => !!g.hand!.players[seat]!.reveal;
const others = (g: GameState, seat: Seat): Seat[] => g.hand!.players.flatMap((_, s) => (s === seat ? [] : [s]));

/** The first winner deals next. When two win on one discard, its owner deals. A draw changes nothing. */
function nextDealer(dealer: Seat, [first, second]: WinRecord[]): Seat {
  if (!first) return dealer;
  return second && first.from !== null ? first.from : first.seat;
}

function standings(g: GameState): Standing[] {
  const order = g.points.map((_, i) => (g.initialDealer + i) % g.points.length);
  const ranked = order.slice().sort((a, b) => g.points[b]! - g.points[a]! || order.indexOf(a) - order.indexOf(b));
  return ranked.map((seat, i) => ({ seat, rank: i + 1, points: g.points[seat]!, score: g.points[seat]! }));
}

export const kawuxing: Variant = {
  id: 'kawuxing',
  name: 'Xiangyang Kawuxing',
  native: '襄阳卡五星',
  tagline: 'Three players, 84 tiles, and a ready hand you can show',
  description:
    'Two suits and the dragons, with no chows. Once you are ready you can lay your hand open: everything you win or lose is doubled, and a player who throws your tile from a closed hand pays for both. The game is named after its favorite win, a 5 between a 4 and a 6.',
  optionDefs: [
    handsLength(8, [4, 8, 16, 32]),
    startingPoints(100, [75, 100, 200, 500, 1000]),
    stakes,
    money,
    bust,
    {
      key: 'cap', label: 'Limit for each payment', type: 'select', default: 8,
      description: 'Double Luxury Seven Pairs always pays at least ×16.',
      choices: [8, 16, 32].map((value) => ({ value, label: `×${value}` })),
    },
    {
      key: 'fiveStar', label: 'Five Star', type: 'select', default: 4,
      description: 'Winning on a 5 that fills the gap between a 4 and a 6.',
      choices: [2, 4].map((value) => ({ value, label: `×${value}` })),
    },
    {
      key: 'discardMinimum', label: 'A discard needs a ×2 hand', type: 'bool', default: false,
      description: 'A basic hand then wins only by self-draw, unless it has been revealed.',
    },
  ],
  pointsLabel: 'pts',
  presets: [
    { id: 'standard', name: 'Standard', description: 'Any complete hand wins. Payments stop at ×8.', opts: {} },
    { id: 'minimum', name: 'Two to win', description: 'To win on a discard the hand must be worth at least ×2. Revealing it is enough.', opts: { discardMinimum: true } },
    { id: 'big', name: 'Higher limit', description: 'Payments run up to ×16 before the limit stops them.', opts: { cap: 16 } },
  ],
  formats: handFormats({ high: 10, knockout: { startingPoints: 75, stakes: 5 } }),
  matchHands: fixedHands,
  coreRules: (o) => traditionalRules({
    ...matchRules(o), playerCount: 3, excludedKinds: NOT_IN_PLAY, deadWall: 0, chi: false,
    forms: { sevenPairs: true, sevenPairsAllowQuad: true, thirteenOrphans: false },
    multiWin: 'all', furiten: 'temporary', reveal: { minWall: REVEAL_WALL },
  }),
  evaluate(g, ctx) {
    const { opts } = g.config;
    if (ctx.melds.some((m) => m.type === 'chi')) return null;
    return bestReading(ctx, g.rules, (r) => {
      const items = patterns(ctx, r, opts);
      const product = items.reduce((n, i) => n * i.value, 1);
      const cap = items.some((i) => i.key === 'double_luxury') ? Math.max(TOP_CAP, Number(opts.cap)) : Number(opts.cap);
      const paid = Math.min(cap, product);
      const valid = ctx.tsumo || product >= 2 || !opts.discardMinimum;
      // how rare the hand is, not how it was played: showing it does not make it a bigger one
      const shape = ctx.revealed ? product / 2 : product;
      return {
        valid, ...(valid ? {} : { invalidReason: 'Needs a ×2 hand to win on a discard' }),
        items, title: product === 1 ? 'Basic hand' : product > cap ? `×${cap} limit` : `×${paid}`,
        summary: { times: paid, product, cap }, basePoints: paid,
        // two shares for a self-draw, and for a discard into a revealed hand
        value: paid * (ctx.tsumo || ctx.revealed ? 2 : 1),
        grade: shape >= 16 ? 3 : shape >= 8 ? 2 : shape >= 4 ? 1 : 0,
      };
    });
  },
  winTransfers(g, w) {
    const { product = 1, cap = 1 } = w.evaluation.summary;
    const shown = open(g, w.seat);
    /** One player's share: doubled once if either side of the payment lies open. */
    const share = (from: Seat) => Math.min(cap, product * (!shown && open(g, from) ? 2 : 1));
    if (w.tsumo) return others(g, w.seat).map((from) => ({ from, to: w.seat, amount: share(from), reason: 'self-drawn' }));
    const from = w.from!;
    const due: Transfer[] = [{ from, to: w.seat, amount: share(from), reason: 'discard' }];
    // thrown from a closed hand into an open one: pay the other opponent's share as well
    if (shown && !open(g, from)) due.push({ from, to: w.seat, amount: share(from), reason: 'revealed liability' });
    return due;
  },
  kanTransfers(g, to, m) {
    // the second kong in a row pays double, the third four times, and so on
    const run = 2 ** ((g.hand!.kanStreak ?? 1) - 1);
    const [payers, each] = m.type === 'minkan' ? [[m.from!], 2] : [others(g, to), m.type === 'ankan' ? 2 : 1];
    return payers.map((from) => ({ from, to, amount: each * run * (open(g, from) || open(g, to) ? 2 : 1), reason: 'kong' }));
  },
  exhaustiveDraw(g) {
    const shown = g.hand!.players.flatMap((p, seat) => (p.reveal ? [{ seat, seq: p.discards[p.reveal.discardIndex]!.seq }] : []));
    const first = shown.sort((a, b) => a.seq - b.seq)[0]?.seat;
    return {
      transfers: first === undefined ? [] : others(g, first).map((to) => ({ from: first, to, amount: 1, reason: 'first reveal' })),
      notes: first === undefined ? [] : [{ seat: first, text: 'Revealed first, and nobody won' }],
      // a closed hand that was ready stays closed, so there is no list of ready players to give
      tenpai: [], reveal: [], dealerRepeats: true,
    };
  },
  dealerRepeatsAfterWin: (g) => nextDealer(g.dealer, g.hand!.wins) === g.dealer,
  advance(g, r) {
    g.dealer = nextDealer(g.dealer, r.wins);
    g.handNumber++;
    return { over: g.handsPlayed + 1 >= Number(g.config.opts.hands) };
  },
  standings,
  handLabel: (g) => `Hand ${g.handsPlayed + 1}`,
};
