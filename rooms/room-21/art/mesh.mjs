// Small parametric modelling kit. Every surface is also a chart for the
// offline light baker. Units are metres. The window faces down the -Z axis.
import { Vector3, Matrix4, Euler, Quaternion, Color } from "three";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

export const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const { PI, sin, cos, abs, sign, min, max, pow, sqrt, exp, floor } = Math;
export const tau = PI * 2,
  lerp = (a, b, t) => a + (b - a) * t,
  clamp = (x, l = 0, r = 1) => min(max(x, l), r);
export const spow = (x, n) => sign(x) * pow(abs(x), n);
export function randomStream(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
export const rnd = randomStream(21);
export const mat = (color, rough = 0.55, metal = 0, pattern = 0, emission = 0, density = 1) => ({
  color: new Color(color),
  rough,
  metal,
  pattern,
  emission,
  density,
});
export const tint = (m, amount) => ({ ...m, color: m.color.clone().multiplyScalar(amount) });

let transform = new Matrix4();
const charts = [],
  lights = [];
const vec = (v) => (Array.isArray(v) ? V(...v) : v);
export function place(position, rotation, build) {
  const parent = transform;
  const q = rotation?.isQuaternion ? rotation : new Quaternion().setFromEuler(new Euler(...rotation));
  transform = parent.clone().multiply(new Matrix4().compose(vec(position), q, V(1, 1, 1)));
  build();
  transform = parent;
}
export const world = (p) => vec(p).clone().applyMatrix4(transform);
export const lamp = (p, power, radius = 0.1, end = p, falloff = 0) => {
  lights.push([...world(p).toArray(), ...world(end).toArray(), ...power, radius, falloff]);
};

// Normals are evaluated on the unbent parameters unless the caller supplies
// them, e.g. for poles, creased trim profiles and seam-free bevels.
export function patch(m, nu, nv, fn, opt = {}) {
  const grid = [];
  const p = (i, j) => grid[j * (nu + 1) + i].p;
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const u = i / nu,
        v = j / nv;
      const point = fn(u, v, i, j);
      grid.push({
        p: world(point),
        uv: opt.uv?.(u, v, i, j, point),
        n: opt.normal?.(u, v, i, j, point)?.transformDirection(transform),
        col: opt.color?.(u, v, i, j, point),
      });
    }
  const us = Array(nu + 1).fill(0),
    vs = Array(nv + 1).fill(0);
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const vert = grid[j * (nu + 1) + i];
      if (i) us[i] = max(us[i], p(i, j).distanceTo(p(i - 1, j)));
      if (j) vs[j] = max(vs[j], p(i, j).distanceTo(p(i, j - 1)));
      if (!vert.n) {
        const diff = (a, b, c) => b.clone().sub(a).normalize().add(c.clone().sub(b).normalize());
        const du = diff(
          p(i === 0 && opt.loopU ? nu - 1 : max(i - 1, 0), j),
          p(i, j),
          p(i === nu && opt.loopU ? 1 : min(nu, i + 1), j),
        );
        const dv = diff(
          p(i, j === 0 && opt.loopV ? nv - 1 : max(j - 1, 0)),
          p(i, j),
          p(i, j === nv && opt.loopV ? 1 : min(nv, j + 1)),
        );
        vert.n = du.cross(dv).normalize();
        if (opt.flip) vert.n.negate();
      }
    }
  for (let i = 1; i <= nu; i++) us[i] = us[i - 1] + max(0.00001, us[i]);
  for (let j = 1; j <= nv; j++) vs[j] = vs[j - 1] + max(0.00001, vs[j]);
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const vert = grid[j * (nu + 1) + i];
      vert.uv ??= [us[i], vs[j]];
      vert.uu = us[i] / us[nu];
      vert.vv = vs[j] / vs[nv];
    }
  charts.push({
    m,
    nu,
    nv,
    grid,
    w: us[nu],
    h: vs[nv],
    density: opt.density ?? m.density,
    flip: !!opt.flip,
    noShadow: opt.noShadow ?? m.emission > 0,
  });
}

