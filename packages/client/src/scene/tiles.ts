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
  Mesh,
  MeshPhysicalMaterial,
  MeshLambertMaterial,
  Quaternion,
  Ray,
  Raycaster,
  SRGBColorSpace,
  Sphere,
  Texture,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Intersection,
  type WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { contactShadows } from './contacts.ts';
import { ATLAS_COLS, ATLAS_ROWS, BACK_CELL } from '../art/atlas.ts';
import { TD, TH, TW, type Placement, type Region } from './layout.ts';
import type { Seat } from '@mahjong/engine';

const CAPACITY = 168;
const CLEARCOAT = 0.35;
const BEVEL = 0.105;
const TILE_RADIUS_SQ = (TW * TW + TH * TH + TD * TD) / 4;

export interface TileTheme {
  face: string;
  back: string;
}

export const THEMES: Record<string, TileTheme> = {
  jade: { face: '#f6efe0', back: '#07604f' },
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
  /** Start with a clean table on a fresh deal or a resync, even when keys match. */
  reset?: boolean;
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
  readonly contacts: ReturnType<typeof contactShadows>;
  private slots: Slot[] = [];
  private byKey = new Map<string, number>();
  private cellAttr: InstancedBufferAttribute;
  private tintAttr: InstancedBufferAttribute;
  private dimAttr: InstancedBufferAttribute;
  private geometry: BufferGeometry;
  private simpleGeometry: BufferGeometry;
  private material: MeshPhysicalMaterial;
  private matte = new MeshLambertMaterial();
  private uniforms: Record<string, { value: unknown }>;
  private m4 = new Matrix4();
  private tmpV = new Vector3();
  private tmpS = new Vector3(1, 1, 1);
  private dirty = true;

  constructor(atlas: Texture, theme: TileTheme) {
    // The shader projects the artwork in local space. Drop the box UV seams
    // and share the bevel vertices across triangles, including the shadow pass.
    const roundedTile = (segments: number) => {
      const box = new RoundedBoxGeometry(TW, TH, TD, segments, BEVEL);
      box.deleteAttribute('uv');
      return mergeVertices(box);
    };
    this.geometry = roundedTile(2);
    this.simpleGeometry = roundedTile(1);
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
      roughness: 0.36,
      metalness: 0,
      clearcoat: CLEARCOAT,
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
flat varying float vCell;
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
flat varying float vCell;
varying vec3 vTint;
varying float vDim;
float gInk = 0.0;
float gBack = 0.0;`,
        )
        .replace(
          '#include <map_fragment>',
          `
float seam = vTilePos.z - uSplit;
float aa = max(fwidth(seam) * 0.5, 0.002);
gBack = 1.0 - smoothstep(-aa, aa, seam);
vec3 col = mix(uFaceColor, uBackColor, gBack);
vec2 uv = vTilePos.xy / uSize.xy + 0.5;
// Derivatives must be evaluated before the per-fragment face/back branch.
vec2 dx = dFdx(uv) / uGrid;
vec2 dy = dFdy(uv) / uGrid;
vec2 edge = min(uv, 1.0 - uv);
float rim = 1.0 - smoothstep(0.0, 0.1, min(edge.x, edge.y));
// Subsurface colour along the edge of the ivory and a fine join in the resin.
col *= mix(vec3(1.), vec3(0.73, 0.61, 0.49), (1. - gBack) * (1. - smoothstep(0., 0.45, seam)));
col *= 1. - 0.27 * (1. - smoothstep(0., aa + 0.018, abs(seam)));
col *= 1. - rim * 0.23;
if (vTileNormal.z < -0.55) {
  vec2 cell = vec2(${BACK_CELL % ATLAS_COLS}.0, ${ATLAS_ROWS - 1 - Math.floor(BACK_CELL / ATLAS_COLS)}.0);
  float pattern = textureGrad(uAtlas, (cell + clamp(uv, 0.04, 0.96)) / uGrid, dx, dy).r;
  col *= 0.7 + 0.48 * uv.y;
  col = mix(col, vec3(0.84, 0.6, 0.24), pattern * 0.48 * (1. - rim));
} else if (vTileNormal.z > 0.55 && vCell >= 0.0) {
  vec2 cell = vec2(mod(vCell, uGrid.x), uGrid.y - 1. - floor(vCell / uGrid.x));
  vec3 tex = textureGrad(uAtlas, (cell + clamp(uv, 0.035, 0.965)) / uGrid, dx, dy).rgb;
  vec3 coverage = clamp(1. - tex / uFaceColor, 0., 1.);
  gInk = max(coverage.r, max(coverage.g, coverage.b));
  // Restore the density of small ink strokes after mip filtering.
  col *= (1. - coverage) * (1. - coverage * 0.58);
}
col *= 1. - 0.76 * vDim;
diffuseColor.rgb *= col;
`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.62, gInk);
roughnessFactor = mix(roughnessFactor, 0.33, gBack);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
// Keep dark engraved strokes legible even on a highlighted face.
totalEmissiveRadiance += vTint * (1. - gInk) * (1. + 5. * rim);`,
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `outgoingLight *= 1. - 0.32 * gInk;
float highlight = min(1., vTint.r * 6.) * (1. - gInk);
outgoingLight = mix(outgoingLight, vec3(1.65, 0.71, 0.095), highlight * (0.13 + 0.86 * rim));
#include <opaque_fragment>`,
      );
    };
    mat.customProgramCacheKey = () => 'mahjong-tile-v1';
    this.material = mat;
    // The atlas, seam and highlight chunks also work with diffuse-only lighting.
    this.matte.onBeforeCompile = mat.onBeforeCompile;
    this.matte.customProgramCacheKey = mat.customProgramCacheKey;

    this.mesh = new InstancedMesh(this.geometry, mat, CAPACITY);
    this.pickMesh = new Mesh(this.geometry, mat);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.cellAttr = new InstancedBufferAttribute(new Float32Array(CAPACITY).fill(-1), 1);
    this.tintAttr = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
    this.dimAttr = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1);
    for (const a of [this.cellAttr, this.tintAttr, this.dimAttr]) a.setUsage(DynamicDrawUsage);
    for (const geo of [this.geometry, this.simpleGeometry]) {
      geo.computeBoundingBox();
      geo.setAttribute('aCell', this.cellAttr);
      geo.setAttribute('aTint', this.tintAttr);
      geo.setAttribute('aDim', this.dimAttr);
    }
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    // tiles move every frame: use a fixed bound covering the whole table for raycasts
    this.mesh.boundingSphere = new Sphere(new Vector3(0, 0, 0), 40);
    this.mesh.count = CAPACITY;
    this.contacts = contactShadows(this.mesh);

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

  /** `gloss`: full bevels and a clear coat. `lit`: glossy at all, and shaded by the room. */
  setFinish(gloss: boolean, lit: boolean): void {
    this.mesh.geometry = gloss ? this.geometry : this.simpleGeometry;
    this.mesh.material = lit ? this.material : this.matte;
    const coat = gloss ? CLEARCOAT : 0;
    if (this.material.clearcoat === coat) return;
    this.material.clearcoat = coat;
    this.material.needsUpdate = true;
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

  /** Move every tile to its placement and return the time until the last tile lands (ms). */
  reconcile(placements: Placement[], opts: ReconcileOptions): number {
    const speed = opts.speed ?? 1;
    if (opts.reset) {
      this.byKey.clear();
      for (const s of this.slots) {
        s.key = s.region = null;
        s.id = s.nextCell = null;
        s.visible = s.dying = s.animating = false;
        s.lift = s.liftTarget = 0;
      }
    }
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
        if (existing !== undefined && existing !== i) this.release(existing, opts.now, opts.instant, speed);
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
        s.nextCell = null;
        s.lift = s.liftTarget = 0;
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
      if (!moved && !cellChange && !(opts.instant && s.animating)) continue;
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
        this.release(i, opts.now, opts.instant, speed);
      }
    }
    this.dirty = true;
    let end = opts.now;
    for (const s of this.slots) if (s.animating) end = Math.max(end, s.t0 + s.dur);
    return end - opts.now;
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

  private release(i: number, now: number, instant?: boolean, speed = 1): void {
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
    s.dur = 650 / speed;
    s.arc = 0;
    s.animating = true;
  }

  /** Per-frame update. Returns true if anything changed. */
  update(now: number, dt: number): boolean {
    const refresh = this.dirty;
    let changed = refresh;
    let cellChanged = false;
    let count = 0;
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
      if (s.visible) count = i + 1;
      if (touch || refresh) {
        this.writeSlot(i);
        if (this.cellAttr.getX(i) !== s.cell) {
          this.cellAttr.setX(i, s.cell);
          cellChanged = true;
        }
        changed = true;
      }
    }
    if (changed) {
      // Keep slot numbers stable for picking, but skip the unused tail of the buffers.
      this.mesh.count = this.contacts.count = count;
      this.mesh.instanceMatrix.needsUpdate = true;
      if (cellChanged) this.cellAttr.needsUpdate = true;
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
  }

  // ───────────────────────────── highlights & picking ─────────────────────────────

  /** Set per-tile emissive tint and dimming. */
  paint(fn: (key: string, region: Region | null, id: number | null) => { tint?: [number, number, number]; dim?: number } | null): void {
    // Compare at GPU precision so a steady decimal tint doesn't trigger a new upload.
    const colors = this.tintAttr.array;
    const dims = this.dimAttr.array;
    let tintChanged = false;
    let dimChanged = false;
    for (let i = 0; i < this.mesh.count; i++) {
      const s = this.slots[i]!;
      const r = s.key ? fn(s.key, s.region, s.id) : null;
      const t = r?.tint;
      const red = t ? Math.fround(t[0]) : 0;
      const green = t ? Math.fround(t[1]) : 0;
      const blue = t ? Math.fround(t[2]) : 0;
      const j = 3 * i;
      if (colors[j] !== red || colors[j + 1] !== green || colors[j + 2] !== blue) {
        this.tintAttr.setXYZ(i, red, green, blue);
        tintChanged = true;
      }
      const dim = Math.fround(r?.dim ?? 0);
      if (dims[i] !== dim) {
        this.dimAttr.setX(i, dim);
        dimChanged = true;
      }
    }
    if (tintChanged) this.tintAttr.needsUpdate = true;
    if (dimChanged) this.dimAttr.needsUpdate = true;
  }

  setLift(key: string | null, amount: number): void {
    for (const s of this.slots) if (s.key !== key && s.liftTarget !== 0 && s.region !== null) s.liftTarget = 0;
    if (key) {
      const i = this.byKey.get(key);
      if (i !== undefined) this.slots[i]!.liftTarget = amount;
    }
  }

  private raycaster = new Raycaster();
  private tableRay = new Ray();
  private tileRay = new Ray();
  private pickMesh: Mesh;
  private bevelHits: Intersection[] = [];

  pick(ndc: Vector2, camera: Camera, filter: (key: string, region: Region | null, faceUp: boolean) => boolean): string | null {
    this.raycaster.setFromCamera(ndc, camera);
    const { ray } = this.raycaster;
    const { matrixWorld, instanceMatrix, geometry } = this.mesh;
    this.tableRay.copy(ray).applyMatrix4(this.m4.copy(matrixWorld).invert());
    const bounds = geometry.boundingBox!;
    let nearest = Infinity;
    let key: string | null = null;
    for (let i = 0; i < this.mesh.count; i++) {
      const s = this.slots[i]!;
      if (!s.key || !s.visible || s.dying) continue;
      // Read the rendered center (including hover lift). Only nearby tiles need a local ray.
      this.tmpV.fromArray(instanceMatrix.array, 16 * i + 12);
      if (this.tableRay.distanceSqToPoint(this.tmpV) > TILE_RADIUS_SQ * s.scale * s.scale) continue;
      if (!filter(s.key, s.region, s.cell >= 0 && s.id !== null)) continue;

      this.mesh.getMatrixAt(i, this.m4);
      this.pickMesh.matrixWorld.multiplyMatrices(matrixWorld, this.m4);
      this.tileRay.copy(ray).applyMatrix4(this.m4.copy(this.pickMesh.matrixWorld).invert());
      const p = this.tileRay.intersectBox(bounds, this.tmpV);
      if (!p) continue;
      // The box matches each flat face. At rounded edges, test the actual triangles
      // so clicks in the gap between two corners still pass through.
      const edges = Number(Math.abs(p.x) > TW / 2 - BEVEL)
        + Number(Math.abs(p.y) > TH / 2 - BEVEL)
        + Number(Math.abs(p.z) > TD / 2 - BEVEL);
      let distance = p.applyMatrix4(this.pickMesh.matrixWorld).distanceTo(ray.origin);
      const inside = bounds.containsPoint(this.tileRay.origin);
      if (!inside && distance >= nearest) continue;
      if (edges > 1 || inside) {
        this.pickMesh.geometry = geometry;
        this.pickMesh.material = this.mesh.material;
        this.pickMesh.raycast(this.raycaster, this.bevelHits);
        distance = Infinity;
        for (const hit of this.bevelHits) distance = Math.min(distance, hit.distance);
        this.bevelHits.length = 0;
      }
      if (distance < nearest) {
        nearest = distance;
        key = s.key;
      }
    }
    return key;
  }

  /** Tile id shown by a slot, if its face is known. */
  idOf(key: string): number | null {
    const i = this.byKey.get(key);
    if (i === undefined) return null;
    const s = this.slots[i]!;
    return s.cell >= 0 ? s.id : null;
  }

  regionOf(key: string): Region | null {
    const i = this.byKey.get(key);
    return i === undefined ? null : this.slots[i]!.region;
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
    this.contacts.geometry.dispose();
    this.contacts.material.dispose();
    this.contacts.dispose();
    this.mesh.dispose();
    this.geometry.dispose();
    this.simpleGeometry.dispose();
    this.material.dispose();
    this.matte.dispose();
  }
}
