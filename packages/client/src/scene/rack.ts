/**
 * What your hand stands against on a phone: a dark board across the foot of the screen with a brass
 * edge. It is in the scene, not behind it, because the near rim of the table runs on under the rack.
 */
import { Color, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Quaternion, type Vector3 } from 'three';

/** Further from the eye than the tiles by this part of the way, so that they stand in front. */
const BEHIND = 0.05;
/** The thickness of the edge, in pixels. */
const EDGE = 1.5;

/** One plane shaded from top to bottom. */
function strip(top: string, bottom: string): Mesh<PlaneGeometry, MeshBasicMaterial> {
  const plane = new PlaneGeometry(1, 1);
  const shades = [top, top, bottom, bottom].flatMap((c) => new Color(c).toArray());
  plane.setAttribute('color', new Float32BufferAttribute(shades, 3));
  // the colours of the page around it, which the light of the room has no part in
  return new Mesh(plane, new MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
}

export class RackBoard {
  readonly group = new Group();
  private board = strip('#3b1d16', '#1c0d09');
  private edge = strip('#c9a24f', '#8d6a2c');

  constructor() {
    this.group.visible = false;
    this.group.add(this.board, this.edge);
  }

  /**
   * `at` finds the point in the scene behind a pixel at the distance of the tiles, `px` is the size
   * of a pixel there, and `height` how much of the screen the rack takes.
   */
  place(eye: Vector3, at: (x: number, y: number) => Vector3, quat: Quaternion, px: number, w: number, h: number, height: number): void {
    const set = (mesh: Mesh, y: number, tall: number) => {
      mesh.position.copy(at(w / 2, y)).sub(eye).multiplyScalar(1 + BEHIND).add(eye);
      mesh.quaternion.copy(quat);
      // wider than the screen, for the moment while the camera moves
      mesh.scale.set(w * 1.5 * px * (1 + BEHIND), tall * px * (1 + BEHIND), 1);
    };
    // it runs on below the screen for the same reason
    set(this.board, h, height * 2);
    set(this.edge, h - height, EDGE);
  }

  dispose(): void {
    for (const mesh of [this.board, this.edge]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
