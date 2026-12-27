// Quiet signs of a living night: searchlights, paper sky lanterns, a lit
// airship, a high aeroplane and the odd shooting star.
import * as THREE from 'three';
import { GROUND_Y } from './constants';
import { FAR_PLANE, FAR_PLANE_FRAG, HAZE, LOG_F, LOG_FPARS, LOG_V, LOG_VPARS, SKY } from './glsl';
import type { Shared } from './shared';
import { canvas2d, mulberry32 } from './util';

function searchlights(shared: Shared) {
  const bases: [number, number, number, number][] = [
    [265, -122, -520, 0.0], [-380, -128, -430, 2.1], [-150, -135, -820, 4.3], [520, -110, -90, 1.0],
  ];
  const geo = new THREE.CylinderGeometry(26, 1.6, 760, 24, 1, true).translate(0, 380, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uFlash: shared.uFlash },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      varying vec3 vW, vN;
      varying float vH;
      void main() {
        vH = position.y / 760.0;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vN = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * wp;
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      uniform float uTime;
      varying vec3 vW, vN;
      varying float vH;
      void main() {
        vec3 V = normalize(cameraPosition - vW);
        float facing = abs(dot(normalize(vN), V));
        float soft = pow(clamp(facing, 0.0, 1.0), 3.0);
        float fade = pow(max(1.0 - vH, 0.0), 1.6) * smoothstep(0.0, 0.02, vH);
        float dust = 0.85 + 0.15 * sin(vH * 90.0 - uTime * 1.3);
        gl_FragColor = vec4(vec3(0.50, 0.62, 0.92) * soft * fade * dust * 0.075, 1.0);
        ${LOG_F}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const meshes = bases.map(([x, y, z, ph]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.userData.phase = ph;
    m.frustumCulled = false;
    m.renderOrder = -13;
    m.name = 'searchlight';
    return m;
  });
  const update = (t: number, story: number) => {
    // at midnight the beams swing up and cross
    const party = story >= 0 && story < 90 ? 1 : 0;
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      const p = m.userData.phase as number;
      const k = party ? 2.4 : 1;
      m.rotation.z = Math.sin(t * 0.11 * k + p) * 0.46;
      m.rotation.x = Math.sin(t * 0.083 * k + p * 1.7) * 0.30;
    }
  };
  return { meshes, update };
}

function lanterns(shared: Shared) {
  const rnd = mulberry32(404);
  const profile = [[0.02, -0.02], [0.34, 0.02], [0.47, 0.35], [0.55, 0.85], [0.50, 1.15], [0.30, 1.32], [0.0, 1.36]];
  const base = new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(p[0], p[1])), 14);
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(base.index);
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('normal', base.attributes.normal);
  const N = 46;
  const a = new Float32Array(N * 4), b = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    let x: number, z: number;
    if (i < 8) {
      // a few drift right past the balcony
      x = (rnd() - 0.5) * 70;
      z = -20 - rnd() * 40;
      if (Math.abs(x) < 16) x += x < 0 ? -16 : 16;
    } else {
      // a little flock released from the square, and others over the city
      const flock = i < 24;
      const az = ((flock ? -8 + rnd() * 30 : (rnd() - 0.5) * 220) * Math.PI) / 180;
      const d = flock ? 210 + rnd() * 110 : 130 + rnd() * 380;
      x = Math.sin(az) * d;
      z = -Math.cos(az) * d;
    }
    a.set([x, z, 1.1 + rnd() * 1.6, rnd()], i * 4);
    b.set([rnd(), rnd(), rnd(), i < 8 ? 0.9 : 1.6 + rnd() * 0.8], i * 4);
  }
  g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4));
  g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4));
  g.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uFlash: shared.uFlash, uGravity: shared.uGravity },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      attribute vec4 iA, iB;
      uniform float uTime;
      varying vec3 vW, vN;
      varying vec3 vInfo;
      void main() {
        float span = 330.0;
        float t = fract(uTime * iA.z / span + iA.w);
        vec3 c = vec3(iA.x, ${GROUND_Y.toFixed(1)} + 20.0 + t * span, iA.y);
        c.x += t * (30.0 + 50.0 * iB.x) + sin(uTime * 0.21 + iB.y * 30.0) * 3.0;
        c.z += sin(uTime * 0.17 + iB.z * 20.0) * 3.0;
        float life = smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.88, t);
        vec3 p = position * iB.w * life;
        float sway = sin(uTime * 0.8 + iB.x * 20.0) * 0.12;
        p.x += p.y * sway;
        vec3 wp = c + p;
        vW = wp;
        vN = normal;
        vInfo = vec3(position.y / 1.36, atan(position.z, position.x), iB.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      uniform float uTime;
      varying vec3 vW, vN, vInfo;
      ${SKY}
      ${HAZE}
      void main() {
        float h = vInfo.x;
        float flick = 0.88 + 0.12 * sin(uTime * 9.0 + vInfo.z * 50.0) * sin(uTime * 5.3 + vInfo.z * 13.0);
        vec3 V = normalize(cameraPosition - vW);
        float body = 0.55 + 0.45 * abs(dot(normalize(vN), V));
        vec3 col = mix(vec3(1.0, 0.50, 0.11) * 3.0, vec3(1.0, 0.20, 0.04) * 0.75, smoothstep(0.05, 0.95, h)) * body * flick;
        col *= 0.86 + 0.14 * smoothstep(0.0, 0.25, abs(sin(vInfo.y * 4.0)));
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'sky-lanterns';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

function airship(shared: Shared, year: number) {
  const group = new THREE.Group();
  group.name = 'airship';
  group.scale.setScalar(1.65);
  const hullMat = new THREE.ShaderMaterial({
    uniforms: { uFlash: shared.uFlash },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      varying vec3 vW, vN, vL;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vL = position;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      varying vec3 vW, vN, vL;
      ${SKY}
      ${HAZE}
      void main() {
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        vec3 alb = vec3(0.34, 0.36, 0.42);
        vec3 light = vec3(0.075, 0.095, 0.165) + vec3(0.30, 0.34, 0.50) * pow(max(dot(n, MOON_DIR), 0.0), 1.0)
                   + vec3(0.55, 0.27, 0.10) * max(-n.y, 0.0);
        vec3 col = alb * light;
        col *= 0.90 + 0.10 * smoothstep(0.02, 0.10, abs(fract(vL.x / 6.0) - 0.5));
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
    side: THREE.DoubleSide,
  });
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24).scale(30, 8.6, 8.6), hullMat);
  group.add(hull);
  const finShape = new THREE.Shape();
  finShape.moveTo(-31, 0);
  finShape.lineTo(-33, 10);
  finShape.lineTo(-25, 9);
  finShape.lineTo(-18, 2);
  finShape.closePath();
  const fin = new THREE.ShapeGeometry(finShape);
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(fin, hullMat);
    m.rotation.x = (i * Math.PI) / 2 + Math.PI / 4;
    group.add(m);
  }
  const gondola = new THREE.Mesh(new THREE.BoxGeometry(11, 2.6, 3.4), hullMat);
  gondola.position.set(2, -9.4, 0);
  group.add(gondola);

  // a marquee of bulbs along the flank, scrolling its greeting
  const text = `HAPPY NEW YEAR   \u2726   SEE YOU IN ${year}   \u2726   `;
  const TH = 32;
  const measure = canvas2d(16, 16);
  measure.g.font = 'bold 26px "Helvetica Neue", Arial, sans-serif';
  const TW = Math.ceil(measure.g.measureText(text).width) + 4;
  const { c, g } = canvas2d(TW, TH);
  g.fillStyle = '#000';
  g.fillRect(0, 0, TW, TH);
  g.fillStyle = '#fff';
  g.font = 'bold 26px "Helvetica Neue", Arial, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(text, 2, TH / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  const signMat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: tex }, uTime: shared.uTime, uDots: { value: new THREE.Vector2(TW, TH) }, uFlash: shared.uFlash },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      uniform sampler2D uMap;
      uniform float uTime;
      uniform vec2 uDots;
      varying vec2 vUv;
      void main() {
        const float COLS = 190.0;
        vec2 cell = vec2(vUv.x * COLS, vUv.y * uDots.y);
        vec2 st = vec2((floor(cell.x) + floor(uTime * 22.0) + 0.5) / uDots.x, (floor(cell.y) + 0.5) / uDots.y);
        float on = step(0.45, textureLod(uMap, st, 0.0).r);
        float fw = max(fwidth(cell.x), fwidth(cell.y));
        float dotm = smoothstep(0.62, 0.30, length(fract(cell) - 0.5));
        // far away the bulbs merge into solid letters
        vec2 smoothSt = vec2((cell.x + floor(uTime * 22.0)) / uDots.x, vUv.y);
        float blur = texture2D(uMap, smoothSt).r;
        float lit = mix(on * dotm, blur * 0.8, smoothstep(0.45, 1.1, fw));
        vec3 col = vec3(0.012, 0.010, 0.016) + vec3(1.0, 0.66, 0.22) * lit * 3.6;
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
    side: THREE.FrontSide,
  });
  // panels follow the curve of the hull on both sides
  for (const side of [-1, 1]) {
    const panel = new THREE.PlaneGeometry(40, 6.4, 40, 4);
    const p = panel.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      const z = Math.sqrt(Math.max(0, 1 - (x / 30) ** 2 - (y / 8.6) ** 2)) * 8.6 + 0.35;
      p.setXYZ(i, x * side, y, z * side);
    }
    group.add(new THREE.Mesh(panel, signMat));
  }

  const lamp = (color: number, x: number, y: number, z: number, r: number) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), new THREE.MeshBasicMaterial({ color }));
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };
  const red = lamp(0xff2010, 2, -11, 1.9, 0.55);
  const green = lamp(0x20ff60, 2, -11, -1.9, 0.55);
  const white = lamp(0xffffff, -31, 0, 0, 0.6);
  (red.material as THREE.MeshBasicMaterial).color.multiplyScalar(5);
  (green.material as THREE.MeshBasicMaterial).color.multiplyScalar(4);
  (white.material as THREE.MeshBasicMaterial).color.multiplyScalar(8);
  group.traverse((o) => {
    o.frustumCulled = false;
    o.renderOrder = 1;
  });

  const update = (t: number) => {
    // a lazy beat back and forth across the northern sky
    const a = t * 0.012 + 0.9;
    const x = Math.sin(a) * 420;
    group.position.set(x, 64 + Math.sin(t * 0.09) * 3, -540 + Math.cos(a) * 70);
    // the nose (+x) points the way it is going
    group.rotation.y = Math.atan2(70 * Math.sin(a), 420 * Math.cos(a));
    white.visible = t % 1.6 < 0.08;
    red.visible = green.visible = t % 2.2 < 1.5;
  };
  return { group, update, texture: tex };
}

