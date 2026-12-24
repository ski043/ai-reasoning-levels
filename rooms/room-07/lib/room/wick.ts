import * as THREE from "three";
import { BEAMS, NOISE, REFLECT, WATER } from "./glsl.ts";
import { LIGHTING, type Interior } from "./interior.ts";
import { ease, lerp, shared, smooth, uniforms } from "./shared.ts";

const SHELLS = 15;
/** Seen from the other side of the room, this many do. */
const FEW = 7;
/** Tip of her nose. Fur is short there and grows longer away from it. */
const NOSE = new THREE.Vector3(-3.038, 0.7125, 0.262);

/** The cat. Her coat is made of thin shells, each with fewer hairs than the one below. */
export class Cat {
  readonly mesh: THREE.Mesh;
  private readonly breath = { value: 0 };
  private readonly purr = { value: 0 };
  private readonly shells = { value: SHELLS };
  private content = 0;

  constructor(interior: Interior) {
    const { geometry, atlas } = interior.part("cat");
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(geometry.index);
    for (const [k, a] of Object.entries(geometry.attributes)) g.setAttribute(k, a);
    g.instanceCount = SHELLS;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      name: "fur",
      alphaToCoverage: true,
      vertexShader: /* glsl */ `
        attribute vec2 light;
        attribute vec4 tint;
        attribute vec4 flow;
        uniform float uBreath;
        uniform float uPurr;
        uniform float uTime;
        uniform float uShells;
        varying vec3 vPos;
        varying vec3 vRoot;
        varying vec3 vNor;
        varying vec3 vFlow;
        varying vec2 vLight;
        varying vec4 vTint;
        varying float vHigh;
        void main() {
          float h = float(gl_InstanceID) / (uShells - 1.0);
          vec3 n = normalize(normal), f = flow.xyz;
          vec3 p = position;
          float away = distance(position, vec3(${NOSE.x}, ${NOSE.y}, ${NOSE.z}));
          float length_ = mix(0.0035, 0.0185, smoothstep(0.012, 0.085, away));
          p += n * tint.a * (0.5 + 0.5 * sin(uBreath)) * 0.0062;
          p += n * sin(uTime * 158.0 + position.x * 90.0) * 0.00035 * uPurr;
          // Hairs leave the skin upright and lie down along the coat.
          p += (n * h * (1.0 - 0.42 * h) + f * h * h * 1.05) * length_;
          vPos = p;
          vRoot = position;
          vNor = n;
          vFlow = normalize(f + n * (0.9 - 0.7 * h) + 1e-4);
          vLight = light;
          vTint = tint;
          vHigh = h;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vPos;
        varying vec3 vRoot;
        varying vec3 vNor;
        varying vec3 vFlow;
        varying vec2 vLight;
        varying vec4 vTint;
        varying float vHigh;
        ${NOISE}
        ${BEAMS}
        ${WATER}
        ${REFLECT}
        #define FINE
        ${LIGHTING}
        void main() {
          vec3 n = normalize(vNor), v = normalize(cameraPosition - vPos), t = normalize(vFlow);
          vec3 q = vRoot * 1250.0;
          vec3 cell = floor(q), f = fract(q) - 0.5;
          float who = hash13(cell);
          // Hairs gather in small tufts.
          float tuft = noise3(vRoot * 210.0) * 0.6 + noise3(vRoot * 90.0) * 0.4;
          float tall = clamp((0.30 + 0.70 * who) * (0.55 + 0.85 * tuft), 0.0, 1.0);
          f -= n * dot(f, n);
          float thick = 0.62 * (1.0 - vHigh / max(tall, 0.02));
          float cover = vHigh < 0.01 ? 1.0 : clamp((thick - length(f)) / max(fwidth(length(f)) * 0.7, 0.05) + 0.5, 0.0, 1.0);
          if (cover < 0.05) discard;
          vec3 base = vTint.rgb * (0.70 + 0.55 * hash13(cell + 9.0)) * (0.8 + 0.4 * tuft);
          base = mix(base, base * vec3(1.18, 1.05, 0.86) + 0.012, vHigh * vHigh);
          Lit lit = lightUp(vPos, v, n, normalize(mix(n, t, 0.25)), vLight, vec3(0.0), 0.8);
          // Little light reaches the roots.
          vec3 colour = base * lit.diffuse * mix(0.20, 1.22, pow(vHigh, 0.75));
          float tv = dot(t, v), sheen = pow(max(1.0 - tv * tv, 0.0), 7.0);
          colour += base * lit.diffuse * sheen * 0.38 * vHigh;
          // Against the light the tips shine.
          colour += base * lit.diffuse * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.5) * vHigh * 1.1;
          gl_FragColor = vec4(finish(colour, vPos), cover);
        }
      `,
      uniforms: uniforms({ ...interior.lightUniforms(atlas), uBreath: this.breath, uPurr: this.purr, uShells: this.shells }),
    }));
    this.mesh.name = "cat";
  }

  pet() {
    this.content = 9;
  }

  get purring() {
    return this.content > 0;
  }

  update(dt: number, camera: THREE.PerspectiveCamera) {
    const far = camera.position.distanceTo(NOSE) * (camera.fov / 62);
    this.shells.value = Math.round(lerp(SHELLS, FEW, smooth(1.5, 3.6, far)));
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.shells.value;
    this.content = Math.max(0, this.content - dt);
    this.purr.value = ease(this.purr.value, this.content > 0 ? 1 : 0, 2.5, dt);
    this.breath.value += dt * (1.55 + 0.75 * this.purr.value);
  }
}

