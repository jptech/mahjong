/**
 * Where the 3D table stands on the screen: how steeply it is seen, which part of the canvas it has
 * to itself, where the people around it are, and on a phone the rack your hand stands on. Pure, so
 * the stage and what is drawn over it agree.
 */

/** `room`: around the table before and after a game, with a panel beside it. `play`: a game. */
export type Shot = 'room' | 'play';

/**
 * How the players are arranged around a game. `styles.css` lays everything over the table out by it
 * (`.game-screen[data-seats]`).
 *   wide    people beside the table, their cards below them
 *   narrow  too little room there for people: tall cards, and only the one across to see
 *   square  no room beside the table: the others along the top, you below
 *   phone   the same on an upright phone, with your hand on a rack
 *   side    a phone on its side: cards at both edges, and the rack
 */
export type Seats = 'wide' | 'narrow' | 'square' | 'phone' | 'side';

/** What shares the screen with the table. */
export interface Beside {
  /** The width a panel at the right takes up. */
  panel: number;
  /** Somebody is reading the coach, who needs the room more than the people do. */
  coach: boolean;
}

export interface Framing {
  shot: Shot;
  seats: Seats;
  coach: boolean;
  /** Radians above the horizon. */
  pitch: number;
  /** Pixels of the canvas left to others on each side. */
  inset: { top: number; right: number; bottom: number; left: number };
  /** What has to be seen: points on the table, in world space. */
  points: readonly (readonly [number, number, number])[];
  rack: Rack | null;
  /** The height of the people in a row along the top, or 0 when there is no room for them. */
  row: number;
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
  /** Centre of a row, from the left of the screen. */
  middle: number;
  /** From the end of a full row to the right of the screen. */
  end: number;
}

const deg = (x: number): number => (x * Math.PI) / 180;
const clamp = (x: number, least: number, most: number): number => Math.max(least, Math.min(most, x));

/** The rim, which is what a table looks like from further off. */
const RIM = [[-16.7, 0.3, -16.7], [16.7, 0.3, -16.7], [-16.7, 0.3, 16.7], [16.7, 0.3, 16.7]] as const;
/** The felt with everybody's tiles, and your hand on the near edge. The corners of the rim may run off the screen. */
const PLAY = [[0, 0.3, -16.7], [-9.5, 1.4, -12.8], [9.5, 1.4, -12.8], [-12.9, 1.4, -8], [12.9, 1.4, -8], [-12.9, 1.4, 6], [12.9, 1.4, 6], [-10.5, 2.3, 13.95], [10.5, 2.3, 13.95], [-10.5, 0.95, 15.6], [10.5, 0.95, 15.6]] as const;
/** The same without your hand, which has a rack of its own. */
const FELT = [[0, 0.3, -15.6], [-9.5, 1.4, -12.8], [9.5, 1.4, -12.8], [-12.9, 1.4, -8], [12.9, 1.4, -8], [-12.9, 1.4, 6], [12.9, 1.4, 6], [-12.3, 0.8, 13.2], [12.3, 0.8, 13.2]] as const;

/** Phones, held either way: your hand gets a rack, and the others are cards along the edges. */
const isSmall = (w: number, h: number): boolean => (w <= 600 && h > w) || (h <= 540 && w > h);

export function seatsFor(w: number, h: number): Seats {
  if (isSmall(w, h)) return h > w ? 'phone' : 'side';
  if (w / h <= 5 / 4 || w < 760) return 'square';
  return w / h < 1.5 ? 'narrow' : 'wide';
}

/** Along the top of a phone: the menu, and the cards of the others. The same of a square window. */
const PHONE_TOP = { bar: 62, cards: 78 };
const SQUARE_TOP = { bar: 72, cards: 84 };
/** Your own card and the buttons, below the table of a square window. */
const SQUARE_FOOT = 96;
/** People smaller than this are not worth the room they take from the table. */
const LEAST_ROW = 60;

/** What stands at the ends of the hand on a phone on its side: your card at the left, and two small buttons at the right. */
const SIDE_ENDS = { left: 150, right: 98 };

/** `tiles`: how many a full hand has, the drawn one included. */
export function rackFor(w: number, h: number, tiles: number): Rack | null {
  if (!isSmall(w, h)) return null;
  if (h > w) {
    const columns = Math.ceil(tiles / 2);
    // the drawn tile stands a little apart from the rest of its row
    const tile = Math.min(52, (w - 20) / (columns * 1.045 + 0.28));
    const pitch = tile * 1.34 + 12;
    const base = 24 + tile * 0.67;
    return { tile, columns, rows: 2, pitch, base, height: base + pitch + tile * 0.67 + 46, middle: w / 2, end: 10 };
  }
  // in the middle while its tiles are a good size there, else larger ones in all the room between the ends
  const { left, right } = SIDE_ENDS, long = tiles * 1.045 + 0.3;
  const centred = Math.min(46, (w - 2 * left) / long), most = Math.min(36, (w - left - right) / long);
  const tile = Math.max(centred, most), middle = most > centred ? (left + w - right) / 2 : w / 2;
  return { tile, columns: tiles, rows: 1, pitch: 0, base: 12 + tile * 0.67, height: 24 + tile * 1.34, middle, end: w - middle - (tile * long) / 2 };
}

