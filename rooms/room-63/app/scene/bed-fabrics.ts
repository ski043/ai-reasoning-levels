import * as T from "three";

const { abs, sin, cos, sqrt, PI, min, max, exp } = Math;
const clamp = (t: number) => max(0, min(t, 1));
const sq = (x: number) => x * x;
const bell = (x: number) => exp(-sq(x));
const V = T.Vector3;
type Sample = [T.Vector3, number, number, number];

/** Parametric patch. Each sample is position, UV, and baked light from adjacent folds. */
export function patch(
  parent: T.Object3D,
  mat: T.Material,
  nx: number,
  ny: number,
  at: (u: number, v: number) => Sample,
  reverse = false,
) {
  const position: number[] = [],
    color: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const [p, u, v, value] = at(i / nx, j / ny);
      position.push(p.x, p.y, p.z);
      uv.push(u, v);
      color.push(value, value, value);
      if (!i || !j) continue;
      const a = i - 1 + (j - 1) * (nx + 1),
        b = a + 1,
        c = a + nx + 1,
        d = c + 1;
      if (reverse) index.push(a, c, b, b, c, d);
      else index.push(a, b, c, b, d, c);
    }
  }
  const geometry = new T.BufferGeometry();
  for (const [key, data, stride] of [
    ["position", position, 3],
    ["color", color, 3],
    ["uv", uv, 2],
  ] as const)
    geometry.setAttribute(key, new T.Float32BufferAttribute(data, stride));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  parent.add(new T.Mesh(geometry, mat));
}

export function bedTexture(canvas: HTMLCanvasElement) {
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// A repeating twill. Each warp and weft thread represents one strand of dyed wool.
function weave(tartan: boolean) {
  const canvas = document.createElement("canvas");
  const n = (canvas.width = canvas.height = 256);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const pixels = ctx.createImageData(n, n);
  const yarn = (p: number) => {
    if (!tartan) return [251, 250, 246];
    const center = abs(p - 128);
    if (center <= 4) return [238, 188, 106];
    if (center < 10 || (center > 28 && center < 35)) return [99, 18, 21];
    if (center < 38) return [185, 22, 35];
    if (center < 47 || (center > 55 && center < 73)) return [50, 17, 24];
    if (center < 57) return [28, 57, 51];
    if (center < 79 || center > 121) return [198, 30, 36];
    if (center > 100 && center < 106) return [252, 224, 182];
    return [145, 13, 22];
  };
  const threads = Array.from({ length: n }, (_, i) => yarn(i));
  let seed = 819;
  for (let i = 0; i < n * n; i++) {
    const x = i % n,
      y = Math.floor(i / n);
    const a = threads[x],
      b = threads[y];
    const mix = ((x + y) & 3) < 2 ? 0.81 : 0.19;
    seed = (seed * 48271) % 2147483647;
    const noise = (seed / 2147483647 - 0.5) * 16 + 3 * sin((x - y) * 0.79);
    for (let j = 0; j < 3; j++) pixels.data[i * 4 + j] = a[j] * mix + b[j] * (1 - mix) + noise;
    pixels.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return bedTexture(canvas);
}

// Gold needlework on the central cushion.
function needlework() {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = 512),
    h = (canvas.height = 192);
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.fillStyle = "#a41b21";
  c.fillRect(0, 0, w, h);
  c.strokeStyle = c.fillStyle = "#ffe1a3";
  c.lineWidth = 3;
  for (const y of [25, h - 25]) {
    c.fillRect(0, y, w, 2);
    for (let x = 0; x < w; x += 20) {
      c.beginPath();
      c.moveTo(x, y + 5);
      c.lineTo(x + 5, y);
      c.lineTo(x, y - 5);
      c.lineTo(x - 5, y);
      c.fill();
    }
  }
  for (let i = -2; i <= 2; i++) {
    c.save();
    c.translate(w / 2 + 93 * i, h / 2);
    const r = i & 1 ? 24 : 47;
    for (let j = 0; j < 8; j++) {
      c.rotate(PI / 4);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, r);
      c.moveTo(-r / 4, r * 0.83);
      c.lineTo(0, r * 0.55);
      c.lineTo(r / 4, r * 0.83);
      c.stroke();
      c.fillRect(-2.7, r - 1, 5.4, 5.4);
    }
    c.restore();
  }
  return bedTexture(canvas);
}

