import * as T from "three";
import { wishes, type Flight } from "./wishes";
import { showOffset } from "./places";
import { PI, TAU, cos, sin, pow, max, abs, add, scale, unit, cross, clamp, smooth, type V3 } from "./primitives";
import type { RoomUniforms } from "./assets";
const V = T.Vector3;
const N = 36;
const SPAN = 1.2;
const toV = (p: V3) => new V(...p);

class KoiModel {
  xyz: number[] = [];
  param: number[] = [];
  triangles: number[] = [];
  surface(code: number, s: number, t: number, fn: (a: number, b: number) => V3) {
    const start = this.xyz.length / 3;
    for (let y = 0; y <= t; y++)
      for (let x = 0; x <= s; x++) {
        this.xyz.push(...fn(x / s, y / t));
        this.param.push(x / s, y / t, code);
        if (x === s || y === t) continue;
        const k = start + y * (s + 1) + x;
        this.triangles.push(k, k + 1, k + s + 1, k + 1, k + s + 2, k + s + 1);
      }
  }
  ellipse(code: number, c: V3, d: V3) {
    this.surface(code, 24, 12, (u, v) => {
      const a = TAU * u,
        b = PI * (v - 0.5);
      return add(c, [d[0] * sin(a) * cos(b), d[1] * sin(b), d[2] * cos(a) * cos(b)]);
    });
  }
  filament(code: number, curve: (u: number) => V3, radius: number) {
    this.surface(code, 20, 6, (u, v) => {
      const p = curve(u);
      const tangent = unit(add(curve(u + 0.001), scale(p, -1)));
      const n = unit(cross(tangent, [0, 1, 0])),
        r = cross(tangent, n);
      return add(p, scale(add(scale(n, sin(v * TAU)), scale(r, cos(v * TAU))), radius * (1 - u * 0.88)));
    });
  }
  build() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.xyz, 3));
    g.setAttribute("design", new T.Float32BufferAttribute(this.param, 3));
    g.setIndex(this.triangles);
    g.computeVertexNormals();
    return g;
  }
}

