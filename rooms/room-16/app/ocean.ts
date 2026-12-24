import * as T from "three";

export function canvasMap(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d")!);
  const map = new T.CanvasTexture(el);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
export function ocean(scene: T.Scene) {
  let seed = 16;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const water = canvasMap(2048, 1024, (c) => {
    const g = c.createLinearGradient(0, 40, 0, 950);
    ["#bffff7", "#38dbef", "#0385ae", "#01476a", "#01162e"].forEach((v, i) =>
      g.addColorStop(i / 4, v),
    );
    c.fillStyle = g;
    c.fillRect(0, 0, 2048, 1024);
    c.globalCompositeOperation = "screen";
    for (let i = 0; i < 210; i++) {
      const x = rand() * 2100,
        w = rand() ** 3 * 95 + 2;
      const grad = c.createLinearGradient(x, 0, x - 270, 820);
      grad.addColorStop(0, "rgba(170,255,243,.12)");
      grad.addColorStop(1, "rgba(16,185,255,0)");
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + w, 0);
      c.lineTo(x * 1.4 - 605 + w * 1.6, 900);
      c.lineTo(x * 1.4 - 605, 900);
      c.fill();
    }
    c.globalCompositeOperation = "source-over";
    for (let i = 0; i < 5; i++) {
      c.fillStyle = [
        "#07648c55",
        "#03537c80",
        "#043c5e99",
        "#022744cc",
        "#001e34",
      ][i];
      c.beginPath();
      c.moveTo(0, 1024);
      let n = 0;
      for (let x = 0; x <= 2048; x += 3) {
        n = n * 0.93 + rand() * 14 - 7;
        const y =
          635 +
          i * 62 -
          180 * Math.pow(Math.abs(x - 1024) / 1024, 1.3) +
          Math.sin(x * 0.01 + i * 2) * 55 +
          Math.sin(x * 0.035 + i) * 15 +
          n;
        c.lineTo(x, y);
      }
      c.lineTo(2048, 1024);
      c.fill();
    }
    for (let i = 0; i < 6500; i++) {
      c.fillStyle = "rgba(196,255,255," + rand() * 0.42 + ")";
      c.fillRect(rand() * 2048, rand() * 1024, rand() * 2, rand() * 2);
    }
  });
  const back = new T.Mesh(
    new T.PlaneGeometry(72, 36),
    new T.MeshBasicMaterial({ map: water }),
  );
  back.position.set(0, 2, -23);
  scene.add(back);
  const dots = [];
  for (let i = 0; i < 1500; i++)
    dots.push(rand() * 36 - 18, rand() * 13 - 4, -4 - rand() * 15);
  const particles = new T.Points(
    new T.BufferGeometry().setAttribute(
      "position",
      new T.Float32BufferAttribute(dots, 3),
    ),
    new T.PointsMaterial({
      color: 0x99faff,
      size: 0.025,
      opacity: 0.62,
      transparent: true,
    }),
  );
  scene.add(particles);
  const stone = new T.IcosahedronGeometry(1, 1);
  const bank = new T.InstancedMesh(
    stone,
    new T.MeshStandardMaterial({ flatShading: true }),
    460,
  );
  const transform = new T.Object3D();
  for (let i = 0; i < 460; i++) {
    const x = rand() * 28 - 14;
    transform.position.set(
      x,
      -1.58 + rand() * 0.65 + Math.abs(x) * 0.09,
      -5.15 - rand() * 6,
    );
    transform.scale.set(0.3 + rand() * 1.2, 0.3 + rand() * 0.84, 0.6 + rand());
    transform.rotation.set(rand(), rand(), rand());
    transform.updateMatrix();
    bank.setMatrixAt(i, transform.matrix);
    bank.setColorAt(
      i,
      new T.Color([0x042937, 0x073447, 0x07485a, 0x062440][i % 4]),
    );
  }
  scene.add(bank);
  const fish = new T.Shape();
  fish.moveTo(-0.55, 0.18);
  fish.lineTo(-0.34, 0);
  fish.quadraticCurveTo(0, 0.29, 0.5, 0);
  fish.quadraticCurveTo(0, -0.24, -0.34, 0);
  fish.lineTo(-0.55, -0.18);
  const school = new T.InstancedMesh(
    new T.ShapeGeometry(fish),
    new T.MeshBasicMaterial({ color: 0x003853, side: T.DoubleSide }),
    240,
  );
  const dummy = new T.Object3D();
  for (let i = 0; i < 240; i++) {
    const x = rand() * 30 - 15;
    dummy.position.set(
      x,
      1.5 + Math.sin(x * 0.53) * 1.4 + (rand() + rand() - 1) * 2,
      -10 - rand() * 9,
    );
    dummy.rotation.z = 0.27 * Math.cos(x * 0.53);
    dummy.scale.setScalar(0.09 + rand() * 0.31);
    dummy.updateMatrix();
    school.setMatrixAt(i, dummy.matrix);
  }
  scene.add(school);
  // Ribbon kelp and branching sea fans
  const reef = new T.BufferGeometry(),
    verts: number[] = [],
    cols: number[] = [];
  function ribbon(
    x: number,
    y: number,
    z: number,
    l: number,
    w: number,
    a: number,
    col: T.Color,
    depth: number,
  ) {
    for (let i = 0; i < 6; i++) {
      const b = a + rand() * 0.58 - 0.29,
        xx = x + (Math.sin(b) * l) / 6,
        yy = y + (Math.cos(b) * l) / 6,
        r = w * (1 - i / 7),
        s = w * (1 - (i + 1) / 7);
      verts.push(
        x - r,
        y,
        z,
        x + r,
        y,
        z,
        xx - s,
        yy,
        z,
        xx - s,
        yy,
        z,
        x + r,
        y,
        z,
        xx + s,
        yy,
        z,
      );
      for (let j = 0; j < 6; j++) cols.push(col.r, col.g, col.b);
      x = xx;
      y = yy;
      if (depth && i % 2)
        ribbon(
          x,
          y,
          z + 0.01,
          l * 0.53,
          w * 0.56,
          a + (rand() < 0.5 ? -1 : 1) * (0.34 + rand() * 0.6),
          col.clone().multiplyScalar(1.35),
          depth - 1,
        );
    }
  }
  for (let i = 0; i < 320; i++) {
    const x = rand() * 24 - 12,
      z = -5 - rand() * 5;
    ribbon(
      x,
      -1.6,
      z,
      1.32 + rand() * (0.85 + Math.abs(x) * 0.29),
      0.035 + rand() * 0.13,
      rand() - 0.5,
      new T.Color([0x01384b, 0x026573, 0x00465e, 0x012938][i % 4]),
      0,
    );
  }
  for (let i = 0; i < 38; i++) {
    const x = rand() * 20 - 10;
    ribbon(
      x,
      -1,
      -5.4 - rand() * 2,
      1 + rand() * (0.55 + Math.abs(x) * 0.16),
      0.05,
      rand() - 0.5,
      new T.Color(i % 3 ? 0x042e49 : 0xa44057),
      3,
    );
  }
  reef.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
  reef.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
  scene.add(
    new T.Mesh(
      reef,
      new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
    ),
  );
  function manta(
    scale: number,
    x: number,
    y: number,
    z: number,
    angle: number,
  ) {
    const group = new T.Group();
    scene.add(group);
    group.position.set(x, y, z);
    group.scale.setScalar(scale);
    group.rotation.order = "YXZ";
    group.rotation.set(0.18, angle, 0.35);
    const skin = new T.MeshStandardMaterial({
      color: 0x063750,
      roughness: 0.65,
      side: T.DoubleSide,
    });
    const belly = new T.MeshStandardMaterial({
      color: 0x8bd6de,
      side: T.DoubleSide,
    });
    const geo = new T.PlaneGeometry(2, 1, 64, 18),
      p = geo.attributes.position;
    const base: { u: number; v: number; h: number; z: number }[] = [];
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i),
        v = p.getY(i) + 0.5,
        t = Math.abs(u);
      const tail = -0.52 + 0.58 * Math.sqrt(t) - 0.17 * t * t,
        front = 0.43 - 0.54 * t ** 1.8;
      const h =
        (0.11 * Math.exp(-u * u * 21) + 0.035) *
        (1 - t) *
        Math.sin(v * Math.PI);
      base.push({ u, v, h, z: tail + (front - tail) * v });
    }
    const underside = geo.clone();
    group.add(new T.Mesh(geo, skin), new T.Mesh(underside, belly));
    const sphere = new T.SphereGeometry(1, 24, 12);
    function ell(
      mat: T.Material,
      x: number,
      y: number,
      z: number,
      a: number,
      b: number,
      c: number,
    ) {
      const m = new T.Mesh(sphere, mat);
      m.position.set(x, y, z);
      m.scale.set(a, b, c);
      group.add(m);
      return m;
    }
    ell(skin, 0, 0, 0.04, 0.21, 0.12, 0.42);
    for (const k of [-1, 1]) {
      ell(skin, k * 0.132, -0.014, 0.449, 0.036, 0.035, 0.122).rotation.x =
        0.26;
      ell(skin, k * 0.176, 0.008, 0.316, 0.055, 0.052, 0.072);
      ell(
        new T.MeshBasicMaterial({ color: 0x83ecfc }),
        k * 0.222,
        0.017,
        0.33,
        0.009,
        0.009,
        0.012,
      );
    }
    const line = new T.CatmullRomCurve3([
      new T.Vector3(0, 0, -0.34),
      new T.Vector3(0, -0.025, -0.76),
      new T.Vector3(0.07, 0.03, -1.35),
    ]);
    group.add(new T.Mesh(new T.TubeGeometry(line, 24, 0.009, 6), skin));
    const spots = new T.InstancedMesh(
      new T.IcosahedronGeometry(1, 0),
      new T.MeshBasicMaterial({ color: 0x72c9d8 }),
      100,
    );
    group.add(spots);
    const pattern = Array.from({ length: 100 }, () => ({
      idx: Math.floor(rand() * base.length),
      r: 0.003 + rand() * 0.009,
    }));
    return (t: number) => {
      const phase = t * 1.12 + x;
      for (let i = 0; i < p.count; i++) {
        const { u, v, h, z } = base[i];
        const bend =
          u *
          u *
          (0.41 *
            Math.sin(phase - Math.abs(u) * 1.8 + v * 0.54 * (1 - Math.abs(u))) +
            0.12);
        p.setXYZ(i, u, bend + h, z);
        underside.attributes.position.setXYZ(i, u, bend - h * 0.65, z);
      }
      for (const g of [geo, underside]) {
        g.attributes.position.needsUpdate = true;
        g.computeVertexNormals();
      }
      pattern.forEach(({ idx, r }, i) => {
        dummy.position.fromBufferAttribute(p, idx);
        dummy.scale.setScalar(r);
        dummy.updateMatrix();
        spots.setMatrixAt(i, dummy.matrix);
      });
      spots.instanceMatrix.needsUpdate = true;
      group.position.x = x + Math.sin(t * 0.13) * scale * 0.74;
      group.position.y = y + Math.sin(phase * 0.7) * 0.22;
      group.rotation.z = 0.5 + 0.16 * Math.cos(phase * 0.64);
      group.rotation.y = angle + 0.24 * Math.sin(t * 0.24);
    };
  }
  const rays = [
    manta(3.28, -0.68, 2.77, -8.5, 0.88),
    manta(1.56, 6.4, 4.15, -12, 1.16),
    manta(1.23, 4.3, 3.15, -13, 1.1),
  ];
  return (t: number) => {
    rays.forEach((f) => f(t));
    particles.position.y = Math.sin(t * 0.2) * 0.6;
    school.position.x = Math.sin(t * 0.13) * 3;
  };
}
