// Everything on the far side of the glass.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { OCEAN, sea, seaMaterial } from "./glsl";
import { brassPlate, toTexture } from "./textures";

const TAU = Math.PI * 2;
let seed = 3812;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const between = (a: number, b: number) => a + rnd() * (b - a);
const pick = <T,>(list: T[]) => list[Math.floor(rnd() * list.length)];

function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise2(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * fx;
  const b = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * fx;
  return a + (b - a) * fy;
}

/** Height of the seabed. The hotel stands on a ledge above it. */
export function seabed(x: number, z: number): number {
  const d = Math.max(0, -z - 6);
  let h = -4.6;
  h += (noise2(x * 0.11, z * 0.11) - 0.5) * 3.2 * Math.min(1, d / 10);
  h += (noise2(x * 0.35, z * 0.35) - 0.5) * 0.9;
  h += Math.pow(noise2(x * 0.06 + 7, z * 0.06 + 3), 3) * 7 * Math.min(1, d / 18) * Math.min(1, Math.abs(x) / 9);
  return h;
}

/** Vertex-coloured surfaces standing in the water: rock, coral, hull, bone. */
function solidMaterial(options: { glow?: number; sway?: number; instanced?: boolean; rough?: number } = {}) {
  return seaMaterial({
    uniforms: { uSway: { value: options.sway ?? 0 }, uDots: { value: options.glow ?? 0 }, uRough: { value: options.rough ?? 0.25 } },
    vertexColors: true,
    vertexShader: /* glsl */ `
      uniform float uTime, uSway;
      varying vec3 vPos, vNormal, vColor;
      varying float vHeight;
      void main() {
        vec3 p = position;
        vec3 n = normal;
        vColor = color;
        vHeight = position.y;
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
          #ifdef USE_INSTANCING_COLOR
            vColor *= instanceColor;
          #endif
        #endif
        vec4 world = m * vec4(p, 1.0);
        float bend = uSway * position.y * position.y;
        world.x += sin(uTime * 0.9 + world.x * 1.7 + world.z) * bend;
        world.z += cos(uTime * 0.7 + world.z * 1.3) * bend * 0.6;
        vPos = world.xyz;
        vNormal = normalize(mat3(m) * n);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      ${OCEAN}
      uniform float uDots, uRough;
      varying vec3 vPos, vNormal, vColor;
      varying float vHeight;
      void main() {
        vec3 n = normalize(vNormal);
        float grain = fbm3(vPos * 3.1);
        n = normalize(n + (vec3(noise3(vPos * 6.0), noise3(vPos * 6.0 + 9.0), noise3(vPos * 6.0 + 19.0)) - 0.5) * uRough * 2.0);
        vec3 col = vColor * (0.55 + grain * 0.9) * waterLight(vPos, n);
        float spot = smoothstep(0.82, 0.9, noise3(vPos * 2.6));
        float pulse = 0.5 + 0.5 * sin(uTime * 1.3 + noise3(vPos * 0.6) * 12.0);
        col += uDots * spot * pulse * mix(vec3(0.05, 0.9, 0.8), vec3(0.45, 0.25, 1.0), noise3(vPos * 0.23)) * uGlow * 0.55;
        gl_FragColor = vec4(waterFog(col, vPos), 1.0);
      }`,
  });
}

