import * as THREE from "three";
import { seeded } from "./shared";

/** Everything with writing on it is drawn here, on canvases. */
export const PRINT = '"Old Standard TT", Georgia, serif';
export const TITLE = '"IM Fell DW Pica", Georgia, serif';
export const HAND = '"La Belle Aurore", "Snell Roundhand", cursive';

const INK = "#2a2630", RED = "#8e2a20", PAPER = "#e9dcbc";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
}

function texture(c: HTMLCanvasElement, flip = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.flipY = flip;
  return t;
}

function agedPaper(g: CanvasRenderingContext2D, w: number, h: number, seed: number, tone = PAPER) {
  const random = seeded(seed);
  g.fillStyle = tone;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const x = random() * w, y = random() * h, r = (0.05 + random() * 0.3) * w;
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, `rgba(${random() < 0.5 ? "120,84,40" : "255,246,220"},${0.02 + random() * 0.05})`);
    s.addColorStop(1, "rgba(120,84,40,0)");
    g.fillStyle = s;
    g.fillRect(0, 0, w, h);
  }
  g.strokeStyle = "rgba(110,80,40,.05)";
  for (let i = 0; i < 500; i++) {
    const x = random() * w, y = random() * h, a = random() * 6.28, l = 4 + random() * 16;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const e = g.createLinearGradient(0, 0, 0, h);
  e.addColorStop(0, "rgba(90,58,22,.22)"); e.addColorStop(0.05, "rgba(90,58,22,0)"); e.addColorStop(0.95, "rgba(90,58,22,0)"); e.addColorStop(1, "rgba(90,58,22,.26)");
  g.fillStyle = e;
  g.fillRect(0, 0, w, h);
}

function wrapped(g: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, line: number) {
  let row = "";
  for (const word of text.split(" ")) {
    if (g.measureText(`${row} ${word}`).width > width && row) { g.fillText(row, x, y); y += line; row = word; }
    else row = row ? `${row} ${word}` : word;
  }
  g.fillText(row, x, y);
  return y + line;
}

/** The keeper's log. The same words appear in the booking book, so they live in one place. */
export const KEEPERS_LOG: [string, string][] = [
  ["14 Nov. 1911", "Rock went from under us at ten past four. Sank standing up. The lamp did not so much as flicker."],
  ["15 Nov. 1911", "On the bottom, and dry. Wound the clockwork. Lit up at dusk, or what I judge to be dusk."],
  ["2 Feb. 1912", "No ships to warn. Kept the light anyway."],
  ["9 Oct. 1923", "The Halcyon came down beside us in the night. I like to think she was making for the lamp."],
  ["3 Mar. 1931", "Painted the sky on the dome as I remember it. Best seen with the lamp out."],
  ["21 Mar. 1931", "Sounded the fog signal, out of habit. Something answered. The same two notes."],
  ["22 Mar. 1931", "Not to be sounded for sport. She comes a long way."],
];

export function logPage() {
  const w = 900, h = 1230, { c, g } = canvas(w, h);
  agedPaper(g, w, h, 3);
  g.fillStyle = INK; g.textAlign = "center";
  g.font = `44px ${TITLE}`; g.fillText("Morrow Rock Light", w / 2, 92);
  g.font = `italic 25px ${PRINT}`; g.fillText("Keeper’s Log", w / 2, 128);
  g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(60, 158, w - 120, h - 236); g.lineWidth = 1; g.strokeRect(66, 164, w - 132, h - 248);
  g.beginPath(); g.moveTo(236, 164); g.lineTo(236, h - 84); g.strokeStyle = RED; g.stroke();
  g.strokeStyle = "rgba(60,80,120,.22)";
  for (let y = 214; y < h - 90; y += 42) { g.beginPath(); g.moveTo(68, y); g.lineTo(w - 68, y); g.stroke(); }
  g.textAlign = "left";
  let y = 206;
  for (const [date, text] of KEEPERS_LOG) {
    g.fillStyle = "#3a3a55"; g.font = `29px ${HAND}`; g.fillText(date, 80, y);
    g.fillStyle = "#23233a"; g.font = `35px ${HAND}`; y = wrapped(g, text, 254, y, w - 350, 42);
  }
  return texture(c);
}

export type Night = { date: string; available: boolean };

