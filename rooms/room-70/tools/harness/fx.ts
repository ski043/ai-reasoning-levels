// Test page for snow, glass, fireworks and confetti, with a stand-in village, hotel, cat and living room.
// Time only moves when a script calls window.run(seconds), so every screenshot can be repeated.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { Confetti } from "../../lib/room/confetti";
import { type FireworkColor, type FireworkKind, Fireworks } from "../../lib/room/fireworks";
import { FLASH_GLSL } from "../../lib/room/flash.glsl";
import { flashUniforms, setFlashUniforms } from "../../lib/room/flashUniforms";
import { seededRandom } from "../../lib/room/fxShared";
import { GlassDome } from "../../lib/room/glass";
import { BALCONY, DOOR, GLOBE, type Quality, ROOM } from "../../lib/room/layout";
import { GlobeSnow, RoomSnow } from "../../lib/room/snow";

/** Another entry can set this before it imports the page. */
const quality = (window as { __quality?: Quality }).__quality ?? "medium";

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.6;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 400);
const random = seededRandom(5);
const flash = flashUniforms();

// ---- The giant living room, as an equirectangular HDR picture -------------------------------
function livingRoomTexture() {
  const w = 1024, h = 512;
  const pixels = new Uint16Array(w * h * 4);
  const bulbs = Array.from({ length: 170 }, () => {
    const up = random();
    const width = 0.5 * (1 - up) + 0.03;
    const hue = [new THREE.Color(1, 0.55, 0.2), new THREE.Color(1, 0.12, 0.06), new THREE.Color(0.15, 0.7, 0.25), new THREE.Color(0.2, 0.4, 1)][Math.floor(random() * 4)];
    return { azimuth: -1.25 + (random() - 0.5) * 2 * width, elevation: -0.5 + up * 1.45, hue, size: 0.011 + 0.008 * random() };
  });
  const c = new THREE.Color();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const elevation = ((y + 0.5) / h - 0.5) * Math.PI;
      // three's convention: u = atan(z, x) / 2pi + 0.5. Azimuth 0 looks to -Z, positive to +X.
      const angle = ((x + 0.5) / w - 0.5) * Math.PI * 2;
      const azimuth = Math.atan2(Math.cos(angle), -Math.sin(angle));
      c.setRGB(0.002, 0.0017, 0.0022);
      const fire = Math.exp(-(((azimuth - 1.45) / 0.3) ** 2) - ((elevation + 0.16) / 0.16) ** 2);
      c.r += fire * 3 + 0.022 * Math.exp(-(((azimuth - 1.4) / 0.9) ** 2)); c.g += fire * 1.1 + 0.007 * Math.exp(-(((azimuth - 1.4) / 0.9) ** 2)); c.b += fire * 0.25;
      const pane = Math.abs(azimuth) < 0.5 && elevation > 0.05 && elevation < 0.85 && Math.abs(azimuth) > 0.012 && Math.abs(elevation - 0.45) > 0.012;
      if (pane) { c.r += 0.004; c.g += 0.008; c.b += 0.02; }
      for (const b of bulbs) {
        const d = Math.hypot((azimuth - b.azimuth) * Math.cos(elevation), elevation - b.elevation) / b.size;
        if (d < 1.4) { const g = 2.4 * (1 - THREE.MathUtils.smoothstep(d, 0.8, 1.2)); c.r += b.hue.r * g; c.g += b.hue.g * g; c.b += b.hue.b * g; }
      }
      const i = (y * w + x) * 4;
      pixels[i] = THREE.DataUtils.toHalfFloat(c.r); pixels[i + 1] = THREE.DataUtils.toHalfFloat(c.g); pixels[i + 2] = THREE.DataUtils.toHalfFloat(c.b); pixels[i + 3] = 15360;
    }
  const texture = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.wrapS = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
const livingRoom = livingRoomTexture();
scene.background = livingRoom;

