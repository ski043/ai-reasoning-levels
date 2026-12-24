import * as T from "three";
import { box, canvasMap, group, mesh, Parent, randomSequence, TAU, torus } from "./forms";
import { Finishes } from "./finishes";

// Three hand-composed night seascapes in the lounge, and a sunrise over the bed.
function print(index: number) {
  const rand = randomSequence(2460 + index);
  const wide = index === 3;
  const w = wide ? 1536 : 512,
    h = wide ? 512 : 768;
  return canvasMap(w, h, (c) => {
    const horizon = h * 0.56;
    const sky = c.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, wide ? "#441738" : "#061732");
    sky.addColorStop(0.68, wide ? "#da5437" : "#136580");
    sky.addColorStop(1, wide ? "#ffbf6a" : "#65b7b8");
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#ffecb1";
    for (let i = 0; i < 130; i++)
      c.fillRect(rand() * w, rand() * horizon * 0.81, rand() * 3 + 1, rand() * 3 + 1);
    const x = w * [0.655, 0.5, 0.325, 0.524][index],
      y = horizon * (wide ? 0.86 : 0.55);
    c.fillStyle = "#ffe29a";
    c.beginPath();
    c.arc(x, y, wide ? 114 : 74, 0, TAU);
    c.fill();
    if (index !== 1 && !wide) {
      c.fillStyle = sky;
      c.beginPath();
      c.arc(x + (index === 0 ? -34 : 34), y - 22, 73, 0, TAU);
      c.fill();
    }
    c.strokeStyle = "#eac57e";
    c.lineWidth = 2;
    for (let j = 0; j < 3; j++) {
      c.beginPath();
      c.arc(x, y, (wide ? 127 : 92) + j * 7, 0, TAU);
      c.stroke();
    }
    for (let i = 0; i < 3; i++)
      for (const dir of [-1, 1]) {
        c.fillStyle = ["#345570", "#143954", "#07263a"][i];
        c.beginPath();
        c.moveTo(dir < 0 ? w : 0, horizon);
        for (let a = 0; a < 0.47; a += 0.006) {
          const v = dir < 0 ? 1 - a : a;
          const level = Math.max(0, (0.4 - 0.08 * i - a) * (1 + 0.3 * Math.sin(v * 28) + 0.51 * rand()));
          c.lineTo(v * w, horizon - level * horizon);
        }
        c.lineTo(dir < 0 ? w : 0, horizon);
        c.fill();
      }
    c.fillStyle = "#073f52";
    c.fillRect(0, horizon, w, h - horizon);
    for (let i = 0; i < 48; i++) {
      c.beginPath();
      c.moveTo(0, h);
      for (let a = 0; a <= w; a += 3) {
        const b = horizon + (h - horizon) * (i / 46);
        c.lineTo(a, b + (3 + (13 * i) / 46) * Math.sin(a * 0.022 + i * 0.3) * Math.cos(i * 0.62 + a * 0.007));
      }
      c.lineTo(w, h);
      c.fillStyle = i % 2 === 0 ? "#093448" : "#186075";
      c.fill();
      c.strokeStyle = i % 4 === 0 ? "#d9a654" : "#559498";
      c.lineWidth = 1.8;
      c.stroke();
    }
    for (let i = 0; i < 245; i++) {
      c.fillStyle = rand() > 0.41 ? "#fcd886" : "#f7ac4d";
      const t = rand();
      c.fillRect(
        x + (rand() - 0.5) * (49 + t * 111),
        horizon + t * (h - horizon),
        rand() * 26,
        2 + rand() * 3,
      );
    }
    if (wide || index === 1) {
      c.translate(w * 0.349, horizon + 41);
      c.fillStyle = "#031e2e";
      c.beginPath();
      c.moveTo(-61, 0);
      c.lineTo(60, 0);
      c.lineTo(37, 13);
      c.lineTo(-39, 13);
      c.fill();
      c.fillRect(-2, -101, 4, 101);
      c.beginPath();
      c.moveTo(-5, -98);
      c.lineTo(-46, -6);
      c.lineTo(-6, -6);
      c.fill();
      c.fillStyle = "#ffcd78";
      c.beginPath();
      c.moveTo(5, -90);
      c.quadraticCurveTo(44, -54, 44, -8);
      c.lineTo(5, -8);
      c.fill();
    }
  });
}

export function gallery(p: Parent, m: Finishes) {
  for (let i = 0; i < 4; i++) {
    const wide = i === 3,
      w = wide ? 3.07 : 0.962,
      h = wide ? 1.02 : 1.443;
    const g = group(p, wide ? -4.743 : 4.795, wide ? 2.932 : 2.203, wide ? 0.13 : -0.864 + 1.61 * i);
    g.rotation.y = wide ? Math.PI / 2 : -Math.PI / 2;
    box(g, m.mahogany, 0, 0, 0, w + 0.14, h + 0.14, 0.116, 0.034);
    box(g, m.gold, 0, 0, 0.06, w + 0.075, h + 0.075, 0.045, 0.02);
    const ink = print(i);
    const painting = new T.MeshStandardMaterial({
      map: ink,
      roughness: 0.7,
      emissiveMap: ink,
      emissive: 0x656565,
    });
    mesh(g, new T.PlaneGeometry(w, h), painting, 0, 0, 0.085);
    if (!wide) torus(g, m.gold, 0, -h * 0.5 - 0.164, 0, 0.046, 0.011);
  }
}
