// Original fabric designs, repeating finishes and the carriage's printed matter.
import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";
import { noise, pi, tau, sin, cos, clamp } from "./studio.mjs";
const ink = "#112f32",
  cream = "#ffe4ab",
  gold = "#eab553",
  red = "#a72426";
const rng = noise(1066);
const paint = async (name, w, h, draw, grain = 0) => {
  const cv = createCanvas(w, h),
    ctx = cv.getContext("2d");
  draw(ctx, w, h);
  const image = ctx.getImageData(0, 0, w, h);
  if (grain)
    for (let i = 0; i < image.data.length; i += 4) {
      const q = rng(-grain, grain);
      for (let j = 0; j < 3; j++) image.data[i + j] += q;
    }
  await sharp(image.data, { raw: { width: w, height: h, channels: 4 } })
    .webp({ quality: 96, effort: 4 })
    .toFile("public/carriage/" + name + ".webp");
};
function rect(c, color, x, y, w, h) {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}
function line(c, color, width, points, fill) {
  c.beginPath();
  c.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) c.lineTo(...points[i]);
  if (fill) {
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }
  if (width) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
}
function circle(c, x, y, r, fill, outline, width = 2) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (outline) {
    c.lineWidth = width;
    c.strokeStyle = outline;
    c.stroke();
  }
}
function star(c, x, y, r, color, points = 8, ratio = 0.28, a = -pi / 2) {
  line(
    c,
    null,
    0,
    Array.from({ length: 2 * points }, (_, i) => [
      x + cos(a + (pi * i) / points) * r * (i % 2 ? ratio : 1),
      y + sin(a + (pi * i) / points) * r * (i % 2 ? ratio : 1),
    ]),
    color,
  );
}
function local(c, x, y, a, fn) {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  fn();
  c.restore();
}
function flake(c, x, y, r, color, width = 2, arms = 6) {
  for (let i = 0; i < arms; i++)
    local(c, x, y, (tau * i) / arms, () => {
      line(c, color, width, [
        [0, 0],
        [0, r],
      ]);
      for (const b of [0.49, 0.75])
        line(c, color, width, [
          [-r * 0.2, r * (b + 0.12)],
          [0, r * b],
          [r * 0.2, r * (b + 0.12)],
        ]);
      circle(c, 0, r, width * 0.9, color);
    });
}
function text(c, label, x, y, size, color, font = "Georgia", weight = "bold", alignment = "center") {
  c.font = weight + " " + size + "px " + font;
  c.textAlign = alignment;
  c.textBaseline = "middle";
  c.fillStyle = color;
  c.fillText(label, x, y);
}
function stroke(c, color, width, x, y, w, h) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.strokeRect(x, y, w, h);
}
function diamond(c, x, y, w, h, color, lineWidth = 3, fill = null) {
  line(
    c,
    color,
    lineWidth,
    [
      [x - w, y],
      [x, y - h],
      [x + w, y],
      [x, y + h],
      [x - w, y],
    ],
    fill,
  );
}
function leaf(c, x, y, a, r, color) {
  local(c, x, y, a, () => {
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(-0.42 * r, -0.45 * r, -0.25 * r, -0.74 * r, 0, -r);
    c.bezierCurveTo(0.25 * r, -0.74 * r, 0.42 * r, -0.45 * r, 0, 0);
    c.fillStyle = color;
    c.fill();
  });
}
function wood(c, w, h) {
  const data = c.createImageData(w, h);
  const level = (nx, ny) => {
    const field = Array.from({ length: nx * ny }, () => rng(-1, 1));
    const ease = (x) => x * x * (3 - 2 * x);
    const at = (x, y) => field[(((x % nx) + nx) % nx) + nx * (((y % ny) + ny) % ny)];
    return (u, v) => {
      u *= nx;
      v *= ny;
      const x = Math.floor(u),
        y = Math.floor(v),
        a = ease(u - x),
        b = ease(v - y);
      return (
        ((1 - a) * at(x, y) + a * at(x + 1, y)) * (1 - b) +
        ((1 - a) * at(x, y + 1) + a * at(x + 1, y + 1)) * b
      );
    };
  };
  const wave = level(5, 5),
    band = level(3, 40),
    streak = level(4, 245),
    fine = level(10, 630),
    swirl = level(4, 12);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4,
        u = x / w,
        v = y / h;
      const l = v + 0.034 * wave(u, v) + 0.002 * sin(u * tau * 3 + v * tau * 4) + 0.012 * swirl(u, v);
      const rings = Math.abs(sin((l * 104 + wave(u, v) * 0.92) * pi));
      const a =
        216 +
        17 * band(u, l) +
        14 * streak(u, l) +
        11 * fine(u, l) +
        9 * wave(u, v) +
        rng(-5, 5) -
        24 * rings ** 12;
      data.data[i] = a;
      data.data[i + 1] = a * 0.98;
      data.data[i + 2] = a * 0.95;
      data.data[i + 3] = 255;
    }
  c.putImageData(data, 0, 0);
}
function cloth(c, w, h) {
  rect(c, "#e6e4e2", 0, 0, w, h);
  for (let x = 0; x < w; x += 3) rect(c, "#ffffff40", x, 0, 1.3, h);
  for (let y = 0; y < h; y += 3) rect(c, "#50391027", 0, y, w, 1.4);
  for (let x = 0; x < w; x += 4)
    for (let y = 0; y < h; y += 4) rect(c, "#fff4e763", x + (y % 8 ? 2 : 0), y, 2, 1);
}
function wall(c, w, h) {
  rect(c, "#18403b", 0, 0, w, h);
  for (let x = 0; x < w; x += 32) {
    rect(c, "#173934", x, 0, 1, h);
    rect(c, "#1c4640", x + 1, 0, 1, h);
  }
  for (let j = -1; j <= 5; j++)
    for (let i = -1; i <= 4; i++) {
      const x = 128 * i + 64 * (j % 2),
        y = 128 * j;
      diamond(c, x, y, 64, 128, "#3d5a48", 1.8);
      diamond(c, x, y, 58, 117, "#294f44", 1.3);
      for (let s of [-1, 1])
        for (let t = 0; t < 3; t++) {
          leaf(c, x + s * 2, y + 34 - t * 22, s * (0.8 - t * 0.12), 38 - t * 4, "#4c644a");
          leaf(c, x + s * 1, y + 33 - t * 22, s * (0.74 - t * 0.12), 27 - t * 4, "#21493d");
        }
      diamond(c, x, y - 37, 6, 19, "#768053", 1.8, "#42604c");
      circle(c, x, y + 43, 3.4, "#a39661");
    }
}
function ceiling(c, w, h) {
  rect(c, "#124039", 0, 0, w, h);
  for (let j = 0; j <= 4; j++)
    for (let i = 0; i <= 4; i++) {
      const x = 128 * i,
        y = 128 * j;
      diamond(c, x, y, 124, 124, "#30534a", 1);
      diamond(c, x, y, 128, 128, "#617052", 1);
      star(c, x + 64, y + 64, 7.5, "#a59459", 4, 0.2);
      if ((i + j) % 2) {
        circle(c, x, y, 15, null, "#967a45", 1.6);
        star(c, x, y, 24, "#c79b50", 8, 0.25);
        star(c, x, y, 10, "#205240", 4, 0.42);
      } else star(c, x, y, 9, "#c2a05b", 6, 0.29);
    }
}
function tartan(c, w, h) {
  rect(c, "#16504a", 0, 0, w, h);
  for (let j = 0; j < 2; j++)
    local(c, j * w, 0, (j * pi) / 2, () => {
      for (let x = 0; x <= w; x += 256) {
        rect(c, "#051e2cb4", x - 47, 0, 94, h);
        rect(c, "#442128a3", x + 100, 0, 54, h);
        for (let i = -1; i <= 1; i += 2) {
          rect(c, "#b2422f", x + 26 * i, 0, 6, h);
          rect(c, "#d0ac6290", x + 76 * i, 0, 3, h);
          rect(c, "#072537", x + 54 * i, 0, 5, h);
        }
        rect(c, "#dfc084", x - 1, 0, 3, h);
        rect(c, "#121c27", x + 125, 0, 6, h);
        for (let k = 0; k < 15; k++) rect(c, "#00000016", x - 47 + k * 6, 0, 3, h);
      }
    });
  for (let i = -w; i < w; i += 5)
    line(c, "#ffffee14", 2, [
      [i, h],
      [i + w, 0],
    ]);
}
function fairIsle(c, w, h) {
  const ivory = "#f7daaa",
    wine = "#871827",
    cherry = "#ad232d";
  rect(c, wine, 0, 0, w, h);
  for (let j = 0; j < 2; j++) {
    const y = j * 256;
    rect(c, cherry, 0, y, w, 188);
    for (let b of [0, 5, 179, 184, 198, 249]) rect(c, ivory, 0, y + b, w, 2);
    for (let i = 0; i <= w; i += 128) {
      const Y = y + 94;
      star(c, i, Y, 57, ivory, 8, 0.56);
      star(c, i, Y, 31, cherry, 8, 0.49);
      diamond(c, i, Y, 10, 10, ivory, 3, ivory);
      for (let d of [-1, 1]) {
        diamond(c, i + 64, Y + d * 33, 12, 14, ivory, 5);
        diamond(c, i + 64, Y + d * 63, 5, 5, ivory, 2, ivory);
        for (let k = 0; k < 8; k++) diamond(c, i + k * 16, Y + d * 68, 4, 4, ivory, 2, ivory);
      }
      for (let k = 0; k < 4; k++) {
        diamond(c, i + k * 32, y + 224, 16, 16, ivory, 4);
        diamond(c, i + k * 32, y + 224, 4, 4, ivory, 2, ivory);
      }
    }
  }
  for (let y = 0; y < h; y += 5)
    for (let x = 0; x < w; x += 4)
      line(c, "#4d0d1d55", 1.2, [
        [x, y],
        [x + 2, y + 3],
        [x + 4, y],
      ]);
}
function rug(c, w, h) {
  const pine = "#153c3b",
    copper = "#d48944",
    gold = "#efc678",
    dark = "#451520",
    light = "#bf3e30";
  rect(c, dark, 0, 0, w, h);
  const steps = [
    [8, gold, 5],
    [16, copper, 3],
    [25, pine, 13],
    [36, gold, 3],
    [43, light, 7],
    [98, gold, 3],
    [105, copper, 5],
    [111, dark, 4],
    [124, pine, 22],
    [140, gold, 4],
    [148, copper, 3],
  ];
  for (const [s, color, n] of steps) stroke(c, color, n, s, s, w - 2 * s, h - 2 * s);
  rect(c, "#94242a", 151, 151, w - 302, h - 302);
  const rosette = (x, y, r, bg) => {
    for (let i = 0; i < 8; i++)
      local(c, x, y, (i * pi) / 4, () => {
        leaf(c, 0, 0, 0, r, i % 2 ? copper : gold);
        diamond(c, 0, -r * 0.72, r * 0.08, r * 0.15, bg, 2, bg);
      });
    circle(c, x, y, r * 0.34, bg, copper, 2);
    star(c, x, y, r * 0.27, gold, 8, 0.43);
  };
  function border(n) {
    for (let i = 0; i <= n; i++) {
      const x = 70 + (i * ((n === 14 ? w : h) - 140)) / n;
      rosette(x, 71, 24, pine);
      if (i < n) diamond(c, x + 32, 71, 6, 12, copper, 2, copper);
      for (let j = 0; j < 2; j++) diamond(c, x + j * 32, 123, 6, 7, gold, 2);
    }
  }
  border(14);
  local(c, w, 0, pi / 2, () => border(30));
  local(c, w, h, pi, () => border(14));
  local(c, 0, h, -pi / 2, () => border(30));
  for (let i = -2; i <= 2; i++)
    for (let j = -6; j <= 6; j++) {
      const x = w / 2 + i * 138 + (j % 2) * 52,
        y = h / 2 + j * 131;
      diamond(c, x, y, 39, 55, "#b64733", 3);
      flake(c, x, y, 28, "#e1884c", 3, 4);
      circle(c, x, y, 7, pine, gold, 2);
    }
  for (let j = -1; j <= 1; j++) {
    const x = 512,
      y = h / 2 + j * 550;
    for (let i = 0; i < 8; i++)
      local(c, x, y, (i * pi) / 4, () => {
        diamond(c, 0, -187, 38, 76, copper, 5, pine);
        diamond(c, 0, -209, 18, 29, gold, 4, light);
        rosette(0, -199, 12, dark);
      });
    star(c, x, y, 207, gold, 8, 0.78);
    star(c, x, y, 196, dark, 8, 0.77);
    star(c, x, y, 171, copper, 8, 0.79);
    star(c, x, y, 166, pine, 8, 0.76);
    rosette(x, y, 135, dark);
    for (let k = 0; k < 8; k++)
      circle(c, x + 149 * sin((k * pi) / 4), y + 149 * cos((k * pi) / 4), 6, gold);
  }
  for (let x = 0; x < w; x += 4) rect(c, "#21091018", x, 0, 1, h);
  for (let y = 0; y < h; y += 4) rect(c, "#ffeebb12", 0, y, w, 1);
}
function trainPrint(c, w, h) {
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#062731");
  sky.addColorStop(0.59, "#2e756d");
  sky.addColorStop(1, "#ce9352");
  rect(c, sky, 0, 0, w, h);
  for (let i = 0; i < 130; i++) star(c, rng(0, w), rng(0, h * 0.54), rng(1, 4), cream, 4);
  circle(c, 746, 197, 121, "#fff0b2");
  circle(c, 746, 197, 137, null, "#dfb965", 3);
  for (let [x, y, s] of [
    [78, 128, 300],
    [261, 155, 265],
    [477, 68, 362],
    [975, 95, 309],
    [640, 206, 211],
  ]) {
    line(
      c,
      null,
      0,
      [
        [x - s, y + s],
        [x, y],
        [x + s, y + s],
      ],
      "#295053",
    );
    line(
      c,
      null,
      0,
      [
        [x - s, y + s],
        [x, y],
        [x + s * 0.2, y + s * 0.18],
        [x + s * 0.12, y + s * 0.16],
        [x + s * 0.38, y + s * 0.48],
        [x + s * 0.08, y + s * 0.29],
        [x - s * 0.06, y + s * 0.42],
        [x - s * 0.03, y + s * 0.24],
      ],
      "#fbe4b3",
    );
  }
  for (let i = 0; i < 57; i++) {
    const x = i * 19,
      y = 396 + 38 * cos(x * 0.013),
      size = rng(32, 152);
    for (let k = 0; k < 3; k++)
      line(
        c,
        null,
        0,
        [
          [x - size * (0.24 - k * 0.04), y - k * size * 0.23],
          [x, y - (0.57 + k * 0.23) * size],
          [x + size * (0.24 - k * 0.04), y - k * size * 0.23],
        ],
        ink,
      );
  }
  line(
    c,
    null,
    0,
    [
      [0, 388],
      [300, 355],
      [770, 410],
      [w, 356],
      [w, h],
      [0, h],
    ],
    "#afd0bb",
  );
  for (let i = 0; i < 32; i++) {
    const t = i / 32;
    circle(
      c,
      646 - 450 * t,
      281 - 123 * Math.sqrt(t) + 17 * sin(t * 9),
      rng(16, 40) * (1 + t * 0.4),
      "#f2ddb3",
    );
  }
  rect(c, ink, 0, 455, w, 15);
  for (let i = 0; i < 3; i++) {
    const x = -120 + i * 257;
    rect(c, red, x, 326, 245, 106);
    rect(c, ink, x - 4, 316, 253, 16);
    for (let j = 0; j < 6; j++) rect(c, cream, x + 10 + j * 39, 346, 29, 38);
    rect(c, gold, x, 401, 245, 4);
  }
  rect(c, ink, 501, 284, 94, 145);
  rect(c, red, 492, 267, 113, 19);
  rect(c, cream, 519, 300, 50, 48);
  rect(c, ink, 588, 321, 194, 102);
  for (let x = 607; x < 770; x += 43) rect(c, gold, x, 323, 6, 80);
  rect(c, ink, 632, 266, 29, 67);
  rect(c, ink, 622, 258, 49, 23);
  circle(c, 778, 374, 62, ink, red, 12);
  circle(c, 778, 374, 44, ink, gold, 7);
  circle(c, 778, 374, 16, cream);
  rect(c, red, 465, 400, 390, 20);
  for (let i = 0; i < 9; i++) {
    const x = 125 + i * 78;
    circle(c, x, 427, 30, ink, gold, 4);
    circle(c, x, 427, 8, red);
  }
  line(c, cream, 6, [
    [516, 429],
    [756, 429],
  ]);
  for (let x = 819; x < 875; x += 12)
    line(c, ink, 7, [
      [x, 461],
      [817, 422],
    ]);
  rect(c, ink, 0, 478, w, h - 478);
  text(c, "N O R T H S T A R", 512, 551, 79, cream);
  stroke(c, gold, 6, 12, 12, w - 24, h - 24);
  stroke(c, gold, 2, 22, 22, w - 44, h - 44);
}
function label(c, w, h, title, subtitle, color = ink) {
  rect(c, color, 0, 0, w, h);
  stroke(c, gold, 6, 10, 10, w - 20, h - 20);
  stroke(c, gold, 2, 19, 19, w - 38, h - 38);
  for (let i of [35, w - 35]) for (let j of [35, h - 35]) star(c, i, j, 9, gold, 4);
  text(c, title, w / 2, h * (subtitle ? 0.43 : 0.52), Math.min(128, (w * 1.3) / title.length), cream);
  if (subtitle) text(c, subtitle, w / 2, h * 0.74, 31, gold, "Arial");
}
function ticket(c, w, h) {
  rect(c, "#f6deaa", 0, 0, w, h);
  stroke(c, red, 5, 14, 14, w - 28, h - 28);
  stroke(c, red, 2, 23, 23, w - 46, h - 46);
  rect(c, red, 42, 44, w - 84, 75);
  text(c, "N O R T H S T A R    •    R A I L W A Y", w / 2, 84, 28, cream);
  text(c, "POLAR PASSAGE", w / 2, 190, 61, ink);
  text(c, "24  DECEMBER     ✦     FIRST CLASS", w / 2, 249, 26, red);
  line(c, ink, 2, [
    [61, 290],
    [w - 61, 290],
  ]);
  flake(c, 122, 371, 55, red, 5, 8);
  text(c, "SLEEPER      40", 388, 357, 50, ink);
  text(c, "O N E    W A Y", 388, 409, 21, red);
  for (let x = 52; x < w - 52; x += 18) rect(c, "#5c4838", x, 471, 10, 3);
  text(c, "Nº    0 0 4 0       •       2 3 : 5 9", w / 2, 510, 27, ink);
}
export async function textures() {
  await paint("walnut", 1024, 1024, wood);
  await paint("cloth", 256, 256, cloth, 10);
  await paint("wall", 512, 512, wall, 4);
  await paint("ceiling", 512, 512, ceiling, 3);
  await paint("plaid", 512, 512, tartan, 7);
  await paint("nordic", 512, 512, fairIsle, 6);
  await paint("rug", 1024, 2048, rug, 13);
  await paint("print", 1024, 640, trainPrint, 5);
  await paint("number", 512, 256, (c, w, h) => label(c, w, h, "40", "N O R T H S T A R"), 4);
  await paint("ticket", 640, 552, ticket, 9);
  await paint("call", 512, 128, (c, w, h) => label(c, w, h, "P R E S S", null, "#50111a"), 3);
  await paint("light", 512, 128, (c, w, h) => label(c, w, h, "L I G H T S", null), 3);
}

