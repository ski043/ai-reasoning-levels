import * as THREE from "three";

/**
 * Everything in the suite that is printed, painted or written: drawn on canvases at start-up.
 * The names match the material names in room.glb.
 */

const DISPLAY = "Federo, 'Trebuchet MS', sans-serif";
const TEXT = "'Sorts Mill Goudy', Georgia, serif";
const HAND = "'La Belle Aurore', 'Bradley Hand', cursive";

const INK = "#2b2118";
const RED = "#7a1b2b";
const GREEN = "#17392f";
const GOLD = "#b98f4c";
const PAPER = "#e8dcc0";

type Ctx = CanvasRenderingContext2D;

export async function loadFonts() {
  const wanted = [`48px Federo`, `48px "Sorts Mill Goudy"`, `italic 48px "Sorts Mill Goudy"`, `48px "La Belle Aurore"`];
  await Promise.race([Promise.allSettled(wanted.map((f) => document.fonts.load(f, "Mitzihorn"))), new Promise((r) => setTimeout(r, 3000))]);
}

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  return [c, g];
}

/** Small deterministic random numbers, so the prints look the same on every visit. */
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Paper fibres, foxing and uneven ink. */
function age(g: Ctx, w: number, h: number, strength = 1, seed = 1) {
  const r = random(seed);
  g.save();
  for (let i = 0; i < (w * h) / 900; i++) {
    g.fillStyle = r() > 0.5 ? `rgba(60,40,20,${0.05 * strength * r()})` : `rgba(255,250,235,${0.06 * strength * r()})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 1.5);
  }
  for (let i = 0; i < 12 * strength; i++) {
    const x = r() * w, y = r() * h, s = (0.02 + r() * 0.06) * w;
    const f = g.createRadialGradient(x, y, 0, x, y, s);
    f.addColorStop(0, `rgba(120,80,30,${0.06 * r()})`);
    f.addColorStop(1, "rgba(120,80,30,0)");
    g.fillStyle = f;
    g.fillRect(x - s, y - s, 2 * s, 2 * s);
  }
  const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
  v.addColorStop(0, "rgba(70,40,10,0)");
  v.addColorStop(1, `rgba(70,40,10,${0.2 * strength})`);
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
  g.restore();
}

function spaced(g: Ctx, text: string, x: number, y: number, spacing: number) {
  g.letterSpacing = `${spacing}px`;
  g.fillText(text, x + spacing / 2, y);
  g.letterSpacing = "0px";
}

function wrap(g: Ctx, text: string, x: number, y: number, width: number, line: number) {
  let row = "";
  for (const word of text.split(" ")) {
    if (g.measureText(row + word).width > width && row) {
      g.fillText(row.trim(), x, y);
      y += line;
      row = "";
    }
    row += word + " ";
  }
  g.fillText(row.trim(), x, y);
  return y + line;
}

/** The founder of the hotel, sitting, seen from behind. */
export function drawCat(g: Ctx, cx: number, base: number, s: number, flip = 1) {
  const X = (x: number) => cx + flip * x * s;
  const Y = (y: number) => base - y * s;
  g.beginPath();
  g.moveTo(X(-0.2), Y(0));
  g.quadraticCurveTo(X(-0.33), Y(0.25), X(-0.15), Y(0.52));
  g.quadraticCurveTo(X(-0.1), Y(0.62), X(-0.12), Y(0.68));
  g.lineTo(X(0.12), Y(0.68));
  g.quadraticCurveTo(X(0.1), Y(0.62), X(0.15), Y(0.52));
  g.quadraticCurveTo(X(0.33), Y(0.25), X(0.2), Y(0));
  g.quadraticCurveTo(X(0), Y(-0.03), X(-0.2), Y(0));
  g.fill();
  g.beginPath();
  g.ellipse(X(0), Y(0.76), 0.16 * s, 0.135 * s, 0, 0, Math.PI * 2);
  g.fill();
  for (const q of [-1, 1]) {
    g.beginPath();
    g.moveTo(X(q * 0.157), Y(0.77));
    g.quadraticCurveTo(X(q * 0.17), Y(0.92), X(q * 0.137), Y(1));
    g.quadraticCurveTo(X(q * 0.08), Y(0.95), X(q * 0.02), Y(0.88));
    g.fill();
  }
  g.lineWidth = 0.055 * s;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(X(0.16), Y(0.03));
  g.quadraticCurveTo(X(0.46), Y(-0.03), X(0.46), Y(0.2));
  g.quadraticCurveTo(X(0.46), Y(0.36), X(0.34), Y(0.36));
  g.stroke();
}

function flake(g: Ctx, cx: number, cy: number, r: number, width: number) {
  g.save();
  g.translate(cx, cy);
  g.lineWidth = width;
  g.lineCap = "round";
  for (let k = 0; k < 6; k++) {
    g.rotate(Math.PI / 3);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(r, 0);
    for (const [f, l] of [[0.42, 0.26], [0.68, 0.2]]) {
      for (const q of [-1, 1]) {
        g.moveTo(r * f, 0);
        g.lineTo(r * (f + l * 0.75), q * r * l);
      }
    }
    g.stroke();
  }
  g.restore();
}

function poster() {
  const w = 1024, h = 1463;
  const [c, g] = canvas(w, h);
  const sky = g.createLinearGradient(0, 0, 0, h * 0.75);
  sky.addColorStop(0, "#0e1a38");
  sky.addColorStop(0.6, "#27457a");
  sky.addColorStop(1, "#6d8fb4");
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  const r = random(7);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(246,232,190,${0.3 + 0.7 * r()})`;
    g.beginPath();
    g.arc(r() * w, r() * h * 0.5, 1 + r() * 3.4, 0, 7);
    g.fill();
  }
  // the mountain: two peaks that one could take for ears
  const ridge = (dx: number, dy: number) => {
    g.beginPath();
    g.moveTo(-20, h * 0.86);
    g.bezierCurveTo(120 + dx, h * 0.72 + dy, 190 + dx, h * 0.52 + dy, 268 + dx, h * 0.42 + dy);
    g.bezierCurveTo(290 + dx, h * 0.33 + dy, 300 + dx, h * 0.27 + dy, 330 + dx, h * 0.225 + dy);
    g.bezierCurveTo(372 + dx, h * 0.265 + dy, 402 + dx, h * 0.31 + dy, 430 + dx, h * 0.335 + dy);
    g.bezierCurveTo(490 + dx, h * 0.322 + dy, 540 + dx, h * 0.322 + dy, 596 + dx, h * 0.335 + dy);
    g.bezierCurveTo(626 + dx, h * 0.31 + dy, 656 + dx, h * 0.265 + dy, 698 + dx, h * 0.225 + dy);
    g.bezierCurveTo(728 + dx, h * 0.27 + dy, 738 + dx, h * 0.33 + dy, 758 + dx, h * 0.42 + dy);
    g.bezierCurveTo(840 + dx, h * 0.52 + dy, 900 + dx, h * 0.72 + dy, w + 20, h * 0.84);
    g.lineTo(w + 20, h);
    g.lineTo(-20, h);
    g.closePath();
  };
  ridge(10, -7);
  g.fillStyle = "#f0dfb4";
  g.fill();
  ridge(0, 6);
  g.fillStyle = "#10131f";
  g.fill();
  g.save();
  ridge(0, 6);
  g.clip();
  g.fillStyle = "#1b2136";
  g.beginPath();
  g.moveTo(330, h * 0.23);
  g.lineTo(420, h * 0.34);
  g.lineTo(380, h * 0.6);
  g.lineTo(250, h * 0.9);
  g.lineTo(0, h);
  g.lineTo(0, h * 0.7);
  g.fill();
  g.beginPath();
  g.moveTo(698, h * 0.23);
  g.lineTo(640, h * 0.36);
  g.lineTo(700, h * 0.62);
  g.lineTo(620, h * 0.9);
  g.lineTo(760, h * 0.8);
  g.fill();
  g.restore();
  // snowfields, firs and the hotel
  g.fillStyle = "#e9eef2";
  g.beginPath();
  g.moveTo(0, h * 0.8);
  g.bezierCurveTo(w * 0.3, h * 0.72, w * 0.55, h * 0.83, w, h * 0.745);
  g.lineTo(w, h);
  g.lineTo(0, h);
  g.fill();
  g.fillStyle = "#b9cbdc";
  g.beginPath();
  g.moveTo(0, h * 0.87);
  g.bezierCurveTo(w * 0.35, h * 0.8, w * 0.7, h * 0.89, w, h * 0.82);
  g.lineTo(w, h);
  g.lineTo(0, h);
  g.fill();
  const fir = (x: number, y: number, s: number) => {
    g.fillStyle = GREEN;
    for (let k = 0; k < 4; k++) {
      const a = s * (1 - k * 0.2), b = y - k * s * 0.42;
      g.beginPath();
      g.moveTo(x - a * 0.42, b);
      g.lineTo(x, b - s * 0.7);
      g.lineTo(x + a * 0.42, b);
      g.fill();
    }
  };
  for (const [x, y, s] of [[90, 0.83, 90], [170, 0.835, 62], [860, 0.8, 100], [940, 0.815, 70], [760, 0.815, 56], [265, 0.82, 44]]) fir(x, y * h, s);
  const hx = w / 2, hy = h * 0.812;
  g.fillStyle = "#efe0bb";
  g.fillRect(hx - 92, hy - 76, 184, 80);
  g.fillStyle = RED;
  g.beginPath();
  g.moveTo(hx - 104, hy - 74);
  g.lineTo(hx - 70, hy - 112);
  g.lineTo(hx + 70, hy - 112);
  g.lineTo(hx + 104, hy - 74);
  g.fill();
  g.fillStyle = "#f4a93c";
  for (let i = 0; i < 7; i++) for (let k = 0; k < 3; k++) g.fillRect(hx - 82 + i * 25, hy - 68 + k * 23, 12, 14);
  g.fillStyle = "#101a30";
  g.fillRect(0, h * 0.87, w, h * 0.13);
  g.fillStyle = "#f0dfb4";
  g.font = `118px ${DISPLAY}`;
  spaced(g, "MITZIHORN", w / 2, h * 0.938, 14);
  g.font = `italic 38px ${TEXT}`;
  g.fillText("Winter daily. Dormant.", w / 2, h * 0.966);
  g.strokeStyle = "#f0dfb4";
  g.lineWidth = 5;
  g.strokeRect(24, 24, w - 48, h - 48);
  age(g, w, h, 0.9, 3);
  return c;
}

