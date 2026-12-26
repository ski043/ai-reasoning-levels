import * as THREE from "three";
import type { Night } from "@/lib/booking/types";
import { random } from "./random";

/** Everything written or painted in the room is drawn here, on canvases. */

const DISPLAY = '"Federo", serif';
const TEXT = '"Alegreya Sans", sans-serif';

type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;

export function canvasTexture(width: number, height: number, draw: Draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  draw(context, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  // glTF counts rows from the top.
  texture.flipY = false;
  const redraw = (next: Draw) => {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    next(context, width, height);
    texture.needsUpdate = true;
  };
  return { texture, redraw };
}

function paper(c: CanvasRenderingContext2D, w: number, h: number, tone: string, seed = 1): void {
  c.fillStyle = tone;
  c.fillRect(0, 0, w, h);
  const next = random(seed);
  for (let i = 0; i < (w * h) / 260; i++) {
    c.fillStyle = next() > 0.5 ? "rgba(90,60,30,.045)" : "rgba(255,250,235,.06)";
    c.fillRect(next() * w, next() * h, 1 + next() * 5, 1);
  }
}

function spaced(c: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number): void {
  c.letterSpacing = `${spacing}px`;
  c.fillText(text, x + spacing / 2, y);
  c.letterSpacing = "0px";
}

/** The board over the desk: one little lamp for each of the next 35 nights. */
export function drawBoard(nights: Night[]): Draw {
  return (c, w, h) => {
    c.fillStyle = "#1a0d0a";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#a9793a";
    c.lineWidth = 3;
    c.strokeRect(18, 18, w - 36, h - 36);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#e8bf7c";
    c.font = `44px ${DISPLAY}`;
    spaced(c, "ROOM 68", w / 2, 62, 10);
    c.font = `500 21px ${TEXT}`;
    c.fillStyle = "#c79b5f";
    c.fillText("A lit lamp is a free night", w / 2, 102);
    const cols = 7;
    const cell = (w - 90) / cols;
    const rowHeight = (h - 172) / 5;
    nights.slice(0, 35).forEach((night, i) => {
      const x = 45 + cell * (i % cols) + cell / 2;
      const y = 142 + rowHeight * Math.floor(i / cols) + rowHeight / 2;
      const date = new Date(`${night.date}T00:00:00Z`);
      const glow = c.createRadialGradient(x, y - 14, 2, x, y - 14, 34);
      if (night.available) {
        glow.addColorStop(0, "#fff3cf");
        glow.addColorStop(0.32, "#ffbf57");
        glow.addColorStop(0.45, "rgba(255,150,50,.35)");
        glow.addColorStop(1, "rgba(255,140,40,0)");
      } else {
        glow.addColorStop(0, "#4d1513");
        glow.addColorStop(0.36, "#2c0c0b");
        glow.addColorStop(0.42, "rgba(0,0,0,0)");
      }
      c.fillStyle = glow;
      c.fillRect(x - 36, y - 50, 72, 72);
      c.strokeStyle = "#8a6230";
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y - 14, 14, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = night.available ? "#f1cf97" : "#7d5a3a";
      c.font = `500 23px ${TEXT}`;
      c.fillText(date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }), x, y + 22);
    });
  };
}

/** The open guest book. */
export const drawBook: Draw = (c, w, h) => {
  paper(c, w, h, "#ead9b8", 3);
  const fold = c.createLinearGradient(w * 0.42, 0, w * 0.58, 0);
  fold.addColorStop(0, "rgba(80,45,20,0)");
  fold.addColorStop(0.5, "rgba(60,30,12,.5)");
  fold.addColorStop(1, "rgba(80,45,20,0)");
  c.fillStyle = fold;
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#5b1620";
  c.textAlign = "center";
  c.font = `46px ${DISPLAY}`;
  c.fillText("Guest book", w * 0.25, 92);
  c.fillText("Room 68", w * 0.75, 92);
  c.font = `italic 25px ${TEXT}`;
  c.fillStyle = "#7a4a34";
  c.fillText("One guest per night. One second per night.", w * 0.25, 132);
  c.fillText("Please write your name", w * 0.75, 132);
  c.strokeStyle = "rgba(110,60,35,.35)";
  c.lineWidth = 1.5;
  const next = random(68);
  for (const side of [0, 1]) {
    for (let i = 0; i < 11; i++) {
      const y = 196 + i * 48;
      const x0 = side * (w / 2) + 62;
      c.beginPath();
      c.moveTo(x0, y);
      c.lineTo(x0 + w / 2 - 124, y);
      c.stroke();
      if (side === 0 || i < 4) {
        // Signatures nobody can read any more.
        c.strokeStyle = "rgba(30,26,60,.72)";
        c.lineWidth = 2.2;
        c.beginPath();
        let x = x0 + 8;
        c.moveTo(x, y - 8);
        const end = x0 + 130 + next() * 190;
        while (x < end) {
          const step = 7 + next() * 12;
          const up = next() > 0.78 ? 30 : 13;
          c.quadraticCurveTo(x + step * 0.3, y - 8 - up * next(), x + step, y - 6 + next() * 5);
          x += step;
        }
        c.stroke();
        c.strokeStyle = "rgba(110,60,35,.35)";
        c.lineWidth = 1.5;
      }
    }
  }
};

