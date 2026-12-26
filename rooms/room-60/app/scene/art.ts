import { paint, gradient, poly, random, Ink } from "./kit";

function grain(c: Ink, w: number, h: number, count: number) {
  const r = random(37);
  for (let i = 0; i < count; i++) {
    c.fillStyle = r() < 0.5 ? "#ffdea414" : "#1a031716";
    c.fillRect(r() * w, r() * h, r() * 3, r() * 2);
  }
}
export function timber() {
  return paint(1024, 128, (c) => {
    const r = random(300);
    c.fillStyle = "#935134";
    c.fillRect(0, 0, 1024, 128);
    for (let i = 0; i < 340; i++) {
      const y = r() * 128;
      c.strokeStyle = r() < 0.5 ? "#3d101922" : "#ffa86811";
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(470, y + r() * 9, 690, y - r() * 8, 1024, y);
      c.lineWidth = 0.4 + r() * 2;
      c.stroke();
    }
    grain(c, 1024, 128, 5000);
  });
}
export function tatami() {
  return paint(512, 1024, (c) => {
    const r = random(99);
    c.fillStyle = "#c89762";
    c.fillRect(0, 0, 512, 1024);
    for (let i = 0; i < 512; i += 3) {
      c.fillStyle = "#ffdf9655";
      c.fillRect(i, 0, 1, 1024);
      c.fillStyle = "#44191d55";
      c.fillRect(i + 2, 0, 1, 1024);
    }
    for (let i = 0; i < 1024; i += 21) {
      c.fillStyle = "#55351e38";
      c.fillRect(0, i, 512, 1.7);
      for (let j = 0; j < 43; j++) {
        c.fillStyle = r() < 0.5 ? "#48232818" : "#ffcb701e";
        c.fillRect(j * 12, i, 12, 21);
      }
    }
    grain(c, 512, 1024, 44000);
  });
}
export function waves(bg: string, line: string) {
  return paint(512, 512, (c) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 19; i++)
      for (let j = -1; j <= 8; j++) {
        for (let r = 32; r >= 6; r -= 7) {
          c.fillStyle = bg;
          c.strokeStyle = line;
          c.lineWidth = 1.65;
          c.beginPath();
          c.arc(j * 64 + (i % 2) * 32, i * 32, r, Math.PI, Math.PI * 2);
          c.fill();
          c.stroke();
        }
      }
    grain(c, 512, 512, 33000);
  });
}
export function paper() {
  return paint(256, 768, (c) => {
    c.fillStyle = "#9d4a34";
    c.fillRect(0, 0, 256, 768);
    gradient(c, 132, 455, 466, "#ffe5a3", "#ffbb6c", "#aa5136");
    grain(c, 256, 768, 22000);
  });
}
function branch(
  c: Ink,
  x: number,
  y: number,
  length: number,
  angle: number,
  depth: number,
  rand: () => number,
  flowers: string[],
) {
  c.strokeStyle = "#42202b";
  c.lineWidth = 1.3 * depth;
  for (let j = 0; j < 5; j++) {
    const u = x + (Math.cos(angle) * length) / 5,
      v = y + (Math.sin(angle) * length) / 5;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(u, v);
    c.stroke();
    x = u;
    y = v;
    angle += rand() * 0.54 - 0.27;
    if (depth > 1 && (j === 1 || j === 4))
      branch(c, x, y, length * 0.69, angle + (rand() - 0.5) * 1.86, depth - 1, rand, flowers);
    if (depth < 4 && rand() < 0.62) {
      const s = rand() * 6 + 4;
      c.fillStyle = flowers[Math.floor(rand() * flowers.length)];
      for (let k = 0; k < 5; k++) {
        c.beginPath();
        c.arc(x + Math.cos(k * 1.257) * s, y + Math.sin(k * 1.257) * s, s * 0.78, 0, 7);
        c.fill();
      }
      c.fillStyle = "#ffcf78";
      c.beginPath();
      c.arc(x, y, 2.6, 0, 7);
      c.fill();
    }
  }
}
export function lantern() {
  return paint(1024, 512, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 512);
    ["#691020", "#d42623", "#ff6431", "#ff9a48", "#ff5825", "#ce1a17", "#64091a"].forEach((v, i) =>
      g.addColorStop(i / 6, v),
    );
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 512);
    const r = random(1);
    for (let i = 0; i < 3; i++) branch(c, i * 380, 408, 112, -1, 4, r, ["#fdb550", "#ffe098", "#ffe6a7"]);
    for (let i = 0; i < 512; i += 12) {
      c.fillStyle = "#52051c69";
      c.fillRect(0, i, 1024, 2.4);
      c.fillStyle = "#ffdf8656";
      c.fillRect(0, i + 3, 1024, 1);
    }
    for (const y of [76, 83, 432, 439]) {
      c.fillStyle = "#ffca62";
      c.fillRect(0, y, 1024, 3);
    }
    grain(c, 1024, 512, 36000);
  });
}
export function mural() {
  return paint(1024, 640, (c) => {
    const r = random(6);
    const g = c.createLinearGradient(0, 0, 0, 640);
    g.addColorStop(0, "#cc9858");
    g.addColorStop(0.8, "#ffe1a2");
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 640);
    c.fillStyle = "#d83825";
    c.beginPath();
    c.arc(672, 237, 144, 0, 7);
    c.fill();
    for (let i = 0; i < 54; i++) {
      c.fillStyle = "#fff4c640";
      c.fillRect(r() * 1024, r() * 456, 23 + r() * 215, r() * 9);
    }
    poly(c, "#3e4860", 105, 532, 320, 390, 468, 219, 516, 215, 654, 355, 945, 541);
    poly(
      c,
      "#fff3c3",
      372,
      333,
      468,
      219,
      516,
      215,
      606,
      309,
      535,
      268,
      554,
      304,
      506,
      262,
      485,
      315,
      480,
      267,
      452,
      300,
      452,
      282,
    );
    for (let k = 0; k < 4; k++) {
      c.fillStyle = ["#a16c55", "#674756", "#38354c", "#202336"][k];
      c.beginPath();
      c.moveTo(0, 640);
      for (let i = 0; i <= 1024; i += 3) {
        const y = 425 + k * 50 + Math.sin(i / 110 + k * 2) * 44 + Math.sin(i / 38) * 11;
        c.lineTo(i, y - r() * 8);
      }
      c.lineTo(1024, 640);
      c.fill();
    }
    branch(c, -28, 466, 264, -1.03, 6, r, ["#d04433", "#fa6e4a", "#a0192a"]);
    branch(c, 1040, 491, 176, -2.1, 5, r, ["#ffb787", "#ce4027"]);
    for (let i = 0; i < 8; i++) {
      const x = 680 + r() * 220,
        y = 126 + r() * 109;
      poly(c, "#2c2231", x - 21, y - 11, x, y - 4, x + 21, y - 9, x, y + 3);
    }
    grain(c, 1024, 640, 94000);
  });
}
