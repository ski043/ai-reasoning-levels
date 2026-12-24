import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import * as tex from "./textures";
import { canvasTexture, glowTexture, rng } from "./util";

export const HALF_W = 5;
export const HALF_D = 4;
export const HEIGHT = 4.4;
export const WINDOW = { y: 2.1, r: 1.9 };

export type Action = "switch" | "button" | "ledger" | "gramophone" | "window" | "card" | "jar" | "door" | "clock" | "board" | "pearls";

export interface Interactable {
  object: THREE.Object3D;
  action: Action;
  hint: string;
}

export interface Collider {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export function buildInterior() {
  const group = new THREE.Group();
  const interactables: Interactable[] = [];
  const colliders: Collider[] = [];
  const floaters: THREE.Object3D[] = [];
  const glows: { mat: THREE.MeshStandardMaterial | THREE.SpriteMaterial; on: number; off: number }[] = [];
  const r = rng(3);

  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const brass = std({ color: 0xc9974d, metalness: 1, roughness: 0.32 });
  const darkBrass = std({ color: 0x7a5a2e, metalness: 1, roughness: 0.45 });
  const wood = std({ map: tex.panelWood(), roughness: 0.55 });
  const velvet = new THREE.MeshPhysicalMaterial({ color: 0x8e1f2e, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(0xff8a80), sheenRoughness: 0.4 });
  const linen = std({ color: 0xe8e0cf, roughness: 0.9 });
  const pearl = new THREE.MeshPhysicalMaterial({ color: 0xf6ece4, roughness: 0.18, metalness: 0.15, iridescence: 1, iridescenceIOR: 1.6, emissive: 0x302428 });