export const drawPlaque: Draw = (c, w, h) => {
  const shine = c.createLinearGradient(0, 0, w, h);
  shine.addColorStop(0, "#b98a48");
  shine.addColorStop(0.5, "#e6bd78");
  shine.addColorStop(1, "#a87738");
  c.fillStyle = shine;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = "#4b2a10";
  c.lineWidth = 5;
  c.strokeRect(14, 14, w - 28, h - 28);
  c.fillStyle = "#3a1c0a";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `74px ${DISPLAY}`;
  spaced(c, "RELEASE", w / 2, h * 0.4, 12);
  c.font = `500 36px ${TEXT}`;
  c.fillText("one second, once at a time", w / 2, h * 0.7);
};

export const drawSign: Draw = (c, w, h) => {
  c.clearRect(0, 0, w, h);
  c.fillStyle = "#6d1522";
  c.beginPath();
  c.roundRect(8, 8, w - 16, h - 16, 40);
  c.fill();
  c.globalCompositeOperation = "destination-out";
  c.beginPath();
  c.arc(w / 2, 92, 46, 0, Math.PI * 2);
  c.fill();
  c.globalCompositeOperation = "source-over";
  c.strokeStyle = "#e3b56e";
  c.lineWidth = 5;
  c.beginPath();
  c.roundRect(24, 24, w - 48, h - 48, 28);
  c.stroke();
  c.fillStyle = "#f3dcae";
  c.textAlign = "center";
  c.font = `54px ${DISPLAY}`;
  ["Please", "do not", "disturb"].forEach((line, i) => c.fillText(line, w / 2, 250 + i * 62));
  c.font = `italic 34px ${TEXT}`;
  ["The second", "is resting"].forEach((line, i) => c.fillText(line, w / 2, 470 + i * 42));
};

export const drawLabel: Draw = (c, w, h) => {
  paper(c, w, h, "#efe2c4", 9);
  c.strokeStyle = "#9b6d2c";
  c.lineWidth = 6;
  c.strokeRect(16, 14, w - 32, h - 28);
  c.fillStyle = "#4a0f18";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `70px ${DISPLAY}`;
  c.fillText("Minuit moins une", w / 2, h * 0.42);
  c.font = `500 34px ${TEXT}`;
  spaced(c, "GRANDE CUVÉE 68", w / 2, h * 0.7, 6);
};

/** A dial for the clocks over the chaise. The style changes with the number. */
export function drawDial(kind: number): Draw {
  return (c, w) => {
    const r = w / 2;
    c.translate(r, r);
    const face = ["#efe3c8", "#1d2a2e", "#e9d3b0", "#4d1019", "#f2ead6", "#10181b", "#d9c39a", "#eadfca", "#23110f"][kind % 9];
    const light = parseInt(face.slice(1, 3), 16) > 120;
    c.fillStyle = face;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    const ink = light ? "#2a1710" : "#e2b873";
    c.fillStyle = c.strokeStyle = ink;
    c.lineWidth = r * 0.012;
    c.beginPath();
    c.arc(0, 0, r * 0.9, 0, Math.PI * 2);
    c.stroke();
    for (let i = 0; i < 60; i++) {
      c.save();
      c.rotate((i / 60) * Math.PI * 2);
      const big = i % 5 === 0;
      c.fillRect(-r * (big ? 0.014 : 0.005), -r * 0.89, r * (big ? 0.028 : 0.01), r * (big ? 0.1 : 0.05));
      c.restore();
    }
    c.textAlign = "center";
    c.textBaseline = "middle";
    const roman = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
    c.font = `${r * 0.2}px ${DISPLAY}`;
    for (let i = 0; i < 12; i++) {
      if (kind % 3 === 1 && i % 3) continue;
      const a = (i / 12) * Math.PI * 2;
      const text = kind % 3 === 2 ? String(i || 12) : roman[i];
      if (kind % 3 === 0) {
        c.save();
        c.rotate(a);
        c.fillText(text, 0, -r * 0.66);
        c.restore();
      } else {
        c.fillText(text, Math.sin(a) * r * 0.66, -Math.cos(a) * r * 0.66);
      }
    }
  };
}

