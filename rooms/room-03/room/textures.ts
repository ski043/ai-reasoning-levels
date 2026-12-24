import * as THREE from "three";

// Every surface is computed here from noise. No image files.
let seed = 7;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
export const reseed = (n: number) => void (seed = n);

const LAT = new Float32Array(65536);
{ let s = 1911; for (let i = 0; i < 65536; i++) LAT[i] = (s = (s * 16807) % 2147483647) / 2147483647; }
const lat = (x: number, y: number) => LAT[((x & 255) << 8) | (y & 255)];
/** Value noise that repeats every (px, py) cells. */
function noise(x: number, y: number, px: number, py: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py, x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
  const a = lat(x0, y0), b = lat(x1, y0), c = lat(x0, y1), d = lat(x1, y1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(u: number, v: number, px: number, py: number, oct: number) {
  let s = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { s += a * noise(u * px + i * 7, v * py + i * 3, px, py); a *= 0.5; px *= 2; py *= 2; }
  return s / (1 - a * 2 + 1e-6);
}

type Px = [r: number, g: number, b: number, height: number, rough: number];
type Set = { map: THREE.DataTexture; normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture };
function build(n: number, bump: number, fn: (u: number, v: number) => Px, tile = 1): Set {
  const c = new Uint8Array(n * n * 4), nm = new Uint8Array(n * n * 4), ro = new Uint8Array(n * n * 4), h = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const p = fn(x / n, y / n), i = (y * n + x) * 4;
    for (let k = 0; k < 3; k++) c[i + k] = Math.min(255, Math.max(0, Math.pow(p[k], 1 / 2.2) * 255));
    c[i + 3] = 255; h[y * n + x] = p[3]; ro[i + 1] = Math.min(255, p[4] * 255); ro[i + 3] = 255;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4;
    const dx = (h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]) * bump, dy = (h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * bump;
    const l = 1 / Math.hypot(dx, dy, 1);
    nm[i] = (-dx * l * 0.5 + 0.5) * 255; nm[i + 1] = (-dy * l * 0.5 + 0.5) * 255; nm[i + 2] = (l * 0.5 + 0.5) * 255; nm[i + 3] = 255;
  }
  const mk = (d: Uint8Array<ArrayBuffer>, srgb = false) => {
    const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.repeat.setScalar(1 / tile); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  return { map: mk(c, true), normalMap: mk(nm), roughnessMap: mk(ro) };
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number) => Math.min(1, Math.max(0, x));

const woodPx = (u: number, v: number, dark: number[], light: number[]): Px => {
  const warp = fbm(u, v, 2, 5, 3) * 0.35;
  const ring = Math.abs(Math.sin((v * 9 + warp * 9) * Math.PI)), pore = fbm(u, v, 6, 110, 2), t = clamp(ring * 0.45 + fbm(u, v, 3, 22, 4) * 0.75 - 0.15);
  const p = pore > 0.62 ? 0.72 : 1;
  return [mix(dark[0], light[0], t) * p, mix(dark[1], light[1], t) * p, mix(dark[2], light[2], t) * p, t * 0.25 + (p - 1) * 0.8, 0.40 + (1 - t) * 0.16 + (1 - p) * 0.4];
};
export const walnut = () => build(512, 1.6, (u, v) => woodPx(u, v, [0.055, 0.022, 0.01], [0.24, 0.115, 0.05]));

export const floor = () => build(1024, 3, (u, v) => {
  const N = 16, L = 4, x = u * N, y = v * N, ix = Math.floor(x), iy = Math.floor(y), k = (((ix - iy) % (2 * L)) + 2 * L) % (2 * L);
  const hor = k < L, x0 = hor ? ix - k : ix, y0 = hor ? iy : iy - (2 * L - 1 - k);
  const a = hor ? (x - x0) / L : (y - y0) / L, b = hor ? y - iy : x - ix;
  const id = lat((((x0 % N) + N) % N) * 3 + (hor ? 0 : 77), (((y0 % N) + N) % N) * 5);
  const e = Math.min(b, 1 - b, a * L, (1 - a) * L), gap = clamp(e / 0.035);
  const p = woodPx((a * 0.5 + id * 3) % 1, (b * 0.11 + id * 7) % 1, [0.10, 0.042, 0.016], [0.36, 0.185, 0.08]), t = (0.6 + id * 0.75) * mix(0.18, 1, gap);
  return [p[0] * t, p[1] * t, p[2] * t, p[3] * 0.35 + gap * 1.2, mix(0.8, 0.26 + p[4] * 0.22 + fbm(u, v, 5, 5, 3) * 0.16, gap)];
}, 1.76);

export const linen = () => build(512, 1.3, (u, v) => {
  const a = Math.sin(u * 220 * Math.PI) * Math.sign(Math.sin(v * 220 * Math.PI)), w = a * 0.5 + 0.5, f = fbm(u, v, 9, 9, 4), t = 0.86 + w * 0.08 + f * 0.1;
  return [0.80 * t, 0.755 * t, 0.67 * t, w * 0.5 + f * 1.2, 0.88];
}, 0.55);
export const velvet = () => build(256, 1.2, (u, v) => { const f = fbm(u, v, 8, 8, 5), t = 0.65 + f * 0.7; return [0.42 * t, 0.095 * t, 0.032 * t, f, 0.72]; }, 0.7);
export const canvasCloth = () => build(256, 2, (u, v) => {
  const w = Math.sin(u * 90 * Math.PI) * Math.sin(v * 90 * Math.PI), f = fbm(u, v, 4, 4, 5), t = 0.55 + f * 0.6 + w * 0.08; return [0.42 * t, 0.335 * t, 0.19 * t, w * 0.4 + f, 0.9];
}, 0.5);
export const leather = () => build(512, 2.6, (u, v) => {
  let d = 9, d2 = 9; const n = 34, x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y);
  for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
    const cx = (xi + i + n) % n, cy = (yi + j + n) % n, q = Math.hypot(xi + i + lat(cx, cy) - x, yi + j + lat(cx + 40, cy + 90) - y); if (q < d) { d2 = d; d = q; } else if (q < d2) d2 = q;
  }
  const c = clamp((d2 - d) * 3), f = fbm(u, v, 3, 3, 5), t = (0.55 + f * 0.8) * mix(0.6, 1, c); return [0.215 * t, 0.05 * t, 0.028 * t, c * 0.8 + f, mix(0.62, 0.36 + f * 0.2, c)];
}, 0.45);
const metal = (r: number, g: number, b: number, rough: number, tar: number) => () => build(256, 0.5, (u, v) => {
  const f = fbm(u, v, 4, 4, 5), s = fbm(u, v, 3, 90, 2), t = clamp((f - 0.5) * 3 + 0.4) * tar; const k = 1 - t * 0.55;
  return [r * k, g * k * (1 - t * 0.05), b * k * (1 - t * 0.1), s * 0.3 + f * 0.3, rough + t * 0.3 + (s - 0.5) * 0.14];
}, 0.6);
export const brass = metal(0.92, 0.62, 0.25, 0.23, 0.6);
export const copper = metal(0.86, 0.42, 0.24, 0.28, 0.8);
export const iron = () => build(256, 1.5, (u, v) => { const f = fbm(u, v, 10, 10, 4), g = fbm(u, v, 3, 3, 3); return [0.022 + g * 0.014, 0.040 + g * 0.02, 0.040 + g * 0.018, f, 0.42 + g * 0.2]; }, 0.4);
export const paint = () => build(256, 0.8, (u, v) => { const f = fbm(u, v, 2, 60, 3), g = fbm(u, v, 3, 3, 4); return [0.020 + g * 0.012, 0.085 + g * 0.035, 0.085 + g * 0.03, f, 0.5 + g * 0.15]; });

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false; return t;
}
const SERIF = `"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif`;
export { SERIF };

