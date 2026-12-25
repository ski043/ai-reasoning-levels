// The tree and what is under it.

import * as THREE from "three";
import { TREE } from "../layout.ts";
import { bulbColor, type Context } from "./context.ts";
import { addTuft, bow, flush, needleBatch } from "./foliage.ts";
import { range, type V3 } from "./geo.ts";

const BOTTOM = 0.46;
const TOP = 2.42;

/** Outer radius of the tree at height y. */
function spread(y: number): number {
  const t = (y - BOTTOM) / (TOP - BOTTOM);
  return 0.08 + 0.7 * Math.pow(Math.max(0, 1 - t), 0.92);
}

function tree(ctx: Context) {
  const { b, rand } = ctx;
  const { x, z } = TREE;
  // pot and trunk
  b.lathe("ceramicRed", [[0.001, 0], [0.19, 0], [0.24, 0.05], [0.29, 0.34], [0.31, 0.36], [0.3, 0.39], [0.27, 0.38], [0.001, 0.34]], 30, { at: [x, 0, z] });
  b.tube("ribbonGold", range(0, Math.PI * 2, 20).slice(0, 20).map((a) => [x + Math.cos(a) * 0.268, 0.22, z + Math.sin(a) * 0.268] as V3), 0.016, 50, 7, { closed: true, chart: false });
  bow(ctx, "ribbonGold", [x - 0.2, 0.22, z + 0.2], 0.12, [0, -0.78, 0]);
  b.cylinder("bark", 0.065, 0.02, TOP - 0.3, 9, { at: [x, 0.3 + (TOP - 0.3) / 2, z], chart: false });
  // dark heart, so the tree never looks hollow
  b.lathe("treeCore", [[0.36, BOTTOM + 0.1], [0.27, 1.0], [0.16, 1.6], [0.04, 2.25]], 14, { at: [x, 0, z], chart: false });

  const batch = needleBatch();
  const tips: { p: THREE.Vector3; y: number; a: number }[] = [];
  const tiers = 17;
  for (let tier = 0; tier < tiers; tier++) {
    const t = tier / (tiers - 1);
    const y = BOTTOM + 0.08 + t * (TOP - BOTTOM - 0.16);
    const r = spread(y);
    const branches = Math.round(13 - t * 7);
    for (let i = 0; i < branches; i++) {
      const a = (i / branches) * Math.PI * 2 + tier * 2.39 + rand.range(-0.18, 0.18);
      const len = r * rand.range(0.82, 1.08);
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const root = new THREE.Vector3(x, y + 0.07, z);
      const mid = new THREE.Vector3(x, y - 0.02, z).addScaledVector(dir, len * 0.6);
      const end = new THREE.Vector3(x, y - 0.045 + rand.range(-0.02, 0.05), z).addScaledVector(dir, len);
      const curve = new THREE.QuadraticBezierCurve3(root, mid, end);
      b.tube("twig", [root.toArray(), curve.getPoint(0.5).toArray(), end.toArray()], (s) => 0.012 * (1 - s) + 0.003, 5, 4, { chart: false });
      const tufts = Math.max(3, Math.round(len * 24));
      const side = new THREE.Vector3(-dir.z, 0, dir.x);
      for (let k = 0; k < tufts; k++) {
        const s = 0.22 + (0.8 * (k + 0.5)) / tufts;
        const p = curve.getPoint(Math.min(1, s));
        const sideways = ((k % 3) - 1) * len * 0.2 * (1 - s * 0.55);
        p.addScaledVector(side, sideways + rand.range(-0.025, 0.025));
        p.y += rand.range(-0.035, 0.035);
        const d = dir.clone().addScaledVector(side, ((k % 3) - 1) * 0.7).add(new THREE.Vector3(0, rand.range(-0.15, 0.45), 0));
        const roll = rand.next();
        const key = roll < 0.4 ? "needle" : roll < 0.68 ? "needleBlue" : "needleLight";
        addTuft(ctx, batch[s > 0.8 && roll > 0.3 ? "needleLight" : key], p, d, 0.105 - t * 0.025, 9);
      }
      tips.push({ p: end, y, a });
    }
  }
  // the leader at the very top
  for (let k = 0; k < 14; k++) {
    addTuft(ctx, batch.needle, new THREE.Vector3(x, TOP - 0.2 + k * 0.022, z), new THREE.Vector3(Math.cos(k * 2.4), 0.9, Math.sin(k * 2.4)), 0.085 - k * 0.003, 8);
  }
  flush(ctx, batch);

  // fairy lights in a spiral just inside the branch tips
  const hues = [0, 0, 1, 0, 4, 0, 3, 0, 2];
  const turns = 8.5;
  const count = 128;
  const path: V3[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    // spaced so the bulbs thin out towards the narrow top
    const u = 1 - Math.pow(1 - t, 1.35);
    const y = BOTTOM + 0.1 + u * (TOP - BOTTOM - 0.24);
    const a = u * turns * Math.PI * 2;
    const r = spread(y) * (0.9 + 0.08 * Math.sin(i * 7.3));
    const p: V3 = [x + Math.cos(a) * r, y - 0.015 + Math.sin(i * 3.1) * 0.03, z + Math.sin(a) * r];
    path.push(p);
    const c = hues[i % hues.length];
    ctx.anchors.bulbs.push({ p, c });
    ctx.lights.push({ type: "sphere", group: 0, pos: p, radius: 0.012, color: bulbColor(c, 0.0048) });
  }
  b.tube("lacquerBlack", path.map((p) => [x + (p[0] - x) * 0.96, p[1], z + (p[2] - z) * 0.96] as V3), 0.0025, count * 2, 3, { chart: false });

  // baubles hang just below branch tips
  const colours = ["baubleRed", "gold", "baubleRed", "silver", "gold", "baubleBlue", "baubleRed"];
  let loose = 0;
  tips.forEach((tip, i) => {
    if (i % 2 !== 0) return;
    const size = rand.range(0.028, 0.052) * (1 - (tip.y - BOTTOM) * 0.12);
    const out = new THREE.Vector3(tip.p.x - x, 0, tip.p.z - z).normalize();
    const p = tip.p.clone().addScaledVector(out, -0.015);
    p.y -= size + 0.03;
    const at = p.toArray() as V3;
    const material = colours[(i / 2) % colours.length];
    const bauble = () => {
      b.sphere(material, size, 16, 12, { at, chart: false });
      b.cylinder("brass", size * 0.26, size * 0.26, size * 0.3, 8, { at: [at[0], at[1] + size * 1.02, at[2]], chart: false });
      b.tube("rope", [[at[0], at[1] + size * 1.1, at[2]], tip.p.toArray()], 0.0012, 2, 3, { chart: false });
    };
    // some of them come loose when the room is shaken
    if (i % 6 === 0 && loose < 14) b.object(`bauble_${loose++}`, at, bauble);
    else bauble();
  });
  // candy canes
  for (let i = 1; i < tips.length; i += 9) {
    const tip = tips[i];
    const p = tip.p;
    const s = 0.85;
    b.tube(
      "candy",
      [
        [p.x, p.y - 0.17 * s, p.z],
        [p.x, p.y - 0.06 * s, p.z],
        [p.x, p.y - 0.005, p.z],
        [p.x + Math.cos(tip.a) * 0.028, p.y + 0.02, p.z + Math.sin(tip.a) * 0.028],
        [p.x + Math.cos(tip.a) * 0.055, p.y - 0.012, p.z + Math.sin(tip.a) * 0.055],
      ],
      0.0095,
      18,
      7,
      { caps: true, chart: false },
    );
  }

  // the star
  b.object("star", [x, TOP + 0.17, z], () => {
    b.group({ at: [x, TOP + 0.17, z], rot: [0, -0.62, 0] }, () => {
      const position: number[] = [];
      const normal: number[] = [];
      const pt = (i: number): V3 => {
        const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
        const r = i % 2 ? 0.062 : 0.16;
        return [Math.cos(a) * r, Math.sin(a) * r, 0];
      };
      for (const front of [1, -1]) {
        for (let i = 0; i < 10; i++) {
          const p0: V3 = [0, 0, 0.042 * front];
          const p1 = pt(front > 0 ? i : i + 1);
          const p2 = pt(front > 0 ? i + 1 : i);
          const n = new THREE.Vector3()
            .subVectors(new THREE.Vector3(...p1), new THREE.Vector3(...p0))
            .cross(new THREE.Vector3().subVectors(new THREE.Vector3(...p2), new THREE.Vector3(...p0)))
            .normalize();
          position.push(...p0, ...p1, ...p2);
          for (let k = 0; k < 3; k++) normal.push(n.x, n.y, n.z);
        }
      }
      b.triangles("star", position, normal);
    });
    b.cylinder("brass", 0.016, 0.02, 0.07, 8, { at: [x, TOP + 0.02, z], chart: false });
  });
  ctx.lights.push({ type: "sphere", group: 0, pos: [x - 0.08, TOP + 0.17, z + 0.11], radius: 0.05, color: [0.09, 0.062, 0.022] });
}

