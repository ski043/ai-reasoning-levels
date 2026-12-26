import * as THREE from "three";
import { at, GLOBE, NOISE, seeded } from "./util";

const points = (n: number, attrs: Record<string, [number, Float32Array]>, material: THREE.ShaderMaterial) => {
  const g = new THREE.BufferGeometry();
  for (const [k, [size, data]] of Object.entries(attrs)) g.setAttribute(k, new THREE.BufferAttribute(data, size));
  g.setDrawRange(0, n);
  const p = new THREE.Points(g, material);
  p.frustumCulled = false;
  return p;
};

/** Snow in the whole globe, denser around the balcony. `storm` whirls it up. */
export class Snow {
  readonly object = new THREE.Group();
  private u = { uFall: { value: 0 }, uSwirl: { value: 0 }, uStorm: { value: 0 }, uPx: { value: 1 }, uFlash: { value: new THREE.Color(0, 0, 0) } };

  constructor() {
    for (const [n, size, cx, cy, cz, px] of [
      [7000, 74, 0, 34, 10, 0.055],
      [1500, 13, 0, 9, 1.5, 0.017],
    ] as const) {
      const r = seeded(n);
      const pos = new Float32Array(n * 3).map(() => r());
      const rnd = new Float32Array(n * 3).map(() => r());
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { ...this.u, uSize: { value: size }, uC: { value: at(cx, cy, cz) }, uDot: { value: px } },
        vertexShader: /* glsl */ `
          attribute vec3 rnd; uniform float uFall, uSwirl, uStorm, uSize, uPx, uDot; uniform vec3 uC; varying float vA;
          void main(){
            vec3 s = position * uSize;
            s.y -= uFall * (.55 + rnd.x * .6);
            s.x += sin(uFall * .7 + rnd.y * 40.) * .35;
            s.z += cos(uFall * .6 + rnd.z * 40.) * .35;
            float a = uSwirl * (.5 + rnd.x) ; 
            s += uStorm * vec3(sin(a + rnd.y * 12.), cos(a * .8 + rnd.z * 9.) * .8, sin(a * 1.2 + rnd.x * 15.)) * (3. + 9. * rnd.y) * min(1., uSize / 30.);
            vec3 p = mod(s, uSize) - uSize * .5 + uC;
            // none inside the hotel, none outside the glass
            bool indoors = abs(p.x) < 4.3 && p.z > -4.3 && p.y < 5.;
            float rim = 1. - smoothstep(${(GLOBE.radius - 5).toFixed(1)}, ${(GLOBE.radius - 1).toFixed(1)}, distance(p, vec3(${GLOBE.center.toArray().map((v) => v.toFixed(1)).join(",")})));
            vA = indoors ? 0. : rim * (.55 + .45 * rnd.z) * (1. + uStorm * .5);
            vec4 v = viewMatrix * vec4(p, 1.);
            gl_Position = projectionMatrix * v;
            gl_PointSize = indoors ? 0. : clamp(uDot * (.6 + rnd.x) * uPx / -v.z, 1.2, 26.);
            vA *= smoothstep(.3, 1.2, -v.z);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uFlash; varying float vA;
          void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(.62,.70,.86) + uFlash * .5, vA * smoothstep(.5, .1, d)); }`,
      });
      this.object.add(points(n, { position: [3, pos], rnd: [3, rnd] }, m));
    }
  }

  update(dt: number, storm: number, pixels: number, flash: THREE.Color) {
    this.u.uFall.value += dt * (0.7 + storm * 1.5);
    this.u.uSwirl.value += dt * storm * 2.2;
    this.u.uStorm.value = storm;
    this.u.uPx.value = pixels * 1.6;
    this.u.uFlash.value.copy(flash);
  }
}

