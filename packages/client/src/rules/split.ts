/** How a winning hand divides into the sets it was scored as, for the result sheet and the table. */
import { kindOf, type WinRecord } from '@mahjong/engine';

/** A tile of a winning hand. `as`: the kind a wild tile stands in for. */
export interface SplitTile {
  id: number;
  win: boolean;
  as?: number;
}

/**
 * The concealed tiles in the groups the scorer read them as, the winning tile in the group it
 * completed. Null when the hand has no such split (Thirteen Orphans) or the tiles do not match it.
 */
export function scoredSplit(w: WinRecord): SplitTile[][] | null {
  const groups = w.evaluation.groups;
  if (!groups) return null;
  const pool = w.hand.filter((t) => t !== w.tile).sort((a, b) => a - b);
  const winKind = kindOf(w.tile);
  const out: SplitTile[][] = [];
  for (const g of groups) {
    // the tiles really held: a wild one where the scorer let it stand in
    const held = g.kinds.map((k, i) => (g.wild?.includes(i) ? w.wild! : k));
    // in a set or a pair the winning tile goes last; in a run, where its number puts it
    const winAt = g.win ? held.lastIndexOf(winKind) : -1;
    if (g.win && winAt < 0) return null;
    const row: SplitTile[] = [];
    for (const [i, k] of held.entries()) {
      const as = k === g.kinds[i] ? {} : { as: g.kinds[i]! };
      if (i === winAt) {
        row.push({ id: w.tile, win: true, ...as });
        continue;
      }
      const at = pool.findIndex((t) => kindOf(t) === k);
      if (at < 0) return null;
      row.push({ id: pool.splice(at, 1)[0]!, win: false, ...as });
    }
    out.push(row);
  }
  return pool.length === 0 && out.some((g) => g.some((t) => t.win)) ? out : null;
}
