import * as T from "three";
import { basic, batch, canvas, group, Kit, PI, radial, rng, TAU, V } from "./craft";

export const duration = 14;

// The clockwork train follows a single track by arc length, so each carriage
// takes the bends independently and keeps a constant distance from its coupler.
export function express(scene: T.Scene, k: Kit, origin: T.Vector3) {
  const track = new T.CatmullRomCurve3([
    origin,
    V(-0.14, 1.19, 1.456),
    V(1.25, 1.56, 0.873),
    V(2.096, 1.961, -0.541),
    V(1.11, 2.34, -1.747),
    V(-0.947, 2.421, -1.102),
    V(-1.83, 2.061, 0.425),
    V(-1.586, 1.592, 1.531),
    V(-0.274, 1.511, 2.019),
    V(1.45, 1.79, 1.518),
    V(2.532, 2.304, 0.03),
    V(2.21, 2.837, -1.79),
    V(0.41, 3.043, -2.969),
    V(-1.11, 2.736, -3.506),
    V(-0.75, 1.758, -4.009),
    V(0.381, 1.53, -4.67),
    V(0.198, 2.29, -7.79),
    V(-3, 4, -12),
  ]);
  track.arcLengthDivisions = 1000;
  const length = track.getLength(),
    random = rng(359);
  const stage = group(scene);
  const ruby = new T.MeshPhongMaterial({
    color: 0xc30d1f,
    emissive: 0x4d0005,
    specular: 0xffb56d,
    shininess: 38,
  });
  const coal = new T.MeshPhongMaterial({ color: 0x18262e, specular: 0xd9b284, shininess: 53 });
  const fir = new T.MeshPhongMaterial({
    color: 0x115448,
    emissive: 0x002720,
    specular: 0xffd291,
    shininess: 34,
  });
  const gilt = new T.MeshPhongMaterial({
    color: 0xffb543,
    emissive: 0x552504,
    specular: 0xfffbce,
    shininess: 19,
  });
  const glass = basic("#ffe996");
  const number = basic(
    "#ffffff",
    canvas(128, 128, (c) => {
      c.fillStyle = "#9f101b";
      c.fillRect(0, 0, 128, 128);
      c.fillStyle = "#ffe397";
      c.font = "bold 81px Georgia";
      c.textAlign = "center";
      c.fillText("39", 64, 91);
    }),
  );
  const wheels: T.Group[] = [];
  function wheel(parent: T.Group, x: number, r: number, side: number) {
    const g = group(parent, x, r - 0.106, side * 0.162, side === 1 ? 0 : PI);
    const hub = group(g);
    k.cyl(hub, coal, 0, 0, 0, r, 0.034, r, 20).rotation.x = PI / 2;
    k.ring(hub, gilt, 0, 0, 0.019, r * 0.91, 0.009, 0, TAU, 18);
    for (let i = 0; i < 5; i++)
      k.box(hub, ruby, 0, 0, 0.022, 0.011, r * 1.74, 0.012).rotation.z = (i * PI) / 5;
    k.ball(hub, gilt, 0, 0, 0.027, 0.027, 0.027, 0.013);
    batch(hub);
    wheels.push(hub);
  }
  function car(index: number) {
    const g = group(stage),
      frame = group(g);
    const loco = index === 0,
      tender = index === 1,
      paint = index === 3 ? ruby : fir;
    const len = loco ? 1 : tender ? 0.574 : 0.854;
    k.box(frame, coal, 0, 0.079, 0, len, 0.081, 0.35);
    k.box(frame, gilt, 0, 0.121, 0, len + 0.019, 0.029, 0.374);
    k.box(frame, coal, -len / 2 - 0.064, 0.011, 0, 0.168, 0.039, 0.048);
    if (loco) {
      k.cyl(frame, ruby, 0.105, 0.283, 0, 0.151, 0.672, 0.151, 32).rotation.z = PI / 2;
      for (const x of [-0.144, 0.037, 0.301, 0.404, 0.461])
        k.cyl(frame, gilt, x, 0.283, 0, 0.16, 0.025, 0.16, 32).rotation.z = PI / 2;
      k.cyl(frame, coal, 0.443, 0.283, 0, 0.157, 0.076, 0.157, 32).rotation.z = PI / 2;
      k.cyl(frame, gilt, 0.493, 0.283, 0, 0.101, 0.024, 0.101, 32).rotation.z = PI / 2;
      k.ball(frame, k.bright, 0.52, 0.284, 0, 0.031, 0.081, 0.081);
      k.halo(frame, 0.566, 0.298, 0, 0xffca5a, 0.813, 0.97);
      k.cyl(frame, coal, 0.32, 0.479, 0, 0.061, 0.213, 0.093);
      k.cyl(frame, gilt, 0.32, 0.571, 0, 0.114, 0.041);
      k.cyl(frame, coal, 0.32, 0.601, 0, 0.115, 0.02);
      k.ball(frame, gilt, 0.112, 0.435, 0, 0.069, 0.085, 0.069);
      k.box(frame, fir, -0.346, 0.307, 0, 0.292, 0.382, 0.347);
      k.box(frame, ruby, -0.344, 0.537, 0, 0.377, 0.074, 0.439, 0.035);
      k.box(frame, gilt, -0.344, 0.493, 0, 0.361, 0.02, 0.415);
      for (const s of [-1, 1]) {
        k.box(frame, gilt, -0.341, 0.382, s * 0.178, 0.234, 0.168, 0.018);
        k.box(frame, glass, -0.341, 0.382, s * 0.19, 0.206, 0.141, 0.017);
        k.box(frame, ruby, -0.341, 0.384, s * 0.204, 0.014, 0.144, 0.014);
        k.plane(frame, number, -0.347, 0.206, s * 0.18, 0.117, 0.112, 0, s < 0 ? PI : 0);
        wheel(g, -0.343, 0.13, s);
        wheel(g, -0.063, 0.13, s);
        wheel(g, 0.18, 0.093, s);
        wheel(g, 0.389, 0.093, s);
      }
      for (let i = -3; i < 4; i++)
        k.rod(frame, ruby, V(0.481, 0.121, i * 0.046), V(0.651, -0.064, i * 0.056), 0.016);
      k.box(frame, gilt, 0.648, -0.07, 0, 0.041, 0.024, 0.407);
    } else if (tender) {
      k.box(frame, ruby, 0, 0.228, 0, len, 0.203, 0.34);
      for (let j = 0; j < 17; j++)
        k.ball(frame, coal, (random() - 0.5) * 0.405, 0.325, (random() - 0.5) * 0.223, 0.074);
      for (let j = 0; j < 2; j++) k.box(frame, gilt, 0, 0.161 + 0.161 * j, 0, len + 0.009, 0.017, 0.354);
      for (const s of [-1, 1]) for (const x of [-0.182, 0.182]) wheel(g, x, 0.092, s);
    } else {
      k.box(frame, paint, 0, 0.301, 0, 0.824, 0.335, 0.353);
      k.box(frame, coal, 0, 0.491, 0, 0.893, 0.097, 0.404, 0.048);
      for (const y of [0.209, 0.442]) k.box(frame, gilt, 0, y, 0, 0.837, 0.021, 0.387);
      for (const s of [-1, 1]) {
        for (let j = -2; j <= 2; j++) {
          const x = 0.151 * j;
          k.box(frame, gilt, x, 0.339, 0.179 * s, 0.126, 0.161, 0.022);
          k.box(frame, glass, x, 0.339, 0.195 * s, 0.104, 0.137, 0.011);
          k.box(frame, paint, x, 0.361, 0.203 * s, 0.117, 0.011, 0.009);
          if (j % 2 === 0) k.halo(frame, x, 0.335, 0.21 * s, 0xff9a27, 0.369, 0.33);
        }
        for (const x of [-0.328, -0.138, 0.138, 0.328]) wheel(g, x, 0.084, s);
      }
    }
    batch(frame);
    return g;
  }
  const cars = [0, 1, 2, 3, 4].map(car);
  const plume = new T.SpriteMaterial({
    map: radial(true),
    color: 0xfff4db,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const steam = Array.from({ length: 22 }, () => {
    const g = new T.Sprite(plume.clone());
    stage.add(g);
    return g;
  });
  const sparkle = canvas(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "#ffffef");
    g.addColorStop(0.13, "#ffffd1");
    g.addColorStop(0.27, "#ffce6b97");
    g.addColorStop(1, "#ffb53c00");
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    c.fillStyle = "#ffffdc";
    c.beginPath();
    c.moveTo(32, 0);
    c.lineTo(35, 29);
    c.lineTo(59, 32);
    c.lineTo(35, 35);
    c.lineTo(32, 64);
    c.lineTo(29, 35);
    c.lineTo(5, 32);
    c.lineTo(29, 29);
    c.fill();
  });
  const n = 900,
    seed = Float32Array.from({ length: n * 5 }, random);
  function twinkles(n: number, size: number, color: number) {
    const geo = new T.BufferGeometry();
    const pos = new T.BufferAttribute(new Float32Array(n * 3), 3);
    geo.setAttribute("position", pos);
    const cloud = new T.Points(
      geo,
      new T.PointsMaterial({
        color,
        map: sparkle,
        size,
        depthWrite: false,
        transparent: true,
        blending: T.AdditiveBlending,
      }),
    );
    cloud.frustumCulled = false;
    stage.add(cloud);
    return { pos, cloud };
  }
  const trail = twinkles(n, 0.129, 0xffd977);
  const magic = twinkles(660, 0.121, 0xfff5e7);
  const a = V(),
    b = V(),
    up = V(),
    side = V(),
    basis = new T.Matrix4(),
    worldUp = V(0, 1, 0);
  const smooth = T.MathUtils.smoothstep;
  function scale(u: number) {
    return smooth(u, 0, 0.058) * (1 - smooth(u, 0.731, 0.894));
  }
  stage.visible = false;
  const tail = [0, 0.884, 1.706, 2.658, 3.61];
  const sampler = track.getSpacedPoints(1400);
  return (time: number, power: number) => {
    stage.visible = time >= 0 && time < duration;
    if (!stage.visible) return;
    const travel = Math.max(0, (time - 0.21) / (duration - 1.04));
    const lead = travel * (length + 3.64);
    cars.forEach((g, i) => {
      const u = (lead - tail[i]) / length;
      g.visible = u > 0 && u < 0.894;
      if (!g.visible) return;
      track.getPointAt(u, g.position);
      track.getTangentAt(u, a);
      side.crossVectors(a, worldUp).normalize();
      up.crossVectors(side, a);
      g.setRotationFromMatrix(basis.makeBasis(a, up, side));
      g.rotateX(0.081 * Math.sin(u * 19));
      g.scale.setScalar(scale(u));
    });
    wheels.forEach((g, i) => (g.rotation.z = (i % 8 < 4 ? 1 : -1) * time * 9.5));
    steam.forEach((o, i) => {
      const v = (i / steam.length + time * 1.37) % 1;
      const u = (lead - v * 1.83) / length;
      o.visible = u > 0 && u < 0.888;
      if (!o.visible) return;
      const s = scale(u);
      track.getPointAt(u, o.position);
      o.position.addScaledVector(track.getTangentAt(u, b), 0.295 * s);
      o.position.y += s * (0.62 + v * 0.482);
      o.position.x += 0.108 * v * Math.sin(i * 1.78 + time * 3.1);
      o.scale.setScalar(s * (0.142 + 0.338 * v));
      o.material.opacity = 0.42 * (1 - v);
    });
    for (let i = 0; i < n; i++) {
      const j = i * 5,
        v = (seed[j] + lead / 7.17) % 1;
      const u = (lead - v * 7.17) / length;
      if (u <= 0 || u > 0.899) {
        trail.pos.setXYZ(i, 0, -2, 0);
        continue;
      }
      const q = sampler[~~(u * 1400)];
      const r = (0.073 + v * v * 0.76) * scale(u);
      trail.pos.setXYZ(
        i,
        q.x + (seed[j + 1] - 0.5) * r * 2,
        q.y - 0.109 + (seed[j + 2] - 0.5) * r * 1.89 - v * 0.155,
        q.z + (seed[j + 3] - 0.5) * r * 2,
      );
    }
    trail.pos.needsUpdate = true;
    trail.cloud.material.opacity = power * 0.725;
    for (let i = 0; i < 660; i++) {
      const j = i * 5;
      const radius = 0.6 + 4.21 * seed[j];
      const a = seed[j + 1] * TAU + time * (0.26 + seed[j + 2] * 0.36);
      const y = (seed[j + 3] * 5 - time * (0.39 + seed[j + 4] * 0.47) + 15) % 5;
      magic.pos.setXYZ(i, Math.cos(a) * radius, y, Math.sin(a) * radius - 0.65);
    }
    magic.pos.needsUpdate = true;
    magic.cloud.material.opacity = power * 0.92;
  };
}
