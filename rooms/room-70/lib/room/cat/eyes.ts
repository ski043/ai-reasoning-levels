import * as THREE from "three";
import { GLOBE } from "../layout";
import type { CatHeader } from "./asset";
import { LIGHT_GLSL, type LightUniforms } from "./light.glsl";
import type { PoseUniforms } from "./skin.glsl";

/** All lengths in units of the radius of the eyeball. */
const IRIS = 0.88;
const CORNEA_RADIUS = 0.916;
const CORNEA_CENTRE = 0.154;

export function eyeUniforms() {
  return {
    /** Eye space (z = line of sight) to group space, left and right eye. */
    uEyeToGroup: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
    /** Head bone, for the shading by the lids. */
    uHeadBone: { value: new THREE.Matrix4() },
    /** Half width and half height of the pupil, tip shape (0.5 round .. 1 slit), glow of the tapetum. */
    uPupil: { value: new THREE.Vector4(0.2, 0.8, 1, 0) },
    /** How far the third lid has slid over the eye. */
    uThirdLid: { value: new THREE.Vector2() },
  };
}

export type EyeUniforms = ReturnType<typeof eyeUniforms>;

/** Front of an eyeball as a grid with the pole in the line of sight; two instances. */
function eyeGeometry() {
  const rings = 28, sectors = 48;
  const position: number[] = [], index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const a = (i / rings) * 1.75;
    for (let j = 0; j <= sectors; j++) {
      const b = (j / sectors) * Math.PI * 2;
      position.push(Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a));
      if (i < rings && j < sectors) {
        const k = i * (sectors + 1) + j;
        index.push(k, k + sectors + 1, k + 1, k + 1, k + sectors + 1, k + sectors + 2);
      }
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.instanceCount = 2;
  return g;
}

const VERTEX = /* glsl */ `
uniform mat4 uEyeToGroup[2];
uniform float uRadius;
centroid varying vec3 vLocal, vPoint;
centroid varying float vSide;
void main() {
  // The cornea is a smaller ball that stands out in front.
  vec3 d = position;
  float s2 = 1.0 - d.z * d.z;
  float r = ${CORNEA_CENTRE} * d.z + sqrt(max(${(CORNEA_RADIUS ** 2).toFixed(5)} - ${(CORNEA_CENTRE ** 2).toFixed(6)} * s2, 0.0));
  r = max(1.0, d.z > 0.0 ? r : 1.0);
  vLocal = d * r;
  vSide = float(gl_InstanceID);
  vPoint = (uEyeToGroup[gl_InstanceID] * vec4(vLocal * uRadius, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vPoint, 1.0);
}
`;

const NOISE = /* glsl */ `
float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
/** Value noise; the x axis repeats after "period" cells. */
float ringNoise(vec2 p, float period) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, period), x1 = mod(i.x + 1.0, period);
  return mix(mix(hash21(vec2(x0, i.y)), hash21(vec2(x1, i.y)), f.x), mix(hash21(vec2(x0, i.y + 1.0)), hash21(vec2(x1, i.y + 1.0)), f.x), f.y);
}
`;

/**
 * What the cat sees and its cornea mirrors: the glowing globe with the front of the hotel,
 * the village lights around it, the fire on one side, the tree on the other, and the rockets.
 */
