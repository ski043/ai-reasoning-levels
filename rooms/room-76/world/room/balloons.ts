// Gold foil numerals spelling the coming year, a few round balloons, their
// strings and the little wrapped weights that hold them down.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { litMaterial, type LitMaterial, type Shared } from './shading';
import { noise } from './textures';

/** The year the night is heading into: from July on, next January's. */
export function comingYear(now = new Date()): number {
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
}

type Stroke = { curve: boolean; p: [number, number][] };
const line = (...p: [number, number][]): Stroke => ({ curve: false, p });
const bend = (...p: [number, number][]): Stroke => ({ curve: true, p });
const oval = (cx: number, cy: number, rx: number, ry: number): Stroke =>
  line(...Array.from({ length: 41 }, (_, i): [number, number] => [cx + Math.cos((i / 40) * Math.PI * 2) * rx, cy + Math.sin((i / 40) * Math.PI * 2) * ry]));

const SIX: Stroke[] = [bend([0.5, 0.9], [0.32, 0.96], [0.14, 0.78], [0.07, 0.5], [0.08, 0.24], [0.2, 0.07], [0.38, 0.05], [0.52, 0.18], [0.52, 0.38], [0.4, 0.52], [0.22, 0.52], [0.09, 0.38])];
const DIGITS: Record<string, Stroke[]> = {
  '0': [oval(0.3, 0.5, 0.235, 0.45)],
  '1': [line([0.13, 0.76], [0.34, 0.95], [0.34, 0.05])],
  '2': [bend([0.08, 0.73], [0.15, 0.89], [0.31, 0.95], [0.48, 0.88], [0.53, 0.72], [0.45, 0.55], [0.26, 0.34], [0.08, 0.07]), line([0.08, 0.07], [0.55, 0.07])],
  '3': [bend([0.09, 0.85], [0.26, 0.96], [0.47, 0.89], [0.5, 0.71], [0.4, 0.57], [0.23, 0.52]), bend([0.23, 0.52], [0.43, 0.49], [0.55, 0.32], [0.49, 0.11], [0.29, 0.04], [0.07, 0.15])],
  '4': [line([0.43, 0.05], [0.43, 0.95], [0.06, 0.31], [0.57, 0.31])],
  '5': [line([0.51, 0.94], [0.13, 0.94], [0.1, 0.55]), bend([0.1, 0.55], [0.3, 0.63], [0.49, 0.54], [0.55, 0.33], [0.47, 0.12], [0.29, 0.04], [0.08, 0.13])],
  '6': SIX,
  '7': [line([0.06, 0.93], [0.54, 0.93]), bend([0.54, 0.93], [0.38, 0.62], [0.27, 0.32], [0.23, 0.05])],
  '8': [oval(0.3, 0.735, 0.19, 0.215), oval(0.3, 0.285, 0.23, 0.235)],
  '9': SIX.map((s) => ({ curve: s.curve, p: s.p.map(([x, y]): [number, number] => [0.6 - x, 1 - y]) })),
};

