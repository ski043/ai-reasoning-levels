// Procedural surface textures, drawn on canvases at load time.
import * as THREE from 'three';

// ------------------------------------------------------------------ noise
const PERM = new Uint16Array(1024);
{
  let s = 365;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const p = Array.from({ length: 512 }, (_, i) => i);
  for (let i = 511; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 1024; i++) PERM[i] = p[i & 511];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Periodic value noise in 0..1. */
export function noise(x: number, y: number, px = 256, py = 256): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py;
  const x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
  // masked, so periods beyond the table size (fine grain) stay inside it
  const h = (i: number, j: number) => PERM[(PERM[i & 511] + j) & 1023] / 511;
  return lerp(lerp(h(x0, y0), h(x1, y0), u), lerp(h(x0, y1), h(x1, y1), u), v);
}

export function fbm(x: number, y: number, px: number, py: number, oct = 4): number {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * noise(x * f, y * f, px * f, py * f);
    a *= 0.5;
    f *= 2;
  }
  return s / (1 - a * 2);
}

export function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 48271) % 2147483647) - 1) / 2147483646;
}

// ------------------------------------------------------------------ canvas helpers
export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

export function toTexture(c: HTMLCanvasElement, srgb: boolean, repeat = true, tile = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; // glTF texture coordinates
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.repeat.set(1 / tile, 1 / tile);
  return t;
}

type PixelFn = (x: number, y: number, out: number[]) => void;

