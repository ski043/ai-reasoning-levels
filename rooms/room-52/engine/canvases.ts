// Surfaces the engine paints itself: the calendar board, the guest ledger,
// name tags, the sign, the plaque on the globe, the clock and the painting.
// One canvas each, shared by all room levels, so every room agrees.

import * as THREE from "three";

const SERIF = `"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif`;
const SCRIPT = `"Snell Roundhand", "Apple Chancery", "Segoe Script", "URW Chancery L", cursive`;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface Painted {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

export function painted(width: number, height: number): Painted {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { canvas, g, texture };
}

/** Shrinks the font until the text fits. */
function fit(g: CanvasRenderingContext2D, text: string, width: number, size: number, font: (px: number) => string): number {
  let px = size;
  do {
    g.font = font(px);
    if (g.measureText(text).width <= width) break;
    px -= 2;
  } while (px > 10);
  return px;
}

export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  const chars = [...first];
  return chars.length > 12 ? `${chars.slice(0, 11).join("")}…` : first;
}

function seeded(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, color: string, count: number, seed: number, size = 2) {
  const r = seeded(seed);
  g.fillStyle = color;
  for (let i = 0; i < count; i++) g.fillRect(r() * w, r() * h, size * r() + 0.5, size * r() + 0.5);
}

// ────────────────────────────── calendar board ───────────────────────────────

export interface BoardDay {
  date: string;
  state: "free" | "booked" | "held" | "past";
  today: boolean;
}

export function drawBoard(p: Painted, days: BoardDay[]): void {
  const { g, canvas } = p;
  const W = canvas.width;
  const H = canvas.height;
  g.fillStyle = "#14322a";
  g.fillRect(0, 0, W, H);
  speckle(g, W, H, "rgba(255,255,255,0.035)", 5000, 4);
  g.strokeStyle = "#c9a45c";
  g.lineWidth = 4;
  g.strokeRect(14, 14, W - 28, H - 28);

  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#f1dfae";
  g.font = `italic 56px ${SERIF}`;
  g.fillText("Nights in Room 52", W / 2, 66);
  const first = days[0]?.date;
  const last = days[days.length - 1]?.date;
  if (first && last) {
    const month = (d: string) => MONTHS[Number(d.slice(5, 7)) - 1];
    g.font = `26px ${SERIF}`;
    g.fillStyle = "#c9a45c";
    const span = month(first) === month(last) ? month(first) : `${month(first)} — ${month(last)}`;
    g.fillText(`${span} ${last.slice(0, 4)}`, W / 2, 114);
  }
  const cols = 7;
  const rows = Math.ceil(days.length / cols);
  const gx = 44;
  const gy = 176;
  const cw = (W - gx * 2) / cols;
  const ch = (H - gy - 74) / rows;
  g.font = `24px ${SERIF}`;
  g.fillStyle = "#9fbfae";
  ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((d, i) => g.fillText(d, gx + cw * (i + 0.5), 152));

  days.forEach((day, i) => {
    const x = gx + cw * (i % cols) + 5;
    const y = gy + ch * Math.floor(i / cols) + 5;
    const w = cw - 10;
    const h = ch - 10;
    const past = day.state === "past";
    g.globalAlpha = past ? 0.28 : 1;
    g.fillStyle = day.state === "booked" ? "#8e2029" : day.state === "held" ? "#b07a1e" : past ? "#46604f" : "#efe5cc";
    g.beginPath();
    g.roundRect(x, y, w, h, 8);
    g.fill();
    const ink = day.state === "free" ? "#1d3b30" : "#fdf3dc";
    g.fillStyle = ink;
    g.font = `bold 32px ${SERIF}`;
    g.fillText(String(Number(day.date.slice(8, 10))), x + w / 2, y + h * (day.state === "free" || past ? 0.5 : 0.4));
    if (day.state === "booked" || day.state === "held") {
      g.font = `italic 18px ${SERIF}`;
      g.fillText(day.state === "booked" ? "taken" : "held", x + w / 2, y + h * 0.77);
    }
    g.globalAlpha = 1;
    if (day.today) {
      g.strokeStyle = "#ffd977";
      g.lineWidth = 6;
      g.beginPath();
      g.roundRect(x - 3, y - 3, w + 6, h + 6, 11);
      g.stroke();
    }
  });
  g.font = `italic 27px ${SERIF}`;
  g.fillStyle = "#cfe0d4";
  g.fillText("cream is free — touch the board to book", W / 2, H - 42);
  p.texture.needsUpdate = true;
}

