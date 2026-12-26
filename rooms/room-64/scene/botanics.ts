import * as T from "three";
import { Painted, TAU, add, scale, unit, cross, mix, rgb, type V3, generator, sin, cos } from "./primitives";
import type { RoomUniforms } from "./assets";

// Each blossom has a folded corolla and a star of stamens. Endpoints are placed along
// the branches rather than distributed in a spherical canopy.
function plum(indoors: boolean, u: RoomUniforms, lowPower: boolean) {
  const rnd = generator(indoors ? 11875 : 9974);
  const range = (a: number, b: number) => a + (b - a) * rnd();
  const m = new Painted();
  const wood = rgb(indoors ? 0x432124 : 0x201a2d),
    twig = rgb(indoors ? 0x763322 : 0x52303a);
  const white = rgb(0xffedda),
    gold = rgb(0xffbd5e);
  const rose = rgb(indoors ? 0xe02d37 : 0xdc4b72),
    light = rgb(indoors ? 0xff9f88 : 0xf798b1);
  const wine = rgb(indoors ? 0x841021 : 0x96183f);
  const petal = (p: V3, normal: V3, r: number, open: number) => {
    const v = unit(cross(normal, [0, 1, 0])),
      w = cross(v, normal);
    const phase = rnd() * TAU;
    const tint = mix(rose, light, rnd() ** 2);
    const bright = mix(tint, white, range(0.1, 0.6));
    const along = (t: number) => add(scale(v, cos(t)), scale(w, sin(t)));
    const center = add(p, scale(normal, r * 0.174));
    for (let i = 0; i < 5; i++) {
      const a = phase + (TAU * i) / 5;
      const pos = (offset: number, amount: number, z: number) =>
        add(p, add(scale(along(a + offset), r * amount * open), scale(normal, z * r)));
      const a1 = pos(-0.574, 0.71, 0.412),
        a2 = pos(-0.241, 1.014, 0.591);
      const b2 = pos(0.211, 1.01, 0.5),
        b1 = pos(0.578, 0.768, 0.31);
      const cut = pos(0, 0.84, 0.48),
        core = pos(0, 0.649, 0.14);
      if (lowPower) {
        m.tri(p, a2, b2, tint, bright, tint);
        continue;
      }
      m.quad(p, a1, a2, core, wine, tint, bright, tint);
      m.tri(core, a2, cut, tint, bright, tint);
      m.tri(core, cut, b2, tint, bright, bright);
      m.quad(p, core, b2, b1, wine, tint, bright, tint);
      const end = pos(0.063, 0.39, 0.53);
      m.tri(p, pos(0.204, 0.32, 0.44), end, gold, gold, white);
      m.tri(
        center,
        add(center, scale(along(a), r * 0.185)),
        add(center, scale(along(a + 1.28), r * 0.185)),
        gold,
        white,
        gold
      );
    }
  };
  function bloom(p: V3, s: number, side: number) {
    const a = rnd() * TAU;
    const axis = unit([sin(a) * 0.78, range(-0.82, 1.08), cos(a) + 0.26]);
    const offset = add(p, scale(axis, 0.41 * s));
    if (rnd() < 0.72) petal(offset, axis, s, rnd() * 0.4 + 0.69);
    else m.pole(p, add(offset, scale(axis, s * 0.64)), s * 0.22, wine, 0.39 * s, 5, light);
    if (rnd() < 0.52) {
      const dir = unit([range(-0.29, 0.65) * side, range(-0.88, 0.69), range(-0.9, 0.9)]);
      const across = cross(dir, [0, 0.75, 0.4]);
      const mid = add(p, scale(dir, s * 1.19));
      const end = add(mid, scale(dir, s * 0.88));
      m.quad(
        p,
        add(mid, scale(across, -s * 0.411)),
        end,
        add(mid, scale(across, s * 0.517)),
        rgb(0x292024),
        rgb(0x7b3924),
        rgb(0x9a5430),
        rgb(0x55502b)
      );
    }
  }
  function limb(line: V3[], width: number, tip: number, depth: number, size: number, side: number) {
    const n = line.length - 1;
    for (let i = 0; i < n; i++) {
      const a = line[i],
        b = line[i + 1];
      const r = width + ((tip - width) * i) / n,
        r2 = width + ((tip - width) * (i + 1)) / n;
      const direction = unit(add(b, scale(a, -1)));
      m.pole(
        add(a, scale(direction, -r * 0.52)),
        add(b, scale(direction, r2 * 0.36)),
        r,
        wood,
        r2,
        depth > 1 ? 9 : 4,
        twig
      );
      if (depth < 2 || i > 1) {
        const count = depth === 0 ? 2 : 3;
        for (let j = 0; j < count; j++) {
          const p = mix(a, b, (j + range(0.21, 0.97)) / count);
          bloom(p, size * range(0.55, 1.22), side);
        }
      }
      if (depth <= 0 || (i === 0 && depth > 1)) continue;
      const k = depth > 1 ? 3 : 1;
      for (let j = 0; j < k; j++) {
        const p = mix(a, b, range(0.16, 1));
        const baseAngle = range(-0.1, 2.74);
        const extent = range(0.14, 0.4) * (depth === 1 ? 0.69 : 1) * (indoors ? 1 : 1.95);
        const v: V3 = [
          side * cos(baseAngle) * extent,
          (sin(baseAngle) - 0.21) * extent,
          range(-0.92, 0.94) * extent,
        ];
        const points: V3[] = [p];
        for (let n = 1; n <= 3; n++) {
          const f = n / 3;
          points.push(
            add(
              p,
              add(scale(v, f), [range(-0.04, 0.04) * extent, f * f * extent * 0.26, range(-0.19, 0.19) * extent])
            )
          );
        }
        limb(points, Math.min(r * 0.75, 0.013), 0.002, depth - 1, size * 0.91, side);
      }
    }
  }
  if (indoors) {
    limb(
      [
        [3.912, 1.424, -0.273],
        [3.847, 1.756, -0.273],
        [3.627, 1.944, -0.337],
        [3.553, 2.156, -0.396],
        [3.323, 2.315, -0.348],
        [3.285, 2.516, -0.362],
        [3.04, 2.622, -0.296],
      ],
      0.029,
      0.005,
      2,
      0.053,
      -1
    );
    limb(
      [
        [3.897, 1.427, -0.28],
        [3.981, 1.75, -0.284],
        [3.933, 2.054, -0.112],
        [4.08, 2.412, 0.01],
        [3.925, 2.74, 0.157],
        [3.883, 3.064, 0.218],
      ],
      0.024,
      0.006,
      2,
      0.048,
      -1
    );
    limb(
      [
        [3.923, 1.433, -0.261],
        [3.768, 1.782, -0.068],
        [3.857, 1.838, 0.282],
        [3.821, 1.948, 0.62],
        [3.791, 1.905, 1.041],
      ],
      0.017,
      0.003,
      2,
      0.052,
      -1
    );
    limb(
      [
        [3.89, 1.427, -0.279],
        [3.925, 1.669, -0.427],
        [3.872, 1.768, -0.639],
        [3.806, 1.821, -0.97],
        [3.758, 2.009, -1.241],
      ],
      0.019,
      0.002,
      1,
      0.046,
      -1
    );
  } else {
    limb(
      [
        [-5.07, -4.25, -6.09],
        [-5.43, -0.86, -6.174],
        [-5.649, 1.369, -6.55],
        [-5.178, 2.559, -6.416],
        [-4.461, 3.16, -6.67],
        [-4.108, 3.24, -6.842],
        [-3.495, 3.32, -6.784],
        [-3.29, 3.691, -7.055],
      ],
      0.229,
      0.024,
      2,
      0.071,
      1
    );
    limb(
      [
        [-5.649, 1.369, -6.55],
        [-5.418, 2.012, -6.49],
        [-5.597, 3.42, -6.44],
        [-5.18, 4.206, -6.746],
        [-4.095, 4.39, -7.147],
        [-3.141, 4.92, -7.367],
      ],
      0.21,
      0.034,
      2,
      0.088,
      1
    );
    limb(
      [
        [-5.649, 1.369, -6.55],
        [-5.661, 2.021, -6.51],
        [-6.704, 2.293, -7.127],
        [-7.641, 3.353, -7.028],
        [-8.73, 3.67, -7.51],
      ],
      0.116,
      0.026,
      2,
      0.097,
      -1
    );
  }
  const tree = new T.Mesh(
    m.geometry(),
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { ...u, indoor: { value: indoors ? 1 : 0 } },
      vertexShader: `
      uniform float clock,indoor,lamps;
      uniform vec3 flash;
      attribute vec3 tint;
      varying vec3 shade;
      void main(){
        vec3 p=position;
        float motion=(1.-indoor)*.025+.004;
        float sway=motion*smoothstep(1.5,3.85,p.y)*sin(p.x*2.+clock*1.4);
        p.x+=sway;p.z+=sway*.77;
        vec3 lamp=mix(vec3(.24,.28,.399),vec3(1.,.915,.79),lamps);
        vec3 color=mix(vec3(.868,.788,.905),lamp,indoor);
        shade=tint*(color+flash*.2);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
      fragmentShader: `varying vec3 shade;void main(){gl_FragColor=vec4(shade,1.);}`,
    })
  );
  tree.name = indoors ? "Winter plum" : "Flowering branches";
  return tree;
}
export function branches(room: T.Group, outside: T.Group, u: RoomUniforms, lowPower: boolean) {
  room.add(plum(true, u, lowPower));
  outside.add(plum(false, u, lowPower));
}
