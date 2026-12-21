/**
 * Japanese Riichi Mahjong.
 *
 * Han/fu scoring with the full standard yaku list, dora (indicator, kan, ura, red), limit hands,
 * honba and riichi deposits, liability (pao) for big dragons / big winds, nagashi mangan, abortive
 * draws, tenpai payments, renchan, agari-yame, bust and West-round extension.
 */
import type { GameState } from '../core/state.ts';
import type { CoreRules, HandResult, OptionDef, OptionValue, ScoreItem, Seat, Standing, Transfer, WinEvaluation } from '../core/types.ts';
import type { DrawSettlement, Variant, WinContext, WinSettlement } from '../core/variant.ts';
import { countDora } from '../core/game.ts';
import { waitsOf } from '../hand/waits.ts';
import { countIds, isDragon, isHonor, isRedId, isSimple, isWind, isYaochu, kindOf, type Kind } from '../tiles.ts';
import {
  allTiles,
  ceil100,
  countAll,
  GREEN_KINDS,
  isClosedHand,
  isSetLike,
  item,
  nineGates,
  readings,
  withGroups,
  setHasTerminal,
  setHasYaochu,
  suitProfile,
  type Reading,
  type StandardReading,
} from './shared.ts';

interface RiichiOpts {
  length: 'east' | 'south';
  startingPoints: number;
  returnPoints: number;
  uma: string;
  redFives: boolean;
  kuitan: boolean;
  doubleYakuman: boolean;
  kazoe: boolean;
  kiriage: boolean;
  tobi: boolean;
  agariyame: boolean;
  extension: boolean;
  multiRon: 'double' | 'headBump';
  tripleRonAbort: boolean;
  renhou: 'off' | 'mangan' | 'yakuman';
  doubleWindFu: number;
  nagashi: boolean;
  abortiveDraws: boolean;
}

const o = (g: GameState) => g.config.opts as unknown as RiichiOpts;

const H = 'han';
const Y = '×';

const yakumanItem = (key: string, name: string, native: string, mult: number) => item(key, name, native, mult, Y, true);

interface Scored {
  items: ScoreItem[];
  han: number;
  fu: number;
  fuDetails?: { name: string; value: number }[];
  yakuman: number;
  /** yakuman multiple attributable to a liable player */
  pao: { seat: Seat; mult: number } | null;
  /** A fixed limit scored on its own (Blessing of Man as mangan): `han` is its limit, no fu. */
  fixedLimit?: boolean;
}

const DORA_KEYS = ['dora', 'aka', 'ura'];
const hasYaku = (s: Scored): boolean => s.yakuman > 0 || s.items.some((i) => !DORA_KEYS.includes(i.key));

/**
 * Liability: the player whose discard was called for the set that completed the yakuman. Declared
 * sets count in the order they were made, concealed kans included; liability applies only when that
 * completing set was called (pon / exposed kan, or a pon later added to).
 */
function paoSeat(ctx: WinContext, kinds: (k: Kind) => boolean, need: number): Seat | null {
  const declared = ctx.melds.filter((m) => m.type !== 'chi' && kinds(kindOf(m.tiles[0]!)));
  if (declared.length < need) return null;
  const last = declared[need - 1]!;
  if (last.type === 'ankan' || last.from === undefined) return null;
  return last.from;
}

