// "You", as a small storybook figure: knitted Christmas jumper, dark trousers,
// slippers and a green bobble hat. Origin between the feet, faces -z.
//
// Everything is modelled facing +z inside a rig that is turned around, so the
// figure's right hand is at negative rig x.

import * as THREE from "three";
import { characterMaterial } from "../engine/character-material.ts";
import {
  Tube,
  blob,
  buildGeometry,
  clamp01,
  curvePath,
  flat,
  merge,
  paintGeometry,
  place,
  seeded,
  smoothstep,
  surface,
  type Paint,
} from "./sculpt.ts";

const hex = (s: string) => new THREE.Color(s);
const RED = hex("#ad1a2c");
const RED_DARK = hex("#7d0f1f");
const SNOW = hex("#f6efe0");
const TROUSERS = hex("#3d4768");
const SKIN = hex("#f0b792");
const BLUSH = hex("#e4706a");
const HAIR = hex("#5b2e15");
const HAIR_LIGHT = hex("#86481f");
const GREEN = hex("#1d7a48");
const GREEN_DARK = hex("#12573a");
const TAN = hex("#8c4c24");
const SOLE = hex("#4a2a16");
const EYE = hex("#2a140c");
const LIP = hex("#8d2b2a");

const TAU = Math.PI * 2;
const HIPS = 0.6;
/** The jumper sits a little low over short storybook legs. */
const SIT = 0.056;
const NECK = 1.12;
const HEAD_SCALE = 1.09;
/** Head centre above the neck pivot, and its radii. */
const HEAD_Y = 0.2;
const HEAD = { x: 0.208, y: 0.19, z: 0.192 };

/**
 * Gives every quad of a `surface` one flat colour (shading stays smooth), which
 * keeps knitted patterns as crisp as real stitches.
 */
function facet(
  smooth: THREE.BufferGeometry,
  columns: number,
  rows: number,
  stitchColor: (column: number, row: number) => THREE.Color,
  shade: (x: number, y: number, z: number) => number = () => 1,
): THREE.BufferGeometry {
  const position = smooth.getAttribute("position");
  const normal = smooth.getAttribute("normal");
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const corner = (i: number, j: number, color: THREE.Color) => {
    // a pole row is a single shared vertex at the very end
    const k = Math.min(j * columns + (i % columns), position.count - 1);
    const x = position.getX(k);
    const y = position.getY(k);
    const z = position.getZ(k);
    positions.push(x, y, z);
    normals.push(normal.getX(k), normal.getY(k), normal.getZ(k));
    const s = shade(x, y, z);
    colors.push(color.r * s, color.g * s, color.b * s);
    return positions.length / 3 - 1;
  };
  const pointed = position.count === rows * columns + 1;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const color = stitchColor(i, j);
      const a = corner(i, j, color);
      const b = corner(i + 1, j, color);
      const c = corner(i, j + 1, color);
      const d = corner(i + 1, j + 1, color);
      indices.push(a, b, c);
      if (!(pointed && j === rows - 1)) indices.push(b, d, c);
    }
  }
  smooth.dispose();
  return buildGeometry(positions, normals, colors, indices);
}

// ---------------------------------------------------------------- legs

