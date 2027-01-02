/**
 * What a discard would leave you with: how far from ready, and when ready, which tiles would
 * really win. Legality comes from the engine's scorer (`waitOutlook`), never from tile shapes
 * alone, so a hand that is one tile from complete but has no yaku, too few faan or the wrong
 * pattern is not called ready to win.
 */
import { para, t, tr } from '../i18n/index.ts';
import { anyTileWins, countIds, drawOutlook, formsOf, getVariant, JOKER, kindOf, readyDrawCount, shanten, waitOutlook, type Meld, type PlayerView, type TileId, type TurnOptions } from '@mahjong/engine';
import { seenCounts } from '@mahjong/ai';
import { stakesOf } from './match.ts';
import { worth } from './money.ts';

export interface WaitHint {
  kind: number;
  /** Copies not yet in view. */
  left: number;
  /** Would win on someone's discard. */
  ron: boolean;
  /** Would win if you drew it yourself. */
  tsumo: boolean;
}

/** How a ready hand can win. */
export type WinWays =
  /** every wait wins, drawn or discarded */
  | 'any'
  /** different tiles have different winning conditions */
  | 'some'
  /** only tiles you draw yourself win */
  | 'selfDraw'
  /** only a discard qualifies, as with Chicken Hand in Competition Rules */
  | 'discard'
  /** complete in shape, but no tile would be a legal win */
  | 'none';

export interface DiscardHint {
  /** Exact for zero or one draws to a live legal wait. A lower bound for longer distances. */
  shanten: number;
  /** Every tile that would complete the shape, including unavailable or illegal waits. */
  waits: WaitHint[];
  /** Not one wait or several but any tile at all, thanks to a wild one. */
  anyTile?: boolean;
  /** Unseen copies that can leave a live legal wait after the next draw and discard. */
  improving: number;
  /** A discarded or passed wait currently bars a win by discard. */
  furiten: boolean;
  /** Why a passed tile restricts this hand, including when that restriction expires. */
  passedUntil?: 'draw' | 'discard' | 'hand';
  ways: WinWays;
  /** The scorer's reason when a wait cannot win, e.g. "No yaku". */
  reason?: string;
  /** A closed hand that wins on discards only once riichi is declared. */
  needsRiichi: boolean;
  /** A hand that wins on more discards once it is laid open. */
  needsReveal?: boolean;
  /** The scorer awards Double Riichi for this declaration. */
  doubleRiichi?: boolean;
}

/** How a discard may declare a ready hand: with riichi, or by laying the hand open. */
export interface Declared {
  riichi?: boolean;
  reveal?: boolean;
}

/** The declaration these rules offer, and the discards that may make it. */
export const declaration = (o: TurnOptions): { how: Declared; tiles: TileId[] } =>
  o.reveal ? { how: { reveal: true }, tiles: o.reveal } : { how: { riichi: true }, tiles: o.riichi };

