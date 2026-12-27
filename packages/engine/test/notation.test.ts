/** Bad notation must never silently become a different tile or a scoring set. */
import { expect, test } from 'bun:test';
import { isValidWall, parseKinds, parseTiles, scoreHand } from '../src/index.ts';

test('honors and bonus tiles use their own number ranges', () => {
  for (const s of ['0z', '8z', '9z', '0f', '5f', '0y', '5y', '0j', '2j', 'm', '1ps']) {
    expect(() => parseTiles(s)).toThrow();
    expect(() => parseKinds(s)).toThrow();
  }
  expect(parseKinds('0m0p0s')).toEqual(parseKinds('5m5p5s'));
  expect(parseKinds('1234f1234y11j')).toEqual([34, 35, 36, 37, 38, 39, 40, 41, 42, 42]);
  expect(parseTiles('11111111j')).toEqual([144, 145, 146, 147, 148, 149, 150, 151]);
  expect(() => parseTiles('111111111j')).toThrow();
  expect(parseTiles('1234f1234y')).toEqual([136, 137, 138, 139, 140, 141, 142, 143]);
  const wall = Array.from({ length: 136 }, (_, i) => i);
  wall[0] = 0.5;
  expect(isValidWall(wall, true, false)).toBe(false);
});

test('scoring notation requires one winning tile and real melds', () => {
  for (const spec of ['chi:123z', 'chi:89m1p', 'chi:135s', 'pon:123m', 'ankan:222m', 'kong:3333p', 'chi:123m:']) {
    expect(() => scoreHand({ hand: '123m456p789s5z', win: '5z', melds: [spec] })).toThrow();
  }
  for (const win of ['', '11m', '1f']) expect(() => scoreHand({ hand: '1m', win })).toThrow();
  expect(scoreHand({ variant: 'sichuan', hand: '123m345m789p5p', win: '5p', melds: ['chi:234m'] })).toBeNull();
  expect(scoreHand({ variant: 'sichuan', hand: '123m345m789p111z5p', win: '5p' })).toBeNull();
});
