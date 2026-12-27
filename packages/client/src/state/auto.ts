/**
 * Moves the table makes for you: the auto-win, no-calls and auto-discard switches, and the throw a
 * riichi hand has no choice about. A pure choice among the options the engine offers.
 */
import type { Action, PlayerView } from '@mahjong/engine';

export interface Autos {
  /** Take any win the moment it is offered. */
  win: boolean;
  /** Pass on every call. Never passes on a win. */
  pass: boolean;
  /** Throw back each tile as it is drawn. Never throws a winning tile. */
  discard: boolean;
}

export const NO_AUTOS: Autos = { win: false, pass: false, discard: false };

/** The move to make without asking, or null to leave the decision to the player. */
export function autoMove(view: PlayerView, autos: Autos): Action | null {
  const o = view.options;
  if (o?.kind === 'claim') {
    if (o.ron) return autos.win ? { type: 'ron' } : null;
    return autos.pass ? { type: 'pass' } : null;
  }
  if (o?.kind !== 'turn') return null;
  if (o.tsumo) return autos.win ? { type: 'tsumo' } : null;
  if (o.kita?.length || o.redeem?.length) return null;
  const drawn = view.drawn;
  if (drawn === null || !o.discard.includes(drawn)) return null;
  // after riichi the drawn tile must go back, unless it can be a concealed kan
  const forced = view.seat !== null && !!view.players[view.seat]!.riichi && o.discard.length === 1 && (!o.ankan.length || autos.pass);
  return autos.discard || forced ? { type: 'discard', tile: drawn } : null;
}