/** What holding `tiles` (the concealed hand after a discard or a call) amounts to. */
export function handHint(view: PlayerView, tiles: readonly TileId[], o: Declared & { melds?: Meld[]; discarding?: TileId; canRiichi?: boolean; canReveal?: boolean } = {}): DiscardHint | null {
  if (view.seat === null) return null;
  const me = view.players[view.seat]!;
  const rules = getVariant(view.variant).coreRules(view.config.opts);
  const melds = o.melds ?? me.melds;
  const card = getVariant(view.variant).card;
  const held = card ? tiles : tiles.filter((t) => t < 136);
  const unseen = seenCounts(view).unseen;
  const outlook = waitOutlook(view, held, {
    melds, ...(o.riichi ? { riichi: true } : {}), ...(o.reveal ? { reveal: true } : {}),
    ...((rules.lastCopy || view.wild) && o.discarding !== undefined ? { proposedDiscards: [kindOf(o.discarding)] } : {}),
  });
  const own = new Set(me.discards.map((d) => kindOf(d.tile)));
  if (o.discarding !== undefined) own.add(kindOf(o.discarding));
  // Temporary restrictions have expired by the next discard. Passing in riichi lasts all hand.
  const currentHand = o.discarding === undefined && o.melds === undefined;
  const passedUntil = view.furitenWhy === 'riichi' ? 'hand' :
    currentHand && view.furitenWhy === 'passed' ? (rules.furiten === 'full' ? 'draw' : 'discard') : undefined;
  const furiten = outlook.length > 0 && ((rules.furiten === 'full' && outlook.some((w) => own.has(w.kind))) || !!passedUntil);
  const waits: WaitHint[] = outlook.map((w) => ({ kind: w.kind, left: unseen[w.kind] ?? 0, ron: !furiten && !!w.ron, tsumo: !!w.tsumo }));
  const winning = waits.filter((w) => w.ron || w.tsumo);
  const ways: WinWays = !winning.length ? 'none'
    : winning.every((w) => !w.ron) ? 'selfDraw'
    : winning.every((w) => !w.tsumo) ? 'discard'
    : waits.every((w) => w.ron && w.tsumo) ? 'any' : 'some';
  const reason = outlook.find((w) => w.reason)?.reason;
  const doubleRiichi = o.riichi && outlook.some((w) => w.ron?.items.some((item) => item.key === 'double_riichi'));
  // would declaring riichi let a discard win where it cannot now?
  const closed = melds.every((m) => m.type === 'ankan');
  let needsRiichi = false;
  if (o.canRiichi && rules.riichi && closed && !me.riichi && !o.riichi && !furiten && waits.some((w) => !w.ron)) {
    needsRiichi = waitOutlook(view, held, { melds, riichi: true }).every((w) => !!w.ron);
  }
  // the same question for a hand that could be laid open
  const needsReveal = !!o.canReveal && !o.reveal && !furiten && waits.some((w) => !w.ron) &&
    waitOutlook(view, held, { melds, reveal: true }).every((w) => !!w.ron);
  const ready = winning.some((w) => w.left > 0);
  const improving = !ready && !o.riichi && !o.reveal && o.discarding !== undefined
    ? readyDrawCount(view, held, unseen, { melds, discarding: o.discarding })
    : 0;
  const distance = ready ? 0 : improving ? 1 : Math.max(2, card?.progress(held, melds) ?? shanten(countIds(held), melds.length, formsOf(view, melds)));
  const anyTile = ready && ways !== 'none' && !!view.wild && anyTileWins(countIds(held), melds.length, formsOf(view, melds));
  return { shanten: distance, waits, improving, furiten, ways, needsRiichi, ...(needsReveal ? { needsReveal } : {}), ...(anyTile ? { anyTile } : {}), ...(doubleRiichi ? { doubleRiichi } : {}), ...(passedUntil ? { passedUntil } : {}), ...(reason && ways !== 'any' ? { reason } : {}) };
}

/** A view never changes once made, so what each discard leaves is worked out once per view. */
const memo = new WeakMap<PlayerView, Map<string, DiscardHint | null>>();

/** The final discard can still be claimed, but cannot lead to another draw. */
export function finalDiscardNote(view: PlayerView, tile: TileId): string | null {
  if (view.options?.kind !== 'turn' || !view.options.discard.includes(tile)) return null;
  if (view.fourKansAbort) return t('Several players made four kans. If nobody wins on this discard, the hand restarts.');
  if (view.wall.remaining) return null;
  const draw = drawOutlook(view, tile);
  if (draw?.nagashi) return t('At an exhaustive draw, this discard earns Nagashi Mangan.');
  if (draw?.flowerPig) return t('You still hold your missing suit and face the flower pig penalty at a draw.');
  if (draw?.readyValue) return t('At a draw, your ready hand is worth {sum} per payer.', { sum: worth(view, draw.readyValue * stakesOf(view)) });
  if (draw) return draw.ready ? t('Your hand counts as ready at a draw.') : t('Your hand won’t count as ready at a draw.');
  if (kindOf(tile) === JOKER) return t('Nobody can claim a joker. This ends the hand in a draw.');
  if (getVariant(view.variant).coreRules(view.config.opts).noDiscardWins) return t('The wall is empty. Nobody can win on a discard, so the hand ends in a draw.');
  return t('The wall is empty. If nobody wins on this discard, the hand ends in a draw.');
}

