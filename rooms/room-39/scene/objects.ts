import * as T from "three";
import { basic, canvas, group, Kit, matte, Paint, Parent, PI, radial, rng, stroke, TAU, V } from "./craft";
import type { Textiles } from "./textiles";
import { pillow } from "./bed";
import { candle } from "./hearth";
import { star, swag } from "./shell";

function mug(p: Parent, k: Kit, x: number, y: number, z: number, f: Textiles) {
  const g = group(p, x, y, z, 0.34);
  const porcelain = new T.MeshPhongMaterial({ color: "#f4dfa6", specular: 0xffedbc, shininess: 24 });
  k.shadow(g, 0, 0.002, 0, 0.36, 0.34, 0.85);
  k.cyl(g, porcelain, 0, 0.102, 0, 0.084, 0.2, 0.114);
  k.cyl(g, f.velvet, 0, 0.105, 0, 0.088, 0.138, 0.112);
  k.ring(g, k.gold, 0, 0.202, 0, 0.114, 0.005);
  k.ring(g, porcelain, -0.117, 0.113, 0, 0.062, 0.017, 0);
  k.cyl(g, 0x472019, 0, 0.205, 0, 0.102, 0.006);
  for (let i = 0; i < 3; i++) k.box(g, k.bone, 0, 0.104, 0.106, 0.01, 0.098, 0.008).rotation.z = (i * PI) / 3;
  for (let i = 0; i < 5; i++)
    k.box(
      g,
      0xfff4d3,
      0.053 * Math.sin(i * 1.24),
      0.211,
      0.05 * Math.cos(i * 1.24),
      0.043,
      0.035,
      0.04,
      0.011,
    ).rotation.set(i * 0.12, i * 1.17, i * 0.32);
  const cane = [
    V(0.064, 0.213, -0.034),
    V(0.102, 0.316, -0.034),
    V(0.13, 0.351, -0.034),
    V(0.18, 0.339, -0.034),
    V(0.185, 0.3, -0.034),
  ];
  k.tube(g, porcelain, cane, 0.014);
  const path = new T.CatmullRomCurve3(cane);
  for (let i = 0; i < 6; i++) {
    const a = path.getPointAt(i / 6 + 0.06),
      b = path.getPointAt(i / 6 + 0.134);
    k.rod(g, f.velvet, a, b, 0.0149, 0.0149);
  }
}
function book(
  g: T.Group,
  k: Kit,
  mat: Paint,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  ry: number,
) {
  const b = group(g, x, y, z, ry);
  k.box(b, 0xe4c996, 0, h / 2, 0, w - 0.012, h - 0.012, d - 0.018);
  for (const v of [0, h]) k.box(b, mat, 0, v, 0, w, 0.014, d, 0.005);
  k.box(b, mat, 0, h / 2, d / 2, w, h, 0.028, 0.01);
  for (const a of [-1, 1]) k.box(b, k.gold, w * 0.411 * a, h / 2, d / 2 + 0.016, 0.014, h * 0.93, 0.005);
}
function pedestal(g: T.Group, k: Kit, f: Textiles, r: number, h: number) {
  k.shadow(g, 0, 0.02, 0, r * 3.2, r * 2.91, 0.91);
  k.cyl(g, f.trim, 0, 0.088, 0, r * 0.689, 0.108, r * 0.523);
  k.ring(g, k.brass, 0, 0.089, 0, r * 0.631, 0.017);
  k.cyl(g, f.walnut, 0, h * 0.479, 0, r * 0.313, h * 0.682, r * 0.184);
  for (const y of [0.24, 0.315, 0.667, 0.751]) {
    k.cyl(g, y === 0.24 || y === 0.751 ? f.walnut : k.gold, 0, h * y, 0, r * 0.33, 0.036);
  }
  k.ball(g, f.walnut, 0, h * 0.51, 0, r * 0.33, h * 0.135, r * 0.33);
  k.cyl(g, f.trim, 0, h - 0.104, 0, r * 0.796, 0.105, r * 0.982, 64);
  k.cyl(g, k.gold, 0, h - 0.063, 0, r * 1.014, 0.024, r * 1.012, 64);
  k.cyl(g, f.walnut, 0, h - 0.029, 0, r * 1.02, 0.047, r * 1.021, 64);
  k.cyl(g, f.oak, 0, h, 0, r, 0.012, r, 64);
  for (const a of [0.883, 0.94]) k.ring(g, k.gold, 0, h + 0.009, 0, r * a, 0.006, PI / 2, TAU, 64);
}

