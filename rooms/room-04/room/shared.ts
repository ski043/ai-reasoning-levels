import * as THREE from "three";

/** Uniforms every shader in and around the room shares, so one lamp lights everything. */
export const U = {
  uTime: { value: 0 },
  uAng: { value: 0 }, // where the beams point
  uLamp: { value: 1 }, // the great lamp
  uSmall: { value: 1 }, // reading lamps and candles
  uSea: { value: 1 }, // glow coming in from outside
  uBio: { value: 0 }, // bioluminescence
  uPush: { value: 0 }, // horn blast shoving the water outwards
  uLampCol: { value: new THREE.Color(1.0, 0.72, 0.42) },
  uSmallCol: { value: new THREE.Color(1.0, 0.55, 0.22) },
  uSeaCol: { value: new THREE.Color(0.06, 0.26, 0.36) },
};

export const LAMP_Y = 3.56;

export const NOISE = /* glsl */ `
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float hash3(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float vn3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p=p*2.03+17.; a*=.5; } return s; }
float fbm3(vec3 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn3(p); p=p*2.03+17.; a*=.5; } return s; }
`;

/** How much of the lighthouse beam reaches a point in the sea, and what the water does to it. */
export const SEA = /* glsl */ `
uniform float uTime,uAng,uLamp,uSea,uBio,uPush;
uniform vec3 uLampCol;
float beamAt(float a,float k){ float d=abs(mod(a-uAng+.7853982,1.5707963)-.7853982); return exp(-d*d*k); }
vec3 beamLight(vec3 p){
  float r=length(p.xz); float a=atan(p.z,p.x);
  float h=(p.y-${LAMP_Y.toFixed(2)}-r*.0)/(1.2+r*.2);
  float b=beamAt(a,90.)*exp(-h*h)*7.5*exp(-r*.016);
  float halo=.55*exp(-r*.09);
  return uLampCol*uLamp*(b+halo)*exp(-r*vec3(.030,.008,.006));
}
vec3 fogColor(vec3 dir){
  float up=dir.y*.5+.5;
  vec3 c=mix(vec3(.0015,.007,.012),vec3(.008,.040,.058),smoothstep(.30,.95,up));
  c+=uLampCol*vec3(.35,.8,.9)*uLamp*.018*(1.-abs(dir.y));
  return c*uSea;
}
vec3 throughWater(vec3 c,vec3 p){
  vec3 v=p-cameraPosition; float d=length(v);
  c*=exp(-d*vec3(.030,.010,.008));
  return mix(fogColor(v/d),c,exp(-d*.016));
}
`;

export type SeaOptions = {
  uniforms?: Record<string, THREE.IUniform>;
  /** Declarations placed before both mains. */
  common?: string;
  /** GLSL that may change `vec3 p` and `vec3 n` (object space). */
  vertex?: string;
  /** GLSL that may change `vec3 alb`, `vec3 N`, `vec3 glow`, `float spec`. */
  fragment?: string;
  side?: THREE.Side;
};

/** A matte surface under water, lit by the beam, the sea and whatever glows. */
export function seaMaterial({ uniforms = {}, common = "", vertex = "", fragment = "", side = THREE.FrontSide }: SeaOptions) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, ...uniforms },
    side,
    vertexShader: `
      ${NOISE}
      varying vec3 vP,vN,vO; varying vec2 vUv; varying float vI;
      uniform float uTime,uBio,uPush; ${common}
      void main(){
        vec3 p=position,n=normal; vUv=uv; vO=position; vI=0.;
        mat4 im=mat4(1.);
        #ifdef USE_INSTANCING
          im=instanceMatrix; vI=fract(im[3].x*7.13+im[3].z*3.71);
        #endif
        ${vertex}
        vec4 w=modelMatrix*im*vec4(p,1.);
        vP=w.xyz; vN=normalize(mat3(modelMatrix)*mat3(im)*n);
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: `
      ${NOISE} ${SEA}
      varying vec3 vP,vN,vO; varying vec2 vUv; varying float vI; ${common}
      void main(){
        vec3 N=normalize(vN)*(gl_FrontFacing?1.:-1.); vec3 alb=vec3(.3),glow=vec3(0.); float spec=.1;
        ${fragment}
        vec3 L=normalize(vec3(0.,${LAMP_Y.toFixed(2)},0.)-vP); vec3 V=normalize(cameraPosition-vP);
        vec3 amb=vec3(.014,.055,.072)*uSea*(.35+.65*(N.y*.5+.5));
        vec3 bl=beamLight(vP);
        vec3 c=alb*(amb*2.2+bl*(.18+.82*max(dot(N,L),0.)));
        c+=bl*spec*pow(max(dot(N,normalize(L+V)),0.),40.);
        c+=glow;
        gl_FragColor=vec4(throughWater(c,vP),1.);
      }`,
  });
}

export function mulberry(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
