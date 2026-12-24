import * as T from "three";
import { batch, drum, glow, group, mesh, oval, plain, random, tube } from "./kit";

function manta(parent: T.Group, scale: number, color: string) {
  const ray = group(parent);
  ray.scale.setScalar(scale);
  const skin = plain(color),
    belly = plain("#81c5ce");
  // A pair of joined surfaces form the back and belly. The central
  // disc stays firm as an undulation travels to each wingtip.
  const wing = new T.PlaneGeometry(1, 1, 108, 44);
  const under = wing.clone();
  const pos = wing.attributes.position,
    low = under.attributes.position;
  const colors = [],
    ventral = [];
  const gleam = new T.Color("#47afb9"),
    spot = new T.Color("#9addda");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * 2,
      u = Math.abs(x),
      v = pos.getY(i) + 0.5;
    const front = 1.23 - 1.65 * u ** 1.8 + 0.09 * Math.exp(-((u - 0.24) ** 2) * 130);
    const back = -1.55 + 1.12 * u ** 0.64 + 0.16 * Math.sin(u * 6);
    const z = T.MathUtils.lerp(back, front, v);
    const depth = Math.sin(Math.PI * v) ** 0.55 * (0.31 * Math.exp(-u * u * 18) + 0.054 * (1 - u));
    const arch = 0.26 * u * u;
    pos.setXYZ(i, x * 3.65, arch + depth, z);
    low.setXYZ(i, x * 3.65, arch - depth * 0.72, z);
    const shoulder = Math.exp(-((v - 0.94 + u * 0.72) ** 2) * 190 - (u - 0.24) ** 2 * 62);
    const streak = Math.exp(-((v - 0.96) ** 2) * 200);
    const c = skin.color
      .clone()
      .lerp(gleam, 0.13 * v + 0.17 * streak + 0.043 * Math.cos(x * 14 + z * 4) + 0.045);
    c.lerp(spot, 0.47 * shoulder + 0.22 * Math.exp(-(u ** 2) * 82 - (v - 0.91) ** 2 * 290));
    colors.push(c.r, c.g, c.b);
    const b = skin.color
      .clone()
      .lerp(belly.color, 0.88 * Math.exp(-u * u * 3.5) * Math.sin(v * Math.PI) ** 0.43);
    ventral.push(b.r, b.g, b.b);
  }
  wing.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  under.setAttribute("color", new T.Float32BufferAttribute(ventral, 3));
  const mat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  mesh(ray, wing, mat);
  mesh(ray, under, mat);
  const base = pos.array.slice(),
    baseLow = low.array.slice();
  oval(ray, skin, 0, 0.012, 1.16, 0.73, 0.119, 0.15);
  oval(ray, belly, 0, -0.052, 1.23, 0.53, 0.053, 0.092);
  const tip = plain("#8cdae2");
  for (const side of [-1, 1]) {
    const s = side;
    const horn = new T.TubeGeometry(
      new T.CatmullRomCurve3([
        new T.Vector3(s * 0.72, 0.04, 0.91),
        new T.Vector3(s * 0.65, 0, 1.25),
        new T.Vector3(s * 0.54, 0.08, 1.66),
        new T.Vector3(s * 0.42, 0.16, 1.84),
      ]),
      16,
      0.125,
      12,
    );
    const hp = horn.attributes.position;
    for (let j = 0; j < hp.count; j++) {
      const t = horn.attributes.uv.getX(j);
      hp.setY(j, hp.getY(j) * (1 - 0.7 * t) + 0.1 * t * t);
    }
    mesh(ray, horn, skin);
    for (let i = 0; i < 5; i++) {
      const z = 0.15 + i * 0.127;
      tube(
        ray,
        skin,
        [
          [s * 0.21, -0.255, z],
          [s * 0.42, -0.22, z + 0.03],
          [s * 0.61, -0.182, z - 0.03],
        ],
        0.014,
      );
    }
    tube(
      ray,
      tip,
      [
        [s * 0.51, -0.02, 1.37],
        [s * 0.44, 0.01, 1.65],
        [s * 0.4, 0.13, 1.82],
      ],
      0.036,
    );
    oval(ray, skin, s * 0.72, 0.07, 0.98, 0.17, 0.145, 0.25);
    oval(ray, tip, s * 0.834, 0.127, 1.08, 0.055, 0.049, 0.064);
    oval(ray, plain("#031326"), s * 0.86, 0.14, 1.1, 0.036, 0.035, 0.04);
  }
  tube(
    ray,
    skin,
    [
      [0, 0, -1],
      [0, 0.04, -1.9],
      [0.21, 0.08, -2.82],
      [0.58, 0.28, -4.45],
    ],
    0.026,
  );
  const fin = drum(ray, skin, 0, 0.23, -0.92, 0.022, 0.56, 0.32, 4);
  fin.rotation.x = -0.65;
  fin.scale.x = 0.23;
  return (t: number) => {
    for (let i = 0; i < pos.count; i++) {
      const u = Math.abs(base[3 * i] / 3.65);
      const lift =
        1.08 * Math.sin(t - u * 1.55 + 0.32 * base[3 * i + 2]) * Math.max(0, (u - 0.18) / 0.82) ** 1.58;
      pos.setY(i, base[3 * i + 1] + lift);
      low.setY(i, baseLow[3 * i + 1] + lift);
    }
    pos.needsUpdate = low.needsUpdate = true;
    return ray;
  };
}

