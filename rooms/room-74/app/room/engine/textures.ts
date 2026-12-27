/** Every picture and surface in the room, painted in code. */
import * as THREE from "three";
import { seeded, tileNoise } from "./noise";

type Ctx = CanvasRenderingContext2D;

export const SCRIPT_FONT = '"Snell Roundhand", "Savoye LET", "Apple Chancery", "Segoe Script", cursive';
export const SERIF_FONT = '"Didot", "Bodoni 72", "Playfair Display", "Iowan Old Style", Georgia, serif';

export function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return [el, el.getContext("2d")!];
}

export function texture(el: HTMLCanvasElement, opts: { srgb?: boolean; tile?: number; flipY?: boolean } = {}) {
  const t = new THREE.CanvasTexture(el);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.tile) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / opts.tile, 1 / opts.tile);
  }
  // glTF meshes expect the image's first row at v = 0
  t.flipY = opts.flipY ?? false;
  return t;
}

/** Fill a canvas pixel by pixel; `fn` returns [r, g, b] 0..255. */
function pixels(w: number, h: number, fn: (x: number, y: number) => [number, number, number]) {
  const [el, ctx] = canvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x, y);
      const i = (y * w + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return [el, ctx] as const;
}

/** A tangent-space normal map from a greyscale height canvas. */
export function normalFrom(el: HTMLCanvasElement, strength: number, tile?: number) {
  const { width: w, height: h } = el;
  const src = el.getContext("2d")!.getImageData(0, 0, w, h).data;
  const height = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  const [out] = pixels(w, h, (x, y) => {
    const dx = (height(x + 1, y) - height(x - 1, y)) * strength;
    const dy = (height(x, y + 1) - height(x, y - 1)) * strength;
    const n = Math.hypot(dx, dy, 1);
    return [((-dx / n) * 0.5 + 0.5) * 255, ((-dy / n) * 0.5 + 0.5) * 255, ((1 / n) * 0.5 + 0.5) * 255];
  });
  return texture(out, { srgb: false, tile });
}

/** Draw something once and again wrapped, so tiles have no seams. */
function wrapped(size: number, x: number, y: number, r: number, draw: (x: number, y: number) => void) {
  for (const ox of [-size, 0, size]) {
    for (const oy of [-size, 0, size]) {
      if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
      draw(x + ox, y + oy);
    }
  }
}

/* ------------------------------------------------------------ surfaces */

/** Herringbone walnut. One tile covers 1.2 m. */
export function parquet() {
  const size = 1024;
  const unit = size / 16; // plank width
  const len = unit * 4;
  const rand = seeded(4);
  const [el, ctx] = canvas(size, size);
  const [bump, b] = canvas(size, size);
  b.fillStyle = "#000";
  b.fillRect(0, 0, size, size);

  const plank = (x: number, y: number, w: number, h: number, key: number) => {
    const r = seeded(key);
    const hue = 22 + r() * 8;
    const light = 20 + r() * 13;
    ctx.fillStyle = `hsl(${hue} ${44 + r() * 14}% ${light}%)`;
    ctx.fillRect(x, y, w, h);
    const along = w > h;
    for (let i = 0; i < 46; i++) {
      ctx.strokeStyle = `hsla(${hue - 4} 50% ${light + (r() < 0.55 ? -9 : 8)}% / ${0.1 + r() * 0.3})`;
      ctx.lineWidth = 0.6 + r() * 2.2;
      ctx.beginPath();
      const at = r() * (along ? h : w);
      const wob = () => at + (r() - 0.5) * 7;
      if (along) {
        ctx.moveTo(x, y + at);
        ctx.bezierCurveTo(x + w * 0.33, y + wob(), x + w * 0.66, y + wob(), x + w, y + wob());
      } else {
        ctx.moveTo(x + at, y);
        ctx.bezierCurveTo(x + wob(), y + h * 0.33, x + wob(), y + h * 0.66, x + wob(), y + h);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(14,6,2,0.85)";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    b.fillStyle = `rgb(${190 + r() * 40},0,0)`;
    b.fillRect(x + 2, y + 2, w - 4, h - 4);
  };

  // herringbone: horizontal and vertical planks in a diagonal staircase
  for (let row = -12; row < 28; row++) {
    for (let col = -4; col < 8; col++) {
      const x = col * len * 2 + row * unit;
      const y = row * unit;
      const k = (((row % 16) + 16) % 16) * 31 + (((col % 2) + 2) % 2);
      const hx = ((x % size) + size) % size;
      const hy = ((y % size) + size) % size;
      wrapped(size, hx, hy, len, (px, py) => plank(px, py, len, unit, k * 2 + 1));
      const vx = (((x + len) % size) + size) % size;
      const vy = (((y - len + unit) % size) + size) % size;
      wrapped(size, vx, vy, len, (px, py) => plank(px, py, unit, len, k * 2 + 2));
    }
  }
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = `rgba(0,0,0,${rand() * 0.18})`;
    ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5);
  }
  return { map: texture(el, { tile: 1.2 }), normal: normalFrom(bump, 2.2, 1.2) };
}

