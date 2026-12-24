/** Two small landscapes for previews of looks, effects and transitions. */

function hills(g: OffscreenCanvasRenderingContext2D, w: number, h: number, base: number, height: number, seed: number, color: string): void {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, h);
  for (let x = 0; x <= w; x += 4) {
    const t = x / w;
    const y = base - height * (0.55 + 0.3 * Math.sin(t * 6.1 + seed) + 0.15 * Math.sin(t * 15.7 + seed * 2.3) + 0.06 * Math.sin(t * 41 + seed * 5));
    g.lineTo(x, y);
  }
  g.lineTo(w, h);
  g.fill();
}

export function samplePicture(which: 'a' | 'b'): ImageBitmap {
  const w = 640;
  const h = 360;
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, h * 0.8);
  const evening = which === 'a';
  for (const [at, color] of evening
    ? [[0, '#2b3f77'], [0.4, '#b8627c'], [0.7, '#f59a5b'], [1, '#ffd694']] as const
    : [[0, '#1d6fa8'], [0.5, '#6fb9d6'], [1, '#e2f3ec']] as const) sky.addColorStop(at, color);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  const [sx, sy, r] = evening ? [430, 185, 34] : [170, 80, 26];
  const sun = g.createRadialGradient(sx, sy, r * 0.6, sx, sy, r * 5);
  sun.addColorStop(0, evening ? 'rgba(255,240,205,.95)' : 'rgba(255,255,255,.95)');
  sun.addColorStop(0.18, evening ? 'rgba(255,214,150,.5)' : 'rgba(255,255,255,.4)');
  sun.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, w, h);
  g.fillStyle = evening ? '#fff3d6' : '#fffdf4';
  g.beginPath();
  g.arc(sx, sy, r, 0, 7);
  g.fill();
  if (evening) {
    hills(g, w, h, 268, 70, 0.4, '#8d5a86');
    hills(g, w, h, 300, 62, 2.1, '#5b3f6b');
    hills(g, w, h, 340, 56, 4.4, '#33294a');
    hills(g, w, h, 380, 60, 1.2, '#1a1a2e');
  } else {
    hills(g, w, h, 250, 60, 3.3, '#7fb0a8');
    hills(g, w, h, 290, 66, 0.9, '#4c8f6f');
    hills(g, w, h, 335, 60, 5.2, '#2d6b4a');
    hills(g, w, h, 385, 66, 2.6, '#174a35');
    g.fillStyle = '#d9483b';
    g.fillRect(404, 246, 46, 34);
    g.fillStyle = '#f7efe2';
    g.fillRect(420, 258, 12, 22);
    g.fillStyle = '#5f2a24';
    g.beginPath();
    g.moveTo(396, 248);
    g.lineTo(427, 222);
    g.lineTo(458, 248);
    g.fill();
  }
  return canvas.transferToImageBitmap();
}
