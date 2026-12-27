/**
 * Renders every tile face into one canvas atlas (used as a WebGL texture and as the source for
 * small DOM tile images). Cells: kinds 0–41, then red 5m / 5p / 5s, back and joker.
 */
import { FACE_H, FACE_W, faceSvg, indexLabel, paintingRect, INK, RED, BLUE } from './faces.ts';
import birdUrl from '../../../../assets/img/tile-bird.webp';
import plumUrl from '../../../../assets/img/flower-plum.webp';
import orchidUrl from '../../../../assets/img/flower-orchid.webp';
import chrysUrl from '../../../../assets/img/flower-chrysanthemum.webp';
import bambooUrl from '../../../../assets/img/flower-bamboo.webp';
import springUrl from '../../../../assets/img/season-spring.webp';
import summerUrl from '../../../../assets/img/season-summer.webp';
import autumnUrl from '../../../../assets/img/season-autumn.webp';
import winterUrl from '../../../../assets/img/season-winter.webp';

// The first spare cell stores the gilding mask shared by all back colours.
export const BACK_CELL = 45;
export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 6;
export const CELL_W = 256;
export const CELL_H = Math.round((CELL_W * FACE_H) / FACE_W); // 348
export const ATLAS_W = ATLAS_COLS * CELL_W;
const LABELLED_SCALE = 0.81;
export const ATLAS_H = ATLAS_ROWS * CELL_H;

const PAINTINGS: Record<number, string> = {
  18: birdUrl,
  34: plumUrl,
  35: orchidUrl,
  36: chrysUrl,
  37: bambooUrl,
  38: springUrl,
  39: summerUrl,
  40: autumnUrl,
  41: winterUrl,
};

/** Atlas cell of a tile kind (red = red-five variant). */
export function cellOf(kind: number, red = false): number {
  if (kind === 42) return 46;
  if (red && kind < 27 && kind % 9 === 4) return 42 + Math.floor(kind / 9);
  return kind;
}

export function cellUv(cell: number): [number, number, number, number] {
  const col = cell % ATLAS_COLS;
  const row = Math.floor(cell / ATLAS_COLS);
  // u0, v0 (bottom-left in GL convention), du, dv
  return [col / ATLAS_COLS, 1 - (row + 1) / ATLAS_ROWS, 1 / ATLAS_COLS, 1 / ATLAS_ROWS];
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load ${src.slice(0, 60)}`));
    img.src = src;
  });
}

async function svgImage(svg: string): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    return await loadImage(url);
  } finally {
    // the decoded image keeps its pixels; revoke on next tick
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export interface AtlasOptions {
  /** Draw small index marks (e.g. "5m") in a corner of each face. */
  labels: boolean;
}

export interface Atlas {
  canvas: HTMLCanvasElement;
  options: AtlasOptions;
  /** PNG data URL of one face, cached (for DOM tiles). */
  faceUrl(kind: number, red?: boolean): string;
}

const paintingCache = new Map<number, Promise<HTMLImageElement>>();

export async function buildAtlas(options: AtlasOptions): Promise<Atlas> {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f6efe0';
  ctx.fillRect(0, 0, ATLAS_W, ATLAS_H);

  const jobs: { cell: number; kind: number; red: boolean }[] = [];
  for (let k = 0; k <= 42; k++) jobs.push({ cell: cellOf(k), kind: k, red: false });
  for (let s = 0; s < 3; s++) jobs.push({ cell: 42 + s, kind: s * 9 + 4, red: true });

  const images = await Promise.all(
    jobs.map(async (j) => {
      const face = await svgImage(faceSvg(j.kind, j.red));
      const pr = paintingRect(j.kind);
      let painting: HTMLImageElement | null = null;
      if (pr) {
        let p = paintingCache.get(j.kind);
        if (!p) paintingCache.set(j.kind, (p = loadImage(PAINTINGS[j.kind]!)));
        painting = await p;
      }
      return { ...j, face, painting, pr };
    }),
  );

  const sx = CELL_W / FACE_W;
  const sy = CELL_H / FACE_H;
  for (const j of images) {
    const x = (j.cell % ATLAS_COLS) * CELL_W;
    const y = Math.floor(j.cell / ATLAS_COLS) * CELL_H;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, CELL_W, CELL_H);
    ctx.clip();
    // with index marks the artwork shrinks into the space above a label strip
    const k = options.labels ? LABELLED_SCALE : 1;
    const ox = x + (CELL_W * (1 - k)) / 2;
    const oy = y + CELL_H * (options.labels ? 0.02 : 0);
    ctx.translate(ox, oy);
    ctx.scale(k, k);
    ctx.drawImage(j.face, 0, 0, CELL_W, CELL_H);
    if (j.painting && j.pr) {
      const [px, py, pw, ph] = j.pr;
      const scale = Math.min((pw * sx) / j.painting.width, (ph * sy) / j.painting.height);
      const w = j.painting.width * scale;
      const h = j.painting.height * scale;
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(j.painting, px * sx + (pw * sx - w) / 2, py * sy + (ph * sy - h) / 2, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (options.labels) {
      const label = indexLabel(j.kind);
      ctx.font = `800 ${Math.round(CELL_W * 0.17)}px "Alegreya Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = j.red ? RED : j.kind >= 34 ? (j.kind >= 38 ? BLUE : RED) : INK;
      ctx.fillText(label, x + CELL_W / 2, y + CELL_H * 0.955);
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate((BACK_CELL % ATLAS_COLS) * CELL_W, Math.floor(BACK_CELL / ATLAS_COLS) * CELL_H);
  ctx.scale(sx, sy);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, FACE_W, FACE_H);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#888';
  ctx.beginPath();
  ctx.roundRect(11, 11, 78, 114, 7);
  ctx.stroke();
  ctx.translate(50, 68);
  ctx.fillStyle = '#eee';
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.ellipse(0, -14, 6, 8.5, 0, 0, 2 * Math.PI);
    ctx.fill();
    ctx.rotate((2 * Math.PI) / 5);
  }
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();

  const urls = new Map<number, string>();
  return {
    canvas,
    options,
    faceUrl(kind: number, red = false): string {
      const cell = cellOf(kind, red);
      let u = urls.get(cell);
      if (!u) {
        const c = document.createElement('canvas');
        c.width = CELL_W / 2;
        c.height = CELL_H / 2;
        const cx = c.getContext('2d')!;
        cx.imageSmoothingQuality = 'high';
        cx.drawImage(canvas, (cell % ATLAS_COLS) * CELL_W, Math.floor(cell / ATLAS_COLS) * CELL_H, CELL_W, CELL_H, 0, 0, c.width, c.height);
        u = c.toDataURL('image/png');
        urls.set(cell, u);
      }
      return u;
    },
  };
}
