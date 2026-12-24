import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, LinearMipmapLinearFilter, NoColorSpace, Points, ShaderMaterial, Vector3 } from "three";
import { GLSL_SEA, GLSL_UNIFORMS, GLSL_WAVES, GLSL_NOISE, seeded, world } from "./world";

/**
 * The keeper's sky. The same list of stars is painted on the dome of the room
 * and hangs over the real sea, so whoever surfaces recognises the ceiling.
 * Bearings run clockwise from the windows; heights are in degrees above the horizon.
 */
interface Star {
  az: number;
  alt: number;
  size: number;
}

type Figure = { stars: [az: number, alt: number, size: number][]; lines: [number, number][] };

/** Constellations of the keeper's own: he had nobody to correct him. */
const FIGURES: Figure[] = [
  // The Whale
  { stars: [[-46, 50, 1], [-38, 56, 0.7], [-27, 58, 0.8], [-15, 55, 0.7], [-6, 49, 0.9], [3, 45, 0.7], [11, 49, 0.8], [10, 41, 0.8], [-12, 46, 0.6], [-28, 45, 0.7], [-40, 45, 0.6], [-37, 51, 1.1]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [5, 7], [4, 8], [8, 9], [9, 10], [10, 0]] },
  // The Lighthouse
  { stars: [[44, 36, 0.8], [58, 36, 0.8], [47, 50, 0.7], [55, 50, 0.7], [46.5, 56, 0.7], [55.5, 56, 0.7], [51, 62, 1.2], [36, 63, 0.6], [70, 62, 0.6]], lines: [[0, 1], [0, 2], [1, 3], [2, 3], [2, 4], [3, 5], [4, 6], [5, 6], [6, 7], [6, 8]] },
  // The Anchor
  { stars: [[112, 62, 0.8], [112, 55, 0.6], [112, 40, 1], [98, 46, 0.7], [126, 46, 0.7], [104, 55, 0.5], [120, 55, 0.5]], lines: [[0, 1], [1, 2], [2, 3], [2, 4], [5, 1], [1, 6]] },
  // The Key to the Pantry
  { stars: [[170, 58, 0.9], [160, 54, 0.6], [163, 47, 0.6], [174, 47, 0.7], [180, 53, 0.6], [186, 44, 0.7], [196, 40, 0.8], [193, 36, 0.5], [201, 37, 0.5]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [3, 5], [5, 6], [5, 7], [6, 8]] },
  // Agnes's Eye
  { stars: [[-122, 52, 0.7], [-108, 57, 0.7], [-94, 52, 0.7], [-108, 47, 0.7], [-108, 52, 1.3]], lines: [[0, 1], [1, 2], [2, 3], [3, 0]] },
  // The Ladder
  { stars: [[-160, 38, 0.7], [-152, 40, 0.7], [-162, 48, 0.6], [-151, 50, 0.6], [-165, 59, 0.7], [-149, 61, 0.7], [-170, 70, 0.9], [-145, 73, 0.9]], lines: [[0, 2], [2, 4], [4, 6], [1, 3], [3, 5], [5, 7], [0, 1], [2, 3], [4, 5], [6, 7]] },
];

function strew(): Star[] {
  const rnd = seeded(1871);
  const stars: Star[] = [];
  for (let i = 0; i < 1500; i++) {
    // Even over the sphere, crowded along one band.
    let alt = (Math.asin(rnd() * 0.995) * 180) / Math.PI;
    const az = rnd() * 360 - 180;
    if (i % 3 === 0) alt = 34 + 26 * Math.sin(((az + 70) * Math.PI) / 180) + (rnd() + rnd() + rnd() - 1.5) * 20;
    if (alt < 1 || alt > 89) continue;
    stars.push({ az, alt, size: 0.10 + 0.42 * Math.pow(rnd(), 6) });
  }
  for (const f of FIGURES) for (const [az, alt, size] of f.stars) stars.push({ az, alt, size: size * 0.95 });
  return stars;
}

const STARS = strew();

function direction(az: number, alt: number): Vector3 {
  const a = (az * Math.PI) / 180, h = (alt * Math.PI) / 180;
  return new Vector3(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h));
}

