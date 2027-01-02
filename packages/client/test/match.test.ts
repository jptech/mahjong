/** Choosing rules and a match separately, and every sentence that states points at higher stakes. */
import { expect, test } from 'bun:test';
import { defaultsOf, Game, getVariant, projectView, Rng, seatCount, VARIANT_LIST, type HandResult, type OptionValue, type VariantId } from '@mahjong/engine';
import { decide, PERSONAS } from '@mahjong/ai';
import { brokeSeats, formatOf, lengthNote, matchFacts, presetOf, withFormat, withPreset } from '../src/state/match.ts';
import { explainWin } from '../src/rules/scoring.ts';
import { guide } from '../src/rules/local.ts';
import { americanAdvice } from '../src/tutorial/american.ts';

type Opts = Record<string, OptionValue>;
const preset = (id: VariantId, name: string) => getVariant(id).presets.find((p) => p.id === name)!;
const format = (id: VariantId, name: string) => getVariant(id).formats.find((f) => f.id === name)!;

for (const v of VARIANT_LIST) test(`${v.id}: any rules go with any format, and each keeps its name`, () => {
  for (const p of v.presets) for (const f of v.formats) {
    const opts = withFormat(v.id, withPreset(v.id, {}, p), f);
    expect([presetOf(v.id, opts)?.id, formatOf(v.id, opts)?.id]).toEqual([p.id, f.id]);
    // and the other way round, except that Tournament rules bring their own match
    const other = withPreset(v.id, withFormat(v.id, {}, f), p);
    expect([presetOf(v.id, other)?.id, formatOf(v.id, other)?.id]).toEqual([p.id, p.id === 'tournament' ? 'tournament' : f.id]);
  }
});

test('saved options from before formats still read as rules plus a match', () => {
  expect([presetOf('riichi', { length: 'east' })!.id, formatOf('riichi', { length: 'east' })!.id]).toEqual(['standard', 'quick']);
  const casual: Opts = { minFaan: 0, sevenPairs: true, length: 'east' };
  expect([presetOf('hk', casual)!.id, formatOf('hk', casual)!.id]).toEqual(['casual', 'quick']);
});

test('Tournament takes its match away again only if it was left alone', () => {
  const t = withPreset('riichi', {}, preset('riichi', 'tournament'));
  expect(formatOf('riichi', t)!.id).toBe('tournament');
  expect(withPreset('riichi', t, preset('riichi', 'standard'))).toEqual({});
  const long = withFormat('riichi', t, format('riichi', 'long'));
  expect(presetOf('riichi', long)!.id).toBe('tournament');
  expect(formatOf('riichi', withPreset('riichi', long, preset('riichi', 'classic')))!.id).toBe('long');
});

test('a match is described by what it really comes to', () => {
  const facts = (id: VariantId, f: string) => matchFacts(id, format(id, f).opts);
  expect(facts('hk', 'standard')).toEqual(['At least 16 hands', '2,000 points each']);
  expect(facts('hk', 'high')).toEqual(['At least 16 hands, unless somebody goes broke first', '$1,000,000 each', '$500 a point', 'payments ×5']);
  expect(facts('mcr', 'high')).toEqual(['16 hands', '$5,000 a point']);
  expect(facts('sichuan', 'knockout')).toEqual(['32 hands, unless somebody goes broke first', '500 points each', 'payments ×2']);
  expect(facts('american', 'single')).toEqual(['One hand', '1,000 points each']);
  expect(facts('sanma', 'quick')).toEqual(['At least 3 hands, unless somebody goes broke first', '35,000 points each']);
  expect(facts('mcr', 'half')).toEqual(['8 hands']);
  expect(lengthNote('hk', {})).not.toBeNull();
  expect(lengthNote('zungjung', {})).toBeNull();
  expect(lengthNote('hk', format('hk', 'knockout').opts)).toContain('nobody goes broke');
});

test('the rule book lists every format and every match option with its default', () => {
  for (const v of VARIANT_LIST) {
    const section = guide(v.id).sections.find((s) => s.id === 'match')!;
    expect(section.table!.rows.map((r) => r[0]!)).toEqual(v.formats.map((f) => f.name));
    const text = section.body.join(' ');
    for (const d of v.optionDefs.filter((x) => x.group === 'match')) {
      if (d.type === 'bool') expect(text).toContain(`It is ${d.default ? 'on' : 'off'} by default.`);
      else for (const c of d.choices!) expect(text).toContain(c.label);
    }
  }
});

