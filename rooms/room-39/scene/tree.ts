import * as T from "three";

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const tau = Math.PI * 2;
const radial = (a: number, r: number, y: number) => v(r * Math.sin(a), y, r * Math.cos(a));
const radius = (y: number) => 1.025 * Math.pow(Math.max(0.005, (3.27 - y) / 2.96), 0.845);

// Paint a single fir spray, including the individual needles. Its mipmaps also
// stand in for several thousand very small branches when seen across the room.
function fir(random: () => number) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 896;
  const ctx = canvas.getContext("2d")!;
  ctx.lineCap = "round";
  function stroke(x: number, y: number, X: number, Y: number, width: number, c: string) {
    ctx.strokeStyle = c;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(X, Y);
    ctx.stroke();
  }
  function twig(x: number, y: number, dx: number, dy: number, size: number) {
    const len = Math.hypot(dx, dy),
      ux = dx / len,
      uy = dy / len;
    stroke(x, y, x + dx, y + dy, size * 8, "#343b21");
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < len; i += 6.4) {
        const d = i / len;
        const tint = (pass ? 0.87 : 0.51) + 0.29 * d + 0.47 * random();
        for (const sign of [-1, 1]) {
          const width = size * (35 + random() * 30) * (1 - 0.71 * d ** 3) * sign * (pass ? 0.72 : 1);
          const advance = size * (25 + random() * 39);
          const X = x + ux * i,
            Y = y + uy * i;
          const color = `rgb(${55 * tint},${95 * tint},${70 * tint})`;
          stroke(
            X,
            Y,
            X + ux * advance - uy * width,
            Y + uy * advance + ux * width,
            size * (1.7 + 3.2 * random()),
            color,
          );
        }
      }
    }
  }
  stroke(320, 896, 320, 76, 24, "#48311c");
  for (let i = 0; i < 13; i++) {
    const t = i / 13;
    for (const side of [-1, 1]) {
      twig(
        320,
        865 - 648 * t + (random() - 0.5) * 60,
        side * (208 - 123 * t ** 2 + random() * 26),
        -98 - random() * 86,
        1.22 - 0.33 * t,
      );
    }
  }
  twig(320, 875, 0, -791, 1.26);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

