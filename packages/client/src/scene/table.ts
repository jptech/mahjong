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
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Path,
  PlaneGeometry,
  PointLight,
  MirroredRepeatWrapping,
  Shape,
  SpotLight,
  SRGBColorSpace,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { displayFamily } from '../i18n/fonts.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { CONSOLE_HALF, CONSOLE_TOP, STICK_Z, TABLE_HALF } from './layout.ts';
import { castTexture } from './room.ts';
import type { RoomTheme } from './rooms.ts';

export interface FeltTheme {
  id: string;
  name: MessageKey;
  felt: string;
  /** Second felt colour for the fibre noise. */
  fiber: string;
}

export const FELTS: FeltTheme[] = [
  { id: 'jade', name: 'Jade', felt: '#094435', fiber: '#13604e' },
  { id: 'midnight', name: 'Midnight', felt: '#132441', fiber: '#294673' },
  { id: 'wine', name: 'Plum wine', felt: '#431425', fiber: '#73283e' },
  { id: 'slate', name: 'Slate', felt: '#252d32', fiber: '#485459' },
];

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Print the border, blossom branches and centre medallion into the felt once. */
function printFelt(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.translate(512, 512);
  ctx.strokeStyle = ctx.fillStyle = '#eac783';
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(-482, -482, 964, 964);
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 1;
  ctx.strokeRect(-475, -475, 950, 950);

  // A broken ring of petals, intentionally faint behind the discards.
  ctx.save();
  ctx.globalAlpha = 0.075;
  ctx.lineWidth = 1.6;
  for (const radius of [204, 211, 266, 270]) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, 2 * Math.PI);
    ctx.stroke();
  }
  const petal = new Path2D('M-26 -210 Q-25 -234 0 -262 Q25 -234 26 -210 Q0 -232 -26 -210 M0 -223 L0 -249');
  for (let i = 0; i < 24; i++) {
    ctx.stroke(petal);
    ctx.rotate(Math.PI / 12);
  }
  ctx.restore();

  const corner = new Path2D('M136 30H89V48H59V59H74V19H19V74H59V59H48V89H30V136 M30 67V30H67');
  const branch = new Path2D('M22 288Q66 224 88 197L118 177L149 120L205 83L130 126L108 172L84 189L91 143L119 88L82 139L74 198L22 258Z M110 171L156 153L200 148L239 128L198 142L152 148Z M150 112L163 77L169 65L158 74Z');
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(-512, -512);
    ctx.lineWidth = 3.2;
    ctx.globalAlpha = 0.52;
    ctx.stroke(corner);
    ctx.globalAlpha = 0.12;
    ctx.fill(branch);
    for (const [x, y, r] of [[85, 148, 17], [117, 90, 24], [138, 64, 8], [160, 112, 21],
      [196, 85, 14], [143, 154, 14], [202, 145, 25], [228, 127, 12], [190, 186, 7],
      [253, 103, 5], [72, 203, 24], [97, 222, 9], [123, 192, 5]] as const) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(x);
      ctx.globalAlpha = r > 15 ? 0.18 : 0.13;
      for (let j = 0; j < 5; j++) {
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.6, r * 0.32, r * 0.43, 0, 0, 2 * Math.PI);
        ctx.fill();
        ctx.rotate((2 * Math.PI) / 5);
      }
      ctx.restore();
    }
    ctx.restore();
    ctx.rotate(Math.PI / 2);
  }
  ctx.restore();
}

function feltTexture(theme: FeltTheme, gloom: number): CanvasTexture {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(510, 490, 45, 512, 512, 650);
  g.addColorStop(0, theme.fiber);
  g.addColorStop(0.62, theme.felt);
  g.addColorStop(1, `#${new Color(theme.felt).lerp(new Color('#070f13'), gloom).getHexString()}`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, N, N);
  printFelt(ctx);

  // A tileable patch of short, irregular fibres. Mipmaps blend the weave at distance.
  const patch = document.createElement('canvas');
  patch.width = patch.height = 256;
  const grain = patch.getContext('2d')!;
  const data = grain.createImageData(256, 256);
  const r = rng(7);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = 127 + 128 * (r() - r());
    data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
    data.data[i + 3] = 255;
  }
  grain.putImageData(data, 0, 0);
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = 0.135;
  ctx.fillStyle = ctx.createPattern(patch, 'repeat')!;
  ctx.fillRect(0, 0, N, N);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Wood grain in the room's own colour. */
