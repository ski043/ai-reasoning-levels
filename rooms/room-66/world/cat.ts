import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { at, damp, lerp, NOISE } from "./util";

const SHELLS = 18;
const SIZE = 26; // half a head, in metres
const EYES = [-1, 1].map((s) => new THREE.Vector3(s * 0.385, 0.1, 0.8));

/** The mountain. */
export class Cat {
  readonly object = new THREE.Group();
  readonly paw = new THREE.Group();
  readonly u = {
    uTime: { value: 0 },
    uMoon: { value: new THREE.Color(0.30, 0.40, 0.66) },
    uWarm: { value: new THREE.Color(0, 0, 0) },
    uFlash: { value: new THREE.Color(0, 0, 0) },
    uHaze: { value: 1 },
    uOpen: { value: 0 },
    uPupil: { value: 0.25 },
    uLook: { value: new THREE.Vector2(0, 0) },
    uGlow: { value: 0 },
  };
  private head = new THREE.Group();
  private body = new THREE.Group();
  private whiskers = new THREE.Group();
  /** 0 asleep, 1 face against the glass. The timeline moves these. */
  pose = { rise: 0, tilt: 0, nod: 0, ears: 0, paw: 0, push: 0 };
  private now = { ...this.pose };

  constructor(cat: GLTF, paw: GLTF) {
    const find = (g: GLTF, n: string) => {
      let r: THREE.Mesh | undefined;
      g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.name.startsWith(n)) r = o as THREE.Mesh; });
      return r!;
    };
    this.head.add(this.fur(find(cat, "cat_head"), 0.105, 58));
    this.body.add(this.fur(find(cat, "cat_body"), 0.15, 40, 10));

    for (const e of EYES) this.head.add(this.eye(e));
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), this.plain(new THREE.Color(0.42, 0.13, 0.12)));
    nose.scale.set(0.115, 0.075, 0.07); nose.position.set(0, -0.205, 1.02);
    this.head.add(nose);
    const wm = this.plain(new THREE.Color(0.85, 0.87, 0.92));
    for (const s of [-1, 1])
      for (let i = 0; i < 5; i++) {
        const y = -0.30 - (i % 3) * 0.055, a = 0.28 - i * 0.14;
        const c = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(s * 0.26, y, 0.98), new THREE.Vector3(s * 0.9, y + a * 0.5 + 0.08, 1.15),
          new THREE.Vector3(s * (1.55 - (i % 2) * 0.15), y + a - 0.12, 0.85));
        const g = new THREE.TubeGeometry(c, 16, 0.0065, 5), p = g.getAttribute("position");
        for (let k = 0; k < p.count; k++) { // taper
          const j = Math.floor(k / 6) / 16, q = c.getPoint(j), f = 1 - j * 0.85;
          p.setXYZ(k, lerp(q.x, p.getX(k), f), lerp(q.y, p.getY(k), f), lerp(q.z, p.getZ(k), f));
        }
        this.whiskers.add(new THREE.Mesh(g, wm));
      }
    this.head.add(this.whiskers);

    this.paw.add(this.fur(find(paw, "paw_fur"), 0.06, 62));
    const pads = find(paw, "paw_pads");
    pads.material = this.plain(new THREE.Color(0.50, 0.17, 0.15));
    pads.frustumCulled = false;
    this.paw.add(pads);
    this.paw.scale.setScalar(20);
    this.paw.visible = false;

    this.head.scale.setScalar(SIZE);
    this.body.scale.setScalar(SIZE);
    this.object.add(this.body, this.head, this.paw);
    this.update(0, 0);
  }

  private static LIGHT = /* glsl */ `
    uniform vec3 uMoon, uWarm, uFlash; uniform float uHaze;
    vec3 shade(vec3 c, vec3 n, vec3 w, vec3 v){
      vec3 up = normalize(vec3(-.45, .8, .1));
      float sky = pow(max(dot(n, up) * .5 + .5, 0.), 2.4);
      float rim = pow(1. - max(dot(n, -v), 0.), 2.5) * smoothstep(-.3, .6, n.y);
      float front = max(dot(n, normalize(vec3(-.12, -.30, 1.))) * .6 + .4, 0.);
      vec3 o = c * (uMoon * (sky * 1.15 + .06) + uWarm * front + uFlash * front) + uMoon * rim * .16;
      // haze hides the shoulders and lets the peaks stand clear
      float h = uHaze * smoothstep(34., -14., w.y);
      return mix(o, vec3(.030,.044,.085) + uWarm * .02, h * .86);
    }`;

  private plain(color: THREE.Color) {
    return new THREE.ShaderMaterial({
      uniforms: { ...this.u, uC: { value: color } },
      vertexShader: "varying vec3 vN, vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * (normal)); gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: Cat.LIGHT + "uniform vec3 uC; varying vec3 vN, vW; void main(){ vec3 v = normalize(vW - cameraPosition); vec3 n = normalize(vN); vec3 c = shade(uC, n, vW, v); c += pow(max(dot(reflect(v, n), normalize(vec3(-.3,.6,.7))), 0.), 30.) * (uWarm + uMoon * .4) * .35; gl_FragColor = vec4(c, 1.); }",
    });
  }

  private fur(mesh: THREE.Mesh, length: number, density: number, shells = SHELLS) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = mesh.geometry.index;
    for (const k of ["position", "normal", "color"]) g.setAttribute(k, mesh.geometry.getAttribute(k));
    g.instanceCount = shells;
    g.setAttribute("shell", new THREE.InstancedBufferAttribute(new Float32Array(shells).map((_, i) => i / (shells - 1)), 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.u, uLen: { value: length }, uDen: { value: density } },
      vertexShader: NOISE + /* glsl */ `
        attribute vec4 color; attribute float shell; uniform float uLen, uTime;
        varying vec3 vN, vW, vP; varying vec4 vC; varying float vS;
        void main(){
          vec3 d = normalize(position - vec3(0., -.25, 1.3));
          vec3 comb = normalize(d - normal * dot(d, normal) + vec3(0., -.35, 0.));
          float clump = noise(position * 9.) - .5;
          float l = uLen * max(color.a, 0.) * (1. + clump * .5);
          float s = shell;
          vec3 p = position + normal * l * s + comb * l * s * s * (.75 + clump) ;
          p += vec3(sin(uTime * 1.3 + position.x * 5. + position.y * 4.), 0., cos(uTime * 1.1 + position.y * 5.)) * l * .06 * s * s;
          vec4 w = modelMatrix * vec4(p, 1.);
          vW = w.xyz; vP = position; vC = color; vS = shell; vN = normalize(mat3(modelMatrix) * (normal + comb * s * .35));
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: NOISE + Cat.LIGHT + /* glsl */ `
        uniform float uDen; varying vec3 vN, vW, vP; varying vec4 vC; varying float vS;
        void main(){
          vec3 q = vP * uDen, c = floor(q), f = fract(q) - .5;
          float r = hash(c), r2 = hash(c + 17.);
          vec3 o = (vec3(r2, hash(c + 5.), hash(c + 11.)) - .5) * .45;
          vec3 g = f - o; vec3 an = abs(normalize(vN)); // distance to the hair, seen along the skin's normal
          float d = an.y > .6 ? length(g.xz) : an.x > .6 ? length(g.yz) : length(g.xy);
          float tall = .45 + .55 * r;
          if (vS > .01 && (d > .62 * (1. - vS / tall) || vS > tall)) discard;
          vec3 col = vC.rgb * (.34 + .80 * vS) * (.82 + .36 * r2);
          gl_FragColor = vec4(shade(col, normalize(vN), vW, normalize(vW - cameraPosition)), 1.);
        }`,
    });
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false;
    return o;
  }

  private eye(p: THREE.Vector3) {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.u, uSide: { value: Math.sign(p.x) } },
      vertexShader: "varying vec3 vL, vN, vW; void main(){ vL = position; vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: NOISE + Cat.LIGHT + /* glsl */ `
        uniform float uOpen, uPupil, uGlow, uSide, uTime; uniform vec2 uLook; varying vec3 vL, vN, vW;
        void main(){
          vec3 n = normalize(vL), v = normalize(vW - cameraPosition), wn = normalize(vN);
          vec2 q = n.xy; q.y += q.x * uSide * -.16;                  // almond, tilted outwards
          float bow = 1. - q.x * q.x * 1.15;
          float top = mix(-.16, .80, uOpen) * bow - .02, bot = mix(-.17, -.74, uOpen) * bow;
          float lid = max(smoothstep(-.02, .03, q.y - top), smoothstep(-.02, .03, bot - q.y));
          vec2 e = n.xy - uLook * .28; float r = length(e), a = atan(e.y, e.x);
          float slit = length(vec2(e.x / mix(.10, .92, uPupil), e.y / mix(.72, .92, uPupil))) / .72;
          float fib = fbm(vec3(a * 5., r * 3., 2.)) + .5 * noise(vec3(a * 22., r * 4., 7.));
          vec3 iris = mix(vec3(.95,.62,.08), vec3(.36,.72,.16), smoothstep(.25, .72, r + fib * .12)) * (.45 + fib * .95);
          iris *= smoothstep(.93, .74, r);
          float pup = smoothstep(.93, 1.02, slit);
          vec3 c = iris * (uWarm * .85 + uMoon * .4 + uFlash + uGlow * vec3(1.05, .95, .7)) * pup;
          c += (1. - pup) * vec3(.02,.10,.07) * uGlow;
          c *= .55 + .45 * smoothstep(top + .02, top - .35, q.y);     // shadow of the upper lid
          vec3 rf = reflect(v, wn);
          c += smoothstep(.965, .985, dot(rf, normalize(vec3(-.40,.55,.75)))) * vec3(1.6,1.5,1.3) * uOpen;
          c += smoothstep(.985, .995, dot(rf, normalize(vec3(.35,-.15,.9)))) * vec3(1.2,.75,.35) * uOpen;
          vec3 skin = shade(vec3(.060,.068,.092) * (.75 + .5 * noise(n * vec3(60., 22., 60.))), wn, vW, v);
          float line = smoothstep(.06, .0, abs(q.y - (q.y > (top + bot) * .5 ? top : bot)));
          skin *= 1. - .9 * line;
          gl_FragColor = vec4(mix(c, skin, lid), 1.);
        }`,
    });
    const o = new THREE.Mesh(new THREE.SphereGeometry(0.212, 40, 28), m);
    o.position.copy(p);
    o.rotation.set(-0.05, Math.sign(p.x) * 0.24, 0);
    return o;
  }

  update(dt: number, time: number) {
    const k = this.now, p = this.pose;
    this.u.uTime.value = time;
    k.rise = damp(k.rise, p.rise, 1.7, dt); k.tilt = damp(k.tilt, p.tilt, 3, dt); k.nod = damp(k.nod, p.nod, 4, dt);
    k.paw = damp(k.paw, p.paw, 7, dt); k.push = damp(k.push, p.push, 14, dt);
    if (dt === 0) Object.assign(k, p);
    const breath = Math.sin(time * 0.75), r = k.rise;
    this.u.uMoon.value.setRGB(0.30, 0.40, 0.66).multiplyScalar(lerp(0.62, 1, r));
    this.head.position.copy(at(lerp(23, 14, r), lerp(142, 106, r), lerp(11, 24, r) + breath * lerp(0.45, 0.25, r)));
    this.head.rotation.set(lerp(0.10, 0.14, r) + k.nod, lerp(0.06, -0.12, r), k.tilt);
    this.body.position.copy(at(lerp(23, 17, r), lerp(142, 122, r), lerp(11, 12, r)));
    this.body.scale.set(SIZE, SIZE * (1 + breath * 0.012), SIZE);
    this.whiskers.visible = r > 0.12;
    this.paw.visible = k.paw > 0.01;
    // up from below, then flat against the glass
    this.paw.position.copy(at(-7 + k.push * 1.5, 84 - k.push * 1.6, lerp(-46, 21, k.paw)));
    this.paw.rotation.set(-0.05 + (1 - k.push) * 0.22, 0.05, -0.10);
  }
}
