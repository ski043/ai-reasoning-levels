import * as T from "three";

export type XYZ = [number, number, number];
export const randomSource = (initial: number) => {
  let seed = initial;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
};

export const shade = (color: number, amount: number) => {
  const ch = (bits: number) => Math.min(255, Math.round(((color >> bits) & 255) * amount));
  return ch(16) * 65536 + ch(8) * 256 + ch(0);
};

export const LAMP = 1,
  LIT = 2,
  WOOD = 3,
  DECK = 4,
  SOFT = 5,
  RED = 6,
  GOLD = 8;
export type Shader = T.ShaderMaterial;

// One instanced draw for a whole piece of scenery. Positions are given at the
// middle of each block, so models can also be rotated about their local origin.
export class Blocks {
  centers: number[] = [];
  sizes: number[] = [];
  colors: number[] = [];
  add(x: number, y: number, z: number, w: number, h: number, d: number, color: number, kind = 0) {
    this.centers.push(x, y, z);
    this.sizes.push(w, h, d);
    this.colors.push((color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, kind);
  }

  // Convenience for architecture given by two opposing corners.
  fill(x: number, y: number, z: number, X: number, Y: number, Z: number, color: number, kind = 0) {
    this.add((x + X) / 2, (y + Y) / 2, (z + Z) / 2, Math.abs(X - x), Math.abs(Y - y), Math.abs(Z - z), color, kind);
  }

  build(parent: T.Object3D, shader: Shader, x = 0, y = 0, z = 0, yaw = 0) {
    const box = new T.BoxGeometry();
    const geo = new T.InstancedBufferGeometry();
    geo.index = box.index;
    geo.setAttribute("position", box.attributes.position);
    geo.setAttribute("normal", box.attributes.normal);
    geo.setAttribute("origin", new T.InstancedBufferAttribute(new Float32Array(this.centers), 3));
    geo.setAttribute("extent", new T.InstancedBufferAttribute(new Float32Array(this.sizes), 3));
    geo.setAttribute("tint", new T.InstancedBufferAttribute(new Float32Array(this.colors), 4));
    geo.instanceCount = this.centers.length / 3;
    geo.boundingBox = new T.Box3()
      .setFromArray(this.centers)
      .expandByScalar(Math.max(0, ...this.sizes.slice(0, 20000)));
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new T.Sphere());
    const object = new T.Mesh(geo, shader);
    object.position.set(x, y, z);
    object.rotation.y = yaw;
    parent.add(object);
    return object;
  }
}

export function uniforms() {
  return { clock: { value: 0 }, power: { value: 1 }, party: { value: 0 } };
}
export type Uniforms = ReturnType<typeof uniforms>;

