// Every texture in the room is painted here, on canvases, at load time.
import * as THREE from "three";

export const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
export const SCRIPT = '"Snell Roundhand", "Apple Chancery", "Segoe Script", "URW Chancery L", cursive';

type Ctx = CanvasRenderingContext2D;

export function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

function canvas(w: number, h = w): [HTMLCanvasElement, Ctx] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

/** Tileable value noise in [0, 1]. */
function makeNoise(seed: number) {
  const rnd = seeded(seed);
  const table = new Float32Array(256 * 256);
  for (let i = 0; i < table.length; i++) table[i] = rnd();
  const at = (x: number, y: number) => table[((y & 255) << 8) | (x & 255)];
  return (x: number, y: number, periodX = 256, periodY = 256) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const x0 = ((xi % periodX) + periodX) % periodX;
    const y0 = ((yi % periodY) + periodY) % periodY;
    const x1 = (x0 + 1) % periodX;
    const y1 = (y0 + 1) % periodY;
    const a = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * u;
    const b = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * u;
    return a + (b - a) * v;
  };
}

function fbm(noise: ReturnType<typeof makeNoise>, x: number, y: number, octaves: number, px: number, py = px) {
  let value = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise(x * f, y * f, px * f, py * f);
    amp *= 0.5;
    f *= 2;
  }
  return value / (1 - amp * 2);
}

function pixels(size: number, shade: (u: number, v: number) => [number, number, number]): HTMLCanvasElement {
  const [c, ctx] = canvas(size);
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = shade(x / size, y / size);
      const i = (y * size + x) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return c;
}

function normalFromHeight(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  return pixels(size, (u, v) => {
    const x = Math.round(u * size);
    const y = Math.round(v * size);
    const h = (i: number, j: number) => height[((j + size) % size) * size + ((i + size) % size)];
    const dx = (h(x - 1, y) - h(x + 1, y)) * strength;
    const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const n = 1 / Math.hypot(dx, dy, 1);
    return [(dx * n * 0.5 + 0.5) * 255, (-dy * n * 0.5 + 0.5) * 255, (n * 0.5 + 0.5) * 255];
  });
}

export function texture(c: HTMLCanvasElement, tile = 0, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  // The meshes come from glTF, whose texture coordinates start at the top.
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (tile) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile);
  }
  return t;
}

