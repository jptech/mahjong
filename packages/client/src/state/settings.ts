import { effect, signal } from '@preact/signals';
import type { Level } from '@mahjong/ai';
import { detectLang, LANGUAGES, type Lang } from '../i18n/detect.ts';
import { KEYS } from './storage.ts';

export interface Settings {
  lang: Lang;
  name: string;
  avatar: string;
  /** The room the table stands in (see `scene/rooms.ts`). */
  room: string;
  felt: string;
  tiles: string;
  /** Animation and bot pacing speed: 0.75 relaxed, 1 normal, 1.5 brisk, 2.5 fast. */
  speed: number;
  labels: boolean;
  confirmDiscard: boolean;
  hints: boolean;
  /** Hovering (or tapping) a tile names it: number and suit, characters, category. */
  tileNames: boolean;
  /** Shade discards that were thrown straight back as drawn. */
  discardMarks: boolean;
  /** In games against the house, suggest a move for each decision and say why. */
  coach: boolean;
  volume: number;
  muted: boolean;
  /** The quiet sound of the room while you play. */
  ambience: boolean;
  reducedMotion: boolean;
  quality: 'high' | 'low';
  /** Last used setup per variant (preset id + options). */
  lastVariant: string;
  lastOpts: Record<string, Record<string, boolean | number | string>>;
  lastOpponents: string[];
  /** How hard each of them plays, where they differ. */
  lastLevels: Level[] | null;
  /** How hard the house plays. */
  level: Level;
  /** Show the tables you host to people on your network. */
  listed: boolean;
}

const KEY = KEYS.settings;

const prefersReduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const DEFAULTS: Settings = {
  // the browser's choice; tests and scripts have no languages to ask and read English
  lang: detectLang(typeof document === 'undefined' ? [] : navigator.languages),
  name: '',
  avatar: 'cat',
  room: 'teahouse',
  felt: 'jade',
  tiles: 'jade',
  speed: 1,
  labels: false,
  confirmDiscard: false,
  hints: true,
  tileNames: true,
  discardMarks: true,
  coach: false,
  volume: 0.7,
  muted: false,
  ambience: true,
  reducedMotion: prefersReduced,
  quality: 'high',
  lastVariant: 'riichi',
  lastOpts: {},
  lastOpponents: ['crane', 'tiger', 'fox'],
  lastLevels: null,
  level: 'normal',
  listed: true,
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
      return LANGUAGES.some((l) => l.id === s.lang) ? s : { ...s, lang: DEFAULTS.lang };
    }
  } catch {
    /* ignore */
  }
  return { ...DEFAULTS };
}

export const settings = signal<Settings>(load());

effect(() => {
  const s = settings.value;
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
});

export function updateSettings(patch: Partial<Settings>): void {
  settings.value = { ...settings.value, ...patch };
}
