import * as THREE from "three";
import { indexed, noise, paint, seaMaterial, seabed } from "./land.ts";
import { build, lathe, merge, pipe, type Point } from "./shapes.ts";
import { clamp, dice, polar } from "./shared.ts";

type RGB = [number, number, number];

/** A species: its shape, how it moves and glows, and the colours it comes in. */
type Species = { shape: THREE.BufferGeometry; sway: number; glow: number; double?: boolean; colours: RGB[]; tall: number };

/** Sea fan: a flat net of branches that grows across the current. */
function fan(seed: number, far = false): THREE.BufferGeometry {
  const roll = dice(seed);
  const parts: THREE.BufferGeometry[] = [];
  const grow = (x: number, y: number, z: number, a: number, long: number, r: number, depth: number) => {
    const points = [new THREE.Vector3(x, y, z)];
    const n = far ? 2 : 4;
    for (let i = 1; i <= n; i++) {
      a += (roll() - 0.5) * 0.22 - a * 0.03;
      x += Math.sin(a) * (long / n);
      y += Math.cos(a) * (long / n);
      z += (roll() - 0.5) * 0.02;
      points.push(new THREE.Vector3(x, y, z));
      if (depth > 0 && i < n && roll() < 0.75) grow(x, y, z, a + (i % 2 ? 1 : -1) * (0.5 + roll() * 0.4), long * (0.55 + roll() * 0.3), r * 0.62, depth - 1);
    }
    parts.push(pipe(points, (t) => r * (1 - 0.55 * t), !far && depth > 1 ? 4 : 3));
    if (depth > 0) {
      grow(x, y, z, a - 0.32, long * 0.72, r * 0.6, depth - 1);
      grow(x, y, z, a + 0.34, long * 0.68, r * 0.6, depth - 1);
    }
  };
  grow(0, -0.03, 0, 0, 0.30, far ? 0.022 : 0.017, far ? 3 : 4);
  const g = merge(parts);
  g.computeBoundingBox();
  const top = g.boundingBox?.max.y ?? 1;
  g.scale(1 / top, 1 / top, 1 / top);
  return paint(g, (_x, y) => [0.75 + 0.35 * y, 0.75 + 0.35 * y, 0.75 + 0.35 * y, clamp(y)]);
}

/** Feather star: arms that open in the dark. */
function feather(seed: number, far = false): THREE.BufferGeometry {
  const roll = dice(seed);
  const position: number[] = [];
  const index: number[] = [];
  const reach: number[] = [];
  const v = new THREE.Vector3();
  const arms = far ? 9 : 17;
  const steps = far ? 5 : 12;
  for (let a = 0; a < arms; a++) {
    const q = (a / arms) * Math.PI * 2 + roll() * 0.25;
    const lift = 0.7 + roll() * 0.7;
    const path: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const out = 0.05 + 0.62 * Math.sin(t * 1.9) * (1 - 0.25 * t);
      path.push(new THREE.Vector3(Math.cos(q) * out, 0.08 + lift * t * (1 - 0.22 * t * t), Math.sin(q) * out));
    }
    const side = new THREE.Vector3(-Math.sin(q), 0, Math.cos(q));
    for (let i = 0; i < steps; i++) {
      const base = position.length / 3;
      const p = path[i];
      const n = path[i + 1];
      const w = 0.115 * Math.sin(((i + 1.5) / (steps + 2)) * Math.PI) + 0.012;
      // The stem, then a pinnule to each side.
      const s = 0.006;
      for (const [b, k] of [[p, -s], [p, s], [n, s], [n, -s]] as const) {
        v.copy(b).addScaledVector(side, k);
        position.push(v.x, v.y, v.z);
        reach.push((i + 0.5) / steps);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      for (const sign of [-1, 1])
        for (const at of [0.1, 0.6]) {
          const c = position.length / 3;
          v.lerpVectors(p, n, at);
          position.push(v.x, v.y, v.z);
          v.lerpVectors(p, n, at + 0.22);
          position.push(v.x, v.y, v.z);
          v.lerpVectors(p, n, at + 0.7).addScaledVector(side, sign * w);
          v.y += w * 0.5;
          position.push(v.x, v.y, v.z);
          for (let k = 0; k < 3; k++) reach.push(clamp((i + at) / steps + (k === 2 ? 0.12 : 0)));
          index.push(c, c + 1, c + 2);
        }
    }
  }
  const g = build(position, null, new Array(position.length / 3 * 2).fill(0), index);
  return paint(g, (_x, _y, _z, i) => [0.6 + 0.5 * reach[i], 0.6 + 0.5 * reach[i], 0.6 + 0.5 * reach[i], reach[i]]);
}