function founder() {
  const w = 768, h = 951;
  const [c, g] = canvas(w, h);
  g.fillStyle = GREEN;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#e6d8b6";
  g.beginPath();
  g.ellipse(w / 2, h * 0.46, w * 0.37, h * 0.36, 0, 0, 7);
  g.fill();
  g.strokeStyle = GOLD;
  g.lineWidth = 9;
  g.stroke();
  g.fillStyle = g.strokeStyle = "#14110f";
  drawCat(g, w / 2 - 14, h * 0.735, h * 0.5);
  // white tie, naturally
  g.fillStyle = "#f4efe2";
  g.beginPath();
  const tx = w / 2 - 14, ty = h * 0.735 - 0.625 * h * 0.5;
  g.moveTo(tx, ty);
  g.lineTo(tx - 42, ty - 20);
  g.lineTo(tx - 42, ty + 20);
  g.lineTo(tx, ty);
  g.lineTo(tx + 42, ty - 20);
  g.lineTo(tx + 42, ty + 20);
  g.fill();
  g.fillStyle = GOLD;
  g.font = `46px ${DISPLAY}`;
  g.fillText("The Founder", w / 2, h * 0.905);
  g.font = `italic 30px ${TEXT}`;
  g.fillText("resting nearby", w / 2, h * 0.948);
  age(g, w, h, 1.2, 9);
  return c;
}