export function ocean(scene: T.Scene, soft: T.Texture) {
  const rand = random(170);
  const water = group(scene);
  const time = { value: 0 };
  const sea = new T.ShaderMaterial({
    uniforms: { time },
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 world;
    void main(){ world=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(world,1.); }`,
    fragmentShader: `
    varying vec3 world;
    uniform float time;
    float rough(float x){
      return .5+.22*sin(x*8.4)+.14*cos(x*21.)+.095*sin(x*43.)+.08*cos(x*89.)+.05*sin(x*167.);
    }
    void main(){
      vec3 v=normalize(world-cameraPosition);
      vec2 p=v.xy/max(.3,-v.z);
      float light=clamp(.50+p.y*1.62-.14*abs(p.x+.1),0.,1.);
      vec3 col=mix(vec3(.009,.085,.19),vec3(.012,.52,.65),light);
      float sun=exp(-length((p-vec2(-.17,.39))*vec2(1.3,2.3))*1.95);
      col+=sun*vec3(.27,.54,.39);
      float q=(p.x+.29)/max(.16,1.15-p.y);
      float t=time*.18;
      float rays=pow(max(.0,rough(q*2.+t*.07)*rough(q*3.-t*.05)),1.45);
      col+=vec3(.42,.82,.75)*rays*(light*.69+.08);
      col+=.038*rough(q*6.+sin(t+q)*.12)*light;
      gl_FragColor=vec4(col,1.);
    }`,
  });
  const sky = mesh(scene, new T.SphereGeometry(110, 44, 24), sea);
  sky.renderOrder = -10;
  // Layered ridges and volcanic outcrops around a deep central ravine.
  const rocks = group(water);
  for (let layer = 0; layer < 4; layer++) {
    const material = new T.MeshBasicMaterial({ vertexColors: true });
    const deep = new T.Color(["#07617b", "#05415c", "#052f45", "#032036"][layer]);
    const edge = new T.Color(["#148097", "#0a637b", "#08556a", "#075369"][layer]);
    const z = -35 + layer * 9;
    const width = (3 - z) * 1.8;
    for (let j = 0; j < 50; j++) {
      const x = ((j - 25) * width) / 50;
      const a = Math.abs(x) / width;
      const peak = (a * 0.6 - 0.29 + 0.054 * Math.sin(x * 0.6 + layer) + rand() * 0.06) * (3 - z) + 1.6;
      const h = peak + 14;
      const rock = new T.IcosahedronGeometry(1, 3);
      const p = rock.attributes.position;
      const colors = [];
      for (let k = 0; k < p.count; k++) {
        const xx = p.getX(k),
          yy = p.getY(k),
          zz = p.getZ(k);
        const noise =
          Math.sin(13 * xx + 7 * yy) * Math.sin(9 * zz - yy * 3) * 0.09 +
          0.035 * Math.sin(xx * 29 + zz * 16 + yy * 23);
        p.setXYZ(k, xx * (1 + noise), yy + noise * 0.45, zz * (1 + noise));
        const c = deep.clone().lerp(edge, Math.max(0, yy * 0.6 + noise * 3 + 0.12 * xx));
        colors.push(c.r, c.g, c.b);
      }
      rock.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      const stone = mesh(rocks, rock, material, x, peak - h * 0.55, z - rand() * 2.2);
      stone.scale.set(width * (0.026 + 0.046 * rand()), h * 0.55, width * 0.04);
    }
  }
  batch(rocks);
  const garden = group(water);
  const coral = ["#03516a", "#148585", "#073448", "#052136", "#0f6778", "#1db3b1"].map(plain);
  const tips = plain("#7affef");
  function sprig(x: number, y: number, z: number, a: number, len: number, m: T.Material, n: number) {
    const dx = len * Math.sin(a),
      dy = len * Math.cos(a);
    const branch = drum(garden, m, x + dx / 2, y + dy / 2, z, len * 0.055, len * 1.08, len * 0.105, 5);
    branch.rotation.z = -a;
    if (n > 0) {
      sprig(x + dx, y + dy, z, a + rand() * 0.9 - 0.14, len * 0.71, m, n - 1);
      sprig(x + dx, y + dy, z, a - rand() * 0.9 + 0.1, len * 0.78, m, n - 1);
    } else if (rand() < 0.2) mesh(garden, new T.IcosahedronGeometry(0.021), tips, x + dx, y + dy, z);
  }
  for (let i = 0; i < 78; i++) {
    const x = rand() * 17 - 8.5,
      z = -5.5 - rand() * 3.6;
    const len = 0.24 + rand() * 0.42;
    sprig(x, -1.68 + 0.034 * x * x + rand() * 0.65, z, rand() - 0.5, len, coral[Math.floor(rand() * 6)], 4);
  }
  batch(garden);
  const main = manta(water, 1, "#062943");
  const small = manta(water, 0.6, "#0c6078");
  const fishGeo = new T.BufferGeometry();
  fishGeo.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      [
        0.6, 0, 0, -0.1, 0.19, 0, -0.35, 0, 0, 0.6, 0, 0, -0.35, 0, 0, -0.1, -0.13, 0, -0.27, 0, 0, -0.55,
        0.17, 0, -0.55, -0.17, 0, 0, 0.09, 0, -0.16, 0.25, 0, -0.13, 0.09, 0,
      ],
      3,
    ),
  );
  const school = new T.InstancedMesh(fishGeo, new T.MeshBasicMaterial({ side: T.DoubleSide }), 260);
  water.add(school);
  const temp = new T.Object3D();
  const fish = Array.from({ length: school.count }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    school.setColorAt(i, new T.Color(rand() > 0.83 ? "#87dcd8" : rand() > 0.5 ? "#07526a" : "#052e48"));
    return {
      x: side * (3 + rand() * 11),
      y: side > 0 ? 2.4 : 2.9,
      spread: (rand() + rand() - 1) * 1.95,
      z: -10 - rand() * 10,
      size: rand() * 0.32 + 0.08,
      side,
    };
  });
  const specks = new T.BufferGeometry();
  const dust = [];
  for (let i = 0; i < 2400; i++) dust.push(rand() * 38 - 19, rand() * 15 - 6, -5 - rand() * 19);
  specks.setAttribute("position", new T.Float32BufferAttribute(dust, 3));
  const points = new T.Points(
    specks,
    new T.PointsMaterial({
      map: soft,
      size: 0.083,
      transparent: true,
      depthWrite: false,
      opacity: 0.69,
      color: "#bfffff",
      blending: T.AdditiveBlending,
    }),
  );
  water.add(points);
  const bubbles = new T.InstancedMesh(
    new T.SphereGeometry(1, 10, 8),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `varying vec3 n;
    void main(){n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 n;
    void main(){vec3 v=normalize(n);float shine=pow(max(0.,dot(v,normalize(vec3(-.4,.6,.5)))),29.);
    gl_FragColor=vec4(.61,.94,1.,shine+.51*pow(1.-abs(v.z),2.));}`,
    }),
    105,
  );
  bubbles.frustumCulled = false;
  water.add(bubbles);
  const air = Array.from({ length: bubbles.count }, (_, i) => ({
    x: [-4.29, 5.71, -7.48][i % 3] + rand() * 0.52,
    z: -7.12 - rand() * 3,
    r: 0.014 + rand() ** 3 * 0.066,
    phase: rand() * 10,
  }));
  const bloom = jellyfish(water, soft);
  return (t: number, surprise: number) => {
    time.value = t;
    points.position.set(0.28 * Math.sin(t * 0.4), Math.sin(t * 0.27) * 0.55, 0);
    const ray = main(t * 1.24 + 2.72);
    const a = t * 0.116 + 0.2;
    ray.position.set(4.35 * Math.cos(a) - 2.42, 2.35 + 0.36 * Math.sin(0.69 * t), -10.4 + 2.2 * Math.sin(a));
    ray.rotation.set(
      -0.23 + 0.08 * Math.cos(t * 0.7),
      Math.atan2(-4.35 * Math.sin(a), 2.2 * Math.cos(a)) - 0.19,
      -0.53 + 0.088 * Math.cos(t * 0.45),
      "YXZ",
    );
    const other = small(t * 1.6 + 1);
    other.position.set(
      -6 + 3 * Math.sin(t * 0.18),
      3.94 + 0.7 * Math.sin(0.48 * t),
      -16.8 + 1.8 * Math.cos(0.18 * t),
    );
    other.rotation.set(-0.17, Math.PI / 2 + t * 0.18, 0.3, "YXZ");
    fish.forEach(({ x, y, spread, z, size, side }, i) => {
      const u = x + side * 3 * Math.sin(t * 0.14);
      temp.position.set(
        u,
        y + Math.sin(0.43 * u + t * 0.3) * 1.25 + spread + Math.cos(i + t * 1.3) * 0.13,
        z,
      );
      temp.scale.set(size * side * (0.9 + 0.12 * Math.cos(i + t * 6)), size, size);
      temp.rotation.z = side * 0.16 * Math.cos(0.43 * u + t * 0.3);
      temp.updateMatrix();
      school.setMatrixAt(i, temp.matrix);
    });
    school.instanceMatrix.needsUpdate = true;
    air.forEach(({ x, z, r, phase }, i) => {
      const h = (phase + t * (0.34 + 4 * r)) % 10;
      temp.position.set(x + 0.21 * Math.sin(phase + t * 1.2 + h) + 0.08 * Math.sin(t * 2.12), h - 2.1, z);
      temp.scale.set(r, r * 0.92, r);
      temp.updateMatrix();
      bubbles.setMatrixAt(i, temp.matrix);
    });
    bubbles.instanceMatrix.needsUpdate = true;
    bloom(surprise);
  };
}

function jellyfish(parent: T.Group, soft: T.Texture) {
  const colony = group(parent);
  const rand = random(109);
  const bells = Array.from({ length: 23 }, (_, i) => {
    const g = group(colony);
    const color = i % 3 ? "#ff8d64" : "#ff5b9e";
    glow(g, soft, color, 0, 0, 0, 4, 0.54);
    const bell = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      uniforms: { tint: { value: new T.Color(color) } },
      vertexShader: `varying vec3 v; varying vec2 coord;
      void main(){v=normalMatrix*normal;coord=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 v;varying vec2 coord;uniform vec3 tint;
      void main(){
        float edge=pow(1.-abs(normalize(v).z),2.);
        float stripe=pow(.5+.5*cos(coord.x*75.398),14.);
        float rim=1.-smoothstep(0.,.08,coord.y);
        gl_FragColor=vec4(tint+vec3(.12,.17,.09),.18+.63*edge+.28*stripe+.68*rim);
      }`,
    });
    const cap = mesh(g, new T.SphereGeometry(0.72, 48, 24, 0, Math.PI * 2, 0, 1.77), bell);
    cap.scale.y = 0.79;
    const strings = new T.BufferGeometry();
    const positions = new T.BufferAttribute(new Float32Array(10 * 22 * 6), 3);
    strings.setAttribute("position", positions);
    const line = new T.LineSegments(
      strings,
      new T.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    line.frustumCulled = false;
    g.add(line);
    const x = rand() * 16 - 8,
      z = -6 - rand() * 9,
      scale = 0.35 + rand() * 0.96;
    return (t: number) => {
      const s = t - i * 0.42 + 1.78;
      g.visible = s > 0 && s < 12;
      if (!g.visible) return;
      g.position.set(x + 0.55 * Math.cos(s * 0.81 + i), -3 + s * 1.16 + 0.21 * Math.sin(3 * s + i), z);
      g.scale.setScalar(scale);
      g.rotation.z = 0.21 * Math.sin(s + i);
      cap.scale.x = 1 + 0.13 * Math.sin(3 * s + i);
      for (let j = 0; j < 10; j++)
        for (let k = 0; k < 44; k++) {
          const f = Math.floor((k + 1) / 2) / 22;
          positions.setXYZ(
            j * 44 + k,
            Math.sin(j * 2.4) * (0.51 - 0.22 * f) + 0.2 * f * Math.cos(f * 10 - s * 3 + j),
            -0.06 - f * (1.58 + 0.72 * Math.cos(j)),
            Math.cos(j * 2.4) * 0.48,
          );
        }
      positions.needsUpdate = true;
    };
  });
  return (s: number) => {
    colony.visible = s >= 0 && s < 21;
    if (colony.visible) bells.forEach((update) => update(s));
  };
}
