/** The writing desk with the guest register, and the clockmaker's letter. */
import * as THREE from "three";
import type { Night } from "@/lib/types";
import type { BuildContext } from "../context";
import { Batch, box, compound, cushion, cyl, extrude, lathe, rbox, sphere, torus, tube } from "../geom";
import type { Lamps } from "../lamps";
import { canvas, plaque, toTexture } from "../textures";

const DESK = { x: 4.45, z: 0.55, top: 0.79 };

export interface Register {
  /** Redraws the open pages with the next nights from the booking system. */
  show(nights: Night[], pricePerNight: number): void;
}

export interface StudyHandlers {
  openLedger(): void;
  openLetter(): void;
  ringBell(): void;
}

export function buildStudy(ctx: BuildContext, lamps: Lamps, handlers: StudyHandlers): Register {
  const { scene, mats } = ctx;
  const b = new Batch();
  const { x, z, top } = DESK;

  // Desk.
  b.add(mats.walnut, rbox(0.82, 0.05, 1.66, 0.012), { p: [x, top - 0.025, z], uv: 0.9 });
  b.add(mats.leather, box(0.58, 0.006, 1.1), { p: [x - 0.06, top + 0.001, z], uv: 0.7 });
  b.add(mats.brassAged, box(0.6, 0.004, 1.12), { p: [x - 0.06, top - 0.0005, z] });
  for (const s of [-1, 1]) {
    const pz = z + s * 0.6;
    b.add(mats.walnut, box(0.72, 0.58, 0.4), { p: [x + 0.01, 0.45, pz], uv: 0.9 });
    for (const y of [0.29, 0.47, 0.65]) {
      b.add(mats.panel, rbox(0.012, 0.15, 0.34, 0.005), { p: [x - 0.355, y, pz], uv: 0.6 });
      b.add(mats.brass, cyl(0.008, 0.008, 0.09, 8), { p: [x - 0.375, y, pz], r: [Math.PI / 2, 0, 0] });
    }
    for (const dx of [-0.32, 0.34]) {
      for (const dz of [-0.17, 0.17]) b.add(mats.walnutDark, cyl(0.026, 0.018, 0.17, 10), { p: [x + dx, 0.085, pz + dz] });
    }
  }
  b.add(mats.walnutDark, box(0.03, 0.34, 0.82), { p: [x + 0.33, 0.57, z], uv: 0.9 });
  ctx.obstacles.push({ x0: x - 0.43, x1: 5, z0: z - 0.86, z1: z + 0.86 });

  // Chair, pushed back a little.
  const chair = compound(b, [3.68, 0, z + 0.04], Math.PI / 2 + 0.16);
  chair(mats.walnut, rbox(0.52, 0.06, 0.5, 0.015), { p: [0, 0.45, 0], uv: 0.6 });
  chair(mats.velvetRed, cushion(0.46, 0.09, 0.44, 0.25), { p: [0, 0.515, 0.01] });
  for (const s of [-1, 1]) {
    chair(mats.walnut, cyl(0.026, 0.018, 0.46, 10), { p: [s * 0.22, 0.22, 0.2], r: [0.05, 0, s * 0.03] });
    chair(mats.walnut, box(0.045, 1.03, 0.045), { p: [s * 0.23, 0.52, -0.23], r: [-0.08, 0, 0], uv: 0.6 });
  }
  chair(mats.walnut, rbox(0.5, 0.11, 0.04, 0.015), { p: [0, 0.99, -0.27], r: [-0.08, 0, 0], uv: 0.6 });
  chair(mats.walnut, rbox(0.44, 0.05, 0.03, 0.01), { p: [0, 0.72, -0.25], r: [-0.08, 0, 0], uv: 0.6 });
  for (const s of [-0.11, 0, 0.11]) chair(mats.walnut, box(0.035, 0.26, 0.018), { p: [s, 0.85, -0.262], r: [-0.08, 0, 0] });
  ctx.obstacles.push({ x0: 3.42, x1: 3.95, z0: z - 0.24, z1: z + 0.32 });

  // Banker's lamp.
  const lx = x + 0.2;
  const lz = z + 0.6;
  b.add(mats.brass, lathe([[0, 0], [0.11, 0], [0.105, 0.018], [0.04, 0.035], [0, 0.035]], 28), { p: [lx, top, lz] });
  b.add(mats.brass, cyl(0.011, 0.011, 0.34, 10), { p: [lx + 0.02, top + 0.19, lz] });
  b.add(mats.brass, cyl(0.008, 0.008, 0.11, 8), { p: [lx - 0.03, top + 0.355, lz], r: [0, 0, Math.PI / 2] });
  const green = new THREE.MeshStandardMaterial({
    color: 0x0d6b45,
    emissive: 0x0e8a54,
    emissiveIntensity: 0.4,
    roughness: 0.14,
    metalness: 0.2,
    side: THREE.DoubleSide,
  });
  const shade = new THREE.CylinderGeometry(0.085, 0.085, 0.36, 28, 1, true, -Math.PI / 2, Math.PI);
  shade.rotateX(Math.PI / 2);
  shade.rotateZ(0.0);
  b.add(green, shade, { p: [lx - 0.08, top + 0.35, lz] });
  for (const s of [-1, 1]) b.add(mats.brass, sphere(0.014, 10, 8), { p: [lx - 0.08, top + 0.35, lz + s * 0.18] });
  const bulbGlow = new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffc46a, emissiveIntensity: 1.3 });
  b.add(bulbGlow, cyl(0.02, 0.02, 0.26, 12), { p: [lx - 0.08, top + 0.345, lz], r: [Math.PI / 2, 0, 0] });

  // Inkwell and quill.
  const ix = x + 0.12;
  const iz = z - 0.46;
  b.add(mats.crystal, lathe([[0, 0], [0.05, 0], [0.056, 0.045], [0.03, 0.07], [0.022, 0.072]], 24), { p: [ix, top, iz] });
  b.add(mats.soot, cyl(0.043, 0.043, 0.035, 20), { p: [ix, top + 0.022, iz] });
  b.add(mats.brass, torus(0.026, 0.008, 6, 24), { p: [ix, top + 0.075, iz], r: [Math.PI / 2, 0, 0] });
  const feather = new THREE.Shape();
  feather.moveTo(0, 0);
  feather.bezierCurveTo(0.012, 0.09, 0.075, 0.17, 0.036, 0.36);
  feather.bezierCurveTo(0.0, 0.29, -0.05, 0.18, 0, 0);
  b.add(mats.ceramic, extrude(feather, 0.002, 0, 12), { p: [ix, top + 0.085, iz], r: [0.2, -0.9, -0.55] });
  b.add(mats.brassAged, tube([[ix, top + 0.03, iz], [ix + 0.06, top + 0.11, iz + 0.01]], 0.004, 4, 6), {});

  // Reception bell.
  const bx = x - 0.24;
  const bz = z + 0.54;
  b.add(mats.walnutDark, cyl(0.082, 0.09, 0.022, 32), { p: [bx, top + 0.011, bz] });
  b.add(mats.silver, lathe([[0.074, 0], [0.07, 0.025], [0.052, 0.055], [0.022, 0.07], [0, 0.072]], 36), { p: [bx, top + 0.022, bz] });
  b.add(mats.brass, cyl(0.007, 0.007, 0.03, 8), { p: [bx, top + 0.105, bz] });
  b.add(mats.brass, sphere(0.018, 14, 10), { p: [bx, top + 0.124, bz], s: [1, 0.7, 1] });
  b.build(scene);

  const light = new THREE.PointLight(0xffc27a, 1.15, 4.5, 1.9);
  light.position.set(lx - 0.1, top + 0.29, lz);
  scene.add(light);
  lamps.register({
    light,
    emissive: [
      { material: green, intensity: 0.4 },
      { material: bulbGlow, intensity: 1.3 },
    ],
    sprites: [lamps.halo(scene, [lx - 0.08, top + 0.3, lz], 0.34, 0xffc27a, 0.16)],
  });

  // The open register.
  const register = buildRegister(ctx, [x - 0.13, top + 0.004, z - 0.02], handlers.openLedger);

  // The clockmaker's letter, sealed with red wax.
  const letter = new THREE.Group();
  letter.position.set(x - 0.2, top + 0.006, z - 0.55);
  letter.rotation.y = -Math.PI / 2 + 0.28;
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(0.25, 0.17).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: envelope(), roughness: 0.85, emissive: 0x171108 }),
  );
  const seal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.025, 0.009, 18),
    new THREE.MeshStandardMaterial({ color: 0x8e1118, roughness: 0.35, emissive: 0x200000 }),
  );
  seal.position.y = 0.006;
  letter.add(sheet, seal);
  scene.add(letter);
  const letterHit = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.34), new THREE.MeshBasicMaterial());
  letterHit.position.copy(letter.position).add(new THREE.Vector3(0, 0.08, 0));
  letterHit.visible = false;
  scene.add(letterHit);
  ctx.interactables.push({
    id: "letter",
    label: () => "Read the clockmaker's letter",
    hit: letterHit,
    act: handlers.openLetter,
    spark: letterHit.position.clone().add(new THREE.Vector3(0, 0.17, 0)),
  });

  const bellHit = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial());
  bellHit.position.set(bx, top + 0.1, bz);
  bellHit.visible = false;
  scene.add(bellHit);
  ctx.interactables.push({ id: "bell", label: () => "Ring the bell", hit: bellHit, act: handlers.ringBell });

  // Key board and a sign above the desk.
  const wall = new Batch();
  wall.add(mats.walnut, rbox(0.035, 0.34, 0.7, 0.012), { p: [4.975, 1.66, z], uv: 0.8 });
  for (let i = 0; i < 4; i++) {
    const kz = z - 0.24 + i * 0.16;
    wall.add(mats.brass, cyl(0.007, 0.007, 0.04, 8), { p: [4.94, 1.72, kz], r: [0, 0, Math.PI / 2] });
  }
  wall.add(mats.brass, torus(0.03, 0.006, 6, 20), { p: [4.93, 1.685, z + 0.08], r: [0, Math.PI / 2, 0] });
  wall.add(mats.brass, box(0.008, 0.11, 0.012), { p: [4.93, 1.6, z + 0.08] });
  wall.add(mats.brass, box(0.008, 0.014, 0.036), { p: [4.93, 1.555, z + 0.093] });
  wall.build(scene);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(0.72, 0.25),
    new THREE.MeshStandardMaterial({ map: plaque(["GUEST REGISTER", "one party per night"], 576, 200), metalness: 0.6, roughness: 0.35 }),
  );
  sign.position.set(4.985, 2.06, z);
  sign.rotation.y = -Math.PI / 2;
  scene.add(sign);

  return register;
}

