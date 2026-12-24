import * as T from "three";
export function paint(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
) {
  const a = document.createElement("canvas");
  a.width = w;
  a.height = h;
  draw(a.getContext("2d")!);
  const tex = new T.CanvasTexture(a);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
export function fabrics() {
  const wood = paint(512, 512, (c) => {
    c.fillStyle = "#a56740";
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2300; i++) {
      c.fillStyle = Math.random() < 0.5 ? "#360e0922" : "#ffdfad16";
      c.fillRect(
        Math.random() * 512 - 210,
        Math.random() * 512,
        10 + Math.random() * 400,
        Math.random() * 3,
      );
    }
  });
  const plaid = paint(512, 512, (c) => {
    c.fillStyle = "#ae2030";
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 512; j += 128) {
        c.fillStyle = "#051f26a8";
        c.fillRect(j + 32, 0, 54, 512);
        c.fillStyle = "#070c1980";
        c.fillRect(j + 48, 0, 22, 512);
        c.fillStyle = "#fff0c4aa";
        c.fillRect(j + 58, 0, 3, 512);
        c.fillStyle = "#ffbe5888";
        c.fillRect(j + 8, 0, 2, 512);
      }
      c.translate(512, 0);
      c.rotate(Math.PI / 2);
    }
  });
  const rug = paint(768, 1536, (c) => {
    const diamond = (x: number, y: number, r: number, col: string) => {
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(x - r, y);
      c.lineTo(x, y - r);
      c.lineTo(x + r, y);
      c.lineTo(x, y + r);
      c.fill();
    };
    for (const [i, col] of [
      "#451721",
      "#d59e63",
      "#102b2e",
      "#b77145",
      "#81202a",
      "#e6945e",
      "#58161f",
    ].entries()) {
      const m = [0, 11, 16, 66, 74, 92, 99][i];
      c.fillStyle = col;
      c.fillRect(m, m, 768 - 2 * m, 1536 - 2 * m);
    }
    for (let y = 0; y < 1536; y += 48)
      for (let x = 0; x < 768; x += 48) {
        diamond(x + 24, y + 24, 16, "#d681503c");
        diamond(x + 24, y + 24, 6, "#f5bc7855");
      }
    for (let i = 40; i < 1536; i += 48)
      for (const x of [41, 727]) {
        diamond(x, i, 21, "#da9964");
        diamond(x, i, 13, "#93262c");
      }
    for (let i = 40; i < 768; i += 48)
      for (const y of [41, 1495]) diamond(i, y, 19, "#da9964");
    for (const y of [338, 768, 1198]) {
      for (let j = 0; j < 4; j++) {
        c.save();
        c.translate(384, y);
        c.rotate((j * Math.PI) / 4);
        for (const [k, col] of [
          "#eda964",
          "#122d32",
          "#ce7140",
          "#8d1f28",
          "#e39d61",
          "#10272a",
          "#e8a35b",
        ].entries())
          diamond(0, 0, [218, 207, 164, 157, 98, 83, 38][k], col);
        for (let a = -3; a <= 3; a++)
          diamond(a * 22, 147 - Math.abs(a) * 18, 10, "#f6c890");
        c.restore();
      }
    }
    for (let y = 0; y < 1536; y += 3) {
      c.fillStyle = "#17061430";
      c.fillRect(0, y, 768, 1);
    }
  });
  return { wood, plaid, rug };
}
export function panorama() {
  return paint(8192, 2048, (c) => {
    let seed = 17;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const sky = c.createLinearGradient(0, 350, 0, 1250);
    ["#060e30", "#112c63", "#3565aa", "#a7d8ff"].forEach((s, i) =>
      sky.addColorStop(i / 3, s),
    );
    c.fillStyle = sky;
    c.fillRect(0, 0, 8192, 2048);
    for (let i = 0; i < 5200; i++) {
      c.fillStyle = "rgba(255,254,233," + rand() + ")";
      c.beginPath();
      c.arc(rand() * 8192, rand() * 1100, rand() * 2.3, 0, 7);
      c.fill();
    }
    const x = 4116,
      y = 868;
    const glow = c.createRadialGradient(x, y, 50, x, y, 300);
    glow.addColorStop(0, "#fffef5aa");
    glow.addColorStop(1, "#b6ebff00");
    c.fillStyle = glow;
    c.fillRect(x - 300, y - 300, 600, 600);
    c.fillStyle = "#fffde7";
    c.beginPath();
    c.arc(x, y, 56, 0, 7);
    c.fill();
    function poly(color: string, ...p: number[]) {
      c.fillStyle = color;
      c.beginPath();
      for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.fill();
    }
    for (let l = 0; l < 3; l++) {
      for (let a = -400; a < 8500; a += 110 + rand() * 165) {
        const b =
          843 +
          rand() * 126 +
          l * 75 +
          Math.max(0, 94 - Math.abs(a - x) * 0.55);
        const shade = ["#567ab0", "#2e5591", "#1a396d"][l];
        poly(shade, a - 440, 1370, a, b, a + 410, 1370);
        const snow = ["#d6eeff", "#9ec7f5", "#6394d4"][l];
        poly(
          snow,
          a - 318,
          b + 365,
          a - 95,
          b + 95,
          a - 68,
          b + 88,
          a,
          b,
          a + 132,
          b + 149,
          a + 59,
          b + 108,
          a + 16,
          b + 57,
          a + 30,
          b + 120,
          a - 26,
          b + 80,
          a - 19,
          b + 117,
          a - 69,
          b + 147,
        );
        for (let k = 0; k < 20; k++) {
          const dx = rand() * 145;
          poly(
            snow,
            a - dx,
            b + dx * 1.18,
            a - dx + rand() * 70,
            b + dx * 1.18 - 29,
            a - dx - 100,
            b + dx * 1.18 + 135,
          );
        }
      }
    }
    for (let l = 0; l < 4; l++) {
      for (let i = 0; i < 8192; i += 6 + rand() * 19) {
        const b = 1130 + l * 53 + Math.sin(i * 0.009 + l) * 35,
          h = 25 + rand() * (60 + l * 43);
        c.fillStyle = ["#45689c", "#244778", "#142c54", "#0b1936"][l];
        c.fillRect(i, b, 28, 1000);
        for (let k = 0; k < 6; k++) {
          const r = h * (0.04 + k * 0.024),
            j = b - h + k * h * 0.16;
          poly(c.fillStyle, i, j, i - r, j + h * 0.31, i + r, j + h * 0.31);
          poly(
            "#9ecafa88",
            i,
            j,
            i - r,
            j + h * 0.31,
            i - r * 0.4,
            j + h * 0.21,
          );
        }
        if (rand() < 0.18) {
          c.fillStyle = "#ffcf70";
          c.fillRect(i, b - 8, 5, 6);
        }
      }
    }
  });
}
