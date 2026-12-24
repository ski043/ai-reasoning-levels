import * as THREE from "three";
import { canvasTexture, noise3, rng, softDot } from "./textures";

/** Length of the whole visit, in seconds. */
export const VISIT_SECONDS = 34;

const L = 34;
const TE = 0.245; // where along the body the eye sits (0 nose, 1 tail)
const THE = Math.PI * 0.53; // and how far round from the top
const EYE_R = 1.15;
const PI = Math.PI;
const smooth = THREE.MathUtils.smoothstep;

const spline = (pts: [number, number][]) => {
  const c = new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const samples = c.getPoints(400);
  return (t: number) => {
    let lo = 0, hi = samples.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].x > t) hi = mid;
      else lo = mid;
    }
    const a = samples[lo], b = samples[hi];
    return a.y + ((b.y - a.y) * (t - a.x)) / (b.x - a.x || 1);
  };
};

const radius = spline([[0, 0.12], [0.025, 1.25], [0.07, 2.25], [0.14, 3.2], [0.24, 3.85], [0.36, 4.05], [0.5, 3.45], [0.65, 2.35], [0.8, 1.25], [0.92, 0.62], [1, 0.4]]);
const widthK = spline([[0, 1.7], [0.15, 1.15], [0.3, 1], [0.55, 0.88], [0.8, 0.62], [1, 0.42]]);
const topK = spline([[0, 0.55], [0.15, 0.78], [0.32, 0.98], [1, 1]]);
const bottomK = spline([[0, 0.85], [0.15, 1.12], [0.32, 1.06], [0.6, 0.95], [1, 1]]);
const mouthAngle = spline([[0, 0.53 * PI], [0.08, 0.6 * PI], [0.18, 0.67 * PI], [0.29, 0.7 * PI], [0.34, 0.69 * PI]]);

function surface(t: number, th: number, out = new THREE.Vector3(), socket = true) {
  const H = radius(t);
  const c = Math.cos(th), s = Math.sin(th);
  let k = 1;
  // mouth line, on both cheeks
  if (t < 0.31) {
    const side = th > PI ? 2 * PI - th : th;
    const d = (side - mouthAngle(t)) / (0.018 * PI);
    k -= 0.055 * Math.exp(-d * d) * Math.min(1, (0.31 - t) * 25);
  }
  out.set((TE - t) * L, c * H * (c > 0 ? topK(t) : bottomK(t)) * k, s * H * widthK(t) * k);
  // the eye socket, on the side that faces the window
  const d = Math.hypot(((t - TE) * L) / 1.3, (th - THE) * radius(TE));
  if (socket && d < 3.4) {
    const dent = 1.05 * THREE.MathUtils.smoothstep(2.2 - d, 0, 1.5);
    const ridge = 0.22 * Math.exp(-(((d - 2.3) / 0.35) ** 2)) + 0.1 * Math.exp(-(((d - 3) / 0.22) ** 2));
    out.z += ridge - dent;
  }
  return out;
}

