/** Distinguish an intentional tile tap from inspecting a hand on a touch screen. */
import type { PlayerView } from '@mahjong/engine';

type Contact = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY' | 'timeStamp'>;
export const HOLD_MS = 300;

export class TilePress {
  inspecting = false;

  constructor(private down: Contact, private key: string | null, private view: PlayerView | null) {}

  get id(): number { return this.down.pointerId; }

  move(e: Contact): boolean {
    // Once a drag starts, sliding back to the original tile must never play it.
    if (Math.hypot(e.clientX - this.down.clientX, e.clientY - this.down.clientY) > 8) this.inspecting = true;
    return this.inspecting;
  }

  tapped(e: Contact, key: string | null, view: PlayerView | null): boolean {
    // A slow frame can defer the hold timer until after release.
    return this.id === e.pointerId && this.key !== null && key === this.key && this.view === view &&
      e.timeStamp - this.down.timeStamp < HOLD_MS && !this.move(e);
  }
}
