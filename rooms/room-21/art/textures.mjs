import { mkdirSync } from "node:fs";
// All the surface detail is generated here, including a tiling caustic field
// from the distance between the closest pair of Voronoi cells.
import sharp from "sharp";
import { randomStream, lerp, clamp, abs, PI, tau, pow, sin, cos, sqrt, exp, floor } from "./mesh.mjs";
mkdirSync("public/art", { recursive: true });
const rnd = randomStream(247);
const noise = Float32Array.from({ length: 512 * 512 }, rnd);
function at(i, j, nx, ny) {
  return noise[(((i + nx * 8) % nx) & 511) + 512 * (((j + ny * 8) % ny) & 511)];
}
const ease = (t) => t * t * (3 - 2 * t);
function N(x, y, nx, ny = nx) {
  x *= nx;
  y *= ny;
  const i = floor(x),
    j = floor(y),
    s = ease(x - i),
    t = ease(y - j);
  return lerp(
    lerp(at(i, j, nx, ny), at(i + 1, j, nx, ny), s),
    lerp(at(i, j + 1, nx, ny), at(i + 1, j + 1, nx, ny), s),
    t,
  );
}
function fbm(x, y) {
  let s = 0;
  for (let i = 0; i < 7; i++) s += (N(x, y, 4 << i) - 0.5) / pow(1.87, i);
  return 0.5 + s * 0.7;
}
function grain(x, y) {
  const a = N(x, y, 4, 12),
    b = N(x, y, 4, 26);
  const t =
    y +
    0.016 * a +
    0.003 * N(x, y, 8, 37) +
    0.013 * N(x, y, 3, 4) +
    0.006 * sin(tau * (2 * x + y)) +
    0.0017 * b;
  const figure = 0.5 + 0.5 * sin(67 * tau * t + 4 * b + 1.5 * N(x, t, 19, 17));
  const rings = 0.5 + 0.5 * cos(17 * tau * t + 4 * a + 4 * b + 2 * sin(5 * tau * t));
  const fiber = 0.5 * N(x, t, 9, 218) + 0.32 * N(x, t, 32, 407) + 0.18 * N(x, t, 16, 74);
  const pore = pow(N(x, 2 * t, 91, 433), 5);
  return (
    0.16 +
    0.11 * figure +
    0.12 * rings +
    0.47 * fiber +
    0.175 * a +
    0.074 * b -
    0.19 * pore +
    0.063 * (rnd() - 0.5)
  );
}
function caustic(u, v) {
  const n = 8,
    x = (u + 0.114 * N(u, v, 4) + 0.033 * N(u, v, 10)) * n,
    y = (v + 0.114 * N(u + 0.4, v + 0.71, 4) + 0.04 * N(u, v, 9)) * n;
  let a = 10,
    b = 10;
  for (let j = floor(y) - 1; j <= floor(y) + 1; j++)
    for (let i = floor(x) - 1; i <= floor(x) + 1; i++) {
      const dx = x - i - 0.14 - 0.72 * at(i, j, n, n),
        dy = y - j - 0.14 - 0.72 * at(i + 3, j + 2, n, n);
      const d = dx * dx + dy * dy;
      if (d < a) {
        b = a;
        a = d;
      } else if (d < b) b = d;
    }
  const delta = sqrt(b) - sqrt(a);
  return exp(-delta * 48) * 0.55 + exp(-delta * 8) * 0.45;
}
const size = 1024;
const pixels = new Uint8Array(size * size * 4);
for (let j = 0; j < size; j++)
  for (let i = 0; i < size; i++) {
    const u = i / size,
      v = j / size,
      k = (i + j * size) * 4;
    pixels[k] = clamp(grain(u, v)) * 255;
    pixels[k + 1] = clamp(0.88 * fbm(u, v) + 0.12 * rnd()) * 255;
    pixels[k + 2] = clamp(caustic(u, v)) * 255;
    pixels[k + 3] = 255;
  }
await sharp(pixels, { raw: { width: size, height: size, channels: 4 } })
  .removeAlpha()
  .webp({ lossless: true })
  .toFile("public/art/grain.webp");
await import("./prints.mjs");
