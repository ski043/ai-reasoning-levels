import { ArrowLeft, FileQuestion, Link2, Pin, Shapes, SlidersHorizontal, SquareDashed, VolumeX, type LucideIcon } from 'lucide-react';
import { memo } from 'react';
import type { AnyItem, Clip, Overlay } from '@shared/types';
import type { Kind } from '../edit/ops';
import { useEditor } from '../state/store';
import { cx, FileName, ProgressRing } from '../ui';
import { describeItem, hasFilm, isFromFile, isCurved, lookOf, nameOf, soundOf, speedSign } from './facts';
import { FADE_INSET } from './hit';
import { ItemCanvas } from './ItemCanvas';
import { Diamonds } from './Diamonds';
import { partsOf } from './layout';
import css from './Items.module.css';

/** How much of an item can be shown in its width: only a block, also pictures, also its name, everything. */
export type Detail = 0 | 1 | 2 | 3;
export const detailFor = (px: number): Detail => (px < 14 ? 0 : px < 34 ? 1 : px < 70 ? 2 : 3);
/** From this width on the name stays in sight while the item scrolls out on the left. */
const LONG = 260;

export interface ItemViewProps {
  item: AnyItem; kind: Kind; track: string; start: number; end: number; top: number; height: number;
  detail: Detail; long: boolean;
  selected: boolean; primary: boolean; tabStop: boolean;
  /** Its track is hidden or silent. */ off: boolean; locked: boolean;
  /** Seconds under a transition at the start and the end; null without one. */ joinIn: number | null; joinOut: number | null;
  /** Part near the window, in seconds on the timeline. */
  from: number; to: number;
}
export const isLong = (px: number): boolean => px > LONG;

/** Name and signs stand beside the tile of a transition, not under it. */
const beside = (join: number | null): string | undefined => (join === null ? undefined : `calc(max(7px, var(--pps) * ${join}px) + 5px)`);

const LAYER_ICONS: Partial<Record<Overlay['kind'], LucideIcon>> = { shape: Shapes, adjust: SlidersHorizontal, blur: SquareDashed };

export const ItemView = memo(function ItemView(p: ItemViewProps) {
  const { item, kind, start, end, height, detail, joinIn, joinOut } = p, joinedIn = joinIn !== null, joinedOut = joinOut !== null;
  const media = useEditor((s) => ((item as Clip).mediaId ? s.media[(item as Clip).mediaId] : undefined)), loaded = useEditor((s) => s.mediaLoaded);
  const look = lookOf(item, kind), sound = soundOf(item, media), film = hasFilm(kind, media);
  const missing = isFromFile(item) && !media && loaded;
  const parts = partsOf(height, film, sound === 'on'), hasBody = !!(parts.film || parts.wave);
  return (
    <div
      role="button"
      aria-pressed={p.selected}
      aria-label={describeItem(item, kind, start, end)}
      aria-disabled={p.locked || undefined}
      tabIndex={p.tabStop ? 0 : -1}
      data-item-id={item.id}
      data-kind={kind}
      data-look={look}
      data-track={p.track}
      data-joined-in={joinedIn || undefined}
      data-joined-out={joinedOut || undefined}
      className={cx(css.item, p.selected && css.selected, p.primary && css.primary, detail > 0 && css.roomy, (item.disabled || p.off) && css.off, missing && css.missing)}
      style={{ left: `calc(var(--pps) * ${start}px)`, width: `max(1px, calc(var(--pps) * ${end - start}px - 1px))`, top: p.top, height }}
    >
      {detail > 0 && !missing && (hasBody || (item as Clip).fadeIn > 0 || (item as Clip).fadeOut > 0) && (
        <ItemCanvas item={item} media={media} look={look} parts={parts} start={start} end={end} height={height} joinedIn={joinedIn} joinedOut={joinedOut} from={p.from} to={p.to} />
      )}
      {detail > 1 && (
        <span className={cx(css.strip, hasBody && css.above)} style={{ height: hasBody ? parts.name : height, paddingLeft: beside(joinIn), paddingRight: beside(joinOut) }}>
          <Label item={item} missing={missing} long={p.long} />
          {detail > 2 && <Signs item={item} sound={sound} detached={sound === 'muted' && !!item.group} />}
          {media && detail > 2 && <Preparing mediaId={media.id} />}
        </span>
      )}
      {detail > 2 && !p.locked && (
        <>
          {!joinedIn && <i className={cx(css.fade, !hasBody && css.quiet)} data-fade="in" style={{ left: `max(${FADE_INSET}px, calc(var(--pps) * ${(item as Clip).fadeIn ?? 0}px))`, top: hasBody ? parts.name : 0 }} />}
          {!joinedOut && <i className={cx(css.fade, !hasBody && css.quiet)} data-fade="out" style={{ right: `max(${FADE_INSET - 1}px, calc(var(--pps) * ${(item as Clip).fadeOut ?? 0}px))`, top: hasBody ? parts.name : 0 }} />}
        </>
      )}
      {p.primary && detail > 1 && <Diamonds item={item} />}
    </div>
  );
});

function Label({ item, missing, long }: { item: AnyItem; missing: boolean; long: boolean }) {
  const Icon = missing ? FileQuestion : LAYER_ICONS[(item as Overlay).kind], name = missing ? 'Missing file' : nameOf(item);
  return (
    <span className={cx(css.label, long && css.stays)}>
      {Icon && <Icon size={12} aria-hidden />}
      {isFromFile(item) && !missing && !item.name ? <FileName name={name} className={css.name} /> : <span className={css.name}>{name}</span>}
    </span>
  );
}

/** Only what is worth knowing: nothing for an ordinary clip. */
function Signs({ item, sound, detached }: { item: AnyItem; sound: 'none' | 'muted' | 'on'; detached: boolean }) {
  const it = item as Clip, speed = speedSign(item);
  const changed = !!(it.effects?.some((e) => e.enabled !== false) || it.look || it.lut || (it.color && typeof it.color === 'object') || it.chroma);
  return (
    <span className={css.signs}>
      {changed && <i className={css.dot} title="Has effects or colour changes" />}
      {it.reverse && <ArrowLeft size={11} aria-label="Plays in reverse" />}
      {speed && <span title={isCurved(item) ? `Speed changes: ${speed}` : `Speed ${speed}`}>{speed}</span>}
      {sound === 'muted' && !detached && <VolumeX size={11} aria-label="Muted" />}
      {(item as Overlay).pinned && <Pin size={11} aria-label="Stays in place" />}
      {item.group && <Link2 size={11} aria-label="Linked" />}
    </span>
  );
}

function Preparing({ mediaId }: { mediaId: string }) {
  const progress = useEditor((s) => { const d = s.media[mediaId]?.derived; return d && (d.audio === 'pending' || d.video === 'pending') ? Math.round(d.progress * 20) / 20 : null; });
  return progress === null ? null : <ProgressRing value={progress || null} label="Getting the file ready" size={11} className={css.preparing} />;
}
