const { createCanvas } = require("@napi-rs/canvas"),
  fs = require("fs");
fs.mkdirSync("public/sample", { recursive: true });
const w = 1920,
  h = 1080;
for (let scene = 0; scene < 4; scene++) {
  let seed = 483 + scene * 164;
  const random = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const a = createCanvas(w, h),
    c = a.getContext("2d");
  const [sky, light, sun, ...mountains] = [
    [
      "#417a92",
      "#ffd197",
      "#fff3c7",
      "#eba175",
      "#bd7366",
      "#955964",
      "#53495e",
      "#264353",
      "#112f38",
      "#081f25",
    ],
    [
      "#1f557f",
      "#9ed5df",
      "#fffbea",
      "#86b2c6",
      "#5b93aa",
      "#347590",
      "#295673",
      "#22415c",
      "#132d43",
      "#0b202e",
    ],
    [
      "#a35157",
      "#ffbf65",
      "#fff2b4",
      "#ec8343",
      "#be5537",
      "#943b35",
      "#742f38",
      "#512a37",
      "#321f30",
      "#1e1827",
    ],
    [
      "#182342",
      "#df9aad",
      "#fffede",
      "#976e94",
      "#735584",
      "#574979",
      "#363b62",
      "#253456",
      "#152841",
      "#0c1d31",
    ],
  ][scene];
  function grad(y, z, ...colors) {
    let g = c.createLinearGradient(0, y, 0, z);
    colors.forEach((x, i) => g.addColorStop(i / (colors.length - 1), x));
    return g;
  }
  c.fillStyle = grad(0, 680, sky, light);
  c.fillRect(0, 0, w, h);
  const sx = [1310, 580, 1000, 1470][scene],
    sy = [293, 230, 340, 216][scene],
    r = [93, 70, 176, 54][scene];
  const glow = c.createRadialGradient(sx, sy, 0, sx, sy, 620);
  glow.addColorStop(0, sun + "ab");
  glow.addColorStop(1, sun + "00");
  c.fillStyle = glow;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 230; i++) {
    c.fillStyle = sun + "14";
    c.beginPath();
    c.ellipse(
      random() * w,
      80 + random() * 470,
      random() ** 4 * 300,
      random() * 3,
      0,
      0,
      7,
    );
    c.fill();
  }
  c.fillStyle = sun;
  c.beginPath();
  c.arc(sx, sy, r, 0, 7);
  c.fill();
  if (scene === 3)
    for (let i = 0; i < 500; i++) {
      c.fillStyle = "#ffffff99";
      c.fillRect(random() * w, random() * 350, 2, 2);
    }
  function pine(x, y, s) {
    c.fillRect(x - s * 0.012, y - s, s * 0.024, s);
    for (let j = 0; j < 24; j++) {
      const t = j / 24,
        l = (0.03 + t * 0.15) * s * (0.4 + random() * 0.7);
      c.beginPath();
      c.moveTo(x, y - s + t * s * 0.82);
      c.lineTo(x - l, y - s + t * s * 0.82 + s * 0.14);
      c.lineTo(x, y - s + t * s * 0.82 + s * 0.1);
      c.lineTo(x + l, y - s + t * s * 0.82 + s * 0.14);
      c.fill();
    }
  }
  function ridge(k, base, amp, color, trees) {
    const noise = Array.from({ length: 4096 }, random);
    function n(x) {
      let j = Math.floor(x);
      return noise[j] * (1 - x + j) + noise[j + 1] * (x - j);
    }
    const offset = random() * 600;
    const heights = [];
    for (let x = 0; x <= w; x++) {
      let val = 0;
      for (let z = 1; z < 1024; z *= 2)
        val += (n((x * z) / 540 + offset) - 0.5) / Math.pow(z, 0.81);
      const y =
        base +
        val * amp -
        (k % 2 ? x / w : 1 - x / w) ** 3 * (k < 3 ? 165 : 330);
      heights.push(y);
    }
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, h);
    heights.forEach((y, x) => c.lineTo(x, y));
    c.lineTo(w, h);
    c.fill();
    if (k < 3)
      for (let x = 0; x < w; x += 2) {
        const y = heights[x],
          dy = heights[Math.min(w, x + 20)] - y;
        if (dy > 2) {
          c.fillStyle = sun + "26";
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + 4, y + 2);
          c.lineTo(x + random() * 35, y + random() * dy * 4);
          c.fill();
        }
      }
    c.fillStyle = color;
    if (trees)
      for (let x = 0; x < w; x += 1 + random() * trees * 0.055)
        pine(x, heights[Math.floor(x)] + 4, trees * (0.15 + random() * 0.9));
  }
  ridge(0, 478, 226, mountains[0]);
  ridge(1, 552, 195, mountains[1]);
  ridge(2, 604, 148, mountains[2]);
  ridge(3, 685, 128, mountains[3], 15);
  ridge(4, 750, 155, mountains[4], 37);
  const water = 727;
  c.fillStyle = grad(water, h, light, sky, mountains[4]);
  c.fillRect(0, water, w, h - water);
  const copy = createCanvas(w, h);
  copy.getContext("2d").drawImage(a, 0, 0);
  for (let j = 0; j < h - water; j++) {
    c.globalAlpha = 0.52;
    c.drawImage(
      copy,
      0,
      water - j,
      1920,
      1,
      (random() - 0.5) * (3 + j * 0.18),
      water + j,
      w,
      1,
    );
    c.globalAlpha = 1;
    for (let z = 0; z < 10; z++) {
      c.fillStyle = random() < 0.5 ? sun + "37" : mountains[5] + "38";
      c.fillRect(random() * w, water + j, random() * 90, 1);
    }
    c.fillStyle = sun + "8a";
    c.fillRect(
      sx + (random() - 0.5) * (60 + j * 0.85),
      water + j,
      random() * 65,
      1,
    );
  }
  ridge(5, 1050, 135, mountains[5], 84);
  ridge(6, 1230, 155, mountains[6], 180);
  for (let j = 0; j < 34; j++) {
    c.fillStyle = mountains[6];
    pine(random() * 360, 1150, random() * 440 + 120);
  }
  for (let j = 0; j < 9; j++) {
    let x = 420 + random() * 320,
      y = 155 + random() * 150,
      s = 5 + random() * 14;
    c.strokeStyle = mountains[5];
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(x - s, y - s * 0.42);
    c.quadraticCurveTo(x - s * 0.32, y - s * 0.43, x, y);
    c.quadraticCurveTo(x + s * 0.32, y - s * 0.55, x + s, y - s * 0.54);
    c.stroke();
  }
  let im = c.getImageData(0, 0, w, h);
  for (let j = 0; j < im.data.length; j += 4) {
    let n = (random() - 0.5) * 16;
    for (let z = 0; z < 3; z++) im.data[j + z] += n;
  }
  c.putImageData(im, 0, 0);
  fs.writeFileSync(
    "public/sample/" + scene + ".jpg",
    a.toBuffer("image/jpeg", 92),
  );
}
const rate = 44100,
  length = rate * 24,
  b = Buffer.alloc(length * 2 + 44);
