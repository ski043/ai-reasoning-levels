// A ginger tabby with white paws, curled up asleep on an oxblood velvet cushion.
// Origin on the floor under the middle of the cushion, +z is the cat's front.

import * as THREE from "three";
import { characterMaterial } from "../engine/character-material.ts";
import {
  Tube,
  blend,
  blob,
  castToSurface,
  clamp01,
  coneSdf,
  curvePath,
  ellipsoidSdf,
  merge,
  occlusion,
  paintGeometry,
  place,
  sdfNormal,
  seeded,
  smin,
  smoothstep,
  sphereSdf,
  surface,
  type Paint,
  type Sdf,
} from "./sculpt.ts";

const hex = (s: string) => new THREE.Color(s);
const GINGER = hex("#c97c35");
const GINGER_LIGHT = hex("#dd9a52");
const STRIPE = hex("#863a12");
const CREAM = hex("#f3d9b4");
const WHITE = hex("#f8f1e6");
const PINK = hex("#e2857c");
const DARK = hex("#35160a");
const VELVET = hex("#5f0d1b");
const VELVET_HIGH = hex("#7b1724");
const BRASS = hex("#c59a48");

/** Height of the cushion where the cat lies. */
const REST = 0.07;

// ---------------------------------------------------------------- the body

const SPINE: [[number, number, number], number][] = [
  [[-0.104, 0.128, 0.03], 0.058],
  [[-0.106, 0.14, -0.045], 0.078],
  [[-0.046, 0.149, -0.103], 0.09],
  [[0.044, 0.146, -0.102], 0.087],
  [[0.104, 0.136, -0.05], 0.076],
  [[0.106, 0.124, 0.02], 0.062],
];

const spinePath = curvePath(SPINE.map((s) => s[0]));

/** The spine as many short cones, so the curl of the back has no corners. */
function spineParts(): [Sdf, number][] {
  const count = 14;
  const at = new THREE.Vector3();
  const points = Array.from({ length: count + 1 }, (_, i): [[number, number, number], number] => {
    const t = i / count;
    spinePath(t, at);
    const k = t * (SPINE.length - 1);
    const j = Math.min(SPINE.length - 2, Math.floor(k));
    return [[at.x, at.y, at.z], SPINE[j][1] + (SPINE[j + 1][1] - SPINE[j][1]) * (k - j)];
  });
  return points.slice(1).map((b, i) => [coneSdf(points[i][0], b[0], points[i][1], b[1]), 0.012]);
}

const thigh = ellipsoidSdf([-0.13, 0.124, 0.052], [0.068, 0.078, 0.092], [0, -0.45, 0]);
const torso = blend([
  ...spineParts(),
  [sphereSdf([0.104, 0.142, -0.006], 0.058), 0.025],
  [coneSdf([0.1, 0.118, 0.02], [0.062, 0.108, 0.072], 0.052, 0.042), 0.025],
]);
const haunch = (x: number, y: number, z: number) => smin(torso(x, y, z), thigh(x, y, z), 0.006);
const FRONT_LEGS: [[number, number, number], [number, number, number]][] = [
  [[0.085, 0.102, 0.055], [0.04, 0.091, 0.136]],
  [[0.122, 0.098, 0.048], [0.1, 0.089, 0.134]],
];
const frontLegs = blend(FRONT_LEGS.map(([a, b]): [Sdf, number] => [coneSdf(a, b, 0.031, 0.023), 0.004]));
const bodySdf: Sdf = (x, y, z) => Math.max(haunch(x, y, z), 0.05 - y);

const PAWS: { at: [number, number, number]; yaw: number; size: [number, number, number] }[] = [
  { at: [0.035, 0.092, 0.145], yaw: -0.42, size: [0.029, 0.023, 0.037] },
  { at: [0.099, 0.089, 0.143], yaw: -0.14, size: [0.028, 0.022, 0.036] },
  { at: [-0.072, 0.086, 0.114], yaw: 1.0, size: [0.03, 0.022, 0.046] },
];
const pawSdf = blend(PAWS.map((p): [Sdf, number] => [ellipsoidSdf(p.at, p.size, [0, p.yaw, 0]), 0]));

const TAIL: [number, number, number][] = [
  [-0.122, 0.11, -0.02],
  [-0.194, 0.1, 0.064],
  [-0.156, 0.098, 0.165],
  [-0.058, 0.096, 0.216],
  [0.054, 0.095, 0.222],
  [0.138, 0.099, 0.184],
  [0.174, 0.11, 0.132],
];
const tailRadius = (t: number) =>
  0.028 + 0.009 * Math.sin(Math.PI * Math.min(1, t * 1.15)) - 0.009 * smoothstep(0.72, 1, t);
const tailPath = curvePath(TAIL);
const tailSdf: Sdf = (() => {
  const parts: [Sdf, number][] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i < 10; i++) {
    tailPath(i / 10, a);
    tailPath((i + 1) / 10, b);
    parts.push([coneSdf([a.x, a.y, a.z], [b.x, b.y, b.z], tailRadius(i / 10), tailRadius((i + 1) / 10)), 0.004]);
  }
  return blend(parts);
})();

