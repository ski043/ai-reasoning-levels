// One menu at a time, used for drop-down buttons and right-click menus.
import { Check } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';

export type MenuItem =
  | 'sep'
  | { heading: string }
  | {
      label: ReactNode;
      icon?: ReactNode;
      keys?: string;
      hint?: string;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      onClick(): void;
    };

interface Anchor {
  x: number;
  y: number;
  /** align the menu's right edge here instead of its left edge */
  alignRight?: boolean;
  /** open upwards when there is no room below `y` */
  flipY?: number;
}

interface MenuState {
  menu: (Anchor & { items: MenuItem[]; owner: HTMLElement | null }) | null;
}

const useMenu = create<MenuState>()(() => ({ menu: null }));

export const closeMenu = () => useMenu.setState({ menu: null });

/** open below a button; a second call for the same button closes it */
export function openMenu(button: HTMLElement, items: MenuItem[], align: 'left' | 'right' = 'left') {
  if (useMenu.getState().menu?.owner === button) return closeMenu();
  const r = button.getBoundingClientRect();
  useMenu.setState({
    menu: { x: align === 'right' ? r.right : r.left, y: r.bottom + 4, flipY: r.top - 4, alignRight: align === 'right', items, owner: button },
  });
}

export function openContextMenu(event: { clientX: number; clientY: number; preventDefault(): void }, items: MenuItem[]) {
  event.preventDefault();
  useMenu.setState({ menu: { x: event.clientX, y: event.clientY, items, owner: null } });
}

export function MenuHost() {
  const menu = useMenu((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPos(null);
    const { offsetWidth: w, offsetHeight: h } = ref.current;
    let left = menu.alignRight ? menu.x - w : menu.x;
    let top = menu.y;
    if (top + h > innerHeight - 8) top = Math.max(8, (menu.flipY ?? menu.y) - h);
    left = Math.max(8, Math.min(left, innerWidth - w - 8));
    setPos({ left, top });
  }, [menu]);

  // only now is the menu visible, and only something visible can take the focus
  useLayoutEffect(() => {
    if (!menu || !pos || !ref.current) return;
    (ref.current.querySelector<HTMLElement>('[aria-checked="true"]') ?? ref.current).focus({ preventScroll: true });
  }, [menu, pos]);

  useEffect(() => {
    if (!menu) return;
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menu.owner?.contains(t)) closeMenu();
    };
    addEventListener('pointerdown', outside, true);
    addEventListener('resize', closeMenu);
    addEventListener('blur', closeMenu);
    return () => {
      removeEventListener('pointerdown', outside, true);
      removeEventListener('resize', closeMenu);
      removeEventListener('blur', closeMenu);
    };
  }, [menu]);

  if (!menu) return null;
  return createPortal(
    <div
      ref={ref}
      className="menu"
      role="menu"
      tabIndex={-1}
      style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation();
        const items = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === 'Escape') {
          closeMenu();
          menu.owner?.focus();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const step = e.key === 'ArrowDown' ? 1 : -1;
          items[(at < 0 ? (step > 0 ? 0 : items.length - 1) : at + step + items.length) % items.length]?.focus();
        }
      }}
    >
      {menu.items.map((item, i) =>
        item === 'sep' ? (
          <hr key={i} />
        ) : 'heading' in item ? (
          <div key={i} className="menu-heading">
            {item.heading}
          </div>
        ) : (
          <button
            key={i}
            role="menuitem"
            aria-checked={item.checked}
            className={item.danger ? 'danger' : ''}
            disabled={item.disabled}
            onClick={() => {
              closeMenu();
              item.onClick();
            }}
          >
            <span className="menu-icon">{item.checked ? <Check size={14} /> : item.icon}</span>
            <span className="menu-label">{item.label}</span>
            {item.hint && <span className="menu-hint">{item.hint}</span>}
            {item.keys && <kbd>{item.keys}</kbd>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
