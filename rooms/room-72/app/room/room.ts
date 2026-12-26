import * as THREE from "three";
import { ball, box, cyl, dotTexture, glow, group, lathe, mesh, painted, rng, soft, std } from "./kit";
import { card, constellations, doorPlaque, drawLedger, linen, marble, painting, parquet, rug, wallpaper } from "./textures";
import { drawClockFace, STREET } from "./outside";

export const HEIGHT = 3.7;

export type ActionName = "switch" | "button" | "desk" | "bell" | "gramophone" | "champagne" | "cat" | "clock" | "telescope" | "bed" | "fire" | "doors" | "globe";

export interface Floater {
  obj: THREE.Object3D;
  lift: number;
  delay: number;
  spin: THREE.Vector3;
  base?: THREE.Vector3;
  rot?: THREE.Euler;
}

export interface Obstacle {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

const r = rng(7272);

/** A box whose texture is mapped by world position, so neighbouring pieces line up. */
function wall(parent: THREE.Object3D, mat: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tile = 1.7) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  const uv = g.getAttribute("uv");
  const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + c[0];
    const y = p.getY(i) + c[1];
    const z = p.getZ(i) + c[2];
    uv.setXY(i, (Math.abs(n.getX(i)) > 0.5 ? z : x) / tile, (Math.abs(n.getY(i)) > 0.5 ? z : y) / tile);
  }
  return mesh(parent, g, mat, c[0], c[1], c[2]);
}

function act<T extends THREE.Object3D>(o: T, name: ActionName) {
  o.userData.action = name;
  return o;
}

/** Glass never casts shadows or blocks clicks. */
function glass(m: THREE.Mesh) {
  m.castShadow = false;
  m.raycast = () => {};
  return m;
}

