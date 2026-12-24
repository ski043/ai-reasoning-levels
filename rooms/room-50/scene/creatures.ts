import * as THREE from "three";
import { v3, type Doc } from "./assets";
import { dice } from "./dice";
import { COMMON, OUTSIDE, REFLECT } from "./glsl";
import type { Uniforms } from "./light";
import { haloMesh } from "./outside";
import { glowMaterial, seaMaterial } from "./surfaces";

export type Part = { geometry: THREE.BufferGeometry; material: string; origin: THREE.Vector3 };
export type Parts = Map<string, Part[]>;

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const { clamp, lerp } = THREE.MathUtils;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt);

/** Where each creature was built; its parts count from there. */
const HOME = Object.fromEntries(["whale", "otto", "seahorse", "sleigh", "lanternfish", "star"].map((n, i) => [n, v3([i * 30, 300, 0])]));

function piece(parts: Parts, name: string, materials: Record<string, THREE.Material>) {
  const g = new THREE.Group();
  for (const p of parts.get(name) ?? []) {
    g.add(new THREE.Mesh(p.geometry, materials[p.material]));
    g.position.copy(p.origin).sub(HOME[name.split("-")[0]]);
  }
  return g;
}

/**
 * A wet eye that looks along +z. The window and the lights of the room are mirrored in it.
 * `pupil`: half its width and height, `iris`: where that ends; all as angles from the middle.
 */
function eyeMaterial(U: Uniforms, look: { pupil: [number, number]; iris: number; inner: string; outer: string; white: string }) {
  const rgb = (c: string) => `vec3(${new THREE.Color(c).toArray().map((x) => x.toFixed(4)).join(", ")})`;
  return new THREE.ShaderMaterial({
    name: "eye",
    uniforms: U,
    vertexShader: /* glsl */ `
varying vec3 vPos; varying vec3 vLocal; varying vec3 vNormal; varying vec3 vView;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.);
  vPos = w.xyz; vLocal = position; vNormal = mat3(modelMatrix) * normal;
  vView = (cameraPosition - w.xyz) * mat3(modelMatrix);
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${OUTSIDE}
${REFLECT}
varying vec3 vPos; varying vec3 vLocal; varying vec3 vNormal; varying vec3 vView;
void main() {
  vec3 V = normalize(cameraPosition - vPos), n = normalize(vNormal), d = normalize(vLocal), v = normalize(vView);
  // the pupil lies a little way in
  vec2 q = d.xy / max(length(d.xy), 1e-4) * acos(clamp(d.z, -1., 1.)) - v.xy * .10;
  float a = atan(q.y, q.x), r = length(q);
  float edge = ${look.iris.toFixed(3)}, soft0 = fwidth(r) + .012;
  float fibre = soft(vec2(a * 9., r * 5.)) * .6 + soft(vec2(a * 23. + 4., r * 9.)) * .4;
  vec3 iris = mix(${rgb(look.inner)}, ${rgb(look.outer)}, smoothstep(.15, 1., r / edge + (fibre - .5) * .5)) * (.65 + .8 * fibre);
  iris *= 1. - .85 * smoothstep(edge * .80, edge * 1.02, r);
  vec3 white = ${rgb(look.white)} * (1. - .55 * smoothstep(edge, edge + .7, r)) * (.86 + .2 * soft(q * 9.));
  vec3 skin = mix(iris, white, smoothstep(edge - soft0, edge + soft0, r));
  vec2 p = (q - vec2(0., .10 * cos(q.x * 3.) * ${look.pupil[1].toFixed(3)})) / vec2(${look.pupil.map((x) => x.toFixed(3)).join(", ")});
  float hole = length(p);
  skin = mix(vec3(.0015, .002, .003), skin, smoothstep(1. - soft0 * 3., 1. + soft0 * 3., hole));
  vec3 light = uMoonColour * (.10 + .10 * n.y) + paneLight(vPos, n) * 1.2 + movers(vPos, n) + uUnderwater();
  vec3 c = skin * light;
  // the round window, with its bars, and behind it the tree
  vec3 m = reflect(-V, n);
  float f = .045 + .955 * power(1. - max(dot(n, V), 0.), 5.);
  if (m.z > .02) {
    vec2 w = (vPos + m * ((-3.6 - vPos.z) / m.z)).xy - vec2(0., 1.9);
    float s = length(w), open = smoothstep(1.56, 1.44, s) * (1. - .8 * smoothstep(.07, .03, abs(s - .62)));
    open *= 1. - .7 * step(.62, s) * smoothstep(.06, .03, abs(sin(atan(w.y, w.x) * 4.)) * s * .25);
    c += (uPane * .22 + textureLod(uEnvRest, m, 1.).rgb * uEnvLevel * 3.) * open * (f + .02) * 2.2;
  }
  c = vPos.z < -3.62 ? seaFog(c, vPos) : c;
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}`.replace("uUnderwater()", "uDeep * .4"),
  });
}

// -------------------------------------------------------------------- Otto

const RINGS = 26;
const SIDES = 8;
const SUCKERS = 13;
type Pose = [x: number, y: number, z: number, curl: number][];

