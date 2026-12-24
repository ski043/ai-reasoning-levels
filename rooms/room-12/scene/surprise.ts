// What happens when the red button is pressed: she comes to see who called.
import * as THREE from "three";
import type { Sound } from "./audio";
import { createNeighbour, EYE } from "./neighbour";
import { viewportHeight } from "./ocean";
import { U } from "./shared";
import { seeded } from "./textures";

export const DURATION = 47;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** 0 before a, 1 after b, smooth in between. */
const ramp = (a: number, b: number, t: number) => {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};

/** Where her eye rests when she looks in: just behind the glass. */
const EYE_AT = new THREE.Vector3(0.02, 1.9, -5.55);
const VISIT = new THREE.Vector3(EYE_AT.x - EYE.x, EYE_AT.y - EYE.y, EYE_AT.z - EYE.z);

const LEAVING: [number, number, number, number, number][] = [
  // time, x, y, z, turn
  [35.5, VISIT.x, VISIT.y, VISIT.z, 0],
  [37.5, -2.2, 1.0, -13.5, 0.12],
  [39.5, -0.5, 1.8, -23, 0.5],
  [41.5, 4, 3.4, -36, 1.0],
  [45, 11, 7.5, -64, 1.3],
];

function curve(t: number, keys: typeof LEAVING, k: 1 | 2 | 3 | 4) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const p0 = keys[Math.max(i - 1, 0)][k];
  const p1 = keys[i][k];
  const p2 = keys[i + 1][k];
  const p3 = keys[Math.min(i + 2, keys.length - 1)][k];
  const s = clamp01((t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]));
  const m1 = i === 0 ? 0 : (p2 - p0) / 2;
  const m2 = (p3 - p1) / 2;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p1 + (s3 - 2 * s2 + s) * m1 + (-2 * s3 + 3 * s2) * p2 + (s3 - s2) * m2;
}

/** The glowing cloud her tail throws against the window. */
function burst() {
  const count = 900;
  const rnd = seeded(2024);
  const position = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd());
    position.set([Math.cos(a) * r * 2.6, 1.9 + Math.sin(a) * r * 2.0, -3.66 - rnd() * 0.5], i * 3);
    seed[i] = rnd();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const uniforms = { uAge: { value: -1 }, uHeight: viewportHeight };
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        attribute float seed;
        uniform float uAge;
        uniform float uHeight;
        varying vec3 vColor;
        void main() {
          float t = max(uAge - seed * 1.3, 0.0);
          // rushes at the window from the deep, slows, then slides down the glass
          float arrive = 1.0 - exp(-t * 2.4);
          vec3 p = position;
          p.z = mix(-20.0 - seed * 8.0, position.z, arrive);
          p.xy = mix(vec2(1.0, 0.0), position.xy, 0.25 + 0.75 * arrive);
          p.y -= max(t - 1.2, 0.0) * (0.05 + seed * 0.16);
          p.x += sin(t * 2.0 + seed * 40.0) * 0.06;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min((0.022 + seed * seed * 0.05) * uHeight / -mv.z, 34.0);
          float fade = smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(2.5, 6.0, uAge + seed * 1.5));
          vColor = mix(vec3(0.1, 1.0, 0.85), vec3(0.2, 0.45, 1.0), step(0.55, seed)) * fade * (0.6 + seed);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float a = smoothstep(1.0, 0.0, length(gl_PointCoord - 0.5) * 2.0);
          gl_FragColor = vec4(vColor * a * a, 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  points.frustumCulled = false;
  points.visible = false;
  return { points, uniforms };
}

export type SurpriseHooks = {
  caption: (text: string | null) => void;
  canWave: (value: boolean) => void;
  done: () => void;
};