// ───────────────────────────────── the ledger ────────────────────────────────

export function drawLedger(p: Painted, lines: { when: string; who: string }[]): void {
  const { g, canvas } = p;
  const W = canvas.width;
  const H = canvas.height;
  g.fillStyle = "#efe3c3";
  g.fillRect(0, 0, W, H);
  speckle(g, W, H, "rgba(120,80,30,0.10)", 3500, 9);
  const gutter = g.createLinearGradient(W / 2 - 46, 0, W / 2 + 46, 0);
  gutter.addColorStop(0, "rgba(80,50,20,0)");
  gutter.addColorStop(0.5, "rgba(80,50,20,0.38)");
  gutter.addColorStop(1, "rgba(80,50,20,0)");
  g.fillStyle = gutter;
  g.fillRect(W / 2 - 46, 0, 92, H);
  g.strokeStyle = "rgba(90,70,50,0.25)";
  g.lineWidth = 2;
  for (let y = 150; y < H - 40; y += 58) {
    g.beginPath();
    g.moveTo(40, y);
    g.lineTo(W / 2 - 40, y);
    g.moveTo(W / 2 + 40, y);
    g.lineTo(W - 40, y);
    g.stroke();
  }
  g.fillStyle = "#3a2414";
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.font = `64px ${SCRIPT}`;
  g.fillText("Guest Ledger", W / 4, 100);
  g.font = `44px ${SCRIPT}`;
  g.fillText("who is expected", (3 * W) / 4, 100);
  g.textAlign = "left";
  g.font = `34px ${SCRIPT}`;
  [
    "Room 52, the Snow Globe Suite.",
    "Touch this book to reserve",
    "a night, hold one, change",
    "your plans, or wait for a",
    "night that is taken.",
  ].forEach((t, i) => g.fillText(t, 52, 198 + i * 58));
  if (lines.length === 0) {
    g.fillText("Nobody yet.", W / 2 + 56, 198);
    g.fillText("The first line is yours.", W / 2 + 56, 256);
  }
  lines.slice(0, 7).forEach((line, i) => {
    const y = 198 + i * 58;
    g.font = `26px ${SERIF}`;
    g.fillText(line.when, W / 2 + 52, y);
    const name = firstName(line.who);
    fit(g, name, W / 2 - 290, 36, (px) => `${px}px ${SCRIPT}`);
    g.fillText(name, W / 2 + 250, y);
  });
  p.texture.needsUpdate = true;
}

// ──────────────────────────── stockings and parcels ──────────────────────────

export function drawStockingName(p: Painted, name: string, hint: boolean): void {
  const { g, canvas } = p;
  const W = canvas.width;
  const H = canvas.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = "#f3ecdc";
  g.beginPath();
  g.roundRect(4, 14, W - 8, H - 28, 30);
  g.fill();
  speckle(g, W, H, "rgba(150,120,90,0.25)", 500, 2, 3);
  g.setLineDash([10, 9]);
  g.strokeStyle = hint ? "#9c8f78" : "#9b1c27";
  g.lineWidth = 5;
  g.beginPath();
  g.roundRect(16, 26, W - 32, H - 52, 20);
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = hint ? "#8d8069" : "#9b1c27";
  g.textAlign = "center";
  g.textBaseline = "middle";
  fit(g, name, W - 70, 74, (px) => `bold ${px}px ${SCRIPT}`);
  g.fillText(name, W / 2, H / 2 + 4);
  p.texture.needsUpdate = true;
}

export function drawParcelTag(p: Painted, place: number, name: string): void {
  const { g, canvas } = p;
  const W = canvas.width;
  const H = canvas.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = "#d9bd8c";
  g.beginPath();
  g.moveTo(44, 6);
  g.lineTo(W - 6, 6);
  g.lineTo(W - 6, H - 6);
  g.lineTo(44, H - 6);
  g.lineTo(6, H / 2);
  g.closePath();
  g.fill();
  g.fillStyle = "#3b2a17";
  g.beginPath();
  g.arc(36, H / 2, 8, 0, Math.PI * 2);
  g.fill();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `bold 28px ${SERIF}`;
  g.fillText(`waiting · no. ${place}`, W / 2 + 18, 36);
  fit(g, name, W - 92, 56, (px) => `${px}px ${SCRIPT}`);
  g.fillText(name, W / 2 + 18, H * 0.66);
  p.texture.needsUpdate = true;
}

