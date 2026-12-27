// The liquid of the snow globe. A real fluid solver would be wasted on snow that is only ever
// seen as flakes, so the flow is composed from exact divergence-free pieces: a tiling block of
// turbulence (a sum of curl waves), a few wandering vortices, vortex rings that rise from the
// ground like mushroom clouds, and the spin of the whole globe.
import * as THREE from "three";
import { GLOBE } from "./layout";
import { approach, seededRandom } from "./fxShared";

const FIELD_SIZE = 32;
const VORTEX_COUNT = 6;
const RING_COUNT = 5;

/** A tiling 3D block of divergence-free turbulence with an average speed of 1. */
function createTurbulenceTexture(): THREE.Data3DTexture {
  const random = seededRandom(1931);
  const waves: { k: THREE.Vector3; direction: THREE.Vector3; phase: number }[] = [];
  while (waves.length < 30) {
    const k = new THREE.Vector3(...[0, 0, 0].map(() => Math.round(random() * 8 - 4)));
    const length = k.length();
    if (length < 1 || length > 4.2) continue;
    // A wave that moves sideways to its own direction never compresses the liquid.
    const direction = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).cross(k).normalize();
    direction.multiplyScalar(Math.pow(length, -11 / 6)); // Kolmogorov's law: small eddies are weak
    waves.push({ k, direction, phase: random() * Math.PI * 2 });
  }

  const n = FIELD_SIZE;
  const field = new Float32Array(n * n * n * 3);
  let energy = 0;
  for (let z = 0, i = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++, i += 3) {
        for (const { k, direction, phase } of waves) {
          const c = Math.cos(((k.x * x + k.y * y + k.z * z) / n) * Math.PI * 2 + phase);
          field[i] += direction.x * c;
          field[i + 1] += direction.y * c;
          field[i + 2] += direction.z * c;
        }
        energy += field[i] ** 2 + field[i + 1] ** 2 + field[i + 2] ** 2;
      }

  const scale = 1 / Math.sqrt(energy / (n * n * n));
  const texels = new Uint16Array(n * n * n * 4);
  for (let i = 0, j = 0; j < texels.length; i += 3, j += 4)
    for (let c = 0; c < 3; c++) texels[j + c] = THREE.DataUtils.toHalfFloat(field[i + c] * scale);

  const texture = new THREE.Data3DTexture(texels, n, n, n);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.HalfFloatType;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export const FLOW_GLSL = /* glsl */ `
uniform mediump sampler3D uTurbulence;
uniform vec3 uEddyDrift[3];     // each size of eddy drifts through the globe on its own
uniform vec4 uEddySpeed;        // large, medium, small eddies when stirred; w: slow convection at rest
uniform vec3 uSpin;             // rotation of the whole liquid, rad/s
uniform vec4 uVortexCentre[${VORTEX_COUNT}]; // w: 1 / (2 core radius^2)
uniform vec3 uVortexSpin[${VORTEX_COUNT}];
uniform vec4 uRingCentre[${RING_COUNT}];     // w: 1 / (2 radius^2)
uniform float uRingJet[${RING_COUNT}];       // speed of the jet through the ring

const vec3 GLOBE_CENTRE = vec3(${GLOBE.x.toFixed(1)}, ${GLOBE.y.toFixed(1)}, ${GLOBE.z.toFixed(1)});
const float GLOBE_RADIUS = ${GLOBE.radius.toFixed(1)};
const float GROUND_Y = ${GLOBE.groundY.toFixed(1)};

/** Velocity of the liquid at a point of the globe, in m/s. */
vec3 liquidVelocity(vec3 p) {
  vec3 q = p - GLOBE_CENTRE;
  vec3 large = texture(uTurbulence, p / 58.0 + uEddyDrift[0]).xyz;
  vec3 medium = texture(uTurbulence, p / 23.0 + uEddyDrift[1]).xyz;
  vec3 small = texture(uTurbulence, p / 9.0 + uEddyDrift[2]).xyz;
  vec3 u = large * (uEddySpeed.x + uEddySpeed.w) + medium * (uEddySpeed.y + 0.5 * uEddySpeed.w) + small * uEddySpeed.z;

  float fromAxis = length(q.xz) / GLOBE_RADIUS;
  u += cross(uSpin, q) * (1.0 - 0.75 * fromAxis * fromAxis);
  for (int i = 0; i < ${VORTEX_COUNT}; i++) {
    vec3 d = p - uVortexCentre[i].xyz;
    u += cross(uVortexSpin[i], d) * exp(-dot(d, d) * uVortexCentre[i].w);
  }

  for (int i = 0; i < ${RING_COUNT}; i++) {
    vec3 d = p - uRingCentre[i].xyz;
    float across = dot(d.xz, d.xz) * uRingCentre[i].w, up = d.y * uRingCentre[i].w;
    float jet = uRingJet[i] * exp(-across - d.y * up);
    u += vec3(d.x * up * jet, (1.0 - across) * jet, d.z * up * jet);
  }

  // Nothing flows through the glass or the ground; the liquid slides along them.
  float r = length(q);
  vec3 outward = q / max(r, 0.001);
  u -= outward * max(dot(u, outward), 0.0) * smoothstep(GLOBE_RADIUS - 5.0, GLOBE_RADIUS - 0.5, r);
  u.y = max(u.y, u.y * smoothstep(0.0, 2.5, p.y - GROUND_Y));
  return u;
}
`;