function model() {
  const m = new KoiModel();
  // Width, depth and center of cross-sections from the snout to the caudal peduncle.
  const sections = [
    [0.009, 0.011, -0.021],
    [0.048, 0.045, -0.013],
    [0.082, 0.078, -0.002],
    [0.103, 0.096, 0.004],
    [0.121, 0.117, 0.009],
    [0.124, 0.127, 0.014],
    [0.118, 0.133, 0.014],
    [0.111, 0.129, 0.012],
    [0.099, 0.117, 0.009],
    [0.084, 0.099, 0.004],
    [0.069, 0.077, 0.001],
    [0.052, 0.058, -0.004],
    [0.038, 0.045, -0.007],
    [0.028, 0.038, -0.009],
    [0.017, 0.031, -0.008],
    [0.001, 0.001, -0.007],
  ] as V3[];
  const shape = new T.CatmullRomCurve3(sections.map(toV), false, "catmullrom", 0.45);
  const profile = (u: number) => shape.getPoint(Math.pow(u, 0.74));
  m.surface(0, 72, 48, (u, v) => {
    const k = profile(u),
      angle = TAU * v;
    const fold = 1 + 0.022 * cos(13 * angle) * smooth(0.64, 1, u);
    return [u * 0.811, k.z + k.y * sin(angle) * fold, k.x * cos(angle) * fold];
  });
  for (const sign of [-1, 1]) {
    // Amber ring, ink pupil and a small corneal reflection.
    const eye: V3 = [0.091, 0.026, sign * 0.095];
    m.ellipse(3, eye, [0.026, 0.026, 0.013]);
    m.ellipse(4, add(eye, [0, 0, sign * 0.007]), [0.0208, 0.0208, 0.011]);
    m.ellipse(5, add(eye, [-0.003, 0.002, sign * 0.012]), [0.0128, 0.013, 0.008]);
    m.ellipse(6, add(eye, [-0.007, 0.007, sign * 0.019]), [0.0038, 0.0042, 0.002]);
    m.filament(
      2,
      (t) => [
        0.012 + 0.107 * t,
        -0.016 - 0.062 * sin(t * PI * 0.737),
        sign * (0.028 + 0.106 * t + 0.015 * sin(t * PI)),
      ],
      0.0036
    );
    m.filament(7, (t) => [0.013 + 0.087 * t, -0.019 - 0.048 * sin(t * PI), sign * (0.022 + 0.079 * t)], 0.0033);
    // Golden line along the gill cover
    m.filament(
      8,
      (t) => {
        const x = 0.126 + 0.042 * sin(t * PI);
        const q = profile(x / 0.811);
        const theta = -1.13 + 2.04 * t;
        return [x, q.z + q.y * sin(theta), sign * (q.x + 0.0013) * cos(theta)];
      },
      0.0031
    );
    // Paired translucent pectoral fans
    m.surface(1, 27, 19, (u, v) => {
      const feather = sin(v * PI);
      const reach = (0.122 + 0.11 * feather + 0.013 * sin(v * PI * 8)) * u;
      return [
        0.184 + 0.085 * v + 0.204 * u + 0.037 * sin(PI * u),
        -0.024 - 0.074 * u + 0.075 * (v - 0.5) + 0.024 * sin(u * PI * 1.48),
        sign * (0.095 + reach - u * u * 0.039),
      ];
    });
    // Pelvic fins
    m.surface(1, 14, 10, (u, v) => [
      0.389 + 0.19 * u + 0.062 * v,
      -0.048 - 0.058 * u - 0.019 * sin(v * PI),
      sign * (0.06 + 0.105 * u * sin(PI * (v * 0.78 + 0.12))),
    ]);
  }
  // Broad forked tail, pleated with fine radial ribs.
  m.surface(1, 40, 52, (u, v) => {
    const t = 2 * v - 1;
    const length = 0.28 + 0.151 * pow(abs(t), 0.7) - 0.049 * pow(abs(t), 4) + 0.011 * sin(v * PI * 8);
    return [
      0.713 + u * length,
      -0.009 + t * (0.029 + 0.149 * pow(u, 1.12)) + 0.048 * sin(u * PI * 1.31) * t,
      0.006 * sin(v * PI * 11) * u + 0.032 * sin(u * PI * 1.41) * t,
    ];
  });
  // Dorsal sail
  m.surface(1, 16, 36, (u, v) => {
    const x = 0.191 + 0.373 * v;
    const h = profile(x / 0.811);
    return [
      x + 0.102 * u,
      h.y + h.z - 0.013 + u * (0.094 * pow(sin(v * PI), 0.35) * (1 - 0.43 * v) + 0.022 * (1 - v)),
      0.006 * u * sin(v * PI * 3),
    ];
  });
  m.ellipse(2, [0.014, -0.021, 0], [0.012, 0.017, 0.039]);
  m.ellipse(8, [0.005, -0.022, 0], [0.003, 0.006, 0.027]);
  return m.build();
}

const fishVertex = /* glsl */ `
  attribute vec3 design;
  uniform mat4 spine[${N}];
  uniform float clock, opacity, variant;
  varying vec3 detail;
  varying vec3 local;
  varying vec3 normalW,pWorld;
  void main(){
    detail=design;
    local=position;
    float n=clamp(position.x*${((N - 1) / SPAN).toFixed(6)},0.,${(N - 1.001).toFixed(3)});
    int i=int(n);
    mat4 bone=spine[i]*(1.-fract(n))+spine[i+1]*fract(n);
    vec3 offset=position;
    if(abs(design.z-1.)<.1){
      float flap=sin(clock*5.14-6.8*position.x+variant*1.68+design.y*.787);
      offset.y+=.045*flap*design.x*smoothstep(.03,.143,abs(position.z));
      offset.z+=.051*design.x*flap*smoothstep(.5,1.,position.x);
    }
    if(abs(design.z-7.)<.15||abs(design.z-2.)<.15)offset.y+=.009*design.x*sin(design.x*7.+clock*5.);
    normalW=normalize(mat3(bone)*normal);
    pWorld=(bone*vec4(0.,offset.yz,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(pWorld,1.);
  }
`;