// ───────────────────────────── sign, plaque, letter ──────────────────────────

export function drawSign(p: Painted): void {
  const { g, canvas } = p;
  const W = canvas.width;
  const H = canvas.height;
  g.fillStyle = "#f2e8cf";
  g.fillRect(0, 0, W, H);
  speckle(g, W, H, "rgba(120,90,40,0.12)", 1200, 5);
  g.strokeStyle = "#8e1f29";
  g.lineWidth = 8;
  g.strokeRect(14, 14, W - 28, H - 28);
  g.lineWidth = 2;
  g.strokeRect(28, 28, W - 56, H - 56);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#3a2414";
  g.font = `italic 40px ${SERIF}`;
  g.fillText("kindly", W / 2, 64);
  g.fillStyle = "#8e1f29";
  g.font = `bold 58px ${SERIF}`;
  g.fillText("DO NOT SHAKE", W / 2, 130);
  g.fillStyle = "#3a2414";
  g.font = `italic 34px ${SERIF}`;
  g.fillText("— the management", W / 2, 195);
  p.texture.needsUpdate = true;
}

export function drawPlaque(p: Painted, guest: string | null): void {
  const { g, canvas } = p;
  const W = canvas.width;
  const H = canvas.height;
  const brass = g.createLinearGradient(0, 0, 0, H);
  brass.addColorStop(0, "#f0d48c");
  brass.addColorStop(0.45, "#b98f45");
  brass.addColorStop(1, "#8a6428");
  g.fillStyle = brass;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = "#5a3f16";
  g.lineWidth = 5;
  g.strokeRect(8, 8, W - 16, H - 16);
  g.fillStyle = "#33240c";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `bold 30px ${SERIF}`;
  g.fillText("ROOM 52 · TONIGHT", W / 2, H * 0.3);
  const name = guest ?? "nobody — yet";
  fit(g, name, W - 80, 44, (px) => `italic ${px}px ${SERIF}`);
  g.fillText(name, W / 2, H * 0.68);
  p.texture.needsUpdate = true;
}

