/**
 * A table's options fall in two parts that people choose separately: the rules (presets) and the
 * match, how long and for how much (formats). These helpers split them, name them and say in plain
 * words what a match amounts to. Everything comes from the variant, so the setup screen, the lobby,
 * the table and the rule book agree.
 */
import { defaultsOf, getVariant, seatCount, type Format, type OptionValue, type Preset, type RulesetConfig, type Seat, type Variant, type VariantId } from '@mahjong/engine';
import type { TimingConfig } from '@mahjong/protocol';
import { t, tr } from '../i18n/index.ts';
import { dollars, pointValueOf, sum } from './money.ts';

export type Opts = Record<string, OptionValue>;

const fullOpts = (v: Variant, opts: Opts): Opts => ({ ...defaultsOf(v), ...opts });
const isMatchKey = (v: Variant, key: string) => v.optionDefs.some((d) => d.key === key && d.group === 'match');
/** The options of one part. Keys the variant does not know belong to neither. */
const part = (v: Variant, opts: Opts, match: boolean): Opts =>
  Object.fromEntries(Object.entries(opts).filter(([k]) => v.optionDefs.some((d) => d.key === k) && isMatchKey(v, k) === match));

/** The ready-made choice these options amount to, looking at one part only. */
function named(v: Variant, list: Preset[], opts: Opts, match: boolean): Preset | null {
  const now = part(v, fullOpts(v, opts), match);
  return list.find((p) => {
    const want = fullOpts(v, p.opts);
    return Object.keys(now).every((k) => now[k] === want[k]);
  }) ?? null;
}

export const presetOf = (id: VariantId, opts: Opts): Preset | null => named(getVariant(id), getVariant(id).presets, opts, false);
export const formatOf = (id: VariantId, opts: Opts): Format | null => named(getVariant(id), getVariant(id).formats, opts, true);

/** Whether two tables play the same, however much of it is spelled out. */
export function sameGame(a: RulesetConfig, b: RulesetConfig): boolean {
  if (a.variant !== b.variant) return false;
  const v = getVariant(a.variant), x = fullOpts(v, a.opts), y = fullOpts(v, b.opts);
  return v.optionDefs.every((d) => x[d.key] === y[d.key]);
}

/** Change the length and the points, and keep the rules. */
export const withFormat = (id: VariantId, opts: Opts, f: Format): Opts => ({ ...part(getVariant(id), opts, false), ...f.opts });

/**
 * Change the rules, and keep the match. A preset that follows a set standard (Riichi's Tournament)
 * brings its own match along, and takes it away again if it was left as it came.
 */
export function withPreset(id: VariantId, opts: Opts, p: Preset): Opts {
  const v = getVariant(id);
  const now = fullOpts(v, opts);
  const brought = Object.entries(part(v, presetOf(id, opts)?.opts ?? {}, true));
  const untouched = brought.length > 0 && brought.every(([k, x]) => now[k] === x);
  return { ...(untouched ? {} : part(v, opts, true)), ...p.opts };
}

/** What every payment at this table is multiplied by. Scores and rule-book values are before it. */
export const stakesOf = (view: { variant: VariantId; config: { opts: Opts } }): number =>
  getVariant(view.variant).coreRules(view.config.opts).stakes ?? 1;

/** Seats left below zero, where that ends the match. */
export function brokeSeats(view: { variant: VariantId; config: { opts: Opts } }, totals: readonly number[]): Seat[] {
  return getVariant(view.variant).coreRules(view.config.opts).bust ? totals.flatMap((p, seat) => (p < 0 ? [seat] : [])) : [];
}

/** What the match comes to, one plain fact each: how long, how much, and what can end it early. */
export function matchFacts(id: VariantId, opts: Opts): string[] {
  const v = getVariant(id);
  const full = fullOpts(v, opts);
  const rules = v.coreRules(full);
  const table = { variant: id, config: { opts: full } };
  const value = pointValueOf(table);
  const { hands, exact } = v.matchHands(full);
  const length = rules.bust
    ? exact ? t('One hand, unless somebody goes broke first|{n} hands, unless somebody goes broke first', { n: hands })
      : t('At least one hand, unless somebody goes broke first|At least {n} hands, unless somebody goes broke first', { n: hands })
    : exact ? t('One hand|{n} hands', { n: hands }) : t('At least one hand|At least {n} hands', { n: hands });
  const each = sum(table, rules.startingPoints);
  return [
    length,
    ...(rules.startingPoints ? [value ? t('{sum} each', { sum: each }) : t('{sum} points each', { sum: each })] : []),
    ...(value ? [t('{sum} a point', { sum: dollars(value) })] : []),
    ...((rules.stakes ?? 1) > 1 ? [t('payments ×{stakes}', { stakes: rules.stakes! })] : []),
  ];
}