/** The clock keeper, on the mantelpiece. */
export const drawPhoto: Draw = (c, w, h) => {
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#c9b28c");
  sky.addColorStop(1, "#7f6546");
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  c.translate(w / 2, h * 0.42);
  c.strokeStyle = "rgba(60,38,20,.55)";
  c.lineWidth = 7;
  c.beginPath();
  c.arc(0, 0, w * 0.4, 0, Math.PI * 2);
  c.stroke();
  for (let i = 0; i < 12; i++) {
    c.rotate(Math.PI / 6);
    c.fillStyle = "rgba(60,38,20,.55)";
    c.fillRect(-4, -w * 0.4, 8, w * 0.07);
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  // A figure from behind, looking out through the dial.
  c.fillStyle = "#2b1a0f";
  c.beginPath();
  c.ellipse(w * 0.5, h * 0.43, w * 0.085, h * 0.075, 0, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.moveTo(w * 0.27, h);
  c.quadraticCurveTo(w * 0.29, h * 0.57, w * 0.45, h * 0.53);
  c.lineTo(w * 0.55, h * 0.53);
  c.quadraticCurveTo(w * 0.71, h * 0.57, w * 0.73, h);
  c.fill();
  c.fillRect(w * 0.385, h * 0.365, w * 0.23, h * 0.02);
  c.fillRect(w * 0.42, h * 0.27, w * 0.16, h * 0.1);
  const age = c.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, w * 0.8);
  age.addColorStop(0, "rgba(255,240,210,.12)");
  age.addColorStop(1, "rgba(50,28,12,.6)");
  c.fillStyle = age;
  c.fillRect(0, 0, w, h);
};

/** The painting over the bed: this tower, this river, this night. */
export const drawMural: Draw = (c, w, h) => {
  const next = random(12);
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#0c1c2b");
  sky.addColorStop(0.55, "#174652");
  sky.addColorStop(0.8, "#b5673f");
  sky.addColorStop(1, "#e7b06b");
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  const cx = w * 0.5;
  const cy = h * 0.4;
  // Rays behind the clock tower.
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    c.fillStyle = i % 2 ? "rgba(231,176,107,.10)" : "rgba(231,176,107,.24)";
    c.beginPath();
    c.moveTo(cx, cy);
    c.lineTo(cx + Math.cos(a) * w, cy + Math.sin(a) * w);
    c.lineTo(cx + Math.cos(a + 0.072) * w, cy + Math.sin(a + 0.072) * w);
    c.fill();
  }
  for (let i = 0; i < 90; i++) {
    c.fillStyle = `rgba(255,236,196,${0.3 + next() * 0.7})`;
    c.beginPath();
    c.arc(next() * w, next() * h * 0.5, 1 + next() * 2.2, 0, 7);
    c.fill();
  }
  // Three deco bursts, all still open.
  for (const [x, y, r, tone] of [
    [w * 0.17, h * 0.27, h * 0.2, "#e9b765"], [w * 0.34, h * 0.17, h * 0.12, "#c9564e"], [w * 0.82, h * 0.25, h * 0.22, "#e8dcc0"], [w * 0.67, h * 0.14, h * 0.1, "#5fa3a0"],
  ] as const) {
    c.strokeStyle = c.fillStyle = tone;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const end = r * (i % 2 ? 0.72 : 1);
      c.lineWidth = i % 2 ? 2 : 3.5;
      c.beginPath();
      c.moveTo(x + Math.cos(a) * r * 0.2, y + Math.sin(a) * r * 0.2);
      c.lineTo(x + Math.cos(a) * end, y + Math.sin(a) * end);
      c.stroke();
      c.beginPath();
      c.arc(x + Math.cos(a) * end, y + Math.sin(a) * end, i % 2 ? 3 : 5, 0, 7);
      c.fill();
    }
  }
  // The city in three flat layers, dark in front.
  for (const [layer, tone] of ["#8b5442", "#4a2f38", "#1b1c26"].entries()) {
    let x = -20;
    while (x < w + 20) {
      const bw = 26 + next() * 60;
      const nearTower = Math.abs(x + bw / 2 - cx) < 120 + layer * 20;
      const bh = h * (0.13 + next() * 0.17 - layer * 0.035) * (nearTower ? 0.6 : 1);
      c.fillStyle = tone;
      const top = h * (0.84 + layer * 0.06) - bh;
      c.fillRect(x, top, bw, h);
      c.fillRect(x + bw * 0.2, top - bh * 0.18, bw * 0.6, bh);
      c.fillRect(x + bw * 0.38, top - bh * 0.34, bw * 0.24, bh);
      if (layer > 0) {
        c.fillStyle = "rgba(255,206,120,.8)";
        for (let k = 0; k < bh / 9; k++) if (next() > 0.4) c.fillRect(x + 6 + next() * (bw - 14), top + 8 + next() * bh, 3, 5);
      }
      x += bw + 2;
    }
  }
  // Our tower.
  c.fillStyle = "#231820";
  c.fillRect(cx - 62, cy - 70, 124, h);
  c.fillRect(cx - 84, h * 0.72, 168, h);
  c.beginPath();
  c.moveTo(cx - 74, cy - 70);
  c.lineTo(cx, cy - 176);
  c.lineTo(cx + 74, cy - 70);
  c.fill();
  c.fillStyle = "#f7dfa7";
  c.beginPath();
  c.arc(cx, cy, 46, 0, 7);
  c.fill();
  c.strokeStyle = "#5b1620";
  c.lineWidth = 5;
  c.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(cx + Math.sin(a) * 36, cy - Math.cos(a) * 36);
    c.lineTo(cx + Math.sin(a) * 42, cy - Math.cos(a) * 42);
    c.stroke();
  }
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(cx - 1, cy + 6);
  c.lineTo(cx - 1, cy - 32);
  c.stroke();
};

