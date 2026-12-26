import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { caustics, radial } from "./art";

export type V = [number, number, number];
export type Finish = {
  color: number;
  metal?: number;
  gloss?: number;
  glow?: number;
  map?: T.Texture;
  repeat?: [number, number];
};
export type Paint = Finish | number;
export const brass: Finish = { color: 0xeab367, metal: 0.9, gloss: 0.85 };
export const bronze: Finish = { color: 0x99603a, metal: 0.86, gloss: 0.66 };
export const gold: Finish = { color: 0xffcf78, metal: 0.72, gloss: 0.95 };
export const glow: Finish = { color: 0xffde8c, glow: 1 };
export const pearl: Finish = { color: 0xffefc9, glow: 1.15 };
export const enamel: Finish = { color: 0x12353d, gloss: 0.65 };
export const tau = Math.PI * 2;
export const sin = Math.sin,
  cos = Math.cos;
export type Lights = ReturnType<typeof lighting>;
export function lighting() {
  return {
    time: { value: 0 },
    light: { value: 1 },
    show: { value: 0 },
    water: { value: caustics() },
    beam: { value: radial() },
    shadow: { value: radial(true) },
  };
}

const vertex = `
attribute vec3 tint;
attribute vec3 finish;
varying vec3 vN, pos, dye, surf;
varying vec2 coord;
void main() {
  pos = (modelMatrix * vec4(position,1.)).xyz;
  vN = mat3(modelMatrix)*normal;
  coord = uv;
  dye=tint;
  surf=finish;
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`;
const fragment = `
varying vec3 vN, pos, dye, surf;
varying vec2 coord;
uniform sampler2D textile;
uniform sampler2D water;
uniform float time, light, show;
float sq(float x){return x*x;}
float sat(float x){return clamp(x,0.,1.);}
vec3 n,eye,shine;
float polish,metal;
vec3 lamp(vec3 v, vec3 color, float spread){
  vec3 l = v - pos;
  float d = dot(l,l);
  l = normalize(l);
  float diffuse = .37+.63*max(0.,dot(n,l));
  float spec = pow(max(.0,dot(n,normalize(l+eye))),16.+polish*84.);
  shine += color*spec*(.08+polish*2.)/(.65+d*.32);
  return color*diffuse/(.35+spread*d);
}
void main(){
  n=normalize(vN);
  if (!gl_FrontFacing) n=-n;
  eye=normalize(cameraPosition-pos);
  metal=surf.x;
  polish=surf.y;
  vec3 color=dye;
  #ifdef TEXTILE
    color*=texture2D(textile,coord).rgb;
  #endif
  vec3 r=reflect(-eye,n);
  float fres=pow(1.-abs(dot(n,eye)),3.);
  float h=pos.y;
  float x=abs(pos.x);
  float z=pos.z;
  shine=vec3(0.);
  
  float ao=.54+.46*smoothstep(0.,.47,h);
  float side=4.53-x, rear=4.62-z;
  ao*=.55+.45*smoothstep(-.06,.6,min(side,rear)+dot(abs(n),vec3(.55,0.,.55)));
  float window=sat(.90-.125*(z+3.));
  vec3 sea=mix(vec3(.20,.81,1.12),vec3(.79,.27,1.),show);
  vec3 base=vec3(.082,.11,.17)*(.8+.2*n.y)+vec3(.198,.127,.082)*light;
  base+=sea*(.113+.19*window+(.57*window+.12)*max(dot(n,vec3(.12,.55,-.82)),0.));
  float strip=exp(-abs(h-3.68)*6.)*sat(1.-min(side,rear));
  base+=vec3(1.,.52,.18)*strip*light;
  vec3 warm=vec3(1.,.49,.176)*light;
  base+=lamp(vec3(-3.68,1.28,-2.16),warm*1.04,1.7);
  base+=lamp(vec3(-3.68,1.28,1.55),warm*1.04,1.7);
  base+=lamp(vec3(3.84,2.11,-1.834),warm*1.32,1.38);
  base+=lamp(vec3(3.92,1.65,2.25),warm*1.1,1.4);
  base+=lamp(vec3(-1.91,1.85,4.12),warm,1.);
  base+=lamp(vec3(1.91,1.85,4.12),warm,1.);
  base+=lamp(vec3(0.,3.25,.1),vec3(1.,.71,.40)*light*.98,.41);
  base+=lamp(vec3(1.329,1.13,.009),vec3(.65,.018,.004),30.);
  float deck=1.-smoothstep(-3.4,-3.12,z);
  base+=sea*deck*.29;
  vec2 p=(pos.xz+vec2(.2,.76)*h)*.13;
  vec2 wobble=.014*sin(p.yx*16.+time*.56);
  float line=texture2D(water,p+wobble+time*.009).r;
  float mesh=texture2D(water,p*1.39-wobble-time*.005).r;
  base+=sea*window*(.045+.23*line+.26*mesh)*(.35+deck*.55+max(n.y,0.)*.46);
  float horizon=pow(1.-abs(r.y),6.);
  float reflectSea=smoothstep(.0,.51,-r.z)*(.32+.68*window);
  vec3 reflection=sea*reflectSea*(.45+.6*sat(.5+r.y))+
    vec3(1.,.62,.22)*light*(.22+.7*horizon+.57*smoothstep(.66,.73,r.y));
  reflection+=vec3(1.,.91,.68)*light*(smoothstep(.985,1.,sin(r.x*15.+r.z*5.))*.5+.87*pow(max(0.,r.y),22.));
  // Large surfaces occlude the glow in the spaces beneath and between them.
  float underBed=length(max(vec2(abs(pos.x+2.93)-1.34,abs(z+.31)-1.32),0.));
  float seat=min(length(pos.xz-vec2(2.902,-1.811)),length(pos.xz-vec2(3.05,.526)));
  float shadow=min(underBed,seat-.55);
  shadow=min(shadow,length(pos.xz-vec2(2.23,-.692))-.29);
  shadow=min(shadow,length(pos.xz-vec2(1.329,.009))-.245);
  shadow=min(shadow,length(max(abs(pos.xz-vec2(4.,1.97))-vec2(.34,1.54),0.)));
  float foot=1.-smoothstep(.035,.16,h);
  float ground=smoothstep(-.12,.55,shadow);
  ao*=1.-foot*(1.-ground)*.72;
  ao*=1.-smoothstep(2.3,3.,abs(pos.x))*smoothstep(.02,.56,1.-h)*.23;
  float foldShadow=(1.-smoothstep(-3.76,-2.91,pos.x))*(1.-smoothstep(1.02,1.68,abs(pos.z+.31)));
  float onBed=(1.-smoothstep(1.26,1.69,abs(z+.31)))*step(pos.x,-1.3);
  ao*=1.-onBed*(1.-smoothstep(.79,.964,h))*.24;
  ao*=1.-.21*foldShadow*(1.-smoothstep(.81,1.52,h));
  // A glossy reflection of the high panoramic window along the centre aisle.
  float stripe=(.5+.5*cos(5.*pos.x+sin(17.*z)*.08));
  vec3 mirrored=pos+r*((-3.4-pos.z)/min(-.003,r.z));
  float edge=1.-smoothstep(.72,1.3,pow(abs(mirrored.x*.27),2.)+pow(max(0.,mirrored.y-2.)*.59,2.));
  float mirror=foot*edge*step(r.z,-.05)*smoothstep(-3.4,-2.73,z);
  float bar=1.-.54*exp(-sq(4.1*(abs(mirrored.x)-2.28)));
  float floorLight=foot*window*sat(1.16-.36*x)*(1.-smoothstep(2.95,3.48,-z));
  shine+=sea*floorLight*(.105+.12*stripe+.15*mesh)*ground;
  shine+=sea*mirror*bar*ground*(.24+.33*window)*(.31+mesh*.29+line*.28+sat(mirrored.y*.48))*(.39+.69*polish);
  float shimmer=texture2D(water,p*1.83-.008*time+.42*wobble).r;
  base+=sea*sat(window-.25)*(.58*line+.57*shimmer)*(.16+max(n.y,0.)*.28);
  ao*=1.-.27*smoothstep(.4,1.,abs(pos.x+3.66))*smoothstep(3.64,3.97,h);
  vec3 diffuse=color*base*ao;
  vec3 specular=shine*mix(vec3(1.),color,metal);
  vec3 result=diffuse*(1.-.449*metal)+specular*.54+
    reflection*ao*(color*metal*.63+(.045+fres*.438)*polish)+fres*vec3(.03,.07,.08);
  if (surf.z>0.) {
    float on=surf.z>1.8 ? 1. : light;
    result=mix(result*.55, color*min(1.24,surf.z)*(.79+.25*abs(dot(n,eye)))+specular*.24,on);
  }
  result=pow(max(result,vec3(0.)),vec3(1.105));
  result=min(result,vec3(.74))+.26*(1.-exp(-max(vec3(0.),result-.74)*3.86));
  gl_FragColor=vec4(result,1.);
}`;