const mix = (a: number[], b: number[], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

// ------------------------------------------------------------------ surfaces

export type Surface = { map: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture };

export function floorPlanks(): Surface {
  const size = 1024;
  const noise = makeNoise(3);
  const planks = 12;
  const rnd = seeded(77);
  const info = Array.from({ length: planks }, () => ({ tone: rnd(), offset: rnd(), seed: rnd() * 100 }));
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const map = pixels(size, (u, v) => {
    const p = Math.min(planks - 1, Math.floor(u * planks));
    const { tone, offset, seed } = info[p];
    const inPlank = u * planks - p;
    const along = (v + offset) % 1;
    const warp = fbm(noise, inPlank * 2 + seed, v * 6, 3, 256, 6) * 2.4;
    const grain = fbm(noise, inPlank * 14 + warp * 3 + seed, v * 5, 4, 256, 5);
    const ring = Math.abs(Math.sin(grain * 26));
    const gap = Math.min(inPlank, 1 - inPlank) < 0.018 || Math.abs(along - 0.5) < 0.0022 ? 1 : 0;
    const x = Math.round(u * size) % size;
    const y = Math.round(v * size) % size;
    height[y * size + x] = gap ? 0 : 0.7 + grain * 0.1;
    rough[y * size + x] = gap ? 0.9 : 0.26 + ring * 0.14 + fbm(noise, u * 6, v * 6, 3, 6) * 0.22;
    if (gap) return [16, 9, 5];
    const base = mix([66, 34, 17], [112, 63, 31], tone * 0.7 + grain * 0.5 - 0.15);
    return mix(base, [40, 19, 9], Math.pow(1 - ring, 3) * 0.55);
  });
  const roughness = pixels(size, (u, v) => {
    const r = rough[(Math.round(v * size) % size) * size + (Math.round(u * size) % size)] * 255;
    return [r, r, r];
  });
  return {
    map: texture(map, 2),
    normalMap: texture(normalFromHeight(height, size, 2.2), 2, false),
    roughnessMap: texture(roughness, 2, false),
  };
}

export function walnut(dark = false): Surface {
  const size = 512;
  const noise = makeNoise(dark ? 11 : 9);
  const map = pixels(size, (u, v) => {
    const warp = fbm(noise, u * 4, v * 3, 4, 4, 3);
    const grain = fbm(noise, u * 24 + warp * 9, v * 3, 4, 24, 3);
    const ring = Math.pow(Math.abs(Math.sin(grain * 30 + warp * 6)), 0.6);
    const colors: [number[], number[]] = dark ? [[30, 15, 9], [62, 32, 17]] : [[52, 27, 14], [102, 58, 30]];
    return mix(colors[0], colors[1], ring * 0.65 + grain * 0.45 - 0.1);
  });
  return { map: texture(map, 1.4) };
}

export function wallpaper(): Surface {
  const size = 512;
  const [c, ctx] = canvas(size);
  const noise = makeNoise(21);
  ctx.drawImage(
    pixels(size, (u, v) => {
      const n = fbm(noise, u * 8, v * 8, 5, 8);
      return mix([14, 58, 62], [22, 76, 80], n);
    }),
    0,
    0,
  );
  // A repeat of small jellyfish and rising bubbles, in old gold.
  const jelly = (x: number, y: number, s: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.strokeStyle = "rgba(202,164,96,0.42)";
    ctx.fillStyle = "rgba(202,164,96,0.13)";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-46, 8);
    ctx.bezierCurveTo(-46, -54, 46, -54, 46, 8);
    ctx.bezierCurveTo(30, -4, 22, 16, 8, 6);
    ctx.bezierCurveTo(-4, -2, -12, 18, -24, 6);
    ctx.bezierCurveTo(-34, -2, -40, 10, -46, 8);
    ctx.fill();
    ctx.stroke();
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 14, 12);
      ctx.bezierCurveTo(i * 20 - 12, 38, i * 12 + 14, 56, i * 22, 82);
      ctx.stroke();
    }
    ctx.restore();
  };
  jelly(128, 110, 0.95);
  jelly(384, 366, 0.95);
  ctx.strokeStyle = "rgba(202,164,96,0.32)";
  ctx.lineWidth = 2;
  for (const [x, y, r] of [[384, 90, 9], [402, 128, 5], [370, 156, 3], [128, 346, 9], [146, 384, 5], [114, 412, 3]]) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.stroke();
  }
  return { map: texture(c, 0.62) };
}

export function mottled(a: number[], b: number[], tile: number, scale = 6, seed = 5): Surface {
  const noise = makeNoise(seed);
  return {
    map: texture(
      pixels(256, (u, v) => mix(a, b, fbm(noise, u * scale, v * scale, 5, scale) * 1.6 - 0.3)),
      tile,
    ),
  };
}

export function velvet(color: number[], seed: number): Surface {
  const noise = makeNoise(seed);
  const rnd = seeded(seed + 1);
  return {
    map: texture(
      pixels(256, (u, v) => {
        const n = fbm(noise, u * 5, v * 5, 4, 5) * 0.5 + rnd() * 0.22;
        return [color[0] * (0.72 + n), color[1] * (0.72 + n), color[2] * (0.72 + n)];
      }),
      0.8,
    ),
  };
}

export function linen(): Surface {
  const size = 256;
  const noise = makeNoise(31);
  const height = new Float32Array(size * size);
  const map = pixels(size, (u, v) => {
    const x = Math.round(u * size);
    const y = Math.round(v * size);
    const weave = ((x >> 1) + (y >> 1)) % 2 ? 1 : 0.86;
    const n = fbm(noise, u * 40, v * 40, 3, 40);
    height[(y % size) * size + (x % size)] = weave * 0.25 + n * 0.4;
    const k = 0.9 + n * 0.14 + weave * 0.04;
    return [214 * k, 204 * k, 182 * k];
  });
  return { map: texture(map, 0.5), normalMap: texture(normalFromHeight(height, size, 0.8), 0.5, false) };
}

export function leather(): Surface {
  const size = 256;
  const noise = makeNoise(41);
  const height = new Float32Array(size * size);
  const map = pixels(size, (u, v) => {
    const a = fbm(noise, u * 22, v * 22, 3, 22);
    const crease = 1 - Math.abs(a * 2 - 1);
    height[(Math.round(v * size) % size) * size + (Math.round(u * size) % size)] = 1 - crease * crease;
    const b = fbm(noise, u * 4, v * 4, 4, 4);
    return mix([74, 38, 20], [118, 66, 34], b * 1.4 - 0.2 - crease * 0.2);
  });
  return { map: texture(map, 0.5), normalMap: texture(normalFromHeight(height, size, 1.4), 0.5, false) };
}

