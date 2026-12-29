import { describe, expect, test } from 'bun:test';
import { Game, projectView, stackWall, VARIANT_LIST, type Action, type Decision, type RulesetConfig, Rng, isJoker, kindOf, type ExchangeOptions } from '../src/index.ts';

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
  const s = g.state;
  const h = g.hand;
  const seen = new Set<number>();
  const add = (t: number) => { if (seen.has(t)) throw new Error(`duplicate tile ${t}`); seen.add(t); };
  // Bloody Battle includes a shared discard in every winner's logical hand.
  // Count that physical tile once, just as at a table that ends on the first win.
  const claimed = new Set(h.wins.filter(w => !w.tsumo).map(w => w.tile));
  for (const [seat, p] of h.players.entries()) {
    const win = p.won ? h.wins.find(w => w.seat === seat && !w.tsumo) : undefined;
    if (win) expect(p.hand).toContain(win.tile);
    for (const t of p.hand) if (t !== win?.tile) add(t);
    p.flowers.forEach(add);
    for (const m of p.melds) m.tiles.forEach(add);
    for (const d of p.discards) if (!d.claimed) add(d.tile);
  }
  claimed.forEach(add);
  expect(seen.size).toBe(h.drawn);
  for (let i = h.head; i < h.wall.length; i++) if (!h.tailTaken.includes(i)) add(h.wall[i]!);
  expect(seen.size).toBe(h.wall.length);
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

export function runGame(config: RulesetConfig, seed: string) {
  const g = Game.create(config, seed);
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
    checkInvariants(g);
    if (++steps > 200000) throw new Error('runaway game');
  }
  return g;
}

describe('simulation', () => {
  test('two Sichuan winners share one discard while the other two seats keep playing', () => {
    const config: RulesetConfig = { variant: 'sichuan', opts: { exchangeThree: false } };
    const hands = ['1122334455667s', '123456789m23p55p', '123456789m23p66p'];
    const wall = stackWall(config, { hands, draws: '4p' });
    const g = Game.create(config, 'shared discard', { walls: [wall] });
    g.start();
    for (const { seat } of g.decisions()) g.act(seat, { type: 'dingque', suit: seat === 0 ? 0 : 2 });
    const tile = g.hand.players[0]!.drawn!;
    g.act(0, { type: 'discard', tile });
    for (const { seat } of g.decisions()) g.act(seat, { type: seat === 3 ? 'pass' : 'ron' });
    expect(g.hand.wins.map(w => w.tile)).toEqual([tile, tile]);
    expect(g.decisions()[0]?.seat).toBe(3);
    checkInvariants(g);
  });
  for (const v of VARIANT_LIST) {
    test(`${v.id}: random full games terminate with conserved tiles and points`, () => {
      for (let i = 0; i < 8; i++) {
        const preset = v.presets[i % v.presets.length]!;
        const g = runGame({ variant: v.id, opts: preset.opts }, `${v.id}-${i}`);
        expect(g.state.standings!.length).toBe(g.state.rules.playerCount ?? 4);
        // replay determinism
        const r = Game.replay(g.state.config, g.state.seed, g.log);
        expect(r.state).toStrictEqual(g.state);
        expect(projectView(g, null).handLabel).toBe(v.handLabel({ ...g.hand, handsPlayed: g.state.handsPlayed - 1 }));
      }
    }, 60000);
  }
});
