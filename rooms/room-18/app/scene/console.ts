import * as T from "three";
import { ball, basic, box, canvasMap, cylinder, glow, group, mesh, Parent, torus } from "./forms";
import { Finishes } from "./finishes";
import { contact } from "./cabin";

export function controls(scene: Parent, m: Finishes, map: T.Texture) {
  const base = group(scene, 1.58, 0, 0.995);
  base.rotation.y = -0.451;
  contact(base, map, 0, 0, 2.72, 2.19);
  cylinder(base, m.deep, 0, 0.076, 0, 0.421, 0.131, 0.491);
  torus(base, m.gold, 0, 0.126, 0, 0.428, 0.021, true);
  cylinder(base, m.walnut, 0, 0.316, 0, 0.142, 0.445, 0.217);
  cylinder(base, m.gold, 0, 0.529, 0, 0.175, 0.119, 0.161);
  const panel = group(base, 0, 0.724, 0);
  panel.rotation.x = 0.59;
  box(panel, m.mahogany, 0, -0.082, 0, 1.315, 0.295, 0.744, 0.104, 4);
  box(panel, m.gold, 0, 0.042, 0, 1.269, 0.113, 0.695, 0.054, 4);
  box(panel, m.deep, 0, 0.095, 0, 1.222, 0.054, 0.652, 0.026);
  const plate = canvasMap(1024, 512, (c) => {
    c.fillStyle = "#102229";
    c.fillRect(0, 0, 1024, 512);
    c.strokeStyle = "#b89156";
    c.lineWidth = 3;
    c.strokeRect(8, 8, 1008, 496);
    c.beginPath();
    c.moveTo(506, 79);
    c.lineTo(506, 429);
    c.stroke();
    c.fillStyle = "#ffda90";
    c.textAlign = "center";
    c.font = "bold 38px Georgia,serif";
    c.fillText("L I G H T S", 265, 420);
    c.fillText("P U S H", 744, 420);
    for (const x of [265, 744]) {
      c.beginPath();
      c.moveTo(x - 103, 450);
      c.lineTo(x + 103, 450);
      c.stroke();
    }
  });
  const lettering = new T.MeshBasicMaterial({ map: plate });
  mesh(panel, new T.PlaneGeometry(1.191, 0.621), lettering, 0, 0.125, 0).rotation.x = -Math.PI / 2;
  for (const d of [-1, 1])
    for (const s of [-1, 1]) {
      cylinder(panel, m.gold, 0.549 * d, 0.134, 0.263 * s, 0.019, 0.017);
      box(panel, m.steel, 0.549 * d, 0.144, 0.263 * s, 0.026, 0.003, 0.006).rotation.y = d * s;
    }
  const red = group(panel, 0.267, 0.129, -0.042);
  cylinder(red, m.copper, 0, 0.028, 0, 0.193, 0.056, 0.206);
  torus(red, m.rim, 0, 0.057, 0, 0.182, 0.016, true);
  cylinder(red, m.deep, 0, 0.061, 0, 0.159, 0.019);
  const circle = basic(0xff491e);
  torus(red, circle, 0, 0.075, 0, 0.141, 0.01, true);
  const cap = group(red);
  m.red.emissive.setHex(0xcc0701);
  cylinder(cap, m.red, 0, 0.116, 0, 0.124, 0.093, 0.128);
  ball(cap, m.red, 0, 0.158, 0, 0.124, 0.04, 0.124, 40);
  torus(cap, m.red, 0, 0.155, 0, 0.111, 0.015, true);
  glow(cap, map, 0xff2107, 0, 0.219, 0, 0.676, 0.46);
  const light = group(panel, -0.28, 0.128, -0.049);
  box(light, m.gold, 0, 0.023, 0, 0.254, 0.048, 0.331, 0.021);
  box(light, m.deep, 0, 0.052, 0, 0.206, 0.04, 0.286, 0.019);
  const rocker = group(light, 0, 0.078, 0);
  box(rocker, m.cream, 0, 0, 0, 0.174, 0.086, 0.249, 0.027);
  box(rocker, m.gold, 0, 0.044, -0.046, 0.089, 0.009, 0.015);
  torus(rocker, m.copper, 0, 0.044, 0.052, 0.023, 0.005, true);
  const led = basic(0x89ffd9);
  ball(light, led, -0.165, 0.009, 0, 0.018, 0.014, 0.018);
  return {
    light,
    red,
    update(on: number, t: number) {
      rocker.rotation.x = (on - 0.5) * 0.61;
      cap.position.y = t >= 0 && t < 0.32 ? -0.064 * Math.sin((t / 0.32) * Math.PI) : 0;
      led.color.setHex(on > 0.5 ? 0x8affcf : 0xcf8544);
      lettering.color.setScalar(0.42 + on * 0.58);
      circle.color.setScalar(t >= 0 ? 0.1 : 0.82).multiply(new T.Color(0xff4411));
    },
  };
}
