/**
 * The star whale.
 *
 * Built in local space with +x towards the snout. The swimming motion is a
 * travelling wave applied in the vertex shader (and mirrored on the CPU for the
 * eyes, the blowhole and the stardust trail).
 */
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { clamp, GLSL_NOISE, seeded, smooth } from "./noise";
import { MOON_DIR } from "./sky";

const L = 30;
const EYE_S = 0.19;

/** Cross-section radii along the body: [s, halfWidth, up, down] */
const PROFILE: [number, number, number, number][] = [
  [0, 0.05, 0.06, 0.08],
  [0.012, 0.62, 0.36, 0.72],
  [0.04, 1.35, 0.74, 1.5],
  [0.1, 2.2, 1.28, 2.45],
  [0.19, 2.85, 1.95, 3.15],
  [0.3, 3.15, 2.6, 3.4],
  [0.42, 3.05, 2.85, 3.15],
  [0.56, 2.45, 2.45, 2.4],
  [0.7, 1.45, 1.65, 1.45],
  [0.82, 0.72, 1.05, 0.88],
  [0.92, 0.34, 0.66, 0.56],
  [1, 0.2, 0.3, 0.3],
];

function profile(s: number): [number, number, number] {
  let i = 0;
  while (i < PROFILE.length - 2 && s > PROFILE[i + 1][0]) i++;
  const p = [PROFILE[Math.max(0, i - 1)], PROFILE[i], PROFILE[i + 1], PROFILE[Math.min(PROFILE.length - 1, i + 2)]];
  const t = clamp((s - p[1][0]) / (p[2][0] - p[1][0]));
  return [1, 2, 3].map((k) => {
    const m1 = ((p[2][k] - p[0][k]) / Math.max(1e-4, p[2][0] - p[0][0])) * (p[2][0] - p[1][0]);
    const m2 = ((p[3][k] - p[1][k]) / Math.max(1e-4, p[3][0] - p[1][0])) * (p[2][0] - p[1][0]);
    const t2 = t * t;
    const t3 = t2 * t;
    return Math.max(
      0.02,
      (2 * t3 - 3 * t2 + 1) * p[1][k] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p[2][k] + (t3 - t2) * m2,
    );
  }) as [number, number, number];
}

/** A point on the skin: s along the body, a around it (0 = right flank, PI/2 = back). */
function surface(s: number, a: number): THREE.Vector3 {
  const [w, up, down] = profile(s);
  const c = Math.cos(a);
  const si = Math.sin(a);
  let y = Math.sign(si) * Math.abs(si) ** 0.92 * (si >= 0 ? up : down);
  let z = Math.sign(c) * Math.abs(c) ** 0.86 * w;
  // ventral pleats under the throat and belly
  if (si < -0.25 && s < 0.52) {
    const groove = Math.abs(Math.sin(a * 24)) ** 0.35;
    const amount = 0.055 * smooth(-0.25, -0.6, si) * (1 - smooth(0.42, 0.52, s)) * smooth(0.02, 0.08, s);
    const k = 1 - amount * (1 - groove);
    y *= k;
    z *= k;
  }
  // the hump and its little fin
  if (si > 0.9) y += 0.62 * Math.exp(-(((s - 0.655) / 0.022) ** 2)) * ((si - 0.9) / 0.1);
  return new THREE.Vector3(L * (0.5 - s), y, z);
}

interface Part {
  position: number[];
  flap: number[];
  kind: number[];
  index: number[];
}

/** Add a grid surface to the part list. kind: 0 body, 1 flipper, 2 fluke, 3 knob */
function addGrid(part: Part, nu: number, nv: number, fn: (u: number, v: number) => [THREE.Vector3, number], kind: number,
  flip = false) {
  const base = part.position.length / 3;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const [p, flap] = fn(i / nu, j / nv);
      part.position.push(p.x, p.y, p.z);
      part.flap.push(flap);
      part.kind.push(kind);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i;
      const b = a + 1;
      const c = a + nu + 1;
      const d = c + 1;
      if (flip) part.index.push(a, b, c, b, d, c);
      else part.index.push(a, c, b, b, c, d);
    }
  }
}

