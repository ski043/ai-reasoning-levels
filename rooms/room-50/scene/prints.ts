import * as THREE from "three";
import { dice } from "./dice";

/** Everything in the room that is printed, painted or written, drawn here so that the lettering stays sharp. */

type Pen = CanvasRenderingContext2D;
const SERIF = `"Goudy Bookletter 1911", Georgia, serif`;
const SANS = `"Jost Variable", "Futura", sans-serif`;
const TAU = Math.PI * 2;
const INK = "#14263f";
const RED = "#a3161b";
const CREAM = "#efe6d2";
const BRASS = "#b98a3c";

function sheet(w: number, h: number, draw: (c: Pen, w: number, h: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext("2d")!;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineCap = c.lineJoin = "round";
  draw(c, w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Specks and stains, so that nothing looks as if it had been printed this morning. */
function age(c: Pen, w: number, h: number, amount: number, tone = "90,60,20", seed = 1) {
  const r = dice(seed);
  c.save();
  for (let i = 0; i < 900; i++) {
    c.fillStyle = `rgba(${tone},${0.05 * amount * r()})`;
    const s = r() ** 3 * w * 0.012 + 0.6;
    c.beginPath();
    c.ellipse(r() * w, r() * h, s, s * (0.5 + r()), r() * 3, 0, TAU);
    c.fill();
  }
  const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.55);
  g.addColorStop(0, `rgba(${tone},0)`);
  g.addColorStop(1, `rgba(${tone},${0.3 * amount})`);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.restore();
}

function write(c: Pen, text: string, x: number, y: number, size: number, o: { font?: string; weight?: number; fill?: string; gap?: number; slant?: number; align?: CanvasTextAlign; wide?: number } = {}) {
  c.save();
  c.font = `${o.weight ?? 400} ${size}px ${o.font ?? SERIF}`;
  c.letterSpacing = `${(o.gap ?? 0) * size}px`;
  if (o.wide) {
    const k = o.wide / c.measureText(text).width;
    if (k < 1) c.font = `${o.weight ?? 400} ${size * k}px ${o.font ?? SERIF}`;
  }
  c.fillStyle = o.fill ?? INK;
  c.textAlign = o.align ?? "center";
  c.translate(x + ((o.gap ?? 0) * size) / 2, y);
  if (o.slant) c.transform(1, 0, -o.slant, 1, 0, 0);
  c.fillText(text, 0, 0);
  c.restore();
}

/** Letters along a circle. `at` is the middle of the text, clockwise from the top; `inside` turns them to read from the centre. */
function around(c: Pen, text: string, x: number, y: number, r: number, at: number, size: number, o: { font?: string; weight?: number; fill?: string; gap?: number; inside?: boolean } = {}) {
  c.save();
  c.font = `${o.weight ?? 400} ${size}px ${o.font ?? SERIF}`;
  c.fillStyle = o.fill ?? INK;
  const gap = (o.gap ?? 0.06) * size;
  const widths = [...text].map((l) => c.measureText(l).width + gap);
  const dir = o.inside ? -1 : 1;
  let a = at - (dir * widths.reduce((s, w) => s + w, 0)) / 2 / r;
  [...text].forEach((l, i) => {
    a += (dir * widths[i]) / 2 / r;
    c.save();
    c.translate(x + Math.sin(a) * r, y - Math.cos(a) * r);
    c.rotate(a + (o.inside ? Math.PI : 0));
    c.fillText(l, 0, 0);
    c.restore();
    a += (dir * widths[i]) / 2 / r;
  });
  c.restore();
}

function star(c: Pen, x: number, y: number, r: number, turn = 0, points = 5, waist = 0.42) {
  c.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = turn - TAU / 4 + (i * TAU) / points / 2;
    const q = i % 2 ? r * waist : r;
    c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  c.closePath();
}

/** A small fish, nose to the right. */
function fish(c: Pen, x: number, y: number, s: number, flip = 1) {
  c.save();
  c.translate(x, y);
  c.scale(s * flip, s);
  c.beginPath();
  c.moveTo(1, 0);
  c.bezierCurveTo(0.6, -0.5, -0.2, -0.5, -0.6, -0.06);
  c.lineTo(-1.05, -0.38);
  c.quadraticCurveTo(-0.88, 0, -1.05, 0.38);
  c.lineTo(-0.6, 0.06);
  c.bezierCurveTo(-0.2, 0.5, 0.6, 0.5, 1, 0);
  c.closePath();
  c.restore();
}

// ------------------------------------------------------------- the prints

function sign() {
  return sheet(1024, 538, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#fbf7ec");
    g.addColorStop(1, "#ece4d0");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = RED;
    c.lineWidth = 13;
    c.beginPath();
    c.roundRect(24, 24, w - 48, h - 48, 44);
    c.stroke();
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(43, 43, w - 86, h - 86, 30);
    c.stroke();
    write(c, "PLEASE", w / 2, 112, 66, { fill: INK, gap: 0.16 });
    write(c, "DO NOT PRESS", w / 2, 232, 146, { fill: RED, gap: 0.01, wide: 850 });
    c.strokeStyle = INK;
    c.lineWidth = 3;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(w / 2 + s * 44, 338);
      c.lineTo(w / 2 + s * 320, 338);
      c.stroke();
    }
    c.fillStyle = INK;
    star(c, w / 2, 340, 22);
    c.fill();
    write(c, "The Management", w / 2, 418, 78, { slant: 0.2 });
    // chipped corners
    const r = dice(4);
    for (const [x, y] of [[60, 70], [w - 74, h - 66], [w - 52, 84]])
      for (let i = 0; i < 5; i++) {
        c.fillStyle = i ? "rgba(70,40,20,.5)" : "#1c1a1a";
        c.beginPath();
        c.ellipse(x + (r() - 0.5) * 26, y + (r() - 0.5) * 26, 4 + r() * 9, 3 + r() * 7, r() * 3, 0, TAU);
        c.fill();
      }
  });
}

