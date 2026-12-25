// Three layers of mountains fading into the night, with moonlit snow faces and
// mist lying between them.

import * as THREE from "three";
import {
  Bin,
  EYE_Y,
  GLSL_FOG,
  GLSL_LIGHT,
  GLSL_NOISE,
  GLSL_SKY,
  GROUND,
  DEG,
  noise2,
  polar,
  type Uniforms,
} from "./common.ts";

// [azimuth°, summit elevation°, half width°]
type Peak = readonly [number, number, number];

const LAYERS: Array<{ r: number; depth: number; floor: number; rough: number; peaks: Peak[] }> = [
  {
    r: 274,
    depth: 34,
    floor: 1.7,
    rough: 0.55,
    peaks: [
      [-93, 5.0, 16], [-79, 5.3, 10], [-64, 4.6, 12], [-52, 3.8, 8], [-39, 5.6, 14], [-17.5, 5.2, 11], [-5.5, 4.4, 8], [3, 2.6, 5], [10.5, 3.7, 6],
      [17, 5.1, 9], [28, 3.9, 12], [46, 5.7, 14], [57, 3.9, 8], [70, 4.6, 12], [81, 5.3, 10], [93, 5.0, 16],
    ],
  },
  {
    r: 243,
    depth: 28,
    floor: 1.0,
    rough: 0.4,
    peaks: [
      [-70, 3.4, 22], [-47, 2.8, 16], [-25, 2.9, 14], [-11.5, 2.15, 9], [6, 1.45, 10], [20.5, 2.8, 13], [39, 2.5, 14],
      [60, 3.5, 18], [88, 3.0, 20],
    ],
  },
  {
    r: 222,
    depth: 20,
    floor: 0.15,
    rough: 0.28,
    peaks: [
      [-80, 2.2, 30], [-52, 1.4, 22], [-27, 1.35, 17], [-6, 0.65, 14], [15, 1.1, 14], [34, 1.7, 20], [68, 1.8, 30],
    ],
  },
];

