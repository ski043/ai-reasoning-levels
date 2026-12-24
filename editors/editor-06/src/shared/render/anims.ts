// Entrances, exits and loops for pictures, shapes and text. Each is a small function from progress to a change in
// placement; the compositor and the title renderer apply it.
import type { Anim } from '../types';
import { ease } from '../timing';
import { clamp, easeIn, easeOut, glide, lerp, random, wander } from './draw';

export interface AnimInfo {
  id: string; name: string; category: 'in' | 'out' | 'loop';
  /** Suggested length in seconds. */
  duration: number;
  /** A loop that runs once from the start of the item to its end: its `duration` changes nothing. */
  whole?: true;
  /** Only does something for shapes, whose lines it draws. */
  shapes?: true;
}

// ---------------------------------------------------------------- pictures

/** Changes to an item's placement. Distances are parts of the picture's width and height. */
export interface PictureMotion {
  dx: number; dy: number; scale: number; stretchX: number; stretchY: number; rotation: number;
  /** 0..1 */ opacity: number;
  /** Part of the picture height. */ blur: number;
  /** Visible part of the item's box, as fractions. */
  reveal: { x0: number; y0: number; x1: number; y1: number } | null;
  /** Visible circle: 1 covers the whole box. */
  iris: number | null;
  /** How much of a drawn line is there. */
  draw: number;
}
export const still = (): PictureMotion => ({ dx: 0, dy: 0, scale: 1, stretchX: 1, stretchY: 1, rotation: 0, opacity: 1, blur: 0, reveal: null, iris: null, draw: 1 });

/** What an entrance needs to know about the item, all as parts of the picture. */
interface Room { x: number; y: number; w: number; h: number }
type PictureFn = (p: number, room: Room) => Partial<PictureMotion>;
interface PictureDef { id: string; name: string; out?: string; duration: number; shapes?: true; at: PictureFn }

/** Distance to just outside the picture on each side. */
const outside = { left: (r: Room) => -(r.x + r.w / 2), right: (r: Room) => 1 - r.x + r.w / 2, top: (r: Room) => -(r.y + r.h / 2), bottom: (r: Room) => 1 - r.y + r.h / 2 };
const appear = (p: number, by = 0.5) => clamp(p / by);

