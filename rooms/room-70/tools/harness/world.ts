// Test page of the giant living room. Views: window.look(azimuth, elevation, fov). 0 = window, + = right.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { GLOBE, type Quality } from "@/lib/room/layout";
import { GiantWorld } from "@/lib/room/world";

const renderer = new THREE.WebGLRenderer({ antialias: false });
document.body.appendChild(renderer.domElement);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.6;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 400); // a far plane nearer than the sphere, on purpose
camera.position.set(0, 1.62, -5);
camera.rotation.order = "YXZ";

const start = performance.now();
let world = await GiantWorld.load({ quality: "high" });
console.log("loaded in", Math.round(performance.now() - start), "ms");
scene.add(world.group);

/** A stand-in for the snow, the cat and the glass, to judge the composition. */
const props = new THREE.Group();
props.visible = false;
scene.add(props);
const black = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.006, 0.006, 0.008) });
const blob = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), black);
  m.position.set(x, y, z);
  m.scale.set(rx, ry, rz);
  props.add(m);
};
blob(4, -4, -92, 17, 9, 12);
blob(3, 3, -82, 8, 7.5, 7);
for (const side of [-1, 1]) {
  const ear = new THREE.Mesh(new THREE.ConeGeometry(2.9, 7, 24), black);
  ear.position.set(3 + side * 5, 10.4, -82);
  ear.rotation.z = -side * 0.18;
  props.add(ear);
}
const snow = new THREE.Mesh(new THREE.CircleGeometry(GLOBE.groundRadius, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.065, 0.1) }));
snow.position.set(GLOBE.x, GLOBE.groundY, GLOBE.z);
props.add(snow);

/** Lit balls that show the environment maps. */
const balls = new THREE.Group();
balls.visible = false;
scene.add(balls);
const cube = world.environmentCube(renderer);
const materials = [
  new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.02, envMap: world.environment(renderer) }),
  new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.35, envMap: world.environment(renderer) }),
  new THREE.ShaderMaterial({
    uniforms: { map: { value: cube } },
    vertexShader: `varying vec3 r; void main() { vec4 p = modelMatrix * vec4(position, 1.0); r = reflect(p.xyz - cameraPosition, normalize(mat3(modelMatrix) * normal)); gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `uniform samplerCube map; varying vec3 r; void main() { gl_FragColor = vec4(textureCube(map, r).rgb, 1.0); }`,
  }),
];
materials.forEach((m, i) => {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.55, 64, 48), m);
  ball.position.set((i - 1) * 1.3, 1.6, -8);
  balls.add(ball);
});

const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.16, 0.7, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());

let time = 12;
function draw() {
  world.update({ dt: 1 / 60, time });
  composer.render();
}
const api = {
  /** Swaps in the room at another quality. */
  async quality(quality: Quality) {
    scene.remove(world.group);
    world.dispose();
    world = await GiantWorld.load({ quality });
    scene.add(world.group);
    draw();
  },
  /** Moves the guest, e.g. inside the hotel room: stand(0.6, 1.62, 2.6). */
  stand(x: number, y: number, z: number) {
    camera.position.set(x, y, z);
    draw();
  },
  look(azimuth: number, elevation: number, fov = 60) {
    camera.rotation.set(THREE.MathUtils.degToRad(elevation), THREE.MathUtils.degToRad(-azimuth), 0);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    draw();
  },
  at(t: number) {
    time = t;
    draw();
  },
  props(on: boolean) {
    props.visible = on;
    draw();
  },
  balls(on: boolean) {
    balls.visible = on;
    draw();
  },
  flash(r: number, g: number, b: number) {
    world.flash.setRGB(r, g, b);
    draw();
  },
  clock(h: number, m: number, s = 0) {
    world.setClock(h * 3600 + m * 60 + s);
    draw();
  },
  levels(fire: number, tree: number, night: number) {
    Object.assign(world.levels, { fire, tree, night });
    draw();
  },
  exposure(value: number) {
    renderer.toneMappingExposure = value;
    draw();
  },
  tilt(degrees: number) {
    world.group.position.set(0, 0, 0);
    world.group.rotation.set(0, 0, 0);
    world.group.updateMatrix();
    const centre = new THREE.Vector3(GLOBE.x, GLOBE.y, GLOBE.z);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(degrees));
    world.group.quaternion.copy(q);
    world.group.position.copy(centre.clone().sub(centre.clone().applyQuaternion(q)));
    draw();
  },
  /** Linear radiance in the middle of a w x h grid over the view. */
  probe(azimuth: number, elevation: number) {
    const one = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType });
    const eye = new THREE.PerspectiveCamera(0.5, 1, 0.1, 10);
    eye.position.copy(camera.position);
    eye.rotation.order = "YXZ";
    eye.rotation.set(THREE.MathUtils.degToRad(elevation), THREE.MathUtils.degToRad(-azimuth), 0);
    eye.updateMatrixWorld();
    const old = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(one);
    renderer.render(scene, eye);
    const out = new Float32Array(4);
    renderer.readRenderTargetPixels(one, 0, 0, 1, 1, out);
    renderer.setRenderTarget(null);
    renderer.toneMapping = old;
    one.dispose();
    return [...out.slice(0, 3)].map((v) => +v.toFixed(4));
  },
  /** Milliseconds per frame of the world alone at 1920x1080, waiting for the GPU. */
  cost(frames = 60) {
    const big = new THREE.WebGLRenderTarget(1920, 1080, { type: THREE.HalfFloatType });
    const pixel = new Uint16Array(4);
    const run = () => {
      renderer.setRenderTarget(big);
      const t = performance.now();
      for (let i = 0; i < frames; i++) {
        world.update({ dt: 1 / 60, time: i / 60 });
        renderer.render(scene, camera);
      }
      renderer.readRenderTargetPixels(big, 0, 0, 1, 1, pixel);
      return (performance.now() - t) / frames;
    };
    run();
    const ms = run();
    renderer.setRenderTarget(null);
    big.dispose();
    return { ms: +ms.toFixed(3), calls: renderer.info.render.calls };
  },
};
Object.assign(window, api);
api.look(0, 2, 60);
(window as unknown as { __ready: boolean }).__ready = true;
