/** Restoring a snapshot must resume the same shuffle, rolls and simultaneous choices. */
import { describe, expect, test } from 'bun:test';
import { Game, Rng, stackWall, type Action, type RulesetConfig } from '../src/index.ts';

describe('snapshot determinism', () => {
  test('RNG state points at the next output', () => {
    const r = new Rng('repeat');
    r.next();
    const other = new Rng(r.state);
    expect(other.nextU32()).toBe(r.nextU32());
  });

  test('a fresh match still deals the original seed order', () => {
    const g = Game.create({ variant: 'riichi', opts: {} }, 'restored');
    g.start();
    expect(g.hand.wall.slice(0, 10)).toEqual([99, 97, 10, 27, 75, 5, 96, 59, 95, 119]);
    expect(g.hand.dice).toEqual([6, 6]);
  });

  test('snapshots at the first decision and after a decision deal the same next hand', () => {
    const config: RulesetConfig = { variant: 'riichi', opts: {} };
    const wall = stackWall(config, { hands: ['19m19p19s1234567z'] });
    const original = Game.create(config, 'resume', { walls: [wall] });
    original.start();
    const initial = Game.restore(original.state);
    for (const g of [initial, original]) g.act(0, { type: 'kyuushu' });
    const later = Game.restore(original.state);
    for (const g of [initial, later, original]) {
      for (let seat = 0; seat < 4; seat++) g.act(seat, { type: 'continue' });
    }
    expect(initial.state).toEqual(original.state);
    expect(later.state).toEqual(original.state);
    expect(Game.replay(config, 'resume', original.log, { walls: [wall] }).state).toEqual(original.state);
  });

  test('restoring mid-exchange preserves the random direction', () => {
    const config: RulesetConfig = { variant: 'sichuan', opts: {} };
    const wall = stackWall(config, { hands: ['123m', '123m', '123m', '123m'] });
    const g = Game.create(config, 'exchange', { walls: [wall] });
    g.start();
    function pick(seat: number): Action {
      const hand = g.hand.players[seat]!.hand;
      return { type: 'exchange', tiles: [hand[0]!, hand[1]!, hand[2]!] };
    }
    g.act(0, pick(0));
    const other = Game.restore(g.state);
    for (const seat of [1, 2, 3]) {
      const action = pick(seat);
      expect(other.act(seat, action)).toEqual(g.act(seat, action));
    }
    expect(other.state).toEqual(g.state);
  });
});