function whaleGeometry() {
  const part: Part = { position: [], flap: [], kind: [], index: [] };
  // body: rings are denser towards the snout
  addGrid(part, 180, 112, (u, v) => [surface(u ** 1.25, v * Math.PI * 2 - Math.PI / 2), 0], 0, true);

  // the very long flippers, with knobbed leading edges
  for (const side of [-1, 1]) {
    const root = surface(0.31, side > 0 ? -0.62 : Math.PI + 0.62);
    root.z *= 0.9;
    const reach = new THREE.Vector3(-0.66, -0.62, side * 0.43).normalize();
    const chordDir = new THREE.Vector3(1, -0.12, 0).normalize();
    const thickDir = new THREE.Vector3().crossVectors(reach, chordDir).normalize();
    addGrid(part, 56, 24, (u, v) => {
      const a = v * Math.PI * 2;
      const bumps = 1 + 0.14 * Math.max(0, Math.sin(u * 34)) * (Math.cos(a) > 0 ? 1 : 0) * (1 - u * 0.4);
      const chord = 1.5 * (1 - u * 0.55) * Math.sqrt(Math.max(0, 1 - u ** 6)) * (0.7 + 0.3 * Math.sin(Math.min(1, u * 2) * Math.PI * 0.5));
      const p = root
        .clone()
        .addScaledVector(reach, u * 9.2)
        .addScaledVector(chordDir, Math.cos(a) * chord * 0.72 * bumps - u * u * 1.3)
        .addScaledVector(thickDir, Math.sin(a) * 0.3 * (1 - u * 0.75) * Math.sqrt(Math.max(0, 1 - u ** 8)));
      return [p, u];
    }, 1, side < 0);
  }

  // flukes
  for (const side of [-1, 1]) {
    addGrid(part, 40, 20, (u, v) => {
      const a = v * Math.PI * 2;
      const lead = -13.7 - 2.6 * u ** 1.6;
      const trail = -16.5 - 1.5 * u ** 0.7 + 0.75 * Math.exp(-u * u * 60) - 0.09 * Math.abs(Math.sin(u * 26));
      const mid = (lead + trail) / 2;
      const half = ((lead - trail) / 2) * Math.sqrt(Math.max(0, 1 - u ** 7));
      const thick = 0.3 * (1 - u) ** 0.6 + 0.02;
      return [new THREE.Vector3(mid + Math.cos(a) * half, Math.sin(a) * thick + u * u * 0.35, side * u * 5.1), 0];
    }, 2, side > 0);
  }

  // tubercles along the head: low smooth knobs, half sunk into the skin
  const rand = seeded(5);
  const raw = new THREE.IcosahedronGeometry(1, 2);
  raw.deleteAttribute("normal");
  raw.deleteAttribute("uv");
  const knob = mergeVertices(raw);
  const kp = knob.getAttribute("position");
  const ki = knob.getIndex()!;
  const outward = new THREE.Vector3();
  const vertex = new THREE.Vector3();
  for (let i = 0; i < 64; i++) {
    const s = 0.015 + rand() * rand() * 0.2;
    const a = i < 30 ? Math.PI / 2 + (rand() - 0.5) * 1.25 : (rand() < 0.5 ? -0.42 : Math.PI + 0.42) + (rand() - 0.5) * 0.25;
    const c = surface(s, a);
    outward.set(0, c.y, c.z).normalize();
    const r = 0.07 + rand() * 0.08;
    c.addScaledVector(outward, -r * 0.35);
    const base = part.position.length / 3;
    for (let v = 0; v < kp.count; v++) {
      vertex.set(kp.getX(v), kp.getY(v), kp.getZ(v)).multiplyScalar(r);
      vertex.addScaledVector(outward, -0.35 * vertex.dot(outward));
      part.position.push(c.x + vertex.x, c.y + vertex.y, c.z + vertex.z);
      part.flap.push(0);
      part.kind.push(3);
    }
    for (let v = 0; v < ki.count; v++) part.index.push(base + ki.getX(v));
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(part.position, 3));
  g.setAttribute("aFlap", new THREE.Float32BufferAttribute(part.flap, 1));
  g.setAttribute("aKind", new THREE.Float32BufferAttribute(part.kind, 1));
  g.setIndex(part.index);
  g.computeVertexNormals();
  return g;
}

const SWIM = /* glsl */ `
uniform float uPhase, uAmp;
float swimAt(float x){
  float s = clamp((${(L / 2).toFixed(1)} - x) / ${L.toFixed(1)}, 0.0, 1.25);
  return uAmp * (pow(s, 2.3) * sin(uPhase - s * 5.2) * 1.7 + 0.12 * sin(uPhase + 1.2));
}`;

export function swimAt(x: number, phase: number, amp: number) {
  const s = clamp((L / 2 - x) / L, 0, 1.25);
  return amp * (s ** 2.3 * Math.sin(phase - s * 5.2) * 1.7 + 0.12 * Math.sin(phase + 1.2));
}

