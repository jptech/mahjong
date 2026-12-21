/**
 * What the table shows, checked over bot games in every ruleset: no tile is ever missing or in
 * two places, a finished hand is laid open in order with its winning tile, and a player who has won
 * in a bloody battle keeps the right number of tiles.
 */
import { describe, expect, test } from 'bun:test';
import { decide, persona } from '@mahjong/ai';
import { Game, kindOf, projectView, Rng, type PlayerView, type Seat, type VariantId } from '@mahjong/engine';
import { layout, type Placement } from '../src/scene/layout.ts';

/** Play the first hands of some bot games and hand the views of finished hands, from every seat, to `check`. */
function watch(variant: VariantId, games: number, check: (view: PlayerView, tiles: Placement[]) => void): void {
  for (let n = 0; n < games; n++) {
    const g = Game.create({ variant, opts: {} }, `layout-${variant}-${n}`);
    g.start();
    const rng = new Rng(`layout-${n}`);
    for (let step = 0; !g.state.over && g.state.handsPlayed < 5; step++) {
      const over = g.state.hand!.phase.t === 'handEnd';
      // while others play on after a win, a look now and then is enough
      const won = g.state.hand!.wins.length > 0 && step % 5 === 0;
      if (over || won) {
        for (let seat = 0; seat < 4; seat++) {
          const view = projectView(g, seat as Seat);
          check(view, layout({ view }));
        }
      }
      const d = g.decisions()[0]!;
      g.act(d.seat, decide(projectView(g, d.seat), persona(['owl', 'fox', 'tiger', 'cat'][d.seat]!), () => rng.next()));
    }
  }
}

const sizeOf = (melds: { tiles: number[] }[]) => melds.reduce((a, m) => a + m.tiles.length, 0);
const order = (ids: number[]) => ids.every((id, i) => i === 0 || kindOf(ids[i - 1]!) <= kindOf(id));

describe('the table at the end of a hand', () => {
  for (const variant of ['riichi', 'hk', 'sichuan', 'shanghai'] as const) {
    test(`${variant}: winners lie face up with their winning tile, and nothing is lost`, () => {
      let wins = 0;
      let draws = 0;
      let playingOn = 0;
      watch(variant, 4, (view, tiles) => {
        const shown = new Map<Seat, Placement[]>();
        for (const t of tiles) if (t.seat !== null) shown.set(t.seat, [...(shown.get(t.seat) ?? []), t]);
        const at = (seat: Seat, ...regions: string[]) => (shown.get(seat) ?? []).filter((t) => regions.includes(t.region));
        const results = view.lastResult?.wins ?? [];
        for (const p of view.players) {
          const w = results.find((x) => x.seat === p.seat);
          const kans = p.melds.filter((m) => m.tiles.length === 4).length;
          const hand = at(p.seat, 'hand', 'drawn', 'reveal', 'win');
          if (w) {
            wins++;
            // two winners can share one discard: it lies with only one of them
            const shared = results.some((x) => x !== w && x.tile === w.tile);
            const open = at(p.seat, 'reveal');
            expect(open.every((t) => t.cell >= 0)).toBe(true);
            expect(hand).toEqual(open);
            if (!shared) expect(open.map((t) => t.id)).toContain(w.tile);
            expect(open.length + sizeOf(p.melds)).toBeGreaterThanOrEqual(14 + kans - (shared ? 1 : 0));
            expect(tiles.filter((t) => t.id === w.tile).length).toBe(1);
          } else if (view.phase === 'handEnd') {
            const revealed = view.lastResult!.revealed.find((r) => r.seat === p.seat);
            if (revealed) {
              draws++;
              const ids = at(p.seat, 'reveal').map((t) => t.id!);
              expect(ids.length).toBe(p.handCount);
              expect(order(ids)).toBe(true);
            } else {
              // a hand that is not shown stays standing, the viewer's own included
              expect(at(p.seat, 'reveal')).toEqual([]);
              expect(hand.length).toBe(p.handCount);
            }
          } else if (p.winTile !== null) {
            playingOn++;
            const shared = view.players.some((q) => q !== p && q.winTile === p.winTile);
            expect(hand.length + sizeOf(p.melds)).toBeGreaterThanOrEqual(14 + kans - (shared ? 1 : 0));
            expect(hand.length + sizeOf(p.melds)).toBeLessThanOrEqual(14 + kans);
          }
        }
      });
      expect(wins).toBeGreaterThan(0);
      if (variant === 'riichi' || variant === 'sichuan') expect(draws).toBeGreaterThan(0);
      if (variant === 'sichuan') expect(playingOn).toBeGreaterThan(0);
    });
  }
});
