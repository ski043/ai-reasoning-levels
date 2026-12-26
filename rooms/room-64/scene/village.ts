import * as T from "three";
import { coastline } from "./shore";
import type { RoomUniforms } from "./assets";
import {
  Painted,
  Glows,
  sin,
  cos,
  TAU,
  PI,
  abs,
  pow,
  rgb,
  scale,
  add,
  generator,
  type V3,
  type RGB,
} from "./primitives";
export const WATER = -4.15;

export function village(parent: T.Group, uniforms: RoomUniforms, lowPower: boolean) {
  const m = new Painted(),
    halo = new Glows(),
    rnd = generator(647238);
  const random = (lo: number, hi: number) => lo + (hi - lo) * rnd();
  const shore = coastline(m, halo, WATER, lowPower);
  const snow = rgb(0x899cc2),
    lilac = rgb(0x5c709f),
    warm = rgb(0xffbc68),
    gold = rgb(0xffcc75);
  const night = rgb(0x0d1732),
    timber = rgb(0x321f2a),
    vermilion = rgb(0xb63b24),
    teal = rgb(0x16344a);
  const point = (x: number, y: number, z: number, rx: number, rz: number, angle: number): V3 => [
    x + rx * cos(angle) - rz * sin(angle),
    y,
    z + rx * sin(angle) + rz * cos(angle),
  ];

  // Dark layered basalt with a thin snow cap
  function island(x: number, z: number, rx: number, rz: number, level: number, n = 20) {
    const heights: number[] = [],
      radii: number[] = [];
    for (let i = 0; i < n; i++) {
      radii.push(random(0.82, 1.12));
      heights.push(random(-0.21, 0.18));
    }
    const pt = (i: number, k: number, h: number): V3 => [
      x + cos((i / n) * TAU) * rx * radii[i % n] * k,
      h,
      z + sin((i / n) * TAU) * rz * radii[i % n] * k,
    ];
    for (let i = 0; i < n; i++) {
      const low = scale(night, random(0.55, 1.3));
      const color = scale(teal, random(0.59, 0.94));
      const a = pt(i, 0.86, level + heights[i]),
        b = pt(i + 1, 0.86, level + heights[(i + 1) % n]);
      const c = pt(i, 0.8, level + 0.064),
        d = pt(i + 1, 0.8, level + 0.064);
      m.quad(pt(i, 1, WATER - 0.3), pt(i + 1, 1, WATER - 0.3), b, a, low, low, color, color);
      m.quad(a, b, d, c, lilac, lilac, snow, snow);
      m.tri(c, d, [x, level + 0.075, z], lilac);
    }
  }
  // At the far shore a few tapering silhouettes suffice. Closer trees have
  // distinct snow-covered limbs, visible from either end of the balcony.
  function pine(x: number, y: number, z: number, h: number, detail: number) {
    const w = h * random(0.135, 0.232),
      base = scale(rgb(0x081d30), random(0.58, 1.24));
    const lean = random(-0.12, 0.12);
    if (detail) {
      shore.cedar(x, y, z, h, detail >= 2);
      return;
    }
    const needles = scale(rgb(0x254058), random(0.53, 1));
    for (let i = 0; i < 4; i++) {
      const t = i / 4;
      const yy = y + h * (0.12 + t * 0.73),
        xx = x + lean * (yy - y);
      const s = w * (1 - t * 0.75) * random(0.82, 1.15);
      const c = scale(base, 1 + t * 0.38);
      m.tri([xx - s, yy, z], [xx + s, yy, z], [xx + h * 0.025, yy + h * 0.42, z], base, c, needles);
    }
  }

  function house(x: number, y: number, z: number, w: number, stories: number, front: boolean) {
    const depth = w * random(0.52, 0.84);
    const eave = w * 0.11;
    const lit = scale(warm, random(0.66, 1.37) * (front ? 0.863 : 1));
    const body = scale(rgb(0x222338), random(0.65, 1.52));
    for (let f = 0; f < stories; f++) {
      const dy = y + f * w * 0.329;
      const half = w * (0.5 - f * 0.05);
      const wall = dy + w * 0.18,
        h = w * 0.181;
      m.box(x, wall, z, half * 2, w * 0.361, depth, body);
      const windows = front ? 6 : 4;
      for (let i = 0; i < windows; i++) {
        const xx = x + half * 1.82 * ((i + 0.5) / windows - 0.5);
        const k = rnd();
        const color = k < 0.23 ? rgb(0x232842) : scale(lit, random(0.68, 1.25));
        const a = (half * 0.8) / windows;
        const depthZ = z + depth * 0.504;
        m.quad(
          [xx - a, wall - h / 2, depthZ],
          [xx + a, wall - h / 2, depthZ],
          [xx + a, wall + h / 2, depthZ],
          [xx - a, wall + h / 2, depthZ],
          color,
          color,
          scale(color, 0.72),
          scale(color, 0.72)
        );
        if (front && !lowPower) {
          m.box(xx, wall, depthZ + 0.02, 0.021, h, 0.034, timber);
          m.box(xx, wall + 0.023, depthZ + 0.02, a * 2, 0.028, 0.035, timber);
        }
      }
      if (front || rnd() < 0.74) halo.add(x, wall, z + depth * 0.61, w * 1.58, scale(lit, front ? 0.35 : 0.22));
      const edgeY = dy + w * 0.351;
      const ridgeY = edgeY + 0.164 * w;
      const s = half + eave,
        t = depth * 0.5 + eave;
      const top = scale(lilac, random(0.52, 1.05));
      for (const j of [-1, 1]) {
        const l: V3 = [x - s, edgeY, z + t * j],
          r: V3 = [x + s, edgeY, z + t * j];
        const v: V3 = [x + s * 0.69, ridgeY, z],
          u: V3 = [x - s * 0.69, ridgeY, z];
        m.quad(l, r, v, u, top, top, snow, snow);
        m.quad(l, r, add(r, [0, -0.144, 0]), add(l, [0, -0.144, 0]), night);
        m.tri(
          [x + s * j, edgeY, z - t],
          [x + s * j, edgeY, z + t],
          [x + s * j * 0.69, ridgeY, z],
          teal,
          lilac,
          night
        );
      }
      if (front) {
        m.box(x, ridgeY, z, s * 1.62, 0.12, 0.073, lilac);
        for (const sign of [-1, 1]) {
          const xx = x + sign * (half + 0.018);
          m.box(xx, dy + 0.19, z, 0.158, 0.17, depth + 0.23, timber);
          m.box(xx, edgeY - 0.184, z, 0.162, 0.19, depth + 0.28, timber);
          m.box(x + sign * s, edgeY - 0.039, z, 0.13, 0.153, t * 2, night);
          m.box(x + sign * (half - 0.119), wall, z + depth / 2, 0.161, w * 0.337, 0.101, timber);
          for (let k = 0; k < 4; k++) {
            const zz = z + depth * (k - 1.5) * 0.212,
              width = 0.158 * depth;
            const top = wall + w * 0.101,
              bottom = wall - w * 0.098;
            const col = k === 0 || k === 3 ? scale(lit, 0.847) : scale(lit, 0.37);
            m.quad(
              [xx, bottom, zz - width * 0.5],
              [xx, top, zz - width * 0.5],
              [xx, top, zz + width * 0.5],
              [xx, bottom, zz + width * 0.5],
              col,
              scale(col, 0.672),
              scale(col, 0.546),
              col
            );
            if (!lowPower) m.box(xx, wall, zz, 0.061, w * 0.257, 0.059, timber);
            m.box(xx, wall, zz + width * 0.58, 0.136, w * 0.319, 0.132, timber);
            if (!lowPower) m.box(xx, wall + 0.11, zz, 0.067, 0.055, width, timber);
            if (k === 0 || k === 3) halo.add(xx + sign * 0.33, wall, zz, w * 0.91, scale(lit, 0.37));
          }
          if (!lowPower)
            for (let k = -3; k <= 3; k++)
              m.box(x + sign * (half + 0.071), edgeY - 0.083, z + k * t * 0.259, 0.741, 0.15, 0.087, timber);
          if (sign === 1)
            for (let i = 0; i < 4; i++) {
              const xx2 = x + half * (i - 1.5) * 0.535;
              m.box(xx2, wall, z - depth * 0.503, half * 0.373, w * 0.168, 0.093, scale(lit, i % 3 ? 0.83 : 0.42));
              if (!lowPower) m.box(xx2, wall, z - depth * 0.511, 0.055, w * 0.168, 0.083, timber);
            }
        }
      }
    }
  }

  // Several staggered shores of a mountain lake.
  for (let row = 0; row < 3; row++) {
    const rad = 133 - row * 23;
    const n = [132, 109, 85][row];
    for (let j = 0; j < n; j++) {
      const a = (TAU * (j + row * 0.36)) / n;
      if (cos(a) < (lowPower ? -0.19 : -0.63)) continue;
      const r = rad + random(-5, 5),
        x = sin(a) * r,
        z = -cos(a) * r;
      const level = WATER + 0.26 + (2 - row) * random(0.98, 2.01);
      island(x, z, 13, 13, level, 8);
      house(x, level + 0.04, z, random(3.8, 6.3), rnd() < 0.63 ? 1 : 2, false);
      if (rnd() < 0.87) pine(x + 3.1, level, z + 2.4, random(2.1, 5.5), 0);
      if (cos(a) > 0.3)
        for (let i = 0; i < 11; i++)
          halo.add(
            x + random(-6, 6),
            level + random(0.1, 2.3),
            z + 6.16,
            random(0.32, 1.12),
            scale(warm, random(0.9, 2.1))
          );
    }
  }
  // Nearer banks flanking the open water. The island on the right carries the pagoda.
  for (const sign of [-1, 1]) {
    for (let j = 0; j < 7; j++) {
      const x = sign * (34.1 - j * 2.21 + random(0, 4)),
        z = -48 + j * 8;
      const y = WATER + 1.4 + random(0.3, 2.2) + j * 0.18;
      island(x, z, random(7.2, 10), 10, y, 14);
      shore.rocks(x, z, 8.9, 10.3, y, 24);
      house(x, y, z, random(5.9, 7.1), rnd() < 0.42 ? 2 : 1, true);
      for (let n = -1; n <= 1; n++) shore.stoneLight(x - sign * 5.76, y + 0.023, z + n * 2.48, 0.742);
      for (let k = 0; k < 4; k++) {
        const xx = x + random(-4, 4),
          zz = z + random(-5.4, 4);
        const side = k % 2 ? 1 : -1;
        pine(k < 2 ? x + side * 4.67 : xx, y, k < 2 ? zz : z + side * 4.18, random(3.18, 6.31), 1);
      }
    }
  }
  for (let j = 0; j < 5; j++) {
    const x = -34 + j * 4.17,
      z = -39 - j * 3.76,
      y = WATER + 1.12 + random(0.5, 1.8);
    island(x, z, 8.2, 10.3, y);
    shore.rocks(x, z, 8.2, 10.3, y, 22);
    house(x, y, z, 6.6, (j % 2) + 1, true);
    for (let k = 0; k < 4; k++) pine(x + random(-3, 4), y, z + random(-6.1, -3.96), random(3.5, 7.33), 1);
  }

  function torii(x: number, z: number, y: number, scaleFactor: number) {
    const s = scaleFactor;
    const red = rgb(0xcd4227);
    for (const j of [-1, 1]) {
      m.pole([x + j * 1.78 * s, y, z], [x + j * 1.559 * s, y + 4.46 * s, z], 0.198 * s, red, 0.16 * s, 12);
      m.pole([x + j * 1.774 * s, y, z], [x + j * 1.736 * s, y + 0.64 * s, z], 0.232 * s, night, 0.224 * s, 12);
      m.box(x + j * 1.575 * s, y + 4.113 * s, z, 0.554 * s, 0.135 * s, 0.588 * s, red);
      halo.add(x + j * 1.7 * s, y + 0.5 * s, z + 0.25, s * 3.4, [0.93, 0.28, 0.046]);
    }
    m.box(x, y + 3.27 * s, z, 4.92 * s, 0.221 * s, 0.232 * s, red);
    m.box(x, y + 3.688 * s, z, 0.196 * s, 0.901 * s, 0.232 * s, red);
    m.box(x, y + 3.717 * s, z + 0.148, 0.492 * s, 0.765 * s, 0.076 * s, bronze);
    m.box(x, y + 3.718 * s, z + 0.221, 0.409 * s, 0.661 * s, 0.073 * s, night);
    for (let j = -5; j < 5; j++) {
      const pt = (k: number, h: number): V3 => [x + k * 0.572 * s, y + (h + k * k * 0.0117) * s, z];
      m.pole(pt(j, 4.24), pt(j + 1, 4.24), 0.21 * s, red, 0.21 * s, 6);
      m.pole(pt(j, 4.493), pt(j + 1, 4.493), 0.168 * s, teal, 0.168 * s, 6);
      m.pole(pt(j, 4.611), pt(j + 1, 4.611), 0.098 * s, snow, 0.097 * s, 5);
    }
  }
  const bronze = rgb(0xba783f);
  torii(-13.17, -36.7, WATER, 1.564);
  shore.rope();

  function pagoda(x: number, y: number, z: number) {
    const red = rgb(0x9e2d1d),
      coral = rgb(0xf06428),
      roof = rgb(0x1b2f50);
    const angle = 0.31;
    const pt = (x0: number, h: number, z0: number): V3 => point(x, y + h, z, x0, z0, angle);
    const pole = (a: V3, b: V3, r: number, c: RGB, side = 6) => m.pole(pt(...a), pt(...b), r, c, r, side);
    const position = (s: number, dx: number, h: number, dz: number): V3 =>
      point(x, y + h, z, dx, dz, (s * PI) / 2 + angle);
    for (let i = 0; i < 5; i++) {
      const base = 0.18 + i * 1.925;
      const w = 2.19 - i * 0.204;
      const edge = w + 1.184;
      const top = base + 1.522;
      const color = scale(warm, i === 0 ? 0.73 : 1);
      for (let face = 0; face < 4; face++) {
        const p = (a: number, b: number, c: number) => position(face, a, b, c);
        m.quad(p(-w, base, w), p(w, base, w), p(w, top, w), p(-w, top, w), timber, timber, red, red);
        for (let j = 0; j < 5; j++) {
          const left = -w + w * 0.4 * j + 0.062,
            right = left + w * 0.395 - 0.103;
          m.quad(
            p(left, base + 0.27, w + 0.01),
            p(right, base + 0.27, w + 0.01),
            p(right, base + 1.28, w + 0.01),
            p(left, base + 1.28, w + 0.01),
            color,
            color,
            scale(warm, 0.69),
            scale(warm, 0.69)
          );
          const q = left + 0.3 * (right - left);
          for (let k = 0; k < 2; k++) {
            const u = q + k * (right - left) * 0.38;
            m.quad(
              p(u, base + 0.27, w + 0.025),
              p(u + 0.022, base + 0.27, w + 0.025),
              p(u + 0.022, base + 1.28, w + 0.025),
              p(u, base + 1.28, w + 0.025),
              timber
            );
          }
        }
        for (let j = 0; j <= 5; j++) {
          const u = -w + j * 0.4 * w;
          m.pole(p(u, base - 0.08, w + 0.094), p(u, top + 0.12, w + 0.094), 0.089, coral, 0.083, 6);
          m.pole(p(u - 0.181, top - 0.111, w + 0.136), p(u + 0.181, top - 0.111, w + 0.136), 0.081, red, 0.086, 5);
        }
        for (const dy of [0.53, 1.206])
          m.quad(
            p(-w, base + dy, w + 0.04),
            p(w, base + dy, w + 0.04),
            p(w, base + dy + 0.034, w + 0.04),
            p(-w, base + dy + 0.034, w + 0.04),
            red
          );
        for (const dy of [0, 0.177, 0.49]) {
          const off = w + 0.5;
          m.pole(
            p(-off, base + dy, off),
            p(off, base + dy, off),
            dy === 0 ? 0.109 : 0.043,
            dy === 0.49 ? coral : red,
            dy === 0 ? 0.109 : 0.043,
            6
          );
        }
        for (let j = -7; j <= 7; j++) {
          const u = ((w + 0.482) * j) / 7;
          m.pole(p(u, base - 0.04, w + 0.5), p(u, base + 0.511, w + 0.5), 0.021, coral, 0.024, 4);
        }
        for (const dy of [1.369, 1.43, 1.53])
          m.pole(
            p(-w - 0.26, base + dy, w + 0.213),
            p(w + 0.26, base + dy, w + 0.213),
            0.066,
            dy === 1.43 ? gold : red,
            0.066,
            5
          );
        // Swept tiled roof and its dark soffit, with curved end caps at all four corners.
        const pointOnRoof = (v: number, k: number, offset = 0): V3 => {
          const width = edge * (1 - v) + w * 0.732 * v;
          const up = i === 4 ? 1.44 : 0.863;
          return p(k * width, top + up * v ** 1.64 + (0.53 - 0.41 * v) * pow(abs(k), 3.7) + offset, width);
        };
        for (let j = -10; j < 10; j++) {
          const l = j / 10,
            r = (j + 1) / 10;
          const a = pointOnRoof(0, l),
            b = pointOnRoof(0, r);
          m.quad(
            pointOnRoof(0.92, l, -0.33),
            pointOnRoof(0.92, r, -0.33),
            pointOnRoof(0, r, -0.14),
            pointOnRoof(0, l, -0.14),
            red,
            red,
            timber,
            timber
          );
          m.quad(a, b, pointOnRoof(0, r, -0.154), pointOnRoof(0, l, -0.154), teal, teal, night, night);
          m.pole(pointOnRoof(0, l, -0.111), pointOnRoof(0, r, -0.111), 0.023, bronze, 0.024, 4);
          for (let n = 0; n < 3; n++) {
            const v = n / 3,
              v2 = (n + 1) / 3;
            const ridge = scale(roof, (j % 2 ? 0.99 : 1.16) * (1 + n * 0.28));
            m.quad(
              pointOnRoof(v, l),
              pointOnRoof(v, r),
              pointOnRoof(v2, r),
              pointOnRoof(v2, l),
              ridge,
              ridge,
              scale(lilac, 0.78),
              scale(lilac, 0.78)
            );
          }
          m.pole(a, b, 0.033, lilac, 0.033, 5);
          if (abs(j) % 2 === 0)
            m.pole(pointOnRoof(0.049, l, -0.139), pointOnRoof(0.57, l, -0.17), 0.025, coral, 0.03, 4);
        }
        m.pole(pointOnRoof(0, -1), pointOnRoof(1, -1), 0.046, bronze, 0.066, 6);
        if (i === 4) m.tri(pointOnRoof(0.99, -1), pointOnRoof(0.99, 1), pt(0, top + 2.5, 0), lilac, roof, night);
        const e = pointOnRoof(0.01, -0.975, -0.232);
        m.pole(e, add(e, [0, -0.28, 0]), 0.064, gold, 0.086);
        halo.add(e[0], e[1] - 0.275, e[2] + 0.087, 0.977, [0.77, 0.26, 0.037]);
        if (face === 0 || face === 3) {
          const q = p(0, base + 0.72, w + 0.62);
          halo.add(...q, 3.7, [0.52, 0.2, 0.039]);
        }
      }
    }
    pole([0, 11.52, 0], [0, 14.43, 0], 0.066, bronze, 8);
    for (let j = 0; j < 10; j++) {
      pole([0, 11.818 + j * 0.206, 0], [0, 11.9 + j * 0.206, 0], 0.431 - 0.031 * j, gold, 12);
    }
    pole([0, 14.03, 0], [0, 14.294, 0], 0.122, gold, 8);
    halo.add(x, y + 14.28, z + 0.13, 1.59, [0.94, 0.55, 0.14]);
  }
  island(12.29, -35.87, 9.98, 9.7, -2.592, 24);
  island(12.74, -36.63, 5.78, 5.37, -1.977, 24);
  pagoda(12.63, -1.975, -36.97);
  shore.rocks(12.29, -35.87, 9.98, 9.7, -2.592, 36);
  shore.bridge();
  for (const [x, z] of [
    [6.2, -31.76],
    [8.64, -29.411],
    [12.99, -28.113],
    [15.14, -30.08],
  ])
    shore.stoneLight(x, -2.558, z, 0.84);
  for (const [x, y, z, h] of [
    [7.59, -2.42, -28.46, 3.96],
    [8.42, -2.42, -28.15, 2.21],
    [15.89, -2.29, -30.02, 5.52],
    [5.9, -2.46, -32.79, 2.42],
    [16.4, -2.58, -28, 3.81],
    [14.21, -2.5, -27.58, 2.98],
  ])
    pine(x, y, z, h, 2);
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const x = sign * (10.2 + i * 1.29),
        z = -10 + i * 2.51;
      island(x, z, 2.9, 4.62, -2.91);
      shore.rocks(x, z, 2.9, 4.62, -2.91, 14);
      pine(x, -2.89, z, random(4.6, 7.2), 2);
    }
  }
  // The outer abutment lands on its own bank, just below the first step.
  island(19.38, -15.86, 4.41, 3.03, -1.478, 18);
  shore.rocks(19.38, -15.86, 4.41, 3.03, -1.478, 17);
  shore.stoneLight(18.51, -15.368, -1.413, 0.72);
  island(-5.48, -6.6, 1.1, 1.38, -2.706, 11);
  shore.rocks(-5.48, -6.6, 1.1, 1.38, -2.706, 10);
  // Stone foundation under the hotel, including the rooms below.
  m.box(0, -2.222, 1.81, 9.083, 4.066, 8.713, timber);
  for (let j = -4; j <= 4; j++) m.box(j, -2.054, -2.85, 0.093, 3.61, 0.14, vermilion);
  for (const s of [-1, 1]) {
    m.box(s * 4.96, -1.873, -1.24, 0.927, 4.491, 3.285, night);
    for (let i = 0; i < 5; i++) m.box(s * 4.255, -2.108, -5.08 + i * 0.54, 0.154, 3.98, 0.149, timber);
  }
  const buildings = new T.Mesh(
    m.geometry(),
    new T.ShaderMaterial({
      uniforms: { ...uniforms },
      side: T.DoubleSide,
      vertexShader: `
      attribute vec3 tint;
      varying vec3 shade;
      uniform vec3 flash;
      void main(){
        float d=distance(cameraPosition,position);
        float fog=smoothstep(8.,138.,d);
        float glow=smoothstep(.4,.98,tint.r);
        vec3 haze=mix(vec3(.135,.20,.338),vec3(.28,.32,.485),smoothstep(-1.,7.,position.y));
        shade=mix(tint,haze,fog*(.64-.4*glow));
        shade+=flash*(.13+.3*fog);
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec3 shade;
      void main(){gl_FragColor=vec4(shade,1.);}`,
    })
  );
  buildings.name = "Lakeside village";
  parent.add(buildings, halo.build());
}
