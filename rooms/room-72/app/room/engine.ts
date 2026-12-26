import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Sound } from "./audio";
import { dotTexture, rng } from "./kit";
import { buildOutside } from "./outside";
import { ActionName, buildRoom, HEIGHT } from "./room";
import { Sparks } from "./sparks";
import { buildWhale } from "./whale";

export type Spot = "window" | "balcony" | "button" | "fire" | "desk" | "bed";

export interface Events {
  clock(text: string, note: string): void;
  hover(label: string | null, x: number, y: number): void;
  toast(text: string): void;
  desk(): void;
  mode(mode: "walk" | "bed" | "scope"): void;
}

const EYE_HEIGHT = 1.65;
const TIDE_SECONDS = 28;
const smooth = THREE.MathUtils.smoothstep;
const damp = THREE.MathUtils.damp;

export function newYear(now = new Date()) {
  return now.getMonth() < 6 ? now.getFullYear() : now.getFullYear() + 1;
}

export function createEngine(host: HTMLElement, events: Events) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  let ratio = Math.min(window.devicePixelRatio, 1.5);
  renderer.setPixelRatio(ratio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  host.appendChild(renderer.domElement);
  const canvas = renderer.domElement;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(68, 1, 0.05, 600);
  camera.rotation.order = "YXZ";

  const time = { value: 0 };
  const sound = new Sound();
  const outside = buildOutside(scene);
  const room = buildRoom(scene, time);
  const whale = buildWhale(scene, outside.moonDir);
  const sparks = new Sparks(scene);
  sparks.onBurst = (d) => sound.boom(d);
  sparks.onLaunch = () => sound.whoosh();

  const hemi = new THREE.HemisphereLight(0x6a78b0, 0x2a1a14, 0.35);
  const moon = new THREE.DirectionalLight(0x9db8ff, 0.9);
  moon.position.copy(outside.moonDir).multiplyScalar(18);
  moon.target.position.set(0, 0, -2);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  Object.assign(moon.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.03;
  scene.add(hemi, moon, moon.target);

  // ---------------------------------------------------------------- the tide's own effects
  const tideAmount = { value: 0 };
  const caustic = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time, amount: tideAmount },
    vertexShader: `varying vec3 wp; void main(){ vec4 p=modelMatrix*vec4(position,1.); wp=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `
      uniform float time, amount; varying vec3 wp;
      void main(){
        vec2 p = wp.xz*1.9;
        for(int i=1;i<4;i++){ float f=float(i); p += vec2(sin(p.y*1.1+time*.7*f), cos(p.x*.9-time*.6*f))*.45; }
        float c = pow(1.-abs(sin(p.x)*sin(p.y)), 9.);
        gl_FragColor = vec4(vec3(.1,.55,.8)*c*amount*.34, 1.);
      }`,
  });
  for (const [y, rx] of [[0.014, -Math.PI / 2], [HEIGHT - 0.02, Math.PI / 2]]) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(9.9, 7.9), caustic);
    plane.rotation.x = rx;
    plane.position.y = y;
    plane.visible = false;
    plane.name = "caustic";
    plane.raycast = () => {};
    scene.add(plane);
  }
  const causticPlanes = scene.children.filter((c) => c.name === "caustic");

  const r = rng(99);
  const motePos = new Float32Array(700 * 3);
  for (let i = 0; i < 700; i++) motePos.set([(r() - 0.5) * 9.6, r() * HEIGHT, -6.6 + r() * 10.4], i * 3);
  const motes = new THREE.Points(
    new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(motePos, 3)),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { time, amount: tideAmount, map: { value: dotTexture() } },
      vertexShader: `uniform float time; varying float a;
        void main(){ vec3 p=position; float s=fract(sin(dot(position.xz,vec2(12.9,78.2)))*43758.5);
          p.y = mod(p.y + time*(.08+s*.2), ${HEIGHT.toFixed(1)}); p.x += sin(time*.5+s*40.)*.2; p.z += cos(time*.4+s*30.)*.2;
          vec4 mv=modelViewMatrix*vec4(p,1.); a=.55+.45*sin(time*2.+s*50.); gl_PointSize=(12.+s*30.)/-mv.z; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; uniform float amount; varying float a;
        void main(){ gl_FragColor = vec4(vec3(.35,1.,.9), texture2D(map,gl_PointCoord).a*a*amount); }`,
    }),
  );
  motes.frustumCulled = false;
  motes.raycast = () => {};
  scene.add(motes);

  // ---------------------------------------------------------------- post-processing
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.55, 0.95);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const resize = () => {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  // ---------------------------------------------------------------- the guest
  const me = { x: 0.55, z: 2.75, y: EYE_HEIGHT, yaw: 0.04, pitch: -0.06 };
  let mode: "walk" | "bed" | "scope" = "walk";
  let back = { ...me };
  let glide: (typeof me)[] = [];
  const keys = new Set<string>();
  let paused = false;
  let entered = false;

  const free = (x: number, z: number) => {
    const inside =
      (Math.abs(x) <= 4.75 && z >= -3.75 && z <= 3.75) ||
      (Math.abs(x) <= 0.88 && z >= -4.6 && z <= -3.7) ||
      (Math.abs(x) <= 3.92 && z >= -6.45 && z <= -4.5);
    return inside && !room.obstacles.some((o) => x > o.x0 - 0.22 && x < o.x1 + 0.22 && z > o.z0 - 0.22 && z < o.z1 + 0.22);
  };

  const setMode = (m: typeof mode) => {
    if (m === mode) return;
    if (mode === "walk") back = { ...me };
    mode = m;
    glide = [];
    if (m === "bed") Object.assign(me, { x: -4.4, y: 1.12, z: -0.2, yaw: -Math.PI / 2, pitch: 1.05 });
    else if (m === "scope") Object.assign(me, { x: 3.05, y: 1.5, z: -6.4, yaw: 0.349, pitch: 0.346 });
    else Object.assign(me, back);
    camera.fov = m === "scope" ? 12 : m === "bed" ? 80 : 68;
    camera.updateProjectionMatrix();
    events.mode(m);
  };

  const SPOTS: Record<Exclude<Spot, "bed">, typeof me> = {
    window: { x: -3.1, z: -2.6, y: EYE_HEIGHT, yaw: 0, pitch: -0.14 },
    balcony: { x: 0, z: -5.7, y: EYE_HEIGHT, yaw: 0, pitch: -0.03 },
    button: { x: -1.35, z: -1.55, y: EYE_HEIGHT, yaw: 0.4, pitch: -0.3 },
    fire: { x: 1.3, z: 0.1, y: EYE_HEIGHT, yaw: -Math.PI / 2 + 0.08, pitch: -0.1 },
    desk: { x: 2.6, z: 1.9, y: EYE_HEIGHT, yaw: Math.PI + 0.35, pitch: -0.46 },
  };

  function goTo(spot: Spot) {
    if (spot === "bed") return void (mode !== "bed" && actions.bed.run());
    setMode("walk");
    const to = { ...SPOTS[spot] };
    const route: (typeof me)[] = [];
    const outNow = me.z < -4;
    if (outNow !== to.z < -4) {
      const yaw = outNow ? Math.PI : 0;
      const a = { x: 0, z: -3.3, y: EYE_HEIGHT, yaw, pitch: 0 };
      const b = { x: 0, z: -4.9, y: EYE_HEIGHT, yaw, pitch: 0 };
      route.push(...(outNow ? [b, a] : [a, b]));
    }
    route.push(to);
    // Always turn the short way round.
    let yaw = me.yaw;
    for (const p of route) {
      p.yaw = yaw + Math.atan2(Math.sin(p.yaw - yaw), Math.cos(p.yaw - yaw));
      yaw = p.yaw;
    }
    glide = route;
  }

  // ---------------------------------------------------------------- state of the room
  let lightsOn = true;
  let lightK = 1;
  let manualDoors = false;
  let doorK = 0;
  let tide: number | null = null;
  let tideCues = 0;
  let story = -120;
  let midnightAt: number | null = null;
  let firework = 3;
  let corkT: number | null = null;
  let stoke = 0;
  let elapsed = 0;
  let shownSecond = NaN;
  let dirtyShadows = 3;
  let frameNo = 0;
  let slowWindows = 0;
  renderer.info.autoReset = false;

  const corkHome = room.cork.position.clone();

  function popCork() {
    if (corkT !== null) return;
    corkT = 0;
    sound.pop();
    const mouth = room.bottle.localToWorld(new THREE.Vector3(0, 0.4, 0));
    const gold = new THREE.Color(0xffd36b);
    for (let i = 0; i < 90; i++) {
      sparks.add(mouth, new THREE.Vector3((Math.random() - 0.3) * 0.8, 1 + Math.random() * 1.6, (Math.random() - 0.5) * 0.8), gold, 0.7 + Math.random() * 0.8, 0.025, 4, 0.4);
    }
  }

  function pressButton() {
    sound.clunk();
    if (tide !== null) return events.toast("She is still here. Let her finish her song.");
    tide = 0;
    tideCues = 0;
    if (mode !== "walk") setMode("walk");
    sound.rumble(6);
    events.toast("…something very large heard that.");
  }

  function midnight() {
    midnightAt = 0;
    for (let i = 0; i < 12; i++) sound.bell(147, 0.2, i * 1.15);
    sparks.confetti(new THREE.Vector3(0.2, HEIGHT - 0.5, -0.3), 7, 1400);
    popCork();
    events.toast(`Happy New Year! Welcome to ${newYear()}.`);
  }

  const actions: Record<ActionName, { label: () => string; run: () => void }> = {
    switch: {
      label: () => (lightsOn ? "Turn the lights off" : "Turn the lights on"),
      run: () => {
        lightsOn = !lightsOn;
        sound.click();
        if (!lightsOn) events.toast("Look up.");
      },
    },
    button: { label: () => "The red button", run: pressButton },
    desk: { label: () => "Open the guest register", run: () => events.desk() },
    bell: {
      label: () => "Ring for reception",
      run: () => {
        sound.bell(1046, 0.16);
        setTimeout(() => events.desk(), 350);
      },
    },
    gramophone: {
      label: () => (sound.musicOn ? "Stop the gramophone" : "Play the gramophone"),
      run: () => {
        sound.musicOn = !sound.musicOn;
        room.spin.on = sound.musicOn;
        sound.click();
      },
    },
    champagne: { label: () => "Open the champagne", run: popCork },
    cat: {
      label: () => "Stroke the hotel cat",
      run: () => {
        sound.purr();
        const p = room.cat.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.3, 0));
        for (let i = 0; i < 24; i++) sparks.add(p, new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.2 + Math.random() * 0.4, (Math.random() - 0.5) * 0.4), new THREE.Color(0xff7a9c), 1.4, 0.035, -0.1, 1);
        events.toast("Purr. The cat has seen her forty times and is not impressed.");
      },
    },
    clock: {
      label: () => (story >= 0 ? "Wind the clock back to nearly midnight" : "Hurry the clock to nearly midnight"),
      run: () => {
        story = -12;
        midnightAt = null;
        sound.click();
        sound.bell(294, 0.12);
      },
    },
    telescope: { label: () => (mode === "scope" ? "Step away" : "Look through the telescope"), run: () => setMode(mode === "scope" ? "walk" : "scope") },
    bed: { label: () => (mode === "bed" ? "Get up" : "Lie down and look up"), run: () => (setMode(mode === "bed" ? "walk" : "bed"), mode === "bed" && lightsOn && events.toast("Turn the lights off and lie here again.")) },
    fire: {
      label: () => "Poke the fire",
      run: () => {
        stoke = 1;
        sound.clunk();
        for (let i = 0; i < 140; i++) {
          sparks.add(new THREE.Vector3(4.55 + Math.random() * 0.15, 0.3, -0.3 + (Math.random() - 0.5) * 0.6), new THREE.Vector3(-Math.random() * 0.45, 0.5 + Math.random() * 1.4, (Math.random() - 0.5) * 0.6), new THREE.Color(0xff8a30), 0.5 + Math.random() * 1.2, 0.02, 0.8, 0.8);
        }
      },
    },
    doors: { label: () => (doorK > 0.5 ? "Balcony doors" : "Open the balcony doors"), run: () => ((manualDoors = !manualDoors), sound.click()) },
    globe: {
      label: () => "Shake the snow globe",
      run: () => {
        room.shakeGlobe();
        sound.shimmer(1.2);
      },
    },
  };

  // ---------------------------------------------------------------- looking and clicking
  const raycaster = new THREE.Raycaster();
  raycaster.far = 8;
  const pointer = new THREE.Vector2();

  function actionAt(clientX: number, clientY: number): ActionName | null {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObject(room.group, true).find((h) => (h.object as THREE.Mesh).isMesh);
    for (let o: THREE.Object3D | null = hit?.object ?? null; o; o = o.parent) {
      if (o.userData.action) return o.userData.action as ActionName;
    }
    return null;
  }

  function interact(x: number, y: number) {
    const name = actionAt(x, y);
    if (name) actions[name].run();
    else if (mode !== "walk") setMode("walk");
  }

  let drag: { x: number; y: number; moved: number; id: number } | null = null;
  let hoverAt: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
    canvas.focus();
  };
  const onMove = (e: PointerEvent) => {
    hoverAt = { x: e.clientX, y: e.clientY };
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    if (drag.moved > 6) {
      const k = 0.0052 * (camera.fov / 68);
      me.yaw += dx * k;
      me.pitch = THREE.MathUtils.clamp(me.pitch + dy * k, -1.45, 1.45);
      glide = [];
    }
  };
  const onUp = (e: PointerEvent) => {
    if (drag && e.pointerId === drag.id && drag.moved <= 6 && e.button === 0) interact(e.clientX, e.clientY);
    drag = null;
  };
  const onLeave = () => (hoverAt = null);
  const onKeyDown = (e: KeyboardEvent) => {
    if (paused || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.("input,textarea,select")) return;
    const code = e.code;
    if (/^(Key[WASD]|Arrow|Shift)/.test(code)) {
      keys.add(code);
      if (code.startsWith("Arrow")) e.preventDefault();
    }
    if (code === "KeyE" && !e.repeat) {
      const rect = canvas.getBoundingClientRect();
      interact(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }
    if (code === "Escape") setMode("walk");
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
  const onBlur = () => keys.clear();
  canvas.tabIndex = 0;
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", () => (drag = null));
  canvas.addEventListener("pointerleave", onLeave);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  // ---------------------------------------------------------------- the loop
  function walk(dt: number) {
    if (glide.length) {
      const to = glide[0];
      let done = true;
      for (const k of ["x", "y", "z", "yaw", "pitch"] as const) {
        me[k] = damp(me[k], to[k], glide.length > 1 ? 6 : 4, dt);
        if (Math.abs(me[k] - to[k]) > (glide.length > 1 ? 0.25 : 0.01)) done = false;
      }
      if (done) glide.shift();
    }
    const has = (...c: string[]) => (c.some((k) => keys.has(k)) ? 1 : 0);
    me.yaw += (has("ArrowLeft") - has("ArrowRight")) * dt * 1.9;
    const fwd = has("KeyW", "ArrowUp") - has("KeyS", "ArrowDown");
    const side = has("KeyD") - has("KeyA");
    if (!fwd && !side) return;
    if (mode !== "walk") return setMode("walk");
    glide = [];
    const speed = (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 4.2 : 2.3) * dt * (tide !== null ? 0.75 : 1);
    const len = Math.hypot(fwd, side);
    const dx = ((-Math.sin(me.yaw) * fwd + Math.cos(me.yaw) * side) / len) * speed;
    const dz = ((-Math.cos(me.yaw) * fwd - Math.sin(me.yaw) * side) / len) * speed;
    // If a glide left us somewhere odd, never trap the guest there.
    const stuck = !free(me.x, me.z);
    if (stuck || free(me.x + dx, me.z)) me.x += dx;
    if (stuck || free(me.x, me.z + dz)) me.z += dz;
    me.x = THREE.MathUtils.clamp(me.x, -4.75, 4.75);
    me.z = THREE.MathUtils.clamp(me.z, -6.45, 3.75);
  }

  function updateTide(dt: number) {
    if (tide === null) return 0;
    tide += dt;
    const cues: [number, () => void][] = [
      [1.2, () => sound.shimmer(4)],
      [3.0, () => sound.whaleSong(0, 1)],
      [9.8, () => sound.whaleSong(0, 0.8)],
      [12.0, () => events.toast("She stopped. She is looking at you.")],
      [15.8, spout],
      [17.0, () => sound.whaleSong(0, 1.25)],
      [23.0, () => sound.shimmer(3)],
    ];
    while (tideCues < cues.length && tide >= cues[tideCues][0]) cues[tideCues++][1]();
    if (tide >= TIDE_SECONDS) {
      tide = null;
      events.toast("Gravity has been restored. Press again whenever you miss her.");
      return 0;
    }
    return smooth(tide, 0.6, 4) * (1 - smooth(tide, 21, 27));
  }

  function spout() {
    const at = whale.blowhole();
    const colors = [new THREE.Color(0x8ff6ff), new THREE.Color(0xffffff), new THREE.Color(0xffd27a)];
    for (let i = 0; i < 900; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * 2.6;
      sparks.add(at, new THREE.Vector3(Math.cos(a) * s, 7 + Math.random() * 7, Math.sin(a) * s), colors[i % 3], 2 + Math.random() * 2.5, 0.16, 4.2, 0.55);
    }
    sparks.burst(at.clone().add(new THREE.Vector3(0, 9, -4)), 1.1, colors[0]);
    sound.boom(0.8);
  }

  function updateMidnight(dt: number) {
    if (entered) {
      const before = story;
      story += dt;
      if (before < 0 && story >= 0) midnight();
      if (before < -10 && story >= -10) events.toast("Ten seconds. The balcony is the best seat in town.");
    }
    firework -= dt;
    const pick = () => new THREE.Vector3((Math.random() - 0.5) * 70, -2 + Math.random() * 20, -38 - Math.random() * 45);
    if (midnightAt !== null) {
      const was = midnightAt;
      midnightAt += dt;
      const at = (s: number) => was < s && midnightAt! >= s;
      if (at(2.5)) sparks.write(String(newYear()), new THREE.Vector3(0, 7.5, -34), 14, new THREE.Color(0xffd27a), 7);
      if (at(10.5)) sparks.write("HAPPY NEW YEAR", new THREE.Vector3(0, 7, -36), 27, new THREE.Color(0x8fe9ff), 7);
      if (midnightAt < 45 && firework <= 0) {
        firework = 0.22 + Math.random() * 0.45;
        sparks.rocket(pick(), 0.8 + Math.random() * 0.6);
      }
      outside.party.value = 1 - smooth(midnightAt, 45, 60);
      if (midnightAt > 60) midnightAt = null;
    } else if (firework <= 0 && entered) {
      // Somebody across town cannot wait.
      firework = 7 + Math.random() * 9;
      sparks.rocket(pick().add(new THREE.Vector3(0, -5, -25)), 0.55);
    }
    const second = Math.floor(story);
    if (second !== shownSecond) {
      shownSecond = second;
      outside.setTower(second);
      room.setClock(second);
      const d = new Date((((second % 86400) + 86400) % 86400) * 1000).toISOString().slice(11, 19);
      events.clock(d, second < 0 ? "New Year’s Eve" : `New Year’s Day ${newYear()}`);
    }
  }

  const white = new THREE.Color();
  const nightSky = new THREE.Color(0x6a78b0);
  const tideSky = new THREE.Color(0x2fc8d8);
  let last = performance.now();
  let frames = 0;
  let since = last;
  let hoverClock = 0;
  let frame = 0;

  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const real = (now - last) / 1000;
    last = now;
    const dt = Math.min(real, 0.05);
    elapsed += dt;
    frameNo++;
    time.value = elapsed;
    outside.time.value = elapsed;

    // The clock follows real time even when frames are slow.
    updateMidnight(Math.min(real, 1));
    walk(dt);
    camera.position.set(me.x, me.y, me.z);
    camera.rotation.set(me.pitch, me.yaw, 0);

    const amount = updateTide(dt);
    tideAmount.value = amount;
    causticPlanes.forEach((p) => (p.visible = amount > 0.001));
    motes.visible = amount > 0.001;
    if (tide !== null) {
      // A slow swell, as if the room were afloat.
      camera.position.y += Math.sin(elapsed * 0.9) * 0.05 * amount;
      camera.rotation.z = Math.sin(elapsed * 0.6) * 0.014 * amount;
    }
    whale.update(tide === null ? null : tide - 0.5, elapsed, camera.position);

    const wasLight = lightK;
    lightK = damp(lightK, lightsOn ? 1 : 0, 14, dt);
    if (Math.abs(lightK - (lightsOn ? 1 : 0)) < 0.002) lightK = lightsOn ? 1 : 0;
    const power = lightK * (1 - amount * 0.82);
    room.switched.forEach((s) => (s.light.intensity = s.on * power));
    room.shades.forEach((s) => (s.mat.emissiveIntensity = s.on * power));
    room.bulbs.forEach((b) => b.mat.color.copy(white.copy(b.on).multiplyScalar(0.06 + 0.94 * power)));
    room.halo.opacity = 0.22 * power;
    room.halos.forEach((h) => (h.visible = power > 0.05));
    room.stars.opacity = Math.max((1 - lightK) * 0.9, amount);
    scene.environmentIntensity = 0.04 + 0.22 * power;
    hemi.intensity = 0.16 + 0.26 * power + amount * 0.55;
    hemi.color.copy(nightSky).lerp(tideSky, amount);
    moon.intensity = 1.5 - power * 0.6;
    bloom.strength = 0.5 + amount * 0.25;
    room.rockers.forEach((l) => (l.rotation.x = damp(l.rotation.x, lightsOn ? -0.55 : 0.55, 30, dt)));

    stoke = Math.max(0, stoke - dt * 0.3);
    room.fireLight.intensity = (6 + Math.sin(elapsed * 11) * 1.1 + Math.sin(elapsed * 23.7) * 0.8 + stoke * 9) * (1 - amount * 0.55);
    room.buttonLight.intensity = 0.5 + Math.sin(elapsed * 3) * 0.3 + (tide !== null ? 1.5 : 0);
    room.capMat.emissiveIntensity = 0.55 + Math.sin(elapsed * 3) * 0.3 + (tide !== null ? 1.2 : 0);
    room.cap.position.y = damp(room.cap.position.y, tide !== null && tide < 0.5 ? 0.008 : 0.035, 25, dt);

    const doorsWanted = manualDoors || (Math.hypot(me.x, me.z + 4) < 2.1 && mode === "walk") || me.z < -4 || tide !== null || (midnightAt !== null && midnightAt < 45);
    const wasDoor = doorK;
    doorK = damp(doorK, doorsWanted ? 1 : 0, 3.5, dt);
    room.leaves.forEach((l) => (l.hinge.rotation.y = l.side * doorK * 1.72));

    for (const f of room.floaters) {
      const a = tide === null ? 0 : smooth(tide, 1 + f.delay, 5 + f.delay) * (1 - smooth(tide, 20 + f.delay * 1.2, 24.5 + f.delay * 1.6));
      const bob = Math.sin(elapsed * 1.1 + f.delay * 5);
      f.obj.position.copy(f.base!);
      f.obj.position.y += a * (f.lift + bob * 0.09);
      f.obj.rotation.set(f.rot!.x + f.spin.x * a * (1 + bob * 0.5), f.rot!.y + f.spin.y * a * (0.6 + Math.sin(elapsed * 0.35 + f.delay) * 0.5), f.rot!.z + f.spin.z * a * (1 + bob * 0.4));
    }

    if (corkT !== null) {
      corkT += dt;
      room.cork.position.set(corkHome.x + corkT * 0.6, corkHome.y + 2.6 * corkT - 2.4 * corkT * corkT, corkHome.z + corkT * 0.35);
      room.cork.rotation.x = corkT * 14;
      room.cork.visible = corkT < 1.25;
      if (corkT > 6) {
        corkT = null;
        room.cork.visible = true;
        room.cork.position.copy(corkHome);
        room.cork.rotation.x = 0;
      }
    }

    room.update(elapsed, dt);
    sparks.update(dt);

    sound.outside = smooth(-me.z, 3, 5);
    sound.nearFire = Math.max(0, 1 - Math.hypot(me.x - 4.6, me.z + 0.3) / 7);
    sound.nearClock = Math.max(0, 1 - Math.hypot(me.x + 4.7, me.z + 2.75) / 4);
    sound.duck = 1 - amount * 0.8;
    sound.update();

    if ((tide !== null && (frameNo & 3) === 0) || Math.abs(wasDoor - doorK) > 0.0005 || Math.abs(wasLight - lightK) > 0.0005 || (corkT !== null && corkT < 1.3)) dirtyShadows = 3;
    if (dirtyShadows > 0) {
      dirtyShadows--;
      renderer.shadowMap.needsUpdate = true;
    }
    renderer.info.reset();
    composer.render();

    hoverClock += dt;
    if (hoverClock > 0.09) {
      hoverClock = 0;
      const name = hoverAt && !drag?.moved && !paused ? actionAt(hoverAt.x, hoverAt.y) : null;
      canvas.style.cursor = name ? "pointer" : drag && drag.moved > 6 ? "grabbing" : "grab";
      events.hover(name ? actions[name].label() : null, hoverAt?.x ?? 0, hoverAt?.y ?? 0);
    }

    // Trade a little sharpness for smoothness on slower machines.
    frames++;
    if (now - since > 2500) {
      const fps = (frames * 1000) / (now - since);
      api.fps = fps;
      // Ignore the first seconds (shader compilation) and one-off stutters.
      slowWindows = fps < 48 && elapsed > 6 && document.visibilityState === "visible" ? slowWindows + 1 : 0;
      if (slowWindows >= 2 && ratio > 0.7) {
        ratio = Math.max(0.7, ratio - 0.15);
        slowWindows = 0;
        resize();
      }
      frames = 0;
      since = now;
    }
  }

  const api = {
    fps: 0,
    enter() {
      entered = true;
      sound.start();
    },
    goTo,
    leave: () => setMode("walk"),
    setPaused(p: boolean) {
      paused = p;
      keys.clear();
    },
    setMuted: (m: boolean) => sound.setMuted(m),
    writeLedger: (entries: string[]) => room.writeLedger(entries),
    celebrate() {
      sound.chime();
      sparks.confetti(new THREE.Vector3(me.x - Math.sin(me.yaw), 2.7, me.z - Math.cos(me.yaw)), 1.6, 250);
    },
    sorry: () => sound.sorry(),
    run: (name: ActionName) => actions[name].run(),
    state: () => ({ ...me, mode, lightsOn, tide, story, fps: api.fps, ratio, calls: renderer.info.render.calls }),
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      sound.close();
      composer.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
  // Compile every shader up front so the first press does not stall.
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => !o.visible && (hidden.push(o), (o.visible = true)));
  renderer.setRenderTarget(composer.readBuffer);
  renderer.compile(scene, camera);
  renderer.setRenderTarget(null);
  hidden.forEach((o) => (o.visible = false));
  frame = requestAnimationFrame(tick);
  return api;
}

export type Engine = ReturnType<typeof createEngine>;