const vertexShader = /* glsl */ `
  attribute vec3 origin,extent;
  attribute vec4 tint;
  uniform float clock;
  varying vec3 p, n;
  varying vec4 c;
  void main() {
    vec3 pos = origin + position * extent;
    #ifdef WHALE
      float t = (pos.x + 4.0) * 0.125;
      pos.z += sin(1.8*clock-5.0*t)*t*t*1.35;
      pos.y += sin(1.8*clock-5.0*t)*t*t*0.12;
    #endif
    #ifdef FISH
      pos.z += 0.12*sin(clock*6.0-4.0*pos.x)*pos.x;
    #endif
    #ifdef KELP
      pos.x += 0.08 * sin(clock*0.9+pos.x*0.5+pos.y+pos.z)*max(0.0,pos.y+1.0);
    #endif
    vec4 world = modelMatrix * vec4(pos,1.);
    p = world.xyz;
    n = normalize(mat3(modelMatrix)*normal);
    c = tint;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 p,n;
  varying vec4 c;
  uniform float clock,power,party;
  float hash(vec2 v) {
    vec3 q = fract(v.xyx * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float spot(vec3 source,vec3 coord,float radius) {
    vec3 v = source - coord;
    return max(0.,0.45+0.55*dot(n,normalize(v)))/(1.+dot(v,v)*radius);
  }
  float ripples(vec2 uv) {
    vec2 f = floor(uv*22.0)/22.;
    float t = clock * 0.55;
    float a = sin(4.0*f.x+1.5*sin(3.5*f.y+t)+t)+sin(f.y*5.0+sin(4.0*f.x-t*0.8)+0.6*t);
    return pow(1.0-min(abs(a*0.55),1.),6.);
  }
  void main() {
    vec3 base = c.rgb;
    float kind = c.w;
    vec2 uv = vec2(p.x+n.x*p.z,p.y+abs(n.y)*p.z);
    float grain = hash(floor(uv*32.));
    float top = max(n.y,0.);
    vec3 color;
    #ifdef OCEAN
      float amount = 0.78 + 0.28*n.y -0.13*n.x + 0.06*n.z;
      color = base * amount;
      color += vec3(0.12,0.23,0.24)*top*(0.5+ripples(p.xz+p.y*0.42));
      color += vec3(0.035,0.095,0.16)*smoothstep(-1.5,4.0,p.y);
      if (kind==2.0) color = base;
      float depth = max(0.,-p.z-4.);
      vec3 haze = mix(vec3(0.018,0.13,0.32),vec3(0.015,0.55,0.74),smoothstep(-3.,8.,p.y));
      #ifdef WHALE
        depth *= 0.54;
        color += vec3(0.,0.04,0.08)*top;
      #endif
      color = mix(color,haze,1.-exp(-depth*0.044));
      color += party*vec3(0.085,0.,0.105);
    #else
      float face = 0.782+0.226*n.y+0.046*n.z-0.065*n.x;
      if (kind==3. || kind==4.) {
        vec2 board = kind==4. ? uv.yx : uv;
        float g = hash(floor(board*vec2(2.5,52.)+floor(board.yy*52.)*0.331));
        base *= 0.88 + 0.19*g + 0.045*grain;
      } else if (kind==5.) {
        base *= 0.93 + 0.10*grain;
      }
      float lamp = spot(vec3(-3.17,1.804,-1.82),p,1.75);
      float desk = spot(vec3(3.12,1.85,-1.68),p,1.8);
      float cabin = spot(vec3(0.,3.65,2.85),p,0.36);
      float lantern = spot(vec3(abs(p.x)-3.662,1.07,3.4),vec3(0.,p.y,p.z),2.4);
      float red = spot(vec3(2.015,1.211,-0.09),p,9.);
      float blue = (0.74+0.26*dot(n,normalize(vec3(-p.x*0.42,1.8-p.y,-4.-p.z)))) /
                    (1.+0.135*(p.z+2.8)*(p.z+2.8));
      vec3 ambient = vec3(0.116,0.193,0.375)+power*vec3(0.419,0.305,0.211);
      vec3 warm = vec3(1.0,0.55,0.19) * power * (lamp*1.97+desk*1.78+cabin*1.16+lantern*2.1);
      vec3 cool = vec3(0.019,0.298,0.546)*blue;
      color = (ambient*face + cool + warm)*base;
      color += (warm*vec3(0.138,0.089,0.046)+cool*0.042);
      color += vec3(0.58,0.029,0.01)*red;
      float pattern = ripples(p.xz+p.y*0.5);
      color += blue*vec3(0.105,0.21,0.23)*pattern*(top+0.25)*(1.-power*0.56);
      if (kind==4.) {
        color += top*blue*vec3(0.02,0.124,0.163)*(0.6+grain*0.4);
      }
      if (kind==8.) {
        float stripe=pow(0.5+0.5*sin(dot(p,vec3(4.,2.8,4.))),6.);
        color += base*(0.12+stripe*0.27)*mix(0.26,1.,power);
      }
      if (kind==1.) color = mix(base*vec3(0.16,0.23,0.32)*face,base,power);
      if (kind==2.) color = base;
      if (kind==6.) color = base*face + vec3(0.33,0.,0.)*(0.8+0.2*sin(clock*3.));
      // Soft contact shadows on the deck and the bunk.
      if (p.y < .063 && top>.5) {
        vec2 q=abs(p.xz-vec2(-2.5,-.18))-vec2(1.78,1.154);
        float bed=dot(max(q,0.),max(q,0.));
        q=abs(p.xz-vec2(3.01,-1.66))-vec2(1.08,.485);
        float table=dot(max(q,0.),max(q,0.));
        q=abs(p.xz-vec2(2.015,-.09))-vec2(.3);
        float baseShadow=dot(max(q,0.),max(q,0.));
        float shade=min(min(bed*4.,table*3.),baseShadow*8.);
        color *= .44+.56*smoothstep(0.,1.,sqrt(shade));
        color *= .69+.31*smoothstep(.0,.66,3.06-abs(p.z-.67)*.86);
      }
      if (p.y>.90 && p.y<.961 && top>.5 && p.x<-1.) {
        vec2 q=(p.xz-vec2(-1.783,.137))*vec2(1.65,2.52);
        color *= .51+.49*smoothstep(.17,1.1,length(q));
      }
      color += vec3(0.32,0.01,0.21)*blue*party;
    #endif
    gl_FragColor = vec4(color,1.);
  }
`;

export function material(u: Uniforms, mode: "ROOM" | "OCEAN" | "WHALE" | "FISH" | "KELP" = "ROOM") {
  return new T.ShaderMaterial({
    uniforms: u,
    defines: mode === "ROOM" ? {} : { OCEAN: 1, [mode]: 1 },
    vertexShader,
    fragmentShader,
  });
}

export function glow(
  parent: T.Object3D,
  u: Uniforms,
  xyz: XYZ,
  size: number,
  color: number,
  strength: number,
  switched = true,
) {
  const m = new T.ShaderMaterial({
    blending: T.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...u,
      size: { value: size },
      strength: { value: strength },
      switched: { value: switched },
      tint: { value: new T.Color(color).convertLinearToSRGB() },
    },
    vertexShader: `
      varying vec2 point;
      uniform float size;
      void main() {
        point = uv - .5;
        vec4 p = modelViewMatrix * vec4(0.,0.,0.,1.);
        p.xy += point*size;
        p.z += 0.18;
        gl_Position = projectionMatrix*p;
      }`,
    fragmentShader: `
      varying vec2 point;
      uniform vec3 tint;
      uniform bool switched;
      uniform float power,strength;
      void main() {
        float r = length(point)*2.;
        float a = pow(max(0.,1.-r),3.);
        gl_FragColor=vec4(tint,a*strength*(switched ? power : 1.));
      }`,
  });
  const plane = new T.Mesh(new T.PlaneGeometry(1, 1), m);
  plane.position.set(...xyz);
  parent.add(plane);
  return plane;
}
