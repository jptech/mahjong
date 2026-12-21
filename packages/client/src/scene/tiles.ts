/**
 * TileField: every tile on the table as one InstancedMesh with a custom physical material
 * (two-tone ivory/jade body, atlas face, matte painted glyphs), plus keyed animation.
 */
import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshPhysicalMaterial,
  Quaternion,
  Raycaster,
  SRGBColorSpace,
  Sphere,
  Texture,
  Vector2,
  Vector3,
  type Camera,
  type WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ATLAS_COLS, ATLAS_ROWS } from '../art/atlas.ts';
import { TD, TH, TW, type Placement, type Region } from './layout.ts';
import type { Seat } from '@mahjong/engine';

const CAPACITY = 168;

export interface TileTheme {
  face: string;
  back: string;
}

export const THEMES: Record<string, TileTheme> = {
  jade: { face: '#f6efe0', back: '#1f7a5c' },
  indigo: { face: '#f6efe0', back: '#24467a' },
  amber: { face: '#f6efe0', back: '#b5651d' },
  rose: { face: '#f6efe0', back: '#9a2f45' },
};

interface Slot {
  key: string | null;
  cell: number;
  region: Region | null;
  seat: Seat | null;
  id: number | null;
  // animated base transform
  pos: Vector3;
  quat: Quaternion;
  scale: number;
  fromPos: Vector3;
  fromQuat: Quaternion;
  fromScale: number;
  toPos: Vector3;
  toQuat: Quaternion;
  toScale: number;
  t0: number;
  dur: number;
  arc: number;
  animating: boolean;
  /** Pending cell change applied when the animation passes its midpoint (flips). */
  nextCell: number | null;
  // hover lift
  lift: number;
  liftTarget: number;
  visible: boolean;
  /** Slot sinks and frees itself when its animation ends. */
  dying: boolean;
}

export interface Motion {
  /** Delay before this tile starts moving (ms). */
  delay: number;
  dur: number;
  arc: number;
}

export interface ReconcileOptions {
  now: number;
  /** Key renames applied to the current state before matching (old → new). */
  renames?: Map<string, string>;
  /** Start transforms for keys that appear without a predecessor. */
  origins?: Map<string, { pos: Vector3; quat: Quaternion }>;
  /** Per-key motion overrides. */
  motion?: (key: string, placement: Placement, moved: boolean) => Partial<Motion> | undefined;
  /** Snap everything instantly (snapshots, reduced motion). */
  instant?: boolean;
  speed?: number;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

export class TileField {
  readonly mesh: InstancedMesh;
  private slots: Slot[] = [];
  private byKey = new Map<string, number>();
  private cellAttr: InstancedBufferAttribute;
  private tintAttr: InstancedBufferAttribute;
  private dimAttr: InstancedBufferAttribute;
  private material: MeshPhysicalMaterial;
  private uniforms: Record<string, { value: unknown }>;
  private m4 = new Matrix4();
  private tmpV = new Vector3();
  private tmpS = new Vector3(1, 1, 1);
  private dirty = true;