/** Gold leaf that swirls through the room when the globe is tipped. */
export class Glitter {
  readonly object: THREE.Points;
  private u = { uT: { value: 0 }, uA: { value: 0 }, uPx: { value: 1 } };
  constructor() {
    const n = 1400, r = seeded(5);
    const pos = new Float32Array(n * 3), rnd = new Float32Array(n * 3).map(() => r());
    for (let i = 0; i < n; i++) at(-3.3 + r() * 6.6, -2.9 + r() * 7.7, 0.1 + r() * 2.7).toArray(pos, i * 3);
    this.object = points(n, { position: [3, pos], rnd: [3, rnd] }, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.u,
      vertexShader: /* glsl */ `
        attribute vec3 rnd; uniform float uT, uA, uPx; varying float vG; varying float vC;
        void main(){
          float t = uT * (.5 + rnd.x);
          vec3 p = position + vec3(sin(t + rnd.y*20.), sin(t*.8 + rnd.z*20.)*.7, cos(t*1.1 + rnd.x*20.)) * (.25 + .5*rnd.y);
          vG = pow(.5 + .5 * sin(uT * (5. + 9.*rnd.y) + rnd.z * 60.), 5.) * step(rnd.x, uA * 1.05); vC = rnd.y;
          vec4 v = viewMatrix * vec4(p,1.); gl_Position = projectionMatrix * v;
          gl_PointSize = uA < .01 ? 0. : clamp(.018 * uPx * (.5+rnd.z) / -v.z, 1.5, 22.);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uA; varying float vG, vC;
        void main(){ vec2 q = abs(gl_PointCoord - .5); float d = 1. - smoothstep(.2, .5, q.x + q.y);
          gl_FragColor = vec4(mix(vec3(1.,.62,.2), vec3(1.,.9,.7), vC) * vG * 2.6 * d * min(1., uA * 3.), 1.); }`,
    }));
  }
  update(dt: number, amount: number, pixels: number) {
    this.u.uT.value += dt * (0.5 + amount);
    this.u.uA.value = amount;
    this.u.uPx.value = pixels * 1.6;
    this.object.visible = amount > 0.005;
  }
}

const SPARKS = 600;
const COLORS = ["#ff8a3c", "#ff4d5e", "#6fb6ff", "#ffd36b", "#7dffb0", "#d58bff", "#fff1d0"];

/** Fireworks that burst against the inside of the glass. */
export class Fireworks {
  readonly object = new THREE.Group();
  /** Light the bursts throw on snow and walls right now. */
  readonly flash = new THREE.Color(0, 0, 0);
  private pool: { points: THREE.Points; u: Record<string, { value: number }>; color: THREE.Color; origin: THREE.Vector3; age: number; life: number }[] = [];
  private next = 0;
  private lettering: Float32Array | null = null;
  private round: Float32Array;

