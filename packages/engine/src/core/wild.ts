/**
 * Wild tiles in ordinary hands (Hangzhou, Wuhan): which kind is wild this hand, and the hand forms
 * that follow from it. Everything that asks how far a hand is from winning takes its forms from
 * here, so the engine, the hints and the bots count the wild tiles the same way.
 */
import type { HandForms } from '../hand/agari.ts';
import { CHUN, HATSU, kindOf, NORTH, type Kind } from '../tiles.ts';
import type { CoreRules, DiscardRecord, Meld } from './types.ts';

/** Ring position of the tile turned over to set the wild: inside the undrawn end of the wall. */
export const wildPosition = (wallSize: number): number => wallSize - 10;

/**
 * The kind after the one turned over: 9 goes back to 1 and North to East. Red Dragons have their
 * own part to play and are never wild, so Green and White follow each other.
 */
export function wildAfter(k: Kind): Kind {
  if (k < 27) return k % 9 === 8 ? k - 8 : k + 1;
  if (k <= NORTH) return k === NORTH ? 27 : k + 1;
  return k === HATSU ? 31 : HATSU;
}

/** Kinds set aside one at a time as kongs, where the rules have that. */
export const soloKongKinds = (rules: Pick<CoreRules, 'soloKongs'>, wild: Kind | undefined): Kind[] =>
  rules.soloKongs ? [CHUN, ...(wild === undefined ? [] : [wild])] : [];

/** What a hand with these melds can win as. A loose hand needs its melds to fit as well. */
export function handForms(rules: Pick<CoreRules, 'forms' | 'soloKongs'>, wild: Kind | undefined, melds: readonly Meld[]): HandForms {
  const { forms } = rules;
  if (wild === undefined && !forms.loose && !rules.soloKongs) return forms;
  const { loose, ...rest } = forms;
  const fits = loose?.filter((kinds) => melds.every((m) => m.tiles.every((t) => kinds.includes(kindOf(t)))));
  return {
    ...rest,
    ...(fits?.length ? { loose: fits } : {}),
    ...(wild === undefined ? {} : { wild }),
    ...(rules.soloKongs ? { idle: [CHUN] } : {}),
  };
}

/** Wild tiles thrown one after another up to now. `next` are discards about to be made. */
export function wildsThrown(discards: readonly Pick<DiscardRecord, 'tile'>[], wild: Kind | undefined, next: readonly Kind[] = []): number {
  if (wild === undefined) return 0;
  const kinds = [...discards.map((d) => kindOf(d.tile)), ...next];
  let n = 0;
  while (n < kinds.length && kinds[kinds.length - 1 - n] === wild) n++;
  return n;
}