function buildLegs(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const leg = surface(12, 5, (u, v, out) => {
      const a = u * TAU;
      const r = 0.072 + 0.028 * smoothstep(0.1, 1, v) + (v < 0.15 ? 0.006 : 0);
      out.set(s * (0.105 - 0.012 * v) + Math.sin(a) * r, 0.085 + v * 0.5, Math.cos(a) * r);
    });
    paintGeometry(leg, (p, n, out) => {
      out.copy(TROUSERS);
      // shadow of the jumper hem and between the legs
      out.multiplyScalar(1 - 0.45 * smoothstep(0.42, 0.54, p.y));
      out.multiplyScalar(1 - 0.3 * clamp01(-s * n.x));
    });
    parts.push(leg);

    const toe: [number, number, number] = [s * 0.108, 0.05, 0.04];
    const slipper = blob([0.086, 0.058, 0.135], 14, 9, flat(TAN), (p) => {
      if (p.y < -0.032) p.y = -0.032 + (p.y + 0.032) * 0.25;
    });
    slipper.computeVertexNormals();
    paintGeometry(slipper, (p, _n, out) => {
      out.copy(TAN).multiplyScalar(0.85 + 0.3 * smoothstep(-0.02, 0.05, p.y));
      if (p.y < -0.025) out.copy(SOLE);
    });
    parts.push(place(slipper, toe, [0, s * 0.16, 0]));

    const fleece = surface(14, 5, (u, v, out) => {
      const a = u * TAU;
      const b = v * TAU;
      const bump = 1 + 0.16 * Math.sin(a * 5 + b * 2);
      const r = 0.071 + Math.cos(b) * 0.023 * bump;
      out.set(s * 0.1 + Math.sin(a) * r, 0.096 + Math.sin(b) * 0.022 * bump, -0.002 + Math.cos(a) * r);
    });
    parts.push(paintGeometry(fleece, (_p, n, out) => out.copy(SNOW).multiplyScalar(0.82 + 0.18 * clamp01(n.y))));

    const pom = blob([0.027, 0.024, 0.027], 7, 4, flat(SNOW));
    parts.push(place(pom, [s * 0.126, 0.098, 0.12]));
  }
  const seat = blob([0.18, 0.085, 0.135], 12, 6, flat(TROUSERS));
  parts.push(place(paintGeometry(seat, (_p, _n, out) => out.copy(TROUSERS).multiplyScalar(0.6)), [0, 0.585, 0]));
  // settle the soles on the floor
  return merge(parts).translate(0, -0.0115, 0);
}

// ---------------------------------------------------------------- jumper

/** Knit chart of one snowflake repeat, 8 stitches wide, top row first. */
const FLAKE = [
  "...X....",
  ".X.X.X..",
  "..XXX...",
  "XXX.XXXX",
  "..XXX...",
  ".X.X.X..",
  "...X....",
];

const TORSO_ROWS = [
  0.555, 0.585, 0.615, 0.645, 0.695, 0.748, 0.772, 0.797, 0.822, 0.847, 0.872, 0.897, 0.922,
  0.947, 0.972, 0.997, 1.021, 1.046, 1.076, 1.108, 1.135,
];

/** (height, half width) of the jumper. */
const TORSO_SHAPE: [number, number][] = [
  [0.55, 0.19], [0.575, 0.216], [0.62, 0.222], [0.66, 0.208], [0.74, 0.21], [0.85, 0.219],
  [0.95, 0.216], [1.02, 0.202], [1.065, 0.176], [1.105, 0.127], [1.14, 0.075],
];

function torsoRadius(y: number): number {
  for (let i = 1; i < TORSO_SHAPE.length; i++) {
    const [y1, r1] = TORSO_SHAPE[i];
    if (y <= y1) {
      const [y0, r0] = TORSO_SHAPE[i - 1];
      return r0 + (r1 - r0) * clamp01((y - y0) / (y1 - y0));
    }
  }
  return TORSO_SHAPE[TORSO_SHAPE.length - 1][1];
}

function stitch(column: number, row: number): THREE.Color {
  const y = (TORSO_ROWS[row] + TORSO_ROWS[row + 1]) / 2;
  if (row < 3) return column % 2 ? RED_DARK : RED; // ribbed hem
  if (y > 0.65 && y < 0.695) return (column % 4) < 2 ? SNOW : RED; // little dashes
  if (y > 0.695 && y < 0.748) return (column + 2) % 4 === 0 ? SNOW : RED;
  const band = row - 5; // 0..10 from the bottom
  if (band === 1 || band === 11) return SNOW; // the two white borders
  if (band >= 3 && band <= 9) {
    return FLAKE[9 - band][(column + 3) % 8] === "X" ? SNOW : RED;
  }
  if (row === 17) return column % 4 === 1 ? SNOW : RED; // falling snow on the shoulders
  return RED;
}

