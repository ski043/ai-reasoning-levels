/*
 * The neighbour. An eye the height of the window, set in a face that does not
 * fit in it, and a body that takes a long time to go past.
 */
import * as THREE from "three";
import { seeded } from "./textures";

export const EYE_CENTER = new THREE.Vector3(0, 1.85, -7.35);
const EYE_RADIUS = 2.1;

const NOISE = /* glsl */ `
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
`;

const VERTEX = /* glsl */ `
#include <fog_pars_vertex>
varying vec3 vObject;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vObject = position;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

/** Skin shared by lids, face and barnacles' neighbourhood. */
const SKIN = /* glsl */ `
uniform float uTime;
uniform float uGlow;
uniform float uLit;
#include <fog_pars_fragment>
varying vec3 vObject;
varying vec3 vNormalW;
varying vec3 vWorld;
${NOISE}
vec3 skin(vec3 p, vec3 n, float wrinkle) {
  float grain = fbm(p * 3.1);
  float pores = noise(p * 19.0);
  // Bumped normal from the noise gradient.
  float e = 0.05;
  vec3 g = vec3(fbm((p + vec3(e,0,0)) * 3.1), fbm((p + vec3(0,e,0)) * 3.1), fbm((p + vec3(0,0,e)) * 3.1)) - grain;
  n = normalize(n - g / e * 0.16);
  vec3 base = mix(vec3(0.003, 0.008, 0.014), vec3(0.016, 0.034, 0.044), grain) * (0.75 + pores * 0.45);
  base *= 1.0 - wrinkle * 0.55;
  // Light spilling from the hotel window, and a cold glow from above.
  vec3 toRoom = normalize(vec3(0.0, 1.85, -4.3) - vWorld);
  float key = max(dot(n, toRoom), 0.0);
  float top = max(n.y, 0.0);
  vec3 view = normalize(cameraPosition - vWorld);
  float rim = pow(1.0 - max(dot(n, view), 0.0), 3.0);
  float spec = pow(max(dot(reflect(-toRoom, n), view), 0.0), 24.0);
  vec3 col = base * (0.3 + key * key * 1.7 * uLit + top * 0.6);
  col += vec3(0.35, 0.55, 0.6) * spec * 0.10 * uLit;
  col += vec3(0.012, 0.085, 0.11) * rim * 0.7;
  return col;
}
/** Living freckles that pulse in slow waves. */
vec3 freckles(vec3 p, float density) {
  vec3 cell = floor(p * density);
  vec3 f = fract(p * density) - 0.5;
  float pick = hash(cell);
  if (pick < 0.74) return vec3(0.0);
  vec3 jitter = vec3(hash(cell + 1.0), hash(cell + 2.0), hash(cell + 3.0)) - 0.5;
  float d = length(f - jitter * 0.5);
  float pulse = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 1.4 - length(p.xy) * 2.6 + pick * 2.0), 3.0);
  float size = 0.08 + 0.17 * fract(pick * 17.0);
  vec3 hue = mix(vec3(0.15, 0.95, 0.85), vec3(0.45, 0.55, 1.0), fract(pick * 5.0));
  return hue * (smoothstep(size, size * 0.3, d) * 2.6 + smoothstep(size * 3.0, 0.0, d) * 0.18) * pulse;
}
`;

function skinMaterial(uniforms: Record<string, THREE.IUniform>, body: string, extra?: THREE.ShaderMaterialParameters) {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms },
    vertexShader: VERTEX,
    fragmentShader: SKIN + body,
    ...extra,
  });
}

export interface Leviathan {
  group: THREE.Group;
  /** 0 closed .. 1 wide open. */
  setOpen(open: number): void;
  /** Pupil size in radians of the eyeball: about 0.12 (slit of joy) to 0.4 (wonder). */
  setPupil(size: number): void;
  /** Where the head is, relative to its place behind the window. */
  setHead(visible: boolean, offset: THREE.Vector3): void;
  /** The body crossing the window: progress 0..1, at distance z. */
  setBody(visible: boolean, progress: number, z: number, y: number): void;
  setGlow(glow: number): void;
  /** How strongly the eye follows the viewer. */
  setAttention(attention: number): void;
  update(dt: number, elapsed: number, viewer: THREE.Vector3): void;
  dispose(): void;
}

export function createLeviathan(): Leviathan {
  const group = new THREE.Group();
  const head = new THREE.Group();
  head.position.copy(EYE_CENTER);
  head.visible = false;
  group.add(head);

  const shared = { uTime: { value: 0 }, uGlow: { value: 1 }, uLit: { value: 1 } };

  /* ------------------------------------------------------------- eyeball */
  const eyeUniforms = {
    uTime: shared.uTime,
    uGlow: shared.uGlow,
    uPupil: { value: 0.3 },
    uViewer: { value: new THREE.Vector2() },
  };
  const eye = new THREE.Mesh(
    new THREE.SphereGeometry(EYE_RADIUS, 128, 96),
    new THREE.ShaderMaterial({
      fog: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...eyeUniforms },
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uGlow;
        uniform float uPupil;
        uniform vec2 uViewer;
        #include <fog_pars_fragment>
        varying vec3 vObject;
        varying vec3 vNormalW;
        varying vec3 vWorld;
        ${NOISE}
        void main() {
          vec3 d = normalize(vObject);
          float theta = acos(clamp(d.z, -1.0, 1.0));
          float phi = atan(d.y, d.x);
          vec2 disk = vec2(cos(phi), sin(phi)) * theta;
          vec2 ring = vec2(cos(phi), sin(phi)); // seamless around the circle
          const float IRIS = 0.66;

          float t = clamp((theta - uPupil) / (IRIS - uPupil), 0.0, 1.0);
          float warp = fbm(vec3(ring * 4.0, t * 3.0));
          float fibres = fbm(vec3(ring * 17.0 + warp * 3.2, t * 2.6 - uTime * 0.03));
          float fine = fbm(vec3(ring * 46.0 + warp * 5.0, t * 5.0));
          vec3 gold = vec3(1.0, 0.58, 0.08);
          vec3 green = vec3(0.04, 0.50, 0.34);
          vec3 deep = vec3(0.005, 0.085, 0.17);
          vec3 iris = mix(gold, green, smoothstep(0.08, 0.5, t + (warp - 0.5) * 0.3));
          iris = mix(iris, deep, smoothstep(0.48, 0.96, t + (warp - 0.5) * 0.25));
          iris *= 0.10 + 1.45 * pow(fibres, 2.4);
          iris += gold * pow(fine, 5.0) * 2.6 * (1.0 - t * 0.8);
          float collar = exp(-pow((t - 0.24 - (fbm(vec3(ring * 11.0, 1.0)) - 0.5) * 0.3) * 17.0, 2.0));
          iris += gold * collar * 0.3;
          // Lights drifting inside the iris, like a galaxy turning.
          float spark = pow(noise(vec3(vec2(cos(phi + uTime * 0.05), sin(phi + uTime * 0.05)) * 28.0, t * 24.0)), 14.0);
          iris += vec3(0.5, 1.0, 0.9) * spark * 1.4 * smoothstep(0.1, 0.6, t);
          iris *= 1.0 - smoothstep(0.84, 1.0, t) * 0.85;
          iris *= smoothstep(0.0, 0.07, t) * 0.7 + 0.3;

          float veins = pow(1.0 - abs(fbm(d * 7.0 + fbm(d * 3.0) * 2.0) - 0.5) * 2.0, 9.0);
          vec3 sclera = mix(vec3(0.006, 0.014, 0.024), vec3(0.030, 0.055, 0.070), fbm(d * 4.0));
          sclera += vec3(0.09, 0.035, 0.085) * veins * smoothstep(IRIS, IRIS + 0.3, theta);

          vec3 col = mix(iris * (0.34 + 0.3 * uGlow), sclera, smoothstep(IRIS - 0.018, IRIS + 0.014, theta));

          // A wide, rounded pupil, a little like a whale's and a little like a cuttlefish's.
          float shape = length(disk * vec2(0.82 + 0.16 * smoothstep(0.3, 0.14, uPupil), 1.14));
          shape += (fbm(vec3(ring * 7.0, 3.0)) - 0.5) * 0.028 - 0.012 * sin(phi * 2.0 - 1.5708);
          float pupil = smoothstep(uPupil + 0.013, uPupil - 0.009, shape);
          col = mix(col, vec3(0.0015, 0.004, 0.007), pupil);

          // Reflected in the eye: your window, and someone standing in it.
          vec2 w = (disk - vec2(-0.09, 0.09)) / 0.1;
          float wr = length(w);
          float pane = smoothstep(1.0, 0.9, wr);
          vec2 g = w - uViewer;
          float person = smoothstep(0.2, 0.15, length(g - vec2(0.0, -0.08)));
          person = max(person, smoothstep(1.0, 0.8, length((g - vec2(0.0, -0.66)) / vec2(0.34, 0.44))));
          vec3 lit = mix(vec3(0.95, 0.52, 0.18), vec3(1.0, 0.82, 0.5), clamp(0.6 - w.y, 0.0, 1.0));
          col += pane * (lit * (1.0 - person) * 0.62 + vec3(0.01, 0.005, 0.0));
          col += vec3(0.75, 0.55, 0.25) * exp(-pow((wr - 1.04) * 13.0, 2.0)) * 0.55;

          // Wet glints on the cornea.
          vec3 view = normalize(cameraPosition - vWorld);
          vec3 r = reflect(-view, normalize(vNormalW));
          col += vec3(0.9, 0.96, 1.0) * smoothstep(0.9965, 0.999, dot(r, normalize(vec3(0.32, 0.36, 0.87)))) * 1.7;
          col += vec3(0.6, 0.85, 1.0) * smoothstep(0.9988, 0.9996, dot(r, normalize(vec3(0.2, 0.24, 0.95)))) * 1.3;
          col += vec3(0.1, 0.35, 0.45) * pow(max(dot(r, normalize(vec3(-0.3, 0.8, 0.5))), 0.0), 12.0) * 0.25;
          float fres = pow(1.0 - max(dot(normalize(vNormalW), view), 0.0), 2.6);
          col += vec3(0.02, 0.16, 0.22) * fres;

          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }
      `,
    }),
  );
  head.add(eye);

  /* ------------------------------------------------------- face and lids */
  // One skin, from the margin of the lids out past anything the window can show.
  // Near the eye it drapes over the eyeball; the opening is an almond that the
  // vertex shader widens and closes.
  const rnd = seeded(404);
  const bump = (x: number, y: number) =>
    Math.sin(x * 2.3 + Math.sin(y * 1.7)) * Math.cos(y * 2.9 + x) * 0.09 + Math.sin(x * 6.1 + y * 4.3) * 0.025;
  /** Depth of the face (relative to the eye's centre) at radius r and angle a. */
  const depth = (r: number, a: number) => {
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    const brow = Math.exp(-((r - 2.55) ** 2) * 5) * (0.42 + 0.3 * Math.max(Math.sin(a), 0));
    const fall = Math.max(r - 2.5, 0);
    const mound = 1.15 * Math.exp(-((r / 2.7) ** 4));
    return 0.55 + mound + brow - fall * 0.2 - fall * fall * 0.045 + bump(x, y) * Math.min(1, Math.max((r - 2) * 2, 0));
  };
  const faceGeometry = (() => {
    const radial = 110;
    const around = 240;
    const positions: number[] = [];
    const polar: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= radial; j++) {
      for (let i = 0; i <= around; i++) {
        polar.push((i / around) * Math.PI * 2, j / radial);
        positions.push(0, 0, 0);
      }
    }
    for (let j = 0; j < radial; j++) {
      for (let i = 0; i < around; i++) {
        const a = j * (around + 1) + i;
        const b = a + around + 1;
        index.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("aPolar", new THREE.Float32BufferAttribute(polar, 2));
    geometry.setIndex(index);
    return geometry;
  })();
  const faceVertex = /* glsl */ `
    #include <fog_pars_vertex>
    uniform float uOpen;
    attribute vec2 aPolar;
    varying vec3 vObject;
    varying vec3 vNormalW;
    varying vec3 vWorld;
    /** x: distance from the lid margin, y: angle. */
    varying vec2 vLid;

    float smax(float a, float b, float k) {
      float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
      return mix(b, a, h) + k * h * (1.0 - h);
    }
    vec3 facePoint(float a, float rho, out float fromLid) {
      float c = cos(a), s = sin(a);
      float half_ = s > 0.0 ? 1.2 : 0.95;
      vec2 margin = vec2(1.93 * c, half_ * uOpen * sign(s) * pow(abs(s), 1.35));
      vec2 outer = vec2(c, s * 0.94) * 11.5;
      vec2 p = mix(margin, outer, rho * rho);
      fromLid = length(p - margin);
      float r = length(p);
      float q = ${(EYE_RADIUS * EYE_RADIUS).toFixed(3)} - r * r;
      float drape = sqrt(max(q, 0.0)) + 0.07;
      float an = atan(p.y, p.x);
      float brow = exp(-pow(r - 2.55, 2.0) * 5.0) * (0.42 + 0.3 * max(sin(an), 0.0));
      float fall = max(r - 2.5, 0.0);
      float base = 0.55 + brow - fall * 0.2 - fall * fall * 0.045
        + (sin(p.x * 2.3 + sin(p.y * 1.7)) * cos(p.y * 2.9 + p.x) * 0.09 + sin(p.x * 6.1 + p.y * 4.3) * 0.025)
          * clamp((r - 2.0) * 2.0, 0.0, 1.0);
      // At the margin the lid lies on the eyeball; further out the face swells
      // up past it, so the eye sits in a socket.
      float mound = 1.15 * exp(-pow(r / 2.7, 4.0));
      float z = mix(drape, smax(drape, base + mound, 0.45), smoothstep(0.02, 0.85, fromLid));
      // The roll of the lid, and the folds that gather behind it.
      float d = fromLid;
      float upper = s > 0.0 ? 1.0 : 0.65;
      z += upper * smoothstep(0.0, 0.1, d) * (
          0.17 * exp(-pow((d - 0.2) / 0.15, 2.0))
        - 0.10 * exp(-pow((d - 0.52) / 0.09, 2.0))
        + 0.11 * exp(-pow((d - 0.78) / 0.14, 2.0))
        - 0.07 * exp(-pow((d - 1.08) / 0.09, 2.0))
        + 0.07 * exp(-pow((d - 1.34) / 0.15, 2.0)));
      // A crease may never sink far enough for the eyeball to show through it.
      z = max(z, drape - 0.02);
      return vec3(p, z);
    }
    void main() {
      float d, unused;
      vec3 p = facePoint(aPolar.x, aPolar.y, d);
      vec3 da = facePoint(aPolar.x + 0.012, aPolar.y, unused) - facePoint(aPolar.x - 0.012, aPolar.y, unused);
      vec3 dr = facePoint(aPolar.x, aPolar.y + 0.006, unused) - facePoint(aPolar.x, max(aPolar.y - 0.006, 0.0), unused);
      vec3 n = cross(dr, da);
      n = length(n) > 1e-7 ? normalize(n) : vec3(0.0, 0.0, 1.0);
      if (n.z < 0.0) n = -n;
      vObject = p;
      vLid = vec2(d, aPolar.x);
      vec4 world = modelMatrix * vec4(p, 1.0);
      vWorld = world.xyz;
      vNormalW = normalize(mat3(modelMatrix) * n);
      vec4 mvPosition = viewMatrix * world;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }
  `;
  const openUniform = { value: 0 };
  const face = new THREE.Mesh(
    faceGeometry,
    skinMaterial(
      { ...shared, uOpen: openUniform },
      /* glsl */ `
      uniform float uOpen;
      varying vec2 vLid;
      void main() {
        vec3 p = vObject;
        float r = length(p.xy);
        float a = atan(p.y, p.x);
        float d = vLid.x;
        // Creases that follow the lids, breaking up further out.
        float fold = pow(0.5 + 0.5 * sin((d + (fbm(p * 1.3) - 0.5) * 0.5) * 17.0), 5.0)
          * smoothstep(2.1, 0.5, d) * smoothstep(0.05, 0.22, d);
        float grooves = pow(0.5 + 0.5 * sin(a * 46.0 + fbm(p * 0.8) * 9.0), 6.0) * smoothstep(3.0, 4.5, r) * smoothstep(-0.1, -0.6, sin(a));
        vec3 col = skin(p, normalize(vNormalW), max(fold, grooves));
        float lines = smoothstep(0.82, 0.97, 0.5 + 0.5 * sin(a * 7.0 + fbm(p * 0.55) * 7.0));
        col += freckles(p, 3.3) * (0.2 + lines) * smoothstep(2.35, 3.0, r) * uGlow * 0.75;
        col += freckles(p * 1.07 + 5.0, 7.0) * smoothstep(0.3, 0.45, d) * smoothstep(0.75, 0.55, d) * uGlow * 0.55;
        // The margin: wet, dark, edged with a thread of light.
        col *= 0.25 + 0.75 * smoothstep(0.0, 0.09, d);
        col += vec3(0.08, 0.62, 0.55) * exp(-pow((d - 0.085) * 40.0, 2.0)) * 0.13 * uGlow * (0.4 + 1.2 * noise(p * 4.0));
        // Her own eye lights the skin around it.
        col += vec3(0.7, 0.42, 0.16) * exp(-d * 2.4) * 0.04 * clamp(uOpen, 0.0, 1.0) * smoothstep(0.02, 0.12, d);
        col *= smoothstep(11.0, 5.0, r);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
      { vertexShader: faceVertex, side: THREE.DoubleSide },
    ),
  );
  face.frustumCulled = false;
  head.add(face);

  /* ----------------------------------------------------------- barnacles */
  const barnacleGeometry = new THREE.CylinderGeometry(0.34, 1, 0.8, 9, 1, true);
  barnacleGeometry.rotateX(Math.PI / 2);
  barnacleGeometry.translate(0, 0, 0.3);
  const barnacles = new THREE.InstancedMesh(
    barnacleGeometry,
    new THREE.ShaderMaterial({
      fog: true,
      side: THREE.DoubleSide,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uLit: shared.uLit },
      vertexShader: /* glsl */ `
        #include <fog_pars_vertex>
        varying vec3 vNormalW;
        varying float vHeight;
        void main() {
          vHeight = position.z;
          vNormalW = normalize(mat3(modelMatrix * instanceMatrix) * normal);
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uLit;
        #include <fog_pars_fragment>
        varying vec3 vNormalW;
        varying float vHeight;
        void main() {
          float key = abs(dot(normalize(vNormalW), normalize(vec3(-0.2, 0.3, 1.0))));
          vec3 col = vec3(0.085, 0.11, 0.105) * (0.2 + key * key * uLit) * (0.35 + vHeight);
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }
      `,
    }),
    260,
  );
  {
    const dummy = new THREE.Object3D();
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < 260; i++) {
      if (i % 20 === 0) {
        const a = rnd() * Math.PI * 2;
        const r = 2.9 + rnd() * 2.8;
        cx = Math.cos(a) * r;
        cy = Math.sin(a) * r;
      }
      const x = cx + (rnd() - 0.5) * 0.9;
      const y = cy + (rnd() - 0.5) * 0.9;
      const r = Math.max(Math.hypot(x, y), 2.7);
      const a = Math.atan2(y, x);
      dummy.position.set(Math.cos(a) * r, Math.sin(a) * r * 0.94, depth(r, a) - 0.04);
      dummy.rotation.set((rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7, rnd() * 6);
      const s = 0.03 + rnd() * rnd() * 0.12;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      barnacles.setMatrixAt(i, dummy.matrix);
    }
  }
  head.add(barnacles);

  /* --------------------------------------------------------------- body */
  const body = new THREE.Group();
  body.visible = false;
  group.add(body);
  const LENGTH = 30;
  /** Half-height of the body at s (0 head .. 1 tail). */
  const girth = (s: number) => {
    if (s < 0.22) return 2.7 * Math.sqrt(Math.max(1 - (1 - s / 0.22) ** 2, 0));
    return 2.7 * Math.pow(1 - (s - 0.22) / 0.78, 1.25) + 0.16;
  };
  const bodyGeometry = (() => {
    const along = 220;
    const around = 72;
    const positions: number[] = [];
    const info: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= along; j++) {
      const s = j / along;
      const r = girth(s);
      for (let i = 0; i <= around; i++) {
        const a = (i / around) * Math.PI * 2;
        const hump = Math.sin(a) > 0 ? 1 + 0.06 * Math.sin(s * 60) * Math.sin(a) ** 8 : 1;
        positions.push((s - 0.5) * LENGTH, Math.sin(a) * r * hump, Math.cos(a) * r * 0.78);
        info.push(s, a);
      }
    }
    for (let j = 0; j < along; j++) {
      for (let i = 0; i < around; i++) {
        const a = j * (around + 1) + i;
        const b = a + around + 1;
        index.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  })();

  const swimVertex = /* glsl */ `
    #include <fog_pars_vertex>
    uniform float uTime;
    attribute vec2 aInfo;
    varying vec2 vInfo;
    varying vec3 vObject;
    varying vec3 vNormalW;
    varying vec3 vWorld;
    void main() {
      vInfo = aInfo;
      vec3 p = position;
      vObject = p;
      float s = clamp(p.x / ${LENGTH.toFixed(1)} + 0.5, 0.0, 1.2);
      p.y += sin(s * 7.5 - uTime * 1.5) * 0.95 * s * s;
      vec4 world = modelMatrix * vec4(p, 1.0);
      vWorld = world.xyz;
      vNormalW = normalize(mat3(modelMatrix) * normal);
      vec4 mvPosition = viewMatrix * world;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }
  `;
  const bodyMaterial = new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...shared },
    vertexShader: swimVertex,
    fragmentShader:
      SKIN +
      /* glsl */ `
      varying vec2 vInfo;
      // Light organs: uneven in size, spacing and height, like nothing built.
      float lamps(float s, float a, float row, float count, float size) {
        float cell = floor(s * count);
        float pick = hash(vec3(cell, row * 31.0, 1.0));
        float along = fract(s * count) - 0.5 - (hash(vec3(cell, 2.0, row * 17.0)) - 0.5) * 0.24;
        float across = (a - row - sin(s * 17.0 + row * 9.0) * 0.11 - (pick - 0.5) * 0.12) * 4.5;
        float r = min(size * (0.35 + 1.1 * pick * pick), 0.36);
        float d = length(vec2(along, across));
        return (smoothstep(r, r * 0.15, d) + smoothstep(0.38, 0.0, d) * 0.12) * step(0.12, pick);
      }
      void main() {
        float s = vInfo.x;
        float a = vInfo.y > 3.14159 ? vInfo.y - 6.28318 : vInfo.y; // 0 = the side facing us
        float grooves = pow(0.5 + 0.5 * sin(a * 60.0 + fbm(vObject * 0.4) * 4.0), 8.0) * smoothstep(-0.3, -0.7, a) * smoothstep(0.6, 0.3, s);
        vec3 col = skin(vObject * 0.8, normalize(vNormalW), grooves);
        col *= 1.0 + smoothstep(0.0, -1.1, a) * 1.4;
        float wave = 0.3 + 0.7 * pow(0.5 + 0.5 * sin(s * 34.0 - uTime * 3.4), 6.0);
        float main = lamps(s, a, -0.08, 46.0, 0.3) * step(0.08, s) * step(s, 0.95);
        float upper = lamps(s + 0.006, a, 0.55, 118.0, 0.22) * step(0.14, s) * step(s, 0.8);
        col += vec3(0.25, 1.0, 0.9) * (main * 4.0 * wave + upper * 1.6 * (1.3 - wave)) * uGlow;
        col += vec3(0.1, 0.5, 0.9) * exp(-pow((a + 0.08) * 7.0, 2.0)) * 0.10 * wave * uGlow;
        col += freckles(vObject, 2.3) * smoothstep(0.2, 0.9, a) * 0.8 * uGlow;
        col += freckles(vObject * 1.1 + 3.0, 4.6) * smoothstep(-1.0, -0.2, a) * smoothstep(0.55, 0.1, a) * 0.3 * uGlow;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });
  const trunk = new THREE.Mesh(bodyGeometry, bodyMaterial);
  trunk.frustumCulled = false;
  body.add(trunk);

  /* Fins: translucent sails with glowing edges. */
  const finMaterial = new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: shared.uTime, uGlow: shared.uGlow },
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.z += sin(uTime * 1.6 - uv.y * 2.5) * 0.35 * uv.y * uv.y;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGlow;
      #include <fog_pars_fragment>
      varying vec2 vUv;
      void main() {
        float rays = pow(0.5 + 0.5 * sin(vUv.x * 55.0 + sin(vUv.y * 6.0)), 10.0);
        // Scalloped, fading edges; light gathered in the rays and the trailing rim.
        float side = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.7, vUv.x);
        float tip = smoothstep(1.0, 0.72, vUv.y + 0.07 * sin(vUv.x * 38.0));
        float rim = exp(-pow((vUv.y - 0.8 - 0.05 * sin(vUv.x * 38.0)) * 16.0, 2.0));
        vec3 col = vec3(0.004, 0.020, 0.030) + vec3(0.1, 0.6, 0.7) * (rays * 0.30 * vUv.y + rim * 0.28) * uGlow;
        gl_FragColor = vec4(col, (0.88 - vUv.y * 0.35) * side * tip);
        #include <fog_fragment>
      }
    `,
  });
  /** A tapered, swept-back sail. uv.y runs from root to tip. */
  const fin = (span: number, chord: number, sweep: number) => {
    const geometry = new THREE.PlaneGeometry(1, 1, 24, 16);
    const position = geometry.attributes.position as THREE.BufferAttribute;
    const uv = geometry.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      const width = chord * Math.sin(Math.PI * (0.22 + 0.7 * v)) * (1 - 0.35 * v) + 0.12;
      position.setXYZ(i, (u - 0.5) * width + sweep * v * v, -v * span, 0);
    }
    const mesh = new THREE.Mesh(geometry, finMaterial);
    mesh.frustumCulled = false;
    return mesh;
  };
  const flipper = fin(5.2, 2.6, 2.8);
  flipper.position.set((0.27 - 0.5) * LENGTH, -1.1, 2.1);
  const flukeA = fin(4.4, 2.4, 2.4);
  const flukeB = fin(4.4, 2.4, 2.4);
  const flukes = new THREE.Group();
  flukes.position.set((0.985 - 0.5) * LENGTH, 0, 0);
  flukeA.rotation.x = -Math.PI / 2;
  flukeB.rotation.x = Math.PI / 2;
  flukes.add(flukeA, flukeB);
  body.add(flipper, flukes);

  /* -------------------------------------------------------------- control */
  let attention = 0;
  let jitterTimer = 0;
  const jitter = new THREE.Vector2();
  const jitterTarget = new THREE.Vector2();
  const look = new THREE.Vector2();
  const offset = new THREE.Vector3();

  return {
    group,
    setOpen(open) {
      openUniform.value = open;
    },
    setPupil(size) {
      eyeUniforms.uPupil.value = size;
    },
    setHead(visible, at) {
      head.visible = visible;
      offset.copy(at);
    },
    setBody(visible, progress, z, y) {
      body.visible = visible;
      body.position.set(THREE.MathUtils.lerp(26, -34, progress), y, z);
    },
    setGlow(glow) {
      shared.uGlow.value = glow;
      shared.uLit.value = 0.25 + glow * 0.75;
    },
    setAttention(value) {
      attention = value;
    },
    update(dt, elapsed, viewer) {
      shared.uTime.value = elapsed;
      if (!head.visible && !body.visible) return;
      // Slow breathing, and a gaze that darts a little before it settles.
      head.position.copy(EYE_CENTER).add(offset);
      head.position.y += Math.sin(elapsed * 0.55) * 0.07;
      head.rotation.z = Math.sin(elapsed * 0.31) * 0.025 - 0.04;
      jitterTimer -= dt;
      if (jitterTimer <= 0) {
        jitterTimer = 0.5 + Math.random() * 1.8;
        jitterTarget.set((Math.random() - 0.5) * 0.09, (Math.random() - 0.5) * 0.06);
      }
      jitter.lerp(jitterTarget, 1 - Math.exp(-dt * 14));
      const dx = viewer.x - head.position.x;
      const dy = viewer.y - head.position.y;
      const dz = Math.max(viewer.z - head.position.z, 1);
      // Exaggerated a little, so the guest can see the eye follow them.
      const yaw = THREE.MathUtils.clamp(Math.atan2(dx, dz) * 1.25, -0.4, 0.4) * attention;
      const pitch = THREE.MathUtils.clamp(Math.atan2(dy, dz) * 1.25, -0.28, 0.28) * attention;
      const wander = 1 - attention;
      const ease = 1 - Math.exp(-dt * 4);
      look.x += (yaw + jitter.x + Math.sin(elapsed * 0.9) * 0.28 * wander - look.x) * ease;
      look.y += (pitch + jitter.y + Math.cos(elapsed * 0.7) * 0.1 * wander - look.y) * ease;
      eye.rotation.set(-look.y, look.x, 0, "YXZ");
      eyeUniforms.uViewer.value.set(
        THREE.MathUtils.clamp(-viewer.x * 0.16, -0.5, 0.5),
        THREE.MathUtils.clamp((viewer.y - 1.65) * 0.3, -0.2, 0.2),
      );
      flipper.rotation.z = Math.sin(elapsed * 0.9) * 0.3 - 0.3;
      flipper.rotation.x = -0.35 + Math.sin(elapsed * 0.9 + 1) * 0.2;
      flukes.position.y = Math.sin(7.5 - elapsed * 1.5) * 0.95;
      flukes.rotation.z = Math.cos(7.5 - elapsed * 1.5) * -0.3;
    },
    dispose() {
      group.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          (object.material as THREE.Material).dispose();
        }
      });
    },
  };
}
