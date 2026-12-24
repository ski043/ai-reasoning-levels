// Ottoline, the Night Porter: a very large, very old octopus, and the thirty
// seconds she spends at your window after you ring.
//
// Choreography is a pure function of `clock`, the seconds since the bell.
import * as THREE from "three";
import { OCEAN, seaMaterial } from "./glsl";
import { glowTexture } from "./textures";

export type Cue = "rumble" | "arrive" | "press" | "hello" | "knock1" | "knock2" | "reach" | "send" | "pearl" | "flush" | "bye" | "ink" | "done";

const WIN = new THREE.Vector3(0, 1.85, -4.38);
const EYE = new THREE.Vector3(0.22, 1.98, -5.28);
const HEAD = new THREE.Vector3(0.62, 1.88, -6.2);
const EYE_R = 0.55;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ease = (a: number, b: number, t: number) => {
  const k = clamp01((t - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const bump = (a: number, b: number, c: number, d: number, t: number) => ease(a, b, t) * (1 - ease(c, d, t));

const skinUniforms = {
  uFlush: { value: 0 }, // a wave of colour
  uShine: { value: 1 },
};

/** Skin that is never quite one colour. */
function skin(sucker: boolean) {
  return seaMaterial({
    uniforms: { ...skinUniforms, uSucker: { value: sucker ? 1 : 0 } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aSkin;
      attribute float aUnder;
      varying vec3 vPos, vNormal, vSkin;
      varying float vUnder;
      void main() {
        vec4 world = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          world = instanceMatrix * world;
          n = mat3(instanceMatrix) * n;
          vSkin = position * 0.4 + instanceMatrix[3].xyz;
          vUnder = 1.0;
        #else
          vSkin = aSkin;
          vUnder = aUnder;
        #endif
        world = modelMatrix * world;
        vPos = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      ${OCEAN}
      uniform float uFlush, uShine, uSucker;
      varying vec3 vPos, vNormal, vSkin;
      varying float vUnder;
      void main() {
        vec3 n = normalize(vNormal);
        if (!gl_FrontFacing) n = -n;
        vec3 q = vSkin * 3.4;
        float e = 0.08;
        float h = noise3(q * 2.6);
        vec3 grad = vec3(noise3(q * 2.6 + vec3(e, 0, 0)) - h, noise3(q * 2.6 + vec3(0, e, 0)) - h, noise3(q * 2.6 + vec3(0, 0, e)) - h) / e;
        n = normalize(n - (grad - n * dot(grad, n)) * 0.32 * (1.0 - uSucker));

        float mottle = fbm3(q * 0.9);
        float drift = fbm3(q * 0.55 + vec3(0.0, uTime * 0.12, 0.0));
        vec3 col = mix(vec3(0.16, 0.012, 0.035), vec3(0.72, 0.13, 0.075), smoothstep(0.34, 0.66, mottle));
        col = mix(col, vec3(0.95, 0.42, 0.2), smoothstep(0.55, 0.75, drift) * 0.6);
        float freckle = smoothstep(0.64, 0.72, noise3(q * 4.4));
        col = mix(col, vec3(0.08, 0.0, 0.03), freckle * 0.75);
        // chromatophores: colour running across the skin
        float wave = 0.5 + 0.5 * sin(vSkin.y * 3.1 + vSkin.x * 2.0 - uTime * 3.4 + mottle * 7.0);
        col = mix(col, vec3(0.95, 0.72, 0.62), uFlush * smoothstep(0.55, 0.95, wave));
        vec3 pale = vec3(0.86, 0.5, 0.45);
        col = mix(col, pale * (0.75 + mottle * 0.5), max(smoothstep(0.45, 0.95, vUnder) * 0.55, uSucker));

        vec3 v = normalize(cameraPosition - vPos);
        vec3 toRoom = vec3(0.0, 2.2, -2.6) - vPos;
        float rd = length(toRoom);
        float roomWrap = clamp(dot(n, toRoom / rd) * 0.65 + 0.35, 0.0, 1.0);
        vec3 lit = col * vec3(1.0, 0.68, 0.42) * roomWrap * uRoomLight * 3.4 / (1.0 + rd * rd * 0.16);
        lit += col * (waterLight(vPos, n) * 0.6 + vec3(0.03, 0.09, 0.12) * (0.6 + 0.4 * n.y));
        float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        lit += vec3(0.05, 0.3, 0.45) * rim * 0.55;
        vec3 halfway = normalize(v + normalize(vec3(-0.25, 0.8, 0.5)));
        lit += vec3(0.6, 0.85, 1.0) * pow(max(dot(n, halfway), 0.0), 60.0) * 0.35;
        // rows of living lamps
        float spots = smoothstep(0.76, 0.84, noise3(vSkin * 7.0)) * (1.0 - smoothstep(0.2, 0.6, vUnder)) * (1.0 - uSucker);
        float pulse = 0.55 + 0.45 * sin(uTime * 2.2 - vSkin.y * 2.0 - vSkin.x);
        lit += mix(vec3(0.1, 0.95, 0.85), vec3(0.35, 0.45, 1.0), mottle) * spots * pulse * uShine * 1.25;
        gl_FragColor = vec4(waterFog(lit, vPos), 1.0);
      }`,
  });
}

// ---------------------------------------------------------------------------
// Head and mantle: one seamless surface around a few soft spheres
// ---------------------------------------------------------------------------

function headGeometry() {
  const rel = (v: THREE.Vector3) => v.clone().sub(HEAD);
  const blobs: [THREE.Vector3, THREE.Vector3][] = [
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.82, 0.88, 0.8)],
    [new THREE.Vector3(0.85, 1.25, -0.9), new THREE.Vector3(1.25, 1.5, 1.2)],
    [new THREE.Vector3(1.35, 2.0, -1.55), new THREE.Vector3(0.95, 1.1, 0.95)],
    [rel(EYE).add(new THREE.Vector3(0.04, 0, -0.2)), new THREE.Vector3(0.66, 0.66, 0.52)],
    [new THREE.Vector3(0.95, -0.05, 0.3), new THREE.Vector3(0.48, 0.48, 0.48)],
    [new THREE.Vector3(0.1, -0.75, -0.05), new THREE.Vector3(0.72, 0.6, 0.66)],
  ];
  const sdf = (p: THREE.Vector3) => {
    let d = 1e9;
    for (const [c, r] of blobs) {
      const x = (p.x - c.x) / r.x;
      const y = (p.y - c.y) / r.y;
      const z = (p.z - c.z) / r.z;
      const e = (Math.hypot(x, y, z) - 1) * Math.min(r.x, r.y, r.z);
      const k = 0.3;
      const m = clamp01(0.5 + (0.5 * (d - e)) / k);
      d = d * (1 - m) + e * m - k * m * (1 - m);
    }
    return d;
  };
  const geo = new THREE.SphereGeometry(1, 144, 112);
  const pos = geo.attributes.position;
  const dir = new THREE.Vector3();
  const p = new THREE.Vector3();
  const inner = new THREE.Vector3(0.35, 0.45, -0.4);
  const skinAttr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    dir.fromBufferAttribute(pos, i).normalize();
    // walk in from far away until we touch the surface
    let t = 4.6;
    for (let s = 0; s < 80; s++) {
      const d = sdf(p.copy(inner).addScaledVector(dir, t));
      if (d < 0.004) break;
      t -= Math.max(0.01, d * 0.75);
      if (t < 0.1) break;
    }
    p.copy(inner).addScaledVector(dir, t);
    const wart = Math.sin(p.x * 9.1) * Math.sin(p.y * 7.7) * Math.sin(p.z * 8.3);
    p.addScaledVector(dir, Math.max(0, wart) * 0.05);
    pos.setXYZ(i, p.x, p.y, p.z);
    skinAttr.set([p.x, p.y, p.z], i * 3);
  }
  geo.computeVertexNormals();
  geo.setAttribute("aSkin", new THREE.BufferAttribute(skinAttr, 3));
  geo.setAttribute("aUnder", new THREE.BufferAttribute(new Float32Array(pos.count), 1));
  return geo;
}

/** Folds of skin around the eye. */
function lidRing() {
  const geo = new THREE.TorusGeometry(0.5, 0.13, 28, 160);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const a = Math.atan2(y, x);
    const cx = Math.cos(a) * 0.5;
    const cy = Math.sin(a) * 0.5;
    // a heavy brow above, a thin lid below, and creases all the way round
    const fat = 0.85 + 0.5 * Math.max(0, Math.sin(a)) + 0.12 * Math.sin(a * 7 + 1) * Math.sin(a * 3);
    const wrinkle = 1 + 0.1 * Math.sin(a * 23 + z * 9) + 0.07 * Math.sin(a * 41 - z * 17);
    x = cx + (x - cx) * fat * wrinkle;
    y = cy + (y - cy) * fat * wrinkle;
    z = z * fat * wrinkle - 0.06 * Math.max(0, -Math.sin(a));
    pos.setXYZ(i, x * 1.07, y * 0.97, z);
  }
  geo.computeVertexNormals();
  const s = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) s.set([pos.getX(i) + 3, pos.getY(i), pos.getZ(i)], i * 3);
  geo.setAttribute("aSkin", new THREE.BufferAttribute(s, 3));
  geo.setAttribute("aUnder", new THREE.BufferAttribute(new Float32Array(pos.count), 1));
  return geo;
}

function eyeMaterial() {
  return seaMaterial({
    uniforms: {
      uOpen: { value: 0 },
      uDilate: { value: 0.2 },
      uCenter: { value: new THREE.Vector3() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos, vNormal, vEye;
      void main() {
        vEye = normalize(position);
        vec4 world = modelMatrix * vec4(position, 1.0);
        vPos = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      ${OCEAN}
      uniform float uOpen, uDilate;
      uniform vec3 uCenter;
      varying vec3 vPos, vNormal, vEye;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vPos);
        float ang = acos(clamp(vEye.z, -1.0, 1.0));
        float theta = atan(vEye.y, vEye.x);
        float iris = smoothstep(0.8, 0.77, ang);
        float streak = fbm3(vec3(cos(theta) * 9.0, sin(theta) * 9.0, ang * 3.0));
        vec3 gold = mix(vec3(1.0, 0.72, 0.16), vec3(0.62, 0.2, 0.02), smoothstep(0.2, 0.85, ang));
        gold *= (0.2 + streak * streak * 2.2) * 0.72;
        gold += vec3(0.5, 0.42, 0.15) * smoothstep(0.62, 0.8, noise3(vEye * 28.0)) * 0.6;
        vec3 sclera = vec3(0.1, 0.025, 0.02) + vec3(0.35, 0.2, 0.05) * smoothstep(0.7, 0.85, noise3(vEye * 16.0));
        vec3 col = mix(sclera, gold, iris);
        col *= 1.0 - 0.7 * smoothstep(0.08, 0.0, abs(ang - 0.77));
        // the octopus pupil: a level bar with rounded ends
        vec2 q = vEye.xy;
        float halfW = 0.36;
        float halfH = 0.062 + uDilate * 0.14;
        float d = length(vec2(max(abs(q.x) - (halfW - halfH), 0.0), q.y - 0.02 * cos(q.x * 9.0))) - halfH;
        float pupil = smoothstep(0.012, -0.012, d) * step(0.0, vEye.z);
        col = mix(col, vec3(0.004, 0.006, 0.01), pupil);
        col += vec3(0.6, 0.35, 0.05) * smoothstep(0.05, 0.0, abs(d - 0.02)) * 0.5 * step(0.0, vEye.z);

        float wrap = clamp(dot(n, normalize(vec3(-0.2, 0.55, 0.8))) * 0.6 + 0.45, 0.0, 1.0);
        vec3 lit = col * (vec3(1.0, 0.8, 0.6) * (0.45 + uRoomLight * 0.75) * wrap + vec3(0.1, 0.3, 0.42) + uGlow * 0.08);
        lit += col * iris * (1.0 - pupil) * 0.1; // she shines a little on her own

        // the porthole and the floodlamp, mirrored in the cornea
        vec3 r = reflect(-v, n);
        vec3 toWin = vec3(-1.25, 2.9, -4.3) - vPos; // up and to one side, clear of the pupil
        float c = dot(r, normalize(toWin));
        vec3 warm = mix(vec3(0.25, 0.55, 0.8), vec3(1.0, 0.72, 0.42), clamp(uRoomLight, 0.0, 1.0));
        lit += warm * smoothstep(0.962, 0.972, c) * (1.0 - 0.6 * smoothstep(0.984, 0.989, c)) * 0.7;
        lit += vec3(0.9, 1.0, 1.0) * pow(max(dot(r, normalize(vec3(-0.35, 0.7, 0.6))), 0.0), 140.0) * 2.0;

        // eyelids
        vec2 face = (vPos.xy - uCenter.xy) / ${EYE_R.toFixed(2)};
        float upper = mix(-0.04, 0.96, uOpen) - face.x * face.x * 0.42 * uOpen - face.x * face.x * 0.12;
        float lower = -mix(0.04, 0.86, uOpen) + face.x * face.x * 0.36 * uOpen;
        float lid = max(smoothstep(-0.012, 0.012, face.y - upper), smoothstep(-0.012, 0.012, lower - face.y));
        float crease = fbm3(vec3(face * 4.0, face.y * 9.0));
        vec3 lidCol = mix(vec3(0.2, 0.02, 0.04), vec3(0.62, 0.14, 0.08), crease);
        lidCol *= waterLight(vPos, n) * 0.8 + vec3(1.0, 0.68, 0.42) * uRoomLight * wrap * 0.9 + vec3(0.05, 0.12, 0.16);
        float margin = smoothstep(0.075, 0.0, abs(face.y - upper)) + smoothstep(0.075, 0.0, abs(face.y - lower));
        lit *= 1.0 - 0.6 * margin;
        lit = mix(lit, lidCol * (1.0 - 0.55 * margin), lid);
        gl_FragColor = vec4(waterFog(lit, vPos), 1.0);
      }`,
  });
}

// ---------------------------------------------------------------------------
// Arms
// ---------------------------------------------------------------------------

const SEGMENTS = 90;
const SIDES = 16;
const SUCKERS_PER_ROW = 30;

/** Where an arm lies on the glass, in metres from the centre of the porthole. */
const PRESS: ([number, number][] | null)[] = [
  [[-2.0, -0.95], [-1.4, -0.62], [-1.06, -0.02], [-1.14, 0.56], [-0.8, 0.7]],
  [[-1.25, -1.9], [-0.86, -1.16], [-0.62, -0.78], [-0.18, -0.82], [-0.2, -1.12]],
  [[0.05, -2.05], [0.45, -1.3], [0.92, -0.95], [1.22, -0.42], [0.92, -0.3]],
  [[2.25, -0.55], [1.65, 0.12], [1.3, 0.62], [0.88, 1.08], [0.62, 0.86]],
  [[-1.55, 2.05], [-1.1, 1.3], [-0.62, 0.98], [-0.18, 1.14], [-0.34, 1.42]],
  null,
  null,
  null,
];

interface Arm {
  index: number;
  angle: number;
  geo: THREE.BufferGeometry;
  points: THREE.Vector3[];
  curve: THREE.CatmullRomCurve3;
  centers: THREE.Vector3[];
  unders: THREE.Vector3[];
}

const radiusAt = (s: number, thick: number) => thick * (Math.pow(1 - s, 0.9) * 0.93 + 0.07);

function buildArm(index: number): Arm {
  const geo = new THREE.BufferGeometry();
  const count = (SEGMENTS + 1) * (SIDES + 1);
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const skinAttr = new Float32Array(count * 3);
  const under = new Float32Array(count);
  const indices: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    for (let j = 0; j <= SIDES; j++) {
      const k = i * (SIDES + 1) + j;
      const a = (j / SIDES) * Math.PI * 2;
      skinAttr.set([Math.cos(a) * 0.22 + index * 2.3, (i / SEGMENTS) * 4.4, Math.sin(a) * 0.22], k * 3);
      under[k] = Math.max(0, Math.cos(a));
      if (i < SEGMENTS && j < SIDES) indices.push(k, k + 1, k + SIDES + 1, k + 1, k + SIDES + 2, k + SIDES + 1);
    }
  }
  geo.setAttribute("aSkin", new THREE.BufferAttribute(skinAttr, 3));
  geo.setAttribute("aUnder", new THREE.BufferAttribute(under, 1));
  geo.setIndex(indices);
  const points = Array.from({ length: 7 }, () => new THREE.Vector3());
  return {
    index,
    angle: (index / 8) * Math.PI * 2,
    geo,
    points,
    curve: new THREE.CatmullRomCurve3(points, false, "centripetal"),
    centers: Array.from({ length: SEGMENTS + 1 }, () => new THREE.Vector3()),
    unders: Array.from({ length: SEGMENTS + 1 }, () => new THREE.Vector3()),
  };
}

function suckerGeometry() {
  const profile = [[0.001, 0.12], [0.3, 0.1], [0.45, 0.2], [0.62, 0.44], [0.86, 0.5], [1.02, 0.34], [1.0, 0.0], [0.8, -0.2]].map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(profile.reverse(), 18);
  geo.computeVertexNormals();
  geo.setAttribute("aSkin", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
  geo.setAttribute("aUnder", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count), 1));
  return geo;
}

function inkCloud(glow: THREE.Texture) {
  const count = 160;
  const geo = new THREE.BufferGeometry();
  const dirs = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(0.35 + Math.random() * 0.9);
    dirs.set(v.toArray(), i * 3);
  }
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const layer = (color: string, size: number, blending: THREE.Blending) => {
    const m = new THREE.PointsMaterial({ map: glow, color, size, transparent: true, depthWrite: false, blending, opacity: 0 });
    const p = new THREE.Points(geo, m);
    p.frustumCulled = false;
    return p;
  };
  const dark = layer("#05030c", 1.5, THREE.NormalBlending);
  const sparks = layer("#63e9ff", 0.09, THREE.AdditiveBlending);
  const group = new THREE.Group();
  group.add(dark, sparks);
  return {
    group,
    set(age: number, origin: THREE.Vector3) {
      group.visible = age > 0 && age < 6;
      if (!group.visible) return;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const spread = 3.1 * (1 - Math.exp(-age * 1.1));
      for (let i = 0; i < count; i++) {
        pos.setXYZ(
          i,
          origin.x + dirs[i * 3] * spread + Math.sin(age * 1.3 + i) * 0.12,
          origin.y + dirs[i * 3 + 1] * spread * 0.8 + age * 0.12,
          origin.z + dirs[i * 3 + 2] * spread * 0.35,
        );
      }
      pos.needsUpdate = true;
      (dark.material as THREE.PointsMaterial).opacity = 0.75 * Math.min(1, age * 2) * clamp01(1 - (age - 2) / 4);
      (sparks.material as THREE.PointsMaterial).opacity = Math.min(1, age * 2) * clamp01(1 - age / 5);
    },
  };
}

export function createPorter(onCue: (cue: Cue) => void) {
  const group = new THREE.Group();
  group.visible = false;
  const skinMat = skin(false);
  const body = new THREE.Group(); // head, lids and eye move together
  group.add(body);

  const head = new THREE.Mesh(headGeometry(), skinMat);
  head.position.copy(HEAD);
  body.add(head);

  const ring = new THREE.Mesh(lidRing(), skinMat);
  ring.position.copy(EYE).add(new THREE.Vector3(0, 0, 0.27));
  body.add(ring);

  const eyeMat = eyeMaterial();
  const eye = new THREE.Mesh(new THREE.SphereGeometry(EYE_R, 96, 64), eyeMat);
  eye.position.copy(EYE);
  body.add(eye);

  const arms = Array.from({ length: 8 }, (_, i) => buildArm(i));
  for (const arm of arms) {
    const m = new THREE.Mesh(arm.geo, skinMat);
    m.frustumCulled = false;
    group.add(m);
  }
  const suckers = new THREE.InstancedMesh(suckerGeometry(), skin(true), 8 * SUCKERS_PER_ROW * 2);
  suckers.frustumCulled = false;
  group.add(suckers);

  const glow = glowTexture();
  const ink = inkCloud(glow);
  group.add(ink.group);
  const gift = new THREE.Group();
  gift.add(new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 16), new THREE.MeshBasicMaterial({ color: "#eafffb" })));
  const giftHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: "#7ff5e4", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  giftHalo.scale.setScalar(0.7);
  gift.add(giftHalo);
  gift.visible = false;
  group.add(gift);

  // ---- state ----
  let clock = -1;
  let fired = new Set<Cue>();
  const offset = new THREE.Vector3();
  const tmp = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), t: new THREE.Vector3(), side: new THREE.Vector3(), under: new THREE.Vector3() };
  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const eyeAim = new THREE.Quaternion();
  const marks: { x: number; y: number; r: number }[] = [];

  /** Seconds after the bell at which each thing happens. */
  const at: [number, Cue][] = [
    [0, "rumble"],
    [2.2, "arrive"],
    [11.3, "hello"],
    [14.2, "knock1"],
    [14.95, "knock2"],
    [17.6, "reach"],
    [20.2, "send"],
    [21.5, "pearl"],
    [22.4, "flush"],
    [24.6, "bye"],
    [26.2, "ink"],
    [31, "done"],
  ];
  const pressAt = [8.2, 9.0, 8.6, 9.6, 10.1];

  function placeArm(arm: Arm, t: number, time: number) {
    const i = arm.index;
    const crown = tmp.a.set(HEAD.x + Math.cos(arm.angle) * 0.55 - 0.1, HEAD.y - 0.72 + Math.sin(arm.angle) * 0.3, HEAD.z + Math.sin(arm.angle) * 0.5 + 0.05).add(offset);
    const out = tmp.b.set(Math.cos(arm.angle), Math.sin(arm.angle) * 0.55, Math.sin(arm.angle) * 0.35);
    const press = PRESS[i];
    let reach = 0;
    if (press) {
      reach = ease(pressAt[i] - 1.7, pressAt[i] + 0.3, t) * (1 - ease(24.4 + i * 0.25, 26.4 + i * 0.25, t));
    }
    const give = i === 0 ? bump(17.4, 19.6, 20.6, 22.2, t) : 0;
    const knock = i === 4 ? knockLift(t) : 0;
    for (let k = 0; k < 7; k++) {
      const s = k / 6;
      const p = arm.points[k];
      // trailing and curling in the current
      const wave = time * (0.9 + (i % 3) * 0.15) + i * 1.9 - s * 4.2;
      p.copy(crown)
        .addScaledVector(out, s * 2.5 + Math.sin(wave) * 0.35 * s)
        .add(tmp.c.set(Math.sin(wave * 0.8) * 0.45 * s, -s * s * 1.7 + Math.cos(wave) * 0.4 * s, Math.cos(wave * 0.7) * 0.4 * s - s * 0.6));
      p.z = Math.min(p.z, -4.95);
      if (press && reach > 0) {
        const goal = tmp.c;
        if (k === 0) goal.copy(crown);
        // the upper arm swings out wide, behind, before reaching forward to the glass
        else if (k === 1) goal.set(press[0][0] * 1.05 + Math.sin(time * 0.8 + i) * 0.18, WIN.y + press[0][1] * 0.95 + Math.cos(time * 0.7 + i * 2) * 0.18, -6.15);
        else {
          let [x, y] = press[k - 2];
          if (give > 0) {
            // the gift arm swings off to the pneumatic intake
            const g = [[-2.0, -1.0], [-1.6, -0.55], [-1.3, -0.05], [-1.5, 0.45], [-1.98, 0.62]][k - 2];
            x += (g[0] - x) * give;
            y += (g[1] - y) * give;
          }
          const r = radiusAt(s, 0.25);
          goal.set(WIN.x + x, WIN.y + y, WIN.z - r * 1.02 - 0.012);
          goal.x += Math.sin(time * 1.1 + i + k) * 0.014;
          goal.y += Math.cos(time * 0.9 + i * 2 + k) * 0.014;
          if (knock !== 0 && k >= 4) goal.z -= knock * (k - 3) * 0.3;
        }
        // arrive along an arc rather than through the hull
        p.lerp(goal, reach);
        p.z -= Math.sin(reach * Math.PI) * 0.5 * s;
      }
    }
    arm.curve.updateArcLengths();

    const pos = arm.geo.attributes.position as THREE.BufferAttribute;
    const nor = arm.geo.attributes.normal as THREE.BufferAttribute;
    const thick = 0.25;
    for (let k = 0; k <= SEGMENTS; k++) {
      const s = k / SEGMENTS;
      const c = arm.curve.getPoint(s, arm.centers[k]);
      const tangent = arm.curve.getPoint(Math.min(1, s + 0.005), tmp.t).sub(arm.curve.getPoint(Math.max(0, s - 0.005), tmp.a)).normalize();
      // suckers face the glass when pressed, and downwards when swimming
      const hint = tmp.under.set(-out.x * 0.3 * (1 - reach), -1 + reach, 0.25 + reach);
      hint.addScaledVector(tangent, -hint.dot(tangent)).normalize();
      arm.unders[k].copy(hint);
      tmp.side.crossVectors(tangent, hint).normalize();
      const r = radiusAt(s, thick) * (1 + Math.sin(s * 30 - time * 2 + i) * 0.025);
      for (let j = 0; j <= SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2;
        const nx = hint.x * Math.cos(a) + tmp.side.x * Math.sin(a);
        const ny = hint.y * Math.cos(a) + tmp.side.y * Math.sin(a);
        const nz = hint.z * Math.cos(a) + tmp.side.z * Math.sin(a);
        const v = k * (SIDES + 1) + j;
        pos.setXYZ(v, c.x + nx * r, c.y + ny * r, c.z + nz * r);
        nor.setXYZ(v, nx, ny, nz);
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;

    for (let n = 0; n < SUCKERS_PER_ROW * 2; n++) {
      const row = n % 2 ? 1 : -1;
      const s = 0.2 + (Math.floor(n / 2) / SUCKERS_PER_ROW) * 0.79;
      const k = Math.min(SEGMENTS - 1, Math.round(s * SEGMENTS));
      const r = radiusAt(s, thick);
      const tangent = tmp.t.subVectors(arm.centers[k + 1], arm.centers[k]).normalize();
      tmp.side.crossVectors(tangent, arm.unders[k]).normalize();
      dummy.position
        .copy(arm.centers[k])
        .addScaledVector(arm.unders[k], r * 0.9)
        .addScaledVector(tmp.side, row * r * 0.4);
      dummy.quaternion.setFromUnitVectors(up, tmp.a.copy(arm.unders[k]).addScaledVector(tmp.side, row * 0.3).normalize());
      dummy.scale.setScalar(r * 0.36 + 0.006);
      dummy.updateMatrix();
      suckers.setMatrixAt(i * SUCKERS_PER_ROW * 2 + n, dummy.matrix);
    }
  }

  function knockLift(t: number) {
    // draw back, then strike
    let lift = 0;
    for (const hit of [14.2, 14.95]) {
      const d = t - hit;
      if (d > -0.5 && d < 0) lift += Math.sin(((d + 0.5) / 0.5) * Math.PI) * (d > -0.12 ? 0.5 : 1);
    }
    return lift;
  }

  return {
    group,
    get active() {
      return clock >= 0;
    },
    get clock() {
      return clock;
    },
    /** Marks left by her suckers, in window coordinates. */
    get marks() {
      return marks;
    },
    start() {
      if (clock >= 0) return false;
      clock = 0;
      fired = new Set();
      group.visible = true;
      return true;
    },
    /** How far the lamps are dimmed (1 = normal). */
    lampDim() {
      if (clock < 0) return 1;
      const t = clock;
      const down = ease(0.7, 3.0, t) * (1 - ease(27, 30, t)) * 0.85;
      const flicker = bump(0.5, 0.8, 2.4, 3.0, t) * (Math.sin(t * 41) * Math.sin(t * 17) > 0.1 ? 0.5 : 0);
      const thud = bump(14.2, 14.25, 14.3, 14.7, t) + bump(14.95, 15.0, 15.05, 15.5, t);
      return Math.max(0.03, 1 - down * 0.62 - flicker - thud * 0.22);
    },
    /** Her colour reflected into the room through the porthole. */
    seaTint(out: THREE.Color) {
      out.setRGB(1, 1, 1);
      if (clock < 0) return out;
      const near = ease(5, 10.5, clock) * (1 - ease(25.5, 29, clock));
      const flush = bump(22.3, 23, 24, 25, clock);
      out.r += near * 1.9 - flush * 1.2;
      out.g += near * -0.25 + flush * 1.3;
      out.b += near * -0.55 + flush * 1.0;
      return out;
    },
    update(dt: number, time: number, camera: THREE.Vector3, lampLevel: number) {
      if (clock < 0) return;
      clock += dt;
      const t = clock;
      for (const [when, cue] of at) {
        if (t >= when && !fired.has(cue)) {
          fired.add(cue);
          onCue(cue);
        }
      }
      for (let i = 0; i < pressAt.length; i++) {
        const key = `press` as Cue;
        const mark = `press${i}` as Cue;
        if (t >= pressAt[i] && !fired.has(mark)) {
          fired.add(mark);
          onCue(key);
        }
      }

      // arrival from the deep, and departure up into it
      const come = 1 - Math.pow(1 - clamp01((t - 2) / 7.5), 3);
      const leave = Math.pow(clamp01((t - 26.2) / 4.6), 2.2);
      offset.set(7 * (1 - come), -6.5 * (1 - come) ** 2, -22 * (1 - come));
      offset.add(tmp.a.set(-5 * leave, 9 * leave, -18 * leave));
      offset.y += Math.sin(time * 0.9) * 0.07;
      offset.z += bump(13.7, 14.2, 15.2, 16.2, t) * 0.12;
      body.position.copy(offset);

      skinUniforms.uFlush.value = Math.max(bump(22.3, 23, 24, 25, t), bump(9.5, 10.5, 11.5, 13, t) * 0.55);
      skinUniforms.uShine.value = 0.55 + (1 - lampLevel) * 0.6 + bump(2, 3, 7, 9, t) * 1.8;

      // the eye: opens, finds you, blinks, smiles
      let open = ease(10.4, 11.7, t) * (1 - ease(25.2, 26.0, t));
      for (const blink of [13.2, 16.3, 16.8]) open *= 1 - bump(blink, blink + 0.11, blink + 0.14, blink + 0.3, t);
      open *= 1 - bump(22.4, 22.9, 24.0, 24.5, t) * 0.45;
      eyeMat.uniforms.uOpen.value = open;
      eyeMat.uniforms.uDilate.value = 0.1 + ease(11.8, 13.0, t) * 0.55 + Math.sin(time * 2.7) * 0.04;
      eyeMat.uniforms.uCenter.value.copy(EYE).add(offset);

      const look = tmp.a.copy(camera).sub(tmp.b.copy(EYE).add(offset));
      if (t > 19 && t < 20.6) look.set(-2.2, -0.9, 1); // watching its own arm
      look.normalize();
      look.x = THREE.MathUtils.clamp(look.x, -0.34, 0.34);
      look.y = THREE.MathUtils.clamp(look.y, -0.26, 0.26);
      eyeAim.setFromUnitVectors(tmp.c.set(0, 0, 1), look.normalize());
      eye.quaternion.slerp(eyeAim, Math.min(1, dt * 5));

      for (const arm of arms) placeArm(arm, t, time);
      suckers.instanceMatrix.needsUpdate = true;

      // the pearl travels in the tip of the first arm
      gift.visible = t > 17.6 && t < 20.3;
      if (gift.visible) {
        const k = Math.round(SEGMENTS * 0.96);
        gift.position.copy(arms[0].centers[k]).addScaledVector(arms[0].unders[k], 0.07);
      }

      ink.set(t - 26.2, tmp.a.set(0.2, 2.0, -6.4));

      // remember where she touched the glass
      if (t > 23.8 && marks.length === 0) {
        const m = new THREE.Matrix4();
        const p = new THREE.Vector3();
        for (let n = 0; n < suckers.count; n++) {
          suckers.getMatrixAt(n, m);
          p.setFromMatrixPosition(m);
          if (p.z > -4.62) marks.push({ x: p.x - WIN.x, y: p.y - WIN.y, r: m.getMaxScaleOnAxis() });
        }
      }

      if (t >= 31) {
        clock = -1;
        group.visible = false;
        marks.length = 0;
      }
    },
  };
}
export type Porter = ReturnType<typeof createPorter>;
