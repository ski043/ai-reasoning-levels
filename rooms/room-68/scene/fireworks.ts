import * as THREE from "three";
import { random } from "./random";
import { NOISE, shared } from "./shared";
import { REST, STROKES, smooth } from "./time";

type Kind = "peony" | "willow" | "ring" | "palm" | "crackle";

interface Shell {
  from: THREE.Vector3;
  /** Story time of the burst. */
  at: number;
  radius: number;
  stars: number;
  kind: Kind;
  colour: THREE.Color;
  second: THREE.Color;
  life: number;
}

const GOLD = new THREE.Color(1.0, 0.56, 0.17);
const ROSE = new THREE.Color(1.0, 0.16, 0.26);
const ICE = new THREE.Color(0.34, 0.60, 1.0);
const PEARL = new THREE.Color(1.0, 0.86, 0.68);
const VIOLET = new THREE.Color(0.58, 0.28, 1.0);
const JADE = new THREE.Color(0.20, 0.95, 0.62);

const GRAVITY = 5.2;
const DRAG = 1.55;
const CLIMB = 1.5;

/** Where a burst stands in the sky: degrees to the right, degrees up, metres away. */
function sky(right: number, up: number, away: number): THREE.Vector3 {
  const a = (right * Math.PI) / 180;
  const b = (up * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(a) * away, 1.6 + Math.tan(b) * away, 2 - Math.cos(a) * away);
}

function programme(): Shell[] {
  const shells: Shell[] = [];
  const add = (right: number, up: number, away: number, at: number, radius: number, kind: Kind, colour: THREE.Color, second = colour, stars = 190) =>
    shells.push({
      from: sky(right, up, away), at, radius, kind, colour, second, stars,
      life: kind === "willow" ? 4.8 : kind === "palm" ? 3.8 : 3.3,
    });

  // The ones that were open when the clock stopped. Composed for the view from the bed.
  add(-9.5, 19.5, 330, REST - 0.95, 62, "peony", GOLD, PEARL, 300);
  add(10.5, 21.5, 390, REST - 0.72, 62, "peony", ICE, PEARL, 280);
  add(4.5, 11.5, 300, REST - 0.42, 28, "ring", ROSE, GOLD, 60);
  add(-2.0, 27.0, 420, REST - 1.35, 48, "crackle", PEARL, GOLD, 220);
  add(-30, 13, 300, REST - 1.5, 58, "willow", GOLD, GOLD, 150);
  add(31, 14, 320, REST - 0.6, 50, "peony", VIOLET, ICE, 240);
  add(-52, 21, 340, REST - 0.8, 58, "peony", ROSE, PEARL, 240);
  add(54, 23, 360, REST - 1.2, 62, "willow", PEARL, GOLD, 150);
  add(20, 7.5, 420, REST - 0.2, 24, "peony", JADE, PEARL, 140);
  add(-19, 7, 440, REST - 0.12, 22, "peony", GOLD, ROSE, 130);
  // Two that are still climbing.
  add(-14, 25, 360, REST + 0.55, 58, "peony", ROSE, GOLD, 240);
  add(16, 28, 380, REST + 0.9, 60, "palm", GOLD, PEARL, 90);

  // Then one volley for every stroke of midnight.
  const next = random(2027);
  const tones = [GOLD, ROSE, ICE, PEARL, VIOLET, JADE];
  // Midnight itself: one great golden flower in the middle of the dial, and its court.
  add(-1.5, 17.5, 340, 0.02, 84, "peony", GOLD, PEARL, 420);
  add(-13, 21, 330, 0.16, 58, "peony", ROSE, GOLD, 240);
  add(12, 22, 350, 0.24, 60, "peony", ICE, PEARL, 260);
  add(8.5, 11, 320, 0.42, 34, "ring", PEARL, ROSE, 60);
  STROKES.forEach((stroke, i) => {
    const big = i === 11;
    const count = big ? 9 : 6;
    for (let k = 0; k < count; k++) {
      const side = (k + i) % 2 ? 1 : -1;
      const tone = tones[(i * 2 + k) % tones.length];
      const kind = (["peony", "willow", "peony", "ring", "palm", "crackle"] as const)[(i + k * 2) % 6];
      // Four of every volley can be seen through the clock, the others from the balcony.
      const right = k < 4 ? side * (1.5 + next() * 13) : side * (20 + next() * 42);
      add(
        right, (k < 4 ? 12 : 10) + next() * 14, 290 + next() * 150, stroke + (i === 0 ? 0.55 : 0.02) + k * 0.23 * (0.6 + next() * 0.8),
        40 + next() * 34, kind, tone, tones[(i + k * 3 + 1) % tones.length], { palm: 80, willow: 130, ring: 72, peony: 180, crackle: 180 }[kind],
      );
    }
  });
  // The last salvo hangs in the air as time begins to slow.
  for (let k = 0; k < 16; k++) {
    const side = k % 2 ? 1 : -1;
    add(side * (2 + next() * (k % 4 === 3 ? 56 : 14)), 11 + next() * 15, 280 + next() * 170, 19.9 + k * 0.24, 44 + next() * 30,
      k % 3 === 0 ? "willow" : "peony", k % 4 === 3 ? tones[k % 6] : GOLD, PEARL, k % 3 === 0 ? 140 : 190);
  }
  return shells;
}