function scoreYakuman(game: GameState, ctx: WinContext, r: Reading): Scored | null {
  const op = o(game);
  const dbl = op.doubleYakuman ? 2 : 1;
  const items: ScoreItem[] = [];
  const counts = countAll(ctx);
  const prof = suitProfile(counts);
  const closed = isClosedHand(ctx);
  let pao: Scored['pao'] = null;

  if (r.form === 'thirteenOrphans') {
    items.push(r.thirteenWait ? yakumanItem('kokushi13', 'Thirteen Orphans (13-sided)', '国士無双十三面', dbl) : yakumanItem('kokushi', 'Thirteen Orphans', '国士無双', 1));
  }
  if (ctx.tenhou) items.push(yakumanItem('tenhou', 'Blessing of Heaven', '天和', 1));
  if (ctx.chiihou) items.push(yakumanItem('chiihou', 'Blessing of Earth', '地和', 1));
  if (ctx.renhou && op.renhou === 'yakuman') items.push(yakumanItem('renhou', 'Blessing of Man', '人和', 1));
  if (prof.allHonors) items.push(yakumanItem('tsuuiisou', 'All Honors', '字一色', 1));

  if (r.form === 'standard') {
    const sets = r.sets;
    const concealedSets = sets.filter((s) => isSetLike(s) && !s.open).length;
    if (closed && concealedSets === 4) {
      items.push(r.wait === 'tanki' ? yakumanItem('suuankou1', 'Four Concealed Triplets (single wait)', '四暗刻単騎', dbl) : yakumanItem('suuankou', 'Four Concealed Triplets', '四暗刻', 1));
    }
    const dragonSets = sets.filter((s) => isSetLike(s) && isDragon(s.kind)).length;
    if (dragonSets === 3) {
      items.push(yakumanItem('daisangen', 'Big Three Dragons', '大三元', 1));
      const ps = paoSeat(ctx, isDragon, 3);
      if (ps !== null && ps !== ctx.seat) pao = { seat: ps, mult: 1 };
    }
    const windSets = sets.filter((s) => isSetLike(s) && isWind(s.kind)).length;
    if (windSets === 4) {
      items.push(yakumanItem('daisuushii', 'Big Four Winds', '大四喜', dbl));
      const ps = paoSeat(ctx, isWind, 4);
      if (ps !== null && ps !== ctx.seat) pao = { seat: ps, mult: dbl };
    } else if (windSets === 3 && isWind(r.pair)) items.push(yakumanItem('shousuushii', 'Little Four Winds', '小四喜', 1));
    if (prof.allTerminals) items.push(yakumanItem('chinroutou', 'All Terminals', '清老頭', 1));
    if (sets.filter((s) => s.type === 'kan').length === 4) items.push(yakumanItem('suukantsu', 'Four Kans', '四槓子', 1));
  }
  if (counts.every((n, k) => n === 0 || GREEN_KINDS.has(k))) items.push(yakumanItem('ryuuiisou', 'All Green', '緑一色', 1));
  const ng = nineGates(ctx);
  if (ng.yes) items.push(ng.pure ? yakumanItem('chuuren9', 'True Nine Gates', '純正九蓮宝燈', dbl) : yakumanItem('chuuren', 'Nine Gates', '九蓮宝燈', 1));

  if (!items.length) return null;
  const yakuman = items.reduce((a, b) => a + b.value, 0);
  return { items, han: 0, fu: 0, yakuman, pao };
}

function windFuOf(game: GameState, ctx: WinContext, k: Kind): number {
  let fu = 0;
  if (isDragon(k)) fu += 2;
  const seatW = 27 + ctx.seatWind;
  const roundW = 27 + ctx.roundWind;
  if (k === seatW && k === roundW) fu += o(game).doubleWindFu;
  else if (k === seatW || k === roundW) fu += 2;
  return fu;
}