// ---------------------------------------------------------------- the head

const HEAD_REST = {
  position: new THREE.Vector3(0.062, 0.171, 0.09),
  rotation: new THREE.Euler(0.04, -0.3, -0.17, "YXZ"),
};
const HEAD_AWAKE = {
  position: new THREE.Vector3(0.054, 0.222, 0.1),
  rotation: new THREE.Euler(-0.42, -0.12, 0.13, "YXZ"),
};
/** A touch oversized, as storybook cats are. */
const HEAD_SCALE = 1.07;
const restMatrix = new THREE.Matrix4().compose(
  HEAD_REST.position,
  new THREE.Quaternion().setFromEuler(HEAD_REST.rotation),
  new THREE.Vector3(HEAD_SCALE, HEAD_SCALE, HEAD_SCALE),
);
const restInverse = restMatrix.clone().invert();
const restRotation = new THREE.Matrix3().getNormalMatrix(restMatrix);

const headSdf: Sdf = blend([
  [ellipsoidSdf([0, 0.005, -0.004], [0.083, 0.071, 0.071]), 0],
  [ellipsoidSdf([-0.038, -0.02, 0.018], [0.053, 0.036, 0.046], [0, 0, 0.25]), 0.016],
  [ellipsoidSdf([0.038, -0.02, 0.018], [0.053, 0.036, 0.046], [0, 0, -0.25]), 0.016],
  [sphereSdf([-0.0145, -0.027, 0.059], 0.02), 0.012],
  [sphereSdf([0.0145, -0.027, 0.059], 0.02), 0.012],
  [sphereSdf([0, -0.043, 0.046], 0.019), 0.012],
  [coneSdf([0, 0.018, 0.046], [0, -0.008, 0.068], 0.02, 0.012), 0.016],
  [coneSdf([-0.062, -0.022, 0.014], [-0.101, -0.033, 0.002], 0.017, 0.0015), 0.007],
  [coneSdf([-0.05, -0.034, 0.016], [-0.082, -0.05, 0.006], 0.013, 0.0015), 0.007],
  [coneSdf([0.062, -0.022, 0.014], [0.101, -0.033, 0.002], 0.017, 0.0015), 0.007],
  [coneSdf([0.05, -0.034, 0.016], [0.082, -0.05, 0.006], 0.013, 0.0015), 0.007],
]);

/** Everything, for shading creases. The head is in its sleeping place. */
const headInWorld: Sdf = (() => {
  const e = restInverse.elements;
  return (x, y, z) =>
    HEAD_SCALE *
    headSdf(
      e[0] * x + e[4] * y + e[8] * z + e[12],
      e[1] * x + e[5] * y + e[9] * z + e[13],
      e[2] * x + e[6] * y + e[10] * z + e[14],
    );
})();
const catSdf: Sdf = (x, y, z) =>
  Math.min(bodySdf(x, y, z), frontLegs(x, y, z), pawSdf(x, y, z), tailSdf(x, y, z), headInWorld(x, y, z));
const grounded: Sdf = (x, y, z) => Math.min(catSdf(x, y, z), y - REST + 0.004);

const shade = (p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color, amount = 0.62, reach = 0.045) => {
  const ao = occlusion(grounded, p, n, reach);
  out.multiplyScalar(1 - amount + amount * ao);
};

// ---------------------------------------------------------------- coat

/**
 * The body coat. `along` is the distance in metres along the spine from the
 * rump, `around` the angle from the top of the back.
 */
function bodyPaint(p: THREE.Vector3, n: THREE.Vector3, along: number, around: number, out: THREE.Color): void {
  const radius = Math.hypot(p.x, p.z + 0.01);
  const top = Math.cos(around);
  out.copy(GINGER).lerp(GINGER_LIGHT, smoothstep(0.2, 1, n.y) * 0.5);

  // tabby stripes running down from the spine
  const wave = Math.sin(along * 108 + 0.55 * Math.sin(around * 3 + along * 31));
  let stripe = smoothstep(0.0, 0.85, wave) * smoothstep(-0.2, 0.45, top);
  stripe = Math.max(stripe, smoothstep(0.42, 0.05, Math.abs(Math.atan2(Math.sin(around), top))) * 0.7);
  // softer rings on the haunch
  const onThigh = smoothstep(0.012, 0, thigh(p.x, p.y, p.z));
  const rings = smoothstep(0.1, 0.9, Math.sin(Math.hypot((p.x + 0.13) * 0.6, p.y - 0.1, p.z - 0.085) * 135));
  stripe = stripe * (1 - onThigh) + rings * onThigh * smoothstep(0.1, 0.14, p.y);
  out.lerp(STRIPE, stripe * 0.9);

  // cream bib and belly
  const bib = smoothstep(0.08, 0.04, Math.hypot(p.x - 0.066, p.y - 0.098, p.z - 0.085));
  const belly = smoothstep(0.075, 0.045, radius) * smoothstep(0.16, 0.11, p.y);
  out.lerp(CREAM, Math.max(bib, belly));
  // a soft shadow line where the hind leg folds against the flank
  const hip = thigh(p.x, p.y, p.z);
  const seam = smoothstep(0.02, 0.002, Math.abs(hip - torso(p.x, p.y, p.z))) * smoothstep(0.016, 0.003, hip);
  out.multiplyScalar(1 - 0.42 * seam);
  shade(p, n, out);
}

