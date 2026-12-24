import * as THREE from "three";
import { seed, tau } from "./craft";

const { sin, cos, PI, abs, sqrt } = Math;
const span = 3.5;

// All the patches of an animal share a buffer and material. The only textured
// patches are the two sides of the ray's disc, packed into a single skin atlas.
type Point = [x: number, y: number, z: number, paint: string, u?: number, v?: number];
class Surface {
  private points: number[] = [];
  private colors: number[] = [];
  private coords: number[] = [];
  private triangles: number[] = [];
  private color = new THREE.Color();

  patch(width: number, height: number, sample: (u: number, v: number) => Point) {
    const stride = width + 1;
    for (let j = 0; j <= height; j++) {
      for (let i = 0; i <= width; i++) {
        const [x, y, z, paint, u = -1, v = -1] = sample(i / width, j / height);
        const n = this.points.length / 3;
        this.points.push(x, y, z);
        this.color.set(paint);
        this.colors.push(this.color.r, this.color.g, this.color.b);
        this.coords.push(u, v);
        if (i && j) this.triangles.push(n - stride - 1, n - stride, n - 1, n - 1, n - stride, n);
      }
    }
  }
  oval(x: number, y: number, z: number, a: number, b: number, c: number, paint: string, steps = 10) {
    this.patch(steps, steps / 2, (u, v) => [
      x + a * cos(tau * u) * sin(PI * v),
      y + b * sin(tau * u) * sin(PI * v),
      z - c * cos(PI * v),
      paint,
    ]);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setIndex(this.triangles);
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.points, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.coords, 2));
    g.computeVertexNormals();
    return g;
  }
}

// Span station, leading edge, trailing edge, half thickness in metres.
const stations = [
  [0, 1.26, -1.48, 0.39],
  [0.26, 1.25, -1.4, 0.375],
  [0.51, 1.2, -1.28, 0.3],
  [0.68, 1.05, -1.14, 0.235],
  [1, 0.88, -0.99, 0.16],
  [1.6, 0.63, -0.88, 0.12],
  [2.25, 0.31, -0.87, 0.086],
  [2.81, 0.01, -0.94, 0.063],
  [3.18, -0.27, -1.02, 0.046],
  [3.39, -0.56, -1.06, 0.027],
  [3.5, -1.065, -1.067, 0.001],
];

function profile(distance: number) {
  const i = Math.max(
    1,
    stations.findIndex((station) => station[0] >= distance),
  );
  const a = stations[i - 1],
    b = stations[i];
  const t = THREE.MathUtils.clamp((distance - a[0]) / (b[0] - a[0]), 0, 1);
  return [1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * t);
}