/** Speed that eddies of one size lose per second: a part for friction, a part for turbulence breaking up. */
interface EddySize {
  speed: number;
  friction: number;
  breakUp: number;
  drift: THREE.Vector3;
}

/** Keeps the state of the liquid and the uniforms of FLOW_GLSL. */
export class LiquidFlow {
  /** 0..1, how violently the liquid moves now. */
  energy = 0;
  private readonly spin = new THREE.Vector3();
  private readonly level = [0, 0, 0];
  private phase = 0;
  private ringAge = 100;
  // Small eddies die first, the large slow ones carry the snow for a long time, as in a real globe.
  private readonly eddies: EddySize[] = [
    { speed: 8.5, friction: 0.05, breakUp: 0.1, drift: new THREE.Vector3(0.011, 0.004, 0.007) },
    { speed: 5.5, friction: 0.1, breakUp: 0.25, drift: new THREE.Vector3(-0.031, 0.013, 0.022) },
    { speed: 2.4, friction: 0.3, breakUp: 0.8, drift: new THREE.Vector3(0.07, -0.05, 0.06) },
  ];

  readonly uniforms = {
    uTurbulence: { value: createTurbulenceTexture() },
    uEddyDrift: { value: this.eddies.map(() => new THREE.Vector3()) },
    uEddySpeed: { value: new THREE.Vector4(0, 0, 0, 0.22) },
    uSpin: { value: this.spin },
    uVortexCentre: { value: Array.from({ length: VORTEX_COUNT }, () => new THREE.Vector4()) },
    uVortexSpin: { value: Array.from({ length: VORTEX_COUNT }, () => new THREE.Vector3()) },
    uRingCentre: { value: Array.from({ length: RING_COUNT }, () => new THREE.Vector4(0, -100, 0, 1)) },
    uRingJet: { value: new Float32Array(RING_COUNT) },
  };

  /** @param stir 0..1 energy that comes in now  @param spin rad/s that the globe gives to the liquid */
  update(dt: number, stir: number, spin: number) {
    if (stir > 0.4 && this.level[0] < 0.4 && this.ringAge > 3) this.ringAge = 0;
    this.ringAge += dt;
    this.eddies.forEach((eddy, i) => {
      const level = this.level[i];
      this.level[i] = stir > level
        ? approach(level, stir, 7, dt)
        : Math.max(0, level - level * (eddy.friction + eddy.breakUp * level) * dt);
      this.uniforms.uEddyDrift.value[i].addScaledVector(eddy.drift, dt * (0.8 + 2.2 * this.level[i]));
    });
    const [large, medium, small] = this.level;
    this.energy = Math.max(large * 0.8, medium);
    this.uniforms.uEddySpeed.value.set(large * this.eddies[0].speed, medium * this.eddies[1].speed, small * this.eddies[2].speed, 0.22);

    const ownSpin = 0.16 * large;
    this.spin.y = approach(this.spin.y, spin + ownSpin, Math.abs(spin) + ownSpin > Math.abs(this.spin.y) ? 3 : 0.35, dt);
    this.spin.x = 0.12 * this.spin.y * Math.sin(this.phase * 0.7);
    this.spin.z = 0.12 * this.spin.y * Math.cos(this.phase * 0.9);
    this.phase += dt * (0.05 + large * 0.55);
    this.placeVortices(large);
    this.placeRings();
  }

  dispose() {
    this.uniforms.uTurbulence.value.dispose();
  }

  /** The vortices circle around the hotel, two of them where the guest looks. */
  private placeVortices(strength: number) {
    for (let i = 0; i < VORTEX_COUNT; i++) {
      const direction = i % 2 ? -1 : 1;
      const angle = -Math.PI / 2 + (i - 0.5) * 1.05 * direction + this.phase * (0.35 + 0.07 * i) * direction;
      const orbit = 13 + 3.1 * ((i * 2) % 5);
      const core = 5 + 1.1 * ((i * 3) % 6);
      this.uniforms.uVortexCentre.value[i].set(
        GLOBE.x + orbit * Math.cos(angle),
        2 + 7 * Math.sin(i * 2.4 + this.phase * 0.6),
        GLOBE.z + orbit * Math.sin(angle),
        1 / (2 * core * core),
      );
      const peakSpeed = 11 * strength;
      this.uniforms.uVortexSpin.value[i]
        .set(Math.sin(i * 1.7 + this.phase * 0.5), 1.1, Math.cos(i * 2.9 - this.phase * 0.4))
        .normalize()
        .multiplyScalar((direction * peakSpeed) / (0.607 * core));
    }
  }

  /** A hit throws up one plume after the other, first in front of the guest. They rise, widen and fade. */
  private placeRings() {
    for (let i = 0; i < RING_COUNT; i++) {
      const age = this.ringAge - i * 0.22;
      const angle = -Math.PI / 2 + [0.5, -0.62, 0.02, 1.5, -1.6][i];
      const orbit = [12, 15, 24, 19, 21][i];
      const radius = 3.2 + 0.4 * i + 1.1 * Math.max(age, 0);
      this.uniforms.uRingCentre.value[i].set(
        GLOBE.x + orbit * Math.cos(angle),
        GLOBE.groundY + 1.5 + 4.2 * Math.max(age, 0) ** 0.8,
        GLOBE.z + orbit * Math.sin(angle),
        1 / (2 * radius * radius),
      );
      this.uniforms.uRingJet.value[i] = age > 0 && age < 8 ? 17 * Math.min(1, age * 6) * Math.exp(-age * 0.55) : 0;
    }
  }
}
