import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { approach, clamp, SEA, seaUniforms, smoothstep, U } from "./shared";

/**
 * Something very old that heard the fog signal.
 *
 * Her body is a skin around a path: every vertex knows how far behind her nose it
 * lies and looks up where the path was that far back. Moving her is one number.
 * She is as long as the way around the lighthouse, so when she stops, every
 * window has some of her in it.
 */
const LENGTH = 62;
const EYE = { x: 7.3, phi: -1.62, radius: 0.86 };
const ORBIT = 10.9;
const SAMPLES = 1024;

// Half height of the body at distances from the nose.
const GIRTH = [[0, 0.05], [0.4, 1.05], [1.4, 1.75], [3.2, 2.35], [6, 2.8], [10, 3.15], [15, 3.3], [21, 3.1], [29, 2.45], [38, 1.6], [47, 0.92], [55, 0.45], [62, 0.05]];
export function girth(x: number) {
  for (let i = 1; i < GIRTH.length; i++) {
    const [x0, y0] = GIRTH[i - 1], [x1, y1] = GIRTH[i];
    if (x <= x1) {
      const m = (k: number) => {
        const a = GIRTH[Math.max(0, k - 1)], b = GIRTH[Math.min(GIRTH.length - 1, k + 1)];
        return (b[1] - a[1]) / (b[0] - a[0]);
      };
      const t = (x - x0) / (x1 - x0), h = x1 - x0, m0 = m(i - 1), m1 = m(i);
      const s = (2 * t ** 3 - 3 * t * t + 1) * y0 + (t ** 3 - 2 * t * t + t) * h * m0 + (-2 * t ** 3 + 3 * t * t) * y1 + (t ** 3 - t * t) * h * m1;
      return Math.max(0.01, s);
    }
  }
  return 0.01;
}

const PATH = /* glsl */ `
uniform sampler2D uPath; uniform float uHead, uStep, uSwim;
vec3 pathAt(float u) {
  float f = clamp(u / uStep, 0., ${SAMPLES - 2}.); float i = floor(f);
  return mix(texelFetch(uPath, ivec2(int(i), 0), 0).xyz, texelFetch(uPath, ivec2(int(i) + 1, 0), 0).xyz, f - i);
}
/** Body space (behind the nose, to her right, up) to the world, with its axes. */
vec3 bodyToWorld(vec3 b, out mat3 frame) {
  float u = uHead - b.x; vec3 p = pathAt(u), t = normalize(pathAt(u + 1.2) - pathAt(u - 1.2));
  vec3 s = normalize(cross(t, vec3(0., 1., 0.))), up = cross(s, t);
  float loose = smoothstep(14., 60., b.x);
  p += s * sin(b.x * .17 - uSwim) * .9 * loose + up * sin(b.x * .11 - uSwim * .7) * .8 * loose;
  float roll = -.10 + .05 * sin(uSwim * .5 - b.x * .05); vec3 s2 = s * cos(roll) + up * sin(roll); up = up * cos(roll) - s * sin(roll);
  frame = mat3(-t, s2, up);
  return p + s2 * b.y + up * b.z;
}
`;

const BUMP = /* glsl */ `
vec3 bumped(vec3 p, vec3 n, float h) {
  vec3 sx = dFdx(p), sy = dFdy(p), r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
`;

type BodyUniforms = Record<string, THREE.IUniform>;

