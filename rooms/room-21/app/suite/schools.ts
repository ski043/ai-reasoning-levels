import * as THREE from "three";
import { Skin } from "./animals";
import type { SuiteUniforms } from "./interior";
import { randomStream, waterShader } from "./water";

function fishShape(close: boolean) {
  const { sin, cos, PI, pow } = Math;
  const mesh = new Skin();
  const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  mesh.patch(
    0,
    close ? 17 : 7,
    close ? 12 : 6,
    (u, v) => {
      const h = pow(sin(PI * (u * 0.976 + 0.013)), 0.72) * (1.25 - u * 0.66) + 0.041 * u;
      return point(-0.49 + 0.806 * u, h * 0.194 * sin(PI * 2 * v), h * 0.107 * cos(PI * 2 * v));
    },
    true,
  );
  mesh.patch(1, 3, close ? 6 : 3, (u, v) => {
    const t = v * 2 - 1;
    return point(0.269 + u * (0.154 + 0.114 * t * t), t * (0.029 + 0.173 * u), 0);
  });
  mesh.patch(2, close ? 6 : 3, 1, (u, v) =>
    point(-0.269 + u * 0.438 + 0.139 * v, 0.112 - 0.033 * u + v * (0.169 - 0.113 * u), 0),
  );
  mesh.patch(3, 3, 1, (u, v) =>
    point(0.006 + u * 0.215 + 0.085 * v, -0.104 + 0.052 * u - v * (0.139 - 0.07 * u), 0),
  );
  if (close) {
    for (const s of [-1, 1]) {
      mesh.patch(4, 4, 2, (u, v) =>
        point(-0.206 + 0.217 * u, -0.011 - 0.093 * u + 0.052 * v, s * (0.081 + u * 0.105)),
      );
      mesh.oval(5, [-0.324, 0.039, 0.093 * s], [0.037, 0.036, 0.013], 9);
      mesh.oval(6, [-0.329, 0.042, 0.101 * s], [0.025, 0.026, 0.011], 9);
    }
  }
  return mesh.geometry();
}

const vertex = /* glsl */ `
  uniform float clock;
  attribute vec4 station, lane, groupInfo;
  attribute float kind;
  varying vec3 vWorld, vNormal,vLocal;
  varying float part, species, glint;
  void main(){
    part=kind;
    species=groupInfo.z;
    float id=groupInfo.w;
    float t=clock*lane.y+lane.x;
    vec3 origin=station.xyz+vec3(lane.z*sin(t),.081*sin(t*3.1+id)+.037*cos(1.17*clock+id*4.),lane.w*cos(t));
    vec2 direction=normalize(vec2(lane.z*cos(t),-lane.w*sin(t)));
    float turn=.122*cos(clock*.94+id);
    direction=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*direction;
    mat3 basis=mat3(vec3(-direction.x,0.,-direction.y),vec3(0.,1.,0.),vec3(direction.y,0.,-direction.x));
    vec3 p=position;
    p.y*=groupInfo.x;
    vLocal=p;
    float tail=sin(clock*groupInfo.y+id*7.-5.*p.x);
    p.z+=tail*(.022+.174*smoothstep(.06,.56,p.x));
    p.y+=.026*p.x*cos(clock*2.4+id);
    vWorld=origin+basis*p*station.w;
    vNormal=basis*normal;
    glint=pow(abs(sin(clock*.76+id*13.41)),19.);
    gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
  }
`;
const fragment = /* glsl */ `
  varying vec3 vWorld,vNormal,vLocal;
  varying float part,species,glint;
  ${waterShader}
  void main(){
    vec3 n=normalize(vNormal);
    if(dot(n,cameraPosition-vWorld)<0.)n=-n;
    float x=vLocal.x,y=vLocal.y;
    int k=int(part+.5);
    vec3 color=vec3(.12,.311,.41);
    if(species<.5) {
      color=mix(vec3(.52,.82,.852),vec3(.009,.106,.194),smoothstep(-.079,.093,y));
      color+=vec3(.25,.43,.32)*glint;
      if(k>0)color*=.47;
    }else if(species<1.5){
      color=mix(vec3(.871,.902,.716),vec3(.118,.524,.665),smoothstep(-.115,.117,y));
      if(abs(y-.014)<.021 || k==1||k==2)color=vec3(1.,.728,.134);
    }else if(species<2.5){
      color=mix(vec3(.976,.267,.044),vec3(1.,.624,.045),smoothstep(-.16,.16,y));
      float stripes=min(min(abs(x+.219+y*.31),abs(x+.01-.034*cos(y*18.))),abs(x-.219-y*.087));
      if(stripes<.067)color=vec3(.171,.123,.087);
      if(stripes<.046)color=vec3(.929,.953,.881);
      if(k==1 || k==4)color=vec3(1.,.571,.104);
    }else{
      color=vec3(.887,.923,.879);
      if(k==1|| k==2 || x>.186)color=vec3(.983,.726,.08);
      if(abs(x-.095-.16*y)<.074||abs(x+.219-y*.25)<.067)color=vec3(.028,.071,.135);
    }
    if(k==5)color=vec3(1.,.832,.48);
    if(k==6)color=vec3(.009,.027,.043);
    float light=.77+.30*n.y;
    vec3 outColor=color*light+glint*vec3(.109,.224,.269);
    outColor*=1.-bloom*.62;
    gl_FragColor=vec4(mist(outColor,vWorld),1.);
  }
`;

