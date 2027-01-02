/**
 * The rooms the table can stand in. A room is data: the light that falls on the table, what the
 * tiles and lacquer reflect, the table's own wood and metal, how its picture sits behind the canvas
 * (`ui/art.ts` has the pictures) and what you hear. Everything is settled when the room is set, so
 * no room costs more per frame than another beyond one texture read for a cast shadow.
 */
import type { Ambience } from '../audio/ambience.ts';
import type { MessageKey } from '../i18n/index.ts';

type Spot = [x: number, y: number, z: number];

export interface RoomTheme {
  id: string;
  name: MessageKey;
  /** A few words for the settings screen. */
  blurb: MessageKey;
  sound: Ambience;
  /** The light from above, which casts the shadows; `cast` is the shape it has come through. */
  key: { colour: string; power: number; at: Spot; cast?: 'leaves' | 'panes' };
  /** Light from everywhere: from above, and bounced off the floor. */
  fill: { sky: string; floor: string; power: number };
  /** Three lamps around the room. Always three, so changing rooms rebuilds as little as possible. */
  lamps: [Lamp, Lamp, Lamp];
  /** What gloss reflects: the walls, and bright things standing in the room. */
  walls: { colour: string; power: number };
  glows: { colour: string; power: number; at: Spot; size: Spot }[];
  reflections: number;
  /** Rim: the colour of the grain, and the matte finish used at the lower quality levels. */
  wood: { grain: [number, number, number]; matte: string; matteGlow: string };
  metal: { gloss: string; matte: string; matteGlow: string };
  /** The dark under the table's edge. */
  under: string;
  /** How far the felt's corners fall into shadow, 0 to 1. */
  gloom: number;
  /** What the room's light does to the felt's colour, for the level that draws it unlit. */
  flat: [number, number, number];
  /** How the picture is toned down behind the table, and the colour its edges fall away to. */
  backdrop: { brightness: number; shade: string; depth: number };
}

interface Lamp { colour: string; power: number; at: Spot }

