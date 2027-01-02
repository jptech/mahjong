/** Where the table, the people around it and a phone's rack go, over every shape of screen people have. */
import { expect, test } from 'bun:test';
import { defaultsOf, VARIANT_LIST } from '@mahjong/engine';
import { CARD, framingFor, playSeating, rackFor, roomSeating, seatsFor, type Box, type Side, type Spots } from '../src/scene/framing.ts';

const SCREENS = [
  [320, 568], [360, 640], [390, 664], [390, 844], [430, 932], // phones
  [568, 320], [667, 375], [740, 340], [844, 390], [932, 430], // and on their side
  [768, 1024], [820, 1180], [1024, 768], [1180, 820], [1024, 1366], // tablets
  [700, 700], [900, 900], [1000, 660], [1100, 700], [1280, 640], [1440, 900], [1920, 1080], [3440, 1440],
] as const;
/** The tiles of a full hand, the drawn one included, in every ruleset. */
const HANDS = [...new Set(VARIANT_LIST.map((v) => 3 * (v.coreRules(defaultsOf(v)).forms?.sets ?? 4) + 2))];

/** About where the table ends up: what the camera does with the framing, without the perspective. */
function spotsOf(w: number, h: number, inset: { top: number; right: number; bottom: number; left: number }): Spots {
  const top = inset.top, near = h - inset.bottom, middle = (inset.left + w - inset.right) / 2;
  const half = Math.min((w - inset.left - inset.right) / 2, (near - top) * 0.95);
  return { far: { y: top, left: middle - half * 0.62, right: middle + half * 0.62 }, near: { y: near, left: middle - half, right: middle + half }, hand: { x: middle - half * 0.6, y: near - 80 } };
}

test('each shape of screen gets the arrangement made for it', () => {
  const seats = (shapes: readonly (readonly [number, number])[]) => [...new Set(shapes.map(([w, h]) => seatsFor(w, h)))];
  expect(seats([[320, 568], [390, 664], [390, 844], [430, 932], [600, 900]])).toEqual(['phone']);
  expect(seats([[568, 320], [844, 390], [932, 430], [1280, 540]])).toEqual(['side']);
  expect(seats([[768, 1024], [820, 1180], [700, 700], [900, 900], [750, 560], [601, 900]])).toEqual(['square']);
  expect(seats([[1024, 768], [1180, 820], [1000, 700]])).toEqual(['narrow']);
  expect(seats([[1000, 660], [1280, 640], [1440, 900], [1920, 1080], [3440, 1440]])).toEqual(['wide']);
});

test('a phone’s rack shows the whole hand of every ruleset inside the screen', () => {
  expect(HANDS).toContain(17);
  for (const [w, h] of SCREENS) for (const tiles of HANDS) {
    const rack = rackFor(w, h, tiles), seats = seatsFor(w, h), at = `${w}×${h}, ${tiles} tiles`;
    expect(!!rack, at).toBe(seats === 'phone' || seats === 'side');
    if (!rack) continue;
    expect(rack.columns * rack.rows, at).toBeGreaterThanOrEqual(tiles);
    // the row with the drawn tile, which stands apart; on its side a phone has a card at each end
    const row = rack.columns * rack.tile * 1.045 + rack.tile * 0.28;
    const { middle } = rack;
    expect(middle - row / 2, at).toBeGreaterThanOrEqual(seats === 'side' ? 148 : 9);
    expect(middle + row / 2, at).toBeLessThanOrEqual(w - (seats === 'side' ? 96 : 9));
    // out of the middle only for the sake of larger tiles
    if (middle !== w / 2) expect(rack.tile, at).toBeLessThanOrEqual(36);
    expect(rack.base - rack.tile * 0.67, at).toBeGreaterThan(0);
    expect(rack.base + (rack.rows - 1) * rack.pitch + rack.tile * 0.67, at).toBeLessThan(rack.height);
    // a finger hits one tile, and the table keeps the larger half of the screen
    if (seats === 'phone') expect(rack.tile, at).toBeGreaterThan(w < 360 ? 30 : 34);
    expect(rack.height, at).toBeLessThan(h * 0.5);
  }
});

test('the table always has room of its own, with or without people above it', () => {
  for (const [w, h] of SCREENS) for (const tiles of HANDS) for (const coach of [false, true]) {
    const f = framingFor('play', w, h, tiles, { panel: 0, coach });
    const wide = w - f.inset.left - f.inset.right, tall = h - f.inset.top - f.inset.bottom;
    expect(Math.min(wide, tall) / Math.min(w, h), `${w}×${h}, ${tiles} tiles, coach ${coach}`).toBeGreaterThan(0.38);
    // somebody reading the coach gets the row of people for it
    if (coach) expect(f.row).toBe(0);
  }
  // the panel of the table screen takes its width from the table, not from what is left of it
  expect(framingFor('room', 1440, 900, 14, { panel: 440, coach: false }).inset.right).toBe(470);
});

const inside = (b: Box, w: number, h: number, edge: number) => b.left >= -edge * b.size && b.left + b.size <= w + edge * b.size && b.top >= 0 && b.top + b.size <= h;
const apart = (a: Box, b: Box) => a.left + a.size * 0.9 <= b.left + b.size * 0.1 || b.left + b.size * 0.9 <= a.left + a.size * 0.1 || a.top + a.size <= b.top || b.top + b.size <= a.top;

test('people are on the screen and do not stand in front of each other', () => {
  const all: Side[] = [1, 2, 3];
  for (const [w, h] of SCREENS) {
    const f = framingFor('play', w, h), spots = spotsOf(w, h, f.inset);
    for (const others of [all, [1, 3] as Side[], [1, 2] as Side[]]) {
      const { box, cards } = playSeating(f, spots, w, h, others);
      const boxes = Object.values(box), at = `${w}×${h}, ${others.join()}`;
      for (const b of boxes) expect(inside(b, w, h, 0.05), at).toBe(true);
      for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(apart(a, b), at).toBe(true);
      // nobody where nobody sits
      for (const rel of all) if (!others.includes(rel)) expect(box[rel], at).toBeUndefined();
      expect(cards).toBeGreaterThan(spots.far.y);
      if (f.seats === 'wide') expect(Object.keys(box).length, at).toBe(others.length);
      if (f.seats === 'side') expect(boxes, at).toEqual([]);
    }
  }
});

test('the coach takes the corner of the player on your left, and nobody else’s', () => {
  const f = framingFor('play', 1440, 900, 14, { panel: 0, coach: true });
  expect(Object.keys(playSeating(f, spotsOf(1440, 900, f.inset), 1440, 900, [1, 2, 3]).box)).toEqual(['1', '2']);
});

test('before a game everybody and their cards fit beside the panel', () => {
  for (const [w, h] of [[1000, 660], [1100, 700], [1440, 900], [1920, 1080]] as const) {
    const panel = 440, room = w - panel, f = framingFor('room', w, h, 14, { panel, coach: false });
    const { box, card } = roomSeating(spotsOf(w, h, f.inset), room, h);
    for (const b of Object.values(box)) expect(inside(b, room, h, 0.05), `${w}×${h}`).toBe(true);
    for (const c of Object.values(card)) {
      expect(c.left, `${w}×${h}`).toBeGreaterThanOrEqual(0);
      expect(c.left + CARD, `${w}×${h}`).toBeLessThanOrEqual(room);
      expect(c.top, `${w}×${h}`).toBeLessThan(h - 60);
    }
  }
});
