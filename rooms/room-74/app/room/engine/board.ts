/** A split-flap board over the desk, showing the room's real availability. */
import * as THREE from "three";
import { canvas, SERIF_FONT } from "./textures";

const COLS = 26;
const ROWS = 10;
const CHARS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789·$-.,:";

export function createBoard() {
  const [el, ctx] = canvas(1248, 768);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.52, 0.935),
    new THREE.MeshBasicMaterial({ map, color: new THREE.Color(0.55, 0.52, 0.46) }),
  );
  mesh.rotation.y = Math.PI;
  mesh.position.set(2.5, 2.12, 3.536);

  const shown = Array.from({ length: ROWS }, () => Array<string>(COLS).fill(" "));
  const wanted = shown.map((r) => [...r]);
  const colours = Array<string>(ROWS).fill("#f4e6c1");
  let dirty = true;
  let clock = 0;

  const draw = () => {
    const cw = el.width / COLS;
    const rh = el.height / ROWS;
    ctx.fillStyle = "#0c0b09";
    ctx.fillRect(0, 0, el.width, el.height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `600 ${Math.floor(rh * 0.68)}px "Avenir Next Condensed", "Arial Narrow", ${SERIF_FONT}`;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * cw;
        const y = r * rh;
        ctx.fillStyle = "#1c1a17";
        ctx.fillRect(x + 2, y + 4, cw - 4, rh - 8);
        ctx.fillStyle = colours[r];
        ctx.fillText(shown[r][c], x + cw / 2, y + rh / 2 + 2);
        ctx.fillStyle = "rgba(0,0,0,0.65)";
        ctx.fillRect(x + 2, y + rh / 2 - 1, cw - 4, 2);
      }
    }
    map.needsUpdate = true;
  };

  const setRow = (row: number, text: string, colour = "#f4e6c1", centre = false) => {
    let line = text.toUpperCase().slice(0, COLS);
    if (centre) line = " ".repeat(Math.floor((COLS - line.length) / 2)) + line;
    line = line.padEnd(COLS);
    for (let c = 0; c < COLS; c++) wanted[row][c] = CHARS.includes(line[c]) ? line[c] : " ";
    colours[row] = colour;
    dirty = true;
  };

  setRow(0, "Room 74 · coming nights", "#f0c25a", true);
  setRow(2, "asking the front desk", "#f4e6c1", true);

  return {
    mesh,
    show(nights: { date: string; available: boolean }[], pricePerNight: number) {
      nights.slice(0, 7).forEach((n, i) => {
        const d = new Date(`${n.date}T00:00:00Z`);
        const label = d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" }).replace(",", "");
        setRow(i + 1, ` ${label.padEnd(13)}${n.available ? "free" : "taken"}`, n.available ? "#a8e6b0" : "#e8857a");
      });
      setRow(8, "");
      setRow(9, `$${(pricePerNight / 100).toLocaleString("en-US")} a night · click me`, "#f0c25a", true);
    },
    update(dt: number) {
      clock += dt;
      if (!dirty || clock < 0.045) return;
      clock = 0;
      let moving = false;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (shown[r][c] === wanted[r][c]) continue;
          // each flap rattles forward a few letters at a time until it arrives
          const from = CHARS.indexOf(shown[r][c]);
          const to = CHARS.indexOf(wanted[r][c]);
          const distance = (to - from + CHARS.length) % CHARS.length;
          shown[r][c] = CHARS[(from + Math.min(distance, 1 + ((c + r) % 3))) % CHARS.length];
          moving = true;
        }
      }
      draw();
      dirty = moving;
    },
  };
}
