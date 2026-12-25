import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export type Point = [number, number, number];
export type Finish =
  "plain" | "polish" | "gold" | "glass" | "light" | "lamp" | "leaf" | "shadow" | "spark" | "stars";
export type Surface = Finish | T.Texture;
export const pi = Math.PI,
  tau = Math.PI * 2;
export const { cos, sin, abs, pow } = Math;

export function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

export function painted(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
  kind: Finish = "plain",
) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const texture = new T.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.anisotropy = 4;
  texture.userData.kind = kind;
  return texture;
}

export function surface(cols: number, rows: number, point: (u: number, v: number) => Point) {
  const g = new T.PlaneGeometry(1, 1, cols, rows);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, ...point((i % (cols + 1)) / cols, Math.floor(i / (cols + 1)) / rows));
  }
  g.computeVertexNormals();
  return g;
}

const vertex = `
  attribute vec3 tint;
  varying vec3 P, N, C;
  varying vec2 U;
  void main(){
    vec4 world = modelMatrix * vec4(position, 1.0);
    P = world.xyz;
    C = tint;
    U = uv;
    N = mat3(modelMatrix) * normal;
    vec4 eye = viewMatrix * world;
    #if defined(SPARK) || defined(STARS)
      eye.xy += (U - 0.5) * normal.x;
    #endif
    gl_Position = projectionMatrix * eye;
  }
`;

// The finishes share a small set of analytic light sources. The colors in this
// hand-painted palette and the textures are all expressed in display space.
const fragment = `
  varying vec3 P, N, C;
  varying vec2 U;
  uniform float time, lights, magic;
  uniform sampler2D paint;
  float sq(float f){return f*f;}
  vec3 n, v, r;
  float gloss;
  float dot01(vec3 a, vec3 b){return max(0.,dot(a,b));}
  vec3 source(vec3 at, float power, vec3 color) {
    vec3 d = at - P;
    float dist2 = dot(d,d);
    vec3 l = d * inversesqrt(max(.001, dist2));
    float k = max(0.,dot(l,n)*.81+.19);
    float highlight = pow(dot01(r,l), 26.) + 1.4*pow(dot01(r,l),145.);
    gloss += highlight * power / (1.25+dist2);
    return color * (power*k / (.65+dist2));
  }
  void main() {
    vec4 texel = vec4(1.);
    #ifdef PAINTED
      texel = texture2D(paint, U);
      if(texel.a < .38) discard;
    #endif
    vec3 albedo = C * texel.rgb;
    float wave = sin(time * 2.15 + dot(P,vec3(19.,13.,24.)));
    #ifdef SHADOW
      vec2 st = U*2.-1.;
      float d = clamp(1.-dot(st,st),0.,1.);
      gl_FragColor = vec4(.028,.009,.023,C.r*d*d);
      return;
    #endif
    #if defined(SPARK) || defined(STARS)
      vec2 st = U*2.-1.;
      float d = length(st);
      float power = max(0.,pow(max(0.,1.-d),3.));
      #ifdef SPARK
        power *= lights;
      #else
        power *= .78 + .2 * wave + magic*.35;
      #endif
      gl_FragColor = vec4(C * power, 1.);
      return;
    #endif
    #ifdef LIGHT
      gl_FragColor=vec4(albedo * (1.06 + .07*wave + magic*.23),1.);
      return;
    #endif
    n = normalize(N);
    if(!gl_FrontFacing) n = -n;
    v = normalize(cameraPosition-P);
    r = reflect(-v,n);
    float fresnel = pow(1.-clamp(dot(n,v),0.,1.), 3.);
    float height = smoothstep(-.15, 1.4, P.y);
    float moon = (1.-smoothstep(-3.6,3., P.z));
    vec3 sky = vec3(.32,.57,1.);
    vec3 warm = vec3(1.,.694,.39);
    vec3 cream = vec3(1.,.85,.67);
    vec3 base = mix(vec3(.14,.19,.32),vec3(.33,.262,.285),lights);
    vec3 diffuse = base*(.74+.28*height+.12*n.y);
    gloss = 0.;
    diffuse += source(vec3(0.,2.3,-4.55), 3.0, sky) * (1.5-.65*lights);
    diffuse += sky*(.05+.23*moon)*dot01(n,vec3(0.,.65,-.76));
    diffuse += source(vec3(3.95,2.1,.6),1.2, sky);
    diffuse += source(vec3(-2.46,1.8,-2.97), 1.43*lights, warm);
    diffuse += source(vec3(-2.98,2.22,.74), 1.75*lights, warm);
    diffuse += source(vec3(2.88,2.18,1.3), 1.43*lights, warm);
    diffuse += source(vec3(0.,3.38,-.07), 2.74*lights, cream);
    diffuse += source(vec3(-.9,2.76,4.64), 4.1*lights, warm);
    diffuse += source(vec3(1.55,1.5,-1.23), 1.06, vec3(1.,.56,.21));
    diffuse += source(vec3(1.58,1.24,1.05), .39, vec3(1.,.09,.015));
    diffuse += vec3(1.,.65,.33)*lights*.19*smoothstep(3.1,3.93,P.y);
    diffuse += vec3(.04,.29,.5)*magic*(.4+.6*max(n.y,0.));
    if(P.z < -20.)diffuse=vec3(.79,.73,.71)+vec3(.34,.47,.59)*dot01(n,normalize(vec3(-.45,.76,-.61)));
    float ao = .6+.4*smoothstep(0.,.24,P.y);
    ao *= 1. - .29*smoothstep(2.94,3.34,abs(P.x))*smoothstep(2.7,3.6,abs(P.z));
    ao *= 1. - .14*smoothstep(3.2,3.55,-P.z)*smoothstep(2.86,3.7,P.y);
    if(P.y < .018) {
      ao = .95 - .55*smoothstep(2.78,3.48,abs(P.x)) - .3*smoothstep(3.1,3.58,-P.z);
    }
    vec3 col = diffuse * albedo * ao;
    col = min(col, vec3(.76))+max(col-.76,vec3(0.))/(1.+max(col-.76,vec3(0.))*2.95);
    #if defined(GOLD) || defined(GLASS)
      // Carriage window and strips of ceiling light reflected in turned metal.
      float rail = pow(1.-abs(r.y-.24)*.58, 16.);
      float pane = smoothstep(.68,.86,-r.z) * (.6+.4*cos(20.*r.x));
      float sheen = smoothstep(.22,.24,r.y) * (1.-smoothstep(.24,.75,r.y));
      vec3 env = vec3(.29,.24,.22) + (.53*rail + .32*sheen + .4*max(0.,r.y))*cream;
      env += pane*sky*.88 + .32*fresnel;
      env *= .6+.4*lights;
      #ifdef GOLD
        col = albedo * (.42*diffuse + .85*env + .59*gloss) + .12*gloss*cream;
      #else
        col += .17*env*env + (.51*gloss+.08*fresnel)*cream;
      #endif
    #elif defined(POLISH)
      col += vec3(.96,.78,.59)*(gloss*.16+fresnel*.052);
    #elif defined(LAMP)
      col = mix(col, albedo * vec3(1.4,1.18,.87) * (1.11-.32*abs(U.y-.5)),lights);
    #elif defined(LEAF)
      col = albedo*(.46*diffuse+.23+height*.11+lights*.12)+fresnel*vec3(.042,.059,.074);
    #else
      col += fresnel*vec3(.055,.048,.048);
    #endif
    gl_FragColor=vec4(col,1.);
  }
`;