function scoreRegular(game: GameState, ctx: WinContext, r: Reading): Scored {
  const op = o(game);
  const items: ScoreItem[] = [];
  const counts = countAll(ctx);
  const prof = suitProfile(counts);
  const closed = isClosedHand(ctx);
  const add = (key: string, name: string, native: string, han: number) => items.push(item(key, name, native, han, H));

  if (ctx.doubleRiichi) add('double_riichi', 'Double Riichi', 'ダブル立直', 2);
  else if (ctx.riichi) add('riichi', 'Riichi', '立直', 1);
  if (ctx.ippatsu) add('ippatsu', 'Ippatsu', '一発', 1);
  if (closed && ctx.tsumo) add('menzen_tsumo', 'Fully Concealed Self-Draw', '門前清自摸和', 1);
  if (ctx.haitei) add('haitei', 'Under the Sea', '海底摸月', 1);
  if (ctx.houtei) add('houtei', 'Under the River', '河底撈魚', 1);
  if (ctx.rinshan) add('rinshan', 'After a Kan', '嶺上開花', 1);
  if (ctx.chankan) add('chankan', 'Robbing a Kan', '槍槓', 1);
  if (prof.allSimples && (closed || op.kuitan)) add('tanyao', 'All Simples', '断幺九', 1);
  if (prof.pure) add('chinitsu', 'Full Flush', '清一色', closed ? 6 : 5);
  else if (prof.mixed) add('honitsu', 'Half Flush', '混一色', closed ? 3 : 2);
  if (prof.allYaochu) add('honroutou', 'All Terminals and Honors', '混老頭', 2);

  let fu = 0;
  const fuDetails: { name: string; value: number }[] = [];
  const addFu = (name: string, value: number) => {
    fuDetails.push({ name, value });
    fu += value;
  };
  if (r.form === 'sevenPairs') {
    add('chiitoitsu', 'Seven Pairs', '七対子', 2);
    addFu('Seven pairs', 25);
  } else if (r.form === 'standard') {
    const sets = r.sets;
    const runs = sets.filter((s) => s.type === 'run');
    const setLikes = sets.filter(isSetLike);
    const seatW = 27 + ctx.seatWind;
    const roundW = 27 + ctx.roundWind;
    const pairFu = windFuOf(game, ctx, r.pair);

    const pinfu = closed && runs.length === 4 && pairFu === 0 && r.wait === 'ryanmen';
    if (pinfu) add('pinfu', 'Pinfu', '平和', 1);

    if (closed) {
      const runKinds = runs.map((s) => s.kind);
      let pairsOfRuns = 0;
      const seen = new Map<number, number>();
      for (const k of runKinds) seen.set(k, (seen.get(k) ?? 0) + 1);
      for (const n of seen.values()) pairsOfRuns += n >> 1;
      if (pairsOfRuns >= 2) add('ryanpeikou', 'Twice Pure Double Sequence', '二盃口', 3);
      else if (pairsOfRuns === 1) add('iipeikou', 'Pure Double Sequence', '一盃口', 1);
    }

    for (const s of setLikes) {
      if (s.kind === 31) add('yakuhai_haku', 'White Dragon', '役牌 白', 1);
      if (s.kind === 32) add('yakuhai_hatsu', 'Green Dragon', '役牌 發', 1);
      if (s.kind === 33) add('yakuhai_chun', 'Red Dragon', '役牌 中', 1);
      if (s.kind === seatW) add('yakuhai_seat', 'Seat Wind', `役牌 自風`, 1);
      if (s.kind === roundW) add('yakuhai_round', 'Prevalent Wind', `役牌 場風`, 1);
    }

    const runNums = runs.map((s) => ({ suit: Math.floor(s.kind / 9), n: s.kind % 9 }));
    for (let n = 0; n < 7; n++) {
      if ([0, 1, 2].every((suit) => runNums.some((x) => x.suit === suit && x.n === n))) {
        add('sanshoku', 'Mixed Triple Sequence', '三色同順', closed ? 2 : 1);
        break;
      }
    }
    for (let suit = 0; suit < 3; suit++) {
      if ([0, 3, 6].every((n) => runNums.some((x) => x.suit === suit && x.n === n))) {
        add('ittsuu', 'Pure Straight', '一気通貫', closed ? 2 : 1);
        break;
      }
    }
    const allHaveYaochu = sets.every(setHasYaochu) && isYaochu(r.pair);
    if (allHaveYaochu && runs.length > 0) {
      const anyHonor = sets.some((s) => s.type !== 'run' && isHonor(s.kind)) || isHonor(r.pair);
      const allTerm = sets.every(setHasTerminal) && !isHonor(r.pair);
      if (!anyHonor && allTerm) add('junchan', 'Terminals in All Sets', '純全帯幺九', closed ? 3 : 2);
      else add('chanta', 'Half Outside Hand', '混全帯幺九', closed ? 2 : 1);
    }
    if (setLikes.length === 4) add('toitoi', 'All Triplets', '対々和', 2);
    const concealedSets = setLikes.filter((s) => !s.open).length;
    if (concealedSets === 3) add('sanankou', 'Three Concealed Triplets', '三暗刻', 2);
    for (let n = 0; n < 9; n++) {
      if ([0, 1, 2].every((suit) => setLikes.some((s) => s.kind === suit * 9 + n))) {
        add('sanshoku_doukou', 'Triple Triplets', '三色同刻', 2);
        break;
      }
    }
    if (sets.filter((s) => s.type === 'kan').length === 3) add('sankantsu', 'Three Kans', '三槓子', 2);
    if (setLikes.filter((s) => isDragon(s.kind)).length === 2 && isDragon(r.pair)) add('shousangen', 'Little Three Dragons', '小三元', 2);

    // fu
    if (pinfu && ctx.tsumo) addFu('Pinfu self-draw', 20);
    else {
      addFu('Base', 20);
      if (closed && !ctx.tsumo) addFu('Closed discard win', 10);
      if (ctx.tsumo) addFu('Self-draw', 2);
      for (const s of setLikes) {
        let f = 2;
        if (isYaochu(s.kind)) f *= 2;
        if (!s.open) f *= 2;
        if (s.type === 'kan') f *= 4;
        const group = s.type === 'kan' ? 'kan' : 'triplet';
        const tiles = isHonor(s.kind) ? 'honor' : isYaochu(s.kind) ? 'terminal' : 'simple';
        addFu(`${s.open ? 'Open' : 'Concealed'} ${tiles} ${group}`, f);
      }
      if (pairFu) addFu('Value pair', pairFu);
      if (r.wait === 'kanchan') addFu('Inside wait', 2);
      if (r.wait === 'penchan') addFu('Edge wait', 2);
      if (r.wait === 'tanki') addFu('Pair wait', 2);
      if (!closed && fu === 20) addFu('Open hand minimum', 10);
      fu = Math.ceil(fu / 10) * 10;
    }
  }

  const yakuHan = items.reduce((a, b) => a + b.value, 0);
  if (yakuHan > 0) {
    const tiles = allTiles(ctx);
    const dora = countDora(tiles, ctx.doraIndicators);
    if (dora) add('dora', 'Dora', 'ドラ', dora);
    if (op.redFives) {
      const aka = tiles.filter((t) => isRedId(t, true)).length;
      if (aka) add('aka', 'Red Five', '赤ドラ', aka);
    }
    if (ctx.riichi) {
      const ura = countDora(tiles, ctx.uraIndicators);
      if (ura) add('ura', 'Ura Dora', '裏ドラ', ura);
    }
  }
  const han = items.reduce((a, b) => a + b.value, 0);
  return { items, han, fu, fuDetails, yakuman: 0, pao: null };
}

