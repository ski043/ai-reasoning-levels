/** Puts the room together and runs it. */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { createAudio } from "./audio";
import { createBoard } from "./board";
import { createCity } from "./city";
import { createControls } from "./controls";
import { createFire } from "./fire";
import { createFireworks, type Shell } from "./fireworks";
import { DOOR_HALF, EYE, HOTSPOTS, hotspotBox, SEATS, VISITS, type HotspotId, type SeatId } from "./places";
import { createLightState, createMaterials } from "./materials";
import { clamp, smooth } from "./noise";
import { createConfetti, createCork, createNotes } from "./party";
import { createSecrets } from "./secrets";
import { createSky } from "./sky";
import { createVisits } from "./visit";
import { createBreath, createSnow } from "./weather";

export type Panel = "booking" | "journal" | "painting" | "sketches" | null;

export type Discovery = "switch" | "balcony" | "button" | "midnight" | "journal" | "booking" | "telescope" | "rest" | "champagne" | "music";

export interface RoomState {
  lamps: boolean;
  seat: SeatId | null;
  telescope: boolean;
  whale: boolean;
  outside: boolean;
}

export interface EngineEvents {
  onProgress(fraction: number): void;
  onReady(): void;
  onError(message: string): void;
  onHover(label: string | null, x: number, y: number): void;
  onToast(text: string): void;
  onPanel(panel: Panel): void;
  onClock(label: string, secondsToMidnight: number): void;
  onState(state: RoomState): void;
  onDiscover(id: Discovery): void;
  /** the browser took the 3D picture away, or gave it back */
  onPicture(lost: boolean): void;
}

/** Seconds before midnight at which a visit to the room begins. */
const ARRIVAL = -110;

