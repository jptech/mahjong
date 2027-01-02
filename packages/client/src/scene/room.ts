/**
 * The room around the table, as light: what the tiles, lacquer and brass reflect, and the shape of
 * the shade that falls across the felt. Both are made once, when the room is set.
 */
import { BackSide, BoxGeometry, CanvasTexture, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import type { RoomTheme } from './rooms.ts';

export function roomEnvironment(renderer: WebGLRenderer, theme: RoomTheme): WebGLRenderTarget {
  const room = new Scene();
  const box = new BoxGeometry();
  const materials: MeshBasicMaterial[] = [];
  const put = (colour: string, power: number, at: [number, number, number], size: [number, number, number], inside = false) => {
    const m = new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(power), ...(inside ? { side: BackSide } : {}) });
    materials.push(m);
    const mesh = new Mesh(box, m);
    mesh.position.set(...at);
    mesh.scale.set(...size);
    room.add(mesh);
  };
  put(theme.walls.colour, theme.walls.power, [0, 6, 0], [34, 18, 34], true);
  for (const g of theme.glows) put(g.colour, g.power, g.at, g.size);
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.045);
  pmrem.dispose();
  box.dispose();
  for (const m of materials) m.dispose();
  return target;
}

/** What the key light shines through: the shade of a branch, or tall window panes. */
export function castTexture(cast: 'leaves' | 'panes'): CanvasTexture {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  let seed = 23;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const shade = cast === 'leaves' ? [52, 72, 66] : [84, 92, 118];
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, N, N);
  // Every shape is laid down several times, slightly apart, for the soft edge of a real shadow.
  const PASSES = 9;
  const soft = (spread: number, draw: () => void) => {
    ctx.fillStyle = ctx.strokeStyle = `rgb(${shade.join(' ')} / 0.15)`;
    for (let i = 0; i < PASSES; i++) {
      const a = (i / PASSES) * 2 * Math.PI;
      ctx.save();
      ctx.translate(Math.cos(a) * spread, Math.sin(a) * spread);
      draw();
      ctx.restore();
    }
  };
  if (cast === 'panes') {
    // mullions of a window. The widest pane falls on the discards.
    soft(5, () => {
      for (const x of [0.04, 0.22, 0.78, 0.96]) ctx.fillRect(x * N - 7, 0, 14, N);
      for (const y of [0.2, 0.79]) ctx.fillRect(0, y * N - 5, N, 10);
    });
  } else {
    const leaf = (x: number, y: number, size: number, turn: number) => {
      // a maple leaf seen from below: five narrow fingers from one point
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(turn);
      ctx.beginPath();
      for (const [a, k] of [[-1.5, 0.62], [-0.75, 0.88], [0, 1], [0.75, 0.88], [1.5, 0.62]] as const) {
        const tip = [Math.sin(a) * size * k, -Math.cos(a) * size * k] as const;
        const w = size * 0.24;
        const side = [Math.cos(a) * w, Math.sin(a) * w] as const;
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(tip[0] * 0.5 + side[0], tip[1] * 0.5 + side[1], ...tip);
        ctx.quadraticCurveTo(tip[0] * 0.5 - side[0], tip[1] * 0.5 - side[1], 0, 0);
      }
      ctx.fill();
      ctx.restore();
    };
    for (const [x0, y0, x1, y1, n] of [[60, 90, 300, 215, 13], [230, 60, 450, 170, 12], [70, 290, 215, 420, 8], [440, 300, 330, 410, 6]] as const) {
      soft(1.8, () => {
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo((x0 + x1) / 2 + 20, (y0 + y1) / 2 - 30, x1, y1);
        ctx.stroke();
      });
      for (let i = 0; i < n; i++) {
        const t = (i + r()) / n;
        const [x, y, size, turn, blur] = [x0 + (x1 - x0) * t + (r() - 0.5) * 84, y0 + (y1 - y0) * t + (r() - 0.5) * 84, 26 + r() * 20, r() * 6.3, 1.2 + r() * 1.8];
        soft(blur, () => leaf(x, y, size, turn));
      }
    }
  }
  // Shade on a discard means it was thrown straight back, so none may fall on them from outside.
  const clear = ctx.createRadialGradient(256, 256, 84, 256, 256, 116);
  clear.addColorStop(0, '#fff');
  clear.addColorStop(1, '#fff0');
  ctx.fillStyle = clear;
  ctx.fillRect(0, 0, N, N);
  return new CanvasTexture(c);
}
