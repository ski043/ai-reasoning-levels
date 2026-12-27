import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { createAudio } from "./audio";
import { createConfetti, createDroplets, createFire, createFireworks, type Burst } from "./effects";
import { createMaterials, loadBake, type Bake, type Materials } from "./materials";
import { createSky, createSnow, createTown, pointsMaterial } from "./outside";
import { canvasTexture, dot, engraving, seeded } from "./textures";
import { createWhale } from "./whale";

export type PlaceId = "clock" | "balcony" | "button" | "ledger" | "fire" | "bed";

export interface RoomEvents {
  onReady(): void;
  onError(message: string): void;
  onClock(label: string, secondsToMidnight: number): void;
  onHover(label: string | null, x: number, y: number): void;
  onToast(message: string): void;
  onLedger(): void;
  onLights(on: boolean): void;
  onBanner(text: string | null): void;
  onZoom(zoomed: boolean): void;
  onSurprise(running: boolean): void;
  /** False while the graphics card has taken the picture away. */
  onPicture(visible: boolean): void;
}

interface Manifest {
  solids: [number, number, number, number][];
  anchors: Record<string, number[]> & { fairy: number[][] };
  lightmaps: Record<string, number>;
}

const EYE = 1.62;
const SURPRISE_LENGTH = 40;
const START_SECONDS = -105; // 23:58:15
const smooth = (a: number, b: number, t: number) => THREE.MathUtils.smoothstep(t, a, b);

// Where a guest can stand (x0, z0, x1, z1), already allowing for their own width.
const WALKABLE: [number, number, number, number][] = [
  [-4.26, -3.36, 4.26, 3.36],
  [4.0, -1.66, 5.5, -0.14], // through the doors
  [5.08, -5.36, 6.72, 1.66], // balcony, east side
  [-3.14, -5.36, 6.72, -4.2], // balcony, under the clock
];
const DOOR_LEAVES: [number, number, number, number][] = [
  [4.86, -2.12, 5.86, -1.86],
  [4.86, 0.06, 5.86, 0.32],
];

const PLACES: Record<PlaceId, { pos: [number, number, number]; look: [number, number, number] }> = {
  clock: { pos: [0, EYE, 0.9], look: [0, 2.25, -3.6] },
  balcony: { pos: [6.3, EYE, -3.6], look: [-2, -3.4, -26] },
  button: { pos: [1.55, EYE, -0.35], look: [1.55, 1.0, -1.3] },
  ledger: { pos: [-2.55, EYE, -1.7], look: [-3.45, 0.8, -2.7] },
  fire: { pos: [-1.55, EYE, -0.45], look: [-4.2, 0.9, -0.6] },
  bed: { pos: [1.9, 1.15, 2.95], look: [0.2, 2.5, -3.6] },
};

