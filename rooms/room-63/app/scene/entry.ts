import * as T from "three";
import { Craft, PI, box, canvas, curve, cyl, grain, group, mesh, orb, plane, random, ring, rod } from "./craft";

function library(c: Craft, rear: T.Group) {
  const g = group(rear, -3.62, 0, 0.51);
  const pine = c.solid(0x16483c),
    red = c.solid(0x971b1d),
    cream = c.solid(0xe9cfad);
  const r = random(786);
  const bindings = [pine, red, c.solid(0x254057), c.solid(0xa95223), c.dark, pine, c.solid(0x77303b), cream];
  c.shadow(g, 0, 0.004, 0.04, 4.19, 1.55);
  box(g, c.dark, 0, 1.46, -0.3, 2.67, 2.84, 0.07);
  box(g, c.dark, 0, 0.41, 0, 2.69, 0.75, 0.61);
  box(g, c.walnut, 0, 0.09, 0.02, 2.79, 0.15, 0.68);
  box(g, c.brass, 0, 0.17, 0.334, 2.73, 0.018, 0.021);
  for (const s of [-1, 1]) {
    // Raised panels, brass pulls and fluted stiles.
    box(g, c.oak, s * 0.642, 0.465, 0.319, 1.24, 0.536, 0.072);
    box(g, c.dark, s * 0.642, 0.465, 0.355, 1.09, 0.397, 0.022);
    box(g, c.walnut, s * 0.642, 0.465, 0.378, 1.03, 0.342, 0.037);
    orb(g, c.brass, s * 0.18, 0.49, 0.423, 0.039, 0.039, 0.041, 8);
    box(g, c.walnut, s * 1.332, 1.51, 0, 0.105, 2.73, 0.618);
    box(g, c.oak, s * 1.332, 1.48, 0.314, 0.112, 2.65, 0.059);
    for (const dx of [-0.027, 0, 0.027])
      rod(g, c.dark, [s * 1.332 + dx, 0.824, 0.344], [s * 1.332 + dx, 2.79, 0.344], 0.009);
  }
  for (const [w, y, h, mat] of [
    [2.78, 2.84, 0.115, c.walnut],
    [2.82, 2.906, 0.018, c.brass],
    [2.86, 2.947, 0.07, c.oak],
    [2.93, 3.003, 0.042, c.dark],
  ] as const)
    box(g, mat, 0, y, 0.011, w, h, 0.72);
  box(g, c.walnut, 0, 1.8, 0, 0.066, 2.01, 0.606);
  for (const y of [0.812, 1.475, 2.138]) {
    box(g, c.walnut, 0, y - 0.034, 0, 2.648, 0.068, 0.624);
    box(g, c.oak, 0, y - 0.039, 0.319, 2.63, 0.079, 0.028);
    box(g, c.brass, 0, y - 0.024, 0.335, 2.635, 0.009, 0.005);
  }
  function row(x: number, y: number, n: number) {
    let series = 0,
      height = 0,
      width = 0,
      label = false,
      cover = bindings[0];
    for (let i = 0; i < n; i++) {
      if (!series) {
        height = 0.324 + r() * 0.172;
        width = 0.067 + r() * 0.051;
        series = 1 + Math.floor(r() ** 2 * 4);
        label = r() < 0.55;
        cover = bindings[Math.floor(bindings.length * r())];
      }
      series--;
      const book = group(g, x + width / 2, y, 0.065 + 0.021 * r());
      if (i === n - 1 && x < -0.18) {
        book.position.x += height * 0.256;
        book.position.y += 0.012;
        book.rotation.z = 0.252;
      }
      box(book, cover, 0, height / 2, 0, width, height, 0.329);
      box(book, cream, 0, height - 0.006, -0.012, width * 0.83, 0.017, 0.306);
      for (const h of [0.074, 0.82, 0.92]) box(book, c.brass, 0, h * height, 0.166, width * 0.87, 0.009, 0.004);
      if (label) {
        box(book, c.dark, 0, height * 0.68, 0.166, width * 0.89, 0.062, 0.005);
        box(book, c.brass, 0, height * 0.68, 0.17, width * 0.6, 0.01, 0.004);
      } else box(book, c.brass, 0, height * 0.6, 0.166, 0.022, 0.022, 0.006).rotation.z = PI / 4;
      x += width + 0.007;
    }
  }
  row(-1.253, 0.812, 9);
  row(0.063, 0.812, 5);
  row(-1.256, 1.475, 3);
  row(0.06, 1.475, 10);
  row(-1.254, 2.138, 9);
  row(0.894, 2.138, 3);
  for (let i = 0; i < 4; i++) {
    const stack = group(g, 0.924, 0.812 + i * 0.071, 0.03, (r() - 0.5) * 0.19);
    box(stack, cream, 0, 0.035, 0, 0.422, 0.054, 0.29);
    for (const h of [0.006, 0.065]) box(stack, bindings[i], 0, h, 0, 0.445, 0.012, 0.323);
    box(stack, bindings[i], 0, 0.035, 0.153, 0.445, 0.068, 0.02);
    box(stack, c.brass, 0, 0.034, 0.165, 0.095, 0.011, 0.005);
  }

  // Brass armillary instrument and a leather field camera.
  const globe = group(g, -0.519, 1.475, 0.008, 0.24);
  cyl(globe, c.walnut, 0, 0.027, 0, 0.158, 0.054, 0.192);
  cyl(globe, c.brass, 0, 0.074, 0, 0.026, 0.064, 0.083);
  const axis = group(globe, 0, 0.313, 0);
  axis.rotation.z = -0.39;
  rod(axis, c.brass, [0, -0.24, 0], [0, 0.245, 0], 0.011);
  orb(axis, c.brass, 0, 0.246, 0, 0.019);
  orb(axis, c.brass, 0, 0, 0, 0.072);
  for (const a of [0, PI / 2]) ring(axis, c.brass, 0, 0, 0, 0.206, 0.008).rotation.y = a;
  ring(axis, c.brass, 0, 0, 0, 0.222, 0.012).rotation.x = 1.38;
  ring(axis, pine, 0, 0, 0, 0.194, 0.015).rotation.x = 0.72;

  const camera = group(g, 0.472, 2.138, -0.062, -0.21);
  box(camera, c.walnut, 0, 0.041, 0, 0.49, 0.082, 0.361);
  box(camera, c.dark, 0, 0.226, -0.111, 0.434, 0.336, 0.127);
  for (let i = 0; i < 7; i++)
    box(camera, i % 2 ? c.black : red, 0, 0.229, -0.032 + i * 0.033, 0.337 - 0.016 * i, 0.288 - 0.011 * i, 0.036);
  box(camera, c.walnut, 0, 0.226, 0.169, 0.291, 0.292, 0.041);
  for (const s of [-1, 1]) rod(camera, c.brass, [0.204 * s, 0.074, 0.154], [0.204 * s, 0.356, -0.115], 0.011);
  for (const [z, radius, mat] of [
    [0.214, 0.092, c.brass],
    [0.259, 0.079, c.black],
    [0.29, 0.086, c.brass],
    [0.298, 0.063, pine],
  ] as const)
    cyl(camera, mat, 0, 0.226, z, radius, 0.057, radius, 18).rotation.x = PI / 2;
}