export function drawLetter(p: Painted): void {
  const { g, canvas } = p;
  const W = canvas.width;
  const H = canvas.height;
  g.fillStyle = "#f4ead0";
  g.fillRect(0, 0, W, H);
  speckle(g, W, H, "rgba(120,90,40,0.10)", 900, 6);
  g.fillStyle = "#33230f";
  g.font = `40px ${SCRIPT}`;
  g.fillText("Dear guest,", 34, 62);
  g.strokeStyle = "rgba(51,35,15,0.55)";
  g.lineWidth = 3;
  const r = seeded(77);
  for (let line = 0; line < 4; line++) {
    g.beginPath();
    const y = 108 + line * 36;
    let x = 34;
    g.moveTo(x, y);
    const end = line === 3 ? W * 0.5 : W - 40;
    while (x < end) {
      x += 6 + r() * 9;
      g.lineTo(x, y + (r() - 0.5) * 11);
    }
    g.stroke();
  }
  g.fillStyle = "#9b1c27";
  g.beginPath();
  g.arc(W - 74, H - 58, 34, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "#d9ae58";
  g.lineWidth = 3;
  g.beginPath();
  g.arc(W - 74, H - 58, 22, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "#f2d79a";
  g.font = `bold 26px ${SERIF}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("52", W - 74, H - 57);
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  p.texture.needsUpdate = true;
}

// ───────────────────────────────── the clock ─────────────────────────────────

export function drawClock(p: Painted, now: Date): void {
  const { g, canvas } = p;
  const s = canvas.width;
  const c = s / 2;
  g.clearRect(0, 0, s, s);
  g.fillStyle = "#f1e7cd";
  g.beginPath();
  g.arc(c, c, c - 2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#2a1c0e";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `bold 30px ${SERIF}`;
  for (const [text, a] of [["XII", 0], ["III", 0.25], ["VI", 0.5], ["IX", 0.75]] as const) {
    g.fillText(text, c + Math.sin(a * Math.PI * 2) * c * 0.7, c - Math.cos(a * Math.PI * 2) * c * 0.7);
  }
  g.strokeStyle = "#2a1c0e";
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const inner = i % 5 === 0 ? 0.84 : 0.9;
    g.lineWidth = i % 5 === 0 ? 4 : 1.5;
    g.beginPath();
    g.moveTo(c + Math.sin(a) * c * inner, c - Math.cos(a) * c * inner);
    g.lineTo(c + Math.sin(a) * c * 0.94, c - Math.cos(a) * c * 0.94);
    g.stroke();
  }
  const hand = (turn: number, length: number, width: number, color: string) => {
    const a = turn * Math.PI * 2;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(c - Math.sin(a) * c * 0.1, c + Math.cos(a) * c * 0.1);
    g.lineTo(c + Math.sin(a) * c * length, c - Math.cos(a) * c * length);
    g.stroke();
  };
  const sec = now.getSeconds();
  const min = now.getMinutes() + sec / 60;
  hand(((now.getHours() % 12) + min / 60) / 12, 0.45, 10, "#2a1c0e");
  hand(min / 60, 0.68, 7, "#2a1c0e");
  hand(sec / 60, 0.74, 2.5, "#9b1c27");
  g.fillStyle = "#c7a25a";
  g.beginPath();
  g.arc(c, c, 10, 0, Math.PI * 2);
  g.fill();
  p.texture.needsUpdate = true;
}

// ──────────────────────────────── the painting ───────────────────────────────

/** A small oil painting: somebody's hand about to pick up a snow globe. */
export function drawPainting(p: Painted): void {
  const { g, canvas } = p;
  const W = canvas.width;
  const H = canvas.height;
  const r = seeded(1224);
  const dabs = (count: number, x: number, y: number, rx: number, ry: number, colors: string[], size: number, alpha = 0.75) => {
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r());
      g.globalAlpha = alpha * (0.5 + r() * 0.5);
      g.fillStyle = colors[Math.floor(r() * colors.length)];
      g.beginPath();
      g.ellipse(x + Math.cos(a) * rx * d, y + Math.sin(a) * ry * d, size * (0.5 + r()), size * 0.45 * (0.5 + r()), r() * 0.8 - 0.4, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  };
  g.fillStyle = "#1a1420";
  g.fillRect(0, 0, W, H);
  dabs(1600, W * 0.5, H * 0.4, W * 0.8, H * 0.7, ["#22182a", "#2c1d2c", "#1c1c30", "#3a2430"], 26, 0.6);
  dabs(500, W * 0.15, H * 0.3, W * 0.25, H * 0.4, ["#5a3320", "#6e3d22", "#3b2218"], 18, 0.45);
  // the table
  dabs(900, W * 0.5, H * 0.93, W * 0.62, H * 0.13, ["#6d1a22", "#7f2129", "#561319", "#92303a"], 17, 0.9);
  // the globe
  const cx = W * 0.5;
  const cy = H * 0.49;
  const R = H * 0.31;
  g.fillStyle = "#0e1838";
  g.beginPath();
  g.arc(cx, cy, R, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.clip();
  dabs(500, cx, cy - R * 0.2, R, R, ["#16224a", "#1f3060", "#101b3c"], 13, 0.8);
  dabs(420, cx, cy + R * 0.66, R, R * 0.34, ["#c9d6ee", "#aebfe0", "#e8eefa"], 10, 0.95);
  // cabin
  g.fillStyle = "#4a2c18";
  g.fillRect(cx - R * 0.34, cy + R * 0.06, R * 0.68, R * 0.44);
  g.fillStyle = "#dfe8f7";
  g.beginPath();
  g.moveTo(cx - R * 0.46, cy + R * 0.1);
  g.lineTo(cx, cy - R * 0.26);
  g.lineTo(cx + R * 0.46, cy + R * 0.1);
  g.closePath();
  g.fill();
  g.fillStyle = "#ffcf6a";
  g.fillRect(cx - R * 0.17, cy + R * 0.18, R * 0.2, R * 0.2);
  dabs(70, cx - R * 0.07, cy + R * 0.28, R * 0.19, R * 0.16, ["#ffd880", "#ffb347"], 5, 0.5);
  dabs(60, cx - R * 0.62, cy + R * 0.34, R * 0.13, R * 0.25, ["#1f4a34", "#2b5c40"], 8, 0.95);
  dabs(60, cx + R * 0.62, cy + R * 0.3, R * 0.14, R * 0.3, ["#1f4a34", "#2b5c40"], 8, 0.95);
  dabs(230, cx, cy - R * 0.1, R, R, ["#ffffff", "#dbe6ff"], 3, 0.95);
  g.restore();
  g.strokeStyle = "rgba(190,215,255,0.65)";
  g.lineWidth = 6;
  g.beginPath();
  g.arc(cx, cy, R, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.75)";
  g.lineWidth = 11;
  g.lineCap = "round";
  g.beginPath();
  g.arc(cx, cy, R * 0.84, Math.PI * 1.08, Math.PI * 1.34);
  g.stroke();
  // wooden base
  dabs(380, cx, cy + R * 1.14, R * 0.86, R * 0.19, ["#6b4324", "#855530", "#4f2f18"], 11, 0.95);
  dabs(40, cx, cy + R * 1.12, R * 0.3, R * 0.05, ["#e5c377", "#c7a25a"], 7, 0.95);
  // a very large hand, coming in from the right
  type P = readonly [number, number];
  const at = ([x, y]: P): P => [x * W, y * H];
  const limb = (points: readonly [P, P, P, P], width: number) => {
    const [a, b, c, d] = points.map(at);
    const trace = (dx: number, dy: number, color: string, w: number, alpha: number) => {
      g.globalAlpha = alpha;
      g.strokeStyle = color;
      g.lineWidth = w;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(a[0] + dx, a[1] + dy);
      g.bezierCurveTo(b[0] + dx, b[1] + dy, c[0] + dx, c[1] + dy, d[0] + dx, d[1] + dy);
      g.stroke();
      g.globalAlpha = 1;
    };
    trace(0, 0, "#7d4a37", width, 1);
    trace(-1, -width * 0.1, "#c38566", width * 0.76, 1);
    trace(-2, -width * 0.2, "#dfa888", width * 0.3, 0.75);
    // brush marks along the finger
    for (let i = 0; i < 70; i++) {
      const t = r();
      const u = 1 - t;
      const x = u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0];
      const y = u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1];
      dabs(1, x + (r() - 0.5) * width * 0.6, y + (r() - 0.5) * width * 0.6, 1, 1, ["#c98d6b", "#b57a5c", "#d9a283"], 6, 0.7);
    }
  };
  limb([[0.945, 0.4], [0.9, 0.46], [0.85, 0.65], [0.772, 0.665]], 54); // thumb, under the globe
  // the back of the hand, which the fingers grow out of
  g.fillStyle = "#b47a5c";
  g.beginPath();
  g.moveTo(W * 0.86, H * 0.17);
  g.bezierCurveTo(W * 0.93, H * 0.12, W * 1.02, H * 0.16, W * 1.04, H * 0.22);
  g.lineTo(W * 1.04, H * 0.44);
  g.bezierCurveTo(W * 0.98, H * 0.52, W * 0.9, H * 0.5, W * 0.865, H * 0.44);
  g.bezierCurveTo(W * 0.835, H * 0.36, W * 0.84, H * 0.24, W * 0.86, H * 0.17);
  g.fill();
  dabs(260, W * 0.935, H * 0.31, W * 0.075, H * 0.14, ["#c98d6b", "#bd8262", "#d29a79"], 12, 0.8);
  limb([[0.95, 0.4], [0.9, 0.4], [0.83, 0.43], [0.758, 0.525]], 40);
  limb([[0.95, 0.32], [0.89, 0.3], [0.81, 0.31], [0.745, 0.4]], 45);
  limb([[0.95, 0.23], [0.88, 0.14], [0.8, 0.14], [0.736, 0.245]], 43); // forefinger, nearly touching
  dabs(330, W * 0.995, H * 0.31, W * 0.045, H * 0.17, ["#2a5540", "#376b50", "#1f3f2f"], 16, 1); // a green sleeve
  dabs(110, W * 0.945, H * 0.31, W * 0.011, H * 0.16, ["#f3ebd8", "#ded4bf"], 10, 1); // and its cuff
  speckle(g, W, H, "rgba(255,240,210,0.05)", 7000, 8, 3);
  p.texture.needsUpdate = true;
}