const discards = (opts: TurnOptions, o: Declared): TileId[] => (o.riichi ? opts.riichi : o.reveal ? opts.reveal ?? [] : opts.discard);

/** What discarding `tile` leaves you with. */
export function discardHint(view: PlayerView, tile: TileId, o: Declared = {}): DiscardHint | null {
  if (view.seat === null || !view.wall.remaining || view.fourKansAbort) return null;
  const opts = view.options;
  if (opts?.kind !== 'turn' || !discards(opts, o).includes(tile)) return null;
  const ids = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
  if (!ids.includes(tile)) return null;
  let byTile = memo.get(view);
  if (!byTile) memo.set(view, (byTile = new Map()));
  const key = `${tile}${o.riichi ? 'r' : o.reveal ? 'o' : ''}`;
  if (byTile.has(key)) return byTile.get(key) ?? null;
  // riichi can be suggested only where the engine offers it with this very tile
  const canRiichi = opts.riichi.includes(tile);
  const canReveal = opts.reveal?.includes(tile);
  const hint = handHint(view, ids.filter((t) => t !== tile), { discarding: tile, canRiichi, canReveal, ...o });
  byTile.set(key, hint);
  return hint;
}

/**
 * The caption under a wait. Counts are of copies not yet seen on the table: some may be in other
 * players' hands, so "unseen", never "left in the wall".
 */
export function waitLabel(h: DiscardHint, w: WaitHint): string {
  if (!w.ron && !w.tsumo) return t('no win');
  const count = w.left;
  if (!count) return t('{count} unseen', { count });
  if (w.kind === 34) return t('{count} unseen · any flower', { count });
  if (!w.tsumo) return t('{count} unseen · discard', { count });
  if (h.ways === 'some' && !w.ron) return t('{count} unseen · draw', { count });
  return t('{count} unseen', { count });
}

/** Exact one-draw distance or a lower bound for a longer route to a legal wait. */
export const distanceWords = (shanten: number): string => (shanten === 1 ? t('one draw from ready') : t('at least {count} draws from ready', { count: shanten }));

/** Shared by the coach and tile tip once the unseen draws have been checked. */
export function readyDrawWords(copies: number): string {
  return t('{n} unseen tile could get you ready with one draw and discard.|{n} unseen tiles could get you ready with one draw and discard.', { n: copies });
}

/** Unseen copies of the waits that would really win. */
export const winningLeft = (h: DiscardHint): number => h.waits.reduce((a, w) => a + (w.ron || w.tsumo ? w.left : 0), 0);

/** The best any legal discard could leave, to set one discard beside the others. */
export interface DiscardField {
  /** The nearest to ready any discard leaves. */
  shanten: number;
  /** The most improving tiles any discard at that distance keeps (0 when a discard is ready). */
  improving: number;
  /** The most unseen winning tiles any discard leaves, or null when none leaves the hand ready to win. */
  winning: number | null;
  /** How many different discards would leave the hand ready to win. */
  readyChoices: number;
}

/** Looks at every tile the engine would let you discard now (or to declare with, when declaring). */
export function discardField(view: PlayerView, o: Declared = {}): DiscardField | null {
  const opts = view.options;
  if (opts?.kind !== 'turn') return null;
  const tiles = discards(opts, o);
  let field: DiscardField | null = null;
  const seenKinds = new Set<number>();
  for (const t of tiles) {
    // copies of a kind leave the same hand (a red five differs only in what it scores)
    if (seenKinds.has(kindOf(t))) continue;
    seenKinds.add(kindOf(t));
    const h = discardHint(view, t, o);
    if (!h) continue;
    const ready = h.shanten === 0;
    if (!field) field = { shanten: h.shanten, improving: h.improving, winning: ready ? winningLeft(h) : null, readyChoices: ready ? 1 : 0 };
    else {
      if (ready) field.readyChoices++;
      if (h.shanten < field.shanten) {
        field.shanten = h.shanten;
        field.improving = h.improving;
      } else if (h.shanten === field.shanten) field.improving = Math.max(field.improving, h.improving);
      if (ready) field.winning = Math.max(field.winning ?? 0, winningLeft(h));
    }
  }
  return field;
}