/** Teal wallpaper with gold art-deco fans. One tile covers 0.55 m. */
export function wallpaper() {
  const size = 512;
  const noise = tileNoise(2, 64);
  const [el, ctx] = pixels(size, size, (x, y) => {
    const v = noise(x / 8, y / 8) * 0.5 + noise(x / 2, y / 2) * 0.5;
    return [18 + v * 12, 72 + v * 20, 80 + v * 20];
  });
  const [metal, m] = canvas(size, size);
  m.fillStyle = "#000";
  m.fillRect(0, 0, size, size);
  const step = size / 4;
  for (const c of [ctx, m]) {
    c.strokeStyle = c === ctx ? "rgba(214,170,88,0.62)" : "#fff";
    c.lineWidth = 2.4;
  }
  for (let row = -1; row <= 8; row++) {
    for (let col = -1; col <= 4; col++) {
      const x = col * step + (row % 2 ? step / 2 : 0);
      const y = row * (step / 2);
      for (const c of [ctx, m]) {
        for (let r = step / 2; r > 8; r -= 13) {
          c.beginPath();
          c.arc(x, y, r, Math.PI, Math.PI * 2);
          c.stroke();
        }
        for (let k = 1; k < 6; k++) {
          const a = Math.PI + (Math.PI * k) / 6;
          c.beginPath();
          c.moveTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12);
          c.lineTo(x + Math.cos(a) * (step / 2 - 13), y + Math.sin(a) * (step / 2 - 13));
          c.stroke();
        }
      }
    }
  }
  const metalness = texture(metal, { srgb: false, tile: 0.55 });
  return { map: texture(el, { tile: 0.55 }), metalness };
}

export function speckled(base: [number, number, number], spread: number, tile: number, seed: number, coarse = 16) {
  const size = 256;
  const a = tileNoise(seed, coarse);
  const b = tileNoise(seed + 1, 128);
  const [el] = pixels(size, size, (x, y) => {
    const v = (a((x / size) * coarse, (y / size) * coarse) - 0.5) * 0.7 + (b(x / 2, y / 2) - 0.5) * 0.6;
    return [base[0] + v * spread, base[1] + v * spread, base[2] + v * spread];
  });
  return texture(el, { tile });
}

/** Woven cloth: a height map used for velvet, linen and rug. */
export function weaveNormal(tile: number, strength: number, seed: number) {
  const size = 256;
  const n = tileNoise(seed, 128);
  const m = tileNoise(seed + 9, 32);
  const [el] = pixels(size, size, (x, y) => {
    const thread = (Math.sin((x / size) * Math.PI * 128) * Math.sin((y / size) * Math.PI * 128)) * 0.2;
    const v = 0.5 + thread + (n(x / 2, y / 2) - 0.5) * 0.7 + (m(x / 8, y / 8) - 0.5) * 0.4;
    return [v * 255, v * 255, v * 255];
  });
  return normalFrom(el, strength, tile);
}

export function walnut() {
  const size = 512;
  const n = tileNoise(8, 16);
  const f = tileNoise(9, 256);
  const [el] = pixels(size, size, (x, y) => {
    const u = x / size;
    const v = y / size;
    const warp = n(u * 4, v * 16) * 1.6 + n(u * 16, v * 16) * 0.4;
    const ring = Math.abs(Math.sin((v * 22 + warp * 3.2) * Math.PI));
    const t = Math.pow(ring, 0.6) * 0.7 + f(u * 256, v * 64) * 0.3;
    return [46 + t * 52, 24 + t * 30, 12 + t * 16];
  });
  return texture(el, { tile: 0.9 });
}