/**
 * Shrink-wraps a grid around the sculpted body by walking outwards from the
 * spine, so that the rows of vertices run the same way as the stripes.
 */
function buildBody(): THREE.BufferGeometry {
  const spine = spinePath;
  const rings = 33;
  const caps = 5;
  const sides = 22;
  const rows = rings + caps * 2;
  const length = 0.43;
  const up = new THREE.Vector3(0, 1, 0);
  const centre = new THREE.Vector3();
  const before = new THREE.Vector3();
  const after = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const color = new THREE.Color();
  const normals: number[] = [];
  const colors: number[] = [];
  const g = surface(
    sides,
    rows - 1,
    (u, v, out) => {
      const j = Math.round(v * (rows - 1));
      const t = clamp01((j - caps) / (rings - 1));
      // closer together on the back, wider underneath
      const around = u * Math.PI * 2 - 0.35 * Math.sin(u * Math.PI * 2);
      const cap = j < caps ? j / caps - 1 : j >= caps + rings ? (j - caps - rings + 1) / caps : 0;
      const phi = cap * (Math.PI / 2);
      spine(t, centre);
      spine(Math.max(0, t - 0.01), before);
      spine(Math.min(1, t + 0.01), after);
      tangent.subVectors(after, before).setY(0).normalize();
      side.crossVectors(tangent, up);
      dir
        .copy(up)
        .multiplyScalar(Math.cos(around))
        .addScaledVector(side, Math.sin(around))
        .multiplyScalar(Math.cos(phi))
        .addScaledVector(tangent, Math.sin(phi));
      let reach = 0;
      for (let i = 0; i < 80; i++) {
        out.copy(centre).addScaledVector(dir, reach);
        const d = bodySdf(out.x, out.y, out.z);
        const inner = reach > 0.02 && Math.hypot(out.x, out.z + 0.01) < 0.028;
        if (d > -0.0002 || inner || reach > 0.14) break;
        reach += Math.max(-d * 0.8, 0.0004);
      }
      sdfNormal(bodySdf, out, normal);
      bodyPaint(out, normal, t * length + cap * 0.09, around, color);
      normals.push(normal.x, normal.y, normal.z);
      colors.push(color.r, color.g, color.b);
    },
    { poleStart: true, poleEnd: true },
  );
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

/** Front legs stretched out under the chin, in white socks. */
function buildLegs(): THREE.BufferGeometry[] {
  return FRONT_LEGS.map(([from, to]) => {
    const g = new Tube({
      rings: 5,
      sides: 8,
      caps: 2,
      radius: (t) => 0.031 - 0.008 * t,
      color: (_t, _a, out) => out.set("#ffffff"),
      path: curvePath([from, to]),
    }).geometry;
    return paintGeometry(g, (p, n, out) => {
      out.copy(GINGER).lerp(WHITE, smoothstep(0.075, 0.105, p.z));
      shade(p, n, out);
    });
  });
}

const pawPaint: Paint = (p, n, out) => {
  out.copy(WHITE);
  shade(p, n, out, 0.5, 0.035);
};

function buildPaws(): THREE.BufferGeometry[] {
  return PAWS.map((paw) => {
    const [rx, ry, rz] = paw.size;
    const g = blob(paw.size, 12, 8, (_p, _n, out) => out.setScalar(1), (p) => {
      // two grooves make three little toes
      const front = smoothstep(0.35, 0.85, p.z / rz);
      const groove =
        Math.exp(-(((p.x / rx - 0.34) / 0.12) ** 2)) + Math.exp(-(((p.x / rx + 0.34) / 0.12) ** 2));
      p.z -= groove * front * 0.008;
      p.y -= groove * front * 0.0045 * clamp01(p.y / ry + 0.5);
    });
    g.computeVertexNormals();
    const local = g.getAttribute("position").clone();
    place(g, paw.at, [0, paw.yaw, 0]);
    paintGeometry(g, pawPaint);
    const colors = g.getAttribute("color") as THREE.BufferAttribute;
    for (let i = 0; i < local.count; i++) {
      const x = local.getX(i) / rx;
      const front = smoothstep(0.4, 0.8, local.getZ(i) / rz);
      const line = Math.max(Math.exp(-(((x - 0.34) / 0.13) ** 2)), Math.exp(-(((x + 0.34) / 0.13) ** 2)));
      const k = 1 - 0.45 * line * front;
      colors.setXYZ(i, colors.getX(i) * k, colors.getY(i) * k * 0.97, colors.getZ(i) * k * 0.95);
    }
    return g;
  });
}

const tailColor = (t: number, angle: number, out: THREE.Color) => {
  out.copy(GINGER);
  const rings = smoothstep(0.15, 0.7, Math.sin(t * Math.PI * 2 * 6.2 + 0.6 * Math.sin(angle)));
  out.lerp(STRIPE, rings * smoothstep(0.06, 0.16, t) * 0.92);
  out.lerp(CREAM, smoothstep(0.82, 0.88, t));
};

// ---------------------------------------------------------------- the face

function headPaint(p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color): void {
  out.copy(GINGER).lerp(GINGER_LIGHT, smoothstep(0.1, 0.9, n.y) * 0.45);
  const ax = Math.abs(p.x);
  // the tabby "M" on the forehead, running back over the skull
  const top = smoothstep(0.022, 0.04, p.y) * smoothstep(-0.075, -0.03, p.z);
  let stripe = smoothstep(0.0062, 0.0028, ax);
  stripe = Math.max(stripe, smoothstep(0.0065, 0.003, Math.abs(ax - 0.022 - (p.y - 0.04) * 0.25)));
  stripe = Math.max(stripe, smoothstep(0.0065, 0.003, Math.abs(ax - 0.044 - (p.y - 0.04) * 0.5)));
  stripe *= top;
  // two lines running back from the eyes over each cheek
  const around = Math.atan2(p.z, p.y + 0.008);
  const side = smoothstep(0.048, 0.064, ax);
  const c1 = smoothstep(0.17, 0.06, Math.abs(around - 1.4));
  const c2 = smoothstep(0.17, 0.06, Math.abs(around - 1.86));
  stripe = Math.max(stripe, Math.max(c1, c2) * side);
  out.lerp(STRIPE, stripe * 0.9);
  // pale muzzle, chin and eyebrows
  const muzzle = Math.hypot(p.x / 0.046, (p.y + 0.034) / 0.027, (p.z - 0.064) / 0.04);
  out.lerp(CREAM, smoothstep(1.2, 0.85, muzzle));
  out.lerp(CREAM, smoothstep(-0.022, -0.046, p.y) * smoothstep(0.042, 0.07, ax) * 0.7);
  const brow = Math.hypot((ax - 0.034) / 0.024, (p.y - 0.028) / 0.014, (p.z - 0.064) / 0.034);
  out.lerp(CREAM, smoothstep(1.25, 0.25, brow) * 0.68);
}

const headPaintShaded: Paint = (p, n, out) => {
  headPaint(p, n, out);
  const wp = p.clone().applyMatrix4(restMatrix);
  const wn = n.clone().applyMatrix3(restRotation).normalize();
  shade(wp, wn, out, 0.45, 0.035);
};

/** Rows of the head grid as distances from the middle, tight around the stripes. */
const HEAD_ROWS = [0, 0.0045, 0.0115, 0.018, 0.0235, 0.03, 0.0375, 0.044, 0.052, 0.062];

/**
 * Like the body: a grid walked out from the middle of the skull. Its axis runs
 * from ear to ear, so each row is one of the lines that stripes follow.
 */
function buildSkull(): THREE.BufferGeometry {
  // ...then evenly by angle round the cheeks
  const latitudes = [...HEAD_ROWS.map((x) => Math.asin(x / 0.087)), 1.02, 1.24, 1.42];
  const all = [
    -Math.PI / 2,
    ...latitudes.slice(1).reverse().map((a) => -a),
    ...latitudes,
    Math.PI / 2,
  ];
  const around = 32;
  const origin = new THREE.Vector3(0, -0.008, 0);
  const dir = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const color = new THREE.Color();
  const normals: number[] = [];
  const colors: number[] = [];
  const g = surface(
    around,
    all.length - 1,
    (u, v, out) => {
      const lat = all[Math.round(v * (all.length - 1))];
      // angle 0 is the top of the skull; denser over forehead and face
      const a = u * Math.PI * 2 - 0.3 * Math.sin(u * Math.PI * 2 - 1);
      dir.set(Math.sin(lat), Math.cos(lat) * Math.cos(a), Math.cos(lat) * Math.sin(a));
      // walk in from outside, which also catches the tips of the cheek tufts
      let reach = 0.17;
      for (let i = 0; i < 90; i++) {
        out.copy(origin).addScaledVector(dir, reach);
        const d = headSdf(out.x, out.y, out.z);
        if (d < 0.00025) break;
        reach -= Math.max(d * 0.75, 0.0003);
      }
      sdfNormal(headSdf, out, normal);
      headPaintShaded(out, normal, color);
      normals.push(normal.x, normal.y, normal.z);
      colors.push(color.r, color.g, color.b);
    },
    { poleStart: true, poleEnd: true },
  );
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

/** The point of the face straight behind (x, y), lifted a little off the fur. */
function onFace(x: number, y: number, lift = 0.0012): THREE.Vector3 {
  const hit = castToSurface(headSdf, new THREE.Vector3(x, y, 0.16), new THREE.Vector3(0, 0, -1));
  hit.z += lift;
  return hit;
}

function line(
  points: THREE.Vector3[],
  radius: (t: number) => number,
  color: THREE.Color,
  rings = 9,
  sides = 4,
): THREE.BufferGeometry {
  return new Tube({
    rings,
    sides,
    caps: 2,
    radius,
    color: (_t, _a, out) => out.copy(color),
    path: curvePath(points.map((p) => [p.x, p.y, p.z])),
  }).geometry;
}

function buildNoseAndMouth(): THREE.BufferGeometry[] {
  const nose = blob([0.0115, 0.0078, 0.007], 10, 7, (p, _n, out) => {
    out.copy(PINK).multiplyScalar(1 + 0.25 * clamp01(p.y / 0.007) - 0.3 * clamp01(-p.y / 0.007));
  }, (p) => {
    p.x *= 0.72 + 0.42 * clamp01(p.y / 0.0078 + 0.5);
  });
  const tip = onFace(0, -0.0125, 0);
  place(nose, [0, tip.y, tip.z + 0.0005]);
  const mouthColor = hex("#6b2e1c");
  const parts = [nose];
  const philtrum = [onFace(0, -0.019), onFace(0, -0.024), onFace(0, -0.029)];
  parts.push(line(philtrum, () => 0.0012, mouthColor, 3, 3));
  for (const s of [-1, 1]) {
    const lip = [onFace(0, -0.029), onFace(s * 0.0065, -0.0335), onFace(s * 0.0135, -0.0325), onFace(s * 0.018, -0.028)];
    parts.push(line(lip, (t) => 0.00135 - t * 0.0006, mouthColor, 6, 3));
  }
  return parts;
}

function buildWhiskers(): THREE.BufferGeometry[] {
  const color = hex("#fff1da");
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const root = onFace(s * (0.02 + i * 0.002), -0.021 - i * 0.0055, 0);
      const mid = root.clone().add(new THREE.Vector3(s * 0.033, 0.002 - i * 0.0055, 0.008));
      const end = root.clone().add(new THREE.Vector3(s * (0.068 - i * 0.005), -0.004 - i * 0.014, -0.006));
      parts.push(line([root, mid, end], (t) => 0.00095 - t * 0.0007, color, 4, 3));
    }
  }
  return parts;
}

