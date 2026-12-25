import * as T from "three";
import { Craft, sin, pi, random, type Point, type lighting } from "./craft";
import { gold, honey, ivory, red } from "./carriage";

type Lights = ReturnType<typeof lighting>;
const coat = 0xb4683b,
  dark = 0x53231a;
function reindeer(u: Lights, lead: boolean) {
  const b = new Craft(u);
  b.ball(0, 0, 0, 0.93, 0.409, 0.39, coat);
  b.ball(-0.49, -0.012, 0, 0.454, 0.461, 0.394, coat);
  b.ball(0.584, 0.074, 0, 0.455, 0.474, 0.417, coat);
  b.rail([0.529, 0.106, 0], [0.929, 0.866, 0], 0.292, coat);
  b.ball(0.994, 0.951, 0, 0.411, 0.305, 0.302, coat);
  b.ball(1.264, 0.875, 0, 0.368, 0.2, 0.214, 0xdb9052);
  b.ball(1.585, 0.939, 0, 0.119, 0.128, 0.142, lead ? 0xff2621 : dark, lead ? "light" : "plain");
  if (lead) b.glow(1.62, 0.962, 0.071, 1.88, 0xff2612);
  b.rail([-0.79, 0.12, 0], [-1.056, 0.383, 0], 0.111, ivory);
  b.rail([0.704, 0.404, 0], [0.764, 0.529, 0], 0.346, red);
  b.ball(0.936, 0.348, 0.185, 0.117, 0.115, 0.11, honey, "gold");
  for (const s of [-1, 1]) {
    b.ball(1.118, 1.024, s * 0.283, 0.049, 0.056, 0.029, 0x160b0a);
    b.rail([0.816, 1.014, 0.15 * s], [0.522, 1.253, 0.37 * s], 0.086, coat);
    b.pipe(
      [
        [0.969, 1.151, s * 0.121],
        [0.817, 1.497, s * 0.224],
        [0.346, 1.679, s * 0.359],
        [0.098, 1.985, s * 0.43],
      ],
      0.057,
      honey,
    );
    for (let i = 0; i < 3; i++)
      b.rail(
        [0.826 - i * 0.221, 1.49 + i * 0.104, (0.22 + i * 0.07) * s],
        [0.966 - i * 0.223, 1.876 + i * 0.109, (0.32 + i * 0.07) * s],
        0.044,
        honey,
      );
  }
  const body = b.finish();
  const legs: { leg: T.Group; side: number; end: number }[] = [];
  for (const side of [-1, 1])
    for (const end of [-1, 1]) {
      const k = new Craft(u);
      k.rail([0, 0, 0], [end * 0.114, -0.546, 0], 0.111, coat);
      k.rail([end * 0.114, -0.546, 0], [end * 0.407, -1.039, 0], 0.066, coat);
      k.ball(end * 0.426, -1.027, 0, 0.106, 0.092, 0.081, dark);
      const leg = k.finish();
      leg.position.set(end * 0.567, -0.105, side * 0.249);
      body.add(leg);
      legs.push({ leg, side, end });
    }
  return {
    body,
    run: (t: number) => {
      for (const { leg, side, end } of legs)
        leg.rotation.z = end * (0.514 + 0.51 * sin(t * 8 + side * 0.526));
    },
  };
}

function sleigh(u: Lights) {
  const b = new Craft(u);
  for (const s of [-1, 1]) {
    b.pipe(
      [
        [-2.71, -0.813, s * 0.681],
        [-2.18, -1.023, s * 0.681],
        [1.96, -1.023, s * 0.681],
        [2.758, -0.614, s * 0.681],
        [2.641, -0.367, s * 0.681],
        [2.389, -0.444, s * 0.681],
      ],
      0.072,
      honey,
      "light",
    );
    for (const x of [-1.568, 1.237])
      b.rail([x, -0.914, s * 0.681], [x + 0.36, -0.312, s * 0.681], 0.11, honey, "gold");
  }
  const profile: Point[] = [
    [-2.58, 1.397, 0],
    [-1.5, 1, 0],
    [-0.7, 0.491, 0],
    [0.705, 0.315, 0],
    [1.58, 0.464, 0],
    [2.136, 0.992, 0],
    [2.35, 0.872, 0],
    [2.246, 0.011, 0],
    [1.532, -0.514, 0],
    [-1.438, -0.514, 0],
    [-2.58, 0.959, 0],
  ];
  const shape = new T.Shape(profile.map(([x, y]) => new T.Vector2(x, y)));
  b.put(
    new T.ExtrudeGeometry(shape, { depth: 1.64, bevelSize: 0.073, bevelThickness: 0.042, bevelSegments: 3 }),
    0xc41423,
    "plain",
    0,
    0,
    -0.82,
  );
  for (const z of [-0.921, 0.921]) {
    b.pipe(
      profile.map(([x, y]) => [x, y, z]),
      0.051,
      honey,
      "light",
      true,
      57,
    );
    b.pipe(
      [
        [-1.691, 0.367, z],
        [-1.483, 0.246, z],
        [-1.666, 0.144, z],
        [-1.854, 0.329, z],
        [-1.62, 0.617, z],
        [-0.4, 0.056, z],
        [0.494, -0.067, z],
        [1.441, 0.167, z],
      ],
      0.038,
      gold,
      "gold",
    );
  }
  b.ball(-1.712, 1.176, 0, 0.987, 0.975, 0.792, 0x9a5b29);
  b.ball(-2.13, 2.023, 0, 0.348, 0.237, 0.297, 0xb38757);
  b.ball(0.359, 0.975, 0, 0.821, 1.013, 0.709, 0xf10c16);
  b.ball(0.659, 2.058, 0, 0.528, 0.559, 0.492, 0xffc790);
  b.ball(1.093, 1.781, 0, 0.384, 0.551, 0.483, 0xfff6ce);
  b.ball(1.169, 2.055, 0, 0.168, 0.136, 0.249, 0xfa9955);
  b.ball(0.662, 2.427, 0, 0.651, 0.18, 0.558, ivory);
  b.cyl(0.543, 2.764, 0, 0.211, 0.569, 0.615, red);
  b.rail([0.48, 3.005, 0], [-0.24, 2.63, 0], 0.168, red);
  b.ball(-0.236, 2.576, 0, 0.224, 0.233, 0.225, ivory);
  b.rail([0.48, 1.361, 0.443], [1.374, 1.039, 0.514], 0.215, red);
  b.ball(1.376, 1.061, 0.533, 0.233, 0.217, 0.213, ivory);
  b.ball(1.604, 1.053, 0.528, 0.208, 0.186, 0.184, 0x1a4539);
  b.glow(-1.62, -0.909, 0.37, 4.73, 0xffab31);
  return b.finish();
}

