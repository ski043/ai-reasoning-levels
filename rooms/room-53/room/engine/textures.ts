// Every picture in the room is painted here, on a canvas, when the page loads.

import { rng } from "../scene/geo.ts";

type Paint = (g: CanvasRenderingContext2D, w: number, h: number) => void;

const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';

function canvas(w: number, h: number, paint: Paint): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d")!, w, h);
  return c;
}

/** Smooth noise that repeats every `period` cells, in 0..1. */
function tileNoise(seed: number) {
  const rand = rng(seed);
  const table = Array.from({ length: 256 * 256 }, () => rand.next());
  return (x: number, y: number, px: number, py: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const at = (i: number, j: number) =>
      table[((((j % py) + py) % py) & 255) * 256 + ((((i % px) + px) % px) & 255)];
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/** Fill pixel by pixel from a function of (u, v) in 0..1. */
function pixels(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  colour: (u: number, v: number, x: number, y: number) => [number, number, number],
) {
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, gg, b] = colour(x / w, y / h, x, y);
      const i = (y * w + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = gg;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
}

/** Grey detail around mid grey (128 = leave the colour as it is). */
function detail(size: number, value: (u: number, v: number, x: number, y: number) => number) {
  return canvas(size, size, (g, w, h) => {
    pixels(g, w, h, (u, v, x, y) => {
      const k = Math.max(0, Math.min(255, value(u, v, x, y) * 128));
      return [k, k, k];
    });
  });
}

function wood(seed: number, base: [number, number, number], rings: number) {
  const n = tileNoise(seed);
  return (u: number, v: number, shift: number): [number, number, number] => {
    const wobble = n(u * 4, v * 3 + shift, 4, 3) * 1.6 + n(u * 16, v * 5, 16, 5) * 0.35;
    const ring = Math.sin((u * rings + wobble * 2.2 + shift) * Math.PI * 2);
    const streak = n(u * 90, v * 5 + shift * 3, 90, 5);
    const pore = n(u * 256, v * 60, 256, 60);
    const k = 0.82 + ring * 0.08 + (streak - 0.5) * 0.34 + (pore - 0.5) * 0.14;
    return [base[0] * k, base[1] * k, base[2] * k];
  };
}

const planks = () =>
  canvas(1024, 1024, (g, w, h) => {
    const rand = rng(11);
    const grain = wood(12, [148, 100, 62], 3);
    const count = 11;
    const boards = Array.from({ length: count }, () => ({
      tone: rand.range(0.72, 1.14),
      joint: rand.next(),
      shift: rand.range(0, 7),
    }));
    pixels(g, w, h, (u, v) => {
      const i = Math.floor(u * count);
      const board = boards[i];
      const local = u * count - i;
      const half = (v + board.joint) % 1;
      const piece = half < 0.5 ? 0 : 1;
      const c = grain(local * 0.33, v, board.shift + piece * 3.7);
      let k = board.tone * (piece ? 0.9 : 1.04);
      const gap = Math.min(local, 1 - local);
      if (gap < 0.012) k *= 0.32;
      else if (gap < 0.028) k *= 0.82;
      if (Math.min(Math.abs(half - 0.5), half, 1 - half) < 0.0016) k *= 0.35;
      return [c[0] * k, c[1] * k, c[2] * k];
    });
    // nail heads
    g.fillStyle = "rgba(25,15,8,0.75)";
    boards.forEach((b, i) => {
      for (const at of [(1.5 - b.joint) % 1, (1 - b.joint) % 1]) {
        for (const off of [0.22, 0.78]) {
          g.beginPath();
          g.arc(((i + off) / count) * w, ((at + 0.012) % 1) * h, 3, 0, Math.PI * 2);
          g.fill();
        }
      }
    });
  });

const plainWood = (seed: number, base: [number, number, number], rings: number) => () =>
  canvas(512, 512, (g, w, h) => {
    const grain = wood(seed, base, rings);
    pixels(g, w, h, (u, v) => grain(u, v, 0));
  });

const damask = () =>
  canvas(512, 512, (g, w, h) => {
    const n = tileNoise(31);
    pixels(g, w, h, (u, v) => {
      const k = 0.92 + (n(u * 128, v * 128, 128, 128) - 0.5) * 0.16 + (Math.sin(u * w * 1.3) > 0 ? 0.025 : -0.025);
      return [46 * k, 82 * k, 66 * k];
    });
    const motif = (cx: number, cy: number, s: number) => {
      g.save();
      g.translate(cx, cy);
      g.scale(s, s);
      g.fillStyle = "rgba(143,170,122,0.24)";
      for (const side of [1, -1]) {
        g.save();
        g.scale(side, 1);
        g.beginPath();
        g.moveTo(0, -112);
        g.bezierCurveTo(34, -82, 12, -58, 0, -48);
        g.bezierCurveTo(58, -76, 98, -40, 70, -8);
        g.bezierCurveTo(52, 10, 28, -4, 42, -20);
        g.bezierCurveTo(26, -26, 10, -8, 0, 6);
        g.bezierCurveTo(20, 16, 66, 14, 58, 52);
        g.bezierCurveTo(50, 84, 14, 76, 0, 52);
        g.fill();
        g.beginPath();
        g.ellipse(30, 82, 9, 24, 0.7, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      g.beginPath();
      g.ellipse(0, 26, 8, 22, 0, 0, Math.PI * 2);
      g.fill();
      for (const y of [-126, 98, 116]) {
        g.beginPath();
        g.arc(0, y, y === 98 ? 9 : 5, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    };
    for (const [x, y] of [[256, 256], [0, 0], [512, 0], [0, 512], [512, 512]]) motif(x, y, 1.15);
    for (const [x, y] of [[0, 256], [512, 256], [256, 0], [256, 512]]) motif(x, y, 0.42);
  });

const rug = () =>
  canvas(1024, 1024, (g, w) => {
    const c = w / 2;
    const disc = (r: number, fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      g.arc(c, c, r, 0, Math.PI * 2);
      g.fill();
    };
    const around = (count: number, r: number, draw: (i: number) => void) => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        g.save();
        g.translate(c + Math.cos(a) * r, c + Math.sin(a) * r);
        g.rotate(a + Math.PI / 2);
        draw(i);
        g.restore();
      }
    };
    const diamond = (s: number, fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      g.moveTo(0, -s);
      g.lineTo(s * 0.62, 0);
      g.lineTo(0, s);
      g.lineTo(-s * 0.62, 0);
      g.fill();
    };
    const petal = (l: number, width: number, fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      g.moveTo(0, -l);
      g.bezierCurveTo(width, -l * 0.3, width, l * 0.3, 0, l);
      g.bezierCurveTo(-width, l * 0.3, -width, -l * 0.3, 0, -l);
      g.fill();
    };
    g.fillStyle = "#5c1518";
    g.fillRect(0, 0, w, w);
    disc(512, "#d8c49a");
    disc(500, "#1b2744");
    disc(486, "#7d1d20");
    around(96, 470, (i) => diamond(11, i % 2 ? "#d8c49a" : "#1b2744"));
    disc(452, "#d0a958");
    disc(446, "#1b2744");
    around(36, 418, (i) => {
      petal(27, 19, i % 2 ? "#a32c2c" : "#d8c49a");
      petal(13, 8, "#1b2744");
    });
    around(36, 418, () => {
      g.translate(36, 0);
      diamond(9, "#6f8f62");
    });
    disc(386, "#d0a958");
    disc(380, "#8e2023");
    around(16, 316, () => {
      petal(52, 30, "#d8c49a");
      petal(36, 19, "#1b2744");
      petal(16, 9, "#c9793a");
    });
    around(32, 348, (i) => {
      if (i % 2) diamond(12, "#d8c49a");
    });
    around(16, 262, () => diamond(17, "#2e5a46"));
    disc(236, "#d8c49a");
    disc(226, "#1b2744");
    around(24, 196, (i) => petal(24, 13, i % 2 ? "#c9793a" : "#d8c49a"));
    disc(164, "#d0a958");
    disc(157, "#7d1d20");
    around(8, 96, () => {
      petal(66, 46, "#d8c49a");
      petal(50, 30, "#2e5a46");
      petal(26, 14, "#d0a958");
    });
    around(8, 126, () => {
      g.rotate(Math.PI);
    });
    disc(52, "#d8c49a");
    disc(40, "#a32c2c");
    around(8, 20, () => petal(16, 10, "#d0a958"));
    // woven pile
    const rand = rng(41);
    for (let i = 0; i < 70000; i++) {
      g.fillStyle = rand.next() < 0.5 ? "rgba(0,0,0,0.16)" : "rgba(255,230,200,0.09)";
      g.fillRect(rand.next() * w, rand.next() * w, 2, 4);
    }
  });

const plaid = () =>
  canvas(512, 512, (g, w) => {
    g.fillStyle = "#8c1c1f";
    g.fillRect(0, 0, w, w);
    const bands: [number, number, string][] = [
      [0, 92, "rgba(20,66,42,0.86)"],
      [116, 22, "rgba(18,26,52,0.8)"],
      [160, 8, "rgba(232,215,170,0.9)"],
      [262, 92, "rgba(20,66,42,0.86)"],
      [296, 9, "rgba(214,168,62,0.95)"],
      [396, 34, "rgba(18,26,52,0.72)"],
      [448, 6, "rgba(232,215,170,0.85)"],
    ];
    for (const [at, size, colour] of bands) {
      g.globalAlpha = 0.72;
      g.fillStyle = colour;
      g.fillRect(at, 0, size, w);
      g.fillRect(0, at, w, size);
    }
    g.globalAlpha = 1;
    g.lineWidth = 2;
    g.strokeStyle = "rgba(0,0,0,0.14)";
    for (let i = -w; i < w; i += 6) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + w, w);
      g.stroke();
    }
  });

function wrap(background: string, paint: (g: CanvasRenderingContext2D, w: number) => void) {
  return () =>
    canvas(256, 256, (g, w) => {
      g.fillStyle = background;
      g.fillRect(0, 0, w, w);
      paint(g, w);
    });
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, points = 5) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.fill();
}

const grid = (size: number, step: number, draw: (x: number, y: number, i: number) => void) => {
  let i = 0;
  for (let row = 0; row <= size / step; row++) {
    for (let col = 0; col <= size / step; col++) {
      draw(col * step + (row % 2 ? step / 2 : 0), row * step, i++);
    }
  }
};

function writeLines(
  g: CanvasRenderingContext2D,
  lines: [text: string, size: number, style?: string][],
  cx: number,
  top: number,
  leading = 1.34,
) {
  let y = top;
  for (const [text, size, style] of lines) {
    g.font = `${style ?? ""} ${size}px ${SERIF}`;
    g.textAlign = "center";
    g.fillText(text, cx, y);
    y += size * leading;
  }
}

function parchment(g: CanvasRenderingContext2D, w: number, h: number) {
  const n = tileNoise(61);
  pixels(g, w, h, (u, v) => {
    const k = 0.93 + n(u * 9, v * 9, 9, 9) * 0.1 + (n(u * 80, v * 80, 80, 80) - 0.5) * 0.05;
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const e = edge < 0.06 ? 0.86 + edge * 2.3 : 1;
    return [226 * k * e, 208 * k * e, 168 * k * e];
  });
}

function brassPlate(g: CanvasRenderingContext2D, w: number, h: number) {
  const n = tileNoise(71);
  pixels(g, w, h, (u, v) => {
    const k = 0.82 + n(u * 3, v * 120, 3, 120) * 0.3 + Math.sin(u * 4 + 1) * 0.07;
    return [196 * k, 152 * k, 74 * k];
  });
  g.strokeStyle = "rgba(60,38,8,0.75)";
  g.lineWidth = Math.max(2, h * 0.035);
  g.strokeRect(h * 0.09, h * 0.09, w - h * 0.18, h - h * 0.18);
}

/** A soft round glow. */
function halo(g: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string) {
  const glow = g.createRadialGradient(x, y, 0, x, y, r);
  glow.addColorStop(0, colour);
  glow.addColorStop(1, colour.replace(/[\d.]+\)$/, "0)"));
  g.fillStyle = glow;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Goes over a picture with little dabs of its own colours, like oil paint. */
function brushwork(g: CanvasRenderingContext2D, w: number, h: number, seed: number, strokes: number, size: number) {
  const source = g.getImageData(0, 0, w, h).data;
  const rand = rng(seed);
  const flow = tileNoise(seed + 1);
  g.lineCap = "round";
  for (let i = 0; i < strokes; i++) {
    const x = rand.next() * w;
    const y = rand.next() * h;
    const at = (Math.floor(y) * w + Math.floor(x)) * 4;
    const k = rand.range(0.86, 1.16);
    const a = flow((x / w) * 6, (y / h) * 6, 6, 6) * Math.PI * 2.4;
    const len = size * rand.range(0.7, 1.9);
    g.strokeStyle = `rgba(${source[at] * k},${source[at + 1] * k},${source[at + 2] * k},0.62)`;
    g.lineWidth = size * rand.range(0.45, 0.9);
    g.beginPath();
    g.moveTo(x - (Math.cos(a) * len) / 2, y - (Math.sin(a) * len) / 2);
    g.lineTo(x + (Math.cos(a) * len) / 2, y + (Math.sin(a) * len) / 2);
    g.stroke();
  }
}

const painters: Record<string, () => HTMLCanvasElement> = {
  planks,
  walnut: plainWood(21, [105, 68, 44], 5),
  oak: plainWood(23, [106, 74, 46], 4),
  damask,
  rug,
  plaid,

  // --- grey detail maps -----------------------------------------------------
  plaster: () => {
    const n = tileNoise(81);
    return detail(512, (u, v) => 0.93 + n(u * 7, v * 7, 7, 7) * 0.08 + n(u * 40, v * 40, 40, 40) * 0.04);
  },
  velvet: () => {
    const n = tileNoise(82);
    return detail(256, (u, v) => 0.66 + n(u * 5, v * 9, 5, 9) * 0.5 + n(u * 128, v * 128, 128, 128) * 0.2);
  },
  stone: () => {
    const n = tileNoise(83);
    return detail(512, (u, v) => {
      const speck = n(u * 160, v * 160, 160, 160);
      return 0.52 + n(u * 5, v * 5, 5, 5) * 0.5 + n(u * 22, v * 22, 22, 22) * 0.28 + (speck > 0.72 ? 0.2 : speck < 0.25 ? -0.18 : 0);
    });
  },
  bark: () => {
    const n = tileNoise(84);
    return detail(256, (u, v) => 0.4 + Math.pow(n(u * 34, v * 5, 34, 5), 2) * 1.4 + n(u * 90, v * 30, 90, 30) * 0.25);
  },
  linen: () => {
    const n = tileNoise(85);
    return detail(256, (u, v, x, y) => 0.9 + (x % 3 === 0 ? -0.05 : 0.03) + (y % 3 === 0 ? -0.05 : 0.03) + n(u * 20, v * 20, 20, 20) * 0.12);
  },
  knit: () =>
    detail(256, (u, v) => {
      const cols = 8;
      const a = (u * cols) % 1;
      const b = (v * 12 + Math.abs(a - 0.5) * 1.1) % 1;
      const stitch = Math.sin(a * Math.PI) * 0.65 + Math.sin(b * Math.PI) * 0.35;
      return 0.42 + stitch * 0.78;
    }),
  felt: () => {
    const n = tileNoise(86);
    return detail(128, (u, v) => 0.76 + n(u * 64, v * 64, 64, 64) * 0.34 + n(u * 16, v * 16, 16, 16) * 0.14);
  },
  paper: () => {
    const n = tileNoise(87);
    return detail(256, (u, v) => 0.92 + n(u * 90, v * 90, 90, 90) * 0.12 + n(u * 9, v * 9, 9, 9) * 0.05);
  },
  leather: () => {
    const n = tileNoise(88);
    return detail(256, (u, v) => {
      const crease = Math.abs(n(u * 26, v * 26, 26, 26) - 0.5);
      return 0.72 + Math.min(0.2, crease) * 1.4 + n(u * 6, v * 6, 6, 6) * 0.24;
    });
  },

  // --- things ---------------------------------------------------------------
  logend: () =>
    canvas(256, 256, (g, w) => {
      const n = tileNoise(89);
      pixels(g, w, w, (u, v) => {
        const d = Math.hypot(u - 0.5, v - 0.5) * 2;
        const ring = Math.sin((d * 13 + n(u * 7, v * 7, 7, 7) * 1.4) * Math.PI * 2);
        const k = 0.9 + ring * 0.17 - (d > 0.86 ? 0.5 : 0);
        return [182 * k, 134 * k, 84 * k];
      });
    }),
  wrapStars: wrap("#9b161b", (g, w) => {
    g.fillStyle = "#e9cf8a";
    grid(w, 64, (x, y, i) => star(g, x, y, i % 3 ? 9 : 15));
  }),
  wrapStripes: wrap("#1d5b3a", (g, w) => {
    for (let x = -w; x < w * 2; x += 46) {
      for (const [off, width, colour] of [[0, 14, "#e8dcc0"], [22, 4, "#c8a14a"]] as const) {
        g.strokeStyle = colour;
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(x + off, -10);
        g.lineTo(x + off - w, w + 10);
        g.stroke();
      }
    }
  }),
  wrapKraft: wrap("#a57b4b", (g, w) => {
    g.fillStyle = "#f2ead7";
    grid(w, 51.2, (x, y, i) => {
      if (i % 2) star(g, x, y, 11, 8);
      else {
        g.beginPath();
        g.arc(x, y, 3.5, 0, Math.PI * 2);
        g.fill();
      }
    });
  }),
  wrapDots: wrap("#1c2f66", (g, w) => {
    grid(w, 36.6, (x, y, i) => {
      g.fillStyle = i % 4 ? "#dfe6f4" : "#d9b15c";
      g.beginPath();
      g.arc(x, y, i % 4 ? 4 : 8, 0, Math.PI * 2);
      g.fill();
    });
  }),
  wrapTrees: wrap("#e6dbc0", (g, w) => {
    grid(w, 64, (x, y, i) => {
      g.fillStyle = i % 3 === 0 ? "#a5252a" : "#1f6b43";
      g.beginPath();
      g.moveTo(x, y - 20);
      g.lineTo(x + 14, y + 10);
      g.lineTo(x - 14, y + 10);
      g.fill();
      g.fillRect(x - 3, y + 10, 6, 7);
    });
  }),
  candy: () =>
    canvas(128, 128, (g, w) => {
      g.fillStyle = "#f4efe6";
      g.fillRect(0, 0, w, w);
      g.fillStyle = "#c3161c";
      for (let x = -w; x < w * 2; x += 64) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x + 30, 0);
        g.lineTo(x + 30 - w, w);
        g.lineTo(x - w, w);
        g.fill();
      }
    }),
  dial: () =>
    canvas(256, 256, (g, w) => {
      const c = w / 2;
      g.fillStyle = "#c8b27c";
      g.beginPath();
      g.arc(c, c, c, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#15130f";
      for (let i = 0; i < 10; i++) {
        const a = Math.PI * 0.1 + (i / 10) * Math.PI * 1.75;
        g.beginPath();
        g.arc(c + Math.cos(a) * 88, c + Math.sin(a) * 88, 22, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = "#f4ecd8";
      g.font = `bold 24px ${SERIF}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (let i = 0; i < 10; i++) {
        const a = Math.PI * 0.1 + (i / 10) * Math.PI * 1.75;
        g.fillText(String((10 - i) % 10), c + Math.cos(a) * 88, c + Math.sin(a) * 88);
      }
      g.fillStyle = "#efe6cf";
      g.beginPath();
      g.arc(c, c, 48, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#3a2410";
      writeLines(g, [["FRONT", 17], ["DESK", 17], ["· 0 ·", 15]], c, c - 16, 1.15);
    }),
  bookpage: () =>
    canvas(512, 384, (g, w, h) => {
      parchment(g, w, h);
      const rand = rng(91);
      g.strokeStyle = "rgba(90,70,140,0.28)";
      for (let y = 58; y < h - 20; y += 30) {
        g.beginPath();
        g.moveTo(24, y);
        g.lineTo(w - 24, y);
        g.stroke();
      }
      g.fillStyle = "#43301a";
      g.font = `italic 30px ${SERIF}`;
      g.textAlign = "center";
      g.fillText("Guests of Room 53", w * 0.5, 36);
      g.strokeStyle = "rgba(48,32,20,0.75)";
      g.lineWidth = 1.6;
      for (let y = 80; y < h - 30; y += 30) {
        let x = 34;
        const end = 120 + rand.next() * 330;
        g.beginPath();
        g.moveTo(x, y);
        while (x < end) {
          g.quadraticCurveTo(x + 4, y - 4 - rand.next() * 12, x + 8, y - rand.next() * 3);
          x += 8 + (rand.next() < 0.14 ? 12 : 0);
          g.moveTo(x, y);
        }
        g.stroke();
      }
    }),

  // --- pictures -------------------------------------------------------------
  paintingMountain: () =>
    canvas(512, 320, (g, w, h) => {
      const rand = rng(93);
      const sky = g.createLinearGradient(0, 0, 0, h * 0.8);
      sky.addColorStop(0, "#101c46");
      sky.addColorStop(0.55, "#4a5a98");
      sky.addColorStop(0.85, "#b98aa0");
      sky.addColorStop(1, "#f2bd84");
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);
      halo(g, 398, 68, 92, "rgba(255,240,200,0.5)");
      g.fillStyle = "#fdf4d2";
      g.beginPath();
      g.arc(398, 68, 25, 0, Math.PI * 2);
      g.fill();
      for (let i = 0; i < 110; i++) {
        g.globalAlpha = 0.3 + rand.next() * 0.7;
        g.fillRect(rand.next() * w, rand.next() * h * 0.45, 1.7, 1.7);
      }
      g.globalAlpha = 1;
      const peak = (x: number, y: number, half: number, lit: string, shade: string) => {
        g.fillStyle = shade;
        g.beginPath();
        g.moveTo(x - half, h * 0.86);
        g.lineTo(x, y);
        g.lineTo(x + half, h * 0.86);
        g.fill();
        g.fillStyle = lit;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + half, h * 0.86);
        g.lineTo(x + half * 0.18, h * 0.86);
        g.lineTo(x + half * 0.2, y + (h - y) * 0.42);
        g.lineTo(x + half * 0.02, y + (h - y) * 0.3);
        g.closePath();
        g.fill();
      };
      peak(96, 108, 170, "#dfe3f6", "#7a84b4");
      peak(300, 76, 210, "#eef0fb", "#8890bd");
      peak(470, 140, 150, "#d4d9f0", "#6e78a8");
      const hill = (base: number, swell: number, colour: string, phase: number) => {
        g.fillStyle = colour;
        g.beginPath();
        g.moveTo(0, h);
        for (let x = 0; x <= w; x += 8) g.lineTo(x, base + Math.sin(x * 0.012 + phase) * swell);
        g.lineTo(w, h);
        g.fill();
      };
      hill(234, 18, "#aab6da", 1);
      const fir = (x: number, y: number, size: number, colour: string) => {
        g.fillStyle = colour;
        for (let k = 0; k < 3; k++) {
          const top = y - size * (2.3 - k * 0.55);
          g.beginPath();
          g.moveTo(x, top);
          g.lineTo(x + size * (0.42 + k * 0.18), top + size * 0.95);
          g.lineTo(x - size * (0.42 + k * 0.18), top + size * 0.95);
          g.fill();
        }
      };
      for (let i = 0; i < 34; i++) fir(rand.next() * w, 232 + rand.next() * 26, 8 + rand.next() * 9, "#2b4063");
      hill(272, 12, "#e9edf9", 3.4);
      // the cabin, with its window lit and its chimney going
      g.strokeStyle = "rgba(226,222,240,0.55)";
      g.lineWidth = 7;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(196, 228);
      g.bezierCurveTo(206, 206, 180, 196, 198, 172);
      g.stroke();
      g.fillStyle = "#4a2d1b";
      g.fillRect(142, 250, 68, 40);
      g.fillRect(190, 226, 12, 24);
      g.fillStyle = "#f6f7fd";
      g.beginPath();
      g.moveTo(130, 254);
      g.lineTo(176, 218);
      g.lineTo(222, 254);
      g.fill();
      halo(g, 162, 270, 34, "rgba(255,190,90,0.6)");
      g.fillStyle = "#ffd072";
      g.fillRect(154, 262, 16, 15);
      g.fillRect(182, 262, 15, 15);
      for (const [x, y, s] of [[46, 300, 30], [96, 306, 20], [330, 302, 24], [446, 310, 34], [486, 298, 22]]) fir(x, y, s, "#16283a");
      brushwork(g, w, h, 5, 5200, 7);
    }),
  paintingRoom: () =>
    canvas(512, 384, (g, w, h) => {
      // the room as somebody outside it sees it: a globe in two mittens
      const night = g.createRadialGradient(256, 170, 30, 256, 190, 330);
      night.addColorStop(0, "#3c4f8c");
      night.addColorStop(1, "#0c1026");
      g.fillStyle = night;
      g.fillRect(0, 0, w, h);
      const rand = rng(12);
      g.fillStyle = "#e9ecff";
      for (let i = 0; i < 150; i++) {
        g.globalAlpha = rand.range(0.15, 0.8);
        g.beginPath();
        g.arc(rand.next() * w, rand.next() * h, rand.range(0.6, 2.2), 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      halo(g, 256, 166, 170, "rgba(150,180,255,0.35)");
      // base
      g.fillStyle = "#6d4421";
      g.beginPath();
      g.moveTo(178, 258);
      g.lineTo(334, 258);
      g.lineTo(352, 296);
      g.lineTo(160, 296);
      g.fill();
      g.fillStyle = "#c9a14a";
      g.fillRect(176, 256, 160, 8);
      // glass
      const glass = g.createRadialGradient(222, 122, 10, 256, 160, 122);
      glass.addColorStop(0, "rgba(220,235,255,0.55)");
      glass.addColorStop(0.55, "rgba(90,120,190,0.35)");
      glass.addColorStop(1, "rgba(200,220,255,0.6)");
      g.fillStyle = glass;
      g.beginPath();
      g.arc(256, 160, 112, 0, Math.PI * 2);
      g.fill();
      // snow hill and the little room on it
      g.save();
      g.beginPath();
      g.arc(256, 160, 108, 0, Math.PI * 2);
      g.clip();
      g.fillStyle = "#eef1fb";
      g.beginPath();
      g.ellipse(256, 262, 150, 54, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#2e5b45";
      g.fillRect(202, 140, 108, 76);
      g.fillStyle = "#7a4a26";
      g.fillRect(202, 200, 108, 20);
      g.fillStyle = "#a3282c";
      g.beginPath();
      g.moveTo(190, 144);
      g.lineTo(256, 96);
      g.lineTo(322, 144);
      g.fill();
      g.fillStyle = "#f4f6fd";
      g.beginPath();
      g.moveTo(190, 144);
      g.lineTo(256, 96);
      g.lineTo(322, 144);
      g.lineTo(306, 140);
      g.lineTo(256, 108);
      g.lineTo(206, 140);
      g.fill();
      halo(g, 256, 172, 40, "rgba(255,196,100,0.75)");
      g.fillStyle = "#ffd27a";
      g.fillRect(236, 156, 40, 32);
      g.fillStyle = "#4a2c16";
      g.fillRect(254, 156, 4, 32);
      g.fillRect(236, 170, 40, 4);
      g.fillStyle = "#1f6b3c";
      g.beginPath();
      g.moveTo(178, 162);
      g.lineTo(196, 226);
      g.lineTo(160, 226);
      g.fill();
      g.fillStyle = "#f5c451";
      star(g, 178, 160, 8);
      g.fillStyle = "#fff";
      for (let i = 0; i < 60; i++) {
        g.beginPath();
        g.arc(256 + rand.range(-105, 105), 160 + rand.range(-105, 70), rand.range(0.8, 2.4), 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
      g.strokeStyle = "rgba(255,255,255,0.75)";
      g.lineWidth = 7;
      g.lineCap = "round";
      g.beginPath();
      g.arc(256, 160, 98, Math.PI * 1.08, Math.PI * 1.38);
      g.stroke();
      // two very large mittens
      for (const side of [-1, 1]) {
        g.save();
        g.translate(256 + side * 122, 286);
        g.scale(-side, 1);
        g.fillStyle = "#a8202c";
        g.beginPath();
        g.ellipse(0, 8, 52, 38, -0.35, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.ellipse(30, -30, 17, 28, 0.75, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#f2ead8";
        g.fillRect(-72, 12, 34, 52);
        g.restore();
      }
      brushwork(g, w, h, 17, 4200, 6);
      g.fillStyle = "#e2c384";
      g.font = `italic 24px ${SERIF}`;
      g.textAlign = "center";
      g.fillText("Room 53, from outside", w / 2, h - 16);
    }),
  paintingPorter: () =>
    canvas(384, 512, (g, w, h) => {
      const back = g.createRadialGradient(130, 190, 20, 190, 260, 370);
      back.addColorStop(0, "#9a6a34");
      back.addColorStop(0.55, "#4a2c18");
      back.addColorStop(1, "#160d09");
      g.fillStyle = back;
      g.fillRect(0, 0, w, h);
      const oval = (x: number, y: number, rx: number, ry: number, colour: string | CanvasGradient, turn = 0) => {
        g.fillStyle = colour;
        g.beginPath();
        g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
        g.fill();
      };
      // coat
      const coat = g.createLinearGradient(60, 0, 330, 0);
      coat.addColorStop(0, "#2c3a6e");
      coat.addColorStop(0.5, "#182349");
      coat.addColorStop(1, "#0b1029");
      g.fillStyle = coat;
      g.beginPath();
      g.moveTo(44, h);
      g.bezierCurveTo(56, 320, 122, 284, 192, 284);
      g.bezierCurveTo(266, 284, 332, 322, 344, h);
      g.fill();
      // ears, face
      oval(134, 216, 12, 18, "#c98a66");
      oval(254, 216, 12, 18, "#a86f52");
      const skin = g.createRadialGradient(166, 186, 8, 196, 216, 84);
      skin.addColorStop(0, "#f6cba6");
      skin.addColorStop(0.7, "#d99c76");
      skin.addColorStop(1, "#9c6448");
      oval(194, 214, 60, 70, skin);
      oval(160, 232, 17, 12, "rgba(206,92,72,0.45)");
      oval(230, 232, 17, 12, "rgba(206,92,72,0.35)");
      // beard, moustache, brows
      const beard = g.createLinearGradient(140, 240, 250, 340);
      beard.addColorStop(0, "#fbf7ee");
      beard.addColorStop(1, "#b9b2a8");
      g.fillStyle = beard;
      g.beginPath();
      g.moveTo(136, 224);
      g.bezierCurveTo(128, 300, 158, 352, 196, 356);
      g.bezierCurveTo(236, 350, 262, 296, 254, 224);
      g.bezierCurveTo(236, 258, 156, 258, 136, 224);
      g.fill();
      oval(172, 254, 28, 13, "#fdfaf3", 0.3);
      oval(218, 254, 28, 13, "#ebe5da", -0.3);
      oval(195, 270, 13, 7, "#8d3f36");
      oval(196, 236, 15, 21, "#d8946e");
      oval(192, 232, 8, 13, "#efb793");
      for (const [x, tilt] of [[170, -0.16], [220, 0.16]]) {
        oval(x, 194, 19, 6, "#f1ece2", tilt);
        oval(x, 208, 9, 6.5, "#fbf6ee");
        oval(x + 1, 208, 5, 5.5, "#2a1a12");
        oval(x + 3, 206, 1.8, 1.8, "#fff");
      }
      // cap
      g.fillStyle = "#1b2752";
      g.beginPath();
      g.moveTo(130, 172);
      g.bezierCurveTo(118, 112, 160, 96, 196, 98);
      g.bezierCurveTo(240, 98, 272, 120, 258, 172);
      g.fill();
      g.fillStyle = "#c9a14a";
      g.fillRect(130, 154, 128, 14);
      g.fillStyle = "#0a0d1c";
      g.beginPath();
      g.ellipse(194, 172, 70, 13, 0, 0, Math.PI);
      g.fill();
      oval(194, 132, 17, 17, "#e2bd64");
      g.fillStyle = "#3a2708";
      g.font = `bold 19px ${SERIF}`;
      g.textAlign = "center";
      g.fillText("53", 194, 139);
      // collar, buttons and the lantern he keeps
      g.strokeStyle = "#c9a14a";
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(148, 338);
      g.lineTo(196, 392);
      g.lineTo(244, 338);
      g.stroke();
      for (const y of [414, 450]) oval(196, y, 8, 8, "#e2bd64");
      halo(g, 298, 392, 108, "rgba(255,178,70,0.7)");
      g.strokeStyle = "#1a1208";
      g.lineWidth = 6;
      g.beginPath();
      g.arc(298, 352, 18, Math.PI, 0);
      g.stroke();
      g.fillStyle = "#ffd782";
      g.fillRect(276, 362, 44, 56);
      g.strokeRect(276, 362, 44, 56);
      g.beginPath();
      g.moveTo(298, 362);
      g.lineTo(298, 418);
      g.stroke();
      g.fillStyle = "#1a1208";
      g.fillRect(268, 350, 60, 13);
      g.fillRect(268, 418, 60, 13);
      oval(296, 342, 18, 13, "#d99c76");
      brushwork(g, w, h, 29, 4600, 5);
      g.fillStyle = "#e2c384";
      g.font = `italic 26px ${SERIF}`;
      g.textAlign = "center";
      g.fillText("The Night Porter", w / 2, h - 14);
    }),
  clockface: () =>
    canvas(512, 512, (g, w) => {
      const c = w / 2;
      g.fillStyle = "#efe4c8";
      g.beginPath();
      g.arc(c, c, c, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#3a2410";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(c, c, 236, 0, Math.PI * 2);
      g.stroke();
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2;
        const long = i % 5 === 0 ? 22 : 9;
        g.lineWidth = i % 5 === 0 ? 6 : 2;
        g.beginPath();
        g.moveTo(c + Math.cos(a) * (232 - long), c + Math.sin(a) * (232 - long));
        g.lineTo(c + Math.cos(a) * 232, c + Math.sin(a) * 232);
        g.stroke();
      }
      g.fillStyle = "#24160a";
      g.font = `bold 50px ${SERIF}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
        const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
        g.fillText(n, c + Math.cos(a) * 172, c + Math.sin(a) * 172);
      });
    }),

  // --- signs ----------------------------------------------------------------
  plaque53: () =>
    canvas(320, 192, (g, w, h) => {
      brassPlate(g, w, h);
      g.fillStyle = "#3a2405";
      writeLines(g, [["53", 112, "bold"], ["SNOW GLOBE SUITE", 22]], w / 2, 118, 0.42);
    }),
  plaqueButton: () =>
    canvas(512, 160, (g, w, h) => {
      brassPlate(g, w, h);
      g.fillStyle = "#3a2405";
      writeLines(g, [["PLEASE DO NOT SHAKE", 38, "bold"], ["(the button does it for you)", 27, "italic"]], w / 2, 72, 1.45);
    }),
  deskSign: () =>
    canvas(512, 116, (g, w, h) => {
      brassPlate(g, w, h);
      g.fillStyle = "#3a2405";
      writeLines(g, [["RESERVATIONS", 54, "bold"]], w / 2, 77);
    }),
  noteCard: () =>
    canvas(512, 384, (g, w, h) => {
      parchment(g, w, h);
      g.fillStyle = "#3b2410";
      writeLines(
        g,
        [
          ["Welcome to Room 53", 40, "bold"],
          ["Every Christmas, the globe", 29, "italic"],
          ["shows this very room.", 29, "italic"],
          ["Do wave to whoever is in it.", 29, "italic"],
          ["Please do not shake it.", 29, "italic"],
          ["— the Night Porter", 25],
        ],
        w / 2,
        72,
        1.62,
      );
    }),
  santaNote: () =>
    canvas(384, 300, (g, w, h) => {
      parchment(g, w, h);
      g.fillStyle = "#7a1418";
      writeLines(
        g,
        [["Dear Santa,", 40, "italic"], ["cookies for you,", 30], ["a carrot for the", 30], ["one with the nose.", 30], ["x  Room 53", 30, "italic"]],
        w / 2,
        64,
      );
    }),
};