const flameShader = (time: { value: number }, seed: number) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { time, seed: { value: seed } },
    vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      uniform float time, seed; varying vec2 v;
      float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){
        float k = n(vec2(v.x*5.+seed, v.y*4.-time*2.6))*.65 + n(vec2(v.x*11., v.y*9.-time*5.))*.35;
        float shape = smoothstep(.5,.0,abs(v.x-.5) + v.y*.34) * (1.-smoothstep(.25,1.,v.y - (k-.5)*.8));
        float a = clamp(shape*(k*1.9), 0., 1.) * smoothstep(0.,.08,v.y);
        vec3 col = mix(vec3(1.,.18,.02), vec3(1.,.72,.25), a*(1.-v.y));
        gl_FragColor = vec4(col*1.15, a*.85);
        #include <colorspace_fragment>
      }`,
  });

export function buildRoom(scene: THREE.Scene, time: { value: number }) {
  const room = group(scene);
  const floaters: Floater[] = [];
  const obstacles: Obstacle[] = [];
  const updaters: ((t: number, dt: number) => void)[] = [];
  /** Lights and glowing materials the light switch controls. */
  const switched: { light: THREE.Light; on: number }[] = [];
  const shades: { mat: THREE.MeshStandardMaterial; on: number }[] = [];
  const bulbs: { mat: THREE.MeshBasicMaterial; on: THREE.Color }[] = [];

  const float = (obj: THREE.Object3D, lift: number, spin = 0.5) =>
    floaters.push({ obj, lift, delay: r() * 1.6, spin: new THREE.Vector3((r() - 0.5) * spin, (r() - 0.5) * spin * 3, (r() - 0.5) * spin) });
  const block = (x0: number, x1: number, z0: number, z1: number) => obstacles.push({ x0, x1, z0, z1 });
  const lamp = (parent: THREE.Object3D, color: number, intensity: number, distance: number, x: number, y: number, z: number) => {
    const l = new THREE.PointLight(color, intensity, distance, 1.8);
    l.position.set(x, y, z);
    parent.add(l);
    switched.push({ light: l, on: intensity });
    return l;
  };
  const shade = (color: number, emissive: number, on: number) => {
    const mat = std(color, 0.9, 0, { emissive, emissiveIntensity: on, side: THREE.DoubleSide });
    shades.push({ mat, on });
    return mat;
  };
  const bulb = (color: number, strength: number) => {
    const mat = glow(color, strength);
    bulbs.push({ mat, on: mat.color.clone() });
    return mat;
  };

  // ---------------------------------------------------------------- materials
  const paper = std(0xffffff, 0.85, 0, { map: wallpaper() });
  const wood = std(0x4a2814, 0.45, 0.05);
  const darkWood = std(0x2a150c, 0.4, 0.05);
  const brass = std(0xd8a84e, 0.28, 0.9);
  const cream = std(0xefe4cc, 0.8);
  const white = std(0xf4f0ea, 0.95, 0, { map: linen("#f4f0ea") });
  const velvetTeal = std(0x15565f, 0.95);
  const velvetRed = std(0x7a1522, 0.92);
  const velvetGold = std(0xb3741c, 0.92);
  const plum = std(0xffffff, 0.9, 0, { map: linen("#4b1f3c") });
  const stone = std(0x8d8a92, 0.8, 0, { map: marble("#9a96a0", "#55525c", 8) });
  const black = std(0x0d0b0b, 0.6);
  const snowMat = std(0xb9c8ee, 0.85, 0, { emissive: 0x10172c });
  const paneMat = std(0x9fc4e8, 0.06, 0.4, { transparent: true, opacity: 0.09, depthWrite: false });

  // ---------------------------------------------------------------- shell
  const floor = mesh(room, new THREE.PlaneGeometry(10, 8), std(0xffffff, 0.34, 0.02, { map: parquet() }));
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  const ceiling = mesh(room, new THREE.PlaneGeometry(10, 8), std(0x2b4650, 0.95), 0, HEIGHT, 0);
  ceiling.rotation.x = Math.PI / 2;
  wall(room, darkWood, -5.2, 5.2, HEIGHT + 0.03, HEIGHT + 0.25, -4.25, 4.25); // roof slab for moon shadows
  const stars = new THREE.MeshBasicMaterial({ map: constellations(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
  const starPlane = mesh(room, new THREE.PlaneGeometry(9.6, 7.68), stars, 0, HEIGHT - 0.012, 0);
  starPlane.rotation.x = Math.PI / 2;
  starPlane.castShadow = starPlane.receiveShadow = false;

  // North wall with a double door and two tall windows.
  const N = [-4.25, -4] as const;
  for (const [a, b] of [[-5.2, -4], [-2.2, -1.15], [1.15, 2.2], [4, 5.2]]) wall(room, paper, a, b, 0, HEIGHT, ...N);
  wall(room, paper, -1.15, 1.15, 3, HEIGHT, ...N);
  for (const a of [-4, 2.2]) {
    wall(room, paper, a, a + 1.8, 0, 0.75, ...N);
    wall(room, paper, a, a + 1.8, 2.95, HEIGHT, ...N);
  }
  wall(room, paper, -5.2, -5, 0, HEIGHT, -4, 4);
  wall(room, paper, 5, 5.2, 0, HEIGHT, -4, 4);
  wall(room, paper, -5.2, 5.2, 0, HEIGHT, 4, 4.2);

  // Wainscot, rails and cornice.
  const trim = (x0: number, x1: number, z0: number, z1: number) => {
    wall(room, wood, x0, x1, 0, 0.14, z0, z1);
    wall(room, brass, x0, x1, HEIGHT - 0.2, HEIGHT - 0.175, z0, z1);
    wall(room, cream, x0, x1, HEIGHT - 0.12, HEIGHT, z0, z1);
  };
  trim(-5, 5, 3.95, 4);
  trim(-5, -4.95, -4, 4);
  trim(4.95, 5, -4, 4);
  trim(-5, -1.15, -4, -3.95);
  trim(1.15, 5, -4, -3.95);
  wall(room, cream, -1.15, 1.15, HEIGHT - 0.12, HEIGHT, -4, -3.95);
  const panel = (x: number, z: number, ry: number, w: number) => {
    const g = group(room, x, 0, z, ry);
    box(g, w, 0.06, 0.05, brass, 0, 1.0, 0.025);
    box(g, w, 0.82, 0.02, darkWood, 0, 0.56, 0.01);
    for (let i = 0; i < Math.floor(w / 0.75); i++) {
      const px = -w / 2 + (i + 0.5) * (w / Math.floor(w / 0.75));
      soft(g, 0.5, 0.56, 0.03, 0.012, wood, px, 0.57, 0.025);
    }
  };
  panel(-2.9, 3.99, Math.PI, 4.1);
  panel(2.9, 3.99, Math.PI, 4.1);
  panel(-4.99, 0, Math.PI / 2, 7.9);
  panel(4.99, -2.75, -Math.PI / 2, 2.4);
  panel(4.99, 2.45, -Math.PI / 2, 3.0);
  panel(-4.55, -3.99, 0, 0.85);
  panel(-1.68, -3.99, 0, 1.0);
  panel(1.68, -3.99, 0, 1.0);
  panel(4.55, -3.99, 0, 0.85);

  // ---------------------------------------------------------------- windows & curtains
  const curtain = (x: number, width: number, top: number) => {
    const g = new THREE.PlaneGeometry(width, top, 36, 14);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / width + 0.5;
      const v = p.getY(i) / top + 0.5;
      const gather = 1 - 0.35 * Math.exp(-(((v - 0.38) * 5) ** 2));
      p.setX(i, p.getX(i) * gather);
      p.setZ(i, Math.sin(u * Math.PI * 9) * 0.05 * (1.3 - v * 0.5));
    }
    g.computeVertexNormals();
    mesh(room, g, std(0x7a1522, 0.92, 0, { side: THREE.DoubleSide }), x, top / 2, -3.84);
  };
  for (const cx of [-3.1, 3.1]) {
    const w = group(room, cx, 1.85, -4.12);
    const frame = (fw: number, fh: number, x: number, y: number, d = 0.09) => box(w, fw, fh, d, cream, x, y, 0);
    frame(1.8, 0.1, 0, 1.06);
    frame(1.8, 0.1, 0, -1.06);
    frame(0.1, 2.2, -0.86, 0);
    frame(0.1, 2.2, 0.86, 0);
    frame(0.045, 2.1, 0, 0, 0.05);
    frame(1.72, 0.045, 0, 0.45, 0.05);
    frame(1.72, 0.045, 0, -0.3, 0.05);
    glass(mesh(w, new THREE.PlaneGeometry(1.72, 2.1), paneMat));
    soft(room, 2.0, 0.07, 0.32, 0.02, cream, cx, 0.77, -3.98);
    curtain(cx - 1.02, 0.42, 3.1);
    curtain(cx + 1.02, 0.42, 3.1);
    const rod = cyl(room, 0.018, 0.018, 2.6, brass, cx, 3.12, -3.84);
    rod.rotation.z = Math.PI / 2;
    for (const s of [-1.3, 1.3]) ball(room, 0.045, brass, cx + s, 3.12, -3.84);
  }
  curtain(-1.4, 0.42, 3.2);
  curtain(1.4, 0.42, 3.2);
  const doorRod = cyl(room, 0.02, 0.02, 3.3, brass, 0, 3.22, -3.84);
  doorRod.rotation.z = Math.PI / 2;
  soft(room, 3.0, 0.22, 0.12, 0.05, velvetRed, 0, 3.14, -3.86);

  // French doors to the balcony.
  const leaves = [-1, 1].map((side) => {
    const hinge = group(room, side * 1.14, 0, -4.04);
    const leaf = act(group(hinge, -side * 0.57, 0, 0), "doors");
    for (const x of [-0.53, 0.53]) box(leaf, 0.08, 2.96, 0.06, cream, x, 1.49, 0);
    for (const [y, h] of [[0.2, 0.36], [0.98, 0.07], [1.66, 0.05], [2.32, 0.05], [2.93, 0.1]]) box(leaf, 1.0, h, 0.055, cream, 0, y, 0);
    glass(mesh(leaf, new THREE.PlaneGeometry(1.0, 2.6), paneMat, 0, 1.64, 0));
    for (const z of [-0.06, 0.06]) {
      ball(leaf, 0.032, brass, -side * 0.45, 1.08, z);
    }
    return { hinge, side };
  });
  wall(room, stone, -1.15, 1.15, -0.2, 0.004, -4.28, -4);

  // ---------------------------------------------------------------- balcony
  const bal = group(room);
  wall(bal, stone, -4.35, 4.35, -0.35, -0.004, -6.9, -4.25, 1.4);
  const snowPatch = (x: number, z: number, sx: number, sz: number) => {
    const s = ball(bal, 1, snowMat, x, -0.006, z, 14);
    s.scale.set(sx, 0.045, sz);
    s.castShadow = false;
  };
  for (let i = 0; i < 26; i++) {
    const side = r() > 0.5 ? 1 : -1;
    snowPatch(side * (1.2 + r() * 2.7), -6.55 + r() * (i % 3 === 0 ? 1.8 : 0.3), 0.15 + r() * 0.4, 0.1 + r() * 0.2);
  }
  for (let i = 0; i < 8; i++) snowPatch(-1.2 + i * 0.34, -6.62, 0.3, 0.12);
  const baluster: [number, number][] = [[0.07, 0], [0.075, 0.08], [0.04, 0.14], [0.085, 0.3], [0.05, 0.55], [0.03, 0.68], [0.065, 0.74], [0.065, 0.8]];
  const balGeo = new THREE.LatheGeometry(baluster.map(([a, b]) => new THREE.Vector2(a, b)), 12);
  const spots: [number, number][] = [];
  for (let x = -4.05; x <= 4.06; x += 0.3) spots.push([x, -6.75]);
  for (let z = -6.45; z <= -4.4; z += 0.3) spots.push([-4.2, z], [4.2, z]);
  const balusters = new THREE.InstancedMesh(balGeo, stone, spots.length);
  spots.forEach(([x, z], i) => balusters.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.08, z)));
  balusters.castShadow = balusters.receiveShadow = true;
  bal.add(balusters);
  for (const [w, d, x, z] of [[8.7, 0.28, 0, -6.75], [0.28, 2.4, -4.2, -5.45], [0.28, 2.4, 4.2, -5.45]]) {
    soft(bal, w, 0.14, d, 0.05, stone, x, 0.95, z);
    const cap = new THREE.BoxGeometry(w - 0.04, 0.09, d - 0.04, Math.ceil(w * 9), 2, Math.ceil(d * 9));
    const p = cap.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) <= 0) continue;
      const k = Math.sin(p.getX(i) * 7 + x) * Math.cos(p.getZ(i) * 11 + z) + Math.sin((p.getX(i) + p.getZ(i)) * 17);
      p.setY(i, p.getY(i) * (0.7 + 0.35 * k));
    }
    cap.computeVertexNormals();
    mesh(bal, cap, snowMat, x, 1.06, z);
    box(bal, w, 0.09, d - 0.06, stone, x, 0.045, z);
  }
  for (const x of [-4.2, 4.2]) {
    box(bal, 0.34, 1.02, 0.34, stone, x, 0.5, -6.75);
    ball(bal, 0.17, stone, x, 1.22, -6.75);
  }
  // Lanterns either side of the doors.
  for (const x of [-1.55, 1.55]) {
    const g = group(bal, x, 2.3, -4.42);
    box(g, 0.03, 0.03, 0.2, black, 0, 0.18, 0.08);
    box(g, 0.2, 0.04, 0.2, black, 0, 0.13, 0);
    box(g, 0.16, 0.03, 0.16, black, 0, -0.14, 0);
    box(g, 0.11, 0.22, 0.11, bulb(0xffb55c, 2), 0, 0, 0);
    lamp(g, 0xffa650, 2.2, 6, 0, 0, -0.15);
  }
  // Telescope.
  const scope = act(group(bal, 3.05, 0, -6.05, 0.45), "telescope");
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = cyl(scope, 0.018, 0.022, 1.3, darkWood, Math.cos(a) * 0.2, 0.62, Math.sin(a) * 0.2, 8);
    leg.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3);
  }
  const tube = group(scope, 0, 1.34, 0);
  tube.rotation.x = 0.42;
  cyl(tube, 0.075, 0.055, 0.85, brass, 0, 0, -0.1).rotation.x = -Math.PI / 2;
  cyl(tube, 0.09, 0.09, 0.08, darkWood, 0, 0, -0.55).rotation.x = -Math.PI / 2;
  cyl(tube, 0.03, 0.03, 0.14, black, 0, 0, 0.38).rotation.x = -Math.PI / 2;
  block(2.7, 3.4, -6.4, -5.7);
  // A small iron table with two glasses, and a potted fir.
  const fir = group(bal, -3.6, 0, -6.15);
  cyl(fir, 0.22, 0.16, 0.34, velvetRed, 0, 0.17, 0);
  for (let i = 0; i < 5; i++) mesh(fir, new THREE.ConeGeometry(0.42 - i * 0.07, 0.42, 10), std(0x0f3a28, 0.9), 0, 0.55 + i * 0.22, 0);
  for (let i = 0; i < 42; i++) {
    const h = r();
    const a = r() * 7;
    const rad = 0.4 * (1 - h) + 0.05;
    ball(fir, 0.018, glow([0xffd27a, 0xff5f6d, 0x6fe0ff][i % 3], 2.4), Math.cos(a) * rad, 0.42 + h * 1.05, Math.sin(a) * rad, 6).castShadow = false;
  }
  block(-4.1, -3.2, -6.6, -5.7);

  // ---------------------------------------------------------------- the hotel's own facade
  const facade = painted(512, 512, (c, w, h) => {
    c.fillStyle = "#2a2230";
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const lit = r() > 0.45;
        c.fillStyle = "#4a3f52";
        c.fillRect(x * 128 + 34, y * 128 + 22, 60, 92);
        c.fillStyle = lit ? "#e9a653" : "#0d1020";
        c.fillRect(x * 128 + 40, y * 128 + 28, 48, 80);
        c.fillStyle = "#2a2230";
        c.fillRect(x * 128 + 63, y * 128 + 28, 3, 80);
        c.fillRect(x * 128 + 40, y * 128 + 56, 48, 3);
        c.fillStyle = "#aab6dc";
        c.fillRect(x * 128 + 30, y * 128 + 112, 68, 6);
      }
      c.fillStyle = "#584c60";
      c.fillRect(0, y * 128 + 124, w, 4);
    }
  });
  facade.wrapS = facade.wrapT = THREE.RepeatWrapping;
  const facadeMat = new THREE.MeshBasicMaterial({ map: facade, color: 0x9999aa });
  const face = (x0: number, x1: number, y0: number, y1: number) => wall(room, facadeMat, x0, x1, y0, y1, -4.5, -4.27, 9).castShadow = false;
  face(-18, -5.2, STREET, 9);
  face(5.2, 18, STREET, 9);
  face(-5.2, 5.2, STREET, -0.36);
  face(-5.2, 5.2, 4.3, 9);
  wall(room, stone, -18, 18, 4.05, 4.35, -4.75, -4.25);
  wall(room, snowMat, -18, 18, 4.35, 4.45, -4.75, -4.25);

  // ---------------------------------------------------------------- rug
  const carpet = mesh(room, new THREE.PlaneGeometry(4.4, 3.3), std(0xb4a8a0, 0.98, 0, { map: rug() }), 0.3, 0.008, -0.2);
  carpet.rotation.x = -Math.PI / 2;
  carpet.castShadow = false;

  // ---------------------------------------------------------------- bed
  const bed = act(group(room, -3.65, 0, -0.2), "bed");
  soft(bed, 2.45, 0.32, 2.2, 0.05, darkWood, 0, 0.26, 0);
  soft(bed, 2.34, 0.26, 2.08, 0.1, white, 0.02, 0.52, 0);
  soft(bed, 1.7, 0.16, 2.16, 0.08, plum, 0.36, 0.67, 0);
  soft(bed, 0.34, 0.08, 2.17, 0.04, white, -0.5, 0.75, 0);
  soft(bed, 0.55, 0.06, 2.24, 0.025, velvetGold, 0.85, 0.755, 0);
  soft(bed, 0.14, 1.5, 2.4, 0.06, velvetTeal, -1.29, 1.05, 0);
  for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) ball(bed, 0.025, brass, -1.215, 0.95 + j * 0.28, -0.9 + i * 0.3 + (j % 2) * 0.15, 8);
  for (const z of [-1.22, 1.22]) {
    cyl(bed, 0.05, 0.05, 1.9, darkWood, -1.3, 0.95, z);
    ball(bed, 0.075, brass, -1.3, 1.94, z);
    cyl(bed, 0.05, 0.05, 0.8, darkWood, 1.24, 0.4, z * 0.9);
    ball(bed, 0.07, brass, 1.24, 0.85, z * 0.9);
  }
  for (const z of [-0.52, 0.52]) {
    const p = soft(bed, 0.5, 0.2, 0.86, 0.1, white, -0.9, 0.76, z);
    p.rotation.z = 0.3;
    float(p, 0.9 + r() * 0.4, 0.9);
    const c = soft(bed, 0.16, 0.42, 0.42, 0.08, z < 0 ? velvetRed : velvetTeal, -0.62, 0.9, z * 0.75);
    c.rotation.set(z * 0.3, 0, 0.35);
    float(c, 1.2 + r() * 0.5, 1.4);
  }
  block(-5, -2.35, -1.5, 1.05);

  // The hotel cat.
  const cat = act(group(room, -3.0, 0.83, 0.42, 0.7), "cat");
  const fur = std(0x1b1718, 0.95);
  const loaf = ball(cat, 0.19, fur, 0, 0.09, 0);
  loaf.scale.set(1.15, 0.65, 0.95);
  const head = group(cat, 0.19, 0.16, 0.08, 0.5);
  ball(head, 0.095, fur);
  for (const s of [-1, 1]) {
    mesh(head, new THREE.ConeGeometry(0.038, 0.075, 8), fur, 0, 0.092, s * 0.05).rotation.x = s * 0.25;
    ball(head, 0.014, glow(0xc8ff4a, 1.3), 0.085, 0.015, s * 0.036, 8);
  }
  ball(head, 0.01, std(0xc96f7a, 0.6), 0.096, -0.02, 0, 8);
  const tail = mesh(cat, new THREE.TorusGeometry(0.19, 0.033, 10, 24, 3.6), fur, -0.02, 0.035, 0.01);
  tail.rotation.x = Math.PI / 2;
  updaters.push((t) => loaf.scale.setY(0.65 + Math.sin(t * 1.9) * 0.025));
  float(cat, 1.1, 0.7);

  // Nightstands.
  for (const z of [-1.75, 1.4]) {
    const g = group(room, -4.65, 0, z);
    soft(g, 0.55, 0.55, 0.5, 0.03, wood, 0, 0.3, 0);
    box(g, 0.02, 0.03, 0.16, brass, 0.29, 0.4, 0);
    const l = group(g, 0, 0.58, 0);
    lathe(l, [[0, 0], [0.13, 0], [0.12, 0.03], [0.04, 0.06], [0.09, 0.18], [0.02, 0.3], [0.015, 0.42]], brass);
    lathe(l, [[0.21, 0.36], [0.13, 0.62]], shade(0xf1d9a8, 0xffa54a, 0.9));
    ball(l, 0.04, bulb(0xffd9a0, 2), 0, 0.46, 0, 10).castShadow = false;
    lamp(l, 0xffa95a, 3.2, 6, 0.05, 0.5, 0);
    float(l, 0.8 + r() * 0.3, 0.3);
    block(-5, -4.35, z - 0.28, z + 0.28);
  }
  // Slippers, and a stack of books that will not stay stacked.
  for (const z of [0, 0.18]) {
    const s = soft(room, 0.27, 0.07, 0.11, 0.035, velvetRed, -2.2, 0.04, 0.55 + z);
    s.rotation.y = 0.2 - z;
    float(s, 1.0 + z, 2);
  }
  const bookColors = [0x7a1f26, 0x1f4b5c, 0x8a6a24, 0x2f4a2a, 0x4a2a5a, 0x93401f, 0x222c4f];
  const books = bookColors.map((c) => std(c, 0.65));
  for (let i = 0; i < 6; i++) {
    const g = group(room, -2.3, 0.035 + i * 0.058, -1.55, (r() - 0.5) * 0.7);
    soft(g, 0.3 - i * 0.012, 0.055, 0.22, 0.008, books[i], 0, 0, 0);
    box(g, 0.28 - i * 0.012, 0.035, 0.005, cream, 0, 0, 0.111);
    float(g, 0.6 + i * 0.28, 2.2);
  }

  // ---------------------------------------------------------------- fireplace
  const veined = std(0xffffff, 0.22, 0.05, { map: marble("#e7e0d4", "#6b5a52", 3) });
  const hearth = act(group(room, 4.62, 0, -0.3), "fire");
  box(hearth, 0.5, 1.2, 0.42, veined, 0.13, 0.6, -0.86);
  box(hearth, 0.5, 1.2, 0.42, veined, 0.13, 0.6, 0.86);
  box(hearth, 0.5, 0.34, 1.3, veined, 0.13, 1.03, 0);
  box(hearth, 0.12, 0.9, 1.3, black, 0.33, 0.45, 0);
  soft(hearth, 0.72, 0.09, 2.45, 0.02, veined, 0.06, 1.25, 0);
  soft(hearth, 0.9, 0.06, 2.3, 0.02, stone, -0.08, 0.03, 0);
  box(hearth, 0.36, HEIGHT - 1.29, 2.0, paper, 0.2, (HEIGHT + 1.29) / 2, 0);
  for (const [x, y, z, ry] of [[0.05, 0.12, -0.05, 0.25], [0.12, 0.12, 0.08, -0.35], [0.06, 0.23, 0, 0.05]]) {
    const log = cyl(hearth, 0.065, 0.075, 0.78, std(0x2b160b, 0.9, 0, { emissive: 0xff3b00, emissiveIntensity: 0.18 }), x, y, z, 10);
    log.rotation.set(Math.PI / 2, 0, ry);
  }
  for (let i = 0; i < 5; i++) {
    const f = mesh(hearth, new THREE.PlaneGeometry(0.5 + r() * 0.3, 0.55 + r() * 0.3), flameShader(time, i * 7.3), -0.02 + (i % 3) * 0.08, 0.42, -0.3 + i * 0.15);
    f.rotation.y = -Math.PI / 2 + (r() - 0.5) * 0.7;
    f.castShadow = f.receiveShadow = false;
  }
  const fireLight = new THREE.PointLight(0xff7a2a, 9, 9, 1.7);
  fireLight.position.set(3.85, 0.65, -0.3);
  room.add(fireLight);
  block(4.1, 5, -1.55, 0.95);

  // Mantel ornaments.
  for (const z of [-1.3, -1.1]) {
    const c = group(room, 4.55, 1.3, z);
    lathe(c, [[0, 0], [0.07, 0], [0.02, 0.04], [0.02, z < -1.2 ? 0.3 : 0.2], [0.04, z < -1.2 ? 0.32 : 0.22]], brass);
    const h = z < -1.2 ? 0.32 : 0.22;
    cyl(c, 0.018, 0.018, 0.14, cream, 0, h + 0.07, 0, 8);
    const f = ball(c, 0.016, glow(0xffc46a, 3.5), 0, h + 0.165, 0, 8);
    f.scale.y = 2;
    f.castShadow = false;
    updaters.push((t) => f.scale.set(1, 2 + Math.sin(t * 13 + z * 9) * 0.35, 1));
    float(c, 0.7, 0.8);
  }
  // A snow globe with a very small whale.
  const globe = act(group(room, 4.45, 1.3, 0.55), "globe");
  cyl(globe, 0.11, 0.13, 0.07, darkWood, 0, 0.035, 0);
  glass(ball(globe, 0.14, std(0xbfe4ff, 0.02, 0.3, { transparent: true, opacity: 0.2, depthWrite: false }), 0, 0.19, 0, 28));
  const tiny = group(globe, 0, 0.19, 0);
  ball(tiny, 0.05, std(0x1d4e78, 0.4, 0, { emissive: 0x0a3050 }), 0, 0, 0).scale.set(1.5, 0.75, 0.8);
  mesh(tiny, new THREE.ConeGeometry(0.035, 0.05, 3), std(0x1d4e78, 0.4), -0.085, 0.02, 0).rotation.z = 1.2;
  const flakeGeo = new THREE.BufferGeometry();
  const flake = Array.from({ length: 90 }, () => new THREE.Vector3().randomDirection().multiplyScalar(0.12 * Math.cbrt(r())));
  flakeGeo.setFromPoints(flake);
  const globeSnow = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ size: 0.008, color: 0xffffff }));
  globeSnow.position.y = 0.19;
  globeSnow.raycast = () => {};
  globe.add(globeSnow);
  let shake = 0;
  updaters.push((t, dt) => {
    shake = Math.max(0, shake - dt * 0.35);
    globeSnow.rotation.y += dt * (0.15 + shake * 9);
    globeSnow.rotation.x = Math.sin(t * 7) * shake;
    tiny.position.y = 0.19 + Math.sin(t * 1.4) * 0.012;
    tiny.rotation.y += dt * (0.3 + shake * 5);
  });
  float(globe, 0.75, 1);

  const frame = (kind: "breach" | "lighthouse" | "moon", x: number, y: number, z: number, ry: number, w: number, h: number) => {
    const g = group(room, x, y, z, ry);
    soft(g, w + 0.14, h + 0.14, 0.07, 0.025, brass, 0, 0, 0.035);
    mesh(g, new THREE.PlaneGeometry(w, h), std(0xffffff, 0.6, 0, { map: painting(kind) }), 0, 0, 0.072);
    return g;
  };
  frame("breach", 4.43, 2.2, -0.3, -Math.PI / 2, 1.5, 1.0);
  float(frame("moon", -4.99, 2.45, -0.2, Math.PI / 2, 1.5, 0.95), 0.25, 0.08);
  float(frame("lighthouse", 2.6, 2.3, 3.99, Math.PI, 1.3, 0.87), 0.2, 0.1);

  // ---------------------------------------------------------------- armchair, champagne
  const chair = group(room, 3.0, 0, 1.25, -2.3);
  soft(chair, 0.95, 0.28, 0.9, 0.1, velvetGold, 0, 0.32, 0);
  soft(chair, 0.66, 0.16, 0.68, 0.07, velvetGold, 0, 0.5, 0.08);
  const backrest = soft(chair, 0.82, 0.85, 0.24, 0.11, velvetGold, 0, 0.82, -0.36);
  backrest.rotation.x = -0.14;
  for (const x of [-0.45, 0.45]) {
    soft(chair, 0.2, 0.36, 0.86, 0.095, velvetGold, x, 0.57, 0.02);
    for (const z of [-0.35, 0.35]) cyl(chair, 0.035, 0.02, 0.18, darkWood, x * 0.9, 0.09, z, 8);
  }
  soft(chair, 0.36, 0.32, 0.14, 0.07, velvetTeal, 0.1, 0.72, -0.19).rotation.x = -0.25;
  block(2.5, 3.5, 0.75, 1.75);
  float(chair, 0.55, 0.35);

  const table = group(room, 3.35, 0, -1.55);
  cyl(table, 0.36, 0.36, 0.04, veined, 0, 0.62, 0, 36);
  cyl(table, 0.03, 0.03, 0.6, brass, 0, 0.31, 0);
  cyl(table, 0.22, 0.26, 0.035, brass, 0, 0.02, 0);
  block(2.95, 3.75, -1.95, -1.15);
  float(table, 0.35, 0.25);
  const bucket = act(group(room, 3.42, 0.645, -1.62), "champagne");
  lathe(bucket, [[0, 0], [0.085, 0], [0.125, 0.22], [0.138, 0.225], [0.12, 0.215]], std(0xc9ced6, 0.18, 1));
  for (let i = 0; i < 9; i++) box(bucket, 0.045, 0.045, 0.045, std(0xcfeaff, 0.05, 0.2, { transparent: true, opacity: 0.6 }), (r() - 0.5) * 0.14, 0.2, (r() - 0.5) * 0.14).rotation.set(r() * 3, r() * 3, 0);
  const bottle = group(bucket, 0.02, 0.07, 0);
  bottle.rotation.z = -0.22;
  lathe(bottle, [[0, 0], [0.062, 0], [0.062, 0.2], [0.022, 0.29], [0.02, 0.37], [0, 0.37]], std(0x10341f, 0.12, 0.35));
  cyl(bottle, 0.025, 0.022, 0.07, brass, 0, 0.345, 0, 12);
  cyl(bottle, 0.0635, 0.0635, 0.08, cream, 0, 0.1, 0);
  const cork = cyl(bottle, 0.018, 0.015, 0.05, std(0xc59a62, 0.8), 0, 0.39, 0, 10);
  float(bucket, 0.85, 1.2);
  for (const [x, z] of [[3.18, -1.42], [3.24, -1.73]]) {
    const g = act(group(room, x, 0.645, z), "champagne");
    lathe(g, [[0, 0], [0.04, 0], [0.006, 0.01], [0.005, 0.09], [0.045, 0.11], [0.058, 0.15]], std(0xdff4ff, 0.04, 0.5, { transparent: true, opacity: 0.4, side: THREE.DoubleSide }));
    cyl(g, 0.048, 0.036, 0.025, std(0xffd36b, 0.2, 0.3, { emissive: 0x6a4600, transparent: true, opacity: 0.85 }), 0, 0.12, 0, 16);
    float(g, 1.05 + r() * 0.5, 1.5);
  }

  // ---------------------------------------------------------------- the button
  const pedestal = group(room, -1.85, 0, -2.75);
  lathe(pedestal, [[0, 0], [0.24, 0], [0.24, 0.06], [0.13, 0.1], [0.1, 0.9], [0.17, 0.97], [0.2, 1.0], [0.2, 1.05], [0, 1.05]], veined);
  const button = act(group(pedestal, 0, 1.05, 0), "button");
  cyl(button, 0.17, 0.18, 0.035, brass, 0, 0.018, 0, 36);
  const capMat = std(0xd1101f, 0.22, 0.1, { emissive: 0xaa0010, emissiveIntensity: 0.5 });
  const cap = group(button, 0, 0.035, 0);
  cyl(cap, 0.1, 0.105, 0.05, capMat, 0, 0.025, 0, 36);
  ball(cap, 0.1, capMat, 0, 0.05, 0, 28).scale.y = 0.42;
  const hood = group(button, 0, 0.035, -0.17);
  hood.rotation.x = -1.9;
  glass(mesh(hood, new THREE.SphereGeometry(0.16, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), std(0xcfe8ff, 0.03, 0.4, { transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }), 0, 0, 0.17));
  mesh(hood, new THREE.TorusGeometry(0.16, 0.008, 8, 40), brass, 0, 0, 0.17).rotation.x = Math.PI / 2;
  ball(hood, 0.02, brass, 0, 0.165, 0.17, 10);
  const sign = group(pedestal, 0, 0.72, 0.2);
  sign.rotation.x = -0.2;
  act(box(sign, 0.42, 0.22, 0.015, brass), "button");
  act(mesh(sign, new THREE.PlaneGeometry(0.39, 0.19), std(0xffffff, 0.8, 0, { map: card(["PLEASE DO NOT PRESS", "unless you would like", "to meet her"], 512, 250, "#d9cba4", "#140a02") }), 0, 0, 0.009), "button");
  const buttonLight = new THREE.PointLight(0xff2233, 0.7, 2.2, 2);
  buttonLight.position.set(-1.85, 1.35, -2.7);
  room.add(buttonLight);
  block(-2.12, -1.58, -3.02, -2.48);

  // ---------------------------------------------------------------- light switches
  const rockers: THREE.Object3D[] = [];
  for (const [x, z, ry] of [[1.68, -3.93, 0], [-1.0, 3.93, Math.PI]]) {
    const g = act(group(room, x, 1.42, z, ry), "switch");
    soft(g, 0.17, 0.25, 0.025, 0.01, brass);
    const lever = group(g, 0, 0, 0.015);
    cyl(lever, 0.014, 0.02, 0.09, cream, 0, 0, 0.04, 10).rotation.x = Math.PI / 2;
    ball(lever, 0.026, cream, 0, 0, 0.085, 12);
    rockers.push(lever);
    // A tiny pilot light so it can be found in the dark.
    ball(g, 0.01, glow(0x66ffd0, 2), 0, -0.095, 0.016, 8);
  }

  // ---------------------------------------------------------------- grandfather clock
  const clock = act(group(room, -4.72, 0, -2.75, Math.PI / 2), "clock");
  soft(clock, 0.62, 0.42, 0.42, 0.03, darkWood, 0, 0.21, 0);
  box(clock, 0.44, 1.35, 0.06, darkWood, 0, 1.07, -0.14);
  for (const x of [-0.21, 0.21]) box(clock, 0.05, 1.35, 0.32, darkWood, x, 1.07, 0);
  soft(clock, 0.58, 0.58, 0.4, 0.04, darkWood, 0, 2.03, 0);
  const crown = mesh(clock, new THREE.CylinderGeometry(0.29, 0.29, 0.36, 24, 1, false, -Math.PI / 2, Math.PI), darkWood, 0, 2.3, 0);
  crown.rotation.x = -Math.PI / 2;
  crown.scale.z = 0.55;
  ball(clock, 0.05, brass, 0, 2.5, 0);
  const faceTex = painted(256, 256, () => {});
  mesh(clock, new THREE.CircleGeometry(0.22, 40), std(0xffffff, 0.5, 0, { map: faceTex, emissive: 0xffffff, emissiveMap: faceTex, emissiveIntensity: 0.25 }), 0, 2.03, 0.204);
  mesh(clock, new THREE.TorusGeometry(0.225, 0.016, 10, 48), brass, 0, 2.03, 0.206);
  const pendulum = group(clock, 0, 1.68, 0);
  cyl(pendulum, 0.008, 0.008, 0.78, brass, 0, -0.39, 0, 8);
  cyl(pendulum, 0.1, 0.1, 0.025, brass, 0, -0.8, 0, 28).rotation.x = Math.PI / 2;
  glass(mesh(clock, new THREE.PlaneGeometry(0.38, 1.3), paneMat, 0, 1.07, 0.165));
  updaters.push((t) => (pendulum.rotation.z = Math.sin(t * Math.PI) * 0.13));
  const setClock = (seconds: number) => {
    drawClockFace((faceTex.image as HTMLCanvasElement).getContext("2d")!, 256, seconds);
    faceTex.needsUpdate = true;
  };
  block(-5, -4.4, -3.1, -2.4);

  // ---------------------------------------------------------------- gramophone
  const gram = act(group(room, -2.9, 0, 3.5, Math.PI), "gramophone");
  soft(gram, 1.0, 0.62, 0.55, 0.03, wood, 0, 0.42, 0);
  for (const x of [-0.42, 0.42]) for (const z of [-0.2, 0.2]) cyl(gram, 0.03, 0.02, 0.12, darkWood, x, 0.06, z, 8);
  soft(gram, 0.52, 0.12, 0.44, 0.02, darkWood, -0.1, 0.8, 0);
  const record = group(gram, -0.13, 0.875, 0);
  cyl(record, 0.19, 0.19, 0.012, std(0x0b0b0d, 0.25, 0.4), 0, 0, 0, 40);
  cyl(record, 0.065, 0.065, 0.015, velvetRed, 0, 0.001, 0);
  box(record, 0.07, 0.002, 0.012, cream, 0.02, 0.01, 0);
  const horn = group(gram, 0.14, 0.86, -0.1);
  horn.rotation.set(0.75, 0, -0.55);
  lathe(horn, [[0.02, 0], [0.035, 0.18], [0.075, 0.34], [0.15, 0.47], [0.29, 0.56]], std(0xd8a84e, 0.25, 0.9, { side: THREE.DoubleSide }), 0, 0, 0, 32);
  block(-3.45, -2.35, 3.15, 4);
  float(gram, 0.65, 0.3);
  const spin = { on: true };
  updaters.push((_t, dt) => spin.on && (record.rotation.y -= dt * 4));

  // ---------------------------------------------------------------- reservations desk
  const desk = group(room, 3.2, 0, 3.35);
  soft(desk, 1.6, 0.07, 0.75, 0.02, darkWood, 0, 0.78, 0);
  box(desk, 1.45, 0.11, 0.62, wood, 0, 0.69, 0.02);
  for (const x of [-0.72, 0.72]) for (const z of [-0.3, 0.3]) cyl(desk, 0.035, 0.022, 0.75, darkWood, x, 0.375, z, 10);
  for (const x of [-0.35, 0.35]) ball(desk, 0.022, brass, x, 0.69, -0.3);
  box(desk, 0.62, 0.006, 0.45, std(0x154030, 0.9), 0, 0.819, -0.04);
  block(2.35, 4.05, 2.9, 3.8);
  const ledgerTex = painted(768, 512, (c, w, h) => drawLedger(c, w, h, []));
  const ledger = act(group(desk, 0, 0.84, -0.05, Math.PI), "desk");
  box(ledger, 0.58, 0.025, 0.4, velvetRed, 0, 0, 0);
  const page = mesh(ledger, new THREE.PlaneGeometry(0.55, 0.37), std(0xffffff, 0.9, 0, { map: ledgerTex, emissive: 0xffffff, emissiveMap: ledgerTex, emissiveIntensity: 0.05, color: 0xbbbbbb }), 0, 0.015, 0);
  page.rotation.x = -Math.PI / 2;
  const writeLedger = (entries: string[]) => {
    const c = (ledgerTex.image as HTMLCanvasElement).getContext("2d")!;
    drawLedger(c, 768, 512, entries);
    ledgerTex.needsUpdate = true;
  };
  const tent = act(group(desk, -0.55, 0.815, -0.2, Math.PI), "desk");
  const tentFace = mesh(tent, new THREE.PlaneGeometry(0.34, 0.16), std(0xffffff, 0.8, 0, { map: card(["Reservations", "open the register"], 512, 240), emissive: 0x2a1a0a, side: THREE.DoubleSide }), 0, 0.078, 0);
  tentFace.rotation.x = -0.22;
  const bell = act(group(desk, 0.48, 0.815, -0.18), "bell");
  cyl(bell, 0.085, 0.085, 0.015, darkWood, 0, 0.008, 0);
  mesh(bell, new THREE.SphereGeometry(0.075, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), brass, 0, 0.015, 0);
  cyl(bell, 0.01, 0.01, 0.04, brass, 0, 0.1, 0, 8);
  ball(bell, 0.018, brass, 0, 0.125, 0, 10);
  const banker = group(desk, 0.55, 0.815, 0.15);
  cyl(banker, 0.09, 0.11, 0.025, brass, 0, 0.012, 0);
  cyl(banker, 0.012, 0.012, 0.36, brass, 0, 0.2, 0, 8);
  const hoodMat = shade(0x1f6b4a, 0x1c8a55, 0.45);
  const lid = cyl(banker, 0.075, 0.075, 0.34, hoodMat, -0.08, 0.39, -0.05);
  lid.rotation.z = Math.PI / 2;
  box(banker, 0.3, 0.012, 0.09, bulb(0xffdca0, 1.4), -0.08, 0.315, -0.05).castShadow = false;
  lamp(banker, 0xffc57a, 1.1, 4, -0.15, 0.27, -0.12);
  float(banker, 0.7, 0.4);
  const seat = group(room, 3.2, 0, 2.65, 0);
  soft(seat, 0.5, 0.09, 0.48, 0.04, velvetTeal, 0, 0.48, 0);
  soft(seat, 0.48, 0.34, 0.07, 0.03, velvetTeal, 0, 0.92, -0.23);
  for (const x of [-0.21, 0.21]) {
    cyl(seat, 0.025, 0.018, 0.45, darkWood, x, 0.225, 0.19, 8);
    cyl(seat, 0.025, 0.02, 1.0, darkWood, x, 0.5, -0.23, 8);
  }
  block(2.93, 3.47, 2.4, 2.9);
  float(seat, 0.9, 0.8);

  // ---------------------------------------------------------------- shelves, door, luggage
  const shelf = group(room, -4.82, 0, 2.75, Math.PI / 2);
  for (const x of [-0.72, 0.72]) box(shelf, 0.05, 2.3, 0.34, darkWood, x, 1.15, 0);
  for (let s = 0; s < 5; s++) {
    box(shelf, 1.44, 0.04, 0.34, darkWood, 0, 0.12 + s * 0.53, 0);
    if (s === 4) break;
    let x = -0.66;
    while (x < 0.6) {
      const w = 0.035 + r() * 0.045;
      const h = 0.27 + r() * 0.15;
      const b = soft(shelf, w, h, 0.22, 0.008, books[Math.floor(r() * books.length)], x + w / 2, 0.14 + s * 0.53 + h / 2, 0.02);
      if (r() > 0.82) float(b, 0.1 + r() * 0.5, 2.5);
      x += w + 0.008 + (r() > 0.92 ? 0.12 : 0);
    }
  }
  block(-5, -4.6, 2.0, 3.5);

  const door = group(room, 0, 0, 3.97, Math.PI);
  box(door, 1.35, 2.62, 0.04, cream, 0, 1.31, 0);
  soft(door, 1.15, 2.5, 0.07, 0.02, darkWood, 0, 1.25, 0.02);
  for (const [y, h] of [[0.55, 0.75], [1.55, 0.95]]) soft(door, 0.82, h, 0.03, 0.012, wood, 0, y, 0.06);
  ball(door, 0.045, brass, 0.45, 1.12, 0.1);
  mesh(door, new THREE.PlaneGeometry(0.3, 0.15), std(0xffffff, 0.35, 0.5, { map: doorPlaque("72"), emissive: 0x241804 }), 0, 2.26, 0.063);

  const luggage = group(room, 1.45, 0, 3.6, 0.25);
  for (const x of [-0.3, 0.3]) for (const z of [-0.18, 0.18]) cyl(luggage, 0.015, 0.015, 0.4, brass, x, 0.2, z, 8);
  box(luggage, 0.7, 0.03, 0.42, velvetRed, 0, 0.41, 0);
  const trunk = group(luggage, 0, 0.56, 0);
  const leather = std(0x6b3818, 0.55);
  soft(trunk, 0.66, 0.26, 0.4, 0.05, leather);
  for (const x of [-0.18, 0.18]) box(trunk, 0.05, 0.268, 0.408, darkWood, x, 0, 0);
  mesh(trunk, new THREE.TorusGeometry(0.07, 0.012, 8, 20, Math.PI), darkWood, 0, 0.13, 0);
  float(trunk, 1.1, 0.9);
  const hat = group(luggage, 0.05, 0.71, 0.02);
  cyl(hat, 0.17, 0.17, 0.012, black);
  cyl(hat, 0.095, 0.105, 0.18, black, 0, 0.095, 0);
  cyl(hat, 0.106, 0.108, 0.035, velvetRed, 0, 0.025, 0);
  float(hat, 1.5, 2);
  block(1.05, 1.85, 3.3, 4);

  // ---------------------------------------------------------------- chandelier
  const chand = group(room, 0.2, 2.95, -0.2);
  cyl(chand, 0.012, 0.012, 0.6, brass, 0, 0.45, 0, 8);
  cyl(chand, 0.12, 0.05, 0.08, brass, 0, 0.73, 0);
  ball(chand, 0.08, brass, 0, 0.14, 0);
  const crystalGeo = new THREE.OctahedronGeometry(0.03);
  const crystalMat = std(0xe8f6ff, 0.18, 0.6, { emissive: 0x302414, transparent: true, opacity: 0.85 });
  const drops: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion();
  for (const [radius, y, n] of [[0.55, 0, 10], [0.3, 0.22, 6]]) {
    mesh(chand, new THREE.TorusGeometry(radius, 0.016, 8, 56), brass, 0, y, 0).rotation.x = Math.PI / 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      cyl(chand, 0.02, 0.012, 0.11, cream, x, y + 0.07, z, 8).castShadow = false;
      const f = ball(chand, 0.018, bulb(0xffd28a, 1.6), x, y + 0.155, z, 8);
      f.scale.y = 1.9;
      f.castShadow = false;
      for (let k = 0; k < 7; k++) {
        const b = a + (k / 7) * ((Math.PI * 2) / n);
        const sag = Math.sin((k / 7) * Math.PI) * 0.09;
        drops.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(b) * radius, y - 0.04 - sag, Math.sin(b) * radius), q, new THREE.Vector3(1, k ? 1.4 : 3, 1)));
      }
    }
  }
  const crystals = new THREE.InstancedMesh(crystalGeo, crystalMat, drops.length);
  drops.forEach((m, i) => crystals.setMatrixAt(i, m));
  chand.add(crystals);
  updaters.push((t) => (chand.rotation.y = Math.sin(t * 0.2) * 0.08));

  const main = new THREE.SpotLight(0xffd2a0, 24, 12, 1.42, 0.85, 1.5);
  main.position.set(0.2, 3.5, -0.2);
  main.target.position.set(0.2, 0, -0.2);
  main.castShadow = true;
  main.shadow.mapSize.set(1024, 1024);
  main.shadow.bias = -0.0004;
  main.shadow.normalBias = 0.02;
  room.add(main, main.target);
  switched.push({ light: main, on: main.intensity });
  lamp(room, 0xffc98a, 3.5, 8, 0.2, 2.75, -0.2);

  // A warm halo hangs about each flame.
  const halo = new THREE.SpriteMaterial({ map: dotTexture(), color: 0xff9a40, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending });
  const halos = [[-4.65, 1.05, -1.75], [-4.65, 1.05, 1.4], [0.2, 3.05, -0.2]].map(([x, y, z]) => {
    const s = new THREE.Sprite(halo);
    s.position.set(x, y, z);
    s.scale.setScalar(1.1);
    s.raycast = () => {};
    room.add(s);
    return s;
  });

  room.updateMatrixWorld(true);
  for (const f of floaters) {
    f.base = f.obj.position.clone();
    f.rot = f.obj.rotation.clone();
  }

  return {
    group: room,
    floaters,
    obstacles,
    switched,
    shades,
    bulbs,
    halo,
    halos,
    stars,
    rockers,
    leaves,
    fireLight,
    buttonLight,
    cap,
    capMat,
    cork,
    bottle,
    cat,
    spin,
    setClock,
    writeLedger,
    shakeGlobe: () => (shake = 1),
    update: (t: number, dt: number) => updaters.forEach((u) => u(t, dt)),
  };
}