b.write("RIFF");
b.writeUInt32LE(b.length - 8, 4);
b.write("WAVEfmt ", 8);
b.writeUInt32LE(16, 16);
b.writeUInt16LE(1, 20);
b.writeUInt16LE(1, 22);
b.writeUInt32LE(rate, 24);
b.writeUInt32LE(rate * 2, 28);
b.writeUInt16LE(2, 32);
b.writeUInt16LE(16, 34);
b.write("data", 36);
b.writeUInt32LE(length * 2, 40);
for (let i = 0; i < length; i++) {
  const t = i / rate;
  let v = 0;
  for (let j = Math.max(0, Math.floor(t * 2) - 9); j <= t * 2; j++) {
    const s = t - j * 0.5,
      f =
        110 *
        2 **
          ([
            [0, 7, 12, 15, 19, 24, 22, 19],
            [-5, 2, 7, 10, 14, 19, 22, 17],
            [-9, -2, 3, 7, 10, 15, 19, 14],
            [-2, 5, 10, 14, 17, 22, 17, 14],
          ][Math.floor(j / 8) % 4][j % 8] /
            12);
    v +=
      Math.min(1, s * 26) *
      Math.exp(-1.4 * s) *
      (Math.sin(6.283185 * f * s) + 0.22 * Math.sin(12.58 * f * s));
  }
  b.writeInt16LE(Math.round(v * 8800 * Math.min(1, (24 - t) / 2)), 44 + 2 * i);
}
fs.writeFileSync("public/sample/4.wav", b);