const LIMITS: [number, string][] = [
  [8000, 'Yakuman'],
  [6000, 'Sanbaiman'],
  [4000, 'Baiman'],
  [3000, 'Haneman'],
  [2000, 'Mangan'],
];

function basePoints(op: RiichiOpts, s: Scored): { base: number; title: string } {
  if (s.yakuman) {
    const names = ['', 'Yakuman', 'Double Yakuman', 'Triple Yakuman', 'Quadruple Yakuman', 'Quintuple Yakuman', 'Sextuple Yakuman'];
    return { base: 8000 * s.yakuman, title: names[s.yakuman] ?? `${s.yakuman}× Yakuman` };
  }
  const han = s.han;
  if (han >= 13) return op.kazoe ? { base: 8000, title: 'Counted Yakuman' } : { base: 6000, title: 'Sanbaiman' };
  if (han >= 11) return { base: 6000, title: 'Sanbaiman' };
  if (han >= 8) return { base: 4000, title: 'Baiman' };
  if (han >= 6) return { base: 3000, title: 'Haneman' };
  if (han >= 5) return { base: 2000, title: 'Mangan' };
  let base = s.fu * 2 ** (2 + han);
  if (op.kiriage && ((han === 4 && s.fu === 30) || (han === 3 && s.fu === 60))) base = 2000;
  if (base >= 2000) return { base: 2000, title: 'Mangan' };
  return { base, title: `${han} han ${s.fu} fu` };
}