export function createSurprise(sound: Sound, hooks: SurpriseHooks) {
  const neighbour = createNeighbour();
  const cloud = burst();
  const group = new THREE.Group();
  group.add(neighbour.group, cloud.points);
  neighbour.group.visible = false;

  let t = -1;
  let previous = -1;
  let waveStarted = -10;
  let caption: string | null = null;
  let waving = false;
  const look = new THREE.Vector3();

  const say = (text: string | null) => {
    if (text !== caption) hooks.caption((caption = text));
  };
  const allowWave = (value: boolean) => {
    if (value !== waving) hooks.canWave((waving = value));
  };
  /** True during the one frame in which the clock passes `at`. */
  const passed = (at: number) => previous < at && t >= at;

  const output = {
    /** Lamp level the sequence asks for, or null to leave the switch alone. */
    lamps: null as number | null,
    shake: 0,
    frost: 0,
    darkness: 0,
  };

  function reset() {
    t = previous = -1;
    neighbour.group.visible = false;
    cloud.points.visible = false;
    U.flee.value = 0;
    U.ping.value = -100;
    U.starPulse.value = 0;
    output.lamps = null;
    output.shake = output.frost = output.darkness = 0;
    sound.hush = 0;
    sound.rumble(0);
    say(null);
    allowWave(false);
  }

  function update(dt: number, viewer: THREE.Vector3) {
    if (t < 0) return output;
    previous = t;
    t += dt;
    const state = neighbour.state;

    U.ping.value = t < 4.5 ? t * 10.5 : -100;
    U.flee.value = ramp(0.8, 3.6, t) * (1 - ramp(42, 46.5, t));
    U.glow.value *= 1 - 0.75 * U.flee.value;
    sound.hush = U.flee.value;

    // lamps stutter, die, and come back
    if (t < 2.4 || t >= 44) output.lamps = null;
    else if (t < 4.1) output.lamps = Math.sin(t * 43) + Math.sin(t * 17) > 0.2 ? 0.15 : 0.9 - (t - 2.4) * 0.4;
    else output.lamps = 0;
    output.darkness = ramp(2.4, 4.5, t) * (1 - ramp(43, 46, t));

    const rumble = ramp(2.5, 4, t) * (1 - ramp(9.6, 10.6, t)) * 0.55 + ramp(11.2, 12.5, t) * (1 - ramp(16, 18, t)) + ramp(35.5, 37, t) * (1 - ramp(41, 44, t)) * 0.5;
    sound.rumble(rumble);
    output.shake = rumble;
    output.frost = ramp(12.5, 17.5, t) * 0.72 * (1 - ramp(38, 45, t));

    if (passed(0.9)) say("Your call goes out into the dark.");
    if (passed(3.0)) {
      sound.creak(0.2);
      say("The fish are leaving.");
    }
    if (passed(5.6)) {
      sound.sing([[40, 43, 2.4], [43, 36, 2.6]], 0.14);
      say("Something large is passing, a long way off.");
    }
    if (passed(9.8)) say(null);
    if (passed(10.4) || passed(16.6) || passed(17.7) || passed(22.9)) sound.heartbeat();
    if (passed(11.3)) {
      sound.surge();
      say("Below the window.");
    }
    if (passed(13.4) || passed(15.9)) sound.glassStrain();
    if (passed(16.2)) say(null);
    if (passed(18.7)) sound.eyeOpens();
    if (passed(23.1)) say("She has found you.");
    if (passed(24.6)) {
      sound.sing([[48, 55, 1.6], [55, 60, 1.3], [62, 57, 2.0], [50, 53, 1.4], [65, 58, 2.6]], 0.32);
      say("It is polite to wave.");
    }
    if (passed(33.6)) {
      sound.sing([[57, 52, 1.6], [52, 45, 2.4]], 0.24);
      say("Goodnight, she says.");
    }
    if (passed(36)) sound.surge();
    if (passed(39.2)) {
      sound.surge();
      sound.bubbles();
    }
    if (passed(41)) say(null);
    if (passed(44.2)) sound.moan(0.07);
    allowWave(t > 23.3 && t < 34);

    cloud.points.visible = t > 39;
    cloud.uniforms.uAge.value = t - 39.2;

    // ---- where she is
    const g = neighbour.group;
    g.visible = (t > 4.4 && t < 9.9) || (t > 11 && t < 45);
    g.rotation.set(0, 0, 0);
    if (t < 10) {
      // a long way off, crossing from left to right
      g.position.set(-30 + (t - 4.4) * 10.5, 4.2 - (t - 4.4) * 0.25, -39);
      state.presence = ramp(4.4, 5.8, t) * (1 - ramp(8.8, 9.9, t));
      state.swim = 0.7;
      state.open = 0;
    } else if (t < 35.5) {
      // rising out of the trench, then holding still at the glass
      const rise = clamp01((t - 11.3) / 5.6);
      const eased = 1 - Math.pow(1 - rise, 2.4);
      const breathe = Math.sin(t * 0.9) * 0.035 * ramp(16, 19, t);
      g.position.set(VISIT.x + (1 - eased) * 1.6, VISIT.y - (1 - eased) * 14 + breathe, VISIT.z + Math.sin(t * 0.43) * 0.04);
      g.rotation.z = (1 - eased) * 0.09;
      state.presence = 1;
      state.swim = 0.55 * (1 - eased) + 0.06;
    } else {
      g.position.set(curve(t, LEAVING, 1), curve(t, LEAVING, 2), curve(t, LEAVING, 3));
      g.rotation.y = curve(t, LEAVING, 4);
      state.swim = 0.06 + ramp(35.5, 38, t) * 0.94;
      state.presence = 1 - ramp(42.5, 45, t);
    }

    // ---- her eye
    let open = 0;
    open += ramp(18.8, 19.5, t) * 0.34 + ramp(20.0, 21.6, t) * 0.66;
    open *= 1 - 0.97 * ramp(30.6, 31.5, t) * (1 - ramp(32.0, 33.0, t)); // a slow blink of her own
    open *= 1 - 0.45 * ramp(34, 35.4, t);
    open *= 1 - ramp(36.2, 38, t);
    const sinceWave = t - waveStarted;
    open *= 1 - 0.97 * ramp(0.15, 0.75, sinceWave) * (1 - ramp(1.35, 2.3, sinceWave));
    state.open = t > 18.8 && t < 38 ? open : 0;
    state.wave = ramp(0, 0.3, sinceWave) * (1 - ramp(2.6, 3.2, sinceWave));

    // the pupil narrows as it meets the light, widens in the dark and when it finds you
    const found = ramp(23.0, 24.2, t);
    state.pupil = THREE.MathUtils.lerp(0.33 - ramp(19, 22, t) * 0.19, 0.25, found) - U.lamp.value * 0.11;
    state.song = Math.max(
      ramp(24.6, 25.6, t) * (1 - ramp(32.5, 34, t)),
      ramp(33.6, 34.4, t) * (1 - ramp(36.5, 38, t)) * 0.7,
      ramp(0, 0.4, sinceWave) * (1 - ramp(1, 2.6, sinceWave)),
    );
    U.starPulse.value = state.song;

    if (t < 21.3) look.set(0, 1.9, 0);
    else if (t < 22.2) look.set(-2.8, 1.5, -1.6);
    else if (t < 23.0) look.set(2.8, 2.1, -1.4);
    else look.copy(viewer);
    // tiny restless movements, as real eyes make
    look.x += Math.sin(Math.floor(t * 2.3) * 12.9) * 0.05;
    look.y += Math.sin(Math.floor(t * 2.3) * 7.1) * 0.035;
    neighbour.update(dt, look);

    if (t >= DURATION) {
      reset();
      hooks.done();
    }
    return output;
  }

  return {
    group,
    output,
    update,
    get active() {
      return t >= 0;
    },
    get time() {
      return t;
    },
    start() {
      if (t >= 0) return false;
      t = previous = 0;
      waveStarted = -10;
      return true;
    },
    wave() {
      if (!waving || t - waveStarted < 2.4) return false;
      waveStarted = t;
      sound.chirp();
      say("She blinks, slowly. That means hello.");
      return true;
    },
    reset,
  };
}