// A hand-printed souvenir of the cable railway above the lodge.
function cablePrint() {
  return canvas(512, 640, (ctx) => {
    const polygon = (color: string, ...points: number[]) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let j = 0; j < points.length; j += 2) ctx.lineTo(points[j], points[j + 1]);
      ctx.closePath();
      ctx.fill();
    };
    const snow = "#ffedca",
      blue = "#163a4a",
      vermilion = "#c54827";
    ctx.fillStyle = snow;
    ctx.fillRect(0, 0, 512, 640);
    ctx.save();
    ctx.beginPath();
    ctx.rect(21, 21, 470, 501);
    ctx.clip();
    ctx.fillStyle = "#76abac";
    ctx.fillRect(0, 0, 512, 640);
    ctx.fillStyle = "#ffd48a";
    ctx.beginPath();
    ctx.arc(346, 151, 83, 0, 2 * PI);
    ctx.fill();
    for (const [x, y] of [
      [148, 239],
      [488, 192],
      [305, 245],
      [75, 314],
    ]) {
      polygon("#3c6876", x - 225, 552, x, y, x + 202, 540);
      polygon(
        snow,
        x - 225,
        552,
        x,
        y,
        x + 62,
        y + 96,
        x + 12,
        y + 53,
        x + 19,
        y + 96,
        x - 23,
        y + 70,
        x - 44,
        y + 152,
        x - 60,
        y + 138,
      );
    }
    polygon(blue, 0, 311, 87, 403, 133, 387, 272, 526, 496, 379, 512, 630, 0, 630);
    for (const y of [205, 223]) polygon(blue, 0, y, 512, y - 218, 512, y - 212, 0, y + 6);
    ctx.translate(241, 129);
    ctx.fillStyle = blue;
    ctx.fillRect(-5, -12, 10, 100);
    polygon(blue, -58, 11, 49, -34, 52, -24, -55, 21);
    polygon(blue, -116, 96, -72, 66, 61, 52, 124, 83, 117, 91, -114, 103);
    polygon(vermilion, -109, 96, 45, 75, 118, 89, 115, 186, 56, 221, -103, 213);
    polygon("#872824", 45, 75, 118, 89, 115, 186, 56, 221);
    for (let i = 0; i < 3; i++) {
      const x = -98 + i * 48;
      polygon(blue, x, 105 - i * 6, x + 39, 100 - i * 6, x + 41, 149, x + 2, 151);
    }
    polygon(blue, 59, 92, 103, 100, 103, 143, 63, 145);
    polygon(snow, -104, 164, 52, 160, 52, 168, -104, 172);
    ctx.restore();
    ctx.textAlign = "center";
    ctx.fillStyle = blue;
    ctx.font = "bold 66px Georgia";
    ctx.fillText("AURORA", 256, 590);
    ctx.font = "bold 17px Arial";
    ctx.fillText("A L P I N E    R A I L W A Y", 256, 619);
    grain(ctx, 28);
  });
}

