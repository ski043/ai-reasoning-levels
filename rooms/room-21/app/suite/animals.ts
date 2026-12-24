import * as THREE from "three";
import type { SuiteUniforms } from "./interior";
import { waterShader } from "./water";

const { PI, sin, cos, abs, pow, max, min, exp } = Math;
const tau = 2 * PI;
type XYZ = [number, number, number];
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const clamp = (x: number) => max(0, min(1, x));

export class Skin {
  private positions: number[] = [];
  private types: number[] = [];
  private indices: number[] = [];
  private coords: number[] = [];
  private seams: [number, number][] = [];

  patch(
    kind: number,
    m: number,
    n: number,
    fn: (u: number, v: number) => THREE.Vector3,
    seam = false,
    flip = false,
  ) {
    const start = this.types.length;
    for (let i = 0; i <= m; i++) {
      for (let j = 0; j <= n; j++) {
        const p = fn(i / m, j / n);
        this.positions.push(p.x, p.y, p.z);
        this.types.push(kind);
        this.coords.push(i / m, j / n);
        const a = start + i * (n + 1) + j;
        if (seam && j === 0) this.seams.push([a, a + n]);
        if (i < m && j < n) {
          const b = a + n + 1;
          if (flip) this.indices.push(a, a + 1, b, b, a + 1, b + 1);
          else this.indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
  }

  oval(kind: number, [x, y, z]: XYZ, [w, h, d]: XYZ, count = 18) {
    this.patch(
      kind,
      10,
      count,
      (u, v) => {
        const angle = (u - 0.5) * (PI - 0.0001);
        return vec(
          x + w * sin(angle),
          y + h * cos(angle) * sin(v * tau),
          z + d * cos(angle) * cos(v * tau),
        );
      },
      true,
    );
  }

  blade(kind: number, front: XYZ[], back: XYZ[], depth: XYZ, m = 23) {
    const curve = (points: XYZ[]) => new THREE.CatmullRomCurve3(points.map((p) => vec(...p)));
    const a = curve(front),
      b = curve(back);
    // A rounded leading edge tapering to a narrow, swept trailing edge.
    this.patch(
      kind,
      m,
      18,
      (u, v) => {
        const k = 0.5 - 0.5 * cos(v * tau);
        const p = a.getPoint(u).lerp(b.getPoint(u), k);
        return p.addScaledVector(vec(...depth), sin(v * tau) * (1 - 0.62 * k) * (0.99 - 0.95 * u ** 1.8));
      },
      true,
    );
  }

  geometry() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute("kind", new THREE.Float32BufferAttribute(this.types, 1));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(this.coords, 2));
    geo.setIndex(this.indices);
    geo.computeVertexNormals();
    const normal = geo.getAttribute("normal");
    for (const [a, b] of this.seams) {
      const n = vec(
        normal.getX(a) + normal.getX(b),
        normal.getY(a) + normal.getY(b),
        normal.getZ(a) + normal.getZ(b),
      ).normalize();
      normal.setXYZ(a, n.x, n.y, n.z);
      normal.setXYZ(b, n.x, n.y, n.z);
    }
    return geo;
  }
}

function sharkGeometry() {
  const mesh = new Skin();
  // Longitudinal stations measured from the open snout. The three radii
  // describe a broad flattened head and a progressively taller tail stock.
  const stations = [
    // x, half-width, dorsal, ventral, centre
    [0, 0.691, 0.094, 0.091, -0.004],
    [0.034, 0.758, 0.146, 0.132, 0],
    [0.161, 0.836, 0.252, 0.217, 0],
    [0.39, 0.923, 0.343, 0.278, 0.008],
    [0.711, 0.977, 0.438, 0.366, 0.019],
    [1.17, 1.014, 0.572, 0.482, 0.022],
    [1.66, 1.005, 0.67, 0.573, 0.018],
    [2.19, 0.939, 0.726, 0.62, 0.023],
    [2.77, 0.82, 0.751, 0.603, 0.027],
    [3.45, 0.694, 0.686, 0.55, 0.017],
    [4.05, 0.573, 0.608, 0.489, 0.019],
    [4.7, 0.425, 0.497, 0.372, 0.02],
    [5.41, 0.309, 0.36, 0.279, 0.017],
    [5.95, 0.203, 0.258, 0.19, 0.011],
    [6.47, 0.123, 0.174, 0.152, 0.026],
    [6.86, 0.085, 0.137, 0.126, 0.029],
    [7.17, 0.026, 0.085, 0.067, 0.047],
  ];
  function section(u: number) {
    const t = clamp(u) * (stations.length - 1),
      i = min(stations.length - 2, Math.floor(t)),
      k = t - i;
    const [a, b, c, d] = [
      stations[max(i - 1, 0)],
      stations[i],
      stations[i + 1],
      stations[min(i + 2, stations.length - 1)],
    ];
    return b.map(
      (x, j) =>
        x +
        0.5 *
          k *
          (c[j] - a[j] + k * (2 * a[j] - 5 * x + 4 * c[j] - d[j] + k * (3 * (x - c[j]) + d[j] - a[j]))),
    );
  }
  function body(u: number, a: number) {
    const [x, r, top, bottom, y] = section(u);
    const z = cos(a),
      h = sin(a),
      face = exp(-1.9 * x);
    const ridge =
      (exp(-pow((h - 0.18) * 39, 2)) +
        0.83 * exp(-pow((h - 0.45) * 48, 2)) +
        0.75 * exp(-pow((h - 0.67) * 42, 2))) *
      clamp((x - 1.28) * 1.5) *
      clamp((6.56 - x) * 1.19);
    return vec(
      x + 0.211 * z * z * face,
      y + (h > 0 ? top : bottom) * h + 0.028 * face * z * z,
      z * (r + 0.031 * ridge),
    );
  }
  mesh.patch(0, 94, 96, (u, v) => body(u, v * tau), true);
  mesh.patch(
    1,
    6,
    66,
    (u, v) => {
      const p = body(0, v * tau);
      return vec(p.x + 0.075 * u, p.y * (1 - u), p.z * (1 - u));
    },
    true,
  );
  mesh.patch(
    2,
    4,
    72,
    (u, v) => {
      const p = body(0.039 * u, v * tau);
      return p.add(vec(-0.008, 0.013 * sin(v * tau), 0.014 * cos(v * tau)));
    },
    true,
  );

  for (const s of [-1, 1]) {
    mesh.oval(3, [0.618, 0.079, 0.917 * s], [0.093, 0.071, 0.034]);
    mesh.oval(4, [0.608, 0.08, 0.937 * s], [0.055, 0.055, 0.031]);
    mesh.oval(5, [0.597, 0.082, 0.955 * s], [0.034, 0.037, 0.026]);
    mesh.oval(6, [0.586, 0.097, 0.977 * s], [0.01, 0.011, 0.009], 10);
    // Five gill slits, following the changing cross-section of the animal.
    for (let i = 0; i < 5; i++) {
      mesh.patch(7, 16, 4, (u, v) => {
        const t = (4.18 + i * 0.525) / 16;
        const h = sin(u * PI);
        const angle = (u - 0.49) * (0.89 - i * 0.034);
        const p = body(t + 0.0092 * h + 0.0023 * (v - 0.5) * h, angle);
        p.z = (p.z + 0.006 + 0.009 * sin(PI * v) * h) * s;
        return p;
      });
    }
    mesh.blade(
      9,
      [
        [1.973, -0.144, 0.781 * s],
        [2.193, -0.316, 1.226 * s],
        [2.678, -0.603, 1.79 * s],
        [3.216, -0.796, 2.136 * s],
        [3.75, -0.879, 2.38 * s],
      ],
      [
        [3.117, -0.127, 0.621 * s],
        [3.02, -0.321, 1.163 * s],
        [3.158, -0.585, 1.703 * s],
        [3.421, -0.77, 2.103 * s],
        [3.75, -0.879, 2.38 * s],
      ],
      [0, 0.104, 0],
    );
    mesh.blade(
      9,
      [
        [4.33, -0.22, 0.293 * s],
        [4.608, -0.397, 0.571 * s],
        [5.055, -0.499, 0.812 * s],
      ],
      [
        [4.977, -0.202, 0.285 * s],
        [4.93, -0.391, 0.569 * s],
        [5.055, -0.499, 0.812 * s],
      ],
      [0, 0.06, 0],
      15,
    );
  }
  // Dorsal, second dorsal and ventral fins.
  mesh.blade(
    8,
    [
      [2.93, 0.625, 0],
      [3.281, 0.976, 0],
      [3.651, 1.419, 0],
      [4.094, 1.777, 0],
      [4.19, 1.791, 0],
    ],
    [
      [4.597, 0.461, 0],
      [4.253, 0.909, 0],
      [4.114, 1.422, 0],
      [4.183, 1.739, 0],
      [4.19, 1.791, 0],
    ],
    [0, 0, 0.154],
  );
  for (const s of [-1, 1]) {
    mesh.blade(
      8,
      [
        [5.315, 0.238 * s, 0],
        [5.65, 0.517 * s, 0],
        [6.098, 0.731 * s, 0],
      ],
      [
        [6.22, 0.174 * s, 0],
        [6.044, 0.426 * s, 0],
        [6.098, 0.731 * s, 0],
      ],
      [0, 0, 0.08],
      16,
    );
  }
  mesh.blade(
    8,
    [
      [6.548, 0.045, 0],
      [6.927, 0.541, 0],
      [7.37, 1.071, 0],
      [7.912, 1.596, 0],
      [8.214, 1.766, 0],
    ],
    [
      [7.188, 0.035, 0],
      [7.285, 0.475, 0],
      [7.658, 1.071, 0],
      [8.043, 1.398, 0],
      [8.214, 1.766, 0],
    ],
    [0, 0, 0.113],
  );
  mesh.blade(
    8,
    [
      [6.55, 0.05, 0],
      [6.772, -0.376, 0],
      [7.118, -0.765, 0],
      [7.692, -1.128, 0],
    ],
    [
      [7.19, 0.043, 0],
      [7.254, -0.388, 0],
      [7.467, -0.776, 0],
      [7.692, -1.128, 0],
    ],
    [0, 0, 0.125],
  );
  return mesh.geometry();
}

const sharkVertex = /* glsl */ `
  uniform float clock;
  attribute float kind;
  varying vec3 vPoint, vNormal, vWorld;
  varying float vKind;
  varying vec2 chart;
  float bend(float x,float t) {
    float a=x/8.;
    return (.033+.87*a*a)*sin(t*1.44-x*.83+1.63)+.072*sin(.48*t-x*.39);
  }
  void main(){
    vKind=kind;
    vPoint=position;
    chart=uv;
    vec3 p=position;
    float t=clock;
    float x=p.x;
    float side=bend(x,t);
    float slope=(bend(x+.02,t)-side)*50.;
    p.x-=p.z*slope;
    p.z+=side;
    p.y+=.044*cos(.95*t-.94*x);
    if(kind==9.)p.y+=.13*uv.x*uv.x*sin(t*.89-.64);
    p.x-=3.9;
    vec3 n=normal;
    n.x-=slope*normal.z;
    n.z+=normal.x*slope;
    vNormal=mat3(modelMatrix)*n;
    vWorld=(modelMatrix*vec4(p,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
  }
`;
const sharkFragment = /* glsl */ `
  varying vec3 vPoint, vNormal, vWorld;
  varying float vKind;
  varying vec2 chart;
  ${waterShader}
  vec2 jitter(vec2 a){
    vec3 p=fract(a.xyx*vec3(.1031,.1030,.0973));
    p+=dot(p,p.yzx+33.33);
    return fract((p.xx+p.yz)*p.zy);
  }
  void main(){
    vec3 eye=normalize(cameraPosition-vWorld);
    vec3 n=normalize(vNormal);
    if(dot(n,eye)<0.)n=-n;
    vec3 light=normalize(vec3(-.45,1.,-.24));
    float lambert=max(0.,dot(n,light)*.81+.19);
    float rim=pow(1.-abs(dot(eye,n)),3.);
    vec3 p=vPoint;
    int type=int(vKind+.5);
    float stripe=0.;
    float belly=0.;
    float flecks=texture2D(grain,p.xy*1.17+p.z*.39).g;
    float glow=ripple(vWorld.xz*.86+vWorld.xy*.31);
    vec2 surface=vec2(p.x,chart.y*6.28318);
    if(type==8)surface=p.xy;
    if(type==9)surface=p.xz;
    surface.x+=(flecks-.5)*.039+.055*sin(surface.y*3.+p.x*.63);
    vec2 tile=surface*vec2(5.16,6.36620);
    tile.y+=sin(4.16*p.x)*.29+sin(1.14*p.x)*.44;
    float cells=fract(tile.x*.333333);
    vec2 seed=jitter(floor(tile));
    float r=length(fract(tile)-.5+(seed-.5)*.384);
    float spot=1.-smoothstep(.117+seed.x*.093,.184+seed.x*.093,r);
    spot*=.72+.28*seed.y;
    stripe=.19*(1.-smoothstep(.008,.067,min(cells,1.-cells)));
    stripe+=.096*(1.-smoothstep(.015,.092,abs(fract(tile.y*.5)-.5)));
    if(type==0){
      float h=sin(chart.y*6.2831853);
      belly=1.-smoothstep(-.559,-.388,h+.054*(flecks-.5));
      spot*=smoothstep(-.51,-.20,h)*smoothstep(.13,.61,p.x);
      stripe*=smoothstep(-.19,.11,h);
    }
    vec3 pigment=vec3(.043,.126,.165)+vec3(.081,.195,.208)*(.36+.64*lambert)+.095*(flecks-.451);
    pigment+=vec3(.94,.88,.72)*(spot*.82+stripe)*(.39+.66*lambert);
    if(type==9)belly=smoothstep(.16,.79,-n.y)*.78;
    pigment=mix(pigment,vec3(.66,.827,.782),belly*.93);
    if(type==1)pigment=vec3(.006,.028,.049);
    if(type==2)pigment=vec3(.648,.79,.719);
    if(type==3)pigment=vec3(.039,.126,.158);
    if(type==4)pigment=vec3(.698,.731,.51);
    if(type==5)pigment=vec3(.005,.02,.037);
    if(type==6)pigment=vec3(.97,1.,1.);
    if(type==7)pigment=vec3(.016,.046,.06)+vec3(.14,.21,.24)*smoothstep(.48,1.,chart.y);
    vec3 color=pigment*(.61+.51*lambert+.089*glow);
    color+=vec3(.125,.38,.428)*glow*lambert;
    color+=vec3(.25,.725,.792)*rim*(.16+.93*lambert);
    color+=vec3(.113,.39,.45)*pow(max(0.,dot(reflect(-light,n),eye)),17.);
    color=mix(color,color*vec3(.46,.36,.71),bloom);
    gl_FragColor=vec4(mist(color,vWorld),1.);
  }
`;

export function whaleShark(uniforms: SuiteUniforms) {
  const visitor = new THREE.Mesh(
    sharkGeometry(),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms },
      vertexShader: sharkVertex,
      fragmentShader: sharkFragment,
      side: THREE.DoubleSide,
    }),
  );
  // The vertex shader centers the shark and bends its tail at swim time.
  visitor.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5.25);
  visitor.scale.setScalar(1.075);
  const update = (t: number) => {
    visitor.position.set(
      -0.628 + 0.51 * sin(0.167 * t + 1.8),
      2.34 + 0.22 * sin(t * 0.293),
      -10.41 + 0.79 * sin(0.126 * t + 0.638),
    );
    visitor.rotation.set(
      0.053 * sin(t * 0.267),
      0.693 + 0.172 * sin(t * 0.189),
      -0.033 + 0.049 * cos(t * 0.254),
      "YXZ",
    );
  };
  update(0);
  return { visitor, update };
}
