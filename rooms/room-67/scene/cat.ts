import * as THREE from "three";
import { NOISE, ease } from "./noise";

/*
 * The neighbour. One unit is one head width; SCALE turns that into metres for people who live in a snow globe.
 * Fur is drawn as shells: the same skin repeated outwards, each layer keeping only the tips of the hairs.
 */
const SCALE = 84;
export const REST = new THREE.Vector3(14, -47 + SCALE * 0.985, -196);
const SHELLS = 22;

const uniforms = {
  uHead: { value: new THREE.Matrix4() },
  uBreath: { value: 0 },
  uTime: { value: 0 },
  uTwitch: { value: 0 },
  uFront: { value: new THREE.Color() },
  uRimL: { value: new THREE.Color() },
  uRimR: { value: new THREE.Color() },
  uFlash: { value: new THREE.Color() },
  uAmb: { value: new THREE.Color() },
};

const vertex = /* glsl */ `
attribute vec3 comb; attribute vec4 tint; attribute vec2 fur; attribute float shell;
uniform mat4 uHead; uniform float uBreath, uTime, uTwitch;
varying vec3 vRoot, vN, vCol, vV; varying float vH, vAo, vLen;
void main(){
  float h = shell; vec3 p = position, n = normal; float w = fur.y;
  vRoot = position; vLen = fur.x; vCol = tint.rgb * tint.rgb; vAo = tint.a; vH = h;
  float len = fur.x * FURLEN;
  vec3 bend = comb * (h * h * .8 + h * .9) + vec3(0., -.25, 0.) * h * h;
  p += n * h * len * .62 + bend * len;
  #ifdef BODY
    float flank = smoothstep(-.8, .2, p.y) * smoothstep(-.6, -2.2, p.z);
    p += n * uBreath * .05 * flank;
    float tail = smoothstep(.9, .2, p.x) * smoothstep(-.55, .75, p.z) * step(p.y, -.6); p.y += tail * uTwitch * .22; p.x += tail * uTwitch * .1;
    vec3 q = (uHead * vec4(p, 1.)).xyz; p = mix(p, q, w * w * (3. - 2. * w)); 
  #endif
  #ifdef HEAD
    float ear = smoothstep(.45, .8, p.y) * step(.2, p.x); p.x += ear * uTwitch * .12; p.z += ear * uTwitch * .08;
    p = (uHead * vec4(p, 1.)).xyz; n = mat3(uHead) * n;
  #endif
  vec4 wp = modelMatrix * vec4(p, 1.); vN = normalize(mat3(modelMatrix) * n); vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const fragment = /* glsl */ `
${NOISE}
uniform vec3 uFront, uRimL, uRimR, uFlash, uAmb;
varying vec3 vRoot, vN, vCol, vV; varying float vH, vAo, vLen;
void main(){
  // One hair per cell of a jittered 3D grid through the skin.
  vec3 g = vRoot * DENS; vec3 id = floor(g); float r = hash3(id), r2 = hash3(id + 17.3);
  vec3 c = fract(g) - .5 - (vec3(r, r2, fract(r * 7.7)) - .5) * .35;
  float d = length(c), tall = .35 + .65 * r2;
  if (vH > 0.01) { if (vLen < .03 || vH > tall || d > .56 * (1. - vH / tall * .8)) discard; }
  vec3 n = normalize(vN), v = normalize(vV);
  float clump = .78 + .44 * vnoise(vRoot.xy * DENS * .16 + vRoot.z * DENS * .11); if (vLen < .03) { r = .5; clump = 1.; }
  vec3 alb = vCol * (.72 + .56 * r) * clump;
  alb = mix(alb, alb * 1.5 + .02, vH * .45);
  float depth = mix(.3, 1., vH) ; if (vLen < .03) depth = 1.;
  float ndv = clamp(dot(n, v), 0., 1.), rim = pow(1. - ndv, 2.2);
  vec3 L1 = normalize(vec3(-.72, .28, -.62)), L2 = normalize(vec3(.75, .4, -.55));
  float w1 = clamp(dot(n, L1) * .6 + .4, 0., 1.), w2 = clamp(dot(n, L2) * .6 + .4, 0., 1.), wf = clamp(dot(n, normalize(vec3(-.1, .12, 1.))) * .75 + .25, 0., 1.);
  float top = clamp(dot(n, normalize(vec3(0., .75, -.65))) * .6 + .4, 0., 1.);
  vec3 lit = uAmb * (.6 + .4 * n.y) + uFront * wf + uRimL * (w1 * w1 * .5 + rim * w1 * 2.4) + uRimR * (w2 * w2 * .5 + rim * w2 * 2.4) + uFlash * (top * .5 + rim * 1.4 + wf * .22);
  vec3 col = alb * lit * depth * mix(.25, 1., vAo) * 1.05;
  if (vLen < .03) { vec3 hv = normalize(v + vec3(0., .5, .5)); col += (uFront + uFlash * .3) * pow(clamp(dot(n, hv), 0., 1.), 30.) * .1; }
  gl_FragColor = vec4(col, 1.);
}`;

function furMaterial(kind: string, density: number, length: number) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `#define ${kind}\n#define FURLEN ${length.toFixed(3)}\n${vertex}`,
    fragmentShader: `#define DENS ${density.toFixed(1)}\n${fragment}`,
  });
}

