import type { AnimProp, Overlay, Project } from '@shared/types';
import type { Placed } from '../../edit/ops';

/** How the value of a property is written for people: shown = (value - zero) × scale. */
export interface PropertyInfo { prop: AnimProp; label: string; zero: number; scale: number; unit: string; min: number; max: number; step: number; precision: number }

const percent = (prop: AnimProp, label: string, max: number, min = 0): PropertyInfo => ({ prop, label, zero: 0, scale: 100, unit: '%', min, max, step: 0.01, precision: 0 });
const pixels = (prop: AnimProp, label: string, full: number, zero: number, min: number, max: number): PropertyInfo => ({ prop, label, zero, scale: full, unit: 'px', min, max, step: 1 / full, precision: 0 });

/** Everything about an item that can change over time. */
export function propertiesOf(x: Placed, p: Project): PropertyInfo[] {
  const sound = [percent('volume', 'Volume', 2), { ...percent('pan', 'Left and right', 1, -1) }];
  if (x.kind === 'audio') return sound;
  const { width: W, height: H } = p, kind = (x.item as Overlay).kind;
  const place = [
    pixels('x', 'Position X', W, 0.5, -3, 4), pixels('y', 'Position Y', H, 0.5, -3, 4), percent('scale', 'Size', 20),
    { prop: 'rotation' as const, label: 'Rotation', zero: 0, scale: 1, unit: '°', min: -36000, max: 36000, step: 1, precision: 0 }, percent('opacity', 'Opacity', 1),
  ];
  if (x.kind === 'title') return [...place, { ...percent('size', 'Text size', 2), step: 0.001, precision: 1 }, percent('blur', 'Blur', 1)];
  if (kind === 'blur') return [...place, pixels('w', 'Width', W, 0, 0, 4), pixels('h', 'Height', H, 0, 0, 4), percent('blur', 'Strength', 1)];
  if (kind === 'shape') return [...place, pixels('w', 'Width', H, 0, 0, 8), pixels('h', 'Height', H, 0, 0, 8), percent('blur', 'Blur', 1)];
  if (kind === 'adjust') return [percent('opacity', 'Strength', 1)];
  return [...place, percent('blur', 'Blur', 1), ...sound];
}

export const shownValue = (i: PropertyInfo, v: number): string => `${Number(((v - i.zero) * i.scale).toFixed(i.precision))}${i.unit === '°' ? '' : ' '}${i.unit}`;