export function marble() {
  const size = 512;
  const a = tileNoise(14, 8);
  const b = tileNoise(15, 32);
  const c = tileNoise(16, 128);
  const [el] = pixels(size, size, (x, y) => {
    const u = x / size;
    const v = y / size;
    const warp = a(u * 8, v * 8) * 3 + b(u * 32, v * 32) * 0.9;
    const vein = Math.pow(1 - Math.abs(Math.sin((u * 3 + v * 2 + warp) * Math.PI)), 6);
    const cloud = b(u * 32, v * 32) * 0.5 + c(u * 128, v * 128) * 0.5;
    const t = 216 + (cloud - 0.5) * 30 - vein * 100;
    return [t, t * 0.97, t * 0.93];
  });
  return texture(el, { tile: 1.1 });
}

export function bricks() {
  const size = 256;
  const n = tileNoise(21, 64);
  const [el] = pixels(size, size, (x, y) => {
    const v = n(x / 4, y / 4);
    return [60 + v * 60, 30 + v * 30, 22 + v * 20];
  });
  return texture(el, { tile: 0.5 });
}

/** The rug: a deco border around a whale circling under the stars. */
export function rug() {
  const w = 1400;
  const h = 1000;
  const [el, ctx] = canvas(w, h);
  const rand = seeded(40);
  ctx.fillStyle = "#4c101c";
  ctx.fillRect(0, 0, w, h);
  const gold = "#c99a4a";
  const cream = "#e6d5b0";
  const navy = "#0f1d3d";
  const frame = (inset: number, colour: string, width: number) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  };
  ctx.fillStyle = navy;
  ctx.fillRect(46, 46, w - 92, h - 92);
  frame(30, gold, 10);
  frame(52, cream, 4);
  frame(138, gold, 8);
  frame(156, cream, 3);
  // waves in the border
  ctx.strokeStyle = gold;
  ctx.lineWidth = 5;
  const wave = (x: number, y: number, a: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.beginPath();
    for (let r = 30; r > 6; r -= 10) ctx.arc(0, 14, r, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };
  for (let x = 126; x < w - 100; x += 64) {
    wave(x, 94, 0);
    wave(x, h - 94, Math.PI);
  }
  for (let y = 130; y < h - 100; y += 64) {
    wave(94, y, -Math.PI / 2);
    wave(w - 94, y, Math.PI / 2);
  }
  ctx.fillStyle = "#3b0c18";
  ctx.fillRect(160, 160, w - 320, h - 320);
  // medallion
  const cx = w / 2;
  const cy = h / 2;
  for (const [r, colour] of [
    [310, gold],
    [296, navy],
    [268, cream],
    [258, navy],
  ] as const) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 282, cy + Math.sin(a) * 282, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 90; i++) {
    star(ctx, cx + (rand() - 0.5) * 460, cy + (rand() - 0.5) * 460, 2 + rand() * 7, cream, cx, cy, 245);
  }
  whaleShape(ctx, cx, cy + 14, 1.02, cream, gold);
  // corner fans
  for (const [x, y, a] of [
    [160, 160, 0],
    [w - 160, 160, Math.PI / 2],
    [w - 160, h - 160, Math.PI],
    [160, h - 160, -Math.PI / 2],
  ]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 6;
    for (let r = 40; r <= 190; r += 30) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI / 2);
      ctx.stroke();
    }
    ctx.restore();
  }
  // worn pile
  for (let i = 0; i < 26000; i++) {
    ctx.fillStyle = rand() < 0.5 ? "rgba(255,230,200,0.07)" : "rgba(0,0,0,0.12)";
    ctx.fillRect(rand() * w, rand() * h, 3, 3);
  }
  return texture(el);
}

function star(ctx: Ctx, x: number, y: number, r: number, colour: string, cx = 0, cy = 0, limit = Infinity) {
  if (Math.hypot(x - cx, y - cy) > limit) return;
  ctx.fillStyle = colour;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rr = i % 2 ? r * 0.28 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.fill();
}

/** The whale's silhouette, facing left, about 460 px long at scale 1. */
export function whalePath(ctx: Ctx) {
  ctx.beginPath();
  ctx.moveTo(-225, 6);
  ctx.bezierCurveTo(-215, -55, -110, -82, -10, -70);
  ctx.bezierCurveTo(70, -62, 130, -28, 168, -22);
  ctx.bezierCurveTo(186, -20, 190, -52, 232, -82);
  ctx.bezierCurveTo(236, -58, 224, -40, 208, -26);
  ctx.bezierCurveTo(232, -34, 248, -26, 258, -8);
  ctx.bezierCurveTo(228, -14, 205, -6, 184, 2);
  ctx.bezierCurveTo(130, 20, 70, 58, -20, 64);
  ctx.bezierCurveTo(-120, 70, -212, 44, -225, 6);
  ctx.closePath();
}