// ---- Everything solid, lit by a tiny shader that follows the light convention -----------------
function litMaterial(color: THREE.ColorRepresentation, light: THREE.Color, side: THREE.Side = THREE.FrontSide) {
  return new THREE.ShaderMaterial({
    side,
    uniforms: { ...flash, uColor: { value: new THREE.Color(color) }, uLight: { value: light } },
    vertexShader: "varying vec3 vP; varying vec3 vN; void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }",
    fragmentShader: `uniform vec3 uColor, uLight; varying vec3 vP; varying vec3 vN; ${FLASH_GLSL}
      void main() { vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
        vec3 l = uLight * (0.7 + 0.3 * n.y) + vec3(0.13, 0.055, 0.02) * max(dot(n, normalize(vec3(1.0, 0.35, 0.2))), 0.0) + flashLight(vP, n, 0.2);
        gl_FragColor = vec4(uColor * l, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
const night = new THREE.Color(0.028, 0.04, 0.07);
const lamplight = new THREE.Color(0.75, 0.55, 0.36);
const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  scene.add(mesh);
  return mesh;
};

const groundGeometry = new THREE.CircleGeometry(GLOBE.groundRadius, 96, 0, Math.PI * 2);
groundGeometry.rotateX(-Math.PI / 2);
add(groundGeometry, litMaterial("#dfe6f2", night), GLOBE.x, GLOBE.groundY, GLOBE.z);
add(new THREE.CylinderGeometry(90, 90, 1, 64), litMaterial("#3b2314", new THREE.Color(0.05, 0.035, 0.03)), 0, -12.5, -30);

const roofs = litMaterial("#e6ebf5", night), walls = litMaterial("#5a4030", night);
const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 4.6, 1.5) });
for (let i = 0; i < 46; i++) {
  const angle = random() * Math.PI * 2, radius = 9 + random() * 20;
  const x = GLOBE.x + Math.cos(angle) * radius, z = GLOBE.z - 4 + Math.sin(angle) * radius;
  if (z > -13) continue;
  const s = 1.1 + random() * 0.9;
  add(new THREE.BoxGeometry(s * 1.5, s * 1.6, s * 1.8), walls, x, GLOBE.groundY + s * 0.8, z);
  const roof = add(new THREE.ConeGeometry(s * 1.5, s, 4), roofs, x, GLOBE.groundY + s * 2.05, z);
  roof.rotation.y = Math.PI / 4;
  add(new THREE.BoxGeometry(0.22, 0.32, 0.05), lamp, x - s * 0.3, GLOBE.groundY + s * 0.7, z + s * 0.92);
  add(new THREE.BoxGeometry(0.22, 0.32, 0.05), lamp, x + s * 0.3, GLOBE.groundY + s * 0.7, z + s * 0.92);
}

// Hotel front with the door, the room behind it, the balcony
const plaster = litMaterial("#cdbfa5", new THREE.Color(0.09, 0.075, 0.07));
const front = new THREE.Shape().moveTo(-9, -9).lineTo(9, -9).lineTo(9, 5).lineTo(-9, 5).closePath();
const hole = (x0: number, x1: number, y0: number, y1: number) => front.holes.push(new THREE.Path().moveTo(x0, y0).lineTo(x0, y1).lineTo(x1, y1).lineTo(x1, y0).closePath());
hole(DOOR.minX, DOOR.maxX, 0, DOOR.maxY); hole(1.55, 2.85, 0.45, 2.75); hole(-2.85, -1.55, 0.45, 2.75);
add(new THREE.ExtrudeGeometry(front, { depth: ROOM.wall, bevelEnabled: false }), plaster, 0, 0, -3.7);
const roomBox = new THREE.BoxGeometry(7.2, ROOM.height, 6.8);
roomBox.setDrawRange(0, 30); // without the window wall
add(roomBox, litMaterial("#6d5a45", lamplight, THREE.BackSide), 0, ROOM.height / 2, 0);
add(new THREE.BoxGeometry(5.2, 0.12, 1.9), plaster, 0, BALCONY.floorY - 0.06, -4.65);
const iron = litMaterial("#20201f", new THREE.Color(0.1, 0.08, 0.07));
add(new THREE.BoxGeometry(5.2, 0.05, 0.05), iron, 0, BALCONY.railing, BALCONY.minZ);
for (let x = -2.6; x <= 2.61; x += 0.13) add(new THREE.CylinderGeometry(0.008, 0.008, BALCONY.railing, 6), iron, x, BALCONY.railing / 2, BALCONY.minZ);

// The cat, asleep
const fur = litMaterial("#0b0a0c", new THREE.Color(0.1, 0.1, 0.16));
add(new THREE.SphereGeometry(1, 48, 32), fur, 6, -5, -92).scale.set(19, 13, 13);
add(new THREE.SphereGeometry(1, 48, 32), fur, 0, 3, -78).scale.set(9, 7.4, 7);
for (const side of [-1, 1]) {
  add(new THREE.ConeGeometry(3, 6, 24), fur, side * 5.6, 10.5, -78).rotation.z = -side * 0.35;
  add(new THREE.SphereGeometry(1.25, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 0.55, 0.08) }), side * 3.2, 4, -71.6);
}

// ---- The effects ------------------------------------------------------------------------------
const keepOut = [
  new THREE.Box3(new THREE.Vector3(-9, -9, -3.7), new THREE.Vector3(9, 8, 12)),
  new THREE.Box3(new THREE.Vector3(-2.7, -0.3, -5.7), new THREE.Vector3(2.7, 0, -3.6)),
];
const snow = new GlobeSnow({ quality, keepOut });
const roomSnow = new RoomSnow({ quality });
const fireworks = new Fireworks({ quality });
const glass = new GlassDome({ quality });
glass.setEnvironment(new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType }).fromEquirectangularTexture(renderer, livingRoom).texture);
const confetti = new Confetti({ quality });
scene.add(snow.object, roomSnow.object, fireworks.object, glass.object, confetti.object);
const launchPoints = [[-20, -24], [-9, -17], [3, -31], [12, -19], [21, -26], [-3, -22]].map(([x, z]) => new THREE.Vector3(x, GLOBE.groundY + 0.6, z));

// ---- Picture ----------------------------------------------------------------------------------
const target = new THREE.WebGLRenderTarget(innerWidth * devicePixelRatio, innerHeight * devicePixelRatio, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.2, 0.45, 1.0));
composer.addPass(new OutputPass());

const views: Record<string, [eye: [number, number, number], target: [number, number, number], fov?: number]> = {
  balcony: [[0, 1.62, -5], [0, 1.2, -40]],
  down: [[0, 1.62, -5], [0, -6, -26]],
  up: [[0, 1.62, -5], [0, 24, -34]],
  left: [[0, 1.62, -5], [-30, 3, -24]],
  right: [[0, 1.62, -5], [30, 3, -24]],
  zenith: [[0, 1.62, -5], [0, 37, -13]],
  paw: [[0, 1.62, -5], [-7, 5.5, -44], 24],
  lettering: [[0, 1.62, -5], [8, -7.5, -44], 22],
  rim: [[0, 1.62, -5], [30, -7, -24], 26],
  milling: [[0, 1.62, -5], [18, -8.8, -39.7], 6],
  room: [[0.6, 1.62, 2.6], [0, 1.3, -10]],
  floor: [[0.6, 1.62, 2.6], [-0.4, 0, -1.6]],
};
function view(name: keyof typeof views) {
  const [eye, at, fov] = views[name];
  camera.position.set(...eye);
  camera.fov = fov ?? 60;
  camera.updateProjectionMatrix();
  camera.lookAt(...at);
}

let time = 0;
/** What the engine would do during the shake: a hard hit, then a tilt that swings back. */
let shakeStart = -1e9;
function update(dt: number) {
  time += dt;
  const t = time - shakeStart;
  const hit = t < 1.7 ? 1 - THREE.MathUtils.smoothstep(t, 1.1, 1.7) : 0;
  snow.stir = hit;
  snow.spin = 0.3 * hit;
  const swing = t < 6 ? 0.45 * Math.sin(t * 3.4) * Math.exp(-t * 0.8) : 0;
  snow.gravity.set(Math.sin(swing), -Math.cos(swing), 0.4 * swing);
  roomSnow.amount = hit;
  glass.tilt.copy(snow.gravity);
  // The paw hits a moment before the globe moves.
  glass.paw.position.set(-7, 6, -44);
  glass.paw.press = t > -0.05 && t < 0.9 ? Math.sin(THREE.MathUtils.clamp(t / 0.9, 0, 1) * Math.PI) ** 0.4 : 0;
  fireworks.update({ dt, time, camera });
  const frame = { dt, time, camera, flashes: fireworks.flashes };
  setFlashUniforms(flash, fireworks.flashes);
  snow.update(frame);
  glass.update(frame);
  confetti.update(dt);
  roomSnow.update(frame);
}
function draw() {
  composer.render();
}
/** Moves time in steps of a 60 Hz screen and draws the last one. */
function run(seconds: number) {
  for (let i = Math.round(seconds * 60); i > 0; i--) {
    update(1 / 60);
    snow.simulate(renderer);
  }
  draw();
}

Object.assign(window, {
  view: (name: string) => { view(name); draw(); },
  run,
  /** One shell in the middle of the picture, or where it is told. */
  shell: (kind: FireworkKind, color: FireworkColor, x = 0, y = 9, z = -28, size = 1) => fireworks.launch({ kind, color, to: new THREE.Vector3(x, y, z), size }),
  show: (seconds: number) => fireworks.show(seconds, launchPoints),
  glitter: (amount: number) => { snow.glitter = amount; },
  confetti: () => {
    confetti.rain(new THREE.Box3(new THREE.Vector3(-3, 2.9, -3.2), new THREE.Vector3(3, 3.25, 3)), 6);
    confetti.burst(new THREE.Vector3(-1.2, 0.9, -1.5), 120);
  },
  shake: () => { shakeStart = time; },
  /** Cost of one frame of all updates on the CPU, in ms. */
  cpu: () => { const n = 600, start = performance.now(); for (let i = 0; i < n; i++) update(1 / 60); return (performance.now() - start) / n; },
  /** GPU time in ms of the whole picture and the share of each mesh of the effects, by timer query. */
  gpu: async () => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    if (!timer) return "no timer query";
    const measure = async () => {
      const times: number[] = [];
      for (let i = 0; i < 20; i++) {
        const query = gl.createQuery()!;
        gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
        // Twelve times without the bloom, so that the GPU wakes up and the effects stand out
        renderer.setRenderTarget(target);
        for (let n = 0; n < 12; n++) {
          snow.update({ dt: 1 / 60, time, camera, flashes: fireworks.flashes });
          renderer.clear();
          renderer.render(scene, camera);
        }
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) await new Promise((r) => setTimeout(r, 1));
        times.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 12e6);
      }
      return Math.min(...times);
    };
    await measure();
    const all = await measure();
    const result: Record<string, number> = { all };
    for (const group of [snow.object, glass.object, fireworks.object, confetti.object])
      for (const mesh of group.children) {
        if (!mesh.visible || mesh.name === "snow simulation") continue;
        mesh.visible = false;
        result[mesh.name] = all - (await measure());
        mesh.visible = true;
      }
    for (const o of [snow.object, glass.object, fireworks.object, confetti.object]) o.visible = false;
    result.without = await measure();
    for (const o of [snow.object, glass.object, fireworks.object, confetti.object]) o.visible = true;
    return Object.fromEntries(Object.entries(result).map(([k, v]) => [k, Number(v.toFixed(2))]));
  },
  live: () => { let last = performance.now(); requestAnimationFrame(function tick(now) { update(Math.min((now - last) / 1000, 0.05)); last = now; draw(); requestAnimationFrame(tick); }); },
});
view("balcony");
run(0.5);
Object.assign(window, { __ready: true });