function luggage(c: Craft, rear: T.Group) {
  const stand = group(rear, 3.12, 0, 0.609);
  const leather = c.solid(0x77303b),
    honey = c.solid(0xa95223),
    pine = c.solid(0x16483c);
  c.shadow(stand, 0, 0.004, 0, 2.72, 1.65);
  const poster = group(rear, 3.12, 2.202, 0.168);
  box(poster, c.dark, 0, 0, 0, 1.235, 1.51, 0.065);
  box(poster, c.brass, 0, 0, 0.034, 1.153, 1.425, 0.02);
  plane(poster, new T.MeshPhongMaterial({ map: cablePrint() }), 0, 0, 0.048, 1.114, 1.39);

  for (const side of [-1, 1]) {
    const x = side * 0.772;
    for (const z of [-0.319, 0.319]) {
      const leg = box(stand, c.walnut, x + z * 0.106, 0.28, 0, 0.068, 0.817, 0.067);
      leg.rotation.x = -Math.atan2(z, 0.26);
      cyl(stand, c.brass, x + z * 0.106, 0.026, z, 0.053, 0.048, 0.053, 10);
    }
    rod(stand, c.brass, [x - 0.082, 0.28, 0], [x + 0.082, 0.28, 0], 0.045);
    box(stand, c.oak, 0, 0.536, 0.32 * side, 1.76, 0.072, 0.088);
    rod(stand, c.brass, [-0.775, 0.17, 0.134 * side], [0.775, 0.17, 0.134 * side], 0.017);
  }
  for (let j = -2; j <= 2; j++) box(stand, c.dark, j * 0.35, 0.578, 0, 0.144, 0.021, 0.716);
  function suitcase(x: number, y: number, scale: number, angle: number, body: T.Material) {
    const g = group(stand, x, y, 0, angle);
    g.scale.setScalar(scale);
    box(g, body, 0, 0.184, 0, 1.472, 0.367, 0.656, 0.046);
    box(g, c.dark, 0, 0.231, 0, 1.479, 0.019, 0.661);
    for (const s of [-1, 1]) {
      box(g, honey, s * 0.472, 0.184, 0, 0.09, 0.377, 0.668);
      box(g, c.brass, s * 0.472, 0.228, 0.34, 0.103, 0.09, 0.021);
      box(g, c.dark, s * 0.472, 0.242, 0.353, 0.064, 0.026, 0.007);
      box(g, c.brass, s * 0.171, 0.189, 0.338, 0.071, 0.073, 0.04);
      for (const top of [0.051, 0.319]) {
        box(g, honey, s * 0.672, top, 0.307, 0.13, 0.095, 0.061);
        orb(g, c.brass, s * 0.665, top, 0.342, 0.013, 0.013, 0.011, 7);
      }
    }
    curve(
      g,
      c.dark,
      [
        [-0.17, 0.184, 0.353],
        [-0.123, 0.189, 0.416],
        [0.124, 0.189, 0.416],
        [0.17, 0.184, 0.353],
      ],
      0.023,
      12,
    );
  }
  suitcase(0, 0.589, 1, 0.039, leather);
  suitcase(-0.076, 0.965, 0.785, -0.073, pine);
}