export function createRoom(canvas: HTMLCanvasElement, events: RoomEvents) {
  const audio = createAudio();
  let disposed = false;
  const cleanups: (() => void)[] = [];

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pixelRatio);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(68, 1, 0.05, 1200);
  camera.rotation.order = "YXZ";

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.5, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ------------------------------------------------------------ state */
  const player = { x: -1, z: 2.55, yaw: -0.15, pitch: 0.04, eye: EYE };
  let entered = false;
  let lampsOn = true;
  let lampLevel = 1;
  let worldSeconds = START_SECONDS;
  let midnightPassed = false;
  let surprise = -1;
  let gramophoneOn = false;
  let zoomed: null | { x: number; z: number; yaw: number; pitch: number; eye: number } = null;
  let glide: null | { from: number[]; to: number[]; t: number; duration: number } = null;
  let walkTo: { x: number; z: number } | null = null;
  const keys = new Set<string>();
  const schedule: { at: number; run: () => void }[] = [];
  let elapsed = 0;
  const after = (seconds: number, run: () => void) => schedule.push({ at: elapsed + seconds, run });

  let update: (dt: number) => void = () => {};
  let refreshEnvironment = () => {};

  /* ------------------------------------------------------------ building the world */
  async function load() {
    const manifest: Manifest = await fetch("/room/room.json").then((r) => {
      if (!r.ok) throw new Error("room.json is missing");
      return r.json();
    });
    const [bake, gltf] = await Promise.all([
      loadBake(manifest.lightmaps),
      new GLTFLoader().loadAsync("/room/room.glb"),
    ]);
    if (disposed) return;
    const anchors = manifest.anchors;
    const at = (name: string) => new THREE.Vector3(...(anchors[name] as [number, number, number]));
    const materials: Materials = createMaterials(bake, anchors.rug_size, anchors.rug);
    build(manifest, bake, materials, gltf.scene, at);
  }

  function build(
    manifest: Manifest,
    bake: Bake,
    materials: Materials,
    model: THREE.Group,
    at: (name: string) => THREE.Vector3,
  ) {
    const anchors = manifest.anchors;
    const parts = new Map<string, THREE.Object3D>();
    for (const child of [...model.children]) {
      parts.set(child.name, child);
      const baked = child.name === "room";
      child.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        const name = (mesh.material as THREE.Material).name;
        mesh.material = baked ? materials.baked(name) : materials.moving(name);
        if (baked) mesh.frustumCulled = false;
      });
    }
    scene.add(model);

    /* ---- outdoors ---- */
    const moonDir = at("moon_dir").normalize();
    const sky = createSky(moonDir);
    const town = createTown(moonDir);
    const snow = createSnow();
    scene.add(sky.mesh, town.group, snow.points);

    /* ---- lights for the things that move (the room itself is pre-lit) ---- */
    const lamps: { light: THREE.PointLight; power: number }[] = [];
    const point = (p: THREE.Vector3, color: number, power: number, distance = 9) => {
      const light = new THREE.PointLight(color, power, distance, 2);
      light.position.copy(p);
      scene.add(light);
      return light;
    };
    const lamp = (name: string, power: number, color = 0xffa858) => lamps.push({ light: point(at(name), color, power), power });
    lamp("orrery", 13, 0xffb873);
    lamp("lamp_floor", 5);
    lamp("lamp_desk", 1.6);
    lamp("lamp_bed1", 2.6);
    lamp("lamp_sconce0", 2.4);
    lamp("lamp_sconce1", 2.4);
    const fireLight = point(at("fire").add(new THREE.Vector3(0.55, 0.35, 0)), 0xff7a2a, 7);
    const ambient = new THREE.HemisphereLight(0x8391c8, 0x2a1a12, 0.35);
    const moonLight = new THREE.DirectionalLight(0x8fa8ff, 0.5);
    moonLight.position.copy(moonDir).multiplyScalar(10);
    scene.add(ambient, moonLight);

    /* ---- fire, fireworks, confetti ---- */
    const fire = createFire(at("fire"));
    scene.add(fire.group);
    const yearNow = new Date();
    const year = String(yearNow.getUTCFullYear() + (yearNow.getUTCMonth() >= 6 ? 1 : 0));
    const fireworks = createFireworks(
      year,
      (where, kind) => entered && surprise < 0 && audio.boom(where.distanceTo(camera.position), kind === "crackle" || kind === "willow"),
      () => entered && Math.random() < 0.5 && audio.whistle(),
    );
    const confetti = createConfetti();
    const droplets = createDroplets();
    const whale = createWhale();
    scene.add(fireworks.points, confetti.mesh, droplets.mesh, whale.root);

    const KINDS: Burst[] = ["peony", "peony", "willow", "ring", "crackle", "peony", "heart"];
    const skyPoint = () => {
      // mostly where the great clock looks, sometimes beyond the balcony
      if (Math.random() < 0.75) return new THREE.Vector3((Math.random() - 0.5) * 56, 1 + Math.random() * 17, -62 - Math.random() * 34);
      return new THREE.Vector3(62 + Math.random() * 30, 2 + Math.random() * 18, (Math.random() - 0.7) * 60);
    };
    const rocket = (kind?: Burst, to = skyPoint()) => fireworks.launch(to, kind ?? KINDS[Math.floor(Math.random() * KINDS.length)]);

    /* ---- fairy lights and lanterns ---- */
    const fairyPoints = anchors.fairy;
    const fairy = new THREE.InstancedMesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial(), fairyPoints.length);
    const colors = [0xffb347, 0xffd98a, 0xff7a59, 0xffe9b8];
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    fairyPoints.forEach((p, i) => {
      fairy.setMatrixAt(i, m.makeTranslation(p[0], p[1], p[2]));
      fairy.setColorAt(i, c.setHex(colors[i % colors.length]).multiplyScalar(4));
    });
    scene.add(fairy);
    const lanternGlass = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.6, 0.9) });
    for (const name of ["lantern0", "lantern1"]) {
      parts.get(name)?.traverse((n) => {
        if ((n as THREE.Mesh).isMesh) (n as THREE.Mesh).material = lanternGlass;
      });
    }

    /* ---- the face of the great clock glows a little ---- */
    const dialGlow = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 1.84, 96),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.72, 0.38), transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }),
    );
    dialGlow.position.set(0, at("clock").y, at("clock").z - 0.015);
    scene.add(dialGlow);

    /* ---- signs ---- */
    const sign = (text: string, w: number, h: number, position: THREE.Vector3, turn = 0) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshStandardMaterial({ map: engraving(text), metalness: 0.5, roughness: 0.4, emissive: 0x6a5530, emissiveMap: engraving(text) }),
      );
      mesh.position.copy(position);
      mesh.rotation.y = turn;
      scene.add(mesh);
      return mesh;
    };
    sign("DO NOT PRESS\nunless you mean it", 0.284, 0.094, at("button_plate").add(new THREE.Vector3(0, 0, 0.001)));
    sign("73\nthe last minute", 0.3, 0.1, at("door").add(new THREE.Vector3(0, 0.62, -0.005)), Math.PI);

    /* ---- the register on the desk shows who is really booked ---- */
    const ledger = parts.get("ledger")!;
    const pageCanvas = document.createElement("canvas");
    pageCanvas.width = 1024;
    pageCanvas.height = 704;
    const pageTexture = new THREE.CanvasTexture(pageCanvas);
    pageTexture.colorSpace = THREE.SRGBColorSpace;
    pageTexture.anisotropy = 8;
    const drawRegister = (lines: string[]) => {
      const g = pageCanvas.getContext("2d")!;
      g.fillStyle = "#b9a57c";
      g.fillRect(0, 0, 1024, 704);
      const shadow = g.createLinearGradient(440, 0, 584, 0);
      shadow.addColorStop(0, "rgba(90,60,20,0)");
      shadow.addColorStop(0.5, "rgba(90,60,20,0.4)");
      shadow.addColorStop(1, "rgba(90,60,20,0)");
      g.fillStyle = shadow;
      g.fillRect(440, 0, 144, 704);
      g.fillStyle = "#1c0f04";
      g.textAlign = "center";
      g.font = "italic 76px Didot, 'Bodoni 72', Georgia, serif";
      g.fillText("Room 73", 256, 110);
      g.font = "36px Didot, Georgia, serif";
      g.fillText("— guest register —", 256, 170);
      g.fillText("Open me to reserve a night", 256, 610);
      g.strokeStyle = "rgba(90,60,30,0.35)";
      for (let y = 220; y < 560; y += 56) {
        for (const x of [60, 560]) {
          g.beginPath();
          g.moveTo(x, y + 12);
          g.lineTo(x + 400, y + 12);
          g.stroke();
        }
      }
      g.textAlign = "left";
      g.font = "italic 40px 'Snell Roundhand', 'Apple Chancery', Didot, cursive";
      g.fillStyle = "#0c1440";
      lines.slice(0, 12).forEach((line, i) => g.fillText(line.slice(0, 30), i < 6 ? 70 : 570, 220 + (i % 6) * 56, 390));
      g.fillStyle = "#3a2410";
      g.font = "30px Didot, Georgia, serif";
      g.fillText(lines.length ? "" : "No names yet. Be the first.", 600, 140);
      pageTexture.needsUpdate = true;
    };
    drawRegister([]);
    ledger.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || (mesh.material as THREE.Material).name !== "paper") return;
      const geo = mesh.geometry;
      const p = geo.attributes.position;
      const uv = geo.attributes.uv;
      const cos = Math.cos(0.62), sin = Math.sin(0.62); // the desk stands at an angle
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) + mesh.position.x, z = p.getZ(i) + mesh.position.z;
        uv.setXY(i, 0.5 + (x * cos - z * sin) / 0.57, 0.5 - (x * sin + z * cos) / 0.39);
      }
      uv.needsUpdate = true;
      mesh.material = new THREE.MeshStandardMaterial({ map: pageTexture, roughness: 0.85, emissive: 0xffffff, emissiveMap: pageTexture, emissiveIntensity: 0.015 });
    });
    api.drawRegister = drawRegister;

    /* ---- stars painted on the ceiling, seen only in the dark ---- */
    const starry = new THREE.Group();
    {
      const r = seeded(9);
      const pos: number[] = [], col: number[] = [], size: number[] = [];
      for (let i = 0; i < 420; i++) {
        pos.push((r() - 0.5) * 8.6, 4.38, (r() - 0.5) * 6.8);
        col.push(0.35, 1.0, 0.75);
        size.push(0.012 + r() * r() * 0.035);
      }
      // a constellation shaped like a whale
      const shape = [[-2.6, 0.2], [-1.9, -0.55], [-0.6, -0.8], [0.8, -0.55], [1.7, -0.1], [2.4, -0.7], [2.55, 0.05], [2.9, 0.6], [2.0, 0.25], [0.9, 0.55], [-0.6, 0.8], [-1.9, 0.6], [-2.6, 0.2]];
      const linePos: number[] = [];
      shape.forEach(([x, z], i) => {
        pos.push(x, 4.375, z);
        col.push(1.4, 1.6, 1.2);
        size.push(0.07);
        if (i) linePos.push(shape[i - 1][0], 4.375, shape[i - 1][1], x, 4.375, z);
      });
      pos.push(-1.7, 4.375, 0.05);
      col.push(1.8, 1.4, 0.7);
      size.push(0.11);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute("size", new THREE.Float32BufferAttribute(size, 1));
      const points = new THREE.Points(geo, pointsMaterial());
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(linePos, 3));
      const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x2a7a66, transparent: true, depthWrite: false }));
      starry.add(points, lines);
      scene.add(starry);
    }
    const starryPoints = starry.children[0] as THREE.Points;
    const starryLines = starry.children[1] as THREE.LineSegments;

    /* ---- things that will float ---- */
    const shadowMap = dot(0.0);
    const floaters = [...parts.values()]
      .filter((o) => o.name.startsWith("float_") || o.name === "ledger")
      .map((object, i) => {
        const r = seeded(i * 97 + 13);
        const box = new THREE.Box3().setFromObject(object);
        const size = box.getSize(new THREE.Vector3());
        const home = object.position.clone();
        const outdoors = home.x > 4.9 || home.z < -3.9;
        const shadow = new THREE.Mesh(
          new THREE.PlaneGeometry(Math.max(size.x, 0.08) * 1.5, Math.max(size.z, 0.08) * 1.5),
          new THREE.MeshBasicMaterial({ map: shadowMap, color: 0x000000, transparent: true, depthWrite: false, opacity: 0.5 }),
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.set(home.x, box.min.y + 0.003, home.z);
        if (!object.name.includes("cushion")) scene.add(shadow);
        const towards = new THREE.Vector3(outdoors ? 0 : -home.x * 0.12, 0, outdoors ? 0 : -home.z * 0.12);
        const height = object.name === "ledger" ? 0.28 : home.y > 2.5 ? 0.3 + r() * 0.3 : 0.35 + r() * 1.25;
        return {
          object,
          home,
          homeTurn: object.quaternion.clone(),
          shadow,
          height,
          towards,
          delay: r() * 3.5,
          spin: new THREE.Vector3((r() - 0.5) * 1.8, (r() - 0.5) * 2.6, (r() - 0.5) * 1.8),
          phase: r() * 6,
          calm: object.name === "ledger" ? 0.15 : 1,
        };
      });
    const euler = new THREE.Euler();
    const turn = new THREE.Quaternion();

    function float(t: number) {
      for (const f of floaters) {
        const lift = t < 0 ? 0 : smooth(1.6 + f.delay, 6 + f.delay, t) - smooth(31 + f.delay * 0.7, 36.5 + f.delay * 0.5, t);
        const bob = Math.sin(t * 0.9 + f.phase) * 0.07;
        f.object.position.copy(f.home).addScaledVector(f.towards, lift);
        f.object.position.y += (f.height + bob) * lift;
        const k = lift * f.calm;
        euler.set(f.spin.x * k * Math.sin(t * 0.31 + f.phase), f.spin.y * k * (t - 2) * 0.12, f.spin.z * k * Math.cos(t * 0.27 + f.phase));
        // at rest every thing goes back exactly where it was
        f.object.quaternion.copy(f.homeTurn).premultiply(turn.setFromEuler(euler));
        if (lift <= 0) f.object.quaternion.copy(f.homeTurn);
        (f.shadow.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - lift);
      }
    }

    /* ---- clockwork ---- */
    const hands = ["in", "out"].map((side) => ({ minute: parts.get(`hand_minute_${side}`)!, hour: parts.get(`hand_hour_${side}`)! }));
    const gearSpec: [string, "x" | "z", number][] = [
      ["gear_a", "z", 1], ["gear_b", "z", -1.7], ["gear_c", "z", -2.1], ["gear_d", "z", -1.1],
      ["gear_e", "z", 2.2], ["gear_f", "z", 2], ["gear_g", "x", 1.3], ["gear_h", "x", -2.6],
    ];
    const gears = gearSpec.map(([name, axis, speed]) => ({ object: parts.get(name)!, axis, speed }));
    const pendulum = parts.get("pendulum")!;
    const record = parts.get("record")!;
    const button = parts.get("button")!;
    const buttonHome = button.position.y;
    const lever = parts.get("switch_lever")!;
    const orreryArms = [0, 1, 2, 3, 4, 5].map((i) => parts.get(`orrery_arm${i}`)!);
    const buttonHalo = point(at("button").add(new THREE.Vector3(0, 0.2, 0)), 0xff2a20, 0.35, 1.4);
    const bottleHome = at("bottle");

    /* ---- reflections ---- */
    const pmrem = new THREE.PMREMGenerator(renderer);
    let environment: THREE.WebGLRenderTarget | null = null;
    refreshEnvironment = () => {
      const hidden = [whale.root, confetti.mesh, droplets.mesh];
      const was = hidden.map((o) => o.visible);
      hidden.forEach((o) => (o.visible = false));
      const next = pmrem.fromScene(scene, 0, 0.1, 1000, { size: 256, position: new THREE.Vector3(0, 1.9, 0.2) });
      hidden.forEach((o, i) => (o.visible = was[i]));
      scene.traverse((node) => {
        const material = (node as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (material?.isMeshStandardMaterial) {
          if (!material.envMap) material.needsUpdate = true;
          material.envMap = next.texture;
        }
      });
      environment?.dispose();
      environment = next;
    };
    cleanups.push(() => {
      environment?.dispose();
      pmrem.dispose();
    });

    /* ------------------------------------------------------------ things to touch */
    const hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
    const hits: THREE.Mesh[] = [];
    const touch = (p: THREE.Vector3, w: number, h: number, d: number, label: () => string, act: () => void, reach = 3.4) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hitMaterial);
      mesh.position.copy(p);
      mesh.userData = { label, act, reach };
      scene.add(mesh);
      hits.push(mesh);
    };
    touch(at("button"), 0.34, 0.24, 0.34, () => (surprise < 0 ? "Press the red button" : "Time is busy…"), pressButton);
    touch(at("switch"), 0.3, 0.4, 0.2, () => (lampsOn ? "Turn the lamps off" : "Turn the lamps on"), toggleLights);
    touch(at("ledger").add(new THREE.Vector3(0, 0.02, 0)), 0.6, 0.14, 0.55, () => "Open the guest register", () => events.onLedger());
    touch(at("mantel_clock"), 0.3, 0.36, 0.5, () => "Turn the night back to 23:59:45", windBack);
    touch(at("gramophone").add(new THREE.Vector3(0, 0.15, 0)), 0.75, 0.75, 0.75, () => (gramophoneOn ? "Stop the gramophone" : "Play the gramophone"), () => {
      gramophoneOn = !gramophoneOn && surprise < 0;
      audio.click();
      audio.toggleGramophone(gramophoneOn);
    });
    touch(at("telescope"), 0.5, 0.45, 0.9, () => "Look through the telescope", zoomIn);
    let corked = true;
    touch(at("bottle").add(new THREE.Vector3(0, -0.14, 0)), 0.3, 0.5, 0.3, () => "Open the champagne", () => {
      if (!corked) return events.onToast("Already open. It's a generous bottle.");
      corked = false;
      audio.cork();
      confetti.burst(bottleHome, 60, 0.1, 3.4);
      after(8, () => (corked = true));
    });
    touch(at("fire").add(new THREE.Vector3(0.2, 0.25, 0)), 0.5, 0.7, 1.1, () => "Poke the fire", () => {
      audio.clunk();
      stoke = 1;
    });
    touch(new THREE.Vector3(1.95, 0.75, 1.9), 1.7, 0.4, 1.3, () => "Lie back on the bed", () => goTo("bed"), 3);
    touch(new THREE.Vector3(-1.55, 1.25, 3.55), 0.9, 2.3, 0.08, () => "The door to the corridor", () =>
      events.onToast("Not tonight. It is almost midnight."), 3);
    let stoke = 0;

    function toggleLights() {
      lampsOn = !lampsOn;
      audio.click();
      events.onLights(lampsOn);
      after(0.9, () => refreshEnvironment());
      if (!lampsOn) after(0.7, () => events.onToast("Look up. And at the floor."));
    }

    function windBack() {
      if (surprise >= 0) return;
      worldSeconds = -15;
      midnightPassed = false;
      schedule.length = 0;
      corked = true;
      events.onBanner(null);
      audio.clunk();
      events.onToast("The night winds back. Fifteen seconds to midnight.");
    }

    function zoomIn() {
      if (zoomed) return;
      zoomed = { x: player.x, z: player.z, yaw: player.yaw, pitch: player.pitch, eye: player.eye };
      player.x = 6.3;
      player.z = -4.7;
      player.eye = 1.55;
      const d = moonDir;
      player.yaw = Math.atan2(-d.x, -d.z);
      player.pitch = Math.asin(d.y);
      parts.get("telescope")!.visible = false;
      actions.unzoom = () => (parts.get("telescope")!.visible = true);
      events.onZoom(true);
      events.onToast("The moon. Drag to sweep over the town, click to step back.");
    }

    function midnight() {
      midnightPassed = true;
      events.onToast("Happy New Year!");
      events.onBanner(year);
      after(9, () => events.onBanner(null));
      for (let i = 0; i < 12; i++) audio.bell(i * 1.5, 1);
      audio.auldLangSyne(19);
      after(0.6, () => audio.cheer(10));
      after(0.3, () => {
        if (corked) {
          corked = false;
          audio.cork();
          confetti.burst(bottleHome, 70, 0.1, 3.6);
        }
      });
      for (const [delay, x, y, z] of [[0, -1.6, 4.0, -0.8], [0.25, 1.8, 4.0, 0.3], [0.5, 0, 4.0, -2], [1.4, -1, 4.0, 1.4], [0.8, 5.9, 3.6, -3], [1.2, 1, 3.6, -4.8]]) {
        after(delay, () => confetti.burst(new THREE.Vector3(x, y, z), 130, 1.4, 0.8));
      }
      after(0.2, () => rocket("year", new THREE.Vector3(0, 10, -66)));
      for (let i = 0; i < 70; i++) after(0.3 + i * 0.42 + Math.random() * 0.3, () => rocket());
      after(14, () => rocket("year", new THREE.Vector3(-4, 11, -68)));
      after(15, () => rocket("heart", new THREE.Vector3(14, 12, -70)));
      for (let i = 0; i < 16; i++) after(30 + Math.random() * 1.5, () => rocket());
    }

    function pressButton() {
      if (surprise >= 0) return;
      surprise = 0;
      audio.clunk();
      if (gramophoneOn) {
        gramophoneOn = false;
        audio.toggleGramophone(false);
      }
      events.onSurprise(true);
      events.onToast("Time lets go…");
      const bursts: [Burst, number, number, number][] = [["peony", -17, 9, -70], ["ring", 13, 13, -78], ["willow", 1, 15, -88], ["peony", 24, 4, -66], ["heart", -30, 3, -74]];
      bursts.forEach(([kind, x, y, z], i) => after(0.15 + i * 0.12, () => fireworks.bloom(new THREE.Vector3(x, y, z), kind)));
      after(2, () => audio.cork());
      after(5, () => audio.whaleSong());
      after(8.5, () => events.onToast("Something is rising over the town. Look to the great clock."));
      after(19, () => events.onToast("It is passing the balcony."));
    }

    /* ------------------------------------------------------------ every frame */
    let lastSecond = Math.floor(worldSeconds);
    let nextRocket = 3;
    let fallen = 0;
    let gearTime = 0;
    let lastLabel = "";
    const flashColor = new THREE.Color();

    update = (dt: number) => {
      // time: 1 flows, 0 stands still
      let flow = 1;
      if (surprise >= 0) {
        surprise += dt;
        flow = 1 - smooth(0.4, 1.8, surprise) + smooth(36, 38.5, surprise);
        if (surprise >= SURPRISE_LENGTH) {
          surprise = -1;
          flow = 1;
          audio.chime();
          events.onSurprise(false);
          events.onToast("…and time remembers itself. The button is ready again.");
        }
      }
      const wonder = surprise < 0 ? 0 : smooth(1, 6, surprise) - smooth(34, 39, surprise);
      if (entered) worldSeconds += dt * flow;
      elapsed += dt;
      for (let i = schedule.length - 1; i >= 0; i--) {
        if (schedule[i] && schedule[i].at <= elapsed) schedule.splice(i, 1)[0].run();
      }

      if (entered && !midnightPassed && worldSeconds >= 0) midnight();
      const second = Math.floor(worldSeconds);
      if (second !== lastSecond && entered && flow > 0.5) {
        lastSecond = second;
        audio.tick(second % 2 === 0);
        if (!midnightPassed && second >= -10 && second < 0) events.onBanner(String(-second));
      }
      nextRocket -= dt * flow;
      if (entered && nextRocket <= 0) {
        rocket();
        // a few early ones before midnight, plenty after it
        nextRocket = midnightPassed ? 2.2 + Math.random() * 4 : 6 + Math.random() * 7;
      }

      // clock face
      const day = ((worldSeconds % 86400) + 86400) % 86400;
      const minuteAngle = ((day % 3600) / 3600) * Math.PI * 2;
      const hourAngle = ((day % 43200) / 43200) * Math.PI * 2;
      for (const h of hands) {
        h.minute.rotation.z = minuteAngle;
        h.hour.rotation.z = hourAngle;
      }
      const hh = String(Math.floor(day / 3600)).padStart(2, "0");
      const mm = String(Math.floor(day / 60) % 60).padStart(2, "0");
      const ss = String(Math.floor(day) % 60).padStart(2, "0");
      const label = `${hh}:${mm}:${ss}`;
      if (label !== lastLabel) {
        lastLabel = label;
        events.onClock(label, midnightPassed ? 0 : Math.ceil(-worldSeconds));
      }

      gearTime += dt * flow;
      const tickStep = Math.floor(gearTime) + smooth(0, 0.28, gearTime % 1);
      for (const g of gears) g.object.rotation[g.axis] = tickStep * g.speed * 0.13;
      pendulum.rotation.x = Math.sin(gearTime * Math.PI) * 0.13;
      orreryArms.forEach((arm, i) => (arm.rotation.y += dt * (flow * (0.22 / (1 + i * 0.6)) + wonder * 0.7)));
      if (gramophoneOn) record.rotation.y -= dt * 3.4 * flow;
      button.position.y = buttonHome - (surprise >= 0 ? 0.028 * (surprise < 0.25 ? surprise * 4 : 1) : 0);
      buttonHalo.intensity = surprise < 0 ? 0.25 + 0.2 * Math.sin(elapsed * 2.4) : 0.05;
      float(surprise);

      // snow falls, stops, and then drifts upwards
      fallen += dt * (flow - wonder * (surprise > 3 ? 0.14 : 0));
      snow.uniforms.uFall.value = fallen;
      snow.uniforms.uGlow.value = wonder * 0.7;

      // the lights
      lampLevel += ((lampsOn ? 1 : 0) - lampLevel) * Math.min(1, dt * 7);
      const lampNow = lampLevel * (1 - wonder * 0.82);
      stoke = Math.max(0, stoke - dt * 0.5);
      const flicker = 0.9 + 0.07 * Math.sin(elapsed * 9.1) + 0.05 * Math.sin(elapsed * 23.7 + 1.3) + 0.04 * Math.sin(elapsed * 4.3);
      const flame = 1 + (flicker - 1) * flow + stoke * 0.8;
      const flash = fireworks.flash;
      flashColor.setRGB(Math.min(flash.r, 2.5), Math.min(flash.g, 2.5), Math.min(flash.b, 2.5));
      const u = bake.uniforms;
      u.uMix.value.set(3.1 * lampNow, 4.6 * flame * (1 - wonder * 0.35), 1.5 + (1 - lampLevel) * 0.55 + wonder * 1.1);
      u.uTintFire.value.setRGB(1 - wonder * 0.75, 1 - wonder * 0.1, 1 + wonder * 1.6);
      u.uTintMoon.value.setRGB(1 + flashColor.r * 0.45, 1 + flashColor.g * 0.45, 1 + flashColor.b * 0.45);
      for (const l of lamps) l.light.intensity = l.power * lampNow;
      fireLight.intensity = 6 * flame * (1 - wonder * 0.5);
      fireLight.color.setRGB(1 - wonder * 0.7, 0.45 + wonder * 0.25, 0.15 + wonder * 0.85);
      ambient.intensity = 0.16 + 0.22 * lampNow + wonder * 0.5;
      for (const g of materials.glows) g.material.emissiveIntensity = g.dark + (g.lit - g.dark) * lampNow;
      renderer.toneMappingExposure = 1.05 + (1 - lampLevel) * 0.3;
      const dark = Math.max(1 - lampLevel, wonder);
      starry.visible = dark > 0.02;
      (starryPoints.material as THREE.ShaderMaterial).uniforms.uOpacity.value = dark;
      (starryLines.material as THREE.LineBasicMaterial).opacity = dark * 0.8;

      fire.uniforms.uStill.value = wonder;
      fire.update(dt * (0.12 + 0.88 * flow) * (1 + stoke * 0.6));
      sky.uniforms.uTime.value += dt;
      sky.uniforms.uWonder.value = wonder;
      sky.mesh.position.copy(camera.position);
      town.update(elapsed, flashColor);
      // new rockets and falling confetti stand still along with everything else
      fireworks.update(dt, flow);
      confetti.update(dt, flow);
      droplets.update(elapsed, surprise < 0 ? 0 : smooth(2.2, 9, surprise) - smooth(30, 35.5, surprise), bottleHome);
      whale.update(surprise < 0 ? -1 : surprise - 3, dt);
      bloom.strength = 0.32 + wonder * 0.1;

      if (Math.floor(elapsed * 5) !== Math.floor((elapsed - dt) * 5)) {
        for (let i = 0; i < fairyPoints.length; i++) {
          const twinkle = 2.6 + 1.8 * Math.sin(elapsed * 2 + i * 1.9);
          fairy.setColorAt(i, c.setHex(colors[i % colors.length]).multiplyScalar(twinkle));
        }
        fairy.instanceColor!.needsUpdate = true;
      }

      audio.update({
        outside: player.x > 4.75 || player.z < -3.75 ? 1 : 0,
        fireDistance: Math.hypot(player.x + 4.2, player.z + 0.6),
        frozen: flow < 0.5,
      });
    };

    /* ---- picking ---- */
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    pick = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(hits, false).find((h) => h.distance < h.object.userData.reach);
      return hit ? (hit.object.userData as { label: () => string; act: () => void }) : null;
    };
    floorPoint = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const { origin, direction } = raycaster.ray;
      if (direction.y > -0.12) return null;
      const t = -origin.y / direction.y;
      return t < 9 ? { x: origin.x + direction.x * t, z: origin.z + direction.z * t } : null;
    };
    actions.lights = toggleLights;
    actions.button = pressButton;

    solids = [...manifest.solids, ...DOOR_LEAVES];
    fireworks.update(0, 1);
    resize();
    update(0.016);
    applyCamera();
    refreshEnvironment();
    // compile what will only appear later, so the first surprise does not stutter
    whale.root.visible = true;
    droplets.mesh.visible = true;
    renderer.compile(scene, camera);
    whale.root.visible = false;
    droplets.mesh.visible = false;
    events.onReady();
  }

  /* ------------------------------------------------------------ moving about */
  let solids: [number, number, number, number][] = [];
  let pick: (x: number, y: number) => { label: () => string; act: () => void } | null = () => null;
  let floorPoint: (x: number, y: number) => { x: number; z: number } | null = () => null;
  const actions = { lights: () => {}, button: () => {}, unzoom: () => {} };

  function free(x: number, z: number) {
    if (!WALKABLE.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1)) return false;
    const r = 0.17;
    return !solids.some(([x0, z0, x1, z1]) => x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r);
  }

  let stride = 0;
  function walk(dx: number, dz: number) {
    const stuck = !free(player.x, player.z);
    let moved = 0;
    if (stuck || free(player.x + dx, player.z)) {
      player.x += dx;
      moved += Math.abs(dx);
    }
    if (stuck || free(player.x, player.z + dz)) {
      player.z += dz;
      moved += Math.abs(dz);
    }
    stride += moved;
    if (stride > 0.72) {
      stride = 0;
      audio.step(player.x > 4.9 || player.z < -3.8);
    }
    return moved;
  }

  function goTo(place: PlaceId) {
    if (zoomed) leaveZoom();
    const { pos, look } = PLACES[place];
    const dx = look[0] - pos[0], dy = look[1] - pos[1], dz = look[2] - pos[2];
    let yaw = Math.atan2(-dx, -dz);
    yaw += Math.round((player.yaw - yaw) / (Math.PI * 2)) * Math.PI * 2;
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    glide = {
      from: [player.x, player.eye, player.z, player.yaw, player.pitch],
      to: [pos[0], pos[1], pos[2], yaw, pitch],
      t: 0,
      duration: 1.6,
    };
    walkTo = null;
  }

  function leaveZoom() {
    if (!zoomed) return;
    Object.assign(player, zoomed);
    zoomed = null;
    actions.unzoom();
    events.onZoom(false);
  }

  function move(dt: number) {
    if (glide) {
      glide.t = Math.min(1, glide.t + dt / glide.duration);
      const e = glide.t * glide.t * (3 - 2 * glide.t);
      const v = glide.from.map((a, i) => a + (glide!.to[i] - a) * e);
      [player.x, player.eye, player.z, player.yaw, player.pitch] = v;
      if (glide.t >= 1) glide = null;
      return;
    }
    if (zoomed) return;
    const turnRate = (keys.has("KeyQ") || keys.has("ArrowLeft") ? 1 : 0) - (keys.has("KeyE") || keys.has("ArrowRight") ? 1 : 0);
    player.yaw += turnRate * dt * 1.9;
    let ahead = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    let side = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const speed = (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 3.6 : 2.1) * dt;
    if (ahead || side) {
      walkTo = null;
      player.eye += (EYE - player.eye) * Math.min(1, dt * 6);
      const length = Math.hypot(ahead, side);
      ahead /= length;
      side /= length;
      walk((-Math.sin(player.yaw) * ahead + Math.cos(player.yaw) * side) * speed, (-Math.cos(player.yaw) * ahead - Math.sin(player.yaw) * side) * speed);
    } else if (walkTo) {
      player.eye += (EYE - player.eye) * Math.min(1, dt * 6);
      const dx = walkTo.x - player.x, dz = walkTo.z - player.z;
      const distance = Math.hypot(dx, dz);
      const step = Math.min(distance, speed);
      if (distance < 0.05 || walk((dx / distance) * step, (dz / distance) * step) < step * 0.2) walkTo = null;
    }
  }

  let pose = "";
  function applyCamera() {
    // a label under the pointer is stale as soon as the view moves on
    const now = `${player.x.toFixed(2)} ${player.z.toFixed(2)} ${player.yaw.toFixed(2)} ${player.pitch.toFixed(2)}`;
    if (now !== pose) events.onHover(null, 0, 0);
    pose = now;
    camera.position.set(player.x, player.eye, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
    const fov = zoomed ? 11 : 68;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov += (fov - camera.fov) * 0.18;
      camera.updateProjectionMatrix();
      sizePoints();
    }
  }

  /** Point sizes are given in metres; this is how many pixels a metre covers at one metre. */
  function sizePoints() {
    const height = canvas.clientHeight * pixelRatio;
    const scale = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    scene.traverse((node) => {
      const material = (node as THREE.Points).material as THREE.ShaderMaterial | undefined;
      if (material?.uniforms?.uScale) material.uniforms.uScale.value = scale;
    });
  }

  function resize() {
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    sizePoints();
  }

  /* ------------------------------------------------------------ input */
  let drag: { x: number; y: number; moved: number; id: number } | null = null;
  let lastHover = 0;
  const listen = <K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, handler: (e: WindowEventMap[K]) => void) => {
    target.addEventListener(type, handler as EventListener);
    cleanups.push(() => target.removeEventListener(type, handler as EventListener));
  };
  listen(canvas, "pointerdown", (e) => {
    if (e.button !== 0 || drag) return;
    drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    canvas.focus();
  });
  listen(canvas, "pointermove", (e) => {
    if (drag && e.pointerId === drag.id) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 5) {
        const k = zoomed ? 0.001 : 0.0042;
        player.yaw += dx * k;
        player.pitch = THREE.MathUtils.clamp(player.pitch + dy * k, -1.35, 1.4);
        glide = null;
        events.onHover(null, 0, 0);
      }
    } else if (entered && performance.now() - lastHover > 50) {
      lastHover = performance.now();
      const found = zoomed ? null : pick(e.clientX, e.clientY);
      canvas.style.cursor = found ? "pointer" : "grab";
      events.onHover(found ? found.label() : null, e.clientX, e.clientY);
    }
  });
  listen(canvas, "pointerup", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const clicked = drag.moved <= 5;
    drag = null;
    if (!clicked || !entered) return;
    if (zoomed) return leaveZoom();
    const found = pick(e.clientX, e.clientY);
    if (found) {
      found.act();
      events.onHover(found.label(), e.clientX, e.clientY);
    } else {
      const p = floorPoint(e.clientX, e.clientY);
      if (p) walkTo = p;
    }
  });
  listen(canvas, "pointercancel", () => (drag = null));
  listen(window, "keydown", (e) => {
    const el = e.target as HTMLElement | null;
    if (!entered || e.metaKey || e.ctrlKey || e.altKey || el?.closest?.("input, textarea, select, [data-ui-panel]")) return;
    keys.add(e.code);
    if (e.code.startsWith("Arrow")) e.preventDefault();
    if (e.repeat) return;
    if (e.code === "KeyL") actions.lights();
    if (e.code === "Escape") leaveZoom();
  });
  listen(window, "keyup", (e) => keys.delete(e.code));
  listen(window, "blur", () => keys.clear());
  listen(window, "resize", resize);

  /* ------------------------------------------------------------ the loop */
  // A graphics reset (driver crash, a busy GPU) must not leave the room dead. three.js
  // restores its own state; what was only ever drawn on the card has to be drawn again.
  let pictureLost = false;
  const lost = (e: Event) => {
    e.preventDefault();
    pictureLost = true;
    events.onPicture(false);
  };
  const restored = () => {
    pictureLost = false;
    resize();
    refreshEnvironment();
    events.onPicture(true);
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  cleanups.push(() => {
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", restored);
  });

  const timer = new THREE.Timer();
  timer.connect(document);
  let frames = 0;
  let slowTime = 0;
  let measured = 0;
  renderer.setAnimationLoop((time) => {
    timer.update(time);
    const raw = timer.getDelta();
    const dt = Math.min(raw, 0.1);
    move(dt);
    update(dt);
    applyCamera();
    if (pictureLost) return;
    composer.render();
    // on a slower machine, trade a little sharpness for smoothness
    if (raw < 0.5) {
      frames++;
      slowTime += raw;
    }
    if (slowTime > 3) {
      measured = frames / slowTime;
      if (measured < 45 && pixelRatio > 0.7 && entered) {
        pixelRatio = Math.max(0.7, pixelRatio - 0.25);
        resize();
      }
      frames = 0;
      slowTime = 0;
    }
  });

  const api = {
    enter() {
      entered = true;
      audio.start();
    },
    goTo,
    toggleLights: () => actions.lights(),
    setMuted: (value: boolean) => audio.setMuted(value),
    drawRegister: (() => {}) as (lines: string[]) => void,
    celebrate() {
      audio.chime();
    },
    /** For tests: the state of the room. */
    debug: () => ({
      ...player,
      fps: measured,
      lampsOn,
      surprise,
      worldSeconds,
      pixelRatio,
      calls: renderer.info.render.calls,
    }),
    debugSet: (values: { x?: number; z?: number; yaw?: number; pitch?: number; eye?: number; seconds?: number; surprise?: number }) => {
      const { seconds, surprise: s, ...rest } = values;
      Object.assign(player, rest);
      if (seconds !== undefined) worldSeconds = seconds;
      if (s !== undefined) surprise = s;
    },
    press: () => actions.button(),
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      timer.dispose();
      cleanups.forEach((f) => f());
      audio.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };

  load().catch((error) => {
    console.error(error);
    events.onError("The room could not be opened. Please reload the page.");
  });

  return api;
}

export type Room = ReturnType<typeof createRoom>;
