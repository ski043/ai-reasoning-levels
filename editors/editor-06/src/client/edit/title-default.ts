// The look new titles start with, chosen in the inspector and remembered in this browser.
import type { Project, Title } from '@shared/types';
import { stored } from '../ui/lib/stored';
import { captionStyle, titleSize } from './titles';

/** Its size is kept as for a wide picture. null: the built-in look. */
export const defaultTitleStyle = stored<Partial<Title> | null>('titles.default', null);

export const makeDefaultTitle = (t: Title, p: Pick<Project, 'width' | 'height'>): void =>
  defaultTitleStyle.set({ ...captionStyle(t), fadeIn: t.fadeIn, fadeOut: t.fadeOut, size: t.size / Math.min(1, p.width / p.height) });

/** Properties for a new title in this project. */
export function defaultTitleProps(p: Pick<Project, 'width' | 'height'>): Partial<Title> {
  const style = defaultTitleStyle.get();
  return style ? { ...style, ...(style.size ? { size: titleSize(p, style.size) } : {}) } : {};
}