function skis(c: Craft, rear: T.Group) {
  const red = c.solid(0x971b1d),
    ash = c.timber(0xe2ad6c),
    cream = c.solid(0xe9cfad);
  c.shadow(rear, 4.48, 0.005, 0.56, 1.47, 0.72);
  for (const s of [-1, 1]) {
    const ski = group(rear, 4.383 + 0.128 * s, 0.012, 0.58, -0.15);
    ski.rotation.order = "YXZ";
    ski.rotation.z = -0.12;
    ski.rotation.x = -0.171;
    // Narrow waist, broad shovel, curved tip.
    const shape = new T.BoxGeometry(0.159, 2.636, 0.034, 1, 32, 1);
    const pos = shape.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) + 1.318,
        tip = Math.max(0, (y - 2.332) / 0.304);
      const width = 1 - 0.18 * Math.sin((PI * y) / 2.636) - 0.86 * tip ** 7;
      pos.setXYZ(i, pos.getX(i) * width, y, pos.getZ(i) + 0.152 * tip ** 2);
    }
    shape.computeVertexNormals();
    mesh(ski, shape, ash);
    for (const y of [0.215, 2.12]) {
      box(ski, red, 0, y, 0.018, 0.14, 0.142, 0.004);
      box(ski, cream, 0, y, 0.022, 0.072, 0.072, 0.004).rotation.z = PI / 4;
      for (const dir of [-1, 1]) box(ski, red, 0, y + 0.098 * dir, 0.018, 0.14, 0.018, 0.004);
    }
    for (const y of [0.97, 1.311]) {
      box(ski, c.dark, 0, y, 0.047, 0.141, 0.13, 0.062);
      box(ski, c.brass, 0, y, 0.082, 0.163, 0.044, 0.019);
      for (const side of [-1, 1]) box(ski, c.brass, 0.071 * side, y, 0.074, 0.017, 0.109, 0.075);
    }
    const pole = group(rear, 4.512 + s * 0.328, 0.016, 0.775);
    pole.rotation.x = -0.177;
    pole.rotation.z = s * 0.074;
    cyl(pole, c.brass, 0, 0.867, 0, 0.016, 1.731, 0.009, 8);
    cyl(pole, c.dark, 0, 1.681, 0, 0.037, 0.212, 0.029, 10);
    cyl(pole, c.brass, 0, 1.791, 0, 0.039, 0.02, 0.039, 10);
    cyl(pole, c.dark, 0, 0.154, 0, 0.087, 0.019, 0.093, 12);
    curve(
      pole,
      c.dark,
      [
        [0, 1.78, 0],
        [0.069 * s, 1.698, 0.077],
        [0.084 * s, 1.54, 0.082],
        [0, 1.63, 0],
      ],
      0.009,
      10,
    );
  }
}

export function entry(c: Craft, rear: T.Group) {
  library(c, rear);
  luggage(c, rear);
  skis(c, rear);
}
