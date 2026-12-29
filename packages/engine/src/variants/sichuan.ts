/**
 * Sichuan "Bloody Battle" (四川血战到底).
 *
 * 108 suit tiles only. Optionally pass three tiles, then every player declares a missing suit
 * (定缺) and may not win while holding any tile of it. Pon and kong only — no chi. Winners leave
 * the table and play continues until three have won or the wall runs out. Kongs pay at once
 * (刮风下雨); at a draw, flower pigs and non-ready players pay the ready ones (查花猪 / 查大叫) and
 * non-ready players refund kong income (退税).
 */
import type { GameState } from '../core/state.ts';
import type { CoreRules, HandResult, Meld, OptionDef, OptionValue, ScoreItem, Seat, Transfer, WinEvaluation, WinRecord } from '../core/types.ts';
import type { DrawHand, DrawSettlement, DrawStatus, Variant, WinContext, WinSettlement } from '../core/variant.ts';
import { waitsOf } from '../hand/waits.ts';
import { countIds, isTerminal, kindOf, suitOf, type TileId } from '../tiles.ts';
import { simpleStandings } from './hk.ts';
import { countAll, isSetLike, item, readings, setHasTerminal, suitProfile, withGroups, type Reading } from './shared.ts';

interface SichuanOpts {
  hands: number;
  cap: number;
  selfDraw: 'base' | 'fan';
  exchangeThree: boolean;
  callTransfer: boolean;
  extraPatterns: boolean;
  startingPoints: number;
}

const o = (g: GameState) => g.config.opts as unknown as SichuanOpts;
const STAKE = 10;
const U = 'fan';

function holdsMissing(tiles: TileId[], melds: Meld[], missing: number | null): boolean {
  if (missing === null) return false;
  const inSuit = (t: TileId) => kindOf(t) < 27 && suitOf(kindOf(t)) === missing;
  return tiles.some(inSuit) || melds.some((m) => m.tiles.some(inSuit));
}

interface Fan {
  items: ScoreItem[];
  fan: number;
  limit: boolean;
  reading: Reading;
}

/** Fan of a completed hand. `situational` controls draw/discard-dependent bonuses (off for 查大叫). */
function fanOf(game: GameState, ctx: WinContext, situational: boolean): Fan | null {
  const rs = readings(ctx, game.rules.forms);
  if (!rs.length) return null;
  const op = o(game);
  const counts = countAll(ctx);
  const prof = suitProfile(counts);
  const gen = counts.filter((n) => n === 4).length;
  const extra = op.extraPatterns !== false;
  let bestRaw = -1;
  let best: Fan | null = null;
  for (const r of rs) {
    const items: ScoreItem[] = [];
    const add = (key: string, name: string, native: string, v: number) => items.push(item(key, name, native, v, U));
    let limit = false;
    if (extra && situational && ctx.tenhou) {
      items.push(item('heavenly', 'Heavenly Hand', '天胡', op.cap, U, true));
      limit = true;
    } else if (extra && situational && ctx.chiihou) {
      items.push(item('earthly', 'Earthly Hand', '地胡', op.cap, U, true));
      limit = true;
    } else {
      if (r.form === 'sevenPairs') add('seven_pairs', 'Seven Pairs', '七对', 2);
      if (r.form === 'standard') {
        const sets = r.sets;
        const allSets = sets.every(isSetLike);
        const is258 = (k: number) => [1, 4, 7].includes(k % 9);
        if (extra && allSets && sets.every((s) => is258(s.kind)) && is258(r.pair)) add('jiang_dui', 'All 2-5-8 Pungs', '将对', 3);
        else if (allSets) add('all_pungs', 'All Pungs', '对对胡', 1);
        if (extra && sets.every(setHasTerminal) && isTerminal(r.pair)) add('outside', 'Terminals in Every Set', '全带幺', 2);
        if (ctx.melds.length === 4) add('golden_hook', 'Golden Hook', '金钩钓', 1);
      }
      if (prof.pure) add('pure_suit', 'Pure One Suit', '清一色', 2);
      if (gen) add('gen', 'Root (four of a kind)', '根', gen);
      if (situational) {
        if (ctx.rinshan) add('kong_bloom', 'Bloom on the Kong', '杠上开花', 1);
        if (ctx.afterKanDiscard) add('kong_cannon', 'Cannon after a Kong', '杠上炮', 1);
        if (ctx.chankan) add('rob_kong', 'Robbing the Kong', '抢杠胡', 1);
        if (ctx.haitei) add('sea_moon', 'Moon from the Seabed', '海底捞月', 1);
        if (ctx.houtei) add('sea_cannon', 'Last Discard', '海底炮', 1);
        if (ctx.tsumo && op.selfDraw === 'fan') add('self_drawn', 'Self-Drawn', '自摸加番', 1);
      }
      if (!items.length) add('basic', 'Basic Win', '平胡', 0);
    }
    const raw = items.reduce((a, b) => a + b.value, 0);
    if (raw > bestRaw) {
      bestRaw = raw;
      best = { items, fan: Math.min(op.cap, raw), limit, reading: r };
    }
  }
  return best;
}

