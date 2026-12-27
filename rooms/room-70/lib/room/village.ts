import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ask, insist } from "./insist";
import { flashUniforms, setFlashUniforms, type FlashUniforms } from "./flashUniforms";
import type { Quality } from "./layout";
import type { Flash } from "./types";
import * as glsl from "./village.glsl";

/** What tools/blender/village_export.py writes next to the meshes. */
interface VillageInfo {
  /** Brightest value of each light map; the texture stores (value / range) ^ (1/3). */
  ranges: Record<`${LitPart}-${"lamps" | "sky"}`, number>;
  detailGain: number[];
  uvRepeats: number;
  treeTiles: number;
  /** x, y, z, height, turn, frost, hue, size class, light map tile */
  trees: number[][];
  /** ax, ay, az, bx, by, bz, sag */
  strings: number[][];
  smoke: number[][];
  /** x, y, z, size */
  halos: number[][];
  launchPoints: number[][];
  /** x, z, radius */
  pond: number[];
  iceY: number;
  /** radius, height of the rail */
  track: number[];
}

type LitPart = "ground" | "village" | "hotel" | "trees";
type Uniforms = Record<string, THREE.IUniform>;

interface FrameInput {
  dt: number;
  time: number;
  flashes: readonly Flash[];
  camera: THREE.Camera;
}

/** Colours of the three baked sky lights: night window and glow, fire on the right, Christmas tree on the left. */
const SKY_TINTS = [new THREE.Color(0.22, 0.37, 0.56), new THREE.Color(1.15, 0.42, 0.09), new THREE.Color(0.42, 0.16, 0.2)];

/** The baked lamp light is physically modest; the eye wants warmer pools. */
const LAMP_GAIN = 1.45;

/** The church tower of village_houses.py: foot, turn, height of the dials, and how far they stand out from the middle. */
const CHURCH = { x: -10.4, y: -9, z: -28.8, turn: THREE.MathUtils.degToRad(20), dial: 3.45, out: 1.21 };
const DIAL_RADIUS = 0.56;
const METAL = 6;

const TRACK_CENTRE = new THREE.Vector2(0, -10);
const TRAIN_SPEED = 1.35; // metres per second
const CAR_SPACING = 3.55;
const CARS = 4;
const MIDDLE_OF_TRAIN = (CAR_SPACING * (CARS - 1)) / 2;
const REFLECTION_SIZE: Record<Quality, number> = { low: 256, medium: 384, high: 512 };
/** The mirror image in the ice is redrawn every n-th frame; 0 = only once, as seen from the balcony. */
const REFLECTION_INTERVAL: Record<Quality, number> = { low: 0, medium: 6, high: 2 };
/** Turns of the wire in the four sizes of bottle-brush trees (village_trees.py). */
const TREE_TURNS = [9, 12, 15, 20];
const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, -1);
const ONE = new THREE.Vector3(1, 1, 1);
const FLIP_Y = new THREE.Matrix4().makeScale(1, -1, 1);
/** Clip space -1..1 to texture space 0..1. */
const CLIP_TO_UV = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

/** The miniature landscape inside the globe, and the hotel around the suite. */
export class Village {
  readonly group = new THREE.Group();
  /** Brightness of all windows, lamps and bulbs; 1 at rest. */
  lamps = 1;
  /** Tint and strength of the soft light from outside the globe. */
  readonly sky = new THREE.Color(0.105, 0.125, 0.19);
  readonly launchPoints: THREE.Vector3[];
  /** 0..1 while the globe is being shaken. */
  jolt = 0;

