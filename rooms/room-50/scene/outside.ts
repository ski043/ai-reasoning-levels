import * as THREE from "three";
import { v3, type Assets } from "./assets";
import { dice } from "./dice";
import { COMMON, OUTSIDE, REFLECT } from "./glsl";
import type { Parts } from "./creatures";
import type { Uniforms } from "./light";
import { glowMaterial, seaMaterial } from "./surfaces";

/** Soft round lights that always face the camera. `spots` are x, y, z, size. */
export function haloMesh(U: Uniforms, spots: number[][], colours: number[][], level: THREE.IUniform, inSea = true) {
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(2, 2);
  g.index = quad.index;
  g.setAttribute("position", quad.getAttribute("position"));
  g.setAttribute("spot", new THREE.InstancedBufferAttribute(new Float32Array(spots.flat()), 4));
  g.setAttribute("tone", new THREE.InstancedBufferAttribute(new Float32Array(colours.flat()), 3));
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      name: "halo",
      uniforms: { ...U, uGlow: level },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
attribute vec4 spot;
attribute vec3 tone;
uniform float uTime;
varying vec2 vQ;
varying vec3 vTone;
varying vec3 vPos;
void main() {
  vQ = position.xy;
  vTone = tone * (.88 + .12 * sin(uTime * 1.7 + spot.x * 3.));
  vec4 w = modelMatrix * vec4(spot.xyz, 1.);
  vPos = w.xyz;
  vec4 e = viewMatrix * w;
  e.xyz += normalize(-e.xyz) * spot.w * .25;
  e.xy += position.xy * spot.w;
  gl_Position = projectionMatrix * e;
}`,
      fragmentShader: /* glsl */ `
${COMMON}
${OUTSIDE}
uniform float uGlow;
varying vec2 vQ;
varying vec3 vTone;
varying vec3 vPos;
void main() {
  float r = length(vQ);
  if (r > 1.) discard;
  float a = power(1. - r, 2.2) * .30 + power(1. - r, 8.) * .9;
  float way = max(distance(vPos, cameraPosition) - max(cameraPosition.z + 3.6, 0.), 0.);
  gl_FragColor = glowThroughWater(vTone * a * uGlow${inSea ? " * exp(-way * uFog * vec3(1.2, .8, .7))" : ""}, vPos);
}`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  return mesh;
}

export function makeOutside(assets: Assets, U: Uniforms, parts: Parts, detail: number) {
  const { doc } = assets;
  const world = new THREE.Group();
  const roll = dice(2512);
  const windows = { value: 5.5 };
  const lures = { value: 7 };

  // ---- water without end
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(125, 32, 20),
    new THREE.ShaderMaterial({
      name: "water",
      uniforms: U,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `${COMMON}${OUTSIDE} varying vec3 vPos; void main() { vec3 d = normalize(vPos - cameraPosition); gl_FragColor = vec4(throughWater(seaColour(d), vPos), 1.); }`,
    }),
  );
  dome.renderOrder = 6;
  world.add(dome);

  // ---- the village stands still
  for (const p of parts.get("village") ?? []) {
    const mesh = new THREE.Mesh(p.geometry, p.material === "glow" ? glowMaterial(U, windows, { flicker: 0.16 }) : seaMaterial(U, { baked: true }));
    mesh.renderOrder = 4;
    world.add(mesh);
  }

  // ---- copies
  const dummy = new THREE.Object3D();
  const placed = (geometry: THREE.BufferGeometry, material: THREE.Material, rows: number[][]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, rows.length);
    const seed = new Float32Array(rows.length);
    rows.forEach(([x, y, z, turn, size, phase], i) => {
      dummy.position.copy(v3([x, y, z]));
      dummy.rotation.set(0, turn, 0);
      dummy.scale.setScalar(size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      seed[i] = phase;
    });
    geometry.setAttribute("seed", new THREE.InstancedBufferAttribute(seed, 1));
    mesh.computeBoundingSphere();
    mesh.renderOrder = 4;
    world.add(mesh);
    return mesh;
  };
  const worms = doc.instances.worm.slice().sort((a, b) => a[1] - b[1]).slice(0, Math.round(doc.instances.worm.length * detail));
  for (const p of parts.get("worm") ?? [])
    placed(
      p.geometry,
      seaMaterial(U, {
        head: `attribute float seed; uniform float uScare;`,
        vertex: /* glsl */ `
  float white = vTint.r, leaf = vTint.g;
  float hide = clamp(uScare * 1.7 - seed * .7, 0., 1.);
  hide = hide * hide * (3. - 2. * hide);
  float h = p.y;
  p.xz *= mix(1. + .045 * sin(uTime * .8 + seed * 20. - h * 3.), .07, hide);
  p.y *= mix(1., .10, hide);
  p.x += .035 * h * h * sin(uTime * .6 + seed * 6.28);
  p.z += .025 * h * h * cos(uTime * .5 + seed * 9.);
  vec3 green = mix(vec3(.030, .150, .090), vec3(.040, .125, .150), fract(seed * 7.));
  vec3 bright = seed > .93 ? vec3(.42, .05, .05) : seed > .87 ? vec3(.10, .12, .45) : seed > .82 ? vec3(.45, .22, .03) : green;
  vTint = mix(bright * (.5 + .7 * leaf) * (.55 + .6 * h), vec3(.80, .90, 1.), white * .62);`,
      }),
      worms,
    );
  for (const p of parts.get("lampfish") ?? []) {
    const bend = /* glsl */ `
  float k = max(p.y - .5, 0.);
  p.x += k * k * .030 * sin(uTime * .9 + seed * 20.);
  p.z += k * k * .022 * cos(uTime * .7 + seed * 14.);
  p.y += .012 * sin(uTime * 1.3 + seed * 11.);`;
    const material =
      p.material === "glow" ? glowMaterial(U, lures, { head: "attribute float seed;", vertex: bend }) : seaMaterial(U, { head: "attribute float seed;", vertex: bend });
    placed(p.geometry, material, doc.instances.lampfish);
  }

  // glows around lamps, chimneys and chapel
  const spots: number[][] = [];
  const tones: number[][] = [];
  for (const [x, y, z, s] of doc.instances.glow) {
    spots.push([...v3([x, y, z]), 0.75 * s]);
    tones.push([0.9, 0.52, 0.17]);
  }
  for (const [x, y, z, s] of doc.instances.smoke) {
    spots.push([...v3([x, y, z]), 0.8 * s]);
    tones.push([0.75, 0.22, 0.04]);
  }
  spots.push([0.4, 6.4, -46.5, 4.2]);
  tones.push([0.3, 0.17, 0.06]);
  world.add(haloMesh(U, spots, tones, { value: 1 }));

  // ---- smoke from the chimneys
  const puffs = 11;
  const smoke = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(2, 2);
  smoke.index = quad.index;
  smoke.setAttribute("position", quad.getAttribute("position"));
  const from: number[] = [];
  const which: number[] = [];
  for (const [x, y, z, s] of doc.instances.smoke)
    for (let i = 0; i < puffs; i++) {
      from.push(...v3([x, y, z]), s);
      which.push(i / puffs, roll());
    }
  smoke.setAttribute("from", new THREE.InstancedBufferAttribute(new Float32Array(from), 4));
  smoke.setAttribute("which", new THREE.InstancedBufferAttribute(new Float32Array(which), 2));
  const smokeMesh = new THREE.Mesh(
    smoke,
    new THREE.ShaderMaterial({
      name: "smoke",
      uniforms: U,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
attribute vec4 from;
attribute vec2 which;
uniform float uTime;
varying vec2 vQ;
varying vec3 vPos;
varying float vAge;
varying float vSeed;
void main() {
  float age = fract(which.x + uTime * .055 + from.x * .13);
  vAge = age; vSeed = which.y;
  vec3 p = from.xyz;
  p.y += age * 4.6 * from.w;
  p.x += (.25 * sin(age * 5. + from.x + uTime * .2) + .8 * age * age) * from.w;
  p.z += .22 * cos(age * 6. + from.z) * from.w;
  vPos = p;
  float a = which.y * 6.28 + age * (which.y - .5) * 5.;
  vQ = position.xy;
  vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy;
  vec4 e = viewMatrix * vec4(p, 1.);
  e.xy += q * (.15 + .85 * age) * from.w;
  gl_Position = projectionMatrix * e;
}`,
      fragmentShader: /* glsl */ `
${COMMON}
${OUTSIDE}
varying vec2 vQ;
varying vec3 vPos;
varying float vAge;
varying float vSeed;
void main() {
  float r = length(vQ);
  if (r > 1.) discard;
  float n = soft(vQ * 2.2 + vSeed * 40.) * .6 + soft(vQ * 5. + vSeed * 90.) * .4;
  float a = smoothstep(1., .2, r + (n - .5) * .7) * smoothstep(0., .08, vAge) * power(1. - vAge, 1.6) * .42;
  vec3 c = mix(uVillageColour * vec3(.55, .30, .16), uMoonColour * .11 + .02, smoothstep(0., .28, vAge)) * (.6 + .8 * n);
  gl_FragColor = vec4(throughWater(seaFog(c, vPos), vPos), a);
}`,
    }),
  );
  smokeMesh.frustumCulled = false;
  smokeMesh.renderOrder = 10;
  world.add(smokeMesh);

  // ---- marine snow: it never stops falling down here
  const count = Math.round(4200 * detail);
  const flakes = new THREE.BufferGeometry();
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) seeds[i] = roll();
  flakes.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  flakes.setAttribute("chance", new THREE.BufferAttribute(seeds, 4));
  const snow = new THREE.Points(
    flakes,
    new THREE.ShaderMaterial({
      name: "marine snow",
      uniforms: { ...U, uHigh: { value: 800 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
${COMMON}
${OUTSIDE}
attribute vec4 chance;
uniform float uHigh;
varying float vA;
varying vec3 vC;
void main() {
  // most flakes close to the window, some far away
  float far = chance.w * chance.w;
  float wide = mix(7., 30., far), deep = mix(7., 46., far), high = mix(8., 20., far);
  vec3 p = vec3((chance.x - .5) * 2. * wide, chance.y * high - 1.6, -3.95 - chance.z * deep);
  float fall = uTime * (.10 + .10 * fract(chance.x * 17.));
  p.y = mod(p.y + 1.6 - fall, high) - 1.6;
  p.x += .30 * sin(uTime * .23 + chance.z * 30.) + .10 * sin(uTime * .9 + chance.y * 50.);
  p.z = min(p.z + .2 * sin(uTime * .31 + chance.x * 40.), -3.8);
  vec4 e = viewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * e;
  float size = (.010 + .022 * power(fract(chance.z * 13.), 3.)) * uHigh / -e.z;
  gl_PointSize = clamp(size, 1.4, 34.);
  float way = max(-e.z - max(cameraPosition.z + 3.6, 0.), 0.);
  vA = min(size / 1.4, 1.) * exp(-way * uFog * 1.4) * smoothstep(0., 1., p.y + 1.6);
  vC = glowThroughWater(uMoonColour * .20 + paneLight(p, normalize(cameraPosition - p)) * .8 + .015, p).rgb;
}`,
      fragmentShader: /* glsl */ `
varying float vA;
varying vec3 vC;
void main() {
  float r = length(gl_PointCoord - .5) * 2.;
  if (r > 1.) discard;
  gl_FragColor = vec4(vC * vA * pow(1. - r, 1.5) * 1.7, 1.);
}`,
    }),
  );
  snow.frustumCulled = false;
  snow.renderOrder = 14;
  world.add(snow);

  // ---- the moon is a jellyfish
  const jelly = new THREE.PlaneGeometry(1, 1, 72, 30);
  const moonAt = v3(doc.moon);
  const moon = new THREE.Mesh(
    jelly,
    new THREE.ShaderMaterial({
      name: "moon",
      uniforms: U,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vNormal;
vec3 bell(vec2 q) {
  float a = q.x * 6.28318, v = q.y;
  float beat = sin(uTime * .75 - v * 2.4);
  float r = sin(v * 1.62) * (1. + .055 * beat * v) * (1. + .018 * cos(a * 16.) * smoothstep(.75, 1., v));
  float y = cos(v * 1.55) * .62 - .06 * beat * v * v;
  return vec3(r * cos(a), y, r * sin(a));
}
void main() {
  vUv = uv;
  vec3 p = bell(uv);
  vec3 dx = bell(uv + vec2(.004, 0.)) - p, dy = bell(uv + vec2(0., .004)) - p;
  vNormal = normalize(mat3(modelMatrix) * cross(dy, dx));
  vec4 w = modelMatrix * vec4(p, 1.);
  vPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
      fragmentShader: /* glsl */ `
${COMMON}
${OUTSIDE}
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vNormal;
void main() {
  vec3 V = normalize(cameraPosition - vPos);
  vec3 n = normalize(vNormal);
  float nv = abs(dot(n, V));
  float a = vUv.x * 6.28318, v = vUv.y;
  // four horseshoes in the middle: from far away, the seas of the moon
  vec2 q = vec2(cos(a), sin(a)) * v;
  float shoes = 0.;
  for (int i = 0; i < 4; i++) {
    float b = float(i) * 1.5708 + .6;
    vec2 d = q - vec2(cos(b), sin(b)) * .33;
    float ring = abs(length(d) - .15);
    float gap = smoothstep(-.2, .5, dot(normalize(d + 1e-4), vec2(cos(b), sin(b))) * -1. + .55);
    shoes = max(shoes, smoothstep(.085, .02, ring) * gap);
  }
  float veins = smoothstep(.92, 1., cos(a * 16.)) * smoothstep(.45, .9, v);
  float body = .62 + .38 * power(nv, .7);
  vec3 c = uMoonColour * (body * 1.25 + power(1. - nv, 2.) * .9);
  c = mix(c, vec3(.62, .62, .95) * .62, shoes * .62);
  c += uMoonColour * veins * .25;
  float alpha = mix(.86, .55, smoothstep(.5, 1., v));
  vec3 d = vPos - cameraPosition;
  vec3 fogged = mix(seaColour(normalize(d)), c, .80);
  gl_FragColor = vec4(throughWater(fogged * uDusk, vPos), alpha);
}`,
    }),
  );
  const moonGroup = new THREE.Group();
  moon.scale.setScalar(5.7);
  moonGroup.add(moon);
  moonGroup.position.copy(moonAt);
  moonGroup.rotation.set(0.95, 0, -0.16);
  moon.renderOrder = 7;
  world.add(moonGroup);
  // threads behind it
  const strands = 46;
  const along = 26;
  const hair = new THREE.BufferGeometry();
  const at: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < strands; i++) {
    for (let j = 0; j < along; j++) {
      at.push((i + roll() * 0.6) / strands, j / (along - 1), roll());
      if (j) idx.push(i * along + j - 1, i * along + j);
    }
  }
  hair.setAttribute("position", new THREE.BufferAttribute(new Float32Array(at), 3));
  hair.setIndex(idx);
  const threads = new THREE.LineSegments(
    hair,
    new THREE.ShaderMaterial({
      name: "threads",
      uniforms: { ...U, uFrom: { value: moonAt } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
uniform float uTime;
uniform vec3 uFrom;
varying float vA;
void main() {
  float a = position.x * 6.28318, t = position.y;
  vec3 p = uFrom + vec3(cos(a) * 5.1, -2.6 + sin(a) * 2.2, -2. + sin(a) * 3.6);
  float reach = 13. + 8. * fract(position.x * 7.31);
  p.y -= t * reach;
  p.x += 1.4 * t * sin(uTime * .35 + t * 3.5 + position.x * 9.) + .5 * t * sin(uTime * .8 + t * 9. + position.x * 21.);
  p.z += 1.1 * t * cos(uTime * .3 + t * 4. + position.x * 5.);
  vA = (1. - t) * (1. - t) * .32;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`,
      fragmentShader: `uniform vec3 uMoonColour; uniform float uDusk; varying float vA; void main() { gl_FragColor = vec4(uMoonColour * vA * uDusk, 1.); }`,
    }),
  );
  threads.frustumCulled = false;
  threads.renderOrder = 7;
  world.add(threads);

  // ---- Santa Claws and his team
  const sleigh = new THREE.Group();
  const flying = seaMaterial(U);
  const lamps = glowMaterial(U, { value: 9 });
  for (const p of parts.get("sleigh") ?? []) sleigh.add(new THREE.Mesh(p.geometry, p.material === "glow" ? lamps : flying));
  const team: THREE.Object3D[] = [];
  for (const p of parts.get("seahorse") ?? [])
    for (let i = 0; i < 6; i++) {
      const h = new THREE.Mesh(p.geometry, flying);
      h.position.set(2.0 + Math.floor(i / 2) * 1.05, 0.55, (i % 2 ? 1 : -1) * 0.36);
      h.scale.setScalar(1.35);
      sleigh.add(h);
      team.push(h);
    }
  const nose = haloMesh(U, [[4.55, 1.3, 0.36, 0.42]], [[2.6, 0.12, 0.05]], { value: 1.6 });
  sleigh.add(nose);
  sleigh.add(haloMesh(U, [[0.98, 0.62, 0.42, 0.7], [0.98, 0.62, -0.42, 0.7]], [[0.9, 0.55, 0.18], [0.9, 0.55, 0.18]], { value: 1.2 }));
  const reins = new THREE.BufferGeometry().setFromPoints(
    [-1, 1].flatMap((s) => [0.5, 2.0, 3.05, 4.1].flatMap((x, i, all) => (i ? [new THREE.Vector3(all[i - 1], 1.05, s * 0.36), new THREE.Vector3(x, 0.95, s * 0.36)] : []))),
  );
  sleigh.add(new THREE.LineSegments(reins, new THREE.LineBasicMaterial({ color: "#59311c" })));
  sleigh.traverse((o) => (o.renderOrder = Math.max(o.renderOrder, 8)));
  world.add(sleigh);

  // ---- glass: mostly nothing, but it mirrors the room and frost grows on it
  const glass = new THREE.ShaderMaterial({
    name: "glass",
    uniforms: U,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `varying vec3 vPos; varying vec3 vNormal; varying vec2 vQ; void main() { vec4 w = modelMatrix * vec4(position, 1.); vPos = w.xyz; vNormal = mat3(modelMatrix) * vec3(0., 0., 1.); vQ = uv * 2. - 1.; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
${COMMON}
${REFLECT}
varying vec3 vPos;
varying vec3 vNormal;
varying vec2 vQ;
void main() {
  vec3 V = normalize(cameraPosition - vPos), n = normalize(vNormal);
  if (dot(n, V) < 0.) n = -n;
  float f = .035 + .965 * power(1. - abs(dot(n, V)), 5.);
  vec3 c = reflection(vPos + n * .02, reflect(-V, n), .04) * f * 1.15;
  float r = length(vQ), a = atan(vQ.y, vQ.x);
  float fern = soft(vec2(a * 9., r * 7.)) * .5 + soft(vec2(a * 31., r * 18.)) * .3 + soft(vPos.xy * 44.) * .2;
  float frost = smoothstep(.0, .22, r - .86 - .10 * (vQ.y < 0. ? 1. : .35) * -1. * 0. + (fern - .5) * .42 - .06 + .07 * max(-vQ.y, 0.)) * .55;
  if (uLevel > vPos.y) frost *= .15;
  vec3 ice = (uLamps * .30 + uTree * .05 + uSea * .055 + .004) * vec3(.80, .92, 1.);
  c = c + ice * frost;
  gl_FragColor = throughWater(vec4(c, frost * .9), vPos);
}`,
  });
  const pane = new THREE.Mesh(new THREE.CircleGeometry(1.5, 72), glass);
  pane.position.set(0, 1.9, -3.61);
  pane.renderOrder = 16;
  world.add(pane);
  for (const s of [-1, 1]) {
    const small = new THREE.Mesh(new THREE.CircleGeometry(0.25, 32), glass);
    small.position.set(s * 3.11, 1.5, -1.8);
    small.rotation.y = (-s * Math.PI) / 2;
    small.renderOrder = 16;
    world.add(small);
  }

  // ---- a drift on the lower edge of the window
  const drift = new THREE.PlaneGeometry(1, 1, 70, 8);
  {
    const p = drift.getAttribute("position") as THREE.BufferAttribute;
    const shade = new Uint8Array(p.count * 4).fill(238);
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5;
      const v = p.getY(i) + 0.5;
      const a = Math.PI * (1.17 + 0.66 * u);
      const thick = Math.pow(Math.sin(Math.PI * u), 0.6) * (0.115 + 0.035 * Math.sin(u * 23) + 0.02 * Math.sin(u * 51 + 1));
      const lift = Math.sin(v * Math.PI) * thick;
      const r = 1.53 - lift;
      p.setXYZ(i, Math.cos(a) * r, Math.sin(a) * r + 1.9, -3.65 - (v - 0.5) * 0.24 - 0.06);
    }
    drift.setAttribute("tint", new THREE.BufferAttribute(shade, 4, true));
    drift.computeVertexNormals();
    const mesh = new THREE.Mesh(drift, seaMaterial(U));
    (mesh.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    mesh.renderOrder = 4;
    world.add(mesh);
  }

  const mid = new THREE.Vector3(4.24, 12.9, -50);
  let next = 14;
  return {
    world,
    windows,
    lures,
    snow,
    moon: moonGroup,
    /** Sends the sleigh across the moon now. */
    ride(time: number) {
      next = time;
    },
    update(time: number, height: number) {
      (snow.material as THREE.ShaderMaterial).uniforms.uHigh.value = height;
      const flight = 26;
      let s = (time - next) / flight;
      if (s > 1) {
        next = time + 52 + roll() * 30;
        s = -1;
      }
      sleigh.visible = s >= 0 && s <= 1;
      if (sleigh.visible) {
        const k = s - 0.5;
        sleigh.position.set(mid.x + k * 58, mid.y + 2.4 * Math.sin(k * 3.4) + 0.25 * Math.sin(time * 1.6) - 0.9, mid.z + 6 * k);
        sleigh.rotation.set(0, -0.1, 0.10 * Math.cos(k * 3.4) + 0.03 * Math.sin(time * 1.6));
        team.forEach((h, i) => {
          h.position.y = 0.55 + 0.13 * Math.sin(time * 4.2 - i * 0.9);
          h.rotation.z = 0.10 * Math.sin(time * 4.2 - i * 0.9 + 1.1);
        });
      }
      moonGroup.position.y = moonAt.y + 0.35 * Math.sin(time * 0.75 + 0.8);
    },
  };
}
