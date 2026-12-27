import * as THREE from "three";
import { seeded } from "./textures";

/*
 * The Old Year, on its way out: a whale the length of a street, made of stars.
 * It lies along +x (head first). The shaders bend it as it swims.
 */

const LENGTH = 26;
const PROFILE: [number, number][] = [
  [0, 0.25], [0.03, 1.15], [0.09, 1.95], [0.2, 2.75], [0.34, 3.0], [0.5, 2.55], [0.66, 1.65], [0.8, 0.82], [0.9, 0.38], [1, 0.22],
];

function radius(s: number) {
  for (let i = 1; i < PROFILE.length; i++) {
    const [b, rb] = PROFILE[i];
    if (s <= b) {
      const [a, ra] = PROFILE[i - 1];
      return ra + (rb - ra) * ((s - a) / (b - a));
    }
  }
  return 0.2;
}

function surface(s: number, angle: number, out = new THREE.Vector3()) {
  const r = radius(s);
  const lift = 0.55 * Math.sin(Math.min(1, s * 1.3) * Math.PI) - 0.35 * (1 - Math.min(1, s * 5));
  const sin = Math.sin(angle);
  // flatter underneath the jaw, rounder along the back
  const ry = r * (sin > 0 ? 0.92 : 1.02);
  return out.set(LENGTH / 2 - s * LENGTH, lift + ry * sin, r * 0.9 * Math.cos(angle));
}

const DEFORM = `
  uniform float uTime;
  attribute float flap;
  vec3 swim(vec3 p) {
    float s = clamp((13.0 - p.x) / 26.0, 0.0, 1.15);
    p.y += sin(s * 3.6 - uTime * 1.7) * 1.9 * s * s;
    p.y += sin(uTime * 1.15) * flap;
    return p;
  }`;