function button() {
  return sheet(1024, 1024, (c, w) => {
    c.fillStyle = "#f3eee0";
    c.fillRect(0, 0, w, w);
    c.strokeStyle = INK;
    for (const [r, l] of [[498, 6], [362, 5]]) {
      c.lineWidth = l;
      c.beginPath();
      c.arc(512, 512, r, 0, TAU);
      c.stroke();
    }
    around(c, "IN CASE OF CHRISTMAS", 512, 516, 430, 0, 82, { gap: 0.14 });
    around(c, "PRESS HERE", 512, 508, 430, Math.PI, 82, { gap: 0.14, inside: true, fill: RED });
    c.fillStyle = RED;
    for (const a of [1.83, -1.83]) {
      star(c, 512 + Math.sin(a) * 430, 512 - Math.cos(a) * 430, 30, a);
      c.fill();
    }
  });
}

function switchLabel() {
  return sheet(768, 256, (c, w, h) => {
    c.fillStyle = "#efe7d4";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = INK;
    c.lineWidth = 5;
    c.strokeRect(14, 14, w - 28, h - 28);
    write(c, "LAMPS", w / 2, 92, 104, { gap: 0.2 });
    write(c, "the neighbours are shy", w / 2, 192, 58, { fill: RED, slant: 0.16 });
  });
}

function gauge() {
  return sheet(768, 768, (c, w) => {
    const m = w / 2;
    c.fillStyle = "#f4efe2";
    c.fillRect(0, 0, w, w);
    const angle = (v: number) => (-150 + (v / 3000) * 300) * (Math.PI / 180);
    c.lineWidth = 26;
    c.strokeStyle = RED;
    c.beginPath();
    c.arc(m, m, 306, angle(2600) - TAU / 4, angle(3000) - TAU / 4);
    c.stroke();
    c.strokeStyle = INK;
    for (let v = 0; v <= 3000; v += 50) {
      const a = angle(v);
      const big = v % 500 === 0;
      c.lineWidth = big ? 8 : 3;
      c.beginPath();
      c.moveTo(m + Math.sin(a) * 332, m - Math.cos(a) * 332);
      c.lineTo(m + Math.sin(a) * (big ? 284 : 306), m - Math.cos(a) * (big ? 284 : 306));
      c.stroke();
      if (big) write(c, v.toLocaleString("en"), m + Math.sin(a) * 226, m - Math.cos(a) * 230, 46, { font: SANS, weight: 500 });
    }
    write(c, "METRES", m, m - 108, 34, { font: SANS, weight: 500, gap: 0.24 });
    write(c, "below the lobby", m, m - 66, 34, { slant: 0.16 });
    write(c, "red: too far", m, m + 262, 38, { slant: 0.16, fill: RED });
    age(c, w, w, 0.5);
  });
}

