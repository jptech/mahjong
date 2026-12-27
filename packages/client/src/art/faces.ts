/**
 * Procedural tile faces. Every face is an SVG in a 100 × 136 box; the bird (1 sou) and the bonus
 * tiles composite a painted image on top (see atlas.ts), multiplied onto the ivory.
 *
 * Kinds: 0–8 characters, 9–17 circles, 18–26 bamboo, 27–30 winds, 31–33 dragons (white, green, red),
 * 34–37 flowers, 38–41 seasons. `red` selects the red-five variant.
 */
import { GLYPHS } from './glyphs.ts';

export const FACE_W = 100;
export const FACE_H = 136;

export const INK = '#111a32';
export const RED = '#be1a15';
export const GREEN = '#047958';
export const BLUE = '#1554a5';
export const IVORY = '#f6efe0';

const NUMERALS = '一二三四五六七八九';
const WINDS = '東南西北';
const FLOWER_GLYPHS = '梅蘭菊竹';
const SEASON_GLYPHS = '春夏秋冬';

/** Place a glyph so its ink box is centred on (cx, cy) at the given em size. */
function glyph(ch: string, cx: number, cy: number, em: number, fill: string, squash = 1): string {
  const g = GLYPHS[ch];
  if (!g) throw new Error(`missing glyph ${ch}`);
  const s = em / 1000;
  const [x0, y0, x1, y1] = g.box;
  const tx = cx - ((x0 + x1) / 2) * s;
  const ty = cy - ((y0 + y1) / 2) * s * squash;
  return `<path d="${g.d}" fill="${fill}" stroke="${fill}" stroke-width="8" stroke-linejoin="round" transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${s.toFixed(4)} ${(s * squash).toFixed(4)})"/>`;
}

// ───────────────────────────── circles ─────────────────────────────

function dot(cx: number, cy: number, r: number, color: string): string {
  const notches: string[] = [];
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    notches.push(`<circle cx="${(cx + Math.cos(a) * r * 0.885).toFixed(2)}" cy="${(cy + Math.sin(a) * r * 0.885).toFixed(2)}" r="${(r * 0.068).toFixed(2)}" fill="${IVORY}"/>`);
  }
  return [
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`,
    ...notches,
    `<circle cx="${cx}" cy="${cy}" r="${(r * 0.64).toFixed(2)}" fill="${IVORY}"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${(r * 0.48).toFixed(2)}" fill="${color}"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${(r * 0.18).toFixed(2)}" fill="${IVORY}"/>`,
  ].join('');
}

/** The one-circle medallion. */
function bigDot(cx: number, cy: number): string {
  const parts: string[] = [];
  const R = 40;
  parts.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="${GREEN}"/>`);
  // scalloped ivory ring
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    parts.push(`<circle cx="${(cx + Math.cos(a) * R * 0.86).toFixed(2)}" cy="${(cy + Math.sin(a) * R * 0.86).toFixed(2)}" r="${(R * 0.075).toFixed(2)}" fill="${IVORY}"/>`);
  }
  parts.push(`<circle cx="${cx}" cy="${cy}" r="${R * 0.76}" fill="${IVORY}"/>`);
  parts.push(`<circle cx="${cx}" cy="${cy}" r="${R * 0.68}" fill="${BLUE}"/>`);
  // eight petals
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 360;
    parts.push(
      `<ellipse cx="${cx}" cy="${cy - R * 0.43}" rx="${R * 0.11}" ry="${R * 0.2}" fill="${IVORY}" transform="rotate(${a} ${cx} ${cy})"/>`,
    );
  }
  parts.push(`<circle cx="${cx}" cy="${cy}" r="${R * 0.3}" fill="${RED}"/>`);
  parts.push(`<circle cx="${cx}" cy="${cy}" r="${R * 0.19}" fill="${IVORY}"/>`);
  parts.push(`<circle cx="${cx}" cy="${cy}" r="${R * 0.1}" fill="${RED}"/>`);
  return parts.join('');
}

