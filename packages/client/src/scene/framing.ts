/**
 * Where the 3D table stands on the screen: how steeply it is seen, which part of the canvas it has
 * to itself, and on a phone the rack your hand stands on. Pure, so the HUD and the stage agree.
 */

/** `room`: around the table before and after a game, with a panel beside it. `play`: a game. */
export type Shot = 'room' | 'play';

export interface Framing {
  shot: Shot;
  /** Radians above the horizon. */
  pitch: number;
  /** Pixels of the canvas left to others on each side. */
  inset: { top: number; right: number; bottom: number; left: number };
  /** What has to be seen: points on the table, in world space. */
  points: readonly (readonly [number, number, number])[];
  rack: Rack | null;
}

/** The rack along the bottom edge of a phone. Sizes in CSS pixels. */
export interface Rack {
  /** From the bottom of the screen to the top of the rack. */
  height: number;
  /** Width of a tile, and how many go in a row. */
  tile: number;
  columns: number;
  rows: number;
  /** Centre of the first row, from the bottom of the screen. */
  base: number;
  /** Space between the rows, centre to centre. */
  pitch: number;
}

const deg = (x: number): number => (x * Math.PI) / 180;

/** The rim, which is what a table looks like from further off. */
const RIM = [[-16.7, 0.3, -16.7], [16.7, 0.3, -16.7], [-16.7, 0.3, 16.7], [16.7, 0.3, 16.7]] as const;
/** The felt with everybody's tiles, and your hand on the near edge. The corners of the rim may run off the screen. */
const PLAY = [[0, 0.3, -16.7], [-9.5, 1.4, -12.8], [9.5, 1.4, -12.8], [-12.9, 1.4, -8], [12.9, 1.4, -8], [-12.9, 1.4, 6], [12.9, 1.4, 6], [-10.5, 2.3, 13.95], [10.5, 2.3, 13.95], [-10.5, 0.95, 15.6], [10.5, 0.95, 15.6]] as const;
/** The same without your hand, which has a rack of its own. */
const FELT = [[0, 0.3, -15.6], [-9.5, 1.4, -12.8], [9.5, 1.4, -12.8], [-12.9, 1.4, -8], [12.9, 1.4, -8], [-12.9, 1.4, 6], [12.9, 1.4, 6], [-12.3, 0.8, 13.2], [12.3, 0.8, 13.2]] as const;

/** Phones, held either way: your hand gets a rack, and the others are cards along the edges. */
export const isSmall = (w: number, h: number): boolean => (w <= 600 && h > w) || (h <= 540 && w > h);
/** Too narrow to sit beside the table: everyone goes along the top. */
export const isSquare = (w: number, h: number): boolean => !isSmall(w, h) && (w / h <= 5 / 4 || w < 900);

/** The height of the people and their names along the top of an upright phone. */
export const PHONE_TOP = 250;

/** `tiles`: how many a full hand has, the drawn one included. */
export function rackFor(w: number, h: number, tiles: number): Rack | null {
  if (!isSmall(w, h)) return null;
  if (h > w) {
    const columns = Math.ceil(tiles / 2);
    // the drawn tile stands a little apart from the rest of its row
    const tile = Math.min(52, (w - 20) / (columns * 1.045 + 0.28));
    const pitch = tile * 1.34 + 12;
    const base = 24 + tile * 0.67;
    return { tile, columns, rows: 2, pitch, base, height: base + pitch + tile * 0.67 + 46 };
  }
  const tile = Math.min(46, (w - 300) / (tiles * 1.045 + 0.3));
  return { tile, columns: tiles, rows: 1, pitch: 0, base: 12 + tile * 0.67, height: 24 + tile * 1.34 };
}

/** `side`: the width the panel beside the table takes up. */
export function framingFor(shot: Shot, w: number, h: number, tiles = 14, side = 0): Framing {
  if (shot === 'room') {
    return { shot, pitch: deg(41), inset: { top: h * 0.325, right: side + 30, bottom: h * 0.115, left: 30 }, points: RIM, rack: null };
  }
  const rack = rackFor(w, h, tiles);
  if (rack) {
    return h > w
      ? { shot, pitch: deg(60), inset: { top: PHONE_TOP + 8, right: 2, bottom: rack.height + 4, left: 2 }, points: FELT, rack }
      : { shot, pitch: deg(50), inset: { top: 8, right: 150, bottom: rack.height - 4, left: 150 }, points: FELT, rack };
  }
  if (isSquare(w, h)) return { shot, pitch: deg(54), inset: { top: Math.min(210, h * 0.24), right: 8, bottom: 14, left: 8 }, points: PLAY, rack };
  return { shot, pitch: deg(44), inset: { top: h * 0.225, right: 8, bottom: h * 0.022, left: 8 }, points: PLAY, rack };
}
