import { useEffect, useRef, useState } from 'react';
import { player } from '../engine/index.ts';
import { Segmented } from '../ui/kit.tsx';

/** Measuring instruments for brightness and colour of the picture in the viewer. */

type Kind = 'wave' | 'parade' | 'histogram' | 'vector';
const W = 256;
const H = 128;
const COLORS = [[255, 92, 80], [70, 214, 110], [92, 140, 255]] as const;

const source = new OffscreenCanvas(W, 144);
const reader = source.getContext('2d', { willReadFrequently: true })!;

function read(): ImageData | null {
  const screen = player.canvasSlot.querySelector('canvas');
  if (!screen || screen.width === 0 || player.duration <= 0) return null;
  reader.fillRect(0, 0, W, source.height);
  reader.drawImage(screen, 0, 0, W, source.height);
  return reader.getImageData(0, 0, W, source.height);
}

function paint(g: CanvasRenderingContext2D, image: ImageData, kind: Kind): void {
  const { data, width, height } = image;
  const out = g.createImageData(W, kind === 'vector' ? W : H);
  const rows = kind === 'vector' ? W : H;
  const add = (x: number, y: number, c: readonly number[], k: number) => {
    if (x < 0 || y < 0 || x >= W || y >= rows) return;
    const i = (Math.floor(y) * W + Math.floor(x)) * 4;
    for (let n = 0; n < 3; n++) out.data[i + n] = Math.min(255, out.data[i + n] + c[n] * k);
    out.data[i + 3] = 255;
  };
  if (kind === 'histogram') {
    const bins = [new Float32Array(W), new Float32Array(W), new Float32Array(W)];
    for (let i = 0; i < data.length; i += 4) for (let n = 0; n < 3; n++) bins[n][data[i + n]]++;
    const top = Math.max(1, ...bins.map((b) => [...b].sort((p, q) => q - p)[6])) * 1.15;
    for (let n = 0; n < 3; n++) for (let x = 0; x < W; x++) {
      const bar = Math.min(H, (bins[n][x] / top) * H);
      for (let y = 0; y < bar; y++) add(x, H - 1 - y, COLORS[n], 0.62);
    }
  } else {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const [r, gr, b] = [data[i], data[i + 1], data[i + 2]];
      if (kind === 'wave') add(x, (H - 1) * (1 - (0.2126 * r + 0.7152 * gr + 0.0722 * b) / 255), [226, 232, 220], 0.2);
      else if (kind === 'parade') for (let n = 0; n < 3; n++) add(Math.floor(x / 3) + n * 86, (H - 1) * (1 - data[i + n] / 255), COLORS[n], 0.3);
      else {
        const cb = (-0.1146 * r - 0.3854 * gr + 0.5 * b) / 255;
        const cr = (0.5 * r - 0.4542 * gr - 0.0458 * b) / 255;
        add(W / 2 + cb * W * 0.9, W / 2 - cr * W * 0.9, [60 + r * 0.75, 60 + gr * 0.75, 60 + b * 0.75], 0.3);
      }
    }
  }
  g.putImageData(out, 0, 0);
  g.globalCompositeOperation = 'destination-over';
  g.strokeStyle = 'rgba(255,255,255,.13)';
  g.lineWidth = 1;
  g.beginPath();
  if (kind === 'vector') {
    g.arc(W / 2, W / 2, W * 0.45, 0, 7);
    g.moveTo(W / 2, 0); g.lineTo(W / 2, W); g.moveTo(0, W / 2); g.lineTo(W, W / 2);
    // Faces lie along this line, whatever their colour.
    g.moveTo(W / 2, W / 2); g.lineTo(W / 2 - 0.40 * W * 0.45, W / 2 - 0.92 * W * 0.45);
  } else if (kind === 'histogram') for (let i = 1; i < 4; i++) { g.moveTo((W * i) / 4, 0); g.lineTo((W * i) / 4, H); }
  else for (let i = 0; i <= 4; i++) { const y = Math.min(H - 0.5, (H * i) / 4 + 0.5); g.moveTo(0, y); g.lineTo(W, y); }
  g.stroke();
  g.globalCompositeOperation = 'source-over';
}

export function Scopes() {
  const [kind, setKind] = useState<Kind>('wave');
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let last = 0;
    let timer = 0;
    const draw = () => {
      timer = 0;
      last = performance.now();
      const g = canvas.current?.getContext('2d');
      const image = g && read();
      if (!g) return;
      g.clearRect(0, 0, W, W);
      if (image) paint(g, image, kind);
    };
    const soon = () => { if (!timer) timer = window.setTimeout(draw, Math.max(20, 110 - (performance.now() - last))); };
    soon();
    const stop = player.shown.listen(soon);
    return () => { stop(); clearTimeout(timer); };
  }, [kind]);
  return (
    <>
      <Segmented label="Scope" value={kind} options={[{ id: 'wave', label: 'Light' }, { id: 'parade', label: 'RGB' }, { id: 'histogram', label: 'Levels' }, { id: 'vector', label: 'Colour' }]} onChange={setKind} />
      <canvas ref={canvas} key={kind === 'vector' ? 'v' : 'h'} className={kind === 'vector' ? 'scope round' : 'scope'} width={W} height={kind === 'vector' ? W : H} role="img" aria-label="Measured brightness and colour" />
    </>
  );
}