export const rug = () => canvasTex(1024, 1024, (g, w) => {
  const c = w / 2, circ = (r: number, f: string) => { g.fillStyle = f; g.beginPath(); g.arc(c, c, r, 0, 7); g.fill(); };
  circ(c, "#c9a35e"); circ(c * 0.975, "#4b130c"); circ(c * 0.93, "#c9a35e"); circ(c * 0.915, "#0d2f33");
  g.save(); g.translate(c, c); g.strokeStyle = "#c08f4c"; g.lineWidth = 5;
  for (let i = 0; i < 40; i++) { g.save(); g.rotate((i / 40) * Math.PI * 2); g.translate(0, -c * 0.80); for (const r of [34, 23, 12]) { g.beginPath(); g.arc(0, 0, r, Math.PI, 0); g.stroke(); } g.restore(); }
  g.restore(); circ(c * 0.735, "#c9a35e"); circ(c * 0.72, "#5a180e"); circ(c * 0.55, "#c9a35e"); circ(c * 0.54, "#5a180e");
  g.save(); g.translate(c, c);
  for (const [n, len, wd, off] of [[8, 0.68, 0.055, 1], [8, 0.60, 0.05, 0.5], [4, 0.90, 0.085, 0]] as const) for (let i = 0; i < n; i++) {
    g.save(); g.rotate(((i + (n === 8 ? off * 1 : 0)) / n) * Math.PI * 2 + (n === 8 && off === 1 ? 0 : 0));
    for (const s of [-1, 1]) { g.fillStyle = s < 0 ? "#d9b878" : "#123b40"; g.beginPath(); g.moveTo(0, 0); g.lineTo(s * c * wd, -c * wd * 1.4); g.lineTo(0, -c * len); g.fill(); }
    g.restore();
  }
  g.restore();
  const d = g.getImageData(0, 0, w, w), p = d.data;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, t = 0.72 + 0.22 * noise(x / 2, y / 2, 512, 512) + 0.2 * noise(x / 60, y / 60, 256, 256); p[i] *= t; p[i + 1] *= t; p[i + 2] *= t; }
  g.putImageData(d, 0, 0);
});

