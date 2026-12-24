/** The room itself: the model from Blender, its moving parts and what can be touched. */
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createGlass, type Materials, type LightMode } from "./materials";
import { damp, ROOM, type Uniforms } from "./shared";

export type HotspotId =
  | "switch" | "button" | "ledger" | "bell" | "tidecal" | "slate" | "gramophone" | "bed" | "seat" | "window"
  | "painting" | "chart" | "photo" | "helmet" | "books" | "tea" | "clock" | "gauge" | "door" | "armchair" | "chandelier";

type Spot = [HotspotId, string, [number, number, number], [number, number, number]];

const SPOTS: Spot[] = [
  ["switch", "Light switch", [-3.02, 1.38, -3.63], [0.3, 0.56, 0.18]],
  ["button", "The red button. Please don't.", [2.98, 1.13, -2.78], [0.38, 0.38, 0.38]],
  ["ledger", "Guest ledger: book a stay", [3.68, 0.88, -1.55], [0.38, 0.16, 0.6]],
  ["bell", "Ring for reception", [3.66, 0.85, -0.98], [0.18, 0.14, 0.18]],
  ["tidecal", "Tide calendar: see free nights", [1.98, 1.82, 3.66], [1.5, 1.16, 0.1]],
  ["slate", "Today's slate", [0.24, 1.66, 3.66], [0.76, 0.6, 0.1]],
  ["gramophone", "Gramophone", [3.93, 1.12, -0.08], [0.62, 0.8, 0.66]],
  ["bed", "Lie down", [-3.05, 0.66, 0.5], [2.0, 0.34, 1.8]],
  ["seat", "Sit by the window", [0, 0.53, -3.4], [3.9, 0.18, 0.56]],
  ["window", "Look outside", [0, 2.25, -3.92], [2.7, 2.7, 0.1]],
  ["painting", "A painting", [-4.26, 2.42, 0.5], [0.1, 1.06, 1.6]],
  ["chart", "A sea chart", [-2.55, 2.12, 3.66], [1.06, 0.8, 0.1]],
  ["photo", "An old photograph", [3.62, 1.95, 3.66], [0.52, 0.64, 0.1]],
  ["helmet", "A diving helmet", [3.45, 0.92, 3.22], [0.46, 0.56, 0.46]],
  ["books", "The bookshelf", [4.08, 1.35, 1.67], [0.42, 2.5, 2.1]],
  ["tea", "Tea", [-2.12, 0.75, 3.07], [0.46, 0.26, 0.46]],
  ["clock", "Hotel clock", [-3.15, 3.02, -3.63], [0.5, 0.5, 0.12]],
  ["gauge", "Depth gauge", [3.15, 3.02, -3.63], [0.5, 0.5, 0.12]],
  ["door", "The door", [-0.93, 1.3, 3.63], [1.1, 2.55, 0.14]],
  ["armchair", "The armchair", [-3.02, 0.62, 2.55], [0.86, 1.1, 0.86]],
  ["chandelier", "Jellyfish chandelier", [0, 3.05, -0.35], [1.4, 0.55, 1.4]],
];

