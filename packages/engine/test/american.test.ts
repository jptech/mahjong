/** Garden card scoring, Charleston privacy and real turn-by-turn joker trades. */
import { expect, test } from 'bun:test';
import {
  AMERICAN_CARD, american, americanProgress, americanWaits, Game, HIDDEN, IllegalActionError, isJoker,
  JOKER, kindOf, parseTiles, projectView, redactEvent, scoreHand, stackWall, tileToString, waitOutlook,
  type Action, type GameEvent, type RulesetConfig, type WallSpec,
} from '../src/index.ts';
import { diagram, targets } from '../src/variants/american-card.ts';

const config: RulesetConfig = { variant: 'american', opts: { charleston: false } };
const start = (spec: WallSpec, charleston = false) => {
  const cfg = { ...config, opts: { charleston } };
  const game = Game.create(cfg, 'garden', { walls: [stackWall(cfg, spec)] });
  game.start();
  return game;
};
function replay(g: Game) {
  const copy = Game.replay(g.state.config, g.state.seed, g.log, { walls: g.state.walls });
  expect(copy.state).toEqual(g.state);
}
const score = (hand: string, win: string, tsumo = false, melds: string[] = []) =>
  scoreHand({ variant: 'american', hand, win, tsumo, melds });

test('all suit, rank and honor choices are distinct and accept exactly the intended open or concealed groups', () => {
  const seen = new Set<string>();
  for (const { line, groups } of targets) {
    const key = groups.map((g) => g.kind * 10 + g.count).sort().join(',');
    expect(seen.has(key)).toBeFalse();
    seen.add(key);
    const exposed = groups.find((g) => g.count >= 3);
    const remaining = parseTiles(diagram(groups.filter((g) => g !== exposed)));
    const win = tileToString(remaining.pop()!, false);
    const hand = remaining.map((t) => tileToString(t, false)).join('');
    if (exposed) {
      const open = score(hand, win, true, ['expose:' + diagram([exposed])]);
      if (line.concealed) expect(open).toBeNull();
      else expect(open?.items[0]?.name).toBe(line.name);
    }
    if (line.concealed) {
      const closed = score(hand + (exposed ? diagram([exposed]) : ''), win, true);
      expect(closed?.items[0]?.name).toBe(line.name);
    }
  }
});

test('all Garden card illustrations score, and every possible last tile agrees with card waits', () => {
  const view = projectView(start({}), 0);
  for (const line of AMERICAN_CARD) {
    const ids = parseTiles(line.example);
    expect(ids).toHaveLength(14);
    expect(americanProgress(view, ids)).toBe(-1);
    for (const win of ids) {
      const rack = ids.filter((t) => t !== win);
      expect(americanProgress(view, rack)).toBe(0);
      expect(americanWaits(view, rack)).toContain(win >= 136 && win < 144 ? 34 : kindOf(win));
      const ev = score(rack.map((t) => tileToString(t, false)).join(''), tileToString(win, false), true);
      expect(ev?.items[0]?.name, line.name).toBe(line.name);
      const doubled = !ids.some(isJoker) && line.category !== 'Singles and pairs';
      expect(ev?.basePoints).toBe(line.value * (doubled ? 2 : 1));
      expect(ev?.groups?.filter((g) => g.win)).toHaveLength(1);
      expect(ev?.groups?.flatMap((g) => g.kinds).sort()).toEqual(ids.map(kindOf).sort());
    }
  }
});

test('wildcards cover matching groups of three or more, never singles or pairs', () => {
  const rack = '333m333p333s11z1f3y';
  expect(score(rack, '3s')?.summary).toEqual({ card: 25, jokerless: 1 });
  expect(score(rack, '1j')).toBeNull();
  expect(score(rack, '1j', true)?.basePoints).toBe(25);
  expect(score('333m333p3333s1z1f3y', '1j', true)).toBeNull();
  expect(score('123456789m56z12f', '1j', true)).toBeNull();
  expect(score('333m333p3333s11z1f', '1j', true)).toBeNull();
  expect(score('111j333p333s11z12f', '3s')?.basePoints).toBe(25);
  expect(score('123m456m234p111s5z', '5z')).toBeNull();
  expect(score('333m333p3333s11z', '1f')).toBeNull();
  expect(score('333m333p3333s11z12f', '2y')).toBeNull();
});

test('concealed lines allow a final discard, exposed groups lock their exact size', () => {
  expect(score('1112223334445z', '5z')?.basePoints).toBe(70);
  expect(score('2223334445z', '5z', false, ['expose:111z'])).toBeNull();
  expect(score('333p3333s11z1f', '2y', false, ['expose:33m1j'])?.basePoints).toBe(25);
  expect(score('333p3333s11z1f', '2y', false, ['expose:333m'])?.basePoints).toBe(50);
  expect(score('333p333s11z1f', '2y', false, ['expose:3333m'])?.basePoints).toBe(50);
  expect(score('333p11z12f', '2y', false, ['expose:33m1j', 'expose:33m1j'])).toBeNull();
});

