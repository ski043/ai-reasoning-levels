/** Entrance, exit and camera-move presets. */
import type { Anim } from './types.ts';
import { clamp, easeValue } from './timeline.ts';

export interface AnimState {
  alpha: number;
  dx: number; // part of frame width
  dy: number; // part of frame height
  scale: number;
  rotation: number; // degrees
  blur: number; // part of frame height
  reveal: number; // 0..1 of characters (typewriter)
  words: number; // 0..1 progress for word-by-word
  wipe: number; // 0..1 visible from the left
}

export const IDLE: AnimState = { alpha: 1, dx: 0, dy: 0, scale: 1, rotation: 0, blur: 0, reveal: 1, words: 1, wipe: 1 };

export const ANIMS = [
  { id: 'fade', label: 'Fade' },
  { id: 'pop', label: 'Pop' },
  { id: 'rise', label: 'Rise' },
  { id: 'drop', label: 'Drop' },
  { id: 'slideLeft', label: 'Slide from right' },
  { id: 'slideRight', label: 'Slide from left' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'spin', label: 'Spin' },
  { id: 'blur', label: 'Focus' },
  { id: 'wipe', label: 'Wipe' },
  { id: 'typewriter', label: 'Typewriter', textOnly: true },
  { id: 'words', label: 'Word by word', textOnly: true },
];

export const MOTIONS = [
  { id: 'zoomIn', label: 'Slow zoom in' },
  { id: 'zoomOut', label: 'Slow zoom out' },
  { id: 'panLeft', label: 'Pan left' },
  { id: 'panRight', label: 'Pan right' },
  { id: 'panUp', label: 'Pan up' },
  { id: 'panDown', label: 'Pan down' },
  { id: 'punch', label: 'Punch in' },
  { id: 'shake', label: 'Handheld shake' },
];

/** p is 0 when fully hidden and 1 when fully shown. */
function preset(type: string, p: number, s: AnimState): void {
  const e = easeValue(p, 'out');
  const fade = clamp(p * 2.2, 0, 1);
  switch (type) {
    case 'fade': s.alpha *= p; break;
    case 'pop': s.alpha *= fade; s.scale *= 0.4 + 0.6 * easeValue(p, 'back'); break;
    case 'rise': s.alpha *= fade; s.dy += 0.12 * (1 - e); break;
    case 'drop': s.alpha *= fade; s.dy -= 0.12 * (1 - e); break;
    case 'slideLeft': s.alpha *= fade; s.dx += 0.6 * (1 - e); break;
    case 'slideRight': s.alpha *= fade; s.dx -= 0.6 * (1 - e); break;
    case 'zoom': s.alpha *= p; s.scale *= 1 + 0.6 * (1 - e); break;
    case 'spin': s.alpha *= fade; s.rotation -= 160 * (1 - e); s.scale *= Math.max(0.01, e); break;
    case 'blur': s.alpha *= p; s.blur += 0.04 * (1 - e); break;
    case 'wipe': s.wipe *= e; break;
    case 'typewriter': s.reveal *= p; break;
    case 'words': s.words *= p; break;
  }
}

export function animState(animIn: Anim | null | undefined, animOut: Anim | null | undefined, local: number, length: number): AnimState {
  if (!animIn && !animOut) return IDLE;
  const s = { ...IDLE };
  if (animIn && animIn.duration > 0) {
    const d = Math.min(animIn.duration, length);
    if (local < d) preset(animIn.type, clamp(local / d, 0, 1), s);
  }
  if (animOut && animOut.duration > 0) {
    const d = Math.min(animOut.duration, length);
    if (local > length - d) preset(animOut.type, clamp((length - local) / d, 0, 1), s);
  }
  return s;
}

export function motionState(motion: string | undefined, local: number, length: number): { scale: number; dx: number; dy: number; rotation: number } {
  const out = { scale: 1, dx: 0, dy: 0, rotation: 0 };
  if (!motion) return out;
  const p = clamp(length > 0 ? local / length : 0, 0, 1);
  switch (motion) {
    case 'zoomIn': out.scale = 1 + 0.18 * p; break;
    case 'zoomOut': out.scale = 1.18 - 0.18 * p; break;
    case 'panLeft': out.scale = 1.16; out.dx = 0.07 * (1 - 2 * p); break;
    case 'panRight': out.scale = 1.16; out.dx = -0.07 * (1 - 2 * p); break;
    case 'panUp': out.scale = 1.16; out.dy = 0.07 * (1 - 2 * p); break;
    case 'panDown': out.scale = 1.16; out.dy = -0.07 * (1 - 2 * p); break;
    case 'punch': out.scale = 1 + 0.2 * easeValue(local / 0.25, 'out'); break;
    case 'shake':
      out.scale = 1.06;
      out.dx = 0.008 * Math.sin(local * 13.1) + 0.005 * Math.sin(local * 29.7);
      out.dy = 0.008 * Math.cos(local * 11.3) + 0.005 * Math.sin(local * 23.9);
      out.rotation = 0.35 * Math.sin(local * 7.7);
      break;
  }
  return out;
}
