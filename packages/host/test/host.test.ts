/** Full matches and transport behaviour under a deterministic clock. */
import { describe, expect, test } from 'bun:test';
import { MatchHost, type Scheduler, type SeatSetup, INSTANT_PACING } from '../src/index.ts';
import { DEFAULT_TIMING, UNTIMED, type GameUpdate } from '@mahjong/protocol';
import { HIDDEN, seatCount, kindOf, parseKinds, stackWall, VARIANT_LIST } from '@mahjong/engine';

/** Deterministic virtual clock. */
class FakeClock implements Scheduler {
  t = 0;
  private q: { at: number; fn: () => void; id: number }[] = [];
  private id = 0;
  now() { return this.t; }
  setTimeout(fn: () => void, ms: number) { const id = ++this.id; this.q.push({ at: this.t + ms, fn, id }); return id; }
  clearTimeout(h: unknown) { this.q = this.q.filter((x) => x.id !== h); }
  runUntil(pred: () => boolean, limit = 2_000_000) {
    let n = 0;
    while (!pred() && this.q.length) {
      this.q.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.q.shift()!;
      this.t = Math.max(this.t, next.at);
      next.fn();
      if (++n > limit) throw new Error('clock runaway');
    }
  }
}

const bots = (n = 4): SeatSetup[] => ['crane', 'fox', 'tiger', 'tortoise'].slice(0, n).map((p) => ({ kind: 'bot', name: p, avatar: p, persona: p }));

