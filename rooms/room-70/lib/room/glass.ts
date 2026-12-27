// The glass of the snow globe, seen from inside: reflections, dirt, prints, the air bubble under
// the top, and the foot that holds it. Nothing is refracted; all of it is light added to the view.
import * as THREE from "three";
import { createBaseRingGeometry } from "./fxBaseRing";
import { FLASH_GLSL } from "./flash.glsl";
import { flashUniforms, setFlashUniforms } from "./flashUniforms";
import { approach, cloudNoiseTexture, type FxFrame, PREMULTIPLIED, seededRandom } from "./fxShared";
import { GLOBE, type Quality } from "./layout";
import { type Flash, MAX_FLASHES } from "./types";

const CENTRE = new THREE.Vector3(GLOBE.x, GLOBE.y, GLOBE.z);
const MAX_PRINTS = 3;
const PRINT_SECONDS = 20;

const GLASS_CONSTANTS = /* glsl */ `
const vec3 CENTRE = vec3(${GLOBE.x.toFixed(1)}, ${GLOBE.y.toFixed(1)}, ${GLOBE.z.toFixed(1)});
const float RADIUS = ${GLOBE.radius.toFixed(1)};
const float GROUND_Y = ${GLOBE.groundY.toFixed(1)};
`;

/** Looks into the living room. Its mipmaps are the blur: each step doubles it, 0 is as sharp as a cube map of 256 pixels. */
const ENVIRONMENT_GLSL = /* glsl */ `
uniform samplerCube uEnvironment;
vec3 livingRoom(vec3 direction, float blur) {
  float sharpness = log2(float(textureSize(uEnvironment, 0).x) / 256.0);
  return min(textureLod(uEnvironment, direction, blur + sharpness).rgb, vec3(6.0));
}
`;