/** fn writes [r, g, b] in 0..1. */
export function pixels(w: number, h: number, fn: PixelFn): HTMLCanvasElement {
  const [c, g] = canvas(w, h);
  const img = g.createImageData(w, h);
  const d = img.data;
  const out = [0, 0, 0];
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      fn(x, y, out);
      d[i] = out[0] * 255;
      d[i + 1] = out[1] * 255;
      d[i + 2] = out[2] * 255;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Tangent space normal map from a height field (wrapping). */
export function normalFromHeight(h: Float32Array, w: number, ht: number, strength: number): HTMLCanvasElement {
  return pixels(w, ht, (x, y, o) => {
    const xl = h[y * w + ((x + w - 1) % w)], xr = h[y * w + ((x + 1) % w)];
    const yu = h[((y + ht - 1) % ht) * w + x], yd = h[((y + 1) % ht) * w + x];
    let nx = (xl - xr) * strength;
    let ny = (yu - yd) * strength;
    const l = Math.hypot(nx, ny, 1);
    nx /= l;
    ny /= l;
    o[0] = nx * 0.5 + 0.5;
    o[1] = ny * 0.5 + 0.5;
    o[2] = 1 / l * 0.5 + 0.5;
  });
}

export interface Surface {
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  /** G = roughness, B = metalness. */
  orm?: THREE.Texture;
}

// ------------------------------------------------------------------ herringbone parquet
export function parquet(): Surface {
  const S = 1024;
  const N = 5; // plank length / width
  const cells = 2 * N; // tile is 1 m
  const cw = S / cells;
  const col = new Float32Array(S * S * 3);
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  const mod = (a: number, m: number) => ((a % m) + m) % m;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const cx = Math.floor(x / cw), cy = Math.floor(y / cw);
      const fx = x / cw - cx, fy = y / cw - cy;
      const m = mod(cx - cy, 2 * N);
      let along: number, across: number, id1: number, id2: number, horiz: boolean;
      if (m < N) {
        horiz = true;
        along = m + fx;
        across = fy;
        id1 = mod(cx - m, cells);
        id2 = mod(cy, cells);
      } else {
        horiz = false;
        const start = cy - (2 * N - 1 - m);
        along = cy - start + fy;
        across = fx;
        id1 = mod(cx, cells) + 31;
        id2 = mod(start, cells) + 17;
      }
      const r1 = noise(id1 * 7.3 + 0.5, id2 * 3.1 + 0.5);
      const r2 = noise(id1 * 2.1 + 11.5, id2 * 9.7 + 3.5);
      const r3 = noise(id1 * 5.9 + 40.5, id2 * 1.7 + 8.5);
      // grain runs along the plank
      const u = along * 0.7 + r2 * 17, v = across * 9 + r3 * 23;
      const warp = fbm(u * 0.9, v * 0.35, 64, 64, 3) * 3.2;
      const ring = Math.abs(((v * 0.55 + warp) % 1) - 0.5) * 2;
      const fine = noise(u * 5, v * 7, 1024, 1024);
      const pore = smooth(0.66, 0.95, noise(u * 9, v * 16, 1024, 1024));
      let tone = 0.74 + (r1 - 0.5) * 0.62 + (ring ** 3) * -0.16 + (fine - 0.5) * 0.16 - pore * 0.14;
      tone += (fbm(u * 0.5, v * 0.5, 32, 32, 3) - 0.5) * 0.25;
      const warm = r3 - 0.5;
      const i = y * S + x;
      col[i * 3] = clamp01(tone * (0.60 + warm * 0.05));
      col[i * 3 + 1] = clamp01(tone * (0.385 + warm * 0.005));
      col[i * 3 + 2] = clamp01(tone * (0.215 - warm * 0.03));
      const len = horiz ? N : N;
      const edge = Math.min(across, 1 - across, along, len - along) * cw; // px from the joint
      const groove = 1 - smooth(0.0, 2.6, edge);
      height[i] = -groove * 1.0 + (ring ** 3) * 0.05 - pore * 0.08 + (r1 - 0.5) * 0.1;
      col[i * 3] *= 1 - groove * 0.62;
      col[i * 3 + 1] *= 1 - groove * 0.66;
      col[i * 3 + 2] *= 1 - groove * 0.68;
      rough[i] = clamp01(0.17 + groove * 0.5 + pore * 0.12 + (fbm(x / 130, y / 130, 8, 8, 3) - 0.5) * 0.16);
    }
  }
  const map = toTexture(pixels(S, S, (x, y, o) => {
    const i = (y * S + x) * 3;
    o[0] = col[i];
    o[1] = col[i + 1];
    o[2] = col[i + 2];
  }), true);
  const normalMap = toTexture(normalFromHeight(height, S, S, 1.6), false);
  const orm = toTexture(pixels(S, S, (x, y, o) => {
    o[0] = 1;
    o[1] = rough[y * S + x];
    o[2] = 0;
  }), false);
  for (const t of [map, normalMap, orm]) {
    t.rotation = Math.PI / 4;
    t.matrixAutoUpdate = true;
  }
  return { map, normalMap, orm };
}

// ------------------------------------------------------------------ walnut (R straight grain, G burl)
export function walnut(): THREE.Texture {
  const S = 1024;
  return toTexture(pixels(S, S, (x, y, o) => {
    const u = x / S, v = y / S;
    // straight grain, vertical
    const w1 = fbm(u * 5, v * 2, 5, 2, 4) * 5.5;
    const ring = Math.abs(((u * 17 + w1) % 1) - 0.5) * 2;
    const fine = noise(u * 420, v * 22, 420, 22);
    let straight = 0.78 + (ring ** 2.5) * 0.34 - 0.12 + (fine - 0.5) * 0.3 + (fbm(u * 9, v * 3, 9, 3, 3) - 0.5) * 0.45;
    // burl figure
    const qx = fbm(u * 6, v * 6, 6, 6, 4), qy = fbm(u * 6 + 3.3, v * 6 + 1.7, 6, 6, 4);
    const sw = fbm(u * 8 + qx * 4.5, v * 8 + qy * 4.5, 8, 8, 4);
    const eyes = smooth(0.68, 0.86, noise(u * 34 + qx * 9, v * 34 + qy * 9, 34, 34));
    const burl = 0.35 + Math.abs(((sw * 7) % 1) - 0.5) * 1.15 + (sw - 0.5) * 0.9 - eyes * 0.3;
    o[0] = clamp01(straight * 0.72);
    o[1] = clamp01(burl * 0.72);
    o[2] = 0.5;
  }), false);
}

