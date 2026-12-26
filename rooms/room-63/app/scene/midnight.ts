import * as T from "three";
import { PI, random, light } from "./craft";
import { soundscape } from "./sound";

type Burst = { at: number; x: number; y: number; z: number; color: number; spread: number };
const colors = [0xffbc44, 0xff335d, 0x43dfff, 0xf574ff, 0xffec96, 0x41ffb4];
const rng = random(64576);
const shells: Burst[] = Array.from({ length: 24 }, (_, i) => {
  const depth = 26 + 18 * rng();
  const x = (i === 0 ? 0.006 : (i % 2 ? 1 : -1) * (0.06 + rng() * 0.31)) * depth;
  return {
    at: i === 0 ? 0.98 : 1.39 + i * 0.284 + rng() * 0.27,
    x,
    y: (0.113 + rng() * 0.144) * depth,
    z: -depth,
    color: colors[i % colors.length],
    spread: depth * (0.118 + rng() * 0.084),
  };
});

// The particles share a ballistic path with a short, delayed trail of sparks.
function fireworks(scene: T.Scene) {
  const r = random(6624);
  const points: number[] = [],
    motion: number[] = [],
    offsets: number[] = [],
    tint: number[] = [];
  for (const { at, x, y, z, color, spread } of shells) {
    for (let i = 0; i < 146; i++) {
      const hue = new T.Color(i % 5 ? color : 0xfff4be);
      const a = r() * PI * 2,
        b = 2 * r() - 1,
        h = Math.sqrt(1 - b * b);
      const d = spread * (0.4 + 0.75 * r());
      const len = 1.24 + r() * 0.83;
      for (let k = 0; k < 11; k++) {
        points.push(x, y, z);
        motion.push(h * Math.cos(a) * d, b * d, h * Math.sin(a) * d);
        offsets.push(at, k / 10, len);
        tint.push(hue.r, hue.g, hue.b);
      }
    }
  }
  const geo = new T.BufferGeometry();
  for (const [key, arr] of Object.entries({ position: points, motion, offsets, tint }))
    geo.setAttribute(key, new T.Float32BufferAttribute(arr, 3));
  const mat = new T.ShaderMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    uniforms: { time: { value: 0 } },
    vertexShader: `
      attribute vec3 motion,offsets,tint;
      uniform float time;
      varying vec4 light;
      void main(){
        float age=time-offsets.x;
        float tail=offsets.y;
        float t=max(age-.265*tail,0.);
        float f=1.-exp(-t*2.55);
        vec3 p=position+motion*f;
        p.y-=t*t*1.174;
        vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp((tail==0.?284.:185.)/-mv.z,1.,11.);
        float flash=exp(-age*7.);
        float flicker=.68+.32*cos(age*37.+motion.x*23.);
        float alpha=step(0.,age)*(1.-smoothstep(.6,offsets.z,age))*(1.-.88*tail);
        light=vec4(mix(pow(tint,vec3(.7)),vec3(1.),.13+flash*.52),alpha*(flicker+flash));
        if(age<0.||age>offsets.z)gl_Position=vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `varying vec4 light;
      void main(){
        float d=length(gl_PointCoord-.5)*2.;
        gl_FragColor=vec4(light.rgb,light.a*(.32*exp(-d*d*4.)+1.12*exp(-d*d*22.)));
      }`,
  });
  const obj = new T.Points(geo, mat);
  obj.frustumCulled = false;
  obj.renderOrder = 5;
  scene.add(obj);
  return obj;
}

function confetti(scene: T.Scene) {
  const r = random(88536);
  const g = new T.PlaneGeometry(0.034, 0.083);
  const m = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const n = 790;
  const inst = new T.InstancedMesh(g, m, n);
  inst.frustumCulled = false;
  scene.add(inst);
  const particles = Array.from({ length: n }, (_, i) => {
    inst.setColorAt(i, new T.Color([0xffef9c, 0xeeae39, 0xffd273, 0xfffde5, 0xce6327, 0xf7b535, 0xfc4b46][i % 7]));
    return {
      x: r() * 9 - 4.5,
      y: 3.72 + r() * 1.2,
      z: r() * 10.4 - 4.5,
      start: 1.01 + r() * 4.59,
      tumble: r() * 4 + 3,
      fall: 0.63 + r() * 0.61,
      spin: r() * 6.28,
    };
  });
  const dummy = new T.Object3D();
  return (t: number) => {
    inst.visible = t > 1 && t < 10.8;
    if (!inst.visible) return;
    for (let i = 0; i < n; i++) {
      const { x, y, z, start, fall, tumble, spin } = particles[i];
      const age = t - start;
      const u = age * tumble;
      const h = y - age * fall + 0.116 * Math.sin(u);
      dummy.position.set(x + 0.38 * Math.sin(u * 0.48 + spin), h, z + 0.25 * Math.cos(u * 0.59));
      dummy.rotation.set(u, u * 0.8 + spin, u * 0.39);
      dummy.scale.setScalar(age < 0 ? 0 : Math.min(1, Math.max(0, (10.8 - t) * 2), Math.max(0, h * 6)));
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  };
}

export function midnight(scene: T.Scene) {
  const sparks = fireworks(scene);
  const shower = confetti(scene);
  const flash = light(scene, 0xffbb33, 0, 2.94, -2, 0, 11);
  let audio: ReturnType<typeof soundscape> | undefined;
  let previous = 0;
  let active = false;
  return {
    start() {
      previous = 0;
      active = true;
      audio?.click();
      audio?.bell(329.63);
    },
    click() {
      audio?.click();
    },
    sound(enabled: boolean) {
      if (enabled && !audio) audio = soundscape();
      audio?.enable(enabled);
    },
    update(t: number, outside: boolean) {
      audio?.update(outside);
      sparks.visible = active && t < 10;
      shower(t);
      if (!active) return;
      sparks.material.uniforms.time.value = t;
      flash.intensity = 0;
      for (const { at, x, color } of shells) {
        if (t >= at && previous < at) audio?.burst();
        if (t >= at && t < at + 0.35) {
          flash.position.x = x * 0.28;
          flash.color.setHex(color);
          flash.intensity = 17 * Math.exp(-10 * (t - at));
        }
      }
      const notes = [493.88, 659.26, 830.61, 987.77, 659.26, 739.99, 830.61, 659.26];
      for (let i = 0; i < notes.length; i++) {
        const at = 0.54 + i * 0.639;
        if (t >= at && previous < at) audio?.bell(notes[i]);
      }
      previous = t;
      if (t >= 11) active = false;
    },
    dispose() {
      audio?.dispose();
    },
  };
}
