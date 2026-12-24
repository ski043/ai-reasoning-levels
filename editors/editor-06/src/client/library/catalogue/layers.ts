// Shapes and layers the library offers: the compositor's shapes, useful variants of them, and special layers.
import { SHAPES } from '@shared/render';
import type { Anim, Overlay, Project, Shape } from '@shared/types';
import { titleSize, type AddLayer } from '../../edit/ops';

export interface ShapeChoice { id: string; name: string; category: string; shape: Shape; /** More words to find it by. */ words?: string; animIn?: Anim; x?: number; y?: number; props?: AddLayer['props'] }

const RED = '#ff4d4d', YELLOW = '#ffd23f';
const draw: Anim = { type: 'draw', duration: 0.6 }, pop: Anim = { type: 'pop', duration: 0.4 };
const ENTRANCES: Partial<Record<Shape['type'], Anim>> = { line: draw, arrow: draw, curvedArrow: draw, underline: draw, ring: draw, check: draw, cross: draw, star: pop, heart: pop, burst: pop, bubble: pop };
const WORDS: Partial<Record<Shape['type'], string>> = {
  rect: 'box square', ellipse: 'oval round dot', ring: 'circle highlight mark', arrow: 'point direction', curvedArrow: 'point swing', underline: 'highlight mark stroke', bubble: 'talk chat comic',
  burst: 'explosion price sticker', check: 'tick yes done right', cross: 'no wrong x', star: 'rating favourite', heart: 'love like', progress: 'time watch bar', line: 'divider',
};

const VARIANTS: ShapeChoice[] = [
  { id: 'rounded', name: 'Rounded box', category: 'Basic', words: 'rectangle card', shape: { type: 'rect', w: 0.5, h: 0.3, fill: '#ffffff', radius: 0.18 } },
  { id: 'frame', name: 'Frame', category: 'Basic', words: 'outline rectangle box highlight border', shape: { type: 'rect', w: 0.5, h: 0.32, stroke: RED, strokeWidth: 0.012, radius: 0.04 }, animIn: draw },
  { id: 'arrow-down', name: 'Arrow down', category: 'Point at it', words: 'point link below', shape: { type: 'arrow', w: 0.3, h: 0.16, fill: RED }, props: { rotation: 90, animLoop: { type: 'bounce', duration: 0.9 } } },
  { id: 'arrow-left', name: 'Arrow left', category: 'Point at it', words: 'point back', shape: { type: 'arrow', w: 0.36, h: 0.18, fill: RED }, props: { rotation: 180 }, animIn: draw },
  { id: 'thin-arrow', name: 'Thin arrow', category: 'Point at it', words: 'point line', shape: { type: 'arrow', w: 0.4, h: 0.07, fill: '#ffffff' }, animIn: draw },
  { id: 'spotlight-ring', name: 'Pulsing ring', category: 'Point at it', words: 'circle click highlight attention', shape: { type: 'ring', w: 0.24, h: 0.24, stroke: YELLOW, strokeWidth: 0.012 }, props: { animLoop: { type: 'pulse', duration: 1 } }, animIn: pop },
  { id: 'progress-top', name: 'Progress bar, top', category: 'Moving', words: 'time watch bar', shape: { type: 'progress', w: 1.4, h: 0.016, fill: RED, radius: 0.5 }, y: 0 },
];

export const SHAPE_CHOICES: ShapeChoice[] = [
  ...SHAPES.map(({ id, name, category, shape }): ShapeChoice => ({ id, name, category, shape, words: WORDS[id], animIn: ENTRANCES[id] })),
  ...VARIANTS,
];
export const isProgress = (s: ShapeChoice): boolean => s.shape.type === 'progress';

/** What to hand to addLayer for this picture. Shapes are measured by the height, so they shrink in tall videos. */
export function shapeProps(choice: ShapeChoice, p: Pick<Project, 'width' | 'height'>): NonNullable<AddLayer['props']> {
  const fit = (v: number) => titleSize(p, v), { shape } = choice;
  if (isProgress(choice)) {
    const h = fit(shape.h);
    return { shape: { ...shape, w: p.width / p.height, h, radius: 0 }, x: 0.5, y: choice.y === 0 ? h / 2 : 1 - h / 2, name: 'Progress bar' };
  }
  const sized: Shape = { ...shape, w: fit(shape.w), h: fit(shape.h), ...(shape.strokeWidth ? { strokeWidth: fit(shape.strokeWidth) } : {}) };
  return { shape: sized, x: 0.5, y: 0.5, ...(choice.animIn ? { animIn: choice.animIn } : {}), ...choice.props };
}

export type LayerId = 'adjust' | 'blur' | 'pixelate' | 'matte';
export interface LayerChoice { id: LayerId; name: string; detail: string; words: string; kind: Overlay['kind'] & ('adjust' | 'blur' | 'shape') }
export const LAYERS: LayerChoice[] = [
  { id: 'adjust', name: 'Adjustment layer', detail: 'Its colours and effects change everything below', words: 'colour grade effect filter all', kind: 'adjust' },
  { id: 'blur', name: 'Blur an area', detail: 'Hides a face, a name or a number', words: 'censor hide face privacy', kind: 'blur' },
  { id: 'pixelate', name: 'Pixelate an area', detail: 'Hides an area behind big pixels', words: 'mosaic censor hide face number plate', kind: 'blur' },
  { id: 'matte', name: 'Colour background', detail: 'One colour over the whole picture', words: 'matte solid plain fill backdrop', kind: 'shape' },
];

export function layerProps(id: LayerId, p: Pick<Project, 'width' | 'height'>): AddLayer['props'] {
  if (id === 'matte') return { shape: { type: 'rect', w: p.width / p.height, h: 1, fill: '#24343b', radius: 0 }, x: 0.5, y: 0.5, name: 'Colour background' };
  if (id === 'adjust') return undefined;
  // Round for the eye: w is a part of the width, h of the height.
  const size = 0.3, w = p.width >= p.height ? size * (p.height / p.width) : size, h = p.width >= p.height ? size : size * (p.width / p.height);
  return { blur: { style: id, amount: 0.6, shape: id === 'blur' ? 'ellipse' : 'rect', w, h }, x: 0.5, y: 0.5 };
}
