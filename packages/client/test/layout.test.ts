/**
 * What the table shows, checked over bot games in every ruleset: no tile is ever missing or in
 * two places, a finished hand is laid open in order with its winning tile, and a player who has won
 * in a bloody battle keeps the right number of tiles.
 */
import { describe, expect, test } from 'bun:test';
import { Quaternion, Vector3 } from 'three';
import { decide, persona } from '@mahjong/ai';
import { Game, kindOf, projectView, Rng, VARIANT_LIST, defaultsOf, type PlayerView, type Seat, type VariantId } from '@mahjong/engine';
import { rackFor } from '../src/scene/framing.ts';
import { layout, STICK_Z, TH, TW, wallGeometry, wallSlot, type Placement } from '../src/scene/layout.ts';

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
        for (let seat = 0; seat < g.state.points.length; seat++) {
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
  for (const table of VARIANT_LIST) {
    const variant = table.id;
    const required = (table.coreRules(defaultsOf(table)).forms.sets ?? 4) * 3 + 2;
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
          const kans = p.melds.filter((m) => m.type !== 'expose' && m.tiles.length === 4).length;
          const hand = at(p.seat, 'hand', 'drawn', 'reveal', 'win');
          if (w) {
            wins++;
            // two winners can share one discard: it lies with only one of them
            const shared = results.some((x) => x !== w && x.tile === w.tile);
            const open = at(p.seat, 'reveal');
            expect(open.every((t) => t.cell >= 0)).toBe(true);
            expect(hand).toEqual(open);
            if (!shared) expect(open.map((t) => t.id)).toContain(w.tile);
            expect(open.length + sizeOf(p.melds)).toBe(required + kans - Number(shared && !open.some(t => t.id === w.tile)));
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

test('every tile of your hand has a place of its own on a phone’s rack, in every ruleset', () => {
  for (const table of VARIANT_LIST) {
    const tiles = (table.coreRules(defaultsOf(table)).forms.sets ?? 4) * 3 + 2;
    const g = Game.create({ variant: table.id, opts: {} }, `rack-${table.id}`);
    g.start();
    const rng = new Rng('rack');
    for (let step = 0; !g.state.over && g.state.handsPlayed < 2; step++) {
      const view = projectView(g, 0);
      if (step % 5 === 0) for (const [w, h] of [[390, 844], [844, 390]] as const) {
        const { columns, rows } = rackFor(w, h, tiles)!;
        const slot = (row: number, column: number, last: boolean) => ({ pos: new Vector3(column + (last ? 0.28 : 0), 50, row), quat: new Quaternion(), scale: 1 });
        const mine = layout({ view, rack: { columns, slot, lift: new Vector3() } }).filter((p) => p.seat === 0 && p.pos.y === 50);
        const places = new Set(mine.map((p) => `${p.pos.z}:${Math.floor(p.pos.x)}`));
        expect(places.size).toBe(mine.length);
        for (const p of mine) expect([p.pos.z < rows, Math.floor(p.pos.x) < columns]).toEqual([true, true]);
        // the drawn tile comes last, a little apart
        expect(mine.filter((p) => p.pos.x % 1 > 0).map((p) => p.id)).toEqual(mine.some((p) => p.region === 'drawn') ? [view.drawn] : []);
      }
      const d = g.decisions()[0]!;
      g.act(d.seat, decide(projectView(g, d.seat), persona('owl'), () => rng.next()));
    }
  }
});

test('the stacks of a wall never run into each other, wherever it is broken', () => {
  for (const size of [108, 136, 144, 152]) {
    for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) {
      const g = wallGeometry(size, 0, [a, b]);
      const sides = new Map<number, number[]>();
      for (let pos = 0; pos < size; pos += 2) {
        const { seat, local } = wallSlot(g, pos);
        sides.set(seat, [...(sides.get(seat) ?? []), local.x]);
      }
      const width = TW * (size === 152 ? 0.94 : 1);
      for (const xs of sides.values()) xs.sort((p, q) => p - q).forEach((x, i) => i && expect(x - xs[i - 1]!).toBeGreaterThan(width));
    }
  }
});

describe('the discards', () => {
  for (const { id: variant } of VARIANT_LIST) {
    test(`${variant}: never lie on each other, the wall or the riichi sticks`, () => {
      let longest = 0;
      // until the third row has been reached: a ruleset with a wild tile has short hands
      for (let n = 0; n < 6 || (longest <= 14 && n < 24); n++) {
        const g = Game.create({ variant, opts: {} }, `pond-${variant}-${n}`);
        g.start();
        const rng = new Rng(`pond-${n}`);
        for (let step = 0; !g.state.over && g.state.handsPlayed < 5; step++) {
          if (step % 9 === 0 || g.state.hand!.phase.t === 'handEnd') {
            const flat = layout({ view: projectView(g, 0) }).filter((t) => t.region === 'pond' || t.region === 'wall');
            const boxes = flat.map((t) => {
              // half width and height of a lying tile on the table, whichever way it is turned
              const across = new Vector3(TW / 2, TH / 2, 0).multiplyScalar(t.scale).applyQuaternion(t.quat);
              return { t, x: Math.abs(across.x), z: Math.abs(across.z) };
            });
            const ponds = boxes.filter((b) => b.t.region === 'pond');
            for (const a of ponds) {
              expect(Math.max(Math.abs(a.t.pos.x) - a.x, Math.abs(a.t.pos.z) - a.z)).toBeGreaterThan(STICK_Z);
              for (const b of boxes) {
                if (a === b) continue;
                const clear = Math.abs(a.t.pos.x - b.t.pos.x) >= a.x + b.x - 1e-6 || Math.abs(a.t.pos.z - b.t.pos.z) >= a.z + b.z - 1e-6;
                if (!clear) throw new Error(`${variant} ${n}: ${a.t.key} lies on ${b.t.key}`);
              }
            }
            for (let seat = 0; seat < g.state.points.length; seat++) longest = Math.max(longest, ponds.filter((b) => b.t.seat === seat).length);
          }
          const d = g.decisions()[0]!;
          g.act(d.seat, decide(projectView(g, d.seat), persona(['owl', 'fox', 'tiger', 'cat'][d.seat]!), () => rng.next()));
        }
      }
      // long enough to fill the third row
      expect(longest).toBeGreaterThan(14);
    });
  }
});