const valueOf = (fan: number) => 2 ** fan * STAKE;

function evaluate(game: GameState, ctx: WinContext): WinEvaluation | null {
  // Standalone scoring can be asked about a hand that could never have arisen in the game.
  if (ctx.melds.some((m) => m.type === 'chi' || m.tiles.some((t) => t >= 108)) || ctx.concealed.some((t) => t >= 108)) return null;
  const f = fanOf(game, ctx, true);
  if (!f) return null;
  const op = o(game);
  const missing = holdsMissing(ctx.concealed, ctx.melds, ctx.missingSuit);
  const allSuits = ctx.missingSuit === null && suitProfile(countAll(ctx)).suits.size === 3;
  const v = valueOf(f.fan);
  const title = f.fan >= op.cap ? 'Capped' : f.fan === 0 ? 'Basic Win' : `${f.fan} Fan`;
  return {
    valid: !missing && !allSuits,
    ...(missing ? { invalidReason: 'Still holding tiles of the missing suit' } : allSuits ? { invalidReason: 'Needs at most two suits' } : {}),
    items: f.items,
    ...withGroups(ctx, f.reading),
    summary: { fan: f.fan },
    title,
    grade: f.limit ? 3 : f.fan >= op.cap ? 2 : f.fan >= 2 ? 1 : 0,
    basePoints: v,
    value: ctx.tsumo ? (v + (op.selfDraw === 'base' ? STAKE : 0)) * (3 - ctx.priorWins) : v,
  };
}

function activeOthers(game: GameState, seat: Seat): Seat[] {
  const h = game.hand!;
  return [0, 1, 2, 3].filter((s) => s !== seat && !h.players[s]!.won);
}

function winTransfers(game: GameState, w: WinSettlement, index: number): Transfer[] {
  const op = o(game);
  const v = w.evaluation.basePoints;
  const t: Transfer[] = [];
  if (w.tsumo) {
    for (const s of activeOthers(game, w.seat)) t.push({ from: s, to: w.seat, amount: v + (op.selfDraw === 'base' ? STAKE : 0), reason: 'self-drawn' });
  } else {
    t.push({ from: w.from!, to: w.seat, amount: v, reason: 'discard' });
    // 呼叫转移: a win on the discard after a kong takes that kong's income
    if (op.callTransfer && index === 0 && w.evaluation.items.some((i) => i.key === 'kong_cannon')) {
      const h = game.hand!;
      const income = h.transfers.filter((x) => x.to === w.from && x.reason === 'kong');
      const lastGroup = Math.max(-1, ...income.map((x) => x.group ?? -1));
      const total = income.filter((x) => x.group === lastGroup).reduce((a, b) => a + b.amount, 0);
      // tagged with the kong's group so a later refund (退税) knows this income has left the kong-maker
      if (total > 0) t.push({ from: w.from!, to: w.seat, amount: total, reason: 'call transfer', group: lastGroup });
    }
  }
  return t;
}

