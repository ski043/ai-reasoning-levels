import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { smooth } from "./navigation";
import { randomStream } from "./random";

type P = [number, number, number];
const { sin, cos, PI } = Math;
const { lerp } = THREE.MathUtils;
const red = 0xd42329,
  cherry = 0x9b1631,
  cranberry = 0x790d23,
  mint = 0x10554a,
  pine = 0x193f3d;
const gold = 0xfbb345,
  sun = 0xffdd7b,
  pearl = 0xfff6dd,
  white = 0xfff9ed,
  boot = 0x44282b,
  ink = 0x2a1720;

const varnish = new THREE.ShaderMaterial({
  vertexColors: true,
  side: THREE.DoubleSide,
  vertexShader: /* glsl */ `
    varying vec3 c;
    varying vec3 n;
    varying vec3 toEye;
    attribute float sheen;
    varying float polished;
    void main(){
      c=color;
      n=normalize(mat3(modelMatrix)*normal);
      vec4 world=modelMatrix*vec4(position,1.);
      toEye=cameraPosition-world.xyz;
      polished=sheen;
      gl_Position=projectionMatrix*viewMatrix*world;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 c;
    varying vec3 n;
    varying vec3 toEye;
    varying float polished;
    void main(){
      vec3 N=normalize(n);
      vec3 V=normalize(toEye);
      vec3 key=normalize(vec3(-.67,1.,.7));
      vec3 back=normalize(vec3(.78,.78,-.56));
      float facing=max(0.,dot(N,V));
      float soft=dot(N,key)*.5+.5;
      float edge=pow(1.-facing,3.);
      vec3 light=vec3(.39,.32,.43)+vec3(.81,.739,.61)*soft;
      light+=vec3(.43,.53,.76)*max(0.,dot(N,back))*.68;
      vec3 body=light*c;
      float highlight=max(0.,dot(N,normalize(key+V)));
      float sparkle=pow(highlight,48.)+.29*pow(highlight,7.);
      body+=vec3(1.,.82,.47)*polished*sparkle;
      body+=edge*(vec3(.466,.55,.79)*soft+.32*c);
      body+=vec3(.65,.47,.24)*max(0.,.2-facing);
      gl_FragColor=vec4(body,1.);
    }
  `,
});

// Each independently moving part is one mesh, including all its trim.
class Toy {
  readonly pieces: THREE.BufferGeometry[] = [];
  add(
    geometry: THREE.BufferGeometry,
    color: number,
    pos: P = [0, 0, 0],
    rotation: P = [0, 0, 0],
    shine = 0.059,
  ) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.deleteAttribute("uv");
    g.rotateZ(rotation[2]);
    g.rotateX(rotation[0]);
    g.rotateY(rotation[1]);
    g.translate(...pos);
    const tint = new THREE.Color(color).convertLinearToSRGB();
    const count = g.attributes.position.count;
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) tint.toArray(col, i * 3);
    const gloss = color === gold || color === sun ? 0.759 : shine;
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("sheen", new THREE.BufferAttribute(new Float32Array(count).fill(gloss), 1));
    this.pieces.push(g);
  }
  ball(pos: P, r: P, color: number, rot: P = [0, 0, 0], seg = 14, shine = 0.07) {
    this.add(new THREE.SphereGeometry(1, seg, Math.ceil(seg * 0.67)).scale(...r), color, pos, rot, shine);
  }
  orb(pos: P, r: number, color: number, segments = 11) {
    this.ball(pos, [r, r, r], color, [0, 0, 0], segments);
  }
  box(pos: P, size: P, color: number, r = 0.018, rot: P = [0, 0, 0]) {
    this.add(new RoundedBoxGeometry(...size, 2, r), color, pos, rot);
  }
  curve(points: P[], r: number, color: number) {
    const line = new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q)));
    this.add(new THREE.TubeGeometry(line, points.length * 4, r, 7, false), color);
  }
  rod(start: P, end: P, r: number, color: number, r2 = r) {
    const a = new THREE.Vector3(...start),
      b = new THREE.Vector3(...end),
      dir = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(r2, r, dir.length(), 10);
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()),
    );
    this.add(g, color, a.lerp(b, 0.5).toArray());
  }
  star([x, y, z]: P, r: number, color: number) {
    const outline = new THREE.Shape();
    for (let j = 0; j < 16; j++) {
      const a = (j * PI) / 8,
        l = j % 2 ? 0.31 : 1;
      if (j) outline.lineTo(sin(a) * r * l, cos(a) * r * l);
      else outline.moveTo(0, r);
    }
    outline.closePath();
    this.add(
      new THREE.ExtrudeGeometry(outline, {
        depth: 0.016,
        bevelSize: 0.006,
        bevelThickness: 0.004,
        bevelSegments: 1,
      }),
      color,
      [x, y, z],
    );
  }
  finish(parent: THREE.Object3D, origin: P = [0, 0, 0]) {
    const geometry = mergeGeometries(this.pieces);
    this.pieces.forEach((p) => p.dispose());
    const mesh = new THREE.Mesh(geometry, varnish);
    mesh.position.set(...origin);
    parent.add(mesh);
    return mesh;
  }
}