const bases = [
  [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  [
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, -1],
  ],
  [
    [0, 0, -1],
    [0, 1, 0],
    [1, 0, 0],
  ],
  [
    [0, 0, 1],
    [0, 1, 0],
    [-1, 0, 0],
  ],
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  [
    [1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ],
].map((b) => b.map((v) => V(...v)));
function knots(half, r, seg, sub) {
  const arr = [];
  if (r) for (let i = 0; i < seg; i++) arr.push(-half + (r * i) / seg);
  for (let i = 0; i <= sub; i++) arr.push(lerp(-half + r, half - r, i / sub));
  if (r) for (let i = seg - 1; i >= 0; i--) arr.push(half - (r * i) / seg);
  return arr;
}
export function box(center, size, m, radius = 0, opt = {}) {
  const c = vec(center),
    half = vec(size).clone().multiplyScalar(0.5);
  const r = min(...half.toArray().map((d) => d * 0.998), radius);
  const sub = opt.sub ?? 1,
    bevel = opt.bevel ?? (r > 0.038 ? 3 : 1);
  const inner = half.clone().addScalar(-r);
  const base = (p) => p.clone().clamp(inner.clone().negate(), inner);
  for (const [k, [a, b, d]] of bases.entries()) {
    if (opt.faces && !opt.faces.includes(k)) continue;
    const ax = knots(abs(a.dot(half)), r, bevel, sub),
      by = knots(abs(b.dot(half)), r, bevel, sub);
    const raw = (i, j) =>
      d
        .clone()
        .multiplyScalar(abs(d.dot(half)))
        .addScaledVector(a, ax[i])
        .addScaledVector(b, by[j]);
    const norm = (i, j) => {
      const q = raw(i, j);
      return r ? q.sub(base(q)).normalize() : d.clone();
    };
    patch(
      m,
      ax.length - 1,
      by.length - 1,
      (u, v, i, j) => {
        const q = raw(i, j);
        const local = r ? base(q).addScaledVector(norm(i, j), r) : q;
        return (opt.warp?.(local, k, i, j) ?? local).add(c);
      },
      {
        ...opt,
        normal: opt.warp ? undefined : (u, v, i, j) => norm(i, j),
        uv: opt.uv ?? ((u, v, i, j) => [ax[i], by[j]]),
      },
    );
  }
}

export function lathe(center, profile, m, segments = 40, opt = {}) {
  const c = vec(center);
  patch(
    m,
    segments,
    profile.length - 1,
    (u, v, i, j) => {
      const [r, y] = profile[j],
        t = u * tau;
      return (opt.warp?.(V(sin(t) * r, y, cos(t) * r), u, v, i, j) ?? V(sin(t) * r, y, cos(t) * r)).add(c);
    },
    { loopU: true, ...opt },
  );
}
export const cylinder = (c, r, height, m, segments = 40, bevel = 0, opt = {}) => {
  const h = height / 2,
    b = min(h * 0.95, bevel, r * 0.9);
  lathe(
    c,
    b
      ? [
          [0.0001, -h],
          [r - b, -h],
          [r - b * 0.25, -h + b * 0.25],
          [r, -h + b],
          [r, h - b],
          [r - 0.25 * b, h - 0.25 * b],
          [r - b, h],
          [0.0001, h],
        ]
      : [
          [0.0001, -h],
          [r - 0.0001, -h],
          [r, -h + 0.0001],
          [r, h - 0.0001],
          [r - 0.0001, h],
          [0.0001, h],
        ],
    m,
    segments,
    opt,
  );
};
export function ellipsoid(c, r, m, segments = 28, rings = 16, opt = {}) {
  const center = vec(c),
    rad = vec(r);
  const point = (u, v) => {
    const a = u * tau,
      b = (v - 0.5) * (PI - 0.0001);
    return V(sin(a) * cos(b), sin(b), cos(a) * cos(b));
  };
  patch(
    m,
    segments,
    rings,
    (u, v, i, j) => {
      const p = point(u, v).multiply(rad);
      return (opt.warp?.(p, u, v, i, j) ?? p).add(center);
    },
    { loopU: true, normal: opt.warp ? undefined : (u, v) => point(u, v).divide(rad).normalize(), ...opt },
  );
}
export const ball = (c, r, m, n = 20, opt = {}) => ellipsoid(c, [r, r, r], m, n, Math.ceil(n / 2), opt);
export function rod(a, b, r, m, segments = 14, bevel = 0, opt = {}) {
  const delta = vec(b).clone().sub(vec(a)),
    mid = vec(a).clone().lerp(vec(b), 0.5);
  place(mid, new Quaternion().setFromUnitVectors(V(0, 1, 0), delta.clone().normalize()), () =>
    cylinder([0, 0, 0], r, delta.length(), m, segments, bevel, opt),
  );
}
export function tube(path, r, m, sides = 8, opt = {}) {
  const nodes = path.map(vec),
    basis = [];
  let side = opt.axis?.clone();
  const last = nodes.length - 1;
  for (let i = 0; i <= last; i++) {
    const tangent = nodes[i === last && opt.closed ? 1 : min(i + 1, last)]
      .clone()
      .sub(nodes[i === 0 && opt.closed ? last - 1 : max(i - 1, 0)])
      .normalize();
    if (!side) side = abs(tangent.x) < 0.8 ? V(1, 0, 0) : V(0, 1, 0);
    const perp = side.clone().cross(tangent).normalize();
    side = tangent.clone().cross(perp).normalize();
    basis.push([side, perp]);
  }
  const outward = (u, j) =>
    basis[j][0]
      .clone()
      .multiplyScalar(sin(u * tau))
      .addScaledVector(basis[j][1], cos(u * tau));
  patch(
    m,
    sides,
    last,
    (u, v, i, j) => nodes[j].clone().addScaledVector(outward(u, j), typeof r === "function" ? r(v, j) : r),
    { normal: (u, v, i, j) => outward(u, j), loopU: true, loopV: !!opt.closed, ...opt },
  );
}
export const samples = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n, i));
export function torus(c, r, b, m, segments = 48, sides = 8, opt = {}) {
  const center = vec(c);
  tube(
    samples(segments, (t) => V(r * sin(t * tau), 0, r * cos(t * tau)).add(center)),
    b,
    m,
    sides,
    { closed: true, axis: V(0, 1, 0), ...opt },
  );
}