function seam(parent: T.Object3D, mat: T.Material, points: T.Vector3[], radius: number, loop = false) {
  const curve = new T.CatmullRomCurve3(points, loop);
  parent.add(new T.Mesh(new T.TubeGeometry(curve, points.length, radius, 5, loop), mat));
}

export function dressBed(parent: T.Group) {
  const linen = weave(false);
  const fabric = (color: number, map = linen) =>
    new T.MeshStandardMaterial({
      color,
      map,
      vertexColors: true,
      roughness: 0.91,
      side: T.DoubleSide,
    });
  const ivory = fabric(0xfff3db);
  const sheet = fabric(0xfffbef);
  const forest = fabric(0x195343);
  const runner = fabric(0xffffff, weave(true));
  const ruby = fabric(0xffffff, needlework());
  const creamCord = new T.MeshStandardMaterial({ color: 0xffedcd });
  const wineCord = new T.MeshStandardMaterial({ color: 0x841923 });
  const goldCord = new T.MeshStandardMaterial({ color: 0xe5ac62, roughness: 0.62 });
  // The cloth follows a quarter circle over a rounded mattress, then hangs freely.
  // Its corners fall on the diagonal, allowing the hems to gather by gravity.
  function drape(x: number, z: number, thickness: number) {
    const dx = max(0, abs(x) - 1.36),
      dz = max(0, z - 2.55);
    const dist = Math.hypot(dx, dz);
    const r = 0.17;
    const a = min(dist / r, PI / 2);
    const drop = max(0, dist - (PI * r) / 2);
    const along = Math.sign(x) * (min(abs(x), 1.36) + r * Math.atan2(dx, dz) + max(0, 2.55 - z));
    const gathers = 0.03 * sin(17 * along + 1.7 * drop) + 0.019 * cos(31 * along - 2 * drop);
    const tuck =
      0.013 * sin(9 * x + 3.2 * z) * cos(7 * z) +
      0.009 * cos(17 * x - 5 * z) +
      0.007 * sin(27 * x + 15 * z) * cos(4 * x + 3 * z);
    const welts =
      0.009 * Math.pow(cos(x * 6.2 + 0.14 * sin(6 * z)), 12) +
      0.007 * Math.pow(cos(z * 6.2 + 0.2 * cos(4 * x)), 12);
    const offset = tuck - welts + thickness;
    const overhang = (r + offset) * sin(a) + drop * (0.145 + 2.35 * gathers);
    const shift = dist ? (overhang - dist) / dist : 0;
    const height = 0.805 - r + (r + offset) * cos(a) - drop + 0.024 * sin(10 * along) * drop;
    return new V(x + Math.sign(x) * dx * shift, height, z + dz * shift);
  }
  function layer(mat: T.Material, zCount: number, edge: T.Material, sample: (u: number, v: number) => Sample) {
    patch(parent, mat, 90, zCount, sample, true);
    const perimeter: T.Vector3[] = [];
    for (let i = 0; i < 90; i++) perimeter.push(sample(i / 90, 0)[0]);
    for (let j = 0; j < zCount; j++) perimeter.push(sample(1, j / zCount)[0]);
    for (let i = 90; i > 0; i--) perimeter.push(sample(i / 90, 1)[0]);
    for (let j = zCount; j > 0; j--) perimeter.push(sample(0, j / zCount)[0]);
    seam(parent, edge, perimeter, 0.011, true);
  }

  layer(ivory, 74, creamCord, (u, v) => {
    const x = (u * 2 - 1) * (1.923 + 0.024 * sin(15 * v) + 0.012 * sin(52 * v));
    const z = 0.2 + v * (2.93 + 0.019 * sin(11 * x));
    const p = drape(x, z, 0);
    const pillows = 0.68 * bell((z - 0.71) / 0.6);
    const hems = 0.4 * bell((z - 1.85) / 0.09) + 0.39 * bell((z - 2.53) / 0.09) + 0.34 * bell((z - 1.36) / 0.08);
    const shade = (0.94 - pillows - hems) * (0.62 + 0.38 * clamp(p.y / 0.75));
    return [p, x * 2, z * 2, shade];
  });

  layer(sheet, 16, creamCord, (u, v) => {
    const x = (u * 2 - 1) * (1.912 + 0.014 * sin(5 * v));
    const z = 0.94 + 0.447 * v + 0.024 * sin(5 * x) + 0.015 * cos(11 * x);
    const thickness = 0.025 + 0.05 * sin(PI * v) ** 0.44 + 0.011 * sin(x * 20 + v * 6);
    const p = drape(x, z, thickness);
    const pillowShadow = 0.38 * bell((z - 1.2) / 0.11) * clamp(3 - abs(x) * 2.5);
    return [p, x * 2, z * 2, (0.43 + 0.58 * v - pillowShadow) * (0.55 + 0.45 * clamp(p.y / 0.76))];
  });

  layer(runner, 24, wineCord, (u, v) => {
    const x = (u * 2 - 1) * (2.032 + 0.025 * cos(v * 10));
    const z = 1.837 + v * 0.718 + 0.024 * sin(4 * x) + 0.014 * cos(9 * x + 2 * v);
    const p = drape(x, z, 0.029 + 0.012 * sin(16 * x + 4 * v) + 0.006 * sin(9 * x - 11 * v));
    return [p, x / 0.38, z / 0.38, 0.66 + 0.37 * clamp(p.y / 0.75)];
  });

  // Sewn pillow cases: convex front and back panels meet at a single corded edge.
  function pillow(
    body: T.Material,
    piping: T.Material,
    w: number,
    h: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    tilt: number,
    roll: number,
    yaw: number,
  ) {
    const pillow = new T.Group();
    pillow.position.set(x, y, z);
    pillow.rotation.set(tilt, yaw, roll, "YXZ");
    parent.add(pillow);
    function point(u: number, v: number, side: number): Sample {
      const a = 2 * u - 1,
        b = 2 * v - 1;
      const A = 1 - a * a,
        B = 1 - b * b;
      const corner = 0.045 * (a * b) ** 14;
      const edge = sin(8 * a + x) * 0.009 + cos(14 * b) * 0.006;
      const t = Math.pow(A * B, 0.48);
      const crease =
        0.1 * bell((A - 0.22) / 0.3) * cos(16 * b + 6 * A + x) +
        0.12 * bell((B - 0.26) / 0.32) * cos(29 * a + 4 * B + z);
      const p = new V(
        a * w * 0.5 * (1 - 0.05 * B - corner) + 0.007 * sin(11 * b + x),
        b * h * 0.5 * (1 - 0.085 * A - corner) + edge,
        edge + side * depth * 0.5 * t * (1 + crease),
      );
      const shade = (0.65 + 0.36 * sqrt(t)) * (0.6 + 0.4 * clamp(v * 2));
      return [p, u, v, shade];
    }
    patch(pillow, body, 30, 18, (u, v) => point(u, v, 1));
    patch(pillow, body, 14, 10, (u, v) => point(u, v, -1), true);
    const points: T.Vector3[] = [];
    for (let i = 0; i < 24; i++) points.push(point(i / 24, 0, 0)[0]);
    for (let i = 0; i < 16; i++) points.push(point(1, i / 16, 0)[0]);
    for (let i = 24; i > 0; i--) points.push(point(i / 24, 1, 0)[0]);
    for (let i = 16; i > 0; i--) points.push(point(0, i / 16, 0)[0]);
    seam(pillow, piping, points, 0.007, true);
  }
  for (const s of [-1, 1]) {
    pillow(ivory, creamCord, 1.38, 0.815, 0.39, s * 0.698, 1.123, 0.529, -0.295, 0.024 * s, -0.04 * s);
    pillow(sheet, creamCord, 1.257, 0.624, 0.326, s * 0.648, 1.037, 0.818, -0.369, -0.045 * s, -0.059 * s);
    pillow(forest, goldCord, 0.596, 0.58, 0.28, s * 0.812, 1.042, 1.035, -0.26, -0.128 * s, -0.14 * s);
  }
  pillow(ruby, goldCord, 1.045, 0.412, 0.299, 0, 1.003, 1.172, -0.25, 0.012, 0.015);
}