  function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = group) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const box = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D, round = 0) =>
    mesh(round ? new RoundedBoxGeometry(w, h, d, 3, round) : new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent);
  const cyl = (r0: number, r1: number, h: number, mat: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D, seg = 24) =>
    mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat, x, y, z, parent);
  const collide = (x: number, z: number, w: number, d: number) => colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });

  const glowTex = glowTexture();
  function halo(color: number, size: number, x: number, y: number, z: number, on: number, off: number, parent: THREE.Object3D = group) {
    const m = new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const s = new THREE.Sprite(m);
    s.scale.setScalar(size);
    s.position.set(x, y, z);
    s.raycast = () => {};
    parent.add(s);
    glows.push({ mat: m, on, off });
    return s;
  }
  function lampGlass(color: number, emissive: number, on: number, off: number) {
    const m = std({ color, emissive, emissiveIntensity: on, roughness: 0.3, transparent: true, opacity: 0.93, side: THREE.DoubleSide });
    glows.push({ mat: m, on, off });
    return m;
  }

  // ---------- shell ----------
  const floor = mesh(new THREE.PlaneGeometry(HALF_W * 2, HALF_D * 2), std({ map: tex.woodFloor(), roughness: 0.42, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  const ceil = mesh(new THREE.PlaneGeometry(HALF_W * 2, HALF_D * 2), std({ color: 0x071c22, roughness: 0.8 }), 0, HEIGHT, 0);
  ceil.rotation.x = Math.PI / 2;

  const paper = std({ map: tex.wallpaper(), roughness: 0.75 });
  for (const [w, x, z, ry] of [
    [HALF_D * 2, -HALF_W, 0, Math.PI / 2],
    [HALF_D * 2, HALF_W, 0, -Math.PI / 2],
    [HALF_W * 2, 0, HALF_D, Math.PI],
  ]) {
    const wall = mesh(new THREE.PlaneGeometry(w, HEIGHT), paper, x, HEIGHT / 2, z);
    wall.rotation.y = ry;
    wall.castShadow = false;
  }
  // window wall with a round opening
  {
    const s = new THREE.Shape();
    s.moveTo(-HALF_W, 0);
    s.lineTo(HALF_W, 0);
    s.lineTo(HALF_W, HEIGHT);
    s.lineTo(-HALF_W, HEIGHT);
    s.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, WINDOW.y, WINDOW.r, 0, Math.PI * 2, true);
    s.holes.push(hole);
    const g = new THREE.ShapeGeometry(s, 64);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + HALF_W) / (HALF_W * 2), uv.getY(i) / HEIGHT);
    const wall = mesh(g, paper, 0, 0, -HALF_D);
    wall.castShadow = false;
    const reveal = mesh(new THREE.CylinderGeometry(WINDOW.r, WINDOW.r, 0.6, 72, 1, true), std({ color: 0x8a6536, metalness: 0.9, roughness: 0.5, side: THREE.BackSide }), 0, WINDOW.y, -HALF_D - 0.3);
    reveal.rotation.x = Math.PI / 2;
    reveal.castShadow = false;
    mesh(new THREE.TorusGeometry(WINDOW.r + 0.06, 0.11, 18, 96), brass, 0, WINDOW.y, -HALF_D + 0.02);
    mesh(new THREE.TorusGeometry(WINDOW.r + 0.27, 0.035, 10, 96), darkBrass, 0, WINDOW.y, -HALF_D + 0.02);
    mesh(new THREE.TorusGeometry(WINDOW.r - 0.04, 0.07, 14, 96), darkBrass, 0, WINDOW.y, -HALF_D - 0.57);
    const rivet = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 10, 8), brass, 48);
    const d = new THREE.Object3D();
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      d.position.set(Math.cos(a) * (WINDOW.r + 0.19), WINDOW.y + Math.sin(a) * (WINDOW.r + 0.19), -HALF_D + 0.03);
      d.updateMatrix();
      rivet.setMatrixAt(i, d.matrix);
    }
    group.add(rivet);
  }
  // wainscot, rails and ribs
  {
    const panel = std({ map: tex.panelWood(), roughness: 0.45 });
    const side = (len: number, x: number, z: number, ry: number, gap?: [number, number]) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = ry;
      group.add(g);
      const n = Math.round(len / 0.85);
      for (let i = 0; i < n; i++) {
        const px = -len / 2 + (len / n) * (i + 0.5);
        if (gap && px > gap[0] && px < gap[1]) continue;
        box(len / n, 0.95, 0.05, panel, px, 0.48, 0.03, g);
        box(len / n - 0.22, 0.6, 0.035, wood, px, 0.5, 0.065, g, 0.015);
        box(len / n, 0.05, 0.09, brass, px, 0.975, 0.045, g);
        box(len / n, 0.09, 0.09, darkBrass, px, 0.045, 0.045, g);
      }
      box(len, 0.16, 0.14, darkBrass, 0, HEIGHT - 0.08, 0.07, g);
    };
    side(HALF_D * 2, -HALF_W, 0, Math.PI / 2);
    side(HALF_D * 2, HALF_W, 0, -Math.PI / 2);
    side(HALF_W * 2, 0, HALF_D, Math.PI, [-3.3, -1.7]);
    side(HALF_W * 2, 0, -HALF_D, 0, [-1.5, 1.5]);
    for (const x of [-3.4, 3.4]) {
      box(0.18, 0.2, HALF_D * 2, darkBrass, x, HEIGHT - 0.1, 0);
      box(0.16, HEIGHT, 0.08, darkBrass, x, HEIGHT / 2, -HALF_D + 0.04);
    }
    for (const z of [-2, 2]) box(HALF_W * 2, 0.14, 0.18, wood, 0, HEIGHT - 0.07, z);
  }

  const rugMesh = mesh(new THREE.CircleGeometry(2.1, 72), std({ map: tex.rug(), roughness: 1 }), -0.2, 0.012, -0.3);
  rugMesh.rotation.x = -Math.PI / 2;
  rugMesh.castShadow = false;

  // ---------- bed with scallop shell headboard ----------
  {
    const bed = new THREE.Group();
    bed.position.set(3.55, 0, 0.7);
    group.add(bed);
    box(2.75, 0.36, 2.05, wood, 0, 0.28, 0, bed, 0.05);
    box(2.66, 0.26, 1.95, linen, -0.02, 0.58, 0, bed, 0.1);
    box(1.85, 0.14, 2.03, std({ map: tex.quilt(), roughness: 0.8 }), -0.45, 0.73, 0, bed, 0.06);
    box(0.22, 0.16, 2.04, linen, 0.52, 0.745, 0, bed, 0.07);
    for (const z of [-0.45, 0.45]) {
      const p = box(0.55, 0.2, 0.78, linen, 0.95, 0.8, z, bed, 0.09);
      p.rotation.z = 0.25;
    }
    for (const x of [-1.3, 1.3]) for (const z of [-0.95, 0.95]) mesh(new THREE.SphereGeometry(0.09, 16, 12), brass, x, 0.1, z, bed);
    // the shell: one fluted fan with a scalloped lip
    {
      const RIBS = 11;
      const SPREAD = 1.5;
      const geo = new THREE.PlaneGeometry(1, 1, RIBS * 14, 30);
      const p = geo.attributes.position;
      const col: number[] = [];
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) + 0.5;
        const v = p.getY(i) + 0.5;
        const a = -SPREAD + u * SPREAD * 2;
        const flute = Math.abs(Math.sin(u * Math.PI * RIBS));
        const rad = v * 1.62 * (0.93 + 0.07 * Math.sqrt(flute));
        p.setXYZ(i, -flute * 0.13 * v - Math.sin(v * Math.PI * 0.85) * 0.12 + v * v * 0.02, Math.cos(a) * rad, Math.sin(a) * rad);
        const c = new THREE.Color(0xc97f78).lerp(new THREE.Color(0xfdf0e2), flute * 0.75 + v * 0.2);
        if (Math.sin(v * 38) > 0.86) c.multiplyScalar(0.86);
        col.push(c.r, c.g, c.b);
      }
      geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      geo.computeVertexNormals();
      const nacre = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.2, iridescence: 0.7, iridescenceIOR: 1.5, side: THREE.DoubleSide });
      mesh(geo, nacre, 1.41, 0.55, 0, bed);
      for (let i = 0; i <= RIBS; i++) {
        const a = -SPREAD + (i / RIBS) * SPREAD * 2;
        mesh(new THREE.SphereGeometry(0.05, 14, 10), brass, 1.41, 0.55 + Math.cos(a) * 1.52, Math.sin(a) * 1.52, bed);
      }
    }
    mesh(new THREE.SphereGeometry(0.28, 24, 16), brass, 1.34, 0.62, 0, bed);
    collide(3.55, 0.7, 2.9, 2.15);
    // welcome card
    const card = box(
      0.42,
      0.012,
      0.28,
      std({ map: tex.label([{ text: "Welcome to Room 9", size: 44, italic: true }, { text: "read me", size: 26 }], { bg: "#efe6d0" }), roughness: 0.9 }),
      -0.75,
      0.815,
      -0.35,
      bed,
    );
    card.rotation.y = -Math.PI / 2 + 0.2;
    interactables.push({ object: card, action: "card", hint: "Read the welcome card" });
  }

  // bedside table + shell lamp
  {
    cyl(0.32, 0.32, 0.05, wood, 4.55, 0.68, -0.75);
    cyl(0.04, 0.06, 0.66, brass, 4.55, 0.34, -0.75);
    cyl(0.2, 0.22, 0.04, brass, 4.55, 0.02, -0.75);
    cyl(0.03, 0.08, 0.3, brass, 4.55, 0.85, -0.75);
    mesh(new THREE.SphereGeometry(0.2, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), lampGlass(0xffd9c0, 0xff9a6a, 0.8, 0.02), 4.55, 1.04, -0.75).castShadow = false;
    halo(0xffa070, 0.9, 4.55, 1.06, -0.75, 0.2, 0);
    collide(4.55, -0.75, 0.65, 0.65);
  }

  // ---------- armchair facing the window ----------
  {
    const chair = new THREE.Group();
    chair.position.set(1.75, 0, -2.25);
    chair.rotation.y = 0.35;
    group.add(chair);
    box(0.95, 0.28, 0.9, velvet, 0, 0.36, 0, chair, 0.12);
    const back = box(0.95, 0.85, 0.22, velvet, 0, 0.85, 0.42, chair, 0.1);
    back.rotation.x = 0.14;
    for (const s of [-1, 1]) {
      box(0.2, 0.4, 0.9, velvet, s * 0.53, 0.55, 0, chair, 0.09);
      const arm = cyl(0.11, 0.11, 0.9, velvet, s * 0.54, 0.77, 0, chair);
      arm.rotation.x = Math.PI / 2;
      for (const z of [-0.35, 0.35]) cyl(0.035, 0.02, 0.24, brass, s * 0.42, 0.11, z, chair);
    }
    const cushion = box(0.45, 0.42, 0.14, std({ color: 0xd8a54e, roughness: 0.8 }), 0.05, 0.75, 0.22, chair, 0.07);
    cushion.rotation.set(0.25, 0, 0.12);
    floaters.push(cushion);
    collide(1.75, -2.25, 1.25, 1.1);
  }

  // ---------- red button ----------
  const button = new THREE.Group();
  let buttonCap: THREE.Mesh;
  {
    button.position.set(-2.45, 0, -2.85);
    group.add(button);
    cyl(0.34, 0.4, 0.1, darkBrass, 0, 0.05, 0, button);
    cyl(0.09, 0.14, 0.86, brass, 0, 0.53, 0, button);
    cyl(0.3, 0.2, 0.14, brass, 0, 1.02, 0, button, 40);
    mesh(new THREE.TorusGeometry(0.19, 0.035, 12, 40), darkBrass, 0, 1.1, 0, button).rotation.x = Math.PI / 2;
    const red = std({ color: 0xd01220, roughness: 0.18, metalness: 0.2, emissive: 0xff1020, emissiveIntensity: 0.5 });
    glows.push({ mat: red, on: 0.45, off: 1.3 });
    buttonCap = cyl(0.15, 0.165, 0.09, red, 0, 1.13, 0, button, 40);
    const dome = mesh(new THREE.SphereGeometry(0.15, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), red, 0, 0.045, 0, buttonCap);
    dome.scale.y = 0.45;
    halo(0xff2030, 0.8, 0, 1.2, 0, 0.18, 0.55, button);
    const plate = mesh(
      new THREE.PlaneGeometry(0.52, 0.26),
      std({ map: tex.label([{ text: "NIGHT PORTER", size: 56 }, { text: "ring once, then wait", size: 36, italic: true }]), roughness: 0.4, metalness: 0.5 }),
      0,
      0.74,
      0.2,
      button,
    );
    plate.rotation.x = -0.15;
    const hit = mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.7, 12), new THREE.MeshBasicMaterial({ visible: false }), 0, 0.97, 0, button);
    hit.castShadow = false;
    interactables.push({ object: button, action: "button", hint: "Ring for the Night Porter" });
    collide(-2.45, -2.85, 0.7, 0.7);
  }

  // ---------- light switch ----------
  let lever: THREE.Object3D;
  {
    const sw = new THREE.Group();
    sw.position.set(2.75, 1.45, -HALF_D + 0.04);
    group.add(sw);
    box(0.42, 0.62, 0.05, brass, 0, 0, 0, sw, 0.02);
    for (const [x, y] of [[-0.16, 0.26], [0.16, 0.26], [-0.16, -0.26], [0.16, -0.26]]) mesh(new THREE.SphereGeometry(0.022, 10, 8), darkBrass, x, y, 0.03, sw);
    cyl(0.09, 0.09, 0.05, darkBrass, 0, 0, 0.04, sw).rotation.x = Math.PI / 2;
    lever = new THREE.Group();
    lever.position.z = 0.06;
    sw.add(lever);
    cyl(0.025, 0.035, 0.2, brass, 0, 0, 0.09, lever).rotation.x = Math.PI / 2;
    mesh(new THREE.SphereGeometry(0.055, 18, 14), pearl, 0, 0, 0.2, lever);
    const dot = std({ color: 0x113322, emissive: 0x66ffcc, emissiveIntensity: 0.1 });
    glows.push({ mat: dot, on: 0.1, off: 3 });
    mesh(new THREE.SphereGeometry(0.02, 10, 8), dot, 0, 0.19, 0.04, sw);
    halo(0x55ffcc, 0.5, 0, 0.19, 0.08, 0, 0.55, sw);
    mesh(new THREE.PlaneGeometry(0.34, 0.11), std({ map: tex.label([{ text: "LAMPS", size: 90 }], { w: 384, h: 128 }), metalness: 0.5, roughness: 0.4 }), 0, -0.2, 0.031, sw);
    mesh(new THREE.BoxGeometry(0.7, 0.9, 0.4), new THREE.MeshBasicMaterial({ visible: false }), 0, 0, 0.15, sw);
    interactables.push({ object: sw, action: "switch", hint: "Work the light switch" });
  }

  // ---------- writing desk with the tide ledger ----------
  {
    const desk = new THREE.Group();
    desk.position.set(-4.35, 0, 0.3);
    desk.rotation.y = Math.PI / 2;
    group.add(desk);
    box(1.9, 0.08, 0.95, wood, 0, 0.86, 0, desk, 0.02);
    box(1.8, 0.16, 0.85, wood, 0, 0.74, 0, desk);
    for (const x of [-0.84, 0.84]) for (const z of [-0.36, 0.36]) cyl(0.04, 0.025, 0.72, brass, x, 0.36, z, desk);
    for (const x of [-0.5, 0.5]) mesh(new THREE.SphereGeometry(0.035, 12, 10), brass, x, 0.74, 0.44, desk);

    const book = new THREE.Group();
    book.position.set(0, 0.92, 0.08);
    desk.add(book);
    const page = (flip: number) =>
      std({
        map: canvasTexture(256, 320, (g) => {
          g.fillStyle = "#c9bc9a";
          g.fillRect(0, 0, 256, 320);
          g.fillStyle = "#3a2c1c";
          g.font = "italic 24px Georgia";
          g.textAlign = "center";
          g.fillText(flip < 0 ? "The Tide Ledger" : "Stays", 128, 36);
          const q = rng(flip < 0 ? 5 : 9);
          g.strokeStyle = "rgba(50,40,30,0.65)";
          g.lineWidth = 2;
          for (let y = 66; y < 300; y += 22) {
            g.beginPath();
            for (let x = 26; x < 100 + q() * 130; x += 5) g.lineTo(x, y + Math.sin(x * 0.7 + y) * 3 * q());
            g.stroke();
          }
        }),
        roughness: 0.95,
        emissive: 0x6a5020,
        emissiveIntensity: 0.1,
      });
    box(0.82, 0.04, 0.56, std({ color: 0x4a0f1c, roughness: 0.6 }), 0, 0, 0, book, 0.015);
    for (const s of [-1, 1]) {
      const p = mesh(new THREE.PlaneGeometry(0.38, 0.5), page(s), s * 0.195, 0.038, 0, book);
      p.rotation.set(-Math.PI / 2, 0, 0);
      glows.push({ mat: p.material as THREE.MeshStandardMaterial, on: 0.05, off: 0.45 });
    }
    mesh(new THREE.BoxGeometry(1, 0.35, 0.75), new THREE.MeshBasicMaterial({ visible: false }), 0, 0.1, 0, book);
    interactables.push({ object: book, action: "ledger", hint: "Open the Tide Ledger — book your stay" });

    // banker's lamp
    cyl(0.12, 0.14, 0.04, brass, -0.68, 0.92, -0.15, desk);
    cyl(0.018, 0.018, 0.34, brass, -0.68, 1.1, -0.15, desk);
    const shade = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 24, 1, true, -Math.PI / 2, Math.PI), lampGlass(0x1d8a5a, 0x2cc47e, 0.35, 0.02), -0.68, 1.29, -0.1, desk);
    shade.rotation.z = Math.PI / 2;
    halo(0x9affc0, 0.6, -0.68, 1.22, -0.08, 0.1, 0, desk);
    // ink and quill
    cyl(0.05, 0.065, 0.09, std({ color: 0x0a1230, roughness: 0.1, metalness: 0.4 }), 0.66, 0.945, -0.1, desk);
    const quill = mesh(new THREE.ConeGeometry(0.045, 0.45, 8), linen, 0.7, 1.15, -0.1, desk);
    quill.scale.z = 0.2;
    quill.rotation.z = -0.4;
    floaters.push(quill);
    // sign above the desk
    mesh(new THREE.PlaneGeometry(1.1, 0.34), std({ map: tex.label([{ text: "RECEPTION", size: 62 }, { text: "open the ledger to book", size: 32, italic: true }], { h: 160 }), metalness: 0.5, roughness: 0.4 }), 0, 1.88, -0.62, desk);
    // stool
    cyl(0.28, 0.28, 0.12, velvet, 0, 0.52, 0.9, desk);
    cyl(0.04, 0.16, 0.46, brass, 0, 0.23, 0.9, desk);
    collide(-4.35, 0.3, 0.95, 1.9);
    collide(-3.45, 0.3, 0.55, 0.55);
  }

  // ---------- fourteen-nights pearl board ----------
  const boardPearls: THREE.MeshStandardMaterial[] = [];
  const boardCanvas = document.createElement("canvas");
  boardCanvas.width = 768;
  boardCanvas.height = 384;
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  {
    const board = new THREE.Group();
    board.position.set(-HALF_W + 0.05, 2.25, -2.3);
    board.rotation.y = Math.PI / 2;
    group.add(board);
    box(1.9, 1.1, 0.07, darkBrass, 0, 0, 0, board, 0.03);
    const face = std({ map: boardTex, roughness: 0.8, emissive: 0xffffff, emissiveMap: boardTex, emissiveIntensity: 0.25 });
    mesh(new THREE.PlaneGeometry(1.76, 0.88), face, 0, 0.02, 0.04, board);
    for (let i = 0; i < 14; i++) {
      const m = std({ color: 0x222222, roughness: 0.25, emissive: 0xffd9a0, emissiveIntensity: 0 });
      boardPearls.push(m);
      mesh(new THREE.SphereGeometry(0.045, 16, 12), m, -0.66 + (i % 7) * 0.22, 0.09 - Math.floor(i / 7) * 0.27, 0.07, board);
    }
    interactables.push({ object: board, action: "board", hint: "Which nights are free? Open the ledger" });
  }
  function setBoard(nights: { date: string; available: boolean }[]) {
    const g = boardCanvas.getContext("2d")!;
    g.fillStyle = "#08222a";
    g.fillRect(0, 0, 768, 384);
    g.textAlign = "center";
    g.fillStyle = "#e8c27a";
    g.font = "44px Georgia";
    g.fillText("THE NEXT FOURTEEN NIGHTS", 384, 58);
    g.font = "26px Georgia";
    nights.slice(0, 14).forEach((n, i) => {
      const x = 384 + (-0.66 + (i % 7) * 0.22) * (768 / 1.76);
      const y = 150 + Math.floor(i / 7) * 118;
      g.fillStyle = n.available ? "#f3e2bd" : "#7c8d90";
      g.fillText(`${Number(n.date.slice(8))}.${Number(n.date.slice(5, 7))}.`, x, y + 42);
      const m = boardPearls[i];
      m.color.set(n.available ? 0xfff0d0 : 0x3a1418);
      m.emissive.set(n.available ? 0xffd9a0 : 0x501018);
      m.emissiveIntensity = n.available ? 1.1 : 0.35;
    });
    g.fillStyle = "#8fb8b5";
    g.font = "italic 24px Georgia";
    g.fillText("lit pearl: free    ·    dark pearl: taken", 384, 362);
    boardTex.needsUpdate = true;
  }
  setBoard([]);

  // ---------- gramophone ----------
  const record = new THREE.Group();
  {
    const g = new THREE.Group();
    g.position.set(-4.15, 0, 2.75);
    g.rotation.y = Math.PI * 0.72;
    group.add(g);
    box(0.85, 0.7, 0.7, wood, 0, 0.35, 0, g, 0.03);
    box(0.62, 0.16, 0.55, wood, 0, 0.78, 0, g, 0.02);
    record.position.set(-0.03, 0.87, 0);
    g.add(record);
    cyl(0.25, 0.25, 0.015, std({ color: 0x0b0b0d, roughness: 0.25, metalness: 0.4 }), 0, 0, 0, record, 48);
    cyl(0.08, 0.08, 0.018, velvet, 0, 0, 0, record);
    box(0.06, 0.02, 0.02, linen, 0.04, 0.012, 0, record);
    const pts = Array.from({ length: 24 }, (_, i) => new THREE.Vector2(0.03 + Math.pow(i / 23, 3) * 0.36, (i / 23) * 0.62));
    const horn = mesh(new THREE.LatheGeometry(pts, 40), std({ color: 0xd6a24f, metalness: 1, roughness: 0.28, side: THREE.DoubleSide }), 0.24, 1.05, -0.12, g);
    horn.rotation.set(0.85, 0, -0.45);
    cyl(0.02, 0.03, 0.22, brass, 0.24, 0.96, -0.12, g);
    mesh(new THREE.BoxGeometry(0.9, 0.9, 0.8), new THREE.MeshBasicMaterial({ visible: false }), 0, 1.05, 0, g);
    interactables.push({ object: g, action: "gramophone", hint: "Wind the gramophone" });
    collide(-4.15, 2.75, 1, 1);
  }

  // ---------- bookshelf with the surface jar ----------
  const sapling = new THREE.Group();
  {
    const shelf = new THREE.Group();
    shelf.position.set(1.1, 0, HALF_D - 0.28);
    shelf.rotation.y = Math.PI;
    group.add(shelf);
    for (const x of [-1.1, 1.1]) box(0.08, 2.7, 0.45, wood, x, 1.35, 0, shelf);
    for (const y of [0.1, 0.75, 1.4, 2.05, 2.7]) box(2.28, 0.06, 0.45, wood, 0, y, 0, shelf);
    const colors = [0x6b1726, 0x14485a, 0x8a6a2c, 0x2f4a2a, 0x3b2350, 0xb0643c];
    for (const y of [0.13, 0.78, 2.08]) {
      let x = -1.02;
      while (x < 0.95) {
        const w = 0.05 + r() * 0.07;
        const h = 0.34 + r() * 0.2;
        const b = box(w, h, 0.28, std({ color: colors[Math.floor(r() * colors.length)], roughness: 0.7 }), x + w / 2, y + h / 2, 0, shelf, 0.008);
        box(w * 1.03, 0.02, 0.284, brass, 0, h * 0.3, 0, b);
        if (r() < 0.05) floaters.push(b);
        x += w + (r() < 0.12 ? 0.16 : 0.008);
      }
    }
    // diving helmet
    const helm = new THREE.Group();
    helm.position.set(-0.62, 1.68, 0);
    shelf.add(helm);
    mesh(new THREE.SphereGeometry(0.23, 32, 24), brass, 0, 0, 0, helm);
    cyl(0.2, 0.27, 0.12, darkBrass, 0, -0.21, 0, helm);
    mesh(new THREE.TorusGeometry(0.1, 0.022, 10, 28), darkBrass, 0, 0.02, 0.22, helm);
    mesh(new THREE.CircleGeometry(0.095, 28), std({ color: 0x0a2a30, metalness: 1, roughness: 0.05 }), 0, 0.02, 0.222, helm);
    // jar holding a memory of the surface
    const jar = new THREE.Group();
    jar.position.set(0.45, 1.43, 0);
    shelf.add(jar);
    cyl(0.24, 0.26, 0.06, brass, 0, 0.03, 0, jar);
    mesh(new THREE.SphereGeometry(0.17, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), std({ color: 0x27501f, roughness: 1 }), 0, 0.06, 0, jar).scale.y = 0.35;
    sapling.position.set(0, 0.1, 0);
    jar.add(sapling);
    cyl(0.012, 0.022, 0.22, wood, 0, 0.11, 0, sapling, 8);
    const leaf = std({ color: 0x8fe36a, emissive: 0x3a9a30, emissiveIntensity: 0.8, roughness: 0.8 });
    for (let i = 0; i < 46; i++) {
      const a = r() * 7;
      const rad = r() * 0.11;
      mesh(new THREE.IcosahedronGeometry(0.02 + r() * 0.018, 0), leaf, Math.cos(a) * rad, 0.22 + r() * 0.13, Math.sin(a) * rad, sapling);
    }
    mesh(new THREE.SphereGeometry(0.025, 14, 10), std({ color: 0xfff0b0, emissive: 0xffd060, emissiveIntensity: 4 }), 0.11, 0.4, 0, jar);
    halo(0xffd080, 0.55, 0.11, 0.4, 0, 0.45, 0.8, jar);
    mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.44, 32, 1, true),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, roughness: 0.02, metalness: 0.6, depthWrite: false }),
      0,
      0.28,
      0,
      jar,
    ).castShadow = false;
    mesh(new THREE.SphereGeometry(0.22, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.12, roughness: 0.02, metalness: 0.6, depthWrite: false }), 0, 0.5, 0, jar).castShadow = false;
    interactables.push({ object: jar, action: "jar", hint: "A jar from the surface" });
    collide(1.1, HALF_D - 0.28, 2.4, 0.55);
  }

  // ---------- door ----------
  {
    const door = new THREE.Group();
    door.position.set(2.5 * 1, 0, HALF_D - 0.04);
    door.position.x = 2.5 + 0.0;
    door.position.x = 3.6;
    door.rotation.y = Math.PI;
    group.add(door);
    box(1.25, 2.75, 0.09, wood, 0, 1.375, 0, door, 0.02);
    box(1.45, 0.12, 0.14, brass, 0, 2.82, 0, door);
    for (const x of [-0.68, 0.68]) box(0.11, 2.82, 0.14, brass, x, 1.41, 0, door);
    mesh(new THREE.TorusGeometry(0.22, 0.045, 12, 36), brass, 0, 2.05, 0.06, door);
    mesh(new THREE.CircleGeometry(0.2, 36), std({ color: 0x0b3440, metalness: 0.9, roughness: 0.08, emissive: 0x04181e }), 0, 2.05, 0.055, door);
    mesh(new THREE.PlaneGeometry(0.3, 0.3), std({ map: tex.label([{ text: "9", size: 180 }], { w: 256, h: 256 }), metalness: 0.6, roughness: 0.35 }), 0, 1.55, 0.05, door);
    mesh(new THREE.SphereGeometry(0.055, 16, 12), brass, 0.46, 1.15, 0.09, door);
    interactables.push({ object: door, action: "door", hint: "The door to the corridor" });
  }

  // ---------- ship's clock ----------
  const clockHands: THREE.Object3D[] = [];
  {
    const clock = new THREE.Group();
    clock.position.set(HALF_W - 0.06, 2.75, 0.7);
    clock.rotation.y = -Math.PI / 2;
    group.add(clock);
    const face = canvasTexture(256, 256, (g) => {
      g.fillStyle = "#efe4c8";
      g.fillRect(0, 0, 256, 256);
      g.fillStyle = "#1c1206";
      g.font = "24px Georgia";
      g.textAlign = "center";
      g.textBaseline = "middle";
      ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
        const a = (i / 12) * Math.PI * 2;
        g.fillText(n, 128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100);
      });
      g.font = "italic 16px Georgia";
      g.fillText("3 800 m", 128, 170);
    });
    mesh(new THREE.CircleGeometry(0.34, 48), std({ map: face, roughness: 0.6 }), 0, 0, 0.02, clock);
    mesh(new THREE.TorusGeometry(0.36, 0.05, 14, 56), brass, 0, 0, 0.03, clock);
    const ink = std({ color: 0x14100a, roughness: 0.5, metalness: 0.5 });
    for (const [len, w] of [[0.18, 0.03], [0.27, 0.018], [0.29, 0.007]]) {
      const h = new THREE.Group();
      h.position.z = 0.035 + clockHands.length * 0.006;
      clock.add(h);
      box(w, len, 0.005, ink, 0, len / 2 - 0.02, 0, h);
      clockHands.push(h);
    }
    interactables.push({ object: clock, action: "clock", hint: "The ship's clock" });
  }

  // ---------- the jellyfish chandelier ----------
  const chandelier = new THREE.Group();
  const tendrils: THREE.Object3D[] = [];
  {
    chandelier.position.set(-0.2, 3.85, 0.3);
    group.add(chandelier);
    cyl(0.015, 0.015, 0.45, brass, 0, 0.36, 0, chandelier, 8);
    const bell = mesh(new THREE.SphereGeometry(0.52, 40, 16, 0, Math.PI * 2, 0, Math.PI * 0.52), lampGlass(0xd9a878, 0xff9c48, 0.45, 0.03), 0, -0.1, 0, chandelier);
    bell.scale.y = 0.72;
    bell.castShadow = false;
    mesh(new THREE.TorusGeometry(0.52, 0.025, 10, 56), brass, 0, -0.125, 0, chandelier).rotation.x = Math.PI / 2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const t = new THREE.Group();
      t.position.set(Math.cos(a) * 0.48, -0.13, Math.sin(a) * 0.48);
      chandelier.add(t);
      const n = 6 + (i % 3) * 3;
      for (let k = 0; k < n; k++) mesh(new THREE.SphereGeometry(k === n - 1 ? 0.035 : 0.017, 8, 6), k === n - 1 ? pearl : brass, 0, -0.06 * (k + 1), 0, t).castShadow = false;
      tendrils.push(t);
    }
    halo(0xffb870, 1.5, 0, -0.1, 0, 0.14, 0, chandelier);
  }

  // ---------- pearls the porter leaves behind ----------
  const gift = new THREE.Group();
  gift.position.set(0.55, 0.3, -HALF_D - 0.12);
  group.add(gift);
  // window seat below the porthole
  box(3, 0.22, 0.55, wood, 0, 0.11, -HALF_D + 0.28, undefined, 0.04);
  box(2.9, 0.08, 0.5, velvet, 0, 0.25, -HALF_D + 0.28, undefined, 0.035);
  collide(0, -HALF_D + 0.28, 3.1, 0.6);
  gift.position.set(0.55, 0.34, -HALF_D + 0.3);
  function addPearl() {
    const n = gift.children.length;
    if (n >= 12) return;
    const p = mesh(new THREE.SphereGeometry(0.055, 20, 16), pearl, (n % 6) * -0.14, 0, Math.floor(n / 6) * 0.12, gift);
    halo(0xbfffee, 0.3, 0, 0, 0, 0.3, 0.7, p);
  }
  interactables.push({ object: gift, action: "pearls", hint: "A pearl from the Night Porter" });

  function setClock(d: Date) {
    const s = d.getSeconds();
    const m = d.getMinutes() + s / 60;
    const h = (d.getHours() % 12) + m / 60;
    clockHands[0].rotation.z = -(h / 12) * Math.PI * 2;
    clockHands[1].rotation.z = -(m / 60) * Math.PI * 2;
    clockHands[2].rotation.z = -(s / 60) * Math.PI * 2;
  }

  return { group, interactables, colliders, floaters, glows, buttonCap: buttonCap!, lever: lever!, record, sapling, chandelier, tendrils, setBoard, setClock, addPearl };
}
