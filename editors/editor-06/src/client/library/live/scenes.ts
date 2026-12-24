// The small projects behind the tiles.
import { layoutTitle, loadFonts, type EffectInfo, type TitlePreset, type TransitionInfo } from '@shared/render';
import { projectFrames } from '@shared/timing';
import type { Clip, Effect, Overlay, Project, Title } from '@shared/types';
import { LAYERS, shapeProps, type LayerId, type ShapeChoice } from '../catalogue/layers';
import { lookPatch } from '../catalogue/looks';
import { bestMoment, hasClips, missingFiles, templateProject, type HasMedia, type Template } from '../catalogue/templates';
import { SAMPLE_CLOSE } from './draw';
import type { Shown, TileScene } from './LiveCanvas';

const W = 1280, H = 720, FPS = 30;
const project = (parts: Partial<Project>): Project => ({ id: 'tile', version: 1, name: '', width: W, height: H, fps: FPS, clips: [], audio: [], titles: [], ...parts });
const clip = (mediaId: string, start: number, length: number, more: Partial<Clip> = {}): Clip =>
  ({ id: `${mediaId}@${start}`, mediaId, start, in: 0, out: length, volume: 1, fadeIn: 0, fadeOut: 0, fit: 'cover', ...more });
const layer = (kind: Overlay['kind'], length: number, more: Partial<Overlay>): Overlay => ({ id: kind, kind, track: 1, start: 0, in: 0, out: length, volume: 1, fadeIn: 0, fadeOut: 0, ...more });

/** The quiet ground behind titles and shapes. Mid-dark, so black outlines and white letters are both visible. */
let ground = '';
const backdrop = () => (ground ||= getComputedStyle(document.documentElement).getPropertyValue('--control').trim() || '#292e2c');

const run = (p: Project, frames: number) => ({ frames, at: (frame: number): Shown => ({ project: p, frame }) });

// ---------------------------------------------------------------- titles

let measuring: CanvasRenderingContext2D | null = null;
const measure = () => (measuring ??= document.createElement('canvas').getContext('2d')!);

/** A title large enough to be read on a tile: same line breaks, moved to the middle. */
function enlarged(title: Title, p: Project, share = { w: 0.84, h: 0.66 }): Title {
  const { box } = layoutTitle(title, p, measure());
  const k = Math.min((share.w * W) / box.w, (share.h * H) / box.h, 4.5);
  return { ...title, x: 0.5, y: 0.5, size: title.size * k, width: (title.width ?? 0.92) * k };
}

