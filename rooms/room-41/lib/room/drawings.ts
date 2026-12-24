import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from "three";
import type { Night } from "@/lib/booking/types";
import { seeded } from "./world";

export const SERIF = '"Old Standard TT", "Times New Roman", serif';

/** Pictures and lettering drawn on canvases at run time: dial, plates, pages, photograph. */
export class Drawing {
  readonly texture: CanvasTexture;
  readonly g: CanvasRenderingContext2D;
  constructor(readonly w: number, readonly h: number) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    this.g = canvas.getContext("2d")!;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
  }
  done(): this {
    this.texture.needsUpdate = true;
    return this;
  }
}

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, font: string, spacing = 0, align: CanvasTextAlign = "center") {
  g.font = font;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.letterSpacing = `${spacing}px`;
  g.fillText(s, x + (align === "center" ? spacing / 2 : 0), y);
}

/** Dial angle, clockwise from the top, for a depth in metres. The surface is at the top right, the deep at the top left. */
export function depthAngle(metres: number): number {
  return ((20 + (Math.min(4000, Math.max(-60, metres)) / 4000) * 320) * Math.PI) / 180;
}

export function drawDial(): Drawing {
  const d = new Drawing(1024, 1024), g = d.g, c = 512;
  const card = g.createRadialGradient(c, c, 60, c, c, 512);
  card.addColorStop(0, "#efe6cf");
  card.addColorStop(0.8, "#e4d8ba");
  card.addColorStop(1, "#b9a77c");
  g.fillStyle = card;
  g.fillRect(0, 0, 1024, 1024);
  const at = (a: number, r: number): [number, number] => [c + Math.sin(a) * r, c - Math.cos(a) * r];
  g.strokeStyle = g.fillStyle = "#1c1a17";
  g.lineWidth = 3;
  g.beginPath();
  g.arc(c, c, 468, 0, 7);
  g.stroke();
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(c, c, 455, 0, 7);
  g.stroke();
  for (let m = 0; m <= 4000; m += 50) {
    const a = depthAngle(m), major = m % 500 === 0, half = m % 250 === 0;
    g.lineWidth = major ? 7 : half ? 4 : 2;
    g.beginPath();
    g.moveTo(...at(a, 455));
    g.lineTo(...at(a, major ? 400 : half ? 418 : 432));
    g.stroke();
    if (major) {
      const [x, y] = at(a, 352);
      if (m > 0) text(g, String(m), x, y, `400 ${m % 1000 === 0 ? 62 : 44}px ${SERIF}`);
    }
  }
  const [sx, sy] = at(depthAngle(0) + 0.02, 345);
  g.save();
  g.fillStyle = "#1f5f78";
  text(g, "SKY", sx + 6, sy + 4, `700 46px ${SERIF}`, 4);
  g.restore();
  // Four fathoms of engraved water.
  g.strokeStyle = "rgba(31,95,120,.55)";
  g.lineWidth = 2.2;
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    for (let x = -120 + i * 14; x <= 120 - i * 14; x += 4) g.lineTo(c + x, 660 + i * 17 + Math.sin(x * 0.09 + i) * 5);
    g.stroke();
  }
  g.fillStyle = "#1c1a17";
  text(g, "METRES", c, 368, `400 40px ${SERIF}`, 10);
  text(g, "of water above", c, 410, `italic 400 34px ${SERIF}`);
  return d.done();
}