const DOME_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vFlashes;
${FLASH_GLSL}
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vFlashes = flashLight(vWorld, -normalize(position), 0.6);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const DOME_FRAGMENT = /* glsl */ `
uniform sampler2D uDirt;         // smudges, scratches, dust; tiles
uniform sampler2D uFinger;
uniform sampler2D uNoise;
uniform float uTime;
uniform float uFlicker;
uniform float uReflection;
uniform vec3 uBubble;            // direction of the air bubble
uniform vec4 uBubbleWobble;      // amplitude and phase of its two slowest waves
uniform vec4 uPrint[${MAX_PRINTS}];   // direction and strength of paw prints
uniform vec3 uPrintRight[${MAX_PRINTS}];
varying vec3 vWorld;
varying vec3 vFlashes;           // light of the fireworks that arrives here
${GLASS_CONSTANTS}
${ENVIRONMENT_GLSL}

/** Position on the glass in metres, seen from a point of it. */
vec2 onGlass(vec3 dir, vec3 centre, vec3 right) {
  vec3 up = cross(right, centre);
  return vec2(dot(dir, right), dot(dir, up)) * RADIUS / max(dot(dir, centre), 0.2);
}

/** The curved glass shows a small, mirrored and drawn out picture of a part of the living room. */
vec3 smallMirror(vec3 dir, vec3 centre, vec3 lookAt, vec2 extent, vec2 shrink, float blur) {
  vec3 right = normalize(cross(centre, vec3(0.0, 1.0, 0.0)));
  vec2 p = vec2(dot(dir, right), dot(dir, cross(right, centre)));
  p.x += 0.22 * p.y * p.y;                         // bent like the glass
  vec2 e = p / extent;
  float inside = dot(e, e);
  if (inside > 1.0 || dot(dir, centre) < 0.0) return vec3(0.0);
  vec3 lookRight = normalize(cross(lookAt, vec3(0.0, 1.0, 0.0)));
  vec3 direction = normalize(lookAt - lookRight * p.x * shrink.x + vec3(0.0, p.y * shrink.y, 0.0));
  return livingRoom(direction, blur) * (1.0 - inside) * (1.0 - inside);
}

float softMin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
float ellipse(vec2 p, vec2 centre, vec2 size, float turn) {
  p -= centre;
  p = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p;
  return (length(p / size) - 1.0) * min(size.x, size.y);
}
/** Distance to four toes and a pad, in metres; negative inside. */
float pawShape(vec2 p) {
  float pad = softMin(ellipse(p, vec2(-1.05, -1.75), vec2(1.05, 0.95), 0.5), ellipse(p, vec2(1.05, -1.75), vec2(1.05, 0.95), -0.5), 1.0);
  pad = softMin(pad, ellipse(p, vec2(0.0, -0.85), vec2(1.35, 1.05), 0.0), 1.0);
  float toes = min(ellipse(p, vec2(-2.55, 0.55), vec2(0.74, 1.08), -0.42), ellipse(p, vec2(2.55, 0.5), vec2(0.74, 1.08), 0.42));
  toes = min(toes, min(ellipse(p, vec2(-0.98, 1.95), vec2(0.8, 1.2), -0.12), ellipse(p, vec2(0.98, 1.95), vec2(0.8, 1.2), 0.12)));
  return min(pad, toes);
}

void main() {
  vec3 dir = normalize(vWorld - CENTRE);
  vec3 view = normalize(vWorld - cameraPosition);
  vec3 light = vec3(0.0);
  float veil = 0.0;

  // Light that dirt on the glass scatters towards the guest
  vec3 fire = vec3(1.0, 0.42, 0.13) * uFlicker;
  float fireSide = clamp(dir.x * 0.8 + 0.2, 0.0, 1.0);
  vec3 onDirt = vec3(0.016, 0.02, 0.032) + fire * 0.16 * fireSide * fireSide + vec3(0.02, 0.022, 0.018) * clamp(-dir.x, 0.0, 1.0);
  onDirt += vec3(0.05, 0.026, 0.01) * exp(-(vWorld.y - GROUND_Y) * 0.13);
  vec3 flashes = vFlashes;
  onDirt += flashes * 0.12;

  // Mirror: a trace of everything, and small pictures of the fire, the tree and the window
  float grazing = 1.0 - abs(dot(view, dir));
  float fresnel = 0.03 + 0.5 * grazing * grazing * grazing;
  light += livingRoom(reflect(view, dir), 3.0) * fresnel;
  light += smallMirror(dir, normalize(vec3(0.66, 0.05, -0.75)), vec3(0.99, -0.1, 0.1), vec2(0.085, 0.6), vec2(6.0, 0.55), 4.0) * 0.022;
  light += smallMirror(dir, normalize(vec3(0.735, 0.03, -0.68)), vec3(0.99, -0.1, 0.1), vec2(0.022, 0.46), vec2(14.0, 0.6), 3.0) * 0.06;
  light += smallMirror(dir, normalize(vec3(-0.68, 0.12, -0.72)), vec3(-0.97, 0.2, -0.24), vec2(0.15, 0.34), vec2(5.6, 3.4), 0.3) * 0.05;
  light += smallMirror(dir, normalize(vec3(-0.3, 0.62, -0.72)), vec3(0.0, 0.42, -0.9), vec2(0.2, 0.17), vec2(3.4, 3.0), 0.8) * 0.4;
  light *= uReflection;

  // Smudges, scratches, dust. The mapping has no seam in front of the guest.
  vec2 sheet = dir.xy / (1.0 - dir.z) * 2.0;
  if (dir.z > 0.3) sheet = dir.xy;
  vec3 dirt = texture2D(uDirt, sheet * 0.9 + 0.13).rgb;
  vec3 fineDirt = texture2D(uDirt, mat2(0.8, 0.6, -0.6, 0.8) * sheet * 2.3).rgb;
  float smudge = dirt.r * (0.4 + 0.6 * fineDirt.r);
  float scratch = max(dirt.g * 0.8, fineDirt.g * 0.6);
  // Scratches only shine close to a bright reflection
  float shine = dot(light, vec3(6.0)) + dot(flashes, vec3(0.5)) + 0.25;
  light += onDirt * (smudge * 0.3 + (scratch * 0.75 + fineDirt.b * 1.1) * min(shine, 2.5));
  veil += smudge * 0.02;

  // Somebody held the globe with a not quite clean finger
  vec2 finger = onGlass(dir, normalize(vec3(0.6, -0.02, -0.8)), normalize(vec3(0.83, 0.28, 0.62))) / vec2(11.5, 14.5) + 0.5;
  if (dir.z < 0.0 && all(greaterThan(finger, vec2(0.0))) && all(lessThan(finger, vec2(1.0)))) {
    float ridges = texture2D(uFinger, finger).r;
    light += onDirt * ridges * 0.15;
    veil += ridges * 0.018;
  }

  // Paw prints: mist where the warm pads were
  for (int i = 0; i < ${MAX_PRINTS}; i++) {
    float strength = uPrint[i].w;
    if (strength < 0.004 || dot(dir, uPrint[i].xyz) < 0.97) continue;
    vec2 p = onGlass(dir, uPrint[i].xyz, uPrintRight[i]);
    float cloudy = texture2D(uNoise, p * 0.07 + float(i) * 0.37).r;
    float blotches = texture2D(uNoise, p * 0.23 + 0.5).r;
    float droplets = texture2D(uNoise, p * 1.1).r;
    p += (vec2(cloudy, texture2D(uNoise, p * 0.08 + 0.7).r) - 0.5) * 0.7;
    float distance = pawShape(p);
    // The mist dries from the edge inwards and in blotches.
    float dry = 1.0 - strength;
    float mist = smoothstep(0.12, -0.5, distance + dry * dry * 1.1 + (blotches - 0.5) * (0.5 + dry));
    mist *= (0.35 + 0.75 * blotches) * (0.7 + 0.5 * droplets) * smoothstep(0.0, 0.3, strength);
    float breath = 0.2 * exp(-max(distance, 0.0) * 0.9) * strength * strength * (0.5 + cloudy);
    float fog = clamp(mist * 0.6 + breath, 0.0, 0.8);
    light = mix(light, onDirt * 2.2 + vec3(0.026, 0.028, 0.034), fog);
    veil = mix(veil, 1.0, fog * 0.6);
  }

  // Air under the top of the glass
  float toBubble = acos(clamp(dot(dir, uBubble), -1.0, 1.0));
  if (toBubble < 0.3) {
    vec3 right = normalize(cross(uBubble, vec3(0.0, 0.0, 1.0)));
    float around = atan(dot(dir, cross(right, uBubble)), dot(dir, right));
    float edge = 0.17 * (1.0 + uBubbleWobble.x * cos(2.0 * around + uBubbleWobble.y) + uBubbleWobble.z * cos(3.0 * around - uBubbleWobble.w) + 0.01 * sin(5.0 * around + uTime));
    float s = toBubble - edge;                     // < 0 inside the bubble
    float inside = smoothstep(0.003, -0.003, s);
    float depth = clamp(-s / edge * 1.4, 0.0, 1.0);
    vec2 flatPlace = vec2(dot(dir, right), dot(dir, cross(right, uBubble))) / edge;
    float toFire = 0.5 + 0.5 * dot(normalize(dir - uBubble * dot(dir, uBubble)), vec3(1.0, 0.0, 0.0));
    // The surface of the liquid is a mirror for whoever looks up from below: lamps of the village, upside down.
    float lamps = texture2D(uNoise, flatPlace * 0.33 + uBubble.xz * 2.0 + uTime * 0.003).r;
    vec3 mirrored = vec3(0.012, 0.017, 0.032) + vec3(0.3, 0.15, 0.05) * smoothstep(0.62, 0.95, lamps) * depth + vec3(0.05, 0.027, 0.011) * depth;
    mirrored += flashes * 0.2;
    float rim = exp(-pow(s / 0.0028, 2.0)) + 0.35 * exp(-pow((s + 0.02) / 0.004, 2.0)) + 0.1 * exp(-pow((s - 0.012) / 0.006, 2.0));
    vec3 rimLight = fire * (0.05 + 0.9 * toFire * toFire * toFire * toFire) + vec3(0.02, 0.035, 0.07) * (1.6 - toFire) + flashes * 0.9;
    float darkBand = exp(-pow((s + 0.011) / 0.008, 2.0));
    light = mix(light, mirrored, inside * 0.8) + rimLight * rim * 0.6;
    veil = max(veil, inside * 0.35 + darkBand * 0.5);
  }

  // Light collects in the thick lower edge of the glass
  float foot = vWorld.y - GROUND_Y;
  light += (vec3(0.05, 0.03, 0.013) + fire * 0.1 * fireSide + flashes * 0.12) * exp(-foot * foot * 2.2) * 0.8;

  gl_FragColor = vec4(light, veil);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------------------------
// Single lights on the glass: the lamps of hotel and village, fireworks, tiny bubbles in the glass

const SPOT_VERTEX = /* glsl */ `
attribute vec4 aPlace;           // position of the lamp, or direction of the bubble; w: size
attribute vec2 aKind;            // 0 lamp, 1 firework (y: which one), 2 bubble; second reflection if y >= 10
uniform vec3 uFlashPos[${MAX_FLASHES}];
uniform vec3 uFlashColor[${MAX_FLASHES}];
uniform vec3 uLampColor;
uniform float uFlicker;
varying vec2 vShape;
varying vec3 vColor;
varying float vKind;
${GLASS_CONSTANTS}

