import * as T from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"

let lean = false
export function selectDetail(software: boolean) {
  lean = software
}
export const pi = Math.PI,
  tau = pi * 2
export type Parent = T.Object3D
export const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
export function randomSequence(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296
}
export function paint(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
) {
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext("2d")!, w, h)
  const texture = new T.CanvasTexture(canvas)
  texture.anisotropy = lean && w < 2048 ? 1 : 4
  return texture
}

export const solid = 0,
  metal = 1,
  velvet = 2,
  luminous = 3,
  constant = 4,
  satin = 5,
  lacquer = 6,
  ruby = 7
export type Surface = { color: number; style: number; map?: T.Texture }
export function mat(color: number, style = solid, map?: T.Texture): Surface {
  return { color, style, map }
}
export const gold = mat(0xf5bb5c, metal),
  brass = mat(0xbd8039, metal),
  ebony = mat(0x20141a, lacquer),
  teak = mat(0x713427, lacquer),
  ink = mat(0x101d2a),
  ivory = mat(0xffecd0, satin),
  light = mat(0xffdf9a, luminous)

const vertex = `
  attribute vec4 tint;
  flat varying vec4 paint;
  varying vec2 tex;
  varying vec3 p,n;
  void main(){
    tex=uv; paint=tint;
    n=normalize(mat3(modelMatrix)*normal);
    p=(modelMatrix*vec4(position,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }
`
const fragment = `
  varying vec3 p,n;
  varying vec2 tex;
  flat varying vec4 paint;
  uniform sampler2D image;
  uniform float power;
  float lamp(vec3 pos,vec3 normal){
    vec3 d=pos-p;
    float d2=dot(d,d);
    return (0.36+max(0.,dot(normal,d*inversesqrt(d2))))/(0.36+d2);
  }
  float square(float a){return a*a;}
  void main(){
    vec3 N=normalize(n)*(gl_FrontFacing?1.:-1.);
    vec3 V=normalize(cameraPosition-p);
    vec3 R=reflect(-V,N);
    vec3 base=paint.rgb;
    #ifdef TEXTURED
      vec4 sampleColor=texture2D(image,tex);
      if(sampleColor.a<.4)discard;
      base*=sampleColor.rgb;
    #endif
    float k=paint.a;
    float facing=clamp(dot(N,V),0.,1.);
    float edge=square(1.-facing);
    float top=max(N.y,0.);
    float window=1.-smoothstep(-3.,5.,p.z);
    float sunlight=clamp(dot(N,vec3(.15,.50,-.85)),0.,1.);
    float lamps=lamp(vec3(-4.25,1.42,2.5),N)*.92
       +lamp(vec3(-4.25,1.42,-1.58),N)*.97
       +lamp(vec3(4.,1.99,-2.1),N)*1.6
       +lamp(vec3(4.53,1.78,2.97),N)*1.24
       +lamp(vec3(-3.8,1.6,5.75),N)*1.4
       +lamp(vec3(3.,1.45,5.85),N)*1.3
       +lamp(vec3(.0,3.45,.0),N)*2.5;
    vec3 warm=vec3(1.,.68,.37);
    float ao=.48+.52*smoothstep(0.,.68,p.y+top);
    ao*=.72+.28*smoothstep(0.,.5,5.21-abs(p.x)+abs(N.x));
    vec3 moon=vec3(.32,.47,.925)*(.20+.48*window+.36*sunlight)*(.48+top*.3+sunlight*.45);
    vec3 glow=power*warm*lamps;
    vec3 fill=vec3(.225,.168,.144)*(.8+.34*top)*power+vec3(.034,.036,.074);
    vec3 lighting=fill+moon+glow;
    vec3 rgb=base*lighting;
    if(k==1.){
      float spec=pow(abs(sin(R.x*4.+R.z*3.+R.y*5.)),14.);
      float band=smoothstep(.44,.48,R.y)-smoothstep(.5,.65,R.y);
      float refl=.27+.6*spec+.53*band+.32*top+.27*edge+.12*sin(R.y*14.);
      rgb=base*(.36+lighting*.8)*refl+glow*.18+vec3(.18,.13,.055)*spec*power;
    } else if(k==2.){
      rgb=base*lighting*(.59+.48*facing)+(.24*base+.115)*edge*lighting;
    } else if(k==3.){
      rgb=mix(base*(.23+moon),base*(1.17-.33*edge)+vec3(.04,.012,0.)+glow*.08,power);
    } else if(k==4.){
      rgb=base;
    } else if(k==5.){
      rgb+=edge*.21*lighting+glow*.045;
    } else if(k==6.){
      rgb+=edge*.14*lighting+.10*glow;
      rgb+=vec3(.075,.1,.17)*max(0.,-R.z)*smoothstep(-.1,.5,R.y)*window;
    } else if(k==7.){
      rgb=base*(.7+.26*N.y)+vec3(.37,.028,.016)*edge+vec3(1.,.82,.64)*pow(max(dot(R,normalize(vec3(-.38,.72,.5))),0.),22.);
    }
    if(k<3. || k==5. || k==6.) {
      rgb*=ao;
      rgb+=warm*power*.045*lamps;
    }
    if(k==2.||k==5.)rgb+=.014*sin(p.x*367.+p.z*251.)*cos(p.y*455.+p.z*110.);
    if(k==3.)rgb*=.94+.06*cos(tex.x*377.);
    rgb+=.014*(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5);
    gl_FragColor=vec4(rgb,1.);
  }
`