// A rounded rectangle and its outward offset. The straight sections get
// separate vertices, so curved brass trim stays round along the full span.
export function outline(w, h, r, n = 12) {
  const result = [];
  for (let k = 0; k < 4; k++)
    for (let j = 0; j <= n; j++) {
      const a = (k + j / n) * PI * 0.5,
        x = sin(a),
        y = cos(a);
      const sx = k < 2 ? 1 : -1,
        sy = k === 0 || k === 3 ? 1 : -1;
      result.push({ x: (w / 2 - r) * sx + x * r, y: (h / 2 - r) * sy + y * r, nx: x, ny: y, sx, sy });
    }
  return [...result, result[0]];
}
export function molding(c, shape, profile, m, opt = {}) {
  const center = vec(c);
  patch(
    m,
    shape.length - 1,
    profile.length - 1,
    (u, v, i, j) => {
      const { x, y, nx, ny } = shape[i];
      const [s, z] = profile[j];
      return V(x + s * nx, y + s * ny, z).add(center);
    },
    { loopU: true, ...opt },
  );
}

// Shelf packing with charts sorted by height, using a best-fit pass.
function layout(size, scale) {
  const shelves = [];
  let bottom = 0;
  for (const chart of charts) {
    let w = max(2, Math.ceil(chart.w * chart.density * scale) + 1),
      h = max(2, Math.ceil(chart.h * chart.density * scale) + 1);
    chart.rotate = h > w;
    if (chart.rotate) [w, h] = [h, w];
    chart.width = w + 2;
    chart.height = h + 2;
  }
  const ordered = [...charts].sort((a, b) => b.height - a.height || b.width - a.width);
  for (const chart of ordered) {
    const { width: w, height: h } = chart;
    if (w > size) return false;
    let best = null,
      loss = Infinity;
    for (let i = shelves.length - 1; i >= 0; i--) {
      const row = shelves[i];
      const remain = size - row.used - w;
      if (remain < 0) continue;
      const waste = (row.height - h) * size + remain;
      if (waste < loss) {
        loss = waste;
        best = row;
      }
      if (row.height - h > 2 && best) break;
    }
    if (!best) {
      if (bottom + h > size) return false;
      best = { top: bottom, used: 0, height: h };
      shelves.push(best);
      bottom += h;
    }
    chart.x = best.used;
    chart.y = best.top;
    best.used += w;
  }
  return true;
}

