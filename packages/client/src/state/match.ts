/**
 * A table's options fall in two parts that people choose separately: the rules (presets) and the
 * match, how long and for how much (formats). These helpers split them, name them and say in plain
 * words what a match amounts to. Everything comes from the variant, so the setup screen, the lobby,
 * the table and the rule book agree.
 */
import { defaultsOf, getVariant, type Format, type OptionValue, type Preset, type Seat, type Variant, type VariantId } from '@mahjong/engine';
import { t } from '../i18n/index.ts';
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