/** Points paid for a hand, for display: [ron total] or [tsumo from dealer/non-dealer]. */
export function riichiPayments(base: number, dealer: boolean): { ron: number; tsumoDealer: number; tsumoOther: number } {
  if (dealer) return { ron: ceil100(base * 6), tsumoDealer: 0, tsumoOther: ceil100(base * 2) };
  return { ron: ceil100(base * 4), tsumoDealer: ceil100(base * 2), tsumoOther: ceil100(base) };
}

function evaluate(game: GameState, ctx: WinContext): WinEvaluation | null {
  const op = o(game);
  const rs = readings(ctx, game.rules.forms);
  if (!rs.length) return null;
  let best: { s: Scored; base: number; title: string; r: Reading } | null = null;
  for (const r of rs) {
    const s = scoreYakuman(game, ctx, r) ?? scoreRegular(game, ctx, r);
    const { base, title } = basePoints(op, s);
    // On equal payment prefer a true yakuman over a counted (kazoe) one, then more han, then more fu.
    const tie = (a: Scored, b: Scored) => a.yakuman - b.yakuman || a.han - b.han || a.fu - b.fu;
    if (!best || base > best.base || (base === best.base && tie(s, best.s) > 0)) {
      best = { s, base, title, r };
    }
  }
  // Blessing of Man as a mangan is a limit of its own: it does not add to other yaku or dora. The
  // hand scores max(mangan, its value without Blessing of Man); on equal value the regular reading
  // is shown.
  if (ctx.renhou && op.renhou === 'mangan' && (best!.base < 2000 || !hasYaku(best!.s))) {
    const s: Scored = { items: [item('renhou', 'Blessing of Man', '人和', 5, H, true)], han: 5, fu: 0, yakuman: 0, pao: null, fixedLimit: true };
    best = { s, ...basePoints(op, s), r: best!.r };
  }
  const b = best!;
  const valid = hasYaku(b.s);
  const pay = riichiPayments(b.base, ctx.isDealer);
  return {
    valid,
    ...(valid ? {} : { invalidReason: 'No yaku' }),
    items: b.s.items,
    ...withGroups(ctx, b.r),
    ...(b.s.fuDetails ? { fuDetails: b.s.fuDetails } : {}),
    summary: b.s.yakuman ? { yakuman: b.s.yakuman } : b.s.fixedLimit ? { han: b.s.han } : { han: b.s.han, fu: b.s.fu },
    title: b.title,
    // mangan; haneman and baiman; sanbaiman and yakuman
    grade: b.base >= 6000 ? 3 : b.base >= 3000 ? 2 : b.base >= 2000 ? 1 : 0,
    basePoints: b.base,
    value: ctx.tsumo ? (ctx.isDealer ? pay.tsumoOther * 3 : pay.tsumoDealer + pay.tsumoOther * 2) : pay.ron,
    extra: {
      thirteenOrphans: rs.some((r) => r.form === 'thirteenOrphans'),
      ...(b.s.pao ? { paoSeat: b.s.pao.seat, paoMult: b.s.pao.mult } : {}),
    },
  };
}

