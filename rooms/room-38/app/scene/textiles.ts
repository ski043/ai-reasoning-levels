import { cos, sin, pi, painted, random } from "./craft";

type Ink = CanvasRenderingContext2D;
export function star(c: Ink, x: number, y: number, r: number, n = 8, inner = 0.44) {
  c.beginPath();
  for (let j = 0; j < 2 * n; j++) {
    const a = (j * pi) / n,
      d = (j % 2 ? inner : 1) * r;
    c.lineTo(x + sin(a) * d, y - cos(a) * d);
  }
  c.closePath();
  c.fill();
}
function wear(c: Ink, w: number, h: number, seed: number, strength: number) {
  const rand = random(seed);
  const px = c.getImageData(0, 0, w, h);
  for (let i = 0; i < px.data.length; i += 4) {
    const d = (rand() - 0.5) * strength;
    for (let j = 0; j < 3; j++) px.data[i + j] += d;
  }
  c.putImageData(px, 0, 0);
}
function timber(vertical: boolean) {
  const rand = random(715);
  return painted(
    768,
    768,
    (c) => {
      if (vertical) {
        c.translate(768, 0);
        c.rotate(pi / 2);
      }
      c.fillStyle = "#daa87f";
      c.fillRect(0, 0, 768, 768);
      for (let i = 0; i < 2400; i++) {
        const y = rand() * 810 - 20,
          x = rand() * 950 - 220,
          t = rand();
        c.strokeStyle =
          rand() > 0.37 ? "rgba(49,8,0," + rand() * 0.22 + ")" : "rgba(255,244,189," + rand() * 0.32 + ")";
        c.lineWidth = 0.2 + t ** 4 * 4;
        c.beginPath();
        for (let j = 0; j < 24; j++) {
          const dx = x + j * 24;
          c.lineTo(
            dx,
            y +
              sin(dx * 0.016) * 3 +
              sin(y * 0.063 + dx * 0.026) * 2 +
              cos(y * 0.029 + dx * 0.012) * 7 +
              rand() * 1.2,
          );
        }
        c.stroke();
      }
      wear(c, 768, 768, 85, 12);
    },
    "polish",
  );
}
export function fabrics() {
  const oak = timber(false),
    grain = timber(true);
  const velvet = painted(512, 512, (c) => {
    c.fillStyle = "#eeeade";
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 512; i += 4) {
      c.fillStyle = "#45271619";
      c.fillRect(0, i, 512, 1);
      c.fillRect(i, 0, 1, 512);
    }
    wear(c, 512, 512, 88, 47);
  });
  const plaid = painted(512, 512, (c) => {
    c.fillStyle = "#c61d24";
    c.fillRect(0, 0, 512, 512);
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 512; i += 128) {
        c.fillStyle = "#041d26b5";
        c.fillRect(i + 8, 0, 46, 512);
        c.fillStyle = "#0a1824a8";
        c.fillRect(i + 61, 0, 6, 512);
        c.fillStyle = "#ffffcd8f";
        c.fillRect(i + 19, 0, 4, 512);
        c.fillStyle = "#2b0c10ab";
        c.fillRect(i + 87, 0, 18, 512);
        c.fillStyle = "#e7bb59";
        c.fillRect(i + 95, 0, 2, 512);
        c.fillStyle = "#ffffdfad";
        c.fillRect(i + 115, 0, 1, 512);
      }
      c.translate(512, 0);
      c.rotate(pi / 2);
    }
    for (let i = -512; i < 512; i += 4) {
      c.strokeStyle = "#ffddb12a";
      c.beginPath();
      c.moveTo(i, 0);
      c.lineTo(i + 512, 512);
      c.stroke();
    }
    wear(c, 512, 512, 431, 24);
  });
  const jacquard = painted(768, 768, (c) => {
    c.fillStyle = "#e4dac1";
    c.fillRect(0, 0, 768, 768);
    for (let i = -12; i < 12; i++)
      for (let j = -5; j < 6; j++) {
        c.save();
        c.translate(i * 84 + 376, (j * 2 + (i & 1)) * 84 + 376);
        c.rotate(pi / 4);
        c.strokeStyle = "#79553270";
        c.lineWidth = 3;
        c.strokeRect(-59, -59, 118, 118);
        c.strokeStyle = "#ffffe9";
        c.lineWidth = 2;
        c.strokeRect(-54, -54, 108, 108);
        c.fillStyle = "#aa865f";
        star(c, 0, 0, 13);
        c.restore();
      }
    wear(c, 768, 768, 879, 25);
  });
  const silk = painted(512, 512, (c) => {
    c.fillStyle = "#eddebf";
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 8; i++) {
      c.fillStyle = "#bc855f";
      c.fillRect(i * 64 + 10, 0, 1, 512);
      c.fillRect(i * 64 + 55, 0, 1, 512);
      for (let j = 0; j < 8; j++) star(c, i * 64 + 32, (j + 0.5 * (i % 2)) * 64, 8, 4, 0.27);
    }
    wear(c, 512, 512, 124, 25);
  });
  const runner = painted(768, 2048, (c) => {
    c.fillStyle = "#82202a";
    c.fillRect(0, 0, 768, 2048);
    function frame(a: number, w: number, color: string) {
      c.lineWidth = w;
      c.strokeStyle = color;
      c.strokeRect(a, a, 768 - a * 2, 2048 - a * 2);
    }
    frame(7, 14, "#431520");
    frame(19, 6, "#dfb57b");
    frame(56, 61, "#20363c");
    frame(57, 46, "#be4c2e");
    frame(55, 39, "#183c43");
    frame(95, 9, "#eca966");
    frame(108, 4, "#e7b781");
    for (let j = 0; j < 2; j++) {
      for (let i = 55; i < 2010; i += 48) {
        c.fillStyle = "#dca95f";
        star(c, 56, i, 21, 4, 0.51);
        c.fillStyle = "#af362c";
        star(c, 56, i, 11, 4);
        if (i < 685) {
          c.fillStyle = "#edd09b";
          star(c, i + 51, 56, 19, 8);
        }
      }
      c.translate(768, 2048);
      c.rotate(pi);
    }
    function motif(x: number, y: number, s: number) {
      c.save();
      c.translate(x, y);
      c.scale(s, s);
      for (let j = 0; j < 8; j++) {
        c.fillStyle = "#ca632d";
        c.fillRect(-4, -118, 8, 56);
        c.fillStyle = "#bea474";
        star(c, 0, -120, 26, 4, 0.57);
        c.fillStyle = "#355252";
        star(c, 0, -120, 18, 4, 0.57);
        c.fillStyle = "#b75436";
        c.fillRect(19, -84, 13, 13);
        c.rotate(pi / 4);
      }
      c.fillStyle = "#d49252";
      star(c, 0, 0, 103, 8, 0.65);
      c.fillStyle = "#20353c";
      star(c, 0, 0, 96, 8, 0.63);
      c.fillStyle = "#842332";
      star(c, 0, 0, 63, 8, 0.73);
      c.fillStyle = "#f4b771";
      star(c, 0, 0, 50);
      c.fillStyle = "#8e2923";
      star(c, 0, 0, 26);
      c.restore();
    }
    for (let i = 0; i < 9; i++) {
      const y = i * 204 + 208;
      motif(195, y, 0.5);
      motif(573, y, 0.5);
      if (i % 2) motif(384, y, 0.59);
      else motif(384, y, 1.17);
    }
    for (let i = 0; i < 2048; i += 4) {
      c.fillStyle = i % 8 ? "#0109141f" : "#f5dfb916";
      c.fillRect(0, i, 768, 1.6);
    }
    wear(c, 768, 2048, 2984, 30);
  });
  const sky = painted(
    1024,
    1024,
    (c) => {
      c.fillStyle = "#16505a";
      c.fillRect(0, 0, 1024, 1024);
      const rand = random(8421);
      for (let i = 0; i < 400; i++) {
        c.fillStyle = i % 3 === 0 ? "#f7d57d" : "#99aca1";
        star(c, rand() * 1024, rand() * 1024, 1 + rand() ** 6 * 8, 4, 0.25);
      }
      wear(c, 1024, 1024, 822, 18);
    },
    "polish",
  );
  const plisse = painted(
    1024,
    64,
    (c) => {
      for (let i = 0; i < 1024; i++) {
        const g = 1 - (i % 16) / 78;
        c.fillStyle = "rgb(" + 255 * g + "," + 211 * g + "," + 139 * g + ")";
        c.fillRect(i, 0, 1, 64);
      }
      c.fillStyle = "#8a341a";
      c.fillRect(0, 3, 1024, 2);
      c.fillRect(0, 58, 1024, 2);
    },
    "lamp",
  );
  return { oak, grain, velvet, plaid, jacquard, silk, runner, sky, plisse };
}

export type Fabrics = ReturnType<typeof fabrics>;
