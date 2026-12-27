/** Draws everything that is printed, painted or written in the room onto one large sheet. */
import layout from "../../art/prints.json";
import { texture, type Texture } from "./gl";
import { chance } from "./space";

type Region = keyof typeof layout.regions;
type Pen = CanvasRenderingContext2D;
/** What the visitor has written into the guest register. */
export type Entry = { name: string; remark: string; struck: boolean };

export const SIGN = '"Grenze Gotisch"', TEXT = '"Vollkorn"', HAND = '"La Belle Aurore"';
const INK = "#22304f", CREAM = "#f3e8d2", OCHRE = "#d79a3c", GOLD = "#e8b65c", FIR = "#2f5148", SKY = "#7f9cc4", BROWN = "#5a3a28";
const TAU = Math.PI * 2;

function text(pen: Pen, words: string, x: number, y: number, font: string, color: string, options: { align?: CanvasTextAlign; spacing?: number; width?: number } = {}) {
  pen.font = font;
  pen.fillStyle = color;
  pen.textAlign = options.align ?? "center";
  pen.textBaseline = "alphabetic";
  pen.letterSpacing = `${options.spacing ?? 0}px`;
  pen.fillText(words, x + (options.align ? 0 : (options.spacing ?? 0) / 2), y, options.width);
  pen.letterSpacing = "0px";
}

