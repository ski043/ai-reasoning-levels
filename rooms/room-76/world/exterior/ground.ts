// The snowbound ground 180 m below: streets and their lamp pools, the boulevard,
// parks, the square under the clock tower with its ice rink, the frozen river
// with its long reflections, and the hills that close the horizon.
import * as THREE from 'three';
import { CLOCK, GROUND_Y } from './constants';
import { GLOW_EXTENT } from './cityLayout';
import { BURST_LIGHT, CITY, f, HASH, HAZE, LOG_F, LOG_FPARS, LOG_V, LOG_VPARS, SKY } from './glsl';
import type { Shared } from './shared';

const VERT = /* glsl */ `
${LOG_VPARS}
varying vec3 vW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  ${LOG_V}
}`;

function createGround(shared: Shared, glow: THREE.Texture) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uNoise: shared.uNoise,
      uGlow: { value: glow },
      uFlash: shared.uFlash,
      uBurstPos: shared.uBurstPos,
      uBurstCol: shared.uBurstCol,
    },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      uniform float uTime;
      uniform sampler2D uNoise, uGlow;
      varying vec3 vW;
      ${HASH}
      ${SKY}
      ${HAZE}
      ${BURST_LIGHT}
      ${CITY}
      const float EXT = ${f(GLOW_EXTENT)};

      float band(float d, float hw, float fp) { return clamp((hw - d) / fp + 0.5, 0.0, 1.0); }

      // lamp light lying on one family of streets
      float streetPool(float across, float along, float hw, float major, float fp) {
        float stp = major > 0.5 ? 17.0 : 27.0;
        float n = floor((along + 1250.0) / stp + 0.5);
        float dz = along + 1250.0 - n * stp;
        float side = major > 0.5 ? sign(across) : (mod(n, 2.0) > 0.5 ? -1.0 : 1.0);
        float dx = across - side * (hw - 1.6);
        float near = exp(-(dx * dx + dz * dz) / 34.0) + 0.45 * exp(-(dx * dx + dz * dz) / 190.0);
        float far = band(abs(across), hw, fp) * (major > 0.5 ? 0.46 : 0.30);
        return mix(near, far, smoothstep(2.0, 7.5, fp));
      }

      void main() {
        vec2 p = vW.xz;
        vec2 fw2 = fwidth(p);
        float fp = max(max(fw2.x, fw2.y), 0.02);
        vec2 toP = p - cameraPosition.xz;
        float dist = length(toP);
        float fpA = max(min(fw2.x, fw2.y) * 1.6, 0.02); // sharper axis for thin lines
        float fpS = mix(fpA, fp, 0.35);

        vec4 n1 = texture2D(uNoise, p / 610.0);
        vec4 n2 = texture2D(uNoise, p / 63.0);
        vec2 gUv = (p + EXT) / (2.0 * EXT);
        float inMap = step(abs(p.x), EXT) * step(abs(p.y), EXT);
        vec3 glow = texture2D(uGlow, gUv).rgb * inMap;

        vec3 snowAlb = vec3(0.54, 0.62, 0.80);
        vec3 moonAmb = vec3(0.050, 0.070, 0.135);
        vec3 col = snowAlb * moonAmb * (0.66 + 0.62 * n2.r);
        col += glow * vec3(0.110, 0.078, 0.050);

        // ---- street grid
        vec2 q = toGrid(p);
        float ix = floor((q.x - GRID_OX) / GRID_PX + 0.5);
        float iz = floor((q.y - GRID_OZ) / GRID_PZ + 0.5);
        float sx = q.x - GRID_OX - ix * GRID_PX;
        float sz = q.y - GRID_OZ - iz * GRID_PZ;
        float majX = step(mod(ix, 4.0), 0.5), majZ = step(mod(iz, 4.0), 0.5);
        float hwx = mix(STREET_HW, AVENUE_HW, majX);
        float hwz = mix(STREET_HW, AVENUE_HW, majZ);
        float stX = band(abs(sx), hwx, fpS), stZ = band(abs(sz), hwz, fpS);
        float street = max(stX, stZ);
        float cityW = 1.0 - smoothstep(1150.0, 1500.0, length(p));

        vec3 road = vec3(0.012, 0.012, 0.017) + vec3(0.030, 0.036, 0.055) * smoothstep(0.48, 0.80, n2.g);
        col = mix(col, road, street * mix(0.35, 1.0, cityW));
        vec3 sodium = vec3(1.0, 0.47, 0.13), gold = vec3(1.0, 0.68, 0.30);
        float px = streetPool(sx, q.y, hwx, majX, fp);
        float pz = streetPool(sz, q.x, hwz, majZ, fp);
        vec3 lampX = px * mix(sodium * 0.23, gold * 0.35, majX), lampZ = pz * mix(sodium * 0.23, gold * 0.35, majZ);
        // where streets cross, the pools merge instead of stacking into bright squares
        col += (max(lampX, lampZ) + 0.2 * min(lampX, lampZ) + sodium * 0.020 * street) * cityW;
        // warm shop windows spilling over the pavements
        float ex = abs(sx) - hwx, ez = abs(sz) - hwz;
        float shopX = exp(-ex * ex / 9.0) * step(0.0, ex) * step(0.42, hash12(vec2(floor(q.y / 8.0), ix)));
        float shopZ = exp(-ez * ez / 9.0) * step(0.0, ez) * step(0.42, hash12(vec2(floor(q.x / 8.0), iz + 40.0)));
        col += vec3(1.0, 0.56, 0.20) * mix(shopX + shopZ, 0.10, smoothstep(2.0, 7.0, fp)) * 0.20 * cityW * (1.0 - street);

        // ---- parks
        float bi = floor((q.x - GRID_OX) / GRID_PX);
        float bk = floor((q.y - GRID_OZ) / GRID_PZ);
        if (mod(bi * 7.0 + bk * 13.0, 19.0) > 2.5 && mod(bi * 7.0 + bk * 13.0, 19.0) < 3.5 && street < 0.99 && cityW > 0.0) {
          vec3 park = snowAlb * moonAmb * (0.75 + 0.5 * n2.g);
          vec4 t = texture2D(uNoise, p / 23.0);
          float crowns = smoothstep(0.52, 0.66, t.r);
          park = mix(park, vec3(0.010, 0.022, 0.030) + snowAlb * moonAmb * t.b * 0.6, crowns);
          vec2 lc = floor(p / 4.0);
          float h = hash12(lc);
          vec2 lf = fract(p / 4.0) - 0.5 - (hash32(lc).xy - 0.5) * 0.5;
          float dotw = max(0.16, fp / 4.0);
          float spark = h > 0.80 ? exp(-dot(lf, lf) / (dotw * dotw)) * min(1.0, 0.03 / (dotw * dotw)) : 0.0;
          park += mix(vec3(1.0, 0.7, 0.3), vec3(0.5, 0.75, 1.0), step(0.93, h)) * spark * 2.2 * crowns;
          float path = abs(fract((q.x + 9.0 * sin(q.y * 0.09)) / GRID_PX * 2.0) - 0.5) * GRID_PX * 0.5;
          park += vec3(1.0, 0.6, 0.25) * exp(-path * path / 7.0) * 0.07;
          col = mix(col, park, (1.0 - street));
        }

        // ---- the grand boulevard
        float bd = boulevardDist(p);
        if (bd < 32.0) {
          float mask = band(bd, 15.0, fpS);
          vec3 bcol = road * 1.3 + gold * (0.065 + 0.25 * exp(-pow(abs((bd - 13.0) / 3.6), 2.0)));
          float median = band(bd, 3.0, fpS);
          bcol = mix(bcol, snowAlb * 0.11 + gold * 0.17, median);
          float lane = exp(-pow(abs((bd - 8.0) / max(0.18, fpS * 0.6)), 2.0)) * (1.0 - smoothstep(0.5, 1.8, fpS));
          bcol += vec3(0.06, 0.055, 0.04) * lane;
          col = mix(col, bcol, mask);
          col += gold * 0.10 * exp(-pow(abs((bd - 19.0) / 4.0), 2.0)) * (1.0 - mask);
        }

        // ---- square around the clock tower, with its skating rink
        vec2 cp = p - vec2(${f(CLOCK.x)}, ${f(CLOCK.z)});
        float dc = length(cp);
        if (dc < ${f(CLOCK.plaza + 2)}) {
          float m = band(dc, ${f(CLOCK.plaza)}, fpS);
          vec3 pav = snowAlb * moonAmb * (0.8 + 0.4 * n2.r);
          float rings = smoothstep(0.35, 0.5, abs(fract(dc / 7.0) - 0.5)) * (1.0 - smoothstep(1.0, 3.5, fp));
          pav *= 1.0 - 0.30 * rings;
          pav += vec3(1.0, 0.55, 0.20) * (0.30 * exp(-dc / 24.0) + 0.05);
          vec2 rk = cp - vec2(21.0, 29.0);
          vec2 rq = abs(rk) - vec2(13.0, 7.0);
          float sd = length(max(rq, 0.0)) + min(max(rq.x, rq.y), 0.0) - 5.0;
          if (sd < 3.0) {
            vec3 rink = vec3(0.20, 0.38, 0.62) * (0.8 + 0.5 * texture2D(uNoise, rk / 19.0).g);
            for (int i = 0; i < 14; i++) {
              float fi = float(i);
              float a = uTime * (0.22 + 0.10 * hash11(fi)) * (hash11(fi + 3.0) > 0.2 ? 1.0 : -1.0) + fi * 2.4;
              vec2 sp = vec2(cos(a) * (6.0 + 9.0 * hash11(fi + 7.0)), sin(a + 0.4 * sin(uTime * 0.6 + fi)) * (3.0 + 6.0 * hash11(fi + 11.0)));
              float r = max(0.55, fp * 0.6);
              float dk = exp(-dot(rk - sp, rk - sp) / (r * r));
              rink = mix(rink, vec3(0.02, 0.01, 0.02) + 0.08 * hash32(vec2(fi, 3.0)), dk * 0.9);
            }
            float board = exp(-pow(abs(sd / max(0.6, fp)), 2.0));
            pav = mix(pav, rink, band(sd, 0.0, fpS));
            pav += vec3(1.0, 0.72, 0.36) * board * 0.55;
          }
          col = mix(col, pav, m);
        }

        // ---- distant carpet of lights out to the hills
        float farW = smoothstep(950.0, 1500.0, length(p));
        if (farW > 0.0) {
          float cluster = smoothstep(0.38, 0.72, n1.r * 0.7 + n1.g * 0.3);
          vec2 c = floor(p / 13.0);
          vec3 h = hash32(c);
          vec2 cf = fract(p / 13.0) - 0.5 - (h.xy - 0.5) * 0.6;
          float r = max(0.13, fp / 22.0);
          float on = step(1.0 - 0.34 * cluster - 0.03, h.z);
          float dots = exp(-dot(cf, cf) / (r * r)) * on * min(1.0, 0.0169 / (r * r));
          float avg = (0.34 * cluster + 0.03) * 0.052;
          float lv = mix(dots, avg, smoothstep(6.0, 18.0, fp));
          vec3 lc = h.x < 0.72 ? sodium : h.x < 0.92 ? gold : vec3(0.7, 0.82, 1.0);
          lc = mix(lc, mix(sodium, gold, 0.4), smoothstep(6.0, 18.0, fp));
          col += lc * lv * 3.2 * farW;
          // a few long lit roads running out into the dark
          float rd1 = abs(sx) + step(0.5, majX) * 0.0 + (1.0 - majX) * 1000.0;
          float rd2 = abs(sz) + (1.0 - majZ) * 1000.0;
          col += sodium * 0.13 * farW * max(band(rd1, 6.0, fp), band(rd2, 6.0, fp));
        }

        // ---- fireworks on the snow
        col += burstLight(vW, vec3(0.0, 1.0, 0.0)) * snowAlb * 0.30 * (1.0 - 0.75 * street);

        // ---- the frozen river
        float rz = riverZ(p.x);
        float hw = riverHalf(p.x);
        float slope = (riverZ(p.x + 4.0) - riverZ(p.x - 4.0)) / 8.0;
        float rd = (abs(p.y - rz) - hw) / sqrt(1.0 + slope * slope);
        if (rd < 14.0) {
          float water = clamp(-rd / max(fpS, 0.02) + 0.5, 0.0, 1.0);
          // stone quays with a warm wash from their lamps
          float quay = clamp((9.0 - rd) / max(fpS, 0.02) + 0.5, 0.0, 1.0) * (1.0 - water);
          col = mix(col, vec3(0.030, 0.030, 0.040) + gold * 0.085 * exp(-pow(abs((rd - 4.0) / 3.0), 2.0)), quay);
          if (water > 0.0) {
            vec3 V = normalize(cameraPosition - vW);
            vec2 dir = toP / max(dist, 1.0);
            vec2 lat = vec2(-dir.y, dir.x);
            float elev = max(cameraPosition.y - vW.y, 1.0) / max(dist, 1.0);
            vec4 rip = texture2D(uNoise, p / 47.0 + vec2(uTime * 0.0021, 0.0));
            vec4 rip2 = texture2D(uNoise, p / 11.0 - vec2(0.0, uTime * 0.006));
            vec2 pj = p + lat * ((rip.g - 0.5) * 9.0 + (rip2.b - 0.5) * 2.6);
            vec3 refl = vec3(0.0);
            for (int i = 0; i < 10; i++) {
              float fi = float(i);
              float s = 4.0 + fi * fi * 2.3 + (rip2.g - 0.5) * 9.0;
              float h = s * elev;
              vec2 uv = (pj + dir * s + EXT) / (2.0 * EXT);
              vec4 g = textureLod(uGlow, uv, 0.0);
              refl += g.rgb * smoothstep(h * 0.75 - 6.0, h + 7.0, g.a * 255.0) * (1.0 - fi / 12.0);
            }
            vec2 bu = vec2(dot(p, lat) / 130.0, dot(p, dir) / 19.0 + uTime * 0.012);
            float breaks = texture2D(uNoise, bu).g;
            refl *= 0.20 * (0.15 + 1.9 * smoothstep(0.34, 0.72, breaks));
            // lamps of the far bank drawn out into wavering columns
            float bankZ = rz + sign(dir.y) * (hw + 3.0);
            float t = abs(dir.y) > 0.12 ? (bankZ - p.y) / dir.y : -1.0;
            if (t > 0.0 && t < 170.0) {
              float bx = pj.x + dir.x * t + (rip2.r - 0.5) * 2.2;
              float ld = abs(mod(bx + 1700.0 + 10.5, 21.0) - 10.5);
              float w = 1.1 + fpA * 0.8;
              refl += (dir.y < 0.0 ? gold : sodium) * exp(-ld * ld / (w * w)) * exp(-t / 55.0) * (0.45 + 1.1 * smoothstep(0.4, 0.65, breaks));
            }
            // fireworks leave long bright columns on the ice
            vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0));
            vec2 rh = normalize(R.xz);
            for (int i = 0; i < 4; i++) {
              vec3 L = normalize(uBurstPos[i] - vW);
              vec2 lh = normalize(L.xz);
              float dAz = rh.x * lh.y - rh.y * lh.x + (rip.r - 0.5) * 0.035 + (rip2.b - 0.5) * 0.015;
              float dEl = R.y - L.y;
              float facing = step(0.0, dot(rh, lh));
              refl += uBurstCol[i] * facing * exp(-dAz * dAz * 2600.0 - dEl * dEl * 16.0) * (0.2 + 1.3 * smoothstep(0.35, 0.7, breaks));
            }
            float fres = 0.10 + 0.90 * pow(1.0 - max(V.y, 0.0), 4.0);
            vec3 ice = vec3(0.0035, 0.0075, 0.0180) + skyGradient(R) * (0.22 + fres * 0.65) + refl;
            ice += vec3(0.20, 0.27, 0.45) * pow(max(dot(R, MOON_DIR), 0.0), 90.0) * (0.3 + rip2.g);
            // drifted snow and pressure cracks
            float drift = smoothstep(0.60, 0.74, texture2D(uNoise, p / 170.0).g * 0.62 + rip.r * 0.38);
            ice = mix(ice, snowAlb * moonAmb * 0.95 + glow * 0.02, drift * 0.82);
            vec4 ck = texture2D(uNoise, p / 95.0);
            float crack = (1.0 - smoothstep(0.0, 0.018 + fp * 0.004, abs(ck.r - 0.5))) * (1.0 - smoothstep(0.8, 3.0, fp));
            ice += vec3(0.025, 0.035, 0.060) * crack * (1.0 - drift);
            col = mix(col, ice, water);
          }
        }

        col = applyHaze(col, vW);
        col *= 1.0 + (hash12(gl_FragCoord.xy) - 0.5) * 0.04;
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
  });
  const g = new THREE.RingGeometry(0.1, 3750, 120, 14).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.y = GROUND_Y;
  mesh.name = 'ground';
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

