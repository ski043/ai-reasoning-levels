import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { Sound } from "./audio";
import { buildOcean } from "./ocean";
import { buildRoom, Interactive } from "./room";
import { buildWhale, VISIT_SECONDS } from "./whale";

export interface WorldEvents {
  onHover(label: string | null, x: number, y: number): void;
  onRegister(): void;
  onNote(id: string): void;
  onSubtitle(text: string | null): void;
  onLight(on: boolean): void;
  onVisit(active: boolean): void;
  onPose(pose: Pose | null): void;
}

export type Pose = "chair" | "bed";

export interface World {
  enter(): void;
  toggleLights(): void;
  pressButton(): void;
  setMuted(muted: boolean): void;
  setInputEnabled(enabled: boolean): void;
  stand(): void;
  dispose(): void;
}

const SUBTITLES: [number, number, string][] = [
  [0.4, 3.4, "The glass lifts. Somewhere under the floor, a brass horn calls into the dark."],
  [3.6, 6.2, "The reef goes quiet. Even the lantern-fish leaves."],
  [6.6, 10.6, "Something very large answers."],
  [11.6, 15.6, "She is coming to the window."],
  [18, 21.4, "“Hello, Marigold.”"],
  [21.8, 26, "She sings your call back to you. She remembers this room."],
  [28, 33, "She will come again. She always does."],
];

const VIEW = {
  start: { pos: new THREE.Vector3(0.35, 1.65, 3.15), yaw: 0.03, pitch: 0.02 },
  visit: { pos: new THREE.Vector3(0.05, 1.65, -0.5), yaw: 0, pitch: 0.08 },
  chair: { pos: new THREE.Vector3(-1.4, 1.36, -2.3), yaw: -0.42, pitch: 0.17 },
  bed: { pos: new THREE.Vector3(-4.25, 1.22, 1.55), yaw: -Math.PI / 2, pitch: 0.72 },
};

const smooth = THREE.MathUtils.smoothstep;
const damp = THREE.MathUtils.damp;

