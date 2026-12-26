import * as THREE from "three";

/** Every surface in the room is painted here, at run time. */

let seed = 71;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function repeat(t: THREE.Texture, x: number, y: number) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(x, y);
  return t;
}

export const parquet = () =>
  repeat(
    canvasTexture(512, 512, (g) => {
      g.fillStyle = "#3a2113";
      g.fillRect(0, 0, 512, 512);
      // basket-weave blocks of four planks
      for (let bx = 0; bx < 4; bx++)
        for (let by = 0; by < 4; by++)
          for (let i = 0; i < 4; i++) {
            const flat = (bx + by) % 2 === 0;
            const x = bx * 128 + (flat ? 0 : i * 32);
            const y = by * 128 + (flat ? i * 32 : 0);
            const w = flat ? 128 : 32;
            const h = flat ? 32 : 128;
            g.fillStyle = pick(["#6b3f22", "#77482a", "#5f371d", "#83522f", "#6f4425"]);
            g.fillRect(x + 1, y + 1, w - 2, h - 2);
            g.strokeStyle = "rgba(30,14,4,.25)";
            for (let k = 0; k < 6; k++) {
              g.beginPath();
              const o = rnd() * 30 + 1;
              if (flat) {
                g.moveTo(x, y + o);
                g.bezierCurveTo(x + 40, y + o + rnd() * 4, x + 80, y + o - rnd() * 4, x + w, y + o);
              } else {
                g.moveTo(x + o, y);
                g.bezierCurveTo(x + o + rnd() * 4, y + 40, x + o - rnd() * 4, y + 80, x + o, y + h);
              }
              g.stroke();
            }
          }
    }),
    4,
    3.2,
  );

export const wallpaper = () =>
  repeat(
    canvasTexture(256, 256, (g) => {
      g.fillStyle = "#123b40";
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = "rgba(214,170,96,.34)";
      g.lineWidth = 2;
      const fan = (cx: number, cy: number) => {
        for (let r = 16; r <= 64; r += 16) {
          g.beginPath();
          g.arc(cx, cy, r, Math.PI, Math.PI * 2);
          g.stroke();
        }
        for (let a = 0; a <= 6; a++) {
          const t = Math.PI + (a / 6) * Math.PI;
          g.beginPath();
          g.moveTo(cx + Math.cos(t) * 16, cy + Math.sin(t) * 16);
          g.lineTo(cx + Math.cos(t) * 64, cy + Math.sin(t) * 64);
          g.stroke();
        }
      };
      for (let y = 0; y <= 5; y++) for (let x = -1; x <= 3; x++) fan(x * 128 + (y % 2) * 64 + 64, y * 64);
    }),
    1,
    1,
  );

