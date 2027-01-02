/**
 * The people you play with, behind the table: beside it on a wide screen, in a row above their cards
 * on an upright phone. `playSeating` says where there is room for them. Nothing here has to be read:
 * the cards (Plates.tsx) say who they are.
 */
import type { PlayerView } from '@mahjong/engine';
import type { Box, Side } from '../../scene/framing.ts';
import { relSeat } from '../../scene/layout.ts';
import type { GameSession } from '../../state/session.ts';
import { CHAIR, figure } from '../art.ts';

export function People({ s, view, box, after }: { s: GameSession; view: PlayerView; box: Partial<Record<Side, Box>>; /** Ms until the table stands still. */ after: number }) {
  const seats = s.seats.value;
  return (
    <div class="people" aria-hidden="true" style={{ '--after': `${after}ms` }}>
      {view.players.map((p) => {
        const rel = relSeat(view, p.seat), at = box[rel as Side], d = seats[p.seat];
        if (!at || !d) return null;
        const kind = d.kind === 'bot' ? 'house' : d.kind === 'open' ? 'open' : 'friend';
        const active = view.turn === p.seat && (view.phase === 'turn' || view.phase === 'claim');
        return (
          <div
            key={p.seat}
            class={`person rel${rel} ${kind}${d.connected ? '' : ' away'}${active ? ' active' : ''}`}
            style={{ left: `${at.left}px`, top: `${at.top}px`, width: `${at.size}px`, height: `${at.size}px` }}
          >
            <img key={d.avatar} src={d.kind === 'open' ? CHAIR : figure(d.avatar)} alt="" draggable={false} />
          </div>
        );
      })}
    </div>
  );
}
