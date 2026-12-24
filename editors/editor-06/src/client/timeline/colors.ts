// The design tokens for canvases, which cannot read CSS variables by themselves.
import type { Look } from './facts';
import type { ItemColors } from './draw-item';

const known = new Map<string, string>();
/** A CSS colour with variables in it as a plain colour. */
export function plainColor(css: string): string {
  let color = known.get(css);
  if (!color) {
    const probe = document.createElement('i');
    probe.style.color = css;
    document.body.append(probe);
    color = getComputedStyle(probe).color;
    probe.remove();
    known.set(css, color);
  }
  return color;
}

const LOOK_COLORS: Record<Look, string> = { clip: 'var(--clip)', over: 'var(--over)', title: 'var(--title)', caption: 'var(--caption)', sound: 'var(--sound)', adjust: 'var(--adjust)' };
export const itemColors = (look: Look): ItemColors => ({
  wave: plainColor(`color-mix(in srgb, ${LOOK_COLORS[look]} 72%, var(--ink))`), line: plainColor('var(--ink)'), shade: plainColor('var(--scrim)'),
});
/** The value of a colour token as #rrggbb, for colours that are saved in the project. */
export const tokenHex = (name: `--${string}`): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