// ------------------------------------------------------------------ black and gold marble
export function marble(): Surface {
  const S = 1024;
  const col = new Float32Array(S * S * 3);
  const orm = new Float32Array(S * S * 2);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const qx = fbm(u * 4, v * 4, 4, 4, 5), qy = fbm(u * 4 + 7.7, v * 4 + 2.2, 4, 4, 5);
      const n1 = fbm(u * 3 + qx * 2.2, v * 3 + qy * 2.2, 3, 3, 5);
      const n2 = fbm(u * 6 + qy * 3 + 5.5, v * 6 + qx * 3, 6, 6, 5);
      const vein = Math.pow(1 - Math.min(1, Math.abs(n1 - 0.5) * 14), 3);
      const hair = Math.pow(1 - Math.min(1, Math.abs(n2 - 0.52) * 22), 4) * smooth(0.45, 0.7, qx);
      const cloud = smooth(0.45, 0.8, fbm(u * 5 + qx * 3, v * 5 + qy * 3, 5, 5, 4));
      const gold = clamp01(vein * (0.55 + 0.75 * noise(u * 40, v * 40, 40, 40)) + hair * 0.7);
      const white = Math.pow(1 - Math.min(1, Math.abs(n2 - 0.4) * 34), 3) * 0.35;
      const base = 0.028 + cloud * 0.05 + noise(u * 260, v * 260, 260, 260) * 0.012 + white * 0.35;
      const i = y * S + x;
      col[i * 3] = lerp(base, 0.92, gold);
      col[i * 3 + 1] = lerp(base * 0.98, 0.70, gold);
      col[i * 3 + 2] = lerp(base * 0.96, 0.34, gold);
      orm[i * 2] = 0.11 + gold * 0.18 + cloud * 0.03;
      orm[i * 2 + 1] = gold * 0.92;
    }
  }
  return {
    map: toTexture(pixels(S, S, (x, y, o) => {
      const i = (y * S + x) * 3;
      o[0] = col[i];
      o[1] = col[i + 1];
      o[2] = col[i + 2];
    }), true, true, 1.4),
    orm: toTexture(pixels(S, S, (x, y, o) => {
      o[0] = 1;
      o[1] = orm[(y * S + x) * 2];
      o[2] = orm[(y * S + x) * 2 + 1];
    }), false, true, 1.4),
  };
}

