import * as THREE from "three";
import type { Assets } from "./assets";
import { type Materials, build, geometryOf } from "./materials";
import { shared } from "./shared";
import { clamp01, smooth } from "./time";

/**
 * The cat. The world has stopped, but nobody told the cat: it hangs in the air
 * in mid-leap, follows you with its eyes, blinks, and flicks its tail.
 */

/** The leap at the ribbon, then two more to the safety of the chaise. */
const HOPS = [
  { from: new THREE.Vector3(2.62, 0.175, -1.52), to: new THREE.Vector3(0.78, 0.175, -1.62), begins: -1.47, lasts: 0.95, rise: 1.06, yaw: Math.PI },
  { from: new THREE.Vector3(0.78, 0.175, -1.62), to: new THREE.Vector3(2.55, 0.175, -1.42), begins: -0.36, lasts: 0.48, rise: 0.34, yaw: -0.11 },
  { from: new THREE.Vector3(2.55, 0.175, -1.42), to: new THREE.Vector3(4.36, 0.62, -1.42), begins: 0.28, lasts: 0.52, rise: 0.42, yaw: 0 },
];
const SEAT = new THREE.Vector3(4.42, 0.445, -1.42);
const SITS = HOPS[2].begins + HOPS[2].lasts;

function eyes(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uLid: { value: 0 }, uPupil: { value: 0.3 } },
    vertexShader: /* glsl */ `
      varying vec3 vAt, vN, vWorld;
      void main() {
        vAt = position / .0125;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLid, uPupil, uLamp; uniform vec3 uLeft, uRight;
      varying vec3 vAt, vN, vWorld;
      void main() {
        float r = length(vAt.yz);
        float slit = smoothstep(uPupil, uPupil - .10, abs(vAt.z) / sqrt(max(1. - vAt.y * vAt.y * 1.05, .02)));
        vec3 iris = mix(vec3(.62, .74, .10), vec3(.95, .55, .06), smoothstep(.25, .8, r));
        vec3 v = normalize(cameraPosition - vWorld), n = normalize(vN);
        // Eyes catch the light even when nothing else does.
        vec3 c = iris * (.34 + .5 * uLamp + .2 * (uLeft + uRight)) * (1. - slit) * smoothstep(1.02, .86, r);
        vec3 q = reflect(-v, n);
        c += pow(max(dot(q, vec3(-.337, .492, -.803)), 0.), 60.) * uLeft * 3. + pow(max(dot(q, normalize(vec3(.1, .8, .5))), 0.), 90.) * 2.;
        float lid = 1. - uLid * 2.05 + .10 * vAt.z * vAt.z;
        if (vAt.y > lid || vAt.y < -1. + uLid * .35) c = vec3(.006, .006, .008);
        gl_FragColor = vec4(c, 1.);
      }`,
  });
}

export class Cat {
  readonly object = new THREE.Group();
  readonly centre = new THREE.Vector3();
  private readonly leap: THREE.Mesh;
  private readonly sit: THREE.Mesh;
  private readonly head = new THREE.Group();
  private readonly eye = eyes();
  private yaw = 0;
  private pitch = 0;
  private blink = 2;
  private joy = 0;
  private readonly sway = { value: 0 };

