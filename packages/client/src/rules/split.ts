/** How a winning hand divides into the sets it was scored as, for the result sheet and the table. */
import { kindOf, type WinRecord } from '@mahjong/engine';

/**
 * The concealed tiles in the groups the scorer read them as, the winning tile in the group it
 * completed. Null when the hand has no such split (Thirteen Orphans) or the tiles do not match it.
 */
export function scoredSplit(w: WinRecord): { id: number; win: boolean }[][] | null {
  const groups = w.evaluation.groups;
  if (!groups) return null;
  const pool = w.hand.filter((t) => t !== w.tile).sort((a, b) => a - b);
  const winKind = kindOf(w.tile);
  const out: { id: number; win: boolean }[][] = [];
  for (const g of groups) {
    // in a set or a pair the winning tile goes last; in a run, where its number puts it
    const winAt = g.win ? g.kinds.lastIndexOf(winKind) : -1;
    if (g.win && winAt < 0) return null;
    const row: { id: number; win: boolean }[] = [];
    for (const [i, k] of g.kinds.entries()) {
      if (i === winAt) {
        row.push({ id: w.tile, win: true });
        continue;
      }
      const at = pool.findIndex((t) => kindOf(t) === k);
      if (at < 0) return null;
      row.push({ id: pool.splice(at, 1)[0]!, win: false });
    }
    out.push(row);
  }
  return pool.length === 0 && out.some((g) => g.some((t) => t.win)) ? out : null;
}
