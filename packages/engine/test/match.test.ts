/** Match formats: how long a match lasts, what is at stake, and how it ends. */
import { describe, expect, test } from 'bun:test';
import {
  defaultsOf, Game, getVariant, handCap, projectView, stackWall, VARIANT_LIST, VARIANTS,
  type GameEvent, type HandResult, type OptionValue, type RulesetConfig, type Transfer, type VariantId,
} from '../src/index.ts';
import { runGame } from './sim.test.ts';

type Opts = Record<string, OptionValue>;
const WIND = VARIANT_LIST.filter((v) => v.optionDefs.some((d) => d.key === 'length'));
const COUNTED = VARIANT_LIST.filter((v) => v.optionDefs.some((d) => d.key === 'hands'));
const STAKED = VARIANT_LIST.filter((v) => v.optionDefs.some((d) => d.key === 'stakes'));
const withDefaults = (id: VariantId, opts: Opts) => ({ ...defaultsOf(getVariant(id)), ...opts });

describe('formats as data', () => {
  for (const v of VARIANT_LIST) {
    const match = new Set(v.optionDefs.filter((d) => d.group === 'match').map((d) => d.key));
    test(`${v.id}: formats set only the match, presets only the rules, all with legal values`, () => {
      expect(new Set(v.formats.map((f) => f.id)).size).toBe(v.formats.length);
      // the default match is always one of the choices, and no two choices are the same match
      expect(v.formats.filter((f) => Object.keys(f.opts).length === 0).map((f) => f.id)).toEqual(['standard']);
      expect(new Set(v.formats.map((f) => JSON.stringify(withDefaults(v.id, f.opts)))).size).toBe(v.formats.length);
      for (const f of v.formats) for (const k of Object.keys(f.opts)) expect(match.has(k), `${f.id}.${k}`).toBe(true);
      for (const p of v.presets) {
        // Tournament is a set standard, match included, so it must be one of the formats
        const brought = Object.fromEntries(Object.entries(p.opts).filter(([k]) => match.has(k)));
        if (Object.keys(brought).length) {
          expect(`${v.id}/${p.id}`).toBe('riichi/tournament');
          const format = v.formats.find((f) => f.id === 'tournament')!;
          for (const k of match) expect(brought[k]).toBe(withDefaults(v.id, format.opts)[k]!);
        }
      }
      for (const { opts } of [...v.formats, ...v.presets]) for (const [k, x] of Object.entries(opts)) {
        const def = v.optionDefs.find((d) => d.key === k)!;
        expect(def.type === 'bool' ? typeof x === 'boolean' : def.choices!.some((c) => c.value === x), k).toBe(true);
      }
    });
    test(`${v.id}: offers a longer match, and bigger stacks wherever there is a stack`, () => {
      const longest = Math.max(...v.formats.map((f) => v.matchHands(withDefaults(v.id, f.opts)).hands));
      expect(longest).toBeGreaterThanOrEqual(2 * v.matchHands(defaultsOf(v)).hands);
      const stack = v.optionDefs.find((d) => d.key === 'startingPoints');
      if (v.id === 'mcr') expect(stack).toBeUndefined();
      else expect(Math.max(...stack!.choices!.map((c) => Number(c.value)))).toBeGreaterThanOrEqual(2 * Number(stack!.default));
    });
  }
  test('every ruleset can be played for money, which changes nothing but what a point is called', () => {
    for (const v of VARIANT_LIST) {
      const plain = v.coreRules(defaultsOf(v));
      expect(plain.pointValue).toBeUndefined();
      const { pointValue, ...rest } = v.coreRules(withDefaults(v.id, { money: 1_000_000 }));
      expect(pointValue).toBeGreaterThan(0);
      expect(JSON.stringify(rest)).toBe(JSON.stringify(plain));
      expect(v.formats.find((f) => f.id === 'high')!.opts.money).toBe(1_000_000);
    }
  });
  test('fixed deposits and competition scoring leave stakes out', () => {
    expect(VARIANT_LIST.filter((v) => !STAKED.includes(v)).map((v) => v.id).sort()).toEqual(['mcr', 'riichi', 'sanma']);
  });
});

/** Finish the hand in progress with a made-up result, and move on to the next one. */
function endHand(g: Game, result: Partial<HandResult> = {}, points?: number[]): GameEvent[] {
  const s = g.state;
  if (points) s.points = points;
  s.lastResult = { kind: 'exhaustive', wins: [], tenpai: [], revealed: [], transfers: [], notes: [], deltas: [], points: s.points.slice(), dealerRepeats: false, ...result };
  g.hand.phase = { t: 'handEnd', acks: g.hand.players.map(() => false) };
  return g.hand.players.flatMap((_, seat) => g.act(seat, { type: 'continue' }));
}
function table(id: VariantId, opts: Opts): Game {
  const g = Game.create({ variant: id, opts }, 'match');
  g.start();
  return g;
}