/** Red: gilded lines and star outlines. Green: luminous paint. Blue: the pale band across the ceiling. */
export function paintDome(size: number): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = "lighter";
  // Same projection as the dome's UVs in blender/props/shell.py.
  const at = (az: number, alt: number): [number, number] => {
    const rho = ((90 - alt) / 90) * 0.745 * size, a = (az * Math.PI) / 180;
    return [size / 2 + Math.sin(a) * rho, size / 2 - Math.cos(a) * rho];
  };
  const u = size / 2048;
  const rnd = seeded(7);
  for (let i = 0; i < 900; i++) {
    const az = rnd() * 360 - 180, alt = 34 + 26 * Math.sin(((az + 70) * Math.PI) / 180) + (rnd() + rnd() + rnd() - 1.5) * 16;
    const [x, y] = at(az, alt), r = (18 + rnd() * 46) * u;
    const cloud = g.createRadialGradient(x, y, 0, x, y, r);
    cloud.addColorStop(0, "rgba(0,0,255,0.055)");
    cloud.addColorStop(1, "rgba(0,0,255,0)");
    g.fillStyle = cloud;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const star = (x: number, y: number, r: number, points: number) => {
    g.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = (i * Math.PI) / points, q = i % 2 ? r * 0.36 : r;
      g.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q);
    }
    g.closePath();
  };
  for (const s of STARS) {
    const [x, y] = at(s.az, s.alt);
    const r = (1.1 + s.size * 9) * u;
    g.fillStyle = "rgba(200,255,0,1)";
    if (s.size > 0.45) star(x, y, r * 1.35, 4);
    else {
      g.beginPath();
      g.arc(x, y, Math.max(0.8, r * 0.42), 0, 7);
    }
    g.fill();
    if (s.size > 0.4) {
      const halo = g.createRadialGradient(x, y, 0, x, y, r * 3.4);
      halo.addColorStop(0, "rgba(0,120,0,0.5)");
      halo.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = halo;
      g.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
    }
  }
  for (const f of FIGURES) {
    for (const [i, j] of f.lines) {
      const [x1, y1] = at(f.stars[i][0], f.stars[i][1]), [x2, y2] = at(f.stars[j][0], f.stars[j][1]);
      const d = Math.hypot(x2 - x1, y2 - y1), m = Math.min(0.3, (13 * u) / d);
      g.strokeStyle = "rgba(190,58,0,1)";
      g.lineWidth = 2.1 * u;
      g.beginPath();
      g.moveTo(x1 + (x2 - x1) * m, y1 + (y2 - y1) * m);
      g.lineTo(x2 - (x2 - x1) * m, y2 - (y2 - y1) * m);
      g.stroke();
    }
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = NoColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 8;
  return t;
}

export function domeMaterial(map: CanvasTexture): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...world, uMap: { value: map } },
    vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vP, vN; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vN = normalize(normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `${GLSL_UNIFORMS}${GLSL_NOISE}
      uniform sampler2D uMap; varying vec2 vUv; varying vec3 vP, vN;
      void main() {
        vec3 paint = texture2D(uMap, vUv).rgb;
        float mottled = fbm2(vP.xz * 1.6 + vP.y) * .55 + noise2(vP.xz * 23. + vP.y * 9.) * .12 + .62;
        vec3 blue = vec3(.011, .024, .070) * mottled;
        vec3 N = normalize(vN), L = vec3(0., 3.9, 0.) - vP;
        float d = length(L);
        // Lamp light rises between the crown of the lens and the ring beam; daylight comes level through the glass.
        float up = max(dot(N, L / d), 0.) * 1.5 / (1. + d * d * .28) * smoothstep(5.7, 4.6, vP.y) + .09;
        vec3 sunSide = uSun * (.10 + .55 * max(dot(normalize(vec3(vP.x, 0., vP.z)), -normalize(vec3(uSunDir.x, 0., uSunDir.z))), 0.) * smoothstep(5.6, 4.5, vP.y));
        vec3 light = uLamp * vec3(1., .62, .30) * up * 1.5 + uSea * .30 + sunSide * vec3(1., .62, .36) * 2.;
        vec3 c = blue * light * 2.4;
        c += vec3(.95, .60, .20) * paint.r * light * 1.15 + blue * paint.b * light * 5.;
        float glow = uBio * (.86 + .14 * sin(uTime * 1.1 + vP.x * 3. + vP.z * 2.3));
        c += vec3(.20, .95, .62) * paint.g * (glow * .85 + .02) + vec3(.03, .16, .22) * paint.b * glow * .55 + vec3(.10, .30, .24) * paint.r * glow * .13;
        gl_FragColor = vec4(c, 1.);
      }`,
  });
}

/** The real ones. */
export function makeStars(): Points {
  const n = STARS.length;
  const pos = new Float32Array(n * 3), size = new Float32Array(n * 2);
  const rnd = seeded(99);
  STARS.forEach((s, i) => {
    direction(s.az, s.alt).toArray(pos, i * 3);
    size[i * 2] = s.size;
    size[i * 2 + 1] = rnd();
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("star", new BufferAttribute(size, 2));
  const m = new ShaderMaterial({
    uniforms: { ...world, uPixel: { value: 1 } },
    vertexShader: /* glsl */ `${GLSL_UNIFORMS}${GLSL_WAVES}${GLSL_NOISE}${GLSL_SEA}
      attribute vec2 star; uniform float uPixel; varying vec3 vC;
      void main() {
        vec3 d = normalize(position);
        float dry = step(submergence(cameraPosition, d, glassExit(cameraPosition, d)), 0.);
        float day = smoothstep(.42, .95, uDawn);
        float twinkle = .78 + .22 * sin(uTime * (2. + star.y * 5.) + star.y * 40.);
        vec3 hue = mix(vec3(1., .82, .64), vec3(.70, .84, 1.), fract(star.y * 7.));
        vC = hue * (.25 + star.x * 2.8) * twinkle * dry * smoothstep(day * .8, day * .8 + .35, star.x + .35) * smoothstep(.0, .22, d.y + .02) * (1. - day * .85);
        gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + d * 700., 1.);
        gl_PointSize = (1.6 + star.x * 4.4) * uPixel;
      }`,
    fragmentShader: /* glsl */ `varying vec3 vC; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * (exp(-r * r * 5.) - .0067), 1.); }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const p = new Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 6;
  return p;
}
