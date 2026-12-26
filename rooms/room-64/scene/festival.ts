import * as T from "three";
import { PI, TAU, cos, sin, generator, type V3, type RGB, rgb } from "./primitives";
import { WATER } from "./village";
import type { RoomUniforms } from "./assets";

export function floatLights(group: T.Group, u: RoomUniforms, lowPower: boolean) {
  // Hand-shaped paper lanterns. The flame, ribs and translucent edges share a shader.
  const rnd = generator(228);
  const batch: number[] = [],
    meta: number[] = [];
  const make = (angle: number, rad: number, y: number, size: number, velocity: number) => {
    const x = rad * sin((angle * PI) / 180),
      z = -rad * cos((angle * PI) / 180);
    batch.push(x, y, z, size);
    meta.push(velocity, rnd() * TAU, rnd(), rnd());
  };
  for (let i = 0; i < 438; i++) {
    const rad = 22 + rnd() * 54;
    make((rnd() - 0.5) * 226, rad, WATER + rnd() ** 1.16 * 33, 0.131 + rnd() ** 2 * 0.384, 0.098 + rnd() * 0.31);
  }
  for (let i = 0; i < 52; i++)
    make((rnd() - 0.5) * 194, 15 + rnd() * 29, WATER + rnd() * 26, 0.166 + rnd() * 0.24, 0.086 + rnd() * 0.27);
  make(-25, 12.7, 3.67, 0.38, 0.16);
  make(20.8, 20.6, 2.88, 0.43, 0.21);
  make(8.3, 18.45, -1.78, 0.416, 0.174);
  make(-27.2, 19.1, 0.44, 0.416, 0.16);
  // Small wishes drifting on the water rather than rising
  for (let i = 0; i < 96; i++) make((rnd() - 0.5) * 168, 7.8 + rnd() * 36, WATER + 0.08, 0.142 + rnd() * 0.189, 0);
  const body = new T.InstancedBufferGeometry();
  const original = new T.CylinderGeometry(1, 0.756, 2.58, lowPower ? 5 : 8, 1, lowPower);
  body.index = original.index;
  body.setAttribute("position", original.attributes.position);
  body.setAttribute("normal", original.attributes.normal);
  body.setAttribute("uv", original.attributes.uv);
  body.setAttribute("launch", new T.InstancedBufferAttribute(new Float32Array(batch), 4));
  body.setAttribute("drift", new T.InstancedBufferAttribute(new Float32Array(meta), 4));
  body.instanceCount = batch.length / 4;
  const flight = /* glsl */ `
    uniform float clock;
    uniform float festival;
    vec3 travel(vec4 a,vec4 b){
      float t=clock*(.6+b.w*.34);
      float y=mod(a.y+4.15+clock*b.x,33.)-4.15;
      float progress=smoothstep(-4.,18.,y);
      return vec3(a.x+.69*sin(.2*t+b.y)+.9*progress,
             y+.25*a.w+.08*cos(.44*t+b.y),
             a.z+.51*cos(b.y+t*.127));
    }`;
  const lantern = new T.Mesh(
    body,
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { ...u },
      vertexShader:
        flight +
        `
      attribute vec4 launch,drift;
      varying vec3 pigment;
      varying vec2 vUv;
      varying float shade;
      void main(){
        vec3 p=travel(launch,drift);
        vec3 local=position*(launch.w*.5);
        local.x+=local.y*.12*sin(drift.y+clock*.653);
        float a=drift.y+.21*clock;
        local.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*local.xz;
        vUv=uv;
        pigment=mix(vec3(.941,.198,.024),vec3(1.,.49,.127),drift.z);
        if(drift.x==0.)pigment=vec3(1.,.51,.19);
        shade=.955+.042*sin(drift.y*12.+clock*3.)+.019*sin(clock*11.+drift.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(p+local,1.);
      }`,
      fragmentShader: `
      varying vec2 vUv;
      varying vec3 pigment;
      varying float shade;
      void main(){
        float y=vUv.y;
        float fire=1.-smoothstep(.0,.65,abs(y-.34));
        vec3 paper=mix(pigment,vec3(1.25,.944,.446),fire*fire*.95);
        float rib=pow(.5+.5*cos(y*65.),16.);
        paper*=1.-rib*.11;
        paper*=.8+.2*smoothstep(0.,.04,min(y,1.-y));
        gl_FragColor=vec4(paper*shade,1.);
      }`,
    })
  );
  lantern.name = "Paper wishes";
  lantern.frustumCulled = false;
  group.add(lantern);
  const halo = new T.BufferGeometry();
  const xyz = Array.from({ length: batch.length / 4 }, (_, i) => batch.slice(i * 4, i * 4 + 3)).flat();
  halo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
  halo.setAttribute("launch", new T.Float32BufferAttribute(batch, 4));
  halo.setAttribute("drift", new T.Float32BufferAttribute(meta, 4));
  const height = { value: 768 };
  const lights = new T.Points(
    halo,
    new T.ShaderMaterial({
      depthWrite: false,
      transparent: true,
      blending: T.AdditiveBlending,
      uniforms: { ...u, height },
      vertexShader:
        flight +
        `
      attribute vec4 launch,drift;
      uniform float height;
      varying vec3 light;
      void main(){
        vec3 p=travel(launch,drift);
        vec4 world=viewMatrix*vec4(p,1.);
        world.z+=.36;
        gl_Position=projectionMatrix*world;
        gl_PointSize=clamp(launch.w*height*3.4*projectionMatrix[1][1]/-world.z,6.,192.);
        light=vec3(1.,.37+.08*drift.z,.077)*(.371+.06*sin(clock*3.+drift.y));
      }`,
      fragmentShader: `
      varying vec3 light;
      void main(){
        vec2 r=2.*gl_PointCoord-1.;
        float a=max(0.,1.-length(r));
        gl_FragColor=vec4(light,a*a*a);
      }`,
    })
  );
  lights.frustumCulled = false;
  resolution(lights, height);
  group.add(lights);
}