/** The scorer's reason, set inside a sentence: "No yaku" → "no yaku". */
function lower(reason: string | undefined): string {
  const words = tr(reason ?? 'Not a legal win');
  return words.charAt(0).toLowerCase() + words.slice(1);
}

/**
 * One plain sentence on how a ready hand can and cannot win, or null when every wait simply wins.
 * Shared by the tile tip and the coach so they never disagree.
 */
export function waysNote(h: DiscardHint): string | null {
  if (!h.waits.length) return null;
  if (h.waits.length && h.ways !== 'none' && winningLeft(h) === 0) return t('Every winning copy is already in view.');
  if (h.furiten && h.passedUntil === 'draw') return t('You passed a tile that completes your hand. You cannot win on a discard until your next draw or call.');
  if (h.furiten && h.passedUntil === 'discard') return t('You passed a winning tile. You cannot win on a discard until you discard again.');
  if (h.furiten && h.passedUntil === 'hand') return t('You passed a winning tile after declaring riichi. Only a self-draw wins for the rest of this hand.');
  if (h.furiten) {
    return h.ways === 'none'
      ? t('Furiten: one of these is among your own discards, so no discard can win.')
      : t('Furiten: one of these is among your own discards, so you can win only by drawing the tile yourself.');
  }
  if (h.waits.some(w => w.kind === JOKER && w.tsumo)) {
    return t('You can draw a joker or trade for one. A discarded joker cannot be claimed.');
  }
  switch (h.ways) {
    case 'any':
      return null;
    case 'discard':
      return t('You need another player’s discard. An ordinary self-draw falls short.');
    case 'some':
      if (h.waits.some((w) => w.ron && !w.tsumo)) return t('Tiles marked “discard” win only on another player’s discard.');
      return h.waits.every((w) => w.tsumo)
        ? t('Some tiles win only on a self-draw ({reason}).', { reason: lower(h.reason) })
        : t('Some tiles complete the shape without winning ({reason}).', { reason: lower(h.reason) });
    case 'selfDraw':
      if (h.reason === 'Self-draw or rob a kong') return t('Draw the tile yourself or rob an added kong. Ordinary discards cannot win.');
      if (h.needsReveal) return t('This hand is too small to win on a discard. Draw the tile yourself, or reveal the hand and a discard wins too.');
      if (h.reason === 'Self-draw only') return t('You must draw the winning tile yourself at this table.');
      return para(
        t('A discard would not win ({reason}): only a tile you draw yourself does.', { reason: lower(h.reason) }),
        h.needsRiichi && t('Declare riichi and a discard wins too.'),
      );
    case 'none':
      return t('None of these would be a legal win yet ({reason}).', { reason: lower(h.reason) });
  }
}

/**
 * The hand as it stands between turns (without a tile just drawn): what it waits on
 * and whether those tiles can win. Null when it is not one tile from complete.
 */
export function handStatus(view: PlayerView): { hint: DiscardHint; note: string | null } | null {
  if (!view.wall.remaining || view.fourKansAbort) return null;
  if (view.seat === null || (view.phase !== 'turn' && view.phase !== 'claim')) return null;
  if (view.players[view.seat]!.won) return null;
  // The winning tile is already in view. The action bar explains this win, including any
  // situational exception such as the last tile of the wall or a replacement draw.
  const o = view.options;
  if ((o?.kind === 'turn' && o.tsumo) || (o?.kind === 'claim' && o.ron)) return null;
  // straight after a call the hand holds its discard too, with no drawn tile to set apart
  if (getVariant(view.variant).card) {
    if (view.hand.length + view.players[view.seat]!.melds.flatMap((m) => m.tiles).length !== 13) return null;
  } else if (view.hand.filter((t) => t < 136).length % 3 !== 1) return null;
  // Throwing back the draw can expose the third copy for Last Tile. Use the same
  // projection as the tip, including the proposed discard.
  const hint = view.drawn !== null && o?.kind === 'turn' && getVariant(view.variant).coreRules(view.config.opts).lastCopy
    ? discardHint(view, view.drawn) : handHint(view, view.hand);
  if (!hint || !hint.waits.length) return null;
  return { hint, note: waysNote(hint) };
}
