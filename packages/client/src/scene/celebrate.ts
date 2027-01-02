/**
 * The flourish for a win: light pooling under the winner's tiles and, for your own wins and the
 * great hands, plum blossom (banknotes, at a table that plays for money) thrown up from them that drifts down and
 * settles on the felt. Two draw
 * calls while it lasts and none after; the petals are moved entirely by their vertex shader.
 */
import { AdditiveBlending, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { SEAT_Q } from './layout.ts';

const MAX_PETALS = 130;
const LIFE = 3.4;
/** Petals by grade of win (see `WinEvaluation.grade`). */
const PETALS = [18, 44, 84, MAX_PETALS] as const;
/** Notes are bigger than petals and there are more of them for a small win: it is the money that counts. */
const NOTES = [36, 64, 100, MAX_PETALS] as const;
const HAND_Z = 12.5;

function petalMesh(): Mesh<InstancedBufferGeometry, ShaderMaterial> {
  const quad = new PlaneGeometry(0.3, 0.36);
  const geo = new InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position!);
  const seeds = new Float32Array(MAX_PETALS * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geo.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { time: { value: 0 }, note: { value: 0 }, green: { value: new Color('#6fae86') }, paper: { value: new Color('#dfe6c4') }, pink: { value: new Color('#f2a7b0') }, ivory: { value: new Color('#fff1d6') }, gold: { value: new Color('#f3c566') } },
    vertexShader: `
      attribute vec4 seed;
      uniform float time, note;
      uniform vec3 pink, ivory, gold, green, paper;
      varying vec2 vAt;
      varying vec4 vColor;
      mat3 turn(vec3 a, float r) {
        float c = cos(r), s = sin(r), k = 1. - c;
        return mat3(k*a.x*a.x+c, k*a.x*a.y+s*a.z, k*a.x*a.z-s*a.y,
                    k*a.x*a.y-s*a.z, k*a.y*a.y+c, k*a.y*a.z+s*a.x,
                    k*a.x*a.z+s*a.y, k*a.y*a.z-s*a.x, k*a.z*a.z+c);
      }
      void main() {
        vAt = position.xy / vec2(0.15, 0.18);
        vec3 at0 = position * mix(vec3(1.), vec3(3.1, 1.2, 1.), note);
        float t = max(0., time - seed.w * 0.3);
        // thrown up and toward the middle of the table, then slowed by the air
        float air = (1. - exp(-2.6 * t)) / 2.6;
        vec3 at = vec3((seed.x - 0.5) * 15., 0.8, 0.);
        at += vec3((seed.x - 0.5) * 9. + (seed.y - 0.5) * 7., 11. + seed.z * 13., -(2. + seed.y * 17.)) * air;
        at.y -= (1.5 + seed.w * 1.1) * t * smoothstep(0., 1.3, t);
        at.xz += 0.35 * vec2(sin(t * 2.4 + seed.x * 40.), cos(t * 1.9 + seed.y * 40.)) * min(t, 1.);
        float down = 1. - smoothstep(0.04, 0.7, at.y);
        at.y = max(at.y, 0.035 + seed.x * 0.05);
        vec3 axis = normalize(vec3(seed.y - 0.5, 0.35, seed.z - 0.5));
        mat3 fly = turn(axis, seed.x * 6.28 + t * (2. + seed.z * 3.));
        // a petal at rest lies flat
        vec3 flat_ = vec3(at0.x, 0.02, -at0.y);
        vec3 p = mix(fly * at0, turn(vec3(0., 1., 0.), seed.x * 6.28) * flat_, down);
        vec3 n = mix(fly * vec3(0., 0., 1.), vec3(0., 1., 0.), down);
        vec3 hue = seed.z > 0.78 ? gold : mix(pink, ivory, seed.y);
        hue = mix(hue, seed.z > 0.85 ? gold : mix(green, paper, seed.y * 0.7), note);
        vColor = vec4(hue * (0.62 + 0.38 * abs(n.y)), smoothstep(0., 0.12, t) * (1. - smoothstep(${(LIFE - 0.8).toFixed(1)}, ${LIFE.toFixed(1)}, time)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at + p * (0.75 + seed.w * 0.6), 1.);
      }`,
    fragmentShader: `
      uniform float note;
      varying vec2 vAt;
      varying vec4 vColor;
      void main() {
        if (note > 0.5) {
          // a banknote: a printed frame inside a pale margin, and a seal in the middle
          vec2 q = abs(vAt);
          float frame = step(q.x, 0.9) * step(q.y, 0.76) - step(q.x, 0.85) * step(q.y, 0.64);
          float r = length(vAt * vec2(2.4, 1.));
          float seal = smoothstep(0.52, 0.44, r) - 0.55 * smoothstep(0.34, 0.26, r);
          float value = step(length((q - vec2(0.68, 0.)) * vec2(2.4, 1.)), 0.2);
          float ink = clamp(frame + seal + value, 0., 1.);
          gl_FragColor = vec4(mix(vColor.rgb, vColor.rgb * vec3(0.3, 0.42, 0.34), ink * 0.85), vColor.a);
          #include <colorspace_fragment>
          return;
        }
        // a plum petal: round, narrowing to its base, with a small notch at the tip
        float w = 0.98 * sqrt(max(0., 1. - vAt.y * vAt.y)) * mix(0.55, 1., smoothstep(-1., 0.35, vAt.y));
        float notch = 0.16 * (1. - smoothstep(0., 0.3, abs(vAt.x)));
        float edge = min(w - abs(vAt.x), 1. - notch - vAt.y);
        float a = smoothstep(0., 0.16, edge) * vColor.a;
        if (a < 0.01) discard;
        gl_FragColor = vec4(mix(vColor.rgb * 0.78, vColor.rgb, smoothstep(-1., 0.2, vAt.y)), a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

function glowMesh(): Mesh<PlaneGeometry, ShaderMaterial> {
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { strength: { value: 0 }, colour: { value: new Color('#ffb347') } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      uniform float strength;
      uniform vec3 colour;
      varying vec2 vUv;
      void main() {
        // a long soft pool, the shape of a row of tiles
        float d = length(vec2(max(abs(vUv.x) - 0.45, 0.) / 0.55, vUv.y));
        float a = pow(max(0., 1. - d), 1.7);
        gl_FragColor = vec4(colour * a * strength, 1.);
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(25, 9), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.016, HAND_Z);
  mesh.renderOrder = 1;
  return mesh;
}

export class Celebration {
  readonly group = new Group();
  private glow = glowMesh();
  private petals = petalMesh();
  private start = 0;
  private peak = 0;
  private playing = false;

  constructor() {
    this.petals.position.copy(new Vector3(0, 0, HAND_Z));
    this.group.add(this.glow, this.petals);
    this.group.visible = false;
  }

  /** Begin at `at` (ms), beside relative seat `rel`. */
  play(o: { rel: number; grade: 0 | 1 | 2 | 3; petals: boolean; money: boolean; at: number }): void {
    this.group.quaternion.copy(SEAT_Q[o.rel]!);
    this.start = o.at;
    this.peak = 0.2 + o.grade * 0.07;
    this.petals.geometry.instanceCount = (o.money ? NOTES : PETALS)[o.grade];
    this.petals.material.uniforms['note']!.value = o.money ? 1 : 0;
    this.petals.visible = o.petals;
    this.playing = true;
  }

  stop(): void {
    this.playing = false;
    this.group.visible = false;
  }

  /** Returns true while there is something to animate. */
  update(now: number): boolean {
    if (!this.playing) return false;
    const t = (now - this.start) / 1000;
    this.group.visible = t >= 0;
    if (t < 0) return true;
    // swell with the tile's landing, then settle to a low light that fades with the petals
    const swell = Math.min(1, t / 0.35);
    this.glow.material.uniforms['strength']!.value = this.peak * swell * (0.45 + 0.55 * Math.exp(-1.6 * Math.max(0, t - 0.35))) * (1 - Math.max(0, t - LIFE + 0.8) / 0.8);
    this.petals.material.uniforms['time']!.value = t;
    if (t >= LIFE) this.stop();
    return true;
  }

  dispose(): void {
    for (const m of [this.glow, this.petals]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
