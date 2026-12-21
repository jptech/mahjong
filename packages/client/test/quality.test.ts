import { describe, expect, test } from 'bun:test';
import { FrameBudget, QUALITY, renderRatio } from '../src/scene/quality.ts';

describe('adaptive rendering', () => {
  test('keeps normal desktop density and caps oversized buffers', () => {
    expect(renderRatio('full', 1440, 900, 2)).toBe(2);
    for (const level of ['full', 'balanced', 'saver'] as const) {
      const scale = renderRatio(level, 3840, 2160, 3);
      expect(Math.floor(3840 * scale) * Math.floor(2160 * scale)).toBeLessThanOrEqual(QUALITY[level].pixels);
      expect(renderRatio(level, 393, 852, 3)).toBe(QUALITY[level].maxRatio);
      expect(renderRatio(level, 393, 852, 1)).toBe(1);
    }
    expect(renderRatio('saver', 1440, 900, 1)).toBeLessThan(1);
  });

  test('isolated stutters and long pauses do not lower quality', () => {
    const budget = new FrameBudget('full');
    for (const ms of [0, 5000, 140, 55, 35, 1000, ...Array(9).fill(16)]) {
      expect(budget.sample(ms)).toBe(false);
    }
    expect(budget.level).toBe('full');
  });

  test('steps down on sustained slowness and stays stable after recovery', () => {
    const budget = new FrameBudget('full');
    for (let i = 0; i < 11; i++) expect(budget.sample(30)).toBe(false);
    expect(budget.sample(30)).toBe(true);
    expect(budget.level).toBe('balanced');
    for (let i = 0; i < 24; i++) expect(budget.sample(16)).toBe(false);
    for (let i = 0; i < 12; i++) budget.sample(32);
    expect(budget.level).toBe('saver');
  });

  test.each([80, 300])('very slow frames (%i ms) skip the intermediate step', (ms) => {
    const budget = new FrameBudget('full');
    for (let i = 0; i < 12; i++) budget.sample(ms);
    expect(budget.level).toBe('saver');
    expect(budget.sample(80)).toBe(false);
  });
});
