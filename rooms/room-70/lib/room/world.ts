import * as THREE from "three";
import { ask, insist } from "./insist";
import type { Quality } from "./layout";

/**
 * The giants' living room around the snow globe: a Cycles panorama in light layers (tools/blender/world.py),
 * plus everything that moves in it: twinkling lights, candles, flames, the hands and the pendulum of the clock.
 *
 * All of it is background. It is drawn before everything else and ignores depth, so the camera's far plane does not matter.
 */

type Vec3 = [number, number, number];
type DiscKind = "bulb" | "glint" | "star" | "candle" | "town" | "reflection";
/** kind, direction, colour (linear, HDR), angular radius, seed (a light and its mirror image share it) */
type DiscRow = [DiscKind, number, number, number, number, number, number, number, number];
const LAYERS = ["fire", "tree", "night", "globe"] as const;
type LayerName = (typeof LAYERS)[number];

interface WorldData {
  layers: Record<LayerName, { room: string; table: string; scale: number }>;
  /** The part of the panorama that the table pictures cover: u0, u1, top, bottom. */
  tableWindow: [number, number, number, number];
  discs: DiscRow[];
  maskSize: number;
  atlas: [number, number];
  /** Positions in metres of the giants' world, from the eye. */
  clock: { centre: Vec3; right: Vec3; up: Vec3; radius: number; pivot: Vec3; pendulum: number; bob: number; blur: number };
  fire: { base: Vec3; blur: number };
}

/** The panorama was taken from here: the guest's eye on the balcony. */
const EYE = new THREE.Vector3(0, 1.6, -5);
const RADIUS = 700;
/** Warm light of the hotel's own windows on the things around the globe. */
const HOTEL_GLOW = new THREE.Color(1, 0.62, 0.34).multiplyScalar(0.12);

/** How a disc lives: 0 = fairy light, 1 = candle, 2 = far window. */
const BEHAVIOUR: Record<DiscKind, number> = { bulb: 0, glint: 0, star: 0, reflection: 0, candle: 1, town: 2 };

const FLAMES: Record<Quality, number> = { low: 60, medium: 100, high: 130 };
const SPARKS = 7;
/** Widths of the room and the table pictures if smaller than the files. The room is so soft that few people see it. */
const PICTURE_WIDTH: Record<Quality, { room?: number; table?: number }> = { low: { room: 2048, table: 2048 }, medium: { room: 2048 }, high: {} };

const DIRECTION_VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = 0.0; // never clipped by near or far
}`;

const PANORAMA_FRAGMENT = /* glsl */ `
#include <common>
uniform sampler2D uFireMap, uTreeMap, uNightMap, uGlobeMap;
uniform vec2 uFire; // two slightly different flickers: the glow wanders over the walls
uniform float uTree, uNight, uTime;
uniform vec3 uGlobe;
uniform vec4 uWindow; // the part of the sphere that the pictures cover: u0, u1, top, bottom
varying vec3 vDirection;

void main() {
  vec3 d = normalize(vDirection);
  // Same mapping as three's equirectUv(); the pictures are uploaded with their first row on top.
  vec2 uv = vec2(atan(d.z, d.x) * RECIPROCAL_PI2 + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) * RECIPROCAL_PI);
  uv = (uv - uWindow.xz) / (uWindow.yw - uWindow.xz);
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)) + fract(uTime * 7.0)));
  float side = 0.5 + 0.5 * sin(d.z * 3.0 + d.y * 4.0 + 0.6);
  vec3 color = texture2D(uFireMap, uv).rgb * mix(uFire.x, uFire.y, side)
    + texture2D(uTreeMap, uv).rgb * uTree
    + texture2D(uNightMap, uv).rgb * uNight
    + texture2D(uGlobeMap, uv).rgb * uGlobe;
  color *= 1.0 + (noise - 0.5) * vec3(0.016, 0.016, 0.031); // hides the steps of 11-bit floats
  vec2 inside = smoothstep(vec2(0.0), vec2(0.03, 0.12), min(uv, 1.0 - uv)); // only the sharper table part is blended
  gl_FragColor = vec4(color, inside.x * inside.y);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * Runs once per picture. The files hold the fourth root of the light in 8 bits, and WebP leaves faint blocks in dark
 * gradients. This averages neighbours that differ by no more than such a step, and writes linear light in floats.
 */
