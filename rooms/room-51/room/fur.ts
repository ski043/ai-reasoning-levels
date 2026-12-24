import * as THREE from "three";

/**
 * Shell fur in one draw call.
 *
 * The skin is drawn many times, each copy a little further out, and the fragment shader keeps only what lies inside a
 * strand. Strands grow from a jittered grid that is projected onto the resting mesh along its dominant axis, so they stay
 * put when the animal moves, blinks (morph targets) or bends (skinning).
 *
 * The mesh may bring vertex attributes:
 *   color (vec4)  rgb = linear fur colour, a = fur length 0..1 (0 = bare, shiny skin: noses, lips, paw pads)
 *   _comb (vec3)  the way the coat lies, in object space; its length (0..1) says how flat
 *   _ao   (float) soft shadow, 0..1
 */

export type FurLight = {
  /** Light from everywhere. */
  ambient: { value: THREE.Color };
  /** World direction from the animal towards the main light. */
  keyDirection: { value: THREE.Vector3 };
  keyColor: { value: THREE.Color };
  /** World direction towards the light behind the animal; it sets the outline of the coat aglow. */
  rimDirection: { value: THREE.Vector3 };
  rimColor: { value: THREE.Color };
};

export type FurOptions = {
  /** Number of layers, at most 22. Fewer are drawn where the fur is short. */
  shells: number;
  /** Length of the longest hair, in object units. */
  length: number;
  /** Hairs per object unit, along one direction. */
  density: number;
  /** 0 = every hair for itself, 1 = tufted, tousled coat. */
  curl?: number;
  /** 1 = normal; more makes a denser coat. */
  thickness?: number;
  light: FurLight;
};

/** A light of its own: warm lamps in front and above, the Christmas tree behind. Change the values at will. */
export function furLight(): FurLight {
  return {
    ambient: { value: new THREE.Color(0.11, 0.105, 0.13) },
    keyDirection: { value: new THREE.Vector3(0.42, 0.5, 0.8).normalize() },
    keyColor: { value: new THREE.Color(4.1, 3.0, 1.95) },
    rimDirection: { value: new THREE.Vector3(-0.45, 0.6, -0.7).normalize() },
    rimColor: { value: new THREE.Color(1.9, 1.05, 0.55) },
  };
}

const CELLS = 96;
const TUFTS = 11;
const SIZE = 1024;
let strands: THREE.DataTexture | undefined;
let tufts: THREE.DataTexture | undefined;

function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function texture(data: Uint8Array, size: number) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** R: how high a hair still is at this spot. G, B: two random numbers of that hair. Tiles seamlessly. */
function strandTexture() {
  if (strands) return strands;
  const data = new Uint8Array(SIZE * SIZE * 4);
  const rnd = random(51);
  const layers: [cells: number, radius: number, low: number, high: number][] = [
    [Math.round(CELLS * 1.55), 0.8, 0.22, 0.55],
    [CELLS, 0.66, 0.55, 1],
  ];
  for (const [cells, spread, low, high] of layers) {
    const cell = SIZE / cells;
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const cx = (i + 0.5 + (rnd() - 0.5) * 0.95) * cell;
        const cy = (j + 0.5 + (rnd() - 0.5) * 0.95) * cell;
        const tall = low + (high - low) * Math.pow(rnd(), 0.8);
        const radius = cell * spread * (0.75 + 0.5 * rnd());
        const a = Math.floor(rnd() * 256);
        const b = Math.floor(rnd() * 256);
        const reach = Math.ceil(radius);
        for (let y = Math.floor(cy) - reach; y <= cy + reach; y++) {
          for (let x = Math.floor(cx) - reach; x <= cx + reach; x++) {
            const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / radius;
            if (d >= 1) continue;
            const h = tall * (1 - Math.pow(d, 1.7)) * 255;
            const k = (((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)) * 4;
            if (h <= data[k]) continue;
            data[k] = h;
            data[k + 1] = a;
            data[k + 2] = b;
            data[k + 3] = 255;
          }
        }
      }
    }
  }
  return (strands = texture(data, SIZE));
}

