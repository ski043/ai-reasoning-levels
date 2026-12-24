import { useMemo, useRef, useState } from 'react';
import type { FocusEvent, MouseEvent } from 'react';

// The rule for the whole editor: pressing a control with the mouse does not move keyboard focus, so Space keeps
// playing and the arrow keys keep stepping frames after a click. Text fields take focus as usual, and with Tab every
// control can be reached and used.

const TEXT_INPUTS = /^(text|search|number|email|url|tel|password|)$/;

/** True when `el` is a place to type. Global shortcuts must leave its key presses alone. */
export function isTextEntry(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLInputElement) return !el.readOnly && TEXT_INPUTS.test(el.type);
  return el instanceof HTMLTextAreaElement || el.isContentEditable;
}

type Input = 'mouse' | 'keys';
/** What was used last, what last moved from control to control, and how the focus got where it is. */
let used: Input = 'mouse', moved: Input = 'keys', focusedBy: Input = 'keys';
/** Letters are shortcuts and say nothing about where the focus should be. */
const MOVES = /^(Tab|Enter|Arrow.*|Home|End|Page.*)$/;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => { used = 'keys'; if (MOVES.test(e.key)) moved = 'keys'; }, true);
  window.addEventListener('pointerdown', () => { used = moved = focusedBy = 'mouse'; }, true);
  window.addEventListener('focusin', () => { focusedBy = moved; }, true);
}
/** True when the last thing the person used was the keyboard and not the mouse. */
export const usesKeyboard = () => used === 'keys';
/**
 * True when the person came to the focused control with the keyboard. Only then do Space, Enter, the arrow keys, Home,
 * End and Backspace belong to it; after a click they mean the timeline. Browsers cannot be asked: `:focus-visible`
 * starts to match a clicked button as soon as any key is pressed.
 */
export const focusFromKeys = () => focusedBy === 'keys';

/** For onMouseDown of a control. A field that is being typed in still loses focus, so it saves its value first. */
export function pressWithoutFocus(e: MouseEvent<HTMLElement>): void {
  if (e.button !== 0 || e.currentTarget.closest('[role="dialog"], [role="alertdialog"]')) return;
  e.preventDefault();
  const active = document.activeElement;
  if (isTextEntry(active) && !e.currentTarget.contains(active)) (active as HTMLElement).blur();
}

/**
 * The same for things that can be dragged, as onFocus: the browser would not start a drag after pressWithoutFocus, so
 * they give the focus away again.
 */
export function refuseMouseFocus(e: FocusEvent<HTMLElement>): void {
  const el = e.currentTarget;
  // A moment later: Chrome starts no drag from something that loses the focus while the mouse is being pressed.
  if (!focusFromKeys() && !el.closest('[role="dialog"], [role="alertdialog"]')) setTimeout(() => el.blur());
}

const origins = new WeakMap<Element, HTMLElement[]>();
const LAYER = '[data-ui-layer]';

/** Where focus is now, followed by where it should go if that place is gone: a menu's opener, that one's opener, … */
function focusChain(): HTMLElement[] {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return [];
  const layer = active.closest(LAYER);
  return [active, ...((layer && origins.get(layer)) || [])];
}

const usable = (el: HTMLElement) => el.isConnected && !el.closest('[data-state="closed"][data-ui-layer]');

export interface FocusReturn {
  /** Notes where focus is now. Usually called by RememberFocus. */
  remember(): void;
  /** For the layer's content element. */
  layerRef(el: Element | null): void;
  /** For Radix's onCloseAutoFocus. */
  onCloseAutoFocus(e: Event): void;
}

/**
 * Gives focus back to where it was before a menu, popover or dialog opened. That is the button if it was opened from
 * the keyboard, and the timeline (or whatever was in use) if it was opened with the mouse.
 */
export function useFocusReturn(): FocusReturn {
  const chain = useRef<HTMLElement[]>([]);
  return useMemo(() => {
    let layer: Element | null = null;
    return {
      remember() { chain.current = focusChain(); },
      layerRef(el) {
        if (!el) return;
        layer = el;
        el.setAttribute('data-ui-layer', '');
        origins.set(el, chain.current);
      },
      onCloseAutoFocus(e) {
        e.preventDefault();
        const active = document.activeElement;
        // Something else asked for focus in the meantime, for example a dialog opened from this menu.
        const taken = active && active !== document.body && !layer?.contains(active);
        if (!taken) chain.current.find(usable)?.focus({ preventScroll: true });
      },
    };
  }, []);
}

/** Goes inside the layer: runs when the layer appears, before anything in it takes focus. */
export function RememberFocus({ back }: { back: FocusReturn }): null {
  useState(back.remember);
  return null;
}

const PRESSABLE = 'button, a[href], summary, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role="option"], [role="menuitem"]';

/**
 * True when a key press belongs to the control that has focus, so the global shortcut handler must not act on it:
 * typing, anything inside an open menu, popover or dialog, and Space or Enter on a button reached with the keyboard.
 */
export function ignoresShortcuts(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing || isTextEntry(e.target)) return true;
  if (document.querySelector('[data-ui-layer]:not([data-state="closed"])')) return true;
  const target = e.target instanceof Element ? e.target : null;
  return (e.key === ' ' || e.key === 'Enter') && focusFromKeys() && !!target?.closest(PRESSABLE);
}
