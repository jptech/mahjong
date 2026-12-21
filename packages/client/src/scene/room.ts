/**
 * The room around the table, as light: what the tiles, lacquer and brass reflect. It is rendered
 * once, when the table is set, so it costs nothing per frame.
 */
import { BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, type WebGLRenderer, type WebGLRenderTarget } from 'three';

/** Dark panelling, a row of lanterns, a bright ceiling lamp and the blue of rain at the windows. */
export function roomEnvironment(renderer: WebGLRenderer): WebGLRenderTarget {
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
  put('#6b5a4c', 0.75, [0, 6, 0], [34, 18, 34], true);
  put('#fff0d8', 15, [-2, 14.6, 2], [11, 0.4, 9]);
  for (const x of [-12, -6.5, 6.5, 12]) put('#ffb066', 20, [x, 9.5, -15.6], [2.4, 3, 0.4]);
  for (const z of [-7, 4]) put('#ff9a50', 13, [-16.2, 9, z], [0.4, 3, 2.4]);
  // the windows: tall, cool and dim, so gloss reads as blue on one side and amber on the other
  put('#7fa9c9', 5, [16.3, 6.5, -4], [0.3, 8, 11]);
  put('#fff2df', 7, [0, 8, 16.3], [16, 5, 0.3]);
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.045);
  pmrem.dispose();
  box.dispose();
  for (const m of materials) m.dispose();
  return target;
}