function skinMaterial(uniforms: BodyUniforms, textures: Record<string, THREE.Texture>) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...seaUniforms, ...uniforms, map: { value: textures.skin }, bump: { value: textures.skin_n } },
    vertexShader: /* glsl */ `
      ${SEA} ${PATH}
      attribute vec2 aSkin; attribute float aFin;    // metres along and around; 1 on fins
      varying vec3 vW, vN, vT, vB; varying vec2 vS; varying float vFin, vGirth;
      void main() {
        mat3 f; vec3 b = position; vFin = aFin;
        if (aFin > .5) b.y += sin(b.x * .55 - uSwim * 2. ) * .5 * uv.y * uv.y + sin(b.x * 1.3 - uSwim * 3.1) * .12 * uv.y;
        vW = bodyToWorld(b, f); vN = normalize(f * normal); vS = aSkin; vGirth = uv.y;
        vec2 o = normalize(b.yz + vec2(0., 1e-4)); vT = f[0]; vB = f * vec3(0., o.y, -o.x);   // along her, and around her
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${SEA} ${BUMP}
      uniform sampler2D map, bump; uniform float uPulse, uShine; uniform vec2 uEyeAt;
      varying vec3 vW, vN, vT, vB; varying vec2 vS; varying float vFin, vGirth;
      float eyeDistance(vec2 s) { vec2 e = s - uEyeAt; e.y *= 1.12; return length(e); }
      /** Folds of skin run around the eye. */
      float folds(vec2 s) {
        float d = eyeDistance(s), near = exp(-pow(max(0., d - 1.) * .75, 2.)), wob = noiseExact(vec3(s * 1.7, 1.)) * 5.;
        return near * (.020 * sin(d * 15. + wob) + .006 * sin(d * 37. + wob * 2.)) + .030 * noiseExact(vec3(s * vec2(1.1, 2.6), 8.));
      }
      float spots(vec2 s, float row, float gap, float size) {
        float i = floor(s.x / gap), j = hash(vec3(i, row * 7., 3.)); vec2 d = vec2((fract(s.x / gap) - .5 + (j - .5) * .4) * gap, abs(s.y) - row - (j - .5) * .16);
        float q = dot(d, d) / (size * size); return exp(-q * 3.) + .16 * exp(-q * .22);
      }
      void main() {
        vec3 v = normalize(uCam - vW), n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
        vec3 glow = uVisitorColor * uShine;
        if (vFin > .5) {
          float ribs = pow(.5 + .5 * cos(vS.x * 9.), 5.), edge = smoothstep(.72, 1., vGirth);
          vec3 l = vec3(.05, .07, .09) * seaLight(vW, n) * (1. + ribs) + glow * (edge * edge * (.25 + .75 * noise(vec3(vS.x * 1.4, vS.y * 2., 3.))) + ribs * .10 * vGirth + .02) * (.5 + .5 * sin(vS.x * .5 - uPulse));
          gl_FragColor = vec4(fogged(l, vW), 1.); return;
        }
        vec2 uv = vS * vec2(.24, .24); vec3 c = texture2D(map, uv).rgb; c = mix(c, texture2D(map, uv * .23 + .37).rgb, .4);
        float around = vS.y;                                     // 0 on her back, grows downwards, negative on her left
        float belly = smoothstep(4.6, 7.4, abs(around)) * smoothstep(34., 18., vS.x);
        c = mix(c, c * vec3(1.5, 1.45, 1.35) + .05, belly);
        float d = eyeDistance(vS), near = exp(-pow(max(0., d - 1.) * .75, 2.));
        float mouth = around + 4.05 + .9 * smoothstep(1., 7.5, vS.x) - .5 * smoothstep(5., 8.5, vS.x); float line = exp(-pow(mouth / .075, 2.)) * smoothstep(8.6, 7., vS.x);
        c *= 1. - .6 * line; c *= 1. - .35 * near * smoothstep(1.6, .85, d);
        float h = folds(vS), step1 = .02; vec2 slope = (vec2(folds(vS + vec2(step1, 0.)), folds(vS + vec2(0., step1))) - h) / step1;
        vec4 fine = texture2D(bump, uv); vec2 t = (fine.xy * 2. - 1.) * .34 + (texture2D(bump, uv * .31 + .2).xy * 2. - 1.) * .16;
        c *= .86 + 7. * h * near;
        n = normalize(n - (normalize(vT) * (slope.x * .8 - t.x) + normalize(vB) * (slope.y * .8 - t.y)));
        vec3 l = c * c * seaLight(vW, n) * 2.7;
        // Wet skin: a broad shine from the lamp behind the glass.
        vec3 L = normalize(vec3(0., LAMP_Y, 0.) - vW), H = normalize(L + v); float dl = length(vW.xz);
        l += LAMPLIGHT * (uLamp * 1.5 + uSmall * .3 + beamAt(vW)) * (pow(max(dot(n, H), 0.), 60.) * .13 + pow(max(dot(n, H), 0.), 9.) * .02) * exp(-(dl - 5.) * .22) * (1.4 - fine.b);
        l += (vec3(.02, .09, .13) + glow * .05) * pow(1. - max(dot(n, v), 0.), 4.);
        // Rows of lights. A slow wave runs down them.
        float wave = .30 + .70 * pow(.5 + .5 * sin(vS.x * .42 - uPulse), 3.), off = smoothstep(1.0, 1.5, d) * smoothstep(1.2, 2.6, vS.x);
        float s = spots(vS, 3.0, .82, .085) + spots(vS + 1.7, 5.7, 1.10, .10) + .7 * spots(vS + vec2(.4, 0.), 2.2, .46, .05) * smoothstep(11., 16., vS.x);
        vec2 g = vS * 2.4, gi = floor(g); float r = hash(vec3(gi, 9.)); vec2 gd = fract(g) - .5 - (vec2(hash(vec3(gi, 2.)), hash(vec3(gi, 5.))) - .5) * .6;
        s += step(.80, r) * exp(-dot(gd, gd) * 130.) * .55 * smoothstep(1.0, 2.4, abs(around)) * (.6 + .4 * sin(uTime * 1.3 + r * 60.));
        l += glow * s * wave * off * 1.7;
        gl_FragColor = vec4(fogged(l, vW), 1.);
      }`,
  });
}

