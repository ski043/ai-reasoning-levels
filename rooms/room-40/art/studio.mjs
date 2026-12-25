// The carriage is built from parametric patches. Every patch gets a separate
// chart in a pair of light maps so the two sets of lamps can fade independently.
import { Vector3, Matrix4, Quaternion, Euler } from "three";
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

export const pi = Math.PI,
  tau = pi * 2;
export const { sin, cos, sqrt, abs, max, min, pow } = Math;
export const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const mix = (a, b, t) => a * (1 - t) + b * t;
export const clamp = (x, a = 0, b = 1) => max(a, min(b, x));
export const pointAt = (x, y, z) => v(x, y, z).applyMatrix4(matrix);

export function noise(seed) {
  return (a = 0, b = 1) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return mix(a, b, seed / 4294967296);
  };
}
export const random = noise(1877);
export const choose = (array) => array[Math.floor(random(0, array.length))];

let matrix = new Matrix4();
export function group(pos, rotation, fn) {
  const save = matrix;
  const rot =
    rotation instanceof Quaternion ? rotation : new Quaternion().setFromEuler(new Euler(...rotation));
  matrix = matrix.clone().multiply(new Matrix4().makeRotationFromQuaternion(rot).setPosition(...pos));
  fn();
  matrix = save;
}

export function rgb(hex) {
  const k = parseInt(hex.replace("#", ""), 16);
  return [k >>> 16, (k >> 8) & 255, k & 255].map((x) => x / 255);
}
export function mat(color, opts = {}) {
  return { color, tex: "", spec: 0.06, metal: 0, emit: 0, ...opts };
}
export const brass = mat("ebb861", { metal: 0.86, spec: 0.84 });
export const gilt = mat("ffda86", { metal: 0.8, spec: 1 });
export const bronze = mat("9f672f", { metal: 0.77, spec: 0.66 });
export const black = mat("21171a", { metal: 0.33, spec: 0.24 });
export const wood = (color, scale = [1, 1], props = {}) =>
  mat(color, { tex: "walnut", spec: 0.34, scale, ...props });
export const fabric = (color, opts = {}) => mat(color, { tex: "cloth", spec: -0.22, ...opts });
export const oak = wood("a35730"),
  mahogany = wood("68301f"),
  walnut = wood("854428");
export const enamel = mat("0f3835", { spec: 0.54 });
const patches = [];
const lamps = [];
export const effects = { halos: [], lamps: [], steam: [] };
export function light(x, y, z, tint, power, radius, group = 1, quality = 1) {
  const p = pointAt(x, y, z).toArray();
  const c = rgb(tint).map((a) => a * a * power);
  lamps.push(...p, radius, ...c, group, quality);
  if (power >= 0.32) effects.lamps.push([...p, radius, ...c, group]);
}
export function halo(x, y, z, size, color, strength = 0.65, group = 0) {
  effects.halos.push([...pointAt(x, y, z).toArray(), size, ...rgb(color), strength, group]);
}
export function steam(x, y, z, size) {
  effects.steam.push([...pointAt(x, y, z).toArray(), size]);
}

export function grid(material, nx, ny, dimensions, fn, opts = {}) {
  const m = typeof material === "string" ? mat(material) : material;
  const verts = [],
    norm = [],
    coords = [],
    lightCoords = [],
    tris = [];
  const [du, dv] = m.scale || [1, 1];
  const [u0, v0] = m.offset || [0, 0];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const a = i / nx,
        b = j / ny;
      const data = fn(a, b, i, j);
      const p = data.p || data;
      const n = data.n;
      verts.push(p.applyMatrix4(matrix));
      norm.push(n ? n.transformDirection(matrix) : null);
      lightCoords.push(data.lm ?? [a, b]);
      const [u, t] = data.uv || [a, b];
      coords.push(m.rotate ? [u0 + du * t, v0 - dv * u] : [u0 + du * u, v0 + dv * t]);
      if (i < nx && j < ny) {
        const k = j * (nx + 1) + i,
          l = k + nx + 1;
        if (opts.flip) tris.push(k, l, k + 1, l, l + 1, k + 1);
        else tris.push(k, k + 1, l, l, k + 1, l + 1);
      }
    }
  const at = (i, j) => verts[clamp(i, 0, nx) + clamp(j, 0, ny) * (nx + 1)];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i;
      if (norm[k]) continue;
      const x = at(i + 1, j)
        .clone()
        .sub(at(i - 1, j));
      const y = at(i, j + 1)
        .clone()
        .sub(at(i, j - 1));
      const n = x.cross(y).normalize();
      norm[k] = opts.flip ? n.negate() : n;
    }
  let [w, h] = dimensions;
  const density = opts.density ?? m.density ?? 48;
  const size = (a) => max(2, Math.ceil(a * density) + 1);
  w = size(w);
  h = size(h);
  const small = opts.tiny || m.tiny;
  patches.push({
    m,
    verts,
    norm,
    coords,
    lightCoords,
    tris,
    nx,
    ny,
    w: small ? 2 : w,
    h: small ? 2 : h,
    shadow: opts.shadow ?? m.shadow ?? true,
  });
}