export const ROOMS: RoomTheme[] = [
  {
    id: 'teahouse',
    name: 'Rainy teahouse',
    blurb: 'Lanterns, and rain at the windows',
    sound: 'rain',
    key: { colour: '#fff1d8', power: 2450, at: [-8, 31, 5] },
    fill: { sky: '#ffeacb', floor: '#23150c', power: 0.32 },
    lamps: [
      { colour: '#ff9a4f', power: 54, at: [-18, 10, -15] },
      { colour: '#ffdcc1', power: 48, at: [19, 10, -13] },
      { colour: '#ffe1b9', power: 36, at: [0, 10, 20] },
    ],
    // dark panelling, a row of lanterns, a bright ceiling lamp and the blue of rain at the windows:
    // gloss reads as blue on one side and amber on the other
    walls: { colour: '#6b5a4c', power: 0.75 },
    glows: [
      { colour: '#fff0d8', power: 15, at: [-2, 14.6, 2], size: [11, 0.4, 9] },
      ...[-12, -6.5, 6.5, 12].map((x) => ({ colour: '#ffb066', power: 20, at: [x, 9.5, -15.6] as Spot, size: [2.4, 3, 0.4] as Spot })),
      ...[-7, 4].map((z) => ({ colour: '#ff9a50', power: 13, at: [-16.2, 9, z] as Spot, size: [0.4, 3, 2.4] as Spot })),
      { colour: '#7fa9c9', power: 5, at: [16.3, 6.5, -4], size: [0.3, 8, 11] },
      { colour: '#fff2df', power: 7, at: [0, 8, 16.3], size: [16, 5, 0.3] },
    ],
    reflections: 0.34,
    wood: { grain: [92, 40, 28], matte: '#b39a86', matteGlow: '#4a342b' },
    metal: { gloss: '#b89a5c', matte: '#80683a', matteGlow: '#0d0803' },
    under: '#120a08',
    gloom: 1,
    flat: [1.35, 1.35, 1.15],
    backdrop: { brightness: 0.8, shade: '20 10 8', depth: 0.7 },
  },
  {
    id: 'morning',
    name: 'Garden morning',
    blurb: 'Low sun through the leaves, and birdsong',
    sound: 'garden',
    // a low sun off to the left: long shadows, and the shade of a maple across the felt
    key: { colour: '#ffedc8', power: 3900, at: [-17, 27, 4], cast: 'leaves' },
    fill: { sky: '#dcebf7', floor: '#6b5a3a', power: 0.3 },
    lamps: [
      { colour: '#fff3d6', power: 46, at: [-18, 10, -15] },
      { colour: '#d8efd8', power: 40, at: [19, 10, -13] },
      { colour: '#eaf3ff', power: 44, at: [0, 10, 20] },
    ],
    walls: { colour: '#a9b79c', power: 0.8 },
    glows: [
      { colour: '#eaf4ff', power: 9, at: [-3, 14.6, 1], size: [13, 0.4, 10] },
      { colour: '#fff0c4', power: 26, at: [-16.2, 11, -2], size: [0.4, 5, 7] },
      { colour: '#cfe6b8', power: 3, at: [0, 6, -16.3], size: [28, 8, 0.3] },
      { colour: '#f4f8ff', power: 6, at: [0, 8, 16.3], size: [20, 7, 0.3] },
    ],
    reflections: 0.34,
    wood: { grain: [150, 112, 66], matte: '#bda48d', matteGlow: '#52402f' },
    metal: { gloss: '#e0b078', matte: '#94713f', matteGlow: '#150e05' },
    under: '#33261a',
    gloom: 0.5,
    flat: [2.3, 2.2, 1.9],
    backdrop: { brightness: 0.92, shade: '38 34 22', depth: 0.42 },
  },
  {
    id: 'night',
    name: 'Rooftop at night',
    blurb: 'City lights, a full moon and crickets',
    sound: 'night',
    key: { colour: '#e3e9ff', power: 2350, at: [10, 30, 8] },
    fill: { sky: '#a9bbf0', floor: '#151428', power: 0.34 },
    lamps: [
      { colour: '#ffb56b', power: 62, at: [-18, 10, -15] },
      { colour: '#8fb0ff', power: 70, at: [19, 10, -13] },
      { colour: '#f2e6dc', power: 40, at: [0, 10, 20] },
    ],
    walls: { colour: '#2c3350', power: 0.8 },
    glows: [
      { colour: '#dfe8ff', power: 13, at: [4, 14.6, 5], size: [7, 0.4, 6] },
      ...[-13, -9, -4, 1, 5, 9, 13].map((x, i) => ({ colour: i % 3 ? '#7fb2ff' : '#ffc98a', power: 11, at: [x, 4 + (i % 4) * 1.6, -15.6] as Spot, size: [0.9, 2 + (i % 3) * 1.6, 0.4] as Spot })),
      { colour: '#ffb56b', power: 15, at: [-16.2, 6, 2], size: [0.4, 2, 2] },
      { colour: '#f4ecff', power: 4.5, at: [0, 8, 16.3], size: [16, 5, 0.3] },
    ],
    reflections: 0.36,
    wood: { grain: [50, 42, 50], matte: '#b4a8b4', matteGlow: '#1a1a24' },
    metal: { gloss: '#b9bfca', matte: '#4a4b58', matteGlow: '#08080d' },
    under: '#080912',
    gloom: 1,
    flat: [0.6, 0.64, 0.8],
    backdrop: { brightness: 0.9, shade: '9 10 24', depth: 0.62 },
  },
  {
    id: 'winter',
    name: 'Winter fireside',
    blurb: 'Snow outside and a crackling fire',
    sound: 'fire',
    // snow light through tall windows on the left, the fire on the right
    key: { colour: '#f3f4ff', power: 2450, at: [-13, 29, 3], cast: 'panes' },
    fill: { sky: '#dbe6f7', floor: '#3a2114', power: 0.4 },
    lamps: [
      { colour: '#bcd4ff', power: 60, at: [-18, 10, -15] },
      { colour: '#ff8a3c', power: 190, at: [19, 8, -11] },
      { colour: '#ffe2c0', power: 40, at: [0, 10, 20] },
    ],
    walls: { colour: '#7a6450', power: 0.85 },
    glows: [
      { colour: '#ffeedd', power: 9, at: [0, 14.6, 2], size: [11, 0.4, 9] },
      ...[-9, -3, 3].map((x) => ({ colour: '#cfe0f6', power: 9, at: [x, 9, -15.6] as Spot, size: [4, 8, 0.4] as Spot })),
      { colour: '#ff7a2a', power: 34, at: [16.2, 3.6, -7], size: [0.4, 4, 6] },
      { colour: '#fff2df', power: 7, at: [0, 8, 16.3], size: [16, 5, 0.3] },
    ],
    reflections: 0.34,
    wood: { grain: [98, 64, 42], matte: '#b8a294', matteGlow: '#503e38' },
    metal: { gloss: '#b9835a', matte: '#a07c62', matteGlow: '#120b07' },
    under: '#140d09',
    gloom: 0.9,
    flat: [1.5, 1.5, 1.4],
    backdrop: { brightness: 0.85, shade: '22 14 10', depth: 0.6 },
  },
];

/** The room with this id, or the teahouse for one that no longer exists. */
export function roomById(id: string): RoomTheme {
  return ROOMS.find((r) => r.id === id) ?? ROOMS[0]!;
}