const MIRROR = /* glsl */ `
float bell(float x) { return exp(-x * x); }
/** Coverage of the interval |x| < half, filtered over w. */
float slab(float x, float half_, float w) { return clamp((half_ - abs(x)) / w + 0.5, 0.0, 1.0); }

vec3 mirrored(vec3 p, vec3 d) {
  vec3 sum = vec3(0.012, 0.010, 0.010) + vec3(0.02, 0.018, 0.024) * max(d.y, 0.0);

  // The globe: a ball of glass.
  vec3 c = p - vec3(${GLOBE.x.toFixed(1)}, ${GLOBE.y.toFixed(1)}, ${GLOBE.z.toFixed(1)});
  float b = dot(c, d);
  float miss = sqrt(max(dot(c, c) - b * b, 0.0)); // distance of the ray to the centre
  float ahead = step(b, 0.0);
  float inside = ahead * (1.0 - smoothstep(${(GLOBE.radius - 1.2).toFixed(1)}, ${GLOBE.radius.toFixed(1)}, miss));
  float edge = ahead * bell((miss - ${(GLOBE.radius - 1).toFixed(1)}) / 1.6);
  // Not in a branch, because fwidth() is undefined there.
  vec3 glow = vec3(0.022, 0.034, 0.075);
  // Snow on the ground.
  float ground = (${GLOBE.groundY.toFixed(1)} - p.y) / min(d.y, -1e-3);
  vec3 g = p + d * ground;
  float onGround = step(d.y, -1e-3) * step(length(g.xz - vec2(0.0, -10.0)), 34.6);
  float warm = exp(-0.012 * dot(g.xz - vec2(0.0, -8.0), g.xz - vec2(0.0, -8.0)));
  glow = mix(glow, vec3(0.13, 0.17, 0.27) + vec3(1.5, 0.75, 0.28) * warm, onGround);
  // Village lamps: one warm dot in some of the cells of the ground.
  vec2 cell = floor(g.xz / 4.5), at = fract(g.xz / 4.5) - 0.5;
  float blur = max(fwidth(g.x), fwidth(g.z)) / 4.5 + 0.02;
  float lamp = step(0.62, hash21(cell + 7.0)) * exp(-dot(at, at) / (0.012 + blur * blur)) * 0.012 / (0.012 + blur * blur);
  glow += onGround * lamp * vec3(9.0, 4.6, 1.5);
  // Front of the hotel, seen from outside: rows of lit windows, the guest's window brightest.
  float toFront = (-3.7 - p.z) / max(d.z, 1e-3);
  vec3 f = p + d * toFront;
  float w = max(fwidth(f.x), fwidth(f.y)) + 0.05;
  float wall = slab(f.x, 9.5, w) * slab(f.y + 2.6, 6.4, w);
  float roof = step(3.8, f.y) * slab(f.x, 10.5 - (f.y - 3.8) * 1.55, w) * step(f.y, 9.0);
  vec2 pane = vec2(abs(fract(f.x / 3.1 + 0.5) - 0.5) * 3.1, abs(fract((f.y + 9.0) / 3.6 - 0.38) - 0.5) * 3.6);
  float panes = slab(pane.x, 0.75, w) * slab(pane.y, 1.0, w) * wall;
  float lit = 0.35 + 0.65 * step(0.3, hash21(floor(vec2(f.x / 3.1 + 0.5, (f.y + 9.0) / 3.6 - 0.38)) + 3.0));
  glow = mix(glow, vec3(0.10, 0.055, 0.035), wall);
  glow = mix(glow, vec3(0.20, 0.23, 0.32), roof);
  glow += panes * lit * vec3(7.5, 3.7, 1.25);
  glow += slab(f.x, 2.85, w) * slab(f.y - 1.6, 1.2, w) * vec3(9.0, 4.8, 1.9);
  vec2 h = (f.xy - vec2(0.0, -1.5)) / vec2(15.0, 11.0);
  glow += vec3(0.42, 0.21, 0.08) * exp(-dot(h, h));
  sum = mix(sum, glow, inside);
  sum += edge * vec3(0.34, 0.36, 0.46) * (0.12 + 1.2 * smoothstep(0.2, 1.0, abs(c.x + d.x * -b) / 36.0) * smoothstep(-0.6, 0.6, (c.y + d.y * -b) / 36.0));

  // Fire: a tall soft flicker. Tree: a cloud of coloured bulbs.
  vec3 fd = d - uFireDir * dot(d, uFireDir);
  float lick = 0.06 * sin(fd.y * 14.0 + uTime * 5.0);
  float fire = exp(-(fd.y * fd.y * 26.0 + (fd.z + lick) * (fd.z + lick) * 150.0)) * step(0.0, dot(d, uFireDir));
  sum += uFire.r * vec3(1.0, 0.36, 0.08) * fire * 1.5;
  if (dot(d, uTreeDir) > 0.6) {
    vec2 q = vec2(d.z - uTreeDir.z, d.y - uTreeDir.y) * 7.5;
    vec2 k = floor(q);
    vec2 off = fract(q) - 0.5 - (vec2(hash21(k), hash21(k + 5.0)) - 0.5) * 0.9;
    float r = hash21(k + 11.0);
    vec3 bulb = r < 0.33 ? vec3(1.0, 0.14, 0.08) : r < 0.66 ? vec3(0.12, 0.85, 0.3) : vec3(1.0, 0.6, 0.2);
    float cone = 1.0 - smoothstep(0.15, 0.42, length(q / 7.5));
    sum += bulb * dot(uTree, vec3(1.0)) * 1.6 * exp(-dot(off, off) * 26.0) * step(0.4, hash21(k + 23.0)) * cone;
  }

  for (int i = 0; i < 4; i++) {
    vec3 to = uFlashPos[i] - p;
    float far = length(to);
    float along = dot(d, to / far);
    float off = far * sqrt(max(1.0 - along * along, 0.0)) / 9.0; // in radii of the burst
    vec3 side = d - to / far * along;
    // Rays of different length with a spark at each end.
    float turn = (atan(side.y, side.x) / 6.2831853 + 0.5) * 22.0 + float(i) * 0.37, ray = floor(turn);
    float long_ = 0.55 + 0.45 * hash21(vec2(ray, float(i)));
    float across = (fract(turn) - 0.5) * off * 3.2;
    float burst = exp(-across * across * 26.0) * smoothstep(long_ * 1.02, long_ * 0.4, off) * 0.55
      + exp(-(across * across + (off - long_) * (off - long_)) * 260.0) * 1.6 + exp(-off * off * 70.0) * 1.4 + exp(-off * off * 2.5) * 0.10;
    sum += uFlashColor[i] * step(0.0, along) * burst * 0.5;
  }
  return sum;
}
`;

