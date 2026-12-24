import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useToasts } from '../state/toasts.ts';
import { useUi } from '../state/ui.ts';

export function Toasts() {
  const { list, dismiss } = useToasts();
  return (
    <div className="toasts" role="status">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}>
          <span>{t.text}</span>
          {t.action && (
            <button
              className="link"
              onClick={(e) => {
                e.stopPropagation();
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function ContextMenu() {
  const menu = useUi((s) => s.menu);
  const hide = useUi((s) => s.hideMenu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    setPos({ x: Math.min(menu.x, window.innerWidth - width - 8), y: Math.min(menu.y, window.innerHeight - height - 8) });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) hide();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (e.preventDefault(), hide());
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', hide);
    };
  }, [menu, hide]);

  if (!menu) return null;
  return (
    <div className="menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu">
      {menu.items.map((item, i) =>
        item.separator ? (
          <hr key={i} />
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={item.disabled}
            className={item.danger ? 'danger' : ''}
            onClick={() => {
              hide();
              item.run?.();
            }}
          >
            <span className="menu-check">{item.checked && <Check size={13} />}</span>
            <span>{item.label}</span>
            {item.hint && <kbd>{item.hint}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}
