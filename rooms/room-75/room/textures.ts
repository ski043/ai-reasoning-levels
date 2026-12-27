/**
 * Every surface in the room is painted here, in code, onto canvases.
 * Nothing is downloaded.
 */
import * as THREE from "three";
import { mulberry32 } from "./util/random";

type Ctx = CanvasRenderingContext2D;

export function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d", { willReadFrequently: true })!];
}

/** Tileable value noise on a `period` grid. */
function valueNoise(seed: number, period: number) {
  const rand = mulberry32(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const at = (x: number, y: number) =>
    grid[(((y % period) + period) % period) * period + (((x % period) + period) % period)];
  return (x: number, y: number) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let fx = x - x0;
    let fy = y - y0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = at(x0, y0);
    const b = at(x0 + 1, y0);
    const c = at(x0, y0 + 1);
    const d = at(x0 + 1, y0 + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/** Tileable fractal noise over u, v in [0, 1). */
export function fbm(seed: number, base: number, octaves: number) {
  const layers = Array.from({ length: octaves }, (_, i) => valueNoise(seed + i * 101, base << i));
  return (u: number, v: number) => {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const f = base << i;
      sum += layers[i](u * f, v * f) * amp;
      norm += amp;
      amp *= 0.5;
    }
    return sum / norm;
  };
}

export function toTexture(c: HTMLCanvasElement, opts: { color?: boolean; repeat?: boolean } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.color === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (opts.repeat !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Turns a grey height canvas into a tangent-space normal map. */
function normalFromHeight(height: HTMLCanvasElement, strength: number) {
  const { width: w, height: h } = height;
  const src = height.getContext("2d")!.getImageData(0, 0, w, h).data;
  const [out, ctx] = canvas(w, h);
  const img = ctx.createImageData(w, h);
  const H = (x: number, y: number) => src[((((y + h) % h) * w + ((x + w) % w)) << 2)] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) << 2;
      img.data[i] = (-dx / len) * 127.5 + 127.5;
      img.data[i + 1] = (dy / len) * 127.5 + 127.5;
      img.data[i + 2] = (1 / len) * 127.5 + 127.5;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(out, { color: false });
}

/** Writes a per-pixel function into a canvas. */
function paint(
  w: number,
  h: number,
  fn: (u: number, v: number, x: number, y: number) => [number, number, number],
) {
  const [c, ctx] = canvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x / w, y / h, x, y);
      const i = (y * w + x) << 2;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const grey = (v: number): [number, number, number] => [v, v, v];

export interface Surface {
  map: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
}

/** Floor boards. One tile covers 2.4 m x 2.4 m. */
export function floorBoards(): Surface {
  const S = 1024;
  const boards = 12;
  const rand = mulberry32(7);
  const layout = Array.from({ length: boards }, () => ({
    offset: rand(),
    split: 0.35 + rand() * 0.4,
    tones: [rand(), rand(), rand()],
  }));
  const grain = fbm(11, 8, 4);
  const streak = fbm(23, 16, 3);
  const info = (u: number, v: number) => {
    const b = Math.floor(v * boards);
    const local = v * boards - b;
    const { offset, split, tones } = layout[b];
    const along = (u + offset) % 1;
    const piece = along < split ? 0 : 1;
    const end = Math.min(Math.abs(along - split), along, 1 - along);
    const gap = Math.min(local, 1 - local) * (S / boards);
    const seam = gap < 1.6 || end * S < 1.6;
    return { b, local, along, tone: tones[piece], seam };
  };
  const map = paint(S, S, (u, v) => {
    const i = info(u, v);
    if (i.seam) return [22, 13, 8];
    const g = grain(u * 1, v * 9 + i.tone * 3);
    const rings = Math.sin((i.local * 3.2 + g * 6 + i.tone * 9) * 3.1) * 0.5 + 0.5;
    const s = streak(u * 0.5, v * 14);
    const shade = 0.62 + i.tone * 0.34 + rings * 0.13 + (s - 0.5) * 0.45;
    return [112 * shade, 72 * shade, 43 * shade];
  });
  const rough = paint(S / 2, S / 2, (u, v) => {
    const i = info(u, v);
    return grey(i.seam ? 230 : 88 + grain(u * 3, v * 3) * 80);
  });
  const height = paint(S / 2, S / 2, (u, v) => {
    const i = info(u, v);
    return grey(i.seam ? 40 : 170 + grain(u, v * 9 + i.tone * 3) * 40);
  });
  return {
    map: toTexture(map),
    roughnessMap: toTexture(rough, { color: false }),
    normalMap: normalFromHeight(height, 1.6),
  };
}

/** Old tower brick. One tile covers 2 m x 2 m. */
export function brickWork(): Surface {
  const S = 1024;
  const rows = 24;
  const cols = 8;
  const rand = mulberry32(3);
  const tones = Array.from({ length: rows * cols }, () => ({ t: rand(), h: rand() }));
  const n = fbm(5, 16, 4);
  const info = (u: number, v: number) => {
    const wobble = (n(u * 2, v * 2) - 0.5) * 0.012;
    const row = Math.floor((v + wobble * 0.3) * rows) % rows;
    const shift = row % 2 ? 0.5 / cols : 0;
    const uu = (u + shift + wobble) % 1;
    const col = Math.floor(uu * cols) % cols;
    const lx = (uu * cols - col) * (S / cols);
    const ly = ((v + wobble * 0.3) * rows - Math.floor((v + wobble * 0.3) * rows)) * (S / rows);
    const edge = Math.min(lx, S / cols - lx, ly, S / rows - ly);
    return { tone: tones[(row * cols + col + rows * cols) % (rows * cols)], edge };
  };
  const map = paint(S, S, (u, v) => {
    const i = info(u, v);
    const speck = n(u * 8, v * 8);
    if (i.edge < 3.4) {
      const m = 96 + speck * 50;
      return [m, m * 0.9, m * 0.8];
    }
    const soot = 0.75 + n(u, v) * 0.5;
    const base = i.tone.t < 0.12 ? [62, 44, 40] : i.tone.t < 0.3 ? [150, 84, 56] : [118, 58, 40];
    const k = (0.82 + i.tone.h * 0.3 + (speck - 0.5) * 0.45) * soot;
    return [base[0] * k, base[1] * k, base[2] * k];
  });
  const height = paint(S / 2, S / 2, (u, v) => {
    const i = info(u, v);
    const speck = n(u * 8, v * 8);
    return grey(i.edge < 3.4 ? 60 + speck * 40 : Math.min(255, 150 + i.edge * 3 + speck * 70));
  });
  return { map: toTexture(map), normalMap: normalFromHeight(height, 3) };
}

/** Deep teal wallpaper with a gilt clock-and-star damask. Tile = 1 m. */
export function wallpaper(): Surface {
  const S = 512;
  const [c, ctx] = canvas(S, S);
  const [r, rtx] = canvas(S, S);
  const paper = fbm(41, 32, 3);
  const base = paint(S, S, (u, v) => {
    const k = 0.86 + paper(u, v) * 0.28 + Math.sin(u * S * 0.9) * 0.025;
    return [19 * k, 47 * k, 55 * k];
  });
  ctx.drawImage(base, 0, 0);
  rtx.fillStyle = "rgb(215,215,215)";
  rtx.fillRect(0, 0, S, S);

  const motif = (g: Ctx, x: number, y: number, s: number, ink: string) => {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.strokeStyle = ink;
    g.fillStyle = ink;
    g.lineWidth = 2.2;
    g.beginPath();
    g.arc(0, 0, 34, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 1;
    g.beginPath();
    g.arc(0, 0, 41, 0, Math.PI * 2);
    g.stroke();
    for (let k = 0; k < 12; k++) {
      g.save();
      g.rotate((k / 12) * Math.PI * 2);
      g.fillRect(-1, -32, 2, k % 3 ? 5 : 10);
      // petals around the dial
      g.beginPath();
      g.moveTo(0, -46);
      g.quadraticCurveTo(7, -56, 0, -70);
      g.quadraticCurveTo(-7, -56, 0, -46);
      if (k % 2) g.stroke();
      else g.fill();
      g.restore();
    }
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, -20);
    g.lineTo(0, 0);
    g.lineTo(-9, -15);
    g.stroke();
    g.restore();
  };
  const gold = "rgba(196,160,92,0.5)";
  const shiny = "rgb(95,95,95)";
  for (const [x, y] of [
    [256, 256],
    [0, 0],
    [S, 0],
    [0, S],
    [S, S],
  ]) {
    motif(ctx, x, y, 1.15, gold);
    motif(rtx, x, y, 1.15, shiny);
  }
  for (const [x, y] of [
    [256, 0],
    [0, 256],
    [S, 256],
    [256, S],
  ]) {
    for (const [g, ink] of [
      [ctx, gold],
      [rtx, shiny],
    ] as const) {
      g.fillStyle = ink;
      g.save();
      g.translate(x, y);
      g.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const rad = k % 2 ? 6 : 22;
        g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      g.fill();
      g.restore();
    }
  }
  return { map: toTexture(c), roughnessMap: toTexture(r, { color: false }) };
}

/** Straight-grained timber in any colour. */
export function timber(rgb: [number, number, number], seed: number, planks = 0): Surface {
  const S = 512;
  const g = fbm(seed, 6, 4);
  const fine = fbm(seed + 9, 48, 2);
  const rand = mulberry32(seed);
  const tones = Array.from({ length: planks || 1 }, () => 0.82 + rand() * 0.32);
  const value = (u: number, v: number) => {
    const p = planks ? Math.floor(u * planks) : 0;
    const local = planks ? u * planks - p : 1;
    const seam = planks ? Math.min(local, 1 - local) * (S / planks) < 1.4 : false;
    const warp = g(u, v) * 7;
    const ring = Math.sin(u * 60 + warp * 3 + p * 4) * 0.5 + 0.5;
    const k = seam
      ? 0.25
      : tones[p] * (0.8 + Math.pow(ring, 3) * 0.28 + (fine(u * 2, v * 0.25) - 0.5) * 0.5);
    return k;
  };
  const map = paint(S, S, (u, v) => {
    const k = value(u, v);
    return [rgb[0] * k, rgb[1] * k, rgb[2] * k];
  });
  const height = paint(256, 256, (u, v) => grey(Math.min(255, value(u, v) * 190)));
  return { map: toTexture(map), normalMap: normalFromHeight(height, 0.9) };
}

/** Creased leather. */
export function leather(rgb: [number, number, number]): Surface {
  const S = 512;
  const creases = fbm(61, 24, 3);
  const patina = fbm(67, 4, 3);
  const h = (u: number, v: number) => {
    const c = Math.abs(creases(u, v) - 0.5) * 2;
    return Math.pow(c, 0.45);
  };
  const map = paint(S, S, (u, v) => {
    const k = 0.66 + patina(u, v) * 0.6 + (h(u, v) - 0.6) * 0.22;
    return [rgb[0] * k, rgb[1] * k, rgb[2] * k];
  });
  const height = paint(S, S, (u, v) => grey(h(u, v) * 255));
  return { map: toTexture(map), normalMap: normalFromHeight(height, 1.4) };
}

/** Woven cloth, mostly for its normal map. */
export function weave(): THREE.Texture {
  const S = 256;
  const n = fbm(71, 32, 2);
  const height = paint(S, S, (u, v, x, y) => {
    const w = (Math.sin(x * 1.2) * 0.5 + 0.5) * (Math.sin(y * 1.2) * 0.5 + 0.5);
    return grey(90 + w * 90 + n(u, v) * 70);
  });
  return normalFromHeight(height, 1.2);
}

/** Cut limestone. Tile = 2 m. */
export function stone(): Surface {
  const S = 512;
  const n = fbm(81, 8, 5);
  const rand = mulberry32(82);
  const tones = Array.from({ length: 64 }, () => 0.84 + rand() * 0.28);
  const info = (u: number, v: number) => {
    const rows = 5;
    const row = Math.floor(v * rows);
    const uu = (u + (row % 2) * 0.17) % 1;
    const col = Math.floor(uu * 3);
    const lx = (uu * 3 - col) * (S / 3);
    const ly = (v * rows - row) * (S / rows);
    return {
      edge: Math.min(lx, S / 3 - lx, ly, S / rows - ly),
      tone: tones[(row * 3 + col) % 64],
    };
  };
  const map = paint(S, S, (u, v) => {
    const i = info(u, v);
    const m = n(u * 2, v * 2);
    const k = (i.edge < 2.5 ? 0.55 : i.tone) * (0.7 + m * 0.6);
    return [128 * k, 119 * k, 106 * k];
  });
  const height = paint(256, 256, (u, v) => {
    const i = info(u, v);
    return grey(i.edge < 2.5 ? 30 : Math.min(255, 120 + i.edge * 4 + n(u * 4, v * 4) * 90));
  });
  return { map: toTexture(map), normalMap: normalFromHeight(height, 2.2) };
}

/** Soft, lumpy snow. */
export function snow(): Surface {
  const S = 512;
  const n = fbm(91, 6, 5);
  const map = paint(S, S, (u, v) => {
    const k = 0.9 + n(u * 2, v * 2) * 0.16;
    return [218 * k, 226 * k, 240 * k];
  });
  const height = paint(S, S, (u, v) => grey(n(u, v) * 255));
  return { map: toTexture(map), normalMap: normalFromHeight(height, 3) };
}

/** The round carpet: a clock face woven in wool. */
export function clockRug(): THREE.Texture {
  const S = 1024;
  const [c, ctx] = canvas(S, S);
  const mid = S / 2;
  const disc = (r: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(mid, mid, r, 0, Math.PI * 2);
    ctx.fill();
  };
  disc(511, "#2a0d14");
  disc(492, "#b8924f");
  disc(478, "#511522");
  disc(420, "#c9a45e");
  disc(410, "#10233a");
  disc(300, "#b8924f");
  disc(292, "#e2d2ab");
  disc(276, "#12283f");

  ctx.save();
  ctx.translate(mid, mid);
  // scalloped border
  for (let k = 0; k < 48; k++) {
    ctx.save();
    ctx.rotate((k / 48) * Math.PI * 2);
    ctx.fillStyle = k % 2 ? "#c9a45e" : "#e2d2ab";
    ctx.beginPath();
    ctx.moveTo(0, -472);
    ctx.quadraticCurveTo(22, -450, 0, -428);
    ctx.quadraticCurveTo(-22, -450, 0, -472);
    ctx.fill();
    ctx.restore();
  }
  const numerals = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
  ctx.fillStyle = "#e2d2ab";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "600 62px Didot, 'Bodoni 72', Georgia, serif";
  numerals.forEach((n, k) => {
    ctx.save();
    ctx.rotate((k / 12) * Math.PI * 2);
    ctx.fillText(n, 0, -355);
    ctx.restore();
  });
  // sunburst
  for (let k = 0; k < 24; k++) {
    ctx.save();
    ctx.rotate((k / 24) * Math.PI * 2);
    ctx.fillStyle = k % 2 ? "#b8924f" : "#7d2233";
    ctx.beginPath();
    ctx.moveTo(-13, -60);
    ctx.lineTo(0, k % 2 ? -200 : -265);
    ctx.lineTo(13, -60);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  disc(74, "#b8924f");
  disc(58, "#511522");
  disc(22, "#e2d2ab");

  // wool: speckle and pile
  const n = fbm(97, 128, 2);
  const img = ctx.getImageData(0, 0, S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) << 2;
      const k = 0.72 + n(x / S, y / S) * 0.56;
      img.data[i] *= k;
      img.data[i + 1] *= k;
      img.data[i + 2] *= k;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = toTexture(c, { repeat: false });
  return t;
}

/** A soft dark disc used as a contact shadow under furniture. */
export function contactShadow(): THREE.Texture {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, "rgba(0,0,0,0.85)");
  g.addColorStop(0.45, "rgba(0,0,0,0.55)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return toTexture(c, { repeat: false });
}

/** A round, soft glow for sprites. */
export function glow(inner = "rgba(255,255,255,1)", mid = "rgba(255,255,255,0.28)"): THREE.Texture {
  const S = 128;
  const [c, ctx] = canvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.2, mid);
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return toTexture(c, { repeat: false });
}

/** An engraved brass plaque. */
export function plaque(lines: string[], w = 512, h = 192): THREE.Texture {
  const [c, ctx] = canvas(w, h);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#8d6c32");
  g.addColorStop(0.4, "#e0c27a");
  g.addColorStop(0.6, "#b8944c");
  g.addColorStop(1, "#7a5a28");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#4a3412";
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, w - 48, h - 48);
  ctx.fillStyle = "#2b1c05";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const size = Math.min((h - 60) / lines.length, 74);
  lines.forEach((line, i) => {
    let px = size * (i === 0 ? 1 : 0.68);
    ctx.font = `600 ${px}px Copperplate, Didot, Georgia, serif`;
    const wide = ctx.measureText(line).width;
    if (wide > w - 80) {
      px *= (w - 80) / wide;
      ctx.font = `600 ${px}px Copperplate, Didot, Georgia, serif`;
    }
    ctx.fillText(line, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 0.95);
  });
  return toTexture(c, { repeat: false });
}

/** A sepia photograph of two people dancing: the clockmaker and Elsa. */
export function photograph(): THREE.Texture {
  const W = 384;
  const H = 512;
  const [c, ctx] = canvas(W, H);
  const bg = ctx.createRadialGradient(W / 2, H * 0.4, 20, W / 2, H / 2, H * 0.7);
  bg.addColorStop(0, "#e8d5ae");
  bg.addColorStop(1, "#6b5234");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // the great clock behind them
  ctx.strokeStyle = "rgba(70,48,28,0.55)";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(W / 2, 185, 140, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(W / 2 + Math.cos(a) * 112, 185 + Math.sin(a) * 112);
    ctx.lineTo(W / 2 + Math.cos(a) * 136, 185 + Math.sin(a) * 136);
    ctx.stroke();
  }
  ctx.fillStyle = "#2e1f12";
  // him
  ctx.beginPath();
  ctx.ellipse(160, 208, 21, 27, 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(135, 238);
  ctx.quadraticCurveTo(170, 228, 196, 250);
  ctx.lineTo(188, 340);
  ctx.lineTo(178, 452);
  ctx.lineTo(160, 452);
  ctx.lineTo(160, 356);
  ctx.lineTo(146, 450);
  ctx.lineTo(126, 448);
  ctx.lineTo(132, 330);
  ctx.closePath();
  ctx.fill();
  // her
  ctx.beginPath();
  ctx.ellipse(222, 222, 18, 24, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(238, 214, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(206, 248);
  ctx.quadraticCurveTo(232, 244, 238, 262);
  ctx.lineTo(226, 312);
  ctx.bezierCurveTo(260, 360, 292, 420, 318, 442);
  ctx.bezierCurveTo(270, 466, 210, 460, 172, 440);
  ctx.bezierCurveTo(196, 400, 206, 350, 208, 312);
  ctx.closePath();
  ctx.fill();
  // arms
  ctx.strokeStyle = "#2e1f12";
  ctx.lineWidth = 12;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(142, 252);
  ctx.lineTo(104, 236);
  ctx.lineTo(112, 188);
  ctx.lineTo(214, 260);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(190, 262);
  ctx.quadraticCurveTo(214, 300, 232, 288);
  ctx.stroke();
  // caption
  ctx.fillStyle = "#3a2815";
  ctx.font = "italic 26px 'Snell Roundhand', 'Apple Chancery', cursive";
  ctx.textAlign = "center";
  ctx.fillText("Anton & Elsa, five to twelve", W / 2, 494);
  // foxing
  const rand = mulberry32(5);
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? "90,60,30" : "255,240,210"},${rand() * 0.18})`;
    ctx.fillRect(rand() * W, rand() * H, 1 + rand() * 2.5, 1 + rand() * 2.5);
  }
  return toTexture(c, { repeat: false });
}