describe('length', () => {
  for (const v of WIND) for (const [length, rounds] of [['east', 1], ['south', 2], ['full', 4], ['double', 8]] as const) {
    test(`${v.id}: ${rounds} wind rounds, dealt once around each time`, () => {
      // sudden death would add a wind to the shorter Riichi matches
      const g = table(v.id, { length, extension: false });
      const labels = [projectView(g, null).handLabel];
      while (!g.over) {
        const before = g.hand;
        endHand(g);
        if (!g.over) {
          expect(g.hand).not.toBe(before);
          expect(g.hand.roundWind).toBeLessThan(4);
          labels.push(projectView(g, null).handLabel);
        }
      }
      const seats = g.state.points.length;
      expect(labels).toHaveLength(rounds * seats);
      expect(v.matchHands(g.state.config.opts).hands).toBe(rounds * seats);
      expect(new Set(labels).size).toBe(labels.length);
      expect(labels[0]).toBe('East 1');
      expect(labels.at(-1)).toBe(`${['East', 'South', 'West', 'North'][(rounds - 1) % 4]} ${seats}${rounds > 4 ? ' (round 8)' : ''}`);
    });
  }
  for (const v of COUNTED) test(`${v.id}: plays exactly the hands it says`, () => {
    for (const { value } of v.optionDefs.find((d) => d.key === 'hands')!.choices!) {
      const g = table(v.id, { hands: value });
      while (!g.over) endHand(g);
      expect(g.state.handsPlayed).toBe(Number(value));
    }
  });
  test('a dealer who never loses the deal still cannot keep a match going forever', () => {
    for (const [length, cap] of [['east', 96], ['full', 96], ['double', 192]] as const) {
      const g = table('hk', { length });
      while (!g.over) endHand(g, { dealerRepeats: true });
      expect(g.state.handsPlayed).toBe(cap);
    }
    expect(handCap(8)).toBe(192);
  });
  test('the second time around, East scores as East again', () => {
    const g = table('hk', { length: 'double' });
    for (let i = 0; i < 16; i++) endHand(g);
    expect(g.state.roundWind).toBe(4);
    expect(g.hand).toMatchObject({ roundWind: 0, lap: 1, dealer: 0 });
    expect(projectView(g, 0)).toMatchObject({ roundWind: 0, handLabel: 'East 1 (round 5)' });
  });
  test('only a full Competition match or more awards table points', () => {
    const awards = (length: string) => VARIANTS.mcr.coreRules({ length }).placementPoints;
    expect([awards('east'), awards('south')]).toEqual([undefined, undefined]);
    expect([awards('full'), awards('double')]).toEqual([[4, 2, 1, 0], [4, 2, 1, 0]]);
  });
});

describe('Riichi with a bigger stack', () => {
  test('the stack is its own target, so a long match never starts past the finish or owes oka', () => {
    for (const [id, start] of [['riichi', 50000], ['riichi', 100000], ['sanma', 70000]] as const) {
      const g = table(id, { length: 'east', startingPoints: start, uma: 'none' });
      const seats = g.state.points.length;
      for (let i = 0; i < seats; i++) endHand(g);
      expect(g.over).toBe(true); // everyone is on the target: no sudden death
      expect(g.state.standings!.map((x) => x.score)).toEqual(Array(seats).fill(0));
    }
  });
  test('sudden death stops at North', () => {
    const short = [20000, 25000, 27000, 28000];
    const g = table('riichi', { length: 'full' });
    for (let i = 0; i < 16; i++) endHand(g, {}, short);
    expect(g.over).toBe(true);
    const half = table('riichi', { length: 'south' });
    for (let i = 0; i < 8; i++) endHand(half, {}, short);
    expect(half.over).toBe(false);
  });
});

