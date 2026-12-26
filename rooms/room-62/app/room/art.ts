import * as T from "three";

export function random(seed = 1) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

type Ctx = CanvasRenderingContext2D;
export function paint(w: number, h: number, draw: (c: Ctx) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const map = new T.CanvasTexture(canvas);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

const tau = Math.PI * 2;
function noise(c: Ctx, intensity: number, seed = 9) {
  const r = random(seed);
  const image = c.getImageData(0, 0, c.canvas.width, c.canvas.height);
  const a = image.data;
  for (let i = 0; i < a.length; i += 4) {
    const h = (r() + r() - 1) * intensity;
    for (let j = 0; j < 3; j++) a[i + j] += h;
  }
  c.putImageData(image, 0, 0);
}

export function walnut(floor = false) {
  return paint(1024, 1024, (c) => {
    const r = random(2373);
    const swatches = ["#83503a", "#986044", "#774632", "#8a5136", "#a26747", "#784730", "#8c583d", "#945539"];
    c.fillStyle = "#311e19";
    c.fillRect(0, 0, 1024, 1024);
    const planks = floor ? 16 : 4;
    const w = 1024 / planks;
    for (let i = 0; i < planks; i++) {
      const x = i * w,
        offset = Math.floor(r() * 512);
      for (let j = -1; j <= 1; j++) {
        const y = j * 512 + offset;
        c.fillStyle = swatches[Math.floor(r() * swatches.length)];
        if (!floor) c.fillStyle = "#814935";
        c.fillRect(x + 1, y + 1, w - 1, 511);
        c.fillStyle = "#efc89444";
        c.fillRect(x + 1, y + 1, 1, 511);
        c.save();
        c.beginPath();
        c.rect(x + 1, y + 1, w - 1, 511);
        c.clip();
        const knot = r() * 380 + 50;
        for (let k = 0; k < 200; k++) {
          const pos = r() * w;
          c.lineWidth = 0.2 + r() * 2;
          c.strokeStyle = r() < 0.4 ? "#f9c0841c" : "#25091822";
          c.beginPath();
          for (let q = 0; q < 520; q += 5) {
            const t = (knot - q) * 0.022;
            const wiggle = Math.sin(q * 0.03 + pos * 0.15) * 1.1 + (7 * Math.sin(pos * 0.14)) / (1 + t * t);
            c.lineTo(x + pos + wiggle + Math.sin(q * 0.009 + pos * 0.05) * 3, y + q);
          }
          c.stroke();
        }
        c.restore();
      }
    }
    noise(c, 12);
  });
}

function ring(c: Ctx, radius: number, width: number, color: string) {
  c.beginPath();
  c.arc(0, 0, radius, 0, tau);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

export function carpet() {
  return paint(1536, 1536, (c) => {
    c.translate(768, 768);
    const gold = "#d5a763",
      cream = "#edd4a0",
      rust = "#b45435",
      blue = "#133347",
      ink = "#102634";
    c.fillStyle = blue;
    c.fillRect(-770, -770, 1540, 1540);
    for (const [radius, w, col] of [
      [745, 46, ink],
      [756, 5, cream],
      [742, 9, gold],
      [717, 18, rust],
      [695, 7, cream],
      [610, 136, ink],
      [540, 5, gold],
      [520, 19, rust],
      [494, 6, gold],
      [464, 6, gold],
      [230, 25, rust],
      [198, 10, gold],
      [140, 9, cream],
      [60, 110, rust],
    ] as const)
      ring(c, radius, w, col);
    for (let i = 0; i < 64; i++) {
      c.rotate(tau / 64);
      c.strokeStyle = gold;
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(-33, 660);
      c.lineTo(0, 560);
      c.lineTo(33, 660);
      c.lineTo(0, 610);
      c.closePath();
      c.stroke();
      c.beginPath();
      c.moveTo(0, 685);
      c.lineTo(-18, 658);
      c.lineTo(0, 633);
      c.lineTo(18, 658);
      c.closePath();
      c.fillStyle = i % 2 ? rust : cream;
      c.fill();
    }
    for (let i = 0; i < 24; i++) {
      c.rotate(tau / 24);
      for (let j = -5; j <= 5; j++) {
        c.strokeStyle = j === 0 ? cream : i % 2 ? gold : "#b58350";
        c.lineWidth = j === 0 ? 9 : 4;
        c.beginPath();
        c.moveTo(0, 253);
        c.quadraticCurveTo(j * 2, 325, j * 11, 446 - Math.abs(j) * 9);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(0, 246);
      c.lineTo(-21, 280);
      c.lineTo(0, 322);
      c.lineTo(21, 280);
      c.closePath();
      c.fillStyle = rust;
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(0, 49);
      c.lineTo(19, 118);
      c.lineTo(0, 183);
      c.lineTo(-19, 118);
      c.closePath();
      c.fillStyle = gold;
      c.fill();
      c.stroke();
      ring(c, 482, 1, cream);
    }
    for (let j = 0; j < 1536; j += 3) {
      c.fillStyle = "#fff4ad13";
      c.fillRect(j - 768, -768, 1, 1536);
      c.fillStyle = "#10111424";
      c.fillRect(-768, j - 768, 1536, 1);
    }
    noise(c, 46);
  });
}

export function brocade() {
  return paint(256, 256, (c) => {
    c.fillStyle = "#144343";
    c.fillRect(0, 0, 256, 256);
    c.lineWidth = 2;
    for (let y = 0; y <= 384; y += 64) {
      for (let x = -128; x <= 384; x += 128) {
        c.save();
        c.translate(x + (y % 128 ? 64 : 0), y);
        c.fillStyle = "#174548";
        c.strokeStyle = "#a6844c";
        c.beginPath();
        c.arc(0, 0, 64, Math.PI, 2 * Math.PI);
        c.lineTo(0, 64);
        c.closePath();
        c.fill();
        c.stroke();
        for (let i = -7; i <= 7; i++) {
          c.strokeStyle = "#927947";
          c.lineWidth = i === 0 ? 4 : 1.25;
          c.beginPath();
          c.moveTo(0, 62);
          c.lineTo(61 * Math.sin(i * 0.2), -61 * Math.cos(i * 0.2));
          c.stroke();
        }
        c.restore();
      }
    }
    noise(c, 24);
  });
}

export function fabric() {
  return paint(256, 256, (c) => {
    c.fillStyle = "#ece7df";
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 256; i += 3) {
      c.fillStyle = "#62443d21";
      c.fillRect(0, i, 256, 1);
      c.fillStyle = "#fff8edb3";
      c.fillRect(i, 0, 1, 256);
    }
    noise(c, 23);
  });
}

// Two distorted superposed Voronoi fields give the dancing network of refracted light.
export function caustics() {
  const r = random(45);
  const cells = 12;
  const dots = Array.from({ length: cells * cells }, () => [r(), r()]);
  return paint(512, 512, (c) => {
    const image = c.createImageData(512, 512);
    for (let j = 0; j < 512; j++)
      for (let i = 0; i < 512; i++) {
        const u = (i / 512) * tau,
          v = (j / 512) * tau;
        const x = (i / 512) * cells + 0.27 * Math.sin(v * 3 + Math.sin(u * 2)) + 0.1 * Math.cos(v * 7 + u * 3);
        const y = (j / 512) * cells + 0.38 * Math.cos(u * 3 + Math.sin(v * 4)) + 0.09 * Math.sin(v * 6 - u * 7);
        let m = 100,
          s = 100;
        for (let k = Math.floor(y) - 1; k <= Math.floor(y) + 1; k++)
          for (let h = Math.floor(x) - 1; h <= Math.floor(x) + 1; h++) {
            const [a, b] = dots[((k + cells) % cells) * cells + ((h + cells) % cells)];
            const d = (x - h - a) ** 2 + (y - k - b) ** 2;
            if (d < m) {
              s = m;
              m = d;
            } else if (d < s) s = d;
          }
        const value = 255 * Math.exp(-9 * (s - m));
        image.data.set([value, value, value, 255], (j * 512 + i) * 4);
      }
    c.putImageData(image, 0, 0);
  });
}

export function radial(soft = false) {
  return paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    const keys = soft ? [0.95, 0.83, 0.5, 0.17, 0.03, 0] : [1, 0.46, 0.16, 0.055, 0.015, 0];
    keys.forEach((a, i) => g.addColorStop(i / (keys.length - 1), `rgba(255,255,255,${a})`));
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}

export function dial() {
  return paint(512, 512, (c) => {
    c.translate(256, 256);
    c.fillStyle = "#12252b";
    c.fillRect(-256, -256, 512, 512);
    ring(c, 234, 4, "#d8ae69");
    ring(c, 220, 1, "#d8ae69");
    ring(c, 139, 1, "#d8ae69");
    c.fillStyle = "#ffe8af";
    for (let i = 0; i < 60; i++) {
      c.rotate(tau / 60);
      c.fillRect(-2, -218, 4, i % 5 === 0 ? 23 : 9);
    }
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "32px Georgia, serif";
    for (let i = 0; i < 12; i++)
      c.fillText(String(i || 12), Math.sin((tau * i) / 12) * 173, -Math.cos((tau * i) / 12) * 173);
    c.font = "italic 23px Georgia, serif";
    c.fillText("The Blue Hour", 0, 61);
    c.font = "14px Georgia, serif";
    c.fillText("D E C   3 1", 0, 87);
    noise(c, 12);
  });
}
