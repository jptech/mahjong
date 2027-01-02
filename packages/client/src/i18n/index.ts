/**
 * The languages of the game. English is written in the code, where it can be read in context, and
 * is the key to every translation:
 *
 *   t('Discard {tile}', { tile })        a sentence the client writes (typed: an unknown key or a
 *                                        missing parameter is a compile error)
 *   t('{n} tile|{n} tiles', { n })       singular and plural, chosen by `n`
 *   t('Right##answer')                   what follows ## is never shown. It tells apart words that
 *                                        English spells the same
 *   label(room.name)                     one of a list of such messages
 *   tr(variant.name)                     a fixed string that arrives as data, from the engine or the
 *                                        house players
 *   patternName(item)                    a scoring pattern
 *
 * The engine, saves and the network stay in English and know nothing of this. Every function here
 * reads the language signal, so a component that calls one is drawn again when the language
 * changes, in the middle of a hand if need be. `docs/localization.md` says how to add a language.
 */
import { computed } from '@preact/signals';
import { settings, updateSettings } from '../state/settings.ts';
import type { Lang } from './detect.ts';
import type { MessageKey, Pack } from './types.ts';
import { ZH } from './zh/index.ts';

export { LANGUAGES, type Lang } from './detect.ts';
export type { MessageKey } from './types.ts';

const PACKS: Record<Exclude<Lang, 'en'>, Pack> = { zh: ZH };

export const lang = computed<Lang>(() => settings.value.lang);
export const setLang = (next: Lang): void => updateSettings({ lang: next });

/** The translations in use, or null in English. */
export const pack = (): Pack | null => (lang.value === 'en' ? null : PACKS[lang.value]);

/** The parameters a message names: "{seat} wins on {tile}" → 'seat' | 'tile'. */
type Names<S extends string> = S extends `${string}{${infer N}}${infer Rest}` ? N | Names<Rest> : never;
/** Text with a singular and a plural always needs `n` to choose by. */
type Needs<S extends string> = Names<S> | (S extends `${string}|${string}` ? 'n' : never);
type Params<S extends string> = [Needs<S>] extends [never] ? [] : [params: Record<Needs<S>, string | number>];

const fill = (text: string, params?: Record<string, string | number>): string =>
  params ? text.replace(/\{(\w+)\}/g, (whole, name: string) => String(params[name] ?? whole)) : text;

/** "one|many": the form for `n`. Text without a bar has one form. */
function form(text: string, params?: Record<string, string | number>): string {
  const bar = text.indexOf('|');
  if (bar < 0) return text;
  return Number(params?.['n']) === 1 ? text.slice(0, bar) : text.slice(bar + 1);
}

export function t<K extends MessageKey>(key: K, ...[params]: Params<K>): string {
  const own = pack();
  const text = fill(form(own?.messages[key] ?? plain(key), params), params);
  return own ? own.tidy(text) : text;
}

/** A message picked from a list of the client's own, like the names of the rooms. Type the list as `MessageKey`. */
export const label = (key: MessageKey): string => pack()?.messages[key] ?? plain(key);

/**
 * Translate a string that comes as data. Where the exact words are not listed, the numbers in it
 * are taken out and put back: "3 Faan" is found as "# Faan". Anything unknown stays in English,
 * and `localization.test.ts` keeps anything the engine can say from being unknown.
 */
export function tr(text: string): string {
  const data = pack()?.data;
  if (!data) return plain(text);
  const exact = data[text];
  if (exact !== undefined) return exact;
  const numbers = text.match(NUMBER);
  const shape = numbers && data[text.replace(NUMBER, '#')];
  if (!shape) return plain(text);
  let i = 0;
  return shape.replace(/#/g, () => numbers[i++] ?? '');
}
/** Without the remark that tells it from its double. */
const plain = (key: string): string => key.replace(/##.*$/, '');
const NUMBER = /\d[\d,.]*\d|\d/g;

/** A scoring pattern as the player reads it, in one script: "All Pungs", "碰碰胡". */
export function patternName(item: { name: string; native?: string }): string {
  const p = pack();
  return p ? p.pattern(item) : item.name;
}

/** The pattern's own name beside the English. A reader of Chinese has just read it. */
export const nativeName = (item: { native?: string }): string => (pack() ? '' : (item.native ?? ''));

/** What stands between two sentences. */
export const gap = (): string => pack()?.gap ?? ' ';
/** Whole sentences, one after the other. Empty ones drop out. */
export const para = (...sentences: (string | false | null | undefined)[]): string => sentences.filter(Boolean).join(gap());
/** "A, B, C" */
export const listed = (items: readonly string[]): string => items.join(pack()?.comma ?? ', ');
/** "A, B and C" */
export const both = (items: readonly string[]): string =>
  items.length < 2 ? (items[0] ?? '') : listed(items.slice(0, -1)) + (pack()?.and ?? ' and ') + items.at(-1)!;

/** "A has declared riichi and B has three sets showing" */
export const clauses = (parts: readonly string[]): string => (pack() ? parts.join(pack()!.clause) : both(parts));

/** Keep one translated copy of something large, until the language changes. */
export function perLanguage<T, R>(make: (x: T) => R): (x: T) => R {
  const kept = new Map<Lang, Map<T, R>>();
  return (x) => {
    const now = lang.value;
    let copies = kept.get(now);
    if (!copies) kept.set(now, (copies = new Map()));
    let copy = copies.get(x);
    if (copy === undefined) copies.set(x, (copy = make(x)));
    return copy;
  };
}
