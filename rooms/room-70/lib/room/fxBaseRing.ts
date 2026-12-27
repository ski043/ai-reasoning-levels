// The foot of the snow globe: a brass rim, dark varnished wood and raised brass letters.
// The letters face the outside world, so the guest of the hotel reads them from behind.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLOBE, TABLE_Y } from "./layout";

const INSCRIPTION = "GRÜSSE VOM MITZIHORN";
const CAP_HEIGHT = 2.05;
const LETTER_GAP = 0.34;
const WORD_GAP = 1.15;
const STROKE_WIDTH = 0.27;
const STROKE_DEPTH = 0.3;
const BEVEL = 0.07;
const LETTER_RADIUS = GLOBE.groundRadius + 0.85;
const RIM_TOP = GLOBE.groundY + 0.6;

type Stroke = THREE.Vector2[];
interface Glyph {
  width: number;
  strokes: Stroke[];
}

const line = (...xy: number[]): Stroke => Array.from({ length: xy.length / 2 }, (_, i) => new THREE.Vector2(xy[2 * i], xy[2 * i + 1]));

/** Part of an ellipse, angles in degrees, counter-clockwise if `to` is larger than `from`. */
function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number): Stroke {
  const steps = Math.ceil(Math.abs(to - from) / 9);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = THREE.MathUtils.degToRad(from + ((to - from) * i) / steps);
    return new THREE.Vector2(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
  });
}

/** A poster alphabet of the 1930s: one stroke width, round bowls, high waists. The cap height is 1. */
const GLYPHS: Record<string, Glyph> = {
  G: { width: 0.88, strokes: [[...arc(0.44, 0.5, 0.44, 0.5, 48, 352), ...line(0.88, 0.44, 0.5, 0.44)]] },
  R: { width: 0.62, strokes: [line(0, 0, 0, 1), [...line(0, 1, 0.3, 1), ...arc(0.3, 0.71, 0.29, 0.29, 85, -85), ...line(0.3, 0.42, 0, 0.42)], line(0.27, 0.42, 0.62, 0)] },
  Ü: { width: 0.68, strokes: [[...line(0, 1), ...arc(0.34, 0.34, 0.34, 0.34, 180, 360), ...line(0.68, 1)], line(0.17, 1.17, 0.17, 1.3), line(0.51, 1.17, 0.51, 1.3)] },
  S: { width: 0.58, strokes: [[...arc(0.3, 0.75, 0.25, 0.25, 35, 262), ...arc(0.28, 0.255, 0.28, 0.255, 82, -152)]] },
  E: { width: 0.5, strokes: [line(0.5, 1, 0, 1, 0, 0, 0.5, 0), line(0, 0.58, 0.42, 0.58)] },
  V: { width: 0.74, strokes: [line(0, 1, 0.37, 0, 0.74, 1)] },
  O: { width: 0.94, strokes: [arc(0.47, 0.5, 0.47, 0.5, 0, 360)] },
  M: { width: 0.88, strokes: [line(0, 0, 0.08, 1, 0.44, 0.26, 0.8, 1, 0.88, 0)] },
  I: { width: 0, strokes: [line(0, 0, 0, 1)] },
  T: { width: 0.62, strokes: [line(0, 1, 0.62, 1), line(0.31, 1, 0.31, 0)] },
  Z: { width: 0.6, strokes: [line(0.02, 1, 0.58, 1, 0, 0, 0.6, 0)] },
  H: { width: 0.66, strokes: [line(0, 0, 0, 1), line(0.66, 0, 0.66, 1), line(0, 0.58, 0.66, 0.58)] },
  N: { width: 0.68, strokes: [line(0, 0, 0, 1, 0.68, 0, 0.68, 1)] },
};

/** Cross section of a letter stroke: x across the stroke, y through the letter. */
const SECTION = (() => {
  const w = STROKE_WIDTH / 2, d = STROKE_DEPTH / 2;
  return line(w, -d + BEVEL, w, d - BEVEL, w - BEVEL, d, -w + BEVEL, d, -w, d - BEVEL, -w, -d + BEVEL, -w + BEVEL, -d, w - BEVEL, -d);
})();