export function save(size = 1536) {
  let low = 0,
    high = 160;
  for (let i = 0; i < 12; i++) {
    const t = (low + high) / 2;
    if (layout(size, t)) low = t;
    else high = t;
  }
  if (!layout(size, low)) throw new Error("too many charts");
  const count = charts.reduce((s, c) => s + c.grid.length, 0);
  const faces = charts.reduce((s, c) => s + c.nu * c.nv * 2, 0);
  console.log(
    charts.length +
      " charts, " +
      count +
      " vertices, " +
      faces +
      " triangles. " +
      low.toFixed(1) +
      " texels/m",
  );
  const verts = new Float32Array(count * 11),
    btris = new Uint32Array(faces * 4),
    tris = new Uint32Array(faces * 3);
  const positions = new Int16Array(count * 3),
    normals = new Int8Array(count * 3),
    uvs = new Int16Array(count * 2);
  const lm = new Uint16Array(count * 2),
    colors = new Uint8Array(count * 3),
    surface = new Uint8Array(count * 4);
  let start = 0,
    face = 0;
  for (const chart of charts) {
    const { x, y, width, height, rotate, nu, nv, m, flip, noShadow } = chart;
    for (const [k, { p, n, uv, uu, vv, col }] of chart.grid.entries()) {
      const a = start + k;
      const lu = x + 1 + (rotate ? vv : uu) * (width - 3),
        lv = y + 1 + (rotate ? uu : vv) * (height - 3);
      const color = col ?? m.color;
      verts.set([...p.toArray(), ...n.toArray(), lu, lv, ...color.toArray()], a * 11);
      positions.set(
        p.toArray().map((x) => Math.round(x * 4096)),
        a * 3,
      );
      normals.set(
        n.toArray().map((x) => Math.round(x * 127)),
        a * 3,
      );
      lm.set(
        [lu, lv].map((x) => Math.round(((x + 0.5) * 65535) / size)),
        a * 2,
      );
      uvs.set(
        uv.map((x) => Math.round(x * 1024)),
        a * 2,
      );
      colors.set(
        color
          .clone()
          .convertLinearToSRGB()
          .toArray()
          .map((x) => clamp(Math.round(x * 255), 0, 255)),
        a * 3,
      );
      surface.set(
        [Math.round(m.rough * 255), Math.round(m.metal * 255), m.pattern, Math.round(m.emission * 32)],
        a * 4,
      );
    }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = start + j * (nu + 1) + i,
          b = a + 1,
          c = a + nu + 1,
          d = c + 1;
        for (const [i0, i1, i2] of flip
          ? [
              [a, c, b],
              [c, d, b],
            ]
          : [
              [a, b, c],
              [c, b, d],
            ]) {
          tris.set([i0, i1, i2], face * 3);
          btris.set([i0, i1, i2, noShadow ? 1 + Math.round(m.emission * 32) : 0], face * 4);
          face++;
        }
      }
    start += chart.grid.length;
  }
  const concat = (parts) => Buffer.concat(parts.map((a) => Buffer.from(a.buffer)));
  const raw = concat([
    new Uint32Array([count, faces, size, lights.length]),
    verts,
    btris,
    new Float32Array(lights.flat()),
  ]);
  writeFileSync(".work/bake.bin", raw);
  const geo = concat([new Uint32Array([count, faces]), tris, positions, uvs, lm, normals, colors, surface]);
  writeFileSync(".work/suite.bin", gzipSync(geo, { level: 8 }));
}

// Exterior meshes use underwater scattering in place of the light atlas.
export function saveReef() {
  const count = charts.reduce((s, c) => s + c.grid.length, 0);
  const faces = charts.reduce((s, c) => s + c.nu * c.nv * 2, 0);
  const positions = new Int16Array(count * 3),
    normals = new Int8Array(count * 3);
  const data = new Float32Array(count * 6);
  const props = new Uint8Array(count * 3),
    colors = new Uint8Array(count * 3);
  const idx = new Uint32Array(faces * 3);
  let start = 0,
    face = 0;
  for (const { m, nu, nv, grid, flip } of charts) {
    for (const [i, { p, n, col, uv }] of grid.entries()) {
      const a = start + i;
      positions.set(
        p.toArray().map((x) => Math.round(x * 480)),
        a * 3,
      );
      normals.set(
        n.toArray().map((x) => Math.round(x * 127)),
        a * 3,
      );
      props.set([m.pattern, Math.round(255 * clamp(uv[0]))], a * 3);
      data.set([...p.toArray(), ...n.toArray()], a * 6);
      colors.set(
        (col ?? m.color)
          .clone()
          .convertLinearToSRGB()
          .toArray()
          .map((x) => clamp(Math.round(x * 255), 0, 255)),
        a * 3,
      );
    }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = start + j * (nu + 1) + i,
          b = a + 1,
          c = a + nu + 1,
          d = c + 1;
        idx.set(flip ? [a, c, b, c, d, b] : [a, b, c, c, b, d], face * 3);
        face += 2;
      }
    start += grid.length;
  }
  console.log("Reef: " + count + " vertices, " + faces + " triangles");
  const rayScene = Buffer.concat(
    [new Uint32Array([count, faces]), idx, data].map((x) => Buffer.from(x.buffer)),
  );
  writeFileSync(".work/plants.bin", rayScene);
  execFileSync("clang++", ["-O3", "-ffast-math", "-std=c++17", "art/bake.cpp", "-o", ".work/bake-garden"]);
  execFileSync(".work/bake-garden", ["garden"], { stdio: "inherit" });
  const ao = readFileSync(".work/ao.bin");
  for (let i = 0; i < count; i++) props[i * 3 + 2] = ao[i];
  const bytes = Buffer.concat(
    [new Uint32Array([count, faces]), idx, positions, normals, colors, props].map((x) =>
      Buffer.from(x.buffer),
    ),
  );
  writeFileSync("public/art/garden.bin", gzipSync(bytes, { level: 7 }));
}