/** Where the needle of the lift dial points for each floor, in degrees from the right. */
export const FLOORS = { lobby: 168, bed: 12 };

function dial() {
  return sheet(1024, 1024, (c, w) => {
    const m = w / 2;
    c.fillStyle = "#f1ead9";
    c.fillRect(0, 0, w, w);
    const mark = (deg: number, name: string, size = 42, fill = INK) => {
      const a = ((90 - deg) * Math.PI) / 180;
      c.strokeStyle = fill;
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(m + Math.sin(a) * 492, m - Math.cos(a) * 492);
      c.lineTo(m + Math.sin(a) * 456, m - Math.cos(a) * 456);
      c.stroke();
      around(c, name, m, m, 418, a, size, { fill, gap: 0.05 });
    };
    mark(FLOORS.lobby, "LOBBY");
    mark(117, "LAST LIGHT");
    mark(70, "MIDNIGHT");
    mark(FLOORS.bed + 4, "SEA BED", 42, RED);
    c.strokeStyle = INK;
    c.lineWidth = 4;
    c.beginPath();
    c.arc(m, m, 372, Math.PI, TAU);
    c.stroke();
    write(c, "LIFT", m, m - 226, 74, { gap: 0.2 });
    write(c, "next stop: up", m, m - 158, 44, { slant: 0.16, fill: "#5d5348" });
    age(c, w, w, 0.5);
  });
}

function letter() {
  return sheet(620, 868, (c, w, h) => {
    c.fillStyle = "#f3ead3";
    c.fillRect(0, 0, w, h);
    age(c, w, h, 0.7, "120,90,40", 8);
    const lines = LETTER.flatMap((p) => [...wrap(c, p, 500, 36), ""]);
    let y = 74;
    for (const l of lines) {
      if (l) write(c, l, 58, y, 36, { align: "left", slant: 0.18 });
      y += l ? 45 : 24;
    }
    // signed with a sucker
    c.strokeStyle = "rgba(150,50,30,.55)";
    for (const [x, q, r] of [[500, 790, 34], [548, 742, 24], [444, 812, 20]]) {
      c.lineWidth = r * 0.3;
      c.beginPath();
      c.arc(x, q, r, 0, TAU);
      c.stroke();
    }
  });
}

export const LETTER = [
  "Dear Father Christmas,",
  "I have been good all year, often in eight places at once.",
  "Please bring a star for our tree. The ones down here are lovely, but they walk away.",
  "Our chimney goes DOWN, not up. Mind the volcano.",
  "All eight stockings are mine.",
  "Yours, with every arm,",
  "Otto (bellhop)",
];

export const GUESTBOOK = [
  ["Asked for a sea view. Got one.", "Mr and Mrs Haddock"],
  ["Came for the quiet. The whale sings. Stayed for the whale.", "A. Marlin"],
  ["Could not find the beach.", "The Millers, Room 12"],
  ["The cat did not wake up once.", "Family Sole"],
  ["Pressed the button. Would press again.", "Anonymous"],
];

function wrap(c: Pen, text: string, width: number, size: number) {
  c.font = `400 ${size}px ${SERIF}`;
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (c.measureText(next).width > width && line) {
      out.push(line);
      line = word;
    } else line = next;
  }
  return [...out, line];
}