function gift(m: Toy, [x, y, z]: P, [w, h, d]: P, wrap: number, tie: number) {
  m.box([x, y, z], [w, h, d], wrap, 0.011);
  m.box([x, y, z], [w * 0.146, h + 0.023, d + 0.022], tie, 0.005);
  m.box([x, y, z], [w + 0.012, h + 0.017, d * 0.141], tie, 0.005);
  for (let s of [-1, 1])
    m.curve(
      [
        [x, y + h / 2, z],
        [x + s * w * 0.166, y + h * 0.689, z],
        [x + s * w * 0.286, y + h * 0.584, z],
        [x, y + h / 2, z],
      ],
      0.015,
      tie,
    );
}

function runners(body: Toy) {
  const side = new THREE.Shape();
  side.moveTo(-0.85, 0.344);
  side.bezierCurveTo(-1.145, 0.428, -1.027, 0.974, -1.222, 1.178);
  side.bezierCurveTo(-1.336, 1.309, -0.974, 1.382, -0.73, 1.074);
  side.bezierCurveTo(-0.218, 0.459, 0.486, 0.641, 0.923, 0.857);
  side.bezierCurveTo(1.328, 1.107, 1.325, 0.657, 1.019, 0.507);
  side.bezierCurveTo(0.591, 0.288, -0.216, 0.282, -0.85, 0.344);
  const shell = new THREE.ExtrudeGeometry(side, {
    depth: 0.963,
    bevelThickness: 0.04,
    bevelSize: 0.044,
    bevelSegments: 4,
  });
  body.add(shell, cherry, [0, 0, -0.479]);
  body.box([-0.257, 0.947, 0], [0.41, 0.457, 0.868], cranberry, 0.102);
  for (let sign of [-1, 1]) {
    const z = sign * 0.433;
    for (const x of [-0.688, 0.584])
      body.curve(
        [
          [x - 0.084, 0.087, z],
          [x, 0.257, z],
          [x + 0.141, 0.431, z],
        ],
        0.041,
        gold,
      );
    body.curve(
      [
        [-1.209, 0.164, z],
        [-1.027, 0.077, z],
        [-0.413, 0.046, z],
        [0.485, 0.051, z],
        [1.101, 0.084, z],
        [1.446, 0.28, z],
        [1.47, 0.483, z],
        [1.354, 0.515, z],
        [1.324, 0.424, z],
      ],
      0.046,
      gold,
    );
    body.orb([1.324, 0.424, z], 0.062, sun);
    const Z = sign * 0.531;
    body.curve(
      [
        [-0.843, 0.319, Z],
        [-0.3, 0.276, Z],
        [0.46, 0.319, Z],
        [0.98, 0.453, Z],
        [1.2, 0.65, Z],
        [1.208, 0.853, Z],
        [1.111, 0.924, Z],
        [0.67, 0.795, Z],
        [0.155, 0.699, Z],
        [-0.423, 0.779, Z],
        [-0.915, 1.279, Z],
        [-1.232, 1.244, Z],
      ],
      0.038,
      gold,
    );
    body.curve(
      [
        [-1.091, 0.857, Z],
        [-0.883, 0.624, Z],
        [-0.68, 0.535, Z],
        [-0.353, 0.5, Z],
      ],
      0.012,
      sun,
    );
    for (let x of [-0.638, 0.42, 0.727]) body.star([x, 0.526 + (x > 0.45 ? 0.084 : 0), Z], 0.059, sun);
    body.ball([-0.067, 0.49, Z], [0.187, 0.172, 0.041], cranberry);
    body.star([-0.074, 0.507, Z + 0.033], 0.158, sun);
    body.ball([1.045, 0.937, z], [0.084, 0.155, 0.087], gold);
  }
  // Pile of parcels spilling past the back of the sled.
  body.ball([-0.737, 1.117, -0.067], [0.357, 0.443, 0.407], red, [0, 0, 0.128], 19);
  gift(body, [-0.908, 1.339, 0.255], [0.493, 0.422, 0.364], mint, gold);
  gift(body, [-0.816, 1.664, 0.194], [0.378, 0.249, 0.299], gold, red);
  gift(body, [-1.081, 1.472, -0.173], [0.393, 0.529, 0.335], cherry, sun);
  gift(body, [0.652, 0.885, -0.272], [0.404, 0.451, 0.37], pine, pearl);
}

