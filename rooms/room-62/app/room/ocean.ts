import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { random } from "./art";
import { type Lights, type V, cos, sin, surface, tau } from "./studio";
import { whales } from "./whale";

function deep(scene: T.Scene, lights: Lights) {
  const shader = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: lights,
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+ray,1.);
      }`,
    fragmentShader: `
      varying vec3 ray;
      uniform float time, show;
      uniform sampler2D water;
      float hash(float n) { return fract(sin(n)*43758.5453); }
      float noise(float x) {
        float f=fract(x);
        return mix(hash(floor(x)),hash(floor(x)+1.),f*f*(3.-2.*f));
      }
      void main() {
        vec3 d=normalize(ray);
        float h=d.y;
        float x=atan(d.x,-d.z);
        float y=atan(h);
        float mid=smoothstep(-.43,.23,y);
        float top=smoothstep(-.02,.56,y);
        vec3 c=mix(vec3(.006,.041,.15),vec3(.015,.47,.67),mid);
        c=mix(c,vec3(.18,.89,.93),top);
        float t=time*.098;
        vec2 uv=d.xz/(max(.006,h+.062))*.12;
        float ripples=texture2D(water,uv+vec2(.017*t,-.06*t)).r;
        ripples+=texture2D(water,uv*1.8+.037*t).r;
        c+=smoothstep(.09,.5,h)*vec3(.33,.21,.1)*ripples;
        float sun=dot(d,normalize(vec3(.23,.43,-1.)));
        float intensity=pow(max(.0,sun),12.);
        c+=vec3(.64,.52,.34)*pow(max(0.,sun),69.);
        float q=x+.57*y-.19*y*x+.02*sin(.85*t-x*7.);
        float beams=noise(q*11.+t*.2)*.58+noise(q*27.-t*.18)*.24+
          noise(q*61.+t*.11)*.12+noise(q*137.+t*.106)*.06;
        float fade=smoothstep(-.45,.38,y);
        c*=.63+.31*beams;
        c+=vec3(.42,.88,1.)*pow(beams,2.3)*(.24+1.19*intensity)*fade;
        c+=vec3(.07,.23,.18)*intensity*mid;
        c=mix(c,vec3(c.b*.43,c.g*.21,c.b*.83)+vec3(.19,.01,.12)*sin(4.*x+time),show*.93);
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const dome = new T.Mesh(new T.SphereGeometry(100, 48, 32), shader);
  dome.renderOrder = -100;
  scene.add(dome);
}