function ledger() {
  return sheet(1376, 960, (c, w, h) => {
    c.fillStyle = "#f2e8d0";
    c.fillRect(0, 0, w, h);
    age(c, w, h, 0.6, "120,90,40", 3);
    const fold = c.createLinearGradient(w / 2 - 90, 0, w / 2 + 90, 0);
    fold.addColorStop(0, "rgba(70,45,20,0)");
    fold.addColorStop(0.5, "rgba(70,45,20,.45)");
    fold.addColorStop(1, "rgba(70,45,20,0)");
    c.fillStyle = fold;
    c.fillRect(w / 2 - 90, 0, 180, h);
    write(c, "Our guests write", 340, 92, 62);
    let y = 176;
    GUESTBOOK.forEach(([text, name], i) => {
      const fill = ["#1b2f52", "#3a2416", "#1f3d2e", "#27304a", "#5a1a1a"][i];
      for (const l of wrap(c, text, 480, 36)) {
        write(c, l, 92, y, 36, { align: "left", slant: 0.2, fill });
        y += 42;
      }
      write(c, `— ${name}`, 590, y, 30, { align: "right", slant: 0.2, fill });
      y += 62;
    });
    write(c, "Register", 1032, 92, 62);
    c.strokeStyle = "rgba(163,22,27,.55)";
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(1010, 150);
    c.lineTo(1010, 880);
    c.moveTo(1170, 150);
    c.lineTo(1170, 880);
    c.stroke();
    c.strokeStyle = "rgba(20,60,110,.28)";
    for (let i = 0; i < 15; i++) {
      c.beginPath();
      c.moveTo(748, 206 + i * 48);
      c.lineTo(1316, 206 + i * 48);
      c.stroke();
    }
    write(c, "GUEST", 860, 170, 24, { font: SANS, gap: 0.16 });
    write(c, "ARRIVES", 1090, 170, 24, { font: SANS, gap: 0.1 });
    write(c, "LEAVES", 1246, 170, 24, { font: SANS, gap: 0.1 });
    write(c, "your name here", 872, 230, 34, { slant: 0.2, fill: "rgba(27,47,82,.55)" });
  });
}