function winTransfers(game: GameState, w: WinSettlement, index: number): Transfer[] {
  const h = game.hand!;
  const dealer = h.dealer;
  const isDealer = w.seat === dealer;
  const honba = h.honba;
  const ev = w.evaluation;
  const t: Transfer[] = [];
  const paoSeat = ev.extra?.['paoSeat'] as Seat | undefined;
  const paoMult = (ev.extra?.['paoMult'] as number | undefined) ?? 0;
  const paoBase = paoSeat !== undefined ? 8000 * paoMult : 0;
  const restBase = ev.basePoints - paoBase;

  if (w.tsumo) {
    if (restBase > 0) {
      const p = riichiPayments(restBase, isDealer);
      for (let s = 0; s < 4; s++) {
        if (s === w.seat) continue;
        const amt = isDealer ? p.tsumoOther : s === dealer ? p.tsumoDealer : p.tsumoOther;
        t.push({ from: s, to: w.seat, amount: amt, reason: 'tsumo' });
      }
    }
    if (paoBase > 0) t.push({ from: paoSeat!, to: w.seat, amount: riichiPayments(paoBase, isDealer).ron, reason: 'pao' });
    if (honba) {
      if (paoBase > 0 && restBase === 0) t.push({ from: paoSeat!, to: w.seat, amount: 300 * honba, reason: 'honba' });
      else for (let s = 0; s < 4; s++) if (s !== w.seat) t.push({ from: s, to: w.seat, amount: 100 * honba, reason: 'honba' });
    }
  } else {
    const from = w.from!;
    if (restBase > 0) t.push({ from, to: w.seat, amount: riichiPayments(restBase, isDealer).ron, reason: 'ron' });
    if (paoBase > 0) {
      const full = riichiPayments(paoBase, isDealer).ron;
      if (paoSeat === from) t.push({ from, to: w.seat, amount: full, reason: 'ron' });
      else {
        t.push({ from, to: w.seat, amount: full / 2, reason: 'ron' });
        t.push({ from: paoSeat!, to: w.seat, amount: full / 2, reason: 'pao' });
      }
    }
    if (honba) t.push({ from, to: w.seat, amount: 300 * honba, reason: 'honba' });
  }
  if (index === 0 && game.pot > 0) t.push({ from: 'pot', to: w.seat, amount: game.pot, reason: 'riichi sticks' });
  return t.filter((x) => x.amount > 0);
}

function exhaustiveDraw(game: GameState): DrawSettlement {
  const h = game.hand!;
  const op = o(game);
  const tenpai: Seat[] = [];
  for (let s = 0; s < 4; s++) {
    const p = h.players[s]!;
    const c = countIds(p.hand);
    const held = c.slice();
    for (const m of p.melds) for (const t of m.tiles) held[kindOf(t)]!++;
    if (waitsOf(c, game.rules.forms, held).length) tenpai.push(s);
  }
  const transfers: Transfer[] = [];
  const notes: DrawSettlement['notes'] = [];
  const nagashi: Seat[] = [];
  if (op.nagashi) {
    for (let s = 0; s < 4; s++) {
      const p = h.players[s]!;
      if (p.discards.length && p.discards.every((d) => isYaochu(kindOf(d.tile)) && !d.claimed)) nagashi.push(s);
    }
  }
  if (nagashi.length) {
    for (const s of nagashi) {
      notes.push({ seat: s, text: 'Nagashi Mangan' });
      const isDealer = s === h.dealer;
      for (let x = 0; x < 4; x++) {
        if (x === s) continue;
        transfers.push({ from: x, to: s, amount: isDealer || x === h.dealer ? 4000 : 2000, reason: 'nagashi mangan' });
      }
    }
  } else if (tenpai.length > 0 && tenpai.length < 4) {
    const gain = 3000 / tenpai.length;
    const loss = 3000 / (4 - tenpai.length);
    const noten = [0, 1, 2, 3].filter((s) => !tenpai.includes(s));
    // pair each noten player's payment proportionally across tenpai players
    for (const n of noten) for (const t of tenpai) transfers.push({ from: n, to: t, amount: (loss * gain) / 3000, reason: 'noten penalty' });
  }
  return { transfers, notes, tenpai, reveal: tenpai, dealerRepeats: tenpai.includes(h.dealer) };
}