export function whaleShape(ctx: Ctx, x: number, y: number, scale: number, fill: string, line: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  whalePath(ctx);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = line;
  ctx.stroke();
  // throat grooves
  ctx.lineWidth = 3;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(-222 + i * 8, 14 + i * 8);
    ctx.quadraticCurveTo(-130, 24 + i * 11, -30 - i * 6, 26 + i * 9);
    ctx.stroke();
  }
  // long flipper
  ctx.beginPath();
  ctx.moveTo(-80, 26);
  ctx.bezierCurveTo(-50, 70, 10, 110, 66, 122);
  ctx.bezierCurveTo(30, 90, 4, 56, -26, 26);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.stroke();
  // eye
  ctx.fillStyle = line;
  ctx.beginPath();
  ctx.arc(-140, 0, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** The painting over the fireplace: "The Night She Came", 1926. */
export function painting() {
  const w = 1200;
  const h = 840;
  const [el, ctx] = canvas(w, h);
  const rand = seeded(1926);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#070d28");
  sky.addColorStop(0.55, "#1b3566");
  sky.addColorStop(0.82, "#46608a");
  sky.addColorStop(1, "#c08a62");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  // swirls of paint
  for (let i = 0; i < 900; i++) {
    const x = rand() * w;
    const y = rand() * h * 0.8;
    ctx.strokeStyle = `hsla(${205 + rand() * 40} 55% ${25 + rand() * 35}% / 0.16)`;
    ctx.lineWidth = 4 + rand() * 12;
    ctx.beginPath();
    const a = Math.sin(x * 0.005) + Math.cos(y * 0.008);
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 40, y + a * 26, x + 80, y + a * 12);
    ctx.stroke();
  }
  for (let i = 0; i < 300; i++) star(ctx, rand() * w, rand() * h * 0.66, 1 + rand() * 4, "rgba(255,240,205,0.8)");
  const moon = ctx.createRadialGradient(180, 170, 20, 180, 170, 170);
  moon.addColorStop(0, "rgba(255,244,214,1)");
  moon.addColorStop(0.3, "rgba(255,238,196,0.95)");
  moon.addColorStop(0.34, "rgba(255,226,160,0.3)");
  moon.addColorStop(1, "rgba(255,226,160,0)");
  ctx.fillStyle = moon;
  ctx.fillRect(0, 0, 420, 400);
  // glow and whale
  ctx.save();
  ctx.shadowColor = "rgba(130,230,255,0.9)";
  ctx.shadowBlur = 60;
  ctx.translate(700, 360);
  ctx.rotate(-0.13);
  whaleShape(ctx, 0, 0, 1.55, "#203a70", "#bfe9ff");
  ctx.restore();
  ctx.save();
  ctx.translate(700, 360);
  ctx.rotate(-0.13);
  ctx.scale(1.55, 1.55);
  whalePath(ctx);
  ctx.clip();
  for (let i = 0; i < 170; i++) star(ctx, -220 + rand() * 470, -75 + rand() * 135, 1 + rand() * 4, "rgba(210,245,255,0.9)");
  ctx.restore();
  // stardust behind her
  for (let i = 0; i < 260; i++) {
    const t = rand();
    star(ctx, 1010 + t * 190, 270 - t * 60 + (rand() - 0.5) * 140 * t, 1 + rand() * 4, "rgba(255,221,150,0.85)");
  }
  // the town below
  let x = 0;
  while (x < w) {
    const bw = 40 + rand() * 80;
    const bh = 60 + rand() * 150;
    const top = h - bh;
    ctx.fillStyle = `hsl(225 40% ${7 + rand() * 7}%)`;
    ctx.fillRect(x, top, bw, bh);
    ctx.beginPath();
    ctx.moveTo(x - 4, top);
    ctx.lineTo(x + bw / 2, top - 24 - rand() * 34);
    ctx.lineTo(x + bw + 4, top);
    ctx.fill();
    ctx.fillStyle = "rgba(225,232,250,0.85)";
    ctx.fillRect(x - 3, top - 4, bw + 6, 6);
    for (let wy = top + 14; wy < h - 14; wy += 26) {
      for (let wx = x + 9; wx < x + bw - 12; wx += 21) {
        if (rand() < 0.45) {
          ctx.fillStyle = rand() < 0.8 ? "#ffcf73" : "#ffefc4";
          ctx.fillRect(wx, wy, 8, 12);
        }
      }
    }
    x += bw + 4;
  }
  // a tiny figure on a balcony, waving
  ctx.strokeStyle = "#f2e3c0";
  ctx.fillStyle = "#f2e3c0";
  ctx.lineWidth = 4;
  ctx.fillRect(96, h - 250, 150, 7);
  for (let i = 0; i <= 10; i++) ctx.fillRect(96 + i * 14.5, h - 250, 4, 34);
  ctx.beginPath();
  ctx.arc(172, h - 308, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(172, h - 298);
  ctx.lineTo(160, h - 250);
  ctx.lineTo(186, h - 250);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(172, h - 288);
  ctx.lineTo(196, h - 316);
  ctx.stroke();
  ctx.font = `italic 30px ${SERIF_FONT}`;
  ctx.fillStyle = "rgba(255,232,180,0.9)";
  ctx.textAlign = "right";
  ctx.fillText("O. Marlow · 1926", w - 30, h - 22);
  return texture(el);
}

/** Three pencil studies of the whale, pinned over the bed. */
export function sketch(index: number) {
  const w = 460;
  const h = 580;
  const [el, ctx] = canvas(w, h);
  const rand = seeded(60 + index);
  ctx.fillStyle = "#e8dcbc";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(120,90,40,${rand() * 0.1})`;
    ctx.fillRect(rand() * w, rand() * h, 2, 2);
  }
  ctx.strokeStyle = "rgba(48,38,30,0.85)";
  ctx.fillStyle = "rgba(48,38,30,0.9)";
  const jitter = (draw: () => void) => {
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate((rand() - 0.5) * 3, (rand() - 0.5) * 3);
      ctx.lineWidth = 0.8 + rand();
      draw();
      ctx.stroke();
      ctx.restore();
    }
  };
  ctx.textAlign = "center";
  ctx.font = `italic 34px ${SCRIPT_FONT}`;
  if (index === 0) {
    ctx.save();
    ctx.translate(w / 2, 250);
    ctx.scale(0.82, 0.82);
    jitter(() => whalePath(ctx));
    jitter(() => {
      ctx.beginPath();
      ctx.arc(-140, 0, 9, 0, Math.PI * 2);
    });
    jitter(() => {
      ctx.beginPath();
      ctx.moveTo(-80, 26);
      ctx.bezierCurveTo(-50, 70, 10, 110, 66, 122);
      ctx.bezierCurveTo(30, 90, 4, 56, -26, 26);
    });
    ctx.restore();
    ctx.fillText("longer than the tram", w / 2, 450);
    ctx.fillText("31 December", w / 2, 500);
  } else if (index === 1) {
    // her eye
    ctx.save();
    ctx.translate(w / 2, 250);
    jitter(() => {
      ctx.beginPath();
      ctx.moveTo(-150, 0);
      ctx.quadraticCurveTo(0, -110, 150, 0);
      ctx.quadraticCurveTo(0, 90, -150, 0);
    });
    for (let r = 58; r > 6; r -= 4) {
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(rand() * 2, -4 + rand() * 2, r, 0, Math.PI * 2);
      ctx.globalAlpha = r < 30 ? 0.9 : 0.3;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#e8dcbc";
    ctx.beginPath();
    ctx.arc(18, -22, 10, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 6; i++) {
      jitter(() => {
        ctx.beginPath();
        ctx.moveTo(-170 + i * 8, -46 - i * 14);
        ctx.quadraticCurveTo(0, -150 - i * 17, 170 - i * 8, -46 - i * 14);
      });
    }
    ctx.restore();
    ctx.fillText("she looks right at you", w / 2, 450);
    ctx.fillText("be kind", w / 2, 500);
  } else {
    // the horn and the button
    ctx.save();
    ctx.translate(w / 2, 240);
    jitter(() => {
      ctx.beginPath();
      ctx.moveTo(-120, 120);
      ctx.bezierCurveTo(-130, 0, -60, -10, 0, -40);
      ctx.bezierCurveTo(50, -65, 80, -120, 90, -160);
      ctx.lineTo(160, -40);
      ctx.bezierCurveTo(110, -40, 40, -10, 0, 20);
      ctx.bezierCurveTo(-50, 50, -90, 60, -90, 120);
      ctx.closePath();
    });
    jitter(() => {
      ctx.beginPath();
      ctx.ellipse(125, -100, 34, 70, -0.55, 0, Math.PI * 2);
    });
    jitter(() => {
      ctx.beginPath();
      ctx.ellipse(40, 130, 60, 20, 0, 0, Math.PI * 2);
      ctx.moveTo(10, 126);
      ctx.bezierCurveTo(14, 80, 66, 80, 70, 126);
    });
    ctx.restore();
    ctx.fillText("the harbour horn", w / 2, 450);
    ctx.fillText("press once, then wait", w / 2, 500);
  }
  return texture(el);
}

export function oldPhoto() {
  const [el, ctx] = canvas(280, 370);
  const g = ctx.createRadialGradient(140, 150, 20, 140, 180, 260);
  g.addColorStop(0, "#d9c29a");
  g.addColorStop(1, "#4a3620");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 280, 370);
  ctx.fillStyle = "#3b2b1a";
  ctx.beginPath();
  ctx.arc(140, 140, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(60, 370);
  ctx.bezierCurveTo(70, 220, 210, 220, 222, 370);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(140, 112, 70, 24, -0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `italic 30px ${SCRIPT_FONT}`;
  ctx.fillStyle = "#f1e2bd";
  ctx.textAlign = "center";
  ctx.fillText("Ottilie", 140, 345);
  return texture(el);
}

export function clockFace(numerals = true) {
  const size = 512;
  const [el, ctx] = canvas(size, size);
  const g = ctx.createRadialGradient(256, 256, 40, 256, 256, 256);
  g.addColorStop(0, "#fff6dc");
  g.addColorStop(1, "#dcc99c");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "#2a2016";
  ctx.lineWidth = 6;
  for (const r of [244, 214]) {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    ctx.lineWidth = i % 5 ? 3 : 9;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * 218, 256 + Math.sin(a) * 218);
    ctx.lineTo(256 + Math.cos(a) * 240, 256 + Math.sin(a) * 240);
    ctx.stroke();
  }
  if (numerals) {
    ctx.fillStyle = "#1d150d";
    ctx.font = `600 52px ${SERIF_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      ctx.fillText(n, 256 + Math.cos(a) * 174, 256 + Math.sin(a) * 174);
    });
  }
  return texture(el, { flipY: false });
}