export const HOUSE_RULES = [
  "Snow falls daily. The weather is done by hand.",
  "Kindly do not tap the glass. It may tap back.",
  "The Mitzihorn is dormant. Let it lie.",
  "Midnight is at twelve. Should it be late, press the red button, once, and hold on to something.",
  "Check-out day is free for the next guest. So is the view.",
];

function rules() {
  const w = 760, h = 1056;
  const [c, g] = canvas(w, h);
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = GREEN;
  g.lineWidth = 3;
  g.strokeRect(40, 40, w - 80, h - 80);
  g.lineWidth = 1;
  g.strokeRect(50, 50, w - 100, h - 100);
  g.fillStyle = g.strokeStyle = GREEN;
  flake(g, w / 2, 122, 34, 4);
  g.font = `66px ${DISPLAY}`;
  g.fillText("House Rules", w / 2, 232);
  g.fillStyle = INK;
  let y = 316;
  HOUSE_RULES.forEach((rule, i) => {
    g.fillStyle = RED;
    g.font = `40px ${DISPLAY}`;
    g.textAlign = "right";
    g.fillText(`${i + 1}`, 118, y + 2);
    g.textAlign = "left";
    g.fillStyle = INK;
    g.font = `35px ${TEXT}`;
    y = wrap(g, rule, 144, y, w - 224, 44) + 24;
  });
  g.textAlign = "center";
  g.font = `italic 30px ${TEXT}`;
  g.fillText("The Management", w / 2, h - 96);
  age(g, w, h, 1, 5);
  return c;
}

