import * as THREE from "three";
import { probeMaterial, type RoomProbe } from "./light";

const COLUMNS = 7;
const ROWS = 4;
export const DRAWER_COUNT = COLUMNS * ROWS;

export interface DrawerNight {
  date: string;
  available: boolean;
  own: boolean;
}

const spring = (value: number, velocity: number, target: number, dt: number, stiffness: number, damping: number): [number, number] => {
  const v = velocity + ((target - value) * stiffness - velocity * damping) * dt;
  return [value + v * dt, v];
};

/**
 * The reception desk is a real calendar: one matchbox drawer for each of the next 28 nights.
 * A free night stands a little open. A taken night is shut and tied with a ribbon.
 */
export class Drawers {
  readonly group = new THREE.Group();
  readonly nights: DrawerNight[] = [];
  onSlide: (open: boolean, at: THREE.Vector3) => void = () => {};
  readonly #positions: THREE.Vector3[];
  readonly #parts: { mesh: THREE.InstancedMesh; seal: boolean }[] = [];
  readonly #canvas = document.createElement("canvas");
  readonly #texture: THREE.CanvasTexture;
  readonly #offset = new Float32Array(DRAWER_COUNT);
  readonly #speed = new Float32Array(DRAWER_COUNT);
  readonly #seal = new Float32Array(DRAWER_COUNT);
  readonly #sealSpeed = new Float32Array(DRAWER_COUNT);
  readonly #open = new Uint8Array(DRAWER_COUNT);
  #chosen = new Set<string>();
  #hover: string | null = null;
  #drawn = "";