function foliage(random: () => number, lights: T.Vector3[], hooks: T.Vector3[], ornaments: T.Sphere[]) {
  const points: number[] = [],
    normals: number[] = [],
    colors: number[] = [];
  const uvs: number[] = [],
    indices: number[] = [];
  function branch(base: T.Vector3, tip: T.Vector3, width: number, tilt: number, sag: number, depth: number) {
    const delta = tip.clone().sub(base);
    const right = v(delta.z, 0, -delta.x).normalize();
    right.applyAxisAngle(delta.clone().normalize(), tilt).multiplyScalar(width / 2);
    const normal = delta.clone().cross(right).normalize();
    const tint = (0.69 + random() * 0.61) * depth;
    const segments = depth === 1 ? 5 : 2;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const p = base.clone().lerp(tip, t);
      p.y -= 4 * sag * t * (1 - t);
      const green = tint * (0.48 + 0.67 * t);
      for (const side of [-1, 1]) {
        const vert = p.clone().addScaledVector(right, side);
        // Bend sprays back under the hanging ornaments instead of allowing
        // needle tips to poke through their glossy fronts.
        if (vert.lengthSq() > 0.06) {
          for (const bauble of ornaments) {
            const d = bauble.center.distanceToSquared(vert);
            const r = bauble.radius + 0.041;
            if (d >= r * r) continue;
            const inset = 1 - (0.131 * (1 - d / (r * r))) / Math.max(0.2, Math.hypot(vert.x, vert.z));
            vert.x *= inset;
            vert.z *= inset;
          }
        }
        const idx = points.length / 3;
        points.push(vert.x, vert.y, vert.z);
        normals.push(normal.x, normal.y, normal.z);
        uvs.push((side + 1) / 2, t);
        // Bake local warm spill from the string of lights into the vertices.
        let amber = 0;
        for (const bulb of lights) {
          const d = bulb.distanceToSquared(vert);
          if (d < 0.031) amber += (1 - d / 0.031) ** 3;
        }
        colors.push(green + 2.85 * amber, green + 0.52 * amber, green * 0.91 + 0.05 * amber);
        if (side === 1 && s) indices.push(idx - 3, idx - 1, idx - 2, idx - 2, idx - 1, idx);
      }
    }
  }
  // Whorls of spreading boughs with alternating secondary shoots. The ends
  // turn upwards, leaving the silhouette irregular from every angle.
  for (let tier = 0; tier < 15; tier++) {
    const y = 0.38 + tier * 0.184;
    const r = radius(y);
    const n = Math.round(6 + 9 * r);
    for (let i = 0; i < n; i++) {
      const a = tier * 2.4 + ((i + random() * 0.33) * tau) / n;
      const length = r * (0.85 + 0.335 * random());
      const w = 0.18 + 0.325 * r;
      const sag = 0.032 + 0.095 * length;
      const base = radial(a, 0.01, y + 0.34 * length - 0.04);
      const tip = radial(a, length, y + (random() - 0.5) * 0.198);
      branch(base, tip, w, random() * 0.56 - 0.28, sag, 1);
      branch(base, tip, w * 0.64, 1.25 + 0.65 * random(), sag, 1);
      const count = Math.round(3 + r * 6);
      for (let j = 0; j < count; j++) {
        const t = 0.18 + (0.75 * j) / count;
        const mid = base.clone().lerp(tip, t);
        mid.y -= 4 * sag * t * (1 - t);
        for (const side of [-1, 1]) {
          const angle = a + side * (0.47 + random() * 0.68);
          const len = w * (0.51 + random() * 0.18) * (1.18 - 0.64 * t);
          const h = (0.14 + random() * 0.75) * len;
          const end = mid.clone().add(radial(angle, len, h));
          branch(mid, end, len * (0.7 + random() * 0.33), side * (0.4 + random() * 1.33), h * 0.27, 0.93);
        }
      }
    }
  }
  for (let i = 0; i < 11; i++) {
    branch(v(0, 2.97, 0), radial(i * 2.4, 0.03 + 0.013 * i, 3.308 - 0.013 * i), 0.155, i, 0.01, 0.94);
  }
  for (const p of hooks) {
    const a = Math.atan2(p.x, p.z);
    const base = p.clone().add(radial(a, -0.205, 0.017));
    const tip = p.clone().add(radial(a, 0.047, 0.028));
    branch(base, tip, 0.155, 0.18, 0.023, 0.89);
    branch(base, tip, 0.133, -1.27, 0.023, 0.94);
  }
  const geo = new T.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geo.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  return new T.Mesh(
    geo,
    new T.MeshLambertMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      map: fir(random),
      alphaTest: 0.41,
      emissive: 0x03100a,
    }),
  );
}