export const rug = () =>
  canvasTexture(512, 512, (g) => {
    g.fillStyle = "#5c1520";
    g.fillRect(0, 0, 512, 512);
    const ring = (inset: number, color: string, w: number) => {
      g.strokeStyle = color;
      g.lineWidth = w;
      g.strokeRect(inset, inset, 512 - inset * 2, 512 - inset * 2);
    };
    ring(12, "#d6aa60", 6);
    ring(34, "#16323a", 26);
    ring(56, "#d6aa60", 4);
    for (let i = 0; i < 18; i++)
      for (const [x, y] of [[34 + i * 26, 34], [34 + i * 26, 478], [34, 34 + i * 26], [478, 34 + i * 26]]) {
        g.fillStyle = "#e8c98a";
        g.beginPath();
        g.arc(x, y, 5, 0, 7);
        g.fill();
      }
    g.save();
    g.translate(256, 256);
    for (let i = 0; i < 16; i++) {
      g.rotate(Math.PI / 8);
      g.fillStyle = i % 2 ? "#d6aa60" : "#16323a";
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(34, -90, 0, -150);
      g.quadraticCurveTo(-34, -90, 0, 0);
      g.fill();
    }
    g.fillStyle = "#f0d9a4";
    g.beginPath();
    g.arc(0, 0, 24, 0, 7);
    g.fill();
    g.restore();
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(${rnd() > 0.5 ? "255,240,220" : "0,0,0"},.08)`;
      g.fillRect(rnd() * 512, rnd() * 512, 2, 2);
    }
  });

/** The painting over the fireplace: a whale under a winter moon. */
export const painting = () =>
  canvasTexture(512, 320, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 320);
    sky.addColorStop(0, "#0a1030");
    sky.addColorStop(1, "#2d4a70");
    g.fillStyle = sky;
    g.fillRect(0, 0, 512, 320);
    for (let i = 0; i < 220; i++) {
      g.fillStyle = `rgba(255,255,230,${rnd()})`;
      g.fillRect(rnd() * 512, rnd() * 230, 2, 2);
    }
    g.fillStyle = "#f4e7bd";
    g.beginPath();
    g.arc(400, 70, 34, 0, 7);
    g.fill();
    g.fillStyle = "#0b1a2c";
    g.beginPath();
    g.moveTo(90, 170);
    g.bezierCurveTo(130, 100, 290, 100, 360, 150);
    g.bezierCurveTo(390, 170, 420, 160, 440, 130);
    g.bezierCurveTo(470, 110, 490, 115, 500, 105);
    g.bezierCurveTo(495, 140, 470, 150, 455, 150);
    g.bezierCurveTo(440, 200, 380, 210, 330, 205);
    g.bezierCurveTo(240, 232, 110, 225, 90, 170);
    g.fill();
    g.fillStyle = "#f4e7bd";
    g.beginPath();
    g.arc(140, 165, 4, 0, 7);
    g.fill();
    g.fillStyle = "#10202f";
    let x = 0;
    while (x < 512) {
      const w = 14 + rnd() * 26;
      const h = 20 + rnd() * 55;
      g.fillRect(x, 320 - h, w, h);
      x += w;
    }
    g.fillStyle = "#ffd27a";
    for (let i = 0; i < 90; i++) g.fillRect(rnd() * 512, 290 + rnd() * 26, 3, 3);
  });

export function clockFace(g: CanvasRenderingContext2D, size: number, seconds: number) {
  const c = size / 2;
  const total = (((24 * 3600 + seconds) % 43200) + 43200) % 43200;
  g.clearRect(0, 0, size, size);
  g.fillStyle = "#f3e6c4";
  g.beginPath();
  g.arc(c, c, c, 0, 7);
  g.fill();
  g.strokeStyle = "#8a6a2c";
  g.lineWidth = size * 0.04;
  g.beginPath();
  g.arc(c, c, c * 0.93, 0, 7);
  g.stroke();
  g.fillStyle = "#2a1c10";
  g.font = `bold ${size * 0.11}px Georgia, serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
    const a = (i / 12) * Math.PI * 2;
    g.fillText(n, c + Math.sin(a) * c * 0.73, c - Math.cos(a) * c * 0.73);
  });
  const hand = (turn: number, len: number, w: number, color: string) => {
    const a = turn * Math.PI * 2;
    g.strokeStyle = color;
    g.lineWidth = w;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(c - Math.sin(a) * c * 0.1, c + Math.cos(a) * c * 0.1);
    g.lineTo(c + Math.sin(a) * c * len, c - Math.cos(a) * c * len);
    g.stroke();
  };
  hand(total / 43200, 0.42, size * 0.045, "#2a1c10");
  hand((total % 3600) / 3600, 0.64, size * 0.028, "#2a1c10");
  hand(Math.floor(total % 60) / 60, 0.7, size * 0.012, "#a11d1d");
}

export const sign = (lines: string[], bg = "#d6aa60", fg = "#1d130a", w = 512, h = 160) =>
  canvasTexture(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = fg;
    g.lineWidth = 4;
    g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const step = (h - 30) / lines.length;
    lines.forEach((line, i) => {
      g.font = `${i === 0 ? "bold " : "italic "}${Math.min(step * 0.7, (w / Math.max(line.length, 1)) * 1.7)}px Georgia, serif`;
      g.fillText(line, w / 2, 15 + step * (i + 0.5));
    });
  });

export const softDot = () =>
  canvasTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.35, "rgba(255,255,255,.5)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
