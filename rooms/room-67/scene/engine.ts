import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Night } from "@/lib/types";
import { Sound } from "./audio";
import { CalendarBoard } from "./calendar";
import { Cat } from "./cat";
import { buildMaterials, light, updateLight, type Atlas, type MaterialSpec } from "./materials";
import { ease, plateau } from "./noise";
import { Outside, makeDome } from "./outside";
import { EYE, Player, outdoors } from "./player";
import { Show } from "./show";
import { VillageFireworks, makeFlame, makeGlitter, makePuffs, makeSnow } from "./weather";

export type Place = "room" | "balcony" | "button" | "calendar" | "bed";

export interface RoomEvents {
  onProgress(done: number): void;
  onReady(): void;
  onHover(label: string | null): void;
  onOpenBooking(): void;
  onLamps(on: boolean): void;
  onShow(running: boolean): void;
}

interface Hotspot {
  name: string;
  label: () => string;
  box: THREE.Box3;
  outside?: boolean;
  act: () => void;
}

/** Draws the living room first, then the globe on top of it, each with its own depth range. */
class WorldPass extends Pass {
  constructor(private draw: (target: THREE.WebGLRenderTarget) => void) {
    super();
    this.needsSwap = false;
  }
  render(_r: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    this.draw(read);
  }
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const box = (x: number, y: number, z: number, w: number, h: number, d: number) => new THREE.Box3().setFromCenterAndSize(v3(x, y, z), v3(w, h, d));

export async function createRoom(canvas: HTMLCanvasElement, events: RoomEvents) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.autoClear = false;
  let disposed = false;