/** Small flames, and the inhabitant of the diver's helmet. All are cards that turn to the guest. */
export class Sparks {
  readonly group = new THREE.Group();
  readonly bedside = { value: 1 };
  readonly candle = { value: 0 };
  readonly steam = { value: 0 };
  /** Foot of the candle's flame. It sinks as the hold runs out. */
  readonly candleAt: THREE.Vector3;
  private readonly watch = { value: 0 };
  private readonly gaze = { value: new THREE.Vector2() };
  private shy = 0;
  private wide = 0;

  constructor(anchors: Record<string, [number, number, number]>) {
    const at = (k: string) => new THREE.Vector3(...anchors[k]);
    this.candleAt = at("candle");
    this.group.add(this.flame(at("bedside_flame"), 0.024, 0.05, this.bedside), this.flame(this.candleAt, 0.015, 0.042, this.candle), this.vapour(at("kettle")), this.eyes(at("helmet"), at("helmet_inside")));
  }

  private flame(at: THREE.Vector3, w: number, h: number, power: { value: number }): THREE.Mesh {
    const g = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      name: "flame",
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform vec3 uFoot;
        uniform vec2 uSize;
        varying vec2 vP;
        void main() {
          vec3 d = cameraPosition - uFoot;
          vec3 side = normalize(vec3(d.z, 0.0, -d.x));
          vP = vec2(position.x, position.y);
          vec3 p = uFoot + side * position.x * uSize.x * 2.4 + vec3(0.0, (position.y * 1.7 - 0.28) * uSize.y, 0.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        uniform float uPower;
        uniform float uTime;
        ${NOISE}
        void main() {
          float y = vP.y * 1.7 - 0.28, t = uTime;
          float sway = (noise2(vec2(t * 1.3, y * 1.6 - t * 1.4)) - 0.5) * 0.55 * smoothstep(0.1, 1.1, y);
          float tall = 0.88 + 0.12 * noise2(vec2(t * 3.1, 4.0));
          float x = vP.x * 2.4 + sway, u = y / tall;
          float girth = u > 0.0 && u < 1.0 ? 0.92 * pow(u, 0.42) * pow(1.0 - u, 0.85) * 1.55 : 0.0;
          float in_ = girth > 0.0 ? 1.0 - abs(x) / girth : -1.0;
          float body = smoothstep(0.0, 0.55, in_);
          vec3 c = mix(vec3(1.0, 0.42, 0.07), vec3(1.0, 0.80, 0.42), body) * body * (1.4 + 9.0 * body * smoothstep(0.12, 0.45, u));
          // Blue at the foot, and a dark heart above the wick.
          c = mix(c, vec3(0.05, 0.12, 0.9) * 0.9 * body, smoothstep(0.24, 0.0, u));
          c *= 1.0 - 0.75 * exp(-(x * x * 14.0 + (u - 0.16) * (u - 0.16) * 60.0));
          float halo = exp(-(x * x * 0.55 + (y - 0.45) * (y - 0.45) * 3.4)) * smoothstep(2.4, 1.2, abs(vP.x * 2.4)) * smoothstep(-0.28, 0.0, y) * smoothstep(1.42, 1.1, y);
          c += vec3(1.0, 0.45, 0.13) * halo * 0.16;
          gl_FragColor = vec4(c * uPower, 1.0);
        }
      `,
      uniforms: { uFoot: { value: at }, uSize: { value: new THREE.Vector2(w, h) }, uPower: power, uTime: shared.uTime },
    }));
    m.frustumCulled = false;
    return m;
  }

  /** What comes out of the kettle: a thin wisp always, and a cloud when somebody asks for tea. */
  private vapour(at: THREE.Vector3): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      name: "steam",
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        uniform vec3 uFoot;
        varying vec2 vP;
        void main() {
          vec3 d = cameraPosition - uFoot;
          vec3 side = normalize(vec3(d.z, 0.0, -d.x));
          vP = position.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(uFoot + side * position.x * 0.17 + vec3(0.0, position.y * 0.62, 0.0), 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        uniform float uPower;
        uniform float uTime;
        uniform float uLamp;
        uniform vec3 uLampTint;
        uniform vec3 uFire;
        ${NOISE}
        void main() {
          float y = vP.y, t = uTime;
          float x = vP.x + (noise2(vec2(y * 2.2 - t * 0.55, 3.0)) - 0.5) * 1.1 * y;
          float wide = mix(0.06, 0.62, pow(y, 0.8)) * (0.55 + 0.45 * uPower);
          float body = smoothstep(1.0, 0.1, abs(x) / wide);
          float curl = fbm2(vec2(x * 3.2 + 9.0, y * 3.4 - t * 0.95) + fbm2(vec2(x * 2.0, y * 2.6 - t * 0.6)) * 0.9);
          float a = body * smoothstep(0.30, 0.78, curl) * smoothstep(0.0, 0.05, y) * smoothstep(0.35 + 0.65 * uPower, 0.05, y) * (0.10 + 0.55 * uPower);
          gl_FragColor = vec4((uLampTint * uLamp * 0.30 + uFire * 0.02 + vec3(0.012, 0.016, 0.018)) * a, a * 0.55);
        }
      `,
      uniforms: { uFoot: { value: at }, uPower: this.steam, uTime: shared.uTime, uLamp: shared.uLamp, uLampTint: shared.uLampTint, uFire: shared.uFire },
    }));
    m.frustumCulled = false;
    return m;
  }

  private eyes(front: THREE.Vector3, inside: THREE.Vector3): THREE.Mesh {
    const out = front.clone().sub(inside).setY(0).normalize();
    if (out.lengthSq() < 0.5) out.set(0.6, 0, -0.8).normalize();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), new THREE.ShaderMaterial({
      name: "eyes",
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform vec3 uAt;
        uniform vec3 uOut;
        varying vec2 vP;
        void main() {
          vP = position.xy;
          vec3 side = normalize(vec3(uOut.z, 0.0, -uOut.x));
          gl_Position = projectionMatrix * viewMatrix * vec4(uAt + side * position.x * 0.047 + vec3(0.0, position.y * 0.05 - 0.004, 0.0), 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        uniform float uWatch;
        uniform vec2 uGaze;
        uniform float uTime;
        ${NOISE}
        void main() {
          // An octopus moved in. It would rather not be looked at.
          vec2 p = vec2(abs(vP.x) - 0.46, vP.y * 1.0);
          float lid = uWatch * (1.0 - step(0.965, fract(uTime * 0.17)) * 0.95);
          float r = length(p / vec2(0.33, 0.30));
          float open = smoothstep(0.0, 0.05, 0.30 * lid * sqrt(max(1.0 - p.x * p.x / 0.11, 0.0)) - abs(p.y));
          vec2 q = vec2(vP.x - sign(vP.x) * 0.46, vP.y) - uGaze * 0.09;
          float slot = smoothstep(0.03, 0.055, max(abs(q.y) - 0.0, abs(q.x) * 0.24)) ;
          vec3 iris = mix(vec3(0.95, 0.58, 0.10), vec3(0.45, 0.13, 0.03), smoothstep(0.2, 1.0, r)) * (0.6 + 0.6 * noise2(vec2(atan(q.y, q.x) * 8.0, 2.0)));
          vec3 c = iris * slot + vec3(1.1) * smoothstep(0.075, 0.03, length(q - vec2(-0.08, 0.10)));
          float a = open * smoothstep(1.0, 0.9, r);
          gl_FragColor = vec4(c * 0.55, a);
        }
      `,
      uniforms: { uAt: { value: inside.clone().addScaledVector(out, 0.1295) }, uOut: { value: out }, uWatch: this.watch, uGaze: this.gaze, uTime: shared.uTime },
    }));
    m.frustumCulled = false;
    m.renderOrder = 2;
    return m;
  }

  /** Somebody bends down and looks into the helmet. */
  startle() {
    this.wide = 6;
  }

  update(dt: number, camera: THREE.Vector3, helmet: THREE.Vector3) {
    const d = camera.distanceTo(helmet);
    this.wide = Math.max(0, this.wide - dt);
    // It peeps out when nobody is near, and hides from whoever comes close, unless it is spoken to.
    this.shy = ease(this.shy, this.wide > 0 ? 1 : d < 1.6 ? 0 : 0.72, this.wide > 0 ? 9 : 3, dt);
    this.watch.value = this.shy;
    const to = camera.clone().sub(helmet).normalize();
    this.gaze.value.set(ease(this.gaze.value.x, to.x, 4, dt), ease(this.gaze.value.y, to.y, 4, dt));
  }
}
