/**
 * What a discard would leave you with: how far from ready, and when ready, which tiles would
 * really win. Legality comes from the engine's scorer (`waitOutlook`), never from tile shapes
 * alone, so a hand that is one tile from complete but has no yaku, too few faan or the wrong
 * pattern is not called ready to win.
 */
import { countIds, getVariant, kindOf, readyDrawCount, shanten, waitOutlook, type Meld, type PlayerView, type TileId } from '@mahjong/engine';
import { seenCounts } from '@mahjong/ai';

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
  /** some waits win and some do not */
  | 'some'
  /** only tiles you draw yourself win */
  | 'selfDraw'
  /** complete in shape, but no tile would be a legal win */
  | 'none';

export interface DiscardHint {
  /** Exact for zero or one draws to a live legal wait. A lower bound for longer distances. */
  shanten: number;
  /** Every tile that would complete the shape, including unavailable or illegal waits. */
  waits: WaitHint[];
  /** Unseen copies that can leave a live legal wait after the next draw and discard. */
  improving: number;
  /** One of the waits is among your own discards, so no discard can win (Riichi rules). */
  furiten: boolean;
  ways: WinWays;
  /** The scorer's reason when a wait cannot win, e.g. "No yaku". */
  reason?: string;
  /** A closed hand that wins on discards only once riichi is declared. */
  needsRiichi: boolean;
}

/** What holding `tiles` (the concealed hand after a discard or a call) amounts to. */
export function handHint(view: PlayerView, tiles: readonly TileId[], o: { melds?: Meld[]; discarding?: TileId; riichi?: boolean; canRiichi?: boolean } = {}): DiscardHint | null {
  if (view.seat === null) return null;
  const me = view.players[view.seat]!;
  const rules = getVariant(view.variant).coreRules(view.config.opts);
  const melds = o.melds ?? me.melds;
  const held = tiles.filter((t) => t < 136);
  const unseen = seenCounts(view).unseen;
  const outlook = waitOutlook(view, held, { melds, ...(o.riichi ? { riichi: true } : {}) });
  const own = new Set(me.discards.map((d) => kindOf(d.tile)));
  if (o.discarding !== undefined) own.add(kindOf(o.discarding));
  // A passed win holds only until the next discard, so it matters for the hand as it stands but
  // not for what a discard would leave; one passed after riichi lasts the whole hand.
  const held13 = o.discarding === undefined && o.melds === undefined;
  const furiten = outlook.length > 0 && ((rules.furiten === 'full' && outlook.some((w) => own.has(w.kind))) || view.furitenWhy === 'riichi' || (held13 && view.furiten));
  const waits: WaitHint[] = outlook.map((w) => ({ kind: w.kind, left: unseen[w.kind] ?? 0, ron: !furiten && !!w.ron, tsumo: !!w.tsumo }));
  const winning = waits.filter((w) => w.ron || w.tsumo);
  const ways: WinWays = !winning.length ? 'none' : winning.every((w) => !w.ron) ? 'selfDraw' : waits.every((w) => w.ron && w.tsumo) ? 'any' : 'some';
  const reason = outlook.find((w) => w.reason)?.reason;
  // would declaring riichi let a discard win where it cannot now?
  const closed = melds.every((m) => m.type === 'ankan');
  let needsRiichi = false;
  if (o.canRiichi && rules.riichi && closed && !me.riichi && !o.riichi && !furiten && waits.some((w) => !w.ron)) {
    needsRiichi = waitOutlook(view, held, { melds, riichi: true }).every((w) => !!w.ron);
  }
  const ready = winning.some((w) => w.left > 0);
  const improving = !ready && !o.riichi && o.discarding !== undefined
    ? readyDrawCount(view, held, unseen, { melds, discarding: o.discarding })
    : 0;
  const distance = ready ? 0 : improving ? 1 : Math.max(2, shanten(countIds(held), melds.length, rules.forms));
  return { shanten: distance, waits, improving, furiten, ways, needsRiichi, ...(reason && ways !== 'any' ? { reason } : {}) };
}

/** A view never changes once made, so what each discard leaves is worked out once per view. */
const memo = new WeakMap<PlayerView, Map<string, DiscardHint | null>>();