const VERTEX = /* glsl */ `
  attribute vec3 aFrom, aSpeed, aColour, aSecond;
  attribute vec4 aLife;   // begins at, lasts, trail in seconds, width in metres
  attribute vec4 aTraits; // random, is a rocket, drag, crackles
  uniform float uStory, uPixels;
  uniform vec2 uView;
  varying vec3 vColour;
  varying vec2 vAt;
  ${NOISE}
  vec3 where(float a) {
    float e = (1. - exp(-aTraits.z * a)) / aTraits.z;
    return aFrom + aSpeed * e - vec3(0., ${GRAVITY.toFixed(1)}, 0.) * (a - e) / aTraits.z;
  }
  void main() {
    float a = uStory - aLife.x, x = a / aLife.y;
    vAt = position.xy;
    if (x <= 0. || x >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    float fade = 1. - x;
    float bright = aTraits.y > .5 ? .8 * smoothstep(0., .08, x) * smoothstep(1., .92, x) : (exp(-a * 3.4) * 5.5 + pow(fade, 1.5) * 2.9);
    float wink = hash11(aTraits.x * 91.7 + floor(uStory * 22.));
    bright *= mix(1., wink * 2.2, aTraits.w * smoothstep(.25, .6, x));
    bright *= mix(1., .35 + 1.3 * wink, smoothstep(.55, 1., x) * .8);
    vec4 head = projectionMatrix * viewMatrix * vec4(where(a), 1.);
    vec4 tail = projectionMatrix * viewMatrix * vec4(where(max(a - aLife.z * (.35 + .65 * fade), 0.)), 1.);
    vec2 s = uView / uView.y;
    vec2 along = (head.xy / head.w - tail.xy / tail.w) * s;
    float len = length(along);
    along = len > 1e-5 ? along / len : vec2(0., 1.);
    vec2 side = vec2(-along.y, along.x);
    float wide = max(aLife.w * 1.7 * uPixels / head.w, uView.y / 620.) * 2. / uView.y;
    vec4 p = mix(tail, head, position.y);
    p.xy += (side * position.x * wide + along * (position.y - .5) * wide * .8) / s * p.w;
    gl_Position = p;
    vColour = mix(aColour, aSecond, smoothstep(.15, .55, x)) * bright * mix(1.4, 1., smoothstep(0., .2, a));
    vColour += vec3(1., .9, .75) * exp(-a * 9.) * 1.6 * (1. - aTraits.y);
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec3 vColour;
  varying vec2 vAt;
  void main() {
    float across = 1. - abs(vAt.x) * 2.;
    // Multisampling can look a little past the edge, where pow() has no answer.
    float along = pow(clamp(vAt.y, 0., 1.), 1.7);
    float tip = smoothstep(.90, 1., vAt.y);
    gl_FragColor = vec4(vColour * smoothstep(0., .7, across) * (along * .85 + tip * 1.5), 1.);
  }
`;

export class Fireworks {
  readonly object = new THREE.Group();
  private readonly shells = programme();

  constructor() {
    this.object.add(this.stars(), this.halos());
  }

  /** When each burst is heard, how loud, and from which side. */
  cues(): { at: number; size: number; pan: number; crackle: boolean }[] {
    return this.shells.map((s) => ({
      at: s.at, size: s.radius / 70, pan: Math.max(-1, Math.min(1, s.from.x / 260)), crackle: s.kind === "crackle" || s.kind === "willow",
    }));
  }

  /** The light the sky throws into the room at a moment in the story. */
  light(t: number, left: THREE.Color, right: THREE.Color): void {
    left.setRGB(0.025, 0.036, 0.08);
    right.setRGB(0.025, 0.036, 0.08);
    for (const s of this.shells) {
      const a = t - s.at;
      if (a <= 0 || a > s.life) continue;
      const power = (Math.exp(-a * 3.2) * 1.25 + 0.62 * (1 - a / s.life) ** 1.6) * smooth(0, 0.05, a) * (s.radius / 62) ** 1.5 * 0.52;
      const toRight = smooth(-60, 60, s.from.x);
      const colour = a < 0.3 ? s.colour : s.second;
      // Burning metal is never one pure colour; there is always some white heat in it.
      const share = (target: THREE.Color, k: number) => {
        target.r += (s.colour.r * 0.5 + colour.r * 0.2 + 0.24) * power * k;
        target.g += (s.colour.g * 0.5 + colour.g * 0.2 + 0.18) * power * k;
        target.b += (s.colour.b * 0.5 + colour.b * 0.2 + 0.13) * power * k;
      };
      share(left, 1 - toRight);
      share(right, toRight);
    }
    // Many bursts at once must not wash the room out.
    for (const c of [left, right]) {
      const peak = Math.max(c.r, c.g, c.b);
      if (peak > 1) c.multiplyScalar((1 + Math.log(peak) * 0.55) / peak);
    }
  }