export function createWhale() {
  const rand = seeded(1231);
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 }, uFade: { value: 0 }, uScale: { value: 500 }, uSing: { value: 0 } };

  const positions: number[] = [];
  const colors: number[] = [];
  const sizes: number[] = [];
  const flaps: number[] = [];
  const blue = new THREE.Color(0.28, 0.55, 1.0);
  const white = new THREE.Color(0.7, 0.86, 1.0);
  const gold = new THREE.Color(1.0, 0.72, 0.32);
  const add = (p: THREE.Vector3, c: THREE.Color, size: number, flap = 0, gain = 1) => {
    positions.push(p.x, p.y, p.z);
    colors.push(c.r * gain, c.g * gain, c.b * gain);
    sizes.push(size);
    flaps.push(flap);
  };
  const tmp = new THREE.Vector3();
  // skin
  for (let i = 0; i < 6500; i++) {
    const s = Math.pow(rand(), 0.95);
    if (rand() > radius(s) / 3.0 + 0.12) continue;
    const a = rand() * Math.PI * 2;
    surface(s, a, tmp);
    const back = Math.sin(a) > 0.1;
    const star = rand() < 0.035;
    add(tmp, star ? gold : back ? blue : white, star ? 0.34 : 0.09 + rand() * 0.07, 0, star ? 2.2 : back ? 0.75 : 0.55);
  }
  // throat grooves
  for (let g = 0; g < 9; g++) {
    const a = Math.PI * (1.22 + (g / 8) * 0.56);
    for (let i = 0; i < 90; i++) {
      const s = 0.03 + (i / 90) * (0.42 - Math.abs(g - 4) * 0.025);
      add(surface(s, a, tmp).multiplyScalar(1.004), white, 0.1, 0, 1.1);
    }
  }
  // the long mouth, and the eyes
  for (const side of [1, -1]) {
    for (let i = 0; i <= 130; i++) {
      const u = i / 130;
      const s = 0.005 + u * 0.24;
      const a = -0.05 - 0.45 * Math.sin(u * Math.PI * 0.8);
      add(surface(s, side > 0 ? a : Math.PI - a, tmp).multiplyScalar(1.01), white, 0.13, 0, 1.6);
    }
    const eye = surface(0.215, side > 0 ? -0.22 : Math.PI + 0.22);
    eye.z *= 1.04;
    add(eye, gold, 1.0, 0, 3.4);
    add(eye, white, 0.4, 0, 4);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      add(tmp.set(eye.x + Math.cos(a) * 0.55, eye.y + Math.sin(a) * 0.34, eye.z), gold, 0.11, 0, 1.8);
    }
  }
  // long pectoral fins
  const outline: THREE.Vector3[][] = [];
  const flapsFor: number[][] = [];
  for (const side of [1, -1]) {
    const root = surface(0.3, side > 0 ? -0.55 : Math.PI + 0.55);
    const fin = (u: number, v: number) => {
      const width = 1.5 * Math.sin(Math.PI * Math.min(0.96, u * 0.85 + 0.1));
      return new THREE.Vector3(root.x - u * 4.6 - (v - 0.5) * width, root.y - u * 2.4, root.z + side * u * 5.2);
    };
    for (let i = 0; i < 700; i++) {
      const u = rand(), v = rand();
      add(fin(u, v), v < 0.25 ? white : blue, 0.09, u * 1.1, v < 0.12 ? 1.3 : 0.6);
    }
    const edge: THREE.Vector3[] = [];
    const weights: number[] = [];
    for (let i = 0; i <= 8; i++) (edge.push(fin(i / 8, 0)), weights.push((i / 8) * 1.1));
    for (let i = 8; i >= 0; i--) (edge.push(fin(i / 8, 1)), weights.push((i / 8) * 1.1));
    outline.push(edge);
    flapsFor.push(weights);
  }
  // flukes
  const fluke = (u: number, v: number) => {
    const span = u * 2 - 1;
    const w = Math.abs(span);
    const front = LENGTH * -0.47 - w * 2.2;
    const back = LENGTH * -0.555 - Math.pow(w, 1.6) * 1.9 + (w < 0.08 ? 0.5 : 0);
    return new THREE.Vector3(front + (back - front) * v, 0.1, span * 4.8);
  };
  for (let i = 0; i < 1300; i++) {
    const v = rand();
    add(fluke(rand(), v), v > 0.85 ? white : blue, 0.1, 0, v > 0.85 ? 1.3 : 0.6);
  }
  const tail: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) tail.push(fluke(i / 12, 0));
  for (let i = 12; i >= 0; i--) tail.push(fluke(i / 12, 1));
  outline.push(tail);
  flapsFor.push(tail.map(() => 0));
  // dorsal fin
  for (let i = 0; i < 160; i++) {
    const u = rand(), v = rand() * (1 - u);
    const base = surface(0.66 + v * 0.1, Math.PI / 2);
    add(tmp.set(base.x - u * 1.1, base.y + u * 0.9, 0), blue, 0.1, 0, 0.9);
  }
  // the lines between the stars, like a chart of a constellation
  for (const angle of [Math.PI / 2, -Math.PI / 2, -0.05, Math.PI + 0.05]) {
    const line: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) line.push(surface(0.01 + (i / 14) * 0.95, angle));
    outline.push(line);
    flapsFor.push(line.map(() => 0));
  }
  const linePositions: number[] = [];
  const lineFlaps: number[] = [];
  outline.forEach((line, k) => {
    for (let i = 1; i < line.length; i++) {
      linePositions.push(...line[i - 1].toArray(), ...line[i].toArray());
      lineFlaps.push(flapsFor[k][i - 1], flapsFor[k][i]);
    }
    for (let i = 0; i < line.length; i += 2) add(line[i], white, 0.36, flapsFor[k][i], 1.8);
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("size", new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute("flap", new THREE.Float32BufferAttribute(flaps, 1));
  const stars = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `${DEFORM}
        uniform float uScale, uSing;
        attribute float size; attribute vec3 color; varying vec3 vColor;
        void main() {
          vec4 mv = modelViewMatrix * vec4(swim(position), 1.0);
          gl_Position = projectionMatrix * mv;
          float twinkle = 0.75 + 0.25 * sin(uTime * 3.0 + position.x * 9.0 + position.y * 7.0 + position.z * 5.0);
          float wave = 1.0 + uSing * 1.6 * pow(max(0.0, sin(position.x * 0.55 + uTime * 6.0)), 6.0);
          vColor = color * twinkle * wave;
          gl_PointSize = clamp(size * uScale / -mv.z, 1.5, 70.0);
        }`,
      fragmentShader: `
        uniform float uFade; varying vec3 vColor;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c) * 2.0;
          float a = smoothstep(1.0, 0.1, d);
          if (a <= 0.01) discard;
          gl_FragColor = vec4(vColor * a * uFade * 0.95, 1.0);
        }`,
    }),
  );
  stars.frustumCulled = false;

  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(linePositions, 3));
  lineGeo.setAttribute("flap", new THREE.Float32BufferAttribute(lineFlaps, 1));
  const lines = new THREE.LineSegments(
    lineGeo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `${DEFORM} void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(swim(position), 1.0); }`,
      fragmentShader: `uniform float uFade; void main() { gl_FragColor = vec4(vec3(0.22, 0.38, 0.75) * uFade, 1.0); }`,
    }),
  );
  lines.frustumCulled = false;

  // a faint body of light under the stars
  const rings = 60, around = 36;
  const skin: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    for (let j = 0; j < around; j++) skin.push(...surface(i / rings, (j / around) * Math.PI * 2).multiplyScalar(0.985).toArray());
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < around; j++) {
      const k = (j + 1) % around;
      index.push(i * around + j, (i + 1) * around + j, (i + 1) * around + k, i * around + j, (i + 1) * around + k, i * around + k);
    }
  }
  const skinGeo = new THREE.BufferGeometry();
  skinGeo.setAttribute("position", new THREE.Float32BufferAttribute(skin, 3));
  skinGeo.setAttribute("flap", new THREE.Float32BufferAttribute(new Array(skin.length / 3).fill(0), 1));
  skinGeo.setIndex(index);
  skinGeo.computeVertexNormals();
  const body = new THREE.Mesh(
    skinGeo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `${DEFORM}
        varying vec3 vN; varying vec3 vV; varying float vY;
        void main() {
          vec4 mv = modelViewMatrix * vec4(swim(position), 1.0);
          vN = normalize(normalMatrix * normal); vV = -mv.xyz; vY = position.y;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uFade; varying vec3 vN; varying vec3 vV; varying float vY;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
          vec3 c = mix(vec3(0.10, 0.16, 0.42), vec3(0.06, 0.24, 0.45), smoothstep(-2.0, 2.0, vY));
          gl_FragColor = vec4((c * 0.25 + vec3(0.14, 0.34, 0.75) * rim) * uFade, 1.0);
        }`,
    }),
  );
  body.frustumCulled = false;
  group.add(body, lines, stars);

  /* ---- the way it swims past: [seconds, x, y, z] ---- */
  const keys: [number, number, number, number][] = [
    [0, -75, -26, -70],
    [4, -44, -12, -45],
    [8, -23, -2, -43],
    [11.5, -5, 5, -36],     // past the great clock, slowly
    [14.5, 10, 6, -34],
    [17.5, 28, 5.5, -22],
    [20.5, 27, 5.0, 4],     // past the balcony
    [23.5, 8, 11, 27],
    [26.5, -26, 17, 8],
    [29.5, -24, 22, -38],
    [34, 2, 48, -130],
  ];
  const curve = new THREE.CatmullRomCurve3(keys.map(([, x, y, z]) => new THREE.Vector3(x, y, z)), false, "centripetal");
  const at = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const side = new THREE.Vector3();
  const above = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const paramAt = (t: number) => {
    const last = keys.length - 1;
    let i = 0;
    while (i < last - 1 && t >= keys[i + 1][0]) i++;
    const f = Math.min(1, Math.max(0, (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0])));
    return (i + f) / last;
  };

  // stardust left behind
  const DUST = 1600;
  const dustPos = new Float32Array(DUST * 3);
  const dustColor = new Float32Array(DUST * 3);
  const dustSize = new Float32Array(DUST);
  const dustLife = new Float32Array(DUST);
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute("color", new THREE.BufferAttribute(dustColor, 3));
  dustGeo.setAttribute("size", new THREE.BufferAttribute(dustSize, 1));
  let dustNext = 0;
  const dust = new THREE.Points(
    dustGeo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `uniform float uScale; attribute float size; attribute vec3 color; varying vec3 vColor;
        void main() { vColor = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(size * uScale / -mv.z, 1.5, 30.0); }`,
      fragmentShader: `varying vec3 vColor; void main() { float a = smoothstep(1.0, 0.2, length(gl_PointCoord - 0.5) * 2.0); gl_FragColor = vec4(vColor * a, 1.0); }`,
    }),
  );
  dust.frustumCulled = false;

  const root = new THREE.Group();
  root.add(group, dust);
  root.visible = false;

  return {
    root,
    uniforms,
    position: group.position,
    /** `t` is the time since it surfaced; outside 0..34 it is gone. */
    update(t: number, dt: number) {
      const swimming = t >= 0 && t <= 34;
      let dusty = false;
      for (let i = 0; i < DUST; i++) {
        if (dustLife[i] <= 0) continue;
        dustLife[i] -= dt * 0.28;
        dustPos[i * 3 + 1] -= dt * 0.25;
        const g = Math.max(0, dustLife[i]);
        dustColor[i * 3] = 1.6 * g * g;
        dustColor[i * 3 + 1] = 1.2 * g * g;
        dustColor[i * 3 + 2] = 0.8 * g;
        dusty = true;
      }
      root.visible = swimming || dusty;
      group.visible = swimming;
      if (swimming) {
        uniforms.uTime.value = t;
        uniforms.uFade.value = Math.min(1, t / 4, (34 - t) / 4);
        const u = paramAt(t);
        curve.getPoint(u, at);
        curve.getTangent(Math.min(0.999, Math.max(0.001, u)), forward);
        side.crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize();
        above.crossVectors(side, forward).normalize();
        group.position.copy(at);
        group.quaternion.setFromRotationMatrix(basis.makeBasis(forward, above, side));
        for (let k = 0; k < 4; k++) {
          const i = dustNext;
          dustNext = (dustNext + 1) % DUST;
          const back = -13 + rand() * 5;
          dustPos[i * 3] = at.x + forward.x * back + (rand() - 0.5) * 8;
          dustPos[i * 3 + 1] = at.y + forward.y * back + (rand() - 0.5) * 3;
          dustPos[i * 3 + 2] = at.z + forward.z * back + (rand() - 0.5) * 8;
          dustLife[i] = 0.5 + rand() * 0.5;
          dustSize[i] = 0.08 + rand() * 0.16;
        }
      }
      if (swimming || dusty) {
        dustGeo.attributes.position.needsUpdate = true;
        dustGeo.attributes.color.needsUpdate = true;
        dustGeo.attributes.size.needsUpdate = true;
      }
    },
  };
}