function buildJumper(): THREE.BufferGeometry {
  const columns = 48;
  const rows = TORSO_ROWS.length - 1;
  const smooth = surface(columns, rows, (u, v, out) => {
    const y = TORSO_ROWS[Math.round(v * rows)];
    // half a stitch back, so that one column sits exactly in the middle
    const a = u * TAU - TAU / columns / 2;
    const r = torsoRadius(y);
    const tummy = 1 + 0.07 * Math.max(0, Math.cos(a)) * Math.exp(-(((y - 0.76) / 0.11) ** 2));
    out.set(Math.sin(a) * r * 1.08, y, Math.cos(a) * r * 0.83 * tummy);
  });
  // soft shade under the arms and under the chin
  const knit = facet(smooth, columns, rows, stitch, (x, y, z) => {
    const arm = smoothstep(0.15, 0.23, Math.abs(x)) * smoothstep(0.65, 0.85, y);
    const chin = smoothstep(1.05, 1.13, y) * clamp01(z * 8);
    return 1 - 0.3 * arm - 0.2 * chin;
  });
  knit.translate(0, -HIPS, 0);
  const collar = surface(24, 6, (u, v, out) => {
    const a = u * TAU;
    const b = v * TAU;
    const r = 0.083 + Math.cos(b) * 0.027;
    out.set(Math.sin(a) * r, NECK + 0.012 - HIPS + Math.sin(b) * 0.028, Math.cos(a) * r * 0.95);
  });
  paintGeometry(collar, (p, n, out) => {
    const rib = Math.round((Math.atan2(p.x, p.z) / TAU) * 24);
    out.copy(SNOW).multiplyScalar((rib & 1 ? 0.8 : 1) * (0.8 + 0.2 * clamp01(n.y + 0.5)));
  });
  return merge([knit, collar]);
}

// ---------------------------------------------------------------- head

/** A point on the face, `lift` in front of the skin. Head centred coordinates. */
function onHead(x: number, y: number, lift = 0): THREE.Vector3 {
  const k = 1 - (x / HEAD.x) ** 2 - (y / HEAD.y) ** 2;
  return new THREE.Vector3(x, y, HEAD.z * Math.sqrt(Math.max(k, 0.02)) + lift);
}

function stroke(points: THREE.Vector3[], radius: number, color: THREE.Color): THREE.BufferGeometry {
  return new Tube({
    rings: 7,
    sides: 5,
    caps: 2,
    radius: (t) => radius * (0.6 + 0.4 * Math.sin(Math.PI * t)),
    color: (_t, _a, out) => out.copy(color),
    path: curvePath(points.map((p) => [p.x, p.y, p.z])),
  }).geometry;
}

const skinPaint: Paint = (p, _n, out) => {
  out.copy(SKIN);
  for (const s of [-1, 1]) {
    const d = Math.hypot((p.x - s * 0.118) / 0.052, (p.y + 0.052) / 0.04);
    if (p.z > 0.05) out.lerp(BLUSH, smoothstep(1.15, 0.2, d) * 0.7);
  }
  // shade under the hat brim and the chin
  out.multiplyScalar(1 - 0.24 * smoothstep(0.045, 0.1, p.y) - 0.18 * smoothstep(-0.12, -0.19, p.y));
};

/** Lowest hair at compass angle `a`, as height above the head centre. */
function hairline(a: number): number {
  const c = Math.cos(a);
  const front = smoothstep(0.35, 0.8, c);
  const back = smoothstep(0.1, -0.8, c);
  const fringe = 0.062 + 0.028 * Math.sin(a * 2.6 + 0.6) + 0.012 * Math.sin(a * 13);
  const side = -0.035 + 0.012 * Math.sin(a * 11);
  return side * (1 - front) * (1 - back) + fringe * front + (-0.125 + 0.016 * Math.sin(a * 9)) * back;
}

