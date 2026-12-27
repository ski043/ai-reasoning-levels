import * as THREE from "three";

export interface BoardNight {
  date: string;
  available: boolean;
  /** Belongs to a stay made in this browser. */
  mine?: boolean;
}

const COLS = 7;
const ROWS = 5;
const CELL_W = 208;
const CELL_H = 224;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The windows of the little hotel above the desk, as in the booking dialog: a light means the night is free. */
export class NightBoard {
  readonly texture: THREE.CanvasTexture;
  private g: CanvasRenderingContext2D;
  private last = "";

  constructor(anisotropy: number) {
    const c = document.createElement("canvas");
    c.width = COLS * CELL_W;
    c.height = ROWS * CELL_H;
    this.g = c.getContext("2d")!;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.flipY = false;
    this.texture.anisotropy = anisotropy;
    this.draw([]);
  }

  draw(nights: readonly BoardNight[]) {
    const key = JSON.stringify(nights);
    if (key === this.last) return;
    this.last = key;
    for (let i = 0; i < COLS * ROWS; i++) this.window(i % COLS, Math.floor(i / COLS), nights[i], i);
    this.texture.needsUpdate = true;
  }

  private window(col: number, row: number, night: BoardNight | undefined, index: number) {
    const g = this.g;
    g.save();
    g.translate(col * CELL_W, row * CELL_H);
    g.beginPath();
    g.rect(0, 0, CELL_W, CELL_H);
    g.clip();
    const mine = night?.mine ?? false;
    const lit = !mine && (night?.available ?? false);
    const w = CELL_W, h = CELL_H;
    if (mine) this.closedCurtains();
    else if (lit) {
      const glow = g.createRadialGradient(w / 2, h * 0.3, 10, w / 2, h * 0.45, w);
      glow.addColorStop(0, "#ffe9b4");
      glow.addColorStop(0.55, "#f6b75c");
      glow.addColorStop(1, "#a65a1e");
      g.fillStyle = glow;
      g.fillRect(0, 0, w, h);
      // drawn curtains and a lamp on the sill
      g.fillStyle = "rgba(120,40,20,0.5)";
      for (const s of [0, 1]) {
        g.beginPath();
        g.moveTo(s ? w : 0, 0);
        g.lineTo(s ? w * 0.72 : w * 0.28, 0);
        g.quadraticCurveTo(s ? w * 0.78 : w * 0.22, h * 0.4, s ? w * 0.9 : w * 0.1, h * 0.62);
        g.lineTo(s ? w * 0.86 : w * 0.14, h);
        g.lineTo(s ? w : 0, h);
        g.fill();
      }
      if (index % 5 === 2) {
        g.fillStyle = "rgba(60,25,10,0.7)";
        g.fillRect(w * 0.47, h * 0.12, w * 0.06, h * 0.05);
      }
    } else {
      g.fillStyle = "#070b14";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(70,95,140,0.22)";
      g.beginPath();
      g.moveTo(w * 0.1, 0);
      g.lineTo(w * 0.42, 0);
      g.lineTo(0, h * 0.8);
      g.lineTo(0, h * 0.2);
      g.fill();
      g.strokeStyle = "rgba(100,120,150,0.22)";
      g.lineWidth = 3;
      for (let y = 14; y < h; y += 15) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(w, y);
        g.stroke();
      }
    }
    if (night) {
      const [, m, d] = night.date.split("-").map(Number);
      g.textAlign = "center";
      g.fillStyle = mine ? "#cfc4aa" : lit ? "#331306" : "rgba(190,205,230,0.5)";
      g.font = "104px Federo, sans-serif";
      g.fillText(String(d), w / 2, h * 0.63);
      if (d === 1 || index === 0) {
        g.font = "44px Federo, sans-serif";
        g.fillText(MONTHS[m - 1], w / 2, h * 0.88);
      }
    }
    g.restore();
  }

  /** The guest's own night: green curtains, no lamp behind them, and the key to the room. */
  private closedCurtains() {
    const g = this.g;
    // darker than in the dialog: the board is painted without the light of the room
    g.fillStyle = "#183a30";
    g.fillRect(0, 0, CELL_W, CELL_H);
    for (let x = 0; x < CELL_W; x += 26) {
      g.fillStyle = "#0f271f";
      g.fillRect(x + 8, 0, 8, CELL_H);
      g.fillStyle = "#22493d";
      g.fillRect(x + 19, 0, 4, CELL_H);
    }
    // where the two halves meet
    g.fillStyle = "#0a1c16";
    g.fillRect(CELL_W / 2 - 2, 0, 4, CELL_H);
    g.strokeStyle = "#c19a52";
    g.lineWidth = 8;
    g.beginPath();
    g.arc(68, 32, 13, 0, 7);
    g.moveTo(81, 32);
    g.lineTo(144, 32);
    g.moveTo(126, 32);
    g.lineTo(126, 47);
    g.moveTo(140, 32);
    g.lineTo(140, 45);
    g.stroke();
  }

  dispose() {
    this.texture.dispose();
  }
}
