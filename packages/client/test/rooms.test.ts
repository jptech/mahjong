import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { AMBIENCE_RATE, LOOPS, type Ambience } from '../src/audio/ambience.ts';
import { roomById, ROOMS } from '../src/scene/rooms.ts';

function steady(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

describe('rooms', () => {
  test('each has its own name, picture and sound', () => {
    for (const key of ['id', 'name', 'sound'] as const) expect(new Set(ROOMS.map((r) => r[key])).size).toBe(ROOMS.length);
    for (const r of ROOMS) expect(existsSync(new URL(`../../../assets/img/room-${r.id}.webp`, import.meta.url))).toBe(true);
  });

  test('a room that is gone falls back to the first', () => {
    expect(roomById('winter').id).toBe('winter');
    expect(roomById('attic')).toBe(ROOMS[0]!);
  });
});

describe('room sounds', () => {
  const loops = Object.keys(LOOPS) as Ambience[];
  test.each(loops)('%s is quiet, never silent for long, and joins up', (kind) => {
    const { seconds, gain, make } = LOOPS[kind];
    const n = Math.floor(AMBIENCE_RATE * seconds);
    for (const ch of make(AMBIENCE_RATE, n, steady(5))) {
      const rms = (from: number, to: number) => gain * Math.sqrt(ch.subarray(from, to).reduce((sum, v) => sum + v * v, 0) / (to - from));
      // a discard peaks near 0.5
      expect(ch.reduce((m, v) => Math.max(m, Math.abs(v)), 0) * gain).toBeLessThan(0.06);
      expect(rms(0, n)).toBeGreaterThan(0.002);
      expect(rms(0, n)).toBeLessThan(0.008);
      for (let at = 0; at + AMBIENCE_RATE <= n; at += AMBIENCE_RATE) expect(rms(at, at + AMBIENCE_RATE)).toBeGreaterThan(0.0005);
      // the step across the join is no bigger than the steps either side of it
      const step = (i: number) => Math.abs(ch[(i + 1) % n]! - ch[i]!);
      const near = Array.from({ length: 1000 }, (_, i) => Math.max(step(i), step(n - 2 - i)));
      expect(step(n - 1)).toBeLessThanOrEqual(1.5 * Math.max(...near));
    }
  });
});
