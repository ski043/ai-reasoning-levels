import * as T from "three";

export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
export function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d")!);
  const tex = new T.CanvasTexture(el);
  tex.anisotropy = 4;
  return tex;
}

export function skyArt() {
  const rand = random(163);
  return paint(4096, 2048, (c) => {
    c.scale(2, 2);
    const g = c.createLinearGradient(0, 0, 0, 1024);
    for (const [y, color] of [
      [0, "#020420"],
      [0.23, "#071034"],
      [0.41, "#0a305b"],
      [0.54, "#427FA1"],
      [0.6, "#f1b7a1"],
      [1, "#162f49"],
    ] as const)
      g.addColorStop(y, color);
    c.fillStyle = g;
    c.fillRect(0, 0, 2048, 1024);
    function glow(x: number, y: number, r: number, tint: string) {
      const light = c.createRadialGradient(x, y, 0, x, y, r);
      light.addColorStop(0, tint);
      light.addColorStop(1, tint.slice(0, 7) + "00");
      c.fillStyle = light;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    c.globalCompositeOperation = "lighter";
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 2048; i++) {
        const x = i - 1024;
        const y =
          360 +
          Math.sin(x * 0.006 + j * 2) * 76 +
          Math.sin(0.014 * x + j) * 27 +
          Math.sin(0.027 * x) * 7 +
          j * 41;
        const op =
          (0.6 + 0.34 * Math.sin(x * 0.017 + j * 2) + 0.06 * Math.cos(x * 0.19)) * (0.77 + rand() * 0.23);
        const col = j === 1 ? "62ffcb" : j === 0 ? "37dfee" : "6580ff";
        const grad = c.createLinearGradient(0, y + 23, 0, y - 185 - rand() * 32);
        grad.addColorStop(0, "#" + col + "00");
        grad.addColorStop(0.13, "#" + col + "95");
        grad.addColorStop(0.27, "#" + col + "70");
        grad.addColorStop(0.56, "#" + col + "30");
        grad.addColorStop(1, "#" + col + "00");
        c.globalAlpha = op;
        c.fillStyle = grad;
        c.setTransform(2, 0, 0.32, 2, 2 * i - 0.16 * y * 2, 0);
        c.fillRect(0, y - 222, 1.35, 246);
      }
      c.setTransform(2, 0, 0, 2, 0, 0);
    }
    c.globalAlpha = 1;
    for (let i = 0; i < 4800; i++) {
      const x = rand() * 2048,
        y = rand() * 575,
        s = Math.pow(rand(), 7) * 1.2 + 0.25;
      c.globalAlpha = rand() * 0.7 + 0.3;
      c.fillStyle = "#eefbff";
      c.beginPath();
      c.arc(x, y, s, 0, 7);
      c.fill();
      if (s > 1.36) {
        glow(x, y, 6, "#9cefffaa");
        c.fillRect(x - 0.3, y - 4, 0.6, 8);
        c.fillRect(x - 3, y - 0.25, 6, 0.5);
      }
    }
    c.globalAlpha = 1;
    glow(1114, 384, 116, "#a7dcff8f");
    glow(1114, 384, 49, "#ffedadbf");
    c.globalCompositeOperation = "source-over";
    c.fillStyle = "#fffae1";
    c.beginPath();
    c.arc(1114, 384, 25, 0, 7);
    c.fill();
    function ridge(points: number[][], color: string, snow: string, shade: string, variation: number) {
      const p: number[][] = [];
      function split(x: number, y: number, X: number, Y: number, a: number) {
        if (X - x < 2) {
          p.push([x, y]);
          return;
        }
        const mid = (y + Y) * 0.5 + (rand() - 0.5) * a;
        split(x, y, (x + X) / 2, mid, a * 0.64);
        split((x + X) / 2, mid, X, Y, a * 0.64);
      }
      for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i - 1],
          [X, Y] = points[i];
        split(x, y, X, Y, variation);
      }
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, 1024);
      p.forEach(([x, y]) => c.lineTo(x, y));
      c.lineTo(2048, 1024);
      c.fill();
      for (let i = 1; i < p.length - 9; i++) {
        const [x, y] = p[i],
          length = rand() * 40 + 11;
        c.fillStyle = p[i + 8][1] < y ? snow : shade;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(p[i + 1][0] + 0.8, p[i + 1][1]);
        c.lineTo(x - length * 0.42, y + length);
        c.lineTo(x - 4, y + 8);
        c.fill();
      }
    }
    ridge(
      [
        [0, 550],
        [700, 492],
        [790, 537],
        [891, 453],
        [974, 544],
        [1040, 489],
        [1090, 529],
        [1160, 467],
        [1240, 535],
        [1430, 452],
        [2048, 536],
      ],
      "#385785",
      "#c3e9ff",
      "#728eb7",
      33,
    );
    ridge(
      [
        [0, 610],
        [650, 470],
        [813, 579],
        [902, 545],
        [943, 571],
        [1002, 536],
        [1086, 592],
        [1214, 503],
        [1310, 564],
        [1520, 496],
        [2048, 622],
      ],
      "#223f6a",
      "#86b1d4",
      "#4b6992",
      28,
    );
    function pine(x: number, y: number, h: number, lit: boolean) {
      c.fillStyle = lit ? "#0c233e" : "#173153";
      c.beginPath();
      c.moveTo(x, y - h);
      for (let s = 1; s >= -1; s -= 2) {
        for (let i = 1; i <= 7; i++) {
          const j = s === 1 ? i : 8 - i;
          c.lineTo(x + s * h * 0.021 * j, y - h + h * j * 0.139);
          c.lineTo(x + s * h * 0.009 * j, y - h + h * j * 0.139);
        }
      }
      c.fill();
      if (lit) {
        c.fillStyle = "#51749a";
        for (let i = 2; i < 8; i++) {
          c.beginPath();
          c.moveTo(x, y - h + h * i * 0.12 - 0.12 * h);
          c.lineTo(x - h * 0.019 * i, y - h + h * i * 0.139);
          c.lineTo(x, y - h + h * i * 0.129 - 0.04 * h);
          c.fill();
        }
      }
    }
    for (let i = 0; i < 1400; i++) {
      const x = rand() * 2048;
      pine(x, 622 + rand() * 30 + Math.cos(x * 0.013) * 20, rand() * 45 + 8, false);
    }
    const drift = (base: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, 1024);
      for (let x = 0; x < 2052; x += 4)
        c.lineTo(x, base + Math.sin(x * 0.011 + base) * 14 + Math.cos(x * 0.023) * 7);
      c.lineTo(2048, 1024);
      c.fill();
    };
    drift(623, "#7499c5");
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 36; i++) {
        const x = 700 + rand() * 656,
          y = 632 + j * 29 + Math.sin(x * 0.017) * 12 + rand() * 9;
        const w = 8 + rand() * 14 + j * 3;
        c.fillStyle = "#203553";
        c.fillRect(x, y - w * 0.5, w, w * 0.5);
        c.fillStyle = "#0c223c";
        c.beginPath();
        c.moveTo(x - 2, y - w * 0.5);
        c.lineTo(x + w * 0.36, y - w);
        c.lineTo(x + w * 0.7, y - w * 0.5);
        c.fill();
        c.fillStyle = "#bddbfc";
        c.beginPath();
        c.moveTo(x + w * 0.3, y - w);
        c.lineTo(x + w * 0.84, y - w);
        c.lineTo(x + w * 1.15, y - 0.47 * w);
        c.lineTo(x + w * 0.6, y - 0.47 * w);
        c.fill();
        for (let k = 0; k < 3; k++) {
          glow(x + w * (0.18 + k * 0.3), y - w * 0.26, 8, "#ffac4688");
          c.fillStyle = "#ffdb93";
          c.fillRect(x + w * (0.13 + k * 0.3), y - w * 0.34, w * 0.1, w * 0.15);
        }
        if (i % 2 === 0) pine(x - 6, y, 30 + rand() * 48, true);
      }
      drift(650 + j * 30, ["#617da9", "#8faed5", "#43638d"][j]);
    }
    for (let i = 0; i < 210; i++) {
      const x = 650 + rand() * 780;
      pine(x, 778 + rand() * 120, 40 + rand() * 140 + Math.min(120, Math.abs(x - 1024) * 0.35), true);
    }
    drift(830, "#91acd0");
  });
}

