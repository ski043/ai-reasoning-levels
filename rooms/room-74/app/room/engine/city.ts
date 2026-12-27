/**
 * The town below the balcony: rooftops, streets, a river with a bridge, a clock
 * tower, mountains, and the rest of the hotel around our room.
 */
import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { GLSL_NOISE, seeded } from "./noise";
import { HORIZON, MOON_DIR } from "./sky";
import { clockFace } from "./textures";

const GROUND = -34;
const RIVER_NEAR = -46;
const RIVER_FAR = -84;
export const TOWER = new THREE.Vector3(-23, 3.5, -100);

export interface CityUniforms {
  uTime: { value: number };
  uFlash: { value: THREE.Color };
  uWaveR: { value: number };
  uWaveC: { value: THREE.Vector3 };
  uParty: { value: number };
}

const FOG = /* glsl */ `
vec3 haze(vec3 col, vec3 world){
  float d = length(world - cameraPosition);
  float f = 1.0 - exp(-max(d - 30.0, 0.0) * 0.0024);
  return mix(col, uHorizon * 1.15 + uFlash * 0.05, f * 0.92);
}`;

const COMMON_VERTEX = /* glsl */ `
attribute vec4 aInfo;   // seed, lit share, window scale, unused
varying vec3 vWorld; varying vec3 vNormal; varying vec3 vLocal; varying vec4 vInfo; varying vec3 vObjN;
void main(){
  mat4 im = mat4(1.0);
  #ifdef USE_INSTANCING
    im = instanceMatrix;
  #endif
  vec3 scale = vec3(length(im[0].xyz), length(im[1].xyz), length(im[2].xyz));
  vec4 world = modelMatrix * im * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * (mat3(im) * (normal / (scale * scale))));
  vObjN = normal;
  vLocal = position * scale;
  vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

function facadeMaterial(u: CityUniforms, wall: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uMoon: { value: MOON_DIR }, uHorizon: { value: HORIZON }, uWall: { value: wall } },
    vertexShader: COMMON_VERTEX,
    fragmentShader: /* glsl */ `
      uniform float uTime, uWaveR, uParty; uniform vec3 uFlash, uMoon, uHorizon, uWall, uWaveC;
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vLocal; varying vec4 vInfo; varying vec3 vObjN;
      ${GLSL_NOISE}
      ${FOG}
      void main(){
        vec3 n = normalize(vNormal);
        float moon = max(dot(n, uMoon), 0.0);
        float seed = vInfo.x;
        vec3 col;
        if (n.y > 0.6) {
          float grain = vnoise(vWorld * 1.7);
          col = vec3(0.085, 0.11, 0.185) * (0.8 + 0.35 * grain) + uFlash * 0.12;
        } else {
          vec3 base = uWall * (0.55 + 0.9 * fract(seed * 7.31));
          col = base * (0.45 + 0.9 * moon) + uFlash * base * 1.6;
          // window grid, in metres on whichever face we are on
          float across = abs(vObjN.x) > 0.5 ? vLocal.z : vLocal.x;
          vec2 g = vec2(across / (1.9 * vInfo.z), vLocal.y / (2.9 * vInfo.z));
          vec2 cell = floor(g);
          vec2 f = fract(g);
          vec2 fw = max(fwidth(g), vec2(0.001));
          vec2 lo = vec2(0.26, 0.24), hi = vec2(0.74, 0.76);
          vec2 cover = smoothstep(lo - fw, lo + fw, f) - smoothstep(hi - fw, hi + fw, f);
          float win = cover.x * cover.y;
          float h = hash13(vec3(cell, seed * 913.0 + abs(vObjN.x) * 57.0));
          float h2 = hash13(vec3(cell.yx, seed * 311.0));
          float share = vInfo.y + uParty * 0.28;
          float lit = step(h, share);
          vec3 warm = mix(vec3(1.0, 0.52, 0.18), vec3(1.0, 0.78, 0.48), h2);
          if (h2 > 0.93) warm = vec3(0.45, 0.66, 1.0) * (0.6 + 0.4 * vnoise(vec3(uTime * 5.0, cell)));
          // the light that runs across town when the whale is called
          float dist = length(vWorld.xz - uWaveC.xz);
          float ring = exp(-pow((dist - uWaveR) / 9.0, 2.0)) * step(0.5, uWaveR);
          lit = max(lit, step(h, ring * 1.2));
          vec3 glow = mix(warm, vec3(0.35, 0.95, 1.0), clamp(ring * 1.2, 0.0, 1.0)) * (0.55 + 0.9 * hash13(vec3(h, h2, seed)));
          // far away the grid melts into an even shimmer instead of flickering
          float blur = clamp(max(fw.x, fw.y) * 1.7 - 0.35, 0.0, 1.0);
          vec3 glass = vec3(0.012, 0.018, 0.035) + uFlash * 0.05;
          // seen from close by, windows get glazing bars and stop glaring
          float close = 1.0 - smoothstep(6.0, 18.0, length(vWorld - cameraPosition));
          float bars = max(step(abs(f.x - 0.5), 0.012), step(abs(f.y - 0.58), 0.009));
          float graze = smoothstep(0.02, 0.45, abs(dot(n, normalize(cameraPosition - vWorld))));
          glow *= mix(1.0, (0.22 + 0.42 * graze) * (1.0 - 0.75 * bars), close);
          vec3 near = mix(col, mix(glass, glow * 1.55, lit), win);
          vec3 far = col + warm * share * 0.2 + vec3(0.2, 0.6, 0.7) * ring * 0.4;
          col = mix(near, far, blur);
          // frost and snow along each storey
          float ledge = smoothstep(0.94, 0.97, f.y) * (1.0 - blur);
          col = mix(col, vec3(0.1, 0.13, 0.22), ledge * 0.6);
          // warm light from the streets
          col += vec3(0.12, 0.052, 0.018) * exp(-(vWorld.y - (${GROUND.toFixed(1)})) * 0.22);
        }
        gl_FragColor = vec4(haze(col, vWorld), 1.0);
      }`,
  });
}

/** A unit gable roof: 1 x 1 x 1, ridge along x. */
function gableGeometry() {
  const g = new THREE.BufferGeometry();
  const v = [
    [-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0], [-0.5, 1, 0],
    [0.5, 0, -0.5], [-0.5, 0, -0.5], [-0.5, 1, 0], [0.5, 1, 0],
    [-0.5, 0, -0.5], [-0.5, 0, 0.5], [-0.5, 1, 0],
    [0.5, 0, 0.5], [0.5, 0, -0.5], [0.5, 1, 0],
  ];
  const idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13];
  g.setAttribute("position", new THREE.Float32BufferAttribute(v.flat(), 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

interface Block {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  roof: number;
  seed: number;
  lit: number;
  turn: number;
}

function plan(): Block[] {
  const rand = seeded(1926);
  const blocks: Block[] = [];
  const district = (x0: number, x1: number, z0: number, z1: number, cellX: number, cellZ: number, hMin: number,
    hMax: number, roofShare: number) => {
    for (let x = x0; x < x1; x += cellX) {
      for (let z = z0; z > z1; z -= cellZ) {
        if (rand() < 0.08) continue;
        const w = cellX * (0.55 + rand() * 0.32);
        const d = cellZ * (0.5 + rand() * 0.3);
        const bx = x + (cellX - w) * rand() * 0.6 + w / 2;
        const bz = z - d / 2 - (cellZ - d) * rand() * 0.5;
        if (Math.hypot(bx - TOWER.x, bz - TOWER.z) < 12) continue;
        const h = hMin + rand() * rand() * (hMax - hMin) + rand() * 3;
        blocks.push({
          x: bx, z: bz, w, d, h,
          roof: rand() < roofShare ? 1.6 + rand() * 3.2 : 0,
          seed: rand(), lit: 0.14 + rand() * 0.34, turn: rand() < 0.5 ? 0 : Math.PI / 2,
        });
      }
    }
  };
  district(-84, 84, -13, -40, 9.5, 9, 6, 19, 0.85); // old town under the balcony
  district(-190, -86, -13, -44, 14, 13, 8, 24, 0.6);
  district(86, 190, -13, -44, 14, 13, 8, 24, 0.6);
  district(-120, -30, 40, -12, 13, 13, 8, 22, 0.6); // beside the hotel
  district(30, 120, 40, -12, 13, 13, 8, 22, 0.6);
  district(-200, 200, RIVER_FAR - 3, -170, 13, 15, 7, 24, 0.7); // across the river
  district(-320, 320, -175, -330, 20, 24, 8, 38, 0.3);
  return blocks;
}

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, count: number,
  set: (i: number, dummy: THREE.Object3D, info: Float32Array) => void) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const info = new Float32Array(count * 4);
  const dummy = new THREE.Object3D();
  const slot = new Float32Array(4);
  for (let i = 0; i < count; i++) {
    dummy.position.set(0, 0, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    slot.set([0, 0.3, 1, 0]);
    set(i, dummy, slot);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    info.set(slot, i * 4);
  }
  mesh.geometry = geometry.clone();
  mesh.geometry.setAttribute("aInfo", new THREE.InstancedBufferAttribute(info, 4));
  mesh.frustumCulled = false;
  return mesh;
}

/** Soft round lights: street lamps, bridge lamps, far windows. */
export function glowPoints(positions: number[], colours: number[], size: number, u: { uTime: { value: number } },
  twinkle = 0) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: u.uTime, uSize: { value: size }, uTwinkle: { value: twinkle }, uScale: { value: 500 } },
    vertexShader: /* glsl */ `
      attribute vec3 color; uniform float uSize, uTime, uTwinkle, uScale; varying vec3 vColor;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = uSize * projectionMatrix[1][1] * uScale / -mv.z;
        gl_PointSize = max(px, 2.0);
        float tw = 1.0 - uTwinkle * (0.5 + 0.5 * sin(uTime * 2.3 + position.x * 12.7 + position.z * 3.1));
        vColor = color * tw * min(1.0, px * 0.5 + 0.2);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main(){
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-r * r * 4.5) - 0.011;
        gl_FragColor = vec4(vColor * max(a, 0.0), 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    material.uniforms.uScale.value = (target ? target.height : renderer.domElement.height) / 2;
  };
  return points;
}

