/** What Ottilie painted in glow paint: only visible with the lights out. */
import * as THREE from "three";
import { seeded } from "./noise";
import { canvas, SCRIPT_FONT, texture, whalePath } from "./textures";

type Ctx = CanvasRenderingContext2D;

function dot(ctx: Ctx, x: number, y: number, r: number, alpha = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
  g.addColorStop(0, `rgba(255,255,255,${alpha})`);
  g.addColorStop(0.3, `rgba(255,255,255,${alpha * 0.55})`);
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 3, 0, Math.PI * 2);
  ctx.fill();
}

function ceilingSky() {
  const w = 2048;
  const h = 1760;
  const [el, ctx] = canvas(w, h);
  const rand = seeded(1926);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) dot(ctx, rand() * w, rand() * h, 0.6 + rand() ** 3 * 4, 0.25 + rand() * 0.6);
  // the constellation of the whale
  const points: [number, number][] = [
    [-225, 6], [-190, -48], [-90, -76], [20, -68], [100, -44], [168, -22], [232, -82], [208, -28], [258, -8],
    [184, 2], [90, 46], [-20, 64], [-130, 62], [-200, 36], [-225, 6],
  ];
  ctx.save();
  ctx.translate(w / 2, h / 2 + 330);
  ctx.scale(2.6, 2.6);
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-80, 40);
  ctx.lineTo(-20, 100);
  ctx.lineTo(66, 122);
  ctx.lineTo(-10, 56);
  ctx.stroke();
  for (const [x, y] of points) dot(ctx, x, y, 3.4);
  dot(ctx, -140, 0, 6);
  dot(ctx, 66, 122, 3);
  ctx.restore();
  ctx.save();
  ctx.translate(w / 2, h / 2 + 330);
  ctx.scale(2.6, 2.6);
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = "#fff";
  whalePath(ctx);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.textAlign = "center";
  ctx.font = `92px ${SCRIPT_FONT}`;
  ctx.fillText("she is up there", w / 2, h / 2 + 690);
  return texture(el, { flipY: true });
}

function writing(lines: string[], w: number, h: number, size: number, arrow: boolean) {
  const [el, ctx] = canvas(w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  ctx.shadowColor = "#fff";
  ctx.shadowBlur = 16;
  ctx.textAlign = "center";
  ctx.font = `${size}px ${SCRIPT_FONT}`;
  lines.forEach((line, i) => ctx.fillText(line, w / 2, size * 1.1 + i * size * 1.15, w - 30));
  if (arrow) {
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    const y = h - 50;
    ctx.moveTo(w * 0.7, y - 20);
    ctx.quadraticCurveTo(w * 0.5, y + 30, w * 0.2, y - 6);
    ctx.lineTo(w * 0.2 + 36, y - 30);
    ctx.moveTo(w * 0.2, y - 6);
    ctx.lineTo(w * 0.2 + 40, y + 12);
    ctx.stroke();
  }
  return texture(el, { flipY: true });
}

/** A school of tiny whales and stars to run along the top of a wall. */
function frieze(seed: number) {
  const w = 2048;
  const h = 256;
  const [el, ctx] = canvas(w, h);
  const rand = seeded(seed);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) dot(ctx, rand() * w, rand() * h, 0.8 + rand() * 2.4, 0.4 + rand() * 0.5);
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.translate(180 + i * 340 + rand() * 60, 110 + Math.sin(i * 1.7) * 40 + rand() * 20);
    const s = 0.24 + rand() * 0.2;
    ctx.scale(s, s);
    ctx.rotate(Math.sin(i * 1.7 + 1) * 0.18);
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.shadowColor = "#fff";
    ctx.shadowBlur = 20;
    whalePath(ctx);
    ctx.fill();
    ctx.fillStyle = "#000";
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(-140, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return texture(el, { flipY: true });
}

function footprint() {
  const [el, ctx] = canvas(64, 96);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 64, 96);
  ctx.fillStyle = "#fff";
  ctx.shadowColor = "#fff";
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.ellipse(32, 36, 14, 22, 0, 0, Math.PI * 2);
  ctx.ellipse(32, 74, 9, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  return texture(el, { flipY: true });
}

export function createSecrets() {
  const group = new THREE.Group();
  const materials: { material: THREE.MeshBasicMaterial; strength: number; phase: number }[] = [];

  const add = (map: THREE.Texture, w: number, h: number, colour: number, strength: number) => {
    const material = new THREE.MeshBasicMaterial({
      map,
      color: colour,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    materials.push({ material, strength, phase: materials.length * 1.7 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    group.add(mesh);
    return mesh;
  };

  const sky = add(ceilingSky(), 8.3, 7.1, 0x9dffd8, 1.5);
  sky.rotation.x = Math.PI / 2;
  sky.position.set(0, 3.792, 0);

  // beside the switch, so it is the first thing you see in the dark
  const note = add(writing(["she likes the dark"], 900, 260, 104, true), 1.15, 0.33, 0x9dffd8, 1.6);
  note.rotation.y = Math.PI;
  note.position.set(0.78, 1.78, 3.585);

  const call = add(writing(["turn them off,", "then call her"], 700, 330, 104, false), 0.9, 0.42, 0x8fe6ff, 1.2);
  call.position.set(1.3, 3.0, -3.588);
  call.scale.setScalar(0.82);

  const west = add(frieze(3), 3.9, 0.49, 0x8fe6ff, 0.9);
  west.rotation.y = Math.PI / 2;
  west.position.set(-4.188, 3.08, 1.95);
  const east = add(frieze(9), 6.6, 0.7, 0x8fe6ff, 0.85);
  east.rotation.y = -Math.PI / 2;
  east.position.set(4.188, 3.12, 0);
  const north = add(frieze(17), 2.6, 0.33, 0x8fe6ff, 0.7);
  north.rotation.y = Math.PI;
  north.position.set(-2.7, 2.85, 3.585);

  // little steps leading from the switch to the red button
  const print = footprint();
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.2, 0, 2.7),
    new THREE.Vector3(1.25, 0, 1.4),
    new THREE.Vector3(1.6, 0, -0.4),
    new THREE.Vector3(1.55, 0, -1.6),
    new THREE.Vector3(1.4, 0, -2.3),
  ]);
  const steps = 18;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const p = path.getPointAt(t);
    const d = path.getTangentAt(t);
    const side = i % 2 ? 0.09 : -0.09;
    const mesh = add(print, 0.1, 0.16, 0x9dffd8, 0.9);
    mesh.rotation.set(-Math.PI / 2, 0, Math.atan2(-d.x, -d.z));
    mesh.position.set(p.x - d.z * side, 0.02, p.z + d.x * side);
  }

  return {
    group,
    /** dark: 0 with the lamps on, 1 with them off */
    update(time: number, dark: number) {
      group.visible = dark > 0.01;
      for (const m of materials) m.material.opacity = dark * dark * Math.min(1, m.strength) * (0.86 + 0.14 * Math.sin(time * 1.3 + m.phase));
    },
  };
}
