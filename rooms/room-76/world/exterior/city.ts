// The instanced metropolis: tiered buildings with shader drawn windows, snowy
// roofs, spires, water tanks, strings of bulbs and blinking beacons.
import * as THREE from 'three';
import { GROUND_Y } from './constants';
import type { CityPlan, RoofItem } from './cityLayout';
import { BURST_LIGHT, f, HASH, HAZE, LOG_F, LOG_FPARS, LOG_V, LOG_VPARS, SKY } from './glsl';
import type { Shared } from './shared';

/** Box filtered periodic pulse: windows never shimmer, they melt into their average. */
export const PULSE = /* glsl */ `
float pulseInt(float x, float a, float w) { return floor(x) * w + clamp(fract(x) - a, 0.0, w); }
float pulse(float x, float a, float w, float fw) {
  fw = max(fw, 1e-4);
  return (pulseInt(x + fw * 0.5, a, w) - pulseInt(x - fw * 0.5, a, w)) / fw;
}
`;

function createBuildings(plan: CityPlan, shared: Shared) {
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  const index = Array.from(box.index!.array);
  index.splice(18, 6); // no bottom faces
  g.setIndex(index);
  g.setAttribute('position', box.attributes.position);
  g.setAttribute('normal', box.attributes.normal);
  const n = plan.tiers.length;
  const pos = new Float32Array(n * 3);
  const size = new Float32Array(n * 3);
  const rot = new Float32Array(n);
  const data = new Float32Array(n * 4);
  const accent = new Float32Array(n * 4);
  plan.tiers.forEach((t, i) => {
    pos.set([t.x, GROUND_Y + t.y0, t.z], i * 3);
    size.set([t.w, t.h, t.d], i * 3);
    rot[i] = t.rot;
    data.set([t.seed, t.style, t.lit, 0], i * 4);
    accent.set(t.accent, i * 4);
  });
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3));
  g.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 3));
  g.setAttribute('iRot', new THREE.InstancedBufferAttribute(rot, 1));
  g.setAttribute('iData', new THREE.InstancedBufferAttribute(data, 4));
  g.setAttribute('iAccent', new THREE.InstancedBufferAttribute(accent, 4));
  g.instanceCount = n;

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uFlash: shared.uFlash,
      uBurstPos: shared.uBurstPos,
      uBurstCol: shared.uBurstCol,
      uCelebrate: shared.uCelebrate,
    },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      attribute vec3 iPos, iSize;
      attribute float iRot;
      attribute vec4 iData, iAccent;
      varying vec3 vW, vN;
      varying vec3 vFace;
      varying vec4 vInfo;
      varying vec3 vLit;
      varying vec4 vAccent;
      void main() {
        vec3 lp = position * iSize;
        float c = cos(iRot), s = sin(iRot);
        vec3 wp = vec3(c * lp.x + s * lp.z, lp.y, -s * lp.x + c * lp.z) + iPos;
        vec3 nn = vec3(c * normal.x + s * normal.z, normal.y, -s * normal.x + c * normal.z);
        float fw, u, face;
        if (abs(normal.x) > 0.5) { u = -lp.z * normal.x; fw = iSize.z; face = normal.x > 0.0 ? 1.0 : 2.0; }
        else if (abs(normal.z) > 0.5) { u = lp.x * normal.z; fw = iSize.x; face = normal.z > 0.0 ? 3.0 : 4.0; }
        else { u = lp.x; fw = iSize.x; face = 0.0; }
        vFace = vec3(u, wp.y - (${f(GROUND_Y)}), iSize.y - lp.y);
        if (face == 0.0) vFace = vec3(lp.x, lp.z, iSize.z);
        vInfo = vec4(fw, face, iData.x, iData.y);
        vLit = vec3(iData.z, lp.y, iData.x + face * 13.37);
        vAccent = iAccent;
        vW = wp;
        vN = nn;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      uniform float uTime, uCelebrate;
      varying vec3 vW, vN;
      varying vec3 vFace;
      varying vec4 vInfo;
      varying vec3 vLit;
      varying vec4 vAccent;
      ${HASH}
      ${SKY}
      ${HAZE}
      ${BURST_LIGHT}
      ${PULSE}
      const vec3 KEY = vec3(-0.452, 0.623, 0.638);

      void main() {
        vec3 n = normalize(vN);
        float seed = vInfo.z;
        float style = vInfo.w;
        vec3 col;
        float mt = hash11(seed * 3.31);
        vec3 alb = mt < 0.3 ? vec3(0.17, 0.085, 0.062) : mt < 0.55 ? vec3(0.235, 0.195, 0.150)
                 : mt < 0.8 ? vec3(0.085, 0.100, 0.130) : vec3(0.140, 0.125, 0.110);
        if (style > 1.5 && style < 2.5) alb = vec3(0.045, 0.068, 0.105);

        if (n.y > 0.5) {
          // roof: moonlit snow inside a dark parapet, with plant rooms and skylights
          vec2 r = vFace.xy;
          vec2 hs = vec2(vInfo.x, vFace.z) * 0.5;
          float edge = min(hs.x - abs(r.x), hs.y - abs(r.y));
          float fw = max(fwidth(edge), 0.02);
          float drift = (hash12(floor(r * 0.45 + seed)) * 0.13 + 0.87) * (0.82 + 0.3 * hash12(floor(r * 0.11 + seed * 5.0)));
          vec3 light = vec3(0.070, 0.092, 0.160) + vec3(0.100, 0.130, 0.230) * KEY.y;
          // every roof wears its snow differently: deep, patchy or mostly swept
          float kind = hash11(seed * 9.17);
          float patchy = smoothstep(0.35, 0.75, hash12(floor(r * 0.21 + seed * 3.0)) * 0.6 + hash12(floor(r * 0.9)) * 0.4);
          float cover = kind < 0.6 ? 1.0 : kind < 0.82 ? mix(0.35, 1.0, patchy) : 0.22 + 0.2 * patchy;
          col = mix(vec3(0.085, 0.078, 0.085), vec3(0.54, 0.59, 0.70) * drift, cover) * light * 0.94;
          col *= 1.0 - 0.34 * (1.0 - smoothstep(0.75, 2.4, edge));
          vec2 cell = floor(r / 4.6);
          float h = hash12(cell + seed * 1.7);
          vec2 cf = abs(fract(r / 4.6) - 0.5);
          float cellFade = 1.0 - smoothstep(0.6, 2.2, fw);
          if (h > 0.80 && edge > 2.2) col *= 1.0 - 0.62 * cellFade * step(max(cf.x, cf.y), 0.34);
          if (h < 0.035 && edge > 2.0) col += vec3(0.9, 0.5, 0.18) * cellFade * step(max(cf.x, cf.y * 1.6), 0.3);
          float rim = 1.0 - smoothstep(0.75 - fw, 0.75 + fw, edge);
          col = mix(col, alb * light * 0.9 + vec3(0.02, 0.025, 0.04), rim);
          col += burstLight(vW, n) * col * 2.2;
          col += vAccent.rgb * vAccent.a * 0.10 * (0.4 + rim);
        } else {
          // MSAA can extrapolate varyings far outside a sliver triangle: clamp what feeds exp()
          float u = vFace.x, v = max(vFace.y, 0.0), top = max(vFace.z, 0.0);
          float fwid = vInfo.x;
          float cw, fh, wx, wy, ay;
          if (style < 0.5) { cw = 3.1; fh = 3.4; wx = 0.44; wy = 0.54; ay = 0.24; }
          else if (style < 1.5) { cw = 2.6; fh = 3.6; wx = 0.50; wy = 0.72; ay = 0.15; }
          else if (style < 2.5) { cw = 1.9; fh = 3.9; wx = 0.90; wy = 0.48; ay = 0.28; }
          else { cw = 4.3; fh = 4.4; wx = 0.66; wy = 0.60; ay = 0.20; }
          float ax = (1.0 - wx) * 0.5;
          float margin = 0.8;
          float cols = max(1.0, floor((fwid - 2.0 * margin) / cw));
          float cellW = (fwid - 2.0 * margin) / cols;
          float cx = (u + fwid * 0.5 - margin) / cellW;
          float cy = v / fh;
          float dx = max(fwidth(cx), 1e-4), dy = max(fwidth(cy), 1e-4);
          float inX = clamp(cx / dx + 0.5, 0.0, 1.0) * clamp((cols - cx) / dx + 0.5, 0.0, 1.0);
          float topFw = max(fwidth(top), 1e-3);
          float inY = clamp((top - 1.5) / topFw + 0.5, 0.0, 1.0);
          float cov = pulse(cx, ax, wx, dx) * pulse(cy, ay, wy, dy) * inX * inY;

          vec2 cell = vec2(floor(cx), floor(cy));
          float office = step(1.5, style) * step(style, 2.5);
          float p = vLit.x + uCelebrate * 0.16;
          float floorR = hash12(vec2(cell.y, vLit.z * 7.13));
          float pFloor = office > 0.5 ? step(floorR, p * 1.15) * 0.82 + 0.035 : p * (0.45 + 1.1 * floorR);
          float h = hash12(cell + vec2(vLit.z * 17.0, seed * 3.7));
          float grp = hash12(floor(cell / vec2(3.0, 1.0)) + vLit.z * 5.1);
          float lit = step(mix(h, grp, office > 0.5 ? 0.75 : 0.22), pFloor);

          vec3 h3 = hash32(cell + vec2(vLit.z * 3.1, seed * 11.0));
          float tone = hash11(seed * 1.7);
          vec3 warm = mix(vec3(1.0, 0.45, 0.13), vec3(1.0, 0.70, 0.36), h3.x);
          vec3 cool = mix(vec3(0.50, 0.70, 1.0), vec3(0.92, 0.95, 1.0), h3.x);
          bool coolB = office > 0.5 && tone < 0.55;
          vec3 wc = coolB ? cool : (h3.y < 0.07 ? cool : warm);
          if (h3.z > 0.978) wc = h3.x < 0.5 ? vec3(1.0, 0.09, 0.06) : vec3(0.10, 0.85, 0.32);
          float br = 0.20 + 1.35 * h3.z * h3.z + step(0.992, h3.x) * 1.6;

          float big = max(dx, dy);
          float detail = 1.0 - smoothstep(0.035, 0.11, big);
          if (detail > 0.0) {
            vec2 wf = vec2((fract(cx) - ax) / wx, (fract(cy) - ay) / wy);
            float blind = step(h3.y, 0.45) * smoothstep(0.02, -0.02, (1.0 - wf.y) - h3.x * 0.55);
            float curtain = step(0.55, h3.x) * max(smoothstep(0.26, 0.20, wf.x), smoothstep(0.74, 0.80, wf.x));
            float bars = max(smoothstep(0.035, 0.012, abs(wf.x - 0.5)), smoothstep(0.03, 0.01, abs(wf.y - 0.66)));
            float lampGlow = exp(-dot(wf - vec2(h3.z, 0.3), wf - vec2(h3.z, 0.3)) * 7.0);
            float inner = (0.72 + 0.42 * wf.y + 0.55 * lampGlow) * (1.0 - 0.6 * blind) * (1.0 - 0.5 * curtain) * (1.0 - 0.72 * bars);
            br *= mix(1.0, inner, detail);
          }

          vec3 litCol = wc * br * lit;
          vec3 avgTint = coolB ? vec3(0.72, 0.83, 1.0) : vec3(1.0, 0.60, 0.26);
          float fadeX = smoothstep(0.30, 0.85, dx);
          float fadeY = smoothstep(0.30, 0.85, dy);
          vec3 avgCol = avgTint * 0.62 * mix(clamp(pFloor, 0.0, 1.0), clamp(p, 0.0, 1.0), fadeY);
          vec3 winCol = mix(litCol, avgCol, max(fadeX, fadeY));

          // stone, lit by the moon, the sky and the streets below
          if (style > 0.5 && style < 1.5) alb *= 0.82 + 0.55 * pulse(cx, -0.13, 0.26, dx) * inX;
          if (style < 0.5) alb *= 0.9 + 0.3 * pulse(cy, 0.0, 0.07, dy);
          vec3 light = vec3(0.058, 0.074, 0.128) + vec3(0.190, 0.235, 0.400) * max(dot(n, KEY), 0.0)
                     + vec3(0.110, 0.140, 0.240) * max(dot(n, MOON_DIR), 0.0);
          light += vec3(0.62, 0.29, 0.085) * exp(-v / 14.0);
          col = alb * light + alb * burstLight(vW, n) * 1.6;
          // crown floodlights washing up from each setback
          if (vAccent.a > 0.0) {
            float wash = 1.9 * exp(-max(vLit.y, 0.0) / 8.0) + 0.55 * exp(-top / 6.0) + 0.10;
            float fins = 0.65 + 0.35 * pulse(cx, -0.2, 0.4, dx);
            col += vAccent.rgb * vAccent.a * (alb + 0.085) * wash * fins * 1.35;
          }
          // dark glass mirrors a little sky
          vec3 V = normalize(cameraPosition - vW);
          vec3 R = reflect(-V, n);
          vec3 glass = vec3(0.006, 0.010, 0.022) + skyGradient(R) * 0.30 + vec3(0.5, 0.55, 0.7) * pow(max(dot(R, MOON_DIR), 0.0), 60.0) * 0.5;
          glass += burstLight(vW, n) * 0.10;
          vec3 pane = glass * (1.0 - max(fadeX, fadeY) * 0.5) + winCol;
          col = mix(col, pane, cov);
          // cornice and the line of snow on it
          float snowLine = 1.0 - smoothstep(0.38 - topFw, 0.38 + topFw, top);
          col = mix(col, vec3(0.085, 0.108, 0.175) + vAccent.rgb * vAccent.a * 0.12, snowLine);
          float cornice = (1.0 - smoothstep(1.25 - topFw, 1.25 + topFw, top)) * (1.0 - snowLine);
          col += alb * cornice * (0.14 + vAccent.a * vAccent.rgb * 1.1);
        }
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'buildings';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

function roofBase(kind: RoofItem['kind']): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  if (kind === 'pyramid') g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true, Math.PI / 4).translate(0, 0.5, 0);
  else if (kind === 'spire') g = new THREE.ConeGeometry(0.5, 1, 6, 1, true).translate(0, 0.5, 0);
  else if (kind === 'dome') g = new THREE.SphereGeometry(0.5, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 2, 1);
  else {
    // wooden water tank on legs
    const parts = [
      new THREE.CylinderGeometry(0.42, 0.42, 0.45, 12, 1, true).translate(0, 0.55, 0),
      new THREE.ConeGeometry(0.47, 0.24, 12, 1, true).translate(0, 0.89, 0),
      new THREE.BoxGeometry(0.06, 0.34, 0.06).translate(0.3, 0.17, 0.3),
      new THREE.BoxGeometry(0.06, 0.34, 0.06).translate(-0.3, 0.17, 0.3),
      new THREE.BoxGeometry(0.06, 0.34, 0.06).translate(0.3, 0.17, -0.3),
      new THREE.BoxGeometry(0.06, 0.34, 0.06).translate(-0.3, 0.17, -0.3),
    ].map((p) => p.toNonIndexed());
    const pos: number[] = [];
    for (const p of parts) {
      pos.push(...(p.attributes.position.array as Float32Array));
      p.dispose();
    }
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }
  if (kind === 'dome') return g;
  const flat = g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  return flat;
}