/** The facing page: the nights ahead, struck out in ink as they are taken. */
export function nightsPage() {
  const w = 900, h = 1230, { c, g } = canvas(w, h), t = texture(c);
  const draw = (nights: Night[] | null) => {
    agedPaper(g, w, h, 8);
    g.fillStyle = INK; g.textAlign = "center";
    g.font = `44px ${TITLE}`; g.fillText("The Nights Ahead", w / 2, 92);
    g.font = `italic 25px ${PRINT}`; g.fillText("struck through when taken", w / 2, 128);
    g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(60, 158, w - 120, h - 236);
    const cols = 5, rows = 7, cw = (w - 120) / cols, ch = (h - 236) / rows, random = seeded(12);
    for (let i = 0; i < cols * rows; i++) {
      const x = 60 + (i % cols) * cw, y = 158 + Math.floor(i / cols) * ch, night = nights?.[i];
      g.strokeStyle = "rgba(42,38,48,.5)"; g.lineWidth = 1; g.strokeRect(x, y, cw, ch);
      if (!night) continue;
      const day = new Date(`${night.date}T00:00:00Z`);
      g.fillStyle = INK; g.font = `46px ${PRINT}`; g.fillText(String(day.getUTCDate()), x + cw / 2, y + 74);
      g.font = `italic 21px ${PRINT}`; g.fillText(day.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }), x + cw / 2, y + 34);
      if (i === 0 || day.getUTCDate() === 1) { g.fillStyle = RED; g.font = `23px ${PRINT}`; g.fillText(day.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }), x + cw / 2, y + 110); }
      if (!night.available) {
        g.strokeStyle = "rgba(142,42,32,.9)"; g.lineWidth = 5; g.lineCap = "round";
        for (const s of [1, -1]) { g.beginPath(); g.moveTo(x + 26 + random() * 14, y + ch / 2 - s * (38 + random() * 14)); g.quadraticCurveTo(x + cw / 2, y + ch / 2 + random() * 16 - 8, x + cw - 26 - random() * 14, y + ch / 2 + s * (38 + random() * 14)); g.stroke(); }
      }
    }
    t.needsUpdate = true;
  };
  draw(null);
  return { texture: t, draw };
}

/** Soundings around a rock that is no longer there. */
export function chart(height: (x: number, y: number) => number) {
  const w = 1320, h = 960, { c, g } = canvas(w, h), random = seeded(41);
  agedPaper(g, w, h, 21, "#e4d8b8");
  const step = 10, nx = w / step, ny = h / step;
  const f = (i: number, j: number) => {
    const x = i / nx - 0.36, y = (j / ny - 0.44) * 0.73;
    return height(i * 0.045, j * 0.045) * 0.55 + 1.25 * Math.exp(-(x * x + y * y) * 26) - 0.75 * Math.exp(-((x - 0.3) ** 2 + (y - 0.12) ** 2) * 18);
  };
  g.fillStyle = "rgba(92,132,140,.13)";
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (f(i, j) < 0.2) g.fillRect(i * step, j * step, step + 0.5, step + 0.5);
  for (let l = -5; l < 14; l++) {
    const v = l * 0.12; g.strokeStyle = l % 4 === 0 ? "rgba(58,74,92,.8)" : "rgba(58,74,92,.36)"; g.lineWidth = l % 4 === 0 ? 1.7 : 1; g.beginPath();
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = f(i, j) - v, b = f(i + 1, j) - v, d = f(i, j + 1) - v, e = f(i + 1, j + 1) - v, p: number[][] = [];
      if (a * b < 0) p.push([i + a / (a - b), j]); if (b * e < 0) p.push([i + 1, j + b / (b - e)]); if (d * e < 0) p.push([i + d / (d - e), j + 1]); if (a * d < 0) p.push([i, j + a / (a - d)]);
      for (let k = 0; k + 1 < p.length; k += 2) { g.moveTo(p[k][0] * step, p[k][1] * step); g.lineTo(p[k + 1][0] * step, p[k + 1][1] * step); }
    }
    g.stroke();
  }
  g.fillStyle = INK; g.textAlign = "center"; g.font = `18px ${PRINT}`;
  for (let k = 0; k < 150; k++) { const i = random() * nx, j = random() * ny, v = f(i, j); if (v < 0.95) g.fillText(String(Math.round(2083 * Math.min(1, Math.max(0.01, (0.95 - v) / 1.35)))), i * step, j * step); }
  const rx = 0.36 * w, ry = 0.44 * h, lx = 0.66 * w, ly = 0.60 * h;
  g.strokeStyle = RED; g.lineWidth = 3; g.setLineDash([12, 9]); g.beginPath(); g.moveTo(rx, ry); g.quadraticCurveTo((rx + lx) / 2, ry - 40, lx, ly); g.stroke(); g.setLineDash([]);
  g.beginPath(); g.moveTo(rx - 13, ry - 13); g.lineTo(rx + 13, ry + 13); g.moveTo(rx + 13, ry - 13); g.lineTo(rx - 13, ry + 13); g.stroke();
  g.beginPath(); g.arc(lx, ly, 11, 0, 6.3); g.fillStyle = RED; g.fill();
  for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; g.beginPath(); g.moveTo(lx + Math.cos(a) * 17, ly + Math.sin(a) * 17); g.lineTo(lx + Math.cos(a) * 29, ly + Math.sin(a) * 29); g.stroke(); }
  g.fillStyle = "#6e2018"; g.font = `36px ${HAND}`; g.fillText("stood here", rx - 90, ry - 26); g.fillText("stands here", lx + 118, ly + 46);
  g.beginPath(); g.arc(0.745 * w, 0.47 * h, 6, 0, 6.3); g.fill(); g.font = `30px ${HAND}`; g.fillText("Halcyon", 0.745 * w + 62, 0.47 * h + 4);
  const cx = 0.86 * w, cy = 0.80 * h; g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = 1.2;
  for (const r of [86, 80, 62]) { g.beginPath(); g.arc(cx, cy, r, 0, 6.3); g.stroke(); }
  for (let k = 0; k < 72; k++) { const a = (k * Math.PI) / 36; g.beginPath(); g.moveTo(cx + Math.cos(a) * 80, cy + Math.sin(a) * 80); g.lineTo(cx + Math.cos(a) * (k % 6 ? 74 : 66), cy + Math.sin(a) * (k % 6 ? 74 : 66)); g.stroke(); }
  for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4, r = k % 2 ? 40 : 60; g.beginPath(); g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.lineTo(cx + Math.cos(a + 0.5) * 11, cy + Math.sin(a + 0.5) * 11); g.lineTo(cx, cy); g.fill(); g.beginPath(); g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.lineTo(cx + Math.cos(a - 0.5) * 11, cy + Math.sin(a - 0.5) * 11); g.lineTo(cx, cy); g.stroke(); }
  g.fillStyle = "#e4d8b8"; g.fillRect(56, h - 246, 408, 190); g.strokeRect(56, h - 246, 408, 190); g.strokeRect(62, h - 240, 396, 178);
  g.fillStyle = INK; g.font = `44px ${TITLE}`; g.fillText("Morrow Rock", 260, h - 180); g.font = `italic 23px ${PRINT}`; g.fillText("and the deep to the eastward", 260, h - 144); g.font = `19px ${PRINT}`; g.fillText("SOUNDINGS IN FATHOMS", 260, h - 106); g.font = `italic 18px ${PRINT}`; g.fillText("surveyed 1888, corrected by hand", 260, h - 80);
  g.lineWidth = 3; g.strokeRect(28, 28, w - 56, h - 56); g.lineWidth = 1; g.strokeRect(38, 38, w - 76, h - 76);
  return texture(c);
}

