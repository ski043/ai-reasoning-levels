// Test page for the cat: a stand-in for the giant living room and the views a guest can have.
//   window.view(name)          camera
//   window.run(seconds, set?)  lets time pass quickly, after setting properties of the cat
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { Cat } from "../../lib/room/cat";
import { GLOBE, TABLE_Y, type Quality } from "../../lib/room/layout";
import type { Flash } from "../../lib/room/types";

const query = new URLSearchParams(location.search);
const quality = (query.get("quality") ?? "medium") as Quality;

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.6;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 600);

// Backdrop: dark warm wall, a blurred window with moonlight, bokeh of the tree.
const backdrop = new THREE.Mesh(
  new THREE.SphereGeometry(400, 64, 32),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec3 d;
      float box(vec2 p, vec2 c, vec2 h, float soft) { vec2 q = smoothstep(h + soft, h - soft, abs(p - c)); return q.x * q.y; }
      void main() {
        vec3 r = normalize(d);
        vec2 p = r.xy / max(-r.z, 0.05) * 190.0;
        vec3 c = mix(vec3(0.010, 0.0075, 0.006), vec3(0.020, 0.014, 0.010), smoothstep(-0.3, 0.5, r.x));
        if (r.z < 0.0) {
          float pane = box(p, vec2(-19.0, 22.0), vec2(13.0, 34.0), 4.0) + box(p, vec2(13.0, 22.0), vec2(13.0, 34.0), 4.0);
          c += pane * vec3(0.016, 0.030, 0.075) * (0.7 + 0.3 * smoothstep(-10.0, 60.0, p.y));
        }
        c += vec3(0.9, 0.32, 0.07) * exp(-pow(distance(r, normalize(vec3(1.0, -0.05, -0.12))) * 3.6, 2.0));
        for (int i = 0; i < 26; i++) {
          float f = float(i);
          vec3 b = normalize(vec3(-1.0, fract(f * 0.618) * 1.3 - 0.35, -0.75 + fract(f * 0.414) * 0.7));
          vec3 k = mod(f, 3.0) < 1.0 ? vec3(1.0, 0.12, 0.06) : mod(f, 3.0) < 2.0 ? vec3(0.1, 0.7, 0.25) : vec3(1.0, 0.55, 0.18);
          c += k * 0.55 * smoothstep(0.034, 0.024, distance(r, b));
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  }),
);
backdrop.renderOrder = -1000;
scene.add(backdrop);
const table = new THREE.Mesh(new THREE.CircleGeometry(150, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.006, 0.0035, 0.002) }));
table.rotation.x = -Math.PI / 2;
table.position.set(0, TABLE_Y, -60);
scene.add(table);
const snow = new THREE.Mesh(new THREE.CircleGeometry(GLOBE.groundRadius, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.045, 0.055, 0.085) }));
snow.rotation.x = -Math.PI / 2;
snow.position.set(GLOBE.x, GLOBE.groundY, GLOBE.z);
scene.add(snow);
const glass = new THREE.Mesh(
  new THREE.SphereGeometry(GLOBE.radius, 96, 48),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 n, v; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalMatrix * normal; v = -p.xyz; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `varying vec3 n, v; void main() { float f = pow(1.0 - abs(dot(normalize(n), normalize(v))), 4.0); gl_FragColor = vec4(vec3(0.10, 0.13, 0.2) * f, 1.0); }`,
  }),
);
glass.position.set(GLOBE.x, GLOBE.y, GLOBE.z);
scene.add(glass);
// Railing and door frame, so that sizes can be judged.
const dark = new THREE.MeshBasicMaterial({ color: 0x050403 });
const bar = (w: number, h: number, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), dark);
  m.position.set(x, y, z);
  scene.add(m);
};
bar(5.2, 0.07, 0, 1.05, -5.6);
for (let x = -2.6; x <= 2.61; x += 0.26) bar(0.03, 1.05, x, 0.52, -5.6);
for (const x of [-1.2, 1.2]) bar(0.7, 3.3, x, 1.65, -3.55);
bar(3.1, 0.6, 0, 3.05, -3.55);
for (const x of [-3.2, 3.2]) bar(0.8, 3.3, x, 1.65, -3.55);

const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.22, 0.6, 1.0));
composer.addPass(new OutputPass());

const loadedAt = performance.now();
const cat = await Cat.load({ quality });
console.log("loaded in", Math.round(performance.now() - loadedAt), "ms");
scene.add(cat.group);

let time = 0;
const flashes: Flash[] = [];
const state = { fire: 1, night: 1, tree: 1 };
const tick = (dt: number) => {
  time += dt;
  const fire = state.fire * (1 + 0.10 * Math.sin(time * 9) * Math.sin(time * 5.3) + 0.05 * Math.sin(time * 23));
  cat.update({ dt, time, camera, flashes, fire, night: state.night, tree: state.tree });
};