/** Tips of the arms, seen from the middle of the body; the glass is at z = .37. */
const REST: Pose = [[0.3, 0.44, 0.355, 1], [0.54, 0.1, 0.355, 1], [0.6, -0.2, 0.12, 1.2], [0.2, -0.42, -0.22, 0.6], [-0.22, -0.42, -0.22, 0.6], [-0.58, -0.16, 0.08, 1.2], [-0.52, 0.16, 0.355, 1], [-0.27, 0.5, 0.355, 1]];
const DASH: Pose = REST.map((_, i) => [0.1 * Math.sin(((i + 0.5) * Math.PI) / 4), -0.5, 0.62 + 0.06 * (i % 3), 0.1]);
const PEEK: Pose = REST.map(([x, y, z], i) => [x * 0.7, i === 0 || i === 7 ? y : y - 0.1, z, 1]);

export function makeOtto(parts: Parts, U: Uniforms, marks: Doc["marks"]) {
  const pale = { value: 0 };
  const options = { uniforms: { uPale: pale }, head: "uniform float uPale;", vertex: "vTint = mix(vTint, vec3(.62, .55, .50) * (.6 + .6 * luma(vTint)), uPale);" };
  const skin = seaMaterial(U, { wet: true, ...options });
  const materials = { sea: skin, wet: seaMaterial(U, { wet: true }) };
  const root = new THREE.Group();
  const body = piece(parts, "otto", materials);
  const cap = piece(parts, "otto-cap", { sea: seaMaterial(U) });
  const capHome = cap.position.clone();
  body.add(cap);
  const gaze = eyeMaterial(U, { pupil: [0.62, 0.2], iris: 0.92, inner: "#ffd76a", outer: "#c8751c", white: "#f3e3b4" });
  const eyes = ["l", "r"].map((s) => {
    const eye = piece(parts, `otto-eye-${s}`, { wet: gaze });
    const lid = piece(parts, `otto-lid-${s}`, materials);
    body.add(eye, lid);
    return { eye, lid };
  });
  root.add(body);

  // ---- arms: one mesh, bent anew in every frame
  const count = 8 * (RINGS + 1) * (SIDES + 1);
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const tint = new Float32Array(count * 3);
  const index: number[] = [];
  const red = new THREE.Color("#c8472a");
  const dark = new THREE.Color("#8a231c");
  const light = new THREE.Color("#f2b48c");
  const roll = dice(8);
  for (let a = 0; a < 8; a++)
    for (let i = 0; i <= RINGS; i++)
      for (let k = 0; k <= SIDES; k++) {
        const v = a * (RINGS + 1) * (SIDES + 1) + i * (SIDES + 1) + k;
        // side 0 lies underneath, where the suckers are
        const under = 0.5 + 0.5 * Math.cos((k / SIDES) * Math.PI * 2);
        const c = red.clone().lerp(dark, roll() * 0.8 * (1 - under)).lerp(light, smooth(0.45, 0.9, under) * 0.85);
        tint.set([Math.sqrt(c.r), Math.sqrt(c.g), Math.sqrt(c.b)], v * 3);
        if (i < RINGS && k < SIDES) index.push(v, v + SIDES + 1, v + 1, v + 1, v + SIDES + 1, v + SIDES + 2);
      }
  const flesh = new THREE.BufferGeometry();
  flesh.setAttribute("position", position);
  flesh.setAttribute("normal", normal);
  flesh.setAttribute("tint", new THREE.BufferAttribute(tint, 3));
  flesh.setIndex(index);
  const arms = new THREE.Mesh(flesh, skin);
  arms.frustumCulled = false;
  root.add(arms);
  const cup = (parts.get("otto-sucker") ?? [])[0];
  const cups = new THREE.InstancedMesh(cup.geometry, seaMaterial(U, { ...options, vertex: `vTint *= vec3(.95, .52, .42); ${options.vertex}` }), 8 * SUCKERS * 2);
  cups.frustumCulled = false;
  root.add(cups);
  root.traverse((o) => (o.renderOrder = 5));

  // ---- a cloud of ink, for a quick goodbye
  const puff = { value: 1 };
  const ink = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.2),
    new THREE.ShaderMaterial({
      name: "ink",
      uniforms: { ...U, uPuff: puff },
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 vQ; void main() { vQ = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: /* glsl */ `
${COMMON}
uniform float uPuff;
varying vec2 vQ;
void main() {
  float t = uPuff, n = soft(vQ * 3. + vec2(t * 1.2, -t)) * .6 + soft(vQ * 7. - t) * .4;
  float r = length(vQ) / (.25 + .85 * sqrt(t));
  float a = smoothstep(1., .1, r + (n - .5) * .9) * (1. - t) * smoothstep(0., .06, t) * .9;
  gl_FragColor = vec4(vec3(.004, .008, .020), a);
}`,
    }),
  );
  ink.renderOrder = 9;
  ink.visible = false;

  const place = V(-0.74, 0.92, -3.99);
  const tips = REST.map(([x, y, z]) => V(x, y, z));
  const curls = REST.map((p) => p[3]);
  const bases = marks.ottoArms.map((p) => v3(p));
  const p = V();
  const t = V();
  const n = V();
  const b = V();
  const q0 = V();
  const under = V();
  const m = new THREE.Matrix4();
  const size = V();
  const path = Array.from({ length: RINGS + 1 }, () => V());
  const look = V();
  let state: "away" | "coming" | "here" | "going" = "away";
  let since = 0;
  let act: { kind: "knock" | "wave" | "salute"; at: number } | null = null;
  let nextAct = 5;
  let nextBlink = 2;
  let deep = 1;
  let taps = 0;

  const self = {
    root,
    ink,
    onKnock: () => {},
    onLeave: () => {},
    get here() {
      return state === "here";
    },
    get gone() {
      return state === "away";
    },
    salute(time: number) {
      if (state === "here") act = { kind: "salute", at: time };
    },
    /** `wanted`: it is dark and quiet enough. `bold`: he stays although the lamps are on. */
    update(dt: number, time: number, wanted: boolean, guest: THREE.Vector3, calm: boolean) {
      since += dt;
      if (wanted && state === "away" && since > 1.4) [state, since] = ["coming", 0];
      if (!wanted && (state === "here" || state === "coming")) {
        [state, since, act] = ["going", 0, null];
        ink.position.set(place.x + 0.05, place.y + 0.15, place.z + 0.15);
        self.onLeave();
      }
      if (state === "coming" && since > 2.3) [state, since, nextAct] = ["here", 0, time + 1.6];
      if (state === "going" && since > 1.5) [state, since] = ["away", 0];
      puff.value = state === "going" || state === "away" ? clamp((since + (state === "away" ? 1.5 : 0) - 0.12) / 3.6, 0, 1) : 1;
      ink.visible = puff.value > 0 && puff.value < 1;
      root.visible = state !== "away";
      if (!root.visible) return;

      // rising from below the window, a little hesitant
      const up = state === "coming" ? 0.55 * smooth(0, 0.8, since) + 0.45 * smooth(1.4, 2.3, since) : 1;
      deep = state === "going" ? 1 : up;
      const dash = state === "going" ? smooth(0.1, 0.9, since) : 0;
      pale.value = damp(pale.value, state === "going" ? 1 : 0, state === "going" ? 20 : 3, dt);
      const calmness = calm ? 0.3 : 1;
      root.position.set(place.x - 3.2 * dash ** 2 + 0.012 * Math.sin(time * 0.7), place.y - 1.15 * (1 - deep) + 1.2 * dash ** 1.6 + 0.018 * Math.sin(time * 1.1) * calmness, place.z - 3.4 * dash ** 1.4);
      root.rotation.set(-0.9 * dash, -0.5 * dash, 0.04 * Math.sin(time * 0.6) + 0.35 * dash);
      const breath = 1 + 0.022 * Math.sin(time * 1.5);
      body.scale.set(breath, 2 - breath, breath);

      if (state === "here" && !act && time > nextAct) act = { kind: (["knock", "wave", "knock"] as const)[Math.floor(roll() * 3)], at: time };
      const acting = act ? time - act.at : 0;
      if (act && acting > (act.kind === "salute" ? 3.2 : 2.6)) {
        act = null;
        nextAct = time + 6 + 8 * roll();
      }

      // ---- eyes
      look.copy(guest);
      if (!act && state === "here" && Math.sin(time * 0.23) > 0.72) look.set(-0.62, 0.62, -3.24); // that duck again
      root.updateMatrixWorld();
      for (const [i, { eye, lid }] of eyes.entries()) {
        const d = look.clone().sub(eye.getWorldPosition(V()));
        const yaw = clamp(Math.atan2(d.x, d.z), -0.85, 0.85);
        const pitch = clamp(-Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.5, 0.6);
        eye.rotation.set(damp(eye.rotation.x, pitch, 7, dt), damp(eye.rotation.y, yaw, 7, dt), 0, "YXZ");
        const blink = time > nextBlink ? Math.sin(clamp((time - nextBlink) / 0.24, 0, 1) * Math.PI) : 0;
        const wide = state === "going" ? -0.95 : -0.66 + (act?.kind === "salute" && i === 0 ? 1.4 * smooth(0.9, 1.2, acting) * smooth(2.1, 1.8, acting) : 0);
        lid.rotation.x = lerp(wide, 1.25, blink);
      }
      if (time > nextBlink + 0.24) nextBlink = time + 1.6 + 4 * roll();

      // ---- cap
      const lift = act?.kind === "salute" ? smooth(0.55, 1.0, acting) * smooth(2.6, 2.1, acting) : 0;
      cap.position.copy(capHome).add(p.set(0.05 * lift, 0.13 * lift, 0.03 * lift));
      cap.rotation.z = -0.5 * lift;

      // ---- arms
      const goal = state === "going" ? DASH : state === "coming" && since < 1.5 ? PEEK : REST;
      for (let a = 0; a < 8; a++) {
        let [x, y, z, c] = goal[a];
        x += 0.02 * Math.sin(time * 0.8 + a * 2.1) * calmness;
        y += 0.02 * Math.sin(time * 0.63 + a * 1.3) * calmness;
        if (act?.kind === "wave" && a === 7) [x, y, z, c] = [-0.26 + 0.13 * Math.sin(acting * 8) * smooth(0.3, 0.6, acting), 0.66, 0.24, 0.35];
        if (act?.kind === "knock" && a === 0) {
          const beat = Math.max(0, Math.sin((acting - 0.5) * 9.5));
          const on = acting > 0.5 && acting < 1.5;
          z = 0.355 - (on ? 0.12 * beat : 0.02);
          c = 0.2;
          if (on && beat === 0 && taps < Math.floor(((acting - 0.5) * 9.5) / (Math.PI * 2)) + 1) {
            taps++;
            self.onKnock();
          }
          if (!on) taps = 0;
        }
        if (act?.kind === "salute" && a === 0) {
          const k = smooth(0.1, 0.55, acting) * smooth(3.1, 2.5, acting);
          x = lerp(x, 0.13 + 0.05 * lift, k);
          y = lerp(y, 0.5 + 0.13 * lift, k);
          z = lerp(z, 0.06, k);
          c = lerp(c, 0.3, k);
        }
        tips[a].lerp(q0.set(x, y, z), 1 - Math.exp(-(state === "going" ? 11 : 6.5) * dt));
        curls[a] = damp(curls[a], c, 4, dt);
        bend(a, time, calmness, dash);
      }
      position.needsUpdate = normal.needsUpdate = true;
      cups.instanceMatrix.needsUpdate = true;
    },
  };

  /** Lays one arm along a curve from its root to its tip, and rolls up the end. */
  function bend(a: number, time: number, calmness: number, dash: number) {
    const base = bases[a];
    const tip = tips[a];
    const flat = V(base.x, 0, base.z).normalize();
    const c1 = base.clone().addScaledVector(flat, 0.13).add(p.set(0, 0.015, 0));
    const c2 = tip.clone().lerp(base, 0.3).addScaledVector(flat, 0.08 * (1 - dash)).add(p.set(0, 0.05 - 0.12 * smooth(0.2, -0.3, tip.y), 0));
    const glass = tip.z > 0.3 ? 1 : 0;
    under.set(0, glass ? 0 : -1, glass);
    for (let i = 0; i <= RINGS; i++) {
      const s = i / RINGS;
      const r = 1 - s;
      const w = path[i];
      w.set(0, 0, 0)
        .addScaledVector(base, r * r * r)
        .addScaledVector(c1, 3 * r * r * s)
        .addScaledVector(c2, 3 * r * s * s)
        .addScaledVector(tip, s * s * s);
      const wag = 0.016 * calmness * s * (1 - s) * 4;
      w.x += wag * Math.sin(time * 1.3 + s * 7 + a * 1.9);
      w.y += wag * Math.cos(time * 1.1 + s * 6 + a * 2.7);
    }
    // the last fifth curls up in the plane of the glass
    const from = Math.floor(RINGS * 0.76);
    const dir = path[from].clone().sub(path[from - 1]);
    const step = dir.length();
    let angle = Math.atan2(dir.y, glass ? dir.x : Math.hypot(dir.x, dir.z) * Math.sign(dir.x || 1));
    const flatDir = glass ? V(1, 0, 0) : V(dir.x, 0, dir.z).normalize().multiplyScalar(Math.sign(dir.x || 1));
    const way = (a % 2 ? 1 : -1) * curls[a];
    for (let i = from + 1; i <= RINGS; i++) {
      const k = (i - from) / (RINGS - from);
      angle += way * (0.16 + 0.55 * k);
      const l = step * (0.95 - 0.45 * k);
      path[i].copy(path[i - 1]).addScaledVector(flatDir, Math.cos(angle) * l);
      path[i].y += Math.sin(angle) * l;
      if (glass) path[i].z = damp(path[i].z, tip.z, 0.2, 1);
    }
    const first = a * (RINGS + 1) * (SIDES + 1);
    for (let i = 0; i <= RINGS; i++) {
      const s = i / RINGS;
      t.copy(path[Math.min(i + 1, RINGS)]).sub(path[Math.max(i - 1, 0)]).normalize();
      n.copy(under).addScaledVector(t, -under.dot(t));
      if (n.lengthSq() < 0.02) n.set(0, 0, 1).addScaledVector(t, -t.z);
      n.normalize();
      b.crossVectors(t, n);
      const radius = 0.043 * (1 - s) ** 0.85 + 0.0055;
      for (let k = 0; k <= SIDES; k++) {
        const g = (k / SIDES) * Math.PI * 2;
        const cos = Math.cos(g);
        const sin = Math.sin(g);
        const v = first + i * (SIDES + 1) + k;
        const nx = n.x * cos + b.x * sin;
        const ny = n.y * cos + b.y * sin;
        const nz = n.z * cos + b.z * sin;
        const flatten = 1 - 0.28 * Math.max(cos, 0);
        position.setXYZ(v, path[i].x + nx * radius * flatten, path[i].y + ny * radius * flatten, path[i].z + nz * radius * flatten);
        normal.setXYZ(v, nx, ny, nz);
      }
      if (i > 1 && i % 2 === 0) {
        const j = i / 2 - 1;
        for (const side of [0, 1]) {
          const id = (a * SUCKERS + Math.min(j, SUCKERS - 1)) * 2 + side;
          const off = (side ? 1 : -1) * radius * 0.42;
          size.setScalar(clamp(radius * 24, 0.16, 1.02));
          q0.copy(path[i]).addScaledVector(n, radius * 0.62).addScaledVector(b, off);
          // the cup was built looking up
          m.makeBasis(b, n, q0.clone().set(0, 0, 0).crossVectors(b, n)).scale(size).setPosition(q0);
          cups.setMatrixAt(id, m);
        }
      }
    }
  }
  for (let i = 0; i < cups.count; i++) cups.setMatrixAt(i, m.makeScale(0, 0, 0));
  return self;
}

