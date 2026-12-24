import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { grain, random, textile } from "./art";

export const PI = Math.PI,
  tau = 2 * PI;
export const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export type XYZ = [number, number, number];
export const wood = 1,
  cloth = 2,
  gold = 3,
  lit = 4,
  lamp = 5,
  ruby = 6,
  lacquer = 7,
  fire = 8;
export const brass = "#d39446",
  walnut = "#79402a",
  dark = "#412323",
  red = "#b72c32",
  pine = "#134943",
  cream = "#ffe7bc";
type Style = "rug" | "throw" | "cushion" | "print" | "base";

const vert = `
attribute vec4 paint;
varying vec3 p,n;
varying vec4 tint;
varying vec2 coord;
void main(){
  tint=paint;coord=uv;
  p=(modelMatrix*vec4(position,1.)).xyz;
  n=mat3(modelMatrix)*normal;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

const frag = `
varying vec3 p,n;
varying vec4 tint;
varying vec2 coord;
uniform sampler2D noiseTex, pattern;
uniform float power, time, magic;
vec3 N,V,base;
float gloss;
vec3 bulb(vec3 pos, vec3 color, float fall){
  vec3 d=pos-p;
  float d2=dot(d,d);
  vec3 L=d*inversesqrt(d2+.001);
  float diff=max(0.,dot(L,N)*.78+.22);
  float spec=max(0.,dot(normalize(L+V),N));
  return color*(base*(diff+.06)+gloss*pow(spec,32.)+gloss*.25*pow(spec,6.))/(1.+fall*d2);
}
void main(){
  N=normalize(n);
  V=normalize(cameraPosition-p);
  float mode=floor(tint.a+.5);
  base=tint.rgb;
  #ifdef PATTERN
    base*=texture2D(pattern,coord).rgb;
  #endif
  vec2 grainUV=vec2(dot(p,vec3(.55,.041,.53)),dot(p,vec3(.041,1.45,.07)))+coord*.2;
  if(abs(N.y)>.6) grainUV=vec2(.4*p.x,1.55*p.z)+.06*coord;
  vec3 noise=texture2D(noiseTex,grainUV).rgb;
  if(mode==1.)base*=.48+noise.r*.81+noise.g*.07;
  if(mode==2.)base*=.82+.26*noise.g+.06*noise.b;
  if(mode==6.)base*=1.+.16*sin(4.*time);
  gloss=mode==3.?1.1:mode==7.||mode==6.?.68:mode==1.?.105:.032;
  float rim=pow(1.-abs(clamp(dot(V,N),-1.,1.)),3.);
  float edge=clamp(min(5.-abs(p.x),min(p.y,5.-abs(p.z)))*2.,0.,1.);
  float ao=.64+.36*edge;
  if(abs(N.y)<.1)ao=.65+.35*smoothstep(0.,.7,p.y);
  vec3 col=base*(vec3(.115,.166,.28)+vec3(.252,.182,.123)*power)*(.86+.14*N.y)*ao;
  col+=bulb(vec3(0.,3.,-5.6),vec3(.22,.54,.91)*1.55,.15);
  col+=bulb(vec3(-3.02,1.65,-2.59),vec3(1.,.46,.135)*1.95,.85);
  col+=bulb(vec3(-4.32,.7,1.),vec3(1.,.36,.09)*(2.3+.11*sin(time*9.)),1.25);
  col+=bulb(vec3(-1.32,1.,-.16),vec3(1.,.35,.1)*.94,4.);
  col+=power*(
    bulb(vec3(2.72,2.74,-3.44),vec3(1.,.62,.27)*3.3,1.18)+
    bulb(vec3(4.1,1.6,.48),vec3(1.,.56,.24)*3.2,1.38)+
    bulb(vec3(-3.92,2.95,3.54),vec3(1.,.59,.29)*2.45,.85)+
    bulb(vec3(.3,3.93,1.4),vec3(1.,.71,.49)*1.04,.16));
  col+=magic*bulb(vec3(0.,2.3,-1.),vec3(.16,1.,.86),.3);
  col+=base*rim*(mode==2.?.23:.07);
  if(mode==3.||mode==7.||mode==6.){
    vec3 R=reflect(-V,N);
    float sky=smoothstep(.86,.965,dot(R,normalize(vec3(0.,2.6,-5.)-p)));
    float reflection=.9*sky+.31*pow(max(0.,R.y),4.)+.26*pow(max(0.,dot(R,vec3(-.69,.72,.07))),19.)+.65*rim;
    col+=reflection*(mode==3.?base:vec3(.36,.48,.61))*(.55+.45*power);
    if(mode==3.)col*=vec3(1.,.9,.68);
  }
  if(mode==4.)col=base*1.25;
  if(mode==5.)col=mix(base*.25,base*(1.08+.24*N.y),power);
  if(mode==6.)col=col*vec3(.74,.44,.4)+vec3(.57,.0,.0);
  if(mode==8.)col=base*(1.15+.18*sin(17.*p.x+11.*p.z+time*8.));
  if(mode==0. && p.z< -4.92){
    float edgeLight=abs(length(p.xy-vec2(0.,2.56))-2.18);
    col+=vec3(.12,.067,.018)*exp(-edgeLight*3.);
    col*=.87+.11*noise.g;
  }
  if(mode==1. && p.y<.002 && N.y>.9){
    col+=vec3(.06,.12,.18)*exp(-abs(p.x)*1.61);
  }
  col+=.16*max(vec3(0.),col-1.).rrr;
  gl_FragColor=vec4(col,1.);
}`;

export class Studio {
  scene = new T.Scene();
  rand = random(247);
  power = { value: 1 };
  time = { value: 0 };
  magic = { value: 0 };
  noiseTex = { value: grain() };
  batches = new Map<Style, T.BufferGeometry[]>();
  flares: number[] = [];
  textures: T.Texture[] = [this.noiseTex.value];
  style: Style = "base";
  parent = new T.Matrix4();
  group(pos: XYZ, rotation: XYZ, fn: () => void) {
    const last = this.parent;
    this.parent = last
      .clone()
      .multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rotation)).setPosition(...pos));
    fn();
    this.parent = last;
  }
  pattern(style: Style, fn: () => void) {
    this.style = style;
    fn();
    this.style = "base";
  }
  add(
    geo: T.BufferGeometry,
    pos: XYZ,
    color: string,
    mode = 0,
    rot: XYZ = [0, 0, 0],
    scale: XYZ = [1, 1, 1],
    q?: T.Quaternion,
  ) {
    const mat = new T.Matrix4().compose(
      vec(...pos),
      q || new T.Quaternion().setFromEuler(new T.Euler(...rot)),
      vec(...scale),
    );
    geo.applyMatrix4(mat.premultiply(this.parent));
    if (!geo.index) geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, i) => i));
    const rgb = new T.Color(color).convertLinearToSRGB();
    const attrs = new Float32Array(geo.attributes.position.count * 4);
    for (let i = 0; i < attrs.length; i += 4) {
      attrs[i] = rgb.r;
      attrs[i + 1] = rgb.g;
      attrs[i + 2] = rgb.b;
      attrs[i + 3] = mode;
    }
    geo.setAttribute("paint", new T.BufferAttribute(attrs, 4));
    const list = this.batches.get(this.style) || [];
    list.push(geo);
    this.batches.set(this.style, list);
  }
  box = (pos: XYZ, size: XYZ, c: string, m = 0, r = 0, rot: XYZ = [0, 0, 0]) => {
    this.add(r ? new RoundedBoxGeometry(...size, 1, r) : new T.BoxGeometry(...size), pos, c, m, rot);
  };
  ball = (pos: XYZ, size: XYZ, c: string, m = 0, rot: XYZ = [0, 0, 0], seg = 16) => {
    this.add(new T.SphereGeometry(1, seg, Math.ceil(seg * 0.68)), pos, c, m, rot, size);
  };
  cyl = (
    pos: XYZ,
    top: number,
    bottom: number,
    h: number,
    c: string,
    m = 0,
    rot: XYZ = [0, 0, 0],
    segments = 32,
  ) => {
    this.add(new T.CylinderGeometry(top, bottom, h, segments), pos, c, m, rot);
  };
  ring = (pos: XYZ, r: number, thick: number, c: string, m = 0, rot: XYZ = [0, 0, 0], segments = 64) => {
    this.add(new T.TorusGeometry(r, thick, 8, segments), pos, c, m, rot);
  };
  line = (a: XYZ, b: XYZ, r: number, c: string, m = 0, r2 = r, seg = 8) => {
    const start = vec(...a),
      end = vec(...b),
      diff = end.clone().sub(start);
    this.add(
      new T.CylinderGeometry(r2, r, diff.length(), seg),
      start.lerp(end, 0.5).toArray(),
      c,
      m,
      undefined,
      undefined,
      new T.Quaternion().setFromUnitVectors(vec(0, 1, 0), diff.normalize()),
    );
  };
  path = (points: XYZ[], r: number, c: string, m = 0) => {
    this.add(
      new T.TubeGeometry(new T.CatmullRomCurve3(points.map((a) => vec(...a))), points.length * 3, r, 7),
      [0, 0, 0],
      c,
      m,
    );
  };
  glow = (pos: XYZ, r: number, c: string, strength: number, switched = 0) => {
    this.flares.push(
      ...vec(...pos)
        .applyMatrix4(this.parent)
        .toArray(),
      r,
      ...new T.Color(c).convertLinearToSRGB().toArray(),
      strength,
      switched,
    );
  };
  shadow = (pos: XYZ, w: number, d: number, opacity = 0.76) => {
    const geo = new T.PlaneGeometry(w, d);
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { strength: { value: opacity } },
      vertexShader:
        "varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:
        "varying vec2 v;uniform float strength;void main(){gl_FragColor=vec4(.037,.009,.02,strength*(1.-smoothstep(.14,.5,length(v-.5))));}",
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.rotation.x = -PI / 2;
    mesh.position.set(...pos);
    mesh.applyMatrix4(this.parent);
    this.scene.add(mesh);
  };
  material(style: Style = "base") {
    const pattern = style === "base" ? null : textile(style);
    if (pattern) this.textures.push(pattern);
    return new T.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      defines: pattern ? { PATTERN: 1 } : {},
      uniforms: {
        power: this.power,
        time: this.time,
        magic: this.magic,
        noiseTex: this.noiseTex,
        pattern: { value: pattern },
      },
    });
  }
  finish() {
    for (const [style, batch] of this.batches) {
      const merged = mergeGeometries(batch);
      this.scene.add(new T.Mesh(merged, this.material(style)));
      batch.forEach((g) => g.dispose());
    }
    this.batches.clear();
    const data = new T.InstancedInterleavedBuffer(new Float32Array(this.flares), 9);
    const geo = new T.InstancedBufferGeometry().copy(
      new T.PlaneGeometry() as unknown as T.InstancedBufferGeometry,
    );
    geo.instanceCount = this.flares.length / 9;
    geo.setAttribute("center", new T.InterleavedBufferAttribute(data, 3, 0));
    geo.setAttribute("radius", new T.InterleavedBufferAttribute(data, 1, 3));
    geo.setAttribute("col", new T.InterleavedBufferAttribute(data, 4, 4));
    geo.setAttribute("light", new T.InterleavedBufferAttribute(data, 1, 8));
    const mesh = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        uniforms: { time: this.time, power: this.power },
        vertexShader: `attribute vec3 center;attribute float radius,light;attribute vec4 col;
        varying vec4 color;varying vec2 v;uniform float power,time;
        void main(){v=uv-.5;color=col;color.a*=light>.5?power:(.91+.09*sin(time*2.8+center.y*16.+center.z));
        vec4 eye=modelViewMatrix*vec4(center,1.);
        eye.xy+=position.xy*radius;
        eye.z+=min(.19,radius*.21);
        gl_Position=projectionMatrix*eye;}`,
        fragmentShader: `varying vec4 color;varying vec2 v;
        void main(){float d=length(v)*2.;gl_FragColor=vec4(color.rgb,color.a*pow(max(0.,1.-d),3.));}`,
      }),
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    this.scene.add(mesh);
  }
}
