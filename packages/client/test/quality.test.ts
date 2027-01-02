import { describe, expect, test } from 'bun:test';
import { FrameBudget, frameDue, openingLevel, QUALITY, renderRatio } from '../src/scene/quality.ts';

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

  test('older laptop screens are drawn unscaled at every level', () => {
    for (const level of ['full', 'balanced', 'saver'] as const) expect(renderRatio(level, 1366, 768, 1)).toBe(1);
  });

  test.each([[60, 60], [75, 75], [100, 100], [120, 60], [144, 72], [240, 80]])('a %i Hz screen gets %i frames a second', (hz, fps) => {
    let drawn = -Infinity;
    let frames = 0;
    for (let i = 0; i < hz * 10; i++) {
      // refreshes never land exactly on time
      const now = (i * 1000) / hz + (i % 3) * 0.1;
      if (!frameDue(now, drawn)) continue;
      drawn = now;
      frames++;
    }
    expect(Math.abs(frames / 10 - fps)).toBeLessThanOrEqual(1);
  });

  test('a table opens at the level this device settled on, for a day', () => {
    const now = 1_800_000_000_000;
    const hour = 3_600_000;
    expect(openingLevel('high', null, now)).toBe('full');
    expect(openingLevel('high', `balanced@${now - hour}`, now)).toBe('balanced');
    expect(openingLevel('high', `saver@${now - 23 * hour}`, now)).toBe('saver');
    expect(openingLevel('high', `saver@${now - 25 * hour}`, now)).toBe('full');
    expect(openingLevel('low', `balanced@${now}`, now)).toBe('saver');
    // a clock set back, or a damaged value, is no reason to stay slow
    for (const bad of [`saver@${now + hour}`, 'saver', 'saver@', 'tiny@1', '@', '']) expect(openingLevel('high', bad, now)).toBe('full');
  });
});