export function framingFor(shot: Shot, w: number, h: number, tiles = 14, { panel, coach }: Beside = { panel: 0, coach: false }): Framing {
  const seats = seatsFor(w, h);
  if (shot === 'room') {
    return { shot, seats, coach, pitch: deg(41), inset: { top: h * 0.325, right: panel + 30, bottom: h * 0.115, left: 30 }, points: RIM, rack: null, row: 0 };
  }
  const rack = rackFor(w, h, tiles);
  /** The people get what the table leaves when it is as wide as the screen. */
  const spare = (taken: number, table: number, most: number) => {
    const row = coach ? 0 : Math.min(most, h - taken - table * w);
    return row < LEAST_ROW ? 0 : row;
  };
  switch (seats) {
    case 'phone': {
      const top = PHONE_TOP.bar + PHONE_TOP.cards, bottom = rack!.height + 4;
      const row = spare(top + bottom, 0.93, 110);
      return { shot, seats, coach, pitch: deg(60), inset: { top: top + row + 8, right: 2, bottom, left: 2 }, points: FELT, rack, row };
    }
    case 'side':
      return { shot, seats, coach, pitch: deg(50), inset: { top: 8, right: 150, bottom: rack!.height - 4, left: 150 }, points: FELT, rack, row: 0 };
    case 'square': {
      const top = SQUARE_TOP.bar + SQUARE_TOP.cards, bottom = SQUARE_FOOT;
      const row = spare(top + bottom, 0.84, 0.27 * w);
      return { shot, seats, coach, pitch: deg(54), inset: { top: top + row + 6, right: 8, bottom, left: 8 }, points: PLAY, rack, row };
    }
    default:
      return { shot, seats, coach, pitch: deg(44), inset: { top: h * 0.225, right: 8, bottom: h * 0.022, left: 8 }, points: PLAY, rack, row: 0 };
  }
}

// ───────────────────────────── people ─────────────────────────────

/** Where the edges of the table are on the screen, in pixels of the canvas. */
export interface Spots {
  far: { y: number; left: number; right: number };
  near: { y: number; left: number; right: number };
  /** The top left corner of a full hand where it stands on the near edge. */
  hand: { x: number; y: number };
}

/** A picture of somebody: square, in pixels. */
export interface Box { left: number; top: number; size: number }
/** Who sits where, as seen from your chair: 1 to your right, 2 across, 3 to your left. */
export type Side = 1 | 2 | 3;

/** The left and right edge of the table this far down it. */
function edges({ far, near }: Spots, down: number): { y: number; left: number; right: number } {
  const at = (a: number, b: number) => a + (b - a) * down;
  return { y: at(far.y, near.y), left: at(far.left, near.left), right: at(far.right, near.right) };
}

const centred = (x: number, bottom: number, size: number): Box => ({ left: x - size / 2, top: bottom - size, size });

/** The width of a card with somebody's name, before and after a game. */
export const CARD = 240;

/** Around the table before and after a game, beside a panel that is not counted in `w`. */
export function roomSeating(spots: Spots, w: number, h: number): { box: Record<Side, Box>; card: Record<0 | Side, { left: number; top: number }> } {
  const size = Math.min(0.285 * h, 0.25 * w);
  const { far, near } = spots;
  const side = edges(spots, 0.4);
  const left = Math.max(size / 2 + 8, side.left - size * 0.35);
  const right = Math.min(w - size / 2 - 8, side.right + size * 0.35);
  const middle = (far.left + far.right) / 2;
  return {
    box: { 1: centred(right, side.y, size), 2: centred(middle, far.y + size * 0.12, size), 3: centred(left, side.y, size) },
    card: {
      0: { left: middle - CARD / 2, top: Math.min(near.y - 44, h - 92) },
      1: { left: w - CARD - 14, top: side.y + 4 },
      2: { left: middle - CARD / 2, top: far.y + 26 },
      3: { left: 24, top: side.y + 4 },
    },
  };
}

/** In a game: the people there is room to see, and how far down the cards at the sides begin. */
export function playSeating(f: Framing, spots: Spots, w: number, h: number, others: readonly Side[]): { box: Partial<Record<Side, Box>>; cards: number } {
  const side = edges(spots, f.seats === 'wide' ? 0.39 : 0.3);
  const box: Partial<Record<Side, Box>> = {};
  if (f.seats === 'wide' || f.seats === 'narrow') {
    const size = 0.3 * h;
    for (const rel of others) {
      if (rel === 2) {
        // behind the far edge, which hides the lower end of the picture
        const across = clamp(spots.far.y - 0.055 * h, 0, 0.24 * h);
        box[2] = centred((spots.far.left + spots.far.right) / 2, spots.far.y + across * 0.06, across * 1.06);
      } else if (f.seats === 'wide' && !(f.coach && rel === 3)) { // the coach has the corner to your left
        box[rel] = centred(rel === 3 ? Math.max(size / 2 - 0.04 * size, side.left - size * 0.36) : Math.min(w - size / 2 + 0.04 * size, side.right + size * 0.36), side.y, size);
      }
    }
  } else if (f.row) {
    // above the row of cards, which hides the lower end
    const { bar } = f.seats === 'phone' ? PHONE_TOP : SQUARE_TOP;
    const size = f.row + 14;
    const order = [3, 2, 1].filter((rel): rel is Side => others.includes(rel as Side));
    order.forEach((rel, i) => {
      box[rel] = centred(((i + 0.5) / order.length) * w, bar + f.row + 12, size);
    });
  }
  return { box, cards: side.y };
}
