import * as T from "three";
import { basic, canvasMap, randomSequence, surface, TAU } from "./forms";

function timber(planks = false) {
  const rand = randomSequence(372);
  const size = 1024;
  const map = canvasMap(size, size, (c) => {
    const data = c.createImageData(size, size);
    const plankWidth = size / 16;
    const variations = Array.from({ length: 16 }, () => rand() * 0.34 + 0.86);
    for (let i = 0; i < size; i++)
      for (let j = 0; j < size; j++) {
        const x = planks ? i : j,
          y = planks ? j : i;
        const off = (y / size) * TAU;
        const arc = 1.35 * Math.sin(off + Math.cos(0.03 * x) * 2) + 4.5 * Math.sin(0.006 * x + off);
        const line = x + arc + 0.53 * Math.cos(0.35 * x + off * 3);
        const grain =
          0.97 +
          0.093 * Math.sin(line * 1.53) +
          0.07 * Math.sin(line * 0.34) +
          0.042 * Math.cos(line * 2.8) +
          rand() * 0.14 +
          0.12 * Math.cos(0.07 * x);
        let k = grain;
        if (planks) {
          k *= variations[Math.floor(x / plankWidth)];
          if (x % plankWidth === 0 || (y + Math.floor(x / plankWidth) * 193) % 512 === 0) k *= 0.26;
          if (x % plankWidth === 1) k *= 1.25;
        }
        const a = (j * size + i) * 4;
        data.data[a] = k * (planks ? 133 : 145);
        data.data[a + 1] = k * (planks ? 73 : 65);
        data.data[a + 2] = k * (planks ? 42 : 31);
        data.data[a + 3] = 255;
      }
    c.putImageData(data, 0, 0);
  });
  if (planks) map.repeat.set(2, 2);
  return map;
}

function textile() {
  const rand = randomSequence(987);
  const t = canvasMap(512, 512, (c) => {
    const d = c.createImageData(512, 512);
    for (let i = 0; i < 512; i++)
      for (let j = 0; j < 512; j++) {
        const k = (j * 512 + i) * 4;
        d.data[k] = d.data[k + 1] = d.data[k + 2] = 205 + rand() * 49 - 11 * ((i + j) % 3);
        d.data[k + 3] = 255;
      }
    c.putImageData(d, 0, 0);
  });
  t.repeat.set(3, 3);
  return t;
}

export function carpet() {
  const rand = randomSequence(632);
  const map = canvasMap(1536, 1536, (c) => {
    c.translate(768, 768);
    c.fillStyle = "#125266";
    c.fillRect(-768, -768, 1536, 1536);
    function ring(r: number, w: number, color: string) {
      c.strokeStyle = color;
      c.lineWidth = w;
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.stroke();
    }
    const gold = "#e6b978",
      ink = "#083549",
      blue = "#328394",
      paper = "#f9dda4";
    for (const [n, r] of [
      [96, 585],
      [64, 377],
      [48, 226],
    ]) {
      c.save();
      for (let i = 0; i < n; i++) {
        c.rotate(TAU / n);
        c.beginPath();
        c.moveTo(-17, r);
        c.quadraticCurveTo(-4, r - 28, 0, r - 111);
        c.quadraticCurveTo(6, r - 25, 17, r);
        c.closePath();
        c.strokeStyle = blue;
        c.lineWidth = 2;
        c.stroke();
      }
      c.restore();
    }
    ring(684, 161, ink);
    ring(738, 5, gold);
    ring(751, 14, gold);
    ring(717, 12, blue);
    ring(697, 4, paper);
    ring(630, 6, gold);
    ring(606, 12, blue);
    ring(591, 5, paper);
    ring(403, 4, gold);
    ring(417, 2, gold);
    ring(452, 12, ink);
    ring(464, 3, blue);
    ring(236, 8, ink);
    ring(224, 4, gold);
    ring(180, 4, gold);
    ring(136, 20, ink);
    ring(118, 4, paper);
    for (let i = 0; i < 64; i++) {
      c.rotate(TAU / 64);
      c.strokeStyle = gold;
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(-32, 664);
      c.lineTo(0, 638);
      c.lineTo(32, 664);
      c.lineTo(0, 688);
      c.closePath();
      c.stroke();
      c.fillStyle = blue;
      c.beginPath();
      c.arc(0, 664, 9, 0, TAU);
      c.fill();
      c.fillStyle = gold;
      c.fillRect(0, 424, 3, i % 4 === 0 ? 30 : 13);
    }
    for (let i = 0; i < 16; i++) {
      c.rotate(TAU / 16);
      const r = i % 2 === 0 ? 393 : 286;
      c.beginPath();
      c.moveTo(0, r);
      c.lineTo(54, 84);
      c.lineTo(0, 0);
      c.closePath();
      c.fillStyle = gold;
      c.fill();
      c.beginPath();
      c.moveTo(0, r);
      c.lineTo(-54, 84);
      c.lineTo(0, 0);
      c.closePath();
      c.fillStyle = ink;
      c.fill();
      c.strokeStyle = gold;
      c.lineWidth = 3;
      c.stroke();
    }
    ring(30, 51, ink);
    ring(42, 7, paper);
    for (let i = 0; i < 220000; i++) {
      c.fillStyle = rand() < 0.5 ? "#00182430" : "#fff2c421";
      c.fillRect(rand() * 1536 - 768, rand() * 1536 - 768, 2, 3);
    }
  });
  return surface(0xffffff, 1, 0, map);
}

