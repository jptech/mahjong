/**
 * The table: felt, molded rosewood rim with a brass inlay, the centre console (a live canvas
 * display), riichi sticks, the last-discard marker and the lights.
 */
import {
  CanvasTexture,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Path,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  Shape,
  SpotLight,
  SRGBColorSpace,
  type Object3D,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CONSOLE_HALF, CONSOLE_TOP, TABLE_HALF } from './layout.ts';

export interface FeltTheme {
  id: string;
  name: string;
  felt: string;
  /** Second felt colour for the fibre noise. */
  fiber: string;
}

export const FELTS: FeltTheme[] = [
  { id: 'jade', name: 'Jade', felt: '#1f5c4d', fiber: '#2c7563' },
  { id: 'midnight', name: 'Midnight', felt: '#1e3150', fiber: '#2c4570' },
  { id: 'wine', name: 'Plum wine', felt: '#55202d', fiber: '#6e2c3b' },
  { id: 'slate', name: 'Slate', felt: '#33393d', fiber: '#454c51' },
];

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Felt: fibre noise, a faint vignette and an inset hairline. */
export function feltTexture(theme: FeltTheme): CanvasTexture {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = theme.felt;
  ctx.fillRect(0, 0, N, N);
  const r = rng(7);
  // fibres
  ctx.globalAlpha = 0.05;
  ctx.strokeStyle = theme.fiber;
  ctx.lineWidth = 1;
  for (let i = 0; i < 14000; i++) {
    const x = r() * N;
    const y = r() * N;
    const a = r() * Math.PI * 2;
    const l = 2 + r() * 6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = '#000';
  for (let i = 0; i < 9000; i++) ctx.fillRect(r() * N, r() * N, 1.2, 1.2);
  ctx.globalAlpha = 1;
  // vignette
  const g = ctx.createRadialGradient(N / 2, N / 2, N * 0.18, N / 2, N / 2, N * 0.72);
  g.addColorStop(0, 'rgba(255,240,210,0.07)');
  g.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, N, N);
  // inset hairline
  ctx.strokeStyle = 'rgba(214, 186, 120, 0.22)';
  ctx.lineWidth = 2;
  const inset = N * 0.035;
  ctx.strokeRect(inset, inset, N - inset * 2, N - inset * 2);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Rosewood grain. */
function woodTexture(): CanvasTexture {
  const W = 1024;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const r = rng(11);
  const waves = Array.from({ length: 6 }, () => ({ f: 0.004 + r() * 0.02, p: r() * 6.28, a: 4 + r() * 10 }));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let off = 0;
      for (const w of waves) off += Math.sin(x * w.f + w.p) * w.a;
      const v = y + off;
      const ring = 0.5 + 0.5 * Math.sin(v * 0.21 + Math.sin(v * 0.037) * 2.0);
      const fine = 0.5 + 0.5 * Math.sin(v * 1.7 + x * 0.002);
      const k = 0.62 + ring * 0.28 + fine * 0.1 + (r() - 0.5) * 0.05;
      const i = (y * W + x) * 4;
      img.data[i] = 92 * k;
      img.data[i + 1] = 40 * k;
      img.data[i + 2] = 28 * k;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function roundedRect(path: Shape | Path, x: number, y: number, w: number, h: number, r: number) {
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.quadraticCurveTo(x + w, y, x + w, y + r);
  path.lineTo(x + w, y + h - r);
  path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  path.lineTo(x + r, y + h);
  path.quadraticCurveTo(x, y + h, x, y + h - r);
  path.lineTo(x, y + r);
  path.quadraticCurveTo(x, y, x + r, y);
}

function frameGeometry(outer: number, inner: number, depth: number, bevel: number, radius: number) {
  const s = new Shape();
  roundedRect(s, -outer, -outer, outer * 2, outer * 2, radius);
  const hole = new Path();
  roundedRect(hole, -inner, -inner, inner * 2, inner * 2, Math.max(0.05, radius * 0.35));
  s.holes.push(hole);
  const g = new ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: 5, curveSegments: 10 });
  g.rotateX(-Math.PI / 2);
  return g;
}

export interface ConsoleInfo {
  roundGlyph: string;
  label: string;
  remaining: number;
  honba: number;
  pot: number;
  /** Per relative seat (0 = viewer, 1 = right, 2 = across, 3 = left). */
  seats: { wind: string; dealer: boolean; points: string; active: boolean; riichi: boolean }[];
  variantNative: string;
  showSticks: boolean;
}