export function grain() {
  const rand = random(19);
  const tex = paint(512, 512, (c) => {
    c.fillStyle = "#aaaaaa";
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2000; i++) {
      c.strokeStyle = rand() > 0.48 ? "#ffffff16" : "#33110019";
      c.lineWidth = rand() * 1.7 + 0.2;
      const y = rand() * 512;
      c.beginPath();
      c.moveTo(0, y);
      for (let x = 0; x <= 512; x += 4)
        c.lineTo(
          x,
          y + 3 * Math.sin(x * 0.0245 + y * 0.05) + Math.sin(x * 0.061 + y * 0.22) + rand() * 0.6,
        );
      c.stroke();
    }
    const im = c.getImageData(0, 0, 512, 512);
    for (let i = 0; i < im.data.length; i += 4) {
      im.data[i + 1] = rand() * 255;
      im.data[i + 2] = ((i / 4) % 2 === 0 ? 155 : 80) + rand() * 50;
    }
    c.putImageData(im, 0, 0);
  });
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

export function textile(kind: "rug" | "throw" | "cushion" | "print") {
  return paint(1024, 1024, (c) => {
    const gold = "#f4ca83",
      cream = "#ffeed0",
      red = "#9b1e27",
      teal = "#143c41";
    function star(x: number, y: number, r: number, col: string, n = 8) {
      c.fillStyle = col;
      c.beginPath();
      for (let i = 0; i < 2 * n; i++) {
        const a = (Math.PI * i) / n,
          s = r * (i % 2 ? 0.36 : 1);
        c.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
      }
      c.fill();
    }
    function circle(r: number, col: string) {
      c.fillStyle = col;
      c.beginPath();
      c.arc(512, 512, r, 0, 7);
      c.fill();
    }
    c.fillStyle = kind === "throw" ? red : teal;
    c.fillRect(0, 0, 1024, 1024);
    if (kind === "rug") {
      [red, gold, red, teal, gold, teal, red, cream, red, teal, red].forEach((col, i) =>
        circle([512, 505, 500, 484, 476, 472, 411, 400, 395, 373, 366][i], col),
      );
      for (let j = 0; j < 64; j++) {
        const a = (j * Math.PI) / 32;
        c.save();
        c.translate(512, 512);
        c.rotate(a);
        star(0, 442, 20, j % 2 ? gold : cream, j % 2 ? 4 : 8);
        star(0, 384, 6, gold, 4);
        if (j % 2) star(0, 321, 30, gold, 4);
        if (j % 4 === 0) {
          star(0, 271, 48, teal);
          star(0, 271, 33, cream);
          star(0, 271, 21, red);
        }
        c.restore();
      }
      star(512, 512, 344, gold, 16);
      star(512, 512, 330, teal, 16);
      star(512, 512, 242, gold);
      star(512, 512, 225, red);
      star(512, 512, 169, cream);
      star(512, 512, 146, teal);
      star(512, 512, 106, gold);
      star(512, 512, 86, red);
    } else if (kind === "throw") {
      for (let j = 0; j < 5; j++) {
        c.save();
        c.translate(0, 102 + j * 205);
        for (const y of [-81, -72, 70, 79]) {
          c.fillStyle = cream;
          c.fillRect(0, y, 1024, 4);
        }
        for (let i = 0; i < 16; i++) {
          star(32 + i * 64, 0, 30, cream, 4);
          star(32 + i * 64, 0, 16, red, 4);
          star(i * 64, 44, 11, gold, 4);
          star(i * 64, -44, 11, gold, 4);
        }
        c.restore();
      }
    } else if (kind === "print") {
      c.drawImage(skyArt().image as HTMLCanvasElement, 1200, 249, 1690, 1690, 0, 0, 1024, 1024);
      c.fillStyle = teal;
      c.fillRect(0, 755, 1024, 300);
      c.fillStyle = cream;
      c.textAlign = "center";
      c.font = "86px Georgia";
      c.fillText("S O L S T I C E", 512, 869);
      c.font = "34px Georgia";
      c.fillText("T H E   N O R T H E R N   A L P S", 512, 952);
    } else {
      c.strokeStyle = gold;
      c.lineWidth = 15;
      c.strokeRect(55, 55, 914, 914);
      star(512, 512, 399, gold);
      star(512, 512, 323, teal);
      star(512, 512, 279, cream);
      for (let i = 0; i < 4; i++) star(i % 2 ? 224 : 800, i < 2 ? 224 : 800, 72, gold, 4);
    }
    const data = c.getImageData(0, 0, 1024, 1024),
      rand = random(5);
    for (let i = 0; i < data.data.length; i += 4) {
      const v = rand() * 31 - 20 + (i % 12 === 0 ? 10 : 0);
      for (let k = 0; k < 3; k++) data.data[i + k] += v;
    }
  });
}