// A strip of tiny lights and a handful of glints, all rendered in one pass.
function fairyLights(lamps: T.Vector3[], random: () => number) {
  const time = { value: 0 },
    magic = { value: 0 };
  const mat = new T.ShaderMaterial({
    uniforms: { time, magic },
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    vertexShader: `
      uniform float time, magic;
      attribute vec3 center;
      attribute vec3 settings;
      varying vec2 xy;
      varying vec3 tint;
      varying float gleam, topper;
      void main() {
        float phase = settings.z + time * (1.4 + settings.x);
        float flash = pow(.5 + .5 * sin(phase), 14.);
        gleam = flash * settings.y;
        topper = float(settings.x > .5);
        xy = position.xy;
        vec4 p = modelViewMatrix * vec4(center, 1.);
        p.z += .012;
        p.xy += xy * settings.x * (.95 + .06 * sin(phase) + magic * .16);
        gl_Position = projectionMatrix * p;
        vec3 hue = mix(vec3(1.,.46,.11), vec3(1.,.82,.44), .5+.5*sin(phase*.45));
        tint = hue * (.77 + .17*sin(phase) + .28*gleam + .54*magic);
      }
    `,
    fragmentShader: `
      varying vec2 xy;
      varying vec3 tint;
      varying float gleam, topper;
      void main() {
        float r = length(xy);
        float haze = pow(max(1.-r,0.), 2.) / (1. + 26. * r * r);
        float rays = exp(-abs(xy.x*xy.y)*570.) * pow(max(1.-r,0.), 4.);
        float core = 1. - smoothstep(.06,.114,r);
        float glow = .72*haze + 1.45*core + 2.5*gleam*rays;
        gl_FragColor = vec4(tint * mix(glow, .70*haze, topper) + vec3(.51 * core * (1.-topper)), 1.);
      }
    `,
  });
  const geo = new T.InstancedBufferGeometry();
  const quad = new T.PlaneGeometry(2, 2);
  geo.index = quad.index;
  geo.setAttribute("position", quad.attributes.position);
  const coords: number[] = [],
    settings: number[] = [];
  for (const p of lamps) {
    coords.push(p.x, p.y, p.z);
    settings.push(0.118 + 0.107 * random(), random() ** 2, random() * tau);
  }
  coords.push(0, 3.415, 0.11);
  settings.push(0.68, 0, 0);
  geo.setAttribute("center", new T.InstancedBufferAttribute(new Float32Array(coords), 3));
  geo.setAttribute("settings", new T.InstancedBufferAttribute(new Float32Array(settings), 3));
  geo.instanceCount = lamps.length + 1;
  const mesh = new T.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return { mesh, time, magic };
}

// Painted reflections in the blown glass. A bright window, the hearth and a
// dark waist between them make the convex surface legible at small sizes.
function lacquer() {
  return new T.ShaderMaterial({
    vertexShader: `
      varying vec3 normalW, sight, base;
      varying vec2 coord;
      void main() {
        mat4 world = modelMatrix * instanceMatrix;
        vec4 p = world * vec4(position, 1.);
        sight = cameraPosition - p.xyz;
        normalW = mat3(world) * normal;
        base = instanceColor;
        coord = uv;
        gl_Position = projectionMatrix * viewMatrix * p;
      }
    `,
    fragmentShader: `
      varying vec3 normalW, sight, base;
      varying vec2 coord;
      void main() {
        vec3 n = normalize(normalW);
        vec3 cam = normalize(sight);
        vec3 r = reflect(-cam,n);
        float rim = pow(1.-max(0.,dot(n,cam)), 3.);
        float high = dot(r, normalize(vec3(.62,.74,.28)));
        float low = dot(r, normalize(vec3(-.52,.4,-.61)));
        vec3 paint = base;
        if (base.b < .01 && base.g > .01) {
          float bands = abs(coord.y - .5);
          float gilt = 1. - smoothstep(.008,.014,abs(bands-.093));
          vec2 tile = abs(vec2(fract(12.*coord.x)-.5,6.*bands));
          float diamond = (tile.x + tile.y)*.74 + 2.5*min(tile.x,tile.y);
          gilt += 1.-smoothstep(.18,.27,diamond);
          paint = mix(paint,vec3(1.,.58,.08),gilt);
        }
        vec3 light = vec3(.13 + .76*smoothstep(-.2,.92,r.y) + .41*(1.-smoothstep(-.92,-.2,r.y)));
        light += vec3(.6,.32,.17) * max(n.x*.65+n.y*.48,0.);
        vec3 reflected = .14*vec3(.62,.74,1.) * smoothstep(.4,.86,r.y);
        reflected += vec3(1.,.9,.68) * (.34*pow(max(high,0.),9.) + 2.7*pow(max(high,0.),73.));
        reflected += vec3(1.,.68,.23) * (1.14*pow(max(low,0.),85.)+.48*rim);
        float window = smoothstep(.96,.98, dot(r, normalize(vec3(-.33,.78,.41))));
        reflected += vec3(.88,.98,1.)*window;
        gl_FragColor = vec4(paint*light + reflected, 1.);
        #include <colorspace_fragment>
      }
    `,
  });
}