// ------------------------------------------------------------------ Art Deco fan wallpaper
export function wallpaper(): Surface {
  const S = 1024;
  const TILE = 0.62; // metres
  const draw = (g: CanvasRenderingContext2D, mode: 'color' | 'metal') => {
    const bg = mode === 'color' ? '#123f39' : '#000';
    const gold = mode === 'color' ? '#c9a25a' : '#fff';
    g.fillStyle = bg;
    g.fillRect(0, 0, S, S);
    const R = S / 2;
    const rows = 4; // half-drop rows
    const step = S / rows;
    for (let row = -1; row <= rows + 1; row++) {
      const cy = row * step + step * 0.95;
      const off = row & 1 ? R / 2 : 0;
      for (let k = -1; k <= 3; k++) {
        const cx = k * R + off;
        // shell body covers the row behind: a full disc, so that no flat background
        // bands show between the scallops (the next row hides most of the lower half)
        g.beginPath();
        g.arc(cx, cy, R / 2, 0, Math.PI * 2);
        if (mode === 'color') {
          const gr = g.createRadialGradient(cx, cy, 10, cx, cy, R / 2);
          gr.addColorStop(0, '#1b5a50');
          gr.addColorStop(0.55, '#14483f');
          gr.addColorStop(1, '#0d332f');
          g.fillStyle = gr;
        } else g.fillStyle = '#000';
        g.fill();
        g.strokeStyle = gold;
        g.lineCap = 'round';
        for (const [r, w] of [[R / 2 - 3, 5.5], [R / 2 - 17, 1.8], [R / 2 * 0.62, 2.2], [R / 2 * 0.22, 3.5]] as const) {
          g.lineWidth = w;
          g.beginPath();
          g.arc(cx, cy, r, Math.PI, 0);
          g.stroke();
        }
        g.lineWidth = 2.4;
        for (let i = 1; i < 10; i++) {
          const a = Math.PI + (Math.PI * i) / 10;
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * R * 0.5 * 0.24, cy + Math.sin(a) * R * 0.5 * 0.24);
          g.lineTo(cx + Math.cos(a) * R * 0.5 * 0.6, cy + Math.sin(a) * R * 0.5 * 0.6);
          g.stroke();
        }
        g.fillStyle = gold;
        for (let i = 0; i < 9; i++) {
          const a = Math.PI + (Math.PI * (i + 0.5)) / 9;
          g.beginPath();
          g.arc(cx + Math.cos(a) * R * 0.5 * 0.8, cy + Math.sin(a) * R * 0.5 * 0.8, 3.2, 0, Math.PI * 2);
          g.fill();
        }
        g.beginPath();
        g.arc(cx, cy, 7, Math.PI, 0);
        g.fill();
      }
    }
  };
  const [cc, cg] = canvas(S, S);
  draw(cg, 'color');
  // silk slub
  const img = cg.getImageData(0, 0, S, S);
  for (let y = 0, i = 0; y < S; y++) {
    for (let x = 0; x < S; x++, i += 4) {
      const k = 0.9 + noise(x / 2.4, y / 26, 427, 39) * 0.14 + noise(x / 30, y / 2.2, 34, 465) * 0.08;
      img.data[i] *= k;
      img.data[i + 1] *= k;
      img.data[i + 2] *= k;
    }
  }
  cg.putImageData(img, 0, 0);
  const [mc, mg] = canvas(S, S);
  draw(mg, 'metal');
  const md = mg.getImageData(0, 0, S, S).data;
  const orm = pixels(S, S, (x, y, o) => {
    const m = md[(y * S + x) * 4] / 255;
    o[0] = 1;
    o[1] = lerp(0.72, 0.3, m) + (noise(x / 6, y / 6, 171, 171) - 0.5) * 0.1;
    o[2] = m * 0.9;
  });
  const h = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) h[i] = md[i * 4] / 255;
  return {
    map: toTexture(cc, true, true, TILE),
    orm: toTexture(orm, false, true, TILE),
    normalMap: toTexture(normalFromHeight(h, S, S, 0.7), false, true, TILE),
  };
}

// ------------------------------------------------------------------ cloth
export function velvet(): Surface {
  const S = 512;
  const h = new Float32Array(S * S);
  const map = pixels(S, S, (x, y, o) => {
    const u = x / S, v = y / S;
    const crush = fbm(u * 7 + fbm(u * 5, v * 5, 5, 5, 3) * 3, v * 7, 7, 7, 4);
    const pile = noise(u * 300, v * 300, 300, 300);
    h[y * S + x] = pile * 0.5 + crush * 1.4;
    const k = clamp01(0.5 + (crush - 0.5) * 0.85 + (pile - 0.5) * 0.2 + 0.3);
    o[0] = o[1] = o[2] = k;
  });
  return { map: toTexture(map, false, true, 0.8), normalMap: toTexture(normalFromHeight(h, S, S, 0.9), false, true, 0.8) };
}

export function linen(): Surface {
  const S = 512;
  const h = new Float32Array(S * S);
  const map = pixels(S, S, (x, y, o) => {
    const wx = Math.sin((x * Math.PI) / 2.5) * 0.5 + 0.5;
    const wy = Math.sin((y * Math.PI) / 2.5) * 0.5 + 0.5;
    const slub = noise(x / 3, y / 40, 171, 13) * 0.5 + noise(x / 40, y / 3, 13, 171) * 0.5;
    h[y * S + x] = (wx + wy) * 0.35 + slub;
    const k = 0.9 + (slub - 0.5) * 0.14 + (wx * wy - 0.25) * 0.08;
    o[0] = k;
    o[1] = k;
    o[2] = k;
  });
  return { map: toTexture(map, false, true, 0.6), normalMap: toTexture(normalFromHeight(h, S, S, 0.6), false, true, 0.6) };
}

