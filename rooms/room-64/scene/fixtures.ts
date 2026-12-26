import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { PI, TAU, generator, Glows } from "./primitives";
import type { RoomUniforms } from "./assets";

import { positions } from "./places";

function cap() {
  const outline = [
    [0.001, 0],
    [0.104, 0],
    [0.111, 0.005],
    [0.112, 0.043],
    [0.119, 0.048],
    [0.122, 0.057],
    [0.122, 0.095],
    [0.12, 0.104],
    [0.114, 0.113],
    [0.102, 0.118],
    [0.084, 0.122],
    [0.052, 0.125],
    [0.001, 0.126],
  ];
  const geo = new T.LatheGeometry(
    outline.map(([r, y]) => new T.Vector2(r, y)),
    64
  );
  const mat = new T.ShaderMaterial({
    vertexShader: `
      varying vec3 n,p;
      varying float height;
      void main(){
        n=normal;
        p=(modelMatrix*vec4(position,1.)).xyz;
        height=position.y;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec3 n,p;
      varying float height;
      void main(){
        vec3 N=normalize(n);
        vec3 eye=normalize(cameraPosition-p);
        vec3 refl=reflect(-eye,N);
        float rim=pow(1.-max(0.,dot(eye,N)),2.);
        float glow=smoothstep(.013,.122,height);
        float lit=clamp(dot(N,normalize(vec3(-.67,.71,.47)))*.34+.63,0.,1.);
        vec3 color=mix(vec3(.47,.009,.011),vec3(1.,.075,.041),lit*glow);
        color+=vec3(.36,.018,.006)*smoothstep(.055,.064,height);
        color+=vec3(.65,.15,.089)*rim;
        color+=vec3(1.,.83,.65)*pow(max(0.,dot(refl,normalize(vec3(.25,.57,-.79)))),126.);
        color+=vec3(.63,.56,.54)*pow(max(0.,dot(refl,normalize(vec3(-.61,.58,-.43)))),48.);
        color+=vec3(.43,.12,.09)*pow(max(0.,dot(refl,normalize(vec3(.681,.49,.448)))),40.);
        color+=vec3(.35,.24,.16)*smoothstep(.95,1.,abs(N.y))*rim;
        gl_FragColor=vec4(color,1.);
      }`,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.position.copy(positions.button);
  mesh.position.y = 0.656;
  mesh.name = "The red button";
  return mesh;
}

function timepiece() {
  const clock = new T.Group();
  clock.position.set(3.034, 2.291, 4.753);
  clock.rotation.y = PI;
  const hand = (color: number, length: number, width: number, depth: number) => {
    const geo = new T.BoxGeometry(width, length, 0.009);
    geo.translate(0, length * 0.36, depth);
    const obj = new T.Mesh(geo, new T.MeshBasicMaterial({ color }));
    clock.add(obj);
    return obj;
  };
  const hour = hand(0x171118, 0.282, 0.031, 0.002),
    minute = hand(0x231517, 0.414, 0.021, 0.018),
    second = hand(0xb0291e, 0.439, 0.008, 0.034);
  const pin = new T.Mesh(new T.SphereGeometry(0.026, 14, 10), new T.MeshBasicMaterial({ color: 0xcb924b }));
  pin.position.z = 0.046;
  clock.add(pin);
  return { clock, hour, minute, second };
}

function steam(shared: RoomUniforms) {
  const rnd = generator(9949);
  const geo = new T.BufferGeometry();
  const points = [],
    phase = [];
  for (const [x, y, z] of [
    [1.889, 0.654, 0.67],
    [2.281, 0.654, 0.722],
    [2.138, 0.772, 0.47],
  ]) {
    for (let i = 0; i < 46; i++) {
      points.push(x + rnd() * 0.019 - 0.01, y, z + rnd() * 0.022 - 0.011);
      phase.push((i + 0.37 * rnd()) / 46);
    }
  }
  geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geo.setAttribute("seed", new T.Float32BufferAttribute(phase, 1));
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...shared },
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float clock,lamps;
      uniform vec2 dimensions;
      attribute float seed;
      varying float opacity;
      void main(){
        float life=fract(seed+clock*.32);
        vec3 v=position;
        v.y+=life*.279;
        v.x+=.032*life*(cos(clock*1.5+life*4.+v.z*14.)+.23*sin(seed*99.));
        v.z+=life*.028*sin(clock*1.23+life*5.+v.x*14.);
        vec4 world=modelViewMatrix*vec4(v,1.);
        gl_Position=projectionMatrix*world;
        float width=.037+.104*life;
        gl_PointSize=clamp(width*dimensions.y*projectionMatrix[1][1]/(-2.*world.z),2.,115.);
        opacity=.041*sin(life*3.14159)*mix(.49,1.,lamps);
      }`,
    fragmentShader: `
      varying float opacity;
      void main() {
        float f=max(0.,1.-length(gl_PointCoord-.5)*2.);
        gl_FragColor=vec4(.94,.865,.81,opacity*f*f);
      }`,
  });
  return new T.Points(geo, mat);
}

export function fixtures(scene: T.Scene, uniforms: RoomUniforms) {
  const button = cap(),
    watch = timepiece();
  const rocker = new T.Mesh(
    new RoundedBoxGeometry(0.098, 0.174, 0.058, 3, 0.013),
    new T.MeshStandardMaterial({
      color: "#fff3d7",
      emissive: "#fff0cd",
      emissiveIntensity: 0.73,
      roughness: 0.41,
      metalness: 0.04,
    })
  );
  rocker.position.copy(positions.light);
  rocker.name = "Light switch";
  const tick = new T.Mesh(new T.BoxGeometry(0.047, 0.009, 0.004), new T.MeshBasicMaterial({ color: 0x593629 }));
  tick.position.set(0, 0.045, 0.031);
  rocker.add(tick);
  const led = new T.Mesh(new T.SphereGeometry(0.009, 10, 7), new T.MeshBasicMaterial({ color: 0xffc358 }));
  led.position.set(0, -0.042, 0.03);
  rocker.add(led);
  const lamp = new T.DirectionalLight(0xffe5c7, 2);
  lamp.position.set(-1.5, 3.9, 0.33);
  const ambient = new T.HemisphereLight(0xffeed5, 0x8c6f91, 1.44);

  const glow = new Glows();
  glow.add(1.478, 0.743, 1.147, 0.549, [0.61, 0.045, 0.008]);
  scene.add(button, rocker, watch.clock, lamp, ambient, steam(uniforms), glow.build());
  const start = (Date.now() / 1000) % 60;
  return (t: number, press: number, showTime: number) => {
    const midnight = showTime >= 0;
    const k = uniforms.lamps.value;
    button.position.y = 0.654 - 0.049 * press;
    rocker.rotation.x = (k - 0.5) * 0.55;
    rocker.material.emissiveIntensity = 0.19 + 0.54 * k;
    lamp.intensity = 1.8 * k + 0.092;
    ambient.intensity = 1.13 * k + 0.39;
    const s = midnight ? showTime : (start + t) % 60;
    watch.hour.rotation.z = midnight ? 0 : 0.016;
    watch.minute.rotation.z = midnight ? 0 : 0.104;
    watch.second.rotation.z = (-TAU * Math.floor(s)) / 60;
  };
}
