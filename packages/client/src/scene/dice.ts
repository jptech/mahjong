/**
 * The two dice that break the wall. They are thrown from the dealer's side at the deal and then lie
 * by the dealer's right hand for the rest of it, showing the numbers the engine rolled.
 */
import { CanvasTexture, InstancedMesh, Matrix4, MeshPhysicalMaterial, Quaternion, SRGBColorSpace, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SEAT_Q } from './layout.ts';

const SIZE = 0.62;
const THROW_MS = 820;
/** Value on each face of the box, in its order (+x −x +y −y +z −z): opposite faces add up to seven. */
const FACES = [2, 5, 1, 6, 3, 4];
const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => new Vector3(x, y, z));
const UP = new Vector3(0, 1, 0);

const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

/** Six faces side by side. The one and the four are red, as on Chinese and Japanese dice. */
function faceStrip(): CanvasTexture {
  const n = 96;
  const c = document.createElement('canvas');
  c.width = n * 6;
  c.height = n;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f7f0e2';
  ctx.fillRect(0, 0, c.width, n);
  FACES.forEach((value, i) => {
    ctx.fillStyle = value === 1 || value === 4 ? '#b3261e' : '#1d2126';
    for (const [x, y] of PIPS[value]!) {
      ctx.beginPath();
      ctx.arc(n * (i + 0.5) + x * n * 0.235, n * 0.5 + y * n * 0.235, value === 1 ? n * 0.155 : n * 0.093, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Where a die comes to rest in the dealer's frame: the bare felt between the ponds and the wall. */
const REST = [
  { x: 6.35, z: 7.25, yaw: 0.5 },
  { x: 7.45, z: 6.6, yaw: -0.85 },
];

export class Dice {
  readonly mesh: InstancedMesh<RoundedBoxGeometry, MeshPhysicalMaterial>;
  private rest = REST.map(() => ({ pos: new Vector3(), quat: new Quaternion(), from: new Vector3(), axis: new Vector3() }));
  private start = 0;
  private dur = 0;
  private moving = false;
  private m4 = new Matrix4();
  private scale = new Vector3(1, 1, 1);

  constructor() {
    const box = new RoundedBoxGeometry(SIZE, SIZE, SIZE, 3, 0.11);
    const uv = box.attributes.uv!;
    const perFace = uv.count / 6;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (Math.floor(i / perFace) + uv.getX(i)) / 6);
    this.mesh = new InstancedMesh(box, new MeshPhysicalMaterial({ map: faceStrip(), roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 }), 2);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Show `values` beside the dealer at relative seat `rel`, thrown there if `ms` is above zero. */
  show(values: readonly [number, number], rel: number, now: number, ms = THROW_MS): void {
    const seat = SEAT_Q[rel]!;
    this.rest.forEach((r, i) => {
      const at = REST[i]!;
      r.pos.set(at.x, SIZE / 2, at.z).applyQuaternion(seat);
      r.from.set(1.5 + i * 1.1, 3.4, 12.6).applyQuaternion(seat);
      r.axis.set(-1, 0.35 * (i ? 1 : -1), 0.5 + i * 0.4).normalize().applyQuaternion(seat);
      r.quat
        .copy(seat)
        .multiply(new Quaternion().setFromAxisAngle(UP, at.yaw))
        .multiply(new Quaternion().setFromUnitVectors(NORMALS[FACES.indexOf(values[i]!)] ?? UP, UP));
    });
    this.mesh.visible = true;
    this.start = now;
    this.dur = ms;
    this.moving = true;
  }

  /** Returns true while the dice are rolling. */
  update(now: number): boolean {
    if (!this.moving) return false;
    const pos = new Vector3();
    const quat = new Quaternion();
    const spin = new Quaternion();
    this.rest.forEach((r, i) => {
      const t = this.dur <= 0 ? 1 : Math.max(0, Math.min(1, (now - this.start) / (this.dur * (1 - i * 0.1))));
      const glide = 1 - Math.pow(1 - t, 2.2);
      pos.lerpVectors(r.from, r.pos, glide);
      // two bounces, each lower than the last
      const drop = r.from.y - r.pos.y;
      pos.y = r.pos.y + drop * Math.abs(Math.cos(Math.PI * 2.5 * t)) * Math.pow(1 - t, 1.8);
      quat.copy(spin.setFromAxisAngle(r.axis, (1 - glide) * Math.PI * (5 + i))).multiply(r.quat);
      this.mesh.setMatrixAt(i, this.m4.compose(pos, quat, this.scale));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.dur <= 0 || now - this.start >= this.dur) this.moving = false;
    return true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