/** An aeroplane's blinking lights and the occasional shooting star, both far away. */
function skyDetails(shared: Shared) {
  const planeGeo = new THREE.BufferGeometry();
  planeGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 2, 0, 0], 3));
  const planeMat = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uViewport: shared.uViewport },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uViewport;
      varying vec3 vCol;
      void main() {
        float az = -1.9 + mod(uTime * 0.008 + 1.45, 3.8);
        float el = 0.30 + 0.05 * sin(az * 1.3);
        float k = position.x - 1.0;
        float a = az + k * 0.0042;
        vec3 d = vec3(sin(a) * cos(el), sin(el) - abs(k) * 0.0006, -cos(a) * cos(el));
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
        ${FAR_PLANE}
        float strobe = step(fract(uTime * 0.85), 0.06) + step(abs(fract(uTime * 0.85) - 0.17), 0.03);
        vCol = position.x < 0.5 ? vec3(1.0, 0.08, 0.05) * 1.6 : position.x > 1.5 ? vec3(0.1, 1.0, 0.3) * 1.3 : vec3(0.9, 0.95, 1.0) * (0.25 + strobe * 5.0);
        gl_PointSize = max(2.2 * uViewport.y / 900.0, 1.8);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        gl_FragColor = vec4(vCol * exp(-dot(q, q) * 2.4), 1.0);
        ${FAR_PLANE_FRAG}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const plane = new THREE.Points(planeGeo, planeMat);
  plane.frustumCulled = false;
  plane.renderOrder = -34;
  plane.name = 'aeroplane';

  const meteorGeo = new THREE.PlaneGeometry(1, 1, 16, 1).translate(0.5, 0, 0);
  const uni = {
    uTime: shared.uTime,
    uUnwrap: shared.uUnwrap,
  };
  const meteorMat = new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: /* glsl */ `
      uniform float uTime, uUnwrap;
      varying vec2 vUv;
      varying float vA;
      float h(float n) { return fract(sin(n * 91.345) * 47453.5453); }
      void main() {
        // one every so often; many more while the sky is awake
        float period = mix(17.0, 2.3, uUnwrap);
        float id = floor(uTime / period);
        float t = fract(uTime / period) * period;
        float dur = 1.1;
        float az = mix(-1.3, 1.3, h(id));
        float el = mix(0.20, 0.85, h(id + 3.0));
        vec3 d0 = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
        vec3 right = normalize(cross(d0, vec3(0.0, 1.0, 0.0)));
        vec3 down = normalize(cross(d0, right));
        float ang = mix(-0.9, 0.9, h(id + 7.0));
        vec3 dir = normalize(right * (h(id + 11.0) > 0.5 ? 1.0 : -1.0) * cos(ang) + down * abs(sin(ang) + 0.45));
        float k = t / dur;
        float head = k * 0.42;
        float len = 0.16 * smoothstep(0.0, 0.3, k);
        float s = head - (1.0 - position.x) * len;
        vec3 p = normalize(d0 + dir * s);
        vec3 nrm = normalize(cross(p, dir));
        p += nrm * position.y * 0.0030 * (0.25 + 0.75 * position.x);
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * p, 1.0);
        ${FAR_PLANE}
        vUv = vec2(position.x, position.y * 2.0);
        vA = k < 1.0 ? smoothstep(1.0, 0.6, k) * smoothstep(0.0, 0.1, k) : 0.0;
        if (k >= 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vA;
      void main() {
        float a = pow(max(vUv.x, 0.0), 2.2) * exp(-vUv.y * vUv.y * 4.0);
        vec3 col = mix(vec3(0.35, 0.55, 1.0), vec3(1.0, 0.95, 0.85), vUv.x);
        gl_FragColor = vec4(col * a * vA * 3.2, 1.0);
        ${FAR_PLANE_FRAG}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const meteor = new THREE.Mesh(meteorGeo, meteorMat);
  meteor.frustumCulled = false;
  meteor.renderOrder = -33;
  meteor.name = 'shooting-star';
  return [plane, meteor];
}

export function createLife(shared: Shared, year: number) {
  const beams = searchlights(shared);
  const ship = airship(shared, year);
  const objects: THREE.Object3D[] = [...beams.meshes, lanterns(shared), ship.group, ...skyDetails(shared)];
  return {
    objects,
    textures: [ship.texture],
    update(t: number, story: number) {
      beams.update(t, story);
      ship.update(t);
    },
  };
}