/** Writes lines of running text and returns where the next line would go. */
function paragraph(pen: Pen, words: string, x: number, y: number, width: number, height: number, font: string, color: string) {
  pen.font = font;
  pen.fillStyle = color;
  pen.textAlign = "left";
  let line = "";
  for (const word of words.split(" ")) {
    if (line && pen.measureText(`${line} ${word}`).width > width) {
      pen.fillText(line, x, y);
      y += height;
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  pen.fillText(line, x, y);
  return y + height;
}

function frame(pen: Pen, x: number, y: number, w: number, h: number, color: string, width = 2) {
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.strokeRect(x, y, w, h);
}

function petal(pen: Pen, x: number, y: number, angle: number, length: number, width: number, color: string) {
  pen.save();
  pen.translate(x, y);
  pen.rotate(angle);
  pen.beginPath();
  pen.moveTo(0, 0);
  pen.bezierCurveTo(width, -length * 0.3, width * 0.8, -length * 0.8, 0, -length);
  pen.bezierCurveTo(-width * 0.8, -length * 0.8, -width, -length * 0.3, 0, 0);
  pen.fillStyle = color;
  pen.fill();
  pen.restore();
}

function flower(pen: Pen, x: number, y: number, size: number, color: string, light: string) {
  for (let k = 0; k < 8; k++) petal(pen, x, y, (k / 8) * TAU, size, size * 0.36, k % 2 ? color : light);
  for (let k = 0; k < 8; k++) petal(pen, x, y, ((k + 0.5) / 8) * TAU, size * 0.6, size * 0.16, light);
  pen.fillStyle = GOLD;
  pen.beginPath();
  pen.arc(x, y, size * 0.22, 0, TAU);
  pen.fill();
  pen.fillStyle = BROWN;
  for (let k = 0; k < 7; k++) pen.fillRect(x + Math.cos(k * 2.4) * size * 0.12 - 1, y + Math.sin(k * 2.4) * size * 0.12 - 1, 2.2, 2.2);
}

function heart(pen: Pen, x: number, y: number, size: number, color: string) {
  pen.beginPath();
  for (let k = 0; k <= 40; k++) {
    const t = (k / 40) * TAU;
    pen.lineTo(x + (16 * Math.sin(t) ** 3 * size) / 16, y - ((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * size) / 16);
  }
  pen.fillStyle = color;
  pen.fill();
}

function star(pen: Pen, x: number, y: number, size: number, color: string, points = 5, inner = 0.42) {
  pen.beginPath();
  for (let k = 0; k < points * 2; k++) {
    const r = k % 2 ? size * inner : size, a = (k / points) * Math.PI - Math.PI / 2;
    pen.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  pen.closePath();
  pen.fillStyle = color;
  pen.fill();
}

/** Old paper: slightly uneven, darker towards its edges. */
function paper(pen: Pen, w: number, h: number, color = CREAM, age = 0.12) {
  pen.fillStyle = color;
  pen.fillRect(0, 0, w, h);
  for (let k = 0; k < 60; k++) {
    pen.fillStyle = `rgba(120, 84, 40, ${0.012 + chance(k) * 0.018})`;
    pen.beginPath();
    pen.ellipse(chance(k + 100) * w, chance(k + 200) * h, 6 + chance(k + 300) * w * 0.2, 4 + chance(k + 400) * h * 0.1, chance(k) * 3, 0, TAU);
    pen.fill();
  }
  const edge = pen.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.55);
  edge.addColorStop(0, "rgba(120, 80, 30, 0)");
  edge.addColorStop(1, `rgba(120, 80, 30, ${age})`);
  pen.fillStyle = edge;
  pen.fillRect(0, 0, w, h);
}

function peaks(pen: Pen, x: number, y: number, w: number, h: number, seed: number, dark: string, light: string) {
  const top = [...Array(4)].map((_, k) => ({ x: x + w * (0.12 + 0.25 * k + 0.08 * chance(seed + k)), y: y - h * (0.55 + 0.45 * chance(seed + 9 + k)) }));
  for (const p of top) {
    const half = (y - p.y) * 0.75;
    pen.fillStyle = light;
    pen.beginPath();
    pen.moveTo(p.x - half, y); pen.lineTo(p.x, p.y); pen.lineTo(p.x + half, y);
    pen.fill();
    pen.fillStyle = dark;
    pen.beginPath();
    pen.moveTo(p.x, p.y); pen.lineTo(p.x + half, y); pen.lineTo(p.x + half * 0.1, y); pen.lineTo(p.x + half * 0.22, y - (y - p.y) * 0.4); pen.lineTo(p.x - half * 0.03, y - (y - p.y) * 0.55);
    pen.fill();
  }
}

const DRAW: Partial<Record<Region, (pen: Pen, w: number, h: number) => void>> = {
  moon(pen, w) {
    const c = w / 2;
    const glow = pen.createRadialGradient(c * 0.86, c * 0.84, 0, c, c, c);
    glow.addColorStop(0, "#fffbef");
    glow.addColorStop(0.7, "#f3ead2");
    glow.addColorStop(1, "#d8cdb2");
    pen.fillStyle = glow;
    pen.fillRect(0, 0, w, w);
    pen.save();
    pen.beginPath();
    pen.arc(c, c, c * 0.99, 0, TAU);
    pen.clip();
    for (const [x, y, r, s] of [[-0.30, -0.34, 0.26, 1], [-0.08, -0.42, 0.20, 2], [0.24, -0.24, 0.24, 3], [0.38, 0.02, 0.16, 4], [-0.46, 0.02, 0.22, 5], [-0.22, 0.10, 0.18, 6], [0.10, 0.02, 0.13, 7]]) {
      pen.fillStyle = "rgba(150, 152, 160, 0.17)";
      for (let k = 0; k < 9; k++) {
        const a = chance(s * 31 + k) * TAU, d = chance(s * 17 + k) * r * 0.55;
        pen.beginPath();
        pen.ellipse(c + (x + Math.cos(a) * d) * c, c + (y + Math.sin(a) * d) * c, r * c * (0.45 + 0.4 * chance(s + k * 7)), r * c * (0.35 + 0.35 * chance(s + k * 5)), a, 0, TAU);
        pen.fill();
      }
    }
    for (let k = 0; k < 70; k++) {
      const a = chance(k * 3 + 1) * TAU, d = Math.sqrt(chance(k * 5 + 2)) * 0.95 * c, r = (0.008 + 0.045 * chance(k * 7 + 3) ** 3) * c;
      const x = c + Math.cos(a) * d, y = c + Math.sin(a) * d;
      pen.fillStyle = "rgba(255, 253, 244, 0.65)";
      pen.beginPath(); pen.arc(x, y, r * 1.18, 0, TAU); pen.fill();
      pen.fillStyle = "rgba(168, 160, 142, 0.55)";
      pen.beginPath(); pen.arc(x - r * 0.12, y - r * 0.12, r, 0, TAU); pen.fill();
      pen.fillStyle = "rgba(240, 232, 212, 0.75)";
      pen.beginPath(); pen.arc(x + r * 0.18, y + r * 0.18, r * 0.78, 0, TAU); pen.fill();
    }
    pen.restore();
    const numerals = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
    pen.save();
    pen.translate(c, c);
    for (let k = 0; k < 60; k++) {
      pen.save();
      pen.rotate((k / 60) * TAU);
      pen.fillStyle = INK;
      if (k % 5) pen.fillRect(-1, -c * 0.955, 2, c * 0.022);
      else {
        star(pen, 0, -c * 0.945, c * 0.020, INK, 4, 0.35);
        text(pen, numerals[k / 5], 0, -c * 0.775, `600 ${c * 0.165}px ${SIGN}`, INK);
      }
      pen.restore();
    }
    pen.restore();
  },

  face(pen, w, h) {
    pen.fillStyle = "#eac39c";
    pen.fillRect(0, 0, w, h);
    const [cx, cy] = [w / 2, h / 2];
    for (const s of [-1, 1]) {
      const x = cx + s * w * 0.285, y = cy + h * 0.115;
      const blush = pen.createRadialGradient(x, y, 0, x, y, w * 0.115);
      blush.addColorStop(0, "rgba(217, 78, 62, 0.72)");
      blush.addColorStop(0.6, "rgba(217, 78, 62, 0.45)");
      blush.addColorStop(1, "rgba(217, 78, 62, 0)");
      pen.fillStyle = blush;
      pen.fillRect(x - w * 0.12, y - w * 0.12, w * 0.24, w * 0.24);
      pen.strokeStyle = "#3a2116";
      pen.lineCap = "round";
      pen.lineWidth = 9;
      pen.beginPath();
      pen.arc(cx + s * w * 0.19, cy + h * 0.045, w * 0.105, -Math.PI * 0.5 - 0.62, -Math.PI * 0.5 + 0.62);
      pen.stroke();
      pen.lineWidth = 6;
      pen.beginPath();
      pen.arc(cx + s * w * 0.19, cy - h * 0.045, w * 0.042, 0.35, Math.PI - 0.35);
      pen.stroke();
      pen.lineWidth = 4;
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + s * (0.72 + k * 0.36), r = w * 0.058;
        pen.beginPath();
        pen.moveTo(cx + s * w * 0.19 + Math.cos(a) * r, cy - h * 0.028 + Math.sin(a) * r);
        pen.lineTo(cx + s * w * 0.19 + Math.cos(a) * (r + 13), cy - h * 0.028 + Math.sin(a) * (r + 13));
        pen.stroke();
      }
      pen.fillStyle = "rgba(150, 82, 48, 0.55)";
      for (let k = 0; k < 4; k++) {
        pen.beginPath();
        pen.arc(cx + s * w * (0.16 + 0.05 * chance(k + (s > 0 ? 9 : 2))), cy + h * (0.06 + 0.05 * chance(k * 3 + (s > 0 ? 5 : 1))), 3, 0, TAU);
        pen.fill();
      }
    }
    pen.strokeStyle = "#a8261c";
    pen.lineWidth = 9;
    pen.beginPath();
    pen.arc(cx, cy + h * 0.085, w * 0.115, Math.PI * 0.5 - 0.78, Math.PI * 0.5 + 0.78);
    pen.stroke();
    pen.fillStyle = "#c0332a";
    pen.beginPath();
    pen.ellipse(cx, cy + h * 0.203, w * 0.034, h * 0.018, 0, 0, TAU);
    pen.fill();
  },

  wardrobe: (pen, w, h) => folkArt(pen, w, h, 1),
  wardrobe2: (pen, w, h) => folkArt(pen, w, h, -1),

  register: (pen, w, h) => register(pen, w, h, null),

  letter(pen, w, h) {
    paper(pen, w, h, "#f8f1e2", 0.10);
    peaks(pen, w * 0.28, 60, w * 0.44, 38, 5, SKY, "#dfe6f2");
    text(pen, "The Paperweight Suite", w / 2, 86, `600 27px ${SIGN}`, FIR);
    let y = 124;
    const say = (words: string) => (y = paragraph(pen, words, 24, y, w - 46, 23.5, `21px ${HAND}`, "#2c3c68") + 5);
    say("Dear guest,");
    say("you will have noticed the view. Please do not worry about the furniture outside. It is quite ordinary furniture, only further up.");
    say("The globe on the table is in your care tonight. Be gentle: somebody is always at home.");
    say("A happy New Year on all floors,");
    text(pen, "the Management", w - 26, h - 26, `27px ${HAND}`, "#2c3c68", { align: "right" });
  },

  notice(pen, w, h) {
    paper(pen, w, h, "#f6edd9", 0.14);
    frame(pen, 12, 12, w - 24, h - 24, FIR, 3);
    frame(pen, 18, 18, w - 36, h - 36, FIR, 1);
    text(pen, "In Case of", w / 2, 62, `500 30px ${SIGN}`, FIR);
    text(pen, "SHAKING", w / 2, 108, `900 50px ${TEXT}`, "#a8332a", { spacing: 3 });
    let y = 142;
    ["Keep calm. It happens every New Year’s Eve.", "Hold on to something that is holding on to something.", "Do not wave back until the snow has settled.", "Loose guests find their own way home.", "Breakfast is served at eight, on the floor if necessary."].forEach((rule, k) => {
      text(pen, `${k + 1}`, 34, y + 6, `700 30px ${SIGN}`, OCHRE, { align: "left" });
      y = paragraph(pen, rule, 62, y, w - 92, 23, `500 19px ${TEXT}`, INK) + 9;
    });
    // a small globe being shaken
    pen.strokeStyle = INK;
    pen.lineWidth = 2;
    for (const [dx, a] of [[-9, 0.22], [9, 0.10], [0, 1]]) {
      pen.globalAlpha = a;
      pen.beginPath(); pen.arc(w / 2 + dx, h - 43, 15, Math.PI * 0.86, Math.PI * 2.14); pen.stroke();
      pen.strokeRect(w / 2 + dx - 14.5, h - 36, 29, 7);
    }
    pen.globalAlpha = 1;
  },

  calendar(pen, w, h) {
    paper(pen, w, h, "#fbf6ea", 0.08);
    pen.fillStyle = "#a8433a";
    pen.fillRect(0, 0, w, 62);
    text(pen, "December", w / 2, 45, `600 42px ${SIGN}`, "#fbf2df");
    text(pen, "31", w / 2, 208, `700 196px ${SIGN}`, INK);
    text(pen, "New Year’s Eve", w / 2, 262, `600 30px ${SIGN}`, "#a8433a");
    text(pen, "moon: full, as always", w / 2, 292, `italic 500 17px ${TEXT}`, BROWN);
  },

  hanger(pen, w, h) {
    pen.fillStyle = "#f3e8d2";
    pen.fillRect(0, 0, w, h);
    pen.fillStyle = FIR;
    pen.fillRect(12, 116, w - 24, h - 130);
    frame(pen, 20, 124, w - 40, h - 146, GOLD, 2);
    text(pen, "Please", w / 2, 184, `500 46px ${SIGN}`, CREAM);
    text(pen, "do not", w / 2, 240, `500 52px ${SIGN}`, CREAM);
    text(pen, "disturb", w / 2, 304, `700 58px ${SIGN}`, GOLD);
    for (let k = 0; k < 26; k++) star(pen, 34 + chance(k + 5) * (w - 68), 330 + chance(k + 77) * 60, 2 + chance(k) * 4, "#eef3ff", 6, 0.3);
    text(pen, "the snow", w / 2, 424, `600 42px ${SIGN}`, "#eef3ff");
    text(pen, "(more than once a year)", w / 2, 460, `italic 500 15.5px ${TEXT}`, "#cddbd2");
  },

  plaque(pen, w, h) {
    const metal = pen.createLinearGradient(0, 0, 0, h);
    metal.addColorStop(0, "#3a5c51");
    metal.addColorStop(1, "#28463d");
    pen.fillStyle = metal;
    pen.fillRect(0, 0, w, h);
    frame(pen, 7, 7, w - 14, h - 14, GOLD, 3);
    text(pen, "The Paperweight Suite", w / 2, 70, `600 64px ${SIGN}`, "#f4dfae", { spacing: 1 });
    text(pen, "SCALE  1 : 45", w / 2, 106, `600 22px ${TEXT}`, "#e3c88f", { spacing: 6 });
  },

  switch(pen, w, h) {
    const sky = pen.createLinearGradient(0, 0, 0, h);
    for (const [at, color] of [[0, "#f6cf7a"], [0.40, "#eda488"], [0.56, "#7c6a9c"], [0.75, "#27356a"], [1, "#141d42"]] as const) sky.addColorStop(at, color);
    pen.fillStyle = sky;
    pen.fillRect(0, 0, w, h);
    pen.fillStyle = "#fff3cd";
    for (let k = 0; k < 16; k++) {
      pen.save();
      pen.translate(w / 2, 58);
      pen.rotate((k / 16) * TAU);
      pen.beginPath(); pen.moveTo(-4.5, -31); pen.lineTo(4.5, -31); pen.lineTo(0, k % 2 ? -42 : -50); pen.fill();
      pen.restore();
    }
    pen.beginPath(); pen.arc(w / 2, 58, 27, 0, TAU); pen.fill();
    for (let k = 0; k < 18; k++) star(pen, 14 + chance(k + 3) * (w - 28), h * 0.62 + chance(k + 30) * h * 0.34, 2 + 3.4 * chance(k + 60), "#fdf3d0", 5);
    pen.fillStyle = "#fff6dc";
    pen.beginPath();
    pen.arc(w / 2, h - 56, 27, 0, TAU);
    pen.arc(w / 2 + 13, h - 62, 24, 0, TAU, true);
    pen.fill("evenodd");
    text(pen, "day", w / 2, 118, `600 27px ${SIGN}`, "#54324a");
    text(pen, "night", w / 2, h - 98, `600 27px ${SIGN}`, "#e8e4ff");
  },

  keytag(pen, w, h) {
    pen.fillStyle = "#d9a94e";
    pen.fillRect(0, 0, w, h);
    pen.save();
    pen.translate(w / 2, h / 2);
    pen.rotate(Math.PI / 2);
    text(pen, "The Paperweight Suite", 0, -14, `600 29px ${SIGN}`, "#4a2f12");
    text(pen, "If found, return to", 0, 16, `italic 500 17px ${TEXT}`, "#4a2f12");
    text(pen, "any reception, however small", 0, 38, `italic 500 17px ${TEXT}`, "#4a2f12");
    pen.restore();
  },

  champagne(pen, w, h) {
    paper(pen, w, h, "#f7efdc", 0.10);
    frame(pen, 8, 8, w - 16, h - 16, GOLD, 4);
    peaks(pen, w * 0.2, 74, w * 0.6, 48, 21, "#7f9cc4", "#dfe6f2");
    text(pen, "Lawine", w / 2, 132, `700 62px ${SIGN}`, INK);
    text(pen, "GRANDE CUVÉE · BRUT", w / 2, 162, `600 17px ${TEXT}`, "#a8433a", { spacing: 2 });
    text(pen, "do not shake", w / 2, 192, `italic 500 18px ${TEXT}`, BROWN);
  },

  record(pen, w) {
    pen.fillStyle = "#a8433a";
    pen.fillRect(0, 0, w, w);
    pen.strokeStyle = GOLD;
    pen.lineWidth = 2;
    pen.beginPath(); pen.arc(w / 2, w / 2, w * 0.44, 0, TAU); pen.stroke();
    text(pen, "Schneegestöber", w / 2, 52, `600 22px ${SIGN}`, "#f8e6bd");
    text(pen, "WALTZ", w / 2, 68, `600 11px ${TEXT}`, "#f8e6bd", { spacing: 3 });
    text(pen, "for music box & storm", w / 2, 118, `italic 500 12px ${TEXT}`, "#f8e6bd");
    pen.fillStyle = "#1a1a1a";
    pen.beginPath(); pen.arc(w / 2, w / 2, 5, 0, TAU); pen.fill();
  },

  book1: (pen, w, h) => cover(pen, w, h, "#7c2f2a", "Gulliver’s", "Travels", "Jonathan Swift", (x, y) => {
    pen.fillStyle = GOLD;
    pen.fillRect(x - 5, y - 56, 10, 66);
    pen.beginPath(); pen.arc(x, y - 66, 11, 0, TAU); pen.fill();
    for (let k = -3; k <= 3; k++) if (k) { pen.fillRect(x + k * 19 - 1.5, y - 1, 3, 11); pen.beginPath(); pen.arc(x + k * 19, y - 4, 3, 0, TAU); pen.fill(); }
  }),
  book2: (pen, w, h) => cover(pen, w, h, "#2e5c4e", "The Snow", "Queen", "H. C. Andersen", (x, y) => {
    pen.strokeStyle = GOLD;
    pen.lineWidth = 3;
    for (let k = 0; k < 6; k++) {
      pen.save(); pen.translate(x, y - 28); pen.rotate((k / 6) * TAU);
      pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(0, -42); pen.moveTo(0, -26); pen.lineTo(-11, -37); pen.moveTo(0, -26); pen.lineTo(11, -37); pen.stroke();
      pen.restore();
    }
  }),
  book3: (pen, w, h) => cover(pen, w, h, "#24406b", "Micro-", "mégas", "Voltaire", (x, y) => {
    pen.fillStyle = GOLD;
    pen.beginPath(); pen.arc(x, y - 26, 24, 0, TAU); pen.fill();
    pen.strokeStyle = GOLD;
    pen.lineWidth = 3;
    pen.beginPath(); pen.ellipse(x, y - 26, 48, 12, -0.35, 0, TAU); pen.stroke();
    star(pen, x + 46, y - 66, 7, GOLD, 4, 0.3);
  }),

  stickers(pen, w, h) {
    pen.fillStyle = "#a8703f";
    pen.fillRect(0, 0, w, h);
    const stick = (x: number, y: number, turn: number, draw: () => void) => { pen.save(); pen.translate(x, y); pen.rotate(turn); draw(); pen.restore(); };
    stick(112, 104, -0.12, () => {
      pen.fillStyle = CREAM; pen.beginPath(); pen.ellipse(0, 0, 96, 70, 0, 0, TAU); pen.fill();
      pen.fillStyle = "#33507d"; pen.beginPath(); pen.ellipse(0, 0, 89, 63, 0, 0, TAU); pen.fill();
      peaks(pen, -54, 24, 108, 58, 3, "#8ea9cf", "#eef3ff");
      text(pen, "Grand Hotel", 0, 46, `600 25px ${SIGN}`, GOLD);
    });
    stick(292, 86, 0.08, () => {
      pen.fillStyle = "#f0d9a0"; pen.fillRect(-78, -58, 156, 116);
      frame(pen, -71, -51, 142, 102, "#a8433a", 3);
      text(pen, "Lilliput", 0, -8, `700 40px ${SIGN}`, "#a8433a");
      text(pen, "PALACE", 0, 18, `700 20px ${TEXT}`, INK, { spacing: 5 });
      text(pen, "mind your step", 0, 40, `italic 500 15px ${TEXT}`, INK);
    });
    stick(432, 128, -0.06, () => {
      pen.fillStyle = CREAM; pen.beginPath(); pen.arc(0, 0, 66, 0, TAU); pen.fill();
      pen.fillStyle = FIR; pen.beginPath(); pen.arc(0, 0, 60, 0, TAU); pen.fill();
      star(pen, 0, -22, 17, GOLD);
      text(pen, "Brobdingnag", 0, 18, `600 23px ${SIGN}`, CREAM);
      text(pen, "INN", 0, 38, `700 16px ${TEXT}`, GOLD, { spacing: 4 });
    });
    stick(238, 204, 0.03, () => {
      pen.fillStyle = "#c9827c"; pen.beginPath(); pen.roundRect(-104, -28, 208, 56, 28); pen.fill();
      text(pen, "Night Train", 0, 10, `600 34px ${SIGN}`, "#fff3dc");
    });
  },

  matchbox(pen, w, h) {
    pen.fillStyle = "#23406f";
    pen.fillRect(0, 0, w, h);
    frame(pen, 7, 7, w - 14, h - 14, GOLD, 3);
    for (let k = 0; k < 5; k++) star(pen, 40 + k * 36, 44 - Math.sin((k / 4) * Math.PI) * 12, 9, GOLD);
    text(pen, "Sternhölzer", w / 2, 92, `600 40px ${SIGN}`, CREAM);
    text(pen, "45 MATCHES", w / 2, 118, `600 14px ${TEXT}`, GOLD, { spacing: 3 });
  },

  photo(pen, w, h) {
    // somebody waving, photographed from very far below
    const sky = pen.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#5b4a3c");
    sky.addColorStop(1, "#d9c4a0");
    pen.fillStyle = sky;
    pen.fillRect(0, 0, w, h);
    pen.fillStyle = "#e9dcc0";
    pen.beginPath(); pen.moveTo(0, h * 0.86); pen.quadraticCurveTo(w * 0.4, h * 0.76, w, h * 0.88); pen.lineTo(w, h); pen.lineTo(0, h); pen.fill();
    pen.fillStyle = "#6d4a37";
    pen.beginPath(); pen.moveTo(w * 0.28, h * 0.9); pen.quadraticCurveTo(w * 0.32, h * 0.45, w * 0.5, h * 0.43); pen.quadraticCurveTo(w * 0.68, h * 0.45, w * 0.72, h * 0.9); pen.fill();
    pen.lineWidth = 22; pen.strokeStyle = "#6d4a37"; pen.lineCap = "round";
    pen.beginPath(); pen.moveTo(w * 0.64, h * 0.52); pen.lineTo(w * 0.80, h * 0.40); pen.lineTo(w * 0.80, h * 0.24); pen.stroke();
    pen.fillStyle = "#f3e8cf"; pen.beginPath(); pen.ellipse(w * 0.80, h * 0.20, 17, 22, 0.1, 0, TAU); pen.fill();
    pen.fillStyle = "#ecd2ab"; pen.beginPath(); pen.arc(w * 0.5, h * 0.33, w * 0.135, 0, TAU); pen.fill();
    pen.fillStyle = "#3b2a20"; pen.beginPath(); pen.arc(w * 0.5, h * 0.315, w * 0.14, Math.PI, TAU); pen.fill();
    pen.fillStyle = "#2b1d15";
    for (const s of [-1, 1]) { pen.beginPath(); pen.ellipse(w * 0.5 + s * 14, h * 0.345, 3.6, 5, 0, 0, TAU); pen.fill(); }
    pen.strokeStyle = "#8a3f33"; pen.lineWidth = 3; pen.beginPath(); pen.arc(w * 0.5, h * 0.362, 10, 0.4, Math.PI - 0.4); pen.stroke();
    pen.fillStyle = "#c79b4a"; pen.beginPath(); pen.moveTo(w * 0.42, h * 0.235); pen.lineTo(w * 0.58, h * 0.225); pen.lineTo(w * 0.51, h * 0.08); pen.fill();
    pen.fillStyle = "rgba(255, 252, 240, 0.9)";
    for (let k = 0; k < 60; k++) { pen.beginPath(); pen.arc(chance(k) * w, chance(k + 90) * h, 1 + 2.4 * chance(k + 170), 0, TAU); pen.fill(); }
    frame(pen, 5, 5, w - 10, h - 10, "#f6efdf", 10);
    text(pen, "you, last year", w / 2, h - 22, `23px ${HAND}`, "#4b3322");
  },

  envelope(pen, w, h) {
    paper(pen, w, h, "#efe2c6", 0.12);
    text(pen, "To whoever is inside", 58, 142, `33px ${HAND}`, "#2c3c68", { align: "left" });
    text(pen, "The Paperweight Suite", 82, 180, `33px ${HAND}`, "#2c3c68", { align: "left" });
    text(pen, "on the table, by the window", 106, 218, `33px ${HAND}`, "#2c3c68", { align: "left" });
    pen.fillStyle = "#fbf4e2"; pen.fillRect(w - 98, 20, 76, 88);
    pen.fillStyle = "#3f665b"; pen.fillRect(w - 91, 27, 62, 74);
    peaks(pen, w - 90, 88, 60, 44, 8, "#7f9cc4", "#eef3ff");
    text(pen, "45", w - 60, 52, `700 20px ${SIGN}`, GOLD);
    pen.strokeStyle = "rgba(40, 40, 60, 0.6)";
    pen.lineWidth = 2;
    pen.beginPath(); pen.arc(w - 118, 72, 30, 0, TAU); pen.stroke();
    text(pen, "31 XII", w - 118, 78, `600 17px ${TEXT}`, "rgba(40, 40, 60, 0.7)");
  },

  dial(pen, w) {
    const c = w / 2;
    pen.fillStyle = "#d8d3c6";
    pen.fillRect(0, 0, w, w);
    pen.fillStyle = "#1c1d21";
    pen.beginPath(); pen.arc(c, c, c * 0.98, 0, TAU); pen.fill();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + 0.75 - (k / 12.4) * TAU, x = c + Math.cos(a) * c * 0.74, y = c + Math.sin(a) * c * 0.74;
      pen.fillStyle = "#f0e9da";
      pen.beginPath(); pen.arc(x, y, c * 0.165, 0, TAU); pen.fill();
      text(pen, `${(k + 1) % 10}`, x, y + 9, `700 27px ${TEXT}`, INK);
    }
    pen.fillStyle = CREAM;
    pen.beginPath(); pen.arc(c, c, c * 0.42, 0, TAU); pen.fill();
    text(pen, "Reception", c, c + 1, `600 24px ${SIGN}`, FIR);
    text(pen, "up  or  down", c, c + 19, `italic 500 13px ${TEXT}`, FIR);
  },
};

function cover(pen: Pen, w: number, h: number, color: string, first: string, second: string, author: string, emblem: (x: number, y: number) => void) {
  pen.fillStyle = color;
  pen.fillRect(0, 0, w, h);
  frame(pen, 12, 12, w - 24, h - 24, GOLD, 4);
  frame(pen, 20, 20, w - 40, h - 40, GOLD, 1.5);
  text(pen, first, w / 2, 78, `600 42px ${SIGN}`, GOLD);
  text(pen, second, w / 2, 120, `600 42px ${SIGN}`, GOLD);
  emblem(w / 2, 236);
  text(pen, author, w / 2, h - 36, `500 18px ${TEXT}`, GOLD);
}

/** A cupboard door as they are painted in the Alps: a vase, tulips, roses and birds. `side` mirrors the birds. */
function folkArt(pen: Pen, w: number, h: number, side: number) {
  paper(pen, w, h, "#ead9b8", 0.16);
  frame(pen, 14, 14, w - 28, h - 28, "#a8433a", 5);
  frame(pen, 24, 24, w - 48, h - 48, "#54789b", 2.5);
  const c = w / 2;
  const both = (draw: (s: number) => void) => { draw(-1); draw(1); };
  const vine = (points: number[][], color = "#3d6b4c", width = 6) => {
    pen.strokeStyle = color; pen.lineWidth = width; pen.lineCap = "round";
    pen.beginPath(); pen.moveTo(points[0][0], points[0][1]);
    pen.bezierCurveTo(points[1][0], points[1][1], points[2][0], points[2][1], points[3][0], points[3][1]);
    pen.stroke();
  };
  const leaf = (x: number, y: number, angle: number, size = 34) => { petal(pen, x, y, angle, size, size * 0.34, "#3d6b4c"); petal(pen, x, y, angle, size * 0.8, size * 0.12, "#7fa572"); };
  // stems
  vine([[c, 820], [c - 8, 600], [c + 8, 400], [c, 210]], "#3d6b4c", 8);
  both((s) => {
    vine([[c, 790], [c + s * 30, 690], [c + s * 130, 700], [c + s * 112, 590]]);
    vine([[c, 640], [c + s * 40, 560], [c + s * 120, 540], [c + s * 100, 430]]);
    vine([[c, 470], [c + s * 30, 400], [c + s * 100, 380], [c + s * 84, 280]]);
    for (const [x, y, a] of [[38, 716, 1.2], [88, 672, 0.4], [40, 566, 1.1], [92, 520, 0.3], [30, 404, 1.1], [76, 362, 0.3], [6, 330, 0.8], [6, 520, 0.8]]) leaf(c + s * x, y, s * a);
    // tulips
    for (const [x, y, size, color, light] of [[112, 588, 52, "#a8433a", "#d98b6d"], [84, 280, 44, "#54789b", "#9db7d1"]] as const) {
      for (const [a, wide] of [[-0.5, 0.34], [0.5, 0.34], [0, 0.42]]) petal(pen, c + s * x, y + 12, a, size * 1.25, size * wide, a ? color : light);
      petal(pen, c + s * x, y + 12, 0, size * 0.8, size * 0.16, GOLD);
    }
  });
  both((s) => flower(pen, c + s * 100, 425, 42, OCHRE, "#f0cf86"));
  flower(pen, c, 200, 62, "#a8433a", "#df9a83");
  flower(pen, c, 372, 40, "#54789b", "#b4c9dd");
  flower(pen, c, 548, 46, "#c9827c", "#f0c9bd");
  // vase with a heart
  pen.fillStyle = "#33507d";
  pen.beginPath();
  pen.moveTo(c - 48, 800); pen.bezierCurveTo(c - 96, 850, c - 74, 930, c - 34, 944); pen.lineTo(c + 34, 944); pen.bezierCurveTo(c + 74, 930, c + 96, 850, c + 48, 800);
  pen.fill();
  pen.fillStyle = GOLD;
  pen.fillRect(c - 56, 790, 112, 14);
  pen.fillRect(c - 44, 940, 88, 12);
  heart(pen, c, 872, 30, "#f3e8d2");
  heart(pen, c, 873, 21, "#a8433a");
  // a bird that looks at its neighbour on the other door
  const x = c + side * 96, y = 812;
  pen.fillStyle = "#54789b";
  pen.beginPath(); pen.ellipse(x, y, 34, 21, side * -0.35, 0, TAU); pen.fill();
  petal(pen, x - side * 24, y + 8, side * -2.2, 46, 12, "#33507d");
  petal(pen, x - side * 4, y - 2, side * -1.9, 36, 13, "#9db7d1");
  pen.fillStyle = "#54789b";
  pen.beginPath(); pen.arc(x + side * 27, y - 19, 14, 0, TAU); pen.fill();
  pen.fillStyle = OCHRE;
  pen.beginPath(); pen.moveTo(x + side * 39, y - 23); pen.lineTo(x + side * 54, y - 18); pen.lineTo(x + side * 38, y - 14); pen.fill();
  pen.fillStyle = "#1c1d21";
  pen.beginPath(); pen.arc(x + side * 31, y - 22, 2.6, 0, TAU); pen.fill();
  text(pen, side > 0 ? "18" : "88", c, 985, `600 34px ${SIGN}`, BROWN);
}

const GUESTS = [
  ["Mr & Mrs Lemuel G.", "stayed 3 nights, hit head"], ["Alice", "changed rooms twice"], ["The Borrower family", "one night, one biscuit"], ["K. Nutcracker", "requests harder pillow"],
  ["Miss T. Humbelina", "room rather large"], ["A. Giant", "could not find entrance"], ["The snowman", "declined fireplace"], ["Pyotr & Nadya", "danced until four"],
  ["Prof. Kepler", "asked about the moon"], ["Somebody, upstairs", "waves every evening"],
];

/** The open guest register. Its last line belongs to the visitor. */
function register(pen: Pen, w: number, h: number, entry: Entry | null) {
  paper(pen, w, h, "#f4ead6", 0.10);
  const gutter = pen.createLinearGradient(w / 2 - 110, 0, w / 2 + 110, 0);
  gutter.addColorStop(0, "rgba(90, 60, 30, 0)");
  gutter.addColorStop(0.5, "rgba(90, 60, 30, 0.34)");
  gutter.addColorStop(1, "rgba(90, 60, 30, 0)");
  pen.fillStyle = gutter;
  pen.fillRect(w / 2 - 110, 0, 220, h);
  const line = (k: number) => 106 + k * 36, width = 284;
  for (const side of [0, 1]) {
    const x = side ? w / 2 + 74 : 28; // the pages dip into the fold, so nothing is written close to it
    text(pen, side ? "Remarks & Departures" : "Guest Register", x + width / 2, 52, `600 ${side ? 29 : 34}px ${SIGN}`, INK);
    pen.strokeStyle = "rgba(176, 60, 48, 0.55)";
    pen.lineWidth = 1.5;
    pen.beginPath(); pen.moveTo(x, 66); pen.lineTo(x + width, 66); pen.stroke();
    for (let k = 0; k < 11; k++) {
      pen.strokeStyle = "rgba(60, 90, 140, 0.28)";
      pen.lineWidth = 1;
      pen.beginPath(); pen.moveTo(x, line(k) + 6); pen.lineTo(x + width, line(k) + 6); pen.stroke();
      const guest = GUESTS[k];
      if (guest) text(pen, guest[side], x + 6, line(k), `26px ${HAND}`, k % 3 ? "#2c3c68" : "#33314a", { align: "left", width: width - 10 });
    }
  }
  if (!entry) {
    text(pen, "31 Dec.", 34, line(10), `26px ${HAND}`, "#2c3c68", { align: "left" });
    return text(pen, "(you)", 122, line(10), `26px ${HAND}`, "#a8433a", { align: "left" });
  }
  [entry.name, entry.remark].forEach((words, side) => {
    const x = side ? w / 2 + 80 : 34, room = width - 12;
    pen.font = `100px ${HAND}`;
    const wanted = pen.measureText(words).width / 100, size = Math.max(15, Math.min(side ? 26 : 32, room / wanted));
    text(pen, words, x, line(10), `${size}px ${HAND}`, "#1d3a8a", { align: "left", width: room });
    if (!entry.struck || side) return;
    pen.strokeStyle = "#a8433a";
    pen.lineWidth = 2.6;
    pen.beginPath(); pen.moveTo(x - 4, line(10) - size * 0.22); pen.lineTo(x + Math.min(room, wanted * size) + 5, line(10) - size * 0.36); pen.stroke();
  });
}

/** Writes the visitor into the guest register on the desk, or takes them out again. */
export function signRegister(gl: WebGL2RenderingContext, prints: Texture, entry: Entry | null) {
  const [x, y, w, h] = layout.regions.register, page = document.createElement("canvas");
  page.width = w;
  page.height = h;
  register(page.getContext("2d")!, w, h, entry);
  gl.bindTexture(gl.TEXTURE_2D, prints.id);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, x, layout.size - y - h, gl.RGBA, gl.UNSIGNED_BYTE, page);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
}

