// The element that takes the mouse and the keyboard for the picture.
import { usesKeyboard } from '../ui/lib/focus';

let surface: HTMLElement | null = null;
export const setSurface = (el: HTMLElement | null): void => {
  surface = el;
  // After a click the handles show well enough where the arrow keys go. A frame around it all is for people with a keyboard.
  el?.addEventListener('focus', () => el.toggleAttribute('data-ring', usesKeyboard()));
  el?.addEventListener('pointerdown', () => el.removeAttribute('data-ring'));
};
/** Arrow keys then move what is selected in the picture. */
export const focusStage = (): void => surface?.focus({ preventScroll: true });
export const blurStage = (): void => surface?.blur();
export const stageHasFocus = (): boolean => !!surface && document.activeElement === surface;
export const surfaceBox = (): DOMRect | undefined => surface?.getBoundingClientRect();