// ------------------------------------------------------------------ rugs
export function rug(round: boolean): Surface {
  const W = round ? 1024 : 2048;
  const H = round ? 1024 : 1629; // 4.4 x 3.5 m
  const [c, g] = canvas(W, H);
  const navy = '#111b3a', ivory = '#d9cba6', gold = '#b98d42', ox = '#5a1520', teal = '#15584f';
  if (!round) {
    const frame = (inset: number, w: number, color: string) => {
      g.strokeStyle = color;
      g.lineWidth = w;
      g.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
    };
    g.fillStyle = navy;
    g.fillRect(0, 0, W, H);
    frame(26, 30, gold);
    frame(64, 10, ivory);
    frame(100, 36, ox);
    // stepped zig-zag border
    g.fillStyle = gold;
    const zig = (x: number, y: number, dx: number, dy: number, n: number) => {
      for (let i = 0; i < n; i++) {
        g.save();
        g.translate(x + dx * i, y + dy * i);
        g.rotate(Math.PI / 4);
        g.fillRect(-15, -15, 30, 30);
        g.fillStyle = navy;
        g.fillRect(-7, -7, 14, 14);
        g.fillStyle = gold;
        g.restore();
      }
    };
    zig(160, 160, (W - 320) / 34, 0, 35);
    zig(160, H - 160, (W - 320) / 34, 0, 35);
    zig(160, 160, 0, (H - 320) / 26, 27);
    zig(W - 160, 160, 0, (H - 320) / 26, 27);
    frame(206, 8, ivory);
    frame(226, 22, teal);
    frame(250, 6, gold);
    // corner fans
    for (const [cx, cy, a0] of [[256, 256, 0], [W - 256, 256, Math.PI / 2], [W - 256, H - 256, Math.PI], [256, H - 256, -Math.PI / 2]]) {
      const cols = [ox, gold, navy, teal, navy, ivory];
      [330, 300, 280, 215, 195, 90].forEach((r, i) => {
        g.fillStyle = cols[i];
        g.beginPath();
        g.moveTo(cx, cy);
        g.arc(cx, cy, r, a0, a0 + Math.PI / 2);
        g.fill();
      });
      g.strokeStyle = gold;
      g.lineWidth = 7;
      for (let i = 1; i < 8; i++) {
        const a = a0 + (Math.PI / 2) * (i / 8);
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 95, cy + Math.sin(a) * 95);
        g.lineTo(cx + Math.cos(a) * 272, cy + Math.sin(a) * 272);
        g.stroke();
      }
    }
  }
  // central sunburst medallion
  const cx = W / 2, cy = H / 2;
  const R = round ? 500 : 520;
  if (round) {
    g.fillStyle = ox;
    g.fillRect(0, 0, W, H);
  }
  const ring = (r: number, color: string, w?: number) => {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    if (w) {
      g.lineWidth = w;
      g.strokeStyle = color;
      g.stroke();
    } else {
      g.fillStyle = color;
      g.fill();
    }
  };
  const rays = (n: number, r0: number, r1: number, color: string, spread: number, phase = 0) => {
    g.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + phase;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      g.lineTo(cx + Math.cos(a - spread) * r1, cy + Math.sin(a - spread) * r1);
      g.lineTo(cx + Math.cos(a) * (r1 + 34), cy + Math.sin(a) * (r1 + 34));
      g.lineTo(cx + Math.cos(a + spread) * r1, cy + Math.sin(a + spread) * r1);
      g.fill();
    }
  };
  if (!round) {
    // long diamond behind the medallion
    for (const [s, col] of [[1, gold], [0.96, navy], [0.9, teal], [0.86, navy]] as const) {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(cx - 760 * s, cy);
      g.lineTo(cx, cy - 545 * s);
      g.lineTo(cx + 760 * s, cy);
      g.lineTo(cx, cy + 545 * s);
      g.fill();
    }
  }
  ring(R * 0.92, ivory);
  ring(R * 0.885, navy);
  rays(32, R * 0.3, R * 0.8, gold, 0.045);
  rays(32, R * 0.3, R * 0.62, teal, 0.055, Math.PI / 32);
  ring(R * 0.5, gold);
  ring(R * 0.475, navy);
  ring(R * 0.44, ox, 20);
  rays(16, R * 0.12, R * 0.37, ivory, 0.08);
  rays(16, R * 0.1, R * 0.29, gold, 0.07, Math.PI / 16);
  ring(R * 0.17, navy);
  ring(R * 0.17, gold, 10);
  ring(R * 0.09, ivory);
  ring(R * 0.05, ox);
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    g.fillStyle = gold;
    g.beginPath();
    g.arc(cx + Math.cos(a) * R * 0.945, cy + Math.sin(a) * R * 0.945, round ? 9 : 8, 0, Math.PI * 2);
    g.fill();
  }
  if (round) {
    ring(492, navy, 34);
    ring(470, gold, 8);
  }
  // pile
  const img = g.getImageData(0, 0, W, H);
  const h = new Float32Array(W * H);
  for (let y = 0, i = 0; y < H; y++) {
    for (let x = 0; x < W; x++, i++) {
      const n = noise(x / 2.1, y / 2.1, 977, 977);
      const worn = fbm(x / 240, y / 240, 16, 16, 4);
      const k = 0.82 + n * 0.3 + (worn - 0.5) * 0.3;
      img.data[i * 4] *= k;
      img.data[i * 4 + 1] *= k;
      img.data[i * 4 + 2] *= k;
      h[i] = n;
    }
  }
  g.putImageData(img, 0, 0);
  const map = toTexture(c, true, false);
  const normalMap = toTexture(normalFromHeight(h, W, H, 1.4), false, false);
  return { map, normalMap };
}

