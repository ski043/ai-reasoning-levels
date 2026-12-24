/** Pictures, signs and everything in the room that carries writing. */
import * as THREE from "three";
import { addDays, dayMonth, longDate, monthShort, weekday } from "./dates";
import { canvas, fitText, FONT_BOOK, FONT_CHALK, FONT_DISPLAY, FONT_HAND, grain, noise, texture, type Ctx } from "./paint";
import { random } from "./shared";

export type HouseNews = {
  today: string;
  price: number;
  nights: { date: string; available: boolean }[];
  bookings: { guestName: string; checkIn: string; checkOut: string; status: string }[];
  woken: number;
};

/** A canvas that can be repainted while the room is open. */
function living(width: number, height: number) {
  const [c, ctx] = canvas(width, height);
  const map = texture(c);
  return { ctx, map };
}

// ---------------------------------------------------------------------------
// Rug, ceiling, corridor
// ---------------------------------------------------------------------------

function octopusRug() {
  const W = 1024;
  const H = 948;
  const [c, ctx] = canvas(W, H);
  const rand = random(8);
  ctx.fillStyle = "#4a1215";
  ctx.fillRect(0, 0, W, H);
  const band = (inset: number, width: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
  };
  band(18, 36, "#10262e");
  band(40, 8, "#b48a45");
  band(78, 56, "#142f38");
  band(112, 7, "#b48a45");
  band(128, 14, "#6d241f");
  // running waves and little fish around the border
  const perimeter = (draw: () => void, inset: number, count: [number, number]) => {
    const sides: [number, number, number, number, number][] = [
      [inset, inset, W - 2 * inset, 0, count[0]],
      [W - inset, inset, H - 2 * inset, Math.PI / 2, count[1]],
      [W - inset, H - inset, W - 2 * inset, Math.PI, count[0]],
      [inset, H - inset, H - 2 * inset, -Math.PI / 2, count[1]],
    ];
    for (const [x, y, length, angle, n] of sides) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      for (let i = 0; i < n; i++) {
        ctx.save();
        ctx.translate(((i + 0.5) * length) / n, 0);
        draw();
        ctx.restore();
      }
      ctx.restore();
    }
  };
  perimeter(
    () => {
      ctx.strokeStyle = "#c9a45e";
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let t = 0; t <= 1; t += 0.03) {
        const a = t * Math.PI * 3.2;
        const r = 4 + t * 17;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.stroke();
    },
    78,
    [15, 14],
  );
  perimeter(
    () => {
      ctx.fillStyle = "#d8c79a";
      ctx.beginPath();
      ctx.ellipse(0, 0, 9, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-8, 0);
      ctx.lineTo(-15, -5);
      ctx.lineTo(-15, 5);
      ctx.fill();
    },
    18,
    [22, 20],
  );
  // field of little scallops
  ctx.strokeStyle = "rgba(190,120,80,0.28)";
  ctx.lineWidth = 2;
  for (let y = 150; y < H - 140; y += 30) {
    for (let x = 150 + ((y / 30) % 2) * 20; x < W - 145; x += 40) {
      ctx.beginPath();
      ctx.arc(x, y, 12, Math.PI, 0);
      ctx.stroke();
    }
  }
  // the medallion
  const cx = W / 2;
  const cy = H / 2 - 4;
  const halo = ctx.createRadialGradient(cx, cy, 60, cx, cy, 360);
  halo.addColorStop(0, "#122f3a");
  halo.addColorStop(0.82, "#122f3a");
  halo.addColorStop(0.83, "#c29a52");
  halo.addColorStop(0.86, "#122f3a");
  halo.addColorStop(0.9, "#c29a52");
  halo.addColorStop(0.92, "rgba(18,47,58,0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 370, 335, 0, 0, Math.PI * 2);
  ctx.fill();

  // eight arms, each a tightening curl
  for (let k = 0; k < 8; k++) {
    let angle = ((k + 0.5) / 8) * Math.PI * 2;
    let x = cx + Math.cos(angle) * 46;
    let y = cy + Math.sin(angle) * 46;
    const curl = (k % 2 === 0 ? 1 : -1) * (0.9 + rand() * 0.3);
    const points: [number, number, number, number][] = [];
    for (let i = 0; i < 120; i++) {
      const t = i / 119;
      angle += curl * (-0.012 + 0.11 * t * t);
      const step = 3.7 * (1 - t * 0.55);
      x += Math.cos(angle) * step;
      y += Math.sin(angle) * step;
      points.push([x, y, 27 * Math.pow(1 - t, 0.85) + 2, angle]);
    }
    ctx.fillStyle = "#c9664a";
    for (const [px, py, r] of points) {
      ctx.beginPath();
      ctx.arc(px, py, r + 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#dd8b64";
    for (const [px, py, r] of points) {
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#f0d9ac";
    for (let i = 4; i < 110; i += 6) {
      const [px, py, r, a] = points[i];
      const side = curl > 0 ? 1 : -1;
      ctx.beginPath();
      ctx.arc(px - Math.sin(a) * r * 0.55 * side, py + Math.cos(a) * r * 0.55 * side, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // head
  ctx.fillStyle = "#c9664a";
  ctx.beginPath();
  ctx.ellipse(cx, cy - 14, 86, 100, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#dd8b64";
  ctx.beginPath();
  ctx.ellipse(cx, cy - 18, 76, 90, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 46; i++) {
    ctx.fillStyle = "rgba(160,60,44,0.5)";
    ctx.beginPath();
    ctx.arc(cx + (rand() - 0.5) * 120, cy - 40 + (rand() - 0.5) * 90, 2 + rand() * 6, 0, Math.PI * 2);
    ctx.fill();
  }
  // its eyes are shut, like the neighbour's
  ctx.strokeStyle = "#3a1412";
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + side * 34, cy + 16, 19, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }
  // wool pile
  const pile = noise(W, H, 300, 280, 2, 9);
  const wear = noise(W, H, 6, 6, 4, 10);
  const image = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < pile.length; i++) {
    const shade = 0.72 + pile[i] * 0.42 + (wear[i] - 0.5) * 0.28;
    image.data[i * 4] *= shade;
    image.data[i * 4 + 1] *= shade;
    image.data[i * 4 + 2] *= shade;
  }
  ctx.putImageData(image, 0, 0);
  return texture(c);
}

/** A lacquered night sky, and the glow paint that only shows in the dark. */
function ceilingArt() {
  const W = 1024;
  const H = 880;
  const [c, ctx] = canvas(W, H);
  const [g, glow] = canvas(W, H);
  const rand = random(12);
  // UVs: u runs west to east, v from the window wall (top) to the door wall
  const at = (x: number, z: number): [number, number] => [((x + 4.3) / 8.6) * W, ((z + 3.7) / 7.4) * H];
  const blot = noise(W, H, 6, 5, 5, 13);
  const image = ctx.createImageData(W, H);
  for (let i = 0; i < blot.length; i++) {
    const s = 0.7 + blot[i] * 0.6;
    image.data.set([20 * s, 34 * s, 40 * s, 255], i * 4);
  }
  ctx.putImageData(image, 0, 0);
  const star = (x: number, y: number, r: number, color: string, target: Ctx) => {
    target.fillStyle = color;
    target.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rr = i % 2 ? r * 0.32 : r;
      target.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    target.fill();
  };
  for (let i = 0; i < 420; i++) star(rand() * W, rand() * H, 1.4 + rand() * rand() * 5, `rgba(190,150,84,${0.35 + rand() * 0.5})`, ctx);
  glow.fillStyle = "#000";
  glow.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) star(rand() * W, rand() * H, 1 + rand() * 2.4, `rgba(150,255,214,${0.25 + rand() * 0.6})`, glow);
  // the constellation of the Sleeping Hill, spanning the middle of the ceiling
  const figure: [number, number][] = [
    [-2.9, 0.9], [-2.2, 0.2], [-1.2, -0.35], [-0.1, -0.6], [1.0, -0.45], [1.9, -0.05], [2.5, 0.45], [2.35, 0.95], [1.5, 1.2], [0.3, 1.25], [-1.0, 1.1], [-2.2, 1.0], [-2.9, 0.9], [-3.45, 0.35], [-3.3, 1.55], [-2.9, 0.9],
  ];
  glow.strokeStyle = "rgba(120,240,200,0.4)";
  glow.lineWidth = 2.5;
  glow.beginPath();
  figure.forEach((p, i) => (i ? glow.lineTo(...at(...p)) : glow.moveTo(...at(...p))));
  glow.stroke();
  figure.forEach((p) => star(...at(...p), 9, "#c8ffe8", glow));
  // its closed eye
  glow.strokeStyle = "rgba(200,255,230,0.9)";
  glow.lineWidth = 3;
  glow.beginPath();
  glow.arc(...at(1.35, 0.15), 30, 0.2 * Math.PI, 0.8 * Math.PI);
  glow.stroke();
  glow.fillStyle = "rgba(170,255,220,0.8)";
  fitText(glow, "the sleeping hill", ...at(0, 1.75), 34, FONT_HAND, 600);
  return { map: texture(c), glow: texture(g) };
}

function letHerSleep() {
  const [c, ctx] = canvas(512, 256);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = "#aaffdc";
  fitText(ctx, "let her sleep", 256, 108, 92, FONT_HAND, 470);
  ctx.strokeStyle = "#aaffdc";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(140, 180);
  ctx.quadraticCurveTo(256, 228, 372, 180);
  ctx.stroke();
  for (let i = 0; i < 5; i++) {
    const x = 168 + i * 44;
    ctx.beginPath();
    ctx.moveTo(x, 196 + Math.sin((i / 4) * Math.PI) * 9);
    ctx.lineTo(x - 6 + i * 3, 222 + Math.sin((i / 4) * Math.PI) * 9);
    ctx.stroke();
  }
  return texture(c);
}

/** The hotel corridor, seen through the little porthole in the door. */
function corridor() {
  const S = 512;
  const [c, ctx] = canvas(S, S);
  const vx = S * 0.52;
  const vy = S * 0.5;
  const rect = (d: number) => {
    const k = 1 / (1 + d);
    return [vx - 250 * k, vy - 230 * k, vx + 250 * k, vy + 270 * k] as const;
  };
  ctx.fillStyle = "#2a130e";
  ctx.fillRect(0, 0, S, S);
  const quad = (points: number[], color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.fill();
  };
  for (let i = 12; i >= 0; i--) {
    const [l0, t0, r0, b0] = rect(i * 0.5 - 0.2);
    const [l1, t1, r1, b1] = rect(i * 0.5 + 0.3);
    const lit = i % 2 ? 1 : 0.72;
    const dim = Math.max(0.12, 1 - i * 0.075) * lit;
    const rgb = (r: number, g: number, b: number) => `rgb(${r * dim},${g * dim},${b * dim})`;
    quad([l0, t0, r0, t0, r1, t1, l1, t1], rgb(120, 80, 52));
    quad([l0, b0, r0, b0, r1, b1, l1, b1], rgb(150, 36, 40));
    quad([l0, t0, l1, t1, l1, b1, l0, b0], rgb(34, 110, 104));
    quad([r0, t0, r1, t1, r1, b1, r0, b0], rgb(34, 110, 104));
    if (i % 2 === 1) {
      // doors of the other rooms, and a lamp beside each
      quad([l0, t0 + (b0 - t0) * 0.25, l1, t1 + (b1 - t1) * 0.25, l1, b1, l0, b0], rgb(120, 70, 36));
      quad([r0, t0 + (b0 - t0) * 0.25, r1, t1 + (b1 - t1) * 0.25, r1, b1, r0, b0], rgb(120, 70, 36));
      for (const [x, y] of [
        [l1, t1 + (b1 - t1) * 0.2],
        [r1, t1 + (b1 - t1) * 0.2],
      ]) {
        const glow = ctx.createRadialGradient(x, y, 1, x, y, 60 * dim);
        glow.addColorStop(0, "rgba(255,214,150,0.95)");
        glow.addColorStop(1, "rgba(255,170,90,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(x - 60, y - 60, 120, 120);
      }
    }
  }
  const end = ctx.createRadialGradient(vx, vy, 4, vx, vy, 50);
  end.addColorStop(0, "#ffd99a");
  end.addColorStop(1, "rgba(60,30,20,0)");
  ctx.fillStyle = end;
  ctx.fillRect(vx - 50, vy - 50, 100, 100);
  return texture(c);
}

// ---------------------------------------------------------------------------
// Paintings
// ---------------------------------------------------------------------------

function strokes(ctx: Ctx, rand: () => number, count: number, area: () => [number, number, number], color: (x: number, y: number) => string) {
  ctx.lineCap = "round";
  for (let i = 0; i < count; i++) {
    const [x, y, angle] = area();
    ctx.strokeStyle = color(x, y);
    ctx.lineWidth = 3 + rand() * 7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * (10 + rand() * 22), y + Math.sin(angle) * (10 + rand() * 22));
    ctx.stroke();
  }
}

function hillPainting() {
  const W = 1024;
  const H = 664;
  const [c, ctx] = canvas(W, H);
  const rand = random(21);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#1d5a66");
  sky.addColorStop(0.55, "#0d3242");
  sky.addColorStop(1, "#06151d");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  strokes(
    ctx,
    rand,
    1500,
    () => [rand() * W, rand() * H * 0.7, 0.05 + rand() * 0.15],
    (_x, y) => `hsla(${190 + rand() * 18},55%,${32 - (y / H) * 30 + rand() * 8}%,0.35)`,
  );
  // shafts of light
  for (let i = 0; i < 6; i++) {
    const x = 180 + rand() * 640;
    const g = ctx.createLinearGradient(x, 0, x + 110, H);
    g.addColorStop(0, "rgba(160,220,210,0.16)");
    g.addColorStop(0.75, "rgba(160,220,210,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 26 + rand() * 40, 0);
    ctx.lineTo(x + 190, H);
    ctx.lineTo(x + 60, H);
    ctx.fill();
  }
  const top = (x: number) => 190 + Math.pow((x - 470) / 440, 2) * 270 + Math.sin(x * 0.019) * 9 + Math.sin(x * 0.05) * 5;
  ctx.fillStyle = "#1b2f2c";
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) ctx.lineTo(x, Math.min(H - 70, top(x)));
  ctx.lineTo(W, H);
  ctx.fill();
  strokes(
    ctx,
    rand,
    2400,
    () => {
      const x = rand() * W;
      const y0 = Math.min(H - 70, top(x));
      return [x, y0 + 6 + rand() * (H - y0 - 30), Math.atan((x - 470) / 420) + (rand() - 0.5) * 0.4];
    },
    (x, y) => {
      const depth = (y - top(x)) / 330;
      return `hsla(${150 + rand() * 40},${22 + rand() * 18}%,${30 - depth * 24 + rand() * 9}%,0.6)`;
    },
  );
  // corals on the ridge
  for (let i = 0; i < 90; i++) {
    const x = 90 + rand() * 760;
    const y = top(x) + 6 + rand() * 24;
    ctx.strokeStyle = ["#c4664b", "#d79a58", "#8c4a72", "#5aa18c"][(rand() * 4) | 0];
    ctx.lineWidth = 2.5;
    for (let b = 0; b < 5; b++) {
      const a = -Math.PI / 2 + (rand() - 0.5) * 1.7;
      const l = 8 + rand() * 20;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.4, y + Math.sin(a) * l, x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
  }
  // the seam of a closed eye
  ctx.strokeStyle = "rgba(6,12,12,0.9)";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(528, 392);
  ctx.quadraticCurveTo(610, 436, 700, 386);
  ctx.stroke();
  ctx.strokeStyle = "rgba(233,176,82,0.75)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(548, 402);
  ctx.quadraticCurveTo(612, 432, 682, 397);
  ctx.stroke();
  // a diving bell going down to look
  const bx = 812;
  ctx.strokeStyle = "#0a0f10";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(bx, 0);
  ctx.lineTo(bx, 150);
  ctx.stroke();
  const lamp = ctx.createRadialGradient(bx, 188, 4, bx, 188, 110);
  lamp.addColorStop(0, "rgba(255,212,140,0.7)");
  lamp.addColorStop(1, "rgba(255,190,100,0)");
  ctx.fillStyle = lamp;
  ctx.fillRect(bx - 110, 80, 220, 220);
  ctx.fillStyle = "#6b4b26";
  ctx.beginPath();
  ctx.arc(bx, 184, 34, Math.PI, 0);
  ctx.lineTo(bx + 34, 208);
  ctx.lineTo(bx - 34, 208);
  ctx.fill();
  ctx.fillStyle = "#ffd58c";
  ctx.beginPath();
  ctx.arc(bx, 184, 11, 0, Math.PI * 2);
  ctx.fill();
  grain(ctx, 24, 22);
  return texture(c);
}

function seaChart() {
  const W = 1024;
  const H = 736;
  const [c, ctx] = canvas(W, H);
  const rand = random(31);
  const blot = noise(W, H, 5, 4, 5, 32);
  const image = ctx.createImageData(W, H);
  for (let i = 0; i < blot.length; i++) {
    const s = 0.82 + blot[i] * 0.34;
    image.data.set([222 * s, 200 * s, 154 * s, 255], i * 4);
  }
  ctx.putImageData(image, 0, 0);
  ctx.strokeStyle = "rgba(70,44,20,0.25)";
  ctx.lineWidth = 1;
  const rose: [number, number] = [842, 560];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(...rose);
    ctx.lineTo(rose[0] + Math.cos(a) * 1200, rose[1] + Math.sin(a) * 1200);
    ctx.stroke();
  }
  // depth contours, which make the shape of something lying down
  for (let ring = 0; ring < 8; ring++) {
    ctx.strokeStyle = `rgba(64,40,18,${0.85 - ring * 0.07})`;
    ctx.lineWidth = ring === 0 ? 3 : 1.4;
    ctx.beginPath();
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const wobble = 1 + 0.07 * Math.sin(a * 5 + ring) + 0.05 * Math.sin(a * 9 + ring * 2);
      const tail = Math.max(0, -Math.cos(a)) ** 6 * 0.55;
      const r = (58 + ring * 30) * wobble;
      ctx.lineTo(470 + Math.cos(a) * r * (1.65 + tail), 380 + Math.sin(a) * r * 0.82);
    }
    ctx.stroke();
  }
  ctx.fillStyle = "#3b2410";
  for (let i = 0; i < 90; i++) {
    const x = 70 + rand() * 880;
    const y = 150 + rand() * 530;
    const d = Math.hypot((x - 470) / 1.6, y - 380);
    ctx.font = `italic 17px ${FONT_BOOK}`;
    ctx.fillText(String(Math.round(3780 + Math.min(40, d * 0.12) + rand() * 4)), x, y);
  }
  // compass
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = i % 2 ? 36 : 74;
    ctx.fillStyle = i % 2 ? "#8c3a22" : "#2f1c0c";
    ctx.beginPath();
    ctx.moveTo(rose[0] + Math.cos(a) * r, rose[1] + Math.sin(a) * r);
    ctx.lineTo(rose[0] + Math.cos(a + 1.4) * 11, rose[1] + Math.sin(a + 1.4) * 11);
    ctx.lineTo(...rose);
    ctx.lineTo(rose[0] + Math.cos(a - 1.4) * 11, rose[1] + Math.sin(a - 1.4) * 11);
    ctx.fill();
  }
  ctx.strokeStyle = "#3b2410";
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, W - 44, H - 44);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(34, 34, W - 68, H - 68);
  ctx.fillStyle = "#2f1c0c";
  fitText(ctx, "THE SLEEPING HILL", 512, 88, 54, FONT_DISPLAY, 700, "600");
  fitText(ctx, "soundings in metres · surveyed 1887 · do not anchor", 512, 134, 24, FONT_BOOK, 700, "italic");
  ctx.save();
  ctx.translate(262, 640);
  ctx.rotate(-0.07);
  ctx.fillStyle = "#8c2a18";
  fitText(ctx, "not a hill.", 0, 0, 52, FONT_HAND, 300);
  ctx.restore();
  ctx.strokeStyle = "rgba(140,42,24,0.85)";
  ctx.lineWidth = 3;
  for (const r of [62, 72]) {
    ctx.beginPath();
    ctx.ellipse(560, 378, r * 1.25, r * 0.8, -0.2, 0.3, Math.PI * 2.1);
    ctx.stroke();
  }
  return texture(c);
}

function photograph() {
  const W = 512;
  const H = 666;
  const [c, ctx] = canvas(W, H);
  const rand = random(41);
  ctx.fillStyle = "#e7dcc3";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath();
  ctx.rect(34, 34, W - 68, H - 150);
  ctx.clip();
  const water = ctx.createLinearGradient(0, 34, 0, H - 120);
  water.addColorStop(0, "#8d7a5c");
  water.addColorStop(1, "#2b2216");
  ctx.fillStyle = water;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#4b3d29";
  ctx.beginPath();
  ctx.moveTo(34, 420);
  ctx.quadraticCurveTo(250, 290, 480, 400);
  ctx.lineTo(480, 560);
  ctx.lineTo(34, 560);
  ctx.fill();
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? "20,14,8" : "170,150,110"},0.3)`;
    ctx.beginPath();
    ctx.arc(34 + rand() * 450, 380 + rand() * 160, rand() * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  const diver = (x: number, y: number, s: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = "#1a130b";
    ctx.strokeStyle = "#1a130b";
    ctx.lineWidth = 15;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 9, -34);
      ctx.lineTo(side * 17, 14);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(side * 14, -74);
      ctx.lineTo(side * 34, -40);
      ctx.stroke();
      ctx.fillRect(side * 17 - 13, 10, 28, 10);
    }
    ctx.beginPath();
    ctx.ellipse(0, -60, 23, 33, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#c9b482";
    ctx.beginPath();
    ctx.arc(0, -102, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1a130b";
    ctx.beginPath();
    ctx.arc(0, -101, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  diver(150, 390, 0.95);
  diver(258, 362, 1.12);
  diver(372, 384, 0.9);
  // the seam under their boots
  ctx.strokeStyle = "#120d07";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(130, 470);
  ctx.quadraticCurveTo(260, 500, 400, 462);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#3a2c18";
  fitText(ctx, "Survey party on the hill, 1902", W / 2, H - 76, 34, FONT_HAND, 440);
  fitText(ctx, "(it was warm)", W / 2, H - 38, 28, FONT_HAND, 440);
  const vignette = ctx.createRadialGradient(W / 2, H / 2, 150, W / 2, H / 2, 430);
  vignette.addColorStop(0, "rgba(90,60,20,0)");
  vignette.addColorStop(1, "rgba(90,60,20,0.45)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);
  grain(ctx, 42, 42);
  return texture(c);
}

// ---------------------------------------------------------------------------
// Brass signs and dials
// ---------------------------------------------------------------------------

function plaque(width: number, height: number, lines: { text: string; size: number; y: number; font?: string }[]) {
  const [c, ctx] = canvas(width, height);
  const g = ctx.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, "#d9b265");
  g.addColorStop(0.45, "#f0d596");
  g.addColorStop(1, "#a27c38");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  grain(ctx, 22, width);
  ctx.strokeStyle = "#4a3212";
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, width - 20, height - 20);
  for (const line of lines) {
    ctx.fillStyle = "rgba(255,240,200,0.8)";
    fitText(ctx, line.text, width / 2 + 2, line.y + 2, line.size, line.font ?? FONT_DISPLAY, width - 56, "700");
    ctx.fillStyle = "#231603";
    fitText(ctx, line.text, width / 2, line.y, line.size, line.font ?? FONT_DISPLAY, width - 56, "700");
  }
  return texture(c);
}

function dialFace(draw: (ctx: Ctx, mid: number) => void) {
  const S = 768;
  const [c, ctx] = canvas(S, S);
  const g = ctx.createRadialGradient(S * 0.42, S * 0.38, 20, S / 2, S / 2, S / 2);
  g.addColorStop(0, "#f5ecd4");
  g.addColorStop(1, "#cdbb92");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  draw(ctx, S / 2);
  grain(ctx, 14, 51);
  return texture(c);
}

const clockFace = () =>
  dialFace((ctx, m) => {
    ctx.strokeStyle = "#231603";
    ctx.fillStyle = "#231603";
    ctx.lineWidth = 4;
    for (const r of [356, 322]) {
      ctx.beginPath();
      ctx.arc(m, m, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      ctx.lineWidth = i % 5 ? 3 : 11;
      ctx.beginPath();
      ctx.moveTo(m + Math.sin(a) * 322, m - Math.cos(a) * 322);
      ctx.lineTo(m + Math.sin(a) * 356, m - Math.cos(a) * 356);
      ctx.stroke();
    }
    ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
      const a = (i / 12) * Math.PI * 2;
      fitText(ctx, n, m + Math.sin(a) * 262, m - Math.cos(a) * 262, 76, FONT_DISPLAY, 130, "600");
    });
    fitText(ctx, "HOTEL TIME", m, m + 118, 42, FONT_DISPLAY, 300, "600");
    fitText(ctx, "UTC", m, m + 168, 34, FONT_BOOK, 200, "italic");
  });

const gaugeFace = () =>
  dialFace((ctx, m) => {
    // 0 m at seven o'clock, 5000 m at five o'clock
    const angle = (depth: number) => ((-135 + (270 * depth) / 5000) * Math.PI) / 180;
    ctx.lineWidth = 26;
    ctx.strokeStyle = "#9a2a1c";
    ctx.beginPath();
    ctx.arc(m, m, 322, angle(3500) - Math.PI / 2, angle(5000) - Math.PI / 2);
    ctx.stroke();
    ctx.strokeStyle = "#231603";
    ctx.fillStyle = "#231603";
    for (let d = 0; d <= 5000; d += 100) {
      const a = angle(d);
      const big = d % 1000 === 0;
      ctx.lineWidth = big ? 11 : d % 500 === 0 ? 7 : 3;
      ctx.beginPath();
      ctx.moveTo(m + Math.sin(a) * (big ? 290 : 308), m - Math.cos(a) * (big ? 290 : 308));
      ctx.lineTo(m + Math.sin(a) * 340, m - Math.cos(a) * 340);
      ctx.stroke();
      if (big) fitText(ctx, String(d / 1000), m + Math.sin(a) * 232, m - Math.cos(a) * 232, 80, FONT_DISPLAY, 80, "600");
    }
    fitText(ctx, "DEPTH", m, m - 108, 56, FONT_DISPLAY, 320, "600");
    fitText(ctx, "× 1000 metres", m, m + 150, 36, FONT_BOOK, 320, "italic");
    fitText(ctx, "3812", m, m + 232, 58, FONT_DISPLAY, 200, "600");
  });

// ---------------------------------------------------------------------------
// The boards that keep up with the booking book
// ---------------------------------------------------------------------------

/** What is taken on a given night: a confirmed stay, a hold, or nothing. */
function nightState(news: HouseNews, date: string): "booked" | "held" | "free" {
  const open = news.nights.find((n) => n.date === date);
  if (open?.available !== false) return "free";
  const stay = news.bookings.find((b) => (b.status === "confirmed" || b.status === "held") && b.checkIn <= date && date < b.checkOut);
  return stay?.status === "held" ? "held" : "booked";
}

function tideCalendar() {
  const W = 1024;
  const H = 768;
  const board = living(W, H);
  const paper = noise(W, H, 5, 4, 5, 61);
  const [back, b] = canvas(W, H);
  const image = b.createImageData(W, H);
  for (let i = 0; i < paper.length; i++) {
    const s = 0.84 + paper[i] * 0.3;
    image.data.set([228 * s, 210 * s, 168 * s, 255], i * 4);
  }
  b.putImageData(image, 0, 0);

  const draw = (news: HouseNews) => {
    const ctx = board.ctx;
    ctx.drawImage(back, 0, 0);
    ctx.fillStyle = "#24160a";
    fitText(ctx, "TIDE CALENDAR", W / 2, 58, 58, FONT_DISPLAY, 700, "700");
    fitText(ctx, "who sleeps in Room 13, night by night", W / 2, 108, 30, FONT_BOOK, 800, "italic");
    const left = 36;
    const top = 170;
    const cw = (W - 72) / 7;
    const ch = 104;
    ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].forEach((d, i) => fitText(ctx, d, left + cw * (i + 0.5), top - 24, 26, FONT_BOOK, cw, "600"));
    const start = addDays(news.today, -weekday(news.today));
    for (let i = 0; i < 35; i++) {
      const date = addDays(start, i);
      const x = left + (i % 7) * cw;
      const y = top + Math.floor(i / 7) * ch;
      ctx.strokeStyle = "rgba(60,36,14,0.55)";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, cw, ch);
      const past = date < news.today;
      const state = past ? "free" : nightState(news, date);
      if (date === news.today) {
        ctx.fillStyle = "rgba(190,140,50,0.28)";
        ctx.fillRect(x + 2, y + 2, cw - 4, ch - 4);
      }
      ctx.fillStyle = past ? "rgba(36,22,10,0.3)" : "#24160a";
      ctx.font = `600 34px ${FONT_DISPLAY}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(String(Number(date.slice(8))), x + 10, y + 8);
      if (date.endsWith("-01") || i === 0) {
        ctx.font = `italic 24px ${FONT_BOOK}`;
        ctx.textAlign = "right";
        ctx.fillText(monthShort(date), x + cw - 8, y + 10);
      }
      const mx = x + cw / 2 + 8;
      const my = y + ch * 0.64;
      if (state === "booked") {
        ctx.fillStyle = "#8f1d17";
        ctx.beginPath();
        for (let k = 0; k <= 24; k++) {
          const a = (k / 24) * Math.PI * 2;
          const r = 29 + 3 * Math.sin(a * 7 + i);
          ctx.lineTo(mx + Math.cos(a) * r, my + Math.sin(a) * r);
        }
        ctx.fill();
        ctx.fillStyle = "#f3d9a0";
        fitText(ctx, "XIII", mx, my + 2, 22, FONT_DISPLAY, 48, "700");
      } else if (state === "held") {
        ctx.strokeStyle = "#a8701c";
        ctx.lineWidth = 6;
        ctx.setLineDash([11, 7]);
        ctx.beginPath();
        ctx.arc(mx, my, 27, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (!past) {
        ctx.strokeStyle = "rgba(35,92,100,0.8)";
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let k = 0; k <= 20; k++) ctx.lineTo(mx - 26 + k * 2.6, my + 8 + Math.sin(k * 0.7) * 5);
        ctx.stroke();
      }
    }
    ctx.fillStyle = "#24160a";
    fitText(ctx, "≈ free     ◌ held     ● taken", W / 2, H - 42, 32, FONT_BOOK, 900);
    board.map.needsUpdate = true;
  };
  return { map: board.map, draw };
}

