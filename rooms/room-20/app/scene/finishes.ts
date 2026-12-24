import * as T from "three";
import { basic, gradient, mat, paint, seed, tau } from "./craft";

function noise(c: CanvasRenderingContext2D, w: number, h: number, rng: () => number, amount: number) {
  const img = c.getImageData(0, 0, w, h);
  const a = img.data;
  for (let i = 0; i < a.length; i += 4) {
    const n = (rng() - 0.5) * amount;
    a[i] += n;
    a[i + 1] += n;
    a[i + 2] += n;
  }
  c.putImageData(img, 0, 0);
}

function woodGrain() {
  return paint(1024, (c, n) => {
    const rng = seed(33);
    c.fillStyle = "#a7552d";
    c.fillRect(0, 0, n, n);
    for (let i = 0; i < 4500; i++) {
      const offset = rng() * n,
        w = rng() ** 6;
      c.lineWidth = 0.4 + w * 7;
      c.strokeStyle =
        rng() < 0.47
          ? "rgba(255,193,118," + (0.04 + rng() * 0.1) + ")"
          : "rgba(43,13,6," + (0.05 + rng() * 0.17) + ")";
      c.beginPath();
      const phase = rng() * tau;
      for (let y = 0; y <= n; y += 8) {
        const x =
          offset +
          5 * Math.sin((tau * y) / n + offset * 0.043) +
          3 * Math.sin((2 * tau * y) / n + phase) +
          6 * Math.sin(((tau * y) / n) * 3 + offset * 0.015);
        c.lineTo(x, y);
      }
      c.stroke();
    }
    noise(c, n, n, rng, 13);
  });
}

function weave() {
  return paint(256, (c, n) => {
    c.fillStyle = "#eee9e3";
    c.fillRect(0, 0, n, n);
    for (let y = 0; y < n; y += 4)
      for (let x = 0; x < n; x += 4) {
        c.fillStyle = "#e0dbd7";
        c.fillRect(x, y, 2, 2);
        c.fillStyle = "#ffffff";
        c.fillRect(x + 2, y + 2, 2, 2);
      }
    noise(c, n, n, seed(19), 38);
  });
}

function carpet() {
  return paint(1024, (c, n) => {
    const rnd = seed(20);
    c.fillStyle = "#215557";
    c.fillRect(0, 0, n, n);
    const arc = (x: number, y: number, r: number, col: string, w: number) => {
      c.beginPath();
      c.arc(x, y, r, 0, tau);
      c.strokeStyle = col;
      c.lineWidth = w;
      c.stroke();
    };
    // Overlapping arcs of a scallop, woven into a round wool rug.
    for (let y = -60; y < 1150; y += 60) {
      for (let x = -100; x < 1200; x += 200) {
        const l = x + (y % 120 === 0 ? 100 : 0);
        c.beginPath();
        c.arc(l, y, 98, 0, tau);
        c.fillStyle = rnd() < 0.55 ? "#184749" : "#1d5052";
        c.fill();
        for (let j = 1; j <= 12; j++)
          arc(l, y, 8 * j, j === 12 ? "#bd935b" : j % 3 === 1 ? "#437273" : "#2a5a59", j === 12 ? 2.5 : 1.8);
      }
    }
    arc(512, 512, 480, "#15393b", 70);
    for (const r of [448, 452, 462, 495, 500, 509]) arc(512, 512, r, "#bd9767", r === 495 ? 4 : 2);
    for (let i = 0; i < 240; i++) {
      const a = (tau * i) / 240;
      c.beginPath();
      c.moveTo(512 + Math.cos(a) * 467, 512 + Math.sin(a) * 467);
      c.lineTo(512 + Math.cos(a + 0.015) * 489, 512 + Math.sin(a + 0.015) * 489);
      c.strokeStyle = "#b88c58";
      c.lineWidth = 3;
      c.stroke();
    }
    noise(c, n, n, rnd, 45);
  });
}

export function finishes() {
  const wood = woodGrain(),
    fabric = weave();
  fabric.repeat.set(5, 5);
  const cloth = (color: number) => {
    const m = mat(color, 0.9, 0, fabric);
    m.bumpMap = fabric;
    m.bumpScale = 0.009;
    m.side = T.DoubleSide;
    return m;
  };
  const timber = (color: number) => {
    const m = mat(color, 0.39, 0.06, wood);
    m.bumpMap = wood;
    m.bumpScale = 0.006;
    return m;
  };
  const rug = carpet();
  const wool = mat(0xffffff, 0.98, 0, rug);
  wool.bumpMap = rug;
  wool.bumpScale = 0.013;
  const bulb = basic(0xffeac0),
    led = basic(0xffc371),
    white = basic(0xfff6d7);
  return {
    timber,
    cloth,
    wood: timber(0xf0cfa7),
    walnut: timber(0x986953),
    dark: timber(0x603b31),
    black: mat(0x120f14, 0.38),
    iron: mat(0x172128, 0.29, 0.55),
    brass: mat(0xe6ae62, 0.275, 0.8),
    patina: mat(0x82512b, 0.4, 0.73),
    pale: mat(0xffdb91, 0.25, 0.66),
    cream: cloth(0xffeac7),
    linen: cloth(0xfff9e7),
    velvet: cloth(0x0e5157),
    ocean: cloth(0x147779),
    orange: cloth(0xc96132),
    gold: cloth(0xe7ad56),
    seam: cloth(0xcbac81),
    marble: mat(0xf4d8aa, 0.23, 0.13),
    deep: mat(0x072d35, 0.29, 0.24),
    ceramic: mat(0x237f81, 0.21, 0.17),
    jade: mat(0x154d46, 0.46),
    bulb,
    led,
    white,
    wool,
    halo: gradient([1, 0.62, 0.28, 0.12, 0.05, 0.018, 0]),
    shadow: gradient([1, 1, 0.96, 0.8, 0.45, 0.13, 0]),
  };
}
export type Finish = ReturnType<typeof finishes>;

// Procedural light tent reflected in polished metal and lacquer.
export function roomReflections() {
  const t = paint(
    512,
    (c, n) => {
      const back = c.createLinearGradient(0, 0, 0, 256);
      back.addColorStop(0, "#311f1a");
      back.addColorStop(0.4, "#deb889");
      back.addColorStop(0.5, "#7d7875");
      back.addColorStop(0.56, "#44342a");
      back.addColorStop(1, "#795533");
      c.fillStyle = back;
      c.fillRect(0, 0, n, 256);
      c.fillStyle = "#83d8ed";
      c.fillRect(56, 98, 135, 46);
      for (const x of [34, 209, 233, 347, 412, 473]) {
        c.fillStyle = "#110809";
        c.fillRect(x - 9, 40, 28, 142);
        c.fillStyle = "#fff4c7";
        c.fillRect(x, 74, 9, 69);
      }
      c.fillStyle = "#ffde89";
      c.fillRect(0, 58, n, 5);
    },
    256,
  );
  t.mapping = T.EquirectangularReflectionMapping;
  return t;
}
