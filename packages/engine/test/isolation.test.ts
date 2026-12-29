/** Actions, projections and earlier events must stay independent of later play. */
import { expect, test } from 'bun:test';
import { Game, IllegalActionError, projectView, stackWall, type RulesetConfig } from '../src/index.ts';

const config: RulesetConfig = { variant: 'riichi', opts: {} };
const seed = 'pending claims';

test('a submitted claim stays fixed while the other seats decide', () => {
  const wall = stackWall(config, { hands: [null, '23m', '11m'], draws: '1m' });
  const g = Game.create(config, seed, { walls: [wall] });
  g.start();
  g.act(0, { type: 'discard', tile: g.hand.players[0]!.drawn! });
  const o = projectView(g, 2).options;
  if (o?.kind !== 'claim') throw new Error('Expected pon');
  const tiles = o.pon[0]!;
  const pair = tiles.slice();
  g.act(2, { type: 'pon', tiles });
  expect(g.hand.phase.t).toBe('claim');
  tiles[0] = g.hand.players[2]!.hand.find(t => !pair.includes(t))!;
  for (const { seat } of g.decisions()) g.act(seat, { type: 'pass' });
  expect(g.hand.players[2]!.melds[0]!.tiles).toContain(pair[0]!);
  expect(g.state).toStrictEqual(Game.replay(config, seed, g.log, { walls: [wall] }).state);
});

test('editing a view or a decision cannot change the table or authorize a move', () => {
  const g = Game.create(config, seed);
  const start = g.start().find(e => e.type === 'handStart')!;
  const before = structuredClone(g.state);
  const view = projectView(g, 0);
  if (view.options?.kind !== 'turn') throw new Error('Expected turn');
  view.config.opts.redFives = false;
  view.wall.dice[0] = 0;
  start.dice[1] = 0;
  view.options.tsumo = true;
  const direct = g.decisions()[0]!.options;
  if (direct.kind !== 'turn') throw new Error('Expected turn');
  direct.kyuushu = true;
  expect(g.state).toStrictEqual(before);
  expect(g.optionsFor(0)).toMatchObject({ tsumo: false, kyuushu: false });
  expect(() => g.act(0, { type: 'kyuushu' })).toThrow(IllegalActionError);
  expect(g.log).toHaveLength(0);
});

test('acknowledging the last result keeps its label and cannot alter scoring history', () => {
  const config: RulesetConfig = { variant: 'american', opts: { hands: 1 } };
  const wall = stackWall(config, { hands: ['333m333p333s12f11z'], draws: '1j' });
  const g = Game.create(config, seed, { walls: [wall] });
  g.start();
  const events = g.act(0, { type: 'tsumo' });
  const end = projectView(g, null);
  expect(end.handLabel).toBe('Hand 1');
  end.lastResult!.points[0] = -1;
  events.find(e => e.type === 'handEnd')!.result.wins.length = 0;
  for (const { seat } of g.decisions()) g.act(seat, { type: 'continue' });
  const final = projectView(g, 0);
  expect(final.handLabel).toBe(end.handLabel);
  expect(final.lastResult!.points).toEqual(g.state.points);
  expect(final.lastResult!.wins).toHaveLength(1);
  final.standings!.length = 0;
  expect(g.state.standings).toHaveLength(4);
});