function santa(parent: THREE.Object3D) {
  const man = new THREE.Group();
  parent.add(man);
  man.position.set(0.049, 0.67, 0.131);
  man.rotation.y = 0.244;
  const coat = new Toy();
  coat.ball([0, 0.293, 0], [0.441, 0.532, 0.34], red, [0, 0, -0.033], 22);
  coat.ball([0.02, 0.192, 0], [0.448, 0.114, 0.352], boot);
  coat.box([0.048, 0.183, 0.347], [0.186, 0.124, 0.025], gold);
  coat.box([0.048, 0.183, 0.364], [0.107, 0.059, 0.012], ink);
  coat.ball([0, 0.648, 0], [0.438, 0.132, 0.344], white, [0, 0, 0], 18);
  coat.rod([0.311, 0.51, 0.098], [0.483, 0.393, 0.183], 0.144, red, 0.117);
  coat.rod([0.483, 0.393, 0.183], [0.638, 0.547, 0.289], 0.118, red, 0.101);
  coat.ball([0.59, 0.493, 0.262], [0.142, 0.073, 0.132], white, [0, 0, 0.713]);
  coat.ball([0.653, 0.557, 0.318], [0.111, 0.136, 0.1], mint, [0, 0, -0.533]);
  coat.orb([0.598, 0.614, 0.354], 0.062, mint);
  for (let j of [0.37, 0.516]) coat.orb([0.026, j, 0.34], 0.034, sun);
  coat.finish(man);
  const wave = new THREE.Group();
  wave.position.set(-0.286, 0.5, 0.044);
  man.add(wave);
  const arm = new Toy();
  arm.ball([-0.094, 0.114, 0.075], [0.137, 0.269, 0.143], red, [0.23, 0, 0.449]);
  arm.ball([-0.205, 0.325, 0.132], [0.151, 0.072, 0.136], pearl, [0, 0, 0.39]);
  arm.ball([-0.253, 0.479, 0.157], [0.117, 0.159, 0.106], mint, [0, 0, 0.326]);
  arm.ball([-0.159, 0.442, 0.182], [0.051, 0.092, 0.066], mint, [0, 0, -0.352]);
  arm.star([-0.259, 0.481, 0.257], 0.054, gold);
  arm.finish(wave);
  const head = new Toy();
  head.ball([0, 0.02, -0.008], [0.363, 0.338, 0.311], pearl, [0, 0, 0], 19);
  head.ball([0, 0.027, 0.102], [0.317, 0.296, 0.278], 0xf9a577, [0, 0, 0], 25);
  head.ball([0, -0.205, 0.136], [0.351, 0.305, 0.242], white, [0, 0, 0], 24);
  for (let j = -3; j <= 3; j++) {
    const f = j / 3;
    head.ball([f * 0.282, -0.35 + 0.17 * f * f, 0.195], [0.096, 0.183 - 0.042 * f * f, 0.119], white, [
      0.073,
      0,
      0.493 * f,
    ]);
  }
  head.ball([0, -0.183, 0.366], [0.084, 0.063, 0.043], ink);
  head.ball([0, -0.206, 0.389], [0.054, 0.027, 0.033], 0xec5260);
  for (let sign of [-1, 1]) {
    head.ball([sign * 0.206, -0.018, 0.305], [0.074, 0.052, 0.034], 0xf27863);
    head.ball([sign * 0.122, 0.056, 0.366], [0.036, 0.051, 0.024], ink, [0, 0, 0], 13, 0.57);
    head.orb([sign * 0.124 - 0.008, 0.072, 0.391], 0.009, white, 9);
    head.curve(
      [
        [sign * 0.076, 0.127, 0.354],
        [sign * 0.13, 0.161, 0.339],
        [sign * 0.186, 0.149, 0.321],
      ],
      0.019,
      white,
    );
    head.ball([sign * 0.135, -0.119, 0.368], [0.164, 0.068, 0.063], white, [0, 0, sign * 0.13], 17);
    head.ball([sign * 0.287, -0.03, 0.201], [0.079, 0.156, 0.077], pearl, [0, 0, 0.18 * sign]);
  }
  head.ball([0, -0.048, 0.399], [0.087, 0.067, 0.073], 0xed7651, [0, 0, 0], 16);
  head.ball([-0.02, 0.288, -0.005], [0.386, 0.267, 0.347], red, [0, 0, 0.164], 21);
  head.curve(
    [
      [0.09, 0.359, 0],
      [-0.024, 0.516, 0.002],
      [-0.317, 0.553, 0.016],
      [-0.449, 0.432, 0.066],
    ],
    0.11,
    red,
  );
  head.ball([-0.449, 0.417, 0.059], [0.106, 0.163, 0.104], red, [0, 0, -0.246]);
  head.orb([-0.475, 0.296, 0.064], 0.124, pearl, 14);
  for (let j = 0; j < 22; j++) {
    const a = (j * PI) / 11;
    head.ball(
      [sin(a) * 0.327, 0.221 + 0.016 * cos(a * 3), cos(a) * 0.312],
      [0.089, 0.086, 0.091],
      white,
      [0, 0, 0],
      9,
    );
  }
  const face = head.finish(man, [0, 0.967, 0]);
  return (time: number) => {
    wave.rotation.z = 0.098 + sin(time * 6.77) * 0.461;
    wave.rotation.x = 0.143 + 0.145 * sin(time * 6.77 + 0.61);
    face.rotation.z = 0.057 + 0.085 * cos(time * 3.422);
    face.rotation.y = -0.357 + 0.181 * sin(time * 1.435);
  };
}

