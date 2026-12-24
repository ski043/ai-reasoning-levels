// Scopes measure the picture in the viewer: eyes get used to a tint or a dark picture, a scope does not.
import { useEffect, useRef } from 'react';
import { player } from '../../engine/player';
import { useEditor } from '../../state/store';
import { Segmented, stored } from '../../ui';
import { samplePicture } from '../../viewer/picture';
import { colourPlace, histogram, light, topOf, vectorscope, waveform, type Histogram, type Plot } from '../model/scopes';
import { Part } from '../parts/Part';
import { Block } from '../parts/rows';
import css from './Scopes.module.css';

type Kind = 'histogram' | 'waveform' | 'vectorscope';
const KINDS: { value: Kind; label: string }[] = [{ value: 'histogram', label: 'Histogram' }, { value: 'waveform', label: 'Waveform' }, { value: 'vectorscope', label: 'Vectorscope' }];
const HINTS: Record<Kind, string> = {
  histogram: 'How much of the picture is dark (left) and bright (right). Hills pressed against an edge mean lost detail.',
  waveform: 'The picture from left to right, dark at the bottom and bright at the top. Where red, green and blue lie on each other, the colour is neutral.',
  vectorscope: 'Which colours are in the picture, and how strong. Skin of any tone should lie along the slanted line.',
};
const shownKind = stored<Kind>('inspector.scope', 'histogram');

/** Pixels across the picture that are looked at, and how often while it changes. */
const SAMPLE = 240, EVERY = 100;

export function ScopesPart() {
  const kind = shownKind.use();
  return (
    <Part id="scopes" title="Scopes" defaultOpen={false} hint={HINTS[kind]}>
      <Block><Segmented<Kind> wide label="Scope" value={kind} options={KINDS} onChange={shownKind.set} /></Block>
      <Scope key={kind} kind={kind} />
    </Part>
  );
}

function Scope({ kind }: { kind: Kind }) {
  const canvas = useRef<HTMLCanvasElement>(null), says = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    let timer = 0, gone = false;
    const draw = () => {
      const picture = samplePicture(SAMPLE), text = canvas.current && picture && paint(canvas.current, kind, picture);
      if (text && says.current && says.current.textContent !== text) says.current.textContent = text;
    };
    // At most ten times a second, and once more when the picture is as exact as it gets.
    const soon = () => { timer ||= window.setTimeout(() => { timer = 0; draw(); if (!player.state.playing) void player.settled().then(() => { if (!gone) draw(); }); }, EVERY); };
    draw();
    soon();
    const size = new ResizeObserver(draw), off = [player.subscribe(soon), useEditor.subscribe(soon)];
    size.observe(canvas.current!);
    return () => { gone = true; clearTimeout(timer); size.disconnect(); off.forEach((stop) => stop()); };
  }, [kind]);
  return (
    <div className={css.wrap}>
      <canvas ref={canvas} className={css.scope} data-kind={kind} role="img" aria-label={`${KINDS.find((k) => k.value === kind)!.label} of the picture`} />
      <p ref={says} className={css.says} />
    </div>
  );
}

const percent = (v: number) => (v * 100).toFixed(v >= 0.1 ? 0 : 1).replace(/\.0$/, '');

/** Draws one scope and says in words what counts most. */
function paint(canvas: HTMLCanvasElement, kind: Kind, picture: ImageData): string {
  const ratio = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight, c = canvas.getContext('2d');
  if (!c || !w || !h) return '';
  const W = Math.round(w * ratio), H = Math.round(h * ratio);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, w, h);
  const style = getComputedStyle(canvas), line = style.getPropertyValue('--line-strong'), counts = histogram(picture.data);
  if (kind === 'histogram') drawHistogram(c, w, h, counts, line);
  else if (kind === 'waveform') {
    rows(c, w, h, line);
    glow(c, waveform(picture.data, picture.width), picture.height / 7, 1, 1, w - 2, h - 2);
  } else drawVectorscope(c, w, h, picture, line, style.getPropertyValue('--ink-3'));
  if (counts.black < 0.0005 && counts.white < 0.0005) return 'Nothing is completely black or white';
  return `Completely black ${percent(counts.black)} %, completely white ${percent(counts.white)} %`;
}

