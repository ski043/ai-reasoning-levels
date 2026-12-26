import * as T from "three";
import { PI, TAU, generator } from "./primitives";
import { positions, showOffset, viewingZ } from "./places";

export type Flight = {
  variant: number;
  curve: T.CatmullRomCurve3;
  length: number;
  duration: number;
  start: number;
};

// Two sparks run from the lacquer button out across the water. Further along
// the same paths each trace follows the tail of a swimming koi. All motion
// is evaluated from the time of the press so a repeat starts with a clean sky.
export function wishes(parent: T.Group, paths: Flight[]) {
  const random = generator(93427);
  const vertices: number[] = [],
    params: number[] = [],
    drift: number[] = [],
    colors: number[] = [];
  const origin = new T.Vector3(),
    tangent = new T.Vector3(),
    across = new T.Vector3();
  const up = new T.Vector3(0, 1, 0);
  function star(
    p: T.Vector3,
    born: number,
    life: number,
    size: number,
    hue: number,
    x: number,
    y: number,
    z: number,
    tail = 0
  ) {
    vertices.push(p.x, p.y, p.z);
    params.push(born, life, size, random());
    drift.push(x, y, z, tail);
    colors.push(1, 0.53 + hue * 0.455, 0.115 + hue * 0.729);
  }
  for (let v = 0; v < 2; v++) {
    const side = v ? 1 : -1;
    const launch = new T.CatmullRomCurve3([
      positions.button.clone().add(new T.Vector3(0, 0.053, 0)),
      new T.Vector3(1.47 + 0.137 * side, 1.16, 0.63),
      new T.Vector3(0.58 + side * 0.311, 1.55, -1.37),
      new T.Vector3(side * 1.393, 2.075, -4.741),
      new T.Vector3(side * 3.89, 1.56, -9.418),
      new T.Vector3(side * 5.84, -1.39, -14.1),
    ]);
    for (let i = 0; i < 355; i++) {
      const t = i / 355;
      launch.getPoint(t, origin);
      const time = 0.036 + t * (1.009 + v * 0.485);
      const strength = 0.017 + t * 0.018;
      const jitter = t * 0.104 + 0.014;
      origin.x += (random() - 0.5) * jitter;
      origin.y += (random() - 0.5) * jitter;
      star(
        origin,
        time,
        0.189 + random() * 0.617,
        strength * (0.53 + random()),
        random(),
        random() * 0.38 - 0.19,
        random() * 0.29 - 0.18,
        random() * 0.41 - 0.205,
        1 - t
      );
    }

    const { curve, length, duration, start } = paths[v];
    const span = curve.getLength();
    for (let i = 0; i < 2320; i++) {
      const age = 1.136 + random() * 15.452;
      const k = 0.742 + random() * 0.33;
      const t = age / duration - (k * length) / span;
      if (t <= 0) continue;
      curve.getPointAt(t, origin);
      curve.getTangentAt(t, tangent);
      across.crossVectors(up, tangent).normalize();
      const beat = age * 5.72 - 7.94 * k + v * 1.38;
      origin.addScaledVector(across, length * (0.007 + 0.124 * k ** 2.17) * Math.sin(beat));
      origin.y += 0.079 * Math.sin(age * 3.05 - k * 4.08) + (random() - 0.5) * length * 0.28;
      origin.x += 0.13 * (random() - 0.5);
      star(
        origin,
        start + age,
        0.37 + random() * 1.42,
        0.019 + random() ** 2 * 0.085,
        random() * 0.91,
        random() * 0.74 - 0.37,
        random() * 0.89 - 0.37,
        random() * 0.669 - 0.31
      );
    }
  }
  // The two wishes meet at the moon. A double halo blooms around its rim.
  const az = (-10.9 * PI) / 180,
    el = (11.9 * PI) / 180;
  const moon = new T.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    -Math.cos(az) * Math.cos(el)
  ).multiplyScalar(38);
  const horizontal = new T.Vector3(Math.cos(az), 0, Math.sin(az));
  const vertical = horizontal.clone().cross(moon).normalize();
  moon.add(new T.Vector3(0, 1.52, viewingZ));
  const expand = new T.Vector3();
  for (let i = 0; i < 128; i++) {
    const a = (TAU * i) / 128;
    expand.copy(horizontal).multiplyScalar(Math.cos(a)).addScaledVector(vertical, Math.sin(a));
    const r = (i % 2 ? 5.24 : 4.06) * (0.97 + 0.06 * random());
    for (let j = 0; j < 6; j++) {
      origin.copy(moon).addScaledVector(expand, 2.24 + j * 0.033);
      const d = r - 2.09 - j * 0.16;
      star(
        origin,
        16.685 + 0.037 * j,
        1.81 + random() * 0.19,
        0.314 - j * 0.024,
        i % 2 ? 0.59 : 0.22,
        expand.x * d,
        expand.y * d,
        expand.z * d,
        -1
      );
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute("params", new T.Float32BufferAttribute(params, 4));
  g.setAttribute("drift", new T.Float32BufferAttribute(drift, 4));
  g.setAttribute("tint", new T.Float32BufferAttribute(colors, 3));
  const age = { value: -1 },
    deck = { value: 0 },
    height = { value: 768 };
  const sparkles = new T.Points(
    g,
    new T.ShaderMaterial({
      uniforms: { age, height, deck },
      depthWrite: false,
      transparent: true,
      blending: T.AdditiveBlending,
      vertexShader: `
      attribute vec4 params,drift;
      attribute vec3 tint;
      uniform float age,height,deck;
      varying vec4 light;
      void main() {
        float life=(age-params.x)/params.y;
        if(life<0.||life>=1.){
          gl_Position=vec4(-4.,-4.,-4.,1.);gl_PointSize=0.;light=vec4(0.);return;
        }
        float finale=1.-step(-.5,drift.w);
        float k=mix(life,1.-exp(-6.9*life),finale);
        vec3 p=position+drift.xyz*k;
        p.y-=life*life*mix(.21,.61,finale);
        p.z+=deck*${showOffset.toFixed(4)};
        if(deck>0.&&drift.w>0.)p.x-=drift.w*1.49;
        vec4 eye=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        float shine=.7+.3*sin(params.w*237.1+age*13.7);
        float power=(1.-smoothstep(.052,.98,life))*shine;
        float head=step(.0001,drift.w)*(1.-smoothstep(.02,.33,life));
        light=vec4(tint,power*.894+head*.89);
        gl_PointSize=clamp(height*params.z*(.85+head*.583)/(-eye.z),1.7,16.);
      }`,
      fragmentShader: `
      varying vec4 light;
      void main(){
        vec2 r=abs(gl_PointCoord*2.-1.);
        float core=max(0.,1.-length(r));
        float crossGlow=max(0.,1.-min(r.x,r.y)*10.)*core;
        gl_FragColor=vec4(light.rgb,light.a*(core*core+.29*crossGlow));
      }`,
    })
  );
  const res = new T.Vector2();
  sparkles.onBeforeRender = (renderer) => {
    height.value = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(res).y;
  };
  sparkles.frustumCulled = false;
  sparkles.renderOrder = 7;
  sparkles.name = "Wishes";
  sparkles.visible = false;
  parent.add(sparkles);
  return (time: number, onDeck: boolean) => {
    age.value = time;
    deck.value = onDeck ? 1 : 0;
    sparkles.visible = time >= 0;
  };
}