export function dial(kind: "clock" | "depth" | "gauge") {
  const n = 512, { c, g } = canvas(n, n), m = n / 2;
  g.fillStyle = "#ece2c8"; g.fillRect(0, 0, n, n);
  const s = g.createRadialGradient(m, m, 60, m, m, m); s.addColorStop(0, "rgba(120,80,30,0)"); s.addColorStop(1, "rgba(120,80,30,.35)"); g.fillStyle = s; g.fillRect(0, 0, n, n);
  g.strokeStyle = g.fillStyle = INK; g.textAlign = "center"; g.textBaseline = "middle";
  const ring = (r: number, lw: number) => { g.lineWidth = lw; g.beginPath(); g.arc(m, m, r, 0, 6.3); g.stroke(); };
  const tick = (a: number, r0: number, r1: number, lw: number) => { g.lineWidth = lw; g.beginPath(); g.moveTo(m + Math.sin(a) * r0, m - Math.cos(a) * r0); g.lineTo(m + Math.sin(a) * r1, m - Math.cos(a) * r1); g.stroke(); };
  ring(238, 3);
  if (kind === "clock") {
    for (let i = 0; i < 60; i++) tick((i / 60) * Math.PI * 2, i % 5 ? 226 : 214, 236, i % 5 ? 2 : 6);
    g.font = `50px ${PRINT}`; "XII I II III IV V VI VII VIII IX X XI".split(" ").forEach((t, i) => { const a = (i / 12) * Math.PI * 2; g.save(); g.translate(m + Math.sin(a) * 178, m - Math.cos(a) * 178); g.rotate(a); g.fillText(t, 0, 0); g.restore(); });
    g.font = `italic 24px ${PRINT}`; g.fillText("Hotel time", m, m + 78);
  } else {
    const deep = kind === "depth", a0 = -2.35, a1 = 2.35;
    for (let i = 0; i <= 50; i++) tick(a0 + ((a1 - a0) * i) / 50, i % 5 ? 218 : 204, 236, i % 5 ? 2 : 5);
    g.font = `32px ${PRINT}`; for (let i = 0; i <= 10; i++) { const a = a0 + ((a1 - a0) * i) / 10; if (!deep || i % 2 === 0) g.fillText(String(deep ? i * 250 : i * 10), m + Math.sin(a) * 168, m - Math.cos(a) * 168); }
    g.font = `38px ${TITLE}`; g.fillText(deep ? "Fathoms" : "Air", m, m + 78); g.font = `italic 22px ${PRINT}`; g.fillText(deep ? "beneath the surface" : "lbs. to the square inch", m, m + 112);
    if (deep) { const a = a0 + (a1 - a0) * (2083 / 2500); g.strokeStyle = "#15151a"; tick(a, -44, 196, 9); g.beginPath(); g.arc(m, m, 18, 0, 6.3); g.fillStyle = "#15151a"; g.fill(); }
  }
  return texture(c);
}