describe('going broke', () => {
  for (const v of VARIANT_LIST.filter((x) => x.id !== 'mcr')) {
    const key = v.optionDefs.some((d) => d.key === 'tobi') ? 'tobi' : 'bust';
    test(`${v.id}: below zero ends the match at once, exactly zero plays on`, () => {
      const after = (on: boolean, low: number) => {
        const g = table(v.id, { [key]: on });
        const total = g.state.points.reduce((a, b) => a + b, 0), rest = g.state.points.length - 1;
        const points = [low, total - low - (rest - 1), ...Array(rest - 1).fill(1)];
        const events = endHand(g, {}, points);
        expect(events.some((e) => e.type === 'gameEnd')).toBe(g.over);
        if (g.over) expect(g.state.standings!.at(-1)).toMatchObject({ seat: 0, points: low });
        return g.over;
      };
      expect([after(true, -1), after(true, 0), after(false, -1)]).toEqual([true, false, false]);
    });
  }
  test('only Riichi and Sanma start with it on', () => {
    expect(VARIANT_LIST.filter((v) => v.coreRules(defaultsOf(v)).bust).map((v) => v.id).sort()).toEqual(['riichi', 'sanma']);
  });
  test('a player who dips below zero on a kong and wins it back plays on', () => {
    // East's concealed kong costs each player 2 × 10 at ×5 stakes; the check waits for the hand to end.
    const config: RulesetConfig = { variant: 'sichuan', opts: { exchangeThree: false, stakes: 5, bust: true } };
    const wall = stackWall(config, { hands: ['1111234567899m', '123456789s123p', '123456789s456p', '123456789s789p'], draws: '5p' });
    const g = Game.create(config, 'dip', { walls: [wall], points: [1000, 50, 1000, 1000] });
    g.start();
    for (const { seat } of g.decisions()) g.act(seat, { type: 'dingque', suit: seat === 0 ? 2 : 0 });
    const events = g.act(0, { type: 'ankan', kind: 0 });
    const paid = events.find((e) => e.type === 'payment')!;
    expect(paid.transfers.map((t) => t.amount)).toEqual([100, 100, 100]);
    expect(g.state.points[1]).toBe(-50);
    expect(g.over).toBe(false);
    expect(g.hand.phase.t).toBe('turn');
  });
});

/** Every payment a match makes, in order, wherever it is reported. */
function payments(config: RulesetConfig, seed: string, log: Game['log']) {
  const g = Game.create(config, seed), paid: Transfer[] = [], results: HandResult[] = [];
  const read = (events: GameEvent[]) => {
    for (const e of events) {
      if (e.type === 'payment') paid.push(...e.transfers);
      if (e.type === 'win') paid.push(...e.win.transfers);
      if (e.type === 'handEnd') { paid.push(...e.result.transfers); results.push(e.result); }
    }
  };
  read(g.start());
  for (const { seat, action } of log) read(g.act(seat, action));
  return { g, paid, results };
}
const times = (ts: readonly Transfer[] | undefined, k: number) => ts?.map((t) => ({ ...t, amount: t.amount * k }));