// Rounded solids share normals across their edges. A single trimmed face can
// also be used for a picture, a label, a rug, or a section of wallpaper.
export function box(x, y, z, w, h, d, m, r = 0, opts = {}) {
  const half = [w / 2, h / 2, d / 2];
  r = min(r, ...half);
  const [a, b, c] = half.map((l) => l - r);
  const seg = opts.segs ?? (r >= 0.04 ? 3 : 1);
  const sections = r ? seg * 2 + 1 : 1;
  const edge = (s, l) => {
    if (!r) return mix(-l, l, s);
    const f = s * sections;
    return f <= seg ? -l + (f / seg) * r : l - ((sections - f) / seg) * r;
  };
  for (let k = 0; k < 6; k++) {
    if (opts.faces && !opts.faces.includes(k)) continue;
    const dim = k < 2 ? [w, h] : k < 4 ? [d, h] : [w, d];
    const face = Array.isArray(m) ? m[k] : m;
    grid(
      face,
      sections,
      sections,
      dim,
      (u, t) => {
        const s = edge(u, dim[0] / 2),
          q = edge(t, dim[1] / 2);
        const p = [
          () => v(s, q, d / 2),
          () => v(-s, q, -d / 2),
          () => v(w / 2, q, -s),
          () => v(-w / 2, q, s),
          () => v(s, h / 2, -q),
          () => v(s, -h / 2, q),
        ][k]();
        const center = v(clamp(p.x, -a, a), clamp(p.y, -b, b), clamp(p.z, -c, c));
        const n = r ? p.clone().sub(center).normalize() : null;
        if (r) p.copy(center).addScaledVector(n, r);
        const scale = face?.meters;
        const uv = [0.5 + s / dim[0], 0.5 + q / dim[1]];
        const lm = [mix(uv[0], u, 0.075), mix(uv[1], t, 0.075)];
        if (scale) {
          uv[0] *= dim[0] / scale[0];
          uv[1] *= dim[1] / scale[1];
        }
        return { p: p.add(v(x, y, z)), n, uv, lm };
      },
      opts,
    );
  }
}

