import type { Project } from '@shared/types';
import { useEditor } from '../../state/store';

const MOST = 14;
let last: string[] = [];

/** Colours of titles, shapes, borders and backgrounds, the ones used most first. */
function colorsOf(p: Project): string[] {
  const count = new Map<string, number>();
  const add = (c: string | undefined) => { if (c && /^#[0-9a-f]{6}$/i.test(c)) count.set(c.toLowerCase(), (count.get(c.toLowerCase()) ?? 0) + 1); };
  for (const t of p.titles) for (const c of [t.color, t.stroke?.color, t.box?.color, t.highlight?.color, t.glow?.color, t.gradient?.from, t.gradient?.to]) add(c);
  for (const o of p.overlays ?? []) for (const c of [o.shape?.fill, o.shape?.stroke, o.border?.color]) add(c);
  for (const c of p.clips) { add(c.border?.color); if (c.backdrop?.type === 'color') add(c.backdrop.color); }
  add(p.background);
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, MOST).map(([c]) => c);
}

/** For the swatches of colour fields. Not while something is being dragged, so the swatches do not jump about. */
export const useProjectColors = (): string[] => useEditor((s) => {
  if (!s.project || s.gesture) return last;
  const now = colorsOf(s.project);
  if (now.join() !== last.join()) last = now;
  return last;
});
