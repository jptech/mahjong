/**
 * Prints the practice coach's advice for seat 0 across bot games, one sentence per kind of reason,
 * to read the wording in bulk. Usage: bun packages/client/test/advice-sample.ts [games]
 */
import { Game, projectView, Rng, VARIANT_LIST } from '@mahjong/engine';
import { decide, PERSONAS } from '@mahjong/ai';
import { advise } from '../src/tutorial/coach.ts';

const games = Number(process.argv[2] ?? 2);
const seen = new Map<string, string>();
let count = 0;
for (const v of VARIANT_LIST) {
  for (let gi = 0; gi < games; gi++) {
    const g = Game.create({ variant: v.id, opts: v.id === 'sichuan' ? {} : { length: 'east' } }, `adv-${v.id}-${gi}`);
    const rng = new Rng(`adv-${gi}`);
    for (const e of g.start()) void e;
    let guard = 0;
    while (!g.over && guard++ < 20000) {
      const d = g.decisions()[0]!;
      const view = projectView(g, d.seat);
      if (d.seat === 0) {
        const adv = advise(view, (s) => PERSONAS[s]!.name);
        if (adv) {
          count++;
          // group by the sentence with tiles and numbers blanked out
          const shape = `${v.id}: ` + adv.say.replace(/\[[^\]]+\]/g, '▢').replace(/\d+/g, 'N');
          if (!seen.has(shape)) seen.set(shape, `${v.id}: ${adv.say}`);
        }
      }
      for (const e of g.act(d.seat, decide(view, PERSONAS[d.seat]!, () => rng.next()))) void e;
    }
  }
}
console.log(`${count} pieces of advice, ${seen.size} shapes\n`);
for (const s of seen.values()) console.log('- ' + s);
