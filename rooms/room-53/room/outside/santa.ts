// Santa's sleigh and his reindeer, galloping past the moon every forty seconds
// and shedding gold dust.

import * as THREE from "three";
import { Bin, DEG, GLSL_LIGHT, MOON_AZ, MOON_EL, rng, type Uniforms } from "./common.ts";
import { GLSL_POINT_PX, createGlows, trackViewport } from "./particles.ts";
import { at, ball, box, cyl } from "./shapes.ts";
import { Builder, type RGB } from "./solid.ts";

const PERIOD = 40;
/** Seconds after start at which the team is squarely in front of the moon. */
const AT_MOON = 17;
const RADIUS = 140;
const SCALE = 1.72;
const SPEED = 3.5; // degrees of sky per second
const ORIGIN = new THREE.Vector3(0, 1.62, 1.0);

// elevation along the flight (degrees), mirrored in the shader below
const elevation = (tc: number) => MOON_EL - 0.3 + 0.075 * tc + 0.4 * Math.sin(tc * 0.55);

const GLSL_PATH = /* glsl */ `
vec3 flight(float tc){
  float az = ${(MOON_AZ * DEG).toFixed(6)} + tc*${(SPEED * DEG).toFixed(6)};
  float el = ${DEG.toFixed(8)}*(${(MOON_EL - 0.3).toFixed(3)} + 0.075*tc + 0.4*sin(tc*0.55));
  return vec3(${ORIGIN.x.toFixed(2)}, ${ORIGIN.y.toFixed(2)}, ${ORIGIN.z.toFixed(2)})
    + ${RADIUS.toFixed(1)}*vec3(sin(az)*cos(el), sin(el), -cos(az)*cos(el));
}
`;

const BOB = 0.13;
const bobAt = (t: number, phase: number) => Math.sin(t * 3.6 + phase) * BOB;

class Team {
  b = new Builder();
  anim: number[] = [];
  bob: number[] = [];

  /** Add a part; `swing` makes it gallop around the pivot. */
  add(
    geo: THREE.BufferGeometry,
    matrix: THREE.Matrix4,
    color: number,
    phase: number,
    emit?: RGB,
    swing?: { x: number; y: number; amount: number; offset: number },
  ): void {
    const from = this.b.vertexCount;
    this.b.add(geo, matrix, { color, emit });
    for (let i = from; i < this.b.vertexCount; i++) {
      if (swing) this.anim.push(swing.x, swing.y, swing.amount, swing.offset);
      else this.anim.push(0, 0, 0, 0);
      this.bob.push(phase);
    }
  }
}

/** A limb as a tapered rod between two points. */
function rod(ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number) {
  const a = new THREE.Vector3(ax, ay, az);
  const b = new THREE.Vector3(bx, by, bz);
  const dir = b.clone().sub(a);
  const geo = cyl(rb, ra, dir.length(), 4, true);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  geo.applyQuaternion(q);
  geo.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  return geo;
}

