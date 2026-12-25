import * as THREE from "three";
import type { RoomUniforms } from "./interior";

import { randomStream } from "./random";
import { valley, snowfall } from "./valley";

function winterSky(uniforms: RoomUniforms) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 direction;
      void main(){
        direction=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+position,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float clockTime;
      uniform float flight;
      varying vec3 direction;
      float hash(vec2 p){
        vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
        p3+=dot(p3,p3.yzx+19.19);
        return fract((p3.x+p3.y)*p3.z);
      }
      float noise(vec2 p){
        vec2 a=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);
      }
      float stars(vec2 p,float density){
        vec2 g=floor(p);
        vec2 u=fract(p)-.5;
        float rnd=hash(g);
        vec2 xy=u+.52*vec2(hash(g+4.),hash(g+19.))-.26;
        float r=length(xy);
        float t=smoothstep(1.-density,1.,rnd);
        return (.7+.3*sin(clockTime*(.6+rnd)+193.*rnd))*t*(exp(-r*32.)*1.75+.22*exp(-r*9.));
      }
      void main(){
        vec3 d=normalize(direction);
        float h=d.y;
        float a=atan(d.x,-d.z);
        vec2 uv=vec2(a,h);
        vec3 sky=mix(vec3(.39,.62,.87),vec3(.045,.115,.31),smoothstep(-.05,.235,h));
        sky=mix(sky,vec3(.009,.021,.105),smoothstep(.16,.65,h));
        sky+=vec3(.26,.08,.06)*exp(-abs(h-.032)*12.);
        vec3 velvet=mix(vec3(.39,.31,.67),vec3(.065,.043,.251),smoothstep(-.23,.26,h));
        sky=mix(sky,velvet,flight*(1.-smoothstep(.36,.7,h)));
        float t=clockTime*.043;
        float shift=.055*sin(5.5*a+t)+.035*cos(11.*a-.4*t)+.016*sin(24.*a+t*.43);
        float H=(h-.15-shift-.046*flight);
        float waves=.48+.29*sin(7.*a+t)+.22*cos(15.*a-.3*t);
        float lines=noise(vec2(a*120.+t*1.8+h*9.,t))*.38+noise(vec2(34.*a+t+h*3.,t))*.64;
        float ribbon=smoothstep(-.032,.01,H)*exp(-max(0.,H)*(14.-flight*8.));
        sky+=mix(vec3(.02,.86,.62),vec3(.43,.15,.82),smoothstep(.03,.12,H))*ribbon*(.28+.75*lines)*(.33+.68*waves+flight*.6);
        sky+=vec3(.035,.23,.33)*exp(-abs(H)*17.)*waves;
        sky+=vec3(.9,.94,1.)*(stars(uv*84.,.18)+.48*stars(uv*145.,.28));
        vec3 moon=normalize(vec3(-.073,.169,-1.));
        float r=distance(d,moon)/(1.+.62*flight);
        sky+=vec3(.63,.67,.78)*(.53*exp(-r*11.)+.6*exp(-r*28.));
        vec3 lunarColor=vec3(1.,.954,.806)+vec3(.01,.025,.096)*noise(d.xy*178.);
        sky=mix(sky,lunarColor,1.-smoothstep(.036,.0375,r));
        sky+=vec3(1.,.86,.57)*.2*exp(-abs(r-.036)*80.);
        gl_FragColor=vec4(sky,1.);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(177, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

// Jagged, triangulated snow ridges. The valley opens down the middle, behind
// the train, while the side windows look directly at the mountains.
function peaks(ring: number) {
  const rng = randomStream(160 + ring);
  const count = 640,
    rows = 13;
  const pos: number[] = [],
    colors: number[] = [],
    index: number[] = [];
  const controls = [
    [-0.74, 0.17],
    [-0.56, 0.094],
    [-0.48, 0.16],
    [-0.411, 0.086],
    [-0.335, 0.153],
    [-0.29, 0.118],
    [-0.248, 0.147],
    [-0.194, 0.081],
    [-0.164, 0.117],
    [-0.12, 0.072],
    [-0.044, 0.028],
    [0.01, 0.047],
    [0.068, 0.111],
    [0.102, 0.088],
    [0.169, 0.17],
    [0.232, 0.102],
    [0.281, 0.137],
    [0.39, 0.053],
    [0.46, 0.15],
    [0.56, 0.118],
    [0.7, 0.2],
  ];
  function slope(a: number) {
    if (ring === 0 && a > controls[0][0] && a < controls.at(-1)![0]) {
      const j = controls.findIndex((b) => b[0] >= a);
      const [x, y] = controls[j - 1],
        [X, Y] = controls[j];
      return y + ((Y - y) * (a - x)) / (X - x);
    }
    return (
      (0.128 +
        0.053 * Math.sin(8 * a + ring) +
        0.037 * Math.cos(25 * a + ring * 6) +
        0.021 * Math.sin(63 * a + ring)) *
      (1 - 0.66 * ring)
    );
  }
  for (let i = 0; i <= count; i++) {
    const angle = (i / count - 0.5) * Math.PI * 2;
    const r = ring ? 89 : 131;
    const top = slope(angle) + rng(-0.009, 0.009);
    const dx = rng(-0.009, 0.009);
    for (let j = 0; j <= rows; j++) {
      const f = j / rows;
      const a = angle + f * dx + Math.sin(44 * angle + f * 4) * f * 0.012;
      const dist =
        r -
        (0.24 * f + 0.011 * Math.sin(77 * angle) + 0.009 * Math.cos(151 * angle) + rng(-0.006, 0.006)) * r;
      const y = top * (1 - f) + f * -0.052 + rng(-0.005, 0.005) * f - (j === rows ? 0.42 : 0);
      pos.push(Math.sin(a) * dist, 1.5 + y * r, -Math.cos(a) * dist);
      const snow = Math.max(0, Math.min(1, 1.35 - f * 3.4 + rng(-0.32, 0.28)));
      colors.push(snow, rng(0.89, 1), ring);
      if (i < count && j < rows) {
        const a = i * (rows + 1) + j,
          b = a + rows + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute("tint", new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(index);
  return new THREE.Mesh(
    geom,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
      attribute vec3 tint;
      varying vec3 c;
      varying vec3 p;
      void main(){c=tint;p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
      fragmentShader: /* glsl */ `
      varying vec3 c;
      varying vec3 p;
      void main(){
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        float lit=smoothstep(-.35,.54,dot(n,normalize(vec3(-1.,.63,-.18))));
        float snow=smoothstep(.14,.72,c.x+lit*.34+(n.y-.25)*.61);
        vec3 rock=mix(vec3(.125,.2,.37),vec3(.35,.46,.63),lit);
        vec3 ice=mix(vec3(.38,.52,.76),vec3(.91,.9,1.),lit);
        vec3 rgb=mix(rock,ice,snow)*c.y;
        vec3 haze=mix(vec3(.47,.62,.86),vec3(.26,.41,.64),c.z);
        rgb=mix(rgb,haze,.17+.63*(1.-smoothstep(-1.,15.,p.y)));
        gl_FragColor=vec4(rgb*(1.-.20*c.z),1.);
      }
    `,
    }),
  );
}

export function landscape(scene: THREE.Scene, uniforms: RoomUniforms) {
  const mountains = [peaks(0), peaks(1)];
  const clouds = cloudSea(uniforms);
  scene.add(winterSky(uniforms), ...mountains, valley(uniforms), snowfall(uniforms), clouds);
  return (flight: number) => {
    clouds.visible = flight > 0.012;
    mountains[0].position.y = -flight * 27;
    mountains[1].position.y = -flight * 19;
  };
}

function cloudSea(uniforms: RoomUniforms) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    depthWrite: false,
    transparent: true,
    side: THREE.BackSide,
    vertexShader: /* glsl */ `
      varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+position,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 ray;
      uniform float clockTime;
      uniform float flight;
      float rnd(vec2 p) {
        vec3 p3=fract(p.xyx*.1271);
        p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      float noise(vec2 p) {
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(rnd(i),rnd(i+vec2(1.,0.)),f.x),mix(rnd(i+vec2(0.,1.)),rnd(i+1.),f.x),f.y);
      }
      float clouds(vec2 p) {
        float sum=0.;
        float weight=.516;
        for(int i=0;i<5;i++) {
          sum+=noise(p)*weight;
          p=mat2(1.64,1.26,-1.26,1.64)*p;
          weight*=.47;
        }
        return sum;
      }
      void main(){
        vec3 d=normalize(ray);
        float a=atan(d.x,-d.z);
        vec2 p=vec2(a,d.y);
        float h=-p.y-.085;
        if(h<-.25)discard;
        vec2 motion=vec2(clockTime*.023,clockTime*-.132);
        float bank=clouds(p*vec2(5.,7.2)+motion)-.43;
        float small=clouds(p*vec2(11.,19.)+motion*.71)-.45;
        float edge=h+.31*bank+.045*small;
        float lit=smoothstep(-.24,.15,bank+.43*small);
        vec3 sky=mix(vec3(.156,.19,.47),vec3(.64,.65,.954),lit);
        sky+=vec3(.313,.221,.207)*(1.-smoothstep(.0,.079,abs(edge-.029)));
        sky=mix(sky,vec3(.132,.29,.528),smoothstep(.11,.49,h)*.55);
        float alpha=smoothstep(-.043,.047,edge);
        gl_FragColor=vec4(sky,alpha*smoothstep(.117,.87,flight));
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(19, 42, 21), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}