test('going broke is reported only where it ends the match', () => {
  const view = (opts: Opts) => ({ variant: 'hk' as const, config: { opts: { ...defaultsOf(getVariant('hk')), ...opts } } });
  expect(brokeSeats(view({ bust: true }), [-1, 0, 5, -3])).toEqual([0, 3]);
  expect(brokeSeats(view({}), [-1, 0, 5, -3])).toEqual([]);
});

/** Play a bot match and collect each decision and result. */
function play(variant: VariantId, opts: Opts, seed: string) {
  const g = Game.create({ variant, opts }, seed), rng = new Rng(seed);
  const moves: string[] = [], results: { view: ReturnType<typeof projectView>; result: HandResult }[] = [];
  g.start();
  while (!g.over) {
    const d = g.decisions()[0]!;
    const action = decide(projectView(g, d.seat), PERSONAS[d.seat]!, () => rng.next());
    moves.push(JSON.stringify(action));
    for (const e of g.act(d.seat, action)) if (e.type === 'handEnd') results.push({ view: projectView(g, 0), result: e.result });
  }
  return { moves, results };
}

for (const v of VARIANT_LIST.filter((x) => x.optionDefs.some((d) => d.key === 'stakes'))) {
  test(`${v.id}: the house plays the same at any stakes, and the result sheet explains what was paid`, () => {
    const short: Opts = v.optionDefs.some((d) => d.key === 'hands') ? { hands: 4 } : { length: 'east' };
    expect(seatCount({ variant: v.id, opts: short })).toBe(v.id === 'kawuxing' ? 3 : 4);
    const startingPoints = v.optionDefs.find((d) => d.key === 'startingPoints')!.choices!.at(-1)!.value;
    const one = play(v.id, short, `same-${v.id}`), ten = play(v.id, { ...short, stakes: 10, startingPoints }, `same-${v.id}`);
    expect(ten.moves).toEqual(one.moves);
    let wins = 0;
    for (const [i, { view, result }] of ten.results.entries()) for (const [k, w] of result.wins.entries()) {
      wins++;
      const lines = explainWin(view, w), plain = explainWin(one.results[i]!.view, one.results[i]!.result.wins[k]!);
      expect(w.transfers).toEqual(one.results[i]!.result.wins[k]!.transfers.map((t) => ({ ...t, amount: 10 * t.amount })));
      const gained = w.transfers.filter((t) => t.to === w.seat).reduce((sum, t) => sum + t.amount, 0);
      // the same explanation in ordinary values, then what the stakes make of it
      expect(lines.slice(0, -1)).toEqual(plain);
      expect(lines.at(-1)).toBe(`The stakes here multiply every payment by 10, so the ${(gained / 10).toLocaleString('en-US')} points due to the winner become ${gained.toLocaleString('en-US')}.`);
      // and at a money table, what that is in dollars
      const opts = { ...view.config.opts, money: 1_000_000 }, each = v.coreRules(opts).pointValue!;
      const paid = explainWin({ ...view, config: { ...view.config, opts } }, w);
      expect(paid.slice(0, -1)).toEqual(lines);
      expect(paid.at(-1)).toContain(`the winner collects $${(gained * each).toLocaleString('en-US')}.`);
    }
    expect(wins).toBeGreaterThan(0);
  });
}

test('the American coach quotes what the win really collects', () => {
  for (const stakes of [1, 10]) {
    const g = Game.create({ variant: 'american', opts: { hands: 16, stakes } }, 'collect'), rng = new Rng('collect');
    g.start();
    let checked = 0;
    while (!g.over && checked < 3) {
      const d = g.decisions()[0]!, view = projectView(g, d.seat);
      const action = decide(view, PERSONAS[d.seat]!, () => rng.next());
      const said = action.type === 'tsumo' || action.type === 'ron' ? americanAdvice(view).say : null;
      const win = g.act(d.seat, action).find((e) => e.type === 'win');
      if (!said || !win) continue;
      const collected = win.win.transfers.reduce((sum, t) => sum + t.amount, 0);
      expect(said).toContain(`collect ${collected.toLocaleString('en-US')} points`);
      checked++;
    }
    expect(checked).toBe(3);
  }
});