/** RG: direction to the middle of the tuft this spot belongs to. B: 1 in its middle, 0 at its edge. A: random number of the tuft. */
function tuftTexture() {
  if (tufts) return tufts;
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const rnd = random(7);
  const points = Array.from({ length: TUFTS * TUFTS }, (_, k) => [
    (k % TUFTS) + 0.5 + (rnd() - 0.5) * 0.8,
    Math.floor(k / TUFTS) + 0.5 + (rnd() - 0.5) * 0.8,
    rnd(),
  ]);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = ((x + 0.5) / size) * TUFTS;
      const py = ((y + 0.5) / size) * TUFTS;
      let f1 = 9;
      let f2 = 9;
      let best = [0, 0, 0];
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const cx = Math.floor(px) + i;
          const cy = Math.floor(py) + j;
          const p = points[((cy + TUFTS) % TUFTS) * TUFTS + ((cx + TUFTS) % TUFTS)];
          const dx = p[0] + cx - ((cx + TUFTS) % TUFTS) - px;
          const dy = p[1] + cy - ((cy + TUFTS) % TUFTS) - py;
          const d = Math.hypot(dx, dy);
          if (d < f1) {
            f2 = f1;
            f1 = d;
            best = [dx, dy, p[2]];
          } else if (d < f2) f2 = d;
        }
      }
      const k = (y * size + x) * 4;
      data[k] = THREE.MathUtils.clamp(best[0] * 0.5 + 0.5, 0, 1) * 255;
      data[k + 1] = THREE.MathUtils.clamp(best[1] * 0.5 + 0.5, 0, 1) * 255;
      data[k + 2] = THREE.MathUtils.clamp((f2 - f1) * 1.15, 0, 1) * 255;
      data[k + 3] = best[2] * 255;
    }
  }
  return (tufts = texture(data, size));
}

const vertexShader = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
attribute vec3 _comb;
attribute float _ao;
attribute float reach;
uniform float shells, furLength, curl;
varying vec3 vRoot, vRestNormal, vRestView, vRestLean, vWorld, vNormalW, vStrand;
varying vec4 vFur;     // colour, length 0..1
varying vec2 vLayer;   // height within the coat 0..1, shadow

float wave(vec3 p) { return sin(p.x + 1.7 * sin(p.y * 0.8 + p.z)) * cos(p.y * 1.1 - p.z * 0.7); }