function createRoofs(plan: CityPlan, shared: Shared) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uFlash: shared.uFlash, uBurstPos: shared.uBurstPos, uBurstCol: shared.uBurstCol },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      attribute vec3 iPos, iSize;
      attribute float iRot, iMat;
      attribute vec4 iAccent;
      varying vec3 vW, vN, vL;
      varying float vMat;
      varying vec4 vAccent;
      void main() {
        vec3 lp = position * iSize;
        float c = cos(iRot), s = sin(iRot);
        vec3 wp = vec3(c * lp.x + s * lp.z, lp.y, -s * lp.x + c * lp.z) + iPos;
        vec3 nn = normalize(normal / iSize);
        vN = vec3(c * nn.x + s * nn.z, nn.y, -s * nn.x + c * nn.z);
        vW = wp;
        vL = vec3(position.x, lp.y, position.z);
        vMat = iMat;
        vAccent = iAccent;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      varying vec3 vW, vN, vL;
      varying float vMat;
      varying vec4 vAccent;
      ${HASH}
      ${SKY}
      ${HAZE}
      ${BURST_LIGHT}
      const vec3 KEY = vec3(-0.452, 0.623, 0.638);
      void main() {
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        vec3 alb = vMat < 0.5 ? vec3(0.085, 0.245, 0.195) : vMat < 1.5 ? vec3(0.56, 0.37, 0.10)
                 : vMat < 2.5 ? vec3(0.060, 0.068, 0.095) : vMat < 3.5 ? vec3(0.09, 0.085, 0.09) : vec3(0.15, 0.085, 0.05);
        vec3 light = vec3(0.075, 0.098, 0.165) + vec3(0.22, 0.27, 0.45) * max(dot(n, KEY), 0.0);
        vec3 col = alb * light;
        // standing seams and snow clinging to the slopes
        float seam = sin((vL.x - vL.z) * 62.0);
        float sfw = fwidth((vL.x - vL.z) * 62.0);
        col *= 1.0 - 0.22 * step(0.55, seam) * (1.0 - smoothstep(0.8, 2.4, sfw));
        if (vMat < 3.5 || vMat > 3.5) {
          float clump = hash12(floor(vW.xz * 0.55) + floor(vW.y * 0.7));
          float snow = smoothstep(0.35, 0.95, n.y + (clump - 0.5) * 0.4) * (vMat == 3.0 ? 0.0 : 0.8);
          col = mix(col, vec3(0.55, 0.62, 0.78) * light, snow);
        }
        vec3 V = normalize(cameraPosition - vW);
        col += alb * pow(max(dot(reflect(-V, n), KEY), 0.0), 18.0) * (vMat == 1.0 || vMat == 3.0 ? 1.6 : 0.3);
        float wash = 0.55 + 1.6 * exp(-vL.y / 6.0);
        col += vAccent.rgb * vAccent.a * (alb + 0.06) * wash * (vMat == 1.0 ? 1.8 : 1.1);
        col += alb * burstLight(vW, n) * 2.0;
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
    side: THREE.DoubleSide,
  });
  const meshes: THREE.Mesh[] = [];
  for (const kind of ['pyramid', 'spire', 'dome', 'tank'] as const) {
    const items = plan.roofs.filter((r) => r.kind === kind);
    if (!items.length) continue;
    const base = roofBase(kind);
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(base.index);
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('normal', base.attributes.normal);
    const n = items.length;
    const pos = new Float32Array(n * 3), size = new Float32Array(n * 3);
    const rot = new Float32Array(n), m = new Float32Array(n), acc = new Float32Array(n * 4);
    items.forEach((r, i) => {
      pos.set([r.x, r.y, r.z], i * 3);
      size.set([r.w, r.h, r.d], i * 3);
      rot[i] = r.rot;
      m[i] = r.mat;
      acc.set(r.accent, i * 4);
    });
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3));
    g.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 3));
    g.setAttribute('iRot', new THREE.InstancedBufferAttribute(rot, 1));
    g.setAttribute('iMat', new THREE.InstancedBufferAttribute(m, 1));
    g.setAttribute('iAccent', new THREE.InstancedBufferAttribute(acc, 4));
    g.instanceCount = n;
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = `roofs-${kind}`;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    meshes.push(mesh);
  }
  return meshes;
}

export function createCity(plan: CityPlan, shared: Shared): THREE.Object3D[] {
  return [createBuildings(plan, shared), ...createRoofs(plan, shared)];
}
