// Titles are placed by their middle. When their text or look changes, left-aligned ones have to keep their left edge
// and right-aligned ones their right edge, so x changes along.
import { keepEdge } from '@shared/render';
import type { AnyItem, Project, Title } from '@shared/types';
import type { ItemPatch } from '../../edit/ops';
import { measure } from '../stills/draw';

const WIDTH = new Set(['text', 'size', 'font', 'weight', 'italic', 'uppercase', 'letterSpacing', 'width', 'box', 'scale']);

export function anchored(p: Project, item: AnyItem, patch: ItemPatch): ItemPatch {
  const before = item as Title, after = { ...before, ...patch } as Title;
  if ('x' in patch || !after.align || after.align === 'center' || before.keyframes?.x || !Object.keys(patch).some((k) => WIDTH.has(k))) return patch;
  return { ...patch, x: Math.round(keepEdge(before, after, p, measure()) * 1e5) / 1e5 };
}