function woodTexture([red, green, blue]: RoomTheme['wood']['grain']): CanvasTexture {
  const W = 1024;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const r = rng(11);
  const waves = Array.from({ length: 6 }, () => ({ f: 0.004 + r() * 0.02, p: r() * 6.28, a: 4 + r() * 10 }));
  const offsets = Array.from({ length: W }, (_, x) => waves.reduce((sum, w) => sum + Math.sin(x * w.f + w.p) * w.a, 0));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = y + offsets[x]!;
      const ring = 0.5 + 0.5 * Math.sin(v * 0.21 + Math.sin(v * 0.037) * 2.0);
      const fine = 0.5 + 0.5 * Math.sin(v * 1.7 + x * 0.002);
      const k = 0.62 + ring * 0.28 + fine * 0.1 + (r() - 0.5) * 0.05;
      const i = (y * W + x) * 4;
      img.data[i] = red * k;
      img.data[i + 1] = green * k;
      img.data[i + 2] = blue * k;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  // mirrored where it repeats, and shifted so that falls by the corner plates, not mid-rim
  t.wrapS = t.wrapT = MirroredRepeatWrapping;
  t.repeat.set(0.04, 0.04);
  t.offset.set(0.5, 0.5);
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

/** Brass plates over the four corners of the rim, each arm ending in a curled point. */
function cornerPlates() {
  const o = TABLE_HALF + 1.4;
  const i = TABLE_HALF + 0.3;
  const mid = (o + i) / 2;
  const arm = o - 2.5;
  const s = new Shape();
  s.moveTo(arm, o);
  s.lineTo(o - 1.05, o);
  s.quadraticCurveTo(o, o, o, o - 1.05);
  s.lineTo(o, arm);
  s.quadraticCurveTo(o - 0.1, arm - 0.5, mid, arm - 1);
  s.quadraticCurveTo(i + 0.1, arm - 0.5, i, arm);
  s.lineTo(i, i);
  s.lineTo(arm, i);
  s.quadraticCurveTo(arm - 0.5, i + 0.1, arm - 1, mid);
  s.quadraticCurveTo(arm - 0.5, o - 0.1, arm, o);
  for (const [x, y] of [[arm, mid], [mid, arm], [mid, mid]] as const) {
    const hole = new Path();
    hole.absarc(x, y, 0.13, 0, Math.PI * 2, true);
    s.holes.push(hole);
  }
  const plates = [0, 1, 2, 3].map((k) => {
    const g = new ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.04, bevelSegments: 2, curveSegments: 8 });
    return g.rotateX(-Math.PI / 2).rotateY((k * Math.PI) / 2);
  });
  return mergeGeometries(plates);
}

export interface ConsoleInfo {
  roundGlyph: string;
  label: string;
  remaining: number;
  /** Per relative seat (0 = viewer, 1 = right, 2 = across, 3 = left). */
  seats: { wind: string; dealer: boolean; points: string; active: boolean }[];
}

export class ConsoleDisplay {
  readonly canvas: HTMLCanvasElement;
  readonly texture: CanvasTexture;
  private last = '';
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = 512;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  /** `anew`: the words are the same but their font has just arrived. */
  draw(info: ConsoleInfo | null, anew = false): void {
    const key = JSON.stringify(info);
    if (key === this.last && !anew) return;
    this.last = key;
    const N = 1024;
    const ctx = this.canvas.getContext('2d')!;
    ctx.save();
    ctx.scale(this.canvas.width / N, this.canvas.height / N);
    const bg = ctx.createRadialGradient(512, 480, 65, 512, 512, 690);
    bg.addColorStop(0, '#1b3738');
    bg.addColorStop(1, '#090f15');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, N, N);
    const brass = '#e9bd72';
    const ivory = '#fff0cd';
    ctx.strokeStyle = brass;
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 12, N - 24, N - 24);
    ctx.lineWidth = 3;
    ctx.strokeRect(30, 30, N - 60, N - 60);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (info) {
      ctx.strokeStyle = '#806543';
      for (const r of [293, 305]) {
        ctx.beginPath();
        ctx.arc(512, 512, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = brass;
      ctx.font = '700 218px "Kaisei Decol", serif';
      ctx.fillText(info.roundGlyph, 512, 394);
      ctx.fillStyle = ivory;
      ctx.font = `700 84px ${displayFamily()}`;
      ctx.fillText(info.label, 512, 558, 510);
      ctx.fillStyle = brass;
      ctx.font = '700 94px "Alegreya Sans", sans-serif';
      ctx.fillText(t('{count} left', { count: info.remaining }), 512, 689);
      for (const [rel, seat] of info.seats.entries()) {
        ctx.save();
        ctx.translate(512, 512);
        ctx.rotate((-rel * Math.PI) / 2);
        if (seat.active) {
          ctx.fillStyle = '#ffcc66';
          ctx.shadowColor = '#ffa634';
          ctx.shadowBlur = 32;
          ctx.fillRect(-232, 466, 464, 22);
          ctx.shadowBlur = 0;
        }
        ctx.fillStyle = seat.dealer ? '#bb2e24' : '#443124';
        ctx.beginPath();
        ctx.roundRect(-436, 303, 130, 130, 25);
        ctx.fill();
        ctx.fillStyle = seat.dealer ? ivory : brass;
        ctx.font = '700 97px "Kaisei Decol", serif';
        ctx.fillText(seat.wind, -371, 366);
        ctx.fillStyle = seat.active ? brass : ivory;
        ctx.font = '700 114px "Alegreya Sans", sans-serif';
        ctx.fillText(seat.points, 0, 394, 512);
        ctx.restore();
      }
    }
    ctx.restore();
    this.texture.needsUpdate = true;
  }
}

