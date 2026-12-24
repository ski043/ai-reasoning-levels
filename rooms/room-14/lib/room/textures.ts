/* Every picture and surface in the room is painted here, on a canvas. */
import * as THREE from "three";

/** Small seeded generator, so the room looks the same on every visit. */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(width: number, height: number) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return [c, c.getContext("2d")!] as const;
}

function texture(c: HTMLCanvasElement, repeat?: number, data = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (!data) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat !== undefined) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  return t;
}

/** Seamless value noise on a grid of `cells` across the canvas. */
function noiseField(size: number, cells: number, rnd: () => number) {
  const grid = Array.from({ length: cells * cells }, rnd);
  const at = (x: number, y: number) => grid[((y % cells) + cells) % cells * cells + (((x % cells) + cells) % cells)];
  return (px: number, py: number) => {
    const x = (px / size) * cells;
    const y = (py / size) * cells;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const top = at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx;
    const bottom = at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx;
    return top * (1 - sy) + bottom * sy;
  };
}

function grayscale(size: number, shade: (x: number, y: number) => number) {
  const [c, g] = canvas(size, size);
  const image = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = Math.max(0, Math.min(255, shade(x, y)));
      const i = (y * size + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = v;
      image.data[i + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  return c;
}

/** Wood grain running along V. Used as a tint over each wood's own colour. */
export function woodGrain(seed: number) {
  const size = 512;
  const rnd = seeded(seed);
  const warp = noiseField(size, 6, rnd);
  const streak = noiseField(size, 128, rnd);
  const broad = noiseField(size, 4, rnd);
  return texture(
    grayscale(size, (x, y) => {
      const w = warp(x, y) * 46 + warp(x * 2, y * 2) * 12;
      const rings = Math.sin(((x + w) / size) * Math.PI * 2 * 17);
      const fine = streak(x * 1, y * 0.06 + x * 0.3);
      return 222 + rings * 16 + (fine - 0.5) * 46 + (broad(x, y) - 0.5) * 30;
    }),
    1.1,
  );
}

export function plaster(seed: number) {
  const size = 512;
  const rnd = seeded(seed);
  const a = noiseField(size, 9, rnd);
  const b = noiseField(size, 46, rnd);
  const c = noiseField(size, 200, rnd);
  return texture(grayscale(size, (x, y) => 232 + (a(x, y) - 0.5) * 30 + (b(x, y) - 0.5) * 16 + (c(x, y) - 0.5) * 14), 0.6);
}

/** Damask-like wallpaper: overlapping scallop scales, like a mermaid's wall. */
export function scallopPaper() {
  const size = 512;
  const [c, g] = canvas(size, size);
  g.fillStyle = "rgb(228,228,228)";
  g.fillRect(0, 0, size, size);
  const cols = 4;
  const step = size / cols;
  const r = step / 2;
  g.lineWidth = 2.2;
  for (let row = -1; row <= cols * 2; row++) {
    for (let col = -1; col <= cols; col++) {
      const x = col * step + (row % 2 ? r : 0) + r;
      const y = row * r;
      g.fillStyle = "rgb(222,222,222)";
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI);
      g.fill();
      for (const [f, tone] of [[1, 255], [0.72, 245], [0.44, 240]] as const) {
        g.strokeStyle = `rgb(${tone},${tone},${tone})`;
        g.beginPath();
        g.arc(x, y, r * f - 1.5, 0.08, Math.PI - 0.08);
        g.stroke();
      }
    }
  }
  const rnd = seeded(8);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(0,0,0,${rnd() * 0.07})`;
    g.fillRect(rnd() * size, rnd() * size, 2, 2);
  }
  return texture(c, 0.95);
}

export function fabric(seed: number, repeat = 3) {
  const size = 256;
  const rnd = seeded(seed);
  const nap = noiseField(size, 12, rnd);
  const fine = noiseField(size, 128, rnd);
  return texture(
    grayscale(size, (x, y) => 230 + ((x + y) % 3 === 0 ? -12 : 4) + (fine(x, y) - 0.5) * 36 + (nap(x, y) - 0.5) * 26),
    repeat,
  );
}

export function leather() {
  const size = 256;
  const rnd = seeded(33);
  const a = noiseField(size, 40, rnd);
  const b = noiseField(size, 8, rnd);
  return texture(grayscale(size, (x, y) => 228 + (a(x, y) - 0.5) * 60 + (b(x, y) - 0.5) * 34), 2.5);
}

/** Brushed, slightly tarnished metal, used as a roughness map. */
export function tarnish() {
  const size = 256;
  const rnd = seeded(91);
  const a = noiseField(size, 7, rnd);
  const b = noiseField(size, 32, rnd);
  return texture(grayscale(size, (x, y) => 205 + (a(x, y) - 0.5) * 130 + (b(x, y) - 0.5) * 60), 2, true);
}

/* ------------------------------------------------------------------ the rug */

export function rug() {
  const size = 1024;
  const [c, g] = canvas(size, size);
  const m = size / 2;
  const rnd = seeded(5);
  g.fillStyle = "#4b1d24";
  g.fillRect(0, 0, size, size);
  const ring = (r: number, width: number, colour: string) => {
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.beginPath();
    g.arc(m, m, r, 0, Math.PI * 2);
    g.stroke();
  };
  ring(492, 26, "#10383a");
  ring(470, 5, "#c99a52");
  ring(430, 3, "#c99a52");
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    g.fillStyle = "#c99a52";
    g.beginPath();
    g.ellipse(m + Math.cos(a) * 450, m + Math.sin(a) * 450, 11, 4.5, a + Math.PI / 2, 0, Math.PI * 2);
    g.fill();
  }
  // Great waves curling inward.
  for (let k = 0; k < 9; k++) {
    for (let band = 0; band < 3; band++) {
      g.strokeStyle = ["#10383a", "#c99a52", "#8c3b36"][band];
      g.lineWidth = [34, 5, 12][band];
      g.beginPath();
      for (let t = 0; t <= 1.001; t += 0.02) {
        const r = 420 - 250 * t - band * 8;
        const a = (k / 9) * Math.PI * 2 + t * 2.4 + band * 0.07;
        const x = m + Math.cos(a) * r;
        const y = m + Math.sin(a) * r;
        if (t === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  ring(176, 14, "#10383a");
  ring(160, 4, "#c99a52");
  // An eye at the centre of the rug.
  g.fillStyle = "#0d2c31";
  g.beginPath();
  g.moveTo(m - 140, m);
  g.quadraticCurveTo(m, m - 118, m + 140, m);
  g.quadraticCurveTo(m, m + 118, m - 140, m);
  g.fill();
  g.strokeStyle = "#c99a52";
  g.lineWidth = 6;
  g.stroke();
  ring(58, 7, "#d8a94f");
  g.fillStyle = "#c99a52";
  g.beginPath();
  g.arc(m, m, 26, 0, Math.PI * 2);
  g.fill();
  // Pile.
  for (let i = 0; i < 46000; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    g.fillStyle = rnd() > 0.5 ? "rgba(255,235,200,0.07)" : "rgba(0,0,0,0.16)";
    g.fillRect(x, y, 2, 4);
  }
  return texture(c);
}

/* -------------------------------------------------------- pictures & labels */

function parchment(g: CanvasRenderingContext2D, w: number, h: number, seed: number, base = "#d8c79c") {
  const rnd = seeded(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 30 + rnd() * 160;
    const blot = g.createRadialGradient(x, y, 0, x, y, r);
    blot.addColorStop(0, `rgba(120,86,40,${rnd() * 0.09})`);
    blot.addColorStop(1, "rgba(120,86,40,0)");
    g.fillStyle = blot;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif";
const HAND = "'Bradley Hand', 'Segoe Print', 'Comic Sans MS', cursive";

export function chart(): HTMLCanvasElement {
  const w = 1200;
  const h = 814;
  const [c, g] = canvas(w, h);
  parchment(g, w, h, 2);
  const rnd = seeded(12);
  g.strokeStyle = "rgba(40,62,70,0.55)";
  g.lineWidth = 1.4;
  // Depth contours of the trench.
  for (let k = 0; k < 17; k++) {
    g.beginPath();
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const wob = 1 + 0.13 * Math.sin(a * 3 + k * 0.4) + 0.07 * Math.sin(a * 7 - k) + 0.02 * rnd();
      const x = 560 + Math.cos(a) * (36 + k * 34) * wob * 1.25;
      const y = 430 + Math.sin(a) * (16 + k * 21) * wob;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.fillStyle = "#24393f";
  g.textAlign = "center";
  g.font = `600 44px ${SERIF}`;
  g.fillText("SURVEY OF THE ABYSSAL PLAIN", w / 2, 68);
  g.font = `italic 25px ${SERIF}`;
  g.fillText("soundings in metres, taken from the hotel bell", w / 2, 104);
  g.font = `20px ${SERIF}`;
  for (let i = 0; i < 70; i++) g.fillText(String(3700 + Math.floor(rnd() * 240)), 90 + rnd() * 1020, 150 + rnd() * 600);
  const mark = (x: number, y: number, label: string) => {
    g.fillStyle = "#7a2a22";
    g.beginPath();
    g.arc(x, y, 7, 0, Math.PI * 2);
    g.fill();
    g.font = `600 24px ${SERIF}`;
    g.fillText(label, x, y - 16);
  };
  mark(560, 430, "Hotel, 3,812");
  mark(905, 560, "Where she sleeps (?)");
  g.setLineDash([9, 9]);
  g.strokeStyle = "#7a2a22";
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(905, 560);
  g.bezierCurveTo(830, 700, 380, 720, 330, 500);
  g.bezierCurveTo(300, 350, 450, 300, 548, 422);
  g.stroke();
  g.setLineDash([]);
  // Compass rose.
  g.save();
  g.translate(1070, 215);
  for (let i = 0; i < 16; i++) {
    g.rotate(Math.PI / 8);
    g.fillStyle = i % 4 === 3 ? "#7a2a22" : "#24393f";
    g.beginPath();
    g.moveTo(0, -(i % 2 ? 78 : 46));
    g.lineTo(7, 0);
    g.lineTo(-7, 0);
    g.fill();
  }
  g.restore();
  g.strokeStyle = "#24393f";
  g.lineWidth = 3;
  g.strokeRect(24, 24, w - 48, h - 48);
  g.lineWidth = 1;
  g.strokeRect(34, 34, w - 68, h - 68);
  return c;
}

/** A crayon drawing left behind by a young guest. */
export function childDrawing(): HTMLCanvasElement {
  const w = 1024;
  const h = 776;
  const [c, g] = canvas(w, h);
  parchment(g, w, h, 77, "#e9e3d0");
  const rnd = seeded(41);
  const crayon = (colour: string, width: number, points: [number, number][]) => {
    g.strokeStyle = colour;
    g.lineCap = "round";
    for (let pass = 0; pass < 3; pass++) {
      g.lineWidth = width * (0.45 + rnd() * 0.5);
      g.globalAlpha = 0.6;
      g.beginPath();
      points.forEach(([x, y], i) => {
        const jx = x + (rnd() - 0.5) * 9;
        const jy = y + (rnd() - 0.5) * 9;
        if (i) g.lineTo(jx, jy);
        else g.moveTo(jx, jy);
      });
      g.stroke();
    }
    g.globalAlpha = 1;
  };
  const circle = (x: number, y: number, r: number, turns = 1): [number, number][] =>
    Array.from({ length: Math.ceil(40 * turns) }, (_, i) => {
      const a = (i / 40) * Math.PI * 2;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r];
    });
  // The sea.
  for (let y = 90; y < 700; y += 26) crayon("#2e5f9e", 16, [[60, y], [300, y + 14], [640, y - 8], [960, y + 6]]);
  // The window, enormous.
  g.fillStyle = "#14233f";
  g.beginPath();
  g.arc(520, 380, 270, 0, Math.PI * 2);
  g.fill();
  crayon("#8a6a24", 30, circle(520, 380, 274, 1.1));
  // Her eye.
  for (let r = 160; r > 70; r -= 12) crayon("#e2a11f", 17, circle(520, 380, r, 1.05));
  for (let r = 68; r > 0; r -= 9) crayon("#0b0b0b", 16, circle(520, 380, r, 1.05));
  crayon("#fdfdf5", 20, circle(556, 344, 12, 2));
  // Me, very small.
  crayon("#b3261e", 10, circle(170, 590, 30));
  crayon("#b3261e", 10, [[170, 620], [170, 680], [146, 725]]);
  crayon("#b3261e", 10, [[170, 680], [196, 725]]);
  crayon("#b3261e", 10, [[128, 645], [170, 640], [222, 606]]);
  g.fillStyle = "#1d1d1d";
  g.font = `52px ${HAND}`;
  g.textAlign = "center";
  g.fillText("she waved with her eye.", 520, 720);
  g.font = `34px ${HAND}`;
  g.fillText("by Juno, age 7, room 14", 800, 752);
  return c;
}

export function engraved(lines: string[], width: number, height: number, size: number): HTMLCanvasElement {
  const [c, g] = canvas(width, height);
  const brass = g.createLinearGradient(0, 0, width, height);
  brass.addColorStop(0, "#c9a562");
  brass.addColorStop(0.5, "#ecd093");
  brass.addColorStop(1, "#a9843f");
  g.fillStyle = brass;
  g.fillRect(0, 0, width, height);
  g.strokeStyle = "#4a3413";
  g.lineWidth = height * 0.03;
  g.strokeRect(height * 0.07, height * 0.07, width - height * 0.14, height - height * 0.14);
  g.textAlign = "center";
  g.textBaseline = "middle";
  lines.forEach((line, i) => {
    g.font = `700 ${i === 0 ? size : size * 0.62}px ${SERIF}`;
    const y = height / 2 + (i - (lines.length - 1) / 2) * size * 1.04;
    g.fillStyle = "#fff3cf";
    g.fillText(line, width / 2, y + 2, width * 0.88);
    g.fillStyle = "#2f1f08";
    g.fillText(line, width / 2, y, width * 0.88);
  });
  return c;
}

export function ledgerPages(): HTMLCanvasElement {
  const w = 1024;
  const h = 656;
  const [c, g] = canvas(w, h);
  parchment(g, w, h, 4, "#e8ddbf");
  const rnd = seeded(19);
  g.fillStyle = "rgba(60,30,10,0.35)";
  g.fillRect(w / 2 - 3, 0, 6, h);
  g.strokeStyle = "rgba(60,90,130,0.45)";
  g.lineWidth = 2;
  for (let y = 120; y < h - 40; y += 42) {
    g.beginPath();
    g.moveTo(36, y);
    g.lineTo(w - 36, y);
    g.stroke();
  }
  g.fillStyle = "#3a2412";
  g.textAlign = "center";
  g.font = `700 34px ${SERIF}`;
  g.fillText("ROOM 14", w / 4, 70);
  g.fillText("RESERVATIONS", (3 * w) / 4, 70);
  g.strokeStyle = "rgba(28,40,90,0.75)";
  for (let y = 112; y < h - 60; y += 42) {
    for (const start of [52, w / 2 + 30]) {
      if (rnd() < 0.2) continue;
      let x = start;
      g.beginPath();
      g.moveTo(x, y);
      const end = start + 150 + rnd() * 270;
      while (x < end) {
        x += 6 + rnd() * 9;
        g.quadraticCurveTo(x - 6, y - 18 * rnd(), x, y - 3 * rnd());
        if (rnd() < 0.1) g.moveTo((x += 14), y);
      }
      g.stroke();
    }
  }
  return c;
}

export function gaugeFace(): HTMLCanvasElement {
  const size = 512;
  const [c, g] = canvas(size, size);
  const m = size / 2;
  parchment(g, size, size, 9, "#e6dcc0");
  g.strokeStyle = g.fillStyle = "#1d1a14";
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let i = 0; i <= 50; i++) {
    const a = Math.PI * 0.75 + (i / 50) * Math.PI * 1.5;
    const long = i % 10 === 0;
    g.lineWidth = long ? 7 : 2.5;
    g.beginPath();
    g.moveTo(m + Math.cos(a) * 226, m + Math.sin(a) * 226);
    g.lineTo(m + Math.cos(a) * (long ? 188 : 206), m + Math.sin(a) * (long ? 188 : 206));
    g.stroke();
    if (long) {
      g.font = `700 38px ${SERIF}`;
      g.fillText(String(i / 10), m + Math.cos(a) * 150, m + Math.sin(a) * 150);
    }
  }
  g.font = `700 30px ${SERIF}`;
  g.fillText("DEPTH", m, m + 90);
  g.font = `24px ${SERIF}`;
  g.fillText("× 1000 m", m, m + 126);
  return c;
}

/* ------------------------------------------------------------ glow-in-dark */

/**
 * The painted ceiling: constellations of sea creatures that only show once
 * the lamps are off. u runs across the vault, v from the window to the door.
 */
export function starMap() {
  const w = 2048;
  const h = 2048;
  const [c, g] = canvas(w, h);
  const rnd = seeded(2024);
  g.clearRect(0, 0, w, h);
  const dot = (x: number, y: number, r: number, alpha: number, hue = 170) => {
    const glow = g.createRadialGradient(x, y, 0, x, y, r * 4);
    glow.addColorStop(0, `hsla(${hue},100%,90%,${alpha})`);
    glow.addColorStop(0.25, `hsla(${hue},100%,65%,${alpha * 0.55})`);
    glow.addColorStop(1, `hsla(${hue},100%,50%,0)`);
    g.fillStyle = glow;
    g.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
  };
  for (let i = 0; i < 1500; i++) dot(rnd() * w, rnd() * h, 0.8 + rnd() * rnd() * 3.4, 0.25 + rnd() * 0.7, 160 + rnd() * 60);

  // Each creature is a set of stars joined by faint lines.
  const constellation = (cx: number, cy: number, s: number, lines: [number, number][][], name: string) => {
    g.lineCap = "round";
    for (const line of lines) {
      g.strokeStyle = "rgba(130,255,225,0.34)";
      g.lineWidth = 3;
      g.beginPath();
      line.forEach(([x, y], i) => (i ? g.lineTo(cx + x * s, cy + y * s) : g.moveTo(cx + x * s, cy + y * s)));
      g.stroke();
      for (const [x, y] of line) dot(cx + x * s, cy + y * s, 4.2, 0.95);
    }
    g.fillStyle = "rgba(160,255,230,0.75)";
    g.font = `italic 40px ${SERIF}`;
    g.textAlign = "center";
    g.fillText(name, cx, cy + s * 1.05);
  };
  constellation(
    1040, 1080, 370,
    [
      [[-1, 0], [-0.7, -0.38], [-0.1, -0.5], [0.45, -0.3], [0.8, -0.08], [1, -0.42], [1.22, -0.55]],
      [[-1, 0], [-0.65, 0.3], [0, 0.36], [0.5, 0.14], [0.8, -0.08], [1.14, -0.12], [1.32, 0.02]],
      [[-0.25, 0.3], [-0.05, 0.66], [0.18, 0.5], [0.02, 0.33]],
      [[-0.68, -0.05], [-0.62, -0.09], [-0.56, -0.05], [-0.62, -0.01], [-0.68, -0.05]],
    ],
    "The Neighbour",
  );
  constellation(
    460, 560, 200,
    [
      [[0, -0.9], [0.42, -0.55], [0.3, 0], [-0.3, 0], [-0.42, -0.55], [0, -0.9]],
      [[-0.3, 0], [-0.7, 0.25], [-0.75, 0.7]],
      [[-0.12, 0.02], [-0.25, 0.5], [-0.1, 0.85]],
      [[0.12, 0.02], [0.3, 0.45], [0.18, 0.82]],
      [[0.3, 0], [0.72, 0.22], [0.68, 0.66]],
    ],
    "The Eight-Armed Porter",
  );
  constellation(
    1620, 500, 190,
    [
      [[-0.7, 0], [-0.55, -0.5], [0, -0.72], [0.55, -0.5], [0.7, 0], [-0.7, 0]],
      [[-0.45, 0], [-0.55, 0.4], [-0.38, 0.82]],
      [[0, 0], [0.12, 0.45], [-0.05, 0.9]],
      [[0.45, 0], [0.55, 0.38], [0.4, 0.8]],
    ],
    "The Lantern",
  );
  constellation(
    1600, 1620, 190,
    [
      [[-0.1, -0.85], [0.28, -0.7], [0.62, -0.55], [0.25, -0.45], [0.05, -0.2], [0.3, 0.15], [0.12, 0.55], [-0.2, 0.7], [-0.38, 0.45], [-0.18, 0.32]],
      [[-0.1, -0.85], [-0.28, -0.45], [-0.18, -0.2], [-0.45, 0.1], [-0.18, 0.32]],
    ],
    "The Night Porter's Horse",
  );
  constellation(
    440, 1620, 200,
    [
      [[-0.55, 0], [-0.3, -0.45], [0.3, -0.45], [0.55, 0], [0.3, 0.42], [-0.3, 0.42], [-0.55, 0]],
      [[-0.3, -0.45], [-0.75, -0.62], [-0.55, -0.2]],
      [[0.3, -0.45], [0.75, -0.62], [0.55, -0.2]],
      [[0.55, 0], [0.92, 0.04]],
      [[-0.3, 0.42], [-0.7, 0.65]],
      [[0.3, 0.42], [0.62, 0.72]],
    ],
    "The Old Guest",
  );
  return texture(c);
}

export function glowWriting(lines: string[]) {
  const w = 1024;
  const h = 640;
  const [c, g] = canvas(w, h);
  const rnd = seeded(6);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `74px ${HAND}`;
  g.shadowColor = "rgba(90,255,200,0.95)";
  g.fillStyle = "rgba(205,255,235,0.95)";
  lines.forEach((line, i) => {
    g.save();
    g.translate(w / 2 + (rnd() - 0.5) * 40, h / 2 + (i - (lines.length - 1) / 2) * 116);
    g.rotate((rnd() - 0.5) * 0.06);
    g.shadowBlur = 24;
    g.fillText(line, 0, 0, w - 80);
    g.shadowBlur = 0;
    g.fillText(line, 0, 0, w - 80);
    g.restore();
  });
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(170,255,225,${rnd() * 0.5})`;
    g.beginPath();
    g.arc(rnd() * w, rnd() * h, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  return texture(c);
}

/** A soft round sprite for motes and sparks. */
export function softDot() {
  const [c, g] = canvas(64, 64);
  const glow = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, "rgba(255,255,255,1)");
  glow.addColorStop(0.3, "rgba(255,255,255,0.55)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, 64, 64);
  return texture(c);
}

export function pictureTexture(c: HTMLCanvasElement) {
  return texture(c);
}
