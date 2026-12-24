import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Sound } from "./audio";
import { buildInterior, HALF_D, HALF_W, WINDOW, type Action, type Interactable } from "./interior";
import { buildOcean } from "./ocean";
import { buildPorter } from "./porter";
import { clamp } from "./util";

export interface Events {
  hover(hint: string | null, x: number, y: number): void;
  caption(text: string): void;
  ledger(): void;
  card(): void;
  lamps(on: boolean): void;
  porter(active: boolean): void;
  music(on: boolean): void;
}

export type Place = "door" | "window" | "desk" | "bed" | "button" | "back";

const PLACES: Record<Place, [number, number, number, number, number]> = {
  door: [0.2, 1.72, 3.45, 0, -0.06],
  window: [0, 1.85, -1.2, 0, 0.02],
  desk: [-2.55, 1.75, 0.3, Math.PI / 2, -0.36],
  bed: [0.9, 1.75, 1.9, -1.25, -0.3],
  button: [-1.6, 1.7, -1.45, 0.55, -0.34],
  back: [-0.2, 1.8, -2.2, Math.PI, -0.09],
};

const TAPS = [
  "Something taps back.",
  "The plankton are easily impressed.",
  "Please do not knock during feeding hours. All hours are feeding hours.",
  "The fish pretend they didn't see that.",
];