export function table(k: Kit, root: T.Group, scene: T.Scene, f: Textiles) {
  const x = -1.15,
    z = 1.88,
    h = 0.681;
  const g = group(root, x, 0, z, 0.365);
  pedestal(g, k, f, 0.579, h);
  mug(g, k, -0.324, h + 0.009, 0.046, f);
  book(g, k, f.emerald, -0.068, h + 0.014, -0.227, 0.352, 0.069, 0.241, -0.19);
  book(g, k, f.velvet, -0.071, h + 0.098, -0.23, 0.337, 0.061, 0.226, 0.15);
  const plate = group(g, 0.161, h + 0.013, 0.077);
  k.shadow(plate, 0, 0.003, 0, 0.757, 0.741, 0.91);
  k.cyl(plate, f.trim, 0, 0.033, 0, 0.263, 0.067, 0.263, 48);
  k.ring(plate, k.gold, 0, 0.036, 0, 0.262, 0.021);
  k.cyl(plate, k.gold, 0, 0.098, 0, 0.254, 0.067, 0.213, 48);
  k.cyl(plate, f.trim, 0, 0.135, 0, 0.201, 0.018, 0.201, 48);
  k.ring(plate, k.bone, 0, 0.144, 0, 0.186, 0.016);
  for (let i = 0; i < 12; i++)
    k.ball(plate, k.brass, Math.sin((i * PI) / 6) * 0.226, 0.115, Math.cos((i * PI) / 6) * 0.226, 0.011);
  const enamel = new T.MeshPhongMaterial({
    color: 0xfa101c,
    emissive: 0xaa0311,
    specular: 0xff9d90,
    shininess: 56,
  });
  const center = plate.localToWorld(V(0, 0.202, 0));
  const cap = group(scene, center.x, center.y, center.z);
  k.cyl(cap, enamel, 0, -0.012, 0, 0.157, 0.096, 0.157, 52);
  k.ball(cap, enamel, 0, 0.028, 0, 0.157, 0.054, 0.157);
  k.ring(cap, basic(0xff4740), 0, -0.042, 0, 0.157, 0.006);
  const light = k.halo(cap, 0, 0.073, 0, 0xff1811, 0.791, 0.35, 0.446);
  const vapor = group(scene);
  vapor.position.copy(g.localToWorld(V(-0.324, h + 0.206, 0.046)));
  const mist = radial();
  const wisps = Array.from({ length: 13 }, () => {
    const vaporPuff = new T.Sprite(
      new T.SpriteMaterial({ color: 0xffefd5, transparent: true, depthWrite: false, map: mist }),
    );
    vaporPuff.scale.set(0.094, 0.158, 1);
    vapor.add(vaporPuff);
    return vaporPuff;
  });
  return {
    center,
    update(t: number, since: number) {
      wisps.forEach((p, i) => {
        const u = (i / 13 + t * 0.39) % 1;
        p.position.set(
          0.071 * u * Math.sin(6 * u + 2.2 * t) + 0.024 * Math.cos(i * 2.8),
          0.042 + u * 0.485,
          0.03 * Math.cos(i),
        );
        p.material.opacity = 0.114 * Math.sin(PI * u) * (1 - u * 0.72);
      });
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.12);
      cap.position.y = center.y - 0.059 * Math.max(0, 1 - since * 1.5);
      enamel.emissiveIntensity = 0.46 + 0.68 * pulse;
      light.material.opacity = 0.22 + 0.18 * pulse;
    },
  };
}

