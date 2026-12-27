/** Public evidence for Last Tile. A claimed discard can also appear in a proposed meld.
 * Deduplicate by physical id and never include concealed kongs or the winning discard itself. */
import { kindOf, type Kind, type TileId } from '../tiles.ts';
import type { DiscardRecord, Meld } from './types.ts';

export function lastCopy(
  players: { discards: DiscardRecord[]; melds: Meld[] }[], kind: Kind, winning?: TileId,
  proposed?: Meld[], proposedDiscards: readonly Kind[] = [],
): boolean {
  const seen = new Set<TileId>();
  function count(tile: TileId) {
    if (tile !== winning && kindOf(tile) === kind) seen.add(tile);
  }
  function expose(m: Meld) {
    if (m.type !== 'ankan') m.tiles.forEach(count);
  }
  for (const player of players) {
    for (const d of player.discards) if (!d.claimed) count(d.tile);
    player.melds.forEach(expose);
  }
  proposed?.forEach(expose);
  return seen.size + proposedDiscards.filter(k => k === kind).length === 3;
}