export class ConsoleDisplay {
  readonly canvas: HTMLCanvasElement;
  readonly texture: CanvasTexture;
  private last = '';
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = 1024;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  draw(info: ConsoleInfo | null): void {
    const key = JSON.stringify(info);
    if (key === this.last) return;
    this.last = key;
    const N = 1024;
    const ctx = this.canvas.getContext('2d')!;
    ctx.save();
    const bg = ctx.createRadialGradient(N / 2, N / 2, 40, N / 2, N / 2, N * 0.7);
    bg.addColorStop(0, '#2d1a15');
    bg.addColorStop(1, '#150c0a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, N, N);
    // brass bezel
    ctx.strokeStyle = 'rgba(205, 168, 96, 0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, N - 36, N - 36);
    ctx.strokeStyle = 'rgba(205, 168, 96, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(30, 30, N - 60, N - 60);
    if (!info) {
      ctx.restore();
      this.texture.needsUpdate = true;
      return;
    }
    const brass = '#d8b56a';
    const ivory = '#efe4cc';
    const dim = 'rgba(239, 228, 204, 0.55)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // round wind
    ctx.fillStyle = brass;
    ctx.font = '700 230px "Kaisei Decol", serif';
    ctx.fillText(info.roundGlyph, N / 2, N / 2 - 70);
    ctx.fillStyle = ivory;
    ctx.font = '700 56px "Kaisei Decol", serif';
    ctx.fillText(info.label, N / 2, N / 2 + 92);
    ctx.font = '500 44px "Alegreya Sans", sans-serif';
    ctx.fillStyle = dim;
    const parts = [`${info.remaining} tiles left`];
    if (info.showSticks) parts.push(`${info.honba} bonus, ${info.pot} riichi`);
    ctx.fillText(parts.join(', '), N / 2, N / 2 + 158);

    // seat edges
    for (let rel = 0; rel < 4; rel++) {
      const s = info.seats[rel];
      if (!s) continue;
      ctx.save();
      ctx.translate(N / 2, N / 2);
      ctx.rotate((-rel * Math.PI) / 2);
      ctx.translate(0, N / 2 - 118);
      if (s.active) {
        const g = ctx.createLinearGradient(-260, 0, 260, 0);
        g.addColorStop(0, 'rgba(255, 196, 92, 0)');
        g.addColorStop(0.5, 'rgba(255, 196, 92, 0.85)');
        g.addColorStop(1, 'rgba(255, 196, 92, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(-260, 76, 520, 8);
      }
      // wind glyph in a seal when dealer
      if (s.dealer) {
        ctx.fillStyle = '#b3261e';
        ctx.beginPath();
        ctx.roundRect(-212 - 42, -42, 84, 84, 14);
        ctx.fill();
        ctx.fillStyle = '#f6efe0';
      } else {
        ctx.fillStyle = brass;
      }
      ctx.font = '700 64px "Kaisei Decol", serif';
      ctx.fillText(s.wind, -212, 2);
      ctx.fillStyle = s.active ? '#ffe2a6' : ivory;
      ctx.font = '700 76px "Alegreya Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(s.points, -140, 4);
      if (s.riichi) {
        ctx.fillStyle = '#f2ede2';
        ctx.fillRect(110, -10, 130, 20);
        ctx.fillStyle = '#b3261e';
        ctx.beginPath();
        ctx.arc(175, 0, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
    this.texture.needsUpdate = true;
  }
}

export class Table {
  readonly group = new Group();
  readonly console: ConsoleDisplay;
  private felt: Mesh;
  private riichiSticks: Object3D[] = [];
  readonly marker: Mesh;
  readonly keyLight: SpotLight;

  constructor(theme: FeltTheme) {
    // felt
    const feltMat = new MeshStandardMaterial({ map: feltTexture(theme), roughness: 0.96, metalness: 0 });
    this.felt = new Mesh(new PlaneGeometry(TABLE_HALF * 2, TABLE_HALF * 2), feltMat);
    this.felt.rotation.x = -Math.PI / 2;
    this.felt.receiveShadow = true;
    this.group.add(this.felt);

    // rim
    const wood = woodTexture();
    wood.repeat.set(0.06, 0.06);
    const woodMat = new MeshPhysicalMaterial({ map: wood, roughness: 0.42, clearcoat: 0.9, clearcoatRoughness: 0.18, color: new Color('#ffffff') });
    const rim = new Mesh(frameGeometry(TABLE_HALF + 1.5, TABLE_HALF - 0.02, 0.55, 0.32, 1.1), woodMat);
    rim.position.y = -0.2;
    rim.castShadow = true;
    rim.receiveShadow = true;
    this.group.add(rim);
    const brass = new MeshPhysicalMaterial({ color: '#c9a24f', metalness: 1, roughness: 0.32, clearcoat: 0.3 });
    const inlay = new Mesh(frameGeometry(TABLE_HALF + 0.84, TABLE_HALF + 0.72, 0.02, 0, 0.6), brass);
    inlay.position.y = 0.67;
    this.group.add(inlay);
    // apron below the felt so nothing shows through at grazing angles
    const apron = new Mesh(new PlaneGeometry(TABLE_HALF * 2 + 4, TABLE_HALF * 2 + 4), new MeshStandardMaterial({ color: '#120a08' }));
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -2.6;
    this.group.add(apron);

    // console
    const lacquer = new MeshPhysicalMaterial({ color: '#2a1410', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 });
    const box = new Mesh(new RoundedBoxGeometry(CONSOLE_HALF * 2, CONSOLE_TOP * 2, CONSOLE_HALF * 2, 4, 0.16), lacquer);
    box.position.y = 0;
    box.castShadow = true;
    box.receiveShadow = true;
    this.group.add(box);
    this.console = new ConsoleDisplay();
    const screen = new Mesh(
      new PlaneGeometry(CONSOLE_HALF * 2 - 0.36, CONSOLE_HALF * 2 - 0.36),
      new MeshStandardMaterial({ map: this.console.texture, emissiveMap: this.console.texture, emissive: new Color('#ffffff'), emissiveIntensity: 0.55, roughness: 0.25, metalness: 0 }),
    );
    screen.rotation.x = -Math.PI / 2;
    screen.position.y = CONSOLE_TOP + 0.002;
    this.group.add(screen);
    this.console.draw(null);

    // riichi sticks (one per relative seat)
    const stickMat = new MeshPhysicalMaterial({ color: '#f3eee4', roughness: 0.35, clearcoat: 0.6 });
    const dotMat = new MeshStandardMaterial({ color: '#b3261e', roughness: 0.4 });
    for (let rel = 0; rel < 4; rel++) {
      const g = new Group();
      const stick = new Mesh(new RoundedBoxGeometry(2.3, 0.09, 0.2, 2, 0.04), stickMat);
      stick.castShadow = true;
      g.add(stick);
      const dot = new Mesh(new CylinderGeometry(0.055, 0.055, 0.012, 20), dotMat);
      dot.position.y = 0.05;
      g.add(dot);
      const pivot = new Group();
      pivot.rotation.y = (rel * Math.PI) / 2;
      g.position.set(0, 0.05, CONSOLE_HALF + 0.4);
      pivot.add(g);
      pivot.visible = false;
      this.group.add(pivot);
      this.riichiSticks.push(pivot);
    }

    // last-discard marker
    this.marker = new Mesh(new OctahedronGeometry(0.16, 0), new MeshStandardMaterial({ color: '#ffcf6e', emissive: '#a86b12', emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.4 }));
    this.marker.scale.set(1, 1.6, 1);
    this.marker.visible = false;
    this.group.add(this.marker);

    // lights: a warm pool of light over the table, dim teahouse ambience around it
    const hemi = new HemisphereLight('#ffe3c0', '#141c19', 0.5);
    this.group.add(hemi);
    this.keyLight = new SpotLight('#ffe1b8', 2600, 0, 0.66, 0.8, 2);
    this.keyLight.position.set(-5, 31, 9);
    this.keyLight.target.position.set(0, 0, 1);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 12;
    this.keyLight.shadow.camera.far = 60;
    this.keyLight.shadow.bias = -0.0002;
    this.keyLight.shadow.normalBias = 0.025;
    this.keyLight.shadow.radius = 3;
    this.group.add(this.keyLight);
    this.group.add(this.keyLight.target);
    // warm light from the room
    for (const [x, z, c, i] of [
      [-18, -15, '#ff9a4f', 70],
      [19, -13, '#ffae66', 55],
      [0, 20, '#ffd29a', 30],
    ] as [number, number, string, number][]) {
      const p = new PointLight(c, i, 70, 1.6);
      p.position.set(x, 10, z);
      this.group.add(p);
    }
  }

  setFelt(theme: FeltTheme): void {
    const m = this.felt.material as MeshStandardMaterial;
    m.map?.dispose();
    m.map = feltTexture(theme);
    m.needsUpdate = true;
  }

  setRiichi(rel: number, on: boolean): void {
    const s = this.riichiSticks[rel];
    if (s) s.visible = on;
  }

  setEnvironment(_env: Texture | null): void {}
}
