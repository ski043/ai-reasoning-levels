import * as THREE from "three";
import type { Night } from "@/lib/types";

/** The advent calendar on the wall: 28 little windows, lit when the night is free. Painted from the real books. */
export class CalendarBoard {
  texture: THREE.CanvasTexture;
  private canvas = Object.assign(document.createElement("canvas"), { width: 1392, height: 992 });
  constructor() {
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.flipY = false;
    this.texture.anisotropy = 8;
    this.draw([]);
  }
  draw(nights: Night[]) {
    const g = this.canvas.getContext("2d")!, W = 1392, H = 992;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#14264a");
    sky.addColorStop(1, "#2b4a78");
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    g.fillStyle = "rgba(255,255,255,.75)";
    for (let i = 0; i < 160; i++) g.fillRect((i * 379.7) % W, (i * 211.3) % (H * 0.8), 2.5 + (i % 3), 2.5 + (i % 3));
    g.fillStyle = "#dfe8f4";
    g.beginPath();
    g.moveTo(0, H);
    g.lineTo(0, 900);
    for (let x = 0; x <= W; x += 20) g.lineTo(x, 905 + Math.sin(x * 0.009) * 26);
    g.lineTo(W, H);
    g.fill();
    g.fillStyle = "#f3dfae";
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.font = "76px Caprasimo, Georgia, serif";
    g.fillText("Which nights are free?", W / 2, 106);
    const cw = 176, ch = 176, x0 = (W - 7 * cw) / 2, y0 = 176;
    g.font = "700 27px 'Alegreya Sans', sans-serif";
    nights.slice(0, 28).forEach((n, i) => {
      const x = x0 + (i % 7) * cw + 10, y = y0 + Math.floor(i / 7) * ch + 8, w = cw - 20, h = ch - 24, d = new Date(`${n.date}T00:00:00Z`);
      g.save();
      g.beginPath();
      g.moveTo(x, y + h);
      g.lineTo(x, y + 46);
      g.quadraticCurveTo(x, y, x + w / 2, y);
      g.quadraticCurveTo(x + w, y, x + w, y + 46);
      g.lineTo(x + w, y + h);
      g.closePath();
      if (n.available) {
        const l = g.createRadialGradient(x + w / 2, y + h * 0.6, 6, x + w / 2, y + h * 0.6, 120);
        l.addColorStop(0, "#fff0bd");
        l.addColorStop(1, "#f0a63c");
        g.fillStyle = l;
      } else g.fillStyle = "#0d1830";
      g.fill();
      g.lineWidth = 6;
      g.strokeStyle = n.available ? "#8c2f27" : "#3c5480";
      g.stroke();
      g.fillStyle = n.available ? "#5a1d16" : "#7288b0";
      g.font = "66px Caprasimo, Georgia, serif";
      g.fillText(String(d.getUTCDate()), x + w / 2, y + 88);
      g.font = "700 26px 'Alegreya Sans', sans-serif";
      g.fillText(n.available ? d.toLocaleDateString("en", { weekday: "short", timeZone: "UTC" }) : "taken", x + w / 2, y + 124);
      g.restore();
    });
    g.fillStyle = "#22365c";
    g.font = "700 31px 'Alegreya Sans', sans-serif";
    g.fillText("Lit windows are free. Touch the calendar to book.", W / 2, 962);
    this.texture.needsUpdate = true;
  }
}