function picture(
  p: Parent,
  k: Kit,
  f: Textiles,
  x: number,
  y: number,
  z: number,
  w: number,
  ry: number,
  variant: number,
) {
  const rand = rng(441 + variant);
  const g = group(p, x, y, z, ry),
    h = w * 0.71;
  k.box(g, f.walnut, 0, 0, 0, w + 0.152, h + 0.152, 0.092);
  k.box(g, k.gold, 0, 0, 0.039, w + 0.106, h + 0.106, 0.068);
  k.box(g, f.trim, 0, 0, 0.065, w + 0.063, h + 0.063, 0.041);
  const t = canvas(768, 544, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 544);
    sky.addColorStop(0, variant ? "#253c56" : "#503949");
    sky.addColorStop(0.59, "#fbb575");
    sky.addColorStop(1, "#df9a65");
    c.fillStyle = sky;
    c.fillRect(0, 0, 768, 544);
    c.fillStyle = "#ffeab9";
    c.beginPath();
    c.arc(502, 177, 76, 0, TAU);
    c.fill();
    for (let j = 0; j < 4; j++) {
      const row = [[0, 544]];
      for (let i = 0; i <= 384; i++) {
        const u = i / 384;
        row.push([
          u * 768,
          217 + j * 77 + Math.sin(u * 12 + j * 7) * 37 + Math.sin(u * 25 + j * 25) * 26 + rand() * 15,
        ]);
      }
      row.push([768, 544]);
      stroke(c, row, ["#9b6c62", "#704e4a", "#3c3e42", "#222e33"][j], 1, true);
    }
    for (let i = 0; i < 37; i++) {
      const x = rand() * 768,
        s = rand() * (Math.abs(x - 384) * 0.92 + 36);
      for (let j = 0; j < 7; j++) {
        const w = s * (0.04 + j * 0.025),
          y = 544 - s + s * j * 0.147;
        stroke(
          c,
          [
            [x - w, y + s * 0.28],
            [x, y - s * 0.11],
            [x + w, y + s * 0.28],
          ],
          "#182427",
          1,
          true,
        );
      }
    }
    for (let i = 0; i < 53000; i++) {
      c.fillStyle = rand() > 0.5 ? "#ffe4b214" : "#391a1417";
      c.fillRect(rand() * 768, rand() * 544, rand() * 5 + 1, rand() * 2 + 1);
    }
  });
  k.plane(g, matte("#ffffff", t), 0, 0, 0.094, w, h);
}