export function school(uniforms: SuiteUniforms, close: boolean) {
  const rng = randomStream(close ? 1211 : 899);
  const station: number[] = [],
    lane: number[] = [],
    groupInfo: number[] = [];
  function group(
    count: number,
    species: number,
    length: number,
    x: number,
    y: number,
    z: number,
    spread: number,
    radius: number,
    phase: number,
    speed: number,
  ) {
    for (let i = 0; i < count; i++) {
      const s = i / count - 0.5;
      const scale = length * (0.69 + rng() * 0.51);
      const shape = species === 0 ? 0.72 : species === 3 ? 1.29 : 1;
      station.push(
        x + s * spread,
        y + spread * ((rng() - 0.5) * 0.24 + 0.083 * Math.sin(s * 5)) + (rng() - 0.5) * 0.26,
        z + spread * (rng() - 0.5) * 0.39,
        scale,
      );
      lane.push(
        phase + (rng() - 0.5) * 0.223,
        speed,
        radius * (0.93 + 0.11 * rng()),
        Math.min(1.36, radius * 0.36),
      );
      groupInfo.push(shape, 7 + rng() * 6, species, rng() * 65);
    }
  }
  if (close) {
    group(4, 2, 0.245, -1.03, 1.07, -5.32, 1.38, 0.996, 0.22, 0.234);
    group(3, 3, 0.27, 1.34, 1.19, -5.873, 0.88, 1.04, 2.66, 0.31);
    group(6, 1, 0.283, 0.316, 1.49, -7.33, 2.39, 2.26, -1.96, 0.258);
    group(3, 2, 0.204, -0.238, 0.674, -4.413, 0.768, 0.826, 1.43, 0.444);
  } else {
    group(29, 0, 0.414, -3.25, 3.65, -14.8, 4.48, 5.04, -0.428, 0.168);
    group(38, 0, 0.315, 4.26, 3.01, -16.75, 5.104, 4.501, 2.737, 0.156);
    group(33, 0, 0.355, -2.3, 1.35, -12.817, 5.87, 4.39, 0.552, 0.234);
    group(16, 1, 0.31, 0.2, 1.44, -11.943, 3.83, 3.65, 0.727, 0.192);
    group(31, 0, 0.433, 4.1, 5.39, -16.68, 4.47, 6.66, 0.866, 0.121);
  }
  const source = fishShape(close);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(source.index);
  for (const [key, attr] of Object.entries(source.attributes)) geo.setAttribute(key, attr);
  for (const [name, values] of Object.entries({ station, lane, groupInfo })) {
    geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), 4));
  }
  geo.instanceCount = station.length / 4;
  const fish = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms },
      vertexShader: vertex,
      fragmentShader: fragment,
      side: THREE.DoubleSide,
    }),
  );
  return fish;
}
