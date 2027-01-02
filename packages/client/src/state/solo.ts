/**
 * The table you set up to play the house: what was played last time, ready to play again. Every
 * choice is kept as it is made.
 */
import { computed } from '@preact/signals';
import { PERSONAS, persona, type Level } from '@mahjong/ai';
import { seatCount, VARIANT_LIST, type RulesetConfig, type VariantId } from '@mahjong/engine';
import { clearSave, LocalMatch } from '../net/local.ts';
import { go, session } from './app.ts';
import type { Opts } from './match.ts';
import { GameSession, type SeatDisplay } from './session.ts';
import { settings, updateSettings } from './settings.ts';
import { aim } from './tables.ts';

export const soloConfig = computed<RulesetConfig>(() => {
  const s = settings.value;
  const variant = VARIANT_LIST.find((v) => v.id === s.lastVariant)?.id ?? 'riichi';
  return { variant, opts: s.lastOpts[variant] ?? {} };
});

export function setGame(variant: VariantId, opts?: Opts): void {
  updateSettings({ lastVariant: variant, ...(opts ? { lastOpts: { ...settings.value.lastOpts, [variant]: opts } } : {}) });
}

/** The cast for the three seats around yours, the one on your right first. Nobody sits there twice, or looks like you. */
export const guests = computed<string[]>(() => {
  const free = PERSONAS.map((p) => p.id).filter((id) => id !== settings.value.avatar);
  const chosen = settings.value.lastOpponents.filter((id, i, all) => free.includes(id) && all.indexOf(id) === i);
  return [...chosen, ...free.filter((id) => !chosen.includes(id))].slice(0, 3);
});
/** How many of them play. */
export const guestCount = computed(() => seatCount(soloConfig.value) - 1);
export const levels = computed<Level[]>(() => settings.value.lastLevels ?? guests.value.map(() => settings.value.level));

/** Put somebody in a seat (from 0). Whoever they are already playing as changes places with them. */
export function seatGuest(seat: number, id: string): void {
  const now = guests.value.slice(), other = now.indexOf(id);
  if (other >= 0) now[other] = now[seat]!;
  now[seat] = id;
  updateSettings({ lastOpponents: now });
}

/** How hard one guest plays, or all of them. */
export function setGuestLevel(level: Level, seat?: number): void {
  if (seat === undefined) return updateSettings({ level, lastLevels: null });
  const all = levels.value.map((l, i) => (i === seat ? level : l));
  updateSettings(all.every((l) => l === level) ? { level, lastLevels: null } : { lastLevels: all });
}

const you = (): SeatDisplay => ({ name: 'You', avatar: settings.value.avatar, kind: 'human', connected: true, you: true });
const atHouse = (id: string, level: string): SeatDisplay => ({ name: persona(id).name, avatar: id, kind: 'bot', persona: id, level, connected: true });

/** Sit down and play what is set up. */
export function startSolo(): void {
  const s = settings.value;
  session.value?.close();
  clearSave();
  const opponents = guests.value.slice(0, guestCount.value);
  const match = LocalMatch.start({ config: soloConfig.value, me: { name: s.name || 'You', avatar: s.avatar }, opponents, levels: levels.value, speed: s.speed });
  session.value = new GameSession(match, [you(), ...opponents.map((id, i) => atHouse(id, levels.value[i] ?? 'normal'))]);
  go('game');
}

/** Go on with the match that was saved. */
export function resumeSolo(): void {
  const match = LocalMatch.resume(settings.value.speed);
  if (!match) return;
  // it is what the table is set up for from now on: playing again should mean this game
  const house = match.seats.slice(1);
  setGame(match.config.variant, match.config.opts);
  updateSettings({ lastOpponents: house.map((s) => s.persona ?? 'owl') });
  session.value = new GameSession(match, [{ ...you(), avatar: match.seats[0]!.avatar }, ...house.map((s) => atHouse(s.persona ?? 'owl', s.level ?? 'normal'))]);
  go('game');
}

/** Get up from a table with the house. */
export function leaveSolo(): void {
  session.value?.close();
  session.value = null;
}

/** Let friends sit down at the table that is set up here. */
export function openSolo(): void {
  leaveSolo();
  aim.value = 'host';
  go('online');
}