type Present = { x: number; z: number; w: number; h: number; d: number; yaw: number; paper: string; ribbon: string; y?: number };

function presents(ctx: Context) {
  const { b } = ctx;
  const list: Present[] = [
    { x: 1.98, z: -2.72, w: 0.4, h: 0.3, d: 0.34, yaw: 0.35, paper: "wrapRed", ribbon: "ribbonGold" },
    { x: 2.02, z: -2.7, w: 0.22, h: 0.17, d: 0.22, yaw: -0.2, paper: "wrapCream", ribbon: "ribbonRed", y: 0.3 },
    { x: 2.45, z: -1.55, w: 0.34, h: 0.19, d: 0.26, yaw: -0.5, paper: "wrapGreen", ribbon: "ribbonRed" },
    { x: 2.95, z: -1.62, w: 0.28, h: 0.34, d: 0.28, yaw: 0.3, paper: "wrapKraft", ribbon: "ribbonRed" },
    { x: 2.08, z: -1.98, w: 0.24, h: 0.14, d: 0.32, yaw: 1.0, paper: "wrapBlue", ribbon: "ribbonWhite" },
    { x: 3.18, z: -2.18, w: 0.36, h: 0.24, d: 0.42, yaw: -0.15, paper: "wrapCream", ribbon: "ribbonGold" },
    { x: 2.56, z: -2.8, w: 0.46, h: 0.16, d: 0.3, yaw: -0.1, paper: "wrapGreen", ribbon: "ribbonGold" },
    { x: 3.2, z: -2.75, w: 0.3, h: 0.42, d: 0.28, yaw: 0.5, paper: "wrapRed", ribbon: "ribbonWhite" },
    { x: 1.73, z: -2.3, w: 0.15, h: 0.12, d: 0.15, yaw: 0.7, paper: "wrapRed", ribbon: "ribbonWhite" },
  ];
  list.forEach((p, i) => {
    const y0 = p.y ?? 0;
    const centre: V3 = [p.x, y0 + p.h / 2, p.z];
    b.object(`present_${i}`, centre, () => {
      b.group({ at: centre, rot: [0, p.yaw, 0] }, () => {
        b.box(p.paper, [p.w, p.h, p.d], { radius: 0.008, density: 0.9, uvOffset: [i * 0.13, i * 0.29] });
        const t = 0.035;
        b.box(p.ribbon, [t, p.h + 0.006, p.d + 0.006], { faces: "YZz", radius: 0.003, chart: false });
        b.box(p.ribbon, [p.w + 0.008, p.h + 0.008, t], { faces: "XxY", radius: 0.003, chart: false });
        if (!(i === 0)) bow(ctx, p.ribbon, [0, p.h / 2 + 0.012, 0], Math.min(p.w, p.d) * 0.36, [-1.25, p.yaw * 0.5, 0]);
      });
    });
  });
}

export function buildChristmas(ctx: Context): void {
  tree(ctx);
  presents(ctx);
}
