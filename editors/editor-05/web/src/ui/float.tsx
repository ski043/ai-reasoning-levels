import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Store, useStore } from '../lib/store.ts';
import { cx } from '../lib/util.ts';

/** Tooltips, menus and popovers. */

export interface Anchor { x: number; y: number; width?: number; height?: number }
type Side = 'bottom' | 'top' | 'right' | 'left';

/** Keeps a floating element inside the window, next to its anchor. */
function place(size: { width: number; height: number }, a: Anchor, side: Side, align: 'start' | 'center' | 'end'): { left: number; top: number } {
  const gap = a.width === undefined ? 0 : 6;
  const w = a.width ?? 0;
  const h = a.height ?? 0;
  const along = (from: number, length: number, own: number) => (align === 'start' ? from : align === 'end' ? from + length - own : from + (length - own) / 2);
  let left: number;
  let top: number;
  if (side === 'bottom' || side === 'top') {
    left = along(a.x, w, size.width);
    const below = a.y + h + gap;
    const above = a.y - gap - size.height;
    top = side === 'bottom' ? (below + size.height > window.innerHeight - 8 && above > 8 ? above : below) : above < 8 ? below : above;
  } else {
    top = along(a.y, h, size.height);
    const right = a.x + w + gap;
    const before = a.x - gap - size.width;
    left = side === 'right' ? (right + size.width > window.innerWidth - 8 && before > 8 ? before : right) : before < 8 ? right : before;
  }
  return { left: Math.max(8, Math.min(left, window.innerWidth - size.width - 8)), top: Math.max(8, Math.min(top, window.innerHeight - size.height - 8)) };
}

export const anchorOf = (el: Element): Anchor => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };

export function Popover({ anchor, side = 'bottom', align = 'start', className, onClose, children, label }: {
  anchor: Anchor; side?: Side; align?: 'start' | 'center' | 'end'; className?: string; onClose: () => void; children: ReactNode; label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Placed before it is drawn for the first time. Hidden elements could not get the cursor.
  const [style, setStyle] = useState<CSSProperties>({ left: 0, top: 0 });
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = ref.current!;
    const update = () => setStyle(place({ width: el.offsetWidth, height: el.offsetHeight }, anchor, side, align));
    update();
    const watch = new ResizeObserver(update);
    watch.observe(el);
    return () => watch.disconnect();
  }, [anchor.x, anchor.y, anchor.width, anchor.height, side, align]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const down = (e: PointerEvent) => {
      const target = e.target as Element;
      if (ref.current?.contains(target) || target.closest?.('[data-pop-child]')) return;
      close.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      close.current();
      before?.focus?.({ preventScroll: true });
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, []);
  return createPortal(
    <div ref={ref} className={cx('pop', className)} style={style} role="dialog" aria-label={label} data-pop-child="" onContextMenu={(e) => e.preventDefault()}>{children}</div>,
    document.body,
  );
}

// ---- menus -------------------------------------------------------------------------

export type MenuItem =
  | { label: string; icon?: ReactNode; keys?: string; run: () => void; off?: boolean; bad?: boolean; checked?: boolean }
  | { title: string }
  | '-';

const menus = new Store<{ open: { anchor: Anchor; items: MenuItem[]; align: 'start' | 'end' } | null }>({ open: null });

export function openMenu(anchor: Anchor | { clientX: number; clientY: number }, items: MenuItem[], align: 'start' | 'end' = 'start'): void {
  menus.set({ open: { anchor: 'clientX' in anchor ? { x: anchor.clientX, y: anchor.clientY } : anchor, items, align } });
}

export function MenuHost() {
  const open = useStore(menus, (s) => s.open);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) list.current?.focus({ preventScroll: true }); }, [open]);
  if (!open) return null;
  const close = () => menus.set({ open: null });
  // All names begin at the same place, as soon as one of them has a sign in front.
  const signs = open.items.some((item) => item !== '-' && 'label' in item && (item.icon || item.checked !== undefined));
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...list.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
  };
  return (
    <Popover key={`${open.anchor.x},${open.anchor.y}`} anchor={open.anchor} align={open.align} className="menu scroll" onClose={close} label="Menu">
      <div ref={list} role="menu" tabIndex={-1} onKeyDown={move} style={{ outline: 'none' }}>
        {open.items.map((item, i) => item === '-' ? <hr key={i} /> : 'title' in item ? <h4 key={i}>{item.title}</h4> : (
          <button key={i} role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={item.checked} disabled={item.off} className={item.bad ? 'bad' : ''} onClick={() => { close(); item.run(); }}>
            {signs && <span className="sign">{item.checked ? '✓' : item.icon}</span>}
            {item.label}
            {item.keys && <kbd>{item.keys}</kbd>}
          </button>
        ))}
      </div>
    </Popover>
  );
}

// ---- tooltips ------------------------------------------------------------------------

/** Shows the text of `data-tip` (and `data-keys`) of whatever the pointer rests on. */
export function TipHost() {
  const [tip, setTip] = useState<{ text: string; keys?: string; anchor: Anchor } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: -999, top: -999 });
  useEffect(() => {
    let timer = 0;
    let current: Element | null = null;
    let lastHidden = 0;
    const hide = () => { clearTimeout(timer); if (current) lastHidden = Date.now(); current = null; setTip(null); };
    const over = (e: PointerEvent) => {
      const el = (e.target as Element).closest?.('[data-tip]') ?? null;
      if (el === current) return;
      hide();
      if (!el || e.pointerType === 'touch') return;
      current = el;
      timer = window.setTimeout(() => {
        const text = el.getAttribute('data-tip');
        if (text && el.isConnected) setTip({ text, keys: el.getAttribute('data-keys') ?? undefined, anchor: anchorOf(el) });
      }, Date.now() - lastHidden < 250 ? 60 : 480);
    };
    window.addEventListener('pointerover', over);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('keydown', hide, true);
    window.addEventListener('wheel', hide, { passive: true, capture: true });
    return () => {
      window.removeEventListener('pointerover', over);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('keydown', hide, true);
      window.removeEventListener('wheel', hide, true);
    };
  }, []);
  useLayoutEffect(() => {
    if (tip && ref.current) setAt(place({ width: ref.current.offsetWidth, height: ref.current.offsetHeight }, tip.anchor, 'bottom', 'center'));
  }, [tip]);
  if (!tip) return null;
  return createPortal(<div ref={ref} className="tip" style={at} role="tooltip">{tip.text}{tip.keys && <kbd>{tip.keys}</kbd>}</div>, document.body);
}
