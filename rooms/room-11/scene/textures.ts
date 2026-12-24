// Every picture and surface in the room is painted here, on canvases.
import * as THREE from "three";

export const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';

let seed = 1812;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const between = (a: number, b: number) => a + rnd() * (b - a);

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

export function toTexture(c: HTMLCanvasElement, { repeat = 0, srgb = true, flipY = false } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.flipY = flipY;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  return t;
}

/** Tileable value noise summed over a few octaves, 0..1. */
function noiseField(size: number, cells: number, octaves = 4): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    const grid = new Float32Array(n * n).map(() => rnd());
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * n;
      const y0 = Math.floor(gy) % n;
      const y1 = (y0 + 1) % n;
      let ty = gy - Math.floor(gy);
      ty = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * n;
        const x0 = Math.floor(gx) % n;
        const x1 = (x0 + 1) % n;
        let tx = gx - Math.floor(gx);
        tx = tx * tx * (3 - 2 * tx);
        const a = grid[y0 * n + x0] + (grid[y0 * n + x1] - grid[y0 * n + x0]) * tx;
        const b = grid[y1 * n + x0] + (grid[y1 * n + x1] - grid[y1 * n + x0]) * tx;
        out[y * size + x] += (a + (b - a) * ty) * amp;
      }
    }
    total += amp;
    amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

type RGB = [number, number, number];

function paint(size: number, fn: (x: number, y: number, i: number) => RGB): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const [r, gr, b] = fn(x, y, i);
      img.data.set([r, gr, b, 255], i * 4);
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Wood grain running along v. */
function wood(size: number, dark: RGB, light: RGB, planks = 0): HTMLCanvasElement {
  const warp = noiseField(size, 4, 4);
  const fine = noiseField(size, 64, 2);
  const tones = Array.from({ length: planks || 1 }, () => between(0.78, 1.16));
  const offsets = Array.from({ length: planks || 1 }, () => rnd());
  return paint(size, (x, y, i) => {
    const p = planks ? Math.floor((x / size) * planks) : 0;
    const u = x / size + offsets[p] + (warp[i] - 0.5) * 0.045;
    const ring = Math.abs(Math.sin(u * Math.PI * 38 + Math.sin((y / size) * Math.PI * 4 + p) * 1.3));
    let k = Math.pow(ring, 0.35) * 0.34 + warp[(i + size * 37) % warp.length] * 0.8;
    k += (fine[(((y * 0.12) | 0) * size + x) % fine.length] - 0.5) * 0.7;
    let c = shade(mix(dark, light, Math.min(1, Math.max(0, k - 0.1))), tones[p]);
    if (planks) {
      const edge = ((x / size) * planks) % 1;
      const joint = (y / size + offsets[p]) % 1;
      if (edge < 0.025 || joint < 0.004) c = shade(c, 0.35);
      else if (edge < 0.05) c = shade(c, 1.18);
    }
    return c;
  });
}

function mottled(size: number, base: RGB, amount: number, cells = 6): HTMLCanvasElement {
  const big = noiseField(size, cells, 5);
  const fine = noiseField(size, 128, 1);
  return paint(size, (_x, _y, i) => shade(base, 1 + (big[i] - 0.5) * amount + (fine[i] - 0.5) * amount * 0.6));
}

/** Teal paint with a faint gilded scallop stencil. */
function wallpaper(): HTMLCanvasElement {
  const c = mottled(512, [38, 96, 96], 0.3);
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(214,176,100,0.22)";
  const w = 128;
  const h = 64;
  for (let row = -1; row <= 8; row++) {
    for (let col = -1; col <= 4; col++) {
      const x = col * w + (row % 2 ? w / 2 : 0);
      const y = row * h + h;
      for (const [r, lw] of [[62, 2.4], [46, 1.2], [30, 1.2], [14, 2]]) {
        g.lineWidth = lw;
        g.beginPath();
        g.arc(x, y, r, Math.PI, Math.PI * 2);
        g.stroke();
      }
    }
  }
  return c;
}

function fabric(size: number, base: RGB, amount: number): HTMLCanvasElement {
  const big = noiseField(size, 8, 4);
  const fine = noiseField(size, 256, 1);
  return paint(size, (x, y, i) => {
    const weave = ((x % 3 === 0 ? 1 : 0) + (y % 3 === 0 ? 1 : 0)) * 0.035;
    return shade(base, 0.96 + weave + (big[i] - 0.5) * amount + (fine[i] - 0.5) * 0.22);
  });
}