/** A puffy foil numeral: the distance field of its pen strokes, inflated. */
function numeral(ch: string, height: number): THREE.BufferGeometry {
  const R = height * 0.135, depth = height * 0.105, cell = 0.0075;
  const segments: number[] = [];
  for (const stroke of DIGITS[ch]) {
    let pts = stroke.p.map(([x, y]) => new THREE.Vector3((x - 0.3) * height, (y - 0.5) * height, 0));
    if (stroke.curve) pts = new THREE.CatmullRomCurve3(pts, false, 'centripetal').getPoints(pts.length * 8);
    for (let i = 1; i < pts.length; i++) segments.push(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
  }
  const x0 = -0.3 * height - R * 1.3, y0 = -0.5 * height - R * 1.3;
  const nx = Math.ceil((0.6 * height + R * 2.6) / cell), ny = Math.ceil((height + R * 2.6) / cell);
  const count = (nx + 1) * (ny + 1);
  const P = new Float32Array(count * 3), N = new Float32Array(count * 3);
  const inside = new Uint8Array(count);
  for (let j = 0, k = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++, k++) {
      let x = x0 + i * cell, y = y0 + j * cell;
      let best = 1e9, cx = 0, cy = 0;
      for (let s = 0; s < segments.length; s += 4) {
        const ax = segments[s], ay = segments[s + 1], bx = segments[s + 2] - ax, by = segments[s + 3] - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1)));
        const px = ax + bx * t, py = ay + by * t;
        const d = (x - px) ** 2 + (y - py) ** 2;
        if (d < best) {
          best = d;
          cx = px;
          cy = py;
        }
      }
      let d = Math.sqrt(best);
      inside[k] = d < R ? 1 : 0;
      const dx = d > 1e-6 ? (x - cx) / d : 0, dy = d > 1e-6 ? (y - cy) / d : 0;
      if (d > R) {
        d = R;
        x = cx + dx * R;
        y = cy + dy * R;
      }
      const u = d / R;
      const root = Math.sqrt(Math.max(0, 1 - u * u));
      const wrinkle = (noise(x * 55 + 9, y * 55 + 3) - 0.5) * u * u;
      P.set([x, y, depth * Math.pow(root, 0.85)], k * 3);
      let gx = (dx * depth * d) / (R * R) + wrinkle * 0.9 + (noise(x * 17, y * 17) - 0.5) * 0.3;
      let gy = (dy * depth * d) / (R * R) + wrinkle * 0.6 + (noise(x * 17 + 31, y * 17 + 7) - 0.5) * 0.3;
      let gz = root + 0.02;
      const l = Math.hypot(gx, gy, gz);
      gx /= l;
      gy /= l;
      gz /= l;
      N.set([gx, gy, gz], k * 3);
    }
  }
  const position = new Float32Array(count * 6), normal = new Float32Array(count * 6);
  position.set(P);
  normal.set(N);
  for (let k = 0; k < count; k++) {
    position.set([P[k * 3], P[k * 3 + 1], -P[k * 3 + 2]], (count + k) * 3);
    normal.set([N[k * 3], N[k * 3 + 1], -N[k * 3 + 2]], (count + k) * 3);
  }
  const index: number[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
      if (!(inside[a] || inside[b] || inside[c] || inside[d])) continue;
      index.push(a, b, c, a, c, d, count + a, count + c, count + b, count + a, count + d, count + c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setIndex(index);
  return g;
}

/** Give a plain geometry the per-vertex colour and finish the suite material reads. */
export function paint(g: THREE.BufferGeometry, color: number, metal: number, rough: number, glow = 0): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const c = new THREE.Color().setHex(color, THREE.SRGBColorSpace);
  const col = new Float32Array(n * 3), pbr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    c.toArray(col, i * 3);
    pbr.set([metal, rough, glow], i * 3);
  }
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aPbr', new THREE.BufferAttribute(pbr, 3));
  return g;
}

interface Float {
  object: THREE.Mesh;
  home: THREE.Vector3;
  /** string attachment below the centre */
  neck: number;
  anchor: THREE.Vector3;
  phase: number;
  rise: number;
}

