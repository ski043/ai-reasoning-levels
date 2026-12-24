import type { AnimationRef, Animations, AnimationUnit } from '../model/types.ts';
import { clamp } from '../timeline/time.ts';
import { ease } from '../timeline/ease.ts';

/**
 * Movement presets for clips, titles and shapes. A preset describes how far an
 * element is away from its resting place; the renderer only ever sees the sum.
 */
export interface Motion {
  /** Offset in parts of the picture's width and height. */
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  /** Blur radius in parts of the picture's height. */
  blur: number;
  /** Part of the element that is cut away on each side, 0..1. */
  cutL: number;
  cutT: number;
  cutR: number;
  cutB: number;
  /** Moves the content inside its own box (used for masked reveals). */
  slideY: number;
  /** Spreads letters apart around the centre. */
  spread: number;
}

export const REST: Readonly<Motion> = Object.freeze({
  dx: 0, dy: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, blur: 0,
  cutL: 0, cutT: 0, cutR: 0, cutB: 0, slideY: 0, spread: 0,
});

type Partialize = Partial<Motion>;

interface EntrancePreset {
  label: string;
  /** p runs from 0 (away) to 1 (at rest) without easing. */
  at: (p: number, seed: number) => Partialize;
  text?: 'only' | 'also' | 'never';
}

const out = (p: number) => ease('out', p);
const hash = (n: number): number => {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
};

export const ENTRANCES: Record<string, EntrancePreset> = {
  fade: { label: 'Fade', text: 'also', at: (p) => ({ opacity: p }) },
  rise: { label: 'Rise', text: 'also', at: (p) => ({ dy: (1 - out(p)) * 0.07, opacity: clamp(p * 1.6, 0, 1) }) },
  drop: { label: 'Drop', text: 'also', at: (p) => ({ dy: -(1 - out(p)) * 0.07, opacity: clamp(p * 1.6, 0, 1) }) },
  driftRight: { label: 'Drift right', text: 'also', at: (p) => ({ dx: -(1 - out(p)) * 0.05, opacity: clamp(p * 1.6, 0, 1) }) },
  driftLeft: { label: 'Drift left', text: 'also', at: (p) => ({ dx: (1 - out(p)) * 0.05, opacity: clamp(p * 1.6, 0, 1) }) },
  slideRight: { label: 'Slide from left', text: 'also', at: (p) => ({ dx: -(1 - out(p)) * 1.1 }) },
  slideLeft: { label: 'Slide from right', text: 'also', at: (p) => ({ dx: (1 - out(p)) * 1.1 }) },
  slideUp: { label: 'Slide from below', text: 'also', at: (p) => ({ dy: (1 - out(p)) * 1.1 }) },
  slideDown: { label: 'Slide from above', text: 'also', at: (p) => ({ dy: -(1 - out(p)) * 1.1 }) },
  zoomIn: { label: 'Zoom in', text: 'also', at: (p) => { const s = 0.55 + 0.45 * out(p); return { scaleX: s, scaleY: s, opacity: clamp(p * 1.8, 0, 1) }; } },
  zoomOut: { label: 'Zoom out', text: 'also', at: (p) => { const s = 1.6 - 0.6 * out(p); return { scaleX: s, scaleY: s, opacity: clamp(p * 1.8, 0, 1) }; } },
  pop: { label: 'Pop', text: 'also', at: (p) => { const s = Math.max(0, ease('back', p)); return { scaleX: s, scaleY: s, opacity: clamp(p * 5, 0, 1) }; } },
  bounce: { label: 'Bounce', text: 'also', at: (p) => ({ dy: -(1 - ease('bounce', p)) * 0.22, opacity: clamp(p * 4, 0, 1) }) },
  spin: { label: 'Spin', text: 'also', at: (p) => { const e = out(p); return { rotation: (1 - e) * -200, scaleX: 0.2 + 0.8 * e, scaleY: 0.2 + 0.8 * e, opacity: clamp(p * 2, 0, 1) }; } },
  swing: { label: 'Swing', text: 'also', at: (p) => ({ rotation: Math.cos(p * Math.PI * 3.5) * (1 - p) ** 2 * 22, opacity: clamp(p * 4, 0, 1) }) },
  flip: { label: 'Flip', text: 'also', at: (p) => ({ scaleX: Math.max(0.001, Math.sin((out(p) * Math.PI) / 2)), opacity: clamp(p * 3, 0, 1) }) },
  stretch: { label: 'Stretch', text: 'also', at: (p) => { const e = out(p); return { scaleX: 2.4 - 1.4 * e, scaleY: 0.25 + 0.75 * e, opacity: clamp(p * 2, 0, 1) }; } },
  blur: { label: 'Focus', text: 'also', at: (p) => ({ blur: (1 - out(p)) * 0.045, opacity: clamp(p * 1.4, 0, 1) }) },
  wipeRight: { label: 'Wipe right', text: 'also', at: (p) => ({ cutR: 1 - ease('inOut', p) }) },
  wipeLeft: { label: 'Wipe left', text: 'also', at: (p) => ({ cutL: 1 - ease('inOut', p) }) },
  wipeUp: { label: 'Wipe up', text: 'also', at: (p) => ({ cutT: 1 - ease('inOut', p) }) },
  wipeDown: { label: 'Wipe down', text: 'also', at: (p) => ({ cutB: 1 - ease('inOut', p) }) },
  glitch: {
    label: 'Glitch', text: 'also',
    at: (p, seed) => {
      const step = Math.floor(p * 9);
      const on = hash(step * 7 + seed) > 0.25 + (1 - p) * 0.2 || p > 0.92;
      return { dx: p > 0.92 ? 0 : (hash(step * 13 + seed) - 0.5) * 0.06 * (1 - p), dy: p > 0.92 ? 0 : (hash(step * 17 + seed) - 0.5) * 0.02, opacity: on ? 1 : 0 };
    },
  },
  type: { label: 'Typewriter', text: 'only', at: (p) => ({ opacity: p > 0 ? 1 : 0 }) },
  reveal: { label: 'Reveal', text: 'only', at: (p) => ({ slideY: 1 - out(p) }) },
  spread: { label: 'Tracking', text: 'only', at: (p) => ({ spread: (1 - out(p)) * 0.55, opacity: clamp(p * 1.5, 0, 1) }) },
};