export function panel(x, y, z, w, h, m, opts = {}) {
  grid(m, 1, 1, [w, h], (a, b) => v(x + (a - 0.5) * w, y + (b - 0.5) * h, z), opts);
}
export function lathe(x, y, z, profile, m, segments = 20, opts = {}) {
  const maxR = max(...profile.map((p) => p[0]));
  const lengths = [0];
  for (let i = 1; i < profile.length; i++)
    lengths.push(
      lengths[i - 1] + Math.hypot(profile[i][1] - profile[i - 1][1], profile[i][0] - profile[i - 1][0]),
    );
  const len = lengths.at(-1);
  grid(
    m,
    segments,
    profile.length - 1,
    [maxR * tau, len],
    (u, t, i, j) => {
      const [r, h] = profile[j],
        angle = u * tau;
      const [ra, ha] = profile[max(j - 1, 0)],
        [rb, hb] = profile[min(j + 1, profile.length - 1)];
      const n = v(sin(angle) * (hb - ha), ra - rb, cos(angle) * (hb - ha)).normalize();
      return {
        p: v(x + sin(angle) * r, y + h, z + cos(angle) * r),
        n,
        uv: [u, lengths[j] / len],
        lm: [u, mix(lengths[j] / len, t, 0.085)],
      };
    },
    opts,
  );
}
export function cyl(x, y, z, r, h, m, segments = 20, bevel = 0, opts = {}) {
  const c = bevel ? min(bevel, r * 0.7, h * 0.42) : min(0.002, r * 0.06, h * 0.06);
  const a = h / 2;
  lathe(
    x,
    y,
    z,
    [
      [0, -a],
      [r - c, -a],
      [r, -a + c],
      [r, a - c],
      [r - c, a],
      [0, a],
    ],
    m,
    segments,
    opts,
  );
}
export function ball(x, y, z, rx, ry, rz, m, n = 16, opts = {}) {
  grid(
    m,
    n,
    max(4, Math.ceil(n / 2)),
    [tau * max(rx, rz), pi * ry],
    (u, t) => {
      const a = tau * u,
        b = pi * (t - 0.5);
      const X = sin(a) * cos(b),
        Y = sin(b),
        Z = cos(a) * cos(b);
      return { p: v(x + X * rx, y + Y * ry, z + Z * rz), n: v(X / rx, Y / ry, Z / rz).normalize() };
    },
    opts,
  );
}
export function orb(x, y, z, r, m, n = 16, opts = {}) {
  ball(x, y, z, r, r, r, m, n, opts);
}
export function cord(points, radius, m, sides = 8, opts = {}) {
  points = points.map((p) => (p.isVector3 ? p : v(...p)));
  const bases = [],
    lengths = [0];
  let axis;
  for (let i = 0; i < points.length; i++) {
    const t = points[min(i + 1, points.length - 1)]
      .clone()
      .sub(points[max(0, i - 1)])
      .normalize();
    if (!axis) axis = abs(t.y) < 0.94 ? v(0, 1, 0) : v(1, 0, 0);
    axis = axis.clone().addScaledVector(t, -axis.dot(t)).normalize();
    bases.push([axis, t.clone().cross(axis)]);
    if (i) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
  }
  const len = lengths.at(-1);
  grid(
    m,
    sides,
    points.length - 1,
    [tau * (typeof radius === "number" ? radius : radius(0.5)), len],
    (s, b, i, j) => {
      const a = tau * s;
      const n = bases[j][0].clone().multiplyScalar(cos(a)).addScaledVector(bases[j][1], sin(a));
      const r = typeof radius === "number" ? radius : radius(b);
      return {
        p: points[j].clone().addScaledVector(n, r),
        n,
        uv: [s, lengths[j] / len],
        lm: [s, mix(lengths[j] / len, b, 0.095)],
      };
    },
    opts,
  );
}
export function path(n, fn) {
  return Array.from({ length: n + 1 }, (_, i) => fn(i / n, i));
}
export function rod(p, q, r, m, sides = 10, opts = {}) {
  cord([p, q], r, m, sides, opts);
}
export function ring(x, y, z, r, t, m, segments = 32, opts = {}) {
  cord(
    path(segments, (s) => v(x + sin(tau * s) * r, y, z + cos(tau * s) * r)),
    t,
    m,
    8,
    opts,
  );
}
export function rect(x, y, z, w, h, r, m, opts = {}) {
  const R = min(w / 2, h / 2, opts.radius ?? r * 2);
  const pts = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * pi) / 2;
    const cx = (w / 2 - R) * Math.sign(cos(a + 0.1)),
      cy = (h / 2 - R) * Math.sign(sin(a + 0.1));
    pts.push(
      ...path(6, (s) => v(x + cx + R * cos(a + (s * pi) / 2), y + cy + R * sin(a + (s * pi) / 2), z)),
    );
  }
  cord([...pts, pts[0]], r, m, 8, opts);
}

