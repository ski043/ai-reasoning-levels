/**
 * Fireworks whose every spark is a pure function of world time. Stop the time
 * and they hang in the night as sculptures; start it and they carry on.
 */
import * as THREE from "three";
import { sky } from "../exterior/shared";
import { mulberry32, pick, range } from "../util/random";

export type BurstKind = "peony" | "chrysanthemum" | "willow" | "ring" | "crackle" | "heart" | "text";

const KINDS: Record<BurstKind, number> = {
  peony: 0,
  chrysanthemum: 1,
  willow: 2,
  ring: 3,
  crackle: 4,
  heart: 5,
  text: 6,
};

const PALETTE = [
  [1.0, 0.66, 0.18],
  [1.0, 0.16, 0.2],
  [0.2, 1.0, 0.55],
  [0.25, 0.5, 1.0],
  [0.78, 0.32, 1.0],
  [0.82, 0.9, 1.0],
  [1.0, 0.36, 0.62],
  [0.3, 0.95, 1.0],
].map(([r, g, b]) => new THREE.Color().setRGB(r, g, b));

const STARS = 190;
const TRAIL = 8;
const ROCKET = 48;

function sharedGeometry(directions: (i: number, rand: () => number) => [number, number, number], stars: number, seed: number) {
  const rand = mulberry32(seed);
  const count = stars * TRAIL + ROCKET;
  const dir = new Float32Array(count * 3);
  const data = new Float32Array(count * 4);
  let p = 0;
  for (let i = 0; i < stars; i++) {
    const d = directions(i, rand);
    const speed = rand();
    const tint = rand();
    for (let j = 0; j < TRAIL; j++, p++) {
      dir.set(d, p * 3);
      data.set([speed, j, tint, 0], p * 4);
    }
  }
  for (let i = 0; i < ROCKET; i++, p++) {
    dir.set([rand() - 0.5, rand() - 0.5, rand() - 0.5], p * 3);
    data.set([rand(), i / ROCKET, rand(), 1], p * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
  g.setAttribute("aData", new THREE.BufferAttribute(data, 4));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2000);
  return g;
}

const VERTEX = /* glsl */ `
  attribute vec3 aDir;
  attribute vec4 aData; // speed, trail index, tint, rocket flag
  uniform float uTime, uStart, uRise, uLife, uSize, uKind, uScale, uSpin;
  uniform vec3 uOrigin, uLaunch, uColorA, uColorB;
  varying vec3 vColor;

  float hash(float n) { return fract(sin(n) * 43758.5453); }

  void main() {
    float t = uTime - uStart;
    vec3 p = uOrigin;
    float bright = 0.0;
    float size = 0.0;
    vec3 color = uColorA;

    if (aData.w > 0.5) {
      // the rocket and its fizzing tail
      float lag = aData.y * 0.34;
      float tt = t - lag;
      if (tt > 0.0 && tt < uRise) {
        float f = tt / uRise;
        float e = 1.0 - (1.0 - f) * (1.0 - f);
        p = mix(uLaunch, uOrigin, e);
        p += aDir * (0.15 + lag * 2.2);
        p.x += sin(tt * 17.0 + uStart) * 0.12 * f;
        bright = (1.0 - aData.y) * (0.55 + 0.45 * hash(aData.x * 91.0 + floor(uTime * 30.0)));
        size = 0.34 * (1.0 - aData.y * 0.7);
        color = vec3(1.0, 0.72, 0.36);
      }
    } else {
      float kind = uKind;
      float tau = t - uRise;
      float gap = kind == 2.0 ? 0.085 : kind == 1.0 ? 0.04 : kind == 6.0 ? 0.012 : 0.022;
      float tj = tau - aData.y * gap;
      if (tj > 0.0 && tau < uLife * 1.15) {
        float k = kind == 2.0 ? 1.35 : kind == 6.0 ? 3.4 : 2.1;
        float reach = 1.0 - exp(-k * tj);
        float speed = uSize * (kind == 6.0 || kind == 5.0 || kind == 3.0 ? 1.0 : 0.72 + aData.x * 0.36);
        vec3 d = aDir;
        if (kind == 3.0 || kind == 5.0) {
          float c = cos(uSpin), s = sin(uSpin);
          d = vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
        }
        p += d * speed * reach;
        float g = kind == 2.0 ? 4.6 : kind == 6.0 ? 0.55 : 2.2;
        p.y -= g / k * (tj - reach / k);

        float age = tj / (uLife * (0.78 + aData.x * 0.3));
        float fade = 1.0 - smoothstep(0.5, 1.0, age);
        float tail = pow(1.0 - aData.y / float(${TRAIL}), 1.7);
        bright = fade * tail;
        if ((kind == 4.0 || kind == 2.0) && age > 0.42) {
          bright *= step(0.55, hash(aData.z * 517.0 + floor(uTime * 26.0) + aData.y)) * 2.2;
        }
        if (kind == 4.0 && aData.y > 2.5) bright = 0.0;
        // the lettering has to read against a sky that is busy and bright
        if (kind == 6.0) bright = 1.5 * fade * (aData.y < 2.5 ? tail : 0.0) * (0.75 + 0.25 * hash(aData.z * 71.0 + floor(uTime * 14.0)));
        color = aData.z > 0.62 ? uColorB : uColorA;
        // white-hot at the instant of the break
        color = mix(vec3(1.0, 0.95, 0.85), color, smoothstep(0.02, 0.22, tau));
        if (kind == 2.0) color = mix(color, vec3(1.0, 0.45, 0.1), smoothstep(0.1, 0.7, age));
        size = (kind == 6.0 ? 0.9 : 0.62) * (1.0 - aData.y / float(${TRAIL}) * 0.55);
        // the flash at the heart of a fresh burst
        bright *= 1.0 + 2.5 * exp(-tau * 9.0);
      }
    }

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float px = size * uScale / -mv.z;
    float haze = exp(-pow(-mv.z * 0.0016, 1.5));
    vColor = color * bright * 2.3 * min(1.0, px / 1.7 + 0.1) * haze;
    gl_PointSize = bright > 0.001 ? clamp(px, 1.6, 26.0) : 0.0;
    gl_Position = bright > 0.001 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
  }`;

const FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.24, 0.02, d);
    float soft = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vColor * (core + soft * soft * 0.55), 1.0);
  }`;

interface Slot {
  points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  start: number;
  rise: number;
  life: number;
  size: number;
  color: THREE.Color;
  launched: boolean;
  burst: boolean;
  kind: BurstKind;
}

export interface LaunchOptions {
  kind: BurstKind;
  at: THREE.Vector3;
  from: THREE.Vector3;
  /** World time the rocket leaves the ground. */
  start: number;
  size?: number;
  color?: THREE.Color;
  second?: THREE.Color;
  rise?: number;
  life?: number;
  silent?: boolean;
}

export interface FireworkSounds {
  launch(from: THREE.Vector3): void;
  burst(at: THREE.Vector3, kind: BurstKind, size: number): void;
}

export class Fireworks {
  private slots: Slot[] = [];
  private stars: THREE.BufferGeometry;
  private textGeometry: THREE.BufferGeometry;
  private rand = mulberry32(2027);
  private next = 0;
  private lastTime = 0;
  private nextAmbient = 1;
  private sites: THREE.Vector3[];
  private midnightAt = -1;
  private queue: { time: number; run: () => void }[] = [];
  /** Sum of light thrown by what is bursting now. */
  readonly light = new THREE.Color();
  sounds: FireworkSounds | null = null;

  constructor(scene: THREE.Scene, sites: THREE.Vector3[], year: number) {
    this.sites = sites;
    this.stars = sharedGeometry(
      (i, rand) => {
        // an even spread over the sphere, with a little scatter
        const y = 1 - ((i + 0.5) / STARS) * 2;
        const r = Math.sqrt(1 - y * y);
        const a = i * 2.399963 + rand() * 0.25;
        return [Math.cos(a) * r, y + (rand() - 0.5) * 0.05, Math.sin(a) * r];
      },
      STARS,
      5,
    );
    this.textGeometry = textGeometry(String(year));
    const ring = sharedGeometry(
      (i) => {
        const a = (i / STARS) * Math.PI * 2;
        return i % 4 === 0
          ? [Math.cos(a * 4) * 0.34, Math.sin(a * 4) * 0.34, 0]
          : [Math.cos(a), Math.sin(a) * 0.88, Math.sin(a) * 0.28];
      },
      STARS,
      6,
    );
    const heart = sharedGeometry(
      (i) => {
        const a = (i / STARS) * Math.PI * 2;
        const x = 16 * Math.pow(Math.sin(a), 3);
        const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
        return [x / 16, y / 16 + 0.1, 0];
      },
      STARS,
      7,
    );
    this.kindGeometry = { ring, heart, text: this.textGeometry };

    for (let i = 0; i < 34; i++) {
      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: sky.time,
          uScale: sky.scale,
          uStart: { value: -100 },
          uRise: { value: 1 },
          uLife: { value: 2 },
          uSize: { value: 10 },
          uKind: { value: 0 },
          uSpin: { value: 0 },
          uOrigin: { value: new THREE.Vector3() },
          uLaunch: { value: new THREE.Vector3() },
          uColorA: { value: new THREE.Color() },
          uColorB: { value: new THREE.Color() },
        },
      });
      const points = new THREE.Points(this.stars, material);
      points.frustumCulled = false;
      points.visible = false;
      points.renderOrder = 4;
      scene.add(points);
      this.slots.push({
        points,
        start: -100,
        rise: 1,
        life: 2,
        size: 10,
        color: new THREE.Color(),
        launched: true,
        burst: true,
        kind: "peony",
      });
    }
  }

  private kindGeometry: Partial<Record<BurstKind, THREE.BufferGeometry>>;

  private freeSlot(start: number): Slot {
    // prefer one that has finished; otherwise the oldest
    let best = this.slots[0];
    let bestEnd = Infinity;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[(this.next + i) % this.slots.length];
      const end = s.start + s.rise + s.life * 1.2;
      if (end < start) {
        this.next = (this.next + i + 1) % this.slots.length;
        return s;
      }
      if (end < bestEnd) {
        bestEnd = end;
        best = s;
      }
    }
    return best;
  }

  launch(o: LaunchOptions) {
    const slot = this.freeSlot(o.start);
    const rand = this.rand;
    const color = o.color ?? pick(rand, PALETTE);
    const second = o.second ?? (rand() < 0.45 ? pick(rand, PALETTE) : color);
    const kind = o.kind;
    slot.start = o.start;
    slot.kind = kind;
    slot.rise = o.rise ?? range(rand, 1.1, 1.7);
    slot.life = o.life ?? (kind === "willow" ? 4.2 : kind === "text" ? 6.5 : kind === "crackle" ? 2.2 : range(rand, 2.2, 3));
    slot.size = o.size ?? range(rand, 9, 17);
    slot.color.copy(color);
    slot.launched = o.silent ?? false;
    slot.burst = o.silent ?? false;
    slot.points.geometry = this.kindGeometry[kind] ?? this.stars;
    const u = slot.points.material.uniforms;
    u.uStart.value = slot.start;
    u.uRise.value = slot.rise;
    u.uLife.value = slot.life;
    u.uSize.value = slot.size;
    u.uKind.value = KINDS[kind];
    u.uSpin.value = kind === "ring" || kind === "heart" ? Math.atan2(-o.at.x, -o.at.z) + range(rand, -0.35, 0.35) : 0;
    u.uOrigin.value.copy(o.at);
    u.uLaunch.value.copy(o.from);
    u.uColorA.value.copy(color);
    u.uColorB.value.copy(second);
    slot.points.visible = true;
  }

  private site(near: THREE.Vector3): THREE.Vector3 {
    if (!this.sites.length) return new THREE.Vector3(near.x, -30, near.z);
    let best = this.sites[0];
    let bestD = Infinity;
    for (let i = 0; i < 24; i++) {
      const s = this.sites[Math.floor(this.rand() * this.sites.length)];
      const d = (s.x - near.x) ** 2 + (s.z - near.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best.clone();
  }

  /** A burst somewhere pleasing: mostly framed by the clock, some off the balcony. */
  private aim(near: boolean): THREE.Vector3 {
    const r = this.rand;
    const where = r();
    if (where < 0.58) {
      const z = near ? range(r, -105, -65) : range(r, -240, -110);
      return new THREE.Vector3(range(r, -0.24, 0.24) * -z, 1.6 + range(r, 0.07, 0.3) * -z, z);
    }
    if (where < 0.86) {
      const x = near ? range(r, 45, 85) : range(r, 80, 190);
      return new THREE.Vector3(x, range(r, 2, 0.34 * x), range(r, -1.1, 0.25) * x);
    }
    const z = range(r, -200, -90);
    return new THREE.Vector3(range(r, -1.3, 1.3) * -z, range(r, 6, 55), z);
  }

  private volley(time: number, kind: BurstKind, near: boolean, extra: Partial<LaunchOptions> = {}) {
    const at = this.aim(near);
    this.launch({ kind, at, from: this.site(at), start: time, ...extra });
  }

  /** The great display, choreographed from the twelfth stroke. */
  midnight(now: number, year: number) {
    this.midnightAt = now;
    const gold = PALETTE[0];
    const white = PALETTE[5];
    const push = (delay: number, run: (time: number) => void) =>
      this.queue.push({ time: now + delay, run: () => run(now + delay) });
    const r = this.rand;

    for (let i = 0; i < 7; i++) {
      push(i * 0.28, (time) => {
        const x = (i - 3) * 13;
        this.launch({ kind: "chrysanthemum", at: new THREE.Vector3(x, 22 + Math.abs(i - 3) * 2.4, -95), from: new THREE.Vector3(x * 0.8, -30, -92), start: time, size: 12, color: gold, rise: 1.4 });
      });
    }
    // the year, written over the town, high enough to clear the clock hub seen from the room
    push(3.4, (time) =>
      this.launch({ kind: "text", at: new THREE.Vector3(0, 32, -118), from: new THREE.Vector3(0, -30, -110), start: time, size: 25, color: gold, second: white, rise: 1.6, life: 7.5 }),
    );
    for (let i = 0; i < 74; i++) {
      const delay = 1.2 + i * 0.42 + r() * 0.3;
      const roll = r();
      const kind: BurstKind =
        roll < 0.34 ? "peony" : roll < 0.62 ? "chrysanthemum" : roll < 0.74 ? "willow" : roll < 0.85 ? "crackle" : roll < 0.94 ? "ring" : "heart";
      push(delay, (time) => this.volley(time, kind, r() < 0.55, { size: range(r, 11, 21) }));
    }
    // one heart for two dancers
    push(17, (time) =>
      this.launch({ kind: "heart", at: new THREE.Vector3(-4, 24, -88), from: new THREE.Vector3(-4, -30, -88), start: time, size: 14, color: PALETTE[1], second: PALETTE[6], life: 4.5 }),
    );
    // a balcony-side display
    for (let i = 0; i < 10; i++) {
      push(6 + i * 2.6, (time) => {
        const at = new THREE.Vector3(range(r, 38, 60), range(r, 6, 22), range(r, -48, 8));
        this.launch({ kind: i % 3 === 0 ? "willow" : "peony", at, from: this.site(at), start: time, size: range(r, 8, 12) });
      });
    }
    // golden rain to close
    for (let i = 0; i < 9; i++) {
      push(34 + i * 0.22, (time) => {
        const x = (i - 4) * 15 + range(r, -3, 3);
        this.launch({ kind: "willow", at: new THREE.Vector3(x, range(r, 30, 40), -112), from: new THREE.Vector3(x, -30, -105), start: time, size: 17, color: gold, second: white, life: 6 });
      });
    }
    push(36, (time) =>
      this.launch({ kind: "text", at: new THREE.Vector3(2, 28, -105), from: new THREE.Vector3(0, -30, -100), start: time, size: 21, color: white, second: gold, rise: 1.5, life: 6 }),
    );
    void year;
  }

  /** Cancels what has not yet happened, for winding the clock back. */
  reset(now: number) {
    this.queue = [];
    this.midnightAt = -1;
    for (const s of this.slots) {
      if (s.start + s.rise + s.life > now) {
        s.start = -100;
        s.points.material.uniforms.uStart.value = -100;
        s.points.visible = false;
      }
    }
    this.nextAmbient = now + 0.8;
  }

  /**
   * Hangs a fixed composition in the air at `now`, already half bloomed, for
   * the moment time stops.
   */
  freezeFrame(now: number) {
    const gold = PALETTE[0];
    const set: [BurstKind, number, number, number, number, number, THREE.Color, number][] = [
      // kind, x, y, z, size, age at freeze, colour, life
      ["chrysanthemum", 20, 6.5, -9, 6.5, 0.62, gold, 3.2],
      ["peony", 15.5, 3.4, 4.5, 3.6, 0.5, PALETTE[7], 2.6],
      ["willow", 31, 12, -24, 10, 1.5, gold, 4.4],
      ["ring", 6, 12, -46, 10, 0.75, PALETTE[6], 3],
      ["peony", -19, 17, -68, 13, 0.85, PALETTE[3], 3],
      ["chrysanthemum", 9, 26, -92, 17, 0.9, PALETTE[1], 3.2],
      ["heart", -6, 15, -60, 8, 0.8, PALETTE[1], 3.4],
      ["crackle", 34, 19, -70, 14, 0.7, PALETTE[2], 2.4],
      ["peony", 44, 9, -6, 11, 0.6, PALETTE[4], 2.8],
    ];
    for (const [kind, x, y, z, size, age, color, life] of set) {
      const rise = 1.2;
      const at = new THREE.Vector3(x, y, z);
      // silent: these appear rather than bang
      this.launch({ kind, at, from: new THREE.Vector3(x, -30, z), start: now - rise - age, rise, size, color, life, silent: true });
    }
    // two rockets still on their way up
    for (const [x, y, z] of [
      [12, 14, -30],
      [-11, 20, -55],
    ]) {
      this.launch({ kind: "peony", at: new THREE.Vector3(x, y, z), from: new THREE.Vector3(x + 2, -30, z + 3), start: now - 0.95, rise: 1.3, size: 10, silent: true });
    }
  }

  update(time: number, finale: boolean) {
    // scheduled volleys
    if (this.queue.length) {
      const due = this.queue.filter((q) => q.time <= time);
      if (due.length) {
        this.queue = this.queue.filter((q) => q.time > time);
        for (const q of due) q.run();
      }
    }
    // the town celebrating early (and late)
    if (time >= this.nextAmbient) {
      const after = this.midnightAt >= 0;
      const busy = finale;
      const r = this.rand;
      if (!busy) {
        const roll = r();
        const kind: BurstKind = roll < 0.45 ? "peony" : roll < 0.72 ? "chrysanthemum" : roll < 0.82 ? "willow" : roll < 0.92 ? "ring" : "crackle";
        this.volley(time, kind, false);
        if (r() < (after ? 0.45 : 0.22)) this.volley(time + range(r, 0.15, 0.5), "peony", false);
      }
      this.nextAmbient = time + (after ? range(r, 0.8, 1.8) : range(r, 1.7, 4.2));
    }

    this.light.setRGB(0, 0, 0);
    for (const s of this.slots) {
      if (!s.points.visible) continue;
      const t = time - s.start;
      if (t > s.rise + s.life * 1.25) {
        s.points.visible = false;
        continue;
      }
      if (!s.launched && t >= 0) {
        s.launched = true;
        if (time - this.lastTime < 1) this.sounds?.launch(s.points.material.uniforms.uLaunch.value);
      }
      const tau = t - s.rise;
      if (tau >= 0) {
        if (!s.burst) {
          s.burst = true;
          if (time - this.lastTime < 1) this.sounds?.burst(s.points.material.uniforms.uOrigin.value, s.kind, s.size);
        }
        const at = s.points.material.uniforms.uOrigin.value as THREE.Vector3;
        const near = 1 / (1 + at.lengthSq() / 14000);
        const strength = (Math.exp(-tau * 2.6) * 1.0 + Math.max(0, 1 - tau / s.life) * 0.14) * near * (s.size / 14);
        this.light.r += s.color.r * strength;
        this.light.g += s.color.g * strength;
        this.light.b += s.color.b * strength;
      }
    }
    const peak = Math.max(this.light.r, this.light.g, this.light.b);
    if (peak > 1.15) this.light.multiplyScalar(1.15 / peak);
    this.lastTime = time;
  }

  /** Where the brightest sculptures hang, so the guest can be shown them. */
  get midnightStarted() {
    return this.midnightAt >= 0;
  }
}

/** Sparks that fly out to spell the new year. */
function textGeometry(text: string) {
  const c = document.createElement("canvas");
  c.width = 240;
  c.height = 80;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.font = "700 78px Didot, 'Bodoni 72', Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 120, 42);
  const data = g.getImageData(0, 0, 240, 80).data;
  const points: [number, number, number][] = [];
  for (let y = 0; y < 80; y += 3) {
    for (let x = 0; x < 240; x += 3) {
      if (data[(y * 240 + x) * 4 + 3] > 130) points.push([(x - 120) / 120, (40 - y) / 120, 0]);
    }
  }
  const rand = mulberry32(12);
  return sharedGeometry(
    (i) => {
      const p = points[Math.floor((i / 420) * points.length) % points.length] ?? [0, 0, 0];
      return [p[0] + (rand() - 0.5) * 0.008, p[1] + (rand() - 0.5) * 0.008, 0];
    },
    420,
    9,
  );
}