const EYE_Y = 0.0065;
const EYE_X = 0.0345;

function buildClosedEyes(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const u = i / 6;
      const x = s * (0.0185 + 0.031 * u);
      const y = EYE_Y + 0.003 - 0.0085 * Math.sin(Math.PI * u) + 0.0045 * u * u;
      points.push(onFace(x, y, 0.0016));
    }
    parts.push(line(points, (t) => 0.0014 + 0.0017 * Math.sin(Math.PI * Math.min(1, t * 1.15)), DARK, 9, 4));
  }
  return merge(parts);
}

/** Open eyes, built around y = 0 so they can be squeezed shut. */
function buildOpenEyes(): { eyes: THREE.BufferGeometry; glints: THREE.BufferGeometry } {
  const rim = hex("#3a1808");
  const gold = hex("#e2a81f");
  const green = hex("#a9bd3e");
  const black = hex("#0c0503");
  const eyes: THREE.BufferGeometry[] = [];
  const glints: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const centre = onFace(s * EYE_X, EYE_Y, 0);
    const normal = new THREE.Vector3();
    const e = 0.004;
    normal
      .set(
        headSdf(centre.x + e, centre.y, centre.z) - headSdf(centre.x - e, centre.y, centre.z),
        headSdf(centre.x, centre.y + e, centre.z) - headSdf(centre.x, centre.y - e, centre.z),
        headSdf(centre.x, centre.y, centre.z + e) - headSdf(centre.x, centre.y, centre.z - e),
      )
      .normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(normal).normalize();
    const up = normal.clone().cross(right);
    const at = (dx: number, dy: number, lift: number) =>
      centre.clone().addScaledVector(right, dx).addScaledVector(up, dy).addScaledVector(normal, lift);
    const disc = (
      rx: number,
      ry: number,
      raise: number,
      rings: number[],
      segments: number,
      paint: (ring: number, up: number, out: THREE.Color) => void,
    ) => {
      const colors: number[] = [];
      const c = new THREE.Color();
      // rings run from the rim to the middle so that the surface faces outwards
      const g = surface(
        segments,
        rings.length - 1,
        (u, v, out) => {
          const r = rings[Math.round(v * (rings.length - 1))];
          const a = u * Math.PI * 2;
          const dx = Math.cos(a) * r * rx;
          const dy = Math.sin(a) * r * ry;
          const k = (dx / 0.0172) ** 2 + (dy / 0.0158) ** 2;
          out.copy(at(dx, dy, 0.0068 * (1 - k) + raise));
          paint(r, Math.sin(a) * r, c);
          colors.push(c.r, c.g, c.b);
        },
        { poleEnd: true },
      );
      g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      g.translate(0, -EYE_Y, 0);
      return g;
    };
    eyes.push(
      disc(0.0172, 0.0158, 0.0004, [1, 0.85, 0.84, 0.6, 0.32, 0], 18, (r, up, out) => {
        out.copy(green).lerp(gold, smoothstep(0.35, 0.8, r)).multiplyScalar(1 - 0.3 * clamp01(up));
        if (r > 0.845) out.copy(rim);
      }),
      // big round-ish pupils: it is glad to see you
      disc(0.0085, 0.0118, 0.0012, [1, 0.55, 0], 14, (_r, _up, out) => out.copy(black)),
    );
    const big = blob([0.0038, 0.0038, 0.0022], 8, 4, (_p, _n, out) => out.set("#ffffff"));
    const gp = at(-0.0048, 0.0052, 0.0078);
    place(big, [gp.x, gp.y - EYE_Y, gp.z]);
    const small = blob([0.0018, 0.0018, 0.0012], 5, 2, (_p, _n, out) => out.set("#ffffff"));
    const sp = at(0.0055, -0.0045, 0.0076);
    place(small, [sp.x, sp.y - EYE_Y, sp.z]);
    glints.push(big, small);
  }
  return { eyes: merge(eyes), glints: merge(glints) };
}