void main() {
  float layer = 1.0 - float(gl_InstanceID) / (shells - 1.0);   // the outermost layer is drawn first and hides the rest
  float h = layer / max(sqrt(color.a), 0.04);
  if (layer > 0.0 && layer > sqrt(reach) + 0.5 / shells) {     // nothing grows this high around here
    gl_Position = vec4(0.0 / 0.0);
    vLayer = vec2(9.0, 0.0);
    return;
  }
  #include <beginnormal_vertex>
  #include <morphinstance_vertex>
  #include <morphnormal_vertex>
  vec3 transformed = vec3(position);
  #include <morphtarget_vertex>
  vec3 comb = _comb;
  mat3 toWorld = mat3(modelMatrix);
  vec4 at = vec4(transformed, 1.0);
  #ifdef USE_SKINNING
    mat4 boneMatX = getBoneMatrix(skinIndex.x);
    mat4 boneMatY = getBoneMatrix(skinIndex.y);
    mat4 boneMatZ = getBoneMatrix(skinIndex.z);
    mat4 boneMatW = getBoneMatrix(skinIndex.w);
    mat4 skin = skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW;
    skin = bindMatrixInverse * skin * bindMatrix;
    at = skin * at;
    toWorld = toWorld * mat3(skin);
  #endif
  vec3 n = normalize(objectNormal);
  float size = furLength * color.a;
  // tousled: neighbouring patches of the coat do not lie in quite the same direction
  vec3 q = position * (2.2 / max(furLength, 0.05));
  vec3 toss = vec3(wave(q), wave(q.yzx + 3.1), wave(q.zxy + 7.7));
  comb += (toss - n * dot(toss, n)) * 0.28 * curl * smoothstep(0.1, 0.5, color.a);
  comb -= n * dot(comb, n);
  float lean = min(length(comb), 0.96);
  float up = sqrt(1.0 - lean * lean);
  // a hair leaves the skin at an angle and bends further over towards its tip
  vec3 grow = n * (h * mix(1.0, up, 0.45 + 0.55 * h)) + comb * h * (0.55 + 0.45 * h);
  vec3 along = n * mix(1.0, up, h) + comb * (0.55 + 0.9 * h);
  vec3 world = (modelMatrix * at).xyz;
  vNormalW = normalize(toWorld * n);
  vec3 offset = toWorld * (grow * size);
  offset.y -= length(offset) * 0.16 * h * h;                    // weight
  world += offset;
  vStrand = toWorld * along;
  vRoot = position;
  vRestNormal = normal;
  vec3 look = cameraPosition - world;
  vRestView = transpose(toWorld) * look / dot(toWorld[0], toWorld[0]);
  vRestLean = comb * (0.55 + 0.9 * h) * size;
  vWorld = world;
  vFur = color;
  vLayer = vec2(h, _ao);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

const fragmentShader = /* glsl */ `
#include <common>
uniform sampler2D strandMap, tuftMap;
uniform float shells, furLength, density, curl, thickness;
uniform vec3 ambient, keyDirection, keyColor, rimDirection, rimColor;
varying vec3 vRoot, vRestNormal, vRestView, vRestLean, vWorld, vNormalW, vStrand;
varying vec4 vFur;
varying vec2 vLayer;

vec3 seed;      // two random numbers of the hair we hit, one of its tuft
vec2 ddxA, ddyA;

float field(vec2 uv, vec2 gx, vec2 gy, float h, float share, inout float best) {
  float scale = 1.0 / ${CELLS.toFixed(1)};
  vec4 tuft = textureLod(tuftMap, uv * scale * 0.62, 0.0);
  float wild = curl * smoothstep(0.12, 0.6, vFur.a);
  float pull = wild * 0.42 * h * h;
  vec2 root = uv - (tuft.rg - 0.5) * 2.0 * (pull / (1.0 - pull)) * (${CELLS.toFixed(1)} / (0.62 * ${TUFTS.toFixed(1)}));
  vec4 hair = textureGrad(strandMap, root * scale, gx * scale, gy * scale);
  float tall = (hair.r * thickness) * mix(1.0, 0.58 + 0.52 * tuft.b, wild) * share;
  if (tall > best) { best = tall; seed = vec3(hair.gb, tuft.a); }
  return tall;
}

float coat(vec3 p, vec3 gx, vec3 gy, float h) {
  vec3 a = abs(normalize(vRestNormal));
  float top = max(a.x, max(a.y, a.z));
  vec3 w = clamp((a - (top - 0.16)) / 0.16, 0.0, 1.0);
  float best = 0.0;
  if (w.x > 0.0) field(p.yz, gx.yz, gy.yz, h, w.x, best);
  if (w.y > 0.0) field(p.xz + 31.7, gx.xz, gy.xz, h, w.y, best);
  if (w.z > 0.0) field(p.xy + 67.3, gx.xy, gy.xy, h, w.z, best);
  return best;
}

void main() {
  float h = vLayer.x;
  vec3 p = vRoot * density, gx = dFdx(p), gy = dFdy(p);
  if (h > 1.02) discard;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vNormalW);
  float alpha = 1.0;
  float bald = 1.0 - smoothstep(0.012, 0.07, vFur.a);
  seed = vec3(0.5);
  float tall = 0.6;
  if (h > 0.001) {
    // Between this layer and the next one below, look for hairs that pass through the gap: once as a rule, three times when
    // the camera is so close that the layers would show, never when a hair is smaller than a pixel.
    float gap = 1.0 / ((shells - 1.0) * max(sqrt(vFur.a), 0.04));
    vec3 rn = normalize(vRestNormal), rv = normalize(vRestView);
    float slope = max(dot(rv, rn), 0.28);
    vec3 slide = (vRestLean - (rv - rn * dot(rv, rn)) / slope * furLength * vFur.a) * density;
    float zoom = max(dot(gx, gx), dot(gy, gy));
    int looks = zoom < 0.012 ? 3 : zoom < 0.2 ? 1 : 0;
    tall = coat(p, gx, gy, h);
    float over = tall - h;
    for (int i = 1; i <= looks; i++) {
      if (over > 0.0) break;
      float g = gap * float(i) / float(looks + 1);
      float below = coat(p + slide * g, gx, gy, h - g);
      if (below > h - g) { tall = below; over = below - h + g; }
    }
    float soft = clamp(fwidth(tall), 0.02, 0.30);
    alpha = clamp(over / soft + 0.5, 0.0, 1.0);
    if (alpha < 0.3) discard;
  }
  float depth = clamp(h / max(tall, 0.35), 0.0, 1.0);          // 0 at the skin, 1 at the tip of this hair
  float inside = mix(clamp(h * 1.15, 0.0, 1.0), depth, 0.25);
  float ao = vLayer.y;
  vec3 base = vFur.rgb;
  float dark = 1.0 - smoothstep(0.02, 0.25, max(base.r, max(base.g, base.b)));
  // every hair has its own shade; roots are dark and warm, tips pale
  vec3 tint = base * (0.80 + 0.40 * seed.x) * mix(mix(vec3(0.70, 0.61, 0.54), vec3(0.6), dark), vec3(1.06, 1.05, 1.03), smoothstep(0.0, 0.85, depth));
  float shade = mix(mix(0.80, mix(0.24, 0.20, dark), smoothstep(0.02, 0.30, vFur.a)), 1.0, pow(inside, 1.35)) * mix(0.45, 1.0, ao);

  vec3 T = normalize(vStrand);
  vec3 J = vec3(seed.x, seed.y, fract(seed.x * 7.3 + seed.y * 3.1)) - 0.5;
  T = normalize(T + J * 0.27);
  vec3 L = keyDirection;
  float nl = dot(N, L);
  float around = mix(0.55, 0.32, dark);                        // pale fur lets the light through
  float wrap = clamp((nl + around) / (1.0 + around), 0.0, 1.0);
  wrap *= wrap * (1.5 - 0.5 * wrap);
  float tl = dot(T, L);
  float across = sqrt(max(1.0 - tl * tl, 0.0));
  vec3 color = tint * ambient * (0.65 + 0.35 * N.y) * shade;
  color += tint * keyColor * RECIPROCAL_PI * wrap * mix(0.45, 1.15, across) * shade * mix(1.55, 1.2, dark);
  color += tint * keyColor * vec3(1.0, 0.86, 0.72) * 0.050 * (0.55 - 0.45 * N.y) * shade;   // what the floor and the walls send back
  // two highlights along the hair: a narrow pale one from its surface, a wide coloured one from inside
  vec3 H = normalize(L + V);
  float t1 = dot(normalize(T + N * (0.10 + 0.16 * (seed.y - 0.5))), H);
  float t2 = dot(normalize(T - N * (0.18 + 0.2 * (seed.x - 0.5))), H);
  float s1 = pow(max(1.0 - t1 * t1, 0.0), 60.0), s2 = pow(max(1.0 - t2 * t2, 0.0), 10.0);
  float facing = smoothstep(-0.15, 0.45, nl) * shade * smoothstep(0.15, 0.8, inside);
  color += keyColor * facing * (s1 * mix(vec3(0.05), vec3(0.040, 0.056, 0.084), dark) * (0.35 + 1.3 * seed.y) + s2 * mix(tint * 0.16, vec3(0.0042, 0.0050, 0.0070), dark));
  color += ambient * dark * 0.055 * inside * mix(0.4, 1.0, ao) * (0.6 + 0.4 * N.y);   // black fur still catches the sky
  // light from behind glows through the outermost hairs
  float nv = abs(dot(N, V));
  float edge = pow(1.0 - nv, mix(2.2, 3.4, dark));
  float behind = smoothstep(-0.55, 0.65, dot(N, rimDirection));
  float tr = dot(T, normalize(rimDirection + V));
  float sheen = pow(max(1.0 - tr * tr, 0.0), 14.0);
  color += rimColor * behind * smoothstep(0.1, 0.9, inside) * smoothstep(0.25, 0.95, ao) * (edge * (tint * 0.75 + 0.085) + sheen * edge * 0.16 + sheen * 0.010 * dark);

  if (bald > 0.0) {                                             // bare skin: soft light, wet shine
    float skinWrap = clamp((nl + 0.45) / 1.45, 0.0, 1.0);
    vec3 blood = mix(vec3(1.0), vec3(1.25, 0.82, 0.76), 1.0 - skinWrap);
    vec3 skin = base * (ambient * (0.7 + 0.3 * N.y) + keyColor * RECIPROCAL_PI * skinWrap * blood * 1.2) * mix(0.35, 1.0, ao);
    float nh = max(dot(N, H), 0.0);
    float f = 0.04 + 0.2 * pow(1.0 - nv, 5.0);
    skin += keyColor * (pow(nh, 260.0) * 2.4 + pow(nh, 40.0) * 0.22) * f * 4.0 * smoothstep(0.0, 0.2, nl) * mix(0.1, 1.0, ao) * mix(1.0, 2.6, dark);
    skin += rimColor * edge * behind * (base * 0.3 + 0.010) * ao;
    color = mix(color, skin, bald);
  }
  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Longest fur around each vertex: a layer above that has nothing to draw there. */
function reachOf(geometry: THREE.BufferGeometry, color: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const n = color.count;
  const out = new Float32Array(n);
  const index = geometry.index;
  const at = index ? (i: number) => index.getX(i) : (i: number) => i;
  const len = color.itemSize > 3 ? (i: number) => color.getW(i) : () => 1;
  // vertices that were split along a seam must agree
  const position = geometry.attributes.position;
  const key = new Map<string, number>();
  const same = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${position.getX(i).toFixed(4)},${position.getY(i).toFixed(4)},${position.getZ(i).toFixed(4)}`;
    if (!key.has(k)) key.set(k, i);
    same[i] = key.get(k)!;
  }
  for (let i = 0; i < (index ? index.count : n); i += 3) {
    const v = [at(i), at(i + 1), at(i + 2)];
    const m = Math.max(...v.map(len));
    for (const k of v) out[same[k]] = Math.max(out[same[k]], m);
  }
  for (let i = 0; i < n; i++) out[i] = out[same[i]];
  return new THREE.BufferAttribute(out, 1);
}