const eyeVertex = /* glsl */ `varying vec3 vP, vWN, vV; void main(){ vP = normalize(position); vec4 w = modelMatrix * vec4(position, 1.); vWN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`;
const eyeFragment = /* glsl */ `
${NOISE}
uniform mat3 uGaze; uniform float uOpen, uPupil, uSide, uGlow; uniform vec3 uFront, uFlash, uAmb, uRimL; uniform sampler2D uPano; uniform mat3 uTilt;
varying vec3 vP, vWN, vV;
void main(){
  vec3 p = normalize(vP), n = normalize(vWN), v = normalize(vV);
  // Eyelids: two arcs that meet when uOpen reaches zero.
  float x = p.x * uSide, y = p.y; float arc = sqrt(max(0., 1. - x * x * 1.05));
  float up = mix(-.16, .97, uOpen) * arc - .06 * x, lo = mix(-.16, -.95, uOpen) * arc - .06 * x;
  float lid = max(smoothstep(up - .012, up + .012, y), smoothstep(lo + .012, lo - .012, y));
  vec3 q = uGaze * p; float r = length(q.xy);
  float ang = atan(q.y, q.x), fib = vnoise(vec2(ang * 22., r * 5.)) * .6 + vnoise(vec2(ang * 60., r * 9.)) * .4;
  vec3 iris = mix(vec3(.24, .36, .07), vec3(.62, .30, .03), smoothstep(.66, .2, r + fib * .22)); iris *= .28 + fib * 1.35; iris *= 1. - smoothstep(.55, .80, r) * .92;
  float slit = mix(.07, .5, uPupil), px = q.x / slit, py = q.y / mix(.66, .56, uPupil); float pup = smoothstep(1.12, .92, sqrt(px * px + py * py) + max(0., abs(py) - .6) * (1. - uPupil) * .6);
  iris += vec3(.42, .30, .05) * smoothstep(1.6, 1., sqrt(px * px + py * py)) * .3;
  vec3 col = mix(iris, vec3(.004), pup); col = mix(col, vec3(.02, .015, .012), smoothstep(.76, .84, r));
  float sh = mix(1., .35, smoothstep(up - .32, up, y));
  col *= (uFront * 1.6 + uAmb * 1.5 + uFlash * .5 + vec3(uGlow)) * sh;
  // The living room, and one small bright snow globe, mirrored in the cornea.
  vec3 rd = uTilt * reflect(-v, n); vec2 uv = vec2(.5 + atan(rd.x, -rd.z) / 6.2832, .5 - asin(clamp(rd.y, -1., 1.)) / 3.1416); vec3 rf = texture2D(uPano, uv).rgb; rf *= rf * 6.;
  float fr = .05 + .7 * pow(1. - clamp(dot(n, v), 0., 1.), 4.);
  vec2 gl = (p.xy - vec2(-.2 * uSide + .06, .22)); float ball = smoothstep(.17, .155, length(gl)); float hut = step(abs(gl.x), .045) * step(abs(gl.y + .02), .05), snow = step(gl.y, -.05);
  vec3 globe = ball * (vec3(.10, .13, .2) + snow * vec3(.5, .5, .55) + hut * vec3(2.2, 1.2, .4)) * (length(uFront) * .9 + .05);
  col += rf * fr * sh * 1.4 + globe * .8; col += uFlash * .12 * smoothstep(.2, .0, length(p.xy - vec2(.25, .4)));
  float crease = smoothstep(.10, .0, abs(y - (y > (up + lo) * .5 ? up : lo)));
  vec3 lidc = vec3(.17, .16, .15) * (.55 + .9 * vnoise(p.xy * vec2(90., 22.) + p.y * 20.)) * (.7 + .3 * smoothstep(-.2, .6, p.y)); lidc = mix(lidc, vec3(.012), crease * .92); lidc *= uFront * clamp(n.z * .8 + .2, 0., 1.) + uAmb + uRimL * .15 + uFlash * .15;
  gl_FragColor = vec4(mix(col, lidc, lid), 1.);
}`;

