import { painted, rng } from "./kit";

const SERIF = "'Didot','Bodoni 72','Playfair Display',Georgia,serif";

type Ctx = CanvasRenderingContext2D;

/** A little whale, facing left, about 100 units long, centred on the origin. */
export function whalePath(c: Ctx) {
  c.beginPath();
  c.moveTo(-50, 2);
  c.bezierCurveTo(-48, -20, -5, -24, 22, -6);
  c.bezierCurveTo(30, -1, 34, -3, 38, -12);
  c.bezierCurveTo(40, -20, 48, -24, 56, -22);
  c.bezierCurveTo(52, -16, 48, -14, 46, -10);
  c.bezierCurveTo(52, -10, 58, -8, 60, -2);
  c.bezierCurveTo(52, -5, 46, -4, 42, -2);
  c.bezierCurveTo(34, 12, 8, 20, -18, 18);
  c.bezierCurveTo(-36, 17, -50, 12, -50, 2);
  c.closePath();
}

function grain(c: Ctx, w: number, h: number, n: number, alpha: number, seed: number) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    c.fillStyle = r() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    c.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}

/** Deep teal paper with gold fans and, if you look closely, whales. */
export const wallpaper = () =>
  painted(
    512,
    512,
    (c, w, h) => {
      c.fillStyle = "#12343b";
      c.fillRect(0, 0, w, h);
      c.lineWidth = 2;
      for (let row = -1; row < 5; row++) {
        for (let col = -1; col < 5; col++) {
          const x = col * 128 + (row % 2 ? 64 : 0);
          const y = row * 128;
          for (let k = 1; k <= 4; k++) {
            c.strokeStyle = `rgba(214,174,102,${0.3 - k * 0.04})`;
            c.beginPath();
            c.arc(x, y + 64, k * 15, Math.PI, 0);
            c.stroke();
          }
          c.strokeStyle = "rgba(214,174,102,.16)";
          for (let a = 1; a < 6; a++) {
            c.beginPath();
            c.moveTo(x, y + 64);
            c.lineTo(x + Math.cos(Math.PI + (a * Math.PI) / 6) * 60, y + 64 + Math.sin(Math.PI + (a * Math.PI) / 6) * 60);
            c.stroke();
          }
        }
      }
      for (const [x, y, s] of [[150, 110, 0.55], [405, 366, -0.55]] as const) {
        c.save();
        c.translate(x, y);
        c.scale(s, Math.abs(s));
        c.fillStyle = "#c9a25e";
        c.globalAlpha = 0.5;
        whalePath(c);
        c.fill();
        c.restore();
      }
      grain(c, w, h, 9000, 0.03, 4);
    },
    [1, 1],
  );

/** Herringbone oak. */
export const parquet = () =>
  painted(
    512,
    512,
    (c, w, h) => {
      const r = rng(11);
      c.fillStyle = "#2a180c";
      c.fillRect(0, 0, w, h);
      const L = 128;
      const W = 32;
      for (let col = 0; col < 4; col++) {
        for (let i = -6; i < 22; i++) {
          const x = col * L;
          const up = col % 2 === 0;
          c.save();
          c.translate(x, i * W * 1.0);
          c.beginPath();
          c.moveTo(1, up ? 0 : L / 2);
          c.lineTo(L - 1, up ? L / 2 : 0);
          c.lineTo(L - 1, (up ? L / 2 : 0) + W - 2);
          c.lineTo(1, (up ? 0 : L / 2) + W - 2);
          c.closePath();
          // Tile seamlessly: the colour depends on the board's place in the repeat.
          const k = rng(col * 100 + (((i % 16) + 16) % 16))();
          c.fillStyle = `hsl(${24 + k * 8},${48 + k * 10}%,${19 + k * 14}%)`;
          c.fill();
          c.clip();
          c.strokeStyle = "rgba(20,8,0,.22)";
          for (let g = 0; g < 7; g++) {
            const y = r() * (L / 2 + W);
            c.beginPath();
            c.moveTo(0, y - (up ? L / 4 : -L / 4));
            c.lineTo(L, y + (up ? L / 4 : -L / 4));
            c.stroke();
          }
          c.restore();
        }
      }
      grain(c, w, h, 5000, 0.04, 12);
    },
    [5, 4],
  );