function deer(parent: THREE.Object3D, x: number, delay: number) {
  const mount = new THREE.Group();
  parent.add(mount);
  const fur = 0xb26334,
    chin = 0xffdb9b,
    soft = 0xd0854b,
    horn = 0xe59e51;
  const stag = new Toy();
  stag.ball([0, 0, 0], [0.483, 0.26, 0.223], fur, [0, 0, 0.035], 19);
  stag.ball([0.043, -0.112, 0], [0.376, 0.173, 0.194], chin);
  stag.ball([-0.447, 0.115, 0], [0.149, 0.092, 0.091], pearl, [0, 0, -0.477]);
  stag.ball([0.325, 0.204, 0], [0.179, 0.353, 0.172], soft, [0, 0, -0.353]);
  stag.ball([0.409, 0.161, 0], [0.117, 0.251, 0.168], chin, [0, 0, -0.356]);
  stag.ball([0.389, 0.328, 0], [0.217, 0.083, 0.204], delay ? red : mint, [0, 0, -0.438]);
  for (let sign of [1, -1]) {
    const Z = sign * 0.207;
    for (let j = -1; j <= 1; j++)
      stag.orb(
        [j * 0.111 - 0.135, 0.057 + 0.024 * cos(j * 3), Z * (1 - (0.22 * (j - 1) ** 2) / 4)],
        0.029,
        chin,
        8,
      );
    stag.curve(
      [
        [-0.116, 0.255, 0],
        [-0.147, 0.194, 0.157 * sign],
        [-0.187, 0.006, 0.217 * sign],
        [-0.129, -0.198, 0.127 * sign],
      ],
      0.033,
      delay ? pine : cherry,
    );
    stag.orb([0.393, 0.302, Z], 0.052, gold);
    stag.orb([-0.161, 0.025, Z], 0.041, sun);
  }
  stag.curve(
    [
      [0.282, 0.322, 0],
      [0.028, 0.366, -0.057],
      [-0.148, 0.29, -0.066],
    ],
    0.049,
    delay ? red : mint,
  );
  stag.finish(mount);
  const head = new Toy();
  head.ball([0.031, 0.028, 0.016], [0.251, 0.219, 0.199], soft, [0, 0, -0.108], 17);
  head.ball([0.174, -0.068, 0.021], [0.171, 0.136, 0.16], chin);
  head.ball([0.308, -0.031, 0.019], [0.077, 0.064, 0.105], boot, [0, 0, -0.08], 14, 0.43);
  for (let sign of [-1, 1]) {
    head.ball([0.099, 0.064, 0.173 * sign + 0.016], [0.041, 0.052, 0.033], ink, [0, 0, 0], 14, 0.367);
    head.orb([0.102, 0.085, 0.201 * sign + 0.016], 0.012, white, 8);
    head.curve(
      [
        [0.168, -0.093, 0.135 * sign + 0.016],
        [0.205, -0.118, 0.141 * sign + 0.016],
        [0.269, -0.097, 0.121 * sign + 0.016],
      ],
      0.008,
      boot,
    );
    head.ball([-0.169, 0.141, 0.137 * sign], [0.126, 0.054, 0.065], fur, [0, 0, -0.371]);
    head.ball([-0.176, 0.163, 0.16 * sign], [0.071, 0.029, 0.051], 0xf5b28b, [0, 0, -0.41]);
    const z = (u: number) => u * sign;
    head.curve(
      [
        [-0.025, 0.17, z(0.069)],
        [-0.078, 0.31, z(0.128)],
        [-0.132, 0.413, z(0.183)],
        [-0.125, 0.516, z(0.22)],
      ],
      0.0246,
      horn,
    );
    head.curve(
      [
        [-0.064, 0.289, z(0.129)],
        [-0.221, 0.337, z(0.158)],
        [-0.304, 0.469, z(0.186)],
      ],
      0.023,
      horn,
    );
    head.curve(
      [
        [-0.113, 0.378, z(0.175)],
        [-0.031, 0.413, z(0.191)],
        [0.022, 0.518, z(0.211)],
      ],
      0.023,
      horn,
    );
    head.curve(
      [
        [-0.236, 0.363, z(0.164)],
        [-0.287, 0.371, z(0.166)],
        [-0.358, 0.431, z(0.162)],
      ],
      0.018,
      horn,
    );
    for (const [a, b, c] of [
      [-0.125, 0.516, 0.22],
      [-0.304, 0.469, 0.186],
      [0.022, 0.518, 0.211],
      [-0.358, 0.431, 0.162],
    ])
      head.orb([a, b, z(c)], 0.024, sun, 8);
  }
  const face = head.finish(mount, [0.433, 0.505, 0]);
  const legs: { upper: THREE.Mesh; hoof: THREE.Mesh; front: number; side: number }[] = [];
  for (const s of [1, -1])
    for (const f of [1, -1]) {
      const joint = new Toy();
      joint.ball([0, -0.067, 0], [0.109, 0.176, 0.083], fur, [0, 0, 0.15 * f]);
      joint.rod([0, -0.088, 0], [f * 0.051, -0.281, 0], 0.076, soft, 0.045);
      joint.orb([f * 0.051, -0.279, 0], 0.048, soft);
      const upper = joint.finish(mount, [f * 0.289, -0.072, s * 0.125]);
      const foot = new Toy();
      foot.rod([0, 0, 0], [0.04, -0.219, 0], 0.044, fur, 0.029);
      foot.ball([0.047, -0.228, 0], [0.048, 0.063, 0.052], boot, [0, 0, 0.531]);
      const hoof = foot.finish(upper, [f * 0.051, -0.282, 0]);
      legs.push({ upper, hoof, front: f, side: s });
    }
  return (time: number) => {
    const a = time * 5.274 - delay;
    mount.position.set(x, 1.014 + 0.18 * x + 0.108 * sin(a), 0.016 * sin(a));
    mount.rotation.z = 0.087 * sin(a + 0.776);
    face.rotation.z = 0.145 + 0.117 * cos(a);
    face.rotation.y = -0.55 - 0.173 * sin(a * 0.413);
    for (const { upper, hoof, front, side } of legs) {
      const phase = a + side * 0.523;
      upper.rotation.z = front * (0.639 + 0.573 * sin(phase));
      hoof.rotation.z = -front * (0.569 + 0.48 * cos(phase + 0.617));
    }
    return mount;
  };
}

