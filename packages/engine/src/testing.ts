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
import { getVariant } from './variants/index.ts';
import { parseTiles, type Suit, type TileId } from './tiles.ts';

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
  rinshan?: boolean;
  flowerReplacement?: boolean;
  chankan?: boolean;
  haitei?: boolean;
  houtei?: boolean;
  afterKanDiscard?: boolean;
  tenhou?: boolean;
  chiihou?: boolean;
  renhou?: boolean;
  dora?: string;
  ura?: string;
  flowers?: string;
  missingSuit?: Suit | null;
}

export function parseMelds(specs: string[], seat: number, used: Set<TileId>): Meld[] {
  return specs.map((spec) => {
    const [type, tiles] = spec.split(':') as [Meld['type'], string];
    const ids = parseTiles(tiles, used);
    if (type === 'ankan') return { type, tiles: ids };
    const from = type === 'chi' ? (seat + 3) % 4 : (seat + 2) % 4;
    const meld: Meld = { type, tiles: ids, called: ids[0]!, from };
    if (type === 'kakan') meld.added = ids[3]!;
    return meld;
  });
}

export function buildContext(spec: HandSpec): WinContext {
  const used = new Set<TileId>();
  const seat = spec.seat ?? 0;
  const concealed = parseTiles(spec.hand, used);
  const win = parseTiles(spec.win, used)[0]!;
  const melds = parseMelds(spec.melds ?? [], seat, used);
  const flowers = spec.flowers ? parseTiles(spec.flowers, used) : [];
  const seatWind = spec.seatWind ?? 0;
  const tsumo = !!spec.tsumo;
  return {
    seat,
    tile: win,
    tsumo,
    from: tsumo ? null : (seat + 2) % 4,
    concealed: [...concealed, win],
    melds,
    flowers,
    seatWind,
    roundWind: spec.roundWind ?? 0,
    isDealer: seatWind === 0,
    riichi: !!(spec.riichi || spec.doubleRiichi),
    doubleRiichi: !!spec.doubleRiichi,
    ippatsu: !!spec.ippatsu,
    rinshan: !!spec.rinshan,
    flowerReplacement: !!spec.flowerReplacement,
    chankan: !!spec.chankan,
    haitei: !!spec.haitei,
    houtei: !!spec.houtei,
    afterKanDiscard: !!spec.afterKanDiscard,
    tenhou: !!spec.tenhou,
    chiihou: !!spec.chiihou,
    renhou: !!spec.renhou,
    doraIndicators: spec.dora ? parseTiles(spec.dora, new Set()) : [],
    uraIndicators: spec.ura ? parseTiles(spec.ura, new Set()) : [],
    missingSuit: spec.missingSuit ?? null,
    priorWins: 0,
  };
}

/** Score a hand under a variant (default riichi). Returns null if the tiles are not a complete hand. */
export function scoreHand(spec: HandSpec): WinEvaluation | null {
  const variantId = spec.variant ?? 'riichi';
  const game = Game.create({ variant: variantId, opts: spec.opts ?? {} }, 'scoring');
  game.start();
  const ctx = buildContext(spec);
  return getVariant(variantId).evaluate(game.state, ctx);
}
