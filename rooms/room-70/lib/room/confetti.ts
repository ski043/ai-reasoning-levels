// Midnight in the room: brass foil and cream paper that flutters down, and thin paper streamers.
import * as THREE from "three";
import { seededRandom } from "./fxShared";
import { BALCONY, type Quality, ROOM } from "./layout";

const PIECES: Record<Quality, number> = { low: 600, medium: 1300, high: 2200 };
const STREAMERS: Record<Quality, number> = { low: 16, medium: 28, high: 40 };
const STREAMER_STEPS = 56;
const REST_SECONDS = 25;

/** Height of the snow on the balcony with its trodden path, like snow() in tools/blender/room_shell.py. */
function snowHeight(x: number, z: number) {
  const { smoothstep } = THREE.MathUtils;
  const out = Math.exp(-((x / 0.55) ** 2)) * smoothstep(z, -5.45, -4.7);
  const along = 0.85 * Math.exp(-(((z + 4.95) / 0.42) ** 2)) * (1 - smoothstep(Math.abs(x), 1.9, 2.5));
  return 0.085 * (1 - 0.86 * Math.max(out, along)) - 0.018;
}

const FADE_SECONDS = 3;
const GRAVITY = 9.81;

/** Light of the room on thin paper: lamps from above and the side, some of it comes through. */
const ROOM_LIGHT_GLSL = /* glsl */ `
uniform float uLight;
vec3 paperLight(vec3 world, vec3 normal, vec3 albedo, float foil) {
  vec3 toLampA = normalize(vec3(0.6, 2.9, 0.4) - world), toLampB = normalize(vec3(-2.6, 1.6, 2.0) - world);
  vec3 toEye = normalize(cameraPosition - world);
  if (dot(normal, toEye) < 0.0) normal = -normal;
  float a = dot(normal, toLampA), b = dot(normal, toLampB);
  vec3 warm = vec3(1.0, 0.8, 0.56);
  vec3 diffuse = warm * (0.2 + 0.62 * max(a, 0.0) + 0.3 * max(b, 0.0) + 0.24 * (max(-a, 0.0) + max(-b, 0.0)));
  float mirrorA = max(dot(reflect(-toEye, normal), toLampA), 0.0), mirrorB = max(dot(reflect(-toEye, normal), toLampB), 0.0);
  // Foil has no colour of its own but that of the metal: dark until it catches a lamp.
  vec3 shine = warm * (0.2 + 0.3 * max(reflect(-toEye, normal).y, 0.0) + 4.5 * pow(mirrorA, 26.0) + 3.0 * pow(mirrorB, 26.0) + 0.6 * pow(mirrorA, 4.0));
  return albedo * mix(diffuse, shine, foil) * uLight;
}
`;

const PIECE_VERTEX = /* glsl */ `
attribute vec4 aPosition;    // w: size, 0 when gone
attribute vec4 aTurn;        // quaternion
attribute vec4 aLook;        // rgb, foil
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vAlbedo;
varying float vFoil;
vec3 turned(vec3 v) { return v + 2.0 * cross(aTurn.xyz, cross(aTurn.xyz, v) + aTurn.w * v); }
void main() {
  if (aPosition.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 p = position.xy;
  float bend = 0.22 * (p.x * p.x - 0.33);          // paper is never quite flat
  vWorld = aPosition.xyz + turned(vec3(p.x * 0.62, p.y, bend) * aPosition.w);
  vNormal = turned(normalize(vec3(-0.7 * p.x, 0.0, 1.0)));
  vAlbedo = aLook.rgb;
  vFoil = aLook.a;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const PIECE_FRAGMENT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vAlbedo;
varying float vFoil;
${ROOM_LIGHT_GLSL}
void main() {
  gl_FragColor = vec4(paperLight(vWorld, normalize(vNormal), vAlbedo, vFoil), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * A streamer falls head first and unrolls: its curls stretch while the tail is held back by the
 * air. Everything that has come down to the floor lies there in loose loops.
 */
const STREAMER_VERTEX = /* glsl */ `
attribute vec4 aHead;        // place of the lowest end if there were no floor; w: seconds in the air, < 0 unused
attribute vec4 aShape;       // seed, length, width, floor height
attribute vec4 aLook;
attribute float aFade;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vAlbedo;
varying float vFoil;