function reindeer(t: Team, x: number, y: number, z: number, phase: number, leader: boolean): void {
  const hide = leader ? 0x9a5c2e : 0x86542f;
  const dark = 0x4a2c18;
  const horn = 0xc7a06a;
  const m = (dx: number, dy: number, dz: number, rz = 0, sx = 1, sy = sx, sz = sx) =>
    at(x + dx, y + dy, z + dz, 0, 0, rz, sx, sy, sz);
  const move = at(x, y, z);

  t.add(ball(1, 9, 7), m(0, 0, 0, 0.05, 0.92, 0.42, 0.34), hide, phase);
  t.add(ball(1, 8, 6), m(0.56, 0.05, 0, 0, 0.45, 0.48, 0.33), hide, phase);
  t.add(ball(1, 8, 6), m(-0.58, 0.06, 0, 0, 0.45, 0.43, 0.34), hide, phase);
  t.add(ball(1, 6, 5), m(-1.02, 0.24, 0, 0.6, 0.2, 0.11, 0.1), 0xe8dcc4, phase);
  t.add(rod(0.66, 0.16, 0, 1.2, 0.86, 0, 0.27, 0.15), move, hide, phase);
  t.add(ball(1, 6, 5), m(0.86, 0.22, 0, 0.9, 0.34, 0.15, 0.2), 0xe2d2b2, phase);
  t.add(ball(1, 8, 6), m(1.36, 0.93, 0, -0.25, 0.3, 0.19, 0.17), hide, phase);
  t.add(ball(1, 7, 5), m(1.62, 0.83, 0, -0.3, 0.19, 0.125, 0.12), 0xd9c4a0, phase);
  for (const side of [-1, 1]) {
    t.add(new THREE.ConeGeometry(0.075, 0.26, 5), at(x + 1.12, y + 1.14, z + side * 0.15, side * 0.5, 0, 0.9), dark, phase);
    const k = side * 0.13;
    t.add(rod(1.27, 1.08, k, 1.04, 1.46, k * 2, 0.055, 0.042), move, horn, phase);
    t.add(rod(1.04, 1.46, k * 2, 1.1, 1.92, k * 2.6, 0.042, 0.022), move, horn, phase);
    t.add(rod(1.16, 1.26, k * 1.4, 1.5, 1.5, k * 2, 0.036, 0.018), move, horn, phase);
    t.add(rod(1.04, 1.48, k * 2, 0.74, 1.76, k * 2.8, 0.035, 0.018), move, horn, phase);
    t.add(rod(1.07, 1.66, k * 2.3, 1.36, 1.86, k * 2.6, 0.028, 0.014), move, horn, phase);
    t.add(ball(0.032, 4, 3), m(1.45, 0.99, side * 0.155), 0x0a0806, phase);
    // legs
    for (const [lx, front] of [[0.62, true], [-0.66, false]] as const) {
      const offset = (front ? 0 : 2.7) + (side > 0 ? 0 : 0.45) + phase;
      const swing = { x: x + lx, y: y - 0.12, amount: front ? 0.62 : 0.55, offset };
      const knee = front ? 0.2 : -0.22;
      const lz = side * 0.2;
      t.add(rod(lx, -0.1, lz, lx + knee, -0.62, lz, 0.125, 0.065), move, hide, phase, undefined, swing);
      t.add(rod(lx + knee, -0.62, lz, lx + knee * (front ? 0.45 : 1.5), -1.08, lz, 0.062, 0.042), move, dark, phase, undefined, swing);
      t.add(ball(1, 6, 4), m(lx + knee * (front ? 0.45 : 1.5), -1.13, lz, 0, 0.07, 0.075, 0.055), 0x1a100a, phase, undefined, swing);
    }
  }
  // harness with a bell
  t.add(new THREE.TorusGeometry(0.29, 0.055, 4, 10), at(x + 0.84, y + 0.4, z, Math.PI / 2, -0.66, 0, 1, 1.08, 1), 0x9e1c14, phase, [0.1, 0.006, 0.004]);
  t.add(ball(0.08, 5, 4), m(1.06, 0.23, 0.16), 0xe0b850, phase, [0.9, 0.55, 0.12]);
  t.add(box(0.14, 0.86, 0.72), m(0.12, 0.0, 0), 0x8f1a13, phase);
  if (leader) t.add(ball(0.14, 8, 6), m(1.84, 0.83, 0), 0x3a0200, phase, [8, 0.12, 0.04]);
}