const FRAGMENT = /* glsl */ `
uniform float uTime;
${LIGHT_GLSL}
${NOISE}
${MIRROR}
uniform mat4 uEyeToGroup[2], uHeadBone;
uniform vec3 uEye, uHeadCentre, uEyeCentre;
uniform mat3 uEyeAxes;
uniform vec4 uEyeShape, uLids, uPupil;
uniform vec2 uThirdLid;
uniform float uRadius;
uniform vec2 uLidShape; // angle where the lids meet, skew of the upper one
centroid varying vec3 vLocal, vPoint;
centroid varying float vSide;
const float IRIS = ${IRIS.toFixed(3)};

/** Below 0 inside the pupil. A lens with pointed ends that opens to an oval. */
float pupilEdge(vec2 q) {
  float y = clamp(q.y / uPupil.y, -1.0, 1.0);
  float half_ = uPupil.x * pow(max(1.0 - y * y, 0.0), uPupil.z);
  return abs(q.x) - half_ + max(abs(q.y) - uPupil.y, 0.0);
}

vec3 iris(vec2 q, vec3 view, vec3 lightSide, out float hole) {
  float r = length(q) / IRIS;
  float a = atan(q.y, q.x) / 6.2831853 + 0.5;
  float edge = pupilEdge(q);
  float soft = max(fwidth(edge), 0.004);
  hole = 1.0 - smoothstep(-soft, soft * 1.5, edge);

  // 0 at the pupil, 1 at the outer ring: the fibres stretch when the pupil opens.
  float inner = 1.0 / (length(q / max(length(q), 1e-4) / vec2(max(uPupil.x, 0.02), uPupil.y)) * IRIS);
  float t = clamp((r - inner) / max(1.0 - inner, 0.05), 0.0, 1.0);

  float wander = ringNoise(vec2(a * 24.0, t * 2.5), 24.0) - 0.5;
  float bundles = ringNoise(vec2(a * 46.0 + wander * 1.1, t * 1.6 + 3.0), 46.0);
  float fibres = ringNoise(vec2(a * 150.0 + wander * 4.5, t * 3.2), 150.0);
  float fine = ringNoise(vec2(a * 380.0 + wander * 9.0, t * 6.0), 380.0);
  float detail = 1.0 - smoothstep(0.004, 0.02, fwidth(a) + fwidth(t) * 0.2);
  float weave = bundles * 0.26 + mix(0.5, fibres, detail) * 0.40 + mix(0.5, fine, detail) * 0.34;
  float hollow = smoothstep(0.62, 0.86, ringNoise(vec2(a * 17.0 + wander, t * 3.4 + 9.0), 17.0)) * smoothstep(0.15, 0.4, t) * smoothstep(0.95, 0.7, t);

  vec3 honey = vec3(0.80, 0.27, 0.012), amber = vec3(0.70, 0.36, 0.020), green = vec3(0.24, 0.36, 0.030), moss = vec3(0.060, 0.115, 0.018);
  vec3 c = mix(honey, amber, smoothstep(0.0, 0.16, t));
  c = mix(c, green, smoothstep(0.12, 0.55, t + (weave - 0.5) * 0.5));
  c = mix(c, moss, smoothstep(0.50, 1.0, t + (weave - 0.5) * 0.4));
  float thread = smoothstep(0.22, 0.78, weave);
  c *= 0.45 + 0.85 * thread * thread;
  c *= 1.0 - 0.6 * hollow;
  c += vec3(0.34, 0.24, 0.035) * thread * thread * thread * thread * 0.35;

  // Dark ring outside, thin dark seam at the pupil, and the bowl shape: light collects opposite its source.
  c *= 1.0 - 0.93 * smoothstep(0.80, 1.0, r + (weave - 0.5) * 0.05);
  c *= mix(0.35, 1.0, smoothstep(0.0, 0.05, edge));
  c *= 1.0 - 0.75 * dot(q / IRIS, lightSide.xy) * (0.6 + weave * 0.5);
  return max(c, vec3(0.0));
}

void main() {
  int side = int(vSide + 0.5);
  mat3 turn = mat3(uEyeToGroup[side]);
  vec3 q = vLocal;
  bool clear = q.z > 0.45;
  vec3 nLocal = normalize(mix(q, q - vec3(0.0, 0.0, ${CORNEA_CENTRE}), smoothstep(0.42, 0.52, q.z)));
  vec3 n = normalize(turn * nLocal);
  vec3 v = normalize(uEye - vPoint);
  vec3 vLocalDir = normalize(v * turn);

  // Position between the lids, in the frame in which they turn.
  float right = vSide;
  vec3 head = (vPoint - uHeadBone[3].xyz) * mat3(uHeadBone) - uHeadCentre;
  vec3 e = (head * vec3(right * 2.0 - 1.0, 1.0, 1.0) - uEyeCentre) * uEyeAxes;
  float a = atan(e.y, e.z - uEyeShape.y);
  float lower = side == 0 ? uLids.x : uLids.y, upper = side == 0 ? uLids.z : uLids.w;
  // As in lid_edges of tools/cat/head.py: the lids part less towards the corners.
  float u = clamp(e.x / (0.9 * uEyeShape.x), -1.0, 1.0), skewed = u - uLidShape.y * (1.0 - u * u);
  float belowUpper = uLidShape.x + (upper - uLidShape.x) * pow(max(1.0 - skewed * skewed, 0.0), 0.42) - a;
  float aboveLower = a - uLidShape.x - (lower - uLidShape.x) * pow(max(1.0 - u * u, 0.0), 0.42);
  float corner = 1.0 - smoothstep(0.62, 0.90, abs(e.x) / uEyeShape.x);
  float shade = mix(0.05, 1.0, smoothstep(0.0, 0.85, belowUpper)) * mix(0.4, 1.0, smoothstep(0.0, 0.22, aboveLower)) * mix(0.35, 1.0, corner);

  vec3 lantern = normalize(uLantern - vPoint);
  vec3 incoming = uFire * (0.10 + 0.32 * wrapped(dot(n, uFireDir), 0.75)) + uTree * 0.5 * wrapped(dot(n, uTreeDir), 0.7)
    + lanternLight(vPoint) * 1.05 + flashLight(vPoint, n, 0.7) * 0.5 + uNight * 0.03;

  incoming = mix(incoming, vec3(dot(incoming, vec3(0.4, 0.45, 0.15))), 0.6);

  // Through the cornea: bend the ray and meet the iris some way behind.
  vec3 ray = refract(-vLocalDir, nLocal, 1.0 / 1.336);
  vec3 behind = q + ray * max((q.z - 0.47) / max(-ray.z, 0.12), 0.0);
  vec3 sideLight = normalize((uFireDir * 0.8 + lantern * 0.5) * turn);
  float hole;
  vec3 c = iris(behind.xy, vLocalDir, sideLight, hole) * incoming;

  // The mirror layer behind the retina answers light that comes from where the guest stands.
  float answer = pow(max(dot(v, lantern), 0.0), 24.0);
  float bowl = 1.0 - smoothstep(0.0, 0.85, length(behind.xy + vLocalDir.xy * 0.35));
  vec3 tapetum = (vec3(0.10, 0.80, 0.38) + vec3(0.75, 0.55, 0.05) * bowl) * bowl * bowl;
  vec3 deep = vec3(0.0022, 0.0020, 0.0024) + tapetum * uPupil.w * answer * (0.002 + 0.006 * lanternLight(vPoint).r + 0.014 * dot(flashLight(vPoint, n, 0.5), vec3(0.33)));
  c = mix(c, deep, hole);

  // White of the eye: hardly seen on a cat, brownish and dark.
  float outside = smoothstep(IRIS * 0.97, IRIS * 1.03, length(q.xy)) + (clear ? 0.0 : 1.0);
  c = mix(c, vec3(0.05, 0.032, 0.026) * incoming * 0.5, clamp(outside, 0.0, 1.0));

  // Third lid, sliding out of the inner corner.
  float third = side == 0 ? uThirdLid.x : uThirdLid.y;
  float cover = 1.0 - smoothstep(-0.02, 0.03, e.x / uEyeShape.x - (-1.02 + third * 1.5) - 0.10 * e.y * e.y / (uEyeShape.x * uEyeShape.x));
  c = mix(c, vec3(0.20, 0.105, 0.095) * incoming * (0.55 + 0.45 * smoothstep(-1.0, 0.3, e.x / uEyeShape.x)), cover);

  // The inner corner ends in a dark, wet fold.
  c = mix(c, vec3(0.030, 0.016, 0.014) * incoming, smoothstep(-0.70, -0.84, e.x / uEyeShape.x));

  c *= shade;

  // Wet surface: Fresnel mirror of the surroundings, hidden where the lids stand in front.
  // A flatter mirror than the real cornea shows the guests more of their own hotel.
  vec3 mirrorDir = reflect(-v, normalize(mix(n, normalize(v + turn[2]), 0.42)));
  float facing = clamp(dot(n, v), 0.0, 1.0); // rounding errors above 1 would make pow() return NaN
  float fresnel = 0.036 + 0.70 * pow(1.0 - facing, 5.0);
  float open_ = smoothstep(0.0, 0.16, belowUpper) * mix(0.45, 1.0, corner);
  c += mirrored(vPoint, mirrorDir) * fresnel * open_ * mix(1.0, 0.35, cover);
  // Tear line: a bright thread of water on the lower lid.
  float tear = bell((aboveLower - 0.045) / 0.030) * corner;
  float glint = 0.35 + 0.65 * ringNoise(vec2(e.x * 5.0 + 40.0, 1.0), 1000.0);
  c += tear * glint * glint * (uFire * 0.12 * wrapped(e.x * (right * 2.0 - 1.0) * 0.5 + 0.3, 0.6) + lanternLight(vPoint) * 0.22 + uTree * 0.05 + flashLight(vPoint, n, 1.0) * 0.15);

  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createEyes(header: CatHeader, light: LightUniforms, pose: PoseUniforms, eyes: EyeUniforms) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...light, ...pose, ...eyes, uRadius: { value: header.eye.radius }, uLidShape: { value: new THREE.Vector2(header.eye.lidShut, header.eye.upperSkew) } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
  });
  const mesh = new THREE.Mesh(eyeGeometry(), material);
  mesh.frustumCulled = false;
  return mesh;
}