  constructor(atlas: Texture, theme: TileTheme) {
    const geo = new RoundedBoxGeometry(TW, TH, TD, 3, 0.085);
    this.uniforms = {
      uAtlas: { value: atlas },
      uFaceColor: { value: new Color(theme.face) },
      uBackColor: { value: new Color(theme.back) },
      uSize: { value: new Vector3(TW, TH, TD) },
      uGrid: { value: new Vector2(ATLAS_COLS, ATLAS_ROWS) },
      uSplit: { value: -TD * 0.08 },
    };
    const mat = new MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0,
      clearcoat: 0.55,
      clearcoatRoughness: 0.22,
      sheen: 0.0,
    });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute float aCell;
attribute vec3 aTint;
attribute float aDim;
varying vec3 vTilePos;
varying vec3 vTileNormal;
varying float vCell;
varying vec3 vTint;
varying float vDim;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vTilePos = position; vTileNormal = normal; vCell = aCell; vTint = aTint; vDim = aDim;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D uAtlas;
uniform vec3 uFaceColor;
uniform vec3 uBackColor;
uniform vec3 uSize;
uniform vec2 uGrid;
uniform float uSplit;
varying vec3 vTilePos;
varying vec3 vTileNormal;
varying float vCell;
varying vec3 vTint;
varying float vDim;
float gInk = 0.0;
float gBack = 0.0;`,
        )
        .replace(
          '#include <map_fragment>',
          `
float tFace = smoothstep(uSplit - 0.01, uSplit + 0.01, vTilePos.z);
gBack = 1.0 - tFace;
vec3 body = mix(uBackColor, uFaceColor, tFace);
// fine seam where the two materials meet
body *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.016, abs(vTilePos.z - uSplit)));
// soft darkening toward the back edge of the ivory (bone depth)
body *= mix(1.0, 0.93, smoothstep(uSize.z * 0.5, uSplit, vTilePos.z) * tFace);
vec3 col = body;
if (vTileNormal.z > 0.55 && vCell >= 0.0) {
  vec2 fuv = vec2(vTilePos.x / uSize.x + 0.5, vTilePos.y / uSize.y + 0.5);
  vec2 inset = vec2(0.045, 0.036);
  vec2 q = (fuv - inset) / (1.0 - 2.0 * inset);
  if (q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0) {
    float c = mod(vCell, uGrid.x);
    float r = floor(vCell / uGrid.x);
    vec2 auv = vec2((c + q.x) / uGrid.x, 1.0 - (r + 1.0 - q.y) / uGrid.y);
    vec3 tex = texture2D(uAtlas, auv).rgb;
    // the atlas background is ivory; tint it to the body colour so faces and edges match
    vec3 ivoryTex = vec3(0.9216, 0.8632, 0.7454);
    vec3 ink = clamp(1.0 - tex / ivoryTex, 0.0, 1.0);
    gInk = clamp(max(ink.r, max(ink.g, ink.b)) * 1.4, 0.0, 1.0);
    col = tex / ivoryTex * uFaceColor;
  }
}
// strong enough to survive tone mapping and the clearcoat sheen
col *= 1.0 - 0.65 * vDim;
diffuseColor.rgb *= col;
`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.62, gInk);
roughnessFactor = mix(roughnessFactor, 0.24, gBack);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
totalEmissiveRadiance += vTint;`,
        );
    };
    mat.customProgramCacheKey = () => 'mahjong-tile-v1';
    this.material = mat;

    this.mesh = new InstancedMesh(geo, mat, CAPACITY);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.cellAttr = new InstancedBufferAttribute(new Float32Array(CAPACITY).fill(-1), 1);
    this.tintAttr = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
    this.dimAttr = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1);
    for (const a of [this.cellAttr, this.tintAttr, this.dimAttr]) a.setUsage(DynamicDrawUsage);
    geo.setAttribute('aCell', this.cellAttr);
    geo.setAttribute('aTint', this.tintAttr);
    geo.setAttribute('aDim', this.dimAttr);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    // tiles move every frame: use a fixed bound covering the whole table for raycasts
    this.mesh.boundingSphere = new Sphere(new Vector3(0, 0, 0), 40);
    this.mesh.count = CAPACITY;

    for (let i = 0; i < CAPACITY; i++) {
      this.slots.push({
        key: null,
        cell: -1,
        region: null,
        seat: null,
        id: null,
        pos: new Vector3(0, -5, 0),
        quat: new Quaternion(),
        scale: 1,
        fromPos: new Vector3(),
        fromQuat: new Quaternion(),
        fromScale: 1,
        toPos: new Vector3(0, -5, 0),
        toQuat: new Quaternion(),
        toScale: 1,
        t0: 0,
        dur: 0,
        arc: 0,
        animating: false,
        nextCell: null,
        lift: 0,
        liftTarget: 0,
        visible: false,
        dying: false,
      });
    }
  }

  setTheme(theme: TileTheme): void {
    (this.uniforms['uFaceColor']!.value as Color).set(theme.face);
    (this.uniforms['uBackColor']!.value as Color).set(theme.back);
  }

  setAtlas(tex: Texture): void {
    tex.colorSpace = SRGBColorSpace;
    this.uniforms['uAtlas']!.value = tex;
  }

  get busy(): boolean {
    return this.slots.some((s) => s.animating);
  }

  /** Move every tile to its placement. */
  reconcile(placements: Placement[], opts: ReconcileOptions): void {
    const speed = opts.speed ?? 1;
    // 1. renames
    if (opts.renames?.size) {
      const moves: [number, string][] = [];
      for (const [from, to] of opts.renames) {
        const i = this.byKey.get(from);
        if (i !== undefined) moves.push([i, to]);
      }
      for (const [i] of moves) this.byKey.delete(this.slots[i]!.key!);
      for (const [i, to] of moves) {
        const existing = this.byKey.get(to);
        if (existing !== undefined && existing !== i) this.release(existing, opts.now, opts.instant);
        this.slots[i]!.key = to;
        this.byKey.set(to, i);
      }
    }
    // 2. match
    const seen = new Set<string>();
    for (const p of placements) {
      seen.add(p.key);
      let i = this.byKey.get(p.key);
      let fresh = false;
      if (i === undefined || this.slots[i]!.dying) {
        if (i !== undefined) this.byKey.delete(p.key);
        i = this.alloc();
        if (i < 0) continue;
        fresh = true;
        const s = this.slots[i]!;
        s.key = p.key;
        this.byKey.set(p.key, i);
        const o = opts.origins?.get(p.key);
        if (o) {
          s.pos.copy(o.pos);
          s.quat.copy(o.quat);
        } else {
          // rise from beneath the table
          s.pos.copy(p.pos).add(this.tmpV.set(0, -2.2, 0));
          s.quat.copy(p.quat);
        }
        s.scale = p.scale;
        s.visible = true;
        s.cell = p.cell;
      }
      const s = this.slots[i]!;
      s.region = p.region;
      s.seat = p.seat;
      s.id = p.id;
      s.dying = false;
      const moved = fresh || !s.toPos.equals(p.pos) || !s.toQuat.equals(p.quat) || s.toScale !== p.scale;
      const cellChange = s.cell !== p.cell;
      if (!moved && !cellChange) continue;
      const m = opts.motion?.(p.key, p, moved) ?? {};
      if (opts.instant) {
        s.pos.copy(p.pos);
        s.quat.copy(p.quat);
        s.scale = p.scale;
        s.toPos.copy(p.pos);
        s.toQuat.copy(p.quat);
        s.toScale = p.scale;
        s.cell = p.cell;
        s.nextCell = null;
        s.animating = false;
        continue;
      }
      const dist = s.pos.distanceTo(p.pos);
      s.fromPos.copy(s.pos);
      s.fromQuat.copy(s.quat);
      s.fromScale = s.scale;
      s.toPos.copy(p.pos);
      s.toQuat.copy(p.quat);
      s.toScale = p.scale;
      s.t0 = opts.now + (m.delay ?? 0) / speed;
      s.dur = (m.dur ?? Math.min(520, 200 + dist * 22)) / speed;
      s.arc = m.arc ?? (dist > 2.5 ? Math.min(1.6, 0.35 + dist * 0.05) : 0);
      s.animating = true;
      if (cellChange) {
        // flips change face mid-way; new faces of moving tiles change immediately
        if (s.quat.angleTo(p.quat) > 1.2 && !fresh) s.nextCell = p.cell;
        else {
          s.cell = p.cell;
          s.nextCell = null;
        }
      }
    }
    // 3. release keys not present any more
    for (const [key, i] of [...this.byKey]) {
      if (!seen.has(key)) {
        this.byKey.delete(key);
        this.release(i, opts.now, opts.instant);
      }
    }
    this.dirty = true;
  }

  /** Send tiles (by key) to a destination, then let them vanish (e.g. tiles passed to another player). */
  exitTo(exits: Map<string, { pos: Vector3; quat: Quaternion }>, now: number, speed = 1): void {
    for (const [key, dest] of exits) {
      const i = this.byKey.get(key);
      if (i === undefined) continue;
      this.byKey.delete(key);
      const s = this.slots[i]!;
      s.key = null;
      s.region = null;
      s.id = null;
      s.dying = true;
      s.fromPos.copy(s.pos);
      s.fromQuat.copy(s.quat);
      s.fromScale = s.scale;
      s.toPos.copy(dest.pos);
      s.toQuat.copy(dest.quat);
      s.toScale = s.scale;
      s.t0 = now;
      s.dur = 650 / speed;
      s.arc = 1.4;
      s.animating = true;
    }
  }

  private alloc(): number {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.key === null && !s.visible) return i;
    }
    // reuse a dying slot
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.dying) {
        s.dying = false;
        s.animating = false;
        return i;
      }
    }
    return -1;
  }

  private release(i: number, now: number, instant?: boolean): void {
    const s = this.slots[i]!;
    s.key = null;
    s.region = null;
    s.id = null;
    s.liftTarget = 0;
    if (instant || !s.visible) {
      s.visible = false;
      s.animating = false;
      return;
    }
    s.dying = true;
    s.fromPos.copy(s.pos);
    s.fromQuat.copy(s.quat);
    s.fromScale = s.scale;
    s.toPos.copy(s.pos).add(this.tmpV.set(0, -2.4, 0));
    s.toQuat.copy(s.quat);
    s.toScale = s.scale;
    s.t0 = now;
    s.dur = 650;
    s.arc = 0;
    s.animating = true;
  }

  /** Per-frame update. Returns true if anything changed. */
  update(now: number, dt: number): boolean {
    let changed = this.dirty;
    this.dirty = false;
    const k = 1 - Math.exp(-dt / 70);
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      let touch = false;
      if (s.animating) {
        const t = s.dur <= 0 ? 1 : Math.max(0, Math.min(1, (now - s.t0) / s.dur));
        if (t > 0 || s.dur <= 0) {
          const e = s.dying ? t * t : s.arc > 0 ? easeInOut(t) : easeOut(t);
          s.pos.lerpVectors(s.fromPos, s.toPos, e);
          if (s.arc > 0) s.pos.y += Math.sin(Math.PI * t) * s.arc;
          s.quat.slerpQuaternions(s.fromQuat, s.toQuat, e);
          s.scale = s.fromScale + (s.toScale - s.fromScale) * e;
          if (s.nextCell !== null && t >= 0.5) {
            s.cell = s.nextCell;
            s.nextCell = null;
          }
          if (t >= 1) {
            s.animating = false;
            if (s.dying) {
              s.dying = false;
              s.visible = false;
            }
          }
        }
        touch = true;
      }
      if (Math.abs(s.lift - s.liftTarget) > 1e-4) {
        s.lift += (s.liftTarget - s.lift) * k;
        if (Math.abs(s.lift - s.liftTarget) < 1e-3) s.lift = s.liftTarget;
        touch = true;
      }
      if (touch || changed) {
        this.writeSlot(i);
        changed = true;
      }
    }
    if (changed) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.cellAttr.needsUpdate = true;
    }
    return changed;
  }

  private writeSlot(i: number): void {
    const s = this.slots[i]!;
    if (!s.visible) {
      this.m4.makeScale(0, 0, 0);
    } else {
      this.tmpV.copy(s.pos);
      if (s.lift) this.tmpV.y += s.lift * 0.5;
      this.m4.compose(this.tmpV, s.quat, this.tmpS.set(s.scale, s.scale, s.scale));
    }
    this.mesh.setMatrixAt(i, this.m4);
    this.cellAttr.setX(i, s.cell);
  }

  // ───────────────────────────── highlights & picking ─────────────────────────────

  /** Set per-tile emissive tint and dimming. */
  paint(fn: (key: string, region: Region | null, id: number | null) => { tint?: [number, number, number]; dim?: number } | null): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      const r = s.key ? fn(s.key, s.region, s.id) : null;
      const t = r?.tint ?? [0, 0, 0];
      this.tintAttr.setXYZ(i, t[0], t[1], t[2]);
      this.dimAttr.setX(i, r?.dim ?? 0);
    }
    this.tintAttr.needsUpdate = true;
    this.dimAttr.needsUpdate = true;
  }

  setLift(key: string | null, amount: number): void {
    for (const s of this.slots) if (s.key !== key && s.liftTarget !== 0 && s.region !== null) s.liftTarget = 0;
    if (key) {
      const i = this.byKey.get(key);
      if (i !== undefined) this.slots[i]!.liftTarget = amount;
    }
  }

  private raycaster = new Raycaster();
  pick(ndc: Vector2, camera: Camera, filter: (key: string, region: Region | null, faceUp: boolean) => boolean): string | null {
    this.raycaster.setFromCamera(ndc, camera);
    const hits = this.raycaster.intersectObject(this.mesh, false);
    for (const h of hits) {
      const i = h.instanceId;
      if (i === undefined) continue;
      const s = this.slots[i]!;
      if (s.key && s.visible && !s.dying && filter(s.key, s.region, s.cell >= 0 && s.id !== null)) return s.key;
    }
    return null;
  }

  /** Tile id shown by a slot, if its face is known. */
  idOf(key: string): number | null {
    const i = this.byKey.get(key);
    if (i === undefined) return null;
    const s = this.slots[i]!;
    return s.cell >= 0 ? s.id : null;
  }

  /** Screen-space anchor of a tile (for tooltips). */
  worldPosition(key: string): Vector3 | null {
    const i = this.byKey.get(key);
    if (i === undefined) return null;
    const s = this.slots[i]!;
    return s.toPos.clone().add(new Vector3(0, s.liftTarget * 0.5, 0));
  }

  target(key: string): { pos: Vector3; quat: Quaternion } | null {
    const i = this.byKey.get(key);
    if (i === undefined) return null;
    const s = this.slots[i]!;
    return { pos: s.toPos.clone(), quat: s.toQuat.clone() };
  }

  current(key: string): { pos: Vector3; quat: Quaternion } | null {
    const i = this.byKey.get(key);
    if (i === undefined) return null;
    const s = this.slots[i]!;
    return { pos: s.pos.clone(), quat: s.quat.clone() };
  }

  dispose(_renderer?: WebGLRenderer): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