test('quints, sextets and flower groups use exactly fourteen tiles and allow joker exposures', () => {
  expect(score('4444m1j4444p1j444s', '4s')?.basePoints).toBe(40);
  expect(score('22p333s12f', '2p', false, ['expose:1111m11j'])?.basePoints).toBe(45);
  expect(score('3333p333s', '3s', false, ['expose:1234f12y'])?.basePoints).toBe(70);
  const choices = american.card!.exposures(parseTiles('111m11j23456789p'), [], 0);
  expect(new Set(choices.map((a) => a.length + 1))).toEqual(new Set([3, 4, 5, 6]));
  expect(american.card!.exposures(parseTiles('111m11j23456789p'), [], 150)).toEqual([]);
});

test('outlook knows the flower pool, natural-only pairs and self-draw-only joker waits', () => {
  const view = projectView(start({}), 0);
  const group = waitOutlook(view, parseTiles('333m333p333s11z12f'));
  expect(group.map((w) => w.kind)).toEqual([2, 11, 20, JOKER]);
  expect(group.at(-1)?.ron).toBeNull();
  expect(group.at(-1)?.tsumo?.basePoints).toBe(25);
  const flower = waitOutlook(view, parseTiles('333m333p3333s11z3y'));
  expect(flower.map((w) => w.kind)).toEqual([34]);
  expect(flower[0]?.ron?.basePoints).toBe(50);
  const pair = waitOutlook(view, parseTiles('333m333p3333s1z3y2f'));
  expect(pair.map((w) => w.kind)).toEqual([27]);
});

test('opening win precedes Charleston, pays double from each player and rotates East', () => {
  const g = start({ hands: ['333m333p333s11z12f'], draws: '3s' }, true);
  expect(g.hand.phase.t).toBe('turn');
  expect(g.hand.wall.length).toBe(152);
  expect(g.hand.wall.filter(isJoker)).toHaveLength(8);
  expect(g.hand.players[0]!.flowers).toEqual([]);
  g.act(0, { type: 'tsumo' });
  expect(g.state.lastResult?.deltas).toEqual([300, -100, -100, -100]);
  expect(g.state.lastResult?.dealerRepeats).toBe(false);
  for (const { seat } of g.decisions()) g.act(seat, { type: 'continue' });
  expect(g.hand.dealer).toBe(1);
  expect(g.hand.phase.t).toBe('exchange');
  replay(g);
});

function respond(g: Game, make: (seat: number) => Action) {
  const events: GameEvent[] = [];
  for (const { seat } of g.decisions()) events.push(...g.act(seat, make(seat)));
  return events;
}
function pass(g: Game, n = [3, 3, 3, 3]) {
  return respond(g, (s) => ({
    type: 'exchange', tiles: g.hand.players[s]!.hand.filter((t) => !isJoker(t)).slice(0, n[s]),
  })).find((e) => e.type === 'exchangeDone')!;
}
function choose(g: Game, counts: number[]) {
  respond(g, (s) => ({ type: 'exchange', tiles: [], count: counts[s] }));
}

test('both Charlestons, partial blind passes, courtesy negotiation, redaction and exact replay', () => {
  const g = start({ hands: ['1j1f'], draws: '7s' }, true);
  const initial = g.hand.players.flatMap((p) => p.hand).sort();
  const p = g.hand.players[0]!;
  const joker = p.hand.find(isJoker)!;
  const natural = p.hand.filter((id) => !isJoker(id));
  expect(g.hand.players.map((p) => p.hand.length)).toEqual([14, 13, 13, 13]);
  for (const tiles of [[joker, ...natural.slice(0, 2)], natural.slice(0, 2), [natural[0]!, natural[0]!, natural[1]!]]) {
    expect(() => g.act(0, { type: 'exchange', tiles })).toThrow(IllegalActionError);
  }
  const offer = [p.drawn!, ...natural.filter((t) => t !== p.drawn).slice(0, 2)];
  g.act(0, { type: 'exchange', tiles: offer });
  expect(projectView(g, 1).hand.some((t) => offer.includes(t))).toBeFalse();
  const right = pass(g);
  expect(right.direction).toBe(1);
  expect(right.received[1]).toEqual(offer);
  expect(p.hand).toContain(p.drawn!);
  expect(p.drawn).not.toBe(offer[0]);
  expect(pass(g).direction).toBe(2);
  const blind = pass(g, [0, 1, 2, 3]);
  expect(blind.direction).toBe(3);
  expect(blind.received.map((r) => r.length)).toEqual([0, 1, 2, 3]);
  expect(blind.received.flat().sort()).toEqual(blind.given.flat().sort());
  const redacted = redactEvent(blind, 2);
  if (redacted.type !== 'exchangeDone') throw new Error('Missing pass');
  expect(redacted.received[2]).toEqual(blind.received[2]);
  expect(redacted.received[3]).toEqual([HIDDEN, HIDDEN, HIDDEN]);
  expect(redacted.given[1]).toEqual([HIDDEN]);
  expect(() => g.act(0, { type: 'exchange', tiles: [], count: 2 })).toThrow(IllegalActionError);
  choose(g, [1, 1, 1, 1]);
  expect(pass(g).direction).toBe(3);
  expect(pass(g).direction).toBe(2);
  const beforeBlind = g.hand.players.map((p) => p.hand);
  expect(pass(g, [0, 0, 0, 0]).direction).toBe(1);
  expect(g.hand.players.map((p) => p.hand)).toEqual(beforeBlind);
  choose(g, [3, 0, 2, 3]);
  expect(g.decisions().map((d) => d.seat)).toEqual([0, 2]);
  expect(() => g.act(0, { type: 'exchange', tiles: p.hand.slice(0, 3) })).toThrow(IllegalActionError);
  const courtesy = pass(g, [2, 0, 2, 0]);
  expect(courtesy.received[0]).toEqual(courtesy.given[2]);
  expect(g.hand.phase).toMatchObject({ t: 'turn', seat: 0 });
  expect(g.hand.drawn).toBe(53);
  expect(g.hand.players.flatMap((p) => p.hand).sort()).toEqual(initial);
  expect(p.hand).toContain(joker);
  replay(g);
});