export function reflection() {
  const tex = canvasMap(1024, 512, (c) => {
    c.fillStyle = "#1e1413";
    c.fillRect(0, 0, 1024, 512);
    c.fillStyle = "#452a20";
    c.fillRect(0, 300, 1024, 212);
    c.fillStyle = "#91e4ff";
    c.fillRect(123, 175, 266, 122);
    c.fillStyle = "#2373a8";
    c.fillRect(123, 257, 266, 38);
    c.fillStyle = "#ffefc8";
    for (const [x, y, w, h] of [
      [0, 150, 1024, 16],
      [0, 315, 1024, 7],
      [55, 187, 36, 90],
      [418, 187, 36, 90],
      [580, 170, 22, 115],
      [843, 180, 68, 70],
      [920, 170, 18, 116],
      [0, 65, 1024, 13],
    ])
      c.fillRect(x, y, w, h);
  });
  tex.mapping = T.EquirectangularReflectionMapping;
  return tex;
}

export function finishes() {
  const wood = timber(),
    fabric = textile();
  const lamps = basic(0xffedb1);
  lamps.map = canvasMap(512, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#ffb966");
    g.addColorStop(0.17, "#fff5da");
    g.addColorStop(0.67, "#ffffff");
    g.addColorStop(1, "#ffc981");
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 32; i++) {
      c.fillStyle = "#b0622a77";
      c.fillRect(i * 16, 0, 3, 256);
      c.fillStyle = "#ffffffb2";
      c.fillRect(i * 16 + 4, 0, 2, 256);
    }
  });
  return {
    gold: surface(0xffc378, 0.26, 0.78),
    rim: surface(0xffdc8f, 0.23, 0.6),
    copper: surface(0xb66531, 0.33, 0.7),
    steel: surface(0x1f3440, 0.34, 0.64),
    deep: surface(0x09191e, 0.44, 0.27),
    enamel: surface(0x15404a, 0.36, 0.25),
    wall: surface(0x11505a, 0.55, 0.14),
    walnut: surface(0xffffff, 0.4, 0.08, wood),
    mahogany: surface(0x985e48, 0.46, 0.1, wood),
    floor: surface(0xf8e2ce, 0.42, 0.14, timber(true)),
    cream: surface(0xffefd2, 0.91, 0, fabric),
    pearl: surface(0xfffcf1, 0.88, 0, fabric),
    velvet: surface(0x007387, 0.78, 0, fabric),
    aqua: surface(0x269aaa, 0.77, 0, fabric),
    ochre: surface(0xf2a740, 0.87, 0, fabric),
    piping: surface(0xeab96b, 0.52, 0.21),
    lamps,
    strip: basic(0xffc562),
    red: surface(0xf2170b, 0.23, 0.29),
  };
}
export type Finishes = ReturnType<typeof finishes>;