export function put<O extends Parent>(root: Parent, obj: O, x: number, y: number, z: number) {
  root.add(obj)
  obj.position.set(x, y, z)
  return obj
}
export function group(root: Parent, x = 0, y = 0, z = 0, angle = 0) {
  const g = put(root, new T.Group(), x, y, z)
  g.rotation.y = angle
  return g
}

const marker = new T.MeshBasicMaterial()
export function piece(root: Parent, geo: T.BufferGeometry, m: Surface, x = 0, y = 0, z = 0) {
  const mesh = put(root, new T.Mesh(geo, marker), x, y, z)
  mesh.userData.surface = m
  return mesh
}
export function box(
  root: Parent,
  m: Surface,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0,
) {
  return piece(
    root,
    r ? new RoundedBoxGeometry(w, h, d, lean ? 1 : 2, r) : new T.BoxGeometry(w, h, d),
    m,
    x,
    y,
    z,
  )
}
export function orb(
  root: Parent,
  m: Surface,
  x: number,
  y: number,
  z: number,
  w: number,
  h = w,
  d = w,
  steps = 24,
) {
  if (lean) steps = Math.max(6, Math.floor(steps * 0.65))
  const mesh = piece(root, new T.SphereGeometry(1, steps, Math.max(8, steps / 2)), m, x, y, z)
  mesh.scale.set(w, h, d)
  return mesh
}
export function cyl(
  root: Parent,
  m: Surface,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  bottom = r,
  steps = 32,
) {
  return piece(
    root,
    new T.CylinderGeometry(r, bottom, h, lean ? Math.max(5, Math.floor(steps * 0.72)) : steps),
    m,
    x,
    y,
    z,
  )
}
export function ring(
  root: Parent,
  m: Surface,
  x: number,
  y: number,
  z: number,
  r: number,
  wire: number,
  flat = true,
  arc = tau,
) {
  const mesh = piece(
    root,
    new T.TorusGeometry(r, wire, lean ? 4 : 7, Math.max(16, Math.floor(((lean ? 36 : 64) * arc) / tau)), arc),
    m,
    x,
    y,
    z,
  )
  if (flat) mesh.rotation.x = pi / 2
  return mesh
}
export function rod(root: Parent, m: Surface, a: T.Vector3, b: T.Vector3, r: number, r2 = r, steps = 8) {
  const delta = b.clone().sub(a)
  const obj = cyl(root, m, 0, 0, 0, r2, delta.length(), r, steps)
  obj.position.copy(a).lerp(b, 0.5)
  obj.quaternion.setFromUnitVectors(v(0, 1, 0), delta.normalize())
  return obj
}
export function cord(root: Parent, m: Surface, pts: T.Vector3[], r: number, steps = 24) {
  return piece(root, new T.TubeGeometry(new T.CatmullRomCurve3(pts), steps, r, lean ? 4 : 7, false), m)
}
export function plane(
  root: Parent,
  m: Surface,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  horizontal = false,
) {
  const obj = piece(root, new T.PlaneGeometry(w, h), m, x, y, z)
  if (horizontal) obj.rotation.x = -pi / 2
  return obj
}
export function fabric(
  root: Parent,
  m: Surface,
  w: number,
  h: number,
  fn: (u: number, t: number) => T.Vector3,
) {
  const mesh = new T.PlaneGeometry(1, 1, w, h)
  const pos = mesh.attributes.position
  for (let i = 0; i <= h; i++)
    for (let j = 0; j <= w; j++) {
      const p = fn(j / w, 1 - i / h)
      pos.setXYZ(i * (w + 1) + j, p.x, p.y, p.z)
    }
  mesh.computeVertexNormals()
  return piece(root, mesh, m)
}

