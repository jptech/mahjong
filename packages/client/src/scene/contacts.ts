import { InstancedMesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { TD, TH, TW } from './layout.ts';

/** Soft occlusion on the felt. Project each tile's footprint from its existing
 * instance transform, so lifts, rolls and sideways discards need no CPU tracking. */
export function contactShadows(tiles: InstancedMesh) {
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { halfSize: { value: new Vector3(TW, TH, TD).multiplyScalar(0.5) } },
    vertexShader: `
      uniform vec3 halfSize;
      varying vec2 offset;
      varying vec2 extent;
      varying float strength;
      void main() {
        vec3 center = instanceMatrix[3].xyz;
        mat3 axes = mat3(instanceMatrix);
        // Align to the tile's width. Only the depth and height exchange
        // roles as a tile rolls from standing to face up.
        vec2 width = axes[0].xz;
        vec2 u = width / max(length(width), 0.001);
        vec2 v = vec2(-u.y, u.x);
        extent = vec2(length(width) * halfSize.x, dot(abs(vec3(v.x, 0., v.y) * axes), halfSize));
        float bottom = center.y - dot(abs(vec3(0., 1., 0.) * axes), halfSize);
        strength = smoothstep(-0.55, 0., bottom) * (1. - smoothstep(0., 0.78, bottom));
        offset = position.xy * (extent + 0.42) * 2.;
        vec2 world = center.xz + u * offset.x - v * offset.y;
        gl_Position = projectionMatrix * viewMatrix * vec4(world.x, 0.008, world.y, 1.);
      }`,
    fragmentShader: `
      varying vec2 offset;
      varying vec2 extent;
      varying float strength;
      void main() {
        float d = length(max(abs(offset) - extent + 0.08, 0.));
        float shade = 0.38 * (1. - smoothstep(0., 0.5, d)) + 0.4 * (1. - smoothstep(0., 0.18, d));
        gl_FragColor = vec4(0.009, 0.014, 0.018, shade * strength);
      }`,
  });
  const shadows = new InstancedMesh(new PlaneGeometry(), material, tiles.count);
  shadows.instanceMatrix = tiles.instanceMatrix;
  shadows.frustumCulled = false;
  return shadows;
}