function slateBoard() {
  const W = 1024;
  const H = 760;
  const board = living(W, H);
  const dust = noise(W, H, 4, 3, 5, 71);
  const [back, b] = canvas(W, H);
  const image = b.createImageData(W, H);
  for (let i = 0; i < dust.length; i++) {
    const s = 0.7 + dust[i] * 0.75;
    image.data.set([30 * s, 40 * s, 42 * s, 255], i * 4);
  }
  b.putImageData(image, 0, 0);

  const draw = (news: HouseNews) => {
    const ctx = board.ctx;
    ctx.drawImage(back, 0, 0);
    const chalk = (text: string, y: number, size: number, color = "#e8ece6") => {
      ctx.fillStyle = color;
      fitText(ctx, text, W / 2, y, size, FONT_CHALK, W - 90);
    };
    const free = news.nights.find((n) => n.date >= news.today && n.available);
    const tonight = nightState(news, news.today);
    const waiting = news.bookings.filter((x) => x.status === "waiting").length;
    chalk("Room 13 — today", 78, 62, "#f1d58c");
    chalk(tonight === "free" ? "Tonight: the bed is free" : tonight === "held" ? "Tonight: someone is deciding" : "Tonight: taken. Shhh.", 192, 56);
    chalk(free ? `Next free night: ${free.date === news.today ? "tonight" : dayMonth(free.date)}` : "No free night in sight", 286, 52);
    chalk(waiting ? `Waiting list: ${waiting} in line` : "Waiting list: empty", 378, 50);
    chalk(news.price ? `Rate: $${(news.price / 100).toFixed(0)} a night` : "Rate: ask at the book", 466, 48);
    chalk("Breakfast 7–10. Kelp, again.", 576, 42, "#a9d8cf");
    chalk(news.woken ? `Neighbour woken: ${news.woken} time${news.woken > 1 ? "s" : ""}. Hmm.` : "Please do not tap the glass.", 672, 42, "#f0a79a");
    grain(ctx, 30, 72);
    board.map.needsUpdate = true;
  };
  return { map: board.map, draw };
}

