/** Loads the room, runs it, and tells the page around it what the guest is doing. */
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { paintArtwork, type HouseNews } from "./artwork";
import { createAudio } from "./audio";
import { createControls, type ViewName } from "./controls";
import { todayUtc } from "./dates";
import { createHill, type HillData } from "./hill";
import { createInterior, type HotspotId } from "./interior";
import { createMaterials } from "./materials";
import { createPost, type PostSettings } from "./post";
import { createSea } from "./sea";
import { createUniforms, damp, PORTHOLE, SKYLIGHT } from "./shared";
import { SURFACES, type Surface } from "./surfaces";
import { createWake, lampsOff, lampsOn } from "./wake";

export type RoomEvent =
  | { type: "progress"; value: number }
  | { type: "ready" }
  | { type: "hover"; label: string | null; x: number; y: number }
  | { type: "open"; what: HotspotId }
  | { type: "say"; line: string | null }
  | { type: "lamps"; on: boolean }
  | { type: "wake"; active: boolean }
  | { type: "music"; playing: boolean };

export type News = Omit<HouseNews, "woken">;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function remembered(key: string) {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}
function remember(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // a sandboxed frame may refuse storage; the count then lasts until reload
  }
}

export async function createRoom(canvas: HTMLCanvasElement, emit: (event: RoomEvent) => void, signal: AbortSignal) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = true;

  let loaded = 0;
  const STAGES = 8 + Object.keys(SURFACES).length / 4;
  const step = () => emit({ type: "progress", value: Math.min(1, ++loaded / STAGES) });
  const checkpoint = () => {
    if (signal.aborted) {
      renderer.dispose();
      throw new DOMException("closed", "AbortError");
    }
  };

  // --- fetch --------------------------------------------------------------
  const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const textureLoader = new THREE.TextureLoader();
  const json = async <T>(url: string): Promise<T> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.json() as Promise<T>;
  };
  const done = <T>(promise: Promise<T>) => promise.then((value) => (step(), value));
  const lightmap = async (url: string) => {
    const texture = await textureLoader.loadAsync(url);
    texture.flipY = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    return texture;
  };
  const [roomGltf, creatureGltf, lamps, sea_, scales, hillData] = await Promise.all([
    done(gltfLoader.loadAsync("/room/room.glb") as Promise<GLTF>),
    done(gltfLoader.loadAsync("/room/creature.glb") as Promise<GLTF>),
    done(lightmap("/room/light-lamps.webp")),
    done(lightmap("/room/light-sea.webp")),
    done(json<{ lampsScale: number; seaScale: number }>("/room/room.json")),
    done(json<HillData>("/room/creature.json")),
  ]);
  checkpoint();

  // --- paint --------------------------------------------------------------
  const surfaces: Record<string, Surface> = {};
  let painted = 0;
  for (const [name, paint] of Object.entries(SURFACES)) {
    surfaces[name] = paint();
    if (++painted % 4 === 0) {
      step();
      await nextFrame();
      checkpoint();
    }
  }
  const art = paintArtwork(todayUtc());
  art.maps.ceiling.repeat.set(1 / 8.6, -1 / 7.4);
  art.maps.ceiling.offset.set(0, 1 / 7.4);
  art.ceilingGlow.repeat.copy(art.maps.ceiling.repeat);
  art.ceilingGlow.offset.copy(art.maps.ceiling.offset);
  step();
  await nextFrame();
  checkpoint();

  // --- build --------------------------------------------------------------
  const uniforms = createUniforms();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.06, 400);
  const reflection: { value: THREE.CubeTexture | null } = { value: null };
  const materials = createMaterials(uniforms, surfaces, art, { lamps, sea: sea_, ...scales });
  const interior = createInterior(roomGltf, materials, uniforms, reflection);
  const hill = createHill(creatureGltf, hillData, uniforms);
  const sea = createSea(hill, uniforms);
  interior.whisper.map = art.whisper;
  scene.add(interior.group, hill.group, sea.group);
  materials.update(0);
  step();
  await nextFrame();
  checkpoint();

  // --- reflections: the room as seen from its own middle --------------------
  const pmrem = new THREE.PMREMGenerator(renderer);
  const cube = () => new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
  const cubeOn = cube();
  const cubeOff = cube();
  function capture(target: THREE.WebGLCubeRenderTarget, level: number) {
    uniforms.uLamps.value = level;
    uniforms.uFlood.value = level ? 1 : 0.1;
    materials.update(0);
    for (const pane of interior.glass) pane.visible = false;
    const cubeCamera = new THREE.CubeCamera(0.1, 300, target);
    cubeCamera.position.set(0.2, 2.0, -0.3);
    cubeCamera.update(renderer, scene);
    for (const pane of interior.glass) pane.visible = true;
    return pmrem.fromCubemap(target.texture);
  }
  // twice, so that brass can mirror other brass
  const rough = capture(cubeOn, 1);
  scene.environment = rough.texture;
  const envOn = capture(cubeOn, 1);
  scene.environment = envOn.texture;
  const envOff = capture(cubeOff, 0);
  rough.dispose();
  reflection.value = cubeOn.texture;
  uniforms.uLamps.value = 1;
  uniforms.uFlood.value = 1;
  step();
  await nextFrame();
  checkpoint();

  // --- the rest -------------------------------------------------------------
  const post = createPost(renderer, uniforms);
  const audio = createAudio();
  let woken = remembered("room13.woken");
  let news: News = { today: todayUtc(), price: 0, nights: [], bookings: [] };
  const redraw = () => art.update({ ...news, woken });
  redraw();

  let switchOn = true;
  let switchedAt = -10;
  let time = 0;
  let exposure = 1.4;
  let flood = 1;
  let bio = 0.2;
  let fade = 0;
  let watched = false;
  let wakeWasActive = false;

  const wake = createWake(
    audio,
    (line) => emit({ type: "say", line }),
    () => {
      woken++;
      remember("room13.woken", woken);
      redraw();
      emit({ type: "wake", active: false });
    },
  );

  function toggleLamps() {
    switchOn = !switchOn;
    switchedAt = time;
    audio.start();
    audio.lampSwitch(switchOn);
    emit({ type: "lamps", on: switchOn });
  }

  function pressButton() {
    audio.start();
    if (!wake.start()) {
      emit({ type: "say", line: "Once is enough while she’s up." });
      return;
    }
    watched = false;
    emit({ type: "wake", active: true });
  }

  const note = (what: HotspotId) => emit({ type: "open", what });
  const ACTIONS: Partial<Record<HotspotId, () => void>> = {
    switch: toggleLamps,
    button: pressButton,
    ledger: () => {
      audio.page();
      controls.view("desk");
      note("ledger");
    },
    bell: () => {
      audio.bell();
      note("bell");
    },
    tidecal: () => {
      controls.view("tidecal");
      note("tidecal");
    },
    slate: () => {
      controls.view("south");
      note("slate");
    },
    gramophone: () => {
      const playing = audio.toggleMusic();
      emit({ type: "music", playing });
    },
    bed: () => {
      controls.view("bed");
      note("bed");
    },
    seat: () => controls.view("seat"),
    window: () => controls.view("window"),
    chandelier: () => {
      interior.nudge(0.22, 0.14);
      note("chandelier");
    },
  };

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function pick(x: number, y: number) {
    const box = canvas.getBoundingClientRect();
    pointer.set(((x - box.left) / box.width) * 2 - 1, -((y - box.top) / box.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    return raycaster.intersectObjects(interior.hotspots, false)[0]?.object;
  }
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const spot = new THREE.Vector3();
  let hovering: string | null = null;

  const controls = createControls(camera, canvas, {
    click(x, y) {
      audio.start();
      const target = pick(x, y);
      const id = target?.userData.id as HotspotId | undefined;
      // whatever happens next may move the view, so the label under the pointer goes
      this.leave();
      if (id) {
        const action = ACTIONS[id];
        if (action) action();
        else note(id);
      } else if (raycaster.ray.intersectPlane(floor, spot)) {
        controls.walk(spot.x, spot.z);
      }
    },
    hover(x, y) {
      const target = pick(x, y);
      const label = (target?.userData.label as string | undefined) ?? null;
      canvas.style.cursor = label ? "pointer" : "";
      if (label || hovering) emit({ type: "hover", label, x, y });
      hovering = label;
    },
    leave() {
      if (hovering) emit({ type: "hover", label: null, x: 0, y: 0 });
      hovering = null;
    },
    moved() {
      watched = true;
    },
  });
  controls.onStep(() => audio.step());

  // --- size and quality -----------------------------------------------------
  let quality = 1;
  let pixelHeight = 720;
  // while a panel covers the right side, the picture's centre moves left of it
  let inset = 0;
  let wantedInset = 0;
  function offset() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const covered = Math.min(inset, width * 0.5);
    if (covered < 1) camera.clearViewOffset();
    else camera.setViewOffset(width, height, covered / 2, 0, width, height);
  }
  function resize() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const budget = Math.sqrt(2_900_000 / (width * height));
    const ratio = Math.max(0.5, Math.min(window.devicePixelRatio || 1, 2, budget) * quality);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    offset();
    camera.updateProjectionMatrix();
    const w = Math.round(width * ratio);
    pixelHeight = Math.round(height * ratio);
    post.setSize(w, pixelHeight);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  // compile everything now, so that nothing stutters when first seen
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if (!o.visible) {
      hidden.push(o);
      o.visible = true;
    }
  });
  await renderer.compileAsync(scene, camera);
  for (const o of hidden) o.visible = false;
  step();
  checkpoint();

  const settings: PostSettings = {
    rayColour: new THREE.Color(),
    raySource: new THREE.Vector3(),
    sky: 0.02,
    bloom: 0.05,
    fade: 0,
    tint: new THREE.Color(1, 1, 1),
  };
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const openings = [
    new THREE.Sphere(new THREE.Vector3(PORTHOLE.x, PORTHOLE.y, PORTHOLE.glass), PORTHOLE.r + 0.3),
    new THREE.Sphere(new THREE.Vector3(SKYLIGHT.x, SKYLIGHT.y + 0.2, SKYLIGHT.z), SKYLIGHT.r + 0.2),
  ];
  const shake = new THREE.Vector3();
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const stats = { frames: 0, total: 0, fps: 0, settled: 0 };
  let last = performance.now();
  let handle = 0;

  function frame(now: number) {
    handle = requestAnimationFrame(frame);
    const elapsed = (now - last) / 1000;
    last = now;
    const dt = Math.min(0.05, Math.max(0, elapsed));
    time += dt;
    uniforms.uTime.value = time;

    // keep the picture fluid on slower machines
    if (elapsed > 0 && elapsed < 0.25) {
      stats.frames++;
      stats.total += elapsed;
      if (stats.total > 1.5) {
        stats.fps = stats.frames / stats.total;
        stats.settled++;
        if (stats.fps < 46 && quality > 0.55 && stats.settled > 1) {
          quality *= 0.85;
          resize();
        } else if (stats.fps > 58 && quality < 1 && stats.settled % 4 === 0) {
          quality = Math.min(1, quality * 1.1);
          resize();
        }
        stats.frames = stats.total = 0;
      }
    }

    controls.update(dt, time);
    if (inset !== wantedInset) {
      inset = Math.abs(wantedInset - inset) < 1 ? wantedInset : damp(inset, wantedInset, 7, dt);
      offset();
    }
    const w = wake.update(dt, time);
    if (wakeWasActive && !w.active) switchedAt = -10;
    wakeWasActive = w.active;

    // the lamps: the switch, unless she is up
    const since = time - switchedAt;
    const byHand = switchOn ? (since < 0.6 ? lampsOn(since) : 1) : since < 0.55 ? lampsOff(since) : 0;
    // (a switch that is off stays off, whatever she does)
    const level = w.lamps === null ? byHand : Math.min(w.lamps, byHand);
    uniforms.uLamps.value = level;
    flood = damp(flood, switchOn ? 1 : 0.07, 3, dt);
    uniforms.uFlood.value = w.flood ?? flood;
    bio = damp(bio, (switchOn && !w.active ? 0.2 : 0.8) + w.bio * 0.2, 1.4, dt);
    uniforms.uBio.value = bio;
    uniforms.uSeaGain.value = w.seaGain;
    uniforms.uEyeMix.value = w.eyeMix;
    uniforms.uEyeLight.value = w.eyeLight;
    uniforms.uWave.value = w.wave;
    uniforms.uSway.value = 1 + w.stir * 2.6;

    interior.update(dt, time, { lampsOn: switchOn, capDown: w.capDown, domeOpen: w.domeOpen, music: audio.music && !w.active, rumble: w.rumble });
    hill.update(dt, time, {
      rise: w.rise,
      openness: w.openness,
      lookAt: w.lookAt ?? camera.position,
      pupil: w.pupil,
      shine: w.shine,
      camera,
      pixelHeight,
    });
    sea.update(time, { flee: w.flee, stir: w.stir, camera, pixelHeight });
    materials.update(time);
    audio.update();

    const environment = level > 0.5 ? envOn.texture : envOff.texture;
    if (scene.environment !== environment) scene.environment = environment;
    interior.whisper.color.setScalar(Math.max(0, 1 - level * 2) * (w.active ? 0.25 : 0.85));

    // eyes adjust to the dark, slowly; to light, quickly
    const wanted = level > 0.5 ? 1.4 : w.eyeLight > 0.1 ? 1.1 : 2;
    exposure = damp(exposure, wanted, wanted > exposure ? 0.9 : 5, dt);
    renderer.toneMappingExposure = exposure;

    // the guest is turned to the window for the moment that matters
    if (w.watch && !watched && controls.idle() > 1.4) {
      watched = true;
      controls.view("witness", 2.6);
    }

    camera.updateMatrixWorld();
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection);
    const outside = openings.some((opening) => frustum.intersectsSphere(opening));
    hill.group.visible = outside;
    sea.group.visible = outside;

    const rumble = still.matches ? 0 : w.rumble;
    const tremor = rumble * 0.016;
    shake.set(Math.sin(time * 43) + Math.sin(time * 71), Math.sin(time * 59) * 1.3, Math.sin(time * 37)).multiplyScalar(tremor);
    camera.position.add(shake);
    camera.rotation.z = Math.sin(time * 31) * rumble * 0.0035;
    camera.updateMatrixWorld();

    fade = Math.min(1, fade + dt * 0.8);
    const open = w.eyeLight;
    if (open > 0.001) {
      settings.raySource.copy(hill.eyeWorld).z += 1.6;
      settings.rayColour.copy(uniforms.uEyeColor.value).multiplyScalar(0.008 + open * 0.042);
    } else {
      settings.raySource.set(1.2, 5.6, -11);
      settings.rayColour.setRGB(0.22, 0.62, 0.85).multiplyScalar((level > 0.5 ? 0.017 : 0.06) * uniforms.uFlood.value + 0.012);
    }
    settings.sky = level > 0.5 ? 0.02 : 0.055;
    settings.bloom = 0.055 + open * 0.012;
    settings.fade = fade * fade;
    post.render(scene, camera, settings);
    camera.position.sub(shake);
  }
  handle = requestAnimationFrame(frame);
  emit({ type: "ready" });

  const lost = (e: Event) => e.preventDefault();
  canvas.addEventListener("webglcontextlost", lost);

  const room = {
    enter() {
      audio.start();
    },
    toggleLamps,
    pressButton,
    goTo(view: ViewName) {
      controls.view(view);
    },
    toggleMusic() {
      emit({ type: "music", playing: audio.toggleMusic() });
    },
    setMuted(muted: boolean) {
      audio.setMuted(muted);
    },
    setNews(next: News) {
      news = next;
      redraw();
    },
    /** How many CSS pixels of the right side are covered by a panel. */
    setInset(pixels: number) {
      wantedInset = pixels;
    },
    /** A booking was made (or refused): let the room say so. */
    answer(good: boolean) {
      audio.chime(good);
    },
    stats: () => ({ fps: stats.fps, quality, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, pixelHeight, time }),
    dispose() {
      cancelAnimationFrame(handle);
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      controls.dispose();
      wake.stop();
      audio.dispose();
      interior.dispose();
      hill.dispose();
      sea.dispose();
      materials.dispose();
      post.dispose();
      pmrem.dispose();
      envOn.dispose();
      envOff.dispose();
      cubeOn.dispose();
      cubeOff.dispose();
      renderer.dispose();
    },
  };
  return room;
}

export type Room = Awaited<ReturnType<typeof createRoom>>;