function resolution(obj: T.Points, height: { value: number }) {
  const v = new T.Vector2();
  obj.onBeforeRender = (r) => {
    height.value = r.getRenderTarget()?.height ?? r.getDrawingBufferSize(v).y;
  };
}

export function snow(group: T.Group, u: RoomUniforms, lowPower: boolean) {
  const rnd = generator(9210);
  const geo = new T.BufferGeometry(),
    pos: number[] = [],
    sizes: number[] = [];
  for (let i = 0; i < (lowPower ? 2470 : 4900); i++) {
    const z = -4.75 - rnd() ** 1.36 * 46;
    pos.push((rnd() - 0.5) * (29 - z * 1.72), -4 + rnd() * 25, z);
    sizes.push(rnd(), rnd(), rnd());
  }
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("seed", new T.Float32BufferAttribute(sizes, 3));
  const height = { value: 768 };
  const flurries = new T.Points(
    geo,
    new T.ShaderMaterial({
      uniforms: { ...u, height },
      vertexShader: `
      uniform float height,clock;
      attribute vec3 seed;
      varying float opacity;
      void main(){
        vec3 p=position;
        float t=clock*(.28+seed.y*.36);
        p.y=mod(position.y+4.-t,25.)-4.;
        p.x+=sin(t*.64+seed.y*43.)*.48+.44*cos(p.y*.4+seed.x*15.);
        p.z+=.364*sin(t*.791+seed.x*17.);
        vec4 eye=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp((.016+seed.z*.042)*height/(-eye.z),1.8,14.);
        opacity=(.14+seed.z*.53)*smoothstep(-.46,-2.4,eye.z)*(.82+.18*cos(t*2.+p.y));
      }`,
      fragmentShader: `
      varying float opacity;
      void main(){
        float a=1.-smoothstep(.128,.5,length(gl_PointCoord-.5));
        gl_FragColor=vec4(.82,.916,1.,a*opacity);
      }`,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    })
  );
  resolution(flurries, height);
  group.add(flurries);
}