describe('MatchHost', () => {
  for (const { id: variant } of VARIANT_LIST) {
    test(`${variant}: bots finish a match`, () => {
      const clock = new FakeClock();
      let over = false;
      const host = new MatchHost({
        config: { variant, opts: {} },
        seats: bots(seatCount({ variant, opts: {} })),
        seed: `host-${variant}`,
        timing: UNTIMED,
        pacing: INSTANT_PACING,
        scheduler: clock,
        send: () => {},
        onGameOver: () => (over = true),
      });
      host.start();
      clock.runUntil(() => over);
      expect(host.over).toBe(true);
      expect(host.game.state.standings?.length).toBe(seatCount({ variant, opts: {} }));
    });
  }

  test('a human who never acts is timed out and the match still ends; updates never leak tiles', () => {
    const clock = new FakeClock();
    let over = false;
    const updates: GameUpdate[] = [];
    const host = new MatchHost({
      config: { variant: 'riichi', opts: { length: 'east' } },
      seats: [{ kind: 'human', name: 'Me', avatar: 'cat' }, ...bots(3)],
      seed: 'timeout',
      timing: DEFAULT_TIMING,
      pacing: INSTANT_PACING,
      scheduler: clock,
      send: (to, u) => { if (to === 0) updates.push(u); },
      onGameOver: () => (over = true),
    });
    host.setConnected(0, true);
    host.start();
    clock.runUntil(() => over);
    expect(over).toBe(true);
    expect(updates.length).toBeGreaterThan(50);
    for (const u of updates) {
      for (const e of u.events) {
        if (e.type === 'draw' && e.seat !== 0) expect(e.tile).toBe(HIDDEN);
        if (e.type === 'handStart') for (let s = 1; s < 4; s++) expect(e.hands[s]!.every((t) => t === HIDDEN)).toBe(true);
      }
      expect(u.view.seat).toBe(0);
    }
  });

  test('stale decision ids are rejected; a valid human action is applied', () => {
    const clock = new FakeClock();
    let last: GameUpdate | null = null;
    const host = new MatchHost({
      config: { variant: 'riichi', opts: {} },
      seats: [{ kind: 'human', name: 'Me', avatar: 'cat' }, ...bots(3)],
      seed: 'stale',
      timing: UNTIMED,
      pacing: INSTANT_PACING,
      scheduler: clock,
      send: (to, u) => { if (to === 0) last = u; },
    });
    host.setConnected(0, true);
    host.start();
    const u = last as unknown as GameUpdate;
    expect(u.view.options?.kind).toBe('turn');
    expect(host.submit(0, 'bogus', { type: 'discard', tile: u.view.drawn! }).ok).toBe(false);
    expect(host.submit(0, u.decisionId!, { type: 'discard', tile: u.view.drawn! }).ok).toBe(true);
  });

  test('serialize/restore reproduces the match exactly', () => {
    const clock = new FakeClock();
    const host = new MatchHost({
      config: { variant: 'hk', opts: { length: 'east' } },
      seats: bots(),
      seed: 'persist',
      timing: UNTIMED,
      pacing: INSTANT_PACING,
      scheduler: clock,
      send: () => {},
    });
    host.start();
    clock.runUntil(() => host.game.log.length > 300);
    const saved = JSON.parse(JSON.stringify(host.serialize()));
    const restored = MatchHost.restore(saved, { scheduler: new FakeClock(), send: () => {}, pacing: INSTANT_PACING });
    expect(restored.game.state.points).toEqual(host.game.state.points);
    expect(restored.game.state.hand!.wall).toEqual(host.game.state.hand!.wall);
    expect(JSON.stringify(restored.game.state.hand!.players)).toBe(JSON.stringify(host.game.state.hand!.players));
  });

  test('prepared walls and a bot policy script the other players', () => {
    const clock = new FakeClock();
    const config = { variant: 'hk' as const, opts: { length: 'east', minFaan: 0 } };
    const wall = stackWall(config, { hands: ['123m456p789s1122z'], draws: '3z9m9m9m' });
    const updates: GameUpdate[] = [];
    const scripted: number[] = [];
    const host = new MatchHost({
      config,
      seats: [{ kind: 'human', name: 'Me', avatar: 'cat' }, ...bots(3)],
      seed: 'policy',
      timing: UNTIMED,
      pacing: INSTANT_PACING,
      scheduler: clock,
      create: { walls: [wall] },
      botPolicy: (seat, view) => {
        const o = view.options;
        if (o?.kind === 'turn' && view.drawn !== null) {
          scripted.push(seat);
          return { type: 'discard', tile: view.drawn };
        }
        if (o?.kind === 'claim') return { type: 'pass' };
        return null;
      },
      send: (to, u) => { if (to === 0) updates.push(u); },
    });
    host.setConnected(0, true);
    host.start();
    clock.runUntil(() => updates.some((u) => u.decisionId && u.view.options?.kind === 'turn'));
    const u = updates.findLast((x) => x.decisionId)!;
    // I am the dealer: my 14th tile is the first scripted draw
    expect(u.view.hand.length).toBe(13);
    expect(u.view.drawn !== null && kindOf(u.view.drawn)).toBe(parseKinds('3z')[0]!);
    expect(host.submit(0, u.decisionId!, { type: 'discard', tile: u.view.drawn! }).ok).toBe(true);
    clock.runUntil(() => scripted.length >= 3);
    expect(scripted).toEqual([1, 2, 3]);
    // every bot threw away exactly the 9m it drew
    const discards = host.game.state.hand!.players.slice(1).map((p) => p.discards.map((d) => kindOf(d.tile)));
    for (const d of discards) expect(d).toEqual(parseKinds('9m'));
  });

  test('a human who runs out of time still takes a win that is on offer', () => {
    const config = { variant: 'hk' as const, opts: { length: 'east', minFaan: 0 } };
    const scripted = (idle: number) => (seat: number, view: GameUpdate['view']) => {
      if (seat === idle) return null; // the human is left to the clock
      const o = view.options;
      if (o?.kind === 'turn' && view.drawn !== null) return { type: 'discard' as const, tile: view.drawn };
      return o?.kind === 'claim' ? { type: 'pass' as const } : null;
    };
    // self-draw: seat 0 (the dealer) is dealt a ready hand and its first draw completes it
    // discard: seat 1 is the idle human, and the dealer's first discard completes their hand
    for (const [human, wall] of [
      [0, stackWall(config, { hands: ['123m456p789s1122z'], draws: '1z' })],
      [1, stackWall(config, { hands: [null, '123m456p789s1122z'], draws: '1z' })],
    ] as const) {
      const clock = new FakeClock();
      const seats: SeatSetup[] = bots();
      seats[human] = { kind: 'human', name: 'Idle', avatar: 'cat' };
      const host = new MatchHost({
        config,
        seats,
        seed: 'idle',
        timing: DEFAULT_TIMING,
        pacing: INSTANT_PACING,
        scheduler: clock,
        create: { walls: [wall] },
        botPolicy: scripted(human),
        send: () => {},
      });
      host.setConnected(human, true);
      host.start();
      clock.runUntil(() => host.game.state.hand!.phase.t === 'handEnd');
      const wins = host.game.state.lastResult!.wins;
      expect(wins.map((w) => w.seat)).toEqual([human]);
      expect(wins[0]!.tsumo).toBe(human === 0);
    }
  });

  test('a bot keeps its level through a save', () => {
    const seats = bots().map((s) => ({ ...s, level: 'easy' as const }));
    const opts = { scheduler: new FakeClock(), send: () => {}, pacing: INSTANT_PACING };
    const host = new MatchHost({ ...opts, config: { variant: 'hk', opts: {} }, seats, timing: UNTIMED, seed: 'level' });
    host.start();
    const restored = MatchHost.restore(JSON.parse(JSON.stringify(host.serialize())), opts);
    expect(restored.seatSetup(1)).toEqual(seats[1]!);
  });

  test('restore keeps prepared walls', () => {
    const config = { variant: 'hk' as const, opts: { length: 'east' } };
    const wall = stackWall(config, { hands: ['123m456p789s1122z'] });
    const host = new MatchHost({ config, seats: bots(), seed: 'w', timing: UNTIMED, pacing: INSTANT_PACING, scheduler: new FakeClock(), send: () => {}, create: { walls: [wall] } });
    host.start();
    const saved = JSON.parse(JSON.stringify(host.serialize()));
    const restored = MatchHost.restore(saved, { scheduler: new FakeClock(), send: () => {}, pacing: INSTANT_PACING });
    expect(restored.game.state.hand!.wall).toEqual(host.game.state.hand!.wall);
  });
});
