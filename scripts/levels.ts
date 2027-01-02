/**
 * How much the difficulty levels matter. Usage: bun scripts/levels.ts [variant|all] [matches]
 * One steady player of full skill, moving around the table, against a cast at each level. An equal
 * table gives the steady player 25% of the wins (33% in Sanma).
 */
import { Game, projectView, Rng, seatCount, VARIANT_LIST } from '@mahjong/engine';
import { atLevel, decide, LEVELS, persona, type Persona } from '@mahjong/ai';

const target = process.argv[2] ?? 'all';
const matches = Number(process.argv[3] ?? 40);
const variants = VARIANT_LIST.filter((v) => target === 'all' || target === v.id);
if (!variants.length) throw new Error(`Unknown ruleset: ${target}`);
if (!Number.isSafeInteger(matches) || matches < 1) throw new Error('Expected a positive number of matches');

const steady = persona('owl');
const CAST = ['fox', 'tiger', 'crane'];

for (const v of variants) {
  const opts: Record<string, string> = v.optionDefs.some((d) => d.key === 'length') ? { length: 'east' } : {};
  const seats = seatCount({ variant: v.id, opts });
  for (const { id: level } of LEVELS) {
    let hands = 0, draws = 0, wins = 0, mine = 0, fed = 0, first = 0, turns = 0;
    for (let i = 0; i < matches; i++) {
      const me = i % seats;
      const cast = CAST.map((p) => atLevel(persona(p), level));
      const table: Persona[] = Array.from({ length: seats }, (_, s) => (s === me ? steady : cast.pop()!));
      // the same walls at every level, each played once from every seat
      const g = Game.create({ variant: v.id, opts }, `levels-${Math.floor(i / seats)}`);
      const rng = new Rng(`levels-${i}`);
      g.start();
      while (!g.over) {
        const d = g.decisions()[0]!;
        const action = decide(projectView(g, d.seat), table[d.seat]!, () => rng.next());
        if (action.type === 'discard') turns++;
        for (const e of g.act(d.seat, action)) {
          if (e.type !== 'handEnd') continue;
          hands++;
          if (!e.result.wins.length) draws++;
          for (const w of e.result.wins) {
            wins++;
            if (w.seat === me) mine++;
            else if (!w.tsumo && w.from === me) fed++;
          }
        }
      }
      const p = g.state.points;
      if (p.every((x, s) => s === me || x < p[me]!)) first++;
    }
    const pct = (n: number, of: number) => `${((100 * n) / Math.max(1, of)).toFixed(0)}%`.padStart(4);
    console.log(`${v.id.padEnd(10)} ${level.padEnd(7)} wins ${pct(mine, wins)} of hands won, first place ${pct(first, matches)}, draws ${pct(draws, hands)}, discards/hand ${(turns / hands).toFixed(0)}, hands ${hands}`);
  }
}