/** Letters cut into brass and filled with black wax. `map` multiplies the metal. */
export function drawPlate(lines: string[], w: number, h: number, size: number, style: "brass" | "enamel" = "brass"): Drawing {
  const d = new Drawing(w, h), g = d.g;
  if (style === "brass") {
    g.fillStyle = "#e9b96b";
    g.fillRect(0, 0, w, h);
    const rnd = seeded(w + h);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? "60,34,10" : "255,232,180"},${0.05 * rnd()})`;
      g.fillRect(rnd() * w, rnd() * h, 40 + rnd() * w * 0.4, 1);
    }
  } else {
    g.fillStyle = "#efe9da";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#23282b";
    g.lineWidth = h * 0.035;
    g.strokeRect(h * 0.09, h * 0.09, w - h * 0.18, h - h * 0.18);
  }
  lines.forEach((line, i) => {
    const y = h / 2 + (i - (lines.length - 1) / 2) * size * 1.22;
    if (style === "brass") {
      g.fillStyle = "rgba(255,240,200,.65)";
      text(g, line, w / 2 + 1.5, y + 2.5, `700 ${size}px ${SERIF}`, size * 0.1);
    }
    g.fillStyle = style === "brass" ? "#1d1206" : "#1b2023";
    text(g, line, w / 2, y, `700 ${size}px ${SERIF}`, size * 0.1);
  });
  return d.done();
}

function paper(g: CanvasRenderingContext2D, w: number, h: number, seed: number) {
  g.fillStyle = "#e6d9b8";
  g.fillRect(0, 0, w, h);
  const rnd = seeded(seed);
  for (let i = 0; i < 46; i++) {
    const x = rnd() * w, y = rnd() * h, r = 40 + rnd() * 240;
    const stain = g.createRadialGradient(x, y, 0, x, y, r);
    stain.addColorStop(0, `rgba(150,112,52,${0.05 * rnd()})`);
    stain.addColorStop(1, "rgba(150,112,52,0)");
    g.fillStyle = stain;
    g.fillRect(0, 0, w, h);
  }
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const INK = "#20262f";

/** The left page of the open log: the next fortnight, live from the booking system. */
export function drawRegister(d: Drawing, nights: Night[] | null) {
  const { g, w, h } = d;
  paper(g, w, h, 3);
  g.fillStyle = INK;
  text(g, "Register of Nights", w / 2, 74, `400 58px ${SERIF}`);
  g.strokeStyle = "rgba(140,52,40,.7)";
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(560, 120);
  g.lineTo(560, h - 60);
  g.stroke();
  const top = 130, step = (h - top - 60) / 14;
  for (let i = 0; i < 14; i++) {
    const y = top + step * (i + 0.5);
    g.strokeStyle = "rgba(60,90,120,.32)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(56, y + step / 2);
    g.lineTo(w - 56, y + step / 2);
    g.stroke();
    const night = nights?.[i];
    if (!night) continue;
    const date = new Date(`${night.date}T00:00:00Z`);
    g.fillStyle = INK;
    text(g, `${DAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`, 70, y + 2, `400 37px ${SERIF}`, 0, "left");
    g.fillStyle = night.available ? "#1f6a5c" : "#8c3428";
    text(g, night.available ? "free" : "taken", 600, y + 2, `italic 400 39px ${SERIF}`, 0, "left");
  }
  d.done();
}

export function drawInvitation(d: Drawing) {
  const { g, w, h } = d;
  paper(g, w, h, 8);
  g.fillStyle = INK;
  text(g, "The Lantern Room", w / 2, 150, `400 68px ${SERIF}`);
  g.fillRect(w / 2 - 90, 205, 180, 2.5);
  const lines = ["Whoever keeps the light tonight", "writes their name here.", "", "The bed is made.", "The stove has coal until morning.", "The lamp may be put out,", "but look outside before", "you light it again."];
  lines.forEach((l, i) => text(g, l, w / 2, 300 + i * 62, `italic 400 43px ${SERIF}`));
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.strokeRect(w / 2 - 200, h - 215, 400, 96);
  text(g, "Open the book", w / 2, h - 165, `400 48px ${SERIF}`);
  d.done();
}

/** The only photograph: the lighthouse on its cliff, the summer before. */
export function drawPhotograph(): Drawing {
  const d = new Drawing(390, 510), { g, w, h } = d;
  const sky = g.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, "#a8946c");
  sky.addColorStop(1, "#d8c69c");
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  const sea = g.createLinearGradient(0, h * 0.6, 0, h);
  sea.addColorStop(0, "#94805a");
  sea.addColorStop(1, "#5b4b32");
  g.fillStyle = sea;
  g.fillRect(0, h * 0.6, w, h);
  const rnd = seeded(1896);
  g.fillStyle = "rgba(226,212,174,.4)";
  for (let i = 0; i < 150; i++) g.fillRect(rnd() * w, h * 0.61 + rnd() * h * 0.36, 8 + rnd() * 26, 1.2);
  g.fillStyle = "#3a2e1e";
  g.beginPath();
  g.moveTo(w, h * 0.44);
  for (const [x, y] of [[0.74, 0.45], [0.60, 0.455], [0.5, 0.47], [0.455, 0.50], [0.44, 0.57], [0.40, 0.62], [0.41, 0.70], [0.36, 0.78], [0.35, 0.9], [0.3, 1]]) g.lineTo(x * w, y * h);
  g.lineTo(w, h);
  g.fill();
  g.fillStyle = "#e9dcb8";
  g.beginPath();
  g.moveTo(0.585 * w, 0.46 * h);
  g.lineTo(0.615 * w, 0.20 * h);
  g.lineTo(0.705 * w, 0.20 * h);
  g.lineTo(0.735 * w, 0.46 * h);
  g.fill();
  g.fillStyle = "#6b573a";
  g.fillRect(0.597 * w, 0.30 * h, 0.128 * w, 0.055 * h);
  g.fillStyle = "#33281a";
  g.fillRect(0.595 * w, 0.192 * h, 0.13 * w, 0.011 * h);
  g.fillRect(0.625 * w, 0.135 * h, 0.07 * w, 0.058 * h);
  g.beginPath();
  g.arc(0.66 * w, 0.137 * h, 0.04 * w, Math.PI, 0);
  g.fill();
  g.fillStyle = "#fff6d8";
  g.fillRect(0.637 * w, 0.147 * h, 0.046 * w, 0.038 * h);
  // Somebody stands at the edge, waving or shading their eyes.
  g.fillStyle = "#241c12";
  g.fillRect(0.502 * w, 0.437 * h, 0.014 * w, 0.034 * h);
  g.beginPath();
  g.arc(0.509 * w, 0.43 * h, 0.009 * w, 0, 7);
  g.fill();
  g.strokeStyle = "#241c12";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0.509 * w, 0.447 * h);
  g.lineTo(0.531 * w, 0.428 * h);
  g.stroke();
  const fade = g.createRadialGradient(w / 2, h / 2, 120, w / 2, h / 2, 330);
  fade.addColorStop(0, "rgba(40,26,10,0)");
  fade.addColorStop(1, "rgba(40,26,10,.55)");
  g.fillStyle = fade;
  g.fillRect(0, 0, w, h);
  return d.done();
}

export function drawClock(d: Drawing, now: Date) {
  const { g } = d, c = d.w / 2;
  g.fillStyle = "#efe8d6";
  g.fillRect(0, 0, d.w, d.h);
  g.fillStyle = g.strokeStyle = "#1a1a1a";
  ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
    const a = (i * Math.PI) / 6;
    g.save();
    g.translate(c + Math.sin(a) * c * 0.76, c - Math.cos(a) * c * 0.76);
    g.rotate(a);
    text(g, n, 0, 0, `700 ${c * 0.2}px ${SERIF}`);
    g.restore();
  });
  const hand = (a: number, r: number, width: number) => {
    g.lineWidth = width;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(c - Math.sin(a) * r * 0.16, c + Math.cos(a) * r * 0.16);
    g.lineTo(c + Math.sin(a) * r, c - Math.cos(a) * r);
    g.stroke();
  };
  const minutes = now.getMinutes();
  hand(((now.getHours() % 12) + minutes / 60) * (Math.PI / 6), c * 0.46, c * 0.05);
  hand(minutes * (Math.PI / 30), c * 0.68, c * 0.032);
  g.beginPath();
  g.arc(c, c, c * 0.05, 0, 7);
  g.fill();
  d.done();
}