export const rug = () =>
  painted(1024, 768, (c, w, h) => {
    c.fillStyle = "#6d1620";
    c.fillRect(0, 0, w, h);
    const band = (inset: number, width: number, color: string) => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.strokeRect(inset, inset, w - 2 * inset, h - 2 * inset);
    };
    band(16, 24, "#d5b06a");
    band(52, 30, "#14252e");
    band(80, 8, "#d5b06a");
    c.fillStyle = "#e2c78d";
    for (let x = 60; x < w - 40; x += 46) {
      for (const y of [52, h - 52]) {
        c.beginPath();
        c.moveTo(x, y - 11);
        c.lineTo(x + 11, y);
        c.lineTo(x, y + 11);
        c.lineTo(x - 11, y);
        c.fill();
      }
    }
    for (let y = 106; y < h - 80; y += 46) for (const x of [52, w - 52]) c.fillRect(x - 6, y - 6, 12, 12);
    c.save();
    c.translate(w / 2, h / 2);
    for (let ring = 6; ring >= 1; ring--) {
      c.fillStyle = ["#d5b06a", "#14252e", "#a8323a", "#e2c78d", "#1d4a52", "#6d1620"][ring - 1];
      c.beginPath();
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        const k = ring * 38 * (1 + 0.14 * Math.cos(a * 8));
        c.lineTo(Math.cos(a) * k * 1.25, Math.sin(a) * k);
      }
      c.fill();
    }
    c.fillStyle = "#e2c78d";
    whalePath(c);
    c.fill();
    c.restore();
    grain(c, w, h, 40000, 0.07, 3);
  });

export const marble = (base: string, vein: string, seed: number) =>
  painted(512, 512, (c, w, h) => {
    const r = rng(seed);
    c.fillStyle = base;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = vein;
    for (let i = 0; i < 26; i++) {
      let x = r() * w;
      let y = r() * h;
      c.lineWidth = r() * 2.2;
      c.globalAlpha = 0.15 + r() * 0.45;
      c.beginPath();
      c.moveTo(x, y);
      for (let s = 0; s < 14; s++) {
        x += (r() - 0.3) * 45;
        y += (r() - 0.5) * 45;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    c.globalAlpha = 1;
  });

export const linen = (color: string) =>
  painted(
    256,
    256,
    (c, w, h) => {
      c.fillStyle = color;
      c.fillRect(0, 0, w, h);
      grain(c, w, h, 12000, 0.05, 9);
    },
    [3, 3],
  );

/** Oil paintings of a sea that may or may not be a sky. */
export function painting(kind: "breach" | "lighthouse" | "moon") {
  return painted(768, 512, (c, w, h) => {
    const r = rng(kind.length * 977);
    const sky = c.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, kind === "moon" ? "#05102a" : "#1b2b52");
    sky.addColorStop(0.62, kind === "lighthouse" ? "#d98b5f" : "#35617a");
    sky.addColorStop(1, "#07202c");
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 180; i++) {
      c.fillStyle = `rgba(255,240,210,${r() * 0.9})`;
      c.fillRect(r() * w, r() * h * 0.5, 2, 2);
    }
    if (kind !== "lighthouse") {
      c.fillStyle = "#f6e7bd";
      c.beginPath();
      c.arc(kind === "moon" ? 384 : 590, kind === "moon" ? 190 : 110, kind === "moon" ? 92 : 44, 0, 7);
      c.fill();
    }
    for (let y = h * 0.62; y < h; y += 7) {
      for (let x = 0; x < w; x += 26) {
        c.strokeStyle = `hsla(${190 + r() * 30},45%,${16 + r() * 30}%,.9)`;
        c.lineWidth = 4;
        c.beginPath();
        c.arc(x + r() * 26, y, 10 + r() * 12, Math.PI * 1.1, Math.PI * 1.9);
        c.stroke();
      }
    }
    c.fillStyle = "#0a1820";
    if (kind === "lighthouse") {
      c.fillRect(540, 160, 44, 190);
      c.fillStyle = "#ffe29a";
      c.fillRect(546, 140, 32, 26);
      c.fillStyle = "rgba(255,226,154,.25)";
      c.beginPath();
      c.moveTo(562, 152);
      c.lineTo(0, 30);
      c.lineTo(0, 190);
      c.fill();
      c.fillStyle = "#0a1820";
      c.beginPath();
      c.ellipse(565, 370, 130, 40, 0, 0, 7);
      c.fill();
    } else {
      c.save();
      c.translate(kind === "moon" ? 384 : 340, kind === "moon" ? 200 : 260);
      c.rotate(kind === "moon" ? 0.2 : 0.75);
      c.scale(kind === "moon" ? 1.6 : 3, kind === "moon" ? 1.6 : 3);
      whalePath(c);
      c.fill();
      c.restore();
    }
    grain(c, w, h, 16000, 0.06, 21);
  });
}