/** One ear, standing on y = 0 and opening towards +z. */
function buildEar(): THREE.BufferGeometry {
  const height = 0.072;
  const width = 0.038;
  const g = surface(
    16,
    7,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const w = width * (1 - Math.pow(v, 1.5)) + 0.0035 * Math.sqrt(1 - v * v * 0.8);
      const depth = 0.018 * (1 - v) + 0.0035;
      const front = Math.cos(a) >= 0;
      out.set(
        Math.sin(a) * w,
        v * height + (v === 1 ? 0.002 : 0),
        -Math.abs(Math.cos(a)) * depth * (front ? 0.55 : 1.45) - v * v * 0.006,
      );
    },
    { poleEnd: true },
  );
  return paintGeometry(g, (p, n, out) => {
    const v = clamp01(p.y / height);
    const w = width * (1 - Math.pow(v, 1.5)) + 0.0035;
    const across = Math.abs(p.x) / w;
    out.copy(GINGER).lerp(STRIPE, smoothstep(0.55, 0.95, v) * 0.75);
    if (n.z > 0.15) {
      const inner = smoothstep(0.86, 0.6, across) * smoothstep(0.93, 0.72, v);
      out.lerp(PINK, inner);
      out.lerp(CREAM, smoothstep(0.34, 0.08, v) * inner * 0.9);
      out.multiplyScalar(1 - 0.22 * smoothstep(0.6, 0.1, across) * inner * smoothstep(0.6, 0.2, v));
    }
    out.multiplyScalar(0.72 + 0.28 * smoothstep(0, 0.3, v));
  });
}