/** Anemone: a stout foot and a crown of fingers. */
function anemone(seed: number, far = false): THREE.BufferGeometry {
  const roll = dice(seed);
  const body = lathe([[0, 0], [0.26, 0], [0.24, 0.06], [0.20, 0.2], [0.23, 0.38], [0.27, 0.46], [0.2, 0.5], [0.05, 0.46], [0, 0.45]], far ? 8 : 20, 2);
  const parts = [paint(body, (_x, y) => [0.55, 0.42, 0.4, clamp(y * 0.3)])];
  const fingers = far ? 20 : 52;
  const thick = far ? 0.034 : 0.02;
  for (let i = 0; i < fingers; i++) {
    const q = i * 2.399;
    const ring = 0.08 + 0.16 * Math.sqrt(i / fingers);
    const out = ring * 1.5 + 0.16 * roll();
    const h = 0.36 + 0.26 * roll();
    const path = (far ? [0, 0.55, 1] : [0, 0.3, 0.6, 0.85, 1]).map((t) => new THREE.Vector3(Math.cos(q) * (ring + (out - ring) * t ** 1.6), 0.46 + h * t * (1 - 0.18 * t), Math.sin(q) * (ring + (out - ring) * t ** 1.6)));
    parts.push(paint(pipe(path, (t) => thick * (1 - 0.45 * t) + (t > 0.9 ? 0.007 : 0), far ? 3 : 4), (_x, y) => { const t = clamp((y - 0.46) / h); return [0.7 + 0.5 * t, 0.7 + 0.5 * t, 0.7 + 0.5 * t, 0.15 + 0.85 * t]; }));
  }
  return merge(parts);
}

/** Tube sponges. */
function tubes(seed: number, far = false): THREE.BufferGeometry {
  const roll = dice(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const h = 0.45 + 0.55 * roll();
    const r = 0.07 + 0.045 * roll();
    const outline: Point[] = [[r * 0.7, 0], [r * 0.85, h * 0.2], [r, h * 0.6], [r * 1.12, h * 0.94], [r * 1.05, h], [r * 0.8, h * 0.99], [r * 0.62, h * 0.8], [r * 0.4, h * 0.45]];
    const g = lathe(far ? outline.filter((_, k) => k % 2 === 0 || k === 7) : outline, far ? 7 : 14, 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      const f = 1 + 0.12 * (noise(p.getX(k) * 22 + i * 9, p.getY(k) * 12, p.getZ(k) * 22) - 0.5) * 2;
      p.setX(k, p.getX(k) * f);
      p.setZ(k, p.getZ(k) * f);
    }
    g.rotateX((roll() - 0.5) * 0.6);
    g.rotateZ((roll() - 0.5) * 0.6);
    g.translate((roll() - 0.5) * 0.3, -0.02, (roll() - 0.5) * 0.3);
    g.computeVertexNormals();
    parts.push(paint(g, (_x, y) => [0.7 + 0.4 * y, 0.7 + 0.4 * y, 0.7 + 0.4 * y, clamp(y * 0.7)]));
  }
  return merge(parts);
}

/** Lettuce coral: ruffled plates. */
function plates(seed: number, far = false): THREE.BufferGeometry {
  const roll = dice(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < (far ? 4 : 6); i++) {
    const r = 0.5 - 0.055 * i;
    const g = lathe([[0.05, 0.02], [r * 0.45, 0.05], [r * 0.8, 0.12], [r, 0.22], [r * 0.985, 0.235], [r * 0.78, 0.145], [r * 0.42, 0.075], [0.04, 0.05]].filter((_, k) => !far || k === 0 || k === 2 || k === 3 || k === 5) as Point[], far ? 16 : 30, 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    const turn = roll() * 9;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k);
      const z = p.getZ(k);
      const l = Math.hypot(x, z) / r;
      const a = Math.atan2(z, x);
      const f = 1 - 0.28 * l * noise(Math.cos(a) * 1.4 + turn, Math.sin(a) * 1.4 + i);
      p.setXYZ(k, x * f, p.getY(k) + l * l * 0.06 * Math.sin(a * 7 + turn) + i * 0.075, z * f);
    }
    g.computeVertexNormals();
    g.translate((roll() - 0.5) * 0.16, 0, (roll() - 0.5) * 0.16);
    parts.push(paint(g, (x, y, z) => { const l = clamp(Math.hypot(x, z) * 2); return [0.55 + 0.6 * l, 0.55 + 0.6 * l, 0.55 + 0.6 * l, l * 0.7]; }));
  }
  return merge(parts);
}