export function smudges(): THREE.Texture {
  const noise = makeNoise(51);
  return texture(
    pixels(256, (u, v) => {
      const n = fbm(noise, u * 5, v * 5, 5, 5);
      const c = Math.max(0, Math.min(255, 150 + (n - 0.5) * 340));
      return [c, c, c];
    }),
    0.7,
    false,
  );
}

// -------------------------------------------------------------------- pictures

function parchment(ctx: Ctx, w: number, h: number, seed: number) {
  const noise = makeNoise(seed);
  const small = pixels(256, (u, v) => mix([206, 184, 138], [232, 216, 176], fbm(noise, u * 5, v * 5, 5, 5) * 1.5 - 0.25));
  ctx.drawImage(small, 0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
  g.addColorStop(0, "rgba(120,80,30,0)");
  g.addColorStop(1, "rgba(110,66,22,0.42)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function brassPlate(ctx: Ctx, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#8d6b2f");
  g.addColorStop(0.45, "#d8b56a");
  g.addColorStop(1, "#80602a");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#3f2c0e";
  ctx.lineWidth = Math.max(3, h * 0.035);
  ctx.strokeRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16);
  ctx.fillStyle = "#241705";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
}

function wrapText(ctx: Ctx, text: string, x: number, y: number, width: number, line: number) {
  let current = "";
  for (const word of text.split(" ")) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width > width && current) {
      ctx.fillText(current, x, y);
      y += line;
      current = word;
    } else current = next;
  }
  ctx.fillText(current, x, y);
  return y + line;
}

export function rulesArt() {
  const [c, ctx] = canvas(560, 740);
  parchment(ctx, 560, 740, 61);
  ctx.fillStyle = "#2b1b0c";
  ctx.textAlign = "center";
  ctx.font = `600 46px ${SERIF}`;
  ctx.fillText("ROOM 12", 280, 80);
  ctx.font = `italic 28px ${SERIF}`;
  ctx.fillText("House rules", 280, 122);
  ctx.fillRect(170, 142, 220, 2);
  const rules = [
    "The lamps are yours.",
    "The window is hers.",
    "Please do not call her after midnight.",
    "If she looks at you, it is polite to wave.",
    "Never tap the glass. She taps back.",
  ];
  let y = 205;
  ctx.textAlign = "left";
  rules.forEach((rule, i) => {
    ctx.font = `600 30px ${SERIF}`;
    ctx.fillText(`${["I", "II", "III", "IV", "V"][i]}.`, 56, y);
    ctx.font = `28px ${SERIF}`;
    y = wrapText(ctx, rule, 118, y, 390, 37) + 36;
  });
  ctx.textAlign = "center";
  ctx.font = `30px ${SCRIPT}`;
  ctx.fillText("— the Night Porter", 340, 700);
  return texture(c);
}

export function postcardArt() {
  const [c, ctx] = canvas(600, 400);
  parchment(ctx, 600, 400, 62);
  ctx.strokeStyle = "rgba(60,40,20,.45)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(330, 40);
  ctx.lineTo(330, 370);
  ctx.stroke();
  ctx.fillStyle = "#1c2a4a";
  ctx.font = `30px ${SCRIPT}`;
  ["Dear M.,", "she came at", "quarter past two.", "I waved. She", "blinked, slowly.", "I have booked", "again. — R."].forEach(
    (line, i) => ctx.fillText(line, 30, 70 + i * 46),
  );
  ctx.strokeRect(490, 40, 80, 100);
  ctx.fillStyle = "#14505c";
  ctx.fillRect(496, 46, 68, 88);
  ctx.strokeStyle = "#d9c38d";
  ctx.beginPath();
  ctx.arc(530, 84, 20, Math.PI, 0);
  for (let i = -2; i <= 2; i++) {
    ctx.moveTo(530 + i * 8, 86);
    ctx.quadraticCurveTo(522 + i * 8, 104, 530 + i * 9, 122);
  }
  ctx.stroke();
  ctx.fillStyle = "#1c2a4a";
  ctx.font = `26px ${SCRIPT}`;
  ctx.fillText("M. Okonkwo", 356, 230);
  ctx.fillText("Dry Land", 356, 270);
  ctx.fillText("(far above)", 356, 310);
  return texture(c);
}