// The two leather traces follow the moving harnesses, with a shallow sag
// between teams. Only their small position buffer changes during a flight.
function reins(ride: THREE.Group) {
  const sides = 5,
    length = 44;
  const positions = new Float32Array(2 * (length + 1) * sides * 3);
  const attribute = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const index: number[] = [];
  for (let lane = 0; lane < 2; lane++)
    for (let j = 0; j < length; j++)
      for (let k = 0; k < sides; k++) {
        const a = (lane * (length + 1) + j) * sides,
          b = a + k,
          c = a + ((k + 1) % sides);
        index.push(b, c, b + sides, c, c + sides, b + sides);
      }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", attribute);
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ color: sun, side: THREE.DoubleSide }),
  );
  mesh.frustumCulled = false;
  ride.add(mesh);
  const hand = new THREE.Vector3(0.758, 1.217, 0.263);
  const back = new THREE.Vector3(),
    front = new THREE.Vector3();
  return (rear: THREE.Group, lead: THREE.Group, time: number) => {
    rear.updateMatrix();
    lead.updateMatrix();
    for (let lane = 0; lane < 2; lane++) {
      const sign = lane * 2 - 1;
      back.set(-0.167, 0.02, 0.229 * sign).applyMatrix4(rear.matrix);
      front.set(-0.167, 0.02, 0.229 * sign).applyMatrix4(lead.matrix);
      for (let j = 0; j <= length; j++) {
        const f = (2 * j) / length;
        const t = f >= 1 ? f - 1 : f;
        const a = f >= 1 ? back : hand,
          b = f >= 1 ? front : back;
        const dip = (0.206 + 0.033 * cos(time * 5.274 + lane + 0.695 * f)) * sin(t * PI);
        for (let k = 0; k < sides; k++) {
          const angle = (k * 2 * PI) / sides;
          const i = (lane * (length + 1) + j) * sides + k;
          attribute.setXYZ(
            i,
            lerp(a.x, b.x, t),
            lerp(a.y, b.y, t) - dip + 0.0125 * sin(angle),
            lerp(a.z, b.z, t) + 0.041 * sign * sin(t * PI) + 0.0125 * cos(angle),
          );
        }
      }
    }
    attribute.needsUpdate = true;
  };
}