interface CatInfo {
  parts: { name: string; vertices: number; indices: number; offset: number }[];
  eye: number[];
  eyeRadius: number;
}

function readPart(buffer: ArrayBuffer, part: CatInfo["parts"][number], shells: number) {
  const n = part.vertices;
  let at = part.offset;
  const take = <T>(make: (b: ArrayBuffer, o: number) => T, bytes: number) => {
    const v = make(buffer, at);
    at += bytes;
    return v;
  };
  const position = take((b, o) => new Float32Array(b, o, n * 3), n * 12);
  const normal = take((b, o) => new Int8Array(b, o, n * 4), n * 4);
  const comb = take((b, o) => new Int8Array(b, o, n * 4), n * 4);
  const tint = take((b, o) => new Uint8Array(b, o, n * 4), n * 4);
  const fur = take((b, o) => new Uint8Array(b, o, n * 4), n * 4);
  const index = take((b, o) => new Uint32Array(b, o, part.indices), part.indices * 4);
  // Blender is Z-up; the browser is Y-up.
  const p = new Float32Array(n * 3);
  const nn = new Int8Array(n * 4);
  const cc = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) {
    p[i * 3] = position[i * 3];
    p[i * 3 + 1] = position[i * 3 + 2];
    p[i * 3 + 2] = -position[i * 3 + 1];
    for (const [to, from] of [[nn, normal], [cc, comb]] as const) {
      to[i * 4] = from[i * 4];
      to[i * 4 + 1] = from[i * 4 + 2];
      to[i * 4 + 2] = -from[i * 4 + 1];
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nn, 4, true));
  g.setAttribute("comb", new THREE.BufferAttribute(cc, 4, true));
  g.setAttribute("tint", new THREE.BufferAttribute(tint, 4, true));
  g.setAttribute("fur", new THREE.BufferAttribute(fur, 4, true));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  // Outermost shell first: near hairs hide the layers below and save work.
  g.setAttribute("shell", new THREE.InstancedBufferAttribute(Float32Array.from({ length: shells }, (_, i) => 1 - i / (shells - 1)), 1));
  g.instanceCount = shells;
  return g;
}

export class Cat {
  group = new THREE.Group();
  paw = new THREE.Group();
  /** Where the head is, relative to sleeping. */
  offset = new THREE.Vector3();
  pitch = 0;
  yaw = 0;
  roll = 0;
  open = 0;
  pupil = 0.4;
  glow = 0;
  twitch = 0;
  private eyes: { mesh: THREE.Mesh; gaze: THREE.Matrix3; centre: THREE.Vector3; uniforms: Record<string, THREE.IUniform> }[] = [];
  private whiskers = new THREE.Group();
  private whiskerMaterial: THREE.MeshBasicMaterial;
  private look = new THREE.Vector3(0, 2, 0);
  private geometries: THREE.InstancedBufferGeometry[] = [];

