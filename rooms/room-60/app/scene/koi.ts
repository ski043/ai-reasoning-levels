import * as T from "three";
import { Kit, paint, random } from "./kit";

// The fish is built along a flexible spine. Vertex x measures distance
// from the nose, so the tail follows the head with a travelling wave.
export function moonKoi(k: Kit) {
  const group = new T.Group();
  k.scene.add(group);
  const rand = random(510);
  const scales = paint(1024, 512, (c) => {
    c.fillStyle = "#fff0aa";
    c.fillRect(0, 0, 1024, 512);
    for (const [x, y, r] of [
      [151, 262, 100],
      [365, 191, 103],
      [430, 243, 83],
      [561, 288, 74],
      [651, 308, 101],
      [812, 253, 71],
      [409, 17, 130],
      [714, 481, 90],
    ]) {
      c.fillStyle = "#ff4610";
      c.beginPath();
      c.ellipse(x, y, r * 1.23, r * 0.82, 0.45, 0, 7);
      c.fill();
    }
    for (let i = 0; i < 29; i++)
      for (let j = 0; j < 16; j++) {
        c.lineWidth = 3;
        c.strokeStyle = "#ffb638c9";
        c.beginPath();
        c.arc(257 + i * 27 + (j % 2) * 13, j * 32, 21, -1, 1);
        c.stroke();
      }
    for (let i = 0; i < 400; i++) {
      c.fillStyle = "#fffcbea6";
      c.beginPath();
      c.arc(rand() * 1024, rand() * 512, rand() * 3, 0, 7);
      c.fill();
    }
    c.strokeStyle = "#fd9234";
    c.lineWidth = 5;
    c.beginPath();
    c.ellipse(128, 230, 104, 73, -0.55, -0.51, 1.41);
    c.stroke();
  });
  scales.colorSpace = T.SRGBColorSpace;
  const fins = paint(256, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#fff39b");
    g.addColorStop(0.48, "#ff8c1a");
    g.addColorStop(0.9, "#ff4812");
    g.addColorStop(1, "#fff2a7");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i <= 256; i += 12) {
      c.fillStyle = "#fffbc280";
      c.fillRect(i, 0, 3, 256);
    }
  });
  fins.colorSpace = T.SRGBColorSpace;
  const surfaces: { g: T.BufferGeometry; original: Float32Array }[] = [];
  function surface(texture: T.Texture, f: (u: number, v: number) => number[], body = false) {
    const g = new T.PlaneGeometry(1, 1, body ? 70 : 32, body ? 40 : 12);
    const pos = g.attributes.position;
    const colors = [];
    for (let i = 0; i < pos.count; i++) {
      const u = g.attributes.uv.getX(i),
        v = 1 - g.attributes.uv.getY(i);
      const [x, y, z] = f(u, v);
      pos.setXYZ(i, x, y, z);
      const b = body ? 0.58 + 0.42 * Math.cos((v - 0.43) * Math.PI * 2) : 1;
      colors.push(1, b, 0.38 + b * 0.62);
    }
    g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    const mesh = new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        vertexColors: true,
        map: texture,
        side: T.DoubleSide,
        transparent: !body,
        opacity: body ? 1 : 0.94,
      }),
    );
    group.add(mesh);
    mesh.frustumCulled = false;
    surfaces.push({ g, original: new Float32Array(pos.array) });
  }
  surface(
    scales,
    (u, v) => {
      const r = 0.697 * Math.sin(u ** 0.72 * Math.PI) ** 0.62 * (1 - 0.48 * u) + 0.033;
      return [3.62 * u, r * Math.sin(2 * Math.PI * v), -r * 0.81 * Math.cos(2 * Math.PI * v)];
    },
    true,
  );
  for (const s of [-1, 1]) {
    surface(fins, (u, v) => [
      3.22 + 0.37 * u + v * (0.6 + 0.91 * u),
      s * (0.13 * u + v * (0.18 + u * 0.72) + 0.12 * Math.sin(v * 4)),
      0.18 * v * Math.sin(4 * u),
    ]);
    surface(fins, (u, v) => [
      1.06 + 0.54 * u + (0.87 + 0.22 * u) * v,
      -0.19 - 0.25 * v - 0.46 * v * Math.sin(u * 2.63),
      s * (0.37 + 0.36 * v),
    ]);
    surface(fins, (u, v) => [
      2.2 + 0.47 * u + 0.52 * v,
      -0.25 - 0.33 * v * Math.sin(u * 2.75),
      s * (0.2 + 0.18 * v),
    ]);
    for (const [color, x, y, z, r] of [
      ["#ffa82d", 0.424, 0.066, 0.362, 0.127],
      ["#31111b", 0.41, 0.071, 0.443, 0.091],
      ["#ffffff", 0.382, 0.106, 0.524, 0.029],
    ] as const) {
      const eye = new T.Mesh(new T.SphereGeometry(r, 14, 10), new T.MeshBasicMaterial({ color }));
      eye.position.set(x, y, s * z);
      group.add(eye);
    }
    const whisker = new T.CatmullRomCurve3(
      [
        [0.066, -0.086, 0.083],
        [0.03, -0.211, 0.198],
        [0.27, -0.43, 0.31],
        [0.45, -0.56, 0.48],
        [0.74, -0.599, 0.52],
      ].map(([x, y, z]) => new T.Vector3(x, y, z * s)),
    );
    group.add(
      new T.Mesh(
        new T.TubeGeometry(whisker, 20, 0.012, 5, false),
        new T.MeshBasicMaterial({ color: "#ffcb5b" }),
      ),
    );
  }
  surface(fins, (u, v) => [1.12 + u * 1.72 + 0.41 * v, 0.55 - 0.264 * u + v * 0.362 * Math.sin(u * 3.05), 0]);
  const halo = k.glow("#ff942e", 0, 0, 0, 6.71, 0.58, false);
  const loc = new T.BufferAttribute(new Float32Array(420 * 3), 3),
    geo = new T.BufferGeometry();
  geo.setAttribute("position", loc);
  const glitter = new T.Points(
    geo,
    new T.PointsMaterial({
      color: "#ffca4a",
      size: 0.145,
      map: k.rad,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  glitter.frustumCulled = false;
  k.scene.add(glitter);
  return (t: number) => {
    group.visible = halo.visible = glitter.visible = t < 9.85;
    if (!group.visible) return;
    const x = 10 - t * 2.71;
    const y = 2.53 + 0.53 * Math.sin(t * 1.77);
    group.position.set(x, y, -9.22 + 0.97 * Math.cos(t * 1.43));
    group.rotation.set(0.15 * Math.sin(t * 2.7), 0.33 * Math.cos(t * 1.65), -0.26 * Math.cos(t * 1.77));
    halo.position.copy(group.position);
    halo.position.x += 1.55;
    for (const { g, original } of surfaces) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const [a, b, c] = [original[i * 3], original[i * 3 + 1], original[i * 3 + 2]];
        const s = Math.max(0, a - 0.56);
        p.setXYZ(
          i,
          a,
          b + 0.01 * s * s * Math.cos(t * 3 - s),
          c + 0.061 * s * s * Math.sin(t * 4.83 - s * 1.91),
        );
      }
      p.needsUpdate = true;
    }
    for (let i = 0; i < loc.count; i++) {
      const u = (t * 0.53 + i * 0.38719) % 1,
        a = i * 327.21 + 0.4 * t;
      loc.setXYZ(
        i,
        x + u * 8,
        y + Math.sin(a) * (0.31 + u * 1.39) - u * 0.45,
        group.position.z + Math.cos(a) * (0.5 + u * 1.13),
      );
    }
    loc.needsUpdate = true;
  };
}
