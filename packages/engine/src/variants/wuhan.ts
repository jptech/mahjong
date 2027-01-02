/**
 * Wuhan with Red Dragon kongs (紅中賴子槓). A tile turned over each hand makes the next one wild.
 * Red Dragons and wild tiles can be laid down one at a time for a double and a fresh draw, a hand
 * must be opened before it can win, and everyone always pays. Each payment is worked out from the
 * doubles of the two players it is between. Tables differ; the rule book says what this one plays.
 */
import type { Meld, ScoreItem, Transfer, WinEvaluation } from '../core/types.ts';
import type { Variant, WinContext } from '../core/variant.ts';
import { handForms } from '../core/wild.ts';
import { CHUN, countIds, kindOf, type Kind, type TileId } from '../tiles.ts';
import { isSetLike, item, looseReadings, suitProfile, type LooseReading, type Reading } from './shared.ts';
import { bust, fixedHands, handFormats, handsLength, matchRules, money, stakes, startingPoints } from './match.ts';
import { bestReading, rounds, seats, total, traditionalRules } from './traditional.ts';

/** 2, 5 and 8 of each suit: the pair of an ordinary hand, and a big win on their own. */
export const EYES: readonly Kind[] = [1, 4, 7, 10, 13, 16, 19, 22, 25];
const HONORS: readonly Kind[] = [27, 28, 29, 30, 31, 32, 33];

const big = (key: string, name: string, native: string) => item(key, name, native, 10, 'points');
const double = (key: string, name: string, native: string, n: number) => item(key, name, native, n, n === 1 ? 'double' : 'doubles');

/** Doubles a seat has on the table, win or lose. */
export function tableDoubles(melds: readonly Meld[], solo: readonly TileId[]): ScoreItem[] {
  const out: ScoreItem[] = [];
  const add = (key: string, name: string, native: string, n: number) => n && out.push(double(key, name, native, n));
  add('calls', 'Calls', '開口', melds.filter(m => m.type === 'chi' || m.type === 'pon').length);
  add('kongs', 'Kongs', '槓', 2 * melds.filter(m => m.type !== 'chi' && m.type !== 'pon').length);
  add('red_kongs', 'Red Dragon Kongs', '紅中槓', solo.filter(t => kindOf(t) === CHUN).length);
  add('wild_kongs', 'Wild Kongs', '賴子槓', 2 * solo.filter(t => kindOf(t) !== CHUN).length);
  return out;
}

const eyes = (r: Reading | LooseReading, wild: Kind | undefined): boolean =>
  r.form === 'standard' && (EYES.includes(r.pair) || (r.pairWild === 2 && r.pair === wild));

/** Big wins, each worth the base again. The first four may have any pair. */
function bigWins(ctx: WinContext, r: Reading | LooseReading): ScoreItem[] {
  const out: ScoreItem[] = [];
  const natural = countIds([...ctx.concealed.filter(t => kindOf(t) !== ctx.wild), ...ctx.melds.flatMap(m => m.tiles)]);
  if (r.form === 'loose') out.push(r.kinds === EYES ? big('eyes', 'All 2-5-8', '將一色') : big('honors', 'All Honors', '風一色'));
  if (r.form === 'standard') {
    if (r.sets.every(isSetLike)) out.push(big('all_pungs', 'All Pungs', '碰碰胡'));
  }
  if (suitProfile(natural).pure && r.form === 'standard') out.push(big('pure', 'All One Suit', '清一色'));
  if (out.length || eyes(r, ctx.wild)) {
    if (!ctx.tsumo && ctx.melds.length === 4 && ctx.melds.every(m => m.type !== 'ankan')) out.push(big('melded', 'Melded Hand', '全求人'));
    if (ctx.rinshan) out.push(big('bloom', 'After a Kong', '槓上開花'));
    if (ctx.chankan) out.push(big('robbing', 'Robbing a Kong', '搶槓'));
    if (ctx.haitei) out.push(big('last', 'Last Tile', '海底撈'));
  }
  return out;
}

/** Did no wild tile have to be anything but itself? */
function hard(ctx: WinContext, r: Reading | LooseReading): boolean {
  if (r.form === 'loose') return ctx.concealed.every(t => r.kinds.includes(kindOf(t)));
  return r.form === 'standard' && !r.pairWild && !r.sets.some(s => s.wild);
}

interface Basis {
  base: number;
  big: boolean;
}

/** What one player pays, before the cap. */
export function share(b: Basis, doubles: number, x: { tsumo: boolean; discarder: boolean; dealer: boolean }): number {
  const factor = b.big ? (x.tsumo || x.discarder ? 1.5 : 1) : (x.tsumo || x.discarder ? 2 : 1) * (x.dealer ? 2 : 1);
  return b.base * factor * 2 ** doubles;
}