function dust(scene: T.Scene, lights: Lights) {
  const r = random(6318),
    positions = [];
  for (let i = 0; i < 4700; i++) positions.push((r() - 0.5) * 42, (r() - 0.5) * 22, -6.3 - r() * 25);
  for (let group = 0; group < 14; group++) {
    const x = (r() - 0.5) * 23,
      z = -7 - r() * 13;
    for (let j = 0; j < 42; j++) positions.push(x + (r() - 0.5) * 0.46, (r() - 0.5) * 22, z + r() * 0.6);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  const snow = new T.Points(
    geo,
    new T.ShaderMaterial({
      uniforms: lights,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
      uniform float time;
      varying float alpha;
      varying float size;
      void main(){
        vec3 p=position;
        float k=fract(337.*sin(position.x*23.157+position.y*71.16));
        p.y=mod(p.y+time*(.055+.21*k),22.)-9.;
        p.x+=.27*sin(time*.47+k*33.+p.y*.83);
        vec4 view=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        size=(9.+46.*k*k*k)/(-view.z);
        alpha=.23+.57*k;
        gl_PointSize=clamp(size,1.,7.);
      }`,
      fragmentShader: `
      varying float alpha;
      varying float size;
      void main(){
        float d=length(gl_PointCoord-.5);
        float a=1.-smoothstep(.12,.5,d);
        if(size>3.)a=mix(.13,1.,smoothstep(.19,.39,d))*(1.-smoothstep(.39,.49,d));
        gl_FragColor=vec4(.54,.92,1.,a*alpha*.75);
      }`,
    }),
  );
  scene.add(snow);
}

function fish(scene: T.Scene, lights: Lights) {
  const r = random(906);
  const profile = surface(14, 8, (u, v) => [
    u - 0.5,
    0.222 * sin(3.14 * u) ** 0.85 * cos(tau * v),
    0.09 * sin(3.14 * u) * sin(tau * v),
  ]);
  const fin = surface(4, 3, (u, v) => [-0.44 - u * 0.26, (0.4 * u + 0.025) * (v - 0.5), 0]);
  const dorsal = surface(3, 2, (u, v) => [-0.29 + u * 0.29 - 0.12 * v, 0.119 + v * (0.14 - 0.035 * u), 0]);
  const geo = mergeGeometries([profile, fin, dorsal]);
  const swims = new T.InstancedMesh(
    geo,
    new T.ShaderMaterial({
      uniforms: lights,
      side: T.DoubleSide,
      vertexShader: `
      uniform float time;
      varying vec3 color;
      void main(){
        vec3 q=position;
        vec3 center=instanceMatrix[3].xyz;
        float k=fract(937.13*sin(center.y*711.93));
        q.z+=sin(time*5.+q.x*5.+k*31.)*(.5-q.x)*.11;
        vec3 world=(instanceMatrix*vec4(q,1.)).xyz;
        float speed=sign(instanceMatrix[0][0]);
        world.x=mod(world.x+time*speed*(.37+.13*k)+24.,48.)-24.;
        world.y+=.44*sin(world.x*.73+time*.42)+.22*sin(time*.8+21.*k);
        float highlight=(.45+.48*sin(k*40.+time*1.58))*smoothstep(.0,.18,q.y);
        color=mix(vec3(.012,.097,.145),vec3(.06,.44,.59),smoothstep(8.,29.,-world.z));
        color+=mix(vec3(.33,.9,1.),vec3(1.,.73,.25),step(.80,k))*highlight*.87;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
      fragmentShader: `varying vec3 color; void main(){gl_FragColor=vec4(color,1.);}`,
    }),
    420,
  );
  const dummy = new T.Object3D();
  let i = 0;
  for (const [x, y, z, dir] of [
    [-6, 1.21, -10.6, 1],
    [7, 3.8, -20, -1],
    [-12, 5.9, -22, 1],
    [3, 0.24, -15, -1],
    [13, 2, -10, -1],
    [-2, -1.6, -8, 1],
    [0, 5, -29, 1],
  ]) {
    for (let j = 0; j < 60; j++) {
      const t = r() - 0.5;
      const k = (0.18 + 0.36 * r()) * (z > -14 ? 0.64 : 1);
      dummy.position.set(x + t * 8, y + 2.2 * t + (r() - 0.5) * (1.7 - 2 * Math.abs(t)), z + r() * 2);
      dummy.scale.set(dir * k, k, k);
      dummy.rotation.z = dir * (r() - 0.5) * 0.4;
      dummy.updateMatrix();
      swims.setMatrixAt(i++, dummy.matrix);
    }
  }
  swims.frustumCulled = false;
  scene.add(swims);
}

function jellyfish(scene: T.Scene, lights: Lights) {
  const r = random(329),
    parts: T.BufferGeometry[] = [];
  const top = surface(58, 16, (u, v) => {
    const angle = tau * u,
      b = 1.79 * (1 - v),
      d = 0.57 * sin(b) + 0.036 * sin(angle * 16) * (1 - v) ** 4;
    return [d * cos(angle), 0.47 * cos(b) + 0.026 * sin(16 * angle), d * sin(angle)];
  });
  parts.push(top);
  for (let i = 0; i < 21; i++) {
    const a = (i * tau) / 21,
      length = r() * 1.3 + 0.7,
      rad = 0.18 + r() * 0.33;
    const points = Array.from(
      { length: 14 },
      (_, j) =>
        new T.Vector3(
          rad * cos(a) + 0.071 * sin(a + j * 0.93),
          -0.056 - (j * length) / 13,
          rad * sin(a) + 0.09 * cos(j * 1.18 + a),
        ),
    );
    parts.push(new T.TubeGeometry(new T.CatmullRomCurve3(points), 26, 0.006 + r() * 0.009, 4));
  }
  const geometry = mergeGeometries(parts);
  const group = new T.Group();
  const material = new T.ShaderMaterial({
    uniforms: lights,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float time;
      varying float y,rim;
      void main(){
        vec3 p=position;
        y=p.y;
        float wave=time*1.39+modelMatrix[3].x;
        p.xz*=1.+.085*sin(wave+y*3.);
        p.x+=.14*cos(wave+y*3.)*min(0.,y);
        p.y+=sin(wave)*.12;
        vec4 q=modelViewMatrix*vec4(p,1.);
        rim=1.-abs(dot(normalize(normalMatrix*normal),normalize(q.xyz)));
        gl_Position=projectionMatrix*q;
      }`,
    fragmentShader: `
      varying float y,rim;
      void main(){
        float a=(.32+.57*rim*rim)*smoothstep(-2.1,-.34,y);
        vec3 c=mix(vec3(.9,.37,.81),vec3(.43,.94,1.),smoothstep(-.61,.32,y));
        gl_FragColor=vec4(c,a);
      }`,
  });
  const bodies: [[number, number, number, number], ...number[][]] = [
    [-4.7, 2.25, -8.7, 0.55],
    [-5.45, 3.1, -10, 0.36],
    [5.6, 1.44, -10, 0.88],
    [6.48, 2.23, -12, 0.49],
    [8.68, 3.8, -13, 0.56],
    [-1.1, -0.5, -8, 0.47],
    [-9, 2, -7, 1],
    [10, 2.8, -7.2, 0.72],
  ];
  for (const [x, y, z, s] of bodies) {
    const m = new T.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.scale.setScalar(s);
    m.rotation.z = (r() - 0.5) * 0.57;
    group.add(m);
  }
  scene.add(group);
  return (t: number) => {
    group.children.forEach((m, i) => {
      m.position.y = bodies[i][1] + 0.39 * sin(t * 0.47 + i * 2) + 0.24 * sin(t * 0.215 + i * 0.39);
      m.position.x = bodies[i][0] + 0.66 * sin(t * 0.24 + i * 0.7);
    });
  };
}

function kelp(scene: T.Scene, lights: Lights) {
  const r = random(22781),
    parts: T.BufferGeometry[] = [];
  for (let j = 0; j < 61; j++) {
    const x = (r() - 0.5) * 31,
      z = -6.89 - r() * 9;
    const start = -4.3 + Math.min(3, Math.abs(x) * 0.31) + r() * 0.64;
    for (let k = 0; k < 8; k++) {
      const angle = r() * tau,
        length = 0.75 + r() * 1.74,
        phase = r() * 9;
      const frond = surface(3, 19, (u, v) => {
        const w = (u - 0.5) * Math.pow(sin(v * Math.PI), 0.59) * (0.19 + 0.042 * sin(v * 48 + phase));
        const q = v * 0.65 + 0.113 * sin(v * 7 + phase);
        return [x + w * cos(angle) + q * sin(angle), start + length * v, z + q * cos(angle) + w * sin(angle)];
      });
      parts.push(frond);
    }
  }
  const kelps = new T.Mesh(
    mergeGeometries(parts),
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: lights,
      vertexShader: `
      uniform float time;varying vec3 rgb;
      void main(){
        vec3 p=position;
        p.x+=uv.y*.27*sin(p.z*2.+p.y*2.3+time*.66);
        p.z+=uv.y*.32*cos(p.z*1.8+p.y*1.7+time*.61);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        float k=smoothstep(.16,1.,uv.y);
        rgb=mix(vec3(.008,.068,.092),vec3(.02,.47,.44),k);
        rgb+=vec3(.14,.27,.17)*k*(.43+.55*sin(p.x*5.+p.z*9.));
        rgb*=.79+.42*uv.x;
        rgb=mix(rgb,vec3(.035,.29,.424),smoothstep(6.,25.,-p.z));
      }`,
      fragmentShader: `varying vec3 rgb;void main(){gl_FragColor=vec4(rgb,1.);}`,
    }),
  );
  scene.add(kelps);
}

function reef(scene: T.Scene, lights: Lights) {
  const r = random(5117);
  const colors: V[] = [
    [0.01, 0.13, 0.2],
    [0.017, 0.22, 0.27],
    [0.023, 0.29, 0.34],
    [0.53, 0.15, 0.27],
    [0.87, 0.34, 0.25],
    [0.48, 0.24, 0.49],
    [1, 0.64, 0.39],
  ];
  const parts: T.BufferGeometry[] = [];
  function add(g: T.BufferGeometry, idx: number) {
    const n = g.attributes.position.count;
    const buf = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) buf.set(colors[idx], i * 3);
    g.setAttribute("color", new T.BufferAttribute(buf, 3));
    parts.push(g);
  }
  function twig(p: T.Vector3, angle: number, len: number, d: number, col: number) {
    const end = new T.Vector3(len * sin(angle), len * cos(angle), len * (r() - 0.5)).add(p);
    const diff = end.clone().sub(p);
    const b = new T.CylinderGeometry(len * 0.056, len * 0.104, diff.length(), 5);
    b.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), diff.normalize()));
    b.translate(...p.clone().lerp(end, 0.5).toArray());
    add(b, col);
    if (d > 0)
      for (const s of [-1, 1])
        twig(end, angle * 0.85 + s * (r() * 0.65 + 0.079), len * (0.69 + 0.25 * r()), d - 1, col);
    else if (col > 2) {
      const bud = new T.SphereGeometry(0.018 + r() * 0.023, 6, 4);
      bud.translate(...end.toArray());
      add(bud, 6);
    }
  }
  for (let i = 0; i < 145; i++) {
    const x = (r() - 0.5) * 39,
      z = -7 - r() * 24;
    const y =
      -4.54 + 0.64 * sin(x * 0.79) + 0.91 * sin(z * 1.46) + Math.min(4.75, Math.abs(x) * 0.39) + r() * 0.95;
    const geo = new T.SphereGeometry(1, 12, 8);
    const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const a = p.getX(k),
        b = p.getY(k),
        c = p.getZ(k);
      const f = 1 + 0.15 * sin(a * 16 + b * 9 - c * 4);
      p.setXYZ(k, a * f, b * f, c * f);
    }
    geo.scale(1 + r() * 2, 4, r() * 2 + 1);
    geo.translate(x, y - 3.52, z);
    geo.computeVertexNormals();
    add(geo, Math.floor(r() * 3));
    if (i < 66) twig(new T.Vector3(x, y, z), r() - 0.5, 0.23 + r() * 0.54, 4, Math.floor(r() * 4) + 2);
  }
  const rocks = new T.Mesh(
    mergeGeometries(parts),
    new T.ShaderMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      uniforms: lights,
      vertexShader: `varying vec3 w,c,N;
      void main(){ w=position;c=color;N=normal;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
      fragmentShader: `
      uniform float time;
      uniform sampler2D water;
      varying vec3 w,c,N;
      void main(){
        vec3 n=normalize(N);
        float beam=texture2D(water,w.xz*.15+w.y*.075+.012*time).r;
        vec3 lit=c*(.43+max(0.,n.y)*(.56+.46*beam));
        lit+=c*.16*(.5+.5*sin(w.x*23.+w.y*17.+sin(w.z*21.)));
        if (c.r>.93) lit=c;
        float fog=smoothstep(4.,41.,length(w-cameraPosition));
        gl_FragColor=vec4(mix(lit,vec3(.018,.32,.47),fog),1.);
      }`,
    }),
  );
  scene.add(rocks);
}

export function ocean(scene: T.Scene, lights: Lights) {
  deep(scene, lights);
  reef(scene, lights);
  kelp(scene, lights);
  fish(scene, lights);
  dust(scene, lights);
  const cetaceans = whales(scene, lights),
    jellies = jellyfish(scene, lights);
  return (t: number) => {
    cetaceans(t);
    jellies(t);
  };
}
