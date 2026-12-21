/** Bound both the canvas and the shadow pass, independently of CSS layout. */
export const QUALITY = {
  full: { pixels: 5_250_000, maxRatio: 2, shadow: 2048 },
  balanced: { pixels: 1_800_000, maxRatio: 1.5, shadow: 1024 },
  saver: { pixels: 900_000, maxRatio: 1.25, shadow: 0 },
} as const;

export type Quality = keyof typeof QUALITY;

export function renderRatio(level: Quality, width: number, height: number, deviceRatio: number): number {
  const { pixels, maxRatio } = QUALITY[level];
  return Math.min(deviceRatio, maxRatio, Math.sqrt(pixels / (width * height)));
}

/**
 * Only sample consecutive animation frames. Ignore tab suspensions and avoid
 * changing resolution in response to a single shader compile or slow turn.
 * Stay at the chosen level for this table unless the player changes settings.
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