/** How the hotel is built, for guests who wonder where they are. */
function section() {
  return sheet(1120, 1600, (c, w, h) => {
    const roll = dice(77);
    const top = 372;                    // the surface of the sea
    const floor = 1408;
    const shaft = 420;
    c.fillStyle = CREAM;
    c.fillRect(0, 0, w, h);
    const inner = { x: 46, y: 46, w: w - 92, h: h - 92 };
    c.save();
    c.beginPath();
    c.rect(inner.x, inner.y, inner.w, inner.h);
    c.clip();

    // night sky
    const sky = c.createLinearGradient(0, 0, 0, top);
    sky.addColorStop(0, "#1d2f52");
    sky.addColorStop(1, "#6f86a0");
    c.fillStyle = sky;
    c.fillRect(0, 0, w, top);
    c.fillStyle = "#f3e9cf";
    for (let i = 0; i < 90; i++) {
      c.globalAlpha = 0.3 + roll() * 0.7;
      star(c, 60 + roll() * 1000, 60 + roll() * 230, 1.6 + roll() * 3.6, roll(), 4, 0.3);
      c.fill();
    }
    c.globalAlpha = 1;
    c.beginPath();
    c.arc(930, 138, 40, 0, TAU);
    c.fill();
    c.fillStyle = "#26395c";
    c.beginPath();
    c.arc(948, 128, 36, 0, TAU);
    c.fill();

    // the sea, darker with every line
    const sea = c.createLinearGradient(0, top, 0, floor);
    sea.addColorStop(0, "#7fb2ae");
    sea.addColorStop(0.18, "#3f7f8d");
    sea.addColorStop(0.5, "#1d4a66");
    sea.addColorStop(1, "#0e2440");
    c.fillStyle = sea;
    c.fillRect(0, top, w, h);
    c.strokeStyle = "rgba(240,232,210,.17)";
    c.lineWidth = 1.6;
    for (let y = top + 14, d = 26; y < floor; y += d, d = Math.max(7, d * 0.975)) {
      c.beginPath();
      for (let x = 40; x <= w - 40; x += 12) c.lineTo(x, y + 3 * Math.sin(x * 0.03 + y) * Math.exp(-(y - top) / 260));
      c.stroke();
    }
    c.strokeStyle = CREAM;
    c.lineWidth = 4;
    c.beginPath();
    for (let x = 40; x <= w - 40; x += 6) c.lineTo(x, top + 7 * Math.abs(Math.sin(x * 0.045)) - 4);
    c.stroke();

    // the rock the hotel stands on
    c.fillStyle = "#4a3f39";
    c.beginPath();
    c.moveTo(0, 330);
    c.lineTo(560, 330);
    c.bezierCurveTo(600, 372, 560, 430, 520, 470);
    c.bezierCurveTo(490, 540, 330, 560, 250, 700);
    c.bezierCurveTo(210, 830, 150, 900, 0, 960);
    c.closePath();
    c.fill();
    c.strokeStyle = "rgba(240,232,210,.2)";
    c.lineWidth = 2;
    for (let i = 0; i < 46; i++) {
      const x = 50 + roll() * 440;
      const y = 350 + roll() * 460 * (1 - x / 620);
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 20 + roll() * 34, y + 10 + roll() * 16);
      c.stroke();
    }

    // the hotel
    const wall = "#efe2c4";
    c.fillStyle = wall;
    c.fillRect(170, 196, 360, 134);
    c.fillRect(290, 150, 120, 60);
    for (const x of [150, 494]) c.fillRect(x, 166, 56, 164);
    c.fillStyle = "#7c2320";
    for (const x of [142, 486]) {
      c.beginPath();
      c.moveTo(x, 168);
      c.quadraticCurveTo(x + 36, 150, x + 36, 100);
      c.quadraticCurveTo(x + 36, 150, x + 72, 168);
      c.fill();
    }
    c.beginPath();
    c.moveTo(196, 198);
    c.lineTo(226, 164);
    c.lineTo(290, 164);
    c.lineTo(350, 108);
    c.lineTo(410, 164);
    c.lineTo(474, 164);
    c.lineTo(504, 198);
    c.fill();
    c.strokeStyle = "#efe2c4";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(350, 110);
    c.lineTo(350, 70);
    c.stroke();
    c.fillStyle = RED;
    c.beginPath();
    c.moveTo(352, 70);
    c.lineTo(396, 80);
    c.lineTo(352, 92);
    c.fill();
    c.fillStyle = "#f7f4ea";
    c.beginPath();
    for (let x = 60; x <= 590; x += 10) c.lineTo(x, 326 - 5 * Math.abs(Math.sin(x * 0.05)));
    c.lineTo(590, 342);
    c.lineTo(60, 342);
    c.fill();
    for (let r = 0; r < 3; r++)
      for (let i = 0; i < 12; i++) {
        c.fillStyle = roll() > 0.28 ? "#f0b545" : "#4b5b73";
        c.beginPath();
        c.roundRect(188 + i * 27.4, 212 + r * 36, 13, 21, [6, 6, 0, 0]);
        c.fill();
      }
    c.fillStyle = "#4b2a1c";
    c.beginPath();
    c.roundRect(334, 286, 32, 44, [16, 16, 0, 0]);
    c.fill();

    // the lift
    c.fillStyle = "#0a1526";
    c.fillRect(shaft - 15, 330, 30, floor - 330 - 64);
    c.strokeStyle = BRASS;
    c.lineWidth = 5;
    c.strokeRect(shaft - 15, 332, 30, floor - 332 - 64);
    c.lineWidth = 3;
    for (let y = 356; y < floor - 70; y += 24) {
      c.beginPath();
      c.moveTo(shaft - 14, y);
      c.lineTo(shaft + 14, y);
      c.stroke();
    }
    c.fillStyle = "#f0b545";
    c.fillRect(shaft - 11, 742, 22, 34);
    c.fillStyle = "#1a1a1a";
    c.beginPath();
    c.arc(shaft, 756, 5, 0, TAU);
    c.fill();
    c.fillRect(shaft - 4, 760, 8, 15);

    // herring, on their way to somewhere
    c.fillStyle = "#dfe9e2";
    for (let i = 0; i < 26; i++) {
      fish(c, 610 + (i % 7) * 40 + roll() * 16, 432 + Math.floor(i / 7) * 26 + roll() * 12, 13, -1);
      c.fill();
    }
    // a submarine with a wreath
    c.save();
    c.translate(690, 690);
    c.fillStyle = "#c99a3f";
    c.beginPath();
    c.ellipse(0, 0, 128, 40, 0, 0, TAU);
    c.fill();
    c.beginPath();
    c.roundRect(-30, -76, 66, 48, 10);
    c.fill();
    c.fillRect(8, -106, 7, 36);
    c.fillRect(8, -106, 26, 7);
    c.beginPath();
    c.moveTo(118, 0);
    c.lineTo(160, -32);
    c.lineTo(160, 32);
    c.fill();
    c.fillStyle = "#17304a";
    for (const x of [-26, 20, 66]) {
      c.beginPath();
      c.arc(x, 0, 14, 0, TAU);
      c.fill();
    }
    c.strokeStyle = "#1e5b3a";
    c.lineWidth = 9;
    c.beginPath();
    c.arc(-84, 2, 17, 0, TAU);
    c.stroke();
    c.fillStyle = RED;
    c.beginPath();
    c.arc(-84, 20, 6, 0, TAU);
    c.fill();
    c.restore();
    // a whale and a squid, arm-wrestling
    c.save();
    c.translate(790, 900);
    c.fillStyle = "#8fa3b2";
    c.beginPath();
    c.moveTo(-150, -34);
    c.bezierCurveTo(-60, -74, 90, -64, 176, 8);
    c.lineTo(238, -26);
    c.quadraticCurveTo(226, 12, 246, 48);
    c.lineTo(176, 26);
    c.bezierCurveTo(90, 62, -40, 58, -150, 40);
    c.quadraticCurveTo(-172, 4, -150, -34);
    c.fill();
    c.strokeStyle = "#3a4e60";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(-154, 26);
    c.lineTo(-52, 18);
    c.stroke();
    c.fillStyle = "#12202e";
    c.beginPath();
    c.arc(-46, -2, 5, 0, TAU);
    c.fill();
    c.restore();
    c.save();
    c.translate(560, 900);
    c.fillStyle = "#c4553a";
    c.strokeStyle = "#c4553a";
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(-14, -8);
    c.quadraticCurveTo(-30, -70, 4, -122);
    c.quadraticCurveTo(38, -70, 24, -8);
    c.fill();
    c.beginPath();
    c.moveTo(4, -124);
    c.lineTo(-30, -84);
    c.lineTo(40, -84);
    c.fill();
    for (let i = 0; i < 6; i++) {
      c.beginPath();
      c.moveTo(-10 + i * 6, -10);
      if (i < 4) c.bezierCurveTo(-34 + i * 16, 30, 10 + i * 8, 46, -30 + i * 22, 84);
      else c.bezierCurveTo(40, 26, 60, -30, 84 + i * 2, -6 + (i - 4) * 14);
      c.stroke();
    }
    c.fillStyle = "#f5ecd6";
    c.beginPath();
    c.arc(12, -24, 8, 0, TAU);
    c.fill();
    c.fillStyle = "#111";
    c.beginPath();
    c.arc(14, -24, 4, 0, TAU);
    c.fill();
    c.restore();
    // one lost sock
    c.save();
    c.translate(960, 1196);
    c.rotate(0.5);
    c.fillStyle = RED;
    c.beginPath();
    c.roundRect(-12, -40, 26, 58, 6);
    c.roundRect(-12, 0, 52, 26, 12);
    c.fill();
    c.fillStyle = "#f3efe6";
    c.fillRect(-14, -46, 30, 14);
    c.restore();
    // anglerfish
    c.save();
    c.translate(690, 1180);
    c.fillStyle = "#070d18";
    c.beginPath();
    c.ellipse(0, 0, 58, 44, 0, 0, TAU);
    c.fill();
    c.beginPath();
    c.moveTo(48, 0);
    c.lineTo(96, -30);
    c.lineTo(88, 26);
    c.fill();
    c.fillStyle = "#e9e2cc";
    for (let i = 0; i < 6; i++) {
      c.beginPath();
      c.moveTo(-56 + i * 10, 8);
      c.lineTo(-52 + i * 10, 26);
      c.lineTo(-47 + i * 10, 8);
      c.fill();
    }
    c.beginPath();
    c.arc(-26, -14, 6, 0, TAU);
    c.fill();
    c.strokeStyle = "#5d6f86";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(-16, -40);
    c.quadraticCurveTo(-36, -96, -84, -56);
    c.stroke();
    const lure = c.createRadialGradient(-84, -52, 2, -84, -52, 44);
    lure.addColorStop(0, "#fff0b8");
    lure.addColorStop(0.25, "rgba(255,206,96,.8)");
    lure.addColorStop(1, "rgba(255,190,70,0)");
    c.fillStyle = lure;
    c.fillRect(-140, -110, 110, 110);
    c.restore();

    // the bottom, with snow on it
    c.fillStyle = "#c9d3d6";
    c.beginPath();
    c.moveTo(0, floor + 20);
    for (let x = 0; x <= w; x += 8) c.lineTo(x, floor + 14 * Math.sin(x * 0.011 + 1) + 6 * Math.sin(x * 0.031));
    c.lineTo(w, h);
    c.lineTo(0, h);
    c.fill();
    // cottages in the distance
    for (const [x, s] of [[596, 0.85], [676, 1.2], [772, 0.95]]) {
      const y = floor + 14 * Math.sin(x * 0.011 + 1) + 4;
      c.fillStyle = "#3a2a2a";
      c.beginPath();
      c.ellipse(x, y, 34 * s, 38 * s, 0, Math.PI, TAU);
      c.fill();
      c.strokeStyle = "#f4f4ee";
      c.lineWidth = 7 * s;
      c.beginPath();
      c.arc(x, y - 3 * s, 34 * s, Math.PI * 1.2, Math.PI * 1.8);
      c.stroke();
      c.fillStyle = "#f4c04f";
      c.beginPath();
      c.arc(x, y - 14 * s, 7 * s, 0, TAU);
      c.fill();
    }
    // our room
    c.save();
    c.translate(shaft, floor - 34);
    c.fillStyle = "#1c4a4c";
    c.beginPath();
    c.roundRect(-92, -46, 184, 92, 42);
    c.fill();
    c.strokeStyle = BRASS;
    c.lineWidth = 6;
    c.stroke();
    for (const x of [-44, 44]) {
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(x, -44);
      c.lineTo(x, 44);
      c.stroke();
    }
    c.fillStyle = "#ffd98a";
    c.beginPath();
    c.arc(0, 2, 27, 0, TAU);
    c.fill();
    c.lineWidth = 6;
    c.stroke();
    c.fillStyle = "#1f5a38";
    c.beginPath();
    c.moveTo(0, -20);
    c.lineTo(13, 20);
    c.lineTo(-13, 20);
    c.fill();
    c.restore();
    c.fillStyle = RED;
    c.beginPath();
    c.moveTo(shaft - 116, floor - 34);
    c.lineTo(shaft - 164, floor - 62);
    c.lineTo(shaft - 164, floor - 46);
    c.lineTo(shaft - 226, floor - 46);
    c.lineTo(shaft - 226, floor - 22);
    c.lineTo(shaft - 164, floor - 22);
    c.lineTo(shaft - 164, floor - 6);
    c.fill();
    write(c, "YOU ARE", shaft - 252, floor - 112, 36, { fill: "#f6d9a0", font: SANS, weight: 600, gap: 0.06 });
    write(c, "HERE", shaft - 252, floor - 78, 36, { fill: "#f6d9a0", font: SANS, weight: 600, gap: 0.06 });

    // depth, down the right-hand side
    const depth = (m: number) => top + (Math.sqrt(m / 2512) * 0.45 + (m / 2512) * 0.55) * (floor - 34 - top);
    c.fillStyle = "#efe6d2";
    for (const [m, note] of [[200, "last daylight"], [800, "last postbox"], [1500, "ears pop"], [2512, "breakfast from 8"]] as const) {
      const y = depth(m) - (m === 2512 ? 26 : 0);
      c.fillRect(w - 112, y - 2, 60, 4);
      write(c, `${m.toLocaleString("en")} m`, w - 122, y - 13, 30, { font: SANS, weight: 500, fill: "#f3ead6", align: "right" });
      write(c, note, w - 122, y + 19, 29, { fill: "#d9c79c", align: "right", slant: 0.14 });
    }
    c.restore();

    // frame and title
    c.strokeStyle = INK;
    c.lineWidth = 5;
    c.strokeRect(inner.x, inner.y, inner.w, inner.h);
    c.lineWidth = 2;
    c.strokeRect(inner.x - 12, inner.y - 12, inner.w + 24, inner.h + 24);
    c.fillStyle = CREAM;
    c.fillRect(inner.x + 3, h - 158, inner.w - 6, 109);
    c.fillStyle = INK;
    c.fillRect(inner.x, h - 161, inner.w, 4);
    write(c, "THE HOTEL, CUT IN HALF", w / 2, h - 118, 48, { gap: 0.07 });
    write(c, "not to scale, for your own peace of mind", w / 2, h - 74, 32, { slant: 0.16 });
    age(c, w, h, 0.45, "110,80,30", 5);
  });
}

