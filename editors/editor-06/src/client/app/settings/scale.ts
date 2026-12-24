// Size of the interface: scales the type and control sizes of tokens.css. Everything on screen is built from them.
import { stored } from '../../ui';

export const SCALES = [0.9, 1, 1.1, 1.2] as const;
export const interfaceScale = stored<number>('interface.scale', 1);

const SCALED = ['--type-body', '--type-strong', '--type-label', '--type-label-strong', '--type-dialog', '--type-heading', '--type-number', '--type-timecode', '--type-rail',
  '--h-s', '--h-m', '--h-l', '--h-topbar', '--h-panel-head', '--w-rail', '--w-label'];
let original: Map<string, string> | null = null;

export function applyScale(scale: number): void {
  const root = document.documentElement;
  if (!original) { const now = getComputedStyle(root); original = new Map(SCALED.map((name) => [name, now.getPropertyValue(name).trim()])); }
  for (const [name, value] of original) {
    if (scale === 1) root.style.removeProperty(name);
    else root.style.setProperty(name, value.replace(/([\d.]+)px/g, (_, n: string) => `${Math.round(Number(n) * scale * 2) / 2}px`));
  }
}
export function followScale(): () => void {
  applyScale(interfaceScale.get());
  return interfaceScale.subscribe(() => applyScale(interfaceScale.get()));
}
