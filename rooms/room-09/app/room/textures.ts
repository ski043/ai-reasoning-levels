import { canvasTexture, rng } from "./util";

export function woodFloor() {
  return canvasTexture(
    1024,
    1024,
    (g, w, h) => {
      const r = rng(7);
      const pw = w / 8;
      for (let i = 0; i < 8; i++) {
        let y = -r() * 500;
        while (y < h) {
          const len = 300 + r() * 420;
          const l = 13 + r() * 9;
          g.fillStyle = `hsl(${18 + r() * 10} ${38 + r() * 12}% ${l}%)`;
          g.fillRect(i * pw, y, pw, len);
          g.save();
          g.beginPath();
          g.rect(i * pw, y, pw, len);
          g.clip();
          for (let k = 0; k < 26; k++) {
            g.strokeStyle = `rgba(${r() < 0.5 ? "0,0,0" : "190,120,70"},${0.05 + r() * 0.1})`;
            g.lineWidth = 0.6 + r() * 2;
            const x = i * pw + r() * pw;
            g.beginPath();
            g.moveTo(x, y);
            g.bezierCurveTo(x + r() * 16 - 8, y + len * 0.3, x + r() * 16 - 8, y + len * 0.7, x + r() * 8 - 4, y + len);
            g.stroke();
          }
          g.restore();
          g.fillStyle = "rgba(0,0,0,0.6)";
          g.fillRect(i * pw, y, pw, 2.5);
          g.fillRect(i * pw, y, 2.5, len);
          y += len;
        }
      }
    },
    [2.5, 2],
  );
}

/** Overlapping fish scales in gold line on deep teal. */
export function wallpaper() {
  return canvasTexture(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = "#0c3a42";
      g.fillRect(0, 0, w, h);
      const s = 64;
      for (let row = -1; row < 18; row++) {
        const y = row * (s / 2);
        const off = row % 2 ? s / 2 : 0;
        for (let x = -s; x < w + s; x += s) {
          const cx = x + off;
          g.fillStyle = "#0c3a42";
          g.beginPath();
          g.arc(cx, y, s / 2, 0, Math.PI);
          g.fill();
          for (let k = 0; k < 3; k++) {
            g.strokeStyle = `rgba(214,170,96,${0.42 - k * 0.12})`;
            g.lineWidth = 1.6;
            g.beginPath();
            g.arc(cx, y, s / 2 - k * 8 - 1, 0, Math.PI);
            g.stroke();
          }
        }
      }
    },
    [4, 1.8],
  );
}

export function panelWood() {
  return canvasTexture(
    512,
    512,
    (g, w, h) => {
      const r = rng(11);
      g.fillStyle = "#3a1d12";
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 500; i++) {
        g.strokeStyle = `rgba(${r() < 0.5 ? "0,0,0" : "150,84,48"},${0.06 + r() * 0.14})`;
        g.lineWidth = 0.5 + r() * 3;
        const x = r() * w;
        g.beginPath();
        g.moveTo(x, 0);
        g.bezierCurveTo(x + r() * 30 - 15, h / 3, x + r() * 30 - 15, (h * 2) / 3, x, h);
        g.stroke();
      }
    },
    [1, 1],
  );
}

export function rug() {
  return canvasTexture(1024, 1024, (g, w) => {
    const c = w / 2;
    const disc = (rad: number, fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      g.arc(c, c, rad, 0, Math.PI * 2);
      g.fill();
    };
    disc(512, "#4a0f1c");
    disc(486, "#c59b58");
    disc(474, "#14283c");
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      g.fillStyle = "#b9854a";
      g.beginPath();
      g.arc(c + Math.cos(a) * 436, c + Math.sin(a) * 436, 26, a - 1.6, a + 1.6);
      g.fill();
    }
    disc(400, "#6b1726");
    disc(384, "#c59b58");
    disc(374, "#0f2f3a");
    // eight curling arms
    g.lineCap = "round";
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      for (let s = 0; s < 90; s++) {
        const t = s / 90;
        const a = a0 + Math.sin(t * 3.4) * 0.55 + t * t * 1.1;
        const rad = 60 + t * 280;
        g.fillStyle = s % 2 ? "#c96f4d" : "#d98a5f";
        g.beginPath();
        g.arc(c + Math.cos(a) * rad, c + Math.sin(a) * rad, 30 * (1 - t) + 3, 0, Math.PI * 2);
        g.fill();
      }
    }
    disc(92, "#c96f4d");
    disc(66, "#e8c27a");
    disc(48, "#14283c");
    disc(20, "#e8c27a");
  });
}

export function quilt() {
  return canvasTexture(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = "#123b55";
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < h + 40; y += 32) {
        g.strokeStyle = y % 64 ? "rgba(226,190,120,0.75)" : "rgba(120,200,205,0.55)";
        g.lineWidth = 4;
        g.beginPath();
        for (let x = 0; x <= w; x += 4) g.lineTo(x, y + Math.sin((x / w) * Math.PI * 12) * 9);
        g.stroke();
      }
    },
    [1.5, 1.5],
  );
}

export function label(
  lines: { text: string; size: number; color?: string; italic?: boolean }[],
  opts: { w?: number; h?: number; bg?: string; border?: string } = {},
) {
  const { w = 512, h = 256, bg = "#c8a260", border = "#4a3414" } = opts;
  return canvasTexture(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = border;
    g.lineWidth = 8;
    g.strokeRect(10, 10, w - 20, h - 20);
    g.lineWidth = 2;
    g.strokeRect(22, 22, w - 44, h - 44);
    g.textAlign = "center";
    g.textBaseline = "middle";
    const total = lines.reduce((a, l) => a + l.size * 1.3, 0);
    let y = (h - total) / 2;
    for (const l of lines) {
      g.fillStyle = l.color ?? "#2a1a08";
      g.font = `${l.italic ? "italic " : ""}${l.size}px Georgia, "Times New Roman", serif`;
      g.fillText(l.text, w / 2, y + l.size * 0.65, w - 50);
      y += l.size * 1.3;
    }
  });
}