function skinTextures() {
  const W = 2048, H = 1024;
  const R = rng(55);
  const X = (t: number) => t * W;
  const Y = (th: number) => (th / (2 * PI)) * H;
  const eye: [number, number] = [X(TE), Y(THE)];

  const color = canvasTexture(W, H, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    for (const [at, c] of [[0, "#223340"], [0.22, "#2e4554"], [0.31, "#47606c"], [0.37, "#8fa0a3"], [0.5, "#b9c2bd"], [0.63, "#8fa0a3"], [0.69, "#47606c"], [0.78, "#2e4554"], [1, "#223340"]] as const) g.addColorStop(at, c);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 5000; i++) {
      const x = R() * W, y = R() * H, r = 2 + R() * R() * 26;
      ctx.fillStyle = R() > 0.55 ? "rgba(190,215,220,0.09)" : "rgba(5,15,25,0.14)";
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.5, r, R() * 3, 0, 7);
      ctx.fill();
    }
    // old scars
    ctx.lineCap = "round";
    for (let i = 0; i < 90; i++) {
      const x = R() * W, y = R() * H;
      ctx.strokeStyle = `rgba(215,228,225,${0.12 + R() * 0.3})`;
      ctx.lineWidth = 0.6 + R() * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + R() * 60, y + (R() - 0.5) * 30, x + 40 + R() * 130, y + (R() - 0.5) * 50);
      ctx.stroke();
    }
    // throat grooves
    ctx.lineWidth = 4;
    for (let th = 0.73 * PI; th <= 1.27 * PI; th += 0.034 * PI) {
      ctx.strokeStyle = "rgba(25,40,48,0.6)";
      ctx.beginPath();
      for (let t = 0.02; t <= 0.5; t += 0.02) {
        const y = Y(th) + Math.sin(t * 30 + th * 9) * 2;
        if (t === 0.02) ctx.moveTo(X(t), y);
        else ctx.lineTo(X(t), y);
      }
      ctx.stroke();
    }
    // lips
    for (const flip of [false, true]) {
      ctx.strokeStyle = "rgba(4,9,14,0.95)";
      ctx.lineWidth = 11;
      ctx.beginPath();
      for (let t = 0; t <= 0.305; t += 0.005) {
        const th = flip ? 2 * PI - mouthAngle(t) : mouthAngle(t);
        if (t === 0) ctx.moveTo(X(t), Y(th));
        else ctx.lineTo(X(t), Y(th));
      }
      ctx.stroke();
    }
    // shadowed skin around the eye
    const sh = ctx.createRadialGradient(eye[0], eye[1], 20, eye[0], eye[1], 150);
    sh.addColorStop(0, "rgba(3,8,14,0.85)");
    sh.addColorStop(0.55, "rgba(6,14,22,0.4)");
    sh.addColorStop(1, "rgba(6,14,22,0)");
    ctx.fillStyle = sh;
    ctx.fillRect(eye[0] - 160, eye[1] - 160, 320, 320);
  });

  const bump = canvasTexture(W, H, (ctx) => {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 22000; i++) {
      ctx.fillStyle = R() > 0.5 ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.18)";
      ctx.beginPath();
      ctx.arc(R() * W, R() * H, 1 + R() * R() * 7, 0, 7);
      ctx.fill();
    }
    // wrinkles around the eye
    for (let ring = 0; ring < 16; ring++) {
      const rx = 72 + ring * 9 + R() * 4;
      for (let k = 0; k < 4; k++) {
        const a = R() * 7;
        ctx.strokeStyle = `rgba(0,0,0,${0.75 - ring * 0.035})`;
        ctx.lineWidth = 2.5 + R() * 2.5;
        ctx.beginPath();
        ctx.ellipse(eye[0] + (R() - 0.5) * 8, eye[1] + (R() - 0.5) * 8, rx, rx * 0.66, (R() - 0.5) * 0.1, a, a + 1 + R() * 1.8);
        ctx.stroke();
      }
    }
  }, { srgb: false });

  // light organs: a constellation that wakes along her flank
  const glow = canvasTexture(W, H, (ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    const spot = (x: number, y: number, r: number, c: string) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "#fff");
      g.addColorStop(0.3, c);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    for (const flip of [1, -1]) {
      const map = (th: number) => (flip === 1 ? Y(th) : H - Y(th));
      for (let row = 0; row < 3; row++) {
        for (let t = 0.04; t < 0.95; t += 0.014 + R() * 0.006) {
          const th = (0.3 + row * 0.11) * PI + Math.sin(t * 17 + row * 2) * 0.05 * PI;
          if (Math.hypot(X(t) - eye[0], map(th) - eye[1]) < 120) continue;
          spot(X(t), map(th), 8 + R() * R() * 18, row === 1 ? "rgba(120,255,225,0.9)" : "rgba(90,170,255,0.75)");
        }
      }
      // freckles of light scattered round the eye, thickest toward the tail
      for (let i = 0; i < 95; i++) {
        const a = Math.PI + (R() - 0.5) * (R() < 0.6 ? 3.4 : 6.3);
        const far = 1 + R() * R() * 0.75;
        spot(eye[0] + Math.cos(a) * 128 * far, eye[1] + Math.sin(a) * 86 * far, 2 + R() * R() * R() * 9,
          R() < 0.3 ? "rgba(255,200,110,0.75)" : "rgba(110,240,230,0.7)");
      }
    }
  });
  for (const tex of [color, bump, glow]) tex.flipY = false;
  return { color, bump, glow };
}