/** What discarding `tile` leaves you with. */
export function discardHint(view: PlayerView, tile: TileId, o: { riichi?: boolean } = {}): DiscardHint | null {
  if (view.seat === null || tile >= 136) return null;
  const ids = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
  if (!ids.includes(tile)) return null;
  let byTile = memo.get(view);
  if (!byTile) memo.set(view, (byTile = new Map()));
  const key = `${tile}${o.riichi ? 'r' : ''}`;
  if (byTile.has(key)) return byTile.get(key) ?? null;
  // riichi can be suggested only where the engine offers it with this very tile
  const opts = view.options;
  const canRiichi = opts?.kind === 'turn' && opts.riichi.includes(tile);
  const hint = handHint(view, ids.filter((t) => t !== tile), { discarding: tile, canRiichi, ...(o.riichi ? { riichi: true } : {}) });
  byTile.set(key, hint);
  return hint;
}

/**
 * The caption under a wait. Counts are of copies not yet seen on the table: some may be in other
 * players' hands, so "unseen", never "left in the wall".
 */
export function waitLabel(h: DiscardHint, w: WaitHint): string {
  if (!w.ron && !w.tsumo) return 'no win';
  if (w.left === 0) return 'none left';
  if (h.ways === 'some' && !w.ron) return 'self-draw';
  return `${w.left} unseen`;
}

/** Exact one-draw distance or a lower bound for a longer route to a legal wait. */
export const distanceWords = (shanten: number): string => (shanten === 1 ? 'one draw from ready' : `at least ${shanten} draws from ready`);

/** Shared by the coach and tile tip once the unseen draws have been checked. */
export function readyDrawWords(copies: number): string {
  return `${copies === 1 ? '1 unseen tile' : `${copies} unseen tiles`} could get you ready with one draw and discard`;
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

/** Looks at every tile the engine would let you discard now (the riichi discards, when declaring). */
export function discardField(view: PlayerView, o: { riichi?: boolean } = {}): DiscardField | null {
  const opts = view.options;
  if (opts?.kind !== 'turn') return null;
  const tiles = o.riichi ? opts.riichi : opts.discard;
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
const lower = (reason: string | undefined) => (reason ? reason.charAt(0).toLowerCase() + reason.slice(1) : 'not a legal win');

/**
 * One plain sentence on how a ready hand can and cannot win, or null when every wait simply wins.
 * Shared by the tile tip and the coach so they never disagree.
 */
export function waysNote(h: DiscardHint, why: PlayerView['furitenWhy'] = null): string | null {
  if (h.waits.length && h.ways !== 'none' && winningLeft(h) === 0) return 'Every winning copy is already in view.';
  if (h.furiten && why === 'passed') return 'You let a winning tile pass, so you cannot win on a discard until you have discarded again.';
  if (h.furiten && why === 'riichi') return 'You let a winning tile pass after declaring riichi: for the rest of this hand only a tile you draw yourself wins.';
  if (h.furiten) {
    return h.ways === 'none'
      ? 'Furiten: one of these is among your own discards, so no discard can win.'
      : 'Furiten: one of these is among your own discards, so you can win only by drawing the tile yourself.';
  }
  switch (h.ways) {
    case 'any':
      return null;
    case 'some':
      return `Not all of these win (${lower(h.reason)}).`;
    case 'selfDraw':
      return `A discard would not win (${lower(h.reason)}): only a tile you draw yourself does.${h.needsRiichi ? ' Declare riichi and a discard wins too.' : ''}`;
    case 'none':
      return `None of these would be a legal win yet (${lower(h.reason)}).`;
  }
}

/**
 * The hand as it stands between turns (the 13 tiles, without a tile just drawn): what it waits on
 * and whether those tiles can win. Null when it is not one tile from complete.
 */
export function handStatus(view: PlayerView): { hint: DiscardHint; note: string | null } | null {
  if (view.seat === null || (view.phase !== 'turn' && view.phase !== 'claim')) return null;
  if (view.players[view.seat]!.won) return null;
  // straight after a call the hand holds its discard too, with no drawn tile to set apart
  if (view.hand.filter((t) => t < 136).length % 3 !== 1) return null;
  const hint = handHint(view, view.hand);
  if (!hint || !hint.waits.length) return null;
  return { hint, note: waysNote(hint, view.furitenWhy) };
}
