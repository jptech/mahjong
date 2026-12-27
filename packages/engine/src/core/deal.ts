/** Wall positions in deal order, shared by the engine, prepared walls and tile animation. */
import type { Seat } from './types.ts';

export function dealOrder(dealer: Seat, size: number, players = 4): Seat[] {
  const order: Seat[] = [];
  for (let offset = 0; offset < size; offset += 4) {
    const packet = Math.min(4, size - offset);
    for (let i = 0; i < players; i++) {
      for (let j = 0; j < packet; j++) order.push((dealer + i) % players);
    }
  }
  return order;
}