/** Why the number of hands is only a minimum, for tables where it is. */
export function lengthNote(id: VariantId, opts: Opts): string | null {
  const v = getVariant(id);
  const full = fullOpts(v, opts);
  if (v.matchHands(full).exact) return null;
  return v.coreRules(full).bust
    ? t('A dealer who wins deals again, so a match where nobody goes broke can run longer.')
    : t('A dealer who wins deals again, so most matches run longer.');
}

/** One line of what a table plays: "Length: East and South, 8+ hands". */
export interface Fact {
  id: string;
  label: string;
  value: string;
}

/** How long, in a few words. */
function lengthWords(v: Variant, full: Opts): string {
  const { hands, exact } = v.matchHands(full);
  const count = exact ? t('{n} hand|{n} hands', { n: hands }) : t('{n}+ hands', { n: hands });
  // a match counted in hands has nothing more to say; one in winds says which
  if (!v.optionDefs.some((d) => d.key === 'length')) return count;
  const winds = { 1: t('East only'), 2: t('East and South'), 4: t('All four winds'), 8: t('All four winds, twice') }[hands / seatCount({ variant: v.id, opts: full })];
  return winds ? t('{winds}, {hands}', { winds, hands: count }) : count;
}

/** What a table plays, line by line, in the order people ask. `timing` where a clock can run. */
export function tableFacts(id: VariantId, opts: Opts, timing?: TimingConfig): Fact[] {
  const v = getVariant(id);
  const full = fullOpts(v, opts);
  const rules = v.coreRules(full);
  const table = { variant: id, config: { opts: full } };
  const value = pointValueOf(table);
  const preset = presetOf(id, opts);
  const facts: (Fact | false)[] = [
    v.optionDefs.some((d) => d.group !== 'match') && { id: 'rules', label: t('Table rules'), value: preset ? tr(preset.name) : t('Custom') },
    { id: 'length', label: t('Length'), value: lengthWords(v, full) },
    !!rules.startingPoints && { id: 'stack', label: value ? t('Starting money') : t('Starting points'), value: t('{sum} each', { sum: sum(table, rules.startingPoints) }) },
    !!value && { id: 'money', label: t('A point is worth'), value: dollars(value) },
    (rules.stakes ?? 1) > 1 && { id: 'stakes', label: t('Stakes'), value: t('×{stakes}', { stakes: rules.stakes! }) },
    !!rules.bust && { id: 'broke', label: t('Going broke'), value: t('Ends the match') },
    !!timing && { id: 'timer', label: t('Turn timer'), value: timing.enabled ? t('{n} seconds', { n: timing.turn }) : t('Off') },
  ];
  return facts.filter((f) => f !== false);
}

const valueWords = (v: Variant, key: string, value: OptionValue): string => {
  const choice = v.optionDefs.find((d) => d.key === key)?.choices?.find((c) => c.value === value);
  return choice ? tr(choice.label) : value === true ? t('On') : value === false ? t('Off') : String(value);
};

/** A line that is no longer what somebody agreed to. `was` is empty where there was no such line. */
export interface Changed extends Fact {
  was: string;
}

/** What is different about a table since somebody said yes to it. */
export function changesSince(was: { id: VariantId; opts: Opts; timing?: TimingConfig }, now: { id: VariantId; opts: Opts; timing?: TimingConfig }): Changed[] {
  // another game altogether: its lines have nothing to do with the old ones
  if (was.id !== now.id) return [{ id: 'game', label: t('Ruleset'), value: tr(getVariant(now.id).name), was: tr(getVariant(was.id).name) }];
  const before = tableFacts(was.id, was.opts, was.timing), after = tableFacts(now.id, now.opts, now.timing);
  const changed: Changed[] = after.flatMap((f) => {
    const old = before.find((x) => x.id === f.id)?.value ?? '';
    return old === f.value ? [] : [{ ...f, was: old }];
  });
  for (const f of before) if (!after.some((x) => x.id === f.id)) changed.push({ ...f, value: t('Off'), was: f.value });
  // a set of rules by name says it all; one of somebody's own has to be told option by option
  if (presetOf(now.id, now.opts)) return changed;
  const v = getVariant(now.id), a = fullOpts(v, was.opts), b = fullOpts(v, now.opts);
  for (const d of v.optionDefs) {
    if (d.group !== 'match' && a[d.key] !== b[d.key]) changed.push({ id: d.key, label: tr(d.label), value: valueWords(v, d.key, b[d.key]!), was: valueWords(v, d.key, a[d.key]!) });
  }
  return changed;
}