// `p` runs from 0 (not there) to 1 (in place). Exits play the same thing backwards.
const pictureInOut: PictureDef[] = [
  { id: 'fade', name: 'Fade', duration: 0.5, at: (p) => ({ opacity: p }) },
  { id: 'rise', name: 'Rise', out: 'Sink', duration: 0.6, at: (p) => ({ opacity: appear(p, 0.6), dy: 0.07 * (1 - easeOut(p)) }) },
  { id: 'zoom-in', name: 'Grow', out: 'Shrink', duration: 0.5, at: (p) => ({ opacity: appear(p), scale: lerp(0.82, 1, easeOut(p)) }) },
  { id: 'zoom-out', name: 'Settle', out: 'Come closer', duration: 0.6, at: (p) => ({ opacity: appear(p), scale: lerp(1.22, 1, easeOut(p)) }) },
  { id: 'pop', name: 'Pop', duration: 0.45, at: (p) => ({ opacity: appear(p, 0.25), scale: Math.max(0.001, ease('backOut', p)) }) },
  { id: 'bounce', name: 'Drop and bounce', out: 'Bounce up', duration: 0.9, at: (p, r) => ({ dy: outside.top(r) * (1 - ease('bounceOut', p)) }) },
  { id: 'slide-left', name: 'From the left', out: 'To the left', duration: 0.6, at: (p, r) => ({ dx: outside.left(r) * (1 - easeOut(p, 4)) }) },
  { id: 'slide-right', name: 'From the right', out: 'To the right', duration: 0.6, at: (p, r) => ({ dx: outside.right(r) * (1 - easeOut(p, 4)) }) },
  { id: 'slide-up', name: 'From below', out: 'To the bottom', duration: 0.6, at: (p, r) => ({ dy: outside.bottom(r) * (1 - easeOut(p, 4)) }) },
  { id: 'slide-down', name: 'From above', out: 'To the top', duration: 0.6, at: (p, r) => ({ dy: outside.top(r) * (1 - easeOut(p, 4)) }) },
  { id: 'wipe-right', name: 'Wipe right', duration: 0.6, at: (p) => ({ reveal: { x0: 0, y0: 0, x1: glide(p), y1: 1 } }) },
  { id: 'wipe-left', name: 'Wipe left', duration: 0.6, at: (p) => ({ reveal: { x0: 1 - glide(p), y0: 0, x1: 1, y1: 1 } }) },
  { id: 'wipe-up', name: 'Wipe up', duration: 0.6, at: (p) => ({ reveal: { x0: 0, y0: 1 - glide(p), x1: 1, y1: 1 } }) },
  { id: 'open', name: 'Open from the middle', out: 'Close to the middle', duration: 0.6, at: (p) => ({ reveal: { x0: 0.5 - glide(p) / 2, y0: 0, x1: 0.5 + glide(p) / 2, y1: 1 } }) },
  { id: 'iris', name: 'Circle', duration: 0.7, at: (p) => ({ iris: glide(p) }) },
  { id: 'draw', name: 'Draw', out: 'Undraw', duration: 0.7, shapes: true, at: (p) => ({ draw: glide(p) }) },
  { id: 'spin', name: 'Spin', duration: 0.7, at: (p) => ({ opacity: appear(p, 0.4), rotation: -200 * (1 - easeOut(p)), scale: lerp(0.3, 1, easeOut(p)) }) },
  { id: 'swing', name: 'Swing', duration: 1, at: (p) => ({ opacity: appear(p, 0.25), rotation: 26 * (1 - p) ** 2 * Math.cos(p * 11) }) },
  { id: 'flip', name: 'Flip', duration: 0.6, at: (p) => ({ opacity: appear(p, 0.3), stretchX: Math.max(0.002, Math.sin((easeOut(p) * Math.PI) / 2)) }) },
  { id: 'blur', name: 'Focus', out: 'Defocus', duration: 0.6, at: (p) => ({ opacity: appear(p, 0.6), blur: 0.045 * (1 - easeOut(p, 2)), scale: lerp(1.06, 1, easeOut(p)) }) },
  { id: 'whip', name: 'Whip in', out: 'Whip out', duration: 0.45, at: (p, r) => ({ dx: outside.left(r) * (1 - ease('backOut', p)), rotation: -5 * (1 - easeOut(p)) }) },
  { id: 'stomp', name: 'Stomp', out: 'Fly off', duration: 0.4, at: (p) => ({ opacity: appear(p, 0.4), scale: lerp(2.4, 1, easeIn(p, 2)) }) },
];

/** `turns` counts cycles, `part` runs 0..1 over the whole item. */
type LoopFn = (turns: number, part: number) => Partial<PictureMotion>;
const wave = (t: number) => Math.sin(t * 2 * Math.PI);
const beat = (t: number) => { const f = t - Math.floor(t); return Math.exp(-((f - 0.12) ** 2) / 0.004) + 0.6 * Math.exp(-((f - 0.36) ** 2) / 0.005); };

