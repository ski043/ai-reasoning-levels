// Dev page: the suite alone, without the world outside.
import * as THREE from "three";
import { loadFonts } from "../../lib/room/canvases";
import { PostPipeline } from "../../lib/room/post";
import { Suite } from "../../lib/room/suite";

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);
const post = new PostPipeline(renderer, 4);
post.setSize(innerWidth, innerHeight);
post.fade = 1;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0.02, 0.03, 0.06);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.05, 900);

await loadFonts();
const t0 = performance.now();
const suite = await Suite.load({ renderer, base: "/assets/" });
console.log("suite", Math.round(performance.now() - t0), "ms", suite.nodes.size, "nodes", suite.loose.length, "loose");
scene.add(suite.group);
const glass: THREE.Object3D[] = [];
suite.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).transparent) glass.push(o); });
suite.board.draw(Array.from({ length: 35 }, (_, i) => ({ date: new Date(Date.UTC(2026, 11, 27 + i)).toISOString().slice(0, 10), available: i % 5 !== 1 && i % 7 !== 3, mine: i === 8 || i === 9 })));

const VIEWS: Record<string, [number[], number[], number]> = {
  spawn: [[1.75, 1.62, 2.65], [-0.25, 1.22, -3.4], 62],
  desk: [[1.6, 1.62, 0.2], [3.6, 1.3, -0.75], 60],
  bed: [[1.2, 1.62, -1.2], [-3.4, 0.9, 0.3], 60],
  button: [[0.75, 1.55, -2.3], [1.2, 1.4, -3.4], 50],
  back: [[-0.6, 1.62, -2.6], [0.3, 1.3, 3.4], 70],
  balcony: [[0, 1.62, -5.1], [0, 1.4, 0], 75],
  stove: [[-0.9, 1.62, 1.0], [-2.7, 1.0, 3.3], 60],
  clock: [[1.6, 1.62, 1.0], [3.6, 1.7, 1.0], 50],
  desktop: [[2.55, 1.55, -0.1], [3.35, 0.8, -0.5], 55],
};
function render() {
  suite.applyLamps();
  renderer.setRenderTarget(post.target);
  renderer.clear();
  renderer.render(scene, camera);
  post.present(1);
}
const w = window as unknown as Record<string, unknown>;
w.view = (name: string, lamps = 1, exposure = 1) => {
  const [p, t, fov] = VIEWS[name];
  camera.position.fromArray(p);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.lookAt(new THREE.Vector3().fromArray(t));
  suite.light.uLamps.value = lamps;
  post.exposure = exposure;
  render();
  render();
};
w.bench = () => {
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const t = performance.now();
  for (let i = 0; i < 60; i++) { render(); }
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return { ms: (performance.now() - t) / 60, calls: renderer.info.render.calls };
};
w.suite = suite;
renderer.compile(scene, camera);
suite.captureReflections(scene, glass);
(w.view as (n: string) => void)("spawn");
w.__ready = true;