// Positions are in world space. A spherical burst sheds short, progressively cooler trails.
type Shell = { time: number; center: V3; color: RGB; size: number; life: number; festival: boolean };
export function fireworks(group: T.Group, u: RoomUniforms, boom: (where: number, amount: number) => void) {
  const rnd = generator(221673);
  const shells: Shell[] = [];
  const colors = [0xffbb60, 0xf990a1, 0x6ecce7, 0xf6b45a, 0xff9b66, 0xf6daac];
  const add = (time: number, az: number, el: number, span: number, index: number, festival = false) => {
    const radius = 50 + rnd() * 20;
    const a = (az / 180) * PI;
    shells.push({
      time,
      center: [sin(a) * radius, Math.tan((el / 180) * PI) * radius + 1.5, -cos(a) * radius],
      size: ((span * PI) / 180) * radius,
      color: rgb(colors[index]),
      life: 2.31 + rnd() * 0.5,
      festival,
    });
  };
  // Repeating distant fireworks, with quiet pauses between salvos.
  add(-0.84, 8.2, 11.84, 4.58, 0);
  add(2.7, -20.1, 9.58, 4.24, 1);
  add(4.3, 34, 17.1, 6.25, 2);
  add(6.6, 4.91, 12.24, 4.45, 3);
  add(10.6, -23.6, 15.17, 5.07, 4);
  add(11.4, -29.8, 10.97, 3.14, 5);
  add(14.9, 7.34, 9.5, 3.87, 2);
  add(17.67, -3.05, 14.76, 4.01, 0);
  add(20.22, -42.87, 15.12, 7.73, 3);
  const cycle = 22.6;
  for (let i = 0; i < 18; i++)
    add(
      1.49 + i * 0.833,
      (-1) ** i * (4 + rnd() * 23),
      7.4 + rnd() * 12.5,
      3.6 + rnd() * 4.1,
      i % colors.length,
      true
    );
  const height = { value: 768 };
  const now = { value: -100 };
  const vs = /* glsl */ `
    uniform float height,clock,show;
    attribute vec4 motion;
    attribute vec4 age;
    attribute vec3 tint;
    varying vec3 color;
    varying float glitter;
    void main(){
      float elapsed=(age.w>0.?show-age.x:mod(clock-age.x,22.6));
      float t=elapsed-motion.w;
      if(t<0.||t>age.y||elapsed>age.y+.31){
        gl_Position=vec4(-4.,-4.,-4.,1.);gl_PointSize=0.;color=vec3(0.);glitter=0.;return;
      }
      float travel=(1.-exp(-t*2.25));
      vec3 p=position+motion.xyz*travel;
      p.x+=t*t*.119;
      p.y-=t*t*.723;
      vec4 eye=viewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*eye;
      float fade=1.-smoothstep(age.y*.48,age.y,t);
      float tail=1.-smoothstep(.0,.40,motion.w);
      float pulse=.62+.38*sin(age.z*31.+clock*18.);
      color=mix(tint,vec3(1.,.92,.69),.115+.24*(1.-travel));
      glitter=fade*tail*(.485+pulse*.54)*(.36+.69*age.z);
      gl_PointSize=clamp(height*.253*(.7+age.z*.49)*tail/(-eye.z),1.2,13.);
    }`;
  const fs = /* glsl */ `
    varying vec3 color;
    varying float glitter;
    void main(){
      float radius=length(gl_PointCoord*2.-1.);
      float a=max(0.,1.-radius);
      gl_FragColor=vec4(color,glitter*(a*a+.27*a*a*a)*.69);
    }`;
  // Frustum culling is done per shell so the final scene has no per-frame CPU particle work.
  const effects = shells.map((s, i) => {
    const p: number[] = [],
      motion: number[] = [],
      age: number[] = [],
      tint: number[] = [];
    const n = 89;
    for (let j = 0; j < n; j++) {
      const up = (2 * (j + 0.5)) / n - 1;
      const r = Math.sqrt(1 - up ** 2);
      const angle = 2.39996323 * j;
      const v = s.size * (0.79 + rnd() * 0.25);
      const seed = 0.3 + rnd() * 0.7;
      const color = j % 6 === 0 ? rgb(0xffecd5) : s.color;
      for (let tail = 0; tail < 12; tail++) {
        p.push(...s.center);
        motion.push(v * cos(angle) * r, v * up, v * sin(angle) * r, tail * 0.032);
        age.push(s.time, s.life * (0.7 + rnd() * 0.3), seed, s.festival ? 1 : 0);
        tint.push(...color);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(p, 3));
    geo.setAttribute("motion", new T.Float32BufferAttribute(motion, 4));
    geo.setAttribute("age", new T.Float32BufferAttribute(age, 4));
    geo.setAttribute("tint", new T.Float32BufferAttribute(tint, 3));
    const points = new T.Points(
      geo,
      new T.ShaderMaterial({
        uniforms: { ...u, height, show: now },
        vertexShader: vs,
        fragmentShader: fs,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      })
    );
    points.name = "Chrysanthemum " + i;
    resolution(points, height);
    points.frustumCulled = false;
    group.add(points);
    return { points, last: -1 };
  });
  return (show: number) => {
    const t = u.clock.value;
    now.value = show;
    const flash = u.flash.value;
    flash.set(0, 0, 0);
    shells.forEach((s, i) => {
      const age = s.festival ? show - s.time : (t - s.time + cycle) % cycle;
      const effect = effects[i];
      if (age >= 0.22 && (effect.last < 0.22 || effect.last > age) && age < 0.34) boom(s.center[0], s.size);
      effect.last = age;
      effect.points.visible = age >= 0 && age < s.life + 0.32;
      if (age > 0 && age < 0.86) {
        const amount = 0.76 * Math.exp(-age * 5.9);
        flash.x += s.color[0] * amount;
        flash.y += s.color[1] * amount;
        flash.z += s.color[2] * amount;
      }
    });
  };
}