const views: Record<string, () => void> = {
  room: () => place(0, 1.62, 1.2, 0.8, 1.6, -60, 60),
  balcony: () => place(0, 1.62, -5, 0.6, 2.2, -60, 55),
  close: () => place(0, 1.62, -5, 0, 3, -57, 34),
  face: () => place(0, 1.62, -5, cat.headPosition.x, cat.headPosition.y - 0.4, cat.headPosition.z, 19),
  eye: () => place(0, 1.62, -5, cat.headPosition.x + 3, cat.headPosition.y + 0.5, cat.headPosition.z + 5, 5),
  paw: () => place(0, 1.62, -5, 3, 6, -45, 50),
  pawZoom: () => place(0, 1.62, -5, 5, 7, -45, 22),
  bib: () => place(0, 1.62, -5, 3, -6, -75, 9),
  side: () => place(-30, 6, -50, 1, 0, -80, 45),
};
function place(x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number) {
  camera.position.set(x, y, z);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.lookAt(tx, ty, tz);
  camera.updateMatrixWorld();
}

const w = window as unknown as Record<string, unknown>;
w.cat = cat;
w.state = state;
w.THREE = THREE;
w.aim = (x: number, y: number, z: number, fov: number) => (place(0, 1.62, -5, x, y, z, fov), composer.render());
w.view = (name: string) => {
  views[name]();
  composer.render();
};
w.run = (seconds: number, set: Partial<Cat> = {}) => {
  Object.assign(cat, set);
  for (let t = 0; t < seconds; t += 1 / 60) tick(1 / 60);
  composer.render();
};
w.flash = (...list: [number, number, number, number, number, number][]) => {
  flashes.length = 0;
  for (const [x, y, z, r, g, b] of list) flashes.push({ position: new THREE.Vector3(x, y, z), color: new THREE.Color(r, g, b) });
};
/** Brightest and broken pixels of the linear picture. */
w.probe = () => {
  const plain = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
  renderer.setRenderTarget(plain);
  renderer.render(scene, camera);
  const half = new Uint16Array(innerWidth * innerHeight * 4);
  renderer.readRenderTargetPixels(plain, 0, 0, innerWidth, innerHeight, half);
  const data = Float32Array.from(half, THREE.DataUtils.fromHalfFloat);
  renderer.setRenderTarget(null);
  plain.dispose();
  let bad = 0, max = 0, at = [0, 0], badAt = [0, 0], badValue: string[] = [];
  for (let i = 0; i < data.length; i += 4) {
    const v = data[i] + data[i + 1] + data[i + 2], xy = [(i / 4) % innerWidth, innerHeight - 1 - Math.floor(i / 4 / innerWidth)];
    if (!Number.isFinite(v) || v < 0) (bad++, (badAt = xy), (badValue = [...half.slice(i, i + 4)].map((h) => h.toString(16))));
    else if (v > max) ((max = v), (at = xy));
  }
  return { bad, badAt, badValue, max, at };
};
/**
 * GPU milliseconds of parts of the cat (lists of child numbers; default: everything), without post-processing.
 * The machine is shared, so the cases take turns and the quickest tenth of the frames counts.
 */
w.measure = async (cases: number[][] = [cat.group.children.map((_, i) => i)], rounds = 60) => {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const all = [[], ...cases];
  const queries: WebGLQuery[][] = all.map(() => []);
  const info = all.map(() => ({ calls: 0, triangles: 0 }));
  for (let i = 0; i < rounds; i++)
    for (let k = 0; k < all.length; k++) {
      tick(1 / 60);
      cat.group.children.forEach((c, n) => (c.visible = all[k].includes(n)));
      const query = gl.createQuery()!;
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      queries[k].push(query);
      info[k] = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      if (k % 3 === 0) await new Promise(requestAnimationFrame);
    }
  await new Promise((r) => setTimeout(r, 300));
  cat.group.children.forEach((c) => (c.visible = true));
  const quick = queries.map((list) => {
    const times = list.map((q) => gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6).sort((a, b) => a - b);
    return times[Math.floor(times.length / 10)];
  });
  const start = performance.now();
  for (let i = 0; i < 300; i++) tick(1 / 60);
  const cpu = +((performance.now() - start) / 300).toFixed(3);
  return JSON.stringify({ gpu: quick.slice(1).map((t) => +(t - quick[0]).toFixed(2)), empty: +quick[0].toFixed(2), calls: info[1].calls - info[0].calls, triangles: info[1].triangles, cpu });
};
tick(1 / 60);
views.balcony();
composer.render();
w.__ready = true;
if (query.has("live")) renderer.setAnimationLoop(() => (tick(1 / 60), composer.render()));
