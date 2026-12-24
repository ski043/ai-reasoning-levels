import * as T from "three";
import { Studio, pi, tau, Finish } from "./studio";
import { gift } from "./christmas";
import { jewel } from "./suite";
import { paint, star } from "./art";

export const duration = 13;
const smooth = (v: number) => T.MathUtils.smoothstep(v, 0, 1);
export function snowfall(s: Studio, indoors = false) {
  const count = indoors ? 1250 : 2550;
  const w = indoors ? 9 : 14,
    h = indoors ? 5.15 : 8;
  const data = new Float32Array(count * 3);
  const original = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    original[i * 3] = (s.rand() - 0.5) * w;
    original[i * 3 + 1] = s.rand() * h;
    original[i * 3 + 2] = indoors ? 0.45 + s.rand() * 9 : -0.44 - s.rand() * 8;
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(data, 3));
  const flake = paint(32, 32, (c) => {
    if (indoors) star(c, 16, 16, 16, 6, "white", 0.38);
    else {
      const gradient = c.createRadialGradient(16, 16, 1, 16, 16, 16);
      gradient.addColorStop(0, "#ffffff");
      gradient.addColorStop(0.48, "#fffffff2");
      gradient.addColorStop(1, "#ffffff00");
      c.fillStyle = gradient;
      c.fillRect(0, 0, 32, 32);
    }
  });
  const mat = new T.PointsMaterial({
    map: flake,
    color: indoors ? "#ffefa6" : "#e1fbff",
    size: indoors ? 0.048 : 0.047,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const snow = new T.Points(geo, mat);
  snow.frustumCulled = false;
  s.scene.add(snow);
  return (time: number, opacity = 1) => {
    snow.visible = opacity > 0;
    if (!snow.visible) return;
    mat.opacity = opacity;
    for (let i = 0; i < count; i++) {
      const j = 3 * i;
      data[j] = original[j] + Math.sin(i + time * 0.89) * 0.214 + Math.sin(i * 7 + time * 0.4) * 0.43;
      data[j + 1] = h - ((original[j + 1] + time * (0.286 + (i % 11) * 0.053)) % h) - (indoors ? 0 : 1);
      data[j + 2] = original[j + 2] + 0.17 * Math.sin(i + time * 0.627);
    }
    geo.attributes.position.needsUpdate = true;
  };
}

export function express(s: Studio) {
  const { scene, group, block, cylinder, ball, ring, beam, brass, gold, walnut, black, finish, basic } =
    s;
  const world = group(scene, [0, 0.037, 3.128]);
  world.visible = false;
  const snow = snowfall(s, true);
  const red = finish("#dc1522", undefined, 42),
    green = finish("#0c5652", undefined, 32),
    light = basic("#ffeda7");
  const track = group(world, [0, 0, 0]);
  const radius = 1.522;
  for (const k of [-1, 1]) {
    ring(track, brass, [0, 0.031, 0], radius + k * 0.179, 0.021, true);
    ring(track, basic("#ffd987"), [0, 0.048, 0], radius + k * 0.179, 0.007, true);
  }
  for (let i = 0; i < 63; i++) {
    const a = (tau * i) / 63;
    const slat = group(track, [radius * Math.sin(a), 0, radius * Math.cos(a)], a);
    block(slat, walnut, [0, 0, 0], [0.064, 0.03, 0.556]);
    for (const k of [-1, 1]) ball(slat, light, [0, 0.015, 0.241 * k], 0.014, 6);
  }
  s.batch(track);
  const carriages: T.Group[] = [],
    wheels: T.Group[] = [];
  for (let i = 0; i < 5; i++) {
    const car = group(world, [0, 0, 0]);
    carriages.push(car);
    const g = group(car, [0, 0, 0]);
    s.shadow(g, 0, 0, 1.32, 0.864, 0.009);
    const len = i === 0 ? 1.056 : 0.773;
    block(g, black, [0, 0.238, 0], [len, 0.091, 0.45], 0.022);
    block(g, red, [0, 0.281, 0], [len + 0.014, 0.035, 0.468]);
    block(g, brass, [-len * 0.572, 0.2, 0], [0.179, 0.046, 0.052]);
    for (const k of [-1, 1])
      for (const side of [-1, 1]) {
        const w = group(car, [k * len * 0.317, 0.179, side * 0.186]);
        wheels.push(w);
        cylinder(w, black, [0, 0, 0], 0.131, 0.06, 0.131, 19).rotation.x = pi / 2;
        ring(w, gold, [0, 0, side * 0.036], 0.114, 0.014);
        cylinder(w, red, [0, 0, side * 0.038], 0.104, 0.02).rotation.x = pi / 2;
        for (let j = 0; j < 4; j++)
          block(w, brass, [0, 0, side * 0.051], [0.203, 0.014, 0.014]).rotation.z = (j * pi) / 4;
        ball(w, gold, [0, 0, side * 0.069], 0.034, 8);
        s.batch(w);
      }
    if (!i) {
      // Red cab, enamel boiler, bell, headlamp and flared chimney.
      block(g, red, [-0.314, 0.558, 0], [0.427, 0.551, 0.469], 0.025);
      for (const k of [-1, 1]) {
        block(g, brass, [-0.321, 0.651, k * 0.237], [0.286, 0.263, 0.025], 0.032);
        block(g, basic("#ffca63"), [-0.321, 0.651, k * 0.256], [0.228, 0.21, 0.025], 0.035);
        for (let l = 0; l < 2; l++)
          block(g, red, [-0.321, 0.651, k * 0.275], [l ? 0.026 : 0.241, l ? 0.214 : 0.024, 0.021]);
        beam(g, gold, [-0.528, 0.34, k * 0.222], [-0.528, 0.801, k * 0.222], 0.013);
        beam(g, brass, [0.48, 0.552, k * 0.171], [-0.11, 0.552, k * 0.171], 0.013);
      }
      block(g, green, [-0.324, 0.859, 0], [0.564, 0.083, 0.588], 0.032);
      block(g, gold, [-0.324, 0.826, 0], [0.549, 0.024, 0.576]);
      cylinder(g, green, [0.185, 0.481, 0], 0.201, 0.613, 0.201, 32).rotation.z = pi / 2;
      for (const x of [-0.063, 0.094, 0.336, 0.465])
        ring(g, brass, [x, 0.481, 0], 0.202, 0.014).rotation.y = pi / 2;
      cylinder(g, black, [0.503, 0.481, 0], 0.174, 0.054).rotation.z = pi / 2;
      ring(g, gold, [0.523, 0.481, 0], 0.171, 0.017).rotation.y = pi / 2;
      ball(g, light, [0.546, 0.481, 0], [0.052, 0.084, 0.084]);
      cylinder(g, black, [0.331, 0.757, 0], 0.064, 0.238, 0.077);
      cylinder(g, red, [0.331, 0.902, 0], 0.092, 0.143, 0.142);
      cylinder(g, brass, [0.331, 0.981, 0], 0.148, 0.041, 0.148);
      ball(g, brass, [0.035, 0.691, 0], [0.072, 0.117, 0.071]);
      for (let j = -3; j <= 3; j++)
        beam(g, red, [0.482, 0.265, j * 0.051], [0.609, 0.086, j * 0.064], 0.014);
      beam(g, gold, [0.609, 0.086, -0.204], [0.609, 0.086, 0.204], 0.017);
    } else {
      block(g, i % 2 ? green : red, [0, 0.38, 0], [0.752, 0.161, 0.406], 0.012);
      for (const k of [-1, 1]) {
        block(g, brass, [0, 0.457, k * 0.203], [0.781, 0.036, 0.031]);
        const crest = group(g, [0, 0.381, k * 0.218], k < 0 ? pi : 0);
        jewel(s, crest, [0, 0, 0], 0.069, 5);
      }
      const colors: Finish[] = [green, red, s.knit, s.wool];
      for (const k of [-1, 1])
        gift(
          s,
          g,
          [k * 0.17, 0.455, 0],
          0.288,
          0.137 + 0.23 * s.rand(),
          0.302,
          colors[(i + k + 1) % 4],
          k > 0 ? gold : s.wool,
          k * 0.142,
        );
      if (i === 4) ball(g, basic("#ff2e19"), [-0.388, 0.398, 0], 0.04, 9);
    }
    s.batch(g);
  }
  const smokeMap = paint(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 3, 32, 32, 32);
    g.addColorStop(0, "#ffeddaee");
    g.addColorStop(0.54, "#fff9f477");
    g.addColorStop(1, "#f6f4ff00");
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
  const smokeMat = new T.SpriteMaterial({
    map: smokeMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.36,
  });
  const puffs = Array.from({ length: 21 }, () => s.add(world, new T.Sprite(smokeMat), [0, 0, 0]));
  const lightbulb = s.add(world, new T.PointLight("#ffb94c", 0.997, 2.422, 1.67), [0, 0, 0]);
  const set = (t: number) => {
    const progress = Math.min(smooth(t / 1.4), smooth((duration - t) / 1.4));
    snow(t, progress);
    world.visible = t > 0 && t < duration;
    lightbulb.intensity = progress;
    if (!world.visible) return;
    world.scale.setScalar(Math.max(0.001, progress));
    const angle = (u: number) => u * 1.038 - 2.37;
    for (const [i, car] of carriages.entries()) {
      const a = angle(t) - (i ? 0.701 + (i - 1) * 0.573 : 0);
      car.position.set(Math.sin(a) * radius, 0.005 * Math.sin(t * 26 + i), Math.cos(a) * radius);
      car.rotation.y = a;
    }
    for (const w of wheels) w.rotation.z = (-angle(t) * radius) / 0.14;
    lightbulb.position.set(
      Math.sin(angle(t) + 0.436) * radius,
      0.63,
      Math.cos(angle(t) + 0.436) * radius,
    );
    for (const [i, o] of puffs.entries()) {
      const f = (i / 19 + t * 1.04) % 1,
        a = angle(t - f) + 0.225;
      o.position.set(Math.sin(a) * radius, 1.014 + f * 0.896, Math.cos(a) * radius);
      o.scale.setScalar(0.46 * Math.sin(f * pi) ** 0.8);
    }
  };
  set(0);
  return set;
}
