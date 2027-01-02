/**
 * Prints the practice coach's advice for seat 0 across bot games, to read the wording in bulk.
 *
 *   bun packages/client/test/advice-sample.ts [games]            one sentence per kind of reason
 *   bun packages/client/test/advice-sample.ts [games] --hands    each kind with the hand it was said of
 *   bun packages/client/test/advice-sample.ts [games] --hands --grep "Seven Pairs"
 *   bun packages/client/test/advice-sample.ts [games] --zh       in Chinese
 *
 * With --hands every line shows what the player could see: the hand (drawn tile after "+"), melds,
 * their own discards and who is threatening. Read the advice against that, never against anything
 * hidden.
 */
import { Game, kindOf, kindToString, projectView, Rng, VARIANT_LIST, type PlayerView, type TileId } from '@mahjong/engine';
import { decide, PERSONAS } from '@mahjong/ai';
import { setLang } from '../src/i18n/index.ts';
import { personaName } from '../src/state/people.ts';
import { advise } from '../src/tutorial/coach.ts';

const args = process.argv.slice(2);
const games = Number(args.find((a) => /^\d+$/.test(a)) ?? 2);
const hands = args.includes('--hands');
if (args.includes('--zh')) setLang('zh');
const grep = args.includes('--grep') ? args[args.indexOf('--grep') + 1] : undefined;
const only = args.includes('--variant') ? args[args.indexOf('--variant') + 1] : undefined;

/** Tiles as compact notation: 123m45p7z. */
function notation(tiles: readonly TileId[]): string {
  const ks = tiles.filter((t) => t >= 0).map(kindOf).sort((a, b) => a - b);
  let out = '';
  for (let i = 0; i < ks.length; i++) {
    const s = kindToString(ks[i]!);
    const next = ks[i + 1] !== undefined ? kindToString(ks[i + 1]!) : '';
    out += s[0];
    if (next.slice(-1) !== s.slice(-1)) out += s.slice(-1);
  }
  return out;
}

function context(view: PlayerView): string {
  const me = view.players[view.seat!]!;
  const parts = [`hand ${notation(view.hand)}${view.drawn !== null ? ` + ${notation([view.drawn])}` : ''}`];
  if (me.flowers.length) parts.push(`set aside ${notation(me.flowers)}`);
  if (me.melds.length) parts.push(`melds ${me.melds.map((m) => `${m.type}:${notation(m.tiles)}`).join(' ')}`);
  if (me.discards.length) parts.push(`discarded ${me.discards.map((d) => notation([d.tile])).join('')}`);
  if (view.claimTile !== null) parts.push(`offered ${notation([view.claimTile])}`);
  if (view.doraIndicators.length) parts.push(`dora ind. ${notation(view.doraIndicators)}`);
  if (me.missingSuit !== null) parts.push(`missing ${'mps'[me.missingSuit]}`);
  for (const p of view.players) {
    if (p.seat === view.seat) continue;
    const open = p.melds.filter((m) => m.type !== 'ankan');
    if (p.riichi || open.length >= 2) parts.push(`${PERSONAS[p.seat]!.name}: ${p.riichi ? 'riichi ' : ''}${open.map((m) => notation(m.tiles)).join(' ')} discards ${p.discards.map((d) => notation([d.tile])).join('')}`);
  }
  parts.push(`${view.wall.remaining} left`);
  return parts.join(' | ');
}

const seen = new Map<string, { say: string; ctx: string }>();
let count = 0;
for (const v of VARIANT_LIST) {
  if (only && v.id !== only) continue;
  for (let gi = 0; gi < games; gi++) {
    const g = Game.create({ variant: v.id, opts: v.id === 'sichuan' ? {} : { length: 'east' } }, `adv-${v.id}-${gi}`);
    const rng = new Rng(`adv-${gi}`);
    for (const e of g.start()) void e;
    let guard = 0;
    while (!g.over && guard++ < 20000) {
      const d = g.decisions()[0]!;
      const view = projectView(g, d.seat);
      if (d.seat === 0) {
        const adv = advise(view, (s) => personaName(PERSONAS[s]!.id));
        if (adv) {
          count++;
          // group by the sentence with tiles and numbers blanked out
          const shape = `${v.id}: ` + adv.say.replace(/\[[^\]]+\]/g, '▢').replace(/\d+/g, 'N');
          if (!seen.has(shape)) seen.set(shape, { say: `${v.id}: ${adv.say}`, ctx: context(view) });
        }
      }
      for (const e of g.act(d.seat, decide(view, PERSONAS[d.seat]!, () => rng.next()))) void e;
    }
  }
}
console.log(`${count} pieces of advice, ${seen.size} shapes\n`);
for (const s of seen.values()) {
  if (grep && !s.say.includes(grep)) continue;
  console.log('- ' + s.say);
  if (hands) console.log('    ' + s.ctx);
}