const fishFragment = /* glsl */ `
  varying vec3 detail,local,normalW,pWorld;
  uniform float opacity,variant,clock;
  float hash(vec2 p) {
    vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
    p3+=dot(p3,p3.yzx+33.33);
    return fract((p3.x+p3.y)*p3.z);
  }
  float field(vec2 p) {
    vec2 q=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(q),hash(q+vec2(1,0)),f.x),mix(hash(q+vec2(0,1)),hash(q+vec2(1)),f.x),f.y);
  }
  float spot(vec2 p,vec2 center,vec2 radii) {
    return 1.-smoothstep(.77,1.,length((p-center)/radii));
  }
  void main(){
    vec3 N=normalize(normalW);
    vec3 V=normalize(cameraPosition-pWorld);
    vec3 L=normalize(vec3(-.18,.8,.51));
    float lit=clamp(.59+dot(N,L)*.42,0.,1.);
    float fresnel=pow(1.-abs(dot(V,N)),2.1);
    float glint=pow(max(0.,dot(normalize(V+L),N)),28.);
    float part=detail.z;
    float alpha=opacity;
    vec3 ruby=vec3(1.,.166,.037);
    vec3 gold=vec3(1.177,.663,.161);
    vec3 pearl=vec3(.992,.923,.892);
    vec3 col=pearl;
    if(part<.5) {
      float a=detail.y*6.2831853;
      vec2 p=vec2(local.x,.127*sin(a));
      vec2 c=p+vec2(field(p*27.),field(p*39.+variant))*.032+field(p*82.)*.008-.017;
      float pigment=spot(c,vec2(.093,.084),vec2(.068,.095));
      pigment+=spot(c,vec2(.247,.093),vec2(.083,.117));
      pigment+=spot(c,vec2(.359,.05),vec2(.066,.07));
      pigment+=spot(c,vec2(.498,.092),vec2(.07,.113));
      pigment+=spot(c,vec2(.618,.092),vec2(.052,.071));
      pigment+=spot(c,vec2(.712,.084),vec2(.043,.079));
      pigment=clamp(pigment,0.,1.);
      vec3 primary=mix(ruby,vec3(1.,.467,.032),variant);
      vec3 fill=mix(pearl,gold,variant*.88);
      col=mix(fill,primary,pigment);
      // Offset rows of overlapping fan-shaped scales that decrease in size towards the tail.
      float tiles=23.+pow(local.x,3.)*7.;
      vec2 q=vec2(local.x*tiles,detail.y*30.);
      q.x+=.5*mod(floor(q.y),2.);
      vec2 f=fract(q)-.5;
      float shell=length(vec2(f.x+.224,f.y*.97));
      float outline=(1.-smoothstep(.008,.058,abs(shell-.491)))*smoothstep(-.32,-.1,f.x);
      float sparkle=pow(max(0.,sin(dot(floor(q),vec2(47.,98.))+clock*2.4)),21.);
      col+=smoothstep(.132,.19,local.x)*(vec3(1.,.714,.32)*outline*.31+vec3(.41,.332,.202)*sparkle*outline);
      col=col*mix(vec3(.65,.47,.49),vec3(1.13,1.04,.971),lit);
      col+=vec3(.87,.61,.27)*(fresnel*.84+glint*.69);
      col+=vec3(.078,.034,.009);
    }else if(part<1.5){
      float veins=pow(.5+.5*cos(detail.y*106.+detail.x*.52),9.);
      float broad=smoothstep(.04,.36,detail.x);
      float edge=1.-smoothstep(.0,.035,min(min(detail.y,1.-detail.y),1.-detail.x));
      col=mix(mix(ruby,gold,variant),vec3(1.,.819,.46),detail.x*.76+veins*.25);
      col+=vec3(.61,.59,.422)*(veins*.5+.61*edge+fresnel*.24);
      col*=.83+.22*lit;
      alpha*=clamp(.819-.45*broad+.41*veins+.47*edge,0.,.99);
    }else if(part<2.5){col=mix(ruby,gold,variant)*.94+gold*.31;}
    else if(part<3.5){col=vec3(.351,.111,.021)+gold*.25;}
    else if(part<4.5){col=gold;}
    else if(part<5.5){col=vec3(.068,.027,.021);}
    else if(part<6.5){col=pearl*1.35;}
    else if(part<7.5){col=gold;}
    else{col=vec3(.621,.213,.037);}
    gl_FragColor=vec4(col,alpha);
  }`;