function kanTransfers(game: GameState, seat: Seat, meld: Meld): Transfer[] {
  const others = activeOthers(game, seat);
  const group = game.hand!.kans.length;
  if (meld.type === 'ankan') return others.map((s) => ({ from: s, to: seat, amount: 2 * STAKE, reason: 'kong', group }));
  if (meld.type === 'kakan') return others.map((s) => ({ from: s, to: seat, amount: STAKE, reason: 'kong', group }));
  if (meld.type === 'minkan' && meld.from !== undefined) return [{ from: meld.from, to: seat, amount: 2 * STAKE, reason: 'kong', group }];
  return [];
}

/** Best value a ready hand could score (for 查大叫). */
function drawStatus(game: GameState, seat: Seat, p: DrawHand): DrawStatus {
  if (holdsMissing(p.hand, p.melds, p.missingSuit)) return { ready: false, flowerPig: true };
  const c = countIds(p.hand);
  const held = c.slice();
  for (const m of p.melds) for (const t of m.tiles) held[kindOf(t)]!++;
  let best = 0;
  for (const k of waitsOf(c, game.rules.forms, held)) {
    const tile = k * 4;
    const ctx: WinContext = {
      seat,
      tile,
      tsumo: false,
      from: null,
      concealed: [...p.hand, tile],
      melds: p.melds,
      flowers: [],
      seatWind: 0,
      roundWind: 0,
      isDealer: false,
      riichi: false,
      doubleRiichi: false,
      ippatsu: false,
      rinshan: false,
      flowerReplacement: false,
      chankan: false,
      haitei: false,
      houtei: false,
      afterKanDiscard: false,
      tenhou: false,
      chiihou: false,
      renhou: false,
      doraIndicators: [],
      uraIndicators: [],
      missingSuit: p.missingSuit,
      priorWins: 0,
    };
    const f = fanOf(game, ctx, false);
    if (f) best = Math.max(best, valueOf(f.fan));
  }
  return { ready: best > 0, readyValue: best };
}

function exhaustiveDraw(game: GameState): DrawSettlement {
  const h = game.hand!;
  const op = o(game);
  const active = [0, 1, 2, 3].filter((s) => !h.players[s]!.won);
  const pig = new Set<Seat>();
  const ready = new Map<Seat, number>();
  for (const s of active) {
    const status = drawStatus(game, s, h.players[s]!);
    if (status.flowerPig) pig.add(s);
    if (status.readyValue) ready.set(s, status.readyValue);
  }
  const transfers: Transfer[] = [];
  const notes: DrawSettlement['notes'] = [];
  const capValue = valueOf(op.cap);
  for (const s of pig) {
    notes.push({ seat: s, text: 'Flower pig — still holding the missing suit' });
    for (const x of active) if (!pig.has(x)) transfers.push({ from: s, to: x, amount: capValue, reason: 'flower pig' });
  }
  const notReady = active.filter((s) => !pig.has(s) && !ready.has(s));
  for (const s of notReady) {
    for (const [r, v] of ready) transfers.push({ from: s, to: r, amount: v, reason: 'not ready' });
  }
  // 退税: players who end not ready refund the kong income they still hold. A kong whose income
  // already went to a winner by call transfer (呼叫转移) is not refunded a second time.
  const transferredAway = (s: Seat) =>
    new Set(h.wins.flatMap((w) => w.transfers).filter((t) => t.from === s && t.reason === 'call transfer').map((t) => t.group));
  for (const s of [...notReady, ...pig]) {
    const gone = transferredAway(s);
    const income = h.transfers.filter((t) => t.to === s && t.reason === 'kong' && !gone.has(t.group));
    if (income.length) notes.push({ seat: s, text: 'Refunds kong income' });
    for (const t of income) transfers.push({ from: s, to: t.from as Seat, amount: t.amount, reason: 'kong refund' });
  }
  if (ready.size) for (const s of ready.keys()) notes.push({ seat: s, text: 'Ready' });
  return { transfers, notes, tenpai: [...ready.keys()], reveal: active, dealerRepeats: dealerRepeats(game) };
}

/** The first win sets the deal, even if other players go on to exhaust the wall. */
function nextDealer(dealer: Seat, wins: WinRecord[]): Seat {
  const [first, second] = wins;
  if (!first) return dealer;
  if (second && first.from !== null && first.from === second.from && first.tile === second.tile) return first.from;
  return first.seat;
}