function sleigh(t: Team, x: number, y: number, phase: number): void {
  const red = 0x9c1f18;
  const gold = 0xe2b24a;
  const glint: RGB = [0.22, 0.13, 0.03];
  const move = at(x, y, 0);
  const side = new THREE.Shape();
  side.moveTo(-1.55, -0.42);
  side.lineTo(0.9, -0.42);
  side.quadraticCurveTo(1.65, -0.35, 1.72, 0.42);
  side.quadraticCurveTo(1.78, 0.82, 1.42, 0.82);
  side.quadraticCurveTo(1.22, 0.55, 1.0, 0.32);
  side.lineTo(-0.7, 0.22);
  side.quadraticCurveTo(-1.28, 0.34, -1.42, 1.08);
  side.quadraticCurveTo(-1.55, 1.42, -1.95, 1.26);
  side.quadraticCurveTo(-1.98, 0.1, -1.55, -0.42);
  t.add(new THREE.ExtrudeGeometry(side, { depth: 1.2, bevelEnabled: false, curveSegments: 8 }), at(x, y, -0.6), red, phase);
  const tube = (pts: Array<[number, number]>, z: number, r: number) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([px, py]) => new THREE.Vector3(px, py, z))), 18, r, 5);
  for (const z of [-0.62, 0.62]) {
    t.add(tube([[-1.95, 1.26], [-1.55, 1.34], [-1.36, 0.95], [-0.95, 0.34], [0, 0.26], [1.0, 0.34], [1.42, 0.82], [1.72, 0.62]], z, 0.065), move, gold, phase, glint);
    t.add(tube([[-1.55, -0.3], [-0.4, -0.3], [0.9, -0.3], [1.5, 0.0]], z, 0.04), move, gold, phase, glint);
    const rz = z * 0.86;
    t.add(tube([[-1.85, -0.72], [-1.5, -0.95], [-0.2, -0.98], [1.3, -0.95], [2.05, -0.62], [2.02, -0.22], [1.72, -0.24]], rz, 0.07), move, gold, phase, glint);
    for (const sx of [-1.15, 0.7]) t.add(rod(sx, -0.38, rz, sx + 0.14, -0.95, rz, 0.05, 0.05), move, gold, phase, glint);
  }
  // the sack and a few parcels
  t.add(ball(0.68, 12, 9), at(x - 0.95, y + 0.72, 0, 0, 0, 0.3, 1, 1.08, 0.86), 0x7a5230, phase);
  t.add(new THREE.ConeGeometry(0.26, 0.42, 8), at(x - 1.16, y + 1.5, 0, 0, 0, 0.4), 0x7a5230, phase);
  t.add(box(0.36, 0.36, 0.36), at(x - 0.52, y + 1.26, 0.22, 0.3, 0.4, 0.3), 0x1f6a46, phase);
  t.add(box(0.3, 0.42, 0.3), at(x - 0.66, y + 1.42, -0.2, 0, 0.2, -0.3), 0x2a5aa0, phase);
  // the man himself
  t.add(ball(1, 12, 9), at(x + 0.14, y + 0.68, 0, 0, 0, -0.12, 0.46, 0.6, 0.46), 0xc0251b, phase, [0.035, 0.003, 0.002]);
  t.add(new THREE.TorusGeometry(0.45, 0.06, 5, 16), at(x + 0.13, y + 0.58, 0, Math.PI / 2, 0, 0), 0x17100c, phase);
  t.add(ball(0.25, 10, 8), at(x + 0.24, y + 1.38, 0), 0xe0a582, phase);
  t.add(ball(1, 10, 8), at(x + 0.4, y + 1.19, 0, 0, 0, 0.5, 0.21, 0.27, 0.23), 0xf2f0ea, phase);
  t.add(new THREE.TorusGeometry(0.235, 0.06, 5, 14), at(x + 0.21, y + 1.54, 0, Math.PI / 2, 0.2, 0), 0xf2f0ea, phase);
  t.add(new THREE.ConeGeometry(0.23, 0.58, 9), at(x + 0.03, y + 1.78, 0, 0, 0, 0.75), 0xc0251b, phase, [0.035, 0.003, 0.002]);
  t.add(ball(0.1, 7, 5), at(x - 0.22, y + 1.95, 0), 0xf6f4ee, phase);
  t.add(rod(0.2, 0.98, 0.3, 0.86, 0.8, 0.34, 0.14, 0.1), move, 0xc0251b, phase);
  t.add(ball(0.11, 7, 5), at(x + 0.9, y + 0.79, 0.34), 0x1a3a2a, phase);
  // lantern on the back curl
  t.add(rod(-1.9, 1.25, 0, -2.05, 1.72, 0, 0.035, 0.035), move, gold, phase, glint);
  t.add(ball(0.17, 8, 6), at(x - 2.05, y + 1.82, 0), 0x3a2000, phase, [9, 5, 1.5]);
}