  private readonly flashUniforms: FlashUniforms = flashUniforms();
  private readonly shared: Uniforms;
  private readonly materials: THREE.ShaderMaterial[] = [];
  private readonly disposables: { dispose(): void }[] = [];
  private readonly parts = Array.from({ length: CARS + 2 }, () => new THREE.Matrix4());
  private readonly skaters = [new THREE.Vector4(), new THREE.Vector4()];
  private readonly hiddenInIce: THREE.Object3D[] = [];
  private readonly dials = [0, Math.PI / 2].map((side) => {
    const facing = CHURCH.turn + side;
    return new THREE.Matrix4().makeRotationY(facing).setPosition(CHURCH.x + CHURCH.out * Math.sin(facing), CHURCH.y + CHURCH.dial, CHURCH.z + CHURCH.out * Math.cos(facing));
  });
  private readonly hands: THREE.InstancedMesh;
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private readonly mirrorMatrix = new THREE.Matrix4();
  private readonly mirrorTarget: THREE.WebGLRenderTarget;
  private readonly mirror = new THREE.Matrix4();
  private readonly clearColor = new THREE.Color();
  private readonly scratch = { position: new THREE.Vector3(), turn: new THREE.Quaternion(), tilt: new THREE.Quaternion(), axis: new THREE.Vector3(), size: new THREE.Vector2(), matrix: new THREE.Matrix4() };

  private trainAngle = -0.75; // radians along the track, 0 = far edge
  private trainSpeed = TRAIN_SPEED;
  private skateTime = 0;
  /** How much everything on wires is still swinging after a jolt, 0..1. */
  private spring = 0;
  private frame = 0;