export function createWorld(container: HTMLElement, events: WorldEvents): World {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  container.appendChild(renderer.domElement);
  const canvas = renderer.domElement;
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none";
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "A hotel room on the ocean floor. Drag to look around, use W A S D to walk, click objects to use them.");

  const camera = new THREE.PerspectiveCamera(64, 1, 0.05, 160);
  camera.rotation.order = "YXZ";
  const roomScene = new THREE.Scene();
  const room = buildRoom();
  roomScene.add(room.group);
  const ocean = buildOcean();
  const whale = buildWhale();
  ocean.scene.add(whale.group);

  // a warm little world for the brass to reflect, made of glowing panels
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicMaterial({ color: 0x1b1612, side: THREE.BackSide })));
  const panel = (color: number, k: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    envScene.add(m);
  };
  panel(0xffc37a, 7, 2.5, 2.5, 0, 2.9, 0);
  panel(0x3ab6d8, 1.6, 3.5, 3.5, 0, 0, -4.9);
  panel(0xffa860, 3, 1, 2.5, -4.9, 0, 2);
  panel(0xffd9ac, 1.4, 3, 1.5, 4.9, 0.5, -1);
  panel(0xffe0b8, 0.8, 4, 2, 0, 0, 4.9);
  const envTarget = pmrem.fromScene(envScene, 0.02);
  roomScene.environment = envTarget.texture;
  pmrem.dispose();

  const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(ocean.scene, camera));
  const roomPass = new RenderPass(roomScene, camera);
  roomPass.clear = false;
  composer.addPass(roomPass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.4, 0.5, 0.95);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  // ---------------------------------------------------------- state
  const sound = new Sound();
  const state = { lightsOn: true, music: false, dome: 0, press: 0, shake: 0 };
  const pos = VIEW.start.pos.clone();
  let yaw = VIEW.start.yaw;
  let pitch = VIEW.start.pitch;
  let fov = 64;
  let lightK = 1;
  let lightChangedAt = -10;
  let inputEnabled = false;
  let entered = false;
  let pose: Pose | null = null;
  const standing = { pos: VIEW.start.pos.clone(), yaw: VIEW.start.yaw, pitch: VIEW.start.pitch };
  let glide: { pos: THREE.Vector3; yaw: number; pitch: number } | null = null;
  let visitStart = -1;
  let visitGuided = false;
  let subtitle: string | null = null;
  let flash: { text: string; until: number } | null = null;
  const keys = new Set<string>();
  const clock = new THREE.Timer();
  clock.connect(document);
  let t = 0;
  const now = () => performance.now() / 1000;

  const setPose = (p: Pose | null) => {
    pose = p;
    events.onPose(p);
  };
  const stand = () => {
    if (!pose) return;
    glide = { ...standing, pos: standing.pos.clone() };
    setPose(null);
  };
  const takeSeat = (p: Pose) => {
    if (pose === p) return stand();
    if (!pose) {
      standing.pos.copy(pos);
      standing.yaw = yaw;
      standing.pitch = pitch;
    }
    setPose(p);
    glide = { ...VIEW[p], pos: VIEW[p].pos.clone() };
    sound.click();
  };

  const toggleLights = () => {
    state.lightsOn = !state.lightsOn;
    lightChangedAt = now();
    sound.lightSwitch(state.lightsOn);
    events.onLight(state.lightsOn);
    if (!state.lightsOn && visitStart < 0) flash = { text: "In the dark, the paint wakes up.", until: now() + 4 };
  };

  const pressButton = () => {
    if (visitStart >= 0) {
      flash = { text: "She is already on her way. Patience.", until: now() + 2.5 };
      return;
    }
    visitStart = now();
    visitGuided = true;
    flash = null;
    sound.visitation();
    events.onVisit(true);
    if (pose === "bed") stand();
  };

  const act = (hit: Interactive) => {
    switch (hit.id) {
      case "switch":
        return toggleLights();
      case "button":
        return pressButton();
      case "register":
        sound.click();
        return events.onRegister();
      case "chair":
      case "bed":
        return takeSeat(hit.id);
      case "gramophone":
        state.music = sound.toggleMusic();
        flash = { text: state.music ? "A little waltz, much played." : "The needle lifts.", until: now() + 3 };
        return;
      default:
        sound.click();
        events.onNote(hit.id);
    }
  };

  // ---------------------------------------------------------- picking
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const pick = (clientX: number, clientY: number): Interactive | null => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    for (const hit of ray.intersectObject(room.group, true)) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.interact) o = o.parent;
      if (o) {
        // from the armchair or bed, the furniture you are on should not block the view
        const found = o.userData.interact as Interactive;
        if (found.id === pose) continue;
        return found;
      }
      const mat = (hit.object as THREE.Mesh).material as THREE.Material | undefined;
      if (hit.object instanceof THREE.Points || mat?.transparent) continue;
      return null;
    }
    return null;
  };

  // ---------------------------------------------------------- input
  let drag: { id: number; x: number; y: number; moved: number } | null = null;
  let hover: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => {
    if (!inputEnabled || e.button !== 0) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
  };
  const onMove = (e: PointerEvent) => {
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.moved > 6) {
        const speed = 0.0032 * (fov / 64);
        yaw += dx * speed;
        pitch = THREE.MathUtils.clamp(pitch + dy * speed, -1.25, 1.35);
        visitGuided = false;
        if (glide) glide = null;
      }
    }
    hover = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const clicked = drag.moved <= 6;
    drag = null;
    if (!clicked || !inputEnabled) return;
    const hit = pick(e.clientX, e.clientY);
    if (hit) act(hit);
    else if (pose) stand();
  };
  const onLeave = () => {
    hover = null;
    events.onHover(null, 0, 0);
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    fov = THREE.MathUtils.clamp(fov + e.deltaY * 0.03, 35, 75);
  };
  const MOVE_KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
  const onKeyDown = (e: KeyboardEvent) => {
    if (!inputEnabled || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement)?.closest?.("input, textarea, select")) return;
    if (MOVE_KEYS.includes(e.code)) {
      e.preventDefault();
      keys.add(e.code);
    }
    if (e.repeat) return;
    if (e.code === "KeyL") toggleLights();
    if (e.code === "Escape") stand();
    if (e.code === "KeyE") {
      const r = canvas.getBoundingClientRect();
      const hit = pick(r.left + r.width / 2, r.top + r.height / 2);
      if (hit) act(hit);
    }
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
  const onBlur = () => keys.clear();
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", () => (drag = null));
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  const blocked = (x: number, z: number) =>
    room.colliders.some((c) => x > c.x0 - 0.22 && x < c.x1 + 0.22 && z > c.z0 - 0.22 && z < c.z1 + 0.22);
  const walk = (dt: number) => {
    const has = (a: string, b: string) => (keys.has(a) || keys.has(b) ? 1 : 0);
    const forward = has("KeyW", "ArrowUp") - has("KeyS", "ArrowDown");
    const strafe = has("KeyD", "KeyD") - has("KeyA", "KeyA");
    const turn = has("ArrowLeft", "ArrowLeft") - has("ArrowRight", "ArrowRight");
    yaw += turn * dt * 1.7;
    if (turn) visitGuided = false;
    if (!forward && !strafe) return;
    visitGuided = false;
    // walking gets you up from wherever you are, keeping your gaze
    if (pose) {
      standing.yaw = yaw;
      standing.pitch = 0;
      return stand();
    }
    glide = null;
    const len = Math.hypot(forward, strafe);
    const step = (dt * 2.4) / len;
    const dx = (-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * step;
    const dz = (-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) * step;
    const nx = THREE.MathUtils.clamp(pos.x + dx, -4.6, 4.6);
    const nz = THREE.MathUtils.clamp(pos.z + dz, -4.0, 4.05);
    if (!blocked(nx, pos.z) || blocked(pos.x, pos.z)) pos.x = nx;
    if (!blocked(pos.x, nz) || blocked(pos.x, pos.z)) pos.z = nz;
  };

  const angleTo = (from: number, to: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));

  // ---------------------------------------------------------- frame
  let frames = 0;
  let measured = 0;
  let raf = 0;
  let lastHover = "";
  const frame = () => {
    raf = requestAnimationFrame(frame);
    clock.update();
    const raw = clock.getDelta();
    const dt = Math.min(raw, 0.05);
    t += dt;

    // drop resolution if this machine struggles
    if (raw < 0.5) {
      frames++;
      measured += raw;
    }
    if (measured > 3) {
      if (frames / measured < 45 && pixelRatio > 0.75) {
        pixelRatio = Math.max(0.75, pixelRatio - 0.25);
        resize();
      }
      frames = measured = 0;
    }

    if (inputEnabled) walk(dt);

    // the visit
    const s = visitStart < 0 ? -1 : now() - visitStart;
    let calm = 0;
    let dim = 1;
    state.shake = 0;
    if (s >= 0) {
      state.dome = smooth(s, 0, 0.45) * (1 - smooth(s, VISIT_SECONDS - 1.2, VISIT_SECONDS - 0.2));
      state.press = smooth(s, 0.45, 0.6) * (1 - smooth(s, 0.9, 1.3));
      calm = smooth(s, 2.2, 6) * (1 - smooth(s, 28, VISIT_SECONDS));
      dim = 1 - 0.82 * smooth(s, 3, 7) * (1 - smooth(s, 28, 32));
      if (s > 2.6 && s < 4.4) dim *= Math.sin(s * 47) * Math.sin(s * 29) > 0.1 ? 0.25 : 1;
      state.shake = smooth(s, 9.5, 12) * (1 - smooth(s, 15.5, 18)) + 0.3 * smooth(s, 27, 28) * (1 - smooth(s, 29, 31));
      // walk the guest to the window, unless they would rather look elsewhere
      if (visitGuided && s > 1.4) {
        const v = pose === "chair" ? VIEW.chair : VIEW.visit;
        const speed = 0.9;
        if (pose !== "chair") {
          pos.x = damp(pos.x, v.pos.x, speed, dt);
          pos.z = damp(pos.z, v.pos.z, speed, dt);
          pos.y = damp(pos.y, v.pos.y, speed * 2, dt);
        }
        yaw = damp(yaw, angleTo(yaw, v.yaw), 1.6, dt);
        pitch = damp(pitch, v.pitch, 1.6, dt);
        glide = null;
      }
      if (s >= VISIT_SECONDS) {
        visitStart = -1;
        state.dome = state.press = 0;
        events.onVisit(false);
      }
    }

    if (glide) {
      pos.x = damp(pos.x, glide.pos.x, 4.5, dt);
      pos.y = damp(pos.y, glide.pos.y, 4.5, dt);
      pos.z = damp(pos.z, glide.pos.z, 4.5, dt);
      yaw = damp(yaw, angleTo(yaw, glide.yaw), 4.5, dt);
      pitch = damp(pitch, glide.pitch, 4.5, dt);
      if (pos.distanceTo(glide.pos) < 0.01 && Math.abs(pitch - glide.pitch) < 0.01) glide = null;
    }

    const text = s >= 0 ? (SUBTITLES.find(([a, b]) => s >= a && s < b)?.[2] ?? null) : flash && now() < flash.until ? flash.text : null;
    if (text !== subtitle) events.onSubtitle((subtitle = text));

    camera.position.copy(pos);
    const shake = state.shake * 0.012;
    camera.position.x += Math.sin(t * 37) * shake;
    camera.position.y += Math.sin(t * 51) * shake + (pose ? Math.sin(t * 1.1) * 0.006 : 0);
    camera.rotation.set(pitch, yaw, Math.sin(t * 23) * shake * 0.3);
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov = damp(camera.fov, fov, 10, dt);
      camera.updateProjectionMatrix();
    }

    // lamps: they stutter on and fade out
    lightK = damp(lightK, state.lightsOn ? 1 : 0, state.lightsOn ? 9 : 7, dt);
    const since = now() - lightChangedAt;
    let k = lightK;
    if (state.lightsOn && since < 0.4) k *= Math.sin(since * 70) > -0.2 ? 1 : 0.25;
    const lit = k * dim;
    room.setLight(lit);
    roomScene.environmentIntensity = 0.04 + 0.5 * lit;
    bloom.strength = 0.3 + (1 - lit) * 0.45;
    bloom.threshold = 0.96 - (1 - lit) * 0.38;

    room.update(t, dt, state);
    ocean.update(t, dt, calm, 1 - lit);
    whale.update(s, t, camera);

    if (hover && !drag && inputEnabled) {
      const hit = pick(hover.x, hover.y);
      const label = hit ? hit.label : null;
      canvas.style.cursor = hit ? "pointer" : "grab";
      const key = `${label}|${hover.x}|${hover.y}`;
      if (key !== lastHover) {
        lastHover = key;
        const r = canvas.getBoundingClientRect();
        events.onHover(label, hover.x - r.left, hover.y - r.top);
      }
    } else if (drag) {
      canvas.style.cursor = "grabbing";
    }

    composer.render();
  };

  // shaders for the whale are compiled up front so that her arrival does not stutter
  camera.position.copy(pos);
  whale.group.visible = true;
  renderer.compile(ocean.scene, camera);
  whale.group.visible = false;
  renderer.shadowMap.needsUpdate = true;
  frame();

  return {
    enter() {
      entered = true;
      inputEnabled = true;
      sound.start();
      canvas.focus({ preventScroll: true });
    },
    toggleLights,
    pressButton,
    setMuted: (m) => sound.setMuted(m),
    setInputEnabled(enabled) {
      inputEnabled = enabled && entered;
      keys.clear();
      if (!enabled) {
        drag = null;
        hover = null;
        events.onHover(null, 0, 0);
      }
    },
    stand,
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      sound.dispose();
      for (const scene of [roomScene, ocean.scene]) {
        scene.traverse((o) => {
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
          for (const mat of [m.material].flat()) mat?.dispose();
        });
      }
      clock.dispose();
      envTarget.dispose();
      composer.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
