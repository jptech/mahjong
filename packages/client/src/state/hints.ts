import { countIds, getVariant, kindOf, shanten, waitsOf, type PlayerView, type TileId } from '@mahjong/engine';
import { seenCounts } from '@mahjong/ai';

export interface DiscardHint {
  shanten: number;
  /** When ready: the kinds you would wait on and how many copies you have not seen. */
  waits: { kind: number; left: number }[];
  /** When not ready: how many unseen tiles would move the hand forward. */
  improving: number;
  furiten: boolean;
}

/** What discarding `tile` leaves you with. */
export function discardHint(view: PlayerView, tile: TileId): DiscardHint | null {
  if (view.seat === null || tile >= 136) return null;
  const me = view.players[view.seat]!;
  const rules = getVariant(view.variant).coreRules(view.config.opts);
  const ids = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((t) => t < 136);
  const c = countIds(ids);
  const k = kindOf(tile);
  if (!c[k]) return null;
  c[k]!--;
  const melds = me.melds.length;
  const s = shanten(c, melds, rules.forms);
  const unseen = seenCounts(view).unseen;
  if (s === 0) {
    const held = c.slice();
    const waits = waitsOf(c, rules.forms, held).map((w) => ({ kind: w, left: unseen[w] ?? 0 }));
    const own = new Set(me.discards.map((d) => kindOf(d.tile)));
    own.add(k);
    const furiten = rules.furiten !== 'none' && waits.some((w) => own.has(w.kind));
    return { shanten: 0, waits, improving: 0, furiten };
  }
  let improving = 0;
  for (let x = 0; x < 34; x++) {
    if ((unseen[x] ?? 0) === 0 || c[x]! >= 4) continue;
    c[x]!++;
    if (shanten(c, melds, rules.forms) < s) improving += unseen[x]!;
    c[x]!--;
  }
  return { shanten: s, waits: [], improving, furiten: false };
}
