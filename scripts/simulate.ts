/**
 * Bot-vs-bot simulation. Usage: bun scripts/simulate.ts [variant|all] [games] [opts-json] [level]
 * or, for a full match on every preset and match format: bun scripts/simulate.ts presets [games] [variant]
 * Reports per-hand outcome statistics and timing; exits non-zero on any engine error.
 */
import { Game, getVariant, handCap, projectView, Rng, roundsOf, seatCount, VARIANT_LIST } from '@mahjong/engine';
import { atLevel, decide, isLevel, PERSONAS } from '@mahjong/ai';

const target = process.argv[2] ?? 'all';
const presets = target === 'presets';
const only = presets ? process.argv[4] ?? 'all' : target;
const variants = VARIANT_LIST.filter(v => only === 'all' || only === v.id);
if (!variants.length) throw new Error(`Unknown ruleset: ${only}`);
const games = Number(process.argv[3] ?? 4);
if (!Number.isSafeInteger(games) || games < 1) throw new Error('Expected a positive number of games');
const level = process.argv[5] ?? 'hard';
if (!isLevel(level)) throw new Error(`Unknown level: ${level}`);
const extra = !presets && process.argv[4] ? JSON.parse(process.argv[4]) : {};

// Keep the short East-round comparison and its seeds stable. Presets play the full configured length.
const tables = variants.flatMap(v => presets
  ? [...v.presets.map(p => ({ variant: v.id, name: `${v.id}/${p.id}`, opts: p.opts })),
    // the standard format is the default match, which the presets have just played
    ...v.formats.filter(f => Object.keys(f.opts).length).map(f => ({ variant: v.id, name: `${v.id}/${f.id} match`, opts: f.opts }))]
  : [{ variant: v.id, name: v.id, opts: v.optionDefs.some(d => d.key === 'length') ? { length: 'east', ...extra } : extra }]);

for (const { variant, name, opts } of tables) {
  const v = getVariant(variant);
  const seats = PERSONAS.slice(0, seatCount({ variant, opts })).map((p) => atLevel(p, level));
  const stats = { hands: 0, wins: 0, tsumo: 0, ron: 0, draws: 0, aborts: 0, calls: 0, riichi: 0, reveals: 0, decisions: 0, ms: 0, broke: 0, titles: new Map<string, number>(), deltas: seats.map(() => 0) };
  const t0 = performance.now();
  for (let gi = 0; gi < games; gi++) {
    const seed = `sim-${name}-${gi}`;
    const g = Game.create({ variant, opts }, seed);
    const rng = new Rng(`bots-${gi}`);
    const start = g.state.points.slice();
    const total = start.reduce((a, b) => a + b, 0);
    g.start();
    let guard = 0;
    while (!g.over) {
      const ds = g.decisions();
      const d = ds[0]!;
      const view = projectView(g, d.seat);
      const t = performance.now();
      const a = decide(view, seats[d.seat]!, () => rng.next());
      stats.ms += performance.now() - t;
      stats.decisions++;
      if (a.type === 'pon' || a.type === 'chi' || a.type === 'minkan' || a.type === 'expose') stats.calls++;
      if (a.type === 'discard' && a.riichi) stats.riichi++;
      if (a.type === 'discard' && a.reveal) stats.reveals++;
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
      if (g.state.points.reduce((a, b) => a + b, g.state.pot) !== total) {
        throw new Error(`${seed}, action ${guard}: points do not balance`);
      }
      if (++guard > 100000) throw new Error(`${seed}: runaway match`);
    }
    // A match ends when it says it will: on its last hand, or when somebody goes broke.
    const { rules, config, handsPlayed, points } = g.state;
    const broke = !!rules.bust && points.some(p => p < 0);
    const { hands, exact } = v.matchHands(config.opts);
    if (broke) stats.broke++;
    else if (exact ? handsPlayed !== hands : handsPlayed < hands || handsPlayed >= handCap(roundsOf(config.opts))) {
      throw new Error(`${seed}: ended after ${handsPlayed} hands, expected ${exact ? '' : 'at least '}${hands}`);
    }
    if (presets) {
      const replay = Game.replay({ variant, opts }, seed, g.log);
      if (!Bun.deepEquals(replay.state, g.state, true)) throw new Error(`${seed}: replay diverged`);
    }
    g.state.points.forEach((p, i) => (stats.deltas[i]! += p - start[i]!));
  }
  const top = [...stats.titles.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}:${v}`).join(', ');
  console.log(`\n[${name}] games=${games} hands=${stats.hands} wins=${stats.wins} (tsumo ${stats.tsumo}, ron ${stats.ron}) draws=${stats.draws} aborts=${stats.aborts}${stats.broke ? ` ended broke=${stats.broke}` : ''}`);
  console.log(`  calls=${stats.calls} riichi=${stats.riichi}${v.coreRules(opts).reveal ? ` reveals=${stats.reveals}` : ''} decisions=${stats.decisions} avg decide=${(stats.ms / stats.decisions).toFixed(2)}ms total=${((performance.now() - t0) / 1000).toFixed(1)}s`);
  console.log(`  win rate/hand=${(stats.wins / stats.hands).toFixed(2)}  seat deltas(${seats.map((s) => s.id).join('/')})=${stats.deltas.join(' / ')}`);
  console.log(`  titles: ${top}`);
}