// ------------------------------------------------------------------- whale

export function makeWhale(parts: Parts, U: Uniforms, marks: Doc["marks"]) {
  const swim = /* glsl */ `
  // the flukes beat, the head stays still; the long arms are folded back so that she fits past the window
  float aft = smoothstep(1.2, -6.6, p.x);
  p.y += aft * aft * .85 * sin(uTime * 1.15 + p.x * .34);
  float reach = max(abs(p.z) - 1.05, 0.) * smoothstep(-3.4, -2.6, p.x);
  if (reach > 0.) { p.z = sign(p.z) * (1.05 + reach * .22); p.y -= reach * .62; p.x -= reach * .50; }`;
  const paint = /* glsl */ `
  // laughing lines around the eye, freckles, and the scratches of a long life
  vec2 e = vLocal.xy - vec2(2.86, -.13);
  float r = length(e * vec2(.80, 1.08)), a = atan(e.y, e.x), mottle = soft(vLocal.xy * 11. + vLocal.z * 5.);
  float fold = sin(r * 66. + 2.4 * sin(a * 2. + .6) + mottle * 2.6);
  skin *= 1. - .55 * smoothstep(.1, 1., fold) * exp(-max(r - .20, 0.) * 6.5) * smoothstep(.17, .23, r);
  skin *= .80 + .34 * mottle + .16 * soft(vLocal.xz * 37. + vLocal.y * 21.);
  vec2 s = vec2(dot(vLocal.xy, vec2(.86, .51)), dot(vLocal.xy, vec2(-.51, .86)) + .09 * sin(vLocal.x * 2.3));
  float line = soft(vec2(s.x * .9 + 7., s.y * 46.)) * soft(vLocal.xy * 1.3 + 3.);
  skin = mix(skin, vec3(.30, .40, .48), smoothstep(.66, .86, line) * .34);`;
  const hide = seaMaterial(U, { vertex: swim, paint });
  const root = new THREE.Group();
  root.add(piece(parts, "whale", { sea: hide }));
  const eyeball = eyeMaterial(U, { pupil: [0.4, 0.27], iris: 0.78, inner: "#c98a48", outer: "#4a2a12", white: "#6d7a84" });
  const lids = seaMaterial(U, { paint: "skin *= .75 + .5 * soft(vec2(atan(vLocal.z, vLocal.x) * 3., vLocal.y * 90.));" });
  const eye = piece(parts, "whale-eye-r", { wet: eyeball });
  const lid = piece(parts, "whale-lid-r", { sea: lids });
  // larger than life, because she has something to say with it
  const below = lid.clone();
  for (const o of [eye, lid, below]) o.scale.setScalar(1.75);
  below.rotation.x = Math.PI + 0.62;
  root.add(eye, lid, below, piece(parts, "whale-eye-l", { wet: eyeball }));
  root.traverse((o) => {
    o.renderOrder = 5;
    o.frustumCulled = false;
  });
  root.visible = false;
  const at = v3(marks.whaleEye);
  const d = V();
  let shut = 0;
  return {
    root,
    /** `s` seconds into her visit, which takes 24. */
    update(dt: number, s: number, guest: THREE.Vector3) {
      root.visible = s > 0 && s < 24;
      if (!root.visible) return;
      // she slows down, looks in, and leaves
      const x = s < 8.5 ? -0.42 - 2.35 * (8.5 - s) * smooth(9.5, 4, s) - 0.075 * (8.5 - s) : s < 16.5 ? -0.42 + 0.105 * (s - 8.5) : 0.42 + 0.105 * (s - 16.5) + 0.42 * (s - 16.5) ** 1.95;
      const near = smooth(1, 8, s) * smooth(21, 16, s);
      root.position.set(x - at.x, 1.9 - at.y + 0.10 * Math.sin(s * 0.9) + 0.5 * (1 - near), -4.62 - at.z - 3.2 * (1 - near));
      root.rotation.set(0.05 * Math.sin(s * 0.5), 0.16 * smooth(8, 3, s) - 0.14 * smooth(16, 21, s), 0.03 * Math.sin(s * 0.7));
      root.updateMatrixWorld();
      d.copy(guest).sub(eye.getWorldPosition(V()));
      eye.rotation.set(damp(eye.rotation.x, clamp(-Math.atan2(d.y, d.z), -0.5, 0.5), 3, dt), damp(eye.rotation.y, clamp(Math.atan2(d.x, d.z), -0.6, 0.6), 3, dt), 0, "YXZ");
      const blink = (a: number, slow: number) => smooth(a, a + 0.35 * slow, s) * smooth(a + 1.0 * slow, a + 0.55 * slow, s);
      const want = Math.max(1 - smooth(6.6, 8.2, s) * 0.92, blink(10.6, 1), blink(14.4, 1.35), 0.12);
      shut = damp(shut, want, 14, dt);
      lid.rotation.x = lerp(-0.62, 1.15, shut);
    },
  };
}

