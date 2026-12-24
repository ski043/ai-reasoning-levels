import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { canvasTexture, noise3, rng, softDot } from "./textures";

export interface Ocean {
  scene: THREE.Scene;
  /** calm: 0 normal, 1 everything small has fled. dark: 0 room lit, 1 room dark. */
  update(t: number, dt: number, calm: number, dark: number): void;
}

const FLOOR = -1.7;
const DEEP = 0x031a27;

function groundY(x: number, z: number) {
  const far = Math.min(1, Math.max(0, (-z - 7) / 14));
  return FLOOR + noise3(x * 0.16, z * 0.16, 1) * (0.35 + far * 1.3) + noise3(x * 0.7, z * 0.7, 5) * 0.12;
}

function lumpy(radius: number, detail: number, amount: number, freq: number, seed: number) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + noise3(v.x * freq + seed, v.y * freq, v.z * freq) * amount);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildOcean(): Ocean {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(DEEP, 0.042);
  const R = rng(999);
  const dot = softDot();
  const time = { value: 0 };
  const updaters: ((t: number, dt: number, calm: number, dark: number) => void)[] = [];
  const add = <T extends THREE.Object3D>(o: T, parent: THREE.Object3D = scene): T => {
    parent.add(o);
    return o;
  };
  const lambert = (color: number, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

  // water, darker below
  add(
    new THREE.Mesh(
      new THREE.SphereGeometry(110, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {},
        vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `
          varying vec3 vP;
          void main(){
            float h = normalize(vP).y;
            vec3 low = vec3(0.001,0.004,0.008), mid = vec3(0.0009,0.0103,0.0203), high = vec3(0.004,0.040,0.072);
            vec3 c = h < 0.0 ? mix(mid, low, clamp(-h*3.0,0.,1.)) : mix(mid, high, clamp(h*1.6,0.,1.));
            gl_FragColor = vec4(c,1.);
          }`,
      }),
    ),
  );

  const hemi = add(new THREE.HemisphereLight(0x5fc7e8, 0x071018, 0.9));
  const top = add(new THREE.DirectionalLight(0x6fbfe0, 0.9));
  top.position.set(-3, 10, 4);
  const flood = add(new THREE.PointLight(0xb8efff, 45, 24, 1.4));
  flood.position.set(0.5, 5.5, -6);
  updaters.push((_t, _dt, calm, dark) => {
    flood.intensity = 45 - calm * 22;
    hemi.intensity = 0.9 - dark * 0.25;
    top.intensity = 0.9 - dark * 0.2;
  });

  // ---------------------------------------------------------- sea floor
  const sandTex = canvasTexture(512, 512, (ctx, w) => {
    ctx.fillStyle = "#6d7a76";
    ctx.fillRect(0, 0, w, w);
    const r = rng(4);
    for (let i = 0; i < 14000; i++) {
      ctx.fillStyle = r() > 0.5 ? "rgba(220,230,210,0.14)" : "rgba(0,10,20,0.2)";
      ctx.beginPath();
      ctx.arc(r() * w, r() * w, r() * r() * 4, 0, 7);
      ctx.fill();
    }
  }, { repeat: [14, 10] });
  const floorGeo = new THREE.PlaneGeometry(100, 70, 200, 140);
  floorGeo.rotateX(-Math.PI / 2);
  floorGeo.translate(0, 0, -40);
  const fp = floorGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) fp.setY(i, groundY(fp.getX(i), fp.getZ(i)));
  floorGeo.computeVertexNormals();
  add(new THREE.Mesh(floorGeo, lambert(0xffffff, { map: sandTex })));

  // rocks
  const rockGeo = lumpy(1, 3, 0.35, 1.6, 3);
  const rocks = add(new THREE.InstancedMesh(rockGeo, lambert(0x35454a), 90));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < 90; i++) {
    const x = (R() - 0.5) * 50, z = -6.5 - R() * 30;
    const k = 0.12 + R() * R() * (Math.abs(x) > 4 ? 1.8 : 0.4);
    q.setFromEuler(e.set(R(), R() * 6, R()));
    rocks.setMatrixAt(i, m.compose(v.set(x, groundY(x, z) + k * 0.1, z), q, s.set(k * 1.3, k * 0.8, k)));
  }

  // tube worms swaying in the current
  const sway = (mat: THREE.Material, amount: number) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.vertexShader = "uniform float uTime;\n" + shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         float hk = max(position.y, 0.0);
         vec4 io = instanceMatrix * vec4(0.,0.,0.,1.);
         transformed.x += sin(uTime*0.9 + io.x*2.0 + io.z + position.y) * hk*hk * ${amount.toFixed(3)};
         transformed.z += cos(uTime*0.7 + io.x + position.y) * hk*hk * ${(amount * 0.6).toFixed(3)};`,
      );
    };
  };
  const stalk = new THREE.CylinderGeometry(0.045, 0.065, 1, 7, 6);
  stalk.translate(0, 0.5, 0);
  const plume = new THREE.SphereGeometry(0.11, 10, 8);
  plume.scale(1, 1.7, 1);
  plume.translate(0, 1.1, 0);
  const stalkMat = lambert(0xc8c2b0);
  const plumeMat = lambert(0xd8263a, { emissive: 0x52060f });
  sway(stalkMat, 0.14);
  sway(plumeMat, 0.14);
  const clusters = [[-3.8, -8.5], [4.6, -9.5], [-6.5, -12], [2.8, -14], [8, -11]];
  const stalks = add(new THREE.InstancedMesh(stalk, stalkMat, clusters.length * 18));
  const plumes = add(new THREE.InstancedMesh(plume, plumeMat, clusters.length * 18));
  let w = 0;
  for (const [cx, cz] of clusters) {
    for (let i = 0; i < 18; i++, w++) {
      const x = cx + (R() - 0.5) * 1.5, z = cz + (R() - 0.5) * 1.2;
      q.setFromEuler(e.set((R() - 0.5) * 0.35, R() * 6, (R() - 0.5) * 0.35));
      m.compose(v.set(x, groundY(x, z) - 0.05, z), q, s.set(1, 0.5 + R() * 1.3, 1));
      stalks.setMatrixAt(w, m);
      plumes.setMatrixAt(w, m);
    }
  }

  // glowing fan corals: recursive twigs with lit tips
  const coral = (x: number, z: number, height: number, color: number) => {
    const twigs: THREE.BufferGeometry[] = [];
    const tips: number[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, depth: number) => {
      const to = from.clone().addScaledVector(dir, len);
      const g = new THREE.CylinderGeometry(0.008 * depth, 0.011 * depth, len, 5);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
      g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
      twigs.push(g);
      if (depth <= 1) {
        tips.push(to.x, to.y, to.z);
        return;
      }
      for (const side of [-1, 1]) {
        const d = dir.clone().add(new THREE.Vector3(side * (0.35 + R() * 0.45), R() * 0.25, (R() - 0.5) * 0.3)).normalize();
        grow(to, d, len * (0.72 + R() * 0.15), depth - 1);
      }
    };
    grow(new THREE.Vector3(), up.clone(), height * 0.34, 5);
    const g = add(new THREE.Group());
    g.position.set(x, groundY(x, z), z);
    const mat = lambert(color, { emissive: color, emissiveIntensity: 0.25 });
    add(new THREE.Mesh(mergeGeometries(twigs)!, mat), g);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute("position", new THREE.Float32BufferAttribute(tips, 3));
    const pm = new THREE.PointsMaterial({ map: dot, color, size: 0.2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    add(new THREE.Points(tg, pm), g);
    updaters.push((t, _dt, calm, dark) => {
      g.rotation.z = Math.sin(t * 0.6 + x) * 0.04;
      const k = (0.35 + dark * 0.8 + 0.2 * Math.sin(t * 1.4 + z)) * (1 - calm * 0.75);
      mat.emissiveIntensity = k * 0.6;
      pm.opacity = Math.min(1, k);
    });
  };
  coral(-2.3, -6.8, 1.9, 0x23e0c0);
  coral(2.9, -7.4, 1.6, 0xb05cff);
  coral(-5.5, -8, 2.6, 0xff5c8a);
  coral(5.8, -7.2, 2.2, 0x2fb7ff);
  coral(0.6, -13, 1.8, 0x23e0c0);
  coral(-10, -16, 3.2, 0xb05cff);
  coral(11, -18, 3.4, 0x23e0c0);

  // hydrothermal chimneys and their smoke
  const smokeMat = new THREE.SpriteMaterial({ map: dot, color: 0x1a2a30, transparent: true, depthWrite: false, opacity: 0.5 });
  for (const [x, z, h] of [[-8, -18, 5], [-9.5, -20, 3.4], [9, -23, 6.5]]) {
    const pts = Array.from({ length: 10 }, (_, i) => new THREE.Vector2((1 - i / 12) * h * 0.17 + noise3(i * 1.7, h, 0) * 0.16, (i / 9) * h));
    const chim = add(new THREE.Mesh(new THREE.LatheGeometry(pts, 14), lambert(0x39302a, { side: THREE.DoubleSide })));
    chim.position.set(x, groundY(x, z) - 0.2, z);
    const vent = add(new THREE.PointLight(0xff6a20, 5, 6, 1.5));
    vent.position.set(x, chim.position.y + h + 0.3, z);
    const puffs = Array.from({ length: 14 }, (_, i) => {
      const sp = add(new THREE.Sprite(smokeMat.clone()));
      return { sp, i };
    });
    updaters.push((t) => {
      for (const { sp, i } of puffs) {
        const k = (t * 0.09 + i / 14) % 1;
        sp.position.set(x + Math.sin(k * 9 + i) * k * 0.8 + k * 1.2, chim.position.y + h + k * 5, z);
        sp.scale.setScalar(0.5 + k * 2.4);
        sp.material.opacity = 0.55 * (1 - k);
      }
    });
  }

  // a wreck, far off
  {
    const wreck = add(new THREE.Group());
    wreck.position.set(-13, groundY(-13, -30) - 0.3, -30);
    wreck.rotation.set(0, 0.5, 0.16);
    const hull = lambert(0x1d1a17);
    for (let i = 0; i < 9; i++) {
      const size = 1 - Math.abs(i - 4) / 7;
      for (const side of [-1, 1]) {
        const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(i * 1.1 - 4.4, 0, 0), new THREE.Vector3(i * 1.1 - 4.4, 0.4, side * 3.4 * size), new THREE.Vector3(i * 1.1 - 4.4, (2.2 + R() * 1.6) * size, side * 2.6 * size));
        add(new THREE.Mesh(new THREE.TubeGeometry(c, 12, 0.13, 5), hull), wreck);
      }
    }
    add(new THREE.Mesh(new THREE.BoxGeometry(11, 0.35, 0.5), hull), wreck);
    const mast = add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 8, 8), hull), wreck);
    mast.position.set(1, 3.4, 0);
    mast.rotation.z = -0.35;
    const yard = add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 4, 6), hull), wreck);
    yard.position.set(2, 6, 0);
    yard.rotation.set(Math.PI / 2, 0, 0.2);
  }

  // the rest of the hotel: lit windows of neighbouring rooms
  {
    const shell = lambert(0x2a3a3e);
    const lit = new THREE.MeshBasicMaterial({ color: 0xffc978 });
    const rooms: [number, number, number, number][] = [[12, 1.2, -27, 2.6], [19, 3.4, -33, 2.1], [6.5, 0, -38, 2.2], [-21, 2.5, -36, 2.4]];
    for (const [x, y, z, r] of rooms) {
      const g = add(new THREE.Group());
      g.position.set(x, y, z);
      add(new THREE.Mesh(new THREE.SphereGeometry(r, 28, 18), shell), g);
      const dir = new THREE.Vector3(-x * 0.4, 0, -z).normalize();
      for (const off of [-0.55, 0, 0.55]) {
        const d = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), off);
        const win = add(new THREE.Mesh(new THREE.CircleGeometry(r * 0.15, 20), lit), g);
        win.position.copy(d).multiplyScalar(r * 1.01);
        win.lookAt(g.position.clone().add(d.clone().multiplyScalar(r * 3)));
      }
      const leg = add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, y - FLOOR + 1, 8), shell), g);
      leg.position.y = -(y - FLOOR + 1) / 2;
    }
    for (const [a, b] of [[0, 1], [0, 2]]) {
      const curve = new THREE.LineCurve3(new THREE.Vector3(rooms[a][0], rooms[a][1], rooms[a][2]), new THREE.Vector3(rooms[b][0], rooms[b][1], rooms[b][2]));
      add(new THREE.Mesh(new THREE.TubeGeometry(curve, 2, 0.35, 10), shell));
    }
  }

  // ---------------------------------------------------------- marine snow
  {
    const N = 2600;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) pos.set([(R() - 0.5) * 30, R() * 14 - 3, -5.1 - R() * R() * 24], i * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const stir = { value: 0 };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: time, uStir: stir },
      vertexShader: `
        uniform float uTime, uStir; varying float vA;
        void main(){
          vec3 p = position;
          float id = fract(position.x*13.13 + position.z*7.7);
          p.y = mod(p.y + 3.0 - uTime*(0.08+id*0.12), 14.0) - 3.0;
          p.x += sin(uTime*0.3 + id*30.0)*0.3 + sin(uTime*2.0+id*60.0)*uStir*0.5;
          vec4 mv = modelViewMatrix*vec4(p,1.);
          vA = (0.15 + id*0.45) * exp(mv.z*0.06);
          gl_PointSize = (18.0 + id*30.0) / -mv.z;
          gl_Position = projectionMatrix*mv;
        }`,
      fragmentShader: `
        varying float vA;
        void main(){
          float d = length(gl_PointCoord-0.5);
          gl_FragColor = vec4(0.55,0.8,0.9, smoothstep(0.5,0.1,d)*vA);
        }`,
    });
    add(new THREE.Points(geo, mat));
    updaters.push((_t, _dt, calm) => (stir.value = calm));
  }

  // ---------------------------------------------------------- jellyfish
  const jellyMat = (color: number, strength: { value: number }) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(color) }, uK: strength },
      vertexShader: `
        varying vec3 vN, vV; varying float vU;
        void main(){
          vN = normalize(normalMatrix*normal);
          vec4 mv = modelViewMatrix*vec4(position,1.); vV = -mv.xyz; vU = position.y;
          gl_Position = projectionMatrix*mv;
        }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uK; varying vec3 vN, vV; varying float vU;
        void main(){
          float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
          float fog = exp(-length(vV)*0.045);
          gl_FragColor = vec4(uColor*(0.12 + f*1.1)*uK*fog, 1.0);
        }`,
    });
  const jellies: { g: THREE.Group; home: THREE.Vector3; phase: number }[] = [];
  const jellyDefs: [number, number, number, number, number][] = [
    [-2.6, 3.0, -8, 0.55, 0x59d8ff], [3.3, 1.6, -9.5, 0.4, 0xff6fd0], [1.4, 4.2, -12, 0.75, 0x8a7dff],
    [-5.5, 1.4, -11, 0.35, 0x54ffc8], [6.5, 4.5, -15, 0.9, 0xff8a5c], [-7, 5.2, -17, 0.7, 0x59d8ff], [0, 6.5, -20, 1.1, 0xff6fd0],
  ];
  for (const [x, y, z, size, color] of jellyDefs) {
    const g = add(new THREE.Group());
    g.position.set(x, y, z);
    const k = { value: 1 };
    const bell = add(new THREE.Mesh(new THREE.SphereGeometry(size, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.55), jellyMat(color, k)), g);
    const core = add(new THREE.Mesh(new THREE.SphereGeometry(size * 0.3, 16, 10), jellyMat(color, k)), g);
    core.position.y = size * 0.35;
    const lines: number[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = size * (i % 2 ? 0.9 : 0.4);
      for (let j = 0; j < 14; j++)
        for (const step of [j, j + 1]) lines.push(Math.cos(a) * r * (1 - step / 30), (-step / 14) * size * (i % 2 ? 2.2 : 3.2), Math.sin(a) * r * (1 - step / 30));
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
    const lm = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
    lm.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.vertexShader = "uniform float uTime;\n" + shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         transformed.x += sin(uTime*1.6 + position.y*3.0 + position.z*4.0) * position.y * 0.09;
         transformed.z += cos(uTime*1.3 + position.y*2.5 + position.x*4.0) * position.y * 0.09;`,
      );
    };
    add(new THREE.LineSegments(lg, lm), g);
    const phase = R() * 6;
    jellies.push({ g, home: g.position.clone(), phase });
    updaters.push((t, _dt, calm, dark) => {
      const beat = Math.sin(t * 1.7 + phase);
      bell.scale.set(1 - beat * 0.13, 1 + beat * 0.15, 1 - beat * 0.13);
      k.value = 0.55 + dark * 0.7;
      lm.opacity = 0.22 + dark * 0.3;
    });
  }
  updaters.push((t, _dt, calm) => {
    for (const { g, home, phase } of jellies) {
      const flee = calm * calm;
      g.position.set(
        home.x + Math.sin(t * 0.11 + phase) * 1.2 + Math.sign(home.x || 1) * flee * 7,
        home.y + Math.sin(t * 0.23 + phase) * 0.6 + Math.sin(t * 1.7 + phase - 1) * 0.08 + flee * 6,
        home.z - flee * 5,
      );
      g.rotation.z = Math.sin(t * 0.2 + phase) * 0.18;
    }
  });

  // ---------------------------------------------------------- a school of silver fish
  {
    const body = new THREE.SphereGeometry(0.5, 10, 8);
    body.scale(0.42, 0.13, 0.07);
    const tail = new THREE.ConeGeometry(0.06, 0.12, 4);
    tail.rotateZ(-Math.PI / 2);
    tail.scale(1, 1, 0.18);
    tail.translate(-0.24, 0, 0);
    const geo = mergeGeometries([body, tail])!;
    const mat = new THREE.MeshPhongMaterial({ color: 0x9fc4d4, specular: 0xffffff, shininess: 80, emissive: 0x0a2a3a });
    const N = 130;
    const fish = add(new THREE.InstancedMesh(geo, mat, N));
    fish.frustumCulled = false;
    const seeds = Array.from({ length: N }, () => [R(), R(), R(), R()]);
    const dir = new THREE.Vector3(), prev = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), one = new THREE.Vector3(1, 1, 1);
    const at = (out: THREE.Vector3, [a, b, c, d]: number[], t: number, calm: number) => {
      const angle = t * 0.22 + a * 1.5;
      const spread = 1 + calm * 5;
      return out.set(
        Math.cos(angle) * (6 + (b - 0.5) * 2.2 * spread) + Math.sin(t * 0.9 + d * 9) * 0.2,
        2.4 + Math.sin(angle * 2.3) * 1.1 + (c - 0.5) * 1.6 * spread + calm * calm * 7 * (c - 0.3),
        -13 + Math.sin(angle) * 4.5 + (d - 0.5) * 1.8 * spread,
      );
    };
    updaters.push((t, _dt, calm) => {
      one.setScalar(Math.max(0.001, 1 - THREE.MathUtils.smoothstep(calm, 0.45, 1)));
      seeds.forEach((seed, i) => {
        at(v, seed, t, calm);
        at(prev, seed, t - 0.05, calm);
        dir.subVectors(v, prev).normalize();
        q.setFromUnitVectors(X, dir);
        fish.setMatrixAt(i, m.compose(v, q, one));
      });
      fish.instanceMatrix.needsUpdate = true;
    });
  }

  // ---------------------------------------------------------- an anglerfish with its lantern
  {
    const g = add(new THREE.Group());
    const skin = lambert(0x2b2430);
    const body = lumpy(0.55, 3, 0.13, 3, 9);
    body.scale(1.35, 1, 0.85);
    add(new THREE.Mesh(body, skin), g);
    const jaw = add(new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), skin), g);
    jaw.position.set(0.36, -0.14, 0);
    jaw.rotation.z = -0.25;
    const tooth = new THREE.ConeGeometry(0.022, 0.16, 5);
    const ivory = lambert(0xe8f0d8, { emissive: 0x303828 });
    for (let i = 0; i < 11; i++) {
      const a = -1.3 + (i / 10) * 2.6;
      for (const up of [1, -1]) {
        const tm = add(new THREE.Mesh(tooth, ivory), g);
        tm.position.set(0.36 + Math.cos(a) * 0.4, -0.14 + up * 0.05 - (up < 0 ? Math.cos(a) * 0.1 : -0.02), Math.sin(a) * 0.38);
        tm.rotation.x = up > 0 ? Math.PI : 0;
        tm.scale.y = 0.6 + R() * 0.8;
      }
    }
    for (const sz of [-1, 1]) {
      const eye = add(new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), new THREE.MeshBasicMaterial({ color: 0xbfffd0 })), g);
      eye.position.set(0.45, 0.2, sz * 0.36);
      const fin = add(new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 8), skin), g);
      fin.scale.z = 0.15;
      fin.position.set(-0.2, -0.1, sz * 0.5);
      fin.rotation.set(sz * 0.8, 0, 1.6);
    }
    const tailFin = add(new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.6, 8), skin), g);
    tailFin.scale.z = 0.1;
    tailFin.position.x = -0.95;
    tailFin.rotation.z = -Math.PI / 2;
    const stalkCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0.2, 0.5, 0), new THREE.Vector3(0.5, 1.05, 0), new THREE.Vector3(0.95, 0.9, 0), new THREE.Vector3(1.05, 0.6, 0)]);
    add(new THREE.Mesh(new THREE.TubeGeometry(stalkCurve, 24, 0.018, 5), skin), g);
    const lureMat = new THREE.SpriteMaterial({ map: dot, color: 0xbdfbff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const lure = add(new THREE.Sprite(lureMat), g);
    lure.position.set(1.05, 0.55, 0);
    const glow = add(new THREE.PointLight(0x9ff6ff, 3, 4, 1.5), g);
    glow.position.copy(lure.position);
    updaters.push((t, _dt, calm, dark) => {
      const k = (t * 0.018 + 0.3) % 1;
      g.position.set(-16 + k * 32, 0.6 + Math.sin(t * 0.5) * 0.4 - calm * 4, -9.5 - calm * 5);
      g.rotation.z = Math.sin(t * 0.9) * 0.05;
      jaw.rotation.z = -0.25 - Math.max(0, Math.sin(t * 0.4)) * 0.2;
      const pulse = (0.8 + 0.2 * Math.sin(t * 5)) * (1 - calm);
      lure.scale.setScalar((0.5 + dark * 0.4) * pulse);
      glow.intensity = 3 * pulse;
    });
  }

  return {
    scene,
    update: (t, dt, calm, dark) => {
      time.value = t;
      updaters.forEach((u) => u(t, dt, calm, dark));
    },
  };
}