  private constructor(private readonly info: VillageInfo, private readonly renderer: THREE.WebGLRenderer, private readonly quality: Quality, assets: Assets) {
    this.launchPoints = info.launchPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    this.shared = {
      ...this.flashUniforms,
      uTime: { value: 0 },
      uLamps: { value: 1 },
      uSky: { value: SKY_TINTS.map(() => new THREE.Color()) },
      uEnvironment: { value: null },
      uHasEnvironment: { value: 0 },
      uDetail: { value: assets.detail },
      uSurface: { value: assets.surface },
      uTrack: { value: new THREE.Vector3(TRACK_CENTRE.x, TRACK_CENTRE.y, info.track[0]) },
      uTrainAngle: { value: 0 },
      uLocomotive: { value: 0 },
      uTrainSpeed: { value: 0 },
      uSpring: { value: 0 },
      uPixel: { value: new THREE.Vector2() },
    };
    this.disposables.push(assets.detail, assets.surface, ...Object.values(assets.textures));
    this.mirrorTarget = new THREE.WebGLRenderTarget(REFLECTION_SIZE[quality], REFLECTION_SIZE[quality], { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.disposables.push(this.mirrorTarget);
    this.mirror.makeScale(1, -1, 1).setPosition(0, 2 * info.iceY, 0);
    this.mirrorCamera.matrixAutoUpdate = this.mirrorCamera.matrixWorldAutoUpdate = false;

    this.addGround(assets);
    this.addIce(assets);
    this.addBuildings(assets);
    this.hands = this.addClockHands(assets);
    this.addMovers(assets);
    this.addTrees(assets);
    this.addStrings();
    this.addSmoke();
    this.addHalos();
    this.placeMovers(0);
    this.setClock(12 * 3600);
  }

  static async load(opts: { quality: Quality; base?: string; renderer: THREE.WebGLRenderer }): Promise<Village> {
    const base = opts.base ?? "/assets/";
    const [info, assets] = await Promise.all([insist(() => ask(`${base}village.json`).then((r) => r.json() as Promise<VillageInfo>)), loadAssets(base, opts)]);
    return new Village(info, opts.renderer, opts.quality, assets);
  }

  /** A picture for glossy surfaces to mirror: equirectangular, linear, with mipmaps (blurred by level). */
  get environment(): THREE.Texture | null {
    return this.shared.uEnvironment.value;
  }

  set environment(texture: THREE.Texture | null) {
    this.shared.uEnvironment.value = texture;
    this.shared.uHasEnvironment.value = texture ? 1 : 0;
  }

  update({ dt, time, flashes, camera }: FrameInput) {
    const step = Math.min(dt, 0.1);
    this.spring = Math.max(this.jolt, this.spring * Math.exp(-step / 1.7));
    this.shared.uTime.value = time;
    this.shared.uLamps.value = this.lamps;
    this.shared.uSpring.value = this.spring;
    SKY_TINTS.forEach((tint, i) => this.shared.uSky.value[i].copy(this.sky).multiply(tint));
    setFlashUniforms(this.flashUniforms, flashes);
    if (camera instanceof THREE.PerspectiveCamera) {
      const perPixel = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / this.renderer.getDrawingBufferSize(this.scratch.size).y;
      this.shared.uPixel.value.set(perPixel, perPixel);
    }

    // The clockwork stops when it is shaken and winds itself up again.
    const wanted = this.jolt > 0.04 ? 0 : TRAIN_SPEED;
    this.trainSpeed += (wanted - this.trainSpeed) * (1 - Math.exp(-step / (wanted ? 2.5 : 0.35)));
    this.trainAngle = (this.trainAngle + (this.trainSpeed * step) / this.info.track[0]) % (Math.PI * 2);
    this.skateTime += step * (this.trainSpeed / TRAIN_SPEED);
    this.placeMovers(time);

    const interval = REFLECTION_INTERVAL[this.quality];
    if (interval === 0) {
      if (this.frame === 0) this.drawReflection(this.balconyCamera());
    } else if (this.frame === 0 || (this.frame % interval === 0 && this.pondInView(camera))) {
      this.drawReflection(camera);
    }
    this.frame++;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.materials.forEach((m) => m.dispose());
    this.disposables.forEach((d) => d.dispose());
    this.group.removeFromParent();
  }

  // ---- building the scene ---------------------------------------------------------------------------------------------------

  private material(vertexShader: string, fragmentShader: string, uniforms: Uniforms = {}, options: THREE.ShaderMaterialParameters = {}) {
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...this.shared, ...uniforms }, ...options });
    this.materials.push(material);
    return material;
  }

  private add(name: string, geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `village ${name}`;
    this.group.add(mesh);
    return mesh;
  }

  private light(part: LitPart, assets: Assets): Uniforms {
    return {
      uLampMap: { value: assets.textures[`${part}-lamps`] },
      uSkyMap: { value: assets.textures[`${part}-sky`] },
      uLightRange: { value: new THREE.Vector2(this.info.ranges[`${part}-lamps`] * LAMP_GAIN, this.info.ranges[`${part}-sky`]) },
    };
  }

  private addGround(assets: Assets) {
    const material = this.material(glsl.GROUND_VERTEX, glsl.GROUND_FRAGMENT, { ...this.light("ground", assets), uGroundMap: { value: assets.textures.ground } });
    this.hiddenInIce.push(this.add("snow", assets.geometry.ground, material));
  }

  private addIce(assets: Assets) {
    const material = this.material(glsl.GROUND_VERTEX, glsl.ICE_FRAGMENT, {
      ...this.light("ground", assets),
      uReflection: { value: this.mirrorTarget.texture },
      uReflectionMatrix: { value: this.mirrorMatrix },
      uPond: { value: new THREE.Vector3(...this.info.pond) },
      uSkaters: { value: this.skaters },
    });
    this.hiddenInIce.push(this.add("ice", assets.geometry.ice, material));
  }

  private addBuildings(assets: Assets) {
    const own = { uDetailGain: { value: this.info.detailGain }, uUvRepeats: { value: this.info.uvRepeats } };
    for (const part of ["village", "hotel"] as const) {
      const mesh = this.add(part, assets.geometry[part], this.material(glsl.STATIC_VERTEX, glsl.STATIC_FRAGMENT, { ...own, ...this.light(part, assets) }));
      if (part === "hotel") this.hiddenInIce.push(mesh);
    }
  }

  /** The hands of the model stand still at four minutes to twelve. They make way for hands that turn. */
  private addClockHands(assets: Assets) {
    const position = assets.geometry.village.getAttribute("position"), tint = assets.geometry.village.getAttribute("_tint");
    const middles = this.dials.map((dial) => new THREE.Vector3().setFromMatrixPosition(dial));
    const p = this.scratch.position;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i);
      const middle = middles.find((m) => m.distanceTo(p) < DIAL_RADIUS * 0.85);
      if (middle && Math.round(tint.getW(i) * 15) === METAL) position.setXYZ(i, middle.x, middle.y, middle.z);
    }
    const [w, long] = [0.026, DIAL_RADIUS * 0.8];
    const hand = new THREE.ShapeGeometry(new THREE.Shape([[-w, -0.09], [w, -0.09], [w * 0.8, long * 0.82], [0, long], [-w * 0.8, long * 0.82]].map(([x, y]) => new THREE.Vector2(x, y))));
    const iron = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.01, 0.009) });
    this.disposables.push(iron);
    const hands = new THREE.InstancedMesh(hand, iron, 2 * this.dials.length);
    hands.name = "village clock hands";
    hands.frustumCulled = false;
    this.disposables.push(hands);
    this.group.add(hands);
    return hands;
  }

  /** Time on the church clock, in seconds since 0:00. */
  setClock(seconds: number) {
    const { turn, position, axis } = this.scratch;
    this.dials.forEach((dial, side) => {
      for (const [k, period, wide, long] of [[0, 43200, 1.4, 0.65], [1, 3600, 1, 1]]) {
        const m = this.scratch.matrix.compose(position.set(0, 0, 0.012 + 0.008 * k), turn.setFromAxisAngle(axis.set(0, 0, 1), -((seconds / period) % 1) * Math.PI * 2), axis.set(wide, long, 1));
        this.hands.setMatrixAt(side * 2 + k, m.premultiply(dial));
      }
    });
    this.hands.instanceMatrix.needsUpdate = true;
  }

  private addMovers(assets: Assets) {
    const material = this.material(glsl.STATIC_VERTEX, glsl.STATIC_FRAGMENT, {
      uDetailGain: { value: this.info.detailGain },
      uUvRepeats: { value: this.info.uvRepeats },
      uPart: { value: this.parts },
      uGroundLamps: { value: assets.textures["ground-lamps"] },
      uGroundLampsRange: { value: this.info.ranges["ground-lamps"] * LAMP_GAIN },
    }, { defines: { MOVERS: "" } });
    this.add("train and skaters", assets.geometry.movers, material).frustumCulled = false;
  }

  private addTrees(assets: Assets) {
    const own = { ...this.light("trees", assets), uBristles: { value: assets.textures.bristles }, uFur: { value: assets.textures.fur }, uTiles: { value: this.info.treeTiles } };
    for (let size = 0; size < 4; size++) {
      const material = this.material(glsl.TREE_VERTEX, glsl.TREE_FRAGMENT, { ...own, uTurns: { value: TREE_TURNS[size] } }, { side: THREE.DoubleSide, alphaToCoverage: true });
      const trees = this.info.trees.filter((t) => t[7] === size);
      const geometry = instanced(assets.geometry[`brush${size}`], trees.length);
      geometry.setAttribute("aPlace", instances(trees.map(([x, y, z, height]) => [x, y, z, height])));
      geometry.setAttribute("aLook", instances(trees.map(([, , , , turn, frost, hue, , tile]) => [turn, frost, hue, tile])));
      this.add(`trees ${size}`, geometry, material).frustumCulled = false;
    }
  }

  /** Bulbs across the square and around the rink, and small coloured ones on the big tree. */
  private addStrings() {
    const random = seeded(12);
    const from: number[][] = [], to: number[][] = [], hang: number[][] = [], color: number[][] = [];
    const warm = [6, 2.1, 0.4];
    this.info.strings.forEach(([ax, ay, az, bx, by, bz, sag], i) => {
      const count = Math.round(Math.hypot(bx - ax, by - ay, bz - az) / 0.47);
      for (let k = 1; k < count; k++) {
        const level = 0.75 + 0.5 * random();
        from.push([ax, ay, az]);
        to.push([bx, by, bz]);
        hang.push([k / count, sag, i * 2.1, 0.058]);
        color.push(warm.map((c) => c * level));
      }
    });
    const [x, y, z, height] = this.info.trees[0];
    const glass = [[9, 4.4, 1.3], [7, 0.7, 0.35], [8, 3.2, 0.5], [1.4, 4.4, 1.3], [1.5, 2.4, 7]];
    for (let k = 0; k < 74; k++) {
      const t = (k + 0.5) / 74, up = 1 - Math.sqrt(t); // even over the cone
      const angle = k * 2.39996, r = (0.165 * (1 - up) * 0.965 + 0.01) * height;
      const p = [x + r * Math.cos(angle), y + (0.12 + 0.85 * up) * height, z + r * Math.sin(angle)];
      from.push(p);
      to.push([p[0] + 0.01, p[1], p[2]]);
      hang.push([0, 0, k, 0.04]);
      color.push(glass[k % glass.length]);
    }
    const drop = new THREE.LatheGeometry([[0, -1.25], [0.56, -1], [0.84, -0.35], [0.4, 0.55], [0, 1.1]].map(([r, h]) => new THREE.Vector2(r, h)), 6);
    const bulbs = instanced(drop, from.length);
    bulbs.setAttribute("aFrom", instances(from));
    bulbs.setAttribute("aTo", instances(to));
    bulbs.setAttribute("aHang", instances(hang));
    bulbs.setAttribute("aColor", instances(color));
    this.add("bulbs", bulbs, this.material(glsl.BULB_VERTEX, glsl.BULB_FRAGMENT)).frustumCulled = false;

    const wire = { aFrom: [] as number[], aTo: [] as number[], aHang: [] as number[] };
    const index: number[] = [];
    const steps = 18;
    this.info.strings.forEach(([ax, ay, az, bx, by, bz, sag], i) => {
      for (let k = 0; k <= steps; k++) {
        for (const side of [-1, 1]) {
          wire.aFrom.push(ax, ay, az);
          wire.aTo.push(bx, by, bz);
          wire.aHang.push(k / steps, sag, i * 2.1, side);
        }
        const a = (i * (steps + 1) + k) * 2;
        if (k < steps) index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    const ribbon = new THREE.BufferGeometry();
    ribbon.setAttribute("position", new THREE.BufferAttribute(new Float32Array(wire.aFrom.length), 3)); // three.js wants one
    ribbon.setAttribute("aFrom", new THREE.Float32BufferAttribute(wire.aFrom, 3));
    ribbon.setAttribute("aTo", new THREE.Float32BufferAttribute(wire.aTo, 3));
    ribbon.setAttribute("aHang", new THREE.Float32BufferAttribute(wire.aHang, 4));
    ribbon.setIndex(index);
    this.add("wires", ribbon, this.material(glsl.WIRE_VERTEX, glsl.WIRE_FRAGMENT, {}, { side: THREE.DoubleSide })).frustumCulled = false;
  }

  private addSmoke() {
    const random = seeded(5);
    const perChimney = this.quality === "low" ? 6 : 10;
    const from: number[][] = [], puff: number[][] = [];
    for (const [x, y, z] of this.info.smoke) {
      const onHotel = y > 0;
      const strength = onHotel ? 1.6 : 0.75 + 0.5 * random();
      if (!onHotel && random() < 0.2) continue; // somebody is out
      for (let k = 0; k < perChimney; k++) {
        from.push([x, y, z]);
        puff.push([k / perChimney + 0.05 * random(), strength, random(), 0]);
      }
    }
    for (let k = 0; k < 9; k++) {
      from.push([0, this.info.track[1] + 1.95, 0]);
      puff.push([k / 9, 0.55, random(), 1]);
    }
    const geometry = instanced(new THREE.PlaneGeometry(2, 2), from.length);
    geometry.setAttribute("aFrom", instances(from));
    geometry.setAttribute("aPuff", instances(puff));
    const mesh = this.add("smoke", geometry, this.material(glsl.SMOKE_VERTEX, glsl.SMOKE_FRAGMENT, {}, { transparent: true, depthWrite: false }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    this.hiddenInIce.push(mesh);
  }

  /** The faint glow of fine snow in the air around every lantern. */
  private addHalos() {
    const geometry = instanced(new THREE.PlaneGeometry(2, 2), this.info.halos.length);
    geometry.setAttribute("aPlace", instances(this.info.halos));
    const mesh = this.add("halos", geometry, this.material(glsl.HALO_VERTEX, glsl.HALO_FRAGMENT, {}, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
  }

  // ---- every frame -------------------------------------------------------------------------------------------------------------

  private placeMovers(time: number) {
    const { position, turn, tilt, axis } = this.scratch;
    const [radius, railY] = this.info.track;
    const wobble = this.spring;
    for (let car = 0; car < CARS; car++) {
      const angle = this.trainAngle - (car * CAR_SPACING) / radius;
      position.set(TRACK_CENTRE.x + radius * Math.sin(angle), railY + 0.02 * wobble * Math.abs(Math.sin(time * 31 + car)), TRACK_CENTRE.y - radius * Math.cos(angle));
      turn.setFromAxisAngle(UP, -angle);
      tilt.setFromAxisAngle(axis.set(1, 0, 0), wobble * 0.09 * Math.sin(time * 17 + car * 1.9) + 0.006 * Math.sin(time * 7 + car * 2));
      this.parts[car].compose(position, turn.multiply(tilt), ONE);
    }
    this.shared.uLocomotive.value = this.trainAngle;
    this.shared.uTrainAngle.value = this.trainAngle - MIDDLE_OF_TRAIN / radius;
    this.shared.uTrainSpeed.value = TRAIN_SPEED / radius;

    // One skater draws a slow eight, the pair turns around itself. A magnet under the ice pulls them along.
    const [pondX, pondZ] = this.info.pond;
    const t = this.skateTime * 0.34;
    const x = pondX + 2.9 * Math.sin(t), z = pondZ + 1.1 + 1.7 * Math.sin(2 * t);
    this.placeSkater(CARS, x, z, Math.atan2(-3.4 * Math.cos(2 * t), 2.9 * Math.cos(t)), time);
    this.placeSkater(CARS + 1, pondX + 0.4 + 0.7 * Math.sin(t * 0.7), pondZ - 2.3 + 0.35 * Math.cos(t * 0.9), -this.skateTime * 0.95, time + 4);
    this.skaters[0].set(x, z, 0.42, 0);
    this.skaters[1].set(this.parts[CARS + 1].elements[12], this.parts[CARS + 1].elements[14], 0.8, 0);
  }

  private placeSkater(part: number, x: number, z: number, heading: number, time: number) {
    const { position, turn, tilt, axis } = this.scratch;
    position.set(x, this.info.iceY, z);
    turn.setFromAxisAngle(UP, heading + this.spring * 0.8 * Math.sin(time * 7.3));
    tilt.setFromAxisAngle(axis.set(Math.sin(time * 1.3), 0, Math.cos(time * 1.7)).normalize(), 0.012 * Math.sin(time * 5) + this.spring * 0.32 * Math.sin(time * 13));
    this.parts[part].compose(position, tilt.multiply(turn), ONE);
  }

  private pondInView(camera: THREE.Camera) {
    const [x, z, radius] = this.info.pond;
    const p = this.scratch.position.set(x, this.info.iceY, z).applyMatrix4(camera.matrixWorldInverse);
    return p.z < radius && p.angleTo(FORWARD) < 1.25;
  }

  /** A guest at the railing who has the whole pond in view. */
  private balconyCamera() {
    const [x, z] = this.info.pond;
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
    camera.position.set(0, 1.62, -5);
    camera.lookAt(x, this.info.iceY, z);
    return camera;
  }

  /** Draws the village upside down, as the eye would see it in the ice. */
  private drawReflection(camera: THREE.Camera) {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const { renderer, mirrorCamera } = this;
    camera.updateMatrixWorld();
    mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    // Mirroring both the world and the image keeps front faces in front.
    mirrorCamera.matrixWorld.copy(this.mirror).multiply(camera.matrixWorld).multiply(FLIP_Y);
    mirrorCamera.matrixWorldInverse.copy(mirrorCamera.matrixWorld).invert();
    this.mirrorMatrix.copy(CLIP_TO_UV).multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);

    const target = renderer.getRenderTarget(), autoClear = renderer.autoClear, clearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    this.hiddenInIce.forEach((o) => (o.visible = false));
    renderer.setRenderTarget(this.mirrorTarget);
    renderer.setClearColor(0x000000, 1);
    renderer.autoClear = true;
    renderer.render(this.group, mirrorCamera);
    renderer.autoClear = autoClear;
    renderer.setClearColor(this.clearColor, clearAlpha);
    renderer.setRenderTarget(target);
    this.hiddenInIce.forEach((o) => (o.visible = true));
  }
}

// ---- loading ------------------------------------------------------------------------------------------------------------------

type GeometryName = "ground" | "ice" | "village" | "hotel" | "movers" | `brush${number}`;
type TextureName = `${LitPart}-${"lamps" | "sky"}` | "ground" | "bristles" | "fur";

interface Assets {
  geometry: Record<GeometryName, THREE.BufferGeometry>;
  textures: Record<TextureName, THREE.Texture>;
  detail: THREE.DataArrayTexture;
  surface: THREE.DataArrayTexture;
}

async function loadAssets(base: string, opts: { quality: Quality; renderer: THREE.WebGLRenderer }): Promise<Assets> {
  const sharp = Math.min(opts.quality === "low" ? 2 : 8, opts.renderer.capabilities.getMaxAnisotropy());
  const texture = async (name: TextureName, configure?: (t: THREE.Texture) => void) => {
    const format = name.includes("-") ? "avif" : "webp"; // light maps are AVIF, see village_export.py
    const t = await insist(() => new THREE.TextureLoader().loadAsync(`${base}village-${name}.${format}`));
    t.flipY = false;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    configure?.(t);
    t.needsUpdate = true;
    return [name, t] as const;
  };
  const mipmapped = (t: THREE.Texture) => {
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = sharp;
  };
  const wrapped = (t: THREE.Texture) => {
    mipmapped(t);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  };
  const [gltf, detail, surface, ...textures] = await Promise.all([
    insist(() => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${base}village.glb`)),
    textureArray(`${base}village-detail.webp`, THREE.SRGBColorSpace, sharp),
    textureArray(`${base}village-surface.webp`, THREE.NoColorSpace, sharp),
    texture("ground", mipmapped), texture("bristles", wrapped), texture("fur", wrapped),
    texture("ground-lamps", mipmapped), texture("ground-sky", mipmapped), texture("village-lamps"), texture("village-sky"),
    texture("hotel-lamps"), texture("hotel-sky"), texture("trees-lamps"), texture("trees-sky"),
  ]);
  const geometry: Partial<Assets["geometry"]> = {};
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) geometry[(o.name || o.parent?.name) as GeometryName] = dequantised(o);
  });
  return { geometry: geometry as Assets["geometry"], textures: Object.fromEntries(textures) as Assets["textures"], detail, surface };
}

/** Mesh compression stores positions as integers and the real size in the node; bake it back in. */
function dequantised(mesh: THREE.Mesh): THREE.BufferGeometry {
  const geometry = mesh.geometry as THREE.BufferGeometry;
  const stored = geometry.getAttribute("position");
  const position = new Float32Array(stored.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < stored.count; i++) p.fromBufferAttribute(stored, i).applyMatrix4(mesh.matrixWorld).toArray(position, i * 3);
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Turns a strip of square tiles into a texture array. */
async function textureArray(url: string, colorSpace: THREE.ColorSpace, anisotropy: number): Promise<THREE.DataArrayTexture> {
  const strip = await insist(() => new THREE.ImageLoader().loadAsync(url));
  const size = strip.width, layers = strip.height / size;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = strip.height;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(strip, 0, 0);
  const texture = new THREE.DataArrayTexture(new Uint8Array(context.getImageData(0, 0, size, strip.height).data.buffer), size, size, layers);
  texture.colorSpace = colorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

function instanced(source: THREE.BufferGeometry, count: number): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(source.index);
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.instanceCount = count;
  return geometry;
}

function instances(rows: number[][]): THREE.InstancedBufferAttribute {
  return new THREE.InstancedBufferAttribute(new Float32Array(rows.flat()), rows[0].length);
}

/** Small repeatable random numbers. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}
