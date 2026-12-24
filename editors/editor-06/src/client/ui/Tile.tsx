import { CircleExclamationPoint, Plus, type LucideIcon } from 'lucide-react';
import type { DragEvent, KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from 'react';
import { cx } from './lib/cx';
import { focusFromKeys, refuseMouseFocus } from './lib/focus';
import { FileName } from './FileName';
import { IconButton } from './IconButton';
import { ProgressRing } from './Progress';
import css from './Tile.module.css';

export interface TileProps {
  title: string;
  /** Picture address, or any element that fills the box (a canvas, a live preview). */
  thumb?: string | ReactNode;
  /** Stands in when there is no picture. */
  icon?: LucideIcon;
  /** Short facts: a length. Lies on the picture in the grid, under the title in a list. */
  meta?: ReactNode;
  /** Second line under the title, grid only. */
  detail?: ReactNode;
  /** `grid` picture on top, `row` picture on the left. */
  layout?: 'grid' | 'row';
  /** Width / height of the picture. Default 16/9. */
  aspect?: number;
  /** `cover` fills the box, `contain` shows all of it. Default contain. */
  fit?: 'cover' | 'contain';
  selected?: boolean;
  /** Being prepared: true, or progress 0..1. It can be used already unless `disabled`. */
  busy?: boolean | number;
  /** What went wrong. Replaces the meta text. */
  error?: string;
  disabled?: boolean;
  onSelect?(e: MouseEvent | KeyboardEvent): void;
  /** Double-click or Enter. */
  onOpen?(): void;
  /** The button that appears on hover: "Add to timeline". */
  action?: { label: string; icon?: LucideIcon; onClick(): void };
  /** A second button on hover, in the other corner: a star, a preview. It stays visible while `pressed`. */
  corner?: { label: string; icon: LucideIcon; pressed?: boolean; onClick(): void };
  /** A small sign on the picture that is always visible, such as a check mark for "in use". */
  mark?: ReactNode;
  draggable?: boolean;
  onDragStart?(e: DragEvent<HTMLElement>): void;
  onDragEnd?(e: DragEvent<HTMLElement>): void;
  /** For drags that follow the pointer without the browser's own drag and drop. */
  onPointerDown?(e: PointerEvent<HTMLElement>): void;
  onContextMenu?(e: MouseEvent<HTMLElement>): void;
  /** Position of the pointer over the picture, 0..1 from the left; null when it leaves. For skimming through a video. */
  onSkim?(share: number | null): void;
  /** Text that replaces the title, for renaming in place. */
  editor?: ReactNode;
  /** Long titles go on in a second line instead of being cut off. Grid only. */
  wrap?: boolean;
  /** The title is a file name: a long one is shortened in the middle. */
  isFile?: boolean;
  className?: string;
}

/**
 * One thing in a library: a file, title style, effect or sound. In a TileGrid, VirtualGrid or VirtualList the arrow keys
 * move between tiles; Enter opens and Space selects. All of that only for who came with the keyboard: a click does not
 * take the focus, so the keys go on working in the timeline.
 */
export function Tile(props: TileProps) {
  const { title, thumb, icon: Icon, meta, detail, layout = 'grid', aspect = 16 / 9, fit = 'contain', selected, busy, error, disabled, onSelect, onOpen, action, corner, mark, onSkim, editor, wrap, isFile, className } = props;
  const working = busy !== undefined && busy !== false;
  const percent = typeof busy === 'number' ? busy : null;
  const facts = error ?? meta;

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (disabled || e.target !== e.currentTarget || !focusFromKeys()) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (onOpen) onOpen();
      else onSelect?.(e);
    } else if (e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onSelect?.(e);
    }
  };
  const skim = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onSkim?.(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
  };

  return (
    <div
      className={cx(css.tile, css[layout], selected && css.selected, disabled && css.off, corner && css.two, wrap && css.wrap, className)}
      draggable={props.draggable && !disabled}
      onDragStart={props.onDragStart}
      onDragEnd={props.onDragEnd}
      onPointerDown={props.onPointerDown}
      onContextMenu={props.onContextMenu}
    >
      <div
        className={css.press}
        role="button"
        tabIndex={-1}
        data-roving=""
        aria-label={title}
        aria-description={error ?? (working ? 'Getting ready' : undefined)}
        aria-pressed={selected ?? undefined}
        aria-disabled={disabled || undefined}
        title={error ? `${title}: ${error}` : title}
        onClick={(e) => { if (!disabled) onSelect?.(e); }}
        onDoubleClick={() => { if (!disabled) onOpen?.(); }}
        onFocus={refuseMouseFocus}
        onKeyDown={onKeyDown}
        onPointerMove={onSkim && !disabled ? skim : undefined}
        onPointerLeave={onSkim ? () => onSkim(null) : undefined}
      />
      <div className={css.picture} style={{ aspectRatio: aspect }}>
        {typeof thumb === 'string' ? <img src={thumb} alt="" loading="lazy" decoding="async" draggable={false} className={css[fit]} /> : thumb ?? (Icon && !working && !error && <Icon size={layout === 'row' ? 16 : 20} className={css.icon} aria-hidden />)}
        {(working || error) && (
          <span className={cx(css.state, error && css.failed)}>
            {error ? <CircleExclamationPoint size={16} aria-hidden /> : <ProgressRing value={percent} label={`Getting ${title} ready`} size={18} />}
          </span>
        )}
        {layout === 'grid' && meta && !error && <span className={css.badge} data-meta="">{meta}</span>}
        {mark && <span className={css.mark}>{mark}</span>}
      </div>
      <div className={css.words}>
        {editor ?? (isFile ? <FileName name={title} className={css.title} /> : <span className={css.title}>{title}</span>)}
        {layout === 'row' ? facts && <span className={cx(css.detail, error && css.wrong)}>{facts}</span> : (error ?? detail) && <span className={cx(css.detail, error && css.wrong)}>{error ?? detail}</span>}
      </div>
      {corner && !disabled && (
        <IconButton icon={corner.icon} size="s" variant="solid" label={corner.label} pressed={corner.pressed} filled={corner.pressed} className={cx(css.corner, corner.pressed && css.on)} tabIndex={-1} onClick={corner.onClick} />
      )}
      {action && !disabled && !error && (
        <IconButton icon={action.icon ?? Plus} size="s" variant="solid" label={action.label} className={css.action} tabIndex={-1} onClick={action.onClick} />
      )}
    </div>
  );
}