function advance(game: GameState, result: HandResult): { over: boolean } {
  const op = o(game);
  const rounds = op.length === 'east' ? 1 : 2;
  const target = op.returnPoints;
  const wasAllLast = game.roundWind >= rounds - 1 && game.handNumber === 3;
  const wasExtension = game.roundWind >= rounds;
  const dealer = game.dealer;
  const repeats = result.dealerRepeats;
  const hadWin = result.wins.length > 0;

  if (op.tobi && game.points.some((p) => p < 0)) return { over: true };
  if (game.handsPlayed + 1 >= 96) return { over: true };

  if (hadWin) game.honba = repeats ? game.honba + 1 : 0;
  else game.honba += 1;

  // agari-yame / tenpai-yame: the dealer in all-last stops while in first place. Only a dealer win
  // or dealer tenpai at an exhaustive draw qualifies; after an abortive draw the hand is replayed.
  const dealerWon = result.wins.some((w) => w.seat === dealer);
  const dealerTenpai = result.kind === 'exhaustive' && result.tenpai.includes(dealer);
  if ((dealerWon || dealerTenpai) && (wasAllLast || wasExtension) && op.agariyame) {
    const top = Math.max(...game.points);
    const leaders = [0, 1, 2, 3].filter((s) => game.points[s] === top);
    if (leaders[0] === dealer && leaders.length === 1 && top >= target) return { over: true };
  }

  if (!repeats) {
    game.dealer = (dealer + 1) % 4;
    game.handNumber++;
    if (game.handNumber === 4) {
      game.handNumber = 0;
      game.roundWind++;
    }
  }
  if (!repeats && (wasAllLast || wasExtension)) {
    if (game.points.some((p) => p >= target)) return { over: true };
    if (!op.extension) return { over: true };
    if (game.roundWind >= rounds + 1 || game.roundWind >= 4) return { over: true };
  }
  if (wasExtension && game.points.some((p) => p >= target)) return { over: true };
  return { over: false };
}

function rankSeats(game: GameState): Seat[] {
  // ties broken by seat order starting from the initial dealer
  const order = [0, 1, 2, 3].map((i) => (game.initialDealer + i) % 4);
  return order.slice().sort((a, b) => game.points[b]! - game.points[a]! || order.indexOf(a) - order.indexOf(b));
}

function standings(game: GameState): Standing[] {
  const op = o(game);
  // leftover deposits go to first place
  const ranked = rankSeats(game);
  if (game.pot > 0) {
    game.points[ranked[0]!]! += game.pot;
    game.pot = 0;
  }
  const umaTable: Record<string, number[]> = {
    none: [0, 0, 0, 0],
    '5-10': [10, 5, -5, -10],
    '10-20': [20, 10, -10, -20],
    '10-30': [30, 10, -10, -30],
  };
  const uma = umaTable[op.uma] ?? umaTable['10-20']!;
  const oka = ((op.returnPoints - op.startingPoints) * 4) / 1000;
  return ranked.map((seat, rank) => {
    const pts = game.points[seat]!;
    const score = Math.round(((pts - op.returnPoints) / 1000 + uma[rank]! + (rank === 0 ? oka : 0)) * 10) / 10;
    return { seat, rank: rank + 1, points: pts, score };
  });
}

const WINDS = ['East', 'South', 'West', 'North'];

