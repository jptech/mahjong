/** How much the table spends on drawing, and how it finds what a device can manage. */
import { KEYS } from '../state/storage.ts';

/**
 * What each level spends. Measured with `bun run perf`: on a weak graphics chip nearly all of a
 * frame goes on shading pixels, so the levels differ in pixels, materials and antialiasing first.
 * `gloss` is the lacquered finish and the finest bevels; `smooth` is multisample antialiasing.
 */
export const QUALITY = {
  full: { pixels: 5_250_000, maxRatio: 2, shadow: 2048, gloss: true, smooth: true },
  balanced: { pixels: 1_800_000, maxRatio: 1.5, shadow: 1024, gloss: false, smooth: true },
  // without multisampling a frame costs half as much, which pays for drawing 1366×768 unscaled
  saver: { pixels: 1_050_000, maxRatio: 1.25, shadow: 0, gloss: false, smooth: false },
} as const;

export type Quality = keyof typeof QUALITY;

export function renderRatio(level: Quality, width: number, height: number, deviceRatio: number): number {
  const { pixels, maxRatio } = QUALITY[level];
  return Math.min(deviceRatio, maxRatio, Math.sqrt(pixels / (width * height)));
}

/** Frames closer together than this are skipped: 60 a second is smooth, and a 120 Hz screen would double the work. */
const MIN_FRAME_MS = 9.5;

/** Is it time to draw again? Every refresh up to 100 Hz, every second one on faster screens. */
export function frameDue(now: number, drawn: number): boolean {
  return now < drawn || now - drawn >= MIN_FRAME_MS;
}

/** How long a slowdown is remembered. It may have been some other program, so try again each day. */
const REMEMBER_MS = 24 * 60 * 60 * 1000;

/** The level to open a table at: the one this device settled on last, so it need not stutter to find it again. */
export function openingLevel(quality: 'high' | 'low', saved: string | null, now: number): Quality {
  if (quality === 'low') return 'saver';
  const [level, at] = (saved ?? '').split('@');
  const age = now - Number(at);
  return (level === 'balanced' || level === 'saver') && age >= 0 && age < REMEMBER_MS ? level : 'full';
}

export function savedLevel(): string | null {
  try {
    return localStorage.getItem(KEYS.quality);
  } catch {
    return null;
  }
}

/** Remember a level the table had to step down to, or forget it (null) when the player picks a setting. */
export function saveLevel(level: Quality | null): void {
  try {
    if (level) localStorage.setItem(KEYS.quality, `${level}@${Date.now()}`);
    else localStorage.removeItem(KEYS.quality);
  } catch {
    /* storage unavailable: the next table finds its level again */
  }
}

/**
 * Only sample consecutive animation frames. Ignore tab suspensions and avoid
 * changing resolution in response to a single shader compile or slow turn.
 * Stay at the chosen level unless the player changes settings.
 */
export class FrameBudget {
  private samples: number[] = [];

  constructor(public level: Quality) {}

  sample(ms: number): boolean {
    if (this.level === 'saver' || ms <= 0 || ms >= 1000) return false;
    this.samples.push(ms);
    if (this.samples.length < 12) return false;
    const lowerMedian = this.samples.sort((a, b) => a - b)[5]!;
    this.samples.length = 0;
    if (lowerMedian < 25) return false;
    this.level = this.level === 'balanced' || lowerMedian > 45 ? 'saver' : 'balanced';
    return true;
  }
}