export function exportScene() {
  // Keep one extra texel around every island for bilinear filtering.
  const charts = patches.slice().sort((a, b) => b.h - a.h);
  const area = charts.reduce((s, c) => s + (c.w + 2) * (c.h + 2), 0);
  const width = Math.ceil(sqrt(area * 1.05) / 128) * 128;
  let x = 0,
    y = 0,
    lineH = 0;
  let vertices = 0,
    indices = 0;
  for (const c of charts) {
    if (x + c.w + 2 > width) {
      x = 0;
      y += lineH;
      lineH = 0;
    }
    c.x = x + 1;
    c.y = y + 1;
    x += c.w + 2;
    lineH = max(lineH, c.h + 2);
    vertices += c.verts.length;
    indices += c.tris.length;
  }
  const height = y + lineH;
  console.log(
    `${charts.length} patches, ${vertices} vertices, ${indices / 3} triangles, ${width}×${height} lighting, ${lamps.length / 9} emitters`,
  );
  const verts = new Float32Array(vertices * 16),
    tris = new Uint32Array(indices),
    flags = new Uint8Array(indices / 3);
  const groups = [];
  let start = 0,
    base = 0;
  const textures = [...new Set(patches.map((c) => c.m.tex))];
  for (const name of textures) {
    const offset = start;
    for (const p of patches) {
      if (p.m.tex !== name) continue;
      const color = rgb(p.m.color);
      for (let i = 0; i < p.verts.length; i++) {
        const x = (p.x + 0.1 + p.lightCoords[i][0] * (p.w - 0.2)) / width;
        const y = (p.y + 0.1 + p.lightCoords[i][1] * (p.h - 0.2)) / height;
        const n = p.norm[i];
        verts.set(
          [
            ...p.verts[i].toArray(),
            n.x,
            n.y,
            n.z,
            ...p.coords[i],
            x,
            y,
            ...color,
            p.m.spec,
            p.m.metal,
            p.m.emit,
          ],
          (base + i) * 16,
        );
      }
      for (let k = 0; k < p.tris.length; k++) {
        tris[start] = base + p.tris[k];
        flags[Math.floor(start++ / 3)] = p.shadow ? 1 : 0;
      }
      base += p.verts.length;
    }
    groups.push([offset, start - offset, name]);
  }
  const binary = (array) => Buffer.from(array.buffer);
  const header = new Uint32Array([width, height, vertices, indices, lamps.length / 9]);
  writeFileSync(
    ".checks/carriage.raw",
    Buffer.concat([
      binary(header),
      binary(verts),
      binary(tris),
      binary(new Float32Array(lamps)),
      binary(flags),
    ]),
  );
  // Pack the runtime mesh into 28 bytes per vertex. All UV islands and
  // world-space details are authored here, including the illuminated surfaces.
  const mesh = Buffer.alloc(vertices * 28);
  for (let i = 0; i < vertices; i++) {
    const o = i * 28,
      a = i * 16;
    for (let j = 0; j < 3; j++) {
      mesh.writeInt16LE(Math.round(verts[a + j] * 4096), o + j * 2);
      mesh.writeInt16LE(Math.round(verts[a + 3 + j] * 32767), o + 6 + j * 2);
      mesh.writeUInt8(Math.round(verts[a + 10 + j] * 255), o + 18 + j);
    }
    for (let j = 0; j < 2; j++) {
      mesh.writeInt16LE(Math.round(verts[a + 6 + j] * 1024), o + 12 + j * 2);
      mesh.writeUInt16LE(Math.round(verts[a + 8 + j] * 65535), o + 22 + j * 2);
    }
    mesh.writeInt8(Math.round(verts[a + 13] * 127), o + 16);
    mesh.writeUInt8(Math.round(verts[a + 14] * 255), o + 17);
    mesh.writeInt16LE(Math.round(verts[a + 15] * 64), o + 26);
  }
  // Delta-coding makes the regular triangle strips inexpensive to ship.
  let last = 0;
  for (let k = 0; k < tris.length; k++) {
    const total = tris[k];
    tris[k] = total - last;
    last = total;
  }
  const compressed = gzipSync(Buffer.concat([mesh, binary(tris)]), { level: 7 });
  writeFileSync("public/carriage/interior.bin", compressed);
  writeFileSync(
    "public/carriage/scene.json",
    JSON.stringify({ vertices, indices, groups, width, height, ...effects }, (_, n) =>
      typeof n === "number" ? Math.round(n * 10000) / 10000 : n,
    ),
  );
  return { width, height };
}