const optionDefs: OptionDef[] = [
  {
    key: 'length',
    label: 'Match length',
    type: 'select',
    default: 'south',
    choices: [
      { value: 'east', label: 'East round only (tonpuusen)' },
      { value: 'south', label: 'East + South (hanchan)' },
    ],
  },
  { key: 'startingPoints', label: 'Starting points', type: 'select', default: 25000, choices: [{ value: 25000, label: '25,000' }, { value: 30000, label: '30,000' }] },
  { key: 'returnPoints', label: 'Target / return points', type: 'select', default: 30000, choices: [{ value: 30000, label: '30,000' }, { value: 25000, label: '25,000' }] },
  {
    key: 'uma',
    label: 'Uma',
    type: 'select',
    default: '10-20',
    choices: [
      { value: 'none', label: 'None' },
      { value: '5-10', label: '+10 / +5 / −5 / −10' },
      { value: '10-20', label: '+20 / +10 / −10 / −20' },
      { value: '10-30', label: '+30 / +10 / −10 / −30' },
    ],
  },
  { key: 'redFives', label: 'Red fives (aka dora)', description: 'One red five in each suit counts as a bonus dora.', type: 'bool', default: true },
  { key: 'kuitan', label: 'Open tanyao (kuitan)', description: 'All Simples counts in open hands.', type: 'bool', default: true },
  { key: 'doubleYakuman', label: 'Double yakuman', description: '13-sided orphans, single-wait four concealed triplets, true nine gates and big four winds count double.', type: 'bool', default: true },
  { key: 'kazoe', label: 'Counted yakuman', description: '13+ han scores as yakuman.', type: 'bool', default: true },
  { key: 'kiriage', label: 'Round up to mangan', description: '4 han 30 fu and 3 han 60 fu pay as mangan.', type: 'bool', default: false },
  { key: 'tobi', label: 'Bust ends the game', type: 'bool', default: true },
  { key: 'agariyame', label: 'Dealer may stop in all-last', description: 'The game ends when the all-last dealer wins or is tenpai while in first place.', type: 'bool', default: true },
  { key: 'extension', label: 'Sudden-death extension', description: 'If nobody reaches the target, play continues into the next wind.', type: 'bool', default: true },
  {
    key: 'multiRon',
    label: 'Multiple ron',
    type: 'select',
    default: 'double',
    choices: [
      { value: 'double', label: 'Double ron allowed' },
      { value: 'headBump', label: 'Head bump (first in turn order wins)' },
    ],
  },
  { key: 'tripleRonAbort', label: 'Triple ron aborts the hand', type: 'bool', default: true },
  {
    key: 'renhou',
    label: 'Blessing of Man',
    type: 'select',
    default: 'off',
    choices: [
      { value: 'off', label: 'Not counted' },
      { value: 'mangan', label: 'Mangan' },
      { value: 'yakuman', label: 'Yakuman' },
    ],
  },
  { key: 'doubleWindFu', label: 'Double-wind pair fu', type: 'select', default: 4, choices: [{ value: 4, label: '4 fu' }, { value: 2, label: '2 fu' }] },
  { key: 'nagashi', label: 'Nagashi mangan', type: 'bool', default: true },
  { key: 'abortiveDraws', label: 'Abortive draws', description: 'Nine terminals, four winds, four riichi, four kans. Triple ron has its own option.', type: 'bool', default: true },
];

export const riichi: Variant = {
  id: 'riichi',
  name: 'Riichi',
  native: '立直麻雀',
  tagline: 'The Japanese game of yaku, dora and riichi',
  description:
    'The modern Japanese game. Every winning hand needs at least one yaku; declare riichi on a closed ready hand for a bonus han and the chance of ura dora. Score in han and fu, with dora, honba and riichi deposits. Careful defence matters: you may not win on a tile you have already discarded (furiten).',
  optionDefs,
  pointsLabel: 'pts',
  presets: [
    { id: 'standard', name: 'Standard (Hanchan)', description: 'East + South, red fives, open tanyao. The online standard.', opts: {} },
    { id: 'quick', name: 'Quick (East only)', description: 'A single East round — about half the length.', opts: { length: 'east' } },
    {
      id: 'classic',
      name: 'Classic',
      description: 'No red fives, no double yakuman, round-up mangan.',
      opts: { redFives: false, doubleYakuman: false, kiriage: true },
    },
  ],
  coreRules(opts: Record<string, OptionValue>): CoreRules {
    const op = opts as unknown as RiichiOpts;
    return {
      honors: true,
      bonusTiles: false,
      redFives: !!op.redFives,
      deadWall: 14,
      forms: { sevenPairs: true, thirteenOrphans: true },
      chi: true,
      pon: true,
      kan: true,
      maxKans: 4,
      multiWin: op.multiRon === 'headBump' ? 'headBump' : 'upToTwo',
      tripleRonAbort: op.multiRon !== 'headBump' && !!op.tripleRonAbort,
      furiten: 'full',
      riichi: true,
      riichiCost: 1000,
      kuikae: true,
      abortiveDraws: !!op.abortiveDraws,
      dora: true,
      kanDora: true,
      uraDora: true,
      kokushiRobsAnkan: true,
      bloodyBattle: false,
      missingSuit: false,
      exchangeThree: false,
      startingPoints: Number(op.startingPoints),
    };
  },
  evaluate,
  winTransfers,
  exhaustiveDraw,
  advance,
  standings,
  handLabel: (g) => `${WINDS[g.roundWind % 4]} ${g.handNumber + 1}`,
};

export { isSimple };
export type { StandardReading };