/** The wall calendar: the next five weeks, with the taken nights struck out. */
export function paintCalendar(
  target: HTMLCanvasElement,
  nights: { date: string; available: boolean }[] | null,
): void {
  const g = target.getContext("2d")!;
  const { width: w, height: h } = target;
  parchment(g, w, h);
  g.fillStyle = "#7a1418";
  g.fillRect(0, 0, w, 96);
  g.fillStyle = "#f4e6c4";
  writeLines(g, [["ROOM 53", 46, "bold"]], w / 2, 52);
  writeLines(g, [["the next five weeks", 25, "italic"]], w / 2, 83);
  if (!nights || !nights.length) {
    g.fillStyle = "#3b2410";
    writeLines(g, [["Ask at the", 34, "italic"], ["front desk", 34, "italic"]], w / 2, h / 2);
    return;
  }
  const month = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });
  const first = new Date(`${nights[0].date}T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const cell = (w - 24) / 7;
  g.textAlign = "center";
  g.fillStyle = "#3b2410";
  g.font = `bold 24px ${SERIF}`;
  ["M", "T", "W", "T", "F", "S", "S"].forEach((d, i) => g.fillText(d, 12 + cell * (i + 0.5), 130));
  nights.forEach((night, i) => {
    const at = i + lead;
    const x = 12 + cell * ((at % 7) + 0.5);
    const y = 172 + Math.floor(at / 7) * 66;
    if (y > h - 66) return;
    const date = new Date(`${night.date}T00:00:00Z`);
    g.fillStyle = "#3b2410";
    g.font = `28px ${SERIF}`;
    g.fillText(String(date.getUTCDate()), x, y + 6);
    if (date.getUTCDate() === 1 || i === 0) {
      g.font = `italic 17px ${SERIF}`;
      g.fillStyle = "#7a1418";
      g.fillText(month.format(date), x, y + 27);
    }
    if (!night.available) {
      g.strokeStyle = "rgba(160,18,24,0.92)";
      g.lineWidth = 7;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x - 19, y - 22);
      g.lineTo(x + 19, y + 14);
      g.moveTo(x + 19, y - 22);
      g.lineTo(x - 19, y + 14);
      g.stroke();
    }
  });
  g.fillStyle = "#6a4a26";
  writeLines(g, [["click to reserve", 24, "italic"]], w / 2, h - 18);
}

painters.calendar = () => canvas(512, 676, () => {});

const cache = new Map<string, HTMLCanvasElement>();

export function paintTexture(name: string): HTMLCanvasElement {
  let c = cache.get(name);
  if (!c) {
    const painter = painters[name];
    if (!painter) throw new Error(`no painter for texture "${name}"`);
    c = painter();
    if (name === "calendar") paintCalendar(c, null);
    cache.set(name, c);
  }
  return c;
}
