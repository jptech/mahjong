/**
 * Game-flow regressions found in the rules audit:
 *   1. a riichi stands when its declaring discard is called (deposit paid, no ippatsu)
 *   2. a win on the replacement tile of an exposed kan counts that kan's dora
 *   3. without a dead wall, a replacement tile that empties the wall is the last tile
 */
import { describe, expect, test } from 'bun:test';
import { Game, kindOf, parseKinds, stackWall, type GameEvent, type RulesetConfig, type Seat, type TileId, type WinRecord } from '../src/index.ts';

function tileOf(g: Game, seat: Seat, notation: string): TileId {
  const k = parseKinds(notation)[0]!;
  const t = g.state.hand!.players[seat]!.hand.find((x) => kindOf(x) === k);
  if (t === undefined) throw new Error(`seat ${seat} holds no ${notation}`);
  return t;
}

/** Everyone with a pending claim passes, except the seats given an action. */
function answerClaims(g: Game, mine: Partial<Record<Seat, 'pon' | 'minkan' | 'ron'>> = {}): GameEvent[] {
  const out: GameEvent[] = [];
  for (const d of g.decisions()) {
    if (d.options.kind !== 'claim') continue;
    const want = mine[d.seat];
    if (want === 'pon') out.push(...g.act(d.seat, { type: 'pon', tiles: d.options.pon[0]! }));
    else if (want === 'minkan') out.push(...g.act(d.seat, { type: 'minkan' }));
    else if (want === 'ron') out.push(...g.act(d.seat, { type: 'ron' }));
    else out.push(...g.act(d.seat, { type: 'pass' }));
  }
  return out;
}

const winOf = (events: GameEvent[]): WinRecord => {
  const e = events.find((x) => x.type === 'win');
  if (!e || e.type !== 'win') throw new Error('no win');
  return e.win;
};

describe('riichi when the declaring discard is called', () => {
  const config: RulesetConfig = { variant: 'riichi', opts: {} };
  const deal = () => {
    // dealer: 234m 678m 55p 456s 78s, draws East and declares riichi with it; seat 2 pons East
    const wall = stackWall(config, { hands: ['234m678m55p456s78s', null, '11z9s', null], draws: '1z', dora: '9p', ura: '9p' }, { seed: 'audit' });
    const g = Game.create(config, 'audit', { walls: [wall] });
    g.start();
    g.act(0, { type: 'discard', tile: tileOf(g, 0, '1z'), riichi: true });
    return g;
  };

  test('the deposit is paid and the riichi stands, without ippatsu', () => {
    const g = deal();
    const events = answerClaims(g, { 2: 'pon' });
    expect(events.some((e) => e.type === 'riichi')).toBe(true);
    expect(g.state.points[0]).toBe(24000);
    expect(g.state.pot).toBe(1000);
    expect(g.state.hand!.players[0]!.riichi).toMatchObject({ accepted: true, ippatsu: false });
  });

  test('a later ron scores riichi (and ura dora) but not ippatsu', () => {
    const g = deal();
    answerClaims(g, { 2: 'pon' });
    g.act(2, { type: 'discard', tile: tileOf(g, 2, '9s') });
    const w = winOf(answerClaims(g, { 0: 'ron' }));
    const keys = w.evaluation.items.map((i) => i.key);
    expect(keys).toContain('double_riichi'); // declared on the very first discard
    expect(keys).not.toContain('ippatsu');
    expect(w.uraIndicators.length).toBe(1);
    // the winner takes the deposit back
    expect(w.transfers.some((t) => t.from === 'pot' && t.amount === 1000)).toBe(true);
  });
});

describe('kan dora on a replacement-tile win', () => {
  const config: RulesetConfig = { variant: 'riichi', opts: {} };
  test('exposed kan, then a win on the replacement tile: the new indicator is turned and counts', () => {
    // dealer holds 111m 234p 567s 78s 55z; kans the 1m seat 1 throws and draws 9s from the dead wall.
    // Indicators: 1p (dora 2p) and, for the kan, 8s (dora 9s).
    const wall = stackWall(config, { hands: ['111m234p567s55z78s'], draws: '2z1m', tail: '9s', dora: '1p8s' }, { seed: 'audit' });
    const g = Game.create(config, 'audit', { walls: [wall] });
    g.start();
    g.act(0, { type: 'discard', tile: tileOf(g, 0, '2z') });
    answerClaims(g);
    g.act(1, { type: 'discard', tile: tileOf(g, 1, '1m') });
    answerClaims(g, { 0: 'minkan' });
    expect(g.doraIndicators().length).toBe(1); // not yet: an exposed kan's indicator waits for the discard
    const events = g.act(0, { type: 'tsumo' });
    expect(events.filter((e) => e.type === 'dora').length).toBe(1);
    const w = winOf(events);
    expect(w.doraIndicators.length).toBe(2);
    expect(w.evaluation.items.find((i) => i.key === 'rinshan')?.value).toBe(1);
    expect(w.evaluation.items.find((i) => i.key === 'dora')?.value).toBe(2); // one 2p and one 9s
  });
});

describe('the last tile of a wall with no dead wall', () => {
  const config: RulesetConfig = { variant: 'hk', opts: { minFaan: 0 } };
  test('a bonus-tile replacement that empties the wall is the last tile', () => {
    // seat 1 waits on 9s; it draws a season, and the replacement (the wall's last tile) is the 9s
    const wall = stackWall(config, { hands: [null, '123m456m789p11z78s'], draws: '2z1y', tail: '9s' }, { seed: 'audit' });
    const g = Game.create(config, 'audit', { walls: [wall] });
    g.start();
    const h = g.state.hand!;
    // skip ahead: leave exactly two tiles to draw
    h.drawn = h.wall.length - 2;
    expect(g.remainingLive()).toBe(2);
    g.act(0, { type: 'discard', tile: tileOf(g, 0, '2z') });
    answerClaims(g);
    expect(g.remainingLive()).toBe(0);
    const o = g.decisions()[0]!;
    expect(o.seat).toBe(1);
    expect(o.options.kind === 'turn' && o.options.tsumo).toBe(true);
    const w = winOf(g.act(1, { type: 'tsumo' }));
    const keys = w.evaluation.items.map((i) => i.key);
    expect(keys).toContain('flower_replacement');
    expect(keys).toContain('last_tile');
  });
});