// ----------------------------------------------------------- lanternfish

const FISH = 60;

/** A string of small fish with lights on. In the dark they come to the window; when the room is under water they come in, down the chimney. */
export function makeSchool(parts: Parts, U: Uniforms, stove: THREE.Vector3, stoveOut: THREE.Vector3, tree: THREE.Vector3) {
  const indoors = { value: 0 };
  const lights = { value: 6 };
  const group = new THREE.Group();
  const meshes = (parts.get("lanternfish") ?? []).map((p) => {
    const mesh = new THREE.InstancedMesh(p.geometry, p.material === "glow" ? glowMaterial(U, lights) : seaMaterial(U, { indoors, wet: true }), FISH);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    group.add(mesh);
    return mesh;
  });
  const roll = dice(31);
  const spots = Array.from({ length: FISH }, () => [0, -50, 0, 0.17]);
  const tones = Array.from({ length: FISH }, (_, i) => (i % 5 === 0 ? [1, 0.55, 0.16] : [0.16, 0.62, 0.95]));
  const level = { value: 0.55 };
  const halos = haloMesh(U, spots, tones, level, false);
  const spot = halos.geometry.getAttribute("spot") as THREE.InstancedBufferAttribute;
  group.add(halos);
  const quirk = Array.from({ length: FISH }, () => [roll(), roll(), roll()]);
  const heart = V();
  const a = V();
  const b = V();
  const m = new THREE.Matrix4();
  const up = V(0, 1, 0);
  const come = new Float32Array(FISH);

  const outside = (i: number, t: number, out: THREE.Vector3) => {
    const [p, q, r] = quirk[i];
    const w = t * 0.55 - i * 0.085;
    return out.set(1.75 * Math.sin(w) + 0.25 * (p - 0.5), 1.95 + 0.75 * Math.sin(w * 1.7 + 0.6) + 0.22 * (q - 0.5), -5.0 - 0.75 * Math.cos(w) + 0.3 * (r - 0.5));
  };
  /** Seconds since the first fish came out of the stove; `leave` when they have to be back. */
  const inside = (i: number, t: number, leave: number, out: THREE.Vector3) => {
    const [p, q, r] = quirk[i];
    const s = t - i * 0.075;
    const left = leave - t - (FISH - i) * 0.03;
    // round the tree, up and down again
    const h = 0.55 + 2.35 * (0.5 - 0.5 * Math.cos(Math.max(s, 0) * 0.36)) + 0.12 * (p - 0.5);
    const radius = 0.34 + 0.86 * (1 - h / 3.15) + 0.10 * q;
    const w = s * 1.45 + 2.6;
    out.set(tree.x + Math.cos(w) * radius, h, tree.z + Math.sin(w) * radius);
    out.x = Math.min(out.x, 2.99 - 0.05 * r);
    out.z = Math.max(out.z, -3.42 + 0.05 * r);
    // out of the fire, and back into it
    const door = Math.min(s, left);
    const swim = V().copy(stove).addScaledVector(stoveOut, 0.02 + door * 0.55);
    swim.y += 0.14 + 0.28 * Math.max(door, 0) ** 1.4 + 0.03 * Math.sin(s * 7 + p * 6);
    swim.x -= 0.25 * smooth(0.6, 2, door);
    return out.lerpVectors(swim, out.clone(), smooth(0.9, 2.7, door));
  };
  return {
    group,
    heart,
    /** `dark`: they may show themselves outside. `show`: seconds since they were let in, or null. */
    update(dt: number, time: number, dark: boolean, show: number | null, leave: number) {
      let seen = 0;
      heart.set(0, 0, 0);
      indoors.value = show === null ? 0 : 1;
      level.value = show === null ? 0.5 : 0.2;
      lights.value = show === null ? 6 : 3.4;
      for (let i = 0; i < FISH; i++) {
        const want = show === null ? (dark ? 1 : 0) : 0;
        come[i] = damp(come[i], want, want ? 0.55 + 0.5 * quirk[i][0] : 3 + 3 * quirk[i][1], dt);
        let size = 1.05 + 0.4 * quirk[i][2];
        let on: number;
        if (show === null) {
          on = smooth(0.04, 0.4, come[i]);
          const far = 1 - come[i];
          outside(i, time, a);
          outside(i, time + 0.12, b);
          for (const v of [a, b]) {
            v.x += far * 7 * (quirk[i][0] - 0.5);
            v.y += far * 2.2;
            v.z -= far * 9;
          }
          size *= on;
        } else {
          const s = show - i * 0.075;
          const left = leave - show - (FISH - i) * 0.03;
          on = smooth(0, 0.35, s) * smooth(0, 0.35, left);
          inside(i, show, leave, a);
          inside(i, show + 0.06, leave, b);
          if (left < 1) b.lerpVectors(b, a, 0); // heads first, whichever way they go
        }
        spot.setXYZW(i, on > 0.01 ? a.x : 0, on > 0.01 ? a.y : -50, a.z, 0.17 * on + 0.001);
        // built along +X, so that is the way it must look
        const dir = b.sub(a).normalize();
        const side = V().crossVectors(dir, up).normalize();
        const top = V().crossVectors(side, dir);
        m.makeBasis(dir, top, side).scale(V(size, size, size)).setPosition(a);
        for (const mesh of meshes) mesh.setMatrixAt(i, m);
        if (on > 0.5) {
          heart.add(a);
          seen++;
        }
      }
      if (seen) heart.divideScalar(seen);
      group.visible = seen > 0 || come.some((c) => c > 0.02) || show !== null;
      for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
      spot.needsUpdate = true;
      return seen / FISH;
    },
  };
}