export function eyeSketch() {
  const [c, ctx] = canvas(500, 620);
  parchment(ctx, 500, 620, 63);
  const rnd = seeded(5);
  ctx.strokeStyle = "rgba(28,22,30,.75)";
  ctx.fillStyle = "#1c161e";
  ctx.lineCap = "round";
  const cx = 250;
  const cy = 290;
  const lid = (dy: number, w: number, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(cx - w, cy);
    ctx.bezierCurveTo(cx - w * 0.5, cy + dy, cx + w * 0.5, cy + dy, cx + w, cy);
    ctx.stroke();
  };
  ctx.lineWidth = 3;
  lid(-150, 180, 1);
  lid(135, 180, 1);
  ctx.lineWidth = 1.4;
  for (let i = 1; i < 7; i++) {
    lid(-150 - i * 30, 180 + i * 10, 0.6 - i * 0.06);
    lid(135 + i * 27, 180 + i * 9, 0.55 - i * 0.06);
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2;
    const r0 = 34 + rnd() * 20;
    const r1 = 68 + rnd() * 24;
    ctx.lineWidth = 0.6 + rnd();
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 36, 0, 7);
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 95, 0, 7);
  ctx.stroke();
  ctx.fillStyle = "#e8dcb8";
  ctx.beginPath();
  ctx.arc(cx + 18, cy - 20, 10, 0, 7);
  ctx.fill();
  ctx.fillStyle = "#2b1b0c";
  ctx.font = `30px ${SCRIPT}`;
  ctx.textAlign = "center";
  ctx.fillText("Her eye, at the glass", 250, 545);
  ctx.font = `italic 20px ${SERIF}`;
  ctx.fillText("Iris about an arm's span. 14 March.", 250, 580);
  return texture(c);
}

export function bodyStudy() {
  const [c, ctx] = canvas(780, 520);
  parchment(ctx, 780, 520, 64);
  ctx.strokeStyle = "#221a22";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(700, 230);
  ctx.bezierCurveTo(660, 150, 540, 140, 420, 180);
  ctx.bezierCurveTo(300, 215, 210, 235, 110, 215);
  ctx.bezierCurveTo(90, 190, 70, 165, 38, 160);
  ctx.bezierCurveTo(68, 205, 68, 240, 36, 292);
  ctx.bezierCurveTo(74, 280, 94, 260, 112, 238);
  ctx.bezierCurveTo(240, 268, 340, 290, 440, 300);
  ctx.bezierCurveTo(580, 310, 690, 290, 700, 230);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(520, 292);
  ctx.bezierCurveTo(480, 370, 420, 400, 330, 410);
  ctx.bezierCurveTo(410, 370, 440, 340, 462, 300);
  ctx.moveTo(470, 165);
  ctx.bezierCurveTo(420, 110, 380, 100, 330, 108);
  ctx.bezierCurveTo(370, 130, 390, 160, 396, 190);
  ctx.stroke();
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    ctx.moveTo(690 - i * 14, 262 + i * 3);
    ctx.quadraticCurveTo(580 - i * 20, 300, 400 - i * 20, 282 - i * 2);
    ctx.stroke();
  }
  const rnd = seeded(9);
  ctx.fillStyle = "#221a22";
  for (let i = 0; i < 90; i++) {
    const x = 220 + rnd() * 450;
    const y = 190 + rnd() * 60;
    ctx.beginPath();
    ctx.arc(x, y, 1 + rnd() * 2.4, 0, 7);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(628, 222, 13, 8, 0, 0, 7);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(628, 222, 4, 0, 7);
  ctx.fill();
  // a diver, for scale
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(720, 372, 5, 0, 7);
  ctx.moveTo(720, 377);
  ctx.lineTo(720, 396);
  ctx.moveTo(712, 384);
  ctx.lineTo(728, 384);
  ctx.moveTo(720, 396);
  ctx.lineTo(714, 408);
  ctx.moveTo(720, 396);
  ctx.lineTo(726, 408);
  ctx.stroke();
  ctx.fillStyle = "#2b1b0c";
  ctx.textAlign = "center";
  ctx.font = `italic 19px ${SERIF}`;
  ctx.fillText("diver", 720, 432);
  ctx.font = `34px ${SCRIPT}`;
  ctx.fillText("The Neighbour, drawn from memory", 340, 470);
  return texture(c);
}