export function createCity() {
  const group = new THREE.Group();
  const uniforms: CityUniforms = {
    uTime: { value: 0 },
    uFlash: { value: new THREE.Color(0, 0, 0) },
    uWaveR: { value: 0 },
    uWaveC: { value: new THREE.Vector3(0, 0, -20) },
    uParty: { value: 0 },
  };
  const rand = seeded(7);

  /* ---- ground, streets and the little cars on them ---- */
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 900),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uHorizon: { value: HORIZON } },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uParty; uniform vec3 uFlash, uHorizon; varying vec3 vWorld;
        ${GLSL_NOISE}
        ${FOG}
        void main(){
          if (vWorld.z < ${RIVER_NEAR.toFixed(1)} && vWorld.z > ${RIVER_FAR.toFixed(1)}) discard;
          vec3 col = vec3(0.035, 0.05, 0.095) * (0.75 + 0.5 * fbm(vWorld * 0.2)) + uFlash * 0.09;
          // streets every few metres, lit orange
          vec2 cell = vec2(19.0, 18.0);
          vec2 p = vWorld.xz + vec2(0.0, 4.5);
          vec2 d = abs(fract(p / cell) - 0.5) * cell;
          float street = max(1.0 - smoothstep(1.2, 2.2, cell.x * 0.5 - d.x), 1.0 - smoothstep(1.2, 2.2, cell.y * 0.5 - d.y));
          col = mix(col, vec3(0.085, 0.045, 0.03), street);
          col += vec3(0.20, 0.09, 0.025) * street * (0.3 + 0.7 * vnoise(vWorld * 0.35));
          // cars
          float lane = 1.0 - smoothstep(0.2, 0.7, abs(cell.y * 0.5 - d.y - 0.6));
          float idz = floor(p.y / cell.y);
          float run = fract(vWorld.x / 41.0 + uTime * (0.06 + 0.03 * hash13(vec3(idz))) * (mod(idz, 2.0) * 2.0 - 1.0) + hash13(vec3(idz, 2.0, 1.0)));
          col += vec3(1.6, 1.25, 0.75) * lane * smoothstep(0.035, 0.0, abs(run - 0.5));
          col += vec3(1.5, 0.12, 0.08) * lane * smoothstep(0.02, 0.0, abs(run - 0.56));
          gl_FragColor = vec4(haze(col, vWorld), 1.0);
        }`,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, GROUND, -300);
  group.add(ground);

  /* ---- buildings ---- */
  const blocks = plan();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const walls = facadeMaterial(uniforms, new THREE.Color(0.034, 0.032, 0.05));
  group.add(
    instanced(box, walls, blocks.length, (i, o, info) => {
      const b = blocks[i];
      o.position.set(b.x, GROUND + b.h / 2, b.z);
      o.scale.set(b.w, b.h, b.d);
      info.set([b.seed, b.lit, 1, 0]);
    }),
  );
  const gabled = blocks.filter((b) => b.roof > 0);
  group.add(
    instanced(gableGeometry(), facadeMaterial(uniforms, new THREE.Color(0.03, 0.028, 0.045)), gabled.length,
      (i, o, info) => {
        const b = gabled[i];
        o.position.set(b.x, GROUND + b.h, b.z);
        o.rotation.y = b.turn;
        o.scale.set((b.turn ? b.d : b.w) * 1.04, b.roof, (b.turn ? b.w : b.d) * 1.04);
        info.set([b.seed, 0.12, 0.7, 0]);
      }),
  );
  const chimneys = blocks.filter((b) => b.z > -60 && rand() < 0.8);
  group.add(
    instanced(box, walls, chimneys.length, (i, o, info) => {
      const b = chimneys[i];
      o.position.set(b.x + b.w * 0.22, GROUND + b.h + b.roof * 0.6 + 0.5, b.z);
      o.scale.set(0.8, 1.8, 0.8);
      info.set([b.seed, 0, 1, 0]);
    }),
  );

  /* ---- the rest of our hotel ---- */
  const hotel: [number, number, number, number, number, number][] = [
    // x0, x1, y0, y1, z front, z back
    [-23, -4.62, GROUND, 5.4, -3.92, 5],
    [4.62, 23, GROUND, 5.4, -3.92, 5],
    [-4.62, 4.62, GROUND, -0.26, -3.86, 5],
  ];
  const stone = facadeMaterial(uniforms, new THREE.Color(0.07, 0.066, 0.085));
  group.add(
    instanced(box, stone, hotel.length, (i, o, info) => {
      const [x0, x1, y0, y1, z0, z1] = hotel[i];
      o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      o.scale.set(x1 - x0, y1 - y0, z1 - z0);
      info.set([0.31 + i * 0.13, 0.5, 1.05, 0]);
    }),
  );
  group.add(
    instanced(gableGeometry(), stone, 3, (i, o, info) => {
      const x = [-13.8, 13.8, 0][i];
      o.position.set(x, i === 2 ? 4.2 : 5.4, i === 2 ? 0.6 : 0.5);
      o.scale.set(i === 2 ? 9.4 : 18.6, i === 2 ? 2.4 : 2.6, i === 2 ? 8.6 : 9);
      info.set([0.5, 0, 0.6, 0]);
    }),
  );
  // neighbouring balconies along the facade
  const ledges: [number, number][] = [];
  for (const x of [-16.5, -9, 9, 16.5]) for (const y of [-0.3, -6.1, -11.9]) ledges.push([x, y]);
  for (const y of [-6.1, -11.9]) ledges.push([0, y]);
  const rail = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.062, 0.1) });
  const snowCap = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.11, 0.14, 0.23) });
  for (const [x, y] of ledges) {
    const slab = new THREE.Mesh(box, rail);
    slab.scale.set(4.6, 0.22, 1.5);
    slab.position.set(x, y, -4.6);
    const top = new THREE.Mesh(box, snowCap);
    top.scale.set(4.6, 0.12, 0.2);
    top.position.set(x, y + 1.02, -5.27);
    group.add(slab, top);
    for (let k = 0; k < 12; k++) {
      const post = new THREE.Mesh(box, rail);
      post.scale.set(0.09, 0.95, 0.09);
      post.position.set(x - 2.2 + k * 0.4, y + 0.55, -5.27);
      group.add(post);
    }
  }

  /* ---- lamps in the streets and along the river ---- */
  const lampPos: number[] = [];
  const lampCol: number[] = [];
  const lamp = (x: number, y: number, z: number, r: number, g: number, b: number) => {
    lampPos.push(x, y, z);
    lampCol.push(r, g, b);
  };
  for (let x = -260; x <= 260; x += 6.5) {
    lamp(x + rand(), GROUND + 3.4, RIVER_NEAR + 1.5, 2.6, 1.5, 0.55);
    lamp(x + rand() * 3, GROUND + 3.4, RIVER_FAR - 1.5, 2.6, 1.5, 0.55);
  }
  for (let i = 0; i < 1500; i++) {
    const x = (rand() - 0.5) * 460;
    const z = -12 - rand() * 300;
    if (z < RIVER_NEAR && z > RIVER_FAR) continue;
    const gx = Math.round(x / 19) * 19 + (rand() < 0.5 ? 9.5 : 8);
    const warm = rand() < 0.85;
    lamp(rand() < 0.5 ? gx : x, GROUND + 3 + rand() * 0.6, rand() < 0.5 ? z : Math.round((z + 4.5) / 18) * 18 - 13.5,
      warm ? 1.9 : 1.0, warm ? 1.05 : 1.3, warm ? 0.4 : 1.9);
  }

  /* ---- bridge ---- */
  const bridgeMat = facadeMaterial(uniforms, new THREE.Color(0.045, 0.04, 0.055));
  const bx = 24;
  const deck = new THREE.Mesh(box, bridgeMat);
  deck.scale.set(7, 1.2, RIVER_NEAR - RIVER_FAR + 4);
  deck.position.set(bx, GROUND + 5.2, (RIVER_NEAR + RIVER_FAR) / 2);
  deck.geometry = box.clone();
  deck.geometry.setAttribute("aInfo", new THREE.InstancedBufferAttribute(new Float32Array([0.2, 0, 1, 0]), 4));
  group.add(deck);
  const span = (RIVER_NEAR - RIVER_FAR) / 3;
  const archMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.045, 0.045, 0.072) });
  for (let i = 0; i < 3; i++) {
    for (const side of [-3.3, 3.3]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(span * 0.5, 0.55, 6, 24, Math.PI), archMat);
      arch.rotation.y = Math.PI / 2;
      arch.scale.y = 0.72;
      arch.position.set(bx + side, GROUND, RIVER_FAR + span * (i + 0.5));
      group.add(arch);
    }
  }
  for (let z = RIVER_FAR; z <= RIVER_NEAR; z += 4.75) {
    for (const side of [-3.4, 3.4]) lamp(bx + side, GROUND + 7.4, z, 2.6, 1.55, 0.6);
  }

  /* ---- clock tower ---- */
  const tower = new THREE.Group();
  const towerStone = facadeMaterial(uniforms, new THREE.Color(0.085, 0.07, 0.072));
  const towerParts: [number, number, number, number][] = [
    // y0, height, width, window scale
    [GROUND, 30, 8.4, 1.3],
    [GROUND + 30, 1.2, 9.6, 9],
    [GROUND + 31.2, 9.4, 8.8, 9],
    [GROUND + 40.6, 1.1, 9.8, 9],
    [GROUND + 41.7, 3.4, 6.2, 0.6],
  ];
  tower.add(
    instanced(box, towerStone, towerParts.length, (i, o, info) => {
      const [y, h, w, ws] = towerParts[i];
      o.position.set(0, y + h / 2, 0);
      o.scale.set(w, h, w);
      info.set([0.62, i === 0 || i === 4 ? 0.3 : 0, ws, 0]);
    }),
  );
  const spire = new THREE.Mesh(new THREE.ConeGeometry(4.6, 10, 4), new THREE.MeshBasicMaterial({ color: 0x141c33 }));
  spire.position.set(0, GROUND + 50.1, 0);
  spire.rotation.y = Math.PI / 4;
  tower.add(spire);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.1, 0.8) }));
  tip.position.set(0, GROUND + 55.4, 0);
  tower.add(tip);
  const faceTex = clockFace();
  faceTex.flipY = true;
  const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, color: new THREE.Color(1.06, 0.96, 0.76) });
  const handMat = new THREE.MeshBasicMaterial({ color: 0x120d08 });
  const hands: { hour: THREE.Object3D; minute: THREE.Object3D }[] = [];
  const faceY = GROUND + 35.9;
  for (let side = 0; side < 4; side++) {
    const mount = new THREE.Group();
    mount.rotation.y = (side * Math.PI) / 2;
    mount.position.y = faceY;
    const face = new THREE.Mesh(new THREE.CircleGeometry(3.5, 48), faceMat);
    face.position.z = 4.45;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(3.55, 0.28, 8, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.42, 0.28, 0.08) }));
    rim.position.z = 4.45;
    const make = (length: number, width: number) => {
      const pivot = new THREE.Group();
      const bar = new THREE.Mesh(box, handMat);
      bar.scale.set(width, length, 0.08);
      bar.position.y = length / 2 - 0.3;
      pivot.add(bar);
      pivot.position.z = 4.56;
      return pivot;
    };
    const hour = make(2.1, 0.34);
    const minute = make(3.05, 0.2);
    minute.position.z = 4.65;
    hands.push({ hour, minute });
    mount.add(face, rim, hour, minute);
    tower.add(mount);
  }
  tower.position.set(TOWER.x, 0, TOWER.z);
  tower.rotation.y = -Math.atan2(TOWER.x, -TOWER.z) * 0.9;
  group.add(tower);

  /* ---- a domed church and two spires on the far bank ---- */
  const copper = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.04, 0.085, 0.1) });
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 24, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.11, 0.085, 0.09) }));
  drum.position.set(52, GROUND + 12, -142);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(9.4, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), copper);
  dome.position.set(52, GROUND + 24, -142);
  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 2.6, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.42, 0.26, 0.11) }));
  cupola.position.set(52, GROUND + 34.2, -142);
  const finial = new THREE.Mesh(new THREE.ConeGeometry(1.5, 4.2, 12), copper);
  finial.position.set(52, GROUND + 37.6, -142);
  group.add(drum, dome, cupola, finial);
  lamp(52, GROUND + 40, -142, 2.6, 1.8, 0.8);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    lamp(52 + Math.cos(a) * 9.3, GROUND + 23.4, -142 + Math.sin(a) * 9.3, 2.2, 1.4, 0.6);
  }
  for (const [x, z, h] of [[-72, -128, 40], [105, -116, 33], [-128, -190, 52]] as const) {
    const shaft = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.075, 0.064, 0.085) }));
    shaft.scale.set(5, h, 5);
    shaft.position.set(x, GROUND + h / 2, z);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(3.6, 15, 8), copper);
    cap.position.set(x, GROUND + h + 7.5, z);
    group.add(shaft, cap);
    lamp(x, GROUND + h + 15.4, z, 2.6, 0.5, 0.35);
  }
  group.add(glowPoints(lampPos, lampCol, 1.15, uniforms, 0.18));

  /* ---- mountains ---- */
  for (const [dist, height, tone, seed] of [[380, 46, 0.055, 3], [440, 82, 0.075, 9]] as const) {
    const r = seeded(seed);
    const n = 180;
    const verts: number[] = [];
    const cols: number[] = [];
    let h = height * 0.5;
    const tops: number[] = [];
    for (let i = 0; i <= n; i++) {
      h += (r() - 0.5) * height * 0.22 + (height * 0.55 - h) * 0.06;
      tops.push(h + Math.sin(i * 0.21 + seed) * height * 0.18);
    }
    for (let i = 0; i < n; i++) {
      const a0 = -Math.PI * 0.85 + (i / n) * Math.PI * 1.7;
      const a1 = -Math.PI * 0.85 + ((i + 1) / n) * Math.PI * 1.7;
      const p = (a: number, y: number) => [Math.sin(a) * dist, y, -Math.cos(a) * dist];
      const quad = [p(a0, GROUND), p(a1, GROUND), p(a1, GROUND + tops[i + 1]), p(a0, GROUND), p(a1, GROUND + tops[i + 1]), p(a0, GROUND + tops[i])];
      const shade = [0, 0, 1, 0, 1, 1];
      quad.forEach((q, k) => {
        verts.push(...q);
        const t = shade[k];
        cols.push(HORIZON.r * (1 - t) + tone * 0.72 * t, HORIZON.g * (1 - t) + tone * 0.92 * t, HORIZON.b * (1 - t) + tone * 1.75 * t);
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    const range = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    range.renderOrder = -5;
    group.add(range);
  }

  /* ---- the river, mirroring the town and the fireworks ---- */
  const river = new Reflector(new THREE.PlaneGeometry(1400, RIVER_NEAR - RIVER_FAR), {
    textureWidth: 768,
    textureHeight: 768,
    clipBias: 0.003,
    multisample: 0,
    shader: {
      name: "river",
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vWorld;
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
          vUv = textureMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float uTime; varying vec4 vUv; varying vec3 vWorld;
        ${GLSL_NOISE}
        void main(){
          vec3 p = vec3(vWorld.x * 0.22, vWorld.z * 1.15, uTime * 0.5);
          float wx = vnoise(p) - 0.5 + (vnoise(p * 2.6) - 0.5) * 0.5;
          float wy = vnoise(p * 1.7 + 9.0) - 0.5 + (vnoise(p * 4.0) - 0.5) * 0.5;
          vec2 uv = vUv.xy / vUv.w + vec2(wx * 0.012, wy * 0.05);
          vec3 refl = vec3(0.0);
          for (int i = -3; i <= 3; i++) refl += texture2D(tDiffuse, uv + vec2(0.0, float(i) * 0.0055)).rgb;
          refl /= 7.0;
          vec3 col = vec3(0.004, 0.010, 0.024) + refl * (0.72 + wy * 0.5);
          // ice floes near the banks
          float bank = smoothstep(5.0, 0.0, min(abs(vWorld.z - (${RIVER_NEAR.toFixed(1)})), abs(vWorld.z - (${RIVER_FAR.toFixed(1)}))));
          float floe = smoothstep(0.62, 0.66, fbm(vec3(vWorld.x * 0.3 + uTime * 0.02, vWorld.z * 0.4, 0.0)) + bank * 0.14);
          col = mix(col, vec3(0.075, 0.10, 0.17), floe * 0.85);
          gl_FragColor = vec4(col, 1.0);
        }`,
    },
  });
  river.rotation.x = -Math.PI / 2;
  river.position.set(0, GROUND + 0.4, (RIVER_NEAR + RIVER_FAR) / 2);
  group.add(river);

  return {
    group,
    uniforms,
    /** seconds relative to midnight */
    update(time: number, clock: number) {
      uniforms.uTime.value = time;
      (river.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
      const minutes = (((clock / 60) % 720) + 720) % 720; // minutes past twelve
      for (const { hour, minute } of hands) {
        minute.rotation.z = -((minutes % 60) / 60) * Math.PI * 2;
        hour.rotation.z = -(minutes / 720) * Math.PI * 2;
      }
    },
  };
}
