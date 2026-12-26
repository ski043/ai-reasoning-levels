import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { random } from "./art";
import { type Lights, type V, cos, sin, surface, tau } from "./studio";

// Cross-sections from the rostrum to the tail stock. The last value is
// the vertical position of the spine relative to the shoulder.
const stations = [
  [0, 0.025, 0.03, 0.22],
  [0.02, 0.2, 0.46, 0.18],
  [0.055, 0.38, 0.72, 0.11],
  [0.12, 0.61, 0.98, 0.02],
  [0.22, 0.9, 1.15, 0],
  [0.31, 1.08, 1.18, 0],
  [0.42, 1.1, 1.05, 0.015],
  [0.52, 0.96, 0.84, 0.03],
  [0.64, 0.75, 0.61, 0.01],
  [0.75, 0.53, 0.39, -0.04],
  [0.87, 0.34, 0.22, -0.09],
  [0.94, 0.23, 0.2, -0.12],
  [1, 0.105, 0.24, -0.12],
];
function section(t: number, i: number) {
  let j = 1;
  while (j < stations.length - 1 && stations[j][0] < t) j++;
  const a = stations[j - 1],
    b = stations[j];
  const f = (t - a[0]) / (b[0] - a[0]);
  return a[i] + (b[i] - a[i]) * f;
}

function body(t: number, angle: number): V {
  const s = sin(angle),
    c = cos(angle);
  const h = section(t, 1),
    w = section(t, 2);
  const jaw = 0.21 - 0.51 * Math.min(1, t / 0.29);
  const bulge = Math.exp(-((s - jaw) ** 2) * 320) * Math.max(0, 1 - t * 3.3);
  return [-5.1 + 10 * t, section(t, 3) + h * s, w * c * (1 - 0.08 * s + 0.13 * bulge)];
}

function flipper(side: number, u: number, angle: number): V {
  const width = (0.42 + 0.164 * sin(u * 4.2)) * (1 - u ** 1.8) + 0.028 * sin(62 * u) * (1 - u) + 0.009;
  const l = width * cos(angle);
  return [
    -2.05 + 3.24 * u + 0.21 * sin(4.7 * u) + l,
    -0.205 - 1.87 * u - 0.213 * sin(u * 5.5) + 0.39 * l + 0.39 * width * sin(angle),
    side * (0.84 + 2.45 * u + 0.39 * sin(u * 3.14) - l * 0.49),
  ];
}
function tail(side: number, u: number, angle: number): V {
  const width = Math.sqrt(1 - u) * (0.54 + 0.49 * sin(u * Math.PI)) + 0.008;
  return [
    4.78 + 1.75 * u ** 1.6 + cos(angle) * width - 0.19 * sin(3.14 * u),
    -0.115 + 0.26 * u + 0.18 * sin(u * 5) + 0.255 * width * sin(angle) - side * u * 0.86,
    side * (2.18 * u + 0.008),
  ];
}

function whaleGeometry() {
  const parts: T.BufferGeometry[] = [];
  function piece(g: T.BufferGeometry, kind: number) {
    const n = g.attributes.position.count;
    g.setAttribute("kind", new T.BufferAttribute(new Float32Array(n).fill(kind), 1));
    parts.push(g);
  }
  function ellipsoid(p: V, d: V, type: number) {
    const g = new T.SphereGeometry(1, 10, 8);
    g.scale(...d);
    g.translate(...p);
    piece(g, type);
  }
  piece(
    surface(130, 84, (u, v) => body(u, tau * v)),
    0,
  );
  const rand = random(738);
  for (const sign of [-1, 1]) {
    piece(
      surface(65, 18, (u, v) => flipper(sign, u, v * tau)),
      1,
    );
    piece(
      surface(42, 16, (u, v) => tail(sign, u, v * tau)),
      2,
    );
    ellipsoid([-2.25, -0.19, sign * 1.145], [0.155, 0.115, 0.06], 3);
    ellipsoid([-2.28, -0.18, sign * 1.19], [0.076, 0.067, 0.036], 4);
    ellipsoid([-2.3, -0.154, sign * 1.227], [0.019, 0.013, 0.009], 5);
    const lip: T.Vector3[] = [];
    for (let i = 0; i <= 30; i++) {
      const t = i * 0.0092;
      const [x, y, z] = body(t, Math.asin(0.21 - (0.51 * t) / 0.29));
      lip.push(new T.Vector3(x, y, z * sign + sign * 0.008));
    }
    piece(new T.TubeGeometry(new T.CatmullRomCurve3(lip), 38, 0.025, 7), 4);
    for (let i = 0; i < 85; i++) {
      const t = rand() ** 2 * 0.21 + 0.008;
      const a = rand() * 1.8 - 0.3;
      const [x, y, z] = body(t, a);
      const d = rand() * 0.036 + 0.013;
      ellipsoid([x, y, z * sign], [d * 1.25, d, d], rand() > 0.68 ? 5 : 3);
    }
    for (let i = 0; i < 16; i++) {
      const u = rand() * 0.85;
      ellipsoid(flipper(sign, u, Math.PI), [0.055, 0.051, 0.058], 5);
    }
  }
  piece(
    surface(28, 19, (u, v) => {
      const w = Math.sqrt(1 - v) * (0.238 + 0.76 * (1 - v) ** 2);
      return [
        1.65 + v * 0.47 + v ** 3 * 0.14 + w * cos(tau * u),
        0.36 + v * 0.707 - 0.12 * w * cos(tau * u),
        0.25 * w * sin(tau * u),
      ];
    }),
    3,
  );
  return mergeGeometries(parts);
}

