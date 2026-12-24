import type { Booking } from "../shared/types.ts";
import { type Month, longDate, monthName, monthOf, nightsOf, shift, weeks } from "./calendar.ts";
import type { DeskState } from "./desk.ts";

export const PAGE_FONTS = ["400 40px 'Old Standard TT'", "italic 400 40px 'Old Standard TT'", "700 40px 'Old Standard TT'", "400 40px 'La Belle Aurore'"];
const W = 1536;
const H = 1024;
const INK = "#1d2233";
const FAINT = "rgba(46, 38, 30, 0.42)";
const RED = "#a3231c";

/** Random, but the same strokes on every repaint, so the ink does not wriggle. */
function strokes(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807 + 11) % 2147483647;
    return s / 2147483647;
  };
}

/** Writes the state of the hotel into the open book that lies on the desk. */
export function paintPages(canvas: HTMLCanvasElement, state: DeskState, today: string, paper: CanvasImageSource | null) {
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");
  if (!c) return;
  c.fillStyle = "#e4d5b2";
  c.fillRect(0, 0, W, H);
  if (paper) {
    c.globalAlpha = 0.8;
    c.globalCompositeOperation = "multiply";
    for (let x = 0; x < W; x += 512) for (let y = 0; y < H; y += 512) c.drawImage(paper, x, y, 512, 512);
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
  }
  // The pages darken towards the fold and at the edges.
  const fold = c.createLinearGradient(0, 0, W, 0);
  for (const [at, a] of [[0, 0.16], [0.06, 0], [0.42, 0.02], [0.495, 0.42], [0.505, 0.42], [0.58, 0.02], [0.94, 0], [1, 0.16]]) fold.addColorStop(at, `rgba(70, 45, 20, ${a})`);
  c.fillStyle = fold;
  c.fillRect(0, 0, W, H);

  const first = monthOf(today);
  month(c, 74, first, state, today);
  month(c, W / 2 + 62, shift(first, 1), state, today);

  c.textAlign = "left";
  c.fillStyle = INK;
  c.font = "400 37px 'La Belle Aurore'";
  const next = state.stays.filter((s) => (s.status === "confirmed" || s.status === "held") && s.checkOut > today).sort((a, b) => (a.checkIn < b.checkIn ? -1 : 1))[0];
  const free = state.nights[today];
  const lines = next
    ? [`${next.guestName.slice(0, 26)} ${next.status === "held" ? "holds the room from" : "arrives"}`, `${longDate(next.checkIn, false)}. Air the bed.`]
    : [free === undefined ? "" : free ? "Tonight the room is free." : "Somebody sleeps here tonight.", free ? "Lamp trimmed. Cat fed." : "Tread softly. Lamp trimmed."];
  lines.forEach((l, i) => c.fillText(l, W / 2 + 70, 900 + i * 50, W / 2 - 150));
  c.fillText("Wind the clockwork at six.", 82, 900, 560);
  c.fillText("Do not touch the horn.", 82, 950, 560);
  c.strokeStyle = RED;
  c.lineWidth = 3.5;
  c.beginPath();
  c.moveTo(80, 962);
  c.bezierCurveTo(170, 954, 280, 968, 392, 957);
  c.stroke();
}

function month(c: CanvasRenderingContext2D, x: number, m: Month, state: DeskState, today: string) {
  const width = W / 2 - 134;
  c.textAlign = "center";
  c.fillStyle = "#2b211a";
  c.font = "700 58px 'Old Standard TT'";
  c.fillText(monthName(m).toUpperCase(), x + width / 2, 108);
  c.font = "italic 400 32px 'Old Standard TT'";
  c.fillText(String(m.year), x + width / 2, 150);
  c.strokeStyle = "#5a2a22";
  c.lineWidth = 3;
  c.strokeRect(x, 172, width, 654);
  c.lineWidth = 1;
  c.strokeRect(x + 7, 179, width - 14, 640);
  const cw = (width - 14) / 7;
  c.font = "italic 400 25px 'Old Standard TT'";
  ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((d, i) => c.fillText(d, x + 7 + cw * (i + 0.5), 212));
  const rows = weeks(m);
  const ch = (819 - 228) / rows.length;
  const own = new Map<string, Booking["status"]>();
  for (const s of state.stays) if (s.status === "confirmed" || s.status === "held") for (const n of nightsOf(s.checkIn, s.checkOut)) own.set(n, s.status);
  rows.forEach((week, r) => {
    const y = 228 + ch * r;
    c.strokeStyle = FAINT;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x + 7, y);
    c.lineTo(x + width - 7, y);
    c.stroke();
    week.forEach((date, i) => {
      const cx = x + 7 + cw * i;
      if (i) {
        c.strokeStyle = FAINT;
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(cx, y);
        c.lineTo(cx, y + ch);
        c.stroke();
      }
      if (!date) return;
      const past = date < today;
      const roll = strokes(Number(date.replaceAll("-", "")));
      c.textAlign = "left";
      c.font = "400 37px 'Old Standard TT'";
      c.fillStyle = past ? "rgba(43, 33, 26, 0.35)" : "#2b211a";
      c.fillText(String(Number(date.slice(8))), cx + 10, y + 38);
      if (!past && state.nights[date] === false) {
        const mine = own.get(date);
        c.strokeStyle = mine ? RED : INK;
        c.globalAlpha = mine === "held" ? 0.45 : 0.8;
        c.lineWidth = 3.4;
        // A taken night is hatched with the pen, one's own in red.
        for (let k = 0; k < 5; k++) {
          c.beginPath();
          const o = 12 + k * (cw - 24) * 0.2 + roll() * 7;
          c.moveTo(cx + o + 14, y + 48 + roll() * 6);
          c.lineTo(cx + o - 4 + roll() * 6, y + ch - 10 - roll() * 7);
          c.stroke();
        }
        c.globalAlpha = 1;
      }
      if (date === today) {
        c.strokeStyle = RED;
        c.lineWidth = 3;
        c.beginPath();
        c.ellipse(cx + 29, y + 27, 27, 20, -0.12, 0.3, Math.PI * 2 + 0.55);
        c.stroke();
      }
    });
  });
}
