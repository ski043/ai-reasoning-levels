// A quiet picture in place of a file that is gone or cannot be read.
import type { Picture } from '@shared/render/index';

const made = new Map<string, Picture>();
const LONG = 1280;

const token = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** In the shape of the file it stands for. */
export function placeholder(title: string, detail: string, size: { width: number; height: number }): Picture {
  const k = LONG / Math.max(size.width, size.height), w = Math.max(16, Math.round(size.width * k)), h = Math.max(16, Math.round(size.height * k));
  const key = `${title}\n${detail}\n${w}x${h}`, hit = made.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d')!, unit = Math.min(w, h) / 20, room = w - 2 * unit;
  c.fillStyle = token('--raised', '#1f2322');
  c.fillRect(0, 0, w, h);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const line = (text: string, y: number, font: string, colour: string) => { c.font = font; c.fillStyle = colour; c.fillText(text, w / 2, y, room); };
  const family = token('--font-ui', 'sans-serif');
  line(title, h / 2 - 0.7 * unit, `600 ${unit}px ${family}`, token('--ink-2', '#a5aca6'));
  line(detail, h / 2 + 0.8 * unit, `450 ${0.8 * unit}px ${family}`, token('--ink-3', '#8a928c'));
  const picture: Picture = { image: canvas, width: w, height: h };
  if (made.size > 30) made.clear();
  made.set(key, picture);
  return picture;
}