  constructor() {
    const r = seeded(9);
    this.round = new Float32Array(SPARKS * 3);
    const rnd = new Float32Array(SPARKS * 3).map(() => r());
    for (let i = 0; i < SPARKS; i++) {
      const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z), k = i % 4 === 0 ? 0.55 : 0.92 + r() * 0.08;
      this.round.set([s * Math.cos(a) * k, z * k, s * Math.sin(a) * k], i * 3);
    }
    for (let i = 0; i < 12; i++) {
      const color = new THREE.Color(), origin = new THREE.Vector3();
      const u = { uAge: { value: 9 }, uPx: { value: 1 }, uSize: { value: 1 }, uText: { value: 0 }, uLife: { value: 3 } };
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { ...u, uColor: { value: color }, uO: { value: origin } },
        vertexShader: /* glsl */ `
          attribute vec3 rnd; uniform float uAge, uPx, uSize, uText, uLife; uniform vec3 uO; varying float vA; varying float vH;
          void main(){
            float t = max(uAge, 0.), e = 1. - exp(-t * mix(2.6, 3.4, uText));
            vec3 p = uO + position * uSize * e + rnd.zxy * .5 * uText;
            p.y -= mix(1.4, .25, uText) * t * t * .5;
            float f = 1. - smoothstep(uLife * .35, uLife * (.7 + .3 * rnd.x), t);
            vA = f * (uAge < 0. ? 0. : 1.) * (.65 + .35 * sin(t * 30. * rnd.y + rnd.z * 40.) * smoothstep(.5, 1.6, t)); vH = exp(-t * 3.);
            vec4 v = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v;
            gl_PointSize = clamp(.34 * uPx * (.5 + rnd.x) / -v.z, 1.5, 14.);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor; varying float vA, vH;
          void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(mix(uColor, vec3(1.), .15 + vH * .7) * vA * smoothstep(.5, 0., d) * 3.2, 1.); }`,
      });
      const p = points(SPARKS, { position: [3, this.round.slice()], rnd: [3, rnd] }, m);
      p.visible = false;
      this.object.add(p);
      this.pool.push({ points: p, u, color, origin, age: 99, life: 3 });
    }
  }

  burst(origin: THREE.Vector3, size: number, color = COLORS[Math.floor(Math.random() * COLORS.length)], text = false) {
    const b = this.pool[this.next++ % this.pool.length];
    const a = b.points.geometry.getAttribute("position") as THREE.BufferAttribute;
    a.copyArray(text && this.lettering ? this.lettering : this.round);
    a.needsUpdate = true;
    b.origin.copy(origin);
    b.color.set(color);
    b.age = 0;
    b.life = text ? 5.5 : 3;
    b.u.uSize.value = size;
    b.u.uText.value = text ? 1 : 0;
    b.u.uLife.value = b.life;
    b.points.visible = true;
  }

  /** Spells a word in sparks, facing the hotel. */
  spell(word: string, origin: THREE.Vector3, size: number) {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 96;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.font = "bold 92px Georgia, serif";
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff";
    g.fillText(word, 128, 50);
    const d = g.getImageData(0, 0, 256, 96).data, on: number[] = [];
    for (let i = 0; i < 256 * 96; i++) if (d[i * 4 + 3] > 140) on.push(i);
    const out = new Float32Array(SPARKS * 3), r = seeded(3);
    if (!on.length) return;
    for (let i = 0; i < SPARKS; i++) {
      const q = on[Math.floor(((i + r()) / SPARKS) * on.length)];
      out.set([((q % 256) - 128) / 128, -(Math.floor(q / 256) - 48) / 128, 0], i * 3);
    }
    this.lettering = out;
    this.burst(origin, size, "#ffcf7a", true);
  }

  update(dt: number, pixels: number) {
    this.flash.setRGB(0, 0, 0);
    for (const b of this.pool) {
      if (!b.points.visible) continue;
      b.age += dt;
      b.u.uAge.value = b.age;
      b.u.uPx.value = pixels * 1.6;
      const f = Math.exp(-b.age * 2.4) * 0.55;
      this.flash.r += b.color.r * f; this.flash.g += b.color.g * f; this.flash.b += b.color.b * f;
      if (b.age > b.life + 0.2) b.points.visible = false;
    }
  }
}

/** The fire in the hearth: three crossed sheets of rising noise. */
export class Fire {
  readonly object = new THREE.Group();
  private u = { uT: { value: 0 }, uPower: { value: 1 } };
  constructor() {
    for (const [i, [x, y, w, h, turn]] of ([[3.10, 0.2, 0.82, 0.66, Math.PI / 2], [3.0, 0.08, 0.5, 0.50, 1.1], [3.0, 0.32, 0.5, 0.52, 2.05]] as const).entries()) {
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { ...this.u, uSeed: { value: i * 7.3 } },
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
        fragmentShader: NOISE + /* glsl */ `
          uniform float uT, uPower, uSeed; varying vec2 vUv;
          void main(){
            float y = vUv.y, x = (vUv.x - .5) * 2.;
            float n = fbm(vec3(x * 2.6, y * 2.2 - uT * 1.9, uT * .35 + uSeed)) * 1.07;
            float tongue = fbm(vec3(x * 5., y * 3. - uT * 3., uSeed + 4.));
            float body = 1. - abs(x + (n - .5) * y * 1.1) * (1.05 + y * .9);
            float f = body * 1.25 + n * .9 + tongue * .5 - y * (1.75 / uPower) - .62;
            f *= smoothstep(0., .06, y) * smoothstep(1., .75, abs(x));
            float a = smoothstep(.0, .55, f);
            vec3 c = mix(vec3(.9,.10,.01), vec3(1.,.42,.06), smoothstep(.1,.5,f)); c = mix(c, vec3(1.,.82,.42), smoothstep(.45,.95,f));
            gl_FragColor = vec4(c * a * 2.3 * min(uPower, 1.4), 1.);
          }`,
      });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      p.position.copy(at(x, y, 0.20 + h / 2));
      p.rotation.y = turn;
      p.renderOrder = 2;
      this.object.add(p);
    }
  }
  update(dt: number, power: number) {
    this.u.uT.value += dt;
    this.u.uPower.value = power;
  }
}