function print(which: 1 | 2) {
  const w = 600, h = 760;
  const [c, g] = canvas(w, h);
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = g.fillStyle = INK;
  const r = random(which * 31);
  if (which === 1) {
    // the local fir, botanically correct
    const x = w / 2, base = 560;
    g.lineWidth = 1.3;
    for (let i = 0; i < 1500; i++) {
      const t = r();
      const y = base - 60 - t * 400;
      const l = (150 * (1 - t) ** 0.85 + 10) * (0.8 + 0.25 * r());
      const q = r() > 0.5 ? 1 : -1;
      g.strokeStyle = `rgba(23,57,47,${0.35 + 0.6 * r()})`;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + q * l * (0.35 + 0.65 * r()), y - l * (0.05 + 0.3 * r()));
      g.stroke();
    }
    g.strokeStyle = "#55524c";
    for (let y = base; y > base - 470; y -= 9) {
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x - 5, y);
      g.lineTo(x + 5, y - 6);
      g.stroke();
    }
    g.fillStyle = "#7d4a29";
    g.beginPath();
    g.ellipse(x, base + 6, 70, 16, 0, 0, 7);
    g.fill();
    g.fillStyle = INK;
    g.font = `italic 34px ${TEXT}`;
    g.fillText("Abies scopula, the bottle-brush fir", x, 660);
    g.font = `24px ${TEXT}`;
    g.fillText("hardy, evergreen, on a small wooden base", x, 700);
  } else {
    g.strokeStyle = "#31536e";
    flake(g, w / 2, 210, 112, 9);
    flake(g, 170, 430, 62, 5);
    flake(g, 430, 440, 74, 6);
    g.save();
    g.translate(w / 2, 520);
    g.rotate(0.3);
    g.fillStyle = "#dfe8ee";
    g.strokeStyle = "#31536e";
    g.lineWidth = 3;
    g.fillRect(-26, -18, 52, 34);
    g.strokeRect(-26, -18, 52, 34);
    g.restore();
    g.fillStyle = INK;
    g.font = `italic 34px ${TEXT}`;
    g.fillText("Snow of the region", w / 2, 660);
    g.font = `24px ${TEXT}`;
    g.fillText("top: as remembered. below: as found", w / 2, 700);
  }
  g.strokeStyle = INK;
  g.lineWidth = 2;
  g.strokeRect(26, 26, w - 52, h - 52);
  age(g, w, h, 1.3, which * 11);
  return c;
}