/** The keeper's painted sky: colour in one texture, the glowing paint in another. */
export function dome() {
  const S = 2048; reseed(42);
  const stars: [number, number, number][] = [];
  for (let i = 0; i < 1500; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.49; stars.push([S * (0.5 + r * Math.cos(a)), S * (0.5 + r * Math.sin(a)), Math.pow(rnd(), 6) * 6 + 1]); }
  const figures: [number, number, number, number, [number, number][], [number, number][]][] = [
    [0.50, 0.24, 0.19, 0.1, [[-1, 0], [-0.6, 0.28], [0, 0.34], [0.55, 0.2], [0.85, 0], [1.15, 0.3], [1.15, -0.28], [0.5, -0.2], [0, -0.3], [-0.6, -0.22], [-0.7, 0.05]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [4, 6], [4, 7], [7, 8], [8, 9], [9, 0]]],
    [0.25, 0.60, 0.15, -0.5, [[0, -1], [-0.3, -0.5], [0.3, -0.5], [0, 0], [0, 1], [-0.7, 0.55], [0.7, 0.55], [-0.35, 0.95], [0.35, 0.95]], [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [5, 7], [7, 4], [4, 8], [8, 6]]],
    [0.74, 0.63, 0.16, 0.6, [[-0.3, 1], [0.3, 1], [-0.2, -0.3], [0.2, -0.3], [-0.3, -0.5], [0.3, -0.5], [0, -0.95], [1.2, -0.7], [1.2, -0.2]], [[0, 1], [0, 2], [1, 3], [2, 3], [4, 5], [2, 4], [3, 5], [4, 6], [5, 6], [3, 7], [3, 8]]],
    [0.50, 0.80, 0.13, 3, [[-1, 0.3], [-0.5, 0], [0, 0.3], [0.5, 0], [1, 0.3], [0, -0.7]], [[0, 1], [1, 2], [2, 3], [3, 4], [1, 5], [3, 5]]],
  ];
  const paintGold = (g: CanvasRenderingContext2D, k: number) => {
    for (const [x, y, r] of stars) { g.fillStyle = `rgba(255,${205 + (x % 40)},${130 + (y % 90)},${0.55 * k + 0.1 * r})`; g.beginPath(); g.arc(x, y, r * 0.8, 0, 7); g.fill(); }
    for (const [cx, cy, s, rot, pts, ls] of figures) {
      const P = pts.map(([a, b]) => [S * (cx + s * (a * Math.cos(rot) - b * Math.sin(rot))), S * (cy + s * (a * Math.sin(rot) + b * Math.cos(rot)))]);
      g.strokeStyle = `rgba(230,180,90,${0.6 * k})`; g.lineWidth = 3; for (const [a, b] of ls) { g.beginPath(); g.moveTo(P[a][0], P[a][1]); g.lineTo(P[b][0], P[b][1]); g.stroke(); }
      g.fillStyle = `rgba(255,220,150,${k})`; for (const [x, y] of P) { g.beginPath(); for (let i = 0; i < 16; i++) { const r = i % 4 === 0 ? 17 : i % 2 ? 3.4 : 7; g.lineTo(x + r * Math.cos((i * Math.PI) / 8), y + r * Math.sin((i * Math.PI) / 8)); } g.fill(); }
    }
    g.strokeStyle = `rgba(225,175,85,${0.5 * k})`; g.lineWidth = 3; for (const r of [0.33, 0.336, 0.455]) { g.beginPath(); g.arc(S / 2, S / 2, S * r, 0, 7); g.stroke(); }
    for (let i = 0; i < 72; i++) { const a = (i / 72) * 6.2832; g.beginPath(); g.moveTo(S * (0.5 + 0.455 * Math.cos(a)), S * (0.5 + 0.455 * Math.sin(a))); const q = i % 6 ? 0.448 : 0.436; g.lineTo(S * (0.5 + q * Math.cos(a)), S * (0.5 + q * Math.sin(a))); g.stroke(); }
  };
  const map = canvasTex(S, S, (g) => {
    const gr = g.createRadialGradient(S / 2, S / 2, 50, S / 2, S / 2, S / 2); gr.addColorStop(0, "#101a3e"); gr.addColorStop(0.55, "#122a4d"); gr.addColorStop(1, "#1d4a5c"); g.fillStyle = gr; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 1400; i++) { const t = i / 1400, x = S * t + (rnd() - 0.5) * 340, y = S * (0.2 + 0.6 * t) + (rnd() - 0.5) * 340, r = 20 + rnd() * 90; const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, "rgba(150,175,205,.045)"); q.addColorStop(1, "rgba(150,175,205,0)"); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    paintGold(g, 1);
  });
  const glow = canvasTex(1024, 1024, (g) => { g.fillStyle = "#000"; g.fillRect(0, 0, 1024, 1024); g.scale(0.5, 0.5); paintGold(g, 0.8); });
  return { map, glow };
}

