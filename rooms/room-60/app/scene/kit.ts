import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export function random(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

export type Ink = CanvasRenderingContext2D;
export function paint(w: number, h: number, draw: (c: Ink) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const tex = new T.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}
export function gradient(c: Ink, x: number, y: number, r: number, ...colors: string[]) {
  const a = c.createRadialGradient(x, y, 0, x, y, r);
  colors.forEach((v, i) => a.addColorStop(i / (colors.length - 1), v));
  c.fillStyle = a;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}
export function poly(c: Ink, color: string, ...points: number[]) {
  c.beginPath();
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.closePath();
  c.fillStyle = color;
  c.fill();
}
type Point = [number, number, number];
export type Style = string | [string, number, T.Texture?];
export const lit = (color: string, tex?: T.Texture): Style => [color, 2, tex];
export const flat = (color: string, tex?: T.Texture): Style => [color, 1, tex];
export const outside = (color: string, tex?: T.Texture): Style => [color, 3, tex];

const vertexShader = `
varying vec3 col, pos, n;
varying vec2 coord;
void main() {
  col=color; coord=uv;
  pos=(modelMatrix*vec4(position,1.)).xyz;
  n=normalize(mat3(modelMatrix)*normal);
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`;
const fragmentShader = `
varying vec3 col,pos,n;
varying vec2 coord;
uniform sampler2D surface;
uniform float power;
float lamp(vec3 p, vec3 normal, float radius) {
  vec3 l=p-pos;
  float d=dot(l,l);
  return (.14+.86*max(0.,dot(normal,normalize(l))))*radius/(.52+d);
}
void main(){
  vec4 base=vec4(col,1.);
  #ifdef TEX
  base*=texture2D(surface,coord);
  #endif
  vec3 normal=normalize(n);
  #if MODE == 0
    vec3 p=vec3(abs(pos.x),pos.y,pos.z);
    vec3 norm=vec3(pos.x<0.?-normal.x:normal.x,normal.yz);
    float L;
    vec3 diff=vec3(2.92,2.76,-2.7)-p;
    L=(.23+.77*max(0.,dot(norm,normalize(diff))))*2.65/(.74+dot(diff,diff));
    L+=lamp(vec3(-3.97,.68,-1.99),normal,1.85)
      +lamp(vec3(4.13,.7,-1.85),normal,1.75)
      +lamp(vec3(-4.,1.23,1.82),normal,2.45)
      +lamp(vec3(.88,.92,-.72),normal,.68)
      +lamp(vec3(3.92,1.46,3.76),normal,3.2)
      +lamp(vec3(-2.36,1.07,4.52),normal,2.35);
    float edge=min(4.84-p.x,5.55-p.z);
    float ao=.66+.34*smoothstep(0.,.72,normal.y>.7?edge:p.y);
    float moon=(.24+.76*max(0.,dot(normal,vec3(0.,.65,-.75))))*smoothstep(2.,5.,5.-abs(p.z+3.)*.72);
    vec3 light=vec3(.17,.19,.35)+vec3(.17,.22,.36)*moon+power*(vec3(.20,.13,.085)+vec3(.89,.554,.25)*min(L,1.85));
    float occlusion=1.;
    if(pos.y < .025){
      vec2 table=max(abs(pos.xz-vec2(1.51,-.422))-vec2(.91,.6),0.);
      vec2 bed=max(abs(pos.xz-vec2(-2.91,.09))-vec2(1.72,1.35),0.);
      occlusion*=.36+.64*smoothstep(0.,.65,length(bed));
      occlusion*=.44+.56*smoothstep(0.,.6,length(table));
    }
    if(abs(pos.y-.559)<.002 || abs(pos.y-.568)<.002) {
      occlusion*=.58+.42*smoothstep(0.,.255,length(pos.xz-vec2(.89,-.061)));
      occlusion*=.42+.58*smoothstep(.06,.29,length(pos.xz-vec2(1.44,.064)));
      occlusion*=.35+.65*smoothstep(.0,.27,length(pos.xz-vec2(2.05,-.714)));
    }
    float key=.84+.16*dot(normal,normalize(vec3(-.67,.73,-.52)));
    base.rgb*=light*ao*occlusion*key;
    base.rgb-=.73*max(base.rgb-.83,vec3(0.));
    base.rgb+=vec3(.014,.016,.046)+vec3(.036,.009,.004)*power*min(L,1.8);
  #elif MODE == 2
    base.rgb*=mix(vec3(.32,.3,.44), vec3(1.),power);
  #elif MODE == 3
    base.rgb*=.64+.36*max(0.,dot(normal,vec3(-.5,.8,.33)));
  #endif
  gl_FragColor=base;
}`;

export function toolkit(scene: T.Scene) {
  const power = { value: 1 };
  const groups = new Map<string, { mat: T.ShaderMaterial; geo: T.BufferGeometry[] }>();
  const rad = paint(128, 128, (c) =>
    gradient(c, 64, 64, 64, "#fff", "#ffffff78", "#ffffff22", "#ffffff09", "#ffffff00"),
  );
  const shadow = paint(128, 128, (c) =>
    gradient(c, 64, 64, 64, "#090313ee", "#0d0317ba", "#1004116e", "#10041014", "#00000000"),
  );
  const halos: T.Sprite[] = [];
  function add(g: T.BufferGeometry, style: Style, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    const [color, mode, tex] = typeof style === "string" ? [style, 0, undefined] : style;
    const key = mode + ":" + (tex?.uuid || "");
    if (!groups.has(key))
      groups.set(key, {
        mat: new T.ShaderMaterial({
          defines: tex ? { MODE: mode, TEX: 1 } : { MODE: mode },
          vertexShader,
          fragmentShader,
          vertexColors: true,
          side: T.DoubleSide,
          uniforms: { surface: { value: tex }, power },
        }),
        geo: [],
      });
    if (g.index) g = g.toNonIndexed();
    if (rx || ry || rz) g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz, "YXZ")));
    g.translate(x, y, z);
    const col = new T.Color(color).convertLinearToSRGB(),
      array = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < array.length; i += 3) col.toArray(array, i);
    g.setAttribute("color", new T.BufferAttribute(array, 3));
    groups.get(key)!.geo.push(g);
  }
  function box(
    s: Style,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    ry = 0,
    rz = 0,
    rx = 0,
  ) {
    add(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d), s, x, y, z, rx, ry, rz);
  }
  function ball(
    s: Style,
    x: number,
    y: number,
    z: number,
    w: number,
    h = w,
    d = w,
    rz = 0,
    ry = 0,
    rx = 0,
    segments = 16,
  ) {
    add(new T.SphereGeometry(1, segments, Math.max(4, segments / 2)).scale(w, h, d), s, x, y, z, rx, ry, rz);
  }
  function cyl(
    s: Style,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    b = r,
    sides = 24,
    rz = 0,
    rx = 0,
  ) {
    add(new T.CylinderGeometry(r, b, h, sides), s, x, y, z, rx, 0, rz);
  }
  function stick(s: Style, a: Point, b: Point, r: number, r2 = r, sides = 8) {
    const A = new T.Vector3(...a),
      B = new T.Vector3(...b),
      mid = A.clone().lerp(B, 0.5);
    const g = new T.CylinderGeometry(r2, r, A.distanceTo(B), sides);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), B.sub(A).normalize()));
    add(g, s, mid.x, mid.y, mid.z);
  }
  function plane(s: Style, x: number, y: number, z: number, w: number, h: number, ry = 0, rx = 0) {
    add(new T.PlaneGeometry(w, h), s, x, y, z, rx, ry);
  }
  function glow(
    color: string,
    x: number,
    y: number,
    z: number,
    size: number,
    opacity = 0.5,
    switched = true,
  ) {
    const spr = new T.Sprite(
      new T.SpriteMaterial({
        map: rad,
        color,
        transparent: true,
        opacity,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    );
    spr.scale.setScalar(size);
    spr.position.set(x, y, z);
    scene.add(spr);
    spr.userData.opacity = opacity;
    if (switched) halos.push(spr);
    return spr;
  }
  function shade(x: number, z: number, w: number, d: number, y = 0.025, opacity = 0.9) {
    const mesh = new T.Mesh(
      new T.PlaneGeometry(w, d),
      new T.MeshBasicMaterial({ map: shadow, transparent: true, opacity, depthWrite: false }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    scene.add(mesh);
  }
  function finish() {
    groups.forEach(({ mat, geo }) => {
      const merged = mergeGeometries(geo);
      scene.add(new T.Mesh(merged, mat));
      geo.forEach((g) => g.dispose());
    });
    groups.clear();
  }
  return { scene, add, box, ball, cyl, plane, stick, glow, shade, finish, halos, power, rad };
}
export type Kit = ReturnType<typeof toolkit>;
