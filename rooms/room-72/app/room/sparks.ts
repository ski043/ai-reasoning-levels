import * as THREE from "three";
import { dotTexture } from "./kit";

interface Spark {
  p: THREE.Vector3;
  v: THREE.Vector3;
  color: THREE.Color;
  age: number;
  life: number;
  gravity: number;
  drag: number;
  home?: THREE.Vector3;
  size: number;
  confetti: boolean;
}

const COLORS = [0xffd27a, 0xff5f6d, 0x6fe0ff, 0xb78bff, 0x7dffb0, 0xffffff, 0xff9a3d].map((c) => new THREE.Color(c));

/** One pool of glowing particles: fireworks, the whale's spout, fire sparks, confetti. */
export class Sparks {
  private readonly max = 9000;
  private live: Spark[] = [];
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(this.max * 3);
  private col = new Float32Array(this.max * 3);
  private size = new Float32Array(this.max);
  private rockets: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; then: () => void }[] = [];
  onBurst: (distance: number) => void = () => {};
  onLaunch: () => void = () => {};

  constructor(scene: THREE.Scene) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const points = new THREE.Points(
      this.geo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { map: { value: dotTexture() }, scale: { value: 500 } },
        vertexShader: `
          attribute float size; attribute vec3 color; varying vec3 c; uniform float scale;
          void main(){
            c = color;
            vec4 mv = modelViewMatrix*vec4(position,1.);
            gl_PointSize = clamp(size*scale / -mv.z, 1.5, 40.);
            gl_Position = projectionMatrix*mv;
          }`,
        fragmentShader: `uniform sampler2D map; varying vec3 c;
          void main(){ gl_FragColor = vec4(c, texture2D(map, gl_PointCoord).a); }`,
      }),
    );
    points.frustumCulled = false;
    points.renderOrder = 5;
    scene.add(points);
  }

  add(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, life: number, size: number, gravity = 3, drag = 0.8, home?: THREE.Vector3, confetti = false) {
    if (this.live.length >= this.max) return;
    this.live.push({ p: p.clone(), v, color, age: 0, life, gravity, drag, home, size, confetti });
  }

  burst(at: THREE.Vector3, power = 1, color?: THREE.Color) {
    const a = color ?? COLORS[Math.floor(Math.random() * COLORS.length)];
    const b = Math.random() > 0.5 ? a : COLORS[Math.floor(Math.random() * COLORS.length)];
    const ring = Math.random() > 0.8;
    const n = Math.floor((220 + Math.random() * 160) * power);
    const tilt = new THREE.Euler(Math.random(), Math.random(), Math.random());
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const q = Math.sqrt(1 - u * u);
      const v = ring ? new THREE.Vector3(Math.cos(th), Math.sin(th), 0).applyEuler(tilt) : new THREE.Vector3(q * Math.cos(th), q * Math.sin(th), u);
      v.multiplyScalar((ring ? 11 : 4 + Math.random() * 8) * power);
      this.add(at, v, i % 2 ? a : b, 1.6 + Math.random() * 1.2, 0.34, 2.6, 1.3);
    }
    this.onBurst(Math.max(1, at.length() / 45));
  }

  rocket(to: THREE.Vector3, power = 1) {
    const from = new THREE.Vector3(to.x + (Math.random() - 0.5) * 6, -20, to.z);
    this.rockets.push({ from, to, t: 0, dur: 1 + Math.random() * 0.4, then: () => this.burst(to, power) });
    this.onLaunch();
  }

  /** Sparks fly out from `at` and settle into the shape of `text`. */
  write(text: string, at: THREE.Vector3, width: number, color: THREE.Color, hold = 6) {
    const c = document.createElement("canvas");
    const g = c.getContext("2d", { willReadFrequently: true })!;
    const font = "bold 100px Didot, Georgia, serif";
    g.font = font;
    const w = Math.ceil(g.measureText(text).width) + 16;
    c.width = w;
    c.height = 110;
    g.font = font;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, w / 2, 58);
    const data = g.getImageData(0, 0, w, 110).data;
    for (let y = 0; y < 110; y += 3) {
      for (let x = 0; x < w; x += 3) {
        if (data[(y * w + x) * 4 + 3] < 128) continue;
        const home = new THREE.Vector3(at.x + ((x - w / 2) / w) * width, at.y - ((y - 55) / w) * width, at.z);
        this.add(at, new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, 0), color, hold + Math.random(), 0.42, 0, 2.5, home);
      }
    }
    this.onBurst(1.4);
  }

  confetti(center: THREE.Vector3, spread: number, n: number) {
    for (let i = 0; i < n; i++) {
      const p = new THREE.Vector3(center.x + (Math.random() - 0.5) * spread, center.y + Math.random() * 0.4, center.z + (Math.random() - 0.5) * spread * 0.7);
      this.add(p, new THREE.Vector3((Math.random() - 0.5) * 0.6, -Math.random() * 0.3, (Math.random() - 0.5) * 0.6), COLORS[i % COLORS.length], 7 + Math.random() * 4, 0.022, 0.28, 0.6, undefined, true);
    }
  }

  update(dt: number) {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      const p = r.from.clone().lerp(r.to, 1 - (1 - k) ** 2);
      this.add(p, new THREE.Vector3((Math.random() - 0.5) * 0.6, -1, 0), COLORS[0], 0.5, 0.25, 2, 1);
      if (k >= 1) {
        this.rockets.splice(i, 1);
        r.then();
      }
    }
    let n = 0;
    for (const s of this.live) {
      s.age += dt;
      if (s.age >= s.life) continue;
      if (s.home && s.age > 0.45) {
        s.v.multiplyScalar(Math.max(0, 1 - 6 * dt));
        s.p.lerp(s.home, Math.min(1, dt * 3.5));
        if (s.age > s.life - 1.5) s.home = undefined;
      } else {
        s.v.multiplyScalar(Math.max(0, 1 - s.drag * dt));
        s.v.y -= s.gravity * dt;
      }
      s.p.addScaledVector(s.v, dt);
      if (s.confetti) {
        if (s.p.y < 0.02) {
          s.p.y = 0.02;
          s.v.set(0, 0, 0);
        } else s.p.x += Math.sin(s.age * 5 + s.size * 900) * dt * 0.2;
      }
      const fade = Math.min(1, (s.life - s.age) / (s.life * 0.45));
      const k = fade * (s.confetti ? 0.7 + 0.5 * Math.abs(Math.sin(s.age * 9 + s.p.x * 20)) : 1.9);
      this.pos[n * 3] = s.p.x;
      this.pos[n * 3 + 1] = s.p.y;
      this.pos[n * 3 + 2] = s.p.z;
      this.col[n * 3] = s.color.r * k;
      this.col[n * 3 + 1] = s.color.g * k;
      this.col[n * 3 + 2] = s.color.b * k;
      this.size[n] = s.size;
      this.live[n++] = s;
    }
    this.live.length = n;
    this.geo.setDrawRange(0, n);
    for (const a of Object.values(this.geo.attributes)) {
      const attr = a as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, n * attr.itemSize);
      attr.needsUpdate = true;
    }
  }
}