export function surface(nu: number, nv: number, point: (u: number, v: number) => V) {
  const geom = new T.PlaneGeometry(1, 1, nu, nv);
  const p = geom.getAttribute("position");
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      p.setXYZ(j * (nu + 1) + i, ...point(i / nu, 1 - j / nv));
    }
  geom.computeVertexNormals();
  return geom;
}

export class Studio {
  group = new T.Group();
  private parts = new Map<T.Texture | undefined, T.BufferGeometry[]>();
  private halos: { mat: T.SpriteMaterial; strength: number }[] = [];
  private shade: T.MeshBasicMaterial;
  private pigment = new T.MeshBasicMaterial();
  constructor(
    public scene: T.Scene,
    public lights: Lights,
  ) {
    this.shade = new T.MeshBasicMaterial({
      map: lights.shadow.value,
      color: 0x03060b,
      transparent: true,
      depthWrite: false,
      opacity: 0.86,
    });
  }

  // Bake all rigid transforms, finishes and repeats into a batch per texture.
  add(geometry: T.BufferGeometry, paint: Paint, position: V, rotate: V = [0, 0, 0], scale: V = [1, 1, 1]) {
    const mat = typeof paint === "number" ? { color: paint } : paint;
    const object = new T.Mesh(geometry, this.pigment);
    object.position.set(...position);
    object.rotation.set(...rotate);
    object.scale.set(...scale);
    this.group.add(object);
    object.updateWorldMatrix(true, false);
    geometry.applyMatrix4(object.matrixWorld);
    object.removeFromParent();
    const uv = geometry.getAttribute("uv");
    const tint = new Float32Array(uv.count * 3),
      finish = new Float32Array(uv.count * 3);
    const values = [(mat.color >> 16) / 255, ((mat.color >> 8) & 255) / 255, (mat.color & 255) / 255];
    const f = [mat.metal ?? 0, mat.gloss ?? 0.08, mat.glow ?? 0];
    for (let i = 0; i < uv.count; i++) {
      tint.set(values, i * 3);
      finish.set(f, i * 3);
      if (mat.repeat) uv.setXY(i, uv.getX(i) * mat.repeat[0], uv.getY(i) * mat.repeat[1]);
    }
    geometry.setAttribute("tint", new T.BufferAttribute(tint, 3));
    geometry.setAttribute("finish", new T.BufferAttribute(finish, 3));
    if (!geometry.index) geometry.setIndex(Array.from({ length: uv.count }, (_, i) => i));
    if (!this.parts.has(mat.map)) this.parts.set(mat.map, []);
    this.parts.get(mat.map)!.push(geometry);
  }