vec3 ribbon(float s) {
  float seed = aShape.x, age = aHead.w;
  float open = smoothstep(0.0, 0.9, age);                     // rolled up at first
  float along = s * aShape.y;
  float coil = mix(0.05, 0.085 + 0.05 * sin(seed * 40.0), open) * (0.55 + 0.45 * s);
  float turns = along * mix(26.0, 6.5 + 3.0 * fract(seed * 13.0), open) + seed * 60.0 - age * 1.5;
  float rise = along * mix(0.12, 0.78, open);
  float swing = 0.24 * s * s * open;
  vec3 p = aHead.xyz + vec3(coil * cos(turns), rise, coil * sin(turns));
  p.x += swing * sin(age * 1.7 + seed * 30.0 - along * 1.6);
  p.z += swing * cos(age * 1.3 + seed * 20.0 - along * 1.9);
  float floorY = aShape.w + 0.004 + 0.012 * fract(seed * 91.0);
  float below = floorY - p.y;
  if (below > 0.0) {
    // What has come down lies in loops around the place where it touched the floor.
    float loop = 0.075 + 0.05 * fract(seed * 17.0), at = below / loop * 0.95, start = seed * 50.0;
    vec2 loops = loop * (vec2(cos(at + start), sin(at + start)) - vec2(cos(start), sin(start)));
    vec2 slide = 0.22 * below * vec2(cos(seed * 77.0), sin(seed * 77.0));
    p.xz = aHead.xz + coil * exp(-below * 5.0) * vec2(cos(turns), sin(turns)) + loops + slide;
    p.y = floorY + 0.012 * (0.5 + 0.5 * sin(at * 1.3));
  }
  return p;
}