export async function drawPrints(gl: WebGL2RenderingContext): Promise<Texture> {
  await Promise.all([`600 40px ${SIGN}`, `500 40px ${SIGN}`, `700 40px ${SIGN}`, `500 20px ${TEXT}`, `600 20px ${TEXT}`, `700 20px ${TEXT}`, `900 40px ${TEXT}`, `italic 500 20px ${TEXT}`, `24px ${HAND}`].map((font) => document.fonts.load(font, "Aäé3")));
  const sheet = document.createElement("canvas");
  sheet.width = sheet.height = layout.size;
  const pen = sheet.getContext("2d")!;
  pen.fillStyle = "#e9dcc0";
  pen.fillRect(0, 0, layout.size, layout.size);
  for (const [name, [x, y, w, h]] of Object.entries(layout.regions)) {
    pen.save();
    pen.beginPath();
    pen.rect(x, y, w, h);
    pen.clip();
    pen.translate(x, y);
    DRAW[name as Region]?.(pen, w, h);
    pen.restore();
  }
  const made = texture(gl, gl.TEXTURE_2D, { min: gl.LINEAR_MIPMAP_LINEAR, anisotropy: 8, maxLod: 4 });
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texStorage2D(gl.TEXTURE_2D, 12, gl.SRGB8_ALPHA8, layout.size, layout.size);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  return made;
}