/** Where the inside of the globe mirrors a light into the eye. */
vec3 mirrorPoint(vec3 lamp) {
  vec3 n = normalize(lamp - CENTRE + vec3(0.0, 0.0, -0.01));
  if (lamp.z > -12.0) n = normalize(vec3(-n.x, -n.y, -1.4));   // things near the hotel appear in the glass opposite
  for (int i = 0; i < 6; i++) {
    vec3 m = CENTRE + n * RADIUS;
    n = -normalize(normalize(cameraPosition - m) + normalize(lamp - m));
  }
  return n;
}

void main() {
  vec3 n;
  vec2 size;
  float second = step(10.0, aKind.y);
  if (aKind.x < 0.5) {
    n = mirrorPoint(aPlace.xyz);
    size = vec2(0.55, 0.7) * aPlace.w * (1.0 + second);
    vColor = uLampColor * mix(1.0, 0.35, second);
    n = normalize(n + vec3(0.012, 0.009, 0.0) * second);
  } else if (aKind.x < 1.5) {
    int which = int(aKind.y - 10.0 * second + 0.5);
    vec3 glow = uFlashColor[which];
    if (glow.r + glow.g + glow.b < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    // The curved glass mirrors a burst below itself and further out, drawn long like a lamp in water.
    vec3 d = normalize(uFlashPos[which] - CENTRE);
    float azimuth = atan(d.x, -d.z) * (1.25 + 0.3 * second);
    float elevation = 0.04 - 0.42 * asin(d.y) + 0.12 * second;
    n = vec3(sin(azimuth) * cos(elevation), sin(elevation), -cos(azimuth) * cos(elevation));
    size = mix(vec2(3.2, 8.5), vec2(1.5, 3.4), second);
    vColor = glow * mix(0.13, 0.12, second);
  } else {
    n = normalize(aPlace.xyz);
    size = vec2(aPlace.w);
    float fire = clamp(n.x * 0.8 + 0.2, 0.0, 1.0);
    vColor = vec3(0.03, 0.035, 0.05) + vec3(0.8, 0.34, 0.1) * uFlicker * fire * fire;
    for (int i = 0; i < ${MAX_FLASHES}; i++) {
      vec3 d = uFlashPos[i] - (CENTRE + n * RADIUS);
      vColor += uFlashColor[i] * 144.0 / (144.0 + dot(d, d)) * 0.5;
    }
  }
  vKind = aKind.x;
  vShape = position.xy;
  vec3 right = normalize(cross(n, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, n);
  // Smears lean towards the top of the globe.
  vec3 world = CENTRE + n * (RADIUS - 0.12) + right * position.x * size.x + up * position.y * size.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const SPOT_FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
varying vec2 vShape;
varying vec3 vColor;
varying float vKind;
void main() {
  float r2 = dot(vShape, vShape);
  if (r2 > 1.0) discard;
  float fall = (1.0 - r2) * (1.0 - r2);
  float shape;
  if (vKind < 0.5) shape = fall * (0.25 + 0.75 / (1.0 + 14.0 * r2));
  else if (vKind < 1.5) {
    float streaks = texture2D(uNoise, vec2(vShape.x * 0.9, vShape.y * 0.06) + 0.31).r;
    shape = fall * (0.3 + 0.9 * streaks) * (0.35 + 0.65 / (1.0 + 9.0 * vShape.x * vShape.x + 2.0 * vShape.y * vShape.y));
  } else {
    float r = sqrt(r2);
    float ring = smoothstep(0.55, 0.78, r) * smoothstep(1.0, 0.86, r);
    float glint = exp(-dot(vShape - vec2(0.34, 0.36), vShape - vec2(0.34, 0.36)) * 22.0);
    shape = ring * 0.35 + glint * 1.5;
  }
  gl_FragColor = vec4(vColor * shape, 0.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------------------------
// The foot

const RING_VERTEX = /* glsl */ `
attribute float aWood;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vWood;
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vWood = aWood;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const RING_FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
uniform float uFlicker;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vWood;
${GLASS_CONSTANTS}
${ENVIRONMENT_GLSL}
${FLASH_GLSL}
void main() {
  vec3 n = normalize(vNormal);
  vec3 view = normalize(vWorld - cameraPosition);
  if (dot(n, view) > 0.0) n = -n;
  float height = vWorld.y - GROUND_Y;
  float reeding = 0.0;
  float sharp = 0.0;
  if (vWood < 0.5 && height < 0.52 && height > -0.6) {
    // The edge of the brass rim is milled like that of a coin; far away the ridges melt into a sheen.
    float ridge = atan(vWorld.x - CENTRE.x, CENTRE.z - vWorld.z) * 420.0;
    sharp = clamp(1.4 - fwidth(ridge) * 0.55, 0.0, 1.0) * smoothstep(0.52, 0.44, height);
    reeding = sin(ridge) * sharp;
    vec3 sideways = normalize(vec3(CENTRE.z - vWorld.z, 0.0, vWorld.x - CENTRE.x));
    n = normalize(n + sideways * cos(ridge) * 0.7 * sharp);
  }
  vec3 mirror = reflect(view, n);
  float angle = atan(vWorld.x - CENTRE.x, CENTRE.z - vWorld.z);
  float grain = texture2D(uNoise, vec2(angle * 2.5, dot(vWorld.xz - CENTRE.xz, vWorld.xz - CENTRE.xz) * 0.012 + vWorld.y * 0.5)).r;
  float tarnish = texture2D(uNoise, vec2(angle * 7.0, vWorld.y * 0.35)).r;

  vec3 toFire = normalize(vec3(0.95, 0.3, 0.25));
  vec3 fire = vec3(1.0, 0.42, 0.13) * uFlicker;
  vec3 inwards = normalize(vec3(CENTRE.x - vWorld.x, 0.0, CENTRE.z - vWorld.z));
  // The lamps of the village shine on everything that looks inwards.
  vec3 diffuse = vec3(0.022, 0.028, 0.045) * (0.6 + 0.4 * n.y) + fire * 0.16 * max(dot(n, toFire), 0.0)
    + vec3(0.13, 0.068, 0.026) * max(dot(n, inwards) * 0.7 + 0.3, 0.0) + flashLight(vWorld, n, 0.2);
  float facing = 1.0 - max(dot(n, -view), 0.0);
  float fresnel = facing * facing * facing * facing * facing;

  // A curved groove squeezes the whole room into a few pixels, so the blur has to follow the curvature.
  float squeezed = length(fwidth(mirror)) * 163.0;
  float blur = max(4.6 + 2.0 * sharp, log2(max(squeezed, 1.0)) + 1.0);
  vec3 brassMirror = livingRoom(mirror, blur) * 0.9 + fire * 0.9 * pow(max(dot(mirror, toFire), 0.0), 14.0)
    + vec3(0.16, 0.085, 0.034) * max(dot(mirror, inwards) * 0.8 + 0.2, 0.0) + flashLight(vWorld, mirror, 0.0) * 0.8;
  vec3 brass = mix(vec3(0.86, 0.55, 0.2), vec3(1.0, 0.86, 0.62), fresnel) * (brassMirror + diffuse * 0.6) * mix(0.62, 1.08, tarnish);

  vec3 wood = mix(vec3(0.05, 0.017, 0.007), vec3(0.17, 0.062, 0.022), smoothstep(0.25, 0.75, grain)) * diffuse;
  wood += (livingRoom(mirror, 4.0) + flashLight(vWorld, mirror, 0.0) * 0.5 + fire * 0.5 * pow(max(dot(mirror, toFire), 0.0), 30.0)) * (0.045 + 0.7 * fresnel);

  vec3 color = mix(brass, wood, step(0.5, vWood));
  // Dark where the rim meets snow and wood
  color *= vWood < 0.5 ? (smoothstep(-0.5, 0.4, height) * 0.85 + 0.15) * (0.85 + 0.25 * reeding) : 1.0;
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------------------------
// Pictures of dirt

/** Red: smudges of a cloth, green: hair-fine scratches, blue: dust. Tiles in both directions. */
function createDirtTexture(random: () => number): THREE.Texture {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#000";
  c.fillRect(0, 0, size, size);
  c.globalCompositeOperation = "lighter";
  /** Draws nine times, so that whatever leaves the picture comes in again on the other side. */
  const tiled = (draw: () => void) => {
    for (let x = -size; x <= size; x += size)
      for (let y = -size; y <= size; y += size) {
        c.save();
        c.translate(x, y);
        draw();
        c.restore();
      }
  };
  c.lineCap = "round";
  for (let i = 0; i < 16; i++) {
    // One stroke of the cloth: many parallel bows
    const x = random() * size, y = random() * size, radius = 120 + random() * 200, from = random() * 6.28, sweep = 0.6 + random() * 1.1;
    const threads = Array.from({ length: 26 }, () => ({ offset: (random() - 0.5) * 90, width: 1 + random() * 7, alpha: random() * 0.09 }));
    tiled(() => {
      for (const t of threads) {
        c.strokeStyle = `rgba(255,0,0,${t.alpha})`;
        c.lineWidth = t.width;
        c.beginPath();
        c.arc(x, y, radius + t.offset, from, from + sweep);
        c.stroke();
      }
    });
  }
  for (let i = 0; i < 90; i++) {
    const x = random() * size, y = random() * size, radius = 60 + random() * 900, from = random() * 6.28, length = 15 + random() * random() * 260;
    const alpha = 0.15 + 0.5 * random() * random(), width = 0.7 + random() * 0.5;
    const cx = x - Math.cos(from) * radius, cy = y - Math.sin(from) * radius;
    tiled(() => {
      c.strokeStyle = `rgba(0,255,0,${alpha})`;
      c.lineWidth = width;
      c.beginPath();
      c.arc(cx, cy, radius, from, from + length / radius);
      c.stroke();
    });
  }
  for (let i = 0; i < 420; i++) {
    c.fillStyle = `rgba(0,0,255,${0.2 + 0.7 * random() * random()})`;
    c.beginPath();
    c.arc(4 + random() * (size - 8), 4 + random() * (size - 8), 0.6 + random() * random() * 1.6, 0, 7);
    c.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** The print of a fingertip: a whorl, ridges that run around it, pores, and a greasy uneven edge. */
function createFingerprintTexture(): THREE.Texture {
  const size = 512;
  const noise = cloudNoiseTexture().image.data as Uint8Array;
  const cloud = (x: number, y: number) => noise[((Math.floor(y * 256) & 255) << 8) + (Math.floor(x * 256) & 255)] / 255;
  const pixels = new Uint8Array(size * size);
  for (let j = 0, i = 0; j < size; j++)
    for (let k = 0; k < size; k++, i++) {
      const x = (k / size) * 2 - 1, y = (j / size) * 2 - 1;
      const warp = cloud(x * 0.14 + 0.3, y * 0.14 + 0.6) - 0.5;
      const cx = x + 0.05 - 0.12 * y, cy = y - 0.12;
      const whorl = Math.hypot(cx * 1.18, cy * 0.92);
      const spiral = Math.atan2(cy, cx) / (Math.PI * 2);
      // Below the whorl the ridges lie down to flat arches.
      const arches = 0.62 - y * 0.95 - x * x * 0.55;
      const flat = THREE.MathUtils.smoothstep(-cy - 0.75 * Math.abs(cx), -0.1, 0.55);
      const phase = THREE.MathUtils.lerp(whorl * 15.5 + spiral, arches * 15.5, flat) + warp * 2.6;
      const ridge = THREE.MathUtils.smoothstep(Math.cos(phase * Math.PI * 2), -0.15, 0.65);
      const pressure = cloud(x * 0.3 + 0.1, y * 0.3 + 0.2);
      const edge = 1 - THREE.MathUtils.smoothstep(Math.hypot(x, y * 0.96) + (pressure - 0.5) * 0.24, 0.66, 0.93);
      const worn = THREE.MathUtils.smoothstep(pressure + 0.25 * cloud(x * 1.3, y * 1.3), 0.28, 0.72);
      const pore = cloud(x * 4.1, y * 4.1) > 0.66 ? 0.55 : 1;
      pixels[i] = 255 * edge * (0.1 + 0.9 * ridge * pore) * (0.22 + 0.78 * worn);
    }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** One pixel per side, dark but for the fire on the right; stands in until the engine hands over the real room. */
function createPlainEnvironment(): THREE.CubeTexture {
  const sides = [[90, 36, 14], [6, 7, 6], [3, 3, 4], [5, 3, 3], [4, 3, 4], [4, 5, 9]];
  const texture = new THREE.CubeTexture(sides.map((color) => {
    const side = new THREE.DataTexture(new Uint8Array([...color, 255]), 1, 1);
    side.needsUpdate = true;
    return side;
  }));
  texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Lit windows of the hotel front, whose mirror image hangs faintly in the glass opposite. */
function hotelLamps(): THREE.Vector3[] {
  const lamps = [new THREE.Vector3(-0.4, 1.5, -3.7), new THREE.Vector3(0.4, 1.5, -3.7), new THREE.Vector3(-2.2, 1.6, -3.7), new THREE.Vector3(2.2, 1.6, -3.7)];
  // Not every guest is awake.
  for (const [x, y] of [[-6.6, -7.2], [-1.8, -7.2], [1.8, -7.2], [4.2, -7.2], [-4.2, -4.4], [1.8, -4.4], [6.6, -4.4], [-6.6, -1.6], [4.2, -1.6]]) lamps.push(new THREE.Vector3(x, y, -3.7));
  return lamps;
}

// ---------------------------------------------------------------------------------------------

export interface GlassFrame extends FxFrame {
  flashes: readonly Flash[];
}

export class GlassDome {
  readonly object = new THREE.Group();
  /** Direction in which things fall in globe space, (0, -1, 0) at rest; the air bubble goes the other way. */
  readonly tilt = new THREE.Vector3(0, -1, 0);
  /** Where a paw touches the glass and how hard (0..1). When it lets go, a misty print stays. */
  readonly paw = { position: new THREE.Vector3(0, 4, -46), press: 0, turn: 0 };

  private readonly random = seededRandom(1889);
  private readonly dome: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly spots: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly ring: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly flashUniforms = flashUniforms();
  private readonly plainEnvironment = createPlainEnvironment();
  private readonly environment = { value: this.plainEnvironment };
  private readonly flicker = { value: 1 };
  private readonly bubbleSpeed = new THREE.Vector3();
  private readonly scratch = new THREE.Vector3();
  private wobble = 0;
  private wobblePhase = 0;
  private currentPrint = 0;
  private touching = false;

  constructor(opts: { quality: Quality; lamps?: THREE.Vector3[] }) {
    const noise = { value: cloudNoiseTexture() };
    const common = { ...this.flashUniforms, uEnvironment: this.environment, uFlicker: this.flicker, uNoise: noise };

    this.dome = new THREE.Mesh(new THREE.SphereGeometry(GLOBE.radius, 64, 40), new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      side: THREE.BackSide,
      vertexShader: DOME_VERTEX,
      fragmentShader: DOME_FRAGMENT,
      uniforms: {
        ...common,
        uDirt: { value: createDirtTexture(this.random) },
        uFinger: { value: createFingerprintTexture() },
        uTime: { value: 0 },
        uReflection: { value: 1 },
        uBubble: { value: new THREE.Vector3(0.05, 1, 0.03).normalize() },
        uBubbleWobble: { value: new THREE.Vector4() },
        uPrint: { value: Array.from({ length: MAX_PRINTS }, () => new THREE.Vector4(0, 0, -1, 0)) },
        uPrintRight: { value: Array.from({ length: MAX_PRINTS }, () => new THREE.Vector3(1, 0, 0)) },
      },
    }));
    this.dome.name = "glass";
    this.dome.position.copy(CENTRE);
    this.dome.renderOrder = 10;

    this.spots = new THREE.Mesh(this.createSpots(opts.lamps ?? hotelLamps(), { low: 30, medium: 70, high: 110 }[opts.quality]), new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      side: THREE.DoubleSide,
      vertexShader: SPOT_VERTEX,
      fragmentShader: SPOT_FRAGMENT,
      uniforms: { ...common, uLampColor: { value: new THREE.Color(0.075, 0.036, 0.011) } },
    }));
    this.spots.name = "lights in the glass";
    this.spots.frustumCulled = false;
    this.spots.renderOrder = 11;

    this.ring = new THREE.Mesh(createBaseRingGeometry(), new THREE.ShaderMaterial({
      vertexShader: RING_VERTEX,
      fragmentShader: RING_FRAGMENT,
      side: THREE.DoubleSide,
      uniforms: common,
    }));
    this.ring.name = "foot of the globe";
    this.object.add(this.ring, this.dome, this.spots);
  }

  /** The living room as a cube map: linear HDR, rendered (not loaded), with mipmaps. */
  setEnvironment(texture: THREE.CubeTexture) {
    this.environment.value = texture;
  }

  /** Strength of the mirror images of the living room, 1 by default. */
  set reflection(value: number) {
    this.dome.material.uniforms.uReflection.value = value;
  }

  update(frame: GlassFrame) {
    const { time } = frame;
    const dt = Math.min(frame.dt, 0.05);
    this.dome.material.uniforms.uTime.value = time;
    this.flicker.value = 0.86 + 0.1 * Math.sin(time * 7.3 + Math.sin(time * 3.1) * 2) + 0.07 * Math.sin(time * 12.7 + 1.3) * Math.sin(time * 1.9);
    setFlashUniforms(this.flashUniforms, frame.flashes);
    this.moveBubble(dt);
    this.updatePrints(dt);
  }

  dispose() {
    const { uDirt, uFinger } = this.dome.material.uniforms;
    this.plainEnvironment.dispose();
    uDirt.value.dispose();
    uFinger.value.dispose();
    for (const mesh of [this.dome, this.spots, this.ring]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  private createSpots(lamps: THREE.Vector3[], bubbles: number): THREE.InstancedBufferGeometry {
    const places: number[] = [];
    const kinds: number[] = [];
    const add = (p: THREE.Vector3, size: number, kind: number, which: number) => {
      places.push(p.x, p.y, p.z, size);
      kinds.push(kind, which);
    };
    // Thick glass has two surfaces, so every light is mirrored twice.
    for (const lamp of lamps) {
      const size = 0.45 + 0.75 * this.random();
      for (const surface of [0, 10]) add(lamp, size, 0, surface);
    }
    for (let i = 0; i < MAX_FLASHES; i++) for (const surface of [0, 10]) add(CENTRE, 1, 1, surface + i);
    for (let i = 0; i < bubbles; i++) {
      const azimuth = (this.random() - 0.5) * 2.6, elevation = -0.2 + this.random() * 1.1;
      const p = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation));
      add(p, 0.07 + 0.16 * this.random() ** 3, 2, 0);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute("aPlace", new THREE.InstancedBufferAttribute(new Float32Array(places), 4));
    geometry.setAttribute("aKind", new THREE.InstancedBufferAttribute(new Float32Array(kinds), 2));
    geometry.instanceCount = kinds.length / 2;
    return geometry;
  }

  /** The bubble is slow and heavy with liquid: it follows the highest point like a weak spring. */
  private moveBubble(dt: number) {
    const bubble: THREE.Vector3 = this.dome.material.uniforms.uBubble.value;
    const top = this.scratch.copy(this.tilt).negate();
    if (top.lengthSq() < 1e-6) top.set(0, 1, 0);
    top.normalize().addScaledVector(bubble, -1);
    this.bubbleSpeed.addScaledVector(top, 5.5 * dt).multiplyScalar(Math.exp(-1.7 * dt));
    bubble.addScaledVector(this.bubbleSpeed, dt).normalize();

    this.wobble = Math.max(approach(this.wobble, 0.012, 0.5, dt), Math.min(0.16, this.bubbleSpeed.length() * 0.4));
    this.wobblePhase += dt * (0.8 + 22 * this.wobble);
    const wave = Math.cos(this.wobblePhase * 2.1);
    this.dome.material.uniforms.uBubbleWobble.value.set(this.wobble * wave, this.wobblePhase * 0.3, this.wobble * 0.6 * Math.sin(this.wobblePhase * 3.3), this.wobblePhase * 0.4);
  }

  private updatePrints(dt: number) {
    const prints: THREE.Vector4[] = this.dome.material.uniforms.uPrint.value;
    for (const print of prints) print.w = Math.max(0, print.w - dt / PRINT_SECONDS);
    const { position, press, turn } = this.paw;
    if (press > 0.02) {
      if (!this.touching) this.currentPrint = (this.currentPrint + 1) % MAX_PRINTS;
      const print = prints[this.currentPrint];
      const direction = this.scratch.copy(position).sub(CENTRE).normalize();
      print.set(direction.x, direction.y, direction.z, this.touching ? Math.max(print.w, press) : press);
      const right: THREE.Vector3 = this.dome.material.uniforms.uPrintRight.value[this.currentPrint];
      right.crossVectors(direction, UP).normalize().applyAxisAngle(direction, turn);
    }
    this.touching = press > 0.02;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