describe('stakes', () => {
  const reasons = new Map<VariantId, Set<string>>();
  for (const v of STAKED) test(`${v.id}: every payment, delta and total is multiplied exactly, and nothing else changes`, () => {
    const seen = new Set<string>();
    reasons.set(v.id, seen);
    const rules: Opts[] = [...v.presets.map((p) => p.opts), ...(COUNTED.includes(v) ? Array<Opts>(4).fill({ hands: 32 }) : [])];
    for (const [i, opts] of rules.entries()) {
      const config = { variant: v.id, opts };
      const seed = `stakes-${v.id}-${i}`;
      const { log } = runGame(config, seed);
      const one = payments(config, seed, log);
      const start = one.g.rules.startingPoints;
      for (const t of one.paid) seen.add(t.reason);
      for (const stakes of [2, 10, 100]) {
        // the same moves stay legal, so stakes change no option either
        const more = payments({ variant: v.id, opts: { ...opts, stakes } }, seed, log);
        expect(more.g.over).toBe(true);
        expect(more.paid).toEqual(times(one.paid, stakes)!);
        expect(more.g.state.points).toEqual(one.g.state.points.map((p) => start + (p - start) * stakes));
        expect(more.g.state.points.reduce((a, b) => a + b, 0)).toBe(one.g.state.points.length * start);
        for (const [n, r] of more.results.entries()) {
          const base = one.results[n]!;
          expect(r.deltas).toEqual(base.deltas.map((d) => d * stakes));
          expect(r.kongPayments).toEqual(times(base.kongPayments, stakes)!);
          expect(r.wins.map((w) => w.evaluation)).toEqual(base.wins.map((w) => w.evaluation));
        }
      }
    }
  });
  test('that covered wins, kongs, refunds and draw settlement', () => {
    expect([...reasons.get('sichuan')!]).toEqual(expect.arrayContaining(['discard', 'self-drawn', 'kong', 'kong refund', 'not ready']));
    // random play never wins here; bot matches in packages/client/test/match.test.ts do
    expect([...reasons.get('guangdong')!]).toContain('kong');
  });
  test('the penalty for still holding the missing suit is multiplied', () => {
    const play = (stakes: number) => {
      const config: RulesetConfig = { variant: 'sichuan', opts: { exchangeThree: false, stakes } };
      const wall = stackWall(config, { hands: ['123456789m1234p', '123456789s1234m', '123456789s99m56m', '123456789s55m88m'], draws: '9p' });
      const g = Game.create(config, 'pig', { walls: [wall] });
      g.start();
      for (const { seat } of g.decisions()) g.act(seat, { type: 'dingque', suit: seat === 1 ? 0 : seat === 0 ? 2 : 1 });
      g.hand.drawn = g.hand.wall.length; // nothing left to draw
      g.act(0, { type: 'discard', tile: g.hand.players[0]!.drawn! });
      return g.state.lastResult!.transfers;
    };
    const base = play(1);
    expect(base.filter((t) => t.reason === 'flower pig').map((t) => t.amount)).toContain(160);
    expect(play(5)).toEqual(times(base, 5)!);
  });
  test('kong income that changes hands on a kong cannon is multiplied once', () => {
    // East kongs for 20 each, then throws the 6 of Dots that South wins on.
    const play = (stakes: number) => {
      const config: RulesetConfig = { variant: 'sichuan', opts: { exchangeThree: false, stakes } };
      const wall = stackWall(config, { hands: ['1111234567899m', '123456789s45p99p'], draws: '9m', tail: '6p' });
      const g = Game.create(config, 'cannon', { walls: [wall] });
      g.start();
      for (const { seat } of g.decisions()) g.act(seat, { type: 'dingque', suit: seat === 0 ? 2 : 0 });
      g.act(0, { type: 'ankan', kind: 0 });
      const tile = g.hand.players[0]!.drawn!;
      g.act(0, { type: 'discard', tile });
      for (const { seat, options } of g.decisions()) g.act(seat, { type: options.kind === 'claim' && options.ron ? 'ron' : 'pass' });
      return g.hand.wins[0]!.transfers.map((t) => [t.reason, t.amount]);
    };
    const base = play(1);
    expect(base.map(([reason]) => reason)).toContain('call transfer');
    expect(base.find(([reason]) => reason === 'call transfer')![1]).toBe(60);
    expect(play(10)).toEqual(base.map(([reason, n]) => [reason!, 10 * Number(n)]));
  });
});

describe('defaults', () => {
  /**
   * Digests of whole matches (actions, totals and standings) recorded before formats existed: the
   * default match and the shortest one. If a change to dealing, legal options or scoring is meant,
   * older saves replay differently, so say so and record these again.
   */
  const BEFORE: Record<VariantId, [string, string]> = {
    riichi: ['7ab432844058', '36a06e6a2b03'],
    hk: ['5a26d3080254', '5a26d3080254'],
    sichuan: ['17ad38c62e6d', 'c8abf2b22fbd'],
    shanghai: ['72244ca10732', '72244ca10732'],
    taiwan: ['7b3042ac15d2', '7b3042ac15d2'],
    guangdong: ['e7bccb3a0d19', '11f17d245b9b'],
    zungjung: ['0e9b414c73c9', '6c5025cb7d15'],
    classical: ['c86f7c9100ac', 'c86f7c9100ac'],
    sanma: ['19f3f81e0dbc', '9738dd272ab3'],
    kawuxing: ['1a34a238ea14', 'bd55ac23201e'],
    mcr: ['dc6fe0d49497', '5a23d3e68b28'],
    american: ['89d2340d679d', 'a6d23bb8fee3'],
    hangzhou: ['c884ee063eee', '0b20e46e285a'],
    wuhan: ['7875e2a748c9', '6ba4581c0900'],
  };
  for (const v of VARIANT_LIST) test(`${v.id}: a match without the new options plays as it always did`, () => {
    const short: Opts = COUNTED.includes(v) ? { hands: v.id === 'american' ? 1 : 4 } : { length: 'east' };
    const digests = [{}, short].map((opts) => {
      const { state: s, log } = runGame({ variant: v.id, opts }, `golden-${v.id}`);
      const match = JSON.stringify([log, s.points, s.handsPlayed, s.dealer, s.roundWind, s.standings]);
      return new Bun.CryptoHasher('sha256').update(match).digest('hex').slice(0, 12);
    });
    expect(digests).toEqual(BEFORE[v.id]);
  });
});