export function whales(scene: T.Scene, lights: Lights) {
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: lights,
    vertexShader: `
      uniform float time;
      attribute float kind;
      varying vec3 world, local;
      varying float part;
      varying vec2 param;
      void main(){
        part=kind;
        param=uv;
        local=position;
        vec3 p=position;
        float phase=time*.86-p.x*.48;
        float flex=smoothstep(-1.,6.7,p.x);
        p.y+=flex*(sin(phase)*1.02+.25);
        p.z+=flex*.31*cos(phase);
        if(kind==1. || (kind==5. && abs(p.z)>1.26)) {
          p.y+=sin(time*.83+.44*p.x)*max(0.,abs(p.z)-1.)*.14;
        }
        world=(modelMatrix*vec4(p,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: `
      uniform float time,show;
      uniform sampler2D water;
      varying vec3 world,local;
      varying vec2 param;
      varying float part;
      float hash(vec2 p) {
        vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec3 N=normalize(cross(dFdx(world),dFdy(world)));
        vec3 E=normalize(cameraPosition-world);
        vec2 st=local.xy+.31*local.z;
        float speckle=noise(st*85.)*.31+noise(st*20.)*.32+noise(st*6.)*.37;
        float y=local.y;
        float pale=0.;
        if(part<.5){
          float border=.18-.56*smoothstep(-5.1,-2.25,local.x)-.48*smoothstep(-2.,1.8,local.x);
          pale=1.-smoothstep(-.09,.01,y-border+.23*(speckle-.5));
          if(local.x>1.25)pale*=smoothstep(.6,1.,-sin(param.y*6.283));
        }else if(part<1.5){
          pale=.12+.67*smoothstep(.86,2.84,abs(local.z)+.38*speckle);
          pale+=.16*smoothstep(.29,.69,speckle);
        }
        if(part>4.5) pale=1.;
        vec3 skin=mix(vec3(.035,.087,.145),vec3(.15,.255,.34),speckle);
        skin=mix(skin,vec3(.71,.91,.94)*(.66+.43*speckle),pale);
        if (part<.5 && local.x<.5) {
          float grooves=sin((param.y*6.283+.053*local.x)*54.);
          skin*=1.-pale*.31*smoothstep(.27,1.,grooves)*(1.-smoothstep(-1.9,.44,local.x));
        }
        if(part>3.5&&part<4.5)skin=vec3(.008,.016,.04);
        float rim=pow(1.-abs(dot(N,E)),3.);
        float light=dot(N,normalize(vec3(-.23,.93,-.37)));
        vec2 p=world.xz*.116+world.y*.054;
        float lines=texture2D(water,p+time*.01).r*texture2D(water,p*1.22-time*.008).r;
        vec3 beam=mix(vec3(.43,1.,1.),vec3(1.,.35,.79),show);
        vec3 c=skin*(.46+.41*max(0.,light)+.34*max(0.,-N.y)*pale);
        c+=beam*(max(0.,light)*(.298+.13*speckle+.67*lines)+rim*.27);
        c=mix(c,c*vec3(.74,.39,.92),show*.72);
        float distanceFog=clamp((length(cameraPosition-world)-12.)*.026,.04,.79);
        c=mix(c,vec3(.018,.46,.64),distanceFog);
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const geo = whaleGeometry();
  const adult = new T.Mesh(geo, material),
    calf = new T.Mesh(geo, material);
  adult.scale.setScalar(0.92);
  calf.scale.setScalar(0.41);
  scene.add(adult, calf);
  return (t: number) => {
    const phase = t * 0.037 + 0.084;
    const dir = Math.atan2(-0.57 * sin(phase), cos(phase));
    adult.position.set(-5.15 * sin(phase), 3.215 + 0.41 * sin(t * 0.31), -15.8 + 2.45 * cos(phase));
    adult.rotation.set(-0.002 + 0.091 * sin(t * 0.34), dir, -0.115 + 0.065 * cos(t * 0.31), "YXZ");
    calf.position.set(3.16 - 7 * sin(phase + 0.1), 0.94 + 0.61 * sin(t * 0.24), -25 + 3.7 * cos(phase));
    calf.rotation.set(-0.14, dir, -0.06 + 0.08 * cos(t * 0.23), "YXZ");
  };
}