function envelope() {
  const [c, g] = canvas(256, 176);
  g.fillStyle = "#efe0bd";
  g.fillRect(0, 0, 256, 176);
  g.strokeStyle = "rgba(120,90,40,0.45)";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(128, 92);
  g.lineTo(256, 0);
  g.stroke();
  g.fillStyle = "#3b2a14";
  g.font = "italic 24px 'Snell Roundhand', 'Apple Chancery', cursive";
  g.textAlign = "center";
  g.fillText("To tonight's guest", 128, 148);
  return toTexture(c, { repeat: false });
}

function buildRegister(ctx: BuildContext, at: [number, number, number], open: () => void): Register {
  const { scene, mats } = ctx;
  const group = new THREE.Group();
  group.position.set(...at);
  // The reader sits to the west and faces east: page tops point east.
  group.rotation.y = -Math.PI / 2;
  scene.add(group);

  const cover = new THREE.Mesh(box(0.82, 0.018, 0.56), mats.leather);
  cover.position.y = 0.009;
  cover.castShadow = true;
  group.add(cover);

  const pages: { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D; texture: THREE.CanvasTexture }[] = [];
  for (const side of [-1, 1]) {
    const geometry = new THREE.PlaneGeometry(0.39, 0.52, 24, 1).rotateX(-Math.PI / 2);
    const pos = geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      // the swell of an open book: up from the gutter, then flat
      const t = (pos.getX(i) * side) / 0.39 + 0.5;
      pos.setY(i, Math.sin(Math.min(1, t * 1.9) * Math.PI * 0.5) * 0.032 - t * 0.012);
    }
    geometry.computeVertexNormals();
    const [c, g] = canvas(512, 683);
    const texture = toTexture(c, { repeat: false });
    const page = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.92, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.035 }),
    );
    page.position.set(side * 0.197, 0.02, 0);
    page.receiveShadow = true;
    group.add(page);
    pages.push({ canvas: c, g, texture });
  }

  const paper = (g: CanvasRenderingContext2D, gutter: "left" | "right") => {
    g.fillStyle = "#eadbb6";
    g.fillRect(0, 0, 512, 683);
    const shade = g.createLinearGradient(gutter === "right" ? 512 : 0, 0, gutter === "right" ? 420 : 92, 0);
    shade.addColorStop(0, "rgba(80,55,20,0.4)");
    shade.addColorStop(1, "rgba(80,55,20,0)");
    g.fillStyle = shade;
    g.fillRect(0, 0, 512, 683);
  };

  const draw = (nights: Night[], price: number) => {
    const [left, right] = pages;
    const g = left.g;
    paper(g, "right");
    g.fillStyle = "#3a2710";
    g.textAlign = "center";
    g.font = "600 50px Didot, 'Bodoni 72', Georgia, serif";
    g.fillText("Guest Register", 256, 96);
    g.font = "italic 30px 'Snell Roundhand', 'Apple Chancery', cursive";
    g.fillText("Suite XII, the Last Minute", 256, 148);
    g.strokeStyle = "#8a6a2f";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(90, 176);
    g.lineTo(422, 176);
    g.stroke();
    g.font = "26px Didot, Georgia, serif";
    ["One party may sleep here", "on any one night.", "", `$${(price / 100).toFixed(0)} the night.`, "", "Touch this book to", "reserve, move or cancel."].forEach(
      (line, i) => g.fillText(line, 256, 240 + i * 46),
    );
    left.texture.needsUpdate = true;

    const r = right.g;
    paper(r, "left");
    r.fillStyle = "#3a2710";
    r.textAlign = "center";
    r.font = "600 38px Didot, 'Bodoni 72', Georgia, serif";
    r.fillText("The coming weeks", 256, 84);
    r.font = "22px Didot, Georgia, serif";
    ["M", "T", "W", "T", "F", "S", "S"].forEach((d, i) => r.fillText(d, 62 + i * 65, 140));
    if (nights.length) {
      const first = (new Date(`${nights[0].date}T00:00:00Z`).getUTCDay() + 6) % 7;
      nights.slice(0, 42 - first).forEach((night, i) => {
        const cell = i + first;
        const cx = 62 + (cell % 7) * 65;
        const cy = 196 + Math.floor(cell / 7) * 72;
        r.fillStyle = "#3a2710";
        r.font = "26px Didot, Georgia, serif";
        r.fillText(String(Number(night.date.slice(8))), cx, cy);
        if (!night.available) {
          r.strokeStyle = "#8e1118";
          r.lineWidth = 4;
          r.beginPath();
          r.moveTo(cx - 20, cy - 26);
          r.lineTo(cx + 20, cy + 10);
          r.moveTo(cx + 20, cy - 26);
          r.lineTo(cx - 20, cy + 10);
          r.stroke();
        }
      });
    }
    r.fillStyle = "#3a2710";
    r.font = "italic 26px 'Snell Roundhand', 'Apple Chancery', cursive";
    r.fillText("A cross means the night is taken.", 256, 646);
    right.texture.needsUpdate = true;
  };
  draw([], 31200);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.18, 0.62), new THREE.MeshBasicMaterial());
  hit.position.set(at[0], at[1] + 0.07, at[2]);
  hit.rotation.y = -Math.PI / 2;
  hit.visible = false;
  scene.add(hit);
  ctx.interactables.push({
    id: "register",
    label: () => "Open the guest register — reserve this suite",
    hit,
    act: open,
    spark: new THREE.Vector3(at[0], at[1] + 0.42, at[2]),
  });

  return { show: draw };
}
