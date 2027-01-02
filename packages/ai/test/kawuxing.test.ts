/** House players at a table where hands can be laid open: what they show, and what they refuse to throw. */
import { expect, test } from 'bun:test';
import { Game, kindOf, parseKinds, projectView, Rng, stackWall, type Action, type OptionValue } from '@mahjong/engine';
import { atLevel, decide, LEVELS, openWaits, PERSONAS, seenCounts } from '../src/index.ts';

const IDLE = ['124689p13579s67z', '135678p35689s67z'];
/** What a house player does with this hand after drawing a 9 of Bamboo it has no use for. */
function opening(hand: string, opts: Record<string, OptionValue> = {}): Action {
  const config = { variant: 'kawuxing', opts } as const;
  const g = Game.create(config, 'open', { walls: [stackWall(config, { hands: [hand], draws: '9s' })] });
  g.start();
  return decide(projectView(g, 0), { ...PERSONAS[0]!, riichi: 0.7 }, () => 0.5);
}

test('a wide wait is laid open; a narrow one, or a hand already at the limit, stays closed', () => {
  const nine: Action = { type: 'discard', tile: expect.any(Number) };
  // 1, 4 and 7 of Bamboo
  expect(opening('22789p23456888s')).toEqual({ ...nine, reveal: true });
  // only the 3 of Dots
  expect(opening('12789p11234678s')).toEqual(nine);
  // three dragon pungs are worth the whole limit as they are, and more only where the limit is higher
  expect(opening('45p11s555666777z')).toEqual(nine);
  expect(opening('45p11s555666777z', { cap: 32 })).toEqual({ ...nine, reveal: true });
});

test('nobody throws into an open wait while another tile would do, at any level', () => {
  let chances = 0;
  for (const level of LEVELS) for (const seed of ['a', 'b', 'c', 'd']) {
    const g = Game.create({ variant: 'kawuxing', opts: { hands: 8 } }, `open-${seed}`);
    const rng = new Rng(seed);
    g.start();
    while (!g.over) {
      const { seat, options } = g.decisions()[0]!;
      const view = projectView(g, seat);
      const a = decide(view, atLevel(PERSONAS[seat]!, level.id), () => rng.next());
      if (a.type === 'discard' && options.kind === 'turn') {
        const waits = openWaits(view);
        if (waits.size) {
          const safe = options.discard.some((t) => !waits.has(kindOf(t)));
          chances++;
          if (safe) expect(waits.has(kindOf(a.tile))).toBe(false);
        }
      }
      g.act(seat, a);
    }
  }
  expect(chances).toBeGreaterThan(200);
});

test('an open hand counts as seen, and the tile drawn since does not', () => {
  const config = { variant: 'kawuxing', opts: {} } as const;
  const g = Game.create(config, 'seen', { walls: [stackWall(config, { hands: ['45789p11234678s', ...IDLE], draws: '5z7z7z9s' })] });
  g.start();
  const before = seenCounts(projectView(g, 1)).unseen;
  const throws = (seat: number, k: string, reveal: boolean) => {
    const tile = g.hand.players[seat]!.hand.find((t) => kindOf(t) === parseKinds(k)[0])!;
    g.act(seat, { type: 'discard', tile, ...(reveal ? { reveal } : {}) });
    while (g.hand.phase.t === 'claim') g.act(g.decisions()[0]!.seat, { type: 'pass' });
  };
  throws(0, '5z', true);
  const after = seenCounts(projectView(g, 1)).unseen;
  const shown = (k: string) => before[parseKinds(k)[0]!]! - after[parseKinds(k)[0]!]!;
  expect(['4p', '1s', '5z'].map(shown)).toEqual([1, 2, 1]);
  throws(1, '7z', false);
  throws(2, '7z', false);
  // seat 0 has drawn the 9 of Bamboo: nobody else can know
  expect(seenCounts(projectView(g, 1)).unseen[parseKinds('9s')[0]!]).toBe(after[parseKinds('9s')[0]!]);
});
