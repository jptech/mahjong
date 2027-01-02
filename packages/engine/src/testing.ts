/**
 * Helpers for scoring hands from compact notation — used by tests, tools and the rules guide.
 *
 *   scoreHand({ hand: '123m456p789s1122z', win: '2z', tsumo: true, seatWind: 0 })
 *
 * `hand` is the concealed part *without* the winning tile; `melds` use "type:tiles", e.g.
 * "chi:234m", "pon:555z", "minkan:9999s", "ankan:1111p", "kakan:7777m".
 */
import { Game } from './core/game.ts';
import type { Meld, OptionValue, VariantId, WinEvaluation } from './core/types.ts';
import type { WinContext } from './core/variant.ts';
import { soloKongKinds } from './core/wild.ts';
import { getVariant } from './variants/index.ts';
import { isBonusId, isJoker, kindOf, NORTH, parseTiles, type Suit, type TileId } from './tiles.ts';

export interface HandSpec {
  variant?: VariantId;
  opts?: Record<string, OptionValue>;
  hand: string;
  win: string;
  melds?: string[];
  tsumo?: boolean;
  seat?: number;
  seatWind?: number;
  roundWind?: number;
  riichi?: boolean;
  doubleRiichi?: boolean;
  ippatsu?: boolean;
  /** The winner's hand was laid open. */
  reveal?: boolean;
  rinshan?: boolean;
  flowerReplacement?: boolean;
  chankan?: boolean;
  haitei?: boolean;
  houtei?: boolean;
  lastCopy?: boolean;
  afterKanDiscard?: boolean;
  tenhou?: boolean;
  chiihou?: boolean;
  renhou?: boolean;
  /** A non-dealer wins on East's initial discard before any call or kong. */
  openingDiscard?: boolean;
  dora?: string;
  ura?: string;
  flowers?: string;
  kita?: string;
  missingSuit?: Suit | null;
  /** The wild tile, where one is turned over each hand. */
  wild?: string;
  /** Red Dragons and wild tiles laid down as kongs of their own. */
  solo?: string;
  kongRow?: number;
  wildsThrown?: number;
}

const fail = (why: string): never => {
  throw new Error(why);
};

export function parseMelds(specs: string[], seat: number, used: Set<TileId>, players = 4): Meld[] {
  return specs.map((spec) => {
    const [type, tiles, extra] = spec.split(':');
    if (!tiles || extra !== undefined || (type !== 'chi' && type !== 'pon' && type !== 'ankan' && type !== 'minkan' && type !== 'kakan' && type !== 'expose')) {
      throw new Error(`bad meld: ${spec}`);
    }
    const ids = parseTiles(tiles, used);
    if (type === 'expose') {
      const natural = ids.filter(id => !isJoker(id));
      const called = natural[0];
      if (ids.length < 3 || ids.length > 6 || called === undefined ||
          natural.some(id => isBonusId(called) ? !isBonusId(id) : kindOf(id) !== kindOf(called))) throw new Error(`bad exposure: ${spec}`);
      return { type, tiles: ids, from: (seat + 1) % players, called };
    }
    const kinds = ids.map(kindOf).sort((a, b) => a - b);
    const k = kinds[0]!;
    const valid = type === 'chi'
      ? k < 27 && k % 9 <= 6 && kinds.length === 3 && kinds[1] === k + 1 && kinds[2] === k + 2
      : k < 34 && kinds.length === (type === 'pon' ? 3 : 4) && kinds.every((x) => x === k);
    if (!valid) throw new Error(`bad meld: ${spec}`);
    if (type === 'ankan') return { type, tiles: ids };
    const from = type === 'chi' ? (seat + players - 1) % players : (seat + 2) % players;
    const meld: Meld = { type, tiles: ids, called: ids[0]!, from };
    if (type === 'kakan') meld.added = ids[3]!;
    return meld;
  });
}

