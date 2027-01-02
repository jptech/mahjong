import { signal } from '@preact/signals';
import type { VariantId } from '@mahjong/engine';
import type { Atlas } from '../art/atlas.ts';
import type { GameSession } from './session.ts';
import type { OnlineClient } from '../net/online.ts';

export type Screen = 'loading' | 'title' | 'setup' | 'game' | 'online' | 'rules' | 'learn' | 'drills';

export const screen = signal<Screen>('loading');
export const atlas = signal<Atlas | null>(null);
export const session = signal<GameSession | null>(null);
export const online = signal<OnlineClient | null>(null);
export const settingsOpen = signal(false);
/** Rules page to open (section id). */
export type RulesPage = VariantId | 'basics' | 'controls';
export const rulesPage = signal<RulesPage>('basics');
/** Screen to return to from rules / settings. */
export const returnTo = signal<Screen>('title');

export function go(s: Screen): void {
  screen.value = s;
}