const TITLE_SECONDS = 3;
export function titleScene(id: string, preset: Pick<TitlePreset, 'text' | 'style'>): TileScene {
  return {
    key: `title:${id}:${JSON.stringify(preset)}`,
    prepare: () => loadFonts([preset.style.font ?? 'inter']),
    build() {
      const title = { id: 'title', text: preset.text, start: 0, end: TITLE_SECONDS, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', ...preset.style } as Title;
      const p = project({ background: backdrop() });
      const shown = { ...p, titles: [enlarged(title, p)] };
      return { still: { project: shown, frame: Math.round(TITLE_SECONDS * FPS * 0.62) }, play: run(shown, TITLE_SECONDS * FPS) };
    },
  };
}

// ---------------------------------------------------------------- templates

/** Longer ones show their beginning under the pointer. */
const TEMPLATE_SECONDS = 8;
export function templateScene(t: Template, media: HasMedia): TileScene {
  const p = templateProject(t, media), fonts = [...new Set(p.titles.map((x) => x.font ?? 'inter'))];
  return {
    key: `template:${t.id}:${t.version}:${missingFiles(t, media).length}`,
    prepare: () => loadFonts(fonts),
    build() {
      const framed = hasClips(t) ? 'whole' : 'close', shown = framed === 'close' ? { ...p, background: backdrop() } : p, length = projectFrames(p) / p.fps, frame = (seconds: number) => Math.min(projectFrames(p) - 1, Math.floor(seconds * p.fps));
      return { still: { project: shown, frame: frame(bestMoment(p)), framed }, play: { frames: Math.max(1, Math.round(Math.min(TEMPLATE_SECONDS, length) * FPS)), at: (n) => ({ project: shown, frame: frame(n / FPS), framed }) } };
    },
  };
}

// ---------------------------------------------------------------- shapes and layers

const SHAPE_SECONDS = 2.4;
export function shapeScene(choice: ShapeChoice): TileScene {
  return {
    key: `shape:${choice.id}`,
    build() {
      const p = project({ background: backdrop() }), props = shapeProps(choice, p), shape = props.shape!;
      const bar = shape.type === 'progress', turned = (props.rotation ?? 0) % 180 !== 0;
      const w = turned ? shape.h : shape.w, h = turned ? shape.w : shape.h;
      const k = bar ? 1 : Math.min(0.62 / (w * (H / W)), 0.56 / h);
      const sized = bar ? { ...shape, h: 0.05 } : { ...shape, w: shape.w * k, h: shape.h * k, ...(shape.strokeWidth ? { strokeWidth: shape.strokeWidth * k } : {}) };
      const y = bar ? (choice.y === 0 ? 0.025 : 0.975) : 0.5;
      const shown = { ...p, overlays: [layer('shape', SHAPE_SECONDS, { ...props, shape: sized, x: 0.5, y })] };
      return { still: { project: shown, frame: Math.round(SHAPE_SECONDS * FPS * 0.6) }, play: run(shown, SHAPE_SECONDS * FPS) };
    },
  };
}

export function layerScene(id: LayerId, shot: string): TileScene {
  return {
    key: `layer:${id}:${shot}`,
    build() {
      const kind = LAYERS.find((l) => l.id === id)!.kind;
      const more: Record<LayerId, Partial<Overlay>> = {
        adjust: { look: { id: 'silver', amount: 1 }, mask: { type: 'rect', x: 0.75, y: 0.5, w: 0.5, h: 1, rotation: 0, feather: 0 } },
        blur: { blur: { style: 'blur', amount: 0.75, shape: 'ellipse', w: 0.4, h: 0.72 } },
        pixelate: { blur: { style: 'pixelate', amount: 0.55, shape: 'rect', w: 0.42, h: 0.6 } },
        matte: { shape: { type: 'rect', w: W / H, h: 1, fill: '#24343b', radius: 0 } },
      };
      return { still: { project: project({ clips: [clip(shot, 0, 1)], overlays: [layer(kind, 1, more[id])] }), frame: 0 } };
    },
  };
}

// ---------------------------------------------------------------- transitions

/** Where a transition shows best what it does, when the middle is just one colour. */
const BEST: Record<string, number> = { 'dip-black': 0.27, 'dip-white': 0.27, flash: 0.72, static: 0.35, 'film-burn': 0.36, 'fly-through': 0.4, 'zoom-in': 0.36, 'zoom-out': 0.64, flip: 0.36, spin: 0.38 };
/** As a part of its length. */
export const bestPart = (id: string): number => BEST[id] ?? 0.45;
const LEAD = 0.35;

export function transitionScene(info: TransitionInfo, from: string, to: string): TileScene {
  return {
    key: `transition:${info.id}:${from}:${to}`,
    build() {
      const d = info.duration, cut = LEAD + d / 2, len = cut + d / 2 + LEAD;
      const p = project({ clips: [clip(from, 0, cut), { ...clip(to, cut, len - cut), id: 'to', transition: { type: info.id, duration: d } }] });
      return { still: { project: p, frame: Math.round((LEAD + d * bestPart(info.id)) * FPS) }, play: run(p, Math.floor(len * FPS)) };
    },
  };
}

// ---------------------------------------------------------------- effects and looks

/** These move by themselves; the others show on hover how they come in. */
const MOVES = new Set(['strobe', 'light-leak', 'grain', 'old-film', 'vhs', 'glitch', 'shake', 'zoom-pulse', 'wave', 'scanlines']);
const SECONDS = 3, RISE = 18, HOLD = 40, FRAME = 16;

/** How a tile shows an effect: what looks right on a large picture is not visible on one as wide as a thumb. */
interface OnTile { params?: Effect['params']; times?: number; frame?: number; scale?: number }
const ON_TILES: Readonly<Record<string, OnTile>> = {
  blur: { params: { amount: 60 } },
  'motion-blur': { params: { amount: 60 } },
  'zoom-blur': { params: { amount: 70 } },
  'tilt-shift': { params: { amount: 100, size: 8, position: 45 } },
  sharpen: { params: { amount: 100 }, times: 3 },
  'soft-focus': { params: { amount: 100 }, times: 2 },
  glow: { params: { amount: 80 } },
  vignette: { params: { amount: 75 } },
  grain: { params: { amount: 100, size: 5 } },
  vhs: { params: { amount: 100 } },
  scanlines: { params: { amount: 90, size: 18 } },
  'rgb-split': { params: { amount: 80 } },
  glitch: { params: { amount: 100, rate: 100 }, frame: 26 },
  pixelate: { params: { size: 44 } },
  comic: { params: { size: 22 } },
  shake: { params: { amount: 100 }, frame: 7 },
  'zoom-pulse': { params: { amount: 100 } },
  wave: { params: { amount: 100 }, times: 3 },
  outline: { params: { width: 26 }, scale: 0.7 },
};

/** The effect on the painted close-up. Its detail shows every effect, which the footage of the moment often does not. */
function withEffect(info: EffectInfo, amount?: number): Project {
  const { params, times = 1, scale } = ON_TILES[info.id] ?? {};
  const effects = (length: number, type: string, own: Effect['params']) => Array.from({ length }, (_, i): Effect => ({ id: `fx${i}`, type, params: own }));
  const shown = clip(SAMPLE_CLOSE, 0, SECONDS, { ...(scale ? { scale } : {}), effects: effects(times, info.id, { ...params, ...(amount === undefined ? {} : { amount }) }) });
  if (info.id !== 'sharpen') return project({ background: backdrop(), clips: [shown] });
  // Sharpness is only visible beside something soft.
  const { id, start: _start, ...rest } = shown;
  return project({
    clips: [clip(SAMPLE_CLOSE, 0, SECONDS, { effects: effects(1, 'blur', { amount: 14 }) })],
    overlays: [layer('media', SECONDS, { ...rest, id: `${id}:sharp`, mask: { type: 'rect', x: 0.75, y: 0.5, w: 0.5, h: 1, rotation: 0, feather: 0 } })],
  });
}

export function effectScene(info: EffectInfo): TileScene {
  return {
    key: `effect:${info.id}`,
    build() {
      const p = withEffect(info), { params, frame = FRAME } = ON_TILES[info.id] ?? {}, main = info.params.find((x) => x.key === 'amount' && x.type === 'number');
      const still = { project: p, frame };
      if (MOVES.has(info.id)) return { still, play: run(p, SECONDS * FPS) };
      if (!main) return { still };
      const full = Number(params?.amount ?? main.default), steps = Array.from({ length: RISE + 1 }, (_, i) => withEffect(info, Math.round(full * (i / RISE))));
      return { still, play: { frames: RISE + HOLD, at: (n) => ({ project: steps[Math.min(n, RISE)], frame }) } };
    },
  };
}

const LOOK_STEPS = 8;
/** `luts`: the project's imported tables. */
export function lookScene(id: string, shot: string, luts?: Project['luts']): TileScene {
  return {
    key: `look:${id}:${shot}`,
    build() {
      const at = (amount: number) => project({ luts, clips: [clip(shot, 0, 1, lookPatch(id, amount))] });
      const steps = Array.from({ length: LOOK_STEPS + 1 }, (_, i) => at(i / LOOK_STEPS));
      return { still: { project: steps[LOOK_STEPS], frame: 0 }, ...(id === 'none' ? {} : { play: { frames: 60, at: (n) => ({ project: steps[Math.min(LOOK_STEPS, Math.floor(n / 3))], frame: 0 }) } }) };
    },
  };
}