export class Table {
  readonly group = new Group();
  readonly console: ConsoleDisplay;
  private felt: Mesh<PlaneGeometry, MeshStandardMaterial | MeshBasicMaterial>;
  private litFelt: MeshStandardMaterial;
  private flatFelt: MeshBasicMaterial;
  /** The wood, brass and lacquer, each with a matte stand-in for the lower quality levels. */
  private trim: { mesh: Mesh; gloss: MeshPhysicalMaterial; matte: MeshLambertMaterial }[] = [];
  private riichiSticks: Object3D[] = [];
  /** The console, which has nothing to show before a game. */
  private centre: Mesh[] = [];
  readonly marker: Mesh;
  readonly keyLight: SpotLight;
  private fill = new HemisphereLight();
  private lamps = [0, 1, 2].map(() => new PointLight('#fff', 1, 70, 1.6));
  private under = new MeshBasicMaterial({ toneMapped: false });
  /** The room whose wood the rim is cut from. */
  private room: RoomTheme | null = null;

  constructor(private theme: FeltTheme, room: RoomTheme) {
    // felt
    this.litFelt = new MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.12 });
    this.flatFelt = new MeshBasicMaterial({ toneMapped: false });
    this.felt = new Mesh(new PlaneGeometry(TABLE_HALF * 2, TABLE_HALF * 2), this.litFelt);
    this.felt.rotation.x = -Math.PI / 2;
    this.felt.receiveShadow = true;
    this.group.add(this.felt);

    // rim
    const woodMat = new MeshPhysicalMaterial({ roughness: 0.44, clearcoat: 0.64, clearcoatRoughness: 0.32, color: new Color('#ebba99') });
    const rim = new Mesh(frameGeometry(TABLE_HALF + 1.5, TABLE_HALF - 0.02, 0.55, 0.32, 1.1), woodMat);
    rim.position.y = -0.2;
    rim.castShadow = true;
    rim.receiveShadow = true;
    this.group.add(rim);
    const brass = new MeshPhysicalMaterial({ metalness: 1, roughness: 0.38, clearcoat: 0.3 });
    const inlay = new Mesh(mergeGeometries([frameGeometry(TABLE_HALF + 0.84, TABLE_HALF + 0.72, 0.02, 0, 0.6), cornerPlates()]), brass);
    inlay.position.y = 0.67;
    inlay.receiveShadow = true;
    this.group.add(inlay);
    // apron below the felt so nothing shows through at grazing angles
    const apron = new Mesh(new PlaneGeometry(TABLE_HALF * 2 + 4, TABLE_HALF * 2 + 4), this.under);
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -2.6;
    this.group.add(apron);

    // console
    const lacquer = new MeshPhysicalMaterial({ color: '#2a1410', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 });
    const box = new Mesh(new RoundedBoxGeometry(CONSOLE_HALF * 2, CONSOLE_TOP * 2, CONSOLE_HALF * 2, 4, 0.16), lacquer);
    box.position.y = 0;
    this.centre.push(box);
    box.castShadow = true;
    box.receiveShadow = true;
    this.group.add(box);
    // A matte surface reflects none of the room, so a little of its light is mixed into the colours.
    // `setRoom` colours the first two.
    for (const [mesh, gloss] of [[rim, woodMat], [inlay, brass], [box, lacquer]] as const) {
      this.trim.push({ mesh, gloss, matte: new MeshLambertMaterial({ color: '#2a1410', emissive: '#1c110d' }) });
    }
    this.console = new ConsoleDisplay();
    const screen = new Mesh(
      new PlaneGeometry(CONSOLE_HALF * 2 - 0.36, CONSOLE_HALF * 2 - 0.36),
      new MeshBasicMaterial({ map: this.console.texture, toneMapped: false }),
    );
    screen.rotation.x = -Math.PI / 2;
    screen.position.y = CONSOLE_TOP + 0.002;
    this.centre.push(screen);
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
      g.position.set(0, 0.05, STICK_Z);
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

    // lights: a pool of light over the table, and the room's own light around it
    this.keyLight = new SpotLight('#fff', 1, 0, 0.72, 0.62, 2);
    this.keyLight.target.position.set(0, 0, 1);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 12;
    this.keyLight.shadow.camera.far = 60;
    this.keyLight.shadow.bias = -0.0002;
    this.keyLight.shadow.normalBias = 0.025;
    this.keyLight.shadow.radius = 3;
    this.group.add(this.fill, this.keyLight, this.keyLight.target, ...this.lamps);
    this.setRoom(room);
  }

  /** Light the table for a room, and dress it in that room's wood and metal. */
  setRoom(room: RoomTheme): void {
    if (room === this.room) return;
    this.room = room;
    const { key, fill, wood, metal } = room;
    this.keyLight.color.set(key.colour);
    this.keyLight.intensity = key.power;
    this.keyLight.position.set(...key.at);
    this.keyLight.map?.dispose();
    this.keyLight.map = key.cast ? castTexture(key.cast) : null;
    this.fill.color.set(fill.sky);
    this.fill.groundColor.set(fill.floor);
    this.fill.intensity = fill.power;
    room.lamps.forEach((lamp, i) => {
      const light = this.lamps[i]!;
      light.color.set(lamp.colour);
      light.intensity = lamp.power;
      light.position.set(...lamp.at);
    });
    this.under.color.set(room.under);
    this.flatFelt.color.setRGB(...room.flat);
    this.setFelt(this.theme);
    const [rim, inlay] = this.trim;
    rim!.gloss.map?.dispose();
    rim!.gloss.map = rim!.matte.map = woodTexture(wood.grain);
    rim!.matte.color.set(wood.matte);
    rim!.matte.emissive.set(wood.matteGlow);
    inlay!.gloss.color.set(metal.gloss);
    inlay!.matte.color.set(metal.matte);
    inlay!.matte.emissive.set(metal.matteGlow);
  }

  setFelt(theme: FeltTheme): void {
    this.theme = theme;
    this.litFelt.map?.dispose();
    this.litFelt.map = this.flatFelt.map = feltTexture(theme, this.room!.gloom);
  }

  /** In saver mode the felt's baked gradient and instanced contact shadows
   * supply the depth without a separate light-camera render. */
  setShadowSize(size: number): void {
    const light = this.keyLight;
    const shadow = light.shadow;
    if (light.castShadow === (size > 0) && shadow.mapSize.width === size) return;
    light.castShadow = size > 0;
    this.felt.material = light.castShadow ? this.litFelt : this.flatFelt;
    shadow.map?.dispose();
    shadow.map = null;
    shadow.mapSize.set(size, size);
  }

  /** The rim alone is a third of a saver frame when it is lacquered. */
  setFinish(gloss: boolean): void {
    for (const t of this.trim) t.mesh.material = gloss ? t.gloss : t.matte;
  }

  /** Without the console in the middle: the table as it stands before anybody plays. */
  setBare(bare: boolean): void {
    for (const m of this.centre) m.visible = !bare;
  }

  setRiichi(rel: number, on: boolean): void {
    const s = this.riichiSticks[rel];
    if (s) s.visible = on;
  }

  dispose(): void {
    (this.felt.material === this.litFelt ? this.flatFelt : this.litFelt).dispose();
    for (const t of this.trim) (t.mesh.material === t.gloss ? t.matte : t.gloss).dispose();
    this.group.traverse((item) => {
      if (item instanceof Mesh) {
        item.geometry.dispose();
        item.material.map?.dispose();
        item.material.dispose();
      }
    });
    this.keyLight.map?.dispose();
    this.keyLight.shadow.dispose();
  }
}
