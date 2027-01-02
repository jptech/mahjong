/**
 * Moves the table makes for you: the auto-win, no-calls and auto-discard switches, and the throw a
 * locked hand (after riichi, or once revealed) has no choice about. A pure choice among the options the engine offers.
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
  // a locked hand must throw the drawn tile back, unless it can be a kan
  const me = view.seat === null ? null : view.players[view.seat]!;
  const forced = !!(me?.riichi || me?.reveal) && o.discard.length === 1 && (!(o.ankan.length || o.kakan.length) || autos.pass);
  return autos.discard || forced ? { type: 'discard', tile: drawn } : null;
}