export async function christmasPrints() {
  await paint("sprig", 512, 512, (c) => {
    const rand = noise(1208);
    function branch(x, y, a, length, r, depth) {
      const tx = x + sin(a) * length,
        ty = y - cos(a) * length;
      line(c, depth ? "#60704b" : "#5e7248", r, [
        [x, y],
        [tx, ty],
      ]);
      if (depth) {
        for (let i = 0; i < 12; i++)
          for (let d of [-1, 1]) {
            const t = i / 13 + 0.02 + rand(-0.016, 0.016);
            branch(
              x + (tx - x) * t,
              y + (ty - y) * t,
              a + d * rand(0.55, 1.04),
              length * (0.17 + 0.36 * (1 - t)) * rand(0.74, 1.05),
              r * 0.56,
              depth - 1,
            );
          }
      }
      const n = Math.round(length / 2.7);
      for (let i = 0; i < n; i++) {
        const t = i / n,
          u = x + (tx - x) * t,
          v = y + (ty - y) * t;
        for (let s of [-1, 1]) {
          const theta = a + s * rand(0.15, 1.21);
          const col = [
            "#358156",
            "#276548",
            "#1e553c",
            "#266545",
            "#458d58",
            "#204f3e",
            "#638f55",
            "#468656",
          ][Math.floor(rand(0, 8))];
          const len = rand(19, 56) * (1 - t * 0.32);
          const ex = u + len * sin(theta),
            ey = v - len * cos(theta);
          line(
            c,
            null,
            0,
            [
              [u, v],
              [
                u + sin(theta) * len * 0.63 + cos(theta) * 2.7,
                v - cos(theta) * len * 0.63 + sin(theta) * 2.7,
              ],
              [ex, ey],
              [
                u + sin(theta) * len * 0.47 - cos(theta) * 3.6,
                v - cos(theta) * len * 0.47 - sin(theta) * 3.6,
              ],
            ],
            col,
          );
        }
      }
    }
    branch(254, 513, 0, 459, 9, 1);
  });
  await paint(
    "wrap",
    256,
    256,
    (c, w, h) => {
      rect(c, "#ae1622", 0, 0, w, h);
      for (let i = 0; i <= 4; i++)
        for (let j = 0; j <= 4; j++) {
          const x = i * 64 + (j % 2) * 32,
            y = j * 64;
          flake(c, x, y, 24, cream, 2.5);
          star(c, x + 32, y + 32, 6, gold, 4);
        }
    },
    4,
  );
  await paint(
    "stripe",
    256,
    256,
    (c, w, h) => {
      rect(c, "#f4dfbe", 0, 0, w, h);
      for (let i = -256; i < 512; i += 64) {
        line(c, red, 19, [
          [i, 0],
          [i + 256, 256],
        ]);
        line(c, gold, 5, [
          [i + 26, 0],
          [i + 282, 256],
        ]);
      }
    },
    3,
  );
}