/** The glass itself. Barely there, until something breathes on it. */
export class Glass {
  readonly object: THREE.Mesh;
  readonly u = {
    uFog: { value: 0 }, uFogAt: { value: new THREE.Vector3(0, 0, -1) },
    uPrint: { value: 0 }, uPrintAt: { value: new THREE.Vector3(0, 0, -1) },
    uFlash: { value: new THREE.Color() }, uLight: { value: 1 },
  };
  constructor() {
    this.object = new THREE.Mesh(
      new THREE.SphereGeometry(GLOBE.radius, 64, 48),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.NormalBlending, uniforms: this.u,
        vertexShader: "varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(position); vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
        fragmentShader: NOISE + /* glsl */ `
          uniform float uFog, uPrint, uLight; uniform vec3 uFogAt, uPrintAt, uFlash; varying vec3 vN, vW;
          float disc(vec2 p, vec2 c, vec2 r){ return smoothstep(1.15, .8, length((p - c) / r)); }
          void main(){
            vec3 n = normalize(vN), v = normalize(vW - cameraPosition);
            float fres = pow(1. - abs(dot(n, v)), 3.);
            // reflections of a window that is not in this village
            vec2 q = vec2(atan(n.x, -n.z), asin(n.y));
            vec2 w = (q - vec2(.62 + q.y * .25, .62)) / vec2(.17, .20);
            float pane = smoothstep(1., .93, abs(w.x)) * smoothstep(1., .93, abs(w.y)) * smoothstep(.03, .07, abs(w.x)) * smoothstep(.03, .07, abs(w.y));
            float arc = smoothstep(.022, .0, abs(length(q - vec2(-.35, .1)) - 1.05)) * smoothstep(.45, .9, q.y);
            float frost = smoothstep(.10, -.22, n.y + (fbm(n * 14.) - .5) * .22) * .5;
            vec3 c = vec3(.45,.58,.85) * (fres * .30 + arc * .10) + vec3(.55,.70,1.) * pane * .085 * (.7 + .3 * q.y);
            float a = clamp(fres * .22 + pane * .08 + arc * .08 + frost * .35, 0., 1.);
            c += vec3(.35,.42,.55) * frost * .35;
            // breath
            float fog = uFog * smoothstep(.17, .02, distance(n, uFogAt) + (fbm(n * 30.) - .45) * .08);
            // paw print
            vec3 t = normalize(cross(vec3(0,1,0), uPrintAt)), b = cross(uPrintAt, t);
            vec2 p = vec2(dot(n - uPrintAt, t), dot(n - uPrintAt, b)) * 9.;
            float pr = max(disc(p, vec2(0.,-.25), vec2(.55,.42)), max(max(disc(p, vec2(-.72,.42), vec2(.22,.28)), disc(p, vec2(-.27,.82), vec2(.23,.30))), max(disc(p, vec2(.27,.82), vec2(.23,.30)), disc(p, vec2(.72,.42), vec2(.22,.28)))));
            float haze = max(fog * .6, uPrint * pr * .42);
            c = mix(c, vec3(.50,.58,.72) * uLight + uFlash * .3, haze); a = max(a, haze);
            c += uFlash * fres * .4;
            gl_FragColor = vec4(c, a);
          }`,
      }),
    );
    this.object.position.copy(GLOBE.center);
    this.object.renderOrder = 5;
  }
  /** Direction from the centre of the globe to a point on (or near) the glass. */
  static toward(p: THREE.Vector3) {
    return p.clone().sub(GLOBE.center).normalize();
  }
}

