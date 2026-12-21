/**
 * The coach and the hover tips may speak only of what the player can see, and what they say has
 * to be true of it. These tests play bot games and hold every sentence to the table as the seat
 * sees it: the same seat-0 view with different hidden tiles must get the same advice, and every
 * number and comparison in a sentence is recounted here from the visible tiles alone.
 */
import { describe, expect, test } from 'bun:test';
import { Game, kindOf, parseKinds, projectView, Rng, stackWall, VARIANT_LIST, waitOutlook, type PlayerView, type RulesetConfig, type Seat, type TileId } from '@mahjong/engine';
import { decide, PERSONAS } from '@mahjong/ai';
import { discardField, discardHint, winningLeft } from '../src/state/hints.ts';
import { advise } from '../src/tutorial/coach.ts';

const nameOf = (s: Seat) => PERSONAS[s]!.name;

/** Copies of each kind not in view, counted the long way from the view alone. */
function unseenFrom(view: PlayerView): number[] {
  const ids = new Set<TileId>([...view.hand, ...(view.drawn !== null ? [view.drawn] : []), ...view.doraIndicators]);
  for (const p of view.players) {
    for (const d of p.discards) if (!d.claimed) ids.add(d.tile);
    for (const m of p.melds) for (const t of m.tiles) ids.add(t);
    if (p.winTile !== null) ids.add(p.winTile);
  }
  const n = new Array<number>(34).fill(4);
  for (const t of ids) if (t < 136) n[kindOf(t)]!--;
  return n;
}

/** The tiles a sentence shows, as kinds: "[5p] [9s]" → [13, 26]. */
const kindsIn = (text: string): number[] => [...text.matchAll(/\[([^\]]+)\]/g)].flatMap((m) => parseKinds(m[1]!));

/** Every decision seat 0 meets in a few bot games, with the coach's advice for it. */
function* decisions(variant: RulesetConfig['variant'], games: number): Generator<{ view: PlayerView; say: string; tile?: TileId }> {
  for (let gi = 0; gi < games; gi++) {
    const g = Game.create({ variant, opts: variant === 'sichuan' ? {} : { length: 'east' } }, `facts-${variant}-${gi}`);
    const rng = new Rng(`facts-${gi}`);
    g.start();
    for (let guard = 0; guard < 20000 && !g.over; guard++) {
      const d = g.decisions()[0]!;
      const view = projectView(g, d.seat);
      if (d.seat === 0) {
        const a = advise(view, nameOf);
        if (a) yield { view, say: a.say, ...(a.tile !== undefined ? { tile: a.tile } : {}) };
      }
      g.act(d.seat, decide(view, PERSONAS[d.seat]!, () => rng.next()));
    }
  }
}

