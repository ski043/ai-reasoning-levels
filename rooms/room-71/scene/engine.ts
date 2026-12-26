import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Sound } from "./audio";
import { Confetti, Fireworks } from "./effects";
import { buildOutside } from "./outside";
import { Action, buildRoom } from "./room";
import { softDot } from "./textures";
import { buildWhale } from "./whale";

export interface HudState {
  secondsToMidnight: number;
  caption: string;
  tooltip: { text: string; x: number; y: number } | null;
  lightsOn: boolean;
  surprise: boolean;
}

const START = -100; // the guest arrives 100 seconds before midnight
const SURPRISE = 32;
const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

export function createEngine(
  host: HTMLElement,
  onHud: (s: HudState) => void,
  onLedger: () => void,
) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, 1, 0.08, 1500);
  camera.rotation.order = "YXZ";

  // a tiny studio of glowing panels, so brass and marble have something to reflect
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = new THREE.Scene();
  studio.add(new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20), new THREE.MeshBasicMaterial({ color: 0x241a1c, side: THREE.BackSide })));
  for (const [color, x, y, z, s] of [[0xffd9a0, 0, 5.8, 0, 7], [0x6f8cff, 9.8, 1, 0, 6], [0xff9a50, -9.8, -1, 3, 4], [0x9fb6ff, 0, 2, -9.8, 5]]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.6, s), new THREE.MeshBasicMaterial({ color }));
    p.position.set(x * 1.25, y * 1.2, z * 1.25);
    studio.add(p);
  }
  scene.environment = pmrem.fromScene(studio, 0.04).texture;

  const room = buildRoom();
  const outside = buildOutside();
  const whale = buildWhale();
  const sound = new Sound();
  const fireworks = new Fireworks((d) => sound.boom(d));
  const confetti = new Confetti();
  whale.group.visible = false;
  scene.add(outside.group, room.group, whale.group, fireworks.group, confetti.mesh);

  /* ---------- lights (a fixed set, only their strength changes) ---------- */
  const hemi = new THREE.HemisphereLight(0xffe8cc, 0x3a2418, 0.6);
  const chandelier = new THREE.PointLight(0xffc983, 20, 16, 1.6);
  chandelier.position.set(0, 2.75, 0);
  chandelier.castShadow = true;
  chandelier.shadow.mapSize.set(1024, 1024);
  chandelier.shadow.bias = -0.004;
  chandelier.shadow.radius = 4;
  const bedLamp = new THREE.PointLight(0xffac55, 5, 8, 1.8);
  bedLamp.position.set(-4.4, 1.2, -3.4);
  const fire = new THREE.PointLight(0xff7a26, 7, 9, 1.8);
  fire.position.set(-4.35, 0.6, 1.55);
  const moon = new THREE.DirectionalLight(0x8fa8ff, 0.5);
  moon.position.set(6, 7, -12);
  const red = new THREE.PointLight(0xff1a2a, 1.2, 3.5, 2);
  red.position.set(2.15, 1.45, -2.3);
  const skyLight = new THREE.PointLight(0x66ccff, 0, 30, 1.2);
  scene.add(hemi, chandelier, bedLamp, fire, moon, red, skyLight);

  // drifting motes of light while gravity is off
  const motes = new Float32Array(600 * 3);
  for (let i = 0; i < 600; i++) motes.set([(Math.random() - 0.5) * 9.6, Math.random() * 3.6, (Math.random() - 0.5) * 7.6], i * 3);
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motes, 3));
  const moteMat = new THREE.PointsMaterial({ map: softDot(), color: 0xffe2a0, size: 0.07, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  scene.add(new THREE.Points(moteGeo, moteMat));

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.24, 0.35, 0.96);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  let useBloom = true;

  /* ---------- state ---------- */
  const player = new THREE.Vector3(0.3, 0, 2.3);
  let yaw = 0.04;
  let pitch = -0.02;
  let lightsOn = true;
  let lightMix = 1;
  let clock = START;
  let surpriseT = -1;
  let doorOpen = 0;
  let doorForced = false;
  let buttonPress = 0;
  let caption = "";
  let captionT = 0;
  let nextFirework = 3;
  let finale = 0;
  let tooltip: HudState["tooltip"] = null;
  let paused = false;

  const say = (text: string, seconds = 4) => {
    caption = text;
    captionT = seconds;
  };

  /* ---------- actions ---------- */
  function toggleLights() {
    lightsOn = !lightsOn;
    sound.switchClick();
    renderer.shadowMap.needsUpdate = true;
    say(lightsOn ? "The lights come back." : "Lights out. Look up.", 3);
  }

  function pressButton() {
    buttonPress = 1;
    sound.button();
    if (surpriseT >= 0) {
      say("Patience. The Old Year is still passing.", 3);
      return;
    }
    surpriseT = 0;
    say("Click. Somewhere above the roof, something very large wakes up.", 4);
  }

  function rewind() {
    clock = -15;
    finale = 0;
    sound.chime();
    say("You wind the clock back. Fifteen seconds to midnight, again.", 4);
  }

  function interact(a: Action) {
    if (a === "switch") toggleLights();
    else if (a === "button") pressButton();
    else if (a === "ledger") onLedger();
    else if (a === "clock") rewind();
    else if (a === "gramophone") say(sound.toggleMusic() ? "The needle drops. A waltz for the last night." : "The record stops.", 3);
    else if (a === "champagne") {
      sound.sparkle();
      say("To the year that was, and whoever sleeps here next.", 4);
    } else if (a === "door") {
      doorForced = !doorForced;
      sound.door();
    }
  }

  /* ---------- input ---------- */
  const keys = new Set<string>();
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let drag: { x: number; y: number; moved: number } | null = null;
  let hover: { x: number; y: number } | null = null;

  function pick(ndc: THREE.Vector2): { action: Action; label: string } | null {
    ray.setFromCamera(ndc, camera);
    ray.far = 7;
    for (const hit of ray.intersectObject(room.group, true)) {
      // look through glass and points to whatever is behind them
      const mesh = hit.object as THREE.Mesh;
      const mat = mesh.material as THREE.Material | undefined;
      if ((hit.object as THREE.Points).isPoints) continue;
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.action) o = o.parent;
      if (o) return o.userData as { action: Action; label: string };
      if (mat?.transparent) continue;
      return null;
    }
    return null;
  }
  const toNdc = (e: PointerEvent) => {
    const r = renderer.domElement.getBoundingClientRect();
    return pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    renderer.domElement.setPointerCapture(e.pointerId);
    renderer.domElement.focus();
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
  };
  const onMove = (e: PointerEvent) => {
    hover = { x: e.clientX, y: e.clientY };
    toNdc(e);
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
    yaw += dx * 0.0042;
    pitch = THREE.MathUtils.clamp(pitch + dy * 0.0036, -1.35, 1.45);
  };
  const onUp = (e: PointerEvent) => {
    if (drag && drag.moved < 8) {
      const hit = pick(toNdc(e));
      if (hit) interact(hit.action);
    }
    drag = null;
  };
  const onLeave = () => (hover = null);
  const onKeyDown = (e: KeyboardEvent) => {
    if (paused || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    keys.add(e.code);
    if (e.code.startsWith("Arrow")) e.preventDefault();
    if (e.repeat) return;
    if (e.code === "KeyE") {
      const hit = pick(new THREE.Vector2(0, 0));
      if (hit) interact(hit.action);
    } else if (e.code === "KeyL") toggleLights();
    else if (e.code === "KeyB") onLedger();
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
  const onBlur = () => keys.clear();
  const el = renderer.domElement;
  el.tabIndex = 0;
  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onUp);
  el.addEventListener("pointerleave", onLeave);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  const resize = () => {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(w, h);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  /* ---------- walking ---------- */
  const walkable = [
    { x0: -4.75, x1: 4.75, z0: -3.75, z1: 3.75 }, // room
    { x0: -0.85, x1: 0.85, z0: -4.75, z1: -3.6 }, // doorway
    { x0: -2.8, x1: 2.8, z0: -6.8, z1: -4.45 }, // balcony
  ];
  const canStand = (x: number, z: number) =>
    walkable.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) &&
    !room.obstacles.some((o) => x > o.x0 - 0.18 && x < o.x1 + 0.18 && z > o.z0 - 0.18 && z < o.z1 + 0.18);

  function walk(dt: number) {
    const k = (...c: string[]) => (c.some((x) => keys.has(x)) ? 1 : 0);
    yaw += (k("ArrowLeft", "KeyQ") - k("ArrowRight")) * dt * 1.9;
    const f = k("KeyW", "ArrowUp") - k("KeyS", "ArrowDown");
    const s = k("KeyD") - k("KeyA");
    if (!f && !s) return;
    const speed = (k("ShiftLeft", "ShiftRight") ? 4.2 : 2.5) * dt / Math.hypot(f, s);
    const dx = (-Math.sin(yaw) * f + Math.cos(yaw) * s) * speed;
    const dz = (-Math.cos(yaw) * f - Math.sin(yaw) * s) * speed;
    if (canStand(player.x + dx, player.z)) player.x += dx;
    if (canStand(player.x, player.z + dz)) player.z += dz;
  }

  /* ---------- midnight ---------- */
  function tickClock(dt: number) {
    const before = clock;
    clock += dt;
    const crossed = (t: number) => before < t && clock >= t;
    if (crossed(-60)) say("One minute left in the year.", 5);
    if (crossed(-30)) say("Thirty seconds. The balcony is the place to be.", 5);
    for (let s = -10; s < 0; s++) if (crossed(s)) sound.tick(s >= -3);
    if (crossed(0)) {
      say("✦ Happy New Year ✦", 9);
      finale = 28;
      confetti.burst();
      for (let i = 0; i < 12; i++) sound.bell(i * 0.85);
    }
    nextFirework -= dt;
    if (finale > 0) {
      finale -= dt;
      if (nextFirework <= 0) {
        fireworks.random(true);
        if (Math.random() < 0.5) fireworks.random(true);
        nextFirework = 0.28;
      }
    } else if (nextFirework <= 0) {
      fireworks.random();
      nextFirework = clock < 0 ? 4 + Math.random() * 5 : 1.6 + Math.random() * 2.5;
    }
  }

  /* ---------- the surprise: gravity lets go and the Old Year swims by ---------- */
  const path = new THREE.CatmullRomCurve3(
    [
      [10, 10, -75], [-14, 9, -34], [-9, 8, -10], [-1, 7.2, 1], [10, 7, 7], [17, 4, -1],
      [13, 3.5, -13], [0, 4.2, -15], [-13, 7, -20], [-8, 16, -45], [10, 45, -90],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  const ahead = new THREE.Vector3();
  const tangent = new THREE.Vector3();

  function surprise(dt: number) {
    if (surpriseT < 0) return { gravity: 0, open: 0, dim: 0 };
    const before = surpriseT;
    surpriseT += dt;
    const t = surpriseT;
    const at = (x: number) => before < x && t >= x;
    if (at(1.2)) {
      sound.whoosh(true);
      say("Gravity has checked out early.", 4);
    }
    if (at(3.5)) {
      sound.whale();
      say("Look up.", 4);
    }
    if (at(9)) say("The Old Year. It passes this room once, to say goodbye.", 6);
    if (at(12)) sound.whale();
    if (at(16)) {
      sound.sparkle();
      say("It blows you a farewell.", 4);
      for (let i = 0; i < 7; i++) fireworks.launch((Math.random() - 0.5) * 34, 17 + Math.random() * 14, -12 - Math.random() * 26, 9, 0.5 + i * 0.22);
    }
    if (at(20)) {
      sound.whale();
      confetti.burst();
    }
    if (at(24.5)) sound.whoosh(false);
    if (at(28.6)) sound.thud();

    const gravity = smooth(1.2, 5, t) * (1 - smooth(24.5, 28.6, t));
    const open = smooth(1.8, 5.5, t) * (1 - smooth(26, 30, t));
    const dim = smooth(0, 1, t) * (1 - smooth(28, SURPRISE, t));

    whale.group.visible = t > 2.5 && t < 27;
    if (whale.group.visible) {
      const u = THREE.MathUtils.clamp((t - 2.5) / 24.5, 0, 1);
      path.getPointAt(u, whale.group.position);
      path.getTangentAt(u, tangent);
      ahead.copy(whale.group.position).add(tangent);
      whale.group.lookAt(ahead);
      whale.group.rotateY(-Math.PI / 2); // the model's nose is +X
      whale.group.scale.setScalar(0.72);
      whale.uniforms.uFade.value = smooth(2.5, 4, t) * (1 - smooth(24, 27, t));
      (whale.dust.material as THREE.PointsMaterial).opacity = whale.uniforms.uFade.value;
      skyLight.position.copy(whale.group.position);
      skyLight.position.y -= 2.5;
    }
    if (t >= SURPRISE) {
      surpriseT = -1;
      whale.group.visible = false;
      renderer.shadowMap.needsUpdate = true;
      say("The room is exactly as it was. Nearly. You can press it again.", 5);
      return { gravity: 0, open: 0, dim: 0 };
    }
    return { gravity, open, dim };
  }

  /* ---------- loop ---------- */
  let raf = 0;
  let last = performance.now();
  let time = 0;
  let frames = 0;
  let spent = 0;
  let hudTimer = 0;
  let wasFloating = false;

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const real = (now - last) / 1000;
    last = now;
    const dt = Math.min(real, 0.05);
    time += dt;

    // lower the quality once or twice if this machine struggles
    if (time > 3 && real < 0.25) {
      spent += real;
      if (++frames === 120) {
        if (spent / frames > 1 / 45) {
          if (pixelRatio > 1) {
            pixelRatio = 1;
            resize();
          } else if (useBloom) useBloom = false;
          else if (pixelRatio > 0.7) {
            pixelRatio = 0.7;
            resize();
          }
        }
        frames = spent = 0;
      }
    }

    if (!paused) walk(dt);
    tickClock(Math.min(real, 1));
    const { gravity, open, dim } = surprise(dt);

    // doors open as you approach
    const near = Math.abs(player.x) < 1.8 && player.z < -2.4;
    const want = near || player.z < -4 || doorForced ? 1 : 0;
    if (want !== Math.round(doorOpen) && Math.abs(want - doorOpen) === 1) sound.door();
    const prevDoor = doorOpen;
    doorOpen = THREE.MathUtils.clamp(doorOpen + (want ? dt : -dt) * 1.4, 0, 1);
    for (const d of room.doors) d.hinge.rotation.y = -d.side * smooth(0, 1, doorOpen) * 1.65;

    lightMix += ((lightsOn ? 1 : 0) - lightMix) * Math.min(1, dt * 9);
    const lit = lightMix * (1 - dim * 0.8);
    hemi.intensity = 0.2 + 0.45 * lit + dim * 0.1;
    chandelier.intensity = 20 * lit;
    bedLamp.intensity = 5 * lit;
    scene.environmentIntensity = 0.12 + 0.6 * lit;
    room.bulb.emissiveIntensity = 0.05 + 1.0 * lit;
    room.shade.emissiveIntensity = 0.03 + 1.1 * lit;
    room.glow.opacity = (1 - lightMix) * 0.95;
    moon.intensity = 0.45 + (1 - lightMix) * 0.35;
    fire.intensity = 7 + Math.sin(time * 11) * 0.8 + Math.sin(time * 27) * 0.6 + (1 - lightMix) * 2;
    red.intensity = 0.8 + Math.sin(time * 2.6) * 0.5 + (surpriseT >= 0 ? 1.5 : 0);
    room.redMat.emissiveIntensity = surpriseT >= 0 ? 1.6 : 0.55 + Math.sin(time * 2.6) * 0.3;
    skyLight.intensity = whale.group.visible ? 60 * whale.uniforms.uFade.value : 0;

    buttonPress = Math.max(0, buttonPress - dt * 2);
    room.button.position.y = -0.045 * Math.sin(Math.min(1, buttonPress * 1.4) * Math.PI);
    room.rocker.rotation.x = lightsOn ? -0.22 : 0.22;
    room.pendulum.rotation.z = Math.sin(clock * Math.PI) * 0.17;
    if (sound.musicOn) room.record.rotation.y -= dt * 3.5;

    for (const f of room.floaters) {
      const bob = Math.sin(time * 0.9 + f.phase);
      f.obj.position.y = f.base.y + gravity * (f.lift + bob * 0.18);
      f.obj.position.x = f.base.x + gravity * Math.sin(time * 0.37 + f.phase) * 0.12;
      f.obj.rotation.set(
        f.rot.x + gravity * Math.sin(time * 0.6 + f.phase) * f.tilt,
        f.rot.y + gravity * Math.sin(time * 0.31 + f.phase * 2) * f.tilt * 1.4,
        f.rot.z + gravity * Math.cos(time * 0.47 + f.phase) * f.tilt,
      );
    }
    for (const leaf of room.leaves) leaf.obj.position.x = leaf.side * open * 5.4;
    room.chandelier.position.y = open * 2.6;
    moteMat.opacity = gravity * 0.9;
    for (let i = 0; i < 600 && gravity > 0; i++) motes[i * 3 + 1] = (motes[i * 3 + 1] + dt * (0.1 + (i % 9) * 0.03)) % 3.8;
    if (gravity > 0) moteGeo.attributes.position.needsUpdate = true;

    // shadows are only redrawn while something moves
    const floating = gravity > 0 || open > 0;
    if ((floating && Math.floor(time * 20) !== Math.floor((time - dt) * 20)) || prevDoor !== doorOpen || (wasFloating && !floating))
      renderer.shadowMap.needsUpdate = true;
    wasFloating = floating;

    fireworks.update(dt);
    confetti.update(dt);
    outside.uniforms.uTime.value = time;
    outside.uniforms.uAurora.value = Math.max(dim, (1 - lightMix) * 0.25);
    outside.uniforms.uFlash.value = fireworks.flash;
    outside.uniforms.uFlashColor.value.copy(fireworks.flashColor);
    outside.setClock(clock);
    room.setClock(clock);
    room.fireUniforms.uTime.value = time;
    whale.uniforms.uTime.value = time;

    const outdoors = player.z < -4.1 ? 1 : Math.max(doorOpen * 0.4, open * 0.6);
    sound.setWind(outdoors);

    const eye = 1.62 + gravity * (0.55 + Math.sin(time * 0.8) * 0.12);
    camera.position.set(player.x, eye, player.z);
    camera.rotation.set(pitch, yaw, gravity * Math.sin(time * 0.45) * 0.025);

    captionT -= dt;
    if (captionT <= 0) caption = "";

    if (useBloom) composer.render();
    else renderer.render(scene, camera);

    hudTimer -= dt;
    if (hudTimer <= 0) {
      hudTimer = 0.1;
      tooltip = null;
      if (hover && !drag && !paused) {
        const hit = pick(pointer);
        const r = renderer.domElement.getBoundingClientRect();
        if (hit) tooltip = { text: hit.label, x: hover.x - r.left, y: hover.y - r.top };
      }
      el.style.cursor = drag ? "grabbing" : tooltip ? "pointer" : "grab";
      onHud({ secondsToMidnight: -clock, caption, tooltip, lightsOn, surprise: surpriseT >= 0 });
    }
  }
  raf = requestAnimationFrame(frame);

  const api = {
    sound,
    toggleLights,
    pressButton,
    rewind,
    setPaused(p: boolean) {
      paused = p;
      if (p) keys.clear();
    },
    enter() {
      sound.start();
      say("Room 71. The year has a hundred seconds left.", 6);
      clock = START;
      el.focus();
    },
    /** for tests */
    debug: {
      renderer,
      set(x: number, z: number, y: number, p: number) {
        player.set(x, 0, z);
        yaw = y;
        pitch = p;
      },
      clock: (s: number) => (clock = s),
      position: () => player.toArray(),
      state: () => ({ lightsOn, surpriseT, clock, doorOpen, useBloom, pixelRatio }),
    },
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      sound.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
  return api;
}
export type Engine = ReturnType<typeof createEngine>;