/** How far a loop moves and turns an item at most: parts of the picture, and degrees. */
interface Reach { x?: number; y?: number; turn?: number }
interface PictureLoopDef { id: string; name: string; duration: number; whole?: true; reach?: Reach; at: LoopFn }
const pictureLoops: PictureLoopDef[] = [
  { id: 'slow-zoom-in', name: 'Slow zoom in', duration: 5, whole: true, at: (_, p) => ({ scale: 1 + 0.14 * p }) },
  { id: 'slow-zoom-out', name: 'Slow zoom out', duration: 5, whole: true, at: (_, p) => ({ scale: 1.14 - 0.14 * p }) },
  { id: 'pan-left', name: 'Slow pan left', duration: 5, whole: true, at: (_, p) => ({ scale: 1.14, dx: 0.065 - 0.13 * p }) },
  { id: 'pan-right', name: 'Slow pan right', duration: 5, whole: true, at: (_, p) => ({ scale: 1.14, dx: -0.065 + 0.13 * p }) },
  { id: 'pan-up', name: 'Slow pan up', duration: 5, whole: true, at: (_, p) => ({ scale: 1.14, dy: 0.065 - 0.13 * p }) },
  { id: 'pan-down', name: 'Slow pan down', duration: 5, whole: true, at: (_, p) => ({ scale: 1.14, dy: -0.065 + 0.13 * p }) },
  { id: 'pulse', name: 'Pulse', duration: 1.2, at: (t) => ({ scale: 1 + 0.045 * (0.5 - 0.5 * Math.cos(t * 2 * Math.PI)) }) },
  { id: 'heartbeat', name: 'Heartbeat', duration: 1, at: (t) => ({ scale: 1 + 0.08 * beat(t) }) },
  { id: 'float', name: 'Float', duration: 3, reach: { y: 0.012, turn: 0.8 }, at: (t) => ({ dy: 0.012 * wave(t), rotation: 0.8 * wave(t / 2 + 0.2) }) },
  { id: 'wiggle', name: 'Wiggle', duration: 0.6, reach: { turn: 3.2 }, at: (t) => ({ rotation: 3.2 * wave(t) }) },
  { id: 'swing', name: 'Swing', duration: 2, reach: { turn: 7 }, at: (t) => ({ rotation: 7 * wave(t) }) },
  { id: 'shake', name: 'Shake', duration: 0.1, reach: { x: 0.006, y: 0.008, turn: 0.7 }, at: (t) => ({ dx: 0.006 * wander(t, 1), dy: 0.008 * wander(t, 2), rotation: 0.7 * wander(t, 3) }) },
  { id: 'bounce', name: 'Bounce', duration: 0.9, reach: { y: 0.035 }, at: (t) => ({ dy: -0.035 * Math.abs(Math.sin(t * Math.PI)) }) },
  { id: 'spin', name: 'Spin', duration: 4, at: (t) => ({ rotation: 360 * t }) },
  { id: 'blink', name: 'Blink', duration: 1, at: (t) => ({ opacity: t - Math.floor(t) < 0.55 ? 1 : 0.12 }) },
];

type Def = Omit<AnimInfo, 'category'> & { out?: string };
const infos = (defs: Def[], loops: Def[]): AnimInfo[] => [
  ...defs.map(({ id, name, duration, shapes }): AnimInfo => ({ id, name, category: 'in', duration, ...(shapes && { shapes }) })),
  ...defs.map(({ id, name, out, duration, shapes }): AnimInfo => ({ id, name: out ?? name, category: 'out', duration, ...(shapes && { shapes }) })),
  ...loops.map(({ id, name, duration, whole }): AnimInfo => ({ id, name, category: 'loop', duration, ...(whole && { whole }) })),
];
/** The same id can be an entrance, an exit and a loop: look entries up by category and id. */
export const PICTURE_ANIMS: AnimInfo[] = infos(pictureInOut, pictureLoops);

const pictureById = new Map(pictureInOut.map((d) => [d.id, d.at]));
const pictureLoopById = new Map(pictureLoops.map((d) => [d.id, d]));

/** A picture without see-through parts, and how it lies in the frame. */
export interface Cover { /** Degrees. */ rotation: number; /** Width of the frame divided by its height. */ aspect: number }