const dealerRepeats = (game: GameState) => nextDealer(game.dealer, game.hand!.wins) === game.dealer;

function advance(game: GameState, result: HandResult): { over: boolean } {
  const op = o(game);
  game.dealer = nextDealer(game.dealer, result.wins);
  game.handNumber++;
  return { over: game.handsPlayed + 1 >= op.hands };
}

const optionDefs: OptionDef[] = [
  { key: 'hands', label: 'Number of hands', type: 'select', default: 8, choices: [4, 8, 16].map((v) => ({ value: v, label: `${v} hands` })) },
  { key: 'cap', label: 'Fan cap', type: 'select', default: 4, choices: [3, 4, 5, 6].map((v) => ({ value: v, label: `${v} fan (×${2 ** v})` })) },
  {
    key: 'selfDraw',
    label: 'Self-draw bonus',
    type: 'select',
    default: 'base',
    choices: [
      { value: 'base', label: '+1 base from each player (自摸加底)' },
      { value: 'fan', label: '+1 fan (自摸加番)' },
    ],
  },
  { key: 'exchangeThree', label: 'Exchange three tiles (换三张)', type: 'bool', default: true },
  {
    key: 'extraPatterns',
    label: 'Extra hand patterns',
    description: 'Score All 2-5-8 Pungs, Terminals in Every Set, Heavenly Hand and Earthly Hand.',
    type: 'bool',
    default: true,
  },
  { key: 'callTransfer', label: 'Kong income transfers on a kong-cannon (呼叫转移)', type: 'bool', default: true },
  { key: 'startingPoints', label: 'Starting points', type: 'select', default: 1000, choices: [500, 1000, 2000].map((v) => ({ value: v, label: v.toLocaleString('en-US') })) },
];

export const sichuan: Variant = {
  id: 'sichuan',
  name: 'Sichuan Bloody Battle',
  native: '四川血战到底',
  tagline: 'Three suits, a missing suit, and play to the last',
  description:
    'Fast and fierce: only the three suits are used and there is no chi. After passing three tiles, each player picks a suit to abandon and must clear it before winning. When someone wins, the rest keep fighting until three have won or the wall is gone. Kongs pay immediately; at a draw, anyone not ready pays those who are.',
  optionDefs,
  pointsLabel: 'pts',
  presets: [
    { id: 'standard', name: 'Standard', description: '8 hands, exchange three, 4-fan cap.', opts: {} },
    { id: 'long', name: 'Long session', description: '16 hands.', opts: { hands: 16 } },
    { id: 'classic', name: 'No exchange', description: 'Missing suit only, no tile passing.', opts: { exchangeThree: false } },
    { id: 'simple', name: 'Three fan', description: 'No exchange or extra hand patterns. Each win is capped at 3 fan.', opts: { cap: 3, exchangeThree: false, extraPatterns: false } },
  ],
  coreRules(opts: Record<string, OptionValue>): CoreRules {
    const op = opts as unknown as SichuanOpts;
    return {
      honors: false,
      bonusTiles: false,
      redFives: false,
      deadWall: 0,
      forms: { sevenPairs: true, thirteenOrphans: false, sevenPairsAllowQuad: true },
      chi: false,
      pon: true,
      kan: true,
      maxKans: 16,
      multiWin: 'all',
      tripleRonAbort: false,
      furiten: 'temporary',
      riichi: false,
      riichiCost: 0,
      kuikae: false,
      abortiveDraws: false,
      dora: false,
      kanDora: false,
      uraDora: false,
      kokushiRobsAnkan: false,
      bloodyBattle: true,
      missingSuit: true,
      exchangeThree: !!op.exchangeThree,
      startingPoints: Number(op.startingPoints),
    };
  },
  evaluate,
  winTransfers,
  drawStatus,
  exhaustiveDraw,
  dealerRepeatsAfterWin: dealerRepeats,
  kanTransfers,
  advance,
  standings: simpleStandings,
  handLabel: (g) => `Hand ${g.handsPlayed + 1}`,
};