export function midnight(scene: T.Scene, u: Lights) {
  const stage = new T.Group();
  stage.visible = false;
  scene.add(stage);
  const craft = sleigh(u);
  stage.add(craft);
  const team = Array.from({ length: 3 }, (_, i) => reindeer(u, i === 2));
  team.forEach(({ body }) => stage.add(body));
  const line = new T.BufferGeometry().setFromPoints(Array.from({ length: 50 }, () => new T.Vector3()));
  const reins = new T.Line(line, new T.LineBasicMaterial({ color: 0xffbc4b }));
  reins.frustumCulled = false;
  stage.add(reins);
  const rand = random(941);
  const dust = new T.BufferGeometry(),
    seeds = new Float32Array(1350 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
  dust.setAttribute("position", new T.BufferAttribute(seeds, 3));
  const clock = { value: 0 };
  const sparks = new T.Points(
    dust,
    new T.ShaderMaterial({
      uniforms: { clock },
      vertexShader: `
      varying float v;
      uniform float clock;
      void main(){
        float t=fract(position.z+clock*.52);
        vec3 center=vec3((clock-5.34)*10.-2.,5.92,-30.);
        float x=center.x-t*19.2;
        float y=center.y+sin(x*.221)*.64+sin(x*.078)*.97;
        y+=(position.y-.5)*(t*4.+.41)-2.*t*t;
        vec3 p=vec3(x,y,center.z+(position.x-.5)*t*5.);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        gl_PointSize=(1.2+position.x*11.)*(1.-t*.67);
        v=(1.-t)*(.77+.33*sin(30.*clock+75.*position.y));
      }
    `,
      fragmentShader: `
      varying float v;
      void main(){
        vec2 d=abs(gl_PointCoord-.5);
        float fall=max(0.,1.-2.*length(d));
        float light=fall*fall+.69*exp(-157.*d.x*d.y)*fall;
        gl_FragColor=vec4(1.,.72,.24,v*light);
      }
    `,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  sparks.frustumCulled = false;
  stage.add(sparks);
  const aurora = new T.Mesh(
    new T.PlaneGeometry(89, 41),
    new T.ShaderMaterial({
      uniforms: { clock, magic: u.magic },
      vertexShader: `
      varying vec2 st;
      void main(){
        st=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
      fragmentShader: `
      varying vec2 st;
      uniform float clock, magic;
      void main(){
        float x=st.x,y=st.y;
        float q=x+.6*clock;
        float folds=sin(q*.36)+sin(q*.85-clock)*.47+sin(q*1.42)*.17;
        float wave=4.*sin(.165*x+.87*clock)+1.8*folds;
        float edge=y-wave;
        float t=smoothstep(-1.,1.,edge)*exp(-max(edge,0.)*.198);
        float stripes=.83+.09*sin(9.*q+5.*folds)+.07*sin(37.*q+5.*folds)+.22*sin(1.5*q+folds);
        vec3 tint=mix(vec3(.01,1.,.69),vec3(.6,.18,1.),smoothstep(1.5,10.,edge+sin(q*.43)*4.));
        float shimmer=.41*exp(-abs(edge)*1.3);
        gl_FragColor=vec4(tint, (shimmer+t*stripes)*magic*.84*smoothstep(-7.,-.9,y));
      }
    `,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  aurora.position.set(0, 11.7, -43);
  stage.add(aurora);
  function flight(p: number) {
    return 6.9 + sin(p * 0.221) * 0.64 + sin(p * 0.078) * 0.97;
  }
  return (time: number) => {
    stage.visible = time > 0 && time < 9.8;
    if (!stage.visible) return;
    clock.value = time;
    const x = (time - 5.34) * 10;
    craft.position.set(x, flight(x), -30);
    craft.rotation.z = (flight(x + 0.01) - flight(x)) * 100;
    team.forEach(({ body, run }, i) => {
      const at = x + 4.62 + i * 3.64;
      body.position.set(at, flight(at) + 0.233 * sin(time * 8 + i * 2) + 0.48, -30);
      body.rotation.z = (flight(at + 0.01) - flight(at)) * 100;
      run(time + i * 0.34);
    });
    const cords = line.getAttribute("position");
    for (let i = 0; i < cords.count; i++) {
      const t = i / (cords.count - 1),
        at = x + 1.48 + 11.12 * t;
      cords.setXYZ(i, at, flight(at) + 0.727 - 0.42 * Math.abs(sin(t * pi * 3)), -29.49);
    }
    cords.needsUpdate = true;
  };
}