function paintGeometry(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, tip?: THREE.ColorRepresentation) {
  const a = new THREE.Color(color);
  const b = tip === undefined ? a : new THREE.Color(tip);
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - min.y) / Math.max(1e-6, max.y - min.y);
    c.lerpColors(a, b, t * t).toArray(colors, i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

function lumpy(radius: number, detail: number, amount: number) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + (noise2(v.x * 2.2 + v.z, v.y * 2.2 - v.z) - 0.5) * amount + (noise2(v.z * 5, v.x * 5 + v.y) - 0.5) * amount * 0.4;
    v.multiplyScalar(k);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function scatter(mesh: THREE.InstancedMesh, place: (i: number, o: THREE.Object3D) => void) {
  const o = new THREE.Object3D();
  for (let i = 0; i < mesh.count; i++) {
    o.position.set(0, 0, 0);
    o.rotation.set(0, 0, 0);
    o.scale.set(1, 1, 1);
    place(i, o);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** A spot on the seabed in the view from the porthole. */
function viewSpot(near = 7, far = 34): [number, number] {
  const z = -between(near, far);
  const x = between(-1, 1) * (5 + -z * 0.75);
  return [x, z];
}

// ---------------------------------------------------------------------------

function backdrop() {
  const mat = seaMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${OCEAN}
      varying vec3 vPos;
      void main() {
        vec3 dir = normalize(vPos - cameraPosition);
        vec3 c = abyssColor(dir);
        // light from the hotel's floodlamp scattering in the water
        float beam = pow(max(0.0, dot(dir, normalize(vec3(0.0, 0.18, -1.0)))), 7.0);
        float streak = noise3(vec3(dir.x * 14.0 + sin(uTime * 0.1) * 0.6, dir.y * 2.0 - uTime * 0.03, 1.0));
        c += vec3(0.006, 0.028, 0.038) * beam * (0.55 + streak) * uFlood;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(120, 48, 24), mat);
  mesh.renderOrder = -10;
  return mesh;
}

function floor() {
  const geo = new THREE.PlaneGeometry(150, 100, 220, 160);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -40);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, seabed(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  paintGeometry(geo, "#4d5a58", "#8b8a72");
  return new THREE.Mesh(geo, solidMaterial({ glow: 0.35, rough: 0.35 }));
}

function rocks() {
  const geo = paintGeometry(lumpy(1, 3, 0.7), "#3b4246", "#5d5a50");
  const mesh = new THREE.InstancedMesh(geo, solidMaterial({ glow: 0.6, rough: 0.5 }), 150);
  return scatter(mesh, (i, o) => {
    let [x, z] = viewSpot(7, 40);
    const s = Math.pow(rnd(), 2.4) * 2.4 + 0.18;
    if (i < 10) {
      // a few big shoulders of rock framing the view
      x = (i % 2 ? 1 : -1) * between(7, 14);
      z = -between(9, 24);
      o.scale.set(between(1.5, 2.8), between(2, 4.2), between(1.5, 2.8));
    } else o.scale.set(s * between(0.8, 1.4), s * between(0.5, 1), s);
    o.position.set(x, seabed(x, z), z);
    o.rotation.set(rnd() * 0.4, rnd() * TAU, rnd() * 0.4);
  });
}

function reef() {
  const group = new THREE.Group();

  // Tube worms with red plumes, in clumps.
  const stalk = paintGeometry(new THREE.CylinderGeometry(0.05, 0.08, 1, 7, 6).translate(0, 0.5, 0), "#8d8370", "#e8e0cc");
  const plume = paintGeometry(new THREE.ConeGeometry(0.13, 0.34, 9, 3).rotateX(Math.PI).translate(0, 1.14, 0), "#e0342c", "#ff8a4a");
  const worm = mergeGeometries([stalk.toNonIndexed(), plume.toNonIndexed()])!;
  const worms = new THREE.InstancedMesh(worm, solidMaterial({ sway: 0.07 }), 340);
  const clumps = Array.from({ length: 16 }, () => viewSpot(7.5, 24));
  clumps[0] = [-3.4, -9.5];
  clumps[1] = [4.2, -10.5];
  scatter(worms, (i, o) => {
    const [cx, cz] = clumps[i % clumps.length];
    const x = cx + between(-0.8, 0.8);
    const z = cz + between(-0.8, 0.8);
    o.position.set(x, seabed(x, z) - 0.05, z);
    o.rotation.set(between(-0.25, 0.25), rnd() * TAU, between(-0.25, 0.25));
    const s = between(0.45, 1.5);
    o.scale.set(s, s * between(0.8, 1.7), s);
  });
  group.add(worms);

  // Glass sponges: open vases that glow from inside.
  const profile = [new THREE.Vector2(0.04, 0), new THREE.Vector2(0.09, 0.2), new THREE.Vector2(0.14, 0.55), new THREE.Vector2(0.24, 0.85), new THREE.Vector2(0.21, 0.88)];
  const sponge = paintGeometry(new THREE.LatheGeometry(profile, 16), "#4a6a72", "#bfe8e0");
  const sponges = new THREE.InstancedMesh(sponge, solidMaterial({ glow: 0.8, sway: 0.015 }), 70);
  (sponges.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
  scatter(sponges, (i, o) => {
    const [x, z] = i < 8 ? [between(-6, 6), -between(7, 11)] : viewSpot(8, 30);
    o.position.set(x, seabed(x, z), z);
    o.rotation.set(between(-0.3, 0.3), rnd() * TAU, between(-0.3, 0.3));
    o.scale.setScalar(between(0.5, 1.7));
  });
  group.add(sponges);

  // Sea whips and pens with shining tips.
  const whip = new THREE.CylinderGeometry(0.006, 0.028, 1.6, 5, 14).translate(0, 0.8, 0);
  const whipMat = seaMaterial({
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vPos; varying float vT; varying float vSeed;
      void main() {
        mat4 m = modelMatrix * instanceMatrix;
        vec4 world = m * vec4(position, 1.0);
        vT = position.y / 1.6;
        vSeed = instanceMatrix[3].x * 3.1 + instanceMatrix[3].z;
        world.x += sin(uTime * 0.8 + vSeed + position.y * 2.4) * vT * vT * 0.45;
        world.z += cos(uTime * 0.6 + vSeed * 1.7 + position.y * 2.0) * vT * vT * 0.3;
        vPos = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      ${OCEAN}
      varying vec3 vPos; varying float vT; varying float vSeed;
      void main() {
        vec3 tint = 0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + vSeed * 0.7);
        tint = mix(tint, vec3(0.2, 1.0, 0.85), 0.55);
        vec3 col = vec3(0.25, 0.12, 0.2) * waterLight(vPos, vec3(0.0, 0.4, 0.9));
        float wave = pow(0.5 + 0.5 * sin(vT * 9.0 - uTime * 2.2 + vSeed), 6.0);
        col += tint * (pow(vT, 5.0) * 2.2 + wave * vT * 0.9) * uGlow * 0.75;
        gl_FragColor = vec4(waterFog(col, vPos) + tint * pow(vT, 6.0) * uGlow * 0.3 * fogKeep(vPos), 1.0);
      }`,
  });
  const whips = new THREE.InstancedMesh(whip, whipMat, 260);
  const beds = Array.from({ length: 12 }, () => viewSpot(7.5, 28));
  beds[0] = [2.6, -8.5];
  beds[1] = [-5, -12];
  scatter(whips, (i, o) => {
    const [cx, cz] = beds[i % beds.length];
    const x = cx + between(-1.1, 1.1);
    const z = cz + between(-1.1, 1.1);
    o.position.set(x, seabed(x, z), z);
    o.scale.setScalar(between(0.4, 1.4));
  });
  whips.frustumCulled = false;
  group.add(whips);

  // Brain corals and sea fans in warm colours, to catch the floodlight.
  const coral = paintGeometry(lumpy(0.45, 3, 0.55), "#7a3f5c", "#e59a7a");
  const corals = new THREE.InstancedMesh(coral, solidMaterial({ glow: 0.5, rough: 0.6 }), 90);
  const tints = ["#ffffff", "#ffb46a", "#8ad0ff", "#d98cff", "#9bffc0"].map((c) => new THREE.Color(c));
  scatter(corals, (i, o) => {
    const [x, z] = viewSpot(7, 28);
    o.position.set(x, seabed(x, z) + 0.05, z);
    o.scale.set(between(0.4, 1.3), between(0.3, 0.9), between(0.4, 1.3));
    o.rotation.y = rnd() * TAU;
    corals.setColorAt(i, pick(tints));
  });
  group.add(corals);
  return group;
}

/** A whale that came to rest a long time ago. */
function whaleFall() {
  const parts: THREE.BufferGeometry[] = [];
  const spine = new THREE.CatmullRomCurve3([new THREE.Vector3(-5, 0.6, 0), new THREE.Vector3(-2, 1.1, 0.2), new THREE.Vector3(1.5, 1, 0), new THREE.Vector3(4, 0.5, -0.4), new THREE.Vector3(6.5, 0.15, -0.3)]);
  for (let i = 0; i <= 26; i++) {
    const p = spine.getPoint(i / 26);
    parts.push(new THREE.SphereGeometry(0.22 - i * 0.004, 8, 6).scale(0.8, 1, 1).translate(p.x, p.y, p.z).toNonIndexed());
  }
  for (let i = 0; i < 9; i++) {
    const p = spine.getPoint(0.12 + i * 0.062);
    const r = 1.55 - Math.abs(i - 3) * 0.14;
    for (const s of [-1, 1]) {
      const rib = new THREE.CatmullRomCurve3([p, new THREE.Vector3(p.x - 0.1, p.y + 0.15, p.z + s * r * 0.55), new THREE.Vector3(p.x - 0.25, p.y - r * 0.45, p.z + s * r * 0.95), new THREE.Vector3(p.x - 0.35, p.y - r, p.z + s * r * 0.62)]);
      parts.push(new THREE.TubeGeometry(rib, 18, 0.075, 6).toNonIndexed());
    }
  }
  for (const s of [-1, 1]) {
    const jaw = new THREE.CatmullRomCurve3([new THREE.Vector3(-5, 0.6, s * 0.25), new THREE.Vector3(-6.6, 0.1, s * 0.85), new THREE.Vector3(-8.6, -0.1, s * 0.12)]);
    parts.push(new THREE.TubeGeometry(jaw, 24, 0.16, 8).toNonIndexed());
  }
  parts.push(new THREE.SphereGeometry(0.75, 14, 10).scale(1.3, 0.55, 0.9).translate(-5.5, 0.65, 0).toNonIndexed());
  const geo = paintGeometry(mergeGeometries(parts)!, "#8d8a7b", "#d8d3bd");
  const mesh = new THREE.Mesh(geo, solidMaterial({ glow: 0.9, rough: 0.4 }));
  mesh.position.set(-10, -3.4, -19);
  mesh.rotation.y = -0.45;
  return mesh;
}

function sprites(count: number, fill: (i: number) => { p: [number, number, number]; size: number; color: THREE.Color; seed: number }, motion: string, soft = 1) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const s = fill(i);
    pos.set(s.p, i * 3);
    s.color.toArray(color, i * 3);
    size[i] = s.size;
    seeds[i] = s.seed;
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  const mat = seaMaterial({
    uniforms: { uSoft: { value: soft } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime, uFlood, uGlow, uScare, uPixel;
      attribute vec3 aColor; attribute float aSize; attribute float aSeed;
      varying vec3 vColor; varying vec3 vPos;
      void main() {
        vec3 p = position;
        vec3 col = aColor;
        float size = aSize;
        ${motion}
        vPos = (modelMatrix * vec4(p, 1.0)).xyz;
        vec4 mv = viewMatrix * vec4(vPos, 1.0);
        vColor = col;
        gl_PointSize = clamp(size * uPixel * 600.0 / -mv.z, 0.0, 220.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      ${OCEAN}
      uniform float uSoft;
      varying vec3 vColor; varying vec3 vPos;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = pow(max(0.0, 1.0 - d), 1.0 + uSoft);
        gl_FragColor = vec4(vColor * a * fogKeep(vPos), 1.0);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

function marineSnow() {
  return sprites(
    4200,
    () => ({
      p: [between(-14, 14), between(-5, 9), -between(4.8, 26)],
      size: between(0.008, 0.028),
      color: new THREE.Color("#a9d3dc").multiplyScalar(between(0.15, 0.55)),
      seed: rnd() * 100,
    }),
    /* glsl */ `
      p.y = mod(p.y - uTime * (0.05 + fract(aSeed) * 0.09) + 5.0, 14.0) - 5.0;
      p.x += sin(uTime * 0.17 + aSeed) * 0.35;
      p.z += cos(uTime * 0.13 + aSeed * 1.3) * 0.25;
      col *= 0.35 + uFlood * 0.9;
    `,
    0.4,
  );
}

/** Tiny lights that wake when the room goes dark. */
function plankton() {
  return sprites(
    1600,
    () => ({
      p: [between(-9, 9), between(-3, 7), -between(4.9, 17)],
      size: between(0.015, 0.06),
      color: new THREE.Color(pick(["#3affd8", "#48b9ff", "#7affa0", "#b388ff"])),
      seed: rnd() * 100,
    }),
    /* glsl */ `
      p += vec3(sin(uTime * 0.23 + aSeed), sin(uTime * 0.31 + aSeed * 2.0), cos(uTime * 0.19 + aSeed)) * 0.5;
      float blink = pow(0.5 + 0.5 * sin(uTime * (0.6 + fract(aSeed * 7.0)) + aSeed * 9.0), 8.0);
      col *= blink * (uGlow - 0.75) * 1.5;
    `,
  );
}

function vents() {
  const group = new THREE.Group();
  const sites: [number, number, number][] = [
    [7.5, -15, 3.4],
    [9.2, -17.5, 2.2],
    [6.2, -18, 1.5],
  ];
  for (const [x, z, h] of sites) {
    const geo = new THREE.CylinderGeometry(0.22, 0.95, h, 14, 24, true);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const a = Math.atan2(pos.getZ(i), pos.getX(i));
      const k = 1 + (noise2(a * 3 + x, y * 2.4) - 0.5) * 0.9;
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
    }
    geo.computeVertexNormals();
    paintGeometry(geo, "#3a2a22", "#7a5030");
    const chimney = new THREE.Mesh(geo, solidMaterial({ glow: 0.4, rough: 0.6 }));
    chimney.position.set(x, seabed(x, z) + h / 2 - 0.15, z);
    group.add(chimney);
    const top = chimney.position.y + h / 2;
    const smoke = sprites(
      90,
      () => ({ p: [x, top, z], size: between(0.35, 0.85), color: new THREE.Color("#3a5660"), seed: rnd() }),
      /* glsl */ `
        float age = fract(aSeed + uTime * 0.07);
        p.y += age * 7.0;
        p.x += sin(age * 9.0 + aSeed * 30.0) * age * 0.9 + age * age * 1.4;
        p.z += cos(age * 7.0 + aSeed * 40.0) * age * 0.7;
        size *= 0.35 + age * 2.0;
        col *= (1.0 - age) * 0.28 * (0.35 + uFlood) * smoothstep(0.0, 0.1, age);
      `,
    );
    const embers = sprites(
      26,
      () => ({ p: [x, top, z], size: between(0.04, 0.22), color: new THREE.Color("#ff7a2a").multiplyScalar(1.4), seed: rnd() }),
      /* glsl */ `
        float age = fract(aSeed * 13.0 + uTime * 0.3);
        p.y += age * 1.3 - 0.05;
        p.x += sin(aSeed * 50.0 + age * 5.0) * 0.2;
        p.z += cos(aSeed * 70.0) * 0.2;
        col *= (1.0 - age) * (1.0 - age);
      `,
    );
    group.add(smoke, embers);
  }
  return group;
}

/** The other rooms of the hotel, out along the trench. */
function neighbours() {
  const group = new THREE.Group();
  const hull: THREE.BufferGeometry[] = [];
  const lights: { p: THREE.Vector3; size: number; color: THREE.Color }[] = [];
  const panes: THREE.BufferGeometry[] = [];
  const paneColors = ["#ffb45e", "#ffd98a", "#7fe0ff", "#ff8fae", "#b7ff9a"];
  const rooms: [number, number, number, number, string][] = [
    [-17, 0.4, -30, 2.3, paneColors[0]],
    [-9, 2.6, -46, 3.0, paneColors[1]],
    [13, 1.2, -33, 2.5, paneColors[2]],
    [24, 3.4, -48, 3.3, paneColors[3]],
    [-30, 2.4, -44, 2.8, paneColors[4]],
    [3, -0.6, -58, 2.6, paneColors[0]],
  ];
  const add = (g: THREE.BufferGeometry, color: string) => hull.push(paintGeometry(g.index ? g.toNonIndexed() : g, color));
  for (const [x, y, z, r, tint] of rooms) {
    add(new THREE.SphereGeometry(r, 24, 18).translate(x, y, z), "#56666a");
    add(new THREE.TorusGeometry(r * 1.01, r * 0.05, 8, 48).rotateX(Math.PI / 2).translate(x, y - r * 0.28, z), "#8a6a34");
    add(new THREE.CylinderGeometry(r * 0.22, r * 0.3, r * 0.25, 16).translate(x, y + r * 1.02, z), "#8a6a34");
    const ground = seabed(x, z);
    for (const a of [0.4, 2.5, 4.6]) {
      const top = new THREE.Vector3(x + Math.cos(a) * r * 0.55, y - r * 0.7, z + Math.sin(a) * r * 0.55);
      const foot = new THREE.Vector3(x + Math.cos(a) * r * 1.25, ground, z + Math.sin(a) * r * 1.25);
      add(new THREE.TubeGeometry(new THREE.LineCurve3(top, foot), 1, r * 0.06, 6), "#3f4a4c");
    }
    const count = Math.round(r * 2.2);
    for (let i = 0; i < count; i++) {
      const az = (i / count - 0.5) * 2.1 + Math.atan2(-x, -z);
      const dir = new THREE.Vector3(Math.sin(az), 0.08 + (i % 3 === 1 ? 0.32 : 0), Math.cos(az)).normalize();
      const p = dir.clone().multiplyScalar(r * 1.012).add(new THREE.Vector3(x, y, z));
      const pane = new THREE.CircleGeometry(r * 0.13, 20);
      pane.lookAt(dir);
      pane.translate(p.x, p.y, p.z);
      paintGeometry(pane, tint);
      panes.push(pane.toNonIndexed());
      lights.push({ p: p.clone().addScaledVector(dir, 0.2), size: r * 0.55, color: new THREE.Color(tint).multiplyScalar(0.16) });
    }
    lights.push({ p: new THREE.Vector3(x, y + r * 1.25, z), size: 0.6, color: new THREE.Color("#ff4040") });
  }
  // corridors between the rooms, one of them running back to ours
  const links: [THREE.Vector3, THREE.Vector3][] = [
    [new THREE.Vector3(-17, -0.4, -30), new THREE.Vector3(-9, 1.4, -46)],
    [new THREE.Vector3(-17, -0.4, -30), new THREE.Vector3(-30, 1.4, -44)],
    [new THREE.Vector3(13, 0.3, -33), new THREE.Vector3(24, 2.4, -48)],
    [new THREE.Vector3(-9, 1.4, -46), new THREE.Vector3(3, -1.2, -58)],
    [new THREE.Vector3(-5, -1.4, -2), new THREE.Vector3(-17, -0.6, -30)],
  ];
  for (const [a, b] of links) {
    const mid = a.clone().lerp(b, 0.5);
    mid.y -= 1.2;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    add(new THREE.TubeGeometry(curve, 30, 0.34, 8), "#33464a");
    for (let i = 1; i < 14; i++) {
      const p = curve.getPoint(i / 14);
      p.y += 0.42;
      lights.push({ p, size: 0.24, color: new THREE.Color("#ffcf80").multiplyScalar(0.8) });
    }
  }
  const body = new THREE.Mesh(mergeGeometries(hull)!, solidMaterial({ rough: 0.15 }));
  const paneMat = seaMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    vertexShader: `varying vec3 vPos, vColor; void main(){ vColor = color; vPos = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vPos,1.0); }`,
    fragmentShader: `${OCEAN} varying vec3 vPos, vColor; void main(){ gl_FragColor = vec4(vColor * 1.5 * fogKeep(vPos) + abyssColor(normalize(vPos - cameraPosition)) * 0.6, 1.0); }`,
  });
  group.add(body, new THREE.Mesh(mergeGeometries(panes)!, paneMat));
  group.add(sprites(lights.length, (i) => ({ p: lights[i].p.toArray() as [number, number, number], size: lights[i].size, color: lights[i].color, seed: rnd() }), "col *= 0.9 + 0.1 * sin(uTime * 2.0 + aSeed * 40.0);", 1.6));
  return group;
}

// ---------------------------------------------------------------------------
// Swimmers
// ---------------------------------------------------------------------------

function fishGeometry() {
  const body = new THREE.SphereGeometry(0.5, 12, 8).scale(1, 0.34, 0.16);
  const tail = new THREE.BufferGeometry();
  tail.setAttribute("position", new THREE.Float32BufferAttribute([-0.44, 0, 0, -0.72, 0.19, 0, -0.62, 0, 0, -0.44, 0, 0, -0.62, 0, 0, -0.72, -0.19, 0], 3));
  tail.computeVertexNormals();
  tail.setAttribute("uv", new THREE.Float32BufferAttribute(new Array(12).fill(0), 2));
  return mergeGeometries([body.toNonIndexed(), tail])!;
}

/** A shoal circling a point, moved entirely on the graphics card. */
function shoal(count: number, center: THREE.Vector3, radius: number, size: number, color: string, glow: number, speed: number) {
  const geo = new THREE.InstancedBufferGeometry();
  const base = fishGeometry();
  geo.setAttribute("position", base.attributes.position);
  geo.setAttribute("normal", base.attributes.normal);
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) data.set([between(-1, 1), between(-1, 1), rnd(), between(0.65, 1.25)], i * 4);
  geo.setAttribute("aFish", new THREE.InstancedBufferAttribute(data, 4));
  geo.instanceCount = count;
  const mat = seaMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uCenter: { value: center },
      uRadius: { value: radius },
      uSize: { value: size },
      uColor: { value: new THREE.Color(color) },
      uShine: { value: glow },
      uSpeed: { value: speed },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uScare, uRadius, uSize, uSpeed;
      uniform vec3 uCenter;
      attribute vec4 aFish;
      varying vec3 vPos, vNormal, vLocal;
      varying float vPhase;
      vec3 path(float t) {
        float r = uRadius * (1.0 + aFish.x * 0.28);
        return uCenter + vec3(sin(t) * r * 1.5, sin(t * 2.0 + 1.0) * 0.35 + aFish.y * 0.7 + sin(t * 3.0 + aFish.z * 6.0) * 0.12, cos(t) * r * 0.55 + aFish.x * 0.6);
      }
      void main() {
        float t = uTime * uSpeed + aFish.z * 2.4 + sin(uTime * 0.21 + aFish.x * 9.0) * 0.12;
        vec3 c = path(t);
        vec3 ahead = path(t + 0.04);
        vec3 away = normalize(c - vec3(0.0, 1.8, -4.4) + vec3(aFish.x, aFish.y, -0.4));
        c += away * uScare * (7.0 + aFish.w * 6.0);
        vec3 f = normalize(mix(ahead - c + away * uScare * 6.0, away, uScare * 0.85));
        vec3 s = normalize(cross(f, vec3(0.0, 1.0, 0.0)));
        vec3 u = cross(s, f);
        vec3 p = position;
        p.z += sin(uTime * (9.0 + aFish.w * 3.0 + uScare * 14.0) + aFish.z * 40.0 + p.x * 4.0) * 0.14 * (0.5 - p.x);
        mat3 m = mat3(f, u, s);
        vPos = c + m * p * uSize * aFish.w;
        vNormal = m * normal;
        vLocal = position;
        vPhase = aFish.z;
        gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${OCEAN}
      uniform vec3 uColor; uniform float uShine;
      varying vec3 vPos, vNormal, vLocal;
      varying float vPhase;
      void main() {
        vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 v = normalize(cameraPosition - vPos);
        vec3 col = uColor * waterLight(vPos, n) * 1.2;
        float flash = pow(max(0.0, dot(reflect(-v, n), normalize(vec3(0.1, 0.9, -0.3)))), 12.0);
        col += uColor * flash * (0.25 + uFlood * 0.8);
        float stripe = smoothstep(0.035, 0.0, abs(vLocal.y + 0.05)) * step(-0.3, vLocal.x) * step(0.45, fract(vLocal.x * 9.0));
        col += vec3(0.1, 0.85, 1.0) * stripe * uShine * uGlow * 1.3 * (0.6 + 0.4 * sin(uTime * 3.0 + vPhase * 30.0));
        float eye = smoothstep(0.035, 0.015, length(vLocal.xy - vec2(0.33, 0.035)));
        col = mix(col, vec3(0.4, 0.8, 0.7) * (0.3 + uShine), eye);
        gl_FragColor = vec4(waterFog(col, vPos), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

function jellyfish(color: string, size: number) {
  const group = new THREE.Group();
  const tint = new THREE.Color(color);
  const uniforms = { uTint: { value: tint }, uPhase: { value: rnd() * TAU } };
  const common = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms };
  const fragment = /* glsl */ `
    ${OCEAN}
    uniform vec3 uTint;
    varying vec3 vPos, vNormal, vLocal;
    void main() {
      vec3 v = normalize(cameraPosition - vPos);
      float rim = pow(1.0 - abs(dot(normalize(vNormal), v)), 2.0);
      float ang = atan(vLocal.z, vLocal.x);
      float ribs = pow(abs(sin(ang * 8.0)), 24.0) * smoothstep(0.95, 0.2, vLocal.y);
      float hem = smoothstep(0.16, 0.0, abs(vLocal.y + 0.02)) * (0.6 + 0.4 * sin(ang * 32.0));
      float a = rim * 0.55 + ribs * 0.35 + hem * 0.6 + 0.035;
      vec3 c = uTint * a * (0.45 + uGlow * 0.55) + vec3(0.5, 0.7, 0.8) * rim * uFlood * 0.08;
      gl_FragColor = vec4(c * fogKeep(vPos), 1.0);
    }`;
  const bell = new THREE.Mesh(
    new THREE.SphereGeometry(1, 40, 20, 0, TAU, 0, Math.PI * 0.56),
    seaMaterial({
      ...common,
      vertexShader: /* glsl */ `
        uniform float uTime, uPhase;
        varying vec3 vPos, vNormal, vLocal;
        void main() {
          vec3 p = position;
          float beat = sin(uTime * 2.1 + uPhase);
          float low = 1.0 - max(p.y, 0.0);
          p.xz *= 1.0 + beat * 0.2 * low - 0.05;
          p.y = p.y * (0.72 - beat * 0.09) + sin(atan(p.z, p.x) * 16.0) * 0.025 * low * low;
          vLocal = position;
          vPos = (modelMatrix * vec4(p, 1.0)).xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }`,
      fragmentShader: fragment,
    }),
  );
  group.add(bell);
  const strands: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 14; i++) {
    const oral = i < 4;
    const a = (i / (oral ? 4 : 10)) * TAU + (oral ? 0.4 : 0);
    const r = oral ? 0.18 : 0.88;
    const len = oral ? between(1.3, 2) : between(2, 3.6);
    const g = new THREE.PlaneGeometry(oral ? 0.16 : 0.028, len, 1, 30).translate(0, -len / 2, 0);
    g.rotateY(rnd() * TAU);
    g.translate(Math.cos(a) * r, 0, Math.sin(a) * r);
    strands.push(g);
  }
  const tentacles = new THREE.Mesh(
    mergeGeometries(strands)!,
    seaMaterial({
      ...common,
      vertexShader: /* glsl */ `
        uniform float uTime, uPhase;
        varying vec3 vPos, vNormal, vLocal;
        void main() {
          vec3 p = position;
          float d = -p.y;
          p.x += sin(uTime * 1.5 + uPhase - d * 2.6 + position.z * 4.0) * 0.11 * d;
          p.z += cos(uTime * 1.2 + uPhase - d * 2.1 + position.x * 4.0) * 0.11 * d;
          p.xz *= 1.0 + sin(uTime * 2.1 + uPhase - d * 1.6) * 0.12;
          vLocal = position;
          vPos = (modelMatrix * vec4(p, 1.0)).xyz;
          vNormal = vec3(0.0, 0.0, 1.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${OCEAN}
        uniform vec3 uTint;
        varying vec3 vPos, vNormal, vLocal;
        void main() {
          float d = -vLocal.y;
          float bead = pow(0.5 + 0.5 * sin(d * 22.0 - uTime * 3.0), 10.0);
          vec3 c = uTint * (0.14 + bead * 0.55) * exp(-d * 0.45) * (0.4 + uGlow * 0.6);
          gl_FragColor = vec4(c * fogKeep(vPos), 1.0);
        }`,
    }),
  );
  group.add(tentacles);
  group.scale.setScalar(size);
  group.traverse((o) => (o.frustumCulled = false));
  return group;
}

/** A long colony of lights that drifts past, one bead after another. */
function siphonophore() {
  return sprites(
    150,
    (i) => ({
      p: [i / 150, 0, 0],
      size: i % 9 === 0 ? 0.17 : 0.06,
      color: new THREE.Color(i % 9 === 0 ? "#ff9ad0" : i % 3 === 0 ? "#57ffe0" : "#4a7cff"),
      seed: i,
    }),
    /* glsl */ `
      float t = uTime * 0.055 - position.x * 0.9;
      p = vec3(sin(t * 1.3) * 8.5 + sin(t * 7.0) * 0.5, 2.3 + sin(t * 2.9) * 1.7 + sin(t * 11.0) * 0.25, -11.5 + cos(t * 1.3) * 3.5 + cos(t * 5.0) * 0.6);
      if (mod(aSeed, 3.0) > 1.5) p += vec3(sin(aSeed + uTime), -0.22, cos(aSeed * 2.0 + uTime)) * 0.18;
      col *= (0.45 + 0.55 * pow(0.5 + 0.5 * sin(aSeed * 0.35 - uTime * 2.6), 4.0)) * (0.3 + uGlow * 0.5);
    `,
    0.8,
  );
}

function angler() {
  const group = new THREE.Group();
  const body = lumpy(0.55, 4, 0.18).scale(1.25, 0.9, 0.7);
  const tail = new THREE.ConeGeometry(0.32, 0.8, 8).rotateZ(-Math.PI / 2).translate(-0.9, 0, 0);
  const fin = new THREE.ConeGeometry(0.3, 0.5, 3).scale(1, 1, 0.1).rotateZ(Math.PI / 2).translate(-1.4, 0, 0);
  const teeth: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 15 - 0.5) * 2.2;
    const up = i % 2 ? 1 : -1;
    const g = new THREE.ConeGeometry(0.025, 0.2, 4);
    if (up > 0) g.rotateX(Math.PI);
    g.translate(Math.cos(a) * 0.63, up * 0.05 - 0.1, Math.sin(a) * 0.34);
    teeth.push(paintGeometry(g.toNonIndexed(), "#d8e8dc"));
  }
  const stalk = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.35, 0.42, 0), new THREE.Vector3(0.6, 0.85, 0), new THREE.Vector3(1.0, 0.8, 0), new THREE.Vector3(1.12, 0.55, 0)]), 20, 0.018, 5);
  const parts = [body, tail, fin, stalk].map((g) => paintGeometry(g.index ? g.toNonIndexed() : g, "#2b2230", "#4a3540"));
  group.add(new THREE.Mesh(mergeGeometries([...parts, ...teeth])!, solidMaterial({ rough: 0.5 })));
  group.add(
    sprites(
      4,
      (i) => ({
        p: ([[1.12, 0.55, 0], [1.12, 0.55, 0], [0.42, 0.16, 0.36], [0.42, 0.16, -0.36]] as [number, number, number][])[i],
        size: [0.55, 0.12, 0.09, 0.09][i],
        color: new THREE.Color(["#3a8c5a", "#e8ffd0", "#d8e8a0", "#d8e8a0"][i]),
        seed: i,
      }),
      "col *= 0.8 + 0.2 * sin(uTime * 3.0 + aSeed);",
      0.9,
    ),
  );
  return group;
}

/** The outside of our own room, seen on arrival. */
function ownHull() {
  const group = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, color: string) => parts.push(paintGeometry(g.index ? g.toNonIndexed() : g, color));
  const cy = 1.85;
  // the face plate around the porthole, and the barrel behind it
  add(new THREE.RingGeometry(1.57, 4.7, 96, 4).rotateY(Math.PI).translate(0, cy, -4.52), "#4f6468");
  add(new THREE.CylinderGeometry(4.7, 4.7, 9.4, 64, 1, true).rotateX(Math.PI / 2).translate(0, cy, 0.18), "#3b4e52");
  add(new THREE.CircleGeometry(4.7, 64).translate(0, cy, 4.88), "#2f3f42");
  add(new THREE.TorusGeometry(1.75, 0.2, 14, 96).translate(0, cy, -4.54), "#b08a46");
  add(new THREE.TorusGeometry(2.2, 0.06, 8, 96).translate(0, cy, -4.54), "#8d5c3c");
  add(new THREE.TorusGeometry(4.66, 0.17, 10, 96).translate(0, cy, -4.52), "#8a6a34");
  for (const z of [-2, 0.6, 3.2]) add(new THREE.TorusGeometry(4.72, 0.11, 8, 80).translate(0, cy, z), "#8a6a34");
  for (const [r, n] of [[2.02, 30], [4.38, 60], [3.05, 16]] as const) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      if (r === 3.05 && Math.sin(a) > 0.95) continue; // the name plate goes here
      add(new THREE.SphereGeometry(r === 3.05 ? 0.09 : 0.055, 8, 6).translate(Math.cos(a) * r, cy + Math.sin(a) * r, -4.54), "#c9a45a");
    }
  }
  for (let i = 0; i < 4; i++) {
    const x = i % 2 ? 3.1 : -3.1;
    const z = i < 2 ? -3.4 : 3.4;
    add(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(x, -1.4, z), new THREE.Vector3(x * 1.55, -5.6, z * 1.15)), 1, 0.24, 8), "#4a5250");
    add(new THREE.CylinderGeometry(0.7, 0.8, 0.3, 12).translate(x * 1.55, -5.4, z * 1.15), "#4a5250");
  }
  // the floodlamp
  add(new THREE.CylinderGeometry(0.42, 0.24, 0.5, 20).rotateX(-2.09).translate(0, 6.85, -5.0), "#6c7672");
  add(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, 6.4, -4.55), new THREE.Vector3(0, 6.85, -4.95)), 1, 0.17, 10), "#6c7672");
  group.add(new THREE.Mesh(mergeGeometries(parts)!, solidMaterial({ rough: 0.12 })));
  (group.children[0] as THREE.Mesh).material = solidMaterial({ rough: 0.12 });
  ((group.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).side = THREE.DoubleSide;

  const plate = toTexture(brassPlate([{ text: "XI", size: 120, bold: true }, { text: "THE NIGHT PORTER SUITE", size: 30 }], 512, 220), { flipY: true });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.82), new THREE.MeshBasicMaterial({ map: plate, color: "#8a8a8a" }));
  sign.position.set(0, cy + 2.95, -4.57);
  sign.rotation.y = Math.PI;
  group.add(sign);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.36, 24), new THREE.MeshBasicMaterial({ color: "#a9d8de" }));
  lens.position.set(0, 6.72, -5.23);
  lens.lookAt(0, 6.22, -6.1);
  group.add(lens);
  group.add(
    sprites(
      8,
      (i) => ({
        p: i === 0 ? [0, 6.7, -5.3] : [Math.cos((i / 7) * TAU) * 4.5, cy + Math.sin((i / 7) * TAU) * 4.5, -4.75],
        size: i === 0 ? 1.6 : 0.35,
        color: new THREE.Color(i === 0 ? "#9fd8e8" : i % 2 ? "#ffb45e" : "#5fe8d0"),
        seed: i,
      }),
      "if (aSeed < 0.5) col *= uFlood; else col *= 0.75 + 0.25 * sin(uTime * 1.7 + aSeed * 2.0);",
      1.4,
    ),
  );
  return group;
}

// ---------------------------------------------------------------------------

export function createOcean() {
  seed = 3812;
  const group = new THREE.Group();
  group.add(backdrop(), floor(), rocks(), reef(), whaleFall(), marineSnow(), plankton(), vents(), neighbours(), siphonophore(), ownHull());

  group.add(shoal(150, new THREE.Vector3(-1, 1.3, -11), 3.6, 0.3, "#8fb4c4", 0.15, 0.16));
  group.add(shoal(46, new THREE.Vector3(2.5, 0.2, -8.6), 2.6, 0.26, "#3b4a68", 1.0, -0.21));
  group.add(shoal(90, new THREE.Vector3(5, 4, -19), 4.5, 0.42, "#c9a98a", 0.0, 0.1));

  const jellies = [
    { c: "#ff5fae", s: 0.55, x: -2.3, y: 2.6, z: -8.2, p: 0 },
    { c: "#58e8ff", s: 0.34, x: 2.6, y: 0.9, z: -7.4, p: 2 },
    { c: "#a67bff", s: 0.9, x: 4.6, y: 2.8, z: -13, p: 4 },
    { c: "#58e8ff", s: 0.5, x: -6.5, y: 0.6, z: -13.5, p: 1 },
    { c: "#ffa45c", s: 0.3, x: 0.9, y: 3.3, z: -9.8, p: 3 },
    { c: "#ff5fae", s: 0.7, x: -9, y: 4.6, z: -22, p: 5 },
    { c: "#7dffb0", s: 0.6, x: 10, y: 1, z: -20, p: 2.5 },
  ].map((j) => ({ ...j, mesh: jellyfish(j.c, j.s) }));
  for (const j of jellies) group.add(j.mesh);

  const fiend = angler();
  group.add(fiend);

  let scare = 0;
  let scareHold = 0;

  return {
    group,
    /** Sends the small fry running for `seconds`. */
    startle(seconds: number) {
      scareHold = Math.max(scareHold, seconds);
    },
    update(t: number, dt: number) {
      sea.uTime.value = t;
      scareHold = Math.max(0, scareHold - dt);
      const goal = scareHold > 0 ? 1 : 0;
      scare += (goal - scare) * Math.min(1, dt * (goal ? 2.6 : 0.35));
      sea.uScare.value = scare;
      for (const j of jellies) {
        const beat = t * 0.14 + j.p;
        j.mesh.position.set(
          j.x + Math.sin(beat * 0.7) * 1.4,
          j.y + Math.sin(beat) * 1.1 + Math.sin(t * 2.1 + j.p) * 0.05,
          j.z + Math.cos(beat * 0.6) * 0.7 - scare * 6,
        );
        j.mesh.rotation.z = Math.cos(beat * 0.7) * 0.22;
        j.mesh.rotation.x = Math.sin(beat * 0.5) * 0.12;
      }
      // the angler crosses now and then, unbothered
      const cycle = (t + 34) % 52;
      const u = cycle / 26;
      fiend.visible = u < 1;
      fiend.position.set(-13 + u * 26, 0.4 + Math.sin(t * 0.6) * 0.25, -9.5 - Math.sin(u * Math.PI) * 0.8);
      fiend.rotation.set(0, Math.sin(t * 0.9) * 0.1, Math.sin(t * 0.6) * 0.06);
    },
  };
}