/** "Home, 1910": the lighthouse while it still stood in the air. */
export const picture = () => canvasTex(768, 560, (g, w, h) => {
  reseed(1910);
  const sky = g.createLinearGradient(0, 0, 0, h * 0.62); sky.addColorStop(0, "#2b4a67"); sky.addColorStop(0.5, "#c98a5a"); sky.addColorStop(1, "#f4cf87"); g.fillStyle = sky; g.fillRect(0, 0, w, h);
  g.fillStyle = "#ffe9b5"; g.beginPath(); g.arc(w * 0.3, h * 0.52, 30, 0, 7); g.fill();
  const sea = g.createLinearGradient(0, h * 0.6, 0, h); sea.addColorStop(0, "#b98152"); sea.addColorStop(0.25, "#2f5a61"); sea.addColorStop(1, "#0d2a33"); g.fillStyle = sea; g.fillRect(0, h * 0.6, w, h);
  g.fillStyle = "#2a2320"; g.beginPath(); g.moveTo(w * 0.52, h); g.lineTo(w * 0.58, h * 0.62); g.lineTo(w * 0.66, h * 0.52); g.lineTo(w * 0.86, h * 0.5); g.lineTo(w, h * 0.58); g.lineTo(w, h); g.fill();
  g.fillStyle = "#efe3cc"; g.beginPath(); g.moveTo(w * 0.725, h * 0.52); g.lineTo(w * 0.742, h * 0.2); g.lineTo(w * 0.788, h * 0.2); g.lineTo(w * 0.805, h * 0.52); g.fill();
  g.fillStyle = "#8e2a1e"; for (const y of [0.24, 0.36, 0.47]) g.fillRect(w * 0.735, h * y, w * 0.062, h * 0.05);
  g.fillStyle = "#fff1bd"; g.fillRect(w * 0.747, h * 0.14, w * 0.036, h * 0.06); g.fillStyle = "#22303a"; g.beginPath(); g.arc(w * 0.765, h * 0.14, w * 0.021, Math.PI, 0); g.fill();
  g.fillStyle = "rgba(255,240,190,.18)"; g.beginPath(); g.moveTo(w * 0.75, h * 0.17); g.lineTo(0, h * 0.02); g.lineTo(0, h * 0.24); g.fill();
  g.fillStyle = "#e8dcc4"; g.fillRect(w * 0.83, h * 0.44, w * 0.08, h * 0.07); g.fillStyle = "#6b2c20"; g.beginPath(); g.moveTo(w * 0.82, h * 0.44); g.lineTo(w * 0.87, h * 0.38); g.lineTo(w * 0.92, h * 0.44); g.fill();
  const src = g.getImageData(0, 0, w, h).data; g.lineCap = "round";
  for (let i = 0; i < 26000; i++) {
    const x = rnd() * w, y = rnd() * h, q = ((y | 0) * w + (x | 0)) * 4, j = (rnd() - 0.5) * 26, water = y > h * 0.6 && x < w * 0.55, a = water ? (rnd() - 0.5) * 0.3 : Math.sin(x / 90 + y / 60) * 0.9, l = 3 + rnd() * 9;
    g.strokeStyle = `rgba(${src[q] + j},${src[q + 1] + j},${src[q + 2] + j},.75)`; g.lineWidth = 1.5 + rnd() * 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
});