function irisTexture() {
  // columns run round the eye, rows run from the centre of the pupil outwards
  return canvasTexture(1024, 512, (ctx, w, h) => {
    const R = rng(91);
    const row = (angle: number) => (angle / PI) * h;
    for (let x = 0; x < w; x++) {
      const u = (x / w) * PI * 2;
      const pupil = 0.2 * (1 + 0.14 * Math.cos(2 * u));
      const g = ctx.createLinearGradient(0, 0, 0, h);
      const stops: [number, string][] = [
        [0, "#000000"], [pupil - 0.012, "#010203"], [pupil + 0.015, "#ffcf66"], [pupil + 0.11, "#c9781d"],
        [0.52, "#6b3a10"], [0.6, "#140a04"], [0.66, "#2b343a"], [1.1, "#10181d"], [PI, "#05090c"],
      ];
      for (const [a, c] of stops) g.addColorStop(Math.min(1, row(a) / h), c);
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 1, h);
    }
    for (let i = 0; i < 1400; i++) {
      const x = R() * w;
      const u = (x / w) * PI * 2;
      const inner = row(0.21 * (1 + 0.14 * Math.cos(2 * u)) + R() * 0.08);
      ctx.strokeStyle = R() > 0.5 ? `rgba(255,228,150,${R() * 0.5})` : `rgba(50,18,0,${R() * 0.6})`;
      ctx.lineWidth = 1 + R() * 2;
      ctx.beginPath();
      ctx.moveTo(x, inner);
      ctx.lineTo(x + (R() - 0.5) * 14, inner + R() * row(0.3));
      ctx.stroke();
    }
  });
}

export interface Whale {
  group: THREE.Group;
  /** s = seconds since the call; pass -1 when she is away. */
  update(s: number, t: number, camera: THREE.Camera): void;
}