  constructor(prototypes: { drawer: THREE.Object3D; tag: THREE.Object3D; seal: THREE.Object3D }, positions: THREE.Vector3[], probe: RoomProbe) {
    this.#positions = positions;
    this.#canvas.width = 1792;
    this.#canvas.height = 512;
    this.#texture = new THREE.CanvasTexture(this.#canvas);
    this.#texture.colorSpace = THREE.SRGBColorSpace;
    this.#texture.flipY = false;
    this.#texture.anisotropy = 8;
    for (const [kind, prototype] of Object.entries(prototypes)) {
      prototype.updateWorldMatrix(true, true);
      const inverse = prototype.matrixWorld.clone().invert();
      prototype.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const geometry = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
        const source = o.material as THREE.MeshStandardMaterial;
        const isLabel = source.name === "tag";
        if (isLabel) {
          const cell = new Float32Array(DRAWER_COUNT * 2);
          for (let i = 0; i < DRAWER_COUNT; i++) cell.set([(i % COLUMNS) / COLUMNS, Math.floor(i / COLUMNS) / ROWS], i * 2);
          geometry.setAttribute("cell", new THREE.InstancedBufferAttribute(cell, 2));
          source.map = this.#texture;
          source.color.set("#ffffff");
        }
        const material = probeMaterial(
          source,
          probe,
          isLabel
            ? (shader) => {
                shader.vertexShader = shader.vertexShader
                  .replace("#include <common>", "#include <common>\nattribute vec2 cell;")
                  .replace("#include <uv_vertex>", `#include <uv_vertex>\nvMapUv = uv * vec2(${(1 / COLUMNS).toFixed(6)}, ${(1 / ROWS).toFixed(6)}) + cell;`);
              }
            : undefined,
          isLabel ? "-label" : "",
        );
        const mesh = new THREE.InstancedMesh(geometry, material, DRAWER_COUNT);
        mesh.name = `drawers-${kind}`;
        mesh.userData.hit = "drawers";
        mesh.frustumCulled = false;
        this.#parts.push({ mesh, seal: kind === "seal" });
        this.group.add(mesh);
      });
    }
    this.#place();
  }

  get materials() {
    return this.#parts.map((p) => p.mesh.material as THREE.Material);
  }

  /** Which night a click on instance `index` means. */
  night(index: number): DrawerNight | undefined {
    return this.nights[index];
  }

  setNights(nights: DrawerNight[]) {
    this.nights.splice(0, this.nights.length, ...nights.slice(0, DRAWER_COUNT));
    this.#draw();
  }

  setChosen(dates: Iterable<string>, hover: string | null) {
    this.#chosen = new Set(dates);
    this.#hover = hover;
    this.#draw();
  }

  update(dt: number) {
    let moving = false;
    for (let i = 0; i < DRAWER_COUNT; i++) {
      const night = this.nights[i];
      const chosen = night && this.#chosen.has(night.date);
      const hover = night && this.#hover === night.date;
      const open = !night ? 0 : chosen ? 0.4 : (night.available ? 0.12 : 0) + (hover ? 0.1 : 0);
      const wide = open > 0.3 ? 1 : 0;
      if (wide !== this.#open[i]) {
        this.#open[i] = wide;
        this.onSlide(wide === 1, this.#positions[i]);
      }
      const seal = night && !night.available ? 1 : 0;
      for (let step = 0; step < 2; step++) {
        [this.#offset[i], this.#speed[i]] = spring(this.#offset[i], this.#speed[i], open, dt / 2, 130, 17);
        [this.#seal[i], this.#sealSpeed[i]] = spring(this.#seal[i], this.#sealSpeed[i], seal, dt / 2, 170, 15);
      }
      if (Math.abs(this.#speed[i]) + Math.abs(this.#sealSpeed[i]) > 1e-4 || Math.abs(open - this.#offset[i]) + Math.abs(seal - this.#seal[i]) > 1e-4) moving = true;
    }
    if (moving) this.#place();
  }

  #place() {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < DRAWER_COUNT; i++) {
      p.copy(this.#positions[i] ?? p);
      p.x += Math.max(0, this.#offset[i]);
      for (const { mesh, seal } of this.#parts) {
        const s = seal ? Math.max(0.0001, this.#seal[i]) : 1;
        mesh.setMatrixAt(i, m.compose(p, q, scale.set(s, s, s)));
      }
    }
    for (const { mesh } of this.#parts) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
      mesh.boundingBox = null;
    }
  }

  #draw() {
    const state = JSON.stringify([this.nights, [...this.#chosen], document.fonts.status]);
    if (state === this.#drawn) return;
    this.#drawn = state;
    const g = this.#canvas.getContext("2d")!;
    const w = this.#canvas.width / COLUMNS;
    const h = this.#canvas.height / ROWS;
    const print = getComputedStyle(document.documentElement).getPropertyValue("--print") || "serif";
    g.textAlign = "center";
    for (let i = 0; i < DRAWER_COUNT; i++) {
      const night = this.nights[i];
      const x = (i % COLUMNS) * w;
      const y = Math.floor(i / COLUMNS) * h;
      const chosen = night && this.#chosen.has(night.date);
      g.fillStyle = chosen ? "#a81d20" : night?.own ? "#c4d6b9" : "#f3e7ca";
      g.fillRect(x, y, w, h);
      g.strokeStyle = chosen ? "#ffffff70" : "#7a5a3a70";
      g.lineWidth = 3;
      g.strokeRect(x + 9, y + 9, w - 18, h - 18);
      if (!night) continue;
      const date = new Date(`${night.date}T00:00:00Z`);
      const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(date);
      g.fillStyle = chosen ? "#fff" : "#2a1c14";
      g.font = `86px ${print}`;
      g.fillText(part({ day: "numeric" }), x + w * 0.35, y + h * 0.72);
      g.font = `31px ${print}`;
      g.fillStyle = chosen ? "#ffe2d8" : "#8d2a20";
      g.fillText(part({ month: "short" }), x + w * 0.74, y + h * 0.46);
      g.fillStyle = chosen ? "#ffe2d8" : "#6a5443";
      g.fillText(part({ weekday: "short" }), x + w * 0.74, y + h * 0.74);
    }
    this.#texture.needsUpdate = true;
  }

  dispose() {
    this.#texture.dispose();
    for (const { mesh } of this.#parts) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}