export type Santa = { group: THREE.Group; dust: THREE.Points; update(t: number): void };

export function createSanta(u: Uniforms, bin: Bin): Santa {
  const team = new Team();
  const middle = 6.3; // centre of the whole team along x
  sleigh(team, -middle, 0, 0);
  const places: Array<[number, number, number, number]> = [];
  for (let k = 0; k < 3; k++) {
    const x = 3.95 + k * 2.85 - middle;
    const y = 0.12 + k * 0.24;
    places.push([x + 0.95, y + 0.62, -0.7, 1.3 + k * 1.1]);
    places.push([x, y, 0.55, 0.6 + k * 1.1]);
  }
  for (const [x, y, z, phase] of places) reindeer(team, x, y, z, phase, false);
  const lead = { x: 13.1 - middle, y: 1.05, phase: 4.2 };
  reindeer(team, lead.x, lead.y, 0, lead.phase, true);
  // the reins
  const from = new THREE.Vector3(0.9 - middle, 0.8, 0.34);
  for (const [x, y, z, phase] of places.filter((p) => p[2] > 0).concat([[lead.x, lead.y, 0, lead.phase]])) {
    const to = new THREE.Vector3(x + 0.86, y + 0.4, z + 0.24);
    const sag = from.clone().lerp(to, 0.5);
    sag.y -= 0.22;
    const curve = new THREE.QuadraticBezierCurve3(from.clone(), sag, to);
    team.add(new THREE.TubeGeometry(curve, 8, 0.028, 3), at(0, 0, 0), 0xb8862f, phase * 0.5, [0.12, 0.07, 0.015]);
    from.copy(to);
  }

  const geo = bin.add(team.b.finish([]));
  geo.setAttribute("aAnim", new THREE.Float32BufferAttribute(team.anim, 4));
  geo.setAttribute("aBob", new THREE.Float32BufferAttribute(team.bob, 1));
  const mat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uMoonDir: u.uMoonDir, uKeyDir: u.uKeyDir },
      vertexShader: /* glsl */ `
        attribute vec3 aAlbedo;
        attribute vec3 aEmit;
        attribute vec4 aAnim;
        attribute float aBob;
        uniform float uTime;
        varying vec3 vW;
        varying vec3 vN;
        varying vec3 vColor;
        varying vec3 vEmit;
        void main(){
          vec3 p = position;
          vec3 n = normal;
          if (aAnim.z != 0.0) {
            float a = aAnim.z * sin(uTime*7.4 + aAnim.w);
            mat2 r = mat2(cos(a), sin(a), -sin(a), cos(a));
            p.xy = r*(p.xy - aAnim.xy) + aAnim.xy;
            n.xy = r*n.xy;
          }
          p.y += sin(uTime*3.6 + aBob)*${BOB.toFixed(3)};
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vW = wp.xyz;
          vN = mat3(modelMatrix) * n;
          vColor = aAlbedo;
          vEmit = aEmit;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uMoonDir;
        uniform vec3 uKeyDir;
        varying vec3 vW;
        varying vec3 vN;
        varying vec3 vColor;
        varying vec3 vEmit;
        ${GLSL_LIGHT}
        void main(){
          vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
          vec3 v = normalize(cameraPosition - vW);
          // lit by their own lantern and gold dust, rimmed by the moon
          vec3 warm = vec3(0.30,0.18,0.10) * (0.35 + 0.65*max(dot(n, normalize(vec3(-0.3,-0.25,0.9))), 0.0));
          vec3 col = vColor*(moonLight(n)*0.9 + warm);
          float edge = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.0);
          col += vec3(0.30,0.42,0.72)*edge*clamp(n.y*0.7 + 0.45, 0.0, 1.0);
          gl_FragColor = vec4(col + vEmit, 1.0);
        }
      `,
    }),
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const nose = createGlows(u, bin, [{ x: 0, y: 0, z: 0, color: [2.0, 0.035, 0.012], size: 3.2, core: 0, twinkle: 0.15 }]);
  const lantern = createGlows(u, bin, [{ x: 0, y: 0, z: 0, color: [0.8, 0.45, 0.13], size: 3.2, core: 0, twinkle: 0.2 }]);
  const group = new THREE.Group();
  group.rotation.order = "YXZ";
  group.scale.setScalar(SCALE);
  group.add(mesh, nose, lantern);

  // gold dust left hanging in the air behind the runners
  const N = 340;
  const rand = rng(6);
  const par = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) par.set([(i + rand()) / N, rand() * 2 - 1, rand() * 2 - 1, rand()], i * 4);
  const dgeo = bin.add(new THREE.BufferGeometry());
  dgeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  dgeo.setAttribute("aPar", new THREE.BufferAttribute(par, 4));
  const flightTime = { value: -20 };
  const dmat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uViewH: u.uViewH, uFlight: flightTime },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aPar;
        uniform float uTime;
        uniform float uViewH;
        uniform float uFlight;
        varying vec3 vColor;
        ${GLSL_POINT_PX}
        ${GLSL_PATH}
        void main(){
          float age = fract(aPar.x + uTime*0.42);
          float back = 2.0 + age*3.6;
          vec3 p = flight(uFlight - back);
          p.y += -1.0 - age*age*3.2 + aPar.z*(0.35 + age*1.9);
          p.x += aPar.y*(0.4 + age*1.6);
          p.z += (aPar.w - 0.5)*(0.5 + age*3.0);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float tw = 0.35 + 0.65*pow(abs(sin(uTime*(5.0 + aPar.w*7.0) + aPar.w*40.0)), 3.0);
          float size = (0.22 + 0.55*aPar.w*aPar.w)*(1.0 - age*0.45);
          float px = pointPx(size, -mv.z);
          float dim = min(1.0, px/2.2);
          vColor = mix(vec3(3.6,2.4,0.85), vec3(1.0,0.55,0.55), age) * tw * pow(1.0 - age, 1.4) * dim;
          gl_PointSize = max(px, 2.2);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main(){
          vec2 p = gl_PointCoord*2.0 - 1.0;
          float a = exp(-dot(p,p)*4.0) - 0.018;
          float cross_ = max(0.0, 1.0 - abs(p.x)*9.0)*(1.0 - abs(p.y)) + max(0.0, 1.0 - abs(p.y)*9.0)*(1.0 - abs(p.x));
          gl_FragColor = vec4(vColor*max(a + cross_*0.35, 0.0), 1.0);
        }
      `,
    }),
  );
  const dust = new THREE.Points(dgeo, dmat);
  dust.frustumCulled = false;
  dust.renderOrder = 4;
  trackViewport(dust, u);

  return {
    group,
    dust,
    update(t: number) {
      // seconds relative to the moment the team crosses the moon
      const tc = ((((t - AT_MOON + PERIOD / 2) % PERIOD) + PERIOD) % PERIOD) - PERIOD / 2;
      const flying = tc > -17 && tc < 18;
      group.visible = flying;
      dust.visible = flying;
      if (!flying) return;
      flightTime.value = tc;
      const az = (MOON_AZ + tc * SPEED) * DEG;
      const el = elevation(tc) * DEG;
      group.position
        .set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
        .multiplyScalar(RADIUS)
        .add(ORIGIN);
      const climb = (elevation(tc + 0.1) - elevation(tc - 0.1)) / (0.2 * SPEED);
      group.rotation.set(0, -az, Math.atan(climb));
      nose.position.set(lead.x + 1.9, lead.y + 0.83 + bobAt(t, lead.phase), 0.12);
      lantern.position.set(-middle - 2.05, 1.82 + bobAt(t, 0), 0.2);
    },
  };
}