/** The ceiling's painted sky: glows when the lights are out. */
export const constellations = () =>
  painted(1280, 1024, (c, w, h) => {
    const r = rng(72);
    c.fillStyle = "#000";
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      c.fillStyle = `rgba(190,255,235,${0.15 + r() * 0.7})`;
      c.beginPath();
      c.arc(r() * w, r() * h, r() * 1.8 + 0.4, 0, 7);
      c.fill();
    }
    const figure = (pts: [number, number][], name: string) => {
      c.strokeStyle = "rgba(150,230,215,.45)";
      c.lineWidth = 2;
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
      for (const [x, y] of pts) {
        c.fillStyle = "#d8fff4";
        c.beginPath();
        c.arc(x, y, 5, 0, 7);
        c.fill();
      }
      c.fillStyle = "rgba(190,255,235,.7)";
      c.font = `italic 26px ${SERIF}`;
      c.fillText(name, pts[0][0], pts[0][1] + 40);
    };
    figure(
      [[330, 520], [400, 430], [540, 400], [700, 440], [800, 500], [880, 470], [950, 390], [930, 480], [1000, 520], [880, 525], [780, 570], [600, 620], [420, 600], [330, 520]],
      "Cetus, who visits",
    );
    figure([[140, 180], [210, 130], [300, 170], [330, 260]], "The Bellhop");
    figure([[960, 830], [1040, 760], [1130, 800], [1090, 900], [960, 830]], "The Suitcase");
    figure([[180, 820], [260, 860], [330, 800], [420, 870]], "The Cork");
  });

export function doorPlaque(text: string) {
  return painted(256, 128, (c, w, h) => {
    c.fillStyle = "#c6a15b";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#4a3514";
    c.lineWidth = 6;
    c.strokeRect(10, 10, w - 20, h - 20);
    c.fillStyle = "#2a1c06";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `bold 76px ${SERIF}`;
    c.fillText(text, w / 2, h / 2 + 4);
  });
}

export function card(lines: string[], w = 512, h = 256, bg = "#f1e6cc", ink = "#2b1d10") {
  return painted(w, h, (c) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "rgba(120,80,20,.7)";
    c.lineWidth = 4;
    c.strokeRect(12, 12, w - 24, h - 24);
    c.fillStyle = ink;
    c.textAlign = "center";
    c.textBaseline = "middle";
    const step = (h - 50) / lines.length;
    lines.forEach((line, i) => {
      c.font = `${i ? "italic " : ""}${Math.min(step * 0.6, i ? 34 : 48)}px ${SERIF}`;
      c.fillText(line, w / 2, 28 + step * (i + 0.5), w - 50);
    });
  });
}

/** The open guest register on the desk. */
export function drawLedger(c: Ctx, w: number, h: number, entries: string[]) {
  c.fillStyle = "#efe2c2";
  c.fillRect(0, 0, w, h);
  const g = c.createLinearGradient(w / 2 - 40, 0, w / 2 + 40, 0);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.5, "rgba(60,30,0,.35)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = g;
  c.fillRect(w / 2 - 40, 0, 80, h);
  c.strokeStyle = "rgba(90,110,140,.35)";
  for (let y = 70; y < h; y += 34) {
    c.beginPath();
    c.moveTo(24, y);
    c.lineTo(w - 24, y);
    c.stroke();
  }
  c.fillStyle = "#3a2410";
  c.font = `28px ${SERIF}`;
  c.textAlign = "center";
  c.fillText("Guest Register", w / 4, 48);
  c.fillText("Room 72", (w * 3) / 4, 48);
  c.textAlign = "left";
  c.font = "italic 24px 'Snell Roundhand','Apple Chancery',cursive";
  const all = entries.length ? entries : ["Reserve your nights here"];
  all.slice(-12).forEach((e, i) => c.fillText(e, (i < 6 ? 30 : w / 2 + 24), 98 + (i % 6) * 34, w / 2 - 50));
}
