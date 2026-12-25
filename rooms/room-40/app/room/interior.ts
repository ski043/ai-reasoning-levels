import * as THREE from "three";
import type { Booking } from "@/lib/stays";
import { printTicket } from "./ticket";

type Carriage = {
  vertices: number;
  indices: number;
  groups: [number, number, string][];
  halos: number[][];
  lamps: number[][];
  steam: number[][];
};

export type RoomUniforms = {
  clockTime: { value: number };
  lights: { value: number };
  flight: { value: number };
};

const root = "/carriage/";
const vertex = /* glsl */ `
  attribute vec2 lightingUV;
  attribute vec3 pigment;
  attribute vec3 finish;
  varying vec2 vUV;
  varying vec2 lightUV;
  varying vec3 worldPosition;
  varying vec3 normalW;
  varying vec3 color;
  varying vec3 props;
  void main() {
    vUV = uv;
    lightUV = lightingUV;
    worldPosition = position;
    normalW = normal;
    color = pigment;
    props = finish;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
  }
`;

const fragment = /* glsl */ `
  varying vec3 worldPosition;
  varying vec3 normalW;
  varying vec3 color;
  varying vec3 props;
  varying vec2 vUV;
  varying vec2 lightUV;
  uniform sampler2D printMap;
  uniform sampler2D gold;
  uniform sampler2D blue;
  uniform float lights;
  uniform float flight;
  uniform float clockTime;
  uniform vec4 lampPos[NUM_LAMPS];
  uniform vec4 lampPower[NUM_LAMPS];

  vec3 film(vec3 x) {
    return clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),0.,1.);
  }

  // Project the polished surfaces onto the carriage walls. The sharp bands
  // cut by the mullions read as curved reflections on brass and glass.
  vec3 reflectedWindows(vec3 ray, float gloss) {
    vec3 d=ray+vec3(.000013);
    vec3 hit=(sign(d)*vec3(3.052,1.946,4.606)+vec3(0.,1.817,0.)-worldPosition)/d;
    float distanceToWall=min(min(hit.x,hit.y),hit.z);
    vec3 p=worldPosition+d*distanceToWall;
    float blur=.013+.14*(1.-gloss);
    float edge=max(abs(p.x)-2.635,abs(p.y-1.938)-1.214);
    float frame=max(abs(abs(p.x)-1.56)-.053,0.);
    float rear=(1.-smoothstep(-blur,blur,edge))*smoothstep(.0,blur,frame)*(1.-smoothstep(-4.59,-4.47,p.z));
    float side=smoothstep(2.94,3.04,abs(p.x))*(1.-smoothstep(-blur,blur,abs(p.y-1.633)-.763));
    side*=1.-smoothstep(1.35,1.45,abs(p.z+.11));
    side*=smoothstep(.012,.078,abs(p.y-2.12))*smoothstep(.02,.081,abs(abs(p.z+.11)-.711));
    return vec3(.364,.59,.976)*(rear+side)*(.88+.25*sin(p.y*2.25));
  }
  void main() {
    vec3 N = normalize(normalW);
    vec3 V = normalize(cameraPosition - worldPosition);
    vec3 R = reflect(-V,N);
    float nv = clamp(dot(N,V),0.,1.);
    float edge = 1. - nv;
    float metallic = props.y;
    float gloss = max(0.,props.x);
    float velvet = max(0.,-props.x);
    float emission = props.z;
    vec3 albedo = color;
    #ifdef PRINT
      vec4 printed = texture2D(printMap,vUV);
      if (printed.a < .42) discard;
      albedo *= printed.rgb;
    #endif
    albedo = pow(albedo,vec3(2.2));
    vec3 windowLight = texture2D(blue,lightUV).rgb*(255./96.);
    vec3 cabinLight = texture2D(gold,lightUV).rgb*(255./96.);
    vec3 skyTint = mix(vec3(1.),vec3(.77,1.38,1.51),flight);
    vec3 illumination = windowLight*windowLight*skyTint * vec3(.62,.65,.75)
      + cabinLight*cabinLight*lights*vec3(.83,.68,.52);
    illumination *= .6+.38*smoothstep(.0,2.4,dot(illumination,vec3(.65,.25,.1)));
    
    vec3 diffuse = albedo*illumination*(1.-metallic*.56);
    // Woven cloth catches light along the silhouette.
    diffuse += velvet*edge*edge*sqrt(albedo)*(.1+.76*illumination);
    vec3 shine = vec3(0.);
    float power = mix(18.,118.,gloss);
    if (gloss > .01) {
      for(int i=0; i<NUM_LAMPS; ++i) {
        vec3 ray = lampPos[i].xyz - worldPosition;
        float d2 = dot(ray,ray);
        float angle = max(0.,dot(R,ray)*inversesqrt(.0001+d2));
        float exponent = power/(1.+14.*lampPos[i].w*lampPos[i].w/(.6+d2));
        float hotspot = pow(angle,exponent);
        vec3 powerRGB = lampPower[i].xyz*mix(1.,lights,lampPower[i].w);
        shine += hotspot*powerRGB/(.32+d2);
      }
      float sky = smoothstep(.32,.91,abs(R.x)) + smoothstep(.53,.95,-R.z);
      sky *= smoothstep(-.52,-.14,R.y)*(1.-smoothstep(.22,.83,R.y));
      vec3 env = .37*illumination + vec3(.16,.35,.61)*sky + lights*vec3(.39,.18,.045)*max(0.,R.y);
      vec3 chrome = mix(vec3(.34),albedo,metallic);
      diffuse += gloss*gloss*(.24+.92*metallic)*chrome*shine;
      diffuse += env*(metallic*albedo*.36 + (.196*edge*edge+.009)*gloss);
      if(gloss>.56){
        float rim=.36+.74*pow(edge,2.);
        vec3 specular=mix(vec3(.24),albedo,metallic);
        diffuse+=reflectedWindows(R,gloss)*specular*gloss*rim;
        float stripe=exp(-abs(R.y-.517)*6.3);
        diffuse+=vec3(.94,.637,.289)*stripe*specular*gloss*(lights*.41+.07);
        diffuse+=gloss*gloss*(.94*metallic+.284)*shine*mix(albedo,vec3(.784,.56,.36),.27);
      }
    }
    float energy=emission<0.?-emission*lights:emission;
    diffuse += albedo*energy;
    vec3 hearth=worldPosition-vec3(2.094,.47,2.854);
    float fire=1./(1.+4.3*dot(hearth,hearth));
    diffuse+=albedo*vec3(.43,.175,.026)*fire*(1.1+.37*sin(clockTime*8.)+.32*sin(clockTime*14.785));
    vec3 mapped = pow(film(diffuse*.608),vec3(1./2.2));
    mapped = mix(mapped,vec3(dot(mapped,vec3(.23,.63,.14))),.073);
    vec3 lifted = mapped*.987 + vec3(.014,.01,.017);
    gl_FragColor = vec4(lifted,1.);
  }
`;