const redPath: V3[] = [
  [-8.1, -5.1, -15],
  [-5.3, -0.61, -14.1],
  [-3.1, 2.14, -13.64],
  [1.44, 3.65, -12.97],
  [5.07, 3.11, -12.1],
  [6.1, 2.51, -9.26],
  [3.55, 2.034, -6.83],
  [-0.25, 1.786, -6.17],
  [-4.35, 2.67, -7.72],
  [-5.52, 4.13, -10.78],
  [-1.62, 3.97, -14.34],
  [2.54, 2.659, -14.98],
  [4.75, 1.07, -11.91],
  [2.87, 1.772, -8.707],
  [-1.86, 3.21, -9.03],
  [-5.93, 3.69, -13.12],
  [-6.89, 4.628, -17.7],
  [-5.317, 7.46, -26.28],
];
const goldPath: V3[] = [
  [8.25, -5.1, -15],
  [6.08, -1.871, -14.8],
  [3.925, 1.5, -12.16],
  [0.987, 2.08, -11.422],
  [-3.31, 1.55, -10.982],
  [-5.868, 2.39, -9.781],
  [-3.116, 3.925, -8.877],
  [0.663, 4.1, -9.79],
  [4.12, 3.42, -11.383],
  [5.356, 2.41, -13.51],
  [2.54, 1.108, -13.5],
  [-1.136, 1.68, -11.08],
  [-4.595, 2.758, -8.68],
  [-2.469, 3.5, -6.248],
  [1.677, 2.35, -6.31],
  [4.671, 2.794, -8.64],
  [5.76, 4.038, -11.58],
  [2.665, 5.035, -14.75],
  [0.184, 5.324, -17.899],
  [-4.514, 6.561, -22.12],
];

function swimmer(
  parent: T.Group,
  g: T.BufferGeometry,
  u: RoomUniforms,
  { curve, variant, length, duration, start }: Flight
) {
  const size = new V(length, length, length);
  const span = curve.getLength();
  const spine = Array.from({ length: N }, () => new T.Matrix4());
  const opacity = { value: 0 };
  const fish = new T.Mesh(
    g,
    new T.ShaderMaterial({
      vertexShader: fishVertex,
      fragmentShader: fishFragment,
      side: T.DoubleSide,
      transparent: true,
      depthWrite: true,
      forceSinglePass: true,
      uniforms: { ...u, spine: { value: spine }, variant: { value: variant }, opacity },
    })
  );
  fish.renderOrder = 3 + variant;
  fish.frustumCulled = false;
  fish.visible = false;
  fish.name = variant ? "Gold koi" : "Kohaku";
  parent.add(fish);
  const right = new V(),
    up = new V(),
    aft = new V(),
    origin = new V();
  const Y = new V(0, 1, 0);
  const centers = Array.from({ length: N + 2 }, () => new V());
  // Centerline follows arclength, so the fish bends around turns without stretching.
  return (time: number, outside: boolean) => {
    const age = time - start;
    fish.visible = age > 0 && age < 17.9;
    if (!fish.visible) return;
    opacity.value = smooth(0.06, 1.75, age) * (1 - smooth(15.48, 17.53, age));
    const t = clamp(age / duration);
    const shift = outside ? showOffset : 0;
    for (let i = -1; i <= N; i++) {
      const k = (i / (N - 1)) * SPAN;
      const s = clamp(t - (length * k) / span);
      const point = curve.getPointAt(s, centers[i + 1]);
      if (s === 0) point.y -= max(0, length * k - t * span);
      point.z += shift;
      aft.copy(curve.getTangentAt(s)).negate();
      right.crossVectors(aft, Y).normalize();
      const motion = age * 5.72 - 7.94 * k + variant * 1.38;
      const amp = 0.007 + 0.124 * pow(abs(k), 2.17);
      point.addScaledVector(right, amp * length * sin(motion));
      point.y += 0.079 * sin(age * 3.05 - k * 4.08);
    }
    for (let i = 0; i < N; i++) {
      aft
        .copy(centers[i + 2])
        .sub(centers[i])
        .normalize();
      right.crossVectors(aft, Y).normalize();
      right.applyAxisAngle(aft, 0.264 * sin(age * 1.71 - i * 0.08 + variant * 0.753));
      up.crossVectors(right, aft).normalize();
      origin.copy(centers[i + 1]);
      spine[i].makeBasis(aft, up, right).scale(size).setPosition(origin);
    }
  };
}

export const DURATION = 18.9;
export function procession(group: T.Group, u: RoomUniforms) {
  const g = model();
  const paths = [redPath, goldPath].map((points, variant) => {
    const curve = new T.CatmullRomCurve3(points.map(toV), false, "catmullrom", 0.48);
    curve.arcLengthDivisions = 700;
    return {
      curve,
      variant,
      length: variant ? 4.14 : 5.18,
      duration: variant ? 17.03 : 16.92,
      start: 0.17 + variant * 0.739,
    };
  });
  const a = swimmer(group, g, u, paths[0]),
    b = swimmer(group, g, u, paths[1]);
  const trail = wishes(group, paths);
  return (show: number, outside: boolean) => {
    a(show, outside);
    b(show, outside);
    trail(show, outside);
    u.festival.value = smooth(0, 2.18, show) * (1 - smooth(15.67, DURATION, show));
  };
}