type DotSpec = [number, number, number, string];
const B = BLUE, G = GREEN, R_ = RED;
const PIN_LAYOUT: Record<number, DotSpec[]> = {
  2: [[50, 38, 18, G], [50, 98, 18, B]],
  3: [[25, 29, 15.5, B], [50, 68, 15.5, R_], [75, 107, 15.5, G]],
  4: [[29, 41, 16.5, B], [71, 41, 16.5, G], [29, 95, 16.5, G], [71, 95, 16.5, B]],
  5: [[26, 32, 14.5, B], [74, 32, 14.5, G], [50, 68, 14.5, R_], [26, 104, 14.5, G], [74, 104, 14.5, B]],
  6: [[30, 27, 13.5, G], [70, 27, 13.5, G], [30, 74, 13.5, R_], [70, 74, 13.5, R_], [30, 108, 13.5, R_], [70, 108, 13.5, R_]],
  7: [[24, 21, 11.5, G], [50, 33, 11.5, G], [76, 45, 11.5, G], [30, 80, 12.5, R_], [70, 80, 12.5, R_], [30, 111, 12.5, R_], [70, 111, 12.5, R_]],
  8: [[31, 22, 12.4, B], [69, 22, 12.4, B], [31, 52, 12.4, B], [69, 52, 12.4, B], [31, 84, 12.4, B], [69, 84, 12.4, B], [31, 114, 12.4, B], [69, 114, 12.4, B]],
  9: [
    [22, 29, 11.8, B], [50, 29, 11.8, B], [78, 29, 11.8, B],
    [22, 68, 11.8, R_], [50, 68, 11.8, R_], [78, 68, 11.8, R_],
    [22, 107, 11.8, G], [50, 107, 11.8, G], [78, 107, 11.8, G],
  ],
};

function pinFace(n: number, red: boolean): string {
  if (n === 1) return bigDot(50, 68);
  return PIN_LAYOUT[n]!.map(([x, y, r, c]) => dot(x, y, r * 1.07, red ? RED : c)).join('');
}

// ───────────────────────────── bamboo ─────────────────────────────

function shade(hex: string, k: number): string {
  const v = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((v >> s) & 255) * k)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function stick(cx: number, cy: number, len: number, color: string, angle = 0, w = 13): string {
  const top = cy - len / 2;
  const dark = shade(color, 0.72);
  const hw = w / 2;
  const seg = (y0: number, y1: number) =>
    `<rect x="${cx - hw}" y="${y0}" width="${w}" height="${y1 - y0}" rx="${hw * 0.9}" fill="${color}"/>` +
    `<rect x="${cx - 0.8}" y="${y0 + 3}" width="1.6" height="${Math.max(0, y1 - y0 - 6)}" rx="0.8" fill="${IVORY}" opacity="0.54"/>`;
  const mid = cy;
  const node = (y: number) => `<rect x="${cx - hw - 1.2}" y="${y - 1.6}" width="${w + 2.4}" height="3.2" rx="1.6" fill="${dark}"/>`;
  return `<g transform="rotate(${angle} ${cx} ${cy})">${seg(top, mid - 0.6)}${seg(mid + 0.6, top + len)}${node(top + 0.9)}${node(mid)}${node(top + len - 0.9)}</g>`;
}

type StickSpec = [number, number, number, string, number?];
const SOU_LAYOUT: Record<number, StickSpec[]> = {
  2: [[50, 38, 40, G], [50, 98, 40, B]],
  3: [[50, 38, 40, B], [32, 98, 40, G], [68, 98, 40, G]],
  4: [[32, 38, 40, G], [68, 38, 40, B], [32, 98, 40, B], [68, 98, 40, G]],
  5: [[24, 36, 38, G], [76, 36, 38, B], [50, 68, 38, R_], [24, 100, 38, B], [76, 100, 38, G]],
  6: [[24, 38, 40, G], [50, 38, 40, G], [76, 38, 40, G], [24, 98, 40, B], [50, 98, 40, B], [76, 98, 40, B]],
  7: [[50, 21, 28, R_], [24, 66, 30, G], [50, 66, 30, G], [76, 66, 30, G], [24, 107, 30, B], [50, 107, 30, B], [76, 107, 30, B]],
  8: [
    [15, 37, 40, G], [36, 37, 42, G, 22], [64, 37, 42, G, -22], [85, 37, 40, G],
    [15, 99, 40, B], [36, 99, 42, B, -22], [64, 99, 42, B, 22], [85, 99, 40, B],
  ],
  9: [
    [23, 28, 32, G], [50, 28, 32, R_], [77, 28, 32, B],
    [23, 68, 32, G], [50, 68, 32, R_], [77, 68, 32, B],
    [23, 108, 32, G], [50, 108, 32, R_], [77, 108, 32, B],
  ],
};

