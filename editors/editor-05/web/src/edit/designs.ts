import type { Project, Shape, Title } from '../../../shared/model/types.ts';
import { DEFAULT_FONT } from '../../../shared/text/fonts.ts';
import { roundTime } from '../../../shared/timeline/time.ts';
import { newId } from '../lib/id.ts';
import { centredOn, refit, type Size } from './format.ts';
import { entryOf, frame, onGrid, tidy, type Item } from './model.ts';
import { addItem, type Added } from './ops.ts';

/** Ready-made designs of texts and shapes, and how they are laid into a picture of any shape. */

export interface Spot { x: number; y: number }

const TITLE_BASE: Omit<Title, 'id' | 'start' | 'end'> = { text: 'Your title', x: 0.5, y: 0.5, size: 0.11, color: '#ffffff', font: DEFAULT_FONT, weight: 700 };
const SHAPE_BASE: Omit<Shape, 'id' | 'start' | 'end'> = { kind: 'rect', x: 0.5, y: 0.5, w: 0.4, h: 0.25, fill: '#ffb224', stroke: null };

/**
 * A ready-made design of one or several texts and shapes. Its parts are placed
 * around one point, in parts of the picture's height, so it fits every format.
 */
export interface Design {
  at: readonly [number, number];
  length?: number;
  parts: readonly ({ dx?: number; dy?: number; from?: number; length?: number } & ({ list: 'titles'; item: Partial<Title> } | { list: 'shapes'; item: Partial<Shape> }))[];
}

const noMedia = () => undefined;
/** Designs are made for a wide picture. */
const WIDE: Size = { width: 1920, height: 1080 };

/** The parts of a design, fitted to a picture of this size. With `at`, its middle lies there. */
export function layDesign(p: Size, design: Design, start: number, at?: Spot): { list: 'titles' | 'shapes'; item: Item }[] {
  const group = design.parts.length > 1 ? newId('g') : undefined;
  const length = design.length ?? 4;
  const parts = design.parts.map((part) => {
    const from = start + (part.from ?? 0);
    const more = {
      ...structuredClone(part.item), id: newId(part.list === 'titles' ? 't' : 's'), start: from, end: from + (part.length ?? length - (part.from ?? 0)), group,
      x: design.at[0] + ((part.dx ?? 0) * WIDE.height) / WIDE.width, y: design.at[1] + (part.dy ?? 0),
    };
    return { list: part.list, item: tidy(part.list === 'titles' ? { ...TITLE_BASE, ...more } : { ...SHAPE_BASE, ...more }) as Item };
  });
  const of = <T,>(list: string): T[] => parts.filter((o) => o.list === list).map((o) => o.item as T);
  let laid = refit({ id: '', version: 0, name: '', fps: 30, clips: [], audio: [], titles: of<Title>('titles'), shapes: of<Shape>('shapes'), ...WIDE }, p, noMedia, true);
  if (at) laid = centredOn(laid, at, noMedia);
  return parts.map(({ list, item }) => ({ list, item: entryOf(laid, item.id)!.item }));
}

/** Puts a design on the timeline. All of its parts are selected afterwards. */
export function putDesign(p: Project, design: Design, start: number, lane?: number, at?: Spot): Added {
  const ids: string[] = [];
  let next = p;
  let base = lane;
  for (const { list, item } of layDesign(p, design, onGrid(p, start), at)) {
    const whole = item as Title;
    const from = onGrid(p, whole.start);
    const added = addItem(next, list, { ...whole, start: from, end: Math.max(roundTime(from + frame(p)), onGrid(p, whole.end)) }, base === undefined ? undefined : base++);
    next = added.project;
    ids.push(...added.ids);
  }
  return { project: next, ids };
}

/** A single title as a design. It becomes smaller in upright pictures. */
export const plainTitle = (style: Partial<Title> = {}): Design => ({ at: [style.x ?? TITLE_BASE.x, style.y ?? TITLE_BASE.y], parts: [{ list: 'titles', item: style }] });
