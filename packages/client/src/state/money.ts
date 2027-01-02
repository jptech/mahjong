/**
 * How a table's scores read: in points, or in play money where the match is played for it. Scoring
 * and the engine always count points. Anything that tells a player what was won, lost or is held
 * goes through here, so a table never mixes the two.
 */
import { getVariant, type OptionValue, type VariantId } from '@mahjong/engine';
import { pack, perLanguage, t } from '../i18n/index.ts';

export type Table = { variant: VariantId; config: { opts: Record<string, OptionValue> } };

/** Dollars a point stands for, or 0 at a table that counts points. */
export const pointValueOf = (t: Table): number => getVariant(t.variant).coreRules(t.config.opts).pointValue ?? 0;

const whole = (n: number) => n.toLocaleString('en-US');
/** Cut to four figures where there is little room: $12.35M, $1.204B, $40K, or $1235万. */
const brief = perLanguage((_: 'all') => new Intl.NumberFormat(pack()?.locale ?? 'en-US', { notation: 'compact', maximumSignificantDigits: 4 }));

/** The sizes worth cutting short: a total on a plate, and a change squeezed in beside it. */
export const LONG = 10_000_000;
export const TIGHT = 10_000;

/** `cut` is the size from which the sum is cut short. By default it is always written out. */
export function dollars(n: number, cut = Infinity): string {
  const size = Math.abs(n);
  return `${n < 0 ? '-' : ''}$${size >= cut ? brief('all').format(size) : whole(size)}`;
}

/** Turns points into what is counted here (dollars, or the points themselves), for a figure that runs to its value. */
export const unitOf = (t: Table): number => pointValueOf(t) || 1;
/** Writes an amount already in that unit. */
export const writer = (t: Table, cut = Infinity): ((amount: number) => string) => (pointValueOf(t) ? (n) => dollars(n, cut) : whole);

/** What `points` come to, as a bare figure: "8,000" or "$320,000". */
export function sum(t: Table, points: number, cut = Infinity): string {
  const each = pointValueOf(t);
  return each ? dollars(points * each, cut) : whole(points);
}

/** The same with its sign, for a change: "+8,000", "-$320,000". */
export const change = (table: Table, points: number, cut = Infinity): string => (points > 0 ? '+' : '') + sum(table, points, cut);

/** For a sentence, where points need their word: "8,000 points", "$320,000". */
export const worth = (table: Table, points: number): string => (pointValueOf(table) ? sum(table, points) : t('{n} point|{n} points', { n: sum(table, points) }));