/** Barnacles and small cups that coat iron. */
function barnacles(seed: number): THREE.BufferGeometry {
  const roll = dice(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 15; i++) {
    const s = 0.05 + 0.10 * roll() ** 2;
    const g = lathe([[s, 0], [s * 0.72, s * 0.7], [s * 0.42, s * 1.05], [s * 0.18, s * 0.5]], 6, 0.4);
    g.rotateX((roll() - 0.5) * 0.9);
    g.rotateZ((roll() - 0.5) * 0.9);
    const a = roll() * 6.28;
    const r = 0.34 * Math.sqrt(roll());
    g.translate(Math.cos(a) * r, -0.01, Math.sin(a) * r);
    parts.push(paint(g, () => [1, 1, 1, 0]));
  }
  return merge(parts);
}

/** Sea pens: soft quills that stand in the silt and light up in waves. */
function pen(): THREE.BufferGeometry {
  const parts = [paint(pipe([0, 0.25, 0.5, 0.75, 1].map((t) => new THREE.Vector3(0.05 * Math.sin(t * 2), t, 0)), (t) => 0.022 * (1 - 0.6 * t), 6), (_x, y) => [0.8, 0.7, 0.6, y * 0.6])];
  const position: number[] = [];
  const index: number[] = [];
  const reach: number[] = [];
  for (let i = 0; i < 26; i++) {
    const t = 0.22 + (0.76 * i) / 26;
    for (const s of [-1, 1]) {
      const w = 0.20 * Math.sin((i + 2) / 29 * Math.PI) ** 0.7;
      const c = position.length / 3;
      const x = 0.05 * Math.sin(t * 2);
      position.push(x, t, 0, x + s * w, t + w * 0.7, 0.02 * s, x + s * w * 0.9, t + w * 0.7 + 0.035, -0.02 * s, x, t + 0.035, 0);
      reach.push(t * 0.7, t, t, t * 0.7);
      index.push(c, c + 1, c + 2, c, c + 2, c + 3);
    }
  }
  const g = build(position, null, new Array((position.length / 3) * 2).fill(0), index);
  parts.push(paint(g, (_x, _y, _z, i) => [0.8 + 0.4 * reach[i], 0.8 + 0.4 * reach[i], 0.8 + 0.4 * reach[i], reach[i]]));
  return merge(parts);
}