  constructor(assets: Assets, materials: Materials) {
    const fur = (sitting: boolean) => materials.get("fur", {
      move: {
        uniforms: { uSway: this.sway },
        head: "uniform float uSway;",
        body: sitting ? /* glsl */ `
            float tip = smoothstep(.02, .10, position.x) * smoothstep(.085, .10, position.z) * step(position.y, .05);
            float breath = sin(uNow * 1.7) * .0016 * smoothstep(.02, .10, position.y);
            vec3 q = position + normal * breath + vec3(0., 1., .3) * tip * max(uSway, 0.) * .030;
            w = place * vec4(q, 1.);
          ` : /* glsl */ `
            float along = max(-.22 - position.x, 0.);
            float bend = uSway * along * 3.2 + sin(uNow * 2.3 - along * 14.) * along * .5;
            vec3 q = position + vec3(0., 0., bend * .30) + normal * sin(uNow * 1.7) * .0012;
            w = place * vec4(q, 1.);
          `,
      },
    });
    this.leap = new THREE.Mesh(geometryOf(assets, "cat_leap"), fur(false));
    this.sit = new THREE.Mesh(geometryOf(assets, "cat_sit"), fur(true));
    this.head.rotation.order = "YZX";
    this.head.add(build(assets, "cat_head", (n) => materials.get(n)), build(assets, "cat_whiskers", (n) => materials.get(n)), build(assets, "cat_nose", (n) => materials.get(n)));
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(geometryOf(assets, "cat_eye"), this.eye);
      eye.position.set(0.0645, 0.0285, side * 0.0285);
      eye.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0.86, 0.16, side * 0.42).normalize());
      this.head.add(eye);
    }
    const collar = build(assets, "cat_collar", (n) => materials.get(n));
    collar.position.set(-0.028, -0.030, 0);
    collar.rotation.z = 0.5;
    this.head.add(collar);
    this.object.add(this.leap, this.sit, this.head);
    this.object.traverse((o) => { o.frustumCulled = false; });
  }

  pet(): void {
    this.joy = 1;
  }

  private place(t: number): boolean {
    const o = this.object;
    if (t >= SITS) {
      const settle = smooth(SITS, SITS + 0.25, t);
      o.position.copy(SEAT);
      o.rotation.set(0, THREE.MathUtils.lerp(0, 2.55, settle), 0);
      o.scale.set(1, 0.72 + 0.28 * settle, 1);
      return true;
    }
    let hop = HOPS[0];
    for (const h of HOPS) if (t >= h.begins || h === HOPS[0]) hop = h;
    const x = clamp01((t - hop.begins) / hop.lasts);
    o.position.lerpVectors(hop.from, hop.to, x);
    o.position.y = THREE.MathUtils.lerp(hop.from.y, hop.to.y, x) + 4 * hop.rise * x * (1 - x);
    // Between two leaps it gathers itself and turns round.
    const index = HOPS.indexOf(hop);
    const rest = clamp01((t - hop.begins - hop.lasts) / 0.16);
    const following = HOPS[index + 1];
    const yaw = following ? THREE.MathUtils.lerp(hop.yaw, following.yaw, smooth(0, 1, rest)) : hop.yaw;
    const steep = Math.atan2(4 * hop.rise * (1 - 2 * x) + hop.to.y - hop.from.y, Math.hypot(hop.to.x - hop.from.x, hop.to.z - hop.from.z));
    o.rotation.set(0, yaw, steep * 0.6 * (1 - rest), "YXZ");
    o.scale.set(1, 1 - 0.22 * Math.sin(rest * Math.PI), 1);
    return false;
  }

  update(dt: number, now: number, t: number, eye: THREE.Vector3): void {
    const sitting = this.place(t);
    this.leap.visible = !sitting;
    this.sit.visible = sitting;
    const neck = sitting ? new THREE.Vector3(0.088, 0.320, 0) : new THREE.Vector3(0.205, 0.086, 0);
    this.head.position.copy(neck);
    this.object.updateMatrixWorld(true);
    this.centre.copy(neck).multiplyScalar(sitting ? 0.55 : 0.3).applyMatrix4(this.object.matrixWorld);

    // Look at the visitor as far as a neck allows.
    const local = this.object.worldToLocal(eye.clone()).sub(neck);
    let yaw = Math.atan2(-local.z, local.x);
    const flat = Math.hypot(local.x, local.z);
    let pitch = Math.atan2(local.y, flat);
    if (Math.abs(yaw) > 2.5) yaw = this.yaw * 0.6; // behind it: a cat does not care
    yaw = THREE.MathUtils.clamp(yaw, -1.65, 1.65);
    pitch = THREE.MathUtils.clamp(pitch, -0.9, 1.0) + this.joy * 0.22;
    const follow = 1 - Math.exp(-dt * 5.5);
    this.yaw += (yaw - this.yaw) * follow;
    this.pitch += (pitch - this.pitch) * follow;
    this.head.rotation.set(Math.sin(now * 0.6) * 0.05 + this.joy * Math.sin(now * 3) * 0.12, this.yaw, this.pitch);

    this.blink -= dt;
    if (this.blink < 0) this.blink = 2.2 + Math.abs(Math.sin(now * 12.9)) * 4.5;
    const wink = Math.max(0, 1 - Math.abs(this.blink - 0.11) / 0.11);
    this.joy = Math.max(0, this.joy - dt / 4.5);
    this.eye.uniforms.uLid.value = Math.max(wink, smooth(0, 0.25, this.joy) * 0.78);
    this.eye.uniforms.uPupil.value = THREE.MathUtils.lerp(0.72, 0.26, clamp01(shared.uLamp.value));
    this.sway.value = Math.sin(now * 0.9) * 0.7 + Math.max(0, Math.sin(now * 0.37)) ** 8 * Math.sin(now * 9) * 0.8;
  }
}