/** The corridor of the hotel as seen through the porthole: warm, and somebody has left the lights on. */
export function corridor() {
  const n = 512, { c, g } = canvas(n, n), m = n / 2;
  g.fillStyle = "#1c0d06"; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 9; i++) {
    const k = Math.pow(0.74, i), r = 330 * k, y = m + 14 * (1 - k), l = 0.30 + i * 0.085;
    const s = g.createRadialGradient(m, y - r * 0.55, r * 0.05, m, y, r * 1.05); s.addColorStop(0, `rgba(255,${200 + i * 5},130,${l})`); s.addColorStop(1, `rgba(120,46,20,${l * 0.7})`);
    g.fillStyle = s; g.beginPath(); g.moveTo(m - r, y + r); g.lineTo(m - r, y - r * 0.2); g.arc(m, y - r * 0.2, r, Math.PI, 0); g.lineTo(m + r, y + r); g.fill();
    g.strokeStyle = `rgba(40,14,6,${0.75 - i * 0.05})`; g.lineWidth = 16 * k; g.stroke();
    g.fillStyle = `rgba(${130 + i * 8},24,20,.95)`; g.beginPath(); g.moveTo(m - r * 0.42, y + r); g.lineTo(m + r * 0.42, y + r); g.lineTo(m + r * 0.31, y + r * 0.72); g.lineTo(m - r * 0.31, y + r * 0.72); g.fill();
    for (const q of [-1, 1]) { const x = m + q * r * 0.86, b = g.createRadialGradient(x, y - r * 0.12, 0, x, y - r * 0.12, r * 0.34); b.addColorStop(0, "rgba(255,240,196,1)"); b.addColorStop(0.2, "rgba(255,190,100,.7)"); b.addColorStop(1, "rgba(255,150,60,0)"); g.fillStyle = b; g.fillRect(0, 0, n, n); }
  }
  return texture(c);
}

export function record() {
  const n = 512, { c, g } = canvas(n, n), m = n / 2;
  g.fillStyle = "#0c0c0e"; g.fillRect(0, 0, n, n);
  for (let r = 92; r < 250; r += 1.6) { g.strokeStyle = `rgba(255,255,255,${0.02 + 0.05 * Math.abs(Math.sin(r * 1.7) * Math.sin(r * 0.31))})`; g.lineWidth = 0.8; g.beginPath(); g.arc(m, m, r, 0, 6.3); g.stroke(); }
  g.fillStyle = "#7c2019"; g.beginPath(); g.arc(m, m, 84, 0, 6.3); g.fill(); g.strokeStyle = "#dcb365"; g.lineWidth = 2; g.beginPath(); g.arc(m, m, 77, 0, 6.3); g.stroke();
  g.fillStyle = "#ead7a4"; g.textAlign = "center"; g.font = `21px ${TITLE}`; g.fillText("The Morrow Waltz", m, m - 32); g.font = `italic 13px ${PRINT}`; g.fillText("played by the keeper", m, m + 38); g.fillText("for nobody in particular", m, m + 54);
  g.fillStyle = "#0c0c0e"; g.beginPath(); g.arc(m, m, 5, 0, 6.3); g.fill();
  return texture(c);
}

/** Letters alone, to be laid over brass or marble. */
export function lettering(lines: { text: string; size: number; y: number; font?: string; italic?: boolean; spacing?: number }[], w: number, h: number, color: string, ground?: string) {
  const { c, g } = canvas(w, h);
  if (ground) { g.fillStyle = ground; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 10); g.fill(); g.strokeStyle = color; g.lineWidth = 3; g.beginPath(); g.roundRect(14, 14, w - 28, h - 28, 6); g.stroke(); }
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle";
  for (const l of lines) {
    g.font = `${l.italic ? "italic " : ""}${l.size}px ${l.font ?? PRINT}`;
    (g as unknown as { letterSpacing: string }).letterSpacing = `${l.spacing ?? 0}px`;
    g.fillText(l.text, w / 2 + (l.spacing ?? 0) / 2, l.y);
  }
  return texture(c);
}

export async function loadFonts() {
  await Promise.allSettled([`20px ${PRINT}`, `italic 20px ${PRINT}`, `20px ${TITLE}`, `20px ${HAND}`].map((f) => document.fonts.load(f, "Morrow Rock ’")));
}