function star() {
  const pos: number[] = [],
    color: number[] = [];
  function tri(a: T.Vector3, b: T.Vector3, c: T.Vector3, hex: number) {
    const rgb = new T.Color(hex);
    for (const pt of [a, b, c]) {
      pos.push(pt.x, pt.y, pt.z);
      color.push(rgb.r, rgb.g, rgb.b);
    }
  }
  for (const side of [-1, 1]) {
    const center = v(0, 0, 0.085 * side);
    for (let i = 0; i < 10; i++) {
      const edge = (k: number) => {
        const r = k % 2 ? 0.115 : 0.242;
        return v(r * Math.sin((k * tau) / 10), r * Math.cos((k * tau) / 10), 0);
      };
      const a = edge(i),
        b = edge(i + 1);
      const A = a.clone().multiplyScalar(0.87),
        B = b.clone().multiplyScalar(0.87);
      A.z = B.z = 0.018 * side;
      tri(a, b, A, i % 2 ? 0xb96116 : 0xffbf3f);
      tri(A, B, b, i % 2 ? 0xd58b37 : 0xffdf81);
      tri(center, A, B, i % 2 ? 0xffb637 : 0xfff3b0);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(color, 3));
  const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }));
  mesh.position.y = 3.408;
  mesh.rotation.y = 0.22;
  return mesh;
}