interface LoopPreset {
  label: string;
  /** t in seconds, q = part of the element's life that has passed. */
  at: (t: number, q: number, amount: number, unit: number) => Partialize;
  /** Set for slow moves that span the whole clip. */
  slow?: boolean;
  text?: 'only' | 'also' | 'never';
}

export const LOOPS: Record<string, LoopPreset> = {
  zoomSlowIn: { label: 'Slow zoom in', slow: true, text: 'also', at: (_t, q, a) => { const s = 1 + 0.25 * a * q; return { scaleX: s, scaleY: s }; } },
  zoomSlowOut: { label: 'Slow zoom out', slow: true, text: 'also', at: (_t, q, a) => { const s = 1 + 0.25 * a * (1 - q); return { scaleX: s, scaleY: s }; } },
  panLeft: { label: 'Pan left', slow: true, text: 'never', at: (_t, q, a) => { const s = 1 + 0.2 * a; return { scaleX: s, scaleY: s, dx: (0.5 - q) * 0.2 * a }; } },
  panRight: { label: 'Pan right', slow: true, text: 'never', at: (_t, q, a) => { const s = 1 + 0.2 * a; return { scaleX: s, scaleY: s, dx: (q - 0.5) * 0.2 * a }; } },
  panUp: { label: 'Pan up', slow: true, text: 'never', at: (_t, q, a) => { const s = 1 + 0.2 * a; return { scaleX: s, scaleY: s, dy: (0.5 - q) * 0.2 * a }; } },
  panDown: { label: 'Pan down', slow: true, text: 'never', at: (_t, q, a) => { const s = 1 + 0.2 * a; return { scaleX: s, scaleY: s, dy: (q - 0.5) * 0.2 * a }; } },
  pulse: { label: 'Pulse', text: 'also', at: (t, _q, a) => { const s = 1 + 0.08 * a * (0.5 - 0.5 * Math.cos(t * Math.PI * 2)); return { scaleX: s, scaleY: s }; } },
  heartbeat: {
    label: 'Heartbeat', text: 'also',
    at: (t, _q, a) => { const x = t % 1.1; const beat = Math.exp(-((x - 0.12) ** 2) / 0.003) + 0.7 * Math.exp(-((x - 0.36) ** 2) / 0.004); const s = 1 + 0.16 * a * beat; return { scaleX: s, scaleY: s }; },
  },
  float: { label: 'Float', text: 'also', at: (t, _q, a) => ({ dy: Math.sin(t * Math.PI * 0.9) * 0.018 * a, rotation: Math.sin(t * Math.PI * 0.55) * 1.4 * a }) },
  wobble: { label: 'Wobble', text: 'also', at: (t, _q, a) => ({ rotation: Math.sin(t * Math.PI * 2.6) * 5 * a }) },
  sway: { label: 'Sway', text: 'also', at: (t, _q, a) => ({ dx: Math.sin(t * Math.PI * 1.1) * 0.02 * a }) },
  shake: {
    label: 'Shake', text: 'also',
    at: (t, _q, a) => { const k = Math.floor(t * 24); return { dx: (hash(k * 3 + 1) - 0.5) * 0.024 * a, dy: (hash(k * 3 + 2) - 0.5) * 0.034 * a, rotation: (hash(k * 3 + 3) - 0.5) * 2.4 * a }; },
  },
  spinLoop: { label: 'Rotate', text: 'also', at: (t, _q, a) => ({ rotation: t * 90 * a }) },
  blink: { label: 'Blink', text: 'also', at: (t) => ({ opacity: t % 1 < 0.6 ? 1 : 0 }) },
  wave: { label: 'Wave', text: 'only', at: (t, _q, a, unit) => ({ dy: Math.sin(t * Math.PI * 2 - unit * 0.55) * 0.014 * a }) },
};