function blanket(): HTMLCanvasElement {
  const c = fabric(512, [134, 52, 44], 0.25);
  const g = c.getContext("2d")!;
  for (const [y, h, col] of [[40, 26, "#c99a55"], [76, 8, "#c99a55"], [420, 8, "#c99a55"], [446, 26, "#c99a55"]] as const) {
    g.fillStyle = col;
    g.globalAlpha = 0.6;
    g.fillRect(0, y, 512, h);
  }
  return c;
}

/** An arm that curls: used on the rug, the portrait and the register. */
export function tentacle(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
  width: number,
  curl: number,
) {
  const steps = 60;
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  let a = angle;
  let px = x;
  let py = y;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const w = width * Math.pow(1 - t, 0.85) + width * 0.03;
    left.push([px + Math.cos(a + Math.PI / 2) * w, py + Math.sin(a + Math.PI / 2) * w]);
    right.push([px + Math.cos(a - Math.PI / 2) * w, py + Math.sin(a - Math.PI / 2) * w]);
    a += (curl * Math.pow(t, 2.2) * 3.2) / steps;
    px += (Math.cos(a) * length) / steps;
    py += (Math.sin(a) * length) / steps;
  }
  g.beginPath();
  g.moveTo(...left[0]);
  for (const p of left) g.lineTo(...p);
  for (const p of right.reverse()) g.lineTo(...p);
  g.closePath();
  g.fill();
}