function buildHead(): THREE.BufferGeometry {
  const skull = blob([HEAD.x, HEAD.y, HEAD.z], 24, 17, skinPaint);
  const parts = [skull];

  for (const s of [-1, 1]) {
    const ear = blob([0.026, 0.042, 0.032], 8, 6, flat(SKIN));
    parts.push(place(ear, [s * 0.202, -0.02, 0]));
    const brow = [
      onHead(s * 0.046, 0.04, 0.004),
      onHead(s * 0.074, 0.052, 0.005),
      onHead(s * 0.104, 0.042, 0.004),
    ];
    parts.push(stroke(brow, 0.0065, HAIR));
  }
  const nose = blob([0.026, 0.022, 0.024], 10, 7, (p, _n, out) => {
    out.copy(SKIN).lerp(BLUSH, smoothstep(0, 0.02, p.z) * 0.45);
  });
  parts.push(place(nose, [0, -0.034, HEAD.z - 0.008]));

  const hair = surface(
    32,
    8,
    (u, v, out) => {
      const a = u * TAU;
      const low = Math.asin(THREE.MathUtils.clamp(hairline(a) / HEAD.y, -0.95, 0.95));
      const t = Math.max(0, (v * 8 - 1) / 7);
      const b = low + (Math.PI / 2 - low) * t;
      // the first row tucks under the skin to close the edge
      const lift = v === 0 ? 0.97 : 1.07 + 0.025 * Math.sin(a * 7 + t * 3) * (1 - t);
      out.set(
        Math.sin(a) * Math.cos(b) * HEAD.x * lift,
        Math.sin(b) * HEAD.y * lift,
        Math.cos(a) * Math.cos(b) * HEAD.z * lift,
      );
    },
    { poleEnd: true },
  );
  paintGeometry(hair, (p, _n, out) => {
    const strand = Math.sin(Math.atan2(p.x, p.z) * 16 + p.y * 40);
    out.copy(HAIR).lerp(HAIR_LIGHT, clamp01(strand) * 0.7);
  });
  parts.push(hair);

  const neck = surface(12, 2, (u, v, out) => {
    const a = u * TAU;
    out.set(Math.sin(a) * 0.066, -HEAD_Y - 0.03 + v * 0.09, Math.cos(a) * 0.062);
  });
  parts.push(paintGeometry(neck, (_p, _n, out) => out.copy(SKIN).multiplyScalar(0.75)));
  return merge(parts);
}

/** Height of the hat's lower edge: worn back, so the face shows. */
const brimHeight = (a: number) => 0.088 + 0.03 * Math.cos(a);

function hatPoint(a: number, t: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
  const low = Math.asin(brimHeight(a) / (HEAD.y * lift));
  const b = low + (Math.PI / 2 - low) * t;
  // taller than the head, slouching a little backwards
  return out.set(
    Math.sin(a) * Math.cos(b) * HEAD.x * lift,
    Math.sin(b) * HEAD.y * lift + 0.062 * t * t,
    Math.cos(a) * Math.cos(b) * HEAD.z * lift - 0.034 * t * t,
  );
}

const BOBBLE: [number, number, number] = [0, HEAD.y * 1.11 + 0.108, -0.044];

function buildHat(): THREE.BufferGeometry {
  const rows = 10;
  const crown = surface(32, rows, (u, v, out) => void hatPoint(u * TAU, v, 1.11, out), { poleEnd: true });
  const knit = facet(crown, 32, rows, (column, row) => {
    if (row === 2 || row === 3) return SNOW;
    if (row === 5 && column % 4 === 0) return SNOW;
    return row === 0 ? GREEN_DARK : GREEN;
  });
  const centre = new THREE.Vector3();
  const brim = surface(40, 5, (u, v, out) => {
    const a = u * TAU;
    const b = v * TAU;
    hatPoint(a, 0, 1.12, centre);
    const rib = 1 + (Math.round(u * 40) & 1 ? -0.1 : 0.06);
    const radial = Math.cos(b) * 0.019 * rib;
    out.set(
      centre.x + Math.sin(a) * radial,
      centre.y + Math.sin(b) * 0.033 + 0.006,
      centre.z + Math.cos(a) * radial,
    );
  });
  paintGeometry(brim, (p, n, out) => {
    const rib = Math.round((Math.atan2(p.x, p.z) / TAU) * 40);
    out.copy(rib & 1 ? GREEN_DARK : GREEN).multiplyScalar(0.85 + 0.2 * clamp01(n.y));
  });
  return merge([knit, brim]);
}

