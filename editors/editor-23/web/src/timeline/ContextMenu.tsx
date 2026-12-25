// A small menu at the pointer, with submenus and full keyboard control.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight } from 'lucide-react';
import { closeMenu, useTimelineUI } from './uiStore.ts';
import type { MenuItem } from './uiStore.ts';

const usable = (i: MenuItem) => !i.separator && !i.disabled;

function List({ items, x, y, anchorLeft, onBack, autoFocus }: {
  items: MenuItem[];
  x: number;
  y: number;
  /** where to open instead when there is no room to the right */
  anchorLeft?: number;
  onBack?: () => void;
  autoFocus: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const [sub, setSub] = useState<{ index: number; x: number; y: number; left: number; keyboard: boolean } | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current!;
    const { width, height } = el.getBoundingClientRect();
    let left = x;
    if (left + width > innerWidth - 6) left = Math.max(6, anchorLeft !== undefined ? anchorLeft - width : x - width);
    const top = Math.max(6, Math.min(y, innerHeight - height - 6));
    setPos({ left, top });
  }, [x, y, anchorLeft, items]);

  // a menu opened with the mouse highlights nothing yet; one opened by key starts at the top
  const byKey = !!onBack;
  useEffect(() => {
    if (!autoFocus) return;
    ref.current?.focus();
    setActive(byKey ? items.findIndex(usable) : -1);
  }, [autoFocus, items, byKey]);

  const openSub = (index: number, keyboard: boolean) => {
    const row = ref.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    if (!row) return;
    const r = row.getBoundingClientRect();
    setSub({ index, x: r.right - 2, y: r.top - 5, left: r.left + 2, keyboard });
  };

  const choose = (item: MenuItem, index: number) => {
    if (!usable(item)) return;
    if (item.submenu) return openSub(index, true);
    closeMenu();
    item.onSelect?.();
  };

  const step = (from: number, by: number) => {
    for (let k = 1; k <= items.length; k++) {
      const i = (((from + by * k) % items.length) + items.length) % items.length;
      if (usable(items[i])) return i;
    }
    return from;
  };

  return (
    <>
      <div
        ref={ref}
        className="tl-menu"
        role="menu"
        tabIndex={-1}
        style={pos}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'ArrowDown') setActive(step(active, 1));
          else if (e.key === 'ArrowUp') setActive(step(active < 0 ? 0 : active, -1));
          else if (e.key === 'Home') setActive(step(-1, 1));
          else if (e.key === 'End') setActive(step(0, -1));
          else if (e.key === 'Escape') (onBack ?? closeMenu)();
          else if (e.key === 'ArrowLeft') onBack?.();
          else if (e.key === 'ArrowRight' && items[active]?.submenu) openSub(active, true);
          else if ((e.key === 'Enter' || e.key === ' ') && items[active]) choose(items[active], active);
          else return;
          e.preventDefault();
        }}
      >
        {items.map((item, i) =>
          item.separator ? (
            <div key={i} className="tl-menu-sep" role="separator" />
          ) : (
            <div
              key={i}
              data-index={i}
              role="menuitem"
              aria-disabled={item.disabled || undefined}
              aria-haspopup={item.submenu ? 'menu' : undefined}
              className={`tl-menu-item ${i === active ? 'active' : ''} ${item.disabled ? 'disabled' : ''} ${item.danger ? 'danger' : ''}`}
              onPointerEnter={() => {
                setActive(i);
                ref.current?.focus({ preventScroll: true });
                if (item.submenu && !item.disabled) openSub(i, false);
                else setSub(null);
              }}
              onClick={() => choose(item, i)}
            >
              <span className="tl-menu-icon">{item.checked ? <Check size={14} /> : item.icon ? <item.icon size={14} /> : null}</span>
              <span className="tl-menu-label">{item.label}</span>
              {item.shortcut && <span className="tl-menu-keys">{item.shortcut}</span>}
              {item.submenu && <ChevronRight size={13} />}
            </div>
          ),
        )}
      </div>
      {sub && items[sub.index]?.submenu && (
        <List
          key={sub.index}
          items={items[sub.index].submenu!}
          x={sub.x}
          y={sub.y}
          anchorLeft={sub.left}
          autoFocus={sub.keyboard}
          onBack={() => {
            setSub(null);
            ref.current?.focus();
          }}
        />
      )}
    </>
  );
}

export function ContextMenu() {
  const menu = useTimelineUI((s) => s.menu);
  useEffect(() => {
    if (!menu) return;
    const outside = (e: Event) => {
      if (!(e.target instanceof Element) || !e.target.closest('.tl-menu')) closeMenu();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target instanceof Element && e.target.closest('.tl-menu'))) {
        e.preventDefault();
        closeMenu();
      }
    };
    const away = () => closeMenu();
    addEventListener('pointerdown', outside, true);
    addEventListener('keydown', escape, true);
    addEventListener('blur', away);
    addEventListener('resize', away);
    return () => {
      removeEventListener('pointerdown', outside, true);
      removeEventListener('keydown', escape, true);
      removeEventListener('blur', away);
      removeEventListener('resize', away);
    };
  }, [menu]);
  if (!menu) return null;
  return createPortal(<List key={`${menu.x}:${menu.y}`} items={menu.items} x={menu.x} y={menu.y} autoFocus />, document.body);
}
