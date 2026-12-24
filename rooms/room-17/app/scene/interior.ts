import * as T from "three";
import { finishes, print } from "./finishes";
import { batch, box, drum, group, mesh, oval, plain, glow, paint, grain, tube, random } from "./kit";

function border(w: number, h: number, r: number) {
  const p = new T.Shape(),
    x = w / 2,
    y = h / 2;
  p.moveTo(-x + r, -y);
  p.lineTo(x - r, -y);
  p.absarc(x - r, -y + r, r, -Math.PI * 0.5, 0, false);
  p.lineTo(x, y - r);
  p.absarc(x - r, y - r, r, 0, Math.PI * 0.5, false);
  p.lineTo(-x + r, y);
  p.absarc(-x + r, y - r, r, Math.PI * 0.5, Math.PI, false);
  p.lineTo(-x, -y + r);
  p.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return p;
}
function carpet() {
  return paint(1024, (c, s) => {
    c.fillStyle = "#123b40";
    c.fillRect(0, 0, s, s);
    c.translate(512, 512);
    function ring(r: number, w: number, col: string) {
      c.strokeStyle = col;
      c.lineWidth = w;
      c.beginPath();
      c.arc(0, 0, r, 0, 2 * Math.PI);
      c.stroke();
    }
    for (let i = 0; i < 96; i++) {
      c.rotate(Math.PI / 48);
      c.strokeStyle = i % 2 ? "#286062" : "#357072";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(-35, 310, 0, 420);
      c.stroke();
      c.strokeStyle = "#d4a761";
      c.beginPath();
      c.moveTo(-15, 439);
      c.lineTo(0, 465);
      c.lineTo(15, 439);
      c.stroke();
    }
    for (let i = 0; i < 16; i++) {
      c.rotate(Math.PI / 8);
      for (let j = 0; j < 6; j++) {
        c.strokeStyle = j === 5 ? "#bc955d" : "#558584";
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(0, 50);
        c.bezierCurveTo(-125 + j * 10, 260, -42, 360 - j * 12, 0, 418 - j * 15);
        c.bezierCurveTo(42, 360 - j * 12, 125 - j * 10, 260, 0, 50);
        c.stroke();
      }
    }
    for (const r of [38, 55, 70, 420, 429, 473, 479, 501]) ring(r, r === 479 ? 7 : 3, "#cba265");
    ring(130, 120, "#16454a77");
    const r = random(113);
    for (let i = 0; i < 145000; i++) {
      c.fillStyle = i % 2 ? "#00151855" : "#ffdaab32";
      c.fillRect(r() * 1024 - 512, r() * 1024 - 512, 2, 1);
    }
  });
}
export function interior(scene: T.Scene, soft: T.Texture) {
  const shell = group(scene),
    details = group(scene),
    rand = random(29);
  const lightGroup = group(scene);
  const woodgrain = grain(true),
    linen = grain();
  const { surface, phase, map } = finishes();
  const wood = surface("#a35730", woodgrain),
    walnut = surface("#572612", woodgrain),
    ebony = surface("#241617", woodgrain);
  const brass = surface("#d3974c", null, "#ffc486", 42),
    gold = surface("#ffce74", null, "#fff6ca", 52);
  const bronze = surface("#804727", null, "#eb9956", 36),
    black = surface("#111619"),
    wall = surface("#174445", linen);
  const ivory = surface("#fff0d6", linen),
    white = surface("#fffaf2", linen),
    piping = surface("#c98f52");
  const coral = surface("#c25229", linen),
    ocean = surface("#056065", linen),
    darkTeal = surface("#063137", linen);
  const lit = plain("#ffce78"),
    flame = plain("#fff0b9"),
    aqua = plain("#87ffff");
  const lights: T.PointLight[] = [];
  function light(x: number, y: number, z: number, strength: number, range: number, color = "#ffb65f") {
    const bulb = new T.PointLight(color, strength, range, 1.7);
    bulb.userData.power = strength;
    lights.push(bulb);
    scene.add(bulb);
    bulb.position.set(x, y, z);
  }
  const hemi = new T.HemisphereLight("#e9faff", "#b97b67", 0.84);
  scene.add(hemi);
  const blue = new T.PointLight("#5adfff", 34, 10, 1.52);
  blue.position.set(0, 3.45, -4.12);
  scene.add(blue);
  light(0, 3.86, 1.9, 16, 9, "#ffcd90");
  light(-4.42, 1.71, -2.48, 8, 4.6);
  light(4.62, 2.02, -2.45, 9, 5.3);
  light(-4.69, 1.6, 2.28, 7, 4.2);
  light(4, 2.85, 3.36, 10, 5);
  const shadowMap = paint(256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, "#111");
    g.addColorStop(0.46, "#111c");
    g.addColorStop(0.76, "#1114");
    g.addColorStop(1, "#1110");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
  });
  function shadow(x: number, z: number, w: number, d: number, opacity = 0.86, y = 0.026) {
    const m = new T.MeshBasicMaterial({
      map: shadowMap,
      transparent: true,
      depthWrite: false,
      opacity,
      color: "#10020a",
    });
    mesh(scene, new T.PlaneGeometry(w, d), m, x, y, z).rotation.x = -Math.PI / 2;
  }
  // Stepped bronze pressure seal around the panoramic glass.
  function frame(
    w: number,
    h: number,
    r: number,
    outer: number,
    z: number,
    depth: number,
    m: T.Material,
    back = false,
  ) {
    const shape = border(back ? 11.9 : w + 2 * outer, back ? 4.94 : h + 2 * outer, back ? 0.04 : r + outer);
    shape.holes.push(border(w, h, r));
    mesh(
      shell,
      new T.ExtrudeGeometry(shape, {
        depth,
        bevelSegments: 3,
        bevelThickness: 0.018,
        bevelSize: 0.018,
        curveSegments: 16,
      }),
      m,
      0,
      2.32,
      z,
    );
  }
  frame(10.04, 3.34, 1.1, 0, -5, 0.14, walnut, true);
  frame(10.48, 3.8, 1.32, 0.18, -4.9, 0.33, wood);
  frame(10.43, 3.75, 1.295, 0.055, -4.64, 0.115, brass);
  frame(10.25, 3.57, 1.205, 0.09, -4.79, 0.27, ebony);
  frame(10.14, 3.46, 1.15, 0.05, -4.78, 0.18, lit);
  frame(9.98, 3.3, 1.07, 0.08, -4.83, 0.27, bronze);
  frame(9.92, 3.24, 1.04, 0.03, -4.91, 0.27, gold);
  frame(9.81, 3.13, 0.985, 0.055, -5, 0.2, black);
  for (const v of border(10.68, 4, 1.42).getSpacedPoints(70)) {
    mesh(details, new T.IcosahedronGeometry(0.03, 1), brass, v.x, v.y + 2.32, -4.555);
  }
  box(shell, wood, 0, 0.395, -4.5, 9.26, 0.12, 0.82, 0.05);
  box(shell, brass, 0, 0.35, -4.09, 9.19, 0.025, 0.028);
  box(shell, ebony, 0, 0.18, -4.48, 9.18, 0.32, 0.6);
  box(shell, lit, 0, 0.296, -4.155, 9, 0.028, 0.045);
  for (let i = 0; i < 88; i++) box(details, bronze, i * 0.104 - 4.52, 0.16, -4.158, 0.024, 0.23, 0.045);
  // Wood plank floor, gold reveals and perimeter coves.
  box(shell, ebony, 0, -0.14, 0, 12, 0.24, 11);
  const planks = ["#824123", "#924923", "#74391f", "#a15630"].map((c) =>
    surface(c, woodgrain, "#5a3928", 28),
  );
  for (let i = 0; i < 32; i++) {
    const x = -5.8125 + i * 0.375,
      offset = rand() * 2.9;
    for (let j = 0; j < 5; j++) {
      const edge = -8 + j * 3 + offset;
      const start = Math.max(edge, -4.99),
        end = Math.min(edge + 2.993, 5.32);
      if (end > start)
        box(details, planks[Math.floor(rand() * 4)], x, -0.05, (start + end) / 2, 0.371, 0.1, end - start);
    }
  }
  box(shell, walnut, 0, 4.75, 0.3, 12, 0.22, 10.7);
  box(shell, wall, 0, 4.605, 0.3, 9.7, 0.09, 8.5);
  for (const side of [-1, 1]) {
    const x = side * 5.76;
    box(shell, walnut, x, 2.33, 0.36, 0.16, 4.72, 10.52);
    for (let i = 0; i < 15; i++) {
      const z = i * 0.71 - 4.63;
      box(shell, i % 2 ? walnut : wood, x - side * 0.092, 2.32, z, 0.05, 4.6, 0.684);
      box(shell, brass, x - side * 0.12, 2.34, z + 0.333, 0.014, 4.52, 0.016);
    }
    for (const y of [0.12, 4.36]) {
      box(shell, ebony, x - side * 0.178, y, 0.3, 0.24, 0.24, 10.5, 0.035);
      box(shell, brass, x - side * 0.307, y, 0.3, 0.018, 0.04, 10.48);
    }
    box(shell, wood, x - side * 0.41, 4.49, 0.3, 0.72, 0.19, 10.5, 0.06);
    box(shell, lit, x - side * 0.78, 4.51, 0.3, 0.028, 0.032, 10.3);
    box(shell, brass, side * 4.76, 4.54, 0.29, 0.045, 0.1, 8.46);
  }
  for (let i = 0; i < 7; i++) {
    const z = -3.87 + i * 1.39;
    box(shell, walnut, 0, 4.548, z, 10, 0.11, 0.16, 0.04);
    box(shell, bronze, 0, 4.485, z, 10, 0.02, 0.04);
  }
  box(shell, walnut, 0, 2.3, 5.44, 11.8, 4.7, 0.24);
  for (let i = -7; i <= 7; i++) {
    box(shell, wall, i * 0.756, 2.24, 5.25, 0.722, 4.1, 0.16, 0.04);
    box(shell, brass, i * 0.756 + 0.38, 2.24, 5.28, 0.018, 4.27, 0.066);
  }
  for (const y of [0.14, 4.23]) {
    box(shell, wood, 0, y, 5.18, 11.5, 0.25, 0.29);
    box(shell, brass, 0, y, 5.03, 11.5, 0.045, 0.04);
  }
  box(shell, brass, 0, 1.73, 5.12, 2.52, 3.46, 0.19, 0.09);
  box(shell, ebony, 0, 1.72, 5.02, 2.39, 3.44, 0.17, 0.08);
  box(shell, wood, 0, 1.68, 4.95, 2.18, 3.36, 0.12, 0.05);
  box(shell, brass, 0, 1.65, 4.87, 0.03, 3.28, 0.028);
  for (const side of [-1, 1]) box(shell, gold, 0.19 * side, 1.44, 4.79, 0.05, 0.58, 0.1, 0.02);
  function circle(p: T.Group, m: T.Material, x: number, y: number, z: number, r: number, t: number) {
    return mesh(p, new T.TorusGeometry(r, t, 8, 80), m, x, y, z);
  }
  for (const x of [-3.38, 3.38]) {
    circle(shell, brass, x, 2.53, 5.07, 0.96, 0.048);
    circle(shell, gold, x, 2.53, 5.07, 0.87, 0.014);
    for (let i = 0; i < 9; i++) {
      const pts = [];
      for (let j = 0; j <= 16; j++) {
        const k = j / 8 - 1;
        pts.push([x + k * 0.72, 2.54 + 0.13 * Math.sin(k * 4 + i * 0.15) + i * 0.081 - 0.36, 5.04]);
      }
      tube(details, brass, pts, 0.013);
    }
    box(shell, walnut, x, 1, 4.98, 3.45, 0.12, 0.65, 0.055);
    box(shell, brass, x, 0.96, 4.62, 3.36, 0.035, 0.03);
  }
  for (let i = 0; i < 3; i++) {
    const art = group(details, 5.48, 2.63, 0.4 + (i - 1) * 1.26);
    art.rotation.y = -Math.PI / 2;
    box(art, ebony, 0, 0, 0, 1.16, 2.04, 0.13, 0.035);
    box(art, brass, 0, 0, 0.067, 1.11, 1.99, 0.027);
    mesh(art, new T.PlaneGeometry(1.04, 1.92), surface("#ffffff", print(i)), 0, 0, 0.082);
  }
  for (const side of [-1, 1]) {
    const pile = group(details, side * 2.44, 1.06, 4.93);
    for (let i = 0; i < 4; i++) {
      const book = group(pile, 0, i * 0.091 + 0.045, 0);
      book.rotation.y = 0.27 * rand();
      const cover = [coral, wood, wall, ebony][i];
      box(book, ivory, 0, 0, 0, 0.61, 0.072, 0.37);
      box(book, cover, 0, 0, -0.19, 0.635, 0.09, 0.046, 0.02);
      for (const j of [-1, 1]) {
        box(book, cover, 0, j * 0.037, 0, 0.639, 0.014, 0.406);
        box(book, brass, j * 0.257, 0, -0.214, 0.012, 0.08, 0.008);
      }
    }
    for (const j of [-1, 1]) {
      const y = j < 0 ? 0.32 : 0.49,
        x = side * (3.29 + j * 0.18);
      drum(details, brass, x, 1.1, 4.9, 0.157, 0.08);
      drum(details, ivory, x, 1.12 + y / 2, 4.9, 0.124, y);
      oval(details, flame, x, 1.167 + y, 4.9, 0.025, 0.058, 0.025);
      glow(lightGroup, soft, "#ffa75c", x, 1.167 + y, 4.84, 0.98, 0.72);
    }
  }
  const door = group(details, 0, 2.36, 4.84);
  door.rotation.y = Math.PI;
  const plaque = paint(256, (ctx, size) => {
    ctx.fillStyle = "#102f2c";
    ctx.fillRect(0, 0, size, size);
    ctx.font = "142px Georgia";
    ctx.fillStyle = "#ffdf98";
    ctx.textAlign = "center";
    ctx.fillText("17", 128, 177);
  });
  circle(door, gold, 0, 0, 0.02, 0.281, 0.018);
  mesh(door, new T.CircleGeometry(0.28, 64), surface("#ffffff", plaque), 0, 0, 0.02);
  // Bed, scalloped upholstered headboard and folded linen.
  const bed = group(details, -5.29, 0, 0.08);
  box(bed, ebony, 1.82, 0.23, 0, 3.62, 0.41, 3.14, 0.15);
  box(bed, wood, 1.98, 0.45, 0, 4.04, 0.26, 3.52, 0.11);
  box(bed, brass, 1.995, 0.45, 0, 4.06, 0.038, 3.53, 0.016);
  box(bed, ivory, 2, 0.706, 0, 3.9, 0.4, 3.39, 0.18);
  box(bed, darkTeal, -0.12, 1.39, 0, 0.34, 2.62, 4, 0.16);
  for (let i = -6; i <= 6; i++) {
    const h = 2.54 - 0.027 * i * i;
    box(bed, ocean, 0.045, 0.63 + h * 0.43, i * 0.299, 0.32, h, 0.302, 0.15);
  }
  box(bed, white, 2.46, 0.895, 0, 3.15, 0.39, 3.53, 0.18);
  box(bed, ivory, 1.16, 1.077, 0, 0.59, 0.15, 3.51, 0.07);
  for (let i = 0; i < 7; i++) {
    const z = (i - 3) * 0.468;
    box(bed, white, 2.58, 1.047, z, 2.72, 0.118, 0.484, 0.058);
  }
  // Puffed cushions, with inset welt around their perimeter.
  function cushion(
    p: T.Group,
    m: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    angle: number,
  ) {
    const pillow = group(p, x, y, z);
    pillow.rotation.z = angle;
    const geo = new T.SphereGeometry(1, 36, 24);
    const pos = geo.attributes.position;
    const pow = (v: number, e = 0.56) => Math.sign(v) * Math.pow(Math.abs(v), e);
    for (let i = 0; i < pos.count; i++) {
      const a = pow(pos.getX(i), 0.74),
        b = pow(pos.getY(i)),
        c = pow(pos.getZ(i));
      pos.setXYZ(
        i,
        w * a * (0.51 + 0.018 * Math.sin(c * 24 + b * 8) * b * b),
        h * b * (0.48 + 0.06 * c * c),
        d * c * (0.48 + 0.06 * b * b),
      );
    }
    geo.computeVertexNormals();
    mesh(pillow, geo, m);
    const edge = [];
    for (let i = 0; i < 56; i++) {
      const v = (i * Math.PI) / 28,
        b = pow(Math.cos(v)),
        c = pow(Math.sin(v));
      edge.push([0, h * b * (0.48 + 0.06 * c * c), d * c * (0.48 + 0.06 * b * b)]);
    }
    tube(pillow, m === white ? ivory : piping, edge, 0.013, true);
    return pillow;
  }
  for (const side of [-1, 1]) {
    cushion(bed, white, 0.46, 1.397, 0.84 * side, 0.47, 1.02, 1.57, 0.38).rotation.y = side * 0.06;
    cushion(bed, ivory, 0.84, 1.28, 0.82 * side, 0.42, 0.8, 1.47, 0.54);
    cushion(bed, ocean, 1.11, 1.39, 0.96 * side, 0.34, 0.77, 0.84, 0.26).rotation.x = side * 0.12;
  }
  cushion(bed, coral, 1.25, 1.24, 0, 0.35, 0.51, 1.18, 0.37);
  const runner = group(bed, 3.2, 1.14, 0);
  box(runner, ocean, 0, 0, 0, 1.16, 0.09, 3.6, 0.044);
  for (const side of [-1, 1]) {
    box(runner, ocean, 0, -0.307, side * 1.765, 1.16, 0.69, 0.073, 0.036);
    for (const x of [-0.49, -0.435, 0.435, 0.49]) {
      box(runner, piping, x, -0.31, side * 1.805, 0.018, 0.66, 0.012);
    }
    for (let i = 0; i < 32; i++)
      box(runner, piping, i * 0.035 - 0.54, -0.69, side * 1.77, 0.012, 0.12, 0.014);
  }
  for (const x of [-0.49, -0.435, 0.435, 0.49]) box(runner, piping, x, 0.049, 0, 0.018, 0.009, 3.54);
  for (let i = -8; i <= 8; i++) {
    for (const s of [-1, 1]) {
      const bar = box(runner, brass, 0.09 * s, 0.052, i * 0.197, 0.234, 0.008, 0.013);
      bar.rotation.y = -s * 0.66;
    }
  }
  shadow(-3.15, 0.08, 6.7, 5);
  const rug = mesh(shell, new T.CircleGeometry(2.77, 128), surface("#ffffff", carpet()), 0.5, 0.015, -0.04);
  rug.rotation.x = -Math.PI / 2;
  function lamp(x: number, y: number, z: number, tall = false) {
    const g = group(details, x, y, z);
    const height = tall ? 2.31 : 0.93;
    drum(g, black, 0, 0.04, 0, 0.37, 0.08, 0.4);
    drum(g, brass, 0, 0.096, 0, 0.34, 0.037, 0.37);
    drum(g, brass, 0, height / 2, 0, 0.038, height, 0.066);
    if (!tall) oval(g, bronze, 0, 0.34, 0, 0.2, 0.24, 0.2);
    drum(g, flame, 0, height, 0, 0.331, 0.68, 0.465);
    for (let i = 0; i < 44; i++) {
      const a = (i * 2 * Math.PI) / 44;
      const strip = group(g);
      strip.rotation.y = a;
      const reed = box(strip, lit, 0.402, height, 0, 0.022, 0.694, 0.033);
      reed.rotation.z = 0.192;
    }
    drum(g, brass, 0, height - 0.35, 0, 0.482, 0.04);
    drum(g, gold, 0, height + 0.35, 0, 0.347, 0.032);
    oval(g, gold, 0, height + 0.4, 0, 0.06, 0.085, 0.06);
    glow(lightGroup, soft, "#ff9a36", x, y + height, z + 0.26, 3.8, 0.54);
    glow(lightGroup, soft, "#ffa74c", x * 0.955, y + height, z + 0.35, 1.85, 0.44);
    shadow(x, z, 1.76, 1.62);
  }
  for (const z of [-2.4, 2.47]) {
    box(details, walnut, -4.94, 0.45, z, 1.14, 0.83, 1.05, 0.075);
    box(details, brass, -4.94, 0.82, z, 1.2, 0.053, 1.11, 0.02);
    box(details, wood, -4.94, 0.88, z, 1.23, 0.094, 1.14, 0.045);
    for (const y of [0.28, 0.6]) {
      box(details, wood, -4.34, y, z, 0.075, 0.28, 0.94, 0.03);
      box(details, brass, -4.27, y, z, 0.08, 0.04, 0.27, 0.02);
    }
    lamp(-4.91, 0.94, z);
  }
  lamp(4.91, 0, -2.77, true);
  // A pair of velvet club chairs and a marble drinks table.
  function armchair(x: number, z: number, angle: number, material: T.Material) {
    const chair = group(details, x, 0, z);
    chair.rotation.y = angle;
    drum(chair, ebony, 0, 0.157, 0, 0.75, 0.25, 0.69);
    drum(chair, brass, 0, 0.276, 0, 0.806, 0.055, 0.8);
    drum(chair, material, 0, 0.383, 0, 0.847, 0.19, 0.829);
    oval(chair, material, 0, 0.54, 0.03, 0.86, 0.253, 0.86);
    circle(chair, piping, 0, 0.55, 0.03, 0.85, 0.015).rotation.x = Math.PI / 2;
    const seam = [];
    for (let i = -13; i <= 13; i++) {
      const a = i * 0.15,
        c = Math.cos(a),
        s = Math.sin(a),
        h = 1.02 + 0.46 * c;
      const slat = box(chair, material, s * 0.833, 0.364 + h * 0.5, -c * 0.833, 0.17, h, 0.34, 0.084);
      slat.rotation.y = -a;
      seam.push([s * 0.83, 0.352 + h, -c * 0.83]);
    }
    tube(chair, piping, seam, 0.024);
    const back = group(chair, 0, 1.12, -0.36);
    back.rotation.y = -Math.PI / 2;
    cushion(back, ocean, 0, 0, 0, 0.34, 0.806, 0.834, 0.24).rotation.x = -0.16;
    shadow(x, z, 3.36, 3.31);
  }
  armchair(3.26, -1.9, -0.89, coral);
  armchair(3.89, 2.77, -2.2, coral);
  const table = group(details, 2.01, 0, -0.38);
  shadow(2.01, -0.38, 2.04, 1.94);
  shadow(1.72, -0.56, 0.58, 0.49, 0.92, 0.734);
  shadow(2.18, -0.27, 0.84, 0.86, 0.95, 0.734);
  drum(table, ebony, 0, 0.057, 0, 0.458, 0.104, 0.47);
  drum(table, brass, 0, 0.115, 0, 0.38, 0.049, 0.46);
  drum(table, bronze, 0, 0.376, 0, 0.171, 0.48, 0.21);
  for (let i = 0; i < 24; i++)
    drum(
      table,
      gold,
      0.196 * Math.sin((i * Math.PI) / 12),
      0.38,
      0.196 * Math.cos((i * Math.PI) / 12),
      0.011,
      0.445,
      0.011,
      6,
    );
  drum(table, brass, 0, 0.66, 0, 0.723, 0.096, 0.67);
  drum(table, darkTeal, 0, 0.716, 0, 0.695, 0.029);
  for (let i = 0; i < 2; i++) {
    const book = group(table, 0.17, 0.781 + i * 0.094, 0.11);
    book.rotation.y = 0.21 - i * 0.38;
    box(book, ivory, 0, 0, 0, 0.36, 0.066, 0.465);
    for (const y of [-0.04, 0.04]) box(book, i ? coral : wood, 0, y, 0, 0.373, 0.017, 0.484);
    box(book, brass, -0.14, 0.052, 0, 0.012, 0.008, 0.457);
    box(book, brass, 0, 0.052, 0, 0.174, 0.009, 0.07);
  }
  drum(table, ivory, -0.289, 0.746, -0.18, 0.178, 0.025, 0.158);
  drum(table, ivory, -0.289, 0.832, -0.18, 0.113, 0.152, 0.069);
  drum(table, walnut, -0.289, 0.912, -0.18, 0.096, 0.006);
  circle(table, ivory, -0.176, 0.843, -0.18, 0.054, 0.014);
  // Tall split leaves made from curved, folded strips.
  const leaves = ["#0a5342", "#287452", "#417e41", "#17664b", "#145e4d"].map((c) => {
    const m = surface(c);
    m.side = T.DoubleSide;
    return m;
  });
  function palm(x: number, z: number, s: number, y = 0) {
    const p = group(details, x, y, z);
    p.scale.setScalar(s);
    drum(p, darkTeal, 0, 0.43, 0, 0.46, 0.82, 0.31);
    drum(p, brass, 0, 0.816, 0, 0.469, 0.058);
    drum(p, brass, 0, 0.093, 0, 0.34, 0.11);
    drum(p, black, 0, 0.859, 0, 0.414, 0.012);
    for (let i = 0; i < 25; i++) {
      const a = rand() * Math.PI * 2,
        h = rand() * 1.48 + 0.8,
        w = rand() * 0.12 + 0.085,
        l = rand() * 0.8 + 0.6;
      const leaf = new T.PlaneGeometry(1, 1, 2, 12);
      const pp = leaf.attributes.position;
      for (let j = 0; j < pp.count; j++) {
        const u = pp.getX(j) * 2,
          v = pp.getY(j) + 0.5;
        const width = w * Math.sin(v * 3.14) ** 0.78;
        pp.setXYZ(
          j,
          v * v * l,
          0.78 + v * h + 0.43 * Math.sin(v * 3.3) - Math.abs(u) * width * 0.59,
          u * width,
        );
      }
      leaf.computeVertexNormals();
      mesh(p, leaf, leaves[i % leaves.length]).rotation.y = a;
    }
    if (!y) shadow(x, z, 1.9, 1.9);
  }
  palm(4.12, -3.49, 1.02);
  palm(-4.26, -3.53, 0.86);
  palm(4.43, 4.54, 0.58, 1.07);
  palm(-4.25, 4.53, 0.55, 1.07);
  // Physical controls on a freestanding brass console beneath the glass.
  const consoleBase = group(details, 0.22, 0, -3.58);
  shadow(0.22, -3.58, 2.09, 1.05);
  box(consoleBase, ebony, 0, 0.067, 0, 1.1, 0.133, 0.53, 0.064);
  box(consoleBase, brass, 0, 0.145, 0, 0.95, 0.066, 0.44, 0.032);
  box(consoleBase, walnut, 0, 0.59, 0, 0.65, 0.88, 0.29, 0.093);
  for (let i = -3; i <= 3; i++) box(consoleBase, brass, i * 0.068, 0.59, 0.147, 0.017, 0.85, 0.015);
  const panel = group(scene, 0.22, 1.08, -3.58);
  panel.rotation.x = 0.54;
  box(panel, brass, 0, 0, 0, 1.23, 0.157, 0.59, 0.061);
  box(panel, black, 0, 0.081, 0, 1.14, 0.044, 0.51, 0.019);
  drum(panel, gold, 0.266, 0.121, 0, 0.178, 0.061, 0.188);
  const redMat = surface("#ff1716", null, "#ff9999", 24);
  redMat.emissive.set("#cb0303");
  const button = drum(panel, redMat, 0.266, 0.184, 0, 0.134, 0.107, 0.14);
  oval(button, redMat, 0, 0.052, 0, 0.132, 0.033, 0.132);
  glow(panel, soft, "#ff2d13", 0.266, 0.225, 0, 0.7, 0.68);
  box(panel, brass, -0.266, 0.125, 0, 0.261, 0.05, 0.357, 0.024);
  const rocker = box(panel, ivory, -0.266, 0.18, 0, 0.201, 0.098, 0.29, 0.025);
  box(rocker, aqua, 0, 0.05, -0.082, 0.081, 0.013, 0.022);
  const actions = [-0.266, 0.266].map((x) => {
    const hit = box(panel, black, x, 0.16, 0, 0.56, 0.31, 0.66);
    hit.visible = false;
    return hit;
  });
  // Ribbed accents inset in the headboard.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++)
      box(bed, brass, 0.006, 1.43, side * (2.04 + i * 0.068), 0.032, 2.18 - i * 0.24, 0.019);
  }
  batch(details);
  return {
    actions,
    phase,
    map,
    illuminate(on: boolean) {
      for (const l of lights) l.intensity = on ? l.userData.power : 0;
      hemi.intensity = on ? 0.69 : 0.18;
      hemi.color.set(on ? "#ffefdc" : "#6494b4");
      blue.intensity = on ? 39 : 19;
      lit.color.set(on ? "#ffb555" : "#4d331a");
      flame.color.set(on ? "#fff0bd" : "#635350");
      rocker.rotation.x = on ? 0.31 : -0.31;
      lightGroup.visible = on;
    },
    press(s: number) {
      button.position.y = s < 0.35 ? 0.132 : 0.184;
    },
  };
}