// ---------------------------------------------------------------- the cushion

function buildCushion(): THREE.BufferGeometry {
  const profile: [number, number][] = [
    [0, 0.004], [0.17, 0.001], [0.25, 0.005], [0.283, 0.021], [0.294, 0.043], [0.288, 0.063],
    [0.266, 0.079], [0.248, 0.091], [0.222, 0.093], [0.186, 0.083], [0.11, 0.07], [0, 0.069],
  ];
  const pleats = 14;
  const fold = (a: number) => Math.pow(Math.abs(Math.sin((a * pleats) / 2)), 0.7);
  const velvet = surface(
    56,
    profile.length - 1,
    (u, v, out) => {
      const i = Math.round(v * (profile.length - 1));
      let [r, y] = profile[i];
      const a = u * Math.PI * 2;
      const depth = Math.exp(-(((i - 6) / 2.4) ** 2));
      r *= 1 - 0.026 * depth * (1 - fold(a)) - 0.004;
      y += 0.006 * depth * (fold(a) - 0.8);
      out.set(Math.sin(a) * r, y, Math.cos(a) * r);
    },
    { poleStart: true, poleEnd: true },
  );
  paintGeometry(velvet, (p, n, out) => {
    const a = Math.atan2(p.x, p.z);
    const r = Math.hypot(p.x, p.z);
    const depth = Math.exp(-(((r - 0.262) / 0.035) ** 2));
    out.copy(VELVET).lerp(VELVET_HIGH, smoothstep(0.3, 1, n.y) * 0.8);
    out.multiplyScalar(1 - 0.34 * depth * (1 - fold(a)) * smoothstep(0.03, 0.07, p.y));
    out.multiplyScalar(0.55 + 0.45 * smoothstep(0.0, 0.04, p.y));
    out.multiplyScalar(0.25 + 0.75 * occlusion(catSdf, p, n, 0.085));
  });

  // a twisted brass cord sewn along the top seam
  const cord = surface(56, 4, (u, v, out) => {
    const a = u * Math.PI * 2;
    const b = v * Math.PI * 2;
    const r = 0.2685 * (1 - 0.022 * (1 - fold(a))) + Math.cos(b) * 0.0058;
    const y = 0.0795 + 0.0052 * (fold(a) - 0.8) + Math.sin(b) * 0.0058;
    out.set(Math.sin(a) * r, y, Math.cos(a) * r);
  });
  paintGeometry(cord, (p, n, out) => {
    const twist = Math.round((Math.atan2(p.x, p.z) / (Math.PI * 2)) * 56) & 1;
    out.copy(BRASS).multiplyScalar((twist ? 0.72 : 1.05) + 0.2 * clamp01(n.y));
    out.multiplyScalar(0.35 + 0.65 * occlusion(catSdf, p, n, 0.06));
  });
  return merge([velvet, cord]);
}