  at(p: V, yaw: number, build: () => void, rotate: V = [0, yaw, 0]) {
    const old = this.group;
    this.group = new T.Group();
    this.group.position.set(...p);
    this.group.rotation.set(...rotate);
    old.add(this.group);
    build();
    this.group.removeFromParent();
    this.group = old;
  }

  box(p: V, dim: V, mat: Paint, r = 0, rotate?: V) {
    const g = r ? new RoundedBoxGeometry(...dim, 2, r) : new T.BoxGeometry(...dim);
    this.add(g, mat, p, rotate);
  }
  ball(p: V, scale: V, mat: Paint, rotate?: V, seg = 24) {
    this.add(new T.SphereGeometry(1, seg, Math.floor(seg * 0.67)), mat, p, rotate, scale);
  }
  cyl(p: V, r: number, h: number, mat: Paint, rt = r, seg = 40, rotate?: V) {
    this.add(new T.CylinderGeometry(rt, r, h, seg), mat, p, rotate);
  }
  disk(p: V, r: number, mat: Paint, rotate: V = [-Math.PI / 2, 0, 0]) {
    this.add(new T.CircleGeometry(r, 96), mat, p, rotate);
  }
  torus(p: V, r: number, tube: number, mat: Paint, rotate: V = [Math.PI / 2, 0, 0], arc = tau) {
    this.add(new T.TorusGeometry(r, tube, 8, 64, arc), mat, p, rotate);
  }
  lathe(p: V, points: number[][], mat: Paint, seg = 48) {
    this.add(
      new T.LatheGeometry(
        points.map(([x, y]) => new T.Vector2(x, y)),
        seg,
      ),
      mat,
      p,
    );
  }
  rod(from: V, to: V, r: number, mat: Paint, rt = r, seg = 12) {
    const a = new T.Vector3(...from),
      b = new T.Vector3(...to);
    const v = b.clone().sub(a);
    const geo = new T.CylinderGeometry(rt, r, v.length(), seg);
    geo.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize()));
    this.add(geo, mat, a.lerp(b, 0.5).toArray());
  }
  line(points: V[], r: number, mat: Paint, segments = 32, closed = false) {
    const curve = new T.CatmullRomCurve3(
      points.map((p) => new T.Vector3(...p)),
      closed,
    );
    this.add(new T.TubeGeometry(curve, segments, r, 7, closed), mat, [0, 0, 0]);
  }
  locate(p: V) {
    this.group.updateWorldMatrix(true, false);
    return new T.Vector3(...p).applyMatrix4(this.group.matrixWorld);
  }
  halo(p: V, size: number, color = 0xff9233, strength = 0.42, always = false) {
    const mat = new T.SpriteMaterial({
      map: this.lights.beam.value,
      transparent: true,
      depthWrite: false,
      color,
      blending: T.AdditiveBlending,
      opacity: strength,
    });
    const light = new T.Sprite(mat);
    light.position.copy(this.locate(p));
    light.scale.setScalar(size);
    if (!always) this.halos.push({ mat, strength });
    this.scene.add(light);
  }
  shadow(p: V, w: number, d: number) {
    const mesh = new T.Mesh(new T.PlaneGeometry(w, d), this.shade);
    mesh.position.copy(this.locate(p));
    this.group.getWorldQuaternion(mesh.quaternion);
    mesh.rotateX(-Math.PI / 2);
    this.scene.add(mesh);
  }
  finish() {
    this.parts.forEach((geoms, map) => {
      const geo = mergeGeometries(geoms);
      const mat = new T.ShaderMaterial({
        side: T.DoubleSide,
        uniforms: { ...this.lights, textile: { value: map ?? null } },
        defines: map ? { TEXTILE: 1 } : {},
        vertexShader: vertex,
        fragmentShader: fragment,
      });
      this.scene.add(new T.Mesh(geo, mat));
      geoms.forEach((g) => g.dispose());
    });
    this.parts.clear();
    this.pigment.dispose();
  }
  update() {
    for (const { mat, strength } of this.halos) mat.opacity = strength * this.lights.light.value;
  }
}