// --------------------------------------------------------- small jellyfish

/** They pulse past the window when the lamps are off. */
export function makeJellies(U: Uniforms) {
  const COUNT = 7;
  const g = new THREE.InstancedBufferGeometry();
  const at: number[] = [];
  const idx: number[] = [];
  const NU = 30;
  const NV = 11;
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) at.push(i / NU, j / NV, 0);
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      const v = j * (NU + 1) + i;
      idx.push(v, v + NU + 1, v + 1, v + 1, v + NU + 1, v + NU + 2);
    }
  const STRINGS = 12;
  for (let s = 0; s < STRINGS; s++) {
    const first = at.length / 3;
    for (let k = 0; k <= 14; k++) for (const e of [0, 1]) at.push(s / STRINGS, k / 14, 1 + e);
    for (let k = 0; k < 14; k++) {
      const v = first + k * 2;
      idx.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
    }
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(idx);
  const spot = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4);
  g.setAttribute("spot", spot);
  const roll = dice(5);
  const look = new Float32Array(COUNT * 2).map(() => roll());
  g.setAttribute("look", new THREE.InstancedBufferAttribute(look, 2));
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      name: "small jellies",
      uniforms: U,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
${COMMON}
attribute vec4 spot;
attribute vec2 look;
varying vec3 vPos;
varying vec3 vTone;
varying vec2 vQ;
varying float vKind;
varying vec3 vNormal;
vec3 bell(vec2 q, float beat) {
  float a = q.x * 6.28318, v = q.y;
  float r = sin(v * 1.7) * (1. + .16 * beat * v) * (1. + .03 * cos(a * 8.) * smoothstep(.7, 1., v));
  return vec3(r * cos(a), cos(v * 1.5) * .85 - .12 * beat * v, r * sin(a));
}
void main() {
  float beat = sin(uTime * 2.4 + look.x * 6.28 - position.y * 1.4);
  vKind = position.z; vQ = position.xy;
  vec3 p;
  vNormal = vec3(0., 0., 1.);
  if (vKind < .5) {
    p = bell(position.xy, beat);
    vec3 dx = bell(position.xy + vec2(.01, 0.), beat) - p, dy = bell(position.xy + vec2(0., .01), beat) - p;
    vNormal = normalize(cross(dy, dx) + 1e-6);
  } else {
    float a = position.x * 6.28318, t = position.y, inner = step(.5, fract(position.x * 6.));
    float r = mix(.92, .30, inner);
    p = vec3(r * cos(a), .05 - t * (inner > .5 ? 1.9 : 3.1), r * sin(a));
    p.x += t * .5 * sin(uTime * 2.1 - t * 5. + a * 2. + look.x * 9.);
    p.z += t * .5 * cos(uTime * 1.7 - t * 4. + a * 3.);
    p.x += (vKind - 1.5) * (inner > .5 ? .12 * (1. - t) + .02 : .022);
  }
  float tilt = .35 * sin(uTime * .5 + look.y * 6.);
  p.xy = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p.xy;
  vPos = spot.xyz + p * spot.w * (.75 + .5 * look.y);
  vTone = mix(vec3(.35, .55, 1.), vec3(1., .42, .75), look.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`,
      fragmentShader: /* glsl */ `
${COMMON}
${OUTSIDE}
varying vec3 vPos;
varying vec3 vTone;
varying vec2 vQ;
varying float vKind;
varying vec3 vNormal;
void main() {
  vec3 c;
  if (vKind < .5) {
    float nv = abs(dot(normalize(vNormal), normalize(cameraPosition - vPos)));
    float a = vQ.x * 6.28318;
    vec2 q = vec2(cos(a), sin(a)) * vQ.y;
    float shoes = 0.;
    for (int i = 0; i < 4; i++) { float b = float(i) * 1.5708; shoes = max(shoes, smoothstep(.09, .02, abs(length(q - vec2(cos(b), sin(b)) * .34) - .16))); }
    c = vTone * (.05 + .42 * power(1. - nv, 2.2) + .5 * shoes + .18 * smoothstep(.86, 1., vQ.y) + .10 * power(.5 + .5 * cos(a * 16.), 4.));
  } else c = vTone * .22 * (1. - vQ.y) * (1. - vQ.y);
  float far = max(distance(vPos, cameraPosition) - max(cameraPosition.z + 3.6, 0.), 0.);
  gl_FragColor = glowThroughWater(c * 1.5 * exp(-far * .16), vPos);
}`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 13;
  const come = new Float32Array(COUNT);
  const quirk = Array.from({ length: COUNT }, () => [roll(), roll(), roll()]);
  return {
    mesh,
    update(dt: number, time: number, dark: boolean) {
      let any = false;
      for (let i = 0; i < COUNT; i++) {
        const [p, q, r] = quirk[i];
        come[i] = damp(come[i], dark ? 1 : 0, dark ? 0.28 + 0.25 * r : 2.2, dt);
        const far = 1 - come[i];
        const w = time * 0.07 + i * 0.9;
        spot.setXYZW(
          i,
          1.25 * Math.sin(w * 1.3 + p * 6) + far * 5 * (p - 0.5),
          1.15 + ((i / COUNT) * 1.9 + 0.25 * Math.sin(w * 2.2 + q * 6)) + 0.05 * Math.sin(time * 2.4 + quirk[i][0] * 6.28) + far * 2.5,
          -4.35 - 0.9 * r - 0.25 * Math.sin(w * 1.7) - far * 7,
          (0.1 + 0.07 * q) * smooth(0.05, 0.5, come[i]),
        );
        any ||= come[i] > 0.05;
      }
      spot.needsUpdate = true;
      mesh.visible = any;
    },
  };
}

// -------------------------------------------------------------------- star

/** The one the tree is waiting for. She comes with the water, and she stays. */
export function makeStar(parts: Parts, U: Uniforms, top: THREE.Vector3, stove: THREE.Vector3, stoveOut: THREE.Vector3, tree: THREE.Vector3) {
  const indoors = { value: 1 };
  const self = { value: 0 };
  const material = seaMaterial(U, { indoors, self });
  const body = piece(parts, "star", { sea: material });
  body.position.set(0, 0, 0);
  const root = new THREE.Group();
  root.add(body);
  const level = { value: 0 };
  const halo = haloMesh(U, [[0, 0, 0.02, 0.62], [0, 0, 0.02, 0.22]], [[1, 0.55, 0.16], [1, 0.75, 0.4]], level, false);
  root.add(halo);
  root.visible = false;
  root.scale.setScalar(1.12);
  const yaw = Math.atan2(-top.x, 1.6 - top.z);
  const first = new THREE.CatmullRomCurve3(
    [
      stove.clone().addScaledVector(stoveOut, 0.04).add(V(0, 0.12, 0)),
      stove.clone().addScaledVector(stoveOut, 0.7).add(V(0, 0.32, 0)),
      V(0.75, 1.25, 0.35),
      V(-0.35, 1.75, -0.9),
      V(0.35, 2.25, -2.3),
      V(1.35, 2.7, -2.75),
      V(tree.x + 0.4, 3.0, tree.z + 0.65),
      V(tree.x - 0.12, top.y + 0.28, tree.z + 0.3),
      top.clone(),
    ],
    false,
    "centripetal",
  );
  const again = new THREE.CatmullRomCurve3(
    [top.clone(), top.clone().add(V(-0.25, 0.2, 0.35)), V(0.7, 2.3, -0.7), V(-0.6, 1.7, 0.1), V(-0.4, 1.95, -1.9), V(1.0, 2.7, -2.7), V(tree.x + 0.4, 3.0, tree.z + 0.65), V(tree.x - 0.12, top.y + 0.28, tree.z + 0.3), top.clone()],
    false,
    "centripetal",
  );
  let settled = false;
  let landed = -100;
  return {
    root,
    get settled() {
      return settled;
    },
    get at() {
      return root.position;
    },
    /** `s` runs from 0 to 1 while she is on her way; null when nothing is going on. */
    update(dt: number, time: number, s: number | null) {
      if (s !== null) {
        const k = clamp(s, 0, 1);
        const curve = settled && k < 1 && landed > -50 ? again : first;
        root.visible = k > 0 || settled;
        curve.getPoint(1 - (1 - k) ** 1.5, root.position);
        // cartwheels, slower and slower
        const whirl = (1 - k) ** 1.6;
        root.rotation.set(0.4 * whirl * Math.sin(time), lerp(yaw, yaw + 5 * whirl, 1), 9 * whirl);
        level.value = 0.35 + 0.25 * Math.sin(time * 3) + 0.5 * k;
        self.value = 0.35 + 0.5 * k;
      } else if (settled) {
        root.visible = true;
        const flash = Math.exp(-(time - landed) * 0.7);
        root.position.copy(top);
        root.position.y += 0.004 * Math.sin(time * 1.2);
        root.rotation.set(0, yaw, 0.05 * Math.sin(time * 0.8) + 0.35 * flash * Math.sin((time - landed) * 9));
        level.value = 0.62 + 0.1 * Math.sin(time * 1.3) + 1.6 * flash;
        self.value = 0.55 + 0.08 * Math.sin(time * 1.3) + 1.2 * flash;
      }
    },
    land(time: number) {
      settled = true;
      landed = time;
    },
    /** 1 at the moment she takes her place, then fading. */
    flash: (time: number) => (settled ? Math.exp(-Math.max(time - landed, 0) * 0.7) : 0),
  };
}