function souFace(n: number, red: boolean): string {
  return SOU_LAYOUT[n]!.map(([x, y, l, c, a]) => stick(x, y, l, red ? RED : c, a ?? 0)).join('');
}

// ───────────────────────────── characters & honors ─────────────────────────────

function manFace(n: number, red: boolean): string {
  const ch = NUMERALS[n - 1]!;
  // flat numerals (一二三) read better slightly larger
  const em = n <= 3 ? 65 : 57;
  return glyph(ch, 50, 36, em, red ? RED : INK) + glyph('萬', 50, 94, 62, RED);
}

function whiteDragon(): string {
  return (
    `<rect x="17" y="20" width="66" height="96" rx="5" fill="none" stroke="${BLUE}" stroke-width="6"/>` +
    `<rect x="25" y="28" width="50" height="80" rx="2.5" fill="none" stroke="${BLUE}" stroke-width="1.6"/>`
  );
}

function honorFace(kind: number): string {
  if (kind <= 30) return glyph(WINDS[kind - 27]!, 50, 68, 80, INK);
  if (kind === 31) return whiteDragon();
  if (kind === 32) return glyph('發', 50, 68, 82, GREEN);
  return glyph('中', 50, 68, 84, RED);
}

/** Bonus tiles: corner glyph + numeral; the painting is composited separately. */
function bonusFace(kind: number): string {
  const season = kind >= 38;
  const i = (kind - 34) % 4;
  const color = season ? BLUE : RED;
  return glyph(NUMERALS[i]!, 17, 17, 22, color) + glyph((season ? SEASON_GLYPHS : FLOWER_GLYPHS)[i]!, 83, 18, 24, color);
}

/** Where a painting goes on the face (x, y, w, h) — null for none. */
export function paintingRect(kind: number): [number, number, number, number] | null {
  if (kind === 18) return [9, 9, 82, 118];
  if (kind >= 34 && kind < 42) return [10, 28, 80, 100];
  return null;
}

export function faceSvgBody(kind: number, red = false): string {
  if (kind < 9) return manFace(kind + 1, red);
  if (kind < 18) return pinFace(kind - 8, red);
  if (kind < 27) return kind === 18 ? '' : souFace(kind - 17, red);
  if (kind < 34) return honorFace(kind);
  // A gilded, eight-petal rosette. Silhouette and lettering distinguish it even at rack size.
  if (kind === 42) {
    const petals = Array.from({ length: 8 }, (_, i) => `<g transform="rotate(${i * 45})">
      <path d="M0 -43 Q21 -19 0 -7 Q-21 -19 0 -43" fill="${i % 2 ? GREEN : RED}" stroke="#b1893d" stroke-width="1.5"/>
      <path d="M0 -34 L3 -23 L0 -17 L-3 -23Z" fill="${IVORY}"/></g>`).join('');
    return `<g transform="translate(50 53)">${petals}<circle r="14" fill="${INK}" stroke="#c69843" stroke-width="3"/>
      <path d="M0 -10 L3 -3 L10 0 L3 3 L0 10 L-3 3 L-10 0 L-3 -3Z" fill="#ffde89"/></g>
      <text x="50" y="121" font-family="Georgia,serif" font-weight="bold" font-size="22" text-anchor="middle" fill="${INK}">JOKER</text>`;
  }
  return bonusFace(kind);
}

export function faceSvg(kind: number, red = false, background = true): string {
  const bg = background ? `<rect width="${FACE_W}" height="${FACE_H}" fill="${IVORY}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FACE_W} ${FACE_H}" width="${FACE_W * 4}" height="${FACE_H * 4}">${bg}${faceSvgBody(kind, red)}</svg>`;
}

/** Short index label for the optional corner marks, e.g. "5m", "E", "Wh". */
export function indexLabel(kind: number): string {
  if (kind < 27) return `${(kind % 9) + 1}${'mps'[Math.floor(kind / 9)]}`;
  if (kind === 42) return 'J';
  if (kind < 31) return 'ESWN'[kind - 27]!;
  if (kind < 34) return ['Wh', 'Gr', 'Rd'][kind - 31]!;
  return `${kind < 38 ? 'F' : 'S'}${(kind - 34) % 4 + 1}`;
}