function stardust() {
  const geo = new THREE.BufferGeometry();
  const rnd = randomStream(245);
  const particles = [];
  for (let i = 0; i < 620; i++) particles.push(rnd(0, 1), rnd(-1, 1), rnd(-1, 1), rnd(0.31, 1));
  geo.setAttribute("trail", new THREE.Float32BufferAttribute(particles, 4));
  geo.setDrawRange(0, particles.length / 4);
  const mat = new THREE.ShaderMaterial({
    uniforms: { moment: { value: 0 }, height: { value: 1000 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 trail;
      varying float strength;
      varying vec3 hue;
      uniform float moment;
      uniform float height;
      void main(){
        float t=fract(trail.x+moment*(.48+.273*trail.w));
        float side=sign(trail.z);
        float wave=sin(t*12.+moment*2.3+side);
        float spread=sqrt(t);
        vec3 p=vec3(-1.115-t*7.8,.185+spread*(.477+wave*.334+trail.y*.564)-.447*t,
          side*.433+spread*trail.z*.386);
        vec4 view=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        float glint=pow(trail.w,8.)*(.5+.5*sin(moment*6.65+trail.y*73.));
        float radius=.067*trail.w+.193*glint;
        gl_PointSize=clamp(height*projectionMatrix[1][1]*radius*(1.-t*.589)/max(1.,-view.z),1.,98.);
        strength=(1.-smoothstep(.38,1.,t))*(.801+.198*cos(moment*5.6+trail.x*29.));
        hue=mix(vec3(1.,.414,.066),vec3(1.,.871,.41),trail.w);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float strength;
      varying vec3 hue;
      void main(){
        vec2 uv=abs(gl_PointCoord-.5);
        float r=length(uv);
        float sparkle=1.16*exp(-12.*r)+.835*exp(-48.*min(uv.x,uv.y)-max(uv.x,uv.y)*5.8);
        gl_FragColor=vec4(hue,strength*sparkle);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.onBeforeRender = (r) => {
    mat.uniforms.height.value = r.domElement.height;
  };
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}
export function nightFlight(scene: THREE.Scene) {
  const ride = new THREE.Group();
  const sleigh = new Toy();
  runners(sleigh);
  const pull = reins(ride);
  sleigh.finish(ride);
  const wave = santa(ride);
  const rear = deer(ride, 2.429, 1.47);
  const lead = deer(ride, 4.127, 0);
  const trail = stardust();
  ride.add(trail);
  ride.visible = false;
  scene.add(ride);
  return (t: number, aspect: number) => {
    ride.visible = t > 2.36 && t < 13.625;
    if (!ride.visible) return;
    const a = 1 - (1 - smooth(2.36, 6.67, t)) ** 1.64;
    const drift = smooth(5.14, 10.817, t);
    const b = smooth(9.171, 13.513, t) ** 1.6;
    const compression = Math.min(1, aspect / 1.28);
    const x = lerp(-18.6, -2.026, a) + drift * 0.604 + 15.36 * b;
    const y = lerp(4.39, 0.613, a) + 0.129 * sin(t * 1.88) + b * 5.716;
    ride.position.set(
      x * compression,
      lerp(1.65, y, compression),
      lerp(-17.22, -8.18, a) + 0.198 * drift - 5.499 * b,
    );
    ride.rotation.set(
      0.043 * sin(t * 2.6),
      -0.549 + 0.476 * a + 0.074 * drift + 0.727 * b,
      -0.099 + 0.134 * a + 0.059 * sin(t * 2.1) + 0.267 * b,
    );
    ride.scale.setScalar(compression);
    wave(t);
    pull(rear(t), lead(t), t);
    trail.material.uniforms.moment.value = t;
  };
}