function plan() {
  const w = 700, h = 944;
  const [c, g] = canvas(w, h);
  g.fillStyle = "#e9e0c8";
  g.fillRect(0, 0, w, h);
  g.fillStyle = RED;
  g.fillRect(0, 0, w, 130);
  g.fillStyle = "#f3ead2";
  g.font = `56px ${DISPLAY}`;
  g.fillText("In case of shaking", w / 2, 84);
  // small plan of the suite
  g.strokeStyle = g.fillStyle = INK;
  g.lineWidth = 7;
  g.strokeRect(150, 250, 400, 360);
  g.clearRect(296, 244, 108, 14);
  g.fillStyle = "#e9e0c8";
  g.fillRect(296, 244, 108, 14);
  g.lineWidth = 4;
  g.strokeRect(210, 172, 280, 76);
  g.lineWidth = 3;
  g.strokeRect(156, 380, 120, 110);
  g.strokeRect(500, 330, 44, 100);
  g.beginPath();
  g.arc(350, 440, 6, 0, 7);
  g.fillStyle = RED;
  g.fill();
  g.font = `italic 26px ${TEXT}`;
  g.fillText("you are here", 372, 480);
  g.fillStyle = INK;
  g.font = `24px ${TEXT}`;
  g.fillText("balcony", 350, 220);
  g.fillText("bed", 216, 442);
  g.save();
  g.translate(530, 380);
  g.rotate(-Math.PI / 2);
  g.fillText("desk", 0, 0);
  g.restore();
  g.fillStyle = RED;
  g.beginPath();
  g.arc(425, 262, 10, 0, 7);
  g.fill();
  g.fillStyle = INK;
  g.textAlign = "left";
  g.font = `31px ${TEXT}`;
  let y = 686;
  for (const [i, line] of ["Put down your glass.", "Hold on to something that is screwed to the floor.", "Wait for the snow to settle.", "Wish everybody a happy new year."].entries()) {
    g.fillText(`${i + 1}.`, 80, y);
    y = wrap(g, line, 122, y, w - 200, 38) + 12;
  }
  age(g, w, h, 1, 21);
  return c;
}

function hanger() {
  const w = 256, h = 670;
  const [c, g] = canvas(w, h);
  g.fillStyle = RED;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#1b0c0e";
  g.beginPath();
  g.arc(w / 2, 100, 58, 0, 7);
  g.fill();
  g.fillStyle = "#f0dfb4";
  g.strokeStyle = "#f0dfb4";
  g.lineWidth = 4;
  g.strokeRect(16, 16, w - 32, h - 32);
  g.font = `48px ${DISPLAY}`;
  ["Please", "do not"].forEach((t, i) => g.fillText(t, w / 2, 262 + i * 58));
  g.font = `72px ${DISPLAY}`;
  g.fillText("shake", w / 2, 402);
  flake(g, w / 2, 530, 56, 6);
  return c;
}

function boardSign() {
  const w = 1200, h = 154;
  const [c, g] = canvas(w, h);
  g.fillStyle = "#1d120b";
  g.fillRect(0, 0, w, h);
  g.strokeStyle = GOLD;
  g.lineWidth = 4;
  g.strokeRect(12, 12, w - 24, h - 24);
  g.fillStyle = "#dcb878";
  g.font = `66px ${DISPLAY}`;
  g.fillText("A light means the night is free", w / 2, 99);
  return c;
}

/** Engraved brass, one word and an aside. */
function engraved(word: string, aside: string) {
  const w = 1024, h = 430;
  const [c, g] = canvas(w, h);
  const m = g.createLinearGradient(0, 0, w, h);
  m.addColorStop(0, "#c89d55");
  m.addColorStop(0.5, "#e2be7c");
  m.addColorStop(1, "#b98c46");
  g.fillStyle = m;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#2a1a0c";
  g.font = `190px ${DISPLAY}`;
  spaced(g, word, w / 2, 212, 10);
  g.font = `italic 92px ${TEXT}`;
  g.fillText(aside, w / 2, 352);
  return c;
}

function clockFace() {
  const s = 1024;
  const [c, g] = canvas(s, s);
  g.fillStyle = "#efe6d0";
  g.fillRect(0, 0, s, s);
  g.translate(s / 2, s / 2);
  g.strokeStyle = g.fillStyle = "#1c1712";
  g.lineWidth = 5;
  for (const r of [470, 436]) {
    g.beginPath();
    g.arc(0, 0, r, 0, 7);
    g.stroke();
  }
  for (let i = 0; i < 60; i++) {
    g.save();
    g.rotate((i / 60) * Math.PI * 2);
    g.fillRect(i % 5 ? -2 : -7, -468, i % 5 ? 4 : 14, 32);
    g.restore();
  }
  g.font = `112px ${DISPLAY}`;
  g.textBaseline = "middle";
  ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
    g.save();
    g.rotate((i / 12) * Math.PI * 2);
    g.translate(0, -354);
    if (i > 3 && i < 9) g.rotate(Math.PI);
    if (i === 0) g.fillStyle = RED;
    g.fillText(n, 0, 6);
    g.restore();
  });
  g.font = `44px ${DISPLAY}`;
  g.fillText("MITZIHORN", 0, -166);
  g.font = `italic 34px ${TEXT}`;
  g.fillText("usually right", 0, 176);
  g.setTransform(1, 0, 0, 1, 0, 0);
  age(g, s, s, 0.7, 2);
  return c;
}

