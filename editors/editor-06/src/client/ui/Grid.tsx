import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode, type Ref } from 'react';
import { cx } from './lib/cx';
import { useRovingFocus } from './lib/roving';
import css from './Grid.module.css';

export interface TileGridProps {
  label: string;
  /** Tiles get at least this width and share the rest. Default 84. */
  minWidth?: number;
  gap?: number;
  className?: string;
  children: ReactNode;
}

/** Tiles side by side, for up to about a hundred. */
export function TileGrid({ label, minWidth = 84, gap = 8, className, children }: TileGridProps) {
  const box = useRef<HTMLDivElement>(null);
  useRovingFocus(box);
  return (
    <div ref={box} role="group" aria-label={label} className={cx(css.tiles, className)} style={{ gap: `${gap + 2}px ${gap}px`, gridTemplateColumns: `repeat(auto-fill, minmax(min(${minWidth}px, 100%), 1fr))` }}>
      {children}
    </div>
  );
}

/** Scrolls from outside: `ref.current?.scrollToIndex(12)`. */
export interface VirtualHandle { scrollToIndex(index: number): void }

export interface VirtualGridProps<T> {
  items: readonly T[];
  keyOf(item: T): string;
  render(item: T, index: number): ReactNode;
  label: string;
  /** Height of one item; a function gets the width it will have. */
  itemHeight: number | ((width: number) => number);
  /** Items get at least this width and share the rest. Leave out for one column. */
  minWidth?: number;
  gap?: number;
  /** Space around everything. */
  padding?: number;
  /** Scrolls along above the items. */
  header?: ReactNode;
  /** Instead of the items when there are none. */
  empty?: ReactNode;
  className?: string;
  ref?: Ref<VirtualHandle>;
}

const EXTRA_ROWS = 3;

/** Which items are on screen, and where. Pure, so it can be tested. */
export function visibleRange(o: { count: number; columns: number; rowHeight: number; scrollTop: number; height: number; extra: number }): [number, number] {
  const rows = Math.ceil(o.count / o.columns);
  const first = Math.max(0, Math.min(rows, Math.floor(o.scrollTop / o.rowHeight)) - o.extra);
  const last = Math.min(rows, Math.ceil((o.scrollTop + o.height) / o.rowHeight) + o.extra);
  return [first * o.columns, Math.min(o.count, last * o.columns)];
}

/** A scrolling grid that only draws what can be seen, for thousands of items. */
export function VirtualGrid<T>({ items, keyOf, render, label, itemHeight, minWidth, gap = 8, padding = 12, header, empty, className, ref }: VirtualGridProps<T>) {
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ width: 0, height: 0, top: 0 });
  /** The item with focus stays in the page when it scrolls away, or the keyboard would lose its place. */
  const [focused, setFocused] = useState(-1);
  useRovingFocus(box);

  const measure = useCallback(() => {
    const el = box.current, inner = field.current;
    if (!el || !inner) return;
    const next = { width: inner.clientWidth, height: el.clientHeight, top: el.scrollTop - inner.offsetTop };
    setView((v) => (v.width === next.width && v.height === next.height && v.top === next.top ? v : next));
  }, []);
  useLayoutEffect(() => {
    measure();
    const watch = new ResizeObserver(measure);
    if (box.current) watch.observe(box.current);
    if (field.current) watch.observe(field.current);
    return () => watch.disconnect();
  }, [measure]);

  const { columns, width, height } = useMemo(() => {
    const n = minWidth ? Math.max(1, Math.floor((view.width + gap) / (minWidth + gap))) : 1;
    const w = Math.max(0, (view.width - gap * (n - 1)) / n);
    return { columns: n, width: w, height: typeof itemHeight === 'function' ? itemHeight(w) : itemHeight };
  }, [view.width, minWidth, gap, itemHeight]);
  const rowHeight = height + gap;
  const rows = Math.ceil(items.length / columns);
  const [from, to] = visibleRange({ count: items.length, columns, rowHeight, scrollTop: view.top, height: view.height, extra: EXTRA_ROWS });

  useLayoutEffect(() => {
    const handle: VirtualHandle = {
      scrollToIndex(index) {
        const el = box.current, inner = field.current;
        if (!el || !inner) return;
        const top = inner.offsetTop + Math.floor(index / columns) * rowHeight;
        if (top < el.scrollTop) el.scrollTop = top - padding;
        else if (top + height > el.scrollTop + el.clientHeight) el.scrollTop = top + height - el.clientHeight + padding;
      },
    };
    if (typeof ref === 'function') {
      ref(handle);
      return () => { ref(null); };
    }
    if (ref) ref.current = handle;
    return undefined;
  }, [ref, columns, rowHeight, height, padding]);

  const cell = (i: number) => {
    const style: CSSProperties = { width, height, left: (i % columns) * (width + gap), top: Math.floor(i / columns) * rowHeight };
    return <div key={keyOf(items[i])} role="listitem" aria-setsize={items.length} aria-posinset={i + 1} data-index={i} className={css.cell} style={style}>{render(items[i], i)}</div>;
  };
  const shown: number[] = [];
  if (view.width > 0) for (let i = from; i < to; i++) shown.push(i);
  if (focused >= 0 && focused < items.length && !shown.includes(focused)) {
    if (focused < from) shown.unshift(focused);
    else shown.push(focused);
  }

  const onFocus = (e: FocusEvent) => setFocused(Number((e.target as Element).closest<HTMLElement>('[data-index]')?.dataset.index ?? -1));
  return (
    <div ref={box} className={cx(css.scroller, className)} style={{ padding }} onScroll={measure} onFocus={onFocus} onBlur={() => setFocused(-1)}>
      {header}
      <div ref={field} className={css.field} role="list" aria-label={label} style={{ height: Math.max(0, rows * rowHeight - gap) }}>
        {shown.map(cell)}
      </div>
      {items.length === 0 && empty}
    </div>
  );
}

export type VirtualListProps<T> = Omit<VirtualGridProps<T>, 'minWidth'>;

/** The same in one column, for lists of any length. */
export function VirtualList<T>({ gap = 0, padding = 0, ...rest }: VirtualListProps<T>) {
  return <VirtualGrid gap={gap} padding={padding} {...rest} />;
}
