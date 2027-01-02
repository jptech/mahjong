/**
 * The coach and the hover tips may speak only of what the player can see, and what they say has
 * to be true of it. These tests play bot games and hold every sentence to the table as the seat
 * sees it: the same seat-0 view with different hidden tiles must get the same advice, and every
 * number and comparison in a sentence is recounted here from the visible tiles alone.
 */
import { describe, expect, test } from 'bun:test';
import { Game, getVariant, isBonusId, kindOf, parseKinds, projectView, Rng, stackWall, VARIANT_LIST, waitOutlook, type PlayerView, type RulesetConfig, type Seat, type TileId } from '@mahjong/engine';
import { decide, PERSONAS, seenCounts } from '@mahjong/ai';
import { discardField, discardHint, winningLeft } from '../src/state/hints.ts';
import { advise } from '../src/tutorial/coach.ts';

const nameOf = (s: Seat) => PERSONAS[s]!.name;

/** Copies of each kind not in view, counted the long way from the view alone. */
function unseenFrom(view: PlayerView): number[] {
  const ids = new Set<TileId>([...view.hand, ...(view.drawn !== null ? [view.drawn] : []), ...view.doraIndicators]);
  if (view.wild?.indicator) ids.add(view.wild.indicator.tile);
  for (const p of view.players) {
    p.flowers.forEach(t => ids.add(t));
    for (const d of p.discards) if (!d.claimed) ids.add(d.tile);
    for (const m of p.melds) for (const t of m.tiles) ids.add(t);
    if (p.winTile !== null) ids.add(p.winTile);
    for (const t of p.reveal?.tiles ?? []) ids.add(t);
  }
  const n = new Array<number>(34).fill(4);
  const rules = getVariant(view.variant).coreRules(view.config.opts);
  if (rules.cardHand) n.push(8, 0, 0, 0, 0, 0, 0, 0, 8);
  if (!rules.honors) n.fill(0, 27);
  for (const k of rules.excludedKinds ?? []) n[k] = 0;
  for (const t of ids) if (t >= 0 && (rules.cardHand || t < 136)) n[isBonusId(t) ? 34 : kindOf(t)]!--;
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

        expect(seenCounts(view).unseen).toEqual(unseen);
        if (v.card) {
          const a = advise(view, nameOf)!;
          if (o.kind === 'exchange') {
            if (a.count !== undefined) expect(a.count).toBeWithin(0, o.count + 1);
            else {
              expect(a.exchange!.length).toBeWithin(o.count - (o.charleston?.blind ?? 0), o.count + 1);
              for (const t of a.exchange!) {
                expect([...view.hand, view.drawn]).toContain(t);
                expect(kindOf(t)).not.toBe(42);
              }
            }
          }
          if (a.action === 'redeem') expect(o.kind === 'turn' && o.redeem?.some(({ tile, joker }) => a.callTiles?.[0] === tile && a.callTiles[1] === joker)).toBe(true);
          if (a.action === 'expose' && o.kind === 'claim') expect(o.expose).toContainEqual(a.callTiles!);
          if (tile !== undefined && say.includes('Win on ')) {
            const waits = waitOutlook(view, [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter(t => t !== tile));
            const live = waits.filter(w => unseen[w.kind] && (w.tsumo || w.ron));
            expect(kindsIn(say.split('Win on ')[1]!)).toEqual(live.filter(w => w.kind < 34).map(w => w.kind));
            expect(say.includes('any flower')).toBe(live.some(w => w.kind === 34));
            expect(say.includes('self-drawn joker')).toBe(live.some(w => w.kind === 42));
          }
          checked++;
        }

        // a tile it points at is one the engine would let you discard
        if (tile !== undefined) expect(o.kind === 'turn' && (o.discard.includes(tile) || o.riichi.includes(tile))).toBe(true);
        if (say.startsWith('Reveal your hand')) expect(o.kind === 'turn' && o.reveal!.includes(tile!)).toBe(true);

        // "Hold on to ▢: X revealed a hand that wants it": held here, and wanted by exactly those players
        const keep = say.match(/Hold on to ((?:\[[^\]]+\] ?)+): (.+) revealed a hand/);
        const open = view.players.filter((p) => p.seat !== view.seat && p.reveal);
        if (keep) {
          const named = kindsIn(keep[1]!);
          expect(named).not.toContain(kindOf(tile!));
          for (const k of named) expect([...view.hand, view.drawn ?? -1].map(kindOf)).toContain(k);
          for (const p of open) expect(keep[2]!.includes(nameOf(p.seat))).toBe(named.some((k) => p.reveal!.waits.includes(k)));
          checked++;
        } else if (tile !== undefined && o.kind === 'turn' && !view.players[0]!.reveal && view.wall.remaining) {
          // otherwise nothing held is wanted, or nothing but wanted tiles can go
          const wanted = o.discard.filter((t) => open.some((p) => p.reveal!.waits.includes(kindOf(t))));
          expect([0, o.discard.length]).toContain(say.startsWith('Reveal') ? 0 : wanted.length);
        }

        // "you are ready, waiting on ▢ ▢ (N unseen)": those are the waits, they can win, and N
        // is the count of winning copies not on the table
        const ready = say.match(/you are ready, waiting on ((?:\[[^\]]+\] ?)+)\((\d+) unseen\)/);
        if (ready && tile !== undefined) {
          const rest = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((t) => t !== tile && t < 136);
          const riichi = say.startsWith('Declare riichi');
          const outlook = waitOutlook(view, rest, { riichi, proposedDiscards: [kindOf(tile)] });
          // A tile that only completes the shape, or has all its copies visible, belongs in
          // the detailed card with a warning, never in the coach's winning shortlist.
          const own = new Set([kindOf(tile), ...view.players[0]!.discards.map((d) => kindOf(d.tile))]);
          const blocked = view.furitenWhy === 'riichi' || (v.coreRules(view.config.opts).furiten === 'full' && outlook.some((w) => own.has(w.kind)));
          const live = outlook.filter((w) => unseen[w.kind]! > 0 && (w.tsumo || (w.ron && !blocked)));
          expect(kindsIn(ready[1]!)).toEqual(live.map((w) => w.kind));
          expect(live.length).toBeGreaterThan(0);
          const winning = live.reduce((a, w) => a + unseen[w.kind]!, 0);
          expect(Number(ready[2])).toBe(winning);
          checked++;
        }

        // "That should beat being ready now on at most N unseen tiles": the best any discard would leave
        if (o.kind === 'turn' && o.reveal?.length && tile !== undefined && !say.startsWith('Reveal')) {
          const all = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
          const live = (t: TileId) => waitOutlook(view, all.filter((x) => x !== t)).reduce((a, w) => a + (w.ron || w.tsumo ? unseen[w.kind]! : 0), 0);
          const most = Math.max(...o.discard.map(live));
          const now = say.match(/beat being ready now on (?:at most (\d+) unseen tiles|a single unseen tile)/);
          if (now) {
            expect(live(tile)).toBe(0);
            expect(Number(now[1] ?? 1)).toBe(most);
            checked++;
          } else if (view.wall.remaining) expect(live(tile) > 0 || most === 0 || say.includes('every other tile you may throw')).toBe(true);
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
        if ((say.includes('Furiten prevents them') || say.includes('let one pass after declaring')) && tile !== undefined) {
          expect(v.coreRules(view.config.opts).furiten).toBe('full');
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
          const sets = say.match(new RegExp(`${name} has (two|three|four|five) sets showing`));
          if (sets) expect(p.melds.filter((m) => m.type !== 'ankan').length).toBe(['two', 'three', 'four', 'five'].indexOf(sets[1]!) + 2);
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
    { config: { variant: 'sanma', opts: {} }, hand: '19m123456p778s11z', draw: '4z' },
    { config: { variant: 'american', opts: { charleston: false } }, hand: '333m333p333s12f11z', draw: '4z' },
    { config: { variant: 'mcr', opts: {} }, hand: '123m123p12s456m55z', draw: '4z' },
    { config: { variant: 'hk', opts: {} }, hand: '2256m356p3568s55z', draw: '8m' },
    { config: { variant: 'shanghai', opts: {} }, hand: '135689m14p129s47z', draw: '7p' },
    { config: { variant: 'sichuan', opts: { exchangeThree: false } }, hand: '134455678m5778p', draw: '6p' },
    { config: { variant: 'taiwan', opts: {} }, hand: '111m777p333s666s55z11z', draw: '8p' },
    { config: { variant: 'guangdong', opts: {} }, hand: '111m456p789s99m23s', draw: '6m' },
    { config: { variant: 'zungjung', opts: {} }, hand: '2256m356p3568s55z', draw: '8m' },
    { config: { variant: 'classical', opts: {} }, hand: '2256m356p3568s55z', draw: '8m' },
  ];
  for (const c of cases) {
    test(`${c.config.variant}: ${c.hand}`, () => {
      const seen: string[] = [];
      for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
        const wall = stackWall(c.config, { hands: [c.hand], draws: c.draw, ...(getVariant(c.config.variant).coreRules(c.config.opts).riichi ? { dora: '2z' } : {}) }, { seed });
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
  test('kawuxing: beside a hand laid open, which is all that may count', () => {
    const config: RulesetConfig = { variant: 'kawuxing', opts: {} };
    const seen = ['a', 'b', 'c', 'd', 'e', 'f'].map((seed) => {
      const wall = stackWall(config, { hands: ['4579p2257s5566z3p', '12789p11234678s'], draws: '7z5z1p8p' }, { seed });
      const g = Game.create(config, seed, { walls: [wall] });
      g.start();
      for (const reveal of [false, true, false]) {
        const { seat, drawn } = g.decisions().map(({ seat }) => ({ seat, drawn: g.hand.players[seat]!.drawn! }))[0]!;
        g.act(seat, { type: 'discard', tile: drawn, ...(reveal ? { reveal } : {}) });
        while (g.hand.phase.t === 'claim') g.act(g.decisions()[0]!.seat, { type: 'pass' });
      }
      const view = projectView(g, 0);
      const { say } = advise(view, nameOf)!;
      expect(say).toContain('Hold on to [3p]');
      return say;
    });
    expect(new Set(seen).size).toBe(1);
  });
});