/** The moon over the village. It has numerals. */
export class MoonClock {
  readonly object = new THREE.Group();
  readonly level = { value: 1 };
  private hour: THREE.Mesh;
  private minute: THREE.Mesh;
  constructor() {
    const c = document.createElement("canvas");
    c.width = c.height = 1024;
    const g = c.getContext("2d")!;
    g.translate(512, 512);
    const grad = g.createRadialGradient(-120, -120, 60, 0, 0, 512);
    grad.addColorStop(0, "#fff7df"); grad.addColorStop(0.7, "#f3dfb0"); grad.addColorStop(1, "#c9a768");
    g.fillStyle = grad; g.beginPath(); g.arc(0, 0, 508, 0, 7); g.fill();
    const r = seeded(12);
    for (let i = 0; i < 70; i++) { // seas and craters
      const a = r() * 7, d = Math.sqrt(r()) * 430, s = 12 + r() * r() * 130;
      const x = Math.cos(a) * d, y = Math.sin(a) * d, q = g.createRadialGradient(x, y, 0, x, y, s);
      q.addColorStop(0, "rgba(150,120,80,.20)"); q.addColorStop(0.75, "rgba(150,120,80,.13)"); q.addColorStop(1, "rgba(150,120,80,0)");
      g.fillStyle = q; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill();
    }
    g.strokeStyle = "#7a5a2e"; g.lineWidth = 16; g.beginPath(); g.arc(0, 0, 498, 0, 7); g.stroke();
    g.fillStyle = "#6b4c26"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "600 92px Georgia, 'Times New Roman', serif";
    ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((t, i) => {
      g.save(); g.rotate((i * Math.PI) / 6); g.translate(0, -400); g.fillText(t, 0, 0); g.restore();
    });
    for (let i = 0; i < 60; i++) { g.save(); g.rotate((i * Math.PI) / 30); g.fillRect(-3, -476, 6, i % 5 ? 14 : 24); g.restore(); }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mat = (map: THREE.Texture | null, color: THREE.Color) =>
      new THREE.ShaderMaterial({
        uniforms: { map: { value: map }, uC: { value: color }, uL: this.level },
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
        fragmentShader: `uniform sampler2D map; uniform vec3 uC; uniform float uL; varying vec2 vUv;
          void main(){ gl_FragColor = vec4(${map ? "texture2D(map, vUv).rgb *" : ""} uC * uL, 1.); }`,
      });
    const R = 15;
    this.object.add(new THREE.Mesh(new THREE.CircleGeometry(R, 96), mat(tex, new THREE.Color(1.25, 1.12, 0.88))));
    const hand = (len: number, w: number, z: number) => {
      const s = new THREE.Shape();
      s.moveTo(-w * 0.35, -len * 0.16); s.lineTo(-w * 0.35, len * 0.5); s.lineTo(-w, len * 0.62); s.lineTo(0, len);
      s.lineTo(w, len * 0.62); s.lineTo(w * 0.35, len * 0.5); s.lineTo(w * 0.35, -len * 0.16);
      const m = new THREE.Mesh(new THREE.ShapeGeometry(s), mat(null, new THREE.Color(0.05, 0.03, 0.012)));
      m.position.z = z;
      this.object.add(m);
      return m;
    };
    this.hour = hand(R * 0.52, R * 0.085, 0.25);
    this.minute = hand(R * 0.80, R * 0.06, 0.45);
    const hub = new THREE.Mesh(new THREE.CircleGeometry(R * 0.055, 24), mat(null, new THREE.Color(0.1, 0.06, 0.02)));
    hub.position.z = 0.6;
    this.object.add(hub);
    this.object.position.copy(at(-39, 202, 60));
    this.object.lookAt(at(0, 0, 1.6));
  }
  /** `minutes` before (negative) or after midnight. */
  set(minutes: number) {
    this.minute.rotation.z = (-minutes / 60) * Math.PI * 2;
    this.hour.rotation.z = (-minutes / 720) * Math.PI * 2;
  }
}
