import * as T from "three";
import { ball, basic, batch, canvasMap, glow, group, mesh, randomSequence, TAU, vec } from "./forms";
import { manta } from "./manta";
import { makeBloom } from "./bloom";

function water(scene: T.Scene) {
  const rand = randomSequence(977);
  const tex = canvasMap(512, 512, (c) => {
    const d = c.createImageData(512, 512);
    for (let i = 0; i < d.data.length; i += 4) {
      d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.floor(rand() * 256);
      d.data[i + 3] = 255;
    }
    c.putImageData(d, 0, 0);
  });
  tex.colorSpace = T.NoColorSpace;
  const uniforms = { noiseMap: { value: tex }, time: { value: 0 }, bloom: { value: 0 } };
  const sky = new T.ShaderMaterial({
    uniforms,
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 dir;
      void main(){
        dir=position-cameraPosition;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 dir;uniform sampler2D noiseMap;uniform float time,bloom;
      float noise(vec2 p){return texture2D(noiseMap,p).r;}
      void main(){
        vec3 d=normalize(dir);vec2 uv=d.xy;
        float y=uv.y+.075-.27*uv.x*uv.x;
        float source=1.-smoothstep(.03,.83,length((uv-vec2(.07,.51))*vec2(.81,1.)));
        vec3 color=mix(vec3(.014,.055,.153),vec3(.016,.35,.55),smoothstep(-.26,.13,y));
        color=mix(color,vec3(.02,.535,.79),smoothstep(.045,.54,y));
        color+=vec3(.132,.251,.244)*source;
        color+=vec3(.33,.31,.14)*source*source*source;
        float angle=(uv.x-.175)/max(.22,.95-uv.y);
        float t=time*.001;
        float shafts=noise(vec2(angle*.36,t))*noise(vec2(angle*.135,.52-t));
        shafts+=noise(vec2(angle*.038,.28+t))*.51+noise(vec2(angle*.84,.17-t))*.11;
        color+=vec3(.49,.82,.77)*(shafts-.41)*(.14+.37*source)*smoothstep(-.24,.44,y);
        if(d.y>.01){
          vec2 p=d.xz/d.y*.047;
          float surface=noise(p+vec2(t,t*.9))*.4+noise(p*.42-vec2(t,t))*.6;
          color+=vec3(.32,.48,.59)*(surface-.42)*smoothstep(.095,.51,d.y);
        }
        color=mix(color,color*vec3(.32,.29,.65)+vec3(.1,.012,.15),bloom);
        gl_FragColor=vec4(color,1.);
      }`,
  });
  mesh(scene, new T.SphereGeometry(85, 40, 28), sky).renderOrder = -10;
  return (time: number, bloom: number) => {
    uniforms.time.value = time;
    uniforms.bloom.value = bloom;
  };
}

function reef(scene: T.Scene, map: T.Texture) {
  const rand = randomSequence(501);
  const ledges = group(scene);
  const stone = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const colors = [0x082036, 0x102b42, 0x0d3550, 0x11293e, 0x173952];
  function rock(x: number, y: number, z: number, w: number, h: number, d: number) {
    const g = new T.DodecahedronGeometry(1, 2);
    const pos = g.attributes.position;
    const attrs = [];
    const tint = new T.Color(colors[Math.floor(rand() * colors.length)]);
    for (let i = 0; i < pos.count; i++) {
      const a = pos.getX(i),
        b = pos.getY(i),
        c = pos.getZ(i);
      const v =
        1 + 0.12 * Math.sin(13 * a + 4 * b) * Math.cos(12 * c - b) + 0.071 * Math.sin(26 * c + 9 * a + b);
      pos.setXYZ(i, (a * v + b * 0.22) * w, b * v * h, c * v * d);
      const top = Math.max(0, b - 0.34) * (0.78 + 0.22 * Math.cos(20 * a));
      attrs.push(tint.r + 0.024 * top, tint.g + 0.22 * top, tint.b + 0.21 * top);
    }
    g.setAttribute("color", new T.Float32BufferAttribute(attrs, 3));
    g.computeVertexNormals();
    mesh(ledges, g, stone, x, y, z).rotation.y = rand() * TAU;
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 50; i++) {
      const x = rand() * 27 + 3,
        z = -18 - rand() * 17;
      const h = 1 + rand() * 5.5 + Math.min(x, 15) * 0.32;
      rock(side * x, -6, z, 1.5 + rand() * 3, h, 1.5 + rand() * 2);
    }
    for (let i = 0; i < 33; i++) {
      const x = rand() * 7 + 2.1,
        z = -10 - rand() * 7;
      rock(side * x, -3.7, z, rand() * 1.9 + 0.65, rand() * 2.8 + x * 0.29, 1 + rand());
    }
  }
  for (let i = 0; i < 34; i++) {
    const x = rand() * 16 - 8;
    rock(
      x,
      -2.36,
      -6.5 - rand() * 2.4,
      0.73 + rand() * 1.8,
      1.42 + rand() * 0.89 + Math.pow(Math.abs(x) / 6, 3) * 1.7,
      0.72 + rand(),
    );
  }
  // Fan corals are tapered branches, with a different plane and silhouette for each colony.
  const coralPositions: number[] = [],
    coralColors: number[] = [];
  function branch(a: T.Vector3, b: T.Vector3, rad: number, end: number, color: T.Color) {
    const forward = b.clone().sub(a).normalize();
    const u = vec(0, 0, 1).cross(forward).normalize(),
      v = forward.clone().cross(u);
    const corners = [];
    for (let j = 0; j <= 5; j++) {
      const wave = u
        .clone()
        .multiplyScalar(Math.cos((TAU * j) / 5))
        .addScaledVector(v, Math.sin((TAU * j) / 5));
      corners.push([a.clone().addScaledVector(wave, rad), b.clone().addScaledVector(wave, end)]);
      if (!j) continue;
      const [p, q] = corners[j - 1],
        [r, s] = corners[j];
      for (const point of [p, r, q, r, s, q]) {
        coralPositions.push(point.x, point.y, point.z);
        coralColors.push(color.r, color.g, color.b);
      }
    }
  }
  const shades = [0xff464e, 0xf73b50, 0xff8023, 0xed339d, 0x55f7d1];
  const polyps = [0xffaf86, 0xff537e, 0xffdd82, 0xff73b7, 0x85ffdf].map(basic);
  function fan(x: number, y: number, z: number, h: number, index: number) {
    const tint = new T.Color(shades[index % shades.length]);
    function twig(a: T.Vector3, angle: number, len: number, rad: number, depth: number) {
      const b = a.clone().add(vec(Math.sin(angle) * len, Math.cos(angle) * len, (rand() - 0.5) * len * 0.75));
      branch(a, b, rad, rad * 0.85, tint.clone().multiplyScalar(2.5 - depth * 0.41));
      if (!depth) ball(ledges, polyps[index % 5], b.x, b.y, b.z, rad * 1.39, rad * 2.22, rad * 1.39, 5);
      if (depth) {
        twig(b, angle * 0.88 + (rand() - 0.5) * 0.98, len * (0.77 + rand() * 0.24), rad * 0.77, depth - 1);
        twig(
          b,
          angle * 0.66 + (rand() > 0.5 ? 1 : -1) * (0.48 + rand() * 0.64),
          len * (0.57 + rand() * 0.31),
          rad * 0.65,
          depth - 1,
        );
      }
    }
    for (let j = -1; j <= 1; j++) twig(vec(x, y, z), 0.76 * j, h * 0.247, 0.055 * h, 5);
  }
  const weeds = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  function kelp(x: number, y: number, z: number, h: number) {
    const gp = [],
      cl = [],
      idx = [];
    const color = new T.Color(rand() < 0.6 ? 0x009a87 : 0x80cd78);
    const lean = rand() - 0.5;
    const w = (0.021 + 0.065 * rand()) * h;
    for (let j = 0; j <= 12; j++) {
      const a = j / 12;
      const cx = x + a * h * lean + Math.sin(a * 8 + x * 8) * 0.17 * a;
      const cz = z + Math.sin(a * 4 + z) * 0.17 * a;
      for (let k = -1; k <= 1; k++) {
        gp.push(
          cx + k * w * Math.sin(a * 3.11),
          y + a * h,
          cz + w * k * Math.cos(a * 6 + x * 3) + (k === 0 ? w * 0.4 : 0),
        );
        const m = (0.09 + a) * (0.78 + k * 0.21);
        cl.push(color.r * m, color.g * m, color.b * m);
      }
      const n = j * 3;
      if (j < 12) idx.push(n, n + 3, n + 1, n + 3, n + 4, n + 1, n + 1, n + 4, n + 2, n + 2, n + 4, n + 5);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(gp, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(cl, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    mesh(ledges, g, weeds);
  }
  const tips = basic(0xffc36a);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 22; i++) {
      const x = (rand() * 5.8 + 0.34) * side,
        edge = Math.pow(Math.abs(x) / 5.65, 3);
      const z = -4.75 - rand() * 1.98,
        y = -0.64 + edge * 1.54 + rand() * 0.35;
      const h = (rand() * 0.73 + 0.37) * (1 + edge);
      rock(x, y - 0.56, z, 0.85, 0.7, 0.57);
      if (i % 2 === 0) fan(x, y, z, h * 1.35, i);
      for (let j = 0; j < 7; j++) kelp(x + rand() - 0.5, y - 0.15, z + rand() * 0.5, h * (rand() + 0.27));
      for (let j = 0; j < 5; j++) {
        const a = x + (rand() - 0.5) * 0.61,
          b = y + 0.2 + rand() * 0.22;
        ball(ledges, tips, a, b, z + 0.52, 0.026, 0.044, 0.026, 6);
      }
      if (i % 4 === 1) glow(ledges, map, 0xff743c, x, y + 0.31, z + 0.55, 0.84, 0.28);
    }
    for (let i = 0; i < 36; i++) {
      const x = side * (5.35 + rand() * 1.4);
      kelp(x, 0.5 + rand(), -6 - rand() * 2, rand() * 3.45 + 0.93);
    }
  }
  // Closest to the glass: cushions of luminous tube worms and plate corals.
  const sponges = [0x00b498, 0xa21059, 0xf4571c, 0x3720a4].map(
    (color) => new T.MeshLambertMaterial({ color, emissive: new T.Color(color).multiplyScalar(0.23) }),
  );
  for (const d of [-1, 1])
    for (let j = 0; j < 18; j++) {
      const a = rand() * 4.86;
      const x = d * (a + 0.46),
        y = 0.087 + Math.pow(a / 5, 3) * 1.2,
        z = -4.36 - rand() * 0.91;
      const k = Math.floor(rand() * 4);
      rock(x, y - 0.48, z, 0.89, 0.6, 0.55);
      for (let i = 0; i < 15; i++) {
        const xx = x + (rand() - 0.5) * 0.57,
          zz = z + (rand() - 0.5) * 0.43;
        const h = 0.11 + rand() * 0.27,
          w = 0.054 + rand() * 0.067;
        if (j % 2) {
          const v = ball(ledges, sponges[k], xx, y + h * 0.45, zz, w, h, w, 9);
          v.rotation.z = (x - xx) * 1.7;
          ball(
            ledges,
            polyps[k],
            xx + h * Math.sin(-v.rotation.z) * 0.97,
            y + h * 1.39,
            zz,
            w * 0.57,
            w * 0.48,
            w * 0.57,
            7,
          );
        } else {
          const dish = ball(ledges, sponges[k], xx, y + h, zz, w * 2.2, w * 0.53, w * 2.16, 11);
          dish.rotation.z = x - xx;
        }
      }
      if (j % 2)
        glow(ledges, map, [0x3affca, 0xff456a, 0xff9a24, 0xaa6fff][k], x, y + 0.34, z + 0.31, 0.88, 0.39);
    }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(coralPositions, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(coralColors, 3));
  g.computeVertexNormals();
  mesh(ledges, g, new T.MeshLambertMaterial({ side: T.DoubleSide, vertexColors: true, emissive: 0x35080b }));
  batch(ledges);
}

function shoals(scene: T.Scene) {
  const rand = randomSequence(72);
  const shade = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  const positions = [],
    colors = [];
  const p = vec(0.52, 0, 0),
    u = vec(0.02, 0.17, 0),
    v = vec(-0.14, -0.135, 0),
    q = vec(-0.41, 0, 0);
  for (const s of [-1, 1]) {
    const r = vec(0.08, 0, 0.105 * s);
    for (const [a, b, c, f] of [
      [p, u, r, 1.25],
      [v, p, r, 1],
      [u, q, r, 0.69],
      [q, v, r, 0.71],
      [q, vec(-0.62, 0.177, 0), vec(-0.55, 0, 0), 1.4],
      [q, vec(-0.55, 0, 0), vec(-0.62, -0.14, 0), 1.27],
      [u, vec(-0.21, 0.21, 0), q, 0.79],
    ] as [T.Vector3, T.Vector3, T.Vector3, number][]) {
      for (const pt of [a, b, c]) {
        positions.push(...pt.toArray());
        colors.push(f, f, f);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const fish: { x: number; y: number; z: number; d: number; size: number; color: number; phase: number }[] =
    [];
  for (const [x, y, z, n, d, h, size] of [
    [-5.7, 2.48, -8, 18, 1, 1.18, 0.36],
    [5, 3.1, -7.6, 13, -1, 1.33, 0.37],
    [-7, 5.25, -14, 32, 1, 1.46, 0.46],
    [5, 1, -11, 19, -1, 0.71, 0.33],
    [-1, 1.54, -6, 8, 1, 0.45, 0.29],
  ]) {
    for (let i = 0; i < n; i++) {
      const a = (rand() - 0.5) * 4.95;
      fish.push({
        x: x + a,
        y: y + (rand() - 0.5) * h + Math.sin(a) * 0.2,
        z: z - rand() * 2.4,
        d,
        size: (0.56 + rand()) * size,
        color: rand() < 0.26 && z > -10 ? 0xffb13d : rand() < 0.29 ? 0x60adbd : 0x042039,
        phase: rand() * TAU,
      });
    }
  }
  const school = new T.InstancedMesh(geo, shade, fish.length);
  school.frustumCulled = false;
  scene.add(school);
  const dummy = new T.Object3D();
  fish.forEach((f, i) => school.setColorAt(i, new T.Color(f.color)));
  return (t: number) => {
    fish.forEach((f, i) => {
      const x = ((f.x + f.d * t * (0.25 + f.size * 0.48) + 12012) % 24) - 12;
      dummy.position.set(
        x,
        f.y + 0.18 * Math.sin(x * 0.78 + t * 0.52 + f.phase),
        f.z + 0.42 * Math.sin(0.65 * t + f.phase),
      );
      dummy.rotation.set(
        0,
        (f.d < 0 ? Math.PI : 0) + 0.36 * Math.cos(t * 5 + f.phase),
        0.1 * Math.sin(t * 2 + f.phase),
      );
      dummy.scale.setScalar(f.size);
      dummy.updateMatrix();
      school.setMatrixAt(i, dummy.matrix);
    });
    school.instanceMatrix.needsUpdate = true;
  };
}

export function createOcean(map: T.Texture) {
  const scene = new T.Scene();
  const fog = (scene.fog = new T.FogExp2(0x075485, 0.042));
  const hemi = new T.HemisphereLight(0x86edff, 0x4769ac, 1.72);
  const key = new T.DirectionalLight(0xb6fff7, 2.1);
  key.position.set(-5, 8, 2);
  scene.add(hemi, key);
  const sky = water(scene);
  reef(scene, map);
  const fish = shoals(scene),
    ray = manta(scene);
  const rand = randomSequence(12);
  const ps = new T.BufferGeometry(),
    p = [];
  for (let i = 0; i < 2100; i++) p.push(rand() * 29 - 14.5, rand() * 15 - 5, -4 - rand() * 17);
  ps.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  const dust = new T.Points(
    ps,
    new T.PointsMaterial({
      color: 0xbffaff,
      map,
      size: 0.094,
      opacity: 0.77,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  scene.add(dust);
  const bubbleMap = canvasMap(64, 64, (c) => {
    const fill = c.createRadialGradient(32, 32, 6, 32, 32, 30);
    fill.addColorStop(0, "#ffffff00");
    fill.addColorStop(0.78, "#c0f8ff11");
    fill.addColorStop(0.97, "#adf2ffbe");
    c.fillStyle = fill;
    c.beginPath();
    c.arc(32, 32, 30, 0, TAU);
    c.fill();
    c.fillStyle = "#feffffea";
    c.beginPath();
    c.ellipse(22, 12, 8, 4, -0.6, 0, TAU);
    c.fill();
  });
  const air = new T.BufferGeometry();
  const bubbles = Array.from({ length: 86 }, () => ({
    height: rand() * 7,
    x: (rand() < 0.5 ? 1 : -1) * (2.8 + rand() * 2.99),
    z: -5.6 - rand() * 2.75,
  }));
  const attr = new T.BufferAttribute(new Float32Array(bubbles.length * 3), 3);
  air.setAttribute("position", attr);
  const foam = new T.Points(
    air,
    new T.PointsMaterial({
      map: bubbleMap,
      transparent: true,
      opacity: 0.55,
      size: 0.107,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  foam.frustumCulled = false;
  scene.add(foam);
  const bloom = makeBloom(scene, map);
  return {
    scene,
    update(t: number, elapsed: number) {
      const strength = bloom(elapsed);
      fog.color.set(0x075485).lerp(new T.Color(0x251560), strength);
      hemi.intensity = 1.72 - strength;
      dust.position.set(Math.sin(t * 0.14), Math.sin(t * 0.083) * 2, 0);
      bubbles.forEach((b, i) =>
        attr.setXYZ(
          i,
          b.x + Math.sin(t * 1.65 + i) * 0.078,
          ((b.height + t * (0.19 + 0.026 * (i % 5))) % 7) - 0.6,
          b.z,
        ),
      );
      attr.needsUpdate = true;
      sky(t, strength);
      fish(t);
      ray(t);
      return strength;
    },
  };
}