// --------------------------------------------------------- the night board

export type Night = { date: string; state: "free" | "taken" | "held" | "past" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 98 by 76 cm of painted board, with thirty-five holes for thirty-five nights. */
function board(nights: Night[]) {
  const K = 1500;
  const w = 0.98 * K;
  const h = 0.76 * K;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const draw = (list: Night[]) => {
    const c = canvas.getContext("2d")!;
    c.textAlign = "center";
    c.textBaseline = "middle";
    const x = (m: number) => w / 2 + m * K;
    const y = (m: number) => h / 2 - m * K;
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#173c44");
    g.addColorStop(1, "#0f2a33");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    age(c, w, h, 0.5, "0,0,0", 11);
    c.strokeStyle = "#c79a4a";
    c.lineWidth = 4;
    c.strokeRect(13, 13, w - 26, h - 26);
    c.lineWidth = 1.6;
    c.strokeRect(22, 22, w - 44, h - 44);
    const gold = "#e6c27a";
    write(c, "NIGHTS", x(0), y(0.313), 92, { fill: gold, gap: 0.2 });
    write(c, "a lit window is a free one", x(0), y(0.261), 42, { fill: "#d8cfb6", slant: 0.16 });
    ["M", "T", "W", "T", "F", "S", "S"].forEach((d, i) => write(c, d, x((i - 3) * 0.128), y(0.216), 34, { font: SANS, weight: 500, fill: "#9fb3ae" }));
    list.slice(0, 35).forEach((n, i) => {
      const px = x(((i % 7) - 3) * 0.128);
      const py = y(0.158 - Math.floor(i / 7) * 0.112 - 0.0605);
      const day = Number(n.date.slice(8));
      const text = day === 1 || i === 0 ? `${day} ${MONTHS[Number(n.date.slice(5, 7)) - 1]}` : String(day);
      write(c, text, px, py, 34, { font: SANS, weight: 500, fill: n.state === "past" ? "#4f6a6d" : n.state === "free" ? "#fff0c9" : "#87a09f" });
    });
    t.needsUpdate = true;
  };
  draw(nights);
  return { texture: t, draw };
}

export function makePrints() {
  const nights = board([]);
  return {
    textures: {
      print_sign: sign(),
      print_button: button(),
      print_switch: switchLabel(),
      print_gauge: gauge(),
      print_dial: dial(),
      print_letter: letter(),
      print_ledger: ledger(),
      print_map: section(),
      print_board: nights.texture,
    } as Record<string, THREE.Texture>,
    showNights: nights.draw,
  };
}