function skinAtlas() {
  const random = seed(1541);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext("2d")!;
  function dot(x: number, z: number, radius: number, paint: string) {
    c.fillStyle = paint;
    c.beginPath();
    c.arc(x, z, radius, 0, tau);
    c.fill();
  }
  for (const side of [-1, 1]) {
    for (const ventral of [false, true]) {
      c.setTransform((side * 1024) / 7, 0, 0, -160, 512, ventral ? 768 : 256);
      const base = c.createLinearGradient(0, 0, span, 0);
      if (ventral) {
        base.addColorStop(0, "#f1f5ee");
        base.addColorStop(0.3, "#cde6df");
        base.addColorStop(0.58, "#90b8c2");
        base.addColorStop(0.85, "#20455b");
        base.addColorStop(1, "#102132");
      } else {
        base.addColorStop(0, "#0a192c");
        base.addColorStop(0.37, "#153046");
        base.addColorStop(0.72, "#0c2038");
        base.addColorStop(1, "#0e3550");
      }
      c.fillStyle = base;
      c.fillRect(0, -1.6, span, 3.2);

      if (ventral) {
        // Gill slits and the narrow ridges along their edges.
        for (let j = 0; j < 5; j++) {
          const z = 0.76 - j * 0.173,
            a = 0.21 + j * 0.018;
          c.beginPath();
          c.moveTo(a, z);
          c.bezierCurveTo(a + 0.052, z - 0.16, 0.66, z - 0.08, 0.77, z + 0.05);
          c.quadraticCurveTo(0.42, z - 0.047, a, z);
          c.fillStyle = "#102131";
          c.fill();
          c.strokeStyle = "#637a8a";
          c.lineWidth = 0.012;
          c.stroke();
        }
        for (let j = 0; j < 49; j++) {
          const x = random() * 1.14,
            z = -0.12 - random() * 0.8 + x * 0.31;
          dot(x, z, 0.01 + random() ** 3 * 0.044, "#142837");
        }
      } else {
        // Pale epaulettes curling around the dark central chevron.
        const blaze = c.createLinearGradient(0.16, 0.78, 1.45, 0.3);
        blaze.addColorStop(0, "#7699a7");
        blaze.addColorStop(0.5, "#bee3e3");
        blaze.addColorStop(1, "#45748a");
        c.fillStyle = blaze;
        c.beginPath();
        c.moveTo(0.105, 0.76);
        c.bezierCurveTo(0.52, 0.93, 0.7, 0.74, 1.55, 0.48);
        c.bezierCurveTo(1.03, 0.48, 1.24, 0.2, 0.92, -0.12);
        c.bezierCurveTo(0.88, 0.12, 0.59, 0.09, 0.58, 0.4);
        c.quadraticCurveTo(0.45, 0.59, 0.105, 0.76);
        c.fill();
        for (let j = 0; j < 280; j++) {
          const x = random() * 3.05 + 0.16;
          const [front, back] = profile(x);
          const z = back + (front - back) * (0.08 + 0.84 * random());
          dot(x, z, 0.004 + random() ** 4 * 0.028, random() < 0.66 ? "#497991" : "#89c7cb");
        }
      }

      // The leading-edge piping and a spray of luminous pearls taper out at each tip.
      for (let j = 0; j < 280; j++) {
        const x = 0.66 + j * 0.01015;
        const [front, back] = profile(x);
        dot(x, front, 0.026, "#7db4c5");
        dot(x, back, 0.033, "#061e35");
        if (j % 11 === 0) dot(x, back + 0.15 * (front - back), 0.018 + random() * 0.022, "#a2e3df");
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function rayGeometry() {
  const disc = new Surface();
  function slice(x: number, angle: number, side: number): Point {
    const [front, back, radius] = profile(abs(x));
    const s = (1 - cos(angle)) * 0.5;
    const z = front + (back - front) * s;
    const y = radius * (sin(angle) * (1.42 - 0.98 * s) + 0.06 - 0.18 * s);
    return [x, y, z, "#ffffff", x / 7 + 0.5, (1.6 - z) / 6.4 + (side === 1 ? 0 : 0.5)];
  }
  for (const side of [-1, 1]) {
    disc.patch(102, 24, (u, v) => slice((u - 0.5) * 7, (v - (side < 0 ? 1 : 0)) * PI, side));

    // Cephalic fins are rolled, two-toned cones on either side of the mouth.
    disc.patch(16, 16, (u, v) => {
      const theta = tau * v * 0.92 - 0.5 + 0.94 * u;
      const radius = (0.183 - u * 0.099) * (1 - 0.16 * sin(PI * u));
      return [
        side * (0.55 + 0.078 * sin(u * PI) - u * 0.078 + radius * cos(theta)),
        0.058 + 0.095 * sin(PI * 1.68 * u) + radius * sin(theta) * 1.17,
        1.02 + 0.92 * u + 0.11 * u * sin(theta),
        v > 0.61 || v < 0.08 ? "#b9dadb" : "#0f253c",
      ];
    });

    disc.oval(side * 0.586, 0.076, 1.04, 0.148, 0.145, 0.214, "#12283b");
    disc.oval(side * 0.7, 0.085, 1.078, 0.057, 0.072, 0.082, "#768c83");
    disc.oval(side * 0.724, 0.085, 1.081, 0.047, 0.061, 0.061, "#050e1a");
    disc.oval(side * 0.76, 0.114, 1.109, 0.013, 0.016, 0.017, "#ebfff9");

    // Pelvic lobes flanking the root of the tail.
    disc.patch(12, 10, (u, v) => {
      const w = sin(v * PI);
      return [
        side * (0.24 + w * 0.149 * cos(tau * u)),
        -0.054 + w * 0.068 * sin(tau * u),
        -1.11 - v * 0.44,
        "#183344",
      ];
    });
  }
  disc.patch(32, 8, (u, v) => {
    const d = u * 2 - 1;
    const [x, y, z] = slice(0.46 * d, ((v - 0.5) * 0.445 - 0.04) * sqrt(1 - d ** 4), 1);
    return [x, y, z + 0.007, v === 0 ? "#abd1ce" : "#030c18"];
  });
  disc.patch(12, 12, (u, v) => [
    0.074 * sin(tau * u) * (1 - v),
    0.067 + 0.37 * v,
    -1.01 - 0.48 * v + 0.3 * cos(tau * u) * (1 - v) ** 1.56,
    "#0c253b",
  ]);
  return disc.build();
}

function fishGeometry(reef: boolean) {
  const fish = new Surface();
  const fin = reef ? "#ffb20f" : "#e5be54";
  const dark = reef ? "#201f26" : "#16566c";
  const light = reef ? "#fff7c5" : "#91deec";
  fish.patch(reef ? 24 : 14, reef ? 12 : 8, (u, v) => {
    const r = sin(u * PI) ** 0.68;
    const belly = sin(v * tau);
    const paint = reef ? light : belly > 0.5 ? dark : belly < -0.5 ? "#e0ede1" : light;
    return [
      r * 0.092 * cos(v * tau),
      r * (reef ? 0.204 : 0.108) * belly,
      0.47 - u * 0.87,
      paint,
      reef ? u : -1,
      belly * r,
    ];
  });
  fish.patch(4, 8, (u, v) => {
    const h = abs(v - 0.5) * 2;
    return [
      0,
      (v - 0.5) * (0.06 + u * 0.23),
      -0.31 - u * (0.153 + 0.116 * h ** 1.7),
      reef && u === 1 ? "#ff7210" : fin,
    ];
  });
  fish.patch(10, 3, (u, v) => [
    0,
    (reef ? 0.167 : 0.09) * (1 - 0.47 * u * u) + v * (reef ? 0.11 : 0.044) * sin(PI * (0.12 + u * 0.88)),
    0.21 - u * 0.54 - v * (reef ? 0.36 : 0.14) * sin(PI * u),
    reef ? (v === 1 ? "#ff8410" : fin) : dark,
  ]);
  if (reef)
    fish.patch(10, 3, (u, v) => [
      0,
      -0.153 * (1 - 0.53 * u * u) - v * 0.078 * sin(PI * u),
      0.14 - u * 0.5 - v * 0.16 * sin(PI * u),
      fin,
    ]);
  for (const side of [-1, 1]) {
    if (reef) {
      fish.oval(side * 0.064, 0.027, 0.306, 0.016, 0.043, 0.043, "#edc563");
      fish.oval(side * 0.075, 0.027, 0.306, 0.015, 0.034, 0.034, "#0b1930");
      fish.oval(side * 0.089, 0.04, 0.32, 0.005, 0.008, 0.008, "#eeffff", 4);
    } else fish.oval(side * 0.061, 0.027, 0.306, 0.014, 0.03, 0.03, "#081727", 6);
    fish.patch(4, 3, (u, v) => [
      side * (0.078 + u * 0.098),
      (0.025 - v * 0.088) * sin(PI * u) - u * 0.044,
      0.1 - u * 0.2,
      reef && !v ? "#ffef87" : fin,
    ]);
  }
  return fish.build();
}

function material(skin: THREE.Texture, fish = false) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    fog: true,
    defines: fish ? { SCHOOL: 1 } : {},
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      skin: { value: skin },
      clock: { value: 0 },
      bloom: { value: 0 },
    },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 pigment, worldNormal, worldPoint;
      varying vec2 atlas;
      uniform float clock;

      void main() {
        vec3 p = position, n = normal;
        pigment = color;
        atlas = uv;
        #ifdef SCHOOL
          float stroke = sin(clock*8.5 + float(gl_InstanceID)*14.51 + p.z*3.0);
          p.x += 0.13 * stroke * smoothstep(-.1,.55,-p.z);
          p = (instanceMatrix * vec4(p,1.)).xyz;
          n = mat3(instanceMatrix) * n;
          pigment *= instanceColor;
        #else
          // A travelling wave runs down the span and lags along the trailing
          // edge. Tilt the normals by the local slope of the same wave.
          float length = max(0.,abs(p.x)-.5), r = length/3.;
          float wave = clock - 1.9*r + .37*p.z;
          float amplitude = .24 + .32*r;
          float angle = amplitude*sin(wave) + .075*r;
          float slope = angle + r*(.32*sin(wave) - 1.9*amplitude*cos(wave) + .075);
          p.y += length*sin(angle);
          p.x -= sign(p.x)*length*(1.-cos(angle));
          float a = sign(p.x)*slope*smoothstep(0.,.24,length);
          n.xy = mat2(cos(a),sin(a),-sin(a),cos(a))*n.xy;
          n.z -= length*.37*amplitude*cos(wave)*n.y;
        #endif
        worldPoint = (modelMatrix * vec4(p,1.)).xyz;
        worldNormal = normalize(mat3(modelMatrix)*n);
        vec4 mvPosition = viewMatrix * vec4(worldPoint,1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec3 pigment, worldNormal, worldPoint;
      varying vec2 atlas;
      uniform float clock, bloom;
      uniform sampler2D skin;

      void main(){
        vec3 n = normalize(worldNormal) * (gl_FrontFacing ? 1. : -1.);
        vec3 eye = normalize(cameraPosition-worldPoint);
        vec3 sun = normalize(vec3(-.38,1.,-.24));
        vec3 paint = pigment;
        #ifdef SCHOOL
          if(atlas.x>=0.) {
            float u = atlas.x - .06*atlas.y*atlas.y;
            float mask = min(abs(u-.185),abs(u-.486));
            vec3 gold = vec3(1.,.43,.004);
            float wash = smoothstep(.53,.7,u+.19*atlas.y) + .59*smoothstep(.63,1.,abs(atlas.y));
            paint = mix(paint,gold,min(1.,wash));
            paint *= mix(vec3(.018,.036,.08),vec3(1.),smoothstep(.035,.051,mask));
          }
        #else
          if (atlas.x >= 0.) paint *= texture2D(skin, atlas).rgb;
        #endif
        float light = max(0., dot(n,sun));
        float rim = pow(1.-clamp(dot(eye,n),0.,1.),3.);
        float specular = pow(max(dot(n, normalize(eye+sun)),0.),22.);
        vec3 result = paint * (vec3(.45,.62,.73) + .61*light);
        #ifdef SCHOOL
          result += paint*.26 + specular*.42;
        #else
          vec2 q = worldPoint.xz * 3.;
          float caustic = sin(q.x+sin(q.y+clock*.44)) + sin(q.y+cos(q.x+clock*.22));
          float glint = pow(max(0.,1.-abs(caustic)),4.)*light;
          result += vec3(.12,.48,.56)*(.28*glint+.43*rim+.37*specular);
          result += vec3(.08,.62,.81)*bloom*(rim+smoothstep(.2,.66,paint.g));
        #endif
        gl_FragColor = vec4(result,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

type Path = (t: number, out: THREE.Vector3) => THREE.Vector3;

function addRay(
  scene: THREE.Scene,
  geometry: THREE.BufferGeometry,
  atlas: THREE.Texture,
  scale: number,
  path: Path,
  phase: number,
) {
  const paint = material(atlas);
  const ray = new THREE.Mesh(geometry, paint);
  ray.scale.setScalar(scale);
  ray.frustumCulled = false;
  scene.add(ray);

  // A flexible tapered tail follows the ray's past trajectory, so that even
  // a tight bank won't flick the end through the glass.
  const segments = 32;
  const tube = new Surface();
  tube.patch(6, segments, () => [0, 0, 0, "#091e30"]);
  const tail = new THREE.Mesh(
    tube.build(),
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
  const vertices = tail.geometry.getAttribute("position");
  tail.frustumCulled = false;
  scene.add(tail);
  const p = new THREE.Vector3(),
    v = new THREE.Vector3(),
    step = new THREE.Vector3();
  function sample(t: number) {
    path(t, p);
    path(t + 0.03, v)
      .sub(path(t - 0.03, step))
      .normalize();
  }
  return (time: number, bloom: number) => {
    sample(time);
    const beat = phase + (1.31 * time) / sqrt(scale);
    paint.uniforms.clock.value = beat;
    paint.uniforms.bloom.value = bloom;
    ray.position.copy(p);
    const bank = (0.56 + 0.11 * sin(0.46 * time + phase)) * Math.tanh(v.x * 2.5);
    ray.rotation.set(-Math.asin(v.y), Math.atan2(v.x, v.z), bank, "YXZ");
    for (let j = 0; j <= segments; j++) {
      const d = j / segments;
      if (j) sample(time - d * 5.4 * scale);
      p.addScaledVector(v, -(1.23 + d * 0.66) * scale);
      const sway = 0.17 * d * sin(beat - d * 5);
      const r = (0.009 + 0.059 * (1 - d) ** 3) * scale;
      for (let i = 0; i <= 6; i++) {
        const offset = cos((tau * i) / 6) * r + sway * scale;
        vertices.setXYZ(
          j * 7 + i,
          p.x + v.z * offset,
          p.y + r * sin((tau * i) / 6) - (0.05 + 0.22 * d) * scale,
          p.z - v.x * offset,
        );
      }
    }
    vertices.needsUpdate = true;
  };
}

function addSchool(
  scene: THREE.Scene,
  geo: THREE.BufferGeometry,
  paint: THREE.ShaderMaterial,
  count: number,
  y: number,
  z: number,
  start: number,
  speed: number,
  size: number,
  spread: number,
  side = false,
) {
  const fish = new THREE.InstancedMesh(geo, paint, count);
  fish.frustumCulled = false;
  fish.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (side) {
    fish.rotation.y = -PI / 2;
    fish.position.z = 0.6;
  }
  scene.add(fish);
  const near = z > -6;
  const radius = side ? 5.3 : near ? 7.3 : 13;
  const depthRadius = side ? 0.75 : near ? 0.22 : 3;
  const random = seed(count * 231);
  const temp = new THREE.Object3D();
  const school = Array.from({ length: count }, (_, i) => {
    fish.setColorAt(i, new THREE.Color().setScalar(0.66 + 0.56 * random()));
    return {
      offset: (random() - 0.5) * spread,
      lift: (random() - 0.5) * 1.44,
      depth: random() * 2,
      length: size * (0.63 + 0.52 * random()),
      phase: random() * tau,
    };
  });
  return (time: number) => {
    for (let i = 0; i < count; i++) {
      const f = school[i];
      const angle = start + time * speed + f.offset;
      const bob = f.phase + time * 1.1;
      const x = radius * sin(angle) + 0.16 * cos(bob);
      const depth = f.depth * (side ? 0.6 : near ? 0.15 : 1) + depthRadius * (1 - cos(angle));
      const rise = side ? 0 : 0.85 * Math.exp(-0.42 * (Math.abs(x) - 5.4) ** 2);
      temp.position.set(x, y + f.lift + rise + 0.42 * sin(angle * 7) + 0.18 * sin(bob), z - depth);
      const heading = Math.atan2(radius * cos(angle) * speed, -depthRadius * sin(angle) * speed);
      temp.rotation.set(0.18 * cos(bob), heading, 0.25 * sin(bob), "YXZ");
      temp.scale.setScalar(f.length);
      temp.updateMatrix();
      fish.setMatrixAt(i, temp.matrix);
    }
    fish.instanceMatrix.needsUpdate = true;
  };
}

export function createMarine(scene: THREE.Scene) {
  const texture = skinAtlas();
  const disc = rayGeometry();
  const giant = addRay(
    scene,
    disc,
    texture,
    1,
    (t, p) => {
      const a = 0.093 * t - 0.137;
      return p.set(
        -4.84 * sin(a),
        3.51 + 0.13 * sin(a * 4) - 0.4 * cos(a * 2),
        -10.94 + 2.26 * sin(a * 2 + 0.86),
      );
    },
    3.85,
  );
  const companion = addRay(
    scene,
    disc,
    texture,
    0.62,
    (t, p) => {
      const a = 0.086 * t - 1.04;
      return p.set(-8.9 * sin(a), 6.58 + 0.74 * sin(2 * a), -20.4 + 2.4 * cos(a));
    },
    0.24,
  );

  const reef = fishGeometry(true),
    shoal = fishGeometry(false);
  const fishPaint = material(texture, true);
  const schools = [
    addSchool(scene, reef, fishPaint, 11, 2.32, -4.66, -0.545, -0.066, 0.38, 0.44),
    addSchool(scene, shoal, fishPaint, 29, 3.4, -15.3, 0.82, -0.059, 0.44, 0.41),
    addSchool(scene, reef, fishPaint, 9, 2.27, -4.72, 1.03, -0.085, 0.31, 0.44),
    addSchool(scene, shoal, fishPaint, 47, 5.61, -24, -0.84, 0.043, 0.48, 0.66),
    addSchool(scene, shoal, fishPaint, 23, 3.2, -24.7, -0.39, -0.047, 0.39, 0.46),
    addSchool(scene, shoal, fishPaint, 21, 2.74, -8.1, 0.04, 0.11, 0.33, 0.74, true),
  ];
  return (time: number, surprise: number) => {
    const bloom = surprise < 0 ? 0 : sin((PI * surprise) / 16) ** 2;
    giant(time, bloom);
    companion(time, bloom);
    fishPaint.uniforms.clock.value = time;
    for (const school of schools) school(time);
  };
}
