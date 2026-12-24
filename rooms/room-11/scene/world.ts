// Puts the room, the ocean and the Porter in one scene and runs it.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { createAudio } from "./audio";
import { createControls, poseLookingAt, type Pose } from "./controls";
import { sea } from "./glsl";
import { createOcean } from "./ocean";
import { createPorter, type Cue } from "./porter";
import { createRoom, HOTSPOT_LABELS, light, type Hotspot } from "./room";

export type Viewpoint = "window" | "desk" | "lamps" | "bell" | "bed" | "gramophone" | "door";

export interface WorldState {
  phase: "loading" | "outside" | "arriving" | "inside";
  lampsOn: boolean;
  porterHere: boolean;
  lying: boolean;
  musicOn: boolean;
  muted: boolean;
}

export interface WorldEvents {
  progress(fraction: number): void;
  state(state: WorldState): void;
  hover(label: string | null, x: number, y: number): void;
  say(message: string, seconds?: number): void;
  open(panel: "register" | "card"): void;
}

const WINDOW_CENTER = new THREE.Vector3(0, 1.85, -4.38);
const SPAWN: Pose = { position: new THREE.Vector3(0.3, 1.62, 2.95), yaw: 0.045, pitch: 0.015 };
const PILLOW = poseLookingAt(new THREE.Vector3(-2.02, 1.12, 1.2), new THREE.Vector3(-0.55, 1.95, -4));
const PEARL_KEY = "nightPorter.pearls";

const at = (x: number, z: number, tx: number, ty: number, tz: number): Pose => poseLookingAt(new THREE.Vector3(x, 1.62, z), new THREE.Vector3(tx, ty, tz));

const VIEWPOINTS: Record<Exclude<Viewpoint, "bed">, Pose> = {
  window: at(0.1, -1.0, 0, 1.8, -4.4),
  desk: at(1.95, -0.2, 3.1, 0.85, -0.22),
  lamps: at(-1.6, -2.1, -2.3, 1.45, -4),
  bell: at(1.35, -2.0, 2.25, 1.0, -3.15),
  gramophone: at(-1.55, -1.05, -3.2, 0.95, -1.3),
  door: SPAWN,
};

const gradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uAberration: { value: 0 },
    uDark: { value: 0 },
    uAspect: { value: 1 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uFade, uAberration, uDark, uAspect;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c * vec2(min(uAspect, 1.6), 1.0), c * vec2(min(uAspect, 1.6), 1.0));
      vec2 shift = c * r2 * (0.004 + uAberration * 0.03);
      vec3 col = vec3(texture2D(tDiffuse, vUv - shift).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + shift).b);
      // cool the shadows, warm the highlights
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col += mix(vec3(-0.004, 0.006, 0.014), vec3(0.012, 0.003, -0.012), smoothstep(0.1, 0.8, lum));
      col *= 1.0 - smoothstep(0.18, 0.85, r2) * (0.42 + uDark * 0.2);
      col += (hash(vUv * 1000.0 + fract(uTime * 7.0)) - 0.5) * (0.018 + uDark * 0.014);
      col = mix(col, vec3(0.002, 0.012, 0.02), uFade);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export function createWorld(canvasEl: HTMLCanvasElement, events: WorldEvents) {
  const renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: false, powerPreference: "high-performance", stencil: false });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setClearColor("#01060c");
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 300);

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.5, 1.05);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(gradeShader);
  composer.addPass(grade);

  const audio = createAudio();
  const controls = createControls(camera);

  const state: WorldState = { phase: "loading", lampsOn: true, porterHere: false, lying: false, musicOn: false, muted: false };
  const publish = () => events.state({ ...state });

  let room: Awaited<ReturnType<typeof createRoom>> | null = null;
  let ocean: ReturnType<typeof createOcean> | null = null;
  let porter: ReturnType<typeof createPorter> | null = null;
  let envLit: THREE.Texture | null = null;
  let envDark: THREE.Texture | null = null;
  let disposed = false;

  let time = 0;
  let last = performance.now();
  let lampSmooth = 1; // the switch, smoothed
  let eyes = 0; // how far the guest's eyes have adjusted to the dark
  let switchedAt = -10;
  let shake = 0;
  let pulse = 0;
  let pearls = 0;
  let arrive: { t: number; curve: THREE.CatmullRomCurve3; look: THREE.CatmullRomCurve3 } | null = null;
  let beforeBed: Pose | null = null;
  let timeScale = 1;
  let pixelRatio = 1;
  let maxPixelRatio = 1;
  let frameCount = 0;
  let frameSpan = 0;
  let fps = 0;

  try {
    pearls = Math.min(7, Number(localStorage.getItem(PEARL_KEY)) || 0);
  } catch {
    // private window: the pearls just aren't remembered
  }

  function resize() {
    const w = canvasEl.clientWidth || 1;
    const h = canvasEl.clientHeight || 1;
    maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(3_400_000 / (w * h)));
    pixelRatio = Math.min(pixelRatio, maxPixelRatio) || maxPixelRatio;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    // keep the room wide enough in a narrow frame
    camera.fov = camera.aspect >= 1.5 ? 62 : Math.min(88, (2 * Math.atan(Math.tan((31 * Math.PI) / 180) * (1.5 / camera.aspect)) * 180) / Math.PI);
    camera.updateProjectionMatrix();
    grade.uniforms.uAspect.value = camera.aspect;
    sea.uPixel.value = (pixelRatio * h) / 900;
  }
  pixelRatio = 10;
  const observer = new ResizeObserver(resize);
  observer.observe(canvasEl);

  function setLighting(lamp: number, tint: THREE.Color) {
    light.uLampColor.value.setRGB(1, 0.82 + 0.18 * Math.min(1, lamp), 0.66 + 0.34 * Math.min(1, lamp)).multiplyScalar(lamp * 2.2);
    light.uSeaColor.value.copy(tint).multiplyScalar(1.3 + (1 - Math.min(1, lampSmooth)) * 1.7);
    light.uSpec.value = 0.75;
    const lit = lamp > 0.25;
    scene.environment = lit ? envLit : envDark;
    scene.environmentIntensity = lit ? Math.min(1, lamp) : 0.8;
    sea.uRoomLight.value = Math.min(1, lamp);
  }

  /** Photographs the room from its middle, for reflections in brass and glass. */
  function captureReflections() {
    const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    const probe = new THREE.CubeCamera(0.1, 200, cube);
    probe.position.set(0, 1.7, -0.9);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const shoot = (lamp: number) => {
      scene.environment = null;
      light.uLampColor.value.setScalar(lamp * 1.7);
      light.uSeaColor.value.setScalar(1.6);
      light.uSpec.value = 0;
      room!.update(0, 10, { lampsOn: lamp > 0, lampLevel: lamp, busy: false, musicOn: false });
      sea.uRoomLight.value = lamp;
      probe.update(renderer, scene);
      return pmrem.fromCubemap(cube.texture).texture;
    };
    room!.pane.mesh.visible = false;
    envDark = shoot(0);
    envLit = shoot(1);
    room!.pane.mesh.visible = true;
    pmrem.dispose();
    cube.dispose();
  }

  const ready = (async () => {
    const built = await createRoom((f) => events.progress(f * 0.85));
    if (disposed) return;
    room = built;
    ocean = createOcean();
    porter = createPorter(onCue);
    scene.add(room.group, ocean.group, porter.group);
    room.setPearls(pearls);
    captureReflections();
    events.progress(0.92);
    // compile everything now, so the Porter's entrance doesn't stutter
    porter.group.visible = true;
    await renderer.compileAsync(scene, camera);
    porter.group.visible = false;
    if (disposed) return;
    events.progress(1);
    state.phase = "outside";
    publish();
    renderer.setAnimationLoop(frame);
    refreshNights();
  })();

  // ---- the Porter's visit -------------------------------------------------
  function onCue(cue: Cue) {
    switch (cue) {
      case "rumble":
        audio.play("rumble");
        ocean!.startle(27);
        break;
      case "arrive":
        events.say("Something very large has heard the bell.", 5);
        break;
      case "press":
        audio.play("squeak");
        break;
      case "hello":
        audio.play("hello");
        events.say("Ottoline, the Night Porter. She has been with the hotel a very long time.", 5);
        break;
      case "knock1":
      case "knock2":
        audio.play("knock");
        shake = 1;
        room!.knock(1);
        room!.pane.material.uniforms.uKnockAt.value.set(-0.32, 1.42);
        room!.pane.material.uniforms.uKnock.value = 1;
        break;
      case "reach":
        events.say("Turn-down service.", 3.5);
        break;
      case "send":
        audio.play("tube");
        room!.sendPearl();
        break;
      case "pearl":
        audio.play("pearl");
        pearls = Math.min(7, pearls + 1);
        room!.setPearls(pearls);
        try {
          localStorage.setItem(PEARL_KEY, String(pearls));
        } catch {}
        events.say("A pearl, by pneumatic post. It's in the brass dish under the switch.", 5);
        break;
      case "bye":
        audio.play("farewell");
        room!.prints.stamp(porter!.marks);
        break;
      case "ink":
        audio.play("bubbles");
        events.say("Goodnight.", 3);
        break;
      case "done":
        state.porterHere = false;
        publish();
        events.say("The bell is yours again.", 3);
        break;
      default:
        break;
    }
  }

  // ---- things a guest can do ---------------------------------------------
  function toggleLamps() {
    state.lampsOn = !state.lampsOn;
    switchedAt = time;
    audio.play("switchThrow", state.lampsOn);
    if (!state.lampsOn && !porter?.active) events.say("Lamps out. Give your eyes a moment… then look up.", 5);
    publish();
  }

  function ring() {
    if (state.phase !== "inside" || !porter || !room) return;
    room.pressButton();
    if (porter.active) {
      audio.play("switchThrow", false);
      events.say("She's already here. One Porter per bell.", 3);
      return;
    }
    audio.play("button");
    porter.start();
    state.porterHere = true;
    publish();
    events.say("You ring for the Night Porter.", 2.5);
    if (!state.lying) {
      // step back far enough to see who answers
      if (controls.position.z < -1.0) controls.flyTo(at(controls.position.x * 0.2, -0.3, 0, 1.85, -4.4), 2.8);
      else setTimeout(() => !disposed && controls.faceTowards(WINDOW_CENTER), 700);
    } else controls.faceTowards(WINDOW_CENTER);
  }

  function lieDown() {
    if (state.phase !== "inside" || state.lying) return;
    beforeBed = { position: controls.position.clone(), yaw: camera.rotation.y, pitch: camera.rotation.x };
    state.lying = true;
    publish();
    controls.flyTo(PILLOW, 2.2);
    events.say(state.lampsOn ? "Comfortable. Try it with the lamps out." : "Those are the stars as they were the night you left the surface.", 5);
  }

  function getUp(then?: Pose) {
    if (!state.lying) return;
    state.lying = false;
    publish();
    controls.flyTo(then ?? beforeBed ?? SPAWN, 1.6);
  }

  function goTo(view: Viewpoint) {
    if (state.phase !== "inside") return;
    if (view === "bed") return lieDown();
    if (state.lying) getUp(VIEWPOINTS[view]);
    else controls.flyTo(VIEWPOINTS[view], 1.5);
  }

  function toggleMusic() {
    audio.unlock();
    state.musicOn = audio.toggleMusic();
    publish();
    if (state.musicOn) events.say("The Porter's Waltz.", 3);
  }

  function setMuted(value: boolean) {
    state.muted = value;
    audio.setMuted(value);
    publish();
  }

  function tapGlass() {
    audio.play("tap");
    if (!porter?.active) ocean!.startle(1.1);
    room!.pane.material.uniforms.uKnock.value = 0.7;
  }

  function use(id: Hotspot) {
    switch (id) {
      case "lamps":
        return toggleLamps();
      case "bell":
        return ring();
      case "register":
        audio.play("page");
        return events.open("register");
      case "card":
        audio.play("page");
        return events.open("card");
      case "gramophone":
        return toggleMusic();
      case "bed":
        return lieDown();
      case "window": {
        tapGlass();
        const hit = raycaster.ray.at((-4.38 - raycaster.ray.origin.z) / raycaster.ray.direction.z, new THREE.Vector3());
        room!.pane.material.uniforms.uKnockAt.value.set(hit.x, hit.y - 1.85);
        return;
      }
      case "portrait":
        return events.say("Ottoline. 140 years at the hotel. Eight arms, three hearts, never once late.", 6);
      case "pearls":
        return events.say(pearls ? `The Porter has tipped you ${pearls === 7 ? "a handful of" : pearls} pearl${pearls === 1 ? "" : "s"}.` : "An empty dish. The Porter brings things, if you ring.", 4);
    }
  }

  // ---- pointer and keys ---------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let drag: { x: number; y: number; moved: number; id: number } | null = null;
  let hovered: Hotspot | null = null;

  function pick(clientX: number, clientY: number): Hotspot | null {
    if (!room) return null;
    const rect = canvasEl.getBoundingClientRect();
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const found = raycaster.intersectObjects(room.hits, false)[0];
    const id = (found?.object.userData.hotspot ?? null) as Hotspot | null;
    return id === "bed" && state.lying ? null : id;
  }

  const onPointerDown = (e: PointerEvent) => {
    canvasEl.focus();
    audio.unlock();
    if (state.phase === "outside") return enter();
    drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
    canvasEl.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (state.phase !== "inside") return;
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.moved > 5) {
        controls.look(dx, dy);
        canvasEl.style.cursor = "grabbing";
        hovered = null;
        events.hover(null, 0, 0);
        return;
      }
    }
    hovered = pick(e.clientX, e.clientY);
    canvasEl.style.cursor = hovered ? "pointer" : "grab";
    events.hover(hovered ? (hovered === "lamps" ? (state.lampsOn ? "Lamps off" : "Lamps on") : HOTSPOT_LABELS[hovered]) : null, e.clientX, e.clientY);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const click = drag.moved <= 5;
    drag = null;
    canvasEl.style.cursor = "grab";
    if (!click || state.phase !== "inside") return;
    const id = pick(e.clientX, e.clientY);
    if (id) return use(id);
    if (state.lying) return getUp();
    // click the floor to walk there
    if (raycaster.ray.direction.y < -0.08) {
      const t = -raycaster.ray.origin.y / raycaster.ray.direction.y;
      if (t < 9) {
        events.hover(null, 0, 0);
        controls.walkToPoint(raycaster.ray.at(t, new THREE.Vector3()));
      }
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (state.phase === "outside" && (e.code === "Enter" || e.code === "Space")) {
      audio.unlock();
      return enter();
    }
    if (state.phase !== "inside") return;
    if (e.code === "KeyL") return toggleLamps();
    if (e.code === "KeyB") return events.open("register");
    if (e.code === "Escape") return getUp();
    if (e.code === "KeyE" || (e.code === "Enter" && el === canvasEl)) {
      pointer.set(0, 0);
      raycaster.setFromCamera(pointer, camera);
      const found = raycaster.intersectObjects(room!.hits, false)[0];
      if (found) use(found.object.userData.hotspot as Hotspot);
      return;
    }
    if (/^(Key[WASD]|Arrow)/.test(e.code)) {
      e.preventDefault();
      if (state.lying) return getUp();
      // the view is about to move under the pointer
      hovered = null;
      events.hover(null, 0, 0);
      controls.keyDown(e.code);
    }
  };
  const onKeyUp = (e: KeyboardEvent) => controls.keyUp(e.code);
  const onBlur = () => controls.releaseAll();
  const onLeave = () => events.hover(null, 0, 0);
  canvasEl.addEventListener("pointerdown", onPointerDown);
  canvasEl.addEventListener("pointermove", onPointerMove);
  canvasEl.addEventListener("pointerup", onPointerUp);
  canvasEl.addEventListener("pointercancel", onPointerUp);
  canvasEl.addEventListener("pointerleave", onLeave);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  // ---- arriving -----------------------------------------------------------
  function enter() {
    if (state.phase !== "outside") return;
    state.phase = "arriving";
    publish();
    audio.play("whoosh");
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    arrive = {
      t: 0,
      curve: new THREE.CatmullRomCurve3([camera.position.clone(), v(1.6, 2.3, -9.5), v(0.1, 1.9, -5.8), v(0, 1.85, -3.4), v(0.15, 1.7, -0.2), SPAWN.position.clone()], false, "centripetal"),
      look: new THREE.CatmullRomCurve3([v(0, 1.6, -4), v(0, 1.8, -3), v(0, 1.75, 0), v(0, 1.6, 3), v(0, 1.62, -0.5), v(0, 1.67, -4.4)], false, "centripetal"),
    };
  }

  function flyIn(dt: number) {
    if (!arrive) return;
    arrive.t = Math.min(1, arrive.t + dt / 7);
    const k = arrive.t * arrive.t * (3 - 2 * arrive.t);
    arrive.curve.getPoint(k, camera.position);
    // on the way in we look ahead, then turn round to face the sea we came from
    const ahead = arrive.look.getPoint(0);
    if (k < 0.45) camera.lookAt(ahead.set(0, 1.75, camera.position.z + 4));
    else {
      const turn = THREE.MathUtils.smoothstep(k, 0.45, 0.95);
      const angle = Math.PI - turn * (Math.PI - SPAWN.yaw);
      camera.rotation.set(SPAWN.pitch * turn, angle, 0, "YXZ");
    }
    // a swirl of foam as we pass through the glass
    const through = Math.max(0, 1 - Math.abs(camera.position.z + 4.35) / 0.9);
    grade.uniforms.uFade.value = through * 0.85;
    grade.uniforms.uAberration.value = through;
    room!.pane.mesh.visible = camera.position.z > -4.2;
    if (arrive.t >= 1) {
      arrive = null;
      room!.pane.mesh.visible = true;
      state.phase = "inside";
      publish();
      events.say("Welcome to Room XI. There's a card for you on the desk.", 5);
    }
  }

  function refreshNights() {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    fetch(`/api/availability?from=${day(0)}&to=${day(14)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data: { nights: { date: string; available: boolean }[] }) => {
        if (disposed || !room) return;
        room.register.draw(data.nights);
        room.sign.draw(data.nights[0]?.available ?? true);
      })
      .catch(() => {});
  }
  const nightsTimer = window.setInterval(refreshNights, 15_000);

  // ---- the loop -----------------------------------------------------------
  const tint = new THREE.Color();

  function frame() {
    const nowMs = performance.now();
    const raw = (nowMs - last) / 1000;
    last = nowMs;
    const dt = Math.min(0.06, raw) * timeScale;
    time += dt;
    measure(raw);
    if (!room || !ocean || !porter) return;

    if (state.phase === "outside") {
      // drifting in the dark, looking back at our own lit window
      const s = Math.sin(time * 0.11);
      camera.position.set(3.6 + s * 1.2, 3.0 + Math.sin(time * 0.17) * 0.3, -14.5 + Math.cos(time * 0.13) * 0.6);
      camera.lookAt(0.4, 1.7, -4);
      room.pane.mesh.visible = false;
    } else if (state.phase === "arriving") flyIn(dt);
    else controls.update(dt, state.lying);

    // lamps: a quick warm-up stutter going on, a soft fade going off
    const goal = state.lampsOn ? 1 : 0;
    lampSmooth += (goal - lampSmooth) * Math.min(1, dt * (goal ? 9 : 6));
    const since = time - switchedAt;
    const stutter = state.lampsOn && since < 0.45 ? (Math.sin(since * 58) > 0 ? 1 : 0.35) : 1;
    pulse = Math.max(0, pulse - dt * 0.8);
    const lamp = lampSmooth * stutter * porter.lampDim() * (1 + Math.sin(pulse * Math.PI * 3) * pulse * 0.35);

    porter.update(dt, time, camera.position, lamp);
    setLighting(lamp, porter.seaTint(tint));

    // eyes adjust slowly to darkness, quickly to light
    const darkness = 1 - Math.min(1, lampSmooth);
    eyes += (darkness - eyes) * Math.min(1, dt * (darkness > eyes ? 0.45 : 2.5));
    renderer.toneMappingExposure = 1.15 - darkness * 0.2 + eyes * 0.95;
    sea.uFlood.value = (0.14 + 0.86 * Math.min(1, lampSmooth)) * (porter.active ? porter.lampDim() * 0.7 + 0.3 : 1);
    sea.uGlow.value = 1 + eyes * 1.7;
    bloom.strength = 0.32 + eyes * 0.3;
    room.showStars(state.phase === "inside" ? Math.max(0, eyes - 0.08) * 1.1 : 0);

    ocean.update(time, dt);
    room.update(time, dt, { lampsOn: state.lampsOn, lampLevel: lamp, busy: porter.active, musicOn: state.musicOn });
    const pane = room.pane.material.uniforms;
    pane.uTime.value = time;
    pane.uLamp.value = Math.min(1, lamp);
    pane.uKnock.value = Math.max(0, pane.uKnock.value - dt * 0.9);

    shake = Math.max(0, shake - dt * 1.7);
    if (shake > 0) {
      const s = shake * shake * 0.055;
      camera.position.x += Math.sin(time * 71) * s;
      camera.position.y += Math.sin(time * 89 + 1) * s;
      camera.rotation.z = Math.sin(time * 63) * s * 0.35;
    }
    if (state.phase !== "arriving") {
      grade.uniforms.uAberration.value = shake * 0.8;
      grade.uniforms.uFade.value = 0;
    }
    grade.uniforms.uTime.value = time;
    grade.uniforms.uDark.value = darkness;
    composer.render();
  }

  /** Gives up resolution before it gives up frame rate. */
  function measure(dt: number) {
    if (dt > 0.5) return;
    frameCount++;
    frameSpan += dt;
    if (frameSpan < 2.5) return;
    fps = frameCount / frameSpan;
    frameCount = 0;
    frameSpan = 0;
    if (fps < 48 && pixelRatio > 0.7) {
      pixelRatio = Math.max(0.7, pixelRatio * 0.85);
      resize();
    } else if (fps > 58 && pixelRatio < maxPixelRatio - 0.05) {
      pixelRatio = Math.min(maxPixelRatio, pixelRatio * 1.06);
      resize();
    }
  }

  return {
    ready,
    enter,
    unlockSound: () => audio.unlock(),
    ring,
    toggleLamps,
    toggleMusic,
    setMuted,
    lieDown,
    getUp: () => getUp(),
    goTo,
    refreshNights,
    /** A small flourish when something is written into the register. */
    celebrate(good: boolean) {
      audio.play(good ? "chime" : "decline");
      if (good) pulse = 1;
      refreshNights();
    },
    releaseKeys: () => controls.releaseAll(),
    /** For automated checks. */
    debug: {
      get fps() {
        return fps;
      },
      get pixelRatio() {
        return pixelRatio;
      },
      info: () => renderer.info.render,
      setTimeScale: (s: number) => (timeScale = s),
      porterClock: () => porter?.clock ?? -1,
      skipArrival() {
        if (state.phase === "outside") enter();
        if (arrive) arrive.t = 0.999;
      },
      place(x: number, y: number, z: number, tx: number, ty: number, tz: number) {
        controls.flyTo(poseLookingAt(new THREE.Vector3(x, y, z), new THREE.Vector3(tx, ty, tz)), 0.01);
        state.lying = false;
      },
      screenOf(x: number, y: number, z: number) {
        const p = new THREE.Vector3(x, y, z).project(camera);
        const r = canvasEl.getBoundingClientRect();
        return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
      },
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      window.clearInterval(nightsTimer);
      observer.disconnect();
      canvasEl.removeEventListener("pointerdown", onPointerDown);
      canvasEl.removeEventListener("pointermove", onPointerMove);
      canvasEl.removeEventListener("pointerup", onPointerUp);
      canvasEl.removeEventListener("pointercancel", onPointerUp);
      canvasEl.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      audio.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };
}
export type World = ReturnType<typeof createWorld>;