// Flatten a static assembly into one indexed draw per texture.
export function bake(root: Parent, power: { value: number }) {
  const batches = new Map<T.Texture | undefined, T.Mesh[]>()
  root.updateWorldMatrix(true, true)
  const inverse = root.matrixWorld.clone().invert()
  root.traverse((obj) => {
    if (obj instanceof T.Mesh && obj.userData.surface) {
      const key = obj.userData.surface.map
      if (!batches.has(key)) batches.set(key, [])
      batches.get(key)!.push(obj)
    }
  })
  batches.forEach((meshes, map) => {
    let count = 0,
      indexCount = 0
    for (const o of meshes) {
      count += o.geometry.attributes.position.count
      indexCount += o.geometry.index?.count ?? o.geometry.attributes.position.count
    }
    const pos = new Float32Array(count * 3),
      norm = new Float32Array(count * 3),
      uv = new Float32Array(count * 2),
      tints = new Float32Array(count * 4)
    const indices = new Uint32Array(indexCount)
    let start = 0,
      offset = 0
    for (const o of meshes) {
      const geo = o.geometry
      geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld))
      pos.set(geo.attributes.position.array, start * 3)
      norm.set(geo.attributes.normal.array, start * 3)
      uv.set(geo.attributes.uv.array, start * 2)
      const { color, style } = o.userData.surface
      const len = geo.attributes.position.count
      for (let j = start; j < start + len; j++) {
        tints[j * 4] = (color >> 16) / 255
        tints[j * 4 + 1] = ((color >> 8) & 255) / 255
        tints[j * 4 + 2] = (color & 255) / 255
        tints[j * 4 + 3] = style
      }
      const index = geo.index
      for (let j = 0; j < (index?.count ?? len); j++) indices[offset++] = start + (index ? index.getX(j) : j)
      start += len
      o.removeFromParent()
      geo.dispose()
    }
    const geo = new T.BufferGeometry()
    for (const [key, array, size] of [
      ["position", pos, 3],
      ["normal", norm, 3],
      ["uv", uv, 2],
      ["tint", tints, 4],
    ] as const)
      geo.setAttribute(key, new T.BufferAttribute(array, size))
    geo.setIndex(new T.BufferAttribute(indices, 1))
    const material = new T.ShaderMaterial({
      uniforms: { power, image: { value: map ?? null } },
      defines: map ? { TEXTURED: 1 } : {},
      vertexShader: vertex,
      fragmentShader: fragment,
      side: T.DoubleSide,
    })
    root.add(new T.Mesh(geo, material))
  })
}

export function softTexture() {
  return paint(128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    for (const [a, b] of [
      [0, 1],
      [0.12, 0.8],
      [0.32, 0.49],
      [0.6, 0.17],
      [1, 0],
    ])
      gradient.addColorStop(a, `rgba(255,255,255,${b})`)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 128, 128)
  })
}
export class Effects {
  soft = softTexture()
  shade = paint(128, 128, (c) => {
    const gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    for (const [a, b] of [
      [0, 0.98],
      [0.35, 0.93],
      [0.57, 0.66],
      [0.8, 0.24],
      [1, 0],
    ])
      gradient.addColorStop(a, `rgba(255,255,255,${b})`)
    c.fillStyle = gradient
    c.fillRect(0, 0, 128, 128)
  })
  lamps: T.SpriteMaterial[] = []
  glow(
    root: Parent,
    x: number,
    y: number,
    z: number,
    size: number,
    color = 0xff992f,
    intensity = 0.4,
    switched = true,
  ) {
    const m = new T.SpriteMaterial({
      map: this.soft,
      blending: T.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      color,
      opacity: intensity,
    })
    if (switched) {
      this.lamps.push(m)
      m.userData.strength = intensity
    }
    const sprite = put(root, new T.Sprite(m), x, y, z)
    sprite.scale.setScalar(size)
    return sprite
  }
  shadow(root: Parent, x: number, z: number, w: number, d: number, y = 0.026, opacity = 0.96) {
    const material = new T.MeshBasicMaterial({
      map: this.shade,
      color: 0x090312,
      transparent: true,
      depthWrite: false,
      opacity,
    })
    const mesh = put(root, new T.Mesh(new T.PlaneGeometry(w, d), material), x, y, z)
    mesh.rotation.x = -pi / 2
    return mesh
  }
}
