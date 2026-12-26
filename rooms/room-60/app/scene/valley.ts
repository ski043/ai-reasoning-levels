import * as T from "three";
import { Kit, flat, outside, random, paint, gradient, poly } from "./kit";

function panorama() {
  const rand = random(2027);
  return paint(4096, 2304, (c) => {
    const sky = c.createLinearGradient(0, 510, 0, 1330);
    sky.addColorStop(0, "#0b1235");
    sky.addColorStop(0.43, "#172d65");
    sky.addColorStop(0.71, "#455493");
    sky.addColorStop(0.91, "#ad779a");
    sky.addColorStop(1, "#ffac8d");
    c.fillStyle = sky;
    c.fillRect(0, 0, 4096, 2304);
    for (let i = 0; i < 4100; i++) {
      const x = rand() * 4096,
        y = rand() * 1180,
        r = 0.3 + rand() ** 6 * 1.65;
      c.fillStyle = "rgba(255,246,222," + (0.3 + rand() * 0.7) + ")";
      c.beginPath();
      c.arc(x, y, r, 0, 7);
      c.fill();
      if (r > 1.7) gradient(c, x, y, 9, "#ffdfa78d", "#ffdfa700");
    }
    const mx = 1860,
      my = 944;
    gradient(c, mx, my, 390, "#ffe4bf88", "#ffb68a30", "#ff868000");
    gradient(c, mx, my, 135, "#ffeec5cc", "#ffddac87", "#ffe3a100");
    c.save();
    c.beginPath();
    c.arc(mx, my, 74, 0, 7);
    c.clip();
    c.fillStyle = "#fff2ca";
    c.fillRect(mx - 80, my - 80, 160, 160);
    gradient(c, mx - 25, my - 30, 110, "#fffceb", "#ffdfa6");
    for (let i = 0; i < 210; i++) {
      c.fillStyle = "#f5b18a10";
      c.beginPath();
      c.arc(mx + rand() * 150 - 75, my + rand() * 150 - 75, rand() * 9, 0, 7);
      c.fill();
    }
    c.restore();
    for (let i = 0; i < 69; i++) {
      const x = rand() * 4096,
        y = 875 + rand() * 285,
        w = rand() * 170 + 28;
      c.fillStyle = i % 2 ? "#ffbcc83d" : "#ffdda828";
      for (let j = 0; j < 6; j++) {
        c.beginPath();
        c.ellipse(x + rand() * w, y + rand() * 20, w * rand(), rand() * 3 + 0.4, -0.028, 0, 7);
        c.fill();
      }
    }
    // Serrated, snow-covered ridges recede into the twilight.
    for (let k = 0; k < 4; k++) {
      const height = (x: number) =>
        1110 +
        k * 30 +
        24 * Math.sin(x * 0.013 + k * 2) +
        32 * Math.sin(x * 0.007 - k) +
        12 * Math.sin(x * 0.044 + k) +
        5 * Math.cos(x * 0.093) +
        3 * Math.sin(x * 0.26) +
        (k > 1 ? 35 * Math.cos((x - 2020) * 0.006) : 0) -
        (k === 0 ? 132 * Math.max(0, 1 - Math.abs(x - 2100) / 240) : 0);
      const dark = ["#616093", "#41487b", "#283660", "#192646"][k];
      const snow = ["#b5b5e4", "#7888be", "#465990", "#253863"][k];
      for (let x = 0; x < 4096; x += 2) {
        const y = height(x) + rand() * 3;
        c.fillStyle = dark;
        c.fillRect(x, y, 3, 1340 - y);
        const s = Math.max(0, (1140 + k * 26 - y) * 0.52 + rand() * 8);
        poly(
          c,
          snow,
          x,
          y,
          x + 3,
          y,
          x + 3,
          y + s * 0.46,
          x,
          y + s * (0.5 + 0.35 * Math.sin(x * 0.11) + 0.25 * rand()),
        );
        if (k > 1) {
          const h = rand() * 13;
          poly(c, dark, x - 3, y + 3, x, y - h, x + 3, y + 3);
        }
      }
    }
    const water = c.createLinearGradient(0, 1210, 0, 1540);
    water.addColorStop(0, "#936798");
    water.addColorStop(0.23, "#3a497e");
    water.addColorStop(1, "#132144");
    c.fillStyle = water;
    c.fillRect(0, 1210, 4096, 1100);
    for (let i = 0; i < 12000; i++) {
      const x = rand() * 4096,
        y = 1210 + rand() * 455;
      c.fillStyle = i % 2 ? "#ffcfb42a" : "#091c5026";
      c.fillRect(x, y, 3 + rand() * 45, rand() * 1.9);
    }
    for (let i = 0; i < 600; i++) {
      const y = rand() * 560,
        x = mx + (rand() - rand()) * (58 + y * 0.3);
      c.fillStyle = "#ffdfa969";
      c.fillRect(x, 1210 + y, rand() * 24, rand() * 2);
    }
    for (let x = 0; x < 4096; x += 6) {
      const y = 1209 - rand() * 19;
      c.fillStyle = "#202443";
      c.fillRect(x, y, 7, 1214 - y);
      poly(c, "#131e39", x - 3, y, x + 3, y - rand() * 6, x + 9, y);
      if (rand() < 0.66) {
        const color = rand() < 0.5 ? "#ffcc79" : "#ff9063";
        gradient(c, x, y + 4, 7, color + "ac", color + "00");
        c.fillStyle = color;
        c.fillRect(x, y + 4, 2.4, 2.1);
        for (let j = 0; j < 12; j++) {
          c.fillStyle = color + "7a";
          c.fillRect(x + rand() * 9 - 5, 1215 + rand() ** 2 * 68, rand() * 5, rand() * 2);
        }
      }
    }
    for (let x = 0; x < 4096; x += 3) {
      const y = 1510 - 215 * Math.min(1, Math.abs(x - 1950) / 550) + 26 * Math.cos(x * 0.022);
      c.fillStyle = "#121e3b";
      c.fillRect(x, y, 4, 2304 - y);
      const h = rand() * 34;
      poly(c, "#101c39", x - 7, y + 6, x, y - h, x + 7, y + 6);
    }
  });
}

