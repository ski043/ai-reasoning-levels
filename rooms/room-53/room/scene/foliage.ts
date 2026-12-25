// Needles, bows and berries: everything evergreen.

import * as THREE from "three";
import type { Context } from "./context.ts";
import type { V3 } from "./geo.ts";

const v = () => new THREE.Vector3();

/**
 * A tuft of needles growing from `base` roughly along `dir`. Needles are single
 * tapered triangles, lit from both sides.
 */
export function addTuft(
  ctx: Context,
  out: { position: number[]; normal: number[] },
  base: THREE.Vector3,
  dir: THREE.Vector3,
  length: number,
  count: number,
): void {
  const { rand } = ctx;
  const axis = dir.clone().normalize();
  const side = v().crossVectors(axis, Math.abs(axis.y) > 0.9 ? v().set(1, 0, 0) : v().set(0, 1, 0)).normalize();
  const up = v().crossVectors(side, axis).normalize();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand.range(-0.4, 0.4);
    const spread = rand.range(0.45, 1.05);
    const d = axis
      .clone()
      .multiplyScalar(Math.cos(spread))
      .addScaledVector(side, Math.cos(a) * Math.sin(spread))
      .addScaledVector(up, Math.sin(a) * Math.sin(spread));
    const len = length * rand.range(0.75, 1.2);
    const root = base.clone().addScaledVector(axis, rand.range(-0.02, 0.02));
    const tip = root.clone().addScaledVector(d, len);
    const across = v().crossVectors(d, axis).normalize();
    if (across.lengthSq() < 0.5) across.copy(side);
    const w = len * 0.11;
    const p0 = root.clone().addScaledVector(across, w);
    const p1 = root.clone().addScaledVector(across, -w);
    const n = v().crossVectors(v().subVectors(p1, p0), v().subVectors(tip, p0)).normalize();
    if (n.y < 0) n.negate();
    out.position.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, tip.x, tip.y, tip.z);
    // Lean the normals upwards for a soft, even shading of the whole bough.
    n.y += 0.6;
    n.normalize();
    for (let k = 0; k < 3; k++) out.normal.push(n.x, n.y, n.z);
  }
}

export type NeedleBatch = Record<"needle" | "needleLight" | "needleBlue", { position: number[]; normal: number[] }>;

export function needleBatch(): NeedleBatch {
  return {
    needle: { position: [], normal: [] },
    needleLight: { position: [], normal: [] },
    needleBlue: { position: [], normal: [] },
  };
}

export function flush(ctx: Context, batch: NeedleBatch): void {
  for (const [material, data] of Object.entries(batch)) {
    if (data.position.length) ctx.b.triangles(material, data.position, data.normal);
  }
}

/** A thick evergreen garland along a smooth path. */
export function garland(
  ctx: Context,
  points: V3[],
  options: { thickness?: number; density?: number; berries?: number } = {},
): THREE.CatmullRomCurve3 {
  const { b, rand } = ctx;
  const thickness = options.thickness ?? 0.085;
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const length = curve.getLength();
  b.tube("twig", points, 0.012, Math.ceil(length * 14), 5, { chart: false });
  const batch = needleBatch();
  const count = Math.round(length * (options.density ?? 130));
  for (let i = 0; i < count; i++) {
    const t = (i + rand.next()) / count;
    const at = curve.getPointAt(Math.min(1, t));
    const tangent = curve.getTangentAt(Math.min(1, t));
    const radial = v().set(rand.range(-1, 1), rand.range(-1, 1), rand.range(-1, 1));
    radial.addScaledVector(tangent, -radial.dot(tangent)).normalize();
    const dir = radial.clone().addScaledVector(tangent, rand.range(-0.9, 0.9));
    const base = at.clone().addScaledVector(radial, rand.range(0, thickness * 0.45));
    const key = rand.next() < 0.45 ? "needle" : rand.next() < 0.5 ? "needleLight" : "needleBlue";
    addTuft(ctx, batch[key], base, dir, thickness * 0.85, 7);
  }
  flush(ctx, batch);
  const berries = options.berries ?? Math.round(length * 5);
  for (let i = 0; i < berries; i++) {
    const at = curve.getPointAt(rand.next());
    const off = v().set(rand.range(-1, 1), rand.range(-0.4, 1), rand.range(0.2, 1)).normalize();
    for (let k = 0; k < 3; k++) {
      b.sphere("berry", 0.013, 7, 5, {
        chart: false,
        at: [
          at.x + off.x * thickness * 0.75 + rand.range(-0.014, 0.014),
          at.y + off.y * thickness * 0.75 + rand.range(-0.014, 0.014),
          at.z + off.z * thickness * 0.75 + rand.range(-0.014, 0.014),
        ],
      });
    }
  }
  return curve;
}

/** A tied bow with two loops and two tails, facing +z. */
export function bow(ctx: Context, material: string, at: V3, size: number, rot: V3 = [0, 0, 0]): void {
  const { b } = ctx;
  b.group({ at, rot }, () => {
    for (const s of [-1, 1]) {
      b.tube(
        material,
        [
          [0, 0, 0],
          [s * size * 0.55, size * 0.32, size * 0.1],
          [s * size, size * 0.05, size * 0.06],
          [s * size * 0.55, -size * 0.2, size * 0.1],
          [0, 0, 0],
        ],
        size * 0.085,
        18,
        6,
        { chart: false },
      );
      b.tube(
        material,
        [
          [0, 0, size * 0.05],
          [s * size * 0.3, -size * 0.5, size * 0.12],
          [s * size * 0.55, -size * 1.15, size * 0.05],
        ],
        (t) => size * (0.085 - 0.03 * t),
        10,
        5,
        { chart: false },
      );
    }
    b.sphere(material, size * 0.17, 8, 6, { chart: false });
  });
}

/** A wreath facing +z. */
export function wreath(ctx: Context, at: V3, radius: number, rot: V3 = [0, 0, 0]): void {
  const { b } = ctx;
  b.group({ at, rot }, () => {
    const ring: V3[] = Array.from({ length: 13 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      return [Math.cos(a) * radius, Math.sin(a) * radius, 0.04];
    });
    garland(ctx, ring, { thickness: radius * 0.34, density: 170, berries: 16 });
    bow(ctx, "ribbonRed", [0, -radius, 0.12], radius * 0.42);
    for (const [a, material] of [[0.6, "gold"], [2.5, "baubleRed"], [4.1, "silver"]] as const) {
      b.sphere(material, radius * 0.11, 12, 8, {
        chart: false,
        at: [Math.cos(a) * radius, Math.sin(a) * radius, radius * 0.36],
      });
    }
  });
}
