import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomAudio } from "./audio";
import { Board, type Night } from "./board";
import { Fireworks } from "./fireworks";
import { createHullMaterial, createMaterials, light } from "./materials";
import { Player } from "./player";
import { createConfetti, createLanterns } from "./party";
import { DOME_FRAGMENT, GRADE_FRAGMENT, SKY_FRAGMENT, SKY_VERTEX } from "./shaders";

export type Place = "window" | "balcony" | "ledger" | "switch" | "button" | "gramophone" | "telescope";

export interface RoomEvents {
  onProgress(fraction: number): void;
  onReady(): void;
  onHover(label: string | null): void;
  onOpenLedger(): void;
  onLight(on: boolean): void;
  onShow(running: boolean): void;
  onCaption(caption: Caption | null): void;
}

export interface Caption {
  text: string;
  kind: "line" | "count" | "title";
}

export interface RoomController {
  enter(): void;
  goTo(place: Place): void;
  toggleLight(): void;
  pressButton(): void;
  setMuted(muted: boolean): void;
  setBlocked(blocked: boolean): void;
  setNights(nights: Night[], price: number): void;
  sound(name: "page" | "clink" | "click"): void;
  dispose(): void;
}

const PLACES: Record<Place, { x: number; z: number; yaw: number; pitch: number }> = {
  window: { x: 0, z: 0.35, yaw: 0, pitch: 0.17 },
  balcony: { x: 0.35, z: -5.15, yaw: 0.05, pitch: 0.06 },
  ledger: { x: 1.95, z: -0.36, yaw: -Math.PI / 2 - 0.36, pitch: -0.07 },
  switch: { x: 1.95, z: -2.0, yaw: -0.28, pitch: -0.3 },
  button: { x: 0, z: -1.12, yaw: 0, pitch: -0.52 },
  gramophone: { x: 2.5, z: 1.75, yaw: -1.25, pitch: -0.16 },
  telescope: { x: 1.62, z: -4.35, yaw: 0.22, pitch: 0.13 },
};

const MOON = new THREE.Vector3(0.42, 0.44, -1).normalize();
const LAMP = new THREE.Color(1.0, 0.62, 0.3);

// The show, in seconds after the button went down.
const COUNT_FROM = 3.2;
const MIDNIGHT = COUNT_FROM + 10;
const LANDING = MIDNIGHT + 31;
const RESTART = MIDNIGHT + 38;
const END = RESTART + 6;

const ramp = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);

interface Floater {
  object: THREE.Object3D;
  home: THREE.Vector3;
  rotation: THREE.Euler;
  seed: number;
  rise: number;
}