export function createBalloons(shared: Shared, year = comingYear()) {
  const group = new THREE.Group();
  const material: LitMaterial = litMaterial(shared, { name: 'foil', lm: null, vcolor: true, vpbr: true, side: THREE.FrontSide, envIntensity: 1.5 });
  const geometries: THREE.BufferGeometry[] = [];
  const floats: Float[] = [];
  const centre = new THREE.Vector3(3.45, 2.62, 2.25);
  const yaw = Math.atan2(-centre.x, -centre.z);
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const front = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const weights = [new THREE.Vector3(3.55, 0.1, 1.95), new THREE.Vector3(3.15, 0.1, 2.6)];

  const add = (geometry: THREE.BufferGeometry, home: THREE.Vector3, neck: number, anchor: THREE.Vector3, rise: number) => {
    geometries.push(geometry);
    const object = new THREE.Mesh(geometry, material);
    object.position.copy(home);
    object.rotation.y = yaw;
    group.add(object);
    // they rise when gravity lets go, but never through a ceiling that is still there
    floats.push({ object, home, neck, anchor, phase: floats.length * 1.7 + 0.4, rise: Math.min(rise, Math.max(0, 3.8 - home.y - neck)) });
  };

  const text = String(year);
  [...text].forEach((ch, i) => {
    const home = centre.clone().addScaledVector(right, (i - (text.length - 1) / 2) * 0.43).addScaledVector(front, i % 2 ? 0.05 : -0.02);
    home.y += [0.0, 0.11, 0.03, 0.13][i % 4];
    add(paint(numeral(ch, 0.54), 0xe8bd62, 1, 0.19), home, 0.33, weights[i < 2 ? 1 : 0], 0.45 + (i % 2) * 0.2);
  });
  const balloon = (color: number, metal: number, rough: number, radius: number) => {
    const g = new THREE.SphereGeometry(radius, 40, 28);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // drawn out towards the knot
      const y = p.getY(i) / radius;
      const k = 1 - 0.14 * Math.pow(Math.max(0, -y), 2);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * 1.16 - (y < -0.92 ? (-y - 0.92) * radius * 0.8 : 0), p.getZ(i) * k);
    }
    g.computeVertexNormals();
    g.deleteAttribute('uv');
    return paint(g, color, metal, rough);
  };
  for (const [dx, dy, dz, col, metal, rough, r, w] of [
    [-1.02, -0.42, -0.1, 0x172a60, 0.85, 0.16, 0.19, 1],
    [-0.78, 0.47, -0.26, 0xf4e2bd, 0.92, 0.27, 0.17, 1],
    [0.97, -0.3, -0.12, 0xe0b561, 1, 0.14, 0.2, 0],
    [0.72, 0.52, -0.28, 0x172a60, 0.85, 0.16, 0.18, 0],
    [0.02, 0.62, -0.32, 0xeccb96, 0.95, 0.24, 0.19, 0],
  ] as const) {
    const home = centre.clone().addScaledVector(right, dx).addScaledVector(front, dz);
    home.y += dy;
    add(balloon(col, metal, rough, r), home, r * 1.2, weights[w], 0.55 + (dx + 1) * 0.1);
  }

  // wrapped weights
  for (const [i, w] of weights.entries()) {
    const parts: [THREE.BufferGeometry, number, number, number][] = [
      [new RoundedBoxGeometry(0.17, 0.17, 0.17, 3, 0.012), i ? 0x172a60 : 0xe0b561, i ? 0.7 : 1, 0.28],
      [new RoundedBoxGeometry(0.176, 0.176, 0.032, 2, 0.006), i ? 0xe0b561 : 0x172a60, i ? 1 : 0.7, 0.24],
      [new RoundedBoxGeometry(0.032, 0.176, 0.176, 2, 0.006), i ? 0xe0b561 : 0x172a60, i ? 1 : 0.7, 0.24],
    ];
    for (const [g, c, m, r] of parts) {
      geometries.push(paint(g, c, m, r));
      const mesh = new THREE.Mesh(g, material);
      mesh.position.set(w.x, 0.085, w.z);
      mesh.rotation.y = 0.4 + i;
      group.add(mesh);
    }
  }

  // strings, rebuilt in place as the balloons bob
  const SEG = 14;
  const strings = new Float32Array(floats.length * SEG * 6);
  const stringGeo = new THREE.BufferGeometry();
  const stringAttr = new THREE.BufferAttribute(strings, 3).setUsage(THREE.DynamicDrawUsage);
  stringGeo.setAttribute('position', stringAttr);
  // thin gilt ribbon: present, but it must not draw a cage in front of the books
  const stringMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.26, 0.18, 0.075), transparent: true, opacity: 0.6, depthWrite: false });
  const lines = new THREE.LineSegments(stringGeo, stringMat);
  lines.frustumCulled = false;
  group.add(lines);

  const a = new THREE.Vector3(), b = new THREE.Vector3(), top = new THREE.Vector3();
  const sample = (out: THREE.Vector3, f: Float, t: number, time: number) => {
    out.lerpVectors(f.anchor, top, t);
    out.y = f.anchor.y + (top.y - f.anchor.y) * t;
    const slack = Math.sin(Math.PI * t);
    out.x += slack * 0.05 * Math.sin(time * 0.8 + f.phase + t * 3);
    out.z += slack * 0.05 * Math.cos(time * 0.6 + f.phase + t * 2);
  };

  return {
    group,
    geometries,
    disposables: [material, stringGeo, stringMat] as { dispose(): void }[],
    update(time: number, gravity: number) {
      for (let k = 0; k < floats.length; k++) {
        const f = floats[k];
        const o = f.object;
        o.position.copy(f.home);
        o.position.y += Math.sin(time * 0.9 + f.phase) * 0.035 + gravity * f.rise;
        o.position.x += Math.sin(time * 0.43 + f.phase * 2) * 0.018;
        o.rotation.set(Math.sin(time * 0.5 + f.phase) * 0.05, yaw + Math.sin(time * 0.31 + f.phase) * 0.2, Math.sin(time * 0.7 + f.phase) * 0.06 * (1 + gravity * 2));
        top.copy(o.position);
        top.y -= f.neck * 0.93;
        for (let i = 0; i < SEG; i++) {
          sample(a, f, i / SEG, time);
          sample(b, f, (i + 1) / SEG, time);
          a.toArray(strings, (k * SEG + i) * 6);
          b.toArray(strings, (k * SEG + i) * 6 + 3);
        }
      }
      stringAttr.needsUpdate = true;
    },
  };
}
