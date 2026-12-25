import * as THREE from "three";
import type { Booking } from "@/lib/stays";

// Print a ticket only at the guest's request. This texture and the guest's
// name live in the current tab. They never go into the shared artwork.
export function printTicket(guest: Booking, anisotropy: number) {
  const page = document.createElement("canvas");
  page.width = 1280;
  page.height = 1104;
  const c = page.getContext("2d")!;
  const red = "#892225",
    ink = "#122e30",
    gold = "#ac743b",
    cream = "#ffe9b9";
  const date = (value: string) =>
    new Date(value + "T00:00:00Z").toLocaleDateString("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  const text = (label: string, x: number, y: number, font: string, color: string, max = 1060) => {
    c.fillStyle = color;
    c.font = font;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(label, x, y, max);
  };
  const line = (color: string, weight: number, x1: number, y1: number, x2: number, y2: number) => {
    c.strokeStyle = color;
    c.lineWidth = weight;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  };
  function star(x: number, y: number, r: number, color: string) {
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < 16; i++) {
      const theta = (i * Math.PI) / 8;
      const radius = r * (i % 2 ? 0.214 : i % 4 ? 0.59 : 1);
      c.lineTo(x + radius * Math.sin(theta), y + radius * Math.cos(theta));
    }
    c.fill();
  }
  function border(inset: number, weight: number, color: string) {
    c.lineWidth = weight;
    c.strokeStyle = color;
    c.strokeRect(inset, inset, page.width - 2 * inset, page.height - 2 * inset);
  }
  c.fillStyle = "#f8e1b4";
  c.fillRect(0, 0, page.width, page.height);
  // Fine, intersecting waves in the security paper behind the name.
  c.strokeStyle = "#a0693317";
  c.lineWidth = 1.65;
  for (let j = 0; j < 52; j++) {
    c.beginPath();
    for (let x = 64; x <= 1216; x += 4) c.lineTo(x, 277 + j * 6 + 41 * Math.cos(x / 40 + j * 0.35));
    c.stroke();
  }
  border(26, 9, red);
  border(43, 3, gold);
  c.fillStyle = red;
  c.fillRect(63, 65, 1154, 134);
  for (const x of [147, 1133]) star(x, 132, 46, cream);
  text("N O R T H S T A R    R A I L W A Y", 640, 139, "bold 51px Georgia, serif", cream, 878);
  text("F I R S T   C L A S S     •     B O A R D I N G   P A S S", 640, 275, "bold 30px Arial", red);
  const name = guest.guestName.replace(/\s+/g, " ");
  c.font = "bold 96px Georgia, serif";
  if (c.measureText(name).width < 1510) {
    text(name, 640, 418, c.font, ink);
  } else {
    const chars = Array.from(name);
    const middle = Math.round(chars.length / 2);
    let split = middle;
    for (let i = 0; i < middle / 2; i++) {
      if (chars[middle + i] === " ") {
        split = middle + i;
        break;
      }
      if (chars[middle - i] === " ") {
        split = middle - i;
        break;
      }
    }
    text(chars.slice(0, split).join("").trim(), 640, 382, "bold 66px Georgia, serif", ink);
    text(chars.slice(split).join("").trim(), 640, 459, "bold 66px Georgia, serif", ink);
  }
  line(red, 4, 89, 531, 1191, 531);
  line(gold, 2, 89, 541, 1191, 541);
  for (const [x, label, value] of [
    [350, "C H E C K - I N", guest.checkIn],
    [930, "C H E C K - O U T", guest.checkOut],
  ] as const) {
    text(label, x, 616, "bold 33px Arial", red);
    text(date(value), x, 709, "bold 67px Georgia, serif", ink, 465);
  }
  star(640, 663, 41, gold);
  c.setLineDash([15, 12]);
  line(gold, 4, 67, 803, 1213, 803);
  c.setLineDash([]);
  text("SLEEPER  Nº 40", 640, 897, "bold 83px Georgia, serif", red);
  star(182, 897, 50, red);
  star(1098, 897, 50, red);
  text(
    "POLAR PASSAGE    •    " + guest.id.slice(0, 8).toUpperCase(),
    640,
    992,
    "bold 35px Georgia, serif",
    ink,
  );

  const texture = new THREE.CanvasTexture(page);
  texture.anisotropy = anisotropy;
  return texture;
}