/** Everything that has grown on the lighthouse and around it since 1911. */
export function growth(): THREE.Group {
  const kinds: Record<string, Species> = {
    fan: { shape: fan(5), sway: 0.9, glow: 0.22, colours: [[0.78, 0.07, 0.10], [0.85, 0.30, 0.05], [0.42, 0.08, 0.36], [0.80, 0.62, 0.40]], tall: 1 },
    fan2: { shape: fan(23), sway: 0.9, glow: 0.22, colours: [[0.80, 0.14, 0.05], [0.58, 0.05, 0.16], [0.82, 0.66, 0.42]], tall: 1 },
    feather: { shape: feather(3), sway: 1.0, glow: 0.5, double: true, colours: [[0.82, 0.58, 0.08], [0.72, 0.10, 0.05], [0.16, 0.36, 0.34]], tall: 1 },
    anemone: { shape: anemone(2), sway: 0.9, glow: 0.62, colours: [[0.86, 0.22, 0.20], [0.22, 0.60, 0.42], [0.80, 0.58, 0.36], [0.55, 0.16, 0.48]], tall: 1 },
    tubes: { shape: tubes(9), sway: 0.05, glow: 0.3, colours: [[0.80, 0.50, 0.10], [0.38, 0.16, 0.50], [0.72, 0.24, 0.12]], tall: 1 },
    plates: { shape: plates(4), sway: 0.02, glow: 0.42, colours: [[0.26, 0.46, 0.18], [0.62, 0.34, 0.14], [0.34, 0.22, 0.50]], tall: 0.6 },
    barnacles: { shape: barnacles(8), sway: 0.0001, glow: 0, colours: [[0.36, 0.32, 0.27], [0.26, 0.22, 0.19], [0.40, 0.28, 0.24]], tall: 0.15 },
    pen: { shape: pen(), sway: 0.55, glow: 1.0, double: true, colours: [[0.85, 0.45, 0.22], [0.55, 0.35, 0.75], [0.80, 0.70, 0.55]], tall: 1 },
  };
  // Further away the same species in fewer pieces.
  const far: Record<string, THREE.BufferGeometry> = { fan: fan(5, true), fan2: fan(23, true), feather: feather(3, true), anemone: anemone(2, true), tubes: tubes(9, true), plates: plates(4, true) };
  for (const [name, shape] of Object.entries(far)) kinds[`${name}_far`] = { ...kinds[name], shape };
  const placed: Record<string, { m: THREE.Matrix4; c: RGB }[]> = Object.fromEntries(Object.keys(kinds).map((k) => [k, []]));
  const roll = dice(1871);
  const up = new THREE.Vector3(0, 1, 0);
  const put = (kind: string, at: THREE.Vector3, size: number, lean = new THREE.Vector3(0, 1, 0), turn = roll() * 6.283) => {
    const q = new THREE.Quaternion().setFromUnitVectors(up, lean.normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(up, turn));
    const k = kinds[kind];
    const tone = 0.8 + roll() * 0.4;
    const c = k.colours[Math.floor(roll() * k.colours.length)];
    placed[kind].push({ m: new THREE.Matrix4().compose(at, q, new THREE.Vector3(size, size * (0.85 + roll() * 0.3), size)), c: [c[0] * tone, c[1] * tone, c[2] * tone] });
  };
  const pick = (list: string[]) => list[Math.floor(roll() * list.length)];

  // The gallery: closest to the glass, so it gets the most care. Clumps, with clear stretches between them.
  const clumps = [18, 47, 74, 104, 139, 158, 187, 214, 241, 263, 291, 318, 342];
  for (const c of clumps) {
    const n = 7 + Math.floor(roll() * 7);
    for (let i = 0; i < n; i++) {
      const b = c + (roll() + roll() - 1) * 13;
      const inner = 5.42 + 0.72 * roll();
      put(pick(["anemone", "plates", "tubes", "feather", "barnacles", "anemone", "plates"]), polar(inner, b, -0.11), 0.20 + 0.42 * roll() ** 1.5);
    }
    for (let i = 0; i < 9; i++) {
      const b = c + (roll() + roll() - 1) * 12;
      const y = [0.92, 0.47, 0.03][Math.floor(roll() * 3)];
      const out = polar(1, b);
      put(pick(["barnacles", "barnacles", "anemone", "tubes", "feather"]), polar(6.2, b, y + 0.02), 0.13 + 0.22 * roll(), new THREE.Vector3(out.x * (roll() - 0.4), 1.0, out.z * (roll() - 0.4)));
    }
    const post = Math.round((c - 5) / 30) * 30 + 5;
    const out = polar(1, post);
    put(pick(["fan", "fan2"]), polar(6.22, post + (roll() - 0.5) * 4, roll() * 0.4), 0.95 + 0.55 * roll(), new THREE.Vector3(out.x * 0.2, 1, out.z * 0.2), -((post * Math.PI) / 180) + Math.PI / 2 + (roll() - 0.5) * 0.5);
    put("barnacles", polar(6.2, post, 0.95), 0.32);
    put(pick(["anemone", "tubes", "feather"]), polar(6.2, post, 0.99), 0.24 + 0.14 * roll());
  }
  for (let i = 0; i < 70; i++) put("barnacles", polar(5.5 + 0.7 * roll(), roll() * 360, -0.11), 0.2 + 0.3 * roll());

  // The ridge to the south-west, and single colonies wherever there is rock.
  for (let i = 0; i < 640; i++) {
    const ridge = i < 330;
    const b = ridge ? 222 + (roll() + roll() + roll() - 1.5) * 52 : roll() * 360;
    const r = ridge ? 8 + 11 * roll() : 7.4 + 34 * roll() ** 1.3;
    const at = polar(r, b);
    at.y = seabed(at.x, at.z) - 0.06;
    if (noise(at.x * 0.45, at.z * 0.45, 3) < (ridge ? 0.34 : 0.56)) continue;
    put(`${pick(["fan", "fan2", "fan", "anemone", "plates", "plates", "tubes", "feather"])}_far`, at, (ridge ? 0.75 : 0.6) + 1.35 * roll() ** 1.7);
  }
  for (let i = 0; i < 260; i++) {
    const at = polar(10 + 30 * roll(), 150 + (roll() + roll() - 1) * 170);
    at.y = seabed(at.x, at.z) - 0.05;
    if (noise(at.x * 0.2 + 40, at.z * 0.2) < 0.5) continue;
    put("pen", at, 0.8 + 1.1 * roll());
  }

  const group = new THREE.Group();
  for (const [name, k] of Object.entries(kinds)) {
    const list = placed[name];
    if (!list.length) continue;
    const living: RGB = [0.10 * k.glow, 0.85 * k.glow, 0.80 * k.glow];
    const mesh = new THREE.InstancedMesh(indexed(k.shape), seaMaterial({ sway: k.sway, glow: living, silt: 0.06, double: k.double, shine: 0.02 }), list.length);
    const colour = new THREE.Color();
    list.forEach(({ m, c }, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, colour.setRGB(c[0], c[1], c[2]));
    });
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    group.add(mesh);
  }
  return group;
}