  constructor(info: CatInfo, buffer: ArrayBuffer, pano: THREE.Texture, tilt: THREE.Matrix3) {
    const settings: Record<string, [string, number, number]> = { head: ["HEAD", 150, 0.115], body: ["BODY", 92, 0.21], paw: ["PAW", 150, 0.08] };
    for (const part of info.parts) {
      const geometry = readPart(buffer, part, SHELLS);
      this.geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, furMaterial(...settings[part.name]));
      mesh.frustumCulled = false;
      if (part.name === "paw") this.paw.add(mesh);
      else this.group.add(mesh);
    }
    for (const side of [-1, 1]) {
      const own = { uGaze: { value: new THREE.Matrix3() }, uOpen: { value: 0 }, uPupil: { value: 0.3 }, uSide: { value: side }, uGlow: { value: 0 }, uPano: { value: pano }, uTilt: { value: tilt } };
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(info.eyeRadius, 48, 32),
        new THREE.ShaderMaterial({ uniforms: { ...uniforms, ...own }, vertexShader: eyeVertex, fragmentShader: eyeFragment }),
      );
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.eyes.push({ mesh, gaze: own.uGaze.value, centre: new THREE.Vector3(info.eye[0] * side, info.eye[2], -info.eye[1]), uniforms: own });
    }
    // Whiskers: tapered, slightly drooping, moving with the head.
    const whisker = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const side of [-1, 1])
      for (let i = 0; i < 7; i++) {
        const row = i % 3, x = 0.13 + (i % 4) * 0.022, y = -0.13 - row * 0.034, lift = 0.16 - row * 0.15 + (i % 2) * 0.05;
        const curve = new THREE.CubicBezierCurve3(
          new THREE.Vector3(side * x, y, 0.565 - x * 0.35),
          new THREE.Vector3(side * (x + 0.22), y + lift * 0.5, 0.6),
          new THREE.Vector3(side * (x + 0.5), y + lift, 0.5),
          new THREE.Vector3(side * (x + 0.72 + (i % 3) * 0.08), y + lift * 0.9 - 0.12, 0.3),
        );
        const g = new THREE.TubeGeometry(curve, 24, 0.0042, 5);
        const p = g.getAttribute("position"), c = new THREE.Vector3();
        for (let k = 0; k <= 24; k++) {
          curve.getPointAt(k / 24, c);
          for (let j = 0; j <= 5; j++) {
            const n = k * 6 + j, s = 1 - (k / 24) * 0.85;
            p.setXYZ(n, c.x + (p.getX(n) - c.x) * s, c.y + (p.getY(n) - c.y) * s, c.z + (p.getZ(n) - c.z) * s);
          }
        }
        const mesh = new THREE.Mesh(g, whisker);
        mesh.frustumCulled = false;
        this.whiskers.add(mesh);
      }
    this.whiskers.matrixAutoUpdate = false;
    this.group.add(this.whiskers);
    this.whiskerMaterial = whisker;
    this.group.position.copy(REST);
    this.group.scale.setScalar(SCALE);
    this.paw.scale.setScalar(SCALE);
    this.paw.visible = false;
  }

  /** Fewer fur layers for slower machines. */
  setShells(count: number) {
    for (const g of this.geometries) {
      const a = g.getAttribute("shell") as THREE.InstancedBufferAttribute;
      for (let i = 0; i < SHELLS; i++) a.array[i] = 1 - i / (count - 1);
      a.needsUpdate = true;
      g.instanceCount = count;
    }
  }

  update(time: number, dt: number, target: THREE.Vector3, awake: number, front: number, flash: THREE.Color, flicker: number) {
    const u = uniforms;
    u.uTime.value = time;
    u.uBreath.value = Math.sin(time * 1.15) * (1 - awake * 0.5);
    u.uTwitch.value = this.twitch;
    u.uFront.value.setRGB(1.0, 0.8, 0.62).multiplyScalar(0.13 + front * 0.72);
    u.uAmb.value.setRGB(0.055, 0.06, 0.095);
    u.uRimL.value.setRGB(1.25, 0.48, 0.17).multiplyScalar(0.62 + 0.2 * flicker);
    u.uRimR.value.setRGB(0.75, 0.55, 0.4).multiplyScalar(0.5);
    u.uFlash.value.copy(flash).multiplyScalar(1.6);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(this.offset.x, this.offset.y - 0.2 + Math.sin(time * 1.15) * 0.008, this.offset.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, this.roll, "YXZ")),
      new THREE.Vector3(1, 1, 1),
    );
    u.uHead.value.copy(m);
    this.look.set(ease(this.look.x, target.x, 5, dt), ease(this.look.y, target.y, 5, dt), ease(this.look.z, target.z, 5, dt));
    this.whiskers.matrix.copy(m);
    this.whiskerMaterial.color.setRGB(0.5, 0.45, 0.4).multiplyScalar(0.22 + front * 0.9).add(new THREE.Color().copy(flash).multiplyScalar(0.3));
    this.group.updateMatrixWorld(true);
    for (const eye of this.eyes) {
      const local = new THREE.Matrix4().makeTranslation(eye.centre).premultiply(m);
      eye.mesh.matrix.copy(local);
      // Direction to the target in head space, kept within what an eye can do.
      const inv = new THREE.Matrix4().multiplyMatrices(this.group.matrixWorld, local).invert();
      const d = this.look.clone().applyMatrix4(inv).normalize();
      d.z = Math.max(d.z, 0.72);
      d.normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(d, new THREE.Vector3(0, 0, 1));
      eye.gaze.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
      eye.uniforms.uOpen.value = this.open;
      eye.uniforms.uPupil.value = this.pupil;
      eye.uniforms.uGlow.value = this.glow;
    }
  }
}