test('one player may stop the second Charleston and either partner may decline courtesy', () => {
  const g = start({}, true);
  for (let i = 0; i < 3; i++) pass(g);
  choose(g, [1, 1, 0, 1]);
  expect(g.optionsFor(0)).toMatchObject({ charleston: { stage: 'offer' } });
  choose(g, [3, 0, 0, 3]);
  expect(g.hand.phase.t).toBe('turn');
  replay(g);
});

test('Mahjong has priority over exposure. The discarder pays double and both bystanders pay once', () => {
  const g = start({ hands: [null, '1f2f', '333m333p3333s11z3y'], draws: '2y' });
  g.act(0, { type: 'discard', tile: g.hand.players[0]!.drawn! });
  const claim = g.optionsFor(1);
  if (claim?.kind !== 'claim' || !claim.expose?.[0]) throw new Error('Expected a flower exposure');
  g.act(1, { type: 'expose', tiles: claim.expose[0] });
  respond(g, (s) => ({ type: s === 2 ? 'ron' : 'pass' }));
  expect(g.state.lastResult?.deltas).toEqual([-100, -50, 200, -50]);
  replay(g);
});

test('expose with a joker, discard without drawing, redeem on another turn and win by self-draw', () => {
  const g = start({ hands: [null, '3m1j333p3333s11z1f9p', '555m555p555s11z12y'], draws: '33m' });
  g.act(0, { type: 'discard', tile: g.hand.players[0]!.drawn! });
  const opt = g.optionsFor(1);
  if (opt?.kind !== 'claim') throw new Error('Expected a claim');
  expect(opt.chi).toEqual([]);
  expect(opt.pon).toEqual([]);
  const group = opt.expose!.find((a) => a.length === 2)!;
  expect(() => g.act(1, { type: 'expose', tiles: [group[0]!, group[0]!] })).toThrow(IllegalActionError);
  respond(g, (s) => s === 1 ? { type: 'expose', tiles: group } : { type: 'pass' });
  expect(g.hand.drawn).toBe(53);
  expect(g.hand.players[1]!.drawn).toBeNull();
  g.act(1, { type: 'discard', tile: g.hand.players[1]!.hand.find((t) => kindOf(t) === 17)! });
  if (g.hand.phase.t === 'claim') respond(g, () => ({ type: 'pass' }));
  const o = g.optionsFor(2);
  if (o?.kind !== 'turn' || !o.redeem?.[0]) throw new Error('Expected a joker swap');
  const swap = o.redeem[0];
  expect(o.tsumo).toBeFalse();
  expect(() => g.act(2, { type: 'redeem', ...swap, joker: 2 })).toThrow(IllegalActionError);
  expect(g.act(2, { type: 'redeem', ...swap })).toEqual([{ type: 'redeem', seat: 2, owner: 1, ...swap }]);
  expect(g.hand.players[1]!.melds[0]!.tiles).toContain(swap.tile);
  expect(g.hand.players[2]!.drawn).toBe(swap.joker);
  expect(g.hand.drawn).toBe(54);
  g.act(2, { type: 'tsumo' });
  expect(g.state.lastResult?.deltas).toEqual([-50, -50, 150, -50]);
  replay(g);
});

test('a discarded joker cannot be called. A wall game costs nothing, even on the last discard', () => {
  const g = start({ hands: [null, '333m333p333s11z12f'], draws: '1j' });
  g.act(0, { type: 'discard', tile: g.hand.players[0]!.drawn! });
  expect(g.hand.phase).toMatchObject({ t: 'turn', seat: 1 });
  while (!g.state.lastResult && g.log.length < 500) {
    for (const { seat, options } of g.decisions()) {
      if (options.kind === 'turn') g.act(seat, { type: 'discard', tile: g.hand.players[seat]!.drawn! });
      else if (options.kind === 'claim') g.act(seat, { type: 'pass' });
    }
  }
  expect(g.hand.drawn).toBe(152);
  expect(g.hand.tailTaken).toEqual([]);
  expect(g.state.lastResult?.deltas).toEqual([0, 0, 0, 0]);
  expect(g.state.lastResult?.dealerRepeats).toBeFalse();
  replay(g);
});
