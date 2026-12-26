import * as THREE from "three";

const W = 1700;
const H = 820;
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

export interface Night {
  date: string;
  available: boolean;
}

/** The split-flap board above the desk. It shows what the booking system says right now. */
export class Board {
  readonly texture: THREE.CanvasTexture;
  private g: CanvasRenderingContext2D;
  private shown = "";

  constructor() {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    this.g = canvas.getContext("2d")!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.flipY = false;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.draw([], 0);
  }

  private flap(x: number, y: number, w: number, h: number, text: string, ink: string, paper = "#1d1a18", size = h * 0.66) {
    const { g } = this;
    g.fillStyle = paper;
    g.beginPath();
    g.roundRect(x, y, w, h, 7);
    g.fill();
    g.fillStyle = ink;
    g.font = `600 ${size}px Futura, "Avenir Next Condensed", "Century Gothic", "Arial Narrow", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, x + w / 2, y + h / 2 + size * 0.05, w - 8);
    g.fillStyle = "rgba(0,0,0,.55)";
    g.fillRect(x, y + h / 2 - 1.5, w, 3);
    g.fillStyle = "rgba(255,255,255,.05)";
    g.fillRect(x, y, w, h / 2 - 2);
  }

  /** Returns true when the board changed, so it can make its sound. */
  draw(nights: Night[], price: number): boolean {
    const key = JSON.stringify([nights, price]);
    if (key === this.shown) return false;
    this.shown = key;
    const { g } = this;
    g.fillStyle = "#0b0908";
    g.fillRect(0, 0, W, H);
    [..."ROOM 65"].forEach((c, i) => this.flap(36 + i * 62, 32, 56, 84, c === " " ? "" : c, "#f3dfb0"));
    g.fillStyle = "#c9964e";
    g.font = `500 38px Futura, "Avenir Next Condensed", "Century Gothic", sans-serif`;
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.fillText("THE NEXT 28 NIGHTS", 506, 78);
    g.textAlign = "right";
    g.fillText(price ? `$${(price / 100).toLocaleString("en-US")} A NIGHT` : "", W - 40, 78);
    for (let i = 0; i < 28; i++) {
      const night = nights[i];
      const x = 36 + (i % 7) * 234;
      const y = 146 + Math.floor(i / 7) * 160;
      const free = night?.available;
      const month = night ? MONTHS[Number(night.date.slice(5, 7)) - 1] : "";
      this.flap(x, y, 98, 140, night ? night.date.slice(8) : "", free ? "#f3dfb0" : "#7d6d5c", undefined, 84);
      this.flap(x + 104, y, 118, 66, month, free ? "#c9964e" : "#6b5b4a", undefined, 40);
      this.flap(x + 104, y + 74, 118, 66, night ? (free ? "FREE" : "TAKEN") : "", free ? "#10231a" : "#f0a184", night ? (free ? "#7fc79a" : "#4a1710") : undefined, 36);
    }
    this.texture.needsUpdate = true;
    return true;
  }
}