// ---------------------------------------------------------------- assembly

type Kit = {
  cushion: THREE.BufferGeometry;
  body: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  ear: THREE.BufferGeometry;
  lids: THREE.BufferGeometry;
  eyes: THREE.BufferGeometry;
  glints: THREE.BufferGeometry;
};

let cached: Kit | undefined;

/** Geometry is sculpted once and shared by every cat. */
function kit(): Kit {
  if (cached) return cached;
  const open = buildOpenEyes();
  cached = {
    cushion: buildCushion(),
    body: merge([buildBody(), ...buildLegs(), ...buildPaws()]),
    head: merge([buildSkull(), ...buildNoseAndMouth(), ...buildWhiskers()]),
    ear: buildEar(),
    lids: buildClosedEyes(),
    eyes: open.eyes,
    glints: open.glints,
  };
  return cached;
}

export function createSleepingCat(): {
  object: THREE.Group;
  update(time: number, dt: number): void;
  pet(): void;
} {
  const parts = kit();
  const fur = characterMaterial({ color: "#ffffff", vertexColors: true, rim: 0.55 });
  const velvet = characterMaterial({ color: "#ffffff", vertexColors: true, rim: 0.6 });
  const eyeMaterial = characterMaterial({ color: "#ffffff", vertexColors: true, rim: 0, emissive: 0.22 });
  const lidMaterial = characterMaterial({ color: "#ffffff", vertexColors: true, rim: 0 });
  const glintMaterial = new THREE.MeshBasicMaterial({ color: "#fff4dc" });

  const object = new THREE.Group();
  object.name = "sleeping-cat";
  object.add(new THREE.Mesh(parts.cushion, velvet));

  // breathing: the ribs swell, everything resting on the cushion stays put
  const bodyGeometry = parts.body.clone();
  const body = new THREE.Mesh(bodyGeometry, fur);
  object.add(body);
  const bodyPosition = bodyGeometry.getAttribute("position") as THREE.BufferAttribute;
  const bodyNormal = bodyGeometry.getAttribute("normal") as THREE.BufferAttribute;
  const bodyRest = Float32Array.from(bodyPosition.array);
  const swell = new Float32Array(bodyPosition.count);
  for (let i = 0; i < swell.length; i++) {
    const x = bodyRest[i * 3];
    const y = bodyRest[i * 3 + 1];
    const z = bodyRest[i * 3 + 2];
    const ribs = Math.exp(-((x - 0.01) ** 2 + (z + 0.09) ** 2) / (0.085 * 0.085));
    swell[i] = ribs * smoothstep(0.085, 0.19, y);
  }

  const tailBase = curvePath(TAIL);
  let flick = 0;
  let flickPhase = 0;
  let tipLift = 0;
  const tailPoint = (t: number, out: THREE.Vector3) => {
    tailBase(t, out);
    const w = smoothstep(0.45, 1, t);
    const wave = Math.sin(flickPhase - t * 2.6);
    out.y += w * w * (flick * (0.045 + 0.04 * wave) + tipLift);
    out.x += w * w * flick * 0.03 * Math.cos(flickPhase * 0.7);
    out.z += w * w * flick * 0.022 * (0.6 + wave);
  };
  const tail = new Tube({
    rings: 26,
    sides: 10,
    caps: 3,
    radius: tailRadius,
    color: (t, angle, out) => {
      tailColor(t, angle, out);
      // darker underneath, where it lies on the velvet (angle 0 points up)
      out.multiplyScalar(0.76 + 0.24 * clamp01(0.5 + Math.cos(angle)));
    },
    path: tailPoint,
  });
  object.add(new THREE.Mesh(tail.geometry, fur));

  const head = new THREE.Group();
  head.rotation.order = "YXZ";
  head.position.copy(HEAD_REST.position);
  head.scale.setScalar(HEAD_SCALE);
  head.rotation.copy(HEAD_REST.rotation);
  object.add(head);
  head.add(new THREE.Mesh(parts.head, fur));

  const nape = new THREE.Vector3(0.094, 0.128, 0.018);
  const throat = new THREE.Vector3();
  const chin = new THREE.Vector3();
  const neckPath = (t: number, out: THREE.Vector3) => {
    out.lerpVectors(nape, throat, t);
  };
  const reachNeck = () => {
    chin.set(0, -0.018, -0.022).applyEuler(head.rotation).multiplyScalar(HEAD_SCALE);
    throat.copy(head.position).add(chin);
  };
  reachNeck();
  const neck = new Tube({
    rings: 4,
    sides: 9,
    caps: 2,
    radius: (t) => 0.054 - 0.013 * t,
    color: (_t, angle, out) => {
      out.copy(GINGER).lerp(CREAM, smoothstep(0.1, -0.7, Math.cos(angle))).multiplyScalar(0.86);
    },
    path: neckPath,
  });
  neck.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.075, 0.17, 0.06), 0.16);
  object.add(new THREE.Mesh(neck.geometry, fur));

  const ears = [-1, 1].map((side) => {
    const ear = new THREE.Mesh(parts.ear, fur);
    ear.position.set(side * 0.05, 0.047, -0.004);
    ear.rotation.order = "ZYX";
    ear.rotation.set(-0.08, side * 0.3, -side * 0.42);
    head.add(ear);
    return ear;
  });

  const lids = new THREE.Mesh(parts.lids, lidMaterial);
  head.add(lids);
  const eyes = new THREE.Mesh(parts.eyes, eyeMaterial);
  eyes.position.y = EYE_Y;
  eyes.visible = false;
  head.add(eyes);
  const glints = new THREE.Mesh(parts.glints, glintMaterial);
  eyes.add(glints);

  const random = seeded(1224);
  let sincePet = 100;
  let awake = 0;
  let breath = 0;
  let earTime = 1;
  let earIndex = 0;
  let nextEar = 2.5;
  let nextTail = 7;
  let tailTime = 10;

  return {
    object,
    pet() {
      if (sincePet > 2.5) flickPhase = 0;
      sincePet = 0;
      earTime = 0;
      earIndex = 2;
    },
    update(_time: number, dt: number) {
      const step = Math.min(dt, 0.1);
      sincePet += step;
      const target = sincePet < 3.6 ? 1 : 0;
      awake += (target - awake) * (1 - Math.exp(-step * (target ? 4.2 : 2.1)));
      const lift = smoothstep(0.02, 0.96, awake);

      // breathing is a little quicker while awake
      breath = (breath + step * (1.65 + awake * 1.1)) % (Math.PI * 2);
      const inhale = Math.pow(0.5 - 0.5 * Math.cos(breath), 1.3);

      const P = bodyPosition.array as Float32Array;
      const N = bodyNormal.array as Float32Array;
      for (let i = 0; i < swell.length; i++) {
        const k = swell[i] * inhale * 0.0075;
        P[i * 3] = bodyRest[i * 3] + N[i * 3] * k;
        P[i * 3 + 1] = bodyRest[i * 3 + 1] + N[i * 3 + 1] * k + k * 0.4;
        P[i * 3 + 2] = bodyRest[i * 3 + 2] + N[i * 3 + 2] * k;
      }
      bodyPosition.needsUpdate = true;

      head.position.lerpVectors(HEAD_REST.position, HEAD_AWAKE.position, lift);
      head.position.y += inhale * 0.0022 + Math.sin(Math.PI * lift) * 0.008;
      const a = HEAD_REST.rotation;
      const b = HEAD_AWAKE.rotation;
      const nuzzle = awake * Math.sin(sincePet * 2.4) * 0.07;
      head.rotation.set(
        a.x + (b.x - a.x) * lift - inhale * 0.012,
        a.y + (b.y - a.y) * lift,
        a.z + (b.z - a.z) * lift + nuzzle,
      );

      reachNeck();
      neck.update(neckPath);

      let open = smoothstep(0.3, 0.85, awake);
      // one slow, contented blink
      open *= 1 - 0.95 * Math.exp(-(((sincePet - 2.1) / 0.22) ** 2));
      eyes.visible = open > 0.08;
      eyes.scale.y = Math.max(open, 0.08);
      lids.visible = open <= 0.08;

      nextEar -= step;
      if (nextEar <= 0) {
        nextEar = 2.5 + random() * 5;
        earIndex = random() < 0.5 ? 0 : 1;
        earTime = 0;
      }
      earTime += step;
      const twitch = earTime < 0.42 ? Math.sin(earTime * 30) * (1 - earTime / 0.42) : 0;
      ears.forEach((ear, i) => {
        const side = i === 0 ? -1 : 1;
        const t = earIndex === i || earIndex === 2 ? twitch : 0;
        ear.rotation.set(-0.08 + awake * 0.14 - t * 0.22, side * 0.3, -side * (0.42 - awake * 0.14 + t * 0.34));
      });

      nextTail -= step;
      if (nextTail <= 0) {
        nextTail = 8 + random() * 9;
        tailTime = 0;
      }
      tailTime += step;
      const idle = tailTime < 1.6 ? Math.sin((Math.PI * tailTime) / 1.6) ** 2 : 0;
      const petted = sincePet < 4 ? Math.sin(Math.PI * clamp01(sincePet / 4)) ** 0.7 : 0;
      flick = Math.max(petted, idle * 0.28);
      flickPhase += step * (petted > 0.05 ? 8.5 : 5);
      tipLift = 0.0025 * inhale;
      tail.update(tailPoint);
    },
  };
}