export const wuhan: Variant = {
  ...rounds,
  id: 'wuhan', name: 'Wuhan', native: '武漢麻將',
  tagline: 'A new wild tile every hand, and Red Dragons laid down as kongs',
  description: 'Turn over a tile, and the next one is wild. Call at least once before you win. An ordinary hand needs a pair of 2s, 5s or 8s. Every call and kong doubles what you win, and what you lose.',
  optionDefs: [
    handsLength(8, [4, 8, 16, 32]),
    startingPoints(2000, [1000, 2000, 5000, 10000, 20000]),
    stakes,
    money,
    bust,
    {
      key: 'cap', label: 'Most one player pays', type: 'select', default: 300,
      choices: [{ value: 100, label: '100' }, { value: 300, label: '300' }, { value: 500, label: '500' }],
      description: 'If all three losers reach the limit, each pays a third more.',
    },
  ],
  presets: [
    { id: 'standard', name: 'Standard', description: 'Nobody pays more than 300, or 400 if all three reach the limit.', opts: {} },
    { id: 'gentle', name: 'Lower limit', description: 'The same hands, with payments held to 100.', opts: { cap: 100 } },
  ],
  formats: handFormats({ high: 1, knockout: {} }),
  matchHands: fixedHands,
  coreRules: (o) => traditionalRules({
    ...matchRules(o), deadWall: 10, wild: 'flipped', soloKongs: true, mustOpen: true, furiten: 'temporary',
    forms: { sevenPairs: false, thirteenOrphans: false, loose: [EYES, HONORS] },
  }),
  evaluate(g, ctx) {
    const opened = ctx.melds.some(m => m.type !== 'ankan');
    const wilds = ctx.concealed.filter(t => kindOf(t) === ctx.wild).length;
    const table = tableDoubles(ctx.melds, ctx.flowers);
    return bestReading<LooseReading>(ctx, g.rules, (r): WinEvaluation => {
      const wins = bigWins(ctx, r);
      const invalidReason = !opened ? 'Make a call first'
        : wins.length ? undefined
        : !eyes(r, ctx.wild) ? 'The pair must be 2s, 5s or 8s'
        : wilds > 1 ? 'Only one wild tile in an ordinary hand' : undefined;
      const extra = hard(ctx, r) ? [double('hard', 'No Wild Help', '硬胡', 1)] : [];
      const base = wins.length ? total(wins) : 1;
      const doubles = total(table) + total(extra);
      const n = base * 2 ** doubles;
      return {
        valid: !invalidReason, ...(invalidReason ? { invalidReason } : {}),
        items: [...(wins.length ? wins : [item('small', 'Ordinary Win', '屁胡', 1, 'point')]), ...table, ...extra],
        title: wins.length > 1 ? `Big win ×${wins.length}` : wins.length ? 'Big win' : 'Ordinary win',
        summary: { base, doubles }, basePoints: n,
        // unpayable readings must never hide a payable one
        value: invalidReason ? 0 : Math.min(Number(g.config.opts.cap), n * (wins.length ? 1.5 : 2)) * 3,
        grade: wins.length >= 3 ? 3 : wins.length === 2 || n >= 160 ? 2 : wins.length ? 1 : 0,
        extra: { basis: { base, big: wins.length > 0 } satisfies Basis, doubles },
      };
    }, looseReadings(ctx, handForms(g.rules, ctx.wild, ctx.melds)));
  },
  winTransfers(g, w) {
    const h = g.hand!;
    const { basis, doubles } = w.evaluation.extra as { basis: Basis; doubles: number };
    const cap = Number(g.config.opts.cap);
    const robbed = w.evaluation.items.some(i => i.key === 'robbing');
    const due = seats.filter(s => s !== w.seat).map(seat => {
      const p = h.players[seat]!;
      return {
        seat,
        amount: share(basis, doubles + total(tableDoubles(p.melds, p.flowers)), {
          tsumo: w.tsumo, discarder: seat === w.from, dealer: seat === h.dealer || w.seat === h.dealer,
        }),
      };
    });
    const limit = due.every(d => d.amount >= cap) ? Math.round((cap * 4) / 3) : cap;
    return due.map(({ seat, amount }): Transfer => ({
      from: robbed ? w.from! : seat, to: w.seat, amount: Math.min(limit, amount),
      reason: robbed ? 'robbed kong' : w.tsumo ? 'self-drawn' : seat === w.from ? 'discard' : 'everyone pays',
    }));
  },
  advance(g, r) {
    if (r.wins.length) g.dealer = r.wins[0]!.seat;
    g.honba = r.dealerRepeats ? g.honba + 1 : 0;
    g.handNumber++;
    return { over: g.handsPlayed + 1 >= Number(g.config.opts.hands) };
  },
  handLabel: (g) => `Hand ${g.handsPlayed + 1}`,
};