export function seaChart() {
  const [c, ctx] = canvas(900, 620);
  parchment(ctx, 900, 620, 65);
  const noise = makeNoise(66);
  ctx.strokeStyle = "rgba(40,70,80,.55)";
  ctx.lineWidth = 1.4;
  for (let ring = 1; ring < 15; ring++) {
    ctx.beginPath();
    for (let i = 0; i <= 160; i++) {
      const a = (i / 160) * Math.PI * 2;
      const wob = fbm(noise, (i % 160) / 10, ring * 0.35, 4, 16, 256) * 0.9 + 0.55;
      const x = 560 + Math.cos(a) * ring * 34 * wob;
      const y = 320 + Math.sin(a) * ring * 20 * wob;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = "#3a2410";
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.moveTo(150, 150);
    ctx.lineTo(150 + Math.cos(a) * (i % 4 ? 46 : 88), 150 + Math.sin(a) * (i % 4 ? 46 : 88));
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(150, 150, 40, 0, 7);
  ctx.stroke();
  ctx.fillStyle = "#2b1b0c";
  ctx.textAlign = "center";
  ctx.font = `600 22px ${SERIF}`;
  ctx.fillText("N", 150, 52);
  ctx.font = `600 40px ${SERIF}`;
  ctx.fillText("THE QUIET TRENCH", 450, 590);
  ctx.font = `italic 22px ${SERIF}`;
  ctx.fillText("4012 m · hotel", 420, 250);
  ctx.fillText("where she sleeps", 640, 400);
  ctx.strokeStyle = "#8c1c12";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(392, 262);
  ctx.lineTo(412, 282);
  ctx.moveTo(412, 262);
  ctx.lineTo(392, 282);
  ctx.stroke();
  return texture(c);
}

export function gaugeArt() {
  const [c, ctx] = canvas(512);
  parchment(ctx, 512, 512, 67);
  ctx.translate(256, 256);
  ctx.strokeStyle = ctx.fillStyle = "#231708";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i <= 60; i++) {
    const a = Math.PI * 0.75 + (i / 60) * Math.PI * 1.5;
    const big = i % 10 === 0;
    ctx.lineWidth = big ? 6 : 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (big ? 190 : 205), Math.sin(a) * (big ? 190 : 205));
    ctx.lineTo(Math.cos(a) * 228, Math.sin(a) * 228);
    ctx.stroke();
    if (big) {
      ctx.font = `600 34px ${SERIF}`;
      ctx.fillText(String(i / 10), Math.cos(a) * 152, Math.sin(a) * 152);
    }
  }
  ctx.font = `600 30px ${SERIF}`;
  ctx.fillText("DEPTH", 0, -66);
  ctx.font = `italic 24px ${SERIF}`;
  ctx.fillText("× 1000 metres", 0, 82);
  ctx.font = `600 42px ${SERIF}`;
  ctx.fillText("4012", 0, 148);
  return texture(c);
}