  private stars(): THREE.Mesh {
    const next = random(31);
    const rows: number[][] = [];
    for (const s of this.shells) {
      const v = s.radius * DRAG;
      const spin = new THREE.Euler(next() * 6, next() * 6, next() * 6);
      for (let i = 0; i < s.stars; i++) {
        // Evenly spread directions, then roughened a little.
        const y = 1 - (2 * (i + 0.5)) / s.stars;
        const phi = i * 2.399963;
        const flat = Math.sqrt(1 - y * y);
        const d = new THREE.Vector3(Math.cos(phi) * flat, y, Math.sin(phi) * flat);
        let speed = 1;
        let width = 0.75;
        let trail = 0.34;
        if (s.kind === "ring") {
          // A hoop of single stars, with a small flower in the middle.
          if (i % 3) {
            const a = (i / s.stars) * Math.PI * 2;
            d.set(Math.cos(a), 0, Math.sin(a));
            d.applyEuler(new THREE.Euler(1.05, 0, spin.z * 0.12));
          } else speed = 0.34;
          trail = i % 3 ? 0.16 : 0.24;
          width = 1.05;
        } else if (s.kind === "palm") {
          d.y = Math.abs(d.y) * 0.75 + 0.1;
          d.normalize();
          speed = 0.75 + next() * 0.45;
          width = 1.7;
          trail = 0.8;
        } else if (s.kind === "willow") {
          speed = 0.55 + next() * 0.5;
          trail = 1.15;
          width = 0.62;
        } else {
          d.applyEuler(spin);
          const inner = i % 4 === 0;
          speed = inner ? 0.45 : 0.90 + next() * 0.16;
        }
        const swap = (s.kind === "peony" && i % 4 === 0) || (s.kind === "ring" && i % 3 === 0);
        const a = swap ? s.second : s.colour;
        const b = swap ? s.colour : s.second;
        rows.push([
          ...s.from.toArray(), d.x * v * speed, d.y * v * speed, d.z * v * speed, a.r, a.g, a.b, b.r, b.g, b.b,
          s.at, s.life * (0.8 + next() * 0.2), trail, width * (s.radius / 60), next(), 0, DRAG, s.kind === "crackle" ? 1 : 0,
        ]);
      }
      // The rocket that carried it up.
      const drag = 0.9;
      const e = (1 - Math.exp(-drag * CLIMB)) / drag;
      const rise = 120;
      const speed = (rise + (GRAVITY * (CLIMB - e)) / drag) / e;
      rows.push([
        s.from.x, s.from.y - rise, s.from.z, 0, speed, 0, 1, 0.62, 0.3, 1, 0.5, 0.2, s.at - CLIMB, CLIMB, 0.55, 0.85, next(), 1, drag, 0,
      ]);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const data = new THREE.InstancedInterleavedBuffer(new Float32Array(rows.flat()), 20);
    let offset = 0;
    for (const [name, size] of [["aFrom", 3], ["aSpeed", 3], ["aColour", 3], ["aSecond", 3], ["aLife", 4], ["aTraits", 4]] as const) {
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(data, size, offset));
      offset += size;
    }
    geometry.instanceCount = rows.length;
    const mesh = new THREE.Mesh(geometry, additive(VERTEX, FRAGMENT));
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    return mesh;
  }

  /** A soft breath of coloured smoke around each burst. */
  private halos(): THREE.Mesh {
    const rows = this.shells.flatMap((s) => [...s.from.toArray(), s.radius * 1.9, s.colour.r, s.colour.g, s.colour.b, s.at]);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const data = new THREE.InstancedInterleavedBuffer(new Float32Array(rows), 8);
    geometry.setAttribute("aSpot", new THREE.InterleavedBufferAttribute(data, 4, 0));
    geometry.setAttribute("aTone", new THREE.InterleavedBufferAttribute(data, 4, 4));
    geometry.instanceCount = this.shells.length;
    const mesh = new THREE.Mesh(geometry, additive(
      /* glsl */ `
        attribute vec4 aSpot, aTone;
        uniform float uStory;
        varying vec3 vTone; varying vec2 vAt;
        void main() {
          float a = uStory - aTone.w;
          vAt = position.xy;
          if (a <= 0. || a > 4.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          float size = aSpot.w * (1. - exp(-a * 2.4)) + 4.;
          vec4 p = viewMatrix * vec4(aSpot.xyz - vec3(0., a * 2.5, 0.), 1.);
          p.xy += position.xy * size;
          gl_Position = projectionMatrix * p;
          vTone = aTone.rgb * (exp(-a * 5.) * .55 + .075 * exp(-a * .7));
        }`,
      /* glsl */ `
        varying vec3 vTone; varying vec2 vAt;
        void main() { float d = max(1. - dot(vAt, vAt), 0.); gl_FragColor = vec4(vTone * d * d * d, 1.); }`,
    ));
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }
}

export function additive(vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms: { ...shared, ...uniforms },
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    side: THREE.DoubleSide,
  });
}