void main() {
  if (aHead.w < 0.0 || aFade <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float s = position.x * aFade;
  vec3 p = ribbon(s), next = ribbon(s + 0.004);
  vec3 forward = normalize(next - p + vec3(0.0, 1e-5, 0.0));
  // In the air the band stands like a curl, on the floor it lies flat or on its edge.
  float lying = smoothstep(0.05, 0.0, p.y - aShape.w - 0.02);
  vec3 across = normalize(mix(vec3(0.0, 1.0, 0.0) - forward * forward.y, cross(forward, vec3(0.0, 1.0, 0.0)), lying) + vec3(1e-4, 0.0, 0.0));
  vWorld = p + across * (position.y * aShape.z);
  vWorld.y = max(vWorld.y, aShape.w + 0.003);
  vNormal = cross(forward, across);
  vAlbedo = aLook.rgb;
  vFoil = aLook.a;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

/** Brass foil, pale gold foil, cream and white paper, a little burgundy. The last number: 1 is foil. */
const LOOKS: [look: [number, number, number, number], share: number][] = [
  [[1.0, 0.62, 0.22, 1], 0.4],
  [[1.0, 0.8, 0.47, 1], 0.16],
  [[0.83, 0.73, 0.56, 0], 0.3],
  [[0.86, 0.83, 0.77, 0], 0.1],
  [[0.19, 0.012, 0.022, 0], 0.04],
];

interface Rain {
  bounds: THREE.Box3;
  secondsLeft: number;
  perSecond: number;
  backlog: number;
}

export class Confetti {
  readonly object = new THREE.Group();
  /** Brightness of the room, 1 when the lamps are on. */
  light = 1;

  private readonly random = seededRandom(2412);
  private readonly count: number;
  private readonly position: THREE.InstancedBufferAttribute;
  private readonly turn: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly velocity: Float32Array;
  /** Per piece: axis in its own plane (x, y), speed of turning, size. */
  private readonly spin: Float32Array;
  /** Seconds on the floor; -1 in the air, -2 unused. */
  private readonly rest: Float32Array;
  private readonly restHeight: Float32Array;
  private readonly surfaces: THREE.Box3[];
  private readonly pieces: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

  private readonly streamerCount: number;
  private readonly head: THREE.InstancedBufferAttribute;
  private readonly shape: THREE.InstancedBufferAttribute;
  private readonly streamerLook: THREE.InstancedBufferAttribute;
  private readonly streamerFade: THREE.InstancedBufferAttribute;
  private readonly streamerVelocity: Float32Array;
  private readonly streamers: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

  private rains: Rain[] = [];
  private nextPiece = 0;
  private nextStreamer = 0;
  private time = 0;

  /** @param opts.surfaces tops of furniture (bed, table) on which confetti may come to rest as well */
  constructor(opts: { quality: Quality; surfaces?: THREE.Box3[] }) {
    this.surfaces = opts.surfaces ?? [];
    const uniforms = { uLight: { value: 1 } };
    const dynamic = (count: number, itemSize: number) => new THREE.InstancedBufferAttribute(new Float32Array(count * itemSize), itemSize).setUsage(THREE.DynamicDrawUsage);

    this.count = PIECES[opts.quality];
    this.position = dynamic(this.count, 4);
    this.turn = dynamic(this.count, 4);
    this.look = dynamic(this.count, 4);
    this.velocity = new Float32Array(this.count * 3);
    this.spin = new Float32Array(this.count * 4);
    this.rest = new Float32Array(this.count).fill(-2);
    this.restHeight = new Float32Array(this.count);
    const pieceGeometry = new THREE.InstancedBufferGeometry();
    // Two halves, so that a piece can be bent
    pieceGeometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 0, -1, 0, 1, -1, 0, -1, 1, 0, 0, 1, 0, 1, 1, 0], 3));
    pieceGeometry.setIndex([0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4]);
    pieceGeometry.setAttribute("aPosition", this.position);
    pieceGeometry.setAttribute("aTurn", this.turn);
    pieceGeometry.setAttribute("aLook", this.look);
    pieceGeometry.instanceCount = this.count;
    this.pieces = this.createMesh("confetti", pieceGeometry, PIECE_VERTEX, uniforms);

    this.streamerCount = STREAMERS[opts.quality];
    this.head = dynamic(this.streamerCount, 4);
    this.shape = dynamic(this.streamerCount, 4);
    this.streamerLook = dynamic(this.streamerCount, 4);
    this.streamerFade = dynamic(this.streamerCount, 1);
    this.streamerVelocity = new Float32Array(this.streamerCount * 3);
    for (let i = 0; i < this.streamerCount; i++) this.head.setW(i, -1);
    const streamerGeometry = new THREE.InstancedBufferGeometry();
    const strip: number[] = [], index: number[] = [];
    for (let i = 0; i <= STREAMER_STEPS; i++) {
      strip.push(i / STREAMER_STEPS, -1, 0, i / STREAMER_STEPS, 1, 0);
      if (i < STREAMER_STEPS) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    }
    streamerGeometry.setAttribute("position", new THREE.Float32BufferAttribute(strip, 3));
    streamerGeometry.setIndex(index);
    streamerGeometry.setAttribute("aHead", this.head);
    streamerGeometry.setAttribute("aShape", this.shape);
    streamerGeometry.setAttribute("aLook", this.streamerLook);
    streamerGeometry.setAttribute("aFade", this.streamerFade);
    streamerGeometry.instanceCount = this.streamerCount;
    this.streamers = this.createMesh("paper streamers", streamerGeometry, STREAMER_VERTEX, uniforms);
    this.object.add(this.pieces, this.streamers);
  }

  /** A party popper: throws pieces up from one place; every fortieth piece is a streamer. */
  burst(origin: THREE.Vector3, count: number) {
    for (let i = 0; i < count; i++) {
      const angle = this.random() * Math.PI * 2, tilt = 0.75 * Math.sqrt(this.random()), speed = 3.5 + 5.5 * this.random();
      const v = [Math.cos(angle) * Math.sin(tilt) * speed, Math.cos(tilt) * speed, Math.sin(angle) * Math.sin(tilt) * speed] as const;
      this.addPiece(origin.x, origin.y, origin.z, ...v);
      if (i % 40 === 20) this.addStreamer(origin.x, origin.y, origin.z, v[0] * 0.6, v[1] * 0.6, v[2] * 0.6);
    }
  }

  /** Lets it rain from the top of a box for some seconds, with a `share` of all the paper there is. */
  rain(bounds: THREE.Box3, seconds: number, share = 1) {
    this.rains.push({ bounds: bounds.clone(), secondsLeft: seconds, perSecond: Math.min(this.count * 0.9, (this.count * 0.85 * share) / seconds), backlog: 0 });
  }

  update(dt: number) {
    const step = Math.min(dt, 0.04);
    this.time += step;
    for (const rain of this.rains) {
      rain.secondsLeft -= step;
      rain.backlog += rain.perSecond * step;
      const { min, max } = rain.bounds;
      for (; rain.backlog >= 1; rain.backlog--) {
        const x = min.x + this.random() * (max.x - min.x), y = max.y - this.random() * 0.12, z = min.z + this.random() * (max.z - min.z);
        this.addPiece(x, y, z, (this.random() - 0.5) * 0.5, -0.3 * this.random(), (this.random() - 0.5) * 0.5);
        if (this.random() < 0.035) this.addStreamer(x, y - 0.1, z, 0, -0.2, 0);
      }
    }
    this.rains = this.rains.filter((r) => r.secondsLeft > 0);

    this.pieces.material.uniforms.uLight.value = this.light;
    this.pieces.visible = this.movePieces(step);
    this.streamers.visible = this.moveStreamers(step);
  }

  dispose() {
    for (const mesh of [this.pieces, this.streamers]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  private createMesh(name: string, geometry: THREE.InstancedBufferGeometry, vertexShader: string, uniforms: Record<string, THREE.IUniform>) {
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader, fragmentShader: PIECE_FRAGMENT, uniforms, side: THREE.DoubleSide }));
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.visible = false;
    return mesh;
  }

  private pickLook(target: THREE.InstancedBufferAttribute, i: number) {
    let r = this.random();
    for (const [look, share] of LOOKS) {
      r -= share;
      if (r <= 0) {
        const shade = 0.88 + 0.2 * this.random();
        target.setXYZW(i, look[0] * shade, look[1] * shade, look[2] * shade, look[3]);
        return;
      }
    }
    target.setXYZW(i, ...LOOKS[0][0]);
  }

  private addPiece(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const i = this.nextPiece;
    this.nextPiece = (i + 1) % this.count;
    const { random } = this;
    const size = 0.0085 + 0.007 * random();
    this.position.setXYZW(i, x, y, z, size);
    this.velocity.set([vx, vy, vz], i * 3);
    const axis = random() * Math.PI * 2;
    this.spin.set([Math.cos(axis), Math.sin(axis), (random() < 0.5 ? -1 : 1) * (4 + 10 * random()), size], i * 4);
    const q = [random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5];
    const length = Math.hypot(...q) || 1;
    this.turn.setXYZW(i, q[0] / length, q[1] / length, q[2] / length, q[3] / length);
    this.pickLook(this.look, i);
    this.look.needsUpdate = true;
    this.rest[i] = -1;
  }

  private addStreamer(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const i = this.nextStreamer;
    this.nextStreamer = (i + 1) % this.streamerCount;
    this.head.setXYZW(i, x, y, z, 0);
    this.shape.setXYZW(i, 0.01 + 0.98 * this.random(), 0.9 + 1.1 * this.random(), 0.0035 + 0.002 * this.random(), 0);
    this.streamerVelocity.set([vx, vy, vz], i * 3);
    this.streamerFade.setX(i, 1);
    this.pickLook(this.streamerLook, i);
    this.shape.needsUpdate = this.streamerLook.needsUpdate = this.streamerFade.needsUpdate = true;
  }

  /** Height of whatever is below a point: a piece of furniture, or the floor. */
  private surfaceBelow(x: number, y: number, z: number): number {
    let height = 0;
    for (const { min, max } of this.surfaces)
      if (x > min.x && x < max.x && z > min.z && z < max.z && y > max.y - 0.12 && max.y > height) height = max.y;
    return height;
  }

  /**
   * Paper glides edgewise and brakes flat: drag is large along its normal and small in its plane.
   * As it keeps turning, that alone makes it flutter from side to side. Returns whether any is left.
   */
  private movePieces(dt: number): boolean {
    const p = this.position.array, q = this.turn.array, v = this.velocity, spin = this.spin;
    let any = false;
    for (let i = 0; i < this.count; i++) {
      const rest = this.rest[i];
      if (rest < -1.5) continue;
      any = true;
      const i3 = i * 3, i4 = i * 4;
      let qx = q[i4], qy = q[i4 + 1], qz = q[i4 + 2], qw = q[i4 + 3];

      if (rest >= 0) {
        this.rest[i] = rest + dt;
        if (rest < 0.4) {
          // Lies down flat within a moment: turn the normal towards the nearest vertical
          const nx = 2 * (qx * qz + qw * qy), nz = 2 * (qy * qz - qw * qx), up = 1 - 2 * (qx * qx + qy * qy) >= 0;
          const ax = (up ? -1 : 1) * -nz * dt * 9, az = (up ? -1 : 1) * nx * dt * 9;
          const w = -(ax * qx + az * qz) * 0.5, x = (ax * qw - az * qy) * 0.5, y = (az * qx - ax * qz) * 0.5, z = (az * qw + ax * qy) * 0.5;
          const inverse = 1 / Math.hypot(qx + x, qy + y, qz + z, qw + w);
          q[i4] = (qx + x) * inverse; q[i4 + 1] = (qy + y) * inverse; q[i4 + 2] = (qz + z) * inverse; q[i4 + 3] = (qw + w) * inverse;
        }
        if (rest > REST_SECONDS) {
          const left = 1 - (rest - REST_SECONDS) / FADE_SECONDS;
          p[i4 + 3] = spin[i4 + 3] * Math.max(0, left);
          if (left <= 0) this.rest[i] = -2;
        }
        continue;
      }

      // Normal of the piece: the z axis turned by its quaternion
      const nx = 2 * (qx * qz + qw * qy), ny = 2 * (qy * qz - qw * qx), nz = 1 - 2 * (qx * qx + qy * qy);
      let vx = v[i3], vy = v[i3 + 1] - GRAVITY * dt, vz = v[i3 + 2];
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      const through = vx * nx + vy * ny + vz * nz;
      const brake = through * (1 - Math.exp(-dt * (5 + 9 * speed)));
      const slip = Math.exp(-dt * (0.5 + 0.9 * speed));
      vx = (vx - through * nx) * slip + (through - brake) * nx;
      vy = (vy - through * ny) * slip + (through - brake) * ny;
      vz = (vz - through * nz) * slip + (through - brake) * nz;
      v[i3] = vx; v[i3 + 1] = vy; v[i3 + 2] = vz;
      p[i4] += vx * dt; p[i4 + 1] += vy * dt; p[i4 + 2] += vz * dt;

      // Turns about an axis in its own plane; the axis itself drifts slowly.
      const drift = 0.8 * dt * Math.sin(this.time * 1.3 + i);
      const ax = spin[i4] - spin[i4 + 1] * drift, ay = spin[i4 + 1] + spin[i4] * drift;
      spin[i4] = ax; spin[i4 + 1] = ay;
      const half = 0.5 * dt * spin[i4 + 2] * (0.35 + 0.5 * Math.min(speed, 2.5));
      const hx = ax * half, hy = ay * half;
      const x = qx + qw * hx - qz * hy, y = qy + qw * hy + qz * hx, z = qz + qx * hy - qy * hx, w = qw - qx * hx - qy * hy;
      const inverse = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
      qx = x * inverse; qy = y * inverse; qz = z * inverse; qw = w * inverse;
      q[i4] = qx; q[i4 + 1] = qy; q[i4 + 2] = qz; q[i4 + 3] = qw;

      let ground = 0.004 + (i % 9) * 0.0006;
      if (p[i4 + 2] > BALCONY.maxZ) {
        p[i4] = THREE.MathUtils.clamp(p[i4], ROOM.minX + 0.02, ROOM.maxX - 0.02);
        p[i4 + 2] = THREE.MathUtils.clamp(p[i4 + 2], ROOM.minZ + 0.02, ROOM.maxZ - 0.02);
        ground += this.surfaceBelow(p[i4], p[i4 + 1], p[i4 + 2]);
      } else {
        // what misses the balcony sails down to the village
        p[i4 + 2] = Math.min(p[i4 + 2], BALCONY.maxZ - 0.03);
        const onBalcony = p[i4 + 2] > BALCONY.minZ && Math.abs(p[i4]) < BALCONY.maxX && p[i4 + 1] > -0.2;
        if (onBalcony) ground += snowHeight(p[i4], p[i4 + 2]);
        else {
          ground = -Infinity;
          if (p[i4 + 1] < -7) this.rest[i] = -2;
        }
      }
      if (p[i4 + 1] < ground) {
        p[i4 + 1] = this.restHeight[i] = ground;
        v[i3] = v[i3 + 1] = v[i3 + 2] = 0;
        this.rest[i] = 0;
      }
    }
    if (any) this.position.needsUpdate = this.turn.needsUpdate = true;
    return any;
  }

  /** Only the lower end of a streamer is moved here, the vertex shader hangs the rest above it. */
  private moveStreamers(dt: number): boolean {
    const h = this.head.array, v = this.streamerVelocity;
    let any = false;
    for (let i = 0; i < this.streamerCount; i++) {
      const i4 = i * 4, i3 = i * 3;
      if (h[i4 + 3] < 0) continue;
      any = true;
      h[i4 + 3] += dt;
      const length = this.shape.getY(i);
      const landed = h[i4 + 1] < -length;
      if (!landed) {
        const fall = -0.75 - 0.35 * ((i * 7) % 5) * 0.25;
        const follow = 1 - Math.exp(-dt * 2.6);
        v[i3] += (0.12 * Math.sin(h[i4 + 3] * 1.1 + i) - v[i3]) * follow;
        v[i3 + 1] += (fall - v[i3 + 1]) * follow;
        v[i3 + 2] += (0.12 * Math.cos(h[i4 + 3] * 0.9 + i * 2) - v[i3 + 2]) * follow;
        const onFloor = h[i4 + 1] < 0 ? 0 : 1;      // the part on the floor stays where it is
        h[i4] += v[i3] * dt * onFloor;
        h[i4 + 1] += v[i3 + 1] * dt;
        h[i4 + 2] += v[i3 + 2] * dt * onFloor;
      }
      if (h[i4 + 3] > REST_SECONDS + 4) {
        const left = 1 - (h[i4 + 3] - REST_SECONDS - 4) / FADE_SECONDS;
        this.streamerFade.setX(i, Math.max(0, left));
        this.streamerFade.needsUpdate = true;
        if (left <= 0) h[i4 + 3] = -1;
      }
    }
    if (any) this.head.needsUpdate = true;
    return any;
  }
}