function body() {
  const nx = 330, na = 170, position: number[] = [], skin: number[] = [], uv: number[] = [], index: number[] = [];
  const eyeArc = EYE.phi * girth(EYE.x);
  for (let i = 0; i <= nx; i++) {
    const x = LENGTH * Math.pow(i / nx, 1.62), g = girth(x);
    for (let j = 0; j <= na; j++) {
      // The seam is on the far side of her, and the eye side gets more vertices.
      const q = j / na, phi = Math.PI * 0.75 - q * Math.PI * 2 + 0.32 * Math.sin((q - 0.69) * Math.PI * 2) ;
      const arc = phi * g, d = Math.hypot(x - EYE.x, (arc - eyeArc) * 1.05), under = Math.abs(((phi + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      let r = g;
      r -= 0.52 * Math.exp(-Math.pow(d / 1.02, 4));                                       // socket
      r += 0.26 * Math.exp(-Math.pow((d - 1.42) / 0.42, 2)) * (arc > eyeArc ? 1 : 0.55);   // brow and cheek
      r += 0.06 * Math.abs(Math.sin(phi * 21)) * smoothstep(1.95, 2.25, under) * smoothstep(1, 5, x) * smoothstep(30, 18, x);
      r += 0.10 * Math.sin(x * 0.9) * Math.sin(phi * 2 + x * 0.3) * smoothstep(3, 12, x) * Math.min(1, g / 3);
      const flat = 1 - 0.16 * smoothstep(9, 0, x), jaw = Math.cos(phi) < 0 ? 1 - 0.14 * smoothstep(8, 1, x) : 1;
      position.push(x, Math.sin(phi) * r * (1 + 0.05 * smoothstep(2, 8, x)), Math.cos(phi) * r * flat * jaw);
      skin.push(x, arc);
      uv.push(j / na, g / 3.3);
      if (i < nx && j < na) { const a = i * (na + 1) + j, b = a + na + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("aSkin", new THREE.Float32BufferAttribute(skin, 2));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const at = g.attributes.position, probe = new THREE.Vector3(), n = new THREE.Vector3(), mid = Math.floor(nx * 0.4) * (na + 1) + 20;
  if (n.fromBufferAttribute(g.attributes.normal, mid).dot(probe.fromBufferAttribute(at, mid).setX(0)) < 0) {
    const normals = g.attributes.normal; for (let i = 0; i < normals.count; i++) normals.setXYZ(i, -normals.getX(i), -normals.getY(i), -normals.getZ(i));
    const ix = g.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
  }
  g.setAttribute("aFin", new THREE.Float32BufferAttribute(new Float32Array(at.count), 1));

  const sheet = (place: (s: number, t: number) => [number, number, number], nu: number, nv: number, fin: number) => {
    const s = new THREE.PlaneGeometry(1, 1, nu, nv), p = s.attributes.position, sk = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const a = p.getX(i) + 0.5, b = p.getY(i) + 0.5, [x, y, z] = place(a, b);
      p.setXYZ(i, x, y, z); s.attributes.uv.setXY(i, a, b); sk.set([x, fin ? z : 3.6 + b * 6], i * 2);
    }
    s.computeVertexNormals();
    s.setAttribute("aSkin", new THREE.BufferAttribute(sk, 2));
    s.setAttribute("aFin", new THREE.BufferAttribute(new Float32Array(p.count).fill(fin), 1));
    return s;
  };
  // A ribbon of fin along her back, another below, and two paddles.
  const crest = (s: number) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(s, 0.75))), 0.7);
  const back = sheet((s, t) => { const x = 21 + s * 42.5; return [x + t * 1.8, 0, girth(Math.min(x, 62)) * 0.94 + t * (0.5 + 2.5 * crest(s))]; }, 160, 8, 1);
  const keel = sheet((s, t) => { const x = 37 + s * 26.5; return [x + t * 1.8, 0, -girth(Math.min(x, 62)) * 0.94 - t * (0.3 + 2.2 * crest(s))]; }, 110, 8, 1);
  const paddle = (side: number) => sheet((s, t) => {
    const a = s * Math.PI * 2, chord = (1.55 * (1 - t * 0.62) * Math.pow(1 - Math.pow(t, 6), 0.5) + 0.02);
    return [13.4 + Math.cos(a) * chord + t * t * 5.4 + t * 1.2, side * (2.35 + t * 1.5 + Math.sin(a) * 0.05), -1.5 - t * 3.7 - 0.05 * t + Math.sin(a) * 0.26 * (1 - t * 0.7)];
  }, 26, 22, 0);
  return mergeGeometries([g, back, keel, paddle(1), paddle(-1)]);
}

function eyeball(uniforms: BodyUniforms) {
  return new THREE.Mesh(new THREE.SphereGeometry(EYE.radius, 48, 36), new THREE.ShaderMaterial({
    uniforms: { ...seaUniforms, ...uniforms },
    vertexShader: `varying vec3 vP, vW, vN; void main() { vP = normalize(position); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      ${SEA}
      uniform float uPupil, uShine; uniform samplerCube uRoom; uniform mat3 uEyeInverse;
      varying vec3 vP, vW, vN;
      void main() {
        vec3 v = normalize(uCam - vW), n = normalize(vN);
        // Look through the cornea onto the iris lying below it.
        vec3 lv = uEyeInverse * v, r = refract(-lv, vP, .75); float depth = .80;
        float k = (depth - vP.z) / min(-.15, r.z); vec2 q = vP.z > .5 ? vP.xy + r.xy * k : vP.xy;
        float d = length(q), a = atan(q.y, q.x);
        vec2 slit = q / vec2(mix(.26, .50, uPupil), mix(.045, .40, uPupil)); float pupil = pow(pow(abs(slit.x), 2.4) + pow(abs(slit.y), 2.), .5);
        float fibre = noise(vec3(a * 16., d * 3., 1.)) * .5 + noise(vec3(a * 46., d * 5., 5.)) * .35 + noise(vec3(a * 9. + d * 8., d * 14., 9.)) * .35;
        vec3 iris = mix(vec3(.95, .60, .17), vec3(.02, .13, .15), smoothstep(.22, .56, d + (fibre - .5) * .2)) * (.35 + fibre * 1.05);
        iris += vec3(1., .72, .26) * exp(-pow((pupil - 1.18) * 4., 2.)) * .55;
        iris *= smoothstep(.68, .50, d);
        vec3 white = mix(vec3(.030, .032, .035), vec3(.12, .10, .09), noise(vec3(vP * 5.))) * (.6 + .4 * noise(vec3(a * 30., d * 6., 2.)));
        vec3 c = mix(iris, white, smoothstep(.60, .72, d)); c *= smoothstep(.93, 1.10, pupil);
        vec3 light = seaLight(vW, n);
        vec3 l = c * (light * 1.6 + .10 + uVisitorColor * uShine * .08) + iris * smoothstep(.93, 1.1, pupil) * (.10 + .16 * uDark) * step(d, .7);
        // The lit room, very small, curved across the eye.
        vec3 R = reflect(-v, n); float fr = .07 + .6 * pow(1. - max(dot(n, v), 0.), 4.);
        l += textureCube(uRoom, vec3(-R.x, R.y, R.z)).rgb * fr * (uLamp * 1.1 + uSmall * .12 + .02);
        vec3 L = normalize(vec3(0., LAMP_Y, 0.) - vW); float hl = max(dot(R, L), 0.);
        l += LAMPLIGHT * (uLamp * (smoothstep(.988, .996, hl) * 5. + pow(hl, 60.) * .5) + uSmall * smoothstep(.994, .998, hl) * .7);
        vec3 W = normalize(vec3(.3, .7, 0.) + L); l += vec3(.30, .75, .9) * smoothstep(.990, .997, max(dot(R, W), 0.)) * .5;
        gl_FragColor = vec4(fogged(l, vW), 1.);
      }`,
  }));
}

function lid(upper: boolean, textures: Record<string, THREE.Texture>, uniforms: BodyUniforms) {
  const r = EYE.radius * 1.045;
  // Half a shell whose rim lies along her body (x), thickened at the edge.
  const shell = new THREE.SphereGeometry(r, 44, 20, 0, Math.PI * 2, 0, Math.PI / 2);
  const rim = new THREE.TorusGeometry(r, 0.055, 10, 60).rotateX(Math.PI / 2);
  const g = mergeGeometries([shell, rim]);
  if (!upper) g.rotateX(Math.PI);
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...seaUniforms, ...uniforms, map: { value: textures.skin } },
    vertexShader: `varying vec3 vP, vW, vN; void main() { vP = position; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      ${SEA} ${BUMP}
      uniform sampler2D map; varying vec3 vP, vW, vN;
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.), v = normalize(uCam - vW); float e = abs(vP.y);
        vec3 c = texture2D(map, vP.xy * .3 + vP.zz * .1).rgb; c *= mix(.55, 1., smoothstep(.0, .16, e));
        float h = .009 * sin(e * 44. + noise(vP * 5.) * 3.) + .004 * sin(e * 96. + noise(vP * 9.) * 4.);
        n = bumped(vW, n, h * smoothstep(.02, .14, e));
        vec3 l = c * c * seaLight(vW, n) * 2.7; vec3 L = normalize(vec3(0., LAMP_Y, 0.) - vW);
        l += LAMPLIGHT * (uLamp * 1.4 + uSmall * .3) * pow(max(dot(n, normalize(L + v)), 0.), 30.) * .05;
        gl_FragColor = vec4(fogged(l, vW), 1.);
      }`,
  }));
}