export function hillHeight(a: number): number {
  const n =
    0.55 * Math.sin(a * 3 + 1.1) + 0.32 * Math.sin(a * 7 + 4.2) + 0.2 * Math.sin(a * 13 + 0.3) + 0.11 * Math.sin(a * 29 + 2.0) + 0.05 * Math.sin(a * 61);
  return 108 + 100 * n;
}

function createHills(shared: Shared) {
  const SEG = 480;
  const rows: [number, number][] = [[2380, 0], [2620, 0.28], [2850, 0.72], [3060, 1.0], [3300, 0.7], [3600, 0]];
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    for (let r = 0; r < rows.length; r++) {
      const wob = 1 + 0.028 * Math.sin(a * 11 + r * 1.7) + 0.014 * Math.sin(a * 37 + r);
      const rad = rows[r][0] * wob;
      const h = rows[r][1] * hillHeight(a + r * 0.013) * (1 + 0.06 * Math.sin(a * 97 + r * 2.0));
      pos.push(Math.cos(a) * rad, GROUND_Y + h, Math.sin(a) * rad);
    }
  }
  const n = rows.length;
  for (let i = 0; i < SEG; i++) {
    for (let r = 0; r < n - 1; r++) {
      const a = i * n + r, b = a + n;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uNoise: shared.uNoise, uFlash: shared.uFlash },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      varying vec3 vW, vN;
      void main() {
        vW = position;
        vN = normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      uniform sampler2D uNoise;
      varying vec3 vW, vN;
      ${HASH}
      ${SKY}
      ${HAZE}
      void main() {
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        vec4 t = texture2D(uNoise, vW.xz / 340.0);
        vec4 t2 = texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 3.0) / 120.0);
        float forest = smoothstep(0.46, 0.62, t.r * 0.65 + t2.g * 0.35);
        vec3 col = mix(vec3(0.54, 0.62, 0.80), vec3(0.04, 0.07, 0.10), forest) * vec3(0.040, 0.058, 0.115);
        col *= 0.75 + 0.5 * max(dot(n, MOON_DIR), 0.0) + 0.3 * t2.r;
        // farmsteads and villages
        vec2 c = floor(vec2(atan(vW.z, vW.x) * 3000.0, vW.y * 2.2 + length(vW.xz) * 0.35) / 17.0);
        vec3 h = hash32(c);
        vec2 cf = fract(vec2(atan(vW.z, vW.x) * 3000.0, vW.y * 2.2 + length(vW.xz) * 0.35) / 17.0) - 0.5 - (h.xy - 0.5) * 0.6;
        float village = smoothstep(0.55, 0.8, t.g);
        col += vec3(1.0, 0.56, 0.20) * exp(-dot(cf, cf) * 34.0) * step(1.0 - 0.22 * village - 0.004, h.z) * 1.5 * step(vW.y, ${f(GROUND_Y + 120)});
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'hills';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

export function createGroundAndHills(shared: Shared, glow: THREE.Texture): THREE.Object3D[] {
  return [createGround(shared, glow), createHills(shared)];
}