// ------------------------------------------------------------------ stone
export function facadeStone(): Surface {
  const S = 1024; // 2 m
  const rows = 6;
  const h = new Float32Array(S * S);
  const map = pixels(S, S, (x, y, o) => {
    const rh = S / rows;
    const row = Math.floor(y / rh);
    const bw = S / 3;
    const xx = (x + (row & 1) * bw * 0.5) % S;
    const col = Math.floor(xx / bw);
    const edge = Math.min(xx % bw, bw - (xx % bw), y % rh, rh - (y % rh));
    const joint = 1 - smooth(1.5, 4.5, edge);
    const r = noise(col * 3.7 + 0.5, row * 5.1 + 0.5);
    const grain = fbm(x / 34, y / 34, 30, 30, 4);
    const speck = noise(x / 2, y / 2, 512, 512);
    const k = 0.7 + (r - 0.5) * 0.13 + (grain - 0.5) * 0.22 + (speck - 0.5) * 0.09 - joint * 0.2;
    h[y * S + x] = -joint * 1.2 + grain * 0.35 + speck * 0.12;
    o[0] = clamp01(k * 1.04);
    o[1] = clamp01(k);
    o[2] = clamp01(k * 0.93);
  });
  return { map: toTexture(map, true, true, 2), normalMap: toTexture(normalFromHeight(h, S, S, 1.5), false, true, 2) };
}

