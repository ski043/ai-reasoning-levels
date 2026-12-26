import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HAZE } from "./night";
import type { Piece } from "./party";
import { REST, smooth } from "./time";
import { shared } from "./shared";

/** Where the basket hangs at 11:59:59. The telescope on the balcony points straight at it. */
const HOME = new THREE.Vector3(19, 9.5, -79);
/** The front lens of our telescope: the passenger is looking right back at it. */
const YOU = new THREE.Vector3(1.92, 1.43, -7.06);
/** The mouth of the envelope and its widest part, above the basket floor. */
const MOUTH = 3.9;

const LIGHT = /* glsl */ `
  uniform float uBurner;
  uniform vec3 uFlame;
  varying vec3 vWorld, vLocal, vNormalW, vColour;
  vec3 night(vec3 n) {
    float l = max(dot(n, vec3(-.337, .492, -.803)), 0.), r = max(dot(n, vec3(.406, .419, -.812)), 0.);
    return vec3(.055, .072, .13) * (.7 + .3 * n.y) + uLeft * (l * .45 + .14) + uRight * (r * .45 + .14);
  }
`;

const VERTEX = /* glsl */ `
  attribute vec3 color;
  varying vec3 vWorld, vLocal, vNormalW, vColour;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.);
    vWorld = w.xyz; vLocal = position; vColour = color;
    vNormalW = mat3(modelMatrix) * normal;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

type Tone = [number, number, number];
const COAT: Tone = [0.035, 0.05, 0.075];
const SKIN: Tone = [0.62, 0.38, 0.27];
const SHIRT: Tone = [0.85, 0.82, 0.76];
const WICKER: Tone = [0.42, 0.25, 0.12];
const ROPE: Tone = [0.30, 0.22, 0.14];
const BRASS: Tone = [0.80, 0.52, 0.20];
const SCARF: Tone = [0.62, 0.06, 0.07];

function toned(geometry: THREE.BufferGeometry, tone: Tone): THREE.BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  const colours = new Float32Array(plain.attributes.position.count * 3);
  for (let i = 0; i < colours.length; i += 3) colours.set(tone, i);
  plain.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  plain.deleteAttribute("uv");
  return plain;
}

function rod(from: Tone, to: Tone, r0: number, r1: number, tone: Tone, sides = 10): THREE.BufferGeometry {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const along = b.clone().sub(a);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize());
  return toned(new THREE.CylinderGeometry(r1, r0, along.length(), sides).applyQuaternion(turn).translate(...a.add(b).multiplyScalar(0.5).toArray()), tone);
}

const ball = (x: number, y: number, z: number, r: number, tone: Tone, tall = 1) => toned(new THREE.SphereGeometry(r, 18, 12).scale(1, tall, 1).translate(x, y, z), tone);
const turned = (points: [number, number][], tone: Tone, sides = 24) => toned(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides), tone);

/** Silk in twelve gores, one for every hour, each swelling a little between its seams. */
function envelope(): THREE.BufferGeometry {
  const rows = 40;
  const sides = 144;
  const profile = (k: number): [number, number] => {
    // From the narrow mouth up over the shoulder to the crown.
    const a = k * Math.PI * 0.86 + Math.PI * 0.14;
    const r = Math.sin(a) ** 0.92 * 4.7;
    const y = MOUTH + 5.6 - Math.cos(a) * (a < Math.PI / 2 ? 6.1 : 4.4);
    return [Math.max(r, 0.001), y];
  };
  const geometry = new THREE.PlaneGeometry(1, 1, sides, rows);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5;
    const [r, y] = profile(p.getY(i) + 0.5);
    const swell = 1 + 0.035 * Math.abs(Math.sin(u * Math.PI * 12));
    p.setXYZ(i, Math.sin(u * Math.PI * 2) * r * swell, y, Math.cos(u * Math.PI * 2) * r * swell);
  }
  geometry.computeVertexNormals();
  geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(p.count * 3), 3));
  return geometry;
}

function banner(): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 200;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#efe3c8";
  c.fillRect(0, 0, 1024, 200);
  c.strokeStyle = "#8d1424";
  c.lineWidth = 7;
  c.strokeRect(14, 14, 996, 172);
  c.fillStyle = "#8d1424";
  c.font = "118px Federo";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("HELLO, ROOM 68", 512, 108);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const cloth = new THREE.PlaneGeometry(4.2, 0.82, 40, 2);
  const mesh = new THREE.Mesh(cloth, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared, tMap: { value: map } },
    vertexShader: /* glsl */ `
      uniform float uStory;
      varying vec2 vUv; varying vec3 vWorld; varying float vFold;
      void main() {
        vUv = uv;
        vec3 q = position;
        float a = q.x * 2.6 - (uStory + 1.) * 3.2;
        q.z += sin(a) * .09; vFold = cos(a);
        vec4 w = modelMatrix * vec4(q, 1.); vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tMap;
      varying vec2 vUv; varying vec3 vWorld; varying float vFold;
      ${HAZE}
      void main() {
        vec2 q = gl_FrontFacing ? vUv : vec2(1. - vUv.x, vUv.y);
        vec3 c = texture2D(tMap, q).rgb * (vec3(.42, .33, .24) + (uLeft + uRight) * .2) * (1. + .22 * vFold);
        gl_FragColor = vec4(hazed(c, vWorld), 1.);
      }`,
  }));
  mesh.position.set(0, -0.75, 0.62);
  return mesh;
}

/** A balloon over the old town, and in it the only other person in the city who is awake. */
export function buildBalloon(): Piece {
  const burner = { value: 1 };
  const uniforms = { ...shared, uBurner: burner, uFlame: { value: new THREE.Vector3() } };

  const silk = new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide, vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${HAZE}
      ${LIGHT}
      void main() {
        vec3 n = normalize(vNormalW) * (gl_FrontFacing ? 1. : -1.);
        float around = atan(vLocal.x, vLocal.z) / 6.2831853 * 12.;
        float gore = floor(around + 24.), inGore = fract(around + 24.);
        float up = (vLocal.y - ${MOUTH.toFixed(1)}) / 10.;
        vec3 dye = mod(gore, 2.) < .5 ? vec3(.50, .018, .030) : vec3(.82, .64, .40);
        // A dark belt with a gold hour mark on every gore.
        float belt = smoothstep(.385, .39, up) * smoothstep(.555, .55, up);
        dye = mix(dye, vec3(.030, .060, .085), belt);
        float edge = max(fwidth(inGore), .004);
        float mark = smoothstep(.10 + edge, .10, abs(inGore - .5)) * smoothstep(.41, .415, up) * smoothstep(.53, .525, up);
        dye = mix(dye, vec3(.95, .66, .26), mark);
        dye = mix(dye, vec3(.95, .66, .26), max(smoothstep(.012, .008, abs(up - .378)), smoothstep(.012, .008, abs(up - .562))));
        float seam = smoothstep(0., .035, min(inGore, 1. - inGore));
        // The flame shines through the silk, strongest just above the mouth.
        vec3 inside = vec3(1., .54, .22) * (1.5 * exp(-max(up, 0.) * 3.4) + .10) * uBurner;
        vec3 toEye = normalize(cameraPosition - vWorld);
        inside *= .30 + .70 * pow(abs(dot(n, toEye)), 1.3);
        vec3 c = dye * (night(n) * .9 + inside * (gl_FrontFacing ? 1. : 1.8)) * mix(.55, 1., seam);
        gl_FragColor = vec4(hazed(c, vWorld), 1.);
      }`,
  });

  const solid = new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${HAZE}
      ${LIGHT}
      void main() {
        vec3 n = normalize(vNormalW), toEye = normalize(cameraPosition - vWorld);
        vec3 flame = uFlame - vWorld;
        float d = length(flame);
        float wrap = max(dot(n, flame / d) * .7 + .3, 0.);
        vec3 light = night(n) + vec3(1., .52, .20) * (wrap * 5. / (1. + d * d * .55) + .10) * uBurner;
        vec3 c = vColour * light;
        // Brass, and the edge of a coat against the light.
        float shine = pow(max(dot(normalize(flame / d + toEye), n), 0.), 26.);
        c += mix(vec3(1., .6, .3) * .05, vColour * 2.4, step(.7, vColour.r) * step(vColour.b, .3)) * shine * uBurner;
        gl_FragColor = vec4(hazed(c, vWorld), 1.);
      }`,
  });

  // The basket, its ropes, and the burner under the mouth.
  const parts: THREE.BufferGeometry[] = [];
  parts.push(toned(new THREE.BoxGeometry(1.5, 1.02, 1.1).translate(0, 0.51, 0), WICKER));
  for (let i = 0; i < 6; i++) parts.push(toned(new THREE.BoxGeometry(1.54, 0.05, 1.14).translate(0, 0.08 + i * 0.17, 0), [WICKER[0] * 0.6, WICKER[1] * 0.6, WICKER[2] * 0.6]));
  parts.push(toned(new THREE.BoxGeometry(1.62, 0.10, 1.22).translate(0, 1.04, 0), [0.30, 0.10, 0.06]));
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    parts.push(rod([x * 0.72, 1.05, z * 0.52], [x * 0.42, 2.75, z * 0.36], 0.028, 0.028, BRASS, 6));
    parts.push(rod([x * 0.42, 2.75, z * 0.36], [x * 1.25, MOUTH + 0.42, z * 1.25], 0.020, 0.020, ROPE, 5));
    parts.push(rod([x * 0.42, 2.75, z * 0.36], [x * 1.74, MOUTH + 0.42, z * 0.3], 0.016, 0.016, ROPE, 5));
    // Sandbags.
    parts.push(ball(x * 0.60, 0.42, z * 0.62, 0.13, [0.38, 0.31, 0.22], 1.35));
  }
  parts.push(rod([-0.42, 2.75, 0], [0.42, 2.75, 0], 0.03, 0.03, BRASS, 6), rod([0, 2.62, 0], [0, 2.95, 0], 0.13, 0.17, BRASS, 14));

  // The passenger: overcoat, top hat, scarf, and a telescope pointed at you.
  parts.push(turned([[0.20, 0.3], [0.21, 0.95], [0.19, 1.20], [0.225, 1.45], [0.20, 1.58], [0.07, 1.66], [0, 1.66]], COAT));
  parts.push(toned(new THREE.BoxGeometry(0.13, 0.32, 0.05).translate(0, 1.40, 0.215), SHIRT));
  parts.push(toned(new THREE.TorusGeometry(0.095, 0.045, 8, 20).rotateX(Math.PI / 2).translate(0, 1.66, 0.01), SCARF), rod([-0.07, 1.64, 0.10], [-0.12, 1.28, 0.23], 0.04, 0.05, SCARF, 8));
  parts.push(ball(0, 1.80, 0.01, 0.112, SKIN, 1.18), ball(0, 1.785, 0.125, 0.02, SKIN));
  parts.push(turned([[0, 1.885], [0.21, 1.885], [0.215, 1.90], [0.125, 1.905], [0.118, 2.14], [0.128, 2.165], [0, 2.165]], [0.045, 0.045, 0.055]));
  parts.push(toned(new THREE.CylinderGeometry(0.1285, 0.1295, 0.045, 24, 1, true).translate(0, 1.93, 0), SCARF));
  parts.push(rod([-0.22, 1.50, 0], [-0.36, 1.36, 0.28], 0.075, 0.06, COAT), rod([-0.36, 1.36, 0.28], [-0.10, 1.72, 0.44], 0.06, 0.045, COAT), ball(-0.085, 1.745, 0.46, 0.05, SHIRT));
  parts.push(rod([-0.045, 1.815, 0.13], [-0.045, 1.800, 0.46], 0.030, 0.034, BRASS, 18), rod([-0.045, 1.800, 0.46], [-0.045, 1.785, 0.80], 0.044, 0.058, BRASS, 18));
  for (const x of [-1, 1]) parts.push(rod([x * 0.72, 0.02, 0.5], [x * 2.05, -0.36, 0.62], 0.014, 0.014, ROPE, 5));
  const still = new THREE.Mesh(mergeGeometries(parts), solid);

  // The other arm, which holds a glass, and waves once time allows it.
  const arm = new THREE.Mesh(mergeGeometries([
    rod([0, 0, 0], [0.16, 0.26, 0.04], 0.075, 0.06, COAT), rod([0.16, 0.26, 0.04], [0.17, 0.56, 0.08], 0.06, 0.045, COAT), ball(0.17, 0.61, 0.085, 0.05, SHIRT),
    rod([0.17, 0.60, 0.10], [0.17, 0.74, 0.10], 0.010, 0.010, SHIRT, 6), rod([0.17, 0.74, 0.10], [0.17, 0.92, 0.10], 0.022, 0.036, BRASS, 12),
  ]), solid);
  arm.position.set(0.22, 1.50, 0);

  // Starlight in the lens that looks at you.
  const glint = new THREE.Mesh(new THREE.CircleGeometry(0.052, 24), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `varying vec2 vUv; void main() { float d = length(vUv - vec2(-.25, .3)); gl_FragColor = vec4(vec3(.10, .16, .28) + vec3(1., .9, .7) * 5. * exp(-d * d * 14.), 1.); }`,
  }));
  glint.position.set(-0.045, 1.785, 0.803);

  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12).scale(1, 3.6, 1).translate(0, 0.5, 0), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `varying vec3 vN, vV; varying float vUp; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -p.xyz; vUp = position.y; gl_Position = projectionMatrix * p; }`,
    fragmentShader: /* glsl */ `uniform float uBurner; varying vec3 vN, vV; varying float vUp; void main() { float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); gl_FragColor = vec4(mix(vec3(1.2, 1.6, 3.), vec3(6., 2.6, .7), smoothstep(.0, .35, vUp)) * f * uBurner, 1.); }`,
  }));
  flame.position.y = 2.95;

  const object = new THREE.Group();
  object.add(new THREE.Mesh(envelope(), silk), still, arm, glint, flame, banner());
  object.traverse((o) => { o.frustumCulled = false; });
  const heading = Math.atan2(YOU.x - HOME.x, YOU.z - HOME.z);

  return {
    object,
    update(t: number) {
      const s = t - REST;
      object.position.set(HOME.x - s * 0.20, HOME.y + s * 0.16 + Math.sin(s * 0.42) * 0.5, HOME.z + Math.sin(s * 0.23) * 1.2);
      object.rotation.set(Math.sin(s * 0.8) * 0.022, heading + Math.sin(s * 0.31) * 0.10, Math.sin(s * 0.66) * 0.026);
      object.updateMatrixWorld();
      uniforms.uFlame.value.set(0, 3.1, 0).applyMatrix4(object.matrixWorld);
      // Two long burns, and a pilot glow between them.
      const burn = 1 - smooth(1.2, 1.9, s) + smooth(6.5, 6.8, s) * (1 - smooth(9.5, 10.4, s)) + smooth(15.5, 15.8, s) * (1 - smooth(19, 20, s)) + smooth(24.5, 26, s);
      burner.value = 0.34 + 0.66 * Math.min(1, burn) * (1 - 0.10 * Math.sin(s * 31) * Math.min(1, s));
      flame.scale.setScalar(0.35 + 0.65 * Math.min(1, burn));
      const wave = smooth(1.5, 2.6, s) * (1 - smooth(22, 25, s));
      arm.rotation.z = -Math.sin((s - 1.5) * 5.2) * 0.34 * wave - 0.10 * wave;
    },
  };
}
