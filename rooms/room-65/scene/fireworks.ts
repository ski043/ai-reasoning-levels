import * as THREE from "three";
import { FIREWORK_FRAGMENT, FIREWORK_VERTEX } from "./shaders";

const BURSTS = 28;
const PARTICLES = 360;
const TRAIL = 4;
const FLASHES = 12;

const PALETTES: [string, string][] = [
  ["#ffd27a", "#ff7a1f"],
  ["#ff4a3d", "#ffb347"],
  ["#7fe8ff", "#3b6bff"],
  ["#8dffb0", "#1fc98a"],
  ["#ff7ad0", "#9b4bff"],
  ["#fff2d6", "#ffc04d"],
];

interface Burst {
  age: number;
  life: number;
  boomed: boolean;
}

export class Fireworks {
  readonly points: THREE.Points;
  readonly flashPos = { value: Array.from({ length: FLASHES }, () => new THREE.Vector4(0, -9999, 0, 0)) };
  readonly flashColor = { value: Array.from({ length: FLASHES }, () => new THREE.Color(0, 0, 0)) };
  /** Colour of the light all current explosions throw into the room. */
  readonly roomLight = new THREE.Color(0, 0, 0);
  onBoom?: (distance: number, size: number, x: number) => void;

  private origin = Array.from({ length: BURSTS }, () => new THREE.Vector4(0, 0, 0, 1e6));
  private colorA = Array.from({ length: BURSTS }, () => new THREE.Color());
  private colorB = Array.from({ length: BURSTS }, () => new THREE.Color());
  private shape = Array.from({ length: BURSTS }, () => new THREE.Vector4(1, 0, 0, 0));
  private bursts: Burst[] = Array.from({ length: BURSTS }, () => ({ age: 1e6, life: 0, boomed: true }));
  private next = 0;
  private pixel = { value: 800 };

  constructor() {
    const count = BURSTS * PARTICLES * TRAIL;
    const dir = new Float32Array(count * 3);
    const rand = new Float32Array(count * 4);
    const v = new THREE.Vector3();
    let i = 0;
    for (let b = 0; b < BURSTS; b++) {
      for (let p = 0; p < PARTICLES; p++) {
        v.randomDirection();
        const speed = Math.random();
        const phase = Math.random();
        for (let t = 0; t < TRAIL; t++, i++) {
          v.toArray(dir, i * 3);
          rand.set([speed, phase, t / (TRAIL - 1), b], i * 4);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(dir, 3));
    geometry.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
    geometry.setAttribute("aRand", new THREE.BufferAttribute(rand, 4));
    this.points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        vertexShader: FIREWORK_VERTEX,
        fragmentShader: FIREWORK_FRAGMENT,
        uniforms: {
          uOrigin: { value: this.origin },
          uColorA: { value: this.colorA },
          uColorB: { value: this.colorB },
          uShape: { value: this.shape },
          uPixel: this.pixel,
        },
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
  }

  launch(x: number, y: number, z: number, radius: number, kind = Math.floor(Math.random() * 4)) {
    const b = this.next;
    this.next = (this.next + 1) % BURSTS;
    const palette = kind === 2 ? PALETTES[0] : PALETTES[Math.floor(Math.random() * PALETTES.length)];
    const life = kind === 2 ? 4.2 : 2.6 + Math.random() * 0.8;
    this.origin[b].set(x, y, z, -1);
    this.colorA[b].set(palette[0]);
    this.colorB[b].set(palette[1]);
    this.shape[b].set(radius, life, kind, Math.random() * 6.28);
    this.bursts[b] = { age: -1, life, boomed: false };
  }

  setPixelScale(heightInPixels: number, fov: number) {
    this.pixel.value = heightInPixels / (2 * Math.tan((fov * Math.PI) / 360));
  }

  update(dt: number) {
    this.roomLight.setRGB(0, 0, 0);
    const live: { b: number; power: number }[] = [];
    this.bursts.forEach((burst, b) => {
      if (burst.age > burst.life) return;
      burst.age += dt;
      this.origin[b].w = burst.age;
      const o = this.origin[b];
      const distance = Math.hypot(o.x, o.y, o.z);
      if (burst.age >= 0 && !burst.boomed) {
        burst.boomed = true;
        this.onBoom?.(distance, this.shape[b].x, o.x);
      }
      if (burst.age < 0 || burst.age > burst.life) return;
      const power = (Math.exp(-burst.age * 7) * 2.2 + Math.pow(1 - burst.age / burst.life, 2)) * (this.shape[b].x / 40);
      live.push({ b, power });
      const reach = o.z < 0 ? 1 : 0.25;
      const c = this.colorA[b];
      const k = (power * reach * 1500) / (3000 + distance * distance);
      this.roomLight.r += c.r * k;
      this.roomLight.g += c.g * k;
      this.roomLight.b += c.b * k;
    });
    live.sort((p, q) => q.power - p.power);
    for (let i = 0; i < FLASHES; i++) {
      const flash = live[i];
      if (flash) {
        const o = this.origin[flash.b];
        this.flashPos.value[i].set(o.x, o.y, o.z, flash.power * 0.32);
        this.flashColor.value[i].copy(this.colorA[flash.b]);
      } else {
        this.flashPos.value[i].set(0, -9999, 0, 0);
      }
    }
    this.points.visible = live.length > 0 || this.bursts.some((b) => b.age < b.life);
  }
}