export function buildContext(spec: HandSpec): WinContext {
  const used = new Set<TileId>();
  const rules = getVariant(spec.variant ?? 'riichi').coreRules(spec.opts ?? {});
  const players = rules.playerCount ?? 4;
  const seat = spec.seat ?? 0;
  const concealed = parseTiles(spec.hand, used);
  const winning = parseTiles(spec.win, used);
  if (winning.length !== 1 || (!rules.cardHand && winning[0]! >= 136)) throw new Error('expected a single winning tile');
  const win = winning[0]!;
  const melds = parseMelds(spec.melds ?? [], seat, used, players);
  const flowers = parseTiles(spec.kita ?? spec.solo ?? spec.flowers ?? '', used);
  const wild = rules.wild === 'flipped' ? kindOf(parseTiles(spec.wild ?? '', new Set())[0] ?? fail('which tile is wild?')) : rules.wild;
  if (spec.solo && flowers.some(t => !soloKongKinds(rules, wild).includes(kindOf(t)))) throw new Error('only Red Dragons and wild tiles are laid down alone');
  if (spec.kita && (!rules.kita || spec.flowers || flowers.some(t => kindOf(t) !== NORTH))) throw new Error('only North can be extracted');
  if ((!rules.cardHand && concealed.some(t => t >= 136)) || (!spec.kita && !spec.solo && !flowers.every(isBonusId))) throw new Error('keep flowers and seasons separate');
  const seatWind = spec.seatWind ?? (spec.openingDiscard ? 1 : 0);
  const tsumo = !!spec.tsumo;
  if (spec.openingDiscard && (tsumo || seatWind === 0 || spec.chankan)) {
    throw new Error('an opening discard win requires a non-dealer claiming East’s discard');
  }
  return {
    seat,
    tile: win,
    tsumo,
    from: tsumo ? null : spec.openingDiscard ? (seat + players - seatWind) % players : (seat + 2) % players,
    concealed: [...concealed, win],
    melds,
    flowers,
    seatWind,
    roundWind: spec.roundWind ?? 0,
    isDealer: seatWind === 0,
    riichi: !!(spec.riichi || spec.doubleRiichi),
    doubleRiichi: !!spec.doubleRiichi,
    ippatsu: !!spec.ippatsu,
    ...(spec.reveal ? { revealed: true } : {}),
    rinshan: !!spec.rinshan,
    flowerReplacement: !!spec.flowerReplacement,
    chankan: !!spec.chankan,
    haitei: !!spec.haitei,
    houtei: !!spec.houtei,
    lastCopy: !!spec.lastCopy,
    afterKanDiscard: !!spec.afterKanDiscard,
    tenhou: !!spec.tenhou,
    chiihou: !!spec.chiihou,
    renhou: !!spec.renhou || !!spec.openingDiscard,
    openingDiscard: !!spec.openingDiscard,
    doraIndicators: spec.dora ? parseTiles(spec.dora, new Set()) : [],
    uraIndicators: spec.ura ? parseTiles(spec.ura, new Set()) : [],
    missingSuit: spec.missingSuit ?? null,
    priorWins: 0,
    ...(wild === undefined ? {} : { wild, kongRow: spec.kongRow ?? Number(!!spec.rinshan), wildsThrown: spec.wildsThrown ?? 0 }),
  };
}

/** Score a hand under a variant (default riichi). Returns null if the tiles are not a complete hand. */
export function scoreHand(spec: HandSpec): WinEvaluation | null {
  const variantId = spec.variant ?? 'riichi';
  const game = Game.create({ variant: variantId, opts: spec.opts ?? {} }, 'scoring');
  game.start();
  const ctx = buildContext(spec);
  if (!game.rules.bonusTiles && ctx.flowers.length && !spec.kita && !spec.solo) return null;
  if (ctx.melds.some(m => (m.type === 'expose') !== !!game.rules.cardHand)) return null;
  if (game.rules.excludedKinds && [...ctx.concealed, ...ctx.doraIndicators, ...ctx.uraIndicators, ...ctx.melds.flatMap(m => m.tiles)].some(t => game.rules.excludedKinds!.includes(kindOf(t)))) return null;
  if (!game.rules.chi && ctx.melds.some((m) => m.type === 'chi')) return null;
  if (!game.rules.honors && [...ctx.concealed, ...ctx.melds.flatMap((m) => m.tiles)].some((t) => t >= 108)) return null;
  return getVariant(variantId).evaluate(game.state, ctx);
}