export function plaque(lines: string[], w: number, h: number) {
  const [el, ctx] = canvas(w, h);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#8a6526");
  g.addColorStop(0.35, "#f0d08a");
  g.addColorStop(0.55, "#b98d3c");
  g.addColorStop(0.8, "#e9c67c");
  g.addColorStop(1, "#7c5a20");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#3a2708";
  ctx.lineWidth = 5;
  ctx.strokeRect(9, 9, w - 18, h - 18);
  ctx.fillStyle = "#271a04";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => {
    let size = (h / (lines.length + 0.5)) * (i === 0 ? 1 : 0.72);
    ctx.font = `${i === 0 ? "700" : "italic 500"} ${size}px ${SERIF_FONT}`;
    while (ctx.measureText(line).width > w - 50 && size > 8) {
      size -= 2;
      ctx.font = `${i === 0 ? "700" : "italic 500"} ${size}px ${SERIF_FONT}`;
    }
    ctx.fillText(line, w / 2, (h * (i + 0.75)) / (lines.length + 0.5));
  });
  return texture(el);
}

/** Handwritten pages for the open guest ledger and loose letters. */
export function paper() {
  const [el, ctx] = canvas(512, 512);
  const rand = seeded(88);
  ctx.fillStyle = "#e9dbb6";
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = "rgba(80,60,120,0.25)";
  ctx.lineWidth = 2;
  for (let y = 48; y < 512; y += 42) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
    ctx.strokeStyle = "rgba(40,30,70,0.75)";
    ctx.beginPath();
    let x = 26;
    ctx.moveTo(x, y - 8);
    const end = 180 + rand() * 300;
    while (x < end) {
      x += 3 + rand() * 6;
      ctx.quadraticCurveTo(x - 4, y - 8 - rand() * 22, x, y - 6 - rand() * 8);
      if (rand() < 0.08) {
        x += 16;
        ctx.moveTo(x, y - 8);
      }
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(80,60,120,0.25)";
  }
  return texture(el, { tile: 0.42 });
}
