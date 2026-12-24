import { clamp } from './number';

export interface PanelSize {
  /** Wanted size in pixels; undefined for the one panel that takes what is left. */
  want?: number;
  min: number;
  max?: number;
  collapsed?: boolean;
}

/**
 * Sizes that fit into `total`. Panels keep the size someone gave them as long as the flexible one has its minimum;
 * when the window gets smaller they give way in proportion to what they can spare.
 */
export function fitPanels(total: number, panels: readonly PanelSize[]): number[] {
  const sizes = panels.map((p) => (p.want === undefined || p.collapsed ? 0 : clamp(p.want, p.min, p.max ?? Infinity)));
  const flexible = panels.findIndex((p) => p.want === undefined);
  const sum = () => sizes.reduce((a, b) => a + b, 0);
  const room = total - (flexible >= 0 ? panels[flexible].min : 0);
  const over = sum() - room;
  if (over > 0) {
    const spare = panels.map((p, i) => Math.max(0, sizes[i] - (p.collapsed ? 0 : p.min)));
    const all = spare.reduce((a, b) => a + b, 0);
    if (all > 0) sizes.forEach((s, i) => { sizes[i] = s - (spare[i] / all) * Math.min(over, all); });
  }
  const rounded = sizes.map(Math.round);
  if (flexible >= 0) rounded[flexible] = Math.max(0, total - rounded.reduce((a, b) => a + b, 0));
  return rounded;
}