const REFINE_FRAGMENT = /* glsl */ `
uniform sampler2D uSource;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 centre = texture2D(uSource, vUv).rgb;
  vec4 sum = vec4(centre, 1.0);
  float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < 28; i++) {
    float a = turn + float(i) * 2.3999632;
    vec3 near = texture2D(uSource, vUv + vec2(cos(a), sin(a)) * uTexel * 15.0 * sqrt((float(i) + 0.5) / 28.0)).rgb;
    vec3 difference = abs(near - centre) * 255.0;
    float weight = 1.0 - smoothstep(2.0, 5.0, max(difference.r, max(difference.g, difference.b)));
    sum += vec4(near, 1.0) * weight;
  }
  vec3 code = sum.rgb / sum.a;
  code *= code;
  gl_FragColor = vec4(code * code, 1.0);
}`;

/** Puts a quad around a direction; shared by the discs and the flames. */
const DISC_POSITION = /* glsl */ `
vec4 discPosition(vec3 direction, vec2 corner, vec2 radius) {
  vec3 right = normalize(cross(direction, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, direction);
  vec3 p = direction + right * corner.x * radius.x + up * corner.y * radius.y;
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(p * ${RADIUS.toFixed(1)}, 1.0);
  clip.z = 0.0;
  return clip;
}`;

const HASH = /* glsl */ `
float hash(float n) { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
float wander(float t, float seed) { // smooth noise in -1..1
  float i = floor(t), f = fract(t);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash(i + seed * 57.0), hash(i + 1.0 + seed * 57.0), f) * 2.0 - 1.0;
}`;

const DISCS_VERTEX = /* glsl */ `
attribute vec3 aDirection;
attribute vec3 aColor;
attribute vec4 aShape; // radius, mask index, behaviour, seed
uniform vec4 uLevels; // tree, fire, night, time
uniform vec2 uAtlas; // masks per row, number of rows
varying vec2 vCorner;
varying vec2 vMask;
varying vec3 vColor;
varying float vSoft;
${HASH}
${DISC_POSITION}

void main() {
  float time = uLevels.w, seed = aShape.w;
  float speed = 0.5 + hash(seed) * 0.9;
  vec2 radius = vec2(aShape.x);
  float level;
  vSoft = 0.09;
  if (aShape.z == 1.0) {
    float flicker = wander(time * 2.3, seed) * 0.5 + wander(time * 7.1, seed + 3.0) * 0.3;
    level = uLevels.y * (1.0 + 0.22 * flicker);
    radius *= vec2(1.0, 1.30 + 0.07 * flicker);
    vSoft = 0.22;
  } else if (aShape.z == 2.0) {
    level = uLevels.z * (1.0 + 0.25 * wander(time * 1.7, seed));
  } else {
    // Most bulbs only breathe. Every sixth fades slowly down and up again.
    float breath = 1.0 + 0.13 * wander(time * speed * 1.6, seed);
    float fade = mix(1.0, 0.18 + 0.95 * smoothstep(-0.55, 0.5, sin(time * speed * 0.8 + seed)), step(0.835, hash(seed + 40.0)));
    level = uLevels.x * breath * fade;
  }
  vColor = aColor * level;
  vCorner = position.xy * 1.05;
  vec2 cell = vec2(mod(aShape.y, uAtlas.x), floor(aShape.y / uAtlas.x));
  vMask = (cell + 0.5 + vec2(vCorner.x, -vCorner.y) * 0.5) / uAtlas;
  gl_Position = discPosition(aDirection, vCorner, radius);
}`;