/** Scale at which a box still covers the whole frame when it is moved by up to x, y and turned by up to `turn` degrees. */
function scaleToCover(r: Room, { rotation, aspect }: Cover, { x = 0, y = 0, turn = 0 }: Reach): number {
  const ex = Math.max(r.x, 1 - r.x) + x, ey = Math.max(r.y, 1 - r.y) + y;
  return Math.max(...[rotation - turn, rotation + turn].map((degrees) => {
    const a = (degrees * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    return Math.max((ex * c + (ey * s) / aspect) / (r.w / 2), (ey * c + ex * aspect * s) / (r.h / 2));
  }));
}

/** How much larger a loop makes an item that covers the frame, so that its edges stay outside. 1 for smaller items. */
export function loopZoom(type: string, room: Room, cover: Cover | null): number {
  const reach = pictureLoopById.get(type)?.reach;
  if (!reach || !cover || room.w <= 0 || room.h <= 0) return 1;
  // Fades out over the next tenth of size, so that nothing jumps when keyframes make the item smaller.
  const part = clamp(1 - (scaleToCover(room, cover, {}) - 1.002) * 10);
  return part > 0 ? 1 + part * (Math.max(1, scaleToCover(room, cover, reach)) - 1) : 1;
}

interface Animated { animIn?: Anim; animOut?: Anim; animLoop?: { type: string; duration: number } }
export interface AnimTime { local: number; len: number; /** Seconds per frame. */ step: number }

/** Progress of entrance and exit, 1 = in place. Both are shortened when they do not fit together. */
function inOutProgress(item: Animated, { local, len, step }: AnimTime): { enter: number; leave: number } {
  const a = Math.max(0, item.animIn?.duration ?? 0), b = Math.max(0, item.animOut?.duration ?? 0), fit = a + b > len ? len / (a + b) : 1;
  // The middle of the frame: an entrance never shows a frame with nothing, and an exit mirrors it.
  const t = local + step / 2;
  return { enter: a > 0 ? clamp(t / (a * fit)) : 1, leave: b > 0 ? clamp((len - t) / (b * fit)) : 1 };
}

function add(m: PictureMotion, c: Partial<PictureMotion>) {
  m.dx += c.dx ?? 0; m.dy += c.dy ?? 0; m.rotation += c.rotation ?? 0; m.blur += c.blur ?? 0;
  m.scale *= c.scale ?? 1; m.stretchX *= c.stretchX ?? 1; m.stretchY *= c.stretchY ?? 1; m.opacity *= c.opacity ?? 1; m.draw *= c.draw ?? 1;
  if (c.reveal) m.reveal = m.reveal ? { x0: Math.max(m.reveal.x0, c.reveal.x0), y0: Math.max(m.reveal.y0, c.reveal.y0), x1: Math.min(m.reveal.x1, c.reveal.x1), y1: Math.min(m.reveal.y1, c.reveal.y1) } : c.reveal;
  if (c.iris != null) m.iris = Math.min(m.iris ?? 1, c.iris);
}

/** Entrance, exit and loop of a picture or shape together. null when nothing moves. `cover`: the picture has no see-through parts. */
export function pictureMotion(item: Animated, time: AnimTime, room: Room, cover: Cover | null = null): PictureMotion | null {
  const { enter, leave } = inOutProgress(item, time);
  const m = still();
  let moved = false;
  const apply = (c: Partial<PictureMotion> | undefined) => { if (c) { add(m, c); moved = true; } };
  if (enter < 1) apply(pictureById.get(item.animIn!.type)?.(enter, room));
  if (leave < 1) apply(pictureById.get(item.animOut!.type)?.(leave, room));
  if (item.animLoop && item.animLoop.duration > 0) {
    apply(pictureLoopById.get(item.animLoop.type)?.at(time.local / item.animLoop.duration, clamp(time.local / Math.max(0.01, time.len))));
    m.scale *= loopZoom(item.animLoop.type, room, cover);
  }
  return moved ? m : null;
}

// ---------------------------------------------------------------- text

/** One moving piece of a title. */
export interface TextPiece {
  /** Position among the pieces, and how many there are. */
  i: number; n: number;
  /** Middle of the piece relative to the title's centre, in ems. */
  x: number; y: number;
  /** Half the width of the title, in ems. */
  half: number;
}
/** Changes to one piece. Distances and blur are in ems. */
export interface TextMotion {
  dx: number; dy: number; scale: number; stretchX: number; stretchY: number; rotation: number; opacity: number; blur: number;
  /** Turns the colour by this many degrees; only for loops. */
  hue: number;
}
const textStill = (): TextMotion => ({ dx: 0, dy: 0, scale: 1, stretchX: 1, stretchY: 1, rotation: 0, opacity: 1, blur: 0, hue: 0 });
export type TextUnit = 'block' | 'line' | 'word' | 'letter';

export interface TextAnimDef {
  id: string; name: string; out?: string; duration: number;
  unit: TextUnit;
  /** Part of the time over which the starts of the pieces are spread, 0..1. */
  spread: number;
  /** Pieces rise out of an invisible edge: each line is only shown inside its own height. */
  cut?: boolean;
  /** Show a blinking cursor after the last letter. */
  cursor?: boolean;
  /** Show the title from left to right up to the progress. */
  wipe?: boolean;
  at(p: number, piece: TextPiece): Partial<TextMotion>;
}

const textInOut: TextAnimDef[] = [
  { id: 'fade', name: 'Fade', duration: 0.5, unit: 'block', spread: 0, at: (p) => ({ opacity: p }) },
  { id: 'rise', name: 'Rise', out: 'Sink', duration: 0.6, unit: 'block', spread: 0, at: (p) => ({ opacity: appear(p, 0.6), dy: 0.6 * (1 - easeOut(p)) }) },
  { id: 'lines-up', name: 'Lines from below', out: 'Lines sink away', duration: 0.8, unit: 'line', spread: 0.4, cut: true, at: (p) => ({ dy: 1.25 * (1 - easeOut(p, 4)) }) },
  { id: 'words-up', name: 'Words from below', out: 'Words sink away', duration: 0.9, unit: 'word', spread: 0.55, cut: true, at: (p) => ({ dy: 1.25 * (1 - easeOut(p, 4)) }) },
  { id: 'letters-up', name: 'Letters from below', out: 'Letters sink away', duration: 0.9, unit: 'letter', spread: 0.6, cut: true, at: (p) => ({ dy: 1.25 * (1 - easeOut(p, 4)) }) },
  { id: 'typewriter', name: 'Typewriter', out: 'Delete', duration: 1.2, unit: 'letter', spread: 1, at: (p) => ({ opacity: p > 0 ? 1 : 0 }) },
  { id: 'typewriter-cursor', name: 'Typewriter with cursor', out: 'Delete with cursor', duration: 1.4, unit: 'letter', spread: 1, cursor: true, at: (p) => ({ opacity: p > 0 ? 1 : 0 }) },
  { id: 'word-by-word', name: 'Word by word', duration: 0.9, unit: 'word', spread: 0.7, at: (p) => ({ opacity: easeOut(p, 2), dy: 0.18 * (1 - easeOut(p)) }) },
  { id: 'word-pop', name: 'Word pop', duration: 0.9, unit: 'word', spread: 0.65, at: (p) => ({ opacity: appear(p, 0.3), scale: lerp(0.4, 1, ease('backOut', p)) }) },
  { id: 'letter-pop', name: 'Letter pop', duration: 0.9, unit: 'letter', spread: 0.65, at: (p) => ({ opacity: appear(p, 0.3), scale: Math.max(0.001, ease('backOut', p)) }) },
  { id: 'letters-fade', name: 'Letters fade', duration: 0.9, unit: 'letter', spread: 0.6, at: (p) => ({ opacity: easeOut(p, 2) }) },
  { id: 'letters-drop', name: 'Letters drop', out: 'Letters bounce up', duration: 1.2, unit: 'letter', spread: 0.45, at: (p) => ({ opacity: appear(p, 0.15), dy: -1.6 * (1 - ease('bounceOut', p)) }) },
  { id: 'blur', name: 'Focus', out: 'Defocus', duration: 0.7, unit: 'block', spread: 0, at: (p) => ({ opacity: appear(p, 0.6), blur: 0.34 * (1 - easeOut(p, 2)), scale: lerp(1.08, 1, easeOut(p)) }) },
  { id: 'words-blur', name: 'Words into focus', out: 'Words out of focus', duration: 1, unit: 'word', spread: 0.6, at: (p) => ({ opacity: appear(p, 0.7), blur: 0.26 * (1 - easeOut(p, 2)), dy: 0.12 * (1 - easeOut(p)) }) },
  { id: 'spacing', name: 'Closing up', out: 'Spreading apart', duration: 0.9, unit: 'letter', spread: 0, at: (p, u) => ({ opacity: appear(p, 0.7), dx: u.x * 0.35 * (1 - easeOut(p)) }) },
  { id: 'zoom-in', name: 'Grow', out: 'Shrink', duration: 0.5, unit: 'block', spread: 0, at: (p) => ({ opacity: appear(p), scale: lerp(0.75, 1, easeOut(p)) }) },
  { id: 'pop', name: 'Pop', duration: 0.45, unit: 'block', spread: 0, at: (p) => ({ opacity: appear(p, 0.25), scale: Math.max(0.001, ease('backOut', p)) }) },
  { id: 'stomp', name: 'Stomp', out: 'Fly off', duration: 0.35, unit: 'block', spread: 0, at: (p) => ({ opacity: appear(p, 0.4), scale: lerp(2.6, 1, easeIn(p, 2)) }) },
  { id: 'slide-left', name: 'From the left', out: 'To the left', duration: 0.6, unit: 'block', spread: 0, at: (p) => ({ opacity: appear(p, 0.6), dx: -2.2 * (1 - easeOut(p, 4)) }) },
  { id: 'slide-right', name: 'From the right', out: 'To the right', duration: 0.6, unit: 'block', spread: 0, at: (p) => ({ opacity: appear(p, 0.6), dx: 2.2 * (1 - easeOut(p, 4)) }) },
  { id: 'wipe', name: 'Wipe', duration: 0.7, unit: 'block', spread: 0, wipe: true, at: () => ({}) },
  { id: 'letters-turn', name: 'Letters turn in', out: 'Letters turn away', duration: 0.9, unit: 'letter', spread: 0.55, at: (p) => ({ opacity: appear(p, 0.4), rotation: -90 * (1 - ease('backOut', p)), dy: 0.5 * (1 - easeOut(p)) }) },
  { id: 'words-flip', name: 'Words flip', duration: 0.9, unit: 'word', spread: 0.5, at: (p) => ({ opacity: appear(p, 0.3), stretchY: Math.max(0.001, ease('backOut', p)) }) },
  { id: 'scatter', name: 'Come together', out: 'Scatter', duration: 0.9, unit: 'letter', spread: 0.2, at: (p, u) => { const q = 1 - easeOut(p); return { opacity: appear(p, 0.6), dx: (random(u.i, 5) - 0.5) * 5 * q, dy: (random(u.i, 6) - 0.5) * 3.4 * q, rotation: (random(u.i, 7) - 0.5) * 160 * q }; } },
];

interface TextLoopDef { id: string; name: string; duration: number; unit: TextUnit; at(turns: number, piece: TextPiece): Partial<TextMotion> }
const textLoops: TextLoopDef[] = [
  { id: 'wave', name: 'Wave', duration: 1.4, unit: 'letter', at: (t, u) => ({ dy: -0.13 * wave(t - u.x * 0.12) }) },
  { id: 'bounce', name: 'Bouncing letters', duration: 0.9, unit: 'letter', at: (t, u) => ({ dy: -0.26 * Math.max(0, Math.sin((t - u.i * 0.09) * 2 * Math.PI)) }) },
  { id: 'pulse', name: 'Pulse', duration: 1.2, unit: 'block', at: (t) => ({ scale: 1 + 0.05 * (0.5 - 0.5 * Math.cos(t * 2 * Math.PI)) }) },
  { id: 'heartbeat', name: 'Heartbeat', duration: 1, unit: 'block', at: (t) => ({ scale: 1 + 0.1 * beat(t) }) },
  { id: 'float', name: 'Float', duration: 3, unit: 'block', at: (t) => ({ dy: 0.1 * wave(t), rotation: 0.8 * wave(t / 2 + 0.2) }) },
  { id: 'wiggle', name: 'Wiggle', duration: 0.7, unit: 'block', at: (t) => ({ rotation: 2.4 * wave(t) }) },
  { id: 'dance', name: 'Dancing letters', duration: 0.8, unit: 'letter', at: (t, u) => ({ rotation: 9 * wave(t + u.i * 0.37), dy: 0.05 * wave(t * 1 + u.i * 0.61) }) },
  { id: 'shake', name: 'Shake', duration: 0.08, unit: 'block', at: (t) => ({ dx: 0.05 * wander(t, 1), dy: 0.05 * wander(t, 2), rotation: 0.8 * wander(t, 3) }) },
  { id: 'jitter', name: 'Nervous letters', duration: 0.12, unit: 'letter', at: (t, u) => { const k = Math.floor(t); return { dx: (random(k, u.i) - 0.5) * 0.05, dy: (random(k, u.i + 99) - 0.5) * 0.07, rotation: (random(k, u.i + 199) - 0.5) * 5 }; } },
  { id: 'flicker', name: 'Neon flicker', duration: 2.4, unit: 'block', at: (t) => { const f = t - Math.floor(t), k = Math.floor(t * 40); return { opacity: f < 0.16 || (f > 0.62 && f < 0.68) ? 0.45 + 0.55 * random(k, 11) : 1 }; } },
  { id: 'rainbow', name: 'Rainbow', duration: 3, unit: 'letter', at: (t, u) => ({ hue: 360 * (t - u.x * 0.05) }) },
];

export const TEXT_ANIMS: AnimInfo[] = infos(textInOut, textLoops);
const textById = new Map(textInOut.map((d) => [d.id, d]));
const textLoopById = new Map(textLoops.map((d) => [d.id, d]));

/** One animation of a title: how it moves each piece of its own kind. */
export interface TextLayerMotion { unit: TextUnit; at(p: TextPiece): TextMotion }

export interface TitleMotion {
  layers: TextLayerMotion[];
  cut: boolean;
  /** Visible part of the title's width. */
  from: number; to: number;
  /** Part of the letters that has been typed; the cursor stands after it. */
  cursor: number | null;
  /** Progress for things around the text, such as its box. */
  around: number;
}

/** Everything that moves a title right now, or null. */
export function titleMotion(item: Animated, time: AnimTime): TitleMotion | null {
  const { enter, leave } = inOutProgress(item, time);
  const a = enter < 1 ? textById.get(item.animIn!.type) : undefined, b = leave < 1 ? textById.get(item.animOut!.type) : undefined;
  const loop = item.animLoop && item.animLoop.duration > 0 ? textLoopById.get(item.animLoop.type) : undefined;
  if (!a && !b && !loop) return null;
  const inOut = (d: TextAnimDef, p: number, leaving: boolean): TextLayerMotion => ({
    unit: d.unit,
    at(u) {
      // Typed letters come one by one; other pieces overlap, each with its own shorter run.
      const typed = d.spread === 1, order = typed ? u.i / u.n : u.n > 1 ? u.i / (u.n - 1) : 0;
      // The first piece to come is also the first to go, except when letters are deleted from the end.
      const late = leaving && !typed ? 1 - order : order;
      return { ...textStill(), ...d.at(typed ? (p > late ? 1 : 0) : clamp((p - late * d.spread) / (1 - d.spread)), u) };
    },
  });
  const layers: TextLayerMotion[] = [];
  if (a) layers.push(inOut(a, enter, false));
  if (b) layers.push(inOut(b, leave, true));
  if (loop) layers.push({ unit: loop.unit, at: (u) => ({ ...textStill(), ...loop.at(time.local / item.animLoop!.duration, u) }) });
  return {
    layers,
    cut: !!(a?.cut || b?.cut),
    from: b?.wipe ? 1 - glide(leave) : 0, to: a?.wipe ? glide(enter) : 1,
    cursor: a?.cursor ? enter : b?.cursor ? leave : null,
    around: Math.min(a ? easeOut(enter * 1.6) : 1, b ? easeOut(leave * 1.6) : 1),
  };
}