export function createMountains(u: Uniforms, bin: Bin): THREE.Mesh {
  const positions: number[] = [];
  const data: number[] = [];
  const indices: number[] = [];
  const N = 224;
  const M = 8;
  const base = GROUND - 3;

  LAYERS.forEach((layer, li) => {
    const start = positions.length / 3;
    for (let i = 0; i <= N; i++) {
      const az = -87 + (174 * i) / N;
      let el = layer.floor + 0.35 * (noise2(az * 0.09, li * 5.1) - 0.5);
      // signed distance from the summit that owns this bearing, in half widths
      let side = 1;
      let nearest = Infinity;
      let owned = layer.floor;
      for (const [c, top, w] of layer.peaks) {
        const t = Math.abs(az - c) / w;
        const h = t < 1 ? layer.floor + (top - layer.floor) * Math.pow(1 - t, 1.15) : layer.floor;
        if (h > owned || (owned === layer.floor && t < nearest)) {
          owned = Math.max(owned, h);
          nearest = t;
          side = Math.max(-1, Math.min(1, (az - c) / w));
        }
        el = Math.max(el, h);
      }
      // crags
      el += layer.rough * (noise2(az * 0.42, li * 9.7) - 0.5) + layer.rough * 0.45 * (noise2(az * 1.35, li * 3.3) - 0.5);
      const top = EYE_Y + layer.r * Math.tan(el * DEG);
      for (let j = 0; j < M; j++) {
        const s = j / (M - 1);
        const inner = s * (1 - s) * 4;
        // spurs running down towards the valley make lit and shaded faces
        const spur = noise2(az * 0.2 + s * 1.3, li * 17 + s * 0.8) - 0.5;
        const spur2 = noise2(az * 0.65 - s * 2.1, li * 23 + s * 2.3) - 0.5;
        const radius = layer.r - layer.depth * (1 - s) + (spur * 1.1 + spur2 * 0.45) * layer.depth * inner;
        const y = base + (top - base) * Math.pow(s, 0.9) + spur2 * inner * (top - base) * 0.22;
        const [x, z] = polar(az, radius);
        positions.push(x, y, z);
        data.push(li, s, side);
      }
    }
    for (let i = 0; i < N; i++) {
      for (let j = 0; j + 1 < M; j++) {
        const a = start + i * M + j;
        const b = a + M;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  });

  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("aData", new THREE.Float32BufferAttribute(data, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: { uMoonDir: u.uMoonDir, uKeyDir: u.uKeyDir },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aData;
        varying vec3 vW;
        varying vec3 vN;
        varying vec3 vData;
        void main(){
          vW = position;
          vN = normal;
          vData = aData;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uMoonDir;
        uniform vec3 uKeyDir;
        varying vec3 vW;
        varying vec3 vN;
        varying vec3 vData;
        ${GLSL_NOISE}
        ${GLSL_SKY}
        ${GLSL_FOG}
        ${GLSL_LIGHT}
        void main(){
          float layer = vData.x, s = vData.y;
          vec3 n = normalize(vN);
          if (dot(n, cameraPosition - vW) < 0.0) n = -n;
          float az = atan(vW.x, -vW.z) * 57.2958;
          vec3 alb;
          float lit;
          if (layer < 1.5) {
            // a jagged spine drops from each summit: lit face left, shaded face right
            float down = 1.0 - s;
            float spine = (noise1(s*7.0 + layer*19.0) - 0.5)*0.42*down + (noise1(s*19.0 + 4.0) - 0.5)*0.10*down + down*0.10;
            float shaded = smoothstep(-0.015, 0.015, vData.z - spine);
            // ribs of bare rock fan out below the crest
            float fan = (vData.z - spine) / (down*1.5 + 0.22);
            float ribs = noise1(fan*6.0 + layer*31.0)*0.44 + noise1(fan*17.0 + s*2.0)*0.22 + noise2(vec2(az*2.6 + vW.y*0.5, vW.y*1.1))*0.34;
            float rock = smoothstep(0.55, 0.68, ribs) * smoothstep(0.38, 0.80, s);
            alb = mix(vec3(0.74,0.82,0.96), vec3(0.21,0.25,0.39), rock);
            lit = mix(1.0, 0.04, shaded) * (0.75 + 0.35*max(dot(n, uKeyDir), 0.0));
          } else {
            // forested slopes
            float trees = noise2(vec2(az*3.2, vW.y*1.3)) * 0.65 + noise2(vec2(az*9.0, vW.y*3.0))*0.35;
            float drifts = smoothstep(0.52, 0.68, fbm2(vec2(az*0.22, vW.y*0.3)));
            alb = mix(vec3(0.018,0.04,0.05), vec3(0.13,0.19,0.28), smoothstep(0.45, 0.75, trees));
            alb = mix(alb, vec3(0.62,0.72,0.9), drifts*0.8);
            lit = max(dot(n, uKeyDir), 0.0)*1.3;
          }
          vec3 col = alb*(mix(AMB_DOWN, AMB_UP, 0.45 + 0.3*n.y) + KEY_COL*lit);
          vec3 d = normalize(vW - cameraPosition);
          // moonlight spilling over the crests nearest the moon
          float near = pow(max(dot(d, uMoonDir), 0.0), 90.0);
          col += vec3(0.075,0.125,0.245) * smoothstep(0.84, 1.0, s) * (0.45 + near*1.4) * (layer < 1.5 ? 1.0 : 0.25);
          float air = layer < 0.5 ? 0.30 : layer < 1.5 ? 0.24 : 0.18;
          vec3 sky = fogColor(d);
          col = mix(col, sky, air);
          float mist = smoothstep(layer < 0.5 ? 13.0 : layer < 1.5 ? 8.5 : 2.0, -5.0, vW.y);
          col = mix(col, sky*1.15 + vec3(0.010,0.022,0.046), mist*(layer < 1.5 ? 0.72 : 0.5));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