function rug(): HTMLCanvasElement {
  const [c, g] = canvas(1024, 1024);
  const m = 512;
  const disc = (r: number, fill: string) => {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(m, m, r, 0, Math.PI * 2);
    g.fill();
  };
  disc(512, "#c7a263");
  disc(500, "#3b1018");
  disc(468, "#14393f");
  disc(456, "#6b1f27");
  g.strokeStyle = "#c7a263";
  g.lineWidth = 3;
  // a ring of waves
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    g.save();
    g.translate(m + Math.cos(a) * 418, m + Math.sin(a) * 418);
    g.rotate(a + Math.PI / 2);
    for (const r of [30, 20, 10]) {
      g.beginPath();
      g.arc(0, 10, r, Math.PI, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  }
  disc(376, "#c7a263");
  disc(370, "#102f36");
  // the Porter, woven into the middle
  g.fillStyle = "#c7a263";
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    tentacle(g, m + Math.cos(a) * 50, m + Math.sin(a) * 50, a - 0.35, 340, 36, i % 2 ? 2.3 : -1.5);
  }
  disc(98, "#c7a263");
  disc(84, "#6b1f27");
  g.fillStyle = "#e9d3a0";
  for (const s of [-1, 1]) {
    g.beginPath();
    g.ellipse(m + s * 34, m, 24, 18, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "#171014";
  for (const s of [-1, 1]) g.fillRect(m + s * 34 - 14, m - 4, 28, 8);
  // wool
  const fine = noiseField(1024, 256, 2);
  const img = g.getImageData(0, 0, 1024, 1024);
  for (let i = 0; i < fine.length; i++) {
    const k = 0.62 + fine[i] * 0.76;
    img.data[i * 4] *= k;
    img.data[i * 4 + 1] *= k;
    img.data[i * 4 + 2] *= k;
  }
  g.putImageData(img, 0, 0);
  return c;
}

function parchment(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const [c, g] = canvas(w, h);
  g.fillStyle = "#e4d3aa";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = between(8, 70);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(122,90,40,${between(0.02, 0.07)})`);
    grad.addColorStop(1, "rgba(122,90,40,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return [c, g];
}

function chart(): HTMLCanvasElement {
  const [c, g] = parchment(900, 620);
  g.strokeStyle = "rgba(48,70,80,0.55)";
  g.lineWidth = 1.2;
  for (const [cx, cy, n] of [[240, 200, 11], [650, 420, 13], [720, 90, 6]]) {
    for (let k = 1; k <= n; k++) {
      g.beginPath();
      for (let i = 0; i <= 90; i++) {
        const a = (i / 90) * Math.PI * 2;
        const r = k * 19 * (1 + 0.18 * Math.sin(a * 3 + k * 0.4 + cx) + 0.08 * Math.sin(a * 7 - k));
        const x = cx + Math.cos(a) * r * 1.3;
        const y = cy + Math.sin(a) * r;
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
  }
  g.fillStyle = "#3a2a18";
  g.font = `italic 15px ${SERIF}`;
  for (let i = 0; i < 60; i++) g.fillText(String(Math.round(between(2900, 5200))), between(30, 860), between(100, 590));
  g.translate(790, 500);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = i % 4 === 0 ? 78 : i % 2 === 0 ? 52 : 30;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a - 0.18) * 16, Math.sin(a - 0.18) * 16);
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    g.fillStyle = i % 2 ? "#8a5a30" : "#2e3f48";
    g.fill();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = "#8c1f1f";
  g.font = `bold 34px ${SERIF}`;
  g.fillText("✕", 420, 330);
  g.font = `italic 24px ${SERIF}`;
  g.fillText("you are here", 452, 326);
  g.fillStyle = "#e4d3aa";
  g.fillRect(34, 28, 420, 62);
  g.strokeStyle = "#3a2a18";
  g.strokeRect(34, 28, 420, 62);
  g.fillStyle = "#3a2a18";
  g.font = `28px ${SERIF}`;
  g.fillText("THE PORTER'S TRENCH", 66, 68);
  return c;
}

/** "Employee of the Century." */
function portrait(): HTMLCanvasElement {
  const [c, g] = canvas(660, 840);
  const bg = g.createRadialGradient(330, 330, 40, 330, 420, 520);
  bg.addColorStop(0, "#4e6a63");
  bg.addColorStop(1, "#10191a");
  g.fillStyle = bg;
  g.fillRect(0, 0, 660, 840);
  g.fillStyle = "#8d3a33";
  for (const [dx, a, len, curl] of [[-120, 2.4, 330, 2.0], [-70, 1.95, 360, -1.4], [-20, 1.7, 300, 2.2], [40, 1.35, 330, -2.0], [90, 1.05, 370, 1.5], [130, 0.65, 300, -2.4]]) {
    tentacle(g, 330 + dx, 500, a, len, 42, curl);
  }
  const head = g.createRadialGradient(270, 290, 30, 330, 380, 250);
  head.addColorStop(0, "#d27158");
  head.addColorStop(1, "#6d2529");
  g.fillStyle = head;
  g.beginPath();
  g.ellipse(330, 380, 178, 210, 0, 0, Math.PI * 2);
  g.fill();
  for (let i = 0; i < 160; i++) {
    g.fillStyle = `rgba(60,10,20,${between(0.1, 0.4)})`;
    g.beginPath();
    g.arc(between(180, 480), between(220, 560), between(2, 7), 0, Math.PI * 2);
    g.fill();
  }
  for (const s of [-1, 1]) {
    g.fillStyle = "#e8c25a";
    g.beginPath();
    g.ellipse(330 + s * 80, 440, 50, 40, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#140c10";
    g.beginPath();
    g.roundRect(330 + s * 80 - 31, 432, 62, 17, 8);
    g.fill();
    g.fillStyle = "#fff";
    g.beginPath();
    g.arc(330 + s * 80 - 16, 425, 7, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#4d1620";
    g.lineWidth = 9;
    g.beginPath();
    g.ellipse(330 + s * 80, 440, 55, 45, 0, Math.PI, Math.PI * 2);
    g.stroke();
  }
  // the cap
  g.fillStyle = "#7c1420";
  g.beginPath();
  g.moveTo(228, 232);
  g.lineTo(206, 140);
  g.quadraticCurveTo(330, 92, 454, 140);
  g.lineTo(432, 232);
  g.quadraticCurveTo(330, 206, 228, 232);
  g.fill();
  g.strokeStyle = "#dfb45c";
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(229, 228);
  g.quadraticCurveTo(330, 202, 431, 228);
  g.stroke();
  g.fillStyle = "#171214";
  g.beginPath();
  g.moveTo(226, 232);
  g.quadraticCurveTo(330, 208, 434, 232);
  g.quadraticCurveTo(330, 272, 226, 232);
  g.fill();
  g.fillStyle = "#dfb45c";
  g.font = `bold 40px ${SERIF}`;
  g.textAlign = "center";
  g.fillText("XI", 330, 178);
  g.fillStyle = "#c9a45c";
  g.fillRect(150, 752, 360, 62);
  g.fillStyle = "#2b1d0e";
  g.font = `bold 23px ${SERIF}`;
  g.fillText("OTTOLINE", 330, 778);
  g.font = `italic 19px ${SERIF}`;
  g.fillText("Employee of the Century", 330, 803);
  return c;
}

function angler(): HTMLCanvasElement {
  const [c, g] = parchment(600, 460);
  g.strokeStyle = "#2c2016";
  g.fillStyle = "#2c2016";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(120, 250);
  g.bezierCurveTo(130, 110, 340, 100, 430, 210);
  g.lineTo(520, 160);
  g.quadraticCurveTo(490, 235, 525, 310);
  g.lineTo(430, 260);
  g.bezierCurveTo(350, 370, 200, 370, 150, 300);
  g.lineTo(245, 270);
  g.closePath();
  g.stroke();
  for (let i = 0; i < 9; i++) {
    g.beginPath();
    g.moveTo(130 + i * 13, 251 + i * 2.2);
    g.lineTo(136 + i * 13, 276 + i * 2);
    g.lineTo(142 + i * 13, 254 + i * 2.2);
    g.fill();
    g.beginPath();
    g.moveTo(154 + i * 11, 298 - i * 3);
    g.lineTo(158 + i * 11, 274 - i * 3);
    g.lineTo(164 + i * 11, 295 - i * 3);
    g.fill();
  }
  g.beginPath();
  g.arc(235, 195, 14, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(233, 195, 6, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(230, 137);
  g.bezierCurveTo(200, 40, 110, 70, 100, 135);
  g.stroke();
  const glow = g.createRadialGradient(100, 145, 0, 100, 145, 44);
  glow.addColorStop(0, "rgba(255,215,90,1)");
  glow.addColorStop(1, "rgba(255,215,90,0)");
  g.fillStyle = glow;
  g.fillRect(56, 100, 90, 90);
  g.fillStyle = "#2c2016";
  for (let i = 0; i < 260; i++) g.fillRect(between(250, 410), between(180, 320), 1.5, between(3, 9));
  g.font = `italic 26px ${SERIF}`;
  g.textAlign = "center";
  g.fillText("Fig. 7 — a neighbour", 300, 420);
  return c;
}

function moon(): HTMLCanvasElement {
  const [c, g] = canvas(460, 600);
  const sky = g.createLinearGradient(0, 0, 0, 400);
  sky.addColorStop(0, "#0d1638");
  sky.addColorStop(1, "#4b5f8c");
  g.fillStyle = sky;
  g.fillRect(0, 0, 460, 600);
  g.fillStyle = "#fff";
  for (let i = 0; i < 90; i++) g.fillRect(rnd() * 460, rnd() * 300, 1.6, 1.6);
  g.fillStyle = "#f4ecd0";
  g.beginPath();
  g.arc(290, 150, 56, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#14283f";
  g.fillRect(0, 370, 460, 230);
  g.fillStyle = "#e9e0bc";
  for (let i = 0; i < 70; i++) {
    const y = 376 + Math.pow(rnd(), 1.4) * 180;
    const spread = 20 + (y - 370) * 0.5;
    g.globalAlpha = between(0.3, 0.9);
    g.fillRect(290 + between(-spread, spread), y, between(8, 36), 2.4);
  }
  g.globalAlpha = 1;
  g.font = `italic 22px ${SERIF}`;
  g.textAlign = "center";
  g.fillText("Upstairs, a clear night", 230, 576);
  return c;
}

function dialFace(kind: "gauge" | "clock"): HTMLCanvasElement {
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#e9dfc2";
  g.fillRect(0, 0, 512, 512);
  g.translate(256, 256);
  g.strokeStyle = g.fillStyle = "#231a10";
  g.textAlign = "center";
  g.textBaseline = "middle";
  if (kind === "clock") {
    for (let i = 0; i < 60; i++) {
      g.save();
      g.rotate((i / 60) * Math.PI * 2);
      g.fillRect(-(i % 5 ? 1 : 4), -232, i % 5 ? 2 : 8, i % 5 ? 14 : 30);
      g.restore();
    }
    g.font = `46px ${SERIF}`;
    const romans = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
    romans.forEach((r, i) => {
      const a = (i / 12) * Math.PI * 2;
      g.fillText(r, Math.sin(a) * 168, -Math.cos(a) * 168);
    });
    g.font = `italic 24px ${SERIF}`;
    g.fillText("surface time", 0, 80);
  } else {
    for (let i = 0; i <= 60; i++) {
      g.save();
      g.rotate(-Math.PI * 0.75 + (i / 60) * Math.PI * 1.5);
      g.fillRect(-(i % 10 ? 1 : 3), -230, i % 10 ? 2 : 6, i % 10 ? 18 : 34);
      g.restore();
    }
    g.font = `34px ${SERIF}`;
    for (let i = 0; i <= 6; i++) {
      const a = -Math.PI * 0.75 + (i / 6) * Math.PI * 1.5;
      g.fillText(String(i), Math.sin(a) * 162, -Math.cos(a) * 162);
    }
    g.font = `bold 34px ${SERIF}`;
    g.fillText("DEPTH", 0, -58);
    g.font = `24px ${SERIF}`;
    g.fillText("km below", 0, 92);
    g.fillStyle = "#9c2222";
    g.font = `bold 40px ${SERIF}`;
    g.fillText("3812 m", 0, 148);
  }
  return c;
}

export function brassPlate(lines: { text: string; size: number; bold?: boolean; italic?: boolean }[], w = 512, h = 200): HTMLCanvasElement {
  const [c, g] = canvas(w, h);
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#d9b566");
  grad.addColorStop(0.5, "#f0d491");
  grad.addColorStop(1, "#b98f45");
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "#3a2a12";
  g.lineWidth = 4;
  g.strokeRect(12, 12, w - 24, h - 24);
  g.fillStyle = "#2a1c08";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const total = lines.reduce((s, l) => s + l.size * 1.2, 0);
  let y = (h - total) / 2;
  for (const line of lines) {
    g.font = `${line.italic ? "italic " : ""}${line.bold ? "bold " : ""}${line.size}px ${SERIF}`;
    g.fillText(line.text, w / 2, y + line.size * 0.62, w - 40);
    y += line.size * 1.2;
  }
  return c;
}

export function welcomeCard(): HTMLCanvasElement {
  const [c, g] = parchment(400, 270);
  g.fillStyle = "#2b1d0e";
  g.textAlign = "center";
  g.font = `bold 40px ${SERIF}`;
  g.fillText("Welcome", 200, 70);
  g.font = `italic 24px ${SERIF}`;
  ["Should you need anything", "in the night,", "ring for the Porter."].forEach((t, i) => g.fillText(t, 200, 128 + i * 34));
  g.fillStyle = "#8c1f1f";
  g.font = `18px ${SERIF}`;
  g.fillText("(please read me)", 200, 244);
  return c;
}

export function roomTextures() {
  seed = 1812;
  const tex = (c: HTMLCanvasElement, repeat: number) => toTexture(c, { repeat });
  return {
    floor: tex(wood(1024, [52, 28, 15], [118, 70, 38], 10), 0.6),
    walnut: tex(wood(512, [50, 27, 15], [112, 66, 37]), 1),
    walnut_dark: tex(wood(512, [32, 17, 10], [72, 41, 24]), 1.3),
    wall: tex(wallpaper(), 1.4),
    ceiling: tex(mottled(512, [33, 52, 76], 0.45), 0.4),
    velvet_red: tex(fabric(512, [128, 30, 44], 0.45), 2),
    velvet_teal: tex(fabric(512, [24, 92, 98], 0.4), 2),
    linen: tex(fabric(512, [214, 204, 180], 0.12), 3),
    blanket: tex(blanket(), 1.2),
    rug: toTexture(rug()),
    leather: tex(mottled(256, [96, 52, 30], 0.7, 16), 2),
    books: tex(mottled(256, [235, 225, 210], 0.55, 8), 4),
    paper: tex(mottled(256, [226, 214, 180], 0.2), 1),
    art_chart: toTexture(chart()),
    art_porter: toTexture(portrait()),
    art_fish: toTexture(angler()),
    art_moon: toTexture(moon()),
    gauge: toTexture(dialFace("gauge")),
    clockface: toTexture(dialFace("clock")),
    placard_bell: toTexture(brassPlate([{ text: "NIGHT PORTER", size: 52, bold: true }, { text: "ring once", size: 40, italic: true }], 512, 226)),
    placard_lamps: toTexture(brassPlate([{ text: "LAMPS", size: 84, bold: true }], 384, 128)),
    scratches: toTexture(mottled(256, [128, 128, 128], 1.4, 12), { repeat: 3, srgb: false }),
  };
}

/** A soft round sprite used for glows and particles. */
export function glowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.55)");
  grad.addColorStop(0.6, "rgba(255,255,255,0.12)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return toTexture(c);
}