export function createRoom(canvas: HTMLCanvasElement, events: Events) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  let ratio = Math.min(window.devicePixelRatio, 1.5);
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const seaDeep = new THREE.Color(0x01070f);
  const seaLit = new THREE.Color(0x062033);
  scene.background = seaDeep.clone();
  scene.fog = new THREE.FogExp2(0x031524, 0.036);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 140);
  camera.rotation.order = "YXZ";

  // a small painted studio so brass and pearl have something to reflect
  {
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), new THREE.MeshBasicMaterial({ color: 0x0b2128, side: THREE.BackSide })));
    const panel = (color: number, k: number, x: number, y: number, z: number, s: number) => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(s, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    panel(0xffc98a, 5, 0, 8, 2, 2.5);
    panel(0xffa860, 2, 7, 1, 3, 2);
    panel(0x58d8d0, 1.6, 0, 1, -8, 3.5);
    panel(0xffd9a8, 1.5, -7, 2, 4, 1.5);
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(env, 0.02).texture;
    pm.dispose();
  }

  const sound = new Sound();
  const room = buildInterior();
  const ocean = buildOcean();
  const porter = buildPorter(sound);
  room.group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material & { fog?: boolean };
    if (m) m.fog = false;
  });
  scene.add(room.group, ocean.group, ocean.glass, porter.group);

  // ---------- light ----------
  const hemi = new THREE.HemisphereLight(0xffe2c4, 0x1a2a38, 0.5);
  const chandelier = new THREE.PointLight(0xffc185, 7, 14, 1.6);
  chandelier.position.set(-0.2, 2.85, 0.3);
  const down = new THREE.SpotLight(0xffcf9a, 30, 9, 1.3, 1, 1.4);
  down.position.set(-0.2, 3.25, -0.2);
  down.target.position.set(-0.2, 0, -0.2);
  down.castShadow = true;
  down.shadow.mapSize.set(2048, 2048);
  down.shadow.bias = -0.0005;
  down.shadow.normalBias = 0.02;
  const desk = new THREE.PointLight(0xc8ffb0, 2.2, 4, 1.8);
  desk.position.set(-4.3, 1.25, 0.9);
  const bedside = new THREE.PointLight(0xff9a62, 3.5, 5, 1.8);
  bedside.position.set(4.4, 1.3, -0.8);
  const sea = new THREE.PointLight(0x35c8e0, 4, 11, 1.4);
  sea.position.set(0, WINDOW.y, -HALF_D + 0.55);
  const ember = new THREE.PointLight(0xff2a30, 0, 2.5, 2);
  ember.position.set(-2.45, 1.45, -2.75);
  scene.add(hemi, chandelier, down, down.target, desk, bedside, sea, ember);

  // rippling light thrown onto the floor by the porthole
  const causticUniforms = { uTime: { value: 0 }, uK: { value: 0 } };
  const caustics = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 4.6),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: causticUniforms,
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `uniform float uTime; uniform float uK; varying vec2 vUv;
        void main(){
          vec2 p = vUv * vec2(9.0, 7.0);
          for (int i = 1; i < 4; i++) p += vec2(sin(p.y * 1.3 + uTime * 0.6 / float(i)), cos(p.x * 1.1 - uTime * 0.5)) * 0.55;
          float c = pow(1.0 - abs(sin(p.x) * sin(p.y)), 7.0);
          float mask = smoothstep(0.5, 0.1, length((vUv - vec2(0.5, 0.72)) * vec2(1.0, 0.75)));
          gl_FragColor = vec4(vec3(0.1, 0.75, 0.8) * c * mask * uK, 1.0);
        }`,
    }),
  );
  caustics.rotation.x = -Math.PI / 2;
  caustics.position.set(0, 0.025, -1.6);
  scene.add(caustics);

  // ---------- post ----------
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.45, 0.55, 0.95);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 1.3 ? Math.min(85, 62 * Math.pow(1.3 / camera.aspect, 0.6)) : 62;
    camera.updateProjectionMatrix();
  }
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  // ---------- state & actions ----------
  let lampsOn = true;
  let yaw = 0;
  let pitch = -0.06;
  camera.position.set(0.2, 1.72, 3.45);
  let flight: { pos: THREE.Vector3; yaw: number; pitch: number } | null = null;
  let paused = false;
  const keys = new Set<string>();

  function toggleLamps() {
    lampsOn = !lampsOn;
    sound.start();
    sound.click();
    events.lamps(lampsOn);
    events.caption(lampsOn ? "The lamps come on. The sea goes shy." : "Lamps out. Give your eyes a moment… look through the window.");
  }

  let press = 0;
  let music = false;
  function ring() {
    sound.start();
    press = 1;
    sound.clunk();
    const started = porter.start(events.caption, () => room.addPearl());
    if (!started) events.caption("He is on his way. He cannot be hurried.");
    else {
      events.porter(true);
      ocean.frighten();
      go("window");
    }
  }

  function go(place: Place) {
    const [x, y, z, ya, pi] = PLACES[place];
    const turns = Math.round((yaw - ya) / (Math.PI * 2));
    flight = { pos: new THREE.Vector3(x, y, z), yaw: ya + turns * Math.PI * 2, pitch: pi };
  }

  function act(action: Action, point?: THREE.Vector3) {
    sound.start();
    switch (action) {
      case "switch":
        return toggleLamps();
      case "button":
        return ring();
      case "ledger":
      case "board":
        sound.click();
        return events.ledger();
      case "card":
        return events.card();
      case "gramophone": {
        const on = sound.toggleMusic();
        music = on;
        events.music(on);
        return events.caption(on ? "“Waltz for a Room Under Pressure”, on a slightly damp record." : "The needle lifts.");
      }
      case "window": {
        const p = point ?? new THREE.Vector3(0, WINDOW.y, -HALF_D);
        // carry the tap a little way out into the water, along the line of sight
        const out = p.clone().sub(camera.position).multiplyScalar(1.12).add(camera.position);
        ocean.tap(out);
        sound.tap();
        if (!porter.state.active) events.caption(TAPS[Math.floor(Math.random() * TAPS.length)]);
        return;
      }
      case "jar":
        sound.chime();
        return events.caption("A sprig of birch, a thumb of soil and eleven minutes of April sunlight, brought down from above.");
      case "door":
        sound.clunk();
        return events.caption("The corridor floods between midnight and six. Also between six and midnight. Best stay in.");
      case "clock":
        return events.caption(`Ship's time ${new Date().toTimeString().slice(0, 5)}. Outside it is always the middle of the night.`);
      case "pearls":
        sound.chime();
        return events.caption("Yours to keep. He makes them himself, very slowly.");
    }
  }

  // ---------- input ----------
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const targets: Interactable[] = [...room.interactables, { object: ocean.glass, action: "window", hint: "Tap the glass" }];

  function pick(cx: number, cy: number) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    let best: { it: Interactable; distance: number; point: THREE.Vector3 } | null = null;
    for (const it of targets) {
      const hit = ray.intersectObject(it.object, true)[0];
      if (hit && (!best || hit.distance < best.distance)) best = { it, distance: hit.distance, point: hit.point };
    }
    return best;
  }

  let drag: { x: number; y: number; moved: number } | null = null;
  let hoverAt: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
    canvas.setPointerCapture(e.pointerId);
    canvas.focus();
    sound.start();
  };
  const onMove = (e: PointerEvent) => {
    hoverAt = { x: e.clientX, y: e.clientY };
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.moved > 5) {
      flight = null;
      yaw += dx * 0.0036;
      pitch = clamp(pitch + dy * 0.0032, -1.2, 1.1);
    }
  };
  const onUp = (e: PointerEvent) => {
    if (drag && drag.moved <= 5) {
      const hit = pick(e.clientX, e.clientY);
      if (hit) act(hit.it.action, hit.point);
    }
    drag = null;
  };
  const onCancel = () => (drag = null);
  const onLeave = () => {
    hoverAt = null;
    events.hover(null, 0, 0);
  };
  const MOVE = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyQ", "KeyE"];
  const onKey = (e: KeyboardEvent) => {
    if (paused || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest?.("input, textarea, select, [role=dialog]")) return;
    if (MOVE.includes(e.code)) {
      e.preventDefault();
      keys.add(e.code);
      flight = null;
    } else if (!e.repeat) {
      if (e.code === "KeyL") toggleLamps();
      if (e.code === "KeyB") {
        sound.start();
        events.ledger();
      }
    }
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
  const onBlur = () => keys.clear();
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);
  canvas.addEventListener("pointerleave", onLeave);
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  function walk(dt: number) {
    const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const s = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const turn = (keys.has("ArrowLeft") || keys.has("KeyQ") ? 1 : 0) - (keys.has("ArrowRight") || keys.has("KeyE") ? 1 : 0);
    yaw += turn * dt * 1.8;
    if (!f && !s) return;
    const len = Math.hypot(f, s);
    const speed = (2.4 * dt) / len;
    const dx = (-Math.sin(yaw) * f + Math.cos(yaw) * s) * speed;
    const dz = (-Math.cos(yaw) * f - Math.sin(yaw) * s) * speed;
    const free = (x: number, z: number) =>
      Math.abs(x) < HALF_W - 0.35 &&
      Math.abs(z) < HALF_D - 0.35 &&
      !room.colliders.some((c) => x > c.x0 - 0.2 && x < c.x1 + 0.2 && z > c.z0 - 0.2 && z < c.z1 + 0.2);
    const p = camera.position;
    const stuck = !free(p.x, p.z);
    if (stuck || free(p.x + dx, p.z)) p.x = clamp(p.x + dx, -HALF_W + 0.35, HALF_W - 0.35);
    if (stuck || free(p.x, p.z + dz)) p.z = clamp(p.z + dz, -HALF_D + 0.35, HALF_D - 0.35);
  }

  // ---------- loop ----------
  let lamp = 1;
  let glow = 0.45;
  let t = 0;
  let last = performance.now();
  let frame = 0;
  let slow = 0;
  let measured = 0;
  let porterWas = false;
  const floatBase = room.floaters.map((o) => ({ p: o.position.clone(), r: o.rotation.clone() }));
  const shake = new THREE.Vector3();

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const raw = (now - last) / 1000;
    const dt = Math.min(0.05, raw);
    last = now;
    t += dt;
    frame++;

    if (flight) {
      const k = 1 - Math.exp(-dt * 3.5);
      camera.position.lerp(flight.pos, k);
      yaw += (flight.yaw - yaw) * k;
      pitch += (flight.pitch - pitch) * k;
      if (camera.position.distanceTo(flight.pos) < 0.01 && Math.abs(flight.yaw - yaw) < 0.005) flight = null;
    } else walk(dt);
    camera.rotation.set(pitch, yaw, 0);

    porter.update(porter.state.active ? Math.min(0.25, raw) : dt, t, camera, renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360)));
    if (porterWas !== porter.state.active) {
      porterWas = porter.state.active;
      if (!porterWas) events.porter(false);
    }
    const { dark, lift, shake: quake } = porter.state;

    lamp += ((lampsOn ? 1 : 0) - lamp) * (1 - Math.exp(-dt * 9));
    const flicker = dark > 0.02 && dark < 0.85 ? (Math.sin(t * 47) * Math.sin(t * 13) > 0.1 ? 0.25 : 1) : 1;
    const L = lamp * (1 - dark * 0.93) * flicker;
    // eyes take a while to get used to the dark
    const want = (lampsOn ? 0.42 : 1.15) * (1 - dark * 0.97);
    glow += (want - glow) * (1 - Math.exp(-dt * (want > glow ? 0.9 : 3)));
    (scene.background as THREE.Color).copy(seaDeep).lerp(seaLit, clamp(glow) * 0.6);
    (scene.fog as THREE.FogExp2).color.copy(scene.background as THREE.Color);

    hemi.intensity = 0.11 + 0.39 * L;
    chandelier.intensity = 6.5 * L;
    down.intensity = 16 * L;
    desk.intensity = 0.9 * L;
    bedside.intensity = 1.8 * L;
    sea.intensity = (1.5 + (1 - lamp) * 4) * (1 - dark) + porter.state.lift * 0.5;
    ember.intensity = (1 - L) * 0.9;
    scene.environmentIntensity = 0.07 + 0.6 * L;
    for (const g of room.glows) {
      const v = g.off + (g.on - g.off) * L;
      if (g.mat instanceof THREE.SpriteMaterial) g.mat.opacity = v;
      else g.mat.emissiveIntensity = v;
    }
    causticUniforms.uTime.value = t;
    causticUniforms.uK.value = (0.1 + (1 - lamp) * 0.4) * (1 - dark);

    ocean.update(t, dt, glow, L, dark);

    press = Math.max(0, press - dt * 1.6);
    room.buttonCap.position.y = 1.13 - Math.sin(Math.min(1, press * 1.4) * Math.PI) * 0.05;
    room.lever.rotation.x += ((lampsOn ? -0.5 : 0.5) - room.lever.rotation.x) * (1 - Math.exp(-dt * 20));
    if (frame % 15 === 0) room.setClock(new Date());
    if (music) room.record.rotation.y -= dt * 3.4;
    room.sapling.rotation.z = Math.sin(t * 0.9) * 0.05;
    room.chandelier.rotation.z = Math.sin(t * 0.5) * 0.015 + quake * Math.sin(t * 7) * 0.05;
    room.tendrils.forEach((o, i) => {
      o.rotation.x = Math.sin(t * 1.1 + i) * 0.14 + lift * Math.sin(t * 0.8 + i * 2) * 0.9;
      o.rotation.z = Math.cos(t * 0.9 + i * 1.7) * 0.14 + lift * Math.cos(t * 0.7 + i) * 0.9;
    });
    // gravity forgets itself while he is looking
    room.floaters.forEach((o, i) => {
      const b = floatBase[i];
      o.position.y = b.p.y + lift * (0.25 + (i % 3) * 0.14 + Math.sin(t * 1.3 + i) * 0.05);
      o.rotation.set(b.r.x + lift * Math.sin(t * 0.6 + i) * 0.5, b.r.y + lift * Math.sin(t * 0.4 + i * 3) * 0.7, b.r.z + lift * Math.cos(t * 0.5 + i) * 0.5);
    });

    if (hoverAt && !drag && frame % 4 === 0) {
      const hit = pick(hoverAt.x, hoverAt.y);
      canvas.style.cursor = hit ? "pointer" : "grab";
      events.hover(hit?.it.hint ?? null, hoverAt.x, hoverAt.y);
    }

    shake.set(Math.sin(t * 41) * 0.012, Math.sin(t * 57) * 0.01, 0).multiplyScalar(quake);
    camera.position.add(shake);
    composer.render();
    camera.position.sub(shake);

    // stay smooth on modest machines: trade resolution, then bloom, for frame rate
    if (frame > 90 && document.visibilityState === "visible" && raw < 0.5) {
      measured++;
      if (raw > 1 / 42) slow++;
      if (measured === 120) {
        if (slow > 70) {
          if (ratio > 1) {
            ratio = 1;
            resize();
          } else if (ratio > 0.75) {
            ratio = 0.75;
            resize();
          } else bloom.enabled = false;
        }
        measured = slow = 0;
      }
    }
  });

  room.setClock(new Date());
  renderer.shadowMap.needsUpdate = true;

  return {
    act,
    go,
    setBoard: room.setBoard,
    setPaused(p: boolean) {
      paused = p;
      if (p) keys.clear();
    },
    setMuted: (m: boolean) => sound.setMuted(m),
    startSound: () => sound.start(),
    bubbles: () => sound.bubbles(),
    chime: () => sound.chime(),
    sad: () => sound.sad(),
    dispose() {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      sound.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };
}

export type RoomEngine = ReturnType<typeof createRoom>;