describe('what the coach says is true of the visible table', () => {
  for (const v of VARIANT_LIST) {
    test(v.id, () => {
      let checked = 0;
      for (const { view, say, tile } of decisions(v.id, 4)) {
        const unseen = unseenFrom(view);
        const o = view.options!;

        // a tile it points at is one the engine would let you discard
        if (tile !== undefined) expect(o.kind === 'turn' && (o.discard.includes(tile) || o.riichi.includes(tile))).toBe(true);

        // "you are ready, waiting on ▢ ▢ (N unseen)": those are the waits, they can win, and N
        // is the count of winning copies not on the table
        const ready = say.match(/you are ready, waiting on ((?:\[[^\]]+\] ?)+)\((\d+) unseen\)/);
        if (ready && tile !== undefined) {
          const rest = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((t) => t !== tile && t < 136);
          const riichi = say.startsWith('Declare riichi');
          const outlook = waitOutlook(view, rest, riichi ? { riichi: true } : {});
          expect(kindsIn(ready[1]!)).toEqual(outlook.map((w) => w.kind));
          expect(outlook.some((w) => w.ron || w.tsumo)).toBe(true);
          const winning = outlook.filter((w) => w.ron || w.tsumo).reduce((a, w) => a + unseen[w.kind]!, 0);
          expect(Number(ready[2])).toBe(winning);
          checked++;
        }

        // "No other discard leaves more winning tiles": try every other discard
        if (say.includes('No other discard leaves more winning tiles') && tile !== undefined && o.kind === 'turn') {
          const riichi = say.startsWith('Declare riichi');
          const mine = winningLeft(discardHint(view, tile, { riichi })!);
          for (const t of riichi ? o.riichi : o.discard) {
            const h = discardHint(view, t, { riichi });
            if (h && h.shanten === 0 && h.ways !== 'none') expect(winningLeft(h)).toBeLessThanOrEqual(mine);
          }
          expect(discardField(view, { riichi })!.readyChoices).toBeGreaterThan(1);
          checked++;
        }

        // "the hardest to match" / "none ... is harder": compare with every other single tile
        const hardest = say.includes('this is the hardest to match');
        const tied = say.includes('none of your single tiles is harder to match');
        if ((hardest || tied) && tile !== undefined) {
          const held = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((t) => t < 136).map(kindOf);
          const singles = [...new Set(held)].filter((k) => held.filter((x) => x === k).length === 1 && k !== kindOf(tile));
          for (const k of singles) {
            if (hardest) expect(unseen[kindOf(tile)]!).toBeLessThan(unseen[k]!);
            else expect(unseen[kindOf(tile)]!).toBeLessThanOrEqual(unseen[k]!);
          }
          checked++;
        }

        // "N more copies are unseen", "only one more copy is unseen", "no more copies are unseen"
        const copies = say.match(/(\d+) more copies are unseen|only one more copy is unseen|no more copies are unseen|none left to find/);
        if (copies && tile !== undefined) {
          const n = copies[1] ? Number(copies[1]) : copies[0].startsWith('only one') ? 1 : 0;
          expect(unseen[kindOf(tile)]).toBe(n);
          checked++;
        }

        // "it is safe": only said where a discarded tile is proof, and the player it names threw it
        // or let it pass after their riichi
        if (say.includes('and it is safe:') && tile !== undefined) {
          expect(v.id).toBe('riichi');
          const k = kindOf(tile);
          for (const p of view.players) {
            if (p.seat === view.seat || !say.includes(nameOf(p.seat))) continue;
            const own = p.discards.some((d) => kindOf(d.tile) === k);
            const since = p.riichi ? p.discards[p.riichi.discardIndex]!.seq : Infinity;
            const passed = view.players.some((q) => q.seat !== p.seat && q.discards.some((d) => d.seq > since && kindOf(d.tile) === k));
            expect(own || passed).toBe(true);
          }
          checked++;
        }

        // a riichi it names has been declared; sets it counts are on the table
        for (const p of view.players) {
          if (p.seat === view.seat) continue;
          const name = nameOf(p.seat);
          // "A and B have declared riichi": everyone named before the verb has
          const declared = say.match(/^[^:]*: ([^.]*?) ha(?:s|ve) declared riichi/)?.[1] ?? '';
          if (declared.includes(name)) expect(p.riichi).not.toBeNull();
          const sets = say.match(new RegExp(`${name} has (two|three|four) sets showing`));
          if (sets) expect(p.melds.filter((m) => m.type !== 'ankan').length).toBe(['two', 'three', 'four'].indexOf(sets[1]!) + 2);
        }
      }
      expect(checked).toBeGreaterThan(10);
    });
  }
});

describe('advice does not change with tiles the player cannot see', () => {
  // the dealer's first decision: nothing is on the table yet but their own hand (and the dora
  // indicator, which is pinned), so every other tile is hidden
  const cases: { config: RulesetConfig; hand: string; draw: string }[] = [
    { config: { variant: 'riichi', opts: {} }, hand: '1m6m8m3p5p6p9p4s5s8s8s1z5z', draw: '7z' },
    { config: { variant: 'riichi', opts: {} }, hand: '111m456p789s99m23s', draw: '4z' },
    { config: { variant: 'hk', opts: {} }, hand: '2256m356p3568s55z', draw: '8m' },
    { config: { variant: 'shanghai', opts: {} }, hand: '135689m14p129s47z', draw: '7p' },
    { config: { variant: 'sichuan', opts: { exchangeThree: false } }, hand: '134455678m5778p', draw: '6p' },
  ];
  for (const c of cases) {
    test(`${c.config.variant}: ${c.hand}`, () => {
      const seen: string[] = [];
      for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
        const wall = stackWall(c.config, { hands: [c.hand], draws: c.draw, ...(c.config.variant === 'riichi' ? { dora: '2z' } : {}) }, { seed });
        const g = Game.create(c.config, seed, { walls: [wall] });
        g.start();
        if (c.config.variant === 'sichuan') {
          for (const { seat } of g.decisions()) g.act(seat, { type: 'dingque', suit: 2 });
        }
        const view = projectView(g, 0);
        const o = view.options!;
        if (o.kind !== 'turn') throw new Error('expected discard options');
        const tips = o.discard.map((t) => JSON.stringify(discardHint(view, t))).join('|');
        seen.push(`${advise(view, nameOf)?.say}#${tips}#${JSON.stringify(discardField(view))}`);
      }
      // six different arrangements of everything hidden, one answer
      expect(new Set(seen).size).toBe(1);
    });
  }
});