const DISCS_FRAGMENT = /* glsl */ `
uniform sampler2D uMasks;
varying vec2 vCorner;
varying vec2 vMask;
varying vec3 vColor;
varying float vSoft;
void main() {
  float r = length(vCorner);
  float disc = 1.0 - smoothstep(1.0 - max(vSoft, fwidth(r) * 1.5), 1.0, r);
  float rim = smoothstep(0.55, 0.96, r);
  float seen = smoothstep(0.25, 0.75, texture2D(uMasks, vMask).r); // twigs cut into the disc
  vec3 fringe = mix(vec3(0.94), vec3(1.22, 1.30, 1.34), rim);
  gl_FragColor = vec4(vColor * fringe * disc * seen, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * A fire far out of focus is a sum of overlapping discs. Every instance is a bit of flame that is born over the embers,
 * rises in one of a few tongues, cools down and fades. The last ones are sparks.
 */
const FLAMES_VERTEX = /* glsl */ `
attribute float aIndex;
uniform vec3 uBase; // metres from the eye
uniform float uBlur, uTime, uLevel;
uniform vec2 uCounts; // all, flames
varying vec2 vCorner;
varying vec3 vColor;
varying float vSoft;
${HASH}
${DISC_POSITION}

void main() {
  float a = hash(aIndex), b = hash(aIndex + 300.0), c = hash(aIndex + 600.0);
  bool spark = aIndex >= uCounts.y;
  float life = uTime * (spark ? 0.32 + 0.2 * b : 0.75 + 0.55 * b) + a * 9.0;
  float turn = floor(life);
  life = fract(life);
  float jitter = hash(aIndex + turn * 17.0) - 0.5;

  float tongue = floor(c * 5.0);
  float place = (tongue - 2.0) * 0.105 + 0.035 * wander(uTime * 0.35, tongue);
  float tall = (0.40 - 0.10 * abs(tongue - 2.0)) * (0.80 + 0.32 * wander(uTime * 1.5, tongue + 9.0) + 0.16 * wander(uTime * 4.3, tongue + 20.0));
  float rise = pow(life, 0.85);
  float across = place * (1.0 - 0.45 * rise) + jitter * 0.12 * (1.0 - 0.75 * rise) + 0.055 * rise * wander(uTime * 1.9 - rise * 2.2, tongue + 31.0);
  float up = 0.02 + tall * rise;
  float heat = (1.0 - rise) * smoothstep(0.0, 0.10, life);
  vColor = mix(vec3(0.60, 0.060, 0.004), vec3(1.0, 0.31, 0.045), smoothstep(0.0, 0.6, heat)) * (0.14 + 1.2 * heat) * smoothstep(0.0, 0.15, 1.0 - life);
  vec2 radius = vec2(uBlur) * vec2(1.05, 1.35) * (1.0 + 0.25 * (1.0 - rise));
  vSoft = 0.55;
  if (spark) {
    across = jitter * 0.45 + 0.05 * sin(uTime * 2.0 + a * 40.0) * life;
    up = 0.08 + 0.52 * life;
    vColor = vec3(1.0, 0.26, 0.03) * 0.6 * step(0.55, hash(aIndex + turn * 5.0)) * smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.55, 0.95, life));
    radius = vec2(uBlur);
    vSoft = 0.12;
  }
  vColor *= uLevel * 200.0 / uCounts.y;
  vCorner = position.xy * 1.05;
  gl_Position = discPosition(normalize(uBase + vec3(0.0, up, across)), vCorner, radius);
}`;

const FLAMES_FRAGMENT = /* glsl */ `
varying vec2 vCorner;
varying vec3 vColor;
varying float vSoft;
void main() {
  gl_FragColor = vec4(vColor * (1.0 - smoothstep(1.0 - vSoft, 1.0, length(vCorner))), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A flat piece of the clock: `position` is in metres of the clock's plane. */
const CLOCK_VERTEX = /* glsl */ `
uniform vec3 uCentre, uRight, uUp;
uniform float uSize;
varying vec2 vPlane;
void main() {
  vPlane = position.xy;
  vec3 p = uCentre + (uRight * position.x + uUp * position.y) * uSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p * ${(RADIUS / 3).toFixed(1)}, 1.0);
  gl_Position.z = 0.0;
}`;

/** How much of the lens an edge covers, d = distance to the edge, b = blur radius. */
const EDGE = /* glsl */ `
float edge(float d, float b) { return smoothstep(-b, b, d); }`;

const HANDS_FRAGMENT = /* glsl */ `
uniform vec2 uHands; // angles of the hour and the minute hand
uniform float uBlur, uLight;
varying vec2 vPlane;
${EDGE}

/** A tapered hand with a ring-like swelling, drawn upwards from the centre. */
float hand(vec2 p, float angle, float reach, float width, float swell) {
  float s = sin(angle), c = cos(angle);
  vec2 q = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  float t = q.y / reach;
  float w = width * mix(1.0, 0.42, clamp(t, 0.0, 1.0)) + swell * exp(-pow((t - 0.70) * 9.0, 2.0));
  float body = edge(q.x + w, uBlur) - edge(q.x - w, uBlur);
  return body * (edge(q.y + 0.13, uBlur) - edge(q.y - reach, uBlur));
}

float hands(vec2 p) {
  float hour = hand(p, uHands.x, 0.53, 0.040, 0.050), minute = hand(p, uHands.y, 0.84, 0.030, 0.014);
  float boss = 1.0 - edge(length(p) - 0.065, uBlur);
  return max(max(hour, minute), boss);
}

void main() {
  float ink = hands(vPlane);
  float shadow = hands(vPlane + vec2(-0.035, 0.045)) * 0.34; // the light comes from the upper left
  float cover = 1.0 - (1.0 - ink) * (1.0 - shadow);
  gl_FragColor = vec4(vec3(0.012, 0.011, 0.014) * uLight, cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const PENDULUM_FRAGMENT = /* glsl */ `
uniform float uSwing, uBlur, uLight, uFire, uLength;
varying vec2 vPlane; // unit: radius of the bob; origin: the pivot
${EDGE}
void main() {
  float s = sin(uSwing), c = cos(uSwing);
  vec2 p = vec2(vPlane.x * c - vPlane.y * s, vPlane.x * s + vPlane.y * c) + vec2(0.0, uLength);
  float r = length(p);
  float bob = 1.0 - edge(r - 1.0, uBlur);
  float rod = (edge(p.x + 0.07, uBlur) - edge(p.x - 0.07, uBlur)) * edge(p.y - 0.9, uBlur) * smoothstep(uLength - 2.6, uLength - 4.4, p.y);
  // Polished brass: the warm tree on its left, a little fire on its right, dark in between.
  float ring = smoothstep(0.55, 0.85, r);
  vec3 brass = vec3(1.0, 0.40, 0.07);
  vec3 shine = brass * (0.02 + uLight * (0.17 * smoothstep(0.15, 1.1, dot(p, vec2(-0.75, 0.62))) + 0.035 * ring) + uFire * 0.07 * smoothstep(0.35, 1.1, dot(p, vec2(0.92, 0.1))));
  gl_FragColor = vec4(shine, max(bob, rod * 0.8));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Additive or alpha-blended background material. `transparent` stays off so that three keeps it in the first pass. */
function backgroundMaterial(parameters: THREE.ShaderMaterialParameters, blending: "none" | "add" | "over") {
  const material = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, ...parameters });
  if (blending === "none") return material;
  material.blending = THREE.CustomBlending;
  material.blendSrc = blending === "add" ? THREE.OneFactor : THREE.SrcAlphaFactor;
  material.blendDst = blending === "add" ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = THREE.ZeroFactor; // the picture stays opaque
  material.blendDstAlpha = THREE.OneFactor;
  return material;
}

function backgroundMesh(geometry: THREE.BufferGeometry, material: THREE.Material, order: number) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order - 1000;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function instancedQuad(count: number) {
  const quad = new THREE.PlaneGeometry(2, 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute("position", quad.getAttribute("position"));
  geometry.instanceCount = count;
  return geometry;
}

async function loadPicture(url: string, width?: number) {
  const picture = await insist(() => ask(url).then((r) => r.blob()));
  const options: ImageBitmapOptions = { colorSpaceConversion: "none", premultiplyAlpha: "none" };
  if (width) Object.assign(options, { resizeWidth: width, resizeQuality: "high" });
  const texture = new THREE.Texture(await createImageBitmap(picture, options));
  texture.flipY = false;
  texture.generateMipmaps = false; // everything is soft already; and without mipmaps there is no seam at -X
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** Frees a loaded picture. */
function discard(texture: THREE.Texture) {
  texture.dispose();
  (texture.image as ImageBitmap).close();
}

function refine(renderer: THREE.WebGLRenderer, source: THREE.Texture): THREE.WebGLRenderTarget {
  const { width, height } = source.image as ImageBitmap;
  // 11-bit floats take no more memory than the picture did, but not every phone can draw into them.
  const packed = renderer.extensions.has("EXT_color_buffer_float");
  const target = new THREE.WebGLRenderTarget(width, height, {
    format: packed ? THREE.RGBFormat : THREE.RGBAFormat,
    type: packed ? THREE.UnsignedInt101111Type : THREE.HalfFloatType,
    wrapS: THREE.RepeatWrapping,
    minFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: false,
  });
  const material = new THREE.ShaderMaterial({
    uniforms: { uSource: { value: source }, uTexel: { value: new THREE.Vector2(1 / width, 1 / height) } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: REFINE_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(quad, new THREE.Camera());
  renderer.setRenderTarget(previous);
  quad.geometry.dispose();
  material.dispose();
  return target;
}

/** Smooth random function of time in -1..1. */
function wander(t: number, seed: number) {
  const hash = (n: number) => {
    const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
  };
  const i = Math.floor(t);
  const f = t - i;
  return hash(i) + (hash(i + 1) - hash(i)) * f * f * (3 - 2 * f);
}

/** Mostly calm, with quick small flutters and now and then a deeper breath. */
function flicker(t: number, seed: number) {
  const gust = Math.max(0, wander(t * 0.31, seed + 5) - 0.35);
  const slow = 0.08 * wander(t * 1.1, seed);
  const quick = (0.055 + 0.16 * gust) * wander(t * 3.7, seed + 1);
  const flutter = (0.03 + 0.08 * gust) * wander(t * 9.3, seed + 2);
  return 1 + slow + quick + flutter - 0.1 * gust;
}

export class GiantWorld {
  /** Add this to the scene. Rotate it around the globe's centre when the globe is shaken. */
  readonly group = new THREE.Group();
  /** Brightness of the light groups; 1 is normal. Lights and flames follow. */
  readonly levels = { fire: 1, tree: 1, night: 1 };
  /** Light from inside the globe on the room, e.g. from fireworks: linear colour, about 0..2. */
  readonly flash = new THREE.Color(0, 0, 0);

  #flicker = 1;
  readonly #scales: Record<LayerName, number>;
  readonly #meshes: THREE.Mesh[] = [];
  readonly #masks: THREE.Texture;
  /** The pictures of all layers: first as loaded, after the first render the refined ones. */
  readonly #maps: { value: THREE.Texture }[] = [];
  #refined: THREE.WebGLRenderTarget[] = [];
  readonly #light;
  readonly #discs;
  readonly #flames;
  readonly #hands;
  readonly #pendulum;
  #environment: THREE.WebGLRenderTarget | null = null;
  #cube: THREE.WebGLCubeRenderTarget | null = null;

  static async load({ quality, base = "/assets/" }: { quality: Quality; base?: string }): Promise<GiantWorld> {
    const data = await insist(() => ask(`${base}world.json`).then((r) => r.json() as Promise<WorldData>));
    const width = PICTURE_WIDTH[quality];
    const [room, table, masks] = await Promise.all([
      Promise.all(LAYERS.map((name) => loadPicture(base + data.layers[name].room, width.room))),
      Promise.all(LAYERS.map((name) => loadPicture(base + data.layers[name].table, width.table))),
      loadPicture(`${base}world-bokeh.webp`),
    ]);
    return new GiantWorld(data, room, table, masks, FLAMES[quality]);
  }

  private constructor(data: WorldData, room: THREE.Texture[], table: THREE.Texture[], masks: THREE.Texture, flames: number) {
    const { layers, clock, discs, fire } = data;
    this.#masks = masks;
    this.#scales = { fire: layers.fire.scale, tree: layers.tree.scale, night: layers.night.scale, globe: layers.globe.scale };

    // The panorama, and over it a band around the horizon with twice as many pixels.
    this.#light = {
      uFire: { value: new THREE.Vector2(1, 1) },
      uTree: { value: 1 },
      uNight: { value: 1 },
      uGlobe: { value: new THREE.Color() },
      uTime: { value: 0 },
    };
    const [u0, u1, top, bottom] = data.tableWindow;
    const turn = Math.PI * 2;
    const band = new THREE.SphereGeometry(RADIUS, 40, 6, (1 - u1) * turn, (u1 - u0) * turn, top * Math.PI, (bottom - top) * Math.PI);
    this.#addPanorama(new THREE.SphereGeometry(RADIUS, 48, 32), room, [0, 1, 0, 1], "none");
    this.#addPanorama(band, table, data.tableWindow, "over");

    // The clock's hands and pendulum. Their shaders measure in dial radii and in bob radii.
    const vector = (v: Vec3) => ({ value: new THREE.Vector3(...v) });
    const plane = { uRight: vector(clock.right), uUp: vector(clock.up) };
    const blur = clock.blur * Math.hypot(...clock.centre);
    this.#hands = {
      ...plane,
      uCentre: vector(clock.centre),
      uSize: { value: clock.radius },
      uBlur: { value: blur / clock.radius },
      uHands: { value: new THREE.Vector2() },
      uLight: { value: 1 },
    };
    this.#add(new THREE.PlaneGeometry(2, 2), backgroundMaterial({ uniforms: this.#hands, vertexShader: CLOCK_VERTEX, fragmentShader: HANDS_FRAGMENT }, "over"), 1);
    const length = clock.pendulum / clock.bob;
    this.#pendulum = {
      ...plane,
      uCentre: vector(clock.pivot),
      uSize: { value: clock.bob },
      uBlur: { value: blur / clock.bob },
      uLength: { value: length },
      uSwing: { value: 0 },
      uLight: { value: 1 },
      uFire: { value: 1 },
    };
    const swingRoom = new THREE.PlaneGeometry(4, length).translate(0, -length / 2 - 1.4, 0);
    this.#add(swingRoom, backgroundMaterial({ uniforms: this.#pendulum, vertexShader: CLOCK_VERTEX, fragmentShader: PENDULUM_FRAGMENT }, "over"), 1);

    // Every small light is one disc.
    this.#discs = {
      uLevels: { value: new THREE.Vector4(1, 1, 1, 0) },
      uMasks: { value: masks },
      uAtlas: { value: new THREE.Vector2(...data.atlas).divideScalar(data.maskSize) },
    };
    const quads = instancedQuad(discs.length);
    const attribute = (name: string, size: number, values: number[]) => quads.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), size));
    attribute("aDirection", 3, discs.flatMap(([, x, y, z]) => [x, y, z]));
    attribute("aColor", 3, discs.flatMap(([, , , , r, g, b]) => [r, g, b]));
    attribute("aShape", 4, discs.flatMap(([kind, , , , , , , radius, seed], i) => [radius, i, BEHAVIOUR[kind], seed]));
    this.#add(quads, backgroundMaterial({ uniforms: this.#discs, vertexShader: DISCS_VERTEX, fragmentShader: DISCS_FRAGMENT }, "add"), 2);

    // The flames and a few sparks.
    const count = flames + SPARKS;
    this.#flames = {
      uBase: vector(fire.base),
      uBlur: { value: fire.blur },
      uCounts: { value: new THREE.Vector2(count, flames) },
      uTime: { value: 0 },
      uLevel: { value: 1 },
    };
    const particles = instancedQuad(count);
    particles.setAttribute("aIndex", new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => i), 1));
    this.#add(particles, backgroundMaterial({ uniforms: this.#flames, vertexShader: FLAMES_VERTEX, fragmentShader: FLAMES_FRAGMENT }, "add"), 2);

    this.setClock(12 * 3600 - 300);
    this.update({ dt: 0, time: 0 });
  }

  #add(geometry: THREE.BufferGeometry, material: THREE.Material, order: number) {
    const mesh = backgroundMesh(geometry, material, order);
    mesh.position.copy(EYE);
    mesh.updateMatrix();
    this.#meshes.push(mesh);
    this.group.add(mesh);
    return mesh;
  }

  #addPanorama(geometry: THREE.BufferGeometry, pictures: THREE.Texture[], window: number[], blending: "none" | "over") {
    const maps = pictures.map((value) => ({ value }));
    const [uFireMap, uTreeMap, uNightMap, uGlobeMap] = maps;
    const uniforms = { ...this.#light, uFireMap, uTreeMap, uNightMap, uGlobeMap, uWindow: { value: new THREE.Vector4(...window) } };
    const mesh = this.#add(geometry, backgroundMaterial({ side: THREE.BackSide, uniforms, vertexShader: DIRECTION_VERTEX, fragmentShader: PANORAMA_FRAGMENT }, blending), 0);
    this.#maps.push(...maps);
    mesh.onBeforeRender = (renderer) => this.#refineMaps(renderer);
  }

  /** Happens with the first render or the first environment map, whichever comes first. */
  #refineMaps(renderer: THREE.WebGLRenderer) {
    if (this.#refined.length) return;
    this.#refined = this.#maps.map((map) => refine(renderer, map.value));
    this.#maps.forEach((map, i) => {
      discard(map.value);
      map.value = this.#refined[i].texture;
    });
  }

  /** The current flicker of the fire, around 1. Multiply other fire light with it. */
  get fire() {
    return this.#flicker;
  }

  /** Time on the 12-hour dial in seconds since 0:00. */
  setClock(seconds: number) {
    const turn = Math.PI * 2;
    this.#hands.uHands.value.set(((seconds / 43200) % 1) * turn, ((seconds / 3600) % 1) * turn);
  }

  update({ time }: { dt: number; time: number }) {
    const { fire, tree, night } = this.levels;
    this.#flicker = flicker(time, 1);
    const scales = this.#scales;
    const light = this.#light;
    const clock = time % 3600; // shaders have only 32 bits
    light.uFire.value.set(this.#flicker, flicker(time - 0.07, 1) * 0.6 + flicker(time, 4) * 0.4).multiplyScalar(fire * scales.fire);
    light.uTree.value = tree * scales.tree;
    light.uNight.value = night * scales.night;
    light.uGlobe.value.copy(HOTEL_GLOW).add(this.flash).multiplyScalar(scales.globe);
    light.uTime.value = clock;
    this.#discs.uLevels.value.set(tree, fire, night, clock);
    this.#flames.uTime.value = clock;
    this.#flames.uLevel.value = fire * this.#flicker;
    this.#hands.uLight.value = tree;
    this.#pendulum.uLight.value = tree;
    this.#pendulum.uFire.value = fire * this.#flicker;
    this.#pendulum.uSwing.value = 0.115 * Math.sin(time * Math.PI);
  }

  /** The room as a filtered environment map (PMREM) for `envMap` or `scene.environment`. Rendered once, then kept. */
  environment(renderer: THREE.WebGLRenderer): THREE.Texture {
    if (!this.#environment) {
      this.#refineMaps(renderer);
      const scene = this.#copyAtOrigin();
      const generator = new THREE.PMREMGenerator(renderer);
      this.#environment = generator.fromScene(scene, 0, 0.1, 1000);
      generator.dispose();
    }
    return this.#environment.texture;
  }

  /** The same as a plain cube map with mipmaps, for own shaders: textureCube(map, worldDirection). */
  environmentCube(renderer: THREE.WebGLRenderer, size = 256): THREE.CubeTexture {
    if (!this.#cube) {
      this.#refineMaps(renderer);
      this.#cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
      const toneMapping = renderer.toneMapping;
      renderer.toneMapping = THREE.NoToneMapping;
      new THREE.CubeCamera(0.1, 1000, this.#cube).update(renderer, this.#copyAtOrigin());
      renderer.toneMapping = toneMapping;
    }
    return this.#cube.texture;
  }

  #copyAtOrigin() {
    const scene = new THREE.Scene();
    for (const mesh of this.#meshes) {
      const copy = new THREE.Mesh(mesh.geometry, mesh.material);
      copy.frustumCulled = false;
      copy.renderOrder = mesh.renderOrder;
      scene.add(copy);
    }
    return scene;
  }

  dispose() {
    for (const mesh of this.#meshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    discard(this.#masks);
    if (this.#refined.length) this.#refined.forEach((target) => target.dispose());
    else this.#maps.forEach((map) => discard(map.value));
    this.#environment?.dispose();
    this.#cube?.dispose();
    this.group.removeFromParent();
  }
}
