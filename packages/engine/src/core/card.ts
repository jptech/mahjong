/** Simultaneous Charleston decisions and in-turn joker swaps for card-based hands. */
import type { Rng } from '../rng.ts';
import { isBonusId, isJoker, kindOf, type TileId } from '../tiles.ts';
import type { HandState, Phase } from './state.ts';
import type { Action, Decision, ExchangeOptions, GameEvent, Seat } from './types.ts';

type PhaseExchange = Extract<Phase, { t: 'exchange' }>;
type Exchange = Extract<Action, { type: 'exchange' }>;
type Step = NonNullable<ExchangeOptions['charleston']>;
const steps: Step[] = [
  { round: 1, stage: 'pass', direction: 1 },
  { round: 1, stage: 'pass', direction: 2 },
  { round: 1, stage: 'pass', direction: 3, blind: 3 },
  { round: 2, stage: 'vote', direction: 3 },
  { round: 2, stage: 'pass', direction: 3 },
  { round: 2, stage: 'pass', direction: 2 },
  { round: 2, stage: 'pass', direction: 1, blind: 3 },
  { round: 3, stage: 'offer', direction: 2 },
  { round: 3, stage: 'courtesy', direction: 2 },
];

export function charlestonStep(h: HandState, step = 0, counts = [0, 0, 0, 0]): void {
  // Replace the phase even between two passes. The host assigns a fresh decision id.
  const courtesy = steps[step]?.stage === 'courtesy';
  if (step >= steps.length || (courtesy && !counts.some(Boolean))) {
    h.phase = { t: 'turn', seat: h.dealer, afterCall: null, draw: 'live' };
    return;
  }
  const picks = counts.map((n) => courtesy && n === 0 ? [] : null);
  h.phase = { t: 'exchange', picks, charleston: { step, counts } };
}

export function charlestonDecisions(ph: PhaseExchange): Decision[] {
  const { step, counts } = ph.charleston!;
  const c = steps[step]!;
  return ph.picks.flatMap((p, seat) => {
    const count = c.stage === 'courtesy' ? counts[seat]! : c.stage === 'vote' ? 1 : 3;
    return p ? [] : [{ seat, options: { kind: 'exchange' as const, count, charleston: { ...c } } }];
  });
}

export function validPass(o: ExchangeOptions, a: Exchange, hand: readonly TileId[]): boolean {
  const c = o.charleston!;
  if (c.stage === 'offer' || c.stage === 'vote') {
    return !a.tiles.length && a.count !== undefined && Number.isInteger(a.count) && a.count >= 0 && a.count <= o.count;
  }
  return a.count === undefined && a.tiles.length <= o.count && a.tiles.length >= o.count - (c.blind ?? 0)
    && new Set(a.tiles).size === a.tiles.length && a.tiles.every((t) => hand.includes(t) && !isJoker(t));
}

/**
 * A player keeping n incoming tiles must supply n of their own. Start at a player
 * supplying the most. The other 3 − max positions are blind all the way round.
 * Only the tiles that enter/leave a rack belong in that player's private event.
 */
function blindPass(given: TileId[][], direction: number, rng: Rng): TileId[][] {
  const lengths = given.map((a) => a.length);
  const start = lengths.indexOf(Math.max(...lengths));
  const received: TileId[][] = [[], [], [], []];
  const packet = given[start]!.slice();
  for (let i = 1; i < 4; i++) {
    const seat = (start + direction * i) % 4;
    const n = lengths[seat]!;
    if (n && n < packet.length) rng.shuffle(packet);
    received[seat] = packet.splice(0, n);
    packet.push(...given[seat]!);
  }
  received[start] = packet;
  return received;
}

export function commitPass(h: HandState, ph: PhaseExchange, seat: Seat, a: Exchange, rng: Rng): GameEvent | null {
  const { step, counts } = ph.charleston!;
  ph.picks[seat] = a.tiles.slice();
  if (a.count !== undefined) counts[seat] = a.count;
  if (ph.picks.some((p) => p === null)) return null;
  const { direction, stage, blind } = steps[step]!;
  if (stage === 'vote') {
    charlestonStep(h, counts.every(Boolean) ? step + 1 : 7);
    return null;
  }
  if (stage === 'offer') {
    charlestonStep(h, step + 1, counts.map((n, s) => Math.min(n, counts[(s + 2) % 4]!)));
    return null;
  }
  const given = ph.picks.map((p) => p!);
  const received = blind ? blindPass(given, direction, rng) : given.map((_, s) => given[(s + 4 - direction) % 4]!);
  h.players.forEach((p, s) => {
    p.hand = p.hand.filter((t) => !given[s]!.includes(t)).concat(received[s]!);
    // The fourteenth tile stays on East's rack throughout the passes.
    if (p.drawn !== null && given[s]!.includes(p.drawn)) p.drawn = received[s]!.at(-1)!;
  });
  charlestonStep(h, step + 1);
  return { type: 'exchangeDone', direction, given, received };
}

export function redemptionOptions(h: HandState, seat: Seat): { tile: TileId; joker: TileId }[] {
  const choices = [];
  for (const p of h.players) for (const m of p.melds) {
    const joker = m.tiles.find(isJoker);
    if (joker === undefined || m.called === undefined) continue;
    const called = m.called;
    const tile = h.players[seat]!.hand.find((t) => kindOf(t) === kindOf(called) || (isBonusId(t) && isBonusId(called)));
    // Copies on either side of the swap are fungible. Offer one button per exposure.
    if (tile !== undefined) choices.push({ tile, joker });
  }
  return choices;
}

export function redeem(h: HandState, seat: Seat, { tile, joker }: Extract<Action, { type: 'redeem' }>): GameEvent {
  const owner = h.players.findIndex((p) => p.melds.some((m) => m.tiles.includes(joker)));
  const player = h.players[owner]!;
  player.melds = player.melds.map((m) =>
    m.tiles.includes(joker) ? { ...m, tiles: m.tiles.map((t) => t === joker ? tile : t) } : m);
  const p = h.players[seat]!;
  p.hand = p.hand.map((t) => t === tile ? joker : t);
  p.drawn = joker;
  h.phase = { t: 'turn', seat, afterCall: null, draw: 'live' };
  return { type: 'redeem', seat, tile, joker, owner };
}