export interface WhaleShared {
  uTime: { value: number };
  uFlash: { value: THREE.Color };
}

export function createWhale(shared: WhaleShared, geometry?: THREE.BufferGeometry) {
  const uniforms = {
    uTime: shared.uTime,
    uFlash: shared.uFlash,
    uPhase: { value: 0 },
    uAmp: { value: 1 },
    uShow: { value: 1 },
    uSing: { value: 0 },
    uMoon: { value: MOON_DIR },
  };
  const skin = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aFlap, aKind;
      uniform float uTime;
      ${SWIM}
      varying vec3 vLocal; varying vec3 vNormal; varying vec3 vView; varying float vKind;
      void main(){
        vec3 p = position;
        vec3 n = normal;
        p.y += swimAt(p.x);
        float slope = (swimAt(position.x + 0.2) - swimAt(position.x - 0.2)) / 0.4;
        n = normalize(vec3(n.x - slope * n.y, n.y + slope * n.x, n.z));
        // flippers row slowly
        p.y += aFlap * aFlap * sin(uPhase * 0.55 + 1.0) * 1.7;
        p.x += aFlap * aFlap * cos(uPhase * 0.55 + 1.0) * 0.7;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vLocal = position; vKind = aKind;
        vNormal = normalize(mat3(modelMatrix) * n);
        vView = cameraPosition - world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uShow, uSing; uniform vec3 uMoon, uFlash;
      varying vec3 vLocal; varying vec3 vNormal; varying vec3 vView; varying float vKind;
      ${GLSL_NOISE}
      // a scatter of stars with soft halos
      float stars(vec3 p, float scale, float share){
        vec3 q = p * scale;
        vec3 cell = floor(q);
        float h = hash13(cell);
        if (h > share) return 0.0;
        vec3 c = cell + 0.25 + 0.5 * vec3(hash13(cell + 1.7), hash13(cell + 3.1), hash13(cell + 5.3));
        float d = length(q - c);
        float tw = 0.6 + 0.4 * sin(uTime * (1.2 + h * 40.0) + h * 700.0);
        return (smoothstep(0.16, 0.02, d) * 1.6 + exp(-d * d * 16.0) * smoothstep(0.25, 0.05, d) * 0.45) * tw;
      }
      void main(){
        float grain = fbm(vLocal * 0.55);
        if (uShow < 0.995) {
          float cut = fbm(vLocal * 0.33 + 7.0) * 1.35 - 0.12 + (vLocal.x + 16.0) * -0.004;
          if (cut > uShow * 1.25) discard;
        }
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vView);
        if (dot(n, v) < 0.0) n = -n;
        float height = vLocal.y / 2.8;
        float belly = smoothstep(0.05, -0.55, height + (grain - 0.45) * 0.8);
        if (vKind > 0.5 && vKind < 1.5) belly = smoothstep(0.35, 0.62, fbm(vLocal * 0.9));
        vec3 back = mix(vec3(0.006, 0.014, 0.052), vec3(0.018, 0.042, 0.115), grain);
        vec3 pale = mix(vec3(0.11, 0.19, 0.34), vec3(0.3, 0.4, 0.56), fbm(vLocal * 1.3));
        vec3 base = mix(back, pale, belly);
        // grooves of the throat
        float a = atan(vLocal.y, vLocal.z);
        float pleat = smoothstep(0.0, 0.32, abs(sin(a * 24.0)));
        float front = smoothstep(-2.0, 3.0, vLocal.x) * step(vKind, 0.5);
        base *= mix(1.0, 0.45 + 0.55 * pleat, belly * front);
        // the long line of her mouth
        if (vKind < 0.5 && vLocal.x > 7.4) {
          float mouth = -0.35 - 1.15 * smoothstep(14.8, 9.0, vLocal.x) + 0.55 * smoothstep(9.0, 7.4, vLocal.x);
          base *= 1.0 - 0.8 * smoothstep(0.13, 0.02, abs(vLocal.y - mouth)) * smoothstep(7.4, 8.8, vLocal.x);
        }

        if (vKind < 0.5) {
          vec2 e = vec2(vLocal.x - ${EYE_OFFSET.x.toFixed(3)}, (vLocal.y - (${EYE_OFFSET.y.toFixed(3)})) * 1.3);
          float d = length(e) + 0.09 * (fbm(vLocal * 2.3) - 0.5);
          base *= 1.0 - 0.6 * smoothstep(0.95, 0.45, d);
          float crease = smoothstep(0.075, 0.0, abs(d - 0.82)) + 0.7 * smoothstep(0.065, 0.0, abs(d - 1.12))
                       + 0.4 * smoothstep(0.055, 0.0, abs(d - 1.45));
          // only as folds above and below the eye, not as rings around it
          base *= 1.0 - 0.4 * crease * smoothstep(0.35, 0.95, abs(e.y) / max(length(e), 0.001));
        }

        float wrap = max(0.0, dot(n, uMoon) * 0.62 + 0.38);
        vec3 col = base * (0.55 + 1.75 * wrap);
        col += base * vec3(2.3, 1.15, 0.55) * max(0.0, -n.y) * 0.75; // town light from below
        col += base * uFlash * 3.0;
        vec3 h = normalize(uMoon + v);
        col += vec3(0.25, 0.34, 0.55) * pow(max(dot(n, h), 0.0), 40.0) * 0.8;

        float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.2) * (vKind > 2.5 ? 0.12 : 1.0);
        vec3 aura = mix(vec3(0.08, 0.72, 0.95), vec3(0.48, 0.2, 1.0), smoothstep(-0.4, 0.8, n.y + 0.4 * sin(vLocal.x * 0.16 + uTime * 0.4)));
        col += aura * rim * (1.15 + uSing * 1.3);
        col += uFlash * rim * 0.9;

        // constellations in her skin, thickest along the flank
        float flank = exp(-pow((height - 0.28) * 1.9, 2.0)) + 0.18;
        float s1 = stars(vLocal, 1.55, 0.13) * flank;
        float s2 = stars(vLocal + 31.0, 0.62, 0.16) * flank * 1.5;
        col += vec3(0.6, 0.93, 1.0) * s1 * (1.2 + uSing) + vec3(1.0, 0.86, 0.55) * s2 * 1.5;
        // running lights along two lines
        if (vKind < 2.5) {
          float line1 = exp(-pow((vLocal.y - 0.45 - 0.35 * sin(vLocal.x * 0.24)) * 9.0, 2.0));
          float pulse = pow(0.5 + 0.5 * sin(vLocal.x * 0.9 + uTime * (2.0 + uSing * 5.0)), 6.0);
          col += vec3(0.2, 0.9, 1.0) * line1 * (0.1 + pulse * (0.9 + uSing * 2.0)) * smoothstep(-13.0, -6.0, vLocal.x) * smoothstep(11.0, 5.0, vLocal.x);
          float tips = vKind > 0.5 ? smoothstep(0.8, 1.0, abs(vLocal.z) / 5.1) : 0.0;
          col += vec3(0.25, 0.85, 1.0) * tips * 0.8;
        }
        // shimmering edge while she forms out of the cloud
        if (uShow < 0.995) {
          float cut = fbm(vLocal * 0.33 + 7.0) * 1.35 - 0.12 + (vLocal.x + 16.0) * -0.004;
          col += vec3(0.5, 0.95, 1.2) * 3.0 * smoothstep(0.12, 0.0, uShow * 1.25 - cut);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });

  const body = new THREE.Mesh(geometry ?? whaleGeometry(), skin);
  body.frustumCulled = false;
  const group = new THREE.Group();
  group.add(body);

  /* ---- eyes ---- */
  const eyeMaterial = () =>
    new THREE.ShaderMaterial({
      uniforms: { uGaze: { value: new THREE.Vector3(0, 0, 1) }, uMoon: { value: MOON_DIR }, uShow: uniforms.uShow },
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vWN; varying vec3 vView;
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.0);
          vN = normalize(position);
          vWN = normalize(mat3(modelMatrix) * normal);
          vView = cameraPosition - w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uGaze, uMoon; uniform float uShow; varying vec3 vN; varying vec3 vWN; varying vec3 vView;
        ${GLSL_NOISE}
        void main(){
          if (uShow < 0.55) discard;
          float d = acos(clamp(dot(normalize(vN), normalize(uGaze)), -1.0, 1.0));
          vec3 col = vec3(0.10, 0.13, 0.19);                       // the little white around
          if (d < 0.82) {
            vec3 n = normalize(vN);
            float fibres = vnoise(cross(normalize(uGaze), n) * 26.0);
            col = mix(vec3(1.25, 0.66, 0.16), vec3(0.16, 0.42, 0.5), smoothstep(0.34, 0.72, d)) * (0.55 + 0.75 * fibres);
            col *= 1.0 - 0.75 * smoothstep(0.7, 0.82, d);
          }
          if (d < 0.37) col = vec3(0.003, 0.005, 0.012);           // pupil
          vec3 wn = normalize(vWN);
          vec3 v = normalize(vView);
          col += vec3(1.0, 0.95, 0.85) * pow(max(dot(wn, normalize(normalize(vec3(-0.4, 0.7, 0.6)) + v)), 0.0), 90.0) * 3.0;
          col += vec3(0.5, 0.75, 1.0) * pow(max(dot(wn, normalize(uMoon + v)), 0.0), 240.0) * 2.0;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
  const lidMaterial = new THREE.ShaderMaterial({
    uniforms: { uShow: uniforms.uShow, uMoon: { value: MOON_DIR } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vView;
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal); vView = cameraPosition - w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uShow; uniform vec3 uMoon; varying vec3 vN; varying vec3 vView;
      void main(){
        if (uShow < 0.55) discard;
        vec3 n = normalize(vN);
        float rim = pow(1.0 - abs(dot(n, normalize(vView))), 2.5);
        float wrap = max(0.0, dot(n, uMoon) * 0.62 + 0.38);
        gl_FragColor = vec4(vec3(0.02, 0.036, 0.085) * (0.55 + 1.75 * wrap) + vec3(0.1, 0.5, 0.75) * rim * 0.16, 1.0);
      }`,
  });

  const eyeRadius = 0.46;
  const eyes = [-1, 1].map((side) => {
    const angle = side > 0 ? -0.13 : Math.PI + 0.13;
    const skinPoint = surface(EYE_S, angle);
    const holder = new THREE.Group();
    holder.position.set(skinPoint.x, skinPoint.y, skinPoint.z - side * 0.22);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(eyeRadius, 40, 32), eyeMaterial());
    const upper = new THREE.Mesh(
      new THREE.SphereGeometry(eyeRadius * 1.07, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      lidMaterial,
    );
    const lower = new THREE.Mesh(
      new THREE.SphereGeometry(eyeRadius * 1.07, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      lidMaterial,
    );
    holder.add(ball, upper, lower);
    group.add(holder);
    return { holder, ball, upper, lower, side, rest: holder.position.clone() };
  });

  let blinkAt = 3;
  let blink = 0;
  const gaze = new THREE.Vector3();
  const local = new THREE.Vector3();

  return {
    group,
    geometry: body.geometry,
    uniforms,
    /** Animate the swim, the eyes and the blinking. */
    update(dt: number, time: number, viewer: THREE.Vector3 | null, speed: number) {
      uniforms.uPhase.value += dt * speed;
      const phase = uniforms.uPhase.value;
      const amp = uniforms.uAmp.value;
      if (time > blinkAt) {
        blink = 0.42;
        blinkAt = time + 3.5 + Math.random() * 4;
      }
      blink = Math.max(0, blink - dt);
      const closed = blink > 0 ? Math.sin((1 - blink / 0.42) * Math.PI) : 0;
      for (const eye of eyes) {
        eye.holder.position.y = eye.rest.y + swimAt(eye.rest.x, phase, amp);
        eye.upper.rotation.x = -eye.side * (0.95 - closed * 0.95);
        eye.lower.rotation.x = eye.side * (0.78 - closed * 0.78);
        eye.holder.updateWorldMatrix(true, false);
        const out = new THREE.Vector3(0.12, 0.02, eye.side).normalize();
        if (viewer) {
          local.copy(viewer);
          eye.holder.worldToLocal(local).normalize();
          // she can only turn her eye so far
          gaze.copy(local.dot(out) > 0.55 ? local : out.clone().lerp(local, 0.35).normalize());
        } else gaze.copy(out);
        (eye.ball.material as THREE.ShaderMaterial).uniforms.uGaze.value.lerp(gaze, Math.min(1, dt * 5)).normalize();
      }
    },
    /** World position of a point on the body, including the swim wave. */
    pointAt(s: number, angle: number, out: THREE.Vector3) {
      const p = surface(s, angle);
      p.y += swimAt(p.x, uniforms.uPhase.value, uniforms.uAmp.value);
      return out.copy(p).applyMatrix4(group.matrixWorld);
    },
    local(x: number, y: number, z: number, out: THREE.Vector3) {
      return out.set(x, y + swimAt(x, uniforms.uPhase.value, uniforms.uAmp.value), z).applyMatrix4(group.matrixWorld);
    },
  };
}

export type Whale = ReturnType<typeof createWhale>;

/** Where the eye sits relative to the whale's middle, for lining up a visit. */
export const EYE_OFFSET = surface(EYE_S, Math.PI + 0.13);