export function clockArt() {
  const [c, ctx] = canvas(512);
  parchment(ctx, 512, 512, 68);
  ctx.translate(256, 256);
  ctx.fillStyle = ctx.strokeStyle = "#231708";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 46px ${SERIF}`;
  ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(n, Math.cos(a) * 190, Math.sin(a) * 190);
  });
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    ctx.lineWidth = i % 5 ? 2 : 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 228, Math.sin(a) * 228);
    ctx.lineTo(Math.cos(a) * 244, Math.sin(a) * 244);
    ctx.stroke();
  }
  ctx.font = `italic 26px ${SERIF}`;
  ctx.fillText("UTC", 0, 92);
  return texture(c);
}

export function plaqueArt() {
  const [c, ctx] = canvas(600, 240);
  brassPlate(ctx, 600, 240);
  ctx.font = `600 54px ${SERIF}`;
  ctx.fillText("PLEASE DO NOT", 300, 88);
  ctx.fillText("CALL HER", 300, 160);
  return texture(c);
}

export function numberArt() {
  const [c, ctx] = canvas(400, 130);
  brassPlate(ctx, 400, 130);
  ctx.font = `600 78px ${SERIF}`;
  ctx.fillText("· 12 ·", 200, 68);
  return texture(c);
}

export function switchArt() {
  const [c, ctx] = canvas(320, 100);
  brassPlate(ctx, 320, 100);
  ctx.font = `600 52px ${SERIF}`;
  ctx.fillText("LAMPS", 160, 53);
  return texture(c);
}

export function cardArt() {
  const [c, ctx] = canvas(600, 400);
  const tex = texture(c);
  const draw = (title: string, name: string, note: string) => {
    parchment(ctx, 600, 400, 69);
    ctx.strokeStyle = "#8a6a2c";
    ctx.lineWidth = 6;
    ctx.strokeRect(22, 22, 556, 356);
    ctx.lineWidth = 2;
    ctx.strokeRect(34, 34, 532, 332);
    ctx.fillStyle = "#2b1b0c";
    ctx.textAlign = "center";
    ctx.font = `600 34px ${SERIF}`;
    ctx.fillText(title, 300, 100);
    let size = 76;
    do ctx.font = `${size}px ${SCRIPT}`;
    while (ctx.measureText(name).width > 500 && (size -= 4) > 26);
    ctx.fillText(name.length > 36 ? `${name.slice(0, 35)}…` : name, 300, 220);
    ctx.font = `italic 30px ${SERIF}`;
    ctx.fillText(note, 300, 320);
    tex.needsUpdate = true;
  };
  draw("TONIGHT", "…", "");
  return { texture: tex, draw };
}

export function ledgerArt() {
  const [c, ctx] = canvas(1024, 700);
  parchment(ctx, 1024, 700, 70);
  const g = ctx.createLinearGradient(450, 0, 574, 0);
  g.addColorStop(0, "rgba(60,30,0,0)");
  g.addColorStop(0.5, "rgba(60,30,0,.45)");
  g.addColorStop(1, "rgba(60,30,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(450, 0, 124, 700);
  ctx.strokeStyle = "rgba(80,110,140,.4)";
  ctx.lineWidth = 2;
  for (let y = 150; y < 660; y += 56) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(480, y);
    ctx.moveTo(544, y);
    ctx.lineTo(984, y);
    ctx.stroke();
  }
  ctx.fillStyle = "#2b1b0c";
  ctx.font = `600 42px ${SERIF}`;
  ctx.textAlign = "center";
  ctx.fillText("GUEST LEDGER", 262, 96);
  ctx.fillText("ROOM 12", 764, 96);
  ctx.textAlign = "left";
  ctx.fillStyle = "#1c2a4a";
  ctx.font = `34px ${SCRIPT}`;
  ["R. Okonkwo — 2 nights", "The Vasquez twins — 1", "Dr. Ilse Brandt — 30", "(she stayed awake)", "Captain Aurel — 4", "A. Lovelace — 3"].forEach((line, i) =>
    ctx.fillText(line, 56, 196 + i * 56),
  );
  ctx.textAlign = "center";
  ctx.font = `56px ${SCRIPT}`;
  ctx.fillText("Your name here", 764, 330);
  ctx.font = `italic 30px ${SERIF}`;
  ctx.fillText("click to book a stay", 764, 420);
  return texture(c);
}

export function globeArt() {
  const noise = makeNoise(71);
  return texture(
    pixels(512, (u, v) => {
      const land = fbm(noise, u * 7, v * 7, 5, 7);
      const grid = (u * 12) % 1 < 0.02 || (v * 8) % 1 < 0.02;
      const col: [number, number, number] = land > 0.53 ? mix([150, 122, 66], [186, 160, 98], (land - 0.53) * 6) : [52, 84, 84];
      return grid ? mix(col, [220, 200, 150], 0.45) : col;
    }),
  );
}

export function rugArt() {
  const size = 1024;
  const [c, ctx] = canvas(size);
  ctx.translate(512, 512);
  const ring = (r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 7);
    ctx.fill();
  };
  ring(512, "#3a1418");
  ring(486, "#a8843f");
  ring(470, "#152f3c");
  ctx.fillStyle = "#b99348";
  for (let i = 0; i < 72; i++) {
    ctx.save();
    ctx.rotate((i / 72) * Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(-18, -470);
    ctx.quadraticCurveTo(0, -420, 18, -470);
    ctx.fill();
    ctx.restore();
  }
  ring(400, "#a8843f");
  ring(390, "#451a1e");
  ring(330, "#122a36");
  // her, curled asleep around her own eye
  const spine = (u: number, offset: number) => {
    const angle = -2.6 + u * 5.1;
    const radius = 205 - u * 26 + offset;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  };
  const girth = (u: number) => 92 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.88)), 0.8) * (1 - u * 0.45) + 9;
  ctx.fillStyle = "#7fa6a0";
  ctx.beginPath();
  for (let i = 0; i <= 90; i++) ctx.lineTo(...spine(i / 90, girth(i / 90)));
  for (let i = 90; i >= 0; i--) ctx.lineTo(...spine(i / 90, -girth(i / 90) * 0.85));
  ctx.closePath();
  ctx.fill();
  // flukes
  const [tx, ty] = spine(1, 0);
  ctx.save();
  ctx.translate(tx, ty);
  ctx.rotate(-2.6 + 5.1 + Math.PI / 2);
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.bezierCurveTo(30, side * 14, 46, side * 66, 98, side * 92);
    ctx.bezierCurveTo(70, side * 42, 74, side * 16, 52, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // belly pleats, back freckles, one closed eye and one long fin
  ctx.strokeStyle = "#31585c";
  ctx.lineWidth = 4;
  for (const k of [0.3, 0.52, 0.72]) {
    ctx.beginPath();
    for (let i = 4; i <= 58; i++) ctx.lineTo(...spine(i / 100, -girth(i / 100) * 0.85 * k));
    ctx.stroke();
  }
  ctx.fillStyle = "#e4d7a8";
  for (let i = 8; i < 90; i += 5) {
    ctx.beginPath();
    ctx.arc(...spine(i / 100, girth(i / 100) * (0.45 + 0.2 * Math.sin(i))), 6 - i * 0.04, 0, 7);
    ctx.fill();
  }
  ctx.strokeStyle = "#122a36";
  ctx.lineWidth = 7;
  ctx.beginPath();
  const [ex, ey] = spine(0.13, 8);
  ctx.arc(ex, ey - 8, 17, 0.5, 2.6);
  ctx.stroke();
  ctx.fillStyle = "#5d8a86";
  ctx.beginPath();
  ctx.moveTo(...spine(0.27, 10));
  ctx.quadraticCurveTo(...spine(0.4, 190), ...spine(0.56, 118));
  ctx.quadraticCurveTo(...spine(0.44, 98), ...spine(0.38, 8));
  ctx.fill();
  // the eye at the centre
  ctx.fillStyle = "#c9a96a";
  ctx.beginPath();
  ctx.moveTo(-92, 0);
  ctx.quadraticCurveTo(0, -84, 92, 0);
  ctx.quadraticCurveTo(0, 84, -92, 0);
  ctx.fill();
  ring(36, "#451a1e");
  ring(19, "#0d1a22");
  ctx.fillStyle = "#f2e6bd";
  ctx.beginPath();
  ctx.arc(-9, -9, 6, 0, 7);
  ctx.fill();
  const image = ctx.getImageData(0, 0, size, size);
  const rnd = seeded(72);
  for (let i = 0; i < image.data.length; i += 4) {
    const x = (i / 4) % size;
    const y = Math.floor(i / 4 / size);
    const k = 0.78 + rnd() * 0.34 + (((x >> 2) + (y >> 2)) % 2) * 0.07;
    image.data[i] *= k;
    image.data[i + 1] *= k;
    image.data[i + 2] *= k;
  }
  ctx.putImageData(image, 0, 0);
  return texture(c);
}

/** Words painted in luminous paint, visible once the lamps are out. */
export function luminousWords(lines: string[], w: number, h: number) {
  const [c, ctx] = canvas(w, h);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#bfffe9";
  ctx.shadowColor = "#38ffc4";
  ctx.shadowBlur = 18;
  lines.forEach((line, i) => {
    let size = (h / lines.length) * 0.62;
    do ctx.font = `${size}px ${SCRIPT}`;
    while (ctx.measureText(line).width > w * 0.92 && (size -= 3) > 12);
    ctx.fillText(line, w / 2, (h / lines.length) * (i + 0.5));
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function labelTexture(text: string) {
  const [c, ctx] = canvas(256, 64);
  ctx.font = `600 30px ${SERIF}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "#000";
  ctx.shadowBlur = 8;
  ctx.fillStyle = "#cfeee8";
  ctx.fillText(text, 128, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
