/** Difficulty: a level changes how well the cast plays, never who they are or what they may see. */
import { describe, expect, test } from 'bun:test';
import { Game, projectView, Rng, stackWall, type RulesetConfig, type VariantId } from '@mahjong/engine';
import { atLevel, decide, LEVELS, lapses, persona, PERSONAS, type Level } from '../src/index.ts';

const owl = persona('owl');

/** The share of all wins that go to one full-skill player at a table of the given level. */
function steadyShare(variant: VariantId, level: Level, matches: number): number {
  const config: RulesetConfig = { variant, opts: { length: 'east' } };
  let wins = 0;
  let mine = 0;
  for (let i = 0; i < matches; i++) {
    const me = i % 4;
    const cast = ['fox', 'tiger', 'crane'].map((p) => atLevel(persona(p), level));
    const table = [0, 1, 2, 3].map((s) => (s === me ? owl : cast.pop()!));
    const g = Game.create(config, `level-${i >> 2}`);
    const rng = new Rng(`level-${i}`);
    g.start();
    while (!g.over) {
      const d = g.decisions()[0]!;
      for (const e of g.act(d.seat, decide(projectView(g, d.seat), table[d.seat]!, () => rng.next()))) {
        if (e.type !== 'handEnd') continue;
        wins += e.result.wins.length;
        mine += e.result.wins.filter((w) => w.seat === me).length;
      }
    }
  }
  return mine / wins;
}

describe('levels', () => {
  test('a level moves skill alone, and keeps the order of the cast', () => {
    for (const p of PERSONAS) {
      const [easy, normal, hard] = LEVELS.map((l) => atLevel(p, l.id));
      expect({ ...easy, skill: p.skill }).toEqual(p);
      expect(easy!.skill).toBeLessThan(normal!.skill);
      expect(normal!.skill).toBeLessThan(hard!.skill);
    }
    for (const { id } of LEVELS) expect(atLevel(persona('owl'), id).skill).toBeGreaterThan(atLevel(persona('redpanda'), id).skill);
  });

  test('without a level, or with an unknown one, the house plays its best', () => {
    expect(atLevel(owl, undefined)).toEqual(atLevel(owl, 'hard'));
    expect(atLevel(owl, 'impossible' as Level)).toEqual(atLevel(owl, 'hard'));
    expect(lapses(atLevel(owl, 'hard').skill)).toEqual({ misread: 0, overlook: 0, notice: 1 });
  });

  test('full skill reads the same hand the same way, whatever the dice say', () => {
    for (const variant of ['hk', 'riichi', 'american'] as const) {
      const g = Game.create({ variant, opts: {} }, 'same');
      g.start();
      const view = projectView(g, g.decisions()[0]!.seat);
      const moves = [0.01, 0.5, 0.99].map((x) => decide(view, owl, () => x));
      expect(moves[1]).toEqual(moves[0]!);
      expect(moves[2]).toEqual(moves[0]!);
    }
  });

  test('the easiest player still takes every win on offer', () => {
    const weakest = { ...persona('redpanda'), skill: 0 };
    const config: RulesetConfig = { variant: 'hk', opts: { minFaan: 0 } };
    const table = (hands: (string | null)[]) => {
      const g = Game.create(config, 'win', { walls: [stackWall(config, { hands, draws: '1z' }, { seed: 'win' })] });
      g.start();
      return g;
    };
    const self = projectView(table(['123m456p789s1122z']), 0);
    const g = table([null, '123m456p789s1122z']);
    g.act(0, { type: 'discard', tile: projectView(g, 0).drawn! });
    const claim = projectView(g, 1);
    for (let i = 0; i < 50; i++) {
      const rng = new Rng(`win-${i}`);
      expect(decide(self, weakest, () => rng.next())).toEqual({ type: 'tsumo' });
      expect(decide(claim, weakest, () => rng.next())).toEqual({ type: 'ron' });
    }
  });

  test('each level is harder than the one before', () => {
    const [easy, normal, hard] = LEVELS.map((l) => steadyShare('taiwan', l.id, 32));
    expect(easy!).toBeGreaterThan(normal! + 0.05);
    expect(normal!).toBeGreaterThan(hard! + 0.03);
    expect(hard!).toBeLessThan(0.34);
  }, 120_000); // 96 matches: seconds on a laptop, more than half a minute on GitHub's machine
});
