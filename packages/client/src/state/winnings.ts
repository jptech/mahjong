/**
 * What the player has won or lost at money tables against the house, over every match on this
 * device. It is play money and a record, not a purse: no table is closed to anyone who is down.
 *
 * The match in progress counts from its last finished hand. Its result replaces the one before, so
 * replaying a save never counts a hand twice, and walking out on a bad match does not undo it.
 */
import { signal } from '@preact/signals';
import type { Game } from '@mahjong/engine';
import { t } from '../i18n/index.ts';
import { dollars, pointValueOf } from './money.ts';
import { KEYS } from './storage.ts';

export interface Winnings {
  /** Won and lost in the matches before the latest one. */
  before: number;
  /** The latest match, by its seed, and how it stands. */
  match: string;
  now: number;
  matches: number;
}

export const totalOf = (w: Winnings): number => w.before + w.now;

/** The record once the match `seed` stands at `now`. */
export const counted = (w: Winnings | null, seed: string, now: number): Winnings =>
  w?.match === seed ? { ...w, now } : { before: w ? totalOf(w) : 0, match: seed, now, matches: (w?.matches ?? 0) + 1 };

/** "You’re up $480,000", with the sign in words. */
export function standing(w: Winnings): string {
  const total = totalOf(w);
  const sum = dollars(Math.abs(total));
  return total > 0 ? t('You’re up {sum}', { sum }) : total < 0 ? t('You’re down {sum}', { sum }) : t('You’re even');
}

function load(): Winnings | null {
  try {
    const w = JSON.parse(localStorage.getItem(KEYS.winnings) ?? 'null') as Winnings | null;
    return w && [w.before, w.now, w.matches].every(Number.isFinite) && typeof w.match === 'string' ? w : null;
  } catch {
    return null;
  }
}

/** Null until a hand has been finished for money. */
export const winnings = signal<Winnings | null>(load());

export function setWinnings(w: Winnings | null): void {
  winnings.value = w;
  try {
    localStorage.setItem(KEYS.winnings, JSON.stringify(w));
  } catch {
    /* storage unavailable: it lasts as long as the page */
  }
}

/** Call whenever a solo match moves on. The player sits in seat 0. */
export function countWinnings(g: Game): void {
  const each = pointValueOf({ variant: g.state.config.variant, config: g.state.config });
  if (!each || (!g.over && g.state.hand?.phase.t !== 'handEnd')) return;
  const now = (g.state.points[0]! - g.rules.startingPoints) * each;
  const w = winnings.value;
  if (w?.match !== g.state.seed || w.now !== now) setWinnings(counted(w, g.state.seed, now));
}