function bottleLabel() {
  const w = 768, h = 660;
  const [c, g] = canvas(w, h);
  g.fillStyle = "#efe5cb";
  g.fillRect(0, 0, w, h);
  g.strokeStyle = GOLD;
  g.lineWidth = 10;
  g.strokeRect(26, 26, w - 52, h - 52);
  g.fillStyle = g.strokeStyle = GREEN;
  drawCat(g, w / 2, 250, 190);
  g.fillStyle = INK;
  g.font = `112px ${DISPLAY}`;
  g.fillText("Mitzi", w / 2, 392);
  g.font = `italic 56px ${TEXT}`;
  g.fillText("Brut, very", w / 2, 466);
  g.font = `38px ${TEXT}`;
  g.fillText("open at midnight, whenever that is", w / 2, 552);
  return c;
}

function sticker(which: 0 | 1) {
  const w = 760, h = 220;
  const [c, g] = canvas(w, h);
  g.fillStyle = which ? "#b9862f" : "#dfcfa4";
  g.fillRect(0, 0, w, h);
  g.strokeStyle = g.fillStyle = which ? "#23170c" : RED;
  g.lineWidth = 8;
  g.strokeRect(14, 14, w - 28, h - 28);
  g.font = `${which ? 88 : 96}px ${DISPLAY}`;
  g.fillText(which ? "Shaken before" : "This side up", w / 2, 128);
  g.font = `italic 44px ${TEXT}`;
  g.fillText(which ? "no complaints" : "in general", w / 2, 184);
  age(g, w, h, 2, which + 4);
  return c;
}

function card() {
  const w = 620, h = 874;
  const [c, g] = canvas(w, h);
  g.fillStyle = "#f0e7d2";
  g.fillRect(0, 0, w, h);
  g.fillStyle = g.strokeStyle = GREEN;
  drawCat(g, w / 2, 250, 170);
  g.fillStyle = INK;
  g.font = `58px ${HAND}`;
  let y = 372;
  for (const line of ["Good evening.", "Your mountain has been", "quiet all day.", "Please keep it that way.", "", "Happy new year,", "should it come."]) {
    g.fillText(line, w / 2, y);
    y += 62;
  }
  return c;
}

function recordLabel() {
  const s = 512;
  const [c, g] = canvas(s, s);
  g.fillStyle = RED;
  g.fillRect(0, 0, s, s);
  g.translate(s / 2, s / 2);
  g.fillStyle = g.strokeStyle = "#e8c987";
  g.lineWidth = 5;
  g.beginPath();
  g.arc(0, 0, 226, 0, 7);
  g.stroke();
  g.font = `62px ${DISPLAY}`;
  g.fillText("Mitziphon", 0, -92);
  g.font = `italic 36px ${TEXT}`;
  g.fillText("Snowfall Waltz", 0, 84);
  g.font = `28px ${TEXT}`;
  g.fillText("for music box", 0, 126);
  return c;
}

export interface LedgerEntry {
  name: string;
  dates: string;
  note: string;
}

/** The outer edge of either page lies in the bend of the paper, where the block beneath covers it. */
const LEDGER_EDGE = 124;