function rows(c: CanvasRenderingContext2D, w: number, h: number, color: string): void {
  c.fillStyle = color;
  for (const at of [0.25, 0.5, 0.75]) c.fillRect(1, Math.round(at * h), w - 2, 0.5);
}

const LIGHTS = ['rgb(224, 72, 64)', 'rgb(64, 176, 72)', 'rgb(72, 104, 232)'];
function drawHistogram(c: CanvasRenderingContext2D, w: number, h: number, counts: Histogram, line: string): void {
  c.fillStyle = line;
  for (const at of [0.25, 0.5, 0.75]) c.fillRect(Math.round(at * w), 1, 0.5, h - 2);
  const top = topOf(counts), high = h - 6;
  c.save();
  // Light of all three colours makes white, as on a screen.
  c.globalCompositeOperation = 'lighter';
  [counts.r, counts.g, counts.b].forEach((list, i) => {
    c.beginPath();
    c.moveTo(1, h - 1);
    for (let v = 0; v < 256; v++) {
      const around = (list[Math.max(0, v - 1)] + list[v] + list[Math.min(255, v + 1)]) / 3;
      c.lineTo(1 + (v / 255) * (w - 2), h - 1 - Math.min(1, around / top) * high);
    }
    c.lineTo(w - 1, h - 1);
    c.fillStyle = LIGHTS[i];
    c.fill();
  });
  c.restore();
}

let buffer: HTMLCanvasElement | null = null;
function glow(c: CanvasRenderingContext2D, plot: Plot, full: number, x: number, y: number, w: number, h: number): void {
  buffer ??= document.createElement('canvas');
  buffer.width = plot.width; buffer.height = plot.height;
  buffer.getContext('2d')!.putImageData(light(plot, full), 0, 0);
  c.imageSmoothingQuality = 'high';
  c.drawImage(buffer, x, y, w, h);
}

const TARGETS: [string, number, number, number][] = [['R', 191, 0, 0], ['Yl', 191, 191, 0], ['G', 0, 191, 0], ['Cy', 0, 191, 191], ['B', 0, 0, 191], ['Mg', 191, 0, 191]];
/** Room around the circle for the names of the colours. */
const NAMES = 15;
function drawVectorscope(c: CanvasRenderingContext2D, w: number, h: number, picture: ImageData, line: string, ink: string): void {
  const r = h / 2 - NAMES, cx = w / 2, cy = h / 2;
  c.strokeStyle = line;
  c.lineWidth = 1;
  c.beginPath();
  c.arc(cx, cy, r, 0, 2 * Math.PI);
  c.moveTo(cx - r, cy); c.lineTo(cx + r, cy); c.moveTo(cx, cy - r); c.lineTo(cx, cy + r);
  c.stroke();
  // Blood gives skin of every tone the same hue.
  const [sx, sy] = colourPlace(222, 172, 140), k = r / Math.hypot(sx, sy);
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + sx * k, cy - sy * k);
  c.strokeStyle = ink;
  c.stroke();
  glow(c, vectorscope(picture.data), 3, cx - r, cy - r, 2 * r, 2 * r);
  c.font = `10px ${getComputedStyle(document.documentElement).getPropertyValue('--font-ui')}`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = ink;
  for (const [name, ...rgb] of TARGETS) {
    const [x, y] = colourPlace(...rgb), out = (r + 8) / Math.hypot(x, y);
    c.strokeRect(Math.round(cx + x * r) - 2.5, Math.round(cy - y * r) - 2.5, 5, 5);
    c.fillText(name, cx + x * out, cy - y * out);
  }
}