  // --- Loading -------------------------------------------------------------------------------------------------
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_u, done, total) => events.onProgress(done / Math.max(total, 34));
  const root = "/room/";
  const json = async <T,>(file: string) => {
    manager.itemStart(file);
    const data = (await (await fetch(root + file)).json()) as T;
    manager.itemEnd(file);
    return data;
  };
  const loader = new THREE.TextureLoader(manager);
  const picture = async (file: string, colour = true, mip = true) => {
    const t = await loader.loadAsync(root + file);
    t.flipY = false;
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (mip) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
    } else {
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
    }
    return t;
  };
  const [specs, ranges, catInfo] = await Promise.all([
    json<Record<string, MaterialSpec>>("materials.json"),
    json<Record<string, number>>("light/ranges.json"),
    json<ConstructorParameters<typeof Cat>[0]>("cat.json"),
  ]);
  const names = new Set<string>(["snow_n"]);
  for (const s of Object.values(specs)) for (const n of [s.tex, s.normal]) if (n) names.add(n);
  const textures = new Map<string, THREE.Texture>();
  const atlases: Record<string, Atlas> = {};
  const pano: Record<string, THREE.Texture> = {};
  const [gltf, catBuffer] = await Promise.all([
    new GLTFLoader(manager).loadAsync(root + "room.glb"),
    new THREE.FileLoader(manager).setResponseType("arraybuffer").loadAsync(root + "cat.bin") as Promise<ArrayBuffer>,
    ...[...names].map(async (n) => void textures.set(n, await picture(`tex/${n}.webp`, !n.endsWith("_n")))),
    ...["shell", "stuff", "out"].map(async (a) => {
      const [lamps, night, flash] = await Promise.all(["lamps", "night", "flash"].map((g) => picture(`light/${a}_${g}.webp`, false, false)));
      atlases[a] = { lamps, night, flash, range: v3(ranges[`${a}_lamps`], ranges[`${a}_night`] * (a === "out" ? 1 : 1.9), ranges[`${a}_flash`]) };
    }),
    ...["fire", "rest", "flash"].map(async (g) => void (pano[g] = await picture(`light/pano_${g}.webp`, false, false))),
    document.fonts.load("20px Caprasimo").catch(() => {}),
    document.fonts.load("700 20px 'Alegreya Sans'").catch(() => {}),
  ]);

  // --- Building ------------------------------------------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x2a3350, 0.0065);
  const material = buildMaterials(specs, textures);
  const board = new CalendarBoard();
  const parts = new Map<string, THREE.Object3D>();
  const boardMaterial = new THREE.MeshBasicMaterial({ map: board.texture });
  const emissive: { material: THREE.MeshStandardMaterial; role: string }[] = [];
  gltf.scene.updateMatrixWorld(true);
  for (const node of [...gltf.scene.children]) {
    const atlas = atlases[node.userData.atlas as string] as Atlas | undefined;
    node.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const name = (o.material as THREE.Material).name;
      const spec = specs[name];
      if (spec.role === "calendar") o.material = boardMaterial;
      else {
        const m = material(name, atlas) as THREE.MeshStandardMaterial;
        o.material = m;
        if (spec.emit && spec.role && !emissive.some((e) => e.material === m)) emissive.push({ material: m, role: spec.role });
        if (m.transparent) o.renderOrder = 4;
      }
    });
    parts.set(node.name, node);
    scene.add(node);
  }
  const part = (name: string) => parts.get(name)!;
  for (const h of ["dyn_hour", "dyn_minute"]) part("dyn_watch").attach(part(h));
  for (const s of ["L", "R"]) part(`dyn_door${s}`).attach(part(`dyn_door${s}_glass`));

  const outside = new Outside({ fire: pano.fire, rest: pano.rest, flash: pano.flash }, { fire: ranges.pano_fire, rest: ranges.pano_rest, flash: ranges.pano_flash });
  const cat = new Cat(catInfo, catBuffer, pano.rest, outside.tilt);
  outside.world.add(cat.group, cat.paw);
  const { dome, material: domeMaterial } = makeDome(pano.rest, outside.tilt);
  const snow = makeSnow(11000);
  const glitter = makeGlitter(900);
  const fireworks = new VillageFireworks();
  const candle = makeFlame(0.11, 0.2, 0.35);
  candle.mesh.position.set(-3.72, 1.085, -1.66);
  const fire = makeFlame(0.62, 0.85, 1.1);
  fire.mesh.position.set(1.75, 0.36, -5.05);
  const smoke = makePuffs([v3(-10.6, 0.1, -17), v3(9.8, -0.6, -16.2), v3(5.6, -0.6, -35), v3(-18.4, 0.2, -27), v3(23.2, 0.4, -18.6)], 9, 1.5, 7, 0.16, 0xb8b4c4);
  const steam = makePuffs([v3(2.6, 0.75, 2.4), v3(3.2, 0.75, 2.9)], 8, 0.5, 1.1, 0.1, 0xfff0dc);
  scene.add(dome, snow.points, glitter.points, fireworks.points, candle.mesh, fire.mesh, smoke.points, steam.points);

  // Reflections: one capture of the room with the lights on, one with them off.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const probe = (lamps: number) => {
    light.lamps.value = lamps;
    glow(lamps, 1);
    // Bulbs are tiny; brighter ones here give the brass something to sparkle with.
    for (const { material: m, role } of emissive) if (role === "lamps") m.emissiveIntensity *= 9;
    updateLight(1);
    const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    const camera = new THREE.CubeCamera(0.1, 5000, target);
    camera.position.set(0.4, 1.5, 0);
    scene.add(outside.skyMesh);
    outside.update(0, 0.5, new THREE.Color(), 0, 715);
    renderer.autoClear = true;
    camera.update(renderer, scene);
    renderer.autoClear = false;
    outside.scene.add(outside.skyMesh);
    const env = pmrem.fromCubemap(target.texture).texture;
    target.dispose();
    return env;
  };
  function glow(lamps: number, flicker: number) {
    for (const { material: m, role } of emissive) {
      m.emissiveIntensity = role === "lamps" ? 0.02 + lamps * (m.name === "bulb_main" ? 3 : 1.5) : role === "village" ? 1.9 : role === "ember" ? 1.4 + flicker : 2.2;
    }
    boardMaterial.color.setScalar(0.34 + 0.5 * lamps);
  }
  const envOff = probe(0), envOn = probe(1);
  scene.environment = envOn;

  // --- Drawing -------------------------------------------------------------------------------------------------
  const camera = new THREE.PerspectiveCamera(68, 1, 0.05, 260);
  camera.rotation.order = "YXZ";
  const far = new THREE.PerspectiveCamera(68, 1, 8, 9000);
  far.rotation.order = "YXZ";
  const size = new THREE.Vector2(1, 1);
  const openings = [v3(-3.3, 0, -3.4), v3(3.3, 0, -3.4), v3(-3.3, 4.6, -3.4), v3(3.3, 4.6, -3.4)];
  const hole = new THREE.Vector4();
  /** The part of the screen through which the living room can be seen; false when there is none. */
  const seeOut = (w: number, h: number) => {
    if (outdoors(camera.position.z)) return hole.set(0, 0, w, h);
    let x0 = 1, x1 = -1, y0 = 1, y1 = -1, behind = 0;
    for (const o of openings) {
      const p = o.clone().applyMatrix4(camera.matrixWorldInverse);
      if (p.z > -0.05) { behind++; continue; }
      p.applyMatrix4(camera.projectionMatrix);
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    if (behind === 4) return null;
    if (behind) return hole.set(0, 0, w, h);
    x0 = Math.max(-1, x0); x1 = Math.min(1, x1); y0 = Math.max(-1, y0); y1 = Math.min(1, y1);
    if (x1 <= x0 || y1 <= y0) return null;
    const px = Math.floor(((x0 + 1) / 2) * w), py = Math.floor(((y0 + 1) / 2) * h);
    return hole.set(px, py, Math.ceil(((x1 + 1) / 2) * w) - px + 1, Math.ceil(((y1 + 1) / 2) * h) - py + 1);
  };
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(
    new WorldPass((target) => {
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x0a0810, 1);
      renderer.clear();
      const hole = seeOut(target.width, target.height);
      if (hole) {
        target.scissor.copy(hole);
        target.scissorTest = true;
        renderer.setRenderTarget(target);
        renderer.render(outside.scene, far);
        target.scissorTest = false;
        renderer.setRenderTarget(target);
        renderer.clearDepth();
      }
      renderer.render(scene, camera);
    }),
  );
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.17, 0.5, 1.15);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // Quality steps down on slow machines: resolution first, then fur, then bloom.
  const LEVELS = [
    { scale: 1.75, shells: 22, bloom: true },
    { scale: 1.3, shells: 18, bloom: true },
    { scale: 1, shells: 13, bloom: true },
    { scale: 0.8, shells: 9, bloom: false },
    { scale: 0.6, shells: 7, bloom: false },
  ];
  let level = 0;
  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, l = LEVELS[level];
    const ratio = Math.min(window.devicePixelRatio || 1, l.scale, Math.sqrt(5_200_000 / (w * h)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    bloom.enabled = l.bloom;
    cat.setShells(l.shells);
    size.set(w * ratio, h * ratio);
    for (const c of [camera, far]) {
      c.aspect = w / h;
      c.fov = w / h < 1 ? 82 : 66;
      c.updateProjectionMatrix();
    }
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  // --- Things to touch -----------------------------------------------------------------------------------------
  const sound = new Sound();
  const show = new Show();
  const player = new Player();
  let lamps = true, lampLevel = 1, candleLit = true, corkAt = -9, doorsHeld: boolean | null = null, doorOpen = 0, buttonAt = -9, dip = 0;
  player.onStep = () => sound.step(outdoors(player.position.z));

  const press = () => {
    player.face(0.6, 2.6, -8, v3(1.9, EYE, -1.42));
    buttonAt = clock;
    sound.button();
    if (show.press()) events.onShow(true);
  };
  const toggleLamps = () => {
    lamps = !lamps;
    sound.click(lamps);
    events.onLamps(lamps);
  };
  const openBooking = () => {
    sound.page();
    events.onOpenBooking();
  };
  const hotspots: Hotspot[] = [
    { name: "button", label: () => (show.running ? "Too late now" : "Press the red button"), box: box(2.2, 1.06, -2.3, 0.62, 0.4, 0.62), act: () => {
      if (Math.hypot(player.position.x - 1.9, player.position.z + 1.42) < 0.9) press();
      else player.walkTo(1.9, -1.42, press);
    } },
    { name: "switch", label: () => (lamps ? "Lights off" : "Lights on"), box: box(1.27, 1.36, -3.3, 0.32, 0.42, 0.25), act: toggleLamps },
    { name: "calendar", label: () => "See free nights and book", box: box(4.12, 1.79, 1.02, 0.2, 1.4, 1.9), act: openBooking },
    { name: "register", label: () => "Open the guest register", box: box(3.9, 0.9, 1.02, 0.6, 0.35, 0.8), act: openBooking },
    { name: "music", label: () => (sound.playing ? "Stop the music box" : "Wind the music box"), box: box(3.75, 0.55, -1.25, 0.75, 0.75, 1.7), act: () => {
      sound.playing = !sound.playing;
      sound.beat = 0;
      sound.click(true);
    } },
    { name: "champagne", label: () => "Pop the cork", box: box(1.79, 0.95, 0.29, 0.34, 0.6, 0.34), act: () => { corkAt = clock; sound.cork(); } },
    { name: "candle", label: () => (candleLit ? "Blow out the candle" : "Light the candle"), box: box(-3.72, 0.9, -1.66, 0.35, 0.6, 0.35), act: () => { candleLit = !candleLit; sound.puff(); } },
    { name: "bath", label: () => "Test the water", box: box(2.95, 0.5, 2.62, 1.75, 0.8, 1.75), act: () => { dip = clock; sound.splash(); } },
    { name: "bed", label: () => "Lie down", box: box(-2.7, 0.45, -0.1, 2.4, 0.55, 2.0), act: () => go("bed") },
    { name: "chair", label: () => "Sit in the walnut", box: box(-2.55, 0.5, -2.3, 1.1, 0.9, 1.1), act: () => { player.sit(v3(-2.45, 1.12, -2.1)); player.face(-2.2, 1.6, -9, v3(-2.45, 1.12, -2.1)); sound.creak(); } },
    { name: "doors", label: () => (doorOpen > 0.5 ? "Go out on the balcony" : "Open the balcony doors"), box: box(0, 1.15, -3.5, 1.9, 2.3, 0.2), act: () => go(outdoors(player.position.z) ? "room" : "balcony") },
    { name: "fire", outside: true, label: () => "Warm your hands", box: box(1.75, 0.5, -5.05, 0.8, 1, 0.8), act: () => { player.walkTo(1.05, -4.75); player.face(1.75, 0.6, -5.05); } },
    { name: "sugar", outside: true, label: () => "Sit on a sugar cube", box: box(-1.55, 0.3, -5.2, 1.2, 0.6, 0.8), act: () => { player.sit(v3(-1.6, 1.16, -5.05)); player.face(4, 4, -30, v3(-1.6, 1.16, -5.05)); } },
  ];

  function go(place: Place) {
    if (place === "balcony") {
      doorsHeld = true;
      player.walkTo(0.2, -5.45);
      player.face(3, 5, -40, v3(0.2, EYE, -5.4));
    } else if (place === "room") {
      player.walkTo(0.1, 2.75, () => player.face(0, 1.75, -8));
      player.face(0, 1.6, outdoors(player.position.z) ? 4 : -8);
    } else if (place === "button") {
      player.walkTo(1.9, -1.42);
      player.face(2.2, 1.1, -2.3, v3(1.9, EYE, -1.42));
    } else if (place === "calendar") {
      player.walkTo(2.2, 1.55);
      player.face(4.1, 1.62, 1.1, v3(2.2, EYE, 1.55));
    } else {
      player.sit(v3(-3.05, 1.02, -0.05));
      player.face(-0.4, 2.35, -3.4, v3(-3.05, 1.02, -0.05));
      sound.creak();
    }
  }

  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2(9, 9);
  const hit = new THREE.Vector3();
  const floor = new THREE.Plane(v3(0, 1, 0), 0);
  const pick = (): { spot?: Hotspot; ground?: THREE.Vector3 } => {
    ray.setFromCamera(pointer, camera);
    const out = outdoors(player.position.z);
    let best: Hotspot | undefined, near = Infinity;
    for (const s of hotspots) {
      if (!!s.outside !== out && s.name !== "doors") continue;
      if (s.box.containsPoint(ray.ray.origin) || !ray.ray.intersectBox(s.box, hit)) continue;
      const d = hit.distanceTo(ray.ray.origin);
      if (d < near) (near = d), (best = s);
    }
    const g = ray.ray.intersectPlane(floor, hit);
    if (g && Math.abs(g.x) < 4.1 && g.z < 3.5 && g.z > -5.9 && g.distanceTo(ray.ray.origin) < near && (outdoors(g.z) === out || (Math.abs(g.x) < 0.9 && out === false))) return { ground: g.clone() };
    return { spot: best };
  };

  let dragging = false, travelled = 0, lastX = 0, lastY = 0, hovered: string | null = null;
  const setPointer = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  const down = (e: PointerEvent) => {
    if (e.button) return;
    sound.start();
    canvas.focus({ preventScroll: true });
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    dragging = true;
    travelled = 0;
    lastX = e.clientX;
    lastY = e.clientY;
    setPointer(e);
  };
  const move = (e: PointerEvent) => {
    setPointer(e);
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    travelled += Math.abs(dx) + Math.abs(dy);
    if (travelled > 5) player.look(-dx * 0.0036, -dy * 0.0036);
  };
  const up = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (travelled > 5) return;
    setPointer(e);
    const { spot, ground } = pick();
    if (spot) spot.act();
    else if (ground) player.walkTo(ground.x, ground.z);
  };
  const cancel = () => (dragging = false);
  const leave = () => pointer.set(9, 9);
  const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && e.target !== canvas && e.target !== document.body;
  const keydown = (e: KeyboardEvent) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    sound.start();
    if (e.code.startsWith("Arrow")) e.preventDefault();
    if (e.code === "KeyL" && !e.repeat) toggleLamps();
    if ((e.code === "Space" || e.code === "Enter") && !e.repeat) {
      e.preventDefault();
      // Use whatever is in the middle of the view.
      pointer.set(0, 0);
      pick().spot?.act();
    }
    player.keys.add(e.code);
  };
  const keyup = (e: KeyboardEvent) => player.keys.delete(e.code);
  const blur = () => player.keys.clear();
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", cancel);
  canvas.addEventListener("pointerleave", leave);
  window.addEventListener("keydown", keydown);
  window.addEventListener("keyup", keyup);
  window.addEventListener("blur", blur);
  const visibility = () => sound.sleep(document.hidden);
  document.addEventListener("visibilitychange", visibility);

  fireworks.onLaunch = () => sound.launch();
  fireworks.onPop = (at) => sound.pop(at.distanceTo(camera.position));

  // --- Loose things that float when the globe is shaken --------------------------------------------------------
  const loose = ([["dyn_cork0", 1.5, 1.6], ["dyn_cork1", 1.2, -1.3], ["dyn_bucket", 0.75, 0.7], ["dyn_flute0", 0.95, 1.4], ["dyn_flute1", 1.15, -1.7], ["dyn_berry", 1.0, 1.1], ["dyn_register", 0.8, 0.9], ["dyn_walnut", 0.7, 0.5]] as const).map(([name, height, spin], i) => {
    const o = part(name);
    return { o, height, spin, home: o.position.clone(), i };
  });
  // Their shadows are not baked: soft patches that fade as things rise.
  const patch = document.createElement("canvas");
  patch.width = patch.height = 64;
  const ink = patch.getContext("2d")!;
  const fade = ink.createRadialGradient(32, 32, 4, 32, 32, 32);
  for (const [at, a] of [[0, 0.82], [0.55, 0.72], [0.75, 0.34], [1, 0]]) fade.addColorStop(at, `rgba(0,0,0,${a})`);
  ink.fillStyle = fade;
  ink.fillRect(0, 0, 64, 64);
  const shadowTexture = new THREE.CanvasTexture(patch);
  const shadows = loose.map(({ o, height }) => {
    const b = new THREE.Box3().setFromObject(o), s = b.getSize(v3(0, 0, 0)), c = b.getCenter(v3(0, 0, 0));
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.x * 1.4, s.z * 1.4), new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    mesh.rotation.x = -Math.PI / 2;
    // The walnut rocks a little below the boards.
    mesh.position.set(c.x, Math.max(b.min.y, 0) + 0.004, c.z);
    mesh.renderOrder = 1;
    scene.add(mesh);
    return { mesh, height };
  });
  const watchHome = part("dyn_watch").position.clone();
  const buttonHome = part("dyn_button").position.clone();
  const buttonNormal = v3(0, Math.cos(0.45), Math.sin(0.45));

  // --- The loop ------------------------------------------------------------------------------------------------
  let clock = 0, last = performance.now(), fall = 0, swirl = 0, frames = 0, slow = 0, wasRunning = false, warm = 0, nextFlash = 0, reflectionOn = true, exposure = 1, covered = 0, shifted = 0, changedAt = 0, raisedAt = -99, patience = 9;
  camera.userData.shifted = 0;
  const sparks: { at: number; colour: THREE.Color }[] = [];
  const flash = new THREE.Color();
  const rootTilt = new THREE.Matrix4();
  const pivot = v3(0, -47, -2);

  const frame = (now: number) => {
    if (disposed) return;
    const raw = (now - last) / 1000;
    last = now;
    const dt = Math.min(raw, 0.05);
    clock += dt;
    const flicker = 0.5 + 0.28 * Math.sin(clock * 7.3) * Math.sin(clock * 3.1) + 0.22 * Math.sin(clock * 13.7 + 2);

    player.update(dt);
    show.update(dt, cat, sound, clock);
    if (wasRunning && !show.running) events.onShow(false);
    wasRunning = show.running;

    // Fireworks over the city light up the big room, the cat and us.
    flash.setRGB(0, 0, 0);
    if (show.windowShow > 0.05 && clock > nextFlash) {
      nextFlash = clock + 0.22 + Math.random() * 0.6;
      sparks.push({ at: clock, colour: new THREE.Color().setHSL(Math.random() < 0.4 ? 0.1 : Math.random(), 0.8, 0.55) });
      if (sparks.length > 8) sparks.shift();
    }
    for (const s of sparks) flash.add(new THREE.Color().copy(s.colour).multiplyScalar(show.windowShow * 0.85 * Math.exp(-(clock - s.at) * 3.2)));
    fireworks.update(clock, show.village, flash, size.y * 0.75);
    light.flash.copy(flash);

    // Lights.
    lampLevel = ease(lampLevel, lamps ? 1 : 0, 16, dt);
    light.lamps.value = lampLevel * show.lampFactor;
    glow(light.lamps.value, flicker);
    updateLight(flicker);
    if (reflectionOn !== lamps) scene.environment = (reflectionOn = lamps) ? envOn : envOff;

    // Eyes get used to the dark.
    exposure = ease(exposure, outdoors(player.position.z) ? 1 : 1.55 - 0.55 * lampLevel, 1.3, dt);
    renderer.toneMappingExposure = exposure;

    // The globe leans: from inside, it is the living room that tilts.
    outside.world.rotation.set(show.tip.x, 0, -show.tip.z);
    outside.world.position.copy(pivot).applyEuler(outside.world.rotation).negate().add(pivot);
    rootTilt.makeRotationFromEuler(outside.world.rotation).invert();
    outside.tilt.setFromMatrix4(rootTilt);
    const minutes = show.minutes(clock);
    outside.update(clock, flicker, flash, show.windowShow, minutes);

    // Camera.
    const wide = canvas.clientWidth || 1;
    shifted = ease(shifted, covered, 5, dt);
    if (Math.abs(shifted - camera.userData.shifted) > 0.2 || camera.userData.wide !== wide) {
      Object.assign(camera.userData, { shifted, wide });
      for (const c of [camera, far]) {
        c.filmOffset = (shifted / 2 / wide) * 2 * Math.tan((c.fov * Math.PI) / 360) * c.aspect * c.getFilmWidth();
        c.updateProjectionMatrix();
      }
    }
    const j = show.shake * 0.05;
    camera.position.copy(player.position).add(v3((Math.random() - 0.5) * j, (Math.random() - 0.5) * j, (Math.random() - 0.5) * j));
    camera.rotation.set(player.pitch + show.tip.x * 0.5 + (Math.random() - 0.5) * j * 0.6, player.yaw, show.tip.z * 0.42 * Math.cos(player.yaw) + (Math.random() - 0.5) * j * 0.5);
    camera.updateMatrixWorld();
    far.position.copy(camera.position);
    far.quaternion.copy(camera.quaternion);
    cat.update(clock, dt, show.village || show.windowShow > 0.5 ? v3(Math.sin(clock * 0.9) * 22, 14 + Math.sin(clock * 1.3) * 8, -30) : camera.position, show.awake, show.front, flash, flicker);

    // Snow, glass, flames.
    fall += dt * (1 + show.storm * 2.2);
    swirl += dt * (0.03 + show.storm * 1.9);
    const scale = size.y * 0.75;
    Object.assign(snow.material.uniforms.uFall, { value: fall });
    snow.material.uniforms.uSwirl.value = swirl;
    snow.material.uniforms.uStorm.value = show.storm;
    snow.material.uniforms.uTime.value = clock;
    snow.material.uniforms.uScale.value = scale;
    snow.material.uniforms.uFlash.value.copy(flash);
    glitter.points.visible = show.storm > 0.01;
    glitter.material.uniforms.uTime.value = clock;
    glitter.material.uniforms.uSwirl.value = swirl;
    glitter.material.uniforms.uAmount.value = show.storm;
    glitter.material.uniforms.uScale.value = scale;
    glitter.material.uniforms.uFlash.value.copy(flash);
    for (const p of [smoke, steam]) {
      p.material.uniforms.uTime.value = clock;
      p.material.uniforms.uScale.value = scale;
    }
    domeMaterial.uniforms.uFog.value = show.fog;
    domeMaterial.uniforms.uFogAt.value.set(0.02, -0.12, -1).normalize();
    domeMaterial.uniforms.uTap.value = show.tap;
    domeMaterial.uniforms.uTapAt.value.set(-0.26, -0.05, -1).normalize();
    domeMaterial.uniforms.uFlash.value.copy(flash);
    warm = ease(warm, candleLit ? 1 : 0, 9, dt);
    candle.material.uniforms.uTime.value = clock;
    candle.material.uniforms.uOn.value = warm;
    candle.material.uniforms.uLean.value = show.tip.z * 1.5;
    fire.material.uniforms.uTime.value = clock * 1.3;
    fire.material.uniforms.uLean.value = show.tip.z * 1.2 + show.storm * 0.25 * Math.sin(clock * 5);

    // Doors swing open for anyone who comes close.
    const nearDoor = Math.hypot(player.position.x, player.position.z + 3.5) < 2.0 || outdoors(player.position.z);
    if (nearDoor && !player.walking) doorsHeld = null;
    const wantOpen = doorsHeld || nearDoor || show.running;
    if (wantOpen !== doorOpen > 0.5 && Math.abs(doorOpen - (wantOpen ? 1 : 0)) > 0.98) sound.creak();
    doorOpen = ease(doorOpen, wantOpen ? 1 : 0, 3.6, dt);
    part("dyn_doorL").rotation.y = -(1 - doorOpen) * Math.PI * 0.56;
    part("dyn_doorR").rotation.y = (1 - doorOpen) * Math.PI * 0.56;

    // Small machines.
    part("dyn_switch").rotation.x = 0.42 - 0.84 * lampLevel;
    const since = clock - buttonAt;
    part("dyn_button").position.copy(buttonHome).addScaledVector(buttonNormal, -0.045 * plateau(0, 0.07, show.running ? 38 : 0.16, show.running ? 40 : 0.4, show.running ? show.t : since));
    if (sound.playing) {
      part("dyn_cylinder").rotation.z -= (dt * Math.PI * 2) / (64 * sound.tempo);
      part("dyn_key").rotation.z = clock * 0.9;
    }
    const swing = Math.sin(clock * 1.5) * 0.02 - show.tip.z * 1.1 + show.shake * 0.12 * Math.sin(clock * 11);
    part("dyn_watch").position.copy(watchHome);
    part("dyn_watch").rotation.set(show.tip.x * 1.2, Math.sin(clock * 0.4) * 0.12 + show.lift * Math.sin(clock * 0.8) * 0.8, swing);
    part("dyn_minute").rotation.z = (-minutes / 60) * Math.PI * 2;
    part("dyn_hour").rotation.z = (-minutes / 720) * Math.PI * 2;
    for (const { o, height, spin, home, i } of loose) {
      const e = show.lift, w = clock * 0.7 + i * 2.1, hop = show.shake * 0.05 * Math.abs(Math.sin(clock * 24 + i));
      o.position.set(home.x + e * (Math.sin(w) * 0.3 - show.tip.z * 1.2), home.y + e * (height + Math.sin(w * 1.6) * 0.16) + hop, home.z + e * Math.cos(w * 0.8) * 0.3);
      o.rotation.set(e * Math.sin(w * 0.9) * 0.6 * spin, e * w * spin * 0.5 * e, e * Math.cos(w * 0.7) * 0.5 * spin);
    }
    for (const { mesh, height } of shadows) {
      mesh.material.opacity = 1 - Math.min(1, show.lift * height * 1.6);
      mesh.scale.setScalar(1 + show.lift * 0.5);
    }
    const sinceCork = clock - corkAt;
    if (sinceCork < 1.2) part("dyn_bucket").rotation.z += Math.sin(sinceCork * 40) * 0.05 * Math.exp(-sinceCork * 5);
    if (!show.running) part("dyn_walnut").rotation.x += Math.sin(clock * 1.9) * (player.seat && player.position.x < -2 && player.position.z < -1.5 ? 0.03 : 0.004);
    part("bathwater").position.y = Math.sin(clock * 9) * 0.01 * Math.exp(-(clock - dip) * 2) + show.tip.z * 0.02;
    fizz(sinceCork);

    const out = outdoors(player.position.z) ? 1 : doorOpen * 0.25;
    sound.ambience(out, show.storm, 0.9 * (1 - show.awake), Math.sin(clock * 1.15), show.rumble);

    // Hover label.
    if (!dragging) {
      const spot = pointer.x < 5 ? pick().spot : undefined, label = spot ? spot.label() : null;
      if (label !== hovered) events.onHover((hovered = label));
      canvas.style.cursor = spot ? "pointer" : "grab";
    } else canvas.style.cursor = "grabbing";

    composer.render(dt);
    // Judge the machine on steady running only, not on hidden tabs or the first frames.
    if (++frames > 60 && raw < 0.25) {
      slow = ease(slow || raw, raw, 1.2, dt);
      if (slow > 0.0235 && frames > 150 && level < LEVELS.length - 1) {
        // Slow again right after a step up: this level is too much, leave it for a good while.
        if (clock - raisedAt < 8) patience = Math.min(patience * 4, 600);
        change(level + 1);
      } else if (level > 0 && slow < 0.0185 && clock - changedAt > patience && !show.running) {
        // The dip was somebody else's; go back up.
        raisedAt = clock;
        change(level - 1);
      }
    }
  };
  function change(to: number) {
    level = to;
    frames = 0;
    slow = 0;
    changedAt = clock;
    resize();
  }

  // Champagne: a little fountain of bubbles.
  const fizzGeometry = new THREE.BufferGeometry();
  const fizzSeed = Float32Array.from({ length: 80 * 3 }, () => Math.random());
  fizzGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(80 * 3), 3));
  const fizzPoints = new THREE.Points(fizzGeometry, new THREE.PointsMaterial({ color: 0xffdf9a, size: 0.018, transparent: true, opacity: 0.9, depthWrite: false }));
  fizzPoints.frustumCulled = false;
  scene.add(fizzPoints);
  function fizz(t: number) {
    fizzPoints.visible = t >= 0 && t < 1.8;
    if (!fizzPoints.visible) return;
    const p = fizzGeometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < 80; i++) {
      const a = fizzSeed[i * 3] * 6.283, v = 0.25 + fizzSeed[i * 3 + 1] * 0.5, s = Math.max(0, t - fizzSeed[i * 3 + 2] * 0.5);
      p.setXYZ(i, 1.86 + Math.cos(a) * v * s * 0.7, Math.max(0.76, 1.25 + (1.6 + v * 2) * s - 4.4 * s * s), 0.19 + Math.sin(a) * v * s * 0.7);
    }
    p.needsUpdate = true;
  }

  // Compile everything, including what only appears later, so the surprise does not stutter.
  cat.paw.visible = glitter.points.visible = fireworks.points.visible = true;
  renderer.compile(outside.scene, far);
  renderer.compile(scene, camera);
  frame(performance.now());
  cat.paw.visible = true;
  composer.render(0);
  renderer.setAnimationLoop(frame);
  events.onReady();

  return {
    go,
    openBooking,
    toggleLamps,
    setMuted: (m: boolean) => { sound.start(); sound.setMuted(m); },
    /** How many pixels on the right are hidden behind the booking panel. */
    setCovered: (pixels: number) => (covered = pixels),
    setNights: (nights: Night[]) => board.draw(nights),
    /** For tests: where we are, how fast we draw, and a way to jump in time. */
    debug: { player, show, sound, hotspots, scene, outside, cat, bloom, setLevel: (l: number) => { level = l; frames = -1e9; resize(); }, renderer, camera, info: () => ({ level, slow, clock }), jump: (t: number) => (show.t = t) },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", visibility);
      sound.close();
      composer.dispose();
      renderer.dispose();
    },
  };
}
export type RoomHandle = Awaited<ReturnType<typeof createRoom>>;