export function createInterior(gltf: GLTF, materials: Materials, uniforms: Uniforms, reflection: { value: THREE.CubeTexture | null }) {
  const group = new THREE.Group();
  group.name = "interior";

  const pane = createGlass(uniforms, reflection, 0.38, 0x0a2a33);
  const dome = createGlass(uniforms, reflection, 1.4, 0x9fd8e0);
  const tumbler = createGlass(uniforms, reflection, 1.0, 0x6f9aa6);
  const glass: THREE.Mesh[] = [];

  const meshes: THREE.Mesh[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });

  const parts = new Map<string, THREE.Mesh[]>();
  for (const mesh of meshes) {
    const [part, name, mode] = mesh.name.split("__");
    if (mode === "none") {
      mesh.material = part === "button_dome" ? dome : part === "glass_tumbler" ? tumbler : pane;
      mesh.renderOrder = 10;
      glass.push(mesh);
    } else {
      mesh.material = materials.get(name, mode as LightMode, part === "chandelier");
    }
    mesh.matrixAutoUpdate = true;
    group.add(mesh);
    const list = parts.get(part);
    if (list) list.push(mesh);
    else parts.set(part, [mesh]);
  }

  /** Puts a named set of meshes on a hinge at `at`. */
  function pivot(part: string, at: [number, number, number]) {
    const hinge = new THREE.Group();
    hinge.position.set(...at);
    hinge.name = part;
    group.add(hinge);
    hinge.updateMatrixWorld(true);
    for (const mesh of parts.get(part) ?? []) hinge.attach(mesh);
    return hinge;
  }

  const lever = pivot("switch_lever", [-3.02, 1.42, ROOM.z0 + 0.052]);
  const cap = pivot("button_cap", [2.98, 1.034, -2.78]);
  const lid = pivot("button_dome", [2.98, 0.992, -2.78]);
  const hour = pivot("clock_hour", [-3.15, 3.02, ROOM.z0 + 0.052]);
  const minute = pivot("clock_minute", [-3.15, 3.02, ROOM.z0 + 0.052]);
  const needle = pivot("gauge_needle", [3.15, 3.02, ROOM.z0 + 0.052]);
  const record = pivot("gramophone_disc", [3.89, 0.89, -0.06]);
  const chandelier = pivot("chandelier", [0, ROOM.h, -0.35]);

  // glow paint beside the button: only the dark shows it
  const plane = new THREE.PlaneGeometry(0.86, 0.43);
  const uv = plane.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); // textures here are unflipped
  const whisper = new THREE.Mesh(
    plane,
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0x000000 }),
  );
  whisper.position.set(3.3, 1.86, ROOM.z0 + 0.012);
  group.add(whisper);

  // a pilot light, so the switch can be found again in the dark
  const pilot = new THREE.Mesh(new THREE.SphereGeometry(0.011, 16, 12), new THREE.MeshBasicMaterial());
  pilot.position.set(-3.02, 1.592, ROOM.z0 + 0.03);
  group.add(pilot);

  const hotspots = SPOTS.map(([id, label, at, size]) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial());
    box.position.set(...at);
    box.visible = false;
    box.userData = { id, label };
    box.updateMatrixWorld();
    group.add(box);
    return box;
  });

  const swing = { x: 0, z: 0, vx: 0, vz: 0 };
  const state = { lever: 0, cap: 0, lid: 0, record: 0, spin: 0 };

  return {
    group,
    hotspots,
    glass,
    whisper: whisper.material,
    /** A shove for the chandelier. */
    nudge(x: number, z: number) {
      swing.vx += x;
      swing.vz += z;
    },
    update(
      dt: number,
      time: number,
      now: { lampsOn: boolean; capDown: boolean; domeOpen: boolean; music: boolean; rumble: number },
    ) {
      state.lever = damp(state.lever, now.lampsOn ? 0 : 1.24, 22, dt);
      lever.rotation.x = state.lever;
      pilot.material.color.setRGB(1, 0.5, 0.12).multiplyScalar(now.lampsOn ? 0.12 : 2.4 + Math.sin(time * 2.2) * 0.5);

      state.cap = damp(state.cap, now.capDown ? 1 : 0, 26, dt);
      cap.position.y = 1.034 - state.cap * 0.022;

      state.lid = damp(state.lid, now.domeOpen ? 1 : 0, 7, dt);
      const rattle = now.rumble * Math.sin(time * 61) * 0.004;
      lid.position.set(2.98 + rattle, 0.992 + state.lid * 0.3, -2.78 - state.lid * 0.12);
      lid.rotation.set(-state.lid * 0.55, 0, rattle * 6);

      const date = new Date();
      const minutes = date.getUTCMinutes() + date.getUTCSeconds() / 60;
      minute.rotation.z = -(minutes / 60) * Math.PI * 2;
      hour.rotation.z = -(((date.getUTCHours() % 12) + minutes / 60) / 12) * Math.PI * 2;

      const depth = 3812 + Math.sin(time * 0.7) * 6 + now.rumble * (Math.sin(time * 23) * 340 + Math.sin(time * 7.3) * 420);
      needle.rotation.z = -THREE.MathUtils.degToRad(-135 + (270 * depth) / 5000);

      state.spin = damp(state.spin, now.music ? 3.5 : 0, 2, dt);
      state.record += state.spin * dt;
      record.rotation.y = -state.record;

      // a slow damped pendulum, never entirely still
      const push = now.rumble * 0.55;
      swing.vx += (-swing.x * 7.5 - swing.vx * 0.35 + Math.sin(time * 9.1) * push * 0.3) * dt;
      swing.vz += (-swing.z * 7.5 - swing.vz * 0.35 + Math.cos(time * 7.7) * push * 0.3) * dt;
      swing.x += swing.vx * dt;
      swing.z += swing.vz * dt;
      chandelier.rotation.set(swing.x + Math.sin(time * 0.62) * 0.004, 0, swing.z + Math.cos(time * 0.47) * 0.004);
    },
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const box of hotspots) box.geometry.dispose();
      pilot.geometry.dispose();
      pilot.material.dispose();
      pane.dispose();
      dome.dispose();
      tumbler.dispose();
    },
  };
}

export type Interior = ReturnType<typeof createInterior>;
