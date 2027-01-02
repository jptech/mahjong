/** Practice drill progress: the step last played and the best streak at each, kept in this browser. */
import { signal } from '@preact/signals';
import { DRILLS, type DrillId } from '../tutorial/drills.ts';
import { KEYS } from './storage.ts';

export interface DrillRecord {
  step: number;
  /** Best run of right answers, by step. */
  best: number[];
}
export type DrillRecords = Record<DrillId, DrillRecord>;

const whole = (x: unknown): number => (typeof x === 'number' && Number.isSafeInteger(x) && x > 0 ? x : 0);

/** Saved progress, with anything missing or damaged put back to the start. */
export function readDrills(raw: string | null): DrillRecords {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? 'null');
  } catch {
    /* damaged: start again */
  }
  const from = (id: DrillId): DrillRecord => {
    const steps = DRILLS.find((d) => d.id === id)!.steps.length;
    const r = ((saved as Partial<Record<DrillId, unknown>> | null | undefined)?.[id] ?? {}) as Partial<Record<keyof DrillRecord, unknown>>;
    const best = Array.isArray(r.best) ? (r.best as unknown[]) : [];
    return { step: Math.min(whole(r.step), steps - 1), best: Array.from({ length: steps }, (_, i) => whole(best[i])) };
  };
  return { waits: from('waits'), discard: from('discard') };
}

function load(): DrillRecords {
  try {
    return readDrills(localStorage.getItem(KEYS.drills));
  } catch {
    return readDrills(null);
  }
}

export const drills = signal<DrillRecords>(load());

function save(id: DrillId, r: DrillRecord): void {
  drills.value = { ...drills.value, [id]: r };
  try {
    localStorage.setItem(KEYS.drills, JSON.stringify(drills.value));
  } catch {
    /* storage unavailable */
  }
}

export const setStep = (id: DrillId, step: number): void => save(id, { ...drills.value[id], step });

/** Keep a streak if it beats the record for its step. */
export function recordStreak(id: DrillId, step: number, streak: number): void {
  const r = drills.value[id];
  if (streak <= (r.best[step] ?? 0)) return;
  save(id, { ...r, best: r.best.map((n, i) => (i === step ? streak : n)) });
}
