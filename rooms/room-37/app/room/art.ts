import * as T from "three";

export const tau = Math.PI * 2;
export function random(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
}

type Pen = CanvasRenderingContext2D;
export function paint(width: number, height: number, draw: (c: Pen) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function grain(c: Pen, amount: number) {
  const { width: w, height: h } = c.canvas;
  const data = c.getImageData(0, 0, w, h);
  const rand = random(783);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = (rand() - 0.5) * amount;
    for (let j = 0; j < 3; j++) data.data[i + j] += v;
  }
  c.putImageData(data, 0, 0);
}
function circle(c: Pen, x: number, y: number, r: number, color: string) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fillStyle = color;
  c.fill();
}
function polygon(c: Pen, pts: number[], color: string) {
  c.beginPath();
  for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
  c.fillStyle = color;
  c.fill();
}
function halo(c: Pen, x: number, y: number, radius: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, color);
  g.addColorStop(1, "transparent");
  c.fillStyle = g;
  c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

export function timber() {
  return paint(1024, 256, (c) => {
    const r = random(828);
    c.fillStyle = "#d39463";
    c.fillRect(0, 0, 1024, 256);
    for (let j = 0; j < 1800; j++) {
      const start = r() * 1130 - 340,
        y = r() * 270 - 8;
      c.strokeStyle = j % 3 ? "rgba(59,20,8,.12)" : "rgba(255,210,136,.19)";
      c.lineWidth = r() ** 4 * 4 + 0.25;
      c.beginPath();
      for (let x = start; x < start + 400; x += 10)
        c.lineTo(
          x,
          y + Math.sin(x * 0.009 + y * 0.02) * 4 + Math.cos(x * 0.024 + y * 0.072) * 1.5 + r() * 0.78,
        );
      c.stroke();
    }
    grain(c, 18);
  });
}

export function star(c: Pen, x: number, y: number, r: number, n: number, color: string, ratio = 0.37) {
  const p: number[] = [];
  for (let i = 0; i < 2 * n; i++) {
    const a = (i * Math.PI) / n,
      d = i % 2 ? r * ratio : r;
    p.push(x + d * Math.sin(a), y - d * Math.cos(a));
  }
  polygon(c, p, color);
}
export function wallpaper() {
  return paint(256, 256, (c) => {
    c.fillStyle = "#25494a";
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = "#577066";
    c.lineWidth = 2;
    for (let y = 0; y <= 256; y += 128)
      for (let x = y === 128 ? 64 : 0; x <= 256; x += 128) {
        c.beginPath();
        c.moveTo(x - 64, y);
        c.lineTo(x, y - 128);
        c.lineTo(x + 64, y);
        c.lineTo(x, y + 128);
        c.closePath();
        c.stroke();
        for (let i = 0; i < 4; i++) {
          c.save();
          c.translate(x, y);
          c.rotate((i * tau) / 4);
          c.beginPath();
          c.moveTo(0, -6);
          c.bezierCurveTo(15, -13, 6, -29, 0, -34);
          c.bezierCurveTo(-6, -29, -15, -13, 0, -6);
          c.stroke();
          c.restore();
        }
        star(c, x, y, 15, 4, "#ab9162", 0.26);
        circle(c, x, y + 51, 3, "#a88b59");
      }
    grain(c, 14);
  });
}

export function weave() {
  return paint(256, 256, (c) => {
    c.fillStyle = "#fafafa";
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 256; i += 4) {
      c.fillStyle = "#60454628";
      c.fillRect(0, i, 256, 1.35);
      c.fillRect(i, 0, 1.35, 256);
    }
    grain(c, 48);
  });
}

export function alpineFabric() {
  return paint(512, 512, (c) => {
    c.fillStyle = "#922332";
    c.fillRect(0, 0, 512, 512);
    const ivory = "#f8dbab",
      dark = "#432128";
    for (let y = 0; y < 512; y += 256) {
      for (const k of [0, 9, 17, 64, 72, 184, 192, 239, 247]) {
        c.fillStyle = ivory;
        c.fillRect(0, y + k - 2, 512, 4);
      }
      for (let x = 0; x < 512; x += 32) {
        for (const z of [y + 40, y + 216]) {
          polygon(c, [x, z - 14, x + 14, z, x, z + 14, x - 14, z], ivory);
          circle(c, x, z, 6, dark);
        }
      }
      for (let x = 0; x <= 512; x += 128) {
        star(c, x, 128 + y, 51, 8, ivory, 0.44);
        star(c, x, 128 + y, 24, 8, "#872331", 0.5);
        star(c, x + 64, 128 + y, 21, 4, ivory, 0.35);
        for (const sign of [-1, 1]) circle(c, x + 64, 128 + y + 36, 5, ivory);
      }
    }
    grain(c, 38);
  });
}