export class Visitor {
  readonly group = new THREE.Group();
  /** 0 shut, 1 open. */
  lids = 0;
  pupil = 0.6;
  shine = 0;
  /** World position of the eye. */
  readonly eye = new THREE.Vector3();
  #uniforms = {
    uPath: { value: null as THREE.DataTexture | null }, uHead: { value: 0 }, uStep: { value: 0.5 }, uSwim: { value: 0 }, uPulse: { value: 0 }, uShine: { value: 0 },
    uEyeAt: { value: new THREE.Vector2(EYE.x, EYE.phi * girth(EYE.x)) }, uPupil: { value: 0.5 }, uRoom: { value: null as THREE.Texture | null }, uEyeInverse: { value: new THREE.Matrix3() },
  };
  #path: THREE.Vector3[] = [];
  #step = 0.5;
  #hold = 0;
  #ball: THREE.Mesh;
  #socket = new THREE.Group();
  #upper: THREE.Mesh;
  #lower: THREE.Mesh;
  #gaze = new THREE.Quaternion();

  constructor(textures: Record<string, THREE.Texture>, room: THREE.Texture) {
    this.#uniforms.uRoom.value = room;
    const mesh = new THREE.Mesh(body(), skinMaterial(this.#uniforms, textures));
    mesh.frustumCulled = false;
    this.#ball = eyeball(this.#uniforms);
    this.#upper = lid(true, textures, this.#uniforms);
    this.#lower = lid(false, textures, this.#uniforms);
    this.#socket.add(this.#upper, this.#lower);
    this.group.add(mesh, this.#ball, this.#socket);
    this.group.visible = false;
    this.plan(0);
  }

  /** Lays the path so that the eye comes to rest at a bearing (radians). */
  plan(bearing: number) {
    const points: THREE.Vector3[] = [];
    const stop = bearing + EYE.x / ORBIT, first = stop - Math.PI * 2 * 1.42, last = stop + Math.PI * 2 * 1.15;
    const n = 900;
    let hold = 0;
    for (let i = 0; i <= n; i++) {
      const a = first + ((last - first) * i) / n;
      const before = clamp((stop - 5.6 - a) / (stop - 5.6 - first)), after = clamp((a - stop - 1.1) / (last - stop - 1.1));
      const r = ORBIT + 74 * Math.pow(before, 1.7) + 30 * Math.pow(after, 1.8);
      const y = 2.75 + 5.5 * before + 34 * Math.pow(after, 1.7) - 0.5 * Math.sin((a - stop) * 1.3) * (1 - after);
      points.push(new THREE.Vector3(Math.cos(a) * r, y, -Math.sin(a) * r));
      if (a <= stop) hold = i;
    }
    const at: number[] = [0];
    for (let i = 1; i <= n; i++) at.push(at[i - 1] + points[i].distanceTo(points[i - 1]));
    // Straight run-up, so that her tail has somewhere to be at the start.
    const total = at[n], lead = LENGTH + 4;
    this.#step = (total + lead) / (SAMPLES - 1);
    const back = points[0].clone().sub(points[1]).normalize();
    this.#path = Array.from({ length: SAMPLES }, (_, i) => {
      const u = i * this.#step - lead;
      if (u <= 0) return points[0].clone().addScaledVector(back, -u);
      let j = 1; while (j < n && at[j] < u) j++;
      return points[j - 1].clone().lerp(points[j], (u - at[j - 1]) / (at[j] - at[j - 1]));
    });
    this.#hold = at[hold] + lead;
    const data = new Float32Array(SAMPLES * 4);
    this.#path.forEach((p, i) => data.set([p.x, p.y, p.z, 1], i * 4));
    this.#uniforms.uPath.value?.dispose();
    const texture = new THREE.DataTexture(data, SAMPLES, 1, THREE.RGBAFormat, THREE.FloatType);
    texture.needsUpdate = true;
    this.#uniforms.uPath.value = texture;
    this.#uniforms.uStep.value = this.#step;
    return { start: lead, hold: this.#hold, end: total + lead };
  }

  get head() { return this.#uniforms.uHead.value; }
  set head(value: number) { this.#uniforms.uHead.value = value; }

  #at(u: number) {
    const f = clamp(u / this.#step, 0, SAMPLES - 2), i = Math.floor(f);
    return this.#path[i].clone().lerp(this.#path[i + 1], f - i);
  }

  update(dt: number, time: number, look: THREE.Vector3) {
    const u = this.#uniforms;
    u.uSwim.value += dt * 1.15;
    u.uShine.value = this.shine;
    u.uPupil.value = this.pupil;
    // The same sums as in the vertex shader, for the one place where the eye sits.
    const at = u.uHead.value - EYE.x, p = this.#at(at), t = this.#at(at + 1.2).sub(this.#at(at - 1.2)).normalize();
    const s = new THREE.Vector3().crossVectors(t, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(s, t);
    const roll = -0.1 + 0.05 * Math.sin(u.uSwim.value * 0.5 - EYE.x * 0.05);
    const s2 = s.clone().multiplyScalar(Math.cos(roll)).addScaledVector(up, Math.sin(roll));
    up.multiplyScalar(Math.cos(roll)).addScaledVector(s, -Math.sin(roll));
    const depth = girth(EYE.x) - 0.40, out = s2.clone().multiplyScalar(Math.sin(EYE.phi)).addScaledVector(up, Math.cos(EYE.phi)).normalize();
    this.eye.copy(p).addScaledVector(out, depth);
    this.#socket.position.copy(this.eye);
    this.#ball.position.copy(this.eye);
    const lidUp = new THREE.Vector3().crossVectors(out, t).normalize();
    const basis = new THREE.Matrix4().makeBasis(t, up.dot(lidUp) > 0 ? lidUp : lidUp.negate(), new THREE.Vector3().crossVectors(t, lidUp));
    if (basis.determinant() < 0) basis.makeBasis(t.clone().negate(), lidUp, out);
    this.#socket.quaternion.setFromRotationMatrix(basis);
    const facing = Math.sign(new THREE.Vector3(0, 0, 1).applyQuaternion(this.#socket.quaternion).dot(out)) || 1;
    this.#upper.rotation.x = -facing * (0.04 + this.lids * 0.92);
    this.#lower.rotation.x = facing * (0.04 + this.lids * 0.62);
    // She looks at you, within what an eye can do, in small unhurried steps.
    const dir = look.clone().sub(this.eye).normalize(), limit = 0.52, angle = out.angleTo(dir);
    if (angle > limit) dir.copy(out).lerp(dir, limit / angle).normalize();
    const drift = 0.03;
    dir.x += Math.sin(time * 0.9) * drift; dir.y += Math.sin(time * 1.3 + 2) * drift * 0.7;
    const m = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), up);
    this.#gaze.slerp(new THREE.Quaternion().setFromRotationMatrix(m), 1 - Math.exp(-dt * 5));
    this.#ball.quaternion.copy(this.#gaze);
    u.uEyeInverse.value.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(this.#gaze).transpose());
    U.visitor.value.set(this.eye.x, this.eye.y, this.eye.z, U.visitor.value.w);
  }

  setPulse(phase: number) { this.#uniforms.uPulse.value = phase; }
  dilate(target: number, dt: number) { this.pupil = approach(this.pupil, target, 2.4, dt); }
}