const LORE = [
  ["2 Feb", "The hill sighed at 3 a.m. The tea moved. Slept wonderfully.", "— M. Arden"],
  ["19 Apr", "My husband says it is rock. Rock does not hum.", "— R. Okafor"],
  ["8 Sep", "Left the lamps off. Read the ceiling. Stayed awake, happily.", "— Ivo"],
  ["30 Oct", "I did NOT press it. My brother did. She has such kind eyes.", "— Noor, age 9"],
];

function ledger() {
  const W = 2048;
  const H = 1300;
  const board = living(W, H);
  board.map.anisotropy = 8;
  const fibres = noise(1024, 650, 6, 5, 5, 81);
  const [back, b] = canvas(W, H);
  const [small, s] = canvas(1024, 650);
  const image = s.createImageData(1024, 650);
  for (let i = 0; i < fibres.length; i++) {
    const v = 0.88 + fibres[i] * 0.22;
    image.data.set([236 * v, 220 * v, 182 * v, 255], i * 4);
  }
  s.putImageData(image, 0, 0);
  b.drawImage(small, 0, 0, W, H);
  const gutter = b.createLinearGradient(W / 2 - 140, 0, W / 2 + 140, 0);
  gutter.addColorStop(0, "rgba(80,50,20,0)");
  gutter.addColorStop(0.5, "rgba(80,50,20,0.55)");
  gutter.addColorStop(1, "rgba(80,50,20,0)");
  b.fillStyle = gutter;
  b.fillRect(W / 2 - 140, 0, 280, H);
  b.strokeStyle = "rgba(60,90,120,0.28)";
  b.lineWidth = 2;
  for (let y = 220; y < H - 60; y += 74) {
    for (const x of [60, W / 2 + 60]) {
      b.beginPath();
      b.moveTo(x, y);
      b.lineTo(x + W / 2 - 120, y);
      b.stroke();
    }
  }

  const draw = (news: HouseNews) => {
    const ctx = board.ctx;
    ctx.drawImage(back, 0, 0);
    const ink = "#17233f";
    const line = (text: string, x: number, y: number, size: number, font: string, color = ink, max = 900) => {
      let px = size;
      ctx.fillStyle = color;
      do {
        ctx.font = `${px}px ${font}`;
        px -= 2;
      } while (ctx.measureText(text).width > max && px > 20);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(text, x, y);
    };
    ctx.fillStyle = "#3a2410";
    fitText(ctx, "REMARKS OF FORMER GUESTS", W * 0.25, 112, 56, FONT_DISPLAY, 900, "600");
    let y = 280;
    for (const [date, text, who] of LORE) {
      const words = text.split(" ");
      let row = `${date} — `;
      for (const word of words) {
        ctx.font = `58px ${FONT_HAND}`;
        if (ctx.measureText(row + word).width > 870) {
          line(row, 80, y, 58, FONT_HAND);
          y += 74;
          row = "";
        }
        row += `${word} `;
      }
      line(row, 80, y, 58, FONT_HAND);
      y += 74;
      line(who, 620, y, 50, FONT_HAND, "#5a3a1a", 340);
      y += 96;
    }
    ctx.fillStyle = "#3a2410";
    fitText(ctx, "ARRIVALS", W * 0.75, 112, 68, FONT_DISPLAY, 900, "700");
    fitText(ctx, "tap the book to sign it", W * 0.75, 170, 34, FONT_BOOK, 900, "italic");
    const coming = news.bookings
      .filter((x) => (x.status === "confirmed" || x.status === "held") && x.checkOut > news.today)
      .sort((p, q) => (p.checkIn < q.checkIn ? -1 : 1))
      .slice(0, 13);
    coming.forEach((booking, i) => {
      const y0 = 280 + i * 74;
      line(booking.guestName, W / 2 + 84, y0, 56, FONT_HAND, ink, 480);
      const when = `${dayMonth(booking.checkIn)} – ${dayMonth(booking.checkOut)}`;
      line(when, W / 2 + 590, y0, 38, FONT_BOOK, booking.status === "held" ? "#9a6a12" : ink, 360);
    });
    if (!coming.length) line("Nobody yet. The bed is waiting.", W / 2 + 110, 356, 62, FONT_HAND, "#5a3a1a");
    line(longDate(news.today), W / 2 + 84, H - 50, 34, FONT_BOOK, "#7a5a30");
    board.map.needsUpdate = true;
  };
  return { map: board.map, draw };
}