export function carpet() {
  return paint(1536, 1536, (c) => {
    const red = "#962532",
      wine = "#621924",
      blue = "#143641",
      gold = "#d19a55",
      ivory = "#f2cea0",
      teal = "#498079";
    const r = random(751);
    c.translate(768, 768);
    circle(c, 0, 0, 767, ivory);
    for (let i = 0; i < 2600; i++) {
      c.rotate(tau / 2600);
      c.fillStyle = r() < 0.5 ? "#bc8858" : "#733826";
      c.fillRect(0, 731, 1.4, 36);
    }
    const ring = (rad: number, tone: string) => circle(c, 0, 0, rad, tone);
    const repeat = (n: number, dist: number, f: (i: number) => void) => {
      c.save();
      for (let i = 0; i < n; i++) {
        c.rotate(tau / n);
        c.save();
        c.translate(0, dist);
        f(i);
        c.restore();
      }
      c.restore();
    };
    for (const [radius, col] of [
      [740, wine],
      [728, gold],
      [721, blue],
      [705, ivory],
      [699, red],
      [668, gold],
      [660, blue],
      [567, gold],
      [558, wine],
      [520, gold],
      [512, red],
      [502, wine],
      [495, red],
    ] as [number, string][])
      ring(radius, col);
    repeat(144, 683, () => {
      star(c, 0, 0, 15, 4, ivory, 0.5);
      circle(c, 0, 0, 4, blue);
    });
    repeat(60, 614, (i) => {
      star(c, 0, 0, 45, 8, gold, 0.6);
      star(c, 0, 0, 38, 8, i % 2 ? wine : teal, 0.55);
      star(c, 0, 0, 24, 8, ivory);
      circle(c, 0, 0, 8, red);
      star(c, 32, 30, 11, 4, ivory);
    });
    repeat(100, 540, () => star(c, 0, 0, 19, 6, ivory));
    repeat(24, 0, (i) => {
      polygon(c, [-35, 290, 0, 472, 35, 290, 0, 170], wine);
      star(c, 0, 427, 57, 6, gold, 0.48);
      star(c, 0, 427, 48, 6, i % 2 ? blue : wine, 0.48);
      star(c, 0, 427, 30, 8, ivory);
      star(c, 0, 331, 25, 4, gold);
      for (let j = 0; j < 7; j++) {
        circle(c, 40 + 9 * Math.sin(j * 0.5), 300 + j * 24, 5, ivory);
        star(c, -34, 375 + j * 16, 7, 4, teal);
      }
    });
    for (const [size, tone] of [
      [363, gold],
      [355, wine],
      [336, ivory],
      [324, blue],
      [228, gold],
      [218, red],
      [202, wine],
      [194, red],
      [117, ivory],
      [100, blue],
    ] as [number, string][])
      star(c, 0, 0, size, 12, tone, 0.73);
    repeat(12, 220, () => star(c, 0, 0, 58, 6, ivory, 0.35));
    repeat(12, 219, () => star(c, 0, 0, 39, 6, teal, 0.35));
    star(c, 0, 0, 73, 12, gold);
    circle(c, 0, 0, 24, wine);
    c.resetTransform();
    for (let i = 0; i < 1536; i += 3) {
      c.fillStyle = "#1a160f36";
      c.fillRect(0, i, 1536, 1);
    }
    grain(c, 35);
  });
}

