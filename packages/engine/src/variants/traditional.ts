/** Shared defaults and scoring helpers for four-player tables with wind rounds. */
import type { CoreRules, OptionDef, ScoreItem, WinEvaluation } from '../core/types.ts';
import type { Variant, WinContext } from '../core/variant.ts';
import { countIds, kindOf } from '../tiles.ts';
import { waitsOf } from '../hand/waits.ts';
import { simpleStandings, windRoundAdvance } from './hk.ts';
import { readings, withGroups, type Reading } from './shared.ts';

export const seats = [0, 1, 2, 3];
export const length: OptionDef = {
  key: 'length', type: 'select', label: 'Match length', default: 'full',
  choices: [{ value: 'east', label: 'East round only' }, { value: 'full', label: 'Four wind rounds' }],
};
export const rounds: Pick<Variant, 'advance' | 'standings' | 'handLabel' | 'exhaustiveDraw' | 'pointsLabel'> = {
  advance: (g, r) => windRoundAdvance(g, r, g.config.opts.length === 'east' ? 1 : 4),
  standings: simpleStandings,
  handLabel: (g) => `${['East', 'South', 'West', 'North'][g.roundWind % 4]} ${g.handNumber + 1}`,
  exhaustiveDraw: () => ({ transfers: [], notes: [], reveal: [], tenpai: [], dealerRepeats: true }),
  pointsLabel: 'pts',
};

export function traditionalRules(overrides: Partial<CoreRules>): CoreRules {
  return {
    honors: true, bonusTiles: false, redFives: false, deadWall: 14,
    forms: { sevenPairs: false, thirteenOrphans: false },
    chi: true, pon: true, kan: true, maxKans: 16, multiWin: 'headBump', tripleRonAbort: false,
    furiten: 'none', riichi: false, riichiCost: 0, kuikae: false, abortiveDraws: false,
    dora: false, kanDora: false, uraDora: false, kokushiRobsAnkan: false,
    bloodyBattle: false, missingSuit: false, exchangeThree: false, startingPoints: 2000,
    ...overrides,
  };
}

/** Compare entire readings, never borrowing patterns from another split. */
export function bestReading(ctx: WinContext, rules: CoreRules, score: (r: Reading) => WinEvaluation): WinEvaluation | null {
  let best: WinEvaluation | null = null;
  for (const r of readings(ctx, rules.forms)) {
    const e = score(r);
    if (!best || e.value > best.value) best = { ...e, ...withGroups(ctx, r) };
  }
  return best;
}

export function total(items: ScoreItem[]): number {
  return items.reduce((sum, it) => sum + it.value, 0);
}

/** Count structural outs before the win, without making a fifth copy available. */
export function singleWait(ctx: WinContext, rules: CoreRules): boolean {
  const c = countIds(ctx.concealed);
  c[kindOf(ctx.tile)]!--;
  const held = c.slice();
  for (const m of ctx.melds) for (const t of m.tiles) held[kindOf(t)]!++;
  return waitsOf(c, rules.forms, held).length === 1;
}
