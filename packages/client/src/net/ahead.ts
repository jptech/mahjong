/**
 * Your own discard, shown the moment you make it. The table may be a quarter of a second away in
 * another country, and a tile that waits for an answer before it moves feels stuck. Everything else
 * depends on what the others do, and waits.
 */
import { arrangeHand, type Action, type GameEvent, type TileId } from '@mahjong/engine';
import type { GameUpdate } from '@mahjong/protocol';

/** The table as it will look once it has heard of this discard, or null if that is not ours to say. */
export function ahead(u: GameUpdate, action: Action): GameUpdate | null {
  const { view } = u, me = view.seat, o = view.options;
  // a declaration is an announcement: the others should hear of it when you do
  if (action.type !== 'discard' || action.riichi || action.reveal || me === null || o?.kind !== 'turn' || !o.discard.includes(action.tile)) return null;
  const { tile } = action, tsumogiri = tile === view.drawn;
  const hand = view.drawn === null ? view.hand : [...view.hand, view.drawn];
  const seq = Math.max(-1, ...view.players.flatMap((p) => p.discards.map((d) => d.seq))) + 1;
  // a pass stops counting against you with your next discard
  const passed = view.furitenWhy === 'passed';
  return {
    seq: u.seq,
    events: [{ type: 'discard', seat: me, tile, tsumogiri, riichi: false }],
    view: {
      ...view,
      hand: arrangeHand(hand.filter((t) => t !== tile), view.wild?.kind),
      drawn: null,
      players: view.players.map((p) => (p.seat === me ? { ...p, handCount: p.handCount - 1, hasDrawn: false, discards: [...p.discards, { tile, tsumogiri, riichi: false, claimed: false, seq }] } : p)),
      phase: 'claim',
      turn: me,
      claimTile: tile,
      claimSource: 'discard',
      waitingOn: [],
      options: null,
      ...(passed ? { furiten: false, furitenWhy: null } : {}),
    },
    decisionId: null,
    deadline: null,
  };
}

/** What is left to show of the real update, once the discard has been. A snapshot if it turned out differently. */
export function catchUp(u: GameUpdate, tile: TileId): GameUpdate {
  const mine = (e: GameEvent) => e.type === 'discard' && e.seat === u.view.seat;
  const at = u.events.findIndex(mine);
  const e = u.events[at];
  if (u.snapshot || e?.type !== 'discard' || e.tile !== tile || at > 0) return { ...u, events: [], snapshot: true };
  return { ...u, events: u.events.slice(1) };
}