async function interiorMesh(info: Carriage, uniforms: RoomUniforms, renderer: THREE.WebGLRenderer) {
  const loader = new THREE.TextureLoader();
  async function map(name: string, lighting = false) {
    const image = await loader.loadAsync(root + name + ".webp");
    if (lighting) {
      image.flipY = false;
      image.generateMipmaps = false;
      image.minFilter = THREE.LinearFilter;
    } else {
      image.wrapS = image.wrapT = THREE.RepeatWrapping;
      image.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    }
    return image;
  }

  const [response, gold, blue, textures] = await Promise.all([
    fetch(root + "interior.bin"),
    map("gold", true),
    map("blue", true),
    Promise.all(info.groups.map(([, , name]) => (name ? map(name) : null))),
  ]);
  if (!response.ok || !response.body) throw new Error("Missing cabin geometry");
  const data = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const shorts = new Int16Array(data);
  const positive = new Uint16Array(data);
  const bytes = new Uint8Array(data);
  const signed = new Int8Array(data);
  const attrs = new Float32Array(info.vertices * 16);
  for (let i = 0; i < info.vertices; i++) {
    const offset = 14 * i,
      dst = i * 16;
    for (let j = 0; j < 3; j++) {
      attrs[dst + j] = shorts[offset + j] / 4096;
      attrs[dst + j + 3] = shorts[offset + j + 3] / 32767;
      attrs[dst + j + 10] = bytes[2 * offset + j + 18] / 255;
    }
    for (let j = 0; j < 2; j++) {
      attrs[dst + 6 + j] = shorts[offset + 6 + j] / 1024;
      attrs[dst + 8 + j] = positive[offset + 11 + j] / 65535;
    }
    attrs[dst + 13] = signed[2 * offset + 16] / 127;
    attrs[dst + 14] = bytes[2 * offset + 17] / 255;
    attrs[dst + 15] = shorts[offset + 13] / 64;
  }
  const indices = new Uint32Array(data, info.vertices * 28, info.indices);
  for (let i = 1; i < indices.length; i++) indices[i] += indices[i - 1];
  const geometry = new THREE.BufferGeometry();
  const buffer = new THREE.InterleavedBuffer(attrs, 16);
  function attr(name: string, size: number, start: number) {
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, start));
  }
  attr("position", 3, 0);
  attr("normal", 3, 3);
  attr("uv", 2, 6);
  attr("lightingUV", 2, 8);
  attr("pigment", 3, 10);
  attr("finish", 3, 13);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  const lamps = info.lamps.slice(0, 18);
  const lampPos = { value: lamps.map((l) => new THREE.Vector4().fromArray(l)) };
  const lampPower = { value: lamps.map((l) => new THREE.Vector4().fromArray(l, 4)) };
  const materials = info.groups.map(([offset, count, name], i) => {
    geometry.addGroup(offset, count, i);
    return new THREE.ShaderMaterial({
      uniforms: {
        ...uniforms,
        lampPos,
        lampPower,
        gold: { value: gold },
        blue: { value: blue },
        printMap: { value: textures[i] },
      },
      defines: { NUM_LAMPS: lamps.length, ...(name ? { PRINT: 1 } : {}) },
      vertexShader: vertex,
      fragmentShader: fragment,
      side: THREE.DoubleSide,
    });
  });

  return new THREE.Mesh(geometry, materials);
}