const GRADE = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 1 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uVignette; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // gentle contrast and a little more colour after tone mapping
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.1);
      vec2 d = vUv - 0.5;
      c *= 1.0 - dot(d, d) * 0.42 * uVignette;
      c += (fract(sin(dot(vUv * 913.0 + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export function createEngine(container: HTMLElement, events: EngineEvents) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  let pixelRatio = Math.min(window.devicePixelRatio, 1.5);
  let bestRatio = pixelRatio;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.22;
  container.appendChild(renderer.domElement);
  const canvasEl = renderer.domElement;
  canvasEl.tabIndex = 0;
  canvasEl.setAttribute("aria-label", "Room 74, a hotel room you can explore");

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, container.clientWidth / container.clientHeight, 0.05, 1400);
  camera.layers.enable(1); // layer 1 is the room: the river does not mirror it

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.48, 0.62, 1.05);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GRADE);
  composer.addPass(grade);
  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  /* ---------------------------------------------------------------- world */
  const lights = createLightState();
  const audio = createAudio();
  const sky = createSky();
  const city = createCity();
  const snow = createSnow();
  const breath = createBreath();
  const fire = createFire();
  const secrets = createSecrets();
  const board = createBoard();
  const confetti = createConfetti();
  const fireworkFlash = new THREE.Color(0, 0, 0);
  const eyeOfGuest = new THREE.Vector3();

  const fireworks = createFireworks({
    onLaunch: (from) => audio.launch(0, from.distanceTo(camera.position)),
    onBurst: ({ position, colour, strength }, shell) => {
      const distance = position.distanceTo(camera.position);
      const power = clamp((strength * 62) / distance, 0, 1.1);
      fireworkFlash.r += colour.r * power * 0.75;
      fireworkFlash.g += colour.g * power * 0.75;
      fireworkFlash.b += colour.b * power * 0.75;
      // the bang arrives after the light, as it should
      audio.boom(distance / 343, distance, shell === "crackle" || shell === "willow");
    },
  });
  const visits = createVisits(scene, { uTime: lights.uTime, uFlash: { value: fireworkFlash } }, fireworks, audio);

  const roomLayer = new THREE.Group();
  scene.add(sky.mesh, city.group, snow.group, breath.group, fireworks.points, roomLayer);
  roomLayer.add(fire.group, secrets.group, board.mesh, confetti.mesh);

  // real lamps only for the glints on polished things; the light itself is baked
  const lampGlints: { light: THREE.PointLight; base: number }[] = [];
  const glint = (colour: number, intensity: number, x: number, y: number, z: number) => {
    const light = new THREE.PointLight(colour, intensity, 0, 2);
    light.position.set(x, y, z);
    scene.add(light);
    return { light, base: intensity };
  };
  lampGlints.push(
    glint(0xffd9a0, 4.2, 0, 2.6, -0.3),
    glint(0xffbd78, 1.2, 3.92, 1.05, -1.94),
    glint(0xffbd78, 1.2, 3.92, 1.05, 0.94),
    glint(0xffbd78, 1.6, -3.55, 1.62, 1.62),
  );
  const fireGlint = glint(0xff8a3a, 3.0, -3.7, 0.55, -0.35);

  /* -------------------------------------------------------------- loading */
  let model: THREE.Group | null = null;
  const dynamic: Record<string, THREE.Object3D> = {};
  let cork = createCork(undefined);
  let envOn: THREE.WebGLRenderTarget | null = null;
  let envOff: THREE.WebGLRenderTarget | null = null;
  let materials: ReturnType<typeof createMaterials> | null = null;
  const notes = createNotes(new THREE.Vector3(-3.45, 1.66, 2.36));
  roomLayer.add(notes.group);

  const manager = new THREE.LoadingManager();
  const fractions = new Map<string, number>();
  const report = (key: string, value: number) => {
    fractions.set(key, value);
    let sum = 0;
    for (const v of fractions.values()) sum += v;
    events.onProgress(sum / 3);
  };
  const loadTexture = async (url: string) => {
    const t = await new THREE.TextureLoader(manager).loadAsync(url);
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;
    t.channel = 1;
    t.anisotropy = 4;
    report(url, 1);
    return t;
  };

  async function load() {
    const [gltf, lampMap, skyFire] = await Promise.all([
      new GLTFLoader(manager).loadAsync("/room/room.glb", (e) => report("glb", e.total ? (e.loaded / e.total) * 0.95 : 0.5)),
      loadTexture("/room/light_lamps.jpg"),
      loadTexture("/room/light_skyfire.png"),
    ]);
    if (disposed) return;
    report("glb", 1);
    lights.uSkyFire.value = skyFire;
    materials = createMaterials(lights, lampMap);
    model = gltf.scene;
    const built = materials;
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const source = mesh.material as THREE.Material;
      mesh.material = built.get(source.name);
      source.dispose();
      if (source.name === "glass") mesh.renderOrder = 2;
    });
    for (const name of ["doorL", "doorR", "switchLever", "button", "handHour", "handMinute", "record", "cork"]) {
      const o = model.getObjectByName(name);
      if (o) dynamic[name] = o;
    }
    cork = createCork(dynamic.cork);
    roomLayer.add(model);
    roomLayer.traverse((o) => o.layers.set(1));
    visits.prepare();
    captureEnvironment();
    // compile every shader now rather than at the first firework
    renderer.compile(scene, camera);
    ready = true;
    events.onReady();
    void refreshBoard();
  }

  /** Photograph the room for reflections, once with the lamps on and once off. */
  function captureEnvironment() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    const eye = new THREE.CubeCamera(0.05, 800, cube);
    eye.position.set(0.3, 1.7, 0.2);
    for (const child of eye.children) child.layers.enable(1);
    scene.environment = null;
    const shoot = (lamp: number) => {
      lights.uLamp.value = lamp;
      materials!.setLamp(lamp);
      eye.update(renderer, scene);
      return pmrem.fromCubemap(cube.texture);
    };
    envOff = shoot(0);
    envOn = shoot(1);
    scene.environment = envOn.texture;
    cube.dispose();
    pmrem.dispose();
  }

  /* ---------------------------------------------------------------- state */
  let ready = false;
  let entered = false;
  let disposed = false;
  let time = 0;
  let clock = ARRIVAL;
  let lampsOn = true;
  let lamp = 1;
  let doorOpen = 0;
  let doorTarget = 0;
  let buttonPress = 0;
  let buttonReady = 0;
  let midnightAge = -1;
  let nextRocket = 3;
  let partyLevel = 0;
  let panelOpen = false;
  let presence = 0;
  let lookAssist = 0;
  let outsideSeen = false;
  let lastClockLabel = "";
  let lastState = "";
  const found = new Set<Discovery>();
  const year = (() => {
    const now = new Date();
    return now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  })();

  const discover = (id: Discovery) => {
    if (found.has(id)) return;
    found.add(id);
    events.onDiscover(id);
  };

  const controls = createControls(camera, canvasEl, {
    onClick: (x, y) => click(x, y),
    onMove: (x, y) => hover(x, y),
    onKey: (code) => {
      if (!entered) return;
      if (code === "KeyL") toggleLamps();
      else if (code === "KeyB") openPanel("booking");
      else if (code === "KeyF") controls.lockPointer();
      else if (code === "KeyE" || code === "Space") {
        const r = canvasEl.getBoundingClientRect();
        const spot = pick(r.left + r.width / 2, r.top + r.height / 2);
        if (spot) activate(spot);
        else if (controls.seat) controls.standUp();
      } else if (code === "Escape") {
        if (controls.telescope) leaveTelescope();
        else if (controls.seat) controls.standUp();
      }
    },
    onStep: (surface) => audio.step(surface),
    onBumpDoors: () => setDoors(true),
    doorsBlock: () => doorOpen < 0.75,
    onSeatChange: (seat) => {
      if (seat) events.onToast(seat === "bed" ? "Stay a while. Press any arrow or WASD to get up." : "Press any arrow or WASD to stand up.");
    },
  });
  controls.pose({ position: [0.15, 1.95, 3.3], look: [-0.2, 1.55, -3.6] });

  /* --------------------------------------------------------- interactions */
  const boxes = HOTSPOTS.map((spot) => ({ spot, box: hotspotBox(spot) }));
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const hit = new THREE.Vector3();

  function setRay(x: number, y: number) {
    const r = canvasEl.getBoundingClientRect();
    pointer.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
  }

  function pick(x: number, y: number): HotspotId | null {
    setRay(x, y);
    let best: HotspotId | null = null;
    let bestDistance = Infinity;
    for (const { spot, box } of boxes) {
      // open doors are no longer where they were
      if (spot.id === "doors" && doorOpen > 0.5) continue;
      if (!ray.ray.intersectBox(box, hit)) continue;
      const d = hit.distanceTo(ray.ray.origin);
      const reach = spot.id === "horn" || spot.id === "telescope" ? 7 : 5.2;
      if (d < bestDistance && d < reach) {
        bestDistance = d;
        best = spot.id;
      }
    }
    return best;
  }

  let hoverX = 0;
  let hoverY = 0;
  function hover(x: number, y: number) {
    hoverX = x;
    hoverY = y;
    if (!entered || panelOpen || controls.telescope) return;
    const id = pick(x, y);
    const spot = HOTSPOTS.find((s) => s.id === id);
    let label = spot?.label ?? null;
    if (id === "doors") label = doorTarget ? "Close the balcony doors" : "Open the balcony doors";
    if (id === "switch") label = lampsOn ? "Lights off" : "Lights on";
    if (id === "button" && visits.active) label = "Press again: she will answer";
    if (id === "gramophone") label = audio.musicPlaying ? "Stop the gramophone" : "Play the gramophone";
    canvasEl.style.cursor = id ? "pointer" : "";
    events.onHover(label, x, y);
  }

  function click(x: number, y: number) {
    if (!entered || panelOpen) return;
    if (controls.telescope) {
      leaveTelescope();
      return;
    }
    const id = pick(x, y);
    if (id) {
      activate(id);
      return;
    }
    // otherwise walk to the spot on the floor that was clicked
    setRay(x, y);
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    if (ray.ray.intersectPlane(floor, hit) && hit.distanceTo(ray.ray.origin) < 14) {
      if (Math.abs(hit.x) < 4.2 && hit.z < 3.6 && hit.z > -5.8) controls.walk(hit.x, hit.z);
    } else if (controls.seat) controls.standUp();
  }

  function toggleLamps() {
    lampsOn = !lampsOn;
    audio.switchClick();
    discover("switch");
    if (!lampsOn) events.onToast("Something on the walls has started to glow…");
  }

  function setDoors(open: boolean) {
    if (!!doorTarget === open) return;
    // nobody gets a door closed on them
    if (!open && Math.abs(controls.position.x) < DOOR_HALF + 0.25 && controls.position.y > -4.75 && controls.position.y < -3.45) return;
    doorTarget = open ? 1 : 0;
    audio.creak();
  }

  function pressButton() {
    if (!ready || time < buttonReady) return;
    buttonReady = time + 0.9;
    buttonPress = 1;
    audio.button();
    discover("button");
    const result = visits.call(clamp(controls.position.x, -2, 2));
    if (result === "answered") {
      events.onToast("She hears you, and answers.");
      return;
    }
    window.setTimeout(() => !disposed && audio.hornCall(), 350);
    city.uniforms.uWaveC.value.set(0, 0, -15);
    lookAssist = 1;
    events.onToast(
      visits.count === 1
        ? "The horn calls across the roofs. Watch the sky…"
        : visits.count === 2
          ? "You called again. This time she is not alone."
          : "The whole family is coming.",
    );
    window.setTimeout(() => !disposed && setDoors(true), 2600);
  }

  function leaveTelescope() {
    controls.setTelescope(false);
    controls.glideTo({ position: [2.9, EYE, -4.65], look: [-6, 1.2, -30] }, 0.8);
  }

  function openPanel(panel: Panel) {
    if (panel === "booking") discover("booking");
    if (panel === "journal") discover("journal");
    audio.click();
    events.onPanel(panel);
  }

  function activate(id: HotspotId) {
    events.onHover(null, 0, 0);
    switch (id) {
      case "switch":
        toggleLamps();
        break;
      case "button":
        pressButton();
        break;
      case "doors":
        setDoors(!doorTarget);
        break;
      case "bed":
      case "armchair":
      case "balconyChair":
        if (controls.seat === id) controls.standUp();
        else {
          if (id === "balconyChair") setDoors(true);
          controls.sit(id);
          discover("rest");
          audio.click();
        }
        break;
      case "telescope":
        controls.visit({ position: [3.05, 1.52, -5.55], look: [-23, 4.2, -100] });
        controls.setTelescope(true);
        discover("telescope");
        events.onToast("Drag to look around. Click to step back.");
        break;
      case "diary":
        openPanel("journal");
        break;
      case "ledger":
      case "telephone":
      case "board":
        if (id === "telephone") audio.chime([1568, 1568, 1568]);
        openPanel("booking");
        break;
      case "painting":
        openPanel("painting");
        break;
      case "sketches":
        openPanel("sketches");
        break;
      case "gramophone":
        if (audio.musicPlaying) audio.stopMusic();
        else {
          audio.playMusic(() => {});
          discover("music");
          events.onToast("“Auld Lang Syne”, a little scratched.");
        }
        break;
      case "champagne":
        if (cork.pop()) {
          audio.champagne();
          discover("champagne");
          events.onToast("Cheers.");
        } else events.onToast("One bottle at a time. A fresh one is on its way.");
        break;
      case "clock":
        audio.whir();
        clock = -30;
        midnightAge = -1;
        events.onToast("You wind the clock back. Thirty seconds to midnight, again.");
        break;
      case "roomDoor":
        events.onToast("Room 74. Somewhere down the corridor, another party is starting.");
        break;
      case "horn":
        audio.hornCall();
        events.onToast("Ottilie's horn. It is wired to the red button inside.");
        break;
    }
  }

  /* ------------------------------------------------------------- midnight */
  const RIVER = () => new THREE.Vector3((Math.random() - 0.5) * 70, -33, -62 - Math.random() * 18);
  // if she is at the balcony, the fireworks go up over her back
  const overWhale = () => (visits.active && visits.time > 6 && visits.time < 46 ? 20 : 0);
  const volley = (count: number, scale = 1, shell?: Shell, aside = false) => {
    const shells: Shell[] = ["peony", "peony", "chrysanthemum", "willow", "ring", "crackle"];
    for (let i = 0; i < count; i++) {
      const from = RIVER();
      const to = new THREE.Vector3(from.x * 1.05 + (Math.random() - 0.5) * 16, -1 + Math.random() * 19, from.z - Math.random() * 10);
      // while the year hangs in the sky, the rockets keep to either side of it
      if (aside) to.x = (Math.random() < 0.5 ? -1 : 1) * (36 + Math.random() * 14);
      to.y += overWhale();
      fireworks.launch(from, to, shell ?? shells[Math.floor(Math.random() * shells.length)], undefined, scale);
    }
  };
  let showDone = new Set<string>();
  const at = (key: string, when: number, run: () => void) => {
    if (midnightAge >= when && !showDone.has(key)) {
      showDone.add(key);
      run();
    }
  };

  function midnight() {
    midnightAge = 0;
    showDone = new Set();
    nextRocket = 0;
    discover("midnight");
    audio.bells(12, 1.15);
    events.onToast(`Happy New Year! Welcome to ${year}.`);
  }

  function show(dt: number) {
    if (midnightAge < 0) {
      // before midnight: a few impatient rockets far away
      nextRocket -= dt;
      if (nextRocket <= 0 && clock < 0) {
        nextRocket = 7 + Math.random() * 9;
        const x = (Math.random() - 0.5) * 320;
        fireworks.burst(new THREE.Vector3(x, 6 + Math.random() * 24, -190 - Math.random() * 70), "peony", undefined, 0.85);
      }
      return;
    }
    midnightAge += dt;
    at("first", 0.1, () => volley(5));
    at("cheer", 1.4, () => audio.cheer());
    at("cork", 2.1, () => {
      if (cork.pop()) audio.champagne();
    });
    at("confetti", 2.3, () => confetti.burst());
    at("year", 4.2, () => fireworks.write(String(year), new THREE.Vector3(0, 9.5 + overWhale() * 0.8, -48), 34, new THREE.Color(1.0, 0.8, 0.36)));
    at("song", 15, () => {
      if (!audio.musicPlaying) audio.playMusic(() => {});
    });
    at("year2", 34, () => fireworks.write(String(year), new THREE.Vector3(-4, 11 + overWhale(), -55), 36, new THREE.Color(0.5, 0.85, 1.0)));
    at("finale", 50, () => {
      volley(8, 1.1, "willow");
      volley(5, 1.0, "crackle");
    });
    at("finale2", 53, () => volley(9, 1.15));

    nextRocket -= dt;
    if (nextRocket <= 0) {
      const lettering = (midnightAge > 3 && midnightAge < 10.5) || (midnightAge > 33 && midnightAge < 40);
      if (midnightAge < 48) {
        volley(Math.random() < 0.3 ? 3 : 1, 0.85 + Math.random() * 0.35, undefined, lettering);
        nextRocket = 0.45 + Math.random() * 0.7;
      } else {
        volley(1, 0.8);
        nextRocket = midnightAge < 75 ? 1.6 + Math.random() * 2 : 6 + Math.random() * 8;
      }
    }
  }

  /* ----------------------------------------------------------------- loop */
  const stars = new THREE.Color();
  const moonlight = new THREE.Color(0.17, 0.26, 0.5);
  const moonlightDark = new THREE.Color(0.3, 0.46, 0.85);
  const wonder = new THREE.Color(0.14, 0.85, 1.25);
  const violet = new THREE.Color(0.75, 0.35, 1.3);
  const focus = new THREE.Vector3();
  let last = performance.now();
  let slow = 0;
  let fast = 0;
  let frames = 0;
  let frameTime = 0;

  function frame(now: number) {
    if (disposed) return;
    requestAnimationFrame(frame);
    const raw = (now - last) / 1000;
    last = now;
    if (!ready) return;
    const dt = Math.min(raw, 0.05);
    time += dt;
    lights.uTime.value = time;

    // keep it smooth: lower the resolution if this computer struggles, and
    // raise it again when there is time to spare. Stutter while loading, or in
    // a background tab, does not count.
    if (time > 5 && raw < 0.25 && !document.hidden) {
      frames++;
      frameTime += raw;
    }
    if (frameTime > 2) {
      const average = frameTime / frames;
      slow = average > 0.024 ? slow + 1 : 0;
      fast = average < 0.0172 ? fast + 1 : 0;
      const next =
        slow >= 2 ? Math.max(0.65, pixelRatio - 0.2) : fast >= 4 ? Math.min(bestRatio, pixelRatio + 0.2) : pixelRatio;
      if (next !== pixelRatio) {
        // never climb back to a resolution that has already proved too slow
        if (next < pixelRatio) bestRatio = next;
        pixelRatio = next;
        slow = fast = 0;
        resize();
      }
      frames = 0;
      frameTime = 0;
    }

    /* clock */
    if (entered) {
      const before = clock;
      clock += dt;
      if (before < 0 && clock >= 0) midnight();
      show(dt);
    }
    const whole = Math.floor(clock);
    const dayS = (((86400 + whole) % 86400) + 86400) % 86400;
    const label = [Math.floor(dayS / 3600), Math.floor(dayS / 60) % 60, dayS % 60].map((v) => String(v).padStart(2, "0")).join(":");
    if (label !== lastClockLabel) {
      lastClockLabel = label;
      events.onClock(label, -clock);
    }

    controls.update(dt);
    eyeOfGuest.copy(camera.position);
    const x = controls.position.x;
    const z = controls.position.y;
    const outside = z < -3.85;
    if (outside && !outsideSeen) {
      outsideSeen = true;
      discover("balcony");
      events.onToast("Cold air, and the whole town below.");
    }

    /* the whale */
    presence = visits.update(dt, time, eyeOfGuest);
    if (visits.active) {
      const t = visits.time;
      city.uniforms.uWaveR.value = t > 0.8 && t < 9 ? (t - 0.8) * 46 : 0;
      // turn the guest's eyes to her, unless they are busy looking elsewhere
      if (lookAssist > 0 && !controls.seat && !controls.telescope && !panelOpen) {
        if (t > 5 && lookAssist === 1) {
          lookAssist = 2;
          if (visits.focus(focus)) turnTowards(focus, 2.6);
        } else if (t > 15 && lookAssist === 2) {
          lookAssist = 0;
          turnTowards(visits.hoverEye(focus), 2.4);
          events.onToast("Look. She has come to see you.");
        }
      }
    } else city.uniforms.uWaveR.value = 0;

    /* lamps */
    const want = lampsOn ? 1 : 0;
    lamp += (want - lamp) * Math.min(1, dt * (lampsOn ? 7 : 11));
    let level = lamp;
    if (lampsOn && lamp < 0.92) level *= 0.82 + 0.18 * Math.sin(time * 70);
    if (midnightAge >= 0 && midnightAge < 1.4) level *= 1 - 0.65 * Math.max(0, Math.sin(midnightAge * 13)) * (1 - midnightAge / 1.4);
    const mood = 1 - presence * 0.62; // the lamps bow their heads while she is here
    const lit = level * mood;
    lights.uLamp.value = lit;
    materials!.setLamp(lit);
    for (const g of lampGlints) g.light.intensity = g.base * lit;
    scene.environment = (lit > 0.45 ? envOn : envOff)!.texture;
    scene.environmentIntensity = lit > 0.45 ? 0.35 + 0.65 * lit : 1;

    /* fire */
    const flicker = fire.update(time);
    lights.uFireTint.value.setRGB(1.55 * flicker, 0.62 * flicker, 0.2 * flicker);
    fireGlint.light.intensity = fireGlint.base * flicker;

    /* light from outside: moon, fireworks, whale */
    fireworkFlash.multiplyScalar(Math.exp(-dt * 3.4));
    const flashPeak = Math.max(fireworkFlash.r, fireworkFlash.g, fireworkFlash.b);
    if (flashPeak > 1.6) fireworkFlash.multiplyScalar(1.6 / flashPeak);
    stars.copy(moonlight).lerp(moonlightDark, 1 - lamp);
    if (presence > 0) {
      const hue = 0.5 + 0.5 * Math.sin(time * 0.9);
      stars.lerp(wonder, presence * 0.75).lerp(violet, presence * hue * 0.28);
    }
    lights.uSkyTint.value.copy(stars).add(fireworkFlash);
    sky.uniforms.uTime.value = time;
    sky.uniforms.uFlash.value.copy(fireworkFlash);
    sky.uniforms.uWonder.value = presence;
    city.uniforms.uFlash.value.copy(fireworkFlash).multiplyScalar(0.55);
    partyLevel += ((midnightAge >= 0 && midnightAge < 90 ? 1 : 0) - partyLevel) * Math.min(1, dt * 0.5);
    city.uniforms.uParty.value = partyLevel;
    city.update(time, clock);
    snow.update(time, fireworkFlash);
    fireworks.update(time);
    confetti.update(dt);
    cork.update(dt);
    notes.update(dt, audio.musicPlaying);
    board.update(dt);
    secrets.update(time, clamp(1 - lamp * 1.15));
    breath.update(dt, camera, outside);

    /* moving things */
    doorOpen += clamp(doorTarget - doorOpen, -dt * 0.9, dt * 0.9);
    const swing = smooth(0, 1, doorOpen) * 1.72;
    if (dynamic.doorL) dynamic.doorL.rotation.y = swing;
    if (dynamic.doorR) dynamic.doorR.rotation.y = -swing;
    buttonPress = Math.max(0, buttonPress - dt * 2.6);
    if (dynamic.button) {
      dynamic.button.userData.rest ??= dynamic.button.position.y;
      dynamic.button.position.y = dynamic.button.userData.rest - Math.sin(Math.min(1, buttonPress) * Math.PI) * 0.034;
    }
    if (dynamic.switchLever) dynamic.switchLever.rotation.x += ((lampsOn ? -0.5 : 0.5) - dynamic.switchLever.rotation.x) * Math.min(1, dt * 22);
    const minutes = (((clock / 60) % 720) + 720) % 720;
    if (dynamic.handMinute) dynamic.handMinute.rotation.x = -((minutes % 60) / 60) * Math.PI * 2;
    if (dynamic.handHour) dynamic.handHour.rotation.x = -(minutes / 720) * Math.PI * 2;
    if (dynamic.record && audio.musicPlaying) dynamic.record.rotation.y -= dt * 8.2;

    /* sound follows the guest */
    const open = outside ? 1 : doorOpen * clamp(1 - (z + 3.6) / 5.5, 0.25, 0.8);
    const fireNear = clamp(1 - Math.hypot(x + 3.9, z + 0.35) / 5);
    const clockNear = clamp(1 - Math.hypot(x + 3.7, z + 0.35) / 3.2);
    audio.setEnvironment(open, fireNear, clockNear);

    const state: RoomState = { lamps: lampsOn, seat: controls.seat, telescope: controls.telescope, whale: visits.active, outside };
    const key = JSON.stringify(state);
    if (key !== lastState) {
      lastState = key;
      events.onState(state);
    }
    grade.uniforms.uTime.value = time % 10;
    bloom.strength = 0.46 + presence * 0.16;
    composer.render();
  }

  function turnTowards(point: THREE.Vector3, seconds: number) {
    const p = controls.position;
    controls.glideTo({ position: [p.x, EYE, p.y], look: [point.x, point.y, point.z] }, seconds);
  }

  async function refreshBoard() {
    try {
      const from = new Date().toISOString().slice(0, 10);
      const to = new Date(Date.parse(from) + 7 * 86400000).toISOString().slice(0, 10);
      const [availability, room] = await Promise.all([
        fetch(`/api/availability?from=${from}&to=${to}`, { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/room", { cache: "no-store" }).then((r) => r.json()),
      ]);
      if (!disposed) board.show(availability.nights, room.pricePerNight);
    } catch {
      // the board keeps its last reading
    }
  }
  const boardTimer = window.setInterval(refreshBoard, 15000);

  // a busy graphics card can take the picture away; take it back when offered
  const onLost = () => events.onPicture(true);
  const onRestored = () => {
    if (materials) {
      envOn?.dispose();
      envOff?.dispose();
      captureEnvironment();
    }
    events.onPicture(false);
  };
  canvasEl.addEventListener("webglcontextlost", onLost);
  canvasEl.addEventListener("webglcontextrestored", onRestored);

  load().catch((error) => {
    console.error(error);
    events.onError("The room could not be prepared. Please reload the page.");
  });
  requestAnimationFrame(frame);

  return {
    /** The guest steps in (a click, so that sound may start). */
    enter() {
      if (entered) return;
      entered = true;
      audio.start();
      clock = ARRIVAL;
      controls.glideTo({ position: [0.15, EYE, 2.55], look: [-0.15, 1.45, -3.6] }, 3.4);
      canvasEl.focus();
    },
    setMuted: (muted: boolean) => audio.setMuted(muted),
    setPanelOpen(open: boolean) {
      panelOpen = open;
      controls.setEnabled(!open);
      if (!open) canvasEl.focus();
      events.onHover(null, hoverX, hoverY);
    },
    openBooking: () => openPanel("booking"),
    pressButton,
    toggleLamps,
    standUp: () => controls.standUp(),
    leaveTelescope,
    lockPointer: () => controls.lockPointer(),
    refreshBoard,
    celebrate: () => audio.chime(),
    /** "Take me there" from the list of things to do. */
    visit(where: keyof typeof VISITS) {
      if (controls.telescope) controls.setTelescope(false);
      // open the doors first if the way leads through them
      if (where === "balcony" || controls.position.y < -3.72) setDoors(true);
      controls.visit(VISITS[where]);
      // the balcony lies beyond the doors, so glide there rather than walk
    },
    rest: () => {
      controls.sit("bed");
      discover("rest");
    },
    /** For testing: jump the clock and read where the guest is. */
    debug: {
      setClock: (seconds: number) => {
        clock = seconds;
        midnightAge = -1;
      },
      activate,
      pose: (position: [number, number, number], look: [number, number, number]) => controls.pose({ position, look }),
      setDoors,
      info: () => ({
        clock,
        position: [controls.position.x, controls.position.y],
        yaw: controls.yaw,
        doorOpen,
        lamps: lampsOn,
        whale: visits.active ? visits.time : -1,
        calls: visits.count,
        seat: controls.seat,
        pixelRatio,
        calls_per_frame: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      }),
      renderer,
      SEATS,
    },
    dispose() {
      disposed = true;
      canvasEl.removeEventListener("webglcontextlost", onLost);
      canvasEl.removeEventListener("webglcontextrestored", onRestored);
      window.clearInterval(boardTimer);
      observer.disconnect();
      controls.dispose();
      audio.dispose();
      composer.dispose();
      target.dispose();
      envOn?.dispose();
      envOff?.dispose();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
      canvasEl.remove();
    },
  };
}

export type Engine = ReturnType<typeof createEngine>;