export async function createRoom(host: HTMLElement, events: RoomEvents, signal: AbortSignal): Promise<RoomController> {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
  renderer.toneMapping = THREE.NoToneMapping;
  const canvas = renderer.domElement;
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none";
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "Room 65, a 3D airship suite. Drag to look around, click the floor or use W A S D to walk.");

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(66, 1, 0.05, 2000);
  const player = new Player(camera);
  const audio = new RoomAudio();
  const fireworks = new Fireworks();
  const board = new Board();

  let steps = 0;
  const step = () => events.onProgress(Math.min(1, ++steps / 27));
  const [materials, gltf] = await Promise.all([
    createMaterials(Math.min(8, renderer.capabilities.getMaxAnisotropy()), step),
    new GLTFLoader().loadAsync("/room/room.glb").then((g) => {
      step();
      return g;
    }),
  ]);
  if (signal.aborted) {
    renderer.dispose();
    throw new DOMException("Room was closed while loading.", "AbortError");
  }

  // ---------------------------------------------------------------- scene
  const hull = createHullMaterial(fireworks.flashPos, fireworks.flashColor, MOON);
  for (const [name, material] of Object.entries(hull)) materials.set(name, material);
  const boardMaterial = new THREE.MeshBasicMaterial({ map: board.texture });
  materials.set("board", boardMaterial);
  const bulb = materials.get("bulb") as THREE.MeshBasicMaterial;
  const opal = materials.get("opal") as THREE.MeshBasicMaterial;
  const ember = materials.get("ember") as THREE.MeshBasicMaterial;
  const red = materials.get("red") as THREE.MeshStandardMaterial;

  const world = gltf.scene;
  world.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const name = (o.material as THREE.Material).name;
    let top: THREE.Object3D = o;
    while (top.parent && top.parent !== world) top = top.parent;
    o.material = materials.get(name) ?? materials.get(`${name}/${top.name === "shell" ? "a" : "b"}`) ?? o.material;
    if (name === "glass") o.renderOrder = 30;
  });
  scene.add(world);
  const node = (name: string) => {
    const found = world.getObjectByName(name);
    if (!found) throw new Error(`The room model has no part called ${name}`);
    return found;
  };
  const hands = { hour: node("hand_hour"), minute: node("hand_minute"), second: node("hand_second") };
  const doors = [
    { object: node("door_left"), x: -3.05, sign: 1, open: 0, wanted: false },
    { object: node("door_right"), x: 3.05, sign: -1, open: 0, wanted: false },
  ];
  const lever = node("switch_lever");
  const button = node("red_button");
  const buttonHome = button.position.clone();
  const buttonAxis = new THREE.Vector3(0, Math.cos(0.419), Math.sin(0.419));
  const propeller = node("propeller");
  const record = node("record");
  const horn = node("horn");
  const engines = [node("engine_l"), node("engine_r")];
  const chartShip = node("chart_ship");

  const floaters: Floater[] = [];
  world.children.forEach((object, i) => {
    const kind = /^(float_|balloon|star)/.exec(object.name)?.[0];
    if (!kind) return;
    floaters.push({
      object,
      home: object.position.clone(),
      rotation: object.rotation.clone(),
      seed: i * 1.37,
      rise: kind === "float_" ? 0.75 + ((i * 0.37) % 0.7) : kind === "balloon" ? -0.55 - ((i * 0.31) % 0.8) : 0,
    });
  });

  const skyUniforms = {
    uNoise: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uScroll: { value: 0 },
    uFront: { value: 2600 },
    uNewYear: { value: 0 },
    uHeat: { value: 0.4 },
    uMoonDir: { value: MOON },
    uFlashPos: fireworks.flashPos,
    uFlashColor: fireworks.flashColor,
  };
  const noise = await new THREE.TextureLoader().loadAsync("/room/noise.png");
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.colorSpace = THREE.NoColorSpace;
  skyUniforms.uNoise.value = noise;
  const dome = new THREE.IcosahedronGeometry(1, 3);
  const domeMaterial = (fragmentShader: string, extra: Record<string, THREE.IUniform> = {}) =>
    new THREE.ShaderMaterial({ vertexShader: SKY_VERTEX, fragmentShader, uniforms: { ...skyUniforms, ...extra }, side: THREE.BackSide, depthWrite: false });
  // Clouds and aurora are soft, so they are marched at half resolution first.
  const skyTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  const skyScene = new THREE.Scene();
  const softSky = new THREE.Mesh(dome, domeMaterial(SKY_FRAGMENT));
  softSky.frustumCulled = false;
  skyScene.add(softSky);
  const resolution = { value: new THREE.Vector2(1, 1) };
  const sky = new THREE.Mesh(dome, domeMaterial(DOME_FRAGMENT, { uSkyMap: { value: skyTarget.texture }, uResolution: resolution }));
  const captureSky = new THREE.Mesh(dome, softSky.material);
  captureSky.frustumCulled = false;
  captureSky.renderOrder = 10;
  sky.frustumCulled = false;
  sky.renderOrder = 10; // after the room, so hidden sky costs nothing
  const lanterns = createLanterns();
  const confetti = createConfetti();
  scene.add(sky, fireworks.points, lanterns.mesh, confetti.mesh);

  // ---------------------------------------------------------------- state
  let lampsOn = true;
  let lamps = 1;
  let showTime = -1;
  let struck = false;
  let lastCount = -1;
  let engine = 1;
  let press = 0;
  let flash = 0;
  let weight = 1;
  let zoom = 66;
  let zoomWanted = 66;
  let nextRocket = 0;
  let entered = false;
  let blocked = false;
  let time = 0;
  let lastTick = -1;
  let leverAngle = 0;

  const roomLight = new THREE.Color();
  const applyLight = () => {
    const nightSky = roomLight.setRGB(0.42, 0.72, 0.95);
    const n = skyUniforms.uNewYear.value;
    nightSky.r += 0.34 * n;
    nightSky.g += 0.17 * n;
    nightSky.b += 0.10 * n;
    const k = 2.4;
    light.uSky.value.setRGB(nightSky.r + fireworks.roomLight.r * k, nightSky.g + fireworks.roomLight.g * k, nightSky.b + fireworks.roomLight.b * k);
    light.uMoon.value.setRGB(0.95, 1.25, 1.75);
    const glow = 0.8 + 0.12 * Math.sin(time * 7.3) * Math.sin(time * 3.1) + 0.08 * Math.sin(time * 13.7);
    light.uEmber.value.setRGB(1.5 * glow, 0.42 * glow, 0.09 * glow);
    light.uLamps.value = lamps * 2.7;
    const f = Math.min(1.2, fireworks.roomLight.r + fireworks.roomLight.g + fireworks.roomLight.b) * 0.7 * (1.6 - lamps);
    light.uEnvTint.value.setRGB(1 + f, 1 + f * 0.85, 1 + f * 0.8);
    bulb.color.copy(LAMP).multiplyScalar(0.025 + 5.2 * lamps);
    opal.color.setRGB(0.055, 0.06, 0.07).lerp(new THREE.Color(1.15, 0.66, 0.29), lamps * 0.92);
    opal.color.r += n * 0.5;
    opal.color.g += n * 0.26;
    opal.color.b += n * 0.08;
    ember.color.setRGB(3.4 * glow, 0.85 * glow, 0.12 * glow);
    boardMaterial.color.setScalar(0.42 + 0.5 * lamps);
  };

  // Reflections, captured from the finished room itself, once per state of the light switch.
  const pmrem = new THREE.PMREMGenerator(renderer);
  sky.visible = false;
  scene.add(captureSky);
  const capture = (level: number) => {
    lamps = level;
    applyLight();
    let env: THREE.WebGLRenderTarget | undefined;
    for (let bounce = 0; bounce < 2; bounce++) {
      scene.environment = env?.texture ?? null;
      const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
      const eye = new THREE.CubeCamera(0.05, 2000, target);
      eye.position.set(0, 1.75, 0.2);
      eye.update(renderer, scene);
      const next = pmrem.fromCubemap(target.texture);
      env?.dispose();
      env = next;
      target.dispose();
    }
    return env!;
  };
  const envOff = capture(0);
  const envOn = capture(1);
  scene.environment = envOn.texture;
  scene.remove(captureSky);
  sky.visible = true;

  // ---------------------------------------------------------------- post-processing
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.55, 1.0);
  composer.addPass(bloom);
  const grade = new ShaderPass(
    new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFlash: { value: 0 }, uExposure: { value: 1.15 } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: GRADE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    }),
  );
  composer.addPass(grade);

  const maxRatio = Math.min(window.devicePixelRatio || 1, 1.75);
  let ratio = Math.min(maxRatio, 1.5);
  const resize = () => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
    renderer.getDrawingBufferSize(resolution.value);
    skyTarget.setSize(Math.ceil(resolution.value.x / 2), Math.ceil(resolution.value.y / 2));
    fireworks.setPixelScale(h * ratio, camera.fov);
  };
  const observer = new ResizeObserver(resize);

  // ---------------------------------------------------------------- things to do
  const caption = (text: string | null, kind: Caption["kind"] = "line") => events.onCaption(text === null ? null : { text, kind });

  function toggleLight() {
    lampsOn = !lampsOn;
    audio.start();
    audio.click();
    scene.environment = lampsOn ? envOn.texture : envOff.texture;
    events.onLight(lampsOn);
  }

  function pressButton() {
    audio.start();
    press = 1;
    if (showTime >= 0) {
      audio.click();
      return;
    }
    audio.press();
    showTime = 0;
    struck = false;
    lastCount = -1;
    nextRocket = 1.5;
    zoomWanted = 66;
    events.onShow(true);
    caption("Engines stopped. Midnight is catching up.");
  }

  function goTo(place: Place) {
    const pose = PLACES[place];
    zoomWanted = 66;
    player.walkTo(pose.x, pose.z, pose, () => {
      if (place === "ledger") events.onOpenLedger();
      if (place === "telescope") {
        zoomWanted = 17;
        caption("On the horizon: midnight, 2.6 km behind you and never closer.");
      }
    });
  }

  const hotspots: { label: () => string; act: () => void; mesh: THREE.Mesh }[] = [];
  const hotspot = (at: [number, number, number], size: [number, number, number], label: () => string, act: () => void) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[2], size[1]));
    mesh.position.set(at[0], at[2], -at[1]);
    mesh.updateMatrixWorld();
    hotspots.push({ label, act, mesh });
  };
  hotspot([2.24, 2.93, 1.23], [0.3, 0.22, 0.4], () => (lampsOn ? "Lights off" : "Lights on"), toggleLight);
  hotspot([0, 1.95, 0.94], [0.42, 0.42, 0.28], () => (showTime >= 0 ? "Midnight is here" : "Stop engines"), pressButton);
  hotspot([3.72, 0.42, 0.85], [0.6, 0.7, 0.16], () => "Open the guest ledger", () => goTo("ledger"));
  hotspot([4.1, 0.42, 1.72], [0.2, 1.86, 0.98], () => "Open the guest ledger", () => goTo("ledger"));
  hotspot([3.78, -2.3, 1.32], [0.6, 0.6, 0.65], () => (audio.playing ? "Stop the record" : "Play the record"), () => {
    audio.start();
    audio.toggleRecord();
    audio.click();
  });
  hotspot([3.74, -1.62, 1.18], [0.4, 0.42, 0.36], () => "Clink a glass", () => {
    audio.start();
    audio.clink();
  });
  hotspot([1.7, 5.05, 1.25], [0.5, 1.1, 0.5], () => "Look through the telescope", () => goTo("telescope"));

  // ---------------------------------------------------------------- input
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const walls = [node("shell"), node("room")];
  const aim = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    let best: (typeof hotspots)[number] | undefined;
    let near = Infinity;
    for (const h of hotspots) {
      const hit = ray.intersectObject(h.mesh, false)[0];
      if (hit && hit.distance < near) [best, near] = [h, hit.distance];
    }
    return best;
  };
  let drag: { id: number; x: number; y: number; moved: number } | null = null;
  const onDown = (e: PointerEvent) => {
    if (blocked) return;
    canvas.focus({ preventScroll: true });
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (blocked) return;
    if (drag?.id === e.pointerId) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.moved > 5) {
        const k = (0.0042 * camera.fov) / 66;
        player.look(dx * k, dy * k);
        events.onHover(null);
        canvas.style.cursor = "grabbing";
      }
    } else if (e.pointerType === "mouse") {
      const h = aim(e);
      events.onHover(h ? h.label() : null);
      canvas.style.cursor = h ? "pointer" : "grab";
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const click = drag.moved <= 5;
    drag = null;
    canvas.style.cursor = "grab";
    if (!click || blocked) return;
    const h = aim(e);
    if (h) {
      h.act();
      events.onHover(h.label());
      return;
    }
    const spot = ray.ray.intersectPlane(floor, new THREE.Vector3());
    if (!spot || spot.distanceTo(camera.position) > 13) return;
    const wall = ray.intersectObjects(walls, true)[0];
    if (wall && wall.distance < spot.distanceTo(camera.position) - 0.6) return;
    zoomWanted = 66;
    player.walkTo(spot.x, spot.z);
  };
  const onWheel = (e: WheelEvent) => {
    if (blocked) return;
    e.preventDefault();
    zoomWanted = THREE.MathUtils.clamp(zoomWanted + e.deltaY * 0.03, 17, 76);
  };
  const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  const onKeyDown = (e: KeyboardEvent) => {
    if (blocked || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^Arrow/.test(e.code)) e.preventDefault();
    if (/^(Key[WASD]|Arrow)/.test(e.code)) zoomWanted = Math.max(zoomWanted, 66);
    if (e.code === "KeyL" && !e.repeat) toggleLight();
    player.key(e.code, true);
  };
  const onKeyUp = (e: KeyboardEvent) => player.key(e.code, false);
  const onBlur = () => player.releaseKeys();
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", () => events.onHover(null));
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  fireworks.onBoom = (distance, size, x) => audio.boom(distance, size, x, Math.random() < 0.5);

  // ---------------------------------------------------------------- the show
  function runShow(dt: number) {
    const before = showTime;
    const t = (showTime += dt);
    const crossed = (at: number) => before < at && t >= at;
    engine = t < RESTART ? 1 - ramp(t, 0, 3.4) : ramp(t, RESTART, END - 0.5);

    const approach = THREE.MathUtils.clamp((t - 0.8) / (MIDNIGHT - 0.8), 0, 1);
    const front = t < RESTART ? 2600 * (1 - approach) ** 2.1 - ramp(t, MIDNIGHT, MIDNIGHT + 6) * 1500 : THREE.MathUtils.lerp(-1500, 2600, ramp(t, RESTART + 0.4, END));
    skyUniforms.uFront.value = front;
    skyUniforms.uHeat.value = t < RESTART ? 0.4 + 0.6 * ramp(t, 1, 8) : 1 - 0.6 * ramp(t, RESTART, END);
    skyUniforms.uNewYear.value = ramp(t, MIDNIGHT - 0.2, MIDNIGHT + 4) * (1 - ramp(t, RESTART, END - 1));
    weight = 1 - ramp(t, MIDNIGHT + 0.2, MIDNIGHT + 4) * (1 - ramp(t, LANDING, LANDING + 4.5));

    const count = Math.ceil(MIDNIGHT - t);
    if (count !== lastCount && count <= 10 && count >= 1) {
      lastCount = count;
      caption(String(count), "count");
      audio.tick(0.45 + (10 - count) * 0.055);
    }
    if (crossed(MIDNIGHT - 3.2)) audio.whoosh(3.2);
    if (!struck && t >= MIDNIGHT) {
      struck = true;
      flash = 1;
      audio.bell(0.8);
      audio.auldLangSyne();
      caption("Happy New Year", "title");
      for (let i = 0; i < 5; i++) fireworks.launch((i - 2) * 26, 16 + Math.random() * 22, -62 - Math.random() * 20, 24 + Math.random() * 8);
    }
    for (const s of [2.4, 4.8]) if (crossed(MIDNIGHT + s)) audio.bell(0.6);
    if (crossed(MIDNIGHT + 6)) caption("For a moment nobody owns, nothing has any weight.");
    if (crossed(MIDNIGHT + 13)) caption(null);
    if (crossed(RESTART)) {
      caption("Engines running. We are overtaking midnight again.");
      audio.resumeRecord();
    }
    nextRocket -= dt;
    if (nextRocket <= 0 && t < RESTART - 3) {
      if (t < MIDNIGHT) {
        const z = -Math.max(front, 70);
        const spread = Math.min(520, 60 + front * 0.55);
        fireworks.launch((Math.random() - 0.5) * 2 * spread, -18 + Math.random() * 40 + front * 0.03, z - Math.random() * 40, 22 + front * 0.022);
        nextRocket = 0.34 - 0.16 * approach;
      } else {
        const finale = t > RESTART - 9;
        const a = (Math.random() - 0.5) * 2.5;
        const r = 48 + Math.random() * 90;
        fireworks.launch(Math.sin(a) * r, -8 + Math.random() * 46, -Math.cos(a) * r - 10, 17 + Math.random() * 17);
        nextRocket = finale ? 0.16 : 0.3 + Math.random() * 0.42;
      }
    }
    if (t >= END) {
      showTime = -1;
      engine = 1;
      weight = 1;
      skyUniforms.uFront.value = 2600;
      skyUniforms.uNewYear.value = 0;
      skyUniforms.uHeat.value = 0.4;
      caption("11:59. You may press it again.");
      events.onShow(false);
    }
  }

  function turnHands() {
    // The clock is stuck: every second it gains, it loses again.
    let hour = -(11 + 59 / 60) * (Math.PI / 6);
    let minute = -59 * (Math.PI / 30);
    const beat = Math.floor(time);
    const settle = 1 - Math.exp(-(time - beat) * 26) * Math.cos((time - beat) * 60);
    let second = beat % 2 ? 49 + settle : 50 - settle;
    if (showTime >= 0) {
      const t = showTime;
      if (t < MIDNIGHT) {
        const s = Math.max(0, t - COUNT_FROM);
        const whole = Math.floor(s);
        second = 50 + whole - (whole > 0 ? Math.exp(-(s - whole) * 26) : 0);
      } else if (t < RESTART) {
        second = 60 + (t - MIDNIGHT);
        const m = 1 - Math.exp(-(t - MIDNIGHT) * 9);
        minute -= (Math.PI / 30) * m;
        hour -= (Math.PI / 360) * m;
      } else {
        const back = ramp(t, RESTART, END - 0.8);
        second = THREE.MathUtils.lerp(98, 50, back);
        minute -= (Math.PI / 30) * (1 - back) + Math.sin(back * Math.PI) * -1.2;
        hour -= (Math.PI / 360) * (1 - back);
      }
    }
    hands.hour.rotation.z = hour;
    hands.minute.rotation.z = minute;
    hands.second.rotation.z = -second * (Math.PI / 30);
    if (showTime < 0 && beat !== lastTick && entered) {
      lastTick = beat;
      audio.tick(0.12 * (1 - player.outside));
    }
  }

  // ---------------------------------------------------------------- frame
  let slowFrames = 0;
  let fastFrames = 0;
  let smooth = 16;
  function adapt(ms: number) {
    smooth += (Math.min(ms, 100) - smooth) * 0.06;
    if (smooth > 21) slowFrames++;
    else slowFrames = 0;
    if (smooth < 17.2) fastFrames++;
    else fastFrames = 0;
    if (slowFrames > 45 && ratio > 0.6) {
      ratio = Math.max(0.6, ratio * 0.85);
      slowFrames = 0;
      resize();
    } else if (fastFrames > 900 && ratio < Math.min(maxRatio, 1.5)) {
      ratio = Math.min(maxRatio, 1.5, ratio * 1.1);
      fastFrames = 0;
      resize();
    }
  }

  const clockTimer = new THREE.Timer();
  function frame(stamp?: number) {
    clockTimer.update(stamp);
    const raw = clockTimer.getDelta();
    const dt = Math.min(raw, 0.05);
    time += dt;
    if (raw < 0.5 && !document.hidden) adapt(raw * 1000);

    if (showTime >= 0) runShow(raw < 1 ? raw : dt);
    const dim = showTime >= 0 ? 1 - 0.62 * ramp(showTime, MIDNIGHT - 1, MIDNIGHT + 1) * (1 - ramp(showTime, RESTART - 1, RESTART + 3)) : 1;
    lamps += ((lampsOn ? dim : 0) - lamps) * (1 - Math.exp(-dt * 14));
    flash *= Math.exp(-dt * 1.9);

    player.lift = (1 - weight) * (0.22 + 0.05 * Math.sin(time * 0.7));
    player.update(dt);
    if (Math.abs(zoom - zoomWanted) > 0.02) {
      zoom += (zoomWanted - zoom) * (1 - Math.exp(-dt * 6));
      camera.fov = zoom;
      camera.updateProjectionMatrix();
      fireworks.setPixelScale(host.clientHeight * ratio, zoom);
    }

    fireworks.update(dt);
    lanterns.update(time, showTime >= 0 ? Math.max(0, showTime - MIDNIGHT - 1.5) : -1, showTime > RESTART ? ramp(showTime, RESTART, END - 1) : 0);
    confetti.update(time, showTime >= 0 ? showTime - MIDNIGHT : -1, weight, 1 - ramp(showTime, RESTART, END - 0.5), light.uSky.value, lamps);

    skyUniforms.uTime.value = time;
    skyUniforms.uScroll.value += dt * engine * 26;
    engines[0].rotation.z += dt * engine * 24;
    engines[1].rotation.z -= dt * engine * 24;
    propeller.rotation.y += dt * (0.12 + 0.5 * engine);
    chartShip.rotation.z = -time * 0.03;
    if (audio.playing && engine > 0.05) record.rotation.y -= dt * 3.4 * engine;
    horn.rotation.y = Math.sin(time * 1.6) * 0.006;

    for (const door of doors) {
      const near = Math.hypot(player.position.x - door.x, player.position.z + 3.15) < 1.15;
      if (near !== door.wanted) {
        door.wanted = near;
        if (near) audio.door();
      }
      door.open += ((near ? 1 : 0) - door.open) * (1 - Math.exp(-dt * (near ? 6 : 2.4)));
      door.object.rotation.y = door.sign * door.open * 1.72;
    }
    leverAngle += ((lampsOn ? -0.42 : 0.42) - leverAngle) * (1 - Math.exp(-dt * 24));
    lever.rotation.x = leverAngle;
    press *= Math.exp(-dt * 5);
    button.position.copy(buttonHome).addScaledVector(buttonAxis, -0.022 * Math.min(1, press + (showTime >= 0 && showTime < RESTART ? 0.75 : 0)));
    red.emissiveIntensity = showTime >= 0 ? 0.9 : 0.16 + 0.14 * (0.5 + 0.5 * Math.sin(time * 2.2));

    const w = 1 - weight;
    for (const f of floaters) {
      const s = time * 0.55 + f.seed;
      const sway = f.rise === 0 ? 0 : 1;
      const idle = f.rise < 0 ? 0.012 : 0;
      f.object.position.set(
        f.home.x + (Math.sin(s * 0.9) * 0.22 * w * sway - f.home.x * 0.10 * w) * sway,
        f.home.y + (f.rise + Math.sin(s * 1.3) * 0.13) * w * sway + Math.sin(s * 1.1) * idle,
        f.home.z + Math.cos(s * 0.7) * 0.2 * w * sway,
      );
      const spin = f.rise > 0 ? 1 : 0.25;
      f.object.rotation.set(
        f.rotation.x + Math.sin(s * 0.5) * 1.1 * w * spin + (f.rise === 0 ? Math.sin(s * 0.8) * 0.02 + Math.sin(s * 0.9) * 0.25 * w : 0),
        f.rotation.y + (f.rise === 0 ? Math.sin(s * 0.35) * 0.35 : Math.sin(s * 0.31) * 1.4 * w * spin),
        f.rotation.z + Math.cos(s * 0.42) * 0.9 * w * spin,
      );
    }
    turnHands();
    applyLight();
    audio.update(player.outside, engine);

    grade.uniforms.uTime.value = time % 10;
    grade.uniforms.uFlash.value = flash * flash * 0.4;
    // Eyes adapt: brighter when the lamps are out or when standing outside.
    const exposure = 1.0 + 0.9 * (1 - lamps) * (1 - 0.6 * skyUniforms.uNewYear.value) + 0.3 * player.outside * (1 - skyUniforms.uNewYear.value);
    grade.uniforms.uExposure.value += (exposure - grade.uniforms.uExposure.value) * (1 - Math.exp(-dt * 2.2));
    camera.updateMatrixWorld();
    renderer.setRenderTarget(skyTarget);
    renderer.render(skyScene, camera);
    renderer.setRenderTarget(null);
    composer.render(dt);
  }

  host.appendChild(canvas);
  observer.observe(host);
  resize();
  player.update(0.001);
  await renderer.compileAsync(scene, camera);
  if (!signal.aborted) {
    renderer.setAnimationLoop(frame);
    events.onReady();
  }

  const controller: RoomController = {
    enter() {
      entered = true;
      audio.start();
    },
    goTo(place) {
      goTo(place);
    },
    toggleLight,
    pressButton,
    setMuted: (muted) => audio.setMuted(muted),
    setBlocked(value) {
      blocked = value;
      if (value) {
        player.releaseKeys();
        events.onHover(null);
      } else canvas.focus({ preventScroll: true });
    },
    setNights(nights, price) {
      if (board.draw(nights, price) && entered) audio.page();
    },
    sound(name) {
      audio[name]();
    },
    dispose() {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      audio.dispose();
      envOn.dispose();
      envOff.dispose();
      pmrem.dispose();
      composer.dispose();
      skyTarget.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Points) o.geometry.dispose();
      });
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      canvas.remove();
    },
  };
  if (location.hash === "#debug") {
    Object.assign(window, {
      __room: { ...controller, player, renderer, skip: (s: number) => (showTime = s), stats: () => ({ ms: smooth, ratio, calls: renderer.info.render }), light, grade },
    });
  }
  return controller;
}