export function clockDial() {
  return paint(768, 768, (c) => {
    const gold = "#edc17d";
    circle(c, 384, 384, 383, "#0c2026");
    c.translate(384, 384);
    for (const r of [365, 360, 323, 244, 237, 180, 176, 75]) {
      c.strokeStyle = gold;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(0, 0, r, 0, tau);
      c.stroke();
    }
    star(c, 0, 0, 214, 16, "#896834", 0.29);
    star(c, 0, 0, 164, 8, gold, 0.31);
    circle(c, 0, 0, 63, "#15272c");
    for (let i = 0; i < 60; i++) {
      c.fillStyle = gold;
      c.fillRect(-2, 329, i % 5 ? 3 : 7, i % 5 ? 12 : 24);
      c.rotate(tau / 60);
    }
    c.font = "bold 58px Georgia, serif";
    c.textAlign = "center";
    for (const digit of ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"]) {
      c.fillText(digit, 0, -260);
      c.rotate(tau / 12);
    }
    grain(c, 14);
  });
}

// A cut fir sprig, painted one needle at a time and layered in 3D.
export function fir() {
  return paint(256, 384, (c) => {
    const r = random(598);
    function stem(x: number, y: number, angle: number, len: number, width: number, shade: string) {
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      polygon(c, [-width, 0, 0, -len, width, 0], "#524326");
      for (let i = 0; i < len; i += 1.7) {
        const w = (1 - i / len) ** 0.42;
        for (const s of [-1, 1]) {
          c.strokeStyle = r() < 0.3 ? shade : r() < 0.5 ? "#2d6440" : "#16412a";
          c.lineWidth = 1 + r() * 2;
          c.beginPath();
          c.moveTo(0, -i);
          c.lineTo(s * (4 + r() * 18) * w, -i - 9 - r() * 18);
          c.stroke();
        }
      }
      c.restore();
    }
    stem(128, 384, 0, 351, 6, "#618041");
    for (let i = 0; i < 10; i++)
      for (const s of [-1, 1]) {
        stem(128, 365 - i * 32, s * (0.38 + r() * 0.45), 125 - i * 6 + r() * 15, 3, "#629155");
      }
  });
}

