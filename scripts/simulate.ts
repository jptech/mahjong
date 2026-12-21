/**
 * Bot-vs-bot simulation. Usage: bun scripts/simulate.ts [variant] [games] [preset-opts-json]
 * Reports per-hand outcome statistics and timing; exits non-zero on any engine error.
 */
import { Game, projectView, Rng, VARIANT_LIST, type VariantId } from '@mahjong/engine';
import { decide, PERSONAS } from '@mahjong/ai';

const variants = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2] as VariantId] : VARIANT_LIST.map((v) => v.id);
const games = Number(process.argv[3] ?? 4);
const extra = process.argv[4] ? JSON.parse(process.argv[4]) : {};

for (const variant of variants) {
  const stats = { hands: 0, wins: 0, tsumo: 0, ron: 0, draws: 0, aborts: 0, calls: 0, riichi: 0, decisions: 0, ms: 0, titles: new Map<string, number>(), deltas: [0, 0, 0, 0] };
  const seats = [PERSONAS[0]!, PERSONAS[1]!, PERSONAS[2]!, PERSONAS[3]!];
  const t0 = performance.now();
  for (let gi = 0; gi < games; gi++) {
    const opts = variant === 'riichi' ? { length: 'east', ...extra } : variant === 'sichuan' ? { ...extra } : { length: 'east', ...extra };
    const g = Game.create({ variant, opts }, `sim-${variant}-${gi}`);
    const rng = new Rng(`bots-${gi}`);
    const start = g.state.points.slice();
    for (const e of g.start()) void e;
    let guard = 0;
    while (!g.over) {
      const ds = g.decisions();
      const d = ds[0]!;
      const view = projectView(g, d.seat);
      const t = performance.now();
      const a = decide(view, seats[d.seat]!, () => rng.next());
      stats.ms += performance.now() - t;
      stats.decisions++;
      if (a.type === 'pon' || a.type === 'chi' || a.type === 'minkan') stats.calls++;
      if (a.type === 'discard' && a.riichi) stats.riichi++;
      for (const e of g.act(d.seat, a)) {
        if (e.type === 'handEnd') {
          stats.hands++;
          const r = e.result;
          if (r.kind === 'abortive') stats.aborts++;
          else if (r.wins.length === 0) stats.draws++;
          for (const w of r.wins) {
            stats.wins++;
            w.tsumo ? stats.tsumo++ : stats.ron++;
            stats.titles.set(w.evaluation.title, (stats.titles.get(w.evaluation.title) ?? 0) + 1);
          }
        }
      }
      if (++guard > 100000) throw new Error('runaway');
    }
    g.state.points.forEach((p, i) => (stats.deltas[i]! += p - start[i]!));
  }
  const top = [...stats.titles.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}:${v}`).join(', ');
  console.log(`\n[${variant}] games=${games} hands=${stats.hands} wins=${stats.wins} (tsumo ${stats.tsumo}, ron ${stats.ron}) draws=${stats.draws} aborts=${stats.aborts}`);
  console.log(`  calls=${stats.calls} riichi=${stats.riichi} decisions=${stats.decisions} avg decide=${(stats.ms / stats.decisions).toFixed(2)}ms total=${((performance.now() - t0) / 1000).toFixed(1)}s`);
  console.log(`  win rate/hand=${(stats.wins / stats.hands).toFixed(2)}  seat deltas(${seats.map((s) => s.id).join('/')})=${stats.deltas.join(' / ')}`);
  console.log(`  titles: ${top}`);
}