export function makeTree() {
  const group = new T.Group();
  let seed = 4321;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  const brass = new T.MeshPhongMaterial({ color: 0xc0853e, specular: 0xffdf7e, shininess: 30 });
  const stand = new T.Mesh(
    new T.LatheGeometry(
      [
        [0.29, 0],
        [0.3, 0.028],
        [0.3, 0.05],
        [0.28, 0.057],
        [0.31, 0.22],
        [0.33, 0.25],
        [0.33, 0.28],
        [0.32, 0.29],
        [0.005, 0.29],
      ].map(([x, y]) => new T.Vector2(x, y)),
      36,
    ),
    brass,
  );
  const bark = new T.Mesh(
    new T.CylinderGeometry(0.014, 0.073, 3.07, 12),
    new T.MeshLambertMaterial({ color: 0x39231d }),
  );
  bark.position.y = 1.82;
  group.add(stand, bark);

  const lights: T.Vector3[] = [];
  for (let i = 0; i < 410; i++) {
    const y = 0.355 + (i / 410) ** 1.53 * 2.85;
    const a = y * 19.3 + random() * 0.054;
    lights.push(
      radial(
        a,
        radius(y) * (0.937 + 0.071 * random()) + 0.014,
        y + 0.077 * Math.sin(3 * a) + 0.041 * random(),
      ),
    );
  }
  const glow = fairyLights(lights, random);
  const foliageSeed = seed;
  const wire = new T.Mesh(
    new T.TubeGeometry(
      new T.CatmullRomCurve3(lights.map((p) => v(p.x * 0.992, p.y, p.z * 0.992))),
      520,
      0.002,
      3,
    ),
    new T.MeshLambertMaterial({ color: 0x574e2d }),
  );
  group.add(wire, star(), glow.mesh);

  // The bead chain hangs in shallow swags between the tips of the boughs.
  const chain: T.Vector3[] = [];
  for (let i = 0; i <= 320; i++) {
    const t = i / 320;
    const a = t * 4.4 * tau;
    const y = 0.57 + 2.53 * t + (0.092 - 0.056 * t) * Math.cos(5 * a + 1.62 * t);
    chain.push(radial(a, radius(y) * 0.978 + 0.011 + 0.017 * Math.cos(5 * a), y));
  }
  const curve = new T.CatmullRomCurve3(chain);
  const beading = curve.getSpacedPoints(Math.floor(curve.getLength() / 0.041));
  const gold = new T.MeshPhongMaterial({
    color: 0xfcc655,
    emissive: 0x774003,
    specular: 0xffed99,
    shininess: 20,
  });
  const beads = new T.InstancedMesh(new T.IcosahedronGeometry(0.0125), gold, beading.length);
  const dummy = new T.Object3D();
  beading.forEach((p, i) => {
    dummy.position.copy(p);
    dummy.scale.setScalar(i % 5 === 0 ? 1.46 : 1);
    dummy.updateMatrix();
    beads.setMatrixAt(i, dummy.matrix);
  });
  group.add(beads, new T.Mesh(new T.TubeGeometry(curve, 300, 0.0032, 4), brass));

  const palette = [0xd80224, 0xffce6a, 0xd8210c, 0xffe6b1, 0x9a0520, 0xe3210e, 0xee1c29];
  const enamel = lacquer();
  const ornaments = new T.InstancedMesh(new T.SphereGeometry(1, 17, 12), enamel, 76);
  const finials = new T.InstancedMesh(
    new T.LatheGeometry(
      [
        [0, -1.37],
        [0.075, -1.1],
        [0.16, -0.8],
        [0.31, -0.55],
        [0.18, -0.42],
        [0.23, -0.31],
        [0.54, -0.13],
        [0.65, 0.07],
        [0.65, 0.28],
        [0.54, 0.47],
        [0.22, 0.69],
        [0.18, 0.9],
        [0, 0.95],
      ].map(([x, y]) => new T.Vector2(x, y)),
      16,
    ),
    enamel,
    19,
  );
  const count = ornaments.count + finials.count;
  const caps = new T.InstancedMesh(new T.CylinderGeometry(0.17, 0.2, 0.22, 8), gold, count);
  const hooks = new T.InstancedMesh(new T.CylinderGeometry(0.002, 0.002, 0.1, 4), brass, count);
  const anchors: T.Vector3[] = [];
  const placed: T.Sphere[] = [];
  let ball = 0,
    drop = 0;
  for (let i = 0; i < count; i++) {
    const y = 0.375 + 2.67 * (i / count) ** 1.48;
    const size = (0.79 + radius(y) * 0.43) * (0.039 + random() * 0.057);
    const sphere = new T.Sphere(v(), size);
    let a = 0;
    for (let tries = 0; tries < 30; tries++) {
      a = i * 2.4 + random() * 0.77;
      const h = y + 0.15 * (random() - 0.5);
      sphere.center.copy(radial(a, radius(h) + size * 0.28, h));
      if (placed.some((other) => other.distanceToPoint(sphere.center) < size + 0.037)) continue;
      if (beading.some((p) => sphere.distanceToPoint(p) < 0.021)) continue;
      break;
    }
    placed.push(sphere);
    dummy.position.copy(sphere.center);
    dummy.scale.setScalar(size);
    dummy.updateMatrix();
    if (i % 5 === 3) {
      finials.setMatrixAt(drop, dummy.matrix);
      finials.setColorAt(drop++, new T.Color(0xffbb52));
    } else {
      ornaments.setMatrixAt(ball, dummy.matrix);
      ornaments.setColorAt(ball++, new T.Color(palette[Math.floor(random() * palette.length)]));
    }
    dummy.position.y += size * 1.06;
    dummy.updateMatrix();
    caps.setMatrixAt(i, dummy.matrix);
    dummy.scale.setScalar(1);
    dummy.rotation.set(-Math.cos(a) * 0.41, 0, Math.sin(a) * 0.41);
    dummy.position.y += size * 0.11 + 0.045;
    dummy.position.addScaledVector(radial(a, 1, 0), -0.02);
    dummy.updateMatrix();
    hooks.setMatrixAt(i, dummy.matrix);
    anchors.push(dummy.position.clone().add(radial(a, -0.02, 0.045)));
    dummy.rotation.set(0, 0, 0);
  }
  seed = foliageSeed;
  group.add(ornaments, finials, caps, hooks, foliage(random, lights, anchors, placed));

  return {
    group,
    update(timeInSeconds: number, surprise: number) {
      glow.time.value = timeInSeconds;
      glow.magic.value = surprise;
    },
  };
}
