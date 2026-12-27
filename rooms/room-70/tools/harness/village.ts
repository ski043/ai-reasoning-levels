// Test page for the village: the guest's views, a view from outside the glass, fireworks and the big shake.
import * as THREE from "three";
import { PostPipeline } from "@/lib/room/post";
import type { Flash } from "@/lib/room/types";
import { Village } from "@/lib/room/village";

const renderer = new THREE.WebGLRenderer({ powerPreference: "high-performance" });
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
// The engine's own image pipeline: lamps and halos only look right in linear HDR with bloom.
const post = new PostPipeline(renderer, 4);
post.setSize(innerWidth, innerHeight);
post.fade = 1;
post.exposure = 1.7;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0.0045, 0.0052, 0.0085);
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.05, 400);
const village = await Village.load({ quality: "high", renderer });
scene.add(village.group);

// Stand-ins for the parts that other people build: the sleeping "mountain", the table, the balcony, the suite.
const dark = (color: number) => new THREE.MeshBasicMaterial({ color });
const cat = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), dark(0x07080c));
cat.position.set(4, -4, -92);
cat.scale.set(17, 12, 12);
const table = new THREE.Mesh(new THREE.CylinderGeometry(120, 120, 0.1, 64), dark(0x120a06));
table.position.y = -12;
const balcony = new THREE.Group();
const slab = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.2, 1.9), dark(0x2a2724));
slab.position.set(0, -0.12, -4.65);
balcony.add(slab);
for (let i = 0; i <= 20; i++) {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(i % 20 ? 0.03 : 0.06, 1.05, 0.03), dark(0x0a0a0a));
  bar.position.set(-2.55 + i * 0.255, 0.5, -5.55);
  balcony.add(bar);
}
const rail = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.05, 0.08), dark(0x141414));
rail.position.set(0, 1.03, -5.55);
balcony.add(rail);
const suite = new THREE.Group();
for (const [x, y, w, h] of [[-2.73, 1.65, 3.76, 4], [2.73, 1.65, 3.76, 4], [0, 3.2, 1.7, 0.9]]) {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.28), dark(0x57493a));
  wall.position.set(x, y, -3.55);
  suite.add(wall);
}
const lintel = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.75), dark(0xffb066));
lintel.position.set(0, 1.37, -3.42);
scene.add(cat, table, balcony, suite);

const flashes: Flash[] = [];

const views: Record<string, [eye: number[], target: number[], fov?: number]> = {
  straight: [[0, 1.62, -5], [0, -4.2, -22]],
  level: [[0, 1.62, -5], [0, 1.0, -30]],
  left: [[-0.6, 1.62, -5], [-16, -4.5, -17]],
  right: [[0.6, 1.62, -5], [16, -4.5, -17]],
  farLeft: [[-2.2, 1.62, -5.2], [-20, 0.2, -7]],
  farRight: [[2.2, 1.62, -5.2], [20, 0.2, -7]],
  down: [[0, 1.62, -5.5], [0.4, -9, -11.5]],
  back: [[-2.1, 1.62, -5.4], [6, 3.2, -3.4]],
  up: [[0, 1.62, -5.4], [2.5, 6.5, -4.2]],
  inside: [[0.6, 1.62, 2.6], [0.1, 1.1, -5]],
  roofs: [[0, 1.62, -5], [3, -4.6, -30], 24],
  bridge: [[0, 1.62, -5], [-12.5, -8, -24.9], 15],
  sign: [[2, 0, -30], [0, 4.6, -4], 30],
  outside: [[22, 14, -74], [0, -2, -8], 44],
  front: [[4, 1, -36], [0, -1.5, -4], 50],
  pond: [[0, 1.62, -5], [-3.4, -9, -19.2], 26],
  square: [[0, 1.62, -5], [6.5, -7.4, -22.5], 26],
  church: [[0, 1.62, -5], [-10.4, -3.8, -28.8], 26],
  snowman: [[0, 1.62, -5], [1.4, -8, -13.9], 16],
  train: [[0, 1.62, -5], [-2.2, -7.6, -40], 14],
  trainClose: [[3.4, -7.1, -43.4], [-1.6, -8.2, -40], 46],
  tree: [[0, 1.62, -5], [-10.3, -4.4, -14.8], 34],
  tunnel: [[2.3, 1.62, -5.2], [29, -7.4, -8], 34],
};
let time = 20;
const drawn = { calls: 0, triangles: 0 };
function show(name: string, seconds = 0) {
  const [eye, target, fov = 58] = views[name];
  camera.position.fromArray(eye);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.lookAt(new THREE.Vector3().fromArray(target));
  camera.updateMatrixWorld();
  lintel.visible = name === "outside" || name === "front";
  const steps = Math.max(1, Math.round(seconds * 30));
  for (let i = 0; i < steps; i++) village.update({ dt: seconds / steps, time: (time += seconds / steps), flashes, camera });
  renderer.setRenderTarget(post.target);
  renderer.info.reset();
  renderer.render(scene, camera);
  Object.assign(drawn, renderer.info.render);
  post.present(time);
}
renderer.info.autoReset = false;
Object.assign(window, {
  view: show, village, flashes, THREE,
  hideBalcony: (hidden: boolean) => (balcony.visible = !hidden),
  trainAt: (angle: number) => ((village as unknown as { trainAngle: number }).trainAngle = angle),
  stats: () => ({ calls: drawn.calls, triangles: drawn.triangles }),
  fps: async () => {
    const start = performance.now();
    const gl = renderer.getContext();
    for (let i = 0; i < 60; i++) show("straight", 1 / 60);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return Math.round((performance.now() - start) / 6) / 10;
  },
  firework: (on: boolean) => {
    flashes.length = 0;
    if (on) flashes.push({ position: new THREE.Vector3(-7, 6, -22), color: new THREE.Color(2.4, 0.5, 0.25) }, { position: new THREE.Vector3(9, 9, -26), color: new THREE.Color(0.3, 0.7, 2.6) });
  },
});
show("straight");
(window as unknown as { __ready: boolean }).__ready = true;