export function valley(k: Kit) {
  const { add, box, cyl, ball, glow } = k;
  const rand = random(63);
  const arc = new T.PlaneGeometry(1, 1, 320, 1);
  const p = arc.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) * 2 * Math.PI;
    // Mirror the outer mountains around the back of the building.
    const u = Math.abs(a) <= Math.PI / 2 ? a : Math.sign(a) * (Math.PI - Math.abs(a));
    arc.attributes.uv.setX(i, 0.5 + u / 3.2);
    p.setXYZ(i, Math.sin(a) * 108, p.getY(i) * 194.4 + 1.65, -Math.cos(a) * 108);
  }
  add(arc, flat("#ffffff", panorama()), 0, 0, 0);
  const roof = outside("#233158"),
    ice = outside("#bbcdef"),
    red = outside("#ac3940");
  const cx = 5.7,
    cz = -17.6;
  // Each eave rises at the four corners.
  function eaves(y: number, r: number, mat: ReturnType<typeof flat>) {
    for (let side = 0; side < 4; side++) {
      const g = new T.PlaneGeometry(1, 1, 16, 6);
      const v = g.attributes.position;
      for (let i = 0; i < v.count; i++) {
        const t = v.getY(i) + 0.5,
          u = 2 * v.getX(i),
          w = r * (1 - 0.76 * t);
        v.setXYZ(i, u * w, r * (0.53 * t * t + 0.145 * u ** 4 * (1 - t)), w);
      }
      g.computeVertexNormals();
      add(g, mat, cx, y, cz, 0, (side * Math.PI) / 2);
    }
  }
  cyl(outside("#192344"), cx, -4.6, cz, 2.1, 7, 3.2, 8);
  for (let i = 0; i < 5; i++) {
    const y = -1 + i * 1.27,
      r = 2.85 - i * 0.255;
    box(red, cx, y + 0.43, cz, r, 0.99, r);
    box(flat("#ffb458"), cx, y + 0.48, cz, r + 0.04, 0.61, r + 0.04);
    for (const a of [-1, 1]) {
      for (let j = -4; j <= 4; j++) {
        box(red, cx + (j * r) / 8, y + 0.54, cz + a * (r / 2 + 0.05), j % 2 ? 0.035 : 0.096, 0.88, 0.08);
        box(red, cx + a * (r / 2 + 0.05), y + 0.54, cz + (j * r) / 8, 0.08, 0.88, j % 2 ? 0.035 : 0.096);
        box(red, cx + (j * r) / 5.5, y + 0.13, cz + a * r * 0.72, 0.052, 0.35, 0.05);
      }
      box(red, cx, y + 0.29, cz + a * r * 0.72, r * 1.53, 0.057, 0.065);
      for (const b of [-1, 1]) {
        cyl(red, cx + a * r * 0.7, y + 0.45, cz + b * r * 0.7, 0.063, 1.05);
        ball(flat("#ff9948"), cx + a * r * 0.85, y + 0.79, cz + b * r * 0.85, 0.074, 0.13, 0.074);
      }
    }
    box(roof, cx, y, cz, r * 1.6, 0.12, r * 1.6);
    box(red, cx, y + 0.88, cz, r * 1.53, 0.11, r * 1.53);
    eaves(y + 0.91, r, roof);
    eaves(y + 1.025, r, ice);
    glow("#ff792a", cx, y + 0.53, cz + r * 0.68, r * 1.6, 0.33, false);
  }
  cyl(roof, cx, 6.48, cz, 0.026, 1.83, 0.092);
  for (let j = 0; j < 8; j++) cyl(outside("#e19b56"), cx, 5.99 + j * 0.13, cz, 0.21 - j * 0.017, 0.057);
  ball(flat("#ffca69"), cx, 7.42, cz, 0.09);
  glow("#ffb544", cx, 7.42, cz, 0.92, 0.52, false);

  function pine(x: number, y: number, z: number, h: number) {
    cyl(outside("#1c1933"), x, y + h * 0.44, z, 0.025, h * 0.88, h * 0.034, 7);
    for (let i = 0; i < 9; i++) {
      const w = h * (0.186 - 0.018 * i),
        yy = y + h * (0.26 + 0.082 * i);
      // Drooping sprays with jagged tips and a smaller cap of snow.
      const tips = Array.from({ length: 36 }, (_, j) => [1 - 0.32 * (j % 2) - 0.18 * rand(), rand() * 0.27]);
      for (const cap of [false, true]) {
        const g = new T.CylinderGeometry(0.04, 1, 1, 36, 2, true);
        const p = g.attributes.position;
        for (let v = 0; v < p.count; v++) {
          const [l, dip] = tips[(v % 37) % 36],
            t = p.getY(v) + 0.5;
          const b = w * (cap ? 0.88 : 1) * l;
          p.setXYZ(
            v,
            p.getX(v) * b,
            h * 0.119 * t - w * (1 - t) * (dip + 0.125 * l) + (cap ? h * 0.015 : 0),
            p.getZ(v) * b,
          );
        }
        g.computeVertexNormals();
        add(g, outside(cap ? (i % 2 ? "#abbce0" : "#98acd6") : "#162e4c"), x, yy, z, 0, i * 3);
      }
    }
    cyl(ice, x, y + h * 0.96, z, 0.003, h * 0.122, h * 0.023, 7);
  }
  for (let i = 0; i < 33; i++) {
    const x = (rand() < 0.5 ? 1 : -1) * (3.85 + rand() * 15),
      z = -8 - rand() * 16;
    pine(x, -5, z, 4 + rand() * 4.2);
  }
  pine(-4.42, -3.6, -8.7, 8.32);
  pine(5.5, -3.1, -8.4, 7.4);
  for (const side of [-1, 1])
    for (let j = 0; j < 12; j++) {
      pine(side * (9 + rand() * 10), -5, -6 + j * 1.77, 5.4 + rand() * 4.8);
    }
  for (let i = 0; i < 22; i++) {
    const x = (rand() < 0.5 ? -1 : 1) * (2 + rand() * 13),
      z = -8 - rand() * 9;
    box(roof, x, -3.25, z, 2, 3, 2);
    for (const s of [-1, 1]) {
      box(ice, x, -1.515, z + s * 0.599, 2.35, 0.123, 1.34, 0, 0, 0, s * 0.421);
      box(roof, x, -1.63, z + s * 0.598, 2.37, 0.145, 1.35, 0, 0, 0, s * 0.421);
    }
    for (let j = 0; j < 4; j++) box(flat("#ffc274"), x - 0.74 + j * 0.48, -2.25, z + 1.01, 0.36, 0.44, 0.02);
  }
  box(outside("#455a85"), 0, -5.16, -1, 52, 0.6, 48);
  for (let i = 0; i < 42; i++) {
    const x = rand() * 29 - 14.5,
      z = -6 - rand() * 20;
    ball(outside("#819ac2"), x, -5, z, 2.5, rand() * 1.5, 2, 0, 0, 0, 8);
  }
}