export function buildWhale(): Whale {
  const group = new THREE.Group();
  group.visible = false;
  const tex = skinTextures();
  const time = { value: 0 };
  const reveal = { value: 0 };

  // ---------------------------------------------------------- body
  const NT = 260, NA = 180;
  const positions: number[] = [], uvs: number[] = [], index: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= NT; i++) {
    const t = i / NT;
    for (let j = 0; j <= NA; j++) {
      surface(t, (j / NA) * 2 * PI, p);
      positions.push(p.x, p.y, p.z);
      uvs.push(t, j / NA);
    }
  }
  for (let i = 0; i < NT; i++)
    for (let j = 0; j < NA; j++) {
      const a = i * (NA + 1) + j, b = a + NA + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  bodyGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  bodyGeo.setIndex(index);
  bodyGeo.computeVertexNormals();

  // where the eye ball sits, and make that the origin of the whole animal
  const eyeAt = surface(TE, THE).clone();
  const normal = new THREE.Vector3(0, Math.cos(THE), Math.sin(THE)).normalize();
  const centre = eyeAt.clone().addScaledVector(normal, -0.25);
  const offset = centre.clone().negate();
  bodyGeo.translate(offset.x, offset.y, offset.z);

  const WAVE = `
    float wave(float x, float uTime) {
      float t = clamp((${(TE * L + offset.x).toFixed(3)} - x) / ${L.toFixed(1)}, 0.0, 1.0);
      return 1.7 * pow(t, 2.3) * sin(uTime * 1.5 - t * 4.0);
    }`;
  const wave = (t: number, now: number) => 1.7 * t ** 2.3 * Math.sin(now * 1.5 - t * 4);

  const makeSkin = (vertexColors: boolean) => {
    const mat = new THREE.MeshStandardMaterial({
      map: tex.color, bumpMap: tex.bump, bumpScale: 5, roughness: 0.55, metalness: 0.1, vertexColors,
      emissive: 0xffffff, emissiveMap: tex.glow, emissiveIntensity: 2,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.uniforms.uReveal = reveal;
      shader.vertexShader = `uniform float uTime;\n${WAVE}\n` + shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n transformed.y += wave(position.x, uTime);",
      );
      shader.fragmentShader = "uniform float uReveal; uniform float uTime;\n" + shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         float lit = smoothstep(uReveal, uReveal - 0.12, abs(vEmissiveMapUv.x - ${TE.toFixed(3)}));
         totalEmissiveRadiance *= lit * (0.75 + 0.25 * sin(uTime * 2.5 - vEmissiveMapUv.x * 40.0));`,
      );
    };
    return mat;
  };
  const skin = makeSkin(false);
  const body = new THREE.Mesh(bodyGeo, skin);
  body.frustumCulled = false;
  group.add(body);

  const hide = new THREE.MeshStandardMaterial({ color: 0x2c4352, bumpMap: tex.bump, bumpScale: 3, roughness: 0.5, metalness: 0.1 });

  // ---------------------------------------------------------- fins and flukes
  const blade = (shape: THREE.Shape, thick: number) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.18, bevelSegments: 4, curveSegments: 32 });
    g.translate(0, 0, -thick / 2);
    return g;
  };
  const fin = new THREE.Shape();
  fin.moveTo(0.9, 0);
  fin.bezierCurveTo(0.2, -2.6, -2.4, -6, -5.6, -8);
  fin.bezierCurveTo(-4.6, -5.2, -2.8, -2.4, -2, 0);
  fin.lineTo(0.9, 0);
  for (const side of [1, -1]) {
    const f = new THREE.Mesh(blade(fin, 0.12), hide);
    surface(0.31, side > 0 ? 0.76 * PI : 1.24 * PI, p);
    f.position.copy(p).add(offset);
    f.position.z -= side * 0.3;
    // hang down and only slightly out, so she can draw close to the glass
    f.rotation.x = -side * 0.22;
    f.scale.setScalar(0.85);
    f.name = "fin";
    group.add(f);
  }
  const fluke = new THREE.Shape();
  fluke.moveTo(1, 0);
  fluke.bezierCurveTo(-0.5, 1.2, -1.5, 4, -4.4, 5.4);
  fluke.bezierCurveTo(-3.7, 3.5, -3.6, 1.2, -2.6, 0);
  fluke.bezierCurveTo(-3.6, -1.2, -3.7, -3.5, -4.4, -5.4);
  fluke.bezierCurveTo(-1.5, -4, -0.5, -1.2, 1, 0);
  const tailGeo = blade(fluke, 0.12);
  tailGeo.rotateX(Math.PI / 2);
  const flukes = new THREE.Mesh(tailGeo, hide);
  flukes.position.set((TE - 1) * L + offset.x, offset.y, offset.z);
  group.add(flukes);
  const dorsal = new THREE.Shape();
  dorsal.moveTo(1.2, 0);
  dorsal.quadraticCurveTo(0, 0.4, -1, 1.3);
  dorsal.quadraticCurveTo(-0.7, 0.4, -1.3, 0);
  const d = new THREE.Mesh(blade(dorsal, 0.1), hide);
  d.position.set((TE - 0.68) * L + offset.x, radius(0.68) - 0.2 + offset.y, offset.z);
  group.add(d);

  // barnacles crusting chin and brow
  const R = rng(17);
  const barnacle = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.11, 0.12, 8), new THREE.MeshStandardMaterial({ color: 0x6f7a72, roughness: 0.95 }), 420);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  let placed = 0;
  while (placed < 420) {
    const cluster = R();
    const ct = cluster < 0.4 ? 0.03 + R() * 0.06 : 0.05 + R() * 0.36;
    const cth = cluster < 0.4 ? 0.12 * PI + R() * 0.3 * PI : 0.15 * PI + R() * 0.8 * PI;
    for (let k = 0; k < 14 && placed < 420; k++) {
      const t = ct + (R() - 0.5) * 0.012, th = cth + (R() - 0.5) * 0.1;
      if (Math.hypot((t - TE) * L, (th - THE) * 3.9) < 3.6) continue;
      surface(t, th, p);
      surface(t + 0.004, th, a).sub(p);
      surface(t, th + 0.02, b).sub(p);
      n.crossVectors(b, a).normalize();
      q.setFromUnitVectors(up, n);
      const size = 0.3 + R() * R() * 0.8;
      barnacle.setMatrixAt(placed++, m.compose(p.add(offset), q, s.setScalar(size)));
    }
  }
  barnacle.frustumCulled = false;
  group.add(barnacle);

  // ---------------------------------------------------------- the eye
  const eye = new THREE.Group();
  group.add(eye);
  const ballGeo = new THREE.SphereGeometry(EYE_R, 96, 96);
  ballGeo.rotateX(Math.PI / 2); // pole of the sphere looks out along +z
  const irisTex = irisTexture();
  const ball = new THREE.Mesh(ballGeo, new THREE.MeshPhysicalMaterial({
    map: irisTex, emissiveMap: irisTex, emissive: 0xffffff, emissiveIntensity: 0.55,
    roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.18,
  }));
  eye.add(ball);
  const glint = (x: number, y: number, size: number, opacity: number) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: 0xdff6ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity, fog: false }));
    sp.position.set(x, y, EYE_R * 1.06);
    sp.scale.setScalar(size);
    eye.add(sp);
    return sp;
  };
  const glints = [glint(-0.3, 0.27, 0.2, 0.9), glint(0.22, -0.22, 0.08, 0.7)];
  // eyelids: one sheet of her own skin running from the almond-shaped margin out into the head
  const SEG = 96, RINGS = 28;
  const lidGeo = new THREE.BufferGeometry();
  const lidPos = new Float32Array((SEG + 1) * (RINGS + 1) * 3);
  const lidUv = new Float32Array((SEG + 1) * (RINGS + 1) * 2);
  const lidCol = new Float32Array((SEG + 1) * (RINGS + 1) * 3);
  const lidIndex: number[] = [];
  for (let i = 0; i < RINGS; i++)
    for (let j = 0; j < SEG; j++) {
      const a = i * (SEG + 1) + j, b = a + SEG + 1;
      lidIndex.push(a, b, a + 1, a + 1, b, b + 1);
    }
  lidGeo.setIndex(lidIndex);
  lidGeo.setAttribute("position", new THREE.BufferAttribute(lidPos, 3));
  lidGeo.setAttribute("uv", new THREE.BufferAttribute(lidUv, 2));
  lidGeo.setAttribute("color", new THREE.BufferAttribute(lidCol, 3));
  // for each vertex, the height of the head directly behind it
  const headAt = (dx: number, dy: number) => {
    const t = TE - dx / L;
    const y = dy + centre.y;
    let lo = 0.05, hi = PI - 0.05;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (surface(t, mid, p).y > y) lo = mid;
      else hi = mid;
    }
    return { z: surface(t, lo, p, false).z + offset.z, t, th: lo };
  };
  const OUT_X = 3.3, OUT_Y = 2.7;
  const under: ReturnType<typeof headAt>[] = [];
  for (let i = 0; i <= RINGS; i++)
    for (let j = 0; j <= SEG; j++) {
      const f = (j / SEG) * PI * 2, k = i / RINGS;
      const x = Math.cos(f) * THREE.MathUtils.lerp(1.08, OUT_X, k);
      const y = Math.sin(f) * THREE.MathUtils.lerp(0.4, OUT_Y, k);
      under.push(headAt(x, y));
    }
  let lidOpen = -1;
  const shapeLids = (open: number) => {
    if (Math.abs(open - lidOpen) < 0.002) return;
    lidOpen = open;
    let n = 0;
    for (let i = 0; i <= RINGS; i++)
      for (let j = 0; j <= SEG; j++, n++) {
        const f = (j / SEG) * PI * 2, k = i / RINGS;
        const c = Math.cos(f), s = Math.sin(f);
        const half = 0.015 + open * (s > 0 ? 0.8 : 0.6);
        const ix = c * 1.08, iy = Math.sign(s) * Math.pow(Math.abs(s), 1.25) * half + c * 0.05;
        const iz = Math.sqrt(Math.max(0.05, (EYE_R + 0.05) ** 2 - ix * ix - iy * iy));
        const x = THREE.MathUtils.lerp(ix, c * OUT_X, k);
        const y = THREE.MathUtils.lerp(iy, s * OUT_Y, k);
        // a plump lid that rolls down into the head, with creases that die away
        const head = under[n].z;
        const plump = Math.sin(Math.min(1, k / 0.36) * PI) * 0.16;
        const crease = k > 0.3 && k < 0.8 ? -Math.max(0, Math.sin((k - 0.3) * 30)) * 0.07 : 0;
        const z = THREE.MathUtils.lerp(iz, head + 0.05, smooth(k, 0, 0.72)) + plump + crease - smooth(k, 0.86, 1) * 0.16;
        lidPos.set([x, y, z], n * 3);
        const h = under[n];
        lidUv.set([h.t, h.th / (2 * PI)], n * 2);
        const shade = 0.16 + 0.84 * smooth(k, 0.02, 0.3);
        lidCol.set([shade, shade, shade], n * 3);
      }
    lidGeo.attributes.position.needsUpdate = true;
    lidGeo.computeVertexNormals();
  };
  shapeLids(0);
  lidGeo.attributes.uv.needsUpdate = true;
  const lids = new THREE.Mesh(lidGeo, makeSkin(true));
  lids.frustumCulled = false;
  group.add(lids);
  const eyeLight = new THREE.PointLight(0xbfe9ff, 7, 7, 1.4);
  eyeLight.position.set(-1.6, 1.4, 2.6);
  group.add(eyeLight);

  const HOME = new THREE.Vector3(0.05, 2.2, -7.3);
  const gaze = new THREE.Vector3();
  const look = new THREE.Vector2();
  const fins = group.children.filter((c) => c.name === "fin");

  return {
    group,
    update(now, t, camera) {
      group.visible = now >= 4 && now < VISIT_SECONDS;
      if (!group.visible) return;
      time.value = t;

      let open = 0;
      if (now < 11.5) {
        // a shadow passing, far away
        const k = (now - 4) / 7.5;
        group.position.set(-34 + k * 78, 3.6 + Math.sin(k * 3) * 1.2, -25);
        group.rotation.set(0, 0.05, 0.02);
        reveal.value = 0;
      } else if (now < 27) {
        const k = 1 - (1 - Math.min(1, (now - 11.5) / 6.5)) ** 3;
        group.position.set(-38 * (1 - k), HOME.y + 3 * (1 - k) * (1 - k), HOME.z - 7 * (1 - k));
        group.position.x += HOME.x * k + Math.sin(t * 0.5) * 0.07;
        group.position.y += Math.sin(t * 0.8) * 0.07;
        group.rotation.set(0, 0.16 * (1 - k), -0.06 * (1 - k));
        const blink = (at: number) => 1 - Math.max(0, 1 - Math.abs(now - at) / 0.35);
        open = smooth(now, 17.6, 19.4) * blink(21.6) * blink(24.4) * (1 - smooth(now, 26.2, 27));
        reveal.value = smooth(now, 19.5, 24) * 1.0;
      } else {
        const k = ((now - 27) / (VISIT_SECONDS - 27)) ** 2;
        group.position.set(HOME.x + k * 52, HOME.y + k * 9, HOME.z - smooth(now, 27, 30) * 3 - k * 10);
        group.rotation.set(0, -k * 0.2, k * 0.12);
        open = 0;
        reveal.value = 1.1;
      }

      // look at whoever is looking
      camera.getWorldPosition(gaze);
      gaze.sub(group.position);
      const yaw = THREE.MathUtils.clamp(Math.atan2(gaze.x, gaze.z), -0.42, 0.42);
      const pitch = THREE.MathUtils.clamp(-Math.atan2(gaze.y, Math.hypot(gaze.x, gaze.z)), -0.3, 0.3);
      const follow = smooth(now, 19, 20.5);
      const idle = now > 18 && now < 19.8 ? Math.sin((now - 18) * 3.5) * 0.3 : 0;
      look.x += (yaw * follow + idle - look.x) * 0.08;
      look.y += (pitch * follow - look.y) * 0.08;
      ball.rotation.set(look.y, look.x, 0, "YXZ");
      shapeLids(open);
      glints.forEach((g) => (g.visible = open > 0.55));

      flukes.position.y = offset.y + wave(1, t);
      flukes.rotation.z = -Math.cos(t * 1.5 - 4) * 0.28;
      d.position.y = radius(0.68) - 0.2 + offset.y + wave(0.68, t);
      fins.forEach((f, i) => (f.rotation.z = Math.sin(t * 0.9 + i) * 0.12 - 0.05));
      eyeLight.intensity = 3.5 * smooth(now, 16, 19);
      // a little light on her skin that noise makes flicker like caustics
      skin.emissiveIntensity = 2 + noise3(t * 2, 0, 0) * 0.3;
      (lids.material as THREE.MeshStandardMaterial).emissiveIntensity = skin.emissiveIntensity;
    },
  };
}