/** The cover of the record that has been about to play for so long. */
export const drawSleeve: Draw = (c, w, h) => {
  paper(c, w, h, "#12383c", 21);
  c.translate(w / 2, h * 0.56);
  for (let i = 0; i < 60; i++) {
    c.rotate(Math.PI / 30);
    c.fillStyle = i % 5 ? "rgba(232,190,120,.35)" : "#e8be78";
    c.fillRect(-w * (i % 5 ? 0.003 : 0.006), -w * 0.40, w * (i % 5 ? 0.006 : 0.012), w * (i % 5 ? 0.12 : 0.17));
  }
  c.fillStyle = "#7a1524";
  c.beginPath();
  c.arc(0, 0, w * 0.215, 0, 7);
  c.fill();
  // Two dancers, cut out of the red.
  c.fillStyle = "#f0dcb4";
  c.beginPath();
  c.ellipse(-w * 0.035, -w * 0.115, w * 0.026, w * 0.030, 0, 0, 7);
  c.ellipse(w * 0.035, -w * 0.100, w * 0.024, w * 0.028, 0, 0, 7);
  c.fill();
  c.beginPath();
  c.moveTo(-w * 0.075, w * 0.16);
  c.quadraticCurveTo(-w * 0.09, -w * 0.05, -w * 0.035, -w * 0.08);
  c.lineTo(w * 0.035, -w * 0.068);
  c.quadraticCurveTo(w * 0.05, w * 0.02, w * 0.13, w * 0.155);
  c.closePath();
  c.fill();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = "#e8be78";
  c.textAlign = "center";
  c.font = `${w * 0.098}px ${DISPLAY}`;
  c.fillText("The Last Waltz", w / 2, h * 0.115);
  c.font = `500 ${w * 0.042}px ${TEXT}`;
  c.fillText("The Room 68 Dance Orchestra", w / 2, h * 0.965);
};