function buildBobble(): THREE.BufferGeometry {
  const r = 0.086;
  const lumps = seeded(7);
  const bumps = Array.from({ length: 26 }, () =>
    new THREE.Vector3(lumps() - 0.5, lumps() - 0.5, lumps() - 0.5).normalize(),
  );
  const d = new THREE.Vector3();
  const tuft = (p: THREE.Vector3) => {
    d.copy(p).normalize();
    let best = 0;
    for (const b of bumps) best = Math.max(best, d.dot(b));
    return smoothstep(0.82, 1, best);
  };
  const g = blob([r, r, r], 16, 12, flat(SNOW), (p) => {
    p.multiplyScalar(0.93 + 0.17 * tuft(p));
  });
  g.computeVertexNormals();
  return paintGeometry(g, (p, _n, out) => {
    const k = tuft(p);
    out.copy(SNOW).multiplyScalar(0.8 + 0.22 * k + 0.08 * clamp01(p.y / r));
  });
}

function buildEyes(): { eyes: THREE.BufferGeometry; glints: THREE.BufferGeometry } {
  const eyes: THREE.BufferGeometry[] = [];
  const glints: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const at = onHead(s * 0.072, -0.004, -0.002);
    const eye = blob([0.0215, 0.028, 0.011], 10, 7, flat(EYE));
    eyes.push(place(eye, [at.x, 0, at.z], [0, s * 0.33, 0]));
    const glint = blob([0.0072, 0.0072, 0.004], 6, 4, flat(SNOW));
    glints.push(place(glint, [at.x - 0.006, 0.009, at.z + 0.0115]));
  }
  return { eyes: merge(eyes), glints: merge(glints) };
}

function buildSmile(): THREE.BufferGeometry {
  return stroke(
    [
      onHead(-0.048, -0.072, 0.003),
      onHead(-0.025, -0.092, 0.004),
      onHead(0, -0.099, 0.004),
      onHead(0.025, -0.092, 0.004),
      onHead(0.048, -0.072, 0.003),
    ],
    0.0075,
    LIP,
  );
}

/** A happy open mouth, shown while waving. */
function buildShout(): THREE.BufferGeometry {
  const g = surface(
    18,
    3,
    (u, v, out) => {
      const a = u * TAU;
      const r = 1 - v;
      const x = Math.sin(a) * 0.046 * r;
      const down = -Math.cos(a);
      const y = -0.078 + (down < 0 ? down * 0.042 : down * 0.012) * r - (1 - r) * 0.012;
      out.copy(onHead(x, y, 0.004 + 0.004 * v));
    },
    { poleEnd: true },
  );
  return paintGeometry(g, (p, _n, out) => {
    out.copy(hex("#4a0d12"));
    if (p.y < -0.1) out.copy(hex("#d4545a"));
  });
}

// ---------------------------------------------------------------- hands

function buildHand(side: number): THREE.BufferGeometry {
  const palm = blob([0.056, 0.07, 0.041], 9, 7, flat(SKIN));
  place(palm, [0, -0.052, 0]);
  const thumb = blob([0.022, 0.039, 0.023], 7, 5, flat(SKIN));
  place(thumb, [-side * 0.024, -0.046, 0.04], [-0.6, 0, 0]);
  return merge([palm, thumb]);
}

// ---------------------------------------------------------------- assembly

type Kit = {
  legs: THREE.BufferGeometry;
  jumper: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  hat: THREE.BufferGeometry;
  bobble: THREE.BufferGeometry;
  eyes: THREE.BufferGeometry;
  glints: THREE.BufferGeometry;
  smile: THREE.BufferGeometry;
  shout: THREE.BufferGeometry;
  hands: THREE.BufferGeometry[];
};

let cached: Kit | undefined;

function kit(): Kit {
  if (cached) return cached;
  const eyes = buildEyes();
  cached = {
    legs: buildLegs(),
    jumper: buildJumper(),
    head: buildHead(),
    hat: buildHat(),
    bobble: buildBobble(),
    eyes: eyes.eyes,
    glints: eyes.glints,
    smile: buildSmile(),
    shout: buildShout(),
    hands: [buildHand(-1), buildHand(1)],
  };
  return cached;
}

