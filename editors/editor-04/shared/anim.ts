import { backOut, clamp, ease, lerp } from './time.ts'
import type { Anim } from './types.ts'

/** What an animation does to an item at one moment. Lengths are in parts of the picture's height. */
export interface Motion {
  dx: number; dy: number; scale: number; rot: number; alpha: number; blur: number
  wipe: number                       // 1 = all visible, from the left
  /** Letters or words arrive one after another. */
  unit: 'letter' | 'word' | null
  unitKind: string
  p: number
  out: boolean
}

export interface AnimDef { id: string; name: string; text?: boolean }

export const ANIMS_IN: AnimDef[] = [
  { id: 'fade', name: 'Fade' }, { id: 'rise', name: 'Rise' }, { id: 'drop', name: 'Drop' },
  { id: 'fromLeft', name: 'From left' }, { id: 'fromRight', name: 'From right' }, { id: 'pop', name: 'Pop' },
  { id: 'zoom', name: 'Zoom in' }, { id: 'shrink', name: 'Shrink in' }, { id: 'blur', name: 'Focus' }, { id: 'wipe', name: 'Wipe' },
  { id: 'spin', name: 'Spin' }, { id: 'slam', name: 'Slam' },
  { id: 'typewriter', name: 'Typewriter', text: true }, { id: 'letters', name: 'Letter rise', text: true },
  { id: 'letterPop', name: 'Letter pop', text: true }, { id: 'words', name: 'Word by word', text: true }, { id: 'wordPop', name: 'Word pop', text: true },
]
export const ANIMS_OUT: AnimDef[] = [
  { id: 'fade', name: 'Fade' }, { id: 'rise', name: 'Rise away' }, { id: 'drop', name: 'Fall' },
  { id: 'fromLeft', name: 'To left' }, { id: 'fromRight', name: 'To right' }, { id: 'pop', name: 'Pop out' },
  { id: 'zoom', name: 'Zoom away' }, { id: 'shrink', name: 'Shrink out' }, { id: 'blur', name: 'Defocus' }, { id: 'wipe', name: 'Wipe' }, { id: 'spin', name: 'Spin' },
  { id: 'typewriter', name: 'Backspace', text: true }, { id: 'letters', name: 'Letter fall', text: true }, { id: 'words', name: 'Word by word', text: true },
]
export const ANIMS_LOOP: AnimDef[] = [
  { id: 'pulse', name: 'Pulse' }, { id: 'float', name: 'Float' }, { id: 'wiggle', name: 'Wiggle' }, { id: 'shake', name: 'Shake' },
  { id: 'swing', name: 'Swing' }, { id: 'blink', name: 'Blink' }, { id: 'slowZoom', name: 'Slow zoom' }, { id: 'heartbeat', name: 'Heartbeat' },
]

const REST: Motion = { dx: 0, dy: 0, scale: 1, rot: 0, alpha: 1, blur: 0, wipe: 1, unit: null, unitKind: '', p: 1, out: false }

/** Repeatable noise, -1..1. */
export function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return (x - Math.floor(x)) * 2 - 1
}

function enter(m: Motion, type: string, p: number, out: boolean, aspect: number) {
  const e = ease(p, 'out')
  const sx = out ? -1 : 1
  switch (type) {
    case 'fade': m.alpha *= p; break
    case 'rise': m.alpha *= clamp(p * 2, 0, 1); m.dy += 0.12 * (1 - e) * sx; break
    case 'drop': m.alpha *= clamp(p * 2, 0, 1); m.dy -= 0.12 * (1 - e) * sx; break
    case 'fromLeft': m.dx -= aspect * 1.05 * (1 - e); m.alpha *= clamp(p * 4, 0, 1); break
    case 'fromRight': m.dx += aspect * 1.05 * (1 - e); m.alpha *= clamp(p * 4, 0, 1); break
    case 'pop': m.scale *= Math.max(0.001, backOut(p, 2.2)); m.alpha *= clamp(p * 5, 0, 1); break
    case 'zoom': m.scale *= lerp(0.6, 1, e); m.alpha *= clamp(p * 1.6, 0, 1); break
    case 'shrink': m.scale *= lerp(1.5, 1, e); m.alpha *= clamp(p * 1.6, 0, 1); break
    case 'blur': m.blur += 0.03 * (1 - e); m.alpha *= clamp(p * 1.6, 0, 1); break
    case 'wipe': m.wipe = Math.min(m.wipe, ease(p, 'inOut')); break
    case 'spin': m.rot += -200 * (1 - e) * sx; m.scale *= Math.max(0.001, e); m.alpha *= clamp(p * 3, 0, 1); break
    case 'slam': { const q = clamp(p / 0.55, 0, 1); m.scale *= lerp(3.2, 1, q * q); m.alpha *= clamp(p * 3, 0, 1); if (p > 0.55 && p < 1) { m.dy += hash(Math.floor(p * 40)) * 0.012 * (1 - p); m.dx += hash(Math.floor(p * 40) + 9) * 0.012 * (1 - p) } break }
    case 'typewriter': case 'letters': case 'letterPop': m.unit = 'letter'; m.unitKind = type; m.p = p; m.out = out; break
    case 'words': case 'wordPop': m.unit = 'word'; m.unitKind = type; m.p = p; m.out = out; break
    default: m.alpha *= p
  }
}

function loop(m: Motion, type: string, period: number, t: number) {
  const w = (t / Math.max(0.1, period)) * Math.PI * 2
  switch (type) {
    case 'pulse': m.scale *= 1 + 0.05 * Math.sin(w); break
    case 'float': m.dy += 0.014 * Math.sin(w); break
    case 'wiggle': m.rot += 3 * Math.sin(w); break
    case 'swing': m.rot += 7 * Math.sin(w); m.dx += 0.01 * Math.sin(w); break
    case 'shake': { const s = Math.floor(t * 18); m.dx += 0.006 * hash(s); m.dy += 0.006 * hash(s + 77); m.rot += 0.7 * hash(s + 31); break }
    case 'blink': m.alpha *= Math.sin(w) >= 0 ? 1 : 0; break
    case 'slowZoom': m.scale *= 1 + 0.03 * t / Math.max(0.1, period); break
    case 'heartbeat': { const q = (t / Math.max(0.1, period)) % 1; m.scale *= 1 + 0.09 * Math.max(0, Math.sin(q * Math.PI * 5)) * (q < 0.6 ? 1 - q : 0); break }
  }
}

interface Animated { animIn?: Anim; animOut?: Anim; animLoop?: Anim }

export function motionAt(item: Animated, t: number, dur: number, aspect: number): Motion {
  if (!item.animIn && !item.animOut && !item.animLoop) return REST
  const m = { ...REST }
  let din = item.animIn?.duration ?? 0, dout = item.animOut?.duration ?? 0
  if (din + dout > dur) { const k = dur / (din + dout); din *= k; dout *= k }
  if (item.animLoop) loop(m, item.animLoop.type, item.animLoop.duration, t)
  if (item.animIn && din > 0 && t < din) enter(m, item.animIn.type, clamp(t / din, 0, 1), false, aspect)
  else if (item.animOut && dout > 0 && t > dur - dout) enter(m, item.animOut.type, clamp((dur - t) / dout, 0, 1), true, aspect)
  return m
}

export const isResting = (m: Motion) => m.dx === 0 && m.dy === 0 && m.scale === 1 && m.rot === 0 && m.blur === 0 && m.wipe === 1 && !m.unit