/** Pushes the section along the stroke. Points are (along the text, up, outwards) in metres. */
function sweep(stroke: Stroke, offsetX: number, out: number[]) {
  const path = stroke.map((p) => new THREE.Vector2(offsetX + p.x * CAP_HEIGHT, p.y * CAP_HEIGHT))
    .filter((p, i, all) => i === 0 || p.distanceTo(all[i - 1]) > 1e-3);
  const last = path.length - 1;
  const closed = path[0].distanceTo(path[last]) < 1e-3;
  const side = (i: number) => {
    const d = path[i + 1].clone().sub(path[i]).normalize();
    return new THREE.Vector2(d.y, -d.x);
  };
  const rings = path.map((p, i) => {
    const before = side(i > 0 ? i - 1 : closed ? last - 1 : 0);
    const after = side(i < last ? i : closed ? 0 : last - 1);
    const mitre = before.clone().add(after).normalize();
    mitre.multiplyScalar(1 / Math.max(0.45, mitre.dot(after)));
    return SECTION.map((s) => new THREE.Vector3(p.x + mitre.x * s.x, p.y + mitre.y * s.x, s.y));
  });
  const n = SECTION.length;
  const triangle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => out.push(...a.toArray(), ...b.toArray(), ...c.toArray());
  for (let i = 0; i < last; i++)
    for (let k = 0; k < n; k++) {
      const a = rings[i][k], b = rings[i][(k + 1) % n], c = rings[i + 1][(k + 1) % n], d = rings[i + 1][k];
      triangle(a, c, b);
      triangle(a, d, c);
    }
  if (!closed)
    for (let k = 1; k < n - 1; k++) {
      triangle(rings[0][0], rings[0][k], rings[0][k + 1]);
      triangle(rings[last][0], rings[last][k + 1], rings[last][k]);
    }
}

function letteringGeometry(): THREE.BufferGeometry {
  const flat: number[] = [];
  let x = 0;
  for (const letter of INSCRIPTION) {
    if (letter === " ") {
      x += WORD_GAP;
      continue;
    }
    const { width, strokes } = GLYPHS[letter];
    for (const stroke of strokes) sweep(stroke, x, flat);
    x += width * CAP_HEIGHT + STROKE_WIDTH + LETTER_GAP;
  }
  const length = x - LETTER_GAP;

  // Bend the line of text around the rim, centred in front of the guest
  for (let i = 0; i < flat.length; i += 3) {
    const angle = (length / 2 - flat[i]) / LETTER_RADIUS;
    const radius = LETTER_RADIUS + flat[i + 2];
    const y = flat[i + 1];
    flat[i] = GLOBE.x + radius * Math.sin(angle);
    flat[i + 1] = RIM_TOP + STROKE_WIDTH / 2 - 0.04 + y;
    flat[i + 2] = GLOBE.z - radius * Math.cos(angle);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(flat, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** A ring turned from a smooth curve through the given points (radius outside the snow, height above it). */
function turned(points: [number, number][], steps: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(([r, y]) => new THREE.Vector3(GLOBE.groundRadius + r, GLOBE.groundY + y, 0)), false, "centripetal");
  const profile = curve.getSpacedPoints(steps).map((p) => new THREE.Vector2(p.x, p.y));
  const geometry = new THREE.LatheGeometry(profile, 192).toNonIndexed();
  geometry.translate(GLOBE.x, 0, GLOBE.z);
  geometry.deleteAttribute("uv");
  return geometry;
}

/** The whole foot in one geometry. The attribute `aWood` is 0 for brass and 1 for wood. */
export function createBaseRingGeometry(): THREE.BufferGeometry {
  const bottom = TABLE_Y - GLOBE.groundY;
  const parts = [
    { geometry: letteringGeometry(), wood: 0 },
    { geometry: turned([[0.32, -0.9], [0.34, 0.2], [0.42, 0.52], [0.62, 0.6], [1.05, 0.6], [1.28, 0.5], [1.36, 0.25], [1.38, -0.3]], 20), wood: 0 },
    { geometry: turned([[1.3, -0.35], [1.5, 0.05], [2.4, 0.28], [3.7, 0.2], [4.9, -0.25], [5.5, -1.0], [5.5, -1.7], [5.9, -2.1], [6.9, -2.3], [7.2, bottom]], 34), wood: 1 },
  ];
  const geometries = parts.map(({ geometry, wood }) => {
    const count = geometry.getAttribute("position").count;
    return geometry.setAttribute("aWood", new THREE.BufferAttribute(new Uint8Array(count).fill(wood), 1));
  });
  const merged = mergeGeometries(geometries);
  geometries.forEach((g) => g.dispose());
  return merged;
}
