import {
  type Parent,
  group,
  ring,
  cyl,
  ball,
  box,
  hoop,
  lathe,
  pi,
  rod,
  V,
  mat,
  paint,
  mesh,
  tau,
} from "./craft";
import type { Finish } from "./finishes";
import { PlaneGeometry } from "three";

function helmet(p: Parent, f: Finish) {
  const b = group(p, 0, 0, 0, -0.19);
  box(b, f.walnut, 0.91, 0.085, 0.446, 0, 0.038, 0, 0.041);
  box(b, f.brass, 0.85, 0.019, 0.43, 0, 0.078, 0, 0.008);
  const collar = lathe(b, f.patina, [
    [0.44, 0.09],
    [0.44, 0.141],
    [0.36, 0.19],
    [0.26, 0.263],
    [0.23, 0.32],
  ]);
  collar.scale.z = 0.71;
  for (const y of [0.253, 0.301, 0.338]) hoop(b, f.brass, 0.246, 0.021, 0, y);
  ball(b, f.brass, 0.288, 0.294, 0.288, 0, 0.53);
  for (const angle of [0, pi / 2, -pi / 2]) {
    const q = group(b, 0, 0.523, 0, angle);
    const r = angle === 0 ? 0.185 : 0.111;
    cyl(q, f.patina, r + 0.03, 0.091, 0, 0, 0.253).rotation.x = pi / 2;
    ring(q, f.pale, r, 0.022, 0, 0, 0.305);
    ball(q, f.deep, r, r, 0.039, 0, 0, 0.303);
    for (const i of [-1, 0, 1]) {
      const h = r * Math.sqrt(1 - (0.46 * i) ** 2);
      rod(q, f.brass, V(0.46 * i * r, -h, 0.34), V(0.46 * i * r, h, 0.34), 0.008);
      rod(q, f.brass, V(-h, 0.46 * i * r, 0.34), V(h, 0.46 * i * r, 0.34), 0.008);
    }
    for (let j = 0; j < 10; j++) {
      const a = (tau * j) / 10;
      ball(q, f.patina, 0.008, 0.008, 0.009, r * Math.cos(a), r * Math.sin(a), 0.327, 8);
    }
  }
  ring(b, f.brass, 0.073, 0.014, 0, 0.815);
  for (const y of [0.24, 0.29]) cyl(b, f.brass, 0.274, 0.011, 0, y);
}

function chart(p: Parent, f: Finish) {
  const texture = paint(
    768,
    (c, w) => {
      const h = 420;
      c.fillStyle = "#113940";
      c.fillRect(0, 0, w, h);
      c.strokeStyle = "#34565b";
      c.lineWidth = 1;
      for (let i = 0; i < 768; i += 35) {
        c.beginPath();
        c.moveTo(i, 0);
        c.lineTo(i, h);
        c.stroke();
        c.beginPath();
        c.moveTo(0, i);
        c.lineTo(w, i);
        c.stroke();
      }
      for (let j = 0; j < 13; j++) {
        c.strokeStyle = j % 4 ? "#81b0ab" : "#d5b067";
        c.lineWidth = j % 4 ? 1.6 : 3;
        c.beginPath();
        for (let i = 0; i <= 300; i++) {
          const a = (tau * i) / 300;
          const r =
            1 +
            0.072 * Math.cos(4 * a) +
            0.22 * Math.sin(2 * a) +
            0.05 * Math.cos(9 * a + j * 0.17) +
            0.021 * Math.sin(23 * a);
          c.lineTo(385 + (122 + 16 * j) * r * Math.cos(a), 225 + (41 + 13 * j) * r * Math.sin(a));
        }
        c.closePath();
        c.stroke();
      }
      c.fillStyle = "#f2d49e";
      c.textAlign = "center";
      c.font = "bold 27px Georgia";
      c.fillText("M A N T A", 383, 232);
      c.strokeStyle = "#deb572";
      c.lineWidth = 2;
      c.strokeRect(19, 18, 730, 384);
      c.translate(649, 98);
      c.beginPath();
      c.arc(0, 0, 43, 0, tau);
      c.stroke();
      for (let i = 0; i < 8; i++) {
        c.rotate(pi / 4);
        c.beginPath();
        c.moveTo(-6, 0);
        c.lineTo(0, i % 2 ? 53 : 31);
        c.lineTo(5, 0);
        c.fill();
      }
    },
    420,
  );
  box(p, f.walnut, 1.4, 0.793, 0.092, 0, 0.399, 0, 0.033);
  box(p, f.brass, 1.34, 0.739, 0.031, 0, 0.399, 0.045, 0.009);
  mesh(p, new PlaneGeometry(1.288, 0.694), mat(0xffffff, 0.87, 0, texture), 0, 0.399, 0.063);
}

export function collection(p: Parent, f: Finish, side: number) {
  const b = group(p, 0, 1.26, 0.35);
  if (side < 0) helmet(b, f);
  else chart(b, f);
  for (const sign of [-1, 1]) {
    const o = group(b, sign * 1.023, 0, 0.037);
    if (sign === side) {
      for (let j = 0; j < 4; j++) {
        const v = group(o, 0, j * 0.097, 0, 0.11 * Math.sin(j * 3.9));
        box(v, [f.orange, f.patina, f.velvet, f.deep][j], 0.423, 0.095, 0.351, 0, 0.048, 0, 0.015);
        box(v, f.brass, 0.265, 0.012, 0.01, 0, 0.051, 0.174);
      }
      ball(o, f.marble, 0.108, 0.114, 0.108, 0, 0.503, 0);
      hoop(o, f.brass, 0.121, 0.008, 0, 0.507);
    } else {
      lathe(o, f.ceramic, [
        [0, 0],
        [0.114, 0],
        [0.148, 0.054],
        [0.18, 0.246],
        [0.164, 0.35],
        [0.081, 0.472],
        [0.075, 0.573],
        [0.089, 0.601],
        [0.054, 0.601],
        [0.053, 0.56],
      ]);
      hoop(o, f.brass, 0.086, 0.014, 0, 0.603);
      hoop(o, f.brass, 0.181, 0.009, 0, 0.245);
    }
  }
}