/** The open guest book on the desk. */
export function drawLedger(g: Ctx, entries: readonly LedgerEntry[]) {
  const { width: w, height: h } = g.canvas;
  // where names and nights begin on the left and on the right page
  const pages = [
    { name: LEDGER_EDGE, nights: w / 2 - 280 },
    { name: w / 2 + 70, nights: w - LEDGER_EDGE - 235 },
  ];
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = "#efe5cb";
  g.fillRect(0, 0, w, h);
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillStyle = g.strokeStyle = "rgba(40,60,90,0.35)";
  for (let y = 250; y < h - 60; y += 62) {
    g.fillRect(70, y, w / 2 - 130, 2);
    g.fillRect(w / 2 + 60, y, w / 2 - 130, 2);
  }
  g.fillStyle = "rgba(122,27,43,0.5)";
  for (const page of pages) g.fillRect(page.nights - 14, 150, 2, h - 220);
  g.fillStyle = INK;
  g.font = `70px ${DISPLAY}`;
  g.fillText("Guest Book", pages[0].name - 4, 124);
  g.font = `italic 38px ${TEXT}`;
  g.fillText("Kindly sign for your nights", pages[1].name - 4, 118);
  g.font = `26px ${TEXT}`;
  for (const page of pages) {
    g.fillText("Name", page.name - 4, 184);
    g.fillText("Nights", page.nights, 184);
  }
  entries.slice(-20).forEach((e, i) => {
    const page = pages[i < 10 ? 0 : 1];
    const y = 240 + (i % 10) * 62;
    g.fillStyle = "#1d2d55";
    g.font = `50px ${HAND}`;
    g.fillText(e.name, page.name, y, page.nights - page.name - 26);
    g.font = `${e.note ? 32 : 36}px ${HAND}`;
    g.fillText(e.dates, page.nights, e.note ? y - 16 : y, 235);
    if (e.note) {
      g.fillStyle = "rgba(122,27,43,0.85)";
      g.font = `21px ${DISPLAY}`;
      g.fillText(e.note, page.nights, y + 6);
    }
  });
  if (!entries.length) {
    g.fillStyle = "#1d2d55";
    g.font = `52px ${HAND}`;
    g.fillText("Your name here, perhaps", pages[0].name, 240);
  }
  const fold = g.createLinearGradient(w / 2 - 90, 0, w / 2 + 90, 0);
  fold.addColorStop(0, "rgba(60,35,10,0)");
  fold.addColorStop(0.5, "rgba(60,35,10,0.42)");
  fold.addColorStop(1, "rgba(60,35,10,0)");
  g.fillStyle = fold;
  g.fillRect(w / 2 - 90, 0, 180, h);
}

export class Artwork {
  private textures = new Map<string, THREE.CanvasTexture>();
  readonly ledger: Ctx;

  constructor(private anisotropy: number) {
    const [c, g] = canvas(1448, 1000);
    this.ledger = g;
    drawLedger(g, []);
    this.add("canvas_ledger", c);
  }

  private add(name: string, c: HTMLCanvasElement) {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.anisotropy = this.anisotropy;
    this.textures.set(name, t);
    return t;
  }

  /** The picture for a material name, or null if that material is not a picture. */
  get = (name: string): THREE.Texture | null => {
    if (!name.startsWith("canvas_")) return null;
    const have = this.textures.get(name);
    if (have) return have;
    const draw: Record<string, () => HTMLCanvasElement> = {
      canvas_poster: poster,
      canvas_founder: founder,
      canvas_rules: rules,
      canvas_print1: () => print(1),
      canvas_print2: () => print(2),
      canvas_plan: plan,
      canvas_hanger: hanger,
      canvas_board_sign: boardSign,
      canvas_button: () => engraved("MIDNIGHT", "In case of delay, press."),
      canvas_switch: () => engraved("LAMPS", "Off improves the view."),
      canvas_clock: clockFace,
      canvas_bottle: bottleLabel,
      canvas_sticker0: () => sticker(0),
      canvas_sticker1: () => sticker(1),
      canvas_card: card,
      canvas_label: recordLabel,
    };
    if (!draw[name]) throw new Error(`Nothing drawn for "${name}"`);
    return this.add(name, draw[name]());
  };

  setLedger(entries: readonly LedgerEntry[]) {
    drawLedger(this.ledger, entries);
    this.textures.get("canvas_ledger")!.needsUpdate = true;
  }

  dispose() {
    for (const t of this.textures.values()) t.dispose();
  }
}
