/*
 * Puts the room together and runs it: loads the baked geometry and light, adds
 * the ocean, the glass, the neighbour and the sound, and turns the guest's
 * clicks into things happening.
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createAudio } from "./audio";
import { createControls, poseLookingAt } from "./controls";
import { createEffects } from "./effects";
import { createGlass } from "./glass";
import { pick, type Hit, type HotspotId } from "./hotspots";
import { createLeviathan } from "./leviathan";
import { createLightUniforms, createMaterials } from "./materials";
import { createOcean } from "./ocean";
import { createSurprise } from "./surprise";
import { GLASS_Z, OCEAN_FOG_COLOR, OCEAN_FOG_DENSITY } from "./types";

export type Panel = "ledger" | "guestbook" | "chart" | "drawing";
export type Seat = "bed" | "chair" | "window" | "desk";

export interface RoomState {
  lamps: boolean;
  muted: boolean;
  music: boolean;
  ringing: boolean;
  visits: number;
}

export interface RoomEvents {
  onProgress(fraction: number): void;
  onHover(label: string | null, x: number, y: number): void;
  onCaption(text: string, seconds: number): void;
  onOpen(panel: Panel): void;
  onState(state: RoomState): void;
}

export interface RoomEngine {
  /** The guest has stepped inside (call from a user gesture: it starts the sound). */
  enter(): void;
  /** While a panel is open the room ignores the keyboard and pointer. */
  setBusy(busy: boolean): void;
  toggleLamps(): void;
  ring(): void;
  setMuted(muted: boolean): void;
  goTo(seat: Seat): void;
  /** Sounds for the interface around the room. */
  sound(kind: "tick" | "page" | "success" | "error"): void;
  dispose(): void;
}

const SEATS: Record<Seat, ReturnType<typeof poseLookingAt>> = {
  bed: poseLookingAt([-1.55, 1.18, 3.25], [-0.25, 1.6, -4]),
  chair: poseLookingAt([-2.28, 1.2, -1.66], [0.3, 1.55, -4.6]),
  window: poseLookingAt([-0.05, 1.68, -2.75], [0, 1.72, -8]),
  desk: poseLookingAt([2.05, 1.52, 0.1], [3.1, 0.8, 0.08]),
};

const LAMP_GAIN = 3.1;
const WINDOW_GAIN = 1.5;

const BEAD_LAMP = new THREE.Color("#ffc98a");
const BEAD_DARK = new THREE.Color("#3fe0d0");
const BEAD_GLASS = new THREE.Color("#f4e6c8");
const BEAD_GLASS_DARK = new THREE.Color("#123a3c");

const gradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uDark: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uDark;
    varying vec2 vUv;
    void main() {
      vec2 p = vUv - 0.5;
      float edge = dot(p, p);
      vec2 shift = p * edge * 0.006;
      vec3 col = vec3(
        texture2D(tDiffuse, vUv - shift).r,
        texture2D(tDiffuse, vUv).g,
        texture2D(tDiffuse, vUv + shift).b);
      col *= 1.0 - smoothstep(0.12, 0.62, edge) * (0.42 + uDark * 0.2);
      col = mix(col, col * vec3(0.92, 1.01, 1.08), uDark * 0.5);
      float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 91.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += grain * (0.016 + uDark * 0.012);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export async function createRoom(host: HTMLElement, events: RoomEvents): Promise<RoomEngine> {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pixelRatio);
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "The hotel room in 3D. Drag to look, W A S D to walk, click things to use them.");
  canvas.style.cssText = "display:block;width:100%;height:100%;outline:none;touch-action:none;cursor:grab";

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(OCEAN_FOG_COLOR);
  scene.fog = new THREE.FogExp2(OCEAN_FOG_COLOR, OCEAN_FOG_DENSITY);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 220);

  /* ------------------------------------------------------------ loading */
  const loaded = { glb: 0, lamps: 0, window: 0 };
  const progress = () => events.onProgress((loaded.glb * 6 + loaded.lamps + loaded.window) / 8);
  const textures = new THREE.TextureLoader();
  const lightmap = async (name: "lamps" | "window") => {
    const texture = await textures.loadAsync(`/room/${name}.webp`);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = false;
    texture.channel = 1;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    loaded[name] = 1;
    progress();
    return texture;
  };
  const [gltf, lampMap, windowMap, scales] = await Promise.all([
    new GLTFLoader().loadAsync("/room/room.glb", (event) => {
      if (event.total) {
        loaded.glb = Math.min(event.loaded / event.total, 1);
        progress();
      }
    }),
    lightmap("lamps"),
    lightmap("window"),
    fetch("/room/lightmaps.json").then((r) => r.json() as Promise<{ lamps: number; window: number }>),
  ]);

  /* -------------------------------------------------------------- parts */
  const uniforms = createLightUniforms();
  uniforms.uWindowMap.value = windowMap;
  const materials = createMaterials(uniforms);
  const room = gltf.scene;
  room.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const name = (object.material as THREE.Material).name;
    (object.material as THREE.Material).dispose();
    const material = materials.byName.get(name);
    if (material) {
      material.lightMap = lampMap;
      object.material = material;
    }
    object.matrixAutoUpdate = true;
  });
  scene.add(room);
  const part = (name: string) => room.getObjectByName(name) ?? new THREE.Group();
  const cap = part("cap");
  const lever = part("lever");
  const needle = part("needle");
  const record = part("record");
  const teacup = part("teacup");
  const chandelier = [part("chandelier"), part("chandelier_glass")];
  const rest = { cap: cap.position.clone(), teacup: teacup.position.clone() };

  const ocean = createOcean({ quality: (navigator.hardwareConcurrency ?? 8) >= 6 ? "high" : "low" });
  const leviathan = createLeviathan();
  const effects = createEffects();
  const glass = createGlass(() => [ocean.group, leviathan.group, effects.group]);
  scene.add(ocean.group, leviathan.group, effects.group, glass.mesh);
  effects.setPixelRatio(pixelRatio);
  const audio = createAudio();

  /* ------------------------------------------------------------- post */
  const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.5, 0.45, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(gradeShader);
  composer.addPass(grade);

  host.appendChild(canvas);
  function resize() {
    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);
    glass.resize(width * pixelRatio, height * pixelRatio);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  /* ------------------------------------------------------------ state */
  const controls = createControls(camera, canvas, reducedMotion);
  controls.enabled = false;
  let lampsOn = true;
  let lampLevel = 1;
  let darkness = 0;
  let music = false;
  let entered = false;
  let busy = false;
  let press = 0;
  let hover: Hit | null = null;
  let elapsed = 0;
  let toldAboutDark = false;
  let doorVisits = 0;
  let tapCount = 0;

  const surprise = createSurprise({
    audio,
    ocean,
    leviathan,
    caption: (text, seconds) => events.onCaption(text, seconds),
    lookAtWindow: () => {
      if (busy) return;
      // Someone lying down or sitting only turns their head.
      const seated = controls.isSeated();
      const from: [number, number, number] = seated ? [camera.position.x, camera.position.y, camera.position.z] : [0.05, 1.62, 0.35];
      controls.glide(poseLookingAt(from, [0, 1.82, -7.3]), 4.5, seated);
    },
    gift: () => effects.gift(),
  });

  const publish = () =>
    events.onState({
      lamps: lampsOn,
      muted: audio.isMuted(),
      music,
      ringing: surprise.isRunning(),
      visits: surprise.visits(),
    });

  function toggleLamps() {
    lampsOn = !lampsOn;
    audio.switchClick(lampsOn);
    if (!lampsOn && !toldAboutDark && !surprise.isRunning()) {
      toldAboutDark = true;
      events.onCaption("Give your eyes a moment.", 3.5);
    }
    publish();
  }

  function ring() {
    press = 0.45;
    audio.buttonPress();
    if (surprise.start()) {
      events.onHover(null, 0, 0);
      publish();
    }
    else events.onCaption("She is already on her way.", 2.5);
  }

  function goTo(seat: Seat) {
    controls.glide(SEATS[seat], 2.4, seat === "bed" || seat === "chair" || seat === "desk");
    if (seat === "bed") events.onCaption("Lie still. Press W to get up.", 3.5);
    if (seat === "chair") events.onCaption("The best seat on the sea floor. Press W to stand.", 3.5);
  }

  const DOOR_LINES = [
    "The corridor is dry. Stay a while.",
    "Somewhere down the hall, another guest is laughing.",
    "Through the porthole: a long glass tunnel, and no one in it.",
    "The night porter has eight arms and is busy with all of them.",
  ];

  const LABELS: Record<HotspotId, () => string> = {
    switch: () => (lampsOn ? "Turn the lamps off" : "Turn the lamps on"),
    button: () => (surprise.isRunning() ? "She is on her way" : "Ring for the neighbour"),
    ledger: () => "Reservation ledger",
    guestbook: () => "Read the guestbook",
    gramophone: () => (music ? "Stop the gramophone" : "Wind the gramophone"),
    armchair: () => "Sit by the window",
    bed: () => "Lie down",
    door: () => "The door",
    chart: () => "Survey chart",
    drawing: () => "A child's drawing",
    gauge: () => "Depth gauge",
    window: () => "Knock on the glass",
  };

  function use(hit: Hit) {
    switch (hit.id) {
      case "switch":
        toggleLamps();
        break;
      case "button":
        ring();
        break;
      case "ledger":
        audio.pageTurn();
        events.onOpen("ledger");
        break;
      case "guestbook":
        audio.pageTurn();
        events.onOpen("guestbook");
        break;
      case "chart":
        audio.pageTurn();
        events.onOpen("chart");
        break;
      case "drawing":
        audio.pageTurn();
        events.onOpen("drawing");
        break;
      case "gramophone":
        music = audio.toggleMusic();
        publish();
        break;
      case "armchair":
        goTo("chair");
        break;
      case "bed":
        goTo("bed");
        break;
      case "door":
        audio.doorKnock();
        events.onCaption(DOOR_LINES[doorVisits++ % DOOR_LINES.length], 3.2);
        break;
      case "gauge":
        audio.uiTick();
        events.onCaption("3,812 metres. It trembles when she is near.", 3.2);
        break;
      case "window": {
        const at = hit.point.clone().setZ(GLASS_Z);
        audio.glassTap();
        glass.tap(at);
        ocean.tap(at);
        if (++tapCount === 3) events.onCaption("Gently. Some of them are easily startled.", 3);
        break;
      }
    }
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function at(x: number, y: number): Hit | null {
    const bounds = canvas.getBoundingClientRect();
    pointer.set(((x - bounds.left) / bounds.width) * 2 - 1, -((y - bounds.top) / bounds.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    return pick(raycaster.ray);
  }
  /** Where the mouse rests, so the prompt can follow when the view moves under it. */
  let resting: [number, number] | null = null;
  const setHover = (hit: Hit | null, x: number, y: number) => {
    hover = hit;
    canvas.style.cursor = hit ? "pointer" : "grab";
    // No prompts over her face.
    const quiet = !hit || (hit.id === "window" && surprise.isRunning());
    events.onHover(quiet ? null : LABELS[hit.id](), x, y);
  };
  controls.onClick = (x, y) => {
    if (busy || !entered) return;
    const hit = at(x, y);
    if (hit) use(hit);
    resting = [x, y];
    setHover(at(x, y), x, y);
  };
  controls.onHover = (x, y) => {
    if (busy || !entered) return;
    resting = [x, y];
    setHover(at(x, y), x, y);
  };
  controls.onLeave = () => {
    resting = null;
    if (hover) setHover(null, 0, 0);
  };

  const useKey = (event: KeyboardEvent) => {
    if (busy || !entered || event.code !== "KeyE" || event.repeat) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // Typing in a form must never work the room behind it.
    if ((event.target as Element | null)?.closest?.('input, textarea, select, [data-ui="true"]')) return;
    // E uses whatever is in the middle of the view.
    raycaster.setFromCamera(pointer.set(0, 0), camera);
    const hit = pick(raycaster.ray);
    if (hit) use(hit);
  };
  window.addEventListener("keydown", useKey);

  /* ------------------------------------------------------- reflections */
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envLit: THREE.WebGLRenderTarget | null = null;
  let envDark: THREE.WebGLRenderTarget | null = null;

  function applyLight(lamps: number, windowLevel: number, tint: THREE.Color, dark: number) {
    // Dimming filaments turn orange before they go out.
    const warmth = 1 - Math.min(lamps * 1.6, 1);
    uniforms.uLampColor.value
      .setRGB(1, 1 - warmth * 0.45, 1 - warmth * 0.75)
      .multiplyScalar(scales.lamps * lamps * LAMP_GAIN);
    uniforms.uWindowColor.value.copy(tint).multiplyScalar(scales.window * windowLevel * WINDOW_GAIN * (0.3 + dark * 1.75));
    for (const { material, intensity } of materials.glowing) {
      if (material.name === "red") continue;
      material.emissiveIntensity = intensity * lamps;
      if (material.name === "glow_bead") {
        // With the lamps out the drops of glass keep a faint living light of their own.
        const living = dark * (1 - Math.min(lamps * 3, 1));
        material.emissive.copy(BEAD_LAMP).lerp(BEAD_DARK, living);
        material.emissiveIntensity = Math.max(intensity * lamps, 0.55 * living);
        material.color.copy(BEAD_GLASS).lerp(BEAD_GLASS_DARK, living);
      }
    }
  }

  function applyReflections(lamps: number) {
    const lit = lamps >= 0.5;
    const env = (lit ? envLit : envDark)?.texture ?? null;
    const weight = lit ? (lamps - 0.5) * 2 : (0.5 - lamps) * 2;
    for (const { material, intensity } of materials.reflective) {
      material.envMap = env;
      material.envMapIntensity = intensity * weight;
    }
  }

  function captureReflections() {
    const hidden = [ocean.group, leviathan.group, effects.group, glass.mesh];
    for (const object of hidden) object.visible = false;
    const where = { position: new THREE.Vector3(0.2, 1.9, -0.2), size: 256 };
    for (let bounce = 0; bounce < 2; bounce++) {
      applyLight(1, 1, new THREE.Color(1, 1, 1), 0);
      // Lamps are much brighter than they look: brass needs that to glint.
      for (const { material } of materials.glowing) material.emissiveIntensity *= 7;
      const lit = pmrem.fromScene(scene, 0, 0.05, 30, where);
      envLit?.dispose();
      envLit = lit;
      applyLight(0, 1, new THREE.Color(1, 1, 1), 1);
      const dim = pmrem.fromScene(scene, 0, 0.05, 30, where);
      envDark?.dispose();
      envDark = dim;
      applyReflections(1);
    }
    for (const object of hidden) object.visible = true;
  }
  captureReflections();

  /* -------------------------------------------------------------- loop */
  let last = performance.now();
  let frames = 0;
  let spent = 0;
  let wasRinging = false;
  let disposed = false;
  const eyeLight = new THREE.Color(0.75, 0.42, 0.1);
  const oceanTint = new THREE.Color();

  function frame(now: number) {
    const raw = (now - last) / 1000;
    last = now;
    const dt = Math.min(Math.max(raw, 0), 0.05);
    elapsed += dt;

    surprise.update(dt);
    const mood = surprise.mood;
    if (wasRinging !== surprise.isRunning()) {
      wasRinging = surprise.isRunning();
      publish();
    }

    // Filament lamps: quick to die, a touch slower to glow.
    lampLevel += ((lampsOn ? 1 : 0) - lampLevel) * (1 - Math.exp(-dt * (lampsOn ? 6 : 11)));
    const lamps = lampLevel * mood.lamps;
    const wantDark = Math.max(1 - lamps, mood.dark);
    // Eyes take a while to adjust to the dark, and no time to the light.
    darkness += (wantDark - darkness) * (1 - Math.exp(-dt * (wantDark > darkness ? 0.55 : 3.5)));

    renderer.toneMappingExposure = 1.12 + darkness * 0.4;
    applyLight(lamps, mood.windowLevel, mood.windowTint, darkness);
    applyReflections(lamps);
    uniforms.uTime.value = elapsed;
    uniforms.uCaustics.value = 0.04 + darkness * 0.6;
    glass.setReflection(Math.pow(lamps, 1.6) * 0.95 + 0.015);
    bloom.strength = 0.36 + darkness * 0.42;

    ocean.setDarkness(darkness);
    ocean.update(dt, elapsed);
    leviathan.update(dt, elapsed, camera.position);
    glass.update(dt, elapsed);
    oceanTint.setRGB(0.1, 0.4, 0.75).lerp(eyeLight, mood.gaze).multiplyScalar(mood.windowLevel);
    effects.update(dt, elapsed, { glow: darkness * (1 - mood.dark * 0.55), lamps, dark: darkness, tint: oceanTint });

    // Loose things.
    press = Math.max(0, press - dt);
    cap.position.y = rest.cap.y - (press > 0 ? Math.sin((1 - press / 0.45) * Math.PI) * 0.035 : 0);
    const red = materials.byName.get("red")!;
    red.emissiveIntensity = surprise.isRunning()
      ? 0.6 + Math.sin(elapsed * 9) * 0.4
      : 0.12 + darkness * 0.35 + Math.max(0, Math.sin(elapsed * 1.7)) ** 6 * 0.5;
    lever.rotation.z += ((lampsOn ? -0.5 : 0.5) - lever.rotation.z) * (1 - Math.exp(-dt * 25));
    if (music) record.rotation.y -= dt * 3.4;
    const rattle = mood.rattle;
    for (const piece of chandelier) {
      piece.rotation.z = Math.sin(elapsed * 0.63) * 0.006 + Math.sin(elapsed * 2.6) * 0.045 * rattle;
      piece.rotation.x = Math.cos(elapsed * 0.47) * 0.004 + Math.sin(elapsed * 2.1 + 1) * 0.028 * rattle;
    }
    teacup.position.set(
      rest.teacup.x + Math.sin(elapsed * 71) * 0.0016 * rattle,
      rest.teacup.y + Math.max(0, Math.sin(elapsed * 53)) * 0.002 * rattle,
      rest.teacup.z + Math.cos(elapsed * 63) * 0.0016 * rattle,
    );
    // 3.812 km on the dial, unsteady when something heavy is close.
    needle.rotation.x = 1.24 + Math.sin(elapsed * 1.9) * 0.008 + Math.sin(elapsed * 13) * Math.sin(elapsed * 3.1) * 0.3 * rattle;

    controls.shake(mood.shake);
    controls.update(dt);
    if (resting && !busy) {
      // The camera glides on its own, so what is under a still mouse can change.
      const under = at(...resting);
      if (under?.id !== hover?.id) setHover(under, ...resting);
    }
    audio.setDarkness(darkness);
    audio.update(dt);

    grade.uniforms.uTime.value = elapsed;
    grade.uniforms.uDark.value = darkness;
    composer.render(dt);

    // If the machine is struggling, trade a little sharpness for smoothness.
    // Judged only once the guest is inside, so that loading hiccups do not count.
    if (entered && raw < 0.25) {
      frames++;
      spent += raw;
      if (frames === 90) {
        if (spent / frames > 0.0215 && pixelRatio > 0.75) {
          pixelRatio = Math.max(0.75, pixelRatio - 0.25);
          effects.setPixelRatio(pixelRatio);
          resize();
        }
        frames = 0;
        spent = 0;
      }
    }
  }

  // Compile and upload everything now, so nothing stutters the first time it appears.
  leviathan.setHead(true, new THREE.Vector3());
  leviathan.setBody(true, 0.5, -10, 1.3);
  controls.update(0.001);
  renderer.compile(scene, camera);
  composer.render(0.016);
  surprise.reset();

  renderer.setAnimationLoop(frame);
  publish();

  return {
    enter() {
      if (entered) return;
      entered = true;
      audio.unlock();
      controls.enabled = !busy;
      canvas.focus({ preventScroll: true });
    },
    setBusy(value) {
      busy = value;
      controls.enabled = entered && !busy;
      if (busy) setHover(null, 0, 0);
    },
    toggleLamps,
    ring,
    setMuted(muted) {
      audio.unlock();
      audio.setMuted(muted);
      publish();
    },
    goTo,
    sound(kind) {
      if (kind === "tick") audio.uiTick();
      else if (kind === "page") audio.pageTurn();
      else if (kind === "success") audio.confirmChime();
      else audio.errorTone();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      window.removeEventListener("keydown", useKey);
      controls.dispose();
      audio.dispose();
      ocean.dispose();
      leviathan.dispose();
      effects.dispose();
      glass.dispose();
      materials.dispose();
      room.traverse((object) => {
        if (object instanceof THREE.Mesh) object.geometry.dispose();
      });
      lampMap.dispose();
      windowMap.dispose();
      envLit?.dispose();
      envDark?.dispose();
      pmrem.dispose();
      composer.dispose();
      target.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