/**
 * Grows a coat on the mesh: the coat becomes a child of the mesh, and the mesh itself is no longer drawn (the innermost
 * layer is its skin). Move, morph or bend the mesh as before; the coat follows.
 */
export function growFur(mesh: THREE.Mesh, options: FurOptions): THREE.Mesh {
  const source = mesh.geometry;
  const count = source.attributes.position.count;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(source.index);
  for (const name of ["position", "normal", "skinIndex", "skinWeight"]) {
    if (source.attributes[name]) geometry.setAttribute(name, source.attributes[name]);
  }
  let color = source.attributes.color;
  if (!color || color.itemSize < 4) {
    const rgba = new Float32Array(count * 4).fill(1);
    if (color) for (let i = 0; i < count; i++) rgba.set([color.getX(i), color.getY(i), color.getZ(i)], i * 4);
    color = new THREE.BufferAttribute(rgba, 4);
  }
  geometry.setAttribute("color", color);
  geometry.setAttribute("reach", reachOf(source, color));
  if (source.attributes._comb) geometry.setAttribute("_comb", source.attributes._comb);
  else {
    // without a brush the coat simply hangs and sweeps back a little
    const comb = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) comb.set([0, -0.55, -0.25], i * 3);
    geometry.setAttribute("_comb", new THREE.BufferAttribute(comb, 3));
  }
  geometry.setAttribute("_ao", source.attributes._ao ?? new THREE.BufferAttribute(new Float32Array(count).fill(1), 1));
  geometry.morphAttributes = source.morphAttributes;
  geometry.morphTargetsRelative = source.morphTargetsRelative;
  if (!source.boundingSphere) source.computeBoundingSphere();
  geometry.boundingSphere = source.boundingSphere!.clone();
  geometry.boundingSphere.radius += options.length;
  const shells = Math.round(THREE.MathUtils.clamp(options.shells, 4, 22));
  geometry.instanceCount = shells;

  const { light } = options;
  const material = new THREE.ShaderMaterial({
    name: "fur",
    vertexShader,
    fragmentShader,
    vertexColors: true,
    alphaToCoverage: true,
    uniforms: {
      shells: { value: shells },
      furLength: { value: options.length },
      density: { value: options.density },
      curl: { value: options.curl ?? 0.4 },
      thickness: { value: options.thickness ?? 1 },
      strandMap: { value: strandTexture() },
      tuftMap: { value: tuftTexture() },
      ambient: light.ambient,
      keyDirection: light.keyDirection,
      keyColor: light.keyColor,
      rimDirection: light.rimDirection,
      rimColor: light.rimColor,
    },
  });

  let fur: THREE.Mesh;
  if (mesh instanceof THREE.SkinnedMesh) {
    const skinned = new THREE.SkinnedMesh(geometry, material);
    skinned.bind(mesh.skeleton, mesh.bindMatrix);
    skinned.frustumCulled = false;
    fur = skinned;
  } else fur = new THREE.Mesh(geometry, material);
  fur.name = mesh.name + "_fur";
  if (mesh.morphTargetInfluences) {
    fur.morphTargetInfluences = mesh.morphTargetInfluences;
    fur.morphTargetDictionary = mesh.morphTargetDictionary;
  }
  // far away, or on a small screen, fewer layers look the same
  const at = new THREE.Vector3();
  const viewport = new THREE.Vector4();
  fur.onBeforeRender = (renderer, _scene, camera) => {
    const grown = fur.matrixWorld.getMaxScaleOnAxis();
    const sphere = geometry.boundingSphere!;
    const distance = Math.max(at.copy(sphere.center).applyMatrix4(fur.matrixWorld).distanceTo(eye.setFromMatrixPosition(camera.matrixWorld)) - sphere.radius * grown * 0.8, 0.2);
    const pixels = (options.length * grown * camera.projectionMatrix.elements[5] * renderer.getCurrentViewport(viewport).w) / (2 * distance);
    const layers = Math.round(THREE.MathUtils.clamp(pixels / 3.6, 8, shells));
    if (layers === geometry.instanceCount) return;
    geometry.instanceCount = material.uniforms.shells.value = layers;
    material.uniformsNeedUpdate = true;
  };
  mesh.material = HIDDEN;
  mesh.add(fur);
  return fur;
}

const eye = new THREE.Vector3();
// the innermost layer draws the skin, so the mesh itself no longer has to
const HIDDEN = new THREE.MeshBasicMaterial({ visible: false });