function addGlows(scene: THREE.Scene, halos: number[][], uniforms: RoomUniforms) {
  const geo = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(1, 1);
  geo.index = plane.index;
  geo.setAttribute("position", plane.attributes.position);
  const pos: number[] = [],
    colors: number[] = [],
    modes: number[] = [];
  for (const a of halos) {
    pos.push(...a.slice(0, 4));
    colors.push(...a.slice(4, 8));
    modes.push(a[8]);
  }
  geo.setAttribute("source", new THREE.InstancedBufferAttribute(new Float32Array(pos), 4));
  geo.setAttribute("radiance", new THREE.InstancedBufferAttribute(new Float32Array(colors), 4));
  geo.setAttribute("mode", new THREE.InstancedBufferAttribute(new Float32Array(modes), 1));
  geo.instanceCount = halos.length;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    depthWrite: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float clockTime;
      uniform float lights;
      attribute vec4 source;
      attribute vec4 radiance;
      attribute float mode;
      varying vec4 tint;
      varying vec2 coord;
      void main(){
        vec4 center=viewMatrix*vec4(source.xyz,1.);
        center.xyz-=normalize(center.xyz)*(.194*source.w);
        center.xy+=position.xy*source.w;
        coord=position.xy*2.;
        tint=radiance;
        if(mode==1.) tint.a*=lights;
        if(mode==2.) tint.a*=.79+.21*sin(clockTime*2.1+source.x*31.+source.y*75.);
        if(mode==3.) tint.a*=.84+.16*sin(clockTime*4.1);
        gl_Position=projectionMatrix*center;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 tint;
      varying vec2 coord;
      void main(){
        float d=length(coord);
        float falloff=max(0.,1.-d);
        float energy=falloff*falloff*(.48+.56*exp(-12.*d));
        gl_FragColor=vec4(tint.rgb,energy*tint.a);
      }
    `,
  });
  const haze = new THREE.Mesh(geo, mat);
  haze.frustumCulled = false;
  haze.renderOrder = 5;
  scene.add(haze);
}

export async function furnish(scene: THREE.Scene, uniforms: RoomUniforms, renderer: THREE.WebGLRenderer) {
  const info: Carriage = await (await fetch(root + "scene.json")).json();
  const cabin = await interiorMesh(info, uniforms, renderer);
  scene.add(cabin);
  addGlows(scene, info.halos, uniforms);
  const ticket = cabin.material[info.groups.findIndex((group) => group[2] === "ticket")].uniforms.printMap;
  const original: THREE.Texture = ticket.value;
  return {
    steam: info.steam,
    displayPass(stay?: Booking) {
      if (ticket.value !== original) ticket.value.dispose();
      ticket.value = stay ? printTicket(stay, original.anisotropy) : original;
    },
  };
}
