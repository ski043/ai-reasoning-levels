import * as THREE from "three";
import type { SuiteUniforms } from "./interior";
import { randomStream } from "./water";

export const BLOOM_LENGTH = 15;

function jellyfishShape() {
  const coords: number[] = [];
  const indices: number[] = [];
  // The vertex shader builds the flexible bells and trailing ribbons from
  // these parameters. Each strip has its own phase and cross section.
  function strip(kind: number, phase: number, m: number, n: number) {
    const first = coords.length / 4;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= m; i++) {
        coords.push(i / m, j / n, kind, phase);
        const a = first + j * (m + 1) + i,
          b = a + m + 1;
        if (i < m && j < n) indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
  }
  strip(0, 0, 72, 16); // outer bell
  strip(1, 0, 54, 8); // internal canals
  for (let i = 0; i < 5; i++) strip(2, i / 5, 3, 33);
  for (let i = 0; i < 22; i++) strip(3, i / 22, 1, 25);
  strip(4, 0, 1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute("zone", new THREE.Float32BufferAttribute(coords, 4));
  return geo;
}

const vertex = /* glsl */ `
  attribute vec4 zone;
  attribute vec4 birth;
  attribute vec3 motion;
  uniform float age;
  varying vec4 vZone;
  varying vec3 tint;
  varying float pulse, bright;
  const float TAU=6.2831853;
  vec2 rotate2(vec2 p,float a){
    return p*cos(a)+vec2(-p.y,p.x)*sin(a);
  }
  void main(){
    float elapsed=age-birth.w;
    float size=birth.z;
    float seed=motion.x;
    float speed=motion.y;
    float phase=elapsed*3.07+seed*TAU;
    pulse=.5+.5*sin(phase);
    vec3 center=vec3(birth.x+.317*sin(1.67+elapsed*.56+seed*5.),-1.331+elapsed*speed+.058*sin(phase-1.),birth.y+.149*cos(elapsed*.64+seed));
    bright=smoothstep(.03,.93,elapsed)*(1.-smoothstep(5.7,9.3,center.y))*(.76+.24*pulse);
    float k=motion.z;
    tint=mix(vec3(.171,.785,1.),vec3(.634,.259,1.),smoothstep(.05,.46,k));
    tint=mix(tint,vec3(1.,.185,.433),smoothstep(.46,.66,k));
    tint=mix(tint,vec3(1.,.466,.165),smoothstep(.77,.97,k));
    vZone=zone;
    float u=zone.x,v=zone.y,part=zone.z,p=zone.w;
    float a=u*TAU;
    float wave=sin(phase-v*1.51);
    vec3 local=vec3(0.);
    if(part<1.5){
      float h=v*1.88;
      float radius=sin(h)*(.891+.094*wave+.022*sin(16.*a)*v*v);
      float y=cos(h)*(.686-.112*wave)+.204+.041*cos(a*16.)*v*v*v;
      local=vec3(radius*sin(a),y,radius*cos(a));
      if(part>.5) {
        local*=vec3(.734,.69,.734);
        local.y+=.014;
      }
    }else if(part<3.5) {
      float span=part<2.5?1.82+.55*cos(33.*p):1.24+1.59*fract(34.176*p+.14);
      float t=phase-1.97-v*4.03;
      float r=part<2.5?.229+.081*sin(t):(.794+.07*sin(t))*(1.-.287*v);
      float theta=p*TAU+.228*sin(t+.68*seed);
      float x=r*sin(theta);
      float z=r*cos(theta);
      float lateral=v*(.36*sin(t*.53+seed)+.164*sin(phase*.6-v*7.+p*TAU));
      local=vec3(x+lateral,.038-span*v+.081*cos(t)*v,z+.134*v*cos(phase*.63-8.*v+19.*p));
      float width=(part<2.5?.096*(1.+.32*sin(v*91.+phase)):.011)*(1.-v*.86);
      float twist=part<2.5?6.*v+3.*p+.52*sin(t):.16*sin(t);
      local.xz+=vec2(cos(twist),sin(twist))*width*(u*2.-1.);
      if(part<2.5)local.xz+=vec2(-sin(twist),cos(twist))*.052*sin(v*51.+p*28.)*(1.-v);
    }else{
      local=vec3((zone.xy-.5)*vec2(4.9,4.37),0.);
    }
    local.xy=rotate2(local.xy,.158*cos(elapsed*.914+seed)+.071*sin(phase));
    local.yz=rotate2(local.yz,-.295+.119*cos(elapsed*.833+seed));
    vec3 world=center+size*local;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`;
const fragment = /* glsl */ `
  varying vec4 vZone;
  varying vec3 tint;
  varying float pulse,bright;
  uniform float bloom,age;
  const float TAU=6.2831853;
  void main() {
    float u=vZone.x,v=vZone.y,part=vZone.z;
    float a=u*TAU, strength=0.,white=0.;
    if(part<1.5) {
      float ridge=pow(.5+.5*cos(16.*a+.58*cos(v*5.)),12.);
      float vein=pow(.5+.5*cos(a*32.+1.21*sin(v*8.)),10.);
      float band=pow(.5+.5*cos(v*20.-age*3.21),8.);
      float edge=exp(-abs(v-.977)*39.);
      float crown=exp(-v*v*9.);
      float beading=pow(.5+.5*sin(a*48.),9.)*exp(-abs(v-.901)*41.);
      strength=.083+.117*pulse+.229*crown+.25*ridge*v+
          .166*vein*v+.051*band+.66*edge+1.08*beading;
      white=crown*.28+ridge*.21+edge*.81+beading;
      if(part>.5){
        strength=.04+.23*vein+.61*edge+.11*band;
        white+=.082;
      }
    } else if(part<2.5){
      float curls=.5+.5*sin(v*56.-age*2.26+vZone.w*7.);
      strength=(.142+.146*curls+.11*abs(u-.5))*(1.-v*v);
      white=.11+.22*curls;
    } else if(part<3.5){
      float glint=pow(.5+.5*sin(v*25.-age*3.51+vZone.w*19.),12.);
      strength=(.47+.44*glint)*(1.-v*.77);
      white=.21+.44*glint;
    } else {
      float r=length(vZone.xy-.5);
      strength=.326*exp(-r*r*23.)*(1.-smoothstep(.29,.5,r));
    }
    vec3 pigment=mix(tint,vec3(1.,.94,.915),clamp(white,0.,1.));
    gl_FragColor=vec4(pigment,strength*bright*bloom);
  }
`;

export function moonrise(uniforms: SuiteUniforms) {
  const geo = jellyfishShape();
  const rng = randomStream(2147);
  const birth: number[] = [],
    motion: number[] = [];
  function jelly(x: number, z: number, r: number, delay: number, speed: number, hue: number) {
    birth.push(x, z, r, delay);
    motion.push(rng(), speed, hue);
  }
  for (let i = 0; i < 24; i++) {
    jelly(
      (rng() - 0.54) * 13,
      -8 - rng() * 7,
      0.13 + rng() * 0.39,
      rng() * 8.6,
      0.52 + rng() * 0.58,
      rng(),
    );
  }
  jelly(-2.66, -6.98, 0.424, -0.18, 0.868, 0.14);
  jelly(0.84, -6.31, 0.604, -0.38, 0.711, 0.51);
  jelly(2.76, -7.138, 0.537, 0.132, 0.668, 0.18);
  jelly(-0.641, -5.221, 0.786, 1.22, 0.701, 0.73);
  jelly(-2.327, -5.973, 0.45, 2.78, 0.773, 0.311);
  jelly(1.312, -4.348, 0.463, 3.814, 0.652, 0.131);
  jelly(-0.067, -6.761, 0.526, 4.734, 0.781, 0.383);
  jelly(-2.743, -6.354, 0.613, 5.29, 0.73, 0.825);
  jelly(2.728, -6.583, 0.467, 5.267, 0.684, 0.687);
  jelly(-1.016, -4.514, 0.421, 6.532, 0.76, 0.91);
  jelly(0.736, -5.353, 0.539, 7.11, 0.836, 0.18);
  geo.setAttribute("birth", new THREE.InstancedBufferAttribute(new Float32Array(birth), 4));
  geo.setAttribute("motion", new THREE.InstancedBufferAttribute(new Float32Array(motion), 3));
  geo.instanceCount = birth.length / 4;
  const age = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, age },
    vertexShader: vertex,
    fragmentShader: fragment,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 7;
  mesh.visible = false;
  return {
    mesh,
    update(t: number) {
      mesh.visible = t < BLOOM_LENGTH;
      age.value = t;
      uniforms.bloom.value =
        THREE.MathUtils.smoothstep(t, 0.044, 1.91) *
        (1 - THREE.MathUtils.smoothstep(t, 12.22, BLOOM_LENGTH));
    },
  };
}
