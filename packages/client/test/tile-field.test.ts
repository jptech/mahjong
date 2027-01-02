/** Exercise the table's picking and attribute uploads without a WebGL context. */
import { expect, test } from 'bun:test';
import { InstancedBufferAttribute, OrthographicCamera, PerspectiveCamera, Quaternion, Raycaster, Texture, Vector2, Vector3 } from 'three';
import { Game, projectView } from '@mahjong/engine';
import { layout, TD, TH, TW, type Placement } from '../src/scene/layout.ts';
import { THEMES, TileField } from '../src/scene/tiles.ts';

function table(placements: Placement[]): TileField {
  const field = new TileField(new Texture(), THEMES.jade!);
  field.reconcile(placements, { now: 0, instant: true });
  field.update(0, 16);
  return field;
}

function tile(id: number): Placement {
  return { key: `id:${id}`, cell: id, pos: new Vector3(), quat: new Quaternion(), seat: 0, region: 'hand', id, scale: 1 };
}

test('the last landing includes delay and speed, and a snapshot interrupts even an unchanged target', () => {
  const a = tile(1);
  const b = tile(2);
  const field = table([a, b]);
  const far = { ...b, pos: new Vector3(7, 2, 4) };
  const duration = field.reconcile([a, far], { now: 100, speed: 2, motion: () => ({ delay: 2400, dur: 600 }) });
  expect(duration).toBe(1500);
  field.update(1400, 16);
  expect(field.busy).toBe(true);
  expect(field.current(b.key)?.pos.equals(far.pos)).toBe(false);
  expect(field.reconcile([a, far], { now: 1401, instant: true, reset: true })).toBe(0);
  expect(field.busy).toBe(false);
  expect(field.current(b.key)?.pos.equals(far.pos)).toBe(true);
  // The next deal reuses keys for different physical tiles, which start in the wall.
  const origin = { pos: new Vector3(-2, 1, 4), quat: new Quaternion() };
  field.reconcile([a, far], { now: 1500, reset: true, origins: new Map([[b.key, origin]]) });
  expect(field.current(b.key)?.pos.equals(origin.pos)).toBe(true);
  field.dispose();
});

test('picking agrees with the rendered mesh across faces, bevels, gaps and hidden tiles', () => {
  const game = Game.create({ variant: 'hk', opts: {} }, 'tile-field');
  game.start();
  const placements = layout({ view: projectView(game, 0) });
  const field = table(placements);
  field.mesh.position.set(-1, 0, 0.25);
  field.mesh.rotation.y = 0.12;
  field.mesh.updateMatrixWorld();
  const camera = new PerspectiveCamera(40, 1.6, 0.1, 140);
  camera.position.set(0, 33, 27);
  camera.lookAt(0, 0, 1);
  camera.updateMatrixWorld();
  const reference = new Raycaster();
  const points: Vector2[] = [];
  for (const p of placements) {
    for (const v of [new Vector3(), new Vector3(TW / 2 - 0.02, TH / 2 - 0.02, TD / 2), new Vector3(-TW / 2, 0, TD / 2)]) {
      v.multiplyScalar(p.scale).applyQuaternion(p.quat).add(p.pos).applyMatrix4(field.mesh.matrixWorld).project(camera);
      points.push(new Vector2(v.x, v.y));
    }
  }
  for (let x = -12; x <= 12; x++) for (let y = -8; y <= 8; y++) points.push(new Vector2(x / 12, y / 8));
  for (const gloss of [true, false]) {
    field.setFinish(gloss, gloss);
    for (const point of points) {
      reference.setFromCamera(point, camera);
      // A fresh layout allocates instances in placement order.
      const hits = reference.intersectObject(field.mesh, false).map(h => placements[h.instanceId!]!);
      const visible = hits.find(p => p.id !== null && p.cell >= 0);
      expect(field.pick(point, camera, () => true)).toBe(hits[0]?.key ?? null);
      expect(field.pick(point, camera, (_key, _region, face) => face)).toBe(visible?.key ?? null);
    }
  }
  field.dispose();
});

test('pick the nearest eligible tile while tiles lift, flip and leave the table', () => {
  const back = tile(1);
  const front = tile(2);
  front.pos.z = 2;
  const field = table([back, front]);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  camera.position.z = 8;
  camera.updateMatrixWorld();
  const center = new Vector2();
  const faceAtCenter = () => field.pick(center, camera, (_k, _r, face) => face);
  expect(faceAtCenter()).toBe(front.key);
  expect(field.pick(center, camera, k => k === back.key)).toBe(back.key);
  expect(field.pick(new Vector2(0.499, 0.669), camera, () => true)).toBeNull();
  field.setLift(front.key, 1);
  field.update(100, 1000);
  expect(field.pick(new Vector2(0.1, 0.99), camera, () => true)).toBe(front.key);
  const hidden = { ...front, cell: -1, quat: new Quaternion(0, 1, 0, 0) };
  field.reconcile([back, hidden], { now: 100, motion: () => ({ dur: 100 }) });
  field.update(149, 49);
  expect(faceAtCenter()).toBe(front.key);
  expect(field.mesh.geometry.getAttribute('aCell').getX(1)).toBe(front.cell);
  field.update(150, 1);
  expect(faceAtCenter()).toBe(back.key);
  expect(field.mesh.geometry.getAttribute('aCell').getX(1)).toBe(-1);
  expect(field.pick(center, camera, () => true)).toBe(front.key);
  field.reconcile([back], { now: 150 });
  field.update(151, 1);
  expect(field.pick(center, camera, () => true)).toBe(back.key);
  field.dispose();
});

test('steady highlights and movement do not upload unchanged colors, dimming or faces', () => {
  const field = table([tile(3)]);
  function attribute(name: string): InstancedBufferAttribute {
    const attr = field.mesh.geometry.getAttribute(name);
    if (!(attr instanceof InstancedBufferAttribute)) throw new Error(name);
    return attr;
  }
  const tint = attribute('aTint');
  const dim = attribute('aDim');
  const cell = attribute('aCell');
  const paint = (p: number) => field.paint(() => ({ tint: [0.22 * p, 0.15, 0.03], dim: 0.4 }));
  paint(1);
  const versions = () => [tint.version, dim.version, cell.version];
  const [t, d, c] = [tint.version, dim.version, cell.version];
  expect(tint.getX(0)).toBe(Math.fround(0.22));
  expect(dim.getX(0)).toBe(Math.fround(0.4));
  field.setLift('id:3', 1);
  field.setFinish(false, false);
  field.update(16, 16);
  paint(1);
  expect(versions()).toEqual([t, d, c]);
  paint(0.5);
  expect(versions()).toEqual([t + 1, d, c]);
  field.paint(() => ({ tint: [0.11, 0.15, 0.03] }));
  expect(versions()).toEqual([t + 1, d + 1, c]);
  expect(dim.getX(0)).toBe(0);
  field.paint(() => null);
  expect(versions()).toEqual([t + 2, d + 1, c]);
  expect([tint.getX(0), tint.getY(0), tint.getZ(0)]).toEqual([0, 0, 0]);
  field.dispose();
});
