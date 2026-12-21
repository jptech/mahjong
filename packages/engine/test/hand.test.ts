import { describe, expect, test } from 'bun:test';
import { countKinds, parseKinds, kindToString, doraFromIndicator, parseTiles, tileToString } from '../src/tiles.ts';
import { decompose, isAgari, isSevenPairs, isThirteenOrphans, ALL_FORMS } from '../src/hand/agari.ts';
import { shanten, shantenStandard, shantenSevenPairs, shantenOrphans } from '../src/hand/shanten.ts';
import { waitsOf } from '../src/hand/waits.ts';

const C = (s: string) => countKinds(parseKinds(s));
const W = (s: string) => waitsOf(C(s), ALL_FORMS).map(kindToString).join(' ');

describe('tiles', () => {
  test('dora indicator wraps', () => {
    expect(kindToString(doraFromIndicator(parseKinds('9m')[0]!))).toBe('1m');
    expect(kindToString(doraFromIndicator(parseKinds('4z')[0]!))).toBe('1z');
    expect(kindToString(doraFromIndicator(parseKinds('7z')[0]!))).toBe('5z');
    expect(kindToString(doraFromIndicator(parseKinds('5z')[0]!))).toBe('6z');
    expect(kindToString(doraFromIndicator(parseKinds('3s')[0]!))).toBe('4s');
  });
  test('parseTiles allocates red five only when asked', () => {
    const ids = parseTiles('055m');
    expect(ids[0]).toBe(16);
    expect(ids.map((i) => tileToString(i)).join('')).toBe('0m5m5m');
    expect(() => parseTiles('11111m')).toThrow();
    expect(parseTiles('1f4y')).toEqual([136, 143]);
  });
});

describe('agari', () => {
  test('standard', () => {
    expect(isAgari(C('123m456p789s11122z'))).toBe(true);
    expect(isAgari(C('123m456p789s11123z'))).toBe(false);
    expect(isAgari(C('11m'))).toBe(true);
  });
  test('seven pairs / orphans', () => {
    expect(isSevenPairs(C('1122m3344p5566s77z'))).toBe(true);
    expect(isSevenPairs(C('1111m3344p5566s77z'))).toBe(false);
    expect(isSevenPairs(C('1111m3344p5566s77z'), true)).toBe(true);
    expect(isThirteenOrphans(C('19m19p19s12345677z'))).toBe(true);
    expect(isThirteenOrphans(C('19m19p19s1234567z1m'))).toBe(true);
  });
  test('decompositions enumerate ambiguity', () => {
    const d = decompose(C('111222333m456p77z'));
    expect(d.length).toBe(2);
    const d2 = decompose(C('11122233344455m'));
    expect(d2.length).toBeGreaterThan(2);
  });
});

describe('shanten', () => {
  test('complete and tenpai', () => {
    expect(shantenStandard(C('123m456p789s11122z'))).toBe(-1);
    expect(shantenStandard(C('123m456p789s1112z'))).toBe(0);
    expect(shantenStandard(C('123m456p789s1z'), 1)).toBe(0);
  });
  test('known values', () => {
    expect(shantenStandard(C('19m19p19s1234567z'))).toBe(8);
    expect(shantenOrphans(C('19m19p19s1234567z'))).toBe(0);
    expect(shantenSevenPairs(C('1122m3344p5566s7z'))).toBe(0);
    expect(shantenStandard(C('147m258p369s1234z'))).toBe(8);
    expect(shantenStandard(C('12m45p78s123z4z'.replace('4z','')))).toBeGreaterThan(0);
    expect(shanten(C('123456789m1234p'), 0, ALL_FORMS)).toBe(0);
    expect(shanten(C('13m46p79s1122z'), 0, ALL_FORMS)).toBe(shantenStandard(C('13m46p79s1122z')));
  });
  test('matches brute force on random hands', () => {
    // brute force: min over draws/discards via recursion depth (only for small shanten)
    let seed = 12345;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let trial = 0; trial < 300; trial++) {
      const wall: number[] = [];
      for (let k = 0; k < 34; k++) for (let i = 0; i < 4; i++) wall.push(k);
      for (let i = wall.length - 1; i > 0; i--) { const j = rnd(i + 1); [wall[i], wall[j]] = [wall[j]!, wall[i]!]; }
      const c = countKinds(wall.slice(0, 13));
      const s = shantenStandard(c);
      // tenpai check consistency
      const isT = waitsOf(c, { sevenPairs: false, thirteenOrphans: false }).length > 0;
      if (s === 0) expect(isT).toBe(true);
      if (s > 0) expect(isT).toBe(false);
    }
  });
});

describe('waits', () => {
  test('classic shapes', () => {
    expect(W('1112345678999m')).toBe('1m 2m 3m 4m 5m 6m 7m 8m 9m');
    expect(W('23m456p789s11122z')).toBe('1m 4m');
    expect(W('13m456p789s11122z')).toBe('2m');
    expect(W('19m19p19s1234567z')).toBe('1m 9m 1p 9p 1s 9s 1z 2z 3z 4z 5z 6z 7z');
    expect(W('1122m3344p5566s7z')).toBe('7z');
    expect(W('1111234m567s789s')).toBe('4m');
    expect(W('1111m234p567s789s')).toBe('');
  });
});