export async function chart() {
  const rand = noise(1108);
  await paint(
    "route",
    1080,
    640,
    (c, w, h) => {
      const navy = "#123b3a",
        sage = "#6e895f",
        tan = "#dbc28e",
        forest = "#416448",
        rust = "#a23623";
      rect(c, "#f1dfaf", 0, 0, w, h);
      for (let i = 1; i < 20; i++)
        line(c, "#aa854d30", 2, [
          [i * 60, 12],
          [i * 60, h - 12],
        ]);
      for (let i = 1; i < 12; i++)
        line(c, "#aa854d30", 2, [
          [12, i * 60],
          [w - 12, i * 60],
        ]);
      for (let i = 0; i < 18; i++) {
        const x = rand(30, 987),
          y = rand(154, 575);
        c.beginPath();
        for (let j = 0; j <= 36; j++) {
          const a = (j * tau) / 36;
          const u = clamp(x + 136 * cos(a) + 16 * sin(a * 5), 0, w),
            v = clamp(y + 56 * sin(a) + 14 * cos(a * 3), 0, h);
          if (j) c.lineTo(u, v);
          else c.moveTo(u, v);
        }
        c.fillStyle = "#bf9b4e19";
        c.fill();
      }
      const path = [
        [34, 423],
        [113, 391],
        [188, 412],
        [241, 418],
        [291, 389],
        [308, 317],
        [402, 315],
        [487, 341],
        [559, 312],
        [608, 228],
        [698, 209],
        [737, 232],
        [804, 188],
        [941, 158],
        [1020, 194],
        [1080, 156],
      ];
      for (let j = 0; j < 64; j++) {
        const x = rand(46, 1010),
          y = rand(152, 554),
          r = rand(22, 56);
        if (j % 2) {
          line(
            c,
            forest,
            2,
            [
              [x - r * 0.74, y],
              [x, y - r],
              [x + r * 0.77, y],
            ],
            tan,
          );
          line(
            c,
            null,
            0,
            [
              [x - 0.5 * r, y - 0.29 * r],
              [x, y - r],
              [x + 0.48 * r, y - 0.36 * r],
              [x + 0.21 * r, y - 0.49 * r],
              [x - 0.12 * r, y - 0.38 * r],
              [x, y - 0.71 * r],
            ],
            "#fff6cd",
          );
        } else
          for (let k = 0; k < 3; k++) {
            const X = x + k * 10,
              Y = y - 8 * (k % 2);
            for (let b of [0, 1])
              line(
                c,
                null,
                0,
                [
                  [X - 8, Y - b * 8],
                  [X, Y - 26 - b * 8],
                  [X + 8, Y - b * 8],
                ],
                b ? forest : sage,
              );
          }
      }
      c.beginPath();
      c.moveTo(468, 630);
      c.bezierCurveTo(627, 407, 363, 460, 495, 383);
      c.bezierCurveTo(685, 297, 454, 278, 556, 134);
      c.lineWidth = 14;
      c.strokeStyle = "#83a39b";
      c.stroke();
      c.lineCap = "round";
      c.lineJoin = "round";
      line(c, navy, 14, path);
      c.setLineDash([6, 12]);
      line(c, cream, 8, path);
      c.setLineDash([]);
      const stops = [
        [1, "Frostmere", 1],
        [5, "Pinesend", -1],
        [8, "Starfall", 1],
        [11, "Bellwood", 1],
        [13, "North Pole", 1],
      ];
      for (const [j, title, shift] of stops) {
        const [x, y] = path[j];
        circle(c, x, y, 18, cream, navy, 5);
        circle(c, x, y, 10, rust);
        rect(c, "#f1dfaf", x - 80, y + shift * 48 - 18, 160, 36);
        text(c, title, x, y + shift * 48, 31, navy);
      }
      rect(c, navy, 171, 36, 738, 74);
      text(c, "T H E    P O L A R    R O U T E", 540, 75, 37, cream);
      for (let x of [137, 942]) star(c, x, 69, 26, rust, 8);
      circle(c, 906, 463, 91, "#f1dfaf", navy, 5);
      circle(c, 906, 463, 71, null, navy, 2);
      star(c, 906, 463, 67, rust, 8, 0.247);
      star(c, 906, 463, 89, navy, 4, 0.19);
      circle(c, 906, 463, 11, cream);
      text(c, "N", 906, 352, 27, navy);
      stroke(c, navy, 6, 11, 11, w - 22, h - 22);
      stroke(c, navy, 2, 22, 22, w - 44, h - 44);
      for (let x of [35, w - 35]) for (let y of [35, h - 35]) diamond(c, x, y, 12, 12, navy, 1, rust);
    },
    9,
  );
}
