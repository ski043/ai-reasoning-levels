import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cx } from './lib/cx';
import { startDrag } from './lib/drag';
import { pressWithoutFocus } from './lib/focus';
import { fitPanels } from './lib/panels';
import { stored } from './lib/stored';
import css from './ResizablePanels.module.css';

export interface SplitterProps {
  /** Direction of the line. `vertical` separates left and right. */
  orientation: 'vertical' | 'horizontal';
  /** What it changes: "Width of the library". */
  label: string;
  /** Current size in pixels of the panel it belongs to. */
  size: number;
  min: number;
  max: number;
  /** The panel lies after the line (right or below), so dragging towards it makes it smaller. */
  after?: boolean;
  onResize(size: number): void;
  onEnd?(): void;
  /** Double-click. */
  onReset?(): void;
  /** Pressing Enter, or dragging far below the minimum. */
  onCollapse?(collapsed: boolean): void;
  collapsed?: boolean;
}

/** The line between two panels: drag, arrow keys (Shift for bigger steps), Home, End, Enter to fold, double-click to reset. */
export function Splitter({ orientation, label, size, min, max, after, onResize, onEnd, onReset, onCollapse, collapsed }: SplitterProps) {
  const vertical = orientation === 'vertical';
  const [active, setActive] = useState(false);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const from = collapsed ? 0 : size;
    let folded = !!collapsed;
    startDrag(e, {
      cursor: vertical ? 'col-resize' : 'row-resize',
      threshold: 2,
      onMove(_, dx, dy) {
        setActive(true);
        const wanted = from + (vertical ? dx : dy) * (after ? -1 : 1);
        const fold = !!onCollapse && wanted < min / 2;
        if (fold !== folded) { folded = fold; onCollapse?.(fold); }
        if (!fold) onResize(Math.min(max, Math.max(min, wanted)));
      },
      onEnd() { setActive(false); onEnd?.(); },
      onCancel() {
        setActive(false);
        if (folded !== !!collapsed) onCollapse?.(!!collapsed);
        if (!collapsed) onResize(from);
        onEnd?.();
      },
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const grow = vertical ? (after ? 'ArrowLeft' : 'ArrowRight') : after ? 'ArrowUp' : 'ArrowDown';
    const shrink = vertical ? (after ? 'ArrowRight' : 'ArrowLeft') : after ? 'ArrowDown' : 'ArrowUp';
    const step = e.shiftKey ? 48 : 8;
    if (e.key === 'Enter' && onCollapse) onCollapse(!collapsed);
    else if (collapsed) return;
    else if (e.key === grow) onResize(Math.min(max, size + step));
    else if (e.key === shrink) onResize(Math.max(min, size - step));
    else if (e.key === 'Home') onResize(min);
    else if (e.key === 'End') onResize(max);
    else return;
    e.preventDefault();
    e.stopPropagation();
    onEnd?.();
  };

  return (
    <div
      className={cx(css.splitter, css[orientation], active && css.active)}
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={label}
      aria-valuenow={collapsed ? 0 : Math.round(size)}
      aria-valuemin={onCollapse ? 0 : Math.round(min)}
      aria-valuemax={Math.round(max)}
      onPointerDown={onPointerDown}
      onMouseDown={pressWithoutFocus}
      onDoubleClick={() => { if (collapsed) onCollapse?.(false); onReset?.(); }}
      onKeyDown={onKeyDown}
    />
  );
}

export interface PanelSpec {
  /** Remembers the size under this name. */
  id: string;
  /** "Library". Names the splitter. */
  label: string;
  content: ReactNode;
  min: number;
  max?: number;
  /**
   * Size at the start, in pixels, for a given room. Leave it out for the one panel that takes the rest.
   * `share: true` remembers the part of the room instead of pixels, so the panel grows with the window.
   */
  start?: (total: number) => number;
  share?: boolean;
  collapsed?: boolean;
  onCollapsedChange?(collapsed: boolean): void;
}

export interface ResizablePanelsProps {
  /** Prefix for remembering the sizes. */
  id: string;
  direction: 'row' | 'column';
  panels: readonly PanelSpec[];
  className?: string;
}

const LINE = 1;

/** Panels in a line with splitters between them. Exactly one panel has no `start` and takes what is left. */
export function ResizablePanels({ id, direction, panels, className }: ResizablePanelsProps) {
  const row = direction === 'row';
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  // null: never changed, so the start size applies.
  const memory = stored<Record<string, number | null>>(`panels.${id}`, {});
  const saved = memory.use();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setRoom(row ? el.clientWidth : el.clientHeight);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [row]);

  const total = Math.max(0, room - LINE * (panels.length - 1));
  const wanted = (p: PanelSpec) => {
    if (!p.start) return undefined;
    const own = saved[p.id];
    if (own == null) return p.start(total);
    return p.share ? own * total : own;
  };
  const sizes = fitPanels(total, panels.map((p) => ({ want: wanted(p), min: p.min, max: p.max, collapsed: p.collapsed })));
  const flexible = panels.findIndex((p) => !p.start);

  const resize = (p: PanelSpec, size: number) => memory.set((all) => ({ ...all, [p.id]: p.share ? size / total : size }), { remember: false });
  const finish = () => memory.set((all) => all);

  const splitter = (i: number) => {
    // The line belongs to the panel on its far side from the flexible one.
    const after = i >= flexible;
    const at = after ? i + 1 : i;
    const p = panels[at];
    const others = sizes.reduce((sum, s, k) => sum + (k === at || k === flexible ? 0 : s), 0);
    const max = Math.max(p.min, Math.min(p.max ?? Infinity, total - others - panels[flexible].min));
    return (
      <Splitter
        orientation={row ? 'vertical' : 'horizontal'}
        label={`${row ? 'Width' : 'Height'} of the ${p.label.toLowerCase()}`}
        size={sizes[at]}
        min={p.min}
        max={max}
        after={after}
        collapsed={p.collapsed}
        onResize={(size) => resize(p, size)}
        onEnd={finish}
        onReset={() => memory.set((all) => ({ ...all, [p.id]: null }))}
        onCollapse={p.onCollapsedChange}
      />
    );
  };

  return (
    <div ref={box} className={cx(css.panels, row ? css.row : css.column, className)}>
      {panels.map((p, i) => (
        <Fragment key={p.id}>
          <div className={css.panel} style={{ [row ? 'width' : 'height']: sizes[i] }} inert={p.collapsed || undefined}>
            {!p.collapsed && p.content}
          </div>
          {i < panels.length - 1 && splitter(i)}
        </Fragment>
      ))}
    </div>
  );
}
