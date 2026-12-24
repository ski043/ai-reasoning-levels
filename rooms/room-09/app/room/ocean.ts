import * as THREE from "three";
import { canvasTexture, glowTexture, rng } from "./util";
import { WINDOW } from "./interior";

const FLOOR = -1.3;

function noise(x: number, z: number) {
  return Math.sin(x * 0.31 + Math.sin(z * 0.23) * 2) * 0.55 + Math.sin(z * 0.47 + x * 0.13) * 0.4 + Math.sin(x * 1.3 + z * 1.1) * 0.08;
}

/** Bake simple lighting into vertex colours so the sea needs no real lights. */
function shade(geo: THREE.BufferGeometry, lo: THREE.Color, hi: THREE.Color) {
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const colors = new Float32Array(n.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < n.count; i++) {
    const k = Math.pow(Math.max(0, n.getY(i) * 0.75 + n.getZ(i) * 0.35 + 0.1), 1.4);
    c.copy(lo).lerp(hi, Math.min(1, k));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function buildOcean() {
  const group = new THREE.Group();
  const r = rng(42);
  const time = { value: 0 };
  const glow = { value: 1 };
  const dimmed: { mat: THREE.MeshBasicMaterial | THREE.PointsMaterial | THREE.SpriteMaterial | THREE.LineBasicMaterial; base: THREE.Color; min: number }[] = [];
  function dim<T extends THREE.MeshBasicMaterial | THREE.PointsMaterial | THREE.SpriteMaterial | THREE.LineBasicMaterial>(mat: T, min = 0.25) {
    dimmed.push({ mat, base: mat.color.clone(), min });
    return mat;
  }
  const glowTex = glowTexture();
  const lampColor = [0x3dfbe0, 0x5aa8ff, 0xc77dff, 0xff7ab8, 0x8dff9a, 0xffc46b];
  const pick = () => lampColor[Math.floor(r() * lampColor.length)];
  const x0 = () => (r() - 0.5) * 36;
  const z0 = (near = 6, far = 34) => -(near + r() * (far - near));
  const height = (x: number, z: number) => FLOOR + noise(x, z) - Math.max(0, z + 9) * 0.05;

  // seabed
  const bed = new THREE.PlaneGeometry(120, 70, 160, 100);
  bed.rotateX(-Math.PI / 2);
  bed.translate(0, 0, -40);
  const p = bed.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  group.add(new THREE.Mesh(shade(bed, new THREE.Color(0x020911), new THREE.Color(0x14414d)), dim(new THREE.MeshBasicMaterial({ vertexColors: true }), 0.35)));

  // rocks
  const rockGeo = new THREE.IcosahedronGeometry(1, 2);
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(rp, i);
    v.multiplyScalar(1 + Math.sin(v.x * 7 + v.y * 5) * 0.14 + Math.sin(v.z * 9 - v.x * 4) * 0.12);
    rp.setXYZ(i, v.x, v.y, v.z);
  }
  const rocks = new THREE.InstancedMesh(shade(rockGeo, new THREE.Color(0x02080f), new THREE.Color(0x1d4956)), dim(new THREE.MeshBasicMaterial({ vertexColors: true }), 0.35), 70);
  const o = new THREE.Object3D();
  for (let i = 0; i < 70; i++) {
    const x = x0() * 1.4;
    const z = z0(6, 40);
    const s = 0.25 + Math.pow(r(), 3) * 2.2;
    o.position.set(x, height(x, z), z);
    o.scale.set(s, s * (0.5 + r()), s);
    o.rotation.set(r(), r() * 6, r());
    o.updateMatrix();
    rocks.setMatrixAt(i, o.matrix);
  }
  group.add(rocks);

  // swaying things
  function sway(mat: THREE.Material, amount: number) {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = time;
      s.vertexShader = "uniform float uTime;\n" + s.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z;
        float h = position.y;
        transformed.x += sin(uTime * 0.8 + ph + h * 2.6) * h * h * ${amount.toFixed(3)};
        transformed.z += cos(uTime * 0.6 + ph + h * 1.9) * h * h * ${(amount * 0.6).toFixed(3)};`,
      );
    };
    return mat;
  }

  // kelp ribbons
  {
    const g = new THREE.PlaneGeometry(0.16, 1, 1, 16);
    g.translate(0, 0.5, 0);
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < g.attributes.position.count; i++) {
      const c = new THREE.Color(0x041a18).lerp(new THREE.Color(0x1f8f6a), g.attributes.position.getY(i));
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const kelp = new THREE.InstancedMesh(g, sway(dim(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.3), 0.55), 190);
    for (let i = 0; i < 190; i++) {
      const cluster = i % 10;
      const cx = [-7, -10, 6.5, 9, -4.5, 12, -15, 3.8, -12, 15][cluster] + (r() - 0.5) * 2.2;
      const cz = [-10, -17, -11, -19, -23, -13, -24, -28, -8, -28][cluster] + (r() - 0.5) * 2.2;
      o.position.set(cx, height(cx, cz), cz);
      o.rotation.set(0, r() * 3.1, 0);
      o.scale.set(0.6 + r(), 1 + r() * 3.6, 1);
      o.updateMatrix();
      kelp.setMatrixAt(i, o.matrix);
    }
    kelp.frustumCulled = false;
    group.add(kelp);
  }

  // glowing anemones
  {
    const g = new THREE.CylinderGeometry(0.008, 0.03, 1, 5, 8);
    g.translate(0, 0.5, 0);
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < g.attributes.position.count; i++) {
      const h = g.attributes.position.getY(i);
      const k = 0.06 + Math.pow(h, 4) * 1.6;
      col.set([k, k, k], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const N = 26;
    const arms = new THREE.InstancedMesh(g, sway(dim(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), 0.12), 0.3), N * 36);
    let k = 0;
    for (let i = 0; i < N; i++) {
      const x = i < 9 ? (r() - 0.5) * 9 : x0();
      const z = i < 9 ? z0(6, 12) : z0(10, 30);
      const c = new THREE.Color(pick());
      const size = 0.35 + r() * 0.6;
      for (let a = 0; a < 36; a++) {
        const ang = r() * Math.PI * 2;
        o.position.set(x + Math.cos(ang) * 0.12 * size, height(x, z), z + Math.sin(ang) * 0.12 * size);
        o.rotation.set(Math.sin(ang) * r() * 0.9, 0, -Math.cos(ang) * r() * 0.9);
        o.scale.set(1, size * (0.5 + r() * 0.6), 1);
        o.updateMatrix();
        arms.setMatrixAt(k, o.matrix);
        arms.setColorAt(k++, c);
      }
      const s = new THREE.Sprite(dim(new THREE.SpriteMaterial({ map: glowTex, color: c.clone().multiplyScalar(0.35), blending: THREE.AdditiveBlending, depthWrite: false }), 0.05));
      s.position.set(x, height(x, z) + size * 0.5, z);
      s.scale.setScalar(size * 2.6);
      group.add(s);
    }
    arms.frustumCulled = false;
    group.add(arms);
  }

  // tube corals with lit mouths
  {
    const body = shade(new THREE.CylinderGeometry(0.13, 0.08, 1, 12, 1, true), new THREE.Color(0x0a1420), new THREE.Color(0x4a3a6a));
    body.translate(0, 0.5, 0);
    const rim = new THREE.TorusGeometry(0.13, 0.025, 6, 20);
    rim.rotateX(Math.PI / 2);
    const tubes = new THREE.InstancedMesh(body, dim(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.4), 90);
    const rims = new THREE.InstancedMesh(rim, dim(new THREE.MeshBasicMaterial({ toneMapped: false }), 0.1), 90);
    let cx = 0, cz = 0, c = new THREE.Color();
    for (let i = 0; i < 90; i++) {
      if (i % 9 === 0) {
        cx = [-3.5, 4, -9, 8, -1.5, 13, -14, 2, 7, -6][i / 9];
        cz = [-8, -9.5, -14, -15, -17, -22, -20, -26, -7.5, -30][i / 9];
        c = new THREE.Color(pick());
      }
      const x = cx + (r() - 0.5) * 1.3;
      const z = cz + (r() - 0.5) * 1.3;
      const h = 0.3 + r() * 1.3;
      const s = 0.5 + r() * 0.9;
      o.rotation.set((r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3);
      o.position.set(x, height(x, z) - 0.05, z);
      o.scale.set(s, h, s);
      o.updateMatrix();
      tubes.setMatrixAt(i, o.matrix);
      o.position.add(new THREE.Vector3(0, h, 0).applyEuler(o.rotation));
      o.scale.set(s, s, s);
      o.updateMatrix();
      rims.setMatrixAt(i, o.matrix);
      rims.setColorAt(i, c);
    }
    group.add(tubes, rims);
  }

  // the neighbouring rooms, far away on the trench wall
  {
    const tower = new THREE.Group();
    tower.position.set(-17, -1, -38);
    group.add(tower);
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4, 16, 10), new THREE.MeshBasicMaterial({ color: 0x03101a }));
    hull.position.y = 6;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(2.6, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hull.material);
    cap.position.y = 14;
    tower.add(hull, cap);
    const win = dim(new THREE.MeshBasicMaterial({ color: 0xffc977, toneMapped: false, fog: false }), 0.6);
    const faint = dim(new THREE.MeshBasicMaterial({ color: 0x3a6f74, fog: false }), 0.6);
    for (let floor = 0; floor < 6; floor++) {
      for (let k = -2; k <= 2; k++) {
        const a = k * 0.45 + 0.35;
        const y = 2 + floor * 2;
        const rad = 4 - ((y + 2) / 16) * 1.4 + 0.02;
        const m = new THREE.Mesh(new THREE.CircleGeometry(0.22, 14), r() < 0.55 ? win : faint);
        m.position.set(Math.sin(a) * rad, y, Math.cos(a) * rad);
        m.lookAt(Math.sin(a) * 20 + tower.position.x * 0, y, Math.cos(a) * 20);
        m.position.add(tower.position);
        m.lookAt(m.position.x + Math.sin(a), m.position.y, m.position.z + Math.cos(a));
        m.position.sub(tower.position);
        tower.add(m);
      }
    }
  }

  // ribs of an old wreck
  {
    const mat = dim(new THREE.MeshBasicMaterial({ color: 0x0b2029 }), 0.4);
    for (let i = 0; i < 8; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(2.6 - Math.abs(i - 3.5) * 0.25, 0.13, 6, 24, Math.PI * (0.75 + r() * 0.3)), mat);
      rib.position.set(9 + i * 0.95, FLOOR, -25 - i * 0.5);
      rib.rotation.set(0, Math.PI / 2 - 0.5, 0.1 * r());
      group.add(rib);
    }
  }

  // marine snow
  function points(n: number, spread: () => [number, number, number], size: number, color: number, fall: number) {
    const g = new THREE.BufferGeometry();
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set(spread(), i * 3);
    g.setAttribute("position", new THREE.BufferAttribute(a, 3));
    const m = dim(new THREE.PointsMaterial({ map: glowTex, color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), 0.2);
    m.onBeforeCompile = (s) => {
      s.uniforms.uTime = time;
      s.vertexShader = "uniform float uTime;\n" + s.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed.y = mod(position.y - uTime * ${fall.toFixed(3)} + 2.0, 12.0) - 2.0;
        transformed.x += sin(uTime * 0.3 + position.z * 3.0 + position.y) * 0.25;`,
      );
    };
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    group.add(pts);
  }
  points(2200, () => [(r() - 0.5) * 34, r() * 12, z0(5.2, 30)], 0.055, 0x9fd8e8, 0.12);
  points(350, () => [(r() - 0.5) * 30, r() * 12, z0(6, 28)], 0.13, 0x52ffd8, 0.04);

  // jellyfish
  const jellies: { g: THREE.Group; bell: THREE.Mesh; base: THREE.Vector3; phase: number; speed: number }[] = [];
  {
    const bellGeo = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.55);
    for (let i = 0; i < 17; i++) {
      const color = new THREE.Color(pick());
      const g = new THREE.Group();
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uColor: { value: color }, uGlow: glow },
        vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
          void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform vec3 uColor; uniform float uGlow; varying vec3 vN; varying vec3 vV; varying vec3 vP;
          void main(){
            float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
            float veins = pow(abs(sin(atan(vP.z, vP.x) * 8.0)), 24.0) * (1.0 - vP.y);
            float edge = smoothstep(0.12, -0.14, vP.y);
            float fog = exp(-length(vV) * 0.035);
            gl_FragColor = vec4(uColor * (rim * 0.9 + veins * 0.5 + edge * 0.9 + 0.07) * uGlow * fog, 1.0);
          }`,
      });
      const bell = new THREE.Mesh(bellGeo, mat);
      g.add(bell);
      const heart = new THREE.Sprite(dim(new THREE.SpriteMaterial({ map: glowTex, color: color.clone().multiplyScalar(0.7), blending: THREE.AdditiveBlending, depthWrite: false }), 0.1));
      heart.scale.setScalar(1.3);
      heart.position.y = 0.35;
      g.add(heart);
      const pts: number[] = [];
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        const rad = k % 2 ? 0.95 : 0.4;
        const len = 2 + r() * 2.5;
        for (let s = 0; s < 18; s++) {
          for (const q of [s, s + 1]) pts.push(Math.cos(a) * rad * (1 - q / 40), -0.1 - (q / 18) * len, Math.sin(a) * rad * (1 - q / 40));
        }
      }
      const tg = new THREE.BufferGeometry();
      tg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      const tm = dim(new THREE.LineBasicMaterial({ color: color.clone().multiplyScalar(0.55), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 0.15);
      tm.onBeforeCompile = (s) => {
        s.uniforms.uTime = time;
        s.vertexShader = "uniform float uTime;\n" + s.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float d = -position.y;
          transformed.x += sin(uTime * 1.6 - d * 2.2 + position.z * 4.0 + ${i}.0) * 0.12 * d;
          transformed.z += cos(uTime * 1.3 - d * 1.8 + position.x * 4.0) * 0.1 * d;`,
        );
      };
      tm.customProgramCacheKey = () => `jelly${i}`;
      const tent = new THREE.LineSegments(tg, tm);
      tent.frustumCulled = false;
      g.add(tent);
      const near = i < 4;
      const base = near
        ? new THREE.Vector3([-2.4, 2.6, -4.5, 1][i], [2.4, 3.6, 0.8, 4.6][i], -[8.5, 10, 12, 13][i])
        : new THREE.Vector3((r() - 0.5) * 30, r() * 9, z0(14, 32));
      g.scale.setScalar(near ? 0.35 + r() * 0.3 : 0.3 + r() * 0.8);
      group.add(g);
      jellies.push({ g, bell, base, phase: r() * 10, speed: 0.6 + r() * 0.6 });
    }
  }

  // a school of lantern fish
  const FISH = 240;
  const fishGeo = new THREE.SphereGeometry(0.1, 10, 6);
  fishGeo.scale(0.35, 0.55, 1.4);
  const tail = new THREE.ConeGeometry(0.07, 0.11, 4);
  tail.scale(0.2, 1, 1);
  tail.rotateX(Math.PI / 2);
  tail.translate(0, 0, -0.18);
  const fishMat = dim(new THREE.MeshBasicMaterial({ color: 0xffffff }), 0.3);
  const fish = new THREE.InstancedMesh(fishGeo, fishMat, FISH);
  const tails = new THREE.InstancedMesh(tail, fishMat, FISH);
  fish.frustumCulled = tails.frustumCulled = false;
  const school = Array.from({ length: FISH }, (_, i) => {
    const c = new THREE.Color(i % 11 === 0 ? 0xffd27a : 0x2f8fa8).multiplyScalar(i % 11 === 0 ? 2 : 0.5 + r() * 0.7);
    fish.setColorAt(i, c);
    tails.setColorAt(i, c);
    return { a: r() * 0.9 + (i % 2) * 3.4, r: (r() - 0.5) * 3, y: (r() - 0.5) * 2, s: 0.7 + r() * 0.7, w: r() * 6 };
  });
  group.add(fish, tails);
  let scare = 0;

  // manta ray that glides overhead
  const manta = new THREE.Group();
  {
    const s = new THREE.Shape();
    s.moveTo(0, 1.3);
    s.quadraticCurveTo(0.9, 0.9, 3, -0.2);
    s.quadraticCurveTo(1.2, -0.3, 0.2, -0.9);
    s.lineTo(0, -2.6);
    s.lineTo(-0.2, -0.9);
    s.quadraticCurveTo(-1.2, -0.3, -3, -0.2);
    s.quadraticCurveTo(-0.9, 0.9, 0, 1.3);
    const g = new THREE.ShapeGeometry(s, 16);
    g.rotateX(Math.PI / 2);
    const flap = (mat: THREE.Material) => {
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = time;
        sh.vertexShader = "uniform float uTime;\n" + sh.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\ntransformed.y += sin(uTime * 1.4 - abs(position.x) * 0.9) * abs(position.x) * abs(position.x) * 0.11;",
        );
      };
      return mat;
    };
    manta.add(new THREE.Mesh(g, flap(new THREE.MeshBasicMaterial({ color: 0x0a2236, side: THREE.DoubleSide }))));
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(s.getSpacedPoints(120).map((v) => new THREE.Vector3(v.x, 0, v.y))), flap(dim(new THREE.LineBasicMaterial({ color: 0x5ad8ff }), 0.15)) as THREE.LineBasicMaterial);
    manta.add(edge);
    group.add(manta);
  }

  // anglerfish lure that comes to look
  const angler = new THREE.Group();
  {
    const skin = new THREE.MeshBasicMaterial({ color: 0x071018 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.7, 24, 16), skin);
    body.scale.set(1.3, 1, 0.8);
    const tooth = new THREE.ConeGeometry(0.035, 0.25, 5);
    const ivory = dim(new THREE.MeshBasicMaterial({ color: 0x7fa8a0 }), 0.3);
    for (let i = 0; i < 9; i++) {
      for (const up of [1, -1]) {
        const t = new THREE.Mesh(tooth, ivory);
        t.position.set(0.55 + Math.sin(i * 0.4) * 0.35, -0.2 + up * -0.12, (i - 4) * 0.09);
        t.rotation.z = up > 0 ? Math.PI : 0;
        angler.add(t);
      }
    }
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), new THREE.MeshBasicMaterial({ color: 0xc8ff9a }));
    eye.position.set(0.7, 0.2, 0.45);
    const stalk = new THREE.Line(new THREE.BufferGeometry().setFromPoints(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0.3, 0.65, 0), new THREE.Vector3(1.1, 1.5, 0), new THREE.Vector3(1.4, 0.55, 0)).getPoints(20)), dim(new THREE.LineBasicMaterial({ color: 0x2a5a60 }), 0.5));
    const lure = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xaaffee, blending: THREE.AdditiveBlending, depthWrite: false }));
    lure.position.set(1.4, 0.5, 0);
    lure.scale.setScalar(0.7);
    angler.add(body, eye, stalk, lure);
    group.add(angler);
  }

  // bursts of plankton when the glass is tapped
  const BURST = 900;
  const burstGeo = new THREE.BufferGeometry();
  const bpos = new Float32Array(BURST * 3);
  const bvel = new Float32Array(BURST * 3);
  burstGeo.setAttribute("position", new THREE.BufferAttribute(bpos, 3));
  const burstMat = new THREE.PointsMaterial({ map: glowTex, color: 0x66ffe0, size: 0.11, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false });
  const burst = new THREE.Points(burstGeo, burstMat);
  burst.frustumCulled = false;
  group.add(burst);
  let burstAge = 99;
  function tap(at: THREE.Vector3) {
    burstAge = 0;
    scare = 1;
    for (let i = 0; i < BURST; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (0.2 + Math.random()) * 2.2;
      bpos.set([at.x, at.y, -5], i * 3);
      bvel.set([Math.cos(a) * s, Math.sin(a) * s, -Math.random() * 1.5], i * 3);
    }
  }

  // the glass itself: faint reflections when the lamps are lit
  const reflect = { value: 1 };
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(WINDOW.r, 72),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uOn: reflect, uMap: { value: canvasTexture(512, 512, (g) => {
        const lamp = (x: number, y: number, rad: number, a: number) => {
          const q = g.createRadialGradient(x, y, 0, x, y, rad);
          q.addColorStop(0, `rgba(255,190,120,${a})`);
          q.addColorStop(1, "rgba(255,190,120,0)");
          g.fillStyle = q;
          g.fillRect(0, 0, 512, 512);
        };
        g.fillStyle = "#000";
        g.fillRect(0, 0, 512, 512);
        lamp(250, 80, 90, 0.5);
        lamp(445, 330, 45, 0.45);
        lamp(70, 310, 35, 0.3);
      }) } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `uniform float uOn; uniform sampler2D uMap; varying vec2 vUv;
        void main(){
          vec2 c = vUv - 0.5;
          float rim = smoothstep(0.36, 0.5, length(c)) * 0.05;
          float streak = smoothstep(0.05, 0.0, abs(c.x + c.y * 0.6 + 0.22)) * 0.035 + smoothstep(0.015, 0.0, abs(c.x + c.y * 0.6 + 0.3)) * 0.04;
          vec3 col = texture2D(uMap, vUv).rgb * uOn * 0.35 + vec3(0.5,0.8,0.9) * (rim + streak * (0.4 + uOn * 0.6));
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  glass.position.set(0, WINDOW.y, -4.5);

  const tmp = new THREE.Object3D();
  const look = new THREE.Vector3();
  function fishAt(f: (typeof school)[number], t: number, out: THREE.Vector3) {
    const a = f.a + t * 0.17;
    const R = 6 + f.r;
    return out.set(Math.cos(a) * R * 1.3 - 1, 2.1 + f.y + Math.sin(a * 2 + f.w * 0.2) * 1.2, -14 + Math.sin(a) * R * 0.75);
  }

  function update(t: number, dt: number, glowLevel: number, lampLevel: number, hush: number) {
    time.value = t;
    glow.value = glowLevel;
    reflect.value = lampLevel;
    for (const d of dimmed) d.mat.color.copy(d.base).multiplyScalar(d.min + (1 - d.min) * glowLevel);
    for (const j of jellies) {
      const beat = Math.sin(t * j.speed * 2 + j.phase);
      j.bell.scale.set(1 - beat * 0.12, 0.8 + beat * 0.18, 1 - beat * 0.12);
      j.g.position.set(j.base.x + Math.sin(t * 0.07 * j.speed + j.phase) * 2, j.base.y + Math.sin(t * 0.21 * j.speed + j.phase) * 0.9 + beat * 0.08, j.base.z + Math.cos(t * 0.05 + j.phase));
      j.g.rotation.z = Math.sin(t * 0.2 + j.phase) * 0.18;
    }
    scare = Math.max(0, scare - dt * 0.35);
    const flee = 1 + Math.sin(Math.min(1, scare) * Math.PI) * 0.9;
    for (let i = 0; i < FISH; i++) {
      const f = school[i];
      fishAt(f, t, tmp.position);
      fishAt(f, t + 0.3, look);
      tmp.position.x *= flee;
      // when the porter comes, the school leaves the stage
      tmp.position.x += (i % 2 ? 1 : -1) * hush * 24;
      look.x += (i % 2 ? 1 : -1) * hush * 24;
      look.x *= flee;
      tmp.position.y += (flee - 1) * f.y * 2;
      look.y += (flee - 1) * f.y * 2;
      tmp.lookAt(look);
      tmp.rotateY(Math.sin(t * 9 * f.s + f.w) * 0.22);
      tmp.scale.setScalar(f.s);
      tmp.updateMatrix();
      fish.setMatrixAt(i, tmp.matrix);
      tails.setMatrixAt(i, tmp.matrix);
    }
    fish.instanceMatrix.needsUpdate = tails.instanceMatrix.needsUpdate = true;
    const mt = ((t + 20) % 55) / 55;
    manta.position.set(28 - mt * 56, 5.2 + Math.sin(mt * 9) * 0.8, -15);
    manta.rotation.set(-0.5, Math.PI / 2, 0);
    const at = (t + 30) % 75;
    const k = THREE.MathUtils.smoothstep(at, 0, 14) - THREE.MathUtils.smoothstep(at, 24, 36);
    angler.position.set(-11 + k * 8.2, 0.7 + Math.sin(t * 0.8) * 0.15, -9);
    angler.visible = k > 0.001;
    burstAge += dt;
    burstMat.opacity = Math.max(0, 1 - burstAge / 3.5);
    if (burstAge < 3.5) {
      for (let i = 0; i < BURST * 3; i++) {
        bpos[i] += bvel[i] * dt;
        bvel[i] *= 1 - dt * 1.2;
      }
      burstGeo.attributes.position.needsUpdate = true;
    }
    burst.visible = burstAge < 3.5;
  }

  return { group, glass, update, tap, frighten: () => (scare = 1) };
}