// ---------------------------------------------------------------------------

export type Artwork = {
  maps: Record<string, THREE.Texture>;
  ceilingGlow: THREE.Texture;
  whisper: THREE.Texture;
  update(news: HouseNews): void;
};

export function paintArtwork(today: string): Artwork {
  const tide = tideCalendar();
  const slate = slateBoard();
  const book = ledger();
  const ceiling = ceilingArt();
  const artwork: Artwork = {
    maps: {
      rug: octopusRug(),
      ceiling: ceiling.map,
      corridor: corridor(),
      paint_hill: hillPainting(),
      chart: seaChart(),
      photo: photograph(),
      plaque_button: plaque(512, 332, [
        { text: "PLEASE", size: 64, y: 82 },
        { text: "DO NOT", size: 78, y: 166 },
        { text: "WAKE HER", size: 78, y: 254 },
      ]),
      plaque_lamps: plaque(512, 156, [{ text: "LAMPS", size: 88, y: 82 }]),
      plaque_door: plaque(512, 248, [
        { text: "XIII", size: 126, y: 100 },
        { text: "HILL VIEW", size: 46, y: 196 },
      ]),
      clock_face: clockFace(),
      gauge_face: gaugeFace(),
      tidecal: tide.map,
      slate: slate.map,
      ledger_page: book.map,
    },
    ceilingGlow: ceiling.glow,
    whisper: letHerSleep(),
    update(news) {
      tide.draw(news);
      slate.draw(news);
      book.draw(news);
    },
  };
  artwork.update({ today, price: 0, nights: [], bookings: [], woken: 0 });
  return artwork;
}