export function lighting() {
  return { time: { value: 0 }, lights: { value: 1 }, magic: { value: 0 } };
}

type Piece = { geo: T.BufferGeometry; matrix: T.Matrix4; color: number; size?: number };
const block = new T.BoxGeometry();
const plane = new T.PlaneGeometry();
const orb = new T.SphereGeometry(1, 16, 10);
const axis = new T.Vector3(0, 1, 0);
const rod = new T.CylinderGeometry(1, 1, 1, 10);
const origin = new T.Matrix4();
const placement = (x: number, y: number, z: number, rx: number, ry: number, rz: number) =>
  new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz, "YXZ")).setPosition(x, y, z);

// Batch all static geometry with the same finish. Even the branches, ornaments,
// tiny bulbs and carved mouldings cost only a handful of draw calls.
export class Craft {
  parts = new Map<Surface, Piece[]>();
  transform = origin;
  constructor(public uniforms: ReturnType<typeof lighting>) {}

  add(g: T.BufferGeometry, c: number, m: Surface, matrix: T.Matrix4, size?: number) {
    if (!this.parts.has(m)) this.parts.set(m, []);
    this.parts.get(m)!.push({ geo: g, color: c, matrix: matrix.premultiply(this.transform), size });
  }
  put(
    g: T.BufferGeometry,
    c: number,
    m: Surface = "plain",
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ) {
    this.add(g, c, m, placement(x, y, z, rx, ry, rz).scale(new T.Vector3(sx, sy, sz)));
  }
  group(x: number, y: number, z: number, ry: number, draw: () => void, rx = 0, rz = 0) {
    const old = this.transform;
    this.transform = old.clone().multiply(placement(x, y, z, rx, ry, rz));
    draw();
    this.transform = old;
  }
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: number,
    m: Surface = "plain",
    radius = 0,
  ) {
    if (radius) this.put(new RoundedBoxGeometry(w, h, d, 2, radius), c, m, x, y, z);
    else this.put(block, c, m, x, y, z, 0, 0, 0, w, h, d);
  }
  face(x: number, y: number, z: number, w: number, h: number, c: number, m: Surface, ry = 0, rx = 0, rz = 0) {
    this.put(plane, c, m, x, y, z, rx, ry, rz, w, h, 1);
  }
  ball(x: number, y: number, z: number, a: number, b: number, d: number, c: number, m: Surface = "plain") {
    this.put(orb, c, m, x, y, z, 0, 0, 0, a, b, d);
  }
  cyl(
    x: number,
    y: number,
    z: number,
    rt: number,
    rb: number,
    h: number,
    c: number,
    m: Surface = "plain",
    s = 32,
  ) {
    this.put(new T.CylinderGeometry(rt, rb, h, s), c, m, x, y, z);
  }
  rail(a: Point, b: Point, r: number, c: number, m: Surface = "plain") {
    const v = new T.Vector3(...a),
      delta = new T.Vector3(...b).sub(v);
    const h = delta.length();
    const mat = new T.Matrix4().makeRotationFromQuaternion(
      new T.Quaternion().setFromUnitVectors(axis, delta.normalize()),
    );
    this.add(rod, c, m, mat.setPosition(v.addScaledVector(delta, h * 0.5)).scale(new T.Vector3(r, h, r)));
  }
  pipe(pts: Point[], r: number, c: number, m: Surface = "plain", closed = false, n = 0) {
    const curve = new T.CatmullRomCurve3(
      pts.map((p) => new T.Vector3(...p)),
      closed,
    );
    this.put(new T.TubeGeometry(curve, n || Math.max(16, pts.length * 2), r, 7, closed), c, m);
  }
  ring(
    x: number,
    y: number,
    z: number,
    r: number,
    t: number,
    c: number,
    m: Surface = "gold",
    facing = false,
  ) {
    this.put(new T.TorusGeometry(r, t, 8, 44), c, m, x, y, z, facing ? 0 : pi / 2);
  }
  shadow(x: number, y: number, z: number, w: number, d: number, alpha = 0.85) {
    this.face(x, y, z, w, d, Math.floor(255 * alpha) << 16, "shadow", 0, -pi / 2);
  }
  glow(x: number, y: number, z: number, size: number, c: number, lamp = false) {
    this.add(plane, c, lamp ? "spark" : "stars", new T.Matrix4().makeTranslation(x, y, z), size);
  }
  finish() {
    const group = new T.Group();
    const temp = new T.Vector3(),
      normal = new T.Matrix3();
    for (const [m, pieces] of this.parts) {
      const finish: Finish = typeof m === "string" ? m : m.userData.kind;
      const count = pieces.reduce((n, item) => n + item.geo.attributes.position.count, 0);
      const elements = pieces.reduce(
        (n, { geo }) => n + (geo.index?.count ?? geo.attributes.position.count),
        0,
      );
      const positions = new Float32Array(count * 3),
        normals = new Float32Array(count * 3);
      const uv = new Float32Array(count * 2),
        colors = new Uint8Array(count * 3);
      const index = new Uint32Array(elements);
      let j = 0,
        k = 0;
      for (const { geo, matrix, color, size } of pieces) {
        const attr = geo.attributes;
        normal.getNormalMatrix(matrix);
        const length = attr.position.count;
        if (geo.index) for (let i = 0; i < geo.index.count; i++) index[k++] = j + geo.index.getX(i);
        else for (let i = 0; i < length; i++) index[k++] = j + i;
        for (let i = 0; i < length; i++, j++) {
          if (size) temp.setFromMatrixPosition(matrix);
          else temp.fromBufferAttribute(attr.position, i).applyMatrix4(matrix);
          temp.toArray(positions, j * 3);
          if (size) normals[j * 3] = size;
          else if (attr.normal)
            temp
              .fromBufferAttribute(attr.normal, i)
              .applyNormalMatrix(normal)
              .toArray(normals, j * 3);
          if (attr.uv) {
            uv[2 * j] = attr.uv.getX(i);
            uv[2 * j + 1] = attr.uv.getY(i);
          }
          colors[j * 3] = color >> 16;
          colors[j * 3 + 1] = color >> 8;
          colors[j * 3 + 2] = color;
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.BufferAttribute(positions, 3));
      g.setAttribute("normal", new T.BufferAttribute(normals, 3));
      g.setAttribute("tint", new T.BufferAttribute(colors, 3, true));
      g.setAttribute("uv", new T.BufferAttribute(uv, 2));
      g.setIndex(new T.BufferAttribute(index, 1));
      const sparkle = finish === "spark" || finish === "stars",
        shadow = finish === "shadow";
      const material = new T.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        defines: { [finish.toUpperCase()]: 1, ...(typeof m === "string" ? {} : { PAINTED: 1 }) },
        uniforms: { ...this.uniforms, paint: { value: typeof m === "string" ? null : m } },
        transparent: sparkle || shadow,
        depthWrite: !sparkle && !shadow,
        blending: sparkle ? T.AdditiveBlending : T.NormalBlending,
        side: T.DoubleSide,
        forceSinglePass: true,
      });
      const mesh = new T.Mesh(g, material);
      mesh.renderOrder = shadow ? 1 : sparkle ? 3 : 0;
      group.add(mesh);
    }
    this.parts.clear();
    return group;
  }
}
