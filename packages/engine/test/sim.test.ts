import { describe, expect, test } from 'bun:test';
import { Game, VARIANT_LIST, type Action, type Decision, type GameState, Rng, isJoker, kindOf, type ExchangeOptions } from '../src/index.ts';

/** A naive legal policy: wins when it can, otherwise random choices. */
export function randomPolicy(rng: Rng) {
  return (d: Decision): Action => {
    const o = d.options;
    switch (o.kind) {
      case 'turn':
        if (o.tsumo) return { type: 'tsumo' };
        if (o.kita?.length && rng.next() < 0.8) return { type: 'kita', tile: rng.pick(o.kita) };
        if (o.redeem?.length && rng.next() < 0.8) return { type: 'redeem', ...rng.pick(o.redeem) };
        if (o.ankan.length && rng.next() < 0.5) return { type: 'ankan', kind: o.ankan[0]! };
        if (o.kakan.length && rng.next() < 0.5) return { type: 'kakan', tile: o.kakan[0]! };
        if (o.riichi.length && rng.next() < 0.7) return { type: 'discard', tile: rng.pick(o.riichi), riichi: true };
        return { type: 'discard', tile: rng.pick(o.discard) };
      case 'claim':
        if (o.ron) return { type: 'ron' };
        if (o.expose?.length && rng.next() < 0.4) return { type: 'expose', tiles: rng.pick(o.expose) };
        if (o.minkan && rng.next() < 0.3) return { type: 'minkan' };
        if (o.pon.length && rng.next() < 0.3) return { type: 'pon', tiles: o.pon[0]! };
        if (o.chi.length && rng.next() < 0.2) return { type: 'chi', tiles: o.chi[0]! };
        return { type: 'pass' };
      case 'exchange': {
        throw new Error('exchangePick requires the rack');
      }
      case 'dingque':
        return { type: 'dingque', suit: o.suggested };
      case 'continue':
        return { type: 'continue' };
    }
  };
}

export function checkInvariants(g: Game): void {
  const s: GameState = g.state;
  const h = s.hand!;
  const total = h.wall.length;
  // tile conservation: live wall remaining + tail remaining + everything in play == total
  let inPlay = 0;
  const seen = new Set<number>();
  const add = (t: number) => { inPlay++; if (seen.has(t)) throw new Error(`duplicate tile ${t}`); seen.add(t); };
  for (const p of h.players) {
    p.hand.forEach(add); p.flowers.forEach(add);
    for (const m of p.melds) m.tiles.forEach(add);
    for (const d of p.discards) if (!d.claimed) add(d.tile);
  }
  const ph = h.phase;
  if (ph.t === 'claim' && ph.source === 'kakan') { /* tile is in the meld already */ }
  // claimed discards that went to winners are inside winner hands (bloody battle) or win records
  const drawn = h.drawn;
  const undrawn = total - drawn;
  // in-play + undrawn should be total, except tiles claimed by ron (not in any hand in non-bloody mode)
  const ronTiles = h.wins.filter((w) => !w.tsumo && !h.players[w.seat]!.won).length;
  const uniqueRon = new Set(h.wins.filter((w) => !w.tsumo && !h.players[w.seat]!.won).map((w) => w.tile)).size;
  void ronTiles;
  expect(inPlay + undrawn + uniqueRon).toBe(total);
  // points conservation
  const sum = s.points.reduce((a, b) => a + b, 0) + s.pot;
  expect(sum).toBe(s.points.length * s.rules.startingPoints);
}

function exchangePick(g: Game, seat: number, o: ExchangeOptions): Action {
  const hand = g.state.hand!.players[seat]!.hand;
  if (o.charleston) {
    if (o.charleston.stage === 'vote' || o.charleston.stage === 'offer') return { type: 'exchange', tiles: [], count: 1 };
    return { type: 'exchange', tiles: hand.filter(t => !isJoker(t)).slice(0, o.count) };
  }
  for (let suit = 0; suit < 3; suit++) {
    const ts = hand.filter((t) => t < 108 && Math.floor(kindOf(t) / 9) === suit);
    if (ts.length >= 3) return { type: 'exchange', tiles: [ts[0]!, ts[1]!, ts[2]!] };
  }
  throw new Error('no suit with 3 tiles');
}

export function runGame(variantId: string, seed: string, opts: Record<string, unknown> = {}) {
  const g = Game.create({ variant: variantId as never, opts: opts as never }, seed);
  const rng = new Rng(seed + 'policy');
  const policy = randomPolicy(rng);
  g.start();
  let steps = 0;
  while (!g.over) {
    const ds = g.decisions();
    if (!ds.length) throw new Error('stalled');
    const d = ds[0]!;
    const a = d.options.kind === 'exchange' ? exchangePick(g, d.seat, d.options) : policy(d);
    g.act(d.seat, a);
    if (g.state.hand && g.state.hand.phase.t !== 'handEnd' && g.state.hand.phase.t !== 'gameEnd') checkInvariants(g);
    if (++steps > 200000) throw new Error('runaway game');
  }
  return g;
}

describe('simulation', () => {
  for (const v of VARIANT_LIST) {
    test(`${v.id}: random full games terminate with conserved tiles and points`, () => {
      for (let i = 0; i < 8; i++) {
        const g = runGame(v.id, `${v.id}-${i}`, v.id === 'riichi' ? { length: 'east' } : v.id === 'sichuan' ? {} : { length: 'east', minFaan: 0, requirement: 'any', dealerRepeatsOnDraw: false });
        expect(g.state.standings!.length).toBe(g.state.rules.playerCount ?? 4);
        // replay determinism
        const r = Game.replay(g.state.config, g.state.seed, g.log);
        expect(r.state.points).toEqual(g.state.points);
      }
    }, 60000);
  }
});