export function createGuestFigure(): {
  object: THREE.Group;
  update(time: number, dt: number): void;
  wave(seconds: number): void;
} {
  const parts = kit();
  const material = (rim: number, emissive = 0) =>
    characterMaterial({ color: "#ffffff", vertexColors: true, rim, emissive });
  const cloth = material(0.32);
  const wool = material(0.55);
  const skin = material(0.18, 0.04);
  const eyeMaterial = material(0);
  const glintMaterial = new THREE.MeshBasicMaterial({ color: "#fff6e4" });

  const object = new THREE.Group();
  object.name = "guest-figure";
  const rig = new THREE.Group();
  rig.rotation.y = Math.PI;
  object.add(rig);
  rig.add(new THREE.Mesh(parts.legs, cloth));

  const upper = new THREE.Group();
  upper.position.y = HIPS - SIT;
  rig.add(upper);
  const jumper = new THREE.Mesh(parts.jumper, cloth);
  upper.add(jumper);

  const head = new THREE.Group();
  head.rotation.order = "YXZ";
  head.position.y = NECK - HIPS;
  upper.add(head);
  const face = new THREE.Group();
  face.position.y = HEAD_Y;
  face.scale.setScalar(HEAD_SCALE);
  head.add(face);
  face.add(new THREE.Mesh(parts.head, skin));
  face.add(new THREE.Mesh(parts.hat, wool));
  const bobble = new THREE.Mesh(parts.bobble, wool);
  bobble.position.set(...BOBBLE);
  face.add(bobble);
  const eyes = new THREE.Mesh(parts.eyes, eyeMaterial);
  eyes.position.y = -0.004;
  face.add(eyes);
  eyes.add(new THREE.Mesh(parts.glints, glintMaterial));
  const smile = new THREE.Mesh(parts.smile, eyeMaterial);
  const shout = new THREE.Mesh(parts.shout, eyeMaterial);
  shout.visible = false;
  face.add(smile, shout);

  const arms = [-1, 1].map((side, index) => {
    const shoulder = new THREE.Vector3(side * 0.16, 0.995 - HIPS, 0);
    const elbow = new THREE.Vector3();
    const wrist = new THREE.Vector3();
    const control = new THREE.Vector3();
    const a = new THREE.Vector3();
    const path = (t: number, out: THREE.Vector3) => {
      a.lerpVectors(shoulder, control, t);
      out.lerpVectors(control, wrist, t).lerp(a, 1 - t);
    };
    elbow.set(side * 0.262, 0.85 - HIPS, 0);
    wrist.set(side * 0.292, 0.69 - HIPS, 0.03);
    control.copy(elbow).multiplyScalar(2).addScaledVector(shoulder, -0.5).addScaledVector(wrist, -0.5);
    const sleeve = new Tube({
      rings: 14,
      sides: 10,
      caps: 2,
      radius: (t) => 0.074 - 0.018 * t + 0.009 * smoothstep(0.85, 0.93, t),
      color: (t, angle, out) => {
        out.copy(RED);
        if (t > 0.6 && t < 0.69) out.copy(SNOW);
        if (t > 0.885) out.copy(SNOW).multiplyScalar(Math.round((angle / TAU) * 10) & 1 ? 0.82 : 1);
      },
      path,
    });
    // big enough for every pose, so a raised arm is never culled away
    sleeve.geometry.boundingSphere = new THREE.Sphere(shoulder.clone(), 0.65);
    upper.add(new THREE.Mesh(sleeve.geometry, cloth));
    const hand = new THREE.Mesh(parts.hands[index], skin);
    hand.rotation.order = "ZXY";
    upper.add(hand);
    return { side, shoulder, elbow, wrist, control, sleeve, path, hand };
  });

  const random = seeded(53);
  let clock = 0;
  let waveLeft = 0;
  let waving = 0;
  let nextBlink = 2;
  let blink = 1;
  const direction = new THREE.Vector3();
  const mix = THREE.MathUtils.lerp;

  const pose = (breath: number, sway: number) => {
    const lift = smoothstep(0, 1, waving);
    const flap = Math.sin(clock * 11.5);
    for (const arm of arms) {
      const s = arm.side;
      // at rest the arms hang a little away from the body
      let ex = s * 0.278;
      let ey = 0.85 + breath * 0.004;
      let ez = 0;
      let wx = s * (0.312 + sway * 0.006);
      let wy = 0.69 + breath * 0.006;
      let wz = 0.035;
      if (s < 0) {
        // the right arm goes right up and waves
        ex = mix(ex, -0.37 - flap * 0.02, lift);
        ey = mix(ey, 1.14, lift);
        ez = mix(ez, 0.03, lift);
        wx = mix(wx, -0.455 - flap * 0.12, lift);
        wy = mix(wy, 1.45 - Math.abs(flap) * 0.025, lift);
        wz = mix(wz, 0.07 + flap * 0.02, lift);
      } else {
        // the left one flaps along happily
        ex = mix(ex, 0.3, lift);
        ey = mix(ey, 0.9, lift);
        ez = mix(ez, 0.02, lift);
        wx = mix(wx, 0.42 + flap * 0.015, lift);
        wy = mix(wy, 0.81 + flap * 0.035, lift);
        wz = mix(wz, 0.09, lift);
      }
      arm.shoulder.y = 0.995 - HIPS + breath * 0.004 + (s < 0 ? lift * 0.02 : 0);
      arm.elbow.set(ex, ey - HIPS, ez);
      arm.wrist.set(wx, wy - HIPS, wz);
      arm.control
        .copy(arm.elbow)
        .multiplyScalar(2)
        .addScaledVector(arm.shoulder, -0.5)
        .addScaledVector(arm.wrist, -0.5);
      arm.sleeve.update(arm.path);
      direction.subVectors(arm.wrist, arm.elbow).normalize();
      arm.hand.position.copy(arm.wrist);
      arm.hand.rotation.set(-Math.asin(direction.z), 0, Math.atan2(direction.x, -direction.y));
      arm.hand.scale.setScalar(1 + (s < 0 ? lift * 0.2 : 0));
    }
  };
  pose(0, 0);

  return {
    object,
    wave(seconds: number) {
      waveLeft = Math.max(waveLeft, seconds);
    },
    update(_time: number, dt: number) {
      const step = Math.min(dt, 0.1);
      clock += step;
      waveLeft = Math.max(0, waveLeft - step);
      waving += ((waveLeft > 0 ? 1 : 0) - waving) * (1 - Math.exp(-step * 7));
      const lift = smoothstep(0, 1, waving);

      const breath = Math.sin(clock * 1.75);
      const sway = Math.sin(clock * 0.62);
      jumper.scale.set(1 + breath * 0.008, 1, 1 + breath * 0.018);
      upper.position.x = sway * 0.012 * (1 - lift);
      upper.rotation.z = -sway * 0.02 * (1 - lift) - lift * 0.05;
      upper.rotation.x = -lift * 0.05;
      // little excited hops
      rig.position.y = lift * Math.abs(Math.sin(clock * 5.75)) * 0.03;

      const look = Math.sin(clock * 0.29) * 0.2 + Math.sin(clock * 0.83) * 0.06;
      head.rotation.set(
        mix(Math.sin(clock * 0.7) * 0.035 + breath * 0.008, -0.46, lift),
        look * (1 - lift),
        mix(sway * 0.03, 0.11 + Math.sin(clock * 5.75) * 0.03, lift),
      );
      bobble.position.set(
        BOBBLE[0] + Math.sin(clock * 11.5 - 1) * 0.014 * lift,
        BOBBLE[1] + breath * 0.0015 - Math.abs(Math.cos(clock * 5.75)) * 0.012 * lift,
        BOBBLE[2] - 0.006 * lift,
      );

      nextBlink -= step;
      if (nextBlink <= 0) {
        nextBlink = 2.2 + random() * 3.5;
        blink = 0;
      }
      blink = Math.min(1, blink + step / 0.18);
      eyes.scale.y = 0.12 + 0.88 * Math.abs(blink * 2 - 1);
      smile.visible = waving < 0.45;
      shout.visible = !smile.visible;

      pose(breath, sway);
    },
  };
}