export function balconyStone(): Surface {
  const S = 1024; // 1.6 m, four slabs
  const h = new Float32Array(S * S);
  const map = pixels(S, S, (x, y, o) => {
    const half = S / 2;
    const tx = Math.floor(x / half), ty = Math.floor(y / half);
    const lx = x % half, ly = y % half;
    const edge = Math.min(lx, half - lx, ly, half - ly);
    const joint = 1 - smooth(2, 6, edge);
    // a small diamond of paler stone in a light fillet: anything darker than the slab reads as a hole at night
    const inlay = Math.abs(lx - half / 2) + Math.abs(ly - half / 2);
    const diamond = 1 - smooth(32, 35, inlay);
    const fillet = 1 - smooth(2.5, 5, Math.abs(inlay - 37));
    const veins = fbm(x / 130 + fbm(x / 80, y / 80, 13, 13, 3) * 3 + tx * 5, y / 130 + ty * 3, 8, 8, 5);
    const vein = Math.pow(1 - Math.min(1, Math.abs(veins - 0.5) * 9), 3);
    const speck = noise(x / 3, y / 3, 341, 341);
    let k = ((tx + ty) & 1 ? 0.45 : 0.56) + vein * 0.22 + (speck - 0.5) * 0.12 - joint * 0.22;
    k += (0.62 + vein * 0.14 + (speck - 0.5) * 0.14 - k) * diamond;
    k += (0.78 + (speck - 0.5) * 0.14 - k) * fillet;
    const warm = Math.max(diamond, fillet);
    h[y * S + x] = -joint + speck * 0.15;
    o[0] = clamp01(k * (0.97 + warm * 0.1));
    o[1] = clamp01(k);
    o[2] = clamp01(k * (1.04 - warm * 0.14));
  });
  return { map: toTexture(map, true, true, 1.6), normalMap: toTexture(normalFromHeight(h, S, S, 1.4), false, true, 1.6) };
}

export function snow(): Surface {
  const S = 512;
  const h = new Float32Array(S * S);
  const map = pixels(S, S, (x, y, o) => {
    const a = fbm(x / 40, y / 40, 13, 13, 4);
    const b = noise(x / 3, y / 3, 171, 171);
    h[y * S + x] = a * 2.2 + b * 0.35;
    const k = 0.9 + (a - 0.5) * 0.12 + (b - 0.5) * 0.08;
    o[0] = k * 0.985;
    o[1] = k;
    o[2] = Math.min(1, k * 1.035);
  });
  return { map: toTexture(map, true, true, 0.9), normalMap: toTexture(normalFromHeight(h, S, S, 1.3), false, true, 0.9) };
}

export function brick(): Surface {
  const S = 512; // 0.8 m
  const h = new Float32Array(S * S);
  const map = pixels(S, S, (x, y, o) => {
    const rh = 48, bw = 128;
    const row = Math.floor(y / rh);
    const xx = (x + (row & 1) * 64) % S;
    const edge = Math.min(xx % bw, bw - (xx % bw), y % rh, rh - (y % rh));
    const mortar = 1 - smooth(2, 5, edge);
    const r = noise(Math.floor(xx / bw) * 7.7 + 0.5, row * 3.3 + 0.5);
    const g = fbm(x / 18, y / 18, 28, 28, 4);
    const soot = smooth(0.35, 0.75, fbm(x / 110, y / 110, 5, 5, 4));
    let k = 0.55 + r * 0.45 + (g - 0.5) * 0.5;
    k *= 1 - soot * 0.55;
    h[y * S + x] = -mortar + g * 0.6;
    o[0] = clamp01(mortar > 0.5 ? 0.2 * (1 - soot * 0.5) : k * 0.34);
    o[1] = clamp01(mortar > 0.5 ? 0.17 * (1 - soot * 0.5) : k * 0.17);
    o[2] = clamp01(mortar > 0.5 ? 0.15 * (1 - soot * 0.5) : k * 0.11);
  });
  return { map: toTexture(map, true, true, 0.8), normalMap: toTexture(normalFromHeight(h, S, S, 2), false, true, 0.8) };
}

/** Grey noise used by the glowing log and ember shader and frosted panes. */
export function grunge(): THREE.Texture {
  const S = 256;
  return toTexture(pixels(S, S, (x, y, o) => {
    o[0] = fbm(x / 32, y / 32, 8, 8, 5);
    o[1] = fbm(x / 8 + 9, y / 8 + 3, 32, 32, 4);
    o[2] = noise(x / 2, y / 2, 128, 128);
  }), false);
}