export function lounge(k: Kit, root: T.Group, scene: T.Scene, f: Textiles) {
  const door = group(root, 1.126, 0, 5.046, PI);
  k.box(door, f.trim, 0, 1.39, 0, 1.795, 2.78, 0.156);
  k.box(door, f.oak, 0, 1.34, 0.077, 1.614, 2.68, 0.07);
  k.box(door, f.walnut, 0, 1.311, 0.119, 1.428, 2.622, 0.061);
  for (const y of [0.705, 1.901]) {
    k.box(door, f.trim, 0, y, 0.155, 1.184, 1.028, 0.029);
    k.box(door, f.walnut, 0, y, 0.166, 1.106, 0.94, 0.043);
    for (const dx of [-1, 1]) k.box(door, k.brass, 0.557 * dx, y, 0.194, 0.016, 0.954, 0.016);
    for (const dy of [-1, 1]) k.box(door, k.brass, 0, y + 0.477 * dy, 0.194, 1.129, 0.017, 0.018);
  }
  k.box(door, k.brass, 0.557, 1.161, 0.198, 0.142, 0.352, 0.051, 0.021);
  k.ball(door, k.gold, 0.557, 1.162, 0.258, 0.073);
  k.box(door, k.gold, 0, 0.133, 0.176, 1.319, 0.161, 0.025);
  k.box(door, k.brass, 0, 1.892, 0.214, 0.631, 0.381, 0.06, 0.025);
  const plate = canvas(384, 216, (c) => {
    c.fillStyle = "#123732";
    c.fillRect(0, 0, 384, 216);
    c.strokeStyle = "#fcc66c";
    c.lineWidth = 3;
    c.strokeRect(10, 10, 364, 196);
    c.textAlign = "center";
    c.fillStyle = "#ffcd7c";
    c.font = "144px Georgia";
    c.fillText("39", 192, 151);
  });
  k.plane(door, matte("#ffffff", plate), 0, 1.892, 0.254, 0.592, 0.341);
  swag(k, door, [
    V(-0.86, 2.63, 0.24),
    V(-0.58, 2.84, 0.24),
    V(0, 2.739, 0.24),
    V(0.58, 2.84, 0.24),
    V(0.86, 2.63, 0.24),
  ]);
  const toggle = V(2.397, 1.437, 5.018);
  k.box(root, k.gold, toggle.x, toggle.y, toggle.z, 0.239, 0.331, 0.044, 0.018);
  k.box(root, f.trim, toggle.x, toggle.y, toggle.z - 0.029, 0.175, 0.255, 0.039, 0.019);
  const switchRock = k.box(scene, f.linen, toggle.x, toggle.y, toggle.z - 0.063, 0.139, 0.193, 0.084, 0.017);
  const indicator = k.ball(scene, k.bright, toggle.x, toggle.y + 0.057, toggle.z - 0.119, 0.013);
  const shelf = group(root, -1.976, 0, 5.08, PI);
  k.shadow(shelf, 0, 0.018, 0.28, 5.8, 1.55, 0.91);
  k.box(shelf, f.trim, 0, 1.575, 0, 3.436, 3.15, 0.32);
  const spines = [0x8b2734, 0x3e4733, 0x283c36, 0xad7f49, 0x531e1b, 0x203948, 0x975327];
  const rand = rng(816);
  for (const dx of [-1.73, 0, 1.73]) k.box(shelf, f.walnut, dx, 1.547, 0.207, 0.132, 3.091, 0.51);
  for (let j = 0; j < 6; j++) {
    const y = 0.11 + j * 0.585;
    k.box(shelf, f.oak, 0, y, 0.223, 3.679, 0.089, 0.584);
    k.box(shelf, k.brass, 0, y, 0.51, 3.648, 0.018, 0.013);
    if (j === 5) break;
    for (const s of [-1, 1]) {
      let x = 0.09;
      while (x < 1.53) {
        const w = rand() * 0.114 + 0.062,
          h = 0.264 + rand() * 0.238;
        if ((s === 1 && j === 2 && x < 1.075) || (s === -1 && j === 3 && x < 0.78)) {
          if (j === 3)
            for (let i = 0; i < 3; i++)
              candle(k, shelf, -0.267 - 0.167 * i, y + 0.045, 0.352, 0.144 + rand() * 0.241);
          else
            for (let i = 0; i < 4; i++)
              book(
                shelf,
                k,
                spines[i],
                0.58,
                y + 0.046 + i * 0.094,
                0.332,
                0.478,
                0.084,
                0.309,
                rand() * 0.28,
              );
          x = j === 3 ? 0.78 : 1.079;
          continue;
        }
        const xx = s * (x + w / 2),
          z = 0.319 + rand() * 0.04;
        k.box(shelf, spines[~~(rand() * spines.length)], xx, y + 0.044 + h / 2, z, w, h, 0.247);
        for (const dy of [0.034, h - 0.04])
          k.box(shelf, k.brass, xx, y + 0.044 + dy, z + 0.125, w * 0.96, 0.013, 0.009);
        x += w + 0.007;
      }
    }
  }
  k.box(shelf, f.trim, 0, 3.123, 0.134, 3.822, 0.147, 0.71);
  swag(
    k,
    shelf,
    [
      V(-1.74, 3.17, 0.543),
      V(-0.9, 2.93, 0.538),
      V(0, 3.164, 0.546),
      V(0.9, 2.93, 0.538),
      V(1.74, 3.17, 0.543),
    ],
    0.097,
  );
  const chair = group(root, -3.234, 0, 2.64, 2.183);
  k.shadow(chair, 0, 0.02, 0, 2.472, 2.119, 0.92);
  for (const dx of [-0.446, 0.446])
    for (const dz of [-0.389, 0.389]) {
      k.cyl(chair, f.walnut, dx, 0.18, dz, 0.063, 0.36, 0.078);
      k.cyl(chair, k.brass, dx, 0.074, dz, 0.065, 0.095);
    }
  k.box(chair, f.leather, 0, 0.356, 0, 1.381, 0.312, 1.234, 0.15);
  k.box(chair, f.leather, 0, 0.914, -0.461, 1.418, 1.341, 0.398, 0.198).rotation.x = -0.13;
  for (let i = -2; i <= 2; i++) k.ball(chair, f.walnut, i * 0.201, 1.221, -0.301, 0.034);
  k.box(chair, f.leather, 0, 0.536, 0.06, 0.961, 0.22, 0.935, 0.108);
  for (const s of [-1, 1]) {
    k.box(chair, f.leather, s * 0.596, 0.711, -0.037, 0.319, 0.569, 1.231, 0.15);
    for (let i = 0; i < 6; i++) k.ball(chair, k.gold, s * 0.589, 0.462 + i * 0.074, 0.582, 0.018);
  }
  pillow(k, chair, f.tartan, f.linen, 0, 0.867, -0.059, 0.664, 0.596, 0.31, -0.34, -0.19, 0.224);
  const desk = group(root, 4.031, 0, 3.37, -PI / 2);
  k.box(desk, f.oak, 0, 0.883, 0, 1.918, 0.116, 0.872, 0.033);
  for (const x of [-0.796, 0.796])
    for (const z of [-0.331, 0.331]) k.cyl(desk, f.walnut, x, 0.459, z, 0.062, 0.865, 0.097);
  k.box(desk, f.walnut, 0, 0.747, 0, 1.816, 0.214, 0.784, 0.021);
  for (const x of [-0.57, 0.57]) k.ball(desk, k.gold, x, 0.746, 0.402, 0.05);
  for (let i = 0; i < 3; i++)
    book(desk, k, spines[2 + i], 0.482, 0.941 + i * 0.123, -0.087, 0.521, 0.111, 0.369, -0.115 + i * 0.14);
  candle(k, desk, -0.51, 0.941, -0.12, 0.343, 0.083);
  candle(k, desk, -0.307, 0.941, -0.03, 0.214, 0.064);
  const globe = group(desk, -0.052, 1.265, 0.087);
  k.cyl(globe, k.brass, 0, -0.285, 0, 0.195, 0.082, 0.171);
  k.cyl(globe, k.gold, 0, -0.231, 0, 0.155, 0.049, 0.138);
  k.ball(
    globe,
    new T.MeshPhongMaterial({
      color: 0x91deff,
      specular: 0xffffff,
      transparent: true,
      opacity: 0.27,
      shininess: 24,
      depthWrite: false,
    }),
    0,
    0,
    0,
    0.246,
  );
  k.cyl(globe, f.linen, 0, -0.19, 0, 0.151, 0.036);
  for (let i = 0; i < 3; i++)
    k.cyl(globe, f.emerald, 0, -0.079 + i * 0.084, 0, 0.137 - i * 0.037, 0.167, 0, 9);
  star(k, globe, k.gold, 0, 0.181, 0.012, 0.033);
  picture(root, k, f, 4.432, 2.382, 3.385, 2.08, -PI / 2, 1);
  picture(root, k, f, -4.423, 2.478, 2.79, 1.822, PI / 2, 0);
  return {
    toggle,
    update(level: number) {
      switchRock.rotation.x = (level - 0.5) * 0.61;
      indicator.visible = level > 0.42;
    },
  };
}