export function sky() {
  return paint(3072, 1536, (c) => {
    const r = random(9251),
      w = 3072,
      h = 1536;
    const grad = c.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#040b24");
    grad.addColorStop(0.27, "#102952");
    grad.addColorStop(0.51, "#577cb2");
    grad.addColorStop(0.63, "#edb3a1");
    grad.addColorStop(1, "#153349");
    c.fillStyle = grad;
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = "lighter";
    for (let j = 0; j < 3; j++)
      for (let x = 0; x < w; x += 2) {
        const y =
          475 +
          82 * Math.sin(x * 0.006 + j * 0.65) +
          56 * Math.sin(x * 0.01 + j * 0.4) +
          Math.sin(x * 0.023) * 12 -
          j * 80;
        const len = 260 + r() * 110 + 60 * Math.sin(x * 0.014);
        const g = c.createLinearGradient(x, y - len, x, y + 64);
        const intensity = 0.38 + 0.26 * Math.sin(x * 0.009) + r() * 0.25;
        g.addColorStop(0, "transparent");
        g.addColorStop(0.3, "#4944da22");
        g.addColorStop(0.79, j === 1 ? "#15948773" : "#20aa964c");
        g.addColorStop(0.84, "#3adaab66");
        g.addColorStop(1, "transparent");
        c.globalAlpha = intensity;
        c.fillStyle = g;
        c.fillRect(x, y - len, 2, len + 65);
      }
    c.globalAlpha = 1;
    for (let i = 0; i < 3000; i++) {
      const x = r() * w,
        y = r() * 920,
        rad = 0.25 + r() ** 6 * 2.1;
      circle(c, x, y, rad, "#fffdedcc");
      if (rad > 2.25) {
        halo(c, x, y, 15, "#badaff87");
        star(c, x, y, 8, 4, "white", 0.17);
      }
    }
    const mx = 1536,
      my = 487;
    halo(c, mx, my, 304, "#6cb7fcaa");
    halo(c, mx, my, 153, "#95ccfaaa");
    circle(c, mx, my, 70, "#fff5d7");
    c.globalCompositeOperation = "source-over";
    for (let i = 0; i < 140; i++) {
      const a = r() * tau,
        d = r() * 61;
      circle(c, mx + Math.cos(a) * d, my + Math.sin(a) * d, r() * 8, "#aeccdb37");
    }
    function ridge(xs: number[], base: string, snow: string, shade: string, depth: number) {
      const step = w / (xs.length - 1);
      const yAt = (x: number) => {
        const i = Math.floor(x / step);
        return xs[i] + (xs[i + 1] - xs[i]) * (x / step - i);
      };
      const pts: number[] = [0, h];
      for (let x = 0; x < w; x += 3)
        pts.push(x, yAt(x) + r() * 9 + Math.sin(x * 0.071) * 6 + Math.sin(x * 0.185) * 2);
      pts.push(w, h);
      polygon(c, pts, base);
      for (let x = 0; x < w - 3; x += 3) {
        const slope = yAt(x + 3) - yAt(x);
        const y = pts[3 + 2 * (x / 3)],
          length =
            (0.6 + r() * 0.4) * depth * (0.7 + 0.28 * Math.sin(x * 0.043) + 0.15 * Math.sin(x * 0.12));
        polygon(
          c,
          [x, y, x + 5, y + 2, x + length * (slope < 0 ? -0.83 : -0.29), y + length, x - 12, y + 16],
          slope < 0 ? snow : shade,
        );
      }
    }
    ridge(
      [
        778, 625, 744, 658, 764, 636, 728, 588, 652, 532, 681, 601, 692, 729, 676, 598, 636, 524, 641,
        559, 717, 613, 627, 761, 586, 715, 677,
      ],
      "#5875a1",
      "#c9def7",
      "#799ec1",
      105,
    );
    ridge(
      [
        854, 683, 795, 697, 641, 741, 625, 691, 558, 653, 693, 771, 821, 786, 722, 665, 596, 688, 646,
        757, 707, 670, 743, 798,
      ],
      "#365585",
      "#b3d2ed",
      "#597ebe",
      141,
    );
    function tree(x: number, y: number, s: number, col: string, snow: string) {
      c.fillStyle = col;
      c.fillRect(x - s * 0.019, y - s * 0.83, s * 0.038, s * 0.83);
      for (let i = 0; i < 10; i++) {
        const p = y - s + i * 0.082 * s,
          b = (i * 0.014 + 0.055) * s;
        polygon(c, [x, p, x - b, p + 0.22 * s, x, p + 0.18 * s, x + b, p + 0.21 * s], col);
        if (i % 2 === 0)
          polygon(
            c,
            [x, p, x - b * 0.85, p + 0.187 * s, x, p + 0.14 * s, x + 0.52 * b, p + 0.16 * s],
            snow,
          );
      }
    }
    for (let j = 0; j < 4; j++) {
      const base = 813 + j * 65;
      const slope = (x: number) => base + Math.sin(x * 0.005 + j * 1.4) * 48;
      const row: number[] = [0, h];
      for (let x = 0; x <= w; x += 6) row.push(x, slope(x));
      row.push(w, h);
      polygon(c, row, j < 2 ? "#6184b4" : "#82a1c8");
      for (let i = 0; i < 600; i++) {
        const x = r() * w;
        tree(x, slope(x) + 4, 14 + (j + 1) * r() * 23, j < 2 ? "#253f68" : "#132d4c", "#668aba");
      }
      for (let i = 0; i < 32; i++) {
        const x = r() * w,
          y = slope(x) + r() * 43,
          s = 12 + r() * 25;
        c.fillStyle = "#2a2d44";
        c.fillRect(x - s * 0.6, y - s * 0.54, s * 1.2, s * 0.54);
        polygon(
          c,
          [
            x - s * 0.74,
            y - s * 0.49,
            x - s * 0.3,
            y - s,
            x + s * 0.25,
            y - s,
            x + s * 0.75,
            y - s * 0.49,
          ],
          "#bcd8ff",
        );
        polygon(
          c,
          [x - s * 0.64, y - s * 0.5, x - s * 0.28, y - s * 0.88, x + s * 0.12, y - s * 0.5],
          "#292539",
        );
        halo(c, x, y, s * 1.6, "#ffd85f54");
        for (let k = -1; k <= 1; k++) {
          c.fillStyle = "#ffe598";
          c.fillRect(x + k * 0.37 * s - 2, y - 0.37 * s, s * 0.14, s * 0.21);
        }
      }
    }
    for (let i = 0; i < 250; i++) {
      const x = r() * w;
      tree(x, 1300 + r() * 330, 220 + r() * 285, "#0d233a", "#8cb1d5");
    }
    grain(c, 7);
  });
}