/** Share of a unit's own duration after which the next unit starts. */
const STAGGER: Record<AnimationUnit, number> = { block: 0, line: 0.45, word: 0.35, char: 0.18 };

function staggered(p: number, index: number, count: number, by: AnimationUnit, type: string): number {
  if (by === 'block' || count <= 1) return p;
  if (type === 'type') return p * count > index ? 1 : 0;
  const s = STAGGER[by];
  const own = 1 / (1 + s * (count - 1));
  return clamp((p - index * s * own) / own, 0, 1);
}

export interface MotionInput {
  anim: Animations | undefined;
  /** Seconds since the start, and until the end of the element. */
  local: number;
  length: number;
  index?: number;
  count?: number;
}

export const unitOf = (anim: Animations | undefined): AnimationUnit => {
  const rank: AnimationUnit[] = ['block', 'line', 'word', 'char'];
  const wants = (ref: AnimationRef | undefined, fallback: AnimationUnit): number => (ref ? rank.indexOf(ref.by ?? fallback) : 0);
  const forType = (ref: AnimationRef | undefined): AnimationUnit =>
    ref && (ref.type === 'type' || ref.type === 'spread' || ref.type === 'wave') ? 'char' : 'block';
  return rank[Math.max(wants(anim?.in, forType(anim?.in)), wants(anim?.out, forType(anim?.out)), wants(anim?.loop, forType(anim?.loop)), 0)];
};

function add(target: Motion, part: Partialize): void {
  target.dx += part.dx ?? 0;
  target.dy += part.dy ?? 0;
  target.scaleX *= part.scaleX ?? 1;
  target.scaleY *= part.scaleY ?? 1;
  target.rotation += part.rotation ?? 0;
  target.opacity *= part.opacity ?? 1;
  target.blur = Math.max(target.blur, part.blur ?? 0);
  target.cutL = Math.max(target.cutL, part.cutL ?? 0);
  target.cutT = Math.max(target.cutT, part.cutT ?? 0);
  target.cutR = Math.max(target.cutR, part.cutR ?? 0);
  target.cutB = Math.max(target.cutB, part.cutB ?? 0);
  target.slideY += part.slideY ?? 0;
  target.spread += part.spread ?? 0;
}

/** Everything the animations add at this moment. Null means: at rest. */
export function motionAt({ anim, local, length, index = 0, count = 1 }: MotionInput): Motion | null {
  if (!anim || (!anim.in && !anim.out && !anim.loop)) return null;
  const motion: Motion = { ...REST };
  // Entrance and exit never overlap; together they take at most the whole length.
  let inTime = anim.in ? Math.max(0, anim.in.duration) : 0;
  let outTime = anim.out ? Math.max(0, anim.out.duration) : 0;
  if (inTime + outTime > length) {
    const shrink = length / (inTime + outTime);
    inTime *= shrink;
    outTime *= shrink;
  }
  if (anim.in && inTime > 0 && local < inTime) {
    const preset = ENTRANCES[anim.in.type];
    if (preset) add(motion, preset.at(staggered(clamp(local / inTime, 0, 1), index, count, anim.in.by ?? defaultUnit(anim.in.type), anim.in.type), index));
  }
  const left = length - local;
  if (anim.out && outTime > 0 && left < outTime) {
    const preset = ENTRANCES[anim.out.type];
    if (preset) add(motion, mirrored(anim.out.type, preset.at(staggered(clamp(left / outTime, 0, 1), index, count, anim.out.by ?? defaultUnit(anim.out.type), anim.out.type), index)));
  }
  if (anim.loop) {
    const preset = LOOPS[anim.loop.type];
    if (preset) add(motion, preset.at(local, length > 0 ? clamp(local / length, 0, 1) : 0, anim.loop.amount ?? 1, index));
  }
  return motion;
}

const defaultUnit = (type: string): AnimationUnit => (type === 'type' || type === 'spread' || type === 'wave' ? 'char' : 'block');

/** Exits continue in the direction of travel instead of going back. */
function mirrored(type: string, part: Partialize): Partialize {
  if (/^(slide|drift)/.test(type)) return { ...part, dx: -(part.dx ?? 0), dy: -(part.dy ?? 0) };
  if (type === 'wipeRight') return { cutL: part.cutR };
  if (type === 'wipeLeft') return { cutR: part.cutL };
  if (type === 'wipeUp') return { cutB: part.cutT };
  if (type === 'wipeDown') return { cutT: part.cutB };
  if (type === 'reveal') return { slideY: -(part.slideY ?? 0) };
  return part;
}

/** Largest zoom an animation adds, used to decode with enough detail. */
export function peakScale(anim: Animations | undefined): number {
  if (!anim?.loop) return 1;
  const slow = LOOPS[anim.loop.type]?.slow;
  return slow ? 1 + 0.25 * (anim.loop.amount ?? 1) : 1.1;
}
