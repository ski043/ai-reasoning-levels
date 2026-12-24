import { view } from './view';

/** The element of an item, if it is near the window. */
export const elementOf = (id: string): HTMLElement | null => view.element?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`) ?? null;

/** Whatever is pressed last gets the keys: from now on they no longer mean the file or the picture that was clicked before. */
export const takeKeyboard = (): void => view.element?.focus({ preventScroll: true });
