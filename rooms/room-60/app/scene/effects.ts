import * as T from "three";
import { Kit, random, paint, gradient } from "./kit";

export function effects(k: Kit) {
  const rand = random(917);
  const flakes = new Float32Array(2500 * 3);
  for (let i = 0; i < flakes.length; i += 3) {
    flakes[i] = rand() * 35 - 17.5;
    flakes[i + 1] = rand() * 19 - 6;
    flakes[i + 2] = -rand() * 24 - 4.6;
    if (i % 12 === 0) {
      flakes[i] = rand() * 15 + 5;
      flakes[i + 2] = rand() * 20 - 5;
    }
  }
  const snow = new T.BufferGeometry();
  snow.setAttribute("position", new T.BufferAttribute(flakes, 3));
  const snowflake = paint(64, 64, (c) =>
    gradient(c, 32, 32, 32, "#ffffffff", "#ffffffed", "#ffffffac", "#ffffff1c", "#ffffff00"),
  );
  const dust = new T.Points(
    snow,
    new T.PointsMaterial({
      color: "#e9f3ff",
      map: snowflake,
      size: 0.112,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    }),
  );
  k.scene.add(dust);
  // Chrysanthemum fireworks. Each trail follows the same ballistic arc as its tip.
  const sparks = Array.from({ length: 5 }, (_, j) => {
    const count = 92,
      steps = 9;
    const loc = new T.BufferAttribute(new Float32Array(count * steps * 6), 3);
    const colors = new T.BufferAttribute(new Float32Array(count * steps * 6), 3);
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", loc);
    geo.setAttribute("color", colors);
    const lines = new T.LineSegments(
      geo,
      new T.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    lines.frustumCulled = false;
    k.scene.add(lines);
    const heads = new T.BufferGeometry();
    const tips = new T.BufferAttribute(new Float32Array(count * 3), 3);
    heads.setAttribute("position", tips);
    const embers = new T.Points(
      heads,
      new T.PointsMaterial({
        size: 0.34,
        map: k.rad,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    lines.add(embers);
    embers.frustumCulled = false;
    const dirs = Array.from({ length: count }, (_, i) => {
      const a = ((i + rand() * 0.7) * Math.PI * 2) / count,
        l = i % 3 === 0 ? 0.53 + rand() * 0.26 : 0.8 + rand() * 0.2;
      return [Math.cos(a) * l, Math.sin(a) * l, rand() - 0.5, rand()];
    });
    const glow = k.glow("#ff863e", 0, 0, 0, 5, 0.4, false);
    const tint = new T.Color();
    const start = (x: number, y: number, z: number, color: string, t: number, r: number) => {
      lines.position.set(x, y, z);
      glow.position.copy(lines.position);
      tint.set(color);
      glow.material.color.copy(tint);
      embers.material.color.copy(tint);
      age = t;
      radius = r;
    };
    let age = 8,
      radius = 2;
    if (j === 0) start(1.85, 5.68, -24, "#ffc365", 0.91, 2.18);
    if (j === 1) start(-7.98, 4.3, -24, "#ff798f", 1.14, 1.84);
    function frame(dt: number) {
      age += dt;
      lines.visible = glow.visible = age < 2.55;
      if (!lines.visible) return;
      const fade = Math.min(1, (2.55 - age) * 0.78);
      glow.material.opacity = 0.55 * Math.exp(-age * 2.9) + 0.094 * fade;
      lines.material.opacity = fade * 0.78;
      embers.material.opacity = fade;
      let n = 0;
      for (const [a, b, c, d] of dirs) {
        const intensity = age > 1.6 ? 0.69 + 0.31 * Math.sin(age * 21 + d * 104) : 1;
        for (let i = 0; i < steps; i++) {
          for (let q = 0; q < 2; q++) {
            const u = (i + q) / steps,
              t = Math.max(0, age - u * (0.45 + age * 0.12)),
              l = radius * (1 - Math.exp(-t * 1.62));
            loc.setXYZ(n, a * l, b * l - 0.274 * t * t, c * l);
            if (i === 0 && q === 0) tips.setXYZ(n / (steps * 2), a * l, b * l - 0.274 * t * t, c * l);
            const v = intensity * (1 - u) ** 1.4 * (1.4 + d),
              white = u < 0.08 ? 0.23 : 0;
            colors.setXYZ(n++, v * tint.r + white, v * tint.g + white, v * tint.b + white);
          }
        }
      }
      tips.needsUpdate = loc.needsUpdate = colors.needsUpdate = true;
    }
    return { start, frame };
  });
  let next = 2.8,
    index = 1;
  return (dt: number, t: number, show: boolean) => {
    for (let i = 0; i < flakes.length; i += 3) {
      flakes[i] += dt * (0.12 + 0.24 * Math.cos(t * 1.3 + i));
      flakes[i + 1] -= dt * (0.37 + (0.31 * (i % 7)) / 7);
      if (flakes[i + 1] < -6) {
        flakes[i + 1] = 13;
        flakes[i] = i % 12 === 0 ? rand() * 15 + 5 : rand() * 35 - 17.5;
      }
    }
    snow.attributes.position.needsUpdate = true;
    next -= dt;
    if (next <= 0) {
      index = (index + 1) % sparks.length;
      const x = rand() * 19 - 9.5;
      sparks[index].start(
        x,
        3.6 + rand() * 3.61,
        -24,
        ["#ff8796", "#ffcc67", "#9aecff", "#ffae55", "#ffc098"][index],
        0,
        1.38 + rand() * 1.25,
      );
      next = show ? 0.52 : 1.9 + rand() * 2.4;
    }
    sparks.forEach((s) => s.frame(dt));
  };
}
